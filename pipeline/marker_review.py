"""SDS object marker geometry. TxDOT SHSD September 2026 and FHWA Release 3.

Source https://www.txdot.gov/content/dam/docs/division/trf/shsd/section10.pdf
Solid panels and FHWA Type 1, 2 and 4 reflector markers. No lettering.
Color numbers represent color categories, not material specifications.
A codec round trip cannot establish native acceptance.
"""
import base64
import hashlib
import io
import json
import math


# Sheet, PDF page, code, side lengths in inches, corner radius, rotation, panel ACI, optional reflector ACI.
# 7 is paired with explicit true black, never automatic foreground alone.
PANELS = (
    ('10-1', 4, 'OM1-3', 18, 18, 1.5, 45, 2),
    ('10-5', 8, 'OM4-3', 18, 18, 1.5, 45, 1),
    # FHWA Release 3 pp. 397–398 and 407–408. Appendix B3 pp. 166–167 and 176–177.
    ('3-234', 397, 'OM1-1', 18, 18, 1.5, 45, 2, 2),
    ('3-235', 398, 'OM1-2', 18, 18, 1.5, 45, 7, 2),
    ('3-244', 407, 'OM4-1', 18, 18, 1.5, 45, 1, 1),
    ('3-245', 408, 'OM4-2', 18, 18, 1.5, 45, 7, 1),
    ('3-237', 400, 'OM2-1V', 6, 12, 1, 0, 255, 2),
    # FHWA only. Release 3 pp. 402-403, Appendix B3 pp. 171-172.
    ('3-239', 402, 'OM2-2V', 6, 12, 1, 0, 2),
)


def centers(width):
    if width == 6:
        return [(0, y) for y in (-3.75, 0., 3.75)]
    # Face axes, inches. B + C = 3.8. Rows of 1, 2, 3, 2, 1.
    assert width == 18
    return [(3.8*x, 3.8*y) for y in range(-2, 3) for x in range(-2, 3)
            if abs(x)+abs(y) in (0, 2)]


def add_reflectors(space, width, color):
    # FHWA Release 3 pp. 400–401 and Appendix B3 pp. 169–170.
    # A/B 6 by 12, C .75, D 3, E 1.5, F 1. All values in inches.
    for cx, cy in centers(width):
        points = [(x+cx, y+cy, math.tan(math.pi/8)) for x, y in (
            (1.5, 0.), (0., 1.5), (-1.5, 0.), (0., -1.5))]
        style = {'layer': '0', 'lineweight': 0, 'color': color}
        fill = space.add_hatch(color=color, dxfattribs=style.copy())
        fill.set_solid_fill(color=color)
        fill.paths.add_polyline_path(points, is_closed=True)
        space.add_lwpolyline(points, format='xyb', close=True, dxfattribs=style.copy())


def check_reflectors(doc, width, color):
    from ezdxf import bbox
    entities = list(doc.modelspace())
    assert len(entities) == (8 if width == 6 else 20)
    for index, (cx, cy) in enumerate(centers(width), 1):
        fill, edge = entities[2*index:2*index+2]
        assert fill.dxftype() == 'HATCH' and edge.dxftype() == 'LWPOLYLINE'
        assert fill.dxf.solid_fill and len(fill.paths) == 1
        assert not edge.dxf.get('const_width', 0)
        for item in (edge, fill):
            assert item.dxf.color == color and not item.dxf.hasattr('true_color')
            assert item.dxf.lineweight == 0 and not item.dxf.get('invisible', 0)
            box = bbox.extents([item])
            assert math.dist(box.size, (3, 3, 0)) < 1e-5
            assert math.dist(box.center, (cx, cy, 0)) < 1e-5
        assert len(edge) == 4
        for i, (point, vertex) in enumerate(zip(edge.get_points('xyseb'), fill.paths[0].vertices, strict=True)):
            x, y, start, end, bulge = point
            expected = 1.5 * 1j**i + complex(cx, cy)
            assert abs(complex(x, y)-expected) < 1e-6
            assert math.dist((x, y, bulge), vertex) < 1e-6
            assert start == end == 0 and abs(4*math.atan(bulge)-math.pi/2) < 1e-6


