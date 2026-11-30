"""The CAD Store page for the existing-conditions base map: the template and its rules, from
data/reference/basemap/rules.json and layer-map.json (one source for the page, the checker and the build)."""
import json
from html import escape
from pathlib import Path

from current_catalog import BASE
DATA = Path('data/reference/basemap')


def link(src):
    href = src['href'] if src['href'].startswith('http') else BASE + src['href']
    return f'<a href="{href}">{escape(src["title"])}</a>'


def build(root):
    rules = json.loads((DATA / 'rules.json').read_text())
    layers = json.loads((DATA / 'layer-map.json').read_text())
    out = ['---', 'title: Existing-conditions base map',
           'description: Template and drafting rules for existing-conditions striping base maps built from approved plans, '
           'cross-sections, the curb line and image reads.', 'tableOfContents: false', '---', '',
           f'<p class="landing-lede">{escape(rules["scope"])}</p>', '',
           '<p>This drafting profile uses international feet and a 0.05-degree curb-angle check. '
           'Georeferenced map datasets retain their native units, layers and source-specific geometry QA.</p>', '',
           f'<p><a class="ai-btn" download href="{BASE}/downloads/cad-tools/BASEMAP-EXISTING.dwt">BASEMAP-EXISTING.dwt</a> '
           'AutoCAD 2000 template in feet: base map layers, no-plot layers, striping line types and the arrow, word and '
           'symbol blocks. Use the layers already in a drawing when it has them.</p>', '',
           '<table><thead><tr><th>Severity</th><th>Meaning</th></tr></thead><tbody>']
    for level, meaning in rules['severity'].items():
        out.append(f'<tr><td>{level}</td><td>{escape(meaning)}</td></tr>')
    out.append('</tbody></table>')
    groups = []
    for r in rules['rules']:
        if r['group'] not in groups:
            groups.append(r['group'])
    for group in groups:
        out += ['', f'## {group}', '', '<table><thead><tr><th>Rule</th><th>Requirement</th></tr></thead><tbody>']
        for r in rules['rules']:
            if r['group'] != group:
                continue
            src = ' · '.join(link(s) for s in r.get('sources', []))
            src = f'<br><small>{src}</small>' if src else ''
            out.append(f'<tr id="{r["id"].lower()}"><td>{r["id"]}<br><small>{r["severity"]}</small></td>'
                       f'<td>{escape(r["rule"])}{src}</td></tr>')
        out.append('</tbody></table>')
    out += ['', '## Layer map', '', '<table><thead><tr><th>Element</th><th>Layer</th><th>Plots</th></tr></thead><tbody>']
    for spec in layers['types'].values():
        out.append(f'<tr><td>{escape(spec["draws"][0].upper() + spec["draws"][1:])}</td><td>{spec["layer"]}</td>'
                   f'<td>{"Yes" if spec["plot"] else "No"}</td></tr>')
    out.append('</tbody></table>')
    page = root / 'cad' / 'base-map.md'
    page.parent.mkdir(parents=True, exist_ok=True)
    page.write_text('\n'.join(out) + '\n')
    return page
