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
        for n, page in enumerate(pdf, 1):
            compact = re.sub(r'\s+', '', page.get_text().upper())
            print('ITD_PAGE', n, compact[:14], compact[-25:])
        for page in [10, 11, 12, 22, 33, 42]:
            boxes = [(w[4], round(w[0]), round(w[1])) for w in pdf[page-1].get_text('words')
                     if w[4] in 'A B 12 18 24 30 36 42 48 54 60 72 96 108 120 216'.split()]
            print('ITD_TABLE', page, boxes[:24])
        for number, items in groups:
            text = re.sub(r'\s+', '', pdf[int(number)].get_text().upper())
            for code in json.loads(items):
                token = code.split(' (')[0].upper().replace(' ', '')
                assert token in text, (number, code)
        for page, label in [(8, 'R8SERIES'), (38, 'I-2'), (39, 'I-3'), (40, 'I-3'),
                            (42, 'AUTOTOURPLAQUE'), (46, 'R5-201')]:
            assert label in re.sub(r'\s+', '', pdf[page].get_text().upper()), (page+1, label)
        print('ITD_LINKS 50 contents entries, 5 additional pages and revision history')
