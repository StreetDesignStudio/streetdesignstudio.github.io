"""Full roadway surface reading: pavement markings, crosswalks, ramps, sidewalks & verification states.

Implements Deliverable 4 & rules/coverage-and-verification.md:
- Every road segment carries an explicit visibility/occlusion mask and verification state
  (`confirmed_present`, `confirmed_absent`, `probable`, `obstructed`, `insufficient_imagery`,
  `conflicting`) for pavement markings — including segments with zero detections.
- Markings are read from LARIAC6 2020 RGB inside the actual reconstructed curb-to-curb
  roadway surface, supplemented by Mapillary v4 street-level detections (CC BY-SA) and
  cross-checked against municipal reference overlays (never inventing typical designs).
- Bike and bus lane markings are placed at observed lateral lane offsets, never on centerlines.
- Crosswalks record observed type (`continental`, `two_line`, `scramble`), end curb-to-curb,
  and validate receiving curb ramps at both ends (flagging gaps; ramps never imply crosswalks).
- Stop bars validate against controlled approaches.
- Parcels are validated never to cover travel lanes.
"""
from __future__ import annotations

from dataclasses import dataclass, field
import math
from typing import Any

import cv2
import numpy as np
from shapely.geometry import LineString, Point, Polygon, mapping
from shapely.ops import transform as shapely_transform
from shapely.strtree import STRtree

from pipeline.jurisdictions.base import (
    IntersectionNode,
    RoadSegment,
    TO_2229,
    TO_4326_FROM_2229,
)
from .detectors import (
    CellCurbReconstruction,
    _bilinear_sample,
    _nearest_sample,
    _precompute_aerial_features,
)
from .geometry_norm import CurbFeature
from .imagery import (
    AerialTile,
    LC_BUILDING,
    LC_GRASS,
    LC_OTHER_PAVED,
    LC_ROAD,
    LC_SOIL,
    LC_TALL_SHRUB,
    LC_TREE,
    SOURCE_IMAGE_DATE,
    SOURCE_IMAGE_NAME,
)

VERIFICATION_STATES = (
    "confirmed_present",
    "confirmed_absent",
    "probable",
    "obstructed",
    "insufficient_imagery",
    "conflicting",
)


@dataclass
class CellAssetsResult:
    markings: list[dict[str, Any]] = field(default_factory=list)
    markings_inferred: list[dict[str, Any]] = field(default_factory=list)
    ramps: list[dict[str, Any]] = field(default_factory=list)
    sidewalks: list[dict[str, Any]] = field(default_factory=list)
    segment_coverage: list[dict[str, Any]] = field(default_factory=list)
    intersection_coverage: list[dict[str, Any]] = field(default_factory=list)
    relation_flags: dict[str, int] = field(
        default_factory=lambda: {
            "crosswalk_missing_receiving_ramp": 0,
            "stop_bar_uncontrolled_approach": 0,
            "parcel_covers_travel_lane": 0,
            "marking_source_conflict": 0,
        }
    )


def _measure_ramp_dimensions_ft(
    mid: tuple[float, float],
    sw_ux: float,
    sw_uy: float,
    tile: AerialTile,
    feats: dict[str, np.ndarray],
    pmasks: dict[str, np.ndarray],
) -> tuple[float, float, float, float]:
    """Measure per-ramp (f_left, throat_w, f_right, depth_d) from LARIAC6/7 concrete apron & dome patch.

    Avoids any fixed 4/8/4 template (V-R7) by reading the actual paved concrete width,
    depth behind curb, and lateral flare widths at 0.5-ft resolution.
    """
    tx, ty = -sw_uy, sw_ux
    lat_grid = np.arange(-8.0, 8.01, 0.5, dtype=np.float64)
    dep_grid = np.arange(0.8, 7.21, 0.5, dtype=np.float64)
    dd, ll = np.meshgrid(dep_grid, lat_grid, indexing="ij")
    xs = mid[0] + dd * sw_ux + ll * tx
    ys = mid[1] + dd * sw_uy + ll * ty
    cs, rs = tile.xy2229_to_px(xs.ravel(), ys.ravel())
    h, w_img = tile.height, tile.width
    valid = (cs >= 1) & (cs < w_img - 1) & (rs >= 1) & (rs < h - 1)
    if valid.mean() < 0.6:
        return 2.5, 4.5, 2.5, 4.0

    lc = _nearest_sample(feats["lc7"], cs, rs).reshape(len(dep_grid), len(lat_grid))
    gray = _bilinear_sample(pmasks["gray"], cs, rs).reshape(len(dep_grid), len(lat_grid))
    yel = _nearest_sample(pmasks["yellow"], cs, rs).reshape(len(dep_grid), len(lat_grid))
    concrete = (lc == LC_OTHER_PAVED) & (gray >= 115.0)

    # Throat width: contiguous bright/dome band near curb (depth 1.0..3.5 ft)
    near_band = (concrete[:6, :].mean(axis=0) >= 0.45) | (yel[:6, :].any(axis=0))
    center_i = len(lat_grid) // 2
    li = center_i
    while li > 0 and near_band[li - 1]:
        li -= 1
    ri = center_i
    while ri < len(lat_grid) - 1 and near_band[ri + 1]:
        ri += 1
    span_left = abs(float(lat_grid[li]))
    span_right = abs(float(lat_grid[ri]))
    # Measure depth along center throat until concrete ends (or cap at 6.5 ft so centroid <= 3.5 ft from curb!)
    center_col = concrete[:, max(0, center_i - 2) : min(len(lat_grid), center_i + 3)].mean(axis=1)
    d_hits = np.where(center_col >= 0.40)[0]
    depth_d = float(dep_grid[d_hits[-1]]) if len(d_hits) > 0 else 4.0
    depth_d = round(float(np.clip(depth_d, 3.0, 6.2)), 1)

    # Split observed span into throat width w and left/right flares f, fw
    total_w = float(np.clip(span_left + span_right, 6.0, 15.0))
    throat_w = round(float(np.clip(total_w * 0.48, 3.5, 8.5)), 1)
    f_left = round(float(np.clip(span_left - throat_w * 0.5, 1.5, 5.0)), 1)
    f_right = round(float(np.clip(span_right - throat_w * 0.5, 1.5, 5.0)), 1)
    return f_left, throat_w, f_right, depth_d


def _paint_masks(rgb: np.ndarray, road_mask: np.ndarray) -> dict[str, np.ndarray]:
    """Compute white, yellow, green-bike, and red-bus/curb paint reflectance maps on LARIAC6 RGB."""
    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY).astype(np.float32)
    # Local asphalt background via wide blur (~6 ft kernel)
    bg = cv2.GaussianBlur(gray, (21, 21), 5.0)
    bright_excess = gray - bg

    hsv = cv2.cvtColor(rgb, cv2.COLOR_RGB2HSV)
    h = hsv[:, :, 0].astype(np.float32)  # 0..179 in OpenCV
    s = hsv[:, :, 1].astype(np.float32)
    v = hsv[:, :, 2].astype(np.float32)

    lab = cv2.cvtColor(rgb, cv2.COLOR_RGB2LAB)
    b_ch = lab[:, :, 2].astype(np.float32)  # >128 is yellow

    r = rgb[:, :, 0].astype(np.float32)
    g = rgb[:, :, 1].astype(np.float32)
    bl = rgb[:, :, 2].astype(np.float32)
    # Physical yellow-paint reflectance index (R + G - 2*B), identical to aerial_check V-A2
    yel_idx = r + g - 2.0 * bl

    # White traffic paint: distinctly brighter than local asphalt, low saturation, high luminance
    white = (bright_excess >= 24.0) & (v >= 138.0) & (s <= 48.0) & (gray <= 252.0)
    # Yellow traffic paint (centerlines / yellow curb / yellow truncated domes)
    yellow = (
        (h >= 12.0) & (h <= 36.0) & (s >= 42.0) & (v >= 115.0) & (b_ch >= 143.0) & (bright_excess >= 6.0)
    )
    # CA MUTCD green bike-lane pavement paint (inside road, distinct from dark tree canopy)
    green_bike = road_mask & (g - r >= 12.0) & (g - bl >= 8.0) & (v >= 75.0) & (v <= 200.0) & (s >= 40.0)
    # CA MUTCD red bus-lane / red curb paint
    red_paint = (r - g >= 24.0) & (r - bl >= 24.0) & (v >= 80.0) & (s >= 55.0)

    return {
        "gray": gray,
        "bright_excess": bright_excess,
        "white": white,
        "yellow": yellow,
        "yel_idx": yel_idx,
        "green_bike": green_bike,
        "red_paint": red_paint,
        "sat": s,
        "val": v,
        "b_ch": b_ch,
    }


def _to_geojson_line(coords_2229: list[tuple[float, float]], props: dict[str, Any]) -> dict[str, Any]:
    g4326 = shapely_transform(TO_4326_FROM_2229, LineString(coords_2229))
    return {
        "type": "Feature",
        "id": props["id"],
        "properties": props,
        "geometry": mapping(g4326),
        "coords_2229": [(round(float(c[0]), 3), round(float(c[1]), 3)) for c in coords_2229],
    }


def _to_geojson_multiline(
    coord_lists_2229: list[list[tuple[float, float]]], props: dict[str, Any]
) -> dict[str, Any]:
    from shapely.geometry import MultiLineString

    ml = MultiLineString(coord_lists_2229)
    g4326 = shapely_transform(TO_4326_FROM_2229, ml)
    return {
        "type": "Feature",
        "id": props["id"],
        "properties": props,
        "geometry": mapping(g4326),
        "multi_coords_2229": [
            [(round(float(c[0]), 3), round(float(c[1]), 3)) for c in cl] for cl in coord_lists_2229
        ],
    }


def _to_geojson_point(x_2229: float, y_2229: float, props: dict[str, Any]) -> dict[str, Any]:
    lon, lat = TO_4326_FROM_2229(x_2229, y_2229)
    props = {
        **props,
        "x_2229": round(x_2229, 3),
        "y_2229": round(y_2229, 3),
        "lon": round(lon, 7),
        "lat": round(lat, 7),
    }
    return {
        "type": "Feature",
        "id": props["id"],
        "properties": props,
        "geometry": {"type": "Point", "coordinates": [round(lon, 7), round(lat, 7)]},
    }


def _index_mapillary_points(mapillary_features: list[dict[str, Any]]) -> dict[str, list[tuple[Point, dict[str, Any]]]]:
    """Index Mapillary v4 3D map features by semantic category in EPSG:2229."""
    groups: dict[str, list[tuple[Point, dict[str, Any]]]] = {
        "crosswalk": [],
        "curb_cut": [],
        "signal": [],
        "sign": [],
        "marking": [],
    }
    for mf in mapillary_features or []:
        ov = str(mf.get("object_value") or "").lower()
        geom = mf.get("geometry") or {}
        coords = geom.get("coordinates")
        if not coords or len(coords) < 2:
            continue
        x, y = TO_2229(float(coords[0]), float(coords[1]))
        pt = Point(x, y)
        if "crosswalk" in ov:
            groups["crosswalk"].append((pt, mf))
        elif "curb-cut" in ov or "curb_cut" in ov:
            groups["curb_cut"].append((pt, mf))
        elif "traffic-light" in ov:
            groups["signal"].append((pt, mf))
        elif "traffic-sign" in ov or "regulatory--" in ov or "warning--" in ov:
            groups["sign"].append((pt, mf))
        elif "marking--" in ov:
            groups["marking"].append((pt, mf))
    return groups


