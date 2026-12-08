/* Map presentation: what the layer panel lists, in what order, under what names, and how
 * each layer is drawn. The published layer manifest (data/basemap-layers.json) stays the
 * data contract (tiles, sources, dates). This file decides only how it looks.
 *
 * Drafting basis: LADOT CAD Standards page 9 (text styles: ROMANS, street names with a
 * 20 degree oblique) and pages 10 to 12 (existing symbols drawn as outlines).
 */

export const FONT = Object.freeze({regular: ['Romans'], oblique: ['RomansOblique']});

/* Ink set. Plotted-sheet look: dark linework, grey reference lines, few accents. */
export const INK = Object.freeze({
  line: '#1F2933', mid: '#52606D', soft: '#7B8794', faint: '#A7B1BC',
  yellow: '#A9791C', green: '#2F7D55', red: '#B83232', blue: '#4A6FA5', text: '#243B53', street: '#0B5F6E'
});

/* Screen pixels per ground foot at zoom 0, latitude 34 (512 px tiles). px = 2^zoom / FT_PER_PX0. */
const FT_PER_PX0 = 212893;
/* Size that is true to the ground above the zoom where it would fall under minPx. */
export function groundSize(feet, minPx, divisor = 1, maxZoom = 22) {
  const zMin = Math.log2(minPx * FT_PER_PX0 / feet), top = Math.max(maxZoom, zMin + .01);
  return ['interpolate', ['exponential', 2], ['zoom'], zMin, minPx / divisor, top, feet * Math.pow(2, top) / FT_PER_PX0 / divisor];
}
/* ROMANS text of a CAD height in feet. Cap height is 0.708 of the em in the map font. */
export const textSize = (feet, minPx = 9, maxZoom = 22) => groundSize(feet / 0.708, minPx, 1, maxZoom);

