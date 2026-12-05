"""Engineering geometry normalization & reconstruction layer for SDS existing-conditions assets.

Converts raw GIS/OSM/Mapillary/CV observations into clean, standardized CAD-ready engineering geometry
without inventing missing infrastructure or redesigning observed nonstandard conditions.
"""
from __future__ import annotations

import math
from typing import Any

from .geo import (
    angle_diff_deg,
    arc_bulge,
    bearing_deg,
    dist_ft,
    douglas_peucker,
    epsg2229_to_wgs84,
    fit_circle_least_squares,
    offset_polyline,
    oriented_rectangle,
    point_to_segment_projection,
    wgs84_to_epsg2229,
)
from .schema import ASSET_TAXONOMY, CURB_COLOR_STYLE, resolve_catalog_block, resolve_mutcd_sign


def _to_xy(coords: list[list[float]]) -> list[tuple[float, float]]:
    return [wgs84_to_epsg2229(c[0], c[1]) for c in coords]


def _to_ll(pts: list[tuple[float, float]]) -> list[list[float]]:
    return [[round(lon, 7), round(lat, 7)] for lon, lat in (epsg2229_to_wgs84(x, y) for x, y in pts)]


def _bridge_faded_solid_markings(markings: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Bridge collinear faded solid line fragments across small wear gaps (<=12 ft).
    Never converts observed broken/dashed markings into solid lines."""
    solids: list[dict[str, Any]] = []
    others: list[dict[str, Any]] = []
    for m in markings:
        attrs = m["attributes"]
        pat = str(attrs.get("pattern") or "").lower()
        if m["geometry"]["type"] == "LineString" and pat in ("solid", "faded_solid", "double_yellow"):
            solids.append(m)
        else:
            others.append(m)

    used = [False] * len(solids)
    merged: list[dict[str, Any]] = []
    for i, base in enumerate(solids):
        if used[i]:
            continue
        used[i] = True
        b_attrs = base["attributes"]
        b_color = str(b_attrs.get("color") or "white").lower()
        b_pat = str(b_attrs.get("pattern") or "solid").lower()
        pts = douglas_peucker(_to_xy(base["geometry"]["coordinates"]), 0.12)
        if len(pts) < 2:
            merged.append(base)
            continue
        b_hdg = bearing_deg(pts[0], pts[-1])
        combined_obs = list(base["raw_observations"])
        bridged = False

        changed = True
        while changed:
            changed = False
            for j, cand in enumerate(solids):
                if used[j]:
                    continue
                c_attrs = cand["attributes"]
                if str(c_attrs.get("color") or "white").lower() != b_color:
                    continue
                if str(c_attrs.get("pattern") or "solid").lower() != b_pat:
                    continue
                c_pts = douglas_peucker(_to_xy(cand["geometry"]["coordinates"]), 0.12)
                if len(c_pts) < 2:
                    continue
                c_hdg = bearing_deg(c_pts[0], c_pts[-1])
                if angle_diff_deg(b_hdg, c_hdg, undirected=True) > 6.0:
                    continue
                # Check end-to-end wear gap <= 12 ft and lateral offset <= 0.75 ft
                pairs = [
                    (pts[-1], c_pts[0], lambda: pts + c_pts),
                    (pts[-1], c_pts[-1], lambda: pts + list(reversed(c_pts))),
                    (pts[0], c_pts[-1], lambda: c_pts + pts),
                    (pts[0], c_pts[0], lambda: list(reversed(c_pts)) + pts),
                ]
                for ea, eb, join_fn in pairs:
                    gap = dist_ft(ea, eb)
                    if gap <= 12.0:
                        # Verify collinearity (lateral deviation of eb from base axis)
                        rad = math.radians(b_hdg)
                        ux, uy = math.sin(rad), math.cos(rad)
                        lat_err = abs((eb[0] - ea[0]) * uy - (eb[1] - ea[1]) * ux)
                        if lat_err <= 0.75:
                            pts = douglas_peucker(join_fn(), 0.15)
                            b_hdg = bearing_deg(pts[0], pts[-1])
                            combined_obs.extend(cand["raw_observations"])
                            used[j] = True
                            bridged = True
                            changed = True
                            break
                if changed:
                    break

        rec = dict(base)
        rec["raw_observations"] = combined_obs
        rec["geometry"] = {"type": "LineString", "coordinates": _to_ll(pts)}
        rec.setdefault("_norm_notes", [])
        if bridged:
            rec["_norm_notes"].append("faded_solid_bridged")
        merged.append(rec)

    return merged + others


def _normalize_pavement_marking(asset: dict[str, Any]) -> None:
    attrs = asset["attributes"]
    notes: list[str] = list(asset.pop("_norm_notes", []))
    pat = str(attrs.get("pattern") or "").lower()
    sym = attrs.get("symbol_type")

    # 1. Pavement arrows & legends -> bind official SDS Caltrans A24A-E catalog block
    if sym:
        block = resolve_catalog_block("pavement_marking", attrs)
        asset["normalized"] = {
            "actions": notes + ["snapped_to_official_marking_block"],
            "standard_ref": "CA MUTCD Ch. 3B / Caltrans Standard Plans A24A-A24E",
            "catalog_block_id": block,
            "cad_layer": "E-PMARK",
            "linetype": "CONTINUOUS",
            "color": "#FFFFFF",
            "aci": 7,
        }
        return

    if asset["geometry"]["type"] != "LineString" or len(asset["geometry"]["coordinates"]) < 2:
        asset["normalized"] = {
            "actions": notes,
            "standard_ref": "CA MUTCD Ch. 3B",
            "catalog_block_id": None,
            "cad_layer": "E-PMARK",
            "linetype": "CONTINUOUS",
            "color": "#FFFFFF",
            "aci": 7,
        }
        return

    pts = douglas_peucker(_to_xy(asset["geometry"]["coordinates"]), 0.15)
    color_name = str(attrs.get("color") or ("yellow" if "yellow" in pat else "white")).lower()
    hex_col, aci = ("#FACC15", 2) if color_name == "yellow" else ("#FFFFFF", 7)

    # 2. Double-yellow centerline -> paired parallel lines spaced 4 in (0.333 ft -> ±0.167 ft)
    if pat == "double_yellow":
        left_line = offset_polyline(pts, -0.167)
        right_line = offset_polyline(pts, 0.167)
        asset["geometry"] = {"type": "MultiLineString", "coordinates": [_to_ll(left_line), _to_ll(right_line)]}
        asset["normalized"] = {
            "actions": notes + ["double_yellow_paired"],
            "standard_ref": "CA MUTCD Detail 21/22 (two 4-in yellow lines, 4-in gap)",
            "catalog_block_id": None,
            "cad_layer": "E-PMARK-CL",
            "linetype": "CONTINUOUS",
            "width_in": 4.0,
            "pair_gap_in": 4.0,
            "color": "#FACC15",
            "aci": 2,
        }
        return

    # 3. Broken / dashed lane lines -> clean uniform dash/gap pattern along observed axis (NEVER made solid)
    if pat in ("broken", "dashed", "bike_dashed", "lane_line"):
        dash_ft = float(attrs.get("dash_ft") or (4.0 if pat == "bike_dashed" else 7.0))
        gap_ft = float(attrs.get("gap_ft") or (8.0 if pat == "bike_dashed" else 17.0))
        a, b = pts[0], pts[-1]
        total_len = dist_ft(a, b)
        ux = (b[0] - a[0]) / max(1e-6, total_len)
        uy = (b[1] - a[1]) / max(1e-6, total_len)
        segments: list[list[list[float]]] = []
        s = 0.0
        while s < total_len - 0.5:
            e = min(total_len, s + dash_ft)
            p0 = (a[0] + ux * s, a[1] + uy * s)
            p1 = (a[0] + ux * e, a[1] + uy * e)
            segments.append(_to_ll([p0, p1]))
            s += dash_ft + gap_ft
        if segments:
            asset["geometry"] = {"type": "MultiLineString", "coordinates": segments}
        lt = "BIKELN" if pat == "bike_dashed" else "LANELN"
        asset["normalized"] = {
            "actions": notes + ["broken_pattern_regularized"],
            "standard_ref": "CA MUTCD Detail 9 (7'/17') / Detail 39A (4'/8')" if pat != "bike_dashed" else "CA MUTCD Detail 39A (4' stripe / 8' gap)",
            "catalog_block_id": None,
            "cad_layer": "E-PMARK",
            "linetype": lt,
            "dash_ft": dash_ft,
            "gap_ft": gap_ft,
            "color": hex_col,
            "aci": aci,
        }
        return

    # 4. Solid line
    asset["geometry"] = {"type": "LineString", "coordinates": _to_ll(pts)}
    asset["normalized"] = {
        "actions": notes + ["polyline_simplified"],
        "standard_ref": "CA MUTCD Ch. 3B / LADOT MPP 531",
        "catalog_block_id": None,
        "cad_layer": "E-PMARK",
        "linetype": "CONTINUOUS",
        "width_in": float(attrs.get("width_in") or 4.0),
        "color": hex_col,
        "aci": aci,
    }


def _normalize_crosswalk(asset: dict[str, Any]) -> None:
    """Regularize crosswalk into clean transverse (2 parallel bars) or continental (24-in bars) polygons."""
    attrs = asset["attributes"]
    cfg = str(attrs.get("configuration") or "continental").lower()
    width_ft = float(attrs.get("width_ft") or 10.0)
    g = asset["geometry"]
    if g["type"] == "LineString" and len(g["coordinates"]) >= 2:
        pts = _to_xy(g["coordinates"])
        a, b = pts[0], pts[-1]
    else:
        cx, cy = asset["centroid_xy_ft"]
        hdg = float(attrs.get("bearing_deg") or 90.0)
        span = float(attrs.get("length_ft") or 36.0)
        rad = math.radians(hdg)
        a = (cx - math.sin(rad) * span / 2.0, cy - math.cos(rad) * span / 2.0)
        b = (cx + math.sin(rad) * span / 2.0, cy + math.cos(rad) * span / 2.0)

    span_ft = max(6.0, dist_ft(a, b))
    hdg = bearing_deg(a, b)
    rad = math.radians(hdg)
    ux, uy = math.sin(rad), math.cos(rad)
    vx, vy = math.cos(rad), -math.sin(rad)  # perpendicular

    bars_ll: list[list[list[list[float]]]] = []
    if cfg in ("continental", "high_visibility", "ladder"):
        bar_w = float(attrs.get("bar_width_ft") or 2.0)  # 24 in per LADOT S-481.1 / CA MUTCD 3C.03
        pitch = float(attrs.get("bar_pitch_ft") or 5.0)  # 2 ft bar + 3 ft gap (or 2'+4'=6')
        count = max(2, int(round(span_ft / pitch)))
        actual_pitch = span_ft / count
        for i in range(count):
            dist_along = (i + 0.5) * actual_pitch
            ctr = (a[0] + ux * dist_along, a[1] + uy * dist_along)
            rect = oriented_rectangle(ctr, width_ft, bar_w, (hdg + 90.0) % 360.0)
            bars_ll.append([_to_ll(rect)])
        std_ref = "LADOT S-481.1 / CA MUTCD §3C.03 (Continental 24-in bars)"
        action = "continental_bars_regularized"
    else:
        # Transverse 2-line crosswalk (12-in bars along both edges of crosswalk width)
        line_w = 1.0
        mid = (0.5 * (a[0] + b[0]), 0.5 * (a[1] + b[1]))
        for sign in (-1.0, 1.0):
            off = sign * (width_ft / 2.0)
            ctr = (mid[0] + vx * off, mid[1] + vy * off)
            rect = oriented_rectangle(ctr, span_ft, line_w, hdg)
            bars_ll.append([_to_ll(rect)])
        std_ref = "LADOT S-481.0 / CA MUTCD §3C.03 (Transverse 12-in lines)"
        action = "transverse_bars_regularized"

    asset["geometry"] = {"type": "MultiPolygon", "coordinates": bars_ll}
    asset["normalized"] = {
        "actions": [action],
        "standard_ref": std_ref,
        "catalog_block_id": None,
        "cad_layer": "E-XWALK",
        "linetype": "CONTINUOUS",
        "configuration": cfg,
        "bar_count": len(bars_ll),
        "width_ft": round(width_ft, 2),
        "span_ft": round(span_ft, 2),
        "color": "#FFFFFF",
        "aci": 7,
    }


def _normalize_curb(asset: dict[str, Any]) -> None:
    """Simplify curb polyline and fit circular-arc curb return when >=3 corner vertices support it."""
    if asset["geometry"]["type"] != "LineString" or len(asset["geometry"]["coordinates"]) < 2:
        asset["normalized"] = {"actions": [], "standard_ref": "LA BOE / Caltrans Curb", "cad_layer": "E-CURB", "color": "#94A3B8", "aci": 8}
        return
    raw_pts = _to_xy(asset["geometry"]["coordinates"])
    clean_pts = douglas_peucker(raw_pts, 0.15)
    actions = ["polyline_simplified"]
    bulges = [0.0] * len(clean_pts)
    arc_meta: dict[str, Any] | None = None

    # Detect circular curb return if polyline has >= 4 vertices and turns smoothly (>= 30 deg total turn)
    if len(raw_pts) >= 4:
        fit = fit_circle_least_squares(raw_pts)
        if fit is not None:
            center, radius, rmse = fit
            total_turn = angle_diff_deg(bearing_deg(raw_pts[0], raw_pts[1]), bearing_deg(raw_pts[-2], raw_pts[-1]), undirected=False)
            if 4.0 <= radius <= 65.0 and rmse <= 0.35 and total_turn >= 30.0:
                # Replace dense noisy corner vertices with exact 2-vertex AutoCAD arc segment (start->end + bulge)!
                b = arc_bulge(raw_pts[0], raw_pts[-1], center, raw_pts[len(raw_pts) // 2])
                clean_pts = [raw_pts[0], raw_pts[-1]]
                bulges = [round(b, 6), 0.0]
                actions.append("circular_arc_return_fitted")
                arc_meta = {
                    "radius_ft": round(radius, 2),
                    "fit_rmse_ft": round(rmse, 3),
                    "center_epsg2229_ft": [round(center[0], 2), round(center[1], 2)],
                    "bulge": round(b, 6),
                }

    asset["geometry"] = {"type": "LineString", "coordinates": _to_ll(clean_pts)}
    asset["normalized"] = {
        "actions": actions,
        "standard_ref": "LA BOE Standard Plan S-410 / Curb Return Geometry",
        "catalog_block_id": None,
        "cad_layer": "E-CURB",
        "linetype": "CONTINUOUS",
        "bulges": bulges,
        "curb_return_arc": arc_meta,
        "color": "#94A3B8",
        "aci": 8,
    }


def _normalize_generic(asset: dict[str, Any]) -> None:
    atype = asset["asset_type"]
    spec = ASSET_TAXONOMY[atype]
    attrs = asset["attributes"]
    actions: list[str] = []
    block_id = resolve_catalog_block(atype, attrs)
    color, aci = spec["color"], spec["aci"]
    std_ref = "SDS Existing Conditions Schema v1"

    if atype == "mutcd_sign":
        sign = resolve_mutcd_sign(attrs.get("mutcd_code"))
        if sign:
            attrs["mutcd_code"] = sign["code"]
            attrs["sign_descriptor"] = sign.get("descriptor")
            attrs["sign_svg"] = sign.get("svg")
            attrs["sign_url"] = sign.get("url")
            actions.append("validated_mutcd_catalog_sign")
            std_ref = f"CA MUTCD / Federal MUTCD ({sign['code']})"
    elif atype == "curb_color":
        c_name = str(attrs.get("curb_color") or attrs.get("color") or "red").lower()
        color, aci = CURB_COLOR_STYLE.get(c_name, ("#EF4444", 1))
        if "parent_curb_id" in asset.get("relationships", {}):
            actions.append("snapped_to_parent_curb")
        std_ref = "CA Vehicle Code §21458 / LADOT Curb Paint"
    elif atype == "mast_arm":
        if "supporting_pole_id" in asset.get("relationships", {}):
            actions.append("anchored_to_supporting_pole")
        if asset["geometry"]["type"] == "LineString" and len(asset["geometry"]["coordinates"]) >= 2:
            pts = _to_xy(asset["geometry"]["coordinates"])
            attrs["length_ft"] = round(dist_ft(pts[0], pts[-1]), 1)
            attrs["bearing_deg"] = round(bearing_deg(pts[0], pts[-1]), 1)
        std_ref = "Caltrans Standard Plans ES-7 / LADOT Signal Mast Arm"
    elif atype == "traffic_signal_cabinet":
        if asset["geometry"]["type"] == "Point":
            cx, cy = asset["centroid_xy_ft"]
            hdg = float(attrs.get("bearing_deg") or 0.0)
            w = float(attrs.get("width_ft") or 2.5)
            l = float(attrs.get("length_ft") or 3.5)
            rect = oriented_rectangle((cx, cy), l, w, hdg)
            asset["geometry"] = {"type": "Polygon", "coordinates": [_to_ll(rect)]}
            actions.append("oriented_cabinet_footprint_fitted")
        std_ref = "Caltrans ES-1B / Type 332/336 Controller Cabinet"
    cad_layer = spec["cad_layer"]
    linetype = spec["linetype"]
    if atype == "sidewalk":
        state = attrs.get("presence_state", "occluded_unknown")
        actions.append(f"sidewalk_state_{state}")
        if state == "confirmed_absent":
            color, aci, cad_layer, linetype = "#F97316", 30, "E-SIDEWALK-ABSENT", "DASHED"
        elif state == "occluded_unknown":
            color, aci, cad_layer, linetype = "#64748B", 8, "E-SIDEWALK-OCCLUDED", "DASHED"
        std_ref = "ADA PROWAG / LA BOE Sidewalk Continuity"
    elif atype == "curb_ramp":
        std_ref = "ADA Standards Ch. 4 / Caltrans Standard Plan A88A"
    elif atype == "streetlight":
        std_ref = "LA BSL / Caltrans ES-1A Luminaire Standard"

    asset["normalized"] = {
        "actions": actions or ["standardized_representation"],
        "standard_ref": std_ref,
        "catalog_block_id": block_id,
        "cad_layer": cad_layer,
        "linetype": linetype,
        "color": color,
        "aci": aci,
    }


def normalize_assets(reconciled_assets: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Run full engineering normalization across all 16 reconciled asset types."""
    markings = [a for a in reconciled_assets if a["asset_type"] == "pavement_marking"]
    rest = [a for a in reconciled_assets if a["asset_type"] != "pavement_marking"]

    bridged_markings = _bridge_faded_solid_markings(markings)
    all_assets = bridged_markings + rest

    for asset in all_assets:
        atype = asset["asset_type"]
        if atype == "pavement_marking":
            _normalize_pavement_marking(asset)
        elif atype == "crosswalk":
            _normalize_crosswalk(asset)
        elif atype == "curb":
            _normalize_curb(asset)
        else:
            _normalize_generic(asset)

    return all_assets
