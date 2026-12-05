"""Full-corridor real Los Angeles Asset Inventory Proof of Concept for:
  1. Sunset Blvd (Pacific Coast Hwy to Figueroa St / Cesar Chavez Ave)
  2. Westwood Blvd (National Blvd to Le Conte Ave / UCLA)
  3. Cesar Chavez Ave (Figueroa St / Sunset Blvd through Chinatown & Boyle Heights to Indiana St)

Extracts real published LA BOE, NavigateLA, LADOT, and OSM vector tiles from
https://streetdesignstudio.github.io/streetdesign-map-data/ (2026-11-30 snapshot),
applies LADOT CAD Standards (Feb 2005 Plates 8–16), closes back-of-sidewalk corners,
rebuilds driveways straight at 90 degrees between curb and back of sidewalk, snaps curb
ramps to reach the curb line in standard LADOT ramp geometry, and rounds all measurements
to 0.5 or 0.0 ft.
"""
from __future__ import annotations

import json
import math
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any

from .cli import run_pipeline
from .connectors import ingest_municipal_geojson
from .export import export_blocklab_transfer, export_dxf, export_existing_conditions_geojson
from .geo import (
    dist_ft,
    point_to_segment_projection,
    round_half,
    wgs84_to_epsg2229,
)
from .pmtiles_reader import RemotePMTiles, lonlat_to_tile

ROOT = Path(__file__).resolve().parent.parent.parent
MAP_DATA_BASE = "https://streetdesignstudio.github.io/streetdesign-map-data"

CORRIDORS: list[dict[str, Any]] = [
    {
        "slug": "sunset-blvd",
        "name": "Sunset Blvd",
        "limits": "Pacific Coast Hwy to Figueroa St (City of Los Angeles)",
        "name_tokens": ("sunset blvd",),
        "exclude_tokens": ("sunset plaza", "sunset crest", "sunset vale", "sunset ridge", "sunset heights", "old sunset"),
        "bbox": (-118.556, 34.036, -118.237, 34.104),
        "focus_name": "Sunset Blvd & Silver Lake Blvd (Silver Lake)",
        "focus_center": (-118.2735, 34.0872),
        "focus_radius_ft": 320.0,
    },
    {
        "slug": "westwood-blvd",
        "name": "Westwood Blvd",
        "limits": "National Blvd to Le Conte Ave / UCLA (West Los Angeles)",
        "name_tokens": ("westwood blvd",),
        "exclude_tokens": ("westwood plz", "westwood park", "westwood ter"),
        "bbox": (-118.450, 34.027, -118.423, 34.066),
        "focus_name": "Westwood Blvd & Santa Monica Blvd (Westwood)",
        "focus_center": (-118.4408, 34.0485),
        "focus_radius_ft": 340.0,
    },
    {
        "slug": "cesar-chavez-ave",
        "name": "Cesar Chavez Ave",
        "limits": "Figueroa St / Sunset Blvd through Chinatown & Boyle Heights to Indiana St",
        "name_tokens": ("cesar e chavez ave", "cesar chavez ave"),
        "exclude_tokens": ("chavez ravine",),
        "bbox": (-118.248, 34.040, -118.188, 34.064),
        "focus_name": "Cesar Chavez Ave & Soto St (Boyle Heights)",
        "focus_center": (-118.2116, 34.0468),
        "focus_radius_ft": 320.0,
    },
]


def _tiles_in_bbox(bbox: tuple[float, float, float, float], z: int) -> list[tuple[int, int]]:
    min_lon, min_lat, max_lon, max_lat = bbox
    x0, y1 = lonlat_to_tile(min_lon, min_lat, z)
    x1, y0 = lonlat_to_tile(max_lon, max_lat, z)
    return [(x, y) for x in range(min(x0, x1), max(x0, x1) + 1) for y in range(min(y0, y1), max(y0, y1) + 1)]


def _feature_coords_flat(geom: dict[str, Any]) -> list[list[float]]:
    gt = geom.get("type")
    c = geom.get("coordinates")
    if not c:
        return []
    if gt == "Point":
        return [c]
    if gt in ("MultiPoint", "LineString"):
        return list(c)
    if gt in ("MultiLineString", "Polygon"):
        return [pt for part in c for pt in part]
    if gt == "MultiPolygon":
        return [pt for poly in c for ring in poly for pt in ring]
    return []


