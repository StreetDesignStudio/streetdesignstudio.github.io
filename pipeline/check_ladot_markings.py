"""Every LADOT marking drawing is on the Pavement Marking Library, in its category (ladot_markings.py)."""
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from ladot_markings import category

dist = Path('dist')
page = (dist / 'markings/index.html').read_text()
det = json.loads((dist / 'data/details.json').read_text())
sections = {m[1]: m[2] for m in re.finditer(r'<h3 id="ladot-([a-z]+)"[^>]*>(.*?)(?=<h3 id="ladot-|</section>)', page, re.S)}
missing, wrong, count = [], [], 0
for d in det:
    cat = category(d)
    if not cat:
        continue
    count += 1
    if f'href="{d["url"]}"' not in page and not (d['num'].startswith('S-') and re.search(r'<b>(?:<a[^>]*>)?' + re.escape(d['num']) + r'(?:</a>)?</b>', page)):
        missing.append(f'{d["src"]} {d["num"]} {d["title"]}')
    elif not (f'href="{d["url"]}"' in sections.get(cat, '') or (d['num'].startswith('S-') and re.search(r'>' + re.escape(d['num']) + r'<', sections.get(cat, '')))):
        wrong.append(f'{d["src"]} {d["num"]} not under {cat}')
REQUIRED = ['S-481.0', 'S-481.1', 'S-483.1', 'S-490.0', 'S-493.0', 'S-494.0', 'S-494.1', 'S-525.0', 'S-527.0',
            'S-498.0', 'S-500.0', 'S-507.0', 'S-456.0', 'S-517.0', 'S-405.0']
absent = [n for n in REQUIRED if not re.search(r'<b>(?:<a[^>]*>)?' + re.escape(n) + r'(?:</a>)?</b>', page)]
for line in missing + wrong + [f'required {n} absent' for n in absent]:
    print('FAIL', line)
if missing or wrong or absent:
    sys.exit(1)
print(f'{count} LADOT marking drawings on the Pavement Marking Library, each in its category')
