"""Behavioral regression checks for the native, shared-canvas street map.

Uses the repository's existing Selenium/Chrome harness. No paid provider is
allowed. The tests assert user-visible navigation, attribution and URL behavior,
not Leaflet SVG paths or a particular polygon DOM implementation.
"""
import json
import os
import base64
import math
import urllib.error
import urllib.request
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
REFERENCE_SOURCE_LAYERS = ("curb_face", "back_sidewalk", "driveways_90deg")
DEFERRED_SIGN_LAYERS = ("ladot_stop_yield", "osm_control")
LIVE_STREET_LAYERS = {
    "socal_counts_combined", "lacity_tmc", "socal_speeds_combined", "ladot_walkbike",
    "socal_intersection_control", "socal_bus_shelters", "socal_transit_stops", "socal_transit_routes",
    "socal_parking_meters", "socal_street_sweeping", "socal_parking_regulations", "socal_centerlines",
    "socal_street_trees", "socal_signs", "socal_street_lights", "socal_parcels", "socal_bikeways",
}
DEFAULT_ASSETS = {"curbs", "back_sidewalk", "curb_ramps", "driveways", "red_curb", "street_names"}


def snapshot_sources(group=None):
    snapshot = json.loads((DIST / "data/street-layer-snapshot.json").read_text())
    return {row["id"] for row in snapshot["registry"]["layers"]
            if row["id"] not in DEFERRED_SIGN_LAYERS and (group is None or row["group"] == group)}


def assert_asset_selection(browser, street):
    """Each saved selection must restore one checked row per asset and all its original sources."""
    state = browser.execute_script("""
      const {layers,panel}=window.SSSMap.controllers;
      const rows=sel=>[...document.querySelectorAll('#layer-rows '+sel)].map(e=>e.closest('[data-row]').dataset.row);
      return {sources:layers.getState(),count:panel.activeCount(),rows:rows('[data-on] [data-row]'),
        checked:rows('[data-row-toggle]:checked'),all:rows('[data-row]'),
        exports:panel.exportLayers().map(row=>[row.id,(row.members||[row]).map(m=>m.id)
          .filter(id=>id.startsWith('street-')).sort()]).filter(([,sources])=>sources.length)};
    """)
    expected = sorted(DEFAULT_ASSETS | set(street))
    assert len(state["all"]) == len(set(state["all"])), state
    assert state["count"] == len(expected) and sorted(state["rows"]) == sorted(state["checked"]) == expected, state
    assert sorted(state["sources"]) == sorted(source for ids in street.values() for source in ids), state
    assert sorted(state["exports"]) == sorted(
        ["asset-" + row, sorted("street-" + source for source in ids)] for row, ids in street.items()), state


def assert_deferred_sign_layers(browser):
    state = browser.execute_script("""
      const ids=arguments[0],ctl=window.SSSMap.controllers.layers,map=window.SSSMap.map;
      return {specs:Object.keys(ctl.specs),active:ctl.getState(),
        controls:ids.filter(id=>document.querySelector('[data-dl="'+id+'"]')),
        sources:ids.filter(id=>map.getSource('dl-'+id)),
        requests:performance.getEntriesByType('resource').map(entry=>entry.name)
          .filter(url=>ids.some(id=>url.includes('/data/layers/'+id+'.pmtiles')))};
    """, list(DEFERRED_SIGN_LAYERS))
    # Check the full active registry. The archived fallback predates consolidated controls.
    if browser.execute_script("return window.SSSMap.controllers.layers.catalogSource") == "snapshot":
        expected = snapshot_sources()
        assert set(state["specs"]) == expected and {"ladot_signals", "county_signals"} <= expected, state
    else:
        assert set(state["specs"]) == LIVE_STREET_LAYERS, state
    assert not set(DEFERRED_SIGN_LAYERS).intersection(state["specs"] + state["active"]), state
    assert not state["controls"] and not state["sources"] and not state["requests"], state


