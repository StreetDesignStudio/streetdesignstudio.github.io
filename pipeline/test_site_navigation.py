"""Check navigation and reference access on phone, desktop and wide desktop."""
import json
import os
from pathlib import Path
from urllib.parse import unquote, urlencode, urlsplit

from selenium import webdriver
from selenium.webdriver.common.by import By
from selenium.webdriver.common.keys import Keys
from selenium.webdriver.support.ui import Select, WebDriverWait

from test_atlas_browser import BASE, DIST, serve_build


SCREENSHOTS = Path(__file__).resolve().parents[1] / "artifacts" / "unified-map"


def capture_review(driver, name):
    """Keep screenshots of existing assertions without changing the test outcome."""
    try:
        SCREENSHOTS.mkdir(parents=True, exist_ok=True)
        driver.save_screenshot(str(SCREENSHOTS / name))
    except Exception as error:
        print("Could not save navigation review screenshot:", name, error)


PAGES = {
    "": "main form select[name=city]",
    "map/": "#atlas-city",
    "transit/omnitrans/": ".operator-book",
    "ca-mutcd/4i/": ".prov",
    "signs/r1-1/": ".sdetail",
    "details/ladot/mpp-531-s-481-0/": "#sheet-1",
    "regions/pasadena/": ".authority-books a",
    "topics/bikeways/": "main",
}


def verify_header(driver, page, scope=None):
    driver.get(page)
    for width in (320, 390, 768, 1440, 1920):
        driver.execute_cdp_cmd("Emulation.setDeviceMetricsOverride", {
            "width": width, "height": 900, "deviceScaleFactor": 1, "mobile": width < 800,
        })
        driver.execute_async_script("document.fonts.ready.then(() => requestAnimationFrame(arguments[0]))")
        overlaps = driver.execute_script("""
            const selectors = ['header .site-title', 'header nav details > summary',
                'header .sss-search-link', 'header .settings-menu > summary', 'button.sl-menu-button'];
            const controls = selectors.map(s => [s, document.querySelector(s)?.getBoundingClientRect()])
                .filter(([,r]) => r && r.width && r.height);
            const failures = [];
            for (let i = 0; i < controls.length; i++) {
                const [name, a] = controls[i];
                for (const [other, b] of controls.slice(i+1)) {
                    if (Math.min(a.right,b.right)-Math.max(a.left,b.left)>1 &&
                        Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1) failures.push([name, other]);
                }
            }
            return failures;
        """)
        assert not overlaps, (width, overlaps)
        if scope:
            label = driver.find_element(By.CSS_SELECTOR, "[data-workspace-name]")
            assert label.text == scope and label.rect["width"] > 20, (width, scope)
        settings = driver.find_element(By.CSS_SELECTOR, "header .settings-menu > summary")
        settings.click()
        bounds = driver.execute_script("""
            const panel=document.querySelector('header .settings-menu .nav-dropdown');
            const p=panel.getBoundingClientRect();
            const failures=[];
            if(p.left<0 || p.right>innerWidth+1 || p.bottom>innerHeight+1) failures.push(['panel',p.toJSON()]);
            for(const select of panel.querySelectorAll('select')){
                const r=select.getBoundingClientRect();
                if(r.left<p.left || r.right>p.right || select.scrollWidth>select.clientWidth+1)
                    failures.push([select.id||select.dataset.pref,r.toJSON()]);
            }
            return failures;
        """)
        assert not bounds, (width, scope, bounds)
        if width in (320, 390, 1440):
            device = "mobile" if width < 800 else "desktop"
            mode = scope.lower().replace(" ", "-") if scope else "global"
            capture_review(driver, f"{device}{width}-settings-{mode}.png")
        settings.send_keys(Keys.ESCAPE)


