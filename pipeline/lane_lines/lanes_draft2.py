"""Drafting pass r4, stage 2: curb rules (D5, D6), ends and clipping (D7), duplicates.
Usage: python lanes_draft2.py dr1.pkl segs.json OUT.pkl"""
import sys, json, pickle, collections, numpy as np, shapely
from shapely.geometry import LineString, Point
from shapely.strtree import STRtree
from shapely.ops import unary_union
from multiprocessing import Pool

A = pickle.load(open('/tmp/la_ar.pkl', 'rb')); CURBS = A[2]
CT = STRtree(CURBS)
XW = pickle.load(open('/tmp/la_xw.pkl', 'rb')); XT = STRtree(XW)
SEGS = {r[0]: r for r in json.load(open(sys.argv[2]))}
SL = {k: LineString(r[3]) for k, r in SEGS.items()}
SIDS = list(SL); ST = STRtree([SL[k] for k in SIDS])

def curb_dist(pts):
    idx = CT.query_nearest(pts, max_distance=120, all_matches=False)
    d = np.full(len(pts), 99.0)
    d[idx[0]] = shapely.distance(pts[idx[0]], np.array(CURBS, dtype=object)[idx[1]])
    return d

def crosses_curb(L, pts):
    ts = shapely.line_locate_point(L, pts)
    foot = shapely.line_interpolate_point(L, ts)
    segs = shapely.linestrings([[a, b] for a, b in zip(shapely.get_coordinates(foot), shapely.get_coordinates(pts))])
    hit = np.zeros(len(pts), bool)
    for i, s in enumerate(segs):
        if s.length < 0.5: continue
        for j in CT.query(s, predicate='intersects'):
            hit[i] = True; break
    return hit.mean()

def heading(g, at_end):
    c = np.array(g.coords)
    a, b = (c[-2], c[-1]) if at_end else (c[1], c[0])
    v = b - a; n = np.linalg.norm(v)
    return (b, v / n) if n else (b, None)

def extend_to_xw(g):
    flags = set(); coords = list(g.coords)
    for at_end in (False, True):
        p, v = heading(LineString(coords), at_end)
        if v is None: continue
        ray = LineString([p, p + v * 40])
        best = None
        for j in XT.query(ray, predicate='intersects'):
            x = ray.intersection(XW[j].exterior if XW[j].geom_type == 'Polygon' else XW[j].boundary)
            for q in getattr(x, 'geoms', [x]):
                if q.is_empty or q.geom_type != 'Point': continue
                d = Point(p).distance(q)
                if d > 0.5 and (best is None or d < best[0]): best = (d, (q.x, q.y))
        if best:
            if at_end: coords.append(best[1])
            else: coords.insert(0, best[1])
            flags.add('extended_to_crosswalk')
    return LineString(coords), flags

def in_cross_street(sid, g):
    """Parts of g inside the roadway of a street meeting at a sharp angle (the intersection box)."""
    L = SL[sid]
    box = []
    for j in ST.query(g.buffer(60)):
        k = SIDS[j]
        if k == sid: continue
        M = SL[k]
        if M.distance(g) > 60: continue
        m = M.interpolate(M.project(g.centroid)); tM = M.project(m)
        a = M.interpolate(max(0, tM - 5)); b = M.interpolate(min(M.length, tM + 5))
        u = np.array([b.x - a.x, b.y - a.y]); un = np.linalg.norm(u)
        c = np.array(g.coords); w = c[-1] - c[0]; wn = np.linalg.norm(w)
        if not un or not wn: continue
        cosang = abs(u @ w) / un / wn
        if cosang > 0.85: continue                 # same direction: a parallel or continuing street
        hw = SEGS[k][2]
        # cross street half width from its curbs near the crossing
        pts = shapely.points([M.interpolate(min(M.length, max(0, M.project(q)))).coords[0] for q in shapely.points(c[::max(1, len(c) // 6)])])
        dc = curb_dist(pts); hwk = float(np.median(dc[dc < 99])) if (dc < 99).any() else min(hw, 30)
        box.append(M.buffer(max(8.0, hwk - 1.0), cap_style='flat'))
    if not box: return g
    return g.difference(unary_union(box))

def work(item):
    sid, g, d = item
    flags = set(d['flags']); kind = d['kind']
    pts = shapely.line_interpolate_point(g, np.linspace(0, g.length, max(3, int(g.length / 10))))
    dc = curb_dist(pts); dmed = float(np.median(dc))
    yellow = 'yellow' in kind
    if not yellow and dmed < 3.0: return None                    # gutter lip
    if yellow and dmed < 2.5: return None
    if crosses_curb(SL[sid], pts) > 0.5: return None             # outside the roadway
    if yellow and dmed < 8.0:
        kind = 'solid_yellow'; flags.add('edge_line')
    if 'colour_from_position' in flags:
        L = SL[sid]
        # centre test: equal curb distance both sides within 2 ft
        tm = L.project(g.centroid); c = L.interpolate(tm)
        a = L.interpolate(max(0, tm - 5)); b = L.interpolate(min(L.length, tm + 5))
        t = np.array([b.x - a.x, b.y - a.y]); t /= (np.linalg.norm(t) or 1); n = np.array([-t[1], t[0]])
        q = np.array(g.centroid.coords[0])
        r1 = LineString([q, q + n * 80]); r2 = LineString([q, q - n * 80])
        def first(r):
            ds = [Point(q).distance(r.intersection(CURBS[j])) for j in CT.query(r, predicate='intersects')]
            return min(ds) if ds else None
        a1, a2 = first(r1), first(r2)
        if a1 is None or a2 is None or abs(a1 - a2) > 4.0: return None
    g2, f2 = extend_to_xw(g); flags |= f2
    for j in XT.query(g2, predicate='intersects'):
        g2 = g2.difference(XW[j].buffer(0.5))
    parts = []
    for y in getattr(g2, 'geoms', [g2]):
        if y.geom_type != 'LineString' or y.length < 40: continue
        try: z = in_cross_street(sid, y)
        except Exception: z = y
        parts += [x for x in getattr(z, 'geoms', [z]) if x.geom_type == 'LineString' and x.length >= 40]
    out = []
    for x in parts:
        p = dict(kind=kind, confidence=d['conf'], fw=round(d['fw'], 2), fy=round(d['fy'], 2), windows=d['windows'],
                 seg=sid, flags=sorted(flags), curb_ft=round(dmed, 1))
        out.append((x, p))
    return out

def main():
    R = pickle.load(open(sys.argv[1], 'rb'))
    with Pool(4) as pool:
        res = [x for r in pool.imap_unordered(work, R, chunksize=300) if r for x in r]
    print('after curb and ends', len(res), flush=True)
    # duplicates across overlapping legs: longest first, drop 70% overlap within 1.5 ft, same family
    fam = lambda p: 'y' if 'yellow' in p['kind'] else 'w'
    res.sort(key=lambda gp: (-(gp[1]['confidence'] == 'H'), -gp[0].length))
    tr = STRtree([g for g, p in res]); kept = np.zeros(len(res), bool); keep = []
    for i, (g, p) in enumerate(res):
        dup = False
        for j in tr.query(g.buffer(1.5)):
            if j < i and kept[j] and fam(res[j][1]) == fam(p) and g.intersection(res[j][0].buffer(1.5)).length >= 0.7 * g.length:
                dup = True; break
        if not dup: kept[i] = True; keep.append(res[i])
    print('after duplicates', len(keep), collections.Counter(p['kind'] for g, p in keep), flush=True)
    pickle.dump(keep, open(sys.argv[3], 'wb'))

if __name__ == '__main__':
    main()
