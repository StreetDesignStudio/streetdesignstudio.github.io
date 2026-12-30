"""Geometry-only comparison sheets for the quarantined, unlettered marker trials."""
from hashlib import sha256
import json

# Cell centers in true inches. Even the 18 inch diamonds and 36 inch markers
# leave clear margins. These are drawing positions, never sign dimensions.
PITCH = (32, 44)


def groups(designs):
    from marker_crosswalk import compare
    tx = list(compare(designs))
    assert len(tx) == 8 and len(designs) == 14
    return {'tx-markers': tx, 'fhwa-markers': list(designs)}


def assemble(root, designs):
    """Copy contours in source order. No blocks, INSERTs, fonts or identifying marks."""
    import ezdxf
    result = {}
    for name, members in groups(designs).items():
        sheet = ezdxf.new('R2004')
        sheet.units = 1
        sheet.header['$INSBASE'] = (0, 0, 0)
        model = sheet.modelspace()
        placements = []
        black = []
        for n, code in enumerate(members):
            x = PITCH[0]*(n % 4 + .5)
            y = PITCH[1]*(n // 4 + .5)
            original = ezdxf.readfile(root/(code+'.dxf'))
            items = list(original.modelspace())
            assert items and len(items) % 2 == 0
            placements.append((code, x, y, len(items)))
            for item in items:
                style = {'layer':'0', 'lineweight':0, 'color':item.dxf.color}
                if item.dxftype() == 'HATCH':
                    assert item.dxf.solid_fill and len(item.paths) == 1 and item.paths[0].is_closed
                    pts = [(u+x, v+y, b) for u,v,b in item.paths[0].vertices]
                    obj = model.add_hatch(color=item.dxf.color, dxfattribs=style)
                    obj.set_solid_fill(color=item.dxf.color)
                    obj.paths.add_polyline_path(pts, is_closed=True)
                else:
                    assert item.dxftype() == 'LWPOLYLINE' and item.closed
                    pts = [(u+x, v+y, b) for u,v,b in item.get_points('xyb')]
                    obj = model.add_lwpolyline(pts, format='xyb', close=True, dxfattribs=style)
                if item.dxf.hasattr('true_color'):
                    assert item.dxf.true_color == 0
                    obj.rgb = (0,0,0)
                    black.append('1')
                else:
                    black.append('0')
        assert len(black) == (94 if name == 'tx-markers' else 178)
        sheet.saveas(root/(name+'.dxf'))
        (root/(name+'.colors')).write_text(''.join(black), encoding='ascii')
        result[name] = placements
    return result


def inventory(doc, report, layout, originals):
    from marker_handoff import shape_digest
    from ezdxf import bbox
    from math import dist
    _, _, count, units, origin, types, flags, styles = report
    total = sum(p[3] for p in layout)
    assert count == 2 and units == 1 and origin == [0,0,0]
    assert types == {'HATCH':total//2,'LWPOLYLINE':total//2} and not flags and not styles
    assert not list(doc.paperspace())
    layer = doc.layers.get('0')
    assert not layer.is_frozen() and not layer.is_off()
    items = list(doc.modelspace())
    assert len(items) == total
    used, cells, parts = set(), set(), []
    start = 0
    for code, x, y, length in layout:
        chunk = items[start:start+length]
        bounds = bbox.extents(chunk)
        assert dist(bounds.center,(x,y,0)) < .001
        assert bounds.size.x < PITCH[0]-2 and bounds.size.y < PITCH[1]-2
        assert (x,y) not in cells
        cells.add((x,y))
        identity = shape_digest(chunk, (x,y))
        assert identity not in used and {v['geometry'] for v in originals[code]} == {identity}
        used.add(identity)
        parts.append(dict(face=identity, position=[x,y,0], start=start, graphics=length))
        start += length
    return parts


def verify(root, layouts, evidence, page, decode, screen):
    import ezdxf
    masters = {}
    failed = []
    for name, layout in layouts.items():
        rows = []
        for stage in (name, name+'-saved'):
            raw = (root/(stage+'.dwg')).read_bytes()
            assert raw.startswith(b'AC1018')
            info = dict(id=stage, sha256=sha256(raw).hexdigest())
            for engine in ('ACadSharp','SDS'):
                try:
                    if engine == 'ACadSharp':
                        doc = ezdxf.readfile(root/(stage+'-reopen.dxf'))
                    else:
                        doc, _ = decode(page, raw)
                    report = screen(doc, info, compact=True)
                    parts = inventory(doc, report, layout, evidence)
                    if rows:
                        assert parts == rows[0]['placements']
                    rows.append(dict(stage=stage, engine=engine, screen=report, placements=parts))
                    print('SHEET_SCREEN', engine, json.dumps(report))
                    # Negative controls run on a disposable copy after measurement.
                    if stage == name and engine == 'SDS':
                        hatch = next(iter(doc.modelspace()))
                        for key, value in [('layer','outside'),('color',5)]:
                            before = getattr(hatch.dxf,key)
                            setattr(hatch.dxf,key,value)
                            try:
                                inventory(doc, report, layout, evidence)
                            except AssertionError:
                                pass
                            else:
                                raise RuntimeError('sheet accepted '+key+' discrepancy')
                            finally:
                                setattr(hatch.dxf,key,before)
                        for bad in [layout[::-1], [layout[0],*layout[:-1]]]:
                            try:
                                inventory(doc, report, bad, evidence)
                            except AssertionError:
                                pass
                            else:
                                raise RuntimeError('sheet accepted changed placement')
                except Exception as error:
                    print('SHEET_QUARANTINE', stage, engine, info['sha256'], type(error).__name__, str(error)[:140])
                    failed.append((stage,engine))
        masters[name] = rows
    assert not failed, failed
    return masters


def attach(root, out, manifest, masters):
    """Bind sheet positions to the decoded face and single-file digest, outside the artwork."""
    assert set(masters) == {'tx-markers', 'fhwa-markers'}
    assigned = {}
    manifest['reviewSheets'] = {}
    for name, rows in masters.items():
        assert len(rows) == 4
        assert {(r['stage'],r['engine']) for r in rows} == {
            (s,e) for s in (name,name+'-saved') for e in ('ACadSharp','SDS')}
        assert all(r['placements'] == rows[0]['placements'] for r in rows)
        assigned[name] = set()
        parts = []
        for p in rows[0]['placements']:
            assert p['face'] not in assigned[name]
            assigned[name].add(p['face'])
            face = manifest['faces'][p['face']]
            issuer = 'txdot' if name == 'tx-markers' else 'federal'
            assert issuer in face['citations']
            parts.append(dict(**p, singleSha256=face['sha256'], citation=face['citations'][issuer]))
        raw = (root/(name+'.dwg')).read_bytes()
        digest = sha256(raw).hexdigest()
        assert all(r['screen'][1] == digest for r in rows if r['stage'] == name)
        path = out/(name+'.dwg')
        path.write_bytes(raw)
        assert sha256(path.read_bytes()).hexdigest() == digest
        manifest['reviewSheets'][name] = dict(file=path.name, sha256=digest, placements=parts,
            checks=rows, units='in', base=[0,0,0], nativeVerified=False, redistribution=False)
    assert assigned['fhwa-markers'] == set(manifest['faces'])
    assert assigned['tx-markers'] == {k for k,v in manifest['faces'].items() if v.get('comparison')}
    assert len(assigned['tx-markers']) == 8
    print('MARKER_SHEETS', len(masters), len(manifest['faces']), '8 inspections, QUARANTINE')
    print('MARKER_REUSE', 22, 'placements', 14, 'files', 8, 'shared candidates', 0, 'approved')
