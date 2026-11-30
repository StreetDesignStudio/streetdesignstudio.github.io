"""Exercise exact R5 variant hovers and the restored OM2-2V route in Chrome."""
import json
import os
from pathlib import Path
import re
from urllib.parse import urlsplit

from selenium import webdriver
from selenium.webdriver.common.action_chains import ActionChains
from selenium.webdriver.common.by import By
from selenium.webdriver.support.ui import WebDriverWait

from test_atlas_browser import DIST, serve_build


EVIDENCE = Path('artifacts/unified-map')


def verify(browser, base):
    wait = WebDriverWait(browser, 30)
    previews = json.loads((DIST / 'data/previews.json').read_text())
    plans = json.loads((DIST / 'data/plan-signs.json').read_text())
    index = json.loads((DIST / 'data/signs-index.json').read_text())
    rows = {row['code']: row for row in plans}
    codes = ('R5-2(MOD)(3)', 'R5-2(MOD)(6)')
    EVIDENCE.mkdir(parents=True, exist_ok=True)
    browser.set_window_size(1440, 1000)
    browser.get(base + 'signs/?q=R5')
    wait.until(lambda driver: driver.find_elements(By.ID, 'sign-clear'))

    def card(code):
        return wait.until(lambda driver: next((element for element in driver.find_elements(
            By.CSS_SELECTOR, '.scard[data-code="' + code + '"]') if element.is_displayed()), False))

    def hover(element):
        browser.execute_script("arguments[0].scrollIntoView({block:'center',inline:'center',behavior:'instant'})", element)
        ActionChains(browser).move_to_element(element).perform()

    for code in codes:
        row = rows[code]
        url = row['url']
        assert '#plan-' in url, (code, url)
        exact = previews.get(url)
        assert exact and exact.get('exact') is True, (code, exact)
        source_images = list(dict.fromkeys(art['image'] for art in [*row['art'], *row['faces']]))[:4]
        assert exact['i'] == source_images, (code, exact, source_images)
        base_preview = previews[url.split('#')[0]]['i']
        assert exact['i'] != base_preview, (code, 'Variant reused the complete base-sign preview')

        # A visible base tooltip must disappear when moving onto an unresolved variant.
        hover(card('R5-2'))
        wait.until(lambda driver: driver.find_elements(By.CSS_SELECTOR, '.pv-tip.on img'))
        target = card(code)
        target_url = urlsplit(target.get_attribute('href'))
        assert target_url.path + '#' + target_url.fragment == url
        hover(target)
        if exact['i']:
            def exact_hover(driver):
                actual = [urlsplit(image.get_attribute('src')).path for image in driver.find_elements(By.CSS_SELECTOR, '.pv-tip.on img')]
                return actual == exact['i'] and driver.execute_script("return [...document.querySelectorAll('.pv-tip.on img')].every(image=>image.complete&&image.naturalWidth>0&&image.naturalHeight>0)")
            wait.until(exact_hover, message='Expected the exact source artwork for ' + code)
        else:
            browser.execute_async_script('const done=arguments[0];setTimeout(done,450)')
            assert not browser.find_elements(By.CSS_SELECTOR, '.pv-tip.on, .sref-tip.on'), code
            assert target.find_element(By.CSS_SELECTOR, '.sign-face-status').text.strip(), (code, target.text)
        stem = re.sub('[^a-z0-9]+', '-', code.lower()).strip('-')
        browser.save_screenshot(str(EVIDENCE / ('desktop1440-sign-' + stem + '-hover.png')))

    restored = index['OM2-2V']['url']
    assert restored == '/signs/om2-2v/', restored
    for width in (1440, 390):
        browser.set_window_size(width, 900)
        browser.get(base + 'signs/?q=OM2-2V')
        target = card('OM2-2V')
        image = target.find_element(By.TAG_NAME, 'img')
        wait.until(lambda driver: driver.execute_script('return arguments[0].complete&&arguments[0].naturalWidth>0&&arguments[0].naturalHeight>0', image))
        assert urlsplit(target.get_attribute('href')).path == restored
        browser.execute_script("arguments[0].scrollIntoView({block:'center',behavior:'instant'})", target)
        target.click()
        wait.until(lambda driver: urlsplit(driver.current_url).path == restored)
        assert browser.find_element(By.TAG_NAME, 'h1').text.startswith('OM2-2V')
        wait.until(lambda driver: driver.execute_script("return [...document.querySelectorAll('main img')].some(image=>new URL(image.src).pathname==='/signs/OM2-2V.svg'&&image.complete&&image.naturalWidth>0&&image.naturalHeight>0)"))
        assert browser.execute_script('return document.documentElement.scrollWidth<=innerWidth+1'), width
        browser.save_screenshot(str(EVIDENCE / (str(width) + '-sign-om2-2v.png')))

    browser.get(base + 'search/?q=OM2-2V')
    wait.until(lambda driver: driver.find_elements(By.CSS_SELECTOR, '#standards-results a[href$="/signs/om2-2v/"]'))
    print('Verified exact R5 variant hovers (including no base fallback for source-only variants), loaded OM2-2V artwork, and chart/search reachability at desktop and phone widths.')


if __name__ == '__main__':
    options = webdriver.ChromeOptions()
    for flag in ('--headless=new', '--no-sandbox', '--disable-dev-shm-usage'):
        options.add_argument(flag)
    if os.environ.get('CHROME_BIN'):
        options.binary_location = os.environ['CHROME_BIN']
    with serve_build() as base, webdriver.Chrome(options=options) as browser:
        try:
            verify(browser, base)
        except Exception:
            EVIDENCE.mkdir(parents=True, exist_ok=True)
            browser.save_screenshot(str(EVIDENCE / 'failure-sign-artwork.png'))
            raise
