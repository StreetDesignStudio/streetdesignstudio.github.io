'use strict';
const assert=require('node:assert/strict');
const {inspection,audit,reconcile,routeFiles,colors}=require('./phase123.cjs');
const ledger=require('../data/phase123/acceptance.json');
const changes=edit=>{
  const copy=structuredClone(ledger);
  edit(copy);
  assert.throws(()=>audit(copy));
};
changes(m=>delete m.criteria.SITE19);
changes(m=>m.jurisdictions.NV={status:'OPEN'});
changes(m=>m.criteria.WA04={criterion:'Reference',status:'PASS',url:'https://example.org'});
changes(m=>m.jurisdictions.OR={status:'PASS',signs:[]});
changes(m=>{m.complete=true;m.criteria.CA01.status='OPEN'});
const report={inspector:'fixture',authoringHost:'A',independentHost:'B',units:'in',violations:[],
  spaceInventory:['model','sheet','unused'],graphicCount:3,spaces:[
    {name:'model',kind:'model',graphicCount:1,graphics:[{layer:'0',type:'LWPOLYLINE',closed:true,planar:true}]},
    {name:'sheet',kind:'paper',graphicCount:1,graphics:[{layer:'0',type:'HATCH',boundaries:[{type:'polyline',closed:true}]}]},
    {name:'unused',kind:'definition',graphicCount:1,graphics:[{layer:'0',type:'MTEXT',font:'B',issuerFont:'B',
      series:'B',fontSource:'fixture',editable:true,fontVerified:true,metricsVerified:true,fallback:false}]}
  ]};
for(const k of 'native independent insert save reopen plot overlay dimensions origin widths fills order weights corners offsets extents legibility metrics hidden frozen recursive allDefinitions allLayouts'.split(' '))report[k]=true;
inspection(report);
const invalid=edit=>{
  const r=structuredClone(report); edit(r); assert.throws(()=>inspection(r));
};
for(const type of 'INSERT ARC LINE SPLINE CIRCLE ELLIPSE TEXT PROXY IMAGE'.split(' '))invalid(r=>r.spaces[2].graphics[0].type=type);
invalid(r=>r.spaces[2].graphics[0].font='fallback');
invalid(r=>r.spaces[1].graphics[0].boundaries[0].closed=false);
invalid(r=>r.spaces[0].graphics[0].closed=false);
invalid(r=>r.spaces.pop());
invalid(r=>r.native=false);
invalid(r=>r.reopen=false);
invalid(r=>r.frozen=false);
invalid(r=>r.independentHost=' a ');
invalid(r=>r.spaces[2].kind='model');
const issued=structuredClone(report);
const designs=[['face',{text:['STOP'],fontSeries:['C']}]];
Object.assign(issued,{mtextCount:1,definitionCount:1});
issued.spaces.forEach((s,i)=>Object.assign(s.graphics[0],{handle:String(i+1),faceId:'face'}));
Object.assign(issued.spaces[2].graphics[0],{literal:'STOP',series:'C',issuerSeries:'C',fontSha256:'a'.repeat(64),inlineSubstitution:false});
reconcile(issued,designs);
for(const edit of [
  r=>r.spaces[2].graphics[0].literal='S TOP',
  r=>r.spaces[2].graphics[0].series='D',
  r=>r.spaces[2].graphics[0].inlineSubstitution=true,
  r=>delete r.spaces[2].graphics[0].fontSha256,
  r=>r.spaces[2].graphics[0].faceId='unrelated',
  r=>r.spaces[2].graphics[0].handle='1',
  r=>{r.spaces[2].graphics=[];r.mtextCount=0},
  r=>r.definitionCount=0,
  r=>{r.spaces.push({...r.spaces[2],name:'UNUSED ',graphics:[]});r.definitionCount++}
]){
  const copy=structuredClone(issued);
  edit(copy);
  assert.throws(()=>reconcile(copy,designs));
}
assert.throws(()=>reconcile(issued,[...designs,['absent',{text:[],fontSeries:[]}]]));
// Size and handedness are part of the lookup key even when two issuers
// legitimately reference the same artwork.
const sameFile={faceId:'A',dwgSha256:'a'.repeat(64),file:'A.dwg'};
const bindings=new Map([['first',sameFile],['alias',sameFile],
  ['other',{faceId:'B',dwgSha256:'b'.repeat(64),file:'B.dwg'}]]);
const route={signKeys:[...bindings.keys()],results:[...bindings].map(([signKey,b])=>({signKey,...b}))};
routeFiles(route,bindings);
for(const edit of [
  r=>delete r.results,
  r=>r.results.splice(1,1),
  r=>r.results[1].signKey='first',
  r=>r.results[1].faceId='B',
  r=>r.results[1].dwgSha256='b'.repeat(64),
  r=>r.results[1].file='copy.dwg'
]){
  const copy=structuredClone(route);
  edit(copy);
  assert.throws(()=>routeFiles(copy,bindings));
}
const palette=[['face',{colors:{panel:'#000000',legend:'#FFFF00'}}]];
const colored=structuredClone(issued);
colored.dwgVersion='AC1018';
for(const space of colored.spaces)for(const e of space.graphics)Object.assign(e,{
  colorRole:'panel', colorSource:'fixture', colorMode:'trueColor', trueColor:0,
  resolvedRgb:'#000000', plottedColorVerified:true
});
const legend=colored.spaces[2].graphics[0];
delete legend.trueColor;
Object.assign(legend,{colorRole:'legend',colorMode:'indexed',aci:2,paletteVerified:true,resolvedRgb:'#FFFF00'});
colors(colored,palette);
for(const edit of [
  (r,e)=>delete e.trueColor,
  (r,e)=>e.trueColor=1,
  (r,e)=>e.resolvedRgb='#FFFFFF',
  (r,e)=>e.colorRole='other',
  (r,e)=>e.plottedColorVerified=false,
  r=>r.dwgVersion='AC1015',
  r=>r.spaces[2].graphics[0].aci=7,
  r=>r.spaces[2].graphics[0].aci=256,
  r=>r.spaces[2].graphics[0].colorMode='byLayer',
  r=>r.spaces[2].graphics[0].paletteVerified=false,
  r=>r.spaces[2].graphics=[],
]){
  const copy=structuredClone(colored);
  edit(copy,copy.spaces[0].graphics[0]);
  assert.throws(()=>colors(copy,palette));
}
const duplicate=structuredClone(issued);
duplicate.spaces.push({kind:'definition',name:'OTHER',graphicCount:1,
  graphics:[{...duplicate.spaces[0].graphics[0],handle:'4'}]});
duplicate.definitionCount++;
assert.throws(()=>reconcile(duplicate,designs),/duplicate face definition/);
console.log('Phase acceptance negative controls passed');