def verify_layout(driver, base):
    wait = WebDriverWait(driver, 10)
    for width, height in ((1440, 900), (1920, 1080), (390, 844)):
        driver.execute_cdp_cmd("Emulation.setDeviceMetricsOverride", {
            "width": width, "height": height, "deviceScaleFactor": 1, "mobile": width < 500,
        })
        for route, selector in PAGES.items():
            driver.get(base + route)
            wait.until(lambda d: d.find_elements(By.CSS_SELECTOR, selector), f"Missing reference on {route}")
            driver.execute_async_script("document.fonts.ready.then(arguments[0])")
            actual_width = driver.execute_script("return document.documentElement.scrollWidth")
            assert actual_width <= width + 1, (route, width, actual_width)
            headings = driver.find_elements(By.TAG_NAME, "h1")
            assert len(headings) == 1 and headings[0].is_displayed(), (route, width)
            assert urlsplit(driver.current_url).path == urlsplit(base + route).path


def verify_sign_routes(driver, base):
    wait = WebDriverWait(driver, 10)
    driver.get(base + "signs/")
    driver.find_element(By.CSS_SELECTOR, "#sign-filter-options > summary").click()
    origin = Select(driver.find_element(By.ID, "sorigin"))
    assert {"cad", "plan", "mod"} <= {item.get_attribute("value") for item in origin.options}
    origin.select_by_value("mod")
    driver.find_element(By.ID, "sq").send_keys("R10-15")
    modified_url = base + "signs/r10-15/#plan-r10-15-mod"
    modified = wait.until(lambda d: next((a for a in d.find_elements(By.CSS_SELECTOR, ".scard:not([hidden])")
                                         if a.get_attribute("href") == modified_url and a.is_displayed()), False))
    modified.click()
    wait.until(lambda d: d.current_url == modified_url)
    assert "MOD" in driver.find_element(By.ID, "plan-r10-15-mod").text.upper()
    face = driver.find_element(By.CSS_SELECTOR, 'figure img[src$="/plan-examples/sign-8.webp"]')
    driver.execute_script("arguments[0].scrollIntoView({block:'center',behavior:'instant'})", face)
    wait.until(lambda d: face.get_property("naturalWidth") > 0)
    downloads = driver.find_elements(By.CSS_SELECTOR, 'main .cad-local a[download]')
    assert any('MOD' in unquote(link.get_attribute('href')).upper() for link in downloads), modified_url
    driver.back()
    wait.until(lambda d: urlsplit(d.current_url).path == urlsplit(base + "signs/").path)
    assert Select(driver.find_element(By.ID, "sorigin")).first_selected_option.get_attribute("value") == "mod"
    assert driver.find_element(By.ID, "sq").get_property("value") == "R10-15"

    cases = [
        ("R10-15", "signs/r10-15/"),
        ("R10-15(MOD)", "signs/r10-15/#plan-r10-15-mod"),
        ("OM4-3(CA)", "signs/plan-om4-3ca/"),
    ]
    for query, path in cases:
        driver.get(base + "search/?" + urlencode({"q": query}))
        first = wait.until(lambda d: d.find_elements(By.CSS_SELECTOR, "#standards-results li a") or False)[0]
        assert first.get_attribute("href") == base + path, (query, first.text, first.get_attribute("href"))
        first.click()
        wait.until(lambda d: d.current_url == base + path)
        if "#" in path:
            assert driver.find_element(By.ID, path.split("#")[1]).is_displayed()
        else:
            assert driver.find_element(By.TAG_NAME, "h1").is_displayed()


