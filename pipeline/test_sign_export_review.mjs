// Exercise the production worker entry points with no CAD encoder or network.
import assert from 'node:assert/strict';
import {webcrypto,createHash} from 'node:crypto';
import fs from 'node:fs';
import vm from 'node:vm';

const read = name=>fs.readFileSync(new URL('../public/js/'+name,import.meta.url),'utf8');
const register=read('sign-companion-holds.json');
const {holds,decoded}=JSON.parse(register);
const [id,sha256]=holds[0];
const record={id,sha256,bytes:40,blockName:'SOURCE',code:'SOURCE',file:'individual/sign.dwg'};
const clean={...record,id:'test',sha256:'1'.repeat(64)};
const payload='AC1015'+'x'.repeat(34);
const issued={...clean,sha256:createHash('sha256').update(payload).digest('hex')};
const sheets=[{ids:[id],label:'A'},{ids:[id],label:'B'}];
function instance(script, corrupt=false) {
  const replies=[], requests=[];
  const context=vm.createContext({URL, AbortSignal, TextEncoder, TextDecoder, Uint8Array, Response, crypto:webcrypto,
    location:new URL('https://sds.test/js/'+script), postMessage:m=>replies.push(m),
    fetch:async url=>{
      requests.push(url.pathname);
      if(url.pathname==='/js/sign-companion-holds.json')return new Response(corrupt?'{}':register);
      if(url.pathname==='/data/sign-block-options.json')return Response.json([record,clean]);
      if(url.pathname==='/downloads/sign-blocks/individual/sign.dwg')return new Response(payload);
      throw Error('Unexpected request '+url.pathname);
    }});
  context.self=context;
  context.importScripts=(...names)=>{
    for(const name of names)if(name.startsWith('sign-export-review.js?'))vm.runInContext(read(name.split('?')[0]),context);
  };
  vm.runInContext(read(script),context);
  return {context,requests,async send(data){
    replies.length=0;
    await context.onmessage({data});
    assert.equal(replies.length,1);
    return replies[0];
  }};
}
const sign=instance('sign-cart-worker.js');
const data={records:[record],sheets,kind:'review'};
const report=JSON.parse(new TextDecoder().decode((await sign.send(data)).buffer));
assert.deepEqual(report.rows[0].sheets,['A','B']);
assert.deepEqual(report.rows[0].flags,holds[0][2]);
assert.equal(report.nativeInspection,'NOT RUN');
for(const kind of ['native-dwg','zip','dwg']){
  assert.match((await sign.send({...data,kind})).error,/has changed/);
}
const guard=sign.context.SDSSignReview;
const flagged=decoded.filter(row=>Object.keys(row[6]).length);
const drawings=await guard.review(flagged.map(([id,sha256])=>({...record,id,sha256,blockName:id,file:id})),[]);
assert.equal(drawings.rows.length,flagged.length);
assert.ok(drawings.rows.every((r,i)=>r.reasons.includes('Decoded drawing conflict') && r.sha256===flagged[i][1]));
const all=await guard.review(holds.map(([id,sha256])=>({...record,id,sha256,blockName:id,file:id})),[]);
assert.equal(all.rows.length,holds.length);
assert.ok(all.rows.every((r,i)=>r.reasons.includes('Companion conflict') && r.sha256===holds[i][1]));
assert.match((await guard.review([{...record,sha256:clean.sha256}],[])).rows[0].reasons.join(),/hash changed/);
assert.equal(guard.enforce(report),report);
const alias=await guard.review([{...record,id:'alias'}],[]);
assert.equal(guard.enforce(alias),alias);
for(const change of [{id:'mutcd-sheet-r3-6l-10593'},{sha256:'5d781ea1f8fe415c42a35cbc8d94a5f6a75340181fbe81912a8a46f46d84334f'}]){
  const decoded=await guard.review([{...clean,...change}],[]);
  assert(decoded.rows[0].reasons.includes('Decoded drawing conflict'));
  if(decoded.rows[0].reasons.some(s=>s.includes('hash changed')))assert.throws(()=>guard.enforce(decoded),/changed/);
  else assert.equal(guard.enforce(decoded),decoded);
}
const review=await guard.review([clean],[{ids:['test'],label:'A'},{ids:['test'],label:'B'}]);
assert.equal(review.rows.length,1);
assert.equal(review.rows[0].reasons.length,0);
assert.equal(review.rows[0].sheets.length,2);
for(const [change,problem] of [
  [{sha256:clean.sha256},/Repeated DWG/],
  [{blockName:'source'},/Block name collision/],
  [{blockName:'source-face'},/Block name collision/],
  [{file:'individual/SIGN.dwg'},/Archive path collision/]
]){
  const other={...clean,id:'other',sha256:'2'.repeat(64),blockName:'B',file:'individual/b.dwg',...change};
  const conflict=await guard.review([clean,other],[]);
  assert.throws(()=>guard.enforce(conflict),problem);
}
for(const area of ['CA','WA','OR','CO','FL','AZ','ID','TX','UT','DC']){
  const input={kind:'native-dwg',records:[issued],sheets:[{ids:[clean.id],label:'A'}],areas:[area]};
  assert.equal(new TextDecoder().decode((await sign.send(input)).buffer),payload);
}
assert.equal(sign.requests.filter(x=>x.endsWith('sign.dwg')).length,13);
const missing=instance('sign-cart-worker.js',true);
assert.match((await missing.send({...data,kind:'zip'})).error,/Could not verify/);
const blocks=instance('block-library-worker.js');
const item={kind:'sign',id};
for(const input of [{single:item},{items:[item],options:{palette:true}}]){
  assert.match((await blocks.send(input)).error,/Unexpected request.*cad-block-entities/);
}
assert.match((await blocks.send({items:[{kind:'sign',id:clean.id}],options:{issuerAreas:['OR']}})).error,/Unexpected request.*cad-block-entities/);
assert.ok(blocks.requests.every(p=>p.endsWith('.json')));
console.log('Sign cart and palette export guards passed for',holds.length,'advisory reports');

