"""Check the exact editor font bundle and every issued legend binding in CI."""
import hashlib
import json
from pathlib import Path
import re
import struct
import zipfile

root = Path(__file__).resolve().parents[1]/'public'
folder = root/'downloads/sign-fonts'
faces = json.loads((root/'js/sign-official.json').read_text())['templates']
editor = (root/'js/sign-editor.js').read_text()
words = json.loads(re.search(r'const fixedWords=(.*);\n', editor)[1])
metrics = json.loads((folder/'metrics.json').read_text())
series = set(json.loads((root/'js/sign-alphabets.json').read_text())['series'])
expected = set(series)
assert 'data-contours' not in editor and 'SDS-SHS-fonts.zip' in editor
assert set(words) <= {face['code'] for face in faces}
for face in faces:
    for slot in face['slots']:
        track = round(slot['track']*10000)
        space = slot.get('space')
        name = slot['series']
        if slot.get('spacingMode') == 'ladot45':
            name = 'B45'
        elif track != 10000 or space:
            name += 'T'+str(track)+('S'+str(space) if space else '')
        assert metrics[name]['series'] == slot['series']
        expected.add(name)
    removed = set()
    for run in words.get(face['code'], []):
        name = run['style']
        assert metrics[name]['letters'] == run['value']
        assert run['height'] > 0
        expected.add(name)
        for i in range(run['first'],run['first']+len(run['value'])):
            assert i not in removed and face['art'][i]['loops']
            removed.add(i)
assert len(words) == 23 and expected == set(metrics)
with zipfile.ZipFile(folder/'SDS-SHS-fonts.zip') as archive:
    assert len(archive.namelist()) == len(expected)+1
    assert archive.testzip() is None and 'README.txt' in archive.namelist()
    for style, record in metrics.items():
        path = 'SDS-SHS-'+style+'.ttf'
        assert path == record['file']
        data = archive.read(path)
        assert hashlib.sha256(data).hexdigest() == record['sha256']
        version, count = struct.unpack_from('>IH',data)
        assert version == 65536
        tables = {}
        for i in range(count):
            key, _, offset, length = struct.unpack_from('>4sIII',data,12+i*16)
            assert offset+length <= len(data)
            tables[key] = data[offset:offset+length]
        assert {b'cmap', b'hmtx', b'glyf', b'name', b'head', b'OS/2'} <= set(tables)
        assert ('SDS SHS '+style).encode('utf-16be') in tables[b'name']
        assert struct.unpack_from('>H',tables[b'head'],18)[0] == struct.unpack_from('>h',tables[b'OS/2'],88)[0] == 8000
        if record.get('letters'):
            assert struct.unpack_from('>hh',tables[b'hhea'],4)==(8000,0)
        if record.get('kerningIn'):
            assert b'kern' in tables
print('PASS',len(metrics),'sign fonts,',len(words),'fixed-legend templates,',len(faces),'editor plates')
