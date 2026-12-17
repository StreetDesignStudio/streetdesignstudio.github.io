import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {OpenFile,PreopenDirectory,File} from '../public/cad-codec/vendor/fs_mem.js';
// Exercise the private adapter without expanding the converter's public API.
const src=readFileSync(new URL('../public/cad-codec/engine.js',import.meta.url),'utf8');
const adapter=src.slice(src.indexOf('class DxfOutput'),src.indexOf('let compiledModule'));
const {DxfOutput,DxfDirectory}=runInNewContext(adapter+'\n({DxfOutput,DxfDirectory})',
  {OpenFile,PreopenDirectory,Uint8Array});
import {OFLAGS_TRUNC,OFLAGS_CREAT,OFLAGS_EXCL,FDFLAGS_APPEND,WHENCE_SET,WHENCE_END} from '../public/cad-codec/vendor/wasi_defs.js';
const create=(dir,flags=OFLAGS_CREAT,fd=0,name='output')=>dir.path_open(0,name,flags,0n,0n,fd);
const dir=new DxfDirectory('.',new Map());
const out=create(dir).fd_obj;
assert.ok(out instanceof DxfOutput);
assert.ok(!(create(dir,OFLAGS_CREAT,0,'scratch').fd_obj instanceof DxfOutput));
assert.ok(create(dir,OFLAGS_CREAT|OFLAGS_EXCL).ret);
const ref=new OpenFile(new File([]));
function compare(method,...args){
 assert.deepEqual(out[method](...args),ref[method](...args));
 assert.equal(out.file.size,ref.file.size);
 assert.equal(out.file_pos,ref.file_pos);
 assert.deepEqual(out.file.data,ref.file.data);
}
let allocations=0;
for(let i=0;i<256;i++){
 const old=out.file.data.buffer;
 compare('fd_write',new Uint8Array(511).fill(i));
 if(out.file.data.buffer!==old)allocations++;
}
assert.ok(allocations<=6);
compare('fd_seek',-20n,WHENCE_END);
compare('fd_read',100);
compare('fd_seek',5n,WHENCE_SET);
compare('fd_write',Uint8Array.of(5,8,6));
compare('fd_seek',12n,WHENCE_END);
compare('fd_write',Uint8Array.of(42));
compare('fd_filestat_set_size',52n);
compare('fd_pwrite',Uint8Array.of(33),56n);
compare('fd_seek',0n,WHENCE_END);
compare('fd_write',new Uint8Array(1));
assert.equal(create(dir,0,FDFLAGS_APPEND).fd_obj.file_pos,ref.file.size);
assert.equal(create(dir,OFLAGS_TRUNC).fd_obj.file.size,0n);
const ro=new DxfOutput(new File([1,2,3],{readonly:true}));
ro.fd_seek(0n,WHENCE_END);
assert.ok(ro.fd_write(Uint8Array.of(7)).ret);assert.equal(ro.file.size,3n);
console.log('PASS',allocations,'growth allocations for 256 appends, EOF reads, seeks, overwrites, sparse writes, truncate, append, readonly and non-output fallback');
