"""Relational Engineering Intelligence, Endpoint-Based Crosswalk Logic & Missing-Asset Investigation.

Treats every intersection and corridor as a connected transportation engineering system
rather than disconnected object detections (Sections 5, 6, 7, 12).
100% deterministic and standalone — zero runtime AI dependency.
"""
from __future__ import annotations

import math
from collections import Counter
from typing import Any

from .geo import angle_diff_deg, bearing_deg, dist_ft, wgs84_to_epsg2229
from .representation_rules import classify_curb_ramp_family


def build_intersection_relationship_graph(
    intersection: dict[str, Any],
    nearby_ramps: list[dict[str, Any]],
    *,
    observed_crosswalks: int = 0,
    observed_stop_bars: int = 0,
    leg_bearings: list[float] | None = None,
    has_ped_signal_record: bool = False,
    driveways_near_corner: int = 0,
) -> dict[str, Any]:
    """Construct the relational engineering graph for one intersection and investigate missing assets."""
    lon = float(intersection["lon"])
    lat = float(intersection["lat"])
    ix_x, ix_y = wgs84_to_epsg2229(lon, lat)
    ctrl = str(intersection.get("control_type") or "uncontrolled")
    brgs = [float(b) for b in (leg_bearings or []) if b is not None]
    if not brgs:
        brgs = [0.0, 90.0, 180.0, 270.0]

    # 1. Assign every nearby curb ramp to its corner quadrant & classify into the 10 finite LA BOE/Caltrans families
    is_true_midblock = (
        len(brgs) <= 2
        and ctrl in ("pedestrian_beacon_hawkorrfb", "uncontrolled")
        and not intersection.get("street_2")
    )
    # If an arterial/collector intersection is signalized or stop-controlled with only 2 main-line bearings
    # (e.g., Arterial x Local street), derive the perpendicular cross-street approach bearings for crossing evaluation
    if len(brgs) <= 2 and not is_true_midblock:
        b0 = brgs[0]
        brgs = [round(b0 % 360.0, 1), round((b0 + 90.0) % 360.0, 1), round((b0 + 180.0) % 360.0, 1), round((b0 + 270.0) % 360.0, 1)]

    quadrant_buckets: dict[int, list[dict[str, Any]]] = {0: [], 1: [], 2: [], 3: []}
    for r in nearby_ramps:
        rx = float(r.get("x") if r.get("x") is not None else wgs84_to_epsg2229(float(r["lon"]), float(r["lat"]))[0])
        ry = float(r.get("y") if r.get("y") is not None else wgs84_to_epsg2229(float(r["lon"]), float(r["lat"]))[1])
        d = dist_ft((ix_x, ix_y), (rx, ry))
        if d > 120.0:
            continue
        ang = bearing_deg((ix_x, ix_y), (rx, ry))
        q = int(math.floor(ang / 90.0)) % 4  # 0=NE, 1=SE, 2=SW, 3=NW
        quadrant_buckets[q].append({**r, "x": rx, "y": ry, "dist_ft": round(d, 1), "quadrant": q, "bearing_from_ix": round(ang, 1)})

    classified_ramps: list[dict[str, Any]] = []
    family_counts: Counter[str] = Counter()
    for q, q_ramps in quadrant_buckets.items():
        n_q = len(q_ramps)
        for qr in q_ramps:
            fam = classify_curb_ramp_family(
                qr.get("props") or {},
                ramps_on_same_corner=n_q,
                is_median_location=(qr["dist_ft"] < 22.0 and n_q == 1),
                is_midblock=is_true_midblock,
            )
            family_counts[fam["family_id"]] += 1
            classified_ramps.append({
                "quadrant": q,
                "dist_ft": qr["dist_ft"],
                "family_id": fam["family_id"],
                "family_name": fam["name"],
                "standard_ref": fam["standard_ref"],
                "shared_crossings": fam["shared_crossings"],
                "infers_ada_compliance": False,
            })

    # 2. Endpoint-Based Crosswalk Reconstruction across radiating legs (Section 5)
    # Each leg crosses between two adjacent corner quadrants on left & right sides of the leg
    leg_crossings: list[dict[str, Any]] = []
    crossing_class_counts: Counter[str] = Counter()
    obs_cw_budget = int(observed_crosswalks or 0)

    for idx, b in enumerate(brgs[:4]):
        rad = math.radians(b)
        fx, fy = math.sin(rad), math.cos(rad)
        nx, ny = math.cos(rad), -math.sin(rad)  # right normal
        left_ramps = 0
        right_ramps = 0
        for q_ramps in quadrant_buckets.values():
            for qr in q_ramps:
                dx, dy = qr["x"] - ix_x, qr["y"] - ix_y
                along = dx * fx + dy * fy
                lat_off = dx * nx + dy * ny
                if 5.0 <= along <= 95.0:
                    if 8.0 <= lat_off <= 75.0:
                        right_ramps += 1
                    elif -75.0 <= lat_off <= -8.0:
                        left_ramps += 1

        has_pair = left_ramps >= 1 and right_ramps >= 1
        has_lone = (left_ramps >= 1) ^ (right_ramps >= 1)
        is_marked = obs_cw_budget > 0 and (has_pair or idx < obs_cw_budget)
        if is_marked:
            obs_cw_budget -= 1

        if is_marked and has_pair:
            c_class = "observed_marked_crosswalk"
        elif is_marked and not has_pair:
            c_class = "unresolved_crossing"
        elif (not is_marked) and has_pair:
            c_class = "inferred_pedestrian_connection"
        elif has_lone:
            c_class = "unresolved_crossing"
        else:
            c_class = "unmarked_crossing"

        crossing_class_counts[c_class] += 1
        leg_crossings.append({
            "leg_bearing_deg": round(b, 1),
            "left_ramps": left_ramps,
            "right_ramps": right_ramps,
            "opposing_endpoints_paired": has_pair,
            "marking_observed": is_marked,
            "crossing_classification": c_class,
        })

    # 3. Active Missing-Asset Investigation Logic (Section 12 — NEVER fabricates missing assets!)
    missing_investigations: list[dict[str, Any]] = []
    total_ramps = len(classified_ramps)
    occ = float(intersection.get("shadow_canopy_frac") or 0.0)

    if ctrl == "signalized" and total_ramps < 2:
        missing_investigations.append({
            "code": "signal_missing_curb_ramps",
            "severity": "high",
            "trigger": f"Signalized intersection with only {total_ramps} authoritative BOE curb ramp(s) within 120 ft.",
            "action": "Investigate street-level imagery & LA BOE S-442-5 records for unindexed corner ramps.",
        })
    if crossing_class_counts["unresolved_crossing"] > 0:
        missing_investigations.append({
            "code": "crosswalk_ramp_endpoint_mismatch",
            "severity": "medium",
            "trigger": f"{crossing_class_counts['unresolved_crossing']} leg(s) have a marked crosswalk without paired ramps or a lone ramp lacking an opposing access point.",
            "action": "Inspect opposing curb face on 4-inch LARIAC6 / street-level imagery before finalizing crossing.",
        })
    if ctrl in ("signalized", "all_way_stop") and int(observed_stop_bars or 0) == 0 and occ < 0.35:
        missing_investigations.append({
            "code": "controlled_approach_missing_stop_bar",
            "severity": "medium",
            "trigger": f"{ctrl} intersection on clear imagery (occ={round(occ*100)}%) has 0 detected approach stop bars.",
            "action": "Verify whether limit lines are worn/faded or set back beyond 56 ft on Z20 aerial.",
        })
    if ctrl == "signalized" and int(observed_crosswalks or 0) >= 1 and not has_ped_signal_record:
        missing_investigations.append({
            "code": "signal_missing_ped_equipment_verification",
            "severity": "low",
            "trigger": "Signalized intersection with marked crosswalk(s) has no street-level verified ped head / APS push-button inventory yet.",
            "action": "Queue street-level imagery pass to associate ped signal heads & APS push buttons with crossings.",
        })
    if driveways_near_corner >= 1:
        missing_investigations.append({
            "code": "corner_driveway_curb_return_proximity",
            "severity": "info",
            "trigger": f"{driveways_near_corner} driveway opening(s) within intersection approach influence zone.",
            "action": "Enforce standardized 90-degree curb opening outside tangential curb return arc.",
        })

    return {
        "intersection_id": intersection.get("id") or intersection.get("intx_id"),
        "control_type": ctrl,
        "leg_count": len(brgs),
        "ramps_classified_count": total_ramps,
        "ramp_family_counts": dict(sorted(family_counts.items())),
        "crossing_classifications": dict(sorted(crossing_class_counts.items())),
        "leg_crossings": leg_crossings,
        "missing_asset_investigations": missing_investigations,
        "missing_asset_count": len(missing_investigations),
        "relationships_verified": {
            "ramps_paired_to_crossings": crossing_class_counts["observed_marked_crosswalk"] + crossing_class_counts["inferred_pedestrian_connection"],
            "unresolved_crossings": crossing_class_counts["unresolved_crossing"],
        },
    }
