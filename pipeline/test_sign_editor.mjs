// Run from repository root. Optional first argument points to staged editor JS and CSS.
// Official signs: every default legend reproduces its FHWA 2024 SHS face, edits
// keep the measured series, height and position, and CAD keeps the SHS outlines.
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
const editorSource=readFileSync(root+'/sign-editor.js','utf8');
assert(editorSource.includes('/js/sign-official.json?v='+shortHash(root+'/sign-official.json')));
assert(!/Arial bold|Arial regular|Unverified concept/.test(editorSource),'non-FHWA lettering or concept wording remains');
const official=JSON.parse(readFileSync(root+'/sign-official.json'));
const alphabet=JSON.parse(readFileSync(root+'/sign-alphabets.json')).series;
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN});
try{
  const page=await browser.newPage({viewport:{width:1120,height:870}});
  page.setDefaultTimeout(15000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  let letterRequests=0;
  await page.route('**/*',route=>{
    const path=new URL(route.request().url()).pathname;
    if(path==='/signs/')return route.fulfill({contentType:'text/html',body:'<!doctype html><html class="library"><head><meta charset="utf-8"><link rel="stylesheet" href="/js/library.css"><link rel="stylesheet" href="/js/sign-editor.css"></head><body><dialog id="access">Access required</dialog><a href="/signs/?editor=1" data-sign-editor>Design a sign</a><script>document.querySelector("#access").showModal()</script><script src="/js/sign-editor.js"></script></body></html>'});
    if(path==='/js/sign-alphabets.json'){letterRequests++;return route.fulfill({path:root+'/sign-alphabets.json'});}
    if(path==='/js/sign-official.json')return route.fulfill({path:root+'/sign-official.json'});
    if(path.startsWith('/js/sign-editor.'))return route.fulfill({path:root+'/'+path.split('/').at(-1)});
    if(/^\/(cad-codec\/|cad-legend\/|js\/library\.css)/.test(path))return route.fulfill({path:'public'+path});
    return route.abort();
  });
  await page.goto('https://sds.test/signs/?editor=1');
  const d=page.locator('#se-dialog'), field=k=>d.locator('[data-'+k+']');
  assert(await d.isHidden());
  await page.evaluate(()=>{const gate=document.querySelector('#access');gate.close();gate.remove();});
  await d.waitFor();
  const svg=()=>d.locator('.se-stage svg');
  await svg().waitFor();
  const status=()=>d.getByRole('status').textContent();
  const legends=()=>d.locator('.se-stage svg g[data-slot]').evaluateAll(gs=>gs.map(g=>g.getAttribute('aria-label')));
  const box=id=>d.locator('.se-stage svg g[data-slot="'+id+'"]').evaluate(g=>{const b=g.getBBox(),m=g.getCTM(),s=g.ownerSVGElement.getCTM().inverse().multiply(m);
    const p=[new DOMPoint(b.x,b.y),new DOMPoint(b.x+b.width,b.y+b.height)].map(q=>q.matrixTransform(s));return [p[0].x,p[0].y,p[1].x,p[1].y];});
  // Official types first, custom panel last and labeled.
  const options=await field('type').locator('option').evaluateAll(os=>os.map(o=>o.value));
  assert.deepEqual(options.slice(0,-1),official.templates.map(t=>t.code));
  assert.equal(options.at(-1),'Custom (not a standard sign)');
  assert.equal(await field('type').inputValue(),official.templates[0].code);
  // Every default reproduces the official legend: series, size and placement.
  for(const t of official.templates){
    await field('type').selectOption(t.code);
    assert.equal(await field('kind').textContent(),t.kindLabel);
    assert.equal(await d.getByRole('status').textContent(),'');
    assert.equal(await field('size').textContent(),t.w+' × '+t.h+' in',t.code);
    assert.deepEqual(await legends(),t.slots.map(s=>s.case==='upper'?s.text.toUpperCase():s.text));
    for(const slot of t.slots){
      const g=d.locator('.se-stage svg g[data-slot="'+slot.id+'"]');
      assert.equal(await g.getAttribute('data-series'),slot.series);
      const first=[...slot.text].find(c=>c!==' ');
      assert.equal(await g.locator('path').first().getAttribute('d'),alphabet[slot.series].letters[first][5]);
      const [x0,,x1]=await box(slot.id);
      assert(Math.abs((x1-x0)-slot.officialWidth)<1.5,t.code+' '+slot.id+' width '+(x1-x0)+' vs '+slot.officialWidth);
      const target=slot.align==='middle'?slot.anchor:slot.anchor+slot.officialWidth/2;
      assert(Math.abs((x0+x1)/2-target)<1.5,t.code+' '+slot.id+' position');
    }
    assert(await svg().evaluate((s,code)=>s.querySelector('title').textContent.startsWith(code),t.code));
  }
  const caCodes=['R26K(CA)','R26L(CA)','R30C(CA)','R30D(CA)','R30E(CA)','R30F(CA)'];
  assert.deepEqual(official.templates.filter(t=>t.authority==='Caltrans').map(t=>t.code),caCodes);
  for(const code of caCodes){
    const t=official.templates.find(row=>row.code===code);
    await field('type').selectOption(code);
    assert.equal(await field('source').textContent(),'Caltrans PDF');
    assert.equal(await field('source').getAttribute('href'),t.sourceUrl);
    assert.equal(await svg().locator('title').textContent(),code+' · Caltrans sign specification');
    assert.equal(await field('official').locator('input,select').count(),0);
  }
  // Parking: time edits keep 2 in Series B and the official face; too long is refused.
  await field('type').selectOption('R7-2');
  await d.locator('input[data-slot=from]').fill('7 am');
  assert.deepEqual(await legends(),['7 AM','TO 5:30 PM']);
  assert.equal(await d.locator('input[data-slot=to]').inputValue(),'5:30 PM');
  await d.locator('input[data-slot=to]').fill('10:30 PM EXCEPT SUNDAY');
  assert.equal(await status(),'Too long: “TO 10:30 PM EXCEPT SUNDAY”');
  assert(await d.locator('[data-export=dwg]').isDisabled());
  await d.locator('input[data-slot=to]').fill('6 PM');
  assert(!(await d.locator('[data-export=dwg]').isDisabled()));
  await d.locator('input[data-slot=to]').fill('6 PM ¶');
  assert.equal(await status(),'Not on road signs: ¶');
  await d.locator('input[data-slot=to]').fill('6 PM');
  // Arrow sign: the arrow mirrors about the panel center.
  await field('type').selectOption('R7-2a');
  const arrowX=()=>d.locator('.se-stage svg > g:not([data-slot])').last().evaluate(g=>{const b=g.getBoundingClientRect(),s=g.ownerSVGElement.getBoundingClientRect();return (b.left+b.right)/2-(s.left+s.right)/2;});
  const right=await arrowX();
  await d.locator('[data-arrow=arrow]').selectOption('left');
  assert(Math.abs(await arrowX()+right)<1,'arrow mirrored');
  // Red any-time signs: the official two-way arrow by default, or the official one-way arrow either side.
  const groupsOf=await field('type').locator('optgroup').evaluateAll(gs=>gs.map(g=>g.label));
  assert.equal(groupsOf[0],'No parking and no stopping');
  assert.equal(official.templates[0].code,'R7-4a');
  const same=(html,svg,m)=>assert.equal(html.replace(/><\/\w+>/g,'/>'),svg,m);
  for(const code of ['R7-4a','R7-4','R7-3']){
    await field('type').selectOption(code);
    const a=official.templates.find(t=>t.code===code).arrows[0];
    assert.equal(await d.locator('[data-arrow=arrow]').inputValue(),'both');
    const arrow=()=>d.locator('.se-stage svg > g:not([data-slot])').last();
    same(await arrow().innerHTML(),a.both.svg,code+' two-way arrow is the official one');
    assert(Math.abs(await arrowX())<1,code+' two-way arrow centered');
    await d.locator('[data-arrow=arrow]').selectOption('left');
    same(await arrow().innerHTML(),a.svg);
    const left=await arrowX();
    await d.locator('[data-arrow=arrow]').selectOption('right');
    assert(Math.abs(await arrowX()+left)<1,code+' one-way arrow mirrored');
    assert.equal(await d.getByRole('status').textContent(),'');
  }
  await field('type').selectOption('R7-1');
  await d.locator('[data-arrow=arrow]').selectOption('both');
  same(await d.locator('.se-stage svg > g:not([data-slot])').last().innerHTML(),official.templates.find(t=>t.code==='R7-1').arrows[0].both.svg);
  assert.equal(await d.locator('[data-arrow=arrow] option').count(),3);
  await field('type').selectOption('R7-2a');
  assert.equal(await d.locator('[data-arrow=arrow] option').count(),2);
  // Speed limit: numerals stay 12 in Series E(M).
  await field('type').selectOption('R2-1');
  await d.locator('input[data-slot=speed]').fill('25');
  assert.deepEqual(await legends(),['25']);
  assert.equal(await d.locator('.se-stage svg g[data-slot=speed]').getAttribute('data-series'),'EM');
  // Guide sign: arrow side moves the legend as the official D1-2 shows, and a long legend lengthens the panel.
  await field('type').selectOption('D1-1');
  const t1=official.templates.find(t=>t.code==='D1-1'),line=t1.slots[0];
  assert(Math.abs((await box('line1'))[0]-line.layouts.left.start)<1.5);
  await d.locator('[data-arrow=arrow]').selectOption('right');
  assert(Math.abs((await box('line1'))[0]-line.layouts.right.start)<1.5);
  await d.locator('input[data-slot=line1]').fill('Union Station Gateway');
  const size=await field('size').textContent();
  assert.match(size,/^\d+ × 18 in$/);
  const width=+size.split(' ')[0];assert(width>54&&Number.isInteger(width));
  // Interface stays plain: no series, SHS or measurement wording on screen.
  assert(!/Series|SHS|FHWA|measured|official/i.test(await d.locator('.se-preview,.se-controls,footer').evaluateAll(n=>n.map(e=>e.innerText).join(' '))));
  const [,,textRight]=await box('line1');
  const arrowLeft=await svg().evaluate(s=>{const g=[...s.querySelectorAll(':scope > g:not([data-slot])')].at(-1),b=g.getBBox(),m=s.getCTM().inverse().multiply(g.getCTM());return new DOMPoint(b.x,b.y).matrixTransform(m).x;});
  const officialGap=line.layouts.left.start-t1.arrows[0].span[1];
  assert(arrowLeft-textRight>=officialGap-1,'legend keeps the official arrow gap');
  assert.equal(await svg().getAttribute('width'),width+'in');
  // Exports: SVG, DXF and DWG keep the official outlines and FHWA letter loops.
  const download=async format=>{
    const [file]=await Promise.all([page.waitForEvent('download'),d.locator('[data-export='+format+']').click()]);
    return readFileSync(await file.path());
  };
  const layers=data=>{
    const lines=data.replaceAll('\r','').split('\n').map(s=>s.trim()),count={};
    let entity=[];
    const flush=()=>{if(entity[0]?.[1]==='LWPOLYLINE'){const l=entity.find(([k])=>k==='8')?.[1];count[l]=(count[l]||0)+1;}};
    for(let i=0;i<lines.length-1;i+=2){if(lines[i]==='0'){flush();entity=[];}entity.push([lines[i],lines[i+1]]);}
    flush();return count;
  };
  const svgFile=(await download('svg')).toString();
  assert(svgFile.includes('FHWA 2024 SHS layout')&&svgFile.includes('width="'+width+'in"'));
  const dxf=(await download('dxf')).toString();
  const dxfLayers=layers(dxf);
  assert(dxfLayers['P-SIGN']>4&&dxfLayers['P-SIGN-TEXT']>=18,JSON.stringify(dxfLayers));
  assert(dxf.includes('$INSUNITS\n70\n1\n'));
  const entitySection=dxf.split(/\nENTITIES\n/)[1].split('\nENDSEC')[0];
  const extents=[...entitySection.matchAll(/\n10\n(-?[\d.]+)\n20\n(-?[\d.]+)/g)].map(m=>[+m[1],+m[2]]);
  assert(Math.max(...extents.map(p=>p[0]))<=width+.01&&Math.min(...extents.map(p=>p[0]))>=-.01);
  assert(Math.max(...extents.map(p=>p[1]))<=18.01&&Math.min(...extents.map(p=>p[1]))>=-.01);
  const dwg=await download('dwg');
  assert.equal(dwg.subarray(0,6).toString(),'AC1015');
  const decoded=await page.evaluate(async bytes=>{
    const {decodeDwg}=await import('/cad-codec/codec.js');
    return new TextDecoder().decode(await decodeDwg(new Uint8Array(bytes)));
  },[...dwg]);
  assert.deepEqual(layers(decoded),dxfLayers);
  // Projects: save, reset and reopen restores the official legend and arrow.
  const input=d.locator('input[type=file]');
  const [saved]=await Promise.all([page.waitForEvent('download'),field('save').click()]);
  const project=readFileSync(await saved.path());
  assert.equal(JSON.parse(project).panels[0].type,'D1-1');
  await field('reset').click();
  assert.deepEqual(await legends(),['Pulaski']);
  await input.setInputFiles({name:'guide.json',mimeType:'application/json',buffer:project});
  await d.getByText('Opened guide.json').waitFor();
  assert.deepEqual(await legends(),['Union Station Gateway']);
  assert.equal(await d.locator('[data-arrow=arrow]').inputValue(),'right');
  assert.equal((await download('svg')).toString(),svgFile);
  const tampered=JSON.parse(project);tampered.panels[0].settings.arrows.arrow='up';
  await input.setInputFiles({name:'bad.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(tampered))});
  await d.getByText(/Cannot open/).waitFor();
  // Schedule: two official rows in one drawing and CSV with SHS series.
  await d.getByText('Several signs',{exact:true}).click();
  await field('panel-name').fill('=Gateway');
  await field('quantity').fill('2');
  await field('duplicate').click();
  await field('type').selectOption('R7-2');
  await field('quantity').fill('3');
  await field('duplicate').click();
  await field('type').selectOption('R26K(CA)');
  await field('quantity').fill('1');
  const [csvFile]=await Promise.all([page.waitForEvent('download'),field('csv').click()]);
  const csv=readFileSync(await csvFile.path(),'utf8');
  assert(csv.includes('"\'=Gateway","D1-1 Destination (1 line)","Union Station Gateway"'));
  assert(csv.includes('"FHWA B 2 in"')&&csv.includes('"FHWA 2024 SHS layout"'));
  assert(csv.includes('"R26K(CA) Tow-Away No Parking"')&&csv.includes('"Caltrans face","Caltrans fixed legend"'));
  assert(csv.includes('"Caltrans sign specification, R26K(CA), 2012-01-13","Caltrans sign specification"'));
  const [set]=await Promise.all([page.waitForEvent('download'),d.locator('[data-set=dxf]').click()]);
  const setDxf=readFileSync(await set.path()).toString();
  assert(setDxf.includes('SHS D1-1')&&setDxf.includes('SHS R7-2'));
  assert(setDxf.includes('CA R26K(CA)'));
  // Old projects with generic types open as labeled custom panels in FHWA lettering.
  const legacy={format:'SDS-sign-v1',type:'Parking',settings:{text:'NO PARKING\n7 AM - 9 AM',width:'12',height:'18',layout:'first',color:'Red on white',
    scale:'95',font:'700',border:true,caps:false,margin:'10.5',spacing:'80',radius:'0.5',ref:'',styles:[]}};
  await input.setInputFiles({name:'legacy.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(legacy))});
  await d.getByText('Opened legacy.json').waitFor();
  assert.equal(await field('type').inputValue(),'Custom (not a standard sign)');
  assert.equal(await field('font').inputValue(),'D');
  assert.equal(await field('kind').textContent(),'Custom · not a standard sign');
  await page.waitForFunction(()=>document.querySelector('#se-dialog .se-stage svg g[data-series="D"]'));
  assert.equal(await d.locator('.se-stage svg text').count(),0);
  const custom=(await download('svg')).toString();
  assert(custom.includes('Not an SHS layout')&&custom.includes('#bf311a'));
  assert.equal(letterRequests,1);
  // Layout: no overflow from desktop to phone.
  for(const [width,height] of [[1440,900],[768,860],[390,844],[320,568]]){
    await page.setViewportSize({width,height});
    assert(await d.evaluate(el=>[el,el.querySelector('.se-body'),el.querySelector('.se-controls')].every(n=>n.scrollWidth<=n.clientWidth+1)),'overflow '+width);
    if(process.env.SDS_SCREEN)await page.screenshot({path:process.env.SDS_SCREEN+width+'.png'});
  }
  await page.keyboard.press('Escape');
  await page.locator('[data-sign-editor]').click();await d.waitFor();
  assert.deepEqual(errors,[]);
  console.log('PASS '+official.templates.length+' pinned publisher faces reproduce their geometry, provenance, measured edits, exports, projects, schedule CSV and set DXF, with 4 viewports.');
}finally{await browser.close();}
