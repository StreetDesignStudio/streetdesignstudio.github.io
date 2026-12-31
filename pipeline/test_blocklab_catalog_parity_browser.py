"""Verify native CAD rendering, PDF paths, single DWGs, family ZIPs and workspace references in BlockLab.

Install Playwright, ezdxf, Pillow, pypdf and PyMuPDF for Python and run against a served build or deployed Pages site.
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

    class CatalogServer(ThreadingHTTPServer):
        # The intercepted Chrome sign grid can request a burst of SVGs over
        # independent loopback connections. Queue them without changing the
        # response bytes, the route timeout or the browser assertions.
        request_queue_size = 256

    with CatalogServer(('127.0.0.1', 0), Handler) as server:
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


# Catch raster substitutes even when the substitute is a data URL or an offscreen canvas.
PROBE = """
window.stockRasterCalls = [];
for (const method of ['drawImage', 'putImageData', 'createPattern']) {
  const original = CanvasRenderingContext2D.prototype[method];
  CanvasRenderingContext2D.prototype[method] = function(...args) {
    if (this.canvas.id === 'cv') window.stockRasterCalls.push(method);
    return original.apply(this, args);
  };
}
"""


def fetch(page, path):
    response = page.request.get(path)
    assert response.ok, f'{response.status} fetching {path}'
    return response


def select(page, base, identity):
    page.goto(f'{base}/blocklab/#catalog/{quote(identity, safe="")}', wait_until='domcontentloaded')
    page.wait_for_function("id => window.__blocklab?.getState().selectedSignCode === id", arg=identity)
    return page.locator('#btnSingleSeriesDwg')


def wait_for_plot(page, row):
    # The normal editor requests this drawing on selection. Wait for the same
    # asynchronous load and the following frame before reading the canvas.
    page.evaluate("""async id => {
      await BlockLabCatalog.drawing(id);
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    }""", row['id'])
    assert not page.evaluate('window.stockRasterCalls'), f'{row["id"]}: stock drawing used a raster canvas operation'


def screen_entities(doc, row, compact=False):
    """Inspect every decoded definition once, including layouts and unreferenced blocks."""
    from ezdxf.entities.boundary_paths import PolylinePath
    types, flags, fonts = Counter(), Counter(), Counter()
    blocks = list(doc.blocks)
    for block in blocks:
        for entity in (item for e in block for item in ((e, *e.attribs) if e.dxftype() == 'INSERT' else (e,))):
            kind = entity.dxftype()
            types[kind] += 1
            if entity.dxf.get('layer', '0') != '0':
                flags['nonzero layer'] += 1
            if kind not in {'LWPOLYLINE', 'POLYLINE', 'HATCH', 'MTEXT'}:
                flags['type ' + kind] += 1
            elif kind == 'HATCH':
                if not len(entity.paths):
                    flags['missing boundary'] += 1
                for boundary in entity.paths:
                    if not isinstance(boundary, PolylinePath) or not boundary.is_closed:
                        flags['open or nonpolyline hatch boundary'] += 1
            elif kind == 'MTEXT':
                style = entity.dxf.style
                fonts[style] += 1
                flags['unverified font'] += 1
            elif not entity.is_closed:
                flags['open contour'] += 1
    if compact:
        return [row['id'],row['sha256'],len(blocks),
              doc.header.get('$INSUNITS'),list(doc.header.get('$INSBASE', ())),
              dict(types),dict(flags),dict(fonts)]
    print('DECODED_SCREEN ' + json.dumps(dict(id=row['id'], sha256=row['sha256'],
          definitions=len(blocks), units=doc.header.get('$INSUNITS'),
          origin=list(doc.header.get('$INSBASE', ())), types=types, flags=flags,
          fontStyles=fonts, nativeVerified=False), sort_keys=True))


def native_art(page, row, dwg):
    """Decode the downloaded original independently of the browser's CAD parser and plotter."""
    from ezdxf import bbox, path
    doc, _ = decode_dwg(page, dwg)
    if row['kind'] == 'sign':
        screen_entities(doc, row)
    insert, = doc.modelspace().query('INSERT')
    entities = list(insert.virtual_entities())
    assert entities and all(e.dxftype() not in {'IMAGE', 'OLE2FRAME', 'PDFUNDERLAY'} for e in entities)
    native = bbox.extents(entities)
    unit = 1 / 12 if row['units'] == 'in' else 1
    x0, y0, x1, y1 = (v * unit for v in row['bounds'])
    # Sign DWGs store the face scaled in a catalog legend cell. Undo just
    # that similarity transform. Design originals are already in drawing units.
    factor = (x1 - x0) / native.size.x if row['kind'] == 'sign' else unit
    ox, oy = (x0 - native.extmin.x * factor, y0 - native.extmin.y * factor) if row['kind'] == 'sign' else (0, 0)
    assert math.isclose(native.size.y * factor, y1 - y0, rel_tol=0.001, abs_tol=0.0001), row['id']
    if row['id'] == 'mutcd-sheet-r3-6l-10593':
        assert all(e.dxftype() == 'HATCH' and e.dxf.extrusion.z == -1 for e in entities), (
            'The handed-sign fixture must exercise negative CAD extrusion')
    paths = []
    for entity in entities:
        layer = doc.layers.get(entity.dxf.layer)
        if entity.dxf.get('invisible', 0) or not layer.dxf.plot or layer.is_off() or layer.is_frozen():
            continue
        filled = entity.dxftype() in ('HATCH', 'SOLID', 'TRACE')
        contours = path.from_hatch(entity) if entity.dxftype() == 'HATCH' else [path.make_path(entity)]
        # The reference mask samples curves at less than one quarter pixel even
        # on the magnified speed-limit face; the tested app uses its own renderer.
        rings = [[(p.x * factor + ox, p.y * factor + oy) for p in sub.flattening(max(native.size.x, native.size.y) / 50000)]
                 for contour in contours for sub in contour.sub_paths()]
        if rings:
            width = entity.dxf.get('const_width', 0) * factor if entity.dxftype() == 'LWPOLYLINE' else 0
            paths.append((filled, rings, entity.rgb, width))
    assert paths, f'{row["id"]}: reference DWG has no drawable CAD paths'
    return paths


def check_speed_faces(samples, originals):
    shared = set()
    numbers = set()
    for row in samples:
        if not re.fullmatch(r'R2-1\(\d+\)', row['code']):
            continue
        common = []
        digits = []
        for filled, rings, _, _ in originals[row['id']]:
            # Both borders surround the sign center. Only the speed numerals
            # lie wholly below it. Compare native contours to 0.000001 feet.
            assert filled, f'{row["code"]} lost its filled CAD lettering'
            outline = tuple(tuple((round(x, 6), round(y, 6)) for x, y in ring) for ring in rings)
            target = digits if max(y for ring in rings for _, y in ring) < 0 else common
            target.append(outline)
        assert (len(common), len(digits)) == (12, 2), f'{row["code"]} has an unexpected number of outlines'
        shared.add(tuple(sorted(common)))
        numbers.add(tuple(sorted(digits)))
    assert len(shared) == 1 and len(numbers) == 9, 'R2-1 variants differ outside the speed or reuse a number'


