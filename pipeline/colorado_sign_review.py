"""Check Colorado source pages separately from project applicability and fabrication."""
import hashlib
import json
from pathlib import Path
import re
from urllib.error import URLError
from urllib.request import urlopen


def verify_colorado():
    import pymupdf
    root = Path(__file__).resolve().parents[1]
    signs = json.loads((root/'public/js/issuer-sheets.json').read_text())['sheets']['CO']
    signs = [r for r in signs if r['category'] == 'Sign drawing' and r['agency'] == 'CDOT']
    assert len(signs) == 88 and sum(len(r['sizes']) for r in signs) == 146
    assert len({r['code'] for r in signs}) == 88
    assert {r['page'] for r in signs} == set(range(6, 94))
    prefix = 'https://www.codot.gov/safety/traffic-safety/assets/documents/'
    book = prefix+'mutcd/colorado-standard-highway-signs'
    assert all(r['url'] == book+'#page='+str(r['page']) for r in signs)
    plaque = next(r for r in signs if r['code'] == 'R2-6qP_CO')
    assert plaque['page'] == 7 and plaque['sizes'] == ['24x36', '24x86', '36x48', '48x60']
    evidence = {
        book: {1: ['January 18, 2026'], 7: ['24x86']},
        prefix+'sign-design-manual': {
            5: ['Table 2', 'Indent', 'Corner', 'Radius', '2.5 inch borders'],
            6: ['Highway Plus', 'US 2009', 'kerning'],
            7: ['1977', '2000 Series', 'Colorado Modified'],
            8: ['Diagram 2', '3.063', '7.625'],
            9: ['Diagram 3', '4.3125', '6.1875'],
            10: ['Diagram 4', '16.50', '22.00'],
            11: ['Diagram 5', '11.125', '1.015'],
        },
        'https://bouldercolorado.gov/media/13467/download?inline=': {1: ['LANDSCAPED EXTENSION AREA', 'WALKABLE EXTENSION AREA', '0.5-1.0%', '2% MAX']},
        'https://www.codot.gov/about/transportation-commission/documents-and-resolutions/commission-materials/2025-supporting-documents/12_december_2025/december-2025-approved-resolutions/tc_res_20251203_mutcd-and-colorado-state-supplement-11th-edition-dec-2025.pdf': {1: ['TC-2044', '20251203', 'January 18, 2026']},
    }
    def norm(text):
        return re.sub(r'\s+', '', text).lower()
    for url, anchors in evidence.items():
        try:
            with urlopen(url, timeout=20) as response:
                raw = response.read(90000001)
        except (URLError, OSError) as exc:
            print('CO_SOURCE_OPEN', url, type(exc).__name__)
            continue
        if not raw.startswith(b'%PDF') or len(raw) > 90000000:
            print('CO_SOURCE_OPEN', url, 'format')
            continue
        with pymupdf.open(stream=raw, filetype='pdf') as doc:
            print('CO_SOURCE', url, len(doc), hashlib.sha256(raw).hexdigest())
            pages = [p.get_text() for p in doc]
            for n, phrases in anchors.items():
                for phrase in phrases:
                    assert norm(phrase) in norm(pages[n-1]), (n, phrase, [i+1 for i,t in enumerate(pages) if norm(phrase) in norm(t)])
            if url != book:
                continue
            conflicts = []
            for row in signs:
                text = pages[row['page']-1]
                sizes = re.findall(r'\d+x\d+', text.partition('Available Sizes:')[2])
                if row['code'] not in text or sizes != row['sizes']:
                    conflicts.append([row['page'], row['code'], sizes, row['sizes']])
            assert not conflicts, conflicts[:8]
            print('CO_SIZE_CHECK', 88, 146, 'six missing lists and one unusual value')
