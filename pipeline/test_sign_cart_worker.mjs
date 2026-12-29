// Exercise the shipped worker/bridge without a browser or a nested worker.
// Default: deterministic fetch fixtures. --live <output-dir>: published sign
// catalog/artwork and original DWGs, with the local repaired worker unchanged.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const workerFile = path.join(root, 'public/js/sign-cart-worker.js');
const origin = 'https://streetdesignstudio.github.io';
const liveAt = process.argv.indexOf('--live');
const output = liveAt < 0 ? null : path.resolve(process.argv[liveAt + 1]);
const nativeFetch = globalThis.fetch;
const digest = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
// engine.js loads its WASM relative to import.meta.url. Browser fetch supports
// its normal https: URL; Node needs only this file: adapter for the same bytes.
globalThis.fetch = async (url, options) => String(url).startsWith('file:') ?
  new Response(fs.readFileSync(fileURLToPath(url))) : nativeFetch(url, options);

const source = fs.readFileSync(workerFile, 'utf8');
const fixtureBytes = Buffer.from('AC1015verified-original-drawing');
const fixture = {id:'fixture-stop', code:'R1-1', blockName:'R1-1',
  file:'individual/regulatory/R1-1.dwg', bytes:fixtureBytes.length, sha256:digest(fixtureBytes)};
const fragment = zlib.gzipSync(Buffer.from('0\nCIRCLE\n100\nAcDbEntity\n8\n0\n100\nAcDbCircle\n10\n0\n20\n0\n30\n0\n40\n15\n'));
const index = {records:{[fixture.id]:{name:fixture.blockName,bounds:[-15,-15,15,15],sha256:digest(fragment)}}};
const requests = [];
let drawingMode = 'shard';
async function fixtureFetch(url) {
  const u = new URL(url);
  requests.push(u.href);
  if (u.pathname === '/js/sign-companion-holds.json') return new Response(fs.readFileSync(path.join(root,'public/js/sign-companion-holds.json')));
  if (u.pathname === '/data/cad-sign-entities/index.json') return Response.json(index);
  if (u.pathname === '/data/cad-sign-entities/'+fixture.id+'.dxf.gz') return new Response(fragment);
  if (u.pathname === '/cad-legend/template.dxf.in') return new Response(fs.readFileSync(path.join(root,'public/cad-legend/template.dxf.in')));
  if (u.pathname.includes('/downloads/sign-blocks/')) {
    if (drawingMode === 'corrupt') return new Response(Buffer.from('AC1015bad-content'));
    if (drawingMode === 'unavailable') return new Response('',{status:503});
    if (drawingMode === 'local' || u.pathname.startsWith('/streetdesign-media-2/')) return new Response(fixtureBytes);
    return new Response('',{status:404});
  }
  throw Error('Unexpected test fetch: '+u.href);
}

function worker(fetcher) {
  const messages = [];
  const context = vm.createContext({URL,Uint8Array,ArrayBuffer,TextEncoder,TextDecoder,Blob,Response,
    AbortSignal,crypto:crypto.webcrypto,console,fetch:fetcher});
  context.self = context;
  context.location = new URL(origin+'/js/sign-cart-worker.js?v=20261202-cart-2');
  context.postMessage = message => messages.push(message);
  context.importScripts = (...names) => names.forEach(name => {
    let filename = path.join(root,'public',new URL(name,context.location).pathname);
    if (!fs.existsSync(filename) && filename.endsWith('/vendor/atlas/fflate.js')) {
      // Full builds generate the vendor copy; focused builds retain it in the
      // restored artifact. Both can run this regression test without fetching.
      filename = [path.join(root,'dist/vendor/atlas/fflate.js'),path.join(root,'node_modules/fflate/umd/index.js')]
        .find(candidate=>fs.existsSync(candidate)) || filename;
    }
    vm.runInContext(fs.readFileSync(filename,'utf8'), context, {filename});
  });
  vm.runInContext(source, context, {filename:workerFile,
    importModuleDynamically:vm.constants.USE_MAIN_CONTEXT_DEFAULT_LOADER});
  return {context,async run(kind,records,groups) {
    messages.length = 0;
    const selected = structuredClone(records);
    const sheets = groups || [{label:'SIGN LEGEND',ids:selected.map(r=>r.id)}];
    await context.onmessage({data:{kind,records:selected,sheets,layout:{columns:2,rows:14}}});
    const result = messages.at(-1);
    if (result?.error) throw Error(result.error);
    assert.ok(result?.buffer?.byteLength, 'worker must return a nonempty download');
    return new Uint8Array(result.buffer);
  }};
}

