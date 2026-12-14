// Exercise native map DWG geometry, layers and units without a browser.
// Optional: node pipeline/test_map_cad_writer.mjs --evidence-dir /absolute/path
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {createMapDxf,closestAci} from '../public/js/map/cad-writer.js';
import {prepareDrawing,createProjector} from '../public/js/map/cad-geometry.js';
import {layoutSheets,buildSheetSet} from '../public/js/map/sheet-layout.js';
import {createSheetDxf} from '../public/js/map/sheet-dxf.js';
import {convertDrawing} from '../public/cad-codec/engine.js';

const upstreamFetch=globalThis.fetch;
globalThis.fetch=async (url,...options)=>{
  const parsed=url instanceof URL?url:new URL(url);
  if(parsed.protocol==='file:') return new Response(await readFile(fileURLToPath(parsed)));
  return upstreamFetch(url,...options);
};

const feature=(type,coordinates,id)=>({type:'Feature',id,properties:{source:'municipal inventory'},geometry:{type,coordinates}});
const layers=[
  {id:'curbs',name:'Curbs',color:'#ff0000',features:[
    feature('LineString',[[6478123.123456,1845678.987654,34],[6478134.5,1845678.987654,35],[6478140.5,1845689]],'curb-1'),
    feature('MultiLineString',[[[6478120,1845670],[6478125,1845675]],[[6478130,1845675],[6478135,1845680]]],'curb-2')
  ]},
  {id:'pavement',name:'Pavement',color:'#808080',features:[
    feature('Polygon',[[[6478120,1845660],[6478150,1845660],[6478150,1845690],[6478120,1845690],[6478120,1845660]],
      [[6478125,1845665],[6478130,1845665],[6478130,1845670],[6478125,1845670],[6478125,1845665]]],'surface-1'),
    feature('LineString',[[6478100,1845660],[6478110,1845660],[6478110,1845670],[6478100,1845660]],'closed-linestring')
  ]},
  {id:'stops',name:'Transit stops',color:'#11a0aa',features:[
    feature('MultiPoint',[[6478120,1845660,50],[6478125,1845665,60]],'stop-1')
  ]}
];

function parseDxf(text) {
  const lines=text.trimEnd().split(/\r?\n/), tags=[];
  assert.equal(lines.length%2,0,'DXF tags must have code/value pairs');
  for(let i=0;i<lines.length;i+=2) tags.push([Number(lines[i]),lines[i+1].trim()]);
  const first=(record,code)=>record.find(tag=>tag[0]===code)?.[1];
  let section='',record=null;
  const entities=[],layers=[];
  for(let i=0;i<tags.length;i++) {
    const [code,value]=tags[i];
    if(code===0 && value==='SECTION') {section=tags[i+1][1];record=null;continue;}
    if(code===0 && value==='ENDSEC') {section='';record=null;continue;}
    if(code===0) {
      record=[];
      if(section==='ENTITIES' && ['LWPOLYLINE','POINT','LINE','ARC'].includes(value)) entities.push(record);
      if(section==='TABLES' && value==='LAYER') layers.push(record);
    }
    record?.push(tags[i]);
  }
  const unitIndex=tags.findIndex(([code,value])=>code===9 && value==='$INSUNITS');
  return {
    units:Number(tags[unitIndex+1]?.[1]),
    layers:layers.map(record=>({name:first(record,2),color:Number(first(record,62))})),
    entities:entities.map(record=>({
      type:first(record,0),layer:first(record,8),color:Number(first(record,62) || 256),
      closed:(Number(first(record,70)||0)&1)===1,
      xs:record.filter(([code])=>code===10).map(([,value])=>Number(value)),
      ys:record.filter(([code])=>code===20).map(([,value])=>Number(value)),
      bulge:Number(first(record,42)||0),
      z:Number(first(record,30)||first(record,38)||0),
      xdata:record.filter(([code])=>code===1000).map(([,value])=>value)
    }))
  };
}