def check_catalog_clear_controls(browser, base):
    wait = WebDriverWait(browser, 45)
    cases = [
        ("search/?q=curb&source=LADOT&issuer=pasadena&match=titles", "#standards-clear",
         ["standards-query", "standards-source", "issuer-filter", "match-style"], ["", "", "", "all"], ["q", "source", "issuer", "match"]),
        ("signs/?q=R1-1&origin=dwg&cat=regulatory&ca=1", "#sign-clear", ["sq", "sorigin"], ["", ""], ["q", "origin", "cat", "ca"]),
        ("markings/?q=Detail+22", "#mq-clear", ["mq"], [""], ["q"]),
        ("markings/line-types/?q=yellow&col=Yellow&ty=solid", "#ltq-clear",
         ["ltq", "ltfn", "ltcol", "ltsp", "ltty"], ["", "", "", "", ""], ["q", "fn", "col", "sp", "ty"]),
        ("details/?q=curb&sort=num&noFed=1", "#dx-reset",
         ["dx-q", "dx-sg", "dx-src", "dx-type", "dx-topic", "dx-sort"], ["", "", "", "", "", "rel"], ["q", "sg", "src", "type", "topic", "sort", "noFed"]),
        ("signs/cad/?q=R1-1", ".cad-find button[type=reset]", [], [], ["q", "source", "size", "kind", "page"]),
    ]
    for route, selector, ids, expected, keys in cases:
        browser.get(base + route + "&retained=reset-test")
        button = wait.until(lambda d: next((el for el in d.find_elements(By.CSS_SELECTOR, selector)
                                           if el.is_displayed() and el.is_enabled()), False))
        browser.execute_script("arguments[0].scrollIntoView({block:'center'})", button)
        button.click()
        values = browser.execute_script("return arguments[0].map(id=>document.getElementById(id).value)", ids)
        assert values == expected, (route, values)
        query_values = parse_qs(urlsplit(browser.current_url).query)
        assert not set(keys).intersection(query_values) and query_values.get("retained") == ["reset-test"], (route, query_values)
        if route.startswith("search/"):
            assert not browser.find_elements(By.CSS_SELECTOR, "#standards-results li")
            assert not browser.find_element(By.ID, "standards-more").is_displayed()
        elif route.startswith("signs/?"):
            assert not browser.find_element(By.ID, "sca").is_selected()
            assert not browser.find_elements(By.CSS_SELECTOR, ".scard[hidden]")
        elif route.startswith("details/"):
            assert not browser.find_element(By.ID, "dx-noFed").is_selected()
        elif route.startswith("signs/cad/"):
            assert browser.execute_script("return [...document.querySelector('.cad-find').elements].filter(el=>el.matches('input,select')).every(el=>!el.value)")
    print("Verified clear controls reset search, sign, marking, line-type, detail and CAD filters and their owned URL state.")


def capture(browser, name, *, full_page=True, scroll_to=None):
    """Save review evidence from this existing CI browser; never start another runtime."""
    SCREENSHOTS.mkdir(parents=True, exist_ok=True)
    browser.execute_async_script("""
      const target=arguments[0]&&document.querySelector(arguments[0]);
      window.scrollTo(0,target?Math.max(0,target.getBoundingClientRect().top+scrollY-100):0);
      const done=arguments[1],map=window.SSSMap?.map;
      const settled=new Promise(resolve=>{
        if(!map||map.loaded())return resolve();
        const finish=()=>{map.off('idle',finish);clearTimeout(timer);resolve();};
        const timer=setTimeout(finish,5000);map.once('idle',finish);
      });
      Promise.all([document.fonts.ready,settled]).then(()=>requestAnimationFrame(()=>requestAnimationFrame(done)));
    """, scroll_to)
    if not full_page:
        browser.save_screenshot(str(SCREENSHOTS / name))
        return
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


def install_map_diagnostics(browser):
    # Observe source errors during startup, before the public ready flag.
    browser.execute_cdp_cmd("Page.addScriptToEvaluateOnNewDocument", {"source": """
      window.__sssMapErrors=[];
      const watch=setInterval(()=>{
        const map=window.SSSMap?.map;if(!map)return;
        clearInterval(watch);
        map.on('error',event=>{
          window.__sssMapErrors.push({sourceId:event.sourceId||null,
            message:String(event.error?.message||event.error||'Map error').slice(0,1000),
            status:event.error?.status||null});
          if(window.__sssMapErrors.length>40)window.__sssMapErrors.shift();
        });
      },10);
      setTimeout(()=>clearInterval(watch),45000);
    """})


