"""Exercise real Pages HTML, every DWG lookup and the CAD and sign choices.

    CHROME_BIN=/path/to/chromium python pipeline/test_sign_search_browser.py dist
"""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import sys
from threading import Thread

from playwright.sync_api import sync_playwright


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def verify(site):
    options = json.loads((site / 'data/sign-block-options.json').read_text())
    assert options and any(row['blockName'] == 'C44(CA)' for row in options)
    handler = partial(QuietHandler, directory=str(site.resolve()))
    with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server, sync_playwright() as playwright:
        Thread(target=server.serve_forever, daemon=True).start()
        origin = 'http://127.0.0.1:' + str(server.server_port)
        browser = playwright.chromium.launch(executable_path=os.getenv('CHROME_BIN') or None)
        page = browser.new_page()
        page.route('**/*', lambda route: route.continue_() if route.request.url.startswith(origin + '/') else route.abort())
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.goto(origin + '/signs/cad/', wait_until='domcontentloaded')
        failures = page.evaluate("""async rows => {
          const search = document.querySelector('.cad-find input[type=search]');
          const controls = new Map([...document.querySelectorAll('.cad-records [data-cart-select]')]
            .map(input => [input.dataset.cartSelect, input]));
          const failed = [];
          for (const [id, name] of rows) {
            search.value = name;
            search.dispatchEvent(new Event('input'));
            const control = controls.get(id);
            const hits = await window.SSSSearch.direct('DWG ' + name, 'Signs', 5, 'exact');
            if (!control || control.closest('[hidden], details:not([open])')
              || document.querySelector('.cad-count').textContent !== '1 drawing'
              || hits[0]?.url !== '/signs/cad/#' + control.closest('li').id) failed.push(name);
          }
          return failed;
        }""", [[r['id'], r['blockName']] for r in options])
        assert not failures, failures[:15]
        print(f'PASS: {len(options)} exact CAD filters and global DWG destinations')
        for width in (1440, 390):
            page.set_viewport_size({'width': width, 'height': 900})
            page.goto(origin + '/search/?q=C44%28CA%29%20DWG', wait_until='domcontentloaded')
            page.locator('#standards-results a').first.click()
            field = page.locator('.cad-find input[type=search]')
            field.wait_for()
            visible = page.locator('.cad-code:visible')
            assert visible.all_text_contents() == ['C44(CA)']
            for query, name in [('C44', 'C44(CA)'), ('W1-4 right', 'W1-4R'), ('R1-1 30 x 30', 'R1-1'),
                                ('R31(CA)(MOD)', 'R31(CA)(MOD)'), ('35 mph', 'R2-1(35)')]:
                field.fill(query)
                assert visible.all_text_contents() == [name], query
            field.fill('R2-1')
            assert sorted(visible.all_text_contents()) == [f'R2-1({speed})' for speed in range(15, 60, 5)]
            field.fill('R1-1 12 x 12')
            assert not visible.count()
            page.locator('.cad-find button[type=reset]').click()
            assert field.input_value() == '' and not page.evaluate('location.search || location.hash')
            print(f'PASS: {width}px, C44 search to DWG control, variants, sizes and reset')

            page.goto(origin + '/signs/?q=C44%28CA%29', wait_until='domcontentloaded')
            field = page.locator('#sq')
            matches = page.locator('.sign-tile:not([hidden])')
            drawings = matches.locator('.sign-choice .sign-dwg:visible')
            cards = matches.locator('.scard:visible')
            field.wait_for()
            assert field.input_value() == 'C44(CA)'
            for query, expected in [
                ('C44(CA)', 'C44(CA)'), ('C-44', 'C44(CA)'), ('trucks entering and exiting', 'C44(CA)'),
                ('R61-19(Mod)(RT)', 'R61-19(CA)(MOD)(RT)'), ('OR2-1-25', 'R2-1(25)'),
                ('W1-4 left', 'W1-4L'), ('W1-4 right', 'W1-4R'), ('R2-1 35', 'R2-1(35)'),
                ('R31(S)(CA)', 'R31(S)(CA)'), ('R31(CA)(MOD)', 'R31(CA)(MOD)'),
                ('R3-7(RT)(MOD)', 'R3-7(RT)(MOD)'), ('R3-7(R)(MOD)', 'R3-7(R)(MOD)'),
                ('W13-1(15)', 'W13-1(15)'), ('W13-1-15', 'W13-1-15'),
                ('G11-9(CA)', 'G11-9(CA)'), ('G1-19(CA)', 'G1-19(CA)'),
                ('M4-1A', 'M4-1A'), ('W20-5A(R)', 'W20-5A(R)'), ('SR60-3', 'SR60-3'),
            ]:
                if field.input_value() != query:
                    field.fill(query)
                codes = drawings.evaluate_all("links => links.map(a => a.closest('.sign-choice').dataset.code)")
                assert codes == [expected], (query, codes)
                label = cards.locator('.scode').inner_text().replace(' ', '')
                assert label == expected, (query, label)
            field.fill('R31(S)(CA)(MOD)')
            assert not drawings.count()
            assert cards.get_attribute('href') == '/signs/r31ca/#plan-r31-sca-mod'
            field.fill('R31(CA)')
            assert drawings.count() == 1 and cards.locator('.scode').inner_text() == 'R31(CA)'
            for missing in ('R2-1(60)', 'R1-1(CA)'):
                field.fill(missing)
                assert page.locator('.sign-empty').is_visible() and not drawings.count(), missing
            print(f'PASS: {width}px, chart aliases, directions, posted speeds and source-only variants')
            page.goto(origin + '/signs/', wait_until='domcontentloaded')
            page.wait_for_selector('.sign-next:visible')
            if width == 390:
                assert page.evaluate('document.documentElement.scrollHeight <= 40 * 844')
            regulatory = page.locator('details.page-sec:has(#regulatory)')
            rendered = regulatory.locator('.sign-tile:not([hidden])')
            batch = 48 if width == 390 else 96
            assert rendered.count() == batch
            regulatory.locator('.sign-next').click()
            assert rendered.count() == 2*batch
            regulatory.locator('.sign-all').click()
            assert rendered.count() == regulatory.locator('.sign-tile').count()
            field.fill('C44(CA)')
            assert drawings.count() == 1 and cards.locator('.scode').inner_text() == 'C44(CA)'
            assert not page.locator('.sign-next:visible').count()
            page.goto(origin + '/signs/?legend=1', wait_until='domcontentloaded')
            dialog=page.locator('dialog[data-cart-dialog]:modal')
            dialog.wait_for()
            assert dialog.locator('[data-cart-search]').evaluate('e=>e===document.activeElement')
            page.keyboard.press('Escape')
            dialog.wait_for(state='hidden')
            print(f'PASS: {width}px, browse batches, search across batches and direct legend modal')
        for width in (320, 390, 700, 1440):
            page.set_viewport_size({'width': width, 'height': 900})
            page.goto(origin + '/signs/?q=R1-1&origin=dwg&cat=regulatory&ca=1', wait_until='domcontentloaded')
            summary = page.locator('#sign-filter-options > summary')
            legend = page.locator('#sfilter .sign-cart-open')
            page.locator('.sign-chart-options').wait_for(state='visible')
            for expanded in (True, False):
                assert page.locator('#sign-filter-options').evaluate('n=>n.open') == expanded
                assert page.evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth'), width
                for control in (summary, legend):
                    box = control.bounding_box()
                    assert box and box['x'] >= 0 and box['x'] + box['width'] <= width + 0.5, (width, box)
                    assert control.evaluate('n=>n.scrollWidth <= n.clientWidth + 1'), width
                legend.click()
                dialog.wait_for()
                page.keyboard.press('Escape')
                dialog.wait_for(state='hidden')
                if expanded:
                    summary.click()
            page.locator('#sign-clear').click()
            assert not page.locator('#sq').input_value() and not page.locator('#sorigin').input_value()
            print(f'PASS: {width}px, sign filters and legend stay accessible in both states')
        assert not errors, errors
        browser.close()
        server.shutdown()


if __name__ == '__main__':
    verify(Path(sys.argv[1] if len(sys.argv) > 1 else 'dist'))
