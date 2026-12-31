"""Compare the indexed Florida sign packages with public FDOT library cards."""
import hashlib
import io
import json
import zipfile
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import urlopen

LIBRARY = 'https://fdot.gov/traffic/trafficservices/sign_library/highway-sign-library'
ROOT = 'https://fdotwww.blob.core.windows.net/sitefinity/docs/default-source/traffic-service/'


def screen_dxf(raw):
    """Count source entities without inserting, converting or editing issuer art."""
    import ezdxf
    from collections import Counter
    from ezdxf.entities.boundary_paths import PolylinePath
    if raw.startswith(b'AutoCAD Binary DXF'):
        return ['HELD', 'binary']
    doc = ezdxf.read(io.StringIO(raw.decode('cp1252', errors='replace'), newline=None))
    types, styles, flags = Counter(), Counter(), Counter()
    for block in doc.blocks:
        for e in block:
            kind = e.dxftype()
            types[kind] += 1
            if e.dxf.get('layer', '0') != '0':
                flags['layer'] += 1
            if kind == 'INSERT':
                for attr in e.attribs:
                    types[attr.dxftype()] += 1
            if kind in {'TEXT', 'MTEXT', 'ATTRIB', 'ATTDEF'}:
                styles[e.dxf.get('style', 'Standard')] += 1
            if kind in {'POLYLINE','LWPOLYLINE'} and not e.is_closed:
                flags['open'] += 1
            if kind == 'HATCH' and (not len(e.paths) or any(
                    not isinstance(p, PolylinePath) or not p.is_closed for p in e.paths)):
                flags['boundary'] += 1
    return [len(doc.blocks), doc.header.get('$INSUNITS'), types, styles, flags]


def inspect_package(url):
    if not url.startswith(ROOT) or not urlsplit(url).path.lower().endswith('.zip'):
        raise ValueError('Unexpected source')
    with urlopen(url, timeout=10) as response:
        if not response.url.startswith(ROOT):
            raise ValueError('Unexpected redirect')
        data = response.read(16000001)
    if len(data) > 16000000:
        raise ValueError('Review large package separately')
    # Never write archive members to disk. Bound each in-memory source inspection.
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        names = [z.filename for z in archive.infolist() if not z.is_dir()]
        assert names and len(names) <= 500
        assert all(not name.startswith('/') and '..' not in name.split('/') for name in names)
        drawings = []
        pages = []
        for item in archive.infolist():
            if item.filename.lower().endswith('.pdf'):
                assert item.file_size <= 8000000 and len(pages) < 10
                pages.append(archive.read(item))
        for idx, item in enumerate(z for z in archive.infolist() if not z.is_dir()):
            if not item.filename.lower().endswith('.dxf'):
                continue
            if item.file_size > 8000000 or len(drawings) >= 25:
                drawings.append([idx, None, ['HELD', 'size or count']])
                break
            raw = archive.read(item)
            try:
                screen = screen_dxf(raw)
            except Exception as exc:
                screen = ['HELD', type(exc).__name__]
            drawings.append([idx, hashlib.sha256(raw).hexdigest(), screen])
    return [hashlib.sha256(data).hexdigest(), len(data), names, drawings, pages, data]


def review_pdf_pages(records, manifest):
    # PyMuPDF must run on the main thread, after all parallel downloads.
    import pymupdf
    for package, files in enumerate(records):
        expected = manifest[package][4]['pdfs']
        if files:
            assert len(files) == len(expected)
        for index, raw in enumerate(files):
            ref = expected[index]
            assert ref['path'] == [p for p in manifest[package][4]['members'] if p.lower().endswith('.pdf')][index]
            digest = hashlib.sha256(raw).hexdigest()
            with pymupdf.open(stream=raw, filetype='pdf') as pdf:
                assert 0 < len(pdf) <= 50 and not pdf.needs_pass
                assert len(pdf) == 1 and digest == ref['sha256']
                for number, page in enumerate(pdf, 1):
                    words = ' '.join(page.get_text().split())
                    fonts = sorted(set(row[3] for row in page.get_fonts()))
                    assert ref['page'] == number and ref['fonts'] == fonts and ref['hasText'] == bool(words)
                    assert ref['symbol'] in words and ref['callout'] in words
                    assert all('", '+series in words for series in ref['lettering'])
                    print('FDOT_PDF_PAGE', json.dumps([package,index,digest,number,
                          list(page.rect),fonts,words[:550]],ensure_ascii=True))



