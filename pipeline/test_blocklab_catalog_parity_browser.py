"""Exercise catalog previews, actual native downloads, family ZIPs and placed blocks in BlockLab.

Install Playwright, ezdxf and pypdf for Python and run against a served build or deployed Pages site.
Pass --chrome or set CHROME_BIN to use a system Chromium executable.
"""
import argparse
import base64
import hashlib
import io
import json
import math
import os
import re
import zipfile
from collections import Counter, defaultdict
from contextlib import contextmanager
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.error import HTTPError, URLError
from urllib.parse import quote, unquote, urljoin, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

from playwright.sync_api import sync_playwright

SHARD_ORIGIN = 'https://streetdesignstudio.github.io'


@contextmanager
def serve_site(directory, shard_origin):
    """Serve built files on loopback; a published artifact can refer to a separate media Pages site."""
    directory = directory.resolve(strict=True)
    config = Path(__file__).resolve().parents[1] / 'data/reference/storage.json'
    shards = json.loads(config.read_text())['shards']
    served = set()

    class NoRedirect(HTTPRedirectHandler):
        def redirect_request(self, *args, **kwargs):
            return None

    upstream = build_opener(NoRedirect)

    class Handler(SimpleHTTPRequestHandler):
        def __init__(self, *args, **kwargs):
            super().__init__(*args, directory=directory, **kwargs)

        def log_message(self, *args):
            pass

        def send_head(self):
            parsed = urlsplit(self.path)
            plain = unquote(parsed.path)
            shard, _, relative = plain.lstrip('/').partition('/')
            if (not shard_origin or Path(self.translate_path(self.path)).exists()
                    or parsed.netloc or parsed.scheme or parsed.query or parsed.fragment
                    or not plain.startswith('/streetdesign-media-') or '\\' in plain or '%' in plain
                    or any(part in ('', '.', '..') for part in plain[1:].split('/'))
                    or not re.fullmatch(r'streetdesign-media-[1-9]\d*', shard)
                    or not any(relative.startswith(prefix) for prefix in shards.get(shard, ()))):
                return super().send_head()
            try:
                response = upstream.open(Request(shard_origin + parsed.path, headers={'Accept-Encoding':'identity'}),
                                         timeout=25)
            except HTTPError as error:
                self.send_error(error.code)
                error.close()
                return None
            except (URLError, TimeoutError):
                self.send_error(502, 'Cannot fetch the published SDS media asset')
                return None
            served.add(parsed.path)
            self.send_response(200)
            self.send_header('Content-Type', response.headers.get_content_type())
            if response.headers.get('Content-Length'):
                self.send_header('Content-Length', response.headers['Content-Length'])
            self.end_headers()
            return response

    with ThreadingHTTPServer(('127.0.0.1', 0), Handler) as server:
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield f'http://127.0.0.1:{server.server_port}'
        finally:
            server.shutdown()
            thread.join()
    if served:
        print(f'Fetched {len(served)} distinct original assets from the configured SDS media shards.')


def digest(data):
    return hashlib.sha256(data).hexdigest()


# Fingerprint the source pixels of images actually drawn to the application canvas.
# Both images are sampled by the same browser regardless of SVG or WebP inputs.
PROBE = """
const draw = CanvasRenderingContext2D.prototype.drawImage;
const marks = new WeakMap();
window.parityImages = new Set();
window.parityMark = function(image) {
    if (!marks.has(image)) {
        const sample = document.createElement('canvas');
        sample.width = sample.height = 64;
        draw.call(sample.getContext('2d'), image, 0, 0, 64, 64);
        marks.set(image, sample.toDataURL());
    }
    return marks.get(image);
};
CanvasRenderingContext2D.prototype.drawImage = function(image, ...args) {
    if (this.canvas.id === 'cv') window.parityImages.add(window.parityMark(image));
    return draw.call(this, image, ...args);
};
"""


def fetch(page, path):
    response = page.request.get(path)
    assert response.ok, f'{response.status} fetching {path}'
    return response


def select(page, base, identity):
    page.evaluate('window.parityImages.clear()')
    page.goto(f'{base}/blocklab/#catalog/{quote(identity, safe="")}', wait_until='domcontentloaded')
    page.wait_for_function("id => window.__blocklab?.getState().selectedSignCode === id", arg=identity)
    return page.locator('#btnSingleSeriesDwg')


def expect_art(page, base, row):
    expected = page.evaluate("""async url => {
      const image = new Image(); image.src = url; await image.decode(); return window.parityMark(image);
    }""", urljoin(base, row['preview']))
    page.wait_for_function('image => window.parityImages.has(image)', arg=expected)


