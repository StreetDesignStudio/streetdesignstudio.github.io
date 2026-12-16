"""The CAD Store home lists every one-file library with its real size, and the list is rebuilt in place."""
import json
import tempfile
import unittest
from pathlib import Path

import landing_pages as pages

SOURCE = Path('src/content/docs/cad/index.md')


class StoreHome(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        base = Path(self.temp.name)
        self.root, self.public, self.reference = base / 'docs', base / 'public', base / 'reference'
        (self.root / 'cad').mkdir(parents=True)
        (self.root / 'cad' / 'index.md').write_text(SOURCE.read_text())
        signs = self.public / 'downloads' / 'sign-blocks'
        signs.mkdir(parents=True)
        (signs / 'manifest.json').write_text(json.dumps(
            {'master': 'master.dwg', 'masterBytes': 35730691, 'bundle': 'blocks.zip', 'bundleBytes': 19308846}))
        pin = self.reference / 'cad-block-downloads'
        pin.mkdir(parents=True)
        (pin / 'catalog-master.json').write_text(json.dumps({'blocks': 1537}))
        for route, name, _ in pages.CAD_LIBRARY_FILES:
            folder = self.public / 'downloads' / route
            folder.mkdir(parents=True, exist_ok=True)
            (folder / name).write_bytes(b'AC1032' + bytes(2048))

    def tearDown(self):
        self.temp.cleanup()

    def build(self):
        pages.cad_libraries(self.root, self.public, self.reference)
        return (self.root / 'cad' / 'index.md').read_text()

    def test_source_page_order(self):
        text = SOURCE.read_text()
        ids = [line.split('id="')[1].split('"')[0] for line in text.splitlines() if line.startswith('<h2 id="')]
        self.assertEqual(ids, ['find', 'whole', 'studios', 'libraries', 'make', 'setup', 'howto'])
        self.assertLess(text.index('class="cad-hub-find"'), text.index('<h2 id="find">'))
        self.assertIn('action="/signs/cad/"', text)

    def test_every_library_is_listed_once(self):
        text = self.build()
        table = text[text.index('<!-- cad-libraries:start -->'):text.index('<!-- cad-libraries:end -->')]
        self.assertIn('href="/downloads/sign-blocks/master.dwg"', table)
        self.assertIn('All 1,537 sign blocks', table)
        self.assertIn('34.1 MB', table)
        self.assertIn('href="/downloads/sign-blocks/blocks.zip"', table)
        for route, name, _ in pages.CAD_LIBRARY_FILES:
            self.assertEqual(table.count(f'href="/downloads/{route}/{name}"'), 1)
        self.assertEqual(self.build(), text)

    def test_missing_files_are_left_out(self):
        (self.public / 'downloads' / 'signals' / 'cad' / 'SURVEY-LIBRARY.dwg').unlink()
        self.assertNotIn('SURVEY-LIBRARY.dwg', self.build())


if __name__ == '__main__':
    unittest.main()