def native_mask(paths, size, project, pen_width=1):
    from PIL import Image, ImageChops, ImageDraw
    result = Image.new('1', size)
    pixels_per_foot = math.dist(project(0, 0), project(1, 0))
    for filled, rings, _, width in paths:
        compound = Image.new('1', size)
        for ring in rings:
            points = [project(x, y) for x, y in ring]
            if len(points) < 2:
                continue
            if filled:
                # DXF hatch boundaries enclose islands such as letter counters.
                boundary = Image.new('1', size)
                ImageDraw.Draw(boundary).polygon(points, fill=1)
                compound = ImageChops.logical_xor(compound, boundary)
            else:
                # DXF const_width is geometry in model units. Hairlines use
                # the screen/PDF plot pen regardless of magnification.
                stroke_width = width * pixels_per_foot if width else pen_width
                ImageDraw.Draw(compound).line(points, fill=1, width=max(1, round(stroke_width)), joint='curve')
        result = ImageChops.logical_or(result, compound)
    return result.convert('L')


def compare_ink(expected, actual, label):
    from PIL import ImageChops, ImageFilter
    # A two-pixel band admits antialiasing, ink widths and subpixel rounding.
    # Require both directions: a blank sign and a filled rectangle both fail.
    for reference, candidate, kind in [(expected, actual, 'missing'), (actual, expected, 'extra')]:
        area = reference.histogram()[255]
        assert area >= 30, f'{label}: no measurable vector artwork'
        matched = ImageChops.darker(reference, candidate.filter(ImageFilter.MaxFilter(5))).histogram()[255]
        assert matched / area >= .95, f'{label}: {(area - matched) / area:.1%} {kind} native ink'


def capture_canvas(page):
    from PIL import Image
    encoded, cam = page.evaluate("""() => [document.querySelector('#cv').toDataURL('image/png').split(',')[1],
                                           __blocklab.getState().cam]""")
    return Image.open(io.BytesIO(base64.b64decode(encoded))).convert('RGBA'), cam


def check_canvas(page, row, paths, check_digits=True):
    wait_for_plot(page, row)
    actual, cam = capture_canvas(page)
    w, h = actual.size
    # Test context fixes deviceScaleFactor to one. CAD X points right and Y up.

    def pixels(x, y):
        return (w / 2 + (x - cam['cx']) * cam['scale'], h / 2 - (y - cam['cy']) * cam['scale'])
    expected = native_mask(paths, actual.size, pixels)
    # A one-pixel CAD hairline on a pixel boundary covers each neighbor by
    # half. Keep those pixels and discard the much lighter drafting grid.
    ink = actual.getchannel('A').point(lambda alpha: 255 if alpha >= 112 else 0)
    compare_ink(expected, ink, row['id'] + ' canvas')
    if check_digits and row['code'].startswith('R2-1('):
        # Compare each numeral by itself. A single wrong digit could occupy
        # much less than five percent of the ink on the whole sign.
        for _, rings, _, _ in paths:
            if max(y for ring in rings for _, y in ring) >= 0:
                continue
            xs, ys = zip(*(pixels(x, y) for ring in rings for x, y in ring))
            region = (math.floor(min(xs)) - 2, math.floor(min(ys)) - 2,
                      math.ceil(max(xs)) + 2, math.ceil(max(ys)) + 2)
            compare_ink(expected.crop(region), ink.crop(region), row['code'] + ' numeral')
    source_colors = {tuple(rgb) for _, _, rgb, _ in paths if rgb is not None}
    if source_colors:
        samples = actual.convert('RGB').getcolors(w * h)
        for color in source_colors:
            assert any(n > 5 and all(abs(a - b) <= 2 for a, b in zip(pixel, color))
                       for n, pixel in samples), f'{row["id"]}: source CAD truecolor {color} lost'
    if row['id'] == 'PM-ARROW-SET-DYN':
        # This DWG saves its 18 ft through-arrow state. Its hidden alternatives
        # reach X=24 ft and Y=±5.73 ft. They must never enter fitting or snaps.
        assert len(paths) == 8 and math.dist((cam['cx'], cam['cy']), (9, 0)) < 1e-4, (
            'Fit did not center the saved 18 ft arrow')
        extrema = page.evaluate("""async id => {
          const {bounds, entities} = await BlockLabCatalog.drawing(id);
          const points = entities.flatMap(e => e.type === 'LINE' ? [e.start, e.end] :
            e.type === 'HATCH' ? [...e.boundary, ...e.holes.flat()] : e.points || [e.center]);
          return [bounds, [Math.min(...points.map(p => p[0])), Math.min(...points.map(p => p[1])),
                           Math.max(...points.map(p => p[0])), Math.max(...points.map(p => p[1]))]];
        }""", row['id'])
        for bounds in extrema:
            assert math.dist(bounds, (0, -1.75, 18, 1.75)) < 1e-5, 'Hidden arrow states leaked into drawing or snaps'
    return cam


def magnified_canvas(page, row, paths, before):
    # Zoom through the ordinary wheel handler at the counter of P in SPEED.
    page.locator('#cv').evaluate("""(cv,cam) => {
      const box=cv.getBoundingClientRect(), x=box.x+box.width/2+(-3.75/12-cam.cx)*cam.scale,
            y=box.y+box.height/2-(9/12-cam.cy)*cam.scale;
      for(let i=0;i<12;i++) cv.dispatchEvent(new WheelEvent('wheel',{deltaY:-40,clientX:x,clientY:y,cancelable:true}));
    }""", before)
    after = check_canvas(page, row, paths, check_digits=False)
    assert after['scale'] > before['scale'] * 5, 'High-zoom CAD check did not exercise a magnified view'


def check_catalog_links(page, base, row):
    inspector = page.locator('#inspBody')
    for label, field in [('Open catalog entry', 'page'), ('View reference thumbnail', 'preview')]:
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
            by_id['SV-IRRIGATION-CONTROL-VALVE'], by_id['mutcd-sheet-r3-6l-10593'],
            by_id['PM-BIKE-XING-GREEN-5FT'], by_id['PM-ARROW-SET-DYN']]


def family_check(page, base, records, held):
    groups = defaultdict(list)
    for row in records:
        groups[row['kind'], row['group']].append(row)
    family = min((members for members in groups.values() if len(members) >= 2 and not any(map(held, members))), key=len)
    select(page, base, family[0]['id'])
    _, archive = download(page, page.locator('#btnSeriesArchive'))
    with zipfile.ZipFile(io.BytesIO(archive)) as bundle:
        digests = [digest(bundle.read(f)) for f in bundle.infolist() if f.filename.lower().endswith('.dwg')]
    assert Counter(digests) == Counter(row['sha256'] for row in family), 'Family archive contains different DWGs'
    return len(family)


