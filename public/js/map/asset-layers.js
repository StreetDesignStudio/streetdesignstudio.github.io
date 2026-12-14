/* ROWS owns the user-facing identity. Archive and registry IDs identify
 * independent inputs to that layer, including when only one is available. */
import {ROWS,DATA_DRAWN_BY_BASE,DATA_GROUP_ROW,ALIASES} from './presentation.js?v=20261214b';

const definitions=ROWS.flatMap(g=>g.rows);
const refOwner=new Map(definitions.flatMap(r=>(r.ref||[]).map(id=>[id,r])));
const dataOwner=new Map(definitions.flatMap(r=>(r.data||[]).map(id=>[id,r.id])));

// Names in public links can predate the regional feed, or come from a newer
// catalog while the map is using its saved snapshot. Resolve both directions.
const previousFeeds={
  socal_counts_combined:['caltrans_aadt','lacounty_adt','glendale_adt','lacity_adt','socal_caltrans_aadt',
    'socal_caltrans_truck_aadt','socal_caltrans_ramp_adt','sandiego_city_adt','socal_report_adt'],
  socal_speeds_combined:['speed_surveys','lacity_speeds','socal_report_speeds_85th'],
  socal_intersection_control:['ladot_signals','county_signals'],
  socal_parking_meters:['ladot_meters','smgov_meters','pasadena_meters'],
  socal_parking_regulations:['smgov_preferential','pasadena_meter_districts'],
  socal_street_sweeping:['sweeping_la','sweeping_county','sweeping_longbeach'],
  socal_transit_routes:['transit_routes'],socal_transit_stops:['transit_stops']
};
const currentFeed=new Map(Object.entries(previousFeeds).flatMap(([key,values])=>values.map(v=>[v,key])));
export const feedId=id=>currentFeed.get(id)||id;
export function streetMembers(ids,specs){
  const selected=new Set(ids.map(feedId));
  return Object.keys(specs).filter(id=>selected.has(feedId(id)));
}
export function selectionQuery(reference,street){
  const refs=new Set(reference.map(id=>{
    const row=refOwner.get(id);
    return row&&!row.off?.includes(id)?row.ref[0]:id;
  }));
  const data=new Set(street.map(feedId));
  return {r:[...refs].join(',')||'none',l:[...data].join(',')||null};
}

export function referenceMembers(ids){
  const wanted=new Set();
  for(const key of ids)for(const id of Object.hasOwn(ALIASES,key)?ALIASES[key]:[key]){
    const row=refOwner.get(id);
    // Location-only ramp records are an explicit overlay, separate from outlines.
    if(!row||row.off?.includes(id))wanted.add(id);
    else for(const member of row.ref)if(!row.off?.includes(member))wanted.add(member);
  }
  return [...wanted];
}

// Keep the asset selected if a saved link names an input that is missing
// from today's registry. Never substitute a ramp outline for an inventory
// point, or stop furniture for scheduled service.
export function requestedAssets(params){
  const result=new Set();
  for(const id of referenceMembers((params.get('r')||'').split(','))){
    const row=refOwner.get(id);
    if(row&&!row.off?.includes(id))result.add(row.id);
  }
  for(const id of (params.get('l')||'').split(',')){
    const row=dataOwner.get(feedId(id));
    if(row&&row!=='transit_stops')result.add(row);
    if(id==='socal_centerlines')result.add('centerlines');
  }
  return result;
}

// The saved street catalog predates the combined regional feeds.
function dataRow(spec){
  if(dataOwner.has(feedId(spec.id)))return dataOwner.get(feedId(spec.id));
  if(spec.id==='socal_centerlines')return 'centerlines';
  if(Object.hasOwn(DATA_GROUP_ROW,spec.group))return DATA_GROUP_ROW[spec.group];
  const text=(spec.id+' '+spec.title).toLowerCase();
  if(spec.group==='transit')return spec.geom==='line'?'transit_routes':'transit_stops';
  if(spec.group==='parking')return /sweep/.test(text)?'sweeping':
    /meter/.test(text)&&!/district|zone/.test(text)?'parking_meters':'parking_restrictions';
  if(/tree/.test(text))return 'street_trees';
  if(/signal/.test(text))return 'control';
  if(/sign/.test(text))return 'signs';
  if(/light/.test(text))return 'street_lights';
  if(/parcel/.test(text))return 'parcels';
}

