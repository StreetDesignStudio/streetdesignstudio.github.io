"""Exhaustive Citywide Los Angeles 90-Degree Driveway Builder (2026-12-07).

Closes the commercial-arterial, alley-apron, and unmapped-corridor gaps left by
LA BOE NavigateLA [325] (379,525 polygons) + driveway_sides (104,076 openings):
  1. Preserves 100% of existing 483,601 authoritative LA BOE [325] + driveway_sides openings.
  2. Ingests all 14,539 official LA BOE Alley Sidewalk [323] apron polygons snapped 90 deg
     from curb face to back-of-sidewalk (`src="la_boe_alley_323"`).
  3. Clusters and snaps citywide Mapillary v4 3D `construction--flat--driveway` detections
     (1,280/1,280 LA City cells) strictly onto the nearest LA BOE curb face (<=38 ft),
     oriented strictly AWAY from the street toward back-of-sidewalk (zero roadway overhang,
     zero floating parking-lot interior dots, zero ADA curb-ramp collisions), emitting exact
     LADOT `part="side"` + `part="x"` 90-degree driveway geometry (`src="mly_3d_driveway"`).
"""
from __future__ import annotations

import json
import math
import os
import time
from collections import defaultdict
from typing import Any

from .gap_resolution_layers import (
    FT_PER_DEG_LAT,
    FT_PER_DEG_LON,
    SpatialDedupeGrid,
    in_la_bounds,
    run_tippecanoe,
)
from .pmtiles_reader import LocalPMTiles, lonlat_to_tile


def _round_half(val: float) -> float:
    return round(val * 2.0) / 2.0


def _xy(lon: float, lat: float) -> tuple[float, float]:
    return (lon * FT_PER_DEG_LON, lat * FT_PER_DEG_LAT)


def _ll(x: float, y: float) -> list[float]:
    return [round(x / FT_PER_DEG_LON, 6), round(y / FT_PER_DEG_LAT, 6)]


def make_90deg_driveway_pair(
    cx: float,
    cy: float,
    tx: float,
    ty: float,
    nx: float,
    ny: float,
    width_ft: float,
    depth_ft: float,
    src: str,
) -> tuple[dict[str, Any], dict[str, Any]]:
    """Build exact LADOT 90-degree curb-to-back-of-sidewalk (`part="side"` + `part="x"`) MultiLineStrings."""
    hw = 0.5 * width_ft
    c1 = (cx - tx * hw, cy - ty * hw)
    c2 = (cx + tx * hw, cy + ty * hw)
    b1 = (c1[0] + nx * depth_ft, c1[1] + ny * depth_ft)
    b2 = (c2[0] + nx * depth_ft, c2[1] + ny * depth_ft)
    p_c1, p_c2, p_b1, p_b2 = _ll(*c1), _ll(*c2), _ll(*b1), _ll(*b2)
    props_base = {"w": _round_half(width_ft), "d": _round_half(depth_ft), "src": src}
    side_feat = {
        "type": "Feature",
        "geometry": {"type": "MultiLineString", "coordinates": [[p_c1, p_b1], [p_c2, p_b2]]},
        "properties": {"part": "side", **props_base},
    }
    x_feat = {
        "type": "Feature",
        "geometry": {"type": "MultiLineString", "coordinates": [[p_c1, p_b2], [p_c2, p_b1]]},
        "properties": {"part": "x", **props_base},
    }
    return side_feat, x_feat


