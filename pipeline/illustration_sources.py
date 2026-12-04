"""Read the same California paragraph text used by the published reader.

Figure-gap decisions must include the PDF text-run replacements: the original
Markdown can omit California's added references to figures. This helper uses
only committed sources and supports a clean, standalone artwork build.
"""
from __future__ import annotations
import html
import json
import re
from pathlib import Path


def prepared_manual(root, edition, chapter):
    root = Path(root)
    chapter = chapter.lower()
    src = (root / 'src/content/docs' / edition / (chapter + '.md')).read_text()
    if edition != 'ca-mutcd':
        return src
    ref = root / 'data/reference'
    urls = json.loads((ref / 'ca-chapter-urls.json').read_text())
    code = chapter.upper()
    if code not in urls:
        return src
    file = ref / 'provisions' / (chapter + '.json')
    records = json.loads(file.read_text()) if file.exists() else {}
    section = ''
    lines, seen = [], {}
    for line in src.splitlines():
        match = re.match(r'## (\d[A-Z]\.\d+(?:\(CA\))?)', line)
        if match:
            section = match[1]
        paragraph = re.fullmatch(r'<p><span class="pn">([^<]*)</span> (.*)</p>', line)
        if paragraph:
            number, body = paragraph.groups()
            seen[section, number] = seen.get((section, number), 0) + 1
            key = number if seen[section, number] == 1 else f'{number}-{seen[section, number]}'
            entry = records.get(section, {}).get(key)
            page = entry[0] if isinstance(entry, list) else entry
            url = urls[code] + ('#page=' + str(page) if page else '')
            if isinstance(entry, list):
                runs = []
                for style, wording in entry[1]:
                    if not wording.strip():
                        continue
                    value = html.escape(wording.strip())
                    if style & 2:
                        value = '<span class="ca">' + value + '</span>'
                    if style & 1:
                        value = '<del data-pagefind-ignore>' + value + '</del>'
                    runs.append(value)
                body = ' '.join(runs)
            if not page and ('class="ca"' in body or not records):
                body = 'Consult the official chapter for the marked-up provision.'
            slug = section.lower().replace('.', '').replace('(', '').replace(')', '')
            line = (f'<p id="{slug}-p{key}"><a class="pn" data-pagefind-ignore href="{url}" '
                    f'aria-label="Official source, paragraph {number}">{number}</a> {body}</p>')
        lines.append(line)
    return '\n'.join(lines) + '\n'
