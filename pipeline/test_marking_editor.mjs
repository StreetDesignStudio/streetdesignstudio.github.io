// From the repository root with Node 22+ run node pipeline/test_marking_editor.mjs
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {model,drawing,exportDwg} from '../public/js/marking-model.js';

const page=readFileSync('public/blocklab/index.html','utf8');
const data=JSON.parse(page.match(/<script id="studio-data" type="application\/json">([\s\S]*?)<\/script>/)[1]);
const rows=JSON.parse(readFileSync('public/js/block-families.json','utf8')).filter(r=>r.group==='markings');
globalThis.location={protocol:'https:'};
globalThis.fetch=async path=>{
  assert.equal(path,'/blocklab/dwg/blocklab_wasm.wasm');
  return new Response(readFileSync('public'+path));
};

const families=new Map();
for(const row of rows){
  const m=model(data,row);
  families.set(row.name,m);
  assert.deepEqual(new Set(m.vis?.states.map(s=>s.name)),new Set(row.states));
  for(const state of row.states){
    const selection={...m.defaults,[m.vis.name]:state};
    const {block}=drawing(m,selection,row.name);
    const vis=block.parameters.find(p=>p.type==='visibility');
    assert.equal(vis.defaultState,state);
    assert.equal(vis.states[0].visibleEntities.length,m.evaluate(selection).entities.length);
    assert.ok(vis.states.every(s=>s.visibleEntities.length>0));
  }
  const {bytes,name}=await exportDwg(m,m.defaults);
  assert.match(name,/-[0-9A-F]{8}\.dwg$/);
  assert.ok(bytes.length>10000);
}
const bike=families.get('DYNBLK-BIKE-XEXT');
const options={...bike.defaults,'LANE WIDTH (FT)':10,'DASH SPACING (FT)':7.5,
  'LINE WIDTH (IN)':6,'HATCH PATTERN':'ANSI31','HATCH SCALE':4,'HATCH ANGLE':30};
const custom=drawing(bike,options,'crossing').block;
const hatches=custom.geometry.filter(e=>e.type==='hatch'&&e.loops[0][1][0]-e.loops[0][0][0]===2);
assert.equal(hatches.length,5);
for(const [i,h] of hatches.entries()){
  const x=2.75+7.5*i;
  assert.deepEqual(h.loops[0],[[x,-10],[x+2,-10],[x+2,0],[x,0]]);
  assert.deepEqual([h.pattern,h.scale,h.angleDegrees],['ANSI31',4,30]);
}
assert.equal(custom.geometry.filter(e=>e.constantWidth===0.5).length,10);
assert.equal(custom.parameters.find(p=>p.id==='spacing').default,7.5);
assert.deepEqual(custom.actions.filter(a=>a.type==='move').map(a=>a.distanceMultiplier),[0.5,1.5,2.5,3.5,4.5]);
assert.throws(()=>bike.evaluate({...options,'DASH SPACING (FT)':2}),/spacing/);
assert.throws(()=>bike.evaluate({...options,'DASH SPACING (FT)':20,'XING LENGTH (FT)':8}),/length/);
assert.equal(bike.evaluate({...options,'DASH SPACING (FT)':4}).count,10);
for(const pattern of ['SOLID','ANSI31','ANSI32','ANSI37','DOTS','LINE']){
  const selected={...options,'HATCH PATTERN':pattern,'HATCH ANGLE':0};
  assert.ok(bike.evaluate(selected).entities.filter(e=>e.type==='HATCH').every(e=>e.pattern===pattern));
  await exportDwg(bike,selected);
}
const walk=families.get('DYNBLK-XWALK-CONT');
const ladder=walk.evaluate({...walk.defaults,'CROSSWALK STYLE':'LADDER','CW WIDTH (FT)':12,
  'BAR SPACING (FT)':4.5,'BAR WIDTH (FT)':1.5,'LINE WIDTH (IN)':8});
assert.equal(ladder.count,7);
assert.equal(ladder.entities.filter(e=>e.width===1.5).length,7);
assert.equal(ladder.entities.filter(e=>Math.abs(e.width-8/12)<1e-6).length,2);
console.log('Verified',rows.length,'families and',rows.flatMap(r=>r.states).length,'visibility states.');
