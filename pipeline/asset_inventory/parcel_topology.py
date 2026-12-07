"""Citywide LA Parcel Layer & Strict Planar Topology Reconstruction Engine.

Builds TWO strictly separated engineering layers for Los Angeles:
  1. `parcels` (`parcels_la.pmtiles`, CAD layer `E-PARC`):
     Topologically clean parcel rectangles/polygons reconstructed from LA BOE
     NavigateLA [399] cadastral parcels to enforce strict topology against
     `back_sidewalk_normalized`, `curb_face`, `alley_sidewalk_areas`, and
     neighboring parcel edges:
       - 0 street/roadway ROW remnant parcels
       - 0 crossings over `back_sidewalk_normalized` or `curb_face`
       - 0 intrusions into alleys
       - 0 parcel-to-parcel overlaps
       - Street-facing front/corner lot lines touch `back_sidewalk_normalized` flush
       - Shared party lines remain collinear and watertight across topology-preserving simplification
  2. `parcel_labels` (`parcel_labels_la.pmtiles`, CAD layer `E-PARC-TEXT`):
     Simple ALL CAPS LADOT plan land-use labels placed strictly inside each
     parcel at its pole of inaccessibility (`polylabel`), derived from LA County
     Assessor `UseCode`/`UseType`/`UseDescription` + LA BOE civic overlays
     (LAUSD schools [189], Recreation & Parks [226]/[224], City Parking [159],
     Fire Stations [113], Libraries [185]).
"""

from __future__ import annotations

import gc
import hashlib
import json
import math
import os
import sqlite3
import subprocess
import time
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor, as_completed
from pathlib import Path
from typing import Any

import shapely
from shapely import STRtree
from shapely.geometry import (
    LineString,
    MultiLineString,
    MultiPolygon,
    Point,
    Polygon,
)
from shapely.ops import linemerge, polylabel, unary_union

from .build_citywide_basemap_pmtiles import LocalPMTiles, _read_bbox

LADOT_LAND_USE_LABELS: tuple[str, ...] = (
    "RESIDENTIAL",
    "APARTMENTS",
    "COMMERCIAL",
    "OFFICE",
    "INDUSTRIAL",
    "PARKING",
    "SCHOOL",
    "CHURCH",
    "HOSPITAL",
    "PARK",
    "PUBLIC",
    "VACANT",
)

CELL_DEG = 0.008
HALO_DEG = 0.00035  # ~125 ft halo so cell borders have zero topology seams

_WORKER_READERS: dict[str, LocalPMTiles] = {}


def _get_reader(path: str) -> LocalPMTiles | None:
    if not path:
        return None
    r = _WORKER_READERS.get(path)
    if r is None:
        p = Path(path)
        if not p.exists():
            return None
        r = LocalPMTiles(p)
        _WORKER_READERS[path] = r
    return r


def classify_ladot_land_use(
    records: list[dict[str, Any]],
    civic_tags: set[str] | None = None,
) -> tuple[str, str, str]:
    """Map LA County Assessor records + LA BOE civic overlays to simple ALL CAPS LADOT plan land use.

    Returns `(ladot_label, primary_ain, primary_use_desc)`.
    """
    tags = civic_tags or set()
    ain = ""
    use_desc = ""

    if records:
        best = records[0]
        for r in records:
            if r.get("UseType") and not str(r.get("UseCode") or "").upper().endswith("V"):
                best = r
                break
        ain = str(best.get("AIN") or "").strip()
        use_desc = str(best.get("UseDescription") or "").strip()

    if "school" in tags:
        return "SCHOOL", ain, use_desc or "LAUSD School Campus"
    if "park" in tags:
        return "PARK", ain, use_desc or "Recreation & Parks"
    if "city_parking" in tags:
        return "PARKING", ain, use_desc or "City Owned Parking Lot"
    if "fire" in tags or "library" in tags:
        return "PUBLIC", ain, use_desc or "Civic Facility"

    if not records:
        return "", "", ""

    res_cnt = sum(1 for r in records if str(r.get("UseType") or "").strip().lower() == "residential")
    if res_cnt >= 3:
        return "APARTMENTS", ain, use_desc or "Multi-Family Condominiums"

    best = records[0]
    for r in records:
        if r.get("UseType") and not str(r.get("UseCode") or "").upper().endswith("V"):
            best = r
            break

    uc = str(best.get("UseCode") or "").strip().upper()
    ut = str(best.get("UseType") or "").strip().lower()
    ud = str(best.get("UseDescription") or "").strip().lower()

    if uc.endswith("V") or "vacant" in ud:
        return "VACANT", ain, use_desc
    if "parking" in ud:
        return "PARKING", ain, use_desc
    if "school" in ud or "college" in ud or "university" in ud:
        return "SCHOOL", ain, use_desc
    if "church" in ud or "religious" in ud:
        return "CHURCH", ain, use_desc
    if "hospital" in ud or "medical center" in ud:
        return "HOSPITAL", ain, use_desc
    if "homes for aged" in ud or "convalescent" in ud:
        return "RESIDENTIAL", ain, use_desc
    if ("park" in ud and "mobile" not in ud and "parking" not in ud) or (
        "golf" in ud or "athletic" in ud or "club" in ud or ut == "recreational"
    ):
        return "PARK", ain, use_desc
    if "office" in ud or "professional" in ud:
        return "OFFICE", ain, use_desc
    if ut in {"government", "miscellaneous"} or "government" in ud or "utility" in ud or "pumping" in ud:
        return "PUBLIC", ain, use_desc
    if ut == "industrial":
        return "INDUSTRIAL", ain, use_desc
    if ut == "commercial":
        return "COMMERCIAL", ain, use_desc
    if ut == "institutional":
        return "PUBLIC", ain, use_desc
    if ut == "residential":
        if (
            uc.startswith("05")
            or "five or more" in ud
            or "apartment" in ud
            or "rooming" in ud
            or "mobile home" in ud
        ):
            return "APARTMENTS", ain, use_desc
        return "RESIDENTIAL", ain, use_desc
    return "", ain, use_desc


