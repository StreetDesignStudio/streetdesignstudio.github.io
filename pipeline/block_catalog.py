"""Block catalog download: every block of the site's whole libraries, with its description and links.

One row per block of the sign master and of the five marking, signal and survey library drawings (the
same blocks as the tool palettes), written during the site build after the tool palettes:
  public/downloads/cad-tools/BLOCK-CATALOG.xlsx   filterable sheet with live links
  public/downloads/cad-tools/BLOCK-CATALOG.csv    the same rows as plain text

Links are absolute so they work from a downloaded file.
"""
from __future__ import annotations

import csv
import io
import json
import re
import zipfile
from pathlib import Path
from urllib.parse import quote
from xml.sax.saxutils import escape

SITE = 'https://streetdesignstudio.github.io'
FOLDER = 'downloads/cad-tools'
STEM = 'BLOCK-CATALOG'
ZIP_TIME = (2026, 12, 16, 0, 0, 0)
# Whole-library drawings are over 1 MB and are served from the download store under hashed names, which
# a downloaded file cannot follow, so every row links to the CAD landing that lists them.
COLUMNS = [('Block', 26), ('Description', 60), ('Discipline', 18), ('Group', 26), ('Library drawing', 30),
           ('Tool palette', 32), ('Dynamic', 9), ('Federal MUTCD master', 12), ('California MUTCD master', 12),
           ('Block page', 14), ('Single drawing', 14), ('Whole libraries', 16)]
LINKS = {'Block page', 'Single drawing', 'Whole libraries'}


def served(path):
    """The address a published file is served from: folders moved to a media shard site
    (data/reference/storage.json, pipeline/media_shards.py) are served under /<shard repo>/."""
    rel = path.lstrip('/')
    shards = json.loads(Path('data/reference/storage.json').read_text())['shards']
    for repo, prefixes in shards.items():
        if any(rel.startswith(prefix) for prefix in prefixes):
            return repo + '/' + rel
    return rel


def url(path):
    return SITE + '/' + quote(served(path), safe='/?=&')


def rows(public=Path('public')):
    """Catalog rows in palette order: signs by group, then each library by catalog group."""
    import master_catalog
    import tool_palettes
    config = json.loads(tool_palettes.CONFIG.read_text())
    signs = config['signs']
    sign_rows = tool_palettes.sign_rows(public)
    records = master_rows(public)
    members = {}
    for key in ('mutcd', 'ca-mutcd'):
        spec = getattr(master_catalog, 'SUBSETS', {}).get(key)
        if spec and master_catalog.subset_pin(key) and records:
            members[key] = {r['blockName'] for r in master_catalog.subset(records, key)}
    files = {r['blockName']: r['file'] for r in records if r.get('file', '').startswith('individual/')}
    labels = sign_labels(public)
    out = []
    for r in sign_rows:
        own = r['description'] if r['description'] and not re.fullmatch(r'(?i)cal-[\w-]+|[\w-]+\.dwg', r['description']) else ''
        out.append({'Block': r['name'], 'Description': labels.get(r['name']) or own or series(r['name'], r['group']), 'Discipline': 'Signs', 'Group': r['group'],
                    'Library drawing': signs['file'], 'Tool palette': signs['palettes'].get(r['group'], ''),
                    'Dynamic': 'No',
                    'Federal MUTCD master': ('Yes' if r['name'] in members['mutcd'] else 'No') if 'mutcd' in members else '',
                    'California MUTCD master': ('Yes' if r['name'] in members['ca-mutcd'] else 'No') if 'ca-mutcd' in members else '',
                    'Block page': url('/signs/cad/?q=' + r['name']),
                    'Single drawing': url('/downloads/sign-blocks/' + files[r['name']]) if r['name'] in files else '',
                    'Whole libraries': url('/cad/')})
    held = json.loads(tool_palettes.LIBRARIES.read_text())['libraries']
    entities = json.loads((public / 'data/cad-block-entities/index.json').read_text())
    catalog = json.loads(Path('data/reference/design-blocks.json').read_text())
    order = {g: i for c in catalog.values() for i, g in enumerate(c['groups'])}
    for lib in config['libraries']:
        for name in sorted(held[lib['file']], key=lambda b: (order.get(entities[b]['group'], 99), tool_palettes.natural(b))):
            e = entities[name]
            out.append({'Block': name, 'Description': e.get('name', ''), 'Discipline': lib['group'].capitalize(),
                        'Group': e.get('group', ''), 'Library drawing': lib['file'], 'Tool palette': lib['palette'],
                        'Dynamic': 'Yes' if e.get('dynamic') else 'No', 'Federal MUTCD master': '',
                        'California MUTCD master': '', 'Block page': url('/' + e['route'] + '/'),
                        'Single drawing': url('/downloads/' + e['file']) if e.get('file') else '',
                        'Whole libraries': url('/cad/')})
    return out


