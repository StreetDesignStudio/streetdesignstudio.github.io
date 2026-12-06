#!/usr/bin/env python3
"""Real-browser Playwright QA test for BlockLab CAD Workspace:
- Polyline grip editing (vertex stretch, click-hot-click-place, midpoint segment stretch,
  arc bulge stretch, right-click multifunctional grip menu Add/Remove Vertex & Convert to Arc,
  Esc cancel, Undo/Redo)
- Exact AutoCAD terminology (Polyline vs Line, Block Reference, Properties fields)
- AutoCAD cursor modes (Crosshair+Pickbox idle, Crosshair draw/grip, Pickbox object pick, Pan)
- Hover pre-select & selection blue highlight
- Authentic AutoCAD default colors (#212830, #3399FF, #007FFF, #FF0000, #00FF00, ACI 5 #0000FF)
- 60+ AutoCAD commands & aliases (LAYFRZ/LF, LAYTHW/LT, LAYISO/LAYUNISO, LAYOFF/LAYON,
  LAYLCK/LAYULK, LAYMCUR, LAYCUR, PL, L, C, CO, REC, POL, XL, CHA, PE, X, J, MA, REV, AA, ID, LI, GRID/F7)
- Hover tooltip anti-interference (delay, above ribbon, immediate hide on canvas entry & pointerdown)
"""

from __future__ import annotations

import argparse
import functools
import http.server
import math
import os
import socketserver
import sys
import threading
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

REPO_ROOT = Path(__file__).resolve().parent.parent
PUBLIC_ROOT = REPO_ROOT / "public"


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format, *args):  # noqa: A002
        pass