async function deterministicChecks() {
  const storage = JSON.parse(fs.readFileSync(path.join(root,'data/reference/storage.json')));
  assert.ok(storage.shards['streetdesign-media-2'].includes('downloads/'), 'fallback must match published storage configuration');
  let w = worker(fixtureFetch);
  const zip = await w.run('zip',[fixture]);
  const entries = w.context.fflate.unzipSync(zip);
  assert.deepEqual(Object.keys(entries).sort(), ['LADOT-SIGN-LEGENDS.dwg','LADOT-SIGN-LEGENDS.dxf',fixture.file].sort());
  assert.equal(digest(entries[fixture.file]),fixture.sha256);
  assert.equal(new TextDecoder().decode(entries['LADOT-SIGN-LEGENDS.dwg'].subarray(0,6)),'AC1015');
  assert.ok(requests.includes(origin+'/downloads/sign-blocks/'+fixture.file));
  assert.ok(requests.includes(origin+'/streetdesign-media-2/downloads/sign-blocks/'+fixture.file));

  requests.length = 0;
  w = worker(fixtureFetch);
  await w.run('zip',[{...fixture,downloadUrl:'/streetdesign-media-2/downloads/sign-blocks/'+fixture.file}]);
  assert.ok(!requests.some(u=>u === origin+'/downloads/sign-blocks/'+fixture.file), 'explicit catalog URL must survive to fetch');

  requests.length = 0;
  w = worker(fixtureFetch);
  const native = await w.run('native-dwg',[fixture]);
  assert.equal(new TextDecoder().decode(native.subarray(0,6)),'AC1015');
  assert.ok(!requests.some(u=>u.includes('/downloads/')), 'native legend does not depend on individual-file downloads');
  assert.equal(new TextDecoder().decode((await w.run('pdf',[fixture])).subarray(0,5)),'%PDF-');

  drawingMode = 'local';
  requests.length = 0;
  w = worker(fixtureFetch);
  assert.equal(new TextDecoder().decode((await w.run('dwg',[fixture])).subarray(0,2)),'PK', 'legacy dwg callers still receive ZIP');
  assert.ok(!requests.some(u=>u.includes('/streetdesign-media-2/')), 'local builds use their existing local drawings');

  drawingMode = 'corrupt';
  requests.length = 0;
  await assert.rejects(worker(fixtureFetch).run('zip',[fixture]),/has changed/);
  assert.ok(!requests.some(u=>u.includes('/streetdesign-media-2/')), 'content mismatch must never use a fallback');
  drawingMode = 'unavailable';
  await assert.rejects(worker(fixtureFetch).run('zip',[fixture]),/503/);
  await assert.rejects(worker(fixtureFetch).run('zip',[{...fixture,downloadUrl:'https://example.com/downloads/sign-blocks/'+fixture.file}]),/invalid download URL/);
  await assert.rejects(worker(fixtureFetch).run('zip',[fixture],[{label:'EMPTY',ids:[]}]),/missing from its sheet/);

  // Test the public bridge, including the field that used to be stripped.
  const created = [];
  class FakeWorker {
    constructor(url) { this.url = url; created.push(this); }
    postMessage(data) { this.data = data; queueMicrotask(()=>this.onmessage({data:{buffer:fixtureBytes.buffer.slice(fixtureBytes.byteOffset,fixtureBytes.byteOffset+fixtureBytes.length)}})); }
    terminate() { this.terminated = true; }
  }
  const bridge = vm.createContext({window:{},document:{currentScript:{src:origin+'/js/sign-cart-zip.js'}},URL,Blob,
    Worker:FakeWorker,setTimeout,clearTimeout});
  vm.runInContext(fs.readFileSync(path.join(root,'public/js/sign-cart-zip.js'),'utf8'),bridge);
  const record = {...fixture,downloadUrl:'/streetdesign-media-2/downloads/sign-blocks/'+fixture.file};
  for (const [kind,mime] of [['native-dwg','application/acad'],['zip','application/zip'],['dwg','application/zip'],['pdf','application/pdf']]) {
    const result = await bridge.window.SSSBuildSignZip([record],null,null,{},kind);
    assert.equal(result.type,mime);
    assert.equal(created.at(-1).data.records[0].downloadUrl,record.downloadUrl);
    assert.ok(created.at(-1).url.searchParams.get('v'));
    assert.equal(created.at(-1).terminated,true);
  }
  console.log('PASS sign cart worker: published/local paths, explicit URLs, native DWG, ZIP compatibility, PDF, integrity failures and bridge metadata');
}

await deterministicChecks();
if (output) {
  fs.mkdirSync(output,{recursive:true});
  const catalog = await (await nativeFetch(origin+'/data/sign-block-options.json')).json();
  const ids = ['official-r1-1','3346-signs-1-13-10980d1','shs-w20(ca)'];
  const records = ids.map(id=>{const r=catalog.find(row=>row.id===id);assert.ok(r,id);return r;});
  const w = worker(nativeFetch);
  for (const [kind,extension] of [['native-dwg','dwg'],['zip','zip'],['pdf','pdf']]) {
    const bytes = await w.run(kind,records);
    fs.writeFileSync(path.join(output,'LADOT-SIGN-LEGENDS.'+extension),bytes);
    console.log(`LIVE ${kind}: ${bytes.length} bytes, SHA256 ${digest(bytes)}`);
  }
  fs.writeFileSync(path.join(output,'selection.json'),JSON.stringify({records,sheets:[{label:'SIGN LEGEND',ids}]},null,2)+'\n');
}