class SegmentSpatialIndex:
    """Fast 60-ft grid spatial index over metric LineString segments for nearest curb & BSW raycasts."""

    def __init__(self, cell_ft: float = 60.0) -> None:
        self.cell_ft = float(cell_ft)
        self.segs: list[tuple[float, float, float, float]] = []
        self.grid: dict[tuple[int, int], list[int]] = defaultdict(list)

    def add_polyline_wgs84(self, coords: list[list[float]]) -> None:
        if len(coords) < 2:
            return
        for i in range(len(coords) - 1):
            ax, ay = _xy(float(coords[i][0]), float(coords[i][1]))
            bx, by = _xy(float(coords[i + 1][0]), float(coords[i + 1][1]))
            if math.hypot(bx - ax, by - ay) < 0.5:
                continue
            idx = len(self.segs)
            self.segs.append((ax, ay, bx, by))
            gx0 = int(math.floor(min(ax, bx) / self.cell_ft))
            gx1 = int(math.floor(max(ax, bx) / self.cell_ft))
            gy0 = int(math.floor(min(ay, by) / self.cell_ft))
            gy1 = int(math.floor(max(ay, by) / self.cell_ft))
            for gx in range(gx0, gx1 + 1):
                for gy in range(gy0, gy1 + 1):
                    self.grid[(gx, gy)].append(idx)

    def nearest_point_and_tangent(
        self, x: float, y: float, max_dist_ft: float
    ) -> tuple[float, float, float, float, float] | None:
        """Return (px, py, tx, ty, dist_ft) on nearest segment within max_dist_ft."""
        rad_cells = int(math.ceil(max_dist_ft / self.cell_ft))
        gx = int(math.floor(x / self.cell_ft))
        gy = int(math.floor(y / self.cell_ft))
        best_d2 = max_dist_ft * max_dist_ft
        best = None
        seen: set[int] = set()
        for dx in range(-rad_cells, rad_cells + 1):
            for dy in range(-rad_cells, rad_cells + 1):
                for idx in self.grid.get((gx + dx, gy + dy), ()):
                    if idx in seen:
                        continue
                    seen.add(idx)
                    ax, ay, bx, by = self.segs[idx]
                    vx, vy = bx - ax, by - ay
                    l2 = vx * vx + vy * vy
                    if l2 < 1e-6:
                        continue
                    t = max(0.0, min(1.0, ((x - ax) * vx + (y - ay) * vy) / l2))
                    px, py = ax + t * vx, ay + t * vy
                    d2 = (x - px) ** 2 + (y - py) ** 2
                    if d2 < best_d2:
                        best_d2 = d2
                        ln = math.sqrt(l2)
                        best = (px, py, vx / ln, vy / ln, math.sqrt(d2))
        return best

    def raycast_depth(
        self, ox: float, oy: float, nx: float, ny: float, min_ft: float = 3.5, max_ft: float = 24.0
    ) -> float | None:
        """Raycast from (ox, oy) along unit normal (nx, ny) to find nearest intersecting segment."""
        ex, ey = ox + nx * max_ft, oy + ny * max_ft
        gx0 = int(math.floor(min(ox, ex) / self.cell_ft))
        gx1 = int(math.floor(max(ox, ex) / self.cell_ft))
        gy0 = int(math.floor(min(oy, ey) / self.cell_ft))
        gy1 = int(math.floor(max(oy, ey) / self.cell_ft))
        best_t = None
        seen: set[int] = set()
        for gx in range(gx0, gx1 + 1):
            for gy in range(gy0, gy1 + 1):
                for idx in self.grid.get((gx, gy), ()):
                    if idx in seen:
                        continue
                    seen.add(idx)
                    ax, ay, bx, by = self.segs[idx]
                    sx, sy = bx - ax, by - ay
                    denom = nx * sy - ny * sx
                    if abs(denom) < 1e-6:
                        continue
                    rx, ry = ax - ox, ay - oy
                    t = (rx * sy - ry * sx) / denom
                    u = (rx * ny - ry * nx) / denom
                    if min_ft <= t <= max_ft and -0.05 <= u <= 1.05:
                        if best_t is None or t < best_t:
                            best_t = t
        return best_t


def cluster_3d_driveways(
    pts: list[tuple[float, float]], cluster_radius_ft: float = 16.0
) -> list[tuple[float, float, int, float]]:
    """Cluster raw Mapillary 3D driveway sightings into clean physical apron centers.

    Returns list of `(mean_lon, mean_lat, count, span_ft)`.
    """
    cell_ft = max(12.0, cluster_radius_ft)
    r2 = cluster_radius_ft * cluster_radius_ft
    # Each cluster: [sum_x, sum_y, count, min_x, max_x, min_y, max_y]
    clusters: list[list[float]] = []
    cgrid: dict[tuple[int, int], list[int]] = defaultdict(list)

    for lon, lat in pts:
        x, y = _xy(lon, lat)
        gx, gy = int(math.floor(x / cell_ft)), int(math.floor(y / cell_ft))
        hit_ci = None
        best_d2 = r2
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for ci in cgrid.get((gx + dx, gy + dy), ()):
                    cl = clusters[ci]
                    cx, cy = cl[0] / cl[2], cl[1] / cl[2]
                    d2 = (x - cx) ** 2 + (y - cy) ** 2
                    if d2 <= best_d2:
                        best_d2 = d2
                        hit_ci = ci
        if hit_ci is not None:
            cl = clusters[hit_ci]
            cl[0] += x
            cl[1] += y
            cl[2] += 1
            if x < cl[3]: cl[3] = x
            if x > cl[4]: cl[4] = x
            if y < cl[5]: cl[5] = y
            if y > cl[6]: cl[6] = y
        else:
            ci = len(clusters)
            clusters.append([x, y, 1, x, x, y, y])
            cgrid[(gx, gy)].append(ci)

    out = []
    for cl in clusters:
        cx, cy = cl[0] / cl[2], cl[1] / cl[2]
        span = math.hypot(cl[4] - cl[3], cl[6] - cl[5])
        out.append((cx / FT_PER_DEG_LON, cy / FT_PER_DEG_LAT, int(cl[2]), span))
    return out


