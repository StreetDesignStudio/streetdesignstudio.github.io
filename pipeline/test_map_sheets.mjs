// Plan sheet layout, sheet set drawing and ZIP packaging for the map CAD export, without a browser.
// Optional: node pipeline/test_map_sheets.mjs --evidence-dir /absolute/path
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {createSheetDxf,sheetFrame,sheetGround} from '../public/js/map/sheet-dxf.js';
import {SCALES,SHEET_SIZES,SHEET_LIMITS,SHEET_LAYERS,layoutSheets,projectedBounds,unproject,buildSheetSet,sheetReadme} from '../public/js/map/sheet-layout.js';
import {createMapDxf} from '../public/js/map/cad-writer.js';
import {prepareDrawing,createProjector} from '../public/js/map/cad-geometry.js';
import {zipStore,crc32} from '../public/js/map/zip-store.js';
import {convertDrawing} from '../public/cad-codec/engine.js';

const upstreamFetch=globalThis.fetch;
globalThis.fetch=async (url,...options)=>{
  const parsed=url instanceof URL?url:new URL(url);
  if(parsed.protocol==='file:')return new Response(await readFile(fileURLToPath(parsed)));
  return upstreamFetch(url,...options);
};
const evidenceAt=process.argv.indexOf('--evidence-dir'),evidence=evidenceAt>0?resolve(process.argv[evidenceAt+1]):null;
let passed=0;
const test=async(name,run)=>{await run();passed++;console.log('ok',passed,name);};
const count=(text,tag)=>(text.match(new RegExp('(^|\\n)[ \\t]*0\\r?\\n'+tag+'\\r?\\n','g'))||[]).length;

await test('scales and sheet sizes are the requested set',()=>{
  assert.deepEqual([...SCALES],[5,10,20,30,40,50,100,250,500]);
  assert.deepEqual(SHEET_SIZES.map(s=>[s.w,s.h]),[[11,8.5],[17,11],[24,18],[34,22],[36,24],[42,30],[48,36]]);
});

await test('sheets tile the area edge to edge at the plan scale',()=>{
  const area=[6468000,1845000,6469000,1845600],layout=layoutSheets(area,'ansi-b',40);
  const ground=sheetGround(SHEET_SIZES[1],40);
  assert.equal(layout.cols,2);assert.equal(layout.rows,2);assert.equal(layout.sheets.length,4);
  assert.deepEqual(layout.sheets.map(s=>s.name),['S-01','S-02','S-03','S-04']);
  for(const s of layout.sheets){
    assert.ok(Math.abs((s.bounds[2]-s.bounds[0])-ground.length)<1e-6);
    assert.ok(Math.abs((s.bounds[3]-s.bounds[1])-ground.width)<1e-6);
  }
  const [a,b,c,d]=layout.sheets;
  assert.ok(Math.abs(a.bounds[2]-b.bounds[0])<1e-6,'sheets 1 and 2 share an edge');
  assert.ok(Math.abs(a.bounds[1]-c.bounds[3])<1e-6,'sheets 1 and 3 share an edge');
  assert.ok(a.bounds[3]>c.bounds[3],'sheet 1 is north of sheet 3');
  assert.ok(Math.min(...layout.sheets.map(s=>s.bounds[0]))<=area[0]&&Math.max(...layout.sheets.map(s=>s.bounds[2]))>=area[2]);
  assert.ok(Math.min(...layout.sheets.map(s=>s.bounds[1]))<=area[1]&&Math.max(...layout.sheets.map(s=>s.bounds[3]))>=area[3]);
  assert.deepEqual(a.match,{west:null,east:'S-02',north:null,south:'S-03'});
  assert.deepEqual(d.match,{west:'S-03',east:null,north:'S-02',south:null});
});

