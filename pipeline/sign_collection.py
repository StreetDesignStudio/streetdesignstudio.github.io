"""One master drawing and one archive of every published individual sign DWG.

Build the reviewed incremental patch once with the two CAD readers. Publication
then needs only the tracked source packages, the supplement and the pinned patch.
The archive is assembled by record id, including the corrected R3 and W20 cells.
No changes to the earlier master or the two dated jurisdiction subsets are needed.

From the project root:
    python pipeline/sign_collection.py --options <baseline sign-block-options.json> \
        --supplement <sign-supplement.zip> --work <empty temporary directory> \
        --libredwg <dir> --libdxfrw <libdxfrw dwg2dxf>
Review the generated pins and copy expanded-master.{json,patch.zst} into
data/reference/cad-block-downloads before releasing.
"""
from __future__ import annotations

import argparse
from collections import Counter
import gzip
from hashlib import sha256
import io
import json
import lzma
from pathlib import Path, PurePosixPath
import re
import subprocess
import tempfile
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED


REF = 'data/reference/'
CAT = REF + 'cad-block-downloads/'
PIN = CAT + 'expanded-master.json'
PATCH = CAT + 'expanded-master.patch.zst'
BASE = ('speed-master.patch.zst', 'master-fix.patch.zst', 'lettering-master.patch.zst',
        'names-master.patch.zst')
CELLS = REF + 'sign-cells.zip'
FIXES = REF + 'native-sign-identity-corrections.zip'
WEIGHT = {'shs-w20(ca)': REF + 'weight-sign-faces/w20ca.dwg',
          'shs-w20a(ca)': REF + 'weight-sign-faces/w20aca.dwg'}
SOURCES = (CELLS, FIXES, *WEIGHT.values(), *[CAT + file for file in
           ('master.dwg.xz', *BASE, 'catalog-master.patch.zst', 'catalog-master.json')])


def digest(data):
    return sha256(data).hexdigest()


def read_json(file):
    return json.loads(Path(file).read_text(encoding='utf-8'))


def verify_dwg(data, row):
    if data[:6] != b'AC1015' or len(data) != row['bytes'] or digest(data) != row['sha256']:
        raise ValueError('Catalog DWG revision or hash mismatch: ' + row.get('id', 'master'))
    return data


def apply_patch(base, patch):
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / 'base.dwg'
        path.write_bytes(base)
        return subprocess.run(['zstd', '-qdc', '--long=27', '--patch-from=' + str(path), '-'],
                              input=patch, capture_output=True, check=True, timeout=300).stdout


def baseline(repo):
    """Replay the existing pinned full-master chain without hydrating the web tree."""
    data = lzma.decompress((repo / CAT / 'master.dwg.xz').read_bytes())
    for file in BASE:
        data = apply_patch(data, (repo / CAT / file).read_bytes())
    with ZipFile(repo / FIXES) as fixes:
        data = apply_patch(data, fixes.read('master-identity.patch.zst'))
    pin = read_json(repo / CAT / 'catalog-master.json')
    if digest(data) != pin['from']:
        raise ValueError('Unexpected identity-corrected master')
    data = apply_patch(data, (repo / CAT / 'catalog-master.patch.zst').read_bytes())
    return verify_dwg(data, {'bytes': pin['bytes'], 'sha256': pin['to']})


def validate(options):
    """Reject ambiguous identifiers, case-insensitive paths and unsafe ZIP names."""
    if not options:
        raise ValueError('No sign drawings')
    for key in ('id', 'blockName', 'file'):
        counts = Counter(row[key].casefold() for row in options)
        duplicate = next((k for k, n in counts.items() if n > 1), None)
        if duplicate is not None:
            raise ValueError('Duplicate sign ' + key + ': ' + duplicate)
    for row in options:
        file = PurePosixPath(row['file'])
        if (not re.fullmatch('[A-Z0-9][A-Z0-9()-]{0,19}', row['blockName']) or
                file.name != row['blockName'] + '.dwg' or str(file) != row['file'] or
                len(file.parts) < 3 or file.parts[0] != 'individual' or '..' in file.parts or
                re.search(r'[\\:\x00-\x1f]', row['file'])):
            raise ValueError('Invalid catalog block or path: ' + row['file'])


