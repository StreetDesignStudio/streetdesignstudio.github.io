"""Idempotently inject California, Washington, and Oregon MUTCD views, change notices,
and state blocks into Federal MUTCD chapters, wire the shared 'State and federal manuals'
row on all four manual overviews, and generate /wa-mutcd/ and /or-mutcd/ reader pages
from data/state-mutcd/*.json.

Design invariants:
- Never modifies any federal MUTCD heading, paragraph, figure, or existing CA MUTCD badge.
- Never modifies data/state-mutcd/*.json or any official wording.
- Every insertion inside src/content/docs/mutcd/*.md and src/content/docs/ca-mutcd/index.md
  is wrapped in explicit <!--STATE-MUTCD:<TAG>:START--> ... <!--STATE-MUTCD:<TAG>:END--> markers.
- Running this script twice leaves every output file byte-for-byte identical.
- Stripping those markers restores the exact original baseline markdown files.
- Page text carries official rule content and plain navigation labels only:
  no build notes, hashes, or status words.

Usage:
    python3 pipeline/inject_state_mutcd.py
"""
from __future__ import annotations

import html
import json
import re
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = ROOT / 'data/state-mutcd'
MUTCD_DOCS = ROOT / 'src/content/docs/mutcd'
CA_MUTCD_INDEX = ROOT / 'src/content/docs/ca-mutcd/index.md'
WA_DOC = ROOT / 'src/content/docs/wa-mutcd/index.md'
OR_DOC = ROOT / 'src/content/docs/or-mutcd/index.md'

MARKER_RE = re.compile(
    r'<!--STATE-MUTCD:[A-Z0-9_-]+:START-->.*?<!--STATE-MUTCD:[A-Z0-9_-]+:END-->',
    re.S,
)

PROV_CLASS = {
    'Standard': 'std',
    'Guidance': 'gui',
    'Option': 'opt',
    'Support': 'sup',
}

PART_TITLES = {
    '1': 'Part 1 · General',
    '2': 'Part 2 · Signs',
    '3': 'Part 3 · Markings',
    '4': 'Part 4 · Highway Traffic Signals',
    '5': 'Part 5 · Automated Vehicles',
    '6': 'Part 6 · Temporary Traffic Control',
    '7': 'Part 7 · Traffic Control for School Areas',
    '8': 'Part 8 · Traffic Control for Railroad and Light Rail Transit Grade Crossings',
    '9': 'Part 9 · Traffic Control for Bicycle Facilities',
}

# Canonical order everywhere: Federal, then California, Washington, Oregon.
MANUAL_LINKS = (
    ('mutcd', 'Federal MUTCD', '/mutcd/'),
    ('ca-mutcd', 'California MUTCD', '/ca-mutcd/'),
    ('wa-mutcd', 'Washington MUTCD', '/wa-mutcd/'),
    ('or-mutcd', 'Oregon MUTCD Supplement', '/or-mutcd/'),
)

# Chapter-level pointers for state provisions that apply across a chapter/part
# rather than a single federal section (kept in full on /wa-mutcd/ and /or-mutcd/).
WA_CHAPTER_POINTERS = {
    '2d': ('WAC 468-95-140', 'Signing to regional shopping centers (Chapters 2D and 2E)', '/wa-mutcd/#wa-468-95-140'),
    '2e': ('WAC 468-95-140', 'Signing to regional shopping centers (Chapters 2D and 2E)', '/wa-mutcd/#wa-468-95-140'),
    '6h': ('WAC 468-95-305', 'Motorcycle construction warning sign (Figure 6H-1)', '/wa-mutcd/#wa-468-95-305'),
    '7b': ('WAC 468-95-322', 'School bus turn signs (Figure 7B-1 and Table 7B-1)', '/wa-mutcd/#wa-468-95-322'),
}

CA_AMEND_BADGE_RE = re.compile(
    r'<a class="badge ca-amend" href="([^"]+)">([^<]+)</a>'
)

CLOSING_PUNCT = ('.', ',', ';', ':', ')', ']', '?')


def esc(text: str) -> str:
    return html.escape(text, quote=False)


def esc_attr(text: str) -> str:
    return html.escape(text, quote=True)


def sec_anchor(sec: str) -> str:
    return re.sub(r'[^a-z0-9]', '', sec.lower())


def sec_chapter(sec: str) -> str:
    return sec.split('.')[0].lower()


def strip_injected_markers(text: str) -> str:
    """Remove all STATE-MUTCD marked blocks, restoring exact baseline markdown."""
    return MARKER_RE.sub('', text)


def wrap_marker(tag: str, content: str) -> str:
    return f'<!--STATE-MUTCD:{tag}:START-->{content}<!--STATE-MUTCD:{tag}:END-->'


def join_human(items: list[str]) -> str:
    if not items:
        return ''
    if len(items) == 1:
        return items[0]
    if len(items) == 2:
        return f'{items[0]} and {items[1]}'
    return ', '.join(items[:-1]) + f', and {items[-1]}'


def render_other_manuals_nav(current: str, base: str = '') -> str:
    """Shared 'State and federal manuals' row for /mutcd/, /ca-mutcd/, /wa-mutcd/, and /or-mutcd/."""
    items = []
    for slug, label, href in MANUAL_LINKS:
        full_href = f'{base}{href}'
        if slug == current:
            items.append(
                f'<a class="mmn-link is-current" href="{esc_attr(full_href)}" aria-current="page">{esc(label)}</a>'
            )
        else:
            items.append(f'<a class="mmn-link" href="{esc_attr(full_href)}">{esc(label)}</a>')
    return (
        '<nav class="mutcd-manuals-nav" aria-label="State and federal manuals" data-pagefind-ignore>'
        '<span class="mmn-label">State and federal manuals</span>'
        '<div class="mmn-links">' + ''.join(items) + '</div>'
        '</nav>'
    )


# ---------------------------------------------------------------------------
# Change-notice builders (strictly derived from official instruction text only)
# ---------------------------------------------------------------------------

def extract_or_instruction_targets(inst: str) -> tuple[bool, list[str], list[str]]:
    """Extract affected targets strictly from an official bracketed Oregon instruction.

    Returns (whole_section, paragraph_refs, figure_refs).
    Never includes positional locator anchors after 'after' or 'before'.
    Falls back to (True, [], []) whenever the instruction cannot be reduced safely.
    """
    if not inst:
        return (True, [], [])
    s = inst.strip()
    if s.startswith('[') and s.endswith(']'):
        s = s[1:-1].strip()
    s = s.rstrip(':').strip()

    action_part = re.split(
        r'\s+(?:as\s+shown\s+below\b|after\s+|before\s+)',
        s,
        maxsplit=1,
        flags=re.I,
    )[0].strip()

    m_rep = re.fullmatch(
        r'Replace\s+(Figure\s+\d[A-Z]-\d+)\s+in\s+its\s+entirety\s+with\s+(Figure\s+\d[A-Z]-\d+\(OR\))',
        action_part,
        re.I,
    )
    if m_rep:
        return (False, [], [m_rep.group(1)])

    m_fig_rev = re.fullmatch(
        r'Revise\s+(Figure\s+\d[A-Z]-\d+(?:\s+Details?\s+[A-Z0-9,\s]+(?:and\s+[A-Z0-9]+)?)?)',
        action_part,
        re.I,
    )
    if m_fig_rev:
        return (False, [], [re.sub(r'\s+', ' ', m_fig_rev.group(1)).strip()])

    m_fig_ins = re.fullmatch(
        r'Insert\s+(Figure\s+\d[A-Z]-\d+\(OR\))',
        action_part,
        re.I,
    )
    if m_fig_ins:
        return (False, [], [m_fig_ins.group(1)])

    if re.fullmatch(r'Revise\s+Section\s+\d[A-Z]\.\d+', action_part, re.I):
        return (True, [], [])

    m_sec_and_ins = re.fullmatch(
        r'Revise\s+Section\s+\d[A-Z]\.\d+\s+and\s+insert\s+Paragraphs?\s+([0-9A-Z,\s]+(?:and\s+[0-9A-Z]+)?)',
        action_part,
        re.I,
    )
    if m_sec_and_ins:
        nums = re.findall(r'\b\d{2}[A-Z]?\b', m_sec_and_ins.group(1))
        return (True, nums, [])

    m_item = re.fullmatch(
        r'Revise\s+Section\s+\d[A-Z]\.\d+\s+Paragraph\s+(\d{2}[A-Z]?)\s+Item\s+([A-Z](?:\.\d+)?)',
        action_part,
        re.I,
    )
    if m_item:
        return (False, [f'{m_item.group(1)} Item {m_item.group(2)}'], [])

    m_rev_p = re.fullmatch(
        r'Revise\s+Section\s+\d[A-Z]\.\d+\s+Paragraphs?\s+([0-9A-Z,\s]+?(?:and\s+[0-9A-Z]+)?)'
        r'(?:\s+and\s+insert\s+Paragraphs?\s+([0-9A-Z,\s]+?(?:and\s+[0-9A-Z]+)?))?',
        action_part,
        re.I,
    )
    if m_rev_p:
        nums = re.findall(r'\b\d{2}[A-Z]?\b', m_rev_p.group(1))
        if m_rev_p.group(2):
            nums += re.findall(r'\b\d{2}[A-Z]?\b', m_rev_p.group(2))
        if nums:
            return (False, nums, [])

    m_ins_p = re.fullmatch(
        r'Insert\s+Paragraphs?\s+([0-9A-Z,\s]+?(?:and\s+[0-9A-Z]+)?)',
        action_part,
        re.I,
    )
    if m_ins_p:
        nums = re.findall(r'\b\d{2}[A-Z]?\b', m_ins_p.group(1))
        if nums:
            return (False, nums, [])

    return (True, [], [])


