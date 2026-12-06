"""Persistent Centralized Engineering Representation Rule Registry & Standardization Engine.

Single source of truth shared across all Street Design Studio pipelines, /map/, /poc/,
BlockLab CAD Workspace, and GIS/CAD exports (100% standalone — zero runtime AI dependency).

Implements:
  1. Three-stage engineering separation: Collection -> Interpretation -> Representation.
  2. Strict 8-level Mandatory Rule Precedence Hierarchy (raw detection geometry NEVER
     overrides established user drafting or standardized representation conventions).
  3. 8 explicit rule classifications (user convention, data integrity, drafting convention,
     engineering relationship, regulatory/design ref, empirical expectation, detection
     heuristic, exception condition).
  4. Standardized 90-degree driveway curb opening rule (DRW-STD-90).
  5. Finite 10-family ADA curb ramp typology grounded in LA BOE Standard Plan S-442-5,
     Caltrans Standard Plan A88A, and PROWAG R304 (explicitly infers_ada_compliance=False).
  6. Clean tangential circular curb return arc fitting (native LWPOLYLINE bulge segments).
  7. 28-asset Canonical Standardized Representation Library (100% LWPOLYLINE for all
     linear CAD geometry — zero raw LINE entities).
  8. Explicit 3-tier geometry contract: source_geometry, interpreted_geometry,
     standardized_geometry linked by persistent asset_id.
"""
from __future__ import annotations

import json
import math
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from .geo import angle_diff_deg, bearing_deg, dist_ft, epsg2229_to_wgs84, round_half, wgs84_to_epsg2229

ROOT = Path(__file__).resolve().parent.parent.parent
RULES_REGISTRY_PATH = ROOT / "public" / "data" / "representation-rules.json"

RULE_SCHEMA_VERSION = "2.0.0"

# 1. Mandatory 8-Level Rule Precedence Hierarchy (1 = highest, 8 = lowest)
RULE_PRECEDENCE_HIERARCHY: list[dict[str, Any]] = [
    {"rank": 1, "id": "user_drafting_rule", "label": "Explicit user-defined drafting and representation rules", "can_be_overridden_by_raw_detection": False},
    {"rank": 2, "id": "project_convention", "label": "Explicitly established project conventions", "can_be_overridden_by_raw_detection": False},
    {"rank": 3, "id": "observed_location_attribute", "label": "Geographic location and directly observed asset attributes", "can_be_overridden_by_raw_detection": False},
    {"rank": 4, "id": "standardized_representation", "label": "Standardized engineering representation", "can_be_overridden_by_raw_detection": False},
    {"rank": 5, "id": "engineering_standard", "label": "Applicable engineering standards and standard details", "can_be_overridden_by_raw_detection": False},
    {"rank": 6, "id": "empirical_typical", "label": "Empirically established typical configurations", "can_be_overridden_by_raw_detection": False},
    {"rank": 7, "id": "contextual_inference", "label": "Contextual geometric inference", "can_be_overridden_by_raw_detection": False},
    {"rank": 8, "id": "raw_detection", "label": "Raw detection geometry (preserved in source_geometry only)", "can_be_overridden_by_raw_detection": True},
]

RULE_CATEGORIES: tuple[str, ...] = (
    "mandatory_user_representation_convention",
    "mandatory_data_integrity_requirement",
    "standardized_drafting_convention",
    "engineering_relationship",
    "regulatory_or_design_requirement",
    "empirical_expectation",
    "detection_heuristic",
    "exception_condition",
)

