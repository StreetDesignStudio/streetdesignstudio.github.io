"""Multi-source ingestion connectors (Municipal GIS, OSM Overpass, Mapillary v4, Aerial/Street CV)."""
from __future__ import annotations

import re
from typing import Any

from .geo import wgs84_to_epsg2229
from .schema import ASSET_TAXONOMY, SOURCE_AUTHORITY_TIER, resolve_mutcd_sign

# Mapillary v4 traffic-sign object_value -> (MUTCD/CA MUTCD code, optional variant)
MAPILLARY_SIGN_MAP: dict[str, tuple[str, str | None]] = {
    "regulatory--stop--g1": ("R1-1", None),
    "regulatory--yield--g1": ("R1-2", None),
    "regulatory--one-way-left--g1": ("R6-1", "Left"),
    "regulatory--one-way-right--g1": ("R6-1", "Right"),
    "regulatory--keep-right--g1": ("R4-7", None),
    "regulatory--no-left-turn--g1": ("R3-2", None),
    "regulatory--no-right-turn--g1": ("R3-1", None),
    "regulatory--no-u-turn--g1": ("R3-4", None),
    "regulatory--no-parking--g1": ("R7-1", None),
    "regulatory--bicycles-only--g1": ("R3-17", None),
    "warning--pedestrians-crossing--g4": ("W11-2", None),
    "warning--school-zone--g2": ("S1-1", None),
    "warning--curve-left--g1": ("W1-2", "Left"),
    "warning--curve-right--g1": ("W1-2", "Right"),
    "warning--reverse-curve-left--g1": ("W1-4", "Left"),
    "warning--reverse-curve-right--g1": ("W1-4", "Right"),
    "warning--traffic-signals--g3": ("W3-3", None),
    "warning--stop-ahead--g9": ("W3-1", None),
}

MAPILLARY_OBJECT_MAP: dict[str, tuple[str, dict[str, Any]]] = {
    "object--fire-hydrant": ("fire_hydrant", {}),
    "object--street-light": ("streetlight", {}),
    "object--support--utility-pole": ("utility_pole", {}),
    "object--support--traffic-sign-frame": ("signpost", {}),
    "object--traffic-light--pedestrians": ("pedestrian_signal_equipment", {"equipment_type": "ped_head"}),
    "object--traffic-light--general-vertical": ("traffic_signal_head", {"configuration": "ryg_vertical"}),
    "object--traffic-light--general-horizontal": ("traffic_signal_head", {"configuration": "ryg_horizontal"}),
    "object--junction-box": ("traffic_signal_cabinet", {}),
}

_SPEED_RE = re.compile(r"regulatory--maximum-speed-limit-(\d+)", re.I)


def _geom_centroid_xy(geometry: dict[str, Any]) -> tuple[float, float]:
    gtype = geometry.get("type")
    coords = geometry.get("coordinates")
    pts: list[tuple[float, float]] = []
    if gtype == "Point":
        pts = [(coords[0], coords[1])]
    elif gtype == "LineString":
        pts = [(p[0], p[1]) for p in coords]
    elif gtype == "Polygon":
        pts = [(p[0], p[1]) for p in coords[0]]
    elif gtype == "MultiLineString":
        pts = [(p[0], p[1]) for line in coords for p in line]
    elif gtype == "MultiPolygon":
        pts = [(p[0], p[1]) for poly in coords for p in poly[0]]
    assert pts, f"Empty geometry coordinates: {gtype}"
    lon = sum(p[0] for p in pts) / len(pts)
    lat = sum(p[1] for p in pts) / len(pts)
    return wgs84_to_epsg2229(lon, lat)


def _make_obs(
    asset_type: str,
    geometry: dict[str, Any],
    *,
    source_system: str,
    source_name: str,
    source_id: str,
    capture_date: str | None,
    confidence: float,
    attributes: dict[str, Any],
    license_name: str,
) -> dict[str, Any]:
    assert asset_type in ASSET_TAXONOMY, f"Out-of-scope asset type: {asset_type}"
    ex, ny = _geom_centroid_xy(geometry)
    return {
        "asset_type": asset_type,
        "geometry": geometry,
        "centroid_xy_ft": [ex, ny],
        "source_system": source_system,
        "authority_tier": SOURCE_AUTHORITY_TIER.get(source_system, 40),
        "source_name": source_name,
        "source_id": str(source_id),
        "capture_date": capture_date or "",
        "confidence": max(0.0, min(1.0, float(confidence))),
        "license": license_name,
        "attributes": dict(attributes),
    }


