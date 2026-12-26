"""Landing pages: one CAD hub with shared tabs, and the pavement marking landing laid out for lookup.

Runs last in prepare_reference.py, after every generator has written its cards, so the pages are arranged
from what was actually built.
"""
import re
from html import escape
from pathlib import Path

BASE = ''
CAD_TABS = [('cad', 'Store home'), ('signs/cad', 'Signs'), ('markings/cad', 'Pavement markings'),
            ('signals/cad', 'Signals and survey'),
            ('cad/autolisp', 'AutoLISP'), ('cad/burbank', 'Burbank'),
            ('markings/line-types', 'Line types', 'cad-line-types'), ('cad/base-map', 'Base map'),
            ('cad', 'Custom blocks', 'make'),
            ('cad', 'Setup files', 'setup')]


def cad_tabs(current):
    """The CAD Store band shared by every CAD page: name, departments, cart. current is the page's route."""
    links = []
    for item in CAD_TABS:
        route, label = item[0], item[1]
        anchor = '#' + item[2] if len(item) > 2 else ''
        here = route == current and (not anchor or route != 'cad')
        links.append(f'<a href="{BASE}/{route}/{anchor}"' + (' aria-current="page"' if here else '') + f'>{escape(label)}</a>')
    cart = (f'<a class="cad-store-cart" href="{BASE}/cad/?cart=1" '
            'onclick="if(window.SSSBlockCart){SSSBlockCart.open();return false}">Cart</a>')
    return (f'<div class="cad-store not-content"><a class="cad-store-name" href="{BASE}/cad/">CAD Store</a>'
            '<nav class="cad-tabs" aria-label="CAD Store">' + ''.join(links) + '</nav>' + cart + '</div>')


def add_cad_tabs(root):
    """Install the CAD Store navigation and current catalog controls."""
    from sign_cart_ui import asset_url

    block_cart = asset_url("block-cart.js")
    for route in ('cad', 'signs/cad', 'markings/cad', 'signals/cad', 'markings/line-types', 'cad/base-map'):
        page = next((p for p in (root / route / 'index.md', root / (route + '.md')) if p.is_file()), None)
        if page is None:
            continue
        original = page.read_text()
        text = original.replace('src="/js/block-cart.js"', f'src="{block_cart}"')
        without_tabs = re.sub(r'<nav class="cad-tabs".*?</nav>\n?', '', text, flags=re.S)
        if 'class="cad-store ' not in without_tabs:
            head, sep, body = without_tabs.partition('\n---\n')
            text = head + sep + '\n' + cad_tabs(route) + '\n' + body
        if text != original:
            page.write_text(text)


CAD_LIBRARY_FILES = [
    # route, file, what it holds
    ('markings/cad', 'PAVEMENT-MARKING-LIBRARY.dwg', 'Pavement marking blocks at true size, in feet: arrows, words, numerals, symbols and crosswalks'),
    ('markings/cad', 'STRIPING-PLAN-LIBRARY.dwg', 'Striping plan blocks from the LA signing and striping plan library'),
    ('signals/cad', 'SIGNAL-LIBRARY.dwg', 'Caltrans electrical symbols, Standard Plans ES-1A to ES-1C'),
    ('signals/cad', 'SIGNAL-PLAN-LIBRARY.dwg', 'Signal plan blocks from the LA signal plan library'),
    ('signals/cad', 'SURVEY-LIBRARY.dwg', 'Survey, utility and site symbols for base maps'),
]


def _mb(n):
    return f'{n / 1048576:.1f} MB' if n >= 1048576 else f'{max(1, round(n / 1024)):,} KB'


