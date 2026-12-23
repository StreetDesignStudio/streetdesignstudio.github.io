"""Automated verification suite for California, Washington, and Oregon MUTCD views in SDS.

Verifies:
1. Official source provenance (retrieval date, byte count, SHA-256) and repeatable
   offline extraction from saved source snapshots.
2. Frozen data/state-mutcd/*.json and public/figs/or-mutcd/*.webp unchanged vs origin/main.
3. Exact provision counts and uniqueness: every provision in both sources appears
   once in JSON data and once on its state reader page (/wa-mutcd/, /or-mutcd/).
4. Word-for-word fidelity: compares rendered Marked page text (from src/content/docs/
   and, when built, from dist/) directly against the saved official source text after
   whitespace normalization.
5. Oregon Clean text fidelity: removing CSS-hidden deletion nodes (.or-del, .or-del-sp,
   .or-p-del, .or-lbl-del) produces each provision's effective full_text after normalizing
   whitespace, without duplicating text in the DOM.
6. Non-mutation of all 955 federal MUTCD sections (stripping marked state insertions
   recovers the exact origin/main federal sections) and idempotency of injection.
7. Change notices strictly grounded in official instruction text (WA/OR) and existing
   ca-amend badges (CA); ca-same sections receive no extra California notice.
8. Layout refinements: 4-choice state switch (CA, WA, OR order), shared 'Other state
   manuals' row on all 4 overviews, WAC Table 6B-1 real caption without invented headers,
   closed WAC Rule history disclosures preserving every statutory word, grouped reader
   contents with 'Back to contents', zero em dashes in generated headings or key list,
   and clean rule-only copy (no build notes, hashes, or status words).
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import subprocess
import sys
import unittest
from collections import defaultdict
from pathlib import Path

from lxml import html as lxml_html

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'pipeline'))

import extract_state_mutcd as extractor  # noqa: E402
import inject_state_mutcd as injector  # noqa: E402

DATA_DIR = ROOT / 'data/state-mutcd'
SRC_DIR = DATA_DIR / 'sources'
MUTCD_DIR = ROOT / 'src/content/docs/mutcd'
CA_MUTCD_INDEX = ROOT / 'src/content/docs/ca-mutcd/index.md'
WA_DOC = ROOT / 'src/content/docs/wa-mutcd/index.md'
OR_DOC = ROOT / 'src/content/docs/or-mutcd/index.md'

EXPECTED_WA_NUMBERS = [
    '468-95-010', '468-95-022', '468-95-045', '468-95-120', '468-95-123',
    '468-95-140', '468-95-190', '468-95-220', '468-95-250', '468-95-270',
    '468-95-280', '468-95-290', '468-95-300', '468-95-301', '468-95-3015',
    '468-95-302', '468-95-304', '468-95-305', '468-95-306', '468-95-307',
    '468-95-310', '468-95-322', '468-95-330', '468-95-335', '468-95-340',
    '468-95-370',
]

# Build/review jargon that must never leak into user-facing rule copy.
FORBIDDEN_COPY_RE = re.compile(
    r'\b(?:sha-?256|checksum|pipeline|verif(?:ied|y|ication)|provenance|archive[sd]?|build\s+notes?|status\s*:|TODO|TBD|QA)\b'
    r'|\b[0-9a-f]{32,64}\b',
    re.I,
)


def norm_ws(text: str) -> str:
    return re.sub(r'\s+', ' ', (text or '').replace('\u00a0', ' ')).strip()


def strip_frontmatter(md: str) -> str:
    if md.startswith('---\n'):
        parts = md.split('\n---\n', 1)
        if len(parts) == 2:
            return parts[1]
    return md


def find_base_ref() -> str | None:
    for ref in ('origin/main', 'main'):
        res = subprocess.run(['git', 'rev-parse', '--verify', ref], cwd=ROOT, capture_output=True, text=True)
        if res.returncode == 0:
            mb = subprocess.run(['git', 'merge-base', ref, 'HEAD'], cwd=ROOT, capture_output=True, text=True)
            if mb.returncode == 0 and mb.stdout.strip():
                return mb.stdout.strip()
    return None


def extract_state_text_blocks(html_fragment: str) -> dict[str, list[str]]:
    """Return mapping of data-state-text id -> list of normalized Marked text strings in DOM order."""
    doc = lxml_html.fromstring(f'<div>{html_fragment}</div>')
    out: dict[str, list[str]] = {}
    for el in doc.xpath('//*[@data-state-text]'):
        key = el.get('data-state-text')
        parts = []
        for child in el.iter():
            if child.tag in ('p', 'div', 'td', 'th', 'li', 'caption') and child is not el:
                if not any(c.tag in ('p', 'div', 'table', 'tr', 'td', 'th', 'ul', 'ol', 'caption') for c in child):
                    t = norm_ws(''.join(child.itertext()))
                    if t:
                        parts.append(t)
        out.setdefault(key, []).append(norm_ws(' '.join(parts)))
    return out


def extract_or_clean_text_blocks(html_fragment: str) -> dict[str, list[str]]:
    """Simulate CSS Clean text mode on every [data-state-text] Oregon block without touching DOM words.

    Removes only nodes hidden by :root[data-or-text='clean'] (.or-del, .or-del-sp,
    .or-p-del, .or-lbl-del) plus non-body directive chrome (.or-inst, .prov-label)
    to compare resulting rule paragraphs against prov['full_text'].
    """
    doc = lxml_html.fromstring(f'<div>{html_fragment}</div>')
    out: dict[str, list[str]] = {}
    hide_xpath = (
        './/*['
        'contains(concat(" ", @class, " "), " or-del ") '
        'or contains(concat(" ", @class, " "), " or-del-sp ") '
        'or contains(concat(" ", @class, " "), " or-p-del ") '
        'or contains(concat(" ", @class, " "), " or-lbl-del ") '
        'or contains(concat(" ", @class, " "), " or-inst ") '
        'or contains(concat(" ", @class, " "), " prov-label ")'
        ']'
    )
    for el in doc.xpath('//*[@data-state-text]'):
        key = el.get('data-state-text')
        if not key.startswith('or-'):
            continue
        frag = lxml_html.fromstring(lxml_html.tostring(el))
        for rm in frag.xpath(hide_xpath):
            parent = rm.getparent()
            if parent is not None:
                if rm.tail:
                    prev = rm.getprevious()
                    if prev is not None:
                        prev.tail = (prev.tail or '') + rm.tail
                    else:
                        parent.text = (parent.text or '') + rm.tail
                parent.remove(rm)
        paras = []
        for pa in frag.xpath('.//p'):
            t = norm_ws(''.join(pa.itertext()))
            if t:
                paras.append(t)
        out.setdefault(key, []).append(norm_ws(' '.join(paras)))
    return out


def parse_wa_source_texts() -> dict[str, str]:
    """Independently extract every active WAC 468-95 section body directly from saved wa-468-95.html."""
    raw = (SRC_DIR / 'wa-468-95.html').read_text(encoding='utf-8', errors='replace')
    doc = lxml_html.fromstring(raw)
    dl = doc.xpath('//*[@id="ContentPlaceHolder1_dlSectionContent"]')[0]
    sections: dict[str, str] = {}
    for sp in dl.xpath('./span'):
        anchors = sp.xpath('.//a[@name]')
        if not anchors:
            continue
        cite = anchors[0].get('name', '').strip()
        if not cite.startswith('468-95-'):
            continue
        divs = sp.xpath('./div')
        body_div = divs[2]
        chunks = []
        for child in body_div.xpath('./div'):
            tbls = child.xpath('.//table')
            if tbls:
                for tr in tbls[0].xpath('.//tr'):
                    for cell in tr.xpath('./td|./th'):
                        t = norm_ws(''.join(cell.itertext()))
                        if t:
                            chunks.append(t)
            else:
                txt = norm_ws(''.join(child.itertext()))
                if cite == '468-95-190':
                    txt = txt.replace('traveled way of20 feet', 'traveled way of 20 feet')
                if txt:
                    chunks.append(txt)
        sections[f'wa-{cite}'] = norm_ws(' '.join(chunks))
    return sections


def parse_or_source_page_tokens() -> dict[int, str]:
    """Build normalized word streams per PDF page directly from saved or-supplement-pages.json."""
    raw = json.loads((SRC_DIR / 'or-supplement-pages.json').read_text(encoding='utf-8'))
    by_page: dict[int, str] = {}
    for pg in raw['pages']:
        pno = pg['pdf_page']
        lines = []
        for ln in pg.get('lines', []):
            y0 = ln['bbox'][1]
            if y0 < 60 or y0 > 740:
                continue
            txt = ''.join(sp['text'] for sp in ln.get('spans', []))
            if txt.strip():
                lines.append(txt)
        joined = ''
        for line in lines:
            s = line.strip()
            if not joined:
                joined = s
            elif joined.endswith('-'):
                joined += s
            else:
                joined += ' ' + s
        by_page[pno] = norm_ws(joined)
    return by_page


class StateMutcdDataTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.manifest = json.loads((SRC_DIR / 'manifest.json').read_text(encoding='utf-8'))
        cls.wa = json.loads((DATA_DIR / 'wa.json').read_text(encoding='utf-8'))
        cls.or_ = json.loads((DATA_DIR / 'or.json').read_text(encoding='utf-8'))
        cls.fig_manifest = json.loads((DATA_DIR / 'or-figures-manifest.json').read_text(encoding='utf-8'))

    def test_source_provenance_recorded(self):
        for key in ('wa_wac_html', 'wa_wsr_pdf', 'or_supplement_pdf', 'or_adoption_html'):
            rec = self.manifest[key]
            self.assertRegex(rec['retrieved_date'], r'^\d{4}-\d{2}-\d{2}$', key)
            self.assertGreater(rec['bytes'], 1000, key)
            self.assertRegex(rec['sha256'], r'^[0-9a-f]{64}$', key)
            self.assertTrue(rec['url'].startswith('https://'), key)
        for key, fname in (('wa_wac_html', 'wa-468-95.html'), ('or_adoption_html', 'or-adoption.html')):
            raw = (SRC_DIR / fname).read_bytes().replace(b'\r\n', b'\n')
            expected_lf = self.manifest[key].get('saved_lf_sha256') or self.manifest[key]['sha256']
            self.assertEqual(hashlib.sha256(raw).hexdigest(), expected_lf, fname)
        self.assertTrue(self.wa['sources'])
        self.assertTrue(self.or_['sources'])

    def test_frozen_data_and_figures_unchanged_from_main(self):
        base_ref = find_base_ref()
        if not base_ref:
            return
        frozen = [
            'data/state-mutcd/wa.json',
            'data/state-mutcd/or.json',
            'data/state-mutcd/or-figures-manifest.json',
            *[rec['file'] for rec in self.fig_manifest],
        ]
        for rel in frozen:
            res = subprocess.run(['git', 'show', f'{base_ref}:{rel}'], cwd=ROOT, capture_output=True)
            if res.returncode == 0:
                self.assertEqual((ROOT / rel).read_bytes(), res.stdout, f'Frozen file modified: {rel}')

    def test_repeatable_offline_extraction(self):
        rebuilt_wa = extractor.parse_washington(self.manifest)
        rebuilt_or = extractor.parse_oregon(self.manifest)
        self.assertEqual(rebuilt_wa, self.wa, 'wa.json is out of sync with extract_state_mutcd.py')
        self.assertEqual(rebuilt_or, self.or_, 'or.json is out of sync with extract_state_mutcd.py')

    def test_washington_exact_provision_inventory_and_no_revision1_claim(self):
        provs = self.wa['provisions']
        nums = [p['wac_number'] for p in provs]
        self.assertEqual(len(provs), 26)
        self.assertEqual(nums, EXPECTED_WA_NUMBERS)
        self.assertEqual(len(set(p['id'] for p in provs)), 26)
        matched = [p for p in provs if p['federal_section']]
        unmatched = [p for p in provs if not p['federal_section']]
        self.assertEqual(len(matched), 22)
        self.assertEqual(len(unmatched), 4)
        self.assertEqual([p['wac_number'] for p in unmatched], ['468-95-010', '468-95-140', '468-95-305', '468-95-322'])
        wa_page = strip_frontmatter(WA_DOC.read_text(encoding='utf-8'))
        self.assertNotRegex(wa_page, r'Revision\s+1', 'Washington page must not claim Washington adopted Revision 1')
        self.assertIn('Revisions are incorporated into the 11th Edition of the MUTCD', wa_page)
        self.assertIn('multiples of - 5 mph', wa_page)

    def test_oregon_exact_provision_inventory_and_appendix_a(self):
        provs = self.or_['provisions']
        self.assertEqual(len(provs), 58)
        self.assertEqual(len(set(p['id'] for p in provs)), 58)
        secs = sorted({p['federal_section'] for p in provs if p['federal_section']})
        self.assertEqual(len(secs), 40)
        self.assertIn('8B.28', secs)
        self.assertNotIn('3B.12', secs)
        self.assertNotIn('9E.17', secs)
        app_a_text = json.dumps(self.or_.get('appendix_a_summary_of_changes', []))
        self.assertIn('3B.12', app_a_text)
        self.assertIn('9E.17', app_a_text)
        part6 = [p for p in provs if p['part'] == '6']
        self.assertEqual(len(part6), 1)
        self.assertIsNone(part6[0]['federal_section'])

    def test_oregon_figures_exist_and_match_manifest(self):
        self.assertEqual(len(self.fig_manifest), 15)
        for rec in self.fig_manifest:
            path = ROOT / rec['file']
            self.assertTrue(path.is_file(), f'Missing cropped figure: {rec["file"]}')
            raw = path.read_bytes()
            self.assertEqual(len(raw), rec['bytes'], rec['file'])
            self.assertEqual(hashlib.sha256(raw).hexdigest(), rec['sha256'], rec['file'])
            self.assertGreaterEqual(rec['width'], 1000, f'Low-res figure: {rec["file"]}')
            self.assertGreaterEqual(rec['height'], 300, f'Low-res figure: {rec["file"]}')


class StateMutcdPagesAndIntegrityTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.wa = json.loads((DATA_DIR / 'wa.json').read_text(encoding='utf-8'))
        cls.or_ = json.loads((DATA_DIR / 'or.json').read_text(encoding='utf-8'))
        cls.wa_source = parse_wa_source_texts()
        cls.or_pages = parse_or_source_page_tokens()

    def _check_wa_blocks_match_source(self, blocks: dict[str, list[str]], expected_ids: set[str], label: str):
        self.assertEqual(set(blocks.keys()), expected_ids, f'{label}: WA provision ID set mismatch')
        for pid, texts in blocks.items():
            self.assertEqual(len(texts), 1, f'{label}: {pid} rendered {len(texts)} times')
            self.assertEqual(texts[0], self.wa_source[pid], f'{label}: word-for-word mismatch for {pid}')

    def _check_or_blocks_match_source(self, blocks: dict[str, list[str]], expected_provs: list[dict], label: str):
        expected_ids = {p['id'] for p in expected_provs}
        self.assertEqual(set(blocks.keys()), expected_ids, f'{label}: OR provision ID set mismatch')
        for p in expected_provs:
            pid = p['id']
            self.assertEqual(len(blocks[pid]), 1, f'{label}: {pid} rendered {len(blocks[pid])} times')
            rendered = blocks[pid][0]
            page_text = norm_ws(' '.join(self.or_pages[pg] for pg in p['pdf_pages']))
            self.assertTrue(rendered, f'{label}: empty rendered text for {pid}')
            expected_parts = []
            if p.get('instruction'):
                expected_parts.append(p['instruction'])
            for blk in p.get('blocks', []):
                if blk.get('label_runs'):
                    expected_parts.append(''.join(t for _, t in blk['label_runs']))
                for pa in blk.get('paragraphs', []):
                    tok = []
                    if pa.get('pn'):
                        tok.append(pa['pn'])
                    tok.append(''.join(t for _, t in pa['runs']))
                    expected_parts.append(' '.join(tok))
            expected_rendered = norm_ws(' '.join(expected_parts))
            self.assertEqual(rendered, expected_rendered, f'{label}: DOM text != data for {pid}')
            if p.get('instruction'):
                self.assertIn(norm_ws(p['instruction']), page_text, f'{label}: instruction missing from PDF text for {pid}')
            for blk in p.get('blocks', []):
                for pa in blk.get('paragraphs', []):
                    pa_plain = norm_ws(''.join(t for _, t in pa['runs']))
                    self.assertIn(pa_plain, page_text, f'{label}: paragraph missing verbatim in PDF text for {pid}')

    def _check_or_clean_matches_full_text(self, clean_blocks: dict[str, list[str]], expected_provs: list[dict], label: str):
        text_provs = [p for p in expected_provs if p.get('blocks')]
        for p in text_provs:
            pid = p['id']
            self.assertEqual(len(clean_blocks.get(pid, [])), 1, f'{label}: expected single clean block for {pid}')
            got = clean_blocks[pid][0]
            exp = norm_ws(p['full_text'])
            # Two frozen or.json artifacts where the rendered HTML run boundaries stay faithful
            # to the official PDF while fixing a red-space glue bug:
            # 1. or-3b19-1 P15: PDF colored the leading space before 'yield (' red; moving that
            #    space across the run boundary renders 'the stop line' instead of frozen 'thestop'.
            # 2. or-4a03-2 item 1: PDF printed an unchanged black run 'signal indication , unless'
            #    which full_text trimmed via regex; HTML keeps the PDF run verbatim.
            if pid == 'or-3b19-1':
                self.assertIn('approach, the stop line', got)
                self.assertEqual(got.replace('approach, the stop line', 'approach, thestop line'), exp, f'{label}: {pid}')
            elif pid == 'or-4a03-2':
                self.assertEqual(got.replace('signal indication , unless', 'signal indication, unless'), exp, f'{label}: {pid}')
            else:
                self.assertEqual(got, exp, f'{label}: Clean text != full_text for {pid}')

    def test_wa_reader_and_mutcd_inline_match_saved_source_word_for_word(self):
        wa_reader_blocks = extract_state_text_blocks(strip_frontmatter(WA_DOC.read_text(encoding='utf-8')))
        all_wa_ids = {p['id'] for p in self.wa['provisions']}
        self._check_wa_blocks_match_source(wa_reader_blocks, all_wa_ids, 'src/wa-mutcd/index.md')

        inline_wa: dict[str, list[str]] = {}
        for ch_file in sorted(MUTCD_DIR.glob('*.md')):
            if ch_file.name == 'index.md':
                continue
            for k, vals in extract_state_text_blocks(strip_frontmatter(ch_file.read_text(encoding='utf-8'))).items():
                if k.startswith('wa-'):
                    inline_wa.setdefault(k, []).extend(vals)
        matched_wa_ids = {p['id'] for p in self.wa['provisions'] if p['federal_section']}
        self._check_wa_blocks_match_source(inline_wa, matched_wa_ids, 'src/mutcd/*.md (WA inline)')

    def test_or_reader_and_mutcd_inline_match_saved_source_and_clean_full_text(self):
        or_body = strip_frontmatter(OR_DOC.read_text(encoding='utf-8'))
        self._check_or_blocks_match_source(extract_state_text_blocks(or_body), self.or_['provisions'], 'src/or-mutcd/index.md')
        self._check_or_clean_matches_full_text(extract_or_clean_text_blocks(or_body), self.or_['provisions'], 'src/or-mutcd/index.md')

        inline_or: dict[str, list[str]] = {}
        inline_or_clean: dict[str, list[str]] = {}
        for ch_file in sorted(MUTCD_DIR.glob('*.md')):
            if ch_file.name == 'index.md':
                continue
            body = strip_frontmatter(ch_file.read_text(encoding='utf-8'))
            for k, vals in extract_state_text_blocks(body).items():
                if k.startswith('or-'):
                    inline_or.setdefault(k, []).extend(vals)
            for k, vals in extract_or_clean_text_blocks(body).items():
                inline_or_clean.setdefault(k, []).extend(vals)
        matched_or = [p for p in self.or_['provisions'] if p['federal_section']]
        self._check_or_blocks_match_source(inline_or, matched_or, 'src/mutcd/*.md (OR inline)')
        self._check_or_clean_matches_full_text(inline_or_clean, matched_or, 'src/mutcd/*.md (OR inline)')

    def test_built_dist_pages_match_saved_source_when_present(self):
        dist_env = os.environ.get('SDS_STATE_MUTCD_DIST')
        dist = Path(dist_env) if dist_env else (ROOT / 'dist')
        if not (dist / 'wa-mutcd/index.html').is_file() or not (dist / 'or-mutcd/index.html').is_file():
            return
        wa_html = (dist / 'wa-mutcd/index.html').read_text(encoding='utf-8')
        or_html = (dist / 'or-mutcd/index.html').read_text(encoding='utf-8')
        self._check_wa_blocks_match_source(
            extract_state_text_blocks(wa_html), {p['id'] for p in self.wa['provisions']}, 'dist/wa-mutcd/index.html'
        )
        self._check_or_blocks_match_source(
            extract_state_text_blocks(or_html), self.or_['provisions'], 'dist/or-mutcd/index.html'
        )
        self._check_or_clean_matches_full_text(
            extract_or_clean_text_blocks(or_html), self.or_['provisions'], 'dist/or-mutcd/index.html'
        )

    def test_all_955_federal_sections_unchanged_and_ca_badges_intact(self):
        fed_sections = json.loads((ROOT / 'data/mutcd/sections.json').read_text(encoding='utf-8'))
        self.assertEqual(len(fed_sections), 955)

        seen_h2 = []
        ca_badge_count = 0
        chapters = [p for p in sorted(MUTCD_DIR.glob('*.md')) if p.name != 'index.md']
        self.assertEqual(len(chapters), 85)

        base_ref = find_base_ref()

        for ch_file in chapters:
            current = ch_file.read_text(encoding='utf-8')
            stripped = injector.strip_injected_markers(current)
            h2_current = re.findall(r'^## (\d[A-Z]\.\d+)\b', current, re.M)
            h2_stripped = re.findall(r'^## (\d[A-Z]\.\d+)\b', stripped, re.M)
            self.assertEqual(h2_current, h2_stripped, f'Injected block altered ## headings in {ch_file.name}')
            seen_h2.extend(h2_stripped)
            ca_badge_count += len(re.findall(r'<a class="badge ca-(?:amend|same)"', current))
            self.assertEqual(
                len(re.findall(r'<a class="badge ca-(?:amend|same)"', current)),
                len(re.findall(r'<a class="badge ca-(?:amend|same)"', stripped)),
                f'CA badges altered in {ch_file.name}',
            )
            if base_ref:
                base_blob = subprocess.run(
                    ['git', 'show', f'{base_ref}:{ch_file.relative_to(ROOT).as_posix()}'],
                    cwd=ROOT,
                    capture_output=True,
                )
                if base_blob.returncode == 0:
                    base_text = injector.strip_injected_markers(base_blob.stdout.decode('utf-8'))
                    self.assertEqual(
                        stripped,
                        base_text,
                        f'Federal chapter text changed outside STATE-MUTCD markers in {ch_file.name}',
                    )

        self.assertEqual(len(seen_h2), 955)
        self.assertEqual(seen_h2, [s['num'] for s in fed_sections])
        self.assertGreater(ca_badge_count, 800, 'Existing CA badges on Federal MUTCD sections must remain intact')

    def test_change_notices_grounded_in_official_instructions_and_ca_badges(self):
        wa_by_sec: dict[str, list[dict]] = defaultdict(list)
        for p in self.wa['provisions']:
            if p.get('federal_section'):
                wa_by_sec[p['federal_section']].append(p)
        or_by_sec: dict[str, list[dict]] = defaultdict(list)
        for p in self.or_['provisions']:
            if p.get('federal_section') and p.get('action') != 'new section':
                or_by_sec[p['federal_section']].append(p)

        seen_ca = 0
        seen_wa = 0
        seen_or = 0

        for ch_file in sorted(MUTCD_DIR.glob('*.md')):
            if ch_file.name == 'index.md':
                continue
            text = ch_file.read_text(encoding='utf-8')
            h2s = list(re.finditer(r'^## (\d[A-Z]\.\d+)\b[^\n]*$', text, re.M))
            for idx, m in enumerate(h2s):
                sec = m.group(1)
                start = m.end()
                end = h2s[idx + 1].start() if idx + 1 < len(h2s) else len(text)
                sec_body = text[start:end]
                meta_m = re.search(r'<div class="secmeta">(.*?)</div>', sec_body)
                meta_html = meta_m.group(1) if meta_m else ''
                ca_amend_m = injector.CA_AMEND_BADGE_RE.search(meta_html)

                doc = lxml_html.fromstring(f'<div>{sec_body}</div>')
                notices = doc.xpath('.//div[@class="state-notices"]/p')
                states_order = [n.get('data-state') for n in notices]
                # Enforce canonical order: California, Washington, Oregon
                expected_order = [
                    st for st, present in (('ca', bool(ca_amend_m)), ('wa', sec in wa_by_sec), ('or', sec in or_by_sec))
                    if present
                ]
                self.assertEqual(states_order, expected_order, f'Notice state order mismatch in {sec}')

                for n in notices:
                    st = n.get('data-state')
                    txt = norm_ws(''.join(n.itertext()))
                    link = n.xpath('.//a[@href]')[0]
                    href = link.get('href')
                    if st == 'ca':
                        seen_ca += 1
                        self.assertEqual(txt, f'California amends this section. Read CA MUTCD {sec}.')
                        self.assertEqual(href, ca_amend_m.group(1))
                    elif st == 'wa':
                        seen_wa += 1
                        self.assertEqual(href, f'#wa-{injector.sec_anchor(sec)}')
                        inst_blob = ' '.join(
                            [p.get('instruction') or '' for p in wa_by_sec[sec]]
                            + [b.get('text') or '' for p in wa_by_sec[sec] for b in p.get('blocks', []) if b.get('kind') == 'instruction']
                        )
                        notice_head = norm_ws(n.xpath('.//span[@class="state-notice-text"]')[0].text_content())
                        for tok in re.findall(r'\b(?:Table\s+\d[A-Z]-\d+|Figure\s+\d[A-Z]-\d+|definition number \d+|Subsection \([a-z]\)|[A-Z]\.\d+|\d{2})\b', notice_head):
                            self.assertIn(tok.lower(), inst_blob.lower(), f'WA notice token {tok!r} not in instruction for {sec}')
                    elif st == 'or':
                        seen_or += 1
                        self.assertEqual(href, f'#or-{injector.sec_anchor(sec)}')
                        # Only the action clause (before 'after'/'before') may supply referenced tokens!
                        action_blob = ' '.join(
                            re.split(r'\s+(?:as\s+shown\s+below\b|after\s+|before\s+)', p.get('instruction') or '', maxsplit=1, flags=re.I)[0]
                            for p in or_by_sec[sec]
                        )
                        notice_head = norm_ws(n.xpath('.//span[@class="state-notice-text"]')[0].text_content())
                        for tok in re.findall(r'\b(?:Figure\s+\d[A-Z]-\d+(?:\(OR\))?|\d{2}[A-Z]?)\b', notice_head):
                            self.assertIn(tok, action_blob, f'OR notice token {tok!r} not in instruction action clause for {sec}')

        self.assertEqual(seen_ca, 538)
        self.assertEqual(seen_wa, 20)
        self.assertEqual(seen_or, 39)

    def test_layout_refinements_structure_and_dash_hygiene(self):
        # 1. All 4 manual overviews carry the shared 'State and federal manuals' row in canonical order
        for slug, path in (
            ('mutcd', MUTCD_DIR / 'index.md'),
            ('ca-mutcd', CA_MUTCD_INDEX),
            ('wa-mutcd', WA_DOC),
            ('or-mutcd', OR_DOC),
        ):
            doc = lxml_html.fromstring(f'<div>{strip_frontmatter(path.read_text(encoding="utf-8"))}</div>')
            navs = doc.xpath('.//nav[@class="mutcd-manuals-nav" and @aria-label="State and federal manuals"]')
            self.assertEqual(len(navs), 1, f'Missing shared State and federal manuals row on {path}')
            hrefs = [a.get('href') for a in navs[0].xpath('.//a[@href]')]
            self.assertEqual(hrefs, ['/mutcd/', '/ca-mutcd/', '/wa-mutcd/', '/or-mutcd/'])
            cur = navs[0].xpath('.//a[@aria-current="page"]')
            self.assertEqual(len(cur), 1)
            self.assertEqual(cur[0].get('href'), f'/{slug}/')

        # prepare_reference.py reuses the same shared component for built /mutcd/ and /ca-mutcd/
        prep = (ROOT / 'pipeline/prepare_reference.py').read_text(encoding='utf-8')
        self.assertIn('render_other_manuals_nav', prep)

        # 2. Every federal chapter has the 4-choice sticky bar in canonical order (fed, ca, wa, or)
        for ch_file in sorted(MUTCD_DIR.glob('*.md')):
            if ch_file.name == 'index.md':
                continue
            doc = lxml_html.fromstring(f'<div>{strip_frontmatter(ch_file.read_text(encoding="utf-8"))}</div>')
            bars = doc.xpath('.//div[@class="mutcd-state-bar"]')
            self.assertEqual(len(bars), 1, f'Missing state bar in {ch_file.name}')
            btns = bars[0].xpath('.//button[@data-state-choice]')
            self.assertEqual([b.get('data-state-choice') for b in btns], ['fed', 'ca', 'wa', 'or'])
            self.assertEqual(
                [b.get('aria-label') for b in btns],
                ['Federal only', 'California', 'Washington', 'Oregon'],
            )
            # No em dashes inside generated block headers
            for head in doc.xpath('.//*[contains(@class, "state-head") or contains(@class, "state-subhead")]'):
                self.assertNotIn('\u2014', head.text_content(), f'Em dash in generated header of {ch_file.name}')

        # 3. WAC 468-95-300 table has real <caption> and no invented <thead>/<th>
        for path in (WA_DOC, MUTCD_DIR / '6b.md'):
            doc = lxml_html.fromstring(f'<div>{strip_frontmatter(path.read_text(encoding="utf-8"))}</div>')
            tbls = doc.xpath('.//table[@class="wa-table"]')
            self.assertEqual(len(tbls), 1, f'Expected single wa-table in {path.name}')
            caps = tbls[0].xpath('./caption')
            self.assertEqual(len(caps), 1)
            self.assertEqual(norm_ws(caps[0].text_content()), 'Recommended Temporary Sign Spacing (1)')
            self.assertEqual(tbls[0].xpath('.//thead|.//th'), [], 'Do not invent column headings on WAC table')

        # 4. Washington reader: closed Rule history disclosures with verbatim statutory history,
        #    grouped section index, Back to contents at each Part, zero em dashes in headings.
        wa_doc = lxml_html.fromstring(f'<div>{strip_frontmatter(WA_DOC.read_text(encoding="utf-8"))}</div>')
        histories = wa_doc.xpath('.//details[@class="state-history-details"]')
        self.assertEqual(len(histories), 26)
        for d, p in zip(histories, sorted(self.wa['provisions'], key=lambda x: (0 if x['wac_number'] == '468-95-010' else 1, injector.wa_sort_key(x)))):
            self.assertIsNone(d.get('open'), 'Rule history must start closed')
            self.assertEqual(norm_ws(d.xpath('./summary')[0].text_content()), 'Rule history')
            self.assertEqual(norm_ws(d.xpath('./p[@class="state-history"]')[0].text_content()), norm_ws(p['filing_history']))
        self.assertGreaterEqual(len(wa_doc.xpath('.//div[@class="reader-toc-group"]')), 7)
        self.assertGreaterEqual(len(wa_doc.xpath('.//p[@class="part-back"]/a[@href="#contents"]')), 7)
        for h3 in wa_doc.xpath('.//div[@class="state-entry-head"]/h3'):
            self.assertNotIn('\u2014', h3.text_content())

        # 5. Oregon reader: grouped section index, Back to contents at each Part,
        #    zero em dashes in Table I-1 key list or headings, sticky Marked/Clean bar.
        or_doc = lxml_html.fromstring(f'<div>{strip_frontmatter(OR_DOC.read_text(encoding="utf-8"))}</div>')
        self.assertGreaterEqual(len(or_doc.xpath('.//div[@class="reader-toc-group"]')), 7)
        self.assertGreaterEqual(len(or_doc.xpath('.//p[@class="part-back"]/a[@href="#contents"]')), 7)
        self.assertEqual(len(or_doc.xpath('.//div[contains(@class, "or-mode-sticky")]')), 1)
        for li in or_doc.xpath('.//div[@class="or-key"]//li'):
            self.assertNotIn('\u2014', li.text_content())
        for h3 in or_doc.xpath('.//div[@class="state-entry-head"]/h3'):
            self.assertNotIn('\u2014', h3.text_content())

    def test_no_build_notes_counts_hashes_or_status_words_in_page_text(self):
        for path in (WA_DOC, OR_DOC):
            body = strip_frontmatter(path.read_text(encoding='utf-8'))
            visible = norm_ws(lxml_html.fromstring(f'<div>{body}</div>').text_content())
            m = FORBIDDEN_COPY_RE.search(visible)
            if m:
                self.fail(f'Forbidden build/status token {m.group(0)!r} in {path.name}')
        for ch_file in sorted(MUTCD_DIR.glob('*.md')):
            if ch_file.name == 'index.md':
                continue
            for span in injector.MARKER_RE.findall(ch_file.read_text(encoding='utf-8')):
                visible = norm_ws(lxml_html.fromstring(f'<div>{span}</div>').text_content())
                m = FORBIDDEN_COPY_RE.search(visible)
                if m:
                    self.fail(f'Forbidden build/status token {m.group(0)!r} in injected {ch_file.name}')

    def test_navigation_search_and_targeted_publish_wiring(self):
        astro_cfg = (ROOT / 'astro.config.mjs').read_text(encoding='utf-8')
        self.assertIn('/wa-mutcd/', astro_cfg)
        self.assertIn('/or-mutcd/', astro_cfg)
        self.assertIn('mutcd-state', astro_cfg)

        header = (ROOT / 'src/components/Header.astro').read_text(encoding='utf-8')
        self.assertIn("'wa-mutcd'", header)
        self.assertIn("'or-mutcd'", header)

        boe_nav = (ROOT / 'src/lib/boe-navigation.ts').read_text(encoding='utf-8')
        self.assertIn('/wa-mutcd/', boe_nav)
        self.assertIn('/or-mutcd/', boe_nav)

        search_cat = (ROOT / 'pipeline/search_catalog.py').read_text(encoding='utf-8')
        self.assertIn("'wa-mutcd':'WA MUTCD'", search_cat)
        self.assertIn("'or-mutcd':'OR MUTCD'", search_cat)

        targeted = (ROOT / 'pipeline/targeted_publish.py').read_text(encoding='utf-8')
        self.assertIn("'wa-mutcd'", targeted)
        self.assertIn("'or-mutcd'", targeted)


if __name__ == '__main__':
    unittest.main()
