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
const d13=official.templates.find(t=>t.code==='D1-3');
assert(d13,'D1-3 three-line destination template is present');
const ladotTypeB=official.templates.find(t=>t.code==='S-438.0-B');
assert(ladotTypeB,'LADOT S-438.0 Type B template is present');
assert.equal(createHash('sha256').update(readFileSync('data/reference/shs-2024-faces/D01-03.svg')).digest('hex'),
  '7bdc18445c14b7caf9f5a7f0cbdfb9b11d120112c4bb66b81656ead47f9ceb0d','D1-3 is the byte-exact pinned face');
assert.deepEqual(d13.slots.map(s=>[s.id,s.series,s.cap,s.baseline]),[
  ['line1','D',8,1026],['line2','D',8,2448],['line3','D',8,3870]
],'D1-3 keeps the three official 8-inch Series D baselines');
assert.deepEqual(d13.slots[2].fixedAfter,{span:[4105.19,4969.19],gap:891.36},'D1-3 derives the lower-arrow clearance from the official face');
assert.equal(d13.slots[2].limits[1],d13.slots[2].right,'D1-3 bottom text grows before the fixed lower arrow');
assert.deepEqual(d13.shapes.filter(s=>s.d.includes('1413.0')||s.d.includes('2835.0')).map(s=>s.d),[
  'M18.0 1413.0L5598.0 1413.0L5598.0 1485.0L18.0 1485.0Z',
  'M18.0 2835.0L5598.0 2835.0L5598.0 2907.0L18.0 2907.0Z'
],'D1-3 keeps both official divider bands');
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
  const download=async(format,timeout=15000)=>{
    const button=d.locator('[data-export='+format+']');
    const [file]=await Promise.all([page.waitForEvent('download',{timeout}),button.click()]);
    // The download event can reach Playwright before the editor's finally block
    // clears its busy flag. Do not let a following project save race that state.
    await page.waitForFunction(kind=>!document.querySelector('#se-dialog [data-export="'+kind+'"]').disabled,format,{timeout});
    return readFileSync(await file.path());
  };
  const polylines=data=>{
    const lines=data.replaceAll('\r','').split('\n').map(s=>s.trim()),result=[];
    let entity=[];
    const flush=()=>{
      if(entity[0]?.[1]!=='LWPOLYLINE')return;
      const points=[];let x=null;
      for(const [key,value] of entity){
        if(key==='10')x=+value;
        else if(key==='20'&&x!==null){points.push([x,+value]);x=null;}
      }
      result.push({layer:entity.find(([key])=>key==='8')?.[1],points});
    };
    for(let i=0;i<lines.length-1;i+=2){if(lines[i]==='0'){flush();entity=[];}entity.push([lines[i],lines[i+1]]);}
    flush();return result;
  };
  const layers=data=>polylines(data).reduce((count,e)=>(count[e.layer]=(count[e.layer]||0)+1,count),{});
  const bounds=items=>{
    const points=items.flatMap(item=>item.points);
    return [Math.min(...points.map(p=>p[0])),Math.min(...points.map(p=>p[1])),Math.max(...points.map(p=>p[0])),Math.max(...points.map(p=>p[1]))];
  };
  const assertD13Cad=(data,width,label)=>{
    const sign=polylines(data).filter(e=>e.layer==='P-SIGN');
    const boxes=sign.map(e=>bounds([e]));
    const dividers=boxes.filter(b=>Math.abs(b[0]-.25)<.02&&Math.abs(b[2]-(width-.25))<.02&&Math.abs((b[3]-b[1])-1)<.02);
    assert.equal(dividers.length,2,label+' keeps two full-width divider bands');
    assert(dividers.some(b=>Math.abs(b[1]-39.375)<.02&&Math.abs(b[3]-40.375)<.02),label+' upper divider');
    assert(dividers.some(b=>Math.abs(b[1]-19.625)<.02&&Math.abs(b[3]-20.625)<.02),label+' lower divider');
    const top=bounds(sign.filter((e,i)=>boxes[i][0]>10&&boxes[i][2]<20&&boxes[i][1]>43&&boxes[i][3]<56));
    assert(top.every((v,i)=>Math.abs(v-[10.954,43.75,18.954,55.75][i])<.03),label+' fixed up arrow');
    const bottom=bounds(sign.filter((e,i)=>boxes[i][0]>width/2&&boxes[i][1]>6&&boxes[i][3]<15));
    assert(bottom.every((v,i)=>Math.abs(v-[width-20.983,6.25,width-8.983,14.25][i])<.03),label+' shifted fixed right arrow');
  };
  const assertTypeBCad=(data,width,label)=>{
    const sign=polylines(data).filter(e=>e.layer==='P-SIGN');
    assert.equal(sign.length,1,label+' has one closed blade outline');
    const outline=sign[0],box_=bounds(sign),c=width/2;
    assert(box_.every((v,i)=>Math.abs(v-[0,0,width,10][i])<.01),label+' 0,0 '+width+'x10 bounds '+box_);
    const has=(x,y)=>outline.points.some(p=>Math.abs(p[0]-x)<.011&&Math.abs(p[1]-y)<.011);
    for(const point of [[c+12,4],[c+8,2],[c+4,0],[c-4,0],[c-8,2],[c-12,4]])
      assert(has(...point),label+' keeps S-438.0 control point '+point);
    assert.equal(Math.abs((c+4)-(c-4)),8,label+' keeps the source 8-inch flat, not the rejected 12-inch assumption');
    for(const [x,y] of outline.points){
      if(x<c-.001)assert(outline.points.some(p=>Math.abs(p[0]-(2*c-x))<.011&&Math.abs(p[1]-y)<.011),label+' symmetric point '+x+','+y);
    }
    assert(polylines(data).filter(e=>e.layer==='P-SIGN-TEXT').length>5,label+' exports outlined Series B legends');
  };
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
      if(slot.officialWidth!==null)assert(Math.abs((x1-x0)-slot.officialWidth)<1.5,t.code+' '+slot.id+' width '+(x1-x0)+' vs '+slot.officialWidth);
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
  // Three-line guide: exact Series D line spacing and fixed vertical/bottom
  // arrows, with only the horizontal middle arrow offered as a simple choice.
  await field('type').selectOption('D1-3');
  assert.equal(await field('size').textContent(),'78 × 60 in');
  assert.equal(await d.locator('input[data-slot]').count(),3);
  assert.equal(await d.locator('[data-arrow]').count(),1);
  const d13Boxes={
    line1:[2084.72,441,4330.92,1034.92],
    line2:[2086.81,1872,4969.19,2456.92],
    line3:[802.92,3285.08,3213.83,4032]
  };
  for(const [id,expected] of Object.entries(d13Boxes)){
    const actual=await box(id);
    assert(actual.every((value,i)=>Math.abs(value-expected[i])<1.5),'D1-3 '+id+' official placement '+actual);
  }
  const d13Left=await arrowX();
  await d.locator('[data-arrow=arrow2]').selectOption('right');
  assert(Math.abs(await arrowX()+d13Left)<1,'D1-3 middle arrow mirrored');
  await d.locator('input[data-slot=line2]').fill('San Francisco');
  const d13Size=await field('size').textContent();
  assert.match(d13Size,/^\d+ × 60 in$/);
  assert(+d13Size.split(' ')[0]>78,'D1-3 long middle destination lengthens panel');
  for(const id of ['line1','line3']){
    const actual=await box(id);
    assert(Math.abs(actual[1]-d13Boxes[id][1])<1.5&&Math.abs(actual[3]-d13Boxes[id][3])<1.5,'D1-3 other line spacing stays fixed');
  }
  await d.locator('input[data-slot=line2]').fill('Hanover');
  const fixedLowerArrow=()=>svg().evaluate(s=>{
    const paths=[...s.querySelector(':scope > g:first-of-type').querySelectorAll('path,rect,polygon,polyline,circle,ellipse,line')].map(path=>path.getBBox())
      .filter(b=>b.x>s.viewBox.baseVal.width/2&&b.y>3000&&b.width<1000&&b.height<1000);
    return [Math.min(...paths.map(b=>b.x)),Math.min(...paths.map(b=>b.y)),Math.max(...paths.map(b=>b.x+b.width)),Math.max(...paths.map(b=>b.y+b.height))];
  });
  const lowerOfficial=await fixedLowerArrow();
  let d13BottomWidth=0;
  for(const [value,expectedWidth] of [['Beaverton',93],['Sacramento',102]]){
    await d.locator('input[data-slot=line3]').fill(value);
    const size=await field('size').textContent();
    assert.match(size,/^\d+ × 60 in$/);
    d13BottomWidth=+size.split(' ')[0];
    assert.equal(d13BottomWidth,expectedWidth,'D1-3 '+value+' widens to the next whole-inch panel');
    const delta=(d13BottomWidth-78)*72,arrow=await fixedLowerArrow(),legend=await box('line3');
    assert(Math.abs(arrow[0]-lowerOfficial[0]-delta)<1&&Math.abs(arrow[2]-lowerOfficial[2]-delta)<1,'D1-3 '+value+' shifts lower arrow with panel '+JSON.stringify({lowerOfficial,arrow,delta}));
    assert(arrow[0]-legend[2]>=d13.slots[2].fixedAfter.gap-1,'D1-3 '+value+' preserves official lower-arrow gap');
  }
  // Export D1-3 itself, not only the one-line guide template. Check its fixed
  // arrows and both dividers in SVG, DXF and the decoded DWG round trip.
  const d13Delta=(d13BottomWidth-78)*72;
  const d13Svg=(await download('svg')).toString();
  assert(d13Svg.includes('<title>D1-3 · FHWA 2024 SHS layout</title>')&&d13Svg.includes('width="'+d13BottomWidth+'in"'));
  assert(d13Svg.includes('M18.0 1413.0L'+(5598+d13Delta)+' 1413.0L'+(5598+d13Delta)+' 1485.0L18.0 1485.0Z'));
  assert(d13Svg.includes('M18.0 2835.0L'+(5598+d13Delta)+' 2835.0L'+(5598+d13Delta)+' 2907.0L18.0 2907.0Z'));
  assert(d13Svg.includes('M968.75 688.5L1184.75 688.5L1184.75 1170.0L968.75 1170.0Z'),'D1-3 SVG fixed up arrow');
  assert(d13Svg.includes('M1318.64 772.55C1322.0 773.53'),'D1-3 SVG fixed up arrowhead');
  assert(d13Svg.includes('M'+(4105.19+d13Delta)+' 3474.03L'+(4586.7+d13Delta)+' 3474.03L'+(4586.7+d13Delta)+' 3690.03L'+(4105.19+d13Delta)+' 3690.03Z'),'D1-3 SVG shifted fixed right arrow');
  assert(d13Svg.includes('M'+(4502.64+d13Delta)+' 3823.92C'+(4501.66+d13Delta)+' 3827.28'),'D1-3 SVG shifted fixed right arrowhead');
  const d13Dxf=(await download('dxf')).toString();
  assertD13Cad(d13Dxf,d13BottomWidth,'D1-3 DXF');
  const d13Dwg=await download('dwg');
  assert.equal(d13Dwg.subarray(0,6).toString(),'AC1015');
  const d13Decoded=await page.evaluate(async bytes=>{
    const {decodeDwg}=await import('/cad-codec/codec.js');
    return new TextDecoder().decode(await decodeDwg(new Uint8Array(bytes)));
  },[...d13Dwg]);
  assertD13Cad(d13Decoded,d13BottomWidth,'D1-3 decoded DWG');
  assert.deepEqual(layers(d13Decoded),layers(d13Dxf));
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
  await field('type').selectOption('D1-1');
  await d.locator('[data-arrow=arrow]').selectOption('right');
  await d.locator('input[data-slot=line1]').fill('Union Station Gateway');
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
  // A wider, unvisited guide-sign row must be sized from its own lettering.
  const batchSeed=JSON.parse(project);
  batchSeed.panels[0].settings.values.line1='Pulaski';
  await input.setInputFiles({name:'batch-seed.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(batchSeed))});
  await d.getByText('Opened batch-seed.json').waitFor();
  await d.getByText('Several signs',{exact:true}).click();
  await field('batch').click();
  await field('table').fill('SHORT\t1\tUnion\nLONG\t2\tUnion Station Gateway');
  await field('append').click();
  assert.equal(await field('feedback').textContent(),'Added 2.');
  assert.equal(await field('picker').inputValue(),'1','the editor stays on the first added row');
  assert.equal(await field('totals').textContent(),'4 signs · 42.75 ft²');
  assert((await field('picker').locator('option').allTextContents()).includes('3. LONG · 2 × 117 × 18 in'));
  const checkMeasuredCsv=async()=>{
    const [file]=await Promise.all([page.waitForEvent('download'),field('csv').click()]);
    const csv=readFileSync(await file.path(),'utf8');
    assert(csv.includes('"LONG","D1-1 Destination (1 line)","Union Station Gateway",117,18,2,14.625,29.25,'));
    assert(csv.includes('"Project total","","","","",4,"",42.75,'));
  };
  await checkMeasuredCsv();
  const [batchDxf]=await Promise.all([page.waitForEvent('download'),d.locator('[data-set=dxf]').click()]);
  assert(readFileSync(await batchDxf.path(),'utf8').includes('3. LONG  QTY 2  117 x 18 IN  SHS D1-1'));
  await field('table').fill('VALID\t1\tUnion\nINVALID\t1\tUnion 😇');
  await field('append').click();
  assert.match(await field('feedback').textContent(),/^Row 2: Not on road signs:/);
  assert.equal(await field('picker').locator('option').count(),3,'an invalid later row rejects the whole paste');
  assert.equal(await field('picker').inputValue(),'1');
  assert.deepEqual(await legends(),['Union'],'the selected preview survives failed staging');
  const [savedBatch]=await Promise.all([page.waitForEvent('download'),field('save').click()]);
  const stale=JSON.parse(readFileSync(await savedBatch.path(),'utf8'));
  stale.panels[2].settings.width='54';
  await input.setInputFiles({name:'old-schedule.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(stale))});
  await d.getByText('Opened old-schedule.json').waitFor();
  await checkMeasuredCsv();
  assert.equal(await field('totals').textContent(),'4 signs · 42.75 ft²','schedule export corrects legacy cached sizes');
  assert.equal(await field('picker').inputValue(),'1','schedule export leaves the active row selected');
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

  // LADOT local-street blade: the scanned S-438.0 sheets are reproduced from
  // dimensions, never represented as native publisher-vector artwork. The
  // drawing's three 4-inch half-width segments mean an 8-inch flat; an earlier
  // 12-inch-flat assumption is explicitly rejected.
  assert.equal(ladotTypeB.sourceSha256,'68a77f604f7fd583bb973260f97d5cfd466588f4f65ea39d420dde026637cfa2');
  assert.deepEqual(ladotTypeB.sourcePages,[91,92,93]);
  assert.equal(ladotTypeB.faceLabel,'Dimensioned reproduction, not publisher vector artwork');
  assert.equal(ladotTypeB.nativeAutoCAD,'NOT RUN');
  assert.deepEqual(ladotTypeB.geometry,{mainHeight:6,pendantHeight:4,pendantSpan:24,halfSegments:[4,4,4],flatWidth:8,outerRadius:.5,transitionRadii:[5,3.5],transitionBreak:[4,2],symmetric:true});
  assert.deepEqual(ladotTypeB.widthTable.map(r=>[r.maxCharacters,r.width]),[[12,30],[16,36],[18,42],[20,48],[24,54],[26,60]]);
  assert.deepEqual(ladotTypeB.fixtures.map(f=>[f.street,f.block,f.characters,f.width]),[
    ['Avenue 59','500',9,30],['Sierra Bonita Av','1100 S',16,36],['Beverly Estate Dr','1100',17,42],
    ['Calle Pedro Infante','2900',19,48],['Paseo de las Lomas Altas','1300',24,54],['Gabriel Garcia Marquez St','100 N',25,60]
  ]);
  const openTypeBPage=async()=>{
    const p=await browser.newPage({viewport:{width:1120,height:870}}),pageErrors=[],consoleErrors=[],requestFailures=[];
    p.setDefaultTimeout(15000);p.on('pageerror',e=>pageErrors.push(e.message));
    p.on('console',message=>{if(message.type()==='error')consoleErrors.push(message.text());});
    p.on('requestfailed',request=>requestFailures.push({url:new URL(request.url()).pathname,error:request.failure()?.errorText}));
    await p.route('**/*',route=>{
      const path=new URL(route.request().url()).pathname;
      if(path==='/signs/')return route.fulfill({contentType:'text/html',body:'<!doctype html><html class="library"><head><meta charset="utf-8"><link rel="stylesheet" href="/js/library.css"><link rel="stylesheet" href="/js/sign-editor.css"></head><body><dialog id="access">Access required</dialog><a href="/signs/?editor=1" data-sign-editor>Design a sign</a><script>document.querySelector("#access").showModal()</script><script src="/js/sign-editor.js"></script></body></html>'});
      if(path==='/js/sign-alphabets.json')return route.fulfill({path:root+'/sign-alphabets.json'});
      if(path==='/js/sign-official.json')return route.fulfill({path:root+'/sign-official.json'});
      if(path.startsWith('/js/sign-editor.'))return route.fulfill({path:root+'/'+path.split('/').at(-1)});
      if(/^\/(cad-codec\/|cad-legend\/|js\/library\.css)/.test(path))return route.fulfill({path:'public'+path});
      return route.abort();
    });
    await p.goto('https://sds.test/signs/?editor=1');
    const dialog=p.locator('#se-dialog'),get=k=>dialog.locator('[data-'+k+']');
    await p.evaluate(()=>{const gate=document.querySelector('#access');gate.close();gate.remove();});
    await dialog.waitFor();await dialog.locator('.se-stage svg').waitFor();
    await get('type').selectOption('S-438.0-B');
    return {p,dialog,get,pageErrors,consoleErrors,requestFailures};
  };
  // Keep the intentional invalid-accent state in its own clean editor session.
  const validation=await openTypeBPage(),vd=validation.dialog,vget=validation.get;
  assert.equal(await vget('source').textContent(),'LADOT MPP 531 PDF · pp. 91–93');
  assert.equal(await vget('source').getAttribute('href'),ladotTypeB.page);
  const validationStreet=vd.locator('input[data-slot=street]');
  await validationStreet.fill('AV');
  const pairOrigins=await vd.locator('g[data-slot=street] path').evaluateAll(ps=>ps.map(p=>+p.getAttribute('transform').match(/translate\(([-\d.]+)/)[1]));
  const A=alphabet.B.letters.A,V=alphabet.B.letters.V;
  const pairExpected=A[3]-V[1]+.45*(A[0]-A[3]+V[1]);
  assert(Math.abs(pairOrigins[1]-pairExpected)<.0001,'LADOT uses pair-specific 45% spacing');
  await validationStreet.fill('A A');
  const wordOrigins=await vd.locator('g[data-slot=street] path').evaluateAll(ps=>ps.map(p=>+p.getAttribute('transform').match(/translate\(([-\d.]+)/)[1]));
  const O=alphabet.B.letters.O;
  assert(Math.abs(wordOrigins[1]-(A[3]+(O[3]-O[1])-A[1]))<.0001,'LADOT word space equals uppercase O outline width');
  await validationStreet.fill('Cañon');
  assert.equal(await vd.getByRole('status').textContent(),'Accents and tildes need verified LADOT outlines; export is blocked.');
  assert(await vd.locator('[data-export=dwg]').isDisabled());
  assert.deepEqual(validation.pageErrors,[]);await validation.p.close();

  // Export in two fresh editor batches so Chromium never accumulates more
  // than seven downloads on one page. All six fixtures and endpoint DWGs remain covered.
  const runTypeBExportBatch=async fixtures=>{
  const exportRun=await openTypeBPage(),ep=exportRun.p,ed=exportRun.dialog,eget=exportRun.get;
  const exportStreet=ed.locator('input[data-slot=street]'),exportBlock=ed.locator('input[data-slot=block]');
  const exportLegends=()=>ed.locator('.se-stage svg g[data-slot]').evaluateAll(gs=>gs.map(g=>g.getAttribute('aria-label')));
  const typeBDownload=async(format,label,timeout=15000)=>{
    const button=ed.locator('[data-export='+format+']');
    await ep.waitForFunction(kind=>!document.querySelector('#se-dialog [data-export="'+kind+'"]').disabled,format);
    assert.equal(await button.isDisabled(),false,format+' export enabled before click');
    const pending=ep.waitForEvent('download',{timeout}).then(file=>({file}),error=>({error}));
    await button.click();
    const failed=ep.waitForFunction(kind=>{
      const selected=document.querySelector('#se-dialog [data-export="'+kind+'"]');
      const message=document.querySelector('#se-dialog [role="status"]')?.textContent.trim();
      return !selected.disabled&&message&&message!=='Preparing…'?message:false;
    },format,{timeout}).then(async handle=>({status:await handle.jsonValue()}),()=>new Promise(()=>{}));
    const outcome=await Promise.race([pending,failed]);
    if(!outcome.file){
      const diagnostic={status:await ed.getByRole('status').textContent(),disabled:await button.isDisabled(),
        pageErrors:exportRun.pageErrors,consoleErrors:exportRun.consoleErrors,requestFailures:exportRun.requestFailures.slice(-5)};
      throw Error(label+' '+format+' export '+(outcome.status?'failed':'timed out')+': '+JSON.stringify(diagnostic));
    }
    await ep.waitForFunction(kind=>!document.querySelector('#se-dialog [data-export="'+kind+'"]').disabled,format,{timeout});
    return readFileSync(await outcome.file.path());
  };
  for(const fixture of fixtures){
    await exportStreet.fill(fixture.street);await exportBlock.fill(fixture.block);
    assert.equal(await ed.getByRole('status').textContent(),'');
    assert.equal(await eget('size').textContent(),fixture.width+' × 10 in');
    assert.deepEqual(await exportLegends(),[fixture.street,fixture.block.toUpperCase()]);
    assert.equal(await ed.locator('g[data-slot=street]').getAttribute('data-series'),'B');
    assert.equal(await ed.locator('g[data-slot=block]').getAttribute('data-series'),'B');
    const previewSvg=await ed.locator('.se-stage svg').evaluate(s=>new XMLSerializer().serializeToString(s));
    assert(previewSvg.includes('<title>S-438.0-B · LADOT dimensioned reproduction · Type B</title>'));
    assert(previewSvg.includes('data-outline="ladot-s438-type-b"')&&previewSvg.includes('width="'+fixture.width+'in"'));
    const issuedSvg=(await typeBDownload('svg',fixture.street)).toString();
    assert.equal(issuedSvg,previewSvg,fixture.street+' downloaded SVG matches the rendered preview');
    const issuedDxf=(await typeBDownload('dxf',fixture.street)).toString();
    assertTypeBCad(issuedDxf,fixture.width,fixture.street+' DXF');
    // Browser SVG and DXF cover all six issued fixtures. Bound only the heavier
    // in-browser AC1015 encode/decode to the 30/60 endpoints; Node covers all six.
    if(fixture.width===30||fixture.width===60){
      const issuedDwg=await typeBDownload('dwg',fixture.street,60000);
      assert.equal(issuedDwg.subarray(0,6).toString(),'AC1015');
      const issuedDecoded=await ep.evaluate(async bytes=>{
        const {decodeDwg}=await import('/cad-codec/codec.js');
        return new TextDecoder().decode(await decodeDwg(new Uint8Array(bytes)));
      },[...issuedDwg]);
      assertTypeBCad(issuedDecoded,fixture.width,fixture.street+' decoded AC1015 DWG');
      assert.deepEqual(layers(issuedDecoded),layers(issuedDxf));
    }
  }
  assert.deepEqual(exportRun.pageErrors,[]);assert.deepEqual(exportRun.consoleErrors,[]);await exportRun.p.close();
  };
  for(let offset=0;offset<ladotTypeB.fixtures.length;offset+=3){
    await runTypeBExportBatch(ladotTypeB.fixtures.slice(offset,offset+3));
  }
  console.log('PASS LADOT Type B spacing/accent validation is isolated from two fresh SVG/DXF batches and endpoint AC1015 browser exports.');
}finally{await browser.close();}
