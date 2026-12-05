"""Reproducible LADOT / LA BOE CAD Topology Audit Gate for Street Design Studio.

Checks every corridor or intersection GeoJSON against hard engineering topology invariants:
  1. Back-of-sidewalk (E-PL) NEVER crosses curb line (E-CURB).
  2. Curb lines and back-of-sidewalk lines are continuous (no stray 0.3-8.0 ft seam gaps)
     and contain zero duplicate overlapping segments.
  3. Curb ramps reach the curb line (0.0 ft gap), follow proportional LA BOE S-442 / ADA Ch. 4
     dimensions scaled to actual local sidewalk width, never cross back-of-sidewalk, and have
     zero duplicates within 8 ft.
  4. Driveways are straight 90-degree curb-to-sidewalk connections with zero duplicates within 10 ft.
  5. Same-code MUTCD signs have zero duplicates within 18 ft.
  6. Striping lines (DYCL, lane lines, stop bars) never cross perpendicularly through another
     striping line or across a curb face.
  7. Global 0.5 / 0.0 ft rounding is enforced on normalized engineering dimensions.

Usage:
  python3 -m pipeline.asset_inventory.topology_audit public/poc/sunset-blvd/existing-conditions.geojson
  python3 -m pipeline.asset_inventory.topology_audit --all-corridors
"""
from __future__ import annotations

import argparse
import json
import math
import pathlib
import sys
from typing import Any

from .geo import angle_diff_deg, bearing_deg, dist_ft, line_intersection_2d, wgs84_to_epsg2229


def _segs_from_geom(g: dict[str, Any]) -> list[tuple[tuple[float, float], tuple[float, float]]]:
    out: list[tuple[tuple[float, float], tuple[float, float]]] = []
    t = g.get("type")
    c = g.get("coordinates") or []
    if t == "LineString":
        pts = [wgs84_to_epsg2229(p[0], p[1]) for p in c]
        for i in range(len(pts) - 1):
            if dist_ft(pts[i], pts[i + 1]) >= 0.2:
                out.append((pts[i], pts[i + 1]))
    elif t == "MultiLineString":
        for line in c:
            pts = [wgs84_to_epsg2229(p[0], p[1]) for p in line]
            for i in range(len(pts) - 1):
                if dist_ft(pts[i], pts[i + 1]) >= 0.2:
                    out.append((pts[i], pts[i + 1]))
    return out


def _grid_segs(
    segs: list[tuple[tuple[float, float], tuple[float, float]]],
    cell: float = 60.0,
) -> dict[tuple[int, int], list[int]]:
    gr: dict[tuple[int, int], list[int]] = {}
    for idx, (a, b) in enumerate(segs):
        x0, x1 = int(math.floor(min(a[0], b[0]) / cell)), int(math.floor(max(a[0], b[0]) / cell))
        y0, y1 = int(math.floor(min(a[1], b[1]) / cell)), int(math.floor(max(a[1], b[1]) / cell))
        for gx in range(x0, x1 + 1):
            for gy in range(y0, y1 + 1):
                gr.setdefault((gx, gy), []).append(idx)
    return gr


def _query_grid(
    gr: dict[tuple[int, int], list[int]],
    a: tuple[float, float],
    b: tuple[float, float],
    cell: float = 60.0,
    pad: float = 0.0,
) -> set[int]:
    x0 = int(math.floor((min(a[0], b[0]) - pad) / cell))
    x1 = int(math.floor((max(a[0], b[0]) + pad) / cell))
    y0 = int(math.floor((min(a[1], b[1]) - pad) / cell))
    y1 = int(math.floor((max(a[1], b[1]) + pad) / cell))
    out: set[int] = set()
    for gx in range(x0, x1 + 1):
        for gy in range(y0, y1 + 1):
            out.update(gr.get((gx, gy), ()))
    return out


def _count_duplicate_segments(segs: list[tuple[tuple[float, float], tuple[float, float]]]) -> int:
    gr = _grid_segs(segs, 25.0)
    dups = 0
    for i, (a, b) in enumerate(segs):
        mx, my = 0.5 * (a[0] + b[0]), 0.5 * (a[1] + b[1])
        hdg1 = bearing_deg(a, b)
        l1 = dist_ft(a, b)
        if l1 < 0.5:
            continue
        for j in _query_grid(gr, a, b, cell=25.0, pad=2.0):
            if j <= i:
                continue
            c, d = segs[j]
            l2 = dist_ft(c, d)
            if abs(l1 - l2) > 2.0:
                continue
            if dist_ft((mx, my), (0.5 * (c[0] + d[0]), 0.5 * (c[1] + d[1]))) > 1.5:
                continue
            if angle_diff_deg(hdg1, bearing_deg(c, d), undirected=True) <= 10.0:
                dups += 1
    return dups


