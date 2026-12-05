"""Automated tests for Citywide LA Arterial Inventory, Centralized Imagery Registry, OGC GeoPackage Exporter & Standalone Zero-AI Guarantee."""
from __future__ import annotations

import json
import sqlite3
import tempfile
import unittest
from pathlib import Path

from pipeline.asset_inventory.gpkg_export import (
    export_network_dxf,
    export_points_csv_dual_crs,
    geojson_to_gpkg_geom,
    init_geopackage,
    register_gpkg_feature_table,
)
from pipeline.asset_inventory.imagery_registry import (
    REGISTRY_PATH,
    build_imagery_registry,
    resolve_tile_url,
    sources_for_point,
)
from pipeline.asset_inventory.la_arterial_network import classify_la_region

ROOT = Path(__file__).resolve().parent.parent


class TestImageryRegistry(unittest.TestCase):
    def test_all_six_socal_counties_covered_by_active_sources(self) -> None:
        reg = build_imagery_registry()
        sample_points = {
            "Los Angeles": (-118.25, 34.05),
            "Orange": (-117.87, 33.75),
            "Ventura": (-119.23, 34.27),
            "Riverside": (-117.39, 33.95),
            "San Bernardino": (-117.29, 34.11),
            "San Diego": (-117.16, 32.72),
        }
        for county, (lon, lat) in sample_points.items():
            hits = sources_for_point(lon, lat, task="striping", browser_only=True, registry=reg)
            self.assertGreaterEqual(len(hits), 2, f"Expected >=2 active browser imagery sources for {county}")
            self.assertTrue(all(s["status"] == "active" for s in hits))

    def test_la_county_includes_4in_lariac6_and_historical_archive(self) -> None:
        reg = build_imagery_registry()
        la_curb_hits = sources_for_point(-118.3387, 34.1016, task="curbs", browser_only=True, registry=reg)
        self.assertEqual(la_curb_hits[0]["id"], "la_lariac6_2020")
        self.assertLessEqual(la_curb_hits[0]["native_gsd_ft"], 0.35)
        hist_hits = [s for s in sources_for_point(-118.3387, 34.1016, task="historical", registry=reg) if s.get("historical")]
        self.assertGreaterEqual(len(hist_hits), 8)

    def test_resolve_tile_url_and_export_image(self) -> None:
        reg = build_imagery_registry()
        by_id = {s["id"]: s for s in reg["sources"]}
        u_tile = resolve_tile_url(by_id["la_lariac6_2020"], 20, 179651, 418625)
        self.assertIn("/tile/20/418625/179651", u_tile or "")
        u_exp = resolve_tile_url(by_id["oc_aerial_3in"], 19, 90500, 210000)
        self.assertIn("exportImage?bbox=", u_exp or "")
        self.assertNotIn("{bbox_epsg_3857}", u_exp or "")

    def test_published_registry_json_matches_schema(self) -> None:
        self.assertTrue(REGISTRY_PATH.is_file(), "public/data/imagery-registry.json must exist")
        data = json.loads(REGISTRY_PATH.read_text(encoding="utf-8"))
        self.assertTrue(data.get("standalone_zero_ai"))
        self.assertGreaterEqual(data["summary"]["active_sources"], 15)


class TestLARegionClassifier(unittest.TestCase):
    def test_all_six_la_regions_classified_accurately(self) -> None:
        self.assertEqual(classify_la_region(-118.45, 34.20), "San Fernando Valley")
        self.assertEqual(classify_la_region(-118.29, 33.74), "Harbor Area")
        self.assertEqual(classify_la_region(-118.44, 34.05), "Westside")
        self.assertEqual(classify_la_region(-118.28, 33.95), "South Los Angeles")
        self.assertEqual(classify_la_region(-118.19, 34.11), "Northeast Los Angeles")
        self.assertEqual(classify_la_region(-118.25, 34.05), "Central Los Angeles")


class TestGpkgAndMultiFormatExports(unittest.TestCase):
    def test_geopackage_csv_and_dxf_roundtrip(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            tdir = Path(td)
            gpkg = tdir / "test.gpkg"
            conn = init_geopackage(gpkg)
            register_gpkg_feature_table(
                conn, "test_pts", "POINT", [("label", "TEXT")], bbox=(-118.67, 33.70, -118.15, 34.34), replace=True
            )
            blob = geojson_to_gpkg_geom({"type": "Point", "coordinates": [-118.25, 34.05]}, 4326)
            self.assertIsNotNone(blob)
            assert blob is not None
            self.assertEqual(blob[:2], b"GP")
            conn.execute('INSERT INTO "test_pts" (geom, label) VALUES (?, ?)', (blob, "DTLA"))
            conn.commit()
            app_id = conn.execute("PRAGMA application_id").fetchone()[0]
            self.assertEqual(app_id, 0x47504B47)
            contents = conn.execute("SELECT table_name, data_type FROM gpkg_contents").fetchall()
            self.assertIn(("test_pts", "features"), contents)
            conn.close()

            csv_p = tdir / "pts.csv"
            n_csv = export_points_csv_dual_crs(
                [{"label": "DTLA", "lon": -118.25, "lat": 34.05}], csv_p, ["label"]
            )
            self.assertEqual(n_csv, 1)
            txt = csv_p.read_text(encoding="utf-8")
            self.assertIn("easting_ft_2229,northing_ft_2229", txt)

            dxf_p = tdir / "net.dxf"
            dxf_res = export_network_dxf(
                [{
                    "geometry": {"type": "LineString", "coordinates": [[-118.26, 34.05], [-118.25, 34.05]]},
                    "properties": {"designation": "Boulevard II", "region": "Central Los Angeles", "state_route": False},
                }],
                [{"id": "i1", "label": "FIGUEROA / 7TH", "lon": -118.26, "lat": 34.05, "region": "Central Los Angeles", "control_type": "signalized"}],
                dxf_p,
            )
            self.assertEqual(dxf_res["segments_written"], 1)
            self.assertEqual(dxf_res["intersections_written"], 1)
            self.assertIn("LWPOLYLINE", dxf_p.read_text(encoding="utf-8"))


class TestStandaloneZeroAIDependency(unittest.TestCase):
    def test_no_runtime_ai_sdk_or_llm_endpoints_in_app_code(self) -> None:
        forbidden = (
            "api.openai.com",
            "api.anthropic.com",
            "generativelanguage.googleapis.com",
            "import openai",
            "import anthropic",
            "import google.generativeai",
            "from openai",
            "from anthropic",
        )
        scan_dirs = [
            ROOT / "pipeline" / "asset_inventory",
            ROOT / "public" / "js" / "map",
        ]
        for sdir in scan_dirs:
            for p in sdir.rglob("*"):
                if p.suffix not in (".py", ".js"):
                    continue
                content = p.read_text(encoding="utf-8", errors="ignore").lower()
                for tok in forbidden:
                    self.assertNotIn(tok, content, f"Forbidden runtime AI dependency '{tok}' found in {p}")


if __name__ == "__main__":
    unittest.main()