def cad_libraries(root, public=Path('public'), reference=Path('data/reference')):
    """The Store home lists every one-file library: the sign master, the sign drawing archive and the
    marking, signal and survey libraries, each with its real size, so a whole set is one click away."""
    import json
    page = root / 'cad' / 'index.md'
    if not page.is_file():
        return
    text = page.read_text()
    start, end = '<!-- cad-libraries:start -->', '<!-- cad-libraries:end -->'
    if start not in text or end not in text:
        return
    rows = []
    manifest = public / 'downloads' / 'sign-blocks' / 'manifest.json'
    pin = reference / 'cad-block-downloads' / 'catalog-master.json'
    if manifest.is_file():
        data = json.loads(manifest.read_text())
        blocks = json.loads(pin.read_text()).get('blocks') if pin.is_file() else None
        holds = (f'All {blocks:,} sign blocks' if blocks else 'Every sign block') + ' in one drawing, laid out by sign type'
        rows.append((f'{BASE}/downloads/sign-blocks/{data["master"]}', 'SOCAL-SIGN-CATALOG.dwg', 'Sign master', holds,
                     data.get('masterBytes'), f'{BASE}/signs/cad/'))
        for spec in (('MUTCD-SIGN-CATALOG.dwg', 'catalog-mutcd.json', 'Federal MUTCD sign master', 'federal MUTCD'),
                     ('CA-MUTCD-SIGN-CATALOG.dwg', 'catalog-ca-mutcd.json', 'California MUTCD sign master', 'California MUTCD')):
            file, step = public / 'downloads' / 'sign-blocks' / spec[0], reference / 'cad-block-downloads' / spec[1]
            if file.is_file() and step.is_file():
                count = json.loads(step.read_text())['blocks']
                rows.append((f'{BASE}/downloads/sign-blocks/{spec[0]}', spec[0], spec[2],
                             f'The {count:,} sign blocks with a {spec[3]} size table row, laid out by sign type',
                             file.stat().st_size, f'{BASE}/signs/cad/'))
        rows.append((f'{BASE}/downloads/sign-blocks/{data["bundle"]}', 'SOCAL-SIGN-BLOCKS.zip', 'Sign drawings',
                     'One drawing per sign, sized to the plan sign legend cell', data.get('bundleBytes'), f'{BASE}/signs/cad/'))
    for route, name, holds in CAD_LIBRARY_FILES:
        file = public / 'downloads' / route / name
        if file.is_file():
            rows.append((f'{BASE}/downloads/{route}/{name}', name, name, holds, file.stat().st_size, f'{BASE}/{route}/'))
    if not rows:
        return
    body = ['| Library | Holds | Size | Pick single blocks |', '|---|---|---|---|']
    for url, save_as, label, holds, size, browse in rows:
        body.append(f'| <a download="{escape(save_as)}" href="{escape(url)}">{escape(label)}</a> | {escape(holds)} | '
                    f'{_mb(size) if size else ""} | [Browse]({browse}) |')
    a, b = text.index(start) + len(start), text.index(end)
    new = text[:a] + '\n\n' + '\n'.join(body) + '\n\n' + text[b:]
    if new != text:
        page.write_text(new)


CATEGORY_LABELS = {
    'cat-lines': 'Longitudinal lines and striping', 'cat-arrows': 'Arrows', 'cat-words': 'Words and symbols',
    'cat-crosswalks': 'Crosswalks', 'cat-applications': 'Lane-use examples', 'cat-bike': 'Bicycle markings',
    'cat-color': 'Colored pavement', 'cat-curb': 'Curb paint', 'cat-parking': 'Parking stalls',
    'cat-calming': 'Raised crossings and calming',
}


