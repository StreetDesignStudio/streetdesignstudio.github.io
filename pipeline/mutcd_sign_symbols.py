"""Render the exact issued FHWA W16-7P plaque without custom arrow geometry.

The small source asset contains the original 21-by-15-inch SVG shapes and baked
contours for Pillow. SVG output retains the exact curves; raster contours differ
by at most 0.05 source units (less than 0.01 px at a 220 px plaque width).
"""
from __future__ import annotations

from functools import lru_cache
import json
import math
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / 'data/illustrations/source-assets/mutcd-w16-7p.json'


@lru_cache(maxsize=1)
def _source():
    return json.loads(SOURCE.read_text())


def w16_7p(c, x, y, *, width=220, direction='left'):
    """Draw the whole W16-7P plaque at top-left x/y; return its actual bounds.

    Width controls a uniform scale of the issued 21-by-15-inch layout. ``left``
    uses the original downward-left symbol; ``right`` mirrors the entire plaque.
    No nonuniform resizing, custom legend color, or replacement arrow is allowed.
    """
    if direction not in ('left', 'right'):
        raise ValueError('W16-7P direction must be left or right')
    if not all(math.isfinite(v) for v in (x, y, width)) or width <= 0:
        raise ValueError('W16-7P placement and width must be finite and positive')
    source = _source()
    sw, sh = source['source_bounds'][2:]
    scale = width / sw
    height = sh * scale
    left, top = math.floor(x), math.floor(y)
    right, bottom = math.ceil(x + width), math.ceil(y + height)
    size = ((right - left) * 4, (bottom - top) * 4)
    raster = Image.new('RGBA', size)
    for layer in source['raster_contours']:
        mask = Image.new('L', size)
        draw = ImageDraw.Draw(mask)
        for contour in layer['contours']:
            points = [((x - left + (sw - px if direction == 'right' else px) * scale) * 4,
                       (y - top + py * scale) * 4)
                      for px, py in contour['points']]
            draw.polygon(points, fill=255 if contour['solid'] else 0)
        raster.paste(layer['fill'], (0, 0), mask)
    raster = raster.resize((right - left, bottom - top), Image.Resampling.LANCZOS)
    c.im.paste(raster, (left, top), raster)
    mirror = f'translate({sw} 0) scale(-1 1)' if direction == 'right' else ''
    clip_id = f'mutcd-w16-7p-clip-{len(c.svg)}'
    c.svg.append(f'<g data-mutcd-arrow="{source["id"]}" '
                 f'transform="translate({x:g} {y:g}) scale({scale:.12f})">'
                 f'<defs><clipPath id="{clip_id}"><rect width="{sw}" height="{sh}"/>'
                 f'</clipPath></defs><g clip-path="url(#{clip_id})">'
                 f'<g transform="{mirror}">'
                 + source['svg_content'] + '</g></g></g>')
    if not hasattr(c, 'traffic_arrows'):
        c.traffic_arrows = []
    c.traffic_arrows.append({
        'symbol': source['id'], 'kind': 'diagonal-arrow-plaque',
        'standard': source['standard'], 'figure': source['figure'],
        'source_url': source['official_url'], 'source_member': source['source_member'],
        'source_contour_sha256': source['source_contour_sha256'],
        'source_sha256': source['source_sha256'], 'direction': direction,
        'source_size_inches': source['source_size_inches'],
        'bounds': [x, y, x + width, y + height],
        'geometry_transform': 'uniform scale; horizontal mirror only for right-pointing plaque',
    })
    return x, y, x + width, y + height
