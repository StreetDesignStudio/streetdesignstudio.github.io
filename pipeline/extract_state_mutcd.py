"""Extract Washington (Chapter 468-95 WAC) and Oregon (MUTCD 11th Ed. R1 Supplement)
state MUTCD modifications from saved official source snapshots.

Usage:
    # Refresh saved source text from downloaded official PDFs (optional, requires pymupdf):
    python3 pipeline/extract_state_mutcd.py \
        --wa-html /path/to/wa-468-95.html \
        --wa-wsr-pdf /path/to/25-20-055.pdf \
        --or-pdf /path/to/MUTCD11R1-OR-Supplement.pdf \
        --or-adoption-html /path/to/MUTCD.aspx

    # Deterministic offline rebuild from saved sources in data/state-mutcd/sources/:
    python3 pipeline/extract_state_mutcd.py

Outputs:
    data/state-mutcd/wa.json
    data/state-mutcd/or.json
"""
from __future__ import annotations

import argparse
from datetime import datetime, timezone
import hashlib
from html.parser import HTMLParser
import json
from pathlib import Path
import re
import shutil

ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = ROOT / 'data/state-mutcd'
SRC_DIR = OUT_DIR / 'sources'

SOURCE_URLS = {
    'wa_wac_html': 'https://apps.leg.wa.gov/WAC/default.aspx?cite=468-95&full=true',
    'wa_wsr_pdf': 'https://lawfilesext.leg.wa.gov/law/wsrpdf/2025/20/25-20-055.pdf',
    'or_supplement_pdf': 'https://www.oregon.gov/odot/Get-Involved/OTCDC/MUTCD11R1-OR-Supplement.pdf',
    'or_adoption_html': 'https://www.oregon.gov/odot/Engineering/Pages/MUTCD.aspx',
}

OR_FIGURES_BY_KEY = {
    'Figure 2B-2': [
        {
            'id': 'Figure 2B-2',
            'title': 'Figure 2B-2. Unsignalized Pedestrian Crosswalk Signs',
            'sheet': None,
            'pdf_page': 11,
            'printed_page': 4,
            'image': '/figs/or-mutcd/fig-2b-2.webp',
            'action': 'revised',
        }
    ],
    'Figure 3B-16(OR)': [
        {
            'id': 'Figure 3B-16(OR)',
            'title': 'Figure 3B-16(OR). Examples of Stop Line Applications',
            'sheet': None,
            'pdf_page': 17,
            'printed_page': 10,
            'image': '/figs/or-mutcd/fig-3b-16-or.webp',
            'action': 'revised',
        }
    ],
    'Figure 3I-1': [
        {
            'id': 'Figure 3I-1',
            'title': 'Figure 3I-1. Examples of Tubular Markers Supplementing Pavement Markings in Advance of an Unsignalized Crosswalk (Sheet 2 of 2)',
            'sheet': 'Sheet 2 of 2',
            'pdf_page': 18,
            'printed_page': 11,
            'image': '/figs/or-mutcd/fig-3i-1-sheet2.webp',
            'action': 'revised',
        }
    ],
    'Figure 4I-5(OR)': [
        {
            'id': 'Figure 4I-5(OR)',
            'title': 'Figure 4I-5(OR). Pedestrian WALK Interval and Flashing Yellow Arrow Signal Face',
            'sheet': None,
            'pdf_page': 23,
            'printed_page': 16,
            'image': '/figs/or-mutcd/fig-4i-5-or.webp',
            'action': 'added',
        }
    ],
    'Figure 7B-1': [
        {
            'id': 'Figure 7B-1',
            'title': 'Figure 7B-1. Signs in School Areas and at School Crossings (Sheet 2 of 2)',
            'sheet': 'Sheet 2 of 2',
            'pdf_page': 26,
            'printed_page': 19,
            'image': '/figs/or-mutcd/fig-7b-1-sheet2.webp',
            'action': 'revised',
        }
    ],
    'Figure 8B-2': [
        {
            'id': 'Figure 8B-2',
            'title': 'Figure 8B-2. Crossbuck Assembly with a YIELD or STOP Sign on the Crossbuck Sign Support',
            'sheet': None,
            'pdf_page': 30,
            'printed_page': 23,
            'image': '/figs/or-mutcd/fig-8b-2.webp',
            'action': 'revised',
        }
    ],
    'Figure 8B-6(OR)': [
        {
            'id': 'Figure 8B-6(OR)',
            'title': 'Figure 8B-6(OR). Private Crossing Sign',
            'sheet': None,
            'pdf_page': 31,
            'printed_page': 24,
            'image': '/figs/or-mutcd/fig-8b-6-or.webp',
            'action': 'added',
        }
    ],
    'Figure 8B-7(OR)': [
        {
            'id': 'Figure 8B-7(OR)',
            'title': 'Figure 8B-7(OR). Private Crossing Sign Placement',
            'sheet': None,
            'pdf_page': 32,
            'printed_page': 25,
            'image': '/figs/or-mutcd/fig-8b-7-or.webp',
            'action': 'added',
        }
    ],
    'Figure 8D-3(OR)': [
        {
            'id': 'Figure 8D-3(OR)',
            'title': 'Figure 8D-3(OR). Light Rail Transit and Bus Rapid Transit Signal Indications',
            'sheet': None,
            'pdf_page': 35,
            'printed_page': 28,
            'image': '/figs/or-mutcd/fig-8d-3-or.webp',
            'action': 'added',
        }
    ],
    'Figure 9B-1(OR)': [
        {
            'id': 'Figure 9B-1(OR)',
            'title': 'Figure 9B-1(OR). Regulatory Signs and Plaques for Bicycle Facilities',
            'sheet': None,
            'pdf_page': 37,
            'printed_page': 30,
            'image': '/figs/or-mutcd/fig-9b-1-or.webp',
            'action': 'added',
        }
    ],
    'Figure 9D-1(OR)': [
        {
            'id': 'Figure 9D-1(OR)',
            'title': 'Figure 9D-1(OR). Guide Signs for Bicycle Facilities',
            'sheet': None,
            'pdf_page': 39,
            'printed_page': 32,
            'image': '/figs/or-mutcd/fig-9d-1-or.webp',
            'action': 'added',
        }
    ],
    'Figure 9E-1': [
        {
            'id': 'Figure 9E-1',
            'title': 'Figure 9E-1. Word, Symbol, and Arrow Pavement Markings for Bicycle Lanes',
            'sheet': None,
            'pdf_page': 41,
            'printed_page': 34,
            'image': '/figs/or-mutcd/fig-9e-1.webp',
            'action': 'revised',
        }
    ],
    'Figure 9E-2(OR)': [
        {
            'id': 'Figure 9E-2(OR)',
            'title': 'Figure 9E-2(OR). Example of Pavement Markings for Bicycle Lanes on a Two-Way Street',
            'sheet': None,
            'pdf_page': 43,
            'printed_page': 36,
            'image': '/figs/or-mutcd/fig-9e-2-or.webp',
            'action': 'revised',
        }
    ],
    'Figure 9E-12(OR)': [
        {
            'id': 'Figure 9E-12(OR)',
            'title': 'Figure 9E-12(OR). Examples of Intersection Bicycle Boxes (Sheet 1 of 2)',
            'sheet': 'Sheet 1 of 2',
            'pdf_page': 45,
            'printed_page': 38,
            'image': '/figs/or-mutcd/fig-9e-12-or-sheet1.webp',
            'action': 'revised',
        },
        {
            'id': 'Figure 9E-12(OR)',
            'title': 'Figure 9E-12(OR). Examples of Intersection Bicycle Boxes (Sheet 2 of 2)',
            'sheet': 'Sheet 2 of 2',
            'pdf_page': 46,
            'printed_page': 39,
            'image': '/figs/or-mutcd/fig-9e-12-or-sheet2.webp',
            'action': 'revised',
        },
    ],
}

