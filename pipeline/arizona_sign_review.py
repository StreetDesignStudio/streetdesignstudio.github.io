"""Compare ADOT sign links to the published row rather than deriving a filename."""
from html.parser import HTMLParser
from pathlib import Path
from urllib.error import URLError
from urllib.parse import urljoin
from urllib.request import urlopen
import json
import re


class Rows(HTMLParser):
    def __init__(self):
        super().__init__()
        self.rows = []
        self.row = self.cell = None

    def handle_starttag(self, tag, attrs):
        if tag == 'tr':
            self.row, self.files = [], []
        if self.row is not None:
            if tag == 'td':
                self.cell = []
            if tag == 'a':
                href = dict(attrs).get('href') or ''
                url = urljoin('https://azdot.gov/', href)
                if re.fullmatch(r'https://apps\.azdot\.gov/files/traffic/moas/[A-Za-z0-9%_/(). -]+\.(pdf|sgn)', url, re.I):
                    self.files.append(url)

    def handle_data(self, data):
        if self.cell is not None:
            self.cell.append(data)

    def handle_endtag(self, tag):
        if tag == 'td' and self.cell is not None:
            self.row.append(' '.join(''.join(self.cell).split()))
            self.cell = None
        if tag == 'tr' and self.row is not None:
            if self.row and self.row[0] and self.row[0] != 'Sign Code':
                self.rows.append((self.row[0], list(dict.fromkeys(self.files))))
            self.row = self.cell = None


def verify_az():
    root = Path(__file__).resolve().parents[1]
    groups = json.loads((root/'public/js/issuer-sheets.json').read_text())['moas']
    assert len(groups) == 8 and sum(len(g['rows']) for g in groups) == 1199
    for i, group in enumerate(groups):
        url = group['sourceUrl']
        assert url.startswith('https://azdot.gov/business/engineering-and-construction/traffic/manual-approved-signs/')
        try:
            with urlopen(url, timeout=18) as response:
                raw = response.read(5000001)
        except (URLError, OSError) as exc:
            print('AZ_INDEX_OPEN', i, type(exc).__name__)
            continue
        assert len(raw) <= 5000000
        table = Rows()
        table.feed(raw.decode('utf-8'))
        expected = group['rows']
        print('AZ_REGISTER', i, len(table.rows), len(expected))
        if not table.rows:
            print('AZ_INDEX_OPEN', i, 'empty')
            continue
        if len(table.rows) != len(expected):
            print('AZ_REVIEW_COUNT', i, len(table.rows), len(expected))
            continue
        for n, ((name, files), (code, _, _, pdf, _, cad)) in enumerate(zip(table.rows, expected)):
            if name != code:
                print('AZ_REVIEW_CODE', i, n)
                continue
            if set(files) != {f for f in (pdf, cad, group.get('conflicts',{}).get(code)) if f}:
                print('AZ_REVIEW_LINK', i, n, json.dumps(files))

    release = json.loads((root/'data/reference/targeted-release.json').read_text())
    if 'pipeline/arizona_sign_review.py' in release['changes']:
        all_rows = [row for group in groups for row in group['rows']]
        pdfs = [row[3] for row in all_rows if row[3]]
        assert len(pdfs) == 1088 and len(set(pdfs)) == 1078
        assert len(set(row[0] for row in all_rows)) == 1198
        assert [row[3].split('/')[-1] for row in all_rows if row[0]=='M1-4'] == [
            'm01-004_For-Independent-Use.pdf','m01-004_For-Guide-Sign-Use.pdf']
        assert groups[0]['conflicts']['R3-8LRR'].endswith('r03-008lkr.pdf')
        assert next(row[3] for row in all_rows if row[0]=='R3-8LRR').endswith('r03-008lrr.pdf')
        verify_signcad(groups)
    import pymupdf
    for code, _, _, url, _, _ in groups[0]['rows'][:18]:
        assert url.startswith('https://apps.azdot.gov/files/traffic/moas/pdf/r/')
        try:
            with urlopen(url, timeout=15) as response:
                content = response.read(9000001)
        except (URLError, OSError) as exc:
            print('AZ_PANEL_OPEN', code, type(exc).__name__)
            break
        if not content.startswith(b'%PDF') or len(content) > 9000000:
            print('AZ_PANEL_OPEN', code, 'format')
            break
        with pymupdf.open(stream=content, filetype='pdf') as pdf:
            print('AZ_PANEL_REVIEW', code, len(pdf), ' '.join(pdf[0].get_text().split())[:580])


def probe_signcad(row):
    from hashlib import sha256
    code, title, date, pdf, variants, url = row
    assert re.fullmatch(r'https://apps\.azdot\.gov/files/traffic/moas/sgn/[-a-zA-Z0-9./_()]+\.sgn',url)
    assert '..' not in url
    info = dict(code=code, url=url)
    try:
        with urlopen(url, timeout=15) as response:
            raw = response.read(8_000_001)
            info['type'] = response.headers.get_content_type()
            if (response.geturl() != url or not 64 <= len(raw) <= 8_000_000
                    or 'html' in info['type'] or raw.lstrip().startswith((b'<', b'%PDF'))):
                info['hold'] = 'check response'
            else:
                info.update(sha256=sha256(raw).hexdigest(), size=len(raw), prefix=raw[:8].hex())
    except (OSError, URLError) as ex:
        info['hold'] = type(ex).__name__
        info['status'] = getattr(ex, 'code', None)
    return info


def verify_signcad(groups):
    from concurrent.futures import ThreadPoolExecutor
    from collections import Counter
    rows = [row for g in groups for row in g['rows'] if row[5]]
    assert len(rows) == 307
    counts = Counter(row[5] for row in rows)
    assert len(counts) == 264 and sum(v>1 for v in counts.values()) == 16
    rows = list({row[5]: row for row in rows}.values())
    with ThreadPoolExecutor(max_workers=3) as pool:
        results = list(pool.map(probe_signcad, rows))
    hashes = Counter(r['sha256'] for r in results if 'sha256' in r)
    for item in results:
        if item.get('sha256') and hashes[item['sha256']] > 1:
            item['review'] = 'Repeated bytes. Compare all design attributes before aliasing.'
        print('AZ_SGN_SOURCE', json.dumps(item))
    print('AZ_SGN_TOTALS', len(results), sum(hashes.values()), len(hashes), 'native approvals 0')