export function assetGroups(references,layers){
  const groups=ROWS.map(g=>({name:g.group,rows:g.rows.map(r=>({...r,
    ref:(r.ref||[]).filter(id=>references?.isReady(id)),data:[]}))}));
  const rows=new Map(groups.flatMap(g=>g.rows).map(r=>[r.id,r])),extra=[];
  for(const spec of Object.values(layers?.specs||{})){
    if(!layers.isReady(spec.id))continue;
    if(DATA_DRAWN_BY_BASE.includes(spec.id)&&references?.isReady('county_street_centerlines'))continue;
    const row=rows.get(dataRow(spec));
    if(row)row.data.push(spec.id);
    else extra.push({id:'data-'+spec.id,name:spec.title,data:[spec.id],ref:[],swatch:{dot:layers.groupColor(spec.id)||'#52606D'}});
  }
  if(extra.length)groups.push({name:'More data',rows:extra});
  for(const g of groups)g.rows=g.rows.filter(r=>r.ref.length+r.data.length);
  return groups.filter(g=>g.rows.length);
}

/* A component is a kind of feature, never a jurisdiction. A single switch can
 * control a styled subset of one archive and another entire input. */
export function assetParts(row,references,layers){
  const parts=new Map();
  function add(label,target,color){
    const key=row.id+':'+label;
    if(!parts.has(key))parts.set(key,{key,label,color,targets:[]});
    parts.get(key).targets.push(target);
  }
  for(const id of row.ref){
    const subs=references.subs(id);
    for(const sub of subs)add(sub,{kind:subs.length===1?'ref':'sub',id,sub});
  }
  for(const id of row.data){
    if(id==='socal_signs'){
      for(const label of row.signClasses)add(label,{kind:'sign',id});
    }else if(row.id==='transit_stops'){
      add(id==='socal_bus_shelters'?'Shelters':'Transit stops',{kind:'data',id});
    }else if(row.id==='parking_restrictions'){
      add('Parking zones',{kind:'data',id});
    }else{
      const cats=layers.categories(id);
      if(cats)for(const value of cats.values)add(value,{kind:'cat',id,value},cats.colors[value]);
    }
  }
  return parts.size>1?[...parts.values()]:[];
}

// A group is a viewing and export choice, never evidence of a record match.
// Keep the individual filters, vintages, tile pins and geometry roles intact.
export function assetExports(rows,inputs){
  const sources=new Map(inputs.filter(s=>s.features||s.tiles?.length).map(s=>[s.id,s]));
  const out=[];
  for(const row of rows){
    const ids=[...row.ref.map(id=>'reference-'+id),...row.data.map(id=>'street-'+id)];
    const members=ids.map(id=>sources.get(id)).filter(Boolean);
    if(!members.length)continue;
    for(const member of members)sources.delete(member.id);
    out.push({id:'asset-'+row.id,name:row.name,color:row.swatch?.color||row.swatch?.dot||members[0].color,members});
  }
  // Never drop a newly introduced source or guess which asset it describes.
  return out.concat([...sources.values()]);
}

export function referenceSummary(summaries){
  const result=new Map();
  for(const item of summaries){
    const row=refOwner.get(item.id),id=row?.id||item.id;
    if(!result.has(id))result.set(id,{id,title:row?.name||item.title,count:0,belowMinZoom:true,
      minzoom:item.minzoom,sources:[],kinds:new Map()});
    const summary=result.get(id);
    summary.sources.push(item);summary.count+=item.count;
    summary.minzoom=Math.min(summary.minzoom,item.minzoom);summary.belowMinZoom&&=item.belowMinZoom;
    for(const [name,n] of item.kinds)summary.kinds.set(name,(summary.kinds.get(name)||0)+n);
  }
  return [...result.values()].map(row=>({...row,kinds:[...row.kinds].sort((a,b)=>b[1]-a[1]),
    sourceDate:[...new Set(row.sources.map(s=>s.sourceDate).filter(Boolean))].join(' · '),
    publishedCount:row.sources.length===1?row.sources[0].publishedCount:null}));
}
