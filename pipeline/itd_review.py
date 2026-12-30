"""Check Idaho page anchors and table readings against an issuer PDF in memory."""
import hashlib
import json
from pathlib import Path
import re
from urllib.request import urlopen


def review_itd():
    import pymupdf
    url = 'https://apps.itd.idaho.gov/apps/manuals/Sign_Supplement.pdf'
    try:
        with urlopen(url, timeout=20) as response:
            data = response.read(32000001)
    except OSError as exc:
        print('ITD_SOURCE_HELD', type(exc).__name__)
        return
    if len(data) > 32000000 or not data.startswith(b'%PDF'):
        print('ITD_SOURCE_HELD unexpected response')
        return
    script = Path('public/js/issuer-drawings.js').read_text(encoding='utf8')
    index = script.split('const itdPages={', 1)[1].split('};', 1)[0]
    groups = re.findall(r'^\s*(\d+):(\[.*?\])', index, re.M)
    assert sum(len(json.loads(items)) for _, items in groups) == 50
    with pymupdf.open(stream=data, filetype='pdf') as pdf:
        print('ITD_SUPPLEMENT', len(pdf), hashlib.sha256(data).hexdigest())
        assert len(pdf) == 47, 'recheck page map'
        assert not pdf[1].get_text().strip(), 'check blank verso'
        for page, code, ax, bx, top in [
            (10, 'R12-501', 86, 105, 566), (11, 'R13-101', 70, 92, 511),
            (12, 'R16-201', 70, 92, 470), (33, 'D17-701', 59, 81, 620),
            (42, 'M1-9', 87, 123, 589)
        ]:
            words = pdf[page-1].get_text('words')
            def column(x):
                return sorted((w[1], w[4]) for w in words
                              if abs(w[0]-x) <= 5 and top+5 < w[1] < top+40 and w[4].isdigit())
            pairs = list(zip(column(ax), column(bx), strict=True))
            assert len(pairs) == 2 and all(abs(a[0]-b[0]) < 2 for a, b in pairs)
            values = [a[1]+'x'+b[1] for a, b in pairs]
            assert repr(code)+':'+repr(values).replace(' ', '') in script, (code, values)
            print('ITD_TABLE', page, code, values)
        for number, items in groups:
            text = re.sub(r'\s+', '', pdf[int(number)].get_text().upper())
            for code in json.loads(items):
                token = code.split(' (')[0].upper().replace(' ', '')
                assert token in text, (number, code)
        for page, label in [(8, 'R8SERIES'), (38, 'I-2'), (39, 'I-3'), (40, 'I-3'),
                            (42, 'AUTOTOURPLAQUE'), (46, 'R5-201')]:
            assert label in re.sub(r'\s+', '', pdf[page].get_text().upper()), (page+1, label)
        print('ITD_LINKS 50 contents entries, 5 additional pages and revision history')
