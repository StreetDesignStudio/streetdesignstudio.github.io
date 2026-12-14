"""Exercise the LA map with its actual release and local vendor bundle or a deployed URL."""
from pathlib import Path
import os,json,re,tempfile
from playwright.sync_api import sync_playwright, expect

def check(base,artifacts):
    with sync_playwright() as p:
        chromium=p.chromium.launch(executable_path=os.environ.get('CHROME_PATH') or None,
            args=['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
        for width in (1440,390):
            page=chromium.new_page(viewport={'width':width,'height':900},accept_downloads=True)
            errors=[]
            page.on('pageerror',lambda err:errors.append(str(err)))
            if '127.0.0.1' in base:page.route(re.compile(r'^https://'),lambda route:route.abort())
            def visit(query):
                page.goto(base+query,wait_until='domcontentloaded',timeout=60000)
                page.wait_for_function("window.SSSMap?.ready",timeout=45000)
                page.wait_for_selector('#la-review',timeout=7000)
            visit('?r=burpas_curbs&boundaries=0')
            expect(page.locator('#hud-layers')).to_have_text('1 layer')
            expect(page.locator('#layer-rows [data-on] [data-row=curbs]')).to_have_count(1)
            expect(page.locator('#layer-rows [data-row=curbs] [data-part]')).to_have_count(0)
            assert page.evaluate("""()=>{
              const layers=SSSMap.controllers.panel.exportLayers();
              return layers.length===1 && layers[0].name==='Curb line' &&
                ['reference-curbs','reference-burpas_curbs','reference-osm_kerbs']
                  .every(id=>layers[0].members.some(s=>s.id===id));
            }""")
            visit('')
            panel=page.locator('#la-panel')
            def action(name):panel.get_by_role('button',name=name,exact=True).click(timeout=5000)
            def reached(key):
                expect(page.locator('[data-reach='+key+']')).to_have_attribute('aria-pressed','true')
                assert page.evaluate('SSSMap.controllers.laScope.getReach()')==key
            reached('city')
            page.click('[data-reach=neighbors]');reached('neighbors')
            page.click('#la-inventory')
            areas=panel.locator('[aria-label="Inventory area"] option')
            expect(areas).to_have_count(30)
            assert 'Simi Valley' in areas.all_text_contents()[-1] or any('Simi Valley' in v for v in areas.all_text_contents())
            page.click('[data-reach=county]');reached('county')
            page.click('#la-inventory');expect(areas).to_have_count(90)
            assert not any('Simi Valley' in v for v in areas.all_text_contents())
            page.go_back();reached('neighbors')
            page.click('#map-reset');reached('city')
            page.click('#la-review')
            pavement=panel.locator('[data-pavement-status]')
            expect(pavement).to_contain_text('0 of 10,714')
            pavement.locator('summary').click()
            expect(pavement.locator('tbody tr')).to_have_count(11)
            assert pavement.locator('table').evaluate('table=>table.scrollWidth<=document.querySelector("#la-panel").clientWidth')
            action('Inspect approaches')
            panel.get_by_placeholder('Find a cross street or node ID').fill('Westwood Blvd')
            panel.get_by_role('button',name='Westwood Blvd ×').first.click()
            panel.get_by_label('Check',exact=True).select_option('crosswalk')
            panel.locator('textarea').fill('Replay test. No inspection claim.')
            action('Save draft')
            expect(panel.get_by_text('Draft saved. Independent review pending.')).to_be_visible()
            with page.expect_download() as d:action('Export drafts')
            payload=json.loads(d.value.path().read_bytes())
            assert len(payload['drafts'])==1 and payload['drafts'][0]['target']['category']=='crosswalk'
            (artifacts/f'drafts-{width}.json').write_text(json.dumps(payload))
            page.screenshot(path=artifacts/f'approach-{width}.png')
            page.keyboard.press('Escape');expect(panel).to_be_hidden()
            page.click('#la-review');action('Inspect curb flags')
            panel.locator('[aria-label="Curb flag"]').select_option('offset_review')
            panel.get_by_role('button',name=' ft · ').first.click(timeout=6000)
            assert 'Over 15 ft' in panel.inner_text()
            page.screenshot(path=artifacts/f'curb-{width}.png')
            action('Aerial');action('Plan')
            page.click('#map-reset');reached('city')
            assert page.evaluate('SSSMap.map.getSource("sds-check-pin")._data.features.length')==0
            page.click('#la-review');action('Record an observation')
            panel.locator('input[name=category]').fill('signal equipment')
            panel.locator('textarea').fill('Test observation')
            action('Save draft')
            assert page.evaluate('JSON.parse(localStorage.getItem("sds.review.drafts.1"))[1].target.category')=='signal equipment'
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
            visit('?reach=county#17/34.0600/-118.3000');reached('county')
            assert abs(page.evaluate('SSSMap.map.getZoom()')-17)<.1
            visit('?city=0666000');expect(page.locator('[data-reach][aria-pressed=true]')).to_have_count(0)
            visit('?review=WES-642818330-184235772&boundaries=0')
            arm=panel.locator('[aria-label="Select approach"]')
            expect(arm).to_be_visible()
            arm.select_option('WES-642818330-184235772-02')
            expect(panel).to_contain_text('540 ft')
            expect(panel).to_contain_text('340 ft')
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
            page.screenshot(path=artifacts/f'intersections-{width}.png')
            action('Open approach checklist')
            assert panel.locator('[aria-label="Approach"]').input_value()=='WES-642818330-184235772-02'
            action('‹ Back')
            action('Open far end at Holman Ave')
            assert arm.input_value()=='WES-642849640-184191782-03'
            action('Open far end at Ohio Ave')
            action('Inspect transition')
            panel.locator('textarea').fill('Synthetic extent for UI test only')
            panel.get_by_label('Lane count at that point').fill('4')
            action('Save draft')
            expect(panel).to_contain_text('Enter the measured end')
            end=panel.get_by_label('Observed transition end')
            end.fill('541')
            assert end.evaluate('n=>!n.checkValidity()')
            end.fill('350')
            end.press('Tab')
            action('Add marking at transition')
            panel.get_by_label('Offset from guide').fill('-8.25')
            panel.get_by_label('Outward heading').fill('144.6')
            action('Save draft')
            expect(panel.get_by_text('Draft saved. Independent review pending.')).to_be_visible()
            with page.expect_download() as d:action('Export drafts')
            payload=json.loads(d.value.path().read_bytes())
            t=payload['drafts'][-1]['target']
            assert len(payload['drafts'])==3 and t['type']=='transition' and t['station_ft']==350 and t['lanes']==4
            assert t['leg']=='WES-642818330-184235772-02' and t['lines']==[dict(pattern='solid_white',offset_ft=-8.25,heading_deg=144.6)]
            assert 'Synthetic' not in page.url and 'station_ft' not in page.url
            (artifacts/f'transition-{width}.json').write_text(json.dumps(payload))
            action('Return to queue')
            expect(panel).to_contain_text('1 local draft')
            visit('?review=WES-642719547-184406086')
            expect(panel).to_contain_text('Possible split junction')
            action('Check possible crossing at Wilshire Blvd')
            expect(panel).to_contain_text('Resolve connectivity')
            action('Inspect transition')
            expect(panel.get_by_label('Observed transition end')).to_have_count(0)
            action('‹ Back')
            action('‹ Intersections')
            action('Unlinked paths and forks')
            action('Sunset Blvd · 257 ft without a junction')
            assert page.evaluate('SSSMap.map.getSource("sds-check-pin")._data.features[1].geometry.type')=='LineString'
            page.keyboard.press('Escape')
            expect(panel).to_be_hidden()
            assert 'review=' not in page.url
            visit('?review=SUN-647474843-185823007')
            expect(panel).to_contain_text('Hollywood Blvd / Sunset Dr')
            page.screenshot(path=artifacts/f'hollywood-{width}.png')
            assert not errors,errors
            print('PASS',width,'asset layers, scope, deep links, pavement status, review, export, persistence, isolation',flush=True)
            page.close()
        chromium.close()

if __name__=='__main__':
    with tempfile.TemporaryDirectory() as tmp:
        check(os.environ.get('SDS_MAP_URL','http://127.0.0.1:8000/map/'),Path(os.environ.get('SDS_ARTIFACTS',tmp)))