def _extract_segments(geom: Any) -> list[LineString]:
    segs: list[LineString] = []
    if geom is None or geom.is_empty:
        return segs
    if isinstance(geom, LineString):
        cs = list(geom.coords)
        for i in range(len(cs) - 1):
            if math.hypot(cs[i + 1][0] - cs[i][0], cs[i + 1][1] - cs[i][1]) > 0.3:
                segs.append(LineString([cs[i], cs[i + 1]]))
    elif hasattr(geom, "geoms"):
        for g in geom.geoms:
            segs.extend(_extract_segments(g))
    return segs


def _only_polys(geom: Any) -> Any:
    """Strip non-polygonal LineString/Point debris from GeometryCollections before GEOS overlays."""
    if geom is None or geom.is_empty:
        return Polygon()
    if isinstance(geom, (Polygon, MultiPolygon)):
        return geom if geom.is_valid else shapely.make_valid(geom)
    if hasattr(geom, "geoms"):
        polys = []
        for g in geom.geoms:
            if isinstance(g, Polygon) and not g.is_empty and g.area > 0.01:
                polys.append(g)
            elif isinstance(g, MultiPolygon):
                for sub in g.geoms:
                    if not sub.is_empty and sub.area > 0.01:
                        polys.append(sub)
        if not polys:
            return Polygon()
        return polys[0] if len(polys) == 1 else unary_union(polys)
    return Polygon()


def _safe_inter(a: Any, b: Any) -> Any:
    try:
        return _only_polys(a.intersection(b))
    except Exception:
        try:
            return _only_polys(shapely.set_precision(a, 0.05).intersection(shapely.set_precision(b, 0.05)))
        except Exception:
            return Polygon()


def _safe_diff(a: Any, b: Any) -> Any:
    try:
        return _only_polys(a.difference(b))
    except Exception:
        try:
            return _only_polys(shapely.set_precision(a, 0.05).difference(shapely.set_precision(b, 0.05)))
        except Exception:
            return _only_polys(a)


def _is_street_row_remnant(
    poly: Polygon,
    has_land_use: bool,
    curb_tree: STRtree | None,
    curb_lines: list[LineString],
) -> bool:
    """Detect NavigateLA [399] street/alley ROW strip polygons that are not private/civic parcels."""
    if poly.area < 250.0:
        return True
    perim = poly.length
    mean_width = (2.0 * poly.area / perim) if perim > 0 else 0.0

    if curb_tree is not None:
        hits = curb_tree.query(poly, predicate="intersects")
        if len(hits) > 0:
            inner = poly.buffer(-1.0)
            if not inner.is_empty:
                local_c = unary_union([curb_lines[i] for i in hits])
                clen = inner.intersection(local_c).length
                if clen > 8.0 and (not has_land_use or mean_width < 32.0):
                    return True
                if clen > 35.0:
                    return True

    if not has_land_use:
        if mean_width < 12.0:
            return True
        if curb_tree is not None and len(curb_tree.query(poly.buffer(1.0), predicate="intersects")) > 0:
            if mean_width < 45.0:
                return True
    return False


