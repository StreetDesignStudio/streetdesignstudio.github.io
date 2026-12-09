"""Turn windowed line reads (lanes/stripes2.py) into painted longitudinal lines along each county centreline segment.

Per segment:
  1. curb offsets per window from the drawn curb line, moved by the area's curb-to-aerial shift
  2. candidates within 2 ft of a curb are dropped (gutter pan, lip)
  3. candidates are chained window to window (offset within 1 ft, one missing window allowed)
  4. chains are typed from their medians:
       yellow share fy >= 0.25, yellow rise my >= 5 or blue/red-green rise ratio br < 0.8 (with br < 0.9) -> yellow; else white
       yellow: fy >= 0.7 and width >= 0.75 -> double yellow; fy >= 0.7 -> solid yellow; else broken yellow
       white:  fw >= 0.7 -> solid white; 0.15..0.65 -> broken white
     A chain must cover 2 windows or more and at least 60% of the windows in its span.
Output: (LineString, props) with basis 'read from paint', source LARIAC6 2020, confidence H/M and measures.
"""
import json, gzip, glob, math, sys, pickle
import numpy as np
from shapely.geometry import LineString
from shapely.strtree import STRtree

GUTTER = 2.0
LINK = 1.0
LINK_TAPER = 2.5   # same colour family only (tapers into turn pockets)


def normal_at(L, t):
    a = L.interpolate(max(0, t - 3)); b = L.interpolate(min(L.length, t + 3)); p = L.interpolate(t)
    dx, dy = b.x - a.x, b.y - a.y; s = math.hypot(dx, dy) or 1
    return p, -dy / s, dx / s


def curb_offsets(L, ts, R, tree, curbs, shift):
    lo = np.full(len(ts), np.nan); hi = np.full(len(ts), np.nan)
    for i, t in enumerate(ts):
        p, nx, ny = normal_at(L, t)
        nl = LineString([(p.x - nx * R, p.y - ny * R), (p.x + nx * R, p.y + ny * R)])
        for j in tree.query(nl):
            x = nl.intersection(curbs[j])
            if x.is_empty: continue
            for q in getattr(x, 'geoms', [x]):
                if q.geom_type != 'Point': continue
                o = (q.x + shift[0] - p.x) * nx + (q.y + shift[1] - p.y) * ny
                if o < 0 and (np.isnan(lo[i]) or o > lo[i]): lo[i] = o
                if o > 0 and (np.isnan(hi[i]) or o < hi[i]): hi[i] = o
    return lo, hi


def chains(win, lo, hi):
    ch = []   # each: list of (wi, cand)
    for wi, (tc, wl, pk) in enumerate(win):
        cands = []
        for c in pk:
            o = c[0]
            if not np.isnan(lo[wi]) and o < lo[wi] + GUTTER: continue
            if not np.isnan(hi[wi]) and o > hi[wi] - GUTTER: continue
            cands.append(c)
        taken = set()
        # best matches first
        pairs = []
        for k, c in enumerate(ch):
            lw, lc = c[-1]
            if wi - lw > 2: continue
            for m, q in enumerate(cands):
                d = abs(q[0] - lc[0])
                same = (q[3] >= 0.25) == (lc[3] >= 0.25)
                if d <= LINK or (d <= LINK_TAPER and same and wi - lw == 1): pairs.append((d, k, m))
        used_k = set()
        for d, k, m in sorted(pairs):
            if k in used_k or m in taken: continue
            ch[k].append((wi, cands[m])); used_k.add(k); taken.add(m)
        for m, q in enumerate(cands):
            if m not in taken: ch.append([(wi, q)])
    return ch


def classify(c, nwin, ref=0.98):
    w0, w1 = c[0][0], c[-1][0]
    span = w1 - w0 + 1; n = len(c)
    if n < (2 if nwin <= 4 else 3) or n / span < 0.6: return None
    A = np.array([q for _, q in c])
    off, wd, fw, fy, md, my, br = (np.median(A[:, i]) for i in range(7))
    o = A[:, 0]
    if len(o) >= 4 and np.median(np.abs(np.diff(o, 2))) > 0.75: return None   # zigzag, not a line (tapers drift smoothly)
    yellow = (fy >= 0.25 or my >= 5 or br <= ref - 0.12) and br < ref - 0.04
    if yellow:
        if max(fy, fw) >= 0.7: kind = 'double_yellow' if wd >= 0.75 else 'solid_yellow'
        elif max(fy, fw) >= 0.15: kind = 'broken_yellow'
        else: return None
        conf = 'H' if (my >= 6 and n >= 3) else 'M'
    else:
        if fw >= 0.7: kind = 'solid_white'
        elif 0.15 <= fw < 0.65 and n >= 3: kind = 'broken_white'
        else: return None
        conf = 'H' if (md >= 30 and n >= 3) else 'M'
    return dict(kind=kind, confidence=conf, w0=w0, w1=w1, off=float(off), offs=A[:, 0].tolist(), wis=[w for w, _ in c],
                fw=round(float(fw), 2), fy=round(float(fy), 2), my=round(float(my), 1), md=round(float(md)), br=round(float(br), 2), n=n)


