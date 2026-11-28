"""One place for every sheet.

Every page image of a drawing or publication (public/figs/...) has one home:
  1. the drawing page that holds it as a sheet (details/<agency>/<drawing>/#sheet-N), or
  2. the first page of its own collection that prints it, in reading order (figs/ladot/mpp-531/... lives in
     ladot/mpp-531/, figs/ca-mutcd/... in ca-mutcd/).
Everywhere else the sheet appears as a thumbnail that opens its home. A reader page that belongs to a drawing
shows a card to the drawing instead of a second full sheet (a drawing reprinted in another LADOT publication
goes to the drawing page of the same number), and a sheet repeated inside a publication (the same general
notes on every plan) is shown once. Thumbnail grids list each sheet once. check_sheets.py proves the result.

Runs at the end of prepare_reference.py, after every page generator.
"""
import json
import re
from html import escape, unescape
from pathlib import Path

BASE = '/SoCal-Super-Standards'
PUBLIC = Path('public')
# published drawings and manual pages; photographs and maps are pictures, not sheets
SHEET_SOURCES = {'ladot', 'caltrans', 'burbank', 'pasadena', 'culver-city', 'long-beach', 'torrance', 'palmdale', 'gardena',
                 'glendora', 'santa-monica', 'west-hollywood', 'ca-mutcd', 'mutcd'}
B = re.escape(BASE)
IMG = re.compile(r'<img\b[^>]*\bsrc="(' + B + r'/figs/[^"]+)"[^>]*>')
ANCHOR = re.compile(r'id="(p\d+|sheet-\d+)"')
DFIG = re.compile(r'<figure\b[^>]*\bclass="dfig"[^>]*>\s*<a href="[^"]*">\s*<img\b[^>]*\bsrc="(' + B +
                  r'/figs/[^"]+)"[^>]*>\s*</a>\s*<figcaption>.*?</figcaption>\s*</figure>(\s*<details class="ocr">.*?</details>)?', re.S)
RAW = re.compile(r'href="' + B + r'/(?:thumbs/)?(figs/[^"#]+)"')
PMETA = re.compile(r'<div class="pmeta">Drawings: <strong>(S-[\d.]+[A-Z]?)</strong>')


def route(root, path):
    parts = list(path.relative_to(root).with_suffix('').parts)
    if parts[-1] == 'index':
        parts = parts[:-1]
    return BASE + '/' + '/'.join(parts) + ('/' if parts else '')


def thumb(image):
    """The 360 px preview of a page image, made from the image when the build has none yet."""
    small = image.replace('/figs/', '/thumbs/figs/', 1)
    target = PUBLIC / small.removeprefix(BASE + '/')
    source = PUBLIC / image.removeprefix(BASE + '/')
    if not target.exists() and source.exists():
        from PIL import Image
        target.parent.mkdir(parents=True, exist_ok=True)
        with Image.open(source) as full:
            full.thumbnail((360, 360), Image.Resampling.LANCZOS)
            full.save(target, format='WebP', quality=78)
    return small if target.exists() else image


def anchor_before(text, pos):
    last = None
    for m in ANCHOR.finditer(text, 0, pos):
        last = m[1]
    return last


def title_of(text, fallback):
    m = re.search(r'^title:\s*(.*?)\s*$', text, re.M)
    if not m:
        return fallback
    value = m[1]
    try:
        return json.loads(value) if value.startswith('"') else value
    except ValueError:
        return value.strip('"')


