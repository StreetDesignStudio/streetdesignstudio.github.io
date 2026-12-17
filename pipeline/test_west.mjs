// Offline Chrome test. Run from repo root with PLAYWRIGHT_MODULE and CHROME_BIN if needed.
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const moduleName=process.env.PLAYWRIGHT_MODULE;
const {chromium}=await import(moduleName ? (moduleName.startsWith('file:') ? moduleName : pathToFileURL(resolve(moduleName)).href) : 'playwright');
const dir=existsSync('public/js/west.js')?resolve('public/js'):resolve('sds/public/js');
const read=name=>readFileSync(resolve(dir,name),'utf8');
const data=read('west-index.json'), rows=JSON.parse(data);
// One SFMTA plate can contain several coded signs.
assert.equal(new Set(rows.map(r=>JSON.stringify([r.agency,r.code,r.url]))).size,rows.length,'duplicate records');
for(const r of rows){
  assert.ok(['CA','WA','OR'].includes(r.state)&&r.agency&&r.title&&Array.isArray(r.keywords),r.url);
  for(const u of [r.url,r.sourceUrl].filter(Boolean))assert.equal(new URL(u).protocol,'https:',u);
}
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||undefined});
try{
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  page.setDefaultTimeout(8000);
  const base='https://sds.test';
  const errors=[],external=[];
  let failOnce=true;
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>{
    const u=new URL(r.request().url());
    if(u.origin!==base){external.push(u.href);return r.abort();}
    if(u.pathname==='/guides/')return r.fulfill({contentType:'text/html',body:'<!doctype html><html class="library"><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0}</style><link rel="stylesheet" href="/js/library.css"><main id="west-sources"></main><script src="/js/west.js"></script></html>'});
    if(u.pathname==='/js/west-index.json'){
      if(failOnce){failOnce=false;return r.fulfill({status:503});}
      return r.fulfill({contentType:'application/json',body:data});
    }
    if(u.pathname==='/js/west.js'||u.pathname==='/js/library.css')return r.fulfill({path:resolve(dir,u.pathname.slice(4))});
    return r.abort();
  });
  const card=page.locator('.wc-results article'),search=page.locator('input[type=search]');
  const state=page.locator('#wc-state'),agency=page.locator('#wc-agency'),type=page.locator('#wc-type');
  const click=name=>page.getByRole('button',{name,exact:true}).click();
  const params=()=>new URL(page.url()).searchParams;
  const count=async n=>{
    const message=await page.locator('[role=status]').innerText();
    assert.ok(message.startsWith(n ? n.toLocaleString('en-US')+' ' : 'No matches'),message+' expected '+n);
    assert.equal(await card.count(),Math.min(n,40));
  };
  const fit=async width=>{
    await page.setViewportSize({width,height:820});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth &&
      [...document.querySelectorAll('input,select,button:not([hidden])')].every(x=>x.getBoundingClientRect().right<=innerWidth+1)),
      'horizontal overflow at '+width);
  };
  await page.goto(base+'/guides/?west=1');
  await click('Retry index');
  await card.first().waitFor();
  await count(rows.length);
  await click('Show more');
  assert.equal(await card.count(),80);
  assert.ok(await card.nth(40).evaluate(x=>x.contains(document.activeElement)));
  await fit(1440);
  for(const [label,id,subset] of [
    ['San Francisco','sf',r=>r.region==='sf'],['Seattle','sea',r=>r.region==='sea'],
    ['Bay Area','bay',r=>['bay','sf'].includes(r.region)],['Oregon','OR',r=>r.state==='OR'],
    ['Washington','WA',r=>r.state==='WA']]){
    await click(label);
    await count(rows.filter(subset).length);
    assert.equal(params().get('place'),id);
    assert.equal(await page.getByRole('button',{name:label,exact:true}).getAttribute('aria-pressed'),'true');
    await fit(360);
  }
  await click('Sign resources');
  assert.equal(params().get('place'),'signs');
  assert.ok(await card.count()>0);
  await state.selectOption('WA');
  assert.equal(params().has('place'),false);
  await agency.selectOption('City of Seattle');
  await type.selectOption('Sign drawing');
  await search.fill('616');
  const target=rows.find(r=>r.agency==='City of Seattle'&&r.code==='616');
  assert.ok(target&&target.url.includes('#page='));
  const first=card.first().locator('a').first();
  assert.equal(await first.getAttribute('href'),target.url);
  assert.equal(await card.first().getByText('Agency index').getAttribute('href'),target.sourceUrl);
  assert.ok(await card.first().locator('a').evaluateAll(as=>as.every(a=>a.target==='_blank'&&a.relList.contains('noopener')&&a.relList.contains('noreferrer'))));
  assert.deepEqual(Object.fromEntries(params()),{west:'1',q:'616',state:'WA',agency:target.agency,kind:target.category});
  await page.reload();
  await card.first().waitFor();
  assert.deepEqual(await Promise.all([state,agency,type,search].map(c=>c.inputValue())),['WA',target.agency,target.category,'616']);
  assert.equal(await first.getAttribute('href'),target.url);
  await fit(320);
  await click('Reset');
  assert.equal(params().toString(),'west=1');
  await count(rows.length);
  await search.fill('zzzNoSuchStandard890');
  await count(0);
  assert.ok(await page.locator('.wc-more').isHidden());
  await click('Bay Area');
  await agency.selectOption('San José');
  const jose=rows.filter(r=>r.agency==='San José'&&['bay','sf'].includes(r.region));
  assert.ok(jose.length>0);
  for(const q of ['San José','San Jose','SAN JOSE']){
    await search.fill(q);
    await count(jose.length);
    assert.equal(params().get('agency'),'San José');
    assert.equal(params().get('q'),q);
  }
  await search.fill('San José R1');
  assert.ok((await first.innerText()).startsWith('R-1 '));
  await page.reload();
  await card.first().waitFor();
  assert.equal(await agency.inputValue(),'San José');
  assert.equal(await search.inputValue(),'San José R1');
  await click('Reset');
  await click('DWG files');
  await count(rows.filter(r=>r.cad&&r.cad.format!=='DGN').length);
  for(const a of ['Campbell','King County','City of Beaverton']){
    await agency.selectOption(a);
    await count(rows.filter(r=>r.agency===a&&r.cad&&r.cad.format!=='DGN').length);
    await fit(360);
  }
  await agency.selectOption('King County');
  await search.fill('2-001');
  const checked=rows.find(r=>r.agency==='King County'&&r.code==='2-001');
  assert.equal(await card.first().locator('a.wc-download').getAttribute('href'),checked.cad.url);
  assert.equal(await card.first().locator('a').first().getAttribute('href'),checked.pdf);
  await card.first().locator('summary').click();
  const picker=card.first().locator('input[type=file]');
  await picker.setInputFiles({name:'wrong.dwg',mimeType:'application/octet-stream',buffer:Buffer.from('AC1027')});
  await card.first().getByText(/Different file/).waitFor();
  if(process.env.SDS_DWG_SAMPLE){
    await picker.setInputFiles(process.env.SDS_DWG_SAMPLE);
    await card.first().getByText(/Exact match/).waitFor();
  }
  await card.first().getByRole('button',{name:'Save',exact:true}).click();
  await page.reload();await card.first().waitFor();await click('Saved (1)');await count(1);
  const downloaded=page.waitForEvent('download');await click('Export saved list');
  const csv=readFileSync(await (await downloaded).path(),'utf8');
  assert.ok(csv.includes(checked.cad.sha256)&&csv.includes(checked.pdf)&&csv.includes(checked.cad.url));
  await card.first().getByRole('button',{name:/Saved/}).click();await count(0);
  await click('Reset');await click('DGN files');
  await count(rows.filter(r=>r.cad?.format==='DGN').length);
  assert.equal(await card.first().locator('a.wc-download').innerText(),'DGN ↗');
  assert.deepEqual(errors,[]);
  assert.deepEqual(external,[]);
  console.log('PASS West Coast',rows.length,'records, retry, pagination, agency filters, Seattle 616, San José, URL restore, source links, 320/360/1440 px');
}finally{await browser.close();}