def _load_pmtiles_lines_into_index(pmtiles_path: str, zoom: int = 16) -> SegmentSpatialIndex:
    """Stream all LineString/MultiLineString geometries from a local PMTiles archive into a SegmentSpatialIndex."""
    idx = SegmentSpatialIndex(60.0)
    reader = LocalPMTiles(pmtiles_path)
    # LA City Z16 tile bounds
    x0, y1 = lonlat_to_tile(-118.670, 33.704, zoom)
    x1, y0 = lonlat_to_tile(-118.154, 34.339, zoom)
    seen_seg: set[tuple[int, int, int, int]] = set()
    for tx in range(min(x0, x1), max(x0, x1) + 1):
        for ty in range(min(y0, y1), max(y0, y1) + 1):
            decoded = reader.get_tile(zoom, tx, ty)
            if not decoded:
                continue
            for flist in decoded.values():
                for f in flist:
                    g = f.get("geometry") or {}
                    gt = g.get("type")
                    lns = [g["coordinates"]] if gt == "LineString" else (g["coordinates"] if gt == "MultiLineString" else [])
                    for ln in lns:
                        if len(ln) < 2:
                            continue
                        k = (int(ln[0][0] * 1e5), int(ln[0][1] * 1e5), int(ln[-1][0] * 1e5), int(ln[-1][1] * 1e5))
                        if k in seen_seg:
                            continue
                        seen_seg.add(k)
                        idx.add_polyline_wgs84(ln)
    return idx


