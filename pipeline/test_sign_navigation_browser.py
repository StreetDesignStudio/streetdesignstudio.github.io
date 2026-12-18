"""Test the internal presentation shell against a local Pages artifact only.

CHROME_BIN=/path/to/chromium python pipeline/test_sign_navigation_browser.py dist
The sign and palette download shards must be mirrored at their relative URLs.
"""
from hashlib import sha256
from pathlib import Path
from urllib.parse import urlsplit, unquote
from zipfile import ZipFile
import json
import os
import re
import sys
import xml.etree.ElementTree as ET

from playwright.sync_api import sync_playwright, expect


def verify(site):
    site = site.resolve()
    origin = 'https://sds.test'
    errors = []
    code = 'local-fixture'

    def serve(route):
        url = urlsplit(route.request.url)
        if url.hostname != 'sds.test':
            return route.abort()
        file = (site / unquote(url.path).lstrip('/')).resolve()
        if file.is_dir():
            file = (file / 'index.html').resolve()
        if not file.is_relative_to(site) or not file.is_file():
            return route.fulfill(status=404, body='Unavailable')
        if file == site / 'js/library.js':
            # Exercise the real form, session state and locked UI with a local-only code.
            js, count = re.subn("const digest='[0-9a-f]{64}'",
                                "const digest='" + sha256(code.encode()).hexdigest() + "'", file.read_text())
            assert count == 1
            return route.fulfill(body=js, content_type='application/javascript')
        return route.fulfill(path=file)

    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=os.getenv('CHROME_BIN') or None)
        page = browser.new_page()
        page.route('**/*', serve)
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.set_default_timeout(30000)
        page.goto(origin + '/', wait_until='domcontentloaded')
        field = page.locator('#access-code')
        field.fill('wrong')
        page.locator('#access button').click()
        expect(page.locator('#access [role=alert]')).to_contain_text('Incorrect')
        expect(page.locator('#library-bar')).to_be_hidden()
        field.fill(code)
        page.locator('#access button').click()
        expect(page.locator('#access')).to_have_count(0)
        header = page.locator('#library-bar')
        link = header.get_by_role('link', name='Tool Palettes', exact=True)
        for path in ['/', '/signs/', '/signs/r2-1/', '/cad/', '/cad/?dynamic=signs',
                     '/signs/cad/', '/cad/tool-palettes/', '/signs/cad/?palette=1']:
            if path != '/':
                page.goto(origin + path, wait_until='domcontentloaded')
            expect(link).to_have_attribute('href', '/cad/tool-palettes/')
            expect(header.locator('[aria-current=page]')).to_have_count(0 if path == '/' else 1)
            expect(page.locator('a[href^="/map/"]:visible')).to_have_count(0)
            if path == '/signs/r2-1/':
                expect(page.locator('.lib-tasks a[href="#cad-files"]')).to_be_visible()
                expect(page.locator('#cad-files')).to_be_attached()
            if path == '/cad/?dynamic=signs':
                expect(page.locator('#families article').first).to_be_visible()
            for width in [320, 390, 700, 768, 900, 901, 1024, 1440, 1920]:
                page.set_viewport_size({'width': width, 'height': 855})
                page.evaluate('document.fonts.ready')
                assert header.evaluate("""node => {
                    const r = node.getBoundingClientRect();
                    const boxes = [...node.querySelectorAll('a')].map(a => a.getBoundingClientRect());
                    return document.documentElement.scrollWidth <= innerWidth && boxes.length === 7 &&
                        boxes.every((a, i) => a.width > 0 && a.left >= 0 && a.top >= 0 &&
                        a.right <= innerWidth + 0.5 && a.bottom <= r.bottom + 0.5 &&
                        boxes.slice(i+1).every(b => b.left >= a.right || b.right <= a.left ||
                            b.top >= a.bottom || b.bottom <= a.top));
                }"""), (path, width)
            print('PASS header and layout', path)

        page.set_viewport_size({'width':390,'height':844})
        link.click()
        expect(page.locator('.tp-tools [role=option]').first).to_be_visible(timeout=20000)
        page.locator('.tp-tools').press('End')
        expect(page.locator('.tp-tools [role=option]').last).to_have_attribute('aria-selected', 'true')
        search = page.locator('.tp-search input')
        search.fill('missing-xyzzy')
        expect(page.locator('.tp-counter')).to_contain_text('No matches')
        page.get_by_role('button', name='Clear search').click()
        page.locator('#sds-palette a[href="/signs/cad/?palette=1"]').click()
        page.wait_for_url('**/signs/cad/?palette=1', wait_until='domcontentloaded')
        review = page.locator('.lib-build button')
        expect(review).to_have_text('Review palette (0)', timeout=20000)
        page.locator('.cad-find input[type=search]').fill('R1-1')
        selected = page.locator('input[data-cart-select="official-r1-1"]').first
        selected.check()
        expect(review).to_have_text('Review palette (1)')
        page.reload(wait_until='domcontentloaded')
        expect(selected).to_be_checked()
        review.click()
        drawer = page.locator('.bc-drawer')
        expect(drawer.locator('[name=palette]')).to_be_checked()
        expect(drawer.locator('.bc-items')).to_contain_text('R1-1')
        assert drawer.evaluate('d=>d.scrollWidth <= d.clientWidth')
        folder = drawer.locator('[name=folder]')
        folder.fill('relative')
        drawer.locator('.bc-primary').click()
        expect(drawer.locator('.bc-status')).to_contain_text('Windows path')
        folder.fill(r'D:\Project & CAD\Signs')
        with page.expect_download(timeout=30000) as event:
            drawer.locator('.bc-primary').click()
        row = next(r for r in json.loads((site / 'data/sign-block-options.json').read_text())
                   if r['id'] == 'official-r1-1')
        with ZipFile(event.value.path()) as archive:
            assert archive.testzip() is None
            assert archive.read('BLOCK-LIBRARY.dwg').startswith(b'AC1015')
            assert sha256(archive.read('individual/sign-blocks/' + row['file'])).hexdigest() == row['sha256']
            assert archive.read('TOOL-PALETTES/Palettes/Images/SN-R1-1.png').startswith(b'\x89PNG')
            xml = ET.fromstring(archive.read('TOOL-PALETTES/Palettes/BLOCK-LIBRARY.atc'))
            assert xml.findtext('.//BlockName') == 'SN-R1-1'
            assert xml.findtext('.//SourceFile') == r'D:\Project & CAD\Signs\BLOCK-LIBRARY.dwg'
        page.keyboard.press('Escape')
        expect(review).to_be_focused()
        page.locator('.lib-build a').click()
        page.wait_for_url('**/signs/cad/', wait_until='domcontentloaded')
        expect(review).to_have_count(0)
        expect(selected).to_be_checked()
        header.locator('.lib-tools-toggle').hover()
        header.get_by_role('link', name='Legend creator').click()
        page.wait_for_url('**/signs/?legend=1', wait_until='domcontentloaded')
        expect(page.locator('dialog[data-cart-dialog][open]')).to_be_visible()
        dialog = page.locator('dialog[data-cart-dialog][open]')
        outputs = dialog.locator('footer button')
        expect(outputs).to_have_count(3)
        expect(dialog.locator('[data-cart-dwg]')).to_be_enabled()
        page.mouse.move(0, 0)
        for width in (320, 390, 700, 768, 1440):
            page.set_viewport_size({'width': width, 'height': 844})
            assert outputs.evaluate_all('''buttons => {
                const styles = buttons.map(button => {
                    const s = getComputedStyle(button);
                    return [s.backgroundColor, s.color, s.border, s.borderRadius, s.font].join('|');
                });
                return new Set(styles).size === 1 && buttons.every(button => {
                    const r = button.getBoundingClientRect();
                    return r.left >= 0 && r.right <= innerWidth && r.height >= 40 &&
                        r.bottom <= innerHeight && button.scrollWidth <= button.clientWidth + 1;
                });
            }'''), ('legend exports', width)
        for attr, suffix, signature in [('pdf','.pdf',b'%PDF'), ('dwg','.dwg',b'AC10'), ('download','.zip',b'PK')]:
            with page.expect_download(timeout=30000) as event:
                dialog.locator('[data-cart-' + attr + ']').click()
            assert event.value.suggested_filename.lower().endswith(suffix)
            assert event.value.path().read_bytes().startswith(signature)
        with ZipFile(event.value.path()) as archive:
            assert archive.testzip() is None
            assert sha256(archive.read(row['file'])).hexdigest() == row['sha256']
            assert all(any(n.endswith(ext) for n in archive.namelist()) for ext in ('.dxf', '.dwg'))
        print('PASS matching PDF, ZIP and DWG controls, all three downloads and original sign SHA')
        assert not errors, errors[:3]
        print('PASS palette search, custom selection, folder, ZIP, DWG, thumbnail, focus and legend')
        browser.close()


if __name__ == '__main__':
    verify(Path(sys.argv[1]))
