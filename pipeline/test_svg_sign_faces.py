"""Standard and plan legend sign faces drawn from the FHWA chart vectors stay exact.

A face built by svg_sign_faces.py holds only hatch edge paths (lines and cubic B-splines) and edge
lines or splines; a traced face holds polyline rings. Standard library only, so it runs before a build.
"""
import gzip
import json
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PLAN_FACES = ('plan-face-sign-54', 'plan-face-sign-161', 'plan-face-sign-113', 'plan-face-sign-74',
              'plan-face-sign-164')
MIN_STANDARD = 441          # standard faces whose chart paint order reads as fills and islands


def pairs(text):
    rows = text.split('\n')
    return [(rows[i].strip(), rows[i + 1].strip()) for i in range(0, len(rows) - 1, 2)]


def kind(text):
    """'vector', 'traced' or 'mixed' for one browser geometry fragment."""
    polyline = edge = 0
    entity = None
    for code, value in pairs(text):
        if code == '0':
            entity = value
        elif entity == 'HATCH' and code == '92':
            if int(value) & 2:
                polyline += 1
            else:
                edge += 1
    if polyline and edge:
        return 'mixed'
    return 'traced' if polyline else 'vector'


def splines(text):
    return sum(1 for code, value in pairs(text) if code == '72' and value == '4')


def check_pack(path, ids=None):
    with zipfile.ZipFile(ROOT / path) as z:
        records = {r['id']: r for r in json.loads(z.read('records.json'))}
        geometry = json.loads(z.read('geometry.json'))
        found = {}
        for key in ids or records:
            text = gzip.decompress(z.read('geometry/' + key + '.dxf.gz')).decode()
            found[key] = kind(text)
            if found[key] == 'vector':
                x0, y0, x1, y1 = geometry[key]['bounds']
                rec = records[key]
                assert abs((x1 - x0) - rec['width']) < 1e-6 and abs((y1 - y0) - rec['height']) < 1e-6, key
                assert splines(text) or 'LINE' in text, key
                assert z.read(rec['preview'][1:])[:4] == b'RIFF', key
    return found


def main():
    plan = check_pack('data/reference/plan-face-blocks.zip', PLAN_FACES)
    assert all(v == 'vector' for v in plan.values()), plan
    standard = check_pack('data/reference/additional-sign-blocks.zip')
    count = sum(v == 'vector' for v in standard.values())
    assert count >= MIN_STANDARD, count
    assert not any(v == 'mixed' for v in standard.values())
    with zipfile.ZipFile(ROOT / 'data/reference/plan-face-blocks.zip') as z:
        text = gzip.decompress(z.read('geometry/plan-face-sign-54.dxf.gz')).decode()
    assert splines(text) >= 20, 'R10-23 lost its curves'
    print(f'PASS: {len(plan)} plan legend faces and {count} of {len(standard)} standard faces drawn from chart vectors')


if __name__ == '__main__':
    main()