def reference_render_state(browser):
    return browser.execute_script("""
      const map=window.SSSMap?.map;if(!map)return {map:null};
      const required=arguments[0],style=map.getStyle();
      const layers=style.layers.filter(layer=>String(layer.source||'').startsWith('reference-')
        &&required.includes(layer['source-layer']));
      const counts=Object.fromEntries(required.map(id=>[id,0]));
      if(layers.length)for(const feature of map.queryRenderedFeatures({layers:layers.map(layer=>layer.id)}))
        if(Object.hasOwn(counts,feature.sourceLayer))counts[feature.sourceLayer]++;
      return {counts,zoom:map.getZoom(),center:map.getCenter().toArray(),
        active:window.SSSMap.controllers.references?.getState(),
        layers:layers.map(layer=>({id:layer.id,sourceLayer:layer['source-layer'],visibility:layer.layout?.visibility})),
        sources:Object.keys(style.sources).filter(id=>id.startsWith('reference-')).map(id=>({
          id,loaded:map.isSourceLoaded(id),url:style.sources[id].url})),
        statuses:[...document.querySelectorAll('.um-reference-row')].filter(row=>row.querySelector('input')?.checked)
          .map(row=>({id:row.querySelector('input').dataset.refLayer,text:row.querySelector('[data-ref-status]').textContent})),
        errors:window.__sssMapErrors||[],rangeRequests:window.SSSMap.rangeRequests};
    """, list(REFERENCE_SOURCE_LAYERS))


def diagnose_reference_http(manifest):
    # Unauthenticated, bounded range probes; never retrieve an archive or print its body.
    tiles = [tile for row in manifest["layers"] if row["id"] in {"curbs", "back_sidewalk", "driveways"}
             for tile in row.get("tiles", [])]
    for tile in tiles[:4]:
        url = tile["url"]
        parsed = urlsplit(url)
        report = {"sourceLayer": tile["sourceLayer"], "requested": parsed.netloc + parsed.path}
        try:
            if (parsed.scheme != "https" or parsed.netloc != "streetdesignstudio.github.io"
                    or not parsed.path.startswith(("/streetdesign-map-data/data/basemap/2026-11-30/", "/streetdesign-map-data/data/basemap/2026-12-06/"))
                    or not parsed.path.endswith(".pmtiles")):
                raise ValueError("Unexpected reference archive host or path")
            request = urllib.request.Request(url, headers={"Range": "bytes=0-126", "User-Agent": "SSS-map-review"})
            try:
                response = urllib.request.urlopen(request, timeout=10)
            except urllib.error.HTTPError as error:
                response = error
            with response:
                data = response.read(16 * 1024)
                final = urlsplit(response.geturl())
                report.update({"status": response.status, "final": final.netloc + final.path,
                    "contentRange": response.headers.get("Content-Range"),
                    "allowOrigin": response.headers.get("Access-Control-Allow-Origin"),
                    "bytesRead": len(data), "magic": "PMTiles" if data.startswith(b"PMTiles") else "not PMTiles"})
        except Exception as error:
            report["error"] = type(error).__name__ + ": " + str(error)[:200]
        print("Reference HTTP diagnostic:", json.dumps(report, sort_keys=True))


def capture_browser_diagnostics(browser):
    def archive_path(url):
        parsed = urlsplit(url)
        return (parsed.netloc + parsed.path
                if parsed.netloc == "streetdesignstudio.github.io" and parsed.path.startswith("/streetdesign-map-data/")
                and parsed.path.endswith(".pmtiles") else None)

    requests, network = {}, []
    for entry in browser.get_log("performance"):
        message = json.loads(entry["message"])["message"]
        method, params = message.get("method"), message.get("params", {})
        if method == "Network.requestWillBeSent":
            path = archive_path(params.get("request", {}).get("url", ""))
            if path:
                requests[params["requestId"]] = path
        elif method == "Network.responseReceived":
            response = params.get("response", {})
            path = archive_path(response.get("url", ""))
            if path:
                headers = {key.lower(): value for key, value in response.get("headers", {}).items()}
                network.append({"event": "response", "archive": path, "status": response.get("status"),
                    "contentRange": headers.get("content-range"), "allowOrigin": headers.get("access-control-allow-origin")})
        elif method == "Network.loadingFailed" and params.get("requestId") in requests:
            network.append({"event": "failure", "archive": requests[params["requestId"]],
                "error": params.get("errorText"), "blockedReason": params.get("blockedReason"),
                "corsError": params.get("corsErrorStatus")})
    console = [{**entry, "message": entry.get("message", "")[:1500]} for entry in browser.get_log("browser")[-20:]]
    report = {"url": browser.current_url, "reference": reference_render_state(browser),
              "console": console, "referenceNetwork": network[-40:]}
    SCREENSHOTS.mkdir(parents=True, exist_ok=True)
    (SCREENSHOTS / "failure-diagnostics.json").write_text(json.dumps(report, indent=2))
    print("Browser failure diagnostics:", json.dumps(report, sort_keys=True))


