"""Generate the Street Design Studio Proof-of-Concept existing-conditions dataset for a
two-intersection Downtown Los Angeles arterial corridor (Spring St: 1st St to 2nd St, EPSG:2229 ft).

Exercises all 16 priority asset types across 4 multi-source tiers (Municipal GIS, OSM Overpass,
Mapillary v4, and Noisy Aerial/Street CV), outputting:
  - raw-observations.geojson
  - existing-conditions.geojson (sds.existing-conditions.v1)
  - existing-conditions.dxf (AC1015 ASCII DXF in EPSG:2229 US survey feet)
  - blocklab-transfer.json (sds_map_to_cad_transfer_v1 v2)
  - qa-report.json
"""
from __future__ import annotations

import json
import math
from collections import Counter
from pathlib import Path
from typing import Any

from .cli import run_pipeline
from .connectors import (
    ingest_cv_observations,
    ingest_mapillary_geojson,
    ingest_municipal_geojson,
    ingest_overpass_json,
)
from .geo import epsg2229_to_wgs84, wgs84_to_epsg2229
from .schema import ASSET_TAXONOMY, SCHEMA_VERSION

ROOT = Path(__file__).resolve().parent.parent.parent
DEFAULT_OUT = ROOT / "public/poc/la-existing-conditions"

# Downtown Los Angeles anchor: Spring St & 1st St (WGS84 -> EPSG:2229 NAD83 / CA Zone 5 US ft)
ORIGIN_LON, ORIGIN_LAT = -118.2437, 34.0522
OX, OY = wgs84_to_epsg2229(ORIGIN_LON, ORIGIN_LAT)


def ft_to_ll(dx: float, dy: float) -> list[float]:
    lon, lat = epsg2229_to_wgs84(OX + dx, OY + dy)
    return [round(lon, 7), round(lat, 7)]


def _noisy_arc(cx: float, cy: float, radius: float, deg_start: float, deg_end: float, steps: int = 8) -> list[list[float]]:
    coords = []
    for k in range(steps + 1):
        ang = math.radians(deg_start + (deg_end - deg_start) * (k / steps))
        jitter = (0.11 if k % 2 == 0 else -0.10) if 0 < k < steps else 0.0
        coords.append(ft_to_ll(cx + (radius + jitter) * math.cos(ang), cy + (radius + jitter) * math.sin(ang)))
    return coords