def check_catalog_links(page, base, row):
    inspector = page.locator('#inspBody')
    for label, field in [('Open catalog entry', 'page'), ('View catalog image', 'preview')]:
        target = inspector.get_by_role('link', name=label, exact=True).evaluate('a => a.href')
        assert target == urljoin(base, row[field]), f'{row["id"]}: {label} points to {target}'
    page.locator('#inspBadge').click()
    modal = page.locator('#verifyModal')
    modal.wait_for(state='visible')
    target = modal.get_by_role('link', name='View catalog entry', exact=True).evaluate('a => a.href')
    assert target == urljoin(base, row['page']), f'{row["id"]}: verification opened a different catalog entry'
    assert row['sha256'] in modal.inner_text(), f'{row["id"]}: verification showed an unrelated drawing digest'
    page.locator('#btnCloseVerify').click()


def download(page, button):
    with page.expect_download(timeout=60_000) as event:
        button.click()
    item = event.value
    assert not item.failure(), item.failure()
    return item.suggested_filename, Path(item.path()).read_bytes()


def checked_download(page, button, row):
    filename, exported = download(page, button)
    assert filename.lower().endswith('.dwg') and exported.startswith(b'AC10'), (row['id'], filename)
    assert digest(exported) == row['sha256'], f'{row["id"]}: actual browser DWG differs from the catalog'
    return exported


def sample_records(records):
    speeds = {int(match[1]): row for row in records if row['kind'] == 'sign'
              and (match := re.fullmatch(r'R2-1\((\d+)\)', row['code']))}
    assert all(speed in speeds for speed in range(15, 60, 5)), 'A catalog speed variant was lost'
    by_id = {r['id']: r for r in records}
    duplicates = [r for r in records if r['kind'] == 'sign' and r['code'] == 'R3-12']
    assert len(duplicates) >= 3, 'Issued and historical R3-12 variants must stay distinct'
    return [by_id['official-r1-1'], *(speeds[n] for n in sorted(speeds)), *duplicates,
            by_id['pico-sign-a-12c80d1'], by_id['CT-A24A-TYPE-IV-L'], by_id['CT-A24A-TYPE-IV-R'],
            by_id['SV-IRRIGATION-CONTROL-VALVE']]


def family_check(page, base, records):
    groups = defaultdict(list)
    for row in records:
        groups[row['kind'], row['group']].append(row)
    family = min((members for members in groups.values() if len(members) >= 2), key=len)
    select(page, base, family[0]['id'])
    _, archive = download(page, page.locator('#btnSeriesArchive'))
    with zipfile.ZipFile(io.BytesIO(archive)) as bundle:
        digests = [digest(bundle.read(f)) for f in bundle.infolist() if f.filename.lower().endswith('.dwg')]
    assert Counter(digests) == Counter(row['sha256'] for row in family), 'Family archive contains different DWGs'
    return len(family)


def decode_dwg(page, payload):
    import ezdxf
    dxf = page.evaluate("""async b64 => {
        const codec = await import('/cad-codec/engine.js');
        const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
        return new TextDecoder().decode(await codec.convertDrawing(bytes, false));
    }""", base64.b64encode(payload).decode())
    return ezdxf.read(io.StringIO(dxf, newline=None)), dxf


def check_native_reference(page, package, host, insert, row, placement):
    from ezdxf import bbox
    from ezdxf.xclip import XClip
    block = host.blocks[insert.dxf.name].block
    assert block.dxf.flags & 4, f'{row["id"]}: workspace flattened the catalog DWG'
    relative = block.dxf.xref_path.replace('\\', '/').removeprefix('./')
    assert relative in package.namelist() and not relative.startswith('/') and '..' not in relative.split('/')
    source = package.read(relative)
    assert digest(source) == row['sha256'], f'{row["id"]}: workspace referenced a substituted DWG'
    native, text = decode_dwg(page, source)
    if row['id'] == 'PM-ARROW-SET-DYN':
        assert 'BLOCKVISIBILITYPARAMETER' in text and 'BLOCKFLIPPARAMETER' in text
    stock, = native.modelspace().query('INSERT')
    art = bbox.extents(stock.virtual_entities())
    # Compare the drawing's original geometry after both native insertion transforms
    # with the actual configured placement in the browser's foot-based workspace.
    unit = 1 / 12 if row['units'] == 'in' else 1
    x, y, scale, rotation = placement
    angle = math.radians(rotation)
    clip = XClip(insert)
    assert clip.has_clipping_path and clip.is_clipping_enabled, f'{row["id"]}: stock reference shows catalog annotations'
    corners = clip.get_block_clipping_path().vertices
    clip_min = [min(p[i] for p in corners) for i in (0, 1)]
    clip_max = [max(p[i] for p in corners) for i in (0, 1)]
    for native_point, model_point in [(art.extmin, row['bounds'][:2]), (art.extmax, row['bounds'][2:])]:
        a, b = model_point
        expected = (x + unit * scale * (a * math.cos(angle) - b * math.sin(angle)),
                    y + unit * scale * (a * math.sin(angle) + b * math.cos(angle)))
        actual = insert.matrix44().transform(native_point)
        assert math.dist(expected, (actual.x, actual.y)) < 2e-4, f'{row["id"]}: wrong native position, scale or rotation'
        assert all(clip_min[i] - 1e-5 <= native_point[i] <= clip_max[i] + 1e-5 for i in (0, 1))
    for caption in native.modelspace().query('MTEXT'):
        point = caption.dxf.insert
        assert any(point[i] < clip_min[i] or point[i] > clip_max[i] for i in (0, 1)), 'Catalog caption leaks onto plan'