def inventory(options):
    fields = ('id', 'blockName', 'file', 'width', 'height', 'sizeStatus', 'sha256', 'bytes')
    return digest(json.dumps(sorted([row[k] for k in fields] for row in options),
                             separators=(',', ':')).encode())


def member(out, name, content):
    entry = ZipInfo(name, (1980, 1, 1, 0, 0, 0))
    entry.external_attr = 0o100644 << 16
    out.writestr(entry, content, ZIP_DEFLATED, compresslevel=9)


def archive(repo, supplement, options):
    validate(options)
    drawings = sorted(options, key=lambda row: row['file'])
    dest = io.BytesIO()
    with (ZipFile(repo / CELLS) as cells, ZipFile(repo / FIXES) as fixes,
          ZipFile(supplement) as extra, ZipFile(dest, 'w') as out):
        new = {row['id'] for row in json.loads(extra.read('options.json'))}
        if not new <= {row['id'] for row in options}:
            raise ValueError('Supplement drawings missing from sign catalog')
        for row in drawings:
            key = row['id']
            path = 'dwg/' + key + '.dwg'
            if key in new:
                data = extra.read(row['file'])
            elif key in WEIGHT:
                data = (repo / WEIGHT[key]).read_bytes()
            else:
                data = (fixes if path in fixes.NameToInfo else cells).read(path)
            member(out, row['file'], verify_dwg(data, row))
        fields = ('id', 'blockName', 'code', 'name', 'sizeLabel', 'sizeStatus', 'file', 'bytes', 'sha256')
        index = {'format': 'AC1015', 'units': 'inches', 'cellInches': [1.025, 1.2],
                 'insertionPoint': 'lower-left cell corner',
                 'records': [{key: row[key] for key in fields} for row in drawings]}
        member(out, 'manifest.json', (json.dumps(index, ensure_ascii=False, indent=2) + '\n').encode())
    dest.seek(0)
    with ZipFile(dest) as reopened:
        if len(reopened.namelist()) != len(options) + 1:
            raise ValueError('Unexpected sign collection member count')
        for row in drawings:
            verify_dwg(reopened.read(row['file']), row)
    return dest.getvalue()


def generate(repo, supplement_path, options):
    """Return the two download paths and verified bytes for either publication path."""
    repo = Path(repo)
    pin = read_json(repo / PIN)
    patch = (repo / PATCH).read_bytes()
    if (pin['blocks'] != len(options) or inventory(options) != pin['inventory'] or
            digest(patch) != pin['patchSha256'] or len(patch) != pin['patchBytes']):
        raise ValueError('Sign inventory or reviewed master patch changed')
    old = baseline(repo)
    if digest(old) != pin['from']:
        raise ValueError('Expanded master patch needs another baseline')
    master = verify_dwg(apply_patch(old, patch), pin)
    return {'downloads/sign-blocks/master.dwg': master,
            'downloads/sign-blocks/blocks.zip': archive(repo, supplement_path, options)}


