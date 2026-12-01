"""Keep native R5-2 choices available after the chart merges its plan cards."""
from copy import deepcopy
from html import escape
import unittest

from lxml import html

from current_catalog import BASE
from sign_catalog_groups import coalesce_truck_cards
from sign_cart_ui import chart_tiles


TRUCK_URL = BASE + '/signs/r5-2/'
# These six native faces triggered the completeness gate after consolidation.
PLAN_FACES = (
    ('3346-signs-1-13-10981a6', 'R5-2(MOD "OVER 3 TONS")', 'R5-2(3-TONS)',
     'plan-r5-2-mod--over-3-tons', ['R5-2(MOD "OVER 3 TONS")', 'R5-2(3-TONS) (MOD)']),
    ('3346-signs-1-13-1098db6', 'R5-2(MOD)(3)', 'R5-2(MOD)(3)',
     'plan-r5-2-mod-3', ['R5-2(MOD)(3)']),
    ('pico-r5-2-6000-587a7d', 'R5-2(6000)', 'R5-2(6000)',
     'plan-r5-2-6000', ['R5-2(6000)']),
    ('plan-face-sign-182', 'R5-2(MOD)', 'R5-2(MOD)',
     'plan-r5-2-mod', ['R5-2-mod', 'R5-2 (MOD)']),
    ('plan-face-sign-229', 'R5-2(MOD)-variable', 'R5-2(WEIGHT)',
     'plan-r5-2-mod-variable', ['R5-2-mod-variable', 'R5-2 (MOD)-variable']),
    ('plan-face-sign-50', 'R5-2-6K', 'R5-2-6K',
     'plan-r5-2-6k', ['R5-2-6K']),
)


def record(key, code, url, *, block_name=None, aliases=None, official=False):
    return dict(id=key, code=code, blockName=block_name or code, signUrl=url,
                aliases=aliases or [code], width=30 if official else 1,
                height=30 if official else 1.2,
                sizeStatus='Published size' if official else 'Reference size unknown',
                sourceDrawing='official-standard' if official else 'plan-face',
                preview='/figs/cad-blocks/' + key + '.webp')


def card(row):
    attrs = {'class': 'scard', 'href': row['signUrl'], 'data-code': row['code'],
             'data-aliases': '|'.join(row['aliases']), 'data-name': row['code'].lower()}
    return ('<a ' + ' '.join(f'{key}="{escape(value, quote=True)}"' for key, value in attrs.items())
            + '><span class="scode">' + escape(row['code']) + '</span></a>')


class TruckChartChoicesTests(unittest.TestCase):
    def setUp(self):
        self.main = record('official-r5-2', 'R5-2', TRUCK_URL, official=True)
        self.faces = [record(key, code, TRUCK_URL + '#' + fragment,
                             block_name=name, aliases=aliases)
                      for key, code, name, fragment, aliases in PLAN_FACES]
        self.neighbor = record('official-r5-2b', 'R5-2b', BASE + '/signs/r5-2b/', official=True)
        self.rows = [self.main, *self.faces, self.neighbor]
        self.by_url = {row['signUrl']: [row] for row in self.rows}
        self.chart = ('<h2 class="sgroup">Regulatory <span class="count">8</span></h2>'
                      + ''.join(card(row) for row in self.rows))

    def render(self):
        return html.fragment_fromstring(
            chart_tiles(coalesce_truck_cards(self.chart), self.by_url), create_parent='div')

    def truck_tile(self, page):
        anchors = page.xpath('.//a[@data-code="R5-2"]')
        self.assertEqual(len(anchors), 1)
        self.assertEqual(anchors[0].get('href'), TRUCK_URL)
        return anchors[0].getparent()

    def test_all_six_faces_remain_selectable_on_one_canonical_card(self):
        original = deepcopy(self.by_url)
        page = self.render()
        tile = self.truck_tile(page)
        selected = tile.xpath('.//input/@data-cart-select')
        self.assertEqual(selected[0], self.main['id'])
        self.assertCountEqual(selected, [row['id'] for row in [self.main, *self.faces]])
        self.assertEqual(tile.xpath('.//details[@class="sign-variants"]/summary/text()'), ['6 more variants'])
        self.assertEqual(len(page.xpath('.//a')), 2)
        self.assertEqual(page.xpath('.//h2/span[@class="count"]/text()'), ['2'])
        # Search aliases and exact fragment destinations must survive grouping.
        aliases = set(tile.xpath('./a/@data-aliases')[0].split('|'))
        self.assertTrue({alias for row in self.rows[:-1] for alias in row['aliases']} <= aliases)
        self.assertEqual(self.by_url, original)
        neighbor = page.xpath('.//a[@data-code="R5-2b"]')[0].getparent()
        self.assertEqual(neighbor.xpath('.//input/@data-cart-select'), [self.neighbor['id']])

    def test_duplicate_native_alias_bucket_produces_one_choice(self):
        self.by_url[TRUCK_URL + '#alternate-source-alias'] = [self.faces[0]]
        original = deepcopy(self.by_url)
        selected = self.truck_tile(self.render()).xpath('.//input/@data-cart-select')
        self.assertEqual(len(selected), 7)
        self.assertEqual(len(set(selected)), 7)
        self.assertEqual(self.by_url, original)

    def test_unrepresented_other_sign_still_fails_completeness(self):
        missing = record('missing-r12-1', 'R12-1', BASE + '/signs/r12-1/')
        self.by_url[missing['signUrl']] = [missing]
        with self.assertRaises(ValueError) as raised:
            self.render()
        self.assertEqual(str(raised.exception), 'Native drawings absent from sign chart: missing-r12-1')

    def test_absent_canonical_truck_card_still_fails_completeness(self):
        self.chart = card(self.neighbor)
        with self.assertRaises(ValueError) as raised:
            self.render()
        expected = ', '.join(sorted(row['id'] for row in [self.main, *self.faces]))
        self.assertEqual(str(raised.exception), 'Native drawings absent from sign chart: ' + expected)


if __name__ == '__main__':
    unittest.main()
