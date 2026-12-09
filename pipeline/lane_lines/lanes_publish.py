"""Build edition 2026-12-09-lane-lines-r1 from tracked paint lines.
Usage: python lanes_publish.py OUT_DIR tracks.pkl [tracks2.pkl ...]"""
import sys, json, pickle, hashlib, os, collections, datetime
import numpy as np, shapely
from shapely.strtree import STRtree
args = sys.argv[1:]; sys.argv = sys.argv[:1]
import cad_merge_r4 as C
EDITION = '2026-12-09-lane-lines-r1'
out = args[0]; os.makedirs(out, exist_ok=True)
F = []
for f in args[1:]: F += pickle.load(open(f, 'rb'))
MAPK = {'double_yellow': 'double_yellow', 'broken_yellow': 'dashed_yellow', 'solid_yellow': 'solid_yellow',
        'solid_white': 'lane_line', 'broken_white': 'lane_line'}
fam = lambda p: 'y' if 'yellow' in p['kind'] else 'w'
F.sort(key=lambda gp: (-(gp[1]['confidence'] == 'H'), -gp[0].length))
tree = STRtree([g for g, p in F]); kept = np.zeros(len(F), bool); keep = []
for i, (g, p) in enumerate(F):
    dup = False
    for j in tree.query(g.buffer(1.5)):
        if j < i and kept[j] and fam(F[j][1]) == fam(p) and g.intersection(F[j][0].buffer(1.5)).length >= 0.7 * g.length:
            dup = True; break
    if not dup: kept[i] = True; keep.append(F[i])
print('lines', len(F), '->', len(keep))
feats = []; review = []; cnt = collections.Counter(); conf = collections.Counter(); flags = collections.Counter()
for g, p in keep:
    kind = MAPK[p['kind']]; pat = p['kind']
    fl = p.get('flags', [])
    props = {'kind': kind, 'pattern': pat, 'basis': 'aerial_paint_read', 'source': 'LARIAC6 2020 aerial', 'confidence': p['confidence'],
             'window_share': p['fw'], 'yellow_share': p['fy'], 'windows': p['windows']}
    if fl: props['qa_flags'] = ','.join(fl)
    lonlat = shapely.ops.transform(lambda x, y, z=None: C.TO_LL.transform(x, y), g)
    feats.append((lonlat, props, 'pavement_markings')); cnt[kind] += 1; conf[p['confidence']] += 1
    for f in fl: flags[f] += 1
    if fl: review.append({'type': 'Feature', 'geometry': json.loads(shapely.to_geojson(lonlat)), 'properties': props})
fn = 'lane_lines_la'
info = C.write_pmtiles(feats, f'{out}/{fn}.pmtiles', ['pavement_markings'], fn, f'Lane lines and centre lines read from paint {EDITION}', 14)
json.dump({'type': 'FeatureCollection', 'features': review}, open(f'{out}/review_lane_lines_la.geojson', 'w'), separators=(',', ':'))
b = open(f'{out}/{fn}.pmtiles', 'rb').read()
man = {'schema': 'sds.basemap-release.v2', 'edition': EDITION, 'generated_at': datetime.datetime.utcnow().strftime('%Y-%m-%dT%H:%M:%SZ'),
       'replaces': {'layer': 'pavement_markings kinds double_yellow, lane_line',
                    'previous': 'data/basemap/2026-12-06/pavement_markings.pmtiles (template lines, reconstructed from curb width and intersection control priors)'},
       'inputs': {'aerial': 'LARIAC6 2020 winter aerial, cached z20 tiles (about 0.4 ft per pixel)', 'centrelines': 'LA County street centrelines',
                  'curbs': '2026-11-30 curb face (registered to the aerial per area before use)', 'crosswalks': 'LADOT and aerial crosswalks'},
       'archives': {fn: {'file': f'{fn}.pmtiles', 'layers': ['pavement_markings'], 'features': {'pavement_markings': len(feats)}, 'kinds': {'pavement_markings': dict(cnt)},
                         'confidence': dict(conf), 'bytes': len(b), 'sha256': hashlib.sha256(b).hexdigest(), 'bounds': info['bounds'], 'minzoom': 14, 'maxzoom': 16, 'tiles': info['tiles']}},
       'review': {'file': 'review_lane_lines_la.geojson', 'count': len(review)}, 'qa_flags': dict(flags)}
json.dump(man, open(f'{out}/manifest.json', 'w'), indent=1)
print(json.dumps(man['archives'][fn], indent=1)[:600])
