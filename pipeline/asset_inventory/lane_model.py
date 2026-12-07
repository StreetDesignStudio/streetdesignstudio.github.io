"""Coherent Individual-Lane Roadway Geometry Model (Sections 7, 13 & 14).

Models every intersection approach as an interconnected system of individual lanes bounded by:
  - Physical curb lines (left & right curb faces measured from LA BOE curbs)
  - Centerline / Double-Yellow Centerline (DYCL) or raised median edge
  - Individual lane boundaries (left-turn pocket, through lanes #1..N, bike/parking/right-turn lanes)
  - Individual lane centerlines (exact transverse midpoint of EACH lane, never half-roadway midpoint!)

Drives:
  1. Continuous approach limit lines spanning cleanly from DYCL / left approach edge to right curb.
  2. Individual lane-centered CA MUTCD pavement turn arrows (centered transversely within the
     exact lane they serve and oriented strictly to the local lane tangent).
"""
from __future__ import annotations

import math
from typing import Any

import numpy as np

from .geo import dist_ft, epsg2229_to_wgs84, round_half, wgs84_to_epsg2229


def _ray_curb_hit(
    ox: float,
    oy: float,
    dx_u: float,
    dy_u: float,
    curb_segs_xy: list[tuple[tuple[float, float], tuple[float, float]]],
    *,
    min_n: float = 8.0,
    max_n: float = 65.0,
) -> float | None:
    """Intersect ray (ox, oy) + n * (dx_u, dy_u) with curb segments, returning nearest n in [min_n, max_n]."""
    best = max_n + 1.0
    for a, b in curb_segs_xy:
        sx, sy = b[0] - a[0], b[1] - a[1]
        det = dx_u * (-sy) - dy_u * (-sx)
        if abs(det) < 1e-6:
            continue
        rx, ry = a[0] - ox, a[1] - oy
        n_val = (rx * (-sy) - ry * (-sx)) / det
        t_val = (dx_u * ry - dy_u * rx) / det
        if 0.0 <= t_val <= 1.0 and min_n <= n_val < best:
            best = n_val
    return best if best <= max_n else None


