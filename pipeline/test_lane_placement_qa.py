"""Focused regression tests for the clean-build source-placement gate."""
import tempfile
import unittest
from pathlib import Path

from pipeline.lane_placement_qa import verify_placements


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
                    self.figure * 2, self.figure.replace('<figure ', '<figure hidden ')):
            with self.subTest(figure=fig):
                self.write(self.anchor + self.passage + fig)
                self.assertFalse(self.verify()['placements'][0]['figure_found'])

    def test_deleted_source_clause_does_not_count(self):
        self.write(self.anchor + '<del>' + self.passage + '</del>' + self.figure)
        self.assertFalse(self.verify()['placements'][0]['match_found'])

    def test_empty_manifest_fails_closed(self):
        with self.assertRaises(ValueError):
            verify_placements([], self.dist)


if __name__ == '__main__':
    unittest.main()
