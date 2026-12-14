"""Offline provider tests. No provider key, imagery or public database required."""
from io import BytesIO
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import Mock, patch
import urllib.error

from pipeline import mapillary_api as api
from pipeline.asset_inventory import mapillary_cv as cv
from pipeline.asset_inventory.connectors import ingest_cv_observations

BBOX = (-118.4444, 34.0584, -118.4434, 34.0593)
POINT = {"type": "Point", "coordinates": [-118.443964, 34.058754]}
PHOTO = {"id": "1", "geometry": POINT, "captured_at": 1532908800000}
SIGN = {"id": "2", "geometry": POINT, "object_type": "traffic_sign",
        "object_value": "unclassified", "last_seen_at": "2017-06-03T11:00:00Z"}
TOKEN = "synthetic-offline-fixture"


def corridor():
    x, y = cv.wgs84_to_epsg2229(*POINT["coordinates"])
    return {(int(x // 300), int(y // 300)): [((x - 100, y), (x + 100, y))]}


def response(data):
    return BytesIO(json.dumps(data).encode())


class Inventory(unittest.TestCase):
    def sample(self, handler):
        with patch("urllib.request.OpenerDirector.open", side_effect=handler):
            return cv.fetch_mapillary_corridor_features([], corridor(), bbox=BBOX, token=TOKEN)

    def test_missing_token_and_extent(self):
        with patch.dict(os.environ, MAPILLARY_ACCESS_TOKEN=""):
            self.assertEqual(cv.fetch_mapillary_corridor_features([], {}, bbox=BBOX)["status"], "unconfigured")
            self.assertEqual(cv.fetch_mapillary_corridor_features([], {}, token=TOKEN)["status"], "no_extent")

    def test_failed_endpoint_never_looks_empty(self):
        cases = [urllib.error.HTTPError("private", code, TOKEN, {}, None) for code in (401, 403, 429, 503)]
        cases += [TimeoutError(TOKEN), b"{", b'{"error":{},"data":[]}', b"{}", b'{"data":[{}]}']
        for error in cases:
            def fake(req, **kw):
                if "/images?" in req.full_url:
                    return response({"data": [PHOTO]})
                if isinstance(error, bytes):
                    return BytesIO(error)
                raise error
            with self.subTest(error=type(error).__name__):
                got = self.sample(fake)
                self.assertFalse(got["available"])
                self.assertEqual(got["status"], "failed")
                self.assertEqual(got["sources"], [])
                self.assertNotIn(TOKEN, str(got))

    def test_empty_bbox_does_not_expand(self):
        with patch("urllib.request.OpenerDirector.open", side_effect=lambda *a, **k: response({"data": []})), \
                patch.object(cv, "_fetch_vtp_tile") as extra:
            got = cv.fetch_mapillary_corridor_features([(1, 2)], {}, bbox=BBOX, token=TOKEN)
            extra.assert_not_called()
        self.assertTrue(got["available"])
        self.assertEqual((got["status"], got["photo_count"]), ("empty", 0))

    def test_tile_failure_is_explicit(self):
        with patch("urllib.request.urlopen", side_effect=TimeoutError(TOKEN)):
            got = cv.fetch_mapillary_corridor_features([(1, 2)], {}, token=TOKEN)
        self.assertFalse(got["available"])
        self.assertNotIn(TOKEN, str(got))

    def test_photo_link_and_feature_history_are_distinct(self):
        def fetch(req, **kw):
            self.assertEqual(req.get_header("Authorization"), "OAuth " + TOKEN)
            self.assertNotIn(TOKEN, req.full_url)
            data = [PHOTO] if "/images?" in req.full_url else [SIGN, dict(SIGN, id="3")]
            return response({"data": data})

        got = self.sample(fetch)
        self.assertTrue(got["available"])
        self.assertEqual(got["provider_features"], 2)
        self.assertEqual(got["last_photo_date"], "2018-07-30")
        src, = got["sources"]
        self.assertEqual(src["asset_type"], "mutcd_sign")
        obs, = ingest_cv_observations(src["geojson"], source_system=src["source_system"],
                                      model_name=src["model_name"], capture_date=src["capture_date"])
        self.assertEqual(obs["source_system"], "street_cv")
        self.assertFalse(obs["capture_date"])
        attrs = obs["attributes"]
        self.assertTrue(attrs["review_required"])
        self.assertEqual(attrs["nearest_photo_date"], "2018-07-30")
        self.assertEqual([x["feature_id"] for x in attrs["mapillary_evidence"]], ["2", "3"])
        self.assertEqual(attrs["mapillary_evidence"][0]["last_seen_at"], SIGN["last_seen_at"])

    def test_unknown_photo_date(self):
        got = self.sample(lambda *a, **k: response({"data": [dict(PHOTO, captured_at=None)]}))
        self.assertIsNone(got["last_photo_date"])
        self.assertEqual(got["dated_photos"], 0)

    def test_pagination_bounded_to_provider_and_duplicates_removed(self):
        session = Mock()
        first = {"data": [PHOTO], "paging": {"next": "https://invalid.example", "cursors": {"after": "c1"}}}
        session.get.return_value.status_code = 200
        session.get.return_value.json.side_effect = [first, {"data": [PHOTO, dict(PHOTO, id="4")]}]
        self.assertEqual(len(api.graph_rows("images", {}, TOKEN, session=session)), 2)
        for call in session.get.call_args_list:
            self.assertEqual(call.args[0], api.ROOT + "/images")
            self.assertFalse(call.kwargs["allow_redirects"])
        self.assertEqual(session.get.call_args.kwargs["params"]["after"], "c1")

    def test_truncation_is_not_coverage(self):
        for paging in ({"next": "ignored"}, {"next": "ignored", "cursors": {"after": "same"}}):
            with patch.object(api, "_page", return_value={"data": [], "paging": paging}):
                with self.assertRaises(api.MapillaryError):
                    api.graph_rows("images", {}, TOKEN)


class Integration(unittest.TestCase):
    def test_cache_only_success_and_retry_failed_call(self):
        from pipeline.curb_recon import imagery
        with patch.dict(os.environ, MAPILLARY_ACCESS_TOKEN=TOKEN):
            for fn in (imagery.fetch_mapillary_images_summary, imagery.fetch_mapillary_map_features):
                with self.subTest(fn=fn.__name__), TemporaryDirectory() as tmp:
                    session = Mock()
                    session.get.return_value.status_code = 403
                    with self.assertRaises(api.MapillaryError):
                        fn(BBOX, Path(tmp), session=session)
                    self.assertEqual(list(Path(tmp).iterdir()), [])
                    session.get.return_value.status_code = 200
                    session.get.return_value.json.return_value = {"data": [PHOTO]}
                    good = fn(BBOX, Path(tmp), session=session)
                    self.assertEqual(good, fn(BBOX, Path(tmp), session=session))
                    self.assertEqual(session.get.call_count, 2)
                    self.assertEqual(session.get.call_args.kwargs["headers"]["Authorization"], "OAuth " + TOKEN)
                    if isinstance(good, dict):
                        self.assertEqual(good["latest_date"], "2018-07-30")

    def test_qa_distinguishes_unchecked_empty_and_pending(self):
        from pipeline.asset_inventory.area_extractor import _street_review
        for available, count, label in ((False, None, "STREET_LEVEL_UNCHECKED"),
                                       (True, 0, "PARTIAL_NO_STREET_LEVEL_IMAGERY"),
                                       (True, 1, "PENDING_STREET_LEVEL_REVIEW")):
            result = _street_review({"available": available, "photo_count": count or 0}, 0)
            self.assertEqual(result["mapillary_photos"], count)
            self.assertEqual(result["collection_completeness_honest_status"], label)

    def test_successful_detections_are_review_only(self):
        from pipeline.asset_inventory import area_extractor as area
        def fetch(req, **kw):
            return response({"data": [PHOTO] if "/images?" in req.full_url else [SIGN]})
        with patch("urllib.request.OpenerDirector.open", side_effect=fetch):
            sample = cv.fetch_mapillary_corridor_features([], corridor(), bbox=BBOX, token=TOKEN)
        with patch.object(area, "RemotePMTiles", return_value=Mock(max_zoom=14)), \
                patch.object(area, "_fetch_tiles_parallel", return_value=[]), \
                patch.object(area, "fetch_mapillary_corridor_features", return_value=sample), \
                patch("pipeline.asset_inventory.la_municipal_collectors.fetch_la_municipal_assets_in_bbox", return_value={}), \
                patch("pipeline.asset_inventory.la_municipal_collectors.detect_aerial_driveways_and_arrows", return_value={}), \
                patch.object(area, "upsert_extraction_into_db") as update, TemporaryDirectory() as tmp:
            result = area.extract_map_selection(BBOX)
            update.assert_not_called()
            self.assertTrue(result["qa_report"]["inspector_audit"]["passed"])
            self.assertEqual(result["qa_report"]["imagery_cv_summary"]["mapillary_review_pending"], 1)
            private = area.extract_map_selection(BBOX, feed_db=False, out_dir=Path(tmp))
            exported = json.loads((Path(tmp) / "mapillary-review.geojson").read_bytes())
            self.assertEqual(private["mapillary_review"], exported)
            self.assertEqual(exported["review_state"], "pending")
            feature, = exported["features"]
            original, = feature["properties"]["mapillary_evidence"]
            self.assertEqual(original["source_coordinates"], POINT["coordinates"])
            self.assertEqual(result["geojson"]["features"], [])
            self.assertNotIn(feature["id"], str(result["blocklab"]) + result["dxf"])
            update.assert_not_called()

    def test_corridor_seeding_skips_unreviewed_or_failed_inputs(self):
        from pipeline.asset_inventory import map_database as database
        with TemporaryDirectory() as tmp, patch.object(database, "upsert_extraction_into_db") as upsert:
            root = Path(tmp)
            folder = root / "sunset-blvd"
            folder.mkdir()
            for report in ({"mapillary_status": "failed"}, {"mapillary_review_pending": 1},
                           {"mapillary_3d_cv_features": 1}):
                (folder / "qa-report.json").write_text(json.dumps({
                    "inspector_audit": {"passed": True}, "imagery_cv_summary": report
                }))
                database.seed_db_from_poc(root, root / "database")
                upsert.assert_not_called()

    def test_failed_request_does_not_write_to_main_database(self):
        from pipeline.asset_inventory import area_extractor as area
        failure = {"available": False, "status": "failed", "reason": "images HTTP 403", "photo_count": 0}
        with patch.object(area, "RemotePMTiles", return_value=Mock(max_zoom=14)), \
                patch.object(area, "_fetch_tiles_parallel", return_value=[]), \
                patch.object(area, "fetch_mapillary_corridor_features", return_value=failure), \
                patch("pipeline.asset_inventory.la_municipal_collectors.fetch_la_municipal_assets_in_bbox", return_value={}), \
                patch("pipeline.asset_inventory.la_municipal_collectors.detect_aerial_driveways_and_arrows", return_value={}), \
                patch.object(area, "upsert_extraction_into_db") as update:
            got = area.extract_map_selection(BBOX)
        update.assert_not_called()
        self.assertIsNone(got["db_manifest"])
        self.assertIsNone(got["qa_report"]["imagery_cv_summary"]["mapillary_photos"])


if __name__ == "__main__":
    unittest.main()
