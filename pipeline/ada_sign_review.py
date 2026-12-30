"""Confirm ACHD, IDAPA and ITD sign citations from the issuing agencies."""
import hashlib
import re
from urllib.error import URLError
from urllib.request import urlopen


def verify_ada():
    import pymupdf
    sources = {
        'https://www.achdidaho.org/home/showpublisheddocument/794/638245860502930000': {
            2: ['1135.01', '7/17/2018', 'final plan set', '1/29/2016', '9 square feet', '.080 inch', 'green', 'blue'],
            3: ['45 mph', '4.5 inches', '12 inch FHWA', '18 total'],
            4: ['30 inches by 30 inches', '24', '36', '48', 'R1-4', 'TS-1114'],
            5: ['36 inches from point to point', '9 inches high', '120 inches', 'TS-1109', '24 inches wide by 30 inches tall'],
            6: ['Greater Than 9 SF', 'ten business days', 'shop drawings', 'non-standard signs greater than nine square feet'],
        },
        'https://adminrules.idaho.gov/rules/current/39/390341.pdf': {
            3: ['INCORPORATION BY REFERENCE', 'January 18, 2024', '11th edition', '7-1-25'],
            4: ['60 x 42', 'Trailer Length Limit'],
            15: ['36 x 48', '6G.06'],
        },
        'https://apps.itd.idaho.gov/apps/manuals/traffic_manual.pdf': {
            15: ['July 2026', 'Page 1', 'Section 1A.05', 'provides supplemental information to the Idaho MUTCD'],
            30: ['Page 16', 'R12-501', '2B.64'],
        },
    }
    def clean(s):
        return re.sub(r'\s+', '', s).lower()
    for url, pages in sources.items():
        try:
            with urlopen(url, timeout=24) as source:
                raw = source.read(80000001)
        except (URLError, OSError) as exc:
            print('ID_SOURCE_OPEN', url, type(exc).__name__)
            continue
        if not raw.startswith(b'%PDF') or len(raw) > 80000000:
            print('ID_SOURCE_OPEN', url, 'format')
            continue
        with pymupdf.open(stream=raw, filetype='pdf') as doc:
            print('ID_BOOK', url, len(doc), hashlib.sha256(raw).hexdigest())
            if '/794/' in url:
                assert len(doc) == 12
                assert 'r12-501' not in clean(' '.join(page.get_text() for page in doc))
            wrong = []
            for n, checks in pages.items():
                text = clean(doc[n-1].get_text())
                for phrase in checks:
                    if clean(phrase) not in text:
                        wrong.append((n, phrase, [i+1 for i in range(max(0,n-4),min(len(doc),n+3))
                                                 if clean(phrase) in clean(doc[i].get_text())]))
            assert not wrong, wrong
            print('ID_PAGES', list(pages))
