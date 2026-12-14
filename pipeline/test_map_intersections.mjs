import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolveArm,traceFrom} from '../public/js/map/intersections.js';
const read=path=>readFile(new URL('../public/'+path,import.meta.url),'utf8');
const hash=data=>createHash('sha256').update(data).digest('hex');
const raw=await read('data/intersection-review/20261214/intersections.json');
const d=JSON.parse(raw),legacy=await read('data/la-review/20261214/corridors.json');
const release=JSON.parse(await read('data/la-review/20261214/release.json'));
const paths=Object.values(d.paths), nodes=Object.values(d.nodes);

test('the network is pinned to the issued source and contains no inspections or pavement geometry',async()=>{
  assert.ok((await read('js/map/la-scope.js')).includes(hash(raw)));
  assert.equal(d.corridors,hash(legacy));
  assert.equal(d.source,release.sourceCommit);
  assert.equal(d.releaseAuthorized,false);
  assert.equal(d.schema,1);
  assert.deepEqual(d.order,['Westwood Blvd','Sunset Blvd']);
  assert.doesNotMatch(raw,/"(drafts?|coordinates|evidence|note|location|captures?|reviewer|inspection|image|geometry|photos?|token|ledger|signed)"\s*:/i);
  assert.equal(paths.length,762);
  assert.equal(nodes.length,309);
  assert.equal(nodes.filter(n=>n.kind==='candidate').length,29);
  assert.equal(Object.keys(d.arms).length,1064);
  assert.equal(d.subjects.length,11);
  assert.equal(paths.filter(p=>p.heldArrows>0).length,248);
  assert.equal(Object.values(d.arms).filter(a=>a.heldOnly).length,174);
});
test('each approach resolves to one real source path in either direction',()=>{
  const {sites,kinds}=JSON.parse(legacy);
  for(const site of sites){
    const n=d.nodes[site.id];
    assert.deepEqual(n.legs.slice().sort(),site.legs.map(l=>l[0]).sort());
    assert.equal(n.kind,site.kind);
    assert.deepEqual(site.xy,n.xy);
    for(const leg of site.legs){
      const id=leg[0],{arm,path,neighbor,other}=resolveArm(d,id);
      assert.equal(arm.node,site.id);
      assert.equal(arm.oldFt,leg[3]);
      assert.match(arm.version,/^[a-f0-9]{64}$/);
      assert.deepEqual(arm.short,d.subjects.flatMap((k,i)=>leg[5].includes(kinds.indexOf(k))?[i]:[]));
      const xy=traceFrom(path,id);
      assert.deepEqual(xy[0],n.xy);
      assert.equal(xy.length,path.trace.length);
      if(neighbor){
        assert.deepEqual(xy.at(-1),d.nodes[neighbor].xy);
        assert.deepEqual(xy,traceFrom(path,other).reverse());
      }
      if(n.kind==='candidate')assert.ok(path.issues.includes('crossing'));
    }
  }
  assert.throws(()=>resolveArm(d,'unknown'));
});
test('no invented midpoint, connector or duplicate footage in either corridor',()=>{
  for(const path of paths){
    const {trace,ft,outsideFt}=path;
    assert.equal(trace[0][2],0);
    assert.equal(trace.at(-1)[2],ft);
    assert.ok(outsideFt>=0&&outsideFt<=ft+.005);
    assert.ok(trace.every((p,i)=>p.length===3&&p.every(Number.isFinite)&&(!i||p[2]>trace[i-1][2])));
    assert.ok(path.sources.length);
    if(path.route&&path.ends.includes(null))assert.ok(path.issues.includes('open_end'));
  }
  for(const route of d.order){
    const group=paths.filter(p=>p.route===route),s=d.summary[route];
    assert.equal(group.length,s.paths);
    assert.ok(Math.abs(group.reduce((n,p)=>n+p.ft,0)-s.totalFt)<.02);
    assert.ok(Math.abs(group.reduce((n,p)=>n+p.outsideFt,0)-s.outsideFt)<.2);
  }
  assert.equal(paths.filter(p=>!p.ends.some(Boolean)).length,1);
  assert.equal(paths.filter(p=>p.issues.includes('split')).length,31);
  assert.equal(d.warnings.length,5);
  for(const w of d.warnings)for(const key of w.paths)assert.ok(d.paths[key].issues.includes(w.reason));
});
test('Ohio to Holman supports an end outside 100 ft and Wilshire keeps both nodes',()=>{
  const arm='WES-642818330-184235772-02';
  const {path,other}=resolveArm(d,arm);
  assert.equal(other,'WES-642849640-184191782-03');
  assert.equal(path.ft,539.9469);
  assert.equal(Math.round(path.outsideFt),340);
  const left=traceFrom(path,arm,350).at(-1);
  const right=traceFrom(path,other,path.ft-350).at(-1);
  assert.ok(Math.hypot(left[0]-right[0],left[1]-right[1])<1e-9);
  for(const value of [NaN,Infinity,null,-1,540])assert.throws(()=>traceFrom(path,arm,value));
  assert.throws(()=>traceFrom(path,'wrong'));
  const split=resolveArm(d,'WES-642719547-184406086-01');
  assert.equal(split.path.ft,42.6492);
  assert.ok(split.path.issues.includes('crossing')&&split.path.issues.includes('split'));
  assert.equal(split.neighbor,'WES-642723611-184407378');
  assert.equal(d.nodes[split.neighbor].kind,'candidate');
});
