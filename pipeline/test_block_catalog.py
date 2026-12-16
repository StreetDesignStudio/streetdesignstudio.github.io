"""Check the block catalog download: sign descriptions for variants, and a workbook Excel can open."""
import csv
import io
import unittest
import zipfile
from xml.etree import ElementTree

import block_catalog

NAMES = {'R2-1': 'Speed Limit', 'W1-1': 'Horizontal Alignment - Turn', 'R3-7': 'Lane Must Turn', 'R1-1': 'Stop'}


class BlockCatalogTests(unittest.TestCase):
    def test_variants_take_the_name_of_the_sign_they_vary(self):
        look = NAMES.get
        self.assertEqual(block_catalog.describe('R1-1', look), 'Stop')
        self.assertEqual(block_catalog.describe('R2-1(25)', look), 'Speed Limit (25 mph)')
        self.assertEqual(block_catalog.describe('W1-1L', look), 'Horizontal Alignment - Turn (left)')
        self.assertEqual(block_catalog.describe('R3-7(RT)(MOD)', look), 'Lane Must Turn (modified, right)')
        self.assertEqual(block_catalog.describe('X9-9', look), '')
        self.assertEqual(block_catalog.series('W13-1-35', 'Warning'), 'Advisory speed plaque (35 mph)')
        self.assertEqual(block_catalog.series('ZZ-1', 'Regulatory'), 'Regulatory sign')

    def test_workbook_and_csv(self):
        names = [c for c, _ in block_catalog.COLUMNS]
        table = [dict.fromkeys(names, ''), dict.fromkeys(names, '')]
        table[0].update({'Block': 'R1-1', 'Description': 'Stop & go <test>', 'Block page': block_catalog.url('/signs/cad/?q=R1-1')})
        table[1].update({'Block': 'SV-WELL', 'Description': 'Well', 'Single drawing': block_catalog.url('/downloads/signals/cad/SV-WELL.dwg'),
                         'Whole libraries': block_catalog.url('/cad/')})
        with zipfile.ZipFile(io.BytesIO(block_catalog.xlsx_bytes(table))) as book:
            for name in book.namelist():
                if name.endswith(('.xml', '.rels')):
                    ElementTree.fromstring(book.read(name))
            sheet = book.read('xl/worksheets/sheet1.xml').decode()
            rels = book.read('xl/worksheets/_rels/sheet1.xml.rels').decode()
        self.assertIn('Stop &amp; go &lt;test&gt;', sheet)
        self.assertEqual(sheet.count('<hyperlink '), 3)
        self.assertIn('https://streetdesignstudio.github.io/signs/cad/?q=R1-1', rels)
        self.assertEqual(block_catalog.url('/downloads/signals/cad/SV-WELL.dwg'),
                         'https://streetdesignstudio.github.io/streetdesign-media-2/downloads/signals/cad/SV-WELL.dwg')
        self.assertEqual(block_catalog.url('/signs/cad/?q=R1-1'), 'https://streetdesignstudio.github.io/signs/cad/?q=R1-1')
        rows = list(csv.DictReader(io.StringIO(block_catalog.csv_bytes(table).decode('utf-8-sig'))))
        self.assertEqual([r['Block'] for r in rows], ['R1-1', 'SV-WELL'])


if __name__ == '__main__':
    unittest.main()