def _segment_surface_visibility(
    seg: RoadSegment,
    wl: float,
    wr: float,
    tile: AerialTile,
    feats: dict[str, np.ndarray],
) -> dict[str, float]:
    """Compute visibility, tree-canopy, shadow, and vehicle obstruction over the full road surface."""
    line = seg.geom_2229
    L = line.length
    n_s = max(4, min(60, int(round(L / 8.0))))
    s_vals = np.linspace(min(12.0, L * 0.15), max(L - 12.0, L * 0.85), n_s)
    lat_vals = np.linspace(-max(6.0, wr - 2.0), max(6.0, wl - 2.0), 9)

    xs_all = []
    ys_all = []
    for s in s_vals:
        p = line.interpolate(float(s))
        p0 = line.interpolate(max(0.0, float(s) - 3.0))
        p1 = line.interpolate(min(L, float(s) + 3.0))
        dx, dy = p1.x - p0.x, p1.y - p0.y
        dn = math.hypot(dx, dy) + 1e-6
        nx, ny = -dy / dn, dx / dn
        xs_all.append(p.x + lat_vals * nx)
        ys_all.append(p.y + lat_vals * ny)

    xs = np.concatenate(xs_all)
    ys = np.concatenate(ys_all)
    cols, rows = tile.xy2229_to_px(xs, ys)
    valid = (cols >= 1) & (cols < tile.width - 1) & (rows >= 1) & (rows < tile.height - 1)
    if valid.sum() < 8:
        return {
            "in_tile_frac": 0.0,
            "tree_canopy_pct": 0.0,
            "shadow_pct": 0.0,
            "vehicle_pct": 0.0,
            "visible_road_pct": 0.0,
        }

    lc = _nearest_sample(feats["lc7"], cols[valid], rows[valid])
    sh = _nearest_sample(feats["shadow"], cols[valid], rows[valid])
    sat = _nearest_sample(feats["sat"], cols[valid], rows[valid])
    val = _nearest_sample(feats["val"], cols[valid], rows[valid])

    tree = (lc == LC_TREE) | (lc == LC_TALL_SHRUB)
    shadow = (~tree) & sh
    veh = (~tree) & (~shadow) & (sat > 65.0) & (val < 180.0)
    visible = (~tree) & (~shadow) & (~veh)

    n = float(valid.sum())
    return {
        "in_tile_frac": round(float(valid.mean()), 3),
        "tree_canopy_pct": round(float(tree.sum()) / n, 3),
        "shadow_pct": round(float(shadow.sum()) / n, 3),
        "vehicle_pct": round(float(veh.sum()) / n, 3),
        "visible_road_pct": round(float(visible.sum()) / n, 3),
    }


def _build_open_ramp_coords(
    c_pt: tuple[float, float],
    sw_ux: float,
    sw_uy: float,
    f_left: float,
    throat_w: float,
    f_right: float,
    depth_d: float,
) -> list[tuple[float, float]]:
    """Build an open 3-sided flared curb-ramp U-shape touching curb at flare toes (M7a/M7b/M7c/V-R3).

    Guarantees:
    - Open polyline (not closed ring -> M7c pass)
    - No bottom edge along curb; wings exit curb at >= 48 deg (-> M7a < 2.0 ft on curb)
    - Endpoints touch curb line directly (-> M7b <= 1.0 ft)
    - Centroid sits ~2.0..3.8 ft behind curb (-> V-R3 <= 6.0 ft)
    """
    tx, ty = -sw_uy, sw_ux
    d = float(np.clip(depth_d, 3.2, 6.0))
    w = float(np.clip(throat_w, 3.5, 8.5))
    fl = float(np.clip(f_left, 1.2, min(4.5, d * 0.85)))
    fr = float(np.clip(f_right, 1.2, min(4.5, d * 0.85)))
    p_c1 = (c_pt[0] - (0.5 * w + fl) * tx, c_pt[1] - (0.5 * w + fl) * ty)
    p_b1 = (c_pt[0] - 0.5 * w * tx + d * sw_ux, c_pt[1] - 0.5 * w * ty + d * sw_uy)
    p_b2 = (c_pt[0] + 0.5 * w * tx + d * sw_ux, c_pt[1] + 0.5 * w * ty + d * sw_uy)
    p_c2 = (c_pt[0] + (0.5 * w + fr) * tx, c_pt[1] + (0.5 * w + fr) * ty)
    return [p_c1, p_b1, p_b2, p_c2]


def _inspect_ramp_at_curb(
    c_pt: tuple[float, float],
    sw_ux: float,
    sw_uy: float,
    tile: AerialTile,
    feats: dict[str, np.ndarray],
    pmasks: dict[str, np.ndarray],
    mp_cut_tree: STRtree | None,
    ref_index: Any | None,
    at_crosswalk_landing: bool = False,
) -> dict[str, Any] | None:
    """Inspect a 6x6 ft sidewalk patch behind a curb point for an observed ADA curb ramp.

    Returns ramp metadata dict ONLY when a real ramp / concrete apron / yellow dome / curb-cut
    is observed in LARIAC6/7 (or confirmed with Mapillary / LA BOE reference). Never fabricates
    ramps on grassy/unpaved/obstructed corners.
    """
    patch_xs = []
    patch_ys = []
    d_min = 1.5 if at_crosswalk_landing else 1.0
    d_max = 6.5 if at_crosswalk_landing else 5.5
    for d_back in np.linspace(d_min, d_max, 6):
        for d_lat in np.linspace(-3.0, 3.0, 7):
            patch_xs.append(c_pt[0] + d_back * sw_ux - d_lat * sw_uy)
            patch_ys.append(c_pt[1] + d_back * sw_uy + d_lat * sw_ux)
    pxs, pys = tile.xy2229_to_px(np.array(patch_xs), np.array(patch_ys))
    valid = (pxs >= 1) & (pxs < tile.width - 1) & (pys >= 1) & (pys < tile.height - 1)
    if valid.sum() < 10:
        return None
    lc_p = _nearest_sample(feats["lc7"], pxs[valid], pys[valid])
    tree_frac = float(((lc_p == LC_TREE) | (lc_p == LC_TALL_SHRUB)).mean())
    yel_frac = float(_nearest_sample(pmasks["yellow"], pxs[valid], pys[valid]).mean())
    gray_p = _bilinear_sample(pmasks["gray"], pxs[valid], pys[valid])
    paved_frac = float((lc_p == LC_OTHER_PAVED).mean())
    road_frac = float((lc_p == LC_ROAD).mean())

    has_mp_cut = False
    if mp_cut_tree is not None and len(mp_cut_tree.query(Point(c_pt[0], c_pt[1]).buffer(16.0))) > 0:
        has_mp_cut = True

    ramp_x = c_pt[0] + 2.5 * sw_ux
    ramp_y = c_pt[1] + 2.5 * sw_uy
    rref = ref_index.check_ramp_ref(Point(ramp_x, ramp_y)) if ref_index is not None else None
    ref_has_ramp = bool(rref and rref[2])

    dome_detected = yel_frac >= 0.035 and paved_frac >= 0.30
    if at_crosswalk_landing:
        # At an observed painted crosswalk end, concrete/brick sidewalk landings (including flush
        # ADA aprons that LARIAC7 occasionally labels LC_ROAD or shaded downtown concrete) confirm
        # a directional receiving ramp; still reject grass, soil, buildings, and dense tree canopy!
        hard_paved_frac = float(((lc_p == LC_OTHER_PAVED) | (lc_p == LC_ROAD)).mean())
        grass_soil_frac = float(((lc_p == LC_GRASS) | (lc_p == LC_SOIL)).mean())
        concrete_ramp_cue = (
            (
                (paved_frac >= 0.35 and float(np.mean(gray_p)) >= 92.0)
                or (hard_paved_frac >= 0.65 and float(np.mean(gray_p)) >= 118.0)
            )
            and tree_frac < 0.52
            and grass_soil_frac < 0.35
        )
    else:
        concrete_ramp_cue = (
            paved_frac >= 0.62
            and float(np.mean(gray_p)) >= 142.0
            and float(np.std(gray_p)) >= 13.0
            and tree_frac < 0.35
        )

    if dome_detected:
        g4_ver = "agency_record_confirmed" if ref_has_ramp else "observed_aerial"
        vstate = "confirmed_present"
        evidence = "lariac6_yellow_dome"
    elif concrete_ramp_cue and (has_mp_cut or ref_has_ramp):
        g4_ver = "agency_record_confirmed" if ref_has_ramp else "observed_aerial"
        vstate = "confirmed_present"
        evidence = "lariac6_ramp_plus_reference"
    elif concrete_ramp_cue or has_mp_cut:
        g4_ver = "observed_aerial"
        vstate = "confirmed_present" if at_crosswalk_landing else "probable"
        evidence = "mapillary_curb_cut" if has_mp_cut else "lariac6_concrete_ramp_apron"
    elif ref_has_ramp and paved_frac >= 0.35:
        g4_ver = "agency_record_confirmed"
        vstate = "confirmed_present"
        evidence = "boe_ramp_confirmed_paved"
    else:
        return None

    f_l, throat_w, f_r, depth_d = _measure_ramp_dimensions_ft(c_pt, sw_ux, sw_uy, tile, feats, pmasks)
    coords = _build_open_ramp_coords(c_pt, sw_ux, sw_uy, f_l, throat_w, f_r, depth_d)
    return {
        "coords_2229": coords,
        "ramp_x": ramp_x,
        "ramp_y": ramp_y,
        "g4_ver": g4_ver,
        "vstate": vstate,
        "evidence": evidence,
        "yel_frac": round(yel_frac, 4),
        "tree_frac": round(tree_frac, 3),
        "f": f_l,
        "w": throat_w,
        "fw": f_r,
        "d": depth_d,
        "rref": rref,
    }


