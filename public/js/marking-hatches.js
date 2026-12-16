// Link rectangular HATCH and LWPOLYLINE pairs emitted by the AC1032 compiler.
// The compiler outputs a single closed polyline path per crossing panel. Its
// vertices must agree with the explicit boundary before adding either pointer.
const check=ok=>{if(!ok)throw Error('Unexpected crossing hatch or boundary in the DWG.')};
const byte=n=>n.toString(2).padStart(8,'0');
function crc16(data){
  let crc=0xc0c1;
  for(const b of data){
    crc^=b;
    for(let k=0;k<8;k++)crc=(crc>>>1)^((crc&1)?0xa001:0);
  }
  return crc;
}
function type(record){
  let i=record[1]&128?4:2;
  while(record[i]&128)i++;
  return (record[i+1]<<2)|(record[i+2]>>>6);
}
// BlockLab's native writer places all entities on layer 0. Keep the
// editable paint edges and the hatches there. Only the guide and panel
// boundaries go on this off, unfrozen, nonplot layer.
const constructionLayer=15;
function addConstructionLayer(records){
  // The writer reserves handles 1..16 for control records and layer 0.
  // 0x0F is unused in these documents and already below HANDSEED.
  const control=records.get(2),zero=records.get(16);
  check(!records.has(constructionLayer)&&control&&zero&&type(control)===50&&type(zero)===51);
  const bits=r=>Array.from(r.subarray(3,-2),byte).join('');
  const word=n=>byte(n&255)+byte(n>>>8);
  const table=bits(control),layer=bits(zero);
  const first=table.length-control[2],handles=layer.length-zero[2];
  // One LAYER table entry, with a soft owner pointer to layer 0.
  check(first===43&&table.slice(32,43)==='01'+byte(1)+'0');
  check(table.slice(first,first+24)===byte(64)+byte(33)+byte(16));
  const updated=table.slice(0,34)+byte(2)+table.slice(42,first+24)+byte(33)+byte(constructionLayer)+table.slice(first+24);
  records.set(2,encode(updated,control[2]+16));

  // Preserve the layer's material, linetype and plot style handles. Replace
  // the handle, the two display flags and the UTF-16 name stream only.
  const name='SDS-HATCH-BOUNDARY';
  const label='01'+byte(name.length)+Array.from(name,c=>word(c.charCodeAt(0))).join('');
  check(handles===139&&layer.slice(18,26)===byte(16));
  check(layer.slice(34,52)==='00'+word(0x3f0));
  check(layer.slice(96,handles)==='01'+byte(1)+word(48)+word(26)+'1');
  const body=layer.slice(0,18)+byte(constructionLayer)+layer.slice(26,36)+word(0x3e2)+
    layer.slice(52,96)+label+word(label.length)+'1'+layer.slice(handles);
  records.set(constructionLayer,encode(body,zero[2]));
}

function encode(bits,handleBits){
  const n=bits.length/8;
  check(Number.isInteger(n)&&n<32768&&handleBits<128);
  const out=new Uint8Array(n+5);
  out.set([n&255,n>>>8,handleBits]);
  for(let j=0;j<n;j++)out[3+j]=parseInt(bits.slice(j*8,j*8+8),2);
  const crc=crc16(out.subarray(0,-2));
  out.set([crc&255,crc>>>8],n+3);
  return out;
}

function hiddenLayer(bits,offset){
  check(bits.slice(offset,offset+16)===byte(0x51)+byte(16));
  return bits.slice(0,offset+8)+byte(constructionLayer)+bits.slice(offset+16);
}

