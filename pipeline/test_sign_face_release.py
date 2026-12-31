"""Integrity and inventory gates for public drawings. Never awards engineering acceptance."""
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path
import re
import struct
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
    # Some CAD engines use hhea when a fixed run has no A. Preserve the
    # published cap height even for ON, TURNS, LEFT and other short words.
    for name in fonts:
        content=z.read(name)
        tables={}
        for i in range(struct.unpack_from('>H',content,4)[0]):
            tag,_,offset,length=struct.unpack_from('>4sIII',content,12+16*i)
            tables[tag]=content[offset:offset+length]
        assert struct.unpack_from('>hh',tables[b'hhea'],4)==(8000,0)
        assert struct.unpack_from('>h',tables[b'OS/2'],88)[0]==8000
        assert struct.unpack_from('>H',tables[b'head'],18)[0]==8000
        y_min=struct.unpack_from('>h',tables[b'head'],38)[0]
        y_max=struct.unpack_from('>h',tables[b'head'],42)[0]
        ascent,descent=struct.unpack_from('>HH',tables[b'OS/2'],74)
        assert ascent>=y_max and descent>=-y_min
assert len(fonts)==156
assert set(fonts)=={run['file'] for m in release['faces'] for run in m.get('legends',[])}
wa=[m for m in release['faces'] if m.get('lineGapIn') and m['bindings'][0][0]=='WA']
assert len(wa)==34 and len({m['code'] for m in wa})==17
for m in wa:
    assert m['size'] in {'36x36','48x48'} and m['drawingDate']=='2025-11'
    assert m['lineGapIn']>0 and m['source'].endswith('/M55-05/SeriesW.pdf')
    assert all(run['series'] in ('C','D') for run in m['legends'])
    assert bool(m.get('note'))==(m['borderClearanceIn']<=0)
assert [m['file'] for m in wa if m.get('note')]==['WA-W3-401-36x36.dwg']
wa_sheet=next(s for s in release['sheets'] if s['area']=='WA')
assert len(wa_sheet['placements'])==56 and 'W3-401' in wa_sheet['notice']
co,=[m for m in release['faces'] if m['bindings'][0][0]=='CO']
assert co['code']=='W20-50_CO' and co['size']=='48x48' and co['drawingDate']=='2026-01-18'
assert co['book'].endswith('colorado-standard-highway-signs#page=84')
assert co['source'].endswith('construction/w20-50/pdf') and co['page']==1
assert co['sgn'].endswith('construction/w20-50/sgn')
assert (co['radius'],co['inset'],co['border'],co['lineGapIn'])==(3,.75,1.25,5.5)
assert [(g['value'],g['height'],g['series']) for g in co['legends']]==[('SWEEPING',7,'C'),('OPERATION',7,'C')]
for g in co['legends']:
    assert len(g['value'])==len(g['printedLefts'])==len(g['sourceLefts'])
    assert all(abs(x-y)<.07 for x,y in zip(g['printedLefts'],g['sourceLefts']))
assert 'SWEEPING' in co['note']
assert len(next(s for s in release['sheets'] if s['area']=='CO')['placements'])==17
for m in release['faces']:
    if m['code']=='R1-1' and m['bindings'][0][0]=='FHWA' and m['size'] in ('18x18','30x30','36x36','48x48'):
        assert 'ODA plot' in m['note']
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
    shared={(b[2],b[3]):r for r in release['faces'] for b in r['bindings'] if b[0]==area and r['bindings'][0][0]=='FHWA' and '|'.join([area,b[2],b[3]]) not in release['bindingEvidence']}
    assert set(shared)=={(code,f'{size}x{size}') for code in codes for size in sizes}
    assert all(row['bindings'][0][0]=='FHWA' for row in shared.values())
    assert release['sharedStandards'][area]['basis'].startswith('https://')
    assert all(re.fullmatch('[0-9a-f]{64}',x[2])for x in release['sharedStandards'][area]['sources'])
# A designation on an adoption table cannot silently claim an exception or a different size.
evidence=release['bindingEvidence']
assert len(evidence)==1368
assert set(evidence)=={'|'.join([b[0],b[2],b[3]])for r in release['faces']for b in r['bindings']
                      if '|'.join([b[0],b[2],b[3]])in evidence}
for key,proof in evidence.items():
    area,code,size=key.split('|')
    original=by_name[proof['file']]
    assert original['bindings'][0][0]=='FHWA' and original['size']==size and original['code']==code
    bound,=[b for b in original['bindings'] if b[0]==area]
    sources=release['sourceIndex']
    assert bound[4]==sources[proof['book']][0] and bound[5]==proof['page']
    assert proof['scope'] and all(re.fullmatch('[0-9a-f]{64}',sources[k][1])for k in [proof['book'],*proof['references']])
    if 'columns' in proof:
        assert len(proof['cells'])==6 and proof['columns']
        assert all(proof['cells'][i].rstrip('*')==size for i in proof['columns'])
        if area=='DC':
            assert max(proof['columns'])<2 and code not in ('W11-2','S1-1')
    elif area=='TX':
        assert proof['paths']>0 and re.fullmatch('[a-f0-9]{64}',proof['match'])
    elif area=='WA':
        assert proof['height']>0
