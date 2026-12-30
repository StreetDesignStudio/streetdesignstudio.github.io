'use strict';
// Raw sign-review inventories are supplemental evidence. Never infer authorization,
// font availability, plot quality or actual insertion from a DXF style or block name.
const assert=require('node:assert/strict');
const base=require('node:path').basename;
const sha=bytes=>require('node:crypto').createHash('sha256').update(bytes).digest('hex');
function capture(bytes,name,report){
  const rows=new TextDecoder('utf-8',{fatal:true}).decode(bytes).replace(/\r\n/g,'\n').replace(/\n$/,'').split('\n').map(r=>r.split('\t'));
  assert(!rows.some(r=>r.includes('!INVALID!')||r[0]==='ERROR'),'incomplete native capture');
  const header=rows.shift();
  assert.equal(header.length,6);
  assert.match(header[2],/^\d+\.\d+/);
  assert.deepEqual(header,['SDS1',base(name),header[2],String(report.insunits),'1',String(report.spaces.length)],'native identity, units, base or spaces');
  const unit=new Map([[1,'in'],[2,'ft'],[4,'mm'],[5,'cm'],[6,'m']]);
  assert(unit.has(report.insunits)&&unit.get(report.insunits)===report.units,'unit mismatch');
  assert.deepEqual(rows.pop(),['END',String(report.graphicCount)],'truncated native capture');
  const spaces=new Map(report.spaces.map(s=>[s.name,s]));
  const remaining=new Map();
  let space;
  for(const r of rows){
    if(r[0]==='S'){
      assert.equal(remaining.size,0,'missing graphic');
      space=spaces.get(r[2]);
      assert(space,'unlisted or repeated native space');
      spaces.delete(r[2]);
      assert.deepEqual(r,['S',space.kind,space.name,String(space.graphics.length),'0'],'xref or space mismatch');
      for(const e of space.graphics)remaining.set(e.handle.toUpperCase(),e);
      assert.equal(remaining.size,space.graphics.length);
      continue;
    }
    assert.equal(r.length,11);
    const [kind,handle,type,layer,test,visible,weight,aci,trueColor,font,content]=r;
    assert.equal(kind,'G');
    const entity=remaining.get(handle);
    assert(entity,'unknown or repeated graphic');
    remaining.delete(handle);
    assert.equal(entity.type,type);
    assert.equal(layer,'0');
    assert.equal(visible,'1','hidden or frozen graphic');
    assert(Number.isInteger(entity.lineweight)&&entity.lineweight>=0);
    assert.equal(weight,String(entity.lineweight),'lineweight');
    if(entity.colorMode==='trueColor')assert.equal(trueColor,String(entity.trueColor));
    else {
      assert.equal(trueColor,'-');
      assert.equal(aci,String(entity.aci));
    }
    assert(['POLYLINE','LWPOLYLINE','HATCH','MTEXT'].includes(type),'prohibited native graphic');
    if(type==='HATCH')assert(entity.boundaries.length>0);
    assert.equal(test,type==='HATCH'?String(entity.boundaries.length):'1','open, nonplanar or invalid graphic');
    if(type==='MTEXT'){
      assert(font&&font!=='-'&&font===entity.styleFontFile,'style font');
      assert.equal(content,entity.literal,'literal mismatch');
      assert(!/\\[fF]/.test(content),'inline font override');
    }else assert.deepEqual([font,content],['-','-']);
  }
  assert.equal(remaining.size+spaces.size,0,'incomplete native inventory');
  return header[2];
}

function verifyNative(drawing,report,file){
  const opened=file(report.originalCapture);
  const reopened=file(report.reopenedCapture);
  const saved=file(report.savedDrawing);
  assert.equal(report.originalCapture.dwgSha256,drawing.sha256);
  assert.equal(report.reopenedCapture.dwgSha256,sha(saved));
  assert(report.savedDrawing.path.endsWith('.dwg')&&report.savedDrawing.path!==drawing.path);
  assert.equal(saved.toString('ascii',0,6),report.dwgVersion);
  assert.notEqual(sha(opened),sha(reopened),'reused native capture');
  const first=capture(opened,drawing.path,report);
  assert.equal(capture(reopened,report.savedDrawing.path,report),first,'review host changed');
  assert.equal(report.nativeVersion,first);
  const plot=file(report.nativePlot);
  assert.equal(plot.toString('ascii',0,5),'%PDF-');
  const overlay=file(report.plotOverlay);
  assert.notEqual(sha(plot),sha(overlay),'raw plot used as overlay');
  const trial=JSON.parse(file(report.nativeLog));
  assert.equal(trial.dwgSha256,drawing.sha256);
  assert.equal(trial.savedSha256,sha(saved));
  assert.equal(trial.plotSha256,sha(plot));
  assert.equal(trial.overlaySha256,sha(overlay));
  assert.equal(trial.host,report.independentHost);
  assert.equal(trial.version,first);
  assert.deepEqual(trial.insertionScale,[1,1,1]);
  assert.deepEqual(trial.insertionPoint,[0,0,0]);
  assert.equal(trial.insertionRotation,0);
  assert.equal(trial.insertedDrawingSha256,drawing.sha256);
  assert.equal(trial.missingFonts.length,0);
  assert(Array.isArray(trial.missingFonts));
  const measurements=trial.measurements;
  assert(Array.isArray(measurements)&&measurements.length);
  for(const face of report.faceIds){
    for(const feature of ['width','height','overlay']){
      const rows=measurements.filter(r=>r.face===face&&r.feature===feature);
      assert(rows.length,'missing '+feature+' measurement');
    }
  }
  for(const r of measurements){
    assert(report.faceIds.includes(r.face)&&r.units===report.units);
    assert([r.expected,r.observed,r.tolerance].every(Number.isFinite));
    assert(r.tolerance>=0&&typeof r.basis==='string'&&r.basis.trim());
    if(r.feature==='overlay')assert(r.expected===0&&r.observed>=0);
    if(['width','height'].includes(r.feature))assert(r.expected>0&&r.observed>0);
    assert(Math.abs(r.observed-r.expected)<=r.tolerance,'outside issuer tolerance');
  }
}
module.exports={capture,verifyNative};
