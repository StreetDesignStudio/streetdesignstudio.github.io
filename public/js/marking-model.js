// A custom drawing is separate from the byte-verified library DWG.
import {dimensions,addCrossingControls,associate} from './marking-crossing.js?v=pitch1';
import {engine,compile} from './marking-engine.js';
const edge='LINE WIDTH (IN)';
const hatch='HATCH PATTERN';
const angle='HATCH ANGLE';
const patterns=['AUTO','SOLID','ANSI31','ANSI32','ANSI37','DOTS','LINE'];
const arrayKey=e=>e._source_id||e.id;
// AutoCAD uses a literal offset per array. Each spacing gets its own seed
// and array, selected with the style. Only the selected array is active.
export function bikeSpacings(values){
  const primary=values['DASH SPACING (FT)'];
  const extra=(values.otherSpacings??'').trim();
  const choices=new Set([primary]);
  for(const value of extra?extra.split(','):[]){
    const n=Number(value);
    if(!/^\s*(?:\d+(?:\.\d{1,4})?|\.\d{1,4})\s*$/.test(value)||n<=values['DASH WIDTH (FT)']||n>40)
      throw Error('Use comma-separated spacings above the dash length and up to 40 ft.');
    choices.add(n);
  }
  if(choices.size>8)throw Error('Include up to 8 different spacings per DWG.');
  return [...choices];
}
export function model(data,row){
  const api=engine(data);
  const spec=structuredClone(data.blocks.find(b=>data.native_meta[b.name]?.export_stem===row.name));
  const vis=spec.parameters.find(p=>p.type==='visibility');
  const array=spec.actions.find(a=>a.type==='array'&&a.spacing_param);
  const pitch=spec.parameters.find(p=>p.name===array?.spacing_param);
  const bike=spec.name==='DYNBLK-BIKE-XING';
  const walk=spec.name==='DYNBLK-XWALK-STD';
  const chev=spec.name==='DYNBLK-CHEV-ARR';
  if(walk||chev){
    const targets=walk?['lad_bot','lad_top','std_bot','std_top']:['edge_top','edge_bot'];
    spec.parameters.push({name:edge,type:'linear',min:0,max:36,value:walk?12:6,no_grip:true});
    spec.actions.unshift({type:'set_width',targets,parameter:edge,unit_scale:1/12});
  }
  const byName=k=>spec.parameters.find(p=>p.name===k);
  // Match the DWG grip range when evaluating width edits, including widths
  // beyond the original BlockLab inspector's 10-foot preview limit.
  if(bike)Object.assign(byName('LANE WIDTH (FT)'),{min:0.01,max:null,allowed_values:[],increment:0});
  if(byName(edge))Object.assign(byName(edge),{min:0,max:36});
  if(pitch)Object.assign(pitch,{min:1,max:40});
  if(byName(hatch)){
    byName(hatch).options=patterns;
    if(!byName(angle)){
      spec.parameters.push({type:'rotation',name:angle,value:45,no_grip:true,min:0,max:180});
      spec.actions.find(a=>a.type==='hatch_props').angle_param=angle;
    }
  }
  const defaults=api.defaultState(spec);
  if(bike)defaults.otherSpacings='4, 5, 6, 8';
  const evaluate=values=>{
    let result=api.evaluateBlock(spec,values);
    // Shortening a continuous crossing must also leave the hidden dashed
    // variants usable. A spacing input isn't available in this view.
    if((bike||walk)&&!result.active_params.has(pitch.name)){
      const length=result.state[array.parameter];
      if(result.state[pitch.name]>length)
        result=api.evaluateBlock(spec,{...values,[pitch.name]:length});
    }
    // The outer faces of ladder/parallel edges define the overall crossing width.
    if(walk){
      if(result.state[edge]/6>=result.state['CW WIDTH (FT)'])
        throw Error('Increase the crosswalk width or reduce the edge line width to leave room for the bars.');
      const offset=(result.state[edge]/12-1)/2;
      for(const e of result.entities){
        const id=arrayKey(e);
        if(id==='lad_bar') {e.points[0][1]+=offset;e.points[1][1]-=offset}
        if(/^(lad|std)_(top|bot)$/.test(id))
          for(const pt of e.points)pt[1]+=id.endsWith('top')?-offset:offset;
      }
    }
    if(bike||walk||chev){
      const gap=result.state[array.spacing_param];
      const width=result.state[bike?'DASH WIDTH (FT)':'BAR WIDTH (FT)'];
      if(gap<=width)throw Error('Center spacing must exceed the width of each '+(bike?'dash.':'bar.'));
      if((bike&&gap+width>2*result.state['XING LENGTH (FT)'])||(walk&&gap>result.state['CW LENGTH (FT)']))
        throw Error('Shorten the spacing or increase the crossing length to fit a full marking.');
    }
    if(!result.entities.length)throw Error('No markings fit. Increase the length or reduce the spacing.');
    // Native column arrays keep their seed and add the next occurrence at
    // each full pitch. A partial final cell can fit paint but has no copy.
    if(bike){
      const count=Math.max(1,Math.floor(result.state[array.parameter]/result.state[pitch.name]+1e-9));
      result.entities=result.entities.filter(e=>!e._source_id||Number(e.id.split('__arr_')[1])<count);
    }
    const items=array?result.entities.filter(e=>array.targets.includes(arrayKey(e))):[];
    result.count=new Set(items.map(e=>e.id.split('__arr_')[1]||'0')).size;
    return result;
  };
  const result={row,spec,defaults,evaluate,vis,array,pitch,api};
  result.crossing=dimensions(result);
  result.calming=spec.name==='DYNBLK-YLD-CALM';
  return result;
}

