import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE):'playwright');
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN});
try{
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  page.setDefaultTimeout(12000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>{
    const path=new URL(route.request().url()).pathname;
    if(path==='/signs/')return route.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/js/sign-editor.css"><button data-sign-editor>Design</button><script src="/js/sign-editor.js"></script>'});
    if(/^\/(cad-codec\/|cad-legend\/|js\/sign-editor\.)/.test(path))return route.fulfill({path:'public'+path});
    return route.abort();
  });
  await page.goto('https://sds.test/signs/?editor=1');
  const d=page.locator('#se-dialog'), field=k=>d.locator('[data-'+k+']');
  await d.getByText('Panel schedule',{exact:true}).click();
  await field('batch').click();
  await field('table').fill('P1\t4\tLOADING ONLY\nP2\t0\tANY TIME');
  await field('append').click();
  assert.match(await field('feedback').innerText(),/row 2/i);
  assert.equal(await field('picker').locator('option').count(),1);
  await field('table').fill('P1\t4\tLOADING ONLY\t8 AM - 6 PM\nP2\t3\tANY TIME\n');
  await field('append').click();
  assert.equal(await field('picker').locator('option').count(),3);
  assert.equal(await field('picker').inputValue(),'1');
  assert.match(await field('totals').innerText(),/8 panels/);
  async function download(type){
    const [file]=await Promise.all([page.waitForEvent('download'),d.locator('[data-set='+type+']').click()]);
    return readFileSync(await file.path());
  }
  const dxf=(await download('dxf')).toString();
  assert.equal(dxf.split('\nLWPOLYLINE\n').length-1,6);
  assert(dxf.includes('10\n20\n20\n6\n')&&dxf.includes('10\n0\n20\n36\n'));
  const dwg=await download('dwg');
  assert.equal(dwg.subarray(0,6).toString(),'AC1015');
  const decoded=await page.evaluate(async bytes=>{
    const {decodeDwg}=await import('/cad-codec/codec.js');
    return new TextDecoder().decode(await decodeDwg(new Uint8Array(bytes)));
  },[...dwg]);
  for(const drawing of [dxf,decoded]){
    for(const word of ['P1  QTY 4','P2  QTY 3','LOADING ONLY','ANY TIME','NO PARKING','P-SIGN-TITL'])assert(drawing.includes(word),word);
  }
  assert.equal(await field('picker').inputValue(),'1');
  for(const width of [1440,390,320]){
    await page.setViewportSize({width,height:820});
    assert(await d.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  }
  assert.deepEqual(errors,[]);
  console.log('PASS atomic spreadsheet intake, quantity totals, project DXF placement, decoded DWG labels, panel retention, 3 widths.');
}finally{await browser.close();}
