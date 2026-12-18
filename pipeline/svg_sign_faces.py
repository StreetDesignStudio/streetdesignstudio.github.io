"""Monochrome sign faces drawn straight from the FHWA chart vectors: exact lines and Bezier curves.

The chart artwork (public/signs/*.svg) is filled paths only, painted in order. Each fill takes the same
monochrome reading as build_issued_block_faces.monochrome: black, red, blue, green and brown fills are
ink; white, yellow, orange and lime fills are the sheeting. A sheeting fill painted over ink cuts it as a
hatch island, so letter counters and white legends on colored fields stay exact. The few faces whose
paint order cannot be written as islands (a light fill crossing the edge of an ink fill, a red slash over a
black symbol) are reported and left to the traced faces.

A yellow, orange or lime field keeps its physical panel edge as an outline, like the traced faces do.
Ink mostly outside the panel (alternate legends and hand markers printed beside a warning sign) is left out.
"""
from __future__ import annotations

import math
from pathlib import Path

import ezdxf
import shapely
from shapely.geometry import Polygon
from svgelements import SVG, Close, CubicBezier, Line, Move, Path as SvgPath, QuadraticBezier, Arc

ROOT = Path(__file__).resolve().parents[1]


def tone(color):
    """'ink', 'sheeting' or 'field' (yellow, orange, lime sheeting whose panel edge is drawn) for one fill."""
    r, g, b = color.red, color.green, color.blue
    light = .299 * r + .587 * g + .114 * b
    colored = max(r, g, b) - min(r, g, b) > 42
    warm = colored and r > b + 42 and g > b + 35 and r > 139 and g > 102 and light > 121
    if colored and not warm and light < 225:
        return 'ink'
    if not colored and light < 146:
        return 'ink'
    return 'field' if warm else 'sheeting'


def prohibition(color):
    r, g, b = color.red, color.green, color.blue
    return max(r, g, b) - min(r, g, b) > 42 and r > g * 1.45 and r > b * 1.4


