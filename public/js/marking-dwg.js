// Internal AC1032 output of the SDS compiler only. Relocate object and handle
// streams after native drawing links are added. No user files are parsed here.
const view=a=>new DataView(a.buffer,a.byteOffset,a.byteLength);
const get=(a,i)=>view(a).getUint32(i,true);
const put=(a,i,n)=>view(a).setUint32(i,n,true);
const join=parts=>{
  const data=new Uint8Array(parts.reduce((n,b)=>n+b.length,0));
  let i=0;
  for(const b of parts){data.set(b,i);i+=b.length}
  return data;
};
function check(valid){
  if(!valid)throw Error('Unexpected BlockLab drawing format');
}
let seed=1;
const mask=Uint8Array.from({length:256},()=>((seed=(Math.imul(214013,seed)+2531011)>>>0)>>>16)&255);
const inner=a=>a.map((v,i)=>v^mask[i]);
const ascii=a=>new TextDecoder().decode(a).split('\0')[0];

// DWG data pages use LZ back references. The page maps use the same encoding.
function unpack(data,size){
  check(size>0&&size<=0x400000);
  const page=new Uint8Array(size);
  let i=0,j=0;
  function extended(){
    let n=0;
    while(data[i]===0){n+=255;i++}
    return n+data[i++];
  }
  function copy(n){
    check(i+n<=data.length&&j+n<=size);
    page.set(data.subarray(i,i+n),j);i+=n;j+=n;
  }
  while(i<data.length&&j<size){
    const code=data[i++];
    if(code===17)break;
    if(code<16){copy(code?code+3:18+extended());continue}
    const short=code>=64,far=code<32;
    const n=short?(code>>4)-1:far?((code&7)||7+extended())+2:((code&31)||31+extended())+2;
    const low=short?code:data[i++];
    const distance=short?1+((low>>2)&3)+4*data[i++]:
      (far?16384+((code&8)<<11):1)+(low>>2)+64*data[i++];
    check(distance<=j&&j+n<=size);
    for(let end=j+n;j<end;j++)page[j]=page[j-distance];
    copy(low&3);
  }
  check(j===size);
  return page;
}
function decode(bytes){
  const base=bytes.slice(0,256),header=inner(base.subarray(128,236));
  check(ascii(base.slice(0,6))==='AC1032'&&ascii(header).startsWith('AcFssFcAJMB'));
  function system(pos){
    const start=pos+20;
    return unpack(bytes.subarray(start,start+get(bytes,pos+8)),get(bytes,pos+4));
  }
  const map=system(256+get(header,84)),pages=new Map();
  for(let i=0,at=256;i<map.length;i+=8){
    const id=get(map,i),n=get(map,i+4);
    check(id>0&&id<1000);
    pages.set(id,{at,n,id});
    at+=n;
  }
  const meta=system(pages.get(get(header,92)).at),sections=new Map();
  for(let i=0,p=20;i<get(meta,0);i++){
    const name=ascii(meta.subarray(p+32,p+96));
    const list=[];
    const section={p,list,size:get(meta,p),limit:get(meta,p+12),code:get(meta,p+20),name};
    sections.set(name,section);
    const count=get(meta,p+8);
    p+=96;
    for(let k=0;k<count;k++,p+=16){
      const page=pages.get(get(meta,p));
      Object.assign(page,{p,size:get(meta,p+4),offset:get(meta,p+8)});
      list.push(page);
    }
  }
  function read(name){
    const {size,limit,list,code}=sections.get(name);
    const result=new Uint8Array(size);
    for(const {at,offset,size:n} of list){
      const b=bytes.subarray(at+32,at+32+n);
      result.set((code===2?unpack(b,limit):b).subarray(0,size-offset),offset);
    }
    return result;
  }
  return {bytes,base,header,meta,map,pages,sections,read};
}

function offsets(data){
  const entries=[];
  let i=0;
  function delta(signed){
    let n=0,b,k=1;
    do{
      b=data[i++];
      n+=k*(b&(signed&&b<128?63:127));
      k*=128;
    }while(b>=128);
    return signed&&(b&64)?-n:n;
  }
  while(i<data.length){
    const end=i+view(data).getUint16(i);
    i+=2;
    if(end===i)break;
    let h=0,at=0;
    while(i<end)entries.push({id:h+=delta(false),at:at+=delta(true)});
    check(i===end);
    i+=2;
  }
  return entries;
}
function records(file){
  const data=file.read('AcDb:AcDbObjects');
  const items=offsets(file.read('AcDb:Handles')).sort((a,b)=>a.at-b.at);
  const records=new Map();
  for(const {id,at} of items){
    const n=view(data).getUint16(at,true);
    check(n>0&&n<32768);
    let pos=at+2;
    while(data[pos++]>=128){}
    records.set(id,data.slice(at,pos+n+2));
  }
  return {records,items,data};
}

function crc(bytes,wide=false){
  let n=wide?-1:0xc0c1;
  for(const b of bytes){
    n^=b;
    for(let j=0;j<8;j++)n=(n>>>1)^((n&1)?(wide?0xedb88320:0xa001):0);
  }
  return wide?~n:n;
}
function adler(bytes,init=0){
  let a=init&65535,b=init>>>16;
  for(const v of bytes){a=(a+v)%65521;b=(b+a)%65521}
  return a|(b<<16);
}
function handleTable(items){
  let chunk=[0,0],id=0,offset=0;
  const parts=[];
  function flush(){
    chunk[0]=chunk.length>>8;chunk[1]=chunk.length&255;
    const sum=crc(chunk);
    parts.push(Uint8Array.from([...chunk,sum>>8,sum&255]));
    chunk=[0,0];id=offset=0;
  }
  function append(delta,signed){
    let n=Math.abs(delta);
    while(n>=(signed?64:128)){chunk.push((n&127)|128);n>>>=7}
    chunk.push(n|(delta<0?64:0));
  }
  for(const e of items.sort((a,b)=>a.id-b.id)){
    if(chunk.length>2016)flush();
    append(e.id-id,false);append(e.at-offset,true);
    id=e.id;offset=e.at;
  }
  flush();flush();
  return join(parts);
}

