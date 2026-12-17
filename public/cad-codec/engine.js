// SPDX-License-Identifier: GPL-3.0-or-later
import WASI from './vendor/wasi.js';
import {File, OpenFile, PreopenDirectory} from './vendor/fs_mem.js';

// LibreDWG emits DXF in many small fd_write calls. Grow capacity geometrically
// on append but keep the file's visible length exact for WASI seek/read/stat.
// Writes after a seek and all non-output descriptors retain vendor semantics.
class DxfOutput extends OpenFile {
  fd_write(data) {
    const file=this.file, old=file.data;
    if (!file.readonly && this.file_pos===file.size && data.byteLength) {
      const end=old.byteLength+data.byteLength;
      let buffer=old.buffer;
      if (old.byteOffset || end>buffer.byteLength) {
        const next=new Uint8Array(Math.max(end,8192,old.byteLength*2));
        next.set(old);
        buffer=next.buffer;
      }
      file.data=new Uint8Array(buffer,0,end);
    }
    return super.fd_write(data);
  }
}

class DxfDirectory extends PreopenDirectory {
  path_open(flags,path,...args) {
    const result=super.path_open(flags,path,...args);
    if (path==='output' && result.fd_obj instanceof OpenFile) {
      const fd=new DxfOutput(result.fd_obj.file);
      fd.file_pos=result.fd_obj.file_pos;
      result.fd_obj=fd;
    }
    return result;
  }
}

let compiledModule;

async function loadModule() {
  const response = await fetch(new URL('./libredwg.wasm.gz', import.meta.url));
  if (!response.ok) throw new Error('The drawing converter could not be loaded (' + response.status + ').');
  let bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  }
  return WebAssembly.compile(bytes);
}

export async function convertDrawing(bytes, encode) {
  compiledModule ??= loadModule().catch(error => {
    compiledModule = undefined;
    throw error;
  });
  const mod = await compiledModule;
  const Directory = encode ? PreopenDirectory : DxfDirectory;
  const dir = new Directory('.', new Map([['input', new File(bytes, {readonly:true})]]));
  const wasi = new WASI([], [], [
    new OpenFile(new File([])), new OpenFile(new File([])), new OpenFile(new File([])), dir
  ]);
  const instance = await WebAssembly.instantiate(mod, {wasi_snapshot_preview1:wasi.wasiImport});
  wasi.initialize(instance);
  const status = instance.exports.convert(encode ? 1 : 0);
  const result = dir.dir.contents.get('output')?.data;
  if (status || !result?.length) throw new Error('Drawing conversion failed (LibreDWG code ' + status + ').');
  if (encode && String.fromCharCode(...result.subarray(0, 6)) !== 'AC1015') {
    throw new Error('The converter returned an unexpected DWG format.');
  }
  return result.byteLength===result.buffer.byteLength ? result : result.slice();
}