def capture_support_pages(browser, base):
    wait = WebDriverWait(browser, 45)
    for route, name, selector in (
        ("", "home", ".studio-home"),
        ("map/data/", "sources-downloads", "#street-data-catalog"),
        ("cad/base-map/", "cad-base-map", 'a[href$="/BASEMAP-EXISTING.dwt"]'),
    ):
        browser.get(base + route)
        wait.until(lambda d: d.find_elements(By.CSS_SELECTOR, selector))
        if name == "sources-downloads":
            wait.until(lambda d: "checking" not in d.find_element(By.ID, "street-catalog-status").text.lower())
        for width, height, label in ((1440, 900, "desktop1440"), (390, 844, "mobile390")):
            browser.execute_cdp_cmd("Emulation.setDeviceMetricsOverride", {
                "width": width, "height": height, "deviceScaleFactor": 1, "mobile": width < 800})
            assert len(browser.find_elements(By.TAG_NAME, "h1")) == 1
            assert browser.execute_script("return document.documentElement.scrollWidth<=innerWidth+1"), (route, width)
            if name == "sources-downloads":
                wait.until(lambda d: d.execute_script("return document.querySelectorAll('table.catalog-records').length>=2"))
                catalog_ids = browser.execute_script("return [...document.querySelectorAll('#street-data-catalog tbody tr')].map(row=>row.id)")
                status = browser.find_element(By.ID, "street-catalog-status").text
                expected = LIVE_STREET_LAYERS if "active map layers" in status else snapshot_sources()
                assert sorted(catalog_ids) == sorted(expected), (status, catalog_ids)
                assert not set(DEFERRED_SIGN_LAYERS).intersection(catalog_ids), catalog_ids
                browser.execute_script("""
                  for(const table of document.querySelectorAll('table.catalog-records'))
                    for(let parent=table.parentElement;parent;parent=parent.parentElement)
                      if(parent.tagName==='DETAILS')parent.open=true;
                """)
                if width == 390:
                    wait.until(lambda d: d.execute_script("return getComputedStyle(document.querySelector('#street-data-catalog td')).display==='grid'"))
                    layout = browser.execute_script("""
                      const tables=[...document.querySelectorAll('table.catalog-records')];
                      const problems=[],downloadLinks=[...document.querySelectorAll('#street-data-catalog tbody td:last-child a')];
                      for(const table of tables){
                        const headers=[...table.tHead.rows[0].cells];
                        if(getComputedStyle(table.tHead).display==='none')problems.push('native headers removed');
                        for(const row of table.tBodies[0].rows)for(const [index,cell] of [...row.cells].entries()){
                          const value=cell.querySelector('.catalog-cell-value'),label=cell.querySelector('.catalog-cell-label');
                          const box=cell.getBoundingClientRect();
                          if(!value||!label||label.getAttribute('aria-hidden')!=='true'
                            ||cell.getAttribute('headers')!==headers[index].id)problems.push('missing cell/header association');
                          if(!value||value.scrollWidth>value.clientWidth+1||cell.scrollWidth>cell.clientWidth+1
                            ||box.width<=0||box.left<0||box.right>innerWidth+1)problems.push('cell content overflow');
                          for(const link of cell.querySelectorAll('a'))for(const rect of link.getClientRects())
                            if(rect.left<box.left-1||rect.right>box.right+1||rect.right>innerWidth+1)
                              problems.push('link outside its record');
                        }
                      }
                      return {tables:tables.length,downloads:downloadLinks.length,problems};
                    """)
                    assert layout["tables"] >= 2 and layout["downloads"] > 0 and not layout["problems"], layout
            capture(browser, label + "-" + name + ".png", full_page=name == "home",
                    scroll_to=selector if name == "sources-downloads" else None)
    browser.execute_cdp_cmd("Emulation.clearDeviceMetricsOverride", {})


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


