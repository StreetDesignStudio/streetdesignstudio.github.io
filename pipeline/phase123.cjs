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
  assert.notEqual(r.authoringHost.trim().toUpperCase(),r.independentHost.trim().toUpperCase());
  passed(r,'native independent insert save reopen plot overlay dimensions origin widths fills order weights corners offsets extents legibility metrics hidden frozen recursive allDefinitions allLayouts');
  assert.deepEqual(r.violations,[]);
  exact(r.spaces.map(s=>s.name),r.spaceInventory);
  assert.equal(new Set(r.spaceInventory).size,r.spaces.length);
  for(const kind of ['model','paper'])assert(r.spaces.some(s=>s.kind===kind),kind);
  let count=0;
  assert.equal(r.spaces.filter(s=>s.kind==='model').length,1,'model space');
  for(const s of r.spaces){
    assert(['model','paper','definition'].includes(s.kind));
    assert.equal(s.graphics.length,s.graphicCount);
    for(const e of s.graphics){
      count++;
      assert.equal(e.layer,'0');
      switch(e.type){
        case 'LWPOLYLINE': case 'POLYLINE': passed(e,'closed planar'); break;
        case 'HATCH': assert(Array.isArray(e.boundaries) && e.boundaries.length && e.boundaries.every(b=>b.type==='polyline' && b.closed===true)); break;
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
// Reconcile a native report with the normalized design. A block name or an
// MTEXT elsewhere in the file cannot establish lettering on the selected face.
function reconcile(report,designs){
  const inventory=new Map();
  for(const [face,design] of designs){
    assert(Array.isArray(design.text)&&Array.isArray(design.fontSeries),'run arrays');
    assert.equal(design.text.length,design.fontSeries.length,'series per text run');
    const required=design.text.map((text,i)=>{
      const series=design.fontSeries[i];
      words({text,series},'text series');
      return JSON.stringify([text,series]);
    });
    inventory.set(face,{required,actual:[],contours:0});
  }
  const handles=new Set(),definitions=new Set(),owners=new Map();
  let fonts=0;
  for(const space of report.spaces){
    if(space.kind==='definition'){
      const name=space.name.trim().toUpperCase();
      assert(name&&!definitions.has(name),'duplicate definition');
      definitions.add(name);
    }
    for(const entity of space.graphics){
      words(entity,'handle faceId');
      assert(/^[1-9A-F][A-F0-9]*$/i.test(entity.handle),'native handle');
      const handle=entity.handle.toUpperCase();
      assert(!handles.has(handle),'duplicate handle');
      handles.add(handle);
      const entry=inventory.get(entity.faceId);
      assert(entry,'unmapped graphic');
      if(space.kind==='definition'){
        const owner=owners.get(entity.faceId);
        assert(!owner||owner===space.name,'duplicate face definition');
        owners.set(entity.faceId,space.name);
      }
      if(entity.type==='MTEXT'){
        words(entity,'literal issuerSeries fontSha256');
        assert.equal(entity.series,entity.issuerSeries,'wrong series');
        assert(/^[a-f0-9]{64}$/.test(entity.fontSha256),'font file digest');
        assert.equal(entity.inlineSubstitution,false,'inline font substitution');
        entry.actual.push(JSON.stringify([entity.literal,entity.series]));
        fonts++;
      }else if(['POLYLINE','LWPOLYLINE'].includes(entity.type))entry.contours++;
    }
  }
  for(const entry of inventory.values()){
    assert(entry.contours>0,'missing face contours');
    exact(entry.actual,entry.required);
  }
  assert.equal(report.mtextCount,fonts,'MTEXT count');
  assert.equal(report.definitionCount,definitions.size,'definition count');
}
// Compare each graphic with its design role. ACI 7 without an explicit
// override follows the display background and cannot certify black or white.
function colors(report,designs){
  assert(/^AC10\d{2}$/.test(report.dwgVersion),'missing drawing version');
  const roles=new Map();
  for(const [face,design] of designs){
    const table=design.colors;
    assert(table && typeof table==='object' && !Array.isArray(table),'color table');
    const entries=Object.entries(table);
    assert(entries.length,'missing colors');
    for(const [name,rgb] of entries){
      assert(name.trim()===name && name.length && typeof rgb==='string' && /^#[0-9A-F]{6}$/.test(rgb),'normalized color');
      roles.set(JSON.stringify([face,name]),{rgb,used:false});
    }
  }
  for(const s of report.spaces)for(const e of s.graphics){
    words(e,'colorRole colorSource');
    const role=roles.get(JSON.stringify([e.faceId,e.colorRole]));
    assert(role,'unknown color role');
    assert.equal(e.resolvedRgb,role.rgb,'wrong resolved color');
    if(e.colorMode==='trueColor'){
      assert(Number.isInteger(e.trueColor),'missing true color');
      assert.equal(e.trueColor,parseInt(role.rgb.slice(1),16),'wrong true color');
      assert(Number(report.dwgVersion.slice(2))>=1018,'unsupported true color');
    }else{
      assert.equal(e.colorMode,'indexed','unresolved color');
      assert(Number.isInteger(e.aci)&&e.aci>=1&&e.aci<=255&&e.aci!==7,'automatic color');
      assert.equal(e.trueColor,undefined,'indexed override');
      passed(e,'paletteVerified');
    }
    passed(e,'plottedColorVerified');
    role.used=true;
  }
  for(const r of roles.values())assert(r.used,'missing artwork color');
}
function drawing(d,faces,designs){
  const version=file(d).toString('ascii',0,6);
  assert(d.path.endsWith('.dwg') && /^AC10\d\d/.test(version),d.path);
  const report=JSON.parse(file(d.report));
  assert.equal(report.dwgSha256,d.sha256);
  exact(report.faceIds,faces);
  assert.equal(report.dwgVersion,version);
  inspection(report);
  colors(report,faces.map(id=>[id,designs.get(id)]));
  reconcile(report,faces.map(id=>[id,designs.get(id)]));
  require('./native_sign.cjs').verifyNative(d,report,file);
}
// Each route must resolve every issuer key to the same reviewed face and
// exact drawing bytes. A list of searched keys alone does not test aliases.
function routeFiles(test,bindings){
  exact(test.signKeys,[...bindings.keys()]);
  exact(test.results.map(r=>r.signKey),[...bindings.keys()]);
  for(const result of test.results){
    const expected=bindings.get(result.signKey);
    assert.equal(result.faceId,expected.faceId,'wrong canonical face');
    assert.equal(result.dwgSha256,expected.dwgSha256,'different drawing bytes');
    assert.equal(result.file,expected.file,'different canonical file');
  }
}
function audit(m){
  exact(Object.keys(m.criteria),ids);
  exact(Object.keys(m.jurisdictions),areas);
  assert.equal(typeof m.complete,'boolean');
  const designs=new Map();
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
    designs.set(face,normalized);
    drawing(d,[face],designs);
  }
  for(const a of areas){
    const j=m.jurisdictions[a];
    if(j.status==='OPEN'){words(j,'next');gaps.push(a);continue}
    assert.equal(j.status,'PASS');
    passed(j,'adoption supplements exceptions dates inventoryComplete rightsCleared peerReviewed');
    file(j.issuerReview);
    const keys=new Set(),faces=new Set(),bindings=new Map();
    assert(j.signs.length>0,a);
    for(const s of j.signs){
      words(s,'issuer code size variant citation page effective supersession source rights');
      assert(/^https:\/\//.test(s.source));
      const key=JSON.stringify([s.issuer,s.code,s.size,s.variant,s.effective]);
      assert(!keys.has(key) && Object.hasOwn(m.faces,s.face),key);
      keys.add(key);faces.add(s.face);used.add(s.face);
      const drawingFile=m.faces[s.face];
      bindings.set(key,{faceId:s.face,dwgSha256:drawingFile.sha256,file:drawingFile.path});
    }
    drawing(j.master,[...faces],designs);
    for(const route of 'cad signsCad palettes editor recognition planImport legend cart search'.split(' ')){
      const test=JSON.parse(file(j.routes[route]));
      assert.equal(test.area,a); assert.equal(test.route,route);
      routeFiles(test,bindings); passed(test,'desktop mobile live isolated');
    }
  }
  exact(used,Object.keys(m.faces));
  for(const id of ids){
    const item=m.criteria[id];
    words(item,'criterion');
    if(item.status==='OPEN'){gaps.push(id);continue}
    assert.equal(item.status,'PASS');
    if(['SITE11','SITE12','SITE13'].includes(id)){
      for(const area of areas)assert.equal(m.jurisdictions[area].status,'PASS',id+' needs '+area);
    }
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
module.exports={audit,inspection,reconcile,routeFiles,colors};
if(require.main===module){
  const gaps=audit(require('../data/phase123/acceptance.json'));
  const summary='SDS Phase 1–3 engineering acceptance '+(gaps.length?'OPEN — missing evidence for '+gaps.join(', '):'PASS');
  console.log(summary);
  if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,summary+'\n');
  const pr=process.env.GITHUB_EVENT_PATH && JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH)).pull_request;
  const claims=/phases?\s*1\s*[-–]\s*3\s*(?:is |are |:\s*)?(?:complete\b|accepted\b|verified\b|pass\b)/i;
  if(gaps.length && (!process.argv.includes('--ci') || (pr && claims.test(pr.title+'\n'+pr.body))))process.exitCode=1;
}