def review_public_base(browser):
    """Record the currently published baseline separately from candidate results."""
    base = 'https://streetdesignstudio.github.io'
    tab = browser.new_page()
    tab.set_default_timeout(15000)
    def visit(route):
        response = tab.goto(base+route, wait_until='domcontentloaded', timeout=30000)
        assert response and response.ok and tab.url.startswith(base+route), route
        if tab.locator('#access[open]').count():
            print('PUBLIC_ACCESS_REQUIRED', route)
            raise PermissionError('Internal library sign-in required')
    try:
        source = Path('public/js/library.js').read_text(encoding='utf8')
        data = json.loads(source.split('const projectData = ')[1].split(';\n')[0])
        expected = sorted((area, agency+' · '+title, url, (rest or [''])[0] or '')
                          for area, rows in data['sources'].items()
                          for agency, title, url, *rest in rows)
        assert len(expected) == 180
        for width in (390, 1440):
            tab.set_viewport_size({'width': width, 'height': 900})
            visit('/regions/')
            tab.locator('#pj-docs [data-source]').nth(179).wait_for(state='attached')
            rows = tab.locator('#pj-docs [data-source]').evaluate_all("""rows=>rows.map(r=>[
                  r.dataset.source,r.querySelector('a').textContent,r.querySelector('a').getAttribute('href'),
                  r.querySelector('small')?.textContent||''])""")
            assert sorted(map(tuple, rows)) == expected
            print('PUBLIC_REGISTER', width, len(rows), sum(bool(r[3]) for r in rows))
            visit('/engineering/')
            assert not tab.locator('#project-review,#owner,#caseid,#matrix').count()
            for area, term, label in [
                ('CA','truncated domes','detectable warning'),('WA','Seattle RRFB','525'),
                ('OR','P548','corner curb ramp'),('CO','Denver','transportation details'),
                ('FL','curb ramps','522-002'),('AZ','lane drop','m-17'),
                ('ID','lane use','lane use'),('TX','Dallas street name','d3-1'),
                ('UT','bus stops','bus-01'),('DC','Washington, D.C. bus stop','wmata')]:
                tab.select_option('#detail-area', area)
                tab.fill('#detail-query', term)
                first = tab.locator('.df-result[data-area="'+area+'"] .df-main').first
                first.wait_for()
                assert label in first.inner_text().lower(), area
                assert not tab.locator('.df-result:not([data-area="'+area+'"])').count()
                assert tab.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
                print('PUBLIC_DETAIL', width, area, label, 'PASS')
        for route, area, code, match in [
            ('search','WA','OM4-2','nine red reflectors'),
            ('signs','TX','OM3-L','motorists'),
            ('signs/cad','ID','R12-501','temporary traffic control'),
            ('cad/tool-palettes','ID','D17-701','72x42')]:
            visit('/'+route+'/?area='+area+'&drawingArea='+area+'&drawingCode='+code+'#pj-drawings')
            tab.locator('#pj-drawings [data-save]:enabled').wait_for()
            assert match in tab.locator('#pj-drawings [data-list]').inner_text().lower(), route
            print('PUBLIC_HANDOFF', route, area, code, 'PASS')
        visit('/cad/')
        print('PUBLIC_CAD', tab.title())
    except PermissionError:
        # A gate on the register does not tell us the state of other public URLs.
        # Only observe access status. Never dismiss, alter or bypass the gate.
        for path in ('/engineering/?check=OR03&run=evidence', '/search/', '/signs/',
                     '/signs/cad/', '/cad/', '/cad/tool-palettes/', '/signs/?editor=1',
                     '/signs/?legend=1', '/markings/cad/?cart=1', '/agency/', '/transit/', '/states/'):
            try:
                visit(path)
                print('PUBLIC_ROUTE_LOADED', path, 'interactive review pending')
            except PermissionError:
                continue
            except Exception as exc:
                print('PUBLIC_ROUTE_OPEN', path, type(exc).__name__)
    except Exception as exc:
        print('PUBLIC_CHECK_OPEN', type(exc).__name__, str(exc).splitlines()[0][:120])
    finally:
        tab.close()
    try:
        print('PUBLIC_EVIDENCE_BEGIN')
        engineering_review(browser, base, prefix='PUBLIC_')
        print('PUBLIC_EVIDENCE_END')
    except Exception as exc:
        print('PUBLIC_EVIDENCE_OPEN', type(exc).__name__, str(exc).splitlines()[0][:120])


def check_dc_dictionary(page):
    """Fetch public table metadata only. Local rules stay available offline."""
    result = page.evaluate("""async () => {
        const url = 'https://maps2.dcgis.dc.gov/dcgis/rest/services/DDOT/Signworks/MapServer/6?f=json';
        try {
            const r = await fetch(url, {credentials:'omit',referrerPolicy:'no-referrer',
                redirect:'error',signal:AbortSignal.timeout(8000)});
            if(!r.ok)return {unavailable:r.status};
            const info=await r.json();
            const codes=info.fields.find(f=>f.name==='MUTCD').domain.codedValues;
            return {rows:codes.length,distinct:new Set(codes.map(r=>r.code)).size,
                folded:new Set(codes.map(r=>r.code.toUpperCase())).size};
        } catch (e) {return {unavailable:e.name}}
    }""")
    print('DDOT_FIELD_COUNTS', result)
    if 'unavailable' not in result:
        assert result['rows'] == result['distinct'] and result['rows'] > 0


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


def plot_bounds(shape):
    """MuPDF's path rectangle contains Bézier control points beyond the visible curve."""
    import pymupdf
    from fontTools.misc.bezierTools import calcCubicBounds
    if not any(item[0] == 'c' for item in shape['items']):
        return shape['rect']
    xs, ys = [], []
    for op, *args in shape['items']:
        if op == 'c':
            left, top, right, bottom = calcCubicBounds(*args)
            xs.extend((left, right))
            ys.extend((top, bottom))
        elif op == 'l':
            xs.extend(p.x for p in args)
            ys.extend(p.y for p in args)
        elif op in ('qu', 're'):
            rect = args[0].rect if op == 'qu' else args[0]
            xs.extend((rect.x0, rect.x1))
            ys.extend((rect.y0, rect.y1))
        else:
            raise AssertionError(f'Unknown PDF path command {op}')
    return pymupdf.Rect(min(xs), min(ys), max(xs), max(ys))