assert len({r['sha256']for r in release['faces'] if r['code']=='W2-4'and r['size']=='18x18'})==3
assert all(not any(b[0]=='OR' for b in r['bindings'])for r in release['faces'] if r['code']=='R1-1')
with zipfile.ZipFile(root/'sign-faces.zip') as archive:
    assert len(expected)==len(archive.namelist()) and expected==set(archive.namelist())
    assert all(archive.read(f)==(root/f).read_bytes() for f in expected)
assert expected|{'sign-faces.zip'}=={p.name for p in root.iterdir()}
print(len(drawings),'drawings,',len(keys),'issuer and size records. Native proof remains separate.')

# Host results are immutable observations. Never infer insertion/plot approval.
host=json.loads(Path('data/phase123/oda-reopen.json').read_text())
assert host['nativeVerified'] is False and host['open']
assert set(host['files'])=={r['file']for r in drawings}
for item in drawings:
    hashes=host['files'][item['file']]
    assert hashes[0]==item['sha256'] and len(set(hashes[:3]))==3
    assert all(re.fullmatch('[0-9a-f]{64}',v)for v in hashes[:5])
    assert hashes[5]>0

# Preserve input-specific observations. A successful insertion cannot certify fonts.
compat = json.loads(Path('data/phase123/native-compatibility.json').read_bytes())
assert compat['nativeVerified'] is False and compat['limitations']
assert set(compat['files']) == {m['file'] for m in drawings}
for m in drawings:
    row = compat['files'][m['file']]
    assert row[0] == m['sha256'] and row[1] == row[2] == sum(m['entities'].values())
    assert row[3:6] == [m['entities'].get(k, 0) for k in ('LWPOLYLINE', 'HATCH', 'MTEXT')]
    assert len(row[6]) == 4 and row[7] >= 0
    if row[5]:
        assert row[8] and 'Unverified text metrics' in row[9]
    if row[7] > .001:
        assert 'Host extents differ' in row[9]
    assert re.fullmatch('[0-9a-f]{64}', row[10])


def verify_area_indexes():
    """Check every hosted ZIP against its catalog. Source entries cannot count as drawings."""
    import csv
    import io

    areas = {'CA', 'WA', 'OR', 'CO', 'FL', 'AZ', 'ID', 'TX', 'UT', 'DC'}
    downloads = root.parent / 'sign-index'
    assert {p.stem for p in downloads.glob('*.zip')} == areas | {'FHWA'}
    script = Path('public/js/issuer-drawings.js').read_text()
    flags = json.loads(re.search(r'const nativeReview = (\{.*?\});', script)[1])
    expected = {}
    totals = Counter()
    guide = json.loads(Path('public/js/standards-pages.json').read_bytes())
    for sheet in release['sheets']:
        area = sheet['area']
        with zipfile.ZipFile(downloads / (area + '.zip')) as archive:
            def read_csv(name):
                return list(csv.DictReader(io.StringIO(archive.read(name + '.csv').decode('utf-8-sig'))))

            assert archive.testzip() is None
            native = read_csv('Native')
            drawings = read_csv('Drawings')
            records = {f['file']: f for f in release['faces'] if any(b[0] == area for b in f['bindings'])}
            assert set(records) == {r['Canonical drawing'] for r in drawings}
            assert len(drawings) == sum(b[0] == area for f in records.values() for b in f['bindings'])
            for row in drawings:
                item = records[row['Canonical drawing']]
                assert row['Area'] == area and row['File SHA256'] == item['sha256']
                assert row['DWG'] == 'https://streetdesignstudio.github.io/downloads/sign-faces/' + item['file']
            records[sheet['file']] = sheet
            assert {n['File'] for n in native} == set(records) and len(native) == len(records)
            for row in native:
                h = row['SHA256']
                assert h == records[row['File']]['sha256'] and row['Engineering review'] == 'Open'
                risk = int(float(row['Extents delta in']) > .001) + 2 * int(int(row['Cap height differences above 1%']) > 0)
                if risk:
                    expected[h] = risk
            if area == 'FHWA':
                assert len(drawings) == 522
                continue
            pages = read_csv('Guidance')
            assert Counter(p['Document SHA256'] for p in pages) == Counter({
                p['sha256']: p['pages'] for p in guide if p['area'] == area
            })
            assert all(p['Jurisdiction'] == area for p in pages)
            for key in ('Inventory', 'Sign-pages'):
                rows = read_csv(key)
                assert rows and all(row['Area'] == area for row in rows)
                totals[key] += len(rows)
            totals['Drawings'] += len(drawings)
            totals['Guidance'] += len(pages)
    assert flags == expected and len(flags) == 66
    assert totals == {'Inventory': 5481, 'Sign-pages': 13729, 'Guidance': 13182, 'Drawings': 1506}


verify_area_indexes()
