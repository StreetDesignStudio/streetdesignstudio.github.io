"""Give Washington and Oregon the same place as California on shared reference pages.

Runs from build_state_pages.build_markdown, after the reference pages have been laid out. Every link comes from a
committed official record: data/state-mutcd/{wa,or}.json or the West Coast standards index. Nothing is inferred
about the effect of a state change; the page names the provision and links to its text.
"""
from __future__ import annotations

import json
import re
from collections import defaultdict
from html import escape
from pathlib import Path

STATE_MUTCD = Path('data/state-mutcd')
STATES = (('WA', 'Washington', 'wa'), ('OR', 'Oregon', 'or'))
SIGN_CODE = re.compile(r'\b[A-Z]{1,3}\d{1,2}-\d{1,4}[a-zA-Z]{0,3}\b')
CALIFORNIA_SECTIONS = re.compile(
    r'<details class="topic-list"><summary>California MUTCD sections · [\d,]+</summary>.*?</details>', re.S)
DRAWINGS_HEADING = re.compile(r'^## Drawings by agency[^\n]*$|<h2 id="drawings-by-agency">.*?</h2>', re.M)
TOPIC_DETAILS = re.compile(r'<details class="topic-list">.*?</details>', re.S)
MAX_DRAWINGS = 40


def section_anchor(section: str) -> str:
    return re.sub(r'[^a-z0-9]', '', section.lower())


def section_key(section: str) -> tuple:
    match = re.match(r'(\d)([A-Z]+)\.(\d+)', section or '')
    return (int(match[1]), match[2], int(match[3])) if match else (99, '', 0)


def load_provisions() -> dict[str, list[dict]]:
    """One row per provision, with its reader link and every sign code its printed text names."""
    result = {}
    for code, _, slug in STATES:
        rows = []
        for item in json.loads((STATE_MUTCD / f'{slug}.json').read_text(encoding='utf-8'))['provisions']:
            section = item.get('federal_section') or ''
            if code == 'WA':
                citation, title = 'Washington ' + item['state_citation'], item['title'].rstrip('.')
                href, text = f'/wa-mutcd/#{item["id"]}', item['full_text'] + ' ' + title
            else:
                citation, title = 'Oregon Supplement', item['section_title']
                href = f'/or-mutcd/#or-sec-{section_anchor(section)}' if section else f'/or-mutcd/#{item["id"]}'
                text = item['full_text'] + ' ' + title
            rows.append({'citation': citation, 'title': title, 'href': href, 'section': section,
                         'chapters': re.findall(r'\d[A-Z]+', item.get('chapter') or ''),
                         'codes': set(SIGN_CODE.findall(text))})
        result[code] = sorted(rows, key=lambda row: section_key(row['section']))
    return result


def _unique(rows: list[dict]) -> list[dict]:
    seen, kept = set(), []
    for row in rows:
        if row['href'] not in seen:
            seen.add(row['href'])
            kept.append(row)
    return kept


def _provision_label(row: dict) -> str:
    return row['citation'] + (f' &sect;{escape(row["section"])}' if row['section'] else '')


def state_sign_drawings(model: dict) -> dict[str, dict[str, list[dict]]]:
    """State DOT sign drawings by exact printed code. A sheet that lists several codes counts for each one."""
    result = {}
    for state in model['states']:
        dot = next((a for a in state['agencies'] if a['name'] == {'WA': 'WSDOT', 'OR': 'ODOT'}.get(state['code'])), None)
        if dot is None:
            continue
        by_code = defaultdict(list)
        for category in dot['categories']:
            if category['name'] != 'Sign drawing':
                continue
            for record in category['records']:
                for code in re.split(r'\s*,\s*', record.get('code') or ''):
                    if code and record.get('url'):
                        by_code[code].append(record)
        result[state['code']] = by_code
    return result


