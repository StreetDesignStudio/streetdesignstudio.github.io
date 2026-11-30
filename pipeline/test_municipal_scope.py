"""Scope/title regressions with the real reader and index in a temporary tree.
No image rendering, network downloads, archive edits, or full Astro build.
"""
from copy import deepcopy
from contextlib import redirect_stdout
import hashlib
import io
import json
import os
from pathlib import Path
import re
import tempfile
import unittest
from unittest.mock import patch
import municipal_scope as scope


class MunicipalScope(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.records = {row['key']: row for row in scope.source_records()}

    def test_complete_source_edition_review(self):
        self.assertEqual(set(self.records), set(scope.policy()['publications']))
        self.assertEqual(sum(row['pages'] for row in self.records.values()), 4311)
        self.assertEqual(sum(len(scope.selection(row)) for row in self.records.values()), 2386)
        self.assertEqual(len(scope.active_records()), 126)

    def test_standalone_heavy_civil_publications_excluded(self):
        for key in ('11d91516e633', 'f6bc2bd86332', '435d977806a1', '361bf1ac12f4', '46a42838084b'):
            self.assertEqual(scope.selection(self.records[key]), [])

    def test_riverside_streets_retained_sewers_and_culverts_excluded(self):
        pages = set(scope.selection(self.records['a796eca97cad']))
        self.assertTrue({85, 110, 115, 178, 182, 200, 204, 221} <= pages)
        self.assertTrue(pages.isdisjoint({1, 119, 145, 176, 183, 188, 189, 193, 199, 225, 226}))

    def test_escondido_verified_titles_and_original_page_numbers(self):
        row = self.records['ec8fba7d27e3']
        pages = scope.selection(row)
        self.assertEqual(len(pages), 54)
        self.assertTrue({47, 52, 53, 67, 70, 74, 75, 78, 80, 83} <= set(pages))
        self.assertTrue(set(pages).isdisjoint({1, 2, 28, 33, 38, 43, 44, 45, 46, 69, 81, 84, 95, 114}))
        expected = {47:'Figure 3 · Street structural section', 52:'Figure 8 · Alley',
                    67:'Figure 24 · High-visibility crosswalks', 70:'E-1-E · Ornamental street light',
                    75:'G-4-E · Permanent roadway repair'}
        for page,title in expected.items():
            self.assertEqual(scope.page_title(row, page), title)

    def test_active_titles_complete_without_ocr_placeholders(self):
        junk = re.compile(r'(?i)(?:blank page|untitled|layout\d|model\d|\.pdf|\.tmp|\bshall\b|\bmust\b|^page \d|^city of|^county of)')
        for row in scope.active_records():
            titles = scope.policy()['publications'][row['key']]['title_overrides']
            self.assertEqual(set(titles), {str(n) for n in row['active_pages']})
            for number,title,_ in scope.active_sheets(row):
                with self.subTest(publication=row['key'], page=number):
                    self.assertTrue(4 <= len(title) <= 110, title)
                    self.assertFalse(junk.search(title), title)
                    self.assertNotEqual(title, title.upper(), title)

    def test_changed_or_unknown_pdf_requires_review(self):
        changed = {**self.records['ec8fba7d27e3'], 'sha256':'0'*64}
        with self.assertRaisesRegex(ValueError, 'stale'):
            scope.selection(changed)
        with self.assertRaisesRegex(ValueError, 'review required'):
            scope.selection({**changed, 'key':'not-reviewed'})

    def test_invalid_ranges_rejected(self):
        review = deepcopy(scope.policy())
        review['publications']['ec8fba7d27e3']['include'] = [[6,27],[27,30]]
        with patch.object(scope, 'policy', return_value=review):
            with self.assertRaisesRegex(ValueError, 'overlap'):
                scope.selection(self.records['ec8fba7d27e3'])

    def test_source_metadata_preserved(self):
        before = json.dumps(scope.source_records(), sort_keys=True)
        rows = scope.active_records()
        self.assertEqual(json.dumps(scope.source_records(), sort_keys=True), before)
        for row in rows:
            original = self.records[row['key']]
            for field in ('sha256','pages','labels','texts','source'):
                self.assertEqual(row[field], original[field])

    def test_stale_aliases_cannot_reintroduce_excluded_sheets(self):
        self.assertTrue(scope.is_active_url('/regions/city-of-riverside/a796eca97cad/#p-85'))
        self.assertFalse(scope.is_active_url('/regions/city-of-riverside/a796eca97cad/#p-188'))
        self.assertFalse(scope.is_active_url('/regions/city-of-san-bernardino/11d91516e633/'))
        self.assertTrue(scope.is_active_url('/regions/city-of-riverside/'))
        self.assertTrue(scope.is_active_url('/ca-mutcd/3b/'))

    def test_review_accounts_for_every_source_page(self):
        rows = list(scope.review_rows())
        self.assertEqual(len(rows), 4311)
        self.assertEqual(sum(row['decision']=='excluded' for row in rows), 1925)
        self.assertEqual(len({(row['publication_key'],row['pdf_page']) for row in rows}), 4311)
        self.assertEqual(len(scope.counts()), 23)

    def test_printed_citation_scope_preserves_archive_and_active_rules(self):
        import printed_citations as citations
        file = scope.ROOT/'data/reference/printed-urls-regional.json'
        before = file.read_bytes()
        archived = citations.reviewed_rules('regional')
        active = citations.active_rules('regional')
        self.assertEqual((len(archived), len(active)), (23, 21))
        excluded = [row for row in archived if row not in active]
        self.assertEqual({row['source'].split('#')[1] for row in excluded}, {'page=10','page=16'})
        record = self.records['a796eca97cad']
        selected = set(scope.selection(record))
        for row in excluded:
            self.assertEqual(row['source'].split('#')[0], record['source'])
            pattern = re.compile(citations.spelling(row['match']), re.S)
            pages = {number for number,text in enumerate(record['texts'],1) if pattern.search(text)}
            self.assertTrue(pages)
            self.assertTrue(pages.isdisjoint(selected))
        for name in ('guides','mobility'):
            self.assertEqual(citations.active_rules(name), citations.reviewed_rules(name))
        self.assertEqual(file.read_bytes(), before)

    def test_printed_citation_exclusions_require_exact_source_proof(self):
        import printed_citations as citations
        rule = citations.reviewed_rules('regional')[0]
        unknown_source = 'https://example.invalid/unreviewed.pdf#page=10'
        variants = [
            {**rule, 'source':unknown_source},
            {**rule, 'source':rule['source'].split('#')[0]+'#page=188'},
            {**rule, 'source':rule['source'].split('#')[0]+'#page=85'},
            {**rule, 'match':'https://example.invalid/missing-correction'},
        ]
        for row in variants:
            with self.subTest(rule=row), patch.object(citations,'reviewed_rules',return_value=[row]):
                self.assertEqual(citations.active_rules('regional'), [row])
        # Even a proven excluded-page citation remains mandatory if its same
        # spelling occurs on any selected page elsewhere in the source archive.
        record = deepcopy(self.records['a796eca97cad'])
        record['texts'][84] += '\n'+rule['match']+'\n'
        with patch.object(citations,'reviewed_rules',return_value=[rule]), patch.object(scope,'source_records',return_value=[record]):
            self.assertEqual(citations.active_rules('regional'), [rule])

    def test_printed_citation_gates_still_reject_missing_or_inactive_citations(self):
        import printed_citations as citations
        import check_printed_citations as citation_check
        directories = {'regional':('regions',)}
        with tempfile.TemporaryDirectory(prefix='street-design-citations-') as temporary:
            root = Path(temporary)
            with patch.object(citations,'DIRECTORIES',directories), patch.object(citation_check,'DIRECTORIES',directories):
                with self.assertRaisesRegex(ValueError,'Printed citation absent from regional source'):
                    citations.repair(root)
                with self.assertRaisesRegex(ValueError,'Missing published citations'):
                    citation_check.check(root)
                excluded = citations.reviewed_rules('regional')[0]
                marker = hashlib.sha256(excluded['match'].encode()).hexdigest()[:12]
                (root/'leaked.html').write_text(f'<a data-printed-ref="{marker}">Excluded citation</a>')
                with self.assertRaisesRegex(ValueError,'Inactive or unreviewed published citation'):
                    citation_check.check(root)

    def test_real_reader_and_search_share_scope_and_titles(self):
        import regional_reader
        import search_catalog
        import printed_citations as citations
        import check_printed_citations as citation_check
        previous = Path.cwd()
        archive = scope.ROOT/'data/reference/regional/catalog.json.gz'
        digest = hashlib.sha256(archive.read_bytes()).hexdigest()
        with tempfile.TemporaryDirectory(prefix='street-design-scope-') as temporary:
            temp = Path(temporary)
            (temp/'data').symlink_to(scope.ROOT/'data', target_is_directory=True)
            (temp/'public/data').mkdir(parents=True)
            docs = temp/'docs'
            (docs/'details').mkdir(parents=True)
            (docs/'details/index.md').write_text('---\ntitle: Drawings\n---\n<option value="FHWA">FHWA</option>')
            lookup,details = {},[]
            try:
                os.chdir(temp)
                with patch.object(regional_reader,'prepare',return_value=scope.active_records()), patch.object(regional_reader,'thumb',return_value=''):
                    regional_reader.build(docs,lookup,details)
                directories = {'regional':('regions',)}
                with patch.object(citations,'DIRECTORIES',directories), patch.object(citation_check,'DIRECTORIES',directories):
                    repaired = citations.repair(docs,details)
                    self.assertEqual({match for name,match in repaired}, {row['match'] for row in citations.active_rules('regional')})
                    rendered = temp/'rendered-citations'
                    for page in docs.rglob('*.md'):
                        body = page.read_text()
                        if 'data-printed-ref=' not in body:continue
                        output = rendered/page.relative_to(docs).with_suffix('.html')
                        output.parent.mkdir(parents=True,exist_ok=True)
                        output.write_text(body)
                    with redirect_stdout(io.StringIO()) as audit:
                        citation_check.check(rendered)
                    self.assertIn('21 reviewed citation spellings',audit.getvalue())
                riverside = (docs/'regions/city-of-riverside/a796eca97cad/index.md').read_text()
                self.assertIn('id="p-85"',riverside)
                self.assertIn('id="p-200"',riverside)
                self.assertNotIn('id="p-188"',riverside)
                self.assertNotIn('Precase Concrete Sewer Manhole',riverside)
                escondido = (docs/'regions/escondido/ec8fba7d27e3/index.md').read_text()
                title = 'Figure 3 · Street structural section'
                self.assertIn('data-sheet-title="'+title+'" data-pdf-page="47"',escondido)
                self.assertIn('data-label="'+title+' · PDF page 47"',escondido)
                self.assertIn('<h2>'+title+' · PDF page 47</h2>',escondido)
                self.assertNotIn('id="p-95"',escondido)
                self.assertNotIn('Blank page',escondido)
                self.assertEqual(len(details),126)
                self.assertEqual(next(d['sheets'] for d in details if 'ec8fba7d27e3' in d['url']),54)
                self.assertTrue(all(scope.is_active_url(url) for entries in lookup.values() for _,url in entries))
                lookup['old sewer alias'] = [['Old sewer sheet','/regions/city-of-riverside/a796eca97cad/#p-188']]
                search_catalog.build(docs,lookup,details)
                catalog = json.loads((temp/'public/data/search-catalog.json').read_text())
                self.assertFalse(any(row[0].endswith('/a796eca97cad/#p-188') for row in catalog))
                self.assertTrue(any(row[0].endswith('/ec8fba7d27e3/#p-47') and title in row[1] for row in catalog))
                excluded = docs/'regions/city-of-san-bernardino/11d91516e633/index.md'
                excluded.parent.mkdir(parents=True)
                excluded.write_text('---\ntitle: Old culvert\n---\nArchived source, not active guidance')
                with self.assertRaisesRegex(ValueError,'Excluded municipal publication'):
                    search_catalog.build(docs,lookup,details)
            finally:
                os.chdir(previous)
        self.assertEqual(hashlib.sha256(archive.read_bytes()).hexdigest(),digest)


if __name__=='__main__':
    unittest.main()
