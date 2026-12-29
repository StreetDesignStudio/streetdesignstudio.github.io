"""P1-CA-01 / P1-WA-01 data checks: San Diego scope, Long Beach cross-links, Tacoma/Pierce, Seattle 525."""
import json
from pathlib import Path
import unittest

import build_state_pages as bsp
import long_beach_links
import san_diego_scope

ROOT = Path(__file__).resolve().parents[1]
JS = ROOT / 'public/js'


def read(name):
    payload = json.loads((JS / name).read_text(encoding='utf-8'))
    return payload if isinstance(payload, list) else [payload]


class WestScopeTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.model = bsp.load_index()
        cls.agencies = {(s['code'], a['name']): a for s in cls.model['states'] for a in s['agencies']}
        cls.rows = [r for a in cls.agencies.values() for c in a['categories'] for r in c['records']]

    def records(self, state, agency):
        return [r for c in self.agencies[(state, agency)]['categories'] for r in c['records']]

    # --- San Diego
    def test_san_diego_out_of_scope_links_are_specialist_not_deleted(self):
        pages = san_diego_scope.active_pages()
        rows = [r for r in self.records('CA', 'City of San Diego') if san_diego_scope.PAGE.search(r.get('url') or '')]
        self.assertEqual(len(rows), 347)
        specialist = [r for r in rows if r['category'] == san_diego_scope.SPECIALIST]
        active = [r for r in rows if r['category'] != san_diego_scope.SPECIALIST]
        self.assertEqual(len(specialist), 255)
        for r in specialist:
            self.assertNotIn(int(san_diego_scope.PAGE.search(r['url'])[1]), pages)
            self.assertTrue(r['url'].startswith('https://www.sandiego.gov/'))  # original link kept
        for r in active:
            self.assertIn(int(san_diego_scope.PAGE.search(r['url'])[1]), pages)

    def test_san_diego_named_sheets(self):
        by_code = {}
        for r in self.records('CA', 'City of San Diego'):
            by_code.setdefault(r['code'], []).append(r)
        for code in ('SDW-173', 'SDW-174'):
            self.assertEqual([r['category'] for r in by_code[code]], ['Standard plan'])
        self.assertTrue(by_code['SDW-173'][0]['url'].endswith('#page=460'))
        self.assertTrue(by_code['SDW-174'][0]['url'].endswith('#page=461'))
        self.assertEqual(by_code['G-15'][0]['category'], 'Standard plan')
        self.assertTrue(by_code['G-15'][0]['url'].endswith('#page=223'))
        # Manhole hardware pages stay outside street-design scope but remain reachable.
        self.assertEqual(by_code['SDM-113'][0]['category'], san_diego_scope.SPECIALIST)
        self.assertTrue(by_code['SDM-113'][0]['url'].endswith('#page=280'))
        self.assertEqual(by_code['M-01'][0]['category'], san_diego_scope.SPECIALIST)
        self.assertTrue(by_code['M-01'][0]['url'].endswith('#page=305'))
        self.assertEqual(san_diego_scope.apply(json.loads((JS / 'west-index.json').read_text())), {'changed': 0, 'in_scope_links': 92})

    # --- Long Beach
    def test_long_beach_cross_links_not_duplicated(self):
        codes = {r['code'] for r in self.records('CA', 'Long Beach')}
        for dup in ('302', '308', '303', '305', '311'):
            self.assertNotIn(dup, codes)  # the 22 sheets are not repeated in the catalog
        state = next(s for s in self.model['states'] if s['code'] == 'CA')
        html = bsp.render_agency_body(state, self.agencies[('CA', 'Long Beach')])
        for href in ('/long-beach/standard-plans/#lb-302', '/long-beach/standard-plans/#lb-308'):
            self.assertIn(f'href="{href}"', html)
        page = (ROOT / 'src/content/docs/long-beach/standard-plans.md').read_text(encoding='utf-8')
        self.assertIn('id="lb-302"', page)
        self.assertIn('id="lb-308"', page)
        self.assertEqual(page.count('class="mfig"'), 22)
        r312 = next(r for r in self.records('CA', 'Long Beach') if r['code'] == '312')
        self.assertIn('Parking-lot', r312['contextNote'])
        self.assertEqual(long_beach_links.apply(json.loads((JS / 'west-index.json').read_text())), 0)

    # --- Tacoma / Pierce
    def test_tacoma_and_pierce_do_not_mix(self):
        tacoma = self.records('WA', 'City of Tacoma')
        pierce = self.records('WA', 'Pierce County')
        su34 = [r for r in self.rows if r['code'] == 'SU-34']
        self.assertEqual([(r['agency'], r['edition']) for r in su34], [('City of Tacoma', '2024-04-11')])
        self.assertTrue(su34[0]['url'].startswith('https://cms.tacoma.gov/'))
        self.assertTrue(all(r['code'].startswith('SU-') or r['category'] != 'Sign drawing' for r in tacoma))
        g = [r for r in pierce if r['code'].startswith('PC.G')]
        self.assertEqual(len(g), 9)
        for r in g:
            self.assertEqual(r['agency'], 'Pierce County')
            self.assertIn('piercecountywa.gov', r['url'])
        for r in tacoma:
            self.assertFalse(any('pierce' in k.lower() for k in r.get('keywords', [])))
        for r in pierce:
            self.assertFalse(any('tacoma' in k.lower() for k in r.get('keywords', [])))

    # --- Seattle 525
    def test_seattle_525_current_and_historical_stay_separate(self):
        seattle = self.records('WA', 'City of Seattle')
        current = [r for r in seattle if r['code'] == '525']
        self.assertEqual(len(current), 1)
        self.assertEqual(current[0]['edition'], '2026')
        self.assertTrue(current[0]['url'].endswith('2026-Standard-Plans.pdf#page=259'))
        self.assertFalse(current[0].get('cad'))
        archive = next(r for r in seattle if r['code'] == '500 Series' and r['edition'].startswith('2023 '))
        member = next(m for m in archive['members'] if m['code'] == '525')
        self.assertEqual(member['page'], 251)
        self.assertIn('Working DXF withheld', member['exportHold'])
        self.assertNotEqual(current[0]['url'], archive['url'])
        self.assertIn('2023-Standard-Plans.pdf', archive['url'])
        # The 2023 original DWG stays an original download; no working DXF is offered anywhere in the archive row.
        self.assertEqual(archive['cad']['format'], 'ZIP')


if __name__ == '__main__':
    unittest.main()