def in_parcels(geom, tree, pars, depth=4.0):
    """A line whose sample points lie mostly more than `depth` ft inside private parcels is off the roadway."""
    from shapely.geometry import Point
    pts = [geom.interpolate(f, normalized=True) for f in (0.1, 0.3, 0.5, 0.7, 0.9)]
    inside = 0
    for p in pts:
        for j in tree.query(p):
            g = pars[j]
            if g.contains(p) and g.exterior.distance(p) > depth: inside += 1; break
    return inside >= 3


def clip_crosswalks(geom, tree, xws):
    """Lines stop at the crosswalk: remove the parts inside crosswalks (2 ft clear) and keep the longest remaining piece."""
    hits = [xws[j] for j in tree.query(geom) if xws[j].intersects(geom)]
    if not hits: return geom
    from shapely.ops import unary_union
    rest = geom.difference(unary_union([h.buffer(2.0) for h in hits]))
    parts = [p for p in getattr(rest, 'geoms', [rest]) if p.geom_type == 'LineString' and not p.is_empty]
    if not parts: return None
    p = max(parts, key=lambda q: q.length)
    return p if p.length >= 20 else None


def line_geom(L, win, d, ta=None, tb=None):
    """Offset line along the centreline through the chain's per-window offsets (linear between window centres)."""
    tcs = [win[w][0] for w in d['wis']]
    t0 = win[d['w0']][0] - win[d['w0']][1] / 2; t1 = win[d['w1']][0] + win[d['w1']][1] / 2
    t0 = max(0 if ta is None else ta, t0); t1 = min(L.length if tb is None else tb, t1)
    if t1 - t0 < 20: return None
    # smooth offsets: median of 3
    offs = np.array(d['offs'])
    if len(offs) >= 3:
        offs = np.array([np.median(offs[max(0, i - 1):i + 2]) for i in range(len(offs))])
    pts = []
    for t in np.linspace(t0, t1, max(2, int((t1 - t0) / 5) + 1)):
        o = float(np.interp(t, tcs, offs))
        p, nx, ny = normal_at(L, t)
        pts.append((p.x + nx * o, p.y + ny * o))
    return LineString(pts), t0, t1


