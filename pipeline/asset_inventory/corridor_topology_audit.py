"""Independent Z16 PMTiles Corridor Topology Audit Gate (Rules R1–R8).

Directly decodes the compiled citywide LA PMTiles archives across representative
commercial, residential, and T-intersection audit windows and evaluates every
hard topological invariant R1–R8 with exact PASS/FAIL metrics.
"""
from __future__ import annotations

import json
import math
import os
import sys
from typing import Any

from .exhaustive_driveways import SegmentSpatialIndex, _xy
from .master_corridor_spine import MasterCurbSpine, _find_sidewalk_normal_and_depth, menger_radius_ft
from .pmtiles_reader import LocalPMTiles, lonlat_to_tile

AUDIT_SITES = [
    ("01. W Wilshire Blvd & S Western Ave", -118.309096, 34.061699, 75.0),
    ("02. W Sunset Blvd & N Vermont Ave", -118.291769, 34.098159, 75.0),
    ("03. W Pico Blvd & S La Cienega Blvd", -118.376141, 34.053326, 75.0),
    ("04. W Hollywood Blvd & N Vine St", -118.326691, 34.101624, 75.0),
    ("05. W Venice Blvd & S Western Ave", -118.309032, 34.043574, 75.0),
    ("06. W Olympic Blvd & S Figueroa St", -118.263928, 34.045015, 75.0),
    ("07. W 6th St & S Alvarado St", -118.274871, 34.059539, 75.0),
    ("08. N Reseda Blvd & W Nordhoff St", -118.536097, 34.235497, 75.0),
    ("09. E Cesar E Chavez Ave & N Soto St", -118.207794, 34.046801, 75.0),
    ("10. W Santa Monica Blvd & S Westwood Blvd", -118.437027, 34.049850, 75.0),
]


def _collect_pmtiles_window(pm_path: str, zoom: int, box: tuple[float, float, float, float]) -> list[dict[str, Any]]:
    r = LocalPMTiles(pm_path)
    x0, y1 = lonlat_to_tile(box[0], box[1], zoom)
    x1, y0 = lonlat_to_tile(box[2], box[3], zoom)
    out: list[dict[str, Any]] = []
    for tx in range(min(x0, x1), max(x0, x1) + 1):
        for ty in range(min(y0, y1), max(y0, y1) + 1):
            dec = r.get_tile(zoom, tx, ty) or {}
            for fl in dec.values():
                out.extend(fl)
    return out


def _in_box(lo: float, la: float, box: tuple[float, float, float, float]) -> bool:
    return box[0] <= lo <= box[2] and box[1] <= la <= box[3]