await test('every scale and sheet size gives a whole layout or a plain limit message',()=>{
  const area=[6468000,1845000,6470000,1846500];
  for(const size of SHEET_SIZES)for(const scale of SCALES){
    try{
      const layout=layoutSheets(area,size.id,scale);
      assert.ok(layout.sheets.length>=1&&layout.sheets.length<=SHEET_LIMITS.maxSheets);
    }catch(error){assert.match(error.message,/The limit is 40/);}
  }
  assert.throws(()=>layoutSheets(area,'ansi-a',5),/needs \d+ sheets/);
  assert.throws(()=>layoutSheets(area,'ansi-b',45),/plan scale/);
  assert.throws(()=>layoutSheets(area,'a0',40),/sheet size/);
  assert.equal(layoutSheets(area,'arch-e',500).sheets.length,1);
});

await test('metre drawings keep the scale in feet per inch',()=>{
  const feet=layoutSheets([0,0,100,100],'ansi-b',40),metres=layoutSheets([0,0,100,100],'ansi-b',40,'metres');
  assert.ok(Math.abs(metres.ground.width/feet.ground.width-1200/3937)<1e-12);
});

await test('projected bounds invert to the selection',()=>{
  const bounds=[-118.3120,34.0600,-118.3060,34.0635],xy=projectedBounds(bounds,'EPSG:2229'),project=createProjector('EPSG:2229');
  const seed=[(bounds[0]+bounds[2])/2,(bounds[1]+bounds[3])/2];
  for(const corner of [[xy[0],xy[1]],[xy[2],xy[3]],[xy[0],xy[3]]]){
    const back=project(unproject(corner,'EPSG:2229',seed));
    assert.ok(Math.hypot(back[0]-corner[0],back[1]-corner[1])<0.01,'round trip within 0.01 ft');
  }
});

const bounds=[-118.3120,34.0600,-118.3060,34.0635];
const drawing=prepareDrawing([
  {id:'curb',name:'Curb line',color:'#111111',features:[{type:'Feature',properties:{},geometry:{type:'LineString',coordinates:[[-118.3115,34.0610],[-118.3070,34.0610],[-118.3070,34.0630]]}}]},
  {id:'signs',name:'Signs',color:'#00574A',features:[{type:'Feature',properties:{},geometry:{type:'Point',coordinates:[-118.3090,34.0617]}}]}
],bounds,{crs:'EPSG:2229'});
const layout=layoutSheets(projectedBounds(bounds,'EPSG:2229'),'ansi-b',40,drawing.units);
const options={title:'Street Design Studio base map',crsLabel:'EPSG:2229',date:'2026-12-08'};

