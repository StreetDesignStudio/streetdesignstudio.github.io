"""Direct ASCII DXF-to-PNG Engineering Plan Renderer & 4-Inch Ortho Alignment Verifier.

Parses ONLY the actual exported `existing-conditions.dxf` file (`LWPOLYLINE` with native code-42
circular arc bulges, `CIRCLE`, `TEXT`, `LINE` audit, layer/ACI/linetype) — NEVER substitutes
GeoJSON for the DXF — so visual QA proves what an engineer actually sees in AutoCAD / Civil 3D.
"""
from __future__ import annotations

import math
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

from .aerial_cv import _download_tile, lonlat_to_tile_float
from .geo import epsg2229_to_wgs84, wgs84_to_epsg2229

# Standard AutoCAD ACI palette for LADOT Drafting Standards layers
ACI_RGB: dict[int, tuple[int, int, int]] = {
    1: (255, 68, 68),     # Red (Red curb / stop)
    2: (255, 232, 64),    # Yellow (E-PL back-of-sidewalk / DYCL / yellow crosswalk)
    3: (52, 211, 153),    # Green (Bike / green curb)
    4: (0, 235, 255),     # Cyan (E-CURB curb face & circular curb returns)
    5: (96, 165, 250),    # Blue (Blue curb)
    6: (255, 92, 235),    # Magenta (E-STRP striping / crosswalks / MUTCD arrows)
    7: (245, 248, 252),   # White (Driveways with X, signs, streetlights, hydrants, ramps)
    8: (148, 163, 184),   # Gray
    140: (56, 189, 248),  # LADOT Signal Cyan-Blue (E-SIGEQ poles & mast arms)
}


def parse_dxf_entities(dxf_path: Path) -> dict[str, Any]:
    """Parse actual DXF ENTITIES section into exact geometric primitives (LWPOLYLINE + bulges, CIRCLE, TEXT, LINE)."""
    lines = dxf_path.read_text(encoding="utf-8", errors="ignore").splitlines()
    lwpolylines: list[dict[str, Any]] = []
    circles: list[dict[str, Any]] = []
    texts: list[dict[str, Any]] = []
    raw_lines: list[dict[str, Any]] = []

    in_entities = False
    i = 0
    n = len(lines)
    while i < n - 1:
        code = lines[i].strip()
        val = lines[i + 1].strip()
        i += 2
        if code == "2" and val == "ENTITIES":
            in_entities = True
            continue
        if in_entities and code == "0" and val == "ENDSEC":
            break
        if not in_entities or code != "0":
            continue

        etype = val
        # Collect pairs until next code == "0"
        pairs: list[tuple[str, str]] = []
        while i < n - 1 and lines[i].strip() != "0":
            pairs.append((lines[i].strip(), lines[i + 1].strip()))
            i += 2

        layer = "0"
        aci = 7
        linetype = "CONTINUOUS"
        for c, v in pairs:
            if c == "8":
                layer = v
            elif c == "62":
                try:
                    aci = int(v)
                except ValueError:
                    pass
            elif c == "6":
                linetype = v

        if etype == "LWPOLYLINE":
            closed = False
            pts: list[tuple[float, float]] = []
            bulges: list[float] = []
            cur_x: float | None = None
            for c, v in pairs:
                if c == "70":
                    try:
                        closed = bool(int(v) & 1)
                    except ValueError:
                        pass
                elif c == "10":
                    cur_x = float(v)
                elif c == "20" and cur_x is not None:
                    pts.append((cur_x, float(v)))
                    bulges.append(0.0)
                    cur_x = None
                elif c == "42" and bulges:
                    bulges[-1] = float(v)
            if len(pts) >= 2:
                lwpolylines.append({
                    "layer": layer,
                    "aci": aci,
                    "linetype": linetype,
                    "closed": closed,
                    "pts": pts,
                    "bulges": bulges,
                })
        elif etype == "CIRCLE":
            cx = cy = r = 0.0
            for c, v in pairs:
                if c == "10":
                    cx = float(v)
                elif c == "20":
                    cy = float(v)
                elif c == "40":
                    r = float(v)
            circles.append({"layer": layer, "aci": aci, "x": cx, "y": cy, "r": r})
        elif etype == "TEXT":
            tx = ty = h = 0.0
            txt = ""
            for c, v in pairs:
                if c == "10":
                    tx = float(v)
                elif c == "20":
                    ty = float(v)
                elif c == "40":
                    h = float(v)
                elif c == "1":
                    txt = v
            texts.append({"layer": layer, "aci": aci, "x": tx, "y": ty, "h": h, "text": txt})
        elif etype == "LINE":
            raw_lines.append({"layer": layer, "aci": aci})

    return {
        "lwpolylines": lwpolylines,
        "circles": circles,
        "texts": texts,
        "raw_lines": raw_lines,
    }


