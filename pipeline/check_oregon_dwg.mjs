// Offline cross-check of Oregon intake title IDs. Use Node 20+ with an unpacked
// @mlightcad/libredwg-web 0.9.12. From the intake directory:
// node check_oregon_dwg.mjs /path/to/package both-verified.json
// Each file gets its own process because an unsupported entity can abort WASM.
// A pass proves file identity and a matching identifier, never engineering fidelity.
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const [,self,pkg,source,code]=process.argv;
const file=id=>readFileSync(resolve('bytes',id+'.dwg'));
if(code){
  const {LibreDwg,Dwg_File_Type}=await import(pathToFileURL(resolve(pkg,'dist/libredwg-web.js')));
  const api=await LibreDwg.create(resolve(pkg,'wasm')+sep);
  const ptr=api.dwg_read_data(new Uint8Array(file(code)).buffer,Dwg_File_Type.DWG);
  const db=api.convert(ptr);
  const entities=db.entities.length,layers=Object.keys(db.tables.LAYER.entries).length;
  assert.ok(entities && layers);
  const all=[...db.entities,...Object.values(db.tables.BLOCK_RECORD.entries).flatMap(b=>b.entities||[])];
  const ids=all.flatMap(e=>e.attribs||[]).filter(a=>a.tag==='DRAWING_NUMBER')
    .map(a=>a.text?.text?.match(/drawing no\.\s*([\w-]+)/i)?.[1]);
  const text=all.flatMap(e=>[e.text,e.value]).filter(s=>typeof s==='string')
    .map(s=>s.split(';').pop().trim().replace(/^drawing no\.\s*/i,''));
  const sheetTag=all.some(e=>e.type==='ATTDEF'&& e.tag===code&& e.prompt==='Sheet Name?');
  assert.ok(ids.length ? ids.every(id=>id===code) : text.includes(code)||sheetTag);
  const insunits=db.header.INSUNITS;
  api.dwg_free(ptr);
  console.log(JSON.stringify({code,entities,layers,insunits,method:ids.length?'attribute':text.includes(code)?'text':'sheet tag'}));
}else{
  const report=[];
  for(const row of JSON.parse(readFileSync(source,'utf8'))){
    assert.match(row.code,/^[\w-]+$/);
    assert.equal(createHash('sha256').update(file(row.code)).digest('hex'),row.cad.sha256);
    const run=spawnSync(process.execPath,[self,pkg,source,row.code],{encoding:'utf8',timeout:30000});
    if(run.status===0){
      const info=JSON.parse(run.stdout.trim().split('\n').pop());
      if(row.cad.insunits!==undefined)assert.equal(info.insunits,row.cad.insunits,row.code);
      report.push(info);
    }
    else{
      report.push({code:row.code,hold:true});
      console.error('HOLD',row.code,run.error?.message||run.stderr.slice(-800));
      process.exitCode=1;
    }
  }
  writeFileSync(source+'.titles.json',JSON.stringify(report,null,2)+'\n');
  console.log(report.filter(r=>!r.hold).length,'matched of',report.length);
}