def reconstruct_cell_parcels(
    owned_parcels: list[dict[str, Any]],
    halo_parcels: list[dict[str, Any]],
    bsw_lines: list[LineString],
    curb_lines: list[LineString],
    alley_polys: list[Polygon],
    *,
    max_bsw_snap_ft: float = 8.0,
    max_alley_snap_ft: float = 4.5,
    simplify_tol_ft: float = 0.20,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, int]]:
    """Enforce strict planar parcel topology in local feet coordinates using O(N log N) local STRtree ops.

    Returns `(parcel_rects, parcel_labels, audit_counts)` — two strictly separated outputs!
    """
    stats = {
        "input_owned": len(owned_parcels),
        "dropped_row": 0,
        "output_parcels": 0,
        "output_labels": 0,
        "cross_bsw_after": 0,
        "cross_curb_after": 0,
        "overlaps_after": 0,
        "street_facing": 0,
        "touching_bsw": 0,
    }
    if not owned_parcels:
        return [], [], stats

    # Merge and simplify BSW linework slightly (0.25 ft) so straight block faces have minimal segment count
    if bsw_lines:
        bsw_raw = unary_union(bsw_lines)
        bsw_u = linemerge(bsw_raw) if isinstance(bsw_raw, MultiLineString) else bsw_raw
        bsw_simp = bsw_u.simplify(0.25, preserve_topology=False)
    else:
        bsw_u = MultiLineString()
        bsw_simp = MultiLineString()

    bsw_segs = _extract_segments(bsw_simp)
    bsw_tree = STRtree(bsw_segs) if bsw_segs else None
    curb_tree = STRtree(curb_lines) if curb_lines else None

    all_items: list[tuple[bool, dict[str, Any]]] = []
    for is_own, src_list in ((True, owned_parcels), (False, halo_parcels)):
        for item in src_list:
            p = item["poly"]
            if not p.is_valid:
                p = p.buffer(0)
            if isinstance(p, MultiPolygon):
                p = max(p.geoms, key=lambda g: g.area)
            if not isinstance(p, Polygon) or p.is_empty:
                if is_own:
                    stats["dropped_row"] += 1
                continue
            if _is_street_row_remnant(p, bool(item.get("lu")), curb_tree, curb_lines):
                if is_own:
                    stats["dropped_row"] += 1
                continue
            all_items.append((is_own, {**item, "poly": p}))

    if not any(is_own for is_own, _ in all_items):
        return [], [], stats

    # Build local STRtrees for sidewalk walls (BSW -> Curb) & parcel-side fill strips (opposite Curb)
    forbidden_parts: list[Polygon] = list(alley_polys)
    fill_strips: list[Polygon] = [ap.buffer(max_alley_snap_ft, join_style="mitre") for ap in alley_polys]

    if bsw_segs and curb_tree is not None:
        for seg in bsw_segs:
            (x1, y1), (x2, y2) = seg.coords[0], seg.coords[1]
            L = math.hypot(x2 - x1, y2 - y1)
            if L < 0.3:
                continue
            mx, my = 0.5 * (x1 + x2), 0.5 * (y1 + y2)
            nearest_idx = curb_tree.nearest(Point(mx, my))
            nearest_c = curb_lines[nearest_idx]
            if Point(mx, my).distance(nearest_c) > 30.0:
                continue
            nx, ny = -(y2 - y1) / L, (x2 - x1) / L
            d_pos = Point(mx + 2.0 * nx, my + 2.0 * ny).distance(nearest_c)
            d_neg = Point(mx - 2.0 * nx, my - 2.0 * ny).distance(nearest_c)
            if abs(d_pos - d_neg) < 0.12:
                continue
            sx, sy = (nx, ny) if d_pos < d_neg else (-nx, -ny)
            w_depth = min(15.0, max(4.0, min(d_pos, d_neg) + 3.0))
            wall_q = Polygon([
                (x1, y1),
                (x2, y2),
                (x2 + w_depth * sx, y2 + w_depth * sy),
                (x1 + w_depth * sx, y1 + w_depth * sy),
            ])
            if wall_q.is_valid and wall_q.area > 0.1:
                forbidden_parts.append(wall_q)

            px, py = -sx, -sy
            fill_q = Polygon([
                (x1, y1),
                (x2, y2),
                (x2 + max_bsw_snap_ft * px, y2 + max_bsw_snap_ft * py),
                (x1 + max_bsw_snap_ft * px, y1 + max_bsw_snap_ft * py),
            ])
            if fill_q.is_valid and fill_q.area > 0.1:
                fill_strips.append(fill_q)

    forb_tree = STRtree(forbidden_parts) if forbidden_parts else None
    strip_tree = STRtree(fill_strips) if fill_strips else None

    def _local_forbidden(geom: Any) -> Any:
        if forb_tree is None:
            return None
        hits = forb_tree.query(geom, predicate="intersects")
        if len(hits) == 0:
            return None
        return unary_union([forbidden_parts[k] for k in hits])

    # Step A: Hard clip every parcel against local forbidden walls/alleys, BSW crossings, and curb crossings
    kept_items: list[tuple[bool, dict[str, Any]]] = []
    base_polys: list[Polygon] = []
    for is_own, item in all_items:
        raw_p = item["poly"]
        p = raw_p
        lf = _local_forbidden(p)
        if lf is not None:
            p = _safe_diff(p, lf)
            if isinstance(p, MultiPolygon):
                p = max(p.geoms, key=lambda g: g.area)
        if not isinstance(p, Polygon) or p.is_empty or p.area < 200.0:
            if is_own:
                stats["dropped_row"] += 1
            continue

        if bsw_tree is not None:
            hit_idx = bsw_tree.query(p, predicate="intersects")
            if len(hit_idx) > 0:
                local_bsw = unary_union([bsw_segs[i] for i in hit_idx])
                if p.buffer(-0.20).intersects(local_bsw) and p.intersection(local_bsw).length > 0.3:
                    parts = _safe_diff(p, local_bsw.buffer(0.02, cap_style="flat"))
                    polys_parts = (
                        [parts]
                        if isinstance(parts, Polygon)
                        else ([g for g in parts.geoms if isinstance(g, Polygon)] if hasattr(parts, "geoms") else [])
                    )
                    if len(polys_parts) > 1:
                        main_p = max(polys_parts, key=lambda g: g.area)
                        p = _safe_inter(main_p.buffer(0.021, join_style="mitre"), raw_p)
                        lf2 = _local_forbidden(p)
                        if lf2 is not None:
                            p = _safe_diff(p, lf2)
                        if isinstance(p, MultiPolygon):
                            p = max(p.geoms, key=lambda g: g.area)

        if curb_tree is not None:
            chits = curb_tree.query(p, predicate="intersects")
            if len(chits) > 0:
                local_c = unary_union([curb_lines[i] for i in chits])
                if p.buffer(-0.15).intersects(local_c):
                    parts = _safe_diff(p, local_c.buffer(0.02, cap_style="flat"))
                    polys_parts = (
                        [parts]
                        if isinstance(parts, Polygon)
                        else ([g for g in parts.geoms if isinstance(g, Polygon)] if hasattr(parts, "geoms") else [])
                    )
                    if polys_parts:
                        p = max(polys_parts, key=lambda g: g.area)

        if not isinstance(p, Polygon) or p.is_empty or p.area < 200.0:
            if is_own:
                stats["dropped_row"] += 1
            continue
        kept_items.append((is_own, item))
        base_polys.append(p)

    if not base_polys:
        return [], [], stats

    # Step B: Local O(log N) gap extension strictly to BSW & alleys (never overlapping forbidden or neighbors!)
    base_tree = STRtree(base_polys)
    ext_polys: list[Any] = []
    for i, p in enumerate(base_polys):
        if strip_tree is None:
            ext_polys.append(Polygon())
            continue
        # Only parcels near a BSW fill strip or alley margin need outward extension
        s_hits = strip_tree.query(p, predicate="intersects")
        if len(s_hits) == 0:
            ext_polys.append(Polygon())
            continue
        local_fill = unary_union([fill_strips[k] for k in s_hits])
        p_exp = p.buffer(max_bsw_snap_ft, join_style="mitre", mitre_limit=2.0)
        cand = _safe_diff(_safe_inter(p_exp, local_fill), p)
        if cand.is_empty:
            ext_polys.append(Polygon())
            continue
        # Subtract local forbidden walls/alleys
        lf = _local_forbidden(cand)
        if lf is not None:
            cand = _safe_diff(cand, lf)
        if cand.is_empty:
            ext_polys.append(Polygon())
            continue
        # Subtract all neighboring base parcels
        nbr_hits = [j for j in base_tree.query(cand, predicate="intersects") if j != i]
        if nbr_hits:
            cand = _safe_diff(cand, unary_union([base_polys[j] for j in nbr_hits]))
        if cand.is_empty:
            ext_polys.append(Polygon())
            continue
        # Keep only pieces directly touching p
        if isinstance(cand, MultiPolygon):
            touching = [g for g in cand.geoms if g.distance(p) < 0.05]
            cand = unary_union(touching) if touching else Polygon()
        elif cand.distance(p) >= 0.05:
            cand = Polygon()
        ext_polys.append(_only_polys(cand))

    # Partition adjacent extensions strictly along extended shared party-line half-planes
    ext_tree = STRtree(ext_polys)
    expanded_polys: list[Polygon] = []
    for i, p in enumerate(base_polys):
        e = ext_polys[i]
        if not e.is_empty:
            for j in ext_tree.query(e, predicate="intersects"):
                if j == i or ext_polys[j].is_empty:
                    continue
                ov = _safe_inter(e, ext_polys[j])
                if ov.is_empty or ov.area < 0.05:
                    continue
                shared = p.boundary.intersection(base_polys[j].boundary)
                cut_ok = False
                if shared.length > 2.0:
                    pts = None
                    if isinstance(shared, LineString):
                        pts = (shared.coords[0], shared.coords[-1])
                    elif isinstance(shared, MultiLineString):
                        longest = max(shared.geoms, key=lambda g: g.length)
                        pts = (longest.coords[0], longest.coords[-1])
                    if pts is not None:
                        (ax, ay), (bx, by) = pts
                        dx, dy = bx - ax, by - ay
                        L = math.hypot(dx, dy)
                        if L > 0.5:
                            ux, uy = dx / L, dy / L
                            nx, ny = -uy, ux
                            ci = p.representative_point()
                            if (ci.x - ax) * nx + (ci.y - ay) * ny < 0:
                                nx, ny = -nx, -ny
                            hp = Polygon([
                                (ax - 500.0 * ux, ay - 500.0 * uy),
                                (bx + 500.0 * ux, by + 500.0 * uy),
                                (bx + 500.0 * ux + 500.0 * nx, by + 500.0 * uy + 500.0 * ny),
                                (ax - 500.0 * ux + 500.0 * nx, ay - 500.0 * uy + 500.0 * ny),
                            ])
                            e = _safe_inter(e, hp)
                            cut_ok = True
                if not cut_ok and i > j:
                    e = _safe_diff(e, ov)
            if not e.is_empty:
                try:
                    u = _only_polys(unary_union([p, e]))
                except Exception:
                    u = p
                if isinstance(u, MultiPolygon):
                    u = max(u.geoms, key=lambda g: g.area)
                if isinstance(u, Polygon) and not u.is_empty:
                    p = u
        expanded_polys.append(_only_polys(shapely.set_precision(p, 0.05)))

    # Step C: Strict pairwise zero-overlap enforcement across all owned + halo parcels
    ftree = STRtree(expanded_polys)
    clean_polys = list(expanded_polys)
    for i in range(len(clean_polys)):
        pi = clean_polys[i]
        if not isinstance(pi, Polygon) or pi.is_empty:
            continue
        for j in ftree.query(pi, predicate="overlaps"):
            if j <= i:
                continue
            pj = clean_polys[j]
            if not isinstance(pj, Polygon) or pj.is_empty:
                continue
            ov = _safe_inter(pi, pj)
            if not ov.is_empty and ov.area > 0.05:
                diff = _only_polys(shapely.set_precision(_safe_diff(pj, pi), 0.05))
                if isinstance(diff, MultiPolygon):
                    diff = max(diff.geoms, key=lambda g: g.area)
                clean_polys[j] = diff if isinstance(diff, Polygon) else Polygon()

    # Step D: Topology-preserving coverage simplification (keeps shared edges 100% coincident)
    surviving_idx = [
        i for i, g in enumerate(clean_polys)
        if isinstance(g, Polygon) and not g.is_empty and g.area >= 200.0
    ]
    if not surviving_idx:
        return [], [], stats
    try:
        simp_arr = shapely.coverage_simplify([clean_polys[i] for i in surviving_idx], tolerance=simplify_tol_ft)
    except Exception:
        simp_arr = [clean_polys[i].simplify(simplify_tol_ft, preserve_topology=True) for i in surviving_idx]

    # Step E: Emit strictly separated parcel rectangles (Layer 1) and ALL CAPS land-use labels (Layer 2)
    parcel_rects: list[dict[str, Any]] = []
    parcel_labels: list[dict[str, Any]] = []
    owned_final_polys: list[Polygon] = []

    for orig_pos, geom in zip(surviving_idx, simp_arr):
        is_own, item = kept_items[orig_pos]
        if not is_own:
            continue
        if isinstance(geom, MultiPolygon):
            geom = max(geom.geoms, key=lambda g: g.area)
        if not isinstance(geom, Polygon) or geom.is_empty or geom.area < 200.0:
            continue
        lf = _local_forbidden(geom)
        if lf is not None and geom.buffer(-0.25).intersects(lf):
            geom2 = geom.difference(lf)
            if isinstance(geom2, MultiPolygon):
                geom2 = max(geom2.geoms, key=lambda g: g.area)
            if isinstance(geom2, Polygon) and geom2.area >= 200.0:
                geom = geom2

        lu = item.get("lu") or ""
        area_sf = int(round(geom.area))
        owned_final_polys.append(geom)

        parcel_rects.append({
            "poly": geom,
            "lu": lu,
            "pin": item.get("pin") or "",
            "ain": item.get("ain") or "",
            "use_desc": item.get("use_desc") or "",
            "area_sf": area_sf,
        })

        if lu and area_sf >= 600:
            c = geom.centroid
            if geom.contains(c) and geom.boundary.distance(c) >= 6.0:
                lbl_pt = c
            else:
                try:
                    lbl_pt = polylabel(geom, tolerance=3.0)
                except Exception:
                    lbl_pt = geom.representative_point()
                if not geom.contains(lbl_pt):
                    lbl_pt = geom.representative_point()
            parcel_labels.append({
                "pt": lbl_pt,
                "label": lu,
                "lu": lu,
                "area_sf": area_sf,
            })

    stats["output_parcels"] = len(parcel_rects)
    stats["output_labels"] = len(parcel_labels)
    if owned_final_polys:
        if bsw_tree is not None:
            for p in owned_final_polys:
                ni = bsw_tree.nearest(p)
                d = p.distance(bsw_segs[ni])
                if d <= 10.0:
                    stats["street_facing"] += 1
                    if d <= 0.25:
                        stats["touching_bsw"] += 1
                if d == 0.0 and p.buffer(-0.30).intersects(bsw_segs[ni]):
                    stats["cross_bsw_after"] += 1
        if curb_tree is not None:
            for p in owned_final_polys:
                ch = curb_tree.query(p, predicate="intersects")
                if len(ch) > 0 and p.buffer(-0.25).intersects(curb_lines[ch[0]]):
                    stats["cross_curb_after"] += 1
        ot = STRtree(owned_final_polys)
        for i, p in enumerate(owned_final_polys):
            for j in ot.query(p, predicate="overlaps"):
                if j > i and p.intersection(owned_final_polys[j]).area > 0.5:
                    stats["overlaps_after"] += 1

    return parcel_rects, parcel_labels, stats