def check_pdf(page, base, rows):
    from pypdf import PdfReader
    _, drawing = download(page, page.locator('#btnHdrDwg'))
    pdf = PdfReader(io.BytesIO(drawing), strict=True)
    pictures = pdf.pages[0]['/Resources']['/XObject'].get_object()
    assert len(pictures) == len(rows), 'Workspace PDF lost a placed catalog image'
    actual = Counter()
    content = pdf.pages[0]['/Contents'].get_object().get_data()
    for name, ref in pictures.items():
        assert (name + ' Do').encode() in content, 'Workspace PDF omitted a registered image from the rendered page'
        image = ref.get_object()
        w, h = image['/Width'], image['/Height']
        alpha = image['/SMask'].get_object().get_data() if '/SMask' in image else bytes([255]) * (w * h)
        actual[w, h, digest(image.get_data()), digest(alpha)] += 1
    for row in rows:
        # Read the published catalog image separately. Match native image RGB pixels at the PDF's actual resolution.
        matches = page.evaluate("""async ({url,sizes}) => {
          const image = new Image(); image.src = url; await image.decode();
          return Promise.all(sizes.map(async ([w,h]) => {
            const cv = document.createElement('canvas'); cv.width=w; cv.height=h;
            const ctx=cv.getContext('2d'); ctx.drawImage(image,0,0,w,h);
            const rgba=ctx.getImageData(0,0,w,h).data, rgb=new Uint8Array(w*h*3), alpha=new Uint8Array(w*h);
            for(let i=0,j=0;i<rgba.length;i+=4,j+=3) { rgb.set(rgba.subarray(i,i+3),j); alpha[i/4]=rgba[i+3]; }
            const hash=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
                                              b=>b.toString(16).padStart(2,'0')).join('');
            return [w,h,await hash(rgb),await hash(alpha)];
          }));
        }""", {'url': urljoin(base, row['preview']), 'sizes': list({key[:2] for key in actual})})
        matching = next((tuple(key) for key in matches if actual[tuple(key)]), None)
        assert matching, f'{row["id"]}: PDF contains different artwork'
        actual[matching] -= 1


