"""Synthetic fixtures only. Rendering uses an offline Qt display."""

import datetime as dt
import io
import os
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import google_display as g
from PIL import Image


def example(host, path, args, payload=None):
    if path.endswith("/metadata"):
        return {
            "status": "OK",
            "pano_id": "fixture",
            "copyright": "Example",
            "date": "2020-01",
            "location": {"lat": g.LAT, "lng": g.LON},
        }
    if path.endswith("/createSession"):
        return {
            "tileHeight": 256,
            "tileWidth": 256,
            "expiry": 3000000000,
            "imageFormat": "jpeg",
            "session": "fixture",
        }
    if path.endswith("/viewport"):
        assert (
            args["north"] > g.LAT > args["south"]
            and args["east"] > g.LON > args["west"]
        )
        return {
            "copyright": "Example",
            "maxZoomRects": [
                {"maxZoom": 20, "north": 90, "south": -90, "west": -180, "east": 180}
            ],
        }
    if path.endswith("/streetview"):
        assert args["return_error_code"] == "true"
        size = (640, 400)
    else:
        assert path.startswith("/v1/2dtiles/18/")
        size = (256, 256)
    b = io.BytesIO()
    Image.new("RGB", size, (127, 127, 164)).save(b, format="JPEG")
    return b.getvalue()


class Check(unittest.TestCase):
    def setUp(self):
        patcher = patch.dict(
            os.environ,
            {
                "LANG": "C.UTF-8",
                "QT_QPA_PLATFORM": "offscreen",
                "SDS_LEDGER_STOP_TOTAL": "2",
                "SDS_APPROVED_USE": "isolated-display",
            },
            clear=True,
        )
        patcher.start()
        self.addCleanup(patcher.stop)
        d = TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.path = Path(d.name) / "test.csv"
        self.now = dt.datetime.now(dt.UTC)
        self.header = (
            "utc_time,sku,events,unit_price_per_1k,cost_usd,running_total_usd,purpose\n"
        )
        self.line = f"{self.now.isoformat()},static_street_view,1,7,0.007,0.007,SDS-117-PV1-LA-display-street\n"
        self.tile = f"{self.now.isoformat()},map_tiles_2d,1,0.60,0.0006,0.0076,SDS-117-PV1-LA-display-2d\n"
        self.path.write_text(self.header + self.line + self.tile)

    def test_missing_runtime(self):
        with patch.object(g, "request") as req:
            self.assertEqual(g.main(), 2)
            req.assert_not_called()

    def test_ledger(self):
        g.reservation("street", self.path, self.now)
        g.reservation("2d", self.path, self.now)
        with self.assertRaises(ValueError):
            g.reservation("street", self.path, self.now + dt.timedelta(minutes=16))
        with (
            patch.dict(os.environ, {"SDS_LEDGER_STOP_TOTAL": "0.0076"}),
            self.assertRaises(ValueError),
        ):
            g.reservation("street", self.path, self.now)
        for v in [
            "",
            self.line + self.line.replace("0.007,0.007", "0.007,0.014"),
            self.line.replace(",7,", ",1,"),
            self.line.replace("0.007,0.007", "0.007,0.003"),
        ]:
            self.path.write_text(self.header + v)
            with self.assertRaises(ValueError):
                g.reservation("street", self.path, self.now)

    def test_street(self):
        with patch.object(g, "request", side_effect=example) as r:
            self.assertEqual(g.street()[1], (640, 400))
            self.assertEqual(r.call_count, 2)
        for m in [
            {"status": "ZERO_RESULTS"},
            {"status": "REQUEST_DENIED"},
            {"status": "OK", "pano_id": ""},
        ]:
            with (
                patch.object(g, "request", return_value=m) as r,
                self.assertRaises(ValueError),
            ):
                g.street()
            self.assertEqual(r.call_count, 1)

    def test_2d(self):
        with patch.object(g, "request", side_effect=example) as r:
            self.assertEqual(g.satellite()[1], (256, 256))
            self.assertEqual(r.call_count, 3)
        for response in [{"expiry": 0}, {"expiry": 3000000000, "session": ""}]:
            with (
                patch.object(g, "request", return_value=response) as r,
                self.assertRaises(ValueError),
            ):
                g.satellite()
            self.assertEqual(r.call_count, 1)
        with (
            patch.object(
                g,
                "request",
                side_effect=[example(None, "/createSession", {}), {"copyright": ""}],
            ) as r,
            self.assertRaises(ValueError),
        ):
            g.satellite()
        self.assertEqual(r.call_count, 2)

    def test_render(self):
        with patch.object(g, "request", side_effect=example) as r:
            for name in ("street", "2d"):
                g.show_google(name, self.path, 50)
                with self.assertRaises(FileExistsError):
                    g.show_google(name, self.path, 50)
            self.assertEqual(r.call_count, 5)


if __name__ == "__main__":
    unittest.main()
