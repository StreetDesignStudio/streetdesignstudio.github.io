'use strict';
const assert=require('node:assert/strict');
const {inspection,audit}=require('./phase123.cjs');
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
console.log('Phase acceptance negative controls passed');