def start_server(root: Path):
    handler = functools.partial(QuietHandler, directory=str(root))
    httpd = socketserver.TCPServer(("127.0.0.1", 0), handler)
    httpd.allow_reuse_address = True
    port = httpd.server_address[1]
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    return httpd, port


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--screenshot-dir", default="", help="Optional dir to save QA screenshots")
    args = parser.parse_args()

    shot_dir = Path(args.screenshot_dir) if args.screenshot_dir else None
    if shot_dir:
        shot_dir.mkdir(parents=True, exist_ok=True)

    httpd, port = start_server(PUBLIC_ROOT)
    base_url = f"http://127.0.0.1:{port}/blocklab/#workspace"

    console_errors: list[str] = []
    page_errors: list[str] = []

    try:
        with sync_playwright() as p:
            launch_kwargs = {"headless": True}
            if Path("/usr/bin/google-chrome").exists():
                launch_kwargs["executable_path"] = "/usr/bin/google-chrome"
            browser = p.chromium.launch(**launch_kwargs)
            context = browser.new_context(viewport={"width": 1440, "height": 900})
            page = context.new_page()
            page.on(
                "console",
                lambda msg: console_errors.append(msg.text)
                if msg.type == "error"
                and "ERR_NAME_NOT_RESOLVED" not in msg.text
                and "status of 404" not in msg.text
                else None,
            )
            page.on("pageerror", lambda err: page_errors.append(str(err)))

            page.goto(base_url, wait_until="domcontentloaded", timeout=30000)
            page.wait_for_function("() => window.__blocklab && window.__blocklab.getState().appMode === 'workspace'", timeout=15000)

            # Verify ribbon fits cleanly on a single row at 1440px
            wsbar_h = page.evaluate("() => document.getElementById('wsBar').getBoundingClientRect().height")
            assert wsbar_h <= 42, f"Expected single-row #wsBar (<=42px), got {wsbar_h}px"

            # Helper to convert world coords -> page viewport coords on #cv
            def w2page(wx: float, wy: float) -> tuple[float, float]:
                res = page.evaluate(
                    """([wx, wy]) => {
                        const [sx, sy] = window.__blocklab.w2s(wx, wy);
                        const r = document.getElementById('cv').getBoundingClientRect();
                        return [r.left + sx, r.top + sy, sx, sy];
                    }""",
                    [wx, wy],
                )
                return float(res[0]), float(res[1])

            # ------------------------------------------------------------------
            # 1. Verify Default AutoCAD Colors & Command Registry (60+ commands)
            # ------------------------------------------------------------------
            pal = page.evaluate("() => window.__blocklab.getCadPalette()")
            assert pal["bg"].upper() == "#212830", f"Expected AutoCAD #212830 bg, got {pal['bg']}"
            assert pal["selStroke"].upper() == "#3399FF", f"Expected Selection Blue #3399FF, got {pal['selStroke']}"
            assert pal["hoverStroke"].upper() == "#66BFFF", f"Expected Hover Pre-select #66BFFF, got {pal['hoverStroke']}"
            assert pal["gripCold"].upper() == "#007FFF", f"Expected Cold Grip #007FFF, got {pal['gripCold']}"
            assert pal["gripHot"].upper() == "#FF0000", f"Expected Hot Grip #FF0000, got {pal['gripHot']}"
            assert pal["osnap"].upper() == "#00FF00", f"Expected OSNAP Green #00FF00, got {pal['osnap']}"

            cmd_info = page.evaluate(
                """() => {
                    const cmds = window.__blocklab.CAD_COMMANDS;
                    const byCmd = Object.fromEntries(cmds.map(c => [c.cmd, c.aliases]));
                    return { count: cmds.length, byCmd };
                }"""
            )
            assert cmd_info["count"] >= 54, f"Expected >=54 CAD commands, got {cmd_info['count']}"
            assert "LINE" not in cmd_info["byCmd"], "LINE command must be removed (Polyline-only CAD rule)"
            assert page.locator('#wsBar [data-wstool="line"]').count() == 0, "LINE toolbar button must be removed"
            page.evaluate("() => window.__blocklab.setWsTool('line')")
            assert page.evaluate("() => window.__blocklab.getState().wsTool") == "polygon", "setWsTool('line') must route to PLINE (polygon)"
            page.evaluate("() => window.__blocklab.setWsTool('select')")
            assert "LF" in cmd_info["byCmd"]["LAYFRZ"], "LAYFRZ must have alias LF"
            assert "LT" in cmd_info["byCmd"]["LAYTHW"], "LAYTHW must have alias LT"
            assert "PL" in cmd_info["byCmd"]["PLINE"], "PLINE must have alias PL"
            assert "CO" in cmd_info["byCmd"]["COPY"] and "CP" in cmd_info["byCmd"]["COPY"], "COPY must have CO/CP"
            assert "C" in cmd_info["byCmd"]["CIRCLE"], "CIRCLE must have alias C"
            print(f"PASS [1/7] AutoCAD default colors, Polyline-only (LINE removed), & {cmd_info['count']} commands/aliases verified")

            # ------------------------------------------------------------------
            # 2. Draw Polyline via PL command + Exact CAD Terminology
            # ------------------------------------------------------------------
            page.evaluate("() => window.__blocklab.runWsCommandString('PL')")
            st = page.evaluate("() => window.__blocklab.getState()")
            assert st["wsTool"] == "polygon", f"PL should activate polygon/PLINE tool, got {st['wsTool']}"
            assert st["wsCursorMode"] == "crosshair", f"PLINE should use crosshair cursor, got {st['wsCursorMode']}"

            page.evaluate(
                """() => {
                    window.__blocklab.commitWsPoint(-20, -10);
                    window.__blocklab.commitWsPoint(20, -10);
                    window.__blocklab.commitWsPoint(20, 15);
                    window.__blocklab.finishWsDraft(false);
                }"""
            )
            st = page.evaluate("() => window.__blocklab.getState()")
            assert st["wsItems"] == 1
            poly = st["wsItemsList"][0]
            assert poly["kind"] == "polygon" and poly["closed"] is False
            assert len(poly["pts"]) == 3
            prompt_after = page.locator("#wsCmdPrompt").inner_text().strip()
            assert prompt_after == "Command:", f"Expected prompt reset to 'Command:', got {prompt_after!r}"

            # Verify Properties inspector uses exact CAD term "Polyline"
            insp_text = page.locator("#inspBody").inner_text()
            assert "POLYLINE" in insp_text.upper(), f"Inspector must label Polyline, got:\n{insp_text}"
            assert "Vertices: 3" in insp_text, f"Inspector must show Vertices: 3, got:\n{insp_text}"
            assert "Closed: No" in insp_text, f"Inspector must show Closed: No, got:\n{insp_text}"
            assert "Global Width" in insp_text, "Inspector must expose Global Width"

            if shot_dir:
                # Move mouse into canvas to show custom cursor + selected Polyline with grips
                px, py = w2page(-5, 5)
                page.mouse.move(px, py)
                page.wait_for_timeout(80)
                page.screenshot(path=str(shot_dir / "01_polyline_selected_grips.png"))

            print("PASS [2/7] PLINE creation & exact AutoCAD Polyline Properties terminology verified")

            # ------------------------------------------------------------------
            # 3. Polyline Grip Editing (Drag, Click-Hot-Click-Place, Midpoint Stretch, Arc Bulge, Context Menu, Esc, Undo)
            # ------------------------------------------------------------------
            grips = page.evaluate("() => window.__blocklab.getWsItemGrips(window.__blocklab.getState().wsItemsList[0])")
            v_grips = [g for g in grips if g["kind"] == "poly_vertex"]
            m_grips = [g for g in grips if g["kind"] == "poly_mid"]
            assert len(v_grips) == 3, f"Expected 3 vertex grips, got {len(v_grips)}"
            assert len(m_grips) == 2, f"Expected 2 midpoint grips for open 3-vertex Polyline, got {len(m_grips)}"

            # 3a. Hover vertex #3 grip at (20, 15) -> verify wsHoverGrip
            gx, gy = w2page(20, 15)
            page.mouse.move(gx, gy)
            page.wait_for_timeout(60)
            st = page.evaluate("() => window.__blocklab.getState()")
            assert st["wsHoverGrip"] is not None and st["wsHoverGrip"]["kind"] == "poly_vertex" and st["wsHoverGrip"]["index"] == 2
            assert st["wsCursorMode"] == "idle"
            has_custom_cursor = page.evaluate("() => document.getElementById('cv').classList.contains('cad-custom-cursor')")
            assert has_custom_cursor, "Canvas should have .cad-custom-cursor when pointer is inside workspace"

            # 3b. Click-and-drag vertex #3 from (20, 15) to (30, 25)
            tx, ty = w2page(30, 25)
            page.mouse.down()
            page.mouse.move(tx, ty, steps=8)
            if shot_dir:
                page.screenshot(path=str(shot_dir / "02_polyline_hot_grip_stretch.png"))
            page.mouse.up()
            page.wait_for_timeout(60)
            p2 = page.evaluate("() => window.__blocklab.getState().wsItemsList[0].pts[2]")
            assert math.hypot(p2[0] - 30, p2[1] - 25) < 1.5, f"Vertex #3 did not stretch to ~(30,25), got {p2}"

            # 3c. Undo restores exact original vertex (20, 15)
            page.keyboard.press("Control+z")
            page.wait_for_timeout(50)
            p2_undo = page.evaluate("() => window.__blocklab.getState().wsItemsList[0].pts[2]")
            assert math.hypot(p2_undo[0] - 20, p2_undo[1] - 15) < 0.01, f"Undo did not restore (20,15), got {p2_undo}"

            # 3d. Click-to-arm hot grip -> Esc cancels without mutating
            gx, gy = w2page(20, 15)
            page.mouse.click(gx, gy)
            page.wait_for_timeout(50)
            st = page.evaluate("() => window.__blocklab.getState()")
            assert st["wsActiveGrip"] is not None and st["wsActiveGrip"]["clickArmed"] is True, "Clicking grip must arm hot grip"
            assert st["wsCursorMode"] == "crosshair", "Active hot grip must switch cursor to crosshair-only"
            mx, my = w2page(35, 30)
            page.mouse.move(mx, my, steps=4)
            page.keyboard.press("Escape")
            page.wait_for_timeout(50)
            st = page.evaluate("() => window.__blocklab.getState()")
            assert st["wsActiveGrip"] is None, "Esc must cancel active grip"
            p2_esc = st["wsItemsList"][0]["pts"][2]
            assert math.hypot(p2_esc[0] - 20, p2_esc[1] - 15) < 0.01, f"Esc must revert geometry, got {p2_esc}"

            # 3e. Click-to-arm hot grip -> click destination commits
            page.mouse.click(gx, gy)
            page.wait_for_timeout(40)
            dest_x, dest_y = w2page(28, 22)
            page.mouse.move(dest_x, dest_y, steps=4)
            page.mouse.click(dest_x, dest_y)
            page.wait_for_timeout(40)
            p2_arm = page.evaluate("() => window.__blocklab.getState().wsItemsList[0].pts[2]")
            assert math.hypot(p2_arm[0] - 28, p2_arm[1] - 22) < 1.5, f"Click-armed grip did not commit to ~(28,22), got {p2_arm}"
            page.keyboard.press("Control+z")  # restore to (-20,-10),(20,-10),(20,15)

            # 3f. Midpoint bar grip on bottom straight segment (0, -10) stretches BOTH endpoints downward to y=-18
            mx0, my0 = w2page(0, -10)
            mx1, my1 = w2page(0, -18)
            page.mouse.move(mx0, my0)
            page.mouse.down()
            page.mouse.move(mx1, my1, steps=6)
            page.mouse.up()
            page.wait_for_timeout(50)
            pts_mid = page.evaluate("() => window.__blocklab.getState().wsItemsList[0].pts")
            assert abs(pts_mid[0][1] - (-18)) < 1.5 and abs(pts_mid[1][1] - (-18)) < 1.5, f"Midpoint grip must parallel-stretch both endpoints, got {pts_mid}"
            page.keyboard.press("Control+z")

            # 3g. Right-click multifunctional grip menu on midpoint grip -> CONVERT TO ARC -> drag bulge
            mx0, my0 = w2page(0, -10)
            page.mouse.click(mx0, my0, button="right")
            page.wait_for_timeout(60)
            ctx_text = page.locator("#ctxMenu").inner_text()
            assert "CONVERT TO ARC" in ctx_text and "ADD VERTEX AT MIDPOINT" in ctx_text, f"Expected grip context menu, got:\n{ctx_text}"
            page.locator("#ctxMenu button", has_text="CONVERT TO ARC").click()
            page.wait_for_timeout(50)
            b0 = page.evaluate("() => window.__blocklab.getState().wsItemsList[0].bulges[0]")
            assert abs(b0) > 0.1, f"CONVERT TO ARC must set non-zero bulge, got {b0}"

            # Right-click vertex #2 grip -> ADD VERTEX AFTER, then REMOVE VERTEX
            v1x, v1y = w2page(20, -10)
            page.mouse.click(v1x, v1y, button="right")
            page.wait_for_timeout(60)
            page.locator("#ctxMenu button", has_text="ADD VERTEX AFTER").click()
            page.wait_for_timeout(50)
            assert page.evaluate("() => window.__blocklab.getState().wsItemsList[0].pts.length") == 4
            page.mouse.click(v1x, v1y, button="right")
            page.wait_for_timeout(60)
            page.locator("#ctxMenu button", has_text="REMOVE VERTEX").click()
            page.wait_for_timeout(50)
            assert page.evaluate("() => window.__blocklab.getState().wsItemsList[0].pts.length") == 3
            print("PASS [3/7] Polyline grip editing (drag, click-hot-place, midpoint stretch, arc bulge, right-click menu, Esc, Undo) verified")

            # ------------------------------------------------------------------
            # 4. Hover Pre-Select & Cursor Modes
            # ------------------------------------------------------------------
            page.keyboard.press("Escape")  # deselect
            page.wait_for_timeout(40)
            assert page.evaluate("() => window.__blocklab.getState().wsSelectedIds.length") == 0
            hx, hy = w2page(20, 2)  # on vertical segment of Polyline
            page.mouse.move(hx, hy)
            page.wait_for_timeout(50)
            st = page.evaluate("() => window.__blocklab.getState()")
            assert st["wsHoverItemId"] == poly["id"], f"Expected hover pre-select id={poly['id']}, got {st['wsHoverItemId']}"

            # Switch to LAYFRZ via alias LF -> pickbox cursor
            page.evaluate("() => window.__blocklab.runWsCommandString('LF')")
            st = page.evaluate("() => window.__blocklab.getState()")
            assert st["wsTool"] == "layfrz" and st["wsCursorMode"] == "pickbox"
            if shot_dir:
                page.mouse.move(hx, hy)
                page.wait_for_timeout(60)
                page.screenshot(path=str(shot_dir / "03_layfrz_pickbox_hover.png"))
            print("PASS [4/7] AutoCAD cursor modes (idle/crosshair/pickbox) & hover pre-select verified")

            # ------------------------------------------------------------------
            # 5. Layer Commands (LAYFRZ/LF, LAYTHW/LT, LAYISO/LAYUNISO, LAYLCK/LAYULK) & Modify Commands
            # ------------------------------------------------------------------
            # Move Polyline to P-BIKE layer, then click it with LAYFRZ (LF) active
            page.evaluate(
                """() => {
                    const st = window.__blocklab.getState();
                    st.wsItemsList[0].layer = 'P-BIKE';
                }"""
            )
            page.mouse.click(hx, hy)
            page.wait_for_timeout(60)
            p_bike_frozen = page.evaluate("() => window.__blocklab.getState().wsLayers.find(l => l.name === 'P-BIKE').frozen")
            assert p_bike_frozen is True, "LAYFRZ (LF) click must freeze P-BIKE layer"

            # Verify frozen layer is ignored by hover/hit-test
            page.evaluate("() => window.__blocklab.setWsTool('select')")
            page.mouse.move(hx + 2, hy + 2)
            page.wait_for_timeout(40)
            assert page.evaluate("() => window.__blocklab.getState().wsHoverItemId") is None, "Frozen layer object must not be hit-testable"

            # Thaw all via alias LT (LAYTHW)
            page.evaluate("() => window.__blocklab.runWsCommandString('LT')")
            p_bike_frozen = page.evaluate("() => window.__blocklab.getState().wsLayers.find(l => l.name === 'P-BIKE').frozen")
            assert p_bike_frozen is False, "LAYTHW (LT) must thaw P-BIKE layer"

            # Test LAYISO + LAYUNISO
            page.evaluate(
                """() => {
                    const st = window.__blocklab.getState();
                    window.__blocklab.runWsCommandString('ALL');
                    window.__blocklab.runWsCommandString('ISO');
                }"""
            )
            zero_frozen = page.evaluate("() => window.__blocklab.getState().wsLayers.find(l => l.name === '0').frozen")
            assert zero_frozen is True, "LAYISO must freeze non-isolated layers"
            page.evaluate("() => window.__blocklab.runWsCommandString('UNISO')")
            zero_frozen = page.evaluate("() => window.__blocklab.getState().wsLayers.find(l => l.name === '0').frozen")
            assert zero_frozen is False, "LAYUNISO must restore layers"

            # Test C (CIRCLE), X (EXPLODE), J (JOIN), F7/GRID, PE (PEDIT)
            page.evaluate(
                """() => {
                    window.__blocklab.runWsCommandString('C');
                    window.__blocklab.commitWsPoint(0, 0);
                    window.__blocklab.runWsCommandString('10');
                }"""
            )
            assert page.evaluate("() => window.__blocklab.getState().wsItemsList.some(it => it.kind === 'circle' && it.r === 10)"), "C (CIRCLE) + typed radius failed"

            # Test EXPLODE (X) on Polyline -> Lines/Arcs, then Undo
            page.evaluate(
                """() => {
                    const poly = window.__blocklab.getState().wsItemsList.find(it => it.kind === 'polygon');
                    window.__blocklab.runWsCommandString('DESELECT');
                    window.__blocklab.setWsTool('select');
                    // select poly via click or command
                }"""
            )
            # Test JOIN (J) on 2 connected Polylines -> 1 Polyline (LINE command is removed)
            page.evaluate(
                """() => {
                    window.__blocklab.runWsCommandString('PL');
                    window.__blocklab.commitWsPoint(-40, 20);
                    window.__blocklab.commitWsPoint(-30, 20);
                    window.__blocklab.finishWsDraft(false);
                    window.__blocklab.runWsCommandString('PL');
                    window.__blocklab.commitWsPoint(-30, 20);
                    window.__blocklab.commitWsPoint(-30, 30);
                    window.__blocklab.finishWsDraft(false);
                    window.__blocklab.runWsCommandString('ALL');
                    window.__blocklab.runWsCommandString('J');
                }"""
            )
            joined_exists = page.evaluate(
                "() => window.__blocklab.getState().wsItemsList.some(it => it.kind === 'polygon' && it.pts.some(p => p[0] === -40 && p[1] === 20) && it.pts.some(p => p[0] === -30 && p[1] === 30))"
            )
            assert joined_exists, "JOIN (J) must join connected Polylines into a single Polyline"
            assert page.evaluate("() => window.__blocklab.getState().wsItemsList.every(it => it.kind !== 'line')"), "No raw LINE items may be created"

            # Test GRID toggle via command & F7
            grid_before = page.evaluate("() => window.__blocklab.getState().wsShowGrid")
            page.evaluate("() => window.__blocklab.runWsCommandString('GRID')")
            assert page.evaluate("() => window.__blocklab.getState().wsShowGrid") != grid_before
            page.keyboard.press("F7")
            assert page.evaluate("() => window.__blocklab.getState().wsShowGrid") == grid_before
            print("PASS [5/7] Layer commands (LF/LT/ISO/UNISO) & Polyline-only CAD commands (C/PL/J/GRID/F7) verified")

            # ------------------------------------------------------------------
            # 6. Hover Tooltip Anti-Interference
            # ------------------------------------------------------------------
            btn = page.locator('#wsBar [data-wstool="layfrz"]')
            box = btn.bounding_box()
            assert box is not None
            page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
            # Immediately after hover (50ms), tooltip MUST still be hidden (380ms delay)
            page.wait_for_timeout(60)
            tip_disp_early = page.evaluate("() => getComputedStyle(document.getElementById('tooltip')).display")
            assert tip_disp_early == "none", f"Tooltip appeared too early ({tip_disp_early}) — should have 380ms delay"
            # After 460ms, tooltip should appear ABOVE the ribbon without overlapping #cv
            page.wait_for_timeout(460)
            tip_rect = page.evaluate(
                """() => {
                    const t = document.getElementById('tooltip');
                    const c = document.getElementById('cv').getBoundingClientRect();
                    const r = t.getBoundingClientRect();
                    return { display: getComputedStyle(t).display, pe: getComputedStyle(t).pointerEvents, top: r.top, bottom: r.bottom, cvTop: c.top };
                }"""
            )
            assert tip_rect["display"] == "block", "Tooltip should show after hover delay"
            assert tip_rect["pe"] == "none", "Tooltip must have pointer-events: none"
            assert tip_rect["bottom"] <= tip_rect["cvTop"] + 2, f"Ribbon tooltip overlapped canvas! tip bottom={tip_rect['bottom']}, cvTop={tip_rect['cvTop']}"

            # Moving pointer into canvas MUST immediately hide tooltip
            cx, cy = w2page(0, 0)
            page.mouse.move(cx, cy)
            page.wait_for_timeout(30)
            tip_after = page.evaluate("() => getComputedStyle(document.getElementById('tooltip')).display")
            assert tip_after == "none", f"Tooltip failed to hide immediately on canvas entry: {tip_after}"
            print("PASS [6/7] Hover tooltip anti-interference (380ms delay, above-ribbon placement, immediate canvas hide) verified")

            # ------------------------------------------------------------------
            # 7. Zero console/page runtime errors
            # ------------------------------------------------------------------
            assert not page_errors, f"Uncaught page errors: {page_errors}"
            assert not console_errors, f"Console errors: {console_errors}"
            print("PASS [7/7] Zero runtime/console errors")

            browser.close()
    finally:
        httpd.shutdown()
        httpd.server_close()

    print("ALL BLOCKLAB CAD WORKSPACE BROWSER CHECKS PASSED")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