def verify_menus(driver, base):
    wait = WebDriverWait(driver, 10)
    driver.get(base + "ca-mutcd/4i/")
    assert len(driver.find_elements(By.CSS_SELECTOR, 'main nav[aria-label="Breadcrumb"]')) == 1
    navigate = driver.find_element(By.CSS_SELECTOR, "main details.page-navigation > summary")
    navigate.send_keys(Keys.ENTER)
    next_page = driver.find_element(By.CSS_SELECTOR, "main .page-navigation a[rel=next]").get_attribute("href")
    navigate.send_keys(Keys.ENTER)
    footer_next = driver.find_element(By.CSS_SELECTOR, "main footer a[rel=next]")
    assert footer_next.get_attribute("href") == next_page
    footer_next.send_keys(Keys.ENTER)
    wait.until(lambda d: d.current_url == next_page)
    browse = driver.find_element(By.CSS_SELECTOR, "header nav details > summary")
    driver.find_element(By.CSS_SELECTOR, "header .site-title").send_keys(Keys.TAB)
    assert driver.switch_to.active_element == browse
    browse.send_keys(Keys.TAB)
    search = driver.switch_to.active_element
    assert search.get_attribute("aria-label") == "Search all standards"
    search.send_keys(Keys.TAB)
    assert driver.switch_to.active_element == driver.find_element(By.CSS_SELECTOR, "header .settings-menu > summary")
    browse.send_keys(Keys.ENTER)
    catalog = wait.until(lambda d: next((a for a in d.find_elements(By.CSS_SELECTOR, "header nav details a")
                                        if a.get_attribute("href") == base + "signs/" and a.is_displayed()), False))
    box = catalog.rect
    assert 0 <= box["x"] and box["x"] + box["width"] <= 391, box
    catalog.send_keys(Keys.ENTER)
    wait.until(lambda d: d.current_url == base + "signs/")
    settings = driver.find_element(By.CSS_SELECTOR, "header .settings-menu > summary")
    settings.send_keys(Keys.ENTER)
    preference = driver.find_element(By.CSS_SELECTOR, 'header select[data-pref="width"]')
    Select(preference).select_by_value("wide")
    driver.refresh()
    wait.until(lambda d: d.find_element(By.TAG_NAME, "html").get_attribute("data-readerwidth") == "wide")
    driver.find_element(By.CSS_SELECTOR, "header .settings-menu > summary").send_keys(Keys.ENTER)
    Select(driver.find_element(By.CSS_SELECTOR, 'header select[data-pref="width"]')).select_by_value("auto")
    Select(driver.find_element(By.ID, "agency-mode")).select_by_value("pasadena")
    wait.until(lambda d: urlsplit(d.current_url).path == urlsplit(base + "regions/pasadena/").path)
    assert "Pasadena" in driver.find_element(By.CSS_SELECTOR, "[data-workspace-name]").text


def verify_cad_faces(driver, base):
    records = {r["key"]: r for r in json.loads((DIST / "data/plan-signs.json").read_text())}
    wait = WebDriverWait(driver, 10)
    for key in ("R61-19CA-MOD-LEFT", "R61-19CA-MOD-RIGHT", "R61-34CA-MOD", "W16-MOD"):
        record = records[key]
        assert record["art"], f"Missing verified CAD face for {key}"
        driver.get(base + record["url"].removeprefix(BASE))
        image = driver.find_element(By.CSS_SELECTOR, f'figure img[src$="{record["art"][0]["image"]}"]')
        driver.execute_script("arguments[0].scrollIntoView({block:'center',behavior:'instant'})", image)
        wait.until(lambda d: image.get_property("naturalWidth") > 0, f"CAD face failed to render for {key}")
        assert image.is_displayed()
        caption = image.find_element(By.XPATH, "ancestor::figure/figcaption")
        assert caption.text.strip() and "MOD" in caption.text.upper(), (key, caption.text)


