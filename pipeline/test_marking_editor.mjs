// From the repository root with Node 22+ run node pipeline/test_marking_editor.mjs
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {editDrawing} from '../public/js/marking-dwg.js';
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
    const dashed=m.crossing?.bike&&m.evaluate(selection).count;
    assert.equal(vis.defaultState,dashed?selection[m.pitch.name]+' FT · '+state:state);
    if(m.crossing){
      for(const editPitch of [false,true]){
        const opts={...selection,editPitch};
        const {block:b}=drawing(m,opts,row.name);
        const params=new Map(b.parameters.map(p=>[p.id,p]));
        const labels={width:m.crossing.width,length:m.crossing.length};
        const active=b.parameters[0].states[0].visibleEntities;
        for(const [id,key] of Object.entries(labels)){
          const p=params.get(id);
          assert.equal(p.name,key);
          assert.deepEqual(p.grips,[{role:'end',position:p.end}]);
          assert.equal(p.increment,undefined);
          assert.equal(p.maximum,undefined);
          assert.equal(p.allowedValues,undefined);
          assert.ok(b.actions.some(a=>a.parameter===id&&a.targetEntities.some(h=>active.includes(h))),state+' '+key);
        }
        // The custom spacing grip must not replace the polar endpoint.
        const length=params.get('length');
        assert.equal(length.type,'polar');
        assert.equal(length.angleName,m.crossing.bike?'XING SKEW ANGLE':'CW SKEW ANGLE');
        assert.equal(length.angleIncrementDegrees,1);
        assert.equal(params.get('turn').type,'rotation');
        assert.equal(params.get('width').type,'linear');
        for(const a of b.actions.filter(a=>a.parameter==='length'&&a.type!=='array'))
          assert.equal(a.component,'end');
        const repeat=b.actions.find(a=>a.type==='array');
        const fixedCount=editPitch&&!m.crossing.bike;
        assert.equal(!!repeat,!fixedCount);
        assert.equal(params.has('spacing'),fixedCount);
        if(repeat){
          assert.equal(repeat.parameter,'length');
          assert.equal(repeat.columnOffset,selection[m.pitch.name]);
        }
        const expected=m.evaluate(selection).entities.filter(e=>fixedCount||!e._source_id);
        const painted=b.geometry.filter(e=>active.includes(e.id)&&!e.id.endsWith('b')&&e.id!=='widthGuide');
        assert.equal(painted.length,expected.length);
        const {bytes}=await exportDwg(m,opts);
        assert.ok(bytes.length>10000);
        if(m.crossing.bike){
          // The generated helper layer must survive rebuilding the handle table.
          editDrawing(bytes,records=>{
            assert.ok(records.size>b.geometry.length);
            assert.ok(records.has(0x0f));
          });
          const width=b.actions.filter(a=>a.parameter==='width');
          assert.equal(width.length,1);
          const [stretch]=width;
          assert.equal(stretch.distanceMultiplier,1);
          assert.equal(stretch.angleOffsetRadians,0);
          assert.deepEqual(params.get('width').start,[0,0,0]);
          assert.deepEqual(params.get('width').end,[0,-6,0]);
          // An unindexed entity in a stretch selection can move as a whole.
          // Verify the entire selection, including hidden visibility states.
          assert.deepEqual(stretch.targetEntities,stretch.vertexTargets.map(v=>v.entity));
          for(const g of b.geometry.filter(e=>e.type==='lwpolyline'&&!e.closed)){
            const onFixedEdge=g.vertices.every(([,y])=>y===0);
            assert.equal(stretch.targetEntities.includes(g.id),!onFixedEdge);
          }
          const guide=b.geometry.find(e=>e.id==='widthGuide');
          assert.deepEqual([guide.start,guide.end],[[0,0,0],[0,-6,0]]);
          assert.deepEqual(stretch.vertexTargets.find(v=>v.entity===guide.id).indices,[1]);
          assert.equal(active.includes(guide.id),state==='EXT LINES ONLY · LEFT LINE ONLY');
          assert.ok(!b.actions.some(a=>a.type==='move'));
          assert.equal(vis.name,'DASH SPACING (FT) / STYLE');
          for(const variant of b.parameters[0].states){
            const arrays=b.actions.filter(a=>a.type==='array'&&a.targetEntities.some(id=>variant.visibleEntities.includes(id)));
            const bare=variant.name==='GREEN CONTINUOUS · NO BOUNDARY LINES';
            assert.equal(arrays.length,bare?0:1);
            if(!bare)assert.equal(arrays[0].columnOffset,parseFloat(variant.name));
          }
          // Replay a 6 to 9.4954 ft edit on every dash and both painted edges.
          for(const g of b.geometry.filter(e=>e.type==='lwpolyline')){
            const moving=stretch.vertexTargets.find(v=>v.entity===g.id)?.indices||[];
            for(const [i,[,y]] of g.vertices.entries()){
              assert.ok(y===0||y===-6);
              assert.equal(y-(moving.includes(i)?3.4954:0),y===0?0:-9.4954);
            }
          }
          for(const g of b.geometry.filter(e=>e.type==='hatch')){
            assert.ok(b.geometry.some(e=>e.id===g.id+'b'&&e.closed));
            assert.equal(active.includes(g.id),active.includes(g.id+'b'));
            for(const a of b.actions.filter(a=>a.type==='stretch'))assert.ok(!a.targetEntities.includes(g.id));
            assert.ok(stretch.targetEntities.includes(g.id+'b'));
            assert.deepEqual(stretch.vertexTargets.find(v=>v.entity===g.id+'b').indices,[0,1]);
          }
        }
      }
    }else if(m.calming){
      if(state==='RAISED CROSSWALK'){
        assert.deepEqual(block.parameters.slice(1,3).map(p=>p.name),['SPAN / CW LENGTH (FT)','CW WIDTH (FT)']);
        const width=block.actions.find(a=>a.parameter==='width');
        assert.deepEqual(width.vertexTargets.map(v=>v.indices),[[2,3],[0,1],[1]]);
        assert.equal(block.actions.filter(a=>a.type==='array').length,3);
      }
      await exportDwg(m,selection);
    }else assert.equal(vis.states[0].visibleEntities.length,m.evaluate(selection).entities.length);
    assert.ok(vis.states.every(s=>s.visibleEntities.length>0));
  }
  if(m.crossing||m.calming){
    const stock=readFileSync('public/blocklab/dwg/'+row.name+'.dwg');
    assert.deepEqual(stock,Buffer.from(data.verified_dwgs[m.spec.name],'base64'));
    assert.equal(createHash('sha256').update(stock).digest('hex'),row.sha);
    const plot=JSON.parse(gunzipSync(readFileSync('public/js/family-plots/'+row.name+'.json.gz')));
    assert.equal(plot.sha,row.sha);
    for(const [i,state] of row.states.entries()){
      const ev=m.evaluate({...m.defaults,[m.vis.name]:state});
      assert.deepEqual(plot.plots[i],JSON.parse(JSON.stringify(ev.entities)));
    }
  }
  const {bytes,name}=await exportDwg(m,m.defaults);
  assert.match(name,/-[0-9A-F]{8}\.dwg$/);
  assert.ok(bytes.length>10000);
}
const bike=families.get('DYNBLK-BIKE-XEXT');
const options={...bike.defaults,'LANE WIDTH (FT)':10,'DASH SPACING (FT)':7.5,
  'LINE WIDTH (IN)':6,'HATCH PATTERN':'ANSI31','HATCH SCALE':4,'HATCH ANGLE':30};
