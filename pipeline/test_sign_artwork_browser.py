"""Exercise grouped R5 choices, exact variant previews and the OM2-2V route."""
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
    options = json.loads((DIST / 'data/sign-block-options.json').read_text())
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
        # Centering consecutive search links can leave the pointer stationary
        # over the next link while the scroll handler clears its preview. Leave
        # the links first, settle that scroll, then enter with a real pointer move.
        away = ActionChains(browser)
        away.w3c_actions.pointer_action.move_to_location(0, 0)
        away.perform()
        browser.execute_script("arguments[0].scrollIntoView({block:'center',inline:'center',behavior:'instant'})", element)
        browser.execute_async_script('const done=arguments[0];requestAnimationFrame(()=>requestAnimationFrame(()=>done()))')
        ActionChains(browser).move_to_element(element).perform()

    # Plan spellings now resolve to one canonical tile. Its native drawings
    # remain selectable; source-only designations remain searchable aliases.
    canonical = card('R5-2')
    assert len(browser.find_elements(By.CSS_SELECTOR, '.scard[href^="/signs/r5-2/"]')) == 1
    assert urlsplit(canonical.get_attribute('href')).path == '/signs/r5-2/'
    assert not urlsplit(canonical.get_attribute('href')).fragment
    variants = [row for row in plans if row['url'].startswith('/signs/r5-2/#plan-')]
    aliases = set(canonical.get_attribute('data-aliases').split('|'))
    assert {row['code'] for row in variants} <= aliases, aliases
    for row in variants:
        assert not browser.find_elements(By.CSS_SELECTOR, '.scard[data-code="' + row['code'] + '"]'), row['code']
    # Related official restrictions are separate signs, not R5-2 plan variants.
    card('R5-2aP')
    card('R5-2b')
    tile = canonical.find_element(By.XPATH, '..')
    choices = tile.find_elements(By.CSS_SELECTOR, 'input[data-cart-select]')
    expected = {row['id'] for row in options if row['signUrl'].split('#')[0] == '/signs/r5-2/'}
    assert len(expected) == 7, expected  # Issued base sign plus six native variants.
    assert len(choices) == len(expected), [choice.get_attribute('data-cart-select') for choice in choices]
    assert {choice.get_attribute('data-cart-select') for choice in choices} == expected
    # Since 171c15a2 the card shows its main drawing and opens a chooser for the
    # rest; the six native variants stay in the tile as hidden choices.
    assert len(tile.find_elements(By.CSS_SELECTOR, '.sign-choice[hidden] input[data-cart-select]')) == 6
    assert len(tile.find_elements(By.CSS_SELECTOR, '.sign-choice:not([hidden]) input[data-cart-select]')) == 1
    query = browser.find_element(By.ID, 'sq')
    query.clear()
    query.send_keys('R5-2')
    designs = tile.find_element(By.CSS_SELECTOR, '.sign-meta .designs')
    wait.until(lambda driver: designs.is_displayed())
    assert designs.text.strip() == '7 options', designs.text
    browser.execute_script("arguments[0].scrollIntoView({block:'center',behavior:'instant'})", designs)
    designs.click()
    wait.until(lambda driver: driver.find_elements(By.CSS_SELECTOR, 'dialog.sign-chooser[open] .choice-btn'))
    assert len(browser.find_elements(By.CSS_SELECTOR, 'dialog.sign-chooser[open] .choice-btn')) == len(expected)
    browser.find_element(By.CSS_SELECTOR, 'dialog.sign-chooser .choice-close').click()
    wait.until(lambda driver: not driver.find_elements(By.CSS_SELECTOR, 'dialog.sign-chooser[open]'))
    for row in variants:
        query = browser.find_element(By.ID, 'sq')
        query.clear()
        query.send_keys(row['code'])
        wait.until(lambda driver: driver.execute_script(
            "return [...document.querySelectorAll('.scard:not([hidden])')].map(card=>card.dataset.code)"
        ) == ['R5-2'], message='Expected one canonical chart result for ' + row['code'])
    browser.save_screenshot(str(EVIDENCE / 'desktop1440-sign-r5-2-grouped-variants.png'))

    # Exact plan links still appear in site search even though the chart groups
    # their tiles. Use those real links to retain the artwork/fallback checks.
    browser.get(base + 'search/?q=R5&source=Signs')
    wait.until(lambda driver: driver.find_elements(By.CSS_SELECTOR, '#standards-results a'))
    required_urls = ['/signs/r5-2/', *(rows[code]['url'] for code in codes)]
    def result_links(url):
        return browser.find_elements(By.CSS_SELECTOR, '#standards-results a[href$="' + url + '"]')
    def settled(driver):
        # Results stream in (lexical first, then semantic); wait for the links
        # or for the next-page control before concluding anything is missing.
        more = driver.find_elements(By.ID, 'standards-more')
        return all(result_links(url) for url in required_urls) or (more and more[0].is_displayed())
    while not all(result_links(url) for url in required_urls):
        WebDriverWait(browser, 30).until(settled)
        if all(result_links(url) for url in required_urls):
            break
        more = browser.find_element(By.ID, 'standards-more')
        assert more.is_displayed(), ('Missing exact R5 search links', required_urls)
        before = len(browser.find_elements(By.CSS_SELECTOR, '#standards-results a'))
        more.click()
        wait.until(lambda driver: len(driver.find_elements(By.CSS_SELECTOR, '#standards-results a')) > before or not more.is_displayed())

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
        hover(result_links('/signs/r5-2/')[0])
        wait.until(lambda driver: driver.find_elements(By.CSS_SELECTOR, '.pv-tip.on img'))
        target = result_links(url)[0]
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
        stem = re.sub('[^a-z0-9]+', '-', code.lower()).strip('-')
        browser.save_screenshot(str(EVIDENCE / ('desktop1440-sign-' + stem + '-hover.png')))

    for code in codes:
        url = rows[code]['url']
        if previews[url]['i']:
            continue
        browser.get(base + url.lstrip('/'))
        heading = wait.until(lambda driver: driver.find_element(By.ID, urlsplit(url).fragment))
        versions = browser.find_element(By.ID, 'plan-versions')
        if not versions.get_attribute('open'):
            versions.find_element(By.TAG_NAME, 'summary').click()
        status = heading.find_element(By.XPATH, 'following-sibling::*[1][self::p[@class="sign-face-status"]]')
        assert status.is_displayed() and status.text.strip(), (code, status.text)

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
    print('Verified one R5-2 chart card with six native variants and searchable aliases, exact variant hovers (including no base fallback for source-only variants), loaded OM2-2V artwork, and chart/search reachability at desktop and phone widths.')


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
            try:
                state = browser.execute_script("""return {
                    page:location.href,
                    hovered:[...document.querySelectorAll('a:hover')].map(a=>({href:a.href,text:a.textContent})),
                    previews:[...document.querySelectorAll('.pv-tip')].map(t=>({className:t.className,
                      text:t.textContent,images:[...t.querySelectorAll('img')].map(i=>({src:i.src,complete:i.complete,width:i.naturalWidth,height:i.naturalHeight}))})),
                    openDialogs:document.querySelectorAll('dialog[open],.sss-lb.open').length
                }""")
                (EVIDENCE / 'failure-sign-artwork.json').write_text(json.dumps(state, indent=2))
            except Exception:
                pass
            raise
