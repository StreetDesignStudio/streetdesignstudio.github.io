"""Tool palettes for the whole block libraries: pins, pictures and palette XML stay complete and valid."""
import io
import json
import sys
import unittest
import zipfile
import xml.dom.minidom
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import tool_palettes as tp


class ToolPalettes(unittest.TestCase):
    def test_every_catalog_block_is_in_a_pinned_library(self):
        catalog = json.loads(Path('data/reference/design-blocks.json').read_text())
        codes = {b['code'] for c in catalog.values() for b in c['blocks']}
        held = json.loads(tp.LIBRARIES.read_text())['libraries']
        config = json.loads(tp.CONFIG.read_text())
        self.assertEqual(sorted(held), sorted(lib['file'] for lib in config['libraries']))
        self.assertEqual(codes - {n for names in held.values() for n in names}, set())
        for names in held.values():
            self.assertTrue(set(names) <= codes)

    def test_every_pinned_block_has_a_64_px_picture(self):
        from PIL import Image
        held = json.loads(tp.LIBRARIES.read_text())['libraries']
        with zipfile.ZipFile(tp.IMAGES) as archive:
            names = set(archive.namelist())
            for name in {n for v in held.values() for n in v}:
                self.assertIn(tp.picture_name(name), names)
                self.assertEqual(Image.open(io.BytesIO(archive.read(tp.picture_name(name)))).size, (64, 64))

    def test_palette_files_parse_and_keep_their_ids(self):
        tools = [tp.label_tool('P', 'ARROWS & WORDS'), tp.separator_tool('P', 0),
                 tp.block_tool('P', 'R1-1', 'C:\\CAD\\A & B\\LIB.dwg', 'Stop <sign>', False, False),
                 tp.block_tool('P', 'PM-ARROW-SET-DYN', 'C:\\CAD\\LIB.dwg', '', True, True)]
        text = tp.palette_file('P', tools)
        doc = xml.dom.minidom.parseString(text)
        self.assertEqual(doc.getElementsByTagName('SourceFile')[0].firstChild.data, 'C:\\CAD\\A & B\\LIB.dwg')
        self.assertEqual([e.firstChild.data for e in doc.getElementsByTagName('BlockTypeEx')], ['0', '1'])
        self.assertEqual(len(doc.getElementsByTagName('Overlay')), 1)
        self.assertEqual(tp.palette_file('P', tools), text)
        palettes = [('P', 'P', 'SIGNS', tools, 2)]
        catalog = xml.dom.minidom.parseString(tp.catalog_file(palettes))
        groups = xml.dom.minidom.parseString(tp.groups_file(palettes))
        pid = catalog.getElementsByTagName('Palette')[0].getElementsByTagName('ItemID')[0].getAttribute('idValue')
        self.assertEqual(groups.getElementsByTagName('ToolPalette')[0].getAttribute('ID'), pid)
        self.assertEqual(doc.documentElement.getElementsByTagName('ItemID')[0].getAttribute('idValue'), pid)

    def test_page_and_download_store(self):
        page = Path('src/content/docs/cad/tool-palettes.md').read_text()
        self.assertIn('<!-- tool-palettes:start -->', page)
        store = json.loads(Path('data/reference/asset-store.json').read_text())
        config = json.loads(tp.CONFIG.read_text())
        self.assertIn(config['palettesOnly'], store['keep'])
        self.assertIn(config['palettesOnly'], page)


if __name__ == '__main__':
    unittest.main()