def check_pdf(page, placed, has_line=False):
    import pymupdf
    from PIL import Image
    from pypdf import PdfReader
    _, drawing = download(page, page.locator('#btnHdrDwg'))
    assert len(PdfReader(io.BytesIO(drawing), strict=True).pages) == 1
    with pymupdf.open(stream=drawing, filetype='pdf') as doc:
        sheet = doc[0]
        assert not sheet.get_images(full=True) and not sheet.get_image_info(), 'PDF contains a raster block or inline image'
        shapes = sheet.get_drawings()
        scale = re.search(r"""1"\s*=\s*(\d+(?:\.\d+)?)'""", sheet.get_text())
        assert scale, 'Workspace PDF lost its engineering scale'
        pt = 72 / float(scale[1])
        # The plotted user line from (5,7) to (7,8) fixes the translation
        # independently of the workspace's own camera and PDF implementation.
        if has_line:
            lines = [d['items'][0] for d in shapes if len(d['items']) == 1 and d['items'][0][0] == 'l']
            anchors = [a for _, a, b in lines if math.dist((b.x - a.x, b.y - a.y), (2 * pt, -pt)) < .04]
            assert len(anchors) == 1, 'PDF lost the native user line or its printed scale'
            origin = (anchors[0].x - 5 * pt, anchors[0].y + 7 * pt)
        else:
            row = placed[0][0]
            unit = 1 / 12 if row['units'] == 'in' else 1
            x0, y0, x1, y1 = (v * unit for v in row['bounds'])
            contours = [rect for d in shapes if (
                abs((rect := plot_bounds(d)).width - (x1 - x0) * pt) < .04
                and abs(rect.height - (y1 - y0) * pt) < .04)]
            assert contours, f'{row["id"]}: PDF lacks the native outer contour'
            origin = (contours[0].x0 - x0 * pt, contours[0].y0 + y1 * pt)

        for row, paths, (x, y, magnification, angle) in placed:
            c, s = math.cos(math.radians(angle)), math.sin(math.radians(angle))

            def plot(u, v):
                return (origin[0] + pt * (x + magnification * (c * u - s * v)), origin[1] - pt * (y + magnification * (s * u + c * v)))
            unit = 1 / 12 if row['units'] == 'in' else 1
            x0, y0, x1, y1 = (v * unit for v in row['bounds'])
            corners = [plot(u, v) for u, v in [(x0, y0), (x0, y1), (x1, y0), (x1, y1)]]
            left, top = map(min, zip(*corners))
            right, bottom = map(max, zip(*corners))
            clip = pymupdf.Rect(left - 1, top - 1, right + 1, bottom + 1)
            inside = [d for d in shapes if d['items'] and clip.contains(plot_bounds(d))]
            assert inside, f'{row["id"]}: PDF has no vector artwork at the selected placement'
            if row['code'].startswith('R2-1('):
                assert sum(len(d['items']) for d in inside if 'f' in d['type']) > 100, 'PDF lost native lettering outlines'
            if row['id'] == 'SV-IRRIGATION-CONTROL-VALVE':
                assert any(op[0] == 'c' for d in inside for op in d['items']), 'PDF lost the native circular curve'
            for rgb in {tuple(color) for _, _, color, _ in paths if color is not None}:
                assert any(tuple(round(v * 255) for v in (d['fill'] or d['color'] or [])) == rgb for d in inside), (
                    f'{row["id"]}: PDF lost source CAD truecolor {rgb}')
            zoom = max(2, min(14, 440 / max(clip.width, clip.height)))
            pix = sheet.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), clip=clip, colorspace=pymupdf.csGRAY)
            actual = Image.frombytes('L', (pix.width, pix.height), pix.samples).point(lambda v: 255 if v < 214 else 0)

            def pixel(u, v):
                px, py = plot(u, v)
                return (px * zoom - pix.x, py * zoom - pix.y)

            expected = native_mask(paths, actual.size, pixel, pen_width=0.25 / 25.4 * 72 * zoom)
            compare_ink(expected, actual, row['id'] + ' printed CAD vectors')


def workspace_check(page, base, records, originals):
    by_id = {r['id']: r for r in records}
    stop = by_id['official-r1-1']
    sign = next(r for r in records if r['code'] == 'R2-1(35)')
    design = by_id['PM-ARROW-SET-DYN']
    select(page, base, stop['id'])
    page.locator('#btnPlaceInWs').click()
    page.wait_for_function("id => window.__blocklab.getState().wsItemsList.some(i => i.catalogId === id)", arg=stop['id'])
    page.locator('#wsDynVisSel').select_option(sign['id'])
    page.wait_for_function("id => window.__blocklab.getState().wsItemsList[0]?.catalogId === id", arg=sign['id'])
    page.keyboard.press('Escape')
    check_canvas(page, sign, originals[sign['id']])
    check_pdf(page, [(sign, originals[sign['id']], (0,0,1,0))])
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
    page.locator('#btnPlaceInWs').click()
    page.wait_for_function("() => window.__blocklab.getState().wsItems === 2")
    wait_for_plot(page, design)
    # A user-authored 2-vertex polyline makes this a mixed workspace (Polyline-Only CAD) and exercises the base-DWG merge.
    page.evaluate("__blocklab.setWsTool('polyline'); __blocklab.commitWsPoint(5,7); __blocklab.commitWsPoint(7,8); __blocklab.finishWsDraft(false);")
    check_pdf(page, [(sign, originals[sign['id']], (0,0,1,0)),
                     (design, originals[design['id']], (10,0,1.5,27))], has_line=True)
    name, payload = download(page, page.locator('#btnHdrSec'))
    assert name.lower().endswith('.zip')
    with zipfile.ZipFile(io.BytesIO(payload)) as package:
        positions = json.loads(package.read('placements.json'))
        assert {p['id'] for p in positions} == {sign['id'],design['id']}
        for placement in positions:
            assert placement['source'] == 'sources/'+placement['sha256']+'.dwg'
            assert digest(package.read(placement['source'])) == by_id[placement['id']]['sha256']
        assert len([n for n in package.namelist() if n.startswith('sources/')]) == 2

    # Retain the positive two-source, transform, clip and base drawing tests on non-sign stock.
    page.goto(base + '/blocklab/?parity=independent-package', wait_until='domcontentloaded')
    first = by_id['CT-A24A-TYPE-IV-L']
    select(page, base, first['id'])
    page.locator('#btnPlaceInWs').click()
    page.wait_for_function("id => window.__blocklab.getState().wsItemsList[0]?.catalogId === id", arg=first['id'])
    select(page, base, design['id'])
    details = page.locator('details').filter(has=page.locator('#sdsPrevScaleNum'))
    if not details.evaluate('el=>el.open'):
        details.locator('summary').click()
    for selector, value in [('#sdsPrevScaleNum','1.5'), ('#sdsPrevRotNum','27')]:
        field = page.locator(selector)
        field.fill(value)
        field.press('Tab')
    page.locator('#btnPlaceInWs').click()
    page.wait_for_function("() => window.__blocklab.getState().wsItems === 2")
    page.evaluate("__blocklab.setWsTool('polyline'); __blocklab.commitWsPoint(5,7); __blocklab.commitWsPoint(7,8); __blocklab.finishWsDraft(false);")
    name, payload = download(page, page.locator('#btnHdrSec'))
    assert name.lower().endswith('.zip'), 'The workspace is missing its original catalog DWG dependencies'
    with zipfile.ZipFile(io.BytesIO(payload)) as package:
        main, = [f for f in package.namelist() if '/' not in f and f.lower().endswith('.dwg')]
        host, _ = decode_dwg(page, package.read(main))
        has_user_seg = any(
            tuple(line.dxf.start) == (5,7,0) and tuple(line.dxf.end) == (7,8,0)
            for line in host.modelspace().query('LINE')
        ) or any(
            len(pts := [(round(p[0], 6), round(p[1], 6)) for p in pl.get_points('xy')]) == 2
            and pts[0] == (5.0, 7.0) and pts[1] == (7.0, 8.0)
            for pl in host.modelspace().query('LWPOLYLINE')
        )
        assert host.units == 2 and has_user_seg, 'Workspace base drawing changed'
        placements = {first['sha256']: (first, (0,0,1,0)), design['sha256']: (design, (10,0,1.5,27))}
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