def build_overpass_query(bbox: tuple[float, float, float, float]) -> str:
    """Build a bounded Overpass QL query for all OSM-supported SDS priority asset types.
    bbox is (west, south, east, north) in WGS84 degrees."""
    west, south, east, north = bbox
    b = f"{south:.6f},{west:.6f},{north:.6f},{east:.6f}"
    return (
        "[out:json][timeout:25];\n"
        "(\n"
        f"  node[\"highway\"=\"traffic_signals\"]({b});\n"
        f"  node[\"highway\"=\"street_lamp\"]({b});\n"
        f"  node[\"emergency\"=\"fire_hydrant\"]({b});\n"
        f"  node[\"power\"=\"pole\"]({b});\n"
        f"  node[\"traffic_sign\"]({b});\n"
        f"  node[\"kerb\"]({b});\n"
        f"  node[\"highway\"=\"crossing\"]({b});\n"
        f"  way[\"highway\"=\"footway\"][\"footway\"~\"sidewalk|crossing\"]({b});\n"
        f"  way[\"barrier\"=\"kerb\"]({b});\n"
        f"  way[\"highway\"][\"sidewalk\"]({b});\n"
        ");\n"
        "out body geom;\n"
    )


def ingest_municipal_geojson(
    feature_collection: dict[str, Any],
    asset_type: str,
    *,
    source_name: str,
    capture_date: str | None = None,
    license_name: str = "Municipal Public Open Data (attribution retained)",
    source_system: str = "municipal_gis",
) -> list[dict[str, Any]]:
    """Ingest authoritative municipal GIS / existing SDS snapshot GeoJSON (Tier 1 priority)."""
    out: list[dict[str, Any]] = []
    for idx, feat in enumerate(feature_collection.get("features", [])):
        geom = feat.get("geometry")
        if not geom:
            continue
        props = dict(feat.get("properties") or {})
        sid = feat.get("id") or props.get("OBJECTID") or props.get("id") or f"{asset_type}-{idx}"
        out.append(_make_obs(
            asset_type,
            geom,
            source_system=source_system,
            source_name=source_name,
            source_id=str(sid),
            capture_date=props.get("capture_date") or capture_date,
            confidence=float(props.get("confidence", 0.96)),
            attributes=props,
            license_name=license_name,
        ))
    return out


