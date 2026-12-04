"""Verify real homepage and Browse entry into the one canonical CAD workspace."""
import contextlib
import os
import sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.parse import urlsplit

from lxml import html
from selenium import webdriver
from selenium.webdriver.common.by import By
from selenium.webdriver.support.ui import WebDriverWait

from brand_shell import ensure_workspace_anchor

DIST = Path('dist').resolve()
OUT = Path('artifacts/cad-entry')
OUT.mkdir(parents=True, exist_ok=True)
TARGET = '/blocklab/#workspace'


def verify_static():
    # Negative cases make the generator fail rather than hide a missing target.
    original = '<div class="workspace"><canvas id="cv"></canvas></div>'
    anchored = ensure_workspace_anchor(original)
    assert anchored == original.replace('class="workspace"', 'class="workspace" id="workspace"')
    assert ensure_workspace_anchor(anchored) == anchored
    for bad in ('<div></div>', original + original, original + '<span id="workspace"></span>',
                anchored + '<span id="workspace"></span>'):
        try:
            ensure_workspace_anchor(bad)
        except ValueError:
            pass
        else:
            raise AssertionError('Invalid workspace markup accepted')
    app = html.parse(str(DIST / 'blocklab/index.html'))
    assert len(app.xpath('//*[@id="workspace"]')) == 1
    assert app.xpath('//*[@id="workspace"]//canvas[@id="cv"]')
    assert app.xpath('//*[@id="workspace"]//*[@id="wsCmdBar"]')
    home = html.parse(str(DIST / 'index.html'))
    assert home.xpath('//a[contains(@class,"sds-primary-action") and @href=$target]', target=TARGET)
    assert home.xpath('//details[contains(@class,"studio-browse")]//a[@href=$target and normalize-space(.)="Open CAD Workspace"]', target=TARGET)
    assert not home.xpath('//a[@href="/blocklab/#workspace/"]')


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def verify_browser():
    server = ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietHandler, directory=str(DIST)))
    Thread(target=server.serve_forever, daemon=True).start()
    base = f'http://127.0.0.1:{server.server_port}'
    options = webdriver.ChromeOptions()
    if os.environ.get('CHROME_BIN'):
        options.binary_location = os.environ['CHROME_BIN']
    for flag in ('--headless=new', '--no-sandbox', '--disable-dev-shm-usage'):
        options.add_argument(flag)
    try:
        with contextlib.closing(webdriver.Chrome(options=options)) as browser:
            wait = WebDriverWait(browser, 20)
            for width in (1440, 390, 320):
                browser.set_window_size(max(width, 500), 900)
                # Chromium may clamp outer window width. Set the real CSS
                # viewport explicitly, rather than mislabel a wider screenshot.
                browser.execute_cdp_cmd('Emulation.setDeviceMetricsOverride', {
                    'width': width, 'height': 900,
                    'deviceScaleFactor': 1, 'mobile': False,
                })
                browser.get(base + '/')
                assert browser.execute_script('return innerWidth') == width
                cta = browser.find_element(By.CSS_SELECTOR, '.sds-primary-action')
                assert urlsplit(cta.get_attribute('href')).fragment == 'workspace'
                cta.click()
                wait.until(lambda d: 'mode-workspace' in d.find_element(By.TAG_NAME, 'body').get_attribute('class').split())
                assert urlsplit(browser.current_url).path == '/blocklab/'
                assert urlsplit(browser.current_url).fragment == 'workspace'
                assert browser.find_element(By.ID, 'workspace').is_displayed()
                canvas = browser.find_element(By.ID, 'cv')
                # Capture failures too, including collapsed/zero-width canvases.
                browser.save_screenshot(str(OUT / f'workspace-{width}-initial.png'))

                def canvas_ready(d):
                    return d.execute_script("""
                        const c = document.getElementById('cv');
                        const r = c.getBoundingClientRect();
                        return r.width >= 220 && r.height >= 180 &&
                            c.width > 0 && c.height > 0;
                    """)

                wait.until(canvas_ready)
                assert canvas.is_displayed(), f'Invisible canvas at {width}px'
                assert browser.find_element(By.ID, 'wsCmdBar').is_displayed()
                workspace = browser.find_element(By.ID, 'workspace')
                palette = workspace.find_element(By.CSS_SELECTOR, '.palette')
                inspector = workspace.find_element(By.CSS_SELECTOR, '.inspector')
                assert palette.is_displayed() and inspector.is_displayed()
                if width <= 760:
                    assert palette.rect['y'] < canvas.rect['y'] < inspector.rect['y']
                    assert browser.execute_script(
                        'return arguments[0].scrollWidth <= arguments[0].clientWidth + 1',
                        workspace)
                else:
                    assert palette.rect['x'] < canvas.rect['x'] < inspector.rect['x']
                # The export must be reachable, not just present in the DOM.
                export = browser.find_element(By.ID, 'btnHdrSec')
                browser.execute_script("arguments[0].scrollIntoView({block:'nearest',inline:'nearest'})", export)
                assert export.is_displayed() and export.is_enabled()
                assert browser.execute_script("""
                    const r=arguments[0].getBoundingClientRect();
                    const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
                    return arguments[0].contains(hit);
                """, export), f'Export clipped at {width}px'
                toggle = browser.find_element(By.ID, 'sdsLibraryToggle')
                browser.execute_script("arguments[0].scrollIntoView({block:'nearest',inline:'nearest'})", toggle)
                toggle.click()
                wait.until(lambda d: toggle.get_attribute('aria-pressed') == 'true')
                assert not palette.is_displayed()
                wait.until(canvas_ready)
                toggle.click()
                wait.until(lambda d: toggle.get_attribute('aria-pressed') == 'false')
                assert palette.is_displayed()
                wait.until(canvas_ready)
                if width <= 760:
                    browser.execute_script("arguments[0].scrollIntoView({block:'start'})", inspector)
                    assert browser.execute_script("""
                        const r=arguments[0].getBoundingClientRect();
                        return r.top < innerHeight && r.bottom > 0;
                    """, inspector)
                    browser.save_screenshot(str(OUT / f'workspace-{width}-inspector.png'))
                    browser.execute_script('arguments[0].scrollTop = 0', workspace)
                browser.save_screenshot(str(OUT / f'workspace-{width}.png'))
                # Plain BlockLab URL must retain its distinct home workflow.
                browser.get(base + '/blocklab/')
                wait.until(lambda d: d.find_element(By.ID, 'homeScreen').is_displayed())
                assert 'mode-workspace' not in browser.find_element(By.TAG_NAME, 'body').get_attribute('class').split()
                print(f'CAD workspace entry, canvas, command bar, export and distinct home: {width}px')
    finally:
        server.shutdown()


if __name__ == '__main__':
    verify_static()
    if '--static-only' not in sys.argv:
        verify_browser()
    print('CAD entry contract passed.')