def workspace_check(page, base, records):
    by_id = {r['id']: r for r in records}
    stop = by_id['official-r1-1']
    sign = next(r for r in records if r['code'] == 'R2-1(35)')
    design = by_id['PM-ARROW-SET-DYN']
    select(page, base, stop['id'])
    page.locator('#btnPlaceInWs').click()
    page.wait_for_function("id => window.__blocklab.getState().wsItemsList.some(i => i.catalogId === id)", arg=stop['id'])
    page.evaluate('window.parityImages.clear()')
    page.locator('#wsDynVisSel').select_option(sign['id'])
    page.wait_for_function("id => window.__blocklab.getState().wsItemsList[0]?.catalogId === id", arg=sign['id'])
    expect_art(page, base, sign)
    assert page.evaluate("""async id => {
      const item = window.__blocklab.getState().wsItemsList[0];
      const original = await BlockLabCatalog.geometry(id);
      return item.layer === '0' && JSON.stringify(item.entities) === JSON.stringify(original);
    }""", sign['id']), 'Changing a placed variant changed its geometry'
    select(page, base, design['id'])
    page.locator('details').filter(has=page.locator('#sdsPrevScaleNum')).locator('summary').click()
    for selector, value in [('#sdsPrevScaleNum','1.5'), ('#sdsPrevRotNum','27')]:
        field = page.locator(selector)
        field.fill(value)
        field.press('Tab')
    page.evaluate('window.parityImages.clear()')
    page.locator('#btnPlaceInWs').click()
    page.wait_for_function("() => window.__blocklab.getState().wsItems === 2")
    expect_art(page, base, design)
    check_pdf(page, base, [sign, design])
    # A user-authored line makes this a mixed workspace and exercises the base-DWG merge.
    page.evaluate("__blocklab.setWsTool('line'); __blocklab.commitWsPoint(5,7); __blocklab.commitWsPoint(7,8);")
    name, payload = download(page, page.locator('#btnHdrSec'))
    assert name.lower().endswith('.zip'), 'The workspace is missing its original catalog DWG dependencies'
    with zipfile.ZipFile(io.BytesIO(payload)) as package:
        main, = [f for f in package.namelist() if '/' not in f and f.lower().endswith('.dwg')]
        host, _ = decode_dwg(page, package.read(main))
        assert host.units == 2 and any(tuple(line.dxf.start) == (5,7,0) and tuple(line.dxf.end) == (7,8,0)
                                      for line in host.modelspace().query('LINE')), 'Workspace base drawing changed'
        placements = {sign['sha256']: (sign, (0,0,1,0)), design['sha256']: (design, (10,0,1.5,27))}
        for insert in host.modelspace().query('INSERT'):
            block = host.blocks[insert.dxf.name].block
            if not block.dxf.flags & 4:
                continue
            path = block.dxf.xref_path.replace('\\','/').removeprefix('./')
            row, placement = placements.pop(digest(package.read(path)))
            check_native_reference(page, package, host, insert, row, placement)
        assert not placements, 'Native workspace is missing a catalog reference'
    return name


def source_only_check(page, base):
    source = '6-X24-BUS-LOOP'
    group = 'DYNBLK-DRV-DETECTORS'
    page.goto(f'{base}/blocklab/#project/{group}/{source}', wait_until='domcontentloaded')
    page.wait_for_function("id => window.__blocklab.getState().selectedSignCode === id", arg=source)
    original = page.locator('#inspBody').get_by_role('link', name='Archived project source', exact=True)
    pinned = ('https://github.com/StreetDesignStudio/streetdesignstudio.github.io/'
              'blob/f9223a627ce1655f1ff891133302abf05abd1125/public/blocklab/dwg/previews/')
    assert original.evaluate('a => a.href') == pinned + group + '.json', 'Project original is not the pinned archive'
    controls = '#btnSingleSeriesDwg, #btnSeriesArchive, #btnPlaceInWs, #btnHdrDwg, #btnDockDwg, #btnDockSec'
    assert not page.locator(controls).evaluate_all("buttons => buttons.some(b => b.offsetWidth && !b.disabled)")
    page.locator('#cv').click(button='right', position={'x':160,'y':120})
    assert not re.search(r'place .*workspace|download.*dwg', page.locator('#ctxMenu').inner_text(), re.I)
    previous = page.evaluate('__blocklab.getState().wsItems')
    # Dispatch the action handlers directly, including the hidden secondary/dock controls.
    # Disabled markup alone would not protect indirect calls or context-menu commands.
    invoked = page.evaluate("""async () => {
      const attempted = []; const click = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click = function() { if(this.download) attempted.push(this.download); };
      try {
        for (const id of ['btnHdrDwg','btnDockDwg','btnHdrSec','btnDockSec','btnPlaceInWs']) {
          const button=document.getElementById(id); if(button?.onclick) await button.onclick();
        }
        return attempted;
      } finally { HTMLAnchorElement.prototype.click=click; }
    }""")
    assert not invoked and page.evaluate('__blocklab.getState().wsItems') == previous, 'A reference-only item exported or placed'
    page.locator('#btnModeWorkspace').click()
    page.locator('#palSearch').fill(source)
    page.locator(f'[data-sign-id="{group}"][data-match-code="{source}"]').click()
    assert page.evaluate('__blocklab.getState().wsItems') == previous
    assert page.evaluate('__blocklab.getState().appMode') == 'blocks', 'Workspace palette placed a reference-only item'


