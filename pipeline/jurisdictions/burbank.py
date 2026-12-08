"""City of Burbank jurisdiction adapter feeding pipeline/curb_recon/.

All agency source URLs are taken directly from StreetDesignStudio/streetdesign-map-data
branch data/bur-pas-sources (inventory.csv). Agency lines seed the aerial curb search
and cross-check references; LARIAC6 2020 imagery governs reconstructed geometry.
"""
from __future__ import annotations

from typing import Any

from .base import CRS_CA_SP5_FT, JurisdictionAdapter, SourceSpec


class BurbankAdapter(JurisdictionAdapter):
    id = "burbank"
    name = "City of Burbank"
    county = "Los Angeles"
    crs_cad = CRS_CA_SP5_FT

    boundary_source = SourceSpec(
        name="LA County Political Boundaries (City of Burbank)",
        url="https://public.gis.lacounty.gov/public/rest/services/LACounty_Dynamic/Political_Boundaries/MapServer/19",
        where="CITY_NAME='Burbank'",
        out_fields="CITY_NAME,CITY_LABEL,ABBR,OF_AREA_SM",
        attribution="County of Los Angeles eGIS",
    )

    centerline_source = SourceSpec(
        name="City of Burbank Streets (Portal_Transportation/6)",
        url="https://services1.arcgis.com/CijXhfQhHrc77J4u/arcgis/rest/services/Portal_Transportation/FeatureServer/6",
        where="1=1",
        out_fields="objectid,type,prefix_dir,street_name,suffix,suffix_dir,full_street_name,label,road_type,city_left,city_right",
        attribution="City of Burbank GIS",
        use_bbox=True,
    )

    parcel_source = SourceSpec(
        name="City of Burbank Public Landbase Parcels",
        url="https://services1.arcgis.com/CijXhfQhHrc77J4u/arcgis/rest/services/Public_Landbase/FeatureServer/17",
        where="1=1",
        out_fields="objectid,ain,apn_string,situsnum,situsname",
        attribution="City of Burbank GIS",
        use_bbox=True,
    )

    reference_sources = {
        "pavement_widths_2025": SourceSpec(
            name="City of Burbank Pavement Condition 2025 (sectionwid)",
            url="https://services1.arcgis.com/CijXhfQhHrc77J4u/arcgis/rest/services/Portal_Transportation/FeatureServer/4",
            out_fields="objectid,roadname,beglocatio,endlocatio,sectionwid,lanes,functional,surfacetyp,culdesac",
            attribution="City of Burbank Public Works / GIS (inspected 2024)",
            use_bbox=True,
        ),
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
        "bikeways_class1": SourceSpec(
            name="City of Burbank Bikeways Class 1",
            url="https://services1.arcgis.com/CijXhfQhHrc77J4u/arcgis/rest/services/burbank_bikeways/FeatureServer/1",
            out_fields="OBJECTID,NAME,STATUS",
            attribution="City of Burbank GIS",
        ),
        "bikeways_class3": SourceSpec(
            name="City of Burbank Bikeways Class 3",
            url="https://services1.arcgis.com/CijXhfQhHrc77J4u/arcgis/rest/services/burbank_bikeways/FeatureServer/0",
            out_fields="*",
            attribution="City of Burbank GIS",
        ),
        "county_bikeways": SourceSpec(
            name="LA County Existing Bike Network (Proposed_BMP_Network_07252025)",
            url="https://services.arcgis.com/RmCCgQtiZLDCtblq/ArcGIS/rest/services/Proposed_BMP_Network_07252025/FeatureServer/0",
            out_fields="fid,name,existing_facilities,planning_area",
            attribution="LA County eGIS / Metro (2025-08-05)",
            use_bbox=True,
        ),
        "parking_restrictions": SourceSpec(
            name="City of Burbank Parking Restrictions",
            url="https://services1.arcgis.com/CijXhfQhHrc77J4u/arcgis/rest/services/Portal_Operational/FeatureServer/5",
            out_fields="objectid,permit_zone,type,st_name,st_direction,hour_limit,time_range",
            attribution="City of Burbank GIS",
        ),
        "transit_stops": SourceSpec(
            name="City of Burbank Transit Stops",
            url="https://services1.arcgis.com/CijXhfQhHrc77J4u/arcgis/rest/services/Portal_CounterMap/FeatureServer/4",
            out_fields="*",
            attribution="City of Burbank GIS",
        ),
    }

    def filter_centerline_feature(self, props: dict[str, Any], name: str, road_class: str) -> bool:
        if road_class == "highway":
            return False
        rt = str(props.get("road_type") or props.get("type") or "").upper()
        if any(k in rt for k in ("FREEWAY", "FWY", "RAMP", "RAIL", "PRIVATE", "TRAIL", "WALKWAY", "PAPER")):
            return False
        if any(k in name for k in ("FWY", "FREEWAY", "I-5", "SR-134", "ON RAMP", "OFF RAMP", "RAMP")):
            return False
        return True