def browser_members(browser, base, records, originals):
    """Compare browser-extracted public files byte for byte with Python zipfile."""
    from base64 import b64encode
    assert urlsplit(base).hostname in {'localhost', '127.0.0.1', '::1'}
    tab = browser.new_page(accept_downloads=True, viewport={'width': 390, 'height': 844})
    checked = 0
    try:
        tab.route(base+'/engineering/?check=FL04', lambda request: request.fulfill(
            path=Path(__file__).resolve().parent/'fixtures/engineering-review.html', content_type='text/html'))
        tab.goto(base+'/engineering/?check=FL04', wait_until='domcontentloaded')
        tab.wait_for_function('!!window.SDSIssuerFiles && !!window.fflate')
        for index, raw in enumerate(originals):
            if raw is None:
                continue
            record = records[index]
            with zipfile.ZipFile(io.BytesIO(raw)) as source:
                names = [item for item in source.infolist() if not item.is_dir()]
                assert all(0 < item.file_size <= 16000000 for item in names)
                assert sum(item.file_size for item in names) <= 64000000
                members = [[item.filename, item.file_size, hashlib.sha256(source.read(item)).hexdigest()]
                           for item in names]
            actual = tab.evaluate("""async ([url,b64])=>{
                const bytes=Uint8Array.from(atob(b64),v=>v.charCodeAt(0));
                const files=await SDSIssuerFiles.unpack(url,new Blob([bytes]));
                const hashes=[];
                for(const [name,member] of files){
                    const digest=await crypto.subtle.digest('SHA-256',member);
                    hashes.push([name,member.length,Array.from(new Uint8Array(digest),
                        b=>b.toString(16).padStart(2,'0')).join('')]);
                }
                return hashes;
            }""", [record[2], b64encode(raw).decode()])
            assert actual == members, ('FDOT individual downloads', index)
            checked += len(members)
            print('FDOT_MEMBER_HASHES', index, json.dumps(members, ensure_ascii=True, separators=(',', ':')))
        print('FDOT_BROWSER_FILES', checked, 'of', sum(len(r[4]['members']) for r in records))
        # Exercise the actual picker and save the second variant, never the first.
        if originals[2]:
            source = originals[2]
            record = records[2]
            tab.locator('#plan').fill('FTP-005A-25')
            tab.locator('#resolveIssuer').click()
            picker = tab.locator('#issuerMatches .fdot-files')
            picker.locator('summary').click()
            choose = picker.locator('input')
            def choose_zip(data):
                choose.set_input_files({'name': 'FDOT.zip', 'mimeType': 'application/zip', 'buffer': data})
            choose_zip(source[:-1]+bytes([source[-1]^1]))
            picker.get_by_text('This ZIP differs').wait_for()
            choose_zip(source)
            picker.get_by_text('Matched FDOT ZIP. Choose').wait_for()
            with zipfile.ZipFile(io.BytesIO(source)) as archive:
                for ext in ('PDF','DXF','DGN','SGN'):
                    path = [p for p in record[4]['members'] if p.lower().endswith('.'+ext.lower())][1]
                    action = picker.locator('[data-file-type="'+ext+'"]').nth(1)
                    if ext == 'PDF':
                        unexpected = []
                        def capture(saved):
                            unexpected.append(saved)
                        tab.on('download', capture)
                        action.click()
                        preview = tab.locator('dialog[data-sds-reader]')
                        preview.locator('canvas').wait_for()
                        assert not unexpected, 'The first click must only preview the PDF'
                        tab.remove_listener('download', capture)
                        action = preview.locator('a.pv-save')
                    with tab.expect_download() as download:
                        action.click()
                    if ext == 'PDF':
                        preview.get_by_role('button', name='Close', exact=True).click()
                        preview.wait_for(state='detached')
                    file = download.value
                    assert file.suggested_filename == path.split('/')[-1]
                    assert file.path().read_bytes() == archive.read(path)
                    file.delete()
            print('FDOT_PICKER', '4 original downloads, second variant and corrupt ZIP checked')
    finally:
        tab.close()

