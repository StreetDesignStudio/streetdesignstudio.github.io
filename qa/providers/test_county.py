import io
import unittest
from email.message import Message
from unittest.mock import patch

import county as c
from PIL import Image


class Reply(io.BytesIO):
    status = 200

    def __init__(self, format):
        temp = io.BytesIO()
        Image.new("RGB", (320, 320)).save(temp, format=format)
        super().__init__(temp.getvalue())
        self.headers = Message()
        self.headers["Content-Type"] = "image/" + format.lower()


class Check(unittest.TestCase):
    def test_pair(self):
        with patch.object(
            c.opener, "open", side_effect=[Reply("JPEG"), Reply("PNG")]
        ) as f:
            c.county()
            self.assertEqual(f.call_count, 2)
            self.assertEqual(
                [call.args[0].split("?")[0] for call in f.call_args_list],
                [c.im.LARIAC6_RGB_URL, c.im.LARIAC7_LC_URL],
            )

    def test_no_fallback(self):
        for error in [PermissionError(), Reply("PNG")]:
            with (
                patch.object(c.opener, "open", side_effect=[error]) as f,
                self.assertRaises(RuntimeError),
            ):
                c.county()
            self.assertEqual(f.call_count, 1)

    def test_wrong_source(self):
        with patch.object(c.opener, "open") as f, self.assertRaises(ValueError):
            c.ReadOnly().get(c.im.ESRI_WORLD_IMAGERY_TILE, {}, 20)
        f.assert_not_called()


if __name__ == "__main__":
    unittest.main()
