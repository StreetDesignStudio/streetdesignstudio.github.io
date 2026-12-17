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
    if(/^\/(cad-codec\/|cad-legend\/|js\/sign-alphabets\.json|js\/sign-editor\.)/.test(path))return route.fulfill({path:'public'+path});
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
  // Test the actual transformed glyph vertices, including enclosed openings,
  // against both the original DXF and the DWG decoded by the production codec.
  await field('batch').click();
  await d.getByText('Layout and lettering',{exact:true}).click();
  const expected=[];
  for(const [index,series] of ['B','C','D','E','EM','F'].entries()){
    await field('duplicate').click();
    await d.locator('textarea').first().fill('O8 A');
    await field('font').selectOption(series);
    await d.locator('svg g[data-series="'+series+'"]').waitFor();
    const loops=await d.locator('.se-stage svg').evaluate(svg=>{
      const result=[];
      for(const path of svg.querySelectorAll('path')){
        const matrix=svg.getScreenCTM().inverse().multiply(path.getScreenCTM());
        for(const ring of path.getAttribute('d').slice(1,-1).split('ZM')){
          const samples=ring.split(' ');
          const unique=samples.filter((point,i)=>point!==samples[(i+1)%samples.length]);
          result.push(unique.map(pair=>{
            const [x,y]=pair.split(',').map(Number);
            const point=new DOMPoint(x,y).matrixTransform(matrix);
            return [point.x,18-point.y];
          }));
        }
      }
      return result;
    });
    assert.equal(loops.length,7);
    for(const ring of loops)expected.push(ring.map(([x,y])=>[x+index%3*20,y+6+(1+Math.floor(index/3))*30]));
  }
  await field('contours').check();
  const setDxf=(await download('dxf')).toString();
  const setDwg=await download('dwg');
  const setDecoded=await page.evaluate(async bytes=>{
    const {decodeDwg}=await import('/cad-codec/codec.js');
    return new TextDecoder().decode(await decodeDwg(new Uint8Array(bytes)));
  },[...setDwg]);
  function contours(data){
    const lines=data.replaceAll('\r','').split('\n').map(s=>s.trim());
    const loops=[];
    let entity=[];
    for(let i=0;i<lines.length-1;i+=2){
      if(lines[i]==='0'){
        if(entity[0]?.[1]==='LWPOLYLINE'&&entity.some(([k,v])=>k==='8'&&v==='P-SIGN-TEXT')){
          assert(entity.some(([k,v])=>k==='70'&&+v===1));
          const x=entity.filter(([k])=>k==='10'),y=entity.filter(([k])=>k==='20');
          loops.push(x.map(([,a],i)=>[+a,+y[i][1]]));
        }
        entity=[];
      }
      entity.push([lines[i],lines[i+1]]);
    }
    return loops;
  }
  for(const source of [setDxf,setDecoded]){
    assert.match(source,/\$INSUNITS\s+70\s+1\s/);
    assert(source.includes('LOADING ONLY')&&!source.includes('O8 A'));
    const actual=contours(source);
    assert.equal(actual.length,expected.length);
    expected.forEach((ring,i)=>{
      assert.equal(actual[i].length,ring.length);
      assert(actual[i].length>=3);
      actual[i].forEach((p,j)=>assert.notDeepEqual(p,actual[i][(j+1)%ring.length]));
      ring.forEach(([x,y],j)=>assert(Math.hypot(x-actual[i][j][0],y-actual[i][j][1])<0.0001));
    });
  }
  const [single]=await Promise.all([page.waitForEvent('download'),d.locator('[data-export=dxf]').click()]);
  assert.equal(contours(readFileSync(await single.path(),'utf8')).length,7);
  const [saved]=await Promise.all([page.waitForEvent('download'),field('save').click()]);
  await field('contours').uncheck();
  await d.locator('input[type=file]').setInputFiles({name:'set.json',mimeType:'application/json',buffer:readFileSync(await saved.path())});
  await d.getByText('Opened set.json').waitFor();
  assert(await field('contours').isChecked());
  console.log('PASS all six FHWA series, 42 loops with counters, DXF and decoded DWG match SVG vertices within 0.0001 in, mixed lettering, single export and preference restore.');

  assert.deepEqual(errors,[]);
  console.log('PASS atomic spreadsheet intake, quantity totals, project DXF placement, decoded DWG labels, panel retention, 3 widths.');
}finally{await browser.close();}
