"""Limit lines and crosswalks cleanup for r4. Writes /tmp/sx_clean.pkl [(lonlat geom, props)] and stats.
S1 a limit line needs one end within 3 ft of the drawn curb, else it floats in the roadway or intersection: dropped
S2 a limit line that touches or crosses a crosswalk (under 2 ft clear) is dropped (stop bar sits behind the crosswalk)
S3 a limit line whose middle part crosses a curb (runs out of the roadway) is dropped
S4 crosswalk records that overlap another by more than 30 percent of the smaller one are duplicates: one kept
   (LADOT decorative, then LADOT standard, then aerial read; larger first)"""
import pickle, collections, numpy as np, shapely
from shapely.strtree import STRtree
from pyproj import Transformer
from shapely.ops import transform
T = Transformer.from_crs(4326, 2229, always_xy=True)
pm = pickle.load(open('/tmp/la_pm.pkl', 'rb'))
A = pickle.load(open('/tmp/la_ar.pkl', 'rb')); curbs = A[2]; CT = STRtree(curbs)
XWk = ('crosswalk', 'crosswalk_std')
xw = [(g, p, transform(T.transform, g)) for g, p in pm if p['kind'] in XWk]
ll = [(g, p, transform(T.transform, g)) for g, p in pm if p['kind'] == 'limit_line']
print('crosswalks', len(xw), 'limit lines', len(ll))
# S4
foot = [h.convex_hull.buffer(1) for g, p, h in xw]
rank = lambda p: {'authoritative_ladot_296_decorative': 0, 'authoritative_ladot_161': 1}.get(p.get('provenance'), 2)
order = sorted(range(len(xw)), key=lambda i: (rank(xw[i][1]), -foot[i].area))
XT = STRtree(foot); kept = np.zeros(len(xw), bool); dropx = collections.Counter()
for i in order:
    dup = False
    for j in XT.query(foot[i]):
        if kept[j]:
            a = foot[i].intersection(foot[j]).area
            if a > 0.3 * min(foot[i].area, foot[j].area): dup = True; break
    if dup: dropx[xw[i][1].get('provenance')] += 1
    else: kept[i] = True
xw_keep = [xw[i] for i in range(len(xw)) if kept[i]]
XK = STRtree([foot[i] for i in range(len(xw)) if kept[i]]); XKg = [foot[i] for i in range(len(xw)) if kept[i]]
print('crosswalk duplicates dropped', sum(dropx.values()), dict(dropx))
dropl = collections.Counter(); ll_keep = []
for g, p, h in ll:
    if h.geom_type != 'LineString' or h.length < 2: dropl['bad'] += 1; continue
    a, b = shapely.points(h.coords[0]), shapely.points(h.coords[-1])
    da = min((curbs[j].distance(a) for j in CT.query(a.buffer(3))), default=99)
    db = min((curbs[j].distance(b) for j in CT.query(b.buffer(3))), default=99)
    if min(da, db) > 3: dropl['S1_floating'] += 1; continue
    if any(XKg[j].distance(h) < 2 for j in XK.query(h.buffer(2))): dropl['S2_on_crosswalk'] += 1; continue
    if h.length > 8:
        mid = shapely.ops.substring(h, 3, h.length - 3)
        if any(curbs[j].intersects(mid) for j in CT.query(mid)): dropl['S3_out_of_roadway'] += 1; continue
    ll_keep.append((g, p))
print('limit lines dropped', dict(dropl), 'kept', len(ll_keep))
out = [(g, p) for g, p, h in xw_keep] + ll_keep
pickle.dump({'feats': out, 'drop_xw': dict(dropx), 'drop_ll': dict(dropl)}, open('/tmp/sx_clean.pkl', 'wb'))