# Explicit, verified mapping table for Washington WAC sections whose citation
# either targets a figure/table belonging to one unambiguous federal section or
# has a minor numbering difference against Federal MUTCD 11th Edition Rev. 1.
WA_SECTION_OVERRIDES = {
    '468-95-010': {
        'part': '0',
        'chapter': None,
        'federal_section': None,
        'printed_citation': '11th Edition of the MUTCD',
        'mapping_note': 'Statewide MUTCD adoption rule; does not map to a single federal section.',
        'action': 'revised',
    },
    '468-95-022': {
        'part': '1',
        'chapter': '1C',
        'federal_section': '1C.02',
        'printed_citation': 'Section 1C.02, definition number 113, Intersections, Subsection (b)',
        'mapping_note': 'WAC prints definition number 113 (Intersections); in MUTCD 11th Edition Revision 1 Section 1C.02, Intersection is definition 112 (113 is Intersection Control Beacon). Mapped to Section 1C.02.',
        'action': 'revised',
    },
    '468-95-120': {
        'part': '2',
        'chapter': '2B',
        'federal_section': '2B.60',
        'printed_citation': 'Paragraph 01 of MUTCD Section 2B.60',
        'mapping_note': 'WAC section title retains older caption "Traffic signal signs."; text amends Section 2B.60 Paragraph 01 (No Turn on Red Signs).',
        'action': 'revised',
    },
    '468-95-123': {
        'part': '2',
        'chapter': '2B',
        'federal_section': '2B.57',
        'printed_citation': 'MUTCD Section 2B.57',
        'mapping_note': 'WAC section title reads "Overhead sign installations."; text adds an Option to Section 2B.57 for R9-2 and R9-3 pedestrian crossing signs at closed crosswalks.',
        'action': 'added',
    },
    '468-95-140': {
        'part': '2',
        'chapter': '2D, 2E',
        'federal_section': None,
        'printed_citation': 'MUTCD Part 2 Chapter 2D and Part 2 Chapter 2E',
        'mapping_note': 'Cites Chapters 2D and 2E generally rather than a single federal section; kept in full on the Washington MUTCD page without forcing a section match.',
        'action': 'added',
    },
    '468-95-250': {
        'part': '4',
        'chapter': '4A',
        'federal_section': '4A.03',
        'printed_citation': 'paragraph 03 in the Standard of MUTCD Section 4A.03, item C.1; Standard of MUTCD Section 4A.03, item C.2',
        'mapping_note': 'WAC prints "paragraph 03" (carryover from 2009 MUTCD 4D.04); in MUTCD 11th Edition Section 4A.03, Items C.1 and C.2 are in Paragraph 01.',
        'action': 'revised',
    },
    '468-95-270': {
        'part': '4',
        'chapter': '4T',
        'federal_section': '4T.02',
        'printed_citation': 'Standard of MUTCD Section 4T.02, paragraph B',
        'mapping_note': 'In MUTCD 11th Edition Section 4T.02, Item B is under Paragraph 01.',
        'action': 'revised',
    },
    '468-95-300': {
        'part': '6',
        'chapter': '6B',
        'federal_section': '6B.04',
        'printed_citation': 'MUTCD Table 6B-1',
        'mapping_note': 'WAC cites Table 6B-1 without a section number; Table 6B-1 is governed exclusively by Section 6B.04 (Advance Warning Area).',
        'action': 'revised',
    },
    '468-95-301': {
        'part': '6',
        'chapter': '6K',
        'federal_section': '6K.01',
        'printed_citation': 'MUTCD Section 6K.01, paragraph 04',
        'mapping_note': 'WAC section title retains "Tapers."; text amends Section 6K.01 Paragraph 04 (Channelizing Devices - General).',
        'action': 'revised',
    },
    '468-95-305': {
        'part': '6',
        'chapter': '6H',
        'federal_section': None,
        'printed_citation': 'MUTCD Figure 6H-1',
        'mapping_note': 'Adds W21-1701 to chapter-wide Figure 6H-1 without citing a single federal section; kept in full on the Washington MUTCD page without forcing a section match.',
        'action': 'added',
    },
    '468-95-306': {
        'part': '6',
        'chapter': '6H',
        'federal_section': '6H.34',
        'printed_citation': 'MUTCD Section 6H.34 and Figure 6H-1',
        'mapping_note': 'WAC prints plaque code W8-15P; MUTCD 11th Edition Section 6H.34 designates the Motorcycle plaque as W8-15aP.',
        'action': 'revised',
    },
    '468-95-307': {
        'part': '6',
        'chapter': '6H',
        'federal_section': '6H.27',
        'printed_citation': 'MUTCD Figure 6H-1 and Section 6H.27',
        'mapping_note': 'In MUTCD 11th Edition, Section 6H.27 is UNEVEN LANES Sign (W8-11); WAC amends Section 6H.27 as Abrupt lane edge sign (W21-801) for elevation differentials between lanes or lane and shoulder.',
        'action': 'revised',
    },
    '468-95-322': {
        'part': '7',
        'chapter': '7B',
        'federal_section': None,
        'printed_citation': 'Figure 7B-1 and Table 7B-1',
        'mapping_note': 'Amends both Figure 7B-1 (shown in Section 7B.02) and Table 7B-1 (referenced in Section 7B.01) for school bus turn signing (related to Section 7B.04) without naming a single federal section; kept in full on the Washington MUTCD page.',
        'action': 'added',
    },
    '468-95-370': {
        'part': '9',
        'chapter': '9E',
        'federal_section': '9E.16',
        'printed_citation': 'MUTCD Figure 9E-17',
        'mapping_note': 'WAC cites Figure 9E-17 ("Pavement markings for obstructions.") without a section number; Figure 9E-17 belongs exclusively to Section 9E.16 (Pavement Markings for Obstructions).',
        'action': 'revised',
    },
}


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def norm_ws(text: str) -> str:
    return re.sub(r'\s+', ' ', text).strip()


