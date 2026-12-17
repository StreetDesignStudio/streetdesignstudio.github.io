import {readFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import assert from 'node:assert/strict';
const {chromium} = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const dir = existsSync(new URL('./sds-autolisp.js',import.meta.url))?'./':'../public/js/';
const read = path => readFile(new URL(path,import.meta.url),'utf8');
const prefix = dir==='./'?'../sds/public/js/':dir;
const source = await read(prefix+'library.js');
const script = dir==='./' ? source.replace('|autolisp|','|') : source;
const base = 'https://streetdesignstudio.github.io/cad/autolisp/';
const browser = await chromium.launch({executablePath:process.env.CHROME_BIN});
try {
  const page = await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true});
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', e=>{console.log(e.message); errors.push(e.message);});
  await page.route('**/cad/autolisp/ill/*.svg',r=>r.request().url().endsWith('/BQSELA.svg')?r.continue():r.abort());
  await page.route('**/js/library.js*', r=>r.fulfill({contentType:'text/javascript',body:script}));
  for(const ext of ['js','css']){
    const body=await read(dir+'sds-autolisp.'+ext);
    await page.route('**/js/sds-autolisp.'+ext+'*', r=>r.fulfill({contentType:ext==='css'?'text/css':'text/javascript',body}));
  }
  await page.goto(base,{waitUntil:'domcontentloaded',timeout:30000});
  if(await page.locator('#access-code').count()){
    assert.ok(process.env.SDS_ACCESS_CODE,'Set SDS_ACCESS_CODE for the library access form');
    await page.fill('#access-code',process.env.SDS_ACCESS_CODE);
    await page.press('#access-code','Enter');
    await page.locator('#access').waitFor({state:'hidden'});
  }
  if (dir==='./' && !script.includes('sds-autolisp.js')){
    await page.addStyleTag({url:'/js/sds-autolisp.css'});
    await page.addScriptTag({url:'/js/sds-autolisp.js'});
  }
  const box=page.locator('[data-lisp-filter]'), cat=page.locator('.lisp-find select');
  await cat.waitFor();
  assert.equal(await page.locator('[data-lisp-row]').count(),129);
  assert.equal(await page.locator('.lisp-card a[download]').count(),129);
  assert.equal(await page.locator('.lisp-featured a.withheld').count(),0);
  await box.fill('BQSELA');
  await page.locator('#cmd-bqsela').waitFor();
  await cat.selectOption('g-text');
  assert.match(await page.locator('.lisp-count').textContent(),/No matches/);
  await box.fill('TXTMRGCFG');
  await page.locator('#cmd-txtmrg .lisp-settings[open]').first().waitFor();
  await page.locator('.lisp-find button').click();
  await box.fill('QSBLOCK');
  await page.locator('#cmd-bqsel').waitFor();
  await page.evaluate(()=>location.hash='cmd-bqsela');
  await page.waitForFunction(()=>document.querySelector('#cmd-bqsela.lisp-target'));
  assert.equal(new URL(page.url()).hash,'#cmd-bqsela');
  const pic=page.locator('#cmd-bqsela .lisp-pic');
  await pic.click();
  assert.equal(await pic.getAttribute('aria-expanded'),'true');
  await page.waitForFunction(()=>document.querySelector('#cmd-bqsela img').naturalWidth>0);
  for(const width of [1440,768,390,320]){
    await page.setViewportSize({width,height:850});
    const metrics=await page.evaluate(()=>[document.documentElement.scrollWidth,...['.lisp-shortcuts','.lisp-find','#cmd-bqsela','.lisp-sec[open]'].map(s=>document.querySelector(s).getBoundingClientRect().right)]);
    console.log(width,metrics);
    assert.ok(metrics.every(x=>x<=width+1));
  }
  for(const s of ['#cmd-bqsela .lisp-foot a','.lisp-shortcuts a[download]']){
    const [dl]=await Promise.all([page.waitForEvent('download',{timeout:30000}),page.locator(s).click()]);
    assert.equal(await dl.failure(),null);
    console.log(dl.suggestedFilename());
  }
  await page.locator('.lisp-shortcuts a[href="#suite-downloads"]').click();
  await page.locator('#suite-downloads[open]').waitFor();
  await page.locator('.lisp-shortcuts a[href="#load"]').click();
  await page.locator('#load + details[open]').waitFor();
  assert.deepEqual(errors,[]);
  console.log('PASS');
} finally {await browser.close();}
