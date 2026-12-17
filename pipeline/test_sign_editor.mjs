// Run from repository root. Optional first argument points to staged editor JS and CSS.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE):'playwright');
const root=process.argv[2]||'public/js';
const shortHash=path=>createHash('sha256').update(readFileSync(path)).digest('hex').slice(0,12);
const loader=readFileSync(root+'/library.js','utf8');
assert(loader.includes('/js/sign-editor.css?v='+shortHash(root+'/sign-editor.css')));
assert(loader.includes('/js/sign-editor.js?v='+shortHash(root+'/sign-editor.js')));
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN});
try{
  const page=await browser.newPage({viewport:{width:1120,height:870}});
  page.setDefaultTimeout(12000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  let requests=0;
  await page.route('**/*',route=>{
    const path=new URL(route.request().url()).pathname;
    if(path==='/signs/')return route.fulfill({contentType:'text/html',body:'<!doctype html><html class="library"><head><meta charset="utf-8"><link rel="stylesheet" href="/js/library.css"><link rel="stylesheet" href="/js/sign-editor.css"></head><body><dialog id="access">Access required</dialog><a href="/signs/?editor=1" data-sign-editor>Design a sign</a><script>document.querySelector("#access").showModal()</script><script src="/js/sign-editor.js"></script></body></html>'});
    if(path==='/js/sign-alphabets.json'){
      if(!requests++)return route.fulfill({status:503,body:'Unavailable'});
      return route.fulfill({path:root+'/sign-alphabets.json'});
    }
    if(path.startsWith('/js/sign-editor.'))return route.fulfill({path:root+'/'+path.split('/').at(-1)});
    if(/^\/(cad-codec\/|cad-legend\/|js\/library\.css)/.test(path))return route.fulfill({path:'public'+path});
    return route.abort();
  });
  await page.goto('https://sds.test/signs/?editor=1');
  const d=page.locator('#se-dialog'), field=k=>d.locator('[data-'+k+']');
  assert(await d.isHidden());
  await page.evaluate(()=>{const gate=document.querySelector('#access');gate.close();gate.remove();});
  await d.waitFor();
  const labels=()=>d.locator('svg text').allTextContents();
  assert.deepEqual(await labels(),['NO PARKING','7 AM – 9 AM','MON – FRI']);
  await d.locator('[data-line="1"]').selectOption('ANY TIME');
  assert.deepEqual(await labels(),['NO PARKING','ANY TIME']);
  await d.locator('[data-line="1"]').selectOption('8 AM – 6 PM');
  await d.locator('[data-line="2"]').selectOption('MON – SAT');
  for(const [type,last] of [['Street name','Wilshire Blvd'],['Direction','NEXT RIGHT'],['Speed','25'],['Custom','OPEN DAILY'],['Parking','MON – SAT']]){
    await field('type').selectOption(type);
    assert.equal((await labels()).at(-1),last);
  }
  await d.getByText('Layout and lettering',{exact:true}).click();
  await field('panel').selectOption('SF1');
  assert.equal(await field('width').inputValue(),'48');
  assert.equal(await field('height').inputValue(),'18');
  assert((await field('sf').locator('a').getAttribute('href')).endsWith('#page=8'));
  await field('panel').selectOption('D4-1 (SF)L / R');
  assert((await field('sf').locator('a').getAttribute('href')).endsWith('#page=9'));
  await d.getByText('Adjust individual lines').click();
  await d.getByLabel('Line 2 alignment').selectOption('end');
  await d.getByLabel('Line 2 size').selectOption('70');
  await field('radius').fill('1.5');
  await d.getByText('Review and print').click();
  await field('dims').check();
  assert.equal(await d.locator('.se-x').textContent(),'30 in');
  assert.equal(await d.locator('.se-y').textContent(),'36 in');
  await page.evaluate(()=>{
    const append=Element.prototype.append;
    Element.prototype.append=function(...nodes){
      append.apply(this,nodes);
      for(const node of nodes)if(node?.className==='se-proof')node.contentWindow.print=()=>{window.printRequested=true;};
    };
  });
  await field('print').click();
  assert(await page.evaluate(()=>window.printRequested));
  const proof=page.frameLocator('.se-proof');
  assert.equal(await proof.locator('svg').getAttribute('width'),'3.75in');
  assert.equal(await proof.locator('svg').getAttribute('height'),'4.5in');
  const proofHTML=await proof.locator('html').evaluate(el=>el.outerHTML);
  const proofPage=await browser.newPage();
  await proofPage.setContent('<!doctype html>'+proofHTML);
  const pdf=await proofPage.pdf({preferCSSPageSize:true});
  assert(pdf.toString('latin1').includes('/MediaBox [0 0 612 792]'));
  await proofPage.close();
  for(const [width,height] of [[1440,900],[768,860],[390,844],[320,568],[675,380]]){
    await page.setViewportSize({width,height});
    assert(await d.evaluate(el=>[el,el.querySelector('.se-body'),el.querySelector('.se-controls')].every(n=>n.scrollWidth<=n.clientWidth+1)),'overflow '+width);
    if(process.env.SDS_SCREEN)await page.screenshot({path:process.env.SDS_SCREEN+width+'.png'});
  }
  await page.setViewportSize({width:1120,height:870});
  await field('panel').selectOption('48 × 12');
  assert.equal(await field('width').inputValue(),'48');
  await field('margin').fill('12');
  await field('spacing').fill('90');
  await field('font').selectOption('400');
  await field('add').click();
  assert.equal((await d.locator('textarea').inputValue()).split('\n').length,4);
  await field('width').fill('22.25');
  await field('height').fill('30');
  await field('layout').selectOption('last');
  await field('caps').check();
  const text=d.locator('textarea');
  await text.fill('A & B\n<test>\nlot 23');
  assert.deepEqual(await labels(),['A & B','<TEST>','LOT 23']);
  const download=async format=>{
    const [file]=await Promise.all([page.waitForEvent('download'),d.locator('[data-export='+format+']').click()]);
    return readFileSync(await file.path());
  };
  const contours=data=>{
    const lines=data.replaceAll('\r','').split('\n').map(s=>s.trim()),loops=[];
    let entity=[];
    for(let i=0;i<lines.length-1;i+=2){
      if(lines[i]==='0'){
        if(entity[0]?.[1]==='LWPOLYLINE'&&entity.some(([k,v])=>k==='8'&&v==='P-SIGN-TEXT')){
          assert(entity.some(([k,v])=>k==='70'&&+v===1));
          const x=entity.filter(([k])=>k==='10'),y=entity.filter(([k])=>k==='20');
          loops.push(x.map(([,a],j)=>[+a,+y[j][1]]));
        }
        entity=[];
      }
      entity.push([lines[i],lines[i+1]]);
    }
    return loops;
  };
  const textEntities=data=>{
    const lines=data.replaceAll('\r','').split('\n').map(s=>s.trim()),values=[];
    let entity=[];
    const flush=()=>{
      if(entity[0]?.[1]==='TEXT'&&entity.some(([k,v])=>k==='8'&&v==='P-SIGN-TEXT'))values.push(entity.find(([k])=>k==='1')?.[1]);
    };
    for(let i=0;i<lines.length-1;i+=2){
      if(lines[i]==='0'){flush();entity=[];}
      entity.push([lines[i],lines[i+1]]);
    }
    flush();return values;
  };
  const svg=(await download('svg')).toString();
  assert(!svg.includes('se-dim')&&svg.includes('rx="1.5"'));
  assert(svg.includes('&lt;TEST&gt;')&&svg.includes('width="22.25in"')&&svg.includes('Unverified'));
  const dxf=(await download('dxf')).toString();
  assert(dxf.includes('LOT 23')&&dxf.includes('$INSUNITS\n70\n1\n'));
  const [saved]=await Promise.all([page.waitForEvent('download'),field('save').click()]);
  const project=readFileSync(await saved.path());
  await field('reset').click();
  const input=d.locator('input[type=file]');
  await input.setInputFiles({name:'draft.json',mimeType:'application/json',buffer:project});
  await d.getByText('Opened draft.json').waitFor();
  assert.equal((await download('svg')).toString(),svg);
  const bad=JSON.parse(project);
  const legacy={format:'SDS-sign-v1',type:bad.panels[0].type,settings:bad.panels[0].settings};
  await input.setInputFiles({name:'legacy.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(legacy))});
  await d.getByText('Opened legacy.json').waitFor();
  assert.equal((await download('svg')).toString(),svg);
  bad.panels[0].settings.width='999999';
  await input.setInputFiles({name:'invalid.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(bad))});
  await d.getByText(/Cannot open/).waitFor();
  assert.equal((await download('svg')).toString(),svg);
  const dwg=await download('dwg');
  assert.equal(dwg.subarray(0,6).toString(),'AC1015');
  const roundtrip=await page.evaluate(async bytes=>{
    const {decodeDwg}=await import('/cad-codec/codec.js');
    return new TextDecoder().decode(await decodeDwg(new Uint8Array(bytes)));
  },[...dwg]);
  const entities=roundtrip.split(/\r?\n\s*ENTITIES\s*\r?\n/)[1]?.split('ENDSEC')[0]||'';
  assert.equal(entities.match(/\nTEXT\r?\n/g)?.length,3);
  assert.equal(entities.match(/\nLWPOLYLINE\r?\n/g)?.length,2);
  for(const value of ['LOT 23','A & B','<TEST>','22.25'])assert(entities.includes(value),value);
  assert.equal(requests,0);
  await field('font').selectOption('D');
  await field('retry').waitFor();
  await field('retry').click();
  await d.getByRole('status').filter({hasText:'Unsupported characters'}).waitFor();
  assert(await d.locator('[data-export=dwg]').isDisabled());
  await field('caps').uncheck();
  await text.fill('Oregon\n7 AM – 9 AM\n25');
  const alphabet=JSON.parse(readFileSync(root+'/sign-alphabets.json')).series;
  const examples=new Set();
  for(const key of ['B','C','D','E','EM','F']){
    await field('font').selectOption(key);
    const path=await d.locator('svg path').first().getAttribute('d');
    assert.equal(path,alphabet[key].letters.O[5]);
    assert.equal(path.split('M').length,3);
    examples.add(path);
    assert.equal(await d.locator('svg text').count(),0);
    assert.equal(await d.locator('svg g').count(),3);
    assert(await d.locator('svg').evaluate(svg=>{
      const rect=svg.getBoundingClientRect();
      return [...svg.querySelectorAll('path')].every(p=>{
        const b=p.getBoundingClientRect();
        return b.left>=rect.left&&b.right<=rect.right&&b.top>=rect.top&&b.bottom<=rect.bottom;
      });
    }));
  }
  assert.equal(examples.size,6);
  assert.equal(requests,2);
  const outlined=(await download('svg')).toString();
  assert(outlined.includes('<path')&&!outlined.includes('<text')&&outlined.includes('data-series="F"'));
  await field('height').fill('36');
  await text.fill('O\n7 AM – 9 AM\n25');
  const exactHeight=field('lines').getByLabel('Line 1 letter height in inches');
  await exactHeight.fill('4.2');
  await d.getByRole('status').filter({hasText:'quarter-inch steps'}).waitFor();
  assert(await d.locator('[data-export=dwg]').isDisabled());
  await field('font').selectOption('700');
  const [arialProject]=await Promise.all([page.waitForEvent('download'),field('save').click()]);
  await field('reset').click();
  await input.setInputFiles({name:'arial-height-dormant.json',mimeType:'application/json',buffer:readFileSync(await arialProject.path())});
  await d.getByText('Opened arial-height-dormant.json').waitFor();
  assert.equal(await field('font').inputValue(),'700');
  assert(!(await field('save').isDisabled()));
  await field('font').selectOption('F');
  await d.getByRole('status').filter({hasText:'quarter-inch steps'}).waitFor();
  await exactHeight.fill('24');
  await d.getByRole('status').filter({hasText:'does not fit this panel'}).waitFor();
  assert(await d.locator('[data-export=dwg]').isDisabled());
  await exactHeight.fill('4.25');
  assert((await d.locator('svg g').first().getAttribute('transform')).includes('scale(0.00425)'));
  const exactSvg=(await download('svg')).toString();
  const expectedExact=await d.locator('.se-stage svg').evaluate(svg=>{
    const result=[],height=svg.viewBox.baseVal.height;
    for(const path of svg.querySelectorAll('path')){
      const matrix=svg.getScreenCTM().inverse().multiply(path.getScreenCTM());
      for(const ring of path.getAttribute('d').slice(1,-1).split('ZM')){
        const samples=ring.split(' '),unique=samples.filter((point,i)=>point!==samples[(i+1)%samples.length]);
        result.push(unique.map(pair=>{
          const [x,y]=pair.split(',').map(Number),point=new DOMPoint(x,y).matrixTransform(matrix);
          return [point.x,height-point.y];
        }));
      }
    }
    return result;
  });
  await d.getByText('Panel schedule',{exact:true}).click();
  await field('contours').check();
  const exactDxf=(await download('dxf')).toString(),exactDwg=await download('dwg');
  const exactDecoded=await page.evaluate(async bytes=>{
    const {decodeDwg}=await import('/cad-codec/codec.js');
    return new TextDecoder().decode(await decodeDwg(new Uint8Array(bytes)));
  },[...exactDwg]);
  for(const source of [exactDxf,exactDecoded]){
    const actual=contours(source);assert.equal(actual.length,expectedExact.length);
    expectedExact.forEach((ring,i)=>ring.forEach(([x,y],j)=>assert(Math.hypot(x-actual[i][j][0],y-actual[i][j][1])<0.0001)));
  }
  await field('contours').uncheck();
  await d.getByText('Panel schedule',{exact:true}).click();
  await field('font').selectOption('700');
  assert(!(await d.locator('[data-export=dwg]').isDisabled()));
  await field('font').selectOption('F');
  const exactProject=await Promise.all([page.waitForEvent('download'),field('save').click()]);
  await field('reset').click();
  await input.setInputFiles({name:'exact-height.json',mimeType:'application/json',buffer:readFileSync(await exactProject[0].path())});
  await d.getByText('Opened exact-height.json').waitFor();
  assert.equal(await field('lines').getByLabel('Line 1 letter height in inches').inputValue(),'4.25');
  assert((await d.locator('svg g').first().getAttribute('transform')).includes('scale(0.00425)'));
  const exactCollection=JSON.parse(readFileSync(await exactProject[0].path()));
  exactCollection.panels.push(structuredClone(exactCollection.panels[0]));
  exactCollection.panels[1].name='Exact height copy';
  await input.setInputFiles({name:'exact-height-set.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(exactCollection))});
  await d.getByText('Opened exact-height-set.json').waitFor();
  for(const index of ['0','1']){
    await field('picker').selectOption(index);
    assert.equal(await field('lines').getByLabel('Line 1 letter height in inches').inputValue(),'4.25');
  }
  await input.setInputFiles({name:'exact-height.json',mimeType:'application/json',buffer:readFileSync(await exactProject[0].path())});
  await d.getByText('Opened exact-height.json').waitFor();
  await field('print').click();
  assert.equal(await page.frameLocator('.se-proof').locator('svg path').first().getAttribute('d'),alphabet.F.letters.O[5]);
  const lettersDwg=await download('dwg');
  const decoded=await page.evaluate(async bytes=>{
    const {decodeDwg}=await import('/cad-codec/codec.js');
    return new TextDecoder().decode(await decodeDwg(new Uint8Array(bytes)));
  },[...lettersDwg]);
  assert.deepEqual(textEntities(decoded),['O','7 AM - 9 AM','25']);
  const [draft]=await Promise.all([page.waitForEvent('download'),field('save').click()]);
  await field('reset').click();
  await input.setInputFiles({name:'fhwa.json',mimeType:'application/json',buffer:readFileSync(await draft.path())});
  await d.getByText('Opened fhwa.json').waitFor();
  assert.equal((await download('svg')).toString(),exactSvg);
  await text.fill('');assert(await d.locator('[data-export=dwg]').isDisabled());
  await field('reset').click();assert.equal((await labels())[0],'NO PARKING');
  await d.getByText('Panel schedule',{exact:true}).click();
  await field('panel-name').fill('  =SUM(A1), "Main"');
  await field('quantity').fill('3');
  await text.fill('+Test\nA,B');
  await field('duplicate').click();
  await field('panel-name').fill('@Second');
  await field('type').selectOption('Street name');
  await field('quantity').fill('2');
  await text.fill('Soto St');
  assert((await field('totals').textContent()).includes('5 panels · 10.50 ft²'));
  const [csvFile]=await Promise.all([page.waitForEvent('download'),field('csv').click()]);
  const csv=readFileSync(await csvFile.path(),'utf8');
  assert(csv.includes('"\'  =SUM(A1), ""Main"""')&&csv.includes('"\'@Second"')&&csv.includes('"\'+'+'Test / A,B"'));
  assert(csv.includes('"Project total","","","","",5,"",10.5'));
  for(const q of ['0','1.5','10000']){
    await field('quantity').fill(q);
    assert(await field('csv').isDisabled()&&await field('save').isDisabled());
  }
  await field('quantity').fill('2');
  const [multi]=await Promise.all([page.waitForEvent('download'),field('save').click()]);
  const collection=readFileSync(await multi.path());
  await field('picker').selectOption('0');
  assert.equal(await text.inputValue(),'+Test\nA,B');
  await field('remove').click();
  assert.equal(await text.inputValue(),'Soto St');
  await field('undo').click();
  assert.equal(await field('quantity').inputValue(),'3');
  await input.setInputFiles({name:'collection.json',mimeType:'application/json',buffer:collection});
  await d.getByText('Opened collection.json').waitFor();
  assert.equal(await text.inputValue(),'Soto St');
  assert.equal(await field('picker').inputValue(),'1');
  const broken=JSON.parse(collection);
  broken.panels[0].quantity=0;
  await input.setInputFiles({name:'bad.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(broken))});
  await d.getByText(/Cannot open/).waitFor();
  assert.equal(await text.inputValue(),'Soto St');
  await field('picker').selectOption('0');
  assert.equal(await field('quantity').inputValue(),'3');
  await page.setViewportSize({width:320,height:568});
  assert(await d.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await page.keyboard.press('Escape');
  await page.locator('[data-sign-editor]').click();await d.waitFor();
  assert.deepEqual(errors,[]);
  console.log('PASS multi-panel projects, CSV escaping and area totals, old projects, six FHWA series, exact FHWA line height persistence, unsupported character and network recovery, proof paths, editable DWG, sign editor gate, 5 presets, draft retention, 5 viewports, SVG, inch DXF and decoded AC1015 DWG text and outlines.');
}finally{await browser.close();}