def open_standards_picker(browser):
    if not browser.find_element(By.ID, "atlas-county").is_displayed():
        browser.find_element(By.ID, "map-place").click()
    assert browser.find_element(By.ID, "atlas-report").is_displayed()
    for name in ("county", "city", "topic"):
        assert browser.find_element(By.ID, "atlas-" + name).is_displayed(), name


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
    install_map_diagnostics(browser)
    capture_support_pages(browser, base)
    browser.set_window_size(1600, 1000)
    browser.get(base + "map/?l=" + ",".join(DEFERRED_SIGN_LAYERS))
    wait.until(lambda d: d.execute_script("return !!window.SSSMap"))
    assert browser.execute_script("return window.SSSMap.ready || document.querySelector('[data-unified-map]').inert")
    wait.until(lambda d: d.execute_script("return window.SSSMap?.ready === true"))
    assert_deferred_sign_layers(browser)
    assert browser.execute_script("const root=document.querySelector('[data-unified-map]');return !root.inert && root.getAttribute('aria-busy')==='false'")
    assert browser.execute_script("return SSSMap.controllers.laScope.getReach()") == "city"
    assert Select(browser.find_element(By.ID, "atlas-city")).first_selected_option.get_attribute("value") == "0644000"
    assert choices(browser, "city") == {p["id"] for p in cities if p["county"] == "037"}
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
    # Defaults are the base map content only (public/js/map/presentation.js ROWS), limited to published rows.
    # Signs, signals and street centerlines are layers to turn on.
    panel_ids = set(browser.execute_script(
        "return [...document.querySelectorAll('[data-ref-layer]')].map(input=>input.dataset.refLayer)"))
    assert published, "No published reference layers"
    assert panel_ids.isdisjoint({"pavement_markings", "burpas_markings"})
    expected_defaults = {"burpas_curbs", "burpas_back_sidewalk", "burpas_curb_ramps",
                         "burpas_driveways", "burpas_curb_paint", "curbs", "osm_kerbs", "back_sidewalk",
                         "curb_ramps_standardized", "driveways", "street_names",
                         "red_curb", "pasadena_curb_markings"} & panel_ids
    assert set(browser.execute_script("return window.SSSMap.controllers.references.getState()")) == expected_defaults
    assert_asset_selection(browser, {})
    layer_filter = browser.find_element(By.ID, "map-layer-filter")
    layer_filter.send_keys("curb")
    # The term matches three asset names, the Striping and curb group, and the Metered curb part.
    visible_rows = [row.get_attribute("data-row") for row in browser.find_elements(
        By.CSS_SELECTOR, '#layer-rows .um-group:not([hidden]) .um-row:not([hidden])')]
    assert sorted(visible_rows) == ["centerlines", "curb_ramps", "curbs", "parking_restrictions", "red_curb"], visible_rows
    assert set(browser.execute_script("return window.SSSMap.controllers.references.getState()")) == expected_defaults
    layer_filter.clear()
    layer_filter.send_keys("no-such-layer-123")
    assert "No matching layers" in browser.find_element(By.ID, "map-layer-filter-status").text
    browser.find_element(By.ID, "map-layer-filter-clear").click()
    assert layer_filter.get_attribute("value") == ""
    assert browser.find_element(By.CSS_SELECTOR, '[data-row="curbs"] [data-row-toggle]').is_displayed()
    browser.get(base + "map/?r=none")
    wait.until(lambda d: d.execute_script("return window.SSSMap?.ready"))
    assert browser.execute_script("return window.SSSMap.controllers.references.getState()") == []
    browser.execute_script("history.pushState(null,'',location.pathname);dispatchEvent(new PopStateEvent('popstate'))")
    assert set(browser.execute_script("return window.SSSMap.controllers.references.getState()")) == expected_defaults
    browser.back()
    wait.until(lambda d: query(d, "r") == "none")
    assert browser.execute_script("return window.SSSMap.controllers.references.getState()") == []

    # County filters are in the Standards panel.
    assert not browser.find_elements(By.CSS_SELECTOR, '[role="tab"][data-flow]')
    assert browser.find_element(By.ID, "map-place").is_displayed()
    assert not browser.find_element(By.ID, "atlas-county").is_displayed()
    open_standards_picker(browser)
    for county, count in CITY_COUNTS.items():
        Select(browser.find_element(By.ID, "atlas-county")).select_by_value(county)
        wait.until(lambda d: len(choices(d, "city")) == count)
    browser.get(base + "map/?city=" + PASADENA + "&topic=crosswalks")
    city_result(browser, PASADENA, "regions/pasadena/")
    assert Select(browser.find_element(By.ID, "atlas-topic")).first_selected_option.get_attribute("value") == "crosswalks"
    assert browser.find_elements(By.CSS_SELECTOR, '#atlas-context a[href*="s-709/"]')
    open_standards_picker(browser)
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
        "*streetdesign-map-data/data/layers.json*", "*streetdesign-map-data/data/layers/index.json*",
    ]})

    # Legacy sign queries are harmless; shared parameters and camera hashes survive changes.
    browser.get(base + "map/?city=" + PASADENA + "&topic=crosswalks&code=R1-1&l=lacity_adt,transit_routes,ladot_stop_yield,osm_control&retained=test#15/34.14764/-118.14765")
    wait.until(lambda d: d.execute_script("return window.SSSMap?.ready"))
    assert browser.execute_script("return window.SSSMap.controllers.layers.catalogSource") == "snapshot"
    assert query(browser, "code") == "R1-1" and query(browser, "retained") == "test"
    assert set(query(browser, "l").split(",")) == {"lacity_adt", "transit_routes", *DEFERRED_SIGN_LAYERS}
    assert_deferred_sign_layers(browser)
    assert browser.execute_script("return Math.abs(window.SSSMap.map.getCenter().lng+118.14765)<.001")
    # Old city-specific IDs select the complete asset. A user change writes one regional ID per row.
    saved = {"volumes": snapshot_sources("volumes"), "transit_routes": {"transit_routes"}}
    assert {"lacity_adt", "glendale_adt"} <= saved["volumes"]
    control = {"control": {"ladot_signals", "county_signals"}}
    assert_asset_selection(browser, saved)
    browser.find_element(By.CSS_SELECTOR, '[data-row="control"] [data-row-toggle]').click()
    assert_asset_selection(browser, {**saved, **control})
    assert sorted(query(browser, "l").split(",")) == [
        "socal_counts_combined", "socal_intersection_control", "socal_transit_routes"]
    assert sorted(query(browser, "r").split(",")) == [
        "back_sidewalk", "curb_ramps_standardized", "curbs", "driveways", "red_curb", "street_names"]
    assert query(browser, "code") == "R1-1" and query(browser, "retained") == "test"
    assert query(browser, "city") == PASADENA and query(browser, "topic") == "crosswalks"
    assert urlsplit(browser.current_url).fragment == "15/34.14764/-118.14765"
    # Keep the fallback catalog through the reload below to exercise the legacy stop IDs.

    # Old shared links, direct control calls and history restoration cannot load deferred signs.
    browser.execute_script("""
      const ctl=window.SSSMap.controllers.layers;
      for(const id of arguments[0]){ctl.setVisible(id,true);ctl.ensure(id);}
      window.__sssBeforeDeferredHistory=location.href;
      const url=new URL(location.href);url.searchParams.set('l','county_signals,'+arguments[0].join(','));
      history.replaceState(history.state,'',url);dispatchEvent(new PopStateEvent('popstate'));
    """, list(DEFERRED_SIGN_LAYERS))
    assert_deferred_sign_layers(browser)
    assert_asset_selection(browser, control)
    browser.execute_script("history.replaceState(history.state,'',window.__sssBeforeDeferredHistory);dispatchEvent(new PopStateEvent('popstate'));delete window.__sssBeforeDeferredHistory")
    assert_asset_selection(browser, {**saved, **control})
    # Archived metadata remains available even though its display controls are deferred.
    assert browser.execute_script("return arguments[0].every(id=>window.SSSMap.controllers.layers.index[id]?.count>0)", list(DEFERRED_SIGN_LAYERS))
    assert not browser.execute_script("return window.SSSMap.map.getLayer('signals')")
    browser.find_element(By.CSS_SELECTOR, '[data-row="transit_stops"] [data-row-toggle]').click()
    assert_asset_selection(browser, {**saved, **control, "transit_stops": {"transit_stops"}})
    assert browser.execute_script("return window.SSSMap.displayOwners.transit_stops") == "registry:transit_stops"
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
    # Furniture stays selected while the atlas owns stop locations. Switch only the stops part back on.
    assert browser.find_element(By.CSS_SELECTOR, '[data-row="transit_stops"] [data-row-toggle]').is_selected()
    more = browser.find_element(By.CSS_SELECTOR, '[data-row="transit_stops"] .um-row-more')
    if more.get_attribute("aria-expanded") == "false":
        more.click()
    stops = browser.find_element(By.XPATH, '//*[@data-row="transit_stops"]//label[span[.="Transit stops"]]/input[@data-part]')
    assert not stops.is_selected()
    stops.click()
    assert_asset_selection(browser, {**saved, **control, "transit_stops": {"transit_stops"}})
    assert browser.execute_script("return window.SSSMap.displayOwners.transit_stops") == "registry:transit_stops"
    assert not browser.find_element(By.ID, "atlas-stops").is_selected()
    assert query(browser, "stops") is None
    assert browser.execute_script("return window.SSSMap.map.getLayoutProperty('atlas-stops','visibility')") == "none"

    # Non-point inspection keeps the source feature through the shared context tab.
    browser.execute_script("""
      const map=window.SSSMap.map,original=map.queryRenderedFeatures;
      map.queryRenderedFeatures=()=>[{id:'qa-line',sourceLayer:'glendale_adt',geometry:{type:'LineString',coordinates:[[-118.148,34.147],[-118.147,34.148]]},properties:{id:'qa-line',year:2024}}];
      try { window.SSSMap.controllers.layers.hitTest({point:{x:300,y:200},lngLat:{lng:-118.14765,lat:34.14764}}); }
      finally { map.queryRenderedFeatures=original; }
    """)
    selected = browser.execute_script("return window.SSSMap.getSelection()")
    assert selected["geometry"]["type"] == "LineString" and selected["id"] == "qa-line"
    assert selected["sss"]["layer_id"] == "glendale_adt"
    browser.find_element(By.CSS_SELECTOR, '[data-card-tab="context"]').click()
    assert browser.execute_script("return window.SSSMap.getSelection().geometry.type") == "LineString"
    browser.find_element(By.ID, "map-clear-selection").click()
    assert browser.execute_script("return window.SSSMap.getSelection()") is None
    assert not browser.find_element(By.ID, "card").is_displayed()

    # Engineering source dates are independent of the street-data year filter.
    refs = browser.execute_script("return [...window.SSSMap.controllers.references.specs.values()].map(s=>({id:s.id,date:s.sourceDate,ready:s.status!=='download-only'&&!!s.tiles}))")
    assert {"curbs", "street_names", "driveways", "signals", "signs", "curb_ramps_standardized"} <= panel_ids
    assert {row["id"] for row in refs if row["ready"]} == panel_ids
    assert all(row["date"] for row in refs)
    open_layer_section(browser, "Street data")
    Select(browser.find_element(By.ID, "since")).select_by_value("2024")
    assert query(browser, "since") == "2024"
    assert browser.execute_script("return window.SSSMap.controllers.references.specs.get('curbs').sourceDate") == next(row["date"] for row in refs if row["id"] == "curbs")
    for row in refs:
        enabled = browser.find_elements(By.CSS_SELECTOR, '[data-ref-layer="'+row["id"]+'"]:enabled')
        assert len(enabled) == int(row["ready"])
    browser.find_element(By.ID, "since-reset").click()
    assert query(browser, "since") is None
    assert Select(browser.find_element(By.ID, "since")).first_selected_option == Select(browser.find_element(By.ID, "since")).options[0]
    browser.find_element(By.ID, "map-clear-layers").click()
    assert browser.execute_script("return window.SSSMap.controllers.layers.getState()") == []
    assert browser.execute_script("return window.SSSMap.controllers.references.getState()") == []
    assert query(browser, "r") == "none"
    browser.find_element(By.ID, "map-reset").click()
    assert browser.execute_script("return window.SSSMap.controllers.layers.getState()") == []
    assert set(browser.execute_script("return window.SSSMap.controllers.references.getState()")) == expected_defaults
    assert all(query(browser, key) is None for key in ("city", "county", "topic", "l", "r", "since", "b", "lat", "lon", "inspect"))
    assert query(browser, "retained") == "test"
    assert Select(browser.find_element(By.ID, "atlas-basemap")).first_selected_option.get_attribute("value") == "local"
    assert not browser.find_element(By.ID, "atlas-stops").is_selected()
    assert not browser.find_element(By.ID, "atlas-highways").is_selected()
    assert not browser.find_elements(By.CSS_SELECTOR, "#views .on")

    browser.execute_cdp_cmd("Network.setBlockedURLs", {"urls": PAID_PROVIDER_BLOCKS})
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
    browser.find_element(By.ID, "atlas-clear-search").click()
    assert field.get_attribute("value") == ""
    assert not browser.find_element(By.ID, "atlas-results").text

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
        open_standards_picker(browser)
        for name in ("county", "city", "topic"):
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
              window.SSSMap.map.jumpTo({center:[-118.3379079,34.0668511],zoom:18});
            """)
            open_layer_section(browser, "Base map")
            for layer_id in ("curbs", "back_sidewalk", "driveways"):
                assert browser.find_element(By.CSS_SELECTOR, '[data-row="'+layer_id+'"] [data-row-toggle]').is_selected()
                assert browser.find_element(By.CSS_SELECTOR, '[data-ref-layer="'+layer_id+'"]').is_selected()
            if width == 390:
                browser.find_element(By.ID, "fold").click()
            try:
                wait.until(lambda d: all(count > 0 for count in reference_render_state(d)["counts"].values()))
            except Exception:
                print("Required reference geometry did not render:", json.dumps(reference_render_state(browser), sort_keys=True))
                diagnose_reference_http(reference_manifest)
                raise
            print("Rendered reference geometry:", json.dumps(reference_render_state(browser)["counts"], sort_keys=True))
            capture(browser, label + "-engineering-layers.png")

    # The free concept bridge consumes the same saved GeoJSON sketch.
    browser.execute_script("localStorage.setItem('sss-map-sketch-v1',JSON.stringify({type:'FeatureCollection',features:[{type:'Feature',id:'test-corridor',geometry:{type:'LineString',coordinates:[[-118.15,34.14],[-118.14,34.14]]},properties:{kind:'user_sketch'}}]}))")
    browser.get(base + "map/concept/")
    wait.until(lambda d: d.find_elements(By.CSS_SELECTOR, '[data-concept-geojson]:not([disabled])'))
    assert browser.find_element(By.CSS_SELECTOR, '[data-concept-count-label]').text == 'feature'
    assert '1 feature ready to export.' in browser.find_element(By.CSS_SELECTOR, '[data-concept-status]').text
    saved_sketch = browser.execute_script("return localStorage.getItem('sss-map-sketch-v1')")
    browser.find_element(By.CSS_SELECTOR, '[data-concept-clear]').click()
    assert not browser.find_element(By.CSS_SELECTOR, '[data-concept-geojson]').is_enabled()
    assert browser.find_element(By.CSS_SELECTOR, '[data-concept-count]').text == '0'
    assert browser.execute_script("return localStorage.getItem('sss-map-sketch-v1')") == saved_sketch
    browser.find_element(By.CSS_SELECTOR, '[data-concept-load]').click()
    assert browser.find_element(By.CSS_SELECTOR, '[data-concept-geojson]').is_enabled()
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
    browser.execute_cdp_cmd("Emulation.clearDeviceMetricsOverride", {})
    check_catalog_clear_controls(browser, base)
    print("Verified one native map without sign-inventory loading, municipal standards/search, saved street-layer links, source feature selection, reference date separation, display ownership, responsive layout, failure fallback, and concept bridge.")


if __name__ == "__main__":
    options = webdriver.ChromeOptions()
    options.set_capability("goog:loggingPrefs", {"browser": "ALL", "performance": "ALL"})
    for flag in ("--headless=new", "--no-sandbox", "--disable-dev-shm-usage", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"):
        options.add_argument(flag)
    if os.environ.get("CHROME_BIN"):
        options.binary_location = os.environ["CHROME_BIN"]
    with serve_build() as site, webdriver.Chrome(options=options) as browser:
        try:
            run(browser, site)
        except Exception:
            try:
                capture_browser_diagnostics(browser)
            except Exception as diagnostic_error:
                print("Could not collect browser diagnostics:", diagnostic_error)
            try:
                capture(browser, "failure-current-page.png")
            except Exception as screenshot_error:
                print("Could not save failure screenshot:", screenshot_error)
            raise
