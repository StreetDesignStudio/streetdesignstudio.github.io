"""One home per sheet (canonical_sheets.py), checked on the built site.

  - every drawing page is listed in the drawing index (details.json): no orphaned sheets
  - no drawing number has two drawing pages in one agency
  - a page image is shown full size on one page only, its home; everywhere else it is a thumbnail or a card
  - every home in sheet-homes.json exists, and a drawing page shows its own sheets full size
"""
import json
import re
import sys
from collections import defaultdict
from pathlib import Path

BASE = '/SoCal-Super-Standards'
dist = Path('dist')
fails = []
details = json.loads((dist / 'data/details.json').read_text())
listed = {d['url'] for d in details}
pages = {}
for f in dist.rglob('index.html'):
    text = f.read_text(errors='ignore')
    if 'http-equiv="refresh"' in text:
        continue                                   # a moved drawing: a redirect, not a page
    pages[BASE + '/' + str(f.parent.relative_to(dist)).replace('\\', '/').strip('.') + '/'] = text
for url in pages:
    if url.startswith(BASE + '/details/') and url.count('/') >= 5 and url not in listed:
        fails.append(f'orphaned drawing page {url}')
numbers = defaultdict(list)
for d in details:
    if d['type'] == 'Standard drawing' and d['url'].startswith(BASE + '/details/'):
        numbers[(d['url'].split('/')[3], d['num'])].append(d['url'])
for key, urls in numbers.items():
    if len(set(urls)) > 1:
        fails.append(f'{key[1]} has {len(set(urls))} drawing pages: {sorted(set(urls))}')
full = defaultdict(set)
SHEET = re.compile(r'<img\b[^>]*\bsrc="(' + re.escape(BASE) + r'/figs/(?:ladot|caltrans|burbank|pasadena|culver-city|long-beach|torrance|palmdale|gardena|glendora|santa-monica|west-hollywood|ca-mutcd|mutcd)/[^"]+)"')
for url, text in pages.items():
    main = text.split('<main', 1)[-1]
    for m in SHEET.finditer(main):
        full[m[1]].add(url)
for image, where in sorted(full.items()):
    if len(where) > 1:
        fails.append(f'{image} full size on {len(where)} pages: {sorted(where)[:3]}')
homes = json.loads((dist / 'data/sheet-homes.json').read_text())
for image, home in homes.items():
    if home.split('#')[0] not in pages:
        fails.append(f'home of {image} missing: {home}')
for url, text in pages.items():
    if url.startswith(BASE + '/details/'):
        for m in re.finditer(r'<figure id="sheet-\d+"[^>]*>\s*<a [^>]*>\s*<img\b[^>]*\bsrc="([^"]+)"', text):
            if '/thumbs/' in m[1]:
                fails.append(f'{url} shows its own sheet as a thumbnail: {m[1]}')
for line in fails[:40]:
    print('FAIL', line)
if fails:
    print(len(fails), 'problems')
    sys.exit(1)
print(f'{len(homes)} page images, each shown full size in one place; {len(listed)} indexed drawings, none orphaned')
