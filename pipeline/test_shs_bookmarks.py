"""Regression checks for source-edition proof and non-destructive SHS imports."""
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import unittest
from shs_bookmarks import REVIEWED_PAGES, REVIEWED_SHA256, code_pages, merge_selected_records


class Page:
    def __init__(self,text):
        self.text = text
    def get_text(self):
        return self.text


class Document:
    def __init__(self,bookmarks,texts=None):
        self.bookmarks = bookmarks
        self.texts = texts or {}
    def get_toc(self):
        return self.bookmarks
    def __len__(self):
        return 776
    def __getitem__(self,index):
        return Page(self.texts.get(index+1,''))


class SHSBookmarks(unittest.TestCase):
    def reviewed(self):
        return Document([[1,expected,page] for page,(expected,_,_,_) in REVIEWED_PAGES.items()],
                        {page:caption+'\n'+sheet for page,(_,_,caption,sheet) in REVIEWED_PAGES.items()})

    def test_exact_edition_preserves_four_distinct_sheets(self):
        self.assertEqual(code_pages(self.reviewed(),REVIEWED_SHA256), {
            'R3-12':122,'R3-12e':127,'R6-1, Sheet 1 of 2':241,'R6-1, Sheet 2 of 2':242})

    def test_changed_edition_cannot_reuse_reviewed_overrides(self):
        with self.assertRaisesRegex(ValueError,'Unreviewed duplicate'):
            code_pages(self.reviewed(),'0'*64)

    def test_any_unreviewed_duplicate_fails(self):
        with self.assertRaisesRegex(ValueError,'Unreviewed duplicate.*22 and 23'):
            code_pages(Document([[1,'R1-1',22],[1,'R1-1',23]]),'unreviewed')

    def test_caption_or_sheet_proof_must_match(self):
        doc = self.reviewed()
        doc.texts[127] = 'R3-12\n2-99'
        with self.assertRaisesRegex(ValueError,'proof differs.*127'):
            code_pages(doc,REVIEWED_SHA256)

    def test_missing_reviewed_bookmark_fails(self):
        doc = self.reviewed()
        doc.bookmarks.pop()
        with self.assertRaisesRegex(ValueError,'incomplete'):
            code_pages(doc,REVIEWED_SHA256)

    def test_invalid_page_fails(self):
        with self.assertRaisesRegex(ValueError,'invalid PDF page'):
            code_pages(Document([[1,'R1-1',0]]),'unreviewed')

    def test_selected_import_keeps_unrelated_records_and_order(self):
        old = [dict(code='A',pdf_page=1,source='reviewed'),dict(code='Wrong',pdf_page=3,source='reviewed'),
               dict(code='Other source',pdf_page=2,source='other'),dict(code='Later',pdf_page=5,source='reviewed')]
        before = deepcopy(old)
        new = [dict(code='Restored',pdf_page=2,source='reviewed'),dict(code='Corrected',pdf_page=3,source='reviewed')]
        out = merge_selected_records(old,new,'reviewed',{2,3})
        self.assertEqual([row['code'] for row in out],['A','Restored','Corrected','Other source','Later'])
        self.assertEqual(old,before)
        self.assertIs(out[0],old[0])
        self.assertIs(out[3],old[2])
        self.assertIs(out[4],old[3])
        self.assertEqual(merge_selected_records(out,new,'reviewed',{2,3}),out)

    def test_incomplete_selected_import_fails(self):
        with self.assertRaisesRegex(ValueError,'one record per requested page'):
            merge_selected_records([],[], 'reviewed',{122,127})

    def test_published_records_keep_the_reviewed_code_face_and_page_assignments(self):
        root = Path(__file__).resolve().parents[1]
        raw = {row['pdf_page']:row for row in json.loads((root/'data/signs/shs.json').read_text())}
        for number,(_,corrected,caption,sheet) in REVIEWED_PAGES.items():
            self.assertEqual(raw[number]['code'],corrected)
            self.assertEqual(raw[number]['printed_code'],caption)
            self.assertEqual(raw[number]['page_label'],sheet)
            self.assertEqual(raw[number]['source_sha256'],REVIEWED_SHA256)
        signs = {row['code']:row for row in json.loads((root/'data/signs/signs.json').read_text())}
        for code,pages in [('R3-12',[122]),('R3-12e',[127]),('R6-1',[241,242])]:
            row = signs[code]
            self.assertEqual(row['pdf_pages'],pages)
            self.assertEqual([row['svg'],*row['sheets']],[raw[number]['svg'] for number in pages])
            page = (root/'src/content/docs/signs'/(row['slug']+'.md')).read_text()
            for number in pages:
                self.assertIn(raw[number]['svg'],page)
                self.assertIn('#page='+str(number),page)
        self.assertEqual(signs['R6-1']['sheet_codes'],['R6-1R','R6-1L'])
        reviewed_assets = {
            'R3-12.svg':'dc06b088c56b5ef1f442de39f57b37f8a4630cfbea38f61fa92c9f40fed7988a',
            'R3-12e.svg':'8dba98776a9c2ce287c158f63b4439b473193d1cd606951d395b5d85d2b8949a',
            'R6-1__Sheet_1_of_2.svg':'ae484ab081f8d645eac18146463bc99824daf99f5e2653c18beaab2b437423bf',
            'R6-1__Sheet_2_of_2.svg':'96d67b86afbb304f3282f37ffec88d9ad1c4ec24c19c4d2a5d4245013c8bbaa7',
        }
        for name,digest in reviewed_assets.items():
            self.assertEqual(sha256((root/'public/signs'/name).read_bytes()).hexdigest(),digest)


if __name__=='__main__':
    unittest.main()