def cell_shift(shift, L, cell=6000.0):
    """shift: (dx, dy) or the dict from solve_shift. Nearest solved cell within 1 cell, else the global solve."""
    if not isinstance(shift, dict): return shift
    m = L.interpolate(0.5, normalized=True); kx, ky = int(m.x // cell), int(m.y // cell)
    if (kx, ky) in shift: return shift[(kx, ky)][:2]
    near = [shift[(kx + a, ky + b)] for a in (-1, 0, 1) for b in (-1, 0, 1) if (kx + a, ky + b) in shift]
    if near: return (float(np.mean([v[0] for v in near])), float(np.mean([v[1] for v in near])))
    return shift['global'][:2]


def run(segs, R, curbs, shift, xws=None, pars=None):
    tree = STRtree(curbs)
    par_tree = STRtree(pars) if pars else None
    xw_tree = STRtree(xws) if xws else None
    feats = []; stats = {}
    for sid, r in R.items():
        segf = []
        win = r['win']
        if not win: continue
        _, typ, hw, coords = segs[sid]
        L = LineString(coords)
        ts = np.array([w[0] for w in win])
        lo, hi = curb_offsets(L, ts, hw + 8, tree, curbs, cell_shift(shift, L))
        # street ends: windows at either end without a curb on both sides are the intersection
        both = ~np.isnan(lo) & ~np.isnan(hi)
        ia = int(np.argmax(both)) if both.any() else 0
        ib = len(both) - 1 - int(np.argmax(both[::-1])) if both.any() else len(both) - 1
        ta = win[ia][0] - win[ia][1] / 2 if ia > 0 else 0.0
        tb = win[ib][0] + win[ib][1] / 2 if ib < len(win) - 1 else L.length
        chs = chains(win, lo, hi)
        # colour reference: blue/red-green rise ratio of the plainly white chains of this segment
        wb = [np.median([q[6] for _, q in c]) for c in chs if len(c) >= 3
              and np.median([q[3] for _, q in c]) < 0.1 and np.median([q[2] for _, q in c]) >= 0.3]
        ref = float(np.median(wb)) if len(wb) >= 2 else 0.98
        for c in chs:
            d = classify(c, len(win), ref)
            if not d: continue
            g = line_geom(L, win, d)
            if g is None: continue
            geom, t0, t1 = g
            if t0 < ta or t1 > tb:
                g = line_geom(L, win, d, ta, tb)
                if g is None: continue
                geom, t0, t1 = g
            if xw_tree is not None:
                geom = clip_crosswalks(geom, xw_tree, xws)
                if geom is None: continue
            if par_tree is not None and in_parcels(geom, par_tree, pars):
                continue
            gl = np.nanmedian(d['off'] - lo) if not np.isnan(lo).all() else None
            gr = np.nanmedian(hi - d['off']) if not np.isnan(hi).all() else None
            props = dict(kind=d['kind'], seg=sid, t0=round(t0, 1), t1=round(t1, 1), off=round(d['off'], 2),
                         fw=d['fw'], fy=d['fy'], my=d['my'], contrast=d['md'], br=d['br'], windows=d['n'],
                         to_curb_l=None if gl is None or np.isnan(gl) else round(float(gl), 1),
                         to_curb_r=None if gr is None or np.isnan(gr) else round(float(gr), 1),
                         confidence=d['confidence'], basis='read from paint', source='LARIAC6 2020 aerial')
            near = min(v for v in (props['to_curb_l'], props['to_curb_r'], 99) if v is not None)
            if 'yellow' in props['kind'] and near < 9 and d['n'] < 3: continue   # parked yellow cars, red curb
            segf.append((geom, props))
        for f in layout(segf):
            feats.append(f); stats[f[1]['kind']] = stats.get(f[1]['kind'], 0) + 1
    return feats, stats


def layout(fs):
    """Segment-level rules over the lines of one segment (fs: list of (geom, props)).
    L1 a white line between two yellow lines 3 to 20 ft apart (painted median) is dropped
    L2 two white lines closer than 7 ft: the weaker is dropped (bike buffer pairs excepted: both solid)
    L3 an undivided street with no yellow line: a broken line centred between the curbs (within 3 ft) is the yellow centre line
       (white never separates opposing traffic); kept as broken yellow with confidence M and flag colour_from_position
    L4 lane widths between neighbouring lines outside 9 to 15 ft are flagged lane_width"""
    def ov(f, g):
        return min(f[1]['t1'], g[1]['t1']) - max(f[1]['t0'], g[1]['t0']) >= 40
    Y = [f for f in fs if 'yellow' in f[1]['kind']]
    W = [f for f in fs if 'white' in f[1]['kind']]
    drop = set()
    for a in Y:
        for b in Y:
            if a is b or not ov(a, b): continue
            lo_, hi_ = sorted((a[1]['off'], b[1]['off']))
            if 3 <= hi_ - lo_ <= 20:
                for f in W:
                    if lo_ < f[1]['off'] < hi_ and ov(f, a) and ov(f, b): drop.add(id(f))
    for f in W:
        for g in W:
            if f is g or id(f) in drop or id(g) in drop or not ov(f, g): continue
            if abs(g[1]['off'] - f[1]['off']) < 7 and not (f[1]['kind'] == g[1]['kind'] == 'solid_white'):
                weak = min((f, g), key=lambda h: h[1]['windows'] * (h[1]['fw'] + 0.1))
                drop.add(id(weak))
    for f in W:
        p = f[1]
        if id(f) in drop or p['kind'] != 'broken_white' or any(ov(f, y) for y in Y): continue
        if p['to_curb_l'] and p['to_curb_r'] and abs(p['to_curb_l'] - p['to_curb_r']) <= 3 and p['br'] < 0.9:
            p['kind'] = 'broken_yellow'; p['confidence'] = 'M'; p['flags'] = p.get('flags', []) + ['colour_from_position']
    fam = lambda f: 'yellow' if 'yellow' in f[1]['kind'] else 'white'
    for f in fs:
        for g in fs:
            if f is g or id(f) in drop or id(g) in drop or fam(f) != fam(g) or not ov(f, g): continue
            if g[0].length <= f[0].length and g[0].intersection(f[0].buffer(1.5)).length >= 0.7 * g[0].length:
                drop.add(id(g))
    keep = [f for f in fs if id(f) not in drop]
    for f in keep:
        if f[1]['kind'] != 'broken_white': continue
        nb = [abs(g[1]['off'] - f[1]['off']) for g in keep if g is not f and ov(f, g)]
        left = [w for w in nb if w < 25]
        if left and min(left) < 9:
            f[1]['flags'] = f[1].get('flags', []) + ['lane_width']
    return keep


def solve_shift(segs, R, curbs, cell=6000.0, min_n=15):
    """Curb-to-aerial shift per cell: the gutter lip reads as a bright continuous line about at the curb face.
    For each segment side, the strongest continuous white chain within 5 ft of the drawn curb gives one sample
    r = chain offset - curb offset = n . (dx, dy) + side * bias. Solved by least squares per cell, else all cells."""
    tree = STRtree(curbs); rows = {}
    for sid, r in R.items():
        win = r['win']
        if len(win) < 3: continue
        _, typ, hw, coords = segs[sid]
        L = LineString(coords); ts = np.array([w[0] for w in win])
        lo, hi = curb_offsets(L, ts, hw + 8, tree, curbs, (0.0, 0.0))
        if np.isnan(lo).mean() > 0.3 or np.isnan(hi).mean() > 0.3: continue
        nan = np.full(len(ts), np.nan)
        chs = chains(win, nan, nan)
        p0 = L.interpolate(0); p1 = L.interpolate(L.length)
        dx, dy = p1.x - p0.x, p1.y - p0.y; s = math.hypot(dx, dy) or 1; nx, ny = -dy / s, dx / s
        mid = L.interpolate(0.5, normalized=True); key = (int(mid.x // cell), int(mid.y // cell))
        for side, c in ((-1, np.nanmedian(lo)), (1, np.nanmedian(hi))):
            best = None
            for ch in chs:
                A = np.array([q for _, q in ch])
                if len(A) < 3 or np.median(A[:, 2]) < 0.6 or np.median(A[:, 6]) < 0.85: continue
                o = float(np.median(A[:, 0]))
                if abs(o - c) > 5: continue
                if best is None or len(A) > best[0]: best = (len(A), o)
            if best: rows.setdefault(key, []).append((nx, ny, side, best[1] - c))
    def fit(rs):
        A = np.array([r[:3] for r in rs]); B = np.array([r[3] for r in rs])
        for _ in range(3):
            x, *_ = np.linalg.lstsq(A, B, rcond=None); res = B - A @ x
            k = np.abs(res) < 2 * np.std(res) + 0.3; A, B = A[k], B[k]
        return x, len(B), float(np.std(B - A @ x))
    allr = [r for v in rows.values() for r in v]
    g, n, sd = fit(allr)
    out = {'global': (float(g[0]), float(g[1]), n, sd)}
    for k, v in rows.items():
        if len(v) >= min_n:
            x, n, sd = fit(v); out[k] = (float(x[0]), float(x[1]), n, sd)
    return out


def load(readglob):
    R = {}
    for f in glob.glob(readglob):
        for r in json.load(gzip.open(f, 'rt')): R[r['id']] = r
    return R


if __name__ == '__main__':
    _, _, curbs, _ = pickle.load(open('/tmp/la_ar.pkl', 'rb'))
    segs = {s[0]: s for s in json.load(open(sys.argv[1]))}
    R = load(sys.argv[2])
    if len(sys.argv) > 4:
        shift = tuple(float(v) for v in sys.argv[4].split(','))
    else:
        sh = solve_shift(segs, R, curbs); print('shift', sh['global'], len(sh) - 1, 'cells')
        shift = sh
    xws = pickle.load(open('/tmp/la_xw.pkl', 'rb'))   # LADOT and aerial crosswalks, EPSG:2229, one polygon per leg
    print('crosswalks', len(xws))
    pars = pickle.load(open('/tmp/la_par.pkl', 'rb'))
    feats, stats = run(segs, R, curbs, shift, xws, pars)
    print(stats)
    pickle.dump(feats, open(sys.argv[3], 'wb'))
