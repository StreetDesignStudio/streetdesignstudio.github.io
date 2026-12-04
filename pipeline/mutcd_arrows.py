"""Render source-verified MUTCD traffic symbols without redrawing their geometry.

The contours are copied from the site's Caltrans A24A CAD exports and verified
against CA MUTCD 2026 Figure 3B-21(CA). All transforms preserve proportions.
Technical dimension arrows, leaders and drainage cues are separate annotations.
"""
from __future__ import annotations

from functools import lru_cache
import json
import math
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / 'data/illustrations/source-assets/mutcd-arrows.json'


@lru_cache(maxsize=1)
def symbols():
    return json.loads(SOURCE.read_text())['symbols']


def arrow_points(x, y, *, kind='through', length=120, heading=0):
    """Center a northbound-source symbol, then rotate clockwise in degrees.

    ``left`` and ``right`` refer to the driver's turn, not page coordinates.
    ``length`` is the source symbol's full longitudinal extent. Rotation never
    stretches the contour. Return geometry and the exact approved source entry.
    """
    if not math.isfinite(length) or length <= 0:
        raise ValueError('Traffic symbol length must be positive and finite')
    mirrored = kind in ('right', 'through-right')
    source_kind = {'right': 'left', 'through-right': 'through-left'}.get(kind, kind)
    if source_kind not in symbols():
        raise ValueError('No verified MUTCD contour for ' + kind)
    source = symbols()[source_kind]
    x1, y1, x2, y2 = source['source_bounds']
    scale = length / (y2 - y1)
    angle = math.radians(heading)
    co, si = math.cos(angle), math.sin(angle)
    points = []
    for px, py in source['points']:
        dx = (px - (x1 + x2) / 2) * scale * (-1 if mirrored else 1)
        dy = (py - (y1 + y2) / 2) * scale
        points.append((x + co * dx - si * dy, y + si * dx + co * dy))
    return points, source


def draw_arrow(c, x, y, *, kind='through', length=120, heading=0, color='#FFFFFF'):
    """Paint a solid MUTCD silhouette and retain its source in the vector/manifest."""
    points, source = arrow_points(x, y, kind=kind, length=length, heading=heading)
    left = math.floor(min(p[0] for p in points)) - 2
    top = math.floor(min(p[1] for p in points)) - 2
    right = math.ceil(max(p[0] for p in points)) + 2
    bottom = math.ceil(max(p[1] for p in points)) + 2
    # Supersample only the symbol: smooth small silhouettes without changing text,
    # engineering dimensions or the rest of a reviewed plate.
    mask = Image.new('L', ((right-left)*4, (bottom-top)*4), 0)
    ImageDraw.Draw(mask).polygon([((px-left)*4, (py-top)*4) for px, py in points], fill=255)
    mask = mask.resize((right-left, bottom-top), Image.Resampling.LANCZOS)
    c.im.paste(color, (left, top, right, bottom), mask)
    c.svg.append('<polygon data-mutcd-arrow="' + source['id'] + '" points="'
                 + ' '.join(f'{px:.6f},{py:.6f}' for px, py in points)
                 + f'" fill="{color}"/>')
    if not hasattr(c, 'traffic_arrows'):
        c.traffic_arrows = []
    c.traffic_arrows.append({'symbol': source['id'], 'kind': kind,
                            'standard': source['standard'], 'figure': source['figure'],
                            'source_url': source['official_url'],
                            'source_contour_sha256': source['source_contour_sha256'],
                            'center': [x, y], 'length': length, 'heading': heading % 360,
                            'bounds': [left, top, right, bottom],
                            'geometry_transform': 'uniform scale, rotation, optional mirror'})


def straight_arrow(c, a, b, color='#FFFFFF', *, max_length=180):
    """Center a through cue in a route interval, with a legible bounded footprint.

    The endpoints locate the cue, not a dimension or a prescribed marking length.
    A long illustrative route must not turn into an oversized pavement symbol.
    """
    dx, dy = b[0]-a[0], b[1]-a[1]
    length = math.hypot(dx, dy)
    if length <= 0:
        raise ValueError('Traffic direction cue needs distinct endpoints')
    draw_arrow(c, (a[0]+b[0])/2, (a[1]+b[1])/2,
               length=min(length, max_length), heading=math.degrees(math.atan2(dx, -dy)), color=color)