def drawing(width, height, radius, angle, color, reflector=None):
    import ezdxf
    doc = ezdxf.new('R2004' if color == 7 else 'R2000')
    doc.units = 1
    doc.header['$INSBASE'] = (0., 0., 0.)
    space = doc.modelspace()
    x, y = width / 2, height / 2
    assert 0 < radius < min(x, y)
    b = math.tan(math.pi / 8)
    c, s = math.cos(math.radians(angle)), math.sin(math.radians(angle))
    points = [(u*c-v*s, u*s+v*c, bulge) for u, v, bulge in (
        (-x+radius, -y, 0), (x-radius, -y, b), (x, -y+radius, 0), (x, y-radius, b),
        (x-radius, y, 0), (-x+radius, y, b), (-x, y-radius, 0), (-x, -y+radius, b))]
    style = {'layer': '0', 'lineweight': 0, 'color': color}
    fill = space.add_hatch(color=color, dxfattribs=style.copy())
    fill.set_solid_fill(color=color)
    fill.paths.add_polyline_path(points, is_closed=True)
    edge = space.add_lwpolyline(points, format='xyb', close=True, dxfattribs=style.copy())
    if color == 7:
        fill.rgb = edge.rgb = (0, 0, 0)
    if color == 7:
        assert fill.dxf.true_color == edge.dxf.true_color == 0
    if reflector:
        add_reflectors(space, width, reflector)
    output = io.StringIO()
    doc.write(output)
    return output.getvalue().encode('ascii')