# 2. Finite Standardized ADA Curb Ramp Typology (10 reusable engineering families — zero traced polygons)
CURB_RAMP_FAMILIES: dict[str, dict[str, Any]] = {
    "RMP-PERP-SINGLE": {
        "family_id": "RMP-PERP-SINGLE",
        "name": "Single Perpendicular Curb Ramp",
        "standard_ref": "LA BOE Standard Plan S-442-5 (Case A/C) · Caltrans A88A (Case A)",
        "cad_layer": "E-CURB",
        "aci": 7,
        "canonical_entity": "LWPOLYLINE",
        "default_width_ft": 4.0,
        "default_depth_ft": 6.0,
        "shared_crossings": False,
        "orientation_rule": "perpendicular_to_local_curb_aligned_to_crossing",
        "infers_ada_compliance": False,
        "summary": "Single curb ramp running perpendicular to the curb face serving one crossing direction.",
    },
    "RMP-PERP-DUAL": {
        "family_id": "RMP-PERP-DUAL",
        "name": "Dual Perpendicular Curb Ramps",
        "standard_ref": "LA BOE Standard Plan S-442-5 (Case B — Directional Pair) · Caltrans A88A",
        "cad_layer": "E-CURB",
        "aci": 7,
        "canonical_entity": "LWPOLYLINE",
        "default_width_ft": 4.0,
        "default_depth_ft": 6.0,
        "shared_crossings": False,
        "orientation_rule": "paired_perpendicular_ramps_each_aligned_to_own_crossing",
        "infers_ada_compliance": False,
        "summary": "Two separate directional perpendicular ramps on one corner serving orthogonal crossings.",
    },
    "RMP-DIAG-CORNER": {
        "family_id": "RMP-DIAG-CORNER",
        "name": "Diagonal Corner Curb Ramp",
        "standard_ref": "LA BOE Standard Plan S-442-5 (Case A Diagonal) · Caltrans A88A (Case C)",
        "cad_layer": "E-CURB",
        "aci": 7,
        "canonical_entity": "LWPOLYLINE",
        "default_width_ft": 4.5,
        "default_depth_ft": 6.0,
        "shared_crossings": True,
        "orientation_rule": "bisect_curb_return_apex_45deg",
        "infers_ada_compliance": False,
        "summary": "Single corner-apex ramp oriented diagonally to serve two orthogonal pedestrian crossings.",
    },
    "RMP-PARALLEL": {
        "family_id": "RMP-PARALLEL",
        "name": "Parallel Curb Ramp",
        "standard_ref": "LA BOE Standard Plan S-442-5 (Case F) · Caltrans A88A (Case D)",
        "cad_layer": "E-CURB",
        "aci": 7,
        "canonical_entity": "LWPOLYLINE",
        "default_width_ft": 4.0,
        "default_depth_ft": 5.0,
        "shared_crossings": False,
        "orientation_rule": "parallel_to_curb_with_lower_turning_landing",
        "infers_ada_compliance": False,
        "summary": "Two sloped sidewalk runs parallel to the curb descending to a level turning landing at the crossing.",
    },
    "RMP-COMBINATION": {
        "family_id": "RMP-COMBINATION",
        "name": "Combination Curb Ramp",
        "standard_ref": "Caltrans Standard Plan A88A (Case F) · PROWAG R304",
        "cad_layer": "E-CURB",
        "aci": 7,
        "canonical_entity": "LWPOLYLINE",
        "default_width_ft": 4.0,
        "default_depth_ft": 6.0,
        "shared_crossings": False,
        "orientation_rule": "perpendicular_lower_run_plus_parallel_sidewalk_transition",
        "infers_ada_compliance": False,
        "summary": "Hybrid perpendicular + parallel transition used in constrained sidewalk widths or steeper grades.",
    },
    "RMP-DEPRESSED-CORNER": {
        "family_id": "RMP-DEPRESSED-CORNER",
        "name": "Depressed Corner Configuration",
        "standard_ref": "LA BOE Standard Plan S-442-5 (Case D — Depressed Corner)",
        "cad_layer": "E-CURB",
        "aci": 7,
        "canonical_entity": "LWPOLYLINE",
        "default_width_ft": 10.0,
        "default_depth_ft": 6.0,
        "shared_crossings": True,
        "orientation_rule": "conforms_to_curb_return_arc",
        "infers_ada_compliance": False,
        "summary": "Entire corner sidewalk depressed to street grade along the curb return arc.",
    },
    "RMP-BLENDED": {
        "family_id": "RMP-BLENDED",
        "name": "Blended Transition",
        "standard_ref": "PROWAG R304.4 · Caltrans DIB 82-06",
        "cad_layer": "E-CURB",
        "aci": 7,
        "canonical_entity": "LWPOLYLINE",
        "default_width_ft": 8.0,
        "default_depth_ft": 6.0,
        "shared_crossings": True,
        "orientation_rule": "flush_curb_edge_transition",
        "infers_ada_compliance": False,
        "summary": "Raised-intersection or flush curb transition (<=5% slope) connecting sidewalk smoothly to street.",
    },
    "RMP-DIRECTIONAL": {
        "family_id": "RMP-DIRECTIONAL",
        "name": "Directional Midblock / Offset Ramp",
        "standard_ref": "LA BOE S-442-5 · LADOT Crosswalk Guidelines",
        "cad_layer": "E-CURB",
        "aci": 7,
        "canonical_entity": "LWPOLYLINE",
        "default_width_ft": 4.5,
        "default_depth_ft": 6.0,
        "shared_crossings": False,
        "orientation_rule": "aligned_strictly_with_crossing_axis",
        "infers_ada_compliance": False,
        "summary": "Standalone directional ramp aligned directly to a midblock, HAWK, or offset pedestrian crossing.",
    },
    "RMP-MEDIAN-REFUGE": {
        "family_id": "RMP-MEDIAN-REFUGE",
        "name": "Median / Pedestrian Refuge Ramp",
        "standard_ref": "Caltrans A88B (Median Passageway) · LA BOE",
        "cad_layer": "E-CURB",
        "aci": 7,
        "canonical_entity": "LWPOLYLINE",
        "default_width_ft": 5.0,
        "default_depth_ft": 6.0,
        "shared_crossings": False,
        "orientation_rule": "aligned_with_crosswalk_through_raised_median",
        "infers_ada_compliance": False,
        "summary": "Ramped pedestrian access ascending onto a raised median or pedestrian refuge island.",
    },
    "RMP-MEDIAN-CUTTHROUGH": {
        "family_id": "RMP-MEDIAN-CUTTHROUGH",
        "name": "Cut-Through Pedestrian Refuge",
        "standard_ref": "Caltrans A88B (Case G Cut-Through) · NACTO Urban Street Design",
        "cad_layer": "E-CURB",
        "aci": 7,
        "canonical_entity": "LWPOLYLINE",
        "default_width_ft": 6.0,
        "default_depth_ft": 6.0,
        "shared_crossings": False,
        "orientation_rule": "flush_at_grade_channel_aligned_with_crosswalk",
        "infers_ada_compliance": False,
        "summary": "Flush at-grade pedestrian passage cut through a raised median or channelization island.",
    },
}

