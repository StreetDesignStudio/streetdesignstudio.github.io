// Check the block cart's tool palette writer (public/js/palette-pack.js) without a browser:
// well-formed palette files, stable ids, sources in the typed folder, dynamic blocks from their
// original drawing, pictures named as the tools expect, and folder validation.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../public/js/palette-pack.js', import.meta.url), 'utf8');
const load = () => { const self = {}; vm.runInNewContext(source, {self, crypto, TextEncoder}); return self.SSSPalettePack; };
const pack = load();

function wellFormed(xml) {             // tags balance; enough for generated XML with no comments or CDATA
  const stack = [];
  for (const [, close, name, selfClose] of xml.matchAll(/<(\/?)([A-Za-z][\w.-]*)[^>]*?(\/?)>/g)) {
    if (selfClose) continue;
    if (close) assert.equal(stack.pop(), name, 'unbalanced </' + name + '>');
    else stack.push(name);
  }
  assert.equal(stack.length, 0, 'unclosed ' + stack.join(','));
  assert.doesNotMatch(xml.replace(/&(amp|lt|gt|quot);/g, ''), /&/);
}

const list = [
  {name: 'SN-R1-1', label: 'R1-1', group: 'Signs', layer: 'P-SIGN', scale: 1 / 12, description: 'Stop & go <test>'},
  {name: 'PM-ARROW-DYN', label: 'PM-ARROW-DYN', group: 'Arrows', layer: 'P-PMARK', scale: 1, dynamic: true,
   file: 'markings/cad/PM-ARROW-DYN.dwg', description: 'Lane arrow'},
  {name: 'CT-A24A-BIKE', label: 'CT-A24A-BIKE', group: 'Arrows', layer: 'P-PMARK', scale: 1},
];
const files = {}, png = new Uint8Array([137, 80, 78, 71]);
const images = {'SN-R1-1': png, 'PM-ARROW-DYN': png};
const out = await pack.add(files, list, {stem: 'MY-LIB', folder: '\\\\server\\cad & co\\MY-LIB\\', title: 'My library', images});
const text = name => new TextDecoder().decode(files['TOOL-PALETTES/' + name]);
for (const name of ['AcTpCatalog.atc', 'Palettes/MY-LIB.atc', 'MY-LIB-GROUP.xpg']) wellFormed(text(name));
const palette = text('Palettes/MY-LIB.atc');
assert.equal(out.folder, '\\\\server\\cad & co\\MY-LIB');
assert.match(palette, /<SourceFile>\\\\server\\cad &amp; co\\MY-LIB\\MY-LIB\.dwg<\/SourceFile>/);
assert.match(palette, /<SourceFile>\\\\server\\cad &amp; co\\MY-LIB\\individual\\markings\\cad\\PM-ARROW-DYN\.dwg<\/SourceFile>/);
assert.match(palette, /<Description>Stop &amp; go &lt;test&gt;<\/Description>/);
assert.match(palette, /<Scale>0\.083333<\/Scale>/);
assert.equal((palette.match(/<ToolType>1<\/ToolType>/g) || []).length, 3);
assert.equal((palette.match(/<ToolType>3<\/ToolType>/g) || []).length, 2);     // a label per group
assert.equal((palette.match(/<BlockTypeEx>1<\/BlockTypeEx>/g) || []).length, 1);
assert.match(palette, /<PromptRotation>0<\/PromptRotation>/);                     // signs insert upright
assert.ok(files['TOOL-PALETTES/Palettes/Images/SN-R1-1.png'] && files['TOOL-PALETTES/Palettes/Images/PM-ARROW-DYN.png']);
const again = {};
await load().add(again, list, {stem: 'MY-LIB', folder: '\\\\server\\cad & co\\MY-LIB', title: 'My library', images});
assert.equal(new TextDecoder().decode(again['TOOL-PALETTES/Palettes/MY-LIB.atc']), palette);   // stable ids
assert.deepEqual(Array.from(out.missing), ['CT-A24A-BIKE']);
assert.match(out.text, /Tools without pictures: CT-A24A-BIKE/);
assert.match(palette, /<BlockName>CT-A24A-BIKE<\/BlockName>/);
assert.doesNotMatch(palette, /CT-A24A-BIKE\.png/);
for (const [, file] of palette.matchAll(/src="Images\\([^"]+)"/g)) assert.ok(files['TOOL-PALETTES/Palettes/Images/' + file]);
const retry = {};
const restored = await pack.add(retry, list, {stem:'MY-LIB', folder:'C:\\CAD', title:'My library', images:{...images,'CT-A24A-BIKE':png}});
assert.equal(restored.missing.length, 0);
assert.ok(retry['TOOL-PALETTES/Palettes/Images/CT-A24A-BIKE.png']);
const ids = xml => xml.match(/<ItemID idValue="[^"]+"/g);
assert.deepEqual(ids(new TextDecoder().decode(retry['TOOL-PALETTES/Palettes/MY-LIB.atc'])), ids(palette));
const collisions = {}, other = new Uint8Array([1,2,3]);
await pack.add(collisions, ['A B','A_B'].map(name => ({...list[0], name})), {
  stem:'PAIR', folder:'C:\\CAD', images:{'A B':png, 'A_B':other}
});
assert.equal(collisions['TOOL-PALETTES/Palettes/Images/A_B.png'], png);
assert.equal(collisions['TOOL-PALETTES/Palettes/Images/A_B-2.png'], other);
assert.match(new TextDecoder().decode(collisions['TOOL-PALETTES/Palettes/PAIR.atc']), /src="Images\\A_B-2.png"/);
for (const bad of ['', 'CAD\\LIB', 'C:\\CAD\\LI|B', '/home/cad'])
  await assert.rejects(pack.add({}, list, {stem: 'X', folder: bad}), /Windows path/);
