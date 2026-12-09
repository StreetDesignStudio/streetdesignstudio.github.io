"""Place lane arrows where the aerial paint confirms them, then apply the lane rules (sss-basemap)."""
import sys, json, glob, math, pickle, collections
import numpy as np, shapely
from shapely.geometry import LineString, Point, Polygon
sys.path.insert(0, '/home/user/scripts')
S = json.load(open('/tmp/mutcd-arrows.json'))['symbols']; FT = 10.0 / 9200.0
MIN_SCORE, MIN_BAR_GAP = float(sys.argv[2]) if len(sys.argv) > 2 else 0.6, float(sys.argv[3]) if len(sys.argv) > 3 else 0.1
ar, lines, curb, _ = pickle.load(open('/tmp/la_ar.pkl', 'rb'))
inp = {r[0]: r for r in json.load(open('/tmp/wf/arrows/in.json'))}
res = {r['i']: r for f in glob.glob(sys.argv[1] + '/part-*.json') for r in json.load(open(f))}
par = pickle.load(open('/tmp/la_par.pkl', 'rb')) if len(sys.argv) > 4 else None
LONG = {'lane_line', 'double_yellow', 'bikeway', 'bus_lane'}
lg = [g for g, k in lines]; lk = [k for g, k in lines]; lt = shapely.STRtree(lg); ct = shapely.STRtree(curb)
pt = shapely.STRtree(par) if par else None
def contour(kind, x, y, hd):
    mir = kind in ('right', 'through-right'); sk = {'right': 'left', 'through-right': 'through-left'}.get(kind, kind)
    s = S[sk]; x1, y1, x2, y2 = s['source_bounds']; cx, cy = (x1 + x2) / 2, (y1 + y2) / 2
    rot = hd - math.pi / 2; co, si = math.cos(rot), math.sin(rot); P = []
    for px, py in s['points']:
        dx = (px - cx) * FT * (-1 if mir else 1); dy = -(py - cy) * FT
        P.append((x + co * dx - si * dy, y + si * dx + co * dy))
    return Polygon(P).buffer(0), s['id']