const rnd=x=>Math.round(x*1e6)/1e6;
const pt=p=>p.map(rnd);
const xyz=p=>[...pt(p),0];
function entity(e,id,api){
  const obj={id,type:e.type.toLowerCase(),aci:e.aci??7,layer:'0'};
  if(e.hex&&e.aci!==7)obj.rgb=e.hex.slice(1).match(/../g).map(c=>parseInt(c,16));
  switch(obj.type){
    case 'lwpolyline':
      obj.vertices=e.points.map(pt);obj.closed=!!e.closed;
      if(e.width>0||(!e.closed&&e.width===0))obj.constantWidth=rnd(e.width);
      if(e.bulges?.length)obj.bulges=e.bulges;
      break;
    case 'line':obj.start=xyz(e.start);obj.end=xyz(e.end);break;
    case 'circle':obj.center=xyz(e.center);obj.radius=e.radius;break;
    case 'hatch':
      obj.loops=api.hatchRings(e).map(loop=>loop.map(pt));
      obj.pattern=e.pattern||'SOLID';obj.scale=e.scale??1;obj.angleDegrees=e.angle??0;
      break;
    default:throw Error('Unsupported drawing entity '+e.type);
  }
  return obj;
}

export function drawing(m,values,name){
  const {row,vis,spec,api,pitch,array}=m;
  const chosen=m.evaluate(values).state;
  const geometry=[],parameters=[],actions=[],states=[];
  const seen=new Map(),moves=new Map(),sources=new Map();
  const bike=m.crossing?.bike;
  const manual=m.crossing&&!bike&&values.editPitch===true;
  const selected=vis?chosen[vis.name]:'';
  const spacings=bike?bikeSpacings({...chosen,otherSpacings:values.otherSpacings??m.defaults.otherSpacings}):[null];
  // Compile exactly the evaluated entities for all states. Put the active one first.
  for(const style of [selected,...row.states.filter(k=>k!==selected)])for(const spacing of spacings){
    const options=vis?{...chosen,[vis.name]:style}:chosen;
    if(bike)options[pitch.name]=spacing;
    const result=m.evaluate(options);
    if(bike&&!result.count&&spacing!==spacings[0])continue;
    const visibleEntities=[];
    for(const e of result.entities){
      const key=arrayKey(e),index=Number(e.id.split('__arr_')[1]||0);
      // The native array generates the repetitions at the chosen pitch.
      if((m.crossing||m.calming)&&!manual&&index)continue;
      const tag=JSON.stringify(e);
      if(!seen.has(tag)){
        const id='g'+geometry.length;
        seen.set(tag,id);
        geometry.push(entity(e,id,api));
        if(m.crossing||m.calming){
          sources.set(id,{key,index,spacing});
          if(m.crossing&&e.type==='HATCH'){
            const g=geometry.at(-1),border=id+'b';
            geometry.push({id:border,type:'lwpolyline',aci:g.aci,rgb:g.rgb,layer:'0',closed:true,vertices:g.loops[0]});
            sources.set(border,{key:key+'_border',index,spacing});
          }
        }else if(array?.targets.includes(key)){
          const factor=index+(['half_spacing','half_gap'].includes(array.start_offset_mode) ? 0.5 : 0);
          if(factor){
            if(!moves.has(factor))moves.set(factor,[]);
            moves.get(factor).push(id);
          }
        }
      }
      visibleEntities.push(seen.get(tag));
      if(m.crossing&&e.type==='HATCH')visibleEntities.push(seen.get(tag)+'b');
    }
    states.push({name:bike&&result.count?spacing+' FT · '+style:style,visibleEntities});
  }
  if(vis)parameters.push({id:'style',type:'visibility',name:bike?'DASH SPACING (FT) / STYLE':vis.name,
    position:xyz(vis.grip||[0,-3]),defaultState:states[0].name,states});
  if(m.crossing||m.calming)addCrossingControls(m,chosen,{geometry,parameters,actions},sources,manual);
  if(moves.size){
    const end=[chosen[pitch.name],0,0];
    const width=chosen[array.item_span_param]||chosen['BAR WIDTH (FT)']||0;
    parameters.push({id:'spacing',name:pitch.name,type:'linear',start:[0,0,0],end,default:end[0],
      minimum:Math.max(pitch.min,width),maximum:pitch.max,increment:0.01,grips:[{role:'end',position:end}]});
    for(const [factor,targets] of moves)actions.push({id:'move'+actions.length,type:'move',component:'end',parameter:'spacing',targetEntities:targets,distanceMultiplier:factor});
  }
  const rot=spec.parameters.find(p=>p.type==='rotation'&&!p.no_grip);
  parameters.push({id:'turn',type:'rotation',name:rot?.name||'ROTATION',center:[0,0,0],radius:rot?.radius||5,baseAngleDegrees:180,defaultDegrees:0,incrementDegrees:1});
  actions.push({id:'rotate',type:'rotate',parameter:'turn',targetEntities:geometry.map(e=>e.id)});
  return {schemaVersion:'0.2.0',document:{dwgVersion:'AC1032',units:'feet'},block:{name,basePoint:[0,0,0],geometry,parameters,actions},
    references:[{id:'ref_0',position:[0,0,0],scale:[1,1,1],rotationRadians:0}]};
}
export async function exportDwg(m,values){
  const doc=drawing(m,values,m.row.name);
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(doc)));
  const code=Array.from(new Uint8Array(hash).slice(0,4),n=>n.toString(16).padStart(2,'0')).join('').toUpperCase();
  doc.block.name+='-'+code;
  let bytes=await compile(doc);
  if(m.crossing?.bike||m.calming)bytes=associate(bytes,doc.block);
  if(new TextDecoder().decode(bytes.slice(0,6))!=='AC1032')throw Error('DWG export failed. Retry the download.');
  return {bytes,name:doc.block.name+'.dwg'};
}
