"""Build official-sign editor templates from pinned publisher vectors.

python pipeline/build_official_sign_templates.py

Inputs: the pinned FHWA 2024 SHS faces, the exact vector crops generated from
the pinned Caltrans PDFs, and public/js/sign-alphabets.json.
Output: public/js/sign-official.json.

FHWA and Caltrans faces keep their official border, radius, colors, symbols and
fixed legend. Only the listed variable legend is removed. LADOT S-438.0 Type B
is separately identified as a dimensioned reproduction of its scanned standard
drawing; it is not represented as publisher vector artwork.
"""
from pathlib import Path
import json
import re
import statistics
import sys

from lxml import etree
from svgelements import SVG, Shape, Path as SvgPath, Move, Close, Line, CubicBezier, QuadraticBezier, Arc

ROOT = Path(__file__).resolve().parents[1]
FACES = ROOT / 'data/reference/shs-2024-faces'
CALTRANS_FACES = ROOT / 'data/reference/caltrans-sign-faces'
CALTRANS_SOURCES = CALTRANS_FACES / 'sources.json'
OUT = ROOT / 'public/js/sign-official.json'
MIRROR = 'whizy76/mutcd-svg@e471f83eb6ec5cc00a78ff96d94f2194926ed71c'
UNITS = 72  # SHS vector faces are drawn at 72 units per inch.
SHAPES = {'path', 'rect', 'polygon', 'polyline', 'circle', 'ellipse', 'line'}
SERIES = ['B', 'C', 'D', 'E', 'EM', 'F']
TIMES = ['6 AM', '7 AM', '7:30 AM', '8 AM', '8:30 AM', '9 AM', '10 AM', '3 PM', '4 PM', '5 PM', '5:30 PM', '6 PM', '7 PM', '8 PM', '10 PM']

LADOT_S438_SOURCE = {
    'url': 'https://ladot.lacity.gov/sites/default/files/2023-02/mpp_531_02212023.pdf',
    'sha256': '68a77f604f7fd583bb973260f97d5cfd466588f4f65ea39d420dde026637cfa2',
    'pages': [91, 92, 93],
    'pageImages': {
        '91': 'f79c2623ebf3f2699858919920033073558b38e94381dd83054d4f02845a7e0e',
        '92': '187765e5df5e65445eadf99a805a7de2f9bbf33fdcc64e6d7a54e6ad1d275dc0',
        '93': '46efec9bd1df4a6539924ea8b143a643a72d8ab45602e95ac0b69401e0f69e13',
    },
}

LADOT_TYPE_B_FIXTURES = [
    {'street': 'Avenue 59', 'block': '500', 'width': 30},
    {'street': 'Sierra Bonita Av', 'block': '1100 S', 'width': 36},
    {'street': 'Beverly Estate Dr', 'block': '1100', 'width': 42},
    {'street': 'Calle Pedro Infante', 'block': '2900', 'width': 48},
    {'street': 'Paseo de las Lomas Altas', 'block': '1300', 'width': 54},
    {'street': 'Gabriel Garcia Marquez St', 'block': '100 N', 'width': 60},
]