def failure_check(context, base, row, design, signal):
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

        for stock, path, status in [(signal, signal['geometry'], 404), (design, '/blocklab/design-vectors.json.gz', 200)]:
            # Fail a sign fragment and also return a corrupt (HTTP 200) design pack.
            geometry = urljoin(base, path)
            work.route(geometry, lambda route: route.fulfill(status=status, body='Bad plot data'))
            work.goto(base + '/blocklab/?parity=missing-geometry', wait_until='domcontentloaded')
            select(work, base, stock['id'])
            work.locator('#btnRetryBlock').wait_for()
            work.locator('#btnPlaceInWs').click()
            work.wait_for_function("() => /could not place/i.test(document.querySelector('#toast').textContent)")
            assert not work.evaluate('__blocklab.getState().wsItems'), 'Invalid vector data produced substitute stock'
            work.unroute(geometry)
            work.locator('#btnRetryBlock').click()
            wait_for_plot(work, stock)
            work.locator('#btnPlaceInWs').click()
            work.wait_for_function("id => window.__blocklab.getState().wsItemsList[0]?.catalogId === id", arg=stock['id'])
    finally:
        work.close()


def inspect_sign_packs(context, base, records, expected):
    """Decode each exact shipping payload once. No network fallback or native approval."""
    from weight_sign_faces import records as corrections, payload
    root = Path(__file__).resolve().parents[1] / 'data/reference'
    data = b''.join((root / f'sign-supplement.zip.{i:03}').read_bytes() for i in range(1, 12))
    assert digest(data) == 'f21e8da31518527ed74b1492ed80536396beb39c2a716371e2c31377a3f39179'
    spec = json.loads((root / 'native-sign-identity-corrections.json').read_text())
    correction = root / 'native-sign-identity-corrections.zip'
    assert digest(correction.read_bytes()) == spec['archive']['sha256']
    with zipfile.ZipFile(correction) as package:
        overlay = {Path(name).stem: package.read(name) for name in spec['members']
                   if name.startswith('dwg/') and name.endswith('.dwg')}
    from sign_geometry_review import candidate, regression, report
    regression()
    groups = []
    files, errors = {}, []
    with zipfile.ZipFile(root / 'sign-cells.zip') as cells, zipfile.ZipFile(io.BytesIO(data)) as extra:
        for name in cells.namelist():
            if name.lower().endswith('.dwg'):
                files[Path(name).stem] = (cells, name)
        for row in json.loads(extra.read('options.json')):
            files[row['id']] = (extra, row['file'])
        signs = [row for row in records if row['kind'] == 'sign']
        reports = {item[0]:item for item in expected}
        assert len(expected) == len(reports) == len(signs)
        page = context.new_page()
        try:
            for i, row in enumerate(signs):
                identity = row['id']
                if i % 75 == 0:
                    # Bound the decoder's WebAssembly heap between batches.
                    page.goto(base + '/blocklab/?audit='+str(i), wait_until='domcontentloaded')
                try:
                    if identity in overlay:
                        raw = overlay[identity]
                    elif identity in corrections():
                        raw = payload(corrections()[identity], 'cell')
                    else:
                        archive, path = files[identity]
                        raw = archive.read(path)
                    assert digest(raw) == row['sha256'], 'Stored digest differs from published sign'
                    doc, _ = decode_dwg(page, raw)
                    actual = screen_entities(doc, row, compact=True)
                    groups.append((identity, candidate(doc, row)))
                    if actual != reports.get(identity):
                        print('SIGN_FILE', json.dumps(actual, separators=(',', ':'), sort_keys=True))
                        raise AssertionError('Decoded screen changed. Review before publication.')
                except Exception as exc:
                    errors.append((identity, str(exc)[:160]))
                    print('DECODE_FAILED', json.dumps([identity, row['sha256'], type(exc).__name__]))
        finally:
            page.close()
    report(groups)
    print('TOTAL_DECODED', len(signs) - len(errors), 'OF', len(signs))
    assert not errors, errors[:10]


def all_geometry(page):
    result = page.evaluate("""async () => {
      const {blocks} = await BlockLabCatalog.load();
      const response = await fetch('/blocklab/design-vectors.json.gz');
      if (!response.ok) throw Error('Design plot package failed to load: ' + response.status);
      const compressed = new Uint8Array(await response.arrayBuffer());
      const pack = JSON.parse(new TextDecoder().decode(fflate.gunzipSync(compressed)));
      const designs = blocks.filter(row => row.kind !== 'sign');
      if (pack.version !== 1 || Object.keys(pack.records).length !== designs.length)
        throw Error('Design package and published catalog have different membership');
      for (const row of designs) {
        if (pack.records[row.id]?.sha256 !== row.sha256)
          throw Error(row.id + ' did not come from its current catalog DWG');
      }
      let next = 0, entities = 0, paths = 0;
      const arity = {M: 2, L: 2, C: 6, Z: 0};
      async function check() {
        while (next < blocks.length) {
          const row = blocks[next++];
          const response = await fetch(row.geometry);
          if (!response.ok) throw Error(row.id + ' is missing its geometry fragment');
          const bytes = await response.arrayBuffer();
          const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
          const hex = Array.from(hash, v => v.toString(16).padStart(2, '0')).join('');
          if (hex !== row.geometrySha256 || !fflate.gunzipSync(new Uint8Array(bytes)).length)
            throw Error(row.id + ' failed its original geometry checksum or decompression. Expected ' + row.geometrySha256 + ' received ' + hex + ' bytes ' + bytes.byteLength);
          const shapes = await BlockLabCatalog.geometry(row);
          if (!shapes.length) throw Error(row.id + ' has no snap geometry');
          entities += shapes.length;
          const drawing = await BlockLabCatalog.drawing(row);
          if (drawing.id !== row.id || drawing.sha256 !== row.sha256 ||
              drawing.geometrySha256 !== row.geometrySha256)
            throw Error(row.id + ' returned a drawing for a different catalog record');
          if (!drawing.paths?.length) throw Error(row.id + ' has an empty vector drawing');
          for (const path of drawing.paths) {
            if (!['stroke', 'fill'].includes(path.paint) || !path.commands?.length ||
                !path.commands.every(([op, ...coords]) => coords.length === arity[op] && coords.every(Number.isFinite)))
              throw Error(row.id + ' contains an invalid published vector path');
          }
          paths += drawing.paths.length;
        }
      }
      await Promise.all(Array.from({length: 6}, check));
      return [blocks.length, entities, paths, designs.length];
    }""")
    print(f'Authenticated {result[2]:,} vector paths and {result[1]:,} snap entities across all '
          f'{result[0]:,} catalog blocks, including {result[3]:,} DWG-verified design plots.')




