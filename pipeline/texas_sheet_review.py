"""Compare physical PDF pages to printed TxDOT sheet labels, without copying artwork."""
import hashlib
import json
from pathlib import Path
import re
from urllib.request import urlopen

import pymupdf


def verify_texas_sheets():
    base = Path(__file__).resolve().parents[1] / 'public/js'
    tx = json.loads((base / 'issuer-sheets.json').read_text())['texas']
    expected = {}
    for code, _, sheet in tx['rows']:
        expected.setdefault(sheet, []).append(code)
    for n in [12, 13, *range(1, 12)]:
        url = tx['sections'][str(n)]
        assert url == f'https://www.txdot.gov/content/dam/docs/division/trf/shsd/section{n}.pdf'
        try:
            with urlopen(url, timeout=45) as resp:
                raw = resp.read(150_000_001)
            assert len(raw) <= 150_000_000 and raw.startswith(b'%PDF')
            doc = pymupdf.open(stream=raw, filetype='pdf')
        except Exception as exc:
            print('TX_UNREADABLE', n, type(exc).__name__)
            if n in (12, 13):
                raise
            continue
        with doc:
            print('TX_SHSD_SOURCE', n, len(doc), hashlib.sha256(raw).hexdigest())
            prefix = 'A' if n == 13 else str(n)
            pages = {}
            for i, page in enumerate(doc, 1):
                text = ' '.join(page.get_text().split())
                if i == 1:
                    assert 'September 2026' in text, (n, text[:150])
                match = re.match(rf'{prefix}-\d+(?![\d-])', text)
                if not match:
                    if i > 2:
                        print('TX_NO_LABEL', n, i, text[:85])
                    continue
                sheet = match[0]
                codes = expected.get(sheet, [])
                absent = [c for c in codes if not re.search(
                    r'(?<![A-Z0-9])' + re.escape(c.upper()) + r'(?![A-Z0-9])', text.upper())]
                pages.setdefault(sheet, []).append(i)
                print('TX_PAGE_MAP', json.dumps([sheet, i, absent,
                      text[66:166] if not codes or absent else '']))
            if n in (12, 13):
                count = 56 if n == 12 else 21
                assert len(doc) == count + 2
                assert pages == {f'{prefix}-{k}': [k+2] for k in range(1, count+1)}, (n, pages)
            missing = sorted(k for k in expected if k.startswith(prefix+'-') and len(pages.get(k, [])) != 1)
            print('TX_LABEL_TOTAL', n, len(pages), 'unresolved', len(missing), missing[:10])