def verify_reading_preferences(driver, base):
    """Exercise the visible controls and measure their effects, not just saved attributes."""
    wait = WebDriverWait(driver, 10)

    def settings():
        menu = driver.find_element(By.CSS_SELECTOR, "header .settings-menu")
        if not menu.get_property("open"):
            menu.find_element(By.TAG_NAME, "summary").click()
        return menu

    def choose(key, value):
        Select(settings().find_element(By.CSS_SELECTOR, f'select[data-pref="{key}"]')).select_by_value(value)
        wait.until(lambda d: d.find_element(By.TAG_NAME, "html").get_attribute("data-reader" + key) == value)
        driver.execute_async_script("requestAnimationFrame(() => requestAnimationFrame(arguments[0]))")

    def width():
        return driver.execute_script("return document.querySelector('.main-pane .sl-container').getBoundingClientRect().width")

    driver.execute_cdp_cmd("Emulation.setDeviceMetricsOverride", {
        "width": 1920, "height": 1080, "deviceScaleFactor": 1, "mobile": False,
    })
    driver.get(base + "details/ladot/mpp-531-s-481-0/")
    choose("panels", "focus")
    assert not any(item.is_displayed() for item in driver.find_elements(By.CSS_SELECTOR,
        ".sidebar,.right-sidebar-container,mobile-starlight-toc,button.sl-menu-button"))
    choose("width", "narrow")
    narrow = width()
    choose("width", "wide")
    wide = width()
    assert wide > narrow + 150, (narrow, wide)
    choose("scale", "75")
    settings().find_element(By.TAG_NAME, "summary").send_keys(Keys.ESCAPE)
    scan = driver.find_element(By.CSS_SELECTOR, ".sheet-frame:not([hidden]) img.sized-scan")
    driver.execute_script("arguments[0].scrollIntoView({block:'center',behavior:'instant'})", scan)
    wait.until(lambda d: scan.get_property("naturalWidth") > 0)
    smaller = scan.rect["width"]
    choose("scale", "125")
    wait.until(lambda d: scan.rect["width"] > smaller * 1.5)
    assert driver.execute_script("return document.documentElement.scrollWidth") <= 1921
    capture_review(driver, "desktop1920-reading-wide-focus-125.png")
    settings().find_element(By.TAG_NAME, "summary").send_keys(Keys.ESCAPE)
    slider = driver.find_element(By.CSS_SELECTOR, '.sheet-controls .reader-size input[type="range"]')
    slider.send_keys(Keys.HOME)
    wait.until(lambda d: d.find_element(By.TAG_NAME, "html").get_attribute("data-readerscale") == "10")
    assert Select(settings().find_element(By.CSS_SELECTOR, '[data-pref="scale"]')).first_selected_option.text == "10% width"
    driver.refresh()
    wait.until(lambda d: d.find_element(By.TAG_NAME, "html").get_attribute("data-readerscale") == "10")
    assert driver.find_element(By.TAG_NAME, "html").get_attribute("data-readerwidth") == "wide"
    assert driver.find_element(By.TAG_NAME, "html").get_attribute("data-readerpanels") == "focus"
    settings().find_element(By.CSS_SELECTOR, "[data-reset-view]").click()
    assert driver.execute_script("return window.SSSDisplay.getState()") == {
        "width": "auto", "panels": "focus", "grid": "auto", "scale": "fit",
    }
    assert driver.find_element(By.CSS_SELECTOR, '.sheet-controls button[aria-pressed="true"]').text == "Fit page"
    assert not any(item.is_displayed() for item in driver.find_elements(By.CSS_SELECTOR,
        ".sidebar,.right-sidebar-container,mobile-starlight-toc,button.sl-menu-button"))
    capture_review(driver, "desktop1920-reading-reset.png")
    choose("panels", "auto")
    assert driver.find_element(By.CSS_SELECTOR, ".sidebar").is_displayed()
    choose("panels", "focus")

    driver.execute_cdp_cmd("Emulation.setDeviceMetricsOverride", {
        "width": 390, "height": 844, "deviceScaleFactor": 1, "mobile": True,
    })
    driver.get(base + "signs/")
    grid = driver.find_element(By.CSS_SELECTOR, ".sgrid")
    for columns in ("1", "2", "3"):
        choose("grid", columns)
        actual = driver.execute_script("return getComputedStyle(arguments[0]).gridTemplateColumns.split(' ').length", grid)
        assert actual == int(columns), (columns, actual)
        assert driver.execute_script("return document.documentElement.scrollWidth") <= 391
    capture_review(driver, "mobile390-reading-three-columns.png")
    choose("panels", "focus")
    assert not any(item.is_displayed() for item in driver.find_elements(By.CSS_SELECTOR,
        "mobile-starlight-toc,button.sl-menu-button"))
    settings().find_element(By.CSS_SELECTOR, "[data-reset-view]").click()
    assert driver.find_element(By.TAG_NAME, "html").get_attribute("data-readergrid") == "auto"
    assert driver.find_element(By.TAG_NAME, "html").get_attribute("data-readerpanels") == "focus"
    capture_review(driver, "mobile390-reading-reset.png")