def build_or_change_notice(provs: list[dict]) -> str:
    """Build a concise, strictly instruction-grounded Oregon change notice sentence."""
    whole_sec = False
    p_refs: list[str] = []
    fig_refs: list[str] = []
    for p in provs:
        ws, pr, fr = extract_or_instruction_targets(p.get('instruction') or '')
        if ws:
            whole_sec = True
        for x in pr:
            if x not in p_refs:
                p_refs.append(x)
        for f in fr:
            if f not in fig_refs:
                fig_refs.append(f)

    clauses: list[str] = []
    if whole_sec:
        clauses.append('this section')

    plain_ps = [x for x in p_refs if ' Item ' not in x]
    item_ps = [x for x in p_refs if ' Item ' in x]

    if item_ps:
        by_p: dict[str, list[str]] = defaultdict(list)
        for x in item_ps:
            pn, it = x.split(' Item ', 1)
            by_p[pn].append(it)
        for pn, its in by_p.items():
            if len(its) == 1:
                clauses.append(f'Paragraph {pn} Item {its[0]}')
            else:
                clauses.append(f'Paragraph {pn} Items {join_human(its)}')

    if plain_ps:
        if len(plain_ps) == 1:
            clauses.append(f'Paragraph {plain_ps[0]}')
        else:
            clauses.append(f'Paragraphs {join_human(plain_ps)}')

    clauses.extend(fig_refs)
    if not clauses:
        return 'Oregon changes this section.'

    all_insert = (
        not whole_sec
        and all((p.get('instruction') or '').strip().lower().startswith('[insert ') for p in provs)
    )
    verb = 'adds' if all_insert else 'changes'
    return f'Oregon {verb} {join_human(clauses)}.'


def extract_wa_instruction_targets(prov: dict) -> tuple[bool, list[str], list[str]]:
    """Extract affected targets strictly from official WAC 468-95 instruction text."""
    insts = []
    if prov.get('instruction'):
        insts.append(prov['instruction'])
    for b in prov.get('blocks', []):
        if b.get('kind') == 'instruction':
            insts.append(b['text'])
    if not insts:
        return (True, [], [])

    whole_sec = False
    refs: list[str] = []
    figs_tbls: list[str] = []

    for inst in insts:
        for m in re.finditer(r'\b(Table\s+\d[A-Z]-\d+|Figure\s+\d[A-Z]-\d+)\b', inst):
            val = m.group(1)
            if val not in figs_tbls:
                figs_tbls.append(val)

        m_def = re.search(r'definition\s+number\s+(\d+).*?Subsection\s+(\([a-z]\))', inst, re.I)
        if m_def:
            refs.append(f'definition number {m_def.group(1)}, Subsection {m_def.group(2)}')
            continue

        m_pi = re.search(r'paragraph\s+(\d{2}|[A-Z])\b.*?item\s+([A-Z]\.\d+)\b', inst, re.I)
        if m_pi:
            refs.append(f'Paragraph {m_pi.group(1)} Item {m_pi.group(2)}')
            continue

        m_item_only = re.search(r'\bitem\s+([A-Z]\.\d+)\b', inst, re.I)
        if m_item_only:
            refs.append(f'Item {m_item_only.group(1)}')
            continue

        m_ps = re.search(r'paragraphs?\s+(\d{2}\s+and\s+\d{2}|\d{2}|[A-Z])\b', inst, re.I)
        if m_ps:
            for tok in re.findall(r'\b(?:\d{2}|[A-Z])\b', m_ps.group(1)):
                refs.append(f'P:{tok}')
            continue

        if re.search(r'Section\s+\d[A-Z]\.\d+', inst, re.I) or not figs_tbls:
            whole_sec = True

    return (whole_sec, refs, figs_tbls)


def build_wa_change_notice(provs: list[dict]) -> str:
    """Build a concise, strictly instruction-grounded Washington change notice sentence."""
    whole_sec = False
    refs: list[str] = []
    figs_tbls: list[str] = []
    for p in provs:
        ws, r, ft = extract_wa_instruction_targets(p)
        if ws:
            whole_sec = True
        for x in r:
            if x not in refs:
                refs.append(x)
        for x in ft:
            if x not in figs_tbls:
                figs_tbls.append(x)

    clauses: list[str] = []
    if whole_sec:
        clauses.append('this section')
    plain_ps = [x[2:] for x in refs if x.startswith('P:')]
    other_refs = [x for x in refs if not x.startswith('P:')]
    if plain_ps:
        if len(plain_ps) == 1:
            clauses.append(f'Paragraph {plain_ps[0]}')
        else:
            clauses.append(f'Paragraphs {join_human(plain_ps)}')
    clauses.extend(other_refs)
    clauses.extend(figs_tbls)

    if not clauses:
        return 'Washington changes this section.'
    return f'Washington changes {join_human(clauses)}.'


# ---------------------------------------------------------------------------
# Run, table, figure, and rule-body renderers
# ---------------------------------------------------------------------------

def render_wa_runs(runs: list[list[str]]) -> str:
    out = []
    for style, text in runs:
        t = esc(text)
        if style == 'sc':
            out.append(f'<span class="sc">{t}</span>')
        elif style == 'i':
            out.append(f'<em>{t}</em>')
        else:
            out.append(t)
    return ''.join(out)


def _next_non_del_text(runs: list[list[str]], start_idx: int) -> str:
    for j in range(start_idx, len(runs)):
        if runs[j][0] != 'del' and runs[j][1]:
            return runs[j][1]
    return ''


def _prev_non_del_text(runs: list[list[str]], end_idx: int) -> str:
    for j in range(end_idx, -1, -1):
        if runs[j][0] != 'del' and runs[j][1]:
            return runs[j][1]
    return ''