def failure_check(context, base, row):
    work = context.new_page()
    # Keep the server response syntactically valid. The expected SHA must catch the substitution.
    url = urljoin(base, row['dwg'])
    downloads = []
    work.on('download', lambda item: downloads.append(item))
    try:
        work.goto(base + '/blocklab/', wait_until='domcontentloaded')
        button = select(work, base, row['id'])
        work.route(url, lambda route: route.fulfill(status=200, body=b'AC1032wrong catalog drawing'))
        button.click()
        work.wait_for_function("() => /changed|checksum|integrity|hash/i.test(document.querySelector('#toast').textContent)")
        assert not downloads, 'BlockLab downloaded a substituted drawing after its checksum failed'
        work.unroute(url)
        checked_download(work, button, row)
        work.goto(base + '/blocklab/#signs/R2-1', wait_until='domcontentloaded')
        work.wait_for_function("() => window.__blocklab.getState().selectedSignCode === 'official-r2-1'")
        work.goto(base + '/blocklab/#catalog/does-not-exist-in-this-build', wait_until='domcontentloaded')
        work.wait_for_function("""() => !window.__blocklab?.getState().selectedSignCode""")
        assert not work.locator('#btnSingleSeriesDwg:visible:enabled').count(), 'An unknown ID selected an unrelated drawing'

        geometry = urljoin(base, row['geometry'])
        work.route(geometry, lambda route: route.fulfill(status=404, body='Missing catalog geometry'))
        work.goto(base + '/blocklab/?parity=missing-geometry', wait_until='domcontentloaded')
        select(work, base, row['id'])
        work.locator('#btnRetryBlock').wait_for()
        work.locator('#btnPlaceInWs').click()
        work.wait_for_function("() => /could not place/i.test(document.querySelector('#toast').textContent)")
        assert not work.evaluate('__blocklab.getState().wsItems'), 'A missing geometry file produced substitute stock'
        work.unroute(geometry)
        work.locator('#btnRetryBlock').click()
        expect_art(work, base, row)
        work.locator('#btnPlaceInWs').click()
        work.wait_for_function("id => window.__blocklab.getState().wsItemsList[0]?.catalogId === id", arg=row['id'])
    finally:
        work.close()


def all_geometry(page):
    result = page.evaluate("""async () => {
      const {blocks} = await BlockLabCatalog.load();
      let next=0, entities=0;
      async function check() {
        while(next<blocks.length) {
          const row=blocks[next++];
          const shapes=await BlockLabCatalog.geometry(row);
          if(!shapes.length) throw Error(row.id + ' has no drawable catalog geometry');
          entities+=shapes.length;
        }
      }
      await Promise.all(Array.from({length:6},check));
      return [blocks.length,entities];
    }""")
    print(f'Authenticated and parsed {result[1]:,} workspace entities from all {result[0]:,} catalog blocks.')


def run(base, chrome, check_every_geometry=False):
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=chrome or None, args=['--no-sandbox', '--disable-dev-shm-usage'])
        try:
            context = browser.new_context(accept_downloads=True, viewport={'width': 1400, 'height': 920})
            context.add_init_script(PROBE)
            page = context.new_page()
            page.goto(base + '/blocklab/', wait_until='domcontentloaded')
            records = fetch(page, base + '/data/blocklab-catalog.json').json()['blocks']
            samples = sample_records(records)
            for row in samples:
                button = select(page, base, row['id'])
                expect_art(page, base, row)
                check_catalog_links(page, base, row)
                checked_download(page, button, row)
            family_size = family_check(page, base, records)
            failure_check(context, base, samples[0])
            source_only_check(page, base)
            block_name = workspace_check(page, base, records)
            print(f'{len(samples)} interactive previews and single DWGs match. Verified {family_size} archive members, '
                  f'{block_name} original sources and placement, PDF pixels, project guards, failed fetch/hash and retry.')
            if check_every_geometry:
                all_geometry(page)
        finally:
            browser.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    site = parser.add_mutually_exclusive_group(required=True)
    site.add_argument('--base-url', help='An already served build or a public Pages site')
    site.add_argument('--site-root', type=Path, help='Serve this built site on a temporary loopback port')
    parser.add_argument('--shard-origin', choices=[SHARD_ORIGIN],
                        help='Read missing declared media shard paths from the published SDS site')
    parser.add_argument('--chrome', default=os.environ.get('CHROME_BIN'))
    parser.add_argument('--all-geometry', action='store_true', help='Fetch and parse every canonical workspace fragment')
    args = parser.parse_args()
    if args.site_root:
        with serve_site(args.site_root, args.shard_origin) as base:
            run(base, args.chrome, args.all_geometry)
    else:
        if args.shard_origin:
            parser.error('--shard-origin is only valid with --site-root')
        run(args.base_url.rstrip('/'), args.chrome, args.all_geometry)
