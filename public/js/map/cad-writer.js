// SPDX-License-Identifier: GPL-3.0-or-later
// Pure R2000 DXF writer for already clipped and projected map geometry.
// Native DWG encoding is supplied by the existing cad-codec/engine.js worker.

import {TEMPLATE,MODEL_HANDLE,LAYER_TABLE_HANDLE,PLOTSTYLE_HANDLE} from './cad-template.js';

const UNIT_CODES = Object.freeze({
  'us-survey-feet':21, 'usft':21, 'feet':2, 'ft':2,
  'metres':6, 'meters':6, 'm':6
});
const UNIT_NAMES = {21:'us-survey-feet',2:'feet',6:'metres'};
const BAD_LAYER = /[<>/\\":;?*|=\x00-\x1f\x7f]/;
const APPID = 'SDS_MAP';
const MAX_ENTITIES = 50000;
const MAX_VERTICES = 250000;
const MAX_BYTES = 25 * 1024 * 1024;

function cadString(value) {
  return Array.from(String(value ?? '').replace(/[\r\n\x00-\x1f]/g,' ')).map(character =>
    [...Array(character.length)].map((_,index) => {
      const code = character.charCodeAt(index);
      return code > 127 ? '\\U+' + code.toString(16).toUpperCase().padStart(4,'0') : character[index];
    }).join('')
  ).join('');
}

function boundedCadString(value,maximum=250) {
  let result='';
  for (const character of String(value ?? '').slice(0,maximum)) {
    const part=cadString(character);
    if (result.length+part.length>maximum) break;
    result+=part;
  }
  return result;
}

// DXF R2000 stores ACI colors. The 240-color hue/saturation/value palette is
// reproduced here rather than writing unsupported truecolor group codes.
function aciPalette() {
  const palette = [[0,0,0],[255,0,0],[255,255,0],[0,255,0],[0,255,255],[0,0,255],[255,0,255],[255,255,255],[128,128,128],[192,192,192]];
  const values = [255,165,127,76,38];
  for (let hue=0;hue<24;hue++) {
    const sector=hue/4, x=1-Math.abs(sector%2-1);
    const rgb = sector<1?[1,x,0]:sector<2?[x,1,0]:sector<3?[0,1,x]:sector<4?[0,x,1]:sector<5?[x,0,1]:[1,0,x];
    for (const value of values) {
      palette.push(rgb.map(channel=>Math.floor(channel*value)));
      palette.push(rgb.map(channel=>Math.floor((channel+1)*value/2)));
    }
  }
  palette.push([51,51,51],[80,80,80],[105,105,105],[130,130,130],[190,190,190],[255,255,255]);
  return palette;
}
const PALETTE = aciPalette();

export function closestAci(color) {
  if (Number.isInteger(color) && color>=1 && color<=255) return color;
  let rgb;
  if (typeof color==='string') {
    const hex = color.match(/^#([\da-f]{6}|[\da-f]{3})$/i)?.[1];
    if (hex) {
      const full=hex.length===3?[...hex].map(c=>c+c).join(''):hex;
      rgb=[0,2,4].map(offset=>parseInt(full.slice(offset,offset+2),16));
    }
  }
  if (!rgb) return 7;
  let best=7, distance=Infinity;
  for (let index=1;index<PALETTE.length;index++) {
    const score=PALETTE[index].reduce((total,value,channel)=>total+(value-rgb[channel])**2,0);
    if (score<distance) { best=index; distance=score; }
  }
  return best;
}

function position(coordinates) {
  if (!Array.isArray(coordinates) || coordinates.length<2 ||
      !coordinates.slice(0,2).every(value=>typeof value==='number' && Number.isFinite(value) && Math.abs(value)<1e10)) {
    throw Error('The selected map data contains an invalid CAD coordinate.');
  }
  return coordinates.slice(0,2);
}
const samePoint = (a,b) => a[0]===b[0] && a[1]===b[1];
const number = value => String(Object.is(value,-0)?0:Math.round(value*1e6)/1e6);

function flattenGeometry(geometry) {
  if (!geometry) return [];
  const coordinates=geometry.coordinates;
  const point=coordinates=>({type:'POINT',points:[position(coordinates)],closed:false});
  const line=(coordinates,closed=false)=>{
    if (!Array.isArray(coordinates)) throw Error('The selected map line is invalid.');
    let points=coordinates.map(position).filter((p,index,list)=>!index || !samePoint(p,list[index-1]));
    if (points.length>2 && samePoint(points[0],points.at(-1))) { closed=true; points.pop(); }
    if (points.length<(closed?3:2)) throw Error('A selected map line has too few distinct vertices.');
    return {type:'LWPOLYLINE',points,closed};
  };
  switch (geometry.type) {
    case 'Point': return [point(coordinates)];
    case 'MultiPoint': return coordinates.map(point);
    case 'LineString': return [line(coordinates)];
    case 'MultiLineString': return coordinates.map(points=>line(points));
    case 'Polygon': return coordinates.map(points=>line(points,true));
    case 'MultiPolygon': return coordinates.flatMap(rings=>rings.map(points=>line(points,true)));
    case 'GeometryCollection': return geometry.geometries.flatMap(flattenGeometry);
    default: throw Error('Unsupported map geometry: '+String(geometry.type)+'.');
  }
}

const BASEMAP_LAYER_MAP = Object.freeze({
  curb_face: { layer: 'E-CURB', aci: 8, plot: true },
  curb_return: { layer: 'E-CURB', aci: 8, plot: true },
  median: { layer: 'E-CURB', aci: 8, plot: true },
  island: { layer: 'E-CURB', aci: 8, plot: true },
  curb_ramp: { layer: 'E-CURB', aci: 8, plot: true },
  driveway_opening: { layer: 'E-DRWY', aci: 8, plot: true },
  double_yellow: { layer: 'E-STRP-CNTR', aci: 8, plot: true },
  dashed_yellow: { layer: 'E-STRP-CNTR', aci: 8, plot: true },
  centerline: { layer: 'E-STRP-CNTR', aci: 8, plot: true },
  lane_line: { layer: 'E-STRP-LANE', aci: 8, plot: true },
  edge_line: { layer: 'E-STRP-EDGE', aci: 8, plot: true },
  bike_lane: { layer: 'E-STRP-BIKE', aci: 8, plot: true },
  bus_lane: { layer: 'E-STRP-BUS', aci: 8, plot: true },
  crosswalk: { layer: 'E-PMARK-XWLK', aci: 8, plot: true },
  stop_bar: { layer: 'E-PMARK-STOP', aci: 8, plot: true },
  limit_line: { layer: 'E-PMARK-STOP', aci: 8, plot: true },
  parking: { layer: 'E-PMARK-PARK', aci: 8, plot: true },
  curb_paint: { layer: 'E-PMARK-CURB', aci: 8, plot: true },
  legend: { layer: 'E-PMARK', aci: 8, plot: true },
  back_sidewalk: { layer: 'E-SITE', aci: 8, plot: true },
  review: { layer: 'NOPLOT-REVIEW', aci: 6, plot: false },
  guide: { layer: 'NOPLOT', aci: 8, plot: false },
});

function canonicalBasemapLayer(feature, layerId) {
  const isRecon = typeof layerId === 'string' && /_recon\b/i.test(layerId);
  if (!isRecon) return null;
  const p = feature?.properties || {};
  if (p.verification === 'flagged' || p.verification_state === 'conflicting') {
    return BASEMAP_LAYER_MAP.review;
  }
  const key = String(p.marking_type || p.feature_class || '').toLowerCase();
  if (Object.hasOwn(BASEMAP_LAYER_MAP, key)) return BASEMAP_LAYER_MAP[key];
  if (/curb_recon/i.test(layerId)) return BASEMAP_LAYER_MAP.curb_face;
  if (/driveways_recon/i.test(layerId)) return BASEMAP_LAYER_MAP.driveway_opening;
  if (/curb_ramps_recon/i.test(layerId)) return BASEMAP_LAYER_MAP.curb_ramp;
  if (/sidewalks_recon/i.test(layerId)) return BASEMAP_LAYER_MAP.back_sidewalk;
  if (/markings_recon/i.test(layerId)) return BASEMAP_LAYER_MAP.legend;
  if (/coverage_recon/i.test(layerId)) return BASEMAP_LAYER_MAP.guide;
  return null;
}

// Only restore a primitive in its native coordinate system. Both state
// plane zones use US survey feet, so a unit check alone is insufficient.
// Half a foot is a conservative disagreement screen for archive metadata
// versus tile vertices, not a statement about field accuracy.
const RECON_LIMIT_FT = 0.5;
const distance = (a,b) => Math.hypot(a[0]-b[0],a[1]-b[1]);
const wrap = angle => ((angle%360)+360)%360;
const crsCode = crs => typeof crs==='string' ? crs : crs?.code;

export function formatBulge(value) {
  if (!Number.isFinite(value) || Math.abs(value)>1e10) throw Error('Invalid CAD polyline bulge.');
  return value.toFixed(12);
}

function nativeReconEntity(feature, unitCode, crs, bounds) {
  const props=feature?.properties, g=feature?.geometry;
  if(unitCode!==21 || crsCode(crs)!=='EPSG:2229' || feature.sdsClipped ||
      !props?.primitive || g?.type!=='LineString' || g.coordinates.length<2) return null;
  const path=g.coordinates.map(position);
  const matches=points=>distance(path[0],points[0])<=RECON_LIMIT_FT &&
    distance(path.at(-1),points[1])<=RECON_LIMIT_FT;
  if(props.primitive==='line' && path.length===2) {
    const endpoints=[[props.p0_x_2229,props.p0_y_2229],[props.p1_x_2229,props.p1_y_2229]];
    if(endpoints.flat().every(Number.isFinite) && matches(endpoints) && distance(...endpoints)>1e-6) {
      return {type:'LWPOLYLINE',points:endpoints,closed:false};
    }
    return null;
  }
  if(props.primitive!=='arc') return null;
  const {center_x_2229:cx,center_y_2229:cy,radius_ft:r,start_angle_deg:sa,end_angle_deg:ea}=props;
  if(![cx,cy,r,sa,ea].every(Number.isFinite) || r<=0.5 || r>=5000) return null;
  // geometry_norm stores DXF ARC angles in CCW order even for a clockwise
  // traversal. Swap endpoints and negate the first vertex bulge together.
  const sweep=wrap(ea-sa);
  if(!sweep || (props.sweep_deg!=null && (!Number.isFinite(props.sweep_deg) ||
      Math.abs(props.sweep_deg-sweep)>0.0002))) return null;
  const at=angle=>[cx+r*Math.cos(angle*Math.PI/180),cy+r*Math.sin(angle*Math.PI/180)];
  const points=[at(sa),at(ea)];
  const reverse=props.ccw===false || props.ccw===0 || (props.ccw==null &&
    (props.bulge<0 || (props.bulge==null && !matches(points))));
  if(reverse)points.reverse();
  const bulge=(reverse?-1:1)*Math.tan(sweep*Math.PI/720);
  if(!matches(points) || distance(...points)<=1e-6 ||
      (props.bulge!=null && (!Number.isFinite(props.bulge) ||
       Math.abs(props.bulge-bulge)>1e-6*(1+bulge**2)))) return null;
  // A fragment can carry attributes for a longer curve, or have a different
  // interior on the same chord. Reject radial, side and traversal conflicts.
  const mapTrace=!!(bounds?.geographic || feature.sdsSourceLayer);
  let previous=0;
  for(let i=1;i<path.length;i++) {
    const [x,y]=path[i], [u,v]=path[i-1];
    const angle=Math.atan2(y-cy,x-cx)*180/Math.PI;
    const travel=i===path.length-1 ? sweep : wrap(reverse ? ea-angle : angle-sa);
    if(Math.abs(Math.hypot(x-cx,y-cy)-r)>RECON_LIMIT_FT || travel<previous || travel>sweep) return null;
    // On a web trace, projected samples alone can hide a large sagitta.
    // The largest radial deficit along a chord is at the nearest point to
    // the centre. Direct analytic CAD inputs may specify just PC and PT.
    if(mapTrace) {
      const dx=x-u,dy=y-v,den=dx*dx+dy*dy;
      const t=den ? Math.max(0,Math.min(1,((cx-u)*dx+(cy-v)*dy)/den)) : 0;
      if(travel-previous>180 || r-Math.hypot(u+t*dx-cx,v+t*dy-cy)>RECON_LIMIT_FT) return null;
    }
    previous=travel;
  }
  const extrema=[0,90,180,270].filter(angle=>wrap(angle-sa)<=sweep).map(at);
  return {type:'LWPOLYLINE',points,closed:false,bulges:[bulge],extrema};
}

// Attach the same source and review metadata to the base DWG and embedded sheets.
export function mapRecordTags(feature,layerId,crs){
  const pairs=(...values)=>values.join('\n')+'\n';
  const p=feature.properties || {};
  const id=feature.id ?? p.id ?? p.feature_id ?? p.osm_id ?? p.OBJECTID ?? p.objectid;
  const source=p.source_image ?? p.source ?? p.source_id ?? p.dataset ?? p.source_dataset;
  const values=['layer='+layerId,'crs='+(typeof crs==='string'?crs:crs?.code || '')];
  if (id!==undefined && id!==null) values.push('feature='+String(id));
  if (source!==undefined && source!==null && typeof source!=='object') values.push('source='+String(source));
  if (feature.sdsSourceLayer) values.push('input='+String(feature.sdsSourceLayer));
  if (p.source_id!=null && p.source_id!==id) values.push('source_id='+String(p.source_id));
  if (p.id!=null && p.id!==id) values.push('record_id='+String(p.id));
  if (p.jurisdiction||p.city) values.push('jurisdiction='+String(p.jurisdiction||p.city));
  if (p.asset) values.push('asset='+String(p.asset));
  if (p.grade) values.push('grade='+String(p.grade));
  for(const key of ['qc_status','verification','verification_state','confid','facing','sgn_dir'])
    if(p[key]!=null)values.push(key+'='+String(p[key]));
  return pairs(1001,APPID)+values.map(value=>pairs(1000,boundedCadString(value))).join('');
}

/**
 * Share projected geometry, mapped layers and arc bounds with the embedded sheet writer.
 * Layer names are the deterministic CAD-safe names supplied by cad-geometry.js,
 * or canonical data/reference/basemap/layer-map.json layers for aerial-reconstructed layers.
 * Each supported curb primitive is one lightweight polyline, with a signed bulge for a curve.
 */
export function prepareMapEntities({layers,units,crs,bounds}={}) {
  const unitCode=UNIT_CODES[units || crs?.units];
  if (!unitCode) throw Error('Select an explicit projected CAD coordinate system and units.');
  const expected=({'EPSG:2229':21,'EPSG:2230':21,'EPSG:32611':6})[crsCode(crs)];
  if ((expected && expected!==unitCode) || (crs?.units && UNIT_CODES[crs.units]!==unitCode)) {
    throw Error('CAD coordinate system and drawing units disagree.');
  }
  if (!Array.isArray(layers) || !layers.length) throw Error('Select at least one map layer to export.');
  const names=new Set(['0','DEFPOINTS']), entities=[], layerRecords=[], layerByName=new Map();
  const extents=[Infinity,Infinity,-Infinity,-Infinity];
  let totalVertices=0;
  const ensureLayer=(id,name,aciColor,plot=true)=>{
    const key=name.toUpperCase();
    if (layerByName.has(key)) return layerByName.get(key);
    names.add(key);
    const row={id,name,aciColor,plot,features:0,entities:0,vertices:0};
    layerRecords.push(row);
    layerByName.set(key,row);
    return row;
  };
  for (const layer of layers) {
    const name=String(layer.name || '').trim();
    if (!name || name.length>255 || BAD_LAYER.test(name) || names.has(name.toUpperCase())) {
      throw Error('The map contains an invalid or duplicate CAD layer name: '+name+'.');
    }
    const defaultRow=ensureLayer(String(layer.id || name),name,closestAci(layer.color),true);
    for (const feature of layer.features || []) {
      const mapped=canonicalBasemapLayer(feature, layer.id);
      const targetRow=mapped ? ensureLayer(String(layer.id || mapped.layer), mapped.layer, mapped.aci, mapped.plot) : defaultRow;
      const native=nativeReconEntity(feature, unitCode, crs, bounds);
      const parts=native ? [native] : flattenGeometry(feature.type==='Feature'?feature.geometry:feature);
      if (!parts.length) continue;
      targetRow.features++;
      for (const part of parts) {
        if (entities.length+1>MAX_ENTITIES || totalVertices+part.points.length>MAX_VERTICES) {
          throw Error('The selected data exceeds the CAD export limit. Select a smaller area or fewer layers.');
        }
        for (const [x,y] of part.extrema ? part.points.concat(part.extrema) : part.points) {
          extents[0]=Math.min(extents[0],x);extents[1]=Math.min(extents[1],y);
          extents[2]=Math.max(extents[2],x);extents[3]=Math.max(extents[3],y);
        }
        entities.push({...part,layer:targetRow,feature});
        targetRow.entities++;targetRow.vertices+=part.points.length;totalVertices+=part.points.length;
      }
    }
  }
  if (!entities.length) throw Error('No vector geometry was found inside the selected area.');

  return {unitCode,layerRecords,entities,extents,totalVertices};
}

export function createMapDxf({layers,units,crs,bounds,title='Street Design Studio map export'}={}) {
  const {unitCode,layerRecords,entities,extents,totalVertices}=prepareMapEntities({layers,units,crs,bounds});
  let next=0x100;
  const handle=()=> (next++).toString(16).toUpperCase();
  const pairs=(...values)=>values.join('\n')+'\n';
  const symbol=(type,h,owner,sub,name,...values)=>pairs(0,type,5,h,330,owner,100,'AcDbSymbolTableRecord',100,sub,2,cadString(name),...values);
  const modelHandle=MODEL_HANDLE;
  const model=[];
  const provenance=(feature,layer)=>mapRecordTags(feature,layer.id,crs);
  for (const entity of entities) {
    const common=pairs(0,entity.type,5,handle(),330,modelHandle,100,'AcDbEntity',8,cadString(entity.layer.name),62,256);
    if (entity.type==='POINT') {
      const [x,y]=entity.points[0];
      model.push(common+pairs(100,'AcDbPoint',10,number(x),20,number(y),30,0)+provenance(entity.feature,entity.layer));
    } else {
      model.push(common+pairs(100,'AcDbPolyline',90,entity.points.length,70,entity.closed?1:0,38,0)+
        entity.points.map(([x,y],i)=>pairs(10,number(x),20,number(y),
          ...(entity.bulges?.[i] ? [42,formatBulge(entity.bulges[i])] : []))).join('')+provenance(entity.feature,entity.layer));
    }
  }
  const layerTags=layerRecords.map(layer=>{
    const extra=layer.plot===false?[290,0]:[];
    return symbol('LAYER',handle(),LAYER_TABLE_HANDLE,'AcDbLayerTableRecord',layer.name,70,0,62,layer.aciColor,6,'Continuous',...extra,370,-3,390,PLOTSTYLE_HANDLE);
  }).join('');
  const [minX,minY,maxX,maxY]=extents;
  const width=Math.max(maxX-minX,1), height=Math.max(maxY-minY,1);
  const values={MINX:number(minX),MINY:number(minY),MAXX:number(maxX),MAXY:number(maxY),ZERO:0,
    UNITCODE:unitCode,MEASUREMENT:unitCode===6?1:0,NEXT:handle(),LAYERCOUNT:layerRecords.length+2,
    CENTERX:number((minX+maxX)/2),CENTERY:number((minY+maxY)/2),VHEIGHT:number(Math.max(height,width/1.34)*1.08),
    LAYERS:layerTags,ENTITIES:model.join('')};
  const dxf=pairs(999,boundedCadString(title))+TEMPLATE.replace(/@([A-Z]+)@(\n?)/g,(_,key,newline)=>{
    if (!Object.hasOwn(values,key)) throw Error('Unknown map drawing template field: '+key);
    return String(values[key])+(key==='LAYERS'||key==='ENTITIES'?'':newline);
  });
  if (dxf.length>MAX_BYTES) throw Error('The drawing exceeds the 25 MiB export limit. Select a smaller area or fewer layers.');
  return {dxf,summary:{
    units:UNIT_NAMES[unitCode],unitCode,crs:crs || null,bounds:extents,
    selection:bounds || null,entities:entities.length,vertices:totalVertices,
    layers:layerRecords,bytes:dxf.length,colorMode:'AutoCAD indexed colors (nearest map color)',
    textStyle:'ROMANS',textHeight:3.25
  }};
}
