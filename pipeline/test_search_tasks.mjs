// Small fixtures run independently; pass a verified Pages artifact for the complete catalog.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import vm from 'node:vm';

const root=resolve(import.meta.dirname,'..');
const read=path=>JSON.parse(readFileSync(path,'utf8'));
const patches=read(root+'/data/reference/ux-search-index-patches.json');
const main=patches.find(p=>p.path==='data/search-catalog.json');
const labels={
  '/bulletins/lane-widths/':['Lane width comparison (DIB 94, MPP 531, BOE)','Guides and references'],
  '/bulletins/bikeway-design-comparison/':['Bikeway Design Comparison (CA vs. AASHTO GBF-5)','Guides and references'],
  '/bulletins/caltrans-dib-94/':['Caltrans DIB 94: Complete Streets: Contextual Design Guidance','Caltrans'],
  '/bulletins/caltrans-dib-89-02/':['Caltrans DIB 89-02: Class IV Bikeway Guidance (Separated Bikeways/Cycle Tracks)','Caltrans'],
  '/bulletins/caltrans-hdm-ch1000/':['Caltrans HDM Ch. 1000: Bicycle Transportation Design','Caltrans'],
  '/ladot/mpp-531/':['LADOT MPP 531: Application and Design for Striping','LADOT'],
};
const signFixtures=[
  ['/cad/tool-palettes/','Tool Palettes','Guides and references',[]],
  ['/signs/cad/','Sign blocks','Signs',[]],
  ['/signs/r1-1/','Sign R1-1 Stop regulatory sign','Signs',['R1-1']],
  ['/signs/g1-4ca/','Sign G1-4(CA) Redlands guide sign','Signs',['G1-4(CA)']],
  ['/signs/plan-g14ca/','Sign G14(CA) guide sign','Signs',['G14(CA)']],
  ['/signs/cad/#block-g14ca','G14(CA) · CAD from issued artwork · guide sign','Signs',['CAD G14(CA)']],
  ['/ca-mutcd/chapter-2b/#r1-1','R1-1 STOP','CA MUTCD',['R1-1']],
  ['/boe/lane-width/','Lane widths','LA BOE',['lane width']],
];
const artifact=process.argv[2]&&resolve(process.argv[2]);
let rows=artifact?read(artifact+'/data/search-catalog.json'):main.edits.map(edit=>[edit.route,...labels[edit.route],edit.before]);
for(const edit of main.edits){
  const row=artifact?rows[Number(edit.pointer.split('/')[1])]:rows.find(row=>row[0]===edit.route);
  assert.equal(row[0],edit.route);
  assert.deepEqual(row[3],edit.before,'catalog patch must match the verified baseline');
  row[3]=edit.after;
}
const fixtureOnly=signFixtures.filter(row=>!rows.some(r=>r[0]===row[0]));
rows.push(...fixtureOnly);
const modes=artifact?read(artifact+'/data/agency-modes.json'):{
  caltrans:{roots:['/caltrans/','/ca-mutcd/','/bulletins/caltrans-']},
  ladot:{roots:['/ladot/','/details/ladot/']},'la-boe':{roots:['/boe/']}
};
const script=readFileSync(root+'/public/js/search.js','utf8');
function search(active=''){
  const inScope=(url,agency=active)=>!agency||modes[agency].roots.some(prefix=>new URL(url,'https://catalog.test').pathname.startsWith(prefix));
  const context={URL,URLSearchParams,location:{origin:'https://catalog.test',pathname:'/search/'},
    window:{SSSAgency:{active,inScope}},document:{addEventListener(){},getElementById(){return null;}},
    fetch:async url=>({ok:true,json:async()=>url.includes('retired')?{codes:{},source:''}:url.includes('glossary')?[]:rows.filter(r=>inScope(r[0]))})};
  vm.runInNewContext(script,context);
  return context.window.SSSSearch;
}
const api=search(),lane='/bulletins/lane-widths/',bikeway='/bulletins/bikeway-design-comparison/';
for(const query of ['bike lane width','bicycle lane widths','how wide should a bike lane be','what is the minimum bicycle lane width','lane width','travel lane widths']){
  const hits=await api.direct(query);
  assert.equal(hits[0]?.url,lane,query+' must lead to the dedicated lane-width comparison');
}
const palettes='/cad/tool-palettes/', custom='/signs/cad/?palette=1';
for(const [route,queries] of [
  [palettes,['tool palettes','AutoCAD palettes','TOOLPALETTES','Ctrl+3','ATC','XPG','.xpg/.atc','sign tool palette',
    'where do I find tool palettes in AutoCAD','download AutoCAD tool palettes','pavement marking palettes']],
  [custom,['build a custom palette','custom sign tool palettes','AutoCAD palette builder','create a tool palette']],
  [palettes+'#setup',['install tool palettes','import XPG']],
  [palettes+'#folder',['tool palette file locations','change the AutoCAD palette folder']],
])for(const query of queries)assert.equal((await api.direct(query))[0]?.url,route,query);
assert.equal((await api.direct('tool palettes'))[1]?.url,custom);
assert.equal((await api.direct('Tool Palettes','',12,'exact'))[0]?.url,palettes);
assert.equal((await api.direct('sign palettes','Signs'))[0]?.url,custom);
for(const hits of [await api.direct('Ctrl+3','',12,'exact'),await api.direct('tool palettes','Caltrans'),
  await search('ladot').direct('tool palettes'),await api.direct('palette','',12,'all','caltrans'),
  await api.direct('sign blocks'),await api.direct('color palette')]){
  assert.ok(!hits.some(row=>row.url.startsWith(palettes)||row.url===custom),'unrelated queries and filters must not receive palette shortcuts');
}
console.log('PASS: AutoCAD Tool Palettes, custom selection, setup, folder and filtered search.');
const width=await api.direct('bike lane width');
assert.equal(width[1]?.url,bikeway,'the broader bikeway comparison follows the width comparison');
for(const query of ['bikeway design','bicycle facility selection','cycle track width','protected bicycle lane widths'])
  assert.equal((await api.direct(query))[0]?.url,bikeway,query);