def audit(browser, base):
    from playwright.sync_api import Error
    from concurrent.futures import ThreadPoolExecutor
    records = json.loads(Path('public/js/florida-sign-packages.json').read_text(encoding='utf8'))
    def check(row):
        url = row[2]
        try:
            result = inspect_package(url)
        except (OSError, ValueError, zipfile.BadZipFile) as exc:
            return ['HELD', type(exc).__name__]
        assert result[2] == row[4]['members'], ('review changed package paths', row[1], [a.encode().hex()[:240] for a,b in zip(result[2],row[4]['members']) if a!=b][:1])
        assert [result[2][x[0]] for x in result[3]] == [x['path'] for x in row[4]['dxfs']]
        assert result[0] == row[4]['sha256'], 'review changed FDOT archive'
        assert [x[1] for x in result[3]] == [x['sha256'] for x in row[4]['dxfs']]
        for (_, _, screen), expected in zip(result[3], row[4]['dxfs']):
            assert screen == [expected[k] for k in ('definitions','units','entities','styles','flags')]
        return result
    sources = []
    originals = []
    with ThreadPoolExecutor(max_workers=3) as workers:
        for index, result in enumerate(workers.map(check, records)):
            originals.append(result.pop() if len(result) == 6 else None)
            sources.append(result.pop() if len(result) == 5 else [])
            print('FDOT_INSPECT', index, json.dumps(result, ensure_ascii=True))
    review_pdf_pages(sources, records)
    browser_members(browser, base, records, originals)
    tab = browser.new_page()
    tab.set_default_timeout(12000)
    cards = {}
    try:
        tab.goto(LIBRARY, wait_until='domcontentloaded', timeout=25000)
        tab.locator('#signLibraryGrid h5').first.wait_for()
        selectors = tab.locator('.category-item:not(.d-none)').evaluate_all(
            'items=>items.map(el=>el.dataset.category)')
        for group in selectors:
            if group == 'Sign Library Listing':
                continue
            menu = tab.locator('.category-item[data-category="'+group+'"]').first
            if not menu.is_visible():
                print('FDOT_CATEGORY_HELD', group)
                continue
            menu.click()
            tab.wait_for_timeout(750)
            seen = set()
            for n in range(1, 61):
                tab.locator('#signLibraryGrid h5').first.wait_for()
                rows = tab.locator('#signLibraryGrid .sign-card').evaluate_all(
                    """items=>items.map(el=>[el.querySelector('h5').innerText.replace(/\\s+/g,' ').trim(),
                       el.querySelector('a[href]')?.href||''])""")
                if not rows or rows[0][1] in seen:
                    break
                seen.add(rows[0][1])
                for name, link in rows:
                    if link.startswith(ROOT) and len(link) < 500 and len(name) < 300:
                        cards[(group,name,link)] = n
                    else:
                        print('FDOT_REVIEW_LINK', group, urlsplit(link).hostname)
                more = tab.locator('#pagination button[aria-label="Go to page '+str(n+1)+'"]')
                if not more.count() or not more.first.is_visible():
                    break
                more.first.click()
                tab.wait_for_timeout(350)
    except Error as exc:
        print('FDOT_LIBRARY_HELD', type(exc).__name__)
    finally:
        tab.close()
    for (group, name, link), n in cards.items():
        print('FDOT_CARD', json.dumps([group, name, link, n], ensure_ascii=True))
    print('FDOT_CARDS', len(cards))
