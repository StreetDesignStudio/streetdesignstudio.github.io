"""Group candidate legacy faces for review. No geometry, license or release approval."""
from collections import defaultdict
import hashlib
import json
import math


def digest(value):
    return hashlib.sha256(json.dumps(value, separators=(',', ':'), allow_nan=False).encode()).hexdigest()


def contour(vertices):
    """Rotate a closed path to its first ordered edge. Preserve winding and open ends."""
    if len(vertices) < 2 or vertices[0][0] != vertices[-1][-1]:
        return tuple(vertices)
    low = min(vertices)
    return min(tuple(vertices[i:] + vertices[:i]) for i, v in enumerate(vertices) if v == low)


def candidate(doc, record):
    from ezdxf import path
    # The original legend places one sign definition and external caption.
    # Do not discard any text in the definition, hidden entities or stray content.
    model = list(doc.modelspace())
    inserts = [e for e in model if e.dxftype() == 'INSERT']
    if len(inserts) != 1 or any(e.dxftype() not in ('INSERT', 'MTEXT') for e in model):
        return 'model layout'
    insert = inserts[0]
    if insert.attribs or len(doc.blocks) != 3 or any(doc.paperspace()):
        return 'additional definitions or layout content'
    if any(e.dxftype() not in ('LINE', 'HATCH', 'SPLINE', 'LWPOLYLINE') for e in insert.block()):
        return 'additional face content'
    skipped = []
    graphics = list(insert.virtual_entities(skipped_entity_callback=lambda e, why: skipped.append(why)))
    if skipped or not graphics or len(graphics) != len(list(insert.block())):
        return 'unresolved transform'
    points, items = [], []
    def appearance(e):
        layer = doc.layers.get(e.dxf.layer)
        return (e.dxf.color, e.rgb, e.dxf.lineweight, e.dxf.linetype, e.dxf.get('transparency', None),
                e.dxf.get('invisible', 0), layer.color, layer.rgb, layer.dxf.lineweight,
                layer.dxf.linetype, layer.dxf.plot, layer.is_frozen(), layer.is_off())
    for e in graphics:
        kind = e.dxftype()
        if kind == 'HATCH' and (not e.dxf.solid_fill or e.gradient):
            return 'non-solid fill'
        if kind == 'LWPOLYLINE' and (e.dxf.get('const_width', 0) or
                any(x or y for x, y in e.get_points('se'))):
            return 'variable or nonzero line width'
        paths = path.from_hatch(e) if kind == 'HATCH' else [path.make_path(e)]
        loops = []
        for outline in paths:
            for sub in outline.sub_paths():
                edges = []
                start = sub.start
                for command in sub:
                    segment = [start]
                    for field in ('ctrl', 'ctrl1', 'ctrl2'):
                        if hasattr(command, field):
                            segment.append(getattr(command, field))
                    segment.append(command.end)
                    points.extend(segment)
                    edges.append(segment)
                    start = command.end
                if edges:
                    loops.append(edges)
        if not loops:
            return 'empty path'
        items.append((kind, appearance(e), e.dxf.hatch_style if kind == 'HATCH' else None, loops))
    x0, y0 = min(p.x for p in points), min(p.y for p in points)
    span = max(p.x for p in points) - x0
    if span <= 0 or any(abs(p.z) > 1e-8 for p in points):
        return 'unsupported plane'
    def xy(p):
        return (round((p.x-x0)/span, 8), round((p.y-y0)/span, 8))
    normal = []
    for kind, paint, style, loops in items:
        rings = [contour([tuple(map(xy, edge)) for edge in loop]) for loop in loops]
        normal.append((kind, paint, style, sorted(rings)))
    # One uniform scale only. Do not rotate, mirror or reorder graphics.
    bounds = record['bounds']
    size = [record['units'], round(bounds[2]-bounds[0], 8), round(bounds[3]-bounds[1], 8)]
    return digest([appearance(insert), normal]), size


def report(results):
    buckets, unresolved = defaultdict(list), defaultdict(list)
    for identity, match in results:
        if isinstance(match, str):
            unresolved[match].append(identity)
        else:
            key, size = match
            buckets[key].append((identity, size))
    groups = {key: values for key, values in buckets.items() if len(values) > 1}
    print('FACE_SCREEN', json.dumps(dict(total=len(results), fingerprints=len(buckets),
          groups=len(groups), members=sum(map(len, groups.values())),
          unresolved={key: len(v) for key, v in unresolved.items()}, approvedAliases=0)))
    expected = {"6c8b4147f936253965622f84234b3765511d639c22fff71d4df1922245f9431d":["fp-signs-145b2","fp-signs-block-14594"],"7e80e1395495d66748f76dd1f34d839a5e2ceb600397bf02c166d7f1f4c9e0dc":["official-om1-3","official-om4-3"]}
    observed = {key: sorted(member for member, _ in values) for key, values in groups.items()}
    for key, values in sorted(groups.items()):
        print('FACE_GROUP', key, json.dumps(values, separators=(',', ':')))
    for reason, identities in unresolved.items():
        print('FACE_UNRESOLVED', reason, identities[:5])
    assert not unresolved and observed == expected, 'Review changed geometry groups and issuer exceptions'


def regression():
    import ezdxf
    def test(scale=1, offset=0, reverse=False, color=1, order=False, hidden=False):
        doc = ezdxf.new('R2000')
        block = doc.blocks.new(name='EXAMPLE')
        def ring():
            block.add_lwpolyline([(0, 0), (-1 if reverse else 1, 0), (0, 2)], close=True,
                                 dxfattribs={'color': color, 'invisible': int(hidden)})
        if order:
            ring()
        h = block.add_hatch(color=2)
        h.paths.add_polyline_path([(0, 0), (.1, 0), (0, .1)], is_closed=True)
        if not order:
            ring()
        doc.modelspace().add_blockref('EXAMPLE', (offset, offset), dxfattribs={
            'xscale':scale, 'yscale':scale, 'zscale':scale})
        doc.modelspace().add_mtext('External record '+str(offset))
        value = candidate(doc, {'units':'in', 'bounds':[0, 0, scale, 2*scale]})
        assert not isinstance(value, str), value
        return value
    key, size = test()
    scaled, other = test(3, 20)
    assert key == scaled and size != other
    for change in [dict(reverse=True), dict(color=3), dict(order=True), dict(hidden=True)]:
        assert test(**change)[0] != key, change
