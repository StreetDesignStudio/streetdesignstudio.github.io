"""Check table citations and continuous dimension sequences in FHWA originals."""
import hashlib
import json
from pathlib import Path
import re
from urllib.error import URLError
from urllib.request import urlopen


def compact(text):
    return re.sub(r'[\s\u00ad]', '', text.replace('‑', '-').replace('‐', '-')).lower()


def verify_sizes():
    import pymupdf
    data = json.loads((Path(__file__).resolve().parents[1] / 'public/js/fhwa-sizes.json').read_text())
    assert len(data['rows']) == 788
    held, checked, problems = [], 0, []
    for url in sorted({b['url'] for b in data['books'].values()}):
        assert re.fullmatch(r'https://mutcd\.fhwa\.dot\.gov/pdfs/11th_Editionr1/(?:Chapter2[bcd]|part[6789])r1\.pdf', url)
        try:
            with urlopen(url, timeout=20) as response:
                content = response.read(50000001)
        except (OSError, URLError) as exc:
            print('SIZE_SOURCE_OPEN', url, type(exc).__name__)
            content = b''
        pages = {}
        if content.startswith(b'%PDF') and len(content) <= 50000000:
            print('SIZE_SOURCE', url, hashlib.sha256(content).hexdigest())
            with pymupdf.open(stream=content, filetype='pdf') as pdf:
                for key, number, *_ in data['rows']:
                    book = data['books'][key]
                    if book['url'] == url and number not in pages:
                        page = pdf[number-book['start']]
                        pages[number] = compact(page.get_text())
                        if number in (70, 148):
                            words = page.get_text('words')
                            anchors = {'R7-21aP': [267, 277, 283, 311, 321, 328],
                                       'W4-7': [263, 274, 280, 311, 322, 328, 363, 374, 380, 411, 422, 428, 462],
                                       'W5-2a': [263, 274, 280, 311, 322, 328, 363, 374, 380, 411, 422, 428, 452, 462, 469]}
                            anchors['W5-3a'] = anchors['W5-2a']
                            for code in (['R7-21aP'] if number == 70 else ['W4-7', 'W5-2a', 'W5-3a']):
                                y, = [w[1] for w in words if w[4] == code]
                                measured = sorted(round(w[0]) for w in words if w[0] > 255 and abs(w[1]-y) < 3)
                                assert measured == anchors[code], (number, code, measured)
                            for x, y, _, _, token, *_ in words:
                                if token in ('R7-21aP', 'R7-21', 'W4-7', 'W5-2a', 'W5-3a', 'W5-2', 'W5-3'):
                                    print('SIZE_COLUMNS', token, [(round(a), t) for a, b, _, _, t, *_ in words
                                                                 if a >= x and abs(b-y) < 3])
        for key, number, title, codes, section, cells in data['rows']:
            book = data['books'][key]
            if book['url'] != url:
                continue
            if len(cells) != len(book['columns']):
                held.append(codes)
            if not pages:
                continue
            text = pages[number]
            label = compact(codes + section)
            sizes = compact(''.join(cells))
            if 'page'+str(number) not in text or label+sizes not in text:
                problems.append((number, codes, label in text, sizes in text))
                pos = text.find(compact(codes.split(',')[0]))
                if len(problems) <= 12 and pos >= 0:
                    print('SIZE_COMPARE', number, label+sizes, text[pos:pos+90])
            else:
                checked += 1
    assert sorted(held) == ['R7-21aP', 'W4-7', 'W5-2a', 'W5-3a']
    print('SIZE_ROWS', checked, 'of 788', 'incomplete', held, 'unmatched', len(problems))
    assert not problems, problems[:30]
