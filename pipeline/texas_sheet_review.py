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
    continued = {target: source for source, target in tx['continuations'].items()}
    guides = {sheet for sheet, _ in tx['guideNotes']}
    assert len(continued) == 8 and len(guides) == 4
    conflicts = []
    assert len(tx['markings']) == 56 and len(tx['appendix']) == 21
    assert set(k for k, _ in tx['symbols']) == {k for k in tx['pageBySheet'] if k.startswith('11-')}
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
            raise
        with doc:
            print('TX_SHSD_SOURCE', n, len(doc), hashlib.sha256(raw).hexdigest())
            assert hashlib.sha256(raw).hexdigest() == tx['bookHashes'][str(n)], (n, 'changed edition')
            prefix = 'A' if n == 13 else str(n)
            pages = {}
            for i, page in enumerate(doc, 1):
                text = ' '.join(page.get_text().split())
                if i == 1:
                    assert 'September 2026' in text, (n, text[:150])
                match = re.match(rf'{prefix}-\d+(?![\d-])', text)
                if n == 11 and i == 110:
                    assert 'D9-11b Electric Vehicle Charging Symbol' in text
                if not match:
                    if i > 2:
                        print('TX_NO_LABEL', n, i, text[:85])
                    continue
                sheet = match[0]
                codes = expected.get(sheet, [])
                absent = [c for c in codes if not re.search(
                    r'(?<![A-Z0-9])' + re.escape(c.upper()) + r'(?![A-Z0-9])', text.upper())]
                if sheet in continued:
                    parent = expected[continued[sheet]]
                    assert len(parent) == 1 and parent[0].endswith('R')
                    assert parent[0][:-1]+' | Sheet 2 of 2' in text
                elif n <= 9 and not codes and sheet not in guides:
                    assert sheet == '4-94' and 'left intentionally blank' in text
                if sheet == '1-290':
                    assert 'R10-20bPT[ A] TIMES (and MON-FRI) (2 Lines)' in text
                    absent.remove('R10-20bPT [A]')
                if sheet in ('3-67', '3-68'):
                    assert 'D3-1G' in text
                if n <= 9:
                    exceptions = {'3-67': ['D3-1'], '3-68': ['D3-1']}
                    if absent != exceptions.get(sheet, []):
                        print('TX_CONFLICT', sheet, absent)
                        conflicts.append(sheet)
                pages.setdefault(sheet, []).append(i)
                print('TX_PAGE_MAP', json.dumps([sheet, i, absent,
                      text[66:166] if not codes or absent else '']))
            if n in (12, 13):
                count = 56 if n == 12 else 21
                assert len(doc) == count + 2
                assert pages == {f'{prefix}-{k}': [k+2] for k in range(1, count+1)}, (n, pages)
            assert pages == {k: [p] for k, p in tx['pageBySheet'].items() if k.startswith(prefix+'-')}, n
            missing = sorted(k for k in expected if k.startswith(prefix+'-') and len(pages.get(k, [])) != 1)
            print('TX_LABEL_TOTAL', n, len(pages), 'unresolved', len(missing), missing[:10])
            assert not missing, missing
    assert not conflicts, conflicts
