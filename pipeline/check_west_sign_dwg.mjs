// Check the exact catalog files behind the West Coast SDS sign records.
// Run from the repository root with Node 22+:
//   node pipeline/check_west_sign_dwg.mjs [directory with individual DWGs]
// The optional directory may contain subfolders from the published blocks.zip.
// Match on content, never on filename. No network, writes or conversion to DWG.
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';

const rows=JSON.parse(readFileSync('public/js/west-index.json')).filter(r=>r.cad?.sds);
assert.ok(rows.length>=408);
const records=new Map(rows.map(r=>[r.cad.sha256,r]));
assert.equal(records.size,rows.length);
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
globalThis.fetch=async url=>{
  const u=new URL(url);
  assert.equal(u.protocol,'file:');
  return new Response(readFileSync(u));
};
const {convertDrawing}=await import(pathToFileURL('public/cad-codec/engine.js'));
function* walk(path){
  for(const e of readdirSync(path,{withFileTypes:true})){
    if(e.isDirectory())yield* walk(join(path,e.name));
    else if(e.isFile()&&/\.dwg$/i.test(e.name))yield join(path,e.name);
  }
}
function verify(r,bytes,text){
  const c=r.cad;
  assert.equal(hash(bytes),c.sha256,r.code);
  assert.equal(bytes.length,c.bytes,r.code);
  assert.equal(bytes.subarray(0,6).toString('ascii'),c.version,r.code);
  const lines=text.split(/\r?\n/),refs=[];
  let section='',record='',key='',units=null;
  for(let i=0;i+1<lines.length;i+=2){
    const code=lines[i].trim(),v=lines[i+1].trim();
    if(code==='0'){record=v;key='';if(v==='ENDSEC')section='';continue}
    if(record==='SECTION'&&code==='2'&&!section)section=v;
    if(section==='HEADER'){
      if(code==='9')key=v;
      if(key==='$INSUNITS'&&code==='70'&&/^\d+$/.test(v))units=Number(v);
    }
    if(section==='ENTITIES'&&record==='INSERT'&&code==='2')refs.push(v);
  }
  assert.equal(units,1,'Reconcile a changed SDS sign header before publication: '+r.code);
  assert.equal(units,c.insunits,r.code);
  assert.deepEqual(refs,[r.code],r.code);
}
const input=process.argv[2];
const paths=input?walk(resolve(input)):rows.map(r=>join('public',decodeURIComponent(r.cad.url)));
const done=new Set(),log=console.log;
console.log=()=>{};
try{
  for(const path of paths){
    const bytes=readFileSync(path),h=hash(bytes),r=records.get(h);
    if(!r){assert.ok(input,'Unexpected bytes at '+path);continue}
    if(done.has(h))continue;
    const text=new TextDecoder().decode(await convertDrawing(bytes,false));
    verify(r,bytes,text);
    if(!done.size){
      const bad=Buffer.from(bytes);bad[bad.length-1]^=1;
      assert.throws(()=>verify(r,bad,text));
      assert.throws(()=>verify({...r,cad:{...r.cad,insunits:2}},bytes,text));
      assert.throws(()=>verify({...r,code:'WRONG'},bytes,text));
    }
    done.add(h);
  }
}finally{console.log=log}
assert.equal(done.size,rows.length,'Missing or changed catalog DWGs');
console.log('PASS',done.size,'unique DWGs, byte counts, hashes, AC versions, inch headers and matching insert names');