// Emit one literal range and a zero run for the unused end of a data page.
function pack(data,limit=data.length){
  function ext(n){
    const a=[];
    while(n>255){a.push(0);n-=255}
    return [...a,n];
  }
  check(limit>=data.length);
  if(data.length<=18){
    const padded=new Uint8Array(19);
    padded.set(data);
    return pack(padded,limit);
  }
  const fill=limit-data.length;
  const trailing=fill>34?1:fill;
  const head=new Uint8Array([0,...ext(data.length+trailing-18)]);
  const tail=fill>34?[32,...ext(fill-34),0,0]:[];
  return join([head,data,new Uint8Array(trailing),new Uint8Array([...tail,17,0,0])]);
}
function systemPage(id,raw){
  const head=new Uint8Array(20),body=pack(raw);
  put(head,0,id);put(head,4,raw.length);put(head,8,body.length);put(head,12,2);
  put(head,16,adler(body,adler(head)));
  return join([head,body]);
}
function align(page){return join([page,mask.subarray(0,(-page.length)&31)])}
function remask(head,pos){
  for(let i=0;i<32;i+=4)put(head,i,get(head,i)^0x4164536b^pos);
}
function rebuild(file,objects,table,added){
  const {header,base,bytes,sections,pages}=file;
  let {map,meta}=file;
  const changes=new Map();
  // A dense fixed-count crossing can cross the 0x7400-byte page boundary
  // when the hatch pointers are added. Give it another page before the maps.
  const objectsSection=sections.get('AcDb:AcDbObjects');
  if(objects.length>objectsSection.list.length*objectsSection.limit){
    const {list,limit,p}=objectsSection;
    const prev=list.at(-1),id=get(header,92),offset=list.length*limit;
    const insert=prev.p+16;
    check(id===pages.size-1&&get(header,80)===id+1);
    for(const s of sections.values())if(s.p>=insert){
      s.p+=16;
      for(const page of s.list)page.p+=16;
    }
    meta=join([meta.slice(0,insert),new Uint8Array(16),meta.slice(insert)]);
    put(meta,p+8,list.length+1);put(meta,insert,id);put(meta,insert+8,offset);
    const page={id,at:prev.at,offset,p:insert};
    list.push(page);
    pages.delete(id+1);
    pages.set(id,page);
    map=join([map,new Uint8Array(8)]);
    put(map,map.length-8,id+2);
    for(const field of [40,64,80,92,96])put(header,field,get(header,field)+1);
  }
  const replacements=[['AcDb:AcDbObjects',objects],['AcDb:Handles',table]];
  if(added){
    const stats=file.read('AcDb:ObjFreeSpace');
    put(stats,8,get(stats,8)+added);
    replacements.push(['AcDb:ObjFreeSpace',stats]);
  }
  for(const [name,raw] of replacements){
    const {p,list,limit,code}=sections.get(name);
    check(code===2&&list.length===Math.ceil(raw.length/limit));
    put(meta,p,raw.length);
    for(const page of list){
      const packed=pack(raw.subarray(page.offset,page.offset+limit),limit);
      put(meta,page.p+4,packed.length);
      changes.set(page.id,packed);
    }
  }
  const chunks=[base];
  let at=256;
  for(const page of pages.values()){
    if(page.id>=get(header,92))break;
    const head=bytes.slice(page.at,page.at+32);
    remask(head,page.at);
    const packed=changes.get(page.id);
    let body;
    if(packed){
      body=align(packed);
      put(head,8,packed.length);put(head,12,body.length+32);put(head,16,page.offset);
      put(head,24,0);put(head,28,adler(packed));
      put(head,24,adler(head,adler(packed)));
    }else body=bytes.subarray(page.at+32,page.at+page.n);
    remask(head,at);
    chunks.push(head,body);
    put(map,(page.id-1)*8+4,32+body.length);
    at+=32+body.length;
  }
  const description=align(systemPage(0x4163003b,meta));
  chunks.push(description);
  put(map,(get(header,92)-1)*8+4,description.length);
  at+=description.length;
  put(map,map.length-4,(systemPage(0x41630e3b,map).length+31)&~31);
  const directory=systemPage(0x41630e3b,map);
  chunks.push(directory);
  put(header,84,at-256);
  put(header,44,at-256+get(map,map.length-4));
  put(header,52,at+directory.length);
  put(header,104,0);put(header,104,crc(header,true));
  const coded=inner(header);
  base.set(coded,128);
  chunks.push(coded);
  return join(chunks);
}

// Re-index all handles after a boundary association changes record sizes.
export function editDrawing(bytes,edit){
  const file=decode(bytes);
  const {records:byId,items,data}=records(file);
  const preamble=data.slice(0,items[0].at);
  let total=preamble.length;
  for(const item of items){
    check(item.at===total);
    total+=byId.get(item.id).length;
  }
  check(total===data.length);
  const before=byId.size;
  edit(byId);
  if(byId.size!==before){
    const old=new Set(items.map(e=>e.id));
    for(const id of byId.keys())if(!old.has(id))items.push({id});
  }
  const parts=[preamble];
  let pos=preamble.length;
  for(const item of items){
    const b=byId.get(item.id);
    item.at=pos;
    parts.push(b);
    pos+=b.length;
  }
  return rebuild(file,join(parts),handleTable(items),byId.size-before);
}