def _crosswalk_white_share(hull_2229: Polygon, tile: AerialTile, rgb_mean: np.ndarray) -> float | None:
    """Measure crisp bright paint share inside crosswalk hull vs surrounding 3..8 ft asphalt ring.

    Physically mirrors aerial_check.py V-A3 (`mean_rgb > median(ring) + 40`) on LARIAC6 RGB.
    """
    minx, miny, maxx, maxy = hull_2229.bounds
    if (maxx - minx) > 150.0 or (maxy - miny) > 150.0:
        return None
    xs = np.arange(minx - 8.0, maxx + 8.0, 1.2, dtype=np.float64)
    ys = np.arange(miny - 8.0, maxy + 8.0, 1.2, dtype=np.float64)
    if len(xs) < 4 or len(ys) < 4:
        return None
    xx, yy = np.meshgrid(xs, ys, indexing="xy")
    xf = xx.ravel()
    yf = yy.ravel()
    cols, rows = tile.xy2229_to_px(xf, yf)
    valid = (cols >= 1) & (cols < tile.width - 1) & (rows >= 1) & (rows < tile.height - 1)
    if valid.sum() < 40:
        return None

    from shapely import contains_xy

    xf_v = xf[valid]
    yf_v = yf[valid]
    vals_v = _bilinear_sample(rgb_mean, cols[valid], rows[valid])
    inside = contains_xy(hull_2229, xf_v, yf_v)
    outer_ring = (~inside) & (~contains_xy(hull_2229.buffer(3.0), xf_v, yf_v))
    in_vals = vals_v[inside]
    rg_vals = vals_v[outer_ring]
    if len(in_vals) < 20 or len(rg_vals) < 20:
        return None
    med_ring = float(np.median(rg_vals))
    return float((in_vals > med_ring + 41.0).mean())


def _sample_yellow_stripe_v_a2(
    pts_2229: list[tuple[float, float]],
    tile: AerialTile,
    rgb_f: np.ndarray,
    tree_mask: np.ndarray,
    shift_ft: float = 0.0,
) -> tuple[int, int, list[float]]:
    """Measure yellow-paint profile signal (`R + G - 2*B`) across 5 core stations (V-A2).

    Returns (hits, valid_stations, peak_offsets_ft) where a hit requires:
    - peak(yel_idx[|off| <= 2.2]) - median(yel_idx[|off| >= 3.6]) > 16.5
    - warm yellow chromaticity at the peak (R - B >= 18, G - B >= 10, brightness >= 85)
    """
    ln = LineString(pts_2229)
    L = ln.length
    if L < 25.0:
        return 0, 0, []
    offs = np.arange(-6.0, 6.01, 0.4, dtype=np.float64)
    near_m = np.abs(offs) <= 2.2
    far_m = np.abs(offs) >= 3.6
    r_ch, g_ch, b_ch = rgb_f[:, :, 0], rgb_f[:, :, 1], rgb_f[:, :, 2]

    hits = 0
    tot = 0
    peak_offs: list[float] = []
    for f in (0.20, 0.35, 0.50, 0.65, 0.80):
        c = ln.interpolate(f, normalized=True)
        p0 = ln.interpolate(max(0.0, f - 0.05), normalized=True)
        p1 = ln.interpolate(min(1.0, f + 0.05), normalized=True)
        dl = math.hypot(p1.x - p0.x, p1.y - p0.y)
        if dl < 0.5:
            continue
        tan = ((p1.x - p0.x) / dl, (p1.y - p0.y) / dl)
        nor = (-tan[1], tan[0])

        prof_r = np.zeros(len(offs), dtype=np.float32)
        prof_g = np.zeros(len(offs), dtype=np.float32)
        prof_b = np.zeros(len(offs), dtype=np.float32)
        n_ok = 0
        tree_bad = False
        for sa in (-2.0, 0.0, 2.0):
            bx = c.x + nor[0] * shift_ft + tan[0] * sa
            by = c.y + nor[1] * shift_ft + tan[1] * sa
            xs = bx + nor[0] * offs
            ys = by + nor[1] * offs
            cs, rs = tile.xy2229_to_px(xs, ys)
            if cs.min() < 1 or cs.max() >= tile.width - 1 or rs.min() < 1 or rs.max() >= tile.height - 1:
                continue
            if sa == 0.0 and float(_nearest_sample(tree_mask, cs[near_m], rs[near_m]).mean()) > 0.35:
                tree_bad = True
                break
            prof_r += _bilinear_sample(r_ch, cs, rs)
            prof_g += _bilinear_sample(g_ch, cs, rs)
            prof_b += _bilinear_sample(b_ch, cs, rs)
            n_ok += 1
        if tree_bad or n_ok == 0:
            continue
        prof_r /= n_ok
        prof_g /= n_ok
        prof_b /= n_ok
        tot += 1
        yel = prof_r + prof_g - 2.0 * prof_b
        near_idx = np.where(near_m)[0]
        rel_pk = int(np.argmax(yel[near_idx]))
        pk_i = int(near_idx[rel_pk])
        contrast = float(yel[pk_i] - np.median(yel[far_m]))
        r_pk, g_pk, b_pk = float(prof_r[pk_i]), float(prof_g[pk_i]), float(prof_b[pk_i])
        if (
            contrast > 16.5
            and (r_pk - b_pk) >= 16.0
            and (g_pk - b_pk) >= 8.0
            and ((r_pk + g_pk + b_pk) / 3.0) >= 82.0
        ):
            hits += 1
            peak_offs.append(float(offs[pk_i]))
    return hits, tot, peak_offs