const jobs=[];
class FakeWorker {
  constructor(url){this.url=url}
  postMessage(job){jobs.push(job);queueMicrotask(()=>this.onmessage({data:{buffer:new ArrayBuffer(0)}}))}
  terminate(){}
}
const origin='https://sds.test';
const bridge={window:{location:{href:origin+'/signs/cad/?area=AZ'}},document:{currentScript:{src:origin+'/js/sign-cart-zip.js'}},Worker:FakeWorker,URL,Blob,setTimeout,clearTimeout};
vm.runInNewContext(read('sign-cart-zip.js'),bridge);
const blob=await bridge.window.SSSBuildSignZip([record],null,[{records:[record],label:'S1',issuerAreas:['UT']}],{},'review');
assert.equal(blob.type,'application/json');
assert.deepEqual([...jobs.at(-1).areas],['UT','AZ']);
bridge.window.location.href=origin+'/engineering/';
await bridge.window.SSSBuildSignZip([record],null,null,{issuerArea:'DC'},'native-dwg');
assert.deepEqual([...jobs.at(-1).areas],['DC']);

// A saved multi-area project must lose only the removed placement's scope.
{
  const memory=new Map();
  function boot(area) {
    const window={addEventListener(){},dispatchEvent(){}};
    const context=vm.createContext({window,URL,location:new URL('https://sds.test/signs/?area='+area),
      document:{querySelector:()=>null,querySelectorAll:()=>[],addEventListener(){}},
      localStorage:{getItem:k=>memory.get(k)||null,setItem:(k,v)=>memory.set(k,v)},
      fetch:async()=>({ok:true,json:async()=>['a','b','c'].map(id=>({id,code:id}))}),
      Event:class{},CustomEvent:class{}});
    vm.runInContext(read('sign-cart.js'),context);
    return window.SSSSignCart;
  }
  const first=boot('CA');
  first.toggle('a',true);
  await first.importGroups([{sheetId:'S1',label:'Sheet',records:['b']}],{open:false});
  const cart=boot('OR');
  cart.restoreProject(first.getGroups());
  cart.toggle('c',true);
  cart.toggle('a',false);
  const restored=JSON.parse(JSON.stringify(boot('').getGroups()));
  assert.deepEqual(restored.map(g=>g.issuerAreas),[['OR'],['CA']]);
  assert.deepEqual(restored[0].issuerById,{c:['OR']});
  await cart.importGroups([{sheetId:'S1',records:['c']}],{open:false});
  assert.deepEqual(JSON.parse(JSON.stringify(cart.getGroups()[1].issuerById)),{b:['CA'],c:['OR']});
  const scope=name=>read(name).match(/  function selectionScope[\s\S]*?\n  }/)[0];
  assert.equal(scope('block-cart.js'),scope('sign-cart.js'));
}
