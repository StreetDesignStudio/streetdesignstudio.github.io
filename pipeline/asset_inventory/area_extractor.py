"""Reusable Any-Selection Map Extractor (Weighted GIS + Mapillary 3D CV + Z20 Road-Frame Aerial CV).

Runs the full 28-invariant LADOT/LA BOE control classification, lane configuration fusion,
and CAD extraction pipeline on ANY Southern California bounding box selection `[west, south, east, north]`,
and automatically feeds verified results back into the canonical Main Map Database
(`public/data/map-extracted-db/`).

CLI example:
    python3 -m pipeline.asset_inventory.area_extractor \
        --bbox -118.2945,34.0600,-118.2885,34.0640 \
        --name "Wilshire & Vermont"
"""
from __future__ import annotations

import argparse
import json
import math
import re
from collections import Counter
from pathlib import Path
from typing import Any

from .aerial_cv import extract_aerial_cv_assets, extract_intersection_legs
from .corridor_priors import (
    CONTROL_SOURCE_WEIGHTS,
    LANE_SOURCE_WEIGHTS,
    build_leg_lane_prior,
    classify_intersection_control,
    fuse_leg_lane_config,
)
from .geo import bearing_deg, dist_ft, epsg2229_to_wgs84, point_to_segment_projection, round_half, wgs84_to_epsg2229
from .la_corridors_poc import (
    MAP_DATA_BASE,
    _build_point_grid,
    _build_segment_grid,
    _dedup_aerial_markings,
    _dedup_by_key_and_corridor,
    _dedup_driveways_complete,
    _driveways_as_center_features,
    _feature_coords_flat,
    _fetch_tiles_parallel,
    _query_point_grid,
    _ribbon_linestrings,
    _tiles_in_bbox,
)
from .map_database import DEFAULT_DB_ROOT, upsert_extraction_into_db
from .mapillary_cv import fetch_mapillary_corridor_features
from .pmtiles_reader import RemotePMTiles
from .cli import run_pipeline
from .topology_audit import audit_geojson

ROOT = Path(__file__).resolve().parent.parent.parent
MAX_AREA_SQ_MI = 2.0


def _street_review(result: dict[str, Any], features: int) -> dict[str, Any]:
    """Do not treat an API success, even one with photos, as completed field review."""
    checked = result.get("available", False)
    photos = result.get("photo_count", 0) if checked else None
    if not checked:
        status = "STREET_LEVEL_UNCHECKED"
        limitation = result.get("reason") or "Mapillary check disabled"
    elif not photos:
        status = "PARTIAL_NO_STREET_LEVEL_IMAGERY"
        limitation = "No photos matched the corridor. Check other sources or visit the site."
    else:
        status = "PENDING_STREET_LEVEL_REVIEW"
        limitation = "Check capture dates, viewing angles and missing approaches before accepting assets."
    return {
        "mapillary_status": result.get("status", "disabled"),
        "mapillary_photos": photos,
        "mapillary_3d_cv_features": features if checked else None,
        "mapillary_provider_images": result.get("provider_images"),
        "mapillary_provider_features": result.get("provider_features"),
        "mapillary_dated_photos": result.get("dated_photos"),
        "mapillary_first_photo_date": result.get("first_photo_date"),
        "mapillary_last_photo_date": result.get("last_photo_date"),
        "street_level_imagery_available": bool(photos) if checked else None,
        "collection_completeness_honest_status": status,
        "known_source_limitations": [limitation],
    }


def slugify_area_name(name: str, bbox: tuple[float, float, float, float]) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", str(name or "").strip().lower()).strip("-")
    if not base:
        cx = 0.5 * (bbox[0] + bbox[2])
        cy = 0.5 * (bbox[1] + bbox[3])
        base = f"area-{cy:.4f}-{abs(cx):.4f}".replace(".", "_")
    return f"sel-{base[:48]}"


def validate_selection_bbox(bbox: tuple[float, float, float, float]) -> dict[str, float]:
    w, s, e, n = (float(bbox[0]), float(bbox[1]), float(bbox[2]), float(bbox[3]))
    if not (math.isfinite(w) and math.isfinite(s) and math.isfinite(e) and math.isfinite(n)):
        raise ValueError("Bounding box coordinates must be finite numbers.")
    if e <= w or n <= s:
        raise ValueError(f"Invalid bounding box (east must exceed west and north must exceed south): {bbox}")
    p0 = wgs84_to_epsg2229(w, s)
    p1 = wgs84_to_epsg2229(e, n)
    width_ft = abs(p1[0] - p0[0])
    height_ft = abs(p1[1] - p0[1])
    area_sq_mi = (width_ft * height_ft) / (5280.0 * 5280.0)
    if area_sq_mi > MAX_AREA_SQ_MI:
        raise ValueError(
            f"Selection area ({area_sq_mi:.3f} sq mi) exceeds {MAX_AREA_SQ_MI:.1f} sq mi limit. Select a smaller area."
        )
    if width_ft < 60.0 or height_ft < 60.0:
        raise ValueError("Selection area is too narrow (< 60 ft). Select at least one intersection.")
    return {
        "width_ft": round_half(width_ft),
        "height_ft": round_half(height_ft),
        "area_sq_mi": round(area_sq_mi, 4),
    }


def _in_bbox_pt(lon: float, lat: float, bbox: tuple[float, float, float, float], pad_deg: float = 0.0) -> bool:
    return (bbox[0] - pad_deg) <= lon <= (bbox[2] + pad_deg) and (bbox[1] - pad_deg) <= lat <= (bbox[3] + pad_deg)


def _in_bbox_feat(feat: dict[str, Any], bbox: tuple[float, float, float, float], pad_deg: float = 0.0) -> bool:
    pts = _feature_coords_flat(feat.get("geometry") or {})
    return any(_in_bbox_pt(lon, lat, bbox, pad_deg) for lon, lat in pts)


def _lines_to_segments_xy(feats: list[dict[str, Any]]) -> list[tuple[tuple[float, float], tuple[float, float]]]:
    segs: list[tuple[tuple[float, float], tuple[float, float]]] = []
    for f in feats:
        g = f.get("geometry") or {}
        lines = [g["coordinates"]] if g.get("type") == "LineString" else (g.get("coordinates") or [] if g.get("type") == "MultiLineString" else [])
        for line in lines:
            if len(line) < 2:
                continue
            pts_xy = [wgs84_to_epsg2229(p[0], p[1]) for p in line]
            for i in range(len(pts_xy) - 1):
                if dist_ft(pts_xy[i], pts_xy[i + 1]) >= 0.5:
                    segs.append((pts_xy[i], pts_xy[i + 1]))
    return segs


