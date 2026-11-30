"""Check an existing-conditions base map against data/reference/basemap/rules.json.

    python3 pipeline/basemap_check.py DRAWING.dxf|dwg [--baseline ORIGINAL.dxf|dwg] [--layers LAYERMAP.json]
                                       [--report REPORT.json] [--flags FLAGS.dxf]

Every automatic rule (check "auto") is run. With --baseline only entities that are not in the original drawing
are judged as new work; without it every entity is. Exit code 1 when any HALT rule fails.
New entities carry XDATA under the application SSS_BASEMAP: source=<name>, confidence=H|M|L, role=<type>.
"""
import argparse
import json
import math
import os
import subprocess
import sys
import tempfile
from collections import defaultdict
from pathlib import Path

import ezdxf
from ezdxf import path as dxfpath
from shapely.geometry import LineString, Point
from shapely.strtree import STRtree

ROOT = Path(__file__).resolve().parent.parent
RULES = json.loads((ROOT / 'data/reference/basemap/rules.json').read_text())
SEVERITY = {r['id']: r['severity'] for r in RULES['rules']}
APP = 'SSS_BASEMAP'
LINE_TYPES = {'LWPOLYLINE'}
ALLOWED = {'LWPOLYLINE', 'INSERT', 'HATCH', 'MTEXT', 'TEXT'}
RPM = ('RPM', 'RAISED', 'MARKER', 'BOTTS', 'TYPE-A', 'TYPE-B', 'TYPE-C', 'TYPE-D', 'TYPE-G', 'TYPE-H')


def read(path):
    path = Path(path)
    if path.suffix.lower() == '.dwg':
        out = Path(tempfile.mkdtemp()) / (path.stem + '.dxf')
        tool = os.environ.get('LIBREDWG_DWG2DXF', str(Path.home() / '.cache/dxf-to-dwg/libredwg/_b/dwg2dxf'))
        subprocess.run([tool, '-y', str(path), '-o', str(out)], check=True, capture_output=True)
        path = out
    return ezdxf.readfile(path)


def load_layer_map(path, doc):
    layer_map = json.loads(Path(path).read_text())
    by_layer = {}
    for kind, spec in layer_map['types'].items():
        for name in [spec['layer'], *spec.get('also', [])]:
            by_layer[name.upper()] = kind
    return layer_map, by_layer


def tags(e):
    try:
        data = e.get_xdata(APP)
    except Exception:
        return {}
    out = {}
    for code, value in data:
        if code == 1000 and '=' in str(value):
            k, v = str(value).split('=', 1)
            out[k] = v
    return out


def segments(e):
    """(start, end, bulge) for every segment of a lightweight polyline."""
    pts = list(e.get_points('xyb'))
    n = len(pts)
    last = n if e.closed else n - 1
    return [((pts[i][0], pts[i][1]), (pts[(i + 1) % n][0], pts[(i + 1) % n][1]), pts[i][2]) for i in range(last)]


def tangents(seg):
    (x1, y1), (x2, y2), b = seg
    chord = math.atan2(y2 - y1, x2 - x1)
    half = 2 * math.atan(b)                 # half the included angle
    return chord - half, chord + half        # direction at start, at end


def wrap(a):
    return (a + math.pi) % (2 * math.pi) - math.pi


def deflections(e):
    segs = segments(e)
    out = []
    pairs = list(zip(segs, segs[1:])) + ([(segs[-1], segs[0])] if e.closed and segs else [])
    for a, b in pairs:
        out.append((a[1], abs(math.degrees(wrap(tangents(b)[0] - tangents(a)[1])))))
    return out


def shape(e):
    try:
        pts = [(v.x, v.y) for v in dxfpath.make_path(e).flattening(0.003)]
    except Exception:
        return None
    return LineString(pts) if len(pts) > 1 else None


def direction_at(line, point):
    d = line.project(point)
    a, b = line.interpolate(max(d - 0.5, 0)), line.interpolate(min(d + 0.5, line.length))
    return math.atan2(b.y - a.y, b.x - a.x)