class Loop:
    """One closed subpath: ('L', p0, p1) and ('C', p0, c1, c2, p1) pieces, in chart units (y down)."""

    def __init__(self, pieces):
        self.pieces = pieces

    def points(self, tol):
        out = []
        for piece in self.pieces:
            if piece[0] == 'L':
                out.append(piece[1])
            else:
                p0, c1, c2, p1 = piece[1:]
                span = math.dist(p0, c1) + math.dist(c1, c2) + math.dist(c2, p1)
                n = max(2, min(400, int(math.ceil(math.sqrt(span / tol)))))
                for i in range(n):
                    t = i / n
                    u = 1 - t
                    out.append((u ** 3 * p0[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t ** 3 * p1[0],
                                u ** 3 * p0[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t ** 3 * p1[1]))
        return out

    def polygon(self, tol):
        pts = self.points(tol)
        if len(pts) < 3:
            return None
        poly = Polygon(pts)
        return poly if poly.is_valid else poly.buffer(0)


def loops_of(element):
    """Closed subpaths of one chart path, in drawing order."""
    loops, pieces, start, here = [], [], None, None

    def close():
        nonlocal pieces
        if pieces:
            if math.dist(here, start) > 1e-9:
                pieces.append(('L', here, start))
            loops.append(Loop(pieces))
        pieces = []

    for seg in element:
        if isinstance(seg, Move):
            close()
            start = here = (seg.end.x, seg.end.y)
        elif isinstance(seg, Close):
            close()
            here = start
        elif isinstance(seg, Line):
            p = (seg.end.x, seg.end.y)
            if math.dist(here, p) > 1e-9:
                pieces.append(('L', here, p))
            here = p
        elif isinstance(seg, CubicBezier):
            p = (seg.end.x, seg.end.y)
            pieces.append(('C', here, (seg.control1.x, seg.control1.y), (seg.control2.x, seg.control2.y), p))
            here = p
        elif isinstance(seg, QuadraticBezier):
            q = (seg.control.x, seg.control.y)
            p = (seg.end.x, seg.end.y)
            pieces.append(('C', here, (here[0] + 2 / 3 * (q[0] - here[0]), here[1] + 2 / 3 * (q[1] - here[1])),
                           (p[0] + 2 / 3 * (q[0] - p[0]), p[1] + 2 / 3 * (q[1] - p[1])), p))
            here = p
        elif isinstance(seg, Arc):
            for cubic in seg.as_cubic_curves():
                p = (cubic.end.x, cubic.end.y)
                pieces.append(('C', here, (cubic.control1.x, cubic.control1.y), (cubic.control2.x, cubic.control2.y), p))
                here = p
        else:
            raise ValueError('Unsupported chart path piece ' + type(seg).__name__)
    close()
    return [lp for lp in loops if lp.pieces]


def region(loops, tol):
    """Even-odd area of a set of loops, and whether the loops nest without crossing."""
    area, clean = None, True
    for lp in loops:
        poly = lp.polygon(tol)
        if poly is None or poly.is_empty:
            continue
        if area is not None and area.boundary.crosses(poly.boundary):
            clean = False
        area = poly if area is None else area.symmetric_difference(poly)
    return area, clean


def compose(svg_path, tol_share=2e-5):
    """Ink hatches (lists of loops) and panel edge loops of one chart face, or raise ValueError."""
    if not Path(svg_path).read_bytes()[:64].lstrip().startswith(b'<'):
        raise ValueError('raster chart art')               # some California chart entries are pictures
    doc = SVG.parse(str(svg_path), reify=True)
    view = doc.viewbox
    size = max(view.width, view.height)
    tol = size * tol_share
    eps = size * size * 1e-7
    hatches, edges, reds, shapes = [], [], [], []
    for element in doc.elements():
        if not isinstance(element, SvgPath) or element.fill is None or element.fill.value is None:
            continue
        if element.stroke is not None and element.stroke.value is not None and element.stroke_width:
            raise ValueError('stroked chart path')
        if element.fill.alpha == 0:
            continue
        loops = loops_of(element)
        if not loops:
            continue
        area, clean = region(loops, tol)
        if area is None or area.area < eps:
            continue
        if not clean:
            raise ValueError('self-crossing chart path')
        kind = tone(element.fill)
        shapes.append(area)
        if kind == 'ink':
            if prohibition(element.fill):
                reds.append(area)
            elif any(r.intersection(area).area > eps for r in reds):
                raise ValueError('symbol painted over a red slash')
            hatches.append({'loops': list(loops), 'area': area, 'red': prohibition(element.fill)})
            continue
        if kind == 'field' and area.area > .17 * view.width * view.height:
            outer = max(loops, key=lambda lp: lp.polygon(tol).area)
            edges.append((outer.polygon(tol).area, outer))
        keep = []
        for h in hatches:
            hit = h['area'].intersection(area).area
            if hit <= eps:
                keep.append(h)
            elif area.buffer(tol).contains(h['area']):
                continue                                   # covered by the sheeting
            elif h['area'].contains(area.buffer(tol)):
                h['loops'] += loops                       # an island cut in the ink
                h['area'] = h['area'].difference(area)
                keep.append(h)
            else:
                raise ValueError('sheeting fill crosses the edge of an ink fill')
        hatches = keep
    for i, h in enumerate(hatches):                          # a black symbol under a red slash keeps a gap
        if not h['red'] and any(r.intersection(h['area']).area > eps for r in reds[:]):
            raise ValueError('black symbol under a red slash')
    # The panel is the largest painted shape. Ink wholly outside it is chart annotation, as in
    # build_issued_block_faces.isolate_issued_panel, and only the largest field keeps its edge.
    panel = max((Polygon(g.exterior) for a in shapes for g in getattr(a, 'geoms', [a]) if hasattr(g, 'exterior')),
                key=lambda g: g.area)
    hatches = [h for h in hatches if h['area'].intersection(panel).area > .5 * h['area'].area]
    edges = [max(edges, key=lambda t: t[0])[1]] if edges else []
    return hatches, edges, view


def chained(pieces):
    """Runs of Bezier pieces as one piecewise cubic B-spline each; lines stay lines."""
    runs, run = [], []
    for piece in pieces:
        if piece[0] == 'C':
            if run and math.dist(run[-1][4], piece[1]) > 1e-12:
                runs.append(('S', run))
                run = []
            run.append(piece)
        else:
            if run:
                runs.append(('S', run))
                run = []
            runs.append(('L', piece))
    if run:
        runs.append(('S', run))
    return runs


def face_document(svg_path, width=1.0, height=None, mirror=False):
    """DXF document holding the face, centered on 0,0; returns (doc, bounds).
    With only a width the chart proportions are kept. With a height as well the face fills that published
    panel size, as the traced faces do (the chart and the size table differ by under 1.5% on nearly every sign).
    mirror draws the left-hand face of a right-hand chart symbol."""
    hatches, edges, view = compose(svg_path)
    every = [lp for h in hatches for lp in h['loops']] + edges
    xs = [p[0] for lp in every for pc in lp.pieces for p in pc[1:]]
    ys = [p[1] for lp in every for pc in lp.pieces for p in pc[1:]]
    # extents of the curves themselves (control points can stand outside a curve)
    pts = [p for lp in every for p in lp.points(max(view.width, view.height) * 1e-5)]
    x0, x1 = min(p[0] for p in pts), max(p[0] for p in pts)
    y0, y1 = min(p[1] for p in pts), max(p[1] for p in pts)
    if not xs or x1 <= x0:
        raise ValueError('empty chart face')
    sx = width / (x1 - x0)
    sy = sx if height is None else height / (y1 - y0)
    if mirror:
        sx = -sx
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    tf = lambda p: ((p[0] - cx) * sx, (cy - p[1]) * sy)    # chart y runs down
    doc = ezdxf.new('R2000')
    msp = doc.modelspace()
    for h in hatches:
        hatch = msp.add_hatch(color=7)
        for i, lp in enumerate(h['loops']):
            path = hatch.paths.add_edge_path(flags=1 if i == 0 else 0)
            for kind, item in chained(lp.pieces):
                if kind == 'L':
                    path.add_line(tf(item[1]), tf(item[2]))
                else:
                    ctrl = [tf(item[0][1])]
                    for piece in item:
                        ctrl += [tf(piece[2]), tf(piece[3]), tf(piece[4])]
                    n = len(item)
                    knots = [0.0] * 4 + [float(k) for k in range(1, n) for _ in range(3)] + [float(n)] * 4
                    path.add_spline(control_points=ctrl, knot_values=knots, degree=3)
    for lp in edges:
        for kind, item in chained(lp.pieces):
            if kind == 'L':
                msp.add_line(tf(item[1]), tf(item[2]), dxfattribs={'color': 7})
            else:
                ctrl = [tf(item[0][1])]
                for piece in item:
                    ctrl += [tf(piece[2]), tf(piece[3]), tf(piece[4])]
                n = len(item)
                knots = [0.0] * 4 + [float(k) for k in range(1, n) for _ in range(3)] + [float(n)] * 4
                spline = msp.add_spline(dxfattribs={'color': 7})
                spline.dxf.degree = 3
                spline.control_points = ctrl
                spline.knots = knots
    half_w, half_h = abs(sx) * (x1 - x0) / 2, sy * (y1 - y0) / 2
    return doc, [-half_w, -half_h, half_w, half_h]


PLAN_PACK = ROOT / 'data/reference/plan-face-blocks.zip'
# Plan legend reproductions of an unchanged chart sign (same words, symbol and layout as the chart face).
# Their legend crops are about 120 px wide, too coarse to trace; they are drawn from the chart instead.
PLAN_FACES = {
    'plan-face-sign-54': 'R10-23',
    'plan-face-sign-161': 'R10-6',
    'plan-face-sign-113': 'R3-17bP',
    'plan-face-sign-74': 'W8-26a',
    'plan-face-sign-164': 'R15-1',      # the plan labels the crossbuck R15-1P
}


def native_parts(doc, dxf2dwg, temp):
    """(DWG bytes, browser geometry text) for a face document, as the face builders write them."""
    import subprocess
    dxf = Path(temp) / 'sign.dxf'
    dwg = dxf.with_suffix('.dwg')
    dwg.unlink(missing_ok=True)
    doc.saveas(dxf)
    subprocess.run([str(dxf2dwg), '-y', '-o', str(dwg), str(dxf)], check=True, capture_output=True)
    pairs = list(zip(*[iter(dxf.read_text().splitlines())] * 2))
    tags = []
    for k, v in pairs[pairs.index(('  2', 'ENTITIES')) + 1:]:
        if int(k) == 0 and v == 'ENDSEC':
            break
        if int(k) not in (5, 330):
            tags.extend([k, v])
    return dwg.read_bytes(), '\n'.join(tags) + '\n'


def plan_faces(dxf2dwg, pack=PLAN_PACK):
    """Redraw PLAN_FACES in the plan-face pack from the chart vectors; every other member is kept."""
    import gzip
    import hashlib
    import io
    import json
    import tempfile
    import zipfile
    import center_sign_legends
    signs = {r['code']: r for r in json.loads((ROOT / 'data/signs/signs.json').read_text())}
    with zipfile.ZipFile(pack) as z:
        members = {i.filename: z.read(i.filename) for i in z.infolist()}
    records = json.loads(members['records.json'])
    geometry = json.loads(members['geometry.json'])
    done = []
    with tempfile.TemporaryDirectory() as temp:
        for rec in records:
            code = PLAN_FACES.get(rec['id'])
            if not code:
                continue
            doc, bounds = face_document(ROOT / ('public' + signs[code]['svg']), 1.0)
            doc.units = 1
            native, text = native_parts(doc, dxf2dwg, temp)
            geom = gzip.compress(text.encode(), mtime=0)
            height = bounds[3] - bounds[1]
            size = (320, max(1, round(320 * height))) if height <= 1 else (max(1, round(320 / height)), 320)
            buf = io.BytesIO()
            center_sign_legends.render(doc, bounds, size).convert('L').save(buf, 'WEBP', lossless=True)
            members[rec['file']] = native
            members[rec['preview'][1:]] = buf.getvalue()
            members['geometry/' + rec['id'] + '.dxf.gz'] = geom
            geometry[rec['id']].update(sha256=hashlib.sha256(geom).hexdigest(), bytes=len(geom),
                                       entities=len(doc.modelspace()), bounds=bounds)
            rec.update(height=height, sha256=hashlib.sha256(native).hexdigest(), bytes=len(native),
                       description=signs[code]['name'] or code, matchStatus='From issued artwork')
            done.append(rec['id'])
    members['records.json'] = json.dumps(records).encode()
    members['geometry.json'] = json.dumps(geometry).encode()
    temp = Path(str(pack) + '.tmp')
    with zipfile.ZipFile(temp, 'w', zipfile.ZIP_DEFLATED) as out:
        for name, data in members.items():
            out.writestr(zipfile.ZipInfo(name, (1980, 1, 1, 0, 0, 0)), data, zipfile.ZIP_DEFLATED)
    temp.replace(pack)
    return done


if __name__ == '__main__':
    import argparse
    import collections
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('svg', nargs='*', type=Path)
    ap.add_argument('--plan-faces', type=Path, metavar='DXF2DWG', help='redraw PLAN_FACES in the plan-face pack')
    a = ap.parse_args()
    if a.plan_faces:
        print('redrawn', plan_faces(a.plan_faces))
        raise SystemExit
    files = a.svg or sorted((ROOT / 'public/signs').glob('*.svg'))
    why = collections.Counter()
    for f in files:
        try:
            face_document(f)
            why['exact'] += 1
        except ValueError as ex:
            why[str(ex)] += 1
    print(dict(why))