def render_or_runs(runs: list[list[str]]) -> str:
    """Render Oregon Table I-1 runs with clean boundary spacing for CSS-only Clean text mode.

    Never edits or drops any word:
    - If a deleted run starts with whitespace between two non-space non-deleted runs
      (e.g. 'the' + del(' yield (') + 'stop'), keep that leading space outside <del>
      so hiding <del> never glues two words together.
    - If a non-deleted run ends with a space directly before a deleted run followed by
      closing punctuation (.,;:)?]), wrap that single space in <span class="or-del-sp">
      so Marked mode shows the exact space and Clean mode hides it cleanly.
    """
    # Step 1: Adjust leading-space boundary on del runs that sit between two non-space kept runs.
    adjusted: list[list[str]] = []
    for i, (style, text) in enumerate(runs):
        if style == 'del' and text.startswith(' ') and text.strip():
            prev_t = _prev_non_del_text(runs, i - 1)
            next_t = _next_non_del_text(runs, i + 1)
            if prev_t and not prev_t[-1].isspace() and next_t and not next_t[0].isspace() and not next_t.startswith(CLOSING_PUNCT):
                adjusted.append(['same', ' '])
                adjusted.append(['del', text[1:]])
                continue
        adjusted.append([style, text])

    # Step 2: Emit HTML, tagging boundary spaces before del runs that precede closing punctuation.
    out = []
    n = len(adjusted)
    for i, (style, text) in enumerate(adjusted):
        if style == 'del':
            out.append(f'<del class="or-del" data-pagefind-ignore>{esc(text)}</del>')
            continue

        # Check if this non-del run ends with a space immediately preceding a del run
        # whose next non-del run starts with closing punctuation.
        split_trailing_sp = False
        if text.endswith(' ') and i + 1 < n and adjusted[i + 1][0] == 'del':
            after_del = _next_non_del_text(adjusted, i + 2)
            if after_del and after_del[0] in CLOSING_PUNCT:
                split_trailing_sp = True

        if split_trailing_sp:
            head = text[:-1]
            if head:
                if style == 'ins':
                    out.append(f'<ins class="or-ins">{esc(head)}</ins>')
                else:
                    out.append(esc(head))
            out.append('<span class="or-del-sp"> </span>')
        else:
            t = esc(text)
            if style == 'ins':
                out.append(f'<ins class="or-ins">{t}</ins>')
            else:
                out.append(t)
    return ''.join(out)


def render_wa_table(table: dict, caption_html: str = '') -> str:
    rows_html = []
    for row in table['rows']:
        cells = []
        for cell in row:
            attrs = []
            if cell.get('colspan'):
                attrs.append(f'colspan="{int(cell["colspan"])}"')
            if cell.get('rowspan'):
                attrs.append(f'rowspan="{int(cell["rowspan"])}"')
            attr_str = (' ' + ' '.join(attrs)) if attrs else ''
            cells.append(f'<td{attr_str}>{esc(cell["text"])}</td>')
        rows_html.append('<tr>' + ''.join(cells) + '</tr>')
    cap_tag = f'<caption>{caption_html}</caption>' if caption_html else ''
    return f'<div class="wa-table-wrap"><table class="wa-table">{cap_tag}<tbody>' + ''.join(rows_html) + '</tbody></table></div>'


def render_wa_rule_body(prov: dict) -> str:
    """Render the exact rule text of a single WAC 468-95 section inside [data-state-text]."""
    parts = []
    if prov.get('instruction'):
        inst_html = render_wa_runs(prov['instruction_runs']) if prov.get('instruction_runs') else esc(prov['instruction'])
        parts.append(f'<p class="state-inst">{inst_html}</p>')

    blocks = prov['blocks']
    i = 0
    while i < len(blocks):
        blk = blocks[i]
        if blk.get('kind') == 'instruction':
            inst_html = render_wa_runs(blk['runs']) if blk.get('runs') else esc(blk['text'])
            parts.append(f'<p class="state-inst">{inst_html}</p>')
            i += 1
            continue

        # When a plain single-paragraph title directly precedes a WAC table (WAC 468-95-300),
        # promote it into a real <caption> on the table (preserving every word verbatim).
        if (
            not blk.get('table')
            and not blk.get('provision_type')
            and len(blk.get('paragraphs', [])) == 1
            and not blk['paragraphs'][0].get('pn')
            and i + 1 < len(blocks)
            and blocks[i + 1].get('table')
        ):
            caption_html = render_wa_runs(blk['paragraphs'][0]['runs'])
            parts.append(render_wa_table(blocks[i + 1]['table'], caption_html=caption_html))
            i += 2
            continue

        if blk.get('table'):
            parts.append(render_wa_table(blk['table']))
            i += 1
            continue

        ptype = blk.get('provision_type')
        paras_html = []
        for pa in blk.get('paragraphs', []):
            runs_html = render_wa_runs(pa['runs'])
            if pa.get('pn'):
                paras_html.append(f'<p><span class="pn">{esc(pa["pn"])}</span> {runs_html}</p>')
            else:
                paras_html.append(f'<p class="no-pn">{runs_html}</p>')
        if ptype and ptype in PROV_CLASS:
            cls = PROV_CLASS[ptype]
            label_html = (
                f'<div class="prov-label state-colon">{esc(ptype)}:</div>'
                if blk.get('label_printed')
                else ''
            )
            parts.append(f'<div class="prov {cls}">{label_html}' + ''.join(paras_html) + '</div>')
        else:
            parts.append('<div class="state-plain">' + ''.join(paras_html) + '</div>')
        i += 1

    return f'<div class="state-rule-text" data-state-text="{esc_attr(prov["id"])}">' + ''.join(parts) + '</div>'


def render_wa_history(history: str) -> str:
    """Wrap bracketed WAC statutory history in a closed disclosure (open in print)."""
    return (
        '<details class="state-history-details">'
        '<summary>Rule history</summary>'
        f'<p class="state-history">{esc(history)}</p>'
        '</details>'
    )


def render_or_figure(fig: dict, fig_meta: dict[str, dict], id_prefix: str = 'fig-or-') -> str:
    img_path = fig['image']
    meta = fig_meta.get(img_path, {})
    w_attr = f' width="{meta["width"]}" height="{meta["height"]}"' if meta.get('width') and meta.get('height') else ''
    slug = Path(img_path).stem.removeprefix('fig-')
    fig_id = f'{id_prefix}{slug}'
    title = fig['title']
    page_note = f'OR Supplement p. {fig["printed_page"]}' if fig.get('printed_page') else 'OR Supplement'
    return (
        f'<figure class="mfig state-fig" id="{esc_attr(fig_id)}">'
        f'<a class="state-fig-link" href="{esc_attr(img_path)}" target="_blank" rel="noopener" '
        f'aria-label="Open {esc_attr(title)} larger">'
        f'<img loading="lazy" src="{esc_attr(img_path)}"{w_attr} alt="{esc_attr(title)}">'
        f'</a>'
        f'<figcaption>{esc(title)} <span class="src-page">{esc(page_note)}</span></figcaption>'
        f'<div class="state-fig-foot" data-pagefind-ignore>'
        f'<a class="state-fig-zoom" href="{esc_attr(img_path)}" target="_blank" rel="noopener">View full sheet</a>'
        f'</div>'
        f'</figure>'
    )


def or_provs_have_markup(provs: list[dict]) -> bool:
    for p in provs:
        for blk in p.get('blocks', []):
            for st, _ in blk.get('label_runs') or []:
                if st in ('del', 'ins'):
                    return True
            for pa in blk.get('paragraphs', []):
                if pa.get('pn_kind') == 'ins':
                    return True
                for st, _ in pa.get('runs', []):
                    if st in ('del', 'ins'):
                        return True
    return False


def render_or_mode_bar(sticky: bool = False) -> str:
    cls = 'or-mode-bar or-mode-sticky' if sticky else 'or-mode-bar'
    return (
        f'<div class="{cls}" role="group" aria-label="Oregon text display" data-pagefind-ignore>'
        f'<div class="or-mode-btns">'
        f'<button type="button" class="or-mode-btn on" data-or-text-choice="marked" aria-pressed="true">Marked</button>'
        f'<button type="button" class="or-mode-btn" data-or-text-choice="clean" aria-pressed="false">Clean text</button>'
        f'</div>'
        f'<span class="or-mode-note">Marked text is the official Oregon Supplement presentation.</span>'
        f'</div>'
    )


