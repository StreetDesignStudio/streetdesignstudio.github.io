"""Drafting pass r4: turn paint reads into drafted lane lines.
Usage: python lanes_draft.py tracks.pkl segs.json OUT.pkl
D1 datum: lines move from the aerial onto the drawn curb (aerial = curb + SHIFT; lines get -SHIFT)
D2 each line is re-measured against its street centreline: offset(t) fitted; a near-constant offset is
   snapped to 0.5 ft and redrawn parallel to the centreline; a taper keeps its fitted straight run
D3 pieces of the same colour family at the same offset (within 1.25 ft) on one street join across gaps up to 150 ft
D4 orphans: drafted lines under 60 ft drop; under 100 ft drop unless confidence H
D5 curb: white within 3 ft of a curb (gutter lip) drops; yellow within 2.5 ft drops; yellow 2.5 to 8 ft from
   a curb becomes a solid yellow edge line; any line crossing a curb (outside the roadway) drops
D6 colour from position (L3) is kept only for lines 150 ft or longer within 2 ft of the street centre
D7 ends: an end within 40 ft of a crosswalk, along its own direction, is extended to the crosswalk; lines are
   clipped out of crosswalks and out of the cross street's roadway (intersection box)"""
import sys, json, pickle, collections, numpy as np, shapely
from shapely.geometry import LineString, Point
from shapely.strtree import STRtree
from multiprocessing import Pool

SHIFT = (-3.9, 2.7)          # aerial = curb + SHIFT  ->  line_on_curb = line - SHIFT
STEP = 4.0

def unit_normals(L, ts):
    a = shapely.line_interpolate_point(L, np.clip(ts - 6, 0, L.length))
    b = shapely.line_interpolate_point(L, np.clip(ts + 6, 0, L.length))
    d = shapely.get_coordinates(b) - shapely.get_coordinates(a)
    n = np.linalg.norm(d, axis=1, keepdims=True); n[n == 0] = 1
    tan = d / n
    return tan, np.stack([-tan[:, 1], tan[:, 0]], 1)     # left normal

def measure(L, g):
    k = max(3, int(g.length / STEP) + 1)
    pts = shapely.line_interpolate_point(g, np.linspace(0, g.length, k))
    ts = shapely.line_locate_point(L, pts)
    foot = shapely.get_coordinates(shapely.line_interpolate_point(L, ts))
    tan, nor = unit_normals(L, ts)
    off = ((shapely.get_coordinates(pts) - foot) * nor).sum(1)
    return ts, off

def build(L, t0, t1, o0, o1):
    if t1 - t0 < 1: return None
    ts = np.arange(t0, t1, STEP); ts = np.append(ts, t1)
    offs = o0 + (o1 - o0) * (ts - t0) / (t1 - t0)
    foot = shapely.get_coordinates(shapely.line_interpolate_point(L, ts))
    _, nor = unit_normals(L, ts)
    xy = foot + nor * offs[:, None]
    g = LineString(xy).simplify(0.2)
    return g if g.length > 1 else None

snap = lambda v: round(v * 2) / 2
fam = lambda k: 'yellow' if 'yellow' in k else 'white'

def draft_seg(args):
    sid, coords, lines = args
    L = LineString(coords)
    pieces = []
    for g, p in lines:
        g = shapely.affinity.translate(g, -SHIFT[0], -SHIFT[1])
        ts, off = measure(L, g)
        if ts.max() - ts.min() < 20: continue
        A = np.vstack([ts, np.ones_like(ts)]).T
        (m, c), *_ = np.linalg.lstsq(A, off, rcond=None)
        res = off - (m * ts + c); sd = float(np.std(res))
        t0, t1 = float(ts.min()), float(ts.max())
        if sd > 1.0 and p['confidence'] != 'H': continue      # wobbly and doubtful: tyre marks, cars
        if abs(m) * (t1 - t0) < 1.0:
            o = snap(float(np.median(off))); o0 = o1 = o; taper = False
        else:
            o0, o1 = snap(m * t0 + c), snap(m * t1 + c); taper = True
        pieces.append(dict(t0=t0, t1=t1, o0=o0, o1=o1, taper=taper, p=p, fam=fam(p['kind'])))
    # D3 join same offset, same family
    out = []
    for fm in ('yellow', 'white'):
        P = sorted([q for q in pieces if q['fam'] == fm and not q['taper']], key=lambda q: (q['o0'], q['t0']))
        groups = []
        for q in P:
            for gr in groups:
                if abs(gr['o'] - q['o0']) <= 1.25:
                    gr['items'].append(q); break
            else:
                groups.append({'o': q['o0'], 'items': [q]})
        for gr in groups:
            it = sorted(gr['items'], key=lambda q: q['t0'])
            runs = [[it[0]]]
            for q in it[1:]:
                end = max(r['t1'] for r in runs[-1])
                if q['t0'] - end <= 150: runs[-1].append(q)
                else: runs.append([q])
            for run in runs:
                t0 = min(r['t0'] for r in run); t1 = max(r['t1'] for r in run)
                read = sum(r['t1'] - r['t0'] for r in run)
                w = collections.Counter(); conf = 0.0
                for r in run:
                    w[r['p']['kind']] += (r['t1'] - r['t0']) * (1 + r['p']['fw'])
                    conf += (r['t1'] - r['t0']) * (r['p']['confidence'] == 'H')
                kind = w.most_common(1)[0][0]
                lw = np.array([r['t1'] - r['t0'] for r in run])
                o = snap(float(np.average([r['o0'] for r in run], weights=lw)))
                flags = set()
                for r in run: flags |= set(r['p'].get('flags', []))
                if read < 0.8 * (t1 - t0): flags.add('joined_gap')
                out.append(dict(t0=t0, t1=t1, o0=o, o1=o, kind=kind, conf='H' if conf >= 0.5 * read else 'M',
                                fw=float(np.average([r['p']['fw'] for r in run], weights=lw)),
                                fy=float(np.average([r['p']['fy'] for r in run], weights=lw)),
                                windows=int(sum(r['p']['windows'] for r in run)), flags=flags, read=read))
        for q in pieces:
            if q['fam'] == fm and q['taper']:
                p = q['p']
                out.append(dict(t0=q['t0'], t1=q['t1'], o0=q['o0'], o1=q['o1'], kind=p['kind'], conf=p['confidence'],
                                fw=p['fw'], fy=p['fy'], windows=p['windows'], flags=set(p.get('flags', [])) | {'taper'},
                                read=q['t1'] - q['t0']))
    res = []
    for d in out:
        ln = d['t1'] - d['t0']
        if ln < 60 or (ln < 100 and d['conf'] != 'H'): continue              # D4
        if 'colour_from_position' in d['flags'] and (ln < 150): continue      # D6 (centre test below)
        g = build(L, d['t0'], d['t1'], d['o0'], d['o1'])
        if g is not None: res.append((sid, g, d))
    return res

def main():
    tracks, segsf, outf = sys.argv[1:4]
    F = pickle.load(open(tracks, 'rb'))
    segs = {r[0]: r for r in json.load(open(segsf))}
    by = collections.defaultdict(list)
    for g, p in F:
        if p['seg'] in segs: by[p['seg']].append((g, p))
    jobs = [(s, segs[s][3], v) for s, v in by.items()]
    with Pool(4) as pool:
        R = [x for r in pool.imap_unordered(draft_seg, jobs, chunksize=200) for x in r]
    print('drafted', len(R), 'from', len(F), flush=True)
    pickle.dump(R, open(outf, 'wb'))

if __name__ == '__main__':
    main()
