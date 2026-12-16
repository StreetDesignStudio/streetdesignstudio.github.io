"""The master sign catalog: one drawing that holds every published sign block on a contact sheet.

The master was built with the native drawings only (cad-block-downloads, 733 blocks). This step adds the
standard-face and plan-face blocks (plan_face_blocks.py), so the drawing a designer opens holds the same
signs as the CAD Store, and lays the sheet out again:

  - six groups in `sign_names.GROUPS` order, a heading and a rule above each, names in plain sorted order;
  - 24 columns of 107.52 x 103.6 cells, the cell of the published sheet (an 84 x 72 in sign at true size);
  - every definition is true size, in inches, centered on its insertion point. A block with a published
    size is placed at true size, or reduced to the cell when it is larger than 84 x 72 in (the size line
    says so). A block with no known size is drawn 1 inch wide and enlarged on the sheet only;
  - native definitions are copied unchanged from the published master.

Publishing only applies a pinned patch (`apply`): no CAD tool runs in a site build.

Rebuild after any change to the sign records (needs the pinned LibreDWG dxf2dwg and dwg2dxf, LibreCAD
libdxfrw dwg2dxf as the second reader, and zstd):
  python3 pipeline/master_catalog.py build --libredwg <dir> --libdxfrw <libdxfrw dwg2dxf>
The build writes catalog-master.patch.zst and its pin, catalog-master.json, in cad-block-downloads.
"""
from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import re
import subprocess
import tempfile
from pathlib import Path

SOURCE = Path('data/reference/cad-block-downloads')
PIN = SOURCE / 'catalog-master.json'
PUBLIC = Path('public/downloads/sign-blocks')
COLS = 24
CELL_W, CELL_H = 107.52, 103.6
FIT_W, FIT_H = CELL_W / 1.28, (CELL_H - 10) / 1.3      # the largest sign placed at true size: 84 x 72 in
UNSIZED = 'Reference size unknown'
SIZED = ('published reference size', 'source dimensions')
BYPASS = False                                        # the build reads the master as it was before this step


def sha(data):
    return hashlib.sha256(data).hexdigest()


def pin():
    return json.loads(PIN.read_text()) if PIN.exists() else None


def contents(rows):
    """Checksum of what the sheet shows: every block name with the size it is placed and labelled by."""
    listing = sorted([r['blockName'], r['width'], r['height'], r['sizeStatus']] for r in rows)
    return sha(json.dumps(listing, ensure_ascii=False).encode())


def published(before):
    """Size and checksum of the published master, given those of the master this step starts from."""
    step = pin()
    if step is None or BYPASS:
        return before
    if before['sha256'] != step['from']:
        raise ValueError('Master catalog patch was not made from this master')
    return {'bytes': step['bytes'], 'sha256': step['to']}


def apply(data):
    """Turn the native-only master into the master with every published sign block."""
    step = pin()
    if step is None or BYPASS:
        return data
    if sha(data) != step['from']:
        raise ValueError('Master catalog patch was not made from this master')
    patch = (SOURCE / step['file']).read_bytes()
    if len(patch) != step['patchBytes'] or sha(patch) != step['patchSha256']:
        raise ValueError('Master catalog patch differs from its pin')
    with tempfile.TemporaryDirectory() as tmp:
        base = Path(tmp) / 'master.base'
        base.write_bytes(data)
        made = subprocess.run(['zstd', '-dc', '--long=27', '--patch-from=' + str(base), str(SOURCE / step['file'])],
                              capture_output=True, check=True, timeout=300).stdout
    if len(made) != step['bytes'] or sha(made) != step['to'] or made[:6] != b'AC1015':
        raise ValueError('Master catalog patch did not reproduce its drawing')
    return made


def placement(row):
    """Scale of a block on the sheet and its size line."""
    w, h = row['width'], row['height']
    if row['sizeStatus'] == UNSIZED:
        return min(CELL_W * .66 / max(w, .001), CELL_H * .67 / max(h, .001)), None
    if row['sizeStatus'] not in SIZED:
        return 1.0, None
    scale = min(1.0, FIT_W / w, FIT_H / h)
    size = f'{w:g} x {h:g} in'
    return scale, size if scale == 1 else f'{size}, shown at {scale:.0%}'


