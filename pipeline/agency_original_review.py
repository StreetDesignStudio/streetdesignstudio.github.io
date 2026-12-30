"""Compare selected issuer DWGs to original ZIP members in local Chrome."""
from concurrent.futures import ThreadPoolExecutor
import hashlib
import io
import json
from pathlib import Path
import tempfile
from urllib.parse import urlsplit
from urllib.request import urlopen
import zipfile


def digest(data):
    return hashlib.sha256(data).hexdigest()


def retrieve(rec):
    uri = urlsplit(rec['cad']['url'])
    assert uri.scheme == 'https' and uri.hostname in {
        'orcity.org', 'wsdot.wa.gov', 'cccleanwater.org', 'www.sherwoodoregon.gov'}
    try:
        with urlopen(uri.geturl(), timeout=22) as stream:
            raw = stream.read(rec['cad']['bytes'] + 1)
    except OSError as exc:
        return type(exc).__name__
    if digest(raw) != rec['cad']['sha256']:
        return 'changed or inaccessible agency response'
    return raw


def verify_original_drawings(browser, base, decode_dwg, screen_entities):
    assert urlsplit(base).hostname in {'localhost', '127.0.0.1', '::1'}
    tab = browser.new_page(accept_downloads=True, viewport={'width': 390, 'height': 844})
    try:
        tab.goto(base+'/engineering/?check=OR04', wait_until='domcontentloaded')
        tab.wait_for_function('!!window.SDSIssuerFiles && !!window.SDSProjectSources')
        cases = [['WA', 'G-25.10-05'], ['WA', 'G-22.10-04'], ['OR', 'OC500'],
                 ['CA', 'CCCWP GI'], ['OR', 'S-3']]
        rows = tab.evaluate("""async cases=>{
          const result=[];
          for(const [area,code] of cases){
            const search=await SDSFindDetails(SDSProjectSources,area,code);
            const hit=search.hits.find(h=>h.row.r.code===code&&h.row.r.members);
            if(!hit)throw Error('Missing agency ZIP '+code);
            const r=hit.row.r,box=document.createElement('section');
            box.id='zip-test-'+result.length;document.body.prepend(box);
            SDSIssuerFiles.original(box,r);result.push(r);
          }
          return result;
        }""", cases)
        count = 0
        with ThreadPoolExecutor(max_workers=2) as pool, tempfile.TemporaryDirectory() as tmp:
            for i, (rec, raw) in enumerate(zip(rows, pool.map(retrieve, rows))):
                if isinstance(raw, str):
                    print('AGENCY_ZIP_UNAVAILABLE', rec['code'], raw)
                    continue
                path = Path(tmp) / (str(i)+'.zip')
                path.write_bytes(raw)
                box = tab.locator('#zip-test-'+str(i))
                box.locator('summary').click()
                for j, m in enumerate(rec['members']):
                    if len(rec['members']) > 1:
                        box.locator('select').select_option(index=j)
                    data = raw
                    for name in m['member']:
                        with zipfile.ZipFile(io.BytesIO(data)) as z:
                            assert z.namelist().count(name) == 1
                            data = z.read(name)
                    assert len(data) == m['bytes'] and digest(data) == m['sha256']
                    with tab.expect_download(timeout=16000) as download:
                        box.locator('input').set_input_files(path)
                    file = download.value
                    assert file.suggested_filename == m['member'][-1].split('/')[-1]
                    assert file.path().read_bytes() == data
                    file.delete()
                    print('AGENCY_DWG_MATCH', m['code'], m['sha256'], len(data))
                    count += 1
                    try:
                        doc, _ = decode_dwg(tab, data)
                        screen_entities(doc, {'id': m['code'], 'sha256': m['sha256']})
                    except Exception as exc:
                        print('AGENCY_DECODE_UNAVAILABLE', m['code'], type(exc).__name__)
        print('AGENCY_DWG_TOTAL', count, 'of', sum(len(r['members']) for r in rows),
              'original bytes compared. Native approvals 0.')
    finally:
        tab.close()