def verify_issuer_cart(browser, local):
    """The loopback view omits the library UI. Use the same reserved test
    domain and throwaway sign-in as test_sign_navigation_browser.py. Serve
    only the assembled, local files to this fresh browser context."""
    import secrets
    assert urlsplit(local).hostname in ('localhost', '127.0.0.1', '::1')
    origin = 'https://sds.test'
    sample = secrets.token_hex(12)
    errors = []
    def serve(route):
        request = urlsplit(route.request.url)
        if request.hostname != 'sds.test' or route.request.method != 'GET':
            return route.abort()
        path = request.path
        target = local+path+('?'+request.query if request.query else '')
        response = route.fetch(url=target, max_redirects=0, timeout=60000)
        try:
            if path == '/js/library.js':
                js, count = re.subn("const digest='[0-9a-f]{64}'",
                    "const digest='"+hashlib.sha256(sample.encode()).hexdigest()+"'", response.text())
                assert count == 1
                return route.fulfill(body=js, content_type='application/javascript')
            return route.fulfill(response=response)
        finally:
            response.dispose()
    context = browser.new_context(accept_downloads=True,viewport={'width':1440,'height':900})
    try:
        context.route('**/*',serve)
        tab = context.new_page()
        tab.on('pageerror',lambda e:errors.append((e.name, e.message[:120])))
        tab.set_default_timeout(20000)
        tab.goto(origin+'/signs/cad/#object-markers',wait_until='domcontentloaded')
        tab.locator('#access-code').fill(sample)
        tab.locator('#access button').click()
        tab.locator('#access').wait_for(state='detached')
        exercise_originals(tab,origin)
        # The catalog has ongoing preview traffic. Unload the document once
        # the ZIP checks and the final error message are complete.
        tab.goto('about:blank', wait_until='load')
        assert tab.url == 'about:blank'
        assert not errors, errors
    finally:
        if errors:
            print('ISSUER_PAGE_ERRORS',errors[:4])
        # Worker, cart and image requests may still be crossing the local
        # server when the final negative control finishes. Drain handlers
        # before disposing the request context or starting the next reader.
        context.unroute_all(behavior='wait')
        context.close()


def exercise_originals(tab, base):
    """Positive download and negative identity tests against assembled site bytes."""
    from io import BytesIO
    from zipfile import ZipFile
    from hashlib import sha256
    from xml.etree import ElementTree as ET
    import json
    from pathlib import Path

    def enter(area, codes):
        tab.goto(base+'/signs/?import=1&area='+area, wait_until='domcontentloaded')
        tab.locator('#si-area').wait_for(timeout=20000)
        tab.locator('#si-paste').fill(codes)
        tab.get_by_role('button', name='Check pasted codes', exact=True).click()
        tab.locator('.si-local[data-code] article').first.wait_for(timeout=20000)

    def add(code):
        item = tab.locator('.si-local[data-code="'+code+'"]')
        control = item.get_by_text('Add to schedule', exact=True)
        assert control.count() == 1, (code, item.first.inner_text()[:230])
        control.click()
        assert 'added to cart' in item.inner_text(), code

    assert tab.url.startswith(base+'/signs/cad/')
    chooser = tab.locator('#object-markers')
    print('ISSUER_PAGE', tab.url, tab.title(), tab.locator('#project-library').count(), tab.locator('dialog[data-cart-dialog]').count(), tab.locator('#object-markers').count())
    chooser.wait_for(state='attached', timeout=15000)
    assert chooser.evaluate('el=>el.open'), tab.url
    tab.wait_for_function("document.querySelector('#object-markers .sds-marker-choice button, #object-markers [data-marker-error]')!==null",timeout=15000)
    assert not chooser.locator('[data-marker-error]').count(), chooser.locator('[data-marker-error]').text_content()
    chooser.locator('.sds-marker-choice button').first.wait_for(timeout=15000)
    assert chooser.locator('.sds-marker-choice button').count() == 16
    for width in (390,1440):
        tab.set_viewport_size({'width':width,'height':900})
        assert chooser.evaluate('el=>el.scrollWidth<=el.clientWidth+2')
    chooser.get_by_role('button', name='Add FHWA OM4-3 · 18 × 18 in to schedule',exact=True).click()
    enter('CA', 'G1-4(CA)')
    add('G1-4(CA)')
    enter('TX', 'OM2-1V 6x12\nOM2-1H 12x6\nOM4-3 18x18\nOM3-C 6x18\nOM1-2 24x24')
    for code in ('OM2-1V','OM2-1H','OM4-3'):
        add(code)
    assert not tab.locator('.si-local[data-code="OM3-C"] a[href$=".dwg"]').count()
    wrong = tab.locator('.si-local[data-code="OM1-2"]')
    assert 'no exact listed size' in wrong.inner_text() and not wrong.locator('button').count()
    enter('WA', 'OM4-3 18x18\nOM4-1 18x18')
    add('OM4-3')
    add('OM4-1')
    tab.goto(base+'/signs/?legend=1', wait_until='domcontentloaded')
    panel = tab.locator('#issuer-schedule')
    if not panel.is_visible():
        tab.locator('#library-bar .lib-cart').first.dispatch_event('click')
    panel.wait_for(timeout=15000)
    assert panel.locator('li').count() == 7
    qty = panel.locator('li input').nth(3)
    qty.fill('3')
    qty.press('Tab')
    panel.get_by_text('Include a tool palette',exact=True).click()
    panel.get_by_label('Palette folder').fill(r'C:\CAD\Signs')
    export = panel.get_by_text('Save legend + DWGs',exact=True)
    with tab.expect_download(timeout=45000) as pending:
        export.click()
        panel.locator('[role=status]').filter(has_not_text='Checking').wait_for(timeout=35000)
        assert 'Saved legend' in panel.locator('[role=status]').inner_text(), panel.locator('[role=status]').inner_text()
    blob = Path(pending.value.path()).read_bytes()
    with ZipFile(BytesIO(blob)) as package:
        assert len(package.namelist()) == len(set(package.namelist()))
        inventory = json.loads(package.read('placements.json'))
        assert inventory['uniqueDWGs'] == 3 and not inventory['nativeVerified']
        baseline, *rows = inventory['rows']
        assert baseline['line']['area']=='FHWA' and baseline['path']==rows[3]['path']
        assert baseline['sourceFile']['face']==rows[3]['sourceFile']['face']
        assert len(rows) == 6 and rows[2]['qty'] == 3
        assert (rows[1]['rotation'],rows[2]['rotation']) == (0,90)
        assert rows[1]['path'] == rows[2]['path'] == 'individual/OM2-1V.dwg'
        assert rows[3]['path'] == 'individual/OM4-3.dwg'
        assert rows[0]['path'] == 'individual/G1-4(CA).dwg'
        assert rows[0]['sourceFile']['purpose']=='Legend cell' and not rows[0]['matchedSize']
        assert rows[2]['sourceFile']['purpose']=='Full-size marker' and rows[2]['matchedSize']
        assert rows[0]['sourceFile']['findings']['type INSERT'] > 0
        assert rows[4]['line']['area']=='WA' and rows[4]['path'] == None
        assert rows[5]['path'] is None
        for row in rows:
            if row['path']:
                original = package.read(row['path'])
                assert sha256(original).hexdigest() == row['sourceFile']['sha256']
                assert original[:6] in (b'AC1015',b'AC1018')
        assert len([p for p in package.namelist() if p.lower().endswith('.dwg')])==3
        legend = package.read('legend.html').decode()
        assert '90°' in legend and 'No matched SDS DWG' in legend and 'Signfab.pdf#page=325' in legend
        assert 'Manuals and rules' in legend and '2026-11-18' in legend
        assert legend.count('<svg ') == 4 and 'rotate(90)' in legend
        assert legend.count('<path ') == 10
        assert b'OM2-1H' in package.read('schedule.csv')
        palette = ET.fromstring(package.read('TOOL-PALETTES/Palettes/SDS-SIGNS.atc'))
        blocks = palette.findall('.//Block')
        assert len(blocks) == 3
        assert {b.findtext('BlockName') for b in blocks} == {'G1-4(CA)','OM2-1V','OM4-3'}
        for block in blocks:
            assert block.findtext('Scale')=='1' and block.findtext('Explode')=='0'
            assert block.findtext('SourceFile') == 'C:\\CAD\\Signs\\individual\\'+block.findtext('BlockName')+'.dwg'
    tab.route('**/downloads/sign-markers/OM2-1V.dwg',lambda route:route.fulfill(body=b'AC1018corrupt'))
    export.click()
    panel.locator('[role=status]').filter(has_text='File changed').wait_for(timeout=15000)
    tab.unroute('**/downloads/sign-markers/OM2-1V.dwg')
    print('ISSUER_PACKAGE', '7 selections, 3 DWGs, 3 tools, SHA256, exact rotation, unsupported row and corrupt file checks passed')


