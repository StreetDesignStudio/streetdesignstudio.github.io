"""Rebuild dynamic-block preview plots with the DWG's true curves.

    node pipeline/dwg_to_dxf.mjs public/blocklab/dwg/NAME.dwg /tmp/NAME.dxf
    python pipeline/build_family_plots_exact.py --dxf-dir /tmp [NAME ...]

The legacy preview bundles (public/blocklab/dwg/previews/NAME.json) give each
visibility state's entities, but they drew B-spline control points and bare
polyline vertices as outlines. That bent circles and letters. This keeps each
state's entity list and style from the bundle, finds the DWG entity each one
came from, and replaces its outline with the DWG geometry as exact cubic
Bezier segments (splines are decomposed exactly; arcs, bulges and ellipses use
standard cubic arcs). TEXT and MTEXT become filled glyph outlines placed with
the DWG's insertion, alignment, height, width factor and rotation (CAD fonts
are drawn with ezdxf's substitute face). LINE, ARC, CIRCLE and SOLID are
copied unchanged.

Output: public/js/family-plots/NAME.json.gz with version 2. A ring is a list
whose first item is [x, y]; later items are [x, y] (line) or
[x1, y1, x2, y2, x, y] (cubic). The build stops if any outline cannot be
matched to the DWG or if the DWG digest differs from block-families.json.
"""
import argparse
import collections
import gzip
import hashlib
import json
import math
from pathlib import Path

import ezdxf
import numpy as np
from ezdxf import path as zpath
from ezdxf.addons import MTextExplode, text2path
from ezdxf.tools.text import plain_mtext

ROOT = Path(__file__).resolve().parents[1]
PREVIEWS = ROOT / 'public/blocklab/dwg/previews'
OUT = ROOT / 'public/js/family-plots'
CURVED = ('HATCH', 'LWPOLYLINE')
SOURCES = {'HATCH': ('HATCH',), 'LWPOLYLINE': ('LWPOLYLINE', 'SPLINE', 'POLYLINE', 'ELLIPSE')}


def rnd(v):
    return round(float(v), 5)


def rings_of(p):
    """Bezier rings from an ezdxf path, one per sub-path."""
    out = []
    for sub in p.sub_paths():
        ring = [[rnd(sub.start.x), rnd(sub.start.y)]]
        last = sub.start
        for cmd in sub.commands():
            t = cmd.type
            if t == zpath.Command.LINE_TO:
                ring.append([rnd(cmd.end.x), rnd(cmd.end.y)])
            elif t == zpath.Command.CURVE4_TO:
                ring.append([rnd(cmd.ctrl1.x), rnd(cmd.ctrl1.y), rnd(cmd.ctrl2.x), rnd(cmd.ctrl2.y),
                             rnd(cmd.end.x), rnd(cmd.end.y)])
            elif t == zpath.Command.CURVE3_TO:
                c1 = last + (cmd.ctrl - last) * (2 / 3)
                c2 = cmd.end + (cmd.ctrl - cmd.end) * (2 / 3)
                ring.append([rnd(c1.x), rnd(c1.y), rnd(c2.x), rnd(c2.y), rnd(cmd.end.x), rnd(cmd.end.y)])
            elif t == zpath.Command.MOVE_TO:
                raise SystemExit('unexpected move inside a sub-path')
            last = cmd.end
        if len(ring) > 1:
            out.append(ring)
    return out


def flatten_ring(ring):
    pts = [ring[0]]
    for q in ring[1:]:
        if len(q) == 6:
            a = pts[-1]
            for k in range(1, 9):
                s = k / 8
                u = 1 - s
                pts.append([u ** 3 * a[0] + 3 * u * u * s * q[0] + 3 * u * s * s * q[2] + s ** 3 * q[4],
                            u ** 3 * a[1] + 3 * u * u * s * q[1] + 3 * u * s * s * q[3] + s ** 3 * q[5]])
        else:
            pts.append(q)
    return np.array(pts, float)


def inside(point, poly):
    x, y = point
    xs, ys = poly[:, 0], poly[:, 1]
    xj, yj = np.roll(xs, 1), np.roll(ys, 1)
    hit = ((ys > y) != (yj > y)) & (x < (xj - xs) * (y - ys) / np.where(yj != ys, yj - ys, 1e-300) + xs)
    return bool(hit.sum() % 2)


