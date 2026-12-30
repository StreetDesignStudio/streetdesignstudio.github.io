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
    assert len(groups) == 8 and sum(len(g['rows']) for g in groups) == 1176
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
            if set(files) != {f for f in (pdf, cad) if f}:
                print('AZ_REVIEW_LINK', i, n, json.dumps(files))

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
