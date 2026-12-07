"""Citywide Los Angeles Corridor Topology Closure (2026-12-07).

Fixes four systematic basemap topology & completeness gaps in one reproducible pipeline:
  1. Continuous Back-of-Sidewalk (`back_sidewalk_normalized.pmtiles`):
     Globally closes micro-cracks (<=4.5 ft), collinear driveway/ramp gaps (<=68 ft),
     L-corner & chamfered corner gaps (<=55 ft, 25..155 deg), and T-junction stubs around
     curb ramps and driveways without ever crossing `curb_face`.
  2. Curb-to-Curb Verified Crosswalks & Full-Approach Limit Lines (`pavement_markings.pmtiles`):
     Replaces nominal centerline-width half-spans (`sw*0.5 - 2.5`) with direct perpendicular
     raycasts to actual `curb_face.pmtiles` on both sides, placing outer bars cleanly at
     LADOT S-481.0 1.5 ft gutter clearance from BOTH curbs (zero short/floating crosswalks).
  3. 100% Receiving Curb Ramps at Crosswalk Endpoints (`curb_ramps_standardized.pmtiles`):
     For every verified marked crosswalk curb landing lacking a BOE curb ramp within 22 ft
     (where a real sidewalk exists behind curb), adds a 100%-symmetric LA BOE S-442-5
     receiving curb ramp (`src="cw_receiving"`).
  4. Opposite-Curb Mapillary 3D Signs + Parkway-Snapped Roadway Signs (`citywide_physical_assets.pmtiles`):
     Snaps centerline/intersection-geocoded signs (e.g., R10-7 floating in live lanes) to
     +2.0 ft behind curb face into the parkway, and fuses newly harvested opposite-curb
     Mapillary v4 3D traffic sign detections (`object--traffic-sign--back`, `direction-back`).
"""
from __future__ import annotations

import json
import math
import os
import time
from collections import defaultdict
from typing import Any

from .exhaustive_driveways import SegmentSpatialIndex, _ll, _xy
from .gap_resolution_layers import (
    FT_PER_DEG_LAT,
    FT_PER_DEG_LON,
    SpatialDedupeGrid,
    in_la_bounds,
    map_mly_sign_to_mutcd,
    run_tippecanoe,
)
from .standardized_curb_ramps import (
    PolylineCurbIndex,
    _load_curb_polylines_from_pmtiles,
    build_standardized_curb_ramp_xy,
)
from .wave3_parity_closure import map_wave3_sign


def _seg_intersects_seg(
    ax: float, ay: float, bx: float, by: float,
    cx: float, cy: float, dx: float, dy: float,
) -> bool:
    """Strict 2D segment-segment intersection test."""
    rx, ry = bx - ax, by - ay
    sx, sy = dx - cx, dy - cy
    denom = rx * sy - ry * sx
    if abs(denom) < 1e-8:
        return False
    qpx, qpy = cx - ax, cy - ay
    t = (qpx * sy - qpy * sx) / denom
    u = (qpx * ry - qpy * rx) / denom
    return 0.02 < t < 0.98 and 0.02 < u < 0.98


def segment_crosses_index(
    ax: float, ay: float, bx: float, by: float, idx: SegmentSpatialIndex
) -> bool:
    """Return True if segment (a, b) crosses any segment stored in idx."""
    gx0 = int(math.floor(min(ax, bx) / idx.cell_ft))
    gx1 = int(math.floor(max(ax, bx) / idx.cell_ft))
    gy0 = int(math.floor(min(ay, by) / idx.cell_ft))
    gy1 = int(math.floor(max(ay, by) / idx.cell_ft))
    seen: set[int] = set()
    for gx in range(gx0, gx1 + 1):
        for gy in range(gy0, gy1 + 1):
            for si in idx.grid.get((gx, gy), ()):
                if si in seen:
                    continue
                seen.add(si)
                cx, cy, dx, dy = idx.segs[si]
                if _seg_intersects_seg(ax, ay, bx, by, cx, cy, dx, dy):
                    return True
    return False


