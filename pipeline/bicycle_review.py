"""Verify the District figure destinations against the issuer PDF."""
import hashlib
import re
from playwright.sync_api import Error


def check_bicycle_guide(browser):
    import pymupdf
    context = browser.new_context(accept_downloads=False)
    try:
        response = context.request.get('https://ddot.dc.gov/sites/default/files/dc/sites/ddot/DDOT%20Bicycle%20Facility%20Design%20Guide%20-%20Version%202%20%28Final%29.pdf', timeout=45000)
        if not response.ok or not response.body().startswith(b'%PDF'):
            print('BICYCLE_OPEN', response.status)
            return
        raw = response.body()
    except Error as error:
        print('BICYCLE_OPEN', type(error).__name__)
        return
    finally:
        context.close()
    with pymupdf.open(stream=raw, filetype='pdf') as pdf:
        pages = [' '.join(page.get_text().split()) for page in pdf]
        print('BICYCLE_GUIDE', len(pdf), hashlib.sha256(raw).hexdigest())
        captions = [(int(n), i) for i, page in enumerate(pages, 1) if i > 8
                    for n in re.findall(r'Figure\s*(\d+)\s*\|', page)]
        print('BICYCLE_CAPTIONS', sorted(captions))
        print('BICYCLE_PAGES', [(i, text[:50]) for i, text in enumerate(pages, 1)
                                 if 'Bus Boarding Island' in text or 'R4-4' in text])
        expected = [10,11,12,13,14,15,16,17,18,19,25,26,27,27,29,30,30,31,32,33,34,35,36,38,39,40,41,42,44,45,46,47,48,48,55,56,57,58,63,64,65,66,67,69,70,70,73,74,75,76,76]
        assert hashlib.sha256(raw).hexdigest() == 'af9c99f8afbaaeee249fb867d8a1cb64dc0721c73e5b5e4cac574b89558bef6d'
        assert sorted(captions) == list(enumerate(expected, 1))
        assert 'Version 2' in pages[69] and '2020' in pages[69]
        assert '8’ by 5’' in pages[67] and 'Raised Protected Bicycle Lane' in pages[69]
        assert 'YIELD TO BUSES AND BIKES' in pages[75]
