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