def master_rows(public):
    """The sign master's rows (code and block name), as the federal and California masters were chosen from."""
    manifest = public / 'downloads/sign-blocks/manifest.json'
    faces = public / 'data/plan-face-options.json'
    if not manifest.is_file():
        return []
    rows = json.loads(manifest.read_text())['records']
    if faces.is_file():
        rows += json.loads(faces.read_text())
    return rows


def sign_labels(public):
    """Sign descriptions: the site's own description first, then the published size-table name."""
    import zipfile as zf
    import master_catalog
    from cad_sign_catalog import designation_key
    with zf.ZipFile(master_catalog.PUBLIC / master_catalog.REFERENCE) as archive:
        index = json.loads(archive.read('sign-standards.json'))
    table = {}
    for row in sorted(index['tableRows'].values(), key=lambda r: r['publisher'] != 'FHWA'):
        if row.get('designation') and row.get('label'):
            table.setdefault(designation_key(row['designation']), row['label'])
    for path in ('data/signs/signs.json', 'data/signs/ca_extra.json'):
        for row in json.loads(Path(path).read_text()):
            if row.get('code') and row.get('name'):
                table.setdefault(designation_key(row['code']), row['name'])
    own = json.loads(Path('data/reference/sign-descriptions.json').read_text())
    names = [r['blockName'] for r in json.loads((public / 'data/sign-block-options.json').read_text())]
    return {n: own.get(n) or describe(n, lambda code: table.get(designation_key(code), '')) for n in names}


# Series names (MUTCD sign series) for signs whose own number has no table name in the sources above.
SERIES = [(r'D1-', 'Destination sign'), (r'M1-', 'Route sign'), (r'M2-', 'Junction auxiliary sign'),
          (r'M3-', 'Cardinal direction auxiliary sign'), (r'M4-', 'Alternative route auxiliary sign'),
          (r'M5-', 'Advance turn arrow auxiliary sign'), (r'M6-', 'Directional arrow auxiliary sign'),
          (r'M7-', 'Trailblazer auxiliary sign'), (r'W13-1', 'Advisory speed plaque'),
          (r'W14-1P|W14-2P', 'Dead end or no outlet plaque'), (r'R81', 'Bicycle regulatory sign')]


def series(name, group):
    for pattern, label in SERIES:
        if re.match(pattern, name):
            m = re.search(r'(?:\((\d+)\)|-(\d{2}))$', name)
            return label + (f' ({m.group(1) or m.group(2)} mph)' if m and label.startswith('Advisory') else '')
    return {'Guide and route markers': 'Guide or route marker sign', 'Object markers': 'Object marker'}.get(group, f'{group} sign' if group else '')


def describe(name, look):
    """A sign's table name, or the name of the sign it varies (hand, value, modified), with the variation."""
    if look(name):
        return look(name)
    code, notes = name, []
    if '(MOD)' in code:
        code, notes = code.replace('(MOD)', ''), notes + ['modified']
    for pattern, note in ((r'\((LT|L)\)', 'left'), (r'\((RT|R)\)', 'right')):
        if re.search(pattern, code):
            code, notes = re.sub(pattern, '', code), notes + [note]
    m = re.fullmatch(r'(.+-\d+[A-Z]?)(L|R)((?:\(CA\))?)', code)
    if m and not look(code):
        code, notes = m.group(1) + m.group(3), notes + ['left' if m.group(2) == 'L' else 'right']
    m = re.fullmatch(r'(.+?)(?:\((\d+)\)|-(\d{2}))((?:P)?)', code)
    if m and not look(code) and look(m.group(1) + m.group(4)):
        code, notes = m.group(1) + m.group(4), notes + [(m.group(2) or m.group(3)) + ' mph' if code.startswith(('R2-1', 'W13')) else 'value ' + (m.group(2) or m.group(3))]
    base = look(code) or ''
    return f'{base} ({", ".join(notes)})' if base and notes else base


def csv_bytes(table):
    buffer = io.StringIO()
    writer = csv.DictWriter(buffer, [c for c, _ in COLUMNS], lineterminator='\r\n')
    writer.writeheader()
    writer.writerows(table)
    return ('﻿' + buffer.getvalue()).encode()


def _col(i):
    name = ''
    i += 1
    while i:
        i, r = divmod(i - 1, 26)
        name = chr(65 + r) + name
    return name


def _text(s):
    return escape(''.join(ch for ch in str(s) if ch in '\t\n\r' or ord(ch) >= 32))