def inspect(doc, report, width, height, radius, angle, color, reflector=None):
    from ezdxf import bbox
    _, _, count, units, origin, types, flags, styles = report
    assert count >= 2 and units == 1 and origin == [0, 0, 0]
    pairs = (4 if width == 6 else 10) if reflector else 1
    assert types == {'LWPOLYLINE': pairs, 'HATCH': pairs} and not flags and not styles
    if reflector:
        check_reflectors(doc, width, reflector)
    fill, edge = list(doc.modelspace())[:2]
    assert fill.dxftype() == 'HATCH' and fill.dxf.solid_fill and len(fill.paths) == 1
    assert edge.dxftype() == 'LWPOLYLINE' and not edge.dxf.get('const_width', 0)
    for entity in (edge, fill):
        if color != 7:
            assert entity.dxf.color == color and not entity.dxf.hasattr('true_color')
        assert entity.dxf.lineweight == 0 and not entity.dxf.get('invisible', 0)
    layer = doc.layers.get('0')
    assert not layer.is_off() and not layer.is_frozen()
    pts = list(edge.get_points('xyseb'))
    assert len(pts) == len(fill.paths[0].vertices) == 8
    for (x, y, start, end, b), other in zip(pts, fill.paths[0].vertices):
        assert start == end == 0 and math.dist((x, y, b), other) < 1e-6
    # Measure straight lengths, arc radii, turn and tangency in panel coordinates.
    rot = complex(math.cos(math.radians(angle)), -math.sin(math.radians(angle)))
    local = [complex(x, y)*rot for x, y, *_ in pts]
    for i, point in enumerate(local):
        delta = local[(i+1) % 8] - point
        direction = 1j ** (i//2)
        normal = height if i//2 % 2 == 0 else width
        length = width if i//2 % 2 == 0 else height
        assert abs((point / direction).imag + normal/2) < 1e-6
        if i % 2:
            assert abs(4*math.atan(pts[i][-1]) - math.pi/2) < 1e-6
            assert abs(delta / direction - radius*(1+1j)) < 1e-6
        else:
            assert pts[i][-1] == 0 and abs(delta / direction - (length-2*radius)) < 1e-6
    bounds = bbox.extents([edge])
    expected = (width+height-4*radius)/math.sqrt(2)+2*radius if angle == 45 else width
    assert abs(bounds.size.x-expected) < 0.001
    assert abs(bounds.size.y-(expected if angle == 45 else height)) < 0.001
    return list(bounds.size)


def check_turned(doc):
    # H is the same blank rotated around the same origin, with explicit
    # oriented dimensions. Do not add an INSERT or encode a second DWG.
    from ezdxf import bbox
    from ezdxf.math import Matrix44
    placement = Matrix44.z_rotate(math.pi / 2)
    turned = [item.copy().transform(placement) for item in doc.modelspace()]
    fill, edge = turned[:2]
    for index, item in enumerate(turned[2:]):
        box = bbox.extents([item])
        assert math.dist(box.center, (3.75*(1-index//2), 0, 0)) < 0.001
        assert math.dist(box.size, (3, 3, 0)) < 0.001
    for entity in (fill, edge):
        box = bbox.extents([entity])
        assert math.dist(tuple(box.size), (12, 6, 0)) < 0.001
        assert math.dist(tuple(box.center), (0, 0, 0)) < 0.001
    assert edge.closed and fill.paths[0].is_closed
    for point, boundary in zip(edge.get_points('xyb'), fill.paths[0].vertices, strict=True):
        assert math.dist(point, boundary) < 0.000001


def review(page, decode, screen):
    # AC1015 cannot store group 420 true color. Keep a negative test on
    # BOTH affected drawings. Never treat ACI 7 as proof of a black fill.
    color_differences = set()
    seen = set()
    for sheet, pdf_page, code, *design in PANELS:
        assert tuple(design) not in seen
        seen.add(tuple(design))
        dxf = drawing(*design)
        raw = page.evaluate("""async b64 => {
            const codec = await import('/cad-codec/engine.js');
            const bytes = await codec.convertDrawing(Uint8Array.from(atob(b64), c => c.charCodeAt(0)), true);
            let out = '';
            for (const byte of bytes) out += String.fromCharCode(byte);
            return btoa(out);
        }""", base64.b64encode(dxf).decode())
        payload = base64.b64decode(raw)
        assert payload.startswith(b'AC10')
        doc, _ = decode(page, payload)
        row = dict(id=code, sha256=hashlib.sha256(payload).hexdigest())
        report = screen(doc, row, compact=True)
        federal = sheet.startswith('3-')
        print('FHWA_DRAFT_CHECK' if federal else 'TX_DRAFT_CHECK', sheet, pdf_page, json.dumps(report))
        size = inspect(doc, report, *design)
        if design[4] == 7:
            assert payload[:6] == b'AC1015'
            defects = [dict(handle=e.dxf.handle, kind=e.dxftype(), aci=e.dxf.color,
                            required='RGB 0,0,0', actual=e.dxf.get('true_color', None))
                       for e in list(doc.modelspace())[:2] if e.dxf.get('true_color', None) != 0]
            print('COLOR_DIFFERENCE', code, row['sha256'], json.dumps(defects))
            assert {d['kind'] for d in defects} == {'LWPOLYLINE', 'HATCH'}, 'Recheck target version and colors'
            color_differences.add(code)
            continue
        print('FHWA_GEOMETRY' if federal else 'TX_GEOMETRY', code, design, size, 'nativeVerified=false rightsVerified=false')
        if federal and design[0] == 18:
            continue
        if federal:
            check_turned(doc)
            print('FHWA_ROTATED_CHECK', code[:-1]+'H', pdf_page+1, 'rotation=90', '12x6', row['sha256'])
        else:
            print('SHARED_DESIGN_CANDIDATE', code, 'FHWA', 399 if code == 'OM1-3' else 409,
                  'TX', pdf_page, row['sha256'], 'nativeVerified=false')

    assert color_differences == {'OM1-2', 'OM4-2'}


def compare_stripes():
    """Read FHWA dimensions in memory. No artwork flows to an export."""
    import urllib.request
    import pymupdf
    from pathlib import Path
    index = json.loads((Path(__file__).resolve().parents[1] / 'public/js/fhwa-sign-releases.json').read_text())
    guide = index['markerNotes']
    assert len(guide['stripes']) == 3
    for book, url in enumerate(["https://mutcd.fhwa.dot.gov/kno-shs_2024-release-status/pdf/2024_SHS_Release_3-Regulatory_Warning_TTC_School_Signs.pdf","https://mutcd.fhwa.dot.gov/kno-shs_2024-release-status/pdf/2024_SHS_Release_3-Appendix_B3-Warning_Signs_and_Object_Marker_Dimension_Descriptions.pdf"]):
        with urllib.request.urlopen(url, timeout=45) as response:
            data = response.read(100_000_001)
        assert data.startswith(b'%PDF') and len(data) <= 100_000_000
        assert hashlib.sha256(data).hexdigest() == (guide['sha'] if book else index['books']['3']['sha'])
        print('OM3_SOURCE', book, len(data), hashlib.sha256(data).hexdigest())
        with pymupdf.open(stream=data, filetype='pdf') as pdf:
            from marker_crosswalk import federal_source
            federal_source(pdf, book)
            for delta, hand in enumerate('RCL'):
                number = (173 if book else 404) + delta
                page = pdf[number-1]
                code = 'OM3-'+hand
                terms = ' '.join(page.get_text().split())
                print('OM3_LABELS', number, terms[:960])
                assert code in terms
                if book:
                    assert guide['pages'][code] == number
                    assert 'K is the corner radius' in terms
                    assert ('chevron' if hand == 'C' else 'black stripe') in terms
                else:
                    digits = [(w[4], round(w[0], 1), round(w[1], 1)) for w in page.get_text('words')
                              if w[4].replace('.', '').isdigit()]
                    print('OM3_TABLE', number, json.dumps(digits))
                    rows = guide['stripes'][code]
                    assert index['destinations']['3'][code] == [number]
                    assert len(rows) == 2
                    assert [w[0] for w in digits if w[2] > 650] == rows[0] + rows[1]
                    for i, values in enumerate(rows):
                        assert len(values) == 10
                        width, height, c, d, e, f, g, h, gap, radius = map(float, values)
                        assert width == (6, 12)[i] and height == 3*width
                        assert radius == (1, 1.5)[i] and h == (1.601, 3.202)[i]
                        assert gap == (1.5, 3)[i] and h != (2, 4)[i]
                        # Projected pitch at 45 degrees. Keep listed rounding.
                        pitch = (h+gap)*math.sqrt(2)
                        assert max(abs(pitch-d), abs(pitch-e)) < .002
                        if hand == 'C':
                            assert abs(c+d+2*e+f+g-height) < .003
                        else:
                            assert abs(c+d+2*e+f-height) < .003
                        print('OM3_PITCH', code, width, height, round(pitch, 6), 'CAD held')
                    from stripe_review import source_screen
                    for row in rows:
                        source_screen(page, code, tuple(map(float, row)))
                    for path in page.get_drawings():
                        rect, fill = path['rect'], path.get('fill')
                        if not fill or min(rect.width, rect.height) < 10 or rect.y1 > 650:
                            continue
                        coords = [[entry[0], *[round(float(v), 3) for point in entry[1:] if hasattr(point, 'x')
                                               for v in (point.x, point.y)]] for entry in path['items']]
                        print('OM3_PATH', number, json.dumps([list(rect), list(fill), coords[:90]]))



def stripe_corners(sheet, number):
    # Quantify the discrepancy. The printed dimension governs, never trace the illustration.
    terms = ' '.join(sheet.get_text().split())
    small = number == 7
    width, height, stripe = (6, 18, 2) if small else (12, 36, 4)
    assert terms.count('1.5') == 2 and f'Stripe width - {stripe} inch' in terms
    assert 'corners yellow' in terms and '45°' in terms
    assert ('Not intended to be seen by motorists' in terms) == small
    dims = [(w[4], round(w[0], 1), round(w[1], 1)) for w in sheet.get_text('words')
            if w[4] in (str(width), str(height), '1.5')]
    print('OM3_DIMENSIONS', number, dims)
    for side in (False, True):
        pieces = [d for d in sheet.get_drawings() if d['fill'] and d['fill'][0] > .95
                  and d['fill'][2] < .35 and d['rect'].width > 20
                  and (d['rect'].x0 > 300) == side]
        left = min(d['rect'].x0 for d in pieces)
        span = max(d['rect'].x1 for d in pieces) - left
        chords = [abs(a[-1]-a[1]) for d in pieces for a in d['items'] if a[0] == 'c']
        assert len(chords) == 4
        radii = [round(width*c/math.sqrt(2)/span, 3) for c in chords]
        print('OM3_CORNER_HOLD', number, 'center' if side else 'side', width, height,
              'illustrated', radii, 'label', 1.5, 'federal', 1 if small else 1.5)
        assert all(abs(r-(.75 if small else 1.5)) < .01 for r in radii)


def measure_source():
    """Report only issuer page geometry. Never copy the source into the site."""
    import urllib.request
    import pymupdf
    url = 'https://www.txdot.gov/content/dam/docs/division/trf/shsd/section10.pdf'
    try:
        with urllib.request.urlopen(url, timeout=15) as response:
            data = response.read(8000001)
        if len(data) > 8000000 or not data.startswith(b'%PDF'):
            print('TX_SOURCE_HELD response not a supported PDF')
            return
        with pymupdf.open(stream=data, filetype='pdf') as pdf:
            source_hash = hashlib.sha256(data).hexdigest()
            print('TX_SOURCE', source_hash, len(pdf))
            assert source_hash == '5b97a3c1f6ec56a8661955422c9fa9d35376bc7b17f3208961b8180621e200bb', 'recheck TxDOT dimensions'
            for i in range(3, min(len(pdf), 11)):
                sheet = pdf[i]
                labels = [w[4] for w in sheet.get_text('words') if w[4].startswith(('OM', '10-'))]
                assert '10-'+str(i-2) in labels, 'review TxDOT page map'
                if i in [3, 4, 7, 9]:
                    print('TX_LABELS', i+1, [(word[4], round(word[0]), round(word[1]))
                          for word in sheet.get_text('words') if word[4].replace('.', '').isdigit()][:30])
                if i in (3, 4, 7):
                    words = sheet.get_text('words')
                    values = [w[4] for w in words]
                    legend = ' '.join(sheet.get_text().split())
                    if i == 4:
                        assert values.count('.75') == 4 and '6' in values and '12' in values
                        assert 'REFLECTORS - YELLOW BACKGROUND - WHITE' in legend
                        assert 'SIGN PANEL - YELLOW' in legend
                    else:
                        assert values.count('.800') == 8 and values.count('3') >= 7
                        hue = 'YELLOW' if i == 3 else 'RED'
                        assert 'REFLECTORS - '+hue+' BACKGROUND - '+hue in legend
                        assert 'REFLECTORS - '+hue+' BACKGROUND - BLACK' in legend
                        assert 'SIGN PANEL - '+hue in legend
                    from marker_crosswalk import texas_source
                    texas_source(sheet, i+1)
                    print('TX_MARKER_LABELS', i+1, legend[:510])
                if i in (5, 6):
                    stripe_corners(sheet, i+1)
                panels = []
                for path in sheet.get_drawings():
                    rect, fill = path['rect'], path.get('fill')
                    if not fill or max(fill)-min(fill) < .3 or min(rect.width, rect.height) < 24:
                        continue
                    items = path['items']
                    lengths = [round(abs(a[2]-a[1]), 3) for a in items if a[0] == 'l']
                    curves = [round(abs(a[-1]-a[1]), 3) for a in items if a[0] == 'c']
                    panels.append([list(map(round, rect)), [round(x, 3) for x in fill],
                                   lengths[:8], curves[:8]])
                if i == 4:
                    print('TX_MARKER_DIMENSIONS', [(round(x), round(y), word) for x, y, _, _, word, *_ in sheet.get_text('words')
                                                   if word.replace('.', '').isdigit() or word.startswith('OM2-')])
                    for shape in sheet.get_drawings():
                        rect = shape['rect']
                        if rect.y0 > 510 and rect.y1 < 680 and len(shape['items']) <= 3:
                            print('TX_MARKER_LEADER', list(map(round, rect)))
                if i in [3, 7]:
                    # Dimensions control. Compare printed proportions only as diagnostics.
                    assert '18' in sheet.get_text().split() and '1.5' in sheet.get_text().split()
                    assert ('OM1-3' if i == 3 else 'OM4-3') in labels
                    _, color, segments, corners = next(p for p in panels if p[0][0] > 380 and len(p[3]) == 4)
                    assert color[0] > color[1] > color[2] and (color[1] > .6) == (i == 3)
                    chord = sum(corners)/4
                    r = chord/math.sqrt(2)
                    print('TX_NON_SCALE', i+1, 'illustrated radius/side', r/(sum(segments)/4+2*r),
                          'dimensioned radius/side', 1.5/18, 'hold for native overlay')
                print('TX_SOURCE_PAGE', i+1, labels[:12], panels[:12])
        return source_hash
    except (OSError, RuntimeError, ValueError) as exc:
        print('TX_SOURCE_HELD', type(exc).__name__)