def verify_agency_exit(driver, base):
    wait = WebDriverWait(driver, 10)
    driver.find_element(By.CSS_SELECTOR, "header .settings-menu > summary").click()
    exit_button = driver.find_element(By.CSS_SELECTOR, "[data-exit-agency]")
    assert exit_button.text == "Exit Pasadena Mode"
    driver.find_element(By.CSS_SELECTOR, "[data-reset-view]").click()
    assert driver.execute_script("return localStorage.getItem('standards-agency')") == "pasadena"
    exit_button.click()
    wait.until(lambda d: urlsplit(d.current_url).path == urlsplit(base).path)
    assert not driver.find_element(By.TAG_NAME, "html").get_attribute("data-agency-mode")
    assert driver.execute_script("return localStorage.getItem('standards-agency')") is None
    driver.get(base + "regions/pasadena/?agency=pasadena")
    wait.until(lambda d: d.find_element(By.TAG_NAME, "html").get_attribute("data-agency-mode") == "pasadena")
    driver.find_element(By.CSS_SELECTOR, "header [data-global-home]").click()
    wait.until(lambda d: d.current_url == base)
    assert driver.execute_script("return localStorage.getItem('standards-agency')") is None
    assert driver.find_element(By.CSS_SELECTOR, ".studio-home").is_displayed()