for(const query of ['bike lane width','how wide should a bicycle lane be']){
  const hits=await api.direct(query,'Caltrans');
  assert.ok(hits.length);assert.ok(hits.every(hit=>hit.tag==='Caltrans'));
  assert.ok(hits.every(hit=>hit.url!==lane&&hit.url!==bikeway));
}
for(const [query,scope] of [['caltrans bike lane width','Caltrans'],['LADOT bike lane width','LADOT']]){
  const hits=await api.direct(query);assert.ok(hits.length);assert.ok(hits.every(hit=>hit.tag===scope));
}
for(const agency of ['caltrans','ladot']){
  const scoped=search(agency),hits=await scoped.direct('bike lane width');
  assert.ok(hits.length);assert.ok(hits.every(hit=>modes[agency].roots.some(prefix=>hit.url.startsWith(prefix))));
  const issuer=await api.direct('bike lane width','',12,'all',agency);
  assert.ok(issuer.length);assert.ok(issuer.every(hit=>modes[agency].roots.some(prefix=>hit.url.startsWith(prefix))));
}
assert.equal((await api.direct('bike lane width','Signs')).length,0,'natural task aliases cannot escape a sign-only scope');
assert.equal((await api.direct('how wide should a bike lane be','',12,'exact')).length,0,'exact mode stays literal');
for(const query of ['R1-1','sign R1-1']){
  const hits=await api.direct(query);assert.equal(hits[0]?.url,'/signs/r1-1/');assert.ok(hits.every(hit=>hit.exact));
}
assert.equal((await api.direct('G1-4(CA)'))[0]?.url,'/signs/g1-4ca/');
assert.notEqual((await api.direct('G14(CA)'))[0]?.url,'/signs/g1-4ca/','hyphenated California designations stay distinct');
assert.ok((await api.direct('G14(CA) DWG')).some(hit=>hit.url.includes('/signs/cad/#block-g14ca')));
assert.notEqual(api.designation('G1-4(CA)'),api.designation('G14(CA)'));

// Directive Section 7 representative engineering queries (direct routing & synonym resolution)
for(const [query,expectedUrl] of [
  ['Continental crosswalk','/details/ladot/mpp-531-s-481-1/'],
  ['High-visibility crosswalk','/details/ladot/mpp-531-s-481-1/'],
  ['Pasadena standard drawings','/details/pasadena/'],
  ['LADOT pavement markings','/ladot/mpp-531/'],
  ['Caltrans signal poles','/caltrans/standard-plans-2026/'],
  ['Curb ramp dimensions','/ada/curb-ramps/'],
  ['Parking lane width','/bulletins/lane-widths/'],
  ['Traffic signal CAD block','/signals/cad/'],
  ['Reverse curve','/signs/w1-4/'],
  ['AutoLISP','/cad/autolisp/'],
  ['CA MUTCD Figure 3B','/ca-mutcd/3b/'],
  ['Existing curb lines','/map/?r=county_street_centerlines,curbs,back_sidewalk,driveways'],
]){
  const hits=await api.direct(query);
  assert.ok(hits.some(hit=>hit.url===expectedUrl),query+' must surface '+expectedUrl+' (got '+hits.map(h=>h.url).join(', ')+')');
}
assert.equal((await api.direct('Existing curb lines','',12,'exact')).length,0,'curated cross-tool tasks must not bypass exact mode');
assert.equal((await api.direct('AutoLISP','Caltrans')).length,0,'curated cross-tool tasks must respect source facet filters');
console.log('PASS: task comparison ranking, natural phrasing, source/prefix/agency/issuer filters, exact matching, sign/CAD identity, and 13 engineering queries'+(artifact?' against '+rows.length+' catalog rows.':'.'));