def engineering_review(browser, base, prefix=''):
    """Run the complete component and evidence pages on the assembled local release."""
    tab = browser.new_page()
    try:
        errors = []
        tab.on('pageerror', lambda error: errors.append(str(error)))
        # Exercise the actual public entry point before the separate 80-case test harness.
        tab.goto(base + '/engineering/?check=TX03&city=dallas', wait_until='domcontentloaded')
        if tab.locator('#access[open]').count():
            raise PermissionError('Internal library sign-in required')
        tab.locator('.df-result[data-area="TX"] .df-main').first.wait_for(timeout=45000)
        assert tab.locator('#detail-area').input_value() == 'TX'
        assert not tab.locator('#project-review,#owner,#matrix,#caseid,#nav,#date').count()
        print(prefix+'PUBLIC_FINDER_DALLAS PASS')
        if prefix:
            # The public application has no QA dashboard or project form.
            tab.goto(base + '/engineering/?check=OR03&run=evidence', wait_until='domcontentloaded')
            assert tab.locator('#detail-area').input_value() == 'OR'
            assert not tab.locator('#project-review,#owner,#matrix,#caseid,#evidenceRun').count()
            print(prefix+'RETIRED_LINK_SEARCH PASS')
            return
        assert urlsplit(base).hostname in {'localhost', '127.0.0.1', '::1'}
        # Only the test document is supplied locally. Load the candidate build's
        # scripts, source registers and drawing files for the full 80-case review.
        fixture = Path(__file__).resolve().parent/'fixtures/engineering-review.html'
        route = base + '/engineering/?check=OR03&run='
        # The CO07 and TX07 calculation reset tests navigate child frames.
        # Route only the test forms, after testing both retired public links.
        def review_document(request):
            request.fulfill(path=fixture, content_type='text/html')
        for suffix in ('evidence', 'all'):
            tab.route(route+suffix, review_document)
        for case in ('TX07', 'CO07'):
            tab.route(base + '/engineering/?check=' + case + '&city=**', review_document)
        print(prefix+'ENGINEERING_TEST_FIXTURE', 'pipeline/fixtures/engineering-review.html')
        tab.goto(route + 'evidence', wait_until='domcontentloaded')
        if tab.locator('#access[open]').count():
            raise PermissionError('Internal library sign-in required')
        tab.locator('#evidenceSave').wait_for(state='visible', timeout=90000)
        rows = tab.locator('#decisions details').evaluate_all(
            "rows=>rows.map(r=>[r.dataset.case,r.querySelector('summary').textContent.split(' · ')[1]])")
        assert len(rows) == len(dict(rows)) == 80
        inspected = tab.evaluate("""async () => {
          const response = await fetch('/data/sign-block-options.json');
          if (!response.ok) throw Error('Sign catalog not served');
          const rows = await response.json(), ids = new Set();
          for (const {id, file, sha256} of rows) {
            const report = await window.SDSSignInspection(encodeURI(file), id);
            if (report[0] !== id || report[1] !== sha256 || !Object.keys(report[6]).length)
              throw Error('Missing or unrelated report for '+id);
            ids.add(id);
          }
          const wrong = await window.SDSSignInspection(encodeURI(rows[0].file), rows[1].id).catch(()=>null);
          if (wrong) throw Error('Wrong sign identity resolved');
          return [rows.length, ids.size];
        }""")
        print(prefix+'SIGN_FILE_REPORTS', inspected)
        assert inspected == [2065, 2065]
        print('PUBLIC_CASES' if prefix else 'ENGINEERING_REVIEW', json.dumps(rows, separators=(',', ':')))
        print(prefix+'ENGINEERING_TOTALS', tab.locator('#decisionCount').inner_text())
        investigation = [key for key, status in rows if status not in {'Open', 'Criterion met'}]
        if investigation:
            for key in investigation:
                print(key, tab.locator('#decisions details[data-case="' + key + '"] .warn').text_content()[:200])
        assert not investigation, investigation
        tab.goto(route + 'all', wait_until='domcontentloaded')
        tab.locator('#export').wait_for(state='visible', timeout=90000)
        cases = tab.locator('#cases summary').all_text_contents()
        assert len(cases) == 80
        failed = [label for label in cases if 'Review required' in label]
        assert not failed, failed
        assert not errors, errors
        if not prefix:
            # Test the generated catalog and actual lazy importer, independently
            # of the small records used by the responsive shell fixture.
            result = tab.evaluate("""async () => {
              const {makeCatalog,scanLines,planText}=await import('/js/sign-import-parser.mjs');
              const options=await (await fetch('/data/sign-block-options.json')).json();
              const catalog=makeCatalog(options);
              let multiple=0, explicit=0;
              for(const [code,group] of catalog.exact){
                const hit=scanLines([code],catalog).find(r=>r.key===code);
                if(!hit)continue;
                if(group.size>1){
                  multiple++;
                  if(hit.selected||hit.status!=='ambiguous')throw Error('Ambiguous selection '+code);
                }
                if(hit.selected){
                  if(hit.choices.length!==1||!group.has(hit.selected))throw Error('Wrong block '+code);
                  explicit++;
                }
              }
              const [mod]=scanLines(['R9-3(MOD)(2)'],catalog);
              if(mod.choices.length||mod.selected||mod.status!=='unmatched')throw Error('Parent substitution');
              const run=(str,y)=>({str,width:46,transform:[10,0,0,10,20,y]});
              const paired=planText([run('R2-6qP_CO',30),run('24" x 36"',15),run('OM3-a',60)],1,true);
              if(!paired.includes('R2-6qP_CO 24" x 36"')||!paired.includes('OM3-a'))throw Error('Lost printed size');
              return [options.length,catalog.exact.size,multiple,explicit];
            }""")
            print('PLAN_CATALOG_REVIEW',result)
            assert result[0]==2065 and result[2]>0 and result[3]>0
            tab.goto(base + '/signs/?import=1&area=AZ', wait_until='domcontentloaded')
            tab.locator('#si-area').wait_for(timeout=15000)
            assert tab.locator('#si-area').input_value() == 'AZ'
            tab.locator('#si-paste').fill('OM3-a 24x96\nR9-3(MOD)(2)')
            tab.get_by_role('button',name='Check pasted codes',exact=True).click()
            tab.locator('.si-local[data-code="OM3-a"] a').first.wait_for(timeout=15000)
            assert '24x96 · listed size' in tab.locator('.si-local[data-code="OM3-a"]').inner_text()
            assert tab.locator('.si-local[data-code="R9-3(MOD)(2)"]').count() == 1
            assert not tab.locator('.si-local[data-code="R9-3(MOD)(2)"] a').count()
            assert not tab.locator('#sign-import-root input[type=checkbox]').count()
            print('PLAN_IMPORT_PAGE AZ marker and numbered hold PASS')
        print(prefix+'ENGINEERING_COMPONENTS 80/80 completed with the built catalog. No native clearance.')
    finally:
        tab.close()


