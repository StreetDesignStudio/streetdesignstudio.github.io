"""Behavioral regression checks for the native, shared-canvas street map.

Uses the repository's existing Selenium/Chrome harness. No paid provider is
allowed. The tests assert user-visible navigation, attribution and URL behavior,
not Leaflet SVG paths or a particular polygon DOM implementation.
"""
import json
import os
import base64
import math
from collections import Counter
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from selenium import webdriver
from selenium.webdriver.common.by import By
from selenium.webdriver.common.keys import Keys
from selenium.webdriver.support.ui import Select, WebDriverWait

from test_atlas_browser import BASE, DIST, CITY_COUNTS, PASADENA, ANAHEIM, HOLTVILLE, serve_build


PAID_PROVIDER_BLOCKS = [
    "*maps.googleapis.com/*", "*maps.gstatic.com/*", "*tile.googleapis.com/*",
    "*places.googleapis.com/*", "*streetviewpixels-pa.googleapis.com/*",
    "*maps.google.com/maps/api/*",
]
SCREENSHOTS = Path(__file__).resolve().parents[1] / "artifacts" / "unified-map"


def capture(browser, name):
    """Save review evidence from this existing CI browser; never start another runtime."""
    SCREENSHOTS.mkdir(parents=True, exist_ok=True)
    browser.execute_async_script("""
      window.scrollTo(0,0);
      const done=arguments[0],map=window.SSSMap?.map;
      const settled=new Promise(resolve=>{
        if(!map||map.loaded())return resolve();
        const finish=()=>{map.off('idle',finish);clearTimeout(timer);resolve();};
        const timer=setTimeout(finish,5000);map.once('idle',finish);
      });
      Promise.all([document.fonts.ready,settled]).then(()=>requestAnimationFrame(()=>requestAnimationFrame(done)));
    """)
    size = browser.execute_cdp_cmd("Page.getLayoutMetrics", {}).get("cssContentSize")
    if size:
        result = browser.execute_cdp_cmd("Page.captureScreenshot", {
            "format": "png", "captureBeyondViewport": True,
            "clip": {"x": 0, "y": 0, "width": math.ceil(size["width"]),
                     "height": min(6000, math.ceil(size["height"])), "scale": 1},
        })
        (SCREENSHOTS / name).write_bytes(base64.b64decode(result["data"]))
    else:
        browser.save_screenshot(str(SCREENSHOTS / name))


def choices(browser, name):
    return set(browser.execute_script(
        "return Array.from(document.getElementById(arguments[0])?.options||[],o=>o.value).filter(Boolean)",
        "atlas-" + name,
    ))


def query(browser, field):
    return parse_qs(urlsplit(browser.current_url).query).get(field, [None])[0]


def city_result(browser, city, route):
    return WebDriverWait(browser, 45).until(lambda d:
        d.execute_script("const root=document.querySelector('[data-unified-map]');return !!window.SSSMap?.ready && !!root && !root.inert")
        and Select(d.find_element(By.ID, "atlas-city")).first_selected_option.get_attribute("value") == city
        and any(urlsplit(link.get_attribute("href")).path == BASE + route
                for link in d.find_elements(By.CSS_SELECTOR, "#atlas-context a")))


def open_layer_section(browser, text):
    browser.execute_script("""
        if(document.getElementById('panel').classList.contains('folded'))document.getElementById('fold').click();
        for(const details of document.querySelectorAll('.unified-map details.sec'))
          if(details.querySelector('summary')?.textContent.includes(arguments[0])) details.open=true;
    """, text)


