"""Burbank and Pasadena base map, edition 2026-12-08-burpas-r5 (r4 plus CAD arc sweep fix).

The drawn CAD base map (X-3714, downtown Burbank) replaces the aerial reads inside its corridors; outside them
the burpas-r3 reads stay. Also: r3 arrows and legends drawn true size from the CAD blocks, red curb 0.75 ft into the
sidewalk, signals, hydrants, lights and poles from the CAD, Pasadena signals from the city 2024 inventory.

Usage: python cad_merge_r4.py CAD.dxf R3_DIR PASADENA_SIGNALS.json OUT_DIR
CAD registration to LARIAC6 2020 (the map aerial): +3.3 ft east, +1.7 ft north in EPSG:2229, checked in the browser.
"""
import sys, math, json, gzip, collections, os
import numpy as np, ezdxf, shapely
from ezdxf import path as ezpath
from pyproj import Transformer
from shapely.geometry import LineString, Point, Polygon, MultiLineString, box, mapping, shape
from shapely.ops import linemerge, unary_union, substring
from shapely.affinity import rotate, translate, scale as sscale
from pmtiles.reader import Reader, MmapSource, all_tiles
from pmtiles.writer import Writer
from pmtiles.tile import zxy_to_tileid, TileType, Compression
import mapbox_vector_tile as mvt

DX, DY = 3.3, 1.7
EDITION = '2026-12-08-burpas-r5'
CAD_SRC = 'Street Design Studio CAD base map X-3714 (downtown Burbank)'
TO_LL = Transformer.from_crs(2229, 4326, always_xy=True)
TO_SP = Transformer.from_crs(4326, 2229, always_xy=True)
E = 4096

def _tf(T):
    def f(a):
        x, y = T.transform(a[:, 0], a[:, 1]); return np.column_stack([x, y])
    return f
def ll_geom(g):  # 2229 shapely -> lonlat shapely
    return shapely.transform(g, _tf(TO_LL))
def sp_geom(g):
    return shapely.transform(g, _tf(TO_SP))

# ---------------- r3 reader (reassemble features across z16 tiles by id) ----------------
def tile_ll(z, x, y, px, py, ext):
    n = 2 ** z; X = (x + px / ext) / n; Y = (y + 1 - py / ext) / n
    return X * 360 - 180, math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * Y))))
def read_r3(path, layer=None):
    src = MmapSource(open(path, 'rb')); z = Reader(src).header()['max_zoom']
    parts = collections.defaultdict(list); props = {}; anon = 0
    for (tz, x, y), data in all_tiles(src):
        if tz != z: continue
        if data[:2] == b'\x1f\x8b': data = gzip.decompress(data)
        for ln, l in mvt.decode(data).items():
            if layer and ln != layer: continue
            ext = l.get('extent', E)
            lo0, la0 = tile_ll(z, x, y, 0, 0, ext); lo1, la1 = tile_ll(z, x, y, ext, ext, ext)
            tb = box(lo0, la0, lo1, la1)
            for f in l['features']:
                p = f['properties']; fid = p.get('id')
                if fid is None: anon += 1; fid = f'anon{anon}'
                props[fid] = p
                g = f['geometry']; t = g['type']; c = g['coordinates']
                cv = lambda q: tile_ll(z, x, y, q[0], q[1], ext)
                if t == 'Point': parts[fid].append(Point(cv(c)))
                elif t == 'MultiPoint': parts[fid] += [Point(cv(q)) for q in c]
                elif t == 'LineString': parts[fid].append(LineString([cv(q) for q in c]).intersection(tb))
                elif t == 'MultiLineString': parts[fid] += [LineString([cv(q) for q in r]).intersection(tb) for r in c if len(r) > 1]
                elif t == 'Polygon': parts[fid].append(Polygon([cv(q) for q in c[0]]).intersection(tb))
                elif t == 'MultiPolygon': parts[fid] += [Polygon([cv(q) for q in pg[0]]).intersection(tb) for pg in c]
    out = []
    for fid, ps in parts.items():
        ps = [p for p in ps if not p.is_empty]
        if any(p.geom_type != 'Point' for p in ps): ps = [p for p in ps if p.geom_type != 'Point']
        if not ps: continue
        if ps[0].geom_type == 'Point': g = ps[0]
        else:
            u = unary_union(ps)
            if u.geom_type in ('MultiLineString', 'LineString', 'GeometryCollection'):
                ls = [q for q in getattr(u, 'geoms', [u]) if q.geom_type == 'LineString']
                g = linemerge(ls) if len(ls) > 1 else (ls[0] if ls else u)
            else: g = u
        out.append((g, props[fid]))
    return out

