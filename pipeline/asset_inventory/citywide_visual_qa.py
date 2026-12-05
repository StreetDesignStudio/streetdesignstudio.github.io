"""Engineering Visual QA Contact Sheet Generator for Citywide LA Arterial Roadway Inventory.

Renders real sub-foot aerial imagery (LARIAC6 2020 4-in / Esri World Imagery) with overlaid
extracted intersection control, leg bearings, curb-to-curb widths, observed RoadFrame markings,
and provenance badges across all 6 City of Los Angeles regions so engineers can visually
verify geometric alignment and classification accuracy against real aerial imagery.
"""
from __future__ import annotations

import json
import math
import sqlite3
from pathlib import Path
from typing import Any

import cv2
import numpy as np

from .aerial_cv import _DISK_CACHE_DIR, _download_tile, _is_valid_imagery_tile, lonlat_to_tile_float

DEFAULT_GPKG = Path("/tmp/sds_citywide_la_output/la-citywide-arterials.gpkg")

REGIONS_ORDER = [
    "San Fernando Valley",
    "Central Los Angeles",
    "Westside",
    "South Los Angeles",
    "Harbor Area",
    "Northeast Los Angeles",
]

CTRL_BGR = {
    "signalized": (74, 87, 0),       # #00574A dark teal
    "all_way_stop": (44, 50, 176),   # #B0322C red
    "two_way_stop": (235, 99, 37),   # #2563EB blue
    "pedestrian_beacon_hawkorrfb": (6, 119, 217),
    "yield_or_channelized": (237, 58, 124),
}


def _load_tile_for_qa(zoom: int, tx: int, ty: int) -> np.ndarray | None:
    for fname in (f"la_lariac6_2020_{zoom}_{tx}_{ty}.jpg", f"{zoom}_{tx}_{ty}.jpg"):
        p = _DISK_CACHE_DIR / fname
        if p.exists():
            img = cv2.imread(str(p), cv2.IMREAD_COLOR)
            if _is_valid_imagery_tile(img):
                return img
    _, img = _download_tile(zoom, tx, ty, allow_fallback=True, source_id="la_lariac6_2020")
    return img


def render_intersection_panel(row: dict[str, Any], panel_size: int = 440) -> np.ndarray:
    """Render one 440x440 visual QA panel over real sub-foot aerial ortho."""
    lon, lat = float(row["lon"]), float(row["lat"])
    zoom = 19
    tx_f, ty_f = lonlat_to_tile_float(lon, lat, zoom)
    tx0, ty0 = int(math.floor(tx_f)), int(math.floor(ty_f))
    fx, fy = tx_f - tx0, ty_f - ty0
    x_rng = [tx0 - 1, tx0] if fx < 0.5 else [tx0, tx0 + 1]
    y_rng = [ty0 - 1, ty0] if fy < 0.5 else [ty0, ty0 + 1]

    patch = np.zeros((512, 512, 3), dtype=np.uint8)
    for iy, ty in enumerate(y_rng):
        for ix, tx in enumerate(x_rng):
            t = _load_tile_for_qa(zoom, tx, ty)
            if _is_valid_imagery_tile(t):
                assert t is not None
                patch[iy * 256 : (iy + 1) * 256, ix * 256 : (ix + 1) * 256] = t

    cx = (tx_f - x_rng[0]) * 256.0
    cy = (ty_f - y_rng[0]) * 256.0
    ft_per_px = (156543.03392 * math.cos(math.radians(lat)) / (2 ** zoom)) * 3.28084

    # Crop 340x340 around intersection center (~275x275 ft) and scale to panel_size
    half_crop = 155
    x1 = max(0, min(512 - 2 * half_crop, int(round(cx - half_crop))))
    y1 = max(0, min(512 - 2 * half_crop, int(round(cy - half_crop))))
    crop = patch[y1 : y1 + 2 * half_crop, x1 : x1 + 2 * half_crop].copy()
    scale = panel_size / float(crop.shape[0])
    img = cv2.resize(crop, (panel_size, panel_size), interpolation=cv2.INTER_CUBIC)

    icx = int(round((cx - x1) * scale))
    icy = int(round((cy - y1) * scale))
    px_per_ft = scale / ft_per_px

    # Draw radiating legs, curb width envelope, and observed crosswalk/stop-bar indicators
    try:
        brgs = json.loads(row.get("leg_bearings_json") or "[]")
    except Exception:
        brgs = [0, 90, 180, 270]
    half_w = float(row.get("curb_width_ft") or (int(row.get("fused_lanes") or 4) * 11.0 + 10.0)) * 0.5
    for b in brgs[:4]:
        rad = math.radians(float(b))
        fx_v, fy_v = math.sin(rad), -math.cos(rad)
        nx_v, ny_v = math.cos(rad), math.sin(rad)
        # Centerline vector out to 95 ft
        p0 = (int(round(icx + 18 * px_per_ft * fx_v)), int(round(icy + 18 * px_per_ft * fy_v)))
        p1 = (int(round(icx + 95 * px_per_ft * fx_v)), int(round(icy + 95 * px_per_ft * fy_v)))
        cv2.line(img, p0, p1, (0, 255, 255), 2, cv2.LINE_AA)
        # Curb-to-curb width envelope (cyan dashed-like parallel lines)
        for sign in (-1.0, 1.0):
            c0 = (
                int(round(icx + (22 * fx_v + sign * half_w * nx_v) * px_per_ft)),
                int(round(icy + (22 * fy_v + sign * half_w * ny_v) * px_per_ft)),
            )
            c1 = (
                int(round(icx + (92 * fx_v + sign * half_w * nx_v) * px_per_ft)),
                int(round(icy + (92 * fy_v + sign * half_w * ny_v) * px_per_ft)),
            )
            cv2.line(img, c0, c1, (255, 220, 40), 2, cv2.LINE_AA)

    ctrl = str(row.get("control_type") or "uncontrolled")
    col = CTRL_BGR.get(ctrl, (100, 116, 139))
    cv2.circle(img, (icx, icy), 10, (255, 255, 255), -1, cv2.LINE_AA)
    cv2.circle(img, (icx, icy), 7, col, -1, cv2.LINE_AA)

    # Top header banner + bottom metric banner (crisp, readable at display size)
    cv2.rectangle(img, (0, 0), (panel_size, 44), (15, 23, 42), -1)
    cv2.putText(img, f"{row['region']} — {row['label'][:34]}", (8, 17), cv2.FONT_HERSHEY_SIMPLEX, 0.44, (255, 255, 255), 1, cv2.LINE_AA)
    cv2.putText(
        img,
        f"{ctrl.upper()} ({int(round(float(row['control_confidence'] or 0)*100))}%) · {row['fused_lanes']}L · Curb {row['curb_width_ft'] or 'est'}'",
        (8, 35), cv2.FONT_HERSHEY_SIMPLEX, 0.40, (167, 243, 208), 1, cv2.LINE_AA,
    )

    cv2.rectangle(img, (0, panel_size - 38), (panel_size, panel_size), (15, 23, 42), -1)
    agree = int(round(float(row.get("prior_vs_aerial_agreement") or 0) * 100))
    occ = int(round(float(row.get("shadow_canopy_frac") or 0) * 100))
    cv2.putText(
        img,
        f"Obs: CW={row['observed_crosswalks']} SB={row['observed_stop_bars']} LL={row['observed_lane_lines']} DYCL={row['observed_dycl']} | Ramps={row['ada_ramps_count']}",
        (8, panel_size - 22), cv2.FONT_HERSHEY_SIMPLEX, 0.37, (241, 245, 249), 1, cv2.LINE_AA,
    )
    cv2.putText(
        img,
        f"Agree={agree}% · Occ={occ}% · {row['review_status']} · {row['aerial_source']}",
        (8, panel_size - 7), cv2.FONT_HERSHEY_SIMPLEX, 0.35, (148, 163, 184), 1, cv2.LINE_AA,
    )
    return img