def build_la_corridor_source_bundle() -> dict[str, Any]:
    """Construct a realistic multi-source Los Angeles intersection corridor covering all 16 asset types."""
    # Geometry layout (local feet around Spring St & 1st St intersection):
    # - East-West roadway (1st St): curb-to-curb y = -26 ft to +26 ft (52 ft wide: 2 EB + 2 WB + bike lane + parking)
    # - North-South roadway (Spring St): curb-to-curb x = -24 ft to +24 ft (48 ft wide)
    # - Four curved curb returns: R = 20 ft (NW, NE, SW) and R = 25 ft (SE truck turn)
    # - Approaches extend -130 ft .. +130 ft E/W and -105 ft .. +105 ft N/S

    return {
        "municipal_gis": [
            {
                "asset_type": "curb",
                "source_name": "LA BOE Mapped Curbs (2024)",
                "capture_date": "2024-06-15",
                "geojson": {
                    "type": "FeatureCollection",
                    "features": [
                        # Straight curb runs with realistic GIS/aerial digitization vertex jitter
                        {"id": "boe-curb-sw-w", "type": "Feature", "properties": {"street": "1st St (South)"},
                         "geometry": {"type": "LineString", "coordinates": [ft_to_ll(-130, -26), ft_to_ll(-90, -25.92), ft_to_ll(-60, -26.07), ft_to_ll(-44, -26)]}},
                        {"id": "boe-curb-nw-w", "type": "Feature", "properties": {"street": "1st St (North)"},
                         "geometry": {"type": "LineString", "coordinates": [ft_to_ll(-130, 26), ft_to_ll(-85, 26.06), ft_to_ll(-44, 26)]}},
                        {"id": "boe-curb-se-e", "type": "Feature", "properties": {"street": "1st St (South East)"},
                         "geometry": {"type": "LineString", "coordinates": [ft_to_ll(49, -26), ft_to_ll(90, -26.05), ft_to_ll(130, -26)]}},
                        {"id": "boe-curb-ne-e", "type": "Feature", "properties": {"street": "1st St (North East)"},
                         "geometry": {"type": "LineString", "coordinates": [ft_to_ll(44, 26), ft_to_ll(88, 25.95), ft_to_ll(130, 26)]}},
                        {"id": "boe-curb-nw-n", "type": "Feature", "properties": {"street": "Spring St (West North)"},
                         "geometry": {"type": "LineString", "coordinates": [ft_to_ll(-24, 46), ft_to_ll(-24.06, 76), ft_to_ll(-24, 105)]}},
                        {"id": "boe-curb-ne-n", "type": "Feature", "properties": {"street": "Spring St (East North)"},
                         "geometry": {"type": "LineString", "coordinates": [ft_to_ll(24, 46), ft_to_ll(23.94, 78), ft_to_ll(24, 105)]}},
                        {"id": "boe-curb-sw-s", "type": "Feature", "properties": {"street": "Spring St (West South)"},
                         "geometry": {"type": "LineString", "coordinates": [ft_to_ll(-24, -46), ft_to_ll(-23.95, -75), ft_to_ll(-24, -105)]}},
                        {"id": "boe-curb-se-s", "type": "Feature", "properties": {"street": "Spring St (East South)"},
                         "geometry": {"type": "LineString", "coordinates": [ft_to_ll(24, -51), ft_to_ll(24.05, -78), ft_to_ll(24, -105)]}},
                        # 4 curved circular-arc curb returns (3x R=20 ft, 1x R=25 ft SE truck return)
                        {"id": "boe-cr-ne", "type": "Feature", "properties": {"kind": "curb_return", "corner": "NE"},
                         "geometry": {"type": "LineString", "coordinates": _noisy_arc(44, 46, 20.0, 180.0, 270.0)}},
                        {"id": "boe-cr-nw", "type": "Feature", "properties": {"kind": "curb_return", "corner": "NW"},
                         "geometry": {"type": "LineString", "coordinates": _noisy_arc(-44, 46, 20.0, 270.0, 360.0)}},
                        {"id": "boe-cr-sw", "type": "Feature", "properties": {"kind": "curb_return", "corner": "SW"},
                         "geometry": {"type": "LineString", "coordinates": _noisy_arc(-44, -46, 20.0, 0.0, 90.0)}},
                        {"id": "boe-cr-se", "type": "Feature", "properties": {"kind": "curb_return", "corner": "SE"},
                         "geometry": {"type": "LineString", "coordinates": _noisy_arc(49, -51, 25.0, 90.0, 180.0)}},
                        # 3 raw crooked/skewed driveways -> overhauled into straight 90-deg LADOT driveways between curb and back of sidewalk!
                        {"id": "boe-dwy-sw", "type": "Feature", "properties": {"subtype": "driveway", "width_ft": 18.2},
                         "geometry": {"type": "LineString", "coordinates": [ft_to_ll(-102, -26.4), ft_to_ll(-84, -33.2)]}},
                        {"id": "boe-dwy-ne", "type": "Feature", "properties": {"subtype": "driveway", "width_ft": 22.3},
                         "geometry": {"type": "LineString", "coordinates": [ft_to_ll(86, 26.5), ft_to_ll(108, 33.4)]}},
                        {"id": "boe-dwy-se-s", "type": "Feature", "properties": {"subtype": "driveway", "width_ft": 15.8},
                         "geometry": {"type": "LineString", "coordinates": [ft_to_ll(24.5, -72), ft_to_ll(32.0, -88)]}},
                    ],
                },
            },
            {
                "asset_type": "traffic_signal_pole",
                "source_name": "LADOT ATSAC Signal Inventory",
                "capture_date": "2025-02-01",
                "geojson": {
                    "type": "FeatureCollection",
                    "features": [
                        {"id": "ladot-pole-ne", "type": "Feature", "properties": {"pole_type": "Type 19-3-100", "corner": "NE", "luminaire": True},
                         "geometry": {"type": "Point", "coordinates": ft_to_ll(31, 33)}},
                        {"id": "ladot-pole-sw", "type": "Feature", "properties": {"pole_type": "Type 19-3-100", "corner": "SW", "luminaire": True},
                         "geometry": {"type": "Point", "coordinates": ft_to_ll(-31, -33)}},
                        {"id": "ladot-pole-nw", "type": "Feature", "properties": {"pole_type": "Type 18-3-100", "corner": "NW"},
                         "geometry": {"type": "Point", "coordinates": ft_to_ll(-31, 33)}},
                        {"id": "ladot-pole-se", "type": "Feature", "properties": {"pole_type": "Type 18-3-100", "corner": "SE"},
                         "geometry": {"type": "Point", "coordinates": ft_to_ll(33, -35)}},
                    ],
                },
            },
            {
                "asset_type": "curb_ramp",
                "source_name": "LA BOE ADA Curb Ramp Inventory",
                "capture_date": "2024-11-12",
                "geojson": {
                    "type": "FeatureCollection",
                    "features": [
                        {"id": "boe-ramp-ne-w", "type": "Feature", "properties": {"configuration": "directional", "azimuth_deg": 270, "detectable_warning": True},
                         "geometry": {"type": "Point", "coordinates": ft_to_ll(27, 40)}},
                        {"id": "boe-ramp-ne-s", "type": "Feature", "properties": {"configuration": "directional", "azimuth_deg": 180, "detectable_warning": True},
                         "geometry": {"type": "Point", "coordinates": ft_to_ll(39, 28)}},
                        {"id": "boe-ramp-nw", "type": "Feature", "properties": {"configuration": "perpendicular", "azimuth_deg": 135, "detectable_warning": True},
                         "geometry": {"type": "Point", "coordinates": ft_to_ll(-29, 30)}},
                        {"id": "boe-ramp-sw", "type": "Feature", "properties": {"configuration": "perpendicular", "azimuth_deg": 45, "detectable_warning": True},
                         "geometry": {"type": "Point", "coordinates": ft_to_ll(-29, -30)}},
                        {"id": "boe-ramp-se", "type": "Feature", "properties": {"configuration": "blended", "azimuth_deg": 315, "detectable_warning": True},
                         "geometry": {"type": "Point", "coordinates": ft_to_ll(31, -33)}},
                    ],
                },
            },
            {
                "asset_type": "sidewalk",
                "source_name": "NavigateLA Back of Sidewalk",
                "capture_date": "2024-08-20",
                "geojson": {
                    "type": "FeatureCollection",
                    "features": [
                        # Raw back-of-sidewalk lines stop at curb return tangents (corner gaps) ->
                        # Overhaul extends all 4 corners to meet cleanly behind the curb returns with ZERO gaps!
                        {"id": "navla-sw-s-w", "type": "Feature", "properties": {"presence_state": "present", "width_ft": 10.0},
                         "geometry": {"type": "LineString", "coordinates": [ft_to_ll(-130, -36), ft_to_ll(-44, -36)]}},
                        {"id": "navla-sw-n-w", "type": "Feature", "properties": {"presence_state": "present", "width_ft": 10.0},
                         "geometry": {"type": "LineString", "coordinates": [ft_to_ll(-130, 36), ft_to_ll(-44, 36)]}},
                        {"id": "navla-sw-s-e", "type": "Feature", "properties": {"presence_state": "present", "width_ft": 10.0},
                         "geometry": {"type": "LineString", "coordinates": [ft_to_ll(49, -36), ft_to_ll(130, -36)]}},
                        {"id": "navla-sw-n-e", "type": "Feature", "properties": {"presence_state": "present", "width_ft": 10.0},
                         "geometry": {"type": "LineString", "coordinates": [ft_to_ll(44, 36), ft_to_ll(130, 36)]}},
                        {"id": "navla-sw-w-s", "type": "Feature", "properties": {"presence_state": "present", "width_ft": 10.0},
                         "geometry": {"type": "LineString", "coordinates": [ft_to_ll(-34, -46), ft_to_ll(-34, -105)]}},
                        {"id": "navla-sw-e-n", "type": "Feature", "properties": {"presence_state": "present", "width_ft": 10.0},
                         "geometry": {"type": "LineString", "coordinates": [ft_to_ll(34, 46), ft_to_ll(34, 105)]}},
                        {"id": "navla-sw-e-s", "type": "Feature", "properties": {"presence_state": "present", "width_ft": 10.0},
                         "geometry": {"type": "LineString", "coordinates": [ft_to_ll(34, -51), ft_to_ll(34, -105)]}},
                    ],
                },
            },
        ],
        "overpass_date": "2025-05-10",
        "overpass": {
            "elements": [
                # Duplicate OSM signals near LADOT poles (5 ft away -> reconciled & deduplicated to LADOT authority!)
                {"type": "node", "id": 5001, "lon": ft_to_ll(34, 35)[0], "lat": ft_to_ll(34, 35)[1], "tags": {"highway": "traffic_signals"}},
                {"type": "node", "id": 5002, "lon": ft_to_ll(-34, -35)[0], "lat": ft_to_ll(-34, -35)[1], "tags": {"highway": "traffic_signals"}},
                # Fire hydrants, streetlights, utility poles
                {"type": "node", "id": 5010, "lon": ft_to_ll(-78, -30)[0], "lat": ft_to_ll(-78, -30)[1], "tags": {"emergency": "fire_hydrant", "fire_hydrant:type": "pillar"}},
                {"type": "node", "id": 5011, "lon": ft_to_ll(82, 30)[0], "lat": ft_to_ll(82, 30)[1], "tags": {"emergency": "fire_hydrant", "fire_hydrant:type": "pillar"}},
                {"type": "node", "id": 5020, "lon": ft_to_ll(-95, 30)[0], "lat": ft_to_ll(-95, 30)[1], "tags": {"highway": "street_lamp"}},
                {"type": "node", "id": 5021, "lon": ft_to_ll(95, -30)[0], "lat": ft_to_ll(95, -30)[1], "tags": {"highway": "street_lamp"}},
                {"type": "node", "id": 5022, "lon": ft_to_ll(-28, 82)[0], "lat": ft_to_ll(-28, 82)[1], "tags": {"highway": "street_lamp"}},
                {"type": "node", "id": 5030, "lon": ft_to_ll(-114, -31)[0], "lat": ft_to_ll(-114, -31)[1], "tags": {"power": "pole", "material": "wood"}},
                {"type": "node", "id": 5031, "lon": ft_to_ll(114, 31)[0], "lat": ft_to_ll(114, 31)[1], "tags": {"power": "pole", "material": "wood"}},
                # Confirmed absent sidewalk along north-west service frontage
                {"type": "way", "id": 6001, "tags": {"highway": "service", "sidewalk": "no"},
                 "geometry": [{"lon": ft_to_ll(-34, 55)[0], "lat": ft_to_ll(-34, 55)[1]}, {"lon": ft_to_ll(-34, 105)[0], "lat": ft_to_ll(-34, 105)[1]}]},
            ],
        },
        "mapillary": {
            "type": "FeatureCollection",
            "features": [
                # SW approach signpost with 2 signs (R2-1 35 MPH + R3-17 Bike Lane)
                {"id": "mp-post-eb", "type": "Feature", "properties": {"object_value": "object--support--traffic-sign-frame", "last_seen_at": "2025-04-12"},
                 "geometry": {"type": "Point", "coordinates": ft_to_ll(-64, -29)}},
                {"id": "mp-sign-r21", "type": "Feature", "properties": {"object_value": "regulatory--maximum-speed-limit-35--g1", "aligned_direction": 270, "last_seen_at": "2025-04-12", "mount_height_ft": 9.0},
                 "geometry": {"type": "Point", "coordinates": ft_to_ll(-63.2, -28.6)}},
                {"id": "mp-sign-r317", "type": "Feature", "properties": {"object_value": "regulatory--bicycles-only--g1", "aligned_direction": 270, "last_seen_at": "2025-04-12", "mount_height_ft": 7.0},
                 "geometry": {"type": "Point", "coordinates": ft_to_ll(-63.5, -29.4)}},
                # NE approach signpost with W11-2
                {"id": "mp-post-wb", "type": "Feature", "properties": {"object_value": "object--support--traffic-sign-frame", "last_seen_at": "2025-04-12"},
                 "geometry": {"type": "Point", "coordinates": ft_to_ll(66, 29)}},
                {"id": "mp-sign-w112", "type": "Feature", "properties": {"object_value": "warning--pedestrians-crossing--g4", "aligned_direction": 90, "last_seen_at": "2025-04-12"},
                 "geometry": {"type": "Point", "coordinates": ft_to_ll(65.5, 29.3)}},
                # NB approach signpost with R6-1 One Way
                {"id": "mp-post-nb", "type": "Feature", "properties": {"object_value": "object--support--traffic-sign-frame", "last_seen_at": "2025-04-12"},
                 "geometry": {"type": "Point", "coordinates": ft_to_ll(28, -68)}},
                {"id": "mp-sign-r61", "type": "Feature", "properties": {"object_value": "regulatory--one-way-right--g1", "aligned_direction": 180, "last_seen_at": "2025-04-12"},
                 "geometry": {"type": "Point", "coordinates": ft_to_ll(28.4, -67.6)}},
                # Ped signal heads at NE and SW corners
                {"id": "mp-ped-ne", "type": "Feature", "properties": {"object_value": "object--traffic-light--pedestrians", "last_seen_at": "2025-04-12"},
                 "geometry": {"type": "Point", "coordinates": ft_to_ll(30, 31)}},
                {"id": "mp-ped-sw", "type": "Feature", "properties": {"object_value": "object--traffic-light--pedestrians", "last_seen_at": "2025-04-12"},
                 "geometry": {"type": "Point", "coordinates": ft_to_ll(-30, -31)}},
                # Type 332 Signal Controller Cabinet on NE corner
                {"id": "mp-cab-ne", "type": "Feature", "properties": {"object_value": "object--junction-box", "last_seen_at": "2025-04-12", "bearing_deg": 0},
                 "geometry": {"type": "Point", "coordinates": ft_to_ll(44, 40)}},
            ],
        },
        "cv_detections": [
            {
                "source_system": "aerial_cv",
                "model_name": "rt-detr+sam2",
                "capture_date": "2025-03-28",
                "geojson": {
                    "type": "FeatureCollection",
                    "features": [
                        # Faded solid bike-lane stripe (West leg EB: 2 fragments separated by 9 ft wear gap -> BRIDGED & trimmed to stop bar!)
                        {"id": "cv-eb-bike-a", "type": "Feature",
                         "properties": {"asset_type": "pavement_marking", "pattern": "solid", "color": "white", "width_in": 6, "lane_role": "bike_lane", "confidence": 0.77},
                         "geometry": {"type": "LineString", "coordinates": [ft_to_ll(-130, -20), ft_to_ll(-86, -20.08)]}},
                        {"id": "cv-eb-bike-b", "type": "Feature",
                         "properties": {"asset_type": "pavement_marking", "pattern": "solid", "color": "white", "width_in": 6, "lane_role": "bike_lane", "confidence": 0.74},
                         "geometry": {"type": "LineString", "coordinates": [ft_to_ll(-77, -19.95), ft_to_ll(-44, -20.0)]}},
                        # Faded solid bike-lane stripe (East leg WB: 2 fragments separated by 7 ft wear gap -> BRIDGED & trimmed to stop bar!)
                        {"id": "cv-wb-bike-a", "type": "Feature",
                         "properties": {"asset_type": "pavement_marking", "pattern": "solid", "color": "white", "width_in": 6, "lane_role": "bike_lane", "confidence": 0.79},
                         "geometry": {"type": "LineString", "coordinates": [ft_to_ll(44, 20), ft_to_ll(82, 20.07)]}},
                        {"id": "cv-wb-bike-b", "type": "Feature",
                         "properties": {"asset_type": "pavement_marking", "pattern": "solid", "color": "white", "width_in": 6, "lane_role": "bike_lane", "confidence": 0.73},
                         "geometry": {"type": "LineString", "coordinates": [ft_to_ll(89, 19.96), ft_to_ll(130, 20.0)]}},
                        # Broken lane lines (Detail 9: 7'/17') -> MUST STAY BROKEN & never cross stop bars!
                        {"id": "cv-eb-lane", "type": "Feature",
                         "properties": {"asset_type": "pavement_marking", "pattern": "broken", "color": "white", "confidence": 0.83},
                         "geometry": {"type": "LineString", "coordinates": [ft_to_ll(-130, -10), ft_to_ll(-45, -10)]}},
                        {"id": "cv-wb-lane", "type": "Feature",
                         "properties": {"asset_type": "pavement_marking", "pattern": "broken", "color": "white", "confidence": 0.82},
                         "geometry": {"type": "LineString", "coordinates": [ft_to_ll(45, 10), ft_to_ll(130, 10)]}},
                        {"id": "cv-nb-lane", "type": "Feature",
                         "properties": {"asset_type": "pavement_marking", "pattern": "broken", "color": "white", "confidence": 0.81},
                         "geometry": {"type": "LineString", "coordinates": [ft_to_ll(12, -105), ft_to_ll(12, -52)]}},
                        {"id": "cv-sb-lane", "type": "Feature",
                         "properties": {"asset_type": "pavement_marking", "pattern": "broken", "color": "white", "confidence": 0.80},
                         "geometry": {"type": "LineString", "coordinates": [ft_to_ll(-12, 52), ft_to_ll(-12, 105)]}},
                        # Double-yellow centerlines: raw west overshoots stop bar (-44 vs -47) and raw south stops short (-54 vs -48) ->
                        # Normalized DYCL NEVER ends in a gap and NEVER extends past a perpendicular line!
                        {"id": "cv-cl-w", "type": "Feature",
                         "properties": {"asset_type": "pavement_marking", "pattern": "double_yellow", "color": "yellow", "confidence": 0.90},
                         "geometry": {"type": "LineString", "coordinates": [ft_to_ll(-130, 0), ft_to_ll(-44, 0)]}},
                        {"id": "cv-cl-e", "type": "Feature",
                         "properties": {"asset_type": "pavement_marking", "pattern": "double_yellow", "color": "yellow", "confidence": 0.89},
                         "geometry": {"type": "LineString", "coordinates": [ft_to_ll(51, 0), ft_to_ll(130, 0)]}},
                        {"id": "cv-cl-s", "type": "Feature",
                         "properties": {"asset_type": "pavement_marking", "pattern": "double_yellow", "color": "yellow", "confidence": 0.88},
                         "geometry": {"type": "LineString", "coordinates": [ft_to_ll(0, -105), ft_to_ll(0, -54)]}},
                        {"id": "cv-cl-n", "type": "Feature",
                         "properties": {"asset_type": "pavement_marking", "pattern": "double_yellow", "color": "yellow", "confidence": 0.88},
                         "geometry": {"type": "LineString", "coordinates": [ft_to_ll(0, 52), ft_to_ll(0, 105)]}},
                        # Stop bars (5 ft setback per LADOT S-481.0): raw West bar has a 4-ft wear gap -> CLOSED cleanly with ZERO gaps!
                        {"id": "cv-stop-w-a", "type": "Feature",
                         "properties": {"asset_type": "pavement_marking", "pattern": "stop_bar", "color": "white", "width_in": 12, "confidence": 0.87},
                         "geometry": {"type": "LineString", "coordinates": [ft_to_ll(-47, -25), ft_to_ll(-47, -14)]}},
                        {"id": "cv-stop-w-b", "type": "Feature",
                         "properties": {"asset_type": "pavement_marking", "pattern": "stop_bar", "color": "white", "width_in": 12, "confidence": 0.85},
                         "geometry": {"type": "LineString", "coordinates": [ft_to_ll(-47, -10), ft_to_ll(-47, -1.5)]}},
                        {"id": "cv-stop-e", "type": "Feature",
                         "properties": {"asset_type": "pavement_marking", "pattern": "stop_bar", "color": "white", "width_in": 12, "confidence": 0.87},
                         "geometry": {"type": "LineString", "coordinates": [ft_to_ll(47, 1.5), ft_to_ll(47, 25)]}},
                        {"id": "cv-stop-s", "type": "Feature",
                         "properties": {"asset_type": "pavement_marking", "pattern": "stop_bar", "color": "white", "width_in": 12, "confidence": 0.86},
                         "geometry": {"type": "LineString", "coordinates": [ft_to_ll(1.0, -49), ft_to_ll(23, -49)]}},
                        {"id": "cv-stop-n", "type": "Feature",
                         "properties": {"asset_type": "pavement_marking", "pattern": "stop_bar", "color": "white", "width_in": 12, "confidence": 0.86},
                         "geometry": {"type": "LineString", "coordinates": [ft_to_ll(-23, 47), ft_to_ll(-1.0, 47)]}},
                        # Pavement arrows & bike symbols -> official Caltrans A24A/A24C blocks
                        {"id": "cv-arr-eb-lt", "type": "Feature",
                         "properties": {"asset_type": "pavement_marking", "symbol_type": "left_turn_arrow", "confidence": 0.86},
                         "geometry": {"type": "Point", "coordinates": ft_to_ll(-66, -5)}},
                        {"id": "cv-arr-eb-th", "type": "Feature",
                         "properties": {"asset_type": "pavement_marking", "symbol_type": "through_arrow", "confidence": 0.85},
                         "geometry": {"type": "Point", "coordinates": ft_to_ll(-66, -15)}},
                        {"id": "cv-bike-eb", "type": "Feature",
                         "properties": {"asset_type": "pavement_marking", "symbol_type": "bike_symbol", "confidence": 0.84},
                         "geometry": {"type": "Point", "coordinates": ft_to_ll(-66, -23)}},
                        {"id": "cv-arr-wb-lt", "type": "Feature",
                         "properties": {"asset_type": "pavement_marking", "symbol_type": "left_turn_arrow", "confidence": 0.86},
                         "geometry": {"type": "Point", "coordinates": ft_to_ll(66, 5)}},
                        # 4 Crosswalks (West & East continental LADOT S-481.1; North & South transverse S-481.0)
                        {"id": "cv-xw-w", "type": "Feature",
                         "properties": {"asset_type": "crosswalk", "configuration": "continental", "width_ft": 10.0, "confidence": 0.92},
                         "geometry": {"type": "LineString", "coordinates": [ft_to_ll(-36, -25), ft_to_ll(-36, 25)]}},
                        {"id": "cv-xw-e", "type": "Feature",
                         "properties": {"asset_type": "crosswalk", "configuration": "continental", "width_ft": 10.0, "confidence": 0.92},
                         "geometry": {"type": "LineString", "coordinates": [ft_to_ll(36, -25), ft_to_ll(36, 25)]}},
                        {"id": "cv-xw-n", "type": "Feature",
                         "properties": {"asset_type": "crosswalk", "configuration": "transverse", "width_ft": 10.0, "confidence": 0.89},
                         "geometry": {"type": "LineString", "coordinates": [ft_to_ll(-23, 38), ft_to_ll(23, 38)]}},
                        {"id": "cv-xw-s", "type": "Feature",
                         "properties": {"asset_type": "crosswalk", "configuration": "transverse", "width_ft": 10.0, "confidence": 0.89},
                         "geometry": {"type": "LineString", "coordinates": [ft_to_ll(-23, -40), ft_to_ll(23, -40)]}},
                        # Mast arms on all 4 corners (slightly offset bases -> snapped strictly to signal poles!)
                        {"id": "cv-arm-ne", "type": "Feature", "properties": {"asset_type": "mast_arm", "confidence": 0.86},
                         "geometry": {"type": "LineString", "coordinates": [ft_to_ll(32.5, 32.0), ft_to_ll(31.0, -8.0)]}},
                        {"id": "cv-arm-sw", "type": "Feature", "properties": {"asset_type": "mast_arm", "confidence": 0.86},
                         "geometry": {"type": "LineString", "coordinates": [ft_to_ll(-32.2, -31.8), ft_to_ll(-31.0, 8.0)]}},
                        {"id": "cv-arm-nw", "type": "Feature", "properties": {"asset_type": "mast_arm", "confidence": 0.84},
                         "geometry": {"type": "LineString", "coordinates": [ft_to_ll(-30.0, 34.5), ft_to_ll(12.0, 33.0)]}},
                        {"id": "cv-arm-se", "type": "Feature", "properties": {"asset_type": "mast_arm", "confidence": 0.84},
                         "geometry": {"type": "LineString", "coordinates": [ft_to_ll(32.0, -36.5), ft_to_ll(-12.0, -35.0)]}},
                        # Signal heads (slightly offset -> snapped strictly to mast arms!)
                        {"id": "cv-hd-ne-1", "type": "Feature", "properties": {"asset_type": "traffic_signal_head", "configuration": "ryg_arrows", "confidence": 0.87},
                         "geometry": {"type": "Point", "coordinates": ft_to_ll(33.0, -2.0)}},
                        {"id": "cv-hd-ne-2", "type": "Feature", "properties": {"asset_type": "traffic_signal_head", "configuration": "ryg_vertical", "confidence": 0.85},
                         "geometry": {"type": "Point", "coordinates": ft_to_ll(29.5, 14.0)}},
                        {"id": "cv-hd-sw-1", "type": "Feature", "properties": {"asset_type": "traffic_signal_head", "configuration": "ryg_arrows", "confidence": 0.86},
                         "geometry": {"type": "Point", "coordinates": ft_to_ll(-33.0, 2.0)}},
                        {"id": "cv-hd-nw-1", "type": "Feature", "properties": {"asset_type": "traffic_signal_head", "configuration": "ryg_vertical", "confidence": 0.85},
                         "geometry": {"type": "Point", "coordinates": ft_to_ll(4.0, 35.0)}},
                        {"id": "cv-hd-se-1", "type": "Feature", "properties": {"asset_type": "traffic_signal_head", "configuration": "ryg_vertical", "confidence": 0.85},
                         "geometry": {"type": "Point", "coordinates": ft_to_ll(-4.0, -33.0)}},
                        # Ped push-buttons at NW & SE poles
                        {"id": "cv-pb-nw", "type": "Feature", "properties": {"asset_type": "pedestrian_signal_equipment", "equipment_type": "push_button", "confidence": 0.80},
                         "geometry": {"type": "Point", "coordinates": ft_to_ll(-30.0, 34.0)}},
                        {"id": "cv-pb-se", "type": "Feature", "properties": {"asset_type": "pedestrian_signal_equipment", "equipment_type": "push_button", "confidence": 0.80},
                         "geometry": {"type": "Point", "coordinates": ft_to_ll(32.0, -34.0)}},
                        # Curb color zones (Red daylighting, Yellow commercial loading, Green short-term) -> snapped cleanly to parent curbs!
                        {"id": "cv-cc-red-sw", "type": "Feature", "properties": {"asset_type": "curb_color", "curb_color": "red", "confidence": 0.85},
                         "geometry": {"type": "LineString", "coordinates": [ft_to_ll(-68, -24.5), ft_to_ll(-44, -24.4)]}},
                        {"id": "cv-cc-yel-sw", "type": "Feature", "properties": {"asset_type": "curb_color", "curb_color": "yellow", "confidence": 0.82},
                         "geometry": {"type": "LineString", "coordinates": [ft_to_ll(-108, -24.6), ft_to_ll(-72, -24.5)]}},
                        {"id": "cv-cc-red-ne", "type": "Feature", "properties": {"asset_type": "curb_color", "curb_color": "red", "confidence": 0.84},
                         "geometry": {"type": "LineString", "coordinates": [ft_to_ll(44, 24.5), ft_to_ll(72, 24.6)]}},
                        {"id": "cv-cc-grn-ne", "type": "Feature", "properties": {"asset_type": "curb_color", "curb_color": "green", "confidence": 0.80},
                         "geometry": {"type": "LineString", "coordinates": [ft_to_ll(76, 24.5), ft_to_ll(106, 24.6)]}},
                        # Occluded sidewalk along SE frontage (tree canopy obstruction -> MUST remain occluded_unknown!)
                        {"id": "cv-sw-occ-se", "type": "Feature",
                         "properties": {"asset_type": "sidewalk", "presence_state": "occluded_unknown", "occlusion_reason": "tree_canopy", "confidence": 0.35},
                         "geometry": {"type": "LineString", "coordinates": [ft_to_ll(34, -55), ft_to_ll(34, -105)]}},
                    ],
                },
            }
        ],
    }