# ---------------- CAD ----------------
def seg_pieces(e):
    """LWPOLYLINE -> list of ('line'|'arc', coords, radius) in shifted 2229 feet."""
    pts = list(e.get_points('xyb')); n = len(pts); out = []
    if e.closed: pts = pts + [pts[0]]
    for i in range(len(pts) - 1):
        (x0, y0, b), (x1, y1, _) = pts[i], pts[i + 1]
        if abs(b) < 1e-6:
            out.append(('line', [(x0 + DX, y0 + DY), (x1 + DX, y1 + DY)], None))
        else:
            c = math.dist((x0, y0), (x1, y1)); th = 4 * math.atan(b); r = abs(c / (2 * math.sin(th / 2)))
            p = ezpath.Path((x0, y0)); p.append_path(ezpath.Path((x0, y0)))
            from ezdxf.math import bulge_to_arc, ConstructionArc
            cen, sa, ea, rr = bulge_to_arc((x0, y0), (x1, y1), b)
            k = max(4, int(abs(th) * rr / 1.0))  # vertex every ~1 ft of arc
            if ea < sa: ea += 2 * math.pi  # ezdxf gives a counterclockwise arc from sa to ea
            angs = np.linspace(sa, ea, k + 1)
            arc = [(cen[0] + rr * math.cos(a) + DX, cen[1] + rr * math.sin(a) + DY) for a in angs]
            if math.dist(arc[0], (x0 + DX, y0 + DY)) > 0.01: arc = arc[::-1]
            arc[0] = (x0 + DX, y0 + DY); arc[-1] = (x1 + DX, y1 + DY)
            out.append(('arc', arc, rr))
    # merge consecutive straight pieces
    merged = []
    for k, c, r in out:
        if k == 'line' and merged and merged[-1][0] == 'line': merged[-1][1].append(c[1])
        else: merged.append([k, list(c), r])
    return merged
def flatten(e):
    p = ezpath.make_path(e); return [(v.x + DX, v.y + DY) for v in p.flattening(0.05)]

def block_geoms(doc, name, ins, rot, sx=1.0):
    """Block linework placed in shifted 2229, as shapely lines and polygons."""
    out = []
    b = doc.blocks.get(name)
    if b is None: return out
    for e in b:
        try:
            if e.dxftype() == 'HATCH':
                for bp in e.paths:
                    pp = ezpath.from_hatch_boundary_path(bp) if hasattr(ezpath, 'from_hatch_boundary_path') else None
                    if pp is None: continue
                    v = [(q.x, q.y) for q in pp.flattening(0.05)]
                    if len(v) >= 3: out.append(('poly', v))
            else:
                v = [(q.x, q.y) for q in ezpath.make_path(e).flattening(0.05)]
                if len(v) >= 2: out.append(('line', v))
        except Exception:
            continue
    res = []
    for k, v in out:
        g = Polygon(v) if k == 'poly' else LineString(v)
        g = sscale(g, sx, sx, origin=(0, 0)); g = rotate(g, rot, origin=(0, 0)); g = translate(g, ins[0], ins[1])
        res.append(g)
    return res

def base_props(kind, extra=None, juris='burbank'):
    p = {'jurisdiction': juris, 'kind': kind, 'src': CAD_SRC, 'basis': 'cad_basemap', 'verification': 'cad_drawn',
         'img_date': '', 'source_label': 'Drawn CAD base map (approved source)', 'confidence': 'H', 'edition': EDITION}
    if extra: p.update(extra)
    return p