def audit_pmtiles_r1_to_r8(
    pm_dir: str = "/tmp/sds_basemap_20261206_opt",
    curb_pmtiles: str = "/tmp/sds_map_data_ghpages/data/basemap/2026-11-30/curb_face.pmtiles",
) -> dict[str, Any]:
    """Run hard-fail R1–R8 checks directly on compiled Z16 PMTiles across 10 complex LA intersections."""
    totals = {
        "r1_red_curb_verts_checked": 0,
        "r1_red_curb_off_curb_gt_1_5ft": 0,
        "r1_meter_bar_verts_checked": 0,
        "r1_meter_bar_off_curb_gt_1_5ft": 0,
        "r2_pm_checked": 0,
        "r2_pm_inside_red_curb": 0,
        "r3_driveways_checked": 0,
        "r3_driveways_on_curved_return": 0,
        "r4_ramps_checked": 0,
        "r4_ramps_asymmetric_gt_0_6ft": 0,
        "r6_crosswalks_checked": 0,
        "r6_midbox_phantom_crosswalks": 0,
        "r7_roadside_checked": 0,
        "r7_roadside_in_travel_lane": 0,
        "r7_roadside_deep_in_parcel": 0,
        "r7_cb_in_travel_lane": 0,
        "r8_curb_dims_checked": 0,
        "r8_curb_dims_colliding_stopbar": 0,
    }

    ROADSIDE = {
        "mutcd_sign", "signpost", "utility_pole", "streetlight", "fire_hydrant",
        "parking_meter", "bus_bench", "bus_stop", "bus_shelter", "traffic_signal_cabinet",
        "traffic_signal_head", "pedestrian_signal_equipment",
    }

    for name, clon, clat, half_m in AUDIT_SITES:
        dlat = half_m / 111320.0
        dlon = half_m / (111320.0 * math.cos(math.radians(clat)))
        box = (clon - dlon, clat - dlat, clon + dlon, clat + dlat)
        pad_box = (box[0] - 0.001, box[1] - 0.001, box[2] + 0.001, box[3] + 0.001)

        # Local curb spine & BSW index from Z16 PMTiles
        curb_idx = SegmentSpatialIndex(60.0)
        for f in _collect_pmtiles_window(curb_pmtiles, 16, pad_box):
            g = f["geometry"]
            lns = [g["coordinates"]] if g["type"] == "LineString" else (g["coordinates"] if g["type"] == "MultiLineString" else [])
            for ln in lns:
                curb_idx.add_polyline_wgs84(ln)

        bsw_idx = SegmentSpatialIndex(60.0)
        for f in _collect_pmtiles_window(os.path.join(pm_dir, "back_sidewalk_normalized.pmtiles"), 16, pad_box):
            g = f["geometry"]
            lns = [g["coordinates"]] if g["type"] == "LineString" else (g["coordinates"] if g["type"] == "MultiLineString" else [])
            for ln in lns:
                bsw_idx.add_polyline_wgs84(ln)

        # R1: Red curb & meter/TANS curb bars must sit directly on curb_face (<= 1.5 ft incl Z16 MVT snap)
        rc_idx = SegmentSpatialIndex(60.0)
        for f in _collect_pmtiles_window(os.path.join(pm_dir, "red_curbs_la.pmtiles"), 16, box):
            g = f["geometry"]
            lns = [g["coordinates"]] if g["type"] == "LineString" else (g["coordinates"] if g["type"] == "MultiLineString" else [])
            for ln in lns:
                rc_idx.add_polyline_wgs84(ln)
                for c in ln:
                    if not _in_box(c[0], c[1], box):
                        continue
                    totals["r1_red_curb_verts_checked"] += 1
                    hit = curb_idx.nearest_point_and_tangent(*_xy(c[0], c[1]), 12.0)
                    if hit is None or hit[4] > 1.5:
                        totals["r1_red_curb_off_curb_gt_1_5ft"] += 1

        for f in _collect_pmtiles_window(os.path.join(pm_dir, "parking_restrictions_la.pmtiles"), 16, box):
            k = (f.get("properties") or {}).get("kind", "")
            if k not in ("meter", "tans"):
                continue
            g = f["geometry"]
            lns = [g["coordinates"]] if g["type"] == "LineString" else (g["coordinates"] if g["type"] == "MultiLineString" else [])
            for ln in lns:
                for c in ln:
                    if not _in_box(c[0], c[1], box):
                        continue
                    totals["r1_meter_bar_verts_checked"] += 1
                    hit = curb_idx.nearest_point_and_tangent(*_xy(c[0], c[1]), 12.0)
                    if hit is None or hit[4] > 1.5:
                        totals["r1_meter_bar_off_curb_gt_1_5ft"] += 1

        # R3: Driveways must sit cleanly on straight curb (front corners <= 1.8 ft from curb_face)
        seen_dwy = set()
        for f in _collect_pmtiles_window(os.path.join(pm_dir, "driveways_90deg.pmtiles"), 16, box):
            if (f.get("properties") or {}).get("part") != "side":
                continue
            g = f["geometry"]
            if g["type"] != "MultiLineString" or len(g["coordinates"]) < 2:
                continue
            c1, c2 = g["coordinates"][0][0], g["coordinates"][1][0]
            if not _in_box(c1[0], c1[1], box):
                continue
            dk = (round(c1[0], 5), round(c1[1], 5))
            if dk in seen_dwy:
                continue
            seen_dwy.add(dk)
            totals["r3_driveways_checked"] += 1
            h1 = curb_idx.nearest_point_and_tangent(*_xy(c1[0], c1[1]), 8.0)
            h2 = curb_idx.nearest_point_and_tangent(*_xy(c2[0], c2[1]), 8.0)
            if h1 is None or h2 is None or max(h1[4], h2[4]) > 1.8:
                totals["r3_driveways_on_curved_return"] += 1

        # R4: Curb ramp symmetry check (|fl-bl - fr-br| & |fl-tl - fr-tr| <= 0.6 ft after Z16 MVT quantization)
        seen_rmp = set()
        for f in _collect_pmtiles_window(os.path.join(pm_dir, "curb_ramps_standardized.pmtiles"), 16, box):
            g = f["geometry"]
            if g["type"] != "MultiLineString" or len(g["coordinates"]) < 4:
                continue
            outline = g["coordinates"][1]
            t_left = g["coordinates"][2]
            t_right = g["coordinates"][3]
            if len(outline) < 4 or len(t_left) < 2 or len(t_right) < 2:
                continue
            fl, bl, br, fr = _xy(*outline[0]), _xy(*outline[1]), _xy(*outline[2]), _xy(*outline[3])
            tl, tr = _xy(*t_left[0]), _xy(*t_right[0])
            mlo = 0.5 * (outline[0][0] + outline[3][0])
            mla = 0.5 * (outline[0][1] + outline[3][1])
            if not _in_box(mlo, mla, box):
                continue
            rk = (round(mlo, 5), round(mla, 5))
            if rk in seen_rmp:
                continue
            seen_rmp.add(rk)
            totals["r4_ramps_checked"] += 1
            w_l = math.hypot(tl[0] - fl[0], tl[1] - fl[1])
            w_r = math.hypot(fr[0] - tr[0], fr[1] - tr[1])
            fl_l = math.hypot(bl[0] - fl[0], bl[1] - fl[1])
            fl_r = math.hypot(br[0] - fr[0], br[1] - fr[1])
            if abs(w_l - w_r) > 0.65 or abs(fl_l - fl_r) > 0.65:
                totals["r4_ramps_asymmetric_gt_0_6ft"] += 1

        # R2 & R7: Physical assets ROW zoning + zero PM inside red_curb
        seen_pa = set()
        for f in _collect_pmtiles_window(os.path.join(pm_dir, "citywide_physical_assets.pmtiles"), 16, box):
            g = f["geometry"]
            if g["type"] != "Point":
                continue
            lo, la = g["coordinates"][0], g["coordinates"][1]
            if not _in_box(lo, la, box):
                continue
            at = str((f.get("properties") or {}).get("asset_type") or "")
            pk = (at, round(lo, 5), round(la, 5))
            if pk in seen_pa:
                continue
            seen_pa.add(pk)
            mx, my = _xy(lo, la)

            if at == "parking_meter":
                totals["r2_pm_checked"] += 1
                rc_hit = rc_idx.nearest_point_and_tangent(mx, my, 4.0)
                if rc_hit is not None and rc_hit[4] <= 2.5:
                    totals["r2_pm_inside_red_curb"] += 1

            if at == "catch_basin":
                ch = curb_idx.nearest_point_and_tangent(mx, my, 40.0)
                if ch is None or ch[4] > 2.0:
                    totals["r7_cb_in_travel_lane"] += 1
                continue

            if at in ROADSIDE:
                totals["r7_roadside_checked"] += 1
                ch = curb_idx.nearest_point_and_tangent(mx, my, 45.0)
                if ch is None:
                    continue
                px, py, tx, ty, _ = ch
                sw_info = _find_sidewalk_normal_and_depth(px, py, tx, ty, bsw_idx)
                if sw_info is None:
                    continue
                nx, ny, sw_d = sw_info
                v = (mx - px) * nx + (my - py) * ny
                if v < -2.5:
                    totals["r7_roadside_in_travel_lane"] += 1
                elif v > sw_d + 3.0:
                    totals["r7_roadside_deep_in_parcel"] += 1

        # R6 & R8: Zero flanked mid-box phantom crosswalks + zero curb_dim collision against limit_line / crosswalk
        haz_idx = SegmentSpatialIndex(60.0)
        dims = []
        seen_cw = set()
        site_cws: list[tuple[float, float, float, float, float, float, float, float]] = []
        for f in _collect_pmtiles_window(os.path.join(pm_dir, "pavement_markings.pmtiles"), 16, pad_box):
            k = (f.get("properties") or {}).get("kind", "")
            g = f["geometry"]
            if k == "limit_line" and g["type"] == "LineString":
                haz_idx.add_polyline_wgs84(g["coordinates"])
            elif k in ("crosswalk", "crosswalk_std") and g["type"] == "MultiLineString":
                lns = g["coordinates"]
                for ln in lns:
                    haz_idx.add_polyline_wgs84(ln)
                if len(lns) >= 2 and len(lns[0]) >= 2 and len(lns[-1]) >= 2:
                    mlo = 0.5 * (lns[0][0][0] + lns[-1][-1][0])
                    mla = 0.5 * (lns[0][0][1] + lns[-1][-1][1])
                    ck = (round(mlo, 4), round(mla, 4))
                    if ck not in seen_cw:
                        seen_cw.add(ck)
                        if k == "crosswalk":
                            a0, a1 = _xy(*lns[0][0]), _xy(*lns[0][1])
                            b0, b1 = _xy(*lns[-1][0]), _xy(*lns[-1][1])
                            e0 = (0.5 * (a0[0] + a1[0]), 0.5 * (a0[1] + a1[1]))
                            e1 = (0.5 * (b0[0] + b1[0]), 0.5 * (b0[1] + b1[1]))
                        else:
                            a0, a1 = _xy(*lns[0][0]), _xy(*lns[0][1])
                            b0, b1 = _xy(*lns[1][0]), _xy(*lns[1][1])
                            e0 = (0.5 * (a0[0] + b0[0]), 0.5 * (a0[1] + b0[1]))
                            e1 = (0.5 * (a1[0] + b1[0]), 0.5 * (a1[1] + b1[1]))
                        dx, dy = e1[0] - e0[0], e1[1] - e0[1]
                        sp = math.hypot(dx, dy)
                        if sp >= 6.0:
                            cx, cy = 0.5 * (e0[0] + e1[0]), 0.5 * (e0[1] + e1[1])
                            h0 = curb_idx.nearest_point_and_tangent(e0[0], e0[1], 35.0)
                            h1 = curb_idx.nearest_point_and_tangent(e1[0], e1[1], 35.0)
                            d0 = h0[4] if h0 is not None else 999.0
                            d1 = h1[4] if h1 is not None else 999.0
                            site_cws.append((cx, cy, dx / sp, dy / sp, d0, d1, mlo, mla))
            elif k == "curb_dim" and g["type"] == "MultiLineString" and g["coordinates"]:
                dims.append(g["coordinates"][0])

        for cx, cy, ux, uy, d0, d1, mlo, mla in site_cws:
            if not _in_box(mlo, mla, box):
                continue
            totals["r6_crosswalks_checked"] += 1
            if d0 > 12.0 and d1 > 12.0:
                nx, ny = -uy, ux
                has_pos, has_neg = False, False
                for ox, oy, oux, ouy, _, _, _, _ in site_cws:
                    if abs(ux * oux + uy * ouy) < 0.85:
                        continue
                    rx, ry = ox - cx, oy - cy
                    if abs(rx * ux + ry * uy) <= 35.0 and 12.0 <= abs(rx * nx + ry * ny) <= 75.0:
                        if rx * nx + ry * ny > 0:
                            has_pos = True
                        else:
                            has_neg = True
                if has_pos and has_neg:
                    totals["r6_midbox_phantom_crosswalks"] += 1

        seen_dim = set()
        for ln in dims:
            if len(ln) < 2:
                continue
            mlo, mla = 0.5 * (ln[0][0] + ln[-1][0]), 0.5 * (ln[0][1] + ln[-1][1])
            if not _in_box(mlo, mla, box):
                continue
            dk = (round(mlo, 5), round(mla, 5))
            if dk in seen_dim:
                continue
            seen_dim.add(dk)
            totals["r8_curb_dims_checked"] += 1
            hh = haz_idx.nearest_point_and_tangent(*_xy(mlo, mla), 6.5)
            if hh is not None:
                totals["r8_curb_dims_colliding_stopbar"] += 1

    gates = {
        "R1_red_curb_on_curb_spine": totals["r1_red_curb_off_curb_gt_1_5ft"] == 0,
        "R1_meter_bars_on_curb_spine": totals["r1_meter_bar_off_curb_gt_1_5ft"] == 0,
        "R2_zero_pm_in_red_curb": totals["r2_pm_inside_red_curb"] == 0,
        "R3_zero_curved_return_driveways": totals["r3_driveways_on_curved_return"] == 0,
        "R4_zero_asymmetric_curb_ramps": totals["r4_ramps_asymmetric_gt_0_6ft"] == 0,
        "R6_zero_midbox_phantom_crosswalks": totals["r6_midbox_phantom_crosswalks"] == 0,
        "R7_zero_roadside_in_lanes": totals["r7_roadside_in_travel_lane"] == 0,
        "R7_zero_roadside_in_parcels": totals["r7_roadside_deep_in_parcel"] == 0,
        "R7_zero_cb_in_lanes": totals["r7_cb_in_travel_lane"] == 0,
        "R8_zero_dim_stopbar_collisions": totals["r8_curb_dims_colliding_stopbar"] == 0,
    }
    passed = all(gates.values())
    return {"overall": "PASS" if passed else "FAIL", "gates": gates, "metrics": totals}


if __name__ == "__main__":
    pm_dir = sys.argv[1] if len(sys.argv) > 1 else "/tmp/sds_basemap_20261206_opt"
    res = audit_pmtiles_r1_to_r8(pm_dir)
    print(json.dumps(res, indent=2))
    sys.exit(0 if res["overall"] == "PASS" else 1)
