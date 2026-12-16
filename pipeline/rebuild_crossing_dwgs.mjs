// Run from the repository root. Regenerate only the original crossing
// families, together with the copies used for BlockLab, the catalog and ZIP.
import {readFileSync,writeFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {model,drawing} from '../public/js/marking-model.js';
import {compile} from '../public/js/marking-engine.js';
import {associate} from '../public/js/marking-crossing.js';

const path='public/blocklab/index.html',list='public/js/block-families.json';
let html=readFileSync(path,'utf8');
const data=JSON.parse(html.match(/<script id="studio-data" type="application\/json">([\s\S]*?)<\/script>/)[1]);
const rows=JSON.parse(readFileSync(list,'utf8'));
globalThis.location={protocol:'https:'};
globalThis.fetch=async p=>{
  assert.equal(p,'/blocklab/dwg/blocklab_wasm.wasm');
  return new Response(readFileSync('public'+p));
};

// Retain the original spelling and numeric precision of all other families.
function replaceEntry(group,key,value){
  const keys=Object.keys(data[group]),next=keys[keys.indexOf(key)+1];
  const start=html.indexOf('"'+group+'":{');
  const prefix='"'+key+'":';
  const index=html.indexOf(prefix,start);
  const end=html.indexOf(',"'+next+'":',index);
  assert.ok(start>=0&&index>start&&end>index&&next);
  assert.deepEqual(JSON.parse(html.slice(index+prefix.length,end)),data[group][key]);
  html=html.slice(0,index+prefix.length)+JSON.stringify(value)+html.slice(end);
}
for(const name of ['DYNBLK-BIKE-XEXT','DYNBLK-XWALK-CONT','DYNBLK-CALM-YLD']){
  const row=rows.find(r=>r.name===name);
  const m=model(data,row),key=m.spec.name;
  const doc=drawing(m,m.defaults,name);
  const bytes=associate(await compile(doc),doc.block);
  row.sha=createHash('sha256').update(bytes).digest('hex');
  const meta={...data.native_meta[key]};
  if(m.calming||m.crossing?.bike)row.controls=doc.block.parameters.map(p=>p.name);
  if(m.crossing?.bike){
    row.desc='Choose green panels and edge lines. Length adds or removes dashes at the selected spacing. Edit width and skew independently.';
    meta.studio_only_controls=meta.studio_only_controls.filter(label=>!label.startsWith('DASH SPACING (FT)'));
  }
  replaceEntry('native_meta',key,{...meta,native_parameters:row.controls,native_actions:doc.block.actions.map(a=>a.type+':'+a.id)});
  replaceEntry('native_intents',key,doc);
  replaceEntry('verified_dwgs',key,Buffer.from(bytes).toString('base64'));
  writeFileSync('public/blocklab/dwg/'+name+'.dwg',bytes);
  const plots=row.states.map(state=>m.evaluate({...m.defaults,[m.vis.name]:state}).entities);
  const packed=JSON.stringify({sha:row.sha,states:row.states,plots});
  writeFileSync('public/js/family-plots/'+name+'.json.gz',gzipSync(packed,{level:9}));
  console.log(name,row.sha);
}
writeFileSync(list,JSON.stringify(rows)+'\n');
writeFileSync(path,html);
