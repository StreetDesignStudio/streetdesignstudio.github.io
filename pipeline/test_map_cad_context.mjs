import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import * as fflate from 'fflate';
import {readCADContextJSON,requestCADContext} from '../public/js/map/municipal.js';
import {createMunicipalLayers} from '../public/js/map/municipal-layers.js';

const allowance=maxBytes=>({maxBytes,transferBytes:0,decodedBytes:0});
const response=value=>new Response(JSON.stringify(value));

test('context JSON charges a shared allowance, including unknown-length responses',async()=>{
  const budget=allowance(13),fetcher=async()=>response({v:1});
  assert.deepEqual(await readCADContextJSON('https://example.test/a',budget,{fetcher}),{v:1});
  assert.equal(budget.transferBytes,7);assert.equal(budget.decodedBytes,7);
  await assert.rejects(readCADContextJSON('https://example.test/b',budget,{fetcher}),/64 MiB/);
});

test('context JSON rejects oversized announced bodies before consuming them',async()=>{
  let canceled=false;
  const fetcher=async()=>new Response(new ReadableStream({cancel(){canceled=true;}}),{headers:{'content-length':'30'}});
  await assert.rejects(readCADContextJSON('https://example.test/a',allowance(20),{fetcher}),/64 MiB/);
  assert.equal(canceled,true);
});

test('context JSON refuses unavailable and canceled sources',async()=>{
  await assert.rejects(readCADContextJSON('https://example.test/a',allowance(100),{fetcher:async()=>new Response('',{status:503})}),/unavailable/);
  const controller=new AbortController();controller.abort();let requested=false;
  await assert.rejects(readCADContextJSON('https://example.test/a',allowance(100),{signal:controller.signal,fetcher:async()=>{requested=true;return response({});}}),{name:'AbortError'});
  assert.equal(requested,false);
});

test('canceling context acquisition terminates its own worker and rejects stale results',async()=>{
  const instances=[];
  class WorkerFixture{
    constructor(){instances.push(this);this.terminated=0;}
    postMessage(message){this.message=message;}
    terminate(){this.terminated++;}
  }
  const controller=new AbortController();
  const pending=requestCADContext('/js/atlas/worker.js',{maxBytes:100},{signal:controller.signal,WorkerClass:WorkerFixture});
  assert.equal(instances[0].message.method,'cadVisible');
  controller.abort();await assert.rejects(pending,{name:'AbortError'});
  assert.equal(instances[0].terminated,1);
  instances[0].onmessage({data:{id:1,value:{stops:[]}}});
  assert.equal(instances[0].terminated,1);
});

const polygon={type:'Polygon',coordinates:[[[0,0],[1,0],[1,1],[0,1],[0,0]]]};
const city={id:'city-1',kind:'city',name:'Example',county:'037',bbox:[0,0,1,1],center:[.5,.5]};
const county={id:'county-1',kind:'county',name:'Example',county:'037',bbox:[0,0,1,1],center:[.5,.5]};
const cityFeature={type:'Feature',properties:{id:city.id},geometry:polygon};
const countyFeature={type:'Feature',properties:{county:'037'},geometry:polygon};
const fc=features=>({type:'FeatureCollection',features});
function boundaryController(){
  const sources=new Map(),map={addSource:(id,data)=>sources.set(id,{...data,setData(){}}),addLayer(){},getSource:id=>sources.get(id),getLayer:()=>false,
    getZoom:()=>6,getBounds:()=>({contains:()=>false}),on(){},off(){}};
  return createMunicipalLayers({map,maplibre:{},places:[city,county],counties:[county],outline:fc([]),overview:fc([cityFeature]),land:fc([]),
    boundaries:async()=>{throw Error('Export must use its bounded loader');},allowed:()=>true,onIssue(){}});
}

test('boundary export refetches a failed overview and requires all selected counties and cities',async()=>{
  const controller=boundaryController(),box=[.1,.1,.9,.9];
  const loaders={loadBoundaries:async()=>fc([cityFeature]),loadOutline:async()=>fc([countyFeature])};
  const features=await controller.exportBoundaries(box,loaders);
  assert.equal(features.length,2);
  await assert.rejects(controller.exportBoundaries(box,{...loaders,loadOutline:async()=>fc([])}),/county boundary/);
  await assert.rejects(controller.exportBoundaries(box,{...loaders,loadBoundaries:async()=>fc([])}),/municipality is missing/);
  await assert.rejects(controller.exportBoundaries(box,{...loaders,loadOutline:async()=>fc([{...countyFeature,properties:{county:'059'}}])}),/county is missing/);
});

async function workerContext(fetcher){
  let sequence=0;const requests=new Map();
  const context={URL,AbortController,setTimeout,clearTimeout,TextDecoder,Uint8Array,fflate,fetch:fetcher,importScripts(){},
    self:{location:{href:'https://example.test/js/atlas/worker.js'},postMessage(data){const p=requests.get(data.id);requests.delete(data.id);data.error?p.reject(Error(data.error)):p.resolve(data.value);}}};
  vm.createContext(context);vm.runInContext(await readFile(new URL('../public/js/atlas/worker.js',import.meta.url),'utf8'),context);
  return {context,call(method,params){return new Promise((resolve,reject)=>{const id=++sequence;requests.set(id,{resolve,reject});context.self.onmessage({data:{id,method,params}});});}};
}

test('CAD worker rejects missing county network metadata instead of returning a partial overlay',async()=>{
  const {call}=await workerContext(async()=>response({countyLayers:{},ownershipTiles:[]}));
  await assert.rejects(call('cadVisible',{bounds:[-118.3,34,-118.29,34.01],counties:['037'],stops:true,maxBytes:1000}),/required county network is missing/);
});

test('CAD worker charges compressed source bytes and bounds decompressed bytes',async()=>{
  const json=JSON.stringify({countyLayers:{},ownershipTiles:[],padding:'x'.repeat(4000)});
  const compressed=fflate.gzipSync(new TextEncoder().encode(json));
  const {call}=await workerContext(async()=>new Response(compressed));
  const result=await call('cadVisible',{bounds:[-118.3,34,-118.29,34.01],counties:[],stops:false,maxBytes:1000,maxDecodedBytes:10000});
  assert.equal(result.transferBytes,compressed.length);assert.equal(result.decodedBytes,json.length);
  const oversized=await workerContext(async()=>new Response(compressed));
  await assert.rejects(oversized.call('cadVisible',{bounds:[-118.3,34,-118.29,34.01],counties:[],stops:false,maxBytes:1000,maxDecodedBytes:100}),/decoded context data/);
});
