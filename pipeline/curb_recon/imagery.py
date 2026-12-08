"""Georeferenced imagery & street-level data client (LARIAC6, LARIAC7, Esri World Imagery, Mapillary).

Hard data-source policy (rules/data-sources.md):
- Primary aerial: LARIAC6 2020 Winter WebMercator RGB (~0.1 m / ~4 in per pixel).
- Road-surface & tree-canopy prior: LARIAC7 2023 4-inch Land Cover (MapServer/0).
- Authorized fallback (only if LARIAC6 service is unreachable): Esri World Imagery
  (reference tracing with attribution, recorded truthfully as `Esri_World_Imagery`).
- Street-level supplement: Mapillary Graph API v4 (CC BY-SA) via $MAPILLARY_ACCESS_TOKEN.
- Raw aerial tiles are cached strictly for local processing and NEVER redistributed.
- Google Street View and Google Satellite extraction are strictly prohibited and blocked.
"""
from __future__ import annotations

from dataclasses import dataclass
import hashlib
from io import BytesIO
import json
import math
import os
from pathlib import Path
import threading
import time
from typing import Any
from urllib.parse import urlparse

import cv2
import numpy as np
from PIL import Image
import requests

from pipeline.jurisdictions.base import (
    TO_2229_FROM_3857,
    TO_3857_FROM_2229,
    TO_4326_FROM_2229,
    TO_4326_FROM_3857,
)

LARIAC6_RGB_URL = (
    "https://image.gis.lacounty.gov/image/rest/services/"
    "LARIAC6/LARIAC6_2020_Winter_WebMercator_RGB/ImageServer/exportImage"
)
LARIAC7_LC_URL = (
    "https://image.gis.lacounty.gov/image/rest/services/"
    "LARIAC7/LANDCOVER_2023/MapServer/export"
)
ESRI_WORLD_IMAGERY_TILE = (
    "https://server.arcgisonline.com/ArcGIS/rest/services/"
    "World_Imagery/MapServer/tile/{z}/{y}/{x}"
)
MAPILLARY_API_ROOT = "https://graph.mapillary.com"

SOURCE_IMAGE_NAME = "LARIAC6_2020_Winter_WebMercator_RGB"
SOURCE_IMAGE_DATE = "2020-02"
PRIOR_IMAGE_NAME = "LARIAC7_LANDCOVER_2023_FOUR_INCH"
PRIOR_IMAGE_DATE = "2023-02"
ESRI_IMAGE_NAME = "Esri_World_Imagery"
ESRI_IMAGE_DATE = "2025-12"

ALLOWED_IMAGERY_HOSTS = frozenset(
    {
        "image.gis.lacounty.gov",
        "server.arcgisonline.com",
        "wayback.maptiles.arcgis.com",
        "graph.mapillary.com",
        "api.kartaview.org",
    }
)
FORBIDDEN_IMAGERY_SUBSTRINGS = (
    "google.com",
    "googleapis.com",
    "gstatic.com",
    "ggpht.com",
    "streetview",
)

# Exact lossless RGB palette from LARIAC7/LANDCOVER_2023/MapServer/legend (layer 0)
LC_UNKNOWN = 0
LC_TREE = 1
LC_GRASS = 2
LC_SOIL = 3
LC_WATER = 4
LC_BUILDING = 5
LC_ROAD = 6
LC_OTHER_PAVED = 7
LC_TALL_SHRUB = 8

LARIAC7_PALETTE: dict[tuple[int, int, int], int] = {
    (0, 100, 0): LC_TREE,
    (192, 255, 160): LC_GRASS,
    (128, 82, 0): LC_SOIL,
    (0, 0, 255): LC_WATER,
    (255, 0, 0): LC_BUILDING,
    (0, 0, 0): LC_ROAD,
    (160, 160, 164): LC_OTHER_PAVED,
    (255, 255, 0): LC_TALL_SHRUB,
}

_LACOUNTY_LOCK = threading.Lock()
_LACOUNTY_LAST_REQ = 0.0
_SHARED_SESSION: requests.Session | None = None