def styled(rings, style, boxes=None):
    """Rings to fill even-odd, following AutoCAD's island rules.

    style 0 normal: areas alternate filled/empty by nesting depth.
    style 1 outer: only the outermost area is filled; deeper islands are empty.
    style 2 ignore: the outermost area is filled whole.
    A text box (path flag 8) only ever cuts a hole in a filled area; inside an
    empty area or outside the hatch it does nothing. Duplicate loops are kept once.
    """
    boxes = boxes or [False] * len(rings)
    seen, items = [], []
    for r, is_box in zip(rings, boxes):
        poly = flatten_ring(r)
        key = np.round(np.sort(poly, axis=0), 4)
        if any(len(k) == len(key) and np.allclose(k, key, atol=2e-4) for k in seen):
            continue
        seen.append(key)
        items.append((r, poly, is_box))
    if len(items) < 2:
        return [r for r, _, _ in items]
    area = lambda q: abs(np.ptp(q[:, 0]) * np.ptp(q[:, 1]))
    def depth(poly, pool, box=False):
        # A text box may poke past the sign border; test its center instead of a corner.
        probe = (poly.min(0) + poly.max(0)) / 2 if box else (poly[len(poly) // 2] if len(poly) else (0, 0))
        return sum(1 for other in pool if other is not poly and len(other) > 2 and area(other) > area(poly) and inside(probe, other))
    loops = [p for _, p, b in items if not b]
    keep = []
    for r, poly, is_box in items:
        d = depth(poly, loops, is_box)
        if is_box:
            # Filled where the box sits? normal: odd depth; outer: depth 1; ignore: never cut.
            filled = (d % 2 == 1) if style == 0 else (d == 1 if style == 1 else False)
            if filled:
                keep.append(r)
        elif style == 0 or d <= (1 if style == 1 else 0):
            keep.append(r)
    return keep


def exact(e):
    """(rings, closed, dense points, reference points) for one DWG entity."""
    t = e.dxftype()
    if t == 'HATCH':
        paths, rings, boxes = [], [], []
        for bp in e.paths:
            p = zpath.from_hatch_boundary_path(bp)
            paths.append(p)
            for r in rings_of(p):
                rings.append(r)
                boxes.append(bool(bp.path_type_flags & 8))
        rings = styled(rings, e.dxf.hatch_style, boxes)
        closed = True
    else:
        p = zpath.make_path(e)
        rings = rings_of(p)
        closed = bool(getattr(e, 'closed', False) or (t == 'ELLIPSE' and abs((e.dxf.end_param - e.dxf.start_param) % math.tau) < 1e-9)
                      or (t == 'SPLINE' and e.closed) or (p.is_closed if hasattr(p, 'is_closed') else False))
        paths = [p]
    lines = [np.array([(v.x, v.y) for v in p.flattening(distance=1e-4, segments=4)], float) for p in paths]
    lines = [a for a in lines if len(a)]
    dense = np.concatenate(lines) if lines else np.zeros((0, 2))
    ref = []
    # Points the legacy converter used: control points and polyline vertices.
    if t == 'HATCH':
        for bp in e.paths:
            if hasattr(bp, 'edges'):
                for g in bp.edges:
                    n = type(g).__name__
                    if n == 'SplineEdge':
                        ref += [tuple(c)[:2] for c in g.control_points] + [tuple(c)[:2] for c in g.fit_points]
            else:
                ref += [tuple(v)[:2] for v in bp.vertices]
    elif t == 'SPLINE':
        ref += [tuple(c)[:2] for c in e.control_points] + [tuple(c)[:2] for c in e.fit_points]
    # Corner points every converter keeps: segment ends of each sub-path.
    if t == 'LWPOLYLINE':
        verts = [tuple(v[:2]) for v in e.get_points('xy')]
    elif t == 'HATCH':
        verts = []
        for bp in e.paths:
            if hasattr(bp, 'edges'):
                for g in bp.edges:
                    if type(g).__name__ == 'LineEdge':
                        verts += [tuple(g.start)[:2], tuple(g.end)[:2]]
            else:
                verts += [tuple(v)[:2] for v in bp.vertices]
    else:
        verts = [(sub.start.x, sub.start.y) for p in paths for sub in p.sub_paths()]
    verts = verts or [(sub.start.x, sub.start.y) for p in paths for sub in p.sub_paths()]
    # Segments of the true outline, then single control and vertex points.
    segs = [np.stack([a[:-1], a[1:]], 1) for a in lines if len(a) > 1]
    for q in ref:
        segs.append(np.array([[q, q]], float))
    segs = np.concatenate(segs) if segs else np.zeros((0, 2, 2))
    return rings, closed, dense, segs, np.array(verts, float)


def bbox(a):
    return np.concatenate([a.min(0), a.max(0)])


def index(block):
    grid = collections.defaultdict(list)
    for e in block:
        t = e.dxftype()
        kind = next((k for k, v in SOURCES.items() if t in v), None)
        if not kind:
            continue
        rings, closed, dense, segs, verts = exact(e)
        if not len(dense):
            continue
        item = {'e': e, 'rings': rings, 'closed': closed, 'segs': segs, 'verts': verts,
                'box': bbox(dense), 'rbox': bbox(segs.reshape(-1, 2))}
        for gx in range(int(math.floor(item['rbox'][0] - .05)), int(math.floor(item['rbox'][2] + .05)) + 1):
            for gy in range(int(math.floor(item['rbox'][1] - .05)), int(math.floor(item['rbox'][3] + .05)) + 1):
                grid[(kind, gx, gy)].append(item)
    return grid


def score(points, item):
    """Distance from the legacy points to the DWG entity's curve or its control points."""
    segs = item['segs']
    best = np.full(len(points), np.inf)
    for i in range(0, len(segs), 2000):
        a, b = segs[i:i + 2000, 0], segs[i:i + 2000, 1]
        ab = b - a
        den = (ab ** 2).sum(-1)
        rel = points[:, None, :] - a[None]
        u = np.clip((rel * ab[None]).sum(-1) / np.where(den > 0, den, 1)[None], 0, 1)
        d = np.sqrt(((rel - u[..., None] * ab[None]) ** 2).sum(-1)).min(1)
        best = np.minimum(best, d)
    return float(best.mean()), float(best.max())


def find(grid, kind, points):
    box = bbox(points)
    size = max(box[2] - box[0], box[3] - box[1], 1e-6)
    tol = max(3e-3, size * 2e-3)
    seen, best = set(), (math.inf, None)
    for gx in range(int(math.floor(box[0])), int(math.floor(box[2])) + 1):
        for gy in range(int(math.floor(box[1])), int(math.floor(box[3])) + 1):
            for item in grid.get((kind, gx, gy), []):
                if id(item) in seen:
                    continue
                seen.add(id(item))
                # The legacy points sit on the curve or on its control hull.
                inner, outer = item['box'], item['rbox']
                # Coarse legacy chords may stop short of the true extremes.
                loose = max(tol, size * .03)
                if (box[0] > inner[0] + loose or box[1] > inner[1] + loose or box[2] < inner[2] - loose or box[3] < inner[3] - loose
                        or box[0] < outer[0] - tol or box[1] < outer[1] - tol or box[2] > outer[2] + tol or box[3] > outer[3] + tol):
                    continue
                mean, worst = score(points, item)
                if worst <= tol * 2 and mean < best[0]:
                    best = (mean, item)
    if best[1] is not None:
        return best[1]
    # Legacy ellipse and arc tessellation could miss the true curve. Accept the
    # nearest entity only when it is clearly nearer than any other.
    ranked = []
    for gx in range(int(math.floor(box[0])), int(math.floor(box[2])) + 1):
        for gy in range(int(math.floor(box[1])), int(math.floor(box[3])) + 1):
            for item in grid.get((kind, gx, gy), []):
                if all(item is not r[2] for r in ranked):
                    mean, worst = score(points, item)
                    ranked.append((mean, worst, item))
    ranked.sort(key=lambda r: r[0])
    if ranked and ranked[0][1] <= max(2 * tol, .15 * size) and (len(ranked) == 1 or ranked[0][0] <= .25 * ranked[1][0]):
        return ranked[0][2]
    # Legacy arcs were sometimes drawn off the true curve. Fall back to the
    # entity whose every corner point is one of the legacy points.
    fallback = (math.inf, None)
    for gx in range(int(math.floor(box[0])), int(math.floor(box[2])) + 1):
        for gy in range(int(math.floor(box[1])), int(math.floor(box[3])) + 1):
            for item in grid.get((kind, gx, gy), []):
                v = item['verts']
                d = np.sqrt(((v[:, None, :] - points[None]) ** 2).sum(-1)).min(1).max()
                ib = item['box']
                ix = max(0, min(box[2], ib[2]) - max(box[0], ib[0])) * max(0, min(box[3], ib[3]) - max(box[1], ib[1]))
                area = max((box[2] - box[0]) * (box[3] - box[1]), (ib[2] - ib[0]) * (ib[3] - ib[1]), 1e-12)
                if d <= tol and ix / area >= .7 and d < fallback[0]:
                    fallback = (d, item)
    return fallback[1]


def plain(s):
    s = plain_mtext(s)
    return ''.join(s.replace('%%U', '').replace('%%u', '').replace('%%C', 'Ø').replace('%%c', 'Ø')
                   .replace('%%D', '°').replace('%%d', '°').replace('%%P', '±').replace('%%p', '±').split()).upper()


def texts(doc, block):
    """DWG TEXT and MTEXT with their glyph outlines and anchor points."""
    scratch = doc.blocks.new('__FAMILY_TEXT__')
    out = collections.defaultdict(list)
    for e in block.query('TEXT MTEXT'):
        if e.dxftype() == 'TEXT':
            parts, value = [e], e.dxf.text
            anchors = [e.dxf.insert, e.dxf.get('align_point', e.dxf.insert)]
        else:
            copy = e.copy()
            scratch.add_entity(copy)
            with MTextExplode(scratch) as x:
                x.explode(copy, destroy=True)
            parts, value = list(scratch.query('TEXT')), e.plain_text()
            anchors = [e.dxf.insert]
        rings = []
        for part in parts:
            for p in text2path.make_paths_from_entity(part):
                rings += rings_of(p)
        if e.dxftype() == 'MTEXT':
            for part in parts:
                scratch.delete_entity(part)
        out[plain(value)].append({'e': e, 'rings': rings, 'anchors': np.array([tuple(a)[:2] for a in anchors], float),
                                  'height': e.dxf.height if e.dxftype() == 'TEXT' else e.dxf.char_height})
    return out


def build(name, dxf_dir, families):
    row = families[name]
    dwg = (ROOT / 'public/blocklab/dwg' / (name + '.dwg')).read_bytes()
    if hashlib.sha256(dwg).hexdigest() != row['sha']:
        raise SystemExit(name + ': DWG digest differs from block-families.json')
    doc = ezdxf.readfile(str(Path(dxf_dir) / (name + '.dxf')))
    grid = index(doc.blocks.get(name))
    words = texts(doc, doc.blocks.get(name))
    bundle = json.loads((PREVIEWS / (name + '.json')).read_text())
    states = row['states'] or ['Default']
    if list(bundle['items']) != states:
        raise SystemExit(name + ': preview states differ from block-families.json')
    plots, counts, misses, pending = [], collections.Counter(), [], []
    handles, used = collections.defaultdict(list), set()
    for state in states:
        items = []
        for ent in bundle['items'][state]['entities']:
            ent = dict(ent)
            t = ent['type']
            if t == 'TEXT':
                options = words.get(plain(ent['text']), [])
                pos = np.array(ent['pos'], float)
                near = min(options, key=lambda w: np.sqrt(((w['anchors'] - pos) ** 2).sum(-1)).min(), default=None)
                if near and np.sqrt(((near['anchors'] - pos) ** 2).sum(-1)).min() <= max(near['height'], 1e-3) * 2 and near['rings']:
                    items.append({'type': 'HATCH', 'pattern': 'SOLID', 'hex': ent.get('hex'), 'aci': ent.get('aci'),
                                  'rings': near['rings'], 'text': ent['text']})
                    counts['TEXT'] += 1
                elif plain(ent['text']):
                    misses.append((state, 'TEXT', ent['text']))
                    items.append(ent)
                else:
                    items.append(ent)
                continue
            if t in CURVED:
                legacy = [ent['boundary']] + ent.get('holes', []) if t == 'HATCH' else [ent['points']]
                points = np.array([p[:2] for r in legacy for p in r], float)
                item = find(grid, t, points)
                if item is None:
                    pending.append((state, len(items), t, len(points)))
                    items.append(ent)
                    continue
                handles[state].append(int(item['e'].dxf.handle, 16))
                used.add(id(item))
                if t == 'HATCH':
                    ent.pop('boundary', None)
                    ent.pop('holes', None)
                    ent['rings'] = item['rings']
                else:
                    if len(item['rings']) != 1:
                        raise SystemExit('%s %s: polyline with %d parts' % (name, state, len(item['rings'])))
                    ent['points'] = item['rings'][0]
                    ent['closed'] = item['closed']
                counts[item['e'].dxftype()] += 1
            items.append(ent)
        plots.append(items)
    # Outlines the legacy converter drew wrongly (arcs over 180 degrees, bad
    # ellipses) match no DWG curve. Each state's entities were drawn together,
    # so take the unused DWG entities of the same kind beside the state's other
    # handles, in handle order, when their count is exactly the count missing.
    pool = {id(i): i for v in grid.values() for i in v}
    orphans = sorted((i for k, i in pool.items() if k not in used), key=lambda i: int(i['e'].dxf.handle, 16))
    for state in dict.fromkeys(s for s, *_ in pending):
        mine = [p for p in pending if p[0] == state]
        own = handles.get(state)
        if not own:
            misses += [(s, t_, n) for s, _, t_, n in mine]
            continue
        plot = plots[states.index(state)]
        for kind in dict.fromkeys(p[2] for p in mine):
            want = [p for p in mine if p[2] == kind]
            for pad in (0, 2, 4, 8, 16, 32, 64):
                have = [i for i in orphans if min(own) - pad <= int(i['e'].dxf.handle, 16) <= max(own) + pad
                        and next(k for k, v in SOURCES.items() if i['e'].dxftype() in v) == kind]
                if len(have) >= len(want):
                    break
            if len(have) > len(want):
                # More unused entities than gaps: pair by overlap with the legacy outline.
                def iou(a, c):
                    ix = max(0, min(a[2], c[2]) - max(a[0], c[0])) * max(0, min(a[3], c[3]) - max(a[1], c[1]))
                    u = (a[2] - a[0]) * (a[3] - a[1]) + (c[2] - c[0]) * (c[3] - c[1]) - ix
                    return ix / u if u > 0 else 0
                picked = []
                for p_ in want:
                    legacy = plot[p_[1]]
                    pts = np.array([q[:2] for r in ([legacy['boundary']] + legacy.get('holes', []) if kind == 'HATCH' else [legacy['points']]) for q in r], float)
                    score_, best_ = max(((iou(bbox(pts), i['box']), i) for i in have if all(i is not x for x in picked)),
                                        key=lambda r: r[0], default=(0, None))
                    if score_ < .5:
                        break
                    picked.append(best_)
                if len(picked) == len(want):
                    have = picked
            if len(have) != len(want):
                misses += [(s, t_, n) for s, _, t_, n in want]
                continue
            for (_, slot, _, _), item in zip(want, have):
                ent = dict(plot[slot])
                if kind == 'HATCH':
                    ent.pop('boundary', None)
                    ent.pop('holes', None)
                    ent['rings'] = item['rings']
                else:
                    ent['points'] = item['rings'][0]
                    ent['closed'] = item['closed']
                plot[slot] = ent
                counts['by handle ' + item['e'].dxftype()] += 1
    packed = gzip.compress(json.dumps({'version': 2, 'sha': row['sha'], 'states': states, 'plots': plots},
                                      separators=(',', ':')).encode(), 9, mtime=0)
    (OUT / (name + '.json.gz')).write_bytes(packed)
    print(name, len(states), dict(counts), len(packed), 'unmatched', len(misses), misses[:6])
    return misses


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dxf-dir', required=True)
    parser.add_argument('names', nargs='*')
    args = parser.parse_args()
    families = {r['name']: r for r in json.loads((ROOT / 'public/js/block-families.json').read_text())}
    names = args.names or sorted(p.stem for p in PREVIEWS.glob('*.json'))
    for name in names:
        build(name, args.dxf_dir, families)


if __name__ == '__main__':
    main()