def collect_raw_geojson(bundle: dict[str, Any]) -> dict[str, Any]:
    """Emit all raw un-reconciled, un-normalized multi-source observations for side-by-side QA."""
    raw_obs: list[dict[str, Any]] = []
    for entry in bundle.get("municipal_gis", []):
        raw_obs.extend(ingest_municipal_geojson(entry["geojson"], entry["asset_type"], source_name=entry["source_name"], capture_date=entry.get("capture_date")))
    if bundle.get("overpass"):
        raw_obs.extend(ingest_overpass_json(bundle["overpass"], capture_date=bundle.get("overpass_date")))
    if bundle.get("mapillary"):
        raw_obs.extend(ingest_mapillary_geojson(bundle["mapillary"]))
    for cv in bundle.get("cv_detections", []):
        raw_obs.extend(ingest_cv_observations(cv["geojson"], source_system=cv["source_system"], model_name=cv["model_name"], capture_date=cv.get("capture_date")))

    features = [
        {
            "type": "Feature",
            "id": f"raw-{i}",
            "geometry": o["geometry"],
            "properties": {
                "asset_type": o["asset_type"],
                "source_system": o["source_system"],
                "source_name": o["source_name"],
                "source_id": o["source_id"],
                "authority_tier": o["authority_tier"],
                "capture_date": o["capture_date"],
                "confidence": o["confidence"],
                "attributes": o["attributes"],
            },
        }
        for i, o in enumerate(raw_obs)
    ]
    return {"type": "FeatureCollection", "schema": "sds.raw-observations.v1", "feature_count": len(features), "features": features}