def render_or_directive_body(prov: dict, fig_meta: dict[str, dict], fig_id_prefix: str = 'fig-or-') -> str:
    """Render one Oregon Supplement directive (instruction, styled .prov blocks, and figures)."""
    parts = []
    if prov.get('instruction'):
        parts.append(f'<p class="or-inst">{esc(prov["instruction"])}</p>')

    for blk in prov.get('blocks', []):
        ptype = blk.get('provision_type')
        paras_html = []
        for pa in blk.get('paragraphs', []):
            runs_html = render_or_runs(pa['runs'])
            all_del = bool(pa['runs']) and all(st == 'del' or not txt.strip() for st, txt in pa['runs'])
            indent = pa.get('indent', 0)
            pn = pa.get('pn')
            pn_kind = pa.get('pn_kind', 'same')
            classes = []
            if indent == 1:
                classes.append('or-ind1')
            elif indent >= 2:
                classes.append('or-ind2')
            elif not pn:
                classes.append('no-pn')
            if all_del:
                classes.append('or-p-del')
            cls_attr = f' class="{" ".join(classes)}"' if classes else ''
            if pn:
                pn_cls = 'pn or-pn-ins' if pn_kind == 'ins' else 'pn'
                paras_html.append(f'<p{cls_attr}><span class="{pn_cls}">{esc(pn)}</span> {runs_html}</p>')
            else:
                paras_html.append(f'<p{cls_attr}>{runs_html}</p>')

        if ptype and ptype in PROV_CLASS:
            cls = PROV_CLASS[ptype]
            label_html = ''
            if blk.get('label_runs'):
                lbl_del = all(st == 'del' or not txt.strip() for st, txt in blk['label_runs'])
                lbl_cls = 'prov-label state-colon or-lbl-del' if lbl_del else 'prov-label state-colon'
                label_html = f'<div class="{lbl_cls}">{render_or_runs(blk["label_runs"])}</div>'
            parts.append(f'<div class="prov {cls}">{label_html}' + ''.join(paras_html) + '</div>')
        else:
            parts.append('<div class="state-plain">' + ''.join(paras_html) + '</div>')

    text_div = f'<div class="state-rule-text" data-state-text="{esc_attr(prov["id"])}">' + ''.join(parts) + '</div>'

    figs = prov.get('figures') or []
    if figs:
        fig_html = ''.join(render_or_figure(f, fig_meta, fig_id_prefix) for f in figs)
        wrap_cls = 'state-fig-stack' if len(figs) > 1 else 'state-fig-single'
        return text_div + f'<div class="{wrap_cls}">{fig_html}</div>'
    return text_div


def format_page_span(pages: list[int]) -> str:
    uniq = sorted(set(pages))
    if not uniq:
        return ''
    if len(uniq) == 1:
        return f'p. {uniq[0]}'
    if uniq[-1] - uniq[0] + 1 == len(uniq):
        return f'pp. {uniq[0]}&ndash;{uniq[-1]}'
    return 'pp. ' + ', '.join(str(p) for p in uniq)


def render_inline_wa_block(sec: str, provs: list[dict]) -> str:
    anchor = sec_anchor(sec)
    cites = ', '.join(p['state_citation'] for p in provs)
    first_src = provs[0]['source_url']
    first_reader = f'/wa-mutcd/#{provs[0]["id"]}'
    entries = []
    for p in provs:
        sub = ''
        if len(provs) > 1:
            sub = (
                f'<div class="state-subhead">'
                f'<span class="state-subhead-title"><strong>{esc(p["state_citation"])}</strong> &middot; {esc(p["title"])}</span>'
                f'<span class="state-sublinks">'
                f'<a href="/wa-mutcd/#{esc_attr(p["id"])}">WA MUTCD</a> &middot; '
                f'<a href="{esc_attr(p["source_url"])}" rel="noopener">Official WAC</a>'
                f'</span></div>'
            )
        entries.append(f'<div class="state-entry" id="in-{esc_attr(p["id"])}">{sub}{render_wa_rule_body(p)}</div>')

    if len(provs) == 1:
        cite_el = f'<a class="state-cite-link" href="{esc_attr(first_reader)}">{esc(provs[0]["state_citation"])}</a>'
        title_el = f'<span class="state-cite-title">{esc(provs[0]["title"])}</span>'
        src_link = f'<a class="state-src" href="{esc_attr(first_src)}" rel="noopener">Official WAC</a>'
    else:
        cite_el = f'<span class="state-cite-link">{esc(cites)}</span>'
        title_el = ''
        src_link = '<a class="state-src" href="/wa-mutcd/#part-7">WA MUTCD</a>'

    return (
        f'<section id="wa-{anchor}" class="state-mutcd state-wa" data-state="wa" aria-label="Washington modification to Section {esc_attr(sec)}">'
        f'<div class="state-head" data-pagefind-ignore>'
        f'<div class="state-head-top">'
        f'<span class="state-tag state-tag-wa">Washington</span>'
        f'{cite_el}'
        f'{src_link}'
        f'</div>'
        f'{title_el}'
        f'</div>'
        f'<div class="state-body">{"".join(entries)}</div>'
        f'</section>'
    )


def render_inline_or_block(sec: str, provs: list[dict], fig_meta: dict[str, dict]) -> str:
    anchor = sec_anchor(sec)
    pages = [pg for p in provs for pg in p.get('printed_pages', [])]
    pg_span = format_page_span(pages)
    first_pdf = provs[0]['source_url']
    is_new = any(p.get('action') == 'new section' for p in provs)
    reader_href = f'/or-mutcd/#or-sec-{anchor}'
    entries = [
        f'<div class="state-entry">{render_or_directive_body(p, fig_meta, fig_id_prefix="fig-or-")}</div>'
        for p in provs
    ]
    cls = 'state-mutcd state-or state-new-section' if is_new else 'state-mutcd state-or'
    new_heading = (
        f'<h3 class="state-new-heading">Section {esc(sec)} {esc(provs[0]["section_title"])}</h3>'
        if is_new
        else ''
    )
    pre_anchor = f'<span id="{anchor}" class="anchor"></span>' if is_new else ''
    cite_label = f'<a class="state-cite-link" href="{esc_attr(reader_href)}">Supplement</a>' + (
        f'<span class="state-cite-page">&middot; {pg_span}</span>' if pg_span else ''
    )
    mode_bar = render_or_mode_bar(sticky=False) if or_provs_have_markup(provs) else ''
    return (
        f'{pre_anchor}'
        f'<section id="or-{anchor}" class="{cls}" data-state="or" aria-label="Oregon Supplement for Section {esc_attr(sec)}">'
        f'<div class="state-head" data-pagefind-ignore>'
        f'<div class="state-head-top">'
        f'<span class="state-tag state-tag-or">Oregon</span>'
        f'<span class="state-cite">{cite_label}</span>'
        f'<a class="state-src" href="{esc_attr(first_pdf)}" rel="noopener">Official PDF</a>'
        f'</div>'
        f'</div>'
        f'{mode_bar}'
        f'{new_heading}'
        f'<div class="state-body">{"".join(entries)}</div>'
        f'</section>'
    )


def render_changed_strip(state_code: str, secs: list[str]) -> str:
    if not secs:
        return ''
    n = len(secs)
    noun = 'section' if n == 1 else 'sections'
    links = ', '.join(
        f'<a href="#{esc_attr(sec_anchor(s))}">{esc(s)}</a>'
        for s in secs
    )
    return (
        f'<div class="state-changed-strip state-changed-{state_code}" '
        f'data-changed-for="{state_code}" data-pagefind-ignore>'
        f'<span class="scs-head">{n} {noun} changed:</span> '
        f'<span class="scs-links">{links}</span>'
        f'</div>'
    )


