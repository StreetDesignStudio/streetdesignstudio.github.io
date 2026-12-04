"""Focused regression tests for the clean-build source-placement gate."""
import tempfile
import unittest
from pathlib import Path

from pipeline.lane_placement_qa import verify_placements
from pipeline.studio_illustrations import find_target


class LanePlacementTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.dist = Path(self.tmp.name)
        self.path = self.dist / 'ladot/mpp-531/policies/index.html'
        self.path.parent.mkdir(parents=True)
        self.rows = [{
            'id': 'dimension-lane-test',
            'dimensions': {'measurements': [{'label': 'example'}]},
            'source_placements': [{
                'page': '/ladot/mpp-531/policies/',
                'anchor': 'p7',
                'match': 'Lane widths are measured from the center of a striped line',
            }],
        }]
        self.anchor = '<span id="p7"></span>'
        self.passage = '<p>Lane widths are measured from the <strong>center</strong> of a striped line.</p>'
        self.figure = '<figure data-illustration-id="dimension-lane-test"><figcaption>Example</figcaption></figure>'

    def write(self, body, outside=''):
        self.path.write_text(
            '<html><head><meta charset="utf-8"></head><body>' + outside +
            '<main><div class="sl-markdown-content">' + body +
            '</div></main></body></html>', encoding='utf-8')

    def verify(self):
        return verify_placements(self.rows, self.dist)

    def test_clean_rendered_site_needs_no_historical_baseline(self):
        self.write(self.anchor + self.passage + self.figure)
        result = self.verify()
        self.assertTrue(result['placement_pass'])
        self.assertEqual(result['measurements'], 1)

    def test_missing_current_page_fails(self):
        result = self.verify()
        self.assertFalse(result['placement_pass'])
        self.assertIn('error', result['placements'][0])

    def test_generated_caption_cannot_verify_its_own_source(self):
        self.write(self.anchor + '<div class="studio-inline-comparison">' +
                   self.figure.replace('Example', self.passage) + '</div>')
        result = self.verify()
        self.assertFalse(result['placement_pass'])
        self.assertFalse(result['placements'][0]['match_found'])

    def test_navigation_or_unrelated_page_content_does_not_count(self):
        self.write(self.figure, outside=self.anchor + self.passage)
        result = self.verify()
        self.assertFalse(result['placement_pass'])
        self.assertFalse(result['placements'][0]['anchor_found'])
        self.assertFalse(result['placements'][0]['match_found'])

    def test_missing_source_anchor_fails(self):
        self.write(self.passage + self.figure)
        self.assertFalse(self.verify()['placements'][0]['anchor_found'])

    def test_missing_wrong_duplicate_or_hidden_figure_fails(self):
        for fig in ('', self.figure.replace('dimension-lane-test', 'another-id'),
                    self.figure * 2, self.figure.replace('<figure ', '<figure hidden '),
                    '<div hidden>' + self.figure + '</div>',
                    '<div aria-hidden="true">' + self.figure + '</div>'):
            with self.subTest(figure=fig):
                self.write(self.anchor + self.passage + fig)
                self.assertFalse(self.verify()['placements'][0]['figure_found'])

    def test_deleted_source_clause_does_not_count(self):
        self.write(self.anchor + '<del>' + self.passage + '</del>' + self.figure)
        self.assertFalse(self.verify()['placements'][0]['match_found'])

    def test_figure_must_follow_its_governing_passage(self):
        self.write(self.anchor + self.passage + '<p>Unrelated clause.</p>' + self.figure)
        result = self.verify()['placements'][0]
        self.assertTrue(result['figure_found'])
        self.assertFalse(result['match_found'])

    def test_repeated_passage_on_another_publication_page_fails(self):
        self.write(self.anchor + self.passage + '<p><span id="p8"></span></p><h3>Page 8</h3>'
                   + self.passage + self.figure)
        self.assertFalse(self.verify()['placement_pass'])

    def test_repeated_passage_under_another_bulletin_heading_fails(self):
        self.rows[0]['source_placements'][0]['anchor'] = 'lane-width'
        self.write('<h2 id="lane-width">Lane width</h2>' + self.passage
                   + '<h2 id="shoulders">Shoulders</h2>' + self.passage + self.figure)
        self.assertFalse(self.verify()['placement_pass'])

    def test_nested_manual_headings_and_expandable_gallery(self):
        source = '<div class="dtext"><h4>Standard lane widths</h4>' + self.passage + '</div>'
        gallery = ('<details class="workflow-reference-gallery"><summary>Full diagrams</summary>'
                   '<div class="studio-inline-comparison">' + self.figure + '</div></details>')
        self.write(self.anchor + '<h3>Page 7</h3>' + source + gallery)
        self.assertTrue(self.verify()['placement_pass'])

    def test_generated_row_thumbnail_cannot_supply_the_source_phrase(self):
        row_art = '<figure data-row-diagram="dimension-lane-test"><figcaption>' + self.passage + '</figcaption></figure>'
        self.write(self.anchor + '<table><tr><td>Unrelated row.' + row_art + '</td></tr></table>' + self.figure)
        self.assertFalse(self.verify()['placement_pass'])

    def test_empty_manifest_fails_closed(self):
        with self.assertRaises(ValueError):
            verify_placements([], self.dist)


class MarkdownPlacementTests(unittest.TestCase):
    def setUp(self):
        self.target = {'page': '/bulletins/example/', 'anchor': 'lane-width-section-53',
                       'match': 'Use the outside lane', 'supplement': True}
        self.heading = '## Lane width (Section 5.3)\n\n'

    def test_decimal_heading_and_complete_markdown_list(self):
        source = (self.heading + '- Use the outside lane.\n  This line continues the item.\n\n'
                  '- Preserve the final item.\n\n## Shoulder widths\n\nMore text.')
        boundary = find_target(source, self.target)
        self.assertEqual(boundary, source.index('\n\n## Shoulder'))

    def test_fenced_deleted_or_different_section_list_does_not_supply_clause(self):
        source = (self.heading + '```text\n- Use the outside lane.\n```\n\n'
                  '- ~~Use the outside lane.~~\n\n## Other section\n\n- Use the outside lane.')
        self.assertIsNone(find_target(source, self.target))

    def test_phrase_cannot_be_assembled_from_two_list_items(self):
        self.assertIsNone(find_target(self.heading + '- Use the\n- outside lane.', self.target))

    def test_pipe_table_inserts_after_its_final_row(self):
        table = ('| Element | Governing guidance |\n| :--- | ---: |\n'
                 '| **Use the outside lane** | See the source. |\n| Last row | Leave this row intact. |')
        source = self.heading + table + '\n\nPreserve the paragraph following the table.'
        self.assertEqual(find_target(source, self.target), len(self.heading + table))

    def test_pipe_table_requires_a_single_matching_cell_in_the_governing_section(self):
        source = (self.heading + 'Element | Governing guidance\n--- | ---\n'
                  'Use the | outside lane and preserve this entire source expression.\n\n'
                  '## Other section\n\n| Other table | Guidance |\n| --- | --- |\n| Use the outside lane | Other |')
        self.assertIsNone(find_target(source, self.target))
        self.assertIsNone(find_target(source, dict(self.target, match='missing criterion')))


if __name__ == '__main__':
    unittest.main()
