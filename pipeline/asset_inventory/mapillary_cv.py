"""Live Mapillary Street-Level Imagery & 3D Computer-Vision Feature Extractor.

Pulls real open-source Mapillary v4 vector tiles (OpenSfM-localized street-level
computer-vision detections and geotagged street-level photo metadata) using
MAPILLARY_ACCESS_TOKEN from the environment (never stored in code):
  - mly_map_feature_traffic_sign: 3D-localized traffic signs -> CA MUTCD codes
  - mly_map_feature_point: 3D-localized street furniture, signal heads, pedestrian
    signals, cabinets, streetlights, utility poles, hydrants, pavement arrows,
    legends, crosswalks, and stop lines
  - mly1_public: nearest geotagged street-level photo IDs, dates & compass angles
    for 1-click visual verification on mapillary.com
"""
from __future__ import annotations

import math
import os
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from typing import Any

from ..mapillary_api import MapillaryError, capture_day, graph_rows
from .geo import wgs84_to_epsg2229
from .pmtiles_reader import decode_mvt_tile

MAPILLARY_VTP_BASE = "https://tiles.mapillary.com/maps/vtp"

# Mapillary official traffic-sign object values -> CA MUTCD code & variant
MAPILLARY_SIGN_TO_MUTCD: list[tuple[str, str, str | None]] = [
    ("regulatory--stop--", "R1-1", None),
    ("regulatory--yield--", "R1-2", None),
    ("regulatory--maximum-speed-limit-15", "R2-1", "15 MPH"),
    ("regulatory--maximum-speed-limit-20", "R2-1", "20 MPH"),
    ("regulatory--maximum-speed-limit-25", "R2-1", "25 MPH"),
    ("regulatory--maximum-speed-limit-30", "R2-1", "30 MPH"),
    ("regulatory--maximum-speed-limit-35", "R2-1", "35 MPH"),
    ("regulatory--maximum-speed-limit-40", "R2-1", "40 MPH"),
    ("regulatory--maximum-speed-limit-45", "R2-1", "45 MPH"),
    ("regulatory--maximum-speed-limit-50", "R2-1", "50 MPH"),
    ("regulatory--maximum-speed-limit-55", "R2-1", "55 MPH"),
    ("complementary--maximum-speed-limit-15", "W13-1P", "15 MPH"),
    ("complementary--maximum-speed-limit-20", "W13-1P", "20 MPH"),
    ("complementary--maximum-speed-limit-25", "W13-1P", "25 MPH"),
    ("complementary--maximum-speed-limit-30", "W13-1P", "30 MPH"),
    ("regulatory--no-right-turn", "R3-1", None),
    ("regulatory--no-left-turn", "R3-2", None),
    ("regulatory--no-u-turn", "R3-4", None),
    ("regulatory--no-left-or-u-turn", "R3-2", "No Left/U-Turn"),
    ("regulatory--no-straight-through", "R3-27", None),
    ("regulatory--turn-left--", "R3-5L", None),
    ("regulatory--turn-right--", "R3-5R", None),
    ("regulatory--go-straight--", "R3-5A", None),
    ("regulatory--go-straight-or-turn-left", "R3-8", None),
    ("regulatory--go-straight-or-turn-right", "R3-8", None),
    ("regulatory--dual-lanes-", "R3-8", None),
    ("regulatory--lane-control", "R3-8", None),
    ("regulatory--bicycles-only", "R3-17", None),
    ("information--bike-route", "D11-1", None),
    ("regulatory--keep-right", "R4-7", None),
    ("regulatory--keep-left", "R4-8", None),
    ("complementary--keep-right", "R4-7", None),
    ("complementary--keep-left", "R4-8", None),
    ("regulatory--no-entry", "R5-1", None),
    ("regulatory--wrong-way", "R5-1a", None),
    ("regulatory--one-way-left", "R6-1", "Left"),
    ("regulatory--one-way-right", "R6-1", "Right"),
    ("regulatory--no-parking-or-no-stopping", "R7-1", "No Parking/Stopping"),
    ("regulatory--no-parking", "R7-1", None),
    ("regulatory--no-stopping", "R7-1", "No Stopping"),
    ("regulatory--do-not-block-intersection", "R10-7", None),
    ("regulatory--turn-on-red-prohibited", "R10-11", None),
    ("regulatory--no-turn-on-red", "R10-11", None),
    ("regulatory--pedestrians-only", "R9-3", None),
    ("warning--pedestrians-crossing", "W11-2", None),
    ("warning--school-zone", "S1-1", None),
    ("warning--children", "S1-1", None),
    ("warning--bicycles-crossing", "W11-1", None),
    ("warning--traffic-signals", "W3-3", None),
    ("warning--stop-ahead", "W3-1", None),
    ("warning--curve-left", "W1-2L", None),
    ("warning--curve-right", "W1-2R", None),
    ("warning--winding-road", "W1-5", None),
    ("warning--road-narrows", "W5-1", None),
    ("warning--added-lane", "W4-3", None),
    ("warning--merge", "W4-1", None),
    ("warning--divided-highway", "W6-1", None),
    ("complementary--chevron-left", "W1-8", "Left"),
    ("complementary--chevron-right", "W1-8", "Right"),
    ("complementary--one-direction-left", "W1-6", "Left"),
    ("complementary--one-direction-right", "W1-6", "Right"),
    ("complementary--obstacle-delineator", "OM3-L", None),
]