def build_approach_lane_model(
    ix_xy: tuple[float, float],
    leg_hdg_deg: float,
    curb_segs_xy: list[tuple[tuple[float, float], tuple[float, float]]],
    *,
    observed_markings: list[dict[str, Any]] | None = None,
    has_left_turn_pocket: bool = False,
    total_lanes_prior: int | None = None,
    one_way_approaching: bool = False,
    has_bike_lane: bool = False,
) -> dict[str, Any]:
    """Construct an individual-lane geometric model for an approaching leg (traffic travels OPPOSITE leg_hdg_deg).

    Local road frame:
      - Origin: `(ox, oy)` shifted laterally onto the exact geometric centerline (or DYCL) of the leg.
      - `+s` along `(fx, fy) = (sin(leg_hdg), cos(leg_hdg))` pointing AWAY from the intersection.
      - `+n` along `(lx, ly) = (-fy, fx)` pointing LEFT of outgoing = **APPROACHING HALF** in US right-hand traffic!
      - `-n` points into the departing/opposing half.
    """
    cx, cy = ix_xy
    rad = math.radians(float(leg_hdg_deg))
    fx, fy = math.sin(rad), math.cos(rad)
    lx, ly = -fy, fx

    # 1. Measure actual left (+n, approaching right curb) and right (-n, opposing curb) curb faces
    pos_hits: list[float] = []
    neg_hits: list[float] = []
    for s_probe in (75.0, 100.0, 130.0, 160.0):
        px = cx + s_probe * fx
        py = cy + s_probe * fy
        h_pos = _ray_curb_hit(px, py, lx, ly, curb_segs_xy)
        h_neg = _ray_curb_hit(px, py, -lx, -ly, curb_segs_xy)
        if h_pos is not None:
            pos_hits.append(h_pos)
        if h_neg is not None:
            neg_hits.append(-h_neg)

    if pos_hits and neg_hits:
        raw_pos = float(np.median(pos_hits))
        raw_neg = float(np.median(neg_hits))
        curb_to_curb = raw_pos - raw_neg
        lat_shift = 0.5 * (raw_pos + raw_neg)
    else:
        curb_to_curb = 60.0
        lat_shift = 0.0

    ox = cx + lat_shift * lx
    oy = cy + lat_shift * ly
    half_w = 0.5 * curb_to_curb

    # 2. Refine centerline (n_cl) and lane dividers from observed DYCL & white lane lines along this leg
    dycl_ns: list[float] = []
    lane_div_ns: list[float] = []
    for m in (observed_markings or []):
        g = m.get("geometry") or {}
        if g.get("type") != "LineString" or len(g.get("coordinates") or []) < 2:
            continue
        p = m.get("properties") or m
        attrs = p.get("attributes") or p
        pat = str(attrs.get("pattern") or "").lower()
        if pat in ("stop_bar", "limit_line") or attrs.get("symbol_type"):
            continue
        pts = [wgs84_to_epsg2229(float(c[0]), float(c[1])) for c in g["coordinates"]]
        mid_x = 0.5 * (pts[0][0] + pts[-1][0])
        mid_y = 0.5 * (pts[0][1] + pts[-1][1])
        s_m = (mid_x - ox) * fx + (mid_y - oy) * fy
        n_m = (mid_x - ox) * lx + (mid_y - oy) * ly
        if not (45.0 <= s_m <= 240.0 and abs(n_m) <= half_w - 1.5):
            continue
        # Ensure parallel to this leg (|dot| >= 0.85)
        L_m = dist_ft(pts[0], pts[-1])
        if L_m < 8.0:
            continue
        ux, uy = (pts[-1][0] - pts[0][0]) / L_m, (pts[-1][1] - pts[0][1]) / L_m
        if abs(ux * fx + uy * fy) < 0.85:
            continue
        if pat == "double_yellow":
            dycl_ns.append(n_m)
        elif n_m > 4.0:
            lane_div_ns.append(n_m)

    n_left_bound = float(np.median(dycl_ns)) if dycl_ns else (-half_w + 1.0 if one_way_approaching else 0.0)
    n_right_curb = half_w

    # 3. Partition approaching width [n_left_bound .. n_right_curb] into individual lanes
    avail_w = max(10.0, n_right_curb - n_left_bound)
    bike_w = 5.5 if (has_bike_lane and avail_w >= 26.0) else 0.0
    # Typical parking/gutter buffer on wide LA arterials (>30 ft half-width)
    gutter_w = 1.0
    veh_right = n_right_curb - gutter_w - bike_w

    # Cluster observed white lane dividers inside [n_left_bound + 7.5 .. veh_right - 7.5]
    dividers: list[float] = []
    for nv in sorted(lane_div_ns):
        if n_left_bound + 7.5 <= nv <= veh_right - 7.5:
            if not dividers or (nv - dividers[-1]) >= 7.5:
                dividers.append(nv)
            else:
                dividers[-1] = 0.5 * (dividers[-1] + nv)

    lanes: list[dict[str, Any]] = []
    if dividers:
        edges = [n_left_bound] + dividers + [veh_right]
        for idx_l in range(len(edges) - 1):
            n0, n1 = edges[idx_l], edges[idx_l + 1]
            w_l = n1 - n0
            # Split an overly wide unstriped multi-lane band (>= 19 ft) cleanly into 2 standard lanes
            if w_l >= 19.5:
                n_sub = max(2, int(round(w_l / 11.0)))
                sw = w_l / n_sub
                for k_s in range(n_sub):
                    lo = n0 + k_s * sw
                    hi = lo + sw
                    lanes.append({"n_lo": lo, "n_hi": hi, "n_center": 0.5 * (lo + hi), "width_ft": round_half(sw)})
            else:
                lanes.append({"n_lo": n0, "n_hi": n1, "n_center": 0.5 * (n0 + n1), "width_ft": round_half(w_l)})
    else:
        veh_w = max(10.0, veh_right - n_left_bound)
        if total_lanes_prior and total_lanes_prior >= 2:
            n_app = max(1, (total_lanes_prior + (1 if has_left_turn_pocket else 0)) // 2)
        else:
            n_app = max(1, min(4, int(round(veh_w / 11.0))))
        if has_left_turn_pocket and veh_w >= 20.0 and n_app >= 2:
            lt_w = min(11.0, max(9.5, veh_w / n_app))
            lanes.append({"n_lo": n_left_bound, "n_hi": n_left_bound + lt_w, "n_center": n_left_bound + 0.5 * lt_w, "width_ft": round_half(lt_w), "role": "left_turn_pocket"})
            rem = veh_w - lt_w
            rem_n = max(1, n_app - 1)
            lw = rem / rem_n
            for k_r in range(rem_n):
                lo = n_left_bound + lt_w + k_r * lw
                hi = lo + lw
                lanes.append({"n_lo": lo, "n_hi": hi, "n_center": 0.5 * (lo + hi), "width_ft": round_half(lw), "role": f"through_{k_r + 1}"})
        else:
            lw = veh_w / n_app
            for k_r in range(n_app):
                lo = n_left_bound + k_r * lw
                hi = lo + lw
                lanes.append({"n_lo": lo, "n_hi": hi, "n_center": 0.5 * (lo + hi), "width_ft": round_half(lw), "role": f"lane_{k_r + 1}"})

    # Assign semantic roles to lanes if not yet set
    for i_l, ln in enumerate(lanes):
        if "role" not in ln:
            if i_l == 0 and (has_left_turn_pocket or (len(lanes) >= 3 and ln["width_ft"] <= 11.5)):
                ln["role"] = "left_turn_pocket"
            elif i_l == len(lanes) - 1 and ln["width_ft"] <= 10.0 and avail_w >= 28.0:
                ln["role"] = "parking_or_curb_lane"
            else:
                ln["role"] = f"through_{i_l + 1}"
        ln["lane_index"] = i_l

    if bike_w > 0.0:
        lanes.append({
            "lane_index": len(lanes),
            "role": "bike_lane",
            "n_lo": veh_right,
            "n_hi": n_right_curb - gutter_w,
            "n_center": 0.5 * (veh_right + n_right_curb - gutter_w),
            "width_ft": round_half(bike_w),
        })

    return {
        "origin_xy": (ox, oy),
        "leg_hdg_deg": float(leg_hdg_deg),
        "approach_travel_hdg_deg": round((float(leg_hdg_deg) + 180.0) % 360.0, 1),
        "fx": fx,
        "fy": fy,
        "lx": lx,
        "ly": ly,
        "curb_to_curb_ft": round_half(curb_to_curb),
        "n_left_bound": round(n_left_bound, 2),
        "n_right_curb": round(n_right_curb, 2),
        "lanes": lanes,
    }


def snap_arrow_to_individual_lane_center(
    arrow_xy: tuple[float, float],
    symbol_type: str,
    approach_model: dict[str, Any],
) -> dict[str, Any]:
    """Assign an observed pavement turn arrow to its exact individual lane and center it transversely
    on that lane's centerline (0.00 ft transverse centering error within the lane)."""
    ox, oy = approach_model["origin_xy"]
    fx, fy = approach_model["fx"], approach_model["fy"]
    lx, ly = approach_model["lx"], approach_model["ly"]
    s_obs = (arrow_xy[0] - ox) * fx + (arrow_xy[1] - oy) * fy
    n_obs = (arrow_xy[0] - ox) * lx + (arrow_xy[1] - oy) * ly

    veh_lanes = [ln for ln in approach_model["lanes"] if ln.get("role") != "bike_lane"]
    if not veh_lanes:
        return {"xy": arrow_xy, "lane_index": 0, "lane_role": "unknown", "lane_width_ft": 11.0, "shift_ft": 0.0}

    sym = str(symbol_type or "").lower()
    if "left" in sym and "through" not in sym:
        # Exclusive left-turn arrow belongs in the innermost approaching lane (index 0)
        chosen = veh_lanes[0]
    elif "right" in sym and "through" not in sym:
        chosen = veh_lanes[-1]
    else:
        chosen = min(veh_lanes, key=lambda ln: abs(n_obs - float(ln["n_center"])))

    n_ctr = float(chosen["n_center"])
    snapped_xy = (ox + s_obs * fx + n_ctr * lx, oy + s_obs * fy + n_ctr * ly)
    return {
        "xy": snapped_xy,
        "lonlat": [round(v, 6) for v in epsg2229_to_wgs84(*snapped_xy)],
        "lane_index": chosen["lane_index"],
        "lane_role": chosen["role"],
        "lane_width_ft": chosen["width_ft"],
        "lane_center_n_ft": round(n_ctr, 2),
        "transverse_shift_ft": round(abs(n_obs - n_ctr), 2),
        "bearing_deg": approach_model["approach_travel_hdg_deg"],
    }


def build_continuous_limit_line(
    approach_model: dict[str, Any],
    s_stop_ft: float,
    *,
    curb_inset_ft: float = 1.0,
) -> dict[str, Any]:
    """Reconstruct ONE continuous approach limit line extending cleanly from the DYCL / left approach
    boundary to the right approaching curb (inset 1.0 ft), never intruding into opposing lanes."""
    ox, oy = approach_model["origin_xy"]
    fx, fy = approach_model["fx"], approach_model["fy"]
    lx, ly = approach_model["lx"], approach_model["ly"]
    n0 = float(approach_model["n_left_bound"]) + 0.35  # Cleanly meets outer DYCL yellow stripe
    n1 = float(approach_model["n_right_curb"]) - float(curb_inset_ft)
    if n1 - n0 < 8.0:
        n1 = n0 + 10.0
    p0 = (ox + s_stop_ft * fx + n0 * lx, oy + s_stop_ft * fy + n0 * ly)
    p1 = (ox + s_stop_ft * fx + n1 * lx, oy + s_stop_ft * fy + n1 * ly)
    c0 = epsg2229_to_wgs84(*p0)
    c1 = epsg2229_to_wgs84(*p1)
    return {
        "p0_xy": p0,
        "p1_xy": p1,
        "length_ft": round_half(n1 - n0),
        "geometry": {
            "type": "LineString",
            "coordinates": [[round(c0[0], 6), round(c0[1], 6)], [round(c1[0], 6), round(c1[1], 6)]],
        },
    }


def format_dim_ft(val_ft: float) -> str:
    """Format a roadway lane dimension in CAD engineering feet (e.g., 11' or 11.5')."""
    r = round_half(val_ft)
    return f"{int(r)}'" if abs(r - round(r)) < 0.05 else f"{r:.1f}'"


def build_marked_lane_dimensions(
    approach_model: dict[str, Any],
    s_dim_ft: float,
    *,
    tick_half_ft: float = 1.5,
) -> dict[str, Any]:
    """Build CAD dimension linework (continuous perpendicular line + 45-deg architectural ticks at every
    marked lane boundary) and centered foot-width labels for EVERY individual lane in an approach_model."""
    ox, oy = approach_model["origin_xy"]
    fx, fy = approach_model["fx"], approach_model["fy"]
    lx, ly = approach_model["lx"], approach_model["ly"]
    lanes = list(approach_model.get("lanes") or [])
    if not lanes:
        return {"line_coords": [], "labels": []}

    edges_n: list[float] = sorted({round(float(ln["n_lo"]), 2) for ln in lanes} | {round(float(ln["n_hi"]), 2) for ln in lanes})
    n_min, n_max = edges_n[0], edges_n[-1]

    def _pt(s_v: float, n_v: float) -> list[float]:
        lo, la = epsg2229_to_wgs84(ox + s_v * fx + n_v * lx, oy + s_v * fy + n_v * ly)
        return [round(lo, 6), round(la, 6)]

    # Continuous perpendicular dimension line + 45-degree CAD tick mark at every lane edge
    segs: list[list[list[float]]] = [[_pt(s_dim_ft, n_min), _pt(s_dim_ft, n_max)]]
    for en in edges_n:
        segs.append([_pt(s_dim_ft - tick_half_ft, en - tick_half_ft), _pt(s_dim_ft + tick_half_ft, en + tick_half_ft)])

    labels: list[dict[str, Any]] = []
    for ln in lanes:
        w = round_half(float(ln["n_hi"]) - float(ln["n_lo"]))
        if w < 3.0:
            continue
        nc = 0.5 * (float(ln["n_lo"]) + float(ln["n_hi"]))
        labels.append({
            "label": format_dim_ft(w),
            "width_ft": w,
            "role": str(ln.get("role") or "lane"),
            "coordinates": _pt(s_dim_ft + 2.0, nc),
        })

    return {
        "line_coords": segs,
        "labels": labels,
        "total_width_ft": round_half(n_max - n_min),
    }
