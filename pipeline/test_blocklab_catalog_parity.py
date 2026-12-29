"""Check every BlockLab record against the catalog sources, including its actual drawing.

Run against the built public/ tree before media_shards moves downloads into separate sites.
The browser regression exercises the same records through the editor.
"""
import argparse
import gzip
import hashlib
import json
import re
from collections import Counter
from pathlib import Path
from urllib.parse import unquote, urlsplit

if __package__:
    from .blocklab_legacy_assets import PROJECT_FAMILIES, RETIRED_FAMILIES
else:
    from blocklab_legacy_assets import PROJECT_FAMILIES, RETIRED_FAMILIES

ROOT = Path(__file__).resolve().parents[1]


def local_path(url, storage):
    """Translate catalog links back to the public tree, restricting shard aliases to their folders."""
    parsed = urlsplit(url)
    assert not parsed.netloc and not parsed.scheme and parsed.path.startswith('/'), f'Unexpected asset URL {url}'
    path = unquote(parsed.path).removeprefix('/')
    assert '..' not in Path(path).parts, f'Asset escapes the publishing directory: {url}'
    first, _, rest = path.partition('/')
    if first in storage:
        assert any(rest.startswith(prefix) for prefix in storage[first]), f'Wrong storage shard: {url}'
        return rest
    return path


def read(site, relative):
    return json.loads((site / relative).read_text())


def check_retired_routes(site):
    drawings = site / 'blocklab/dwg'
    for family in RETIRED_FAMILIES:
        for path in [drawings / (family + '.dwg'), drawings / 'previews' / (family + '.json')]:
            assert not path.exists(), f'Retired catalog alternative still published: {path}'
    sources = site / 'blocklab/project-sources'
    families = read(sources, 'index.json')['families']
    assert {row['id'] for row in families} == set(PROJECT_FAMILIES)
    for row in families:
        codes = row['codes']
        bundle = read(sources, row['id'] + '.json')
        assert len(set(codes)) == len(codes) and set(codes) == bundle['items'].keys(), row['id']
        if row['id'] == 'DYNBLK-DRV-DETECTORS':
            assert '6-X24-BUS-LOOP' in codes and '6-LOOP' not in codes, 'Original and remapped project references mixed'


def expected_artifacts(site):
    sign_geometry = read(site, 'data/cad-sign-entities/index.json')
    sign_geometry = sign_geometry.get('records', sign_geometry)
    for row in read(site, 'data/sign-block-options.json'):
        identity = row['id']
        expected = {
            'kind': 'sign',
            'code': row['code'], 'name': row['name'], 'units': 'in',
            'blockName': row['blockName'], 'aliases': row['aliases'], 'page': row['signUrl'],
            'width': row['width'], 'height': row['height'], 'variant': row['variant'], 'sizeStatus': row['sizeStatus'],
            'dwg': row.get('downloadUrl') or '/downloads/sign-blocks/' + row['file'],
            'preview': row['preview'],
            'geometry': '/data/cad-sign-entities/' + identity + '.dxf.gz',
            'geometrySha256': sign_geometry[identity]['sha256'],
            'bounds': sign_geometry[identity]['bounds'],
            'sha256': row['sha256'],
        }
        yield identity, expected
    design = read(site, 'data/cad-block-entities/index.json')
    for code, row in design.items():
        kind = {'markings/cad': 'marking', 'signals/cad': 'signal'}[row['route']]
        yield code, {
            'kind': kind, 'code': code, 'blockName': code, 'name': row['name'],
            'units': row['units'], 'group': row['group'],
            'dwg': '/downloads/' + row['file'],
            'preview': '/' + row['preview'],
            'geometry': '/data/cad-block-entities/' + code + '.dxf.gz',
            'geometrySha256': row['sha256'],
            'bounds': row['bounds'],
        }