def xlsx_bytes(table):
    """A one-sheet workbook: header row frozen and filtered, links as hyperlinks, written without extra packages."""
    names = [c for c, _ in COLUMNS]
    links, sheet_rows = [], []
    header = ''.join(f'<c r="{_col(i)}1" t="inlineStr" s="1"><is><t>{_text(c)}</t></is></c>' for i, c in enumerate(names))
    sheet_rows.append(f'<row r="1">{header}</row>')
    for n, row in enumerate(table, start=2):
        cells = []
        for i, c in enumerate(names):
            value = row.get(c, '')
            if not value:
                continue
            ref = f'{_col(i)}{n}'
            if c in LINKS:
                links.append((ref, value))
                cells.append(f'<c r="{ref}" t="inlineStr" s="2"><is><t>{"Open" if c != "Library download" else "Download"}</t></is></c>')
            else:
                cells.append(f'<c r="{ref}" t="inlineStr"><is><t xml:space="preserve">{_text(value)}</t></is></c>')
        sheet_rows.append(f'<row r="{n}">{"".join(cells)}</row>')
    last = f'{_col(len(names) - 1)}{len(table) + 1}'
    cols = ''.join(f'<col min="{i + 1}" max="{i + 1}" width="{w}" customWidth="1"/>' for i, (_, w) in enumerate(COLUMNS))
    sheet = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
             '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
             'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
             '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>'
             '</sheetView></sheetViews>'
             f'<cols>{cols}</cols><sheetData>{"".join(sheet_rows)}</sheetData><autoFilter ref="A1:{last}"/>'
             '<hyperlinks>' + ''.join(f'<hyperlink ref="{ref}" r:id="rId{k + 1}"/>' for k, (ref, _) in enumerate(links)) +
             '</hyperlinks></worksheet>')
    rels = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
            ''.join(f'<Relationship Id="rId{k + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" '
                    f'Target="{escape(target, {chr(34): "&quot;"})}" TargetMode="External"/>' for k, (_, target) in enumerate(links)) +
            '</Relationships>')
    styles = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
              '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
              '<fonts count="3"><font><sz val="10"/><color rgb="FF00242E"/><name val="Albert Sans"/></font>'
              '<font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Albert Sans"/></font>'
              '<font><u/><sz val="10"/><color rgb="FF1B795A"/><name val="Albert Sans"/></font></fonts>'
              '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>'
              '<fill><patternFill patternType="solid"><fgColor rgb="FF00574A"/><bgColor indexed="64"/></patternFill></fill></fills>'
              '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
              '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
              '<cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="center"/></xf>'
              '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>'
              '<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="center"/></xf></cellXfs>'
              '</styleSheet>')
    workbook = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
                'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
                '<sheets><sheet name="Blocks" sheetId="1" r:id="rId1"/></sheets>'
                '<definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">'
                f'Blocks!$A$1:${_col(len(names) - 1)}${len(table) + 1}</definedName></definedNames></workbook>')
    parts = {
        '[Content_Types].xml': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            '<Default Extension="xml" ContentType="application/xml"/>'
            '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
            '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
            '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>',
        '_rels/.rels': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
        'xl/workbook.xml': workbook,
        'xl/_rels/workbook.xml.rels': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
            '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
        'xl/styles.xml': styles,
        'xl/worksheets/sheet1.xml': sheet,
        'xl/worksheets/_rels/sheet1.xml.rels': rels,
    }
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, 'w', zipfile.ZIP_DEFLATED) as archive:
        for name, text in parts.items():
            info = zipfile.ZipInfo(name, ZIP_TIME)
            info.compress_type = zipfile.ZIP_DEFLATED
            archive.writestr(info, text.encode())
    return buffer.getvalue()


def build(root=None, public=Path('public')):
    """Write the catalog files and fill the catalog links on the CAD landing and Tool palettes page."""
    table = rows(public)
    out = public / FOLDER
    out.mkdir(parents=True, exist_ok=True)
    (out / (STEM + '.xlsx')).write_bytes(xlsx_bytes(table))
    (out / (STEM + '.csv')).write_bytes(csv_bytes(table))
    if root is not None:
        fill_pages(root, public, len(table))
    return table


def fill_pages(root, public, count):
    from current_catalog import BASE
    start, end = '<!-- block-catalog:start -->', '<!-- block-catalog:end -->'
    body = (f'<p class="block-catalog"><a download href="{BASE}/{FOLDER}/{STEM}.xlsx">Block catalog (Excel, {count:,} blocks)</a>'
            f' or <a download href="{BASE}/{FOLDER}/{STEM}.csv">CSV</a>: every block with its description, library, tool palette and links.</p>')
    for page in (root / 'cad' / 'index.md', root / 'cad' / 'tool-palettes.md'):
        if not page.is_file():
            continue
        text = page.read_text()
        if start not in text or end not in text:
            continue
        a, b = text.index(start) + len(start), text.index(end)
        new = text[:a] + '\n\n' + body + '\n\n' + text[b:]
        if new != text:
            page.write_text(new)