# Bands are [x0, y0, x1, y1] in face units. An element belongs to a band when its
# bounding box lies inside. "text" is the official legend the band replaces.
CONFIG = [
    {'code': 'R7-4a', 'file': 'R07-04A', 'title': 'No Stopping Any Time', 'group': 'No parking and no stopping', 'inner': 3, 'slots': [],
     'arrows': [{'id': 'arrow', 'band': [140, 1030, 720, 1200], 'axis': 432, 'official': 'both', 'single': 'R07-01'}]},
    {'code': 'R7-1', 'file': 'R07-01', 'title': 'No Parking Any Time', 'group': 'No parking and no stopping', 'inner': 3, 'slots': [],
     'arrows': [{'id': 'arrow', 'band': [140, 1030, 720, 1200], 'axis': 432, 'official': 'left', 'both': 'R07-04A'}]},
    {'code': 'R7-2', 'file': 'R07-02', 'title': 'No Parking (Part-Time)', 'group': 'No parking and no stopping', 'inner': 3, 'slots': [
        {'id': 'from', 'label': 'From', 'band': [60, 830, 805, 1000], 'text': '8:30 AM', 'options': TIMES},
        {'id': 'to', 'label': 'To', 'band': [60, 1030, 805, 1200], 'text': 'TO 5:30 PM', 'options': TIMES, 'prefix': 'TO '}]},
    {'code': 'R7-2a', 'file': 'R07-02A', 'title': 'No Parking (Part-Time) with arrow', 'group': 'No parking and no stopping', 'inner': 3, 'slots': [
        {'id': 'from', 'label': 'From', 'band': [60, 660, 805, 830], 'text': '8:30 AM', 'options': TIMES},
        {'id': 'to', 'label': 'To', 'band': [60, 850, 805, 1020], 'text': 'TO 5:30 PM', 'options': TIMES, 'prefix': 'TO '}],
     'arrows': [{'id': 'arrow', 'band': [140, 1030, 720, 1200], 'axis': 432, 'official': 'right'}]},
    {'code': 'R7-4', 'file': 'R07-04', 'title': 'No Standing Any Time', 'group': 'No parking and no stopping', 'inner': 3, 'slots': [],
     'arrows': [{'id': 'arrow', 'band': [140, 1030, 720, 1200], 'axis': 432, 'official': 'both', 'single': 'R07-01'}]},
    {'code': 'R7-6', 'file': 'R07-06', 'title': 'No Parking Loading Zone', 'group': 'No parking and no stopping', 'slots': [], 'inner_box': [54, 54, 810, 1242]},
    {'code': 'R7-3', 'file': 'R07-03', 'title': 'No Parking Except Sundays and Holidays', 'group': 'No parking and no stopping', 'inner': 3, 'slots': [],
     'arrows': [{'id': 'arrow', 'band': [140, 1030, 720, 1200], 'axis': 432, 'official': 'both', 'single': 'R07-01'}]},
    {'code': 'R7-107', 'file': 'R07-107', 'title': 'No Parking Bus Stop', 'group': 'No parking and no stopping', 'slots': [],
     'inner_box': [54, 54, 810, 1242],
     'arrows': [{'id': 'arrow', 'band': [140, 1030, 720, 1200], 'axis': 432, 'official': 'right'}]},
    {'code': 'R7-9', 'file': 'R07-09', 'title': 'No Parking Bike Lane', 'group': 'No parking and no stopping', 'slots': [], 'inner_box': [54, 54, 810, 1242]},
    {'code': 'R7-9a', 'file': 'R07-09A', 'title': 'No Parking Bike Lane (symbol)', 'group': 'No parking and no stopping', 'slots': [], 'inner_box': [54, 54, 810, 1242]},
    {'code': 'R8-3', 'file': 'R08-03', 'title': 'No Parking (symbol)', 'group': 'No parking and no stopping', 'slots': [], 'inner_box': [27, 27, 837, 837]},
    {'code': 'R7-201aP', 'file': 'R07-201AP', 'title': 'Tow-Away Zone (plaque)', 'group': 'No parking and no stopping', 'slots': [], 'inner_box': [54, 54, 810, 378]},
    {'code': 'R7-201P', 'file': 'R07-201P', 'title': 'Tow-Away Zone (symbol plaque)', 'group': 'No parking and no stopping', 'slots': [], 'inner_box': [54, 54, 810, 378]},
    {'code': 'R7-202P', 'file': 'R07-202P', 'title': 'This Side of Sign (plaque)', 'group': 'No parking and no stopping', 'slots': [], 'inner_box': [54, 54, 810, 378]},
    {'code': 'R7-108', 'file': 'R07-108', 'title': 'Parking Allowed (Time Limit, Part-Time)', 'group': 'Parking allowed', 'slots': [
        {'id': 'limit', 'label': 'Hour limit', 'band': [60, 100, 245, 420], 'text': '2', 'options': ['1', '2', '3', '4'],
         'limits': [60, 245]},
        {'id': 'from', 'label': 'From', 'band': [60, 580, 805, 750], 'text': '8:30 AM', 'options': TIMES},
        {'id': 'to', 'label': 'To', 'band': [60, 815, 805, 985], 'text': 'TO 5:30 PM', 'options': TIMES, 'prefix': 'TO '}],
     'inner_box': [54, 54, 810, 1242]},
    {'code': 'R7-5', 'file': 'R07-05', 'title': 'Parking Permitted (Time Limit)', 'group': 'Parking allowed', 'inner': 3, 'slots': [
        {'id': 'hours', 'label': 'Hours', 'band': [60, 130, 805, 300], 'text': 'ONE', 'options': ['ONE', 'TWO', 'THREE', 'FOUR']},
        {'id': 'unit', 'label': 'Unit', 'band': [60, 420, 805, 590], 'text': 'HOUR', 'options': ['HOUR', 'HOURS']}]},
    {'code': 'R7-8', 'file': 'R07-08', 'title': 'Reserved Parking (accessible)', 'group': 'Parking allowed', 'slots': [], 'inner_box': [54, 54, 810, 1242]},
    {'code': 'R2-1', 'file': 'R02-01', 'title': 'Speed Limit', 'group': 'Speed', 'inner': 3, 'slots': [
        {'id': 'speed', 'label': 'Speed (mph)', 'band': [100, 1380, 2060, 2300], 'text': '50',
         'options': [str(n) for n in range(15, 75, 5)]}]},
    {'code': 'D1-1', 'file': 'D01-01', 'title': 'Destination (1 line)', 'group': 'Guide', 'inner': 2, 'slots': [
        {'id': 'line1', 'label': 'Destination', 'band': [1500, 400, 3840, 900], 'text': 'Pulaski', 'align': 'start'}],
     'arrows': [{'id': 'arrow', 'band': [480, 400, 1160, 900], 'axis': 1944, 'official': 'left', 'carries': ['line1']}]},
    {'code': 'D1-2', 'file': 'D01-02', 'title': 'Destination (2 lines)', 'group': 'Guide', 'inner_box': [54, 54, 4482, 2106], 'slots': [
        {'id': 'line1', 'label': 'Top destination', 'band': [1500, 320, 4300, 800], 'text': 'Brookfield', 'align': 'start'},
        {'id': 'line2', 'label': 'Bottom destination', 'band': [400, 1360, 3200, 2000], 'text': 'Onondaga', 'align': 'start'}],
     'arrows': [{'id': 'arrow1', 'band': [400, 320, 1100, 800], 'axis': 2268, 'official': 'left', 'carries': ['line1'], 'label': 'Top arrow'},
                {'id': 'arrow2', 'band': [3440, 1370, 4120, 1830], 'axis': 2268, 'official': 'right', 'carries': ['line2'], 'label': 'Bottom arrow'}]},
    # D1-3 deliberately exposes only the horizontal middle arrow. The fixed
    # vertical arrow on line 1 and horizontal arrow on line 3 remain the exact
    # SHS artwork; the editor does not offer a misleading horizontal control
    # for an upward arrow.
    {'code': 'D1-3', 'file': 'D01-03', 'title': 'Destination (3 lines)', 'group': 'Guide', 'inner_box': [72, 72, 5544, 4248], 'slots': [
        {'id': 'line1', 'label': 'Top destination', 'band': [2000, 400, 4400, 1100], 'text': 'Horton', 'align': 'start'},
        {'id': 'line2', 'label': 'Middle destination', 'band': [2000, 1800, 5050, 2500], 'text': 'Hanover', 'align': 'start'},
        {'id': 'line3', 'label': 'Bottom destination', 'band': [700, 3200, 3300, 4100], 'text': 'Liberty', 'align': 'start',
         'fixedAfter': [4000, 3200, 5050, 4100]}],
     'arrows': [{'id': 'arrow2', 'band': [600, 1800, 1550, 2500], 'axis': 2808, 'official': 'left', 'carries': ['line2'], 'label': 'Middle arrow'}]},
    {'code': 'D3-1a', 'file': 'D03-01A', 'title': 'Street Name with Route Sign', 'group': 'Street name', 'inner': 2, 'slots': [
        {'id': 'route', 'label': 'Route number', 'band': [250, 150, 760, 440], 'text': '124', 'limits': [230, 772]},
        {'id': 'street', 'label': 'Street name', 'band': [1050, 120, 2700, 450], 'text': 'Harrison', 'align': 'start'},
        {'id': 'suffix', 'label': 'Suffix', 'band': [2800, 180, 3200, 450], 'text': 'St', 'align': 'start', 'after': 'street',
         'options': ['St', 'Ave', 'Blvd', 'Dr', 'Rd', 'Pl', 'Ln', 'Way', 'Ct']}]},
]

