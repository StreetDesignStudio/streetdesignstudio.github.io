// Run from the repository root with the original BlockLab sources present.
// Snapshot the exact evaluated visibility states. Never rebuild DWGs here.
import {readFileSync, mkdirSync, writeFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import {runInNewContext} from 'node:vm';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const read=p=>readFileSync(p,'utf8');
const source=read('public/blocklab/index.html');
const data=JSON.parse(source.match(/<script id="studio-data" type="application\/json">([\s\S]*?)<\/script>/)[1]);
const engine=source.slice(source.indexOf('const clone = x =>'), source.indexOf('function runClientTests('));
const evaluate=runInNewContext('const EPS=1e-6;\n'+engine+'\nevaluateBlock',{STUDIO_DATA:data});
const root='public/js/family-plots';
mkdirSync(root,{recursive:true});
for(const row of JSON.parse(read('public/js/block-families.json'))){
  const states=row.states.length?row.states:['Default'];
  let plots,dwg;
  if(row.group==='markings'){
    const spec=data.blocks.find(b=>data.native_meta[b.name].export_stem===row.name);
    const vis=spec.parameters.find(p=>p.type==='visibility');
    dwg=Buffer.from(data.verified_dwgs[spec.name],'base64');
    plots=states.map(key=>{
      const result=evaluate(spec,vis?{[vis.name]:key}:{});
      if(vis)assert.equal(result.state[vis.name],key);
      return result.entities;
    });
  }else{
    // Sign, signal and project families come from pipeline/build_family_plots_exact.py,
    // which redraws these legacy bundles with the DWG's true curves.
    if(!process.argv.includes('--legacy-sign-plots'))continue;
    const bundle=JSON.parse(read('public/blocklab/dwg/previews/'+row.name+'.json'));
    assert.equal(bundle.blockName,row.name);
    assert.deepEqual(Object.keys(bundle.items),states);
    plots=states.map(key=>bundle.items[key].entities);
    dwg=readFileSync('public/blocklab/dwg/'+row.name+'.dwg');
  }
  assert.equal(createHash('sha256').update(dwg).digest('hex'),row.sha);
  assert(plots.every(items=>items.length>0));
  const packed=gzipSync(JSON.stringify({sha:row.sha,states,plots}),{level:9});
  writeFileSync(root+'/'+row.name+'.json.gz',packed);
  console.log(row.name,plots.length,packed.length);
}