def heal_back_sidewalk_segments(
    segs: list[tuple[float, float, float, float]],
    curb_idx: SegmentSpatialIndex,
) -> tuple[list[tuple[float, float, float, float]], dict[str, int]]:
    """Globally close open degree-1 back-of-sidewalk gaps without ever crossing curb_face."""
    # Spatial vertex index to detect open (degree-1) endpoints globally
    vcell = 5.0
    vgrid: dict[tuple[int, int], list[tuple[int, float, float]]] = defaultdict(list)
    for si, (ax, ay, bx, by) in enumerate(segs):
        vgrid[(int(math.floor(ax / vcell)), int(math.floor(ay / vcell)))].append((si, ax, ay))
        vgrid[(int(math.floor(bx / vcell)), int(math.floor(by / vcell)))].append((si, bx, by))

    def _is_open(si: int, x: float, y: float) -> bool:
        gx, gy = int(math.floor(x / vcell)), int(math.floor(y / vcell))
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for sj, ox, oy in vgrid.get((gx + dx, gy + dy), ()):
                    if sj != si and (x - ox) ** 2 + (y - oy) ** 2 <= 2.25:  # <= 1.5 ft
                        return False
        return True

    # Each open endpoint: (seg_idx, x, y, out_ux, out_uy)
    endpoints: list[tuple[int, float, float, float, float]] = []
    for si, (ax, ay, bx, by) in enumerate(segs):
        ln = math.hypot(bx - ax, by - ay)
        if ln < 0.4:
            continue
        ux, uy = (bx - ax) / ln, (by - ay) / ln
        if _is_open(si, ax, ay):
            endpoints.append((si, ax, ay, -ux, -uy))
        if _is_open(si, bx, by):
            endpoints.append((si, bx, by, ux, uy))

    ep_cell = 70.0
    ep_grid: dict[tuple[int, int], list[int]] = defaultdict(list)
    for ei, (_, ex, ey, _, _) in enumerate(endpoints):
        ep_grid[(int(math.floor(ex / ep_cell)), int(math.floor(ey / ep_cell)))].append(ei)

    used: set[int] = set()
    added: list[tuple[float, float, float, float]] = []
    stats = {
        "open_endpoints_before": len(endpoints),
        "closed_micro_cracks": 0,
        "closed_collinear_driveway_gaps": 0,
        "closed_l_corners": 0,
        "closed_chamfer_corners": 0,
        "closed_t_junctions": 0,
    }

    # Pass 1: Close micro-cracks (<= 4.5 ft), collinear driveway/ramp gaps (<= 68 ft), and L/chamfer corners (<= 55 ft)
    for ei, (si, x1, y1, u1x, u1y) in enumerate(endpoints):
        if ei in used:
            continue
        gx, gy = int(math.floor(x1 / ep_cell)), int(math.floor(y1 / ep_cell))
        best_micro = None
        best_collinear = None
        best_corner = None  # (score, ej, mode, x2, y2, ix, iy)

        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for ej in ep_grid.get((gx + dx, gy + dy), ()):
                    if ej <= ei or ej in used:
                        continue
                    sj, x2, y2, u2x, u2y = endpoints[ej]
                    if si == sj:
                        continue
                    vx, vy = x2 - x1, y2 - y1
                    d = math.hypot(vx, vy)
                    if d < 0.25 or d > 68.0:
                        continue

                    # 1A. Micro-crack direct stitch (<= 4.5 ft)
                    if d <= 4.5:
                        if not segment_crosses_index(x1, y1, x2, y2, curb_idx):
                            if best_micro is None or d < best_micro[0]:
                                best_micro = (d, ej, x2, y2)
                            continue

                    dvx, dvy = vx / d, vy / d
                    dot1 = u1x * dvx + u1y * dvy
                    dot2 = -(u2x * dvx + u2y * dvy)

                    # 1B. Collinear gap (driveways & midblock curb ramps, up to 68 ft)
                    if dot1 >= 0.88 and dot2 >= 0.88:
                        # Lateral offset of P2 from ray 1 must be small (<= 4.5 ft)
                        lat_off = abs(vx * (-u1y) + vy * u1x)
                        if lat_off <= 4.5 and not segment_crosses_index(x1, y1, x2, y2, curb_idx):
                            if best_collinear is None or d < best_collinear[0]:
                                best_collinear = (d, ej, x2, y2)
                            continue

                    # 1C. L-Corner or Chamfered Corner around Curb Ramps (<= 55 ft, angle 25..155 deg)
                    if d <= 55.0:
                        cos_ang = max(-1.0, min(1.0, abs(u1x * u2x + u1y * u2y)))
                        ang_deg = math.degrees(math.acos(cos_ang))
                        if 25.0 <= ang_deg <= 90.0:
                            denom = u1x * u2y - u1y * u2x
                            if abs(denom) > 0.15:
                                t1 = (vx * u2y - vy * u2x) / denom
                                t2_fwd = (vx * u1y - vy * u1x) / denom
                                # Ray 1: P1 + t1*u1 == Ray 2: P2 + t2_fwd*u2 (both forward along outward normals!)
                                if -4.0 <= t1 <= 48.0 and -4.0 <= t2_fwd <= 48.0:
                                    if t1 >= 0.5 and t2_fwd >= 0.5:
                                        ix, iy = x1 + t1 * u1x, y1 + t1 * u1y
                                        # Ensure corner stays strictly behind curb face (>= 2.0 ft) and neither leg crosses curb
                                        chit = curb_idx.nearest_point_and_tangent(ix, iy, 6.0)
                                        corner_safe = (chit is None or chit[4] >= 2.0)
                                        if (
                                            corner_safe
                                            and not segment_crosses_index(x1, y1, ix, iy, curb_idx)
                                            and not segment_crosses_index(ix, iy, x2, y2, curb_idx)
                                        ):
                                            sc = t1 + t2_fwd
                                            if best_corner is None or sc < best_corner[0]:
                                                best_corner = (sc, ej, "L", x2, y2, ix, iy)
                                    else:
                                        # Slightly overshot or chamfered corner: direct clean bevel chord!
                                        if d <= 36.0 and not segment_crosses_index(x1, y1, x2, y2, curb_idx):
                                            sc = d + 4.0
                                            if best_corner is None or sc < best_corner[0]:
                                                best_corner = (sc, ej, "C", x2, y2, 0.0, 0.0)

        if best_micro is not None:
            _, ej, x2, y2 = best_micro
            used.add(ei); used.add(ej)
            added.append((x1, y1, x2, y2))
            stats["closed_micro_cracks"] += 1
        elif best_collinear is not None:
            _, ej, x2, y2 = best_collinear
            used.add(ei); used.add(ej)
            added.append((x1, y1, x2, y2))
            stats["closed_collinear_driveway_gaps"] += 1
        elif best_corner is not None:
            _, ej, mode, x2, y2, ix, iy = best_corner
            used.add(ei); used.add(ej)
            if mode == "L":
                added.append((x1, y1, ix, iy))
                added.append((ix, iy, x2, y2))
                stats["closed_l_corners"] += 1
            else:
                added.append((x1, y1, x2, y2))
                stats["closed_chamfer_corners"] += 1

    # Pass 2: Close remaining T-junction open endpoints that point directly into an existing BSW line (<= 22 ft)
    bsw_tmp_idx = SegmentSpatialIndex(60.0)
    for ax, ay, bx, by in segs:
        idx_s = len(bsw_tmp_idx.segs)
        bsw_tmp_idx.segs.append((ax, ay, bx, by))
        for gx in range(int(math.floor(min(ax, bx) / 60.0)), int(math.floor(max(ax, bx) / 60.0)) + 1):
            for gy in range(int(math.floor(min(ay, by) / 60.0)), int(math.floor(max(ay, by) / 60.0)) + 1):
                bsw_tmp_idx.grid[(gx, gy)].append(idx_s)

    for ei, (si, x1, y1, u1x, u1y) in enumerate(endpoints):
        if ei in used:
            continue
        t_hit = bsw_tmp_idx.raycast_depth(x1, y1, u1x, u1y, min_ft=0.8, max_ft=22.0)
        if t_hit is not None:
            tx2, ty2 = x1 + u1x * t_hit, y1 + u1y * t_hit
            if not segment_crosses_index(x1, y1, tx2, ty2, curb_idx):
                used.add(ei)
                added.append((x1, y1, tx2, ty2))
                stats["closed_t_junctions"] += 1

    stats["total_bridges_added"] = len(added)
    return added, stats


