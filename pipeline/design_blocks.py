"""Publish marking and signal block libraries from their shared catalog."""
import json
import re
from html import escape
from pathlib import Path
from urllib.parse import quote

from current_catalog import BASE


# One arrow, one card: a mirrored arrow is the same figure placed for the other hand, so it shares the card of
# the figure Caltrans draws. base code: (card title, drawn hand, mirrored hand)
HANDED = {
    'CT-A24A-TYPE-IV-L': ('Turn arrow', 'Left', 'Right'),
    'CT-A24A-TYPE-VI': ('Lane drop arrow', 'Right lane', 'Left lane'),
    'CT-A24A-TYPE-VII-L': ('Through and turn arrow', 'Left', 'Right'),
    'CT-A24B-TYPE-II-L': ('Type II arrow', 'Left', 'Right'),
    'CT-A24B-TYPE-III-L': ('Type III arrow', 'Left', 'Right'),
}


def actions(code, href, files, route):
    """Add and DWG buttons; an arrow with a mirrored hand offers both hands on its one card."""
    other = mirror_of(code)
    if code not in HANDED or other not in files:
        return (f'<span class="block-actions"><button type="button" data-block-add="{escape(code)}">Add</button>'
                f'<a download href="{href}">DWG</a></span>')
    _, drawn, mirrored = HANDED[code]
    other_href = f'{BASE}/{quote((Path("downloads") / route / files[other]).as_posix())}'
    return (f'<span id="{escape(other.lower())}" class="block-actions handed">'
            f'<button type="button" data-block-add="{escape(code)}" data-add-label="Add {escape(drawn.lower())}">Add {escape(drawn.lower())}</button>'
            f'<a download href="{href}">{escape(drawn)} DWG</a>'
            f'<button type="button" data-block-add="{escape(other)}" data-add-label="Add {escape(mirrored.lower())}">Add {escape(mirrored.lower())}</button>'
            f'<a download href="{other_href}">{escape(mirrored)} DWG</a></span>')


# Headings people read; the group keys stay as the data names them.
GROUP_LABEL = {'Words and symbols': 'Symbols', 'Dynamic blocks': 'Dynamic blocks from LA plans'}


def mirror_of(code):
    return code[:-2] + '-R' if code.endswith('-L') else code + '-MIRROR'


def build(root, lookup):
    catalog = json.loads(Path('data/reference/design-blocks.json').read_text())
    details = json.loads(Path('data/reference/block-info.json').read_text())   # pipeline/block_info.py
    for route, collection in catalog.items():
        title = collection['title']
        href = f'{BASE}/{route}/'
        page = root / route / 'index.md'
        page.parent.mkdir(parents=True, exist_ok=True)
        lines = ['---', 'title: ' + json.dumps(title), 'tableOfContents: false', '---', '']
        lines.extend([f'<link rel="stylesheet" href="{BASE}/js/block-cart.css">',
                      f'<script src="{BASE}/js/pavement-alphabet.js" defer></script>',
                      f'<script src="{BASE}/js/block-generators.js" defer></script>',
                      f'<script src="{BASE}/js/block-cart.js" defer></script>', ''])
        lines.extend(['<div class="block-tools"><button type="button" onclick="window.SSSBlockCart&&SSSBlockCart.open()">Open block cart</button>'
                      '<button type="button" data-block-editor="crosswalk">Block editor</button>'
                      + ('<button type="button" data-block-editor="pavetext">Pavement text</button>' if route == 'markings/cad' else '') + '</div>', ''])
        if collection.get('preview'):
            image = Path('public') / collection['preview']
            if not image.is_file():
                raise ValueError(f'Missing preview: {image}')
            lines.extend([f'<img src="{BASE}/{quote(collection["preview"])}" alt="{escape(title)} overview" loading="lazy" style="max-width:100%;background:#fff">', ''])
        rows = []
        for item in collection.get('downloads', []):
            asset = Path('public') / item['path']
            if not asset.is_file():
                raise ValueError(f'Missing download: {asset}')
            rows.append(f'<tr><td><a download href="{BASE}/{quote(item["path"])}">{escape(item["label"])}</a></td><td>{escape(item["note"][:1].upper() + item["note"][1:])}</td></tr>')
        if rows or collection.get('note'):
            lines.append('<details class="cad-more"><summary>Whole libraries and drawing conventions</summary>'
                         + (f'<table class="cad-downloads"><tbody>{"".join(rows)}</tbody></table>' if rows else '')
                         + (f'<p>{escape(collection["note"])}</p>' if collection.get('note') else '') + '</details>')
            lines.append('')
        groups = {name: [] for name in collection['groups']}
        used = set()
        mirrors = {mirror_of(base): base for base in HANDED}
        files = {row['code']: row['file'] for row in collection['blocks']}
        for row in collection['blocks']:
            code, filename = row['code'], row['file']
            if not code.strip() or code.casefold() in used or Path(filename).name != filename or not filename.lower().endswith('.dwg'):
                raise ValueError(f'Invalid block in {route}: {row}')
            used.add(code.casefold())
            asset = Path('downloads') / route / filename
            with (Path('public') / asset).open('rb') as drawing:
                if not drawing.read(6).startswith(b'AC10'):
                    raise ValueError(f'Invalid DWG: {asset}')
            size = row.get('size')
            label = row.get('title', row['name']) + (f' · {size[0]:g} × {size[1]:g} ft' if size else '') + (f' · {row["dynamic"]}' if row.get('dynamic') else '')
            preview = Path('block-previews') / route / (Path(filename).stem + '.svg')
            if not (Path('public') / preview).is_file():
                raise ValueError(f'Missing preview picture: {preview} (run pipeline/block_previews.py)')
            if code in mirrors and mirrors[code] in files:
                continue                                    # offered on the card of the figure it mirrors
            if code in HANDED and mirror_of(code) in files:
                label = HANDED[code][0] + label[len(row.get('title', row['name'])):]
            groups[row['group']].append((code, label, asset, preview, row.get('placement', '')))
        if not used:
            lines.append('No DWG blocks have been published yet. Browse the design references below.')
        for group, rows in groups.items():
            if not rows:
                continue
            lines.extend(['', '## ' + GROUP_LABEL.get(group, group), '', '<div class="block-grid">'])
            for code, name, asset, preview, place in sorted(rows):
                href = f'{BASE}/{quote(asset.as_posix())}'
                detail = dict(details.get(code, {}), placement=place) if place else details.get(code, {})
                data = escape(json.dumps(detail, separators=(',', ':')), quote=True)
                lines.append(f'<figure class="block-card" id="{escape(code.lower())}" data-info="{data}"><a class="block-zoom" href="{BASE}/{quote(preview.as_posix())}" aria-label="View {escape(code)} larger">'
                             f'<img src="{BASE}/{quote(preview.as_posix())}" alt="{escape(name)}" loading="lazy" decoding="async"></a>'
                             f'<figcaption><strong>{escape(re.sub(r"[;,]\s*(?:with\s+)?(?:existing|proposed|remove)\b.*states?$", "", name.split(" · ")[0], flags=re.I))}</strong>' + (f'<span class="block-code">{escape(code)}</span>' if route != 'markings/cad' else '') +
                             actions(code, href, files, route) + '</figcaption></figure>')
            lines.append('</div>')
        lines.extend(['', '## Design references', ''])
        for name, path in collection['references'].items():
            url = path if path.startswith('https://') else f'{BASE}/{path}'
            lines.append(f'- [{name}]({url})')
        page.write_text('\n'.join(lines)+'\n')
        lookup.setdefault(title.upper(), []).append([title, href])