def homes(root, files):
    """image -> (url#fragment, label, kind)"""
    home, drawings = {}, {}
    for path in sorted((root / 'details').rglob('*.md')):
        text = files[path]
        url = route(root, path)
        code = title_of(text, path.stem).split(' ', 1)[0]
        if path.parent.name == 'ladot' and code.startswith('S-'):
            # MPP 531 first: the issued manual holds the current edition of a reprinted drawing
            drawings.setdefault(code, url) if not path.stem.startswith('mpp-531-') else drawings.__setitem__(code, url)
        for n, m in enumerate(DFIG.finditer(text), 1):
            home.setdefault(m[1], (url + f'#sheet-{n}', f'{code}, sheet {n}', 'drawing'))
    # the page of the image's own collection: same path, then same agency, then a page named for it,
    # then the first page that prints it
    seen = {}
    for path, text in files.items():
        url = route(root, path).removeprefix(BASE + '/')
        for m in IMG.finditer(text):
            if m[1] not in home and m[1].removeprefix(BASE + '/figs/').split('/')[0] in SHEET_SOURCES:
                seen.setdefault(m[1], []).append((url, anchor_before(text, m.start())))
    def rank(image, url):
        collection = image.removeprefix(BASE + '/figs/').rsplit('/', 1)[0]
        parts = collection.split('/')
        if (url + '/').startswith(collection + '/'):
            return 0
        if url.split('/')[0] == parts[0]:
            return 1
        if parts[-1] in url:
            return 2
        return 3
    for image, places in seen.items():
        url, frag = min(places, key=lambda p: rank(image, p[0]))
        home[image] = (BASE + '/' + url + (f'#{frag}' if frag else ''), '', 'page')
    return home, drawings


def card(image, target, label, action):
    return (f'<a class="sheet-card" href="{target}"><img loading="lazy" src="{thumb(image)}" alt="">'
            f'<span><b>{escape(label)}</b>{escape(action)}</span></a>')


def drop_self_chips(url, text):
    """A cross-reference chip to the page it sits on (left by a merged reprint) goes, with its empty row."""
    text = re.sub(r'<a class="xchip" href="' + re.escape(url) + r'/?(?:#[^"]*)?".*?</a>', '', text, flags=re.S)
    return re.sub(r'<div><dt>[^<]*</dt><dd>\s*</dd></div>', '', text)


def rewrite(root, path, text, home, drawings):
    url = route(root, path)
    text = drop_self_chips(url, text)
    on_drawing_page = url.startswith(BASE + '/details/')

    def here(target, pos):
        page, _, frag = target.partition('#')
        if page != url:
            return False
        return not frag or frag.startswith('sheet-') or anchor_before(text, pos) == frag

    def figure(m):
        h = home.get(m[1])
        if on_drawing_page or not h:
            return m[0]
        if not here(h[0], m.start()):
            if h[2] == 'drawing':
                return card(m[1], h[0], h[1], 'Open the drawing')
            return card(m[1], h[0], 'Same sheet as page ' + h[0].rsplit('#p', 1)[-1], 'Open it there')
        # a reader page that reprints a drawing issued elsewhere goes to that drawing
        block = text[text.rfind('class="anchor"', 0, m.start()):m.start()]
        owner = PMETA.search(block)
        if owner and owner[1] in drawings and url.startswith(BASE + '/ladot/'):
            return card(m[1], drawings[owner[1]] + '#sheet-1', owner[1], 'Open the drawing')
        return m[0]
    text = DFIG.sub(figure, text)

    def image(m):
        h = home.get(m[1])
        if not h or here(h[0], m.start()):
            return m[0]
        return m[0].replace(m[1], thumb(m[1]), 1)
    text = IMG.sub(image, text)

    def link(m):
        h = home.get(BASE + '/' + m[1])
        if not h or here(h[0], m.start()):
            return m[0]
        return f'href="{h[0]}"'
    text = RAW.sub(link, text)

    def grid(m):
        seen = set()
        def item(a):
            src = re.search(r'src="([^"]+)"', a[0])
            if src and src[1] in seen:
                return ''
            if src:
                seen.add(src[1])
            return a[0]
        return re.sub(r'<a [^>]*>\s*<img[^>]*>.*?</a>', item, m[0], flags=re.S)
    return re.sub(r'<div class="thumbgrid">.*?</div>(?=\n|$)', grid, text, flags=re.S)


def build(root):
    root = Path(root)
    files = {p: p.read_text() for p in sorted(root.rglob('*.md')) + sorted(root.rglob('*.mdx'))}
    home, drawings = homes(root, files)
    changed = 0
    for path, text in files.items():
        new = rewrite(root, path, text, home, drawings)
        if new != text:
            path.write_text(new)
            changed += 1
    Path('public/data/sheet-homes.json').write_text(json.dumps({k: v[0] for k, v in sorted(home.items())}, separators=(',', ':')))
    print(f'canonical sheets: {len(home)} page images with one home, {changed} pages rewritten')