def ingest_overpass_json(data: dict[str, Any], capture_date: str | None = None) -> list[dict[str, Any]]:
    """Parse Overpass API JSON elements into canonical observations without guessing missing sidewalks."""
    out: list[dict[str, Any]] = []
    for el in data.get("elements", []):
        tags = el.get("tags") or {}
        etype = el.get("type")
        sid = f"osm:{etype}/{el.get('id')}"
        if etype == "node" and "lon" in el and "lat" in el:
            pt = {"type": "Point", "coordinates": [float(el["lon"]), float(el["lat"])]}
            if tags.get("highway") == "traffic_signals":
                out.append(_make_obs(
                    "traffic_signal_pole", pt, source_system="osm_overpass",
                    source_name="OpenStreetMap (Overpass)", source_id=sid, capture_date=capture_date,
                    confidence=0.82, attributes={"osm_tags": tags, "direction": tags.get("traffic_signals:direction")},
                    license_name="ODbL 1.0",
                ))
            elif tags.get("highway") == "street_lamp":
                out.append(_make_obs(
                    "streetlight", pt, source_system="osm_overpass",
                    source_name="OpenStreetMap (Overpass)", source_id=sid, capture_date=capture_date,
                    confidence=0.80, attributes={"osm_tags": tags, "support": tags.get("lamp_mount")},
                    license_name="ODbL 1.0",
                ))
            elif tags.get("emergency") == "fire_hydrant":
                out.append(_make_obs(
                    "fire_hydrant", pt, source_system="osm_overpass",
                    source_name="OpenStreetMap (Overpass)", source_id=sid, capture_date=capture_date,
                    confidence=0.85, attributes={"hydrant_type": tags.get("fire_hydrant:type", "pillar")},
                    license_name="ODbL 1.0",
                ))
            elif tags.get("power") == "pole":
                out.append(_make_obs(
                    "utility_pole", pt, source_system="osm_overpass",
                    source_name="OpenStreetMap (Overpass)", source_id=sid, capture_date=capture_date,
                    confidence=0.80, attributes={"material": tags.get("material")},
                    license_name="ODbL 1.0",
                ))
            elif "kerb" in tags:
                if tags.get("kerb") in ("lowered", "flush"):
                    out.append(_make_obs(
                        "curb_ramp", pt, source_system="osm_overpass",
                        source_name="OpenStreetMap (Overpass)", source_id=sid, capture_date=capture_date,
                        confidence=0.78, attributes={"kerb": tags.get("kerb"), "tactile_paving": tags.get("tactile_paving")},
                        license_name="ODbL 1.0",
                    ))
            elif "traffic_sign" in tags:
                raw_code = str(tags["traffic_sign"]).replace("US:", "").split(";")[0].strip()
                resolved = resolve_mutcd_sign(raw_code)
                out.append(_make_obs(
                    "mutcd_sign", pt, source_system="osm_overpass",
                    source_name="OpenStreetMap (Overpass)", source_id=sid, capture_date=capture_date,
                    confidence=0.78, attributes={
                        "mutcd_code": resolved["code"] if resolved else raw_code,
                        "raw_tag": tags["traffic_sign"],
                        "facing_deg": _parse_float(tags.get("direction")),
                    }, license_name="ODbL 1.0",
                ))
            elif tags.get("highway") == "crossing":
                style = tags.get("crossing:markings") or tags.get("crossing") or "marked"
                out.append(_make_obs(
                    "crosswalk", pt, source_system="osm_overpass",
                    source_name="OpenStreetMap (Overpass)", source_id=sid, capture_date=capture_date,
                    confidence=0.76, attributes={"configuration": "continental" if "zebra" in style or "ladder" in style or "continental" in style else "transverse"},
                    license_name="ODbL 1.0",
                ))
        elif etype == "way" and el.get("geometry"):
            coords = [[float(g["lon"]), float(g["lat"])] for g in el["geometry"]]
            if len(coords) < 2:
                continue
            line = {"type": "LineString", "coordinates": coords}
            if tags.get("barrier") == "kerb":
                out.append(_make_obs(
                    "curb", line, source_system="osm_overpass",
                    source_name="OpenStreetMap (Overpass)", source_id=sid, capture_date=capture_date,
                    confidence=0.80, attributes={"kerb": tags.get("kerb")}, license_name="ODbL 1.0",
                ))
            elif tags.get("highway") == "footway" and tags.get("footway") == "sidewalk":
                out.append(_make_obs(
                    "sidewalk", line, source_system="osm_overpass",
                    source_name="OpenStreetMap (Overpass)", source_id=sid, capture_date=capture_date,
                    confidence=0.82, attributes={"presence_state": "present", "surface": tags.get("surface")},
                    license_name="ODbL 1.0",
                ))
            elif tags.get("highway") == "footway" and tags.get("footway") == "crossing":
                style = tags.get("crossing:markings") or tags.get("crossing") or "transverse"
                out.append(_make_obs(
                    "crosswalk", line, source_system="osm_overpass",
                    source_name="OpenStreetMap (Overpass)", source_id=sid, capture_date=capture_date,
                    confidence=0.80, attributes={
                        "configuration": "continental" if any(k in style for k in ("zebra", "ladder", "continental", "bar")) else "transverse",
                        "width_ft": _parse_float(tags.get("width")) or 10.0,
                    }, license_name="ODbL 1.0",
                ))
            elif "sidewalk" in tags:
                sw = str(tags["sidewalk"]).lower()
                # Explicitly distinguish confirmed_absent ('no'/'none') from unknown/occluded
                if sw in ("no", "none"):
                    state = "confirmed_absent"
                elif sw in ("both", "left", "right", "yes", "separate"):
                    state = "present"
                else:
                    state = "occluded_unknown"
                out.append(_make_obs(
                    "sidewalk", line, source_system="osm_overpass",
                    source_name="OpenStreetMap (Overpass)", source_id=sid, capture_date=capture_date,
                    confidence=0.75, attributes={"presence_state": state, "sidewalk_tag": sw},
                    license_name="ODbL 1.0",
                ))
    return out


