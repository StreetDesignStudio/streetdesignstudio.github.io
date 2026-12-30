"""Private checks for the federal Type 3 schedules. No Texas artwork or export."""
import cmath
import hashlib
import io
import json
import math
from pathlib import Path

EPS = 1e-8


def clip(loop, normal, limit):
    """Keep n dot p <= limit. Edges are portions of the convex blank or straight cuts."""
    def distance(point):
        return (point * normal.conjugate()).real - limit

    kept = []
    for start, end, angle in loop:
        cuts = [0., 1.]
        if angle:
            center = (start+end)/2 + 0.5j*(end-start)/math.tan(angle/2)
            radius = abs(start-center)
            ratio = -distance(center)/(radius*abs(normal))
            if abs(ratio) < 1:
                axis = cmath.phase(normal/(start-center))
                for sign in (-1, 1):
                    t = ((axis+sign*math.acos(ratio)) % math.tau)/angle
                    if EPS < t < 1-EPS:
                        cuts.append(t)

            def at(t):
                return center+(start-center)*cmath.exp(1j*angle*t)
        else:
            if distance(start)*distance(end) < 0:
                cuts.append(distance(start)/(distance(start)-distance(end)))

            def at(t):
                return start+(end-start)*t

        cuts.sort()
        for a, b in zip(cuts, cuts[1:]):
            if b-a > EPS and distance(at((a+b)/2)) < EPS:
                kept.append((at(a), at(b), angle*(b-a)))
    result = []
    for i, edge in enumerate(kept):
        result.append(edge)
        link = kept[(i+1) % len(kept)][0]
        if abs(link-edge[1]) > EPS:
            result.append((edge[1], link, 0.))
    return result


def mirror(loop):
    return [(-end.conjugate(), -start.conjugate(), angle) for start, end, angle in reversed(loop)]


def join_chevron(loop):
    # Omit the artificial cut along the symmetry axis.
    for i, (a, b, _) in enumerate(loop):
        if abs(a.real) < EPS and abs(b.real) < EPS:
            half = loop[i+1:]+loop[:i]
            return [half+mirror(half)]
    return [loop, mirror(loop)]


def contours(hand, values, panel):
    w, h, c, d, e, f, g, stroke, gap, radius = values
    face = [(complex(x, y), complex(u, v), 4*math.atan(b))
            for (x, y, b), (u, v, _) in zip(panel, panel[1:]+panel[:1])]
    if hand == 'C':
        face = clip(face, -1, 0)
        offsets = [c, c+d, c+d+e, c+d+2*e, h-g+w/2]
        intercepts = [h/2-y+w/2 for y in offsets]
        normal = 1+1j
    else:
        offsets = [g-w, c-e, c, c+d, c+d+e, h-f]
        intercepts = [h/2-y-w/2 for y in offsets]
        normal = -1+1j
    for high, low in zip(intercepts, intercepts[1:]):
        assert abs((high-low)/math.sqrt(2)-stroke-gap) < .003
    delta = stroke/math.sqrt(2)
    for level in intercepts:
        section = clip(clip(face, normal, level+delta), -normal, delta-level)
        assert section
        if hand == 'L':
            section = mirror(section)
        for loop in join_chevron(section) if hand == 'C' else [section]:
            points = []
            for i, (start, end, angle) in enumerate(loop):
                assert abs(end-loop[(i+1) % len(loop)][0]) < EPS
                assert abs(start-end) > EPS
                if angle:
                    assert abs(abs(end-start)/(2*math.sin(angle/2))-radius) < EPS
                points.append((start.real, start.imag, math.tan(angle/4)))
            assert len(points) >= 3
            yield points



def cases():
    source = Path(__file__).resolve().parents[1] / 'public/js/fhwa-sign-releases.json'
    data = json.loads(source.read_text())['markerNotes']['stripes']
    for code, rows in data.items():
        for row in rows:
            yield code+'-'+row[0], (code[-1], tuple(map(float, row)))