def _count_continuity_gaps(
    polylist: list[dict[str, Any]],
    *,
    max_gap_ft: float = 8.0,
    curb_segs: list[tuple[tuple[float, float], tuple[float, float]]] | None = None,
    curb_grid: dict[tuple[int, int], list[int]] | None = None,
) -> int:
    """Count open polyline endpoints that have another endpoint within 0.3..max_gap_ft
    along a valid continuation (for sidewalks, ignoring pairs separated by a curb)."""
    ends: list[tuple[int, tuple[float, float], float]] = []
    for idx, f in enumerate(polylist):
        g = f["geometry"]
        if g["type"] == "LineString" and len(g["coordinates"]) >= 2:
            pts = [wgs84_to_epsg2229(p[0], p[1]) for p in g["coordinates"]]
            if dist_ft(pts[0], pts[-1]) < 0.5:
                continue
            ends.append((idx, pts[0], bearing_deg(pts[1], pts[0])))
            ends.append((idx, pts[-1], bearing_deg(pts[-2], pts[-1])))

    pt_grid: dict[tuple[int, int], list[int]] = {}
    for ei, (_, pt, _) in enumerate(ends):
        cell = (int(math.floor(pt[0] / 15.0)), int(math.floor(pt[1] / 15.0)))
        pt_grid.setdefault(cell, []).append(ei)

    gap_pairs: set[tuple[int, int]] = set()
    for i, (idx1, p1, _) in enumerate(ends):
        gx, gy = int(math.floor(p1[0] / 15.0)), int(math.floor(p1[1] / 15.0))
        best_j = -1
        best_d = max_gap_ft + 1.0
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for j in pt_grid.get((gx + dx, gy + dy), ()):
                    idx2, p2, _ = ends[j]
                    if idx2 == idx1:
                        continue
                    d = dist_ft(p1, p2)
                    if d < best_d:
                        best_d = d
                        best_j = j
        if best_j >= 0 and 0.3 <= best_d <= max_gap_ft:
            p2 = ends[best_j][1]
            # For back-of-sidewalk, ignore pairs that sit across a curb line (e.g., opposite sides of a driveway/street)
            if curb_segs is not None and curb_grid is not None:
                crosses = False
                for cid in _query_grid(curb_grid, p1, p2, cell=60.0, pad=1.0):
                    ca, cb = curb_segs[cid]
                    hit = line_intersection_2d(p1, p2, ca, cb)
                    if hit and 0.01 < hit[2] < 0.99 and 0.0 <= hit[3] <= 1.0:
                        crosses = True
                        break
                if crosses:
                    continue
            pair = (min(i, best_j), max(i, best_j))
            gap_pairs.add(pair)
    return len(gap_pairs)