def run(base, chrome, check_every_geometry=False):
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=chrome or None, args=['--no-sandbox', '--disable-dev-shm-usage'])
        try:
            context = browser.new_context(accept_downloads=True, viewport={'width': 1400, 'height': 920})
            context.add_init_script(PROBE)
            page = context.new_page()
            records = fetch(page, base + '/data/blocklab-catalog.json').json()['blocks']
            previews = {urlsplit(urljoin(base, r['preview'])).path for r in records}
            forbidden = []

            def abort_image(route):
                forbidden.append(route.request.url)
                route.abort()
            context.route(lambda url: urlsplit(url).path in previews, abort_image)
            page.goto(base + '/blocklab/', wait_until='domcontentloaded')
            samples = sample_records(records)
            register = fetch(page, base + '/js/sign-companion-holds.json').json()
            flags = register['holds'] + [row for row in register['decoded'] if row[6]]
            ids = {item[0] for item in flags}
            hashes = {item[1] for item in flags}

            def held(row):
                return row['id'] in ids or row['sha256'] in hashes

            assert held(samples[0]), 'STOP inspection record unexpectedly missing'
            originals = {}
            for row in samples:
                button = select(page, base, row['id'])
                check_catalog_links(page, base, row)
                native = checked_download(page, button, row)
                assert not forbidden, f'{row["id"]}: drawing requested the catalog thumbnail {forbidden[0]}'
                paths = originals[row['id']] = native_art(page, row, native)
                cam = check_canvas(page, row, paths)
                if row['code'] == 'R2-1(35)':
                    magnified_canvas(page, row, paths, cam)
                if row['id'] in ('PM-BIKE-XING-GREEN-5FT', 'SV-IRRIGATION-CONTROL-VALVE'):
                    isolated = context.new_page()
                    try:
                        select(isolated, base, row['id'])
                        isolated.locator('#btnPlaceInWs').click()
                        isolated.wait_for_function('() => __blocklab.getState().wsItems === 1')
                        check_pdf(isolated, [(row, paths, (0, 0, 1, 0))])
                    finally:
                        isolated.close()
            check_speed_faces(samples, originals)
            family_size = family_check(page, base, records, held)
            failure_check(context, base, next(r for r in samples if r['id'] == 'CT-A24A-TYPE-IV-L'),
                          next(r for r in samples if r['id'] == 'PM-ARROW-SET-DYN'), samples[0])
            source_only_check(page, base)
            block_name = workspace_check(page, base, records, originals)
            assert not forbidden, f'BlockLab requested catalog image assets while drafting: {forbidden[:3]}'
            assert not page.evaluate('window.stockRasterCalls'), 'Workspace drew a stock block as a raster'
            print(f'{len(samples)} canvas plots match decoded original DWGs. Verified {family_size} archive members, '
                  f'{block_name} original sources and placement, vector PDFs, high zoom, project guards, failed fetch/hash and retry.')
            if check_every_geometry:
                if urlsplit(base).hostname in {'localhost', '127.0.0.1', '::1'}:
                    verify_issuer_cart(browser, base)
                    from marker_public import check_public_markers
                    check_public_markers(page, base, fetch, decode_dwg, screen_entities)
                    from marker_review import measure_source, review
                    from itd_review import review_itd
                    if os.environ.get("GITHUB_EVENT_NAME") == "pull_request":
                        from marker_public import check_deployed_markers
                        check_deployed_markers(page, fetch)
                        review_public_base(browser)
                        from fhwa_letter_review import verify_letters
                        verify_letters()
                        from fhwa_size_review import verify_sizes
                        verify_sizes()
                        from ada_sign_review import verify_ada
                        verify_ada()
                        from colorado_sign_review import verify_colorado
                        verify_colorado()
                        from washington_sign_review import verify_washington
                        verify_washington()
                        from wa_dwg_review import inspect_originals
                        inspect_originals(page, decode_dwg, screen_entities)
                        from arizona_sign_review import verify_az
                        verify_az()
                        from texas_sheet_review import verify_texas_sheets
                        verify_texas_sheets()
                        from florida_special_review import verify_florida_special
                        verify_florida_special()
                        from taper_sources import verify_taper_pages
                        verify_taper_pages()
                        from wsdot_plan_review import verify_wsdot_plans
                        verify_wsdot_plans()
                        from tempe_review import review_tempe
                        review_tempe(page, decode_dwg, screen_entities)
                        from marker_color_review import compare
                        compare(page, decode_dwg, screen_entities)
                        from fhwa_sign_review import review_releases
                        review_releases()
                        from fdot_review import audit
                        audit(browser, base)
                        from agency_original_review import verify_original_drawings
                        verify_original_drawings(browser, base, decode_dwg, screen_entities)
                    from el_prado_review import check_el_prado
                    check_el_prado(browser, base)
                    from district_review import check_district
                    check_district(browser)
                    from utah_review import check_utah_originals
                    check_utah_originals(browser)
                    from bicycle_review import check_bicycle_guide
                    check_bicycle_guide(browser)
                    check_dc_dictionary(page)
                    review_itd()
                    if os.environ.get("GITHUB_EVENT_NAME") != "pull_request":
                        measure_source()
                    review(page, decode_dwg, screen_entities)
                    engineering_review(browser, base)
                all_geometry(page)
                inspect_sign_packs(context, base, records, register['decoded'])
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
    parser.add_argument('--all-geometry', action='store_true', help='Verify every stock vector drawing and snap fragment')
    args = parser.parse_args()
    if args.site_root:
        with serve_site(args.site_root, args.shard_origin) as base:
            run(base, args.chrome, args.all_geometry)
    else:
        if args.shard_origin:
            parser.error('--shard-origin is only valid with --site-root')
        run(args.base_url.rstrip('/'), args.chrome, args.all_geometry)