def sign_candidate_digest(payload, row):
    """Exact companion equality screen. Never approves reuse or normalized equivalence."""
    pairs = gzip.decompress(payload).splitlines()
    if not pairs or len(pairs) % 2:
        return None
    # Preserve units, size, coordinates, layer, colors, text, style names, draw
    # order, widths and all boundary data. Strip entity identity only. Do not
    # round dimensions or change MTEXT whitespace. Exclude unsupported streams.
    stream = hashlib.sha256()
    stream.update(json.dumps([row['units'], row['width'], row['height'], row['bounds']],
                              sort_keys=True, separators=(',', ':')).encode())
    entity = None
    seen = False
    for key, value in zip(pairs[::2], pairs[1::2]):
        code = key.strip()
        if not code.isdigit():
            return None
        code = int(code)
        if code == 0:
            entity = value.strip()
            if entity not in {b'LWPOLYLINE', b'HATCH', b'MTEXT', b'POLYLINE',
                              b'VERTEX', b'SEQEND', b'LINE', b'SPLINE',
                              b'SECTION', b'ENDSEC', b'EOF'}:
                return None
            if entity not in {b'SECTION', b'ENDSEC', b'EOF'}:
                seen = True
        if entity is None:
            return None
        if code in {5, 330, 999}:
            continue
        stream.update(str(code).encode() + b'\n' + value + b'\n')
    return stream.hexdigest() if seen else None


def report_sign_candidates(groups):
    for kind, index in groups.items():
        matches = [rows for rows in index.values() if len(rows) > 1]
        print('SIGN-CANDIDATE-TOTAL', json.dumps(dict(kind=kind, groups=len(matches),
              records=sum(map(len, matches)), screened=sum(map(len, index.values())))))
        for digest, rows in index.items():
            if len(rows) > 1:
                print('SIGN-CANDIDATE', json.dumps([kind, digest, rows]))


def companion_screen(payload):
    """Flag conflicts in flat catalog entity streams. This cannot clear native DWGs."""
    raw = gzip.decompress(payload).decode('utf-8', errors='replace').splitlines()
    counts, flags, styles = Counter(), Counter(), Counter()
    if len(raw) % 2:
        flags['unpaired DXF group'] += 1
    current, attrs = '', {}
    structural = {'SECTION', 'ENDSEC', 'BLOCK', 'ENDBLK', 'SEQEND', 'VERTEX', 'EOF'}

    def finish():
        if not current or current in structural:
            return
        counts[current] += 1
        if current not in {'LWPOLYLINE', 'POLYLINE', 'HATCH', 'MTEXT'}:
            flags['type ' + current] += 1
        if attrs.get('8', ['0'])[0] != '0':
            flags['nonzero layer'] += 1
        if current in {'LWPOLYLINE', 'POLYLINE'}:
            if not int(attrs.get('70', ['0'])[0]) & 1:
                flags['open polyline'] += 1
        if current == 'HATCH':
            loops = attrs.get('92', [])
            if not loops or any(not int(v) & 2 for v in loops):
                flags['missing or nonpolyline hatch path'] += 1
            if len(attrs.get('73', [])) != len(loops) or any(v != '1' for v in attrs.get('73', [])):
                flags['unconfirmed hatch closure'] += 1
        if current == 'MTEXT':
            styles[attrs.get('7', ['STANDARD'])[0]] += 1

    try:
        for group, value in zip(raw[::2], raw[1::2]):
            group = str(int(group))
            if group == '0':
                finish()
                current, attrs = value.strip().upper(), {}
            else:
                attrs.setdefault(group, []).append(value.strip())
        finish()
    except ValueError:
        flags['malformed group'] += 1
    if not counts:
        flags['empty entity stream'] += 1
    return counts, flags, styles


