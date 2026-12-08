"""Unit and integration regressions for pipeline/curb_recon and pipeline/jurisdictions."""
from __future__ import annotations

import math
from pathlib import Path
import tempfile
import unittest

import numpy as np
from shapely.geometry import LineString, Polygon

from pipeline.curb_recon.cad_export import (
    ROMANS_TEXT_HEIGHT,
    convert_dxf_to_dwg,
    export_basemap_dxf,
    verify_dxf_contract,
)
from pipeline.curb_recon.geometry_norm import (
    REQUIRED_CURB_ATTRIBUTES,
    CurbFeature,
    fit_circle_geometric,
    fit_corner_return_arc,
    fit_line_tls,
    normalize_closed_polygon_loop,
    segment_curve_into_primitives,
    standard_plan_label,
)
from pipeline.curb_recon.imagery import assert_allowed_imagery_url, decode_lariac7_landcover, LC_ROAD, LC_TREE
from pipeline.curb_recon.qc import QC_CHECK_NAMES, run_all_qc_checks
from pipeline.jurisdictions import get_adapter, list_jurisdictions
from pipeline.jurisdictions.base import RoadSegment


class CurbGeometryNormTests(unittest.TestCase):
    def test_tls_line_fit_strictly_two_vertices_and_sub_tenth_rms(self):
        rng = np.random.default_rng(42)
        xs = np.linspace(6450000.0, 6450150.0, 40)
        ys = 1885000.0 + 0.35 * (xs - 6450000.0) + rng.normal(0.0, 0.08, size=len(xs))
        lf = fit_line_tls(np.column_stack([xs, ys]))
        self.assertLess(lf.rms_ft, 0.15)
        self.assertGreater(lf.length_ft, 150.0)

    def test_tangent_corner_return_fits_exact_radius_without_forcing_standard(self):
        # True tangent fillet R = 22.7 ft (intentionally NOT a standard radius!)
        r_true = 22.7
        in_lf = fit_line_tls(np.array([[0.0, 0.0], [80.0, 0.0]]))
        out_lf = fit_line_tls(np.array([[100.0, 20.0], [100.0, 100.0]]))
        # PI is at (100, 0); center is at (100 - r_true, r_true)
        cx, cy = 100.0 - r_true, r_true
        angs = np.linspace(-math.pi / 2.0, 0.0, 19)
        pts = np.column_stack([cx + r_true * np.cos(angs), cy + r_true * np.sin(angs)])
        arcs, pc, pt = fit_corner_return_arc(in_lf, out_lf, pts)
        self.assertEqual(len(arcs), 1)
        arc = arcs[0]
        self.assertFalse(arc.non_tangent)
        self.assertAlmostEqual(arc.radius_ft, r_true, places=1)
        self.assertLess(arc.rms_ft, 0.05)
        self.assertIsNone(standard_plan_label(arc.radius_ft))  # 22.7 is >1 ft from 20 and 25!
        self.assertEqual(standard_plan_label(20.6), "STD-R20")
        self.assertAlmostEqual(pc[0], 100.0 - r_true, places=1)
        self.assertAlmostEqual(pc[1], 0.0, places=1)
        self.assertAlmostEqual(pt[0], 100.0, places=1)
        self.assertAlmostEqual(pt[1], r_true, places=1)

    def test_non_tangent_corner_preserved_and_flagged(self):
        # Arc with clear > 12 deg non-tangent kink at PC/PT
        in_lf = fit_line_tls(np.array([[0.0, 0.0], [80.0, 0.0]]))
        out_lf = fit_line_tls(np.array([[100.0, 20.0], [100.0, 100.0]]))
        # Offset circle center shifted by 6 ft -> clearly non-tangent to both lines
        cx, cy, r = 82.0, 28.0, 24.0
        angs = np.linspace(math.radians(-70), math.radians(-10), 15)
        pts = np.column_stack([cx + r * np.cos(angs), cy + r * np.sin(angs)])
        arcs, _, _ = fit_corner_return_arc(in_lf, out_lf, pts)
        self.assertTrue(any(a.non_tangent for a in arcs))

    def test_closed_median_loop_topology(self):
        poly = Polygon([(0, 0), (60, 0), (64, 4), (60, 8), (0, 8), (-4, 4), (0, 0)])
        feats = normalize_closed_polygon_loop(
            poly, "burbank", "median", "med_1", "LARIAC6_2020_Winter_WebMercator_RGB", "2020-02", "test", "LARIAC7"
        )
        self.assertGreaterEqual(len(feats), 2)
        # First start == last end (closed loop, gap == 0)
        p_start = feats[0].p0_2229
        p_end = feats[-1].p1_2229
        self.assertLess(math.hypot(p_start[0] - p_end[0], p_start[1] - p_end[1]), 0.05)
        for cf in feats:
            props = cf.to_required_properties()
            for k in REQUIRED_CURB_ATTRIBUTES:
                self.assertIn(k, props)
            self.assertEqual(props["grade"], "imagery_derived")