def _feature_centroid_xy(geom: dict[str, Any]) -> tuple[float, float] | None:
    pts = _feature_coords_flat(geom)
    if not pts:
        return None
    xys = [wgs84_to_epsg2229(p[0], p[1]) for p in pts]
    return (sum(p[0] for p in xys) / len(xys), sum(p[1] for p in xys) / len(xys))


def _min_dist_to_segments_grid(
    pt: tuple[float, float],
    grid: dict[tuple[int, int], list[tuple[tuple[float, float], tuple[float, float]]]],
    cell_ft: float = 300.0,
) -> float:
    gx, gy = int(math.floor(pt[0] / cell_ft)), int(math.floor(pt[1] / cell_ft))
    best = 1e9
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for a, b in grid.get((gx + dx, gy + dy), ()):
                _, d, _ = point_to_segment_projection(pt, a, b)
                if d < best:
                    best = d
    return best


def _build_segment_grid(
    segments: list[tuple[tuple[float, float], tuple[float, float]]],
    cell_ft: float = 300.0,
) -> dict[tuple[int, int], list[tuple[tuple[float, float], tuple[float, float]]]]:
    grid: dict[tuple[int, int], list[tuple[tuple[float, float], tuple[float, float]]]] = {}
    for a, b in segments:
        x0 = int(math.floor(min(a[0], b[0]) / cell_ft))
        x1 = int(math.floor(max(a[0], b[0]) / cell_ft))
        y0 = int(math.floor(min(a[1], b[1]) / cell_ft))
        y1 = int(math.floor(max(a[1], b[1]) / cell_ft))
        for gx in range(x0, x1 + 1):
            for gy in range(y0, y1 + 1):
                grid.setdefault((gx, gy), []).append((a, b))
    return grid


def _fetch_tiles_parallel(pm: RemotePMTiles, z: int, tiles: list[tuple[int, int]], layer_name: str) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []

    def worker(xy: tuple[int, int]) -> list[dict[str, Any]]:
        try:
            data = pm.get_tile(z, xy[0], xy[1])
            return data.get(layer_name, [])
        except Exception:
            return []

    with ThreadPoolExecutor(max_workers=8) as pool:
        for batch in pool.map(worker, tiles):
            out.extend(batch)
    return out


def _matches_corridor_name(full_name: str, cfg: dict[str, Any]) -> bool:
    low = full_name.strip().lower()
    if any(ex in low for ex in cfg["exclude_tokens"]):
        return False
    return any(tok in low for tok in cfg["name_tokens"])


def _extract_corridor_centerlines(
    cfg: dict[str, Any],
    cl_north: RemotePMTiles,
    cl_south: RemotePMTiles,
) -> tuple[list[dict[str, Any]], list[tuple[tuple[float, float], tuple[float, float]]], float]:
    tiles = _tiles_in_bbox(cfg["bbox"], 14)
    raw: list[dict[str, Any]] = []
    if cfg["bbox"][3] >= 34.085:
        raw.extend(_fetch_tiles_parallel(cl_north, 14, tiles, "county_street_centerlines"))
    if cfg["bbox"][1] <= 34.095:
        raw.extend(_fetch_tiles_parallel(cl_south, 14, tiles, "county_street_centerlines"))

    seen: set[str] = set()
    matched: list[dict[str, Any]] = []
    segs_xy: list[tuple[tuple[float, float], tuple[float, float]]] = []
    total_len_ft = 0.0

    for f in raw:
        props = f.get("properties") or {}
        fname = str(props.get("FullName") or "")
        if not _matches_corridor_name(fname, cfg):
            continue
        fid = str(props.get("id") or props.get("OBJECTID") or "")
        if fid and fid in seen:
            continue
        if fid:
            seen.add(fid)
        g = f.get("geometry") or {}
        if g.get("type") == "LineString" and len(g.get("coordinates", [])) >= 2:
            pts_xy = [wgs84_to_epsg2229(c[0], c[1]) for c in g["coordinates"]]
            for i in range(len(pts_xy) - 1):
                d = dist_ft(pts_xy[i], pts_xy[i + 1])
                if d > 0.5:
                    segs_xy.append((pts_xy[i], pts_xy[i + 1]))
                    total_len_ft += d
            matched.append(f)
        elif g.get("type") == "MultiLineString":
            for part in g.get("coordinates", []):
                if len(part) >= 2:
                    pts_xy = [wgs84_to_epsg2229(c[0], c[1]) for c in part]
                    for i in range(len(pts_xy) - 1):
                        d = dist_ft(pts_xy[i], pts_xy[i + 1])
                        if d > 0.5:
                            segs_xy.append((pts_xy[i], pts_xy[i + 1]))
                            total_len_ft += d
            matched.append(f)

    return matched, segs_xy, total_len_ft