def get_shared_session() -> requests.Session:
    global _SHARED_SESSION
    if _SHARED_SESSION is None:
        s = requests.Session()
        s.headers.update(
            {
                "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) StreetDesignStudio-CurbRecon/1.0",
                "Accept": "image/jpeg,image/png,application/json,*/*",
                "Connection": "keep-alive",
            }
        )
        _SHARED_SESSION = s
    return _SHARED_SESSION


def assert_allowed_imagery_url(url: str) -> None:
    """Enforce rules/data-sources.md: block Google imagery and any unapproved host."""
    low = url.lower()
    for bad in FORBIDDEN_IMAGERY_SUBSTRINGS:
        if bad in low:
            raise ValueError(f"Forbidden imagery source per rules/data-sources.md: {url}")
    host = (urlparse(url).hostname or "").lower()
    if host not in ALLOWED_IMAGERY_HOSTS:
        raise ValueError(f"Imagery host {host!r} not in allowlist {sorted(ALLOWED_IMAGERY_HOSTS)}")


def decode_lariac7_landcover(rgb: np.ndarray) -> np.ndarray:
    """Decode LARIAC7 FOUR_INCH_LAND_COVER PNG into integer class codes 0..8."""
    h, w, _ = rgb.shape
    out = np.zeros((h, w), dtype=np.uint8)
    r = rgb[:, :, 0].astype(np.int32)
    g = rgb[:, :, 1].astype(np.int32)
    b = rgb[:, :, 2].astype(np.int32)
    for (cr, cg, cb), code in LARIAC7_PALETTE.items():
        mask = (np.abs(r - cr) <= 3) & (np.abs(g - cg) <= 3) & (np.abs(b - cb) <= 3)
        out[mask] = code
    return out


@dataclass
class AerialTile:
    """Georeferenced aerial RGB + land-cover prior tile with fast EPSG:2229 <-> pixel transforms."""

    tile_id: str
    bbox_3857: tuple[float, float, float, float]
    bbox_2229: tuple[float, float, float, float]
    bbox_4326: tuple[float, float, float, float]
    width: int
    height: int
    gsd_ft: float
    rgb: np.ndarray  # H x W x 3 uint8
    lc7: np.ndarray  # H x W uint8 class map (LC_*)
    georef_shift_px: tuple[float, float]
    georef_shift_ft: tuple[float, float]
    georef_response: float
    source_image: str = SOURCE_IMAGE_NAME
    source_image_date: str = SOURCE_IMAGE_DATE
    prior_image: str = PRIOR_IMAGE_NAME
    prior_image_date: str = PRIOR_IMAGE_DATE
    _a_xy_to_px: np.ndarray | None = None
    _a_px_to_xy: np.ndarray | None = None

    def __post_init__(self) -> None:
        xmin, ymin, xmax, ymax = self.bbox_3857
        px_pts = []
        xy_pts = []
        for fy in (0.0, 0.5, 1.0):
            for fx in (0.0, 0.5, 1.0):
                wx = xmin + fx * (xmax - xmin)
                wy = ymax - fy * (ymax - ymin)
                # Pixel i covers [i, i+1) in image space, so its center is at i; edge fx=0 sits at -0.5, fx=1 at W-0.5
                col = fx * self.width - 0.5
                row = fy * self.height - 0.5
                x2229, y2229 = TO_2229_FROM_3857(wx, wy)
                px_pts.append([col, row, 1.0])
                xy_pts.append([x2229, y2229, 1.0])
        P = np.array(px_pts, dtype=np.float64)
        X = np.array(xy_pts, dtype=np.float64)
        self._a_xy_to_px, _, _, _ = np.linalg.lstsq(X, P[:, :2], rcond=None)
        self._a_px_to_xy, _, _, _ = np.linalg.lstsq(P, X[:, :2], rcond=None)

    def xy2229_to_px(self, x: np.ndarray | float, y: np.ndarray | float) -> tuple[np.ndarray, np.ndarray]:
        xa = np.asarray(x, dtype=np.float64)
        ya = np.asarray(y, dtype=np.float64)
        A = self._a_xy_to_px
        col = xa * A[0, 0] + ya * A[1, 0] + A[2, 0]
        row = xa * A[0, 1] + ya * A[1, 1] + A[2, 1]
        return col, row

    def px_to_xy2229(self, col: np.ndarray | float, row: np.ndarray | float) -> tuple[np.ndarray, np.ndarray]:
        ca = np.asarray(col, dtype=np.float64)
        ra = np.asarray(row, dtype=np.float64)
        B = self._a_px_to_xy
        x = ca * B[0, 0] + ra * B[1, 0] + B[2, 0]
        y = ca * B[0, 1] + ra * B[1, 1] + B[2, 1]
        return x, y

    @property
    def road_mask(self) -> np.ndarray:
        return self.lc7 == LC_ROAD

    @property
    def tree_mask(self) -> np.ndarray:
        return (self.lc7 == LC_TREE) | (self.lc7 == LC_TALL_SHRUB)