def lay_out(doc, rows):
    """Place every block by sign group; returns the number of sheet rows used."""
    import sign_names
    model = doc.modelspace()
    labels = {'layer': 'CATALOG LABELS', 'color': 7}
    groups = {name: [] for name in sign_names.GROUPS}
    for row in rows:
        groups[sign_names.group(row['blockName'])].append(row)
    line = 0
    for group, entries in groups.items():
        if not entries:
            continue
        top = -(line - .5) * CELL_H
        model.add_text(group.upper(), height=3.2, dxfattribs={**labels, 'insert': (-CELL_W * .43, top)})
        model.add_line((-CELL_W * .43, top - 1), (CELL_W * (COLS - .56), top - 1),
                       dxfattribs={'layer': 'CATALOG DIVIDERS', 'color': 7})
        for i, row in enumerate(sorted(entries, key=lambda r: r['blockName'])):
            x, y = (i % COLS) * CELL_W, -(line + i // COLS) * CELL_H
            scale, size = placement(row)
            model.add_blockref(row['blockName'], (x, y), dxfattribs={'layer': '0', 'xscale': scale, 'yscale': scale, 'zscale': scale})
            model.add_text(row['blockName'], height=2.3, dxfattribs={**labels, 'insert': (x - CELL_W * .43, y - CELL_H * .42)})
            if size:
                model.add_text(size, height=1.25, dxfattribs={**labels, 'insert': (x - CELL_W * .43, y - CELL_H * .46)})
        line += (len(entries) + COLS - 1) // COLS + 1
    doc.set_modelspace_vport(height=max(line * CELL_H, CELL_W * COLS * .7) * 1.08,
                             center=((COLS - 1) * CELL_W / 2, -(line - 2) * CELL_H / 2))
    return line


def new_document():
    """An AutoCAD 2000 drawing in inches with the catalog layers."""
    import ezdxf
    doc = ezdxf.new('R2000', setup=False)
    doc.units = 1
    doc.header['$MEASUREMENT'] = 0
    doc.header['$LUNITS'] = 2
    doc.header['$LUPREC'] = 4
    doc.header['$DIMSTYLE'] = 'Standard'      # ezdxf names ISO-25, which a drawing without that style cannot resolve
    doc.layers.new('CATALOG LABELS', dxfattribs={'color': 7})
    doc.layers.new('CATALOG DIVIDERS', dxfattribs={'color': 7})
    return doc


def face_sources():
    """{record id: (DXF entity fragment, bounds)} for every published standard-face and plan-face block."""
    import sign_cells
    import weight_sign_faces
    out = {rec['id']: (text, bounds) for rec, text, bounds in sign_cells.sources()}
    for key, item in weight_sign_faces.records().items():       # the two verified weight faces replace their traces
        if key in out:
            out[key] = (gzip.decompress(weight_sign_faces.payload(item, 'geometry')).decode(), item['geometryRecord']['bounds'])
    return out


def add_face(doc, name, text, bounds):
    """One true-size definition centered on its insertion point, from the geometry the browser legend uses."""
    import sign_cells
    from ezdxf.math import Matrix44
    x0, y0, x1, y1 = bounds
    move = Matrix44.translate(-(x0 + x1) / 2, -(y0 + y1) / 2, 0)
    block = doc.blocks.new(name, base_point=(0, 0))
    block.block_record.dxf.units = 1
    for entity in sign_cells.parse_fragment(text).modelspace():
        copy = entity.copy()
        copy.transform(move)
        copy.dxf.layer = '0'
        block.add_entity(copy)
    if not len(block):
        raise ValueError('No geometry for ' + name)
    return block


def shape(block):
    """What a definition draws: its entities in order and every coordinate, to prove a copy or a round trip."""
    kinds, numbers = [], []
    for e in block:
        kind = e.dxftype()
        if kind == 'HATCH':
            for path in e.paths:
                if hasattr(path, 'vertices'):
                    kinds.append(('HATCH ring', len(path.vertices)))
                    numbers += [v for vertex in path.vertices for v in vertex[:3]]
                    continue
                for edge in path.edges:
                    name = type(edge).__name__
                    if name == 'LineEdge':
                        values = [edge.start[0], edge.start[1], edge.end[0], edge.end[1]]
                    elif name == 'ArcEdge':
                        values = [edge.center[0], edge.center[1], edge.radius, edge.start_angle, edge.end_angle, edge.ccw]
                    elif name == 'EllipseEdge':
                        values = [edge.center[0], edge.center[1], edge.major_axis[0], edge.major_axis[1], edge.ratio, edge.start_angle, edge.end_angle, edge.ccw]
                    elif name == 'SplineEdge':
                        values = [v for p in edge.control_points for v in (p[0], p[1])]
                    else:
                        raise ValueError(f'Unexpected hatch edge in {block.name}')
                    kinds.append(('HATCH ' + name, len(values)))
                    numbers += values
        elif kind == 'LINE':
            numbers += [e.dxf.start.x, e.dxf.start.y, e.dxf.end.x, e.dxf.end.y]
        elif kind == 'LWPOLYLINE':
            points = list(e.get_points('xyseb'))
            kinds.append(('LWPOLYLINE', len(points)))
            numbers += [v for p in points for v in (p[0], p[1], p[4])]
        elif kind == 'SPLINE':
            kinds.append(('SPLINE', len(e.control_points)))
            numbers += [v for p in e.control_points for v in (p[0], p[1])]
        else:
            raise ValueError(f'Unexpected {kind} in {block.name}')
        kinds.append(kind)
    return kinds, numbers


def same(a, b, tolerance=1e-9):
    """True when two definitions hold the same entities at the same coordinates (a DXF prints 16 digits)."""
    return a[0] == b[0] and all(abs(x - y) <= tolerance for x, y in zip(a[1], b[1]))


def read_back(path, out, command):
    import ezdxf
    out.unlink(missing_ok=True)
    subprocess.run(command(path, out), check=True, capture_output=True, timeout=1800)
    return ezdxf.readfile(out)


def check(doc, rows, expected, exact):
    """A reader must see every block once on the sheet, in inches, with every entity of its definition."""
    if doc.header.get('$INSUNITS') != 1:
        raise ValueError('Master is not in inches')
    names = [e.dxf.name for e in doc.modelspace().query('INSERT')]
    wanted = sorted(r['blockName'] for r in rows)
    if sorted(names) != wanted:
        raise ValueError('Sheet does not place every block once')
    for name in wanted:
        block = doc.blocks[name]
        kinds = sorted(e.dxftype() for e in block)
        if kinds != expected[name][0] or (exact and not same(shape(block), expected[name][1])):
            raise ValueError('Master block lost or changed geometry: ' + name)


def build(libredwg: Path, libdxfrw: Path, work: Path):
    global BYPASS
    from ezdxf.addons import Importer
    import cad_block_package
    import plan_face_blocks
    import sign_names
    from cad_blocks import web_entities
    work.mkdir(parents=True, exist_ok=True)
    web_entities.hydrate()
    BYPASS = True
    try:
        release = cad_block_package.hydrate()
    finally:
        BYPASS = False
    base_dwg = (PUBLIC / release['master']).read_bytes()
    native = release['records']
    faces = plan_face_blocks.publish()
    rows = [dict(id=r['id'], blockName=r['blockName'], width=r['width'], height=r['height'], sizeStatus=r['sizeStatus'])
            for r in native + faces]
    names = [r['blockName'].casefold() for r in rows]
    if len(set(names)) != len(names) or any(sign_names.all_names().get(r['id']) != r['blockName'] for r in rows):
        raise ValueError('Published sign blocks are not uniquely named by the standard')
    decode = lambda path, out: [libredwg / 'dwg2dxf', '-y', '-o', out, path]
    (work / 'base.dwg').write_bytes(base_dwg)
    base = read_back(work / 'base.dwg', work / 'base.dxf', decode)
    doc = new_document()
    copier = Importer(base, doc)
    for row in native:
        if row['masterBlockName'] != row['blockName'] or row['blockName'] not in base.blocks:
            raise ValueError('Native block missing from the published master: ' + row['blockName'])
        copier.import_block(row['blockName'], rename=False)
    copier.finalize()
    sources = face_sources()
    for row in faces:
        add_face(doc, row['blockName'], *sources[row['id']])
    expected = {r['blockName']: (sorted(e.dxftype() for e in doc.blocks[r['blockName']]), shape(doc.blocks[r['blockName']])) for r in rows}
    for row in native:                                    # the copy is the published definition, entity for entity
        if not same(shape(base.blocks[row['blockName']]), expected[row['blockName']][1], 0):
            raise ValueError('Native block changed in the copy: ' + row['blockName'])
    lines = lay_out(doc, rows)
    dxf, dwg = work / 'master.dxf', work / 'master.dwg'
    doc.saveas(dxf)
    dwg.unlink(missing_ok=True)
    log = subprocess.run([libredwg / 'dxf2dwg', '-y', '--as', 'r2000', '-o', dwg, dxf], check=True, capture_output=True, timeout=1800, text=True)
    if re.search(r'warning|error', log.stdout + log.stderr, re.I):
        raise ValueError('Encoder reported ' + (log.stdout + log.stderr).strip()[-300:])
    made = dwg.read_bytes()
    if made[:6] != b'AC1015':
        raise ValueError('Master is not an AutoCAD 2000 drawing')
    check(read_back(dwg, work / 'libredwg.dxf', decode), rows, expected, exact=True)
    check(read_back(dwg, work / 'libdxfrw.dxf', lambda path, out: [libdxfrw, path, '-o', out, '-v2000', '-y']), rows, expected, exact=False)
    patch = SOURCE / 'catalog-master.patch.zst'
    patch.unlink(missing_ok=True)
    subprocess.run(['zstd', '-q', '-19', '--long=27', '--patch-from=' + str(work / 'base.dwg'), str(dwg), '-o', str(patch)], check=True, timeout=1800)
    step = {'file': patch.name, 'patchBytes': patch.stat().st_size, 'patchSha256': sha(patch.read_bytes()),
            'from': sha(base_dwg), 'to': sha(made), 'bytes': len(made), 'blocks': len(rows),
            'native': len(native), 'faces': len(faces), 'sheetRows': lines, 'contents': contents(rows),
            'encoder': 'LibreDWG dxf2dwg R2000', 'readers': ['LibreDWG dwg2dxf', 'LibreCAD libdxfrw']}
    PIN.write_text(json.dumps(step, indent=2) + '\n')
    if apply(base_dwg) != made:
        raise ValueError('Master catalog patch did not reproduce its drawing')
    return step


# Federal and California masters: the same sheet, holding only the published blocks whose sign has a row in
# that publisher's size tables (FHWA MUTCD 11th edition; California MUTCD 2026, signs retired in California
# left out). Signs with no published table row (modified, local and unresolved designations) stay only in
# the full master. Each is pinned as a patch from the full master and applied when the full master is published.
SUBSETS = {
    'mutcd': {'publisher': 'FHWA', 'file': 'MUTCD-SIGN-CATALOG.dwg', 'pin': 'catalog-mutcd.json',
              'title': 'Federal MUTCD sign master'},
    'ca-mutcd': {'publisher': 'Caltrans', 'file': 'CA-MUTCD-SIGN-CATALOG.dwg', 'pin': 'catalog-ca-mutcd.json',
                 'title': 'California MUTCD sign master'},
}
REFERENCE = 'CA-FHWA-SIGN-STANDARDS-REFERENCE.zip'


def subset_pin(key):
    path = SOURCE / SUBSETS[key]['pin']
    return json.loads(path.read_text()) if path.exists() else None


def subset(rows, key, reference=None):
    """The rows of one standard's master: a size-table row from that publisher for the sign's designation."""
    import zipfile
    from cad_sign_catalog import designation_key
    with zipfile.ZipFile(reference or PUBLIC / REFERENCE) as archive:
        index = json.loads(archive.read('sign-standards.json'))
    table = index['tableRows']
    records = {designation_key(v['code']): v for v in index['records'].values()}
    publisher = SUBSETS[key]['publisher']
    out = []
    for row in rows:
        record = records.get(designation_key(row['code']))
        if not record or (key == 'ca-mutcd' and record.get('status') == 'retired-in-california'):
            continue
        if any(table[i]['publisher'] == publisher for i in record.get('sizeRows') or []):
            out.append(row)
    return out


def write_subsets(full, folder):
    """Write the federal and California masters next to the full master, from their pinned patches."""
    for key, spec in SUBSETS.items():
        step = subset_pin(key)
        if step is None or BYPASS:
            continue
        if sha(full) != step['from']:
            raise ValueError(f'{spec["file"]} patch was not made from this master')
        patch = (SOURCE / step['file']).read_bytes()
        if len(patch) != step['patchBytes'] or sha(patch) != step['patchSha256']:
            raise ValueError(f'{spec["file"]} patch differs from its pin')
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp) / 'master.base'
            base.write_bytes(full)
            made = subprocess.run(['zstd', '-dc', '--long=27', '--patch-from=' + str(base), str(SOURCE / step['file'])],
                                  capture_output=True, check=True, timeout=300).stdout
        if len(made) != step['bytes'] or sha(made) != step['to'] or made[:6] != b'AC1015':
            raise ValueError(f'{spec["file"]} patch did not reproduce its drawing')
        (Path(folder) / spec['file']).write_bytes(made)