def verify_inline_figures(driver, base):
    """A bookmarked hidden case must open, remain usable on phones and retain focus."""
    manifest = json.loads((DIST / 'data/design-illustrations.json').read_text())
    row = next(r for r in manifest['images'] if r['id'] == 'detail-a-school-sidewalk-needs-group-space')
    wait = WebDriverWait(driver, 15)
    for width, height in ((1440, 900), (390, 844)):
        driver.execute_cdp_cmd('Emulation.setDeviceMetricsOverride', {
            'width': width, 'height': height, 'deviceScaleFactor': 1, 'mobile': width < 500,
        })
        driver.get(base + row['context_url'].lstrip('/'))
        dialog = wait.until(lambda d: next((el for el in d.find_elements(By.CSS_SELECTOR,
            'dialog.studio-visual-dialog[open]') if el.is_displayed()), False))
        image = dialog.find_element(By.CSS_SELECTOR, '.studio-visual-dialog-stage img')
        wait.until(lambda d: image.get_property('naturalWidth') == row['width'])
        assert dialog.find_element(By.TAG_NAME, 'h2').text == row['title']
        figure = driver.find_element(By.ID, 'illustration-' + row['id'])
        assert not figure.get_property('hidden'), 'Bookmarked alternative remains hidden'
        assert driver.execute_script('return document.documentElement.scrollWidth') <= width + 1
        assert dialog.rect['width'] <= width
        capture_review(driver, f'figure-bookmark-{width}.png')
        dialog.find_element(By.CSS_SELECTOR, '[data-action="next"]').click()
        wait.until(lambda d: dialog.find_element(By.TAG_NAME, 'h2').text != row['title'])
        selected = urlsplit(driver.current_url).fragment
        dialog.find_element(By.CSS_SELECTOR, '[data-action="zoom"]').click()
        assert dialog.find_element(By.CSS_SELECTOR, '.studio-visual-dialog-stage').get_attribute('data-zoom') == 'true'
        assert driver.execute_script('return document.documentElement.scrollWidth') <= width + 1
        dialog.find_element(By.CSS_SELECTOR, '[data-action="close"]').click()
        wait.until(lambda d: not dialog.is_displayed())
        assert driver.switch_to.active_element.is_displayed()
        assert urlsplit(driver.current_url).fragment == selected
    # The publication reader fetches and inserts source pages after JS startup.
    # Those comparisons must initialize too, without a stack of all cases.
    street = next(r for r in manifest['images'] if r['id'] == 'guidance-street-entry-clear-route')
    anchor = street['source_placements'][0]['anchor']
    driver.get(base + 'ladot/complete-streets/#' + anchor)
    picker = wait.until(lambda d: next((el for el in d.find_elements(By.CSS_SELECTOR,
        '.publication-window [data-illustration-select]') if el.is_displayed()), False))
    group = picker.find_element(By.XPATH, 'ancestor::div[@data-illustration-group][1]')
    assert len([f for f in group.find_elements(By.CSS_SELECTOR, '[data-illustration-id]') if f.is_displayed()]) == 1
    choice = Select(picker).options[-1].get_attribute('value')
    Select(picker).select_by_value(choice)
    active = group.find_element(By.CSS_SELECTOR, '[data-illustration-id="' + choice + '"]')
    assert active.is_displayed()
    assert not active.find_elements(By.CSS_SELECTOR, '.reference-actions'), 'Duplicate publisher figure toolbar'
    # Force the reader page to arrive after the image manifest. The bookmarked
    # alternative must then join its comparison, including Next and close focus.
    source_path = street['source_placements'][0]['page']
    delay = driver.execute_cdp_cmd('Page.addScriptToEvaluateOnNewDocument', {'source': '''
        const originalFetch = window.fetch;
        window.fetch = (input, ...args) => {
            const path = new URL(typeof input === 'string' ? input : input.url, location.href).pathname;
            if (path === ''' + json.dumps(source_path) + ''') {
                return new Promise(resolve => setTimeout(resolve, 1000)).then(() => originalFetch(input, ...args));
            }
            return originalFetch(input, ...args);
        };
    '''})['identifier']
    try:
        for fragment in (anchor, 'illustration-' + choice):
            driver.get(base + 'ladot/complete-streets/?' + urlencode({'image': choice}) + '#' + fragment)
            dialog = wait.until(lambda d: next((el for el in d.find_elements(By.CSS_SELECTOR,
                'dialog.studio-visual-dialog[open]') if el.is_displayed()), False))
            active = wait.until(lambda d: next((el for el in d.find_elements(By.CSS_SELECTOR,
                '.publication-window [data-illustration-id="' + choice + '"]') if el.is_displayed()), False))
            group = active.find_element(By.XPATH, 'ancestor::div[@data-illustration-group][1]')
            assert group.find_element(By.CSS_SELECTOR, '[data-illustration-select]').get_attribute('value') == choice
            wait.until(lambda d: dialog.find_element(By.CSS_SELECTOR, '[data-action="next"]').is_enabled())
            assert urlsplit(driver.current_url).fragment == anchor, 'Image bookmark lost the reader page'
            dialog.find_element(By.CSS_SELECTOR, '[data-action="next"]').click()
            shown_id = driver.execute_script('return new URL(location.href).searchParams.get("image")')
            assert shown_id != choice
            dialog.find_element(By.CSS_SELECTOR, '[data-action="close"]').click()
            wait.until(lambda d: not dialog.is_displayed())
            assert urlsplit(driver.current_url).fragment == anchor
            wait.until(lambda d: d.switch_to.active_element.get_attribute('data-illustration-open') == shown_id)
            assert group.find_element(By.CSS_SELECTOR, '[data-illustration-id="' + shown_id + '"]').is_displayed()
    finally:
        driver.execute_cdp_cmd('Page.removeScriptToEvaluateOnNewDocument', {'identifier': delay})
    driver.get(base + 'illustrations/?' + urlencode({'image': row['id']}))
    wait.until(lambda d: urlsplit(d.current_url).path == urlsplit(base + row['context_url'].lstrip('/')).path)
    wait.until(lambda d: d.find_elements(By.CSS_SELECTOR, 'dialog.studio-visual-dialog[open]'))




