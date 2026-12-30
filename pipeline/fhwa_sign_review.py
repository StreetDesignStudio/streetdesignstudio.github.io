"""Check FHWA release PDF page assignments. These metadata checks never approve artwork."""
from hashlib import sha256
from pathlib import Path
import json
import re
import urllib.error
import urllib.request


def review_releases():
    import pymupdf
    root = Path(__file__).resolve().parents[1]
    data = json.loads((root / 'public/js/fhwa-sign-releases.json').read_text())
    releases = data['releases']
    prefix = 'https://mutcd.fhwa.dot.gov/kno-shs_2024-release-status/pdf/'
    mismatches = []
    for label, url in releases.items():
        assert url.startswith(prefix) and url.endswith('.pdf') and '..' not in url
        try:
            with urllib.request.urlopen(url, timeout=24) as response:
                assert response.url.startswith(prefix)
                raw = response.read(120000001)
        except (urllib.error.URLError, OSError) as exc:
            print('SHS_OPEN', label, type(exc).__name__)
            continue
        if not raw.startswith(b'%PDF') or len(raw) > 120000000:
            print('SHS_OPEN', label, 'check format and length')
            continue
        with pymupdf.open(stream=raw, filetype='pdf') as pdf:
            print('SHS_SOURCE', label, len(pdf), sha256(raw).hexdigest())
            assert len(pdf) == data['books'][label]['n']
            assert sha256(raw).hexdigest() == data['books'][label]['sha']
            observed = []
            for number, page in enumerate(pdf, 1):
                text = page.get_text()
                codes = list(dict.fromkeys(re.findall(r'\b[A-Z]{1,4}\d+-\d+[a-zA-Z0-9]*\b', text)))
                observed.append(codes)
                if label == '3' and ('R10-20aP' in codes or 'OM1-3' in codes or 'OM4-3' in codes or number == 1):
                    if number in (191, 192):
                        assert ('SUNDAY' if number == 191 else 'MON-FRI') in text
                    print('SHS_DETAIL', label, number, ' '.join(text.split())[:520])
                if number in {'3': [46, 400, 401, 402, 403, 404, 405, 406, 423], '6': [161, 162, *range(201, 207)], '4': [15]}.get(label, []):
                    print('SHS_VARIANT', label, number, ' '.join(text.split())[:385])
            for offset in range(0, len(pdf), 50):
                print('SHS_PAGES', label, offset+1, json.dumps(observed[offset:offset+50], separators=(',', ':')))
            for code, pages in data['destinations'].get(label, {}).items():
                for page in pages:
                    if not 1 <= page <= len(pdf) or code not in observed[page-1]:
                        mismatches.append((label, code, page))
    assert not mismatches, mismatches