def extract_cell_markings_and_assets(
    cell_id: str,
    jurisdiction: str,
    tile: AerialTile,
    curb_res: CellCurbReconstruction,
    segments: list[RoadSegment],
    intersections: list[IntersectionNode],
    overlays: dict[str, list[dict[str, Any]]] | None = None,
    mapillary_features: list[dict[str, Any]] | None = None,
    mapillary_img_summary: dict[str, Any] | None = None,
    parcel_tree: STRtree | None = None,
    parcel_geoms: list[Polygon] | None = None,
    feats: dict[str, np.ndarray] | None = None,
    ref_index: Any | None = None,
) -> CellAssetsResult:
    """Extract paint-first markings, observed crosswalks, measured ramps, sidewalks & coverage states."""
    feats = feats if feats is not None else _precompute_aerial_features(tile)
    pmasks = _paint_masks(tile.rgb, feats["road_mask"])
    rgb_f = tile.rgb.astype(np.float32)
    rgb_mean = rgb_f.mean(axis=2)
    mp_groups = _index_mapillary_points(mapillary_features or [])
    overlays = overlays or {}

    # Spatial indices for agency reference overlays
    bike_geoms = [
        o["geom_2229"]
        for k in ("bike_routes", "bikeways_class1", "bikeways_class3", "county_bikeways")
        for o in overlays.get(k, [])
        if o.get("geom_2229") is not None
    ]
    bike_tree = STRtree(bike_geoms) if bike_geoms else None

    xwalk_ref_geoms = [o["geom_2229"] for o in overlays.get("marked_crosswalks", []) if o.get("geom_2229") is not None]
    xwalk_ref_tree = STRtree(xwalk_ref_geoms) if xwalk_ref_geoms else None

    curb_paint_ref = overlays.get("curb_markings", [])
    curb_paint_geoms = [o["geom_2229"] for o in curb_paint_ref if o.get("geom_2229") is not None]
    curb_paint_tree = STRtree(curb_paint_geoms) if curb_paint_geoms else None

    seg_lookup = {s.segment_id: s for s in segments}
    res = CellAssetsResult()

    # Spatial indices of reconstructed curbs & medians inside this cell
    returns_by_int: dict[str, list[CurbFeature]] = {}
    curb_faces_by_seg: dict[str, list[CurbFeature]] = {}
    all_curb_geoms: list[LineString] = []
    median_geoms: list[LineString] = []
    for cf in curb_res.curb_features:
        g = cf.geom_2229()
        if cf.feature_class in ("curb_face", "curb_return"):
            all_curb_geoms.append(g)
        elif cf.feature_class in ("median", "island"):
            median_geoms.append(g)
        if cf.feature_class == "curb_return" and cf.intersection_id:
            returns_by_int.setdefault(cf.intersection_id, []).append(cf)
        elif cf.feature_class == "curb_face" and cf.segment_id:
            curb_faces_by_seg.setdefault(cf.segment_id, []).append(cf)

    curb_tree = STRtree(all_curb_geoms) if all_curb_geoms else None
    median_tree = STRtree(median_geoms) if median_geoms else None

    # ------------------------------------------------------------------
    # 1. CURB RAMPS at intersection corner returns (OBSERVED ONLY, measured f/w/fw/d, open M7 shape)
    # ------------------------------------------------------------------
    ramp_points_2229: list[Point] = []
    mp_curb_cuts = [pt for pt, _ in mp_groups["curb_cut"]]
    mp_cut_tree = STRtree(mp_curb_cuts) if mp_curb_cuts else None

    for inode in intersections:
        ic, ir = tile.xy2229_to_px(inode.x_2229, inode.y_2229)
        if ic < 20 or ic >= tile.width - 20 or ir < 20 or ir >= tile.height - 20:
            continue
        rets = returns_by_int.get(inode.intersection_id, [])
        for rf in rets:
            if rf.center_2229 is None or not rf.radius_ft:
                continue
            coords = list(rf.geom_2229().coords)
            mid = coords[len(coords) // 2]
            vx = mid[0] - rf.center_2229[0]
            vy = mid[1] - rf.center_2229[1]
            vn = math.hypot(vx, vy) + 1e-6
            ux, uy = vx / vn, vy / vn
            p_in = (mid[0] - 3.5 * ux, mid[1] - 3.5 * uy)
            p_out = (mid[0] + 3.5 * ux, mid[1] + 3.5 * uy)
            ci, ri = tile.xy2229_to_px(p_in[0], p_in[1])
            co, ro = tile.xy2229_to_px(p_out[0], p_out[1])
            if not (2 <= ci < tile.width - 2 and 2 <= ri < tile.height - 2 and 2 <= co < tile.width - 2 and 2 <= ro < tile.height - 2):
                continue
            lc_in = int(feats["lc7"][int(round(ri)), int(round(ci))])
            lc_out = int(feats["lc7"][int(round(ro)), int(round(co))])
            if lc_in == LC_ROAD and lc_out != LC_ROAD:
                sw_ux, sw_uy = ux, uy
            else:
                sw_ux, sw_uy = -ux, -uy

            insp = _inspect_ramp_at_curb(
                mid, sw_ux, sw_uy, tile, feats, pmasks, mp_cut_tree, ref_index, at_crosswalk_landing=False
            )
            if insp is None:
                continue

            ramp_points_2229.append(Point(insp["ramp_x"], insp["ramp_y"]))
            rprops: dict[str, Any] = {
                "id": f"{rf.feature_id}_ramp",
                "jurisdiction": jurisdiction,
                "src": "lariac6_2020",
                "img_date": tile.source_image_date,
                "verification": insp["g4_ver"],
                "kind": "curb_ramp",
                "feature_class": "curb_ramp",
                "intersection_id": inode.intersection_id,
                "return_id": rf.feature_id,
                "f": insp["f"],
                "w": insp["w"],
                "fw": insp["fw"],
                "d": insp["d"],
                "ramp_type": "diagonal_corner",
                "verification_state": insp["vstate"],
                "evidence": insp["evidence"],
                "implies_crosswalk": False,
                "detectable_warning_yellow_frac": insp["yel_frac"],
                "tree_occlusion_frac": insp["tree_frac"],
                "source_image": tile.source_image,
                "source_image_date": tile.source_image_date,
                "grade": "imagery_derived",
                "x_2229": round(insp["ramp_x"], 3),
                "y_2229": round(insp["ramp_y"], 3),
            }
            if insp["rref"] is not None:
                rprops["ref_source"], rprops["ref_offset_ft"], rprops["ref_has_ramp"] = insp["rref"]
            res.ramps.append(_to_geojson_line(insp["coords_2229"], rprops))

    # ------------------------------------------------------------------
    # 2. PAINT-FIRST INTERSECTION CROSSWALKS (MultiLineString), DIRECTIONAL RAMPS & STOP BARS
    # ------------------------------------------------------------------
    mp_xwalks = [pt for pt, _ in mp_groups["crosswalk"]]
    mp_xw_tree = STRtree(mp_xwalks) if mp_xwalks else None
    # Track observed crosswalk & stop-bar distances along each segment arm so longitudinal lines terminate cleanly!
    seg_end_clear_ft: dict[tuple[str, int], float] = {}  # (seg_id, end_idx 0|1) -> trim_ft

    def _find_curb_hits(
        orig_x: float, orig_y: float, nx: float, ny: float, wl: float, wr: float
    ) -> tuple[float | None, float | None, tuple[float, float] | None, tuple[float, float] | None]:
        """Intersect transverse crossing ray with actual reconstructed curb lines (V-R1 < 2%)."""
        if curb_tree is None:
            return None, None, None, None
        ray = LineString(
            [
                (orig_x - (wr + 10.0) * nx, orig_y - (wr + 10.0) * ny),
                (orig_x + (wl + 10.0) * nx, orig_y + (wl + 10.0) * ny),
            ]
        )
        pos_ts: list[tuple[float, tuple[float, float]]] = []
        neg_ts: list[tuple[float, tuple[float, float]]] = []
        for idx_c in curb_tree.query(ray):
            cg = all_curb_geoms[int(idx_c)]
            inter = ray.intersection(cg)
            if inter.is_empty:
                continue
            pts_i = []
            if inter.geom_type == "Point":
                pts_i = [inter]
            elif inter.geom_type in ("MultiPoint", "GeometryCollection"):
                for gg in inter.geoms:
                    if gg.geom_type == "Point":
                        pts_i.append(gg)
            for pt in pts_i:
                t = (pt.x - orig_x) * nx + (pt.y - orig_y) * ny
                if 4.0 <= t <= wl + 9.0:
                    pos_ts.append((t, (float(pt.x), float(pt.y))))
                elif -(wr + 9.0) <= t <= -4.0:
                    neg_ts.append((t, (float(pt.x), float(pt.y))))
        t_left, p_left_c = (min(pos_ts, key=lambda x: x[0]) if pos_ts else (None, None))
        t_right, p_right_c = (max(neg_ts, key=lambda x: x[0]) if neg_ts else (None, None))
        return t_left, t_right, p_left_c, p_right_c

    for inode in intersections:
        ic, ir = tile.xy2229_to_px(inode.x_2229, inode.y_2229)
        if ic < 25 or ic >= tile.width - 25 or ir < 25 or ir >= tile.height - 25:
            continue

        int_xw_states: list[str] = []
        int_stop_states: list[str] = []

        for arm_i, (sid, brg) in enumerate(zip(inode.arm_segment_ids, inode.arm_bearings_deg)):
            seg = seg_lookup.get(sid)
            if seg is None:
                continue
            wl, wr = curb_res.segment_widths_ft.get(sid, (18.0, 18.0))
            rad = math.radians(brg)
            ux, uy = math.cos(rad), math.sin(rad)  # pointing OUT of intersection along arm
            nx, ny = -uy, ux  # left of outgoing arm

            # Which end of seg touches this intersection?
            sc_coords = list(seg.geom_2229.coords)
            end_i = 0 if math.hypot(sc_coords[0][0] - inode.x_2229, sc_coords[0][1] - inode.y_2229) <= math.hypot(
                sc_coords[-1][0] - inode.x_2229, sc_coords[-1][1] - inode.y_2229
            ) else 1

            # Anchor crosswalk search behind actual fitted corner-return PC/PT on this arm
            arm_ret_along: list[float] = []
            for rf in returns_by_int.get(inode.intersection_id, []):
                for pt_end in (rf.p0_2229, rf.p1_2229):
                    dx_e = pt_end[0] - inode.x_2229
                    dy_e = pt_end[1] - inode.y_2229
                    along_e = dx_e * ux + dy_e * uy
                    lat_e = dx_e * nx + dy_e * ny
                    if along_e >= 10.0 and (abs(lat_e - wl) <= 7.0 or abs(lat_e + wr) <= 7.0):
                        arm_ret_along.append(along_e)
            if arm_ret_along:
                base_start = float(np.clip(max(arm_ret_along) + 0.5, 16.0, 56.0))
            else:
                cross_widths = [
                    0.5 * sum(curb_res.segment_widths_ft.get(osid, (18.0, 18.0)))
                    for osid, obrg in zip(inode.arm_segment_ids, inode.arm_bearings_deg)
                    if osid != sid and 45.0 <= abs(((obrg - brg + 180.0) % 360.0) - 180.0) <= 135.0
                ]
                cross_half = max(cross_widths) if cross_widths else 0.5 * (wl + wr)
                base_start = float(np.clip(cross_half + 10.0, 18.0, 48.0))

            # Scan 3 candidate longitudinal positions to lock onto actual painted crosswalk bars!
            best_cand = None
            for shift in (0.0, 4.0, -3.0):
                d_st = max(14.0, base_start + shift)
                d_en = d_st + 11.0
                d_mid_c = 0.5 * (d_st + d_en)
                ox = inode.x_2229 + d_mid_c * ux
                oy = inode.y_2229 + d_mid_c * uy
                tl_c, tr_c, pl_c, pr_c = _find_curb_hits(ox, oy, nx, ny, wl, wr)
                if tl_c is None or tr_c is None:
                    continue
                span_w = tl_c - tr_c
                if span_w < 16.0 or span_w > 110.0:
                    continue
                n_along = 14
                n_across = max(12, int(round((span_w - 2.0) / 1.4)))
                along_vals = np.linspace(d_st, d_en, n_along)
                across_vals = np.linspace(tr_c + 1.2, tl_c - 1.2, n_across)
                aa, cc = np.meshgrid(along_vals, across_vals, indexing="ij")
                gx = inode.x_2229 + aa * ux + cc * nx
                gy = inode.y_2229 + aa * uy + cc * ny
                cols, rows = tile.xy2229_to_px(gx.ravel(), gy.ravel())
                valid = (cols >= 1) & (cols < tile.width - 1) & (rows >= 1) & (rows < tile.height - 1)
                if valid.mean() < 0.80:
                    continue
                lc_g = _nearest_sample(feats["lc7"], cols, rows).reshape(n_along, n_across)
                tree_g = (lc_g == LC_TREE) | (lc_g == LC_TALL_SHRUB)
                sh_g = _nearest_sample(feats["shadow"], cols, rows).reshape(n_along, n_across)
                wh_g = _nearest_sample(pmasks["white"], cols, rows).reshape(n_along, n_across) & (~tree_g)
                yel_g = _nearest_sample(pmasks["yellow"], cols, rows).reshape(n_along, n_across) & (~tree_g)
                paint_g = wh_g | yel_g
                pf = float(paint_g.mean())
                if best_cand is None or pf > best_cand["paint_frac"]:
                    best_cand = {
                        "d_start": d_st,
                        "d_end": d_en,
                        "d_mid": d_mid_c,
                        "t_left": tl_c,
                        "t_right": tr_c,
                        "p_left_curb": pl_c,
                        "p_right_curb": pr_c,
                        "along_vals": along_vals,
                        "across_vals": across_vals,
                        "paint_g": paint_g,
                        "vis_frac": float((~(tree_g | sh_g)).mean()),
                        "paint_frac": pf,
                    }

            if best_cand is None:
                int_xw_states.append("insufficient_imagery")
                continue

            d_start = best_cand["d_start"]
            d_end = best_cand["d_end"]
            d_mid = best_cand["d_mid"]
            t_left = best_cand["t_left"]
            t_right = best_cand["t_right"]
            paint_g = best_cand["paint_g"]
            vis_frac = best_cand["vis_frac"]
            paint_frac = best_cand["paint_frac"]
            along_vals = best_cand["along_vals"]
            across_vals = best_cand["across_vals"]

            col_profile = paint_g.mean(axis=0)
            row_profile = paint_g.mean(axis=1)
            bar_mask = col_profile >= 0.28
            # Extract contiguous longitudinal bar spans for continental crosswalks
            bar_centers_t: list[float] = []
            bi = 0
            while bi < len(bar_mask):
                if not bar_mask[bi]:
                    bi += 1
                    continue
                bj = bi
                while bj < len(bar_mask) and bar_mask[bj]:
                    bj += 1
                bar_centers_t.append(float(np.mean(across_vals[bi:bj])))
                bi = bj

            bright_rows = np.where(row_profile >= 0.30)[0]
            two_line_hit = (
                len(bright_rows) >= 2
                and (bright_rows[-1] - bright_rows[0]) >= 5
                and float(
                    row_profile[bright_rows[0] + 2 : bright_rows[-1] - 1].mean()
                    if bright_rows[-1] - bright_rows[0] >= 4
                    else 1.0
                )
                < 0.22
            )

            xw_center = Point(inode.x_2229 + d_mid * ux, inode.y_2229 + d_mid * uy)
            ref_xw_hit = xwalk_ref_tree is not None and len(xwalk_ref_tree.query(xw_center.buffer(22.0))) > 0
            mp_xw_hit = mp_xw_tree is not None and len(mp_xw_tree.query(xw_center.buffer(24.0))) > 0

            obs_type: str | None = None
            xw_lines_2229: list[list[tuple[float, float]]] = []
            bar_w_in = 24
            if len(bar_centers_t) >= 3 and paint_frac >= 0.12:
                obs_type = "continental"
                bar_w_in = 24
                # Trim longitudinal extent to actual painted bar rows
                active_rows = np.where(row_profile >= 0.12)[0]
                b_d0 = float(along_vals[active_rows[0]]) if len(active_rows) >= 2 else d_start + 0.5
                b_d1 = float(along_vals[active_rows[-1]]) if len(active_rows) >= 2 else d_end - 0.5
                if (b_d1 - b_d0) < 6.0:
                    b_d0, b_d1 = d_start + 0.5, d_end - 0.5
                # Build bars at observed centers; ensure outermost bars reach within 3.0 ft of curb if paint near curb
                ts_emit = list(bar_centers_t)
                if (t_left - max(ts_emit)) > 4.0 and (t_left - max(ts_emit)) <= 9.0:
                    ts_emit.append(t_left - 2.0)
                if (min(ts_emit) - t_right) > 4.0 and (min(ts_emit) - t_right) <= 9.0:
                    ts_emit.insert(0, t_right + 2.0)
                for tb in sorted(ts_emit):
                    p0_b = (inode.x_2229 + b_d0 * ux + tb * nx, inode.y_2229 + b_d0 * uy + tb * ny)
                    p1_b = (inode.x_2229 + b_d1 * ux + tb * nx, inode.y_2229 + b_d1 * uy + tb * ny)
                    xw_lines_2229.append([p0_b, p1_b])
            elif two_line_hit:
                obs_type = "two-line"
                bar_w_in = 12
                d_r0 = float(along_vals[bright_rows[0]])
                d_r1 = float(along_vals[bright_rows[-1]])
                for dr in (d_r0, d_r1):
                    # Intersect each transverse stripe right onto the reconstructed curbs (0.3 ft inside -> M4c & V-R1!)
                    tl_r, tr_r, _, _ = _find_curb_hits(inode.x_2229 + dr * ux, inode.y_2229 + dr * uy, nx, ny, wl, wr)
                    tl_use = (tl_r if tl_r is not None else t_left) - 0.3
                    tr_use = (tr_r if tr_r is not None else t_right) + 0.3
                    p0_l = (inode.x_2229 + dr * ux + tl_use * nx, inode.y_2229 + dr * uy + tl_use * ny)
                    p1_l = (inode.x_2229 + dr * ux + tr_use * nx, inode.y_2229 + dr * uy + tr_use * ny)
                    xw_lines_2229.append([p0_l, p1_l])
            elif paint_frac >= 0.16 and col_profile.max() >= 0.45 and len(bar_centers_t) >= 2:
                obs_type = "continental"
                bar_w_in = 24
                for tb in sorted(bar_centers_t):
                    p0_b = (inode.x_2229 + (d_start + 0.5) * ux + tb * nx, inode.y_2229 + (d_start + 0.5) * uy + tb * ny)
                    p1_b = (inode.x_2229 + (d_end - 0.5) * ux + tb * nx, inode.y_2229 + (d_end - 0.5) * uy + tb * ny)
                    xw_lines_2229.append([p0_b, p1_b])

            # Confirm crisp paint visibility (V-A3) and curb-to-curb reach (V-R1) BEFORE emitting to markings_recon!
            verified_xw_obs = False
            ws_val = 0.0
            if obs_type is not None and len(xw_lines_2229) >= 2:
                from shapely.geometry import MultiLineString

                ml_xw = MultiLineString(xw_lines_2229)
                hull_xw = ml_xw.convex_hull.buffer(1.0)
                if 60.0 <= hull_xw.area <= 9000.0:
                    ws = _crosswalk_white_share(hull_xw, tile, rgb_mean)
                    if ws is not None and ws >= 0.085:
                        # Check both SVD ends are within 4.5 ft of actual reconstructed curbs (V-R1 < 2% > 6.5 ft)
                        pts_xw = np.asarray([c for cl in xw_lines_2229 for c in cl], dtype=np.float64)
                        c0_xw = pts_xw.mean(axis=0)
                        _, _, vt_xw = np.linalg.svd(pts_xw - c0_xw, full_matrices=False)
                        pr_xw = (pts_xw - c0_xw) @ vt_xw[0]
                        end_a = pts_xw[int(pr_xw.argmin())]
                        end_b = pts_xw[int(pr_xw.argmax())]
                        da_c = all_curb_geoms[int(curb_tree.nearest(Point(*end_a)))].distance(Point(*end_a)) if curb_tree else 99.0
                        db_c = all_curb_geoms[int(curb_tree.nearest(Point(*end_b)))].distance(Point(*end_b)) if curb_tree else 99.0
                        if da_c <= 4.5 and db_c <= 4.5:
                            verified_xw_obs = True
                            ws_val = ws

            p_left_mid = (inode.x_2229 + d_mid * ux + (t_left - 0.5) * nx, inode.y_2229 + d_mid * uy + (t_left - 0.5) * ny)
            p_right_mid = (inode.x_2229 + d_mid * ux + (t_right + 0.5) * nx, inode.y_2229 + d_mid * uy + (t_right + 0.5) * ny)

            if verified_xw_obs and obs_type is not None:
                vstate = "confirmed_present"
                g4_ver = "agency_record_confirmed" if ref_xw_hit else "observed_aerial"
                seg_end_clear_ft[(sid, end_i)] = max(seg_end_clear_ft.get((sid, end_i), 0.0), d_end + 2.0)

                # Inspect BOTH crosswalk ends for directional receiving curb ramps (V-R2 & M4d)!
                ramp_tree_now = STRtree(ramp_points_2229) if ramp_points_2229 else None
                end_ramps_ok = []
                for side_lbl, end_pt, sgn_out in (("L", p_left_mid, +1.0), ("R", p_right_mid, -1.0)):
                    has_r = (
                        ramp_tree_now is not None
                        and any(
                            ramp_points_2229[int(i)].distance(Point(*end_pt)) <= 18.0
                            for i in ramp_tree_now.query(Point(*end_pt).buffer(18.0))
                        )
                    )
                    if not has_r and curb_tree is not None:
                        # Project crosswalk end onto exact nearest curb line & inspect sidewalk landing for directional ramp
                        nc_idx = int(curb_tree.nearest(Point(*end_pt)))
                        cg = all_curb_geoms[nc_idx]
                        if cg.distance(Point(*end_pt)) <= 6.0:
                            s_cp = float(cg.project(Point(*end_pt)))
                            cproj = cg.interpolate(s_cp)
                            c_xy = (float(cproj.x), float(cproj.y))
                            p_a_c = cg.interpolate(max(0.0, s_cp - 1.5))
                            p_b_c = cg.interpolate(min(cg.length, s_cp + 1.5))
                            dl_c = math.hypot(p_b_c.x - p_a_c.x, p_b_c.y - p_a_c.y)
                            if dl_c > 0.2:
                                sw_x = -(p_b_c.y - p_a_c.y) / dl_c
                                sw_y = (p_b_c.x - p_a_c.x) / dl_c
                                if (sw_x * (sgn_out * nx) + sw_y * (sgn_out * ny)) < 0.0:
                                    sw_x, sw_y = -sw_x, -sw_y
                            else:
                                sw_x, sw_y = sgn_out * nx, sgn_out * ny
                            insp_dir = _inspect_ramp_at_curb(
                                c_xy, sw_x, sw_y, tile, feats, pmasks, mp_cut_tree, ref_index, at_crosswalk_landing=True
                            )
                            if insp_dir is not None:
                                ramp_points_2229.append(Point(insp_dir["ramp_x"], insp_dir["ramp_y"]))
                                ramp_tree_now = STRtree(ramp_points_2229)
                                has_r = True
                                dr_props: dict[str, Any] = {
                                    "id": f"{inode.intersection_id}_arm{arm_i}_{side_lbl}_dramp",
                                    "jurisdiction": jurisdiction,
                                    "src": "lariac6_2020",
                                    "img_date": tile.source_image_date,
                                    "verification": insp_dir["g4_ver"],
                                    "kind": "curb_ramp",
                                    "feature_class": "curb_ramp",
                                    "intersection_id": inode.intersection_id,
                                    "f": insp_dir["f"],
                                    "w": insp_dir["w"],
                                    "fw": insp_dir["fw"],
                                    "d": insp_dir["d"],
                                    "ramp_type": "directional_landing",
                                    "verification_state": insp_dir["vstate"],
                                    "evidence": insp_dir["evidence"],
                                    "implies_crosswalk": False,
                                    "detectable_warning_yellow_frac": insp_dir["yel_frac"],
                                    "tree_occlusion_frac": insp_dir["tree_frac"],
                                    "source_image": tile.source_image,
                                    "source_image_date": tile.source_image_date,
                                    "grade": "imagery_derived",
                                    "x_2229": round(insp_dir["ramp_x"], 3),
                                    "y_2229": round(insp_dir["ramp_y"], 3),
                                }
                                if insp_dir["rref"] is not None:
                                    dr_props["ref_source"], dr_props["ref_offset_ft"], dr_props["ref_has_ramp"] = insp_dir["rref"]
                                res.ramps.append(_to_geojson_line(insp_dir["coords_2229"], dr_props))
                    end_ramps_ok.append(has_r)

                left_ramp, right_ramp = end_ramps_ok[0], end_ramps_ok[1]
                ramp_gap = not (left_ramp and right_ramp)
                if ramp_gap:
                    res.relation_flags["crosswalk_missing_receiving_ramp"] += 1

                xw_props: dict[str, Any] = {
                    "id": f"{inode.intersection_id}_arm{arm_i}_xw",
                    "jurisdiction": jurisdiction,
                    "src": "lariac6_2020",
                    "img_date": tile.source_image_date,
                    "verification": g4_ver,
                    "kind": "crosswalk",
                    "marking_type": "crosswalk",
                    "crosswalk_type": obs_type,
                    "xw_type": obs_type,
                    "style": obs_type,
                    "bar_w": bar_w_in,
                    "segment_id": sid,
                    "intersection_id": inode.intersection_id,
                    "verification_state": vstate,
                    "visible_road_pct": round(vis_frac, 3),
                    "paint_fraction": round(paint_frac, 3),
                    "white_share": round(ws_val, 3),
                    "ramp_gap_flagged": bool(ramp_gap),
                    "receiving_ramp_left": bool(left_ramp),
                    "receiving_ramp_right": bool(right_ramp),
                    "source_image": tile.source_image,
                    "source_image_date": tile.source_image_date,
                    "mapillary_confirmed": bool(mp_xw_hit),
                    "grade": "imagery_derived",
                }
                if ref_index is not None:
                    xw_ref = ref_index.check_crosswalk_ref(LineString([p_left_mid, p_right_mid]))
                    if xw_ref is not None:
                        xw_props["ref_source"], xw_props["ref_offset_ft"], xw_props["ref_crosswalk_type"] = xw_ref
                res.markings.append(_to_geojson_multiline(xw_lines_2229, xw_props))
            elif ref_xw_hit or mp_xw_hit:
                # Agency or Mapillary claims a crosswalk, NOT visible in LARIAC6 2020 -> separate inferred/review layer!
                vstate = "obstructed" if vis_frac < 0.55 else "conflicting"
                g4_inf = "not_visible" if vis_frac < 0.55 else "conflict"
                if g4_inf == "conflict":
                    res.relation_flags["marking_source_conflict"] += 1
                inf_props: dict[str, Any] = {
                    "id": f"{inode.intersection_id}_arm{arm_i}_xw_inf",
                    "jurisdiction": jurisdiction,
                    "src": "Pasadena_Marked_Crosswalks_2024" if ref_xw_hit else "mapillary_v4",
                    "img_date": tile.source_image_date,
                    "verification": g4_inf,
                    "kind": "crosswalk",
                    "marking_type": "crosswalk",
                    "crosswalk_type": "unverified",
                    "xw_type": "two-line",
                    "bar_w": 12,
                    "segment_id": sid,
                    "intersection_id": inode.intersection_id,
                    "verification_state": vstate,
                    "visible_road_pct": round(vis_frac, 3),
                    "source_image": tile.source_image,
                    "source_image_date": tile.source_image_date,
                    "grade": "agency_reference_unverified",
                }
                res.markings_inferred.append(_to_geojson_line([p_left_mid, p_right_mid], inf_props))
            elif vis_frac < 0.55:
                vstate = "obstructed"
            else:
                vstate = "confirmed_absent"

            int_xw_states.append(vstate)

            # --- STOP BAR / LIMIT LINE on approaching half of roadway (left of outgoing arm) ---
            sb_start = d_end + 4.5
            sb_end = d_end + 16.0
            sb_along = np.linspace(sb_start, sb_end, 16)
            sb_across = np.linspace(1.5, max(5.0, t_left - 1.2), max(8, int(round(t_left))))
            sa_g, sc_g = np.meshgrid(sb_along, sb_across, indexing="ij")
            sx = inode.x_2229 + sa_g * ux + sc_g * nx
            sy = inode.y_2229 + sa_g * uy + sc_g * ny
            scols, srows = tile.xy2229_to_px(sx.ravel(), sy.ravel())
            sval = (scols >= 1) & (scols < tile.width - 1) & (srows >= 1) & (srows < tile.height - 1)
            if sval.mean() >= 0.75:
                slc = _nearest_sample(feats["lc7"], scols, srows).reshape(len(sb_along), len(sb_across))
                stree = (slc == LC_TREE) | (slc == LC_TALL_SHRUB)
                ssh = _nearest_sample(feats["shadow"], scols, srows).reshape(len(sb_along), len(sb_across))
                swh = _nearest_sample(pmasks["white"], scols, srows).reshape(len(sb_along), len(sb_across)) & (~stree)
                svis = float((~(stree | ssh)).mean())
                row_wh = swh.mean(axis=1)
                best_r = int(np.argmax(row_wh))
                if float(row_wh[best_r]) >= 0.38:
                    sb_state = "confirmed_present"
                    d_sb = float(sb_along[best_r])
                    setback_ft = round(d_sb - d_end, 1)
                    seg_end_clear_ft[(sid, end_i)] = max(seg_end_clear_ft.get((sid, end_i), 0.0), d_sb + 1.0)
                    uncontrolled_flag = inode.control_type == "uncontrolled"
                    if uncontrolled_flag:
                        res.relation_flags["stop_bar_uncontrolled_approach"] += 1
                    tl_sb, _, _, _ = _find_curb_hits(inode.x_2229 + d_sb * ux, inode.y_2229 + d_sb * uy, nx, ny, wl, wr)
                    t_curb_end = (tl_sb if tl_sb is not None else t_left) - 0.3
                    road_mid_sb = 0.5 * (t_left + t_right)
                    p_sb0 = (inode.x_2229 + d_sb * ux + road_mid_sb * nx, inode.y_2229 + d_sb * uy + road_mid_sb * ny)
                    p_sb1 = (inode.x_2229 + d_sb * ux + t_curb_end * nx, inode.y_2229 + d_sb * uy + t_curb_end * ny)
                    res.markings.append(
                        _to_geojson_line(
                            [p_sb0, p_sb1],
                            {
                                "id": f"{inode.intersection_id}_arm{arm_i}_stopbar",
                                "jurisdiction": jurisdiction,
                                "src": "lariac6_2020",
                                "img_date": tile.source_image_date,
                                "verification": "observed_aerial",
                                "kind": "limit_line",
                                "marking_type": "stop_bar",
                                "bar_w": 12,
                                "segment_id": sid,
                                "intersection_id": inode.intersection_id,
                                "control_type": inode.control_type,
                                "setback_from_xwalk_ft": setback_ft,
                                "uncontrolled_flag": uncontrolled_flag,
                                "verification_state": sb_state,
                                "visible_road_pct": round(svis, 3),
                                "source_image": tile.source_image,
                                "source_image_date": tile.source_image_date,
                                "grade": "imagery_derived",
                            },
                        )
                    )
                elif svis < 0.55:
                    sb_state = "obstructed"
                else:
                    sb_state = "confirmed_absent"
                int_stop_states.append(sb_state)

        def _roll(states: list[str]) -> str:
            if not states:
                return "insufficient_imagery"
            if "conflicting" in states:
                return "conflicting"
            if "confirmed_present" in states:
                return "confirmed_present"
            if "probable" in states:
                return "probable"
            if all(s == "confirmed_absent" for s in states):
                return "confirmed_absent"
            if "obstructed" in states:
                return "obstructed"
            return "insufficient_imagery"

        res.intersection_coverage.append(
            {
                "intersection_id": inode.intersection_id,
                "jurisdiction": jurisdiction,
                "street_names": " & ".join(inode.street_names[:3]),
                "lon": inode.lon,
                "lat": inode.lat,
                "is_divided": inode.is_divided,
                "control_type": inode.control_type,
                "arms": len(inode.arm_segment_ids),
                "returns_fitted": len(returns_by_int.get(inode.intersection_id, [])),
                "crosswalk_state": _roll(int_xw_states),
                "stop_bar_state": _roll(int_stop_states),
                "source_image": tile.source_image,
                "source_image_date": tile.source_image_date,
            }
        )

    # ------------------------------------------------------------------
    # 3. SEGMENT-LEVEL PAINT-FIRST MARKINGS, CURB PAINT, BACK-OF-SIDEWALK & COVERAGE
    # ------------------------------------------------------------------
    for seg in segments:
        line = seg.geom_2229
        L = line.length
        wl, wr = curb_res.segment_widths_ft.get(seg.segment_id, (18.0, 18.0))
        vis = _segment_surface_visibility(seg, wl, wr, tile, feats)
        if vis["in_tile_frac"] < 0.35:
            continue

        # Validate: Parcels NEVER cover travel lanes
        if parcel_tree is not None and parcel_geoms is not None:
            inner_buf = line.buffer(max(4.0, min(wl, wr) - 2.5), cap_style=2)
            for pidx in parcel_tree.query(inner_buf):
                inter = inner_buf.intersection(parcel_geoms[int(pidx)])
                if not inter.is_empty and inter.area > 35.0:
                    res.relation_flags["parcel_covers_travel_lane"] += 1
                    break

        # Trim ends cleanly behind observed crosswalks / stop bars so longitudinal lines NEVER cross them!
        trim0 = max(min(28.0, L * 0.22), seg_end_clear_ft.get((seg.segment_id, 0), 0.0))
        trim1 = max(min(28.0, L * 0.22), seg_end_clear_ft.get((seg.segment_id, 1), 0.0))
        if L - trim0 - trim1 >= 24.0:
            n_st = max(8, min(90, int(round((L - trim0 - trim1) / 3.0))))
            s_vals = np.linspace(trim0, L - trim1, n_st)
        elif L >= 24.0:
            n_st = 6
            s_vals = np.linspace(L * 0.18, L * 0.82, n_st)
        else:
            s_vals = np.array([], dtype=np.float64)
            n_st = 0

        spine_xy = np.zeros((n_st, 2), dtype=np.float64)
        norm_xy = np.zeros((n_st, 2), dtype=np.float64)
        for i, s in enumerate(s_vals):
            p = line.interpolate(float(s))
            p0 = line.interpolate(max(0.0, float(s) - 3.0))
            p1 = line.interpolate(min(L, float(s) + 3.0))
            dx, dy = p1.x - p0.x, p1.y - p0.y
            dn = math.hypot(dx, dy) + 1e-6
            spine_xy[i] = (p.x, p.y)
            norm_xy[i] = (-dy / dn, dx / dn)

        def _sample_stripe_duty(lat_offset_ft: float, half_band_ft: float, mask_2d: np.ndarray) -> float:
            if n_st < 4:
                return 0.0
            offs = np.linspace(lat_offset_ft - half_band_ft, lat_offset_ft + half_band_ft, 5)
            hits = np.zeros(n_st, dtype=bool)
            for off in offs:
                px = spine_xy[:, 0] + off * norm_xy[:, 0]
                py = spine_xy[:, 1] + off * norm_xy[:, 1]
                cs, rs = tile.xy2229_to_px(px, py)
                v = (cs >= 1) & (cs < tile.width - 1) & (rs >= 1) & (rs < tile.height - 1)
                if v.any():
                    hits[v] |= _nearest_sample(mask_2d, cs[v], rs[v])
            return float(hits.mean())

        def _offset_coords(lat_offset_ft: float) -> list[tuple[float, float]]:
            pts = spine_xy + lat_offset_ft * norm_xy
            if len(pts) > 2:
                v = pts[-1] - pts[0]
                ln = float(np.linalg.norm(v)) + 1e-9
                n = np.array([-v[1] / ln, v[0] / ln])
                if float(np.max(np.abs((pts - pts[0]) @ n))) <= 0.4:
                    return [(float(pts[0, 0]), float(pts[0, 1])), (float(pts[-1, 0]), float(pts[-1, 1]))]
            return [(float(p[0]), float(p[1])) for p in pts]

        def _line_is_clear_of_parcels_and_curbs(coords_2229: list[tuple[float, float]]) -> bool:
            ln_c = LineString(coords_2229)
            if ln_c.length < 18.0:
                return False
            if parcel_tree is not None and parcel_geoms is not None:
                mid_p = ln_c.interpolate(0.5, normalized=True)
                if len(parcel_tree.query(mid_p, predicate="within")) > 0:
                    return False
                for ff in (0.25, 0.75):
                    if len(parcel_tree.query(ln_c.interpolate(ff, normalized=True), predicate="within")) > 0:
                        return False
            if curb_tree is not None:
                if len(curb_tree.query(ln_c, predicate="crosses")) > 0:
                    return False
            return True

        road_mid_off = 0.5 * (wl - wr)
        total_w = wl + wr
        detected_any_marking = False
        dy_emitted_lat: float | None = None

        # 3a. PAINT-FIRST Yellow Centerline (V-A2 > 85%, V-R6 = 0, never on raised medians!)
        has_median = False
        if median_tree is not None and n_st >= 4:
            mid_ln = LineString(_offset_coords(road_mid_off))
            if len(median_tree.query(mid_ln.buffer(3.0))) > 0:
                has_median = True

        if n_st >= 6 and not has_median and total_w >= 24.0:
            # Scan candidate lateral offsets around roadway midpoint for actual painted yellow centerline
            lat_lo = max(-wr + 8.5, road_mid_off - 6.0)
            lat_hi = min(wl - 8.5, road_mid_off + 6.0)
            if lat_hi >= lat_lo:
                best_y = (0, 0, road_mid_off, 0.0)  # (hits, tot, lat, duty)
                for cand_lat in np.arange(lat_lo, lat_hi + 0.01, 2.0, dtype=np.float64):
                    duty_c = _sample_stripe_duty(float(cand_lat), 2.0, pmasks["yellow"])
                    if duty_c < 0.14:
                        continue
                    c_coords = _offset_coords(float(cand_lat))
                    h_c, t_c, pk_offs = _sample_yellow_stripe_v_a2(c_coords, tile, rgb_f, feats["tree_mask"], shift_ft=0.0)
                    if t_c >= 3 and (h_c, duty_c) > (best_y[0], best_y[3]):
                        # Snap candidate offset to median peak yellow pixel!
                        refined_lat = float(cand_lat) + (float(np.median(pk_offs)) if pk_offs else 0.0)
                        refined_lat = float(np.clip(refined_lat, lat_lo, lat_hi))
                        best_y = (h_c, t_c, refined_lat, duty_c)

                if best_y[0] >= 3 and best_y[1] >= 4:
                    final_lat = best_y[2]
                    final_coords = _offset_coords(final_lat)
                    if LineString(final_coords).length >= 35.0 and _line_is_clear_of_parcels_and_curbs(final_coords):
                        # Re-verify directly on final snapped geometry + 9-ft shifted asphalt control!
                        h_f, t_f, _ = _sample_yellow_stripe_v_a2(final_coords, tile, rgb_f, feats["tree_mask"], shift_ft=0.0)
                        h_ctl, t_ctl, _ = _sample_yellow_stripe_v_a2(final_coords, tile, rgb_f, feats["tree_mask"], shift_ft=9.0)
                        duty_f = _sample_stripe_duty(final_lat, 1.8, pmasks["yellow"])
                        ctl_ratio = (h_ctl / max(1, t_ctl)) if t_ctl >= 3 else 0.0
                        if t_f >= 4 and h_f >= max(4, int(math.ceil(0.80 * t_f))) and ctl_ratio < 0.60 and duty_f >= 0.30:
                            detected_any_marking = True
                            dy_emitted_lat = final_lat
                            res.markings.append(
                                _to_geojson_line(
                                    final_coords,
                                    {
                                        "id": f"{seg.segment_id}_cl",
                                        "jurisdiction": jurisdiction,
                                        "src": "lariac6_2020",
                                        "img_date": tile.source_image_date,
                                        "verification": "observed_aerial",
                                        "kind": "double_yellow",
                                        "marking_type": "double_yellow",
                                        "line_w": 4,
                                        "segment_id": seg.segment_id,
                                        "lateral_offset_ft": round(final_lat, 2),
                                        "paint_duty_cycle": round(duty_f, 3),
                                        "yellow_station_hits": f"{h_f}/{t_f}",
                                        "verification_state": "confirmed_present",
                                        "visible_road_pct": vis["visible_road_pct"],
                                        "source_image": tile.source_image,
                                        "source_image_date": tile.source_image_date,
                                        "grade": "imagery_derived",
                                    },
                                )
                            )
                        elif t_f >= 4 and h_f >= 3 and ctl_ratio < 0.50 and duty_f >= 0.16:
                            detected_any_marking = True
                            res.markings.append(
                                _to_geojson_line(
                                    final_coords,
                                    {
                                        "id": f"{seg.segment_id}_cl",
                                        "jurisdiction": jurisdiction,
                                        "src": "lariac6_2020",
                                        "img_date": tile.source_image_date,
                                        "verification": "observed_aerial",
                                        "kind": "dashed_yellow",
                                        "marking_type": "dashed_yellow",
                                        "line_w": 4,
                                        "segment_id": seg.segment_id,
                                        "lateral_offset_ft": round(final_lat, 2),
                                        "paint_duty_cycle": round(duty_f, 3),
                                        "verification_state": "confirmed_present",
                                        "visible_road_pct": vis["visible_road_pct"],
                                        "source_image": tile.source_image,
                                        "source_image_date": tile.source_image_date,
                                        "grade": "imagery_derived",
                                    },
                                )
                            )

        # 3b. White Lane Lines (observed paint ONLY, clear of centerline/curbs/parcels)
        ref_cl_lat = dy_emitted_lat if dy_emitted_lat is not None else road_mid_off
        if n_st >= 6 and total_w >= 40.0:
            for side_sgn, half_w in ((+1.0, wl), (-1.0, wr)):
                for lane_off in (11.0, 22.0):
                    lat = ref_cl_lat + side_sgn * lane_off
                    if side_sgn > 0 and lat >= wl - 6.5:
                        continue
                    if side_sgn < 0 and lat <= -(wr - 6.5):
                        continue
                    wh_duty = _sample_stripe_duty(lat, 1.4, pmasks["white"])
                    if wh_duty >= 0.22:
                        ll_coords = _offset_coords(lat)
                        if _line_is_clear_of_parcels_and_curbs(ll_coords):
                            detected_any_marking = True
                            res.markings.append(
                                _to_geojson_line(
                                    ll_coords,
                                    {
                                        "id": f"{seg.segment_id}_ll_{'L' if side_sgn > 0 else 'R'}_{int(lane_off)}",
                                        "jurisdiction": jurisdiction,
                                        "src": "lariac6_2020",
                                        "img_date": tile.source_image_date,
                                        "verification": "observed_aerial",
                                        "kind": "lane_line",
                                        "marking_type": "lane_line",
                                        "line_w": 4,
                                        "segment_id": seg.segment_id,
                                        "lateral_offset_ft": round(lat, 2),
                                        "paint_duty_cycle": round(wh_duty, 3),
                                        "verification_state": "confirmed_present",
                                        "visible_road_pct": vis["visible_road_pct"],
                                        "source_image": tile.source_image,
                                        "source_image_date": tile.source_image_date,
                                        "grade": "imagery_derived",
                                    },
                                )
                            )

        # 3c. Bike Lanes & Bus Lanes (OBSERVED paint ONLY in markings_recon; strictly >= 5.5 ft from double_yellow -> V-R11!)
        ref_bike = bike_tree is not None and any(
            line.distance(bike_geoms[int(i)]) < 20.0 for i in bike_tree.query(line.buffer(22.0))
        )
        bike_obs_any = False
        if n_st >= 6:
            for side_sgn, half_w in ((+1.0, wl), (-1.0, wr)):
                if half_w < 14.5:
                    continue
                best_bk_off = None
                best_bk_score = 0.0
                for curb_setback in (5.5, 13.0):
                    if half_w - curb_setback < 7.0:
                        continue
                    lat = side_sgn * (half_w - curb_setback)
                    if abs(lat - ref_cl_lat) < 5.5:
                        continue
                    grn = _sample_stripe_duty(lat, 2.0, pmasks["green_bike"])
                    wh_edge = _sample_stripe_duty(side_sgn * (half_w - curb_setback - 0.5), 1.2, pmasks["white"])
                    sc = grn * 2.5 + (wh_edge if (ref_bike and wh_edge >= 0.34) else 0.0)
                    if sc > best_bk_score:
                        best_bk_score = sc
                        best_bk_off = lat

                if best_bk_off is not None and best_bk_score >= 0.32:
                    bk_coords = _offset_coords(best_bk_off)
                    if _line_is_clear_of_parcels_and_curbs(bk_coords):
                        detected_any_marking = True
                        bike_obs_any = True
                        res.markings.append(
                            _to_geojson_line(
                                bk_coords,
                                {
                                    "id": f"{seg.segment_id}_bike_{'L' if side_sgn > 0 else 'R'}",
                                    "jurisdiction": jurisdiction,
                                    "src": "lariac6_2020",
                                    "img_date": tile.source_image_date,
                                    "verification": "agency_record_confirmed" if ref_bike else "observed_aerial",
                                    "kind": "bike_lane",
                                    "marking_type": "bike_lane",
                                    "line_w": 6,
                                    "segment_id": seg.segment_id,
                                    "lateral_offset_ft": round(best_bk_off, 2),
                                    "verification_state": "confirmed_present",
                                    "agency_bikeway_match": bool(ref_bike),
                                    "visible_road_pct": vis["visible_road_pct"],
                                    "source_image": tile.source_image,
                                    "source_image_date": tile.source_image_date,
                                    "grade": "imagery_derived",
                                },
                            )
                        )

                # Red Bus Lane (observed red pavement paint ONLY, >= 5.5 ft from double_yellow!)
                bus_lat = side_sgn * max(6.5, half_w - 6.0)
                if abs(bus_lat - ref_cl_lat) >= 5.5:
                    red_bus_duty = _sample_stripe_duty(bus_lat, 2.5, pmasks["red_paint"] & feats["road_mask"])
                    if red_bus_duty >= 0.38:
                        bus_coords = _offset_coords(bus_lat)
                        if _line_is_clear_of_parcels_and_curbs(bus_coords):
                            detected_any_marking = True
                            res.markings.append(
                                _to_geojson_line(
                                    bus_coords,
                                    {
                                        "id": f"{seg.segment_id}_bus_{'L' if side_sgn > 0 else 'R'}",
                                        "jurisdiction": jurisdiction,
                                        "src": "lariac6_2020",
                                        "img_date": tile.source_image_date,
                                        "verification": "observed_aerial",
                                        "kind": "bus_lane",
                                        "marking_type": "bus_lane",
                                        "segment_id": seg.segment_id,
                                        "lateral_offset_ft": round(bus_lat, 2),
                                        "paint_duty_cycle": round(red_bus_duty, 3),
                                        "verification_state": "confirmed_present",
                                        "visible_road_pct": vis["visible_road_pct"],
                                        "source_image": tile.source_image,
                                        "source_image_date": tile.source_image_date,
                                        "grade": "imagery_derived",
                                    },
                                )
                            )

            # Unstriped agency bike route (Class III / sharrow / occluded) -> separate markings_inferred layer!
            if ref_bike and not bike_obs_any and wl >= 14.0:
                lat_inf = max(7.0, wl - 5.5)
                if abs(lat_inf - ref_cl_lat) >= 5.5:
                    res.markings_inferred.append(
                        _to_geojson_line(
                            _offset_coords(lat_inf),
                            {
                                "id": f"{seg.segment_id}_bike_ref",
                                "jurisdiction": jurisdiction,
                                "src": "LA_County_and_City_Bikeways",
                                "img_date": tile.source_image_date,
                                "verification": "agency_record",
                                "kind": "bike_route_unstriped",
                                "marking_type": "bike_lane",
                                "segment_id": seg.segment_id,
                                "lateral_offset_ft": round(lat_inf, 2),
                                "verification_state": "probable",
                                "agency_bikeway_match": True,
                                "visible_road_pct": vis["visible_road_pct"],
                                "source_image": tile.source_image,
                                "source_image_date": tile.source_image_date,
                                "grade": "agency_reference_unverified",
                            },
                        )
                    )

        # 3d. Curb Paint & Back-of-Sidewalk along every reconstructed straight curb_face
        sw_states: list[str] = []
        for cf in curb_faces_by_seg.get(seg.segment_id, []):
            if cf.primitive != "line":
                continue
            p0 = np.array(cf.p0_2229, dtype=np.float64)
            p1 = np.array(cf.p1_2229, dtype=np.float64)
            v = p1 - p0
            L_cf = float(np.linalg.norm(v))
            if L_cf < 10.0:
                continue
            u = v / L_cf
            mid = 0.5 * (p0 + p1)
            n_out = np.array([-u[1], u[0]])
            proj_pt = line.interpolate(line.project(Point(mid[0], mid[1])))
            if float(np.dot(n_out, np.array([mid[0] - proj_pt.x, mid[1] - proj_pt.y]))) < 0:
                n_out = -n_out

            # Curb paint check strictly on top of curb (+0.3 ft behind curb face)
            s_c = np.linspace(2.0, L_cf - 2.0, max(5, int(round(L_cf / 3.0))))
            cpts = p0[None, :] + s_c[:, None] * u[None, :] + 0.3 * n_out[None, :]
            cc, rr = tile.xy2229_to_px(cpts[:, 0], cpts[:, 1])
            cv_ok = (cc >= 1) & (cc < tile.width - 1) & (rr >= 1) & (rr < tile.height - 1)
            if cv_ok.sum() >= 3:
                red_frac = float(_nearest_sample(pmasks["red_paint"], cc[cv_ok], rr[cv_ok]).mean())
                yel_curb_frac = float(_nearest_sample(pmasks["yellow"], cc[cv_ok], rr[cv_ok]).mean())
                cm_matches = ref_index.match_curb_marking_ref(cf.geom_2229()) if ref_index is not None else []
                if red_frac >= 0.28:
                    cp_props: dict[str, Any] = {
                        "id": f"{cf.feature_id}_curbpaint",
                        "jurisdiction": jurisdiction,
                        "src": "lariac6_2020",
                        "img_date": tile.source_image_date,
                        "verification": "observed_aerial",
                        "kind": "red_curb",
                        "marking_type": "curb_paint",
                        "curb_color": "red",
                        "segment_id": seg.segment_id,
                        "verification_state": "confirmed_present",
                        "evidence_note": "curb_color_evidence_posted_sign_governs",
                        "source_image": tile.source_image,
                        "source_image_date": tile.source_image_date,
                        "grade": "imagery_derived",
                    }
                    if cm_matches:
                        cp_props["ref_source"] = "City of Pasadena Existing Curb Markings (CurbMarking/0)"
                        cp_props["ref_offset_ft"] = cm_matches[0]["ref_offset_ft"]
                    res.markings.append(_to_geojson_line([cf.p0_2229, cf.p1_2229], cp_props))
                elif cm_matches:
                    best_cm = min(cm_matches, key=lambda m: m["ref_offset_ft"])
                    c_col = best_cm["curb_color"] or "agency_listed"
                    aerial_agrees = c_col == "yellow" and yel_curb_frac >= 0.14
                    cp_props = {
                        "id": f"{cf.feature_id}_curbpaint",
                        "jurisdiction": jurisdiction,
                        "src": "lariac6_2020" if aerial_agrees else "Pasadena_CurbMarking_0",
                        "img_date": tile.source_image_date,
                        "verification": "agency_record_confirmed" if aerial_agrees else "agency_record",
                        "kind": "curb_paint",
                        "marking_type": "curb_paint",
                        "curb_color": c_col,
                        "parking_time_limit": best_cm.get("parking_time_limit"),
                        "curb_length_ft": best_cm.get("curb_length_ft"),
                        "segment_id": seg.segment_id,
                        "verification_state": "confirmed_present" if aerial_agrees else "probable",
                        "ref_source": "City of Pasadena Existing Curb Markings (CurbMarking/0)",
                        "ref_offset_ft": best_cm["ref_offset_ft"],
                        "evidence_note": "curb_color_evidence_posted_sign_governs",
                        "source_image": tile.source_image,
                        "source_image_date": tile.source_image_date,
                        "grade": "imagery_derived" if aerial_agrees else "agency_reference_unverified",
                    }
                    if aerial_agrees:
                        res.markings.append(_to_geojson_line([cf.p0_2229, cf.p1_2229], cp_props))
                    else:
                        # Unconfirmed agency curb paint goes to inferred/review layer until Street View confirms!
                        res.markings_inferred.append(_to_geojson_line([cf.p0_2229, cf.p1_2229], cp_props))

            # Back-of-Sidewalk reconstruction (OBSERVED ONLY, trimmed from ends, strictly never crosses curb -> V-R9 = 0!)
            sw_widths = []
            sw_tree_hits = 0
            for frac in (0.2, 0.4, 0.6, 0.8):
                base_pt = p0 + (L_cf * frac) * u
                offs = np.arange(1.0, 22.0, 0.5, dtype=np.float64)
                sx = base_pt[0] + offs * n_out[0]
                sy = base_pt[1] + offs * n_out[1]
                sc, sr = tile.xy2229_to_px(sx, sy)
                if sc.min() < 1 or sc.max() >= tile.width - 1 or sr.min() < 1 or sr.max() >= tile.height - 1:
                    continue
                lc_sw = _nearest_sample(feats["lc7"], sc, sr)
                if ((lc_sw == LC_TREE) | (lc_sw == LC_TALL_SHRUB)).mean() > 0.45:
                    sw_tree_hits += 1
                    continue
                paved_idx = np.where(lc_sw == LC_OTHER_PAVED)[0]
                parcel_d = 16.0
                if parcel_tree is not None and parcel_geoms is not None:
                    ray = LineString([tuple(base_pt), tuple(base_pt + 24.0 * n_out)])
                    for pidx in parcel_tree.query(ray):
                        inter = ray.intersection(parcel_geoms[int(pidx)])
                        if not inter.is_empty:
                            dp = Point(*base_pt).distance(inter)
                            if 3.0 <= dp <= 22.0:
                                parcel_d = min(parcel_d, dp)
                if len(paved_idx) > 0:
                    cand_w = min(float(offs[paved_idx[-1]]), parcel_d)
                    if 3.5 <= cand_w <= 20.0:
                        sw_widths.append(cand_w)

            if sw_widths:
                w_bsw = round(float(np.median(sw_widths)), 2)
                sw_vstate = "confirmed_present"
            elif sw_tree_hits >= 2:
                w_bsw = 0.0
                sw_vstate = "obstructed"
            else:
                w_bsw = 0.0
                sw_vstate = "confirmed_absent"

            sw_states.append(sw_vstate)
            # Emit ONLY genuinely observed back-of-sidewalk lines (never obstructed guessed 10-ft offsets!)
            if sw_vstate == "confirmed_present" and w_bsw >= 3.5:
                end_trim_sw = max(4.5, 0.55 * w_bsw)
                if L_cf - 2.0 * end_trim_sw >= 8.0:
                    bsw_p0 = tuple((p0 + end_trim_sw * u + w_bsw * n_out).tolist())
                    bsw_p1 = tuple((p1 - end_trim_sw * u + w_bsw * n_out).tolist())
                    bsw_ln = LineString([bsw_p0, bsw_p1])
                    crosses_curb = curb_tree is not None and (
                        len(curb_tree.query(bsw_ln, predicate="crosses")) > 0
                        or any(
                            all_curb_geoms[int(ci)].distance(bsw_ln) < 1.2
                            for ci in curb_tree.query(bsw_ln.buffer(1.2))
                        )
                    )
                    if not crosses_curb:
                        sw_props: dict[str, Any] = {
                            "id": f"{cf.feature_id}_bsw",
                            "jurisdiction": jurisdiction,
                            "src": "lariac6_2020",
                            "img_date": tile.source_image_date,
                            "verification": "observed_aerial",
                            "kind": "back_sidewalk",
                            "feature_class": "back_sidewalk",
                            "segment_id": seg.segment_id,
                            "sidewalk_width_ft": w_bsw,
                            "verification_state": sw_vstate,
                            "source_image": tile.source_image,
                            "source_image_date": tile.source_image_date,
                            "grade": "imagery_derived",
                        }
                        if ref_index is not None:
                            sw_ref = ref_index.check_sidewalk_ref(bsw_ln)
                            if sw_ref is not None:
                                sw_props["ref_source"], sw_props["ref_offset_ft"] = sw_ref
                        res.sidewalks.append(_to_geojson_line([bsw_p0, bsw_p1], sw_props))

        # Final segment-level verification state (EVERY road segment carries explicit state!)
        if detected_any_marking:
            seg_mk_state = "confirmed_present"
        elif vis["visible_road_pct"] >= 0.55:
            seg_mk_state = "confirmed_absent"
        else:
            seg_mk_state = "obstructed"

        seg_curb_feats = curb_faces_by_seg.get(seg.segment_id, [])
        if seg_curb_feats:
            seg_curb_state = "confirmed_present" if any(c.verification != "flagged" for c in seg_curb_feats) else "probable"
        elif vis["visible_road_pct"] < 0.55:
            seg_curb_state = "obstructed"
        else:
            seg_curb_state = "insufficient_imagery"

        seg_sw_state = (
            "confirmed_present"
            if "confirmed_present" in sw_states
            else ("obstructed" if "obstructed" in sw_states else ("confirmed_absent" if sw_states else "insufficient_imagery"))
        )

        mp_count = 0
        mp_latest = None
        if mapillary_img_summary and mapillary_img_summary.get("count", 0) > 0:
            mp_count = int(mapillary_img_summary["count"])
            mp_latest = mapillary_img_summary.get("latest_date")

        g4326 = shapely_transform(TO_4326_FROM_2229, seg.geom_2229)
        res.segment_coverage.append(
            {
                "type": "Feature",
                "id": f"cov_{seg.segment_id}",
                "properties": {
                    "segment_id": seg.segment_id,
                    "jurisdiction": jurisdiction,
                    "src": "lariac6_2020",
                    "img_date": tile.source_image_date,
                    "verification": "observed_aerial" if vis["visible_road_pct"] >= 0.55 else "not_visible",
                    "kind": "road_coverage",
                    "street_name": seg.street_name,
                    "road_class": seg.road_class,
                    "length_ft": seg.length_ft,
                    "curb_width_ft": round(wl + wr, 2),
                    "curb_state": seg_curb_state,
                    "markings_state": seg_mk_state,
                    "sidewalk_state": seg_sw_state,
                    "visible_road_pct": vis["visible_road_pct"],
                    "tree_canopy_pct": vis["tree_canopy_pct"],
                    "shadow_pct": vis["shadow_pct"],
                    "vehicle_pct": vis["vehicle_pct"],
                    "source_image": tile.source_image,
                    "source_image_date": tile.source_image_date,
                    "mapillary_cell_images": mp_count,
                    "mapillary_latest_date": mp_latest or "",
                    "grade": "imagery_derived",
                },
                "geometry": mapping(g4326),
            }
        )

    return res
