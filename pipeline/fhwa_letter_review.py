"""Cross-check the 4-inch FHWA alphabet tables against the original publication."""
import hashlib
import json
import re
from pathlib import Path
from urllib.error import URLError
from urllib.request import urlopen


def verify_letters():
    import pymupdf
    data = json.loads((Path(__file__).resolve().parents[1] / 'public/js/fhwa-letters.json').read_text())
    assert data['source'] == 'https://mutcd.fhwa.dot.gov/shse/alphabets.pdf'
    try:
        with urlopen(data['source'], timeout=25) as response:
            raw = response.read(30000001)
    except (URLError, OSError) as exc:
        print('ALPHABET_OPEN', type(exc).__name__)
        return
    if not raw.startswith(b'%PDF') or len(raw) > 30000000:
        print('ALPHABET_OPEN format')
        return
    with pymupdf.open(stream=raw, filetype='pdf') as pdf:
        print('ALPHABET_SOURCE', len(pdf), hashlib.sha256(raw).hexdigest())
        issues = []
        for series, table in data['series'].items():
            page = pdf[table['page'] - 1]
            assert len(table['chars']) == 62
            text = ' '.join(page.get_text().split())
            number = r'(?:\d*\.\d+|0)'
            pattern = r'(?:^|\s)([a-zA-Z0-9])' + (r'\s+(' + number + ')') * 3 + r'(?=\s|$)'
            parsed = {code: list(map(float, values)) for code, *values in re.findall(pattern, text)}
            for code, metrics in table['chars'].items():
                if parsed.get(code) != metrics:
                    issues.append((series, code, metrics, parsed.get(code)))
            print('ALPHABET_MATCHES', series, table['page'], len(parsed), text[:90])
        assert not issues, issues[:20]
        print('ALPHABET_VERIFIED', 372)
