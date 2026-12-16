"""Check the master sign catalog step: its placement rules, its pin, and that the tracked patches rebuild it."""
import json
import lzma
import subprocess
import tempfile
import unittest
from pathlib import Path
from zipfile import ZipFile

import cad_block_package
import master_catalog
import native_sign_identity as correction


class MasterCatalogTests(unittest.TestCase):
    def test_placement(self):
        place = master_catalog.placement
        scale, size = place(dict(width=1.0, height=1.4, sizeStatus='Reference size unknown'))
        self.assertAlmostEqual(scale, master_catalog.CELL_H * .67 / 1.4)      # enlarged on the sheet only
        self.assertIsNone(size)
        self.assertEqual(place(dict(width=30, height=30, sizeStatus='published reference size')), (1.0, '30 x 30 in'))
        self.assertEqual(place(dict(width=84, height=72, sizeStatus='source dimensions')), (1.0, '84 x 72 in'))
        scale, size = place(dict(width=282, height=30, sizeStatus='published reference size'))
        self.assertAlmostEqual(scale, 84 / 282)                               # larger than the cell: reduced, and said so
        self.assertEqual(size, '282 x 30 in, shown at 30%')
        self.assertEqual(place(dict(width=30, height=12.5, sizeStatus='Normalized block: size not published')), (1.0, None))

    def test_pin_names_the_tracked_patch_and_the_corrected_master(self):
        step = master_catalog.pin()
        patch = (master_catalog.SOURCE / step['file']).read_bytes()
        self.assertEqual((len(patch), master_catalog.sha(patch)), (step['patchBytes'], step['patchSha256']))
        after = correction.load()[1]['master']['after']
        self.assertEqual(step['from'], after['sha256'])
        self.assertEqual(master_catalog.published(after), {'bytes': step['bytes'], 'sha256': step['to']})
        self.assertEqual(step['blocks'], step['native'] + step['faces'])
        with self.assertRaisesRegex(ValueError, 'not made from this master'):
            master_catalog.apply(b'AC1015 another drawing')

    def test_tracked_patches_rebuild_the_published_master(self):
        source = cad_block_package.SOURCE
        release = json.loads((source / 'release.json').read_text())
        data = lzma.decompress((source / release['master']['file']).read_bytes(), format=lzma.FORMAT_XZ)
        _, meta, payloads = correction.load()
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            (tmp / 'base').write_bytes(data)
            data = subprocess.run(['zstd', '-dc', '--patch-from=' + str(tmp / 'base'), str(source / 'speed-master.patch.zst')],
                                  capture_output=True, check=True).stdout
            data = cad_block_package.fix_master(data, tmp)
            (tmp / 'base').write_bytes(data)
            data = subprocess.run(['zstd', '-q', '-d', '-c', '--long=27', '--patch-from=' + str(tmp / 'base'), '-'],
                                  input=payloads[meta['master']['patch']], capture_output=True, check=True).stdout
        correction.checked(data, meta['master']['after'], 'corrected master')
        made = master_catalog.apply(data)
        step = master_catalog.pin()
        self.assertEqual((len(made), master_catalog.sha(made), made[:6]), (step['bytes'], step['to'], b'AC1015'))

    def test_federal_and_california_masters_are_pinned_from_the_full_master(self):
        full = master_catalog.pin()
        for key, spec in master_catalog.SUBSETS.items():
            step = master_catalog.subset_pin(key)
            self.assertIsNotNone(step, spec['pin'])
            patch = (master_catalog.SOURCE / step['file']).read_bytes()
            self.assertEqual((len(patch), master_catalog.sha(patch)), (step['patchBytes'], step['patchSha256']))
            self.assertEqual(step['from'], full['to'])
            self.assertLess(step['blocks'], full['blocks'])

    def test_subset_rule_follows_the_publisher_size_tables(self):
        index = {'tableRows': [{'publisher': 'FHWA'}, {'publisher': 'Caltrans'}],
                 'records': {'a': {'code': 'R1-1', 'sizeRows': [0, 1]}, 'b': {'code': 'R99-9', 'sizeRows': [0]},
                             'c': {'code': 'W99-1(CA)', 'sizeRows': [1]},
                             'd': {'code': 'R98-1', 'sizeRows': [0, 1], 'status': 'retired-in-california'}}}
        rows = [{'code': c} for c in ('R1-1', 'R99-9', 'W99-1(CA)', 'R98-1', 'LOCAL SIGN')]
        with tempfile.TemporaryDirectory() as tmp:
            ref = Path(tmp) / 'ref.zip'
            with ZipFile(ref, 'w') as archive:
                archive.writestr('sign-standards.json', json.dumps(index))
            codes = lambda key: [r['code'] for r in master_catalog.subset(rows, key, ref)]
            self.assertEqual(codes('mutcd'), ['R1-1', 'R99-9', 'R98-1'])
            self.assertEqual(codes('ca-mutcd'), ['R1-1', 'W99-1(CA)'])


if __name__ == '__main__':
    unittest.main()