def load_cad(path):
    doc = ezdxf.readfile(path); m = doc.modelspace()
    C = collections.defaultdict(list)  # layer -> list of (geom2229, extra)
    for e in m:
        L = e.dxf.layer; t = e.dxftype()
        if t == 'LWPOLYLINE':
            if L == '_EX-CURB':
                for k, c, r in seg_pieces(e):
                    if len(c) < 2 or LineString(c).length < 0.2: continue
                    C['curb'].append((LineString(c), {'primitive': k, 'radius_ft': round(r, 1) if r else None}))
            else:
                v = flatten(e)
                if len(v) < 2: continue
                C[L].append((LineString(v), {'width_ft': round(e.dxf.get('const_width', 0) or 0, 2), 'closed': bool(e.closed)}))
        elif t == 'INSERT':
            ins = (e.dxf.insert.x + DX, e.dxf.insert.y + DY)
            C['INS:' + e.dxf.name].append((Point(ins), {'rot': e.dxf.rotation, 'sx': e.dxf.xscale, 'layer': L}))
    return doc, C

# ---------------- PMTiles writer (any geometry, z_min..16 by scaling the z16 cut) ----------------
def lonlat_to_px(lon, lat, z=16):
    n = 2 ** z; x = (lon + 180) / 360 * n * E
    y = (1 - math.log(math.tan(math.radians(lat)) + 1 / math.cos(math.radians(lat))) / math.pi) / 2 * n * E
    return x, y
def px_to_lonlat(X, Y, z=16):
    n = 2 ** z; return X / E / n * 360 - 180, math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * Y / E / n))))
def _px(a):
    n = 2 ** 16; lon = a[:, 0]; lat = np.radians(a[:, 1])
    return np.column_stack([(lon + 180) / 360 * n * E, (1 - np.log(np.tan(lat) + 1 / np.cos(lat)) / np.pi) / 2 * n * E])
def to_px(g):
    return shapely.transform(g, _px)
def wkt_local(g, ox, oy, s):
    g = shapely.affinity.affine_transform(g, [s, 0, 0, s, -ox * s, -oy * s])
    return shapely.set_precision(g, 0.01) if not g.is_empty else g
