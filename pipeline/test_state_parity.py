"""Washington and Oregon references on the shared sign, topic, marking and CAD pages."""
from __future__ import annotations

from pathlib import Path
import re
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'pipeline'))

import build_state_pages as bsp
import state_parity as sp
from topic_reader import PATTERNS

SIGN = ('---\ntitle: "{code}"\n---\n<p class="scode-big">{code}</p>\n'
        '<ul class="ments"><li><a href="/ca-mutcd/2b/#{a}">CA MUTCD 2026 &sect;{s}</a> California title</li>'
        '<li><a href="/mutcd/2b/#{a}">MUTCD 11E R1 &sect;{s}</a> Federal title ({code})</li></ul>\n')
TOPIC = ('---\ntitle: Topic\n---\n## Governing sections and agency guidance\n'
         '<div class="topic-reference-index"><details class="topic-list"><summary>California MUTCD sections · 1</summary>'
         '<ul class="topic-records"><li><a href="/ca-mutcd/3c/">3C.01</a></li></ul></details></div>\n'
         '## Drawings by agency\n<div class="topic-reference-index"><details class="topic-list"><summary>MPP 531 · 1</summary>'
         '<ul class="topic-records"><li><a href="/x/">x</a></li></ul></details>\n'
         '<details class="topic-list"><summary>Sign library matches · 1</summary>'
         '<ul class="topic-records"><li><a href="/signs/r1-5/">R1-5</a></li></ul></details></div>\n')


class StateParityTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.model = bsp.load_index()
        cls.temp = tempfile.TemporaryDirectory()
        root = cls.root = Path(cls.temp.name)
        for folder in ('signs', 'topics', 'markings', 'cad'):
            (root / folder).mkdir()
        for code, section in (('R1-5', '2B.19'), ('R2-1', '2B.21'), ('R3-1', '2B.26'), ('W1-6', '2C.11')):
            (root / 'signs' / f'{code.lower()}.md').write_text(
                SIGN.format(code=code, s=section, a=section.lower().replace('.', '')))
        for slug in PATTERNS:
            (root / 'topics' / f'{slug}.md').write_text(TOPIC)
        (root / 'markings' / 'index.md').write_text('---\ntitle: M\n---\n<section class="mcat-sec"><h2>Lines</h2></section>\n')
        (root / 'cad' / 'index.md').write_text((ROOT / 'src/content/docs/cad/index.md').read_text())
        sp.apply(root, cls.model, bsp.record_files)

    @classmethod
    def tearDownClass(cls):
        cls.temp.cleanup()

    def sign(self, code):
        return (self.root / 'signs' / f'{code}.md').read_text()

    def test_every_sign_page_lists_all_states_in_order(self):
        for code in ('r1-5', 'r2-1', 'r3-1', 'w1-6'):
            text = self.sign(code)
            order = [text.index(x) for x in ('/ca-mutcd/', 'data-state="wa"', 'data-state="or"', 'MUTCD 11E R1')]
            self.assertEqual(order, sorted(order), code)

    def test_named_provisions_link_to_their_text(self):
        self.assertIn('/or-mutcd/#or-sec-2b19', self.sign('r1-5'))
        self.assertIn('/wa-mutcd/#wa-468-95-045', self.sign('r2-1'))
        self.assertIn('/mutcd/2b/?state=wa#2b26', self.sign('r3-1'))
        self.assertIn('WSDOT sign drawing R2-1', self.sign('r2-1'))

    def test_sign_that_cites_only_california_sections(self):
        links = '<li><a href="/ca-mutcd/2b/#2b20">CA MUTCD 2026 &sect;2B.20</a> Title</li>'
        text = sp.sign_items('R1-9c', links, sp.load_provisions(), {})
        self.assertIn('/mutcd/2b/?state=wa">Washington MUTCD Chapter 2B', text)
        self.assertIn('data-state="or"', text)
        self.assertEqual(sp.sign_items('R32(CA)', links, sp.load_provisions(), {}), '')

    def test_every_topic_lists_both_states(self):
        for slug in PATTERNS:
            text = (self.root / 'topics' / f'{slug}.md').read_text()
            self.assertIn('Washington MUTCD changes ·', text, slug)
            self.assertIn('Oregon MUTCD changes ·', text, slug)
            self.assertIn('<summary>Washington · ', text, slug)
            self.assertIn('<summary>Oregon · ', text, slug)
            self.assertLess(text.index('<summary>Oregon · '), text.index('Sign library matches'), slug)
            self.assertEqual(text.count('<details'), text.count('</details>'), slug)

    def test_links_come_from_the_record_and_the_text_is_plain(self):
        known = {r['url'] for s in self.model['states'] for a in s['agencies'] for c in a['categories'] for r in c['records']}
        for path in self.root.rglob('*.md'):
            text = path.read_text()
            if path.parent.name in ('topics', 'markings'):
                for url in re.findall(r'<li><a href="(https?://[^"]+)"', text):
                    self.assertIn(url.replace('&amp;', '&'), known)
            self.assertNotIn(chr(8212), text if path.parent.name != 'cad' else '')

    def test_second_run_changes_nothing(self):
        before = {p: p.read_text() for p in self.root.rglob('*.md')}
        sp.apply(self.root, self.model, bsp.record_files)
        self.assertEqual(before, {p: p.read_text() for p in self.root.rglob('*.md')})

    def test_cad_table_counts_every_state(self):
        text = (self.root / 'cad' / 'index.md').read_text()
        for state in ('California', 'Washington', 'Oregon'):
            self.assertRegex(text, rf'\| \[{state}\]\(/states/{state.lower()}/\) \| .+ \| [\d,]+ \|')

    def test_state_pages_share_the_statewide_manual_section(self):
        for state in self.model['states']:
            body = bsp.render_state_body(state)
            self.assertIn('Statewide traffic control manual', body)
            self.assertIn(f'/mutcd/?state={state["code"].lower()}', body)


if __name__ == '__main__':
    unittest.main()
