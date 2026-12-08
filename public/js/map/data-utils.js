/* Shared, provider-independent data policies. These functions do not read browser state. */
import {FONT,textSize,iconSize,groundSize,trueZoom,SYMBOLS,INK} from './presentation.js?v=20261208d';
export const cityName=place=>place.name.startsWith('San Buenaventura')?'Ventura (San Buenaventura)':place.name;

/* Keep display scope separate from the unchanged producer registry and index. */
export function activeStreetLayers(registry, policy) {
  const deferred = policy?.sign_inventory?.deferred_layer_ids;
  if (!Array.isArray(deferred) || !deferred.length || deferred.some(id => typeof id !== 'string' || !id)) {
    throw new Error('Street layer display policy is unavailable');
  }
  const excluded = new Set(deferred);
  return registry.layers.filter(layer => !excluded.has(layer.id));
}

export function safeHTTPURL(value, base) {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const url = new URL(value, base);
    return ['https:', 'http:'].includes(url.protocol) ? url.href : null;
  } catch { return null; }
}

export function featureSelection(feature, metadata = {}) {
  const result = {type: 'Feature', geometry: feature.geometry, properties: {...feature.properties}, sss: metadata};
  if (feature.id !== undefined) result.id = feature.id;
  return result;
}

export function signRecordKey(record) {
  const area = record.src === 'fp' ? String(record.p.area || record.p.crop || '') + ':' : '';
  return record.src + ':' + area + (record.p.id ?? record.ll.map(value => value.toFixed(6)).join(','));
}

/* Missing or unrecognized artwork is never replaced with a text-only marker. */
export function signFaceDescriptor(key, index, aliases = {}, county = null) {
  if (typeof key !== 'string' || !key || key === 'nocode' || key.startsWith('?')) return null;
  const [original, suppliedValue] = key.split('@');
  const [canonical, aliasValue] = String(aliases[original] || original).split('@');
  if (['r2-1', 'w13-1p'].includes(canonical)) {
    if (!index[canonical]?.icon) return null;
    const value = aliasValue || suppliedValue || '?';
    return {kind: 'numeric', code: canonical, value: /^\d+$/.test(value) ? value : '?'};
  }
  if (county?.face?.startsWith('draw:')) {
    const draw = county.face.slice(5);
    return ['k', 'q', 'r', 'l'].includes(draw) ? {kind: 'county', draw} : null;
  }
  const name = county?.face || canonical;
  const resolved = index[name]?.icon ? name : index[name + 'ca']?.icon ? name + 'ca' : null;
  return resolved ? {kind: 'library', key: resolved} : null;
}

export function referenceTileSets(spec, base) {
  const tiles = Array.isArray(spec.tiles) ? spec.tiles : spec.tiles ? [spec.tiles] : [];
  if (spec.status === 'download-only' || !tiles.length) return [];
  return tiles.every(tile => safeHTTPURL(tile.url, base) && [].concat(tile.sourceLayer || []).length &&
    [].concat(tile.sourceLayer).every(name => typeof name === 'string' && name.trim())) ? tiles : [];
}

export function referenceSource(tile, base) {
  const source = {type: 'vector', url: 'pmtiles://' + safeHTTPURL(tile.url, base)};
  // Tile pyramid limits belong on the source. A style maxzoom would hide features on overzoom.
  if (Number.isFinite(tile.maxzoom)) source.maxzoom = tile.maxzoom;
  return source;
}

