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
  // The active paper layout is in ENTITIES. Other layout records live
  // inside reserved *Paper_SpaceN blocks, never inside ordinary INSERTs.
  const spaces=new Map(),owners=new Map(),layouts=new Map(),seen=new Set();
  const texts=new Map(),links=new Map();
  let block='',depth=0,inLayout=false,acad=false,inColumns=false,linkedColumns=0;
  const primary='*PAPER_SPACE';
  const flush=()=>{
    if(!fields)return;
    const name=fields.get(2),id=fields.get(5),owner=fields.get(330);
    if(kind==='SECTION')section=name;
    else if(kind==='ENDSEC'){section='';block=''}
    else if(kind==='EOF')complete=true;
    else if(section==='TABLES'){
      if(kind==='LAYER'&&name)layers.add(name);
      if(kind==='BLOCK_RECORD'&&/^\*PAPER_SPACE\d*$/i.test(name)){
        const key=name.toUpperCase();
        if(id)owners.set(id,key);
        spaces.set(key,{layout:fields.get(340),count:0});
      }else if(kind==='BLOCK_RECORD'&&name&&!name.startsWith('*')){
        const code=fields.get(70);
        blocks.push([name,code===undefined?null:Number(code)]);
      }
    }else if(section==='OBJECTS'&&kind==='LAYOUT'&&id&&fields.get(1)){
      layouts.set(id,{name:fields.get(1),order:Number(fields.get(71))||0});
    }else if(section==='BLOCKS'&&kind==='BLOCK'){
      const key=name?.toUpperCase();
      block=owners.get(owner)||(!owner&&spaces.has(key)?key:'');
    }else if(section==='BLOCKS'&&kind==='ENDBLK'){
      block='';
    }else if((section==='ENTITIES'||(section==='BLOCKS'&&block))&&
             !['SEQEND','VERTEX','ATTRIB'].includes(kind)){
      if(id&&seen.has(id))return;
      if(id)seen.add(id);
      const space=block||owners.get(owner)||(fields.get(67)==='1'?primary:'');
      const layer=fields.get(8)||'0';
      if(kind==='MTEXT'&&id)texts.set(id,{space,layer});
      if(space){
        if(!spaces.has(space))spaces.set(space,{count:0});
        spaces.get(space).count++;paper++;return;
      }
      model++;
      used.set(layer,(used.get(layer)||0)+1);
      types.set(kind,(types.get(kind)||0)+1);
    }
  };
  let variable='';
  for(let i=0;i+1<lines.length;i+=2){
    const key=Number(lines[i]),v=lines[i+1].trim();
    if(key===0){
      flush();kind=v;fields=new Map();variable='';depth=0;inLayout=false;acad=false;inColumns=false;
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
      if(!fields)continue;
      // Ignore reactor handles when reading the owning block record.
      if(key===102){if(v.startsWith('{'))depth++;else if(v==='}'&&depth)depth--;continue}
      if(depth)continue;
      if([5,330,340].includes(key)&&!fields.has(key))fields.set(key,v.toUpperCase());
      if([2,8,67,70].includes(key)&&!fields.has(key))fields.set(key,v);
      if(kind==='LAYOUT'){
        if(key===100)inLayout=v==='AcDbLayout';
        if(inLayout&&(key===1||key===71))fields.set(key,v);
      }else if(kind==='MTEXT'){
        if(key===1001){acad=v==='ACAD';inColumns=false}
        if(key===1000)inColumns=acad&&v==='ACAD_MTEXT_COLUMNS_BEGIN';
        if(key===1005&&inColumns&&v)links.set(v.toUpperCase(),fields.get(5));
      }
    }
  }
  flush();
  // Older MTEXT may store continuation columns as separate records.
  // Collapse only explicit links to another MTEXT in the same layout.
  const decrement=(map,k)=>map.get(k)===1?map.delete(k):map.set(k,map.get(k)-1);
  for(const [child,parent] of links){
    const part=texts.get(child);
    if(!part||links.has(parent)||texts.get(parent)?.space!==part.space)continue;
    linkedColumns++;
    if(part.space){spaces.get(part.space).count--;paper--}
    else{model--;decrement(types,'MTEXT');decrement(used,part.layer)}
  }
  const sheets=Array.from(spaces,([key,s])=>({
    name:layouts.get(s.layout)?.name||key,order:layouts.get(s.layout)?.order||0,count:s.count
  })).sort((a,b)=>a.order-b.order).map(s=>[s.name,s.count]);
  if(!complete||!layers.size||!(model+paper))throw Error('Incomplete drawing');
  const sortCounts=m=>[...m].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]));
  const missing=references.filter(h=>!handles.has(h)).length;
  return {units,missing,base:base.length===3&&Array.from(base).every(Number.isFinite)?base:null,
    layerCount:layers.size,active:sortCounts(used),blocks,types:sortCounts(types),paper,model,sheets,linkedColumns};
}

self.onmessage=async({data:{file,hash,expectedUnits,expectedBase}})=>{
  try{
    const b=new Uint8Array(await file.arrayBuffer());
    const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',b));
    if(Array.from(digest,x=>x.toString(16).padStart(2,'0')).join('')!==hash){
      self.postMessage({error:'File changed. Select the indexed DWG again.'});return;
    }
    self.postMessage({preview:embeddedPNG(b)||null,original:new Blob([b])});
    const {convertDrawing}=await import('../cad-codec/engine.js?v=08132697327d');
    const dxf=await convertDrawing(b,false);
    const report=inventory(dxf);
    if(expectedUnits!==undefined&&report.units!==expectedUnits){
      self.postMessage({error:'Decoded units differ from the indexed header. Check the original in AutoCAD.'});return;
    }
    if(expectedBase!==undefined&&(!report.base||expectedBase.length!==3||
       !report.base.every((v,i)=>Math.abs(v-expectedBase[i])<=1e-9))){
      self.postMessage({error:'Decoded base differs from the indexed insertion point. Check the original in AutoCAD.'});return;
    }
    self.postMessage({report,dxf:new Blob([dxf],{type:'application/dxf'})});
  }catch{
    self.postMessage({error:'Could not inspect this drawing. Check connectivity or open the original in AutoCAD.'});
  }
};