CALTRANS_TITLES = {
    'R26K(CA)': 'Tow-Away No Parking',
    'R26L(CA)': 'Tow-Away No Stopping Any Time',
    'R30C(CA)': 'No Parking 2 AM to 6 AM Except by Permit',
    'R30D(CA)': 'Citywide No Parking 2 AM to 6 AM Except by Permit',
    'R30E(CA)': 'No Parking with Double Arrow',
    'R30F(CA)': 'No Stopping School Days',
}


def caltrans_config():
    """Fixed faces with native vector Caltrans sheets; exclusions stay explicit."""
    sources = json.loads(CALTRANS_SOURCES.read_text())['sources']
    if set(CALTRANS_TITLES) != {source['code'] for source in sources}:
        raise SystemExit('Caltrans face manifest does not match the bounded template set')
    return [{
        'code': source['code'], 'file': source['file'], 'directory': CALTRANS_FACES,
        'title': CALTRANS_TITLES[source['code']], 'group': 'California curb signs',
        'inner_box': [0, 0, source['width'] * UNITS, source['height'] * UNITS],
        'slots': [], 'sourceMeta': source,
    } for source in sources]


def shapes(code, directory=FACES):
    """Return lxml shape elements with computed fill and bbox, in document order."""
    path = directory / (code + '.svg')
    parsed = [e for e in SVG.parse(str(path), reify=True).elements()
              if isinstance(e, Shape) and not isinstance(e, SVG)]
    tree = etree.parse(str(path))
    raw = [e for e in tree.iter() if isinstance(e.tag, str) and etree.QName(e).localname in SHAPES]
    if len(raw) != len(parsed):
        raise SystemExit(code + ': shape count mismatch')
    rows = []
    for node, shape in zip(raw, parsed):
        box = shape.bbox()
        rows.append({'node': node, 'fill': str(shape.fill), 'box': [float(v) for v in box], 'shape': shape})
    view = [float(v) for v in tree.getroot().get('viewBox').split()]
    return rows, view


