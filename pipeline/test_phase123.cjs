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

// Native open and save-as inventories must match the actual reviewed records.
// Fixtures exercise the parser only. They do not populate acceptance.json.
{
  const {capture,verifyNative}=require('./native_sign.cjs');
  const hash=b=>require('node:crypto').createHash('sha256').update(b).digest('hex');
  const sheet=structuredClone(colored);
  sheet.insunits=1;
  for(const space of sheet.spaces)for(const e of space.graphics)e.lineweight=0;
  sheet.spaces[2].graphics[0].styleFontFile='test.ttf';
  const raw=[
    'SDS1\tface.dwg\t25.1\t1\t1\t3',
    'S\tmodel\tmodel\t1\t0',
    'G\t1\tLWPOLYLINE\t0\t1\t1\t0\t7\t0\t-\t-',
    'S\tpaper\tsheet\t1\t0',
    'G\t2\tHATCH\t0\t1\t1\t0\t7\t0\t-\t-',
    'S\tdefinition\tunused\t1\t0',
    'G\t3\tMTEXT\t0\t1\t1\t0\t2\t-\ttest.ttf\tSTOP',
    'END\t3'
  ].join('\r\n')+'\r\n';
  const read=x=>capture(Buffer.from(x),'face.dwg',sheet);
  assert.equal(read(raw),'25.1');
  for(const [find,replace] of [
    ['face.dwg','other.dwg'],['25.1\t1','25.1\t0'],['1\t1\t3','1\t0\t3'],
    ['LWPOLYLINE','INSERT'],['0\t1\t1\t0','0\t1\t0\t0'],['HATCH\t0\t1','HATCH\t0\t-1'],
    ['unused\t1\t0','unused\t1\t1'],['MTEXT','TEXT'],['STOP','HOLD'],['test.ttf','other.shx'],
    ['G\t3','G\t2'],['END\t3','END\t2'],['END\t3','ERROR\tbad\nEND\t3']
  ]){
    assert.notEqual(raw.replace(find,replace),raw);
    assert.throws(()=>read(raw.replace(find,replace)));
  }
  const ref=(path,value)=>({path,value});
  const saved=Buffer.from('AC1018-fixture'),plot=Buffer.from('%PDF-fixture'),overlay=Buffer.from('overlay fixture');
  const log={host:'B',version:'25.1',dwgSha256:'original',insertedDrawingSha256:'original',
    savedSha256:hash(saved),plotSha256:hash(plot),overlaySha256:hash(overlay),missingFonts:[],
    insertionPoint:[0,0,0],insertionScale:[1,1,1],insertionRotation:0,
    measurements:['width','height','overlay'].map((feature,i)=>({feature,units:'in',expected:2-i,
      observed:2-i,tolerance:0,basis:'test',face:'face'}))};
  const d={path:'face.dwg',sha256:'original'};
  Object.assign(sheet,{faceIds:['face'],nativeVersion:'25.1',originalCapture:{dwgSha256:'original',value:raw},
    reopenedCapture:{dwgSha256:hash(saved),value:raw.replace('face.dwg','saved.dwg')},
    savedDrawing:ref('saved.dwg',saved),nativePlot:ref('plot',plot),plotOverlay:ref('overlay',overlay)});
  function trial(change){
    const record=structuredClone(log);
    change(record);
    verifyNative(d,{...sheet,nativeLog:{value:JSON.stringify(record)}},r=>Buffer.from(r.value));
  }
  trial(()=>{});
  for(const edit of [l=>l.insertionScale[0]=25.4,l=>l.missingFonts.push('B'),l=>l.measurements.pop(),
      l=>l.measurements[2].observed=1,l=>l.savedSha256='other',l=>l.insertedDrawingSha256='other']){
    assert.throws(()=>trial(edit));
  }
}
console.log('Phase acceptance negative controls passed');