def markings_landing(root):
    """Lead with search and a picture for every category; cards carry only their own facts."""
    page = root / 'markings/index.md'
    text = page.read_text()
    head, sep, body = text.partition('\n---\n')
    first = body.find('<section class="mcat-sec">')
    if first < 0 or 'class="mtiles"' in body:
        return
    sections = body[first:]
    # reading notes written for single detail pages repeat on every card here; the card keeps its own lines
    sections = re.sub(r'<p class="detail-description">.*?</p>', '', sections, flags=re.S)
    tiles, total = [], 0
    for m in re.finditer(r'<section class="mcat-sec"><h2 id="([^"]+)">(.*?)</h2>(.*?)</section>', sections, re.S):
        cid, inner = m[1], m[3]
        count = inner.count('class="mcard')
        if not count:
            continue
        total += count
        img = re.search(r'<img[^>]+src="([^"]+)"', inner)
        label = CATEGORY_LABELS.get(cid, re.sub(r'<[^>]+>', '', m[2]))
        pic = (f'<img src="{img[1]}" alt="" loading="lazy">' if img else
               '<i class="mtile-curb" aria-hidden="true"></i>' if cid == 'cat-curb' else '')
        tiles.append(f'<a class="mtile" href="#{cid}">{pic}<strong>{escape(label)}</strong><span>{count}</span></a>')
    top = f"""
<div class="sfilter mfilter"><input id="mq" type="search" placeholder="Filter: Detail 22, Type IV arrow, two-way left-turn, bike lane line, red curb" aria-label="Filter markings"><span id="mcount" class="scount">{total} markings</span><details class="mview"><summary>View</summary></details></div>

<nav class="mtiles" aria-label="Marking categories">{''.join(tiles)}</nav>

<nav class="landing-actions" aria-label="Related tools"><a href="{BASE}/markings/cad/">DWG blocks</a><a href="{BASE}/markings/cad/?edit=pavetext">Pavement text block</a><a href="{BASE}/markings/line-types/">Line type database</a><a href="{BASE}/ladot/curb-paint/">LADOT curb paint</a></nav>

"""
    # figure links that only reach the chapter go to the figure itself (check_links.py proves the anchor)
    sections = re.sub(r'href="(' + BASE + r'/ca-mutcd/\w+/)">((?:CA MUTCD )?Figure (\d[A-Z]-\d+)(\(CA\))?)</a>',
                      lambda m: f'href="{m[1]}#fig-{m[3].lower()}{"ca" if m[4] else ""}">{m[2]}</a>', sections)
    # section headings carry the same short names as the tiles
    sections = re.sub(r'(<section class="mcat-sec"><h2 id="([^"]+)">)(.*?)(</h2>)',
                      lambda m: m[1] + escape(CATEGORY_LABELS.get(m[2], m[3])) + m[4] if m[2] in CATEGORY_LABELS else m[0], sections)
    script = body[body.find('<script>', first):] if '<script>' in body[first:] else ''
    if script:
        sections = sections[:sections.find('<script>')]
    page.write_text(head + sep + top + sections.rstrip() + '\n\n' + script)


SIGN_GROUPS = [('regulatory', 'Regulatory'), ('warning', 'Warning'), ('school', 'School'),
               ('ttc', 'Temporary traffic control'), ('guide', 'Guide')]


def signs_landing(root):
    """Jump links to each sign group and the DWG library, under the chart's search."""
    page = root / 'signs/index.md'
    text = page.read_text()
    if 'class="landing-actions sign-jumps"' in text:
        return
    end = text.find('<h2 id="regulatory"')
    if end < 0:
        return
    groups = [(k, n) for k, n in SIGN_GROUPS if f'<h2 id="{k}"' in text]
    nav = ('<nav class="landing-actions sign-jumps" aria-label="Sign groups">'
           + ''.join(f'<a href="#{k}">{escape(n)}</a>' for k, n in groups)
           + f'<a class="to-cad" href="{BASE}/signs/cad/">Sign blocks (DWG)</a></nav>')
    page.write_text(text[:end] + '\n' + nav + '\n' + text[end:])


SECURE = re.compile(r'href="http://((?:mutcd\.fhwa\.dot\.gov|onlinepubs\.trb\.org|www\.metro\.net|www\.arb\.ca\.gov'
                    r'|www\.aqmd\.gov|www\.dot\.ca\.gov|www\.chp\.ca\.gov)[^"]*)"')


MD_SECURE = re.compile(r'\]\(http://(mutcd\.fhwa\.dot\.gov|onlinepubs\.trb\.org|www\.metro\.net|www\.arb\.ca\.gov'
                       r'|www\.aqmd\.gov|www\.dot\.ca\.gov|www\.chp\.ca\.gov)')


def secure_links(root):
    """Hosts that serve HTTPS are linked over HTTPS (the printed address shown on the page is left as printed)."""
    for page in root.rglob('*.md'):
        text = page.read_text()
        if 'http://' in text:
            new = SECURE.sub(r'href="https://\1"', text)
            new = MD_SECURE.sub(r'](https://\1', new)
            if new != text:
                page.write_text(new)



