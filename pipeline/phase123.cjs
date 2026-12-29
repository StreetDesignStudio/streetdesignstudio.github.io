// Evidence validator. Native CAD inspection and human issuer review remain external.
'use strict';
const fs = require('node:fs');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const areas = 'CA WA OR CO FL AZ ID TX UT DC'.split(' ');
const ids = [...areas,'SITE'].flatMap(a=>Array.from({length:a==='SITE'?19:8},(_,i)=>a+String(i+1).padStart(2,'0')));
const digest = b=>crypto.createHash('sha256').update(b).digest('hex');
const exact = (values,expected)=>assert.deepEqual([...values].sort(),[...expected].sort());
const words = (o,fields)=>fields.split(' ').forEach(k=>assert(typeof o[k]==='string' && o[k].trim() && !/^(unknown|pending|tbd|none)$/i.test(o[k].trim()),k));
const passed = (o,fields)=>fields.split(' ').forEach(k=>assert.equal(o[k],true,k));
function file(ref){
  assert(/^(public|data\/phase123)\/[\w./-]+$/.test(ref.path) && !ref.path.includes('..'),'artifact path');
  assert.equal(fs.realpathSync(ref.path),require('node:path').resolve(ref.path),'symlink');
  const bytes=fs.readFileSync(ref.path);
  assert(bytes.length && digest(bytes)===ref.sha256,ref.path);
  return bytes;
}
function inspection(r){
  words(r,'inspector authoringHost independentHost units');
  assert.notEqual(r.authoringHost,r.independentHost);
  passed(r,'native independent insert save reopen plot overlay dimensions origin widths fills order weights corners offsets extents legibility metrics hidden frozen recursive allDefinitions allLayouts');
  assert.deepEqual(r.violations,[]);
  exact(r.spaces.map(s=>s.name),r.spaceInventory);
  assert.equal(new Set(r.spaceInventory).size,r.spaces.length);
  for(const kind of ['model','paper'])assert(r.spaces.some(s=>s.kind===kind),kind);
  let count=0;
  for(const s of r.spaces){
    assert(['model','paper','definition'].includes(s.kind));
    assert.equal(s.graphics.length,s.graphicCount);
    for(const e of s.graphics){
      count++;
      assert.equal(e.layer,'0');
      switch(e.type){
        case 'LWPOLYLINE': case 'POLYLINE': passed(e,'closed planar'); break;
        case 'HATCH': assert(e.boundaries.length && e.boundaries.every(b=>b.type==='polyline' && b.closed===true)); break;
        case 'MTEXT':
          words(e,'font issuerFont series fontSource');
          passed(e,'editable fontVerified metricsVerified');
          assert.equal(e.fallback,false);
          assert.equal(e.font,e.issuerFont); break;
        default: throw Error('Prohibited graphic '+e.type);
      }
    }
  }
  assert(count>0 && count===r.graphicCount,'empty or incomplete inspection');
}
function drawing(d,faces){
  assert(d.path.endsWith('.dwg') && /^AC10\d\d/.test(file(d).toString('ascii',0,6)),d.path);
  const report=JSON.parse(file(d.report));
  assert.equal(report.dwgSha256,d.sha256);
  exact(report.faceIds,faces);
  inspection(report);
  file(report.nativeLog); file(report.plotOverlay);
}
function audit(m){
  exact(Object.keys(m.criteria),ids);
  exact(Object.keys(m.jurisdictions),areas);
  assert.equal(typeof m.complete,'boolean');
  const gaps=[], used=new Set(), hashes=new Set();
  for(const [face,d] of Object.entries(m.faces)){
    const normalized=JSON.parse(file(d.design));
    for(const field of 'dimensions borders radii colors symbols text fontSeries spacing layout contours'.split(' ')){
      assert(normalized[field]!=null,field);
    }
    exact(Object.keys(normalized),'dimensions borders radii colors symbols text fontSeries spacing layout contours'.split(' '));
    assert.equal(face,digest(JSON.stringify(normalized,(_,v)=>v && typeof v==='object' && !Array.isArray(v)
      ? Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])) : v)),'design fingerprint');
    assert(!hashes.has(d.sha256),'duplicate DWG');
    hashes.add(d.sha256);
    drawing(d,[face]);
  }
  for(const a of areas){
    const j=m.jurisdictions[a];
    if(j.status==='OPEN'){words(j,'next');gaps.push(a);continue}
    assert.equal(j.status,'PASS');
    passed(j,'adoption supplements exceptions dates inventoryComplete rightsCleared peerReviewed');
    file(j.issuerReview);
    const keys=new Set(),faces=new Set();
    assert(j.signs.length>0,a);
    for(const s of j.signs){
      words(s,'issuer code size variant citation page effective supersession source rights');
      assert(/^https:\/\//.test(s.source));
      const key=JSON.stringify([s.issuer,s.code,s.size,s.variant,s.effective]);
      assert(!keys.has(key) && Object.hasOwn(m.faces,s.face),key);
      keys.add(key);faces.add(s.face);used.add(s.face);
    }
    drawing(j.master,[...faces]);
    for(const route of 'cad signsCad palettes editor recognition planImport legend cart search'.split(' ')){
      const test=JSON.parse(file(j.routes[route]));
      assert.equal(test.area,a); assert.equal(test.route,route);
      exact(test.signKeys,[...keys]); passed(test,'desktop mobile live isolated');
    }
  }
  exact(used,Object.keys(m.faces));
  for(const id of ids){
    const item=m.criteria[id];
    words(item,'criterion');
    if(item.status==='OPEN'){gaps.push(id);continue}
    assert.equal(item.status,'PASS');
    const proof=JSON.parse(file(item.evidence));
    assert.equal(proof.id,id);assert.equal(proof.criterion,item.criterion);
    words(proof,'reviewer expected observed productionUrl deployedCommit');
    assert(/^https:\/\/streetdesignstudio\.github\.io\//.test(proof.productionUrl));
    assert(/^[a-f0-9]{40}$/.test(proof.deployedCommit));
    passed(proof,'live reviewed accepted');
    file(proof.record);
    if(id.endsWith('04') && !id.startsWith('SITE'))assert.equal(m.jurisdictions[id.slice(0,2)].status,'PASS',id);
  }
  if(m.complete)assert.equal(gaps.length,0,'premature completion');
  return gaps;
}
module.exports={audit,inspection};
if(require.main===module){
  const gaps=audit(require('../data/phase123/acceptance.json'));
  const summary='SDS Phase 1–3 engineering acceptance '+(gaps.length?'OPEN — missing evidence for '+gaps.join(', '):'PASS');
  console.log(summary);
  if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,summary+'\n');
  const pr=process.env.GITHUB_EVENT_PATH && JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH)).pull_request;
  const claims=/phases?\s*1\s*[-–]\s*3\s*(?:is |are |:\s*)?(?:complete\b|accepted\b|verified\b|pass\b)/i;
  if(gaps.length && (!process.argv.includes('--ci') || (pr && claims.test(pr.title+'\n'+pr.body))))process.exitCode=1;
}