def build(repo, options, supplement, work, libredwg, libdxfrw):
    """Extend a verified master with the exact entity fragments used in legend exports."""
    import master_catalog as catalog

    work.mkdir(parents=True, exist_ok=True)
    old = baseline(repo)
    pin = read_json(repo / CAT / 'catalog-master.json')
    if len(options) != pin['blocks'] or catalog.contents(options) != pin['contents']:
        raise ValueError('Baseline sign options differ from the reviewed full catalog')
    if (work / 'expanded-master.json').exists():
        raise ValueError('Choose a fresh work directory for the new revision')
    base = work / 'base.dwg'
    base.write_bytes(old)
    decode = lambda path, out: [libredwg / 'dwg2dxf', '-y', '-o', out, path]
    doc = catalog.read_back(base, work / 'base.dxf', decode)
    if sorted(r['blockName'] for r in options) != sorted(e.dxf.name for e in doc.modelspace().query('INSERT')):
        raise ValueError('Baseline drawing has a different block inventory')
    doc.modelspace().delete_all_entities()
    with ZipFile(supplement) as extra:
        additions = json.loads(extra.read('options.json'))
        geometry = json.loads(extra.read('geometry.json'))
        options = options + additions
        validate(options)
        for row in additions:
            key = row['id']
            record = geometry[key]
            fragment = extra.read('geometry/' + key + '.dxf.gz')
            if (digest(fragment) != record['sha256'] or len(fragment) != record['bytes'] or
                    record['name'] != row['blockName']):
                raise ValueError('Geometry mismatched to drawing: ' + key)
            block = catalog.add_face(doc, row['blockName'], gzip.decompress(fragment).decode(), record['bounds'])
            if len(block) != record['entities']:
                raise ValueError('Missing face entities for ' + key)
    lines = catalog.lay_out(doc, options)
    expected = {}
    for row in options:
        name = row['blockName']
        block = doc.blocks[name]
        expected[name] = sorted(e.dxftype() for e in block), catalog.shape(block)
    dxf, dwg = work / 'expanded.dxf', work / 'master.dwg'
    doc.saveas(dxf)
    encode = subprocess.run([libredwg / 'dxf2dwg', '-y', '--as', 'r2000', '-o', dwg, dxf],
                            check=True, capture_output=True, text=True, timeout=1800)
    if re.search('warning|error', encode.stdout + encode.stderr, re.I):
        raise ValueError('DWG encoder reported a warning or error: ' + (encode.stdout + encode.stderr)[-500:])
    readers = {'libredwg': decode, 'libdxfrw': lambda path, out: [libdxfrw, path, '-o', out, '-v2000', '-y']}
    for reader, command in readers.items():
        reopened = catalog.read_back(dwg, work / (reader + '.dxf'), command)
        catalog.check(reopened, options, expected, exact=reader == 'libredwg')
        if reopened.header.get('$DIMSTYLE', 'Standard').upper() != 'STANDARD':
            raise ValueError('Unresolved dimension style after ' + reader)
        print('Verified', reader, len(options), 'definitions and placements', flush=True)
        del reopened
    patch = work / Path(PATCH).name
    subprocess.run(['zstd', '-q', '-19', '--long=27', '--patch-from=' + str(base), str(dwg), '-o', str(patch)],
                   check=True, timeout=1800)
    made = dwg.read_bytes()
    expanded = {'from': digest(old), 'bytes': len(made), 'sha256': digest(made),
                'patchBytes': patch.stat().st_size, 'patchSha256': digest(patch.read_bytes()),
                'inventory': inventory(options), 'blocks': len(options), 'added': len(additions),
                'sheetRows': lines, 'encoder': 'LibreDWG dxf2dwg R2000',
                'readers': ['LibreDWG dwg2dxf', 'LibreCAD libdxfrw']}
    if verify_dwg(apply_patch(old, patch.read_bytes()), expanded) != made:
        raise ValueError('Could not reproduce expanded master')
    (work / 'blocks.zip').write_bytes(archive(repo, supplement, options))
    (work / Path(PIN).name).write_text(json.dumps(expanded, indent=2) + '\n')
    return expanded


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    for flag in ('options', 'supplement', 'work', 'libredwg', 'libdxfrw'):
        parser.add_argument('--' + flag, type=Path, required=True)
    args = parser.parse_args()
    print(json.dumps(build(Path.cwd(), read_json(args.options), args.supplement, args.work,
                           args.libredwg, args.libdxfrw), indent=2))
