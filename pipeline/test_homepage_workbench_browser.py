"""Real-Chromium Playwright QA for the overhauled SDS Homepage Engineering Workbench."""
from __future__ import annotations

import functools
import http.server
import os
import re
import socketserver
import sys
import threading
import unittest
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "pipeline"))

CHROME_PATH = os.environ.get("CHROME_BIN", "/usr/bin/google-chrome")
SHOT_DIR = Path(os.environ.get("SDS_HOME_QA_SHOT_DIR", "")) if os.environ.get("SDS_HOME_QA_SHOT_DIR") else None


def build_home_preview_html() -> str:
    from workbench import home_page

    api_v2 = ROOT / "public/api/v2"
    if (api_v2 / "home-map.json").is_file():
        from atlas_places import home_map_card
        place_html = home_map_card("", api_v2)
    else:
        place_html = (
            '<div class="home-map"><form method="get" action="/map/">'
            '<label for="home-city">Where is the project?</label>'
            '<select id="home-city" name="city" required>'
            '<option value="">Select city</option>'
            '<option value="0644000">Los Angeles</option>'
            '<option value="0656000">Pasadena</option>'
            '<option value="0670000">Santa Monica</option>'
            '<option value="0643000">Long Beach</option>'
            '<option value="0608954">Burbank</option>'
            '</select><button type="submit">Open</button></form>'
            '<a href="/map/">Browse the municipal standards map →</a></div>'
        )
    mdx = home_page(place_html)
    m = re.match(r"^---\n(.*?)\n---\n(.*)$", mdx, re.S)
    assert m, "workbench.home_page must emit frontmatter + body"
    fm, body = m.group(1), m.group(2)
    title_m = re.search(r"^title:\s*(.+)$", fm, re.M)
    title = title_m.group(1).strip() if title_m else "Street Design Studio"
    sds_css = (ROOT / "src/styles/sds-2026.css").read_text(encoding="utf-8")
    sds_css = re.sub(r"@import\s+['\"][^'\"]+['\"];?\s*", "", sds_css)
    return f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>{title}</title>
  <link rel="stylesheet" href="/css/production-workflows.css" />
  <style>
    :root {{
      --sl-font: 'Albert Sans', system-ui, -apple-system, sans-serif;
      --sl-color-bg: #ffffff;
      --sl-color-text: #00242e;
      --sl-color-gray-5: #cdd9d1;
      --sl-color-hairline: #d8e3df;
      --studio-muted: #4c6066;
      --studio-accent: #00574a;
    }}
    * {{ box-sizing: border-box; }}
    body {{ margin: 0; font-family: var(--sl-font); color: var(--sl-color-text); background: var(--sl-color-bg); line-height: 1.5; }}
    main > .content-panel > .sl-container {{ max-width: 96rem; margin: 0 auto; padding: 1rem clamp(.85rem, 2.5vw, 2rem); }}
    .quick-lookup {{ position: relative; }}
    .ql-box {{ display: flex; align-items: center; gap: .45rem; border: 1.5px solid #00574a; padding: .28rem .4rem .28rem .7rem; background: #fff; }}
    .ql-box input {{ flex: 1; min-width: 0; border: 0; outline: 0; font: inherit; background: transparent; }}
    .ql-full {{ background: #00574a; color: #fff; border: 0; padding: .48rem .95rem; font-weight: 700; cursor: pointer; }}
    .ql-clear {{ background: transparent; border: 0; font-size: 1.2rem; cursor: pointer; color: #4c6066; }}
    .ql-res {{ display: none; position: absolute; left: 0; right: 0; top: 100%; z-index: 20; background: #fff; border: 1px solid #cdd9d1; box-shadow: 0 8px 24px rgba(0,36,46,.14); }}
    .ql-res.open {{ display: block; }}
    .ql-samples {{ display: flex; align-items: center; gap: .4rem; flex-wrap: wrap; margin-top: .45rem; font-size: .8rem; color: #4c6066; }}
    .ql-samples button {{ border: 1px solid #cdd9d1; background: #f5f4ef; color: #00242e; border-radius: .25rem; padding: .18rem .5rem; font-size: .78rem; font-weight: 600; cursor: pointer; }}
    .ql-samples button:hover {{ border-color: #00574a; color: #00574a; }}
    .home-map {{ display: grid; gap: .75rem; align-items: center; }}
    .home-map select {{ width: 100%; padding: .4rem .5rem; border: 1px solid #9eb5ae; border-radius: .28rem; }}
    .home-map button {{ margin-top: .4rem; background: #00574a; color: #fff; border: 0; border-radius: .28rem; padding: .42rem .8rem; font-weight: 700; cursor: pointer; }}
    .studio-recent {{ padding: 1rem 0; border-top: 1px solid #cdd9d1; }}
    .studio-recent h2 {{ font-size: 1.05rem; margin: 0 0 .45rem; }}
    {sds_css}
  </style>
</head>
<body>
  <main>
    <div class="content-panel"><div class="sl-container">
      <h1>{title}</h1>
      {body}
    </div></div>
  </main>
  <script src="/js/search.js" defer></script>
  <script src="/js/site.js" defer></script>
</body>
</html>"""


class HomepageWorkbenchBrowserTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        html_bytes = build_home_preview_html().encode("utf-8")

        class Handler(http.server.SimpleHTTPRequestHandler):
            def do_GET(self):
                if self.path in ("/", "/index.html"):
                    self.send_response(200)
                    self.send_header("Content-Type", "text/html; charset=utf-8")
                    self.send_header("Content-Length", str(len(html_bytes)))
                    self.end_headers()
                    self.wfile.write(html_bytes)
                    return
                super().do_GET()

            def log_message(self, format, *args):
                pass

        handler = functools.partial(Handler, directory=str(ROOT / "public"))
        socketserver.TCPServer.allow_reuse_address = True
        cls.httpd = socketserver.TCPServer(("127.0.0.1", 0), handler)
        cls.port = cls.httpd.server_address[1]
        cls.thread = threading.Thread(target=cls.httpd.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()
        cls.httpd.server_close()

    def test_homepage_workbench_desktop_and_mobile(self):
        errors: list[str] = []
        with sync_playwright() as p:
            browser = p.chromium.launch(
                executable_path=CHROME_PATH if Path(CHROME_PATH).is_file() else None,
                headless=True,
                args=["--no-sandbox"],
            )
            try:
                page = browser.new_page(viewport={"width": 1440, "height": 900})
                page.on("pageerror", lambda err: errors.append(f"pageerror: {err}"))
                page.on("console", lambda msg: errors.append(f"console.{msg.type}: {msg.text}") if msg.type == "error" else None)

                page.goto(f"http://127.0.0.1:{self.port}/", wait_until="networkidle")
                page.wait_for_selector(".sds-desk-panel[data-desk-mounted='true']", timeout=10000)
                page.wait_for_selector(".sds-sign-row", timeout=10000)

                # 1. Verify check_inline_examples.py DOM contracts & absence of retired marketing slogan
                self.assertEqual(page.locator("main h1").count(), 1)
                self.assertEqual(page.locator("main h1").inner_text().strip(), "Street Design Studio")
                self.assertNotIn("less hunting", page.content().lower(), "Retired 'Less hunting' tagline must not appear on homepage")
                self.assertEqual(page.locator(".quick-lookup[data-mode='unified'] form[action='/search/'][method='get']").count(), 1)
                self.assertEqual(page.locator("nav[aria-label='Start a work task'] > a").count(), 4)
                task_hrefs = [
                    page.locator("nav[aria-label='Start a work task'] > a").nth(i).get_attribute("href")
                    for i in range(4)
                ]
                self.assertEqual(task_hrefs, ["/blocklab/#workspace", "/blocklab/", "/bulletins/lane-widths/", "/map/"])
                self.assertTrue(page.locator("section[aria-labelledby='sds-reference-title'] a[href='/guides/']").is_visible())
                self.assertGreaterEqual(page.locator("select[name='city'] option").count(), 5)

                # 2. Verify zero horizontal overflow & above-the-fold desktop visibility
                metrics = page.evaluate("""() => {
                    const taskNav = document.querySelector('nav[aria-label="Start a work task"]');
                    const r = taskNav.getBoundingClientRect();
                    return {
                        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
                        taskTop: r.top,
                        signImgsLoaded: [...document.querySelectorAll('.sds-sign-face img')].every(img => img.complete && img.naturalWidth > 0),
                        signCount: document.querySelectorAll('.sds-sign-row').length
                    };
                }""")
                self.assertLessEqual(metrics["overflow"], 1, f"Desktop horizontal overflow: {metrics}")
                self.assertLess(metrics["taskTop"], 720, f"Primary 4-task bar must sit above the fold (top={metrics['taskTop']})")
                self.assertEqual(metrics["signCount"], 5)
                self.assertTrue(metrics["signImgsLoaded"], "All featured SVG sign faces must render")

                # Save desktop screenshot (Sign & CAD tab)
                if SHOT_DIR:
                    SHOT_DIR.mkdir(parents=True, exist_ok=True)
                    page.screenshot(path=str(SHOT_DIR / "home_desktop_signs.png"))

                # 3. Verify live sign filter against 1,468 sign index
                page.fill("#sds-sign-lookup", "R2-1")
                page.wait_for_timeout(150)
                first_code = page.locator(".sds-sign-row .sds-sign-code").first.inner_text().strip()
                self.assertEqual(first_code, "R2-1")
                self.assertIn("/signs/cad/#block-r21", page.locator(".sds-sign-row .sds-sign-acts a").nth(1).get_attribute("href"))

                # 4. Verify Location -> Map tab
                page.click("#sds-tab-location")
                self.assertTrue(page.locator("#sds-pane-location").is_visible())
                self.assertEqual(page.locator("#sds-pane-location form").get_attribute("action"), "/map/")
                self.assertGreaterEqual(page.locator("#sds-pane-location .sds-loc-chips a").count(), 5)

                # 5. Verify Quick Checks tab (CA MUTCD taper math)
                page.click("#sds-tab-checks")
                self.assertTrue(page.locator("#sds-pane-checks").is_visible())
                out_35 = page.locator("#sds-taper-out").inner_text()
                self.assertIn("245.0 ft", out_35)  # 12 * 35^2 / 60 = 245.0
                self.assertIn("123.0 ft", out_35)  # ceil(245 * 0.5)
                page.fill("#sds-taper-s", "45")
                page.wait_for_timeout(100)
                out_45 = page.locator("#sds-taper-out").inner_text()
                self.assertIn("540.0 ft", out_45)  # 12 * 45 = 540.0
                self.assertIn("270.0 ft", out_45)
                self.assertIn("180.0 ft", out_45)

                # P1-REG-01: 12 ft offset must match calculations.js at every tested speed.
                page.fill("#sds-taper-w", "12")
                for speed, expected in (("35", "245.0 ft"), ("37", None), ("40", "320.0 ft"), ("45", "540.0 ft")):
                    page.fill("#sds-taper-s", speed)
                    page.wait_for_timeout(100)
                    text = page.locator("#sds-taper-out").inner_text()
                    if expected is None:
                        self.assertIn("not in the published table", text)
                        self.assertNotIn("Merging", text)
                    else:
                        self.assertIn(expected, text)
                self.assertIn("Table 6B-4", page.locator("#sds-taper-out a").inner_text())
                self.assertTrue(page.locator("#sds-taper-out a").get_attribute("href").endswith("2026-camutcd-2026-6b-a11y.pdf#page=14"))
                # Width bounds match the input min and message.
                for width in ("0.5", "0.1"):
                    page.fill("#sds-taper-w", width)
                    self.assertIn("between 1 and 48 ft", page.locator("#sds-taper-out").inner_text())
                page.fill("#sds-taper-w", "12")
                page.fill("#sds-taper-s", "35")
                # California-only and unverified values must not appear for Washington or Oregon.
                self.assertTrue(page.locator("#sds-local-rules").is_visible())
                for code, reader in (("WA", "/wa-mutcd/"), ("OR", "/or-mutcd/")):
                    page.select_option("#sds-check-state", code)
                    self.assertFalse(page.locator("#sds-local-rules").is_visible())
                    self.assertTrue(page.locator("#sds-taper-w").is_disabled())
                    checks_text = page.locator("#sds-pane-checks").inner_text()
                    for banned in ("AB 413", "S-481.0", "CA MUTCD", "245.0", "Merging"):
                        self.assertNotIn(banned, checks_text)
                    self.assertEqual(page.locator("#sds-check-manual").get_attribute("href"), reader)
                page.evaluate("document.querySelector('#sds-check-state').add(new Option('x','XX'))")
                page.select_option("#sds-check-state", "XX")
                self.assertNotIn("ft", page.locator("#sds-taper-out").inner_text().replace("jurisdiction", ""))
                page.select_option("#sds-check-state", "CA")
                self.assertTrue(page.locator("#sds-local-rules").is_visible())
                # 6. Verify Saved Workbench References
                page.evaluate("window.SDSFavorites.toggle('Lane Width Comparison', '/bulletins/lane-widths/')")
                page.wait_for_selector("#sds-saved-panel:not([hidden])", timeout=3000)
                self.assertIn("Lane Width Comparison", page.locator("#sds-saved-panel").inner_text())

                if SHOT_DIR:
                    page.screenshot(path=str(SHOT_DIR / "home_desktop_checks.png"))

                # 7. Verify Mobile 390x844 layout (zero horizontal overflow & <= 3-screen height budget)
                page.set_viewport_size({"width": 390, "height": 844})
                page.click("#sds-tab-signs")
                page.fill("#sds-sign-lookup", "")
                page.wait_for_timeout(200)
                mob_metrics = page.evaluate("""() => ({
                    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
                    height: document.documentElement.scrollHeight
                })""")
                self.assertLessEqual(mob_metrics["overflow"], 1, f"Mobile horizontal overflow: {mob_metrics['overflow']}px")
                # check_landings.py allows 3 * 844 = 2532px including Starlight nav/footer (~180px)
                self.assertLessEqual(mob_metrics["height"], 2250, f"Mobile homepage too tall ({mob_metrics['height']}px / {mob_metrics['height']/844:.2f} screens)")
                if SHOT_DIR:
                    page.screenshot(path=str(SHOT_DIR / "home_mobile_390.png"))

                self.assertEqual(errors, [], f"Console/page errors detected: {errors}")
            finally:
                browser.close()


if __name__ == "__main__":
    unittest.main()
