"""Open real public catalog pages and compare their stock CAD plots with the BlockLab renderer."""
import argparse
import os
from contextlib import contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import sync_playwright


@contextmanager
def serve(directory):
    class Handler(SimpleHTTPRequestHandler):
        def log_message(self, *_args):
            pass

    with ThreadingHTTPServer(('127.0.0.1', 0), partial(Handler, directory=directory)) as server:
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield 'http://127.0.0.1:' + str(server.server_port)
        finally:
            server.shutdown()
            thread.join()


# Use the catalog's immutable record, independent of the ID reported by the visible canvas.
# Repaint its paths into a fresh buffer and compare every pixel, including ACI colors and lettering.
COMPARE = """async (canvas, id) => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const model = await BlockLabCatalog.drawing(id);
    const ctx = canvas.getContext('2d'), matrix = ctx.getTransform();
    const reference = document.createElement('canvas');
    reference.width = canvas.width; reference.height = canvas.height;
    const ref = reference.getContext('2d');
    ref.fillStyle = '#f6f5f0'; ref.fillRect(0, 0, reference.width, reference.height);
    const width = canvas.clientWidth, height = canvas.clientHeight, [x0,y0,x1,y1] = model.bounds;
    const padding = Math.min(16,.07*Math.min(width,height));
    const fit = Math.min((width-2*padding)/Math.max(x1-x0,1e-12),(height-2*padding)/Math.max(y1-y0,1e-12));
    // Canvas getTransform returns floats; recover the gallery's three-decimal zoom before setting paper hairlines.
    const zoom = Math.round(1000*matrix.a/(canvas.width/width)/fit)/1000;
    const scale = fit*zoom;
    ref.setTransform(canvas.width/width,0,0,canvas.height/height,0,0);
    ref.translate(width/2,height/2);
    ref.scale(scale,-scale);
    ref.translate(-(x0+x1)/2,-(y0+y1)/2);
    BlockLabCatalog.paint(ref, model, {foreground:'#000000',background:'#f6f5f0',unitsPerPixel:1 / scale});
    const bytes = c => c.getImageData(0,0,canvas.width,canvas.height).data;
    const got = bytes(ctx), expected = bytes(ref);
    let different = 0, ink = 0;
    for (let i=0;i<got.length;i+=4) {
        if (got[i] !== 246 || got[i+1] !== 245 || got[i+2] !== 240) ink++;
        if (got[i] !== expected[i] || got[i+1] !== expected[i+1] ||
            got[i+2] !== expected[i+2] || got[i+3] !== expected[i+3]) different++;
    }
    return {different, ink, scale, upright:matrix.a>0 && matrix.d<0 && matrix.b===0 && matrix.c===0};
}"""


def check_plot(holder, identity):
    holder.evaluate("""e => { for(let n=e;n;n=n.parentElement) if(n.tagName==='DETAILS') n.open=true; }""")
    holder.scroll_into_view_if_needed()
    canvas = holder.locator(f'canvas[data-catalog-drawing="{identity}"]')
    canvas.wait_for()
    result = canvas.evaluate(COMPARE, identity)
    assert result['different'] == 0 and result['ink'] > 4 and result['upright'], (identity, result)
    return result['scale']