def verify(site, published=False):
    storage = json.loads((ROOT / 'data/reference/storage.json').read_text())['shards']
    check_retired_routes(site)
    records = read(site, 'data/blocklab-catalog.json')['blocks']
    by_id = {r['id']: r for r in records}
    assert len(by_id) == len(records), 'BlockLab merged two distinct catalog block identities'
    expected_records = list(expected_artifacts(site))
    expected_ids = {identity for identity, _ in expected_records}
    assert len(expected_records) == len(expected_ids), 'Ambiguous identities in the original catalogs'
    assert by_id.keys() == expected_ids, (
        f'Missing catalog IDs: {sorted(expected_ids - by_id.keys())[:10]}; '
        f'unregistered BlockLab IDs: {sorted(by_id.keys() - expected_ids)[:10]}'
    )
    hold_register = read(site, 'js/sign-companion-holds.json')
    expected_holds = {identity: (sha, flags) for identity, sha, flags in hold_register['holds']}
    assert len(expected_holds) == len(hold_register['holds']), 'Duplicate companion hold identity'
    actual_holds = {}
    candidates = {'catalog-dwg-hash': {}, 'ordered-companion': {}}
    companions = conflicts = 0
    types, findings, text_styles = Counter(), Counter(), Counter()
    offloaded = 0
    for identity, expected in expected_records:
        actual = by_id[identity]
        for key, want in expected.items():
            got = actual[key]
            if key in {'dwg', 'geometry', 'preview'}:
                got, want = local_path(got, storage), local_path(want, storage)
            assert got == want, f'{identity}: {key} differs from its catalog source: {got!r} vs {want!r}'
        for key, digest in [('geometry', 'geometrySha256'), ('preview', 'previewSha256'), ('dwg', 'sha256')]:
            relative = local_path(actual[key], storage)
            file = site / relative
            assert re.fullmatch('[a-f0-9]{64}', actual[digest]), f'{identity}: invalid {key} digest'
            if published and not file.exists():
                # A deployment omits storage-shard files, but its links must actually address that shard.
                shard_path = urlsplit(actual[key]).path.lstrip('/').split('/', 1)
                if len(shard_path) == 2 and shard_path[0] in storage:
                    offloaded += 1
                    continue
            payload = file.read_bytes()
            if key == 'dwg':
                assert payload.startswith(b'AC10'), f'{identity}: download is not a DWG'
            assert hashlib.sha256(payload).hexdigest() == actual[digest], f'{identity}: {key} hash differs'
            if key == 'geometry' and actual['kind'] == 'sign':
                entities, flags, styles = companion_screen(payload)
                companions += 1
                record = [identity, actual['code'], actual['width'], actual['height']]
                candidates['catalog-dwg-hash'].setdefault(actual['sha256'], []).append(record)
                signature = sign_candidate_digest(payload, actual)
                if signature:
                    candidates['ordered-companion'].setdefault(signature, []).append(record)
                types.update(entities)
                findings.update(flags)
                text_styles.update(styles)
                conflicts += bool(flags)
                if flags:
                    actual_holds[identity] = (actual['sha256'], dict(flags))
                    print('SIGN-HOLD', json.dumps([identity, actual['sha256'], flags], sort_keys=True))
        if identity == 'SV-IRRIGATION-CONTROL-VALVE':
            content = gzip.decompress((site / local_path(actual['geometry'], storage)).read_bytes()).decode().splitlines()
            entity_types = [v.strip() for k, v in zip(content[::2], content[1::2]) if int(k) == 0]
            groups = []
            for entity in entity_types:
                if entity == 'POLYLINE':
                    groups.append([])
                elif entity in ('VERTEX', 'SEQEND'):
                    groups[-1].append(entity)
            assert groups == [['VERTEX', 'VERTEX', 'SEQEND'], ['VERTEX', 'VERTEX', 'VERTEX', 'SEQEND']], (
                f'{identity}: CAD polylines lost child vertices or their end marker'
            )
    report_sign_candidates(candidates)
    print('SIGN-SCREEN', json.dumps(dict(dxfCompanions=companions, flagged=conflicts, entities=types,
                                         flags=findings, mtextStyles=text_styles, nativeChecks=0,
                                         verifiedFonts=0), sort_keys=True))
    delta = sorted(k for k in set(expected_holds) | set(actual_holds)
                   if expected_holds.get(k) != actual_holds.get(k))
    assert not delta, f'Companion hold register differs from the catalog: {delta[:15]}'
    assert companions == sum(r['kind'] == 'sign' for r in records), 'Missing sign geometry companions'
    summary = hold_register['summary']
    assert summary == dict(dxfCompanions=companions, flagged=conflicts, entities=types,
                           flags=findings, mtextStyles=text_styles, nativeChecks=0, verifiedFonts=0), (
        'Reconcile the sign companion totals before release')
    print('Verified registry and local asset hashes:', dict(Counter(r['kind'] for r in records)),
          f'({offloaded} files published separately on declared media shards)')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--site-root', type=Path, default=ROOT / 'public')
    parser.add_argument('--published', action='store_true',
                        help='Check rewritten shard links and metadata for offloaded files absent from this site')
    args = parser.parse_args()
    verify(args.site_root, args.published)