# Mapillary 3D point feature values -> SDS 16-asset taxonomy
MAPILLARY_POINT_MAP: dict[str, tuple[str, dict[str, Any]]] = {
    "object--fire-hydrant": ("fire_hydrant", {}),
    "object--street-light": ("streetlight", {}),
    "object--support--utility-pole": ("utility_pole", {}),
    "object--junction-box": ("traffic_signal_cabinet", {"width_ft": 2.5, "length_ft": 3.5}),
    "object--traffic-light--general-upright-front": ("traffic_signal_head", {"mount": "upright", "facing": "front"}),
    "object--traffic-light--general-upright-side": ("traffic_signal_head", {"mount": "upright", "facing": "side"}),
    "object--traffic-light--general-upright-back": ("traffic_signal_head", {"mount": "upright", "facing": "back"}),
    "object--traffic-light--general-single-front": ("traffic_signal_head", {"mount": "single", "facing": "front"}),
    "object--traffic-light--general-single-side": ("traffic_signal_head", {"mount": "single", "facing": "side"}),
    "object--traffic-light--general-single-back": ("traffic_signal_head", {"mount": "single", "facing": "back"}),
    "object--traffic-light--general-horizontal-front": ("traffic_signal_head", {"mount": "horizontal", "facing": "front"}),
    "object--traffic-light--general-horizontal-side": ("traffic_signal_head", {"mount": "horizontal", "facing": "side"}),
    "object--traffic-light--general-horizontal-back": ("traffic_signal_head", {"mount": "horizontal", "facing": "back"}),
    "object--traffic-light--cyclists-side": ("traffic_signal_head", {"mount": "bike_signal"}),
    "object--traffic-light--pedestrians-front": ("pedestrian_signal_equipment", {"kind": "ped_head"}),
    "object--traffic-light--pedestrians-side": ("pedestrian_signal_equipment", {"kind": "ped_head"}),
    "object--traffic-light--pedestrians-back": ("pedestrian_signal_equipment", {"kind": "ped_head"}),
    "object--support--traffic-sign-frame": ("signpost", {"post_type": "frame"}),
    "marking--discrete--arrow--left": ("pavement_marking", {"symbol_type": "left_turn_arrow", "color": "white"}),
    "marking--discrete--arrow--right": ("pavement_marking", {"symbol_type": "right_turn_arrow", "color": "white"}),
    "marking--discrete--arrow--straight": ("pavement_marking", {"symbol_type": "through_arrow", "color": "white"}),
    "marking--discrete--arrow--split-left-or-straight": ("pavement_marking", {"symbol_type": "through_left_arrow", "color": "white"}),
    "marking--discrete--arrow--split-right-or-straight": ("pavement_marking", {"symbol_type": "through_right_arrow", "color": "white"}),
    "marking--discrete--arrow--u-turn": ("pavement_marking", {"symbol_type": "u_turn_arrow", "color": "white"}),
    "marking--discrete--symbol--bicycle": ("pavement_marking", {"symbol_type": "bike_symbol", "color": "white"}),
    "marking--discrete--text--stop": ("pavement_marking", {"symbol_type": "stop_legend", "color": "white"}),
    "marking--discrete--text--school": ("pavement_marking", {"symbol_type": "school_legend", "color": "white"}),
    "marking--discrete--text--bus": ("pavement_marking", {"symbol_type": "bus_legend", "color": "white"}),
    "marking--discrete--text--slow": ("pavement_marking", {"symbol_type": "slow_legend", "color": "white"}),
    "marking--discrete--crosswalk-zebra": ("crosswalk", {"configuration": "continental", "width_ft": 10.0}),
    "construction--flat--crosswalk-plain": ("crosswalk", {"configuration": "transverse", "width_ft": 10.0}),
}


