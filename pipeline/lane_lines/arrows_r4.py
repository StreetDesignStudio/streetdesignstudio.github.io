"""Lane arrows onto the drawn curb datum and centred in r4 lanes.
A1 every arrow moves with the lines (+3.9 E, -2.7 N)
A2 the two r4 lines parallel to the arrow (within 10 deg) nearest each side, 9 to 16 ft apart, form its lane; an arrow
   within 3 ft of that lane centre is moved onto the centre (flag centred_in_lane); otherwise it stays on its paint
A3 flags reset against r4 lines: line_crosses_arrow where an r4 line runs through the arrow"""
import pickle, numpy as np, shapely, collections
from shapely.strtree import STRtree
DX, DY = 3.9, -2.7
A = pickle.load(open('/tmp/la_arrows_v2.pkl', 'rb'))[0]
L = pickle.load(open('/tmp/dr3.pkl', 'rb')); G = [g for g, p in L]; T = STRtree(G)
out = []; st = collections.Counter()
for g, p in A:
    g = shapely.affinity.translate(g, DX, DY); c = np.array(g.centroid.coords[0])
    h = p['_hd']; u = np.array([np.cos(h), np.sin(h)]); n = np.array([-u[1], u[0]])
    offs = []
    for j in T.query(g.centroid.buffer(16)):
        ln = G[j]; t = ln.project(g.centroid); a = ln.interpolate(max(0, t - 5)); b = ln.interpolate(min(ln.length, t + 5))
        v = np.array([b.x - a.x, b.y - a.y]); vn = np.linalg.norm(v)
        if not vn or abs(v @ u) / vn < np.cos(np.radians(10)): continue
        q = np.array(ln.interpolate(t).coords[0]); offs.append(float((q - c) @ n))
    lft = [o for o in offs if o > 0]; rgt = [o for o in offs if o < 0]
    q = dict(p); fl = [f for f in (p.get('qa_flags') or '').split(',') if f and f != 'map_line_crosses_paint']
    if lft and rgt:
        a, b = min(lft), max(rgt)
        if 9 <= a - b <= 16 and abs((a + b) / 2) <= 3:
            m = (a + b) / 2; g = shapely.affinity.translate(g, *(n * m)); fl.append('centred_in_lane'); st['centred'] += 1
            q['placement'] = 'paint_centred_in_lane'
        else: q['placement'] = 'paint'; st['on_paint'] += 1
    else: q['placement'] = 'paint'; st['no_lane'] += 1
    if any(G[j].intersects(g) for j in T.query(g)): fl.append('line_crosses_arrow'); st['crossed'] += 1
    q['qa_flags'] = ','.join(fl)
    out.append((g, q))
print(len(out), dict(st)); pickle.dump(out, open('/tmp/arrows_r4.pkl', 'wb'))
