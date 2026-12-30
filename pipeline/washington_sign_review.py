"""Check Washington speed and turn sheets in the chapter and complete book."""
from hashlib import sha256
import re
from urllib.error import URLError
from urllib.request import urlopen


def verify_washington():
    import pymupdf
    for url, offset in [
        ('https://wsdot.wa.gov/publications/manuals/fulltext/M55-05/SeriesR.pdf', 0),
        ('https://www.wsdot.wa.gov/publications/manuals/fulltext/M55-05/Signfab.pdf', 328),
    ]:
        try:
            with urlopen(url, timeout=35) as response:
                raw = response.read(140000001)
        except (URLError, OSError) as exc:
            print('WA_SOURCE_OPEN', url, type(exc).__name__)
            continue
        if not raw.startswith(b'%PDF') or len(raw) > 140000000:
            print('WA_SOURCE_OPEN', url, 'format')
            continue
        with pymupdf.open(stream=raw, filetype='pdf') as pdf:
            print('WA_SERIES', url, len(pdf), sha256(raw).hexdigest())
            for index, labels in [(12, ('R2-1',)), (24, ('R3-6L', 'R3-6R')), (26, ('R3-7L', 'R3-7R'))]:
                page = pdf[offset+index-1]
                text = page.get_text()
                print('WA_SHEET', offset+index, ' '.join(text.split())[:430])
                if index == 12:
                    print('WA_SPEED_POSITIONS', [(round(x),round(y),word[:36]) for x,y,_,_,word,*_ in page.get_text('words')][:80])
                assert all(code in re.sub(r'\s+', '', text) for code in labels), (offset+index, labels)
                assert '12/25' in text
