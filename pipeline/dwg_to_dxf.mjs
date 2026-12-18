// Decode a DWG to DXF with the site's LibreDWG codec (public/cad-codec).
//   node pipeline/dwg_to_dxf.mjs in.dwg out.dxf
import {readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath, pathToFileURL} from 'node:url';
const codec = new URL('../public/cad-codec/engine.js', import.meta.url);
const original = globalThis.fetch;
// The codec loads its wasm with fetch; serve file: URLs from disk.
globalThis.fetch = async url => {
  const target = new URL(url);
  if (target.protocol === 'file:') return new Response(readFileSync(fileURLToPath(target)));
  return original(url);
};
const {convertDrawing} = await import(codec.href);
const [input, output] = process.argv.slice(2);
if (!input || !output) throw Error('usage: node pipeline/dwg_to_dxf.mjs in.dwg out.dxf');
const dxf = await convertDrawing(new Uint8Array(readFileSync(input)), false);
writeFileSync(output, dxf);
console.log(output, dxf.length);