// Minimal additional sign records exercise the same published aliases without
// making this unit test depend on a downloaded CAD bundle.
if(!artifact){
  const chart='/signs/?q=C44%28CA%29', block='/signs/cad/#block-c44ca';
  rows.push([chart,'Sign C44(CA) · Temporary traffic control','Signs',['C44(CA)']],
    [block,'C44(CA) · CAD block · Temporary traffic control','Signs',['CAD C44(CA)']],
    ['/signs/cad/#block-stop','R1-1 · CAD from issued artwork · Stop regulatory sign','Signs',['CAD R1-1']],
    ['/signs/cad/#block-left','W1-4L · CAD block · Reverse curve','Signs',['CAD W1-4L']],
    ['/signs/cad/#block-right','W1-4R · CAD block · Reverse curve','Signs',['CAD W1-4R']],
    ['/signs/cad/#block-mod','R31(CA)(MOD) · CAD block · Parking restrictions','Signs',['CAD R31(CA)(MOD)']],
    ['/signs/r31ca/','Sign R31(CA) Parking restrictions','Signs',['R31(CA)']],
    ['/signs/','Sign chart and CAD legends','Signs',['sign legend']]);
  for(let speed=15;speed<=55;speed+=5) rows.push([
    '/signs/cad/#block-speed-'+speed,'R2-1('+speed+') · CAD block · Speed limit','Signs',['CAD R2-1('+speed+')']]);
  const signs=search();
  for(const query of ['C44','C-44','c44 ca','C44(CA)','C 44 (CA)','sign C44(CA)']){
    const result=await signs.direct(query);
    assert.equal(result[0]?.url,chart,query);
    assert.equal(result[1]?.url,block,query);
  }
  for(const query of ['C44.dwg','C44(CA) DWG','CAD C44','download C44 CA dwg','C44CA block'])
    assert.equal((await signs.direct(query))[0]?.url,block,query);
  for(let speed=15;speed<=55;speed+=5){
    for(const query of ['R2-1('+speed+') DWG',speed+' mph','R2-1 '+speed,'speed limit '+speed+' cad'])
      assert.equal((await signs.direct(query))[0]?.url,'/signs/cad/#block-speed-'+speed,query);
  }
  for(const [query,path] of [
    ['W1-4 right dwg','/signs/cad/#block-right'], ['DWG W1-4 left','/signs/cad/#block-left'],
    ['stop sign','/signs/r1-1/'], ['stop sign dwg','/signs/cad/#block-stop'],
    ['signs','/signs/'], ['create a sign legend','/signs/?legend=1'], ['import signs','/signs/?import=1'],
    ['work zone signs','/signs/?cat=ttc'], ['temporary traffic control','/signs/?cat=ttc'],
    ['R31(CA)(MOD) DWG','/signs/cad/#block-mod'], ['R31(CA) DWG','/signs/r31ca/']
  ])assert.equal((await signs.direct(query))[0]?.url,path,query);
  assert.equal((await signs.direct('DWG R31(CA)','Signs',12,'exact')).length,0);
  assert.equal((await signs.direct('C44','Signs',12,'exact')).length,0);
  assert.equal((await signs.direct('R3-1(CA)','Signs')).length,0,'R31(CA) is a different sign');
  assert.equal((await signs.direct('R1-1(CA)','Signs')).length,0,'unavailable CA variant must not offer a federal block');
  assert.equal((await signs.direct('C44(CA)','LADOT')).length,0);
  assert.equal((await signs.direct('C44(CA) DWG','',12,'all','ladot')).length,0);
  console.log('PASS: California code forms, DWG names, speed, handedness, MOD isolation, sign tasks and scope.');
}