# 3. Complete 28-Asset Canonical Standardized Representation Library (100% LWPOLYLINE for linear CAD!)
REPRESENTATION_LIBRARY: list[dict[str, Any]] = [
    {"id": "REP-DRIVEWAY-90", "asset_type": "driveway", "name": "Standard 90-Degree Driveway Opening", "canonical_entity": "LWPOLYLINE", "insertion_point": "curb_opening_midpoint", "orientation_rule": "perpendicular_to_local_curb", "cad_layer": "E-CURB", "aci": 7, "default_dims_ft": {"width": 16.0, "depth": 10.0}, "parameterized": ["width_ft", "sidewalk_depth_ft"], "simplification_level": "high_standardized_90deg", "standard_ref": "LA BOE S-440-4 (simplified 90° basemap convention)", "relationships": ["curb", "sidewalk", "parcel_access"], "rule_category": "mandatory_user_representation_convention"},
    {"id": "REP-CURB-RAMP", "asset_type": "curb_ramp", "name": "Standardized ADA Curb Ramp (10 Families)", "canonical_entity": "LWPOLYLINE", "insertion_point": "curb_face_midpoint", "orientation_rule": "aligned_to_curb_or_crossing", "cad_layer": "E-CURB", "aci": 7, "default_dims_ft": {"width": 4.0, "depth": 6.0}, "parameterized": ["family_id", "width_ft", "depth_ft"], "simplification_level": "finite_10_family_library", "standard_ref": "LA BOE S-442-5 · Caltrans A88A/A88B", "relationships": ["curb", "sidewalk", "crosswalk", "landing"], "rule_category": "mandatory_user_representation_convention"},
    {"id": "REP-CURB-RETURN", "asset_type": "curb_return", "name": "Tangential Circular Curb Return", "canonical_entity": "LWPOLYLINE", "insertion_point": "arc_center_and_tangency_pts", "orientation_rule": "tangent_to_incoming_and_outgoing_curbs", "cad_layer": "E-CURB", "aci": 7, "default_dims_ft": {"radius": 20.0}, "parameterized": ["radius_ft_rounded_0_5", "bulge"], "simplification_level": "clean_tangential_circular_arc", "standard_ref": "LA BOE Standard Curb Return · LADOT Plate 8", "relationships": ["curb", "sidewalk", "curb_ramp"], "rule_category": "mandatory_user_representation_convention"},
    {"id": "REP-BACK-OF-SW", "asset_type": "sidewalk", "name": "Continuous Back-of-Sidewalk / R/W Line", "canonical_entity": "LWPOLYLINE", "insertion_point": "continuous_block_perimeter", "orientation_rule": "parallel_to_curb_never_crossing", "cad_layer": "E-PL", "aci": 2, "default_dims_ft": {"offset_from_curb": 10.0}, "parameterized": ["sidewalk_width_ft"], "simplification_level": "clean_continuous_polyline", "standard_ref": "LADOT CAD Standards Plate 8 (E-PL, ACI 2)", "relationships": ["curb", "driveway", "curb_ramp"], "rule_category": "mandatory_data_integrity_requirement"},
    {"id": "REP-MEDIAN-NOSE", "asset_type": "median_nose", "name": "Standard Rounded Raised Median Nose", "canonical_entity": "LWPOLYLINE", "insertion_point": "nose_apex", "orientation_rule": "aligned_with_roadway_centerline", "cad_layer": "E-CURB", "aci": 7, "default_dims_ft": {"width": 6.0, "nose_radius": 3.0}, "parameterized": ["width_ft", "nose_radius_ft"], "simplification_level": "clean_arc_polyline", "standard_ref": "Caltrans HDM §405.4 · LA BOE", "relationships": ["raised_median", "crosswalk", "turn_pocket"], "rule_category": "standardized_drafting_convention"},
    {"id": "REP-RAISED-ISLAND", "asset_type": "raised_island", "name": "Channelization / Raised Traffic Island", "canonical_entity": "LWPOLYLINE", "insertion_point": "island_centroid", "orientation_rule": "aligned_with_channelized_movement", "cad_layer": "E-CURB", "aci": 7, "default_dims_ft": {"min_area_sqft": 75.0}, "parameterized": ["polygon_with_arc_noses"], "simplification_level": "clean_closed_polyline_with_arcs", "standard_ref": "CA MUTCD §3I · Caltrans HDM §405.4", "relationships": ["curb", "crosswalk", "curb_ramp", "turn_pocket"], "rule_category": "standardized_drafting_convention"},
    {"id": "REP-PED-REFUGE", "asset_type": "pedestrian_refuge", "name": "Pedestrian Refuge Island w/ Cut-Through", "canonical_entity": "LWPOLYLINE", "insertion_point": "cut_through_center", "orientation_rule": "aligned_with_crosswalk_axis", "cad_layer": "E-CURB", "aci": 7, "default_dims_ft": {"width": 6.0, "cut_width": 6.0}, "parameterized": ["width_ft", "cut_width_ft"], "simplification_level": "standardized_refuge_island", "standard_ref": "Caltrans A88B · FHWA Proven Safety Countermeasure", "relationships": ["crosswalk", "curb_ramp", "raised_median"], "rule_category": "standardized_drafting_convention"},
    {"id": "REP-CROSSWALK-CONT", "asset_type": "crosswalk", "name": "Endpoint-Anchored Continental Crosswalk", "canonical_entity": "LWPOLYLINE", "insertion_point": "crossing_centerline_midpoint", "orientation_rule": "connect_opposing_pedestrian_endpoints_bars_parallel_to_travel", "cad_layer": "E-STRP", "aci": 6, "default_dims_ft": {"width": 12.0, "bar_width": 2.0, "bar_gap": 2.0}, "parameterized": ["crossing_length_ft", "width_ft", "color", "style"], "simplification_level": "standardized_endpoint_anchored", "standard_ref": "LADOT S-481.0 · CA MUTCD §3C.03", "relationships": ["curb_ramp", "sidewalk", "curb", "stop_bar", "ped_signal"], "rule_category": "mandatory_user_representation_convention"},
    {"id": "REP-STOP-BAR", "asset_type": "stop_bar", "name": "Approach Stop Bar / Limit Line", "canonical_entity": "LWPOLYLINE", "insertion_point": "approach_lane_group_center", "orientation_rule": "perpendicular_to_approach_4ft_to_5ft_setback_from_crosswalk", "cad_layer": "E-STRP", "aci": 7, "default_dims_ft": {"width": 1.0, "setback": 5.0}, "parameterized": ["span_ft", "setback_ft"], "simplification_level": "clean_polyline_bar", "standard_ref": "CA MUTCD §3B.16 · LADOT S-481.0 (5 ft setback)", "relationships": ["crosswalk", "lane_marking", "intersection_control"], "rule_category": "regulatory_or_design_requirement"},
    {"id": "REP-LANE-MARKING", "asset_type": "pavement_marking", "name": "Standard Longitudinal Lane / Centerline Striping", "canonical_entity": "LWPOLYLINE", "insertion_point": "segment_start", "orientation_rule": "parallel_to_curb_and_centerline", "cad_layer": "E-STRP", "aci": 7, "default_dims_ft": {"dash": 10.0, "gap": 30.0}, "parameterized": ["caltrans_detail_code", "color"], "simplification_level": "clean_continuous_polyline", "standard_ref": "Caltrans Standard Plans A20A–A20D · CA MUTCD §3B", "relationships": ["curb", "turn_pocket", "bike_lane", "stop_bar"], "rule_category": "standardized_drafting_convention"},
    {"id": "REP-TURN-POCKET", "asset_type": "turn_pocket", "name": "Auxiliary Turn Lane w/ Bay Taper & Storage", "canonical_entity": "LWPOLYLINE", "insertion_point": "taper_start", "orientation_rule": "parallel_to_adjacent_travel_lane", "cad_layer": "E-STRP", "aci": 7, "default_dims_ft": {"width": 10.0, "taper": 90.0, "storage": 100.0}, "parameterized": ["width_ft", "taper_ft", "storage_ft", "movement"], "simplification_level": "clean_taper_storage_polyline", "standard_ref": "Caltrans HDM §405.2 · LADOT S-481.0", "relationships": ["lane_marking", "pavement_arrow", "stop_bar", "raised_median"], "rule_category": "engineering_relationship"},
    {"id": "REP-PAVEMENT-ARROW", "asset_type": "pavement_arrow", "name": "Authentic MUTCD / CA MUTCD Pavement Arrow", "canonical_entity": "BLOCK_REF", "insertion_point": "lane_center_arrow_base", "orientation_rule": "approaching_driver_direction_uniform_scale_only", "cad_layer": "E-STRP", "aci": 7, "default_dims_ft": {"length": 8.0}, "parameterized": ["mutcd_arrow_id", "mirror"], "simplification_level": "canonical_mutcd_contour_block", "standard_ref": "CA MUTCD Fig 3B-24 · Caltrans A24A (MUTCD contours only)", "relationships": ["lane_marking", "turn_pocket"], "rule_category": "mandatory_user_representation_convention"},
    {"id": "REP-PAVEMENT-LEGEND", "asset_type": "pavement_legend", "name": "Standard Pavement Word Legend (ONLY/STOP/XING/BUS)", "canonical_entity": "BLOCK_REF", "insertion_point": "lane_center_baseline", "orientation_rule": "approaching_driver_direction", "cad_layer": "E-STRP", "aci": 7, "default_dims_ft": {"height": 8.0}, "parameterized": ["legend_text"], "simplification_level": "canonical_fhwa_legend_block", "standard_ref": "Caltrans A24C/A24D · CA MUTCD §3B.20", "relationships": ["lane_marking", "stop_bar", "crosswalk"], "rule_category": "standardized_drafting_convention"},
    {"id": "REP-TRAFFIC-SIGN", "asset_type": "mutcd_sign", "name": "Canonical SDS Catalog Traffic Sign Panel", "canonical_entity": "BLOCK_REF", "insertion_point": "post_mount_anchor", "orientation_rule": "facing_approaching_movement", "cad_layer": "E-SIGN", "aci": 30, "default_dims_ft": {"scale": 1.0}, "parameterized": ["mutcd_code", "variant", "rotation_deg"], "simplification_level": "canonical_sds_catalog_block", "standard_ref": "CA MUTCD · SDS Sign Catalog (BlockLab canonical)", "relationships": ["signpost", "regulated_movement"], "rule_category": "mandatory_user_representation_convention"},
    {"id": "REP-SIGNPOST", "asset_type": "signpost", "name": "Sign Support Post / U-Channel / Square Tube", "canonical_entity": "BLOCK_REF", "insertion_point": "post_center", "orientation_rule": "parkway_offset_2ft_behind_curb", "cad_layer": "E-SIGN", "aci": 30, "default_dims_ft": {"diameter": 1.0}, "parameterized": ["mount_type"], "simplification_level": "canonical_symbol_block", "standard_ref": "LADOT S-442 · Caltrans RS1", "relationships": ["mutcd_sign", "curb", "sidewalk"], "rule_category": "engineering_relationship"},
    {"id": "REP-SIGNAL-POLE", "asset_type": "traffic_signal_pole", "name": "Traffic Signal Standard Pole", "canonical_entity": "BLOCK_REF", "insertion_point": "pole_foundation_center", "orientation_rule": "corner_parkway_behind_curb_return", "cad_layer": "E-SIGEQ", "aci": 140, "default_dims_ft": {"diameter": 2.0}, "parameterized": ["pole_type"], "simplification_level": "canonical_blocklab_symbol", "standard_ref": "LADOT Plate 10 & 15 · Caltrans ES-7", "relationships": ["mast_arm", "signal_head", "ped_signal", "push_button", "mutcd_sign"], "rule_category": "engineering_relationship"},
    {"id": "REP-MAST-ARM", "asset_type": "mast_arm", "name": "Traffic Signal Mast Arm", "canonical_entity": "LWPOLYLINE", "insertion_point": "pole_attachment", "orientation_rule": "perpendicular_over_approach_lanes", "cad_layer": "E-SIGEQ", "aci": 140, "default_dims_ft": {"length": 35.0}, "parameterized": ["arm_length_ft", "bearing_deg"], "simplification_level": "clean_single_polyline", "standard_ref": "LADOT Plate 15 · Caltrans ES-7D", "relationships": ["traffic_signal_pole", "signal_head", "approach_lanes"], "rule_category": "engineering_relationship"},
    {"id": "REP-SIGNAL-HEAD", "asset_type": "traffic_signal_head", "name": "Vehicular Traffic Signal Head", "canonical_entity": "BLOCK_REF", "insertion_point": "arm_or_pole_mount", "orientation_rule": "facing_controlled_approach", "cad_layer": "E-SIGEQ", "aci": 140, "default_dims_ft": {"size": 2.0}, "parameterized": ["indications", "mount"], "simplification_level": "canonical_symbol_block", "standard_ref": "CA MUTCD §4D · LADOT S-481", "relationships": ["mast_arm", "traffic_signal_pole", "approach_lanes"], "rule_category": "engineering_relationship"},
    {"id": "REP-PED-SIGNAL", "asset_type": "pedestrian_signal", "name": "Pedestrian Countdown Signal Head", "canonical_entity": "BLOCK_REF", "insertion_point": "pole_mount", "orientation_rule": "aligned_with_served_crosswalk", "cad_layer": "E-SIGEQ", "aci": 140, "default_dims_ft": {"size": 1.5}, "parameterized": ["crossing_bearing_deg"], "simplification_level": "canonical_symbol_block", "standard_ref": "CA MUTCD §4E · LADOT Plate 15", "relationships": ["crosswalk", "traffic_signal_pole", "push_button"], "rule_category": "engineering_relationship"},
    {"id": "REP-PUSH-BUTTON", "asset_type": "push_button", "name": "APS Pedestrian Push Button & Sign", "canonical_entity": "BLOCK_REF", "insertion_point": "pole_or_pp_post", "orientation_rule": "parallel_to_served_crosswalk", "cad_layer": "E-SIGEQ", "aci": 140, "default_dims_ft": {"size": 1.0}, "parameterized": ["aps_accessible"], "simplification_level": "canonical_symbol_block", "standard_ref": "CA MUTCD §4E.08 · Caltrans ES-5C", "relationships": ["pedestrian_signal", "crosswalk", "curb_ramp"], "rule_category": "engineering_relationship"},
    {"id": "REP-CABINET", "asset_type": "signal_cabinet", "name": "Traffic Signal Controller Cabinet", "canonical_entity": "BLOCK_REF", "insertion_point": "cabinet_center", "orientation_rule": "parallel_to_back_of_sidewalk", "cad_layer": "E-SIGEQ", "aci": 140, "default_dims_ft": {"width": 4.0, "depth": 2.5}, "parameterized": ["cabinet_type"], "simplification_level": "canonical_rectangle_block", "standard_ref": "LADOT Plate 15 · Caltrans ES-3", "relationships": ["traffic_signal_pole", "sidewalk"], "rule_category": "standardized_drafting_convention"},
    {"id": "REP-STREETLIGHT", "asset_type": "streetlight", "name": "Bureau of Street Lighting Electrolier", "canonical_entity": "BLOCK_REF", "insertion_point": "pole_center", "orientation_rule": "luminaire_arm_toward_roadway", "cad_layer": "E-SIGCIVIL", "aci": 140, "default_dims_ft": {"arm": 6.0}, "parameterized": ["arm_bearing_deg"], "simplification_level": "canonical_symbol_block", "standard_ref": "LA BSL Standard Plan · LADOT Plate 10", "relationships": ["curb", "sidewalk"], "rule_category": "standardized_drafting_convention"},
    {"id": "REP-FIRE-HYDRANT", "asset_type": "fire_hydrant", "name": "LADWP Fire Hydrant", "canonical_entity": "BLOCK_REF", "insertion_point": "hydrant_center", "orientation_rule": "parkway_2ft_behind_curb", "cad_layer": "E-SIGCIVIL", "aci": 1, "default_dims_ft": {"radius": 1.5}, "parameterized": [], "simplification_level": "canonical_symbol_block", "standard_ref": "LADOT Plate 10 · LADWP Standard", "relationships": ["curb", "red_curb"], "rule_category": "standardized_drafting_convention"},
    {"id": "REP-UTILITY-POLE", "asset_type": "utility_pole", "name": "Overhead Utility / Power Pole", "canonical_entity": "BLOCK_REF", "insertion_point": "pole_center", "orientation_rule": "parkway_or_back_of_sw", "cad_layer": "E-SIGCIVIL", "aci": 8, "default_dims_ft": {"radius": 1.2}, "parameterized": [], "simplification_level": "canonical_symbol_block", "standard_ref": "LADOT Plate 10", "relationships": ["curb", "sidewalk"], "rule_category": "standardized_drafting_convention"},
    {"id": "REP-BOLLARD", "asset_type": "bollard", "name": "Protective Bollard / Flexible Delineator", "canonical_entity": "BLOCK_REF", "insertion_point": "post_center", "orientation_rule": "buffer_or_curb_line", "cad_layer": "E-STRP", "aci": 2, "default_dims_ft": {"radius": 0.5}, "parameterized": ["rigid_or_flexible"], "simplification_level": "canonical_symbol_block", "standard_ref": "CA MUTCD §3H · LADOT Quick-Build", "relationships": ["bike_lane", "curb", "pedestrian_refuge"], "rule_category": "standardized_drafting_convention"},
    {"id": "REP-DRAINAGE-INLET", "asset_type": "drainage_inlet", "name": "Curb Opening Catch Basin / Drainage Inlet", "canonical_entity": "LWPOLYLINE", "insertion_point": "curb_inlet_center", "orientation_rule": "flush_along_curb_face", "cad_layer": "E-STRM", "aci": 5, "default_dims_ft": {"length": 7.0, "depth": 3.0}, "parameterized": ["inlet_length_ft"], "simplification_level": "clean_rectangle_polyline", "standard_ref": "LA BOE Standard Plan S-301", "relationships": ["curb", "curb_ramp"], "rule_category": "standardized_drafting_convention"},
    {"id": "REP-BIKE-LANE", "asset_type": "bike_lane", "name": "Standard Class II / IV Bikeway & Buffer", "canonical_entity": "LWPOLYLINE", "insertion_point": "curb_or_parking_edge_offset", "orientation_rule": "parallel_to_curb_direction_of_travel", "cad_layer": "E-STRP", "aci": 94, "default_dims_ft": {"width": 5.0, "buffer": 3.0}, "parameterized": ["bike_class", "width_ft", "buffer_ft"], "simplification_level": "clean_parallel_polyline", "standard_ref": "Caltrans HDM Ch 1000 · CA MUTCD §9C", "relationships": ["curb", "lane_marking", "parking_lane", "bollard"], "rule_category": "engineering_relationship"},
    {"id": "REP-BUS-STOP", "asset_type": "bus_stop", "name": "Transit Bus Stop Zone & Boarding Pad", "canonical_entity": "BLOCK_REF", "insertion_point": "flag_pole_or_zone_center", "orientation_rule": "curbside_aligned_with_route_direction", "cad_layer": "E-TRANSIT", "aci": 20, "default_dims_ft": {"zone_length": 80.0}, "parameterized": ["zone_length_ft", "routes"], "simplification_level": "canonical_zone_and_symbol", "standard_ref": "LA Metro Bus Stop Guidelines · LADOT", "relationships": ["curb", "red_curb", "sidewalk", "crosswalk"], "rule_category": "engineering_relationship"},
]

