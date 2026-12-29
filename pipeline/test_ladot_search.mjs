// Run on the source generators alone or pass a built Pages directory for cross-catalog tests.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import vm from 'node:vm';

const root=resolve(import.meta.dirname,'..');
const artifact=process.argv[2] && resolve(process.argv[2]);
const read=path=>JSON.parse(readFileSync(path,'utf8'));
const manual=read(root+'/data/docs/ladot__mpp-531.json');
const records=read(root+'/data/reference/ladot-mpp-531-search.json');
const route=code=>'/details/ladot/mpp-531-'+code.toLowerCase().replaceAll('.','-')+'/';
// The first drawing is the owner. Other codes in the scan can be cross-references.
const sheets=manual.pages.filter(p=>p.page>20);
assert.equal(sheets.length,170);
assert.equal(Object.keys(records).length,63);
assert.deepEqual(new Set(sheets.map(p=>p.drawings[0])),new Set(Object.keys(records)));
assert.equal(new Set(Object.values(records).map(i=>i.description)).size,63);
for(const [code,item] of Object.entries(records)){
  assert.deepEqual(item.pages,sheets.filter(p=>p.drawings[0]===code).map(p=>p.page),code);
  assert.ok(item.description.length>100 && item.description.endsWith('.'),code);
  const terms=new Set(item.keywords.map(t=>t.trim().toLowerCase()));
  assert.ok(terms.size>=12 && terms.size===item.keywords.length && !terms.has(''),code);
}

const data=artifact ? Object.fromEntries(['search-catalog','collections/ladot','search-sheets','retired','glossary'].map(
  key=>[key,read(artifact+'/data/'+key+'.json')])) : JSON.parse(execFileSync('python3',['-c',`
import sys, json
sys.path.insert(0, 'pipeline')
import ladot_search as s
rows, sheets = [], []
pages = json.load(open('data/docs/ladot__mpp-531.json'))['pages']
for url, item in s.drawings().items():
    code = item['code']
    label = 'MPP 531 ' + pages[item['pages'][0]-1]['title']
    rows.append([url, label, 'LADOT', [code]])
    sheets.append(dict(route=url, label=label, tag='LADOT', keys=[code],
                       sheets=[['sheet-'+str(i), page] for i,page in enumerate(item['pages'],1)]))
s.index_rows(rows)
s.index_sheets(sheets)
rows.append(['/details/ladot/red-book-s-50-1/', 'Red Book S-50.1', 'LADOT', ['S-50.1']])
signs = [['/signs/w1-4/', 'Sign W1-4 Reverse Curve', 'Signs', ['W1-4']],
         ['/signs/w1-8/', 'Sign W1-8 Chevron Alignment', 'Signs', ['W1-8']],
         ['/signs/cad/#block-official-w1-8','W1-8 · CAD block', 'Signs', ['CAD W1-8']]]
print(json.dumps({'search-catalog':rows+signs,'collections/ladot':rows,'search-sheets':sheets,
                  'retired':{'codes':{}},'glossary':[]}))
`],{cwd:root,encoding:'utf8'}));

const source=readFileSync((artifact||root+'/public')+'/js/search.js','utf8');
function search(active=''){
  const inScope=(url,agency=active)=>!agency || (agency==='ladot' && /^\/(details\/)?ladot\//.test(url));
  const context={URL,URLSearchParams,window:{SSSAgency:{active,inScope}},location:{origin:'https://sds.test',pathname:'/search/'},
    document:{addEventListener(){},getElementById(){return null;}},
    fetch:async url=>({ok:true,json:async()=>data[url.slice(6,-5)]})};
  vm.runInNewContext(source,context);
  return context.window.SSSSearch.direct;
}
const global=search(), local=search('ladot');
async function first(lookup,q,target){
  const hits=await lookup(q);
  assert.equal(hits[0]?.url,target,q+' → '+hits.slice(0,3).map(h=>h.url));
}
for(const [code,item] of Object.entries(records)){
  const url=route(code);
  for(const key of ['search-catalog','collections/ladot']){
    const matches=data[key].filter(row=>row[0]===url);
    assert.equal(matches.length,1,key+' '+code);
    assert.ok(item.keywords.every(k=>matches[0][3].includes(k)),key+' '+code);
  }
  const set=data['search-sheets'].find(r=>r.route===url);
  assert.deepEqual(set.sheets.map(s=>s[1]),item.pages);
  for(const lookup of [local,global]){
    await first(lookup,code,url);
    await first(lookup,item.keywords[0],url);
  }
  for(const [i,[anchor]] of set.sheets.entries()){
    await first(global,code+' sheet '+(i+1),url+'#'+anchor);
  }
}
const tasks={
  'reverse curve':'501.0','curve warning signs':'501.0','warning signs for curves':'501.0',
  'reverse curves':'501.0','LADOT reverse curve':'501.0','chevron spacing':'501.0',
  'how far apart are chevrons':'501.0','W1-8 spacing':'501.0','S501':'501.0',
  'reverse curve striping':'401.0','offset intersection':'100.0','cat tracks':'405.0',
  'street sweeping':'511.0','turn arrow spacing':'456.0','curb bulb out':'527.0',
  'crosswalk bar spacing':'481.1','lane drop taper':'485.0','pedestrian refuge island':'525.0',
  'stop bar setback':'493.0','stopbar setback':'493.0','road narrows':'444.0',
  'how long is a parking stall':'404.1','how long should a parking space be':'404.1',
  'how long should a turn pocket be':'401.0','how far apart do you place chevrons':'501.0',
  'chevrons around curves':'501.0','when to use chevrons':'501.0',
  'how long is a lane drop taper':'485.0','where to put a stop line':'493.0',
  'turn lane arrows':'456.0','crosswalk detail':'481.1','bus island':'523.0',
  'how many arrows in a turn lane':'456.0','how wide is a crosswalk':'490.0',
  'residential block parties':'519.0','small traffic circle':'524.0',
  'pedestrian barrier at intersection':'454.2','sign post offset from curb':'452.0',
  'high visibility crosswalk stripes':'481.1','stop pavement legend':'517.0',
  'lane extensions through intersection':'405.0'
};
for(const lookup of [global,local]){
  for(const [query,code] of Object.entries(tasks))await first(lookup,query,route('S-'+code));
  for(const q of ['S501 sheet 2','curve warning signs sheet 2','S-501.0 page 152']){
    await first(lookup,q,route('S-501.0')+'#sheet-2');
  }
  assert.ok((await lookup('S501 sheet 3'))[0].missingSheet);
  await first(lookup,'S-50.1','/details/ladot/red-book-s-50-1/');
}
await first(global,'W1-4','/signs/w1-4/');
await first(global,'W1-8','/signs/w1-8/');
await first(global,'W1-8 DWG','/signs/cad/#block-official-w1-8');
await first(local,'W1-4','/ladot/mpp-531/#p10');
await first(local,'W1-8',route('S-501.0'));
assert.ok((await global('reverse curve')).slice(0,5).some(r=>r.url==='/signs/w1-4/'));
if(artifact)await first(global,'parking lane width','/bulletins/lane-widths/');
console.log('LADOT MPP 531 passed for 63 drawings, 170 sheets, '+Object.keys(tasks).length+' task searches and code conflicts.');