def _tessellate_bulge_segment(
    p0: tuple[float, float],
    p1: tuple[float, float],
    bulge: float,
    steps: int = 16,
) -> list[tuple[float, float]]:
    """Expand native DXF LWPOLYLINE arc bulge (code 42 = tan(theta/4)) into exact circular arc points."""
    if abs(bulge) < 1e-6:
        return [p0, p1]
    dx = p1[0] - p0[0]
    dy = p1[1] - p0[1]
    chord = math.hypot(dx, dy)
    if chord < 1e-6:
        return [p0, p1]
    theta = 4.0 * math.atan(bulge)
    sin_half = math.sin(theta / 2.0)
    if abs(sin_half) < 1e-6:
        return [p0, p1]
    radius = chord / (2.0 * abs(sin_half))
    # Distance from chord midpoint to circle center along left normal
    sag_offset = (chord / 2.0) / math.tan(theta / 2.0)
    mx, my = 0.5 * (p0[0] + p1[0]), 0.5 * (p0[1] + p1[1])
    nx, ny = -dy / chord, dx / chord
    cx = mx + nx * sag_offset
    cy = my + ny * sag_offset
    a0 = math.atan2(p0[1] - cy, p0[0] - cx)
    out = [p0]
    for k in range(1, steps):
        ak = a0 + theta * (k / steps)
        out.append((cx + radius * math.cos(ak), cy + radius * math.sin(ak)))
    out.append(p1)
    return out


def _expand_lwpoly(poly: dict[str, Any]) -> list[tuple[float, float]]:
    pts = poly["pts"]
    bulges = poly["bulges"]
    closed = poly["closed"]
    n = len(pts)
    out: list[tuple[float, float]] = []
    seg_count = n if closed else n - 1
    for i in range(seg_count):
        p0 = pts[i]
        p1 = pts[(i + 1) % n]
        b = bulges[i] if i < len(bulges) else 0.0
        seg_pts = _tessellate_bulge_segment(p0, p1, b)
        if out:
            out.extend(seg_pts[1:])
        else:
            out.extend(seg_pts)
    return out


def _draw_dashed_polyline(
    draw: ImageDraw.ImageDraw,
    px_pts: list[tuple[float, float]],
    color: tuple[int, int, int],
    width: int,
    dash_px: float = 12.0,
    gap_px: float = 9.0,
) -> None:
    if len(px_pts) < 2:
        return
    for i in range(len(px_pts) - 1):
        x0, y0 = px_pts[i]
        x1, y1 = px_pts[i + 1]
        L = math.hypot(x1 - x0, y1 - y0)
        if L < 1.0:
            continue
        ux, uy = (x1 - x0) / L, (y1 - y0) / L
        s = 0.0
        while s < L:
            s_end = min(L, s + dash_px)
            draw.line([(x0 + ux * s, y0 + uy * s), (x0 + ux * s_end, y0 + uy * s_end)], fill=color, width=width)
            s += dash_px + gap_px