def dump_oregon_pdf(pdf_path: Path) -> dict:
    """Losslessly extract styled lines from the official Oregon Supplement PDF."""
    import pymupdf

    doc = pymupdf.open(pdf_path)
    pages = []
    for pno in range(len(doc)):
        pg = doc[pno]
        # Printed page label from footer
        footer_text = ''
        for b in pg.get_text('blocks'):
            if b[1] > 738:
                footer_text += ' ' + b[4]
        m_pp = re.search(r'Page\s+([0-9]+|[ivxlcdm]+)\b', footer_text, re.I)
        printed_page = m_pp.group(1) if m_pp else None

        # Collect thin horizontal red/blue drawing rects to cross-check strike/underline
        hlines = []
        for dr in pg.get_drawings():
            r = dr['rect']
            col = dr.get('fill') if dr.get('fill') is not None else dr.get('color')
            if col and r.height <= 2.5 and r.width >= 1.5 and 56 < r.y0 < 738:
                hlines.append((r, col))

        lines_out = []
        for b in pg.get_text('dict')['blocks']:
            if b.get('type') != 0:
                continue
            for ln in b.get('lines', []):
                y0 = ln['bbox'][1]
                if pno >= 1 and (y0 < 56 or y0 > 738):
                    continue
                spans_out = []
                for s in ln['spans']:
                    txt = s['text']
                    if not txt:
                        continue
                    c = s['color']
                    is_red = (c == 0xC00000) or (
                        (c >> 16) > 150 and ((c >> 8) & 0xFF) < 40 and (c & 0xFF) < 40
                    )
                    is_blue = (c == 0x0070C0) or (
                        (c & 0xFF) > 150 and (c >> 16) < 40 and ((c >> 8) & 0xFF) < 160
                    )
                    kind = 'del' if is_red else ('ins' if is_blue else 'same')
                    spans_out.append({
                        'text': txt,
                        'kind': kind,
                        'font': s['font'],
                        'size': round(s['size'], 2),
                        'color': f'0x{c:06x}',
                        'bbox': [round(v, 2) for v in s['bbox']],
                    })
                if spans_out:
                    lines_out.append({
                        'bbox': [round(v, 2) for v in ln['bbox']],
                        'spans': spans_out,
                    })
        # Preserve top-to-bottom reading order
        lines_out.sort(key=lambda item: (round(item['bbox'][1], 1), round(item['bbox'][0], 1)))
        pages.append({
            'pdf_page': pno + 1,
            'printed_page': printed_page,
            'lines': lines_out,
        })
    return {'page_count': len(doc), 'pages': pages}


def dump_wsr_pdf(pdf_path: Path) -> str:
    import pymupdf

    doc = pymupdf.open(pdf_path)
    return '\n\n'.join(
        f'=== WSR PAGE {i + 1} ===\n{pg.get_text("text")}' for i, pg in enumerate(doc)
    ) + '\n'


