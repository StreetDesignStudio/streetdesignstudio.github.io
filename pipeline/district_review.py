"""Audit page positions against public originals without republishing the PDFs."""
import hashlib
import re
from playwright.sync_api import Error


def check_district(browser):
    import pymupdf
    for issuer, url, pattern in [
        ('DDOT', 'https://ddot.dc.gov/sites/default/files/dc/sites/ddot/publication/attachments/Traffic%20Calming%20Petition_New%20Version%20.pdf', r'R1-1'),
        ('WMATA', 'https://www.wmata.com/content/dam/wmata-com/migrated-assets/initiatives/plans/upload/wmata-guidelines-design-and-placement-of-transit-stops.pdf', r'Metrobus flag'),
    ]:
        context = browser.new_context(accept_downloads=False)
        try:
            response = context.request.get(url, timeout=30000)
            if not response.ok or not response.body().startswith(b'%PDF'):
                print('DISTRICT_OPEN', issuer, response.status)
                continue
            raw = response.body()
        except Error as error:
            print('DISTRICT_OPEN', issuer, type(error).__name__)
            continue
        finally:
            context.close()
        with pymupdf.open(stream=raw, filetype='pdf') as pdf:
            pages = [' '.join(page.get_text().split()) for page in pdf]
            found = [i for i, text in enumerate(pages, 1) if re.search(pattern, text, re.I)]
            print('DISTRICT_SOURCE', issuer, hashlib.sha256(raw).hexdigest(), len(pdf), found)
            if issuer == 'DDOT':
                expected = {"5":["W8-1","W17-1","W13-1"],"7":["W11-2","W11A-2"],"8":["R1-1","R4-7"],"11":["W1-5","W13-1"],"12":["W11-2","W16-7P","W2-6","R1-2"],"14":["R5-1","R1-1"],"16":["R3-5R"],"20":["W11-2","W16-7","W16-9"],"21":["R1-6a(1)","W16-7p","R1-6(a)1","W11-2","W16-7","W16-9"],"22":["R1-6a","R1-6a(1)"],"23":["R1-5c"]}
                assert hashlib.sha256(raw).hexdigest() == '12e6a828ace72bf593bf1858629825746b93d81dc3b31d86ceb89213dc789d28'
                for i, text in enumerate(pages, 1):
                    codes = re.findall(r'\b[RW]\d+[A-Za-z]?-\d+[a-zA-Z]?(?:\(\w\)\d?)?', text)
                    assert set(codes) == set(expected.get(str(i), [])), i
                    if codes:
                        print('DISTRICT_CODES', i, codes)
                assert any('regulatory' in pages[i-1] and 'Stop' in pages[i-1] for i in found)
            else:
                assert hashlib.sha256(raw).hexdigest() == '315664dc4adb5518626966df80be416d73304dc0ff6466ed378b931fd434df9a'
                assert 28 in found and 'Figure 3-1' in pages[27]