assert.equal(pack.folderOk('c:/CAD/LIB/'), 'c:\\CAD\\LIB');
const worker = fs.readFileSync(new URL('../public/js/block-library-worker.js', import.meta.url), 'utf8');
assert.match(worker, /'palette-pack\.js(?:\?v=[0-9a-f]{12})?'/);
console.log('palette pack: 3 tools, 2 groups, well-formed, stable ids, folder checks: PASS');

const publishedIndex = JSON.parse(fs.readFileSync(new URL('../public/data/cad-block-entities/index.json', import.meta.url)));
for (const code of ['CT-ES1A-AB', 'CT-A24A-TYPE-I-10FT', 'PM-ARROW-SET-DYN']) {
  const row = publishedIndex[code];
  const original = fs.readFileSync(new URL('../public/downloads/' + row.file, import.meta.url));
  assert.equal(row.originalSha, Buffer.from(await crypto.subtle.digest('SHA-256', original)).toString('hex'));
  assert.notEqual(row.originalSha, row.sha256, code + ' must not reuse its compressed geometry checksum');
}
console.log('ordinary original checksums: signal, static marking and dynamic marking differ from browser geometry: PASS');

// The catalog can mix root-hosted and sharded originals. Two rows can share
// a MUTCD code but must generate separate definitions and separate tools.
const mockDwg = new TextEncoder().encode('AC1015-test');
const sha = Buffer.from(await crypto.subtle.digest('SHA-256', mockDwg)).toString('hex');
const mockGeometry = new TextEncoder().encode('0\nCIRCLE\n');
const geometrySha = Buffer.from(await crypto.subtle.digest('SHA-256', mockGeometry)).toString('hex');
const variants = ['R3-12', 'R3-12-HIST-FP'].map((blockName, i) => ({
  blockName, id: 'face-' + i, code: 'R3-12', file: 'individual/' + blockName + '.dwg',
  downloadUrl: (i ? '/streetdesign-media-2' : '') + '/downloads/sign-blocks/individual/' + blockName + '.dwg',
  sha256: sha
}));
const ordinary = {bounds:[0,0,1,1], file:'signals/cad/TEST.dwg', group:'Signals', layer:'E-SYMBOL',
  name:'Test signal', originalSha:sha, sha256:geometrySha, units:'ft'};
const calls = [];
const scope = {
  importScripts() {}, self: {location: {href: 'https://sds.test/js/block-library-worker.js'}},
  crypto, TextEncoder, TextDecoder, URL, fflate: {gunzipSync: v => v},
  fetch: async ({pathname}) => {
    calls.push(pathname);
    if (pathname.endsWith('/sign-block-options.json')) return Response.json(variants);
    if (pathname.endsWith('/cad-block-entities/index.json')) return Response.json({TEST:ordinary});
    if (pathname.endsWith('/cad-sign-entities/index.json')) return Response.json({'face-0': {}, 'face-1': {}});
    if (pathname.endsWith('/cad-block-entities/TEST.dxf.gz')) return new Response(mockGeometry);
    if (pathname === '/downloads/signals/cad/TEST.dwg') return new Response('', {status: 404});
    return new Response(mockDwg);
  },
};
vm.runInNewContext(worker, scope);
const blocks = await scope.blocks(variants.map(({id}) => ({kind: 'sign', id})), {});
// The palette inserts each original DWG by its catalog name. A synthetic SN-
// prefix would identify a definition that does not exist in those files.
assert.deepEqual(Array.from(blocks, b => b.name), ['R3-12', 'R3-12-HIST-FP']);
assert.deepEqual(Array.from(blocks, b => [b.label, b.file, b.original, b.originalSha]),
  variants.map(r => [r.blockName, 'sign-blocks/' + r.file, true, r.sha256]));