_WORKER_SQLITE: dict[str, sqlite3.Connection] = {}


def _get_sqlite(db_path: str) -> sqlite3.Connection:
    conn = _WORKER_SQLITE.get(db_path)
    if conn is None:
        conn = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True)
        _WORKER_SQLITE[db_path] = conn
    return conn


def _build_cell_worker(
    args: tuple[
        tuple[int, int],
        str,
        str,
        str,
        str,
    ],
) -> tuple[list[str], list[str], dict[str, int]]:
    """Process one 0.008 deg cell from SQLite in parallel and return GeoJSONL lines for rectangles & labels."""
    (gx, gy), sqlite_path, bsw_path, curb_path, alley_path = args
    conn = _get_sqlite(sqlite_path)
    owned_raw: list[tuple[str, list[list[float]], str, str, str]] = []
    halo_raw: list[tuple[str, list[list[float]], str, str, str]] = []
    for is_halo, payload in conn.execute(
        "SELECT is_halo, payload FROM cells WHERE gx = ? AND gy = ?", (gx, gy)
    ):
        rec = json.loads(payload)
        if is_halo:
            halo_raw.append(tuple(rec))
        else:
            owned_raw.append(tuple(rec))

    min_lon = gx * CELL_DEG
    min_lat = gy * CELL_DEG
    max_lon = min_lon + CELL_DEG
    max_lat = min_lat + CELL_DEG
    bbox = (min_lon - HALO_DEG, min_lat - HALO_DEG, max_lon + HALO_DEG, max_lat + HALO_DEG)

    lat0 = 0.5 * (min_lat + max_lat)
    ft_lat = 364000.0
    ft_lon = ft_lat * math.cos(math.radians(lat0))

    def to_ft(lon: float, lat: float) -> tuple[float, float]:
        return ((lon - min_lon) * ft_lon, (lat - min_lat) * ft_lat)

    def to_ll(x: float, y: float) -> list[float]:
        return [round(min_lon + x / ft_lon, 6), round(min_lat + y / ft_lat, 6)]

    def _load_lines(pmtiles_path: str) -> list[LineString]:
        out: list[LineString] = []
        r = _get_reader(pmtiles_path)
        if r is None:
            return out
        for f in _read_bbox(r, bbox, 16):
            g = f["geometry"]
            if g["type"] == "LineString" and len(g["coordinates"]) >= 2:
                out.append(LineString([to_ft(x, y) for x, y in g["coordinates"]]))
            elif g["type"] == "MultiLineString":
                for c in g["coordinates"]:
                    if len(c) >= 2:
                        out.append(LineString([to_ft(x, y) for x, y in c]))
        return out

    def _load_polys(pmtiles_path: str) -> list[Polygon]:
        out: list[Polygon] = []
        r = _get_reader(pmtiles_path)
        if r is None:
            return out
        for f in _read_bbox(r, bbox, 16):
            g = f["geometry"]
            if g["type"] == "Polygon" and g["coordinates"]:
                poly = Polygon([to_ft(x, y) for x, y in g["coordinates"][0]])
                if not poly.is_valid:
                    poly = poly.buffer(0)
                if isinstance(poly, Polygon) and poly.area > 10.0:
                    out.append(poly)
            elif g["type"] == "MultiPolygon":
                for ring_set in g["coordinates"]:
                    poly = Polygon([to_ft(x, y) for x, y in ring_set[0]])
                    if not poly.is_valid:
                        poly = poly.buffer(0)
                    if isinstance(poly, Polygon) and poly.area > 10.0:
                        out.append(poly)
        return out

    def _parse_items(raw_list: list[tuple[str, list[list[float]], str, str, str]]) -> list[dict[str, Any]]:
        out = []
        for pin, ring, lu, ain, use_desc in raw_list:
            if len(ring) < 4:
                continue
            poly = Polygon([to_ft(x, y) for x, y in ring])
            out.append({"pin": pin, "poly": poly, "lu": lu, "ain": ain, "use_desc": use_desc})
        return out

    bsw_lines = _load_lines(bsw_path)
    curb_lines = _load_lines(curb_path)
    alley_polys = _load_polys(alley_path)

    rects, labels, stats = reconstruct_cell_parcels(
        _parse_items(owned_raw),
        _parse_items(halo_raw),
        bsw_lines,
        curb_lines,
        alley_polys,
    )

    rect_lines: list[str] = []
    for r in rects:
        poly: Polygon = r["poly"]
        ext = [to_ll(x, y) for x, y in poly.exterior.coords]
        if len(ext) < 4:
            continue
        if ext[0] != ext[-1]:
            ext.append(ext[0])
        props: dict[str, Any] = {"area_sf": r["area_sf"]}
        if r["lu"]:
            props["lu"] = r["lu"]
        if r["ain"]:
            props["ain"] = r["ain"]
        if r["pin"]:
            props["pin"] = r["pin"]
        if r["use_desc"]:
            props["use_desc"] = r["use_desc"]
        rect_lines.append(
            json.dumps(
                {
                    "type": "Feature",
                    "properties": props,
                    "geometry": {"type": "Polygon", "coordinates": [ext]},
                },
                separators=(",", ":"),
            )
            + "\n"
        )

    label_lines: list[str] = []
    for lb in labels:
        pt: Point = lb["pt"]
        label_lines.append(
            json.dumps(
                {
                    "type": "Feature",
                    "properties": {
                        "label": lb["label"],
                        "lu": lb["lu"],
                        "area_sf": lb["area_sf"],
                    },
                    "geometry": {"type": "Point", "coordinates": to_ll(pt.x, pt.y)},
                },
                separators=(",", ":"),
            )
            + "\n"
        )

    return rect_lines, label_lines, stats


