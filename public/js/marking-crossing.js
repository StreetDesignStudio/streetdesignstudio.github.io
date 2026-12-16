// The catalog and custom outputs share the same grip definitions. Keep the
// length axis polar for the original skew grip and keep width orthogonal.
import {editDrawing} from './marking-dwg.js?v=anchor1';
import {linkHatches} from './marking-hatches.js?v=polar2';

export function associate(bytes,block){
  const selected=block.geometry.filter(e=>e.type==='hatch').map(e=>e.loops[0].length===4);
  const count=selected.filter(Boolean).length;
  if(!count)return bytes;
  const helpers=block.geometry.some(e=>e.id.endsWith('b')&&e.closed);
  if(helpers&&block.geometry.some(e=>e.type==='line'&&e.id!=='widthGuide'))
    throw Error('Unexpected LINE in the bike crossing definition');
  return editDrawing(bytes,records=>{
    if(linkHatches(records,selected,helpers)!==count)throw Error('Incomplete crossing hatch associations');
  });
}
export function dimensions(m){
  const bike=m.spec.name==='DYNBLK-BIKE-XING';
  if(!bike&&m.spec.name!=='DYNBLK-XWALK-STD')return null;
  return {bike,width:bike?'LANE WIDTH (FT)':'CW WIDTH (FT)',length:m.array.parameter};
}
export function addCrossingControls(m,chosen,block,sources,manual){
  const {parameters,actions,geometry}=block;
  const polar=m.spec.parameters.find(p=>p.type==='polar');
  const targets=(...keys)=>geometry.filter(e=>keys.includes(sources.get(e.id).key)).map(e=>e.id);
  const dim=(id,name,end)=>({
    id,name,type:'linear',start:[0,0,0],end,default:chosen[name],grips:[{role:'end',position:end}]
  });
  if(m.calming){
    // Road span controls the extent of each ramp and repeats the crosswalk
    // bars. The second axis changes the deck, keeping both six-foot ramps.
    const span=chosen[polar.name],end=[span,0,0],deck=[0,16,0];
    const flip=m.spec.parameters.find(p=>p.type==='flip');
    parameters.push({...dim('length','SPAN / CW LENGTH (FT)',end),type:'polar',
      default:span,angleName:polar.angle_name,angleIncrementDegrees:1},
      {id:'width',name:'CW WIDTH (FT)',type:'linear',start:[0,6,0],end:deck,default:10,minimum:1.01,
        grips:[{role:'end',position:deck}]},
      {id:'flip',name:flip.name,type:'flip',axisStart:[...flip.p1,0],axisEnd:[...flip.p2,0],
        baseStateLabel:flip.labels[0],flippedStateLabel:flip.labels[1],labelPosition:[...flip.grip,0]});
    stretch('length',targets('hump_border','table_border','table_r1','table_r2'),span/2,-1,span+1,23);
    stretch('width',targets('table_border','table_r2','rcw_bar'),-1,11,span+1,23);
    for(const a of m.spec.actions.filter(a=>a.type==='array')){
      actions.push({id:'repeat'+actions.length,type:'array',parameter:'length',
        targetEntities:targets(...a.targets),columnOffset:a.col_offset,rowOffset:1});
    }
    actions.push({id:'mirror',type:'flip',parameter:'flip',targetEntities:geometry.map(e=>e.id)});
    return;
  }
  const {bike,width,length}=m.crossing;
  const W=chosen[width],L=chosen[length],spacing=chosen[m.pitch.name];
  const widthEnd=[0,bike?-W:W,0],lengthEnd=[L,0,0];
  // Preserve the combined direction and length grip in every configuration.
  const lengthParam={...dim('length',length,lengthEnd),type:'polar',
    angleName:polar.angle_name,angleIncrementDegrees:polar.angle_increment};
  parameters.push({...dim('width',width,widthEnd),minimum:bike?0.01:chosen['LINE WIDTH (IN)']/6+0.01},lengthParam);

  function stretch(parameter,targets,x1,y1,x2,y2){
    const vertexTargets=targets.map(entity=>{
      const e=geometry.find(g=>g.id===entity);
      const indices=(e.vertices||[e.start,e.end]).flatMap(([x,y],i)=>x>=x1&&x<=x2&&y>=y1&&y<=y2?[i]:[]);
      if(!indices.length)throw Error('Missing stretch vertices '+entity);
      return {entity,indices};
    });
    actions.push({id:'stretch'+actions.length,type:'stretch',parameter,component:'end',
      targetEntities:targets,stretchFrame:[[x1,y1],[x2,y1],[x2,y2],[x1,y2]],
      vertexTargets,distanceMultiplier:1,angleOffsetRadians:0});
  }

  if(bike){
    // Never select the fixed edge, even without vertex indices. AutoCAD can
    // translate an unindexed entity as a whole. The left-line-only extension
    // has no panel or far edge, so give that state its own nonplot width axis.
    const moving=targets('dash_panel_border','cont_panel_border','ext_bot');
    const empty=parameters.find(p=>p.type==='visibility').states.filter(s=>
      !s.visibleEntities.some(id=>moving.includes(id)));
    if(empty.length){
      const id='widthGuide';
      geometry.push({id,type:'line',start:[0,0,0],end:widthEnd,aci:7,layer:'0'});
      sources.set(id,{key:id});
      for(const s of empty)s.visibleEntities.push(id);
      moving.push(id);
    }
    stretch('width',moving,-1,-W-1,L+spacing,-W/2);
    stretch('length',targets('cont_panel_border'),L/2,-W-1,L+1,1);
  }else{
    stretch('width',targets(...m.array.targets,'lad_top','std_top'),-4,W/2,L+spacing+4,W+1);
    stretch('length',targets('lad_bot','lad_top','std_bot','std_top'),L/2,-1,L+1,W+1);
  }
  const repeat=targets(...m.array.targets,'dash_panel_border');
  if(bike){
    // Never distribute a span delta among individual dashes. Each visibility
    // choice activates one array with a constant center-to-center distance.
    const arrays=new Map();
    for(const id of repeat){
      const pitch=sources.get(id).spacing;
      if(!arrays.has(pitch))arrays.set(pitch,[]);
      arrays.get(pitch).push(id);
    }
    for(const [pitch,ids] of arrays){
      actions.push({id:'repeat'+actions.length,type:'array',parameter:'length',
        targetEntities:ids,columnOffset:pitch,rowOffset:1});
    }
    return;
  }
  if(!manual){
    actions.push({id:'repeat',type:'array',parameter:'length',targetEntities:repeat,
      columnOffset:spacing,rowOffset:1});
    return;
  }

  // Fixed-count crosswalk bars retain the existing adjustable layout.
  const stations=new Map();
  for(const id of repeat){
    const {index}=sources.get(id);
    if(!stations.has(index))stations.set(index,[]);
    stations.get(index).push(id);
  }
  const y=-1.5;
  const adjust=dim('spacing',m.pitch.name,[spacing,y,0]);
  adjust.start=[0,y,0];
  adjust.minimum=chosen['BAR WIDTH (FT)']+0.001;
  parameters.push(adjust);
  for(const [index,group] of stations){
    for(const [parameter,factor] of [['length',(index+0.5)*spacing/L],['spacing',index+0.5]]){
      actions.push({id:'advance'+actions.length,type:'move',parameter,component:'end',
        targetEntities:group,distanceMultiplier:factor});
    }
  }
}