def render_state_bar(
    ch_code: str,
    ca_secs: list[str],
    wa_secs: list[str],
    or_secs: list[str],
) -> str:
    has_ca = bool(ca_secs)
    has_wa = bool(wa_secs)
    has_or = bool(or_secs)

    strips_and_notes: list[str] = []

    # 1. California changed-sections strip or calm empty note
    if has_ca:
        strips_and_notes.append(render_changed_strip('ca', ca_secs))
    else:
        strips_and_notes.append(
            '<p class="state-ch-note" data-ch-note="ca" data-pagefind-ignore>'
            'No California amendments in this chapter. '
            '<a href="/ca-mutcd/">Open California MUTCD</a>.'
            '</p>'
        )

    # 2. Washington changed-sections strip + chapter-wide pointer or empty note
    if has_wa:
        strips_and_notes.append(render_changed_strip('wa', wa_secs))
    wa_ptr = WA_CHAPTER_POINTERS.get(ch_code)
    if wa_ptr:
        cite, label, href = wa_ptr
        strips_and_notes.append(
            f'<p class="state-ch-note" data-ch-note="wa" data-pagefind-ignore>'
            f'Washington also has chapter-wide rule <a href="{esc_attr(href)}">{esc(cite)} ({esc(label)})</a>.'
            f'</p>'
        )
    elif not has_wa:
        strips_and_notes.append(
            '<p class="state-ch-note" data-ch-note="wa" data-pagefind-ignore>'
            'No section-level Washington modifications in this chapter. '
            '<a href="/wa-mutcd/">View all Washington MUTCD rules</a>.'
            '</p>'
        )

    # 3. Oregon changed-sections strip + Part 6 OTTCH or empty note
    if has_or:
        strips_and_notes.append(render_changed_strip('or', or_secs))
    if ch_code.startswith('6'):
        strips_and_notes.append(
            '<p class="state-ch-note" data-ch-note="or" data-pagefind-ignore>'
            'Oregon Part 6 references the <a href="/or-mutcd/#or-part6-ottch">Oregon Temporary Traffic Control Handbook (OTTCH)</a> '
            'for work zones of 72 hours or less.'
            '</p>'
        )
    elif not has_or:
        strips_and_notes.append(
            '<p class="state-ch-note" data-ch-note="or" data-pagefind-ignore>'
            'No section-level Oregon Supplement modifications in this chapter. '
            '<a href="/or-mutcd/">View the Oregon MUTCD Supplement</a>.'
            '</p>'
        )

    ca_ids = ','.join(sec_anchor(s) for s in ca_secs)
    wa_ids = ','.join(sec_anchor(s) for s in wa_secs)
    or_ids = ','.join(sec_anchor(s) for s in or_secs)

    bar_html = (
        f'\n<div class="mutcd-state-bar" role="region" aria-label="State MUTCD view" '
        f'data-ch="{esc_attr(ch_code)}" '
        f'data-has-ca="{"1" if has_ca else "0"}" '
        f'data-has-wa="{"1" if has_wa else "0"}" '
        f'data-has-or="{"1" if has_or else "0"}" '
        f'data-changed-ca="{esc_attr(ca_ids)}" '
        f'data-changed-wa="{esc_attr(wa_ids)}" '
        f'data-changed-or="{esc_attr(or_ids)}" '
        f'data-pagefind-ignore>'
        f'<span class="msb-label">View</span>'
        f'<div class="msb-group" role="group" aria-label="Select federal or state view">'
        f'<button type="button" class="msb-btn" data-state-choice="fed" aria-label="Federal only" aria-pressed="false">'
        f'<span class="msb-full">Federal only</span><span class="msb-short" aria-hidden="true">Federal</span></button>'
        f'<button type="button" class="msb-btn" data-state-choice="ca" aria-label="California" aria-pressed="false">'
        f'<span class="msb-full">California</span><span class="msb-short" aria-hidden="true">CA</span></button>'
        f'<button type="button" class="msb-btn" data-state-choice="wa" aria-label="Washington" aria-pressed="false">'
        f'<span class="msb-full">Washington</span><span class="msb-short" aria-hidden="true">WA</span></button>'
        f'<button type="button" class="msb-btn" data-state-choice="or" aria-label="Oregon" aria-pressed="false">'
        f'<span class="msb-full">Oregon</span><span class="msb-short" aria-hidden="true">OR</span></button>'
        f'</div>'
        f'<div class="msb-step" data-msb-step hidden>'
        f'<button type="button" class="msb-step-btn" data-step="-1" aria-label="Previous changed section" title="Previous changed section">&lsaquo;<span class="msb-step-txt"> Prev</span></button>'
        f'<button type="button" class="msb-step-btn" data-step="1" aria-label="Next changed section" title="Next changed section"><span class="msb-step-txt">Next </span>&rsaquo;</button>'
        f'</div>'
        f'<span class="msb-links"><a href="/ca-mutcd/">CA</a> &middot; <a href="/wa-mutcd/">WA</a> &middot; <a href="/or-mutcd/">OR</a></span>'
        f'</div>'
    )
    return bar_html + ''.join(strips_and_notes)


def inject_overview_manuals_nav(path: Path, current: str) -> None:
    """Idempotently place the shared 'State and federal manuals' row on a manual overview page."""
    original = strip_injected_markers(path.read_text(encoding='utf-8'))
    srcbar_m = re.search(r'<div class="srcbar">.*?</div>', original)
    if not srcbar_m:
        raise RuntimeError(f'Missing .srcbar in {path}')
    nav_marked = wrap_marker('MANUALS-NAV', '\n\n' + render_other_manuals_nav(current))
    updated = original[:srcbar_m.end()] + nav_marked + original[srcbar_m.end():]
    if updated != path.read_text(encoding='utf-8'):
        path.write_text(updated, encoding='utf-8')