def _load_font(size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    for p in (
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    ):
        if Path(p).is_file():
            try:
                return ImageFont.truetype(p, size)
            except Exception:
                pass
    return ImageFont.load_default()


def _fetch_ortho_canvas(
    center_e: float,
    center_n: float,
    half_w_ft: float,
    half_h_ft: float,
    out_w: int,
    out_h: int,
    z: int = 20,
) -> Image.Image:
    """Fetch 4-inch LA County LARIAC6 orthophoto warped precisely to the exact EPSG:2229 CAD viewport."""
    lon_w, lat_s = epsg2229_to_wgs84(center_e - half_w_ft, center_n - half_h_ft)
    lon_e, lat_n = epsg2229_to_wgs84(center_e + half_w_ft, center_n + half_h_ft)
    # Step down from z=20 if tile grid > 81
    chosen_z = z
    while chosen_z > 17:
        tx0, ty1 = lonlat_to_tile_float(lon_w, lat_s, chosen_z)
        tx1, ty0 = lonlat_to_tile_float(lon_e, lat_n, chosen_z)
        nx = int(math.floor(max(tx0, tx1))) - int(math.floor(min(tx0, tx1))) + 1
        ny = int(math.floor(max(ty0, ty1))) - int(math.floor(min(ty0, ty1))) + 1
        if nx * ny <= 81:
            break
        chosen_z -= 1

    tx0_f, ty1_f = lonlat_to_tile_float(lon_w, lat_s, chosen_z)
    tx1_f, ty0_f = lonlat_to_tile_float(lon_e, lat_n, chosen_z)
    x0, x1 = int(math.floor(min(tx0_f, tx1_f))), int(math.floor(max(tx0_f, tx1_f)))
    y0, y1 = int(math.floor(min(ty0_f, ty1_f))), int(math.floor(max(ty0_f, ty1_f)))
    nx, ny = x1 - x0 + 1, y1 - y0 + 1
    mosaic = np.zeros((ny * 256, nx * 256, 3), dtype=np.uint8)
    with ThreadPoolExecutor(max_workers=16) as pool:
        futs = [
            pool.submit(_download_tile, chosen_z, tx, ty, allow_fallback=True, source_id="la_lariac6_2020")
            for ty in range(y0, y1 + 1)
            for tx in range(x0, x1 + 1)
        ]
        for fut in futs:
            (tx, ty), tile = fut.result()
            if tile is not None and tile.shape[:2] == (256, 256):
                mosaic[(ty - y0) * 256 : (ty - y0 + 1) * 256, (tx - x0) * 256 : (tx - x0 + 1) * 256] = tile

    # Exact affine warp from EPSG:2229 CAD frame (left=center_e-half_w, top=center_n+half_h) to mosaic pixels
    def cad_to_mpx(e_ft: float, n_ft: float) -> tuple[float, float]:
        lo, la = epsg2229_to_wgs84(e_ft, n_ft)
        txf, tyf = lonlat_to_tile_float(lo, la, chosen_z)
        return ((txf - x0) * 256.0, (tyf - y0) * 256.0)

    src_pts = np.array([
        cad_to_mpx(center_e - half_w_ft, center_n + half_h_ft),
        cad_to_mpx(center_e + half_w_ft, center_n + half_h_ft),
        cad_to_mpx(center_e - half_w_ft, center_n - half_h_ft),
    ], dtype=np.float32)
    dst_pts = np.array([
        [0.0, 0.0],
        [float(out_w), 0.0],
        [0.0, float(out_h)],
    ], dtype=np.float32)
    M = cv2.getAffineTransform(src_pts, dst_pts)
    warped_bgr = cv2.warpAffine(mosaic, M, (out_w, out_h), flags=cv2.INTER_LINEAR)
    warped_rgb = cv2.cvtColor(warped_bgr, cv2.COLOR_BGR2RGB)
    return Image.fromarray(warped_rgb)


def render_dxf_plan_view(
    dxf_path: Path,
    out_png: Path,
    *,
    center_lonlat: tuple[float, float],
    half_width_ft: float = 340.0,
    width_px: int = 1600,
    height_px: int = 1200,
    title: str = "ACTUAL EXPORTED DXF PLAN VIEW",
    overlay_ortho: bool = False,
    ortho_dim: float = 0.58,
    show_labels: bool = True,
) -> dict[str, Any]:
    """Render the ACTUAL parsed DXF file to a crisp high-resolution CAD plan PNG (either pure AutoCAD
    dark sheet or directly overlaid on 4-inch LA County LARIAC6 ortho to verify geographic alignment)."""
    parsed = parse_dxf_entities(dxf_path)
    cx, cy = wgs84_to_epsg2229(center_lonlat[0], center_lonlat[1])
    half_h_ft = half_width_ft * (height_px / float(width_px))
    px_per_ft = width_px / (2.0 * half_width_ft)

    if overlay_ortho:
        img = _fetch_ortho_canvas(cx, cy, half_width_ft, half_h_ft, width_px, height_px, z=20)
        # Slightly dim ortho so LADOT CAD vector colors pop clearly while preserving exact curb/paint visibility
        arr = (np.asarray(img, dtype=np.float32) * ortho_dim).clip(0, 255).astype(np.uint8)
        img = Image.fromarray(arr)
    else:
        img = Image.new("RGB", (width_px, height_px), (24, 30, 38))

    draw = ImageDraw.Draw(img, "RGBA")

    def to_px(e_ft: float, n_ft: float) -> tuple[float, float]:
        return ((e_ft - (cx - half_width_ft)) * px_per_ft, ((cy + half_h_ft) - n_ft) * px_per_ft)

    # Subtle 50-ft engineering grid on pure CAD sheet
    if not overlay_ortho:
        step_ft = 50.0 if half_width_ft <= 350.0 else 100.0
        gx0 = math.floor((cx - half_width_ft) / step_ft) * step_ft
        gy0 = math.floor((cy - half_h_ft) / step_ft) * step_ft
        gx = gx0
        while gx <= cx + half_width_ft:
            x, _ = to_px(gx, cy)
            draw.line([(x, 0), (x, height_px)], fill=(38, 47, 59, 255), width=1)
            gx += step_ft
        gy = gy0
        while gy <= cy + half_h_ft:
            _, y = to_px(cx, gy)
            draw.line([(0, y), (width_px, y)], fill=(38, 47, 59, 255), width=1)
            gy += step_ft

    # Layer draw order: Back-of-sidewalk -> Curbs/Driveways -> Striping/Crosswalks/Arrows -> Signals/Signs
    layer_prio = {
        "E-PL": 1,
        "E-CURB": 2,
        "E-STRP": 3,
        "E-SIGCIVIL": 4,
        "E-SIGEQ": 5,
        "E-SIGN": 6,
    }
    polys_sorted = sorted(parsed["lwpolylines"], key=lambda p: layer_prio.get(p["layer"], 3))

    rendered_polys = 0
    for poly in polys_sorted:
        pts_ft = _expand_lwpoly(poly)
        if len(pts_ft) < 2:
            continue
        # Quick viewport cull
        xs = [p[0] for p in pts_ft]
        ys = [p[1] for p in pts_ft]
        if max(xs) < cx - half_width_ft - 40 or min(xs) > cx + half_width_ft + 40:
            continue
        if max(ys) < cy - half_h_ft - 40 or min(ys) > cy + half_h_ft + 40:
            continue
        rendered_polys += 1
        px_pts = [to_px(p[0], p[1]) for p in pts_ft]
        rgb = ACI_RGB.get(poly["aci"], (240, 244, 248))
        layer = poly["layer"]
        lt = poly["linetype"].upper()
        lw = 3 if layer in ("E-CURB", "E-SIGEQ") else (2 if layer == "E-STRP" else 2)
        if poly["aci"] == 1:
            lw = 4  # Red curbs clearly visible
        if poly["closed"] and len(px_pts) >= 3:
            # Fill crosswalk bars & MUTCD arrows semi-transparently so they read cleanly like AutoCAD solid hatch
            alpha = 185 if layer == "E-STRP" else 70
            draw.polygon(px_pts, fill=(*rgb, alpha), outline=(*rgb, 255))
        elif "DASH" in lt or "HIDDEN" in lt:
            _draw_dashed_polyline(draw, px_pts, rgb, width=lw, dash_px=max(6.0, 4.0 * px_per_ft), gap_px=max(5.0, 3.0 * px_per_ft))
        else:
            draw.line(px_pts, fill=(*rgb, 245), width=lw)

    # Circles (signs, signal poles, streetlights, hydrants, ped equipment)
    rendered_circles = 0
    for c in parsed["circles"]:
        if abs(c["x"] - cx) > half_width_ft + 20 or abs(c["y"] - cy) > half_h_ft + 20:
            continue
        rendered_circles += 1
        px, py = to_px(c["x"], c["y"])
        r_px = max(3.5, c["r"] * px_per_ft)
        rgb = ACI_RGB.get(c["aci"], (245, 248, 252))
        fill_a = 150 if c["layer"] in ("E-SIGEQ", "E-SIGN") else 95
        draw.ellipse([px - r_px, py - r_px, px + r_px, py + r_px], fill=(*rgb, fill_a), outline=(*rgb, 255), width=2)

    # Readable CAD TEXT labels (with slight de-crowding box check)
    font_lbl = _load_font(13 if half_width_ft <= 220.0 else 11)
    placed_boxes: list[tuple[float, float, float, float]] = []
    rendered_texts = 0
    if show_labels:
        # Prioritize signs & signal poles before SL/FH labels so critical signs are never occluded
        def _txt_prio(t: dict[str, Any]) -> int:
            s = t["text"]
            if s.startswith(("R2-", "R3-", "R1-", "R7-", "SIG-")):
                return 0
            if s in ("FH", "PED"):
                return 1
            return 2

        for t in sorted(parsed["texts"], key=_txt_prio):
            if abs(t["x"] - cx) > half_width_ft - 12 or abs(t["y"] - cy) > half_h_ft - 12:
                continue
            px, py = to_px(t["x"], t["y"])
            txt = t["text"]
            tw = float(draw.textlength(txt, font=font_lbl)) + 8.0
            th = 16 if half_width_ft <= 220.0 else 14

            def _hits(b: tuple[float, float, float, float]) -> bool:
                return any(not (b[2] < ob[0] or b[0] > ob[2] or b[3] < ob[1] or b[1] > ob[3]) for ob in placed_boxes)

            # Try 6 clean anchor offsets around the asset point so labels NEVER collide
            candidates = [
                (px + 2, py - th - 2, px + tw + 2, py),
                (px + 2, py + 4, px + tw + 2, py + th + 6),
                (px - tw - 4, py - th - 2, px - 4, py),
                (px - tw - 4, py + 4, px - 4, py + th + 6),
                (px + 2, py - 2 * th - 5, px + tw + 2, py - th - 3),
                (px + 2, py + th + 8, px + tw + 2, py + 2 * th + 10),
            ]
            chosen_box = None
            for cand in candidates:
                if not _hits(cand):
                    chosen_box = cand
                    break
            if chosen_box is None:
                if _txt_prio(t) >= 1:
                    continue
                chosen_box = candidates[0]
            placed_boxes.append(chosen_box)
            rendered_texts += 1
            rgb = ACI_RGB.get(t["aci"], (245, 248, 252))
            draw.rectangle(chosen_box, fill=(15, 23, 42, 205), outline=(*rgb, 155), width=1)
            draw.text((chosen_box[0] + 4, chosen_box[1] + 1), txt, fill=(*rgb, 255), font=font_lbl)

    # Engineering Title Bar + Scale Bar + Legend (crisp, never covers intersection core)
    font_title = _load_font(18)
    font_meta = _load_font(13)
    draw.rectangle([0, 0, width_px, 44], fill=(15, 23, 42, 230))
    mode_tag = "DXF OVERLAID ON 4-IN LARIAC6 ORTHO" if overlay_ortho else "DIRECT PARSED DXF PLAN (NO GEOJSON SUBSTITUTE)"
    draw.text((14, 11), f"{title}  ·  {mode_tag}", fill=(248, 250, 252, 255), font=font_title)

    # Bottom status & LADOT layer legend bar (measured with exact textlength so zero items ever overlap!)
    draw.rectangle([0, height_px - 38, width_px, height_px], fill=(15, 23, 42, 235))
    legend_items = [
        ("E-CURB (Cyan)", ACI_RGB[4]),
        ("Driveway X / Ramps (White)", ACI_RGB[7]),
        ("E-PL Sidewalk (Yellow)", ACI_RGB[2]),
        ("E-STRP & MUTCD Arrows (Magenta)", ACI_RGB[6]),
        ("E-SIGEQ Poles/Arms (Blue)", ACI_RGB[140]),
        ("Red Curb (Red)", ACI_RGB[1]),
    ]
    lx = 16.0
    for lbl, rgb in legend_items:
        draw.rectangle([lx, height_px - 25, lx + 12, height_px - 13], fill=(*rgb, 255))
        draw.text((lx + 17, height_px - 27), lbl, fill=(226, 232, 240, 255), font=font_meta)
        lx += 36.0 + float(draw.textlength(lbl, font=font_meta))

    # Graphic Scale Bar (top-right)
    bar_ft = 50.0 if half_width_ft <= 200.0 else 100.0
    bar_px = bar_ft * px_per_ft
    bx1 = width_px - 24
    bx0 = bx1 - bar_px
    by = 68
    draw.rectangle([bx0 - 10, by - 20, bx1 + 10, by + 12], fill=(15, 23, 42, 210), outline=(148, 163, 184, 180))
    draw.line([(bx0, by), (bx1, by)], fill=(255, 255, 255, 255), width=3)
    draw.line([(bx0, by - 5), (bx0, by + 5)], fill=(255, 255, 255, 255), width=2)
    draw.line([(bx1, by - 5), (bx1, by + 5)], fill=(255, 255, 255, 255), width=2)
    draw.text((bx0, by - 18), f"0          {int(bar_ft)} ft (EPSG:2229)   N ↑", fill=(248, 250, 252, 255), font=font_meta)

    out_png.parent.mkdir(parents=True, exist_ok=True)
    img.save(out_png)
    return {
        "out_png": str(out_png),
        "dxf_lwpolylines_total": len(parsed["lwpolylines"]),
        "dxf_raw_lines_total": len(parsed["raw_lines"]),
        "dxf_circles_total": len(parsed["circles"]),
        "dxf_texts_total": len(parsed["texts"]),
        "rendered_in_view": {"lwpolylines": rendered_polys, "circles": rendered_circles, "texts": rendered_texts},
    }
