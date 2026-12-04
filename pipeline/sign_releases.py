"""Prepare FHWA Release 5 and 6 sign pages from the official release table and verified PDF bookmarks."""
from collections import defaultdict
from html import escape
from pathlib import Path
import json
import re

BASE = ''
FHWA = 'https://mutcd.fhwa.dot.gov/kno-shs_2024-release-status/'
CATALOG = Path('data/reference/fhwa-layouts-5-6.json')


def load_catalog():
    """Require a verified combined-book page or individual issued artwork."""
    from fhwa_release_art import load_manifest
    rows = json.loads(CATALOG.read_text())
    individual = load_manifest()['signs']
    invalid = [row['code'] for row in rows
               if not isinstance(row.get('pages'), list)
               or not row['pages'] and row['code'] not in individual
               or any(type(page) is not int or page < 1 for page in row['pages'])
               or row['pages'] != sorted(set(row['pages']))]
    if invalid:
        raise ValueError('FHWA issued signs need verified layouts/artwork: ' + ', '.join(invalid))
    for row in rows:
        row['source_art'] = individual.get(row['code'])
    return rows


def release_previews():
    """Exact issued artwork for the final preview index, after base imports."""
    previews = {}
    for row in load_catalog():
        slug = re.sub('[^a-z0-9-]+', '-', row['code'].lower()).strip('-')
        if row['source_art']:
            images = [face['public'] for face in row['source_art']['faces']]
        else:
            images = [f'/figs/fhwa-shs/{row["file"][:-4]}-{page}.webp' for page in row['pages']]
        previews[f'{BASE}/signs/{slug}/'] = dict(t=row['code'] + ' ' + row['name'],
                                                i=images[:4], exact=True)
    return previews


def prepare(root, lookup):
    rows = load_catalog()
    cards = defaultdict(list)
    for row in rows:
        code, name = row['code'], row['name']
        release, pages = row['release'], row['pages']
        slug = re.sub('[^a-z0-9-]+', '-', code.lower()).strip('-')
        url = f'{BASE}/signs/{slug}/'
        path = root / 'signs' / (slug+'.md')
        if path.exists():
            raise ValueError(f'FHWA layout conflicts with existing sign page: {code}')
        source = FHWA+'pdf/'+row['file']
        lines = ['---', 'title: '+json.dumps(code+' '+name), 'tableOfContents: false', '---', '',
                 f'FHWA Standard Highway Signs, 2024 Edition · Release {release} · Issued {row["date"]}.', '']
        thumb = ''
        if pages:
            lines.append(f'[Open the official dimensioned drawing]({source}#page={pages[0]})')
            figures = []
            for i, page in enumerate(pages,1):
                img = f'/figs/fhwa-shs/{row["file"][:-4]}-{page}.webp'
                label = f'{escape(code)} · Sheet {i} of {len(pages)}'
                if Path('public'+img).is_file():
                    if not thumb:
                        from PIL import Image
                        preview = img.replace('/fhwa-shs/', '/fhwa-shs/chart/')
                        target = Path('public'+preview)
                        target.parent.mkdir(parents=True, exist_ok=True)
                        with Image.open('public'+img) as sheet:
                            sheet.thumbnail((400, 320))
                            sheet.save(target, 'WEBP', quality=82)
                        thumb = f'<span class="simg"><img loading="lazy" decoding="async" src="{BASE}{preview}" alt=""></span>'
                    figures.append(f'<figure class="mfig"><span id="sheet-{i}"></span><a href="{BASE}{img}"><img src="{BASE}{img}" loading="lazy" alt="{label}, FHWA dimensioned layout"></a><figcaption>{label} · <a href="{source}#page={page}">Official PDF page {page}</a></figcaption></figure>')
                elif len(pages)>1:
                    lines.append(f'- [Sheet {i}]({source}#page={page})')
            if figures:lines.extend(['','<div class="mfig-grid">'+''.join(figures)+'</div>'])
        else:
            art = row['source_art']
            for asset in [*art['faces'], *art['layouts']]:
                if not Path('public' + asset['public']).is_file():
                    raise ValueError('Missing verified FHWA original: ' + asset['public'])
            face = art['faces'][0]['public']
            thumb = f'<span class="simg"><img loading="lazy" decoding="async" src="{BASE}{face}" alt=""></span>'
            lines.extend(['## Sign faces', '', '<div class="mfig-grid">' + ''.join(
                f'<figure class="mfig"><a href="{BASE}{asset["public"]}"><img src="{BASE}{asset["public"]}" '
                f'loading="lazy" alt="{escape(code)} · {escape(asset["label"])}"></a>'
                f'<figcaption>{escape(code)} · {escape(asset["label"])} · '
                f'<a href="{BASE}{asset["public"]}">Official SVG</a></figcaption></figure>'
                for asset in art['faces']) + '</div>', '', '## Dimensioned layouts', ''])
            figures = []
            for i, asset in enumerate(art['layouts'], 1):
                image = asset['preview']
                if not Path('public' + image).is_file():
                    raise ValueError('Missing FHWA layout rendering: ' + image)
                label = f'{escape(code)} · SHS sheet {escape(asset["label"])}'
                figures.append(f'<figure class="mfig"><span id="sheet-{i}"></span>'
                               f'<a href="{BASE}{asset["public"]}"><img src="{BASE}{image}" loading="lazy" '
                               f'alt="{label}, FHWA dimensioned layout"></a><figcaption>{label} · '
                               f'<a href="{BASE}{asset["public"]}">Official PDF</a></figcaption></figure>')
            lines.extend(['<div class="mfig-grid">' + ''.join(figures) + '</div>', '',
                          f'[FHWA original vector and layout archive]({FHWA}zip_files/2024_SHS_Release_5-Guide_Signs_Vector_Graphics.zip)'])
        lines.extend(['','[California MUTCD sign provisions]('+BASE+'/ca-mutcd/) · [FHWA release history]('+FHWA+'index.htm)',''])
        path.write_text('\n'.join(lines))
        category = 'regulatory' if code.startswith('R') else 'guide'
        lookup.setdefault(code.upper(),[]).insert(0,[f'{code} {name} · FHWA Release {release}',url])
        cards[category].append(f'<a class="scard" data-cat="{category}" data-ca="unverified" data-code="{escape(code)}" data-name="{escape(name.lower())}" href="{url}">{thumb}<span class="scode">{escape(code)}</span><span class="sname">{escape(name)}</span></a>')
    index = root/'signs/index.md'
    new = ''.join(f'<div class="sseries" data-cat="{k}"><h3>FHWA {k} layouts · Releases 5 and 6</h3><div class="sgrid">{"".join(v)}</div></div>' for k,v in cards.items())
    index.write_text(index.read_text().replace('<script>', new+'\n\n<script>',1))
