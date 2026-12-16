"""Apply the reviewed static R3/R6 corrections without rewriting source archives.

The original release remains the input. This overlay is deliberately narrow and
pins every replacement, original native file, and master revision it can change.
Site builds need ZIP, SHA-256 and zstd only; no CAD authoring runs in CI.
"""
from copy import deepcopy
from functools import lru_cache
import hashlib
import json
from pathlib import Path, PurePosixPath
import subprocess
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

import master_catalog

SPEC = Path('data/reference/native-sign-identity-corrections.json')
RELEASE = 'static-sign-identity-20261130'


def digest(data):
    return hashlib.sha256(data).hexdigest()


def dump(value):
    return (json.dumps(value, ensure_ascii=False, indent=2) + '\n').encode()


def checked(data, record, label):
    if len(data) != record['bytes'] or digest(data) != record['sha256']:
        raise ValueError('Native identity checksum mismatch: ' + label)
    return data


def safe_path(value):
    path = PurePosixPath(value)
    if not value or path.is_absolute() or '..' in path.parts or '\\' in value or str(path) != value:
        raise ValueError('Invalid native identity path: ' + str(value))
    return path


@lru_cache(maxsize=1)
def load():
    spec = json.loads(SPEC.read_text())
    if spec.get('release') != RELEASE or spec.get('version') != 1:
        raise ValueError('Unsupported native identity overlay')
    archive = SPEC.parent / safe_path(spec['archive']['file'])
    checked(archive.read_bytes(), spec['archive'], archive.name)
    for record in spec['sourceInputs']:
        path = Path(record['file'])
        checked(path.read_bytes(), record, record['file'])
    with ZipFile(archive) as package:
        names = package.namelist()
        if len(names) != len(set(names)) or set(names) != set(spec['members']):
            raise ValueError('Unexpected native identity archive members')
        payloads = {}
        for name, record in spec['members'].items():
            safe_path(name)
            if package.getinfo(name).file_size != record['bytes']:
                raise ValueError('Native identity member size mismatch: ' + name)
            payloads[name] = checked(package.read(name), record, name)
    meta = json.loads(payloads['metadata.json'])
    if meta.get('release') != RELEASE or set(meta['patches']) != {
        'official-r3-12', 'official-r6-1', 'fp-signs-757b', 'mutcd-sheet-r3-12-106c6'
    } or set(meta['additions']) != {'official-r3-12e'}:
        raise ValueError('Unexpected native identity record scope')
    return spec, meta, payloads


def name_overrides():
    """Separate the two archived ENDS faces before designation deduplication."""
    return deepcopy(load()[1]['nameOverrides'])


def _patch(record, patch):
    record.update(deepcopy(patch['set']))
    for key in patch.get('remove', []):
        record.pop(key, None)
    record['nativeIdentityCorrection'] = RELEASE


def source_catalog(records):
    """Give naming/collection the corrected identities before choosing keepers."""
    _, meta, _ = load()
    rows = deepcopy(records)
    by_id = {row['id']: row for row in rows}
    if len(by_id) != len(rows):
        raise ValueError('Duplicate source CAD ids before native identity repair')
    for key, patch in meta['patches'].items():
        row = by_id.get(key)
        if row is None:
            raise ValueError('Missing native identity source record: ' + key)
        if row.get('nativeIdentityCorrection') == RELEASE:
            continue
        if digest(dump(row)) != patch['sourceRecordSha256']:
            raise ValueError('Native identity source record changed: ' + key)
        _patch(row, patch)
    for key, row in meta['additions'].items():
        if key in by_id:
            if by_id[key] != row:
                raise ValueError('Conflicting native identity addition: ' + key)
        else:
            rows.append(deepcopy(row))
    return rows


def _member(package, name, data):
    info = ZipInfo(name, (1980, 1, 1, 0, 0, 0))
    info.external_attr = 0o100644 << 16
    package.writestr(info, data, ZIP_DEFLATED, compresslevel=9)


def _archive_originals(public, meta, payloads):
    """Keep the former mislabeled deliverable available outside active choices."""
    for record in meta['archivedOriginals']:
        data = checked(payloads[record['member']], record, record['file'])
        target = public / safe_path(record['file'])
        if target.exists():
            checked(target.read_bytes(), record, record['file'])
        else:
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data)
    (public / 'archive/20261130/receipt.json').write_bytes(dump({
        'release': RELEASE, 'records': meta['archivedOriginals'],
        'status': 'Original superseded native files and references; excluded from current sign choices.',
    }))


