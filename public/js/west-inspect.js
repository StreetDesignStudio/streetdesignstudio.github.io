// On-demand module worker. Only an original file whose digest matches the
// selected record may enter the existing SDS decoder. Never fetch agency files.
function embeddedPNG(b){
  if(b.length<32)return;
  const view=new DataView(b.buffer,b.byteOffset,b.byteLength);
  const u32=i=>view.getUint32(i,true),p=u32(13);
  const sentinel=[31,37,109,7,212,54,40,40,157,87,202,63,157,68,16,43];
  if(p+21>b.length||!sentinel.every((v,i)=>b[p+i]===v))return;
  const end=p+20+u32(p+16),count=b[p+20],start=p+21+9*count;
  if(start>end||end>b.length)return;
  for(let i=p+21;i<start;i+=9){
    if(b[i]!==6)continue;
    const off=u32(i+1),n=u32(i+5);
    if(off<start||n<33||n>4000000||off+n>end)continue;
    if(view.getUint32(off)!==0x89504e47||view.getUint32(off+4)!==0x0d0a1a0a||
      view.getUint32(off+12)!==0x49484452)continue;
    const w=view.getUint32(off+16),h=view.getUint32(off+20);
    if(w&&h&&w<=4096&&h<=4096)return new Blob([b.subarray(off,off+n)],{type:'image/png'});
  }
}

// Parse the code/value stream without flattening blocks or applying units.
// Counts refer to top-level DXF records, not to rendered or visible objects.
function inventory(bytes){
  if(bytes.length>64000000)throw Error('Output too large');
  const lines=new TextDecoder().decode(bytes).split(/\r?\n/);
  // Flag dictionary references missing from the conversion. Do not rewrite
  // proprietary objects or remap handles. The source DWG stays byte-exact.
  const handles=new Set(),references=[];
  const layers=new Set(),blocks=[],types=new Map(),used=new Map(),base=[];
  let units=null,section='',kind='',fields,complete=false,paper=0,model=0;
  const flush=()=>{
    if(!fields)return;
    const name=fields.get(2);
    if(kind==='SECTION')section=name;
    else if(kind==='ENDSEC')section='';
    else if(kind==='EOF')complete=true;
    else if(section==='TABLES'){
      if(kind==='LAYER'&&name)layers.add(name);
      if(kind==='BLOCK_RECORD'&&name&&!name.startsWith('*')){
        const code=fields.get(70);
        blocks.push([name,code===undefined?null:Number(code)]);
      }
    }else if(section==='ENTITIES'&&!['SEQEND','VERTEX','ATTRIB'].includes(kind)){
      if(fields.get(67)==='1'){paper++;return}
      model++;
      const layer=fields.get(8)||'0';
      used.set(layer,(used.get(layer)||0)+1);
      types.set(kind,(types.get(kind)||0)+1);
    }
  };
  let variable='';
  for(let i=0;i+1<lines.length;i+=2){
    const key=Number(lines[i]),v=lines[i+1].trim();
    if(key===0){
      flush();kind=v;fields=new Map();variable='';
    }else if(kind==='SECTION'&&key===2&&v==='HEADER'){
      fields.set(key,v);section=v;
    }else if(section==='HEADER'){
      if(key===9)variable=v;
      else if(variable==='$INSUNITS'&&key===70&&/^\d+$/.test(v))units=Number(v);
      else if(variable==='$INSBASE'&&[10,20,30].includes(key))base[key/10-1]=Number(v);
    }else{
      if((key===5||key===105)&&v)handles.add(v.toUpperCase());
      if(section==='OBJECTS'&&['DICTIONARY','ACDBDICTIONARYWDFLT'].includes(kind)&&
         (key===350||key===360)&&Number(lines[i-2])===3)references.push(v.toUpperCase());
      if(fields&&[2,8,67,70].includes(key)&&!fields.has(key))fields.set(key,v);
    }
  }
  flush();
  if(!complete||!layers.size||!(model+paper))throw Error('Incomplete drawing');
  const sortCounts=m=>[...m].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]));
  const missing=references.filter(h=>!handles.has(h)).length;
  return {units,missing,base:base.length===3&&Array.from(base).every(Number.isFinite)?base:null,
    layerCount:layers.size,active:sortCounts(used),blocks,types:sortCounts(types),paper,model};
}

self.onmessage=async({data:{file,hash,expectedUnits}})=>{
  try{
    const b=new Uint8Array(await file.arrayBuffer());
    const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',b));
    if(Array.from(digest,x=>x.toString(16).padStart(2,'0')).join('')!==hash){
      self.postMessage({error:'File changed. Select the indexed DWG again.'});return;
    }
    self.postMessage({preview:embeddedPNG(b)||null,original:new Blob([b])});
    const {convertDrawing}=await import('../cad-codec/engine.js');
    const dxf=await convertDrawing(b,false);
    const report=inventory(dxf);
    if(expectedUnits!==undefined&&report.units!==expectedUnits){
      self.postMessage({error:'Decoded units differ from the indexed header. Check the original in AutoCAD.'});return;
    }
    self.postMessage({report,dxf:new Blob([dxf],{type:'application/dxf'})});
  }catch{
    self.postMessage({error:'Could not inspect this drawing. Check connectivity or open the original in AutoCAD.'});
  }
};
