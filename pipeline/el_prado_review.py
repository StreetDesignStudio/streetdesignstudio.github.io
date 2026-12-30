"""Read the City of Tampa's original in memory through the built plan importer."""
import hashlib
from urllib.request import urlopen


def check_el_prado(browser, base):
    import pymupdf
    url = 'https://www.tampa.gov/sites/default/files/bid/docs/24-c-00015-segment-1-plan-2.pdf'
    try:
        with urlopen(url, timeout=30) as response:
            raw = response.read(60000001)
    except OSError as error:
        print('EL_PRADO_OPEN', type(error).__name__)
        return
    if len(raw) > 60000000 or not raw.startswith(b'%PDF'):
        print('EL_PRADO_OPEN unexpected response')
        return
    print('EL_PRADO_PDF', len(raw), hashlib.sha256(raw).hexdigest())
    with pymupdf.open(stream=raw, filetype='pdf') as doc:
        assert len(doc) == 14
        panel = doc[8].get_text()
        assert '522+40' in panel and '528+00' in panel and 'R1-1' in panel
        assert '711-16-131' in doc[2].get_text()
        print('EL_PRADO_GEOMETRY', [(w[4],round(w[0]),round(w[1])) for w in doc[8].get_text('words')
                                     if w[4] in ('R1-1','30"','X')][:25])
    tab = browser.new_page()
    try:
        errors = []
        tab.on('pageerror', lambda error: errors.append(str(error)))
        tab.goto(base + '/engineering/?check=FL04', wait_until='domcontentloaded')
        tab.locator('#planFile').set_input_files({'name':'project.pdf','mimeType':'application/pdf','buffer':raw})
        tab.fill('#planPage','9')
        tab.click('#readPlan')
        tab.wait_for_function("!document.querySelector('#readPlan').disabled", timeout=60000)
        value = tab.input_value('#plan')
        print('EL_PRADO_IMPORT', tab.inner_text('#planStatus'), value[:500].splitlines(), errors[:2])
        if not value:
            print('EL_PRADO_REVIEW', tab.inner_text('#result')[:200])
        assert 'PDFP.9·R1-130"X30"' in ''.join(value.upper().split())
        tab.locator('#issuerMatches a[href*="24-c-00015-segment-1-plan-2.pdf#page=9"]').first.wait_for()
        sign = tab.locator('#issuerMatches .item').filter(has_text='R1-1').first
        assert '30x30' in sign.inner_text() and '700-010.zip' not in sign.inner_html()
        assert not tab.locator('#found select').count() and not errors
        print('EL_PRADO_MATCH p9 R1-1 30x30 support separate')
    finally:
        tab.close()