def run(base, chrome):
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=chrome, args=['--no-sandbox','--disable-dev-shm-usage'])
        context = browser.new_context(viewport={'width':1200,'height':780})
        # A plot must still render with every catalog preview image blocked.
        context.route('**/figs/cad-blocks/*.webp', lambda route: route.abort())
        context.route('**/block-previews/**/*.svg', lambda route: route.abort())
        page = context.new_page()
        page.set_default_timeout(15000)
        page.set_default_navigation_timeout(60000)
        def goto(path):
            page.goto(base + path, wait_until='domcontentloaded')

        goto('/signs/cad/')
        # Scroll the catalog row into layout before querying its controls.
        # Filtering by visibility first races content-visibility: auto on a cold load.
        first = page.locator('.cad-records > li').first
        first.scroll_into_view_if_needed()
        assert first.is_visible()
        sign = first.locator(':scope > .cad-file-action [data-cart-select]').get_attribute('data-cart-select')
        assert sign == 'fp-signs-block-14235'
        download = first.locator(':scope > .cad-file-action a[download]')
        assert download.get_attribute('href').endswith('/END-WORK-ZONE.dwg')
        check_plot(first.locator(':scope > .cad-preview'), sign)
        def check_identities(kind, selector, attribute):
            listed = page.locator(selector).evaluate_all('(nodes, attr) => nodes.map(n=>n.getAttribute(attr))',attribute)
            published = page.evaluate('async kind => (await BlockLabCatalog.load()).blocks.filter(r=>r.kind===kind).map(r=>r.id)',kind)
            assert sorted(listed) == sorted(published), f'{kind} catalog controls differ from the BlockLab manifest'

        check_identities('sign','.cad-records [data-cart-select]','data-cart-select')
        assert page.locator('.cad-records canvas').count() < 100

        goto('/signs/r2-1/')
        native = 'fp-signs-6f49'
        face = page.locator('.sdetail-img img').first
        assert face.get_attribute('src') == '/signs/R2-1.svg'
        assert page.locator('.sdetail-img .sign-art-caption').inner_text() == 'Sign face artwork'
        face.click()
        lightbox = page.locator('.sss-lb.open')
        assert lightbox.locator('.sss-lb-cap').inner_text().startswith('Sign face artwork')
        assert lightbox.locator('.sss-lb-img').is_visible()
        assert not lightbox.get_by_text('Open in BlockLab').is_visible()
        page.keyboard.press('Escape')

        fifteen = 'fp-signs-1b8b4'
        pick = page.locator('[data-primary-cad] [data-cart-select="' + fifteen + '"]')
        pick.evaluate('e=>{for(let n=e;n;n=n.parentElement)if(n.tagName==="DETAILS")n.open=true}')
        pick.check()
        page.evaluate('window.SSSSignCart.open()')
        sign_cart = page.locator('dialog[data-cart-dialog][open]')
        check_plot(sign_cart.locator('[data-legend-cell][data-record-id="' + fifteen + '"]'),fifteen)
        sign_cart.locator('[data-cart-close]').click()

        speed = page.locator('.mfig a[href="/figs/cad-blocks/speed-35.webp"]').first
        check_plot(speed,native)
        speed.click()
        first_scale = check_plot(lightbox,native)
        lightbox.locator('[data-lb="zin"]').click()
        assert check_plot(lightbox,native) > first_scale
        assert lightbox.locator('[data-cad-source]').get_attribute('href').endswith('/speed-35.webp')
        editor = lightbox.get_by_role('link',name='Open in BlockLab')
        assert editor.get_attribute('href') == '/blocklab/#catalog/' + native
        editor.click()
        page.wait_for_function('id => window.__blocklab?.getState().selectedSignCode === id', arg=native)

        goto('/markings/cad/#ct-a24a-type-iv-r')
        card = page.locator('#ct-a24a-type-iv-l')
        check_plot(card,'CT-A24A-TYPE-IV-R')
        check_identities('marking','.block-card [data-block-add]','data-block-add')
        card.locator('.block-zoom').click()
        viewer = page.locator('dialog.block-viewer[open]')
        check_plot(viewer,'CT-A24A-TYPE-IV-R')
        assert viewer.get_by_role('link',name='Download DWG').get_attribute('href').endswith('CT-A24A-TYPE-IV-R.dwg')
        assert viewer.get_by_role('link',name='Open in BlockLab').get_attribute('href').endswith('/CT-A24A-TYPE-IV-R')
        viewer.get_by_role('button',name='Add to cart').click()
        assert viewer.get_by_role('button',name='In cart · remove').is_visible()
        viewer.get_by_role('button',name='Close').click()
        page.locator('.bc-launch').click()
        block_cart = page.locator('.bc-drawer')
        check_plot(block_cart.locator('.bc-thumb'), 'CT-A24A-TYPE-IV-R')
        block_cart.get_by_role('button',name='Close cart').click()
        card.get_by_role('combobox').select_option('CT-A24A-TYPE-IV-L')
        check_plot(card,'CT-A24A-TYPE-IV-L')
        assert card.locator('a[download]').count() == 2

        goto('/signals/cad/')
        for identity in ['CT-ES1A-AB','SV-MANHOLE-DYN']:
            design = page.locator('#' + identity.lower())
            check_plot(design,identity)
            design.locator('.block-zoom').click()
            check_plot(viewer,identity)
            assert viewer.get_by_role('link',name='Open in BlockLab').get_attribute('href').endswith('/'+identity)
            viewer.locator('.bv-details summary').click()
            assert viewer.locator('.bv-details img').get_attribute('src').endswith('.svg')
            radios = viewer.get_by_role('radio')
            if radios.count() > 1:
                radios.last.click()
                assert radios.last.get_attribute('aria-checked') == 'true'
                check_plot(viewer,identity)
            viewer.get_by_role('button',name='Close').click()

        check_identities('signal','.block-card [data-block-add]','data-block-add')

        goto('/signs/')
        tile = page.locator('.scard:has(.simg img[src="/figs/cad-blocks/mutcd-sheet-r1-3-11faa.webp"])').first
        check_plot(tile,'mutcd-sheet-r1-3-11faa')
        assert tile.get_attribute('href').startswith('/signs/')
        page.locator('#sq').fill('R3-7(LT)(MOD)')
        modified = page.locator('.scard[data-code="R3-7"]')
        check_plot(modified, '3346-legacy-1036293')
        page.locator('#sq').fill('')
        assert modified.locator('.simg img').get_attribute('src').startswith('/signs/')
        assert not modified.locator('canvas').count()

        # The card now opens a visual chooser. Verify the selected face and
        # the live variant destination before comparing its hover preview.
        page.locator('.sign-tile:has(.scard[data-code="R2-1"]) .designs').click()
        options = page.locator('dialog.sign-chooser .choice-btn')
        assert options.count() == 9
        thirty_five = options.filter(has_text='35 mph')
        check_plot(thirty_five, native)
        thirty_five.click()
        hover = page.locator('a.scard[href="/signs/r2-1/#plan-r2-135"]')
        check_plot(hover, native)
        def hover_link(link):
            page.mouse.move(1,1)
            link.evaluate('e=>e.scrollIntoView({block:"center",behavior:"instant"})')
            page.evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))')
            link.hover()
        hover_link(hover)
        tip = page.locator('.pv-tip.on')
        check_plot(tip, native)
        hover_link(page.locator('a.scard[href="/signs/r1-1/"]').first)
        tip.locator('img[src="/signs/R1-1.svg"]').wait_for()
        assert not tip.locator('canvas').count()

        # Reject changed geometry, clearly surface it in the zoom viewer, then recover in place.
        identity = 'official-r2-1'
        fragment = '**/data/cad-sign-entities/' + identity + '.dxf.gz'
        context.route(fragment,lambda route:route.fulfill(status=200,body=b'changed asset'))
        goto('/signs/r2-1/')
        zoom = page.locator('[data-primary-cad] .cad-local-row:has([data-cart-select="official-r2-1"]) > .cad-preview')
        zoom.click()
        retry = lightbox.get_by_role('button',name='Try again')
        retry.wait_for()
        assert not lightbox.locator('canvas[data-catalog-drawing]').count()
        assert not lightbox.get_by_text('Open in BlockLab').is_visible()
        context.unroute(fragment)
        retry.click()
        check_plot(lightbox,identity)

        static = browser.new_context(java_script_enabled=False)
        fallback = static.new_page()
        fallback.goto(base + '/markings/cad/', wait_until='domcontentloaded')
        link = fallback.locator('#ct-a24a-type-i-10ft .block-zoom')
        link.scroll_into_view_if_needed()
        preview = link.locator('img')
        preview.wait_for(state='visible', timeout=60000)
        assert preview.evaluate('img => img.decode().then(() => img.naturalWidth > 0)')
        assert fallback.locator('#ct-a24a-type-i-10ft a[download]').get_attribute('href').endswith('.dwg')
        browser.close()
    print('Catalog CAD previews passed across signs, markings, signals and survey, including zoom, native links, handedness and retry.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument('--site-root',type=Path)
    group.add_argument('--base-url')
    parser.add_argument('--chrome',default=os.environ.get('CHROME_BIN'))
    args=parser.parse_args()
    if args.site_root:
        with serve(args.site_root) as origin:
            run(origin,args.chrome)
    else:
        run(args.base_url.rstrip('/'),args.chrome)
