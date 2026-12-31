// Use the actual shipping module, PDF.js runtime and report, with no external network.
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE):'playwright');
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN});
const sample=readFileSync('public/downloads/sign-kit/SDS-jurisdiction-review-620.pdf');
const base='http://127.0.0.1:5061';
try{
 for(const width of [390,1366]){
  const ctx=await browser.newContext({viewport:{width,height:850},acceptDownloads:true});
  const page=await ctx.newPage(),downloads=[],popups=[],errors=[];
  page.on('download',d=>downloads.push(d));page.on('popup',p=>popups.push(p));page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(12000);
  await ctx.route('**/*',async route=>{
   const u=new URL(route.request().url()),p=u.pathname;
   if(u.hostname==='blocked.test')return route.abort();
   if(p.startsWith('/vendor/pdfjs-5.6.205/')){
    const body=execFileSync('python3',['-c','from zipfile import ZipFile;import sys;sys.stdout.buffer.write(ZipFile("data/reference/sign-import-runtime.zip").read(sys.argv[1]))',p.slice(8)],{maxBuffer:3000000});
    return route.fulfill({body,contentType:p.endsWith('.mjs')?'text/javascript':'application/octet-stream'});
   }
   if(p==='/js/library.js'||p==='/js/document-preview.mjs')return route.fulfill({body:readFileSync('public'+p),contentType:'text/javascript'});
   if(p==='/')return route.fulfill({contentType:'text/html',body:`<!doctype html><meta charset="utf-8"><script src="/js/library.js"></script>
    <a id="original" download="document.PDF" target="_blank" href="/file.PDF?copy=1#page=3">Read the PDF</a>
    <a id="bad" href="/missing.pdf">Unavailable</a>
    <a id="blocked" href="https://blocked.test/DocumentCenter/View/100#page=9">Publisher PDF</a>
    <a id="dwg" href="/test.dwg" download>CAD</a>
    <a id="dwgdoc" href="https://published.test/DocumentCenter/View/1234">Official DWG</a>
    <a id="regular" href="/signs/?import=1">PDF → Legend</a>`});
   if(p==='/file.PDF'||p==='/DocumentCenter/View/50')return route.fulfill({body:sample,headers:{'access-control-allow-origin':'*','content-type':'application/pdf','content-disposition':'attachment;filename=test.pdf'}});
   return route.fulfill({status:404,body:'unavailable'});
  });
  await page.goto(base+'/');
  const dlg=page.locator('dialog[data-sds-reader]'),canvas=dlg.locator('canvas');
  await page.locator('#original').click();
  await canvas.waitFor();
  assert.equal(await canvas.getAttribute('aria-label'),'Page 3 of 11');
  assert.equal(await dlg.evaluate(d=>d.scrollWidth<=d.clientWidth+1),true);
  assert.equal(downloads.length,0);
  await dlg.getByRole('button',{name:'Next page'}).click();await canvas.waitFor();
  assert.equal(await canvas.getAttribute('aria-label'),'Page 4 of 11');
  const w=await canvas.evaluate(el=>el.clientWidth);
  await dlg.getByRole('button',{name:'Zoom in'}).click();await canvas.waitFor();
  assert.ok(await canvas.evaluate(el=>el.clientWidth)>w);
  const pending=page.waitForEvent('download');await dlg.locator('.pv-save').click();
  const file=await pending;
  assert.deepEqual(readFileSync(await file.path()),sample);
  await page.keyboard.press('Escape');await dlg.waitFor({state:'detached'});
  assert.equal(await page.evaluate(()=>document.activeElement.id),'original');
  await page.evaluate(()=>document.body.insertAdjacentHTML('beforeend','<a id="dyn" href="https://published.test/DocumentCenter/View/50#page=7">Publisher PDF</a>'));
  await page.locator('#dyn').focus();await page.keyboard.press('Enter');await canvas.waitFor();
  assert.equal(await canvas.getAttribute('aria-label'),'Page 7 of 11');
  await dlg.getByRole('button',{name:'Close',exact:true}).click();
  for(const id of ['bad','blocked']){
   await page.locator('#'+id).click();
   await dlg.locator('.pv-notice').waitFor();assert.equal(await dlg.locator('.pv-save').isVisible(),true);
   await dlg.getByRole('button',{name:'Close',exact:true}).click();
  }
  await page.evaluate(async()=>window.SDSPreviewPDF(await (await fetch('/file.PDF')).blob(),'sheet.pdf'));
  await canvas.waitFor();await dlg.getByRole('button',{name:'Close',exact:true}).click();
  assert.deepEqual(await page.evaluate(()=>['dwg','dwgdoc','regular'].map(id=>{
    const a=document.getElementById(id);let intercepted=true;
    a.onclick=e=>{intercepted=e.defaultPrevented;e.preventDefault()};a.click();return intercepted;
  })),[false,false,false]);
  assert.equal(downloads.length,1);assert.deepEqual(popups,[]);assert.deepEqual(errors,[]);
  console.log('PDF preview passed at '+width+'px');
  await ctx.close();
 }
}finally{await browser.close()}