# 4. Explicit Relational Engineering Rules (Section 6 & 11)
RELATIONAL_RULES: list[dict[str, Any]] = [
    {"id": "REL-DRW-CURB", "primary": "driveway", "related": ["curb", "sidewalk", "parcel_access"], "category": "mandatory_user_representation_convention", "rule": "Every ordinary driveway is represented as a clean 90-degree curb opening interrupting the curb face and crossing the sidewalk perpendicular to the local curb alignment."},
    {"id": "REL-RMP-CW", "primary": "curb_ramp", "related": ["curb", "sidewalk", "crosswalk", "landing"], "category": "engineering_relationship", "rule": "Every curb ramp snaps onto the curb face (0.0 ft gap), belongs to one of the 10 finite LA BOE/Caltrans families, and triggers opposing-curb pedestrian crossing investigation."},
    {"id": "REL-CW-ENDPOINTS", "primary": "crosswalk", "related": ["curb_ramp", "curb", "pedestrian_refuge", "stop_bar", "pedestrian_signal"], "category": "mandatory_user_representation_convention", "rule": "Crosswalks connect compatible opposing pedestrian endpoints, terminate at roadway edges or refuge islands, never cross sidewalks or raised medians, and distinguish observed_marked vs inferred_connection vs unmarked vs unresolved."},
    {"id": "REL-SB-APPROACH", "primary": "stop_bar", "related": ["crosswalk", "lane_marking", "intersection_control"], "category": "regulatory_or_design_requirement", "rule": "Stop bars align perpendicular to approaching controlled travel lanes 4–5 ft ahead of the crosswalk and are suppressed on uncontrolled free-flow legs."},
    {"id": "REL-SIG-EQUIP", "primary": "traffic_signal_pole", "related": ["mast_arm", "traffic_signal_head", "pedestrian_signal", "push_button", "mutcd_sign"], "category": "engineering_relationship", "rule": "Signalized intersections with marked crosswalks trigger missing-asset investigation for pedestrian signal heads, push buttons, curb ramps, and approach stop bars."},
    {"id": "REL-CAD-POLYLINE", "primary": "all_linear_geometry", "related": ["curb", "sidewalk", "driveway", "curb_return", "crosswalk", "pavement_marking", "mast_arm"], "category": "mandatory_user_representation_convention", "rule": "100% of linear CAD geometry uses native LWPOLYLINE (with native circular arc bulge segments where curved). The LINE command is removed from the CAD Workspace and forbidden in linear CAD exports."},
    {"id": "REL-CURB-ARC", "primary": "curb_return", "related": ["curb", "sidewalk", "curb_ramp"], "category": "mandatory_user_representation_convention", "rule": "Curb returns are fitted as clean tangential circular arcs (0.5 ft rounded radius, native LWPOLYLINE bulge) rather than trapezoidal chords or pixel-traced segments."},
    {"id": "REL-THREE-TIER", "primary": "all_assets", "related": ["source_geometry", "interpreted_geometry", "standardized_geometry"], "category": "mandatory_data_integrity_requirement", "rule": "Retain original source_geometry, georeferenced interpreted_geometry, and clean standardized_geometry linked by persistent asset_id; default map and CAD outputs always render standardized_geometry."},
]


