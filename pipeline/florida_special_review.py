"""Check the FY 2026-27 corrected FDOT special sign book against indexed labels."""
import hashlib
import json
from pathlib import Path
import re
from urllib.request import urlopen

import pymupdf


def verify_florida_special():
    verify_orlando_edition()
    file = Path(__file__).resolve().parents[1] / 'public/js/florida-special-signs.json'
    book = json.loads(file.read_text())
    assert book['book'] == 'https://fdotwww.blob.core.windows.net/sitefinity/docs/default-source/design/standardplans/2027/idx/700-102ee.pdf?sfvrsn=6c73990a_1&Status=Master'
    with urlopen(book['book'], timeout=45) as response:
        raw = response.read(60_000_001)
    assert raw.startswith(b'%PDF') and len(raw) <= 60_000_000
    print('FDOT_SPECIAL', len(raw), hashlib.sha256(raw).hexdigest())
    with pymupdf.open(stream=raw, filetype='pdf') as pdf:
        assert len(pdf) == 24, len(pdf)
        pages = [' '.join(page.get_text().split()) for page in pdf]
        for number, text in enumerate(pages, 1):
            ids = sorted(set(re.findall(r'(?:FTP|TTC)-\d{3}[A-Z]*-25', text)))
            print('FDOT_SHEET', number, len(ids), ' '.join(ids))
        assert len(book['crosswalk']) == 157
        assert len(book['sheets']) == 163 and len(book['sizes']) == 102
        errors = []
        for old, code, desc, page in book['crosswalk']:
            assert 22 <= page <= 24
            if old+' '+code not in pages[page-1]:
                errors.append(['crosswalk', old, code, page])
        for code, page in book['sheets'].items():
            assert 2 <= page <= 21
            if code not in pages[page-1]:
                errors.append(['sheet', code, page])
        for code, (w, h) in book['sizes'].items():
            page = book['sheets'][code]
            token = f"{w//12}'-{w%12}\"X{h//12}'-{h%12}\""+code
            text = pages[page-1].replace(' ', '')
            if token not in text:
                errors.append(['dimensions', code, token, page])
        assert set(book['corrected']) == {'FTP-'+k+'-25' for k in ('409', '410', '411', '412', '415', '415A')}
        for code in book['corrected']:
            assert book['sheets'][code] in (9, 10) and code in book['sizes']
        print('FDOT_DISCREPANCIES', json.dumps(errors))
        assert not errors, errors[:5]
        print('FDOT_BOOK_CHECK', len(book['sheets']), len(book['crosswalk']), len(book['sizes']))


def verify_orlando_edition():
    url = 'https://www.orlando.gov/files/sharedassets/public/v/3/documents/engineering/platting/2026_engineeringstandardsmanual.pdf'
    try:
        with urlopen(url, timeout=28) as response:
            raw = response.read(80000001)
    except OSError as e:
        print('ORLANDO_MANUAL_OPEN', type(e).__name__)
        return
    if not raw.startswith(b'%PDF') or len(raw) > 80000000:
        print('ORLANDO_MANUAL_OPEN', 'format')
        return

    def clean(text):
        return re.sub('[^a-z0-9]', '', text.lower())
    with pymupdf.open(stream=raw, filetype='pdf') as pdf:
        for page, terms in {
            2: ['2016', 'April 18', '5th Edition Adopted by City Council'],
            69: ['6.12', 'Sidewalks/Bike Paths', 'Concrete Curb'],
            122: ['Steel Plate Ahead', '14 days', '8.15', 'Qualified Products List'],
            123: ['No traffic sign face shall have a decorative design', 'Lake Eola Fountain',
                  'block number with arrow', 'Series 4000', 'installation date stickers'],
        }.items():
            text = clean(pdf[page-1].get_text())
            for phrase in terms:
                assert clean(phrase) in text, (page, phrase)
        print('ORLANDO_MANUAL', len(pdf), hashlib.sha256(raw).hexdigest())
