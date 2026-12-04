"""Expose the catalog's actual per-variant artwork, geometry and DWGs to BlockLab."""
import json
from hashlib import sha256
from pathlib import Path
from urllib.parse import quote, unquote, urlsplit

from plan_block_sources import SHAPES, SOURCES

DESIGN_KINDS = {'markings/cad': 'marking', 'signals/cad': 'signal'}


def read(path):
    return json.loads(path.read_text(encoding='utf-8'))


def asset(public, path, expected=None):
    path = Path(path)
    if path.is_absolute() or '..' in path.parts:
        raise ValueError(f'Invalid catalog asset path: {path}')
    digest = sha256((public / path).read_bytes()).hexdigest()
    if expected is not None and digest != expected:
        raise ValueError(f'Catalog checksum mismatch: {path}')
    return '/' + quote(path.as_posix()), digest


def record(public, *, key, kind, code, name, block_name, group, aliases, preview, dwg, dwg_sha,
           geometry, meta, units, page, variant='', **extra):
    dwg_url, digest = asset(public, dwg, dwg_sha)
    art_url, art_sha = asset(public, preview)
    geometry_url, geometry_sha = asset(public, geometry, meta['sha256'])
    bounds = meta['bounds']
    if (len(bounds) != 4 or bounds[0] > bounds[2] or bounds[1] > bounds[3]
            or bounds[:2] == bounds[2:] or units not in ('in', 'ft')):
        raise ValueError(f'Invalid geometry bounds or units for {key}: {bounds} {units}')
    return dict(id=key, kind=kind, code=code, blockName=block_name, name=name, group=group,
                aliases=aliases, preview=art_url, previewSha256=art_sha, dwg=dwg_url, sha256=digest,
                geometry=geometry_url, geometrySha256=geometry_sha, bounds=bounds, units=units,
                page=page, variant=variant, **extra)


def build(public=Path('public'), design_source=Path('data/reference/design-blocks.json')):
    data = public / 'data'
    sign_geometry = read(data / 'cad-sign-entities/index.json')
    sign_geometry = sign_geometry.get('records', sign_geometry)
    blocks = []
    for row in read(data / 'sign-block-options.json'):
        key, filename = row['id'], Path(row['file'])
        dwg = Path('downloads/sign-blocks') / filename
        if row.get('downloadUrl'):
            # The catalog may explicitly publish an alternate file for a corrected sign.
            target = urlsplit(row['downloadUrl'])
            if target.netloc or not target.path.startswith('/downloads/sign-blocks/'):
                raise ValueError(f'Invalid catalog DWG for {key}: {row["downloadUrl"]}')
            dwg = Path(unquote(target.path).lstrip('/'))
        blocks.append(record(public, key=key, kind='sign', code=row['code'], name=row['name'],
                             block_name=row['blockName'], group=filename.parts[1].replace('-', ' ').capitalize(),
                             aliases=row['aliases'], preview=unquote(row['preview'].lstrip('/')),
                             dwg=dwg, dwg_sha=row['sha256'], geometry=f'data/cad-sign-entities/{key}.dxf.gz',
                             meta=sign_geometry[key], units='in', page=row['signUrl'], variant=row['variant'],
                             width=row['width'], height=row['height'], sizeStatus=row['sizeStatus']))
    design_geometry = read(data / 'cad-block-entities/index.json')
    design_aliases = {}
    for group in SOURCES.values():
        for source, code, _, _ in group:
            design_aliases.setdefault(code, set()).add(source)
    for code, source, *_ in SHAPES:
        design_aliases.setdefault(code, set()).add(source)
    for route, collection in read(design_source).items():
        for row in collection['blocks']:
            key = row['code']
            meta = design_geometry[key]
            filename = Path(route) / row['file']
            preview = (Path('block-previews') / filename).with_suffix('.svg')
            if (meta['route'] != route or meta['file'] != filename.as_posix()
                    or meta['preview'] != preview.as_posix()):
                raise ValueError(f'Design geometry or preview belongs to a different catalog drawing: {key}')
            blocks.append(record(public, key=key, kind=DESIGN_KINDS[route], code=key, name=row['name'],
                                 block_name=key, group=row['group'],
                                 aliases=sorted(design_aliases.get(key, ())), preview=preview,
                                 dwg=Path('downloads') / filename, dwg_sha=None,
                                 geometry=f'data/cad-block-entities/{key}.dxf.gz', meta=meta,
                                 units=meta['units'], page=f'/{route}/#{quote(key.lower())}',
                                 variant=row.get('dynamic', '')))
    if len({b['id'] for b in blocks}) != len(blocks):
        raise ValueError('Catalog block IDs must uniquely identify sign, marking and signal variants')
    (data / 'blocklab-catalog.json').write_text(
        json.dumps({'blocks': blocks}, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
    return blocks


if __name__ == '__main__':
    build()