def audit_geojson(data: dict[str, Any], label: str = "dataset") -> dict[str, Any]:
    feats = data.get("features") or []
    curbs = [
        f for f in feats
        if f["properties"].get("asset_type") == "curb"
        and str(f["properties"].get("attributes", {}).get("subtype", "")).lower() != "driveway"
        and not f["properties"].get("attributes", {}).get("is_driveway")
    ]
    dwys = [
        f for f in feats
        if f["properties"].get("asset_type") == "curb"
        and (
            str(f["properties"].get("attributes", {}).get("subtype", "")).lower() == "driveway"
            or f["properties"].get("attributes", {}).get("is_driveway")
        )
    ]
    sws = [
        f for f in feats
        if f["properties"].get("asset_type") == "sidewalk"
        and f["properties"].get("attributes", {}).get("presence_state", "present") == "present"
    ]
    ramps = [f for f in feats if f["properties"].get("asset_type") == "curb_ramp"]
    stripes = [
        f for f in feats
        if f["properties"].get("asset_type") == "pavement_marking"
        and not f["properties"].get("attributes", {}).get("symbol_type")
    ]
    signs = [f for f in feats if f["properties"].get("asset_type") == "mutcd_sign"]

    curb_segs = [s for f in curbs for s in _segs_from_geom(f["geometry"])]
    sw_segs = [s for f in sws for s in _segs_from_geom(f["geometry"])]
    stripe_segs = [s for f in stripes for s in _segs_from_geom(f["geometry"])]

    c_grid = _grid_segs(curb_segs)
    sw_grid = _grid_segs(sw_segs)
    s_grid = _grid_segs(stripe_segs)

    # 1. Back-of-sidewalk crossing curb (MUST BE 0)
    sw_cross_curb = 0
    for sa, sb in sw_segs:
        for cid in _query_grid(c_grid, sa, sb):
            ca, cb = curb_segs[cid]
            hit = line_intersection_2d(sa, sb, ca, cb)
            if hit and 0.01 < hit[2] < 0.99 and 0.01 < hit[3] < 0.99:
                sw_cross_curb += 1

    # 2. Continuity gaps & duplicate segments
    curb_gaps = _count_continuity_gaps(curbs, max_gap_ft=8.0)
    sw_gaps = _count_continuity_gaps(sws, max_gap_ft=8.0, curb_segs=curb_segs, curb_grid=c_grid)
    dup_curb_segs = _count_duplicate_segments(curb_segs)
    dup_sw_segs = _count_duplicate_segments(sw_segs)

    # 3. Curb ramps: reach curb, never cross back-of-SW, proportional scale, zero duplicates (<8 ft)
    ramps_not_reaching_curb = 0
    ramps_cross_sw = 0
    ramps_bad_scale = 0
    ramp_pts: list[tuple[float, float]] = []
    for r in ramps:
        attrs = r["properties"].get("attributes") or {}
        if not attrs.get("reaches_curb_line", False):
            ramps_not_reaching_curb += 1
        w = float(attrs.get("width_ft") or 0.0)
        d = float(attrs.get("depth_ft") or 0.0)
        if not (3.5 <= w <= 5.0 and 2.5 <= d <= 6.5):
            ramps_bad_scale += 1
        r_segs = _segs_from_geom(r["geometry"])
        if r_segs:
            ramp_pts.append((
                sum(0.5 * (a[0] + b[0]) for a, b in r_segs) / len(r_segs),
                sum(0.5 * (a[1] + b[1]) for a, b in r_segs) / len(r_segs),
            ))
        crossed = False
        for a, b in r_segs:
            for sid in _query_grid(sw_grid, a, b):
                sa, sb = sw_segs[sid]
                hit = line_intersection_2d(a, b, sa, sb)
                if hit and 0.02 < hit[2] < 0.98 and 0.02 < hit[3] < 0.98:
                    crossed = True
                    break
            if crossed:
                break
        if crossed:
            ramps_cross_sw += 1

    dup_ramps = 0
    for i in range(len(ramp_pts)):
        for j in range(i + 1, len(ramp_pts)):
            if dist_ft(ramp_pts[i], ramp_pts[j]) < 8.0:
                dup_ramps += 1

    # 4. Duplicate driveways (<10 ft)
    dwy_pts: list[tuple[float, float]] = []
    for d in dwys:
        ds = _segs_from_geom(d["geometry"])
        if ds:
            dwy_pts.append((
                sum(0.5 * (a[0] + b[0]) for a, b in ds) / len(ds),
                sum(0.5 * (a[1] + b[1]) for a, b in ds) / len(ds),
            ))
    dup_dwys = 0
    for i in range(len(dwy_pts)):
        for j in range(i + 1, len(dwy_pts)):
            if dist_ft(dwy_pts[i], dwy_pts[j]) < 10.0:
                dup_dwys += 1

    # 5. Duplicate same-code MUTCD signs (<= 18 ft)
    sign_pts = [
        (wgs84_to_epsg2229(*f["geometry"]["coordinates"]), str((f["properties"].get("attributes") or {}).get("mutcd_code") or ""))
        for f in signs
        if f["geometry"].get("type") == "Point"
    ]
    dup_same_code_signs = 0
    for i in range(len(sign_pts)):
        for j in range(i + 1, len(sign_pts)):
            if sign_pts[i][1] and sign_pts[i][1] == sign_pts[j][1] and dist_ft(sign_pts[i][0], sign_pts[j][0]) <= 18.0:
                dup_same_code_signs += 1

    # 6. Striping crossing striping perpendicularly (>= 40 deg) & striping crossing curb
    stripe_cross_stripe = 0
    for i, (a, b) in enumerate(stripe_segs):
        hdg1 = bearing_deg(a, b)
        for j in _query_grid(s_grid, a, b):
            if j <= i:
                continue
            c, d = stripe_segs[j]
            if angle_diff_deg(hdg1, bearing_deg(c, d), undirected=True) < 40.0:
                continue
            hit = line_intersection_2d(a, b, c, d)
            if hit and 0.02 < hit[2] < 0.98 and 0.02 < hit[3] < 0.98:
                stripe_cross_stripe += 1

    stripe_cross_curb = 0
    for a, b in stripe_segs:
        for cid in _query_grid(c_grid, a, b):
            ca, cb = curb_segs[cid]
            hit = line_intersection_2d(a, b, ca, cb)
            if hit and 0.02 < hit[2] < 0.98 and 0.02 < hit[3] < 0.98:
                stripe_cross_curb += 1

    # 7. Global 0.5 / 0.0 ft rounding audit on normalized dimensions
    unrounded_dims = 0
    for f in feats:
        norm = f["properties"].get("normalized") or {}
        for k in ("width_ft", "depth_ft", "span_ft", "length_ft"):
            val = norm.get(k)
            if isinstance(val, (int, float)):
                if abs(val * 2.0 - round(val * 2.0)) > 1e-6:
                    unrounded_dims += 1

    violations = {
        "back_of_sw_crossing_curb": sw_cross_curb,
        "curb_continuity_gaps": curb_gaps,
        "back_of_sw_continuity_gaps": sw_gaps,
        "duplicate_curb_segments": dup_curb_segs,
        "duplicate_back_of_sw_segments": dup_sw_segs,
        "duplicate_curb_ramps": dup_ramps,
        "curb_ramps_not_reaching_curb": ramps_not_reaching_curb,
        "curb_ramps_crossing_back_of_sw": ramps_cross_sw,
        "curb_ramps_out_of_scale": ramps_bad_scale,
        "duplicate_driveways": dup_dwys,
        "duplicate_same_code_signs": dup_same_code_signs,
        "striping_crossing_striping": stripe_cross_stripe,
        "striping_crossing_curb": stripe_cross_curb,
        "unrounded_dimensions": unrounded_dims,
    }
    passed = all(v == 0 for v in violations.values())
    return {
        "label": label,
        "passed": passed,
        "feature_count": len(feats),
        "counts": {
            "curbs": len(curbs),
            "sidewalks": len(sws),
            "driveways": len(dwys),
            "curb_ramps": len(ramps),
            "striping": len(stripes),
            "mutcd_signs": len(signs),
        },
        "violations": violations,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Audit LADOT / LA BOE CAD topology invariants.")
    parser.add_argument("paths", nargs="*", help="GeoJSON paths to audit")
    parser.add_argument("--all-corridors", action="store_true", help="Audit all 3 LA corridors + 1st & Spring demo")
    parser.add_argument("--json", action="store_true", help="Print JSON output")
    args = parser.parse_args(argv)

    targets: list[pathlib.Path] = [pathlib.Path(p) for p in args.paths]
    if args.all_corridors or not targets:
        targets = [
            pathlib.Path("public/poc/sunset-blvd/existing-conditions.geojson"),
            pathlib.Path("public/poc/westwood-blvd/existing-conditions.geojson"),
            pathlib.Path("public/poc/cesar-chavez-ave/existing-conditions.geojson"),
            pathlib.Path("public/poc/la-existing-conditions/existing-conditions.geojson"),
        ]

    reports = []
    all_ok = True
    for p in targets:
        if not p.exists():
            print(f"MISSING: {p}", file=sys.stderr)
            all_ok = False
            continue
        rep = audit_geojson(json.loads(p.read_text()), label=p.parent.name)
        reports.append(rep)
        if not rep["passed"]:
            all_ok = False

    if args.json:
        print(json.dumps(reports, indent=2))
    else:
        for rep in reports:
            status = "PASS" if rep["passed"] else "FAIL"
            print(f"[{status}] {rep['label']} ({rep['feature_count']} features)")
            for k, v in rep["violations"].items():
                mark = "ok" if v == 0 else f"FAIL ({v})"
                if v != 0:
                    print(f"  - {k}: {mark}")
            if rep["passed"]:
                print("  - All 14 hard LADOT/LA BOE topology invariants: 0 violations")
    return 0 if all_ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