def inject_mutcd_chapters(wa_data: dict, or_data: dict, fig_meta: dict[str, dict]) -> dict:
    wa_by_sec: dict[str, list[dict]] = defaultdict(list)
    for p in wa_data['provisions']:
        if p.get('federal_section'):
            wa_by_sec[p['federal_section']].append(p)

    or_by_sec: dict[str, list[dict]] = defaultdict(list)
    or_new_by_ch: dict[str, list[tuple[str, list[dict]]]] = defaultdict(list)
    or_new_secs: dict[str, list[dict]] = defaultdict(list)
    for p in or_data['provisions']:
        sec = p.get('federal_section')
        if not sec:
            continue
        if p.get('action') == 'new section':
            or_new_secs[sec].append(p)
        else:
            or_by_sec[sec].append(p)
    for sec, plist in or_new_secs.items():
        or_new_by_ch[sec_chapter(sec)].append((sec, plist))

    stats = {
        'chapters_updated': 0,
        'ca_notices': 0,
        'wa_blocks': 0,
        'or_blocks': 0,
        'new_sections': 0,
    }

    for path in sorted(MUTCD_DOCS.glob('*.md')):
        if path.name == 'index.md':
            continue
        ch_code = path.stem.lower()
        original = strip_injected_markers(path.read_text(encoding='utf-8'))

        # Identify every federal section in this chapter and any existing 'ca-amend' badge target.
        h2_matches = list(re.finditer(r'^## (\d[A-Z]\.\d+)\b[^\n]*$', original, re.M))
        ch_secs = [m.group(1) for m in h2_matches]

        ca_amend_by_sec: dict[str, str] = {}
        for idx, m in enumerate(h2_matches):
            sec = m.group(1)
            sec_start = m.end()
            next_bound = re.search(
                r'\n(?:<span id="[^"]+" class="anchor"></span>|<div class="subch">)',
                original[sec_start:],
            )
            sec_end = sec_start + next_bound.start() if next_bound else len(original)
            sec_slice = original[sec_start:sec_end]
            meta_m = re.search(r'<div class="secmeta">(.*?)</div>', sec_slice)
            if meta_m:
                ca_m = CA_AMEND_BADGE_RE.search(meta_m.group(1))
                if ca_m:
                    ca_amend_by_sec[sec] = ca_m.group(1)

        ca_secs = [s for s in ch_secs if s in ca_amend_by_sec]
        wa_secs = [s for s in ch_secs if s in wa_by_sec]
        or_secs = [s for s in ch_secs if s in or_by_sec] + [
            new_sec for new_sec, _ in or_new_by_ch.get(ch_code, [])
        ]

        # 1. Insert sticky state-choice bar + changed-sections strip directly after <div class="srcbar">...</div>
        srcbar_m = re.search(r'<div class="srcbar">.*?</div>', original)
        if not srcbar_m:
            raise RuntimeError(f'Missing .srcbar in {path}')
        bar_marked = wrap_marker('BAR', render_state_bar(ch_code, ca_secs, wa_secs, or_secs))
        text = original[:srcbar_m.end()] + bar_marked + original[srcbar_m.end():]

        # 2. Insert CA / WA / OR chips inside .sec-toc list items glued to last word of title
        #    (and new Oregon section TOC items like 8B.28). Order: CA, WA, OR.
        toc_m = re.search(r'(<details class="sec-toc"[^>]*>.*?<ul>)(.*?)(</ul></details>)', text, re.S)
        if toc_m:
            toc_inner = toc_m.group(2)
            for sec in ch_secs:
                anchor = sec_anchor(sec)
                chips = []
                if sec in ca_amend_by_sec:
                    chips.append('<span class="toc-chip" data-state="ca">&#8288;<span class="badge ca-amend">CA</span></span>')
                if sec in wa_by_sec:
                    chips.append('<span class="toc-chip" data-state="wa">&#8288;<span class="badge wa-amend">WA</span></span>')
                if sec in or_by_sec:
                    chips.append('<span class="toc-chip" data-state="or">&#8288;<span class="badge or-amend">OR</span></span>')
                if not chips:
                    continue
                li_pat = re.compile(rf'(<li><a href="#{re.escape(anchor)}">.*?)(</li>)')
                badge_html = wrap_marker(
                    'TOC-BADGE',
                    '<span class="toc-chips" data-pagefind-ignore>' + ''.join(chips) + '</span>',
                )
                toc_inner, n = li_pat.subn(lambda m, b=badge_html: m.group(1) + b + m.group(2), toc_inner, count=1)
                if n != 1:
                    raise RuntimeError(f'Could not find TOC entry for {sec} in {path}')
            for new_sec, plist in or_new_by_ch.get(ch_code, []):
                new_anchor = sec_anchor(new_sec)
                new_title = plist[0]['section_title']
                new_li = wrap_marker(
                    'TOC-NEW',
                    f'<li class="state-toc-item" data-state="or">'
                    f'<a href="#{new_anchor}">{esc(new_sec)} {esc(new_title)}</a>'
                    f'<span class="toc-chips" data-pagefind-ignore>'
                    f'<span class="toc-chip" data-state="or">&#8288;<span class="badge or-amend">OR new</span></span>'
                    f'</span></li>',
                )
                toc_inner += new_li
            text = text[:toc_m.start(2)] + toc_inner + text[toc_m.end(2):]

        # 3. For each affected federal section (CA, WA, or OR), insert:
        #    - WA / OR badges in .secmeta (existing CA badges untouched)
        #    - Top-of-section change notices directly under .secmeta (CA, WA, OR order)
        #    - WA / OR full rule blocks after the section's last .prov block
        #    Walk from end to start so character offsets never shift earlier sections.
        h2_matches = list(re.finditer(r'^## (\d[A-Z]\.\d+)\b[^\n]*$', text, re.M))
        for idx in range(len(h2_matches) - 1, -1, -1):
            m = h2_matches[idx]
            sec = m.group(1)
            ca_href = ca_amend_by_sec.get(sec)
            wa_list = wa_by_sec.get(sec)
            or_list = or_by_sec.get(sec)
            if not ca_href and not wa_list and not or_list:
                continue

            sec_start = m.end()
            next_bound = re.search(
                r'\n(?:<span id="[^"]+" class="anchor"></span>|<div class="subch">)',
                text[sec_start:],
            )
            sec_end = sec_start + next_bound.start() if next_bound else len(text)
            sec_body = text[sec_start:sec_end]
            anchor = sec_anchor(sec)

            # 3a. Insert WA / OR full blocks after last standalone </div> closing a .prov block
            if wa_list or or_list:
                closings = list(re.finditer(r'^</div>$', sec_body, re.M))
                if not closings:
                    raise RuntimeError(f'No closing </div> for .prov in {sec} ({path})')
                ins_pos = closings[-1].end()
                blocks = []
                if wa_list:
                    blocks.append(render_inline_wa_block(sec, wa_list))
                    stats['wa_blocks'] += 1
                if or_list:
                    blocks.append(render_inline_or_block(sec, or_list, fig_meta))
                    stats['or_blocks'] += 1
                block_marked = wrap_marker('BLOCK', '\n' + '\n'.join(blocks))
                sec_body = sec_body[:ins_pos] + block_marked + sec_body[ins_pos:]

            # 3b. Build top-of-section change notices in canonical order: California, Washington, Oregon
            notice_items = []
            if ca_href:
                notice_items.append(
                    f'<p class="state-notice state-notice-ca" data-state="ca">'
                    f'<span class="state-notice-text">California amends this section.</span> '
                    f'<a class="state-notice-link" href="{esc_attr(ca_href)}">Read CA MUTCD {esc(sec)}</a>.'
                    f'</p>'
                )
                stats['ca_notices'] += 1
            if wa_list:
                wa_notice = build_wa_change_notice(wa_list)
                notice_items.append(
                    f'<p class="state-notice state-notice-wa" data-state="wa">'
                    f'<span class="state-notice-text">{esc(wa_notice)}</span> '
                    f'<a class="state-notice-link" href="#wa-{anchor}">Read Washington text</a>.'
                    f'</p>'
                )
            if or_list:
                or_notice = build_or_change_notice(or_list)
                notice_items.append(
                    f'<p class="state-notice state-notice-or" data-state="or">'
                    f'<span class="state-notice-text">{esc(or_notice)}</span> '
                    f'<a class="state-notice-link" href="#or-{anchor}">Read Oregon text</a>.'
                    f'</p>'
                )
            notice_marked = wrap_marker(
                'NOTICE',
                '\n<div class="state-notices" data-pagefind-ignore>' + ''.join(notice_items) + '</div>',
            )

            # 3c. Insert WA / OR badges beside existing CA badge inside <div class="secmeta">...</div>
            #     and place change notices directly under <div class="secmeta">...</div>.
            meta_badges = []
            if wa_list:
                if len(wa_list) == 1:
                    wa_label = f'WA: {wa_list[0]["state_citation"]}'
                else:
                    nums = ', '.join(p['wac_number'].split('-')[-1] for p in wa_list)
                    wa_label = f'WA: WAC 468-95-{nums}'
                meta_badges.append(f'<a class="badge wa-amend" href="#wa-{anchor}">{esc(wa_label)}</a>')
            if or_list:
                meta_badges.append(f'<a class="badge or-amend" href="#or-{anchor}">OR Supplement</a>')

            meta_m = re.search(r'<div class="secmeta">(.*?)</div>', sec_body)
            if meta_m:
                # Insert notice directly after </div> first (higher offset), then badges inside .secmeta.
                sec_body = sec_body[:meta_m.end()] + notice_marked + sec_body[meta_m.end():]
                if meta_badges:
                    badge_marked = wrap_marker('SECMETA', ' ' + ' '.join(meta_badges))
                    sec_body = sec_body[:meta_m.end(1)] + badge_marked + sec_body[meta_m.end(1):]
            else:
                meta_marked = wrap_marker('SECMETA', f'\n<div class="secmeta">{" ".join(meta_badges)}</div>')
                sec_body = meta_marked + notice_marked + sec_body

            text = text[:sec_start] + sec_body + text[sec_end:]

        # 4. Append Oregon new sections (e.g., Section 8B.28) at the end of the chapter
        for new_sec, plist in or_new_by_ch.get(ch_code, []):
            new_html = render_inline_or_block(new_sec, plist, fig_meta)
            text = text + wrap_marker('NEW-SECTION', '\n\n' + new_html + '\n')
            stats['new_sections'] += 1

        if text != path.read_text(encoding='utf-8'):
            path.write_text(text, encoding='utf-8')
        stats['chapters_updated'] += 1

    return stats


