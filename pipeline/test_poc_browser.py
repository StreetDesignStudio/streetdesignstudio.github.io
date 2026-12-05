"""Real-Chromium Playwright QA for the SDS Existing Conditions Proof of Concept (/poc/) & BlockLab handoff."""
from __future__ import annotations

import functools
import http.server
import json
import os
import socketserver
import threading
import unittest
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
CHROME_PATH = "/usr/bin/google-chrome"
SHOT_DIR = Path(os.environ.get("SDS_POC_QA_SHOT_DIR", "")) if os.environ.get("SDS_POC_QA_SHOT_DIR") else None


class PocWorkbenchBrowserTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        class Handler(http.server.SimpleHTTPRequestHandler):
            def log_message(self, *args):
                pass

        socketserver.TCPServer.allow_reuse_address = True
        cls.httpd = socketserver.TCPServer(("127.0.0.1", 0), functools.partial(Handler, directory=str(ROOT / "public")))
        cls.port = cls.httpd.server_address[1]
        cls.thread = threading.Thread(target=cls.httpd.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()
        cls.httpd.server_close()

    def test_poc_artifacts_exist_and_cover_all_16_assets(self):
        poc_dir = ROOT / "public/poc/la-existing-conditions"
        for name in ("raw-observations.geojson", "existing-conditions.geojson", "existing-conditions.dxf", "blocklab-transfer.json", "qa-report.json"):
            self.assertTrue((poc_dir / name).is_file(), f"Missing POC artifact: {name}")
        qa = json.loads((poc_dir / "qa-report.json").read_text(encoding="utf-8"))
        self.assertEqual(qa["priority_asset_types_covered"], 16)
        self.assertEqual(qa["priority_asset_types_total"], 16)
        self.assertEqual(len(qa["fitted_curb_returns"]), 4)
        self.assertGreaterEqual(qa["normalization_actions"]["faded_solid_bridged"], 2)
        self.assertGreaterEqual(qa["normalization_actions"]["broken_pattern_regularized"], 4)
        dxf = (poc_dir / "existing-conditions.dxf").read_text(encoding="utf-8")
        self.assertIn("AC1015", dxf)
        self.assertIn("\n42\n", dxf)

    def test_poc_interactive_workbench_and_blocklab_handoff(self):
        page_errors: list[str] = []
        poc_console_errors: list[str] = []
        with sync_playwright() as p:
            browser = p.chromium.launch(
                executable_path=CHROME_PATH if Path(CHROME_PATH).is_file() else None,
                headless=True,
                args=["--no-sandbox"],
            )
            try:
                page = browser.new_page(viewport={"width": 1440, "height": 900})
                page.on("pageerror", lambda e: page_errors.append(f"pageerror: {e}"))
                page.on("console", lambda m: poc_console_errors.append(f"console.{m.type}: {m.text}") if m.type == "error" and "/poc/" in page.url else None)

                page.goto(f"http://127.0.0.1:{self.port}/poc/", wait_until="networkidle")
                page.wait_for_function("window.__SDS_POC_READY === true", timeout=10000)

                # 1. KPI verification, single-row top bar & zero overflow
                self.assertEqual(page.locator("#badgeCoverage").inner_text().strip(), "16/16")
                self.assertEqual(page.locator("#kpiRaw").inner_text().strip(), "83")
                self.assertEqual(page.locator("#kpiNorm").inner_text().strip(), "79")
                self.assertEqual(page.locator("#kpiArcs").inner_text().strip(), "4")
                self.assertEqual(page.locator(".asset-row").count(), 16)
                self.assertLessEqual(page.evaluate("document.querySelector('.poc-bar').getBoundingClientRect().height"), 52)
                self.assertLessEqual(page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth"), 1)

                if SHOT_DIR:
                    SHOT_DIR.mkdir(parents=True, exist_ok=True)
                    page.screenshot(path=str(SHOT_DIR / "poc_desktop_overlay.png"))

                # 2. Inspect NE 20' Circular Curb Return Arc
                page.click("[data-jump='curb_arc']")
                insp_text = page.locator("#inspectorBody").inner_text()
                self.assertIn("circular_arc_return_fitted", insp_text)
                self.assertIn("19.88 ft", insp_text)

                # 3. Inspect Signpost -> follow clickable relationship link to R2-1 sign + verify official SVG face
                page.click("[data-jump='signpost']")
                self.assertIn("panel_ids", page.locator("#inspectorBody").inner_text())
                page.locator(".rel-btn", has_text="R2-1").first.click()
                page.wait_for_timeout(150)
                sign_insp = page.locator("#inspectorBody").inner_text()
                self.assertIn("R2-1", sign_insp)
                self.assertIn("validated_mutcd_catalog_sign", sign_insp)
                svg_ok = page.evaluate("""() => {
                    const img = document.querySelector('.insp-art img');
                    return Boolean(img && img.complete && img.naturalWidth > 0);
                }""")
                self.assertTrue(svg_ok, "Official R2-1 SVG sign face must load in POC inspector")

                if SHOT_DIR:
                    page.screenshot(path=str(SHOT_DIR / "poc_desktop_inspector_sign.png"))

                # 4. Inspect Deduplicated LADOT + OSM signal pole (2 raw observations)
                page.click("[data-jump='dedup_pole']")
                pole_insp = page.locator("#inspectorBody").inner_text()
                self.assertIn("LADOT ATSAC Signal Inventory", pole_insp)
                self.assertIn("OpenStreetMap (Overpass)", pole_insp)
                self.assertIn("TRACEABLE RAW OBSERVATIONS (2)", pole_insp.upper())

                # 5. Toggle Normalized Engineering + Paper Space
                page.click("#modeNormalized")
                page.click("#btnPaperMode")
                page.wait_for_timeout(150)
                if SHOT_DIR:
                    page.screenshot(path=str(SHOT_DIR / "poc_desktop_paper.png"))

                # 6. Mobile 390x844 overflow check
                page.set_viewport_size({"width": 390, "height": 844})
                page.wait_for_timeout(150)
                self.assertLessEqual(page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth"), 1)
                self.assertEqual(poc_console_errors, [], f"POC console errors: {poc_console_errors}")

                # 7. One-click handoff into BlockLab CAD Workspace
                page.set_viewport_size({"width": 1440, "height": 900})
                page.click("#btnOpenBlocklab")
                page.wait_for_url("**/blocklab/#workspace&import=map", timeout=10000)
                page.wait_for_timeout(500)
                cad_state = page.evaluate("""() => ({
                    items: ws.items.length,
                    crs: ws.mapAttribution?.crs,
                    arcCount: ws.items.filter(it => it.kind === 'polygon' && Array.isArray(it.bulges) && it.bulges.some(b => Math.abs(b) > 0.2)).length,
                    layers: ws.layers.map(l => l.name)
                })""")
                self.assertGreaterEqual(cad_state["items"], 85)
                self.assertEqual(cad_state["crs"], "EPSG:2229")
                self.assertEqual(cad_state["arcCount"], 4)
                for lyr in ("E-CURB", "E-XWALK", "E-PMARK-CL", "E-MAST-ARM", "E-CURB-COLOR", "E-SIDEWALK-ABSENT", "E-SIDEWALK-OCCLUDED"):
                    self.assertIn(lyr, cad_state["layers"])
                if SHOT_DIR:
                    page.screenshot(path=str(SHOT_DIR / "poc_blocklab_handoff.png"))

                self.assertEqual(page_errors, [], f"POC/BlockLab pageerrors: {page_errors}")
            finally:
                browser.close()


if __name__ == "__main__":
    unittest.main()