def _dominant_bearing_at(xy: tuple[float, float], cl_meta: list[tuple[tuple[float, float], tuple[float, float], str, str]]) -> float | None:
    """Estimate primary arterial bearing at an intersection using CAMS street class + proximity."""
    best = None
    best_score = -1e9
    for a, b, _fn, ct in cl_meta:
        _, d, _ = point_to_segment_projection(xy, a, b)
        if d > 95.0:
            continue
        low = ct.lower()
        rank = 3 if any(k in low for k in ("major", "primary", "highway", "boulevard", "arterial")) else (2 if "secondary" in low or "collector" in low else 1)
        sc = rank * 100.0 - d
        if sc > best_score:
            best_score = sc
            best = bearing_deg(a, b) % 180.0
    return best


def extract_map_selection(
    bbox: tuple[float, float, float, float],
    *,
    name: str = "",
    feed_db: bool = True,
    db_root: Path | None = None,
    out_dir: Path | None = None,
    use_mapillary: bool = True,
) -> dict[str, Any]:
    """Run weighted multi-source control, lane configuration, and CAD extraction on ANY map bbox."""
    dims = validate_selection_bbox(bbox)
    w, s, e, n = (float(bbox[0]), float(bbox[1]), float(bbox[2]), float(bbox[3]))
    pad_deg = 0.00045  # ~150 ft margin so intersection corners & legs stay continuous
    padded = (w - pad_deg, s - pad_deg, e + pad_deg, n + pad_deg)
    region_name = str(name or "").strip() or f"Selection {0.5*(s+n):.4f}, {0.5*(w+e):.4f}"
    region_slug = slugify_area_name(region_name, (w, s, e, n))

    # Open published LA PMTiles archives
    cl_north = RemotePMTiles(f"{MAP_DATA_BASE}/data/basemap/2026-11-30/county_street_centerlines_north.pmtiles")
    cl_south = RemotePMTiles(f"{MAP_DATA_BASE}/data/basemap/2026-11-30/county_street_centerlines_south.pmtiles")
    pm_curb = RemotePMTiles(f"{MAP_DATA_BASE}/data/basemap/2026-11-30/curb_face.pmtiles")
    pm_sw = RemotePMTiles(f"{MAP_DATA_BASE}/data/basemap/2026-11-30/back_sidewalk.pmtiles")
    pm_dwy = RemotePMTiles(f"{MAP_DATA_BASE}/data/basemap/2026-11-30/driveway_sides.pmtiles")
    pm_ramp = RemotePMTiles(f"{MAP_DATA_BASE}/data/basemap/2026-11-30/ramp_inventory.pmtiles")
    pm_sig = RemotePMTiles(f"{MAP_DATA_BASE}/data/layers/ladot_signals.pmtiles")
    pm_csig = RemotePMTiles(f"{MAP_DATA_BASE}/data/layers/county_signals.pmtiles")
    pm_stop = RemotePMTiles(f"{MAP_DATA_BASE}/data/layers/ladot_stop_yield.pmtiles")
    pm_osm = RemotePMTiles(f"{MAP_DATA_BASE}/data/layers/osm_control.pmtiles")
    pm_meters = RemotePMTiles(f"{MAP_DATA_BASE}/data/layers/ladot_meters.pmtiles")
    pm_walkbike = RemotePMTiles(f"{MAP_DATA_BASE}/data/layers/ladot_walkbike.pmtiles")
    pm_adt = RemotePMTiles(f"{MAP_DATA_BASE}/data/layers/lacity_adt.pmtiles")
    pm_tmc = RemotePMTiles(f"{MAP_DATA_BASE}/data/layers/lacity_tmc.pmtiles")
    pm_speeds = RemotePMTiles(f"{MAP_DATA_BASE}/data/layers/lacity_speeds.pmtiles")
    pm_transit = RemotePMTiles(f"{MAP_DATA_BASE}/data/layers/transit_routes.pmtiles")
    pm_tstops = RemotePMTiles(f"{MAP_DATA_BASE}/data/layers/transit_stops.pmtiles")

    tiles_z14 = _tiles_in_bbox(padded, 14)
    tiles_z16 = _tiles_in_bbox(padded, 16)

    # 1. Centerlines inside selection (both north & south County CAMS PMTiles share MVT layer 'county_street_centerlines')
    cl_raw: list[dict[str, Any]] = []
    if padded[3] >= 34.085:
        for f in _fetch_tiles_parallel(cl_north, 14, tiles_z14, "county_street_centerlines"):
            if _in_bbox_feat(f, (w, s, e, n), pad_deg=pad_deg):
                cl_raw.append(f)
    if padded[1] <= 34.095:
        for f in _fetch_tiles_parallel(cl_south, 14, tiles_z14, "county_street_centerlines"):
            if _in_bbox_feat(f, (w, s, e, n), pad_deg=pad_deg):
                cl_raw.append(f)

    all_cl_segs_xy: list[tuple[tuple[float, float], tuple[float, float]]] = []
    all_cl_meta: list[tuple[tuple[float, float], tuple[float, float], str, str]] = []
    for f in cl_raw:
        pr = f.get("properties") or {}
        fn = str(pr.get("FullName") or pr.get("STREET") or pr.get("Name") or "").strip()
        ct = str(pr.get("Type") or pr.get("CLASS") or "").strip()
        g = f.get("geometry") or {}
        lines = [g["coordinates"]] if g.get("type") == "LineString" else (g.get("coordinates") or [] if g.get("type") == "MultiLineString" else [])
        for line in lines:
            if len(line) < 2:
                continue
            pts_xy = [wgs84_to_epsg2229(p[0], p[1]) for p in line]
            for i in range(len(pts_xy) - 1):
                a, b = pts_xy[i], pts_xy[i + 1]
                if dist_ft(a, b) >= 2.0:
                    all_cl_segs_xy.append((a, b))
                    all_cl_meta.append((a, b, fn, ct))

    cl_grid = _build_segment_grid(all_cl_segs_xy, cell_ft=300.0)
    cl_meta_grid = _build_point_grid(
        [((0.5 * (a[0] + b[0]), 0.5 * (a[1] + b[1])), (a, b, fn, ct)) for a, b, fn, ct in all_cl_meta],
        cell_ft=250.0,
    )

    # 2. Fetch LA BOE basemap + LADOT/County/OSM control & cross-section layers inside selection
    raw_curbs = [f for f in _fetch_tiles_parallel(pm_curb, 16, tiles_z16, "curb_face") if _in_bbox_feat(f, (w, s, e, n), pad_deg=pad_deg)]
    raw_sw = [f for f in _fetch_tiles_parallel(pm_sw, 16, tiles_z16, "back_sidewalk") if _in_bbox_feat(f, (w, s, e, n), pad_deg=pad_deg)]
    raw_dwy = [f for f in _fetch_tiles_parallel(pm_dwy, 16, tiles_z16, "driveway_sides") if _in_bbox_feat(f, (w, s, e, n), pad_deg=pad_deg)]
    raw_ramps = [f for f in _fetch_tiles_parallel(pm_ramp, 16, tiles_z16, "ramp_inventory") if _in_bbox_feat(f, (w, s, e, n), pad_deg=pad_deg)]
    raw_sigs = [f for f in _fetch_tiles_parallel(pm_sig, min(14, pm_sig.max_zoom), tiles_z14, "ladot_signals") if _in_bbox_feat(f, (w, s, e, n), pad_deg=0.0001)]
    raw_csigs = [f for f in _fetch_tiles_parallel(pm_csig, min(14, pm_csig.max_zoom), tiles_z14, "county_signals") if _in_bbox_feat(f, (w, s, e, n), pad_deg=0.0001)]
    raw_stops = [f for f in _fetch_tiles_parallel(pm_stop, min(14, pm_stop.max_zoom), tiles_z14, "ladot_stop_yield") if _in_bbox_feat(f, (w, s, e, n), pad_deg=0.00015)]
    raw_osm = [f for f in _fetch_tiles_parallel(pm_osm, min(14, pm_osm.max_zoom), tiles_z14, "osm_control") if _in_bbox_feat(f, (w, s, e, n), pad_deg=0.00015)]
    raw_meters = [f for f in _fetch_tiles_parallel(pm_meters, min(14, pm_meters.max_zoom), tiles_z14, "ladot_meters") if _in_bbox_feat(f, (w, s, e, n), pad_deg=pad_deg)]
    raw_walkbike = [f for f in _fetch_tiles_parallel(pm_walkbike, min(14, pm_walkbike.max_zoom), tiles_z14, "ladot_walkbike") if _in_bbox_feat(f, (w, s, e, n), pad_deg=pad_deg)]
    raw_adt = [f for f in _fetch_tiles_parallel(pm_adt, min(14, pm_adt.max_zoom), tiles_z14, "lacity_adt") if _in_bbox_feat(f, (w, s, e, n), pad_deg=pad_deg)]
    raw_tmc = [f for f in _fetch_tiles_parallel(pm_tmc, min(14, pm_tmc.max_zoom), tiles_z14, "lacity_tmc") if _in_bbox_feat(f, (w, s, e, n), pad_deg=pad_deg)]
    raw_speeds = [f for f in _fetch_tiles_parallel(pm_speeds, min(14, pm_speeds.max_zoom), tiles_z14, "lacity_speeds") if _in_bbox_feat(f, (w, s, e, n), pad_deg=pad_deg)]
    raw_transit = [f for f in _fetch_tiles_parallel(pm_transit, min(14, pm_transit.max_zoom), tiles_z14, "transit_routes") if _in_bbox_feat(f, (w, s, e, n), pad_deg=pad_deg)]
    raw_tstops = [f for f in _fetch_tiles_parallel(pm_tstops, min(14, pm_tstops.max_zoom), tiles_z14, "transit_stops") if _in_bbox_feat(f, (w, s, e, n), pad_deg=0.00015)]

    # Stitch Z16 tile seams & deduplicate cleanly just like la_corridors_poc.py
    curb_lines = _ribbon_linestrings(raw_curbs, cl_grid, 140.0)
    sw_lines = _ribbon_linestrings(raw_sw, cl_grid, 140.0, {"presence_state": "present"})
    dwy_clean = _driveways_as_center_features(_dedup_driveways_complete(raw_dwy, cl_grid, max_dist_ft=120.0))

    ramps_all = _dedup_by_key_and_corridor(raw_ramps, cl_grid, max_dist_ft=120.0, key_fields=("asset_id", "src_oid", "id"))
    ramps_present = [r for r in ramps_all if str((r.get("properties") or {}).get("has_ramp", "Yes")).lower() != "no"]
    signals_ladot = _dedup_by_key_and_corridor(raw_sigs, cl_grid, max_dist_ft=120.0, key_fields=("sid", "src_id", "id"))
    signals_county = _dedup_by_key_and_corridor(raw_csigs, cl_grid, max_dist_ft=120.0, key_fields=("id", "src_id"))
    stops_dedup = _dedup_by_key_and_corridor(raw_stops, cl_grid, max_dist_ft=120.0, key_fields=("oid", "src_id", "id"))
    osm_dedup = _dedup_by_key_and_corridor(raw_osm, cl_grid, max_dist_ft=120.0, key_fields=("id",))
    meters_dedup = _dedup_by_key_and_corridor(raw_meters, cl_grid, max_dist_ft=120.0, key_fields=("space", "src_id", "id"))
    walkbike_dedup = _dedup_by_key_and_corridor(raw_walkbike, cl_grid, max_dist_ft=160.0, key_fields=("src_id", "id"))
    adt_dedup = _dedup_by_key_and_corridor(raw_adt, cl_grid, max_dist_ft=180.0, key_fields=("src_id", "id"))
    tmc_dedup = _dedup_by_key_and_corridor(raw_tmc, cl_grid, max_dist_ft=180.0, key_fields=("src_id", "id"))
    speeds_dedup = _dedup_by_key_and_corridor(raw_speeds, cl_grid, max_dist_ft=180.0, key_fields=("src_id", "id"))
    transit_dedup = _dedup_by_key_and_corridor(raw_transit, cl_grid, max_dist_ft=120.0, key_fields=("src_id", "id"))
    tstops_dedup = _dedup_by_key_and_corridor(raw_tstops, cl_grid, max_dist_ft=120.0, key_fields=("code", "src_id", "id"))

    ramp_pts_in = [
        {
            "type": "Feature",
            "id": str((r.get("properties") or {}).get("asset_id") or i),
            "properties": {"has_ramp": "Yes", "width_ft": 4.0},
            "geometry": {"type": "Point", "coordinates": [round(_feature_coords_flat(r["geometry"])[0][0], 6), round(_feature_coords_flat(r["geometry"])[0][1], 6)]},
        }
        for i, r in enumerate(ramps_present)
        if _feature_coords_flat(r["geometry"])
    ]

    # 3. Discover & deduplicate ALL controlled intersections inside bbox
    intersections: list[dict[str, Any]] = []
    sig_xy_seen: list[tuple[float, float]] = []
    sig_pts_in: list[dict[str, Any]] = []

    def _add_agency_sig(s_feat: dict[str, Any], agency: str, idx: int) -> None:
        pts = _feature_coords_flat(s_feat["geometry"])
        if not pts:
            return
        lon, lat = round(pts[0][0], 6), round(pts[0][1], 6)
        if not _in_bbox_pt(lon, lat, (w, s, e, n)):
            return
        xy = wgs84_to_epsg2229(lon, lat)
        if any(dist_ft(xy, prev) < 85.0 for prev in sig_xy_seen):
            return
        sig_xy_seen.append(xy)
        pr = s_feat.get("properties") or {}
        iname = str(pr.get("name") or pr.get("location") or pr.get("intersection") or f"{region_name} Signal #{len(sig_pts_in)+1}").strip()
        sid = str(pr.get("sid") or pr.get("id") or f"{agency}-{idx}")
        sig_pts_in.append({
            "type": "Feature",
            "id": sid,
            "properties": {"intersection": iname, "agency": agency},
            "geometry": {"type": "Point", "coordinates": [lon, lat]},
        })
        intersections.append({
            "id": sid,
            "name": iname,
            "lon": lon,
            "lat": lat,
            "e_ft": round_half(xy[0]),
            "n_ft": round_half(xy[1]),
            "_has_agency_signal": True,
            "_agency_signal_source": agency,
        })

    for i, sf in enumerate(signals_ladot):
        _add_agency_sig(sf, "LADOT", i)
    for i, sf in enumerate(signals_county):
        _add_agency_sig(sf, "LA County", i)

    non_sig_clusters: list[tuple[tuple[float, float], list[dict[str, Any]]]] = []
    for f in stops_dedup + osm_dedup:
        pts = _feature_coords_flat(f["geometry"])
        if not pts:
            continue
        lon, lat = pts[0][0], pts[0][1]
        if not _in_bbox_pt(lon, lat, (w, s, e, n)):
            continue
        xy = wgs84_to_epsg2229(lon, lat)
        gx, gy = int(math.floor(xy[0] / 300.0)), int(math.floor(xy[1] / 300.0))
        proj_xy, best_d = xy, 1e9
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for a, b in cl_grid.get((gx + dx, gy + dy), ()):
                    proj, d, _ = point_to_segment_projection(xy, a, b)
                    if d < best_d:
                        best_d, proj_xy = d, proj
        if any(dist_ft(proj_xy, sxy) < 140.0 or dist_ft(xy, sxy) < 135.0 for sxy in sig_xy_seen):
            continue
        placed = False
        for idx_c, (c_xy, items) in enumerate(non_sig_clusters):
            if dist_ft(proj_xy, c_xy) <= 85.0:
                items.append(f)
                n_it = len(items)
                non_sig_clusters[idx_c] = (
                    ((c_xy[0] * (n_it - 1) + proj_xy[0]) / n_it, (c_xy[1] * (n_it - 1) + proj_xy[1]) / n_it),
                    items,
                )
                placed = True
                break
        if not placed:
            non_sig_clusters.append((proj_xy, [f]))

    for idx_ns, (c_xy, items) in enumerate(non_sig_clusters):
        lon, lat = epsg2229_to_wgs84(c_xy[0], c_xy[1])
        if not _in_bbox_pt(lon, lat, (w, s, e, n)):
            continue
        names_seen: list[str] = []
        for it_f in items:
            pr = it_f.get("properties") or {}
            for k in ("street", "cross"):
                v = str(pr.get(k) or "").strip().upper()
                if v and v not in names_seen:
                    names_seen.append(v)
        if len(names_seen) < 2:
            near_cl = _query_point_grid(c_xy, cl_meta_grid, radius_ft=150.0, cell_ft=250.0)
            for _mxy, (_a, _b, fn, _ct) in near_cl:
                u = fn.strip().upper()
                if u and u not in names_seen:
                    names_seen.append(u)
                if len(names_seen) >= 2:
                    break
        iname = " / ".join(names_seen[:2]) if names_seen else f"{region_name} Control #{idx_ns + 1}"
        intersections.append({
            "id": f"sel-ctrl-{idx_ns + 1}",
            "name": iname,
            "lon": round(lon, 6),
            "lat": round(lat, 6),
            "e_ft": round_half(c_xy[0]),
            "n_ft": round_half(c_xy[1]),
            "_has_agency_signal": False,
            "_agency_signal_source": "",
        })

    intersections.sort(key=lambda x: (x["lon"], x["lat"]))

    sign_pts_in: list[dict[str, Any]] = []
    for i, st in enumerate(stops_dedup):
        pts = _feature_coords_flat(st["geometry"])
        if not pts:
            continue
        pr = st.get("properties") or {}
        ctrl = str(pr.get("control") or "Stop")
        sign_pts_in.append({
            "type": "Feature",
            "id": str(pr.get("oid") or f"stop-{i}"),
            "properties": {"mutcd_code": "R1-2" if "yield" in ctrl.lower() else "R1-1", "control": ctrl, "faces": pr.get("faces", "")},
            "geometry": {"type": "Point", "coordinates": [round(pts[0][0], 6), round(pts[0][1], 6)]},
        })

    # 4. Optional Mapillary 3D Street-Level CV
    mly_res: dict[str, Any] = {"available": False, "photo_count": 0, "total_cv_features": 0, "feature_counts": {}}
    mly_cv_feats: list[dict[str, Any]] = []
    if use_mapillary:
        mly_res = fetch_mapillary_corridor_features(tiles_z14, cl_grid, max_dist_ft=65.0, bbox=padded)
        if mly_res.get("available"):
            for src in mly_res.get("sources", []):
                atype = src["asset_type"]
                for f in src["geojson"]["features"]:
                    if not _in_bbox_feat(f, (w, s, e, n), pad_deg=pad_deg):
                        continue
                    nf = dict(f)
                    pr = dict(nf.get("properties") or {})
                    pr["asset_type"] = atype
                    nf["properties"] = pr
                    mly_cv_feats.append(nf)

    # 5. Spatial grids for weighted control & lane priors
    def _feat_xy(f: dict[str, Any]) -> tuple[float, float] | None:
        pts = _feature_coords_flat(f.get("geometry") or {})
        if not pts:
            return None
        mid = pts[len(pts) // 2]
        return wgs84_to_epsg2229(mid[0], mid[1])

    stops_grid = _build_point_grid([(_feat_xy(f), {**f, "_xy": _feat_xy(f)}) for f in stops_dedup if _feat_xy(f)], cell_ft=200.0)
    osm_grid = _build_point_grid([(_feat_xy(f), f) for f in osm_dedup if _feat_xy(f)], cell_ft=200.0)
    meters_grid = _build_point_grid([(_feat_xy(f), f) for f in meters_dedup if _feat_xy(f)], cell_ft=200.0)
    walkbike_grid = _build_point_grid([(_feat_xy(f), f) for f in walkbike_dedup if _feat_xy(f)], cell_ft=250.0)
    adt_grid = _build_point_grid([(_feat_xy(f), f) for f in adt_dedup if _feat_xy(f)], cell_ft=300.0)
    tmc_grid = _build_point_grid([(_feat_xy(f), f) for f in tmc_dedup if _feat_xy(f)], cell_ft=300.0)
    speeds_grid = _build_point_grid([(_feat_xy(f), f) for f in speeds_dedup if _feat_xy(f)], cell_ft=300.0)
    transit_grid = _build_point_grid([(_feat_xy(f), f) for f in transit_dedup if _feat_xy(f)], cell_ft=300.0)
    ramps_grid = _build_point_grid([(_feat_xy(f), f) for f in ramp_pts_in if _feat_xy(f)], cell_ft=200.0)

    mly_sig_grid = _build_point_grid(
        [
            (_feat_xy(f), {**(f.get("properties") or {}), "_xy": _feat_xy(f)})
            for f in mly_cv_feats
            if (f.get("properties") or {}).get("asset_type") in ("traffic_signal_head", "pedestrian_signal_equipment", "traffic_signal_cabinet")
            and _feat_xy(f)
        ],
        cell_ft=200.0,
    )
    mly_sign_grid = _build_point_grid(
        [
            (_feat_xy(f), {**(f.get("properties") or {}), "_xy": _feat_xy(f)})
            for f in mly_cv_feats
            if (f.get("properties") or {}).get("asset_type") == "mutcd_sign" and _feat_xy(f)
        ],
        cell_ft=200.0,
    )
    mly_arrow_grid = _build_point_grid(
        [
            (_feat_xy(f), {**(f.get("properties") or {}), "_xy": _feat_xy(f)})
            for f in mly_cv_feats
            if (f.get("properties") or {}).get("asset_type") == "pavement_marking" and _feat_xy(f)
        ],
        cell_ft=200.0,
    )

    curb_segs_xy = _lines_to_segments_xy(curb_lines)
    curb_grid_aerial = _build_segment_grid(curb_segs_xy, cell_ft=300.0)
    all_inter_xy = [(float(i["e_ft"]), float(i["n_ft"])) for i in intersections]

    # 6. Weighted Control Classification + Per-Leg Lane Priors + Road-Frame Z20 Aerial CV
    from concurrent.futures import ThreadPoolExecutor
    from .la_corridors_poc import _query_seg_grid_radius

    def _scan_one(inter: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any], dict[str, Any], list[dict[str, Any]]]:
        ix, iy = float(inter["e_ft"]), float(inter["n_ft"])
        c_xy = (ix, iy)
        local_cl = _query_seg_grid_radius(c_xy, cl_grid, radius_ft=260.0, cell_ft=300.0)
        local_curbs = _query_seg_grid_radius(c_xy, curb_grid_aerial, radius_ft=320.0, cell_ft=300.0)
        neighbors = [xy for xy in all_inter_xy if 40.0 <= dist_ft(c_xy, xy) <= 420.0]

        legs = extract_intersection_legs(
            ix,
            iy,
            local_cl,
            local_curbs,
            neighbor_intersections_xy=neighbors,
            default_s_max_ft=185.0,
        )
        for lg in legs:
            rad = math.radians(lg["hdg"])
            ux, uy = math.sin(rad), math.cos(rad)
            probe = (ix + ux * 60.0, iy + uy * 60.0)
            best_fn, best_ct, best_d = "", "", 1e9
            for _mxy, (a, b, fn, ct) in _query_point_grid(probe, cl_meta_grid, radius_ft=85.0, cell_ft=250.0):
                _, d, _ = point_to_segment_projection(probe, a, b)
                if d < best_d:
                    best_d, best_fn, best_ct = d, fn, ct
            lg["street_name"] = best_fn
            lg["street_class"] = best_ct
        from .corridor_priors import fill_missing_leg_street_names
        fill_missing_leg_street_names(legs, str(inter.get("name") or ""))

        dom_hdg = _dominant_bearing_at(c_xy, all_cl_meta)
        stops_near = [obj for _xy, obj in _query_point_grid(c_xy, stops_grid, radius_ft=95.0, cell_ft=200.0)]
        osm_near = [obj for _xy, obj in _query_point_grid(c_xy, osm_grid, radius_ft=95.0, cell_ft=200.0)]
        msig_near = [obj for _xy, obj in _query_point_grid(c_xy, mly_sig_grid, radius_ft=75.0, cell_ft=200.0)]
        msign_near = [obj for _xy, obj in _query_point_grid(c_xy, mly_sign_grid, radius_ft=95.0, cell_ft=200.0)]

        ctrl_res = classify_intersection_control(
            c_xy,
            legs,
            has_agency_signal_gis=bool(inter.get("_has_agency_signal")),
            agency_signal_source=str(inter.get("_agency_signal_source") or ""),
            ladot_stop_yield_nearby=stops_near,
            osm_controls_nearby=osm_near,
            mapillary_signals_nearby=msig_near,
            mapillary_signs_nearby=msign_near,
            corridor_bearing_deg=dom_hdg,
        )

        leg_priors: list[dict[str, Any]] = []
        tmc_near = [obj for _xy, obj in _query_point_grid(c_xy, tmc_grid, radius_ft=180.0, cell_ft=300.0)]
        tmc_lt = max((int((t.get("properties") or {}).get("left_vol") or (t.get("properties") or {}).get("am_lt") or 0) for t in tmc_near), default=0) or None

        for lg, app_ctrl in zip(legs, ctrl_res["leg_controls"]):
            rad = math.radians(lg["hdg"])
            ux, uy = math.sin(rad), math.cos(rad)
            lx, ly = -uy, ux
            probe = (ix + ux * 65.0, iy + uy * 65.0)
            ramps_near = _query_point_grid((ix + ux * 28.0, iy + uy * 28.0), ramps_grid, radius_ft=65.0, cell_ft=200.0)
            has_rl = any(((rxy[0] - ix) * lx + (rxy[1] - iy) * ly) >= 0 for rxy, _ in ramps_near)
            has_rr = any(((rxy[0] - ix) * lx + (rxy[1] - iy) * ly) < 0 for rxy, _ in ramps_near)

            meters_near = _query_point_grid(probe, meters_grid, radius_ft=85.0, cell_ft=200.0)
            m_left = sum(1 for mxy, _ in meters_near if ((mxy[0] - probe[0]) * lx + (mxy[1] - probe[1]) * ly) >= 0) >= 2
            m_right = sum(1 for mxy, _ in meters_near if ((mxy[0] - probe[0]) * lx + (mxy[1] - probe[1]) * ly) < 0) >= 2

            wb_near = [obj for _xy, obj in _query_point_grid(probe, walkbike_grid, radius_ft=70.0, cell_ft=250.0)]
            wb_fac = next((str((f.get("properties") or {}).get("facility") or (f.get("properties") or {}).get("type") or (f.get("properties") or {}).get("bikeway") or "Lane") for f in wb_near), "")

            adt_near = [obj for _xy, obj in _query_point_grid(probe, adt_grid, radius_ft=180.0, cell_ft=300.0)]
            adt_val = max((int((f.get("properties") or {}).get("adt") or (f.get("properties") or {}).get("volume") or 0) for f in adt_near), default=0) or None

            spd_near = [obj for _xy, obj in _query_point_grid(probe, speeds_grid, radius_ft=180.0, cell_ft=300.0)]
            spd_val = max((int((f.get("properties") or {}).get("posted") or (f.get("properties") or {}).get("speed_limit") or 0) for f in spd_near), default=0) or None

            tr_near = _query_point_grid(probe, transit_grid, radius_ft=90.0, cell_ft=300.0)
            arr_near = [str(obj.get("pattern") or obj.get("marking_type") or obj.get("label") or "") for _xy, obj in _query_point_grid(probe, mly_arrow_grid, radius_ft=95.0, cell_ft=200.0)]
            sg_near = [str(obj.get("mutcd_code") or "") for _xy, obj in _query_point_grid(probe, mly_sign_grid, radius_ft=105.0, cell_ft=200.0)]

            leg_priors.append(
                build_leg_lane_prior(
                    lg,
                    approach_control=app_ctrl,
                    intersection_control=ctrl_res["control_type"],
                    street_class=lg.get("street_class", ""),
                    street_name=lg.get("street_name", ""),
                    has_ramp_left=has_rl,
                    has_ramp_right=has_rr,
                    metered_left=m_left,
                    metered_right=m_right,
                    walkbike_facility=wb_fac,
                    adt_total=adt_val,
                    tmc_left_vol=tmc_lt,
                    posted_speed_mph=spd_val,
                    has_transit_route=bool(tr_near),
                    mapillary_arrows=arr_near,
                    mapillary_sign_codes=sg_near,
                )
            )

        ares = extract_aerial_cv_assets(
            inter["lon"],
            inter["lat"],
            all_centerline_segs_xy=local_cl,
            curb_segs_xy=local_curbs,
            neighbor_intersections_xy=neighbors,
            precomputed_legs=legs,
            leg_priors=leg_priors,
            radius_ft=215.0,
            z=20,
        )

        dets = ares.get("leg_detections") or []
        fused_legs: list[dict[str, Any]] = []
        corrob_hits = 0
        corrob_expected = 0
        for idx_l, pr in enumerate(leg_priors):
            det = dets[idx_l] if idx_l < len(dets) else {"crosswalk": None, "stop_bar": None, "dycl": None, "lane_lines": []}
            fused_legs.append(fuse_leg_lane_config(pr, det))
            if pr["expected_stop_bar_weight"] >= 0.70 or pr["expected_crosswalk_weight"] >= 0.70:
                corrob_expected += 1
                if det.get("stop_bar") is not None or det.get("crosswalk") is not None:
                    corrob_hits += 1
        aerial_corrob = round(
            CONTROL_SOURCE_WEIGHTS["aerial_z20_cv"] * (corrob_hits / max(1, corrob_expected)),
            2,
        ) if corrob_expected > 0 else 0.0
        ctrl_res["source_scores"]["aerial_cv_weighted_score"] = aerial_corrob
        return inter, ares, ctrl_res, fused_legs

    aerial_cw_feats: list[dict[str, Any]] = []
    aerial_mk_feats: list[dict[str, Any]] = []
    aerial_cc_feats: list[dict[str, Any]] = []
    aerial_tiles_total = 0
    aerial_legs_total = 0

    if intersections:
        with ThreadPoolExecutor(max_workers=6) as pool:
            for inter, ares, ctrl_res, fused_legs in pool.map(_scan_one, intersections):
                inter["control_type"] = ctrl_res["control_type"]
                inter["control_label"] = ctrl_res["control_label"]
                inter["standard_ref"] = ctrl_res["standard_ref"]
                inter["fused_confidence"] = ctrl_res["fused_confidence"]
                inter["source_scores"] = ctrl_res["source_scores"]
                inter["discrepancies"] = ctrl_res["discrepancies"]
                inter["lane_configurations"] = fused_legs
                inter.pop("_has_agency_signal", None)
                inter.pop("_agency_signal_source", None)
                aerial_tiles_total += int(ares.get("tiles_loaded") or ares.get("tiles_processed") or 0)
                aerial_legs_total += int(ares.get("legs_scanned", 0))
                # Read ACTUAL extract_aerial_cv_assets keys (crosswalks, markings, curb_colors) & stamp canonical asset_type!
                for cw in (ares.get("crosswalks") or []):
                    pr = dict(cw.get("properties") or {})
                    pr["asset_type"] = "crosswalk"
                    aerial_cw_feats.append({"type": "Feature", "id": f"{inter['id']}-{cw.get('id', len(aerial_cw_feats))}", "properties": pr, "geometry": cw["geometry"]})
                for mk in (ares.get("markings") or []):
                    pr = dict(mk.get("properties") or {})
                    pr["asset_type"] = "pavement_marking"
                    aerial_mk_feats.append({"type": "Feature", "id": f"{inter['id']}-{mk.get('id', len(aerial_mk_feats))}", "properties": pr, "geometry": mk["geometry"]})
                for rc in (ares.get("curb_colors") or []):
                    pr = dict(rc.get("properties") or {})
                    pr["asset_type"] = "curb_color"
                    aerial_cc_feats.append({"type": "Feature", "id": f"{inter['id']}-{rc.get('id', len(aerial_cc_feats))}", "properties": pr, "geometry": rc["geometry"]})

    # 6b. Harvest live authoritative City of LA NavigateLA layers (streetlights, hydrants, regulatory signs,
    #     LADOT crosswalks, access ramps, driveways, red curbs) + 4-in LARIAC6 commercial driveways, turn arrows & DWS ramps!
    from .la_municipal_collectors import (
        build_corner_signal_equipment,
        detect_aerial_driveways_and_arrows,
        fetch_la_municipal_assets_in_bbox,
    )
    muni = fetch_la_municipal_assets_in_bbox((w, s, e, n))
    aerial_extra = detect_aerial_driveways_and_arrows(
        (w, s, e, n),
        curb_lines,
        dwy_clean + muni.get("driveway", []),
        intersections,
        all_cl_segs_xy,
        building_footprints=muni.get("building_footprints", []),
        existing_ramps=ramp_pts_in + muni.get("curb_ramp", []),
    )
    corner_sig = build_corner_signal_equipment(intersections, curb_lines)

    # Convert authoritative Metro/LADOT transit stops + NavigateLA bus benches into CA MUTCD R7-107(CA) Bus Stop signs
    bus_stop_signs: list[dict[str, Any]] = []
    for i_ts, ts in enumerate(tstops_dedup):
        pts = _feature_coords_flat(ts["geometry"])
        if not pts:
            continue
        lon, lat = round(pts[0][0], 6), round(pts[0][1], 6)
        pr = ts.get("properties") or {}
        code_str = str(pr.get("code") or "").strip()
        stop_lbl = str(pr.get("stop") or "Bus Stop").strip()
        bus_stop_signs.append({
            "type": "Feature",
            "id": f"metro-stop-{code_str or i_ts}",
            "properties": {
                "mutcd_code": "R7-107(CA)",
                "variant": f"Bus #{code_str}" if code_str else "Bus Stop",
                "legend_text": f"BUS STOP - {stop_lbl}",
                "operator": str(pr.get("operator") or "LA Metro"),
                "provenance": "authoritative",
            },
            "geometry": {"type": "Point", "coordinates": [lon, lat]},
        })

    # Merge authoritative LADOT regulatory + stop/yield + Metro bus stop signs (deduped by reconcile.py)
    all_signs_in = sign_pts_in + muni.get("mutcd_sign", []) + bus_stop_signs
    # Merge LA BOE access ramps [322] + PMTiles ramps + 4-in aerial yellow DWS ramps
    all_ramps_in = ramp_pts_in + muni.get("curb_ramp", []) + aerial_extra.get("corner_ramps", [])
    # Merge LA BOE driveway_sides + [325] driveways + 4-in LARIAC6 commercial driveways (all rebuilt as 90-deg + LADOT Driveway X!)
    all_dwys_in = dwy_clean + muni.get("driveway", []) + aerial_extra.get("driveways", [])
    # Merge LADOT authoritative crosswalks [161] + aerial RoadFrame crosswalks
    all_cw_in = muni.get("crosswalk", []) + aerial_cw_feats
    # Replace fragmented partial stop-bar detections on signalized approaches with ONE continuous DYCL-to-curb limit line!
    cont_stops = aerial_extra.get("continuous_limit_lines", [])
    if cont_stops:
        cont_mids = []
        for cs in cont_stops:
            cpts = cs["geometry"]["coordinates"]
            p0 = wgs84_to_epsg2229(cpts[0][0], cpts[0][1])
            p1 = wgs84_to_epsg2229(cpts[-1][0], cpts[-1][1])
            cont_mids.append((0.5 * (p0[0] + p1[0]), 0.5 * (p0[1] + p1[1])))
        filtered_mk = []
        for mk in aerial_mk_feats:
            pat = str((mk.get("properties") or {}).get("pattern") or "").lower()
            if pat in ("stop_bar", "limit_line"):
                cpts = (mk.get("geometry") or {}).get("coordinates") or []
                if len(cpts) >= 2:
                    p0 = wgs84_to_epsg2229(cpts[0][0], cpts[0][1])
                    p1 = wgs84_to_epsg2229(cpts[-1][0], cpts[-1][1])
                    mm = (0.5 * (p0[0] + p1[0]), 0.5 * (p0[1] + p1[1]))
                    if any(dist_ft(mm, cm) <= 35.0 for cm in cont_mids):
                        continue  # Replaced by clean continuous DYCL-to-curb limit line!
            filtered_mk.append(mk)
        aerial_mk_feats = _dedup_aerial_markings(filtered_mk) + cont_stops + aerial_extra.get("arrows", [])
    else:
        aerial_mk_feats = _dedup_aerial_markings(aerial_mk_feats) + aerial_extra.get("arrows", [])
    # Merge LADOT red curbs [431] + aerial red curbs
    all_rc_in = muni.get("curb_color", []) + aerial_cc_feats
    # Replace single centroid signal dot with corner-anchored signal poles, mast arms & pedestrian signal equipment
    all_sig_poles = corner_sig["poles"] if corner_sig["poles"] else sig_pts_in
    all_mast_arms = corner_sig["mast_arms"]
    all_ped_eq = corner_sig.get("ped_equipment", [])

    # 7. Assemble canonical multi-source bundle & run full LADOT normalization + 28-invariant Inspector audit
    cv_bundles: list[dict[str, Any]] = []
    if mly_cv_feats:
        cv_bundles.append({
            "source_system": "street_cv",
            "model_name": "Mapillary-OpenSfM-3D-CV",
            "capture_date": None,
            "geojson": {"type": "FeatureCollection", "features": mly_cv_feats},
        })
    aerial_cv_all = all_cw_in + aerial_mk_feats + all_rc_in
    if aerial_cv_all:
        cv_bundles.append({
            "source_name": "LA County LARIAC6 4-in & Esri Z20 Road-Frame CV + LADOT Crosswalks (2026-12)",
            "capture_date": "2026-12",
            "geojson": {"type": "FeatureCollection", "features": aerial_cv_all},
        })

    municipal_layers: list[dict[str, Any]] = [
        {"asset_type": "curb", "source_name": "LA BOE Curbs & Driveways + 4-in LARIAC6 Commercial Driveways", "capture_date": "2026-12",
         "geojson": {"type": "FeatureCollection", "features": curb_lines + all_dwys_in}},
        {"asset_type": "sidewalk", "source_name": "LA BOE Back of Sidewalk (2026-11-30)", "capture_date": "2026-11-30",
         "geojson": {"type": "FeatureCollection", "features": sw_lines}},
        {"asset_type": "curb_ramp", "source_name": "LA BOE Access Ramps [322] + Aerial DWS Corroboration", "capture_date": "2026-12",
         "geojson": {"type": "FeatureCollection", "features": all_ramps_in}},
        {"asset_type": "traffic_signal_pole", "source_name": "LADOT Traffic Signals (Corner-Anchored Poles)", "capture_date": "2026-12",
         "geojson": {"type": "FeatureCollection", "features": all_sig_poles}},
        {"asset_type": "mutcd_sign", "source_name": "LADOT Regulatory [177], Stop/Yield [178] & LA Metro Bus Stops", "capture_date": "2026-12",
         "geojson": {"type": "FeatureCollection", "features": all_signs_in}},
    ]
    if all_mast_arms:
        municipal_layers.append({
            "asset_type": "mast_arm", "source_name": "LADOT Signal Mast Arms (Corner-Anchored)", "capture_date": "2026-12",
            "geojson": {"type": "FeatureCollection", "features": all_mast_arms},
        })
    if all_ped_eq:
        municipal_layers.append({
            "asset_type": "pedestrian_signal_equipment", "source_name": "LADOT Pedestrian Signal Equipment (Corner-Anchored)", "capture_date": "2026-12",
            "geojson": {"type": "FeatureCollection", "features": all_ped_eq},
        })
    if muni.get("streetlight"):
        municipal_layers.append({
            "asset_type": "streetlight", "source_name": "LA Bureau of Street Lighting [41]", "capture_date": "2026-12",
            "geojson": {"type": "FeatureCollection", "features": muni["streetlight"]},
        })
    if muni.get("fire_hydrant"):
        municipal_layers.append({
            "asset_type": "fire_hydrant", "source_name": "LADWP Fire Hydrants [107]", "capture_date": "2026-12",
            "geojson": {"type": "FeatureCollection", "features": muni["fire_hydrant"]},
        })

    bundle = {
        "municipal_gis": municipal_layers,
        "cv_detections": cv_bundles,
    }

    result = run_pipeline(bundle, title=f"{region_name} Existing Conditions")
    insp_audit = audit_geojson(result["geojson"], label=region_slug, intersection_controls=intersections)

    ctrl_summary = Counter(i.get("control_type", "uncontrolled") for i in intersections)
    qa_report = {
        "region_slug": region_slug,
        "region_name": region_name,
        "bbox": [w, s, e, n],
        "dimensions": dims,
        "source_weights": {"control": dict(CONTROL_SOURCE_WEIGHTS), "lanes": dict(LANE_SOURCE_WEIGHTS)},
        "intersection_control_summary": dict(sorted(ctrl_summary.items())),
        "intersections": intersections,
        "imagery_cv_summary": {
            **_street_review(mly_res, len(mly_cv_feats)),
            "aerial_z20_tiles_processed": aerial_tiles_total,
            "aerial_z20_legs_scanned": aerial_legs_total,
            "aerial_driveways_detected": len(aerial_extra.get("driveways", [])),
            "aerial_turn_arrows_detected": len(aerial_extra.get("arrows", [])),
            "aerial_dws_ramps_corroborated": len(aerial_extra.get("corner_ramps", [])),
        },
        "normalized_asset_count": len(result["assets"]),
        "inspector_audit": {
            "passed": insp_audit["passed"],
            "invariants_total": insp_audit["invariants_total"],
            "violations_total": insp_audit["violations_total"],
            "violations": insp_audit["violations"],
            "inspector_findings": insp_audit["inspector_findings"],
        },
    }

    if out_dir is not None:
        od = Path(out_dir)
        od.mkdir(parents=True, exist_ok=True)
        (od / "existing-conditions.geojson").write_text(json.dumps(result["geojson"], separators=(",", ":")), encoding="utf-8")
        (od / "existing-conditions.dxf").write_text(result["dxf"], encoding="utf-8")
        (od / "blocklab-transfer.json").write_text(json.dumps(result["blocklab"], separators=(",", ":")), encoding="utf-8")
        (od / "qa-report.json").write_text(json.dumps(qa_report, indent=2) + "\n", encoding="utf-8")

    db_manifest = None
    if feed_db and insp_audit["passed"] and (not use_mapillary or mly_res.get("available")):
        db_manifest = upsert_extraction_into_db(
            region_slug=region_slug,
            region_name=region_name,
            bbox=[w, s, e, n],
            intersections=intersections,
            cad_asset_count=len(result["assets"]),
            inspector_passed=bool(insp_audit["passed"]),
            inspector_invariants=int(insp_audit["invariants_total"]),
            source_mode="python_z20_mapillary_gis_fusion" if mly_cv_feats else "python_z20_gis_fusion",
            db_root=db_root or DEFAULT_DB_ROOT,
        )

    return {
        "qa_report": qa_report,
        "geojson": result["geojson"],
        "dxf": result["dxf"],
        "blocklab": result["blocklab"],
        "db_manifest": db_manifest,
    }


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Extract weighted intersection controls, lane configurations & LADOT CAD for ANY map bbox and feed into Main Map DB."
    )
    parser.add_argument("--bbox", required=True, help="Geographic bounding box west,south,east,north (WGS84).")
    parser.add_argument("--name", default="", help="Human-readable label for the selected map area.")
    parser.add_argument("--out-dir", default="", help="Optional output folder for GeoJSON, DXF, BlockLab JSON, and QA report.")
    parser.add_argument("--no-feed-db", action="store_true", help="Do not merge verified results into public/data/map-extracted-db/.")
    parser.add_argument("--no-mapillary", action="store_true", help="Skip Mapillary 3D CV even if MAPILLARY_ACCESS_TOKEN is set.")
    args = parser.parse_args()

    parts = [float(x.strip()) for x in args.bbox.split(",")]
    if len(parts) != 4:
        raise SystemExit("--bbox must have exactly 4 comma-separated numbers: west,south,east,north")

    res = extract_map_selection(
        (parts[0], parts[1], parts[2], parts[3]),
        name=args.name,
        feed_db=not args.no_feed_db,
        out_dir=Path(args.out_dir) if args.out_dir else None,
        use_mapillary=not args.no_mapillary,
    )
    qa = res["qa_report"]
    insp = qa["inspector_audit"]
    tag = "PASS" if insp["passed"] else f"FAIL({insp['violations_total']})"
    print(
        f"[{tag}] {qa['region_name']} ({qa['dimensions']['area_sq_mi']} sq mi) | "
        f"{len(qa['intersections'])} intersections {qa['intersection_control_summary']} | "
        f"{qa['normalized_asset_count']} CAD assets | "
        f"Inspector {insp['invariants_total']}/{insp['invariants_total']} ({insp['violations_total']} violations)"
    )
    coverage = qa["imagery_cv_summary"]
    if not args.no_mapillary and coverage["mapillary_status"] not in ("ok", "empty"):
        raise SystemExit("Mapillary check incomplete. Main Map DB unchanged. See qa-report.json.")
    if res["db_manifest"]:
        t = res["db_manifest"]["totals"]
        print(f"  Fed into Main Map DB -> {t['regions']} regions, {t['intersections']} total verified intersections, {t['cad_assets']:,} CAD assets")


if __name__ == "__main__":
    main()
