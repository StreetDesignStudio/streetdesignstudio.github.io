import json
from pathlib import Path
import unittest

import pbot_reports as pr
from build_state_pages import load_index, record_files

ROOT = Path(__file__).resolve().parents[1]


class PbotReportTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.rows = json.loads((ROOT / 'public/js/west-index.json').read_text(encoding='utf-8'))
        cls.pbot = {r['code']: r for r in cls.rows if r['agency'] == 'PBOT'}

    def test_counts_preserved(self):
        self.assertEqual(len(self.pbot), 244)  # 243 sheets plus the PBOT drawings index row
        self.assertEqual(sum(1 for r in self.pbot.values() if r['code'].startswith('P-')), 243)
        for rec in self.pbot.values():
            self.assertTrue(rec['url'].startswith('https://www.portland.gov/transportation/'))

    def test_28_distinct_reports_on_existing_parents(self):
        links = pr.expected_links()
        self.assertEqual(len(links), 28)
        self.assertEqual(len({v['url'] for v in links.values()}), 28)
        for code, link in links.items():
            rec = self.pbot[code]
            self.assertEqual([l['url'] for l in rec['sourceLinks']], [link['url']])
            self.assertNotEqual(link['url'], rec['url'])
            self.assertIn('standard-drawing-report-p-', link['url'])
        self.assertEqual(sum(1 for r in self.pbot.values() if r.get('sourceLinks')), 28)

    def test_p548(self):
        rec = self.pbot['P-548']
        self.assertEqual((rec['title'], rec['edition']), ('Corner Curb Ramp', '2023-06-29'))
        self.assertEqual(rec['url'], 'https://www.portland.gov/transportation/engineering/documents/p-548/download')
        self.assertEqual(rec['sourceLinks'][0]['url'],
                         'https://www.portland.gov/transportation/engineering/documents/standard-drawing-report-p-548/download')

    def test_p548_report_evidence_note(self):
        note = self.pbot['P-548']['contextNote']
        self.assertIn('4 pages', note)
        self.assertIn('March 17, 2022', note)
        self.assertIn('06/29/2023', note)
        self.assertNotIn('contextNote', self.pbot['P-547'])

    def test_generator_idempotent_and_state_page_renders_links(self):
        self.assertEqual(pr.apply(self.rows), 0)
        model = load_index()
        agency = next(a for s in model['states'] if s['code'] == 'OR' for a in s['agencies'] if a['name'] == 'PBOT')
        reported = [r for c in agency['categories'] for r in c['records'] if r.get('sourceLinks')]
        self.assertEqual(len(reported), 28)
        for rec in reported:
            self.assertEqual([f['kind'] for f in record_files(rec)], ['pdf'])


if __name__ == '__main__':
    unittest.main()