/* AutoCAD block symbols (block-previews/signals/cad). Sizes are ground feet for the long side. */
const B = 'block-previews/signals/cad/';
export const SYMBOLS = Object.freeze({
  mutcd_sign: {key: 'blk-sign-post', svg: B + 'SN-SIGN-POST-DYN.svg', ft: 3.5, min: 10, ink: INK.line},
  signpost: {key: 'blk-sign-post', svg: B + 'SN-SIGN-POST-DYN.svg', ft: 3.5, min: 10, ink: INK.line},
  traffic_signal_head: {key: 'blk-signal', svg: B + 'SV-TRAFFIC-SIGNAL-BASE.svg', ft: 5, min: 13, ink: INK.line},
  traffic_signal_cabinet: {key: 'blk-controller', svg: B + 'SG-CONTROLLER-DYN.svg', ft: 4, min: 11, ink: INK.line},
  pedestrian_signal_equipment: {key: 'blk-ped-head', svg: B + 'SG-PED-HEAD-DYN.svg', ft: 4, min: 11, ink: INK.line},
  streetlight: {key: 'blk-light', svg: B + 'SV-LIGHT-POLE-DYN.svg', ft: 4, min: 10, ink: INK.mid},
  utility_pole: {key: 'blk-power-pole', svg: B + 'SV-POWER-POLE-DYN.svg', ft: 3, min: 9, ink: INK.mid},
  fire_hydrant: {key: 'blk-hydrant', svg: B + 'SV-FIRE-HYDRANT-DYN.svg', ft: 3.5, min: 10, ink: INK.red},
  catch_basin: {key: 'blk-catch-basin', inline: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 60"><rect x="6" y="6" width="88" height="48" fill="none" stroke="INK" stroke-width="7"/><path d="M6 54 L94 6 M6 6 L94 54" stroke="INK" stroke-width="5" fill="none"/></svg>', ft: 4, min: 9, ink: INK.mid},
  storm_manhole: {key: 'blk-mh-storm', svg: B + 'SV-MANHOLE-STORM-DRAIN.svg', ft: 3.5, min: 10, ink: INK.mid},
  sewer_manhole: {key: 'blk-mh-sewer', svg: B + 'SV-MANHOLE-SEWER.svg', ft: 3.5, min: 10, ink: INK.mid},
  parking_meter: {key: 'blk-meter', svg: B + 'SV-PARKING-METER-DYN.svg', ft: 2.5, min: 9, ink: INK.mid},
  bus_bench: {key: 'blk-bench', svg: B + 'SV-BUS-BENCH-DYN.svg', ft: 6, min: 10, ink: INK.mid},
  bus_stop: {key: 'blk-sign-post', svg: B + 'SN-SIGN-POST-DYN.svg', ft: 3.5, min: 10, ink: INK.line},
  bus_shelter: {key: 'blk-shelter', inline: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 50"><rect x="5" y="5" width="110" height="40" fill="none" stroke="INK" stroke-width="7"/><path d="M5 45 L5 5 L115 5" stroke="INK" stroke-width="12" fill="none"/></svg>', ft: 12, min: 12, ink: INK.mid},
  transit_station: {key: 'blk-shelter', ft: 12, min: 12, ink: INK.mid},
  bike_share: {key: 'blk-bike-rack', svg: B + 'SV-BIKE-RACK-DYN.svg', ft: 4, min: 9, ink: INK.mid},
  bollard: {key: 'blk-pole', svg: B + 'SV-POLE-DYN.svg', ft: 1.5, min: 7, ink: INK.mid},
  ev_charger: {key: 'blk-outlet', svg: B + 'SV-ELECTRIC-OUTLET.svg', ft: 2.5, min: 9, ink: INK.mid},
  railroad_crossing: {key: 'blk-rxr', svg: B + 'SV-RAILROAD-SIGN.svg', ft: 4, min: 11, ink: INK.line},
  crossing_guard: {key: 'blk-sign-post', ft: 3.5, min: 10, ink: INK.line},
  street_tree: {key: 'blk-tree', svg: B + 'SV-TREE-E.svg', ft: 12, min: 9, ink: INK.green},
  park_tree: {key: 'blk-tree', svg: B + 'SV-TREE-E.svg', ft: 12, min: 9, ink: INK.green},
});
const ICON_PX = 32;   // natural size of a rasterized block, CSS px
export const iconSize = symbol => groundSize(symbol.ft, symbol.min, ICON_PX);

function recolor(svg, ink) {
  return svg.replace(/<\?xml[^>]*\?>/, '').replace(/<rect fill="#ffffff"[^>]*\/>/i, '')
    /* Existing symbols are outlines (LADOT CAD Standards). Solid areas in a block act as masks. */
    .replace(/stroke:\s*#[0-9a-f]{6}/gi, `stroke: ${ink}`).replace(/fill:\s*#[0-9a-f]{6}/gi, 'fill: #ffffff')
    .replace(/stroke-width:\s*120/g, 'stroke-width: 380').replace(/INK/g, ink);
}
function rasterize(svgText) {
  return new Promise((resolve, reject) => {
    const image = new Image(), url = URL.createObjectURL(new Blob([svgText], {type: 'image/svg+xml'}));
    image.onload = () => {
      const size = ICON_PX * 2, canvas = document.createElement('canvas'); canvas.width = canvas.height = size;
      const ctx = canvas.getContext('2d'), ratio = (image.naturalWidth || 1) / Math.max(1, image.naturalHeight || 1);
      const w = ratio >= 1 ? size : size * ratio, h = ratio >= 1 ? size / ratio : size;
      ctx.drawImage(image, (size - w) / 2, (size - h) / 2, w, h); URL.revokeObjectURL(url);
      resolve(ctx.getImageData(0, 0, size, size));
    };
    image.onerror = () => { URL.revokeObjectURL(url); reject(Error('symbol')); };
    image.src = url;
  });
}
/* Block previews carry a viewBox but no size. Give them one so every browser rasterizes them. */
const sized = svg => /<svg[^>]*\swidth=/.test(svg) ? svg : svg.replace('<svg ', '<svg width="640" height="640" preserveAspectRatio="xMidYMid meet" ');

const SWATCH_URLS = new Map();
export const swatchURL = key => SWATCH_URLS.get(key) || '';
export async function preloadBlockSymbols(map, siteURL) {
  const loaded = new Set(), byKey = new Map();
  for (const symbol of Object.values(SYMBOLS)) if ((symbol.svg || symbol.inline) && !byKey.has(symbol.key)) byKey.set(symbol.key, symbol);
  await Promise.allSettled([...byKey.values()].map(async symbol => {
    if (map.hasImage(symbol.key)) { loaded.add(symbol.key); return; }
    const text = symbol.inline || await fetch(siteURL(symbol.svg)).then(r => { if (!r.ok) throw Error(r.status); return r.text(); });
    const data = await rasterize(sized(recolor(text, symbol.ink)));
    const canvas = document.createElement('canvas'); canvas.width = data.width; canvas.height = data.height; canvas.getContext('2d').putImageData(data, 0, 0); SWATCH_URLS.set(symbol.key, canvas.toDataURL());
    if (!map.hasImage(symbol.key)) map.addImage(symbol.key, data, {pixelRatio: 2});
    loaded.add(symbol.key);
  }));
  return loaded;
}

/* Pavement marking kinds as drawn. Bike lanes green, bus lanes red. */
const MARKINGS = {
  double_yellow: {color: INK.yellow, width: 1.1},
  lane_line: {color: INK.mid, width: .8, dasharray: [7, 10]},
  limit_line: {color: INK.line, width: 2.1},
  crosswalk: {color: INK.line, width: 1.4, opacity: .95},
  crosswalk_std: {color: INK.line, width: 1.4, opacity: .95},
  bikeway: {color: INK.green, width: 1.5, colorBy: null, colors: null},
  bus_lane: {color: INK.red, width: 1.9},
  mutcd_arrow: {color: INK.line, fillOpacity: .9},
  pavement_legend: {color: INK.line, textFeet: 4},
  slow_street: {color: INK.blue, width: 1.2, dasharray: [4, 3]},
};
const DIMENSIONS = {
  lane_dim: {color: INK.blue, width: .7}, lane_dim_lbl: {color: INK.blue, textFeet: 3.6},
  curb_dim: {color: INK.blue, width: .7}, curb_dim_lbl: {color: INK.blue, textFeet: 3.6},
};
const kindOf = tile => Array.isArray(tile.filter) && tile.filter[0] === '==' && tile.filter[1]?.[1] === 'kind' ? tile.filter[2] : null;
const pickKinds = table => base => (base.tiles || []).filter(t => kindOf(t) in table).map(t => ({...t, ...table[kindOf(t)]}));
const restyle = (...styles) => base => (base.tiles || []).map((t, i) => ({...t, ...(styles[i] ?? styles[styles.length - 1])}));

function assets(types, {labels = false} = {}) {
  return base => {
    const first = (base.tiles || [])[0]; if (!first) return [];
    const shared = {url: first.url, sourceLayer: first.sourceLayer, maxzoom: first.maxzoom, sha256: first.sha256, bytes: first.bytes, bounds: first.bounds, geom: 'point'};
    const tiles = types.map(type => ({...shared, minzoom: 16, filter: ['==', ['get', 'asset_type'], type], symbol: SYMBOLS[type], color: SYMBOLS[type]?.ink || INK.mid}));
    if (labels) tiles.push({...shared, minzoom: 19, labelOnly: true, labelField: 'label', textFeet: 2.5, textOffset: [0, -1.1], color: INK.text,
      filter: ['all', ['in', ['get', 'asset_type'], ['literal', types]], ['!', ['in', ['get', 'label'], ['literal', ['SIGN', 'GUIDE', 'D-SIGN', 'SIGN-OBS', 'SIG', 'PED', '']]]]]});
    return tiles;
  };
}
function streetNames(base) {
  const lines = (base.tiles || []).map(t => ({...t, color: INK.faint, width: .6, dasharray: [14, 4, 2, 4], cap: 'butt', opacity: .9}));
  const names = (base.tiles || []).flatMap(t => [
    {...t, lineLabel: true, labelField: 'FullName', font: FONT.oblique, textFeet: 7.5, minPx: 10, minzoom: 14, color: INK.street, filter: ['!=', ['get', 'Type'], 'Minor']},
    {...t, lineLabel: true, labelField: 'FullName', font: FONT.oblique, textFeet: 6.5, minPx: 9, minzoom: 15.5, color: INK.street, filter: ['==', ['get', 'Type'], 'Minor']},
  ]);
  return [...lines, ...names];
}

/* The panel. Order is the order of use on a signing and striping base map. */
export const PANEL = [
  {group: 'Traffic', items: [
    {id: 'pavement_markings', from: 'pavement_markings', name: 'Pavement markings', on: true, tiles: pickKinds(MARKINGS), swatch: {color: INK.line, width: 2}},
    {id: 'markings_recon', from: 'markings_recon', name: 'Aerial markings (Burbank + Pasadena)', on: true, tiles: base => base.tiles || [], swatch: {color: '#D97706', width: 2}},
    {id: 'signs', from: 'citywide_physical_assets', name: 'Signs and posts', on: true, tiles: assets(['mutcd_sign', 'signpost'], {labels: true}), swatch: {symbol: 'mutcd_sign'}},
    {id: 'signals', from: 'citywide_physical_assets', name: 'Traffic signals', on: true, tiles: assets(['traffic_signal_head', 'traffic_signal_cabinet', 'pedestrian_signal_equipment']), swatch: {symbol: 'traffic_signal_head'}},
    {id: 'curbs', from: 'curbs', name: 'Curb line', on: true, tiles: restyle({color: INK.line, width: 1.3, zoomWidth: true}), swatch: {color: INK.line, width: 2}},
    {id: 'curb_recon', from: 'curb_recon', name: 'Aerial curbs & return ARCs (Burbank + Pasadena)', on: true, tiles: base => base.tiles || [], swatch: {color: '#00574A', width: 2}},
    {id: 'back_sidewalk', from: 'back_sidewalk', name: 'Back of sidewalk', on: true, tiles: restyle({color: INK.soft, width: .8, zoomWidth: true}), swatch: {color: INK.soft, width: 1}},
    {id: 'sidewalks_recon', from: 'sidewalks_recon', name: 'Aerial sidewalks (Burbank + Pasadena)', on: true, tiles: base => base.tiles || [], swatch: {color: INK.soft, width: 1}},
    {id: 'curb_ramps_standardized', from: 'curb_ramps_standardized', name: 'Curb ramps', on: true, tiles: restyle({color: INK.mid, width: .8, zoomWidth: true}), swatch: {color: INK.mid, width: 1}},
    {id: 'curb_ramps_recon', from: 'curb_ramps_recon', name: 'Aerial curb ramps (Burbank + Pasadena)', on: true, tiles: base => base.tiles || [], swatch: {color: '#0F766E', width: 1.5}},
    {id: 'driveways', from: 'driveways', name: 'Driveways', on: true, tiles: restyle({color: INK.soft, width: .8, zoomWidth: true}, {color: INK.soft, width: .6, zoomWidth: true}), swatch: {color: INK.soft, width: 1}},
    {id: 'driveways_recon', from: 'driveways_recon', name: 'Aerial driveways (Burbank + Pasadena)', on: true, tiles: base => base.tiles || [], swatch: {color: '#C2410C', width: 1.5}},
    {id: 'county_street_centerlines', from: 'county_street_centerlines', name: 'Centerlines and street names', on: true, tiles: streetNames, swatch: {color: INK.faint, width: 1, dash: '6 2 1 2'}},
  ]},
  {group: 'Curb use', items: [
    {id: 'red_curb', from: 'red_curb', name: 'Red curb', on: true, tiles: restyle({color: INK.red, width: 1.8, zoomWidth: true, opacity: .95}), swatch: {color: INK.red, width: 2}},
    {id: 'parking_restrictions', from: 'parking_restrictions', name: 'Parking restrictions', tiles: restyle({color: INK.blue, width: 1.6}, {color: INK.yellow, width: 1.6}, {colorBy: null, colors: null, color: INK.text, textFeet: 3, textSize: null}, {color: INK.text, textFeet: 2.5, textSize: null}), swatch: {color: INK.blue, width: 2}},
    {id: 'parking_meters', from: 'citywide_physical_assets', name: 'Parking meters', tiles: assets(['parking_meter']), swatch: {symbol: 'parking_meter'}},
  ]},
  {group: 'Roadside', items: [
    {id: 'street_lights', from: 'citywide_physical_assets', name: 'Street lights', tiles: assets(['streetlight']), swatch: {symbol: 'streetlight'}},
    {id: 'utility_poles', from: 'citywide_physical_assets', name: 'Utility poles', tiles: assets(['utility_pole']), swatch: {symbol: 'utility_pole'}},
    {id: 'hydrants', from: 'citywide_physical_assets', name: 'Fire hydrants', tiles: assets(['fire_hydrant']), swatch: {symbol: 'fire_hydrant'}},
    {id: 'drainage', from: 'citywide_physical_assets', name: 'Catch basins and manholes', tiles: assets(['catch_basin', 'storm_manhole', 'sewer_manhole']), swatch: {symbol: 'storm_manhole'}},
    {id: 'transit_furniture', from: 'citywide_physical_assets', name: 'Bus stops and furniture', tiles: assets(['bus_stop', 'bus_bench', 'bus_shelter', 'transit_station', 'bike_share']), swatch: {symbol: 'bus_bench'}},
    {id: 'street_trees', from: 'street_trees', name: 'Street trees', tiles: base => (base.tiles || []).map(t => ({...t, colorBy: null, colors: null, symbol: SYMBOLS.street_tree, color: INK.green})), swatch: {symbol: 'street_tree'}},
  ]},
  {group: 'Property', items: [
    {id: 'parcels', from: 'parcels', name: 'Parcel lines', tiles: restyle({color: INK.faint, fillOpacity: 0}, {color: INK.faint, width: .6, zoomWidth: true, dasharray: [10, 3, 3, 3], opacity: .9}), swatch: {color: INK.faint, width: 1, dash: '5 2 2 2'}},
    {id: 'parcel_labels', from: 'parcel_labels', name: 'Land use labels', tiles: restyle({colorBy: null, colors: null, color: INK.soft, textFeet: 3.6, textSize: null}), swatch: {text: 'Aa'}},
  ]},
  {group: 'Dimensions', items: [
    {id: 'dimensions', from: 'pavement_markings', name: 'Lane and curb dimensions', tiles: pickKinds(DIMENSIONS), swatch: {color: INK.blue, width: 1}},
    {id: 'coverage_recon', from: 'coverage_recon', name: 'Aerial verification coverage & occlusion', tiles: base => base.tiles || [], swatch: {color: '#16A34A', width: 1.5}},
  ]},
];
const OTHER_ASSETS = ['bollard', 'ev_charger', 'railroad_crossing', 'crossing_guard'];
/* Plain names for the remaining published layers, listed under More layers. */
const MORE_NAMES = {
  ramp_inventory: 'Ramp inventory points', alley_sidewalk_areas: 'Alley sidewalk areas', pavement_areas: 'Pavement areas (Culver City)',
  block_areas: 'Blocks (Culver City)', culver_freeway_areas: 'Freeway areas (Culver City)', culver_water_areas: 'Water (Culver City)',
  culver_state_park_areas: 'State park (Culver City)', osm_kerbs: 'OpenStreetMap kerbs', osm_transport_areas: 'OpenStreetMap transport areas',
  pasadena_curb_markings: 'Curb markings (Pasadena)', sidewalk_inventory_areas: 'Sidewalk inventory areas',
  sidewalk_compliance_parcels: 'Sidewalk compliance parcels', noaa_lidar_tile_index: 'LiDAR tile index', noaa_dem_tile_index: 'DEM tile index',
  coverage_main_grid: 'Source coverage grid',
};
/* Old layer ids in saved links and presets, and what they open now. */
export const ALIASES = Object.freeze({
  citywide_physical_assets: ['signs', 'signals', 'street_lights', 'utility_poles', 'hydrants', 'drainage', 'transit_furniture', 'parking_meters', 'other_roadside'],
});
export const DEFAULT_ON = PANEL.flatMap(g => g.items).filter(i => i.on).map(i => i.id);

/* Turn the published manifest into the ordered list the panel shows. Each entry keeps the
 * source facts of the layer it comes from and gets a plain name and a drafting style. */
export function panelEntries(manifestLayers) {
  const base = new Map(manifestLayers.filter(l => l && l.id).map(l => [l.id, l])), used = new Set(), out = [];
  for (const {group, items} of PANEL) for (const item of items) {
    const source = base.get(item.from); if (!source) continue; used.add(item.from);
    const split = item.id !== item.from || PANEL.flatMap(g => g.items).filter(i => i.from === item.from).length > 1;
    out.push({...source, id: item.id, baseId: item.from, name: item.name, publishedName: source.name || source.title || source.id,
      group, swatch: item.swatch, tiles: item.tiles(source), count: split ? undefined : source.count, color: item.swatch?.color || source.color});
  }
  const roadside = base.get('citywide_physical_assets');
  if (roadside) out.push({...roadside, id: 'other_roadside', baseId: 'citywide_physical_assets', name: 'Other roadside items', publishedName: roadside.name,
    group: 'More layers', swatch: {symbol: 'bollard'}, tiles: assets(OTHER_ASSETS)(roadside), count: undefined});
  for (const layer of manifestLayers) {
    if (!layer?.id || used.has(layer.id)) continue;
    out.push({...layer, baseId: layer.id, name: MORE_NAMES[layer.id] || layer.name || layer.id, publishedName: layer.name || layer.id, group: 'More layers',
      swatch: {color: INK.soft, width: 1}, tiles: (Array.isArray(layer.tiles) ? layer.tiles : layer.tiles ? [layer.tiles] : []).map(t => ({...t, color: INK.soft})), color: INK.soft});
  }
  return out;
}

export function swatchHTML(swatch, siteURL) {
  if (swatch?.symbol) {
    const url = swatchURL(SYMBOLS[swatch.symbol]?.key);
    return url ? `<img class="um-swatch um-swatch-block" src="${url}" alt="" width="18" height="18">` : '<span class="um-swatch um-swatch-box" aria-hidden="true"></span>';
  }
  if (swatch?.text) return `<span class="um-swatch um-swatch-text" aria-hidden="true">${swatch.text}</span>`;
  const color = swatch?.color || INK.mid, width = swatch?.width || 1.5;
  return `<svg class="um-swatch" viewBox="0 0 22 10" width="22" height="10" aria-hidden="true"><line x1="1" y1="5" x2="21" y2="5" stroke="${color}" stroke-width="${width}"${swatch?.dash ? ` stroke-dasharray="${swatch.dash}"` : ''}/></svg>`;
}