def ingest_mapillary_geojson(feature_collection: dict[str, Any]) -> list[dict[str, Any]]:
    """Parse Mapillary v4 map_features / traffic_signs GeoJSON into canonical observations."""
    out: list[dict[str, Any]] = []
    for idx, feat in enumerate(feature_collection.get("features", [])):
        geom = feat.get("geometry")
        if not geom:
            continue
        props = feat.get("properties") or {}
        val = str(props.get("object_value") or props.get("value") or "").strip().lower()
        sid = props.get("id") or f"mapillary-{idx}"
        capture_date = props.get("last_seen_at") or props.get("first_seen_at") or ""
        conf = float(props.get("confidence", 0.72))

        speed_m = _SPEED_RE.match(val)
        if speed_m:
            out.append(_make_obs(
                "mutcd_sign", geom, source_system="mapillary",
                source_name="Mapillary v4 Traffic Signs", source_id=str(sid), capture_date=capture_date,
                confidence=conf, attributes={
                    "mutcd_code": "R2-1",
                    "variant": f"{speed_m.group(1)} MPH",
                    "facing_deg": _parse_float(props.get("aligned_direction") or props.get("compass_angle")),
                    "mapillary_value": val,
                }, license_name="Mapillary API / CC BY-SA 4.0 (vector metadata)",
            ))
            continue

        if val in MAPILLARY_SIGN_MAP:
            code, variant = MAPILLARY_SIGN_MAP[val]
            out.append(_make_obs(
                "mutcd_sign", geom, source_system="mapillary",
                source_name="Mapillary v4 Traffic Signs", source_id=str(sid), capture_date=capture_date,
                confidence=conf, attributes={
                    "mutcd_code": code,
                    "variant": variant,
                    "facing_deg": _parse_float(props.get("aligned_direction") or props.get("compass_angle")),
                    "mapillary_value": val,
                }, license_name="Mapillary API / CC BY-SA 4.0 (vector metadata)",
            ))
            continue

        if val in MAPILLARY_OBJECT_MAP:
            atype, extra = MAPILLARY_OBJECT_MAP[val]
            attrs = dict(extra)
            attrs["mapillary_value"] = val
            if props.get("aligned_direction") is not None:
                attrs["facing_deg"] = _parse_float(props.get("aligned_direction"))
            out.append(_make_obs(
                atype, geom, source_system="mapillary",
                source_name="Mapillary v4 Map Features", source_id=str(sid), capture_date=capture_date,
                confidence=conf, attributes=attrs,
                license_name="Mapillary API / CC BY-SA 4.0 (vector metadata)",
            ))
    return out


def ingest_cv_observations(
    feature_collection: dict[str, Any],
    *,
    source_system: str = "aerial_cv",
    model_name: str = "rt-detr+sam2",
    capture_date: str | None = None,
    license_name: str = "SDS Derived Engineering Observation",
) -> list[dict[str, Any]]:
    """Ingest raw aerial or street-level CV detections (YOLOX/RT-DETR/SAM2/GroundingDINO/PaddleOCR)."""
    out: list[dict[str, Any]] = []
    for idx, feat in enumerate(feature_collection.get("features", [])):
        geom = feat.get("geometry")
        if not geom:
            continue
        props = dict(feat.get("properties") or {})
        atype = props.get("asset_type")
        if atype not in ASSET_TAXONOMY:
            continue
        sid = feat.get("id") or props.get("detection_id") or f"{source_system}-{idx}"
        out.append(_make_obs(
            atype, geom, source_system=source_system,
            source_name=f"{source_system}:{model_name}",
            source_id=str(sid),
            capture_date=props.get("capture_date") or capture_date,
            confidence=float(props.get("confidence", 0.65)),
            attributes=props,
            license_name=license_name,
        ))
    return out


def _parse_float(val: Any) -> float | None:
    try:
        return float(val) if val is not None and val != "" else None
    except (TypeError, ValueError):
        return None