def standardize_driveway_opening(
    source_geom: dict[str, Any],
    curb_bearing_deg: float,
    *,
    observed_width_ft: float | None = None,
    sidewalk_depth_ft: float = 10.0,
    side_sign: float = 1.0,
    is_channelized_intersection: bool = False,
) -> dict[str, Any]:
    """Apply Section 3 Mandatory Rule: represent ordinary driveways as a clean 90-degree curb opening (4-vertex LWPOLYLINE)."""
    coords = source_geom.get("coordinates") or []
    if source_geom.get("type") == "Point":
        mid_lon, mid_lat = float(coords[0]), float(coords[1])
        width_ft = observed_width_ft or 16.0
    elif source_geom.get("type") == "LineString" and len(coords) >= 2:
        p0 = wgs84_to_epsg2229(float(coords[0][0]), float(coords[0][1]))
        p1 = wgs84_to_epsg2229(float(coords[-1][0]), float(coords[-1][1]))
        mx, my = 0.5 * (p0[0] + p1[0]), 0.5 * (p0[1] + p1[1])
        mid_lon, mid_lat = epsg2229_to_wgs84(mx, my)
        width_ft = observed_width_ft or max(10.0, min(40.0, dist_ft(p0, p1)))
    else:
        return {
            "rule_id": "REP-DRIVEWAY-90",
            "exception_applied": False,
            "source_geometry": source_geom,
            "interpreted_geometry": source_geom,
            "standardized_geometry": source_geom,
        }

    width_ft = round_half(max(10.0, min(45.0, float(width_ft))))
    depth_ft = round_half(max(4.0, min(18.0, float(sidewalk_depth_ft))))
    mx, my = wgs84_to_epsg2229(mid_lon, mid_lat)

    if is_channelized_intersection:
        return {
            "rule_id": "REP-DRIVEWAY-90",
            "exception_applied": True,
            "exception_reason": "channelized_roadway_like_driveway",
            "width_ft": width_ft,
            "source_geometry": source_geom,
            "interpreted_geometry": source_geom,
            "standardized_geometry": source_geom,
            "cad_entity": "LWPOLYLINE",
        }

    rad = math.radians(curb_bearing_deg)
    tx, ty = math.sin(rad), math.cos(rad)        # Along curb
    nx, ny = math.cos(rad) * side_sign, -math.sin(rad) * side_sign  # 90-deg into sidewalk
    hw = width_ft * 0.5

    # Exact 4-vertex 90-degree U-opening polyline: curb_a -> back_a -> back_b -> curb_b
    pts_xy = [
        (mx - hw * tx, my - hw * ty),
        (mx - hw * tx + depth_ft * nx, my - hw * ty + depth_ft * ny),
        (mx + hw * tx + depth_ft * nx, my + hw * ty + depth_ft * ny),
        (mx + hw * tx, my + hw * ty),
    ]
    std_coords = [[round(lon, 6), round(lat, 6)] for lon, lat in (epsg2229_to_wgs84(x, y) for x, y in pts_xy)]
    interp_coords = [std_coords[0], std_coords[-1]]
    return {
        "rule_id": "REP-DRIVEWAY-90",
        "precedence_rank": 1,
        "exception_applied": False,
        "width_ft": width_ft,
        "depth_ft": depth_ft,
        "orientation_deg": round(curb_bearing_deg, 1),
        "cad_entity": "LWPOLYLINE",
        "vertex_count": 4,
        "source_geometry": source_geom,
        "interpreted_geometry": {"type": "LineString", "coordinates": interp_coords},
        "standardized_geometry": {"type": "LineString", "coordinates": std_coords},
    }


