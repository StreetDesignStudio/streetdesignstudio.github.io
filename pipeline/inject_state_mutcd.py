"""Idempotently inject Washington and Oregon MUTCD blocks into Federal MUTCD chapters
and generate the /wa-mutcd/ and /or-mutcd/ reader pages from data/state-mutcd/*.json.

Design invariants:
- Never modifies any federal MUTCD heading, paragraph, figure, or CA MUTCD badge.
- Every insertion inside src/content/docs/mutcd/*.md is wrapped in explicit
  <!--STATE-MUTCD:<TAG>:START--> ... <!--STATE-MUTCD:<TAG>:END--> markers.
- Running this script twice leaves every output file byte-for-byte identical.
- Stripping those markers restores the exact original src/content/docs/mutcd/*.md files.
- Page text carries official rule content only: no build notes, counts, hashes, or status words.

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

# Chapter-level pointers for state provisions that apply across a chapter/part
# rather than a single federal section (kept in full on /wa-mutcd/ and /or-mutcd/).
WA_CHAPTER_POINTERS = {
    '2d': ('WAC 468-95-140', 'Signing to regional shopping centers (Chapters 2D and 2E)', '/wa-mutcd/#wa-468-95-140'),
    '2e': ('WAC 468-95-140', 'Signing to regional shopping centers (Chapters 2D and 2E)', '/wa-mutcd/#wa-468-95-140'),
    '6h': ('WAC 468-95-305', 'Motorcycle construction warning sign (Figure 6H-1)', '/wa-mutcd/#wa-468-95-305'),
    '7b': ('WAC 468-95-322', 'School bus turn signs (Figure 7B-1 and Table 7B-1)', '/wa-mutcd/#wa-468-95-322'),
}


def esc(text: str) -> str:
    return html.escape(text, quote=False)


def esc_attr(text: str) -> str:
    return html.escape(text, quote=True)


def sec_anchor(sec: str) -> str:
    return re.sub(r'[^a-z0-9]', '', sec.lower())


def sec_chapter(sec: str) -> str:
    return sec.split('.')[0].lower()


def strip_injected_markers(text: str) -> str:
    """Remove all STATE-MUTCD marked blocks, restoring exact baseline federal chapter markdown."""
    return MARKER_RE.sub('', text)


def wrap_marker(tag: str, content: str) -> str:
    return f'<!--STATE-MUTCD:{tag}:START-->{content}<!--STATE-MUTCD:{tag}:END-->'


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


def render_or_runs(runs: list[list[str]]) -> str:
    out = []
    for style, text in runs:
        t = esc(text)
        if style == 'del':
            out.append(f'<del class="or-del" data-pagefind-ignore>{t}</del>')
        elif style == 'ins':
            out.append(f'<ins class="or-ins">{t}</ins>')
        else:
            out.append(t)
    return ''.join(out)


def render_wa_table(table: dict) -> str:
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
    return '<div class="wa-table-wrap"><table class="wa-table"><tbody>' + ''.join(rows_html) + '</tbody></table></div>'


def render_wa_rule_body(prov: dict) -> str:
    """Render the exact rule text of a single WAC 468-95 section inside [data-state-text]."""
    parts = []
    if prov.get('instruction'):
        inst_html = render_wa_runs(prov['instruction_runs']) if prov.get('instruction_runs') else esc(prov['instruction'])
        parts.append(f'<p class="state-inst">{inst_html}</p>')

    for blk in prov['blocks']:
        if blk.get('kind') == 'instruction':
            inst_html = render_wa_runs(blk['runs']) if blk.get('runs') else esc(blk['text'])
            parts.append(f'<p class="state-inst">{inst_html}</p>')
            continue
        if blk.get('table'):
            parts.append(render_wa_table(blk['table']))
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

    return f'<div class="state-rule-text" data-state-text="{esc_attr(prov["id"])}">' + ''.join(parts) + '</div>'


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
        f'<a href="{esc_attr(img_path)}" target="_blank" rel="noopener">'
        f'<img loading="lazy" src="{esc_attr(img_path)}"{w_attr} alt="{esc_attr(title)}">'
        f'</a>'
        f'<figcaption>{esc(title)} <span class="src-page">{esc(page_note)}</span></figcaption>'
        f'</figure>'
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
                label_html = f'<div class="prov-label state-colon">{render_or_runs(blk["label_runs"])}</div>'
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
                f'<strong>{esc(p["state_citation"])}</strong> &mdash; {esc(p["title"])} '
                f'<span class="state-sublinks">'
                f'<a href="/wa-mutcd/#{esc_attr(p["id"])}">WA MUTCD</a> &middot; '
                f'<a href="{esc_attr(p["source_url"])}" rel="noopener">Official WAC</a>'
                f'</span></div>'
            )
        entries.append(f'<div class="state-entry" id="in-{esc_attr(p["id"])}">{sub}{render_wa_rule_body(p)}</div>')
    header_title = (
        f'<a href="{esc_attr(first_reader)}">{esc(provs[0]["state_citation"])}</a> &mdash; {esc(provs[0]["title"])}'
        if len(provs) == 1
        else esc(cites)
    )
    src_link = (
        f'<a class="state-src" href="{esc_attr(first_src)}" rel="noopener">Official WAC</a>'
        if len(provs) == 1
        else '<a class="state-src" href="/wa-mutcd/#part-7">WA MUTCD</a>'
    )
    return (
        f'<section id="wa-{anchor}" class="state-mutcd state-wa" data-state="wa" aria-label="Washington modification to Section {esc_attr(sec)}">'
        f'<div class="state-head" data-pagefind-ignore>'
        f'<span class="state-tag state-tag-wa">Washington</span>'
        f'<span class="state-cite">{header_title}</span>'
        f'{src_link}'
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
    cite_label = f'<a href="{esc_attr(reader_href)}">Oregon Supplement</a>' + (f' &middot; {pg_span}' if pg_span else '')
    return (
        f'{pre_anchor}'
        f'<section id="or-{anchor}" class="{cls}" data-state="or" aria-label="Oregon Supplement for Section {esc_attr(sec)}">'
        f'<div class="state-head" data-pagefind-ignore>'
        f'<span class="state-tag state-tag-or">Oregon</span>'
        f'<span class="state-cite">{cite_label}</span>'
        f'<a class="state-src" href="{esc_attr(first_pdf)}" rel="noopener">Official PDF</a>'
        f'</div>'
        f'{new_heading}'
        f'<div class="state-body">{"".join(entries)}</div>'
        f'</section>'
    )


def render_state_bar(ch_code: str, has_wa: bool, has_or: bool) -> str:
    notes = []
    wa_ptr = WA_CHAPTER_POINTERS.get(ch_code)
    if wa_ptr:
        cite, label, href = wa_ptr
        notes.append(
            f'<p class="state-ch-note" data-ch-note="wa" data-pagefind-ignore>'
            f'Washington also has chapter-wide rule <a href="{esc_attr(href)}">{esc(cite)} ({esc(label)})</a>.'
            f'</p>'
        )
    elif not has_wa:
        notes.append(
            '<p class="state-ch-note" data-ch-note="wa" data-pagefind-ignore>'
            'No section-level Washington modifications in this chapter. '
            '<a href="/wa-mutcd/">View all Washington MUTCD rules</a>.'
            '</p>'
        )

    if ch_code.startswith('6'):
        notes.append(
            '<p class="state-ch-note" data-ch-note="or" data-pagefind-ignore>'
            'Oregon Part 6 references the <a href="/or-mutcd/#or-part6-ottch">Oregon Temporary Traffic Control Handbook (OTTCH)</a> '
            'for work zones of 72 hours or less.'
            '</p>'
        )
    elif not has_or:
        notes.append(
            '<p class="state-ch-note" data-ch-note="or" data-pagefind-ignore>'
            'No section-level Oregon Supplement modifications in this chapter. '
            '<a href="/or-mutcd/">View the Oregon MUTCD Supplement</a>.'
            '</p>'
        )

    return (
        f'\n<div class="mutcd-state-bar" role="region" aria-label="State MUTCD view" '
        f'data-ch="{esc_attr(ch_code)}" data-has-wa="{"1" if has_wa else "0"}" data-has-or="{"1" if has_or else "0"}" '
        f'data-pagefind-ignore>'
        f'<span class="msb-label">MUTCD view</span>'
        f'<div class="msb-group" role="group" aria-label="Select federal or state view">'
        f'<button type="button" class="msb-btn" data-state-choice="fed" aria-pressed="false">Federal only</button>'
        f'<button type="button" class="msb-btn" data-state-choice="wa" aria-pressed="false">Washington</button>'
        f'<button type="button" class="msb-btn" data-state-choice="or" aria-pressed="false">Oregon</button>'
        f'</div>'
        f'<span class="msb-links"><a href="/wa-mutcd/">WA MUTCD</a> &middot; <a href="/or-mutcd/">OR Supplement</a></span>'
        f'</div>'
        + (''.join(notes))
    )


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

    stats = {'chapters_updated': 0, 'wa_blocks': 0, 'or_blocks': 0, 'new_sections': 0}

    for path in sorted(MUTCD_DOCS.glob('*.md')):
        if path.name == 'index.md':
            continue
        ch_code = path.stem.lower()
        original = strip_injected_markers(path.read_text(encoding='utf-8'))

        # Identify which federal sections exist in this chapter
        h2_matches = list(re.finditer(r'^## (\d[A-Z]\.\d+)\b[^\n]*$', original, re.M))
        ch_secs = [m.group(1) for m in h2_matches]
        has_wa = any(s in wa_by_sec for s in ch_secs)
        has_or = any(s in or_by_sec for s in ch_secs) or bool(or_new_by_ch.get(ch_code))

        # 1. Insert state-choice bar directly after <div class="srcbar">...</div>
        srcbar_m = re.search(r'<div class="srcbar">.*?</div>', original)
        if not srcbar_m:
            raise RuntimeError(f'Missing .srcbar in {path}')
        bar_marked = wrap_marker('BAR', render_state_bar(ch_code, has_wa, has_or))
        text = original[:srcbar_m.end()] + bar_marked + original[srcbar_m.end():]

        # 2. Insert WA / OR badges inside .sec-toc list items (and new section TOC items like 8B.28)
        toc_m = re.search(r'(<details class="sec-toc"[^>]*>.*?<ul>)(.*?)(</ul></details>)', text, re.S)
        if toc_m:
            toc_inner = toc_m.group(2)
            for sec in ch_secs:
                anchor = sec_anchor(sec)
                badges = []
                if sec in wa_by_sec:
                    badges.append('<span class="badge wa-amend">WA</span>')
                if sec in or_by_sec:
                    badges.append('<span class="badge or-amend">OR</span>')
                if not badges:
                    continue
                li_pat = re.compile(rf'(<li><a href="#{re.escape(anchor)}">.*?)(</li>)')
                badge_html = wrap_marker('TOC-BADGE', ' ' + ' '.join(badges))
                toc_inner, n = li_pat.subn(lambda m, b=badge_html: m.group(1) + b + m.group(2), toc_inner, count=1)
                if n != 1:
                    raise RuntimeError(f'Could not find TOC entry for {sec} in {path}')
            for new_sec, plist in or_new_by_ch.get(ch_code, []):
                new_anchor = sec_anchor(new_sec)
                new_title = plist[0]['section_title']
                new_li = wrap_marker(
                    'TOC-NEW',
                    f'<li class="state-toc-item" data-state="or">'
                    f'<a href="#{new_anchor}">{esc(new_sec)} {esc(new_title)}</a> '
                    f'<span class="badge or-amend">OR new</span></li>',
                )
                toc_inner += new_li
            text = text[:toc_m.start(2)] + toc_inner + text[toc_m.end(2):]

        # 3. For each affected federal section in this chapter, add badges to .secmeta
        #    and insert the WA / OR block directly after the section's last .prov block.
        #    Walk from end to start so character offsets never shift earlier sections.
        h2_matches = list(re.finditer(r'^## (\d[A-Z]\.\d+)\b[^\n]*$', text, re.M))
        for idx in range(len(h2_matches) - 1, -1, -1):
            m = h2_matches[idx]
            sec = m.group(1)
            wa_list = wa_by_sec.get(sec)
            or_list = or_by_sec.get(sec)
            if not wa_list and not or_list:
                continue

            sec_start = m.end()
            # Find end of this federal section (next section anchor, subch heading, or EOF)
            next_bound = re.search(r'\n(?:<span id="[^"]+" class="anchor"></span>|<div class="subch">)', text[sec_start:])
            sec_end = sec_start + next_bound.start() if next_bound else len(text)
            sec_body = text[sec_start:sec_end]

            # 3a. Insert state blocks right after the last standalone </div> closing a .prov block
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

            # 3b. Insert WA / OR badges beside existing CA badge inside <div class="secmeta">...</div>
            anchor = sec_anchor(sec)
            meta_badges = []
            if wa_list:
                if len(wa_list) == 1:
                    wa_label = f'WA: {wa_list[0]["state_citation"]}'
                else:
                    nums = ', '.join(p['wac_number'].split('-')[-1] for p in wa_list)
                    wa_label = f'WA: {wa_list[0]["state_citation"]} ({len(wa_list)} WAC sections)'
                    # Keep badge concise without counts
                    wa_label = f'WA: WAC 468-95-{nums}'
                meta_badges.append(f'<a class="badge wa-amend" href="#wa-{anchor}">{esc(wa_label)}</a>')
            if or_list:
                meta_badges.append(f'<a class="badge or-amend" href="#or-{anchor}">OR Supplement</a>')

            meta_m = re.search(r'<div class="secmeta">(.*?)</div>', sec_body)
            if meta_m:
                badge_marked = wrap_marker('SECMETA', ' ' + ' '.join(meta_badges))
                sec_body = sec_body[:meta_m.end(1)] + badge_marked + sec_body[meta_m.end(1):]
            else:
                meta_marked = wrap_marker('SECMETA', f'\n<div class="secmeta">{" ".join(meta_badges)}</div>')
                sec_body = meta_marked + sec_body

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
    # Unmatched chapter-wide rules appear after section-specific rules in the same chapter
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
    toc_links = [
        '<li><a href="#adoption">Adoption (WAC 468-95-010)</a></li>',
        *[
            f'<li><a href="#part-{pk}">{esc(PART_TITLES.get(pk, f"Part {pk}"))}</a></li>'
            for pk in part_order
        ],
    ]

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
        '<div class="state-reader-intro">'
        '<p>Chapter 468-95 WAC adopts the 11th Edition of the FHWA MUTCD with Washington modifications. '
        'Open the <a href="/mutcd/?state=wa">Federal MUTCD in Washington view</a> to read each section-level modification directly under its federal section.</p>'
        '</div>',
        '',
        '<details class="sec-toc" open><summary>Parts in Chapter 468-95 WAC</summary><ul>' + ''.join(toc_links) + '</ul></details>',
        '',
        '## Adoption',
        '',
        f'<article id="{esc_attr(adopt_prov["id"])}" class="state-reader-entry state-wa">',
        '<div class="state-entry-head">'
        f'<h3>{esc(adopt_prov["state_citation"])} &mdash; {esc(adopt_prov["title"])}</h3>'
        '<div class="state-entry-meta">'
        '<span class="badge wa-amend">Effective October 27, 2025</span> '
        f'<a href="{esc_attr(adopt_prov["source_url"])}" rel="noopener">Official WAC</a>'
        '</div></div>',
        render_wa_rule_body(adopt_prov),
        f'<p class="state-history">{esc(adopt_prov["filing_history"])}</p>' if adopt_prov.get('filing_history') else '',
        '</article>',
        '',
    ]

    for pk in part_order:
        part_title = PART_TITLES.get(pk, f'Part {pk}')
        lines.append(f'<span id="part-{pk}" class="anchor"></span>')
        lines.append('')
        lines.append(f'## {part_title}')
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
                f'<h3>{esc(p["state_citation"])} &mdash; {esc(p["title"])}</h3>'
                f'<div class="state-entry-meta">{" ".join(meta_bits)}</div>'
                '</div>',
                render_wa_rule_body(p),
            ]
            if p.get('filing_history'):
                article_lines.append(f'<p class="state-history">{esc(p["filing_history"])}</p>')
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

    toc_links = [
        '<li><a href="#adoption-and-notation">Adoption and notation</a></li>',
        *[
            f'<li><a href="#part-{pk}">{esc(PART_TITLES.get(pk, f"Part {pk}"))}</a></li>'
            for pk in parts_seen
        ],
    ]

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
        '<div class="state-reader-intro">'
        '<p>Under OAR 734-020-0005 (ORS 810.200&ndash;810.210), Oregon adopts the 11th Edition of the FHWA MUTCD including Revision 1 '
        'together with this June 2026 Oregon Supplement, effective June 1, 2026. '
        'Open the <a href="/mutcd/?state=or">Federal MUTCD in Oregon view</a> to read each Oregon modification directly under its federal section.</p>'
        '</div>',
        '',
        '<details class="sec-toc" open><summary>Parts in the Oregon Supplement</summary><ul>' + ''.join(toc_links) + '</ul></details>',
        '',
        '## Adoption and notation',
        '',
        '<div class="or-key">'
        '<p class="or-key-title">Table I-1. Text Conventions (Oregon Supplement)</p>'
        '<ul>'
        '<li><span class="or-inst">[Bracketed grey text]</span> &mdash; Instructions on how the Oregon Supplement changes the Federal MUTCD.</li>'
        '<li>Black text &mdash; Unchanged Federal MUTCD text included for context.</li>'
        '<li><ins class="or-ins">Blue underlined text</ins> &mdash; Added Oregon Supplement text.</li>'
        '<li><del class="or-del" data-pagefind-ignore>Red strikethrough text</del> &mdash; Deleted Federal MUTCD text.</li>'
        '</ul>'
        '</div>',
        '',
    ]

    for pk in parts_seen:
        part_title = PART_TITLES.get(pk, f'Part {pk}')
        lines.append(f'<span id="part-{pk}" class="anchor"></span>')
        lines.append('')
        lines.append(f'## {part_title}')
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
        f'{stats["wa_blocks"]} WA section blocks, {stats["or_blocks"]} OR section blocks, '
        f'{stats["new_sections"]} new section(s). Generated /wa-mutcd/ and /or-mutcd/.'
    )


if __name__ == '__main__':
    main()
