"""Canonical 16-asset taxonomy, stable IDs, and SDS catalog/CAD block resolution."""
from __future__ import annotations

import hashlib
import json
from functools import lru_cache
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent.parent
SCHEMA_VERSION = "sds.existing-conditions.v1"

# Strict 16-asset taxonomy per SDS Existing Conditions scope (no pavement deterioration/condition scoring).
# Layers, ACI colors, and linetypes follow LADOT Drafting Standards for Striping and Signal Plans (Feb 2005, Plates 8–10).
ASSET_TAXONOMY: dict[str, dict[str, Any]] = {
    "pavement_marking": {
        "cad_layer": "E-STRP", "aci": 6, "color": "#FF00FF", "linetype": "CONTINUOUS",
        "geometry_types": ("LineString", "MultiLineString", "Polygon", "Point"),
        "default_block": None,
        "merge_radius_ft": 4.0,
    },
    "crosswalk": {
        "cad_layer": "E-STRP", "aci": 6, "color": "#FF00FF", "linetype": "CONTINUOUS",
        "geometry_types": ("Polygon", "MultiPolygon", "LineString"),
        "default_block": None,
        "merge_radius_ft": 10.0,
    },
    "sidewalk": {
        "cad_layer": "E-PL", "aci": 2, "color": "#FFFF00", "linetype": "CONTINUOUS",
        "geometry_types": ("LineString", "Polygon"),
        "default_block": None,
        "merge_radius_ft": 6.0,
    },
    "curb": {
        "cad_layer": "E-CURB", "aci": 4, "color": "#00FFFF", "linetype": "CONTINUOUS",
        "geometry_types": ("LineString", "MultiLineString"),
        "default_block": None,
        "merge_radius_ft": 4.0,
    },
    "curb_ramp": {
        "cad_layer": "E-CURB", "aci": 7, "color": "#FFFFFF", "linetype": "CONTINUOUS",
        "geometry_types": ("Point", "MultiLineString", "LineString"),
        "default_block": None,
        "merge_radius_ft": 8.0,
    },
    "curb_color": {
        "cad_layer": "E-CURB", "aci": 1, "color": "#FF0000", "linetype": "CONTINUOUS",
        "geometry_types": ("LineString",),
        "default_block": None,
        "merge_radius_ft": 6.0,
    },
    "mutcd_sign": {
        "cad_layer": "E-SIGN", "aci": 7, "color": "#FFFFFF", "linetype": "CONTINUOUS",
        "geometry_types": ("Point",),
        "default_block": "SN-SIGN-DYN",
        "merge_radius_ft": 6.0,
    },
    "signpost": {
        "cad_layer": "E-SIGN", "aci": 7, "color": "#FFFFFF", "linetype": "CONTINUOUS",
        "geometry_types": ("Point",),
        "default_block": "SN-SIGN-POST-DYN",
        "merge_radius_ft": 6.0,
    },
    "traffic_signal_pole": {
        "cad_layer": "E-SIGEQ", "aci": 140, "color": "#00A5DD", "linetype": "CONTINUOUS",
        "geometry_types": ("Point",),
        "default_block": "SG-STANDARD-DYN",
        "merge_radius_ft": 12.0,
    },
    "mast_arm": {
        "cad_layer": "E-SIGEQ", "aci": 140, "color": "#00A5DD", "linetype": "CONTINUOUS",
        "geometry_types": ("LineString",),
        "default_block": "CT-ES1B-E-STANDARD-WITH-SIGNAL-MAST-ARM",
        "merge_radius_ft": 10.0,
    },
    "traffic_signal_head": {
        "cad_layer": "E-SIGEQ", "aci": 140, "color": "#00A5DD", "linetype": "CONTINUOUS",
        "geometry_types": ("Point",),
        "default_block": "SG-VEHICLE-HEAD-RYG-DYN",
        "merge_radius_ft": 8.0,
    },
    "traffic_signal_cabinet": {
        "cad_layer": "E-SIGEQ", "aci": 140, "color": "#00A5DD", "linetype": "CONTINUOUS",
        "geometry_types": ("Point", "Polygon"),
        "default_block": "CT-ES1B-NCNTRLCAB",
        "merge_radius_ft": 8.0,
    },
    "pedestrian_signal_equipment": {
        "cad_layer": "E-SIGEQ", "aci": 140, "color": "#00A5DD", "linetype": "CONTINUOUS",
        "geometry_types": ("Point",),
        "default_block": "SG-PED-HEAD-DYN",
        "merge_radius_ft": 8.0,
    },
    "streetlight": {
        "cad_layer": "E-SIGCIVIL", "aci": 7, "color": "#FFFFFF", "linetype": "CONTINUOUS",
        "geometry_types": ("Point", "LineString"),
        "default_block": "SV-STREET-LIGHT-DYN",
        "merge_radius_ft": 10.0,
    },
    "utility_pole": {
        "cad_layer": "E-SIGCIVIL", "aci": 7, "color": "#FFFFFF", "linetype": "CONTINUOUS",
        "geometry_types": ("Point",),
        "default_block": "SV-UTILITY-POLE-DYN",
        "merge_radius_ft": 10.0,
    },
    "fire_hydrant": {
        "cad_layer": "E-SIGCIVIL", "aci": 7, "color": "#FFFFFF", "linetype": "CONTINUOUS",
        "geometry_types": ("Point",),
        "default_block": "SV-FIRE-HYDRANT-DYN",
        "merge_radius_ft": 8.0,
    },
}

