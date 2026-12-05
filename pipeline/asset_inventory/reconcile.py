"""Cross-source spatial reconciliation, deduplication, and infrastructure relationship binding."""
from __future__ import annotations

from typing import Any

from .geo import (
    dist_ft,
    epsg2229_to_wgs84,
    project_point_to_polyline,
    slice_polyline_by_station,
    wgs84_to_epsg2229,
)
from .schema import ASSET_TAXONOMY, stable_asset_id


def _rank_key(obs: dict[str, Any]) -> tuple[int, str, float]:
    return (int(obs["authority_tier"]), str(obs.get("capture_date") or ""), float(obs.get("confidence", 0.0)))


def _is_point_asset(asset_type: str) -> bool:
    return asset_type in (
        "curb_ramp", "mutcd_sign", "signpost", "traffic_signal_pole",
        "traffic_signal_head", "traffic_signal_cabinet",
        "pedestrian_signal_equipment", "streetlight", "utility_pole", "fire_hydrant",
    )


def _merge_attributes(ordered_obs: list[dict[str, Any]]) -> dict[str, Any]:
    """Merge attributes with higher-authority sources taking precedence while filling missing fields."""
    merged: dict[str, Any] = {}
    for obs in reversed(ordered_obs):  # lowest authority first -> highest wins
        for k, v in (obs.get("attributes") or {}).items():
            if v is not None and v != "":
                merged[k] = v
    # Special rule for sidewalk presence: never turn 'present' or 'confirmed_absent' into 'occluded_unknown'
    states = [obs.get("attributes", {}).get("presence_state") for obs in ordered_obs]
    if "present" in states:
        merged["presence_state"] = "present"
    elif "confirmed_absent" in states:
        merged["presence_state"] = "confirmed_absent"
    elif "occluded_unknown" in states:
        merged["presence_state"] = "occluded_unknown"
    return merged


def _build_asset_record(asset_type: str, group: list[dict[str, Any]], discriminator: str = "") -> dict[str, Any]:
    ordered = sorted(group, key=_rank_key, reverse=True)
    primary = ordered[0]
    cx, cy = primary["centroid_xy_ft"]
    attrs = _merge_attributes(ordered)
    if asset_type == "mutcd_sign" and not discriminator:
        discriminator = str(attrs.get("mutcd_code") or "")
    aid = stable_asset_id(asset_type, cx, cy, discriminator)
    # Multi-source corroboration slightly boosts confidence bounded at 0.99
    max_conf = max(float(o["confidence"]) for o in ordered)
    distinct_sources = len({o["source_system"] for o in ordered})
    combined_conf = min(0.99, max_conf + 0.03 * (distinct_sources - 1))
    return {
        "id": aid,
        "asset_type": asset_type,
        "geometry": primary["geometry"],
        "centroid_xy_ft": [cx, cy],
        "confidence": round(combined_conf, 3),
        "primary_source": primary["source_name"],
        "capture_date": primary.get("capture_date") or "",
        "attributes": attrs,
        "relationships": {},
        "raw_observations": [
            {
                "source_system": o["source_system"],
                "source_name": o["source_name"],
                "source_id": o["source_id"],
                "capture_date": o.get("capture_date") or "",
                "confidence": o["confidence"],
                "license": o.get("license", ""),
                "geometry": o["geometry"],
                "attributes": o["attributes"],
            }
            for o in ordered
        ],
    }


