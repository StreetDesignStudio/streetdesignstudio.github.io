"""Regression coverage for master inventory and individual archive integrity."""
from copy import deepcopy
import json
from pathlib import Path
import sys
import unittest
from zipfile import ZipFile

sys.path.insert(0, str(Path(__file__).resolve().parent))
import sign_collection as collection


class SignCollectionTests(unittest.TestCase):
    def setUp(self):
        self.row = {'id': 'issued-c44ca', 'blockName': 'C44(CA)', 'file': 'individual/temporary-traffic-control/C44(CA).dwg',
                    'width': 36, 'height': 36, 'sizeStatus': 'published reference size',
                    'bytes': 42, 'sha256': 'e' * 64}

    def test_inventory_is_order_independent_but_includes_dimensions_and_hashes(self):
        second = dict(self.row, id='second', blockName='C12(CA)', file='individual/temporary-traffic-control/C12(CA).dwg')
        rows = [self.row, second]
        original = collection.inventory(rows)
        self.assertEqual(original, collection.inventory(list(reversed(rows))))
        for field, value in [('height', 48), ('sha256', '0' * 64), ('sizeStatus', 'Reference size unknown')]:
            changed = deepcopy(rows)
            changed[0][field] = value
            self.assertNotEqual(original, collection.inventory(changed))

    def test_no_ambiguous_names_or_paths(self):
        collection.validate([self.row])
        with self.assertRaisesRegex(ValueError, 'Duplicate'):
            collection.validate([self.row, dict(self.row, id='another')])
        for path in ('../individual/C44(CA).dwg', 'individual/../C44(CA).dwg',
                     'individual/family/C44.dwg', 'individual/other\\dir/C44(CA).dwg'):
            with self.assertRaisesRegex(ValueError, 'Invalid'):
                collection.validate([dict(self.row, file=path)])

    def test_actual_catalog_downloads_when_built(self):
        root = Path('dist')
        if not (root / 'downloads/sign-blocks/blocks.zip').exists():
            self.skipTest('Run after the incremental site build to verify the packaged downloads')
        rows = collection.read_json(root / 'data/sign-block-options.json')
        pin = collection.read_json(collection.PIN)
        self.assertEqual(pin['inventory'], collection.inventory(rows))
        self.assertEqual(pin['blocks'], len(rows))
        self.assertIn('C44(CA)', {row['blockName'] for row in rows})
        self.assertEqual(9, sum(row['blockName'].startswith('R2-1(') for row in rows))
        self.assertEqual('AC1015', collection.verify_dwg(
            (root / 'downloads/sign-blocks/master.dwg').read_bytes(), pin)[:6].decode())
        with ZipFile(root / 'downloads/sign-blocks/blocks.zip') as bundle:
            self.assertEqual(set(bundle.namelist()), {'manifest.json', *(r['file'] for r in rows)})
            self.assertEqual(len(bundle.namelist()), len(rows) + 1)
            bundled = json.loads(bundle.read('manifest.json'))['records']
            self.assertEqual({r['id'] for r in rows}, {r['id'] for r in bundled})
            for row in rows:
                collection.verify_dwg(bundle.read(row['file']), row)


if __name__ == '__main__':
    unittest.main()