def build_subsets(libredwg: Path, libdxfrw: Path, work: Path):
    """Build the federal and California masters from the published full master (run after `build`)."""
    from ezdxf.addons import Importer
    import cad_block_package
    import plan_face_blocks
    from cad_blocks import web_entities
    work.mkdir(parents=True, exist_ok=True)
    web_entities.hydrate()
    release = cad_block_package.hydrate()
    full = (PUBLIC / release['master']).read_bytes()
    if sha(full) != pin()['to']:
        raise ValueError('The published master is not the pinned full master')
    rows = [dict(code=r['code'], blockName=r['blockName'], width=r['width'], height=r['height'], sizeStatus=r['sizeStatus'])
            for r in release['records'] + plan_face_blocks.publish()]
    decode = lambda path, out: [libredwg / 'dwg2dxf', '-y', '-o', out, path]
    (work / 'full.dwg').write_bytes(full)
    base = read_back(work / 'full.dwg', work / 'full.dxf', decode)
    steps = {}
    for key, spec in SUBSETS.items():
        chosen = subset(rows, key)
        doc = new_document()
        copier = Importer(base, doc)
        for row in chosen:
            copier.import_block(row['blockName'], rename=False)
        copier.finalize()
        expected = {r['blockName']: (sorted(e.dxftype() for e in doc.blocks[r['blockName']]), shape(doc.blocks[r['blockName']]))
                    for r in chosen}
        for row in chosen:
            if not same(shape(base.blocks[row['blockName']]), expected[row['blockName']][1], 0):
                raise ValueError('Block changed in the copy: ' + row['blockName'])
        lines = lay_out(doc, chosen)
        dxf, dwg = work / f'{key}.dxf', work / f'{key}.dwg'
        doc.saveas(dxf)
        dwg.unlink(missing_ok=True)
        log = subprocess.run([libredwg / 'dxf2dwg', '-y', '--as', 'r2000', '-o', dwg, dxf], check=True, capture_output=True,
                             timeout=1800, text=True)
        if re.search(r'warning|error', log.stdout + log.stderr, re.I):
            raise ValueError('Encoder reported ' + (log.stdout + log.stderr).strip()[-300:])
        made = dwg.read_bytes()
        if made[:6] != b'AC1015':
            raise ValueError(f'{spec["file"]} is not an AutoCAD 2000 drawing')
        check(read_back(dwg, work / f'{key}.libredwg.dxf', decode), chosen, expected, exact=True)
        check(read_back(dwg, work / f'{key}.libdxfrw.dxf', lambda path, out: [libdxfrw, path, '-o', out, '-v2000', '-y']),
              chosen, expected, exact=False)
        patch = SOURCE / (Path(spec['pin']).stem + '.patch.zst')
        patch.unlink(missing_ok=True)
        subprocess.run(['zstd', '-q', '-19', '--long=27', '--patch-from=' + str(work / 'full.dwg'), str(dwg), '-o', str(patch)],
                       check=True, timeout=1800)
        step = {'file': patch.name, 'patchBytes': patch.stat().st_size, 'patchSha256': sha(patch.read_bytes()),
                'from': sha(full), 'to': sha(made), 'bytes': len(made), 'blocks': len(chosen), 'sheetRows': lines,
                'contents': contents(chosen), 'rule': f'designation has a {spec["publisher"]} size-table row in {REFERENCE}',
                'encoder': 'LibreDWG dxf2dwg R2000', 'readers': ['LibreDWG dwg2dxf', 'LibreCAD libdxfrw']}
        (SOURCE / spec['pin']).write_text(json.dumps(step, indent=2) + '\n')
        steps[key] = step
    with tempfile.TemporaryDirectory() as tmp:
        write_subsets(full, tmp)
        for key, spec in SUBSETS.items():
            if sha((Path(tmp) / spec['file']).read_bytes()) != steps[key]['to']:
                raise ValueError(f'{spec["file"]} patch did not reproduce its drawing')
    return steps


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest='cmd', required=True)
    b = sub.add_parser('build')
    b.add_argument('--libredwg', type=Path, required=True, help='folder with dxf2dwg and dwg2dxf')
    b.add_argument('--libdxfrw', type=Path, required=True, help='LibreCAD dwg2dxf, the independent reader')
    b.add_argument('--work', type=Path, default=Path(tempfile.gettempdir()) / 'master-catalog', help='folder for the build drawings')
    s = sub.add_parser('subsets', help='federal and California masters, from the published full master')
    s.add_argument('--libredwg', type=Path, required=True)
    s.add_argument('--libdxfrw', type=Path, required=True)
    s.add_argument('--work', type=Path, default=Path(tempfile.gettempdir()) / 'master-subsets')
    args = parser.parse_args()
    import master_catalog                     # the module the publishing step imports, so its switch is the one read
    run = master_catalog.build if args.cmd == 'build' else master_catalog.build_subsets
    print(json.dumps(run(args.libredwg, args.libdxfrw, args.work), indent=2))