export function referenceStyleLayer(spec, tile, source, sourceLayer, id, cadSym = null) {
  const baseColor = tile.color || spec.color || '#0079C1', geom = tile.geom || spec.geom || spec.geometry || 'line';
  const colorBy = tile.colorBy || spec.colorBy, colors = tile.colors || spec.colors;
  const color = (colorBy && colors) ? ['match', ['get', colorBy], ...Object.entries(colors).flat(), baseColor] : baseColor;
  const layer = {id, source, 'source-layer': sourceLayer, minzoom: tile.minzoom ?? 13, layout: {visibility: 'none'}};
  if (tile.filter) layer.filter = tile.filter;
  if (tile.lineLabel) {
    /* Street names along the line: ROMANS with the LADOT 20 degree oblique, true to ground height.
       With offsetFeet, the name sits beside the roadway once the text is at its true size. */
    const feet = tile.textFeet || 7.5, em = feet / 0.708;
    layer.type = 'symbol';
    if (tile.maxLabelZoom) layer.maxzoom = tile.maxLabelZoom;
    layer.layout = {
      visibility: 'none', 'symbol-placement': tile.placement || 'line', 'symbol-spacing': 420,
      'text-field': ['to-string', ['coalesce', ['get', tile.labelField || 'name'], '']],
      'text-font': tile.font || FONT.oblique, 'text-size': textSize(feet, tile.minPx || 10, tile.maxTrueZoom || 19.6),
      'text-letter-spacing': .04, 'text-max-angle': 28, 'text-keep-upright': true, 'text-padding': 6,
      'text-rotation-alignment': 'map', 'text-pitch-alignment': 'viewport',
    };
    if (tile.offsetFeet) layer.layout['text-offset'] = [0, +(tile.offsetFeet / em).toFixed(2)];
    layer.paint = {'text-color': color, 'text-halo-color': '#ffffff', 'text-halo-width': 1.6};
  } else if (geom === 'point') {
    if (tile.labelOnly) {
      layer.type = 'symbol';
      layer.layout = {
        visibility: 'none',
        'text-field': tile.labelExpr || ['to-string', ['coalesce', ['get', tile.labelField || 'label'], '']],
        'text-font': tile.font || FONT.regular,
        'text-size': tile.textFeet ? textSize(tile.textFeet, tile.minPx || 8) : (tile.textSize ?? 10),
        'text-padding': 1,
        'text-allow-overlap': Boolean(tile.allowOverlap),
        'text-optional': true,
      };
      /* A label looks for a clear spot around its symbol instead of sitting on it or on another label. */
      if (tile.variableAnchor) Object.assign(layer.layout, {'text-variable-anchor': ['top-left', 'top-right', 'bottom-left', 'bottom-right', 'left', 'right', 'top', 'bottom'], 'text-radial-offset': tile.radialOffset ?? .9, 'text-justify': 'auto'});
      else layer.layout['text-offset'] = tile.textOffset ?? [0, -1.2];
      layer.paint = {'text-color': color, 'text-halo-color': '#ffffff', 'text-halo-width': 1.4};
    } else if (tile.symbol?.key) {
      /* AutoCAD block symbol, true to ground size once it is large enough to read. */
      layer.type = 'symbol';
      layer.layout = {visibility: 'none', 'icon-image': tile.symbol.key, 'icon-size': iconSize(tile.symbol),
        'icon-allow-overlap': true, 'icon-ignore-placement': true, 'icon-rotation-alignment': 'map'};
      if (tile.rotate) layer.layout['icon-rotate'] = tile.rotate;
    } else if (cadSym && !colorBy) {
      layer.type = 'symbol';
      layer.layout = {visibility: 'none', 'icon-image': cadSym.key, 'icon-size': ['interpolate', ['linear'], ['zoom'], 12, 0.55, 16, 0.92, 19, 1.2], 'icon-allow-overlap': true, 'icon-ignore-placement': false};
    } else {
      layer.type = 'circle';
      layer.paint = {
        'circle-color': '#ffffff',
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 15, 2, 17, 3, 19, 4],
        'circle-stroke-color': color,
        'circle-stroke-width': 1.1,
        'circle-opacity': 0.95,
      };
    }
  } else if (geom === 'polygon') {
    layer.type = 'fill';
    layer.paint = {'fill-color': color, 'fill-opacity': tile.fillOpacity ?? .18, 'fill-outline-color': color};
  } else {
    layer.type = 'line';
    Object.assign(layer.layout, {'line-cap': tile.cap || 'round', 'line-join': 'round'});
    const w = tile.width || spec.width || (/side/i.test(sourceLayer) ? 2.2 : 1.5);
    layer.paint = {
      /* groundFeet: a painted width that is true to the ground once it is wide enough to see. */
      'line-color': color,
      'line-width': tile.groundFeet ? groundSize(tile.groundFeet, tile.minPx || 1) : tile.zoomWidth ? ['interpolate', ['linear'], ['zoom'], 14, w * 0.55, 16, w, 18, w * 1.65, 20, w * 2.4] : w,
      'line-opacity': tile.opacity ?? 0.92,
    };
    if (tile.gapFeet) layer.paint['line-gap-width'] = groundSize(tile.gapFeet, tile.gapMinPx || .6);
    if (Array.isArray(tile.dasharray)) layer.paint['line-dasharray'] = tile.dasharray;
  }
  return layer;
}

