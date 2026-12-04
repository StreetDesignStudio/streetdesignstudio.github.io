"""Focused regression: weight signs must show their actual legend in every output."""
from hashlib import sha256
import json
from pathlib import Path
import tempfile
import unittest

from PIL import Image

import sign_cells
import weight_sign_faces as faces


class WeightFaces(unittest.TestCase):
    def test_reference_and_native_use_verified_art(self):
        for key, record in faces.records().items():
            with self.subTest(sign=key):
                for kind in ('face', 'preview', 'cell', 'geometry'):
                    faces.payload(record, kind)
                faces.check_asset(faces.ROOT / record['face']['file'])
                # Both lines of the published heading must contain real dark ink.
                image = Image.open(faces.ROOT / record['face']['file']).convert('RGB')
                box = image.crop((int(image.width * .14), int(image.height * .08),
                                  int(image.width * .86), int(image.height * .37)))
                dark = box.convert('L').point(lambda value: 255 if value < 128 else 0).histogram()[255]
                self.assertGreater(dark, box.width * box.height * .15)
                row = dict(id=key, code=record['code'], blockName=record['code'])
                data = sign_cells.apply(row, b'superseded')
                self.assertEqual(sha256(data).hexdigest(), record['cell']['sha256'])
                self.assertEqual((row['width'], row['height']),
                                 (record['width'], record['height']))

    def test_wrong_or_blank_weight_art_is_rejected(self):
        with tempfile.TemporaryDirectory() as folder:
            for record in faces.records().values():
                path = Path(folder) / Path(record['face']['file']).name
                Image.new('RGB', (320, 320), 'yellow').save(path, 'WEBP')
                with self.assertRaisesRegex(ValueError, 'verified legend'):
                    faces.check_asset(path)

    def test_w20_is_not_type_r_marker(self):
        source = faces.ROOT / 'data/reference/cad-standards/sources/caltrans-specifications.json'
        self.assertFalse(any(code == 'W20(CA)' and 'type-r-marker' in url
                             for code, url in json.loads(source.read_text())))


if __name__ == '__main__':
    unittest.main()
