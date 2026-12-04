"""One thing, one record: catches the same sign, page or drawing published twice under different spellings.

  - no two sign pages for one uncoded sign (EXCEPT BUSES (CUSTOM) / UNNUMBERED EXCEPT BUSES), and no page
    for a posted speed apart from R2-1
  - no figure-page title repeated within a publication, and none taken from a file name
  - no two rows of the drawing index for one address
  - no marking row numbered as its parent figure
  - one landing per agency: its profile, with no second landing at the top of its own folder
  - one card per arrow: a mirrored arrow is offered on the card of the figure it mirrors
  - no plain R2-1 block beside the posted values
(Sign blocks: check_sign_names.py. Drawing pages and sheets: check_sheets.py.)
"""
import json
import re
import sys
from collections import Counter
from pathlib import Path

fails = []
rows = json.loads(Path('public/data/plan-signs.json').read_text())
pages = [r for r in rows if '/signs/plan-' in r['url'] and '#' not in r['url']]
same = Counter(' '.join(w for w in re.findall(r'[A-Z]+', r['key']) if w not in ('UNNUMBERED', 'CUSTOM', 'SIGN'))
               for r in pages if not re.search(r'\d', r['key']))
fails += [f'{n} sign pages for the uncoded sign {name}' for name, n in same.items() if n > 1]
shown = Counter(r['code'] for r in rows if '#' not in r['url'])
fails += [f'{n} sign records named {code}' for code, n in shown.items() if n > 1]
fails += [f'posted speed {r["code"]} has its own sign page' for r in pages if re.fullmatch(r'R2-1[1-9][05]', r['key'])]
details = json.loads(Path('dist/data/details.json').read_text())
figure_pages = [r for r in details if r.get('type') == 'Figure page']
fails += [f'{src}: {n} figure pages titled {title!r}' for (src, title), n in Counter((r['src'], r['title']) for r in figure_pages).items() if n > 1]
fails += [f'{r["src"]} {r["num"]}: title from a file name: {r["title"]!r}' for r in figure_pages
          if re.search(r'^Copy of |_Print \(final\)|^[\w.-]+ \(\d+\):', r['title'])]
fails += [f'{n} index rows for {url}' for url, n in Counter(r['url'] for r in details).items() if n > 1]
figures = {(r['src'], r['num']) for r in details if r.get('type') == 'Figure'}
fails += [f'marking {r["title"]!r} is numbered as its figure {r["num"]}' for r in details
          if r.get('type') == 'Marking' and (r['src'], r['num']) in figures]
modes = json.loads(Path('dist/data/agency-modes.json').read_text())
for key, mode in modes.items():
    folder = mode['roots'][0].strip('/')
    landing = Path('dist') / folder / 'index.html'
    if '/' not in folder and landing.is_file() and 'http-equiv="refresh"' not in landing.read_text()[:2000]:
        fails.append(f'{key} has a second landing at /{folder}/')
cards = re.findall(r'<figure class="block-card" id="([^"]+)"', Path('dist/markings/cad/index.html').read_text())
fails += [f'mirrored arrow {c} has its own card' for c in cards if re.search(r'^ct-a24.*(-r|-mirror)$', c)]
fails += [f'{n} cards for the block {c}' for c, n in Counter(cards).items() if n > 1]
signs = json.loads(Path('dist/downloads/sign-blocks/manifest.json').read_text())['records']
fails += ['a plain R2-1 block is published beside the posted values' for r in signs if r['blockName'] == 'R2-1']
for line in fails[:30]:
    print('FAIL', line)
if fails:
    sys.exit(1)
print(f'{len(pages)} plan sign pages, {len(figure_pages)} figure pages and {len(details)} index rows: no duplicates.')