st = collections.Counter(); keep = []; review = []
for i, (g, p) in enumerate(ar):
    base = {'src_index': i, 'photo_kind': p.get('arrow_kind')}
    r = res.get(i)
    if r is None or r['status'] != 'ok': st['no_image'] += 1; review.append((g, {**base, 'reason': 'no_aerial'})); continue
    sc, kind, sg, ds, dt, scl = r['best']; gap = sc - r['bar']
    pk = r.get('photo_kind_best')
    turn = lambda k: k != 'through'
    ok_best = (turn(kind) and sc >= 0.8 and gap >= 0.2) or (kind == 'through' and sc >= 0.85 and gap >= 0.3)
    if not ok_best and pk and turn(pk[1]) and pk[0] >= 0.8:
        sc, kind, sg, ds, dt, scl = pk; ok_best = True
    if not ok_best:
        st['paint_not_found'] += 1; review.append((g, {**base, 'reason': 'paint_not_found_2020_aerial', 'score': round(sc, 2)})); continue
    _, cx, cy, ux, uy, _, src = inp[i]; nx, ny = -uy, ux
    x, y = cx + ds * ux + dt * nx, cy + ds * uy + dt * ny; tx, ty = sg * ux, sg * uy; hd = math.atan2(ty, tx)
    c = Point(x, y)
    if pt is not None and any(par[j].contains(c) and par[j].exterior.distance(c) > 12 for j in pt.query(c) if par[j].geom_type == 'Polygon'): st['in_parcel'] += 1; review.append((g, {**base, 'reason': 'paint_inside_parcel'})); continue
    # lane model across the arrow
    sec = LineString([(x - nx * 60, y - ny * 60), (x + nx * 60, y + ny * 60)])
    def offs(geoms):
        o = []
        for q in geoms:
            X = q.intersection(sec)
            for pp in getattr(X, 'geoms', [X]):
                if not pp.is_empty and pp.geom_type == 'Point': o.append((pp.x - x) * nx + (pp.y - y) * ny)
        return o
    mk = [(v, lk[k]) for k in lt.query(sec) if lk[k] in LONG for v in offs([lg[k]])]
    cu = offs([curb[k] for k in ct.query(sec)])
    rb = min([v for v in cu if v > 0.5], default=None); lb = max([v for v in cu if v < -0.5], default=None)
    inr = [(v, k) for v, k in mk if (lb is None or v > lb) and (rb is None or v < rb)]
    # driver's left is +n when travelling +u (sg=1)
    left = sorted((v * sg, k) for v, k in inr if v * sg > 0); right = sorted((-v * sg, k) for v, k in inr if v * sg < 0)
    lbound = left[0] if left else None; rbound = right[0] if right else None
    shift = 0.0; how = 'paint'
    if lbound and rbound:
        wl = lbound[0] + rbound[0]
        if 8 <= wl <= 16:
            mid = (lbound[0] - rbound[0]) / 2   # +left of current centre
            if abs(mid) <= 3: shift = mid; how = 'paint_centred_in_lane'
            else: st['off_centre_kept_paint'] += 1
    if lbound and lbound[1] == 'double_yellow' and False: pass
    # heading against the centre line: the double yellow must be on the driver's left
    dy_right = [v for v, k in right if k == 'double_yellow']; dy_left = [v for v, k in left if k == 'double_yellow']
    flag = []
    if dy_right and (not dy_left or min(dy_right) < min(dy_left)): flag.append('centre_line_on_right')   # two-way left-turn lanes or map line offset
    x += shift * (-sg * uy) * 1; y += shift * (sg * ux)
    # lane position rules
    lanes_left = sum(1 for v, k in left if k in ('lane_line',))
    lanes_right = sum(1 for v, k in right if k in ('lane_line',))
    if kind in ('left', 'through-left') and lbound and lbound[1] not in ('double_yellow',) and lanes_left > 1:
        flag.append('left_arrow_lane_check')
    if kind in ('right', 'through-right') and lanes_right > 1:
        flag.append('right_arrow_lane_check')
    poly, sid = contour(kind, x, y, hd)
    hit = [lk[k] for k in lt.query(poly) if lg[k].intersects(poly)]
    if any(h in ('crosswalk', 'crosswalk_std', 'limit_line') for h in hit): st['on_crossing'] += 1; review.append((g, {**base, 'reason': 'on_crosswalk_or_stop_bar'})); continue
    if any(h in LONG for h in hit): flag.append('map_line_crosses_paint')
    if any(curb[k].intersects(poly) for k in ct.query(poly)): st['on_curb'] += 1; review.append((g, {**base, 'reason': 'on_curb'})); continue
    keep.append((poly, {'kind': 'mutcd_arrow', 'arrow_kind': kind, 'symbol': sid, 'standard': '3B-21(CA)', 'basis': 'aerial_paint_match',
                        'source_label': 'Street photo detection, confirmed on LARIAC6 2020 aerial paint', 'img_date': '2020-02',
                        'confidence': 'H' if sc >= 0.88 else 'M', 'match_score': round(sc, 2),
                        'placement': how, 'photo_kind': p.get('arrow_kind'), 'kind_changed': kind != p.get('arrow_kind'),
                        'qa_flags': ','.join(flag), 'src_index': i, '_x': x, '_y': y, '_hd': hd}))
# duplicates (the same paint found from two photo detections)
keep.sort(key=lambda f: -f[1]['match_score']); out = []; seen = []
for f in keep:
    q = f[1]
    if any(math.hypot(q['_x'] - a, q['_y'] - b) < 6 and abs(math.remainder(q['_hd'] - h, 2 * math.pi)) < 0.6 for a, b, h in seen): st['duplicate'] += 1; continue
    seen.append((q['_x'], q['_y'], q['_hd'])); out.append(f)
st['kept'] = len(out)
for k, v in st.most_common(): print(k, v)
print(collections.Counter(f[1]['arrow_kind'] for f in out), collections.Counter(f[1]['confidence'] for f in out), sum(f[1]['kind_changed'] for f in out))
pickle.dump((out, review), open('/tmp/la_arrows_v2.pkl', 'wb'))