def draft(hand, values):
    import ezdxf
    from marker_review import drawing
    w, h, *_, radius = values
    doc = ezdxf.read(io.StringIO(drawing(w, h, radius, 0, 2).decode('ascii')))
    doc.dxfversion = 'AC1018'
    space = doc.modelspace()
    panel = list(space)[1].get_points('xyb')
    loops = list(contours(hand, values, panel))
    assert len(loops) == 6
    for points in loops:
        style = {'layer': '0', 'lineweight': 0, 'color': 7}
        fill = space.add_hatch(color=7, dxfattribs=style.copy())
        fill.set_solid_fill(color=7)
        fill.paths.add_polyline_path(points, is_closed=True)
        edge = space.add_lwpolyline(points, format='xyb', close=True, dxfattribs=style.copy())
        fill.rgb = edge.rgb = (0, 0, 0)
    result = io.StringIO()
    doc.write(result)
    return result.getvalue().encode('ascii')


def check_stripes(doc, report, hand, values):
    from ezdxf import bbox
    _, _, count, units, origin, types, flags, styles = report
    assert count == 2 and units == 1 and origin == [0, 0, 0]
    assert types == {'LWPOLYLINE': 7, 'HATCH': 7} and not flags and not styles
    assert not list(doc.paperspace())
    layer = doc.layers.get('0')
    assert not layer.is_off() and not layer.is_frozen()
    items = list(doc.modelspace())
    assert len(items) == 14
    w, h, *_, radius = values
    bounds = bbox.extents(items)
    assert math.dist(bounds.size, (w, h, 0)) < .001 and abs(bounds.center) < .001
    # Independent panel check using the nominal tangent coordinates, inches.
    x, y = w/2, h/2
    u, v, b = x-radius, y-radius, math.sqrt(2)-1
    panel = [(-u, -y, 0), (u, -y, b), (x, -v, 0), (x, v, b),
             (u, y, 0), (-u, y, b), (-x, v, 0), (-x, -v, b)]
    shapes = [panel, *contours(hand, values, panel)]
    assert len(shapes) == 7
    for i, points in enumerate(shapes):
        fill, edge = items[2*i:2*i+2]
        assert fill.dxftype() == 'HATCH' and fill.dxf.solid_fill and len(fill.paths) == 1
        assert edge.dxftype() == 'LWPOLYLINE' and edge.closed and fill.paths[0].is_closed
        for entity in (fill, edge):
            assert entity.dxf.layer == '0' and not entity.dxf.get('invisible', 0)
            assert entity.dxf.lineweight == 0
            if i:
                assert entity.dxf.get('true_color', None) == 0
            else:
                assert entity.dxf.color == 2 and not entity.dxf.hasattr('true_color')
        assert not edge.dxf.get('const_width', 0)
        for point, vertex, expected in zip(edge.get_points('xyseb'), fill.paths[0].vertices, points, strict=True):
            a, b, start, end, bulge = point
            assert start == end == 0 and math.dist((a, b, bulge), expected) < 1e-6
            assert math.dist(vertex, expected) < 1e-6
    return list(bounds.size)


def source_screen(page, code, values):
    """Compare issuer PDF stripe endpoints against dimensional paths. No PDF scaling for CAD."""
    w, h, *_, radius = values
    hand = code[-1]
    shapes = [path for path in page.get_drawings() if path.get('fill')
              and min(path['rect'].width, path['rect'].height) >= 10 and path['rect'].y1 <= 650]
    assert len(shapes) == 8
    # Extents of the six black areas avoid the separate illustration outline.
    stripes = shapes[2:]
    assert all(max(shape['fill']) < .2 for shape in stripes)
    x0, y0 = (min(d['rect'][i] for d in stripes) for i in (0, 1))
    x1, y1 = (max(d['rect'][i] for d in stripes) for i in (2, 3))
    assert abs((y1-y0)/(x1-x0)-3) < .01
    original = [((item[1].x-x0)*w/(x1-x0)-w/2, h/2-(item[1].y-y0)*h/(y1-y0))
                for path in stripes for item in path['items']]
    import ezdxf
    doc = ezdxf.read(io.StringIO(draft(hand, values).decode('ascii')))
    decoded = [(x, y) for edge in list(doc.modelspace())[3::2] for x, y in edge.get_points('xy')]
    def directed(a, b):
        return max(min(math.dist(p, q) for q in b) for p in a)
    maximum = max(directed(original, decoded), directed(decoded, original))
    print('STRIPE_ENDPOINT_SCREEN', code, w, h, len(original), len(decoded), round(maximum, 6),
          'inches', 'nominal radius', radius, 'HOLD native overlay required')
    # The single illustration depicts the larger panel. Do not force a reduced corner radius.
    if w == 12:
        assert len(original) == len(decoded) and maximum < .03