def loops(shape):
    """Closed polylines in face units for CAD. Lines keep their vertices; curves sample every 4 units."""
    out, ring = [], []
    for seg in SvgPath(shape).segments():
        if isinstance(seg, Move):
            if len(ring) > 2:
                out.append(ring)
            ring = [seg.end]
        elif isinstance(seg, (Line, Close)):
            ring.append(seg.end)
        else:
            n = max(2, int(seg.length(error=1e-2) / 4) + 1)
            ring.extend(seg.point(i / n) for i in range(1, n + 1))
    if len(ring) > 2:
        out.append(ring)
    result = []
    for ring in out:
        pts = []
        for p in ring:
            q = [round(float(p.x), 1), round(float(p.y), 1)]
            if not pts or q != pts[-1]:
                pts.append(q)
        if len(pts) > 2 and pts[0] == pts[-1]:
            pts.pop()
        if len(pts) > 2:
            result.append([v for q in pts for v in q])
    return result


def absolute(shape):
    """Absolute M/L/C/Z path data, so the editor can move vertices to lengthen a face."""
    out = []
    f = lambda p: '%s %s' % (round(float(p.x), 2), round(float(p.y), 2))
    for seg in SvgPath(shape).segments():
        if isinstance(seg, Move):
            out.append('M' + f(seg.end))
        elif isinstance(seg, Close):
            out.append('Z')
        elif isinstance(seg, Line):
            out.append('L' + f(seg.end))
        elif isinstance(seg, CubicBezier):
            out.append('C' + ' '.join(f(q) for q in (seg.control1, seg.control2, seg.end)))
        elif isinstance(seg, QuadraticBezier):
            c1 = seg.start + (seg.control - seg.start) * (2 / 3)
            c2 = seg.end + (seg.control - seg.end) * (2 / 3)
            out.append('C' + ' '.join(f(q) for q in (c1, c2, seg.end)))
        elif isinstance(seg, Arc):
            for c in seg.as_cubic_curves():
                out.append('C' + ' '.join(f(q) for q in (c.control1, c.control2, c.end)))
        else:
            raise SystemExit('Unsupported segment ' + type(seg).__name__)
    return ''.join(out)


def inside(box, band):
    return box[0] >= band[0] and box[1] >= band[1] and box[2] <= band[2] and box[3] <= band[3]


def markup(row):
    node = row['node']
    attrs = {k: v for k, v in node.attrib.items() if k not in {'class', 'id', 'style'}}
    attrs['fill'] = row['fill']
    tag = etree.QName(node).localname
    return '<' + tag + ''.join(' %s="%s"' % (k, v.replace('"', '&quot;')) for k, v in attrs.items()) + '/>'


FLAT = set('BDEFHIKLMNPRTUVXYZ1247')


