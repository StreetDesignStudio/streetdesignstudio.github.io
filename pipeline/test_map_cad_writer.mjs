// Exercise native map DWG geometry, layers and units without a browser.
// Optional: node pipeline/test_map_cad_writer.mjs --evidence-dir /absolute/path
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {createMapDxf,closestAci} from '../public/js/map/cad-writer.js';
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
      if(section==='ENTITIES' && ['LWPOLYLINE','POINT'].includes(value)) entities.push(record);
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
// Verify aerial curb_recon native LINE + ARC + E-CURB + ROMANS 3.25 round-trip
{
  const reconLayers=[{
    id:'reference-curb_recon',name:'Aerial curb reconstruction',color:'#00574A',
    features:[
      {type:'Feature',id:'curb-line-1',properties:{jurisdiction:'burbank',feature_class:'curb_face',primitive:'line',p0_x_2229:6468000,p0_y_2229:1889000,p1_x_2229:6468080,p1_y_2229:1889000,source_image:'LARIAC6_2020_Winter_WebMercator_RGB',grade:'imagery_derived'},geometry:{type:'LineString',coordinates:[[6468000,1889000],[6468080,1889000]]}},
      {type:'Feature',id:'curb-arc-1',properties:{jurisdiction:'pasadena',feature_class:'curb_return',primitive:'arc',center_x_2229:6468080,center_y_2229:1889020,radius_ft:20,start_angle_deg:270,end_angle_deg:0,source_image:'LARIAC6_2020_Winter_WebMercator_RGB',grade:'imagery_derived'},geometry:{type:'LineString',coordinates:[[6468080,1889000],[6468100,1889020]]}}
    ]
  }];
  const {dxf,summary}=createMapDxf({layers:reconLayers,units:'us-survey-feet',crs:{code:'EPSG:2229',units:'us-survey-feet'}});
  assert.equal(summary.textStyle,'ROMANS');
  assert.equal(summary.textHeight,3.25);
  const encoded=await convertDrawing(new TextEncoder().encode(dxf),true);
  assert.equal(new TextDecoder().decode(encoded.slice(0,6)),'AC1015');
  const back=new TextDecoder().decode(await convertDrawing(encoded,false)).replace(/\r\n/g,'\n');
  assert.ok(back.includes('\nLINE\n') && back.includes('\nARC\n') && back.includes('\nE-CURB\n'),'LINE, ARC, and E-CURB survive DWG round-trip');
  assert.ok(back.includes('\nROMANS\n'),'ROMANS text style survives DWG round-trip');
}
if(evidenceDir) await writeFile(resolve(evidenceDir,'writer-results.json'),JSON.stringify(results,null,2)+'\n');
console.log(JSON.stringify({status:'PASS',invalidAndOversizeInputs:'rejected',nativeRoundTrips:results,curbReconArcLineRoundTrip:'PASS'},null,2));