def classify_curb_ramp_family(
    props: dict[str, Any],
    *,
    ramps_on_same_corner: int = 1,
    is_median_location: bool = False,
    is_midblock: bool = False,
) -> dict[str, Any]:
    """Deterministically map raw LA BOE / GIS / CV curb ramp attributes into one of the 10 canonical ramp families."""
    raw = " ".join(
        str(props.get(k) or "")
        for k in ("RAMP_TYPE", "TYPE", "CASE", "STYLE", "DESCRIPTION", "ramp_type", "subtype", "NOTES")
    ).upper()

    if is_median_location or "MEDIAN" in raw or "ISLAND" in raw or "REFUGE" in raw:
        fid = "RMP-MEDIAN-CUTTHROUGH" if ("CUT" in raw or "FLUSH" in raw or "PASSAGE" in raw) else "RMP-MEDIAN-REFUGE"
    elif "BLENDED" in raw or "FLUSH" in raw:
        fid = "RMP-BLENDED"
    elif "DEPRESSED" in raw or "CASE D" in raw:
        fid = "RMP-DEPRESSED-CORNER"
    elif "COMB" in raw:
        fid = "RMP-COMBINATION"
    elif "PARALLEL" in raw or "CASE F" in raw:
        fid = "RMP-PARALLEL"
    elif is_midblock or "MIDBLOCK" in raw or "DIRECTIONAL" in raw:
        fid = "RMP-DIRECTIONAL"
    elif "DIAGONAL" in raw or "APEX" in raw or "SHARED" in raw or "CASE A" in raw:
        fid = "RMP-DIAG-CORNER" if ramps_on_same_corner <= 1 else "RMP-PERP-DUAL"
    elif ramps_on_same_corner >= 2 or "DUAL" in raw or "CASE B" in raw:
        fid = "RMP-PERP-DUAL"
    else:
        fid = "RMP-PERP-SINGLE"

    fam = dict(CURB_RAMP_FAMILIES[fid])
    fam["infers_ada_compliance"] = False
    fam["detectable_warning_observed"] = bool(
        any(tok in raw for tok in ("DWS", "TRUNCATED", "DOME", "YELLOW", "DETECTABLE"))
        or props.get("DWS") in (1, True, "Y", "YES", "Yes")
    )
    return fam