def fit(glyphs, text, letters):
    """Measure cap height, letter and word spacing, and series from official paths."""
    chars = [c for c in text if c != ' ']
    if len(chars) != len(glyphs):
        raise SystemExit('Legend %r has %d paths' % (text, len(glyphs)))
    # Round letters overshoot. Prefer flat capitals and figures for the height.
    pick = ([i for i, c in enumerate(chars) if c in FLAT] or
            [i for i, c in enumerate(chars) if c.isupper() or c.isdigit()] or list(range(len(chars))))
    results = []
    for series in SERIES:
        alphabet = letters[series]['letters']
        ks = [(glyphs[i][3] - glyphs[i][1]) / (alphabet[chars[i]][4] - alphabet[chars[i]][2]) for i in pick]
        k = statistics.median(ks)
        widths = [abs((g[2] - g[0]) - (alphabet[c][3] - alphabet[c][1]) * k) / max(1, g[2] - g[0])
                  for c, g in zip(chars, glyphs)]
        # Least squares: official offset = track * letter offset + gap * spaces before.
        pen, spaces, rows = 0, 0, []
        for c in text:
            if c == ' ':
                spaces += 1
                continue
            rows.append(((pen + alphabet[c][1]) * k, spaces))
            pen += alphabet[c][0]
        base = rows[0][0]
        official = [g[0] - glyphs[0][0] for g in glyphs]
        xs = [r[0] - base for r in rows]
        ns = [r[1] for r in rows]
        sxx, sxn, snn = sum(x * x for x in xs), sum(x * n for x, n in zip(xs, ns)), sum(n * n for n in ns)
        sxo, sno = sum(x * o for x, o in zip(xs, official)), sum(n * o for n, o in zip(ns, official))
        if snn and sxx * snn - sxn * sxn:
            det = sxx * snn - sxn * sxn
            track, gap = (sxo * snn - sno * sxn) / det, (sxx * sno - sxn * sxo) / det
        else:
            track, gap = (sxo / sxx if sxx else 1), None
        space = gap / k if gap is not None else None
        results.append((statistics.mean(widths), series, k * 1000, track, space))
    error, series, cap, track, space = min(results)
    snapped = round(cap / UNITS * 8) / 8 * UNITS
    if abs(snapped - cap) / cap < .02:
        cap = snapped
    return series, cap, track, space, error, {r[1]: round(r[0], 4) for r in results}


def ladot_type_b_template():
    """Dimensioned reproduction of LADOT S-438.0 Type B, sheets 3–5 of 9.

    The scanned standard supplies dimensions and notes rather than native vector
    artwork. Geometry is therefore produced by the editor from these controls:
    6-inch main field, 4-inch centered pendant, 24-inch pendant span, three
    4-inch half-width segments (8-inch flat), R0.5 outer corners, and the R5 /
    R3.5 transition callouts. `outlineMode` keeps it out of the publisher-vector
    stretch path used by FHWA and Caltrans templates.
    """
    fixtures = []
    for fixture in LADOT_TYPE_B_FIXTURES:
        if len(fixture['street']) > 26:
            raise SystemExit('LADOT Type B fixture exceeds the S-438.0 character table')
        fixtures.append({**fixture, 'characters': len(fixture['street'])})
    return {
        'code': 'S-438.0-B',
        'title': 'Local Street Name Blade · Type B',
        'group': 'Street name',
        'w': 30,
        'h': 10,
        'viewBox': [0, 0, 30 * UNITS, 10 * UNITS],
        'units': UNITS,
        'fixed': '',
        'shapes': [],
        'art': [],
        'slots': [
            {'id': 'street', 'label': 'Street name', 'text': 'Avenue 59', 'series': 'B',
             'cap': 4, 'track': 1, 'space': None, 'fitError': 0, 'align': 'middle',
             'anchor': 15 * UNITS, 'baseline': 5 * UNITS, 'fill': '#ffffff',
             'officialWidth': None, 'limits': [2 * UNITS, 28 * UNITS], 'options': None,
             'prefix': '', 'case': 'mixed', 'right': None, 'dynamicCenter': True,
             'spacingMode': 'ladot45', 'wordSpaceGlyph': 'O'},
            {'id': 'block', 'label': 'Block and cardinal', 'text': '500', 'series': 'B',
             'cap': 3, 'track': 1, 'space': None, 'fitError': 0, 'align': 'middle',
             'anchor': 15 * UNITS, 'baseline': 9 * UNITS, 'fill': '#ffffff',
             'officialWidth': None, 'limits': [3 * UNITS, 27 * UNITS], 'options': None,
             'prefix': '', 'case': 'upper', 'right': None, 'dynamicCenter': True,
             'centeredLimits': True, 'spacingMode': 'ladot45', 'wordSpaceGlyph': 'O'},
        ],
        'arrows': [],
        'stretch': True,
        'outlineMode': 'ladotTypeB',
        'widthSlot': 'street',
        'widthTable': [
            {'maxCharacters': 12, 'width': 30},
            {'maxCharacters': 16, 'width': 36},
            {'maxCharacters': 18, 'width': 42},
            {'maxCharacters': 20, 'width': 48},
            {'maxCharacters': 24, 'width': 54},
            {'maxCharacters': 26, 'width': 60},
        ],
        'fixtures': fixtures,
        'geometry': {
            'mainHeight': 6, 'pendantHeight': 4, 'pendantSpan': 24,
            'halfSegments': [4, 4, 4], 'flatWidth': 8,
            'outerRadius': .5, 'transitionRadii': [5, 3.5],
            'transitionBreak': [4, 2], 'symmetric': True,
        },
        'authority': 'LADOT',
        'jurisdiction': 'Los Angeles, California',
        'kindLabel': 'LADOT S-438.0 · Type B',
        'layoutLabel': 'LADOT dimensioned reproduction · Type B',
        'faceLabel': 'Dimensioned reproduction, not publisher vector artwork',
        'letteringLabel': 'FHWA Series B · LADOT 45% pair spacing',
        'drawingPrefix': 'LADOT',
        'source': 'LADOT Manual of Policies and Procedures 531 (02/2023), S-438.0, sheets 3–5 of 9',
        'sourceUrl': LADOT_S438_SOURCE['url'],
        'sourceSha256': LADOT_S438_SOURCE['sha256'],
        'sourcePages': LADOT_S438_SOURCE['pages'],
        'sourcePageSha256': LADOT_S438_SOURCE['pageImages'],
        'page': LADOT_S438_SOURCE['url'] + '#page=91',
        'sourceLinkLabel': 'LADOT MPP 531 PDF · pp. 91–93',
        'nativeAutoCAD': 'NOT RUN',
    }


