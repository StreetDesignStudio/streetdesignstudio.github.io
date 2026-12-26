import {readFile,readdir} from 'node:fs/promises';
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
  let bqselResponse;
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*', async route=>{
    const path = new URL(route.request().url()).pathname;
    if(path==='/')return route.fulfill({contentType:'text/html',body:
      '<!doctype html><main><div class="sl-markdown-content">'+markup+'</div></main><link rel="stylesheet" href="/js/sds-autolisp.css"><script>addEventListener("load",()=>{let e=document.createElement("script");e.src="/js/sds-autolisp.js";document.body.append(e)})</script>'});
    if(path.endsWith('.svg'))return route.abort();
    if(corrupt && path.endsWith('/GORE.lsp'))return route.fulfill({body:'<html>Unavailable</html>'});
    if(bqselResponse && path.endsWith('/BQSEL.lsp'))return route.fulfill({status:200,body:bqselResponse});
    await route.fulfill({contentType:path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':'text/plain',body:await read('public'+path)});
  });
  await page.goto('https://test.local/');
  const choices = page.locator('.lp-choices button');
  await choices.first().waitFor();
  assert.equal(await page.locator('.lp-pin').count(),130);
  const special = {
    'DIM-ARROW':'DIM-ARROW',
    'Excel.Application':'XML workbook',
    'ADODB.Stream':'ADODB.Stream',
    'Scripting.FileSystemObject':'Scripting.FileSystemObject',
    'ObjectDBX.AxDbDocument':'ObjectDBX',
    'PSTYLEMODE':'CTB or STB',
    '_.EXPORTLAYOUT':'Layouts subfolder',
    '(load_dialog':'TEMPPREFIX',
  };
  const dir='public/downloads/autolisp/commands/';
  const sources=(await readdir(new URL('../'+dir,import.meta.url))).filter(f=>f.endsWith('.lsp'));
  assert.equal(sources.length,130);
  const notes=await page.locator('[data-lisp-row]').evaluateAll(rows=>Object.fromEntries(rows.map(r=>[
    r.id.slice(4).toUpperCase(),r.querySelector(':scope > .lisp-body > .lp-note')?.textContent||''
  ])));
  const linked=await page.locator('.lp-preflight a').allTextContents();
  assert.equal(linked.length,16);
  for(const file of sources){
    const code=file.slice(0,-4);
    const src=(await read(dir+file)).toString('latin1');
    assert.ok(src.includes('Requires full AutoCAD for Windows') && src.includes('(vl-load-com)'),code);
    const expected=Object.entries(special).filter(([token])=>src.includes(token));
    assert.equal(linked.includes(code),Boolean(expected.length),code);
    assert.equal(Boolean(notes[code]),Boolean(expected.length),code);
    for(const [,text] of expected)assert.ok(notes[code].includes(text),code+' missing '+text);
  }
  await page.click('.lp-preflight summary');
  await page.click('.lp-preflight a[href="#cmd-dtaper"]');
  await page.waitForSelector('#cmd-dtaper .lp-note');
  await page.click('.lp-preflight summary');
  console.log('130 host requirements and 16 preflight notes checked against source');
  for(let i=0;i<4;i++){
    await choices.nth(i).click();
    assert.equal(await page.locator('.lp-files .lp-note').count(),[0,1,0,2][i]);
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
  corrupt=false;
  await choices.nth(1).click();
  const sibling=await read(dir+'BQSELA.lsp');
  const lookalikes=Buffer.from([
    '; (defun c:BQSEL () (princ))',
    ';|',
    '(defun c:BQSEL () (princ))',
    '|;',
    String.raw`(princ "An escaped \" quote and (defun c:BQSEL () (princ))")`,
    "'(defun c:BQSEL () (princ))",
    '',
  ].join('\r\n'));
  const downloaded=[];
  page.on('download',dl=>downloaded.push(dl.suggestedFilename()));
  for(const body of [sibling,Buffer.concat([sibling,lookalikes])]){
    bqselResponse=body;
    const [response]=await Promise.all([
      page.waitForResponse(r=>r.url().endsWith('/BQSEL.lsp')),
      page.click('.lp-files button'),
    ]);
    assert.equal(response.status(),200);
    await page.waitForSelector('.lisp-kits span:text("Could not prepare the complete Sign inventory kit")');
    assert.deepEqual(downloaded,[],'a wrong command response must not download a partial or mislabeled kit');
  }
  bqselResponse=Buffer.from('(\tDeFuN ; comment after operator\r\n c:bQsEl ;| separator |; () (princ))\r\n');
  const [mixedCase]=await Promise.all([page.waitForEvent('download'),page.click('.lp-files button')]);
  const mixedZip=await readFile(await mixedCase.path());
  assert(mixedZip.includes(bqselResponse),'mixed case, whitespace and comments preserve exact response bytes');
  assert.equal(mixedCase.suggestedFilename(),'SDS-Sign-inventory.zip');
  bqselResponse=undefined;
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