def reconcile_observations(observations: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Deduplicate multi-source observations and bind engineering infrastructure relationships."""
    import math

    by_type: dict[str, list[dict[str, Any]]] = {}
    for obs in observations:
        by_type.setdefault(obs["asset_type"], []).append(obs)

    assets: list[dict[str, Any]] = []
    for asset_type, items in by_type.items():
        if _is_point_asset(asset_type):
            tol = float(ASSET_TAXONOMY[asset_type]["merge_radius_ft"])
            cell = max(tol, 15.0)
            sorted_items = sorted(items, key=_rank_key, reverse=True)
            clusters: list[list[dict[str, Any]]] = []
            cgrid: dict[tuple[int, int], list[int]] = {}
            for obs in sorted_items:
                ox, oy = obs["centroid_xy_ft"]
                gx, gy = int(math.floor(ox / cell)), int(math.floor(oy / cell))
                placed = False
                for dx in (-1, 0, 1):
                    for dy in (-1, 0, 1):
                        for ci in cgrid.get((gx + dx, gy + dy), ()):
                            cluster = clusters[ci]
                            cx, cy = cluster[0]["centroid_xy_ft"]
                            if asset_type == "mutcd_sign":
                                c_code = str(cluster[0]["attributes"].get("mutcd_code") or "").upper()
                                o_code = str(obs["attributes"].get("mutcd_code") or "").upper()
                                if c_code and o_code and c_code != o_code:
                                    continue
                            if dist_ft((ox, oy), (cx, cy)) <= tol:
                                cluster.append(obs)
                                placed = True
                                break
                        if placed:
                            break
                    if placed:
                        break
                if not placed:
                    ci = len(clusters)
                    clusters.append([obs])
                    cgrid.setdefault((gx, gy), []).append(ci)
            for cl in clusters:
                assets.append(_build_asset_record(asset_type, cl))
        else:
            for idx, obs in enumerate(sorted(items, key=_rank_key, reverse=True)):
                assets.append(_build_asset_record(asset_type, [obs], discriminator=f"{idx}:{obs['source_id']}"))

    _bind_relationships(assets)
    return assets


def _bind_relationships(assets: list[dict[str, Any]]) -> None:
    """Attach signs->signposts, mast_arms->poles, signal heads->arms/poles, ped equipment->poles, curb_color->curb."""
    signposts = [a for a in assets if a["asset_type"] == "signpost"]
    signs = [a for a in assets if a["asset_type"] == "mutcd_sign"]
    poles = [a for a in assets if a["asset_type"] == "traffic_signal_pole"]
    mast_arms = [a for a in assets if a["asset_type"] == "mast_arm"]
    heads = [a for a in assets if a["asset_type"] == "traffic_signal_head"]
    ped_eq = [a for a in assets if a["asset_type"] == "pedestrian_signal_equipment"]
    curbs = [a for a in assets if a["asset_type"] == "curb" and a["geometry"]["type"] == "LineString"]
    curb_colors = [a for a in assets if a["asset_type"] == "curb_color" and a["geometry"]["type"] == "LineString"]

    # 1. Associate MUTCD signs with nearest signpost (<= 6 ft), ordered top-to-bottom
    for sp in signposts:
        sp["relationships"]["panel_ids"] = []
    for s in signs:
        sx, sy = s["centroid_xy_ft"]
        best_sp, best_d = None, 6.0
        for sp in signposts:
            d = dist_ft((sx, sy), tuple(sp["centroid_xy_ft"]))
            if d <= best_d:
                best_d, best_sp = d, sp
        if best_sp:
            s["relationships"]["signpost_id"] = best_sp["id"]
            best_sp["relationships"]["panel_ids"].append(s["id"])
    for sp in signposts:
        sp["relationships"]["panel_ids"].sort(
            key=lambda pid: -float(next((x["attributes"].get("mount_height_ft", 7.0) for x in signs if x["id"] == pid), 7.0))
        )

    # 2. Anchor mast arms to nearest supporting signal pole (<= 10 ft)
    for pole in poles:
        pole["relationships"]["mast_arm_ids"] = []
        pole["relationships"]["signal_head_ids"] = []
        pole["relationships"]["ped_equipment_ids"] = []

    for arm in mast_arms:
        if arm["geometry"]["type"] != "LineString" or len(arm["geometry"]["coordinates"]) < 2:
            continue
        coords = arm["geometry"]["coordinates"]
        p0 = wgs84_to_epsg2229(coords[0][0], coords[0][1])
        p1 = wgs84_to_epsg2229(coords[-1][0], coords[-1][1])
        best_pole, best_d, reverse = None, 10.0, False
        for pole in poles:
            px, py = pole["centroid_xy_ft"]
            d0 = dist_ft((px, py), p0)
            d1 = dist_ft((px, py), p1)
            if min(d0, d1) <= best_d:
                best_d = min(d0, d1)
                best_pole = pole
                reverse = d1 < d0
        if best_pole:
            arm["relationships"]["supporting_pole_id"] = best_pole["id"]
            arm["relationships"]["signal_head_ids"] = []
            best_pole["relationships"]["mast_arm_ids"].append(arm["id"])
            best_pole["attributes"]["has_mast_arm"] = True
            tip = p0 if reverse else p1
            base_ll = list(epsg2229_to_wgs84(best_pole["centroid_xy_ft"][0], best_pole["centroid_xy_ft"][1]))
            tip_ll = list(epsg2229_to_wgs84(tip[0], tip[1]))
            arm["geometry"] = {"type": "LineString", "coordinates": [base_ll, tip_ll]}
            arm["centroid_xy_ft"] = [
                0.5 * (best_pole["centroid_xy_ft"][0] + tip[0]),
                0.5 * (best_pole["centroid_xy_ft"][1] + tip[1]),
            ]

    # 3. Associate signal heads with supporting mast arm (<= 10 ft) or signal pole (<= 10 ft)
    for head in heads:
        hx, hy = head["centroid_xy_ft"]
        best_arm, best_d, snap_pt = None, 10.0, None
        for arm in mast_arms:
            coords = arm["geometry"]["coordinates"]
            pts_xy = [wgs84_to_epsg2229(c[0], c[1]) for c in coords]
            proj, d, _ = project_point_to_polyline((hx, hy), pts_xy)
            if d <= best_d:
                best_d, best_arm, snap_pt = d, arm, proj
        if best_arm and snap_pt:
            head["relationships"]["mast_arm_id"] = best_arm["id"]
            if "supporting_pole_id" in best_arm["relationships"]:
                head["relationships"]["supporting_pole_id"] = best_arm["relationships"]["supporting_pole_id"]
            best_arm.setdefault("relationships", {}).setdefault("signal_head_ids", []).append(head["id"])
            ll = list(epsg2229_to_wgs84(snap_pt[0], snap_pt[1]))
            head["geometry"] = {"type": "Point", "coordinates": ll}
            head["centroid_xy_ft"] = [snap_pt[0], snap_pt[1]]
            continue
        best_pole, best_pd = None, 10.0
        for pole in poles:
            d = dist_ft((hx, hy), tuple(pole["centroid_xy_ft"]))
            if d <= best_pd:
                best_pd, best_pole = d, pole
        if best_pole:
            head["relationships"]["supporting_pole_id"] = best_pole["id"]
            best_pole["relationships"]["signal_head_ids"].append(head["id"])

    # 4. Associate pedestrian signal heads & push-buttons with nearest signal pole (<= 10 ft)
    for pe in ped_eq:
        px, py = pe["centroid_xy_ft"]
        best_pole, best_d = None, 10.0
        for pole in poles:
            d = dist_ft((px, py), tuple(pole["centroid_xy_ft"]))
            if d <= best_d:
                best_d, best_pole = d, pole
        if best_pole:
            pe["relationships"]["supporting_pole_id"] = best_pole["id"]
            best_pole["relationships"]["ped_equipment_ids"].append(pe["id"])

    # 5. Snap curb color segments cleanly onto their parent curb line (<= 6 ft)
    curb_xy_cache = [
        (c, [wgs84_to_epsg2229(p[0], p[1]) for p in c["geometry"]["coordinates"]])
        for c in curbs if len(c["geometry"]["coordinates"]) >= 2
    ]
    for cc in curb_colors:
        pts_xy = [wgs84_to_epsg2229(p[0], p[1]) for p in cc["geometry"]["coordinates"]]
        if len(pts_xy) < 2:
            continue
        best_curb, best_d, best_stas, best_curb_pts = None, 6.0, None, None
        for c, c_pts in curb_xy_cache:
            _, d0, s0 = project_point_to_polyline(pts_xy[0], c_pts)
            _, d1, s1 = project_point_to_polyline(pts_xy[-1], c_pts)
            avg_d = 0.5 * (d0 + d1)
            if avg_d <= best_d:
                best_d, best_curb, best_stas, best_curb_pts = avg_d, c, (s0, s1), c_pts
        if best_curb and best_stas and best_curb_pts:
            sliced = slice_polyline_by_station(best_curb_pts, best_stas[0], best_stas[1])
            if len(sliced) >= 2:
                cc["relationships"]["parent_curb_id"] = best_curb["id"]
                cc["attributes"]["station_start_ft"] = round(min(best_stas), 2)
                cc["attributes"]["station_end_ft"] = round(max(best_stas), 2)
                cc["geometry"] = {
                    "type": "LineString",
                    "coordinates": [list(epsg2229_to_wgs84(x, y)) for x, y in sliced],
                }
