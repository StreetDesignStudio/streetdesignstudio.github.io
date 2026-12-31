"""Check physical TxDOT PDF pages against printed labels. Do not redistribute the PDFs."""
import hashlib
import json
from pathlib import Path
import re
from urllib.error import HTTPError
from urllib.request import urlopen



ROOT = Path(__file__).resolve().parents[1]
REVIEW = ROOT / 'data/phase123/tx-page-observations.json'
REVIEW_HASH = 'ed72248599c74bb21fa112981c8d9f2e06feefb3a0689790f83a38ab8cb952fd'


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def catalog():
    return json.loads((ROOT / 'public/js/issuer-sheets.json').read_text())['texas']


def catalog_hash(tx):
    return digest(json.dumps(tx, sort_keys=True, separators=(',', ':')).encode())


def sheet_codes(tx):
    expected = {}
    for code, _, sheet in tx['rows']:
        expected.setdefault(sheet, []).append(code)
    return expected


def observe(tx, n, raw):
    """Record just the label, matching codes and required literal witnesses per page."""
    assert len(raw) <= 150_000_000 and raw.startswith(b'%PDF')
    assert digest(raw) == tx['bookHashes'][str(n)], (n, 'changed edition')
    expected = sheet_codes(tx)
    prefix = 'A' if n == 13 else str(n)
    notes = ['September 2026', 'D9-11b Electric Vehicle Charging Symbol',
             'left intentionally blank', 'R10-20bPT[ A] TIMES (and MON-FRI) (2 Lines)', 'D3-1G']
    for parent in tx['continuations']:
        notes.append(expected[parent][0][:-1] + ' | Sheet 2 of 2')
    rows = []
    import pymupdf
    with pymupdf.open(stream=raw, filetype='pdf') as doc:
        for i, page in enumerate(doc, 1):
            text = ' '.join(page.get_text().split())
            match = re.match(rf'{prefix}-\d+(?![\d-])', text)
            sheet = match[0] if match else None
            seen = [code for code in expected.get(sheet, []) if re.search(
                r'(?<![A-Z0-9])' + re.escape(code.upper()) + r'(?![A-Z0-9])', text.upper())]
            rows.append([i, sheet, seen, [note for note in notes if note in text]])
    return dict(pdfSHA256=digest(raw), url=tx['sections'][str(n)], pages=rows)


def capture(folder):
    """Reproduce the receipt from all 13 independently obtained, hash-checked PDFs."""
    tx = catalog()
    sections = {str(n): observe(tx, n, (folder / f'section{n}.pdf').read_bytes())
                for n in range(1, 14)}
    return (json.dumps(dict(catalogSHA256=catalog_hash(tx), sections=sections),
                       ensure_ascii=False, sort_keys=True, separators=(',', ':')) + '\n').encode()


def checked_review(tx):
    data = REVIEW.read_bytes()
    assert digest(data) == REVIEW_HASH, 'TxDOT evidence changed'
    review = json.loads(data)
    assert review['catalogSHA256'] == catalog_hash(tx), 'Review must be renewed for changed TX data'
    assert set(review['sections']) == set(tx['bookHashes']) == {str(n) for n in range(1, 14)}
    return review['sections']


def read_section(tx, n, review):
    url = tx['sections'][str(n)]
    assert url == f'https://www.txdot.gov/content/dam/docs/division/trf/shsd/section{n}.pdf'
    record = review[str(n)]
    assert record['url'] == url and record['pdfSHA256'] == tx['bookHashes'][str(n)]
    try:
        with urlopen(url, timeout=45) as resp:
            raw = resp.read(150_000_001)
    except HTTPError as exc:
        if exc.code != 403:
            raise
        print(f'::warning::TxDOT section {n} live access BLOCKED (403). '
              f'Checking recorded page observations for {record["pdfSHA256"]}.')
        return record['pages'], False
    live = observe(tx, n, raw)
    assert live == record, (n, 'live sheet observations differ from the reviewed edition')
    print('TX_SHSD_SOURCE', n, len(live['pages']), live['pdfSHA256'])
    return live['pages'], True


def verify_texas_sheets():
    tx = catalog()
    review = checked_review(tx)
    expected = sheet_codes(tx)
    continued = {target: source for source, target in tx['continuations'].items()}
    guides = {sheet for sheet, _ in tx['guideNotes']}
    assert len(continued) == 8 and len(guides) == 4
    conflicts, blocked = [], []
    assert len(tx['markings']) == 56 and len(tx['appendix']) == 21
    assert set(k for k, _ in tx['symbols']) == {k for k in tx['pageBySheet'] if k.startswith('11-')}
    for n in [12, 13, *range(1, 12)]:
        rows, live = read_section(tx, n, review)
        if not live:
            blocked.append(n)
        prefix = 'A' if n == 13 else str(n)
        pages = {}
        for i, (physical, sheet, seen, notes) in enumerate(rows, 1):
            assert physical == i, (n, i, physical)
            if i == 1:
                assert 'September 2026' in notes, n
            if n == 11 and i == 110:
                assert 'D9-11b Electric Vehicle Charging Symbol' in notes
            if not sheet:
                if i > 2:
                    print('TX_NO_LABEL', n, i)
                continue
            codes = expected.get(sheet, [])
            absent = [c for c in codes if c not in seen]
            if sheet in continued:
                parent = expected[continued[sheet]]
                assert len(parent) == 1 and parent[0].endswith('R')
                assert parent[0][:-1] + ' | Sheet 2 of 2' in notes
            elif n <= 9 and not codes and sheet not in guides:
                assert sheet == '4-94' and 'left intentionally blank' in notes
            if sheet == '1-290':
                assert 'R10-20bPT[ A] TIMES (and MON-FRI) (2 Lines)' in notes
                absent.remove('R10-20bPT [A]')
            if sheet in ('3-67', '3-68'):
                assert 'D3-1G' in notes
            if n <= 9:
                exceptions = {'3-67': ['D3-1'], '3-68': ['D3-1']}
                if absent != exceptions.get(sheet, []):
                    print('TX_CONFLICT', sheet, absent)
                    conflicts.append(sheet)
            pages.setdefault(sheet, []).append(i)
            print('TX_PAGE_MAP', json.dumps([sheet, i, absent, notes]))
        if n in (12, 13):
            count = 56 if n == 12 else 21
            assert len(rows) == count + 2
            assert pages == {f'{prefix}-{k}': [k+2] for k in range(1, count+1)}, (n, pages)
        assert pages == {k: [p] for k, p in tx['pageBySheet'].items() if k.startswith(prefix+'-')}, n
        missing = sorted(k for k in expected if k.startswith(prefix+'-') and len(pages.get(k, [])) != 1)
        print('TX_LABEL_TOTAL', n, len(pages), 'unresolved', len(missing), missing[:10])
        assert not missing, missing
    assert not conflicts, conflicts
    print('TX_SOURCE_ACCESS', 13-len(blocked), 'live, blocked sections', blocked)
