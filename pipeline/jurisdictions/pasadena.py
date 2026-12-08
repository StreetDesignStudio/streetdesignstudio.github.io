"""City of Pasadena jurisdiction adapter feeding pipeline/curb_recon/.

All agency source URLs are taken directly from StreetDesignStudio/streetdesign-map-data
branch data/bur-pas-sources (inventory.csv). Agency lines seed the aerial curb search
and cross-check references; LARIAC6 2020 imagery governs reconstructed geometry.
"""
from __future__ import annotations

from typing import Any

from .base import CRS_CA_SP5_FT, JurisdictionAdapter, SourceSpec


class PasadenaAdapter(JurisdictionAdapter):
    id = "pasadena"
    name = "City of Pasadena"
    county = "Los Angeles"
    crs_cad = CRS_CA_SP5_FT

    boundary_source = SourceSpec(
        name="City of Pasadena Official City Boundary",
        url="https://services2.arcgis.com/zNjnZafDYCAJAbN0/arcgis/rest/services/NeighAssocCommunityResources/FeatureServer/0",
        where="1=1",
        out_fields="*",
        attribution="City of Pasadena GIS",
    )

    centerline_source = SourceSpec(
        name="City of Pasadena Streets Centerlines",
        url="https://services2.arcgis.com/zNjnZafDYCAJAbN0/ArcGIS/rest/services/Streets/FeatureServer/1",
        where="1=1",
        out_fields="OBJECTID,LABEL,STREET_NAME,PREDIR,STREET_TYPE,FULL_ST_NAME,IN_CITY_NY,ONEWAY,DIRECTION,IncMuni_L,IncMuni_R",
        attribution="City of Pasadena GIS",
        use_bbox=True,
    )

    parcel_source = SourceSpec(
        name="LA County Assessor Parcels (Pasadena)",
        url="https://services.arcgis.com/RmCCgQtiZLDCtblq/ArcGIS/rest/services/LA_County_Parcels_(Public)/FeatureServer/0",
        where="1=1",
        out_fields="OBJECTID,AIN,APN,SitusAddress,SitusCity,UseCode",
        attribution="County of Los Angeles Assessor / eGIS",
        use_bbox=True,
    )

    reference_sources = {
        "la_boe_curbs": SourceSpec(
            name="City of Los Angeles BOE Sidewalks (Mapped Areas, 2014 LARIAC) — Curbs",
            url="https://services5.arcgis.com/7nsPwEMP38bSkCjy/arcgis/rest/services/Sidewalks_Mapped_Areas/FeatureServer/3",
            out_fields="OBJECTID,CURB_ID,CALC_WIDTH,CALC_LENGTH",
            attribution="City of Los Angeles Bureau of Engineering (boegis_lahub, 2014 LARIAC, edited 2026-08-27; shared LA border corridor only)",
            use_polygon_clip=True,
        ),
        "la_boe_sidewalks": SourceSpec(
            name="City of Los Angeles BOE Sidewalks (Mapped Areas, 2014 LARIAC) — Sidewalks",
            url="https://services5.arcgis.com/7nsPwEMP38bSkCjy/arcgis/rest/services/Sidewalks_Mapped_Areas/FeatureServer/6",
            out_fields="OBJECTID,SIDEWALK_ID,CALC_WIDTH,CALC_LENGTH",
            attribution="City of Los Angeles Bureau of Engineering (boegis_lahub, 2014 LARIAC, edited 2026-08-27; shared LA border corridor only)",
            use_polygon_clip=True,
        ),
        "la_boe_driveways": SourceSpec(
            name="City of Los Angeles BOE Sidewalks (Mapped Areas, 2014 LARIAC) — Driveways",
            url="https://services5.arcgis.com/7nsPwEMP38bSkCjy/arcgis/rest/services/Sidewalks_Mapped_Areas/FeatureServer/4",
            out_fields="OBJECTID,DRIVEWAY_ID,CALC_WIDTH,CALC_LENGTH",
            attribution="City of Los Angeles Bureau of Engineering (boegis_lahub, 2014 LARIAC, edited 2026-08-27; shared LA border corridor only)",
            use_polygon_clip=True,
        ),
        "la_boe_ramps": SourceSpec(
            name="City of Los Angeles BOE Sidewalks (Mapped Areas, 2014 LARIAC) — Access Ramps",
            url="https://services5.arcgis.com/7nsPwEMP38bSkCjy/arcgis/rest/services/Sidewalks_Mapped_Areas/FeatureServer/1",
            out_fields="OBJECTID,CURBRAMP_ID,HASRAMP",
            attribution="City of Los Angeles Bureau of Engineering (boegis_lahub, 2014 LARIAC, edited 2026-08-27; shared LA border corridor only)",
            use_polygon_clip=True,
        ),
        "signals": SourceSpec(
            name="City of Pasadena Traffic Signals (2019)",
            url="https://services2.arcgis.com/zNjnZafDYCAJAbN0/ArcGIS/rest/services/Traffic_Signals/FeatureServer/0",
            out_fields="OBJECTID,MAIN_STREET,CROSS_STREET,JURISDICTION",
            attribution="City of Pasadena DOT",
        ),
        "signals_2024": SourceSpec(
            name="City of Pasadena Traffic Signals (Suggested_School_Routes/3, 2024)",
            url="https://services2.arcgis.com/zNjnZafDYCAJAbN0/ArcGIS/rest/services/Suggested_School_Routes/FeatureServer/3",
            out_fields="OBJECTID,TYPE",
            attribution="City of Pasadena DOT (edited 2024-11-13)",
        ),
        "all_way_stops": SourceSpec(
            name="City of Pasadena All-Way Stop Intersections (2024)",
            url="https://services2.arcgis.com/zNjnZafDYCAJAbN0/ArcGIS/rest/services/Suggested_School_Routes/FeatureServer/2",
            out_fields="OBJECTID,Id",
            attribution="City of Pasadena DOT (edited 2024-11-13)",
        ),
        "marked_crosswalks": SourceSpec(
            name="City of Pasadena Marked Crosswalks (Suggested_School_Routes/4, 2024)",
            url="https://services2.arcgis.com/zNjnZafDYCAJAbN0/ArcGIS/rest/services/Suggested_School_Routes/FeatureServer/4",
            out_fields="OBJECTID,Type",
            attribution="City of Pasadena DOT (759 crosswalks, edited 2024-11-13)",
        ),
        "curb_markings": SourceSpec(
            name="City of Pasadena Existing Curb Markings (CurbMarking/0)",
            url="https://services2.arcgis.com/zNjnZafDYCAJAbN0/ArcGIS/rest/services/CurbMarking/FeatureServer/0",
            out_fields="OBJECTID,CURB_COLOR,CURB_LENGTH,PARKING_TIME_LIMIT,CURB_ADDRESS",
            attribution="City of Pasadena DOT (280 curb markings, edited 2020-11-19)",
        ),
        "bike_routes": SourceSpec(
            name="City of Pasadena Bike Routes (2024)",
            url="https://services2.arcgis.com/zNjnZafDYCAJAbN0/ArcGIS/rest/services/Pasadena_CA_Bike_Routes/FeatureServer/0",
            out_fields="OBJECTID,FULL_STREET_NAME,ROUTE_TYPE,RoadwayTypes",
            attribution="City of Pasadena DOT (edited 2024-10-25)",
        ),
        "county_bikeways": SourceSpec(
            name="LA County Existing Bike Network (Proposed_BMP_Network_07252025)",
            url="https://services.arcgis.com/RmCCgQtiZLDCtblq/ArcGIS/rest/services/Proposed_BMP_Network_07252025/FeatureServer/0",
            out_fields="fid,name,existing_facilities,planning_area",
            attribution="LA County eGIS / Metro (2025-08-05)",
            use_bbox=True,
        ),
        "parking_meters": SourceSpec(
            name="City of Pasadena Parking Meters",
            url="https://services2.arcgis.com/zNjnZafDYCAJAbN0/ArcGIS/rest/services/Parking_Meters/FeatureServer/0",
            out_fields="*",
            attribution="City of Pasadena DOT",
        ),
        "bus_stops": SourceSpec(
            name="City of Pasadena Transit Bus Stops",
            url="https://services2.arcgis.com/zNjnZafDYCAJAbN0/ArcGIS/rest/services/Bus_Stops/FeatureServer/0",
            out_fields="*",
            attribution="City of Pasadena DOT",
        ),
    }

    def filter_centerline_feature(self, props: dict[str, Any], name: str, road_class: str) -> bool:
        if road_class == "highway":
            return False
        in_city = str(props.get("IN_CITY_NY") or "").upper().strip()
        if in_city == "N":
            return False
        st = str(props.get("STREET_TYPE") or "").upper()
        if st in ("FWY", "HWY", "RAMP", "TRL"):
            return False
        if any(k in name for k in ("FWY", "FREEWAY", "I-210", "SR-134", "SR-110", "ON RAMP", "OFF RAMP", "RAMP")):
            return False
        return True
