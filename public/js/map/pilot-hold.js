import {TEMPLATE,MODEL_HANDLE,LAYER_TABLE_HANDLE,PLOTSTYLE_HANDLE} from './cad-template.js';
/* The historical LA proof of concept is a separate canvas with its own exports.
 * Apply the road-surface hold before indexing, drawing or building transfer objects. */
const allowed=new Set(['curb','sidewalk','curb_ramp','curb_color','mutcd_sign','signpost','traffic_signal_pole',
  'mast_arm','traffic_signal_head','traffic_signal_cabinet','pedestrian_signal_equipment','streetlight',
  'utility_pole','fire_hydrant']);
import {screens} from './pilot-screen.js?v=20261214c';
async function verify(slug,file,bytes){
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
  const screen=screens[slug];
  if(!screen||hash!==screen.files[file])throw Error('Changed pilot archive. Review the new edition before use.');
  return screen;
}
export async function pilotData(slug,name,bytes){
  const screen=await verify(slug,name,bytes);
  const collection=JSON.parse(new TextDecoder().decode(bytes));
  if(name==='qa-report.json')return collection;
  if(collection?.type!=='FeatureCollection'||!Array.isArray(collection.features))throw Error('Missing pilot inventory');
  const raw=name==='raw-observations.geojson';
  // Raw ramp points lack a stable one-to-one correspondence to the screened drawings.
  const features=collection.features.filter(({properties:p})=>allowed.has(p?.asset_type)&&
    p.normalized?.cad_layer!=='E-STRP'&&!(raw&&p.asset_type==='curb_ramp')&&!Object.hasOwn(screen.issues,p.id));
  if(!raw&&screen.count!==features.length)throw Error('Pilot selection mismatch');
  return {...collection,feature_count:features.length,features};
}

export async function pilotDrawing(slug,bytes){
  const screen=await verify(slug,'existing-conditions.dxf',bytes);
  const held=new Set();
  for(const [start,length] of screen.ranges)for(let i=0;i<length;i++)held.add(start+i);
  return pilotEntities(new TextDecoder().decode(bytes),held);
}

// The original pilot streams omit subclass tags and model-space ownership.
// Wrap the original entity groups in SDS's R2000 template for both export paths.
export function pilotEntities(text,held=new Set()){
  const rows=text.split('\n'),entities=[],layers=new Map();
  let ordinal=0,inModel=false,seq=0x100,minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
  const handle=()=>(seq++).toString(16).toUpperCase();
  const pairs=(...xs)=>xs.join('\n')+'\n';
  const classes={LWPOLYLINE:'AcDbPolyline',CIRCLE:'AcDbCircle',TEXT:'AcDbText'};
  for(let start=0;start<rows.length-1;){
    if(rows[start]!=='0')throw Error('Unexpected DXF record');
    const tag=rows[start+1];
    let end=start+2;
    while(end<rows.length-1&&rows[end]!=='0')end+=2;
    if(tag==='ENDSEC')inModel=false;
    if(tag==='LAYER'){
      const name=rows[start+3];
      if(name!=='0'&&name!=='E-STRP')layers.set(name,rows[start+7]);
    }
    if(inModel){
      const layer=rows[start+3];
      const color=rows[start+4]==='6'?start+6:start+4;
      if(!Object.hasOwn(classes,tag)||rows[start+2]!=='8'||rows[color]!=='62')
        throw Error('Unclassified pilot entity');
      const rejected=held.has(ordinal++);
      if(!rejected&&layer!=='E-STRP'){
        if(!layers.has(layer))throw Error('Missing pilot layer');
        const header=pairs(0,tag,5,handle(),330,MODEL_HANDLE,100,'AcDbEntity',...rows.slice(start+2,color+2),100,classes[tag]);
        for(let i=color+2;i<end;i+=2){
          const value=Number(rows[i+1]);
          if(rows[i]==='10'){minX=Math.min(minX,value);maxX=Math.max(maxX,value);}
          if(rows[i]==='20'){minY=Math.min(minY,value);maxY=Math.max(maxY,value);}
          if(rows[i]==='8')throw Error('Ambiguous entity layer');
        }
        entities.push(header+rows.slice(color+2,end).join('\n')+'\n'+(tag==='TEXT'?pairs(100,'AcDbText'):''));
      }
    }
    if(tag==='SECTION'&&rows[start+3]==='ENTITIES')inModel=true;
    start=end;
  }
  if(inModel||!entities.length||![minX,minY,maxX,maxY].every(Number.isFinite))throw Error('No eligible drawing');
  const tags=[...layers].map(([name,aci])=>pairs(0,'LAYER',5,handle(),330,LAYER_TABLE_HANDLE,
    100,'AcDbSymbolTableRecord',100,'AcDbLayerTableRecord',2,name,70,0,62,aci,6,'Continuous',370,-3,390,PLOTSTYLE_HANDLE)).join('');
  // Use the pilot's 6:4 display ratio for the two dashed sidewalk references.
  const extra=pairs(0,'LTYPE',5,handle(),330,2,100,'AcDbSymbolTableRecord',100,'AcDbLinetypeTableRecord',
    2,'DASHED',70,0,3,'Sidewalk reference',72,65,73,2,40,1,49,0.6,74,0,49,-0.4,74,0);
  const template=TEMPLATE.replace(/(0\nTABLE\n2\nLTYPE\n[\s\S]*?\n70\n)3(\n[\s\S]*?)(0\nENDTAB\n)/,
    (_,table,records,end)=>table+'4'+records+extra+end);
  if(template===TEMPLATE)throw Error('Missing linetype table');
  const fields={MINX:minX,MINY:minY,MAXX:maxX,MAXY:maxY,ZERO:0,UNITCODE:21,MEASUREMENT:0,NEXT:handle(),
    LAYERCOUNT:layers.size+2,CENTERX:(minX+maxX)/2,CENTERY:(minY+maxY)/2,VHEIGHT:Math.max(1,maxY-minY,(maxX-minX)/1.34)*1.08,
    LAYERS:tags,ENTITIES:entities.join('')};
  return pairs(999,'SDS pilot draft, EPSG:2229 US survey feet. Pavement withheld.')+
    template.replace(/@([A-Z]+)@(\n?)/g,(_,key,nl)=>{
      if(!Object.hasOwn(fields,key))throw Error('Incompatible template');
      return String(fields[key])+(['LAYERS','ENTITIES'].includes(key)?'':nl);
    });
}
