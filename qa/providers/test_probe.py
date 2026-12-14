import io
import json
import os
import unittest
from contextlib import redirect_stdout
from unittest.mock import patch

import mapillary_probe as p
from PIL import Image


class Checks(unittest.TestCase):
    def setUp(self):
        self.iface = []
        self.entry = {
            "id": "1",
            "captured_at": 1640995200000,
            "geometry": {"type": "Point", "coordinates": [-118.444, 34.0585]},
            "object_type": "point",
            "object_value": "stop",
            "thumb_1024_url": "https://images.example.fbcdn.net/view?private",
        }
        temp = io.BytesIO()
        Image.new("RGB", (64, 64)).save(temp, format="JPEG")
        self.data = temp.getvalue()

    def fetch(self, host, path, mime, auth=None):
        self.iface.append((host, auth is not None))
        if mime == "image/jpeg":
            return self.data
        return json.dumps({"data": [self.entry]}).encode()

    def run_check(self, expected, fetch=None):
        out = io.StringIO()
        with (
            redirect_stdout(out),
            patch.object(p, "get", side_effect=fetch or self.fetch),
            patch.dict(os.environ, {"MAPILLARY_ACCESS_TOKEN": "fixture-only"}),
        ):
            self.assertEqual(p.check(), expected)
        self.assertNotIn("private", out.getvalue())
        self.assertNotIn("fixture-only", out.getvalue())

    def test_valid(self):
        self.run_check(0)
        self.assertEqual(
            self.iface,
            [(p.ORIGIN, True), (p.ORIGIN, True), ("images.example.fbcdn.net", False)],
        )

    def test_missing(self):
        with patch.dict(os.environ, {}, clear=True), patch.object(p, "get") as get:
            self.assertEqual(p.check(), 2)
            get.assert_not_called()

    def test_invalid(self):
        for item in (b'{"data":[]}', b'{"data":[],"error":{}}', b"{}", b"not-json"):
            self.run_check(1, lambda *args, data=item: data)

    def test_untrusted(self):
        for src in (
            "http://example.fbcdn.net/no",
            "https://example.fbcdn.net.bad/no",
            "https://example.com/no",
            "https://example.com@example.fbcdn.net/no",
        ):
            self.entry["thumb_1024_url"] = src
            self.run_check(1)
        self.assertTrue(all(t[0] == p.ORIGIN for t in self.iface))

    def test_expired(self):
        self.data = b"<html>private</html>"
        self.run_check(1)

    def test_no_leak(self):
        def failed(*args):
            raise OSError("private fixture-only")

        self.run_check(1, failed)

    def test_position(self):
        self.entry["geometry"]["coordinates"] = [0, 0]
        self.run_check(1)

    def test_time(self):
        self.entry["captured_at"] = 0
        self.run_check(1)

    def test_no_feature(self):
        self.entry["object_value"] = None
        self.run_check(1)


if __name__ == "__main__":
    unittest.main()
