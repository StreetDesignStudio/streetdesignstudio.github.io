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
    if(/^\/(cad-codec\/|cad-legend\/|js\/sign-(official|alphabets)\.json|js\/sign-editor\.)/.test(path))return route.fulfill({path:'public'+path});
    return route.abort();
  });
  await page.goto('https://sds.test/signs/?editor=1');
  const d=page.locator('#se-dialog'), field=k=>d.locator('[data-'+k+']');
  await d.waitFor();
  await field('type').selectOption('Custom (not a standard sign)');
  await d.locator('svg g[data-series]').first().waitFor();
  await d.getByText('Several signs',{exact:true}).click();
  await field('batch').click();
  await field('table').fill('P1\t4\tLOADING ONLY\nP2\t0\tANY TIME');
  await field('append').click();
  assert.match(await field('feedback').innerText(),/row 2/i);
  assert.equal(await field('picker').locator('option').count(),1);
  await field('table').fill('P1\t4\tLOADING ONLY\t8 AM - 6 PM\nP2\t3\tANY TIME\n');
  await field('append').click();
  assert.equal(await field('picker').locator('option').count(),3);
  assert.equal(await field('picker').inputValue(),'1');
  assert.match(await field('totals').innerText(),/8 signs/);
  async function download(type){
    const [file]=await Promise.all([page.waitForEvent('download'),d.locator('[data-set='+type+']').click()]);
    return readFileSync(await file.path());
  }
  const dxf=(await download('dxf')).toString();
  assert.equal(dxf.split('\nLWPOLYLINE\n').length-1,6);
  assert(dxf.includes('10\n44\n20\n6\n')&&dxf.includes('10\n0\n20\n42\n'));
  const dwg=await download('dwg');
  assert.equal(dwg.subarray(0,6).toString(),'AC1015');
  const decoded=await page.evaluate(async bytes=>{
    const {decodeDwg}=await import('/cad-codec/codec.js');
    return new TextDecoder().decode(await decodeDwg(new Uint8Array(bytes)));
  },[...dwg]);
  for(const drawing of [dxf,decoded]){
    for(const word of ['PUBLIC PARKING','OPEN DAILY','LOADING ONLY','ANY TIME','8 AM - 6 PM'])assert(drawing.includes(word),word);
  }
  assert.equal(await field('picker').inputValue(),'1');
  for(const width of [1440,390,320]){
    await page.setViewportSize({width,height:820});
    assert(await d.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  }
  // Only the SVG preview may have letter paths. Match its position and series to MTEXT.
  await field('batch').click();
  await d.getByText('Layout and lettering',{exact:true}).click();
  const expected=[];
  let loopsChecked=0;
  for(const [index,series] of ['B','C','D','E','EM','F'].entries()){
    await field('duplicate').click();
    await d.getByRole('textbox',{name:'Sign text',exact:true}).fill('O8 A');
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
    loopsChecked+=loops.length;
    const [x,y,k]=await d.locator('svg g[data-series="'+series+'"]').evaluate(g=>{
      const m=g.ownerSVGElement.getCTM().inverse().multiply(g.getCTM());
      return [m.e,m.f,m.a];
    });
    expected.push([series,x+index%3*44,24-y+6+(1+Math.floor(index/3))*36,k*1000]);
  }
  assert.equal(loopsChecked,42);
  const setDxf=(await download('dxf')).toString();
  const setDwg=await download('dwg');
  const setDecoded=await page.evaluate(async bytes=>{
    const {decodeDwg}=await import('/cad-codec/codec.js');
    return new TextDecoder().decode(await decodeDwg(new Uint8Array(bytes)));
  },[...setDwg]);
  function entities(data){
    const lines=data.trim().split(/\r?\n/).map(s=>s.trim());
    const result=[];
    let current,section=false;
    for(let i=0;i<lines.length;i+=2){
      const key=lines[i],value=lines[i+1];
      if(key==='2'&&value==='ENTITIES'){section=true;continue;}
      if(!section)continue;
      if(key==='0'){
        if(value==='ENDSEC')break;
        assert(['LWPOLYLINE','MTEXT'].includes(value),value);
        current={};result.push(current);
      }
      current[key]=value;
    }
    assert(result.every(e=>e[8]==='0'));
    return result;
  }
  for(const source of [setDxf,setDecoded]){
    const all=entities(source);
    assert.equal(all.filter(e=>e[0]==='LWPOLYLINE').length,18,'only two panel contours per sign');
    assert.equal(all.filter(e=>e[0]==='MTEXT').length,11);
    assert(!/P1  QTY|P2  QTY|ROMANS|P-SIGN-TITL/.test(source));
    const runs=all.filter(e=>e[1]==='O8 A');
    assert.equal(runs.length,6);
    expected.forEach(([series,x,y,cap],i)=>{
      const run=runs[i];
      assert.equal(run[7],'SHS_'+series);
      assert(source.includes('SDS-SHS-'+series+'.ttf'));
      for(const [key,target] of [[10,x],[20,y],[40,cap]])
        assert(Math.abs(+run[key]-target)<.001,JSON.stringify([series,key,run[key],target]));
    });
  }
  const [single]=await Promise.all([page.waitForEvent('download'),d.locator('[data-export=dxf]').click()]);
  const one=entities(readFileSync(await single.path(),'utf8'));
  assert.deepEqual(one.map(e=>e[0]),['LWPOLYLINE','LWPOLYLINE','MTEXT']);
  assert.equal(one[2][1],'O8 A');
  const [saved]=await Promise.all([page.waitForEvent('download'),field('save').click()]);
  await field('font').selectOption('B');
  await d.locator('input[type=file]').setInputFiles({name:'set.json',mimeType:'application/json',buffer:readFileSync(await saved.path())});
  await d.getByText('Opened set.json').waitFor();
  assert.equal(await field('font').inputValue(),'F');
  assert.equal(await field('contours').count(),0);
  console.log('PASS six FHWA series, 42 loops confined to SVG preview, measured DXF and decoded DWG MTEXT, single export and project restore.');
  assert.deepEqual(errors,[]);
  console.log('PASS atomic spreadsheet intake, quantity totals, project DXF placement, decoded DWG legends, panel retention, 3 widths.');
}finally{await browser.close();}