def stage_sources(args) -> dict:
    SRC_DIR.mkdir(parents=True, exist_ok=True)
    retrieved = datetime.now(timezone.utc).strftime('%Y-%m-%d')
    manifest_path = SRC_DIR / 'manifest.json'
    manifest = json.loads(manifest_path.read_text()) if manifest_path.is_file() else {}

    def record(key: str, raw_path: Path, saved_name: str, role: str, *, lf_saved: bool = False):
        raw_bytes = raw_path.read_bytes()
        entry = {
            'url': SOURCE_URLS[key],
            'role': role,
            'retrieved_date': retrieved,
            'bytes': len(raw_bytes),
            'sha256': sha256_bytes(raw_bytes),
            'saved_source': f'data/state-mutcd/sources/{saved_name}',
        }
        if lf_saved:
            lf_bytes = raw_bytes.replace(b'\r\n', b'\n')
            (SRC_DIR / saved_name).write_bytes(lf_bytes)
            entry['saved_lf_sha256'] = sha256_bytes(lf_bytes)
        manifest[key] = entry

    if args.wa_html:
        p = Path(args.wa_html)
        record('wa_wac_html', p, 'wa-468-95.html', 'Official codified Chapter 468-95 WAC (HTML)', lf_saved=True)
    if args.wa_wsr_pdf:
        p = Path(args.wa_wsr_pdf)
        (SRC_DIR / 'wa-wsr-25-20-055.txt').write_text(dump_wsr_pdf(p), encoding='utf-8')
        record('wa_wsr_pdf', p, 'wa-wsr-25-20-055.txt', 'Official WSR 25-20-055 rule filing (PDF, extracted text saved for verification)')
    if args.or_pdf:
        p = Path(args.or_pdf)
        dumped = dump_oregon_pdf(p)
        (SRC_DIR / 'or-supplement-pages.json').write_text(
            json.dumps(dumped, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8'
        )
        record('or_supplement_pdf', p, 'or-supplement-pages.json', 'Official Oregon Supplement to the MUTCD 11th Edition including Revision 1 (PDF, lossless styled text saved)')
    if args.or_adoption_html:
        p = Path(args.or_adoption_html)
        record('or_adoption_html', p, 'or-adoption.html', 'Official ODOT MUTCD adoption page (HTML)', lf_saved=True)

    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    return manifest


# ---------------------------------------------------------------------------
# Washington Chapter 468-95 WAC parser (from saved wa-468-95.html)
# ---------------------------------------------------------------------------

class _Node:
    def __init__(self, tag: str, attrs: dict[str, str]):
        self.tag = tag
        self.attrs = attrs
        self.children: list[_Node | str] = []


class _TreeBuilder(HTMLParser):
    VOID = {'br', 'hr', 'img', 'input', 'meta', 'link', 'col', 'area', 'base', 'param', 'source', 'track', 'wbr'}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.root = _Node('root', {})
        self.stack = [self.root]

    def handle_starttag(self, tag, attrs):
        node = _Node(tag.lower(), dict(attrs))
        self.stack[-1].children.append(node)
        if node.tag not in self.VOID:
            self.stack.append(node)

    def handle_startendtag(self, tag, attrs):
        node = _Node(tag.lower(), dict(attrs))
        self.stack[-1].children.append(node)

    def handle_endtag(self, tag):
        t = tag.lower()
        for i in range(len(self.stack) - 1, 0, -1):
            if self.stack[i].tag == t:
                del self.stack[i:]
                break

    def handle_data(self, data):
        self.stack[-1].children.append(data)


def find_by_id(node: _Node, target_id: str) -> _Node | None:
    if node.attrs.get('id') == target_id:
        return node
    for ch in node.children:
        if isinstance(ch, _Node):
            hit = find_by_id(ch, target_id)
            if hit is not None:
                return hit
    return None


def direct_children(node: _Node, tag: str) -> list[_Node]:
    return [c for c in node.children if isinstance(c, _Node) and c.tag == tag]


def first_descendant(node: _Node, tag: str) -> _Node | None:
    for c in node.children:
        if isinstance(c, _Node):
            if c.tag == tag:
                return c
            hit = first_descendant(c, tag)
            if hit is not None:
                return hit
    return None


def all_descendants(node: _Node, tag: str) -> list[_Node]:
    out = []
    for c in node.children:
        if isinstance(c, _Node):
            if c.tag == tag:
                out.append(c)
            out.extend(all_descendants(c, tag))
    return out


def extract_wa_inline_runs(node: _Node, cite: str) -> list[list[str]]:
    """Extract styled inline runs [style, text] from a WAC paragraph div."""
    runs: list[list[str]] = []

    def push(style: str, text: str):
        if not text:
            return
        # Fix the single missing space between adjacent <span> tags in codified WAC 468-95-190
        # ("with a traveled way of</span><span>20 feet" vs certified WSR 25-20-055 "of 20 feet").
        if cite == '468-95-190' and runs and runs[-1][1].endswith('way of') and text.startswith('20 feet'):
            text = ' ' + text
        if runs and runs[-1][0] == style:
            runs[-1][1] += text
        else:
            runs.append([style, text])

    def walk(el: _Node | str, style: str = 'same'):
        if isinstance(el, str):
            push(style, el)
            return
        st = (el.attrs.get('style') or '').lower()
        next_style = style
        if 'small-caps' in st:
            next_style = 'sc'
        elif 'italic' in st:
            next_style = 'i'
        for ch in el.children:
            walk(ch, next_style)

    walk(node)
    # Normalize runs whitespace cleanly
    cleaned: list[list[str]] = []
    for st, txt in runs:
        t = re.sub(r'\s+', ' ', txt)
        if not cleaned:
            t = t.lstrip()
        if t:
            if cleaned and cleaned[-1][0] == st:
                cleaned[-1][1] += t
            else:
                cleaned.append([st, t])
    if cleaned:
        cleaned[-1][1] = cleaned[-1][1].rstrip()
        if not cleaned[-1][1]:
            cleaned.pop()
    return cleaned


def runs_to_plain(runs: list[list[str]]) -> str:
    return norm_ws(''.join(t for _, t in runs))


def parse_wa_table(table_node: _Node) -> dict:
    rows = []
    for tr in all_descendants(table_node, 'tr'):
        cells = []
        for td in direct_children(tr, 'td') + direct_children(tr, 'th'):
            txt = runs_to_plain(extract_wa_inline_runs(td, ''))
            cell = {'text': txt}
            if td.attrs.get('colspan'):
                cell['colspan'] = int(td.attrs['colspan'])
            if td.attrs.get('rowspan'):
                cell['rowspan'] = int(td.attrs['rowspan'])
            cells.append(cell)
        if cells:
            rows.append(cells)
    return {'rows': rows}


def parse_washington(manifest: dict) -> dict:
    html_text = (SRC_DIR / 'wa-468-95.html').read_text(encoding='utf-8', errors='replace')
    tb = _TreeBuilder()
    tb.feed(html_text)
    dl = find_by_id(tb.root, 'ContentPlaceHolder1_dlSectionContent')
    if dl is None:
        raise RuntimeError('Could not locate ContentPlaceHolder1_dlSectionContent in wa-468-95.html')

    fed_secs = {
        s['num']: s for s in json.loads((ROOT / 'data/mutcd/sections.json').read_text())
    }
    provisions = []

    for sp in direct_children(dl, 'span'):
        anchor = first_descendant(sp, 'a')
        cite = anchor.attrs.get('name', '').strip() if anchor else ''
        if not cite.startswith('468-95-'):
            continue
        divs = direct_children(sp, 'div')
        # divs[0] = cite h3, divs[1] = title h3, divs[2] = body div, divs[3] = statutory authority
        title_h3 = first_descendant(divs[1], 'h3')
        title = norm_ws(runs_to_plain(extract_wa_inline_runs(title_h3, cite))) if title_h3 else ''
        body_div = divs[2]
        history_div = divs[3] if len(divs) > 3 else None
        filing_history = (
            norm_ws(runs_to_plain(extract_wa_inline_runs(history_div, cite)))
            if history_div
            else ''
        )

        # Parse child divs of body_div in order
        child_divs = direct_children(body_div, 'div')
        raw_items = []
        table_obj = None
        for d in child_divs:
            tbl = first_descendant(d, 'table')
            if tbl is not None:
                table_obj = parse_wa_table(tbl)
                raw_items.append({'kind': 'table', 'table': table_obj})
            else:
                runs = extract_wa_inline_runs(d, cite)
                txt = runs_to_plain(runs)
                if txt:
                    raw_items.append({'kind': 'para', 'runs': runs, 'text': txt})

        # Build full_text preserving every word in order (including table cells)
        full_parts = []
        for item in raw_items:
            if item['kind'] == 'table':
                for row in item['table']['rows']:
                    full_parts.append(' '.join(c['text'] for c in row))
            else:
                full_parts.append(item['text'])
        full_text = '\n\n'.join(full_parts)

        # Determine federal section, part, chapter, action, printed citation
        override = WA_SECTION_OVERRIDES.get(cite, {})
        sec_matches = re.findall(r'Sections?\s+(\d[A-Z]\.\d+)', full_text)
        fig_matches = list(dict.fromkeys(re.findall(r'Figures?\s+(\d[A-Z]-\d+)', full_text)))
        tbl_matches = list(dict.fromkeys(re.findall(r'Tables?\s+(\d[A-Z]-\d+)', full_text)))
        figure_ids = [f'Figure {f}' for f in fig_matches]
        table_ids = [f'Table {t}' for t in tbl_matches]

        if 'federal_section' in override:
            fed_sec = override['federal_section']
            part = override['part']
            chapter = override['chapter']
            printed_citation = override['printed_citation']
            mapping_note = override['mapping_note']
            action = override['action']
        else:
            fed_sec = sec_matches[0] if sec_matches else None
            if fed_sec and fed_sec in fed_secs:
                chapter = fed_secs[fed_sec]['chapter']
                part = chapter[0]
            else:
                chapter = None
                part = '0'
            first_line = raw_items[0]['text'] if raw_items else ''
            printed_citation = first_line.rstrip(':').strip()
            mapping_note = None
            low_first = first_line.lower()
            if 'add a new' in low_first or 'adding the following' in low_first or 'there is added' in low_first or 'add new' in low_first:
                action = 'added'
            else:
                action = 'revised'

        # Parse structured blocks (instruction + Standard/Guidance/Option/Support blocks)
        blocks = []
        detected_types = []
        current_type = None
        current_label_printed = False
        current_paras = []
        instruction = None
        instruction_runs = None

        def flush_block():
            nonlocal current_paras, current_label_printed
            if current_paras:
                blocks.append({
                    'provision_type': current_type,
                    'label_printed': current_label_printed,
                    'paragraphs': current_paras,
                })
                if current_type and current_type not in detected_types:
                    detected_types.append(current_type)
                current_paras = []
                current_label_printed = False

        # Helper to detect provision type mentioned in an intro instruction line
        def intro_type(line: str) -> str | None:
            for t in ('Standard', 'Guidance', 'Option', 'Support'):
                if re.search(rf'\b(?:a|the)\s+{t}\b', line, re.I):
                    return t
            return None

        LABEL_RE = re.compile(r'^(Standard|Guidance|Option|Support):$')
        INTRO_RE = re.compile(
            r'^(?:Pursuant to RCW |Revise MUTCD |Amend (?:MUTCD |paragraph )|Add (?:a )?new |In Figure |In MUTCD )',
            re.I,
        )

        for idx, item in enumerate(raw_items):
            if item['kind'] == 'table':
                flush_block()
                blocks.append({'provision_type': None, 'label_printed': False, 'table': item['table'], 'paragraphs': []})
                continue
            txt = item['text']
            lm = LABEL_RE.match(txt)
            if lm:
                flush_block()
                current_type = lm.group(1)
                current_label_printed = True
                if current_type not in detected_types:
                    detected_types.append(current_type)
                continue
            # Check if this is an introductory amendatory instruction line
            if (idx == 0 or cite == '468-95-250') and INTRO_RE.match(txt) and txt.endswith(':'):
                flush_block()
                if idx == 0:
                    instruction = txt
                    instruction_runs = item['runs']
                inferred = intro_type(txt)
                # Keep second intro line inside blocks for multi-instruction WAC (468-95-250)
                if idx > 0:
                    blocks.append({'kind': 'instruction', 'text': txt, 'runs': item['runs']})
                current_type = inferred
                current_label_printed = False
                continue
            # Check paragraph numbers printed inside WA WAC (468-95-304 has "11 ..." and "12 ...")
            pn = None
            runs = item['runs']
            m_pn = re.match(r'^(\d{2})\s+(.*)$', txt)
            if cite == '468-95-304' and m_pn:
                pn = m_pn.group(1)
                # strip leading "11 " from first run
                first_st, first_t = runs[0]
                stripped = re.sub(r'^\d{2}\s+', '', first_t, count=1)
                runs = [[first_st, stripped], *runs[1:]] if stripped else runs[1:]
            current_paras.append({'pn': pn, 'runs': runs, 'text': txt})
        flush_block()

        provision_type_str = ', '.join(detected_types) if detected_types else None
        provisions.append({
            'id': f'wa-{cite}',
            'state': 'WA',
            'state_citation': f'WAC {cite}',
            'wac_number': cite,
            'title': title,
            'part': part,
            'chapter': chapter,
            'federal_section': fed_sec,
            'printed_citation': printed_citation,
            'mapping_note': mapping_note,
            'provision_type': provision_type_str,
            'provision_types': detected_types,
            'action': action,
            'instruction': instruction,
            'instruction_runs': instruction_runs,
            'full_text': full_text,
            'deleted_federal_text': None,
            'figure_ids': figure_ids,
            'table_ids': table_ids,
            'blocks': blocks,
            'filing_history': filing_history,
            'source_url': f'https://apps.leg.wa.gov/WAC/default.aspx?cite={cite}',
        })

    # Verify WAC 468-95-010 exists and build adoption record quoting the rule verbatim
    wac_010 = next(p for p in provisions if p['wac_number'] == '468-95-010')
    return {
        'state': 'WA',
        'state_name': 'Washington',
        'title': 'Washington MUTCD Modifications (Chapter 468-95 WAC)',
        'adoption': {
            'rule_citation': 'Chapter 468-95 WAC (WSR 25-20-055, filed September 26, 2025)',
            'effective_date': 'October 27, 2025',
            'adopted_edition': '11th Edition of the MUTCD (incorporating FHWA revisions when published, per WAC 468-95-010)',
            'rule_quote': wac_010['full_text'],
            'source_url': SOURCE_URLS['wa_wac_html'],
            'filing_url': SOURCE_URLS['wa_wsr_pdf'],
        },
        'sources': [manifest['wa_wac_html'], manifest['wa_wsr_pdf']],
        'summary': {
            'provision_count': len(provisions),
            'matched_provisions': sum(1 for p in provisions if p['federal_section']),
            'unmatched_provisions': sum(1 for p in provisions if not p['federal_section']),
            'unique_federal_sections': len({p['federal_section'] for p in provisions if p['federal_section']}),
        },
        'provisions': provisions,
    }


# ---------------------------------------------------------------------------
# Oregon Supplement parser (from saved or-supplement-pages.json)
# ---------------------------------------------------------------------------

def merge_runs(runs: list[list[str]]) -> list[list[str]]:
    out: list[list[str]] = []
    for kind, text in runs:
        if not text:
            continue
        if out and out[-1][0] == kind:
            out[-1][1] += text
        else:
            out.append([kind, text])
    return out


def join_line_runs(acc: list[list[str]], new_runs: list[list[str]]) -> list[list[str]]:
    """Append wrapped line runs to accumulated paragraph runs, preserving hyphen compounds."""
    if not new_runs:
        return acc
    if not acc:
        out = [list(r) for r in new_runs]
        out[0][1] = out[0][1].lstrip()
        return merge_runs(out)
    prev_text = acc[-1][1]
    nxt_first = new_runs[0][1]
    # Remove trailing spaces before joining
    prev_r = prev_text.rstrip()
    nxt_l = nxt_first.lstrip()
    if prev_r.endswith(('-', '\u2011', '\u2010')):
        # True compound hyphen at line break (e.g. R1-6d, U-turn, semi-exclusive, D2-2a)
        acc[-1][1] = prev_r
        patched = [[new_runs[0][0], nxt_l], *[list(r) for r in new_runs[1:]]]
    else:
        acc[-1][1] = prev_r
        sep = '' if nxt_l.startswith((',', '.', ';', ':', ')', ']', '?')) else ' '
        # Check if previous ended with open paren or quote
        if prev_r.endswith(('(', '[', '\u201c')):
            sep = ''
        if sep:
            # Attach separator with neutral style unless both sides share same style
            if acc[-1][0] == new_runs[0][0]:
                acc[-1][1] += sep
            else:
                acc.append(['same', sep])
        patched = [[new_runs[0][0], nxt_l], *[list(r) for r in new_runs[1:]]]
    return merge_runs(acc + patched)


def normalize_runs(runs: list[list[str]]) -> list[list[str]]:
    out = []
    for k, t in runs:
        t = re.sub(r'\s+', ' ', t)
        if t:
            out.append([k, t])
    out = merge_runs(out)
    if out:
        out[0][1] = out[0][1].lstrip()
        out[-1][1] = out[-1][1].rstrip()
    return [r for r in out if r[1]]


def runs_effective_text(runs: list[list[str]]) -> str:
    """State effective text (deletions excluded, unchanged + additions kept)."""
    parts = [t for k, t in runs if k != 'del']
    txt = ''.join(parts)
    txt = re.sub(r'\s+([.,;:?)\]])', r'\1', txt)
    txt = re.sub(r'(\()\s+', r'\1', txt)
    return norm_ws(txt)


def runs_printed_text(runs: list[list[str]]) -> str:
    """All printed text in reading order (including deleted federal text)."""
    return norm_ws(''.join(t for _, t in runs))


def runs_deleted_fragments(runs: list[list[str]]) -> list[str]:
    frags = []
    for k, t in runs:
        if k == 'del':
            c = norm_ws(t)
            if c:
                frags.append(c)
    return frags


def parse_oregon(manifest: dict) -> dict:
    dumped = json.loads((SRC_DIR / 'or-supplement-pages.json').read_text(encoding='utf-8'))
    pages = dumped['pages']

    # Build adoption statement from PDF pages 2-4 (printed i-iii)
    intro_lines = []
    for pno in (2, 3, 4):
        pg = pages[pno - 1]
        for ln in pg['lines']:
            txt = norm_ws(''.join(s['text'] for s in ln['spans']))
            if txt:
                intro_lines.append((pno, txt))

    # Extract Appendix A (page 48 / printed page 41)
    appendix_a = []
    app_page = pages[47]
    cur_entry = None
    for ln in app_page['lines']:
        x0 = ln['bbox'][0]
        txt = norm_ws(''.join(s['text'] for s in ln['spans']))
        if not txt or txt.startswith('Appendix A:') or txt.startswith('This appendix') or txt in ('Section,', 'Figure, or', 'Table Number', 'Summary of Change'):
            continue
        if x0 < 100 and re.match(r'^(?:Sec\.|Figure|Table)\s+', txt):
            if cur_entry:
                appendix_a.append(cur_entry)
            cur_entry = {'item': txt, 'summary': ''}
        elif cur_entry is not None and x0 >= 130:
            cur_entry['summary'] = (cur_entry['summary'] + ' ' + txt).strip()
    if cur_entry:
        appendix_a.append(cur_entry)

    # Parse Parts 1 through 9 (PDF pages 8..47, printed pages 1..40)
    # Build ordered stream of body lines (excluding figure-internal callout labels on figure pages!)
    # We detect figure regions strictly by [Revise Figure ...] / [Insert Figure ...] / [Replace Figure ...]
    # or "Figure X. ..." headings, stopping when a new Section/Chapter/Part heading begins!
    provisions = []
    current_part = None
    current_chapter = None
    current_section = None  # {'num': '2B.19', 'title': '...'}
    current_dir = None  # active directive record being accumulated
    in_figure = False
    active_prov_type = None
    active_block = None
    active_para = None

    PROV_LABELS = {'Standard', 'Guidance', 'Option', 'Support'}

    def flush_para():
        nonlocal active_para
        if active_para is not None:
            active_para['runs'] = normalize_runs(active_para['runs'])
            active_para['text'] = runs_effective_text(active_para['runs'])
            active_para['printed_text'] = runs_printed_text(active_para['runs'])
            if active_para['runs']:
                if active_block is None:
                    start_block(active_prov_type, None, None)
                active_block['paragraphs'].append(active_para)
            active_para = None

    def flush_block():
        nonlocal active_block
        flush_para()
        if active_block is not None and active_block['paragraphs']:
            current_dir['blocks'].append(active_block)
        active_block = None

    def start_block(ptype: str | None, prev_ptype: str | None, label_runs: list[list[str]] | None):
        nonlocal active_block, active_prov_type
        flush_block()
        active_prov_type = ptype
        active_block = {
            'provision_type': ptype,
            'previous_provision_type': prev_ptype,
            'label_runs': normalize_runs(label_runs) if label_runs else None,
            'paragraphs': [],
        }

    def finalize_directive():
        nonlocal current_dir, active_prov_type
        if current_dir is None:
            return
        flush_block()
        # Compute aggregate fields for this directive provision
        ptypes = []
        eff_texts = []
        prt_texts = []
        del_frags = []
        has_ins = False
        has_del = False
        all_del = True
        any_text = False
        for blk in current_dir['blocks']:
            pt = blk['provision_type']
            if pt and pt not in ptypes:
                ptypes.append(pt)
            if blk.get('label_runs'):
                for k, t in blk['label_runs']:
                    if k == 'ins':
                        has_ins = True
                    elif k == 'del':
                        has_del = True
                        if norm_ws(t):
                            del_frags.append(norm_ws(t))
            for para in blk['paragraphs']:
                any_text = True
                if para['text']:
                    eff_texts.append((f"{para['pn']} " if para['pn'] else '') + para['text'])
                if para['printed_text']:
                    prt_texts.append((f"{para['pn']} " if para['pn'] else '') + para['printed_text'])
                for k, t in para['runs']:
                    if k == 'ins':
                        has_ins = True
                        all_del = False
                    elif k == 'same':
                        all_del = False
                    elif k == 'del':
                        has_del = True
                del_frags.extend(runs_deleted_fragments(para['runs']))

        if not any_text:
            all_del = False

        # Determine action cleanly
        inst = current_dir['instruction'] or ''
        inst_low = inst.lower()
        if current_dir['federal_section'] == '8B.28':
            action = 'new section'
        elif current_dir['is_part6_handbook']:
            action = 'revised'
        elif inst_low.startswith('[insert '):
            action = 'added'
        elif all_del and has_del:
            action = 'deleted'
        else:
            action = 'revised'

        # Pages citation
        p_pages = sorted(set(current_dir['printed_pages']), key=lambda x: int(x))
        pdf_pages = sorted(set(current_dir['pdf_pages']))
        if len(p_pages) == 1:
            state_citation = f'Oregon Supplement p. {p_pages[0]}'
        else:
            state_citation = f'Oregon Supplement pp. {p_pages[0]}\u2013{p_pages[-1]}'

        # Collect referenced & attached figure/table IDs
        combined_text = (inst + ' ' + ' '.join(prt_texts)).strip()
        fig_ids = list(dict.fromkeys(
            [f['id'] for f in current_dir['figures']]
            + [f'Figure {m}' for m in re.findall(r'Figures?\s+(\d[A-Z]-\d+(?:\(OR\))?)', combined_text)]
        ))
        tbl_ids = list(dict.fromkeys(
            [f'Table {m}' for m in re.findall(r'Tables?\s+(\d[A-Z]-\d+(?:\(OR\))?)', combined_text)]
        ))

        if current_dir['figures'] and not eff_texts:
            eff_texts = [f['title'] for f in current_dir['figures']]
            prt_texts = [f['title'] for f in current_dir['figures']]

        idx_num = sum(
            1 for p in provisions if p['federal_section'] == current_dir['federal_section']
        ) + 1
        sec_slug = (
            current_dir['federal_section'].lower().replace('.', '')
            if current_dir['federal_section']
            else f"part{current_dir['part']}"
        )
        rec_id = f'or-{sec_slug}-{idx_num}' if not current_dir['is_part6_handbook'] else 'or-part6-ottch'

        provisions.append({
            'id': rec_id,
            'state': 'OR',
            'state_citation': state_citation,
            'printed_pages': [int(x) for x in p_pages],
            'pdf_pages': pdf_pages,
            'part': current_dir['part'],
            'chapter': current_dir['chapter'],
            'federal_section': current_dir['federal_section'],
            'section_title': current_dir['section_title'],
            'printed_citation': f"Section {current_dir['federal_section']}" if current_dir['federal_section'] else 'Part 6 · Oregon Temporary Traffic Control Handbook',
            'mapping_note': 'New Oregon-only section inserted after Federal Section 8B.27.' if current_dir['federal_section'] == '8B.28' else (
                'Part 6 references the separate Oregon Temporary Traffic Control Handbook rather than amending a single federal section.' if current_dir['is_part6_handbook'] else None
            ),
            'provision_type': ', '.join(ptypes) if ptypes else None,
            'provision_types': ptypes,
            'action': action,
            'instruction': current_dir['instruction'],
            'full_text': '\n\n'.join(eff_texts),
            'printed_text': '\n\n'.join(prt_texts),
            'deleted_federal_text': del_frags if del_frags else None,
            'figure_ids': fig_ids,
            'table_ids': tbl_ids,
            'figures': current_dir['figures'],
            'blocks': current_dir['blocks'],
            'source_url': f"{SOURCE_URLS['or_supplement_pdf']}#page={pdf_pages[0]}",
        })
        current_dir = None
        active_prov_type = None

    def start_directive(instruction: str | None, pdf_page: int, printed_page: str, *, is_part6: bool = False):
        nonlocal current_dir, in_figure, active_prov_type
        finalize_directive()
        in_figure = False
        active_prov_type = None
        current_dir = {
            'part': current_part,
            'chapter': current_chapter,
            'federal_section': current_section['num'] if current_section else None,
            'section_title': current_section['title'] if current_section else 'Oregon Temporary Traffic Control Handbook',
            'instruction': instruction,
            'pdf_pages': [pdf_page],
            'printed_pages': [printed_page],
            'figures': [],
            'blocks': [],
            'is_part6_handbook': is_part6,
        }

    def attach_figures_from_instruction(text: str, pdf_page: int, printed_page: str):
        # Match Figure X-Y or Figure X-Y(OR) with exact boundary so 9E-1 never matches 9E-12
        for key, fig_list in OR_FIGURES_BY_KEY.items():
            if re.search(re.escape(key) + r'(?![0-9A-Za-z(])', text):
                for fg in fig_list:
                    if fg not in current_dir['figures']:
                        current_dir['figures'].append(fg)
                        for p in (fg['pdf_page'],):
                            if p not in current_dir['pdf_pages']:
                                current_dir['pdf_pages'].append(p)
                        if str(fg['printed_page']) not in current_dir['printed_pages']:
                            current_dir['printed_pages'].append(str(fg['printed_page']))

    # Walk PDF pages 8..47 (1-indexed)
    for pno in range(8, 48):
        pg = pages[pno - 1]
        printed_page = pg['printed_page'] or str(pno - 7)
        lines = pg['lines']
        i = 0
        while i < len(lines):
            ln = lines[i]
            spans = ln['spans']
            raw = norm_ws(''.join(s['text'] for s in spans))
            if not raw:
                i += 1
                continue
            x0 = ln['bbox'][0]
            first_font = spans[0]['font']
            first_size = spans[0]['size']

            # 1. PART heading
            m_part = re.fullmatch(r'PART\s+(\d)', raw)
            if m_part and first_size >= 14:
                finalize_directive()
                in_figure = False
                current_part = m_part.group(1)
                current_chapter = None
                current_section = None
                i += 1
                # Skip part subtitle lines (large uppercase centered title)
                while i < len(lines) and lines[i]['spans'][0]['size'] >= 13.5:
                    i += 1
                continue

            # 2. CHAPTER heading
            m_ch = re.match(r'^CHAPTER\s+(\d[A-Z])\.', raw)
            if m_ch and 'Bold' in first_font and first_size >= 11.5:
                finalize_directive()
                in_figure = False
                current_chapter = m_ch.group(1)
                current_section = None
                i += 1
                # Skip wrapped second line of chapter title (centered bold >=11.5)
                while i < len(lines):
                    nxt_raw = norm_ws(''.join(s['text'] for s in lines[i]['spans']))
                    nxt_sp = lines[i]['spans'][0]
                    if 'Bold' in nxt_sp['font'] and nxt_sp['size'] >= 11.5 and lines[i]['bbox'][0] > 100 and not nxt_raw.startswith(('Section ', 'Figure ', '[')):
                        i += 1
                    else:
                        break
                continue

            # 3. Part 6 Oregon Temporary Traffic Control Handbook
            if current_part == '6' and raw == 'OREGON TEMPORARY TRAFFIC CONTROL HANDBOOK':
                current_section = None
                start_directive(None, pno, printed_page, is_part6=True)
                start_block(None, None, None)
                i += 1
                continue

            # 4. "[The Oregon Supplement to the MUTCD makes no changes to Part X.]"
            if raw.startswith('[The Oregon Supplement to the MUTCD makes no changes'):
                i += 1
                continue

            # 5. Section heading (e.g. "Section 2B.19 Yield Here..." or wrapped 2-line heading like 9D.01)
            m_sec = re.match(r'^Section\s+(\d[A-Z]\.\d+)\s+(.+)$', raw)
            if m_sec and 'Bold' in first_font and first_size >= 11.5:
                sec_num, sec_title = m_sec.group(1), m_sec.group(2).strip()
                i += 1
                while i < len(lines):
                    nxt_sp = lines[i]['spans'][0]
                    nxt_raw = norm_ws(''.join(s['text'] for s in lines[i]['spans']))
                    if 'Bold' in nxt_sp['font'] and nxt_sp['size'] >= 11.5 and not nxt_raw.startswith(('[', 'Section ', 'CHAPTER ', 'Figure ')):
                        sec_title = (sec_title + ' ' + nxt_raw).strip()
                        i += 1
                    else:
                        break
                # Special case: Section 8B.28 is preceded by "[Insert Section 8B.28 as shown below after Section 8B.27:]"
                if current_dir and current_dir['instruction'] and 'Insert Section 8B.28' in current_dir['instruction']:
                    current_section = {'num': sec_num, 'title': sec_title}
                    current_dir['federal_section'] = sec_num
                    current_dir['section_title'] = sec_title
                    current_dir['chapter'] = current_chapter or '8B'
                else:
                    finalize_directive()
                    in_figure = False
                    current_section = {'num': sec_num, 'title': sec_title}
                continue

            # 6. Bracketed instruction box: "[Revise ...]" / "[Insert ...]" / "[Replace ...]"
            if raw.startswith('[') and 'Segoe' in first_font:
                inst_text = raw
                while not inst_text.endswith(']') and i + 1 < len(lines):
                    i += 1
                    inst_text = (inst_text + ' ' + norm_ws(''.join(s['text'] for s in lines[i]['spans']))).strip()
                if 'Insert Section 8B.28' in inst_text:
                    current_section = {'num': '8B.28', 'title': 'Private Crossing Sign'}
                    start_directive(inst_text, pno, printed_page)
                    attach_figures_from_instruction('Figure 8B-6(OR) Figure 8B-7(OR)', pno, printed_page)
                elif re.search(r'\[(Revise|Insert|Replace)\s+Figure\s+', inst_text):
                    start_directive(inst_text, pno, printed_page)
                    attach_figures_from_instruction(inst_text, pno, printed_page)
                    in_figure = True
                else:
                    start_directive(inst_text, pno, printed_page)
                i += 1
                continue

            # 7. Figure heading inside 8B.28 (or continuation sheet of Figure 9E-12(OR))
            if re.match(r'^Figure\s+\d[A-Z]-\d+(?:\(OR\))?\.', raw) and 'Bold' in first_font and first_size >= 11.5:
                in_figure = True
                if current_dir:
                    attach_figures_from_instruction(raw, pno, printed_page)
                i += 1
                continue

            if in_figure:
                i += 1
                continue

            if current_dir is None:
                i += 1
                continue

            if pno not in current_dir['pdf_pages']:
                current_dir['pdf_pages'].append(pno)
            if printed_page not in current_dir['printed_pages']:
                current_dir['printed_pages'].append(printed_page)

            # 8. Provision type label line (Standard:, Guidance:, Option:, Support:, or struck/added transition!)
            tokens = [t.rstrip(':') for t in raw.split() if t.rstrip(':')]
            if tokens and all(t in PROV_LABELS for t in tokens) and x0 <= 70:
                label_runs = [[s['kind'], s['text']] for s in spans if s['text']]
                eff_tokens = [
                    t.rstrip(':')
                    for t in runs_effective_text(label_runs).split()
                    if t.rstrip(':') in PROV_LABELS
                ]
                del_tokens = [
                    t.rstrip(':')
                    for t in ' '.join(runs_deleted_fragments(label_runs)).split()
                    if t.rstrip(':') in PROV_LABELS
                ]
                if eff_tokens:
                    new_ptype = eff_tokens[-1]
                    prev_ptype = del_tokens[0] if del_tokens else None
                    start_block(new_ptype, prev_ptype, label_runs)
                else:
                    # Label was purely struck through (e.g., 3B.19 P04 struck "Guidance:",
                    # 8C.03 P02 struck "Option:"), so following text stays in active_prov_type!
                    prev_ptype = del_tokens[0] if del_tokens else None
                    start_block(active_prov_type, prev_ptype, label_runs)
                i += 1
                continue

            # 9. Paragraph number span at left margin (Roboto Condensed ~8pt, x0 ~ 54)
            # Note: PyMuPDF sometimes puts PN and text on separate lines at almost same y0, OR same line!
            is_pn_only = (
                len(spans) <= 2
                and 'Roboto' in first_font
                and re.fullmatch(r'\d{2}[A-Z]?', raw)
            )
            if is_pn_only:
                pn_val = raw
                pn_kind = spans[0]['kind']
                flush_para()
                active_para = {'pn': pn_val, 'pn_kind': pn_kind, 'indent': 0, 'runs': []}
                i += 1
                continue

            # Check if line starts with a Roboto paragraph number span followed by body text
            if 'Roboto' in first_font and re.fullmatch(r'\d{2}[A-Z]?', spans[0]['text'].strip()):
                pn_val = spans[0]['text'].strip()
                pn_kind = spans[0]['kind']
                flush_para()
                rest_runs = [[s['kind'], s['text']] for s in spans[1:] if s['text']]
                active_para = {'pn': pn_val, 'pn_kind': pn_kind, 'indent': 0, 'runs': []}
                if rest_runs:
                    active_para['runs'] = join_line_runs(active_para['runs'], rest_runs)
                i += 1
                continue

            # 10. Sub-item / indented list item or continuation paragraph (e.g. A., B., 1., 2., (a), (b), or indented new para)
            line_runs = [[s['kind'], s['text']] for s in spans if s['text']]
            starts_item = bool(
                re.match(r'^(?:[A-E]\.|[1-9]\.|\([a-z]\))(?:\s|$)', raw)
                and x0 >= 78
            )
            # Indented continuation paragraph inside 4A.03 (x0 >= 158, e.g. "Such vehicular traffic...", "Except when...")
            indented_new_para = (
                active_para is not None
                and active_para['runs']
                and (
                    (x0 >= 155 and not starts_item)
                    or (current_dir['is_part6_handbook'] and x0 >= 85)
                )
            )
            if starts_item or indented_new_para or active_para is None:
                if active_para is not None and active_para['runs']:
                    flush_para()
                if active_para is None:
                    indent = 2 if re.match(r'^(?:[1-9]\.|\([a-z]\))', raw) else (1 if starts_item else 0)
                    active_para = {'pn': None, 'pn_kind': 'same', 'indent': indent, 'runs': []}
                # Check if item marker is alone on its line (like "1." at x=118 with text at x=140 same y)
                active_para['runs'] = join_line_runs(active_para['runs'], line_runs)
                i += 1
                continue

            # Regular wrapped line belonging to active_para
            active_para['runs'] = join_line_runs(active_para['runs'], line_runs)
            i += 1

    finalize_directive()

    return {
        'state': 'OR',
        'state_name': 'Oregon',
        'title': 'Oregon Supplement to the MUTCD (11th Edition including Revision 1)',
        'adoption': {
            'rule_citation': 'OAR 734-020-0005 (under ORS 810.200 and ORS 810.210)',
            'effective_date': 'June 1, 2026',
            'adopted_edition': '11th Edition of the MUTCD including Revision 1 (91 Fed. Reg. 10771, March 5, 2026), the Oregon Supplement to the MUTCD (June 2026), and the Oregon Temporary Traffic Control Handbook (January 2026)',
            'statement': (
                'Under Oregon Revised Statute (ORS) 810.200, the Oregon Transportation Commission adopts '
                'the Manual on Uniform Traffic Control Devices for Streets and Highways (11th Edition, '
                'December 2023, including Revision 1 dated December 2025, 91 Fed. Reg. 10771, March 5, 2026), '
                'the Oregon Supplement to the MUTCD (June 2026), and the Oregon Temporary Traffic Control '
                'Handbook (January 2026) by reference in OAR 734-020-0005, effective June 1, 2026. '
                'ORS 810.210 requires road authorities to place, maintain, and control traffic control devices '
                'that conform to the adopted manuals on all state highways and public roadways under the '
                'jurisdiction of cities and counties in Oregon.'
            ),
            'notation_note': (
                'Per Table I-1 of the Oregon Supplement: sans-serif text in brackets with a grey background '
                'shows instructions on how to apply the Oregon Supplement within the MUTCD; red strikethrough '
                'text shows MUTCD material that the Oregon Supplement removes; blue underlined text shows '
                'material that the Oregon Supplement adds.'
            ),
            'source_url': SOURCE_URLS['or_supplement_pdf'],
            'adoption_page_url': SOURCE_URLS['or_adoption_html'],
        },
        'sources': [manifest['or_supplement_pdf'], manifest['or_adoption_html']],
        'summary': {
            'provision_count': len(provisions),
            'matched_provisions': sum(1 for p in provisions if p['federal_section'] and p['action'] != 'new section'),
            'new_section_provisions': sum(1 for p in provisions if p['action'] == 'new section'),
            'unmatched_provisions': sum(1 for p in provisions if not p['federal_section']),
            'unique_sections': len({p['federal_section'] for p in provisions if p['federal_section']}),
            'figure_images': sum(len(p['figures']) for p in provisions),
        },
        'provisions': provisions,
        'appendix_a_summary_of_changes': appendix_a,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--wa-html', help='Path to downloaded Chapter 468-95 WAC HTML')
    parser.add_argument('--wa-wsr-pdf', help='Path to downloaded WSR 25-20-055 PDF')
    parser.add_argument('--or-pdf', help='Path to downloaded Oregon Supplement PDF')
    parser.add_argument('--or-adoption-html', help='Path to downloaded ODOT MUTCD adoption HTML')
    args = parser.parse_args()

    if any((args.wa_html, args.wa_wsr_pdf, args.or_pdf, args.or_adoption_html)):
        manifest = stage_sources(args)
    else:
        manifest = json.loads((SRC_DIR / 'manifest.json').read_text(encoding='utf-8'))

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    wa = parse_washington(manifest)
    or_data = parse_oregon(manifest)

    (OUT_DIR / 'wa.json').write_text(json.dumps(wa, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    (OUT_DIR / 'or.json').write_text(json.dumps(or_data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')

    print('WA:', wa['summary'])
    print('OR:', or_data['summary'])


if __name__ == '__main__':
    main()