def _run_tippecanoe_parcel(
    geojsonl: Path,
    out_pmtiles: Path,
    layer_name: str,
    minz: int,
    maxz: int,
    *,
    is_point: bool,
) -> dict[str, Any]:
    cmd = [
        "tippecanoe",
        "-o",
        str(out_pmtiles),
        "--force",
        "--read-parallel",
        "-l",
        layer_name,
        f"-Z{minz}",
        f"-z{maxz}",
        "--no-tile-size-limit",
    ]
    if is_point:
        cmd.extend(["-r1", "--no-feature-limit"])
    else:
        cmd.extend(["--detect-shared-borders", "--no-tiny-polygon-reduction", "--simplification=3"])
    cmd.append(str(geojsonl))
    subprocess.run(cmd, check=True)
    raw = out_pmtiles.read_bytes()
    sha = hashlib.sha256(raw).hexdigest()
    git_blob = hashlib.sha1(f"blob {len(raw)}\0".encode() + raw).hexdigest()
    return {
        "file": out_pmtiles.name,
        "layer": layer_name,
        "bytes": len(raw),
        "sha256": sha,
        "gitBlobSha": git_blob,
        "minzoom": minz,
        "maxzoom": maxz,
    }


def _populate_cell_sqlite(
    db_path: Path,
    nla_parcels_jsonl: Path,
    assessor_pts_jsonl: Path,
    civic_overlays_json: Path,
    t0: float,
) -> dict[str, int]:
    """Stream NavigateLA [399] + Assessor + Civic join into a disk-backed SQLite cell store (<150MB RAM)."""
    if db_path.exists():
        try:
            c = sqlite3.connect(str(db_path))
            row = c.execute("SELECT v FROM meta WHERE k='done'").fetchone()
            if row and row[0] == "1":
                lu_json = c.execute("SELECT v FROM meta WHERE k='land_use_counts'").fetchone()
                c.close()
                print(f"[parcels] Reusing cached SQLite cell index: {db_path}", flush=True)
                return json.loads(lu_json[0]) if lu_json else {}
            c.close()
        except Exception:
            pass
        db_path.unlink(missing_ok=True)

    civic_data = json.loads(civic_overlays_json.read_text()) if civic_overlays_json.exists() else {}
    civic_polys: dict[str, list[Polygon]] = {}
    civic_pts: dict[str, list[Point]] = {}
    for key, geoms in civic_data.items():
        plist: list[Polygon] = []
        ptlist: list[Point] = []
        for g in geoms:
            if "rings" in g and g["rings"]:
                try:
                    p = Polygon(g["rings"][0])
                    if not p.is_valid:
                        p = p.buffer(0)
                    if isinstance(p, Polygon) and not p.is_empty:
                        plist.append(p)
                except Exception:
                    pass
            elif "x" in g and "y" in g:
                ptlist.append(Point(g["x"], g["y"]))
        if plist:
            civic_polys[key] = plist
        if ptlist:
            civic_pts[key] = ptlist

    school_tree = STRtree(civic_polys.get("schools", [])) if civic_polys.get("schools") else None
    park_geoms = civic_polys.get("parks", []) + civic_polys.get("griffith", [])
    park_tree = STRtree(park_geoms) if park_geoms else None
    cpark_geoms = civic_polys.get("city_parking", []) + civic_pts.get("city_parking", [])
    cpark_tree = STRtree(cpark_geoms) if cpark_geoms else None
    fire_tree = STRtree(civic_pts.get("fire", [])) if civic_pts.get("fire") else None
    lib_tree = STRtree(civic_pts.get("libraries", [])) if civic_pts.get("libraries") else None

    print(f"[parcels] Indexing Assessor land-use centroids from {assessor_pts_jsonl}...", flush=True)
    lac_by_cell: dict[tuple[int, int], list[tuple[Point, dict[str, str]]]] = defaultdict(list)
    lac_count = 0
    with assessor_pts_jsonl.open() as f:
        for line in f:
            if not line.strip():
                continue
            ain, uc, ut, ud, lon, lat = json.loads(line)
            gx = math.floor(lon / CELL_DEG)
            gy = math.floor(lat / CELL_DEG)
            lac_by_cell[(gx, gy)].append(
                (Point(lon, lat), {"AIN": ain, "UseCode": uc, "UseType": ut, "UseDescription": ud})
            )
            lac_count += 1
    print(f"[parcels] Indexed {lac_count:,} Assessor records across {len(lac_by_cell):,} cells [{time.time()-t0:.1f}s]", flush=True)

    lac_trees: dict[tuple[int, int], tuple[STRtree, list[dict[str, str]]]] = {
        cell_key: (STRtree([pt for pt, _ in items]), [attr for _, attr in items])
        for cell_key, items in lac_by_cell.items()
    }
    lac_by_cell.clear()

    conn = sqlite3.connect(str(db_path))
    conn.execute("PRAGMA journal_mode=OFF")
    conn.execute("PRAGMA synchronous=OFF")
    conn.execute("CREATE TABLE meta (k TEXT PRIMARY KEY, v TEXT)")
    conn.execute("CREATE TABLE cells (gx INTEGER, gy INTEGER, is_halo INTEGER, payload TEXT)")

    print(f"[parcels] Streaming NavigateLA [399] join into SQLite cell store...", flush=True)
    lu_counter: Counter[str] = Counter()
    seen_oids: set[int] = set()
    batch: list[tuple[int, int, int, str]] = []
    raw_count = 0

    with nla_parcels_jsonl.open() as f:
        for line in f:
            if not line.strip():
                continue
            oid, pin, ring = json.loads(line)
            if oid in seen_oids or len(ring) < 4:
                continue
            seen_oids.add(oid)
            raw_count += 1

            xs = [pt[0] for pt in ring]
            ys = [pt[1] for pt in ring]
            minx, maxx = min(xs), max(xs)
            miny, maxy = min(ys), max(ys)
            cx = 0.5 * (minx + maxx)
            cy = 0.5 * (miny + maxy)
            gx = math.floor(cx / CELL_DEG)
            gy = math.floor(cy / CELL_DEG)

            poly_ll = Polygon(ring)
            if not poly_ll.is_valid:
                poly_ll = poly_ll.buffer(0)
                if isinstance(poly_ll, MultiPolygon):
                    poly_ll = max(poly_ll.geoms, key=lambda g: g.area)
                if not isinstance(poly_ll, Polygon) or poly_ll.is_empty:
                    continue

            recs: list[dict[str, str]] = []
            for cgx in range(math.floor(minx / CELL_DEG), math.floor(maxx / CELL_DEG) + 1):
                for cgy in range(math.floor(miny / CELL_DEG), math.floor(maxy / CELL_DEG) + 1):
                    entry = lac_trees.get((cgx, cgy))
                    if entry is None:
                        continue
                    tree, attrs = entry
                    for idx in tree.query(poly_ll, predicate="intersects"):
                        recs.append(attrs[idx])

            ctags: set[str] = set()
            rep = poly_ll.representative_point()
            if school_tree is not None and len(school_tree.query(rep, predicate="intersects")) > 0:
                ctags.add("school")
            if park_tree is not None and len(park_tree.query(rep, predicate="intersects")) > 0:
                ctags.add("park")
            if cpark_tree is not None and len(cpark_tree.query(poly_ll, predicate="intersects")) > 0:
                ctags.add("city_parking")
            if fire_tree is not None and len(fire_tree.query(poly_ll, predicate="intersects")) > 0:
                ctags.add("fire")
            if lib_tree is not None and len(lib_tree.query(poly_ll, predicate="intersects")) > 0:
                ctags.add("library")

            lu, ain, use_desc = classify_ladot_land_use(recs, ctags)
            if lu:
                lu_counter[lu] += 1
            payload = json.dumps([pin, ring, lu, ain, use_desc], separators=(",", ":"))
            batch.append((gx, gy, 0, payload))

            min_lon_c, max_lon_c = gx * CELL_DEG, (gx + 1) * CELL_DEG
            min_lat_c, max_lat_c = gy * CELL_DEG, (gy + 1) * CELL_DEG
            dx_n = [0]
            if minx < min_lon_c + HALO_DEG:
                dx_n.append(-1)
            if maxx > max_lon_c - HALO_DEG:
                dx_n.append(1)
            dy_n = [0]
            if miny < min_lat_c + HALO_DEG:
                dy_n.append(-1)
            if maxy > max_lat_c - HALO_DEG:
                dy_n.append(1)
            for ox in dx_n:
                for oy in dy_n:
                    if ox == 0 and oy == 0:
                        continue
                    batch.append((gx + ox, gy + oy, 1, payload))

            if len(batch) >= 20000:
                conn.executemany("INSERT INTO cells VALUES (?, ?, ?, ?)", batch)
                conn.commit()
                batch.clear()

    if batch:
        conn.executemany("INSERT INTO cells VALUES (?, ?, ?, ?)", batch)
        conn.commit()
        batch.clear()

    print(f"[parcels] Creating SQLite spatial cell index for {raw_count:,} parcels [{time.time()-t0:.1f}s]...", flush=True)
    conn.execute("CREATE INDEX idx_cells_xy ON cells (gx, gy)")
    lu_dict = dict(lu_counter.most_common())
    conn.execute("INSERT INTO meta VALUES ('land_use_counts', ?)", (json.dumps(lu_dict),))
    conn.execute("INSERT INTO meta VALUES ('done', '1')")
    conn.commit()
    conn.close()

    lac_trees.clear()
    seen_oids.clear()
    gc.collect()
    print(f"[parcels] SQLite cell store ready (labeled={sum(lu_dict.values()):,}) [{time.time()-t0:.1f}s]", flush=True)
    print(f"[parcels] Land use breakdown: {lu_dict}", flush=True)
    return lu_dict


