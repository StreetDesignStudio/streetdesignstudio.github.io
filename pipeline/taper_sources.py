"""Check work-zone source pages and chart coordinates against the issuers."""
import hashlib
import re
import json
from pathlib import Path
from urllib.request import urlopen

import pymupdf


def verify_taper_pages():
    code = (Path(__file__).resolve().parents[1] / 'public/js/calculations.js').read_text()
    oregon = json.loads(code.split('const orTable = ')[1].split(';')[0])
    for tag, url in [
        ('OR', 'https://oregon.gov/odot/Engineering/Docs_TrafficEng/OTTCH-2026.pdf'),
        ('WA', 'https://wsdot.wa.gov/publications/fulltext/Standards/psl/TC-100/102FwyRtShldr.pdf'),
        ('FL', 'https://fdotwww.blob.core.windows.net/sitefinity/docs/default-source/design/standardplans/2027/102-600-quickguide.pdf?sfvrsn=3d453f26_1'),
        ('FL_RULE', 'https://fdotwww.blob.core.windows.net/sitefinity/docs/default-source/design/standardplans/2027/idx/102-600.pdf?sfvrsn=b539f647_1'),
        ('FL_DATE', 'https://fdotwww.blob.core.windows.net/sitefinity/docs/default-source/roadway/bulletin/rdb25-02.pdf?sfvrsn=e6eba9b5_1'),
        ('FL_NEXT', 'https://fdotwww.blob.core.windows.net/sitefinity/docs/default-source/roadway/bulletin/rdb26-03.pdf?sfvrsn=d04da2c5_1'),
    ]:
        with urlopen(url, timeout=35) as response:
            raw = response.read(65_000_001)
        assert raw.startswith(b'%PDF') and len(raw) <= 65_000_000
        print('TAPER_SOURCE', tag, len(raw), hashlib.sha256(raw).hexdigest())
        with pymupdf.open(stream=raw, filetype='pdf') as doc:
            texts = [' '.join(page.get_text().split()) for page in doc]
            if tag == 'OR':
                matches = [i for i, t in enumerate(texts, 1) if 'Shoulder taper length' in t and 'Table 2-3' in t]
                print('TAPER_OTTCH', matches)
                assert len(matches) == 1
                data = texts[matches[0]-1]
                assert matches == [22]
                assert len(oregon) == 11 and all(len(row) == 15 and ' '.join(map(str, row)) in data for row in oregon)
                register = Path(__file__).resolve().parents[1] / 'public/js/oregon-work-zones.json'
                book = json.loads(register.read_text())
                assert book['pdf'] == url and book['offset'] == 7

                def page(n):
                    return texts[n + book['offset'] - 1]

                assert len({row[0] for row in book['diagrams']}) == len(book['diagrams']) == 53
                assert len({row[0] for row in book['signs']}) == len(book['signs']) == 67
                checks = []
                for key, title, n, z in book['diagrams']:
                    for i in {n, z}:
                        checks.append((key, i, key in page(i) and title.lower() in page(i).lower()))
                for key, title, pages in book['signs']:
                    for i in pages:
                        checks.append((key, i, bool(re.search(r'(?<!\w)' + re.escape(key) + r'(?!\w)',
                                                               page(i).replace('- ', '-')))))
                    if key in book['details']:
                        assert book['details'][key][0] in pages
                for i, phrases in [(36, ['36 x 36', '48 x 48', '30 x 30', 'less than 400']),
                                   (26, ['18 x 18', '24 x 24']), (40, ['48 x 24', '60 x 30', '96 x 48']),
                                   (20, ['Table 2-4']), (15, ['Table 2-3']), (159, ['APPENDIX C']),
                                   (66, ['36 x 36']), (154, ['36 x 18'])]:
                    for phrase in phrases:
                        checks.append((phrase, i, phrase in page(i)))
                for i in (116, 120, 122):
                    checks.append(('closure', i, '36 x 36' in page(i) and 'over 40 mph' in page(i)
                                   and 'more than 15 minutes' in page(i)))
                failures = [row for row in checks if not row[-1]]
                print('OREGON_HANDBOOK', len(checks), failures)
                assert not failures, failures
            if tag in ('WA', 'FL'):
                words = [[round(w[0], 1), round(w[1], 1), w[4]] for w in doc[0].get_text('words')
                         if w[4].strip("'").isdigit()]
                print('TAPER_FIELDS', tag, json.dumps(words))
            if tag == 'WA':
                assert 'TC102' in texts[0] and '7 DAYS OR LESS' in texts[0]
                def column(x):
                    return [int(w) for xpos, y, w in sorted(words, key=lambda r:r[1])
                            if 860 < y < 990 and abs(xpos-x) < .4 and w.isdigit()]
                assert column(692.6) == [45,50,55,60,65,70,75]
                for x, label in [(681.1, "8'"), (669.6, "10'")]:
                    assert any(w == label and abs(pos-x)<1 for pos, _, w in words)
                rows = list(map(list, zip(column(692.6), column(681.1), column(669.6), strict=True)))
                assert json.dumps(rows, separators=(',', ':')) in code
                print('TC102_TAPER_TABLE', rows)
            if tag == 'FL':
                assert '102 SERIES TABLES' in texts[0] and 'TABLE 2' in texts[0]
                assert 'for merging tapers' in texts[0] and 'for shoulder tapers' in texts[0]
            if tag == 'FL_RULE':
                print('TAPER_FL_RULE', [i for i,t in enumerate(texts,1) if 'TAPER LENGTH' in t])
            if tag.startswith('FL_') and tag != 'FL_RULE':
                start = 2026 if tag == 'FL_DATE' else 2027
                assert f'lettings between July 1, {start} and June 30, {start+1}' in ' '.join(texts)
                print('TAPER_BULLETIN', tag, [i for i,t in enumerate(texts,1) if 'lettings between' in t])
