"""Check exact current/historical associations and the published static corrections."""
from copy import deepcopy
import gzip
import io
import json
from pathlib import Path
import unittest
from zipfile import ZipFile

import master_catalog
import native_sign_identity as correction
import sign_names


class NativeSignIdentityTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.spec, cls.meta, cls.payload = correction.load()
        cls.original = json.loads(Path('data/reference/cad-block-downloads/manifest.json').read_text())['records']
        cls.folder = Path('public/downloads/sign-blocks')
        cls.published = json.loads((cls.folder / 'manifest.json').read_text())
        cls.rows = {row['id']: row for row in cls.published['records']}

    def test_catalog_does_not_mutate_archived_records(self):
        before = deepcopy(self.original)
        rows = correction.source_catalog(self.original)
        self.assertEqual(before, self.original)
        self.assertEqual(rows, correction.source_catalog(rows))
        self.assertEqual(len(rows), len(before) + 1)

    def test_missing_or_changed_issued_source_fails_closed(self):
        without = [r for r in self.original if r['id'] != 'official-r3-12']
        with self.assertRaisesRegex(ValueError, 'Missing native identity source'):
            correction.source_catalog(without)
        changed = deepcopy(self.original)
        next(r for r in changed if r['id'] == 'official-r3-12')['referenceSha256'] = '0' * 64
        with self.assertRaisesRegex(ValueError, 'source record changed'):
            correction.source_catalog(changed)

    def test_conflicting_new_identity_fails_closed(self):
        changed = deepcopy(self.original) + [dict(id='official-r3-12e', code='wrong')]
        with self.assertRaisesRegex(ValueError, 'Conflicting native identity addition'):
            correction.source_catalog(changed)

    def test_current_faces_and_historical_variants_remain_distinct(self):
        names = {'official-r3-12': 'R3-12', 'official-r3-12e': 'R3-12E',
                 'fp-signs-757b': 'R3-12-HIST-FP', 'mutcd-sheet-r3-12-106c6': 'R3-12-HIST-MUTCD'}
        for key, name in names.items():
            self.assertEqual(sign_names.keepers()[key], key)
            self.assertEqual(sign_names.all_names()[key], name)
            self.assertEqual(self.rows[key]['blockName'], name)
        for key in ('fp-signs-757b', 'mutcd-sheet-r3-12-106c6'):
            row = self.rows[key]
            self.assertEqual(row['historicalLegend'], 'RESTRICTED LANE / diamond / ENDS')
            self.assertIsNone(row['currentArtworkId'])
            self.assertEqual(row['sizeStatus'], 'Reference size unknown')
        for key, page, asset in [('official-r3-12', 122, 'R3-12.svg'), ('official-r3-12e', 127, 'R3-12e.svg')]:
            row = self.rows[key]
            self.assertTrue(row['sourceUrl'].endswith('#page=' + str(page)))
            self.assertEqual(row['referenceAsset'], '/signs/' + asset)
            self.assertEqual([r['id'] for r in row['observations']], [key])
            self.assertEqual([row['width'], row['height']], [30, 42])
        self.assertEqual(self.rows['official-r3-12e']['aliases'], ['R3-12e'])

    def test_preserved_r3_12e_geometry_is_exact(self):
        old = self.meta['geometryBefore']['official-r3-12']['sha256']
        self.assertEqual(self.meta['geometry']['official-r3-12e']['sha256'], old)
        self.assertNotEqual(self.meta['geometry']['official-r3-12']['sha256'], old)
        self.assertEqual(gzip.decompress(self.payload['geometry/official-r3-12e.dxf.gz']).count(b'0\nHATCH\n'), 19)

    def test_r6_left_metadata_preserves_native_file(self):
        row = self.rows['official-r6-1']
        self.assertEqual(row['sha256'], 'cefb346b29fdd2e0817ee9008b93d2cd80ac99797c0059e75c40c347f0eef8e6')
        self.assertEqual(row['referenceAsset'], '/signs/R6-1__Sheet_2_of_2.svg')
        self.assertEqual(row['direction'], 'left')
        from sign_cart_ui import variant, checkbox
        self.assertEqual(variant(row), 'Left arrow · issued layout')
        self.assertIn('Left arrow', checkbox(row))

    def test_original_mislabeled_cell_is_archived_without_an_active_option(self):
        original = self.meta['archivedOriginals'][0]
        self.assertEqual(original['sha256'], '4105de3b336d8306a036f0fd1b48a713303dab5e9be81fa6b3fc06d5842462da')
        correction.checked((self.folder / original['file']).read_bytes(), original, 'archived original')
        options = json.loads(Path('public/data/sign-block-options.json').read_text())
        self.assertNotIn(original['id'], {row['id'] for row in options})
        with ZipFile(self.folder / self.published['bundle']) as package:
            self.assertNotIn(original['file'], package.namelist())

    def test_reference_archive_changes_only_three_reviewed_associations(self):
        reference = self.meta['standardReference']
        before = self.payload['archive/original-standards-reference.zip']
        after = (self.folder / reference['file']).read_bytes()
        correction.checked(before, reference['before'], 'original reference')
        correction.checked(after, reference['after'], 'current reference')
        with ZipFile(io.BytesIO(before)) as old, ZipFile(io.BytesIO(after)) as new:
            self.assertEqual(set(old.namelist()), set(new.namelist()))
            for name in old.namelist():
                if name != 'sign-standards.json':
                    self.assertEqual(old.read(name), new.read(name))
            prior = json.loads(old.read('sign-standards.json'))['records']
            records = json.loads(new.read('sign-standards.json'))['records']
            self.assertEqual(set(prior), set(records))
            self.assertEqual({key for key in prior if prior[key] != records[key]}, {'R3-12', 'R3-12E', 'R6-1'})
            self.assertTrue(records['R3-12']['referenceFace']['source'].endswith('#page=122'))
            self.assertEqual(records['R3-12E']['referenceFace']['asset'], '/signs/R3-12e.svg')
            self.assertEqual(records['R3-12E']['nominalBounds'], [30, 42])
            self.assertEqual(records['R6-1']['referenceFace']['asset'], '/signs/R6-1__Sheet_2_of_2.svg')

    def test_native_geometry_zip_and_master_checksums(self):
        index = json.loads(Path('public/data/cad-sign-entities/index.json').read_text())
        self.assertEqual(len(self.rows), self.meta['expectedFinalRecords'])
        # the corrected master is the base of the full catalog (master_catalog.py), which is what is published
        correction.checked((self.folder / self.published['master']).read_bytes(), master_catalog.published(self.meta['master']['after']), 'master')
        with ZipFile(self.folder / self.published['bundle']) as package:
            for key in self.meta['files']:
                row = self.rows[key]
                native = correction.checked((self.folder / row['file']).read_bytes(), row, key)
                self.assertEqual(native[:6], b'AC1015')
                self.assertEqual(package.read(row['file']), native)
                self.assertEqual(index[key]['name'], row['blockName'])
                fragment = Path('public/data/cad-sign-entities', key + '.dxf.gz').read_bytes()
                correction.checked(fragment, self.meta['geometry'][key], key + ' geometry')

    def test_all_authored_drawings_have_full_two_reader_proof(self):
        for name in ['master', *self.meta['files']]:
            proof = json.loads(self.payload['proof/' + name + '.json'])
            self.assertEqual(proof['result'], 'PASS')
            checks = proof['attempts'][-1]['checks']
            self.assertEqual(set(checks), {'libredwg', 'libdxfrw'})
            self.assertTrue(all(check['result'] == 'PASS' for check in checks.values()))
            self.assertTrue(all(any('INSUNITS 1 -> 1' in line for line in check['detail']) for check in checks.values()))


if __name__ == '__main__':
    unittest.main()