def wa_sort_key(p: dict) -> tuple:
    part = int(p['part']) if str(p.get('part', '0')).isdigit() else 99
    sec = p.get('federal_section')
    if sec:
        m = re.match(r'^(\d)([A-Z])\.(\d+)$', sec)
        if m:
            return (part, m.group(2), int(m.group(3)), p['wac_number'])
    ch = (p.get('chapter') or 'ZZ').split(',')[0].strip()
    ch_letter = ch[1:] if len(ch) >= 2 else 'ZZ'
    return (part, ch_letter, 999, p['wac_number'])


def build_wa_reader(wa_data: dict, fed_secs: dict[str, dict]) -> str:
    adoption = wa_data['adoption']
    adopt_prov = next(p for p in wa_data['provisions'] if p['wac_number'] == '468-95-010')
    other_provs = [p for p in wa_data['provisions'] if p['wac_number'] != '468-95-010']
    other_provs.sort(key=wa_sort_key)

    by_part: dict[str, list[dict]] = defaultdict(list)
    for p in other_provs:
        by_part[str(p['part'])].append(p)

    part_order = sorted(by_part.keys(), key=int)

    # Compact section index grouped by Part (preserving every existing anchor)
    toc_groups = [
        '<div class="reader-toc-group">'
        '<a class="reader-toc-part" href="#adoption">Adoption</a>'
        '<span class="reader-toc-items">'
        f'<a href="#{esc_attr(adopt_prov["id"])}">WAC 468-95-010</a>'
        '</span>'
        '</div>'
    ]
    for pk in part_order:
        part_title = PART_TITLES.get(pk, f'Part {pk}')
        sec_links = []
        # Detect duplicate federal sections in the same part (e.g. 7B.05 has 3 WACs)
        fed_counts: dict[str, int] = defaultdict(int)
        for p in by_part[pk]:
            if p.get('federal_section'):
                fed_counts[p['federal_section']] += 1
        for p in by_part[pk]:
            fed = p.get('federal_section')
            short_wac = p['wac_number'].split('-')[-1]
            if fed:
                lbl = f'{fed} ({short_wac})' if fed_counts[fed] > 1 else fed
            else:
                lbl = f'WAC {p["wac_number"]}'
            sec_links.append(f'<a href="#{esc_attr(p["id"])}">{esc(lbl)}</a>')
        toc_groups.append(
            '<div class="reader-toc-group">'
            f'<a class="reader-toc-part" href="#part-{pk}">{esc(part_title)}</a>'
            '<span class="reader-toc-items">' + ', '.join(sec_links) + '</span>'
            '</div>'
        )

    lines = [
        '---',
        'title: "Washington MUTCD (Chapter 468-95 WAC)"',
        'description: "Washington State modifications to the FHWA MUTCD 11th Edition under Chapter 468-95 WAC (effective October 27, 2025, WSR 25-20-055)."',
        'sidebar:',
        '  order: -1',
        '---',
        '',
        '<div class="srcbar">Washington State Department of Transportation &middot; Chapter 468-95 WAC (WSR 25-20-055, effective October 27, 2025) &middot; '
        f'<a href="{esc_attr(adoption["source_url"])}" rel="noopener">Official Chapter 468-95 WAC</a> &middot; '
        f'<a href="{esc_attr(adoption["filing_url"])}" rel="noopener">WSR 25-20-055 filing</a></div>',
        '',
        render_other_manuals_nav('wa-mutcd'),
        '',
        '<div class="state-reader-intro">'
        '<p>Chapter 468-95 WAC adopts the 11th Edition of the FHWA MUTCD with Washington modifications. '
        'Open the <a href="/mutcd/?state=wa">Federal MUTCD in Washington view</a> to read each section-level modification directly under its federal section.</p>'
        '</div>',
        '',
        '<span id="contents" class="anchor"></span>',
        '<details class="sec-toc reader-toc" open><summary>Sections in Chapter 468-95 WAC</summary>'
        '<div class="reader-toc-groups">' + ''.join(toc_groups) + '</div></details>',
        '',
        '## Adoption',
        '',
        f'<article id="{esc_attr(adopt_prov["id"])}" class="state-reader-entry state-wa">',
        '<div class="state-entry-head">'
        f'<h3>{esc(adopt_prov["state_citation"])} &middot; {esc(adopt_prov["title"])}</h3>'
        '<div class="state-entry-meta">'
        '<span class="badge wa-amend">Effective October 27, 2025</span>'
        f'<a class="state-src" href="{esc_attr(adopt_prov["source_url"])}" rel="noopener">Official WAC</a>'
        '</div></div>',
        render_wa_rule_body(adopt_prov),
        render_wa_history(adopt_prov['filing_history']) if adopt_prov.get('filing_history') else '',
        '</article>',
        '',
    ]

    for pk in part_order:
        part_title = PART_TITLES.get(pk, f'Part {pk}')
        lines.append(f'<div id="part-{pk}" class="part-anchor"></div>')
        lines.append('')
        lines.append(f'## {part_title}')
        lines.append('')
        lines.append('<p class="part-back" data-pagefind-ignore><a href="#contents">Back to contents</a></p>')
        lines.append('')
        for p in by_part[pk]:
            fed = p.get('federal_section')
            meta_bits = []
            if fed:
                ch = sec_chapter(fed)
                anc = sec_anchor(fed)
                fed_title = fed_secs.get(fed, {}).get('title', '')
                fed_label = f'Federal Section {fed}' + (f' · {fed_title}' if fed_title else '')
                meta_bits.append(f'<a class="badge state-fed-link" href="/mutcd/{ch}/?state=wa#{anc}">{esc(fed_label)}</a>')
            else:
                scope_label = f'Chapter {p["chapter"]}' if p.get('chapter') else 'Statewide rule'
                meta_bits.append(f'<span class="badge muted">{esc(scope_label)}</span>')
            meta_bits.append(f'<a class="state-src" href="{esc_attr(p["source_url"])}" rel="noopener">Official WAC</a>')

            article_lines = [
                f'<article id="{esc_attr(p["id"])}" class="state-reader-entry state-wa">',
                '<div class="state-entry-head">'
                f'<h3>{esc(p["state_citation"])} &middot; {esc(p["title"])}</h3>'
                f'<div class="state-entry-meta">{" ".join(meta_bits)}</div>'
                '</div>',
                render_wa_rule_body(p),
            ]
            if p.get('filing_history'):
                article_lines.append(render_wa_history(p['filing_history']))
            article_lines.append('</article>')
            lines.append('\n'.join(article_lines))
            lines.append('')

    return '\n'.join(lines).rstrip() + '\n'


