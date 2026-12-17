"""Check original City of Bellevue files and C.3 archive members offline.

python pipeline/check_west_pairs.py BELLEVUE_DIR GUIDE.pdf SAN_MATEO.zip CONTRA_COSTA.zip
Use sheet-code.dwg and sheet-code.pdf in BELLEVUE_DIR. This test verifies
identity with the reviewed revisions, not native host placement or geometry.
"""
import hashlib
import io
import json
import sys
import zipfile
from pathlib import Path


def verify(data, digest, size, signature):
    if (len(data) != size or not data.startswith(signature.encode('ascii'))
            or hashlib.sha256(data).hexdigest() != digest):
        raise ValueError('File identity mismatch for ' + digest)


def check(folder, guide, smc, ccc):
    rows = json.loads(Path('public/js/west-index.json').read_text(encoding='utf-8'))
    city = [r for r in rows if r['agency'] == 'City of Bellevue']
    seen = set()
    for r in city:
        c, code = r['cad'], r['code']
        if code in {'SL-121-1', 'BR-160-1', 'SG-160-1', 'CW-110-1'}:
            raise ValueError('Reconcile the missing or wrong companion before including ' + code)
        verify((Path(folder) / (code + '.dwg')).read_bytes(), c['sha256'], c['bytes'], c['version'])
        verify((Path(folder) / (code + '.pdf')).read_bytes(), r['sheetHash'], r['sheetBytes'], '%PDF-')
        seen.update([c['sha256'], r['sheetHash']])
    if len(city) != 149 or len(seen) != 298:
        raise ValueError('Expected 149 unique reviewed pairs')
    verify(Path(guide).read_bytes(), '7ccbded7e3f491333fe486d5fa08632aa4c9c9dd4e7d1b7c829fdd1ef4a60b21',
           37425593, '%PDF-')
    pages, members = set(), set()
    modified = {'GEN 0.1*', 'BP 3.1*', 'BP 3.2*', 'BP 4.1*', 'BP 4.5*'}
    for r in rows:
        if not r.get('members') or r['code'] not in ('SMC GI', 'CCCWP GI'):
            continue
        c = r['cad']
        changes = r['code'] == 'CCCWP GI'
        data = Path(ccc if changes else smc).read_bytes()
        verify(data, c['sha256'], c['bytes'], 'PK')
        outer = zipfile.ZipFile(io.BytesIO(data))
        if outer.testzip():
            raise ValueError('Outer archive CRC failed')
        for entry in r['members']:
            if changes != (entry['code'] in modified):
                raise ValueError('Check the local revision of ' + entry['code'])
            source = outer
            for name in entry['member'][:-1]:
                source = zipfile.ZipFile(io.BytesIO(source.read(name)))
                if source.testzip():
                    raise ValueError('Inner archive CRC failed for ' + name)
            original = source.read(entry['member'][-1])
            verify(original, entry['sha256'], entry['bytes'], entry['version'])
            if entry['page'] in pages or entry['sha256'] in members:
                raise ValueError('Duplicate assignment for ' + entry['code'])
            pages.add(entry['page'])
            members.add(entry['sha256'])
    if pages != set(range(197, 309)):
        raise ValueError('Missing or invalid C.3 sheet pages')
    print('PASS 149 original DWG and PDF pairs, 112 extracted DWGs, 2 source ZIPs and guide')


if __name__ == '__main__':
    check(*sys.argv[1:])
