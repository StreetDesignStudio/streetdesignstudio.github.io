"""Exercise the legend editor on a built site with CAD thumbnails blocked."""
import argparse
import os
from pathlib import Path

from playwright.sync_api import sync_playwright
from test_catalog_vector_previews_browser import check_plot, serve


def run(base, chrome):
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=chrome, args=['--no-sandbox', '--disable-dev-shm-usage'])
        page = browser.new_page()
        page.route('**/figs/cad-blocks/**', lambda route: route.abort())
        page.goto(base + '/signs/r1-1/', wait_until='domcontentloaded')
        page.wait_for_function('() => !!window.SSSSignCart')
        catalog = page.evaluate("() => fetch('/data/sign-block-options.json').then(r => r.json())")
        by_code = {r['code']: r['id'] for r in catalog}
        speeds = [by_code[f'R2-1({mph})'] for mph in range(15, 56, 5)]
        dialog = page.locator('[data-cart-dialog]')
        search = dialog.locator('[data-cart-search]')
        def records():
            return page.evaluate('SSSSignCart.getGroups().map(g=>g.records)')

        # A transient catalog failure must leave the dialog usable for retry.
        page.route('**/data/sign-block-options.json', lambda route: route.fulfill(status=503), times=1)
        page.evaluate('SSSSignCart.open()')
        assert dialog.locator('[data-cart-dwg]').is_disabled()
        dialog.get_by_role('button', name='Reload sign list').click()
        page.wait_for_function("() => !document.querySelector('[data-cart-search]').disabled")
        for width, height in ((1440, 900), (390, 844)):
            page.set_viewport_size({'width': width, 'height': height})
            page.evaluate('SSSSignCart.open()')
            search.fill('R2-1')
            candidates = dialog.locator('[data-add-record]').evaluate_all('list=>list.map(r=>r.dataset.addRecord)')
            assert candidates[:9] == speeds
            search.press('Enter')
            assert not records(), 'A speed must be selected explicitly'
            search.press('Escape')
            assert dialog.is_visible() and not search.input_value()
            for mph in range(15, 56, 5):
                search.fill(f'{mph} mph')
                search.press('Enter')
            assert records() == [speeds]
            dialog.get_by_role('button', name='Fit rows').click()
            assert dialog.locator('[data-layout-rows]').input_value() == '5'
            for identity in speeds:
                check_plot(dialog.locator(f'[data-legend-cell][data-record-id="{identity}"]'), identity)
            assert dialog.evaluate('d => d.scrollWidth <= d.clientWidth')
            assert dialog.locator('[data-cart-dwg]').evaluate('b => b.getBoundingClientRect().bottom <= innerHeight')
            dialog.locator('[data-cart-clear]').click()
            assert not records() and dialog.locator('[data-cart-dwg]').is_disabled()
            dialog.locator('[data-cart-undo]').click()
            assert records() == [speeds]
            page.evaluate("""id => SSSSignCart.importGroups([
                {sheetId:'A',records:[id]}, {sheetId:'B',records:[id]}], {mode:'replace'})""", by_code['R1-1'])
            dialog.locator('[data-legend-next]').click()
            search.fill('R2-1 (35 MPH)')
            search.press('Enter')
            assert records() == [[by_code['R1-1']], [by_code['R1-1'], by_code['R2-1(35)']]]
            dialog.locator('[data-cart-clear]').click()
            dialog.locator('[data-cart-close]').click()
            page.wait_for_function("() => document.activeElement.matches('[data-cart-open],.lib-cart')")
        browser.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--site-root', type=Path, default=Path('dist'))
    parser.add_argument('--chrome', default=os.environ.get('CHROME_BIN'))
    args = parser.parse_args()
    with serve(args.site_root) as origin:
        run(origin, args.chrome)
    print('Desktop and phone legend editing, sheet placement and all nine native speed previews passed.')
