// Offline insertion-header check. From repository root, pass an unpacked
// @mlightcad/libredwg-web 0.9.12 directory followed by drawing directories.
// Example: node pipeline/check_west_bases.mjs ./package ./standards ./blocks
// Headers alone cannot validate geometry or an AutoCAD host insertion.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,readdirSync} from 'node:fs';
import {resolve,sep} from 'node:path';
import {pathToFileURL} from 'node:url';

const [pkg,...dirs]=process.argv.slice(2);
assert.ok(pkg&&dirs.length,'Supply the decoder directory and original DWG directories.');
const rows=JSON.parse(readFileSync('public/js/west-index.json','utf8'));
const measured=rows.filter(r=>r.cad?.insbase!==undefined);
const targets=new Map(measured.map(r=>[r.cad.sha256,r]));
assert.equal(targets.size,measured.length,'Duplicate DWG identity');
assert.ok(measured.length>=960);
for(const {cad:c} of measured){
  assert.equal(c.format,'DWG');
  assert.ok([0,1,2].includes(c.insunits));
  assert.ok(Array.isArray(c.insbase)&&c.insbase.length===3&&c.insbase.every(Number.isFinite));
}
const {LibreDwg,Dwg_File_Type}=await import(pathToFileURL(resolve(pkg,'dist/libredwg-web.js')));
const api=await LibreDwg.create(resolve(pkg,'wasm')+sep);
function* drawings(dir){
  for(const e of readdirSync(dir,{withFileTypes:true})){
    const path=resolve(dir,e.name);
    if(e.isDirectory())yield* drawings(path);
    if(e.isFile()&&/\.dwg$/i.test(e.name))yield path;
  }
}
let offsets=0;
for(const dir of dirs)for(const path of drawings(dir)){
  const bytes=readFileSync(path);
  const hash=createHash('sha256').update(bytes).digest('hex');
  if(!targets.has(hash))continue;
  const {cad:c}=targets.get(hash);
  assert.equal(bytes.length,c.bytes,path);
  assert.equal(bytes.subarray(0,6).toString('ascii'),c.version,path);
  const ptr=api.dwg_read_data(Uint8Array.from(bytes).buffer,Dwg_File_Type.DWG);
  assert.ok(ptr,path);
  try{
    const units=api.dwg_dynapi_header_data(ptr,'INSUNITS');
    const base=api.dwg_dynapi_header_data(ptr,'INSBASE');
    assert.equal(units,c.insunits,path);
    assert.ok(['x','y','z'].every((key,i)=>Math.abs(base[key]-c.insbase[i])<=1e-9),path);
    if(c.insbase.some(x=>Math.abs(x)>1e-9))offsets++;
    targets.delete(hash);
  }finally{api.dwg_free(ptr)}
}
assert.equal(targets.size,0,'Missing or changed DWGs: '+[...targets.values()].slice(0,10).map(r=>r.agency+' '+r.code).join(', '));
console.log('PASS',measured.length,'original DWG headers and hashes,',offsets,'bases away from the origin');
