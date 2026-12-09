"""Intersection approach list: 250 ft of every county centreline leg at each node where an arterial or collector meets another street.
Leg id = segment index * 2 + end (0 start, 1 end). Half width from the drawn curb as in lanes_segs.py."""
import pickle, json, sys, math, collections
import numpy as np
from shapely.geometry import LineString
from shapely.ops import substring
from shapely.strtree import STRtree
SHIFT = (-3.85, 2.67); REACH = 250.0
cl = pickle.load(open('/tmp/la_cl.pkl', 'rb'))
_, _, curbs, _ = pickle.load(open('/tmp/la_ar.pkl', 'rb'))
tree = STRtree(curbs)
ROAD = {'Primary', 'Secondary', 'Highway', 'Minor'}
nodes = collections.defaultdict(list)
for i, (g, p) in enumerate(cl):
    if p['type'] not in ROAD or g.geom_type != 'LineString' or g.length < 40: continue
    nodes[(round(g.coords[0][0] / 6), round(g.coords[0][1] / 6))].append((i, 0))
    nodes[(round(g.coords[-1][0] / 6), round(g.coords[-1][1] / 6))].append((i, 1))
BIG = {'Primary', 'Secondary', 'Highway'}
legs = {}; nn = 0
for k, v in nodes.items():
    if len(v) < 3: continue
    if not any(cl[i][1]['type'] in BIG for i, _ in v): continue
    nn += 1
    for i, e in v: legs[(i, e)] = 1
print('nodes', nn, 'legs', len(legs))
def hw_of(g):
    lo = []; hi = []
    for f in (0.3, 0.6):
        t = g.length * f
        a = g.interpolate(max(0, t - 3)); b = g.interpolate(min(g.length, t + 3)); q = g.interpolate(t)
        dx, dy = b.x - a.x, b.y - a.y; s = math.hypot(dx, dy) or 1; nx, ny = -dy / s, dx / s
        nl = LineString([(q.x - nx * 90, q.y - ny * 90), (q.x + nx * 90, q.y + ny * 90)])
        for j in tree.query(nl):
            x = nl.intersection(curbs[j])
            for r in getattr(x, 'geoms', [x]):
                if r.is_empty or r.geom_type != 'Point': continue
                o = (r.x + SHIFT[0] - q.x) * nx + (r.y + SHIFT[1] - q.y) * ny
                (lo if o < 0 else hi).append(o)
    if not lo or not hi: return None
    return float(min(75, max(20, round(max(-max(lo), min(hi)) + 3))))
out = []
for (i, e), _ in legs.items():
    g, p = cl[i]
    L = g.length
    seg = substring(g, 0, min(L, REACH)) if e == 0 else substring(g, max(0, L - REACH), L)
    if e == 1: seg = LineString(list(seg.coords)[::-1])   # always starts at the node
    if seg.length < 40: continue
    hw = hw_of(g)
    if hw is None: continue
    out.append([i * 2 + e, p['type'], hw, [[round(x, 2), round(y, 2)] for x, y in seg.coords]])
json.dump(out, open(sys.argv[1], 'w'), separators=(',', ':'))
print(len(out), round(sum(LineString(s[3]).length for s in out) / 5280), 'mi')