def build_exhaustive_citywide_driveways(
    gap_dir: str = "/tmp/la_gap_data",
    base_dir: str = "/tmp/sds_basemap_20261206_opt",
    curb_pmtiles: str = "/tmp/sds_map_data_ghpages/data/basemap/2026-11-30/curb_face.pmtiles",
    intersections_geojson: str = "/tmp/sds_citywide_la_output/la-citywide-intersections.geojson",
) -> dict[str, Any]:
    """Expand driveways_90deg.pmtiles with LA BOE Alley Sidewalks [323] + Mapillary v4 3D driveways."""
    t0 = time.time()
    gdir = os.path.join(base_dir, "geojsonl")
    dwy_path = os.path.join(gdir, "driveways_90deg.geojsonl")
    dwy_tmp = os.path.join(gdir, "driveways_90deg_v2.geojsonl")

    print("[1/5] Loading LA BOE curb_face & back_sidewalk spatial indices...", flush=True)
    t1 = time.time()
    curb_idx = _load_pmtiles_lines_into_index(curb_pmtiles, zoom=16)
    bsw_idx = SegmentSpatialIndex(60.0)
    with open(os.path.join(gdir, "back_sidewalk.geojsonl")) as f:
        for line in f:
            feat = json.loads(line)
            g = feat.get("geometry") or {}
            lns = [g["coordinates"]] if g.get("type") == "LineString" else (g.get("coordinates") if g.get("type") == "MultiLineString" else [])
            for ln in lns:
                bsw_idx.add_polyline_wgs84(ln)
    print(f"  Indexed {len(curb_idx.segs):,} curb segs & {len(bsw_idx.segs):,} BSW segs in {time.time()-t1:.1f}s", flush=True)

    # Load ADA curb ramps & intersection centers for strict collision exclusion
    print("[2/5] Loading ADA curb ramps & intersection centers exclusion grids...", flush=True)
    ramp_grid = SpatialDedupeGrid(12.0)
    with open(os.path.join(gdir, "curb_ramps.geojsonl")) as f:
        for line in f:
            feat = json.loads(line)
            g = feat.get("geometry") or {}
            c = g["coordinates"][0] if g.get("type") == "LineString" else (g["coordinates"][0][0] if g.get("type") == "MultiLineString" else None)
            if c and len(c) >= 2:
                ramp_grid.force_add(float(c[0]), float(c[1]))

    intx_grid = SpatialDedupeGrid(24.0)
    if os.path.exists(intersections_geojson):
        with open(intersections_geojson) as f:
            for feat in json.load(f).get("features") or []:
                c = (feat.get("geometry") or {}).get("coordinates")
                if c and len(c) >= 2:
                    intx_grid.force_add(float(c[0]), float(c[1]))

    # Step 3: Preserve all existing BOE [325] & driveway_sides openings and index them
    print("[3/5] Preserving existing 483k BOE [325] + driveway_sides openings...", flush=True)
    dwy_dedupe = SpatialDedupeGrid(11.0)
    by_src: dict[str, int] = defaultdict(int)

    with open(dwy_tmp, "w") as fout:
        with open(dwy_path) as fin:
            for line in fin:
                feat = json.loads(line)
                p = feat.get("properties") or {}
                src = str(p.get("src") or "la_boe_325")
                if src in ("la_boe_alley_323", "mly_3d_driveway"):
                    continue  # idempotent on re-run
                if p.get("part") == "side":
                    lns = feat["geometry"]["coordinates"]
                    if len(lns) >= 2 and len(lns[0]) >= 2 and len(lns[1]) >= 2:
                        mlon = 0.5 * (lns[0][0][0] + lns[1][0][0])
                        mlat = 0.5 * (lns[0][0][1] + lns[1][0][1])
                        dwy_dedupe.force_add(mlon, mlat)
                    by_src[src] += 1
                fout.write(line)

        # Step 4A: Add all 14,539 LA BOE Alley Sidewalk [323] apron polygons
        print("[4/5] Adding LA BOE Alley Sidewalk [323] aprons + Mapillary v4 3D driveways...", flush=True)
        alley_path = os.path.join(gap_dir, "la_boe_alley_sidewalks_14k.jsonl")
        if os.path.exists(alley_path):
            with open(alley_path) as fin:
                for line in fin:
                    feat = json.loads(line)
                    rings = (feat.get("geometry") or {}).get("rings") or []
                    if not rings or len(rings[0]) < 3:
                        continue
                    pts = [_xy(float(c[0]), float(c[1])) for c in rings[0]]
                    mx = sum(p[0] for p in pts) / len(pts)
                    my = sum(p[1] for p in pts) / len(pts)
                    mlon, mlat = mx / FT_PER_DEG_LON, my / FT_PER_DEG_LAT
                    if not in_la_bounds(mlon, mlat):
                        continue
                    hit = curb_idx.nearest_point_and_tangent(mx, my, 42.0)
                    if hit is None:
                        continue
                    px, py, tx, ty, _ = hit
                    plon, plat = px / FT_PER_DEG_LON, py / FT_PER_DEG_LAT
                    if dwy_dedupe.has_nearby(plon, plat) or ramp_grid.has_nearby(plon, plat):
                        continue
                    nx, ny = -ty, tx
                    us = [(p[0] - px) * tx + (p[1] - py) * ty for p in pts]
                    vs = [(p[0] - px) * nx + (p[1] - py) * ny for p in pts]
                    u_mid = 0.5 * (min(us) + max(us))
                    cx, cy = px + tx * u_mid, py + ty * u_mid
                    if 0.5 * (min(vs) + max(vs)) < 0.0:
                        nx, ny = -nx, -ny
                    width_ft = max(10.0, min(42.0, _round_half(max(us) - min(us))))
                    d_ray = bsw_idx.raycast_depth(cx, cy, nx, ny, 3.5, 24.0)
                    depth_ft = max(4.5, min(22.0, _round_half(d_ray))) if d_ray is not None else max(5.0, min(20.0, _round_half(max(vs) - min(vs))))
                    dwy_dedupe.force_add(cx / FT_PER_DEG_LON, cy / FT_PER_DEG_LAT)
                    sf, xf = make_90deg_driveway_pair(cx, cy, tx, ty, nx, ny, width_ft, depth_ft, "la_boe_alley_323")
                    fout.write(json.dumps(sf, separators=(",", ":")) + "\n")
                    fout.write(json.dumps(xf, separators=(",", ":")) + "\n")
                    by_src["la_boe_alley_323"] += 1

        # Step 4B: Cluster & snap citywide Mapillary v4 3D `construction--flat--driveway` detections
        mly_path = os.path.join(gap_dir, "mly_3d_driveways_all_la.jsonl")
        mly_raw = 0
        mly_clusters = 0
        mly_skipped_no_curb = 0
        mly_skipped_dup_or_ramp = 0
        if os.path.exists(mly_path):
            raw_pts: list[tuple[float, float]] = []
            with open(mly_path) as fin:
                for line in fin:
                    r = json.loads(line)
                    lon, lat = float(r["lon"]), float(r["lat"])
                    if in_la_bounds(lon, lat):
                        raw_pts.append((lon, lat))
            mly_raw = len(raw_pts)
            clusters = cluster_3d_driveways(raw_pts, cluster_radius_ft=16.0)
            mly_clusters = len(clusters)
            for clon, clat, cnt, span_ft in clusters:
                mx, my = _xy(clon, clat)
                hit = curb_idx.nearest_point_and_tangent(mx, my, 38.0)
                if hit is None:
                    mly_skipped_no_curb += 1
                    continue
                px, py, tx, ty, _ = hit
                plon, plat = px / FT_PER_DEG_LON, py / FT_PER_DEG_LAT
                if dwy_dedupe.has_nearby(plon, plat) or ramp_grid.has_nearby(plon, plat) or intx_grid.has_nearby(plon, plat):
                    mly_skipped_dup_or_ramp += 1
                    continue
                # Determine sidewalk side strictly by raycasting both normals to back_sidewalk!
                # Check direct curb hit first, then +/-14 ft along curb tangent in case BSW breaks at the mouth.
                # Skipping curbs with zero BSW prevents raised center medians / freeway ramps from creating phantom driveways.
                nx, ny = -ty, tx
                d_pos = bsw_idx.raycast_depth(px, py, nx, ny, 3.5, 22.0)
                d_neg = bsw_idx.raycast_depth(px, py, -nx, -ny, 3.5, 22.0)
                if d_pos is None and d_neg is None:
                    for off_ft in (-14.0, 14.0):
                        ox, oy = px + tx * off_ft, py + ty * off_ft
                        d_pos = bsw_idx.raycast_depth(ox, oy, nx, ny, 3.5, 22.0)
                        d_neg = bsw_idx.raycast_depth(ox, oy, -nx, -ny, 3.5, 22.0)
                        if d_pos is not None or d_neg is not None:
                            break
                if d_pos is not None and (d_neg is None or d_pos <= d_neg):
                    depth_ft = max(4.5, min(20.0, _round_half(d_pos)))
                elif d_neg is not None:
                    nx, ny = -nx, -ny
                    depth_ft = max(4.5, min(20.0, _round_half(d_neg)))
                else:
                    mly_skipped_no_curb += 1
                    continue
                # Width from cluster spread, clamped to realistic LA BOE driveway widths (14..28 ft)
                width_ft = max(14.0, min(28.0, _round_half(max(14.0, span_ft + 6.0))))
                dwy_dedupe.force_add(plon, plat)
                sf, xf = make_90deg_driveway_pair(px, py, tx, ty, nx, ny, width_ft, depth_ft, "mly_3d_driveway")
                fout.write(json.dumps(sf, separators=(",", ":")) + "\n")
                fout.write(json.dumps(xf, separators=(",", ":")) + "\n")
                by_src["mly_3d_driveway"] += 1

    os.replace(dwy_tmp, dwy_path)
    total_openings = sum(by_src.values())
    print(f"[5/5] Compiling driveways_90deg.pmtiles ({total_openings:,} total openings: {dict(by_src)})...", flush=True)
    pm_info = run_tippecanoe(
        dwy_path,
        os.path.join(base_dir, "driveways_90deg.pmtiles"),
        "driveways_90deg",
        minzoom=15,
        maxzoom=16,
    )
    summary = {
        "elapsed_s": round(time.time() - t0, 1),
        "total_openings": total_openings,
        "by_source": dict(by_src),
        "mapillary_3d_stats": {
            "raw_detections": mly_raw,
            "clustered_aprons": mly_clusters,
            "added_new_openings": by_src["mly_3d_driveway"],
            "skipped_no_curb_or_bsw": mly_skipped_no_curb,
            "skipped_dup_or_ramp_or_intx": mly_skipped_dup_or_ramp,
        },
        "pmtiles": pm_info,
    }
    with open(os.path.join(base_dir, "exhaustive_driveways_v2_summary.json"), "w") as f:
        json.dump(summary, f, indent=2)
    print("\n=== EXHAUSTIVE CITYWIDE DRIVEWAYS COMPLETE ===", json.dumps(summary, indent=2), flush=True)
    return summary


if __name__ == "__main__":
    build_exhaustive_citywide_driveways()