# SDS task-first second-level landing headers. Added after source generators have run.
HUBS = {
    'cad': ('CAD / PRODUCTION', 'CAD blocks, linetypes & drawing workspace',
      'Find a block by code or picture, download a whole library as one drawing, or draft in the CAD Workspace.',
      [('Find a sign block','/signs/cad/'), ('Whole libraries','/cad/#whole'),
       ('Open BlockLab','/blocklab/'), ('Open CAD Workspace', '/blocklab/#workspace')]),
    'tools': ('TOOLS / ENGINEERING CHECKS', 'Calculators, plot styles & drafting utilities',
      'Direct access to engineering checks, linetype and CTB editors, sign legend exports, and street data.',
      [('CAD Workspace','/blocklab/#workspace'), ('Engineering calculators','/tools/#calculators'),
       ('PDF → sign legend DWG','/signs/?import=1'), ('Street Map','/map/')]),
    'guides': ('STANDARDS / GOVERNING EDITIONS', 'Design standards & comparison tables',
      'Check applicability by jurisdiction, compare design criteria, and open the governing provision or sheet.',
      [('Which standard governs?','/bulletins/standards-status/'), ('Compare lane widths','/bulletins/lane-widths/'),
       ('California MUTCD','/ca-mutcd/'), ('Washington MUTCD','/wa-mutcd/'), ('Oregon MUTCD','/or-mutcd/'),
       ('Standard drawings','/details/')]),
    'regions': ('JURISDICTIONS / AGENCIES', 'Standards by municipality, county & agency',
      'Select the street-owning jurisdiction to locate local standard plans, supplements, and review criteria.',
      [('Open Street Map','/map/'), ('All jurisdictions','/regions/'),
       ('California','/states/california/'), ('Washington','/states/washington/'), ('Oregon','/states/oregon/')]),
    'topics': ('REFERENCE / STREET ELEMENTS', 'Standards & details by design treatment',
      'Navigate from street element to governing criteria, agency detail sheets, and matching CAD blocks.',
      [('Crosswalks','/topics/crosswalks/'), ('Bikeways','/topics/bikeways/'),
       ('Signals','/topics/signals/'), ('Pavement markings','/markings/')]),
}

CAD_HUB_ACTION_ICONS = {
    '/cad/#whole': '<path d="M15.5 3H6a2 2 0 0 0-2 2v12m13.5-12H8a2 2 0 0 0-2 2v12m12-12H10a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2Zm-7 5h6m-6 4h4"/>',
    '/blocklab/': '<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Zm-8 4.5 8 4.5 8-4.5M12 12v9m-4-15.75 8 4.5v4.1"/>',
}


def enhance_hub_landings(root):
    for route,(kicker,heading,description,actions) in HUBS.items():
        page = root / route / 'index.md'
        if not page.is_file(): continue
        source = page.read_text()
        if 'sds-hub-intro' in source: continue
        links = []
        for label, url in actions:
            icon = CAD_HUB_ACTION_ICONS.get(url) if route == 'cad' else None
            marker = (f'<svg class="cad-hub-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">{icon}</svg>'
                      if icon else '<span aria-hidden="true">↗</span>')
            links.append(f'<a href="{url}">{escape(label)} {marker}</a>')
        intro = (f'<section class="sds-hub-intro" aria-label="{escape(route)} starting points">'
                 f'<div><span class="sds-index">{escape(kicker)}</span>'
                 f'<h2>{escape(heading)}</h2><p>{escape(description)}</p></div>'
                 '<nav aria-label="Common tasks">' + ''.join(links) + '</nav></section>\n')
        head,sep,body=source.partition('\n---\n')
        if sep: page.write_text(head+sep+'\n'+intro+body)

def build(root):
    root = Path(root)
    secure_links(root)
    from inline_lists import build as inline_lists
    inline_lists(root)
    cad_libraries(root)
    add_cad_tabs(root)
    markings_landing(root)
    signs_landing(root)
    enhance_hub_landings(root)