def map_sign_value(obj_value: str) -> tuple[str, str | None]:
    low = (obj_value or "").lower()
    for prefix, code, variant in MAPILLARY_SIGN_TO_MUTCD:
        if prefix in low:
            return code, variant
    if "regulatory--" in low:
        return "R-OTHER", obj_value
    if "warning--" in low:
        return "W-OTHER", obj_value
    return "D-OTHER", obj_value


def _fetch_vtp_tile(
    tile_set: str,
    z: int,
    x: int,
    y: int,
    token: str,
    *,
    only_layers: set[str] | None = None,
) -> dict[str, list[dict[str, Any]]]:
    url = f"{MAPILLARY_VTP_BASE}/{tile_set}/2/{z}/{x}/{y}?access_token={urllib.parse.quote(token)}"
    try:
        with urllib.request.urlopen(url, timeout=20) as resp:
            raw = resp.read()
        return decode_mvt_tile(raw, z, x, y, only_layers=only_layers)
    except Exception:
        raise MapillaryError(f"{tile_set} tile unavailable") from None


def _tile_bounds_wgs84(z: int, x: int, y: int) -> tuple[float, float, float, float]:
    n = 2.0 ** z
    w = x / n * 360.0 - 180.0
    e = (x + 1) / n * 360.0 - 180.0
    lat_n = math.degrees(math.atan(math.sinh(math.pi * (1.0 - 2.0 * y / n))))
    lat_s = math.degrees(math.atan(math.sinh(math.pi * (1.0 - 2.0 * (y + 1) / n))))
    return (w, lat_s, e, lat_n)


