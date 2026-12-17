/* Exercise the actual cart controller with small DOM and download fixtures.
   Worker/native DWG/ZIP/PDF contents remain covered by test_sign_cart_worker.mjs. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source=readFileSync(new URL('../public/js/sign-cart.js',import.meta.url),'utf8');

function fixture({blocked=false,buildError=false,pending=false}={}){
  class Node{
    constructor(){this.attributes={};this.listeners=new Map();this.hidden=false;this.value='';this.dataset={};this.style={};this.children=[];this.clicks=0;}
    setAttribute(name,value){this.attributes[name]=value;}
    removeAttribute(name){delete this.attributes[name];delete this[name];}
    addEventListener(kind,fn){this.listeners.set(kind,fn);}
    async emit(kind,event={}){return this.listeners.get(kind)?.(event);}
    append(...values){this.children.push(...values);}
    replaceChildren(...values){this.children=values;}
    click(){this.clicks++;if(this.blocked)throw Error('Download blocked');return this.emit('click');}
    focus(){}
  }
  const names=['dialog','count','open','items','status','clear','download','pdf','dwg','save','close','order-label'];
  const nodes=Object.fromEntries(names.map(name=>['data-cart-'+name,new Node()]));
  for(const name of ['grid','preview','caption','prev','next','nav','layout'])nodes['data-legend-'+name]=new Node();
  for(const [name,value] of Object.entries({title:'',columns:'2',rows:'14',page:'tabloid-landscape',scale:'1'})){
    nodes['data-layout-'+name]=new Node();nodes['data-layout-'+name].value=value;
  }
  const shell=new Node();shell.querySelector=selector=>nodes[selector.slice(1,-1)];
  const dialog=nodes['data-cart-dialog'];dialog.open=false;dialog.close=()=>{dialog.open=false;};dialog.showModal=()=>{dialog.open=true;};
  const save=nodes['data-cart-save'];save.hidden=true;save.blocked=blocked;
  const events=new Map(),storage=new Map(),created=[],revoked=[],builds=[],fetches=[];
  const groups=id=>[{sheetId:'@manual',label:'Manual selection',records:[id]}];
  storage.set('sss-sign-legends-v2',JSON.stringify(groups('r1')));
  const catalog=[{id:'r1',code:'R1-1',sizeLabel:'30 × 30 in'},{id:'r2',code:'R2-1',sizeLabel:'24 × 30 in'}];
  let release;
  const waiting=pending?new Promise(resolve=>{release=resolve;}):null;
  const changes=[];
  const window={addEventListener:(kind,fn)=>events.set(kind,fn),dispatchEvent(event){
      if(event.type==='sds-legend-change')changes.push(Array.from(event.detail.ids));
    },
    async SSSBuildSignZip(records,progress,ordered,settings,kind){
      builds.push({records,ordered,settings,kind});if(waiting)await waiting;if(buildError)throw Error('Verified source missing');
      progress(records.length,records.length);return new Blob(['verified fixture bytes']);
    }};
  class DownloadURL extends URL{
    static createObjectURL(blob){const url='blob:cart-'+(created.length+1);created.push({url,blob});return url;}
    static revokeObjectURL(url){revoked.push(url);}
  }
  const document={querySelector:()=>shell,querySelectorAll:()=>[],addEventListener(){},
    createElement:()=>new Node(),createDocumentFragment:()=>new Node()};
  const context=vm.createContext({window,document,URL:DownloadURL,Blob,Event,CustomEvent,location:{href:'https://streetdesignstudio.github.io/signs/'},
    localStorage:{getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,value)},
    fetch:async url=>{fetches.push(url);return {ok:true,json:async()=>catalog};}});
  vm.runInContext(source,context);
  return {nodes,save,dialog,events,created,revoked,builds,fetches,release,changes,cart:window.SSSSignCart,
    click:kind=>nodes[kind==='zip'?'data-cart-download':kind==='native-dwg'?'data-cart-dwg':'data-cart-pdf'].emit('click'),
    select(id){storage.set('sss-sign-legends-v2',JSON.stringify(groups(id)));events.get('storage')({key:'sss-sign-legends-v2'});}};
}

for(const [kind,filename] of [['zip','LADOT-SIGN-LEGEND.zip'],['native-dwg','LADOT-SIGN-LEGEND.dwg'],['pdf','SIGN-LEGEND-CHART.pdf']]){
  test(`one ${kind} click creates the file, attempts automatic saving and retains the completed link`,async()=>{
    const f=fixture();await f.click(kind);
    assert.equal(f.builds.length,1);assert.equal(f.builds[0].kind,kind);assert.equal(f.save.clicks,1);
    assert.equal(f.save.hidden,false);assert.equal(f.save.download,filename);assert.equal(f.save.href,f.created[0].url);
    assert.deepEqual(f.revoked,[]);assert.equal(f.dialog.attributes['aria-busy'],'false');
    assert.doesNotMatch(f.nodes['data-cart-download'].textContent,/click again/i);
  });
}

test('a blocked automatic save keeps a valid persistent fallback without another build',async()=>{
  const f=fixture({blocked:true});await f.click('zip');
  assert.equal(f.save.hidden,false);assert.match(f.nodes['data-cart-status'].textContent,/Use the Save link/);
  assert.doesNotMatch(f.nodes['data-cart-status'].textContent,/failed/i);assert.deepEqual(f.revoked,[]);
  f.save.blocked=false;await f.save.click();assert.equal(f.save.clicks,2);assert.equal(f.builds.length,1);
});

test('clicking the same export again saves the prepared bytes in that click without rebuilding or refetching',async()=>{
  const f=fixture();await f.click('native-dwg');await f.click('native-dwg');
  assert.equal(f.builds.length,1);assert.equal(f.fetches.length,1);assert.equal(f.created.length,1);assert.equal(f.save.clicks,2);
});

test('selection changes revoke the old link and the next click generates the new selection',async()=>{
  const f=fixture();await f.click('zip');const old=f.save.href;f.select('r2');
  assert.equal(f.save.hidden,true);assert.deepEqual(f.revoked,[old]);await f.click('zip');
  assert.equal(f.builds.length,2);assert.equal(f.builds[1].records[0].id,'r2');assert.notEqual(f.save.href,old);
});

test('a failed generation never exposes an invalid download and restores the idle state',async()=>{
  const f=fixture({buildError:true});await f.click('zip');
  assert.equal(f.created.length,0);assert.equal(f.save.hidden,true);assert.match(f.nodes['data-cart-status'].textContent,/Download failed/);
  assert.equal(f.dialog.attributes['aria-busy'],'false');
});

test('a selection changed during generation is rejected before any automatic save',async()=>{
  const f=fixture({pending:true});const work=f.click('zip');await Promise.resolve();await Promise.resolve();
  f.select('r2');f.release();await work;
  assert.equal(f.save.clicks,0);assert.equal(f.created.length,0);assert.match(f.nodes['data-cart-status'].textContent,/selection changed/);
});

test('catalog toggles publish manual IDs and preserve duplicate placements on imported sheets',async()=>{
  const f=fixture();
  assert.deepEqual(f.changes.at(-1),['r1']);
  await f.cart.importGroups([{sheetId:'S1',label:'SS-1',records:['r1']}],{open:false});
  f.cart.toggle('r2',true);
  f.cart.toggle('r2',true);
  assert.deepEqual(f.changes.at(-1),['r1','r2']);
  f.cart.toggle('r1',false);
  assert.deepEqual(f.changes.at(-1),['r2']);
  await f.click('native-dwg');
  const [manual,sheet]=f.builds[0].ordered;
  assert.equal(manual.label,'Sign legend');
  assert.equal(manual.records.length,1);
  assert.equal(manual.records[0].id,'r2');
  assert.equal(sheet.label,'SS-1');
  assert.equal(sheet.records[0].id,'r1');
  f.select('r1');
  assert.deepEqual(f.changes.at(-1),['r1']);
});

test('clearing and editing layout both invalidate a prepared export',async()=>{
  const f=fixture();
  await f.click('native-dwg');
  const rows=f.nodes['data-layout-rows'];
  rows.value='3';await rows.emit('input');
  assert.equal(f.save.hidden,true);
  await f.click('zip');
  assert.equal(f.builds[1].settings.rows,3);
  await f.nodes['data-cart-clear'].emit('click');
  assert.deepEqual(f.changes.at(-1),[]);
  assert.equal(f.save.hidden,true);
  assert.equal(f.cart.getGroups().length,0);
  assert.equal(f.revoked.length,2);
});