const automatic=drawing(bike,options,'crossing').block;
assert.equal(automatic.actions.find(a=>a.type==='array').columnOffset,7.5);
// Old saved settings must never restore the proportional station moves.
assert.deepEqual(drawing(bike,{...options,editPitch:true},'crossing').block,automatic);
const choices={...options,'DASH SPACING (FT)':5,otherSpacings:'4, 5, 6, 8'};
const custom=drawing(bike,choices,'crossing').block;
const arrays=custom.actions.filter(a=>a.type==='array');
assert.deepEqual(arrays.map(a=>a.columnOffset),[5,4,6,8]);
assert.equal(custom.parameters[0].states.length,41);
assert.equal(custom.parameters[0].defaultState,'5 FT · GREEN DASHED · BOTH LINES');
assert.equal(new Set(arrays.flatMap(a=>a.targetEntities)).size,16);
for(const a of arrays){
  assert.equal(a.parameter,'length');
  const seed=custom.geometry.filter(g=>a.targetEntities.includes(g.id));
  const h=seed.find(g=>g.type==='hatch');
  const x=(a.columnOffset-2)/2;
  assert.deepEqual(h.loops[0],[[x,-10],[x+2,-10],[x+2,0],[x,0]]);
  assert.deepEqual([h.pattern,h.scale,h.angleDegrees],['ANSI31',4,30]);
  assert.ok(seed.some(g=>g.id===h.id+'b'));
  assert.equal(seed.filter(g=>g.constantWidth===0.5).length,2);
}
// A 5 ft selection keeps 2 ft panels and 3 ft gaps over independent edits.
for(const [length,count] of [[40,8],[50,10],[10,2]])for(const width of [6,9.4954,12]){
  const ev=bike.evaluate({...choices,'XING LENGTH (FT)':length,'LANE WIDTH (FT)':width});
  assert.equal(ev.count,count);
  const panels=ev.entities.filter(e=>e.type==='HATCH');
  assert.equal(panels.length,count);
  for(const [i,panel] of panels.entries()){
    const x=1.5+i*5;
    assert.deepEqual(panel.boundary.map(pt=>pt.map(v=>Number(v.toFixed(8)))),[[x,-width],[x+2,-width],[x+2,0],[x,0]]);
  }
}
const flex=drawing(bike,{...choices,'DASH SPACING (FT)':5.75,otherSpacings:'4.5, 6.25, 8.5'},'crossing').block;
assert.deepEqual(flex.actions.filter(a=>a.type==='array').map(a=>a.columnOffset),[5.75,4.5,6.25,8.5]);
assert.equal(bike.evaluate({...choices,'DASH SPACING (FT)':5.75}).count,6);
assert.equal(bike.evaluate({...choices,'XING LENGTH (FT)':49.9999}).count,9);
for(const bad of ['2,4','4,41','4, bad','3,4,6,7,8,9,10,11','5,,6'])
  assert.throws(()=>drawing(bike,{...choices,otherSpacings:bad},'crossing'),/spacing/);