def _fetch_graph_api_bbox(
    bbox: tuple[float, float, float, float],
    token: str,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], list[dict[str, Any]]]:
    """Fetch both endpoints. A single failed endpoint invalidates the sample."""
    bounds = ",".join(f"{v:.6f}" for v in bbox)
    mf = {"bbox": bounds, "limit": 1000,
          "fields": "id,geometry,object_type,object_value,aligned_direction,first_seen_at,last_seen_at"}
    im = {"bbox": bounds, "limit": 250, "fields": "id,captured_at,geometry,compass_angle"}
    with ThreadPoolExecutor(max_workers=2) as pool:
        features = pool.submit(graph_rows, "map_features", mf, token)
        images = pool.submit(graph_rows, "images", im, token)
        mf_data, im_data = features.result(), images.result()

    signs_out, pts_out, imgs_out = [], [], []
    for row in mf_data:
        geom = row.get("geometry")
        if not geom or geom.get("type") != "Point":
            continue
        val = str(row.get("object_value") or "")
        otype = str(row.get("object_type") or "")
        feat = {
            "type": "Feature",
            "geometry": geom,
            "properties": {
                "id": str(row.get("id") or ""),
                "value": val,
                "aligned_direction": row.get("aligned_direction"),
                "first_seen_at": row.get("first_seen_at"),
                "last_seen_at": row.get("last_seen_at"),
            },
        }
        if otype in ("traffic_sign", "trafficsign") or any(val.startswith(p) for p in ("regulatory--", "warning--", "complementary--", "information--")):
            signs_out.append(feat)
        else:
            pts_out.append(feat)

    for row in im_data:
        geom = row.get("geometry")
        if not geom or geom.get("type") != "Point":
            continue
        imgs_out.append({
            "type": "Feature",
            "geometry": geom,
            "properties": {
                "id": str(row.get("id") or ""),
                "captured_at": row.get("captured_at") or 0,
                "compass_angle": row.get("compass_angle") or 0.0,
            },
        })
    return signs_out, pts_out, imgs_out