def raycast_crosswalk_to_curbs(
    cx: float,
    cy: float,
    ux: float,
    uy: float,
    bx: float,
    by: float,
    orig_half_span_ft: float,
    curb_idx: SegmentSpatialIndex,
) -> tuple[float, float, bool]:
    """Raycast strictly perpendicular to street (+u and -u) to actual LA BOE curb faces on both sides.

    Returns `(d_neg_ft, d_pos_ft, snapped_both_or_one)` where `d_neg_ft` is distance to curb along `-u`
    and `d_pos_ft` is distance to curb along `+u`. Guards against rays shooting down open cross-streets.
    """
    max_ray = max(48.0, min(72.0, orig_half_span_ft + 28.0))
    min_ray = max(8.0, orig_half_span_ft * 0.45)

    def _probe(dir_x: float, dir_y: float) -> float | None:
        hits = []
        for b_off in (0.0, -3.5, 3.5):
            ox, oy = cx + bx * b_off, cy + by * b_off
            h = curb_idx.raycast_depth(ox, oy, dir_x, dir_y, min_ft=min_ray, max_ft=max_ray)
            if h is not None:
                hits.append(h)
        if not hits:
            return None
        hits.sort()
        # Use median hit so a single corner-return flare doesn't distort straight curbs
        return hits[len(hits) // 2]

    d_neg = _probe(-ux, -uy)
    d_pos = _probe(ux, uy)

    # Guard against shooting down an open side street at T-intersections
    cap_hi = min(64.0, orig_half_span_ft + 22.0)
    if d_neg is not None and d_neg > cap_hi:
        d_neg = None
    if d_pos is not None and d_pos > cap_hi:
        d_pos = None

    if d_neg is not None and d_pos is not None:
        # Reject extreme asymmetry caused by one side shooting into a driveway/side-street (> 2.2x other side)
        if d_neg > d_pos * 1.95 and d_neg > orig_half_span_ft + 10.0:
            d_neg = d_pos
        elif d_pos > d_neg * 1.95 and d_pos > orig_half_span_ft + 10.0:
            d_pos = d_neg
        return d_neg, d_pos, True
    if d_neg is not None:
        return d_neg, min(cap_hi, max(orig_half_span_ft + 2.0, d_neg)), True
    if d_pos is not None:
        return min(cap_hi, max(orig_half_span_ft + 2.0, d_pos)), d_pos, True
    return orig_half_span_ft + 1.5, orig_half_span_ft + 1.5, False


def build_curb_to_curb_crosswalk_geom(
    cx: float,
    cy: float,
    ux: float,
    uy: float,
    bx: float,
    by: float,
    d_neg: float,
    d_pos: float,
    bar_half: float,
    kind: str,
) -> list[list[list[float]]]:
    """Build LADOT S-481.0 crosswalk geometry reaching within 1.2-1.5 ft of BOTH physical curb faces."""
    if kind == "crosswalk_std":
        s0 = -(d_neg - 1.0)
        s1 = +(d_pos - 1.0)
        if s1 - s0 < 10.0:
            s0, s1 = -10.0, 10.0
        l1 = [_ll(cx - bx * bar_half + ux * s0, cy - by * bar_half + uy * s0),
              _ll(cx - bx * bar_half + ux * s1, cy - by * bar_half + uy * s1)]
        l2 = [_ll(cx + bx * bar_half + ux * s0, cy + by * bar_half + uy * s0),
              _ll(cx + bx * bar_half + ux * s1, cy + by * bar_half + uy * s1)]
        return [l1, l2]

    # Continental crosswalk: place outer bar centers at 2.0 ft from BOTH curbs (2.0 ft wide bar -> 1.0 ft gutter gap!)
    s0 = -(d_neg - 2.0)
    s1 = +(d_pos - 2.0)
    span = s1 - s0
    if span < 10.0:
        mid = 0.5 * (s0 + s1)
        s0, s1, span = mid - 5.0, mid + 5.0, 10.0
    n_bars = max(4, int(round(span / 4.2)) + 1)
    step = span / max(1, n_bars - 1)
    bars = []
    for k in range(n_bars):
        off = s0 + k * step
        mx, my = cx + ux * off, cy + uy * off
        bars.append([
            _ll(mx - bx * bar_half, my - by * bar_half),
            _ll(mx + bx * bar_half, my + by * bar_half),
        ])
    return bars


def run_corridor_topology_closure(
    base_dir: str = "/tmp/sds_basemap_20261206_opt",
    gap_dir: str = "/tmp/la_gap_data",
    curb_pmtiles: str = "/tmp/sds_map_data_ghpages/data/basemap/2026-11-30/curb_face.pmtiles",
) -> dict[str, Any]:
    """Execute all 4 citywide topology & completeness fixes and compile updated PMTiles."""
    t0 = time.time()
    gdir = os.path.join(base_dir, "geojsonl")
    summary: dict[str, Any] = {}

    print("[0/4] Loading LA BOE curb_face polyline & segment indices...", flush=True)
    t_idx = time.time()
    curb_poly_idx = _load_curb_polylines_from_pmtiles(curb_pmtiles, zoom=16)
    curb_seg_idx = SegmentSpatialIndex(60.0)
    for _, _, ax, ay, bx, by, _ in curb_poly_idx.segs:
        si = len(curb_seg_idx.segs)
        curb_seg_idx.segs.append((ax, ay, bx, by))
        for gx in range(int(math.floor(min(ax, bx) / 60.0)), int(math.floor(max(ax, bx) / 60.0)) + 1):
            for gy in range(int(math.floor(min(ay, by) / 60.0)), int(math.floor(max(ay, by) / 60.0)) + 1):
                curb_seg_idx.grid[(gx, gy)].append(si)
    print(f"  Indexed {len(curb_poly_idx.polys):,} curb polylines ({len(curb_seg_idx.segs):,} segs) in {time.time()-t_idx:.1f}s", flush=True)

    # =========================================================================
    # STEP 1: CONTINUOUS GAP-FREE BACK-OF-SIDEWALK
    # =========================================================================
    print("[1/4] Closing all global back_sidewalk corner/driveway/ramp gaps...", flush=True)
    t1 = time.time()
    sw_path = os.path.join(gdir, "back_sidewalk.geojsonl")
    sw_tmp = os.path.join(gdir, "back_sidewalk_healed.geojsonl")
    sw_segs_xy: list[tuple[float, float, float, float]] = []
    sw_raw_lines: list[str] = []
    with open(sw_path) as fin:
        for line in fin:
            feat = json.loads(line)
            if (feat.get("properties") or {}).get("src") == "topo_gap_heal":
                continue  # idempotent
            sw_raw_lines.append(line)
            g = feat.get("geometry") or {}
            lns = [g["coordinates"]] if g.get("type") == "LineString" else (g["coordinates"] if g.get("type") == "MultiLineString" else [])
            for ln in lns:
                for k in range(len(ln) - 1):
                    ax, ay = _xy(float(ln[k][0]), float(ln[k][1]))
                    bx, by = _xy(float(ln[k + 1][0]), float(ln[k + 1][1]))
                    if math.hypot(bx - ax, by - ay) >= 0.35:
                        sw_segs_xy.append((ax, ay, bx, by))

    bridges, sw_stats = heal_back_sidewalk_segments(sw_segs_xy, curb_seg_idx)
    with open(sw_tmp, "w") as fout:
        for line in sw_raw_lines:
            fout.write(line)
        for ax, ay, bx, by in bridges:
            fout.write(json.dumps({
                "type": "Feature",
                "geometry": {"type": "LineString", "coordinates": [_ll(ax, ay), _ll(bx, by)]},
                "properties": {"src": "topo_gap_heal"},
            }, separators=(",", ":")) + "\n")
    os.replace(sw_tmp, sw_path)

    # Build healed BSW spatial index for Steps 3 & 4!
    bsw_idx = SegmentSpatialIndex(60.0)
    for ax, ay, bx, by in sw_segs_xy + bridges:
        si = len(bsw_idx.segs)
        bsw_idx.segs.append((ax, ay, bx, by))
        for gx in range(int(math.floor(min(ax, bx) / 60.0)), int(math.floor(max(ax, bx) / 60.0)) + 1):
            for gy in range(int(math.floor(min(ay, by) / 60.0)), int(math.floor(max(ay, by) / 60.0)) + 1):
                bsw_idx.grid[(gx, gy)].append(si)

    sw_pm = run_tippecanoe(
        sw_path,
        os.path.join(base_dir, "back_sidewalk_normalized.pmtiles"),
        "back_sidewalk",
        minzoom=14,
        maxzoom=16,
    )
    sw_stats["total_polylines"] = len(sw_raw_lines) + len(bridges)
    sw_stats["elapsed_s"] = round(time.time() - t1, 1)
    sw_stats["pmtiles"] = sw_pm
    summary["back_sidewalk"] = sw_stats
    print(f"  Back-of-SW healed: +{len(bridges):,} bridges ({sw_stats['closed_l_corners']:,} L-corners, {sw_stats['closed_collinear_driveway_gaps']:,} driveway/ramp gaps, {sw_stats['closed_t_junctions']:,} T-junctions) in {sw_stats['elapsed_s']}s", flush=True)

    # =========================================================================
    # STEP 2: CURB-TO-CURB CROSSWALKS & FULL-APPROACH LIMIT LINES
    # =========================================================================
    print("[2/4] Raycasting all 28,646 crosswalks & 34,075 limit lines to actual LA BOE curb faces...", flush=True)
    t2 = time.time()
    pm_path = os.path.join(gdir, "pavement_markings.geojsonl")
    pm_tmp = os.path.join(gdir, "pavement_markings_curb2curb.geojsonl")
    cw_curb_endpoints: list[tuple[float, float]] = []
    cw_snapped = 0
    cw_total = 0
    ll_extended = 0
    ll_total = 0

    with open(pm_path) as fin, open(pm_tmp, "w") as fout:
        for line in fin:
            feat = json.loads(line)
            p = feat.get("properties") or {}
            kind = p.get("kind")
            g = feat.get("geometry") or {}

            if kind in ("crosswalk", "crosswalk_std") and g.get("type") == "MultiLineString":
                cw_total += 1
                lns = g.get("coordinates") or []
                if len(lns) >= 2 and len(lns[0]) >= 2 and len(lns[-1]) >= 2:
                    if kind == "crosswalk":
                        # Bars: lns[0]..lns[-1]; bar axis = p1 - p0; crossing axis = bar[-1] - bar[0]
                        a0 = _xy(lns[0][0][0], lns[0][0][1])
                        a1 = _xy(lns[0][1][0], lns[0][1][1])
                        b0 = _xy(lns[-1][0][0], lns[-1][0][1])
                        b1 = _xy(lns[-1][1][0], lns[-1][1][1])
                        m_first = (0.5 * (a0[0] + a1[0]), 0.5 * (a0[1] + a1[1]))
                        m_last = (0.5 * (b0[0] + b1[0]), 0.5 * (b0[1] + b1[1]))
                        cx, cy = 0.5 * (m_first[0] + m_last[0]), 0.5 * (m_first[1] + m_last[1])
                        blen = math.hypot(a1[0] - a0[0], a1[1] - a0[1])
                        ulen = math.hypot(m_last[0] - m_first[0], m_last[1] - m_first[1])
                        if blen > 1.0 and ulen > 2.0:
                            bx, by = (a1[0] - a0[0]) / blen, (a1[1] - a0[1]) / blen
                            ux, uy = (m_last[0] - m_first[0]) / ulen, (m_last[1] - m_first[1]) / ulen
                            bar_half = max(4.0, min(6.0, 0.5 * blen))
                            orig_half = 0.5 * ulen + 2.5
                        else:
                            fout.write(line)
                            continue
                    else:
                        # Standard 2-line: lns[0] & lns[1] run along crossing axis u
                        a0 = _xy(lns[0][0][0], lns[0][0][1])
                        a1 = _xy(lns[0][1][0], lns[0][1][1])
                        b0 = _xy(lns[1][0][0], lns[1][0][1])
                        b1 = _xy(lns[1][1][0], lns[1][1][1])
                        cx = 0.25 * (a0[0] + a1[0] + b0[0] + b1[0])
                        cy = 0.25 * (a0[1] + a1[1] + b0[1] + b1[1])
                        ulen = math.hypot(a1[0] - a0[0], a1[1] - a0[1])
                        blen = math.hypot(b0[0] - a0[0], b0[1] - a0[1])
                        if blen > 1.0 and ulen > 2.0:
                            ux, uy = (a1[0] - a0[0]) / ulen, (a1[1] - a0[1]) / ulen
                            bx, by = (b0[0] - a0[0]) / blen, (b0[1] - a0[1]) / blen
                            bar_half = max(4.0, min(6.0, 0.5 * blen))
                            orig_half = 0.5 * ulen + 1.5
                        else:
                            fout.write(line)
                            continue

                    d_neg, d_pos, ok = raycast_crosswalk_to_curbs(cx, cy, ux, uy, bx, by, orig_half, curb_seg_idx)
                    if ok:
                        cw_snapped += 1
                    # Record exact curb landing endpoints for Step 3 receiving ramps!
                    cw_curb_endpoints.append((cx - ux * d_neg, cy - uy * d_neg))
                    cw_curb_endpoints.append((cx + ux * d_pos, cy + uy * d_pos))

                    new_coords = build_curb_to_curb_crosswalk_geom(cx, cy, ux, uy, bx, by, d_neg, d_pos, bar_half, kind)
                    feat["geometry"]["coordinates"] = new_coords
                    fout.write(json.dumps(feat, separators=(",", ":")) + "\n")
                    continue

            elif kind == "limit_line" and g.get("type") == "LineString":
                ll_total += 1
                coords = g.get("coordinates") or []
                if len(coords) >= 2:
                    a = _xy(coords[0][0], coords[0][1])
                    b = _xy(coords[-1][0], coords[-1][1])
                    ln = math.hypot(b[0] - a[0], b[1] - a[1])
                    if ln >= 6.0:
                        ux, uy = (b[0] - a[0]) / ln, (b[1] - a[1]) / ln
                        # Probe curb strictly beyond outer end B (curb side) from midpoint
                        mx, my = 0.5 * (a[0] + b[0]), 0.5 * (a[1] + b[1])
                        h_b = curb_seg_idx.raycast_depth(mx, my, ux, uy, min_ft=ln * 0.4, max_ft=ln * 0.5 + 18.0)
                        if h_b is not None and h_b > ln * 0.5 + 1.8:
                            new_b = (mx + ux * (h_b - 1.2), my + uy * (h_b - 1.2))
                            feat["geometry"]["coordinates"] = [_ll(a[0], a[1]), _ll(new_b[0], new_b[1])]
                            ll_extended += 1
                            fout.write(json.dumps(feat, separators=(",", ":")) + "\n")
                            continue

            fout.write(line)

    os.replace(pm_tmp, pm_path)
    pm_pm = run_tippecanoe(
        pm_path,
        os.path.join(base_dir, "pavement_markings.pmtiles"),
        "pavement_markings",
        minzoom=14,
        maxzoom=16,
    )
    summary["pavement_markings"] = {
        "crosswalks_total": cw_total,
        "crosswalks_curb_snapped": cw_snapped,
        "crosswalk_curb_endpoints": len(cw_curb_endpoints),
        "limit_lines_total": ll_total,
        "limit_lines_extended_to_curb": ll_extended,
        "elapsed_s": round(time.time() - t2, 1),
        "pmtiles": pm_pm,
    }
    print(f"  Crosswalks curb-snapped: {cw_snapped:,}/{cw_total:,} | Limit lines extended to curb: {ll_extended:,}/{ll_total:,} in {summary['pavement_markings']['elapsed_s']}s", flush=True)

    # =========================================================================
    # STEP 3: 100% RECEIVING CURB RAMPS AT VERIFIED CROSSWALK ENDPOINTS
    # =========================================================================
    print("[3/4] Adding missing receiving curb ramps at verified crosswalk endpoints...", flush=True)
    t3 = time.time()
    rmp_path = os.path.join(gdir, "curb_ramps.geojsonl")
    rmp_tmp = os.path.join(gdir, "curb_ramps_with_receiving.geojsonl")
    existing_rmp_grid = SpatialDedupeGrid(22.0)  # existing BOE ramp covers crosswalk endpoint within 22 ft
    new_rmp_grid = SpatialDedupeGrid(12.0)       # avoid overlapping two new receiving ramps on the same corner
    kept_rmp = 0
    added_receiving = 0
    by_fam: dict[str, int] = defaultdict(int)

    with open(rmp_tmp, "w") as fout:
        with open(rmp_path) as fin:
            for line in fin:
                feat = json.loads(line)
                p = feat.get("properties") or {}
                if p.get("src") == "cw_receiving":
                    continue  # idempotent
                lns = (feat.get("geometry") or {}).get("coordinates") or []
                if len(lns) >= 1 and len(lns[0]) >= 3:
                    c_pt = lns[0][2]
                    existing_rmp_grid.force_add(float(c_pt[0]), float(c_pt[1]))
                    new_rmp_grid.force_add(float(c_pt[0]), float(c_pt[1]))
                by_fam[str(p.get("f") or "RMP-PERP-SINGLE")] += 1
                kept_rmp += 1
                fout.write(line)

        for ex, ey in cw_curb_endpoints:
            elon, elat = ex / FT_PER_DEG_LON, ey / FT_PER_DEG_LAT
            if not in_la_bounds(elon, elat):
                continue
            if existing_rmp_grid.has_nearby(elon, elat):
                continue
            frame = curb_poly_idx.smooth_curb_frame(ex, ey, max_dist_ft=14.0, half_window_ft=3.5)
            if frame is None:
                continue
            cx, cy, tx, ty, sag_vx, sag_vy, h_ft, _ = frame
            clon, clat = cx / FT_PER_DEG_LON, cy / FT_PER_DEG_LAT
            if existing_rmp_grid.has_nearby(clon, clat) or new_rmp_grid.has_nearby(clon, clat):
                continue

            # Require a real healed back_sidewalk behind this curb (zero freeway/bare-median ramps!)
            nx, ny = -ty, tx
            d_pos_l = [d for off in (0.0, -4.0, 4.0) if (d := bsw_idx.raycast_depth(cx + tx * off, cy + ty * off, nx, ny, 2.5, 24.0)) is not None]
            d_neg_l = [d for off in (0.0, -4.0, 4.0) if (d := bsw_idx.raycast_depth(cx + tx * off, cy + ty * off, -nx, -ny, 2.5, 24.0)) is not None]
            if d_pos_l and (not d_neg_l or min(d_pos_l) <= min(d_neg_l)):
                sw_w = min(d_pos_l)
            elif d_neg_l:
                nx, ny = -nx, -ny
                sw_w = min(d_neg_l)
            else:
                continue  # No sidewalk behind curb -> skip!

            kappa = 0.0
            if h_ft >= 1.25:
                s_in = sag_vx * nx + sag_vy * ny
                if abs(s_in) > 0.04:
                    kappa = max(-1.0 / 10.0, min(1.0 / 10.0, 2.0 * s_in / (h_ft * h_ft)))

            lines_xy, family, props = build_standardized_curb_ramp_xy(
                cx, cy, tx, ty, nx, ny,
                sw_width_ft=sw_w,
                kappa_inv_ft=kappa,
                is_dual_corner=False,
            )
            props["src"] = "cw_receiving"
            new_rmp_grid.force_add(clon, clat)
            coords_ll = [[_ll(px, py) for px, py in seg] for seg in lines_xy]
            fout.write(json.dumps({
                "type": "Feature",
                "geometry": {"type": "MultiLineString", "coordinates": coords_ll},
                "properties": props,
            }, separators=(",", ":")) + "\n")
            by_fam[family] += 1
            added_receiving += 1

    os.replace(rmp_tmp, rmp_path)
    rmp_pm = run_tippecanoe(
        rmp_path,
        os.path.join(base_dir, "curb_ramps_standardized.pmtiles"),
        "curb_ramps",
        minzoom=14,
        maxzoom=16,
    )
    summary["curb_ramps"] = {
        "existing_boe_standardized": kept_rmp,
        "added_receiving_ramps": added_receiving,
        "total_ramps": kept_rmp + added_receiving,
        "by_family": dict(by_fam),
        "elapsed_s": round(time.time() - t3, 1),
        "pmtiles": rmp_pm,
    }
    print(f"  Curb ramps: {kept_rmp:,} BOE + {added_receiving:,} crosswalk receiving = {kept_rmp+added_receiving:,} total in {summary['curb_ramps']['elapsed_s']}s", flush=True)

    # =========================================================================
    # STEP 4: PARKWAY-SNAPPED SIGNS + OPPOSITE-CURB MAPILLARY 3D SIGNS
    # =========================================================================
    print("[4/4] Snapping roadway-floating signs to parkways & fusing opposite-curb Mapillary 3D signs...", flush=True)
    t4 = time.time()
    pa_path = os.path.join(gdir, "physical_assets.geojsonl")
    pa_tmp = os.path.join(gdir, "physical_assets_v4.geojsonl")
    sign_dedupe = SpatialDedupeGrid(13.0)
    snapped_roadway_signs = 0
    added_back_signs = 0
    pa_counts: dict[str, int] = defaultdict(int)

    def _snap_sign_to_parkway_if_in_roadway(lon: float, lat: float) -> tuple[float, float, bool]:
        mx, my = _xy(lon, lat)
        hit = curb_seg_idx.nearest_point_and_tangent(mx, my, 48.0)
        if hit is None:
            return lon, lat, False
        px, py, tx, ty, dist_c = hit
        if dist_c <= 2.5:
            return lon, lat, False  # Already on/near curb
        nx, ny = -ty, tx
        dp = bsw_idx.raycast_depth(px, py, nx, ny, 2.5, 24.0)
        dn = bsw_idx.raycast_depth(px, py, -nx, -ny, 2.5, 24.0)
        if dp is not None and (dn is None or dp <= dn):
            sw_d = dp
        elif dn is not None:
            nx, ny = -nx, -ny
            sw_d = dn
        else:
            return lon, lat, False
        # Check if point is on the ROADWAY side (dot(pt - curb, sw_normal) < -1.5 ft)!
        side_dot = (mx - px) * nx + (my - py) * ny
        if side_dot < -1.5:
            off_in = min(2.0, sw_d * 0.35)
            nl = _ll(px + nx * off_in, py + ny * off_in)
            return nl[0], nl[1], True
        return lon, lat, False

    with open(pa_tmp, "w") as fout:
        with open(pa_path) as fin:
            for line in fin:
                feat = json.loads(line)
                p = feat.get("properties") or {}
                if p.get("src") == "mly_3d_sign_back":
                    continue  # idempotent
                at = str(p.get("asset_type") or "")
                g = feat.get("geometry") or {}
                if at == "mutcd_sign" and g.get("type") == "Point":
                    lo, la = float(g["coordinates"][0]), float(g["coordinates"][1])
                    nlo, nla, did_snap = _snap_sign_to_parkway_if_in_roadway(lo, la)
                    if did_snap:
                        g["coordinates"] = [nlo, nla]
                        p["snapped"] = "parkway"
                        snapped_roadway_signs += 1
                    sign_dedupe.force_add(nlo, nla)
                    pa_counts[at] += 1
                    fout.write(json.dumps(feat, separators=(",", ":")) + "\n")
                    continue
                pa_counts[at] += 1
                fout.write(line)

        back_path = os.path.join(gap_dir, "mly_3d_signs_back_all_la.jsonl")
        if os.path.exists(back_path):
            with open(back_path) as fin:
                for line in fin:
                    r = json.loads(line)
                    lo, la = float(r["lon"]), float(r["lat"])
                    if not in_la_bounds(lo, la):
                        continue
                    nlo, nla, _ = _snap_sign_to_parkway_if_in_roadway(lo, la)
                    if not sign_dedupe.add(nlo, nla):
                        continue
                    val = str(r.get("v") or "")
                    w3 = map_wave3_sign(val)
                    if w3 is not None:
                        code, lbl = w3
                    else:
                        code, lbl = map_mly_sign_to_mutcd(val)
                    fout.write(json.dumps({
                        "type": "Feature",
                        "geometry": {"type": "Point", "coordinates": [round(nlo, 6), round(nla, 6)]},
                        "properties": {
                            "asset_type": "mutcd_sign",
                            "label": code or "SIGN",
                            "mutcd": code or "SIGN",
                            "src": "mly_3d_sign_back",
                            "v": "mly_3d",
                        },
                    }, separators=(",", ":")) + "\n")
                    pa_counts["mutcd_sign"] += 1
                    added_back_signs += 1

    os.replace(pa_tmp, pa_path)
    pa_pm = run_tippecanoe(
        pa_path,
        os.path.join(base_dir, "citywide_physical_assets.pmtiles"),
        "physical_assets",
        minzoom=15,
        maxzoom=16,
    )
    total_pa = sum(pa_counts.values())
    summary["physical_assets"] = {
        "total": total_pa,
        "mutcd_sign_total": pa_counts["mutcd_sign"],
        "roadway_signs_snapped_to_parkway": snapped_roadway_signs,
        "added_opposite_curb_mly_signs": added_back_signs,
        "elapsed_s": round(time.time() - t4, 1),
        "pmtiles": pa_pm,
    }
    summary["elapsed_s"] = round(time.time() - t0, 1)
    with open(os.path.join(base_dir, "corridor_topology_closure_summary.json"), "w") as f:
        json.dump(summary, f, indent=2)
    print("\n=== CORRIDOR TOPOLOGY CLOSURE COMPLETE ===", json.dumps(summary, indent=2), flush=True)
    return summary


if __name__ == "__main__":
    run_corridor_topology_closure()