def write_pmtiles(features, out, layer_names, name, desc, minz, maxz=16, buf=64):
    """features: list of (lonlat geom, props, layer)."""
    tiles = collections.defaultdict(lambda: collections.defaultdict(list))
    px = [(to_px(g), p, ln) for g, p, ln in features if g is not None and not g.is_empty]
    for z in range(minz, maxz + 1):
        s = 2 ** (z - 16); T = E  # tile size in z-pixels
        for g, p, ln in px:
            gz = shapely.affinity.scale(g, s, s, origin=(0, 0))
            x0, y0, x1, y1 = gz.bounds
            for tx in range(int((x0 - buf) // T), int((x1 + buf) // T) + 1):
                for ty in range(int((y0 - buf) // T), int((y1 + buf) // T) + 1):
                    c = gz.intersection(box(tx * T - buf, ty * T - buf, (tx + 1) * T + buf, (ty + 1) * T + buf)) if gz.geom_type != 'Point' else gz
                    if c.is_empty: continue
                    if gz.geom_type == 'Point' and not (tx * T <= c.x < (tx + 1) * T and ty * T <= c.y < (ty + 1) * T): continue
                    c = shapely.affinity.translate(c, -tx * T, -ty * T)
                    if c.geom_type == 'GeometryCollection':
                        for q in c.geoms:
                            if q.geom_type in ('LineString', 'Polygon', 'MultiLineString', 'MultiPolygon') and not q.is_empty: tiles[(z, tx, ty)][ln].append((q.wkt, p))
                    elif gz.geom_type == 'Point' or c.geom_type not in ('Point', 'MultiPoint'): tiles[(z, tx, ty)][ln].append((c.wkt, p))
    order = sorted(tiles, key=lambda k: zxy_to_tileid(*k)); allx = []; ally = []
    with open(out, 'wb') as f:
        w = Writer(f)
        for z, x, y in order:
            layers = [{'name': ln, 'features': [{'geometry': wk, 'properties': {k: v for k, v in p.items() if v is not None}} for wk, p in fl]} for ln, fl in tiles[(z, x, y)].items()]
            data = mvt.encode(layers, default_options={'y_coord_down': True, 'extents': E})
            w.write_tile(zxy_to_tileid(z, x, y), gzip.compress(data))
            if z == maxz: allx += [x, x + 1]; ally += [y, y + 1]
        lo0, la1 = px_to_lonlat(min(allx) * E, min(ally) * E); lo1, la0 = px_to_lonlat(max(allx) * E, max(ally) * E)
        vls = []
        for ln in layer_names:
            fields = {}
            for g, p, l in features:
                if l != ln: continue
                for k, v in p.items():
                    if v is None: continue
                    fields[k] = 'Number' if isinstance(v, (int, float)) and not isinstance(v, bool) else ('Boolean' if isinstance(v, bool) else 'String')
            vls.append({'id': ln, 'fields': fields, 'minzoom': minz, 'maxzoom': maxz})
        header = {'tile_type': TileType.MVT, 'tile_compression': Compression.GZIP, 'min_zoom': minz, 'max_zoom': maxz,
                  'min_lon_e7': int(lo0 * 1e7), 'min_lat_e7': int(la0 * 1e7), 'max_lon_e7': int(lo1 * 1e7), 'max_lat_e7': int(la1 * 1e7),
                  'center_zoom': 15, 'center_lon_e7': int((lo0 + lo1) / 2 * 1e7), 'center_lat_e7': int((la0 + la1) / 2 * 1e7)}
        w.finalize(header, {'name': name, 'description': desc, 'format': 'pbf', 'type': 'overlay', 'vector_layers': vls})
    return {'tiles': len(order), 'bounds': [round(lo0, 6), round(la0, 6), round(lo1, 6), round(la1, 6)]}

# ---------------- CAD -> features ----------------
STRIPE = {  # layer suffix -> (kind, pattern)
    'WHITE-SOLID': ('lane_line', 'solid_white'), 'WHITE-DASH': ('lane_line', 'broken_white'), 'WHITE-LANELN': ('lane_line', 'broken_white'),
    'YELLOW-SOLID': ('solid_yellow', 'solid_yellow'), 'YELLOW-DASH': ('dashed_yellow', 'broken_yellow'), 'YELLOW-2WLTL': ('dashed_yellow', 'twltl_pair'),
}
ASSET_BLOCKS = {'FP-TRAF-MAST-ARM': 'traffic_signal_head', 'SV-FIRE-HYDRANT-E': 'fire_hydrant', 'SV-LIGHT-POLE-E': 'streetlight',
                'SV-POWER-POLE-E': 'utility_pole', 'SV-POWER-POLE-E-C5948': 'utility_pole'}
LEGEND_BLOCKS = {'CT-A24A-TYPE-IV-L': ('mutcd_arrow', 'Left turn arrow'), 'CT-A24A-TYPE-IV-R': ('mutcd_arrow', 'Right turn arrow'),
                 'CT-A24D-STOP': ('pavement_legend', 'STOP'), 'CT-A24C-BIKE-SYMBOL': ('bike_symbol', 'Bike symbol'),
                 'CT-A24A-BIKE-LANE-ARROW': ('bike_arrow', 'Bike lane arrow')}

def pair_yellow(lines):
    """Two solid yellow lines 0.5 to 1.5 ft apart and parallel become one double yellow on their centre line."""
    used = set(); out = []
    for i, (a, pa) in enumerate(lines):
        if i in used: continue
        best = None
        for j, (b, pb) in enumerate(lines):
            if j <= i or j in used: continue
            if a.distance(b) > 1.6: continue
            # parallel overlap: sample a, distance to b
            ts = np.linspace(0, a.length, 12); d = np.array([b.distance(a.interpolate(t)) for t in ts])
            share = np.mean((d > 0.4) & (d < 1.6))
            if share > 0.5: best = (j, share); break
        if best:
            j = best[0]; used |= {i, j}; b = lines[j][0]
            # centre line: offset a toward b by half the spacing
            dd = float(np.median([b.distance(a.interpolate(t)) for t in np.linspace(0, a.length, 12)]))
            for side in ('left', 'right'):
                c = a.offset_curve(dd / 2 if side == 'left' else -dd / 2)
                if c.geom_type == 'LineString' and b.distance(c.interpolate(0.5, normalized=True)) < dd / 2 + 0.05: break
            # keep the overlap with b only
            out.append((c, {'pattern': 'double_yellow', 'spacing_ft': round(dd, 2)}, 'double_yellow'))
            if b.length > a.length + 5:  # tail of b with no partner stays single
                tail = b.difference(a.buffer(1.6, cap_style='flat'))
                for t in getattr(tail, 'geoms', [tail]):
                    if t.geom_type == 'LineString' and t.length > 3: out.append((t, {'pattern': 'solid_yellow'}, 'solid_yellow'))
        else:
            out.append((a, {'pattern': 'solid_yellow'}, 'solid_yellow'))
    return out

def classify_pvmk(lines, color):
    """Width 2 ft: crosswalk bars. Width 1 ft: crosswalk edge line when a parallel 1 ft line lies 6 to 25 ft away, else stop bar."""
    out = []
    for i, (g, p) in enumerate(lines):
        w = p['width_ft']
        if w >= 1.5:
            out.append((g, {'style': 'yellow_bars' if color == 'yellow' else 'continental', 'bar_w': 24, 'width_in': 24}, 'crosswalk')); continue
        partner = False
        for j, (h, q) in enumerate(lines):
            if i == j or q['width_ft'] >= 1.5: continue
            d = g.distance(h)
            if 6 <= d <= 25 or (d < 25 and min(g.length, h.length) > 0):
                # parallel test
                a = np.array(g.coords); b = np.array(h.coords)
                va = a[-1] - a[0]; vb = b[-1] - b[0]
                if np.linalg.norm(va) < 1 or np.linalg.norm(vb) < 1: continue
                cos = abs(va @ vb) / np.linalg.norm(va) / np.linalg.norm(vb)
                mid = g.interpolate(0.5, normalized=True)
                if cos > 0.97 and 6 <= h.distance(mid) <= 25: partner = True; break
        if color == 'yellow': out.append((g, {'style': 'yellow_school', 'line_w': 12, 'width_in': 12}, 'crosswalk'))
        elif partner: out.append((g, {'style': 'two-line', 'line_w': 12, 'width_in': 12}, 'crosswalk'))
        else: out.append((g, {'width_in': 12}, 'limit_line'))
    return out

def cad_features(doc, C):
    F = collections.defaultdict(list)  # target layer -> list of (geom2229, props)
    n = 0
    def fid(prefix):
        nonlocal n; n += 1; return f'bur_cad_x3714_{prefix}_{n:05d}'
    for g, x in C['curb']:
        kind = 'curb_return' if x['primitive'] == 'arc' and (x['radius_ft'] or 0) >= 8 else 'curb_face'
        F['curb_recon'].append((g, base_props(kind, {'id': fid('curb'), 'primitive': x['primitive'], 'radius_ft': x['radius_ft'], 'n_arcs': 1 if x['primitive'] == 'arc' else 0})))
    for g, x in C['_EX-SIDEWALK']:
        F['back_sidewalk_recon'].append((g, base_props('back_of_sidewalk', {'id': fid('bsw')})))
    for g, x in C['_EX-DWY']:
        F['driveways_recon'].append((g, base_props('driveway', {'id': fid('dwy')})))
    for g, x in C['_EX-CURB-RAMP']:
        F['ramps_recon'].append((g, base_props('curb_ramp', {'id': fid('ramp')})))
    # striping
    yellow = []
    for L, items in C.items():
        if not L.startswith('_EX-STRP-'): continue
        key = L.replace('_EX-STRP-', '').replace('-PRJ', '')
        if key in ('WHITE-PVMK', 'YELLOW-PVMK'): continue
        kind, pat = STRIPE[key]
        for g, x in items:
            if kind == 'solid_yellow': yellow.append((g, x)); continue
            F['markings_recon'].append((g, base_props(kind, {'id': fid('strp'), 'pattern': pat, 'cad_layer': L})))
    for g, x, kind in pair_yellow(yellow):
        F['markings_recon'].append((g, base_props(kind, {'id': fid('strp'), **x})))
    for color in ('white', 'yellow'):
        lines = [it for L in C if L.startswith(f'_EX-STRP-{color.upper()}-PVMK') for it in C[L]]
        for g, x, kind in classify_pvmk(lines, color):
            F['markings_recon'].append((g, base_props(kind, {'id': fid('pvmk'), **x})))
    # legends and arrows: true-size block linework
    for bname, (kind, label) in LEGEND_BLOCKS.items():
        for pt, x in C.get('INS:' + bname, []):
            for g in block_geoms(doc, bname, (pt.x, pt.y), x['rot'], x['sx']):
                F['markings_recon'].append((g.exterior if g.geom_type == 'Polygon' else g,
                    base_props('pavement_symbol', {'id': fid('sym'), 'symbol_kind': kind, 'label': label, 'block': bname, 'rot': round(x['rot'], 1)})))
    # red curb
    for g, x in C['_EX-CURB-RED']:
        F['red_curb'].append((g, base_props('red_curb', {'id': fid('red'), 'curb_color': 'red', 'marking_type': 'curb_paint', 'curb_length_ft': round(g.length, 1)})))
    # assets
    for bname, at in ASSET_BLOCKS.items():
        for pt, x in C.get('INS:' + bname, []):
            p = base_props('asset', {'id': fid('asset'), 'asset_type': at, 'asset': {'traffic_signal_head': 'Signal pole with mast arm', 'fire_hydrant': 'Fire hydrant',
                    'streetlight': 'Street light', 'utility_pole': 'Utility pole'}[at]})
            if at == 'traffic_signal_head':
                ang = (x['rot'] - 90) % 360  # arm runs along block -Y
                p.update({'arm_bearing_cad': round(ang, 1), 'arm_length_ft': 31})
                F['signal_arms'].append((LineString([(pt.x, pt.y), (pt.x + 31 * math.cos(math.radians(ang)), pt.y + 31 * math.sin(math.radians(ang)))]),
                                         base_props('mast_arm', {'id': fid('arm'), 'asset': 'Signal mast arm', 'length_note': 'Drawn length 31 ft (block size, not measured)'})))
            F['physical_assets'].append((pt, p))
    for pt, x in C.get('INS:TRAFFIC SIGN & POST', []):
        F['sign_posts_unread'].append((pt, base_props('sign_post', {'id': fid('post'), 'asset_type': 'signpost', 'label': 'SIGN', 'review': 'Sign code not in the CAD'})))
    return F

# ---------------- merge ----------------
def lines_of(g):
    if g.is_empty: return []
    if g.geom_type == 'LineString': return [g]
    if g.geom_type == 'Polygon': return [g.exterior]
    return [q for q in getattr(g, 'geoms', []) for q in lines_of(q)]

def clip_out(g, mask, min_len):
    """Part of line g outside mask, pieces >= min_len; None if nothing left."""
    if not g.intersects(mask): return g
    d = g.difference(mask)
    ls = [q for q in lines_of(d) if q.length >= min_len]
    if not ls: return None
    return ls[0] if len(ls) == 1 else MultiLineString(ls)

def offset_into_sidewalk(red, curbs_tree, curbs, centers_tree, centers, off=0.75, reach=15.0):
    """Cut the red curb from the nearest parallel curb line and move it off ft toward the sidewalk."""
    mid = red.interpolate(0.5, normalized=True)
    cands = [curbs[i] for i in curbs_tree.query(red.buffer(reach))]
    best = None
    for c in cands:
        if c.distance(mid) > reach: continue
        a, b = c.project(red.interpolate(0)), c.project(red.interpolate(red.length))
        if abs(b - a) < 0.5 * red.length: continue
        sc = c.distance(mid)
        if best is None or sc < best[0]: best = (sc, c, min(a, b), max(a, b))
    if best is None: return None, None
    _, c, a, b = best
    sub = substring(c, a, b)
    if sub.length < 1: return None, None
    # sidewalk side = away from the street centre line (or away from the roadway centroid of the curb pair)
    cs = [centers[i] for i in centers_tree.query(sub.buffer(120))]
    near = min(cs, key=lambda q: q.distance(sub.interpolate(0.5, normalized=True))) if cs else None
    l = sub.offset_curve(off); r = sub.offset_curve(-off)
    if near is None: return None, best[0]
    pick = l if near.distance(l.interpolate(0.5, normalized=True)) > near.distance(r.interpolate(0.5, normalized=True)) else r
    return (pick if pick.geom_type == 'LineString' else None), best[0]

def main(cad_path, r3_dir, pas_signals_path, out_dir):
    os.makedirs(out_dir, exist_ok=True)
    doc, C = load_cad(cad_path); F = cad_features(doc, C)
    cad_curb = unary_union([g for g, p in F['curb_recon']])
    stripes = unary_union([g for g, p in F['markings_recon'] if p['kind'] != 'pavement_symbol'] + [g for g, x in C['_X-CENTERLINE']])
    core = unary_union([stripes.buffer(20), cad_curb.buffer(3)])
    walk = unary_union([cad_curb.buffer(20), unary_union([g for g, x in C['_EX-SIDEWALK']]).buffer(5)])
    curb_dupe = unary_union([cad_curb.buffer(8), core])
    rep = {'edition': EDITION, 'cad': CAD_SRC, 'registration_ft': {'dx_east': DX, 'dy_north': DY, 'reference': 'LARIAC6 2020 aerial (map imagery)', 'method': 'curb and stripe overlay, both corridor ends, Chrome'},
           'replaced': {}, 'added': {k: len(v) for k, v in F.items()}}
    out = collections.defaultdict(list)  # layer -> (lonlat geom, props)
    def add_cad(layer, target=None):
        for g, p in F[layer]: out[target or layer].append((ll_geom(g), p))
    # ---- r3 layers, clipped ----
    specs = [('curb_recon', curb_dupe, 10), ('medians_recon', core, 5), ('markings_recon', core, 5),
             ('ramps_recon', unary_union([walk, core]), 3), ('driveways_recon', unary_union([walk, core]), 3), ('back_sidewalk_recon', unary_union([walk.buffer(10), core]), 5)]
    r3_red = []; r3_sym = []
    for layer, mask, mn in specs:
        feats = read_r3(f'{r3_dir}/{layer}.pmtiles', layer); kept = dropped = clipped = 0
        maskp = shapely.prepared.prep(mask)
        for g, p in feats:
            gs = sp_geom(g)
            if layer == 'markings_recon' and p.get('kind') in ('red_curb', 'curb_paint'):
                if p.get('jurisdiction') == 'burbank' and gs.intersects(walk): dropped += 1; continue
                r3_red.append((gs, p)); continue
            if gs.geom_type == 'Point':
                if maskp.contains(gs): dropped += 1; continue
                if layer == 'markings_recon' and p.get('kind') in ('mutcd_arrow', 'pavement_legend'):
                    r3_sym.append((gs, p)); continue
                out[layer].append((g, p)); kept += 1; continue
            if not maskp.intersects(gs): out[layer].append((g, p)); kept += 1; continue
            c = clip_out(gs, mask, mn)
            if c is None: dropped += 1; continue
            out[layer].append((ll_geom(c), {**p, 'clipped_by': 'cad_x3714'})); clipped += 1
        rep['replaced'][layer] = {'kept': kept, 'clipped': clipped, 'dropped_inside_cad_area': dropped}
        print(layer, rep['replaced'][layer], flush=True)
    for layer in ('curb_recon', 'back_sidewalk_recon', 'driveways_recon', 'ramps_recon', 'markings_recon'): add_cad(layer)
    # ---- r3 arrows and legends: true-size block linework (turn arrows, STOP); word legends as text points ----
    sym = collections.Counter()
    for gs, p in r3_sym:
        # Aerial-read arrows and legends are held for review: on the sample many sit off the lane or off the roadway (handoff H5).
        out['markings_recon_review'].append((ll_geom(gs), {**p, 'review': 'arrow or legend position not verified against the lane'})); sym['held_' + str(p.get('kind'))] += 1
    rep['r3_symbols'] = dict(sym)
    # ---- red curb: CAD plus r3 aerial reads, all 0.75 ft into the sidewalk ----
    curbs_sp = [sp_geom(g) if False else None for g in []]
    allcurb = []
    for g, p in out['curb_recon']:
        for q in lines_of(sp_geom(g)): allcurb.append(q)
    ctree = shapely.STRtree(allcurb)
    centers = [g for g, x in C['_X-CENTERLINE']]
    cov = read_r3(f'{r3_dir}/coverage_recon.pmtiles')
    for g, p in cov:
        for q in lines_of(sp_geom(g)): centers.append(q)
    ztree = shapely.STRtree(centers)
    redstat = collections.Counter()
    for gs, p in [(g, p) for g, p in F['red_curb']] + r3_red:
        for piece in lines_of(gs):
            if piece.length < 2: continue
            mv, off = offset_into_sidewalk(piece, ctree, allcurb, ztree, centers)
            j = p.get('jurisdiction', 'burbank')
            if mv is None: redstat[j + '_no_curb_within_15ft'] += 1; out['red_curb_review'].append((ll_geom(piece), {**p, 'review': 'no curb line within 15 ft'})); continue
            out['markings_recon'].append((ll_geom(mv), {**p, 'geom_basis': 'curb_line', 'offset_ft': 0.75, 'position': '0.75 ft into the sidewalk from the curb line',
                                                         'moved_ft': round(off, 2), 'curb_length_ft': round(mv.length, 1)}))
            redstat[j + '_drawn'] += 1
    rep['red_curb'] = dict(redstat)
    # ---- assets ----
    add_cad('physical_assets'); add_cad('signal_arms'); add_cad('sign_posts_unread')
    if pas_signals_path and os.path.exists(pas_signals_path):
        d = json.load(open(pas_signals_path)); ed = (d.get('editingInfo') or {}).get('dataLastEditDate')
        date = __import__('datetime').datetime.utcfromtimestamp(ed / 1000).strftime('%Y-%m') if ed else ''
        for i, f in enumerate(d['features']):
            a = f['attributes']; gx = f['geometry']
            out['physical_assets'].append((Point(gx['x'], gx['y']), {'id': f'pas_sig_{i:04d}', 'jurisdiction': 'pasadena', 'asset_type': 'traffic_signal_head', 'asset': 'Signalized intersection',
                'name': f"{a.get('MAIN_STREET', '')} and {a.get('CROSS_STREET', '')}".strip(), 'src': 'City of Pasadena Traffic Signals (ArcGIS Online)', 'basis': 'agency_record',
                'verification': 'agency_record', 'record_date': date, 'kind': 'asset', 'edition': EDITION,
                'note': 'Intersection point from the city record; poles and arms not located'}))
        rep['pasadena_signals'] = {'count': len(d['features']), 'record_date': date}
    # ---- write ----
    files = {
        'curb_recon': (['curb_recon'], 12), 'medians_recon': (['medians_recon'], 13), 'markings_recon': (['markings_recon'], 13),
        'ramps_recon': (['ramps_recon'], 14), 'driveways_recon': (['driveways_recon'], 14), 'back_sidewalk_recon': (['back_sidewalk_recon'], 13),
        'assets_recon': (['physical_assets', 'signal_arms'], 15), 'review_recon': (['markings_recon_review', 'red_curb_review', 'sign_posts_unread'], 15)}
    rep['files'] = {}
    for fn, (layers, mz) in files.items():
        feats = [(g, p, ln) for ln in layers for g, p in out[ln]]
        if not feats: continue
        info = write_pmtiles(feats, f'{out_dir}/{fn}.pmtiles', layers, fn, f'Burbank and Pasadena base map {EDITION}: {fn}', mz)
        info['counts'] = {ln: len(out[ln]) for ln in layers}
        info['kinds'] = {ln: dict(collections.Counter(p.get('kind') for g, p in out[ln])) for ln in layers}
        rep['files'][fn] = info; print(fn, info, flush=True)
    json.dump(rep, open(f'{out_dir}/build_report.json', 'w'), indent=1, default=str)
    return rep

if __name__ == '__main__':
    main(*sys.argv[1:5])