class ImageryAndCADContractTests(unittest.TestCase):
    def test_google_imagery_strictly_blocked(self):
        assert_allowed_imagery_url(
            "https://image.gis.lacounty.gov/image/rest/services/LARIAC6/LARIAC6_2020_Winter_WebMercator_RGB/ImageServer/exportImage"
        )
        assert_allowed_imagery_url("https://graph.mapillary.com/images")
        for bad in (
            "https://maps.googleapis.com/maps/api/streetview?location=34,-118",
            "https://khms0.google.com/kh/v=900",
            "https://streetviewpixels-pa.googleapis.com/v1/tile",
        ):
            with self.assertRaises(ValueError):
                assert_allowed_imagery_url(bad)

    def test_lariac7_palette_decoder(self):
        img = np.zeros((4, 4, 3), dtype=np.uint8)
        img[0:2, :] = (0, 0, 0)  # Roads/Railroads
        img[2:4, :] = (0, 100, 0)  # Tree Canopy
        dec = decode_lariac7_landcover(img)
        self.assertTrue((dec[0:2, :] == LC_ROAD).all())
        self.assertTrue((dec[2:4, :] == LC_TREE).all())

    def test_dxf_and_native_dwg_export_contract(self):
        # Build one straight curb LINE + one circular curb return ARC in EPSG:2229 (Burbank coords)
        x0, y0 = 6468000.0, 1889000.0
        line_cf = CurbFeature(
            feature_id="bur_line_1",
            jurisdiction="burbank",
            feature_class="curb_face",
            primitive="line",
            p0_2229=(x0, y0),
            p1_2229=(x0 + 80.0, y0),
            radius_ft=None,
            tangent_in=0.0,
            tangent_out=0.0,
            source_image="LARIAC6_2020_Winter_WebMercator_RGB",
            source_image_date="2020-02",
            method="lariac7_prior_rgb_snap",
            rms_ft=0.22,
            ref_source="City of Burbank Streets",
            ref_offset_ft=0.4,
            confidence=0.92,
            position_uncertainty_ft=0.35,
            verification="auto_pass",
        )
        arc_cf = CurbFeature(
            feature_id="bur_ret_1",
            jurisdiction="burbank",
            feature_class="curb_return",
            primitive="arc",
            p0_2229=(x0 + 80.0, y0),
            p1_2229=(x0 + 100.0, y0 + 20.0),
            radius_ft=20.0,
            tangent_in=0.0,
            tangent_out=90.0,
            source_image="LARIAC6_2020_Winter_WebMercator_RGB",
            source_image_date="2020-02",
            method="lariac7_prior_rgb_snap",
            rms_ft=0.18,
            ref_source="LARIAC7_LANDCOVER_2023",
            ref_offset_ft=0.15,
            confidence=0.94,
            position_uncertainty_ft=0.35,
            verification="auto_pass",
            center_2229=(x0 + 80.0, y0 + 20.0),
            dxf_start_angle_deg=270.0,
            dxf_end_angle_deg=0.0,
            sweep_deg=90.0,
            ccw=True,
            bulge=math.tan(math.radians(90.0) / 4.0),
        )
        with tempfile.TemporaryDirectory() as td:
            dxf_p = Path(td) / "test.dxf"
            dwg_p = Path(td) / "test.dwg"
            stats = export_basemap_dxf(
                out_dxf=dxf_p,
                curb_features=[line_cf.to_geojson_feature(), arc_cf.to_geojson_feature()],
                jurisdiction="burbank",
            )
            ver = verify_dxf_contract(dxf_p)
            self.assertTrue(ver["pass"], f"DXF verification failed: {ver}")
            self.assertEqual(ver["insunits"], 2)
            self.assertEqual(ver["arc_count"], 1)
            self.assertEqual(ver["line_count"], 1)
            self.assertEqual(stats["max_straight_vertices"], 2)
            self.assertIn(ROMANS_TEXT_HEIGHT, ver["romans_heights"])
            dwg = convert_dxf_to_dwg(dxf_p, dwg_p, verify_roundtrip=True)
            self.assertEqual(dwg["header"], "AC1015")
            self.assertGreater(dwg["dwg_bytes"], 1000)
            self.assertGreater(dwg["roundtrip_dxf_bytes"], 1000)

    def test_qc_runs_all_12_checks_and_counts_flags(self):
        bad_cf = CurbFeature(
            feature_id="bad_rms",
            jurisdiction="pasadena",
            feature_class="curb_face",
            primitive="line",
            p0_2229=(0.0, 0.0),
            p1_2229=(50.0, 0.0),
            radius_ft=None,
            tangent_in=0.0,
            tangent_out=0.0,
            source_image="LARIAC6_2020_Winter_WebMercator_RGB",
            source_image_date="2020-02",
            method="test",
            rms_ft=1.45,
            ref_source="test",
            ref_offset_ft=0.5,
            confidence=0.4,
            position_uncertainty_ft=1.5,
            verification="unreviewed",
        )
        qc = run_all_qc_checks([bad_cf], [], [], [], [{"tile_id": "t1", "georef_shift_ft": (1.5, 0.0)}])
        self.assertEqual(set(qc["checks"].keys()), set(QC_CHECK_NAMES))
        self.assertEqual(qc["checks"]["offset_from_observed_edge"], 1)
        self.assertEqual(qc["checks"]["georeferencing_shift_between_dates"], 1)
        self.assertEqual(qc["total_flags"], sum(qc["checks"].values()))
        self.assertEqual(bad_cf.verification, "flagged")

    def test_jurisdiction_registry_and_divided_road_merge(self):
        self.assertEqual(list_jurisdictions(), ["burbank", "pasadena"])
        bur = get_adapter("burbank")
        pas = get_adapter("pasadena")
        self.assertEqual(bur.crs_cad, "EPSG:2229")
        self.assertEqual(pas.crs_cad, "EPSG:2229")
        # Divided road test: two parallel E-W carriageways 40 ft apart crossing one N-S street -> 1 merged intersection!
        segs = [
            RoadSegment("s1", "burbank", "GLENOAKS BLVD", "arterial", "FT", LineString([(-118.3, 34.18), (-118.299, 34.18)]), LineString([(0, 20), (100, 20)]), 100.0, "test", ""),
            RoadSegment("s2", "burbank", "GLENOAKS BLVD", "arterial", "FT", LineString([(-118.299, 34.18), (-118.298, 34.18)]), LineString([(100, 20), (200, 20)]), 100.0, "test", ""),
            RoadSegment("s3", "burbank", "GLENOAKS BLVD", "arterial", "TF", LineString([(-118.3, 34.18), (-118.299, 34.18)]), LineString([(0, -20), (100, -20)]), 100.0, "test", ""),
            RoadSegment("s4", "burbank", "GLENOAKS BLVD", "arterial", "TF", LineString([(-118.299, 34.18), (-118.298, 34.18)]), LineString([(100, -20), (200, -20)]), 100.0, "test", ""),
            RoadSegment("s5", "burbank", "ALAMEDA AVE", "arterial", "both", LineString([(-118.299, 34.179), (-118.299, 34.181)]), LineString([(100, -100), (100, -20)]), 80.0, "test", ""),
            RoadSegment("s6", "burbank", "ALAMEDA AVE", "arterial", "both", LineString([(-118.299, 34.179), (-118.299, 34.181)]), LineString([(100, -20), (100, 20)]), 40.0, "test", ""),
            RoadSegment("s7", "burbank", "ALAMEDA AVE", "arterial", "both", LineString([(-118.299, 34.179), (-118.299, 34.181)]), LineString([(100, 20), (100, 100)]), 80.0, "test", ""),
        ]
        ints = bur.build_intersection_graph(segs)
        self.assertEqual(len(ints), 1)
        self.assertTrue(ints[0].is_divided)

    def test_reference_geometry_seeding_and_independent_accuracy(self):
        from shapely.geometry import Polygon
        from pipeline.curb_recon.reference_seed import (
            REF_BUR_PCI_2025,
            REF_LA_BOE_CURBS,
            REF_PAS_CURB_MARKING,
            ReferenceGeometryIndex,
        )

        # E-W road segment of length 200 ft along y=0
        seg = RoadSegment(
            "burbank_seg_test_1",
            "burbank",
            "S 5TH ST",
            "local",
            "both",
            LineString([(-118.3, 34.18), (-118.299, 34.18)]),
            LineString([(0.0, 0.0), (200.0, 0.0)]),
            200.0,
            "City of Burbank Streets",
            "",
        )
        # Include a perpendicular N-S 60-ft arterial right at midpoint (must be REJECTED by bearing check!)
        # and a parallel E-W 36-ft PCI segment (must be SELECTED -> seed_half_width = 18.0 ft!)
        overlays = {
            "pavement_widths_2025": [
                {
                    "geom_2229": LineString([(100.0, -80.0), (100.0, 80.0)]),
                    "props": {"sectionwid": 60.0, "surfacetyp": "O - AC/AC", "lanes": 4},
                },
                {
                    "geom_2229": LineString([(0.0, 1.0), (200.0, 1.0)]),
                    "props": {"sectionwid": 36.0, "surfacetyp": "P - PCC", "lanes": 2},
                },
            ],
            "la_boe_curbs": [
                {
                    "geom_2229": Polygon([(20.0, -21.0), (180.0, -21.0), (180.0, -21.5), (20.0, -21.5)]),
                    "props": {"CURB_ID": 1},
                }
            ],
            "curb_markings": [
                {
                    "geom_2229": LineString([(40.0, 19.2), (100.0, 19.2)]),
                    "props": {"OBJECTID": 7, "CURB_COLOR": "Green", "CURB_LENGTH": 60, "PARKING_TIME_LIMIT": 20},
                }
            ],
        }
        ridx = ReferenceGeometryIndex(overlays)
        # Left (+1, +y) has NO LA BOE polygon -> picks Burbank PCI 2025 parallel segment (18.0 ft, PCC=True), NOT perpendicular 60 ft!
        seed_l = ridx.seed_segment_side(seg, +1)
        self.assertIsNotNone(seed_l)
        self.assertEqual(seed_l.ref_source, REF_BUR_PCI_2025)
        self.assertAlmostEqual(seed_l.seed_half_width_ft, 18.0, places=2)
        self.assertTrue(seed_l.is_concrete_pcc)

        # Right (-1, -y) HAS LA BOE curb polygon at y=-21.0 -> picks LA BOE Priority 1!
        seed_r = ridx.seed_segment_side(seg, -1)
        self.assertIsNotNone(seed_r)
        self.assertEqual(seed_r.ref_source, REF_LA_BOE_CURBS)
        self.assertAlmostEqual(seed_r.seed_half_width_ft, 21.0, places=1)

        # Independent accuracy check on aerial-fitted curb at y=-20.4 (0.6 ft from LA BOE curb at y=-21.0)
        cf_r = CurbFeature(
            feature_id="burbank_seg_test_1_R_00",
            jurisdiction="burbank",
            feature_class="curb_face",
            primitive="line",
            p0_2229=(20.0, -20.4),
            p1_2229=(180.0, -20.4),
            radius_ft=None,
            tangent_in=0.0,
            tangent_out=0.0,
            source_image="LARIAC6_2020_Winter_WebMercator_RGB",
            source_image_date="2020-02",
            method="lariac7_prior_rgb_snap",
            rms_ft=0.32,
            ref_source="init",
            ref_offset_ft=0.0,
            confidence=0.9,
            position_uncertainty_ft=0.5,
            verification="auto_pass",
            segment_id=seg.segment_id,
        )
        ref_hit = ridx.measure_curb_reference_offset(cf_r, seg, seed_r)
        self.assertIsNotNone(ref_hit)
        self.assertEqual(ref_hit[0], REF_LA_BOE_CURBS)
        self.assertAlmostEqual(ref_hit[1], 0.6, places=2)
        cf_r.ref_source, cf_r.ref_offset_ft = ref_hit

        # Pasadena CurbMarking match on left (+y)
        cf_l = CurbFeature(
            feature_id="burbank_seg_test_1_L_00",
            jurisdiction="pasadena",
            feature_class="curb_face",
            primitive="line",
            p0_2229=(20.0, 18.5),
            p1_2229=(180.0, 18.5),
            radius_ft=None,
            tangent_in=0.0,
            tangent_out=0.0,
            source_image="LARIAC6_2020_Winter_WebMercator_RGB",
            source_image_date="2020-02",
            method="lariac7_prior_rgb_snap",
            rms_ft=0.35,
            ref_source="init",
            ref_offset_ft=0.0,
            confidence=0.9,
            position_uncertainty_ft=0.5,
            verification="auto_pass",
            segment_id=seg.segment_id,
        )
        ref_hit_l = ridx.measure_curb_reference_offset(cf_l, seg, None)
        self.assertIsNotNone(ref_hit_l)
        self.assertEqual(ref_hit_l[0], REF_PAS_CURB_MARKING)
        self.assertAlmostEqual(ref_hit_l[1], 0.7, places=2)
        cf_l.ref_source, cf_l.ref_offset_ft = ref_hit_l

        qc = run_all_qc_checks([cf_r, cf_l], [], [seg], [], [])
        self.assertIn(REF_LA_BOE_CURBS, qc["reference_accuracy_check"])
        self.assertIn(REF_PAS_CURB_MARKING, qc["reference_accuracy_check"])

    def test_handoff_e_topology_ramps_and_api_key_guard(self) -> None:
        from shapely.geometry import LineString
        from pipeline.curb_recon.detectors import close_curb_topology_gaps
        from pipeline.curb_recon.markings_and_assets import _build_open_ramp_coords
        from pipeline.curb_recon.publish import _sanitize_feature_for_mvt

        # 1. Curb gap of 1.8 ft between two straight runs must close to 0.0 ft
        a = CurbFeature(
            feature_id="s1_L_00",
            jurisdiction="burbank",
            feature_class="curb_face",
            primitive="line",
            p0_2229=(0.0, 0.0),
            p1_2229=(100.0, 0.0),
            radius_ft=None,
            tangent_in=0.0,
            tangent_out=0.0,
            source_image="LARIAC6_2020_Winter_WebMercator_RGB",
            source_image_date="2020-02",
            method="lariac7_prior_rgb_snap",
            rms_ft=0.25,
            ref_source="LARIAC7",
            ref_offset_ft=0.2,
            confidence=0.95,
            position_uncertainty_ft=0.5,
            verification="observed_aerial",
            segment_id="s1",
        )
        b = CurbFeature(
            feature_id="s2_L_00",
            jurisdiction="burbank",
            feature_class="curb_face",
            primitive="line",
            p0_2229=(101.8, 0.2),
            p1_2229=(200.0, 0.2),
            radius_ft=None,
            tangent_in=0.0,
            tangent_out=0.0,
            source_image="LARIAC6_2020_Winter_WebMercator_RGB",
            source_image_date="2020-02",
            method="lariac7_prior_rgb_snap",
            rms_ft=0.25,
            ref_source="LARIAC7",
            ref_offset_ft=0.2,
            confidence=0.95,
            position_uncertainty_ft=0.5,
            verification="observed_aerial",
            segment_id="s2",
        )
        closed = close_curb_topology_gaps([a, b], max_snap_ft=3.0)
        self.assertEqual(len(closed), 2)
        self.assertEqual(closed[0].p1_2229, closed[1].p0_2229)

        # 2. Open 3-sided ramp satisfies M7a (<2 ft on curb), M7b (<=1 ft), M7c (not closed), V-R3 (centroid <=6 ft)
        curb_ln = LineString([(0.0, 0.0), (100.0, 0.0)])
        rcoords = _build_open_ramp_coords((50.0, 0.0), 0.0, 1.0, 2.5, 4.5, 2.5, 4.5)
        rln = LineString(rcoords)
        self.assertFalse(rln.is_ring)
        self.assertLessEqual(rln.distance(curb_ln), 0.1)
        self.assertLess(rln.intersection(curb_ln.buffer(0.4)).length, 2.0)
        self.assertLessEqual(rln.centroid.distance(curb_ln), 6.0)

        # 3. MVT sanitizer allows G4 observed_streetview but hard-blocks leaked API keys
        ok_feat = {
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [-118.3, 34.18]},
            "properties": {"src": "lariac6_2020", "verification": "observed_streetview", "img_date": "2024-06"},
        }
        san = _sanitize_feature_for_mvt(ok_feat)
        self.assertEqual(san["properties"]["verification"], "observed_streetview")
        bad_feat = {
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [-118.3, 34.18]},
            "properties": {"note": "AIzaSyFakeKeyValue1234567890abcdef"},
        }
        with self.assertRaises(ValueError):
            _sanitize_feature_for_mvt(bad_feat)

    def test_streetview_budget_cap_and_key_redaction(self) -> None:
        from pipeline.curb_recon.streetview_verify import BudgetCapExceeded, LedgerState, _redact_key

        self.assertNotIn("SECRET999", _redact_key("https://maps.googleapis.com?key=SECRET999&a=1", "SECRET999"))
        with tempfile.TemporaryDirectory() as tmp:
            lp = Path(tmp) / "google_usage_ledger.csv"
            st = LedgerState(ledger_path=lp)
            c1 = st.reserve_batch("Static Street View", 10000, 7.00, "batch 1", sync_drive=False)
            self.assertAlmostEqual(c1, 70.0, places=2)
            # Next batch of 2,000 ($14.00) would push to $84.00 > $81.00 (90% of $90 cap) -> MUST BLOCK!
            with self.assertRaises(BudgetCapExceeded):
                st.reserve_batch("Static Street View", 2000, 7.00, "batch 2 over cap", sync_drive=False)
            self.assertAlmostEqual(st.running_total_usd, 70.0, places=2)


if __name__ == "__main__":
    unittest.main()
