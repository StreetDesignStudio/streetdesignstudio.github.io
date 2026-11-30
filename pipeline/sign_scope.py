"""Signs the library does not publish: no published size and no drawing details to draw a block from.

data/reference/sign-pages-removed.json lists them with the reason. Their pages are dropped from the built site,
sign chart cards are removed, links to them become plain text, and the old addresses send readers to the chart.
"""
import json
import re
from pathlib import Path

LIST = Path('data/reference/sign-pages-removed.json')
REDIRECTS = Path('.standards/redirects.json')
BASE = '/SoCal-Super-Standards'


def removed():
    return json.loads(LIST.read_text()) if LIST.exists() else {}


def apply(root, look=None, public=Path('public')):
    codes = removed()
    if not codes:
        return []
    signs = {s['code']: s for s in json.loads(Path('data/signs/signs.json').read_text())}
    slugs = {signs[c]['slug'] for c in codes if c in signs and signs[c].get('slug')}
    if not slugs:
        return []
    hrefs = '|'.join(re.escape(s) for s in sorted(slugs, key=len, reverse=True))
    card = re.compile(r'<a class="scard[^"]*"[^>]*href="' + re.escape(BASE) + r'/signs/(?:' + hrefs + r')/"[^>]*>.*?</a>', re.S)
    link = re.compile(r'<a\b[^>]*href="' + re.escape(BASE) + r'/signs/(?:' + hrefs + r')/(?:#[^"]*)?"[^>]*>(.*?)</a>', re.S)
    md = re.compile(r'\[([^\]]+)\]\(' + re.escape(BASE) + r'/signs/(?:' + hrefs + r')/(?:#[^)]*)?\)')
    for path in root.rglob('*.md'):
        text = path.read_text()
        if '/signs/' not in text:
            continue
        new = card.sub('', text) if path == root / 'signs' / 'index.md' else text
        new = md.sub(r'\1', link.sub(r'\1', new))
        if new != text:
            path.write_text(new)
    for slug in slugs:
        (root / 'signs' / (slug + '.md')).unlink(missing_ok=True)
    moved = {f'/signs/{slug}/': '/signs/' for slug in slugs}
    REDIRECTS.write_text(json.dumps({**json.loads(REDIRECTS.read_text()), **moved}, indent=1))
    index = public / 'data' / 'signs-index.json'
    if index.exists():
        data = json.loads(index.read_text())
        index.write_text(json.dumps({k: v for k, v in data.items() if k not in codes}, separators=(',', ':')))
    if look is not None:
        gone = tuple(f'{BASE}/signs/{slug}/' for slug in slugs)
        for key in list(look):
            look[key] = [hit for hit in look[key] if not str(hit[1]).startswith(gone)]
            if not look[key]:
                del look[key]
    return sorted(slugs)