export function streetStyleLayers(spec, group, cadSym = null, block = null) {
  const id=spec.id,style=spec.style||{},minzoom=style.minzoom??9;
  const color=style.colorBy?['match',['get',style.colorBy],...Object.entries(style.colors).flat(),group.color]:
    style.colorField?['coalesce',['get',style.colorField],group.color]:group.color;
  const stops=style.stops||[[0,4]],size=!style.metric||stops.length<2?stops[0][1]:['interpolate',['linear'],['to-number',['get',style.metric],0],...stops.flat()];
  const zoomSize=(z1,a,z2,b)=>['interpolate',['linear'],['zoom'],z1,typeof size==='number'?size*a:['*',size,a],z2,typeof size==='number'?size*b:['*',size,b]];
  const layers=[],add=layer=>layers.push({source:'dl-'+id,'source-layer':id,minzoom,...layer,layout:{visibility:'none',...layer.layout}});
  /* Layers that mix lines and areas (sweeping routes, parking zones) draw each geometry its own way. */
  if(spec.geom==='polygon'){
    add({id:`dl-${id}-fill`,type:'fill',filter:['==',['geometry-type'],'Polygon'],paint:{'fill-color':color,'fill-opacity':.08}});
    add({id:`dl-${id}-edge`,type:'line',paint:{'line-color':color,'line-width':1,'line-opacity':.8}});
  }
  if(spec.geom==='line')add({id:`dl-${id}-line`,type:'line',filter:['==',['geometry-type'],'LineString'],layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':color,'line-width':zoomSize(10,.6,16,1.6),'line-opacity':.88}});
  if(spec.geom!=='polygon'){
    /* A dot far out; the AutoCAD block, true to ground size, close in. */
    const blockZoom=block?15.5:cadSym?13.2:24;
    add({id:`dl-${id}-pt`,type:'circle',maxzoom:blockZoom,filter:['==',['geometry-type'],'Point'],paint:{'circle-color':color,'circle-radius':zoomSize(10,.7,17,1.4),'circle-stroke-color':'#fff','circle-stroke-width':1.2,'circle-opacity':.92}});
    if(block){
      const isPoint=['==',['geometry-type'],'Point'],blockLayout=(b,rotate)=>({'icon-image':b.image||b.key,'icon-size':iconSize(b),'icon-rotate':rotate,'icon-allow-overlap':true,'icon-ignore-placement':true,'icon-rotation-alignment':'map'});
      if(block.facing){
        /* A record that says which way it faces is turned that way. One that does not draws as a plain post. */
        add({id:`dl-${id}-cad`,type:'symbol',minzoom:Math.max(minzoom,blockZoom-.2),filter:['all',isPoint,block.facing.has],layout:blockLayout(block,block.facing.rotate)});
        add({id:`dl-${id}-cad-plain`,type:'symbol',minzoom:Math.max(minzoom,blockZoom-.2),filter:['all',isPoint,['!',block.facing.has]],layout:blockLayout(block.plain||block,0)});
      }else add({id:`dl-${id}-cad`,type:'symbol',minzoom:Math.max(minzoom,blockZoom-.2),filter:isPoint,layout:blockLayout(block,['to-number',['get','rot'],0])});
    }else if(cadSym){
      add({id:`dl-${id}-cad`,type:'symbol',minzoom:Math.max(minzoom,12.8),filter:['==',['geometry-type'],'Point'],layout:{'icon-image':cadSym.key,'icon-size':['interpolate',['linear'],['zoom'],13,0.58,16,0.92,19,1.25],'icon-allow-overlap':true}});
    }
  }
  if(style.label){
    const parts=[];
    for(const part of String(style.label).split(/(\{\w+\})/)){
      const match=part.match(/^\{(\w+)\}$/);
      if(match)parts.push(['to-string',['coalesce',['get',match[1]],'']]);else if(part)parts.push(part);
    }
    add({id:`dl-${id}-lbl`,type:'symbol',minzoom:Math.max(minzoom,14),layout:{'text-field':parts.length===1?parts[0]:['concat',...parts],'text-font':FONT.regular,'text-size':11,'symbol-placement':spec.geom==='line'?'line':'point','text-offset':spec.geom==='line'?[0,-.9]:[0,-1.55],'text-allow-overlap':false,'text-optional':true},paint:{'text-color':style.colorField?'#00242E':color,'text-halo-color':'#fff','text-halo-width':2}});
  }
  return layers;
}