def run(browser, base):
    wait = WebDriverWait(browser, 45)
    places = json.loads((DIST / "api/v2/places.json").read_text())
    cities = [p for p in places if p["kind"] == "city"]
    assert Counter(p["county"] for p in cities) == CITY_COUNTS
    browser.execute_cdp_cmd("Network.enable", {})
    browser.execute_cdp_cmd("Network.setBlockedURLs", {"urls": PAID_PROVIDER_BLOCKS})
    browser.set_window_size(1600, 1000)
    browser.get(base + "map/")
    wait.until(lambda d: d.execute_script("return !!window.SSSMap"))
    assert browser.execute_script("return window.SSSMap.ready || document.querySelector('[data-unified-map]').inert")
    wait.until(lambda d: d.execute_script("return window.SSSMap?.ready === true"))
    assert browser.execute_script("const root=document.querySelector('[data-unified-map]');return !root.inert && root.getAttribute('aria-busy')==='false'")
    assert choices(browser, "city") == {p["id"] for p in cities}
    assert choices(browser, "county") == set(CITY_COUNTS)
    assert len(browser.find_elements(By.CSS_SELECTOR, "#atlas-map canvas.maplibregl-canvas")) == 1
    assert not browser.find_elements(By.CSS_SELECTOR, ".unified-map iframe, .leaflet-container")
    assert len(browser.find_elements(By.TAG_NAME, "h1")) == 1
    assert Select(browser.find_element(By.ID, "atlas-basemap")).first_selected_option.get_attribute("value") == "local"
    assert not browser.execute_script("return Object.keys(window.SSSMap.map.getStyle().sources).some(k=>k.startsWith('sss-base-'))")
    assert not browser.find_element(By.ID, "atlas-stops").is_selected()
    assert not browser.find_element(By.ID, "atlas-highways").is_selected()
    assert not browser.find_elements(By.CSS_SELECTOR, '[data-layer="signals"]')
    assert not browser.find_elements(By.CSS_SELECTOR, '#sign-chips, #sign-code, #sign-filter-form, #ramp-photos')
    assert not browser.execute_script("return window.SSSMap.controllers.signs")
    resources = browser.execute_script("return performance.getEntriesByType('resource').map(x=>x.name)")
    assert not any(any(path in url for path in ("/map/inventory.js", "/map/inventory-config.js", "/map-icons/", "/data/base/agency.", "/data/base/fp.geojson", "mapillary.com")) for url in resources), resources
    assert not any(any(host in url for host in ("maps.googleapis.com", "tile.googleapis.com", "places.googleapis.com", "maps.gstatic.com")) for url in resources)
    reference_manifest = json.loads((DIST / "data/basemap-layers.json").read_text())
    published = {row["id"] for row in reference_manifest["layers"] if row.get("tiles") and row.get("status") != "download-only"}
    expected_defaults = set(reference_manifest.get("defaultLayers", [])) & published
    assert set(browser.execute_script("return window.SSSMap.controllers.references.getState()")) == expected_defaults
    browser.get(base + "map/?r=none")
    wait.until(lambda d: d.execute_script("return window.SSSMap?.ready"))
    assert browser.execute_script("return window.SSSMap.controllers.references.getState()") == []
    browser.execute_script("history.pushState(null,'',location.pathname);dispatchEvent(new PopStateEvent('popstate'))")
    assert set(browser.execute_script("return window.SSSMap.controllers.references.getState()")) == expected_defaults
    browser.back()
    wait.until(lambda d: query(d, "r") == "none")
    assert browser.execute_script("return window.SSSMap.controllers.references.getState()") == []

    # County filters, local standards first, topic and old area links.
    for county, count in CITY_COUNTS.items():
        Select(browser.find_element(By.ID, "atlas-county")).select_by_value(county)
        wait.until(lambda d: len(choices(d, "city")) == count)
    browser.get(base + "map/?city=" + PASADENA + "&topic=crosswalks")
    city_result(browser, PASADENA, "regions/pasadena/")
    assert Select(browser.find_element(By.ID, "atlas-topic")).first_selected_option.get_attribute("value") == "crosswalks"
    assert browser.find_elements(By.CSS_SELECTOR, '#atlas-context a[href*="s-709/"]')
    Select(browser.find_element(By.ID, "atlas-city")).select_by_value("0608954")
    city_result(browser, "0608954", "regions/burbank/")
    browser.back()
    city_result(browser, PASADENA, "regions/pasadena/")
    browser.forward()
    city_result(browser, "0608954", "regions/burbank/")

    browser.get(base + "map/?city=" + HOLTVILLE)
    wait.until(lambda d: "Holtville" in d.find_element(By.ID, "atlas-summary").text)
    report = browser.find_element(By.ID, "atlas-context").text.lower()
    assert "not indexed" in report or "no municipal" in report
    assert browser.find_elements(By.CSS_SELECTOR, '#atlas-context a[href*="/regions/imperial-county"]')
    browser.get(base + "map/?agency=pasadena&city=" + PASADENA)
    city_result(browser, PASADENA, "regions/pasadena/")
    assert choices(browser, "city") == {PASADENA}
    # Agency scope is deliberately remembered across pages. Reset it through
    # the public query control before testing a one-page issuer selection.
    browser.get(base + "map/?agency=&issuer=pasadena")
    city_result(browser, PASADENA, "regions/pasadena/")
    assert browser.execute_script("return window.SSSAgency.active") == ""
    assert choices(browser, "county") == set(CITY_COUNTS)

    # A failed live catalog uses the bundled snapshot and preserves saved choices.
    browser.execute_cdp_cmd("Network.setBlockedURLs", {"urls": PAID_PROVIDER_BLOCKS + [
        "*fp-sign-inventory/data/layers.json*", "*fp-sign-inventory/data/layers/index.json*",
    ]})

    # Legacy sign queries are harmless; shared parameters and camera hashes survive changes.
    browser.get(base + "map/?city=" + PASADENA + "&topic=crosswalks&code=R1-1&l=lacity_adt,transit_routes&retained=test#15/34.14764/-118.14765")
    wait.until(lambda d: d.execute_script("return window.SSSMap?.ready"))
    assert browser.execute_script("return window.SSSMap.controllers.layers.catalogSource") == "snapshot"
    assert query(browser, "code") == "R1-1" and query(browser, "retained") == "test"
    assert set(query(browser, "l").split(",")) == {"lacity_adt", "transit_routes"}
    assert browser.execute_script("return Math.abs(window.SSSMap.map.getCenter().lng+118.14765)<.001")
    layer_state = browser.execute_script("""
      const ctl=window.SSSMap.controllers.layers;
      ctl.setVisible('county_signals',true);
      return {url:location.href,active:ctl.getState(),catalog:ctl.catalogSource,
        requested:['lacity_adt','transit_routes','county_signals'].map(id=>({
          id,disabled:document.querySelector('[data-dl="'+id+'"]')?.disabled,
          count:ctl.index[id]?.count,tiles:ctl.index[id]?.tiles}))};
    """)
    expected_layers = {"lacity_adt", "transit_routes", "county_signals"}
    changed_query = parse_qs(urlsplit(layer_state["url"]).query)
    assert set(layer_state["active"]) == expected_layers, layer_state
    assert set(changed_query.get("l", [""])[0].split(",")) == expected_layers, layer_state
    assert changed_query.get("code") == ["R1-1"] and changed_query.get("retained") == ["test"], layer_state
    browser.execute_cdp_cmd("Network.setBlockedURLs", {"urls": PAID_PROVIDER_BLOCKS})

    specs = browser.execute_script("return Object.keys(window.SSSMap.controllers.layers.specs)")
    assert len(specs) == 22, specs
    # The retained data source is labeled; the full-download completeness claim is not hidden.
    if browser.execute_script("return window.SSSMap.controllers.layers.index.osm_control.error"):
        assert "retained" in browser.find_element(By.CSS_SELECTOR, '[data-dl="osm_control"]').get_attribute("textContent")
    assert not browser.execute_script("return window.SSSMap.map.getLayer('signals')")
    browser.execute_script("window.SSSMap.controllers.layers.setVisible('transit_stops',true)")
    assert not browser.find_element(By.ID, "atlas-stops").is_selected()
    open_layer_section(browser, "Place")
    browser.find_element(By.ID, "atlas-stops").click()
    assert not browser.execute_script("return window.SSSMap.controllers.layers.getState().includes('transit_stops')")
    assert browser.execute_script("return window.SSSMap.displayOwners.transit_stops") == "atlas:stops"
    assert query(browser, "stops") == "atlas"
    browser.refresh()
    wait.until(lambda d: d.execute_script("return window.SSSMap?.ready"))
    assert browser.find_element(By.ID, "atlas-stops").is_selected()
    assert not browser.execute_script("return window.SSSMap.controllers.layers.getState().includes('transit_stops')")
    browser.execute_script("window.SSSMap.controllers.layers.setVisible('transit_stops',true)")
    assert query(browser, "stops") is None
    assert browser.execute_script("return window.SSSMap.map.getLayoutProperty('atlas-stops','visibility')") == "none"

    # Non-point inspection keeps the source feature through the shared context tab.
    browser.execute_script("""
      const map=window.SSSMap.map,original=map.queryRenderedFeatures;
      window.SSSMap.controllers.layers.setVisible('glendale_adt',true);
      map.queryRenderedFeatures=()=>[{id:'qa-line',sourceLayer:'glendale_adt',geometry:{type:'LineString',coordinates:[[-118.148,34.147],[-118.147,34.148]]},properties:{id:'qa-line',year:2024}}];
      try { window.SSSMap.controllers.layers.hitTest({point:{x:300,y:200},lngLat:{lng:-118.14765,lat:34.14764}}); }
      finally { map.queryRenderedFeatures=original; }
    """)
    selected = browser.execute_script("return window.SSSMap.getSelection()")
    assert selected["geometry"]["type"] == "LineString" and selected["id"] == "qa-line"
    assert selected["sss"]["layer_id"] == "glendale_adt"
    browser.find_element(By.CSS_SELECTOR, '[data-card-tab="context"]').click()
    assert browser.execute_script("return window.SSSMap.getSelection().geometry.type") == "LineString"

    # Engineering source dates are independent of the street-data year filter.
    refs = browser.execute_script("return [...window.SSSMap.controllers.references.specs.values()].map(s=>({id:s.id,date:s.sourceDate,ready:s.status!=='download-only'&&!!s.tiles}))")
    assert len(refs) == 19 and all(row["date"] for row in refs)
    open_layer_section(browser, "Street data")
    Select(browser.find_element(By.ID, "since")).select_by_value("2024")
    assert query(browser, "since") == "2024"
    assert browser.execute_script("return window.SSSMap.controllers.references.specs.get('curbs').sourceDate") == next(row["date"] for row in refs if row["id"] == "curbs")
    for row in refs:
        assert browser.find_element(By.CSS_SELECTOR, '[data-ref-layer="'+row["id"]+'"]').is_enabled() == row["ready"]

    # Existing local worker search and point identification remain on the common map.
    browser.get(base + "map/?city=" + PASADENA)
    city_result(browser, PASADENA, "regions/pasadena/")
    field = browser.find_element(By.ID, "atlas-query")
    field.send_keys("Holly St & Arroyo Pkwy, Pasadena", Keys.ENTER)
    result = wait.until(lambda d: d.find_elements(By.CSS_SELECTOR, "#atlas-results li button") or False)[0]
    assert "Holly" in result.text and "Arroyo" in result.text
    result.click()
    wait.until(lambda d: "Stops and operators" in d.find_element(By.ID, "atlas-context").text)
    assert "ownership" in browser.find_element(By.ID, "atlas-context").text.lower()
    assert abs(float(query(browser, "lat")) - 34.14764) < .001
    assert abs(float(query(browser, "lon")) + 118.14765) < .001

    # A source or rendering failure leaves municipal text and links usable.
    browser.execute_cdp_cmd("Network.setBlockedURLs", {"urls": PAID_PROVIDER_BLOCKS + ["*/api/v2/boundaries/*", "*/api/v2/municipalities.geojson"]})
    browser.get(base + "map/?city=" + ANAHEIM)
    city_result(browser, ANAHEIM, "regions/anaheim/")
    browser.execute_cdp_cmd("Network.setBlockedURLs", {"urls": PAID_PROVIDER_BLOCKS + ["*/vendor/map/maplibre-gl.js"]})
    browser.get(base + "map/?city=" + PASADENA)
    city_result(browser, PASADENA, "regions/pasadena/")
    assert browser.find_element(By.CSS_SELECTOR, "[data-unified-map]").get_attribute("data-ready") == "fallback"
    browser.execute_cdp_cmd("Network.setBlockedURLs", {"urls": PAID_PROVIDER_BLOCKS})

    for width, height in ((320, 780), (390, 844), (768, 900), (1440, 900), (1920, 1080)):
        browser.execute_cdp_cmd("Emulation.setDeviceMetricsOverride", {"width": width, "height": height, "deviceScaleFactor": 1, "mobile": width < 800})
        browser.get(base + "map/?city=" + PASADENA)
        city_result(browser, PASADENA, "regions/pasadena/")
        wait.until(lambda d: d.execute_script("return window.SSSMap?.ready"))
        assert browser.execute_script("return document.documentElement.scrollWidth<=innerWidth+1"), width
        assert len(browser.find_elements(By.TAG_NAME, "h1")) == 1
        assert len(browser.find_elements(By.CSS_SELECTOR, "#atlas-map canvas.maplibregl-canvas")) == 1
        # The former atlas CSS and Markdown prose spacing also load on this
        # route. The shared map must fill its own workspace at every size.
        wait.until(lambda d: d.execute_script("""
          const workspace=document.querySelector('.um-workspace'),map=document.getElementById('atlas-map'),canvas=map.querySelector('canvas');
          return [map,canvas].every(el=>Math.abs(el.getBoundingClientRect().width-workspace.clientWidth)<=2
            &&Math.abs(el.getBoundingClientRect().height-workspace.clientHeight)<=2);
        """))
        for name in ("county", "city"):
            box = browser.find_element(By.ID, "atlas-" + name).rect
            assert box["width"] > 60 and box["x"] >= 0 and box["x"] + box["width"] <= width + 1
        if width >= 768:
            tops = [browser.find_element(By.ID, "atlas-" + name).rect["y"]
                    for name in ("county", "city", "topic")]
            assert max(tops) - min(tops) <= 1, (width, tops)
        if width in (390, 1440):
            label = "mobile390" if width == 390 else "desktop1440"
            capture(browser, label + "-map-context.png")
            browser.find_element(By.ID, "close").click()
            browser.execute_script("""
              for(const section of document.querySelectorAll('.unified-map details.sec'))section.open=false;
              window.SSSMap.map.jumpTo({center:[-118.25,34.05],zoom:16.5});
            """)
            open_layer_section(browser, "Base map geometry")
            capture(browser, label + "-engineering-layers.png")

    # The free concept bridge consumes the same saved GeoJSON sketch.
    browser.execute_script("localStorage.setItem('sss-map-sketch-v1',JSON.stringify({type:'FeatureCollection',features:[{type:'Feature',id:'test-corridor',geometry:{type:'LineString',coordinates:[[-118.15,34.14],[-118.14,34.14]]},properties:{kind:'user_sketch'}}]}))")
    browser.get(base + "map/concept/")
    wait.until(lambda d: d.find_elements(By.CSS_SELECTOR, '[data-concept-geojson]:not([disabled])'))
    assert browser.find_element(By.CSS_SELECTOR, '[data-concept-count-label]').text == 'feature'
    assert '1 feature ready to export.' in browser.find_element(By.CSS_SELECTOR, '[data-concept-status]').text
    for width, height, label in ((1440, 900, "desktop1440"), (390, 844, "mobile390")):
        browser.execute_cdp_cmd("Emulation.setDeviceMetricsOverride", {"width": width, "height": height, "deviceScaleFactor": 1, "mobile": width < 800})
        layout = browser.execute_script("""
          const wrapper=document.querySelector('.concept-table'),table=wrapper.querySelector('table'),cells=[...table.querySelectorAll('th,td')];
          const cards=[...document.querySelectorAll('.concept-summary > div')].map(el=>el.getBoundingClientRect().top);
          const buttons=[document.querySelector('[data-concept-geojson]'),document.querySelector('[data-concept-project]')].map(el=>el.getBoundingClientRect().top);
          return {page:document.documentElement.scrollWidth,viewport:innerWidth,wrapper:wrapper.clientWidth,
            wrapperScroll:wrapper.scrollWidth,table:table.getBoundingClientRect().width,
            headers:table.querySelectorAll('th').length,overflow:cells.map(el=>el.scrollWidth-el.clientWidth),cards,buttons};
        """)
        assert layout['page'] <= layout['viewport'] + 1, layout
        assert layout['headers'] == 4 and layout['table'] <= layout['wrapper'] + 1, layout
        assert layout['wrapperScroll'] <= layout['wrapper'] + 1 and max(layout['overflow']) <= 1, layout
        if width == 1440:
            assert max(layout['cards']) - min(layout['cards']) <= 1, layout
            assert max(layout['buttons']) - min(layout['buttons']) <= 1, layout
        capture(browser, label + "-concept.png")
    requests = browser.execute_script("return performance.getEntriesByType('resource').map(x=>x.name)")
    assert not any(any(host in url for host in ("maps.googleapis.com", "tile.googleapis.com", "places.googleapis.com", "maps.gstatic.com")) for url in requests)
    print("Verified one native map without sign-inventory loading, municipal standards/search, saved street-layer links, source feature selection, reference date separation, display ownership, responsive layout, failure fallback, and concept bridge.")


if __name__ == "__main__":
    options = webdriver.ChromeOptions()
    for flag in ("--headless=new", "--no-sandbox", "--disable-dev-shm-usage", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"):
        options.add_argument(flag)
    if os.environ.get("CHROME_BIN"):
        options.binary_location = os.environ["CHROME_BIN"]
    with serve_build() as site, webdriver.Chrome(options=options) as browser:
        try:
            run(browser, site)
        except Exception:
            try:
                capture(browser, "failure-current-page.png")
            except Exception as screenshot_error:
                print("Could not save failure screenshot:", screenshot_error)
            raise