await test('sheet file attaches the base map and holds one scaled viewport per sheet',async()=>{
  const set=buildSheetSet(layout,options),{dxf,summary}=createSheetDxf(set);
  assert.deepEqual(summary.xrefs,['basemap.dwg']);
  assert.deepEqual(summary.sheets,layout.sheets.map(s=>s.name));
  assert.equal(set.model.length,0);
  assert.equal(count(dxf,'VIEWPORT'),layout.sheets.length*2,'an overall view and one model viewport per sheet');
  const frame=sheetFrame(layout.size);
  for(const sheet of set.sheets){
    const [v]=sheet.viewports;
    assert.equal(v.layer,SHEET_LAYERS.viewport);
    assert.ok(Math.abs(v.viewHeight/v.h-40)<1e-9,'1 in = 40 ft');
    assert.equal(v.twist,0);
    assert.ok(Math.abs(v.w-frame.viewport.w)<1e-9);
    assert.ok(sheet.entities.some(e=>e.type==='text'&&/SCALE: 1" = 40'/.test(e.text)));
    assert.ok(sheet.entities.some(e=>e.type==='text'&&/^SHEET \d+ OF /.test(e.text)));
  }
  const matches=set.sheets.flatMap(s=>s.entities.filter(e=>e.layer===SHEET_LAYERS.match));
  const expected=layout.sheets.reduce((n,s)=>n+Object.values(s.match).filter(Boolean).length,0);
  assert.equal(matches.length,expected);assert.ok(expected>0);
  const base=createMapDxf({...drawing,title:'Street Design Studio map reference'});
  const sheetsDwg=await convertDrawing(new TextEncoder().encode(dxf),true),baseDwg=await convertDrawing(new TextEncoder().encode(base.dxf),true);
  assert.equal(new TextDecoder().decode(sheetsDwg.slice(0,6)),'AC1015');
  const back=new TextDecoder().decode(await convertDrawing(sheetsDwg,false));
  assert.equal(count(back,'VIEWPORT'),layout.sheets.length*2,'viewports survive the native DWG');
  assert.ok(back.includes('basemap.dwg'),'reference path survives the native DWG');
  for(const s of layout.sheets)assert.ok(new RegExp('\\n'+s.name+'\\r?\\n').test(back),'layout '+s.name+' survives the native DWG');
  const readme=sheetReadme({layout,crs:'EPSG:2229',xref:true,date:'2026-12-08'});
  const zip=zipStore([{name:'basemap.dwg',bytes:baseDwg},{name:'sheets.dwg',bytes:sheetsDwg},{name:'README.txt',bytes:new TextEncoder().encode(readme)}],new Date(2026,11,8,12,0,0));
  // Read the archive back: end record, central directory, stored bytes and checksums.
  const view=new DataView(zip.buffer,zip.byteOffset,zip.byteLength),end=zip.length-22;
  assert.equal(view.getUint32(end,true),0x06054B50);assert.equal(view.getUint16(end+10,true),3);
  let at=view.getUint32(end+16,true);const names=[];
  for(let i=0;i<3;i++){
    assert.equal(view.getUint32(at,true),0x02014B50);
    const crc=view.getUint32(at+16,true),size=view.getUint32(at+20,true),nameLength=view.getUint16(at+28,true),offset=view.getUint32(at+42,true);
    const name=new TextDecoder().decode(zip.slice(at+46,at+46+nameLength));names.push(name);
    assert.equal(view.getUint32(offset,true),0x04034B50);
    const start=offset+30+view.getUint16(offset+26,true),body=zip.slice(start,start+size);
    assert.equal(crc32(body),crc,name+' checksum');
    if(name==='sheets.dwg')assert.deepEqual([...body.slice(0,6)],[...sheetsDwg.slice(0,6)]);
    at+=46+nameLength;
  }
  assert.deepEqual(names,['basemap.dwg','sheets.dwg','README.txt']);
  assert.throws(()=>zipStore([{name:'../x.dwg',bytes:baseDwg}]),/Invalid/);
  if(evidence){await mkdir(evidence,{recursive:true});await writeFile(resolve(evidence,'sheets.zip'),zip);await writeFile(resolve(evidence,'sheets.dxf'),dxf);await writeFile(resolve(evidence,'sheets_back.dxf'),back);await writeFile(resolve(evidence,'basemap.dwg'),baseDwg);await writeFile(resolve(evidence,'sheets.dwg'),sheetsDwg);}
});

await test('one file option draws the base map in model space',async()=>{
  const set=buildSheetSet(layout,{...options,drawing}),{dxf,summary}=createSheetDxf(set);
  assert.deepEqual(summary.xrefs,[]);
  assert.equal(set.model.filter(e=>e.type==='pl').length,1);assert.equal(set.model.filter(e=>e.type==='point').length,1);
  assert.ok(set.layers.some(l=>l.name===drawing.layers[0].name));
  const dwg=await convertDrawing(new TextEncoder().encode(dxf),true),back=new TextDecoder().decode(await convertDrawing(dwg,false));
  assert.equal(count(back,'LWPOLYLINE')>=1+layout.sheets.length,true);assert.equal(count(back,'POINT'),1);
  if(evidence){await writeFile(resolve(evidence,'one.dxf'),dxf);await writeFile(resolve(evidence,'one.dwg'),dwg);await writeFile(resolve(evidence,'one_back.dxf'),back);}
});

console.log(`${passed} sheet tests passed`);