# Verified SDS pavement marking block IDs (Caltrans A24A-E)
PAVEMENT_SYMBOL_BLOCKS: dict[str, str] = {
    "through_arrow": "CT-A24A-TYPE-I-18FT",
    "left_turn_arrow": "CT-A24A-TYPE-IV-L",
    "right_turn_arrow": "CT-A24A-TYPE-IV-R",
    "through_left_arrow": "CT-A24B-TYPE-II-L",
    "through_right_arrow": "CT-A24B-TYPE-II-R",
    "bike_lane_arrow": "CT-A24A-BIKE-LANE-ARROW",
    "bike_symbol": "CT-A24C-BIKE-SYMBOL",
    "sharrow": "CT-A24C-SHARROW",
    "hov_diamond": "CT-A24C-DIAMOND",
    "ada_isa": "CT-A24C-ISA",
    "word_stop": "CT-A24D-STOP",
    "word_only": "CT-A24E-ONLY",
    "word_ahead": "CT-A24D-AHEAD",
    "word_xing": "CT-A24D-XING",
    "word_school": "CT-A24D-SCHOOL",
    "word_bike": "CT-A24E-BIKE",
    "word_lane": "CT-A24E-LANE",
    "word_bus": "CT-A24E-BUS",
}

CURB_COLOR_STYLE: dict[str, tuple[str, int]] = {
    "red": ("#EF4444", 1),
    "yellow": ("#EAB308", 2),
    "white": ("#F8FAFC", 7),
    "green": ("#22C55E", 3),
    "blue": ("#3B82F6", 5),
    "unpainted": ("#94A3B8", 8),
}

SOURCE_AUTHORITY_TIER: dict[str, int] = {
    "municipal_gis": 100,
    "sds_snapshot": 95,
    "survey_cad": 110,
    "osm_overpass": 70,
    "mapillary": 60,
    "kartaview": 55,
    "aerial_cv": 50,
    "street_cv": 45,
}


@lru_cache(maxsize=1)
def load_signs_index() -> dict[str, dict[str, Any]]:
    path = ROOT / "public/data/signs-index.json"
    if not path.is_file():
        return {}
    return json.loads(path.read_text(encoding="utf-8"))


@lru_cache(maxsize=1)
def available_catalog_blocks() -> set[str]:
    names: set[str] = set()
    for folder in (ROOT / "public/block-previews/signals/cad", ROOT / "public/block-previews/markings/cad"):
        if folder.is_dir():
            for p in folder.glob("*.svg"):
                names.add(p.stem)
    return names


def resolve_mutcd_sign(raw_code: str | None) -> dict[str, Any] | None:
    """Resolve an observed sign designation against the official 1,468-entry SDS sign catalog."""
    if not raw_code:
        return None
    norm = "".join(ch for ch in str(raw_code).upper() if ch.isalnum() or ch == "-")
    compact = norm.replace("-", "")
    index = load_signs_index()
    if norm in index:
        return index[norm]
    if compact in index:
        return index[compact]
    for entry in index.values():
        code = str(entry.get("code", "")).upper()
        if code == norm or code.replace("-", "").replace("(", "").replace(")", "") == compact:
            return entry
    return None


def resolve_catalog_block(asset_type: str, attributes: dict[str, Any]) -> str | None:
    """Return a verified SDS catalog block ID on disk for the normalized asset."""
    if asset_type == "mutcd_sign":
        sign = resolve_mutcd_sign(attributes.get("mutcd_code"))
        if sign:
            return f"SIGN-{sign['code']}"
        return ASSET_TAXONOMY["mutcd_sign"]["default_block"]
    if asset_type == "pavement_marking":
        sym = attributes.get("symbol_type")
        block = PAVEMENT_SYMBOL_BLOCKS.get(str(sym or "").lower())
        if block and block in available_catalog_blocks():
            return block
        return None
    if asset_type == "pedestrian_signal_equipment":
        eq = str(attributes.get("equipment_type", "")).lower()
        cand = "SG-PED-PUSH-BUTTON-DYN" if "button" in eq or "push" in eq else "SG-PED-HEAD-DYN"
        return cand if cand in available_catalog_blocks() else None
    if asset_type == "traffic_signal_head":
        cfg = str(attributes.get("configuration", "")).lower()
        cand = "SG-VEHICLE-HEAD-RYG-ARROWS-DYN" if "arrow" in cfg else "SG-VEHICLE-HEAD-RYG-DYN"
        return cand if cand in available_catalog_blocks() else None
    if asset_type == "traffic_signal_pole":
        cand = "CT-ES1B-E-STANDARD-WITH-SIGNAL-MAST-ARM" if attributes.get("has_mast_arm") else "SG-STANDARD-DYN"
        return cand if cand in available_catalog_blocks() else None
    default = ASSET_TAXONOMY[asset_type]["default_block"]
    if default and default in available_catalog_blocks():
        return default
    return default


def stable_asset_id(asset_type: str, easting_ft: float, northing_ft: float, discriminator: str = "") -> str:
    """Generate a deterministic, spatially-bucketed stable asset ID for incremental updates."""
    assert asset_type in ASSET_TAXONOMY, f"Unsupported asset_type: {asset_type}"
    gx = int(round(easting_ft / 10.0))
    gy = int(round(northing_ft / 10.0))
    seed = f"{asset_type}:{gx}:{gy}:{discriminator}".encode("utf-8")
    digest = hashlib.sha256(seed).hexdigest()[:10]
    return f"sds:{asset_type}:{gx}_{gy}:{digest}"
