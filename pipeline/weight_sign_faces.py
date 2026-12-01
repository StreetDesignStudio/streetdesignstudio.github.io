"""Verified California weight-sign faces, shared by previews and native downloads.

The agency's W20 specification link currently opens a Type R marker sheet. The
manual figure also loses the W20/W20A lettering when rasterized. These two faces
therefore use the intact, labeled panels on Caltrans's published sign chart.
"""
from functools import lru_cache
from hashlib import sha256
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SPEC = ROOT / 'data/reference/weight-sign-faces.json'


@lru_cache(maxsize=1)
def records():
    return json.loads(SPEC.read_text())['records']


def payload(record, kind):
    item = record[kind]
    data = (ROOT / item['file']).read_bytes()
    if len(data) != item['bytes'] or sha256(data).hexdigest() != item['sha256']:
        raise ValueError('Weight sign asset checksum differs: ' + item['file'])
    return data


def apply_cell(rec):
    item = records().get(rec['id'])
    if item is None:
        return None
    if rec['code'] != item['code'] or rec['blockName'] != item['code']:
        raise ValueError('Weight sign designation differs: ' + rec['id'])
    data = payload(item, 'cell')
    rec.update(width=item['width'], height=item['height'], bytes=len(data),
               sha256=sha256(data).hexdigest(), format='table cell',
               cell=[1.025, 1.2], insertionPoint='lower-left cell corner',
               codeText='MTEXT ROMANS', artworkSource=item['source'],
               downloadUrl='/downloads/sign-blocks/individual/temporary-traffic-control/' + item['code'] + '.dwg')
    if 'sizeLabel' in rec:
        rec['sizeLabel'] = f"{item['width']:g} × {item['height']:g} in"
    return data


def preview(rec, original):
    item = records().get(rec['id'])
    return payload(item, 'preview') if item else original


def check_asset(path):
    """An outlined panel or a differently labeled marker is not a weight face."""
    path = Path(path)
    for key, item in records().items():
        for kind in ('face', 'preview'):
            expected = item[kind]
            name = Path(expected['file']).name if kind == 'face' else key + '.webp'
            if path.name != name:
                continue
            data = path.read_bytes()
            if len(data) != expected['bytes'] or sha256(data).hexdigest() != expected['sha256']:
                raise ValueError('Weight sign must include the verified legend and vehicle figures: ' + key)


def apply_geometry(folder):
    folder = Path(folder)
    path = folder / 'index.json'
    index = json.loads(path.read_text())
    entries = index.get('records', index)
    for key, item in records().items():
        if key not in entries:
            raise ValueError('Weight sign geometry missing: ' + key)
        entries[key].update(item['geometryRecord'])
        (folder / (key + '.dxf.gz')).write_bytes(payload(item, 'geometry'))
    path.write_text(json.dumps(index, separators=(',', ':')))
