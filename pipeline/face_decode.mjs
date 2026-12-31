// Independent LibreDWG decode, one process per batch.
import {readFileSync,writeFileSync} from 'node:fs';
const realFetch = globalThis.fetch;
globalThis.fetch = url => String(url).startsWith('file:')
  ? new Response(readFileSync(new URL(url))) : realFetch(url);
const {convertDrawing} = await import('../public/cad-codec/engine.js');
for (const name of process.argv.slice(2)) {
  const dxf = await convertDrawing(new Uint8Array(readFileSync(name+'.dwg')),false);
  writeFileSync(name+'.decoded.dxf', dxf);
}