def generate_poc(out_dir: Path = DEFAULT_OUT) -> dict[str, Any]:
    bundle = build_la_corridor_source_bundle()
    raw_fc = collect_raw_geojson(bundle)
    res = run_pipeline(bundle, title="DTLA 1ST ST & SPRING ST — EXISTING CONDITIONS POC")

    assets = res["assets"]
    counts_by_type = dict(sorted(Counter(a["asset_type"] for a in assets).items()))
    actions_counter = Counter(act for a in assets for act in (a.get("normalized", {}).get("actions") or []))
    curb_arcs = [
        {
            "id": a["id"],
            "corner": a["attributes"].get("corner"),
            **a["normalized"]["curb_return_arc"],
        }
        for a in assets
        if a["asset_type"] == "curb" and a.get("normalized", {}).get("curb_return_arc")
    ]
    qa_report = {
        "schema": SCHEMA_VERSION,
        "corridor": "1st St & Spring St, Downtown Los Angeles, CA",
        "crs": "EPSG:2229 (NAD83 / California zone 5, US survey feet)",
        "anchor_wgs84": [ORIGIN_LON, ORIGIN_LAT],
        "anchor_epsg2229_ft": [round(OX, 3), round(OY, 3)],
        "raw_observation_count": res["observation_count"],
        "normalized_asset_count": res["asset_count"],
        "priority_asset_types_covered": len(counts_by_type),
        "priority_asset_types_total": len(ASSET_TAXONOMY),
        "counts_by_type": counts_by_type,
        "normalization_actions": dict(sorted(actions_counter.items())),
        "fitted_curb_returns": curb_arcs,
        "sidewalk_states": dict(sorted(Counter(
            a["attributes"].get("presence_state", "unknown")
            for a in assets if a["asset_type"] == "sidewalk"
        ).items())),
    }

    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "raw-observations.geojson").write_text(json.dumps(raw_fc, indent=2) + "\n", encoding="utf-8")
    (out_dir / "existing-conditions.geojson").write_text(json.dumps(res["geojson"], indent=2) + "\n", encoding="utf-8")
    (out_dir / "blocklab-transfer.json").write_text(json.dumps(res["blocklab"], indent=2) + "\n", encoding="utf-8")
    (out_dir / "existing-conditions.dxf").write_text(res["dxf"], encoding="utf-8")
    (out_dir / "qa-report.json").write_text(json.dumps(qa_report, indent=2) + "\n", encoding="utf-8")
    return qa_report


if __name__ == "__main__":
    report = generate_poc()
    print(json.dumps(report, indent=2))