assert.throws(()=>bike.evaluate({...options,'DASH SPACING (FT)':2}),/spacing/);
assert.throws(()=>bike.evaluate({...options,'DASH SPACING (FT)':20,'XING LENGTH (FT)':8}),/length/);
assert.equal(bike.evaluate({...options,'DASH SPACING (FT)':4}).count,10);
for(const pattern of ['SOLID','ANSI31','ANSI32','ANSI37','DOTS','LINE']){
  const selected={...options,'HATCH PATTERN':pattern,'HATCH ANGLE':0};
  assert.ok(bike.evaluate(selected).entities.filter(e=>e.type==='HATCH').every(e=>e.pattern===pattern));
  await exportDwg(bike,selected);
}
// Stress the array and visibility records at the maximum of eight pitches.
const dense={...options,otherSpacings:'2.5,3,4,5,6,7,8','LANE WIDTH (FT)':6,'HATCH PATTERN':'LINE',
  'HATCH SCALE':7.23,'HATCH ANGLE':23,'DASH SPACING (FT)':1.55,'DASH WIDTH (FT)':1.5,'LINE WIDTH (IN)':7.25};
const {bytes:denseBytes}=await exportDwg(bike,dense);
assert.equal(drawing(bike,dense,'dense').block.parameters[0].states.length,81);
editDrawing(denseBytes,records=>assert.ok(records.size>100));
const walk=families.get('DYNBLK-XWALK-CONT');
const ladder=walk.evaluate({...walk.defaults,'CROSSWALK STYLE':'LADDER','CW WIDTH (FT)':12,
  'BAR SPACING (FT)':4.5,'BAR WIDTH (FT)':1.5,'LINE WIDTH (IN)':8});
assert.equal(ladder.count,7);
assert.equal(ladder.entities.filter(e=>e.width===1.5).length,7);
assert.equal(ladder.entities.filter(e=>Math.abs(e.width-8/12)<1e-6).length,2);
// Global width zero keeps the ordinary edge polylines in both preview and DWG.
for(const m of [bike,walk,families.get('DYNBLK-CHEV-WHT')]){
  const key='LINE WIDTH (IN)';
  assert.equal(m.spec.parameters.find(p=>p.name===key).min,0);
  const opts={...m.defaults,[key]:0};
  if(m===walk)opts['CROSSWALK STYLE']='LADDER';
  const preview=m.evaluate(opts);
  assert.ok(preview.entities.filter(e=>e.type==='LWPOLYLINE'&&e.width===0).length>=2);
  const {block}=drawing(m,opts,m.row.name);
  const active=block.parameters[0].states[0].visibleEntities;
  const lines=block.geometry.filter(g=>active.includes(g.id)&&g.type==='lwpolyline'&&!g.closed&&g.constantWidth===0);
  assert.equal(lines.length,2);
  assert.ok(lines.every(g=>g.layer==='0'&&g.vertices.length===2));
  await exportDwg(m,opts);
}
console.log('Verified',rows.length,'families and',rows.flatMap(r=>r.states).length,'visibility states.');
