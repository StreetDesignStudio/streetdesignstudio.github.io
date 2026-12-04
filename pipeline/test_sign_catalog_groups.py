"""Global browse identity regressions: families group; drawing identities survive."""
import sys
from pathlib import Path
import unittest

from lxml import html

sys.path.insert(0, str(Path(__file__).resolve().parent))
from sign_catalog_groups import coalesce_sign_cards, coalesce_cad_rows
from sign_cart_ui import chart_tiles


def card(code, url, record=None, face=True):
    image = f'<span class="simg"><img src="/{code}.webp"></span>' if face else '<span>Face not supplied</span>'
    a = f'<a class="scard" href="{url}" data-code="{code}" data-name="{code}">{image}<span class="scode">{code}</span></a>'
    if not record:
        return a
    return f'<div class="sign-tile">{a}<label><input type="checkbox" data-cart-select="{record}"><span>{code}</span></label></div>'


class GlobalGroups(unittest.TestCase):
    def test_all_families_group_and_blank_sources_stay_linked(self):
        before = ('<div>' + card('R1-5', '/signs/r1-5/', 'left') +
                  card('R1-5R', '/signs/r1-5/#right', 'right') +
                  card('W20-1', '/signs/w20-1/', 'near') +
                  card('W20-1-500', '/signs/w20-1/#500', 'far') +
                  card('R12-1', '/signs/r12-1/', 'gross') +
                  card('R12-2', '/signs/r12-2/', 'axle') +
                  card('CALLOUT', '/signs/plan-callout/', face=False) + '</div>')
        after = coalesce_sign_cards(before)
        parsed = html.fromstring(after)
        cards = parsed.xpath('//a[contains(concat(" ",@class," ")," scard ")]')
        self.assertEqual({a.get('href') for a in cards},
                         {'/signs/r1-5/', '/signs/w20-1/', '/signs/r12-1/', '/signs/r12-2/'})
        self.assertEqual(len(cards), 4)
        self.assertEqual(set(parsed.xpath('//input/@data-cart-select')),
                         {'left', 'right', 'near', 'far', 'gross', 'axle'})
        self.assertIn('/signs/plan-callout/', parsed.xpath('//details[@id="sign-source-records"]//a/@href'))
        self.assertEqual(coalesce_sign_cards(after), after)

    def test_native_values_remain_selectable_after_source_cart_grouping(self):
        records = []
        for speed in (15, 50):
            records.append(dict(id=f'speed-{speed}', code=f'R2-1({speed})', blockName=f'R2-1({speed})',
                signUrl=f'/signs/r2-1/#speed-{speed}', width=24, height=30,
                sizeStatus='published reference size', sourceDrawing='official-standard',
                aliases=[f'R2-1({speed})'], preview=f'/speed-{speed}.webp'))
        source = card('R2-1', '/signs/r2-1/')
        grouped = coalesce_sign_cards(chart_tiles(source, {r['signUrl']: [r] for r in records}))
        parsed = html.fromstring(grouped)
        self.assertEqual(set(parsed.xpath('//input/@data-cart-select')), {'speed-15', 'speed-50'})
        text = parsed.text_content()
        self.assertIn('R2-1(15)', text)
        self.assertIn('R2-1(50)', text)
        self.assertEqual(len(parsed.xpath('//a[@class="scard"]')), 1)

    def test_cad_retains_each_native_record_and_restriction(self):
        def row(code, route, rid):
            return (f'<li id="block-{rid}" data-code="{code}" data-query="{code}" data-keys="{code}">'
                    f'<a href="{route}">{code}</a><a href="/downloads/{rid}.dwg">DWG</a>'
                    f'<input data-cart-select="{rid}"></li>')
        before = '<ul class="cad-records">' + ''.join([
            row('W20-1', '/signs/w20-1/', 'a'), row('W20-1-500', '/signs/w20-1/#500', 'b'),
            row('R12-1', '/signs/r12-1/', 'c'), row('R12-2', '/signs/r12-2/', 'd')]) + '</ul>'
        after = coalesce_cad_rows(before)
        parsed = html.fromstring(after)
        self.assertEqual(len(parsed.xpath('//ul[@class="cad-records"]/li')), 3)
        self.assertEqual(set(parsed.xpath('//li/@id')), {'block-a', 'block-b', 'block-c', 'block-d'})
        self.assertEqual(sorted(parsed.xpath('//a/@href')), sorted(html.fromstring(before).xpath('//a/@href')))
        self.assertEqual(coalesce_cad_rows(after), after)


if __name__ == '__main__':
    unittest.main()