def generate_citywide_qa_contact_sheet(
    gpkg_path: Path = DEFAULT_GPKG,
    out_png: Path = Path("/tmp/sds_citywide_la_output/citywide-la-visual-qa-6regions.png"),
) -> dict[str, Any]:
    conn = sqlite3.connect(str(gpkg_path))
    conn.row_factory = sqlite3.Row
    panels: list[np.ndarray] = []
    chosen: list[dict[str, Any]] = []

    for reg in REGIONS_ORDER:
        row = conn.execute(
            """SELECT * FROM arterial_intersections
               WHERE region = ? AND aerial_scanned = 1 AND curb_width_ft IS NOT NULL
                 AND label LIKE '%/%' AND observed_crosswalks >= 1
               ORDER BY prior_vs_aerial_agreement DESC, observed_lane_lines DESC
               LIMIT 1""",
            (reg,),
        ).fetchone()
        if row is None:
            row = conn.execute(
                "SELECT * FROM arterial_intersections WHERE region = ? AND aerial_scanned = 1 LIMIT 1",
                (reg,),
            ).fetchone()
        if row is not None:
            d = dict(row)
            panels.append(render_intersection_panel(d, panel_size=440))
            chosen.append({
                "region": d["region"],
                "label": d["label"],
                "lon": d["lon"],
                "lat": d["lat"],
                "control_type": d["control_type"],
                "curb_width_ft": d["curb_width_ft"],
                "fused_lanes": d["fused_lanes"],
                "observed_crosswalks": d["observed_crosswalks"],
                "observed_lane_lines": d["observed_lane_lines"],
                "agreement": d["prior_vs_aerial_agreement"],
                "review_status": d["review_status"],
            })
    conn.close()

    if len(panels) < 6:
        while len(panels) < 6:
            panels.append(np.zeros((440, 440, 3), dtype=np.uint8))

    top = np.hstack(panels[:3])
    bot = np.hstack(panels[3:6])
    grid = np.vstack([top, bot])
    out_png.parent.mkdir(parents=True, exist_ok=True)
    cv2.imwrite(str(out_png), grid)
    return {"contact_sheet_png": str(out_png), "samples": chosen}


if __name__ == "__main__":
    res = generate_citywide_qa_contact_sheet()
    print(json.dumps(res, indent=2))