def _corridor_tiles_from_centerlines(centerline_feats: list[dict[str, Any]], z: int) -> list[tuple[int, int]]:
    tset: set[tuple[int, int]] = set()
    for f in centerline_feats:
        for lon, lat in _feature_coords_flat(f["geometry"]):
            tx, ty = lonlat_to_tile(lon, lat, z)
            tset.add((tx, ty))
    return sorted(tset)


def _min_feature_dist_to_grid(
    geom: dict[str, Any],
    seg_grid: dict[tuple[int, int], list[tuple[tuple[float, float], tuple[float, float]]]],
) -> tuple[float, tuple[float, float] | None]:
    pts = _feature_coords_flat(geom)
    if not pts:
        return 1e9, None
    # Sample vertices (stride for very dense curves) so long block-wrapping curbs along the corridor match accurately
    step = max(1, len(pts) // 24)
    best_d = 1e9
    best_xy: tuple[float, float] | None = None
    for i in range(0, len(pts), step):
        xy = wgs84_to_epsg2229(pts[i][0], pts[i][1])
        d = _min_dist_to_segments_grid(xy, seg_grid)
        if d < best_d:
            best_d = d
            best_xy = xy
    if len(pts) > 1:
        xy = wgs84_to_epsg2229(pts[-1][0], pts[-1][1])
        d = _min_dist_to_segments_grid(xy, seg_grid)
        if d < best_d:
            best_d = d
            best_xy = xy
    return best_d, best_xy


def _dedup_by_key_and_corridor(
    feats: list[dict[str, Any]],
    seg_grid: dict[tuple[int, int], list[tuple[tuple[float, float], tuple[float, float]]]],
    *,
    max_dist_ft: float,
    key_fields: tuple[str, ...],
) -> list[dict[str, Any]]:
    seen: set[str] = set()
    kept: list[dict[str, Any]] = []
    for f in feats:
        props = f.get("properties") or {}
        geom = f.get("geometry") or {}
        d_min, near_xy = _min_feature_dist_to_grid(geom, seg_grid)
        if near_xy is None or d_min > max_dist_ft:
            continue
        key = ""
        for kf in key_fields:
            if props.get(kf) not in (None, ""):
                key = f"{kf}:{props[kf]}"
                break
        if not key:
            key = f"xy:{int(round(near_xy[0] / 3.0))}_{int(round(near_xy[1] / 3.0))}"
        if key in seen:
            continue
        seen.add(key)
        kept.append(f)
    return kept


def _clip_segment_to_box(
    a: tuple[float, float],
    b: tuple[float, float],
    xmin: float,
    ymin: float,
    xmax: float,
    ymax: float,
) -> tuple[tuple[float, float], tuple[float, float]] | None:
    """Exact Liang-Barsky clip of finite segment [a, b] against axis-aligned box."""
    x0, y0 = a
    dx, dy = b[0] - x0, b[1] - y0
    t0, t1 = 0.0, 1.0
    for p, q in ((-dx, x0 - xmin), (dx, xmax - x0), (-dy, y0 - ymin), (dy, ymax - y0)):
        if abs(p) < 1e-12:
            if q < 0.0:
                return None
        else:
            r = q / p
            if p < 0.0:
                if r > t1:
                    return None
                if r > t0:
                    t0 = r
            else:
                if r < t0:
                    return None
                if r < t1:
                    t1 = r
    return ((x0 + t0 * dx, y0 + t0 * dy), (x0 + t1 * dx, y0 + t1 * dy))


def _clip_line_to_radius(coords: list[list[float]], focus_xy: tuple[float, float], radius_ft: float) -> list[list[list[float]]]:
    """Clip polyline cleanly against square focus box [-radius_ft, +radius_ft] via Liang-Barsky,
    preserving long straight curbs and back-of-sidewalk segments whose endpoints lie outside the box."""
    from .geo import epsg2229_to_wgs84

    fx, fy = focus_xy
    xmin, ymin, xmax, ymax = fx - radius_ft, fy - radius_ft, fx + radius_ft, fy + radius_ft
    xys = [wgs84_to_epsg2229(c[0], c[1]) for c in coords]
    runs_xy: list[list[tuple[float, float]]] = []
    cur: list[tuple[float, float]] = []
    for i in range(len(xys) - 1):
        clipped = _clip_segment_to_box(xys[i], xys[i + 1], xmin, ymin, xmax, ymax)
        if clipped is None:
            if len(cur) >= 2:
                runs_xy.append(cur)
            cur = []
            continue
        p0, p1 = clipped
        if not cur:
            cur = [p0, p1]
        elif dist_ft(cur[-1], p0) <= 0.15:
            cur.append(p1)
        else:
            if len(cur) >= 2:
                runs_xy.append(cur)
            cur = [p0, p1]
    if len(cur) >= 2:
        runs_xy.append(cur)
    out: list[list[list[float]]] = []
    for run in runs_xy:
        ll = [[round(lon, 7), round(lat, 7)] for lon, lat in (epsg2229_to_wgs84(px, py) for px, py in run)]
        out.append(ll)
    return out


def _filter_near_focus(feats: list[dict[str, Any]], focus_xy: tuple[float, float], radius_ft: float) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    for f in feats:
        g = f["geometry"]
        gt = g["type"]
        if gt == "Point":
            xy = wgs84_to_epsg2229(g["coordinates"][0], g["coordinates"][1])
            if abs(xy[0] - focus_xy[0]) <= radius_ft and abs(xy[1] - focus_xy[1]) <= radius_ft:
                out.append(f)
        elif gt == "LineString":
            runs = _clip_line_to_radius(g["coordinates"], focus_xy, radius_ft)
            for idx, r in enumerate(runs):
                nf = dict(f)
                nf["id"] = f"{f.get('id', 'l')}-{idx}"
                nf["geometry"] = {"type": "LineString", "coordinates": r}
                out.append(nf)
        elif gt == "MultiLineString":
            kept_parts: list[list[list[float]]] = []
            for part in g["coordinates"]:
                kept_parts.extend(_clip_line_to_radius(part, focus_xy, radius_ft))
            if kept_parts:
                nf = dict(f)
                nf["geometry"] = {"type": "LineString", "coordinates": kept_parts[0]} if len(kept_parts) == 1 else {"type": "MultiLineString", "coordinates": kept_parts}
                out.append(nf)
        else:
            ctr = _feature_centroid_xy(g)
            if ctr is not None and abs(ctr[0] - focus_xy[0]) <= radius_ft and abs(ctr[1] - focus_xy[1]) <= radius_ft:
                out.append(f)
    return out


def _flatten_linestrings(feats: list[dict[str, Any]], extra_props: dict[str, Any] | None = None) -> list[dict[str, Any]]:
    """Split MultiLineString features into individual LineStrings for pipeline ingestion."""
    out: list[dict[str, Any]] = []
    for idx, f in enumerate(feats):
        g = f["geometry"]
        props = dict(f.get("properties") or {})
        if extra_props:
            props.update(extra_props)
        if g["type"] == "LineString" and len(g["coordinates"]) >= 2:
            out.append({"type": "Feature", "id": f"{props.get('id', idx)}", "properties": props, "geometry": g})
        elif g["type"] == "MultiLineString":
            for pi, part in enumerate(g["coordinates"]):
                if len(part) >= 2:
                    out.append({
                        "type": "Feature",
                        "id": f"{props.get('id', idx)}-{pi}",
                        "properties": dict(props),
                        "geometry": {"type": "LineString", "coordinates": part},
                    })
    return out


def _driveways_as_center_features(dwy_feats: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Convert raw LA BOE driveway_sides (bowtie/oriented-box pairs) into single driveway records
    with measured opening width so _recreate_driveways() rebuilds them cleanly at 90 degrees."""
    out: list[dict[str, Any]] = []
    for idx, f in enumerate(dwy_feats):
        pts = _feature_coords_flat(f["geometry"])
        if len(pts) < 2:
            continue
        xys = [wgs84_to_epsg2229(p[0], p[1]) for p in pts]
        xs = [p[0] for p in xys]
        ys = [p[1] for p in xys]
        span = max(max(xs) - min(xs), max(ys) - min(ys))
        width_ft = max(10.0, min(32.0, round_half(span if span >= 8.0 else 16.0)))
        props = dict(f.get("properties") or {})
        props.update({"subtype": "driveway", "is_driveway": True, "width_ft": width_ft})
        # Use two representative points from the raw feature
        out.append({
            "type": "Feature",
            "id": str(props.get("feature_id") or props.get("id") or f"dwy-{idx}"),
            "properties": props,
            "geometry": {"type": "LineString", "coordinates": [pts[0], pts[-1]]},
        })
    return out


def generate_la_corridors_poc(out_root: Path | None = None) -> dict[str, Any]:
    out_root = out_root or (ROOT / "public/poc")

    # Open published LA PMTiles archives once
    cl_north = RemotePMTiles(f"{MAP_DATA_BASE}/data/basemap/2026-11-30/county_street_centerlines_north.pmtiles")
    cl_south = RemotePMTiles(f"{MAP_DATA_BASE}/data/basemap/2026-11-30/county_street_centerlines_south.pmtiles")
    pm_curb = RemotePMTiles(f"{MAP_DATA_BASE}/data/basemap/2026-11-30/curb_face.pmtiles")
    pm_sw = RemotePMTiles(f"{MAP_DATA_BASE}/data/basemap/2026-11-30/back_sidewalk.pmtiles")
    pm_dwy = RemotePMTiles(f"{MAP_DATA_BASE}/data/basemap/2026-11-30/driveway_sides.pmtiles")
    pm_ramp = RemotePMTiles(f"{MAP_DATA_BASE}/data/basemap/2026-11-30/ramp_inventory.pmtiles")
    pm_sig = RemotePMTiles(f"{MAP_DATA_BASE}/data/layers/ladot_signals.pmtiles")
    pm_stop = RemotePMTiles(f"{MAP_DATA_BASE}/data/layers/ladot_stop_yield.pmtiles")
    pm_osm = RemotePMTiles(f"{MAP_DATA_BASE}/data/layers/osm_control.pmtiles")

    index_entries: list[dict[str, Any]] = []

    for cfg in CORRIDORS:
        print(f"Extracting full LA corridor: {cfg['name']} ...")
        cl_feats, cl_segs_xy, total_len_ft = _extract_corridor_centerlines(cfg, cl_north, cl_south)
        seg_grid = _build_segment_grid(cl_segs_xy, cell_ft=300.0)
        corridor_miles = round_half(total_len_ft / 5280.0)

        tiles_z16 = _corridor_tiles_from_centerlines(cl_feats, 16)
        tiles_z14 = _corridor_tiles_from_centerlines(cl_feats, 14)
        print(f"  {cfg['name']}: {len(cl_feats)} centerline segments (~{corridor_miles:.1f} mi), {len(tiles_z16)} Z16 tiles")

        # Pull real corridor assets across EVERY tile along the full corridor
        raw_curbs = _fetch_tiles_parallel(pm_curb, 16, tiles_z16, "curb_face")
        raw_sw = _fetch_tiles_parallel(pm_sw, 16, tiles_z16, "back_sidewalk")
        raw_dwy = _fetch_tiles_parallel(pm_dwy, 16, tiles_z16, "driveway_sides")
        raw_ramps = _fetch_tiles_parallel(pm_ramp, 16, tiles_z16, "ramp_inventory")
        raw_sigs = _fetch_tiles_parallel(pm_sig, min(14, pm_sig.max_zoom), tiles_z14, "ladot_signals")
        raw_stops = _fetch_tiles_parallel(pm_stop, min(14, pm_stop.max_zoom), tiles_z14, "ladot_stop_yield")
        raw_osm = _fetch_tiles_parallel(pm_osm, min(14, pm_osm.max_zoom), tiles_z14, "osm_control")

        curbs = _dedup_by_key_and_corridor(raw_curbs, seg_grid, max_dist_ft=95.0, key_fields=("cad_id", "src_id", "id"))
        sidewalks = _dedup_by_key_and_corridor(raw_sw, seg_grid, max_dist_ft=110.0, key_fields=("cad_id", "src_id", "id"))
        driveways = _dedup_by_key_and_corridor(raw_dwy, seg_grid, max_dist_ft=105.0, key_fields=("feature_id", "id"))
        ramps_all = _dedup_by_key_and_corridor(raw_ramps, seg_grid, max_dist_ft=100.0, key_fields=("asset_id", "src_oid", "id"))
        ramps_present = [r for r in ramps_all if str((r.get("properties") or {}).get("has_ramp", "Yes")).lower() != "no"]
        ramps_missing = [r for r in ramps_all if str((r.get("properties") or {}).get("has_ramp", "Yes")).lower() == "no"]
        signals = _dedup_by_key_and_corridor(raw_sigs, seg_grid, max_dist_ft=110.0, key_fields=("sid", "src_id", "id"))
        stops = _dedup_by_key_and_corridor(raw_stops, seg_grid, max_dist_ft=110.0, key_fields=("oid", "src_id", "id"))
        osm_ctrl = _dedup_by_key_and_corridor(raw_osm, seg_grid, max_dist_ft=100.0, key_fields=("id",))

        # Pick focus intersection near cfg["focus_center"] (snap to closest real LADOT signal if within 800 ft)
        fx, fy = wgs84_to_epsg2229(cfg["focus_center"][0], cfg["focus_center"][1])
        focus_signal_name = cfg["focus_name"]
        if signals:
            best_sig = min(
                signals,
                key=lambda s: dist_ft(_feature_centroid_xy(s["geometry"]) or (0.0, 0.0), (fx, fy)),
            )
            sc = _feature_centroid_xy(best_sig["geometry"])
            if sc and dist_ft(sc, (fx, fy)) <= 450.0:
                fx, fy = sc
                if best_sig["properties"].get("name"):
                    focus_signal_name = f"{cfg['name']} — {best_sig['properties']['name']}"

        # Fetch complete 3x3 Z16 tile ring around the focus intersection so all 4 quadrants
        # (including cross-street legs, corners, driveways, and ramps) are captured cleanly.
        from .geo import epsg2229_to_wgs84
        flon, flat = epsg2229_to_wgs84(fx, fy)
        ftx, fty = lonlat_to_tile(flon, flat, 16)
        focus_tiles = [(ftx + dx, fty + dy) for dx in (-1, 0, 1) for dy in (-1, 0, 1)]
        r_ft = float(cfg["focus_radius_ft"])

        def dedup_focus(feats: list[dict[str, Any]], keys: tuple[str, ...]) -> list[dict[str, Any]]:
            seen_f: set[str] = set()
            out_f: list[dict[str, Any]] = []
            for f in _filter_near_focus(feats, (fx, fy), r_ft):
                pr = f.get("properties") or {}
                k = ""
                for kf in keys:
                    if pr.get(kf) not in (None, ""):
                        k = f"{kf}:{pr[kf]}"
                        break
                if not k:
                    c = _feature_centroid_xy(f["geometry"])
                    k = f"xy:{int(round(c[0]))}_{int(round(c[1]))}" if c else str(len(seen_f))
                if k not in seen_f:
                    seen_f.add(k)
                    out_f.append(f)
            return out_f

        f_curbs = dedup_focus(_fetch_tiles_parallel(pm_curb, 16, focus_tiles, "curb_face"), ("cad_id", "src_id", "id"))
        f_sw = dedup_focus(_fetch_tiles_parallel(pm_sw, 16, focus_tiles, "back_sidewalk"), ("cad_id", "src_id", "id"))
        f_dwy = dedup_focus(_fetch_tiles_parallel(pm_dwy, 16, focus_tiles, "driveway_sides"), ("feature_id", "id"))
        f_ramps_all = dedup_focus(_fetch_tiles_parallel(pm_ramp, 16, focus_tiles, "ramp_inventory"), ("asset_id", "src_oid", "id"))
        f_ramps = [r for r in f_ramps_all if str((r.get("properties") or {}).get("has_ramp", "Yes")).lower() != "no"]
        f_sigs = _filter_near_focus(signals, (fx, fy), r_ft)
        f_stops = _filter_near_focus(stops, (fx, fy), r_ft)

        # Build pipeline input bundle for the REAL focus intersection block
        dwy_clean_in = _driveways_as_center_features(f_dwy)
        curb_lines_in = _flatten_linestrings(f_curbs) + dwy_clean_in
        sw_lines_in = _flatten_linestrings(f_sw, {"presence_state": "present"})
        ramp_pts_in = [
            {
                "type": "Feature",
                "id": str((r.get("properties") or {}).get("asset_id") or i),
                "properties": {"has_ramp": "Yes", "width_ft": 4.0},
                "geometry": {"type": "Point", "coordinates": _feature_coords_flat(r["geometry"])[0]},
            }
            for i, r in enumerate(f_ramps)
            if _feature_coords_flat(r["geometry"])
        ]
        sig_pts_in = [
            {
                "type": "Feature",
                "id": str((s.get("properties") or {}).get("sid") or i),
                "properties": {"intersection": (s.get("properties") or {}).get("name", "")},
                "geometry": {"type": "Point", "coordinates": _feature_coords_flat(s["geometry"])[0]},
            }
            for i, s in enumerate(f_sigs)
            if _feature_coords_flat(s["geometry"])
        ]
        sign_pts_in = [
            {
                "type": "Feature",
                "id": str((st.get("properties") or {}).get("oid") or i),
                "properties": {
                    "mutcd_code": "R1-2" if "yield" in str((st.get("properties") or {}).get("control", "")).lower() else "R1-1",
                    "control": (st.get("properties") or {}).get("control", "Stop"),
                    "faces": (st.get("properties") or {}).get("faces", ""),
                    "street": (st.get("properties") or {}).get("street", ""),
                },
                "geometry": {"type": "Point", "coordinates": _feature_coords_flat(st["geometry"])[0]},
            }
            for i, st in enumerate(f_stops)
            if _feature_coords_flat(st["geometry"])
        ]

        bundle = {
            "municipal_gis": [
                {"asset_type": "curb", "source_name": "LA BOE Mapped Curbs & Driveways (2026-11-30)", "capture_date": "2026-11-30",
                 "geojson": {"type": "FeatureCollection", "features": curb_lines_in}},
                {"asset_type": "sidewalk", "source_name": "LA BOE Back of Sidewalk (2026-11-30)", "capture_date": "2026-11-30",
                 "geojson": {"type": "FeatureCollection", "features": sw_lines_in}},
                {"asset_type": "curb_ramp", "source_name": "NavigateLA Access Ramp Inventory (2026-11-30)", "capture_date": "2026-11-30",
                 "geojson": {"type": "FeatureCollection", "features": ramp_pts_in}},
                {"asset_type": "traffic_signal_pole", "source_name": "LADOT Traffic Signals (2026-11-29)", "capture_date": "2026-11-29",
                 "geojson": {"type": "FeatureCollection", "features": sig_pts_in}},
                {"asset_type": "mutcd_sign", "source_name": "LADOT Stop & Yield Signs (2026-11-29)", "capture_date": "2026-11-29",
                 "geojson": {"type": "FeatureCollection", "features": sign_pts_in}},
            ],
        }

        result = run_pipeline(bundle, title=focus_signal_name)

        # Raw observations geojson for before/after overlay on the REAL LA focus intersection
        raw_overlay_feats: list[dict[str, Any]] = []
        for tag, flist, atype in [
            ("LA BOE Raw Curb Face", f_curbs, "curb"),
            ("LA BOE Raw Back of Sidewalk", f_sw, "sidewalk"),
            ("LA BOE Raw Driveway Symbol", f_dwy, "curb"),
            ("NavigateLA Raw Ramp Point", f_ramps, "curb_ramp"),
            ("LADOT Signal Record", f_sigs, "traffic_signal_pole"),
            ("LADOT Stop/Yield Record", f_stops, "mutcd_sign"),
        ]:
            for idx, f in enumerate(flist):
                raw_overlay_feats.append({
                    "type": "Feature",
                    "id": f"raw-{atype}-{idx}",
                    "geometry": f["geometry"],
                    "properties": {
                        "asset_type": atype,
                        "source_name": tag,
                        "source_system": "municipal_gis",
                        "attributes": f.get("properties") or {},
                    },
                })

        # Write corridor deliverables
        cdir = out_root / cfg["slug"]
        cdir.mkdir(parents=True, exist_ok=True)

        action_counts = Counter()
        for a in result["assets"]:
            for act in (a.get("normalized") or {}).get("actions", []):
                action_counts[act] += 1

        # Compact full-corridor GeoJSON (centerline + all real signals + all real stop/yield signs)
        overview_feats: list[dict[str, Any]] = []
        for f in cl_feats:
            overview_feats.append({
                "type": "Feature",
                "geometry": f["geometry"],
                "properties": {"kind": "centerline", "street": (f.get("properties") or {}).get("FullName", cfg["name"])},
            })
        for s in signals:
            overview_feats.append({
                "type": "Feature",
                "geometry": s["geometry"],
                "properties": {"kind": "ladot_signal", "name": (s.get("properties") or {}).get("name", ""), "sid": (s.get("properties") or {}).get("sid")},
            })
        for st in stops:
            overview_feats.append({
                "type": "Feature",
                "geometry": st["geometry"],
                "properties": {"kind": "ladot_stop_yield", "control": (st.get("properties") or {}).get("control", ""), "street": (st.get("properties") or {}).get("street", "")},
            })

        signal_intersections = sorted({str((s.get("properties") or {}).get("name") or "").strip() for s in signals if (s.get("properties") or {}).get("name")})

        qa_summary = {
            "slug": cfg["slug"],
            "corridor": cfg["name"],
            "limits": cfg["limits"],
            "corridor_length_miles": corridor_miles,
            "focus_intersection": focus_signal_name,
            "data_source": "Published LA BOE, NavigateLA, LADOT & OSM map archives (2026-11-30 snapshot)",
            "cad_standard": "LADOT CAD Standards (Feb 2005 Plates 8–16) · 0.5 ft rounding",
            "full_corridor_counts": {
                "centerline_segments": len(cl_feats),
                "curb_lines": len(curbs),
                "back_of_sidewalk_lines": len(sidewalks),
                "driveways": len(driveways),
                "curb_ramps_present": len(ramps_present),
                "curb_ramps_missing_flagged": len(ramps_missing),
                "ladot_traffic_signals": len(signals),
                "ladot_stop_yield_signs": len(stops),
                "osm_control_points": len(osm_ctrl),
                "total_real_assets": len(curbs) + len(sidewalks) + len(driveways) + len(ramps_all) + len(signals) + len(stops) + len(osm_ctrl),
            },
            "focus_intersection_qa": {
                "raw_observation_count": len(raw_overlay_feats),
                "normalized_asset_count": len(result["assets"]),
                "back_of_sidewalk_corners_closed": action_counts.get("back_of_sidewalk_corner_closed", 0),
                "driveways_rebuilt_90deg": action_counts.get("driveway_rebuilt_90deg_curb_to_sidewalk", 0),
                "curb_ramps_snapped_to_curb": action_counts.get("curb_ramp_snapped_to_curb_line", 0),
                "curb_returns_fitted": action_counts.get("circular_arc_return_fitted", 0),
                "actions": dict(sorted(action_counts.items())),
            },
            "signalized_intersections_sample": signal_intersections[:25],
            "signalized_intersections_total": len(signal_intersections),
            "tiles_processed_z16": len(tiles_z16),
        }

        (cdir / "raw-observations.geojson").write_text(
            json.dumps({"type": "FeatureCollection", "feature_count": len(raw_overlay_feats), "features": raw_overlay_feats}, separators=(",", ":")),
            encoding="utf-8",
        )
        (cdir / "existing-conditions.geojson").write_text(
            json.dumps(result["geojson"], separators=(",", ":")),
            encoding="utf-8",
        )
        (cdir / "existing-conditions.dxf").write_text(result["dxf"], encoding="utf-8")
        (cdir / "blocklab-transfer.json").write_text(
            json.dumps(result["blocklab"], separators=(",", ":")),
            encoding="utf-8",
        )
        (cdir / "corridor-overview.geojson").write_text(
            json.dumps({"type": "FeatureCollection", "corridor": cfg["name"], "feature_count": len(overview_feats), "features": overview_feats}, separators=(",", ":")),
            encoding="utf-8",
        )
        (cdir / "qa-report.json").write_text(json.dumps(qa_summary, indent=2), encoding="utf-8")

        index_entries.append(qa_summary)
        fc = qa_summary["full_corridor_counts"]
        fq = qa_summary["focus_intersection_qa"]
        print(
            f"  DONE {cfg['name']}: {corridor_miles:.1f} mi | {fc['total_real_assets']:,} real assets "
            f"(curbs={fc['curb_lines']}, sw={fc['back_of_sidewalk_lines']}, dwy={fc['driveways']}, "
            f"ramps={fc['curb_ramps_present']}+{fc['curb_ramps_missing_flagged']} missing, sigs={fc['ladot_traffic_signals']}, signs={fc['ladot_stop_yield_signs']}) | "
            f"focus rebuilt: {fq['driveways_rebuilt_90deg']} driveways @ 90deg, {fq['curb_ramps_snapped_to_curb']} ramps to curb, {fq['back_of_sidewalk_corners_closed']} sw corners"
        )

    manifest = {
        "corridors": index_entries,
        "cad_standard": "LADOT Drafting Standards for Striping and Signal Plans (Feb 2005, Plates 8–16)",
        "global_rounding_ft": 0.5,
    }
    (out_root / "corridors-index.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    return manifest


if __name__ == "__main__":
    generate_la_corridors_poc()