def estimate_georef_shift(rgb: np.ndarray, lc7: np.ndarray, gsd_ft: float) -> tuple[tuple[float, float], tuple[float, float], float]:
    """Measure cross-date georeferencing shift between aerial RGB and LARIAC7 Landcover."""
    road_u8 = ((lc7 == LC_ROAD).astype(np.uint8)) * 255
    if road_u8.sum() < 500 * 255:
        return (0.0, 0.0), (0.0, 0.0), 0.0
    scale = 2 if min(rgb.shape[:2]) > 1200 else 1
    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
    if scale > 1:
        gray = cv2.resize(gray, (rgb.shape[1] // scale, rgb.shape[0] // scale), interpolation=cv2.INTER_AREA)
        road_s = cv2.resize(road_u8, (rgb.shape[1] // scale, rgb.shape[0] // scale), interpolation=cv2.INTER_NEAREST)
        tree_s = cv2.resize(((lc7 == LC_TREE).astype(np.uint8)) * 255, (rgb.shape[1] // scale, rgb.shape[0] // scale), interpolation=cv2.INTER_NEAREST)
    else:
        road_s = road_u8
        tree_s = ((lc7 == LC_TREE).astype(np.uint8)) * 255

    gx = cv2.Sobel(gray, cv2.CV_32F, 1, 0, ksize=3)
    gy = cv2.Sobel(gray, cv2.CV_32F, 0, 1, ksize=3)
    grad_rgb = cv2.magnitude(gx, gy)
    clear = cv2.dilate(tree_s, np.ones((7, 7), np.uint8)) == 0
    grad_rgb = grad_rgb * clear.astype(np.float32)

    lc_edges = cv2.Canny(road_s, 50, 150).astype(np.float32)
    lc_edges = cv2.GaussianBlur(lc_edges, (5, 5), 1.0) * clear.astype(np.float32)
    if lc_edges.sum() < 100.0 or grad_rgb.sum() < 100.0:
        return (0.0, 0.0), (0.0, 0.0), 0.0

    win = cv2.createHanningWindow((gray.shape[1], gray.shape[0]), cv2.CV_32F)
    (dx, dy), response = cv2.phaseCorrelate(grad_rgb * win, lc_edges * win)
    dx_px = float(dx * scale)
    dy_px = float(dy * scale)
    if abs(dx_px) > 15.0 or abs(dy_px) > 15.0:
        return (0.0, 0.0), (0.0, 0.0), float(response)
    return (round(dx_px, 2), round(dy_px, 2)), (round(dx_px * gsd_ft, 3), round(dy_px * gsd_ft, 3)), round(float(response), 4)


def _fetch_bytes(
    session: requests.Session,
    url: str,
    params: dict[str, Any] | None = None,
    timeout: int = 35,
    retries: int = 3,
    min_interval: float = 0.6,
) -> bytes:
    global _LACOUNTY_LAST_REQ
    assert_allowed_imagery_url(url)
    is_lac = "gis.lacounty.gov" in url
    last_err: Exception | None = None
    for attempt in range(retries):
        if is_lac:
            with _LACOUNTY_LOCK:
                wait = min_interval - (time.time() - _LACOUNTY_LAST_REQ)
                if wait > 0:
                    time.sleep(wait)
                _LACOUNTY_LAST_REQ = time.time()
        try:
            resp = session.get(url, params=params, timeout=timeout)
            resp.raise_for_status()
            ctype = (resp.headers.get("content-type") or "").lower()
            if "json" in ctype or "html" in ctype:
                raise RuntimeError(f"Non-image response ({ctype}): {resp.text[:200]}")
            return resp.content
        except Exception as exc:
            last_err = exc
            if attempt + 1 < retries:
                time.sleep(1.5 * (attempt + 1))
    raise RuntimeError(f"Imagery fetch failed for {url}: {last_err}")


def _fetch_xyz_mosaic(
    template_url: str,
    bbox_3857: tuple[float, float, float, float],
    zoom: int,
    out_w: int,
    out_h: int,
    session: requests.Session,
) -> np.ndarray:
    """Stitch Web Mercator XYZ tiles covering bbox_3857 and crop/resize to exact (out_w, out_h)."""
    origin = 20037508.342789244
    n = 2 ** zoom
    tile_span = (2.0 * origin) / n
    wx0, wy0, wx1, wy1 = bbox_3857

    tx0 = max(0, int(math.floor((wx0 + origin) / tile_span)))
    tx1 = min(n - 1, int(math.floor((wx1 + origin) / tile_span)))
    ty0 = max(0, int(math.floor((origin - wy1) / tile_span)))
    ty1 = min(n - 1, int(math.floor((origin - wy0) / tile_span)))

    cols = tx1 - tx0 + 1
    rows = ty1 - ty0 + 1
    canvas = np.zeros((rows * 256, cols * 256, 3), dtype=np.uint8)
    for ty in range(ty0, ty1 + 1):
        for tx in range(tx0, tx1 + 1):
            url = template_url.format(z=zoom, y=ty, x=tx)
            raw = _fetch_bytes(session, url, timeout=20, retries=3, min_interval=0.02)
            tile_im = np.array(Image.open(BytesIO(raw)).convert("RGB"))
            r0 = (ty - ty0) * 256
            c0 = (tx - tx0) * 256
            canvas[r0 : r0 + 256, c0 : c0 + 256] = tile_im[:256, :256]

    # Exact sub-pixel crop from mosaic bounds to bbox_3857
    m_wx0 = -origin + tx0 * tile_span
    m_wy1 = origin - ty0 * tile_span
    px_per_m = 256.0 / tile_span
    x_start = (wx0 - m_wx0) * px_per_m
    x_end = (wx1 - m_wx0) * px_per_m
    y_start = (m_wy1 - wy1) * px_per_m
    y_end = (m_wy1 - wy0) * px_per_m

    ix0 = max(0, int(round(x_start)))
    ix1 = min(canvas.shape[1], int(round(x_end)))
    iy0 = max(0, int(round(y_start)))
    iy1 = min(canvas.shape[0], int(round(y_end)))
    crop = canvas[iy0:iy1, ix0:ix1]
    return cv2.resize(crop, (out_w, out_h), interpolation=cv2.INTER_LINEAR)


def _derive_rgb_vegetation_prior(rgb: np.ndarray) -> np.ndarray:
    """Fallback pseudo-landcover mask (tree/grass/road) when LARIAC7 service is unavailable."""
    hsv = cv2.cvtColor(rgb, cv2.COLOR_RGB2HSV)
    r = rgb[:, :, 0].astype(np.float32)
    g = rgb[:, :, 1].astype(np.float32)
    b = rgb[:, :, 2].astype(np.float32)
    h = hsv[:, :, 0].astype(np.float32)
    s = hsv[:, :, 1].astype(np.float32)
    v = hsv[:, :, 2].astype(np.float32)

    out = np.full(rgb.shape[:2], LC_OTHER_PAVED, dtype=np.uint8)
    # Vegetation: greenish hue and excess green
    exg = (2.0 * g - r - b) / (r + g + b + 1.0)
    veg = (exg > 0.06) & (h >= 25.0) & (h <= 95.0) & (s >= 28.0)
    # Dark dense vegetation = tree canopy; lighter = grass
    out[veg & (v < 118.0)] = LC_TREE
    out[veg & (v >= 118.0)] = LC_GRASS
    # Neutral gray asphalt road surface
    asphalt = (~veg) & (s <= 42.0) & (v >= 55.0) & (v <= 148.0)
    out[asphalt] = LC_ROAD
    return out


def fetch_aerial_tile(
    tile_id: str,
    bbox_2229: tuple[float, float, float, float],
    cache_dir: Path,
    target_gsd_ft: float = 0.40,
    max_px: int = 2600,
    session: requests.Session | None = None,
    allow_esri_fallback: bool = True,
) -> AerialTile:
    """Fetch (or load from local cache) matched LARIAC6 RGB + LARIAC7 Landcover tile.

    Falls back to Esri World Imagery ONLY if image.gis.lacounty.gov is unreachable and
    records `source_image = "Esri_World_Imagery"` truthfully on the tile.
    """
    cache_dir.mkdir(parents=True, exist_ok=True)
    x0, y0, x1, y1 = bbox_2229
    width_ft = max(10.0, x1 - x0)
    height_ft = max(10.0, y1 - y0)

    corners_3857 = [
        TO_3857_FROM_2229(x0, y0),
        TO_3857_FROM_2229(x1, y0),
        TO_3857_FROM_2229(x1, y1),
        TO_3857_FROM_2229(x0, y1),
    ]
    wx0 = min(c[0] for c in corners_3857)
    wy0 = min(c[1] for c in corners_3857)
    wx1 = max(c[0] for c in corners_3857)
    wy1 = max(c[1] for c in corners_3857)

    w_px = int(round(width_ft / target_gsd_ft))
    h_px = int(round(height_ft / target_gsd_ft))
    scale_down = max(w_px / max_px, h_px / max_px, 1.0)
    w_px = max(128, int(round(w_px / scale_down)))
    h_px = max(128, int(round(h_px / scale_down)))
    actual_gsd_ft = 0.5 * (width_ft / w_px + height_ft / h_px)

    key_str = f"{wx0:.2f},{wy0:.2f},{wx1:.2f},{wy1:.2f}_{w_px}x{h_px}"
    h = hashlib.sha256(key_str.encode()).hexdigest()[:14]
    rgb_path = cache_dir / f"lariac6_{tile_id}_{h}.jpg"
    lc7_path = cache_dir / f"lariac7_{tile_id}_{h}.png"
    esri_path = cache_dir / f"esri_{tile_id}_{h}.jpg"

    sess = session or get_shared_session()
    bbox_str = f"{wx0:.2f},{wy0:.2f},{wx1:.2f},{wy1:.2f}"
    size_str = f"{w_px},{h_px}"

    src_img_name = SOURCE_IMAGE_NAME
    src_img_date = SOURCE_IMAGE_DATE
    prior_name = PRIOR_IMAGE_NAME
    prior_date = PRIOR_IMAGE_DATE

    rgb = None
    if rgb_path.exists() and rgb_path.stat().st_size >= 1000:
        rgb = np.array(Image.open(rgb_path).convert("RGB"))
    elif esri_path.exists() and esri_path.stat().st_size >= 1000:
        rgb = np.array(Image.open(esri_path).convert("RGB"))
        src_img_name = ESRI_IMAGE_NAME
        src_img_date = ESRI_IMAGE_DATE
    else:
        try:
            raw_rgb = _fetch_bytes(
                sess,
                LARIAC6_RGB_URL,
                {
                    "bbox": bbox_str,
                    "bboxSR": "3857",
                    "imageSR": "3857",
                    "size": size_str,
                    "format": "jpg",
                    "compressionQuality": 90,
                    "f": "image",
                },
                timeout=25,
                retries=2,
            )
            rgb_path.write_bytes(raw_rgb)
            rgb = np.array(Image.open(rgb_path).convert("RGB"))
        except Exception:
            if not allow_esri_fallback:
                raise
            # Truthful authorized Esri World Imagery Z19 fallback (rules/data-sources.md)
            rgb = _fetch_xyz_mosaic(ESRI_WORLD_IMAGERY_TILE, (wx0, wy0, wx1, wy1), 19, w_px, h_px, sess)
            Image.fromarray(rgb).save(esri_path, quality=90)
            src_img_name = ESRI_IMAGE_NAME
            src_img_date = ESRI_IMAGE_DATE

    lc7 = None
    if lc7_path.exists() and lc7_path.stat().st_size >= 500:
        lc7 = decode_lariac7_landcover(np.array(Image.open(lc7_path).convert("RGB")))
    else:
        if src_img_name == SOURCE_IMAGE_NAME:
            try:
                raw_lc7 = _fetch_bytes(
                    sess,
                    LARIAC7_LC_URL,
                    {
                        "bbox": bbox_str,
                        "bboxSR": "3857",
                        "imageSR": "3857",
                        "size": size_str,
                        "layers": "show:0",
                        "format": "png8",
                        "f": "image",
                    },
                    timeout=35,
                    retries=2,
                )
                lc7_path.write_bytes(raw_lc7)
                lc7 = decode_lariac7_landcover(np.array(Image.open(lc7_path).convert("RGB")))
            except Exception:
                lc7 = None
        if lc7 is None:
            lc7 = _derive_rgb_vegetation_prior(rgb)
            prior_name = f"{src_img_name}_spectral_prior"
            prior_date = src_img_date

    w_lon, s_lat = TO_4326_FROM_2229(x0, y0)
    e_lon, n_lat = TO_4326_FROM_2229(x1, y1)

    # ArcGIS ImageServer/exportImage and MapServer/export adjustAspectRatio=true (default)
    # symmetrically expands the narrower EPSG:3857 axis around its center to match (width / height).
    img_w = rgb.shape[1]
    img_h = rgb.shape[0]
    wx0_eff, wy0_eff, wx1_eff, wy1_eff = wx0, wy0, wx1, wy1
    if src_img_name == SOURCE_IMAGE_NAME and img_w > 0 and img_h > 0:
        span_x = wx1 - wx0
        span_y = wy1 - wy0
        target_ratio = float(img_w) / float(img_h)
        if span_y > 0 and (span_x / span_y) < target_ratio:
            new_span_x = span_y * target_ratio
            cx = 0.5 * (wx0 + wx1)
            wx0_eff, wx1_eff = cx - 0.5 * new_span_x, cx + 0.5 * new_span_x
        elif span_y > 0 and (span_x / span_y) > target_ratio:
            new_span_y = span_x / target_ratio
            cy = 0.5 * (wy0 + wy1)
            wy0_eff, wy1_eff = cy - 0.5 * new_span_y, cy + 0.5 * new_span_y

    shift_px, shift_ft, resp = estimate_georef_shift(rgb, lc7, actual_gsd_ft)

    return AerialTile(
        tile_id=tile_id,
        bbox_3857=(wx0_eff, wy0_eff, wx1_eff, wy1_eff),
        bbox_2229=(x0, y0, x1, y1),
        bbox_4326=(w_lon, s_lat, e_lon, n_lat),
        width=img_w,
        height=img_h,
        gsd_ft=round(actual_gsd_ft, 4),
        rgb=rgb,
        lc7=lc7,
        georef_shift_px=shift_px,
        georef_shift_ft=shift_ft,
        georef_response=resp,
        source_image=src_img_name,
        source_image_date=src_img_date,
        prior_image=prior_name,
        prior_image_date=prior_date,
    )


def fetch_mapillary_map_features(
    bbox_4326: tuple[float, float, float, float],
    cache_dir: Path,
    object_values: list[str] | None = None,
    limit: int = 1000,
    session: requests.Session | None = None,
) -> list[dict[str, Any]]:
    """Query Mapillary v4 map_features (crosswalks, signs, curb cuts, signals) with Bearer auth."""
    token = os.environ.get("MAPILLARY_ACCESS_TOKEN", "").strip()
    if not token:
        return []
    cache_dir.mkdir(parents=True, exist_ok=True)
    key = hashlib.sha256(
        json.dumps(
            {"b": [round(v, 5) for v in bbox_4326], "ov": sorted(object_values or []), "l": limit},
            sort_keys=True,
        ).encode()
    ).hexdigest()[:16]
    cache_file = cache_dir / f"mapillary_mf_{key}.json"
    if cache_file.exists():
        return json.loads(cache_file.read_text(encoding="utf-8"))

    url = f"{MAPILLARY_API_ROOT}/map_features"
    assert_allowed_imagery_url(url)
    params: dict[str, Any] = {
        "fields": "id,object_value,object_type,geometry,first_seen_at,last_seen_at",
        "bbox": f"{bbox_4326[0]:.6f},{bbox_4326[1]:.6f},{bbox_4326[2]:.6f},{bbox_4326[3]:.6f}",
        "limit": limit,
    }
    if object_values:
        params["object_values"] = ",".join(object_values)

    sess = session or get_shared_session()
    headers = {"Authorization": f"Bearer {token}"}
    rows: list[dict[str, Any]] = []
    for attempt in range(3):
        try:
            r = sess.get(url, params=params, headers=headers, timeout=25)
            if r.status_code == 200:
                rows = (r.json() or {}).get("data") or []
                break
            time.sleep(0.8 * (attempt + 1))
        except Exception:
            time.sleep(0.8 * (attempt + 1))
    cache_file.write_text(json.dumps(rows), encoding="utf-8")
    return rows


def fetch_mapillary_images_summary(
    bbox_4326: tuple[float, float, float, float],
    cache_dir: Path,
    limit: int = 200,
    session: requests.Session | None = None,
) -> dict[str, Any]:
    """Check Mapillary street-level image coverage (count & latest capture date) in bbox."""
    token = os.environ.get("MAPILLARY_ACCESS_TOKEN", "").strip()
    if not token:
        return {"count": 0, "latest_date": None, "points": []}
    cache_dir.mkdir(parents=True, exist_ok=True)
    key = hashlib.sha256(
        json.dumps({"b": [round(v, 5) for v in bbox_4326], "l": limit}, sort_keys=True).encode()
    ).hexdigest()[:16]
    cache_file = cache_dir / f"mapillary_img_{key}.json"
    if cache_file.exists():
        return json.loads(cache_file.read_text(encoding="utf-8"))

    url = f"{MAPILLARY_API_ROOT}/images"
    assert_allowed_imagery_url(url)
    params = {
        "fields": "id,captured_at,computed_geometry",
        "bbox": f"{bbox_4326[0]:.6f},{bbox_4326[1]:.6f},{bbox_4326[2]:.6f},{bbox_4326[3]:.6f}",
        "limit": limit,
    }
    sess = session or get_shared_session()
    headers = {"Authorization": f"Bearer {token}"}
    pts: list[list[float]] = []
    latest_ms = 0
    for attempt in range(3):
        try:
            r = sess.get(url, params=params, headers=headers, timeout=25)
            if r.status_code == 200:
                data = (r.json() or {}).get("data") or []
                for item in data:
                    ms = int(item.get("captured_at") or 0)
                    if ms > latest_ms:
                        latest_ms = ms
                    geom = item.get("computed_geometry") or {}
                    c = geom.get("coordinates")
                    if c and len(c) >= 2:
                        pts.append([round(float(c[0]), 6), round(float(c[1]), 6)])
                break
            time.sleep(0.8 * (attempt + 1))
        except Exception:
            time.sleep(0.8 * (attempt + 1))

    latest_date = None
    if latest_ms > 0:
        latest_date = time.strftime("%Y-%m-%d", time.gmtime(latest_ms / 1000.0))
    summary = {"count": len(pts), "latest_date": latest_date, "points": pts}
    cache_file.write_text(json.dumps(summary), encoding="utf-8")
    return summary