assert.equal(new Set(Array.from(blocks, b => b.file)).size, 2);
for (const block of blocks) await scope.originalDrawing(block);
assert.deepEqual(calls.slice(-2), variants.map(r => r.downloadUrl));
await assert.rejects(scope.originalDrawing({...blocks[0], originalSha: '0'.repeat(64)}), /drawing changed/);
await assert.rejects(scope.originalDrawing({...blocks[1], downloadUrl: 'https://other.test' + variants[1].downloadUrl}), /Invalid drawing URL/);
const [catalogBlock] = await scope.blocks([{kind:'block', code:'TEST'}], {});
assert.equal(catalogBlock.originalSha, sha);
assert.notEqual(catalogBlock.originalSha, ordinary.sha256);
await scope.originalDrawing(catalogBlock);
assert.deepEqual(calls.slice(-2), ['/downloads/signals/cad/TEST.dwg', '/streetdesign-media-2/downloads/signals/cad/TEST.dwg']);
await assert.rejects(scope.originalDrawing({...catalogBlock, originalSha:'0'.repeat(64)}), /drawing changed/);
const beforeInvalid = calls.length;
await assert.rejects(scope.originalDrawing({...catalogBlock, originalSha:undefined}), /invalid original drawing checksum/i);
await assert.rejects(scope.originalDrawing({...blocks[0], originalSha:'not-a-sha'}), /invalid original drawing checksum/i);
assert.equal(calls.length, beforeInvalid, 'invalid checksums must fail before an original fetch');
ordinary.originalSha = undefined;
const beforePack = calls.length;
await assert.rejects(scope.build({items:[{kind:'block', code:'TEST'}], options:{}}), /invalid original drawing checksum/i);
assert.ok(!calls.slice(beforePack).some(path => path.endsWith('/cad-library/template.dxf.in')),
  'missing checksum must fail before drawing composition and packing');
ordinary.originalSha = sha;
console.log('cart worker: distinct variants, local + published originals, ordinary + sign checksum checks: PASS');

// Exercise the drawer label helpers with a source alias and a selection from another page.
const cart = fs.readFileSync(new URL('../public/js/block-cart.js', import.meta.url), 'utf8');
let imageConstructed = 0;
const collision = {
  base:'', Image:class { constructor() { imageConstructed++; throw Error('picture decode started'); } },
  meta:async () => ({'PAIR':{preview:'a.svg'}, 'pair':{preview:'b.svg'}}),
  document:{createElement() { throw Error('canvas started'); }}
};
vm.runInNewContext(cart.slice(cart.indexOf('async function pictures'), cart.indexOf('// ---- block editor')), collision);
await assert.rejects(collision.pictures([{kind:'block',code:'PAIR'}, {kind:'block',code:'pair'}]), /Two selections use block name pair/i);
assert.equal(imageConstructed, 0, 'name collision must fail before picture decode and download');
console.log('cart pictures: case-insensitive duplicate block names fail before decode/download: PASS');

const attrs = {}, preview = {setAttribute(k, value) { attrs.preview = value; }};
const row = {querySelector(selector) {
  if (selector.endsWith('.cad-preview')) return preview;
  return {textContent: {'cad-code':'END-WORK-ZONE','cad-name':'End work zone','cad-spec':''}[selector.split('.').pop()]};
}};
const selection = {dataset:{cartSelect:'fp-signs-block-14235'}, closest: () => row,
  setAttribute(k, value) { attrs.selection = value; }};
let fetches = 0;
const labels = {
  document: {querySelectorAll: () => [selection]}, base: '', el: (_, {text}) => ({textContent:text}),
  fetch: async () => ++fetches === 1 ? new Response('', {status:503}) :
    Response.json([{id:'other', code:'41-0335 & 41-0336', blockName:'W8-5-WITH-PLAQUE', name:'Slippery When Wet'}])
};
vm.runInNewContext(cart.slice(cart.indexOf('const signLabels'), cart.indexOf('async function meta()')), labels);
assert.equal(labels.signEntry(selection.dataset.cartSelect, 0).textContent, 'END-WORK-ZONE · End work zone');
assert.equal(attrs.selection, 'Select END-WORK-ZONE · End work zone');
assert.equal(attrs.preview, 'Open geometry preview for END-WORK-ZONE · End work zone');
assert.equal(fetches, 0);
const failed = labels.signEntry('other', 0);
await new Promise(setImmediate);
assert.match(failed.textContent, /retry loading labels/);
const recovered = labels.signEntry('other', 0), absent = labels.signEntry('fp-signs-missing', 1);
await new Promise(setImmediate);
assert.equal(recovered.textContent, 'W8-5-WITH-PLAQUE · Slippery When Wet');
assert.equal(absent.textContent, 'Sign drawing 2 unavailable. Check your sign legend.');
assert.equal(fetches, 2);
console.log('sign labels: published row, linked preview, catalog retry and unavailable record: PASS');