assert.equal(closestAci('#ff0000'),1);
assert.equal(closestAci('#00ff00'),3);
assert.equal(closestAci('#ffffff'),7);
assert.equal(closestAci('#808080'),8);
assert.equal(closestAci('unknown'),7);
assert.throws(()=>createMapDxf({layers}),/explicit projected/);
assert.throws(()=>createMapDxf({layers:[],units:'feet'}),/at least one/);
assert.throws(()=>createMapDxf({layers:[{name:'Layer/injection',features:[]}],units:'feet'}),/invalid or duplicate/);
assert.throws(()=>createMapDxf({layers:[{name:'Curbs'},{name:'curbs'}],units:'feet'}),/invalid or duplicate/);
assert.throws(()=>createMapDxf({layers:[{name:'Bad',features:[feature('Point',[NaN,0])]}],units:'feet'}),/invalid CAD coordinate/);
assert.throws(()=>createMapDxf({layers:[{name:'Bad',features:[feature('LineString',[[0,0],[0,0]])]}],units:'feet'}),/too few/);
assert.throws(()=>createMapDxf({layers:[{name:'Oversize',features:[feature('LineString',Array.from({length:250001},(_,i)=>[i,0]))]}],units:'feet'}),/export limit/);

const evidenceArg=process.argv.indexOf('--evidence-dir');
const evidenceDir=evidenceArg<0?null:resolve(process.argv[evidenceArg+1]);
if(evidenceDir) await mkdir(evidenceDir,{recursive:true});
const results=[];
for(const [units,code,crs] of [['us-survey-feet',21,'EPSG:2229'],['feet',2,'local feet'],['metres',6,'EPSG:32611']]) {
  const {dxf,summary}=createMapDxf({layers,units,crs:{code:crs,units},title:'Map export regression'});
  assert.equal(summary.entities,8);
  assert.equal(summary.vertices,20);
  assert.equal(summary.unitCode,code);
  const source=parseDxf(dxf);
  const encoded=await convertDrawing(new TextEncoder().encode(dxf),true);
  assert.equal(new TextDecoder().decode(encoded.slice(0,6)),'AC1015','Must be a native DWG');
  const decoded=await convertDrawing(encoded,false);
  const output=parseDxf(new TextDecoder().decode(decoded));
  assert.equal(output.units,code,'DWG unit header survives');
  assert.deepEqual(output.layers,source.layers,'Every CAD layer and indexed color survives');
  assert.equal(output.entities.length,source.entities.length);
  for(let i=0;i<source.entities.length;i++) {
    const before=source.entities[i], after=output.entities[i];
    assert.equal(after.type,before.type);
    assert.equal(after.layer,before.layer);
    assert.equal(after.color,256,'Geometry inherits the CAD layer color');
    assert.equal(after.closed,before.closed);
    assert.equal(after.z,0,'Plan geometry is flat');
    assert.equal(after.xs.length,before.xs.length);
    assert.equal(after.ys.length,before.ys.length);
    after.xs.forEach((x,j)=>assert.ok(Math.abs(x-before.xs[j])<0.000001));
    after.ys.forEach((y,j)=>assert.ok(Math.abs(y-before.ys[j])<0.000001));
    assert.deepEqual(after.xdata,before.xdata,'Feature ids and CRS survive in XDATA');
  }
  if(evidenceDir) {
    await writeFile(resolve(evidenceDir,units+'.dxf'),dxf);
    await writeFile(resolve(evidenceDir,units+'.dwg'),encoded);
    await writeFile(resolve(evidenceDir,units+'-reopened.dxf'),decoded);
  }
  results.push({units,unitCode:code,entities:summary.entities,vertices:summary.vertices,layers:summary.layers.length,dwgBytes:encoded.length});
}
// The same map primitive must survive conversion in both delivery modes.
// R2000 ARC angles are CCW from start to end, while PC -> PT may be clockwise.
async function roundTrip(dxf) {
  const bytes=await convertDrawing(new TextEncoder().encode(dxf),true);
  assert.equal(new TextDecoder().decode(bytes.slice(0,6)),'AC1015');
  return new TextDecoder().decode(await convertDrawing(bytes,false)).replace(/\r\n/g,'\n');
}
function near(a,b,epsilon=1e-6) {
  assert.ok(Math.abs(a-b)<epsilon, 'Expected '+a+' near '+b);
}
const cx=6468080,cy=1889020,r=20;
const onCircle=angle=>[cx+r*Math.cos(angle*Math.PI/180),cy+r*Math.sin(angle*Math.PI/180)];
const arc=(id,angles,extra={})=>({
  ...feature('LineString',angles.map(onCircle),id),properties:{
    jurisdiction:'pasadena',feature_class:'curb_return',primitive:'arc',center_x_2229:cx,center_y_2229:cy,
    radius_ft:r,start_angle_deg:270,end_angle_deg:0,source_image:'LARIAC6_2020_Winter_WebMercator_RGB',
    grade:'imagery_derived',...extra}
});
const straight={...feature('LineString',[[6468000,1889000],[6468080,1889000]],'curb-line-1'),
  properties:{jurisdiction:'burbank',feature_class:'curb_face',primitive:'line',
    p0_x_2229:6468000,p0_y_2229:1889000,p1_x_2229:6468080,p1_y_2229:1889000}};
