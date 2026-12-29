import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||undefined});
try{
 const page=await browser.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 const url='https://sds.test/agency/';
 // Exercise the shared access dialog separately from the isolated component.
 await page.route('**/*',r=>r.abort());
 await page.route('https://sds.test/js/library.js*',r=>r.fulfill({path:'public/js/library.js'}));
 await page.route(url+'**',r=>{
  const file=new URL(r.request().url()).pathname.slice(8)||'index.html';
  return r.fulfill({path:'public/agency/'+file});
 });
 await page.goto(url);
 await page.waitForSelector('dialog#access[open]');
 assert.equal(await page.locator('[data-section-identity]').count(),1);
 await page.route('https://sds.test/js/library.js*',r=>r.fulfill({contentType:'application/javascript',body:'/* standalone component fixture */'}));
 const rows=JSON.parse(readFileSync('public/agency/places.json'));
 assert.equal(rows.length,25);
 assert.equal(new Set(rows.map(r=>r[0])).size,10);
 for(const width of [1440,390]){
  await page.setViewportSize({width,height:900});
  await page.goto(url);
  await page.waitForSelector('#list button');
  for(const [i,[st,city,task,,refs]] of rows.entries()){
   await page.locator('#list button').nth(i).click();
   assert.equal(await page.textContent('#task'),task);
   assert.equal(await page.locator('#refs a').count(),refs.length);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),city);
   for(const [issuer,,href] of refs)assert.match(href,/^(https:\/\/|\/)/,issuer);
  }
 }
 async function open(query){await page.goto(url+'?'+query);await page.waitForSelector('article');}
 const rule=()=>page.textContent('#rule');
 await open('city=dallas');
 for(const [date,match] of [['2026-01-17',/2011/],['2026-01-18',/original/],['2026-11-17',/original/],['2026-11-18',/Revision 1/]]){
  await page.fill('#date',date);assert.match(await rule(),match);
 }
 await page.click('summary');
 await page.fill('#contract','private clause');assert.doesNotMatch(await rule(),/Revision 1/);
 assert.ok(!(await page.getAttribute('#share','href')).includes('private'));
 await open('city=denver&agency=CDOT&bid=2026-08-31');
 assert.match(await rule(),/2019/);
 await page.fill('#bid','2026-09-01');assert.match(await rule(),/2026 M book required/);
 await page.selectOption('#agency','Denver DOTI');assert.doesNotMatch(await rule(),/M book/);
 await open('city=tempe&agency=Tempe&overlay=yes');assert.match(await rule(),/12 ft/);
 await page.selectOption('#overlay','no');assert.doesNotMatch(await rule(),/12 ft/);
 await open('state=FL&q=Orange+County');assert.equal(await page.locator('#list button').count(),1);
 assert.match(await page.textContent('#place'),/Orlando/);
 await page.fill('#q','CR-9');assert.match(await page.textContent('#refs'),/5C/);
 const dl=page.waitForEvent('download');await page.click('#save');
 assert.equal(JSON.parse(readFileSync(await (await dl).path())).city,'Orlando');
 assert.deepEqual(errors,[]);console.log('PASS 25 locations x 2 widths, date, owner, overlay, search, export');
}finally{await browser.close();}
