"""Read Utah public originals in memory. Missing source bytes never clear an acceptance hold."""
import hashlib
import re
from playwright.sync_api import Error


def check_utah_originals(browser):
    import pymupdf
    for label, document in [
        ('manual', '1JyNnvMXo5LgvhvSltSOh5miCxD84PSdJ'),
        ('school', '1zGP376Yz1-55LFCy6tn_B4gy-YGCQZSX'),
        ('supplement', '1Ihdf08aQYNCpvmJ05hPJ1Rj-9wo5JHaQ'),
    ]:
        context = browser.new_context(accept_downloads=False)
        try:
            response = context.request.get(
                'https://drive.google.com/uc?export=download&id=' + document, timeout=35000)
            if not response.ok or not response.body().startswith(b'%PDF'):
                print('UTAH_OPEN', label, response.status)
                continue
            raw = response.body()
        except Error as error:
            print('UTAH_OPEN', label, type(error).__name__)
            continue
        finally:
            context.close()
        with pymupdf.open(stream=raw, filetype='pdf') as pdf:
            print('UTAH_PDF', label, len(pdf), hashlib.sha256(raw).hexdigest())
            if label in ('manual', 'school'):
                assert len(pdf) == (986 if label == 'manual' else 114)
                for i, page in enumerate(pdf, 1):
                    text = ' '.join(page.get_text().split())
                    for match in re.finditer(r'\b(?:RS1-6b|SS1-[2345]P?|RS1-9b|RS10-25a|DS6-7P|DS5-1[ab]|DS5-2a)\b', text, re.I):
                        print('UTAH_SECTION', i, match.group(), 'pair' if 'back-to-back' in text else '')
            else:
                assert len(pdf) == 587
                for number, code in [(444, 'RS1-6b'), (526, 'SS1-2'), (527, 'SS1-3')]:
                    text = ''.join(pdf[number-1].get_text().split())
                    assert code.upper() in text.upper(), number
                    print('UTAH_SHEET', number, code)
