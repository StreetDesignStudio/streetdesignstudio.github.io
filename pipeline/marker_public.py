"""Check the actual downloadable bytes against the reviewed SDS marker release."""
from hashlib import sha256
import json


def check_public_markers(page, base, fetch, decode, screen):
    from marker_handoff import face_signature
    from marker_review import PANELS, inspect, check_turned
    from marker_sheets import inventory
    from marker_crosswalk import compare
    from stripe_review import cases, check_stripes

    root = base+'/downloads/sign-markers/'
    release = fetch(page, root+'manifest.json').json()
    records = release['drawings']
    panels = {code: values for _, _, code, *values in PANELS}
    stripes = dict(cases())
    designs = {**panels, **stripes}
    state = compare(designs)
    assert len(records) == 16 and len(designs) == 14
    assert set(records) == set(designs) | {'tx-markers','fhwa-markers'}
    assert len({info['sha256'] for info in records.values()}) == 16
    assert release['ownerAuthorized'] and not release['nativeVerified']
    assert release['rights']['source'].endswith('part1r1.pdf#page=33')
    assert len({records[k]['face'] for k in designs}) == len(designs)
    from pathlib import Path
    worker = Path('public/js/issuer-package.js').read_text(encoding='utf8')
    contours = json.loads(worker.split('const contours=',1)[1].split(';',1)[0])
    assert set(contours) == {records[k]['sha256'] for k in designs}
    originals = {}
    keys = {}
    total = 0
    for key in [*designs, 'fhwa-markers','tx-markers']:
        item = records[key]
        assert item['file'] == key+'.dwg' and item['path'] == '/downloads/sign-markers/'+key+'.dwg'
        raw = fetch(page, root+key+'.dwg').body()
        assert raw.startswith(b'AC1018') and len(raw) == item['bytes']
        assert sha256(raw).hexdigest() == item['sha256']
        assert not item['nativeVerified'] and item['redistribution']
        doc, _ = decode(page, raw)
        info = dict(id=key, sha256=item['sha256'])
        report = screen(doc, info, compact=True)
        assert tuple(report[2:5]) == (2,1,[0,0,0])
        assert report[5] == item['entities'] and not report[6] and not report[7]
        assert set(report[5]) == {'LWPOLYLINE','HATCH'} and not list(doc.paperspace())
        total += sum(report[5].values())
        if key in designs:
            if key in stripes:
                check_stripes(doc, report, *stripes[key])
                assert not item['comparison'] and 'txdot' not in item['citations']
            else:
                inspect(doc, report, *panels[key])
                assert item['comparison'] == state[key]
                if panels[key][0] == 6:
                    check_turned(doc)
            assert item['face'] == face_signature(doc)
            preview = contours[item['sha256']]
            assert preview['loops'] == measured_contours(doc), key
            assert preview['extent'] == max(item['panel']) * (0.75 if item['panel'][0] == 18 else 0.55)
            keys[item['face']] = key
            originals[key] = [dict(geometry=item['face'])]
        else:
            placements = item['placements']
            names = [keys[p['face']] for p in placements]
            expected = designs if key == 'fhwa-markers' else state
            assert len(names) == len(expected) and set(names) == set(expected)
            layout = [(k,*p['position'][:2],p['graphics']) for k,p in zip(names,placements,strict=True)]
            measured = inventory(doc,report,layout,originals)
            for original, part, name in zip(placements,measured,names,strict=True):
                assert all(original[k] == v for k,v in part.items())
                assert original['singleSha256'] == records[name]['sha256']
                issuer = 'federal' if key == 'fhwa-markers' else 'txdot'
                assert original['citation'] == records[name]['citations'][issuer]
        print('PUBLIC_MARKER_FILE',json.dumps(report))
    from io import BytesIO
    from zipfile import ZipFile
    with ZipFile(BytesIO(fetch(page, root+'markers.zip').body())) as bundle:
        assert len(bundle.namelist()) == len(set(bundle.namelist())) == 17
        assert json.loads(bundle.read('manifest.json')) == release
        for item in records.values():
            assert sha256(bundle.read(item['file'])).hexdigest() == item['sha256']
    assert total == 450
    print('PUBLIC_MARKERS_VERIFIED', len(records), 'DWG files,', total, 'graphics, native approval pending')

def measured_contours(doc):
    """Only complete, checked modelspace loops from the downloaded SDS files."""
    result = []
    for poly in list(doc.modelspace())[1::2]:
        assert poly.closed
        paint = ('#%06x' % poly.dxf.true_color if poly.dxf.hasattr('true_color')
                 else {1:'#ff0000',2:'#ffff00',255:'#ffffff'}[poly.dxf.color])
        result.append([paint, [[round(float(v), 9) for v in p] for p in poly.get_points('xyb')]])
    return result


def check_deployed_markers(page, fetch):
    """Read only the published public downloads. A network error is not a pass."""
    from pathlib import Path
    from zipfile import ZipFile
    from io import BytesIO
    root = 'https://streetdesignstudio.github.io/downloads/sign-markers/'
    local = Path('public/downloads/sign-markers')
    passed = []
    for name in ['manifest.json', 'markers.zip', *sorted(f.name for f in local.glob('*.dwg'))]:
        try:
            response = fetch(page, root+name)
        except Exception as error:
            print('PRODUCTION_MARKER_OPEN', name, type(error).__name__)
            continue
        payload = response.body()
        digest = sha256(payload).hexdigest()
        assert digest == sha256((local/name).read_bytes()).hexdigest(), name
        if name == 'markers.zip':
            with ZipFile(BytesIO(payload)) as bundle:
                assert len(set(bundle.namelist())) == len(bundle.namelist()) == 17
                for member in bundle.namelist():
                    assert '/' not in member and '\\' not in member
                    assert bundle.read(member) == (local/member).read_bytes()
        print('PRODUCTION_MARKER_HASH', name, digest, len(payload))
        passed.append(name)
    print('PRODUCTION_MARKER_FILES', len(passed), 'of 18', 'MATCH' if len(passed)==18 else 'INCOMPLETE')
