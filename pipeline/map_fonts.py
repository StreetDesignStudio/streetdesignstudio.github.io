#!/usr/bin/env python3
"""Build MapLibre glyph files for the ROMANS drafting font used on the street map.

AutoCAD's romans.shx is the Hershey Roman Simplex stroke font. This script reads the
public Hershey stroke data (pip package Hershey-Fonts, font "rowmans"), computes a
signed distance field for every glyph directly from its strokes and writes the glyph
protobuf files MapLibre reads:

    public/map-fonts/Romans/0-255.pbf          upright
    public/map-fonts/RomansOblique/0-255.pbf   20 degree oblique (LADOT street names)
    public/map-fonts/RomansOblique15/0-255.pbf 15 degree oblique (LADOT styles 25s, 30s)

Metrics follow the node-fontnik convention the hosted fonts use: 24 px em, 3 px buffer,
radius 8, cutoff 0.25, top = glyph top above the baseline minus 26.

Run: python3 pipeline/map_fonts.py
"""
import math
import sys
from pathlib import Path

import numpy as np
from HersheyFonts import HersheyFonts

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'public' / 'map-fonts'
EM = 24            # px
CAP_PX = 17.0      # cap height in px at a 24 px em, matching the hosted sans fonts
CAP_UNITS = 21.0   # Hershey cap height
SCALE = CAP_PX / CAP_UNITS
HALF_STROKE = 0.9   # px at 24 px em
BUFFER = 3
RADIUS = 8.0
CUTOFF = 0.25
ASCENDER = 26


def varint(n):
    out = bytearray()
    while True:
        b = n & 0x7F
        n >>= 7
        if n:
            out.append(b | 0x80)
        else:
            out.append(b)
            return bytes(out)


def zigzag(n):
    return (n << 1) ^ (n >> 63)


def field(num, wire, payload):
    return varint((num << 3) | wire) + payload


def glyph_message(code, bitmap, width, height, left, top, advance):
    msg = field(1, 0, varint(code))
    if bitmap is not None:
        msg += field(2, 2, varint(len(bitmap)) + bitmap)
    msg += field(3, 0, varint(width)) + field(4, 0, varint(height))
    msg += field(5, 0, varint(zigzag(left))) + field(6, 0, varint(zigzag(top))) + field(7, 0, varint(advance))
    return msg


def segment_distance(px, py, ax, ay, bx, by):
    dx, dy = bx - ax, by - ay
    length = dx * dx + dy * dy
    if length == 0:
        return np.hypot(px - ax, py - ay)
    t = np.clip(((px - ax) * dx + (py - ay) * dy) / length, 0, 1)
    return np.hypot(px - (ax + t * dx), py - (ay + t * dy))


EXTRA = {
    # Degree sign and middle dot are not in the Hershey ASCII set. Drawn in Hershey units,
    # baseline y = 9, cap line y = -12, same as the source data.
    0xB0: (14, [[(0, -12), (-2, -11), (-3, -9), (-2, -7), (0, -6), (2, -7), (3, -9), (2, -11), (0, -12)]]),
    0xB7: (10, [[(0, -2), (-1, -1), (0, 0), (1, -1), (0, -2)]]),
}


def glyphs(oblique_degrees):
    font = HersheyFonts()
    font.load_default_font('rowmans')
    shear = math.tan(math.radians(oblique_degrees))
    table = {}
    for char, glyph in font.all_glyphs.items():
        table[ord(char)] = (glyph.char_width, glyph.left_offset, [list(s) for s in glyph.strokes], glyph.base_line)
    for code, (width, strokes) in EXTRA.items():
        table[code] = (width, -width // 2, strokes, 9.0)
    out = []
    for code in sorted(table):
        width, left_offset, strokes, base = table[code]
        advance = int(round(width * SCALE))
        # Hershey x is centred on the glyph, y grows downward. Convert to px, origin at the
        # left side bearing on the baseline, y up.
        lines = []
        for stroke in strokes:
            pts = [((x - left_offset) * SCALE + shear * (base - y) * SCALE, (base - y) * SCALE) for x, y in stroke]
            lines.append(pts)
        if not lines:
            out.append(glyph_message(code, None, 0, 0, 0, -ASCENDER, advance))
            continue
        xs = [p[0] for line in lines for p in line]
        ys = [p[1] for line in lines for p in line]
        x0, x1 = math.floor(min(xs) - HALF_STROKE), math.ceil(max(xs) + HALF_STROKE)
        y0, y1 = math.floor(min(ys) - HALF_STROKE), math.ceil(max(ys) + HALF_STROKE)
        w, h = x1 - x0, y1 - y0
        gx = np.arange(-BUFFER, w + BUFFER) + x0 + 0.5
        gy = y1 - (np.arange(-BUFFER, h + BUFFER) + 0.5)
        px, py = np.meshgrid(gx, gy)
        dist = np.full(px.shape, 1e9)
        for line in lines:
            if len(line) == 1:
                line = line * 2
            for (ax, ay), (bx, by) in zip(line, line[1:]):
                dist = np.minimum(dist, segment_distance(px, py, ax, ay, bx, by))
        signed = dist - HALF_STROKE
        value = np.clip(255 - 255 * (signed / RADIUS + CUTOFF), 0, 255).astype(np.uint8)
        out.append(glyph_message(code, value.tobytes(), w, h, x0, y1 - ASCENDER, advance))
    return out


def write(name, oblique_degrees):
    body = field(1, 2, varint(len(name.encode())) + name.encode())
    body += field(2, 2, varint(len(b'0-255')) + b'0-255')
    for message in glyphs(oblique_degrees):
        body += field(3, 2, varint(len(message)) + message)
    data = field(1, 2, varint(len(body)) + body)
    target = OUT / name / '0-255.pbf'
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(data)
    return target, len(data)


def main():
    for name, degrees in (('Romans', 0), ('RomansOblique', 20), ('RomansOblique15', 15)):
        target, size = write(name, degrees)
        print(f'{target.relative_to(ROOT)}  {size} bytes')
    (OUT / 'SOURCES.txt').write_text(
        'ROMANS map glyphs built by pipeline/map_fonts.py from the Hershey Roman Simplex stroke font\n'
        '(the source of AutoCAD romans.shx). The Hershey fonts were developed by Dr. A. V. Hershey at the\n'
        'U.S. National Bureau of Standards and are distributed through the Usenet Font Consortium release,\n'
        'which permits free use and redistribution with this acknowledgement.\n')
    return 0


if __name__ == '__main__':
    sys.exit(main())
