import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {reachFor,searchReach,isInspectionWorkspace} from '../public/js/map/la-scope.js';
import {resetMapURL} from '../public/js/map/state.js';
const dir=new URL('../public/data/la-review/20261214/',import.meta.url);
const read=file=>readFile(new URL(file,dir));
const json=async file=>JSON.parse(await read(file));
const inv=await json('inventory.json'), checks=await json('checks.json'),release=await json('release.json');
const sum=buf=>createHash('sha256').update(buf).digest('hex');
const area=q=>reachFor(new URLSearchParams(q),inv);
test('module, counts, sources, display outline and queue hashes belong to one edition',async()=>{
  const code=await readFile(new URL('../public/js/map/la-scope.js',import.meta.url),'utf8');
  assert.ok(code.includes(sum(await read('release.json'))));
  assert.equal(inv.sourceCommit,release.sourceCommit);
  for(const [path,hash] of Object.entries(release.files))assert.equal(sum(await read(path)),hash);
});
test('land adjacency, county boundary, saved municipality and agency links',()=>{
  assert.equal(area(''),'city');
  assert.equal(area('city=0644000'),'city');
  assert.equal(area('city=0672016'),'neighbors');
  assert.equal(area('city=0666000'),null);
  assert.equal(area('reach=neighbors&county=037'),'county');
  assert.equal(area('agency=ladot'),null);
  const n=searchReach('neighbors',inv),county=searchReach('county',inv);
  assert.equal(n.byCounty['037'].length,28);assert.deepEqual(n.byCounty['111'],['0672016']);
  assert.equal(county.ids.length,89);assert.equal(county.byCounty['037'],null);
  assert.ok(!county.ids.includes('0672016'));
  assert.ok(county.ids.includes('06037-unincorporated'));
  assert.equal(area('city='+Object.keys(inv.areas).find(k=>inv.areas[k].name==='Malibu')),'county');
  assert.equal(resetMapURL('https://example.org/map/?reach=county&q=Westwood&x=7#17/34/-118').search,'?x=7');
});
test('scope totals match member jurisdictions and placement screening',()=>{
  for(const [name,scope] of Object.entries(inv.scopes)){
    assert.equal(new Set(scope.ids).size,scope.ids.length);
    for(const [source,n] of Object.entries(scope.counts))
      assert.equal(n,scope.ids.reduce((k,id)=>k+(inv.areas[id].counts[source]||0),0));
    for(const [feed,{counts:c,reasons:r}] of Object.entries(checks.placement[name])){
      const key='socal_'+feed;
      assert.equal((scope.counts[key]||0)+(scope.counts[key+'_review']||0),c.input-c.outside-(r.claimed_inside||0));
      assert.equal(c.review+c.outside+c.superseded+c.verified,c.input);
    }
  }
});
test('checks include missing observations, keep candidates on hold and retain each original approach',async()=>{
  const {sites,kinds}=await json('corridors.json'),{markings:m}=checks;
  let matches=0,total=0;
  for(const s of sites)for(const [id,,,len,,recorded,shape] of s.legs){
    assert.ok(id.startsWith(s.id+'-')&&shape.length>=2&&len>0);
    if(s.kind==='junction'){matches+=recorded.length;total+=kinds.length;}else assert.deepEqual(recorded,[]);
  }
  assert.equal(total,m.tasks);assert.equal(matches,m.with_records);assert.equal(total-matches,m.without_records);
  assert.equal(m.release_authorized,false);
  const {rows}=await json('curbs.json');assert.equal(new Set(rows.map(r=>r[0])).size,checks.curb.queue.rows);
});
test('inspection tools require a separate loopback workspace and cannot be enabled with query state',()=>{
  const local='http://127.0.0.1:8050';
  for(const host of [local,'https://streetdesignstudio.github.io','https://streetdesign.studio',
      'https://127.0.0.1.example.org','https://127.0.0.1@example.org']){
    for(const path of ['/map/','/map/?review=WES-642818330-184235772','/map/?review=intersections#17/34/-118'])
      assert.equal(isInspectionWorkspace(new URL(host+path)),false);
    assert.equal(isInspectionWorkspace(new URL(host+'/sds-inspection/?review=intersections')),host===local);
  }
});
test('module imports use the matching revision of each published contract',async()=>{
  const revised=new Set(['la-scope','cad-export','cad-export-worker','cad-writer','sheet-layout','sheet-dxf']);
  for(const name of ['main','layers','municipal','municipal-layers','panel','reference-layers','cad-export','cad-export-worker',
    'cad-sources','data-utils','task-presets','selection-card','la-scope','la-review','intersections','asset-layers','sheet-layout','sheet-dxf']){
    const code=await readFile(new URL('../public/js/map/'+name+'.js',import.meta.url),'utf8');
    for(const m of code.matchAll(/'(\.\/(?:asset-layers|presentation|intersections|la-review|la-scope|municipal|municipal-layers|cad-export|cad-sources|cad-geometry|cad-writer|cad-export-worker|selection-card|reference-layers|state|panel|layers|data-utils|task-presets|sheet-layout|sheet-dxf)\.js[^']*)'/g))
      assert.ok(m[1].endsWith('v='+(revised.has(m[1].slice(2).split('.')[0])?'20261214d':'20261214c')),name+' '+m[1]);
  }
});
