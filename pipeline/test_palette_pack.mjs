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
const out = await pack.add(files, list, {stem: 'MY-LIB', folder: '\\\\server\\cad & co\\MY-LIB\\', title: 'My library',
  images: {'SN-R1-1': png, 'PM-ARROW-DYN': png}});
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
await load().add(again, list, {stem: 'MY-LIB', folder: '\\\\server\\cad & co\\MY-LIB', title: 'My library'});
assert.equal(new TextDecoder().decode(again['TOOL-PALETTES/Palettes/MY-LIB.atc']), palette);   // stable ids
for (const bad of ['', 'CAD\\LIB', 'C:\\CAD\\LI|B', '/home/cad'])
  await assert.rejects(pack.add({}, list, {stem: 'X', folder: bad}), /Windows path/);
assert.equal(pack.folderOk('c:/CAD/LIB/'), 'c:\\CAD\\LIB');
const worker = fs.readFileSync(new URL('../public/js/block-library-worker.js', import.meta.url), 'utf8');
assert.match(worker, /'palette-pack\.js'/);
console.log('palette pack: 3 tools, 2 groups, well-formed, stable ids, folder checks: PASS');

// The catalog can mix root-hosted and sharded originals. Two rows can share
// a MUTCD code but must generate separate definitions and separate tools.
const mockDwg = new TextEncoder().encode('AC1015-test');
const sha = Buffer.from(await crypto.subtle.digest('SHA-256', mockDwg)).toString('hex');
const variants = ['R3-12', 'R3-12-HIST-FP'].map((blockName, i) => ({
  blockName, id: 'face-' + i, code: 'R3-12', file: 'individual/' + blockName + '.dwg',
  downloadUrl: (i ? '/streetdesign-media-2' : '') + '/downloads/sign-blocks/individual/' + blockName + '.dwg',
  sha256: sha
}));
const calls = [];
const scope = {
  importScripts() {}, self: {location: {href: 'https://sds.test/js/block-library-worker.js'}},
  crypto, TextEncoder, TextDecoder, URL, fflate: {gunzipSync: v => v},
  fetch: async ({pathname}) => {
    calls.push(pathname);
    if (pathname.endsWith('/sign-block-options.json')) return Response.json(variants);
    if (pathname.endsWith('/index.json')) return Response.json({'face-0': {}, 'face-1': {}});
    if (pathname === '/downloads/signals/cad/TEST.dwg') return new Response('', {status: 404});
    return new Response(mockDwg);
  },
};
vm.runInNewContext(worker, scope);
const blocks = await scope.blocks(variants.map(({id}) => ({kind: 'sign', id})), {});
assert.deepEqual(Array.from(blocks, b => b.name), ['SN-R3-12', 'SN-R3-12-HIST-FP']);
for (const block of blocks) await scope.originalDrawing(block);
assert.deepEqual(calls.slice(-2), variants.map(r => r.downloadUrl));
await assert.rejects(scope.originalDrawing({...blocks[0], originalSha: '0'.repeat(64)}), /drawing changed/);
await assert.rejects(scope.originalDrawing({...blocks[1], downloadUrl: 'https://other.test' + variants[1].downloadUrl}), /Invalid drawing URL/);
await scope.originalDrawing({file: 'signals/cad/TEST.dwg'});
assert.deepEqual(calls.slice(-2), ['/downloads/signals/cad/TEST.dwg', '/streetdesign-media-2/downloads/signals/cad/TEST.dwg']);
console.log('cart worker: distinct variants, local + published originals, checksum and URL checks: PASS');
