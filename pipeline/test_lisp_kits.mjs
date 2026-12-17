import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const {chromium} = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const read = path=>readFile(new URL('../'+path,import.meta.url));
const markup = (await read('src/content/docs/cad/autolisp.md')).toString().split('---').slice(2).join('---');
const browser = await chromium.launch({executablePath:process.env.CHROME_BIN});
try {
  const page = await browser.newPage({viewport:{width:1440,height:900}});
  page.setDefaultTimeout(6000);
  const errors = [];
  let corrupt = false;
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*', async route=>{
    const path = new URL(route.request().url()).pathname;
    if(path==='/')return route.fulfill({contentType:'text/html',body:
      '<!doctype html><main><div class="sl-markdown-content">'+markup+'</div></main><link rel="stylesheet" href="/js/sds-autolisp.css"><script>addEventListener("load",()=>{let e=document.createElement("script");e.src="/js/sds-autolisp.js";document.body.append(e)})</script>'});
    if(path.endsWith('.svg'))return route.abort();
    if(corrupt && path.endsWith('/GORE.lsp'))return route.fulfill({body:'<html>Unavailable</html>'});
    await route.fulfill({contentType:path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':'text/plain',body:await read('public'+path)});
  });
  await page.goto('https://test.local/');
  const choices = page.locator('.lp-choices button');
  await choices.first().waitFor();
  assert.equal(await page.locator('.lp-pin').count(),129);
  for(let i=0;i<4;i++){
    await choices.nth(i).click();
    const links=page.locator('.lp-files a');
    assert.equal(await links.count(),4);
    const [dl]=await Promise.all([page.waitForEvent('download'),page.click('.lp-files button')]);
    const zip=await readFile(await dl.path());
    let offset=0;
    for(const text of await links.allTextContents()){
      const name=text.split(' ')[0]+'.lsp';
      const src=await read('public/downloads/autolisp/commands/'+name);
      assert.equal(zip.readUInt32LE(offset),0x04034b50);
      offset+=30;
      assert.equal(zip.subarray(offset,offset+name.length).toString(),name);
      offset+=name.length;
      assert.deepEqual(zip.subarray(offset,offset+src.length),src);
      offset+=src.length;
    }
    console.log(dl.suggestedFilename(),offset);
  }
  corrupt=true;
  await choices.first().click();
  await page.click('.lp-files button');
  await page.waitForSelector('.lisp-kits span:text("Could not prepare")');
  await page.fill('[data-lisp-filter]','BQSELA');
  await page.click('#cmd-bqsela .lp-pin');
  await page.reload();
  await choices.last().click();
  assert.equal(await page.locator('.lp-files a').getAttribute('href'),'#cmd-bqsela');
  await page.click('.lp-files a');
  await page.waitForSelector('#cmd-bqsela.lisp-target');
  for(const width of [1440,390,320]){
    await page.setViewportSize({width,height:850});
    assert.ok(await page.evaluate(()=>[...document.querySelectorAll('.lp-choices button,.lp-files a,.lp-files button,#cmd-bqsela .lp-pin')].every(el=>el.getBoundingClientRect().right<=innerWidth)));
  }
  assert.deepEqual(errors,[]);
  console.log('PASS');
} finally {await browser.close();}