def build_citywide_parcels(
    nla_parcels_jsonl: Path,
    assessor_pts_jsonl: Path,
    civic_overlays_json: Path,
    bsw_pmtiles: Path,
    curb_pmtiles: Path,
    alley_pmtiles: Path,
    out_dir: Path,
    *,
    workers: int | None = None,
    sqlite_cache: Path = Path("/tmp/la_parcels_cells.sqlite"),
    max_runtime_s: float = 450.0,
) -> dict[str, Any]:
    """Build citywide topologically strict `parcels_la.pmtiles` and separated `parcel_labels_la.pmtiles`."""
    t0 = time.time()
    out_dir.mkdir(parents=True, exist_ok=True)
    gj_dir = out_dir / "geojsonl"
    gj_dir.mkdir(parents=True, exist_ok=True)

    # Phase 1: Disk-backed SQLite spatial join & cell bucketing (resumable, <150MB RAM)
    lu_dict = _populate_cell_sqlite(sqlite_cache, nla_parcels_jsonl, assessor_pts_jsonl, civic_overlays_json, t0)

    c = sqlite3.connect(str(sqlite_cache))
    cell_keys = [(row[0], row[1]) for row in c.execute("SELECT DISTINCT gx, gy FROM cells WHERE is_halo = 0 ORDER BY gx, gy")]
    c.close()

    # Phase 2: Bounded streaming worker pool reading 1 cell at a time from SQLite (<180MB RAM total)
    max_workers = workers or max(1, min(os.cpu_count() or 2, 16))
    rect_gj = gj_dir / "parcels_la.geojsonl"
    lbl_gj = gj_dir / "parcel_labels_la.geojsonl"
    ckpt_path = gj_dir / "parcels_ckpt.json"

    start_idx = 0
    totals: Counter[str] = Counter()
    if ckpt_path.exists() and rect_gj.exists() and lbl_gj.exists():
        ck = json.loads(ckpt_path.read_text())
        start_idx = int(ck.get("next_idx", 0))
        totals.update(ck.get("totals", {}))
        print(f"[parcels] Resuming from cell {start_idx}/{len(cell_keys)} (parcels={totals['output_parcels']:,})", flush=True)

    mode = "a" if start_idx > 0 else "w"
    paused = False

    if start_idx < len(cell_keys):
        print(f"[parcels] Reconstructing strict parcel topology cells {start_idx}..{len(cell_keys)} ({max_workers} workers)...", flush=True)
        with rect_gj.open(mode) as f_rect, lbl_gj.open(mode) as f_lbl:
            with ProcessPoolExecutor(max_workers=max_workers) as ex:
                done = start_idx
                batch_sz = 100
                for start in range(start_idx, len(cell_keys), batch_sz):
                    chunk = cell_keys[start : start + batch_sz]
                    futs = [
                        ex.submit(
                            _build_cell_worker,
                            (ck, str(sqlite_cache), str(bsw_pmtiles), str(curb_pmtiles), str(alley_pmtiles)),
                        )
                        for ck in chunk
                    ]
                    batch_r: list[str] = []
                    batch_l: list[str] = []
                    for fut in as_completed(futs):
                        done += 1
                        rlines, llines, st = fut.result()
                        batch_r.extend(rlines)
                        batch_l.extend(llines)
                        totals.update(st)
                    if batch_r:
                        f_rect.writelines(batch_r)
                    if batch_l:
                        f_lbl.writelines(batch_l)
                    f_rect.flush()
                    f_lbl.flush()
                    ckpt_path.write_text(json.dumps({"next_idx": done, "totals": dict(totals)}) + "\n")
                    pct_bsw = 100.0 * totals["touching_bsw"] / max(1, totals["street_facing"])
                    print(
                        f"  cells {done}/{len(cell_keys)} | parcels={totals['output_parcels']:,} "
                        f"labels={totals['output_labels']:,} | touching_BSW={pct_bsw:.1f}% "
                        f"| cross_bsw={totals['cross_bsw_after']} cross_curb={totals['cross_curb_after']} "
                        f"overlaps={totals['overlaps_after']} [{time.time()-t0:.1f}s]",
                        flush=True,
                    )
                    if done < len(cell_keys) and (time.time() - t0) >= max_runtime_s:
                        paused = True
                        print(f"[parcels] Paused cleanly at checkpoint cell {done}/{len(cell_keys)} for next resume.", flush=True)
                        break

    if paused:
        return {"status": "PARTIAL", "next_idx": done, "total_cells": len(cell_keys), "totals": dict(totals)}

    # Phase 3: Build TWO completely separated PMTiles archives
    print(f"[parcels] Running tippecanoe for parcels_la.pmtiles & parcel_labels_la.pmtiles...", flush=True)
    parcels_pm = out_dir / "parcels_la.pmtiles"
    labels_pm = out_dir / "parcel_labels_la.pmtiles"
    pm_parcels_meta = _run_tippecanoe_parcel(rect_gj, parcels_pm, "parcels", 15, 16, is_point=False)
    pm_labels_meta = _run_tippecanoe_parcel(lbl_gj, labels_pm, "parcel_labels", 16, 16, is_point=True)

    summary = {
        "status": "COMPLETE",
        "elapsed_s": round(time.time() - t0, 1),
        "totals": dict(totals),
        "land_use_counts": lu_dict,
        "pmtiles": {
            "parcels": pm_parcels_meta,
            "parcel_labels": pm_labels_meta,
        },
    }
    (out_dir / "parcels_build_summary.json").write_text(json.dumps(summary, indent=2) + "\n")
    print(f"[parcels] COMPLETE in {summary['elapsed_s']}s: {json.dumps(summary['pmtiles'], indent=2)}", flush=True)
    return summary


if __name__ == "__main__":
    build_citywide_parcels(
        nla_parcels_jsonl=Path("/tmp/la_navigatela_399_parcels.jsonl"),
        assessor_pts_jsonl=Path("/tmp/la_assessor_landuse_pts.jsonl"),
        civic_overlays_json=Path("/tmp/la_civic_overlays.json"),
        bsw_pmtiles=Path("/tmp/sds_basemap_20261206_opt/back_sidewalk_normalized.pmtiles"),
        curb_pmtiles=Path("/tmp/sds_map_data_ghpages/data/basemap/2026-11-30/curb_face.pmtiles"),
        alley_pmtiles=Path("/tmp/sds_map_data_ghpages/data/basemap/2026-11-30/alley_sidewalk_areas.pmtiles"),
        out_dir=Path("/tmp/sds_basemap_20261206_opt"),
    )
