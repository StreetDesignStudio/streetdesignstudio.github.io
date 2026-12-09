"""Edition 2026-12-09-lane-lines-r4: drafted lane lines, cleaned limit lines and crosswalks, lane arrows on the curb datum."""
import sys, json, pickle, hashlib, os, collections, datetime, shapely
sys.argv = sys.argv[:1]
import cad_merge_r4 as C
ED = '2026-12-09-lane-lines-r4'; out = f'/home/user/mdgh/data/basemap/{ED}'; os.makedirs(out, exist_ok=True)
ll = lambda g: shapely.ops.transform(lambda x, y, z=None: C.TO_LL.transform(x, y), g)
MAPK = {'double_yellow': 'double_yellow', 'broken_yellow': 'dashed_yellow', 'solid_yellow': 'solid_yellow',
        'solid_white': 'lane_line', 'broken_white': 'lane_line'}
arch = {}; review = []
def write(fn, feats, desc, minz):
    info = C.write_pmtiles(feats, f'{out}/{fn}.pmtiles', ['pavement_markings'], fn, desc, minz)
    b = open(f'{out}/{fn}.pmtiles', 'rb').read()
    k = collections.Counter(p['kind'] for g, p, l in feats)
    arch[fn] = {'file': f'{fn}.pmtiles', 'layers': ['pavement_markings'], 'features': {'pavement_markings': len(feats)},
                'kinds': {'pavement_markings': dict(k)}, 'bytes': len(b), 'sha256': hashlib.sha256(b).hexdigest(),
                'bounds': info['bounds'], 'minzoom': minz, 'maxzoom': 16}
    print(fn, len(feats), arch[fn]['sha256'], len(b), info['bounds'], flush=True)
# lines
F = []; fl = collections.Counter(); conf = collections.Counter()
for g, p in pickle.load(open('/tmp/dr3.pkl', 'rb')):
    props = {'kind': MAPK[p['kind']], 'pattern': p['kind'], 'basis': 'aerial_paint_read_drafted', 'source': 'LARIAC6 2020 aerial',
             'confidence': p['confidence'], 'window_share': p['fw'], 'yellow_share': p['fy'], 'windows': p['windows']}
    if p['flags']: props['qa_flags'] = ','.join(p['flags'])
    for f in p['flags']: fl[f] += 1
    conf[p['confidence']] += 1
    G = ll(g); F.append((G, props, 'pavement_markings'))
    if p['flags'] and set(p['flags']) - {'extended_to_crosswalk'}:
        review.append({'type': 'Feature', 'geometry': json.loads(shapely.to_geojson(G)), 'properties': props})
write('lane_lines_la', F, f'Lane lines and centre lines drafted from paint {ED}', 14)
arch['lane_lines_la']['confidence'] = dict(conf); arch['lane_lines_la']['qa_flags'] = dict(fl)
# limit lines and crosswalks
S = pickle.load(open('/tmp/sx_clean.pkl', 'rb'))
write('stop_crosswalk_la', [(g, p, 'pavement_markings') for g, p in S['feats']], f'Limit lines and crosswalks, cleaned {ED}', 14)
arch['stop_crosswalk_la']['dropped'] = {'crosswalk_duplicates': S['drop_xw'], 'limit_lines': S['drop_ll']}
# arrows
AR = [(ll(g), {k: v for k, v in p.items() if not k.startswith('_')}, 'pavement_markings') for g, p in pickle.load(open('/tmp/arrows_r4.pkl', 'rb'))]
write('lane_arrows_la', AR, f'Lane arrows on the drawn curb datum {ED}', 16)
json.dump({'type': 'FeatureCollection', 'features': review}, open(f'{out}/review_lane_lines_la.geojson', 'w'), separators=(',', ':'))
man = {'schema': 'sds.basemap-release.v2', 'edition': ED, 'generated_at': datetime.datetime.utcnow().strftime('%Y-%m-%dT%H:%M:%SZ'),
 'replaces': {'lane_lines_la': 'data/basemap/2026-12-09-lane-lines-r3/lane_lines_la.pmtiles',
              'stop_crosswalk_la': 'data/basemap/2026-12-06/pavement_markings.pmtiles kinds limit_line, crosswalk, crosswalk_std',
              'lane_arrows_la': 'data/basemap/2026-12-09-lane-arrows-r1/lane_arrows_la.pmtiles'},
 'datum': 'All three archives sit on the drawn curb line (2026-11-30 curb face). Paint read from the LARIAC6 2020 aerial is moved +3.9 ft E and -2.7 ft N (EPSG:2229), the curb-to-aerial offset solved from 500+ gutter lip reads (handoff H7).',
 'method': {
  'lines': ['D1 datum as above', 'D2 offset from the street centreline fitted per line; near-constant offsets snapped to 0.5 ft and redrawn parallel; tapers keep a straight fitted run',
            'D3 pieces of one colour at the same offset (1.25 ft) joined across gaps up to 150 ft (flag joined_gap)', 'D4 drafted lines under 60 ft dropped, under 100 ft dropped unless confidence H',
            'D5 white within 3 ft of a curb and yellow within 2.5 ft dropped; yellow 2.5 to 8 ft from a curb drawn as a solid yellow edge line; lines crossing a curb dropped; dashed white within 10 ft of a curb and solid white within 4.5 ft dropped (parked cars, gutter)',
            'D6 colour from position kept only for lines 150 ft or longer centred within 4 ft between the curbs', 'D7 ends within 40 ft of a crosswalk extended to it (flag extended_to_crosswalk); lines clipped out of crosswalks and out of the cross street roadway'],
  'stop_crosswalk': ['S1 limit line with neither end within 3 ft of the curb dropped (floating)', 'S2 limit line under 2 ft from a crosswalk dropped', 'S3 limit line crossing a curb dropped',
                     'S4 crosswalk records overlapping another by more than 30 percent: one kept (LADOT decorative, LADOT standard, aerial read)'],
  'arrows': ['A1 datum as above', 'A2 arrow within 3 ft of the centre of a 9 to 16 ft lane between r4 lines moved onto the centre', 'A3 flag line_crosses_arrow where an r4 line runs through it']},
 'archives': arch, 'review': {'file': 'review_lane_lines_la.geojson', 'count': len(review)}}
json.dump(man, open(f'{out}/manifest.json', 'w'), indent=1)
open(f'{out}/README.md', 'w').write(f"""# {ED}

Drafting pass over r3. Lane and centre lines are drawn parallel to the street at 0.5 ft offsets, joined across hidden paint, and moved onto the drawn curb datum. Limit lines that float in the roadway, sit on a crosswalk or leave the roadway are removed, and duplicate crosswalk records are merged. Lane arrows move to the same datum and are centred in their lane where the lane is clear. See manifest.json for every rule.

Files: lane_lines_la.pmtiles, stop_crosswalk_la.pmtiles, lane_arrows_la.pmtiles, review_lane_lines_la.geojson, manifest.json.
""")
