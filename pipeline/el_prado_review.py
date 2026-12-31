"""Read the City of Tampa's original in memory through the built plan importer."""
import hashlib
import json
from collections import Counter
from pathlib import Path
from playwright.sync_api import Error


def check_el_prado(browser, base):
    import pymupdf
    url = 'https://www.tampa.gov/sites/default/files/bid/docs/24-c-00015-segment-1-plan-2.pdf'
    # Exercise the importer even if the publisher is unavailable. Keep this
    # text-only test separate from the real plan and never publish a fixture.
    with pymupdf.open() as pdf:
        for _ in range(9):
            page = pdf.new_page()
        for x, y, text in [(90, 110, 'R1-1'), (78, 125, '30" X 30"'),
                           (310, 110, 'M6-3'), (298, 125, '21" X 15"')]:
            page.insert_text((x, y), text, fontsize=10)
        read_sheet(browser, base, pdf.tobytes(), 'FIXTURE')
    source = browser.new_context(accept_downloads=False)
    try:
        listing = 'https://tampa.gov/construction-bid/24-c-00015-el-prado-sidewalk-s-omar-ave-lois-ave-lois-ave-bayshore-blvd'
        bid = source.request.get(listing, timeout=25000)
        print('EL_PRADO_BID', bid.status)
        response = source.request.get(url, timeout=45000)
        if not response.ok:
            print('EL_PRADO_OPEN issuer HTTP', response.status)
            return
        raw = response.body()
    except Error as error:
        print('EL_PRADO_OPEN', type(error).__name__)
        return
    finally:
        source.close()
    if len(raw) > 60000000 or not raw.startswith(b'%PDF'):
        print('EL_PRADO_OPEN unexpected response')
        return
    print('EL_PRADO_PDF', len(raw), hashlib.sha256(raw).hexdigest())
    assert hashlib.sha256(raw).hexdigest() == '946588ba25ead9c822e6e0e9364f0061ec75d2655cc614e382573521517333da', 'review revised Tampa plan'
    with pymupdf.open(stream=raw, filetype='pdf') as doc:
        assert len(doc) == 14
        panel = doc[8].get_text()
        assert '522+40' in panel and '528+00' in panel and 'R1-1' in panel
        assert '711-16-131' in doc[2].get_text()
        print('EL_PRADO_GEOMETRY', [(w[4],round(w[0]),round(w[1])) for w in doc[8].get_text('words')
                                     if w[4] in ('R1-1','30"','X')][:25])
    read_sheet(browser, base, raw, 'CITY')


def read_sheet(browser, base, raw, origin):
    tab = browser.new_page()
    try:
        errors = []
        tab.on('pageerror', lambda error: errors.append(str(error)))
        tab.route(base+'/engineering/?check=FL04', lambda request: request.fulfill(
            path=Path(__file__).resolve().parent/'fixtures/engineering-review.html', content_type='text/html'))
        tab.goto(base + '/engineering/?check=FL04', wait_until='domcontentloaded')
        tab.locator('#planFile').set_input_files({'name':'project.pdf','mimeType':'application/pdf','buffer':raw})
        tab.fill('#planPage','9')
        tab.click('#readPlan')
        tab.wait_for_function("!document.querySelector('#readPlan').disabled", timeout=60000)
        value = tab.input_value('#plan')
        print('EL_PRADO_IMPORT', origin, tab.inner_text('#planStatus'), value[:500].splitlines(), errors[:2])
        if not value:
            print('EL_PRADO_REVIEW', tab.inner_text('#result')[:200])
        assert 'PDFP.9·R1-130"X30"' in ''.join(value.upper().split())
        tab.locator('#issuerMatches a[href*="24-c-00015-segment-1-plan-2.pdf#page=9"]').first.wait_for()
        sign = tab.locator('#issuerMatches .item').filter(has_text='R1-1').first
        assert '30x30' in sign.inner_text() and '700-010.zip' not in sign.inner_html()
        assert not tab.locator('#found select').count() and not errors
        print('EL_PRADO_MATCH', origin, 'p9 R1-1 30x30 support separate')
        if origin == 'CITY':
            tab.fill('#planPage','')
            tab.click('#readPlan')
            tab.wait_for_function("!document.querySelector('#readPlan').disabled", timeout=60000)
            script = Path('public/js/issuer-drawings.js').read_text(encoding='utf8')
            block = script.split('function tampaCallouts(){', 1)[1]
            facts = json.loads(block.split('const facts=', 1)[1].split(';', 1)[0])
            assert len(facts) == 29 and sum(x[3] for x in facts) == 45
            for n in range(5, 13):
                prefix = 'PDF p. '+str(n)+' · '
                notes = [line[len(prefix):] for line in tab.input_value('#plan').splitlines()
                         if line.startswith(prefix)]
                expected = Counter()
                for page, code, size, count, stations in facts:
                    if page == n:
                        width, height = size.split('x')
                        expected[f'{code} {width}" X {height}"'] += count
                assert Counter(notes) == expected, (n, notes, expected)
                print('EL_PRADO_ROWS', n, len(notes))
            assert 'PDF p. 9 · R1-1' in tab.input_value('#plan')
            assert not errors, errors
    finally:
        tab.close()