def build():
    letters = json.loads((ROOT / 'public/js/sign-alphabets.json').read_text())['series']
    templates = []
    # Keep curb restrictions together in the chooser; speed and guide signs
    # remain after both national and California parking groups.
    split = next(i for i, spec in enumerate(CONFIG) if spec['group'] == 'Speed')
    specs = CONFIG[:split] + caltrans_config() + CONFIG[split:]
    for spec in specs:
        rows, view = shapes(spec['file'], spec.get('directory', FACES))
        w, h = view[2] / UNITS, view[3] / UNITS
        inner = rows[spec['inner']]['box'] if 'inner' in spec else spec['inner_box']
        used, slots, arrows = set(), [], []
        clearance = []
        for slot in spec['slots']:
            members = [i for i, r in enumerate(rows) if i not in used and inside(r['box'], slot['band'])]
            members.sort(key=lambda i: rows[i]['box'][0])
            glyphs = [rows[i]['box'] for i in members]
            series, cap, track, space, error, table = fit(glyphs, slot['text'], letters)
            if error > .06:
                raise SystemExit('%s %s: no FHWA series within 6%% (%s)' % (spec['code'], slot['id'], table))
            used.update(members)
            left, right = min(g[0] for g in glyphs), max(g[2] for g in glyphs)
            # Calibrate spacing so the editor's layout of the official legend
            # spans exactly the official width (same model as sign-editor.js).
            alphabet = letters[series]
            space_ = space if space is not None else alphabet['space'] * track
            kf = cap / 1000
            def extent(scale):
                pen = spaces = 0
                lo, hi = float('inf'), float('-inf')
                for c in slot['text']:
                    if c == ' ':
                        spaces += 1
                        continue
                    origin = (track * pen + space_ * spaces) * kf * scale
                    lo, hi = min(lo, origin + alphabet['letters'][c][1] * kf), max(hi, origin + alphabet['letters'][c][3] * kf)
                    pen += alphabet['letters'][c][0]
                return hi - lo
            lo_, hi_ = .8, 1.2
            for _ in range(60):
                mid = (lo_ + hi_) / 2
                lo_, hi_ = (mid, hi_) if extent(mid) < right - left else (lo_, mid)
            calibration = (lo_ + hi_) / 2 if len(glyphs) > 1 else 1
            track *= calibration
            space = space * calibration if space is not None else None
            # Baseline: bottom of flat glyphs, i.e. the most common bottom edge.
            baseline = statistics.mode(round(g[3]) for g in glyphs)
            align = slot.get('align', 'middle')
            clearance.append(min(left - inner[0], inner[2] - right))
            fills = {rows[i]['fill'] for i in members}
            if len(fills) != 1:
                raise SystemExit(spec['code'] + ': mixed legend colors')
            slots.append({'id': slot['id'], 'label': slot['label'], 'text': slot['text'], 'series': series,
                          'cap': round(cap / UNITS, 3), 'track': round(track, 4), 'space': round(space) if space else None, 'fitError': round(error, 4),
                          'align': align, 'anchor': round((left + right) / 2 if align == 'middle' else left, 2),
                          'baseline': baseline, 'fill': fills.pop(), 'officialWidth': round(right - left, 2),
                          'limits': slot.get('limits'), 'options': slot.get('options'), 'prefix': slot.get('prefix', ''),
                          'case': 'upper' if slot['text'].upper() == slot['text'] else 'mixed',
                          'right': round(right, 2)})
            if 'after' in slot:
                # The official gap between this legend and the one it follows.
                prior = next(s_ for s_ in slots if s_['id'] == slot['after'])
                slots[-1]['after'] = slot['after']
                slots[-1]['gap'] = round(left - prior['right'], 2)
        # The tightest legend clearance on the official face bounds every line.
        for i, r in enumerate(rows):
            box = r['box']
            if i in used or i in (0, 1) or not inside(box, inner) or box[3] - box[1] > (inner[3] - inner[1]) * .6:
                continue
            clearance.append(min(box[0] - inner[0], inner[2] - box[2]))
        margin = max(0, min(clearance))
        for slot in slots:
            slot['limits'] = slot['limits'] or [round(inner[0] + margin, 2), round(inner[2] - margin, 2)]
        for arrow in spec.get('arrows', []):
            members = [i for i, r in enumerate(rows) if i not in used and inside(r['box'], arrow['band'])]
            if not members:
                raise SystemExit(spec['code'] + ': arrow not found')
            used.update(members)
            box = [min(rows[i]['box'][0] for i in members), max(rows[i]['box'][2] for i in members)]
            own = {'span': box, 'svg': ''.join(markup(rows[i]) for i in members),
                   'loops': [l for i in members for l in loops(rows[i]['shape'])]}
            entry = {'id': arrow['id'], 'label': arrow.get('label', 'Arrow'), 'axis': arrow['axis'],
                     'official': arrow['official'], 'carries': arrow.get('carries', []), **own}
            donor = arrow.get('both') or arrow.get('single')
            if donor:
                # The other official arrow of the same sign family: same band,
                # same color and same height on its own official face.
                other, _ = shapes(donor)
                picks = [r for i, r in enumerate(other) if i > 3 and inside(r['box'], arrow['band'])]
                mine = [rows[i] for i in members]
                if (not picks or {r['fill'] for r in picks} != {r['fill'] for r in mine}
                        or abs(min(r['box'][1] for r in picks) - min(r['box'][1] for r in mine)) > .5
                        or abs(max(r['box'][3] for r in picks) - max(r['box'][3] for r in mine)) > .5):
                    raise SystemExit(spec['code'] + ': ' + donor + ' arrow does not match')
                alt = {'span': [min(r['box'][0] for r in picks), max(r['box'][2] for r in picks)],
                       'svg': ''.join(markup(r) for r in picks),
                       'loops': [l for r in picks for l in loops(r['shape'])]}
                if arrow.get('both'):
                    entry['both'] = alt
                else:  # this face shows the two-way arrow; the one-way arrow comes from the donor
                    entry.update(alt)
                    entry['both'] = own
                    entry['official'] = 'left'
                    entry['default'] = 'both'
            arrows.append(entry)
        # A legend can precede fixed art that is not an editable arrow. Derive
        # its available width and clearance from the official face rather than
        # allowing text to run under it. Because both the official legend end
        # and the fixed art sit right of the stretch cut, a longer legend grows
        # the panel and moves that art by the same delta, preserving the gap.
        # Running after arrow extraction proves this band belongs to fixed art.
        for source_slot, slot in zip(spec['slots'], slots):
            band = source_slot.get('fixedAfter')
            if not band:
                continue
            members = [r for i, r in enumerate(rows) if i not in used and inside(r['box'], band)]
            if not members:
                raise SystemExit(spec['code'] + ' ' + slot['id'] + ': fixed following art not found')
            span = [min(r['box'][0] for r in members), max(r['box'][2] for r in members)]
            gap = span[0] - slot['right']
            cut = view[2] / 2
            if gap <= 0 or slot['right'] <= cut or span[0] <= cut:
                raise SystemExit(spec['code'] + ' ' + slot['id'] + ': fixed following art cannot preserve its gap')
            slot['limits'][1] = round(span[0] - gap, 2)
            slot['fixedAfter'] = {'span': [round(v, 2) for v in span], 'gap': round(gap, 2)}
        # Guide signs: when an arrow moves to the other side its legend starts
        # where the arrow started, as the official D1-2 second line shows. A
        # left arrow keeps the gap measured on the official left-arrow line.
        gaps = [s_['anchor'] - a['span'][1] for a in arrows if a['official'] == 'left'
                for s_ in slots if s_['id'] in a['carries']]
        for a in arrows:
            for slot in slots:
                if slot['id'] not in a['carries']:
                    continue
                left_span = a['span'] if a['official'] == 'left' else [2 * a['axis'] - a['span'][1], 2 * a['axis'] - a['span'][0]]
                right_span = [2 * a['axis'] - left_span[1], 2 * a['axis'] - left_span[0]]
                gap = gaps[0] if gaps else None
                if gap is None:
                    raise SystemExit(spec['code'] + ': no official left-arrow gap')
                slot['layouts'] = {
                    'left': {'start': round(left_span[1] + gap, 2), 'limits': [round(left_span[1] + gap, 2), slot['limits'][1]]},
                    'right': {'start': round(left_span[0], 2), 'limits': [round(left_span[0], 2), round(right_span[0] - gap, 2)]}}
                # On its own official side a line keeps its own measured clearance.
                side = slot['layouts'][a['official']]['limits']
                side[1] = max(side[1], slot['right'])
        if spec['group'] in ('Guide', 'Street name'):
            # The editor lengthens these faces at the center line. Only elements
            # spanning the whole band (panel, border, divider) may cross it.
            cut = view[2] / 2
            for i, r in enumerate(rows):
                box = r['box']
                if i not in used and box[0] < cut + 26 and box[2] > cut - 26 and not (box[0] < cut - 26 and box[2] > cut + 26):
                    raise SystemExit(spec['code'] + ': fixed art near the stretch line')
        fixed = ''.join(markup(r) for i, r in enumerate(rows) if i not in used)
        art = [{'fill': r['fill'], 'loops': loops(r['shape'])} for i, r in enumerate(rows) if i not in used]
        stretch = spec['group'] in ('Guide', 'Street name')
        shapes_ = [{'fill': r['fill'], 'd': absolute(r['shape'])} for i, r in enumerate(rows) if i not in used] if stretch else None
        ca = spec.get('sourceMeta')
        layout = ('Caltrans sign specification' if ca else 'FHWA 2024 SHS layout')
        templates.append({'code': spec['code'], 'title': spec['title'], 'group': spec['group'],
                          'w': round(w, 3), 'h': round(h, 3), 'viewBox': view, 'units': UNITS,
                          'fixed': fixed, 'shapes': shapes_, 'art': art, 'slots': slots, 'arrows': arrows,
                          'stretch': spec['group'] in ('Guide', 'Street name'),
                          'authority': 'Caltrans' if ca else 'FHWA',
                          'jurisdiction': 'California' if ca else 'United States',
                          'kindLabel': ('CA MUTCD ' if ca else 'MUTCD ') + spec['code'],
                          'layoutLabel': layout,
                          'faceLabel': 'Caltrans face' if ca else 'SHS face',
                          'letteringLabel': 'Caltrans fixed legend' if ca else 'SHS legend',
                          'drawingPrefix': 'CA' if ca else 'SHS',
                          'source': ('Caltrans sign specification, %s, %s' % (spec['code'], ca['date'])
                                     if ca else 'FHWA 2024 Standard Highway Signs, ' + spec['code']),
                          'sourceUrl': ca['url'] if ca else None,
                          'sourceSha256': ca['sha256'] if ca else None,
                          'page': ca['url'] if ca else '/signs/' + spec['code'].lower() + '/',
                          'sourceLinkLabel': 'Caltrans PDF' if ca else 'Catalog page'})
    templates.append(ladot_type_b_template())
    data = {'source': 'Pinned FHWA 2024 SHS, Caltrans vectors, and LADOT S-438.0 dimensions',
            'sources': [{'authority': 'FHWA', 'detail': '2024 Standard Highway Signs vector faces via ' + MIRROR},
                        {'authority': 'Caltrans', 'detail': 'Pinned PDFs and hashes in data/reference/caltrans-sign-faces/sources.json'},
                        {'authority': 'LADOT', 'detail': 'MPP 531 (02/2023) S-438.0 sheets 3–5; dimensioned reproduction with pinned PDF and page-image hashes'}],
            'method': 'Publisher vectors remain unchanged. LADOT Type B is separately labeled as a dimensioned reproduction.',
            'templates': templates}
    OUT.write_text(json.dumps(data, separators=(',', ':'), ensure_ascii=False) + '\n')
    # Keep the editor's cache token on this exact file.
    import hashlib
    editor = ROOT / 'public/js/sign-editor.js'
    token = hashlib.sha256(OUT.read_bytes()).hexdigest()[:12]
    source = editor.read_text()
    updated = re.sub(r'sign-official\.json\?v=[0-9a-f]{12}', 'sign-official.json?v=' + token, source)
    if updated.count('sign-official.json?v=' + token) != 1:
        raise SystemExit('Editor token not found')
    editor.write_text(updated)
    for t in templates:
        print(t['code'], t['w'], 'x', t['h'], ' '.join('%s:%s %.3fin t%.3f sp%s e%.3f' % (s['id'], s['series'], s['cap'], s['track'], s['space'], s['fitError']) for s in t['slots']))


if __name__ == '__main__':
    build()
