import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
const {chromium} = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({executablePath: process.env.CHROME_BIN});
const origin = 'https://streetdesignstudio.github.io';
const caller = origin + '/signs/r1-1/?compare=1#official-r1-1';
const editor = origin + '/blocklab/';
const routes = ['/guides/','/signs/','/cad/','/#tools'];
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(30000);
  const errors = [];
  page.on('pageerror', e => { errors.push(e.message); console.error(e.message); });
  await page.route(origin + '/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/signs/r1-1/') return route.fulfill({contentType:'text/html', body:'<a href="/blocklab/#catalog/official-r1-1">BlockLab</a>'});
    if (['/blocklab/', '/blocklab/sds-shell.css','/blocklab/sds-shell.js','/js/library.css'].includes(path)) {
      return route.fulfill({path:fileURLToPath(new URL('../public' + (path === '/blocklab/' ? path+'index.html' : path), import.meta.url))});
    }
    return route.continue();
  });
  await page.goto(caller);
  await page.locator('a').click();
  await page.waitForURL(editor+'#catalog/official-r1-1');
  await page.waitForFunction(() => typeof selectedSignCode !== 'undefined' && selectedSignCode === 'official-r1-1',null,{timeout:15000});
  assert.equal(await page.locator('#btnBackSds').getAttribute('href'),caller);
  assert.deepEqual(await page.locator('#library-bar nav a').evaluateAll(els=>els.map(a=>a.getAttribute('href'))),routes);
  for (const width of [1440,1111,901,768,390,320]) {
    await page.setViewportSize({width,height:820});
    const metrics=await page.evaluate(()=>{
      const box = s=>document.querySelector(s).getBoundingClientRect();
      return {right:box('#library-bar .lib-tools-toggle').right,
        end:box('#library-bar .lib-find,#library-bar .lib-find-link').right,
        barEnd:box('.library-shell').bottom, toolbar:box('.app-main header').top,
        stage:box('.stage-wrap').width,brand:box('.sds-site-brand').width};
    });
    const overlap=await page.evaluate(()=>{
      const items=[...document.querySelectorAll('#library-bar img,#library-bar nav a,#library-bar .lib-find,#library-bar .lib-find-link')].map(el=>el.getBoundingClientRect());
      const end=document.querySelector('.library-shell').getBoundingClientRect().bottom;
      return items.some((a,i)=>a.bottom>end || items.slice(i+1).some(b=>a.left<b.right && a.right>b.left && a.top<b.bottom && a.bottom>b.top));
    });
    console.log(width, metrics, {overlap});
    assert.ok(!overlap);
    assert.ok(metrics.right<=width && metrics.end<=width && metrics.barEnd<=metrics.toolbar && metrics.stage>0 && !metrics.brand);
  }
  await page.setViewportSize({width:1440,height:900});
  await page.locator('#btnModeWorkspace').click();
  await page.waitForURL(editor+'#workspace');
  await page.locator('#btnModeHome').click();
  assert.ok(await page.locator('#homeScreen').isVisible());
  await page.locator('#btnBackSds').click();
  await page.waitForURL(caller);
  const direct=await browser.newPage();
  await direct.route(editor, route=>route.fulfill({path:fileURLToPath(new URL('../public/blocklab/index.html',import.meta.url))}));
  await direct.goto(editor,{waitUntil:'domcontentloaded'});
  assert.equal(await direct.locator('#btnBackSds').getAttribute('href'),'/cad/');
  await direct.close();
  assert.deepEqual(errors, []);
  console.log('PASS: catalog record, workspace and exact return URL');
} finally {await browser.close();}