def fit_tangential_curb_return_arc(
    p_in: tuple[float, float],
    p_corner: tuple[float, float],
    p_out: tuple[float, float],
    *,
    observed_radius_ft: float | None = None,
) -> dict[str, Any]:
    """Fit a clean tangential circular curb return arc (native LWPOLYLINE bulge segment, 0.5 ft rounded radius)."""
    v1x, v1y = p_in[0] - p_corner[0], p_in[1] - p_corner[1]
    v2x, v2y = p_out[0] - p_corner[0], p_out[1] - p_corner[1]
    l1, l2 = math.hypot(v1x, v1y), math.hypot(v2x, v2y)
    if l1 < 1.0 or l2 < 1.0:
        return {"valid": False, "reason": "degenerate_tangents"}
    u1x, u1y = v1x / l1, v1y / l1
    u2x, u2y = v2x / l2, v2y / l2
    dot = max(-0.999, min(0.999, u1x * u2x + u1y * u2y))
    interior = math.acos(dot)
    # Deflection angle of circular arc = pi - interior
    delta = math.pi - interior
    if delta < math.radians(15.0) or delta > math.radians(165.0):
        return {"valid": False, "reason": "non_corner_angle"}

    tan_half = math.tan(delta * 0.5)
    max_r = min(l1, l2) / max(0.05, tan_half)
    raw_r = observed_radius_ft if observed_radius_ft is not None else min(20.0, max_r)
    radius_ft = round_half(max(5.0, min(60.0, min(raw_r, max_r))))
    t_dist = radius_ft * tan_half

    t1 = (p_corner[0] + u1x * t_dist, p_corner[1] + u1y * t_dist)
    t2 = (p_corner[0] + u2x * t_dist, p_corner[1] + u2y * t_dist)
    # Signed cross product determines CCW (+) vs CW (-) AutoCAD LWPOLYLINE bulge = tan(delta/4)
    cross = (t1[0] - p_corner[0]) * (t2[1] - p_corner[1]) - (t1[1] - p_corner[1]) * (t2[0] - p_corner[0])
    sign = 1.0 if cross < 0 else -1.0
    bulge = round(sign * math.tan(delta * 0.25), 6)
    return {
        "valid": True,
        "rule_id": "REP-CURB-RETURN",
        "cad_entity": "LWPOLYLINE",
        "radius_ft": radius_ft,
        "deflection_deg": round(math.degrees(delta), 1),
        "bulge": bulge,
        "tangent_start_xy": [round_half(t1[0]), round_half(t1[1])],
        "tangent_end_xy": [round_half(t2[0]), round_half(t2[1])],
        "tangent_start_wgs84": [round(v, 6) for v in epsg2229_to_wgs84(t1[0], t1[1])],
        "tangent_end_wgs84": [round(v, 6) for v in epsg2229_to_wgs84(t2[0], t2[1])],
    }


