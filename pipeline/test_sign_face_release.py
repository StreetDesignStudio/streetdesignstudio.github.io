"""Integrity and inventory gates for public drawings. Never awards engineering acceptance."""
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path
import re
import zipfile

root=Path('public/downloads/sign-faces')
release=json.loads((root/'manifest.json').read_text())
index=Path('public/js/sign-faces.json')
browser=json.loads(index.read_text())
for row in browser['faces']:
    assert row.pop('preview').startswith('iVBORw0KGgo')
assert release==browser and release['nativeVerified'] is False
assert release['units']=='inches' and release['base']==[0,0,0]
assert sha256(index.read_bytes()).hexdigest() in Path('public/js/issuer-drawings.js').read_text()
drawings=release['faces']+release['sheets']
assert len(drawings)==len({r['file'].lower() for r in drawings})
allowed={'HATCH','LWPOLYLINE','MTEXT'}
expected={'manifest.json',release['issuerFonts']['file']}
bundle=root/release['issuerFonts']['file']
assert sha256(bundle.read_bytes()).hexdigest()==release['issuerFonts']['sha256']
with zipfile.ZipFile(bundle) as z:
    fonts={n:sha256(z.read(n)).hexdigest() for n in z.namelist() if n.endswith('.ttf')}
assert len(fonts)==50
identities=set()
keys=set()
by_name={r['file']:r for r in release['faces']}
for row in drawings+[release['font']]:
    name=row['file']
    assert re.fullmatch(r'[a-zA-Z0-9.-]+\.(dwg|ttf)',name) and '..' not in name
    assert name not in expected
    expected.add(name)
    data=(root/name).read_bytes()
    assert len(data)==row['bytes'] and sha256(data).hexdigest()==row['sha256'],name
    if name.endswith('.ttf'):
        assert data.startswith(b'\x00\x01\x00\x00')
        continue
    assert data.startswith(b'AC1018') and row['spaces']==2
    assert {'HATCH','LWPOLYLINE'} <= row['entities'].keys() <= allowed
    if 'placements' in row:
        members=[f for f,x,y in row['placements']]
        assert len(members)==len(set(members))
        assert set(members)=={f for f,m in by_name.items() if any(b[0]==row['area'] for b in m['bindings'])}
        assert sum((Counter(by_name[f]['entities']) for f in members),Counter())==row['entities']
        continue
    assert row['face'] not in identities
    identities.add(row['face'])
    assert row['bindings'] and row['pdfSha256']
    if row['code']=='R1-1':
        assert row['entities']['MTEXT']==1 and row['cap']==int(row['size'].split('x')[0])/3
    elif row.get('legends'):
        assert not row['cap'] and row['entities']['MTEXT']==len(row['legends'])
        for run in row['legends']:
            assert run['file']=='SDS-SHS-'+run['style']+'.ttf' and fonts[run['file']]==run['sha256']
            assert run['height']>0 and run['value'] and run['series']
    else:
        assert not row['cap'] and 'MTEXT' not in row['entities']
    for area,issuer,code,size,source,page,date,rotation in row['bindings']:
        assert area in {'CA','WA','OR','CO','FL','AZ','ID','TX','UT','DC','FHWA'}
        assert source.startswith('https://') and page>0 and date and issuer
        key=(area,code,size,date)
        assert key not in keys,key
        keys.add(key)
        assert rotation in [0,90] and size=='x'.join(row['size'].split('x')[::-1 if rotation else 1])
# Shared standards have separate rules and no locally invented exceptions.
assert {b[0] for r in release['faces'] for b in r['bindings']}=={s['area'] for s in release['sheets']}
for area,codes,sizes in [('DC',['R1-1'],[30,36,48]),('CO',['W2-1','W2-2L','W2-2R'],[24,30,36,48])]:
    shared={(b[2],b[3]):r for r in release['faces'] for b in r['bindings'] if b[0]==area}
    assert set(shared)=={(code,f'{size}x{size}') for code in codes for size in sizes}
    assert all(row['bindings'][0][0]=='FHWA' for row in shared.values())
    assert release['sharedStandards'][area]['basis'].startswith('https://')
    assert all(re.fullmatch('[0-9a-f]{64}',x[2])for x in release['sharedStandards'][area]['sources'])
with zipfile.ZipFile(root/'sign-faces.zip') as archive:
    assert len(expected)==len(archive.namelist()) and expected==set(archive.namelist())
    assert all(archive.read(f)==(root/f).read_bytes() for f in expected)
assert expected|{'sign-faces.zip'}=={p.name for p in root.iterdir()}
print(len(drawings),'drawings,',len(keys),'issuer and size records. Native proof remains separate.')