def fetch_mapillary_corridor_features(
    tiles_z14: list[tuple[int, int]],
    corridor_seg_grid: dict[tuple[int, int], list[tuple[tuple[float, float], tuple[float, float]]]],
    *,
    token: str | None = None,
    max_dist_ft: float = 65.0,
    bbox: tuple[float, float, float, float] | None = None,
) -> dict[str, Any]:
    """Pull real Mapillary 3D street-level CV detections and street-level photo index across
    a corridor via Mapillary v4 Graph API (OAuth) or VTP vector tiles, filtered tightly to the
    corridor right-of-way and deduplicated by physical separation."""
    tok = token or os.environ.get("MAPILLARY_ACCESS_TOKEN", "").strip()
    if not tok:
        return {"available": False, "status": "unconfigured", "reason": "MAPILLARY_ACCESS_TOKEN not set",
                "sources": [], "photo_count": 0}
    if bbox is None and not tiles_z14:
        return {"available": False, "status": "no_extent", "reason": "No area requested",
                "sources": [], "photo_count": 0}

    def nearest_corridor_seg(xy: tuple[float, float]) -> tuple[float, float]:
        """Return (min_dist_ft, road_bearing_deg_0_180) to the nearest corridor centerline segment."""
        gx, gy = int(math.floor(xy[0] / 300.0)), int(math.floor(xy[1] / 300.0))
        best_d = 1e9
        best_hdg = 90.0
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for a, b in corridor_seg_grid.get((gx + dx, gy + dy), ()):
                    vx, vy = b[0] - a[0], b[1] - a[1]
                    l2 = vx * vx + vy * vy
                    t = max(0.0, min(1.0, ((xy[0] - a[0]) * vx + (xy[1] - a[1]) * vy) / l2)) if l2 > 1e-9 else 0.0
                    d = math.hypot(xy[0] - (a[0] + t * vx), xy[1] - (a[1] + t * vy))
                    if d < best_d:
                        best_d = d
                        if l2 > 1e-6:
                            best_hdg = (math.degrees(math.atan2(vx, vy))) % 180.0
        return best_d, best_hdg

    # A successful empty bbox is valid. Never expand it to neighboring tiles.
    all_signs, all_pts, all_imgs = [], [], []
    try:
        if bbox is not None:
            all_signs, all_pts, all_imgs = _fetch_graph_api_bbox(bbox, tok)
        else:
            def fetch_bundle(xy: tuple[int, int]) -> tuple[list[dict[str, Any]], list[dict[str, Any]], list[dict[str, Any]]]:
                s_tile = _fetch_vtp_tile("mly_map_feature_traffic_sign", 14, xy[0], xy[1], tok, only_layers={"traffic_sign"})
                p_tile = _fetch_vtp_tile("mly_map_feature_point", 14, xy[0], xy[1], tok, only_layers={"point"})
                i_tile = _fetch_vtp_tile("mly1_public", 14, xy[0], xy[1], tok, only_layers={"image"})
                return (s_tile.get("traffic_sign", []), p_tile.get("point", []), i_tile.get("image", []))

            with ThreadPoolExecutor(max_workers=6) as pool:
                for s_list, p_list, i_list in pool.map(fetch_bundle, tiles_z14):
                    all_signs.extend(s_list)
                    all_pts.extend(p_list)
                    all_imgs.extend(i_list)

            if not all_signs and not all_pts and not all_imgs:
                bxs = [_tile_bounds_wgs84(14, tx, ty) for tx, ty in tiles_z14]
                union_bb = (
                    min(b[0] for b in bxs),
                    min(b[1] for b in bxs),
                    max(b[2] for b in bxs),
                    max(b[3] for b in bxs),
                )
                all_signs, all_pts, all_imgs = _fetch_graph_api_bbox(union_bb, tok)
    except MapillaryError as exc:
        return {"available": False, "status": "failed", "reason": str(exc),
                "sources": [], "photo_count": 0}

    photo_dates: list[str] = []
    # Index recent corridor street-level photos in a 100-ft spatial grid for 1-click photo provenance links
    photo_grid: dict[tuple[int, int], list[tuple[float, float, str, int, float]]] = {}
    corridor_photos = 0
    seen_img_ids: set[str] = set()
    for im in all_imgs:
        g = im.get("geometry") or {}
        if g.get("type") != "Point":
            continue
        pr = im.get("properties") or {}
        iid = str(pr.get("id") or "")
        if not iid or iid in seen_img_ids:
            continue
        lon, lat = g["coordinates"]
        xy = wgs84_to_epsg2229(lon, lat)
        if nearest_corridor_seg(xy)[0] > 80.0:
            continue
        seen_img_ids.add(iid)
        corridor_photos += 1
        day = capture_day(pr.get("captured_at"))
        if day:
            photo_dates.append(day)
        cell = (int(math.floor(xy[0] / 100.0)), int(math.floor(xy[1] / 100.0)))
        photo_grid.setdefault(cell, []).append((
            xy[0], xy[1], iid,
            int(pr["captured_at"]) if day else 0,
            float(pr.get("compass_angle") or 0.0),
        ))

    def nearest_photo_link(xy: tuple[float, float]) -> dict[str, Any] | None:
        gx, gy = int(math.floor(xy[0] / 100.0)), int(math.floor(xy[1] / 100.0))
        best = None
        best_score = 1e18
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for px, py, iid, ts, ang in photo_grid.get((gx + dx, gy + dy), ()):
                    d = math.hypot(xy[0] - px, xy[1] - py)
                    if d <= 90.0:
                        score = d - (ts / 1e12) * 15.0
                        if score < best_score:
                            best_score = score
                            best = {
                                "mapillary_photo_id": iid,
                                "nearest_photo_date": capture_day(ts),
                                "nearest_photo_distance_ft": round(d, 1),
                                "streetview_url": f"https://www.mapillary.com/app/?pKey={iid}",
                            }
        return best

    def evidence(pr: dict[str, Any], geometry: dict[str, Any]) -> dict[str, Any]:
        # A nearby camera does not establish when a specific asset was observed.
        return {"feature_id": str(pr.get("id") or ""),
                "source_coordinates": list(geometry["coordinates"]),
                "object_value": pr.get("value"),
                "aligned_direction": pr.get("aligned_direction"),
                "first_seen_at": pr.get("first_seen_at"), "last_seen_at": pr.get("last_seen_at")}

    # Raw sightings bucketed by asset type (before physical-spacing deduplication)
    raw_by_type: dict[str, list[tuple[tuple[float, float], str, dict[str, Any]]]] = {}
    seen_ids: set[str] = set()
    raw_total_sightings = 0

    # 1. Traffic signs from mly_map_feature_traffic_sign
    for idx, f in enumerate(all_signs):
        g = f.get("geometry") or {}
        if g.get("type") != "Point":
            continue
        pr = f.get("properties") or {}
        fid = str(pr.get("id") or f"mly-sign-{idx}")
        if fid in seen_ids:
            continue
        lon, lat = g["coordinates"]
        xy = wgs84_to_epsg2229(lon, lat)
        dist_cl, _ = nearest_corridor_seg(xy)
        if dist_cl > max_dist_ft:
            continue
        val = str(pr.get("value") or "")
        code, variant = map_sign_value(val)
        seen_ids.add(fid)
        raw_total_sightings += 1
        is_unresolved = code.endswith("-OTHER")
        final_code = "SIGN-OBS" if is_unresolved else code
        attrs: dict[str, Any] = {
            "mutcd_code": final_code,
            "mapillary_evidence": [evidence(pr, g)],
            "mapillary_class": val,
            "detection_source": "Mapillary Street-Level 3D CV",
            "unresolved": is_unresolved,
            "provenance": "observed_mapillary_3d_unresolved" if is_unresolved else "observed_mapillary_3d",
        }
        if variant:
            attrs["variant"] = variant if not is_unresolved else "Observed Sign"
        raw_by_type.setdefault("mutcd_sign", []).append((xy, final_code, {"id": f"mly-sign-{fid}", "attrs": attrs}))

    # 2. Street furniture, signal heads, ped signals, hydrants, streetlights, utility poles, arrows & crosswalks
    for idx, f in enumerate(all_pts):
        g = f.get("geometry") or {}
        if g.get("type") != "Point":
            continue
        pr = f.get("properties") or {}
        val = str(pr.get("value") or "")
        mapping = MAPILLARY_POINT_MAP.get(val)
        if not mapping:
            continue
        fid = str(pr.get("id") or f"mly-pt-{idx}")
        if fid in seen_ids:
            continue
        lon, lat = g["coordinates"]
        xy = wgs84_to_epsg2229(lon, lat)
        atype, extra = mapping
        lim = 36.0 if atype in ("pavement_marking", "crosswalk") else max_dist_ft
        dist_cl, seg_hdg = nearest_corridor_seg(xy)
        if dist_cl > lim:
            continue
        seen_ids.add(fid)
        raw_total_sightings += 1
        attrs = dict(extra)
        attrs["mapillary_evidence"] = [evidence(pr, g)]
        attrs["mapillary_class"] = val
        attrs["detection_source"] = "Mapillary Street-Level 3D CV"
        if atype == "crosswalk":
            attrs["_road_hdg"] = seg_hdg
        subkey = str(attrs.get("symbol_type") or "") if atype == "pavement_marking" else ""
        raw_by_type.setdefault(atype, []).append((xy, subkey, {"id": f"mly-{atype}-{fid}", "attrs": attrs}))

    # 3. Physical-spacing spatial clustering to collapse multi-pass Mapillary 3D sightings
    #    into clean, single real-world assets (preserving sighting counts + nearest streetview link)
    cluster_radius_ft = {
        "mutcd_sign": 26.0,
        "signpost": 24.0,
        "traffic_signal_head": 28.0,
        "pedestrian_signal_equipment": 24.0,
        "traffic_signal_cabinet": 42.0,
        "fire_hydrant": 45.0,
        "streetlight": 40.0,
        "utility_pole": 35.0,
        "pavement_marking": 24.0,
        "crosswalk": 38.0,
    }

    from .geo import epsg2229_to_wgs84

    by_type: dict[str, list[dict[str, Any]]] = {}
    for atype, items in sorted(raw_by_type.items()):
        rad = cluster_radius_ft.get(atype, 24.0)
        cell = max(rad, 20.0)
        # Cluster list: [sum_x, sum_y, count, subkey, first_item]
        clusters: list[list[Any]] = []
        grid: dict[tuple[int, int], list[int]] = {}
        for xy, subkey, payload in items:
            gx, gy = int(math.floor(xy[0] / cell)), int(math.floor(xy[1] / cell))
            best_ci = -1
            best_d = rad + 1.0
            for dx in (-1, 0, 1):
                for dy in (-1, 0, 1):
                    for ci in grid.get((gx + dx, gy + dy), ()):
                        cl = clusters[ci]
                        if cl[3] != subkey:
                            continue
                        cx = cl[0] / cl[2]
                        cy = cl[1] / cl[2]
                        d = math.hypot(xy[0] - cx, xy[1] - cy)
                        if d <= rad and d < best_d:
                            best_d = d
                            best_ci = ci
            if best_ci >= 0:
                cl = clusters[best_ci]
                cl[0] += xy[0]
                cl[1] += xy[1]
                cl[2] += 1
                cl[4]["attrs"]["mapillary_evidence"].extend(payload["attrs"]["mapillary_evidence"])
            else:
                ci = len(clusters)
                clusters.append([xy[0], xy[1], 1, subkey, payload])
                grid.setdefault((gx, gy), []).append(ci)

        out_feats: list[dict[str, Any]] = []
        for sum_x, sum_y, cnt, _subkey, payload in clusters:
            cx, cy = sum_x / cnt, sum_y / cnt
            attrs = dict(payload["attrs"])
            road_hdg = attrs.pop("_road_hdg", None)
            attrs["cv_sightings"] = cnt
            attrs["review_required"] = True
            attrs["asset_type"] = atype
            photo = nearest_photo_link((cx, cy))
            if photo:
                attrs.update(photo)
            if atype == "crosswalk":
                # Emit one street-perpendicular crosswalk LineString per cluster;
                # normalize.py will clip it cleanly between the actual opposite LA BOE curbs.
                if road_hdg is None:
                    _, road_hdg = nearest_corridor_seg((cx, cy))
                cw_hdg = (float(road_hdg) + 90.0) % 180.0
                rad_h = math.radians(cw_hdg)
                half_span = 18.0
                p0 = epsg2229_to_wgs84(cx - math.sin(rad_h) * half_span, cy - math.cos(rad_h) * half_span)
                p1 = epsg2229_to_wgs84(cx + math.sin(rad_h) * half_span, cy + math.cos(rad_h) * half_span)
                attrs["bearing_deg"] = round(cw_hdg, 1)
                attrs["width_ft"] = 10.0
                geom = {"type": "LineString", "coordinates": [[round(p0[0], 6), round(p0[1], 6)], [round(p1[0], 6), round(p1[1], 6)]]}
            else:
                lon, lat = epsg2229_to_wgs84(cx, cy)
                geom = {"type": "Point", "coordinates": [round(lon, 6), round(lat, 6)]}
            out_feats.append({
                "type": "Feature",
                "id": payload["id"],
                "properties": attrs,
                "geometry": geom,
            })
        by_type[atype] = out_feats

    # Build connector-ready sources list
    sources: list[dict[str, Any]] = []
    for atype, feats in sorted(by_type.items()):
        sources.append({
            "asset_type": atype,
            "source_name": "Mapillary Street-Level Imagery 3D CV",
            "capture_date": None,
            "source_system": "street_cv",
            "review_required": True,
            "model_name": "Mapillary-OpenSfM-3D-CV",
            "geojson": {"type": "FeatureCollection", "features": feats},
        })

    return {
        "available": True,
        "status": "ok" if all_imgs or all_pts or all_signs else "empty",
        "provider_images": len(all_imgs),
        "provider_features": len(all_signs) + len(all_pts),
        "photo_count": corridor_photos,
        "dated_photos": len(photo_dates),
        "first_photo_date": min(photo_dates, default=None),
        "last_photo_date": max(photo_dates, default=None),
        "raw_cv_sightings": raw_total_sightings,
        "feature_counts": {k: len(v) for k, v in sorted(by_type.items())},
        "total_cv_features": sum(len(v) for v in by_type.values()),
        "sources": sources,
    }