const reconLayers=[{id:'reference-curb_recon',name:'Aerial curb reconstruction',color:'#00574A',
  features:[straight,arc('ccw',[270,0]),arc('cw',[0,315,270],{ccw:false,bulge:-0.414214}),
    arc('major',[45,135,225,315],{start_angle_deg:45,end_angle_deg:315,sweep_deg:270}),
    arc('clipped',[290,305,325]),arc('other-side',[270,135,0]),
    arc('full-turn',[90,180,270,360,90],{start_angle_deg:90,end_angle_deg:450}),
    arc('declared-backwards',[270,315,0],{ccw:false}),
    arc('contradiction',[270,300,0],{bulge:0.89})]}];
reconLayers[0].features[4].sdsClipped=true;
const drawing={layers:reconLayers,units:'us-survey-feet',crs:{code:'EPSG:2229',units:'us-survey-feet'}};
const {dxf,summary}=createMapDxf(drawing);
assert.equal(summary.textStyle,'ROMANS');
assert.equal(summary.textHeight,3.25);
assert.deepEqual(createMapDxf({...drawing,layers:[{...reconLayers[0],features:[reconLayers[0].features[3]]}]}).summary.bounds,
  [cx-r,cy-r,cx+r/Math.SQRT2,cy+r]);
const layout=layoutSheets(summary.bounds,'ansi-b',40);
const embedded=createSheetDxf(buildSheetSet(layout,{drawing}));
for(const [name,source] of [['base',dxf],['embedded',embedded.dxf]]) {
  const back=await roundTrip(source);
  assert.ok(back.includes(name==='base' ? '\nROMANS\n' : '\nromans.shx\n'),
    'Base ROMANS style and sheet ROMANS font survive DWG round-trip');
  for(const doc of [source,back]) {
    const all=parseDxf(doc);
    assert.equal(all.units,21);
    const e=all.entities.filter(x=>x.layer==='E-CURB');
    assert.equal(e.length,9,name);
    assert.ok(e.every(row=>row.type==='LWPOLYLINE' && row.z===0 &&
      row.xdata.includes('crs=EPSG:2229') && row.xdata.includes('layer=reference-curb_recon')),name);
    assert.deepEqual(e.map(x=>x.xs.length),[2,2,2,2,3,3,4,3,3]);
    assert.deepEqual(e[0].xs,[6468000,6468080]);
    assert.deepEqual(e[1].xs,[cx,cx+r]);assert.deepEqual(e[1].ys,[cy-r,cy]);
    assert.deepEqual(e[2].xs,[cx+r,cx]);assert.deepEqual(e[2].ys,[cy,cy-r]);
    near(e[1].bulge,Math.tan(Math.PI/8));near(e[2].bulge,-Math.tan(Math.PI/8));
    near(e[3].bulge,Math.tan(3*Math.PI/8));
    assert.ok(e.slice(4).every(x=>x.bulge===0));
    assert.ok(e[6].closed);
  }
}
// The same two endpoints can represent very different mapped paths. A
// 20 ft radius quarter circle departs from its chord by almost six feet.
const asMapTrace=angles=>({...arc('trace',angles),sdsSourceLayer:'reference-burpas_curbs'});
const traces=[asMapTrace([270,0]),asMapTrace([270,290,310,330,350,0])];
const mapped={...drawing,layers:[{...reconLayers[0],features:traces}]};
const mappedShapes=parseDxf(createMapDxf(mapped).dxf).entities;
assert.equal(mappedShapes[0].bulge,0);
near(mappedShapes[1].bulge,Math.tan(Math.PI/8));
assert.ok(mappedShapes.every(e=>e.xdata.includes('input=reference-burpas_curbs')));
const mappedSheet=buildSheetSet(layout,{drawing:mapped});
assert.ok(!mappedSheet.model[0].bulges);
near(mappedSheet.model[1].bulges[0],Math.tan(Math.PI/8));
// A clipped path can retain its original endpoints, but the analytic arc
// would extend out of the requested crop. The clip flag always wins.
const clipped={...arc('clipped-same-ends',[270,315,0]),sdsClipped:true};
const stale={...straight,properties:{...straight.properties,p0_x_2229:6455000}};
const staleRows=parseDxf(createMapDxf({...drawing,layers:[{...reconLayers[0],features:[clipped,stale]}]}).dxf).entities;
assert.equal(staleRows[0].bulge,0);assert.equal(staleRows[0].xs.length,3);
assert.equal(staleRows[1].xs[0],6468000);
assert.throws(()=>createMapDxf({...drawing,units:'feet'}),/units disagree/);
assert.throws(()=>createMapDxf({...drawing,crs:'EPSG:32611'}),/units disagree/);