def check(drawing, baseline=None, layer_path=None):
    doc = read(drawing)
    msp = doc.modelspace()
    layer_map, by_layer = load_layer_map(layer_path or ROOT / 'data/reference/basemap/layer-map.json', doc)
    old = set()
    if baseline:
        base = read(baseline)
        old = {e.dxf.handle for e in base.modelspace()}
    found = []

    def hit(rule, e, message, where=None):
        if where is None and e is not None:
            where = (round(e.dxf.insert.x, 2), round(e.dxf.insert.y, 2)) if e.dxftype() == 'INSERT' else None
            if where is None and e.dxftype() == 'LWPOLYLINE':
                p = e.get_points('xy')[0]
                where = (round(float(p[0]), 2), round(float(p[1]), 2))
        found.append({'rule': rule, 'severity': SEVERITY[rule], 'handle': e.dxf.handle if e is not None else None,
                      'layer': e.dxf.layer if e is not None else None, 'at': where, 'message': message})

    def kind(e):
        return by_layer.get(e.dxf.layer.upper())

    entities = [e for e in msp if e.dxf.handle not in old]
    noplot = {layer_map['types'][k]['layer'].upper() for k in layer_map['noplot']}

    # L3: no-plot layers exist and do not plot
    for k in layer_map['noplot']:
        name = layer_map['types'][k]['layer']
        if name in doc.layers and doc.layers.get(name).dxf.plot != 0:
            hit('L3', None, f'Layer {name} is set to plot; no-plot layers must not plot')

    for e in entities:
        t = e.dxftype()
        k = kind(e)
        # G1 entity types
        if t not in ALLOWED:
            hit('G1', e, f'{t} entity; linework must be lightweight polylines')
            continue
        if t in ('MTEXT', 'TEXT') and e.dxf.layer.upper() not in noplot:
            hit('G1', e, f'{t} on plotting layer {e.dxf.layer}; text belongs on a no-plot layer or inside a legend block')
        # L1, L2 layers
        if e.dxf.layer.upper() in ('0', 'DEFPOINTS'):
            hit('L2', e, f'{t} on layer {e.dxf.layer}')
        elif e.dxf.layer not in doc.layers:
            hit('L1', e, f'layer {e.dxf.layer} is not defined in the drawing')
        elif k is None:
            hit('L1', e, f'layer {e.dxf.layer} is not in the layer map')
        # Q1, Q2 confidence
        tg = tags(e)
        if not tg.get('source') or tg.get('confidence') not in ('H', 'M', 'L'):
            hit('Q1', e, 'no source and confidence tags (XDATA SSS_BASEMAP)')
        elif tg['confidence'] == 'L' and e.dxf.layer.upper() not in noplot:
            hit('Q2', e, f'low-confidence read on plotting layer {e.dxf.layer}')
        if tg.get('role') == 'guide' and e.dxf.layer.upper() not in noplot:
            hit('L3', e, f'guide geometry on plotting layer {e.dxf.layer}')
        # G2 elevations
        if t == 'LWPOLYLINE':
            if abs(e.dxf.get('elevation', 0)) > 1e-9 or abs(e.dxf.get('thickness', 0)) > 1e-9:
                hit('G2', e, 'polyline has an elevation or thickness')
        elif t == 'INSERT':
            if abs(e.dxf.insert.z) > 1e-9:
                hit('G2', e, 'block inserted above zero')
            if any(n in e.dxf.name.upper() for n in RPM):
                hit('M2', e, f'block {e.dxf.name} is a raised pavement marker')
        # G3, G4, G5 polyline shape
        if t == 'LWPOLYLINE':
            pts = e.get_points('xy')
            for (a, b, _) in segments(e):
                if math.dist(a, b) < 0.001:
                    hit('G5', e, 'zero-length segment or repeated vertex', (round(a[0], 2), round(a[1], 2)))
                    break
            for at, d in deflections(e):
                if k == 'curb' and d > 0.05:
                    hit('G3', e, f'angle point of {d:.1f} degrees in the curb line', (round(at[0], 2), round(at[1], 2)))
                elif k != 'curb' and 0.05 < d < 0.5:
                    hit('G4', e, f'kink of {d:.2f} degrees', (round(at[0], 2), round(at[1], 2)))

    # G5 duplicates
    seen = {}
    for e in entities:
        if e.dxftype() == 'LWPOLYLINE':
            key = (e.dxf.layer, tuple(sorted(tuple(round(c, 2) for c in p) for p in e.get_points('xyb'))))
        elif e.dxftype() == 'INSERT':
            key = (e.dxf.layer, e.dxf.name, round(e.dxf.insert.x, 2), round(e.dxf.insert.y, 2))
        else:
            continue
        if key in seen:
            hit('G5', e, f'duplicate of {seen[key]}')
        seen[key] = e.dxf.handle

    # geometry index of all linework (old and new) for joins and topology
    lines = [(e, kind(e), shape(e)) for e in msp if e.dxftype() == 'LWPOLYLINE' and kind(e) and kind(e) not in layer_map['noplot']]
    lines = [x for x in lines if x[2] is not None]
    geoms = [x[2] for x in lines]
    tree = STRtree(geoms) if geoms else None
    new = {e.dxf.handle for e in entities}
    longitudinal = set(layer_map['longitudinal'])
    transverse = set(layer_map['transverse'])

    def near(geom, dist):
        if tree is None:
            return []
        return [lines[i] for i in tree.query(geom.buffer(dist) if dist else geom)]

    # ends at the edge of the drawn area are drawing limits, not loose ends
    xs = [c[0] for _, _, g in lines for c in g.coords]
    ys = [c[1] for _, _, g in lines for c in g.coords]
    box = (min(xs), min(ys), max(xs), max(ys)) if xs else (0, 0, 0, 0)

    def at_limit(p):
        return min(abs(p.x - box[0]), abs(p.x - box[2]), abs(p.y - box[1]), abs(p.y - box[3])) < 0.5

    # G6 joins and M5 centerline ends
    for e, k, g in lines:
        if e.dxf.handle not in new or k not in longitudinal | transverse | {'curb'} or e.closed:
            continue
        for end in (Point(g.coords[0]), Point(g.coords[-1])):
            if at_limit(end):
                continue
            others = [(o, ok, og) for o, ok, og in near(end, 1.0) if o is not e]
            gaps = [og.distance(end) for o, ok, og in others]
            close = [d for d in gaps if 0.01 < d < 1.0]
            touching = [d for d in gaps if d <= 0.01]
            if close and not touching:
                hit('G6', e, f'end stops {min(close):.2f} ft short of another line', (round(end.x, 2), round(end.y, 2)))
            if k == 'centerline' and not touching:
                hit('M5', e, 'centerline ends without meeting a stop line, crosswalk or other centerline',
                    (round(end.x, 2), round(end.y, 2)))
        # overrun: the line crosses another line within 1 ft of its end
        for end_index in (0, -1):
            end = Point(g.coords[end_index])
            for o, ok, og in near(end, 1.0):
                if o is e or not g.crosses(og):
                    continue
                x = g.intersection(og)
                pts = [x] if x.geom_type == 'Point' else list(getattr(x, 'geoms', []))
                for p in pts:
                    if p.geom_type == 'Point' and 0.01 < p.distance(end) < 1.0:
                        hit('G6', e, f'end runs {p.distance(end):.2f} ft past another line', (round(end.x, 2), round(end.y, 2)))

    # M4 lane lines never cross a centerline
    for e, k, g in lines:
        if k != 'laneline' or e.dxf.handle not in new:
            continue
        for o, ok, og in near(g, 0.01):
            if ok == 'centerline' and g.crosses(og):
                hit('M4', e, f'lane line crosses centerline {o.dxf.handle}')

    # I4 longitudinal lines run through a crosswalk
    for e, k, g in lines:
        if k not in longitudinal or e.dxf.handle not in new:
            continue
        for o, ok, og in near(g, 0.01):
            if ok == 'crosswalk' and g.crosses(og):
                x = g.intersection(og)
                p = x if x.geom_type == 'Point' else x.centroid
                if p.distance(Point(g.coords[0])) > 1 and p.distance(Point(g.coords[-1])) > 1:
                    hit('I4', e, 'line runs through a crosswalk into the intersection', (round(p.x, 2), round(p.y, 2)))
                    break

    # I1 stop lines square to the lines that meet them
    for e, k, g in lines:
        if k != 'stopline' or e.dxf.handle not in new:
            continue
        for o, ok, og in near(g, 0.05):
            if ok not in ('laneline', 'centerline', 'edgeline', 'bikeline'):
                continue
            x = g.intersection(og.buffer(0.05))
            if x.is_empty:
                continue
            at = x.centroid
            angle = abs(math.degrees(wrap(direction_at(og, at) - direction_at(g, at))))
            angle = min(angle, 180 - angle)
            if abs(angle - 90) > 5:
                hit('I1', e, f'stop line meets the {ok} at {angle:.0f} degrees, not square', (round(at.x, 2), round(at.y, 2)))

    # G7 offsets in 0.5 ft steps and M6 parallel lines
    curbs = [x for x in lines if x[1] == 'curb']
    for e, k, g in lines:
        if k not in longitudinal or e.dxf.handle not in new:
            continue
        for (a, b, bulge) in segments(e):
            if abs(bulge) > 1e-6 or math.dist(a, b) < 10:
                continue
            mid = Point((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
            heading = math.atan2(b[1] - a[1], b[0] - a[0])
            normal = (math.cos(heading + math.pi / 2), math.sin(heading + math.pi / 2))
            # the other line of a double pair (within 1 ft, same kind) is part of this line, not a neighbour
            pair = [og for o, ok, og in near(mid, 1.0) if o is not e and ok == k and og.distance(mid) < 1.0]
            for side in (1, -1):
                probe = LineString([(mid.x, mid.y), (mid.x + side * normal[0] * 80, mid.y + side * normal[1] * 80)])
                hits = []
                for o, ok, og in near(probe, 0):
                    if o is e or ok not in longitudinal | {'curb'}:
                        continue
                    x = probe.intersection(og)
                    if x.is_empty:
                        continue
                    p = x if x.geom_type == 'Point' else min(getattr(x, 'geoms', [x]), key=lambda q: q.distance(mid))
                    if p.distance(mid) > 0.05:
                        hits.append((p.distance(mid), o, ok, og, p))
                hits.sort(key=lambda h: h[0])
                if pair and hits and hits[0][3] in pair:
                    continue                                   # this side is the line's own double partner
                if not hits:
                    continue
                d, o, ok, og, p = hits[0]
                if len(hits) > 1 and hits[1][2] == ok and hits[1][0] - d < 1.0:
                    d = (d + hits[1][0]) / 2                   # measure to the middle of a double line
                angle = abs(math.degrees(wrap(direction_at(og, p) - heading)))
                angle = min(angle, 180 - angle)
                if angle > 2:
                    hit('M6', e, f'not parallel to the neighbouring {ok} ({angle:.1f} degrees)', (round(mid.x, 2), round(mid.y, 2)))
                if pair:
                    d += pair[0].distance(mid) / 2 * (1 if pair[0].distance(Point(p)) > d else -1)
                if angle <= 2 and abs(d - round(d * 2) / 2) > 0.05:
                    hit('G7', e, f'{d:.2f} ft from the neighbouring {ok}; offsets are 0.5 ft steps', (round(mid.x, 2), round(mid.y, 2)))
                break

    # M7 legends centered in their lane and pointing along it
    for e in entities:
        if e.dxftype() != 'INSERT' or kind(e) != 'legend':
            continue
        heading = math.radians(e.dxf.rotation + 90)                 # site legend blocks point +Y
        at = Point(e.dxf.insert.x, e.dxf.insert.y)
        normal = (math.cos(heading + math.pi / 2), math.sin(heading + math.pi / 2))
        sides = []
        for side in (1, -1):
            probe = LineString([(at.x, at.y), (at.x + side * normal[0] * 30, at.y + side * normal[1] * 30)])
            best = None
            for o, ok, og in near(probe, 0):
                if ok not in longitudinal | {'curb'}:
                    continue
                x = probe.intersection(og)
                if x.is_empty:
                    continue
                p = x if x.geom_type == 'Point' else min(getattr(x, 'geoms', [x]), key=lambda q: q.distance(at))
                if best is None or p.distance(at) < best[0]:
                    best = (p.distance(at), og, p)
            sides.append(best)
        if all(sides):
            (dl, gl, pl), (dr, gr, pr) = sides
            if abs(dl - dr) > 0.5:
                hit('M7', e, f'{e.dxf.name} is {abs(dl - dr) / 2:.2f} ft off the lane center')
            angle = abs(math.degrees(wrap(direction_at(gl, pl) - heading)))
            angle = min(angle, 180 - angle)
            if angle > 3:
                hit('M7', e, f'{e.dxf.name} is {angle:.0f} degrees off the lane direction')
        else:
            hit('M7', e, f'{e.dxf.name} has no lane lines on both sides within 30 ft')

    halts = [f for f in found if f['severity'] == 'HALT']
    return {'drawing': str(drawing), 'checked': len(entities), 'halts': len(halts),
            'flags': len(found) - len(halts), 'findings': found}


def write_flags(report, path):
    """Review flags as a DXF to overlay: a 2 ft square and the rule ID on the no-plot review layer."""
    doc = ezdxf.new('R2000', setup=False)
    doc.layers.add('NOPLOT-REVIEW', color=6).dxf.plot = 0
    msp = doc.modelspace()
    for f in report['findings']:
        if not f['at']:
            continue
        x, y = f['at']
        msp.add_lwpolyline([(x - 1, y - 1), (x + 1, y - 1), (x + 1, y + 1), (x - 1, y + 1)], close=True,
                           dxfattribs={'layer': 'NOPLOT-REVIEW'})
        msp.add_mtext(f"{f['rule']} {f['message']}", dxfattribs={'layer': 'NOPLOT-REVIEW', 'char_height': 1,
                                                                    'insert': (x + 1.5, y + 1)})
    doc.saveas(path)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('drawing')
    ap.add_argument('--baseline')
    ap.add_argument('--layers')
    ap.add_argument('--report')
    ap.add_argument('--flags')
    a = ap.parse_args()
    report = check(a.drawing, a.baseline, a.layers)
    if a.report:
        Path(a.report).write_text(json.dumps(report, indent=1))
    if a.flags:
        write_flags(report, a.flags)
    by_rule = defaultdict(int)
    for f in report['findings']:
        by_rule[(f['severity'], f['rule'])] += 1
    for (sev, rule), n in sorted(by_rule.items()):
        print(f'{sev} {rule} x{n}')
    print(f"{report['checked']} new entities checked: {report['halts']} HALT, {report['flags']} FLAG")
    sys.exit(1 if report['halts'] else 0)


if __name__ == '__main__':
    main()