def build_representation_rules_registry() -> dict[str, Any]:
    """Assemble the canonical persistent representation rules registry JSON."""
    return {
        "schema_version": RULE_SCHEMA_VERSION,
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "standalone_zero_ai": True,
        "governing_principle": "Comprehensive collection, intelligent engineering interpretation, standardized representation, and accurate geographic placement.",
        "three_stage_architecture": {
            "collection": "Capture maximum real infrastructure evidence across aerial, street-level, 3D, and authoritative GIS sources.",
            "interpretation": "Understand asset identity, orientation, functional relationships, intersection graph, and missing-asset gaps.",
            "representation": "Translate interpreted infrastructure into clean, simplified, standardized transportation engineering geometry.",
        },
        "cad_geometry_policy": {
            "linear_entity": "LWPOLYLINE",
            "line_command_removed": True,
            "raw_line_entities_permitted": False,
            "arc_representation": "native_lwpolyline_bulge",
            "coordinate_rounding_ft": 0.5,
            "default_crs": "EPSG:2229",
            "web_crs": "EPSG:4326",
        },
        "precedence_hierarchy": RULE_PRECEDENCE_HIERARCHY,
        "rule_categories": list(RULE_CATEGORIES),
        "driveway_standard": {
            "default_rule_id": "REP-DRIVEWAY-90",
            "default_geometry": "standardized_90_degree_curb_opening_lwpolyline",
            "vertex_count": 4,
            "preserve_observed_width_and_location": True,
            "forbid_flared_aprons_in_default": True,
            "rare_exception_criteria": ["functions_as_roadway_intersection", "has_channelized_island"],
        },
        "curb_ramp_typology": CURB_RAMP_FAMILIES,
        "crosswalk_classifications": [
            "observed_marked_crosswalk",
            "inferred_pedestrian_connection",
            "unmarked_crossing",
            "unresolved_crossing",
        ],
        "relational_rules": RELATIONAL_RULES,
        "representation_library": REPRESENTATION_LIBRARY,
        "summary": {
            "precedence_levels": len(RULE_PRECEDENCE_HIERARCHY),
            "rule_categories": len(RULE_CATEGORIES),
            "curb_ramp_families": len(CURB_RAMP_FAMILIES),
            "canonical_asset_representations": len(REPRESENTATION_LIBRARY),
            "relational_rules": len(RELATIONAL_RULES),
            "polyline_only_enforced": True,
            "line_command_removed": True,
        },
    }


def write_representation_rules_registry(path: Path | None = None) -> dict[str, Any]:
    out = path or RULES_REGISTRY_PATH
    out.parent.mkdir(parents=True, exist_ok=True)
    reg = build_representation_rules_registry()
    out.write_text(json.dumps(reg, indent=2) + "\n", encoding="utf-8")
    return reg


if __name__ == "__main__":
    reg = write_representation_rules_registry()
    print(json.dumps(reg["summary"], indent=2))
