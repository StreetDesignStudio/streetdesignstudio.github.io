"""Regression cases from the CA MUTCD glossary's collapsed legal definitions."""
import re
import unittest
from pathlib import Path

from lxml import html

from inline_lists import listify, visible_text


def document(source):
    return html.fromstring('<div>' + source + '</div>')


def wording(source):
    return re.sub(r'\s+', '', document(source).text_content())


class InlineListTests(unittest.TestCase):
    def test_extracted_backspace_in_plain_description_does_not_fail(self):
        # Generated from data/docs/ladot__complete-streets.json pages[3].text.
        # The page number makes this prose pass the preliminary marker screen.
        source = ('<p class="detail-description">Complete Streets DG illustrates “Date '
                  'Amendment IV ACTIVITY LOG\x08 Complete Streets Design Guide” on page 4. '
                  'The page preserves the surrounding source context, including its labels '
                  'and any notes.</p>')
        self.assertEqual(listify(source), source)

    def test_pdf_controls_do_not_change_linked_legal_lists(self):
        source = ('<p id="p03"><a class="pn" href="#p03">03</a> Requirements\x08:\n'
                  '1.<span class="ca">First\x08 clause, and\t</span>'
                  '2.<span class="ca">Second <del>old\x08 wording</del> clause: '
                  '(a)First <a href="/reference#cvc235">CVC\x08 § 235</a> case; '
                  '(b)Second case.</span></p>')
        rendered = listify(source)
        tree = document(rendered)
        self.assertEqual([li.get('data-marker') for li in tree.xpath('./ol/li')],
                         ['1.', '2.'])
        self.assertEqual([li.get('data-marker') for li in tree.xpath('./ol/li[2]/ol/li')],
                         ['(a)', '(b)'])
        self.assertEqual([a.get('href') for a in tree.xpath('.//a')],
                         ['#p03', '/reference#cvc235'])
        self.assertEqual(tree.xpath('.//del')[0].text, 'old wording')
        self.assertTrue(tree.xpath('.//li/span[@class="ca"]'))
        self.assertNotIn('\x08', rendered)
        self.assertIn('\t', rendered)
        self.assertIn('\n', rendered)
        self.assertEqual(wording(source.replace('\x08', '')), wording(rendered))
        self.assertEqual(rendered, listify(rendered))

    def test_actual_business_definitions_and_three_digit_labels(self):
        source = (Path(__file__).resolve().parents[1]
                  / 'src/content/docs/ca-mutcd/1c.md').read_text()
        rendered = listify(source)
        tree = document(rendered)
        activity = tree.xpath('.//li[@data-marker="31a."]')[0]
        business = tree.xpath('.//li[@data-marker="31b."]')[0]
        self.assertEqual([item.get('data-marker') for item in activity.xpath('./ol/li')],
                         ['(1)', '(2)', '(3)', '(4)'])
        self.assertEqual([item.get('data-marker') for item in business.xpath('./ol/li')],
                         ['(a)', '(b)'])
        self.assertIn('paragraphs (1) to (4), inclusive:', activity.text_content())
        self.assertIn('CVC § 235', business.text_content())
        glossary = activity.getparent()
        labels = [item.get('data-marker') for item in glossary]
        self.assertEqual(labels[labels.index('30.'):labels.index('32.') + 1],
                         ['30.', '31a.', '31b.', '31.', '32.'])
        for number in range(1, 296):
            self.assertIn(f'{number}.', labels)
        for phrase, count in [('The following terms are defined in the California Vehicle Code', 32),
                              ('The following acronyms and abbreviations', 62)]:
            intro = next(p for p in tree.xpath('.//p') if phrase in p.text_content())
            self.assertEqual(len(intro.getnext()), count)
            self.assertEqual(intro.getnext()[-1].get('data-marker'), f'{count}.')
        self.assertEqual(wording(source), wording(rendered))
        self.assertEqual(rendered, listify(rendered))

    def test_inline_additions_deletions_links_and_anchor_survive(self):
        source = ('<div class="prov"><p id="p03"><a class="pn" href="#p03">03</a> Words: '
                  '<span class="ca">1.First clause, and 2.Second <del>old wording</del> '
                  'clause; 3.Third <a href="/reference#cvc235">CVC § 235</a> clause.</span>'
                  '</p></div>')
        rendered = listify(source)
        tree = document(rendered)
        self.assertEqual(len(tree.xpath('.//p[@id="p03"]/a[@class="pn"]')), 1)
        self.assertEqual([a.get('href') for a in tree.xpath('.//a')],
                         ['#p03', '/reference#cvc235'])
        items = tree.xpath('.//ol/li')
        self.assertEqual(len(items), 3)
        self.assertIn(', and', items[0].text_content())
        self.assertIn(';', items[1].text_content())
        self.assertEqual(tree.xpath('.//del')[0].text, 'old wording')
        for item in items:
            self.assertTrue(item.xpath('./span[@class="ca"]'))
        self.assertEqual(wording(source), wording(rendered))
        self.assertEqual(rendered, listify(rendered))

    def test_nested_numbered_and_lettered_lists(self):
        source = ('<p>Use: A.Bicycle lanes: 1.First treatment; 2.Second treatment, and '
                  'B.Extensions (see Sections 9E.01, 9E.06); C.Other cases.</p>')
        rendered = listify(source)
        tree = document(rendered)
        self.assertEqual([li.get('data-marker') for li in tree.xpath('./ol/li')],
                         ['A.', 'B.', 'C.'])
        self.assertEqual([li.get('data-marker') for li in tree.xpath('./ol/li[1]/ol/li')],
                         ['1.', '2.'])
        self.assertEqual(wording(source), wording(rendered))

    def test_references_are_not_list_items(self):
        source = ('<p>CVC § 235 and Sections 9E.01, 9E.06 refer to paragraphs (1) to (4), '
                  'inclusive, or subdivisions (a) and (b). See Section 1. A citation '
                  'remains prose.</p>')
        self.assertEqual(source, listify(source))

    def test_lowercase_units_and_markers_split_across_spans(self):
        source = ('<p id="units">Meanings: 1.<span class="ca">ABC—First. 2.</span>'
                  '<span class="ca">cd/lx/m2—Unit. 3. </span><span class="ca">50 percent.</span></p>')
        result = listify(source)
        self.assertEqual([li.get('data-marker') for li in document(result).xpath('./ol/li')],
                         ['1.', '2.', '3.'])
        self.assertEqual(wording(source), wording(result))

    def test_previously_published_partial_lists_are_repaired(self):
        # The prior formatter emitted only 99 native counters, left inserted
        # 31a./31b. in li30, and left 100+ inside li99. Publisher spans can split
        # the marker from its content. This is the live CA 1C HTML structure.
        items = ['<li>Definition.</li>' for _ in range(29)]
        items.append('<li>Buffer-Separated Lane. <span class="ca">31a. Business Activity District '
                     'requirements in paragraphs (1) to (4), inclusive: (1)</span>'
                     '<span class="ca">No less than 50 percent. (2)</span>'
                     '<span class="ca">Parking. (3)</span>'
                     '<span class="ca">Traffic control signals. (4)</span>'
                     '<span class="ca">Marked crosswalks. 31b. Business District—as per '
                     'CVC § 235: (a)</span><span class="ca">upon one side, or (b)</span>'
                     '<span class="ca">upon both sides.</span></li>')
        items.extend('<li>Definition.</li>' for _ in range(31, 99))
        items.append('<li>High-Occupancy Vehicle. 100.Highway. 101.Highway-Light Rail Transit.</li>')
        source = '<p id="p03">Meanings:</p><ol class="ilist" type="1">' + ''.join(items) + '</ol>'
        rendered = listify(source)
        tree = document(rendered)
        for label, children in [('31a.', ['(1)', '(2)', '(3)', '(4)']),
                                ('31b.', ['(a)', '(b)'])]:
            item = tree.xpath('.//li[@data-marker="' + label + '"]')[0]
            self.assertEqual([li.get('data-marker') for li in item.xpath('./ol/li')], children)
            self.assertTrue(item.xpath('./span[@class="ilist-label"]/span[@class="ca"]'))
        self.assertEqual(len(tree.xpath('.//li[@data-marker="100."]')), 1)
        self.assertEqual(len(tree.xpath('.//li[@data-marker="101."]')), 1)
        self.assertEqual(len(tree.xpath('.//p[@id="p03"]')), 1)
        self.assertEqual(re.sub(r'\s+', '', visible_text(source)),
                         re.sub(r'\s+', '', visible_text(rendered)))
        self.assertEqual(rendered, listify(rendered))


if __name__ == '__main__':
    unittest.main()