def sign_items(code: str, links_html: str, provisions: dict, drawings: dict) -> str:
    """Washington and Oregon list items for one sign page, from the federal sections that page already cites."""
    federal = re.findall(r'<li><a href="/mutcd/([^/"]+)/#([^"]+)">[^<]*?(?:&sect;|§)([^<]+)</a>(.*?)</li>', links_html)
    sections = {section.strip() for _, _, section, _ in federal}
    items = []
    for state, name, slug in STATES:
        named = [row for row in provisions[state] if code in row['codes']]
        same_section = [row for row in provisions[state] if row['section'] and row['section'] in sections]
        found = _unique(named + same_section)
        for row in found:
            items.append(f'<li data-state="{slug}"><a href="{row["href"]}">{_provision_label(row)}</a> {escape(row["title"])}</li>')
        if not found and federal:
            chapter, anchor, section, _ = next((f for f in federal if code in f[3]), None) or \
                next((f for f in federal if f[0].startswith('2')), federal[0])
            items.append(f'<li data-state="{slug}"><a href="/mutcd/{chapter}/?state={slug}#{anchor}">{name} MUTCD &sect;{section}</a> '
                         'Federal text; no state change to the sections listed here</li>')
        elif not found and '(CA)' not in code:
            # The page cites only California sections. Point to the same chapter without claiming a section match.
            chapters = re.findall(r'<a href="/ca-mutcd/(\d[a-z]+)/#', links_html)
            chapter = next((c for c in chapters if c.startswith('2')), chapters[0] if chapters else '')
            if chapter:
                items.append(f'<li data-state="{slug}"><a href="/mutcd/{chapter}/?state={slug}">{name} MUTCD Chapter {chapter.upper()}</a> '
                             f'{escape(code)} is not named in the state changes</li>')
        for record in drawings.get(state, {}).get(code, [])[:3]:
            edition = f', {escape(record["edition"])}' if record.get('edition') else ''
            items.append(f'<li data-state="{slug}"><a href="{escape(record["url"], quote=True)}">{escape(record["agency"])} sign drawing {escape(record["code"])}</a> '
                         f'{escape(display_title(record))}{edition}</li>')
    return ''.join(items)


def add_sign_references(root: Path, provisions: dict, drawings: dict) -> int:
    changed = 0
    for path in sorted((root / 'signs').glob('*.md')):
        text = path.read_text(encoding='utf-8')
        code = re.search(r'<p class="scode-big">([^<]+)</p>', text)
        block = re.search(r'<ul class="ments">(.*?)</ul>', text, re.S)
        if not code or not block or 'data-state="wa"' in block[1]:
            continue
        items = sign_items(code[1].strip(), block[1], provisions, drawings)
        if not items:
            continue
        # State order is California, Washington, Oregon, then federal.
        federal = re.search(r'<li><a href="/mutcd/', block[1])
        at = block.start(1) + (federal.start() if federal else len(block[1]))
        path.write_text(text[:at] + items + text[at:], encoding='utf-8')
        changed += 1
    return changed


def matching_records(model: dict, state_code: str, pattern: re.Pattern) -> list[tuple[dict, list[dict]]]:
    state = next(s for s in model['states'] if s['code'] == state_code)
    result = []
    for agency in state['agencies']:
        seen, rows = set(), []
        for category in agency['categories']:
            if category['name'] == 'Supplement':      # the state MUTCD text has its own list
                continue
            for record in category['records']:
                key = (record.get('code'), record.get('title'))
                if record.get('url') and key not in seen and pattern.search(record.get('title') or ''):
                    seen.add(key)
                    rows.append(record)
        if rows:
            result.append((agency, rows))
    return result


def display_title(record: dict) -> str:
    """The indexed title without notes that ran on from the source table, and without long dashes."""
    title = re.sub(r'(?<=[a-z])Note:.*', '', record.get('title') or '', flags=re.S)
    return re.sub(r'\s*\u2014\s*', ': ', title).strip()


def _topic_details(summary: str, count: int, items: list[str]) -> str:
    return (f'<details class="topic-list"><summary>{escape(summary)} · {count:,}</summary>'
            f'<ul class="topic-records">{"".join(items)}</ul></details>')


def drawing_lists(model: dict, state_code: str, state_name: str, pattern: re.Pattern) -> list[str]:
    blocks = []
    for agency, rows in matching_records(model, state_code, pattern):
        items = []
        for record in rows[:MAX_DRAWINGS]:
            label = ' · '.join(part for part in (record.get('code'), display_title(record)) if part)
            items.append(f'<li><a href="{escape(record["url"], quote=True)}">{escape(label)}</a></li>')
        if len(rows) > MAX_DRAWINGS:
            items.append(f'<li><a href="{agency["route"]}">All {escape(agency["name"])} records</a></li>')
        blocks.append(_topic_details(f'{state_name} · {agency["name"]}', len(rows), items))
    return blocks


