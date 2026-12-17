// Run from the repository root with Node 22.
// Guards the 12x insertion fault seen in Huntington Drive (2026-12-16): every
// shipped BlockLab DWG must declare feet ($INSUNITS 2) and no block definition
// may be tagged inches. Decodes the exact served bytes with the site's own
// LibreDWG codec, so it checks what users download.
import {readFileSync,readdirSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';

globalThis.fetch=async url=>new Response(readFileSync(new URL(url)));
const {convertDrawing}=await import(pathToFileURL('public/cad-codec/engine.js'));
const quiet=console.log;console.log=()=>{};
const dir='public/blocklab/dwg/';
const files=readdirSync(dir).filter(f=>f.endsWith('.dwg')).sort();
assert.ok(files.length>=40,'Expected the full BlockLab DWG set, found '+files.length);

function header(tags,name){
  const i=tags.findIndex(([c,v])=>c==='9'&&v===name);
  return i<0?undefined:tags[i+1][1];
}
function blockUnits(tags){
  const out=[];
  for(let i=0;i<tags.length;i++){
    if(tags[i][0]!=='0'||tags[i][1]!=='BLOCK_RECORD')continue;
    let name,units='0';
    for(let j=i+1;j<tags.length&&tags[j][0]!=='0';j++){
      if(tags[j][0]==='2')name=tags[j][1];
      if(tags[j][0]==='70')units=tags[j][1];
    }
    if(name&&!name.startsWith('*'))out.push([name,units]);
  }
  return out;
}

function check(f,text){
  const lines=text.replace(/\r/g,'').split('\n'),tags=[],bad=[];
  for(let i=0;i+1<lines.length;i+=2)tags.push([lines[i].trim(),lines[i+1].trim()]);
  const ins=header(tags,'$INSUNITS');
  if(ins!=='2')bad.push(f+': $INSUNITS '+ins+' (expected 2, feet)');
  for(const [name,units] of blockUnits(tags))
    if(units!=='2'&&units!=='0')bad.push(f+': block '+name+' units '+units+' (expected feet or unitless)');
  return bad;
}

const failures=[];let sample;
for(const f of files){
  const text=new TextDecoder().decode(await convertDrawing(readFileSync(dir+f),false));
  if(f==='DYNBLK-BIKE-XEXT.dwg')sample=text;
  failures.push(...check(f,text));
}
// The check must catch the Huntington fault: an inch drawing and an inch-built definition.
assert.ok(sample,'DYNBLK-BIKE-XEXT.dwg is required for the self-check');
const inch=sample.replace(/(\$INSUNITS\r?\n *70\r?\n *)2/,'$11').replace(/(DYNBLK-BIKE-XEXT\r?\n[\s\S]*? 70\r?\n *)2/,'$11');
assert.equal(check('self-check',inch).length,2,'Self-check did not flag an inch-tagged drawing and block');
console.log=quiet;
assert.deepEqual(failures,[],failures.join('\n'));
console.log('BlockLab DWG units: PASS on',files.length,'files');