def apply_release(manifest, public):
    """Correct individual downloads, previews, the master, and the bundle together."""
    spec, meta, payloads = load()
    public = Path(public)
    if manifest.get('nativeIdentityCorrection') == RELEASE:
        for row in manifest['records']:
            checked((public / safe_path(row['file'])).read_bytes(), row, row['id'])
        checked((public / manifest['master']).read_bytes(), master_catalog.published(meta['master']['after']), 'corrected master')
        reference = meta['standardReference']
        checked((public / reference['file']).read_bytes(), reference['after'], 'corrected standards reference')
        _archive_originals(public, meta, payloads)
        return manifest
    result = deepcopy(manifest)
    by_id = {row['id']: row for row in result['records']}
    if len(by_id) != meta['expectedHydratedRecords'] or len(by_id) != len(result['records']):
        raise ValueError('Native identity hydration scope changed')
    # Validate every affected original before writing any corrected output.
    for key, patch in meta['patches'].items():
        row = by_id.get(key)
        if not row:
            raise ValueError('Missing hydrated native identity record: ' + key)
        for field, expected in patch['expectedHydrated'].items():
            if row.get(field) != expected:
                raise ValueError('Native identity hydration changed ' + key + ': ' + field)
        checked((public / safe_path(row['file'])).read_bytes(), row, key)
        _patch(row, patch)
    for key, row in meta['additions'].items():
        if key in by_id:
            raise ValueError('Native identity addition already exists: ' + key)
        result['records'].append(deepcopy(row))
        by_id[key] = result['records'][-1]
    files = [row['file'].casefold() for row in result['records']]
    names = [row['blockName'].casefold() for row in result['records']]
    if len(set(files)) != len(files) or len(set(names)) != len(names):
        raise ValueError('Native identity repair creates duplicate filenames or blocks')
    master = public / safe_path(result['master'])
    checked(master.read_bytes(), meta['master']['before'], 'original master')
    converted = subprocess.run(
        ['zstd', '-q', '-d', '-c', '--long=27', '--patch-from=' + str(master), '-'],
        input=payloads[meta['master']['patch']], capture_output=True, check=True, timeout=120,
    ).stdout
    checked(converted, meta['master']['after'], 'corrected master')
    if converted[:6] != b'AC1015':
        raise ValueError('Corrected master is not the verified R2000 DWG')
    converted = master_catalog.apply(converted)      # the sheet with every published sign block (master_catalog.py)
    outputs = {}
    reference = meta['standardReference']
    original_reference = result.get('standardReference', {})
    if original_reference.get('file') != reference['file'] or original_reference.get('sha256') != reference['before']['sha256']:
        raise ValueError('Original standards reference changed before native correction')
    reference_path = public / safe_path(reference['file'])
    checked(reference_path.read_bytes(), reference['before'], 'original standards reference')
    outputs[reference_path] = checked(payloads[reference['member']], reference['after'], 'corrected standards reference')
    result['standardReference'] = dict(file=reference['file'], **reference['after'])
    for key, fields in meta['files'].items():
        row = by_id[key]
        native = payloads[fields['dwg']]
        checked(native, row, key)
        if native[:6] != b'AC1015':
            raise ValueError('Corrected sign is not a verified R2000 DWG: ' + key)
        outputs[public / safe_path(row['file'])] = native
        preview = payloads[fields['preview']]
        checked(preview, {'bytes': row['previewBytes'], 'sha256': row['previewSha256']}, key + ' preview')
        outputs[public.parent.parent / safe_path(row['preview'].removeprefix('/'))] = preview
    # R6 is a metadata-only correction: its original bytes and preview stay intact.
    r6 = by_id['official-r6-1']
    checked((public / r6['file']).read_bytes(), r6, 'unchanged left R6-1')
    for path, data in outputs.items():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
    master.write_bytes(converted)
    master_catalog.write_subsets(converted, master.parent)   # federal and California masters
    _archive_originals(public, meta, payloads)
    result.update(masterBytes=len(converted), masterSha256=digest(converted), nativeIdentityCorrection=RELEASE)
    result.pop('bundleBytes', None)
    result.pop('bundleSha256', None)
    bundle = public / safe_path(result['bundle'])
    with ZipFile(bundle) as old:
        readme = old.read('README.txt') if 'README.txt' in old.namelist() else None
    pending = bundle.with_suffix('.native-identity.tmp')
    with ZipFile(pending, 'w') as packed:
        for row in sorted(result['records'], key=lambda value: value['file']):
            data = checked((public / safe_path(row['file'])).read_bytes(), row, row['id'])
            _member(packed, row['file'], data)
            if row.get('preview'):
                path = public.parent.parent / safe_path(row['preview'].removeprefix('/'))
                image = checked(path.read_bytes(), {'bytes': row['previewBytes'], 'sha256': row['previewSha256']}, row['id'] + ' preview')
                _member(packed, 'previews/' + path.name, image)
        reference = result.get('standardReference')
        if reference:
            _member(packed, reference['file'], checked((public / safe_path(reference['file'])).read_bytes(), reference, 'standards reference'))
        if readme is not None:
            _member(packed, 'README.txt', readme)
        _member(packed, 'manifest.json', dump(result))
    pending.replace(bundle)
    bundle_data = bundle.read_bytes()
    result.update(bundleBytes=len(bundle_data), bundleSha256=digest(bundle_data))
    (public / 'manifest.json').write_bytes(dump(result))
    return result


def apply_geometry(folder):
    """Supply the same corrected primitives to the browser's static legend writer."""
    _, meta, payloads = load()
    folder = Path(folder)
    path = folder / 'index.json'
    index = json.loads(path.read_text())
    records = index.get('records', index)
    for key, entry in meta['geometry'].items():
        prior = records.get(key)
        expected = meta['geometryBefore'].get(key)
        if prior:
            permitted = {entry['sha256']} | ({expected['sha256']} if expected else set())
            if prior.get('sha256') not in permitted:
                raise ValueError('Browser native geometry changed before correction: ' + key)
            checked((folder / (key + '.dxf.gz')).read_bytes(), prior, key + ' original geometry')
        elif expected:
            raise ValueError('Missing original browser native geometry: ' + key)
        data = checked(payloads['geometry/' + key + '.dxf.gz'], entry, key + ' corrected geometry')
        (folder / (key + '.dxf.gz')).write_bytes(data)
        records[key] = deepcopy(entry)
    path.write_text(json.dumps(index, ensure_ascii=False, separators=(',', ':')) + '\n')