def add_topic_references(root: Path, model: dict, provisions: dict, patterns: dict, chapters: dict) -> int:
    changed = 0
    for slug, expression in patterns.items():
        path = root / 'topics' / f'{slug}.md'
        if not path.is_file():
            continue
        text = path.read_text(encoding='utf-8')
        if 'Washington MUTCD changes ·' in text:
            continue
        pattern = re.compile(expression, re.I)
        california = CALIFORNIA_SECTIONS.search(text)
        blocks = []
        for state, name, _ in STATES:
            rows = _unique([row for row in provisions[state]
                            if pattern.search(row['title']) or set(row['chapters']) & set(chapters.get(slug, []))
                            or row['section'].split('.')[0] in chapters.get(slug, [])])
            if rows:
                blocks.append(_topic_details(f'{name} MUTCD changes', len(rows), [
                    f'<li><a href="{row["href"]}">{_provision_label(row)} · {escape(row["title"])}</a></li>' for row in rows]))
            else:
                blocks.append(_topic_details(f'{name} MUTCD changes', 0, [
                    f'<li><a href="/mutcd/?state={STATE_SLUG[state]}">No state change in these chapters; read the federal text</a></li>']))
        if california:
            text = text[:california.end()] + '\n' + '\n'.join(blocks) + text[california.end():]
        heading = DRAWINGS_HEADING.search(text)
        if heading:
            lists = [block for state, name, _ in STATES for block in drawing_lists(model, state, name, pattern)]
            following = re.compile(r'^## |<h2[ >]', re.M).search(text, heading.end())
            end = following.start() if following else len(text)
            existing = [m for m in TOPIC_DETAILS.finditer(text, heading.end(), end)]
            signs = next((m for m in existing if 'Sign library matches' in m[0]), None)
            if lists and existing:
                at = signs.start() if signs else existing[-1].end()
                text = text[:at] + ('' if signs else '\n') + '\n'.join(lists) + ('\n' if signs else '') + text[at:]
            elif lists:
                text = text[:heading.end()] + '\n\n' + '\n'.join(lists) + '\n' + text[heading.end():]
        path.write_text(text, encoding='utf-8')
        changed += 1
    return changed


STATE_SLUG = {code: slug for code, _, slug in STATES}


def add_marking_references(root: Path, model: dict, pattern: re.Pattern) -> bool:
    """The marking library is cropped from the CA MUTCD; list the other states' marking drawings beside it."""
    path = root / 'markings' / 'index.md'
    if not path.is_file():
        return False
    text = path.read_text(encoding='utf-8')
    section = re.search(r'<section class="mcat-sec">', text)
    if not section or 'id="washington-oregon-markings"' in text:
        return False
    lists = [block for state, name, _ in STATES for block in drawing_lists(model, state, name, pattern)]
    body = ('<section class="state-parity"><h2 id="washington-oregon-markings">Washington and Oregon marking drawings</h2>'
            '<p>The cards below come from the CA MUTCD. For Washington, start with '
            '<a href="/mutcd/3b/?state=wa">MUTCD Part 3, Washington view</a>; for Oregon, '
            '<a href="/mutcd/3b/?state=or">MUTCD Part 3, Oregon view</a>.</p>' + ''.join(lists) + '</section>\n\n')
    path.write_text(text[:section.start()] + body + text[section.start():], encoding='utf-8')
    return True


def cad_counts(model: dict, record_files) -> list[tuple[dict, list[tuple[dict, int]]]]:
    result = []
    for state in model['states']:
        rows = []
        for agency in state['agencies']:
            count = sum(any(f['is_cad'] for f in record_files(r)) for c in agency['categories'] for r in c['records'])
            if count:
                rows.append((agency, count))
        result.append((state, sorted(rows, key=lambda row: -row[1])))
    return result


def add_cad_by_state(root: Path, model: dict, record_files) -> bool:
    path = root / 'cad' / 'index.md'
    if not path.is_file():
        return False
    text = path.read_text(encoding='utf-8')
    heading = '<h2 id="libraries">'
    if heading not in text or 'id="agency-cad-by-state"' in text:
        return False
    lines = ['<h3 id="agency-cad-by-state">Agency CAD files by state</h3>', '',
             '| State | Agencies with CAD files | Drawings with CAD |', '|---|---|---|']
    for state, rows in cad_counts(model, record_files):
        links = ', '.join(f'[{agency["name"]}]({agency["route"]}) ({count:,})' for agency, count in rows)
        lines.append(f'| [{state["name"]}]({state["route"]}) | {links} | {sum(count for _, count in rows):,} |')
    lines += ['', 'These files open from the issuing agency. Check units, scale and revision against the issued sheet.', '']
    after = text.index('</div>\n\n', text.index(heading)) if '</div>\n\n' in text[text.index(heading):] else None
    at = after + len('</div>\n\n') if after is not None else len(text)
    path.write_text(text[:at] + '\n'.join(lines) + '\n' + text[at:], encoding='utf-8')
    return True


def apply(docs_root: Path, model: dict, record_files) -> dict:
    from topic_reader import PATTERNS
    from topics_def import CHAPS

    root = Path(docs_root)
    provisions = load_provisions()
    result = {
        'signs': add_sign_references(root, provisions, state_sign_drawings(model)),
        'topics': add_topic_references(root, model, provisions, PATTERNS, CHAPS),
        'markings': add_marking_references(root, model, re.compile(PATTERNS['striping-intersections'], re.I)),
        'cad': add_cad_by_state(root, model, record_files),
    }
    print('Washington and Oregon references: ' + ', '.join(f'{k} {v}' for k, v in result.items()))
    return result