// Zone 6 uses the same survey-foot units as Zone 5. Attributes remain
// expressed in 2229 after projection and must not resurrect Zone 5 positions.
const geo=[[-118.316,34.064],[-118.3158,34.064]],bounds=[-118.317,34.063,-118.315,34.065];
const [[x0,y0],[x1,y1]]=geo.map(createProjector('EPSG:2229'));
const originals=[{...feature('LineString',geo,'native-line'),properties:{primitive:'line',
  p0_x_2229:x0,p0_y_2229:y0,p1_x_2229:x1,p1_y_2229:y1}},
  {...feature('LineString',[geo[0],[-118.3159,34.06401],geo[1]],'native-arc'),
    properties:{primitive:'arc',center_x_2229:x0,center_y_2229:y0,radius_ft:20,start_angle_deg:270,end_angle_deg:0}}];
for(const crs of ['EPSG:2230','EPSG:32611']) {
  const projected=prepareDrawing([{id:'curbs',name:'Curbs',features:originals}],bounds,{crs});
  const reopened=parseDxf(await roundTrip(createMapDxf(projected).dxf));
  assert.equal(reopened.units,crs==='EPSG:2230'?21:6);
  assert.equal(reopened.entities.length,2);
  for(const [i,e] of reopened.entities.entries()){
    const coords=originals[i].geometry.coordinates.map(createProjector(crs));
    assert.equal(e.type,'LWPOLYLINE');assert.equal(e.bulge,0);assert.equal(e.xs.length,coords.length);
    assert.ok(e.xdata.includes('crs='+crs));
    coords.forEach(([x,y],j)=>{near(e.xs[j],x);near(e.ys[j],y)});
  }
}
if(evidenceDir) await writeFile(resolve(evidenceDir,'writer-results.json'),JSON.stringify(results,null,2)+'\n');
console.log(JSON.stringify({status:'PASS',invalidAndOversizeInputs:'rejected',nativeRoundTrips:results,curbReconArcLineRoundTrip:'PASS'},null,2));
