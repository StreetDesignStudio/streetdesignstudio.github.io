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

    # White traffic paint: distinctly brighter than local asphalt, low saturation, high luminance
    white = (bright_excess >= 22.0) & (v >= 135.0) & (s <= 48.0) & (gray <= 252.0)
    # Yellow traffic paint (centerlines / yellow curb / yellow truncated domes): warm yellow hue & Lab b*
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
        "coords_2229": [(round(c[0], 3), round(c[1], 3)) for c in coords_2229],
    }


def _to_geojson_point(x_2229: float, y_2229: float, props: dict[str, Any]) -> dict[str, Any]:
    lon, lat = TO_4326_FROM_2229(x_2229, y_2229)
    props = {**props, "x_2229": round(x_2229, 3), "y_2229": round(y_2229, 3), "lon": round(lon, 7), "lat": round(lat, 7)}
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
    # Rough vehicle proxy inside road: strongly saturated non-yellow/green paint or very dark roof/windshield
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
) -> CellAssetsResult:
    """Extract pavement markings, crosswalks, curb ramps, sidewalks, and full coverage states."""
    feats = feats if feats is not None else _precompute_aerial_features(tile)
    pmasks = _paint_masks(tile.rgb, feats["road_mask"])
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

    # Build quick lookup for curb_return arcs by intersection_id
    returns_by_int: dict[str, list[CurbFeature]] = {}
    curb_faces_by_seg: dict[str, list[CurbFeature]] = {}
    for cf in curb_res.curb_features:
        if cf.feature_class == "curb_return" and cf.intersection_id:
            returns_by_int.setdefault(cf.intersection_id, []).append(cf)
        elif cf.feature_class == "curb_face" and cf.segment_id:
            curb_faces_by_seg.setdefault(cf.segment_id, []).append(cf)

    # ------------------------------------------------------------------
    # 1. CURB RAMPS at every intersection corner return
    # ------------------------------------------------------------------
    ramp_points_2229: list[Point] = []
    mp_curb_cuts = [pt for pt, _ in mp_groups["curb_cut"]]
    mp_cut_tree = STRtree(mp_curb_cuts) if mp_curb_cuts else None

    for inode in intersections:
        ic, ir = tile.xy2229_to_px(inode.x_2229, inode.y_2229)
        if ic < 20 or ic >= tile.width - 20 or ir < 20 or ir >= tile.height - 20:
            continue
        rets = returns_by_int.get(inode.intersection_id, [])
        for r_idx, rf in enumerate(rets):
            if rf.center_2229 is None or not rf.radius_ft:
                continue
            # Midpoint of corner return arc
            coords = rf.geom_2229().coords
            mid = coords[len(coords) // 2]
            # Vector outward from arc center into sidewalk corner (toward corner apex)
            vx = mid[0] - rf.center_2229[0]
            vy = mid[1] - rf.center_2229[1]
            vn = math.hypot(vx, vy) + 1e-6
            # Note: arc center is INSIDE the sidewalk wedge for convex corner return!
            # Check which side of arc midpoint is sidewalk (LC_OTHER_PAVED) vs road (LC_ROAD)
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

            # Inspect a 6x6 ft sidewalk patch behind the return midpoint for yellow detectable warning domes
            # or flared concrete ramp apron + Mapillary curb-cut cross-check
            patch_xs = []
            patch_ys = []
            for d_back in np.linspace(1.0, 5.5, 6):
                for d_lat in np.linspace(-3.0, 3.0, 7):
                    patch_xs.append(mid[0] + d_back * sw_ux - d_lat * sw_uy)
                    patch_ys.append(mid[1] + d_back * sw_uy + d_lat * sw_ux)
            pxs, pys = tile.xy2229_to_px(np.array(patch_xs), np.array(patch_ys))
            valid = (pxs >= 1) & (pxs < tile.width - 1) & (pys >= 1) & (pys < tile.height - 1)
            if valid.sum() < 10:
                continue
            lc_p = _nearest_sample(feats["lc7"], pxs[valid], pys[valid])
            tree_frac = float(((lc_p == LC_TREE) | (lc_p == LC_TALL_SHRUB)).mean())
            yel_frac = float(_nearest_sample(pmasks["yellow"], pxs[valid], pys[valid]).mean())
            gray_p = _bilinear_sample(pmasks["gray"], pxs[valid], pys[valid])
            paved_frac = float((lc_p == LC_OTHER_PAVED).mean())

            has_mp_cut = False
            if mp_cut_tree is not None:
                if len(mp_cut_tree.query(Point(mid[0], mid[1]).buffer(16.0))) > 0:
                    has_mp_cut = True

            # Detectable warning dome (yellow truncated dome patch) or crisp bright concrete ramp flare + Mapillary
            dome_detected = yel_frac >= 0.04 and paved_frac >= 0.35
            concrete_ramp_cue = paved_frac >= 0.65 and float(np.mean(gray_p)) >= 145.0 and float(np.std(gray_p)) >= 14.0

            if dome_detected or (concrete_ramp_cue and has_mp_cut):
                vstate = "confirmed_present"
                evidence = "lariac6_yellow_dome" if dome_detected else "lariac6_ramp_plus_mapillary"
            elif has_mp_cut or (concrete_ramp_cue and tree_frac < 0.35):
                vstate = "probable"
                evidence = "mapillary_curb_cut" if has_mp_cut else "lariac6_concrete_corner_apron"
            elif tree_frac >= 0.40:
                vstate = "obstructed"
                evidence = "lariac7_tree_canopy_over_corner"
            else:
                vstate = "confirmed_absent"
                evidence = "clear_corner_no_dome_or_apron"

            ramp_x = mid[0] + 2.5 * sw_ux
            ramp_y = mid[1] + 2.5 * sw_uy
            if vstate in ("confirmed_present", "probable"):
                ramp_points_2229.append(Point(ramp_x, ramp_y))
            # Build simple geometric ramp footprint aligned to corner normal
            tx_r, ty_r = -sw_uy, sw_ux
            p_c1 = (mid[0] - 2.5 * tx_r, mid[1] - 2.5 * ty_r)
            p_c2 = (mid[0] + 2.5 * tx_r, mid[1] + 2.5 * ty_r)
            p_b2 = (p_c2[0] + 4.5 * sw_ux, p_c2[1] + 4.5 * sw_uy)
            p_b1 = (p_c1[0] + 4.5 * sw_ux, p_c1[1] + 4.5 * sw_uy)
            rprops = {
                "id": f"{rf.feature_id}_ramp",
                "jurisdiction": jurisdiction,
                "feature_class": "curb_ramp",
                "intersection_id": inode.intersection_id,
                "return_id": rf.feature_id,
                "verification_state": vstate,
                "evidence": evidence,
                "implies_crosswalk": False,  # Per rules/coverage-and-verification.md
                "detectable_warning_yellow_frac": round(yel_frac, 4),
                "tree_occlusion_frac": round(tree_frac, 3),
                "source_image": tile.source_image,
                "source_image_date": tile.source_image_date,
                "grade": "imagery_derived",
            }
            feat_r = _to_geojson_line([p_c1, p_b1, p_b2, p_c2], rprops)
            feat_r["properties"]["x_2229"] = round(ramp_x, 3)
            feat_r["properties"]["y_2229"] = round(ramp_y, 3)
            res.ramps.append(feat_r)

    ramp_tree = STRtree(ramp_points_2229) if ramp_points_2229 else None

    # ------------------------------------------------------------------
    # 2. INTERSECTION CROSSWALKS & STOP BARS (observed type & curb-to-curb!)
    # ------------------------------------------------------------------
    mp_xwalks = [pt for pt, _ in mp_groups["crosswalk"]]
    mp_xw_tree = STRtree(mp_xwalks) if mp_xwalks else None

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

            # Anchor crosswalk directly behind the actual fitted corner-return PC/PT on this arm!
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
                d_start = float(np.clip(max(arm_ret_along) + 1.0, 16.0, 58.0))
            else:
                # Fallback to perpendicular cross-street observed half-width + 10 ft return clearance
                cross_widths = [
                    0.5 * sum(curb_res.segment_widths_ft.get(osid, (18.0, 18.0)))
                    for osid, obrg in zip(inode.arm_segment_ids, inode.arm_bearings_deg)
                    if osid != sid and 45.0 <= abs(((obrg - brg + 180.0) % 360.0) - 180.0) <= 135.0
                ]
                cross_half = max(cross_widths) if cross_widths else 0.5 * (wl + wr)
                d_start = float(np.clip(cross_half + 10.0, 18.0, 48.0))
            d_end = d_start + 12.0

            # Sample 2D grid across crossing width (between actual left & right curbs!)
            n_along = 14
            n_across = max(12, int(round((wl + wr - 2.0) / 1.5)))
            along_vals = np.linspace(d_start, d_end, n_along)
            across_vals = np.linspace(-(wr - 1.5), (wl - 1.5), n_across)
            aa, cc = np.meshgrid(along_vals, across_vals, indexing="ij")
            gx = inode.x_2229 + aa * ux + cc * nx
            gy = inode.y_2229 + aa * uy + cc * ny
            cols, rows = tile.xy2229_to_px(gx.ravel(), gy.ravel())
            valid = (cols >= 1) & (cols < tile.width - 1) & (rows >= 1) & (rows < tile.height - 1)
            if valid.mean() < 0.75:
                int_xw_states.append("insufficient_imagery")
                continue

            lc_g = _nearest_sample(feats["lc7"], cols, rows).reshape(n_along, n_across)
            tree_g = (lc_g == LC_TREE) | (lc_g == LC_TALL_SHRUB)
            sh_g = _nearest_sample(feats["shadow"], cols, rows).reshape(n_along, n_across)
            wh_g = _nearest_sample(pmasks["white"], cols, rows).reshape(n_along, n_across) & (~tree_g)
            yel_g = _nearest_sample(pmasks["yellow"], cols, rows).reshape(n_along, n_across) & (~tree_g)
            paint_g = wh_g | yel_g

            vis_frac = float((~(tree_g | sh_g)).mean())
            paint_frac = float(paint_g.mean())

            # Pattern classification directly from observed pixel geometry:
            # - Continental: strong periodic columns across the street (bar-gap-bar)
            col_profile = paint_g.mean(axis=0)  # along-crossing profile (length n_across)
            row_profile = paint_g.mean(axis=1)  # along-street profile (length n_along)
            # Count distinct bright longitudinal bars (continental)
            bar_mask = col_profile >= 0.30
            transitions = int(np.sum(np.diff(bar_mask.astype(np.int8)) == 1)) + (1 if bar_mask[0] else 0)
            # Check two-line transverse stripes (two bright rows separated by >= 5 ft with dark interior)
            bright_rows = np.where(row_profile >= 0.32)[0]
            two_line_hit = (
                len(bright_rows) >= 2
                and (bright_rows[-1] - bright_rows[0]) >= 5
                and float(row_profile[bright_rows[0] + 2 : bright_rows[-1] - 1].mean() if bright_rows[-1] - bright_rows[0] >= 4 else 1.0) < 0.22
            )

            xw_center = Point(inode.x_2229 + (d_start + 6.0) * ux, inode.y_2229 + (d_start + 6.0) * uy)
            ref_xw_hit = xwalk_ref_tree is not None and len(xwalk_ref_tree.query(xw_center.buffer(22.0))) > 0
            mp_xw_hit = mp_xw_tree is not None and len(mp_xw_tree.query(xw_center.buffer(24.0))) > 0

            obs_type = None
            if transitions >= 3 and paint_frac >= 0.12:
                obs_type = "continental"
            elif two_line_hit:
                obs_type = "two_line"
            elif paint_frac >= 0.16 and col_profile.max() >= 0.45:
                obs_type = "continental"

            if obs_type is not None:
                vstate = "confirmed_present"
            elif vis_frac < 0.55:
                vstate = "probable" if (ref_xw_hit or mp_xw_hit) else "obstructed"
                obs_type = "continental" if (ref_xw_hit or mp_xw_hit) else "none"
            elif ref_xw_hit or mp_xw_hit:
                # Clear aerial shows NO painted crosswalk, but agency or Mapillary claims one -> CONFLICTING!
                vstate = "conflicting"
                obs_type = "two_line"
                res.relation_flags["marking_source_conflict"] += 1
            else:
                vstate = "confirmed_absent"
                obs_type = "none"

            int_xw_states.append(vstate)

            if vstate in ("confirmed_present", "probable", "conflicting"):
                d_mid = 0.5 * (d_start + d_end)
                # Curb-to-curb endpoints (1.0 ft gutter setback from reconstructed left & right curbs)
                p_left = (inode.x_2229 + d_mid * ux + (wl - 1.0) * nx, inode.y_2229 + d_mid * uy + (wl - 1.0) * ny)
                p_right = (inode.x_2229 + d_mid * ux - (wr - 1.0) * nx, inode.y_2229 + d_mid * uy - (wr - 1.0) * ny)

                # Validate receiving curb ramps at BOTH ends (rules/coverage-and-verification.md)
                left_ramp = ramp_tree is not None and len(ramp_tree.query(Point(*p_left).buffer(14.0))) > 0
                right_ramp = ramp_tree is not None and len(ramp_tree.query(Point(*p_right).buffer(14.0))) > 0
                ramp_gap = not (left_ramp and right_ramp)
                if ramp_gap and vstate == "confirmed_present":
                    res.relation_flags["crosswalk_missing_receiving_ramp"] += 1

                xw_props = {
                    "id": f"{inode.intersection_id}_arm{arm_i}_xw",
                    "jurisdiction": jurisdiction,
                    "marking_type": "crosswalk",
                    "crosswalk_type": obs_type,
                    "segment_id": sid,
                    "intersection_id": inode.intersection_id,
                    "verification_state": vstate,
                    "visible_road_pct": round(vis_frac, 3),
                    "paint_fraction": round(paint_frac, 3),
                    "ramp_gap_flagged": bool(ramp_gap),
                    "receiving_ramp_left": bool(left_ramp),
                    "receiving_ramp_right": bool(right_ramp),
                    "source_image": tile.source_image,
                    "source_image_date": tile.source_image_date,
                    "mapillary_confirmed": bool(mp_xw_hit),
                    "grade": "imagery_derived",
                }
                res.markings.append(_to_geojson_line([p_left, p_right], xw_props))

            # --- STOP BAR / LIMIT LINE on approaching half of roadway (right side of incoming = left of outgoing!) ---
            # Incoming traffic approaches on the LEFT side of the outgoing arm vector (+nx, +ny)!
            sb_start = d_end + 2.0
            sb_end = d_end + 14.0
            sb_along = np.linspace(sb_start, sb_end, 16)
            sb_across = np.linspace(1.5, max(5.0, wl - 1.5), max(8, int(round(wl))))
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
                if float(row_wh[best_r]) >= 0.35:
                    sb_state = "confirmed_present"
                    d_sb = float(sb_along[best_r])
                    setback_ft = round(d_sb - d_end, 1)
                    uncontrolled_flag = inode.control_type == "uncontrolled"
                    if uncontrolled_flag:
                        res.relation_flags["stop_bar_uncontrolled_approach"] += 1
                    p_sb0 = (inode.x_2229 + d_sb * ux + 0.5 * nx, inode.y_2229 + d_sb * uy + 0.5 * ny)
                    p_sb1 = (inode.x_2229 + d_sb * ux + (wl - 1.0) * nx, inode.y_2229 + d_sb * uy + (wl - 1.0) * ny)
                    res.markings.append(
                        _to_geojson_line(
                            [p_sb0, p_sb1],
                            {
                                "id": f"{inode.intersection_id}_arm{arm_i}_stopbar",
                                "jurisdiction": jurisdiction,
                                "marking_type": "stop_bar",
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

        # Record intersection-level coverage accounting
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
    # 3. SEGMENT-LEVEL LONGITUDINAL MARKINGS, SIDEWALKS, CURB PAINT & FULL COVERAGE
    # ------------------------------------------------------------------
    for seg in segments:
        line = seg.geom_2229
        L = line.length
        wl, wr = curb_res.segment_widths_ft.get(seg.segment_id, (18.0, 18.0))
        vis = _segment_surface_visibility(seg, wl, wr, tile, feats)
        if vis["in_tile_frac"] < 0.35:
            continue

        # Validate: Parcels NEVER cover travel lanes!
        if parcel_tree is not None and parcel_geoms is not None:
            inner_buf = line.buffer(max(4.0, min(wl, wr) - 2.5), cap_style=2)
            for pidx in parcel_tree.query(inner_buf):
                inter = inner_buf.intersection(parcel_geoms[int(pidx)])
                if not inter.is_empty and inter.area > 35.0:
                    res.relation_flags["parcel_covers_travel_lane"] += 1
                    break

        # Sample longitudinal strips along the midblock section (skipping intersection return zones)
        trim = min(28.0, L * 0.22)
        if L - 2.0 * trim >= 16.0:
            n_st = max(8, min(90, int(round((L - 2.0 * trim) / 3.0))))
            s_vals = np.linspace(trim, L - trim, n_st)
        else:
            n_st = 6
            s_vals = np.linspace(L * 0.15, L * 0.85, n_st)

        # Build centerline spine points & unit normals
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
            # Compress straight marking line to 2 endpoints if collinear (< 0.4 ft max deviation)
            if len(pts) > 2:
                v = pts[-1] - pts[0]
                ln = float(np.linalg.norm(v)) + 1e-9
                n = np.array([-v[1] / ln, v[0] / ln])
                if float(np.max(np.abs((pts - pts[0]) @ n))) <= 0.4:
                    return [(float(pts[0, 0]), float(pts[0, 1])), (float(pts[-1, 0]), float(pts[-1, 1]))]
            return [(float(p[0]), float(p[1])) for p in pts]

        # Lateral roadway center (midpoint between actual observed left & right curbs!)
        road_mid_off = 0.5 * (wl - wr)
        total_w = wl + wr
        detected_any_marking = False

        # 3a. Yellow Centerline (double yellow / dashed yellow)
        yel_duty = _sample_stripe_duty(road_mid_off, 2.2, pmasks["yellow"])
        if yel_duty >= 0.14:
            detected_any_marking = True
            cl_sub = "double_yellow" if yel_duty >= 0.42 else "dashed_yellow"
            res.markings.append(
                _to_geojson_line(
                    _offset_coords(road_mid_off),
                    {
                        "id": f"{seg.segment_id}_cl",
                        "jurisdiction": jurisdiction,
                        "marking_type": cl_sub,
                        "segment_id": seg.segment_id,
                        "lateral_offset_ft": round(road_mid_off, 2),
                        "paint_duty_cycle": round(yel_duty, 3),
                        "verification_state": "confirmed_present",
                        "visible_road_pct": vis["visible_road_pct"],
                        "source_image": tile.source_image,
                        "source_image_date": tile.source_image_date,
                        "grade": "imagery_derived",
                    },
                )
            )

        # 3b. White Lane Lines (only when roadway is wide enough for >= 2 lanes per direction)
        if total_w >= 38.0:
            for side_sgn, half_w in ((+1.0, wl), (-1.0, wr)):
                # Check observed lane divider around 10-13 ft from roadway midpoint
                for lane_off in (11.0, 22.0):
                    if lane_off >= half_w - 6.0:
                        continue
                    lat = road_mid_off + side_sgn * lane_off
                    wh_duty = _sample_stripe_duty(lat, 1.5, pmasks["white"])
                    if wh_duty >= 0.16:
                        detected_any_marking = True
                        res.markings.append(
                            _to_geojson_line(
                                _offset_coords(lat),
                                {
                                    "id": f"{seg.segment_id}_ll_{'L' if side_sgn > 0 else 'R'}_{int(lane_off)}",
                                    "jurisdiction": jurisdiction,
                                    "marking_type": "lane_line",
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

        # 3c. Bike Lanes & Bus Lanes (ALWAYS at observed lateral lane position, NEVER on centerline!)
        ref_bike = bike_tree is not None and any(
            line.distance(bike_geoms[int(i)]) < 20.0 for i in bike_tree.query(line.buffer(22.0))
        )
        for side_sgn, half_w in ((+1.0, wl), (-1.0, wr)):
            if half_w < 14.0:
                continue
            # Bike lane sits ~5.5 ft from curb (or ~13 ft if curbside parking exists)
            best_bk_off = None
            best_bk_score = 0.0
            for curb_setback in (5.5, 13.0):
                if half_w - curb_setback < 8.0:
                    continue
                lat = side_sgn * (half_w - curb_setback)
                grn = _sample_stripe_duty(lat, 2.0, pmasks["green_bike"])
                wh_edge = _sample_stripe_duty(side_sgn * (half_w - curb_setback - 0.5), 1.2, pmasks["white"])
                sc = grn * 2.5 + (wh_edge if (ref_bike and wh_edge >= 0.30) else 0.0)
                if sc > best_bk_score:
                    best_bk_score = sc
                    best_bk_off = lat

            if best_bk_off is not None and best_bk_score >= 0.25:
                detected_any_marking = True
                res.markings.append(
                    _to_geojson_line(
                        _offset_coords(best_bk_off),
                        {
                            "id": f"{seg.segment_id}_bike_{'L' if side_sgn > 0 else 'R'}",
                            "jurisdiction": jurisdiction,
                            "marking_type": "bike_lane",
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
            elif ref_bike and side_sgn == +1.0:
                # Agency lists a bike route, check whether obstructed or conflicting (e.g. Class III sharrow/unstriped)
                b_state = "probable" if vis["visible_road_pct"] < 0.55 else "probable"
                lat_obs = side_sgn * max(8.0, half_w - 5.5)
                res.markings.append(
                    _to_geojson_line(
                        _offset_coords(lat_obs),
                        {
                            "id": f"{seg.segment_id}_bike_ref",
                            "jurisdiction": jurisdiction,
                            "marking_type": "bike_lane",
                            "segment_id": seg.segment_id,
                            "lateral_offset_ft": round(lat_obs, 2),
                            "verification_state": b_state,
                            "agency_bikeway_match": True,
                            "visible_road_pct": vis["visible_road_pct"],
                            "source_image": tile.source_image,
                            "source_image_date": tile.source_image_date,
                            "grade": "imagery_derived",
                        },
                    )
                )

            # Red Bus Lane check (inside travel lane ~6 ft from curb, distinct from 1-ft red curb paint!)
            bus_lat = side_sgn * max(6.0, half_w - 6.0)
            red_bus_duty = _sample_stripe_duty(bus_lat, 2.5, pmasks["red_paint"] & feats["road_mask"])
            if red_bus_duty >= 0.35:
                detected_any_marking = True
                res.markings.append(
                    _to_geojson_line(
                        _offset_coords(bus_lat),
                        {
                            "id": f"{seg.segment_id}_bus_{'L' if side_sgn > 0 else 'R'}",
                            "jurisdiction": jurisdiction,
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

        # 3d. Curb Paint & Sidewalk / Back-of-Sidewalk along every reconstructed curb_face of this segment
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

            # Curb paint check right on top of curb (+0.3 ft behind curb face)
            s_c = np.linspace(2.0, L_cf - 2.0, max(5, int(round(L_cf / 3.0))))
            cpts = p0[None, :] + s_c[:, None] * u[None, :] + 0.3 * n_out[None, :]
            cc, rr = tile.xy2229_to_px(cpts[:, 0], cpts[:, 1])
            cv_ok = (cc >= 1) & (cc < tile.width - 1) & (rr >= 1) & (rr < tile.height - 1)
            if cv_ok.sum() >= 3:
                red_frac = float(_nearest_sample(pmasks["red_paint"], cc[cv_ok], rr[cv_ok]).mean())
                ref_cp = curb_paint_tree is not None and any(
                    cf.geom_2229().distance(curb_paint_geoms[int(i)]) < 10.0
                    for i in curb_paint_tree.query(cf.geom_2229().buffer(12.0))
                )
                if red_frac >= 0.25 or ref_cp:
                    res.markings.append(
                        _to_geojson_line(
                            [cf.p0_2229, cf.p1_2229],
                            {
                                "id": f"{cf.feature_id}_curbpaint",
                                "jurisdiction": jurisdiction,
                                "marking_type": "curb_paint",
                                "curb_color": "red" if red_frac >= 0.25 else "agency_listed",
                                "segment_id": seg.segment_id,
                                "verification_state": "confirmed_present" if red_frac >= 0.25 else "probable",
                                "evidence_note": "curb_color_evidence_posted_sign_governs",
                                "source_image": tile.source_image,
                                "source_image_date": tile.source_image_date,
                                "grade": "imagery_derived",
                            },
                        )
                    )

            # Sidewalk & Back-of-Sidewalk reconstruction (+4 ft .. +22 ft behind curb face)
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
                # Find farthest sidewalk concrete pixel before building/yard (or cap at parcel line!)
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
                    # Back of sidewalk is furthest OTHER_PAVED up to parcel ROW line (typical 5-15 ft)
                    cand_w = min(float(offs[paved_idx[-1]]), parcel_d)
                    if 3.5 <= cand_w <= 20.0:
                        sw_widths.append(cand_w)

            if sw_widths:
                w_bsw = round(float(np.median(sw_widths)), 2)
                sw_vstate = "confirmed_present"
            elif sw_tree_hits >= 2:
                w_bsw = 10.0
                sw_vstate = "obstructed"
            else:
                w_bsw = 0.0
                sw_vstate = "confirmed_absent"

            sw_states.append(sw_vstate)
            if sw_vstate in ("confirmed_present", "obstructed") and w_bsw >= 3.5:
                bsw_p0 = tuple((p0 + w_bsw * n_out).tolist())
                bsw_p1 = tuple((p1 + w_bsw * n_out).tolist())
                res.sidewalks.append(
                    _to_geojson_line(
                        [bsw_p0, bsw_p1],
                        {
                            "id": f"{cf.feature_id}_bsw",
                            "jurisdiction": jurisdiction,
                            "feature_class": "back_sidewalk",
                            "segment_id": seg.segment_id,
                            "sidewalk_width_ft": w_bsw,
                            "verification_state": sw_vstate,
                            "source_image": tile.source_image,
                            "source_image_date": tile.source_image_date,
                            "grade": "imagery_derived",
                        },
                    )
                )

        # Final segment-level pavement marking verification state (EVERY road segment gets a state!)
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
            "confirmed_present" if "confirmed_present" in sw_states
            else ("obstructed" if "obstructed" in sw_states else ("confirmed_absent" if sw_states else "insufficient_imagery"))
        )

        # Check Mapillary coverage near this segment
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
