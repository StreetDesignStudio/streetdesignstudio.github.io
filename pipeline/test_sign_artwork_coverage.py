"""Source-only evidence must never satisfy primary browse artwork coverage."""
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from lxml import html
from PIL import Image, ImageDraw

import check_sign_artwork as artwork
from sign_completeness import coverage_ledger, missing_card_artwork, refresh_public_receipt


class SignCoverage(unittest.TestCase):
    def test_source_status_is_not_an_image(self):
        cards = html.fragment_fromstring(
            '<a class="scard" data-code="UNKNOWN" href="/signs/unknown/">'
            '<span class="sign-face-status">Face not supplied</span></a>',
            create_parent=True).xpath('.//a')
        self.assertEqual(missing_card_artwork(cards), [dict(code='UNKNOWN', url='/signs/unknown/')])
        ledger = coverage_ledger({}, [dict(faceStatus='Source callout only')], [], cards)
        self.assertEqual(ledger['browse']['cardsWithArtworkReference'], 0)
        self.assertEqual(ledger['plan']['unresolvedSourceCallouts'], 1)
        self.assertFalse(ledger['sourceArtworkFullyResolved'])

    def test_receipt_checks_both_complete_option_sets(self):
        chart = ('<a class="scard" href="/signs/r1-1/" data-code="R1-1"><img src="/face.png"></a>'
                 '<input data-cart-select="one"><input data-cart-select="two">')
        cad = '<input data-cart-select="one">'
        options = [dict(id='one', preview='/one.png'), dict(id='two', preview='/two.png')]
        receipt = refresh_public_receipt(dict(failures=[], sourceOnlyCallouts=[dict(code='UNKNOWN')]),
                                         chart, cad, {}, [], options)
        self.assertEqual(receipt['failures'], ['Native variant unavailable from CAD Store: two'])
        self.assertEqual(receipt['coverage']['native']['checksumVerifiedNativeFiles'], 0)
        self.assertFalse(receipt['coverage']['semantics']['correctLegendVerifiedByThisAudit'])
        self.assertEqual(len(receipt['sourceOnlyCallouts']), 1)

    def test_outline_is_review_candidate_not_semantic_verification(self):
        image = Image.new('RGB', (100, 80), 'white')
        ImageDraw.Draw(image).rectangle((5, 5, 94, 74), outline='black', width=3)
        result = artwork.pixel_metrics(image)
        self.assertNotIn('error', result)
        self.assertTrue(result['interiorNeedsReview'])
        self.assertFalse(result['correctLegendVerified'])

    def test_full_artwork_audit_rejects_documented_primary_placeholder(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            public = root / 'public'
            (public / 'data').mkdir(parents=True)
            (root / 'data/reference').mkdir(parents=True)
            (root / 'data/signs').mkdir(parents=True)
            (root / 'data/reference/fhwa-release5-artwork.json').write_text('{"signs":{}}')
            (root / 'data/signs/signs.json').write_text('[]')
            payloads = {
                'sign-completeness.json': dict(sourceOnlyCallouts=[dict(url='/signs/unknown/')]),
                'sign-block-options.json': [], 'plan-face-options.json': [],
                'signs-index.json': {}, 'plan-signs.json': [], 'previews.json': {},
            }
            for name, value in payloads.items():
                (public / 'data' / name).write_text(json.dumps(value))
            chart = public / 'chart.html'
            chart.write_text('<a class="scard" data-code="UNKNOWN" href="/signs/unknown/">'
                             '<span class="sign-face-status">Face not supplied</span></a>')
            with patch.object(artwork, 'REPOSITORY', root):
                report = artwork.audit(public, chart)
            self.assertIn('Primary sign card has no usable artwork: UNKNOWN', report['failures'])
            self.assertEqual(report['usableBrowseCards'], 0)
            self.assertEqual(report['documentedSourceOnlyCards'], 1)
            self.assertFalse(report['verificationScope']['correctLegendOrIdentity'])


if __name__ == '__main__':
    unittest.main()