function parse(record,id,hatch){
  // These entities only require one modular short and a one-byte handle size.
  const size=record[0]+256*record[1],handleBits=record[2];
  check(size<0x8000&&handleBits<128&&size+5===record.length);
  const bits=Array.from(record.subarray(3,-2),byte).join('');
  const handles=bits.length-handleBits;
  let i=10;
  const take=n=>{check(i+n<=bits.length);i+=n;return parseInt(bits.slice(i-n,i),2)};
  const compact=(bytes=2)=>{
    const code=take(2);
    if(code!==0)return code===1?take(8):code===2?0:256;
    let n=0;
    for(let j=0;j<bytes;j++)n+=take(8)*256**j;
    return n;
  };
  const skipFloat=()=>{if(take(2)===0)i+=64};
  const handle=()=>{const length=take(8)&15;check(length<=6);return length?take(8*length):0};
  check(handle()===id);
  for(let n=compact();n;n=compact()){handle();i+=8*n} // extended data
  check(take(3)===0); // no graphic, explicit block owner
  const reactors=i;
  check(take(2)===2); // BL zero
  i+=2; // extension dictionary and DS flags
  const color=compact();
  if((color&0xc000)===0x8000)compact(4);
  if(color&0x2000)compact(4);
  skipFloat(); // linetype scale
  i+=17; // linetype/material flags, shadow, plot style and visual styles
  const invisible=compact();
  i+=8; // lineweight
  const vertices=[];
  const coords=(delta=false)=>{
    for(let j=0;j<2;j++){
      const v=delta?vertices[vertices.length-2].slice():new Uint8Array(8);
      const mode=delta?take(2):3;
      const order=[[],[0,1,2,3],[4,5,0,1,2,3],[0,1,2,3,4,5,6,7]][mode];
      for(const k of order)v[k]=take(8);
      vertices.push(v);
    }
  };
  let assoc,count=reactors;
  if(hatch){
    check(!compact(4)&&!compact(4)); // no gradient
    skipFloat();skipFloat();
    check(!compact(4));
    skipFloat();
    check(!compact(4));
    for(let j=0;j<4;j++)skipFloat(); // elevation and extrusion
    i++; // solid flag
    assoc=i;
    check(take(1)===0&&compact(4)===1&&compact(4)===3); // one external polyline
    check(take(2)===1&&compact(4)===4); // closed and no bulges
    for(let j=0;j<4;j++)coords();
    count=i;
    check(take(2)===2); // no existing boundary references
  }else if(type(record)===77){
    check(compact()===0x200&&compact(4)===4); // closed lightweight polyline
    for(let j=0;j<4;j++)coords(j!==0);
  }
  check(i<handles);
  i=handles;
  const owner=handle(),afterOwner=i;
  // Only the width guide is a LINE. It has no reactor or hatch to attach.
  if(type(record)===19)return encode(hiddenLayer(bits,afterOwner),handleBits);
  // Reactor pointers follow owner. A hatch's sources follow the layer handle.
  if(hatch){handle();check(bits.length-i<8)}
  const pointer=hatch?i:afterOwner;
  return {owner,invisible,vertices,link(other,hidden=false){
    let ref='';
    while(other){ref=byte(other%256)+ref;other=Math.floor(other/256)}
    ref=byte(0x40+ref.length/8)+ref; // absolute soft pointer
    // Both zero counts are compressed BLs. Changing 0 to 1 adds eight bits.
    let s=hatch?bits.slice(0,assoc)+'1'+bits.slice(assoc+1):bits;
    if(hidden){
      check(!hatch);
      s=hiddenLayer(s,afterOwner);
    }
    s=s.slice(0,count)+'0100000001'+s.slice(count+2,pointer)+ref+s.slice(pointer);
    return encode(s,handleBits+ref.length);
  }};
}
export function linkHatches(records,selected,hidden=false){
  if(hidden)addConstructionLayer(records);
  let count=0,index=0;
  for(const [id,record] of records){
    if(hidden&&type(record)===19){
      records.set(id,parse(record,id,false));
      continue;
    }
    if(type(record)!==78)continue;
    if(!selected[index++])continue;
    const next=records.get(id+1);
    check(next&&type(next)===77);
    const hatch=parse(record,id,true),line=parse(next,id+1,false);
    check(hatch.owner===line.owner&&hatch.invisible===line.invisible);
    check(hatch.vertices.every((value,k)=>value.every((b,j)=>b===line.vertices[k][j])));
    records.set(id,hatch.link(id+1));
    records.set(id+1,line.link(id,hidden));
    count++;
  }
  return count;
}
