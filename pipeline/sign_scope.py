"""Keep documented sign references available independently of CAD readiness.

The historical sign-pages-removed ledger is retained as an audit record. Missing
fabrication dimensions do not justify removing an issued sign from the library.
Publisher withdrawals are handled separately by current_catalog.py.
"""
import json
import re
from pathlib import Path
from html import escape

LIST = Path('data/reference/sign-pages-removed.json')
REDIRECTS = Path('.standards/redirects.json')
BASE = ''


def removed():
    """No documented sign is unpublished merely because a CAD block is unavailable."""
    return {}


def review_notes():
    return json.loads(LIST.read_text()) if LIST.exists() else {}


def apply(root, look=None, public=Path('public')):
    codes = review_notes()
    withdrawn = set(json.loads(Path('data/ca_deleted_signs.json').read_text())['codes'])
    signs = {s['code']: s for s in json.loads(Path('data/signs/signs.json').read_text())}
    index = public / 'data' / 'signs-index.json'
    data = json.loads(index.read_text())
    restored = []
    for code in codes:
        if code in withdrawn or code not in signs:
            continue
        sign = signs[code]
        url = f'{BASE}/signs/{sign["slug"]}/'
        page = root / 'signs' / (sign['slug'] + '.md')
        if not page.is_file():
            raise ValueError('Documented sign page missing: ' + code)
        data.setdefault(code.upper(), dict(code=code, descriptor=sign['descriptor'],
                        url=url, svg=BASE+sign['svg'], ca=sign.get('ca_status','unverified')))
        data[code.upper()]['referenceStatus'] = 'Source illustration; check published dimensions'
        if look is not None:
            hit = [code + ' · ' + sign['descriptor'], url]
            for alias in (code.upper(), sign['name'].upper()):
                if hit not in look.setdefault(alias, []):
                    look[alias].append(hit)
        text = page.read_text()
        note = ('<p class="sign-reference-note">Source illustration. Use the linked publisher '
                'reference to confirm the applicable panel size and fabrication layout.</p>')
        if 'class="sign-reference-note"' not in text:
            text += '\n\n' + note + '\n'
            page.write_text(text)
        restored.append(code)
    index.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')))
    redirects = json.loads(REDIRECTS.read_text())
    for code in restored:
        route = f'/signs/{signs[code]["slug"]}/'
        if redirects.get(route) == '/signs/':
            redirects.pop(route)
    REDIRECTS.write_text(json.dumps(redirects, indent=1))
    return sorted(restored)