def build_or_reader(or_data: dict, fig_meta: dict[str, dict], fed_secs: dict[str, dict]) -> str:
    adoption = or_data['adoption']

    # Group directives by part and then by section (preserving exact official PDF order)
    parts_seen: list[str] = []
    part_sections: dict[str, list[tuple[str | None, str, list[dict]]]] = defaultdict(list)
    sec_index: dict[tuple[str, str | None, str], list[dict]] = {}

    for p in or_data['provisions']:
        pk = str(p['part'])
        if pk not in parts_seen:
            parts_seen.append(pk)
        key = (pk, p.get('federal_section'), p.get('section_title') or '')
        if key not in sec_index:
            sec_index[key] = []
            part_sections[pk].append((p.get('federal_section'), p.get('section_title') or '', sec_index[key]))
        sec_index[key].append(p)

    # Compact section index grouped by Part (preserving every existing anchor)
    toc_groups = [
        '<div class="reader-toc-group">'
        '<a class="reader-toc-part" href="#adoption-and-notation">Adoption and notation</a>'
        '<span class="reader-toc-items"><a href="#adoption-and-notation">Table I-1 key</a></span>'
        '</div>'
    ]
    for pk in parts_seen:
        part_title = PART_TITLES.get(pk, f'Part {pk}')
        sec_links = []
        for sec, sec_title, provs in part_sections[pk]:
            is_new = any(p.get('action') == 'new section' for p in provs)
            if sec:
                anc = sec_anchor(sec)
                lbl = f'{sec} (new)' if is_new else sec
                sec_links.append(f'<a href="#or-sec-{anc}">{esc(lbl)}</a>')
            else:
                sec_links.append(f'<a href="#{esc_attr(provs[0]["id"])}">{esc(sec_title)}</a>')
        toc_groups.append(
            '<div class="reader-toc-group">'
            f'<a class="reader-toc-part" href="#part-{pk}">{esc(part_title)}</a>'
            '<span class="reader-toc-items">' + ', '.join(sec_links) + '</span>'
            '</div>'
        )

    lines = [
        '---',
        'title: "Oregon MUTCD Supplement (11th Edition with Revision 1)"',
        'description: "Oregon Supplement to the FHWA MUTCD 11th Edition including Revision 1 (OAR 734-020-0005, effective June 1, 2026)."',
        'sidebar:',
        '  order: -1',
        '---',
        '',
        '<div class="srcbar">Oregon Department of Transportation &middot; Oregon Supplement to the MUTCD 11th Edition including Revision 1 '
        '(June 2026, OAR 734-020-0005, effective June 1, 2026) &middot; '
        f'<a href="{esc_attr(adoption["source_url"])}" rel="noopener">Official Oregon Supplement PDF</a> &middot; '
        f'<a href="{esc_attr(adoption["adoption_page_url"])}" rel="noopener">ODOT MUTCD page</a></div>',
        '',
        render_other_manuals_nav('or-mutcd'),
        '',
        '<div class="state-reader-intro">'
        '<p>Under OAR 734-020-0005 (ORS 810.200&ndash;810.210), Oregon adopts the 11th Edition of the FHWA MUTCD including Revision 1 '
        'together with this June 2026 Oregon Supplement, effective June 1, 2026. '
        'Open the <a href="/mutcd/?state=or">Federal MUTCD in Oregon view</a> to read each Oregon modification directly under its federal section.</p>'
        '</div>',
        '',
        render_or_mode_bar(sticky=True),
        '',
        '<span id="contents" class="anchor"></span>',
        '<details class="sec-toc reader-toc" open><summary>Sections in the Oregon Supplement</summary>'
        '<div class="reader-toc-groups">' + ''.join(toc_groups) + '</div></details>',
        '',
        '## Adoption and notation',
        '',
        '<div class="or-key">'
        '<p class="or-key-title">Table I-1. Text Conventions (Oregon Supplement)</p>'
        '<ul>'
        '<li><span class="or-inst">[Bracketed grey text]</span>: Instructions on how the Oregon Supplement changes the Federal MUTCD.</li>'
        '<li>Black text: Unchanged Federal MUTCD text included for context.</li>'
        '<li><ins class="or-ins">Blue underlined text</ins>: Added Oregon Supplement text.</li>'
        '<li><del class="or-del" data-pagefind-ignore>Red strikethrough text</del>: Deleted Federal MUTCD text.</li>'
        '</ul>'
        '</div>',
        '',
    ]

    for pk in parts_seen:
        part_title = PART_TITLES.get(pk, f'Part {pk}')
        lines.append(f'<div id="part-{pk}" class="part-anchor"></div>')
        lines.append('')
        lines.append(f'## {part_title}')
        lines.append('')
        lines.append('<p class="part-back" data-pagefind-ignore><a href="#contents">Back to contents</a></p>')
        lines.append('')

        for sec, sec_title, provs in part_sections[pk]:
            pages = [pg for p in provs for pg in p.get('printed_pages', [])]
            pg_span = format_page_span(pages)
            first_pdf = provs[0]['source_url']
            is_new = any(p.get('action') == 'new section' for p in provs)

            if sec:
                anc = sec_anchor(sec)
                ch = sec_chapter(sec)
                art_id = f'or-sec-{anc}'
                heading = f'Section {sec} {sec_title}'
                meta_bits = []
                if is_new:
                    meta_bits.append(f'<a class="badge or-amend" href="/mutcd/{ch}/?state=or#{anc}">New Oregon section &middot; Chapter {esc(ch.upper())}</a>')
                else:
                    meta_bits.append(f'<a class="badge state-fed-link" href="/mutcd/{ch}/?state=or#{anc}">Federal Section {esc(sec)}</a>')
                if pg_span:
                    meta_bits.append(f'<span class="src-page">Oregon Supplement {pg_span}</span>')
                meta_bits.append(f'<a class="state-src" href="{esc_attr(first_pdf)}" rel="noopener">Official PDF</a>')
            else:
                art_id = provs[0]['id']
                heading = sec_title
                meta_bits = [
                    '<span class="badge muted">Part 6 reference</span>',
                    f'<span class="src-page">Oregon Supplement {pg_span}</span>' if pg_span else '',
                    f'<a class="state-src" href="{esc_attr(first_pdf)}" rel="noopener">Official PDF</a>',
                ]
                meta_bits = [m for m in meta_bits if m]

            entries = [
                (
                    f'<div class="state-entry">{render_or_directive_body(p, fig_meta, fig_id_prefix="fig-or-")}</div>'
                    if p['id'] == art_id
                    else f'<div class="state-entry" id="{esc_attr(p["id"])}">{render_or_directive_body(p, fig_meta, fig_id_prefix="fig-or-")}</div>'
                )
                for p in provs
            ]
            article_html = (
                f'<article id="{esc_attr(art_id)}" class="state-reader-entry state-or">'
                f'<div class="state-entry-head">'
                f'<h3>{esc(heading)}</h3>'
                f'<div class="state-entry-meta">{" ".join(meta_bits)}</div>'
                f'</div>'
                f'{"".join(entries)}'
                f'</article>'
            )
            lines.append(article_html)
            lines.append('')

    return '\n'.join(lines).rstrip() + '\n'


def main():
    wa_data = json.loads((DATA_DIR / 'wa.json').read_text(encoding='utf-8'))
    or_data = json.loads((DATA_DIR / 'or.json').read_text(encoding='utf-8'))
    fig_list = json.loads((DATA_DIR / 'or-figures-manifest.json').read_text(encoding='utf-8'))
    fig_meta = {r['image']: r for r in fig_list}
    fed_secs = {
        s['num']: s for s in json.loads((ROOT / 'data/mutcd/sections.json').read_text(encoding='utf-8'))
    }

    stats = inject_mutcd_chapters(wa_data, or_data, fig_meta)

    inject_overview_manuals_nav(MUTCD_DOCS / 'index.md', 'mutcd')
    inject_overview_manuals_nav(CA_MUTCD_INDEX, 'ca-mutcd')

    WA_DOC.parent.mkdir(parents=True, exist_ok=True)
    wa_md = build_wa_reader(wa_data, fed_secs)
    if not WA_DOC.exists() or WA_DOC.read_text(encoding='utf-8') != wa_md:
        WA_DOC.write_text(wa_md, encoding='utf-8')

    OR_DOC.parent.mkdir(parents=True, exist_ok=True)
    or_md = build_or_reader(or_data, fig_meta, fed_secs)
    if not OR_DOC.exists() or OR_DOC.read_text(encoding='utf-8') != or_md:
        OR_DOC.write_text(or_md, encoding='utf-8')

    print(
        f'Injected state MUTCD blocks: {stats["chapters_updated"]} chapters, '
        f'{stats["ca_notices"]} CA notices, {stats["wa_blocks"]} WA section blocks, '
        f'{stats["or_blocks"]} OR section blocks, {stats["new_sections"]} new section(s). '
        f'Updated all four manual overviews (/mutcd/, /ca-mutcd/, /wa-mutcd/, /or-mutcd/).'
    )


if __name__ == '__main__':
    main()
