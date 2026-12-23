"""Every record of a CAD drawing's checksum matches the drawing in the repo."""
import gzip
import hashlib
import json
from pathlib import Path
import unittest

PUBLIC = Path(__file__).resolve().parents[1] / 'public'


def digest(data):
    return hashlib.sha256(data).hexdigest()


class Fingerprints(unittest.TestCase):
    def test_records_match_drawings(self):
        index = json.loads((PUBLIC / 'data/cad-block-entities/index.json').read_bytes())
        drawings = {code: digest((PUBLIC / 'downloads' / row['file']).read_bytes()) for code, row in index.items()}
        self.assertEqual(drawings, {code: row['originalSha'] for code, row in index.items()})
        plots = (PUBLIC / 'blocklab/design-vectors.json.gz').read_bytes()
        records = json.loads(gzip.decompress(plots))['records']
        self.assertEqual(drawings, {code: row['sha256'] for code, row in records.items()})
        self.assertIn(digest(plots), (PUBLIC / 'blocklab/catalog-runtime.js').read_text())


if __name__ == '__main__':
    unittest.main()