def verify_technical_figure_scale(driver, base):
    """Rendered-size regression: engineering labels must not live in 96px thumbnails."""
    from selenium.webdriver.support.ui import WebDriverWait
    wait = WebDriverWait(driver, 12)
    measured = []
    for width, height in ((1920, 1080), (1440, 900), (390, 844)):
        driver.execute_cdp_cmd("Emulation.setDeviceMetricsOverride", {
            "width": width, "height": height, "deviceScaleFactor": 1,
            "mobile": width < 500,
        })
        driver.get(base + "ca-mutcd/3b/")
        figure = driver.find_element(By.CSS_SELECTOR, ".mfig-inline.multi .mfig img")
        driver.execute_script("""
            let el=arguments[0];while(el){if(el.tagName==='DETAILS')el.open=true;el=el.parentElement;}
        """, figure)
        wait.until(lambda d: figure.rect["width"] > 0)
        px = figure.rect["width"]
        assert px >= (390 if width >= 1440 else 200), (
            "MUTCD figure too small at reader scale", width, px)
        assert driver.execute_script("return document.documentElement.scrollWidth") <= width + 1, (
            "MUTCD horizontal overflow", width)
        measured.append(("MUTCD Figure 3B-1", width, round(px)))

        driver.get(base + "bulletins/lane-widths/")
        table = driver.find_element(By.CSS_SELECTOR, ".sds-lane-table-scroll")
        assert table.is_displayed(), "Lane-width table has no independent scroll viewport"
        diagram = table.find_element(By.CSS_SELECTOR, "figure.row-diagram img")
        driver.execute_script("arguments[0].scrollIntoView({block:'center',behavior:'instant'})", diagram)
        wait.until(lambda d: diagram.get_property("naturalWidth") > 900)
        px = diagram.rect["width"]
        assert px >= 220, ("Lane comparison source diagram too small", width, px)
        assert "/thumbs/" not in diagram.get_attribute("src"), "Table displays a low-resolution thumbnail"
        assert driver.execute_script("return document.documentElement.scrollWidth") <= width + 1, (
            "Lane comparison horizontal overflow", width)
        measured.append(("Lane-width source diagram", width, round(px)))

    print("Readable-figure geometry samples:", measured)
    capture_review(driver, "figure-scale-mobile390-lane-table.png")

if __name__ == "__main__":
    options = webdriver.ChromeOptions()
    for flag in ("--headless=new", "--no-sandbox", "--disable-dev-shm-usage"):
        options.add_argument(flag)
    if os.environ.get("CHROME_BIN"):
        options.binary_location = os.environ["CHROME_BIN"]
    with serve_build() as origin, webdriver.Chrome(options=options) as browser:
        verify_header(browser, origin + "ca-mutcd/4i/")
        verify_layout(browser, origin)
        verify_sign_routes(browser, origin)
        verify_cad_faces(browser, origin)
        verify_reading_preferences(browser, origin)
        verify_menus(browser, origin)
        verify_header(browser, origin + "details/pasadena/pasadena-std-plans-s-709/", "Pasadena")
        verify_agency_exit(browser, origin)
        verify_inline_figures(browser, origin)
        verify_technical_figure_scale(browser, origin)
    print("Verified navigation, bounded settings, reading preferences and agency exit at phone, tablet and desktop widths.")
