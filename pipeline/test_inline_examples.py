"""Resolve printed figure ranges against the published edition's artwork catalog."""
import shutil
import subprocess
import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from lxml import html

sys.path.insert(0, str(Path(__file__).resolve().parent))
from inline_examples import Artwork


class InlineCitationRangeTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.art = Artwork(Path('public'))

    def cards(self, wording, seen=None, route='/ca-mutcd/3b/'):
        # Exercise selection and attribution independently of thumbnail encoding.
        with patch.object(self.art, 'thumbnail', side_effect=lambda src: src):
            markup = self.art.paragraph(f'<p>{wording}</p>', route, seen or set())
        doc = html.fragment_fromstring(markup, create_parent='div')
        return [(a.get('href'), a.find('img').get('src')) for a in doc.xpath('./div/a')]

    def test_california_3b25_range_opens_all_three_official_figures_in_order(self):
        wording = 'Figures 3B-9 through 3B-11'
        self.assertIn(wording, Path('src/content/docs/ca-mutcd/3b.md').read_text())
        self.assertEqual(self.cards(wording), [
            ('/ca-mutcd/3b/#fig-3b-9', '/figs/ca-mutcd/p0900.webp'),
            ('/ca-mutcd/3b/#fig-3b-10', '/figs/ca-mutcd/p0903.webp'),
            ('/ca-mutcd/3b/#fig-3b-11', '/figs/ca-mutcd/p0907.webp'),
        ])
        self.assertEqual([image for _,image in self.cards('Federal MUTCD '+wording)], [
            '/figs/mutcd/p0549.webp', '/figs/mutcd/p0551.webp', '/figs/mutcd/p0554.webp',
        ])
        self.assertEqual(self.cards(wording, route='/guides/'), [])
        self.assertEqual(self.cards('CA MUTCD 2026 '+wording, route='/guides/'), self.cards(wording))

    def test_only_catalogued_members_of_a_forward_range_are_implied(self):
        for wording, expected in [
            ('Figures 3B-9 or 3B-11', ['3b-9','3b-11']),
            ('Figures 3B-11 to 3B-9', ['3b-11','3b-9']),
            ('Figures 3B-9 through 3J-5', ['3b-9','3j-5']),
            ('Figures 3B-9 through 3B-9999', ['3b-9']),
            ('Figures 3B-7 (CA) through 3B-9(CA)', ['3b-7ca','3b-9ca']),
            ('Figures 3B-7(CA) through 3B-10', ['3b-7ca','3b-10']),
        ]:
            with self.subTest(wording=wording):
                self.assertEqual([url.split('#fig-')[1] for url,_ in self.cards(wording)], expected)

    def test_explicit_figures_take_priority_within_three_card_limit_and_section_dedup(self):
        wording = 'Figures 3B-9–3B-11, and Drawing C in Figure 3B-15'
        self.assertEqual([url.split('#fig-')[1] for url,_ in self.cards(wording)],
                         ['3b-9','3b-11','3b-15'])
        self.assertEqual([url.split('#fig-')[1] for url,_ in self.cards(wording, {'/ca-mutcd/3b/#fig-3b-9'})],
                         ['3b-10','3b-11','3b-15'])

    def test_text_link_and_previews_follow_the_same_edition_across_inline_markup(self):
        with TemporaryDirectory() as directory:
            dist = Path(directory)
            # The entry point reads the published catalog, index, and the native images.
            paths = ['data/details.json', 'data/lookup.json', 'figs/ca-mutcd/p0900.webp',
                     'figs/mutcd/p0549.webp', 'figs/mutcd/p0551.webp', 'figs/mutcd/p0554.webp']
            for path in paths:
                (dist/path).parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(Path('public')/path, dist/path)
            page = dist/'ca-mutcd/3b/index.html'
            page.parent.mkdir(parents=True)
            page.write_text('<div class="sl-markdown-content"><p><em>Federal MUTCD</em> Figure 3B-9 through 3B-11.</p>'
                            '<h2>California figures</h2><p><del>Federal MUTCD</del> Figure 3B-9.</p></div>')
            subprocess.run([sys.executable, 'pipeline/link_citations.py', str(dist)], check=True, capture_output=True)
            doc = html.parse(str(page))
            self.assertEqual(doc.xpath('//p/a[@class="source-ref"]/@href'),
                             ['/mutcd/3b/#fig-3b-9', '/ca-mutcd/3b/#fig-3b-9'])
            self.assertEqual(doc.xpath('//div[@class="inline-examples"]/a/@href'),
                             ['/mutcd/3b/#fig-3b-9','/mutcd/3b/#fig-3b-10','/mutcd/3b/#fig-3b-11',
                              '/ca-mutcd/3b/#fig-3b-9'])
            for src in doc.xpath('//div[@class="inline-examples"]//img/@src'):
                self.assertTrue((dist/src.lstrip('/')).is_file(), src)


if __name__ == '__main__':
    unittest.main()
