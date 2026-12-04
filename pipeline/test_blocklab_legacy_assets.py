import json
import tempfile
import unittest
from pathlib import Path

try:
    from .blocklab_legacy_assets import PROJECT_FAMILIES, RETIRED_FAMILIES, prepare_legacy_assets
except ImportError:
    from blocklab_legacy_assets import PROJECT_FAMILIES, RETIRED_FAMILIES, prepare_legacy_assets


class ProjectReferences(unittest.TestCase):
    def setUp(self):
        fixture = tempfile.TemporaryDirectory()
        self.addCleanup(fixture.cleanup)
        self.public = Path(fixture.name) / 'public'
        self.drawings = self.public / 'blocklab/dwg'
        self.previews = self.drawings / 'previews'
        self.references = self.public / 'blocklab/project-sources'
        self.previews.mkdir(parents=True)
        (self.public / 'data').mkdir()
        (self.public / 'data/signs-index.json').write_text(json.dumps({'R10-10': {'code': 'R10-10'}}))
        self.rows = [
            {'kind': 'sign', 'id': 'speed-35', 'code': 'R2-1(35)', 'blockName': 'R2-1(35)', 'aliases': []},
            {'kind': 'sign', 'id': 'center-sign', 'code': 'W21-8B', 'blockName': 'W21-8B', 'aliases': ['Center']},
            {'kind': 'marking', 'id': 'PM-YIELD', 'code': 'PM-YIELD', 'blockName': 'PM-YIELD', 'aliases': ['YIELDLL']},
            {'kind': 'signal', 'id': 'SG-LOOP-6FT', 'code': 'SG-LOOP-6FT', 'blockName': 'SG-LOOP-6FT', 'aliases': ["6' LOOP"]},
        ]
        for family in RETIRED_FAMILIES:
            (self.drawings / (family + '.dwg')).write_bytes(b'original pack')
            (self.previews / (family + '.json')).write_text('{}')
        self.project_items = {
            '6-LOOP': {'label': "6' LOOP (Signals.dwg)"},
            'YIELDLL': {'label': 'YIELDLL (Signals.dwg)'},
            'R2-1-35': {'label': 'R2-1(35) (Signs.dwg)'},
            'R2-1-45': {'label': 'R2-1(45) (Signs.dwg)'},
            'R10-10': {'label': 'R10-10 (Signs.dwg)'},
            'CENTER': {'label': 'Center (Utilities.dwg)'},
            'BUS-LOOP': {'label': 'Bus Loop (Signals.dwg)', 'entities': [{'type': 'ARC'}]},
        }
        for family in PROJECT_FAMILIES:
            source = self.previews / (family + '.json')
            source.write_text(json.dumps({'blockName': family, 'items': self.project_items}))

    def test_mixed_packs_retired_and_source_only_items_preserved(self):
        preserved = ['DYNBLK-ARROW-LT.dwg', 'DYNBLK-XWALK-CONT.dwg', 'DYNBLK-LADOT-ALL.dwg', 'DYNBLK-SIGN-PROTOTYPE.dwg']
        for name in preserved:
            (self.drawings / name).write_bytes(b'other authored drawing')
        prepare_legacy_assets(self.public, self.rows)
        self.assertEqual(sorted(p.name for p in self.drawings.glob('*.dwg')), sorted(preserved))
        self.assertEqual(list(self.previews.iterdir()), [])
        index = json.loads((self.references / 'index.json').read_bytes())
        self.assertEqual([x['id'] for x in index['families']], list(PROJECT_FAMILIES))
        for family in index['families']:
            published = json.loads((self.references / (family['id'] + '.json')).read_bytes())
            expected = {'R2-1-45', 'BUS-LOOP'}
            if family['id'] != 'DYNBLK-DRV-SIGNS':
                expected.add('CENTER')
            self.assertEqual(set(family['codes']), expected)
            self.assertEqual(published['items'], {name: self.project_items[name] for name in expected})
            self.assertEqual(family['title'], PROJECT_FAMILIES[family['id']])
            self.assertEqual(family['labels'], {name: self.project_items[name]['label'] for name in expected})

    def test_rebuild_restores_newly_source_only_state_from_original(self):
        prepare_legacy_assets(self.public, self.rows)
        index = self.references / 'index.json'
        before = index.read_bytes()
        prepare_legacy_assets(self.public, self.rows)
        self.assertEqual(index.read_bytes(), before)
        self.rows[-1]['aliases'] = []
        prepare_legacy_assets(self.public, self.rows)
        for family in json.loads(index.read_bytes())['families']:
            self.assertIn('6-LOOP', family['codes'])

    def test_invalid_last_source_leaves_packs_and_references_untouched(self):
        last = next(reversed(PROJECT_FAMILIES))
        (self.previews / (last + '.json')).write_text('{"blockName":"wrong","items":{}}')
        with self.assertRaisesRegex(ValueError, 'Invalid original'):
            prepare_legacy_assets(self.public, self.rows)
        self.assertEqual(len(list(self.drawings.glob('*.dwg'))), len(RETIRED_FAMILIES))
        self.assertFalse(self.references.exists())


if __name__ == '__main__':
    unittest.main()
