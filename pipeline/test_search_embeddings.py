import base64
import json
import math
from pathlib import Path
import struct
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'pipeline'))

import search_embeddings as se


class SearchEmbeddingsTests(unittest.TestCase):
    def test_github_slug_matches_starlight_anchors(self):
        seen = {}
        self.assertEqual(
            se.github_slug('2B.04 STOP Sign (R1-1) and ALL-WAY Plaque (R1-3P)', seen),
            '2b04-stop-sign-r1-1-and-all-way-plaque-r1-3p',
        )
        self.assertEqual(
            se.github_slug('Red curb sight distance calculator (S-481.0)', seen),
            'red-curb-sight-distance-calculator-s-4810',
        )
        self.assertEqual(se.github_slug('Overview', seen), 'overview')
        self.assertEqual(se.github_slug('Overview', seen), 'overview-1')

    def test_extract_sections_splits_headings_and_collapses_sign_pages(self):
        with tempfile.TemporaryDirectory() as tmp:
            docs = Path(tmp)
            (docs / 'ca-mutcd').mkdir(parents=True)
            (docs / 'ca-mutcd/2b.md').write_text(
                '---\n'
                'title: CA MUTCD Chapter 2B\n'
                'description: Regulatory signs.\n'
                '---\n\n'
                'Introductory chapter guidance covering regulatory sign applications on public roadways.\n\n'
                '## 2B.04 STOP Sign (R1-1)\n\n'
                'The STOP sign shall be an octagon with a white legend and border on a red background.\n\n'
                '## 2B.05 YIELD Sign (R1-2)\n\n'
                'The YIELD sign assigns right-of-way to traffic on certain approaches.\n',
                encoding='utf-8',
            )
            (docs / 'signs').mkdir()
            (docs / 'signs/r1-1.md').write_text(
                '---\n'
                'title: R1-1 STOP Sign\n'
                'description: Standard octagonal stop sign.\n'
                '---\n\n'
                '## Official sign layout\n\nOctagonal red sign.\n\n'
                '## Governing sections\n\nSection 2B.04.\n',
                encoding='utf-8',
            )
            (docs / 'search').mkdir()
            (docs / 'search/index.md').write_text(
                '---\ntitle: Search\npagefind: false\n---\nForm.\n',
                encoding='utf-8',
            )

            sections = se.extract_sections(docs)
            urls = [row['u'] for row in sections]
            self.assertIn('/ca-mutcd/2b/', urls)
            self.assertIn('/ca-mutcd/2b/#2b04-stop-sign-r1-1', urls)
            self.assertIn('/ca-mutcd/2b/#2b05-yield-sign-r1-2', urls)
            self.assertIn('/signs/r1-1/', urls)
            self.assertFalse(any(u.startswith('/signs/r1-1/#') for u in urls))
            self.assertFalse(any(u.startswith('/search/') for u in urls))

    def test_int8_base64_quantization_preserves_cosine_similarity(self):
        vec = [math.sin(i * 0.37) for i in range(se.DIMS)]
        norm = math.sqrt(sum(x * x for x in vec))
        unit = [x / norm for x in vec]
        scale, b64 = se.encode_int8_base64(unit)
        raw = base64.b64decode(b64)
        self.assertEqual(len(raw), se.DIMS)
        qvals = struct.unpack(f'{se.DIMS}b', raw)
        reconstructed = [q * scale for q in qvals]
        rec_norm = math.sqrt(sum(x * x for x in reconstructed))
        cos = sum(a * b for a, b in zip(unit, reconstructed)) / rec_norm
        self.assertGreater(cos, 0.999)

    def test_committed_embeddings_artifact_validates(self):
        artifact = ROOT / 'public/data/search-embeddings.json'
        if not artifact.is_file():
            self.skipTest('public/data/search-embeddings.json not built yet')
        count, size = se.verify_artifact(artifact)
        self.assertGreater(count, 1000)
        self.assertLess(size, 25_000_000)


if __name__ == '__main__':
    unittest.main()
