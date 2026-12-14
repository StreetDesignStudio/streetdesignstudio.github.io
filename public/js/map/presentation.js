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
/* Zoom at which something `feet` on the ground reaches `minPx` on screen. */
export const trueZoom = (feet, minPx) => Math.log2(minPx * FT_PER_PX0 / feet);
/* ROMANS text of a CAD height in feet. Cap height is 0.708 of the em in the map font. */
export const textSize = (feet, minPx = 9, maxZoom = 22) => groundSize(feet / 0.708, minPx, 1, maxZoom);

/* AutoCAD block symbols (block-previews/signals/cad). Sizes are ground feet for the long side. */
const B = 'block-previews/signals/cad/';
export const SYMBOLS = Object.freeze({
  post: {key: 'blk-post', inline: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="40" fill="#ffffff" stroke="INK" stroke-width="11"/></svg>', ft: 2.2, min: 7, ink: INK.line},
  mutcd_sign: {key: 'blk-sign-post', svg: B + 'SN-SIGN-POST-DYN.svg', ft: 3.5, min: 14, stroke: 640, ink: INK.line},
  signpost: {key: 'blk-sign-post', svg: B + 'SN-SIGN-POST-DYN.svg', ft: 3.5, min: 14, stroke: 640, ink: INK.line},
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
  bus_stop: {key: 'blk-post', ft: 2.2, min: 9, ink: INK.line},
  bus_shelter: {key: 'blk-shelter', inline: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 50"><rect x="5" y="5" width="110" height="40" fill="none" stroke="INK" stroke-width="7"/><path d="M5 45 L5 5 L115 5" stroke="INK" stroke-width="12" fill="none"/></svg>', ft: 12, min: 12, ink: INK.mid},
  transit_station: {key: 'blk-shelter', ft: 12, min: 12, ink: INK.mid},
  bike_share: {key: 'blk-bike-rack', svg: B + 'SV-BIKE-RACK-DYN.svg', ft: 4, min: 9, ink: INK.mid},
  bollard: {key: 'blk-pole', svg: B + 'SV-POLE-DYN.svg', ft: 1.5, min: 7, ink: INK.mid},
  ev_charger: {key: 'blk-outlet', svg: B + 'SV-ELECTRIC-OUTLET.svg', ft: 2.5, min: 9, ink: INK.mid},
  railroad_crossing: {key: 'blk-rxr', svg: B + 'SV-RAILROAD-SIGN.svg', ft: 4, min: 11, ink: INK.line},
  crossing_guard: {key: 'blk-post', ft: 2.2, min: 9, ink: INK.line},
  street_tree: {key: 'blk-tree', svg: B + 'SV-TREE-E.svg', ft: 12, min: 9, ink: INK.green},
  park_tree: {key: 'blk-tree', svg: B + 'SV-TREE-E.svg', ft: 12, min: 9, ink: INK.green},
});
const ICON_PX = 32;   // natural size of a rasterized block, CSS px
export const iconSize = symbol => groundSize(symbol.ft, symbol.min, ICON_PX);

function recolor(svg, ink, stroke = 380) {
  return svg.replace(/<\?xml[^>]*\?>/, '').replace(/<rect fill="#ffffff"[^>]*\/>/i, '')
    /* Existing symbols are outlines (LADOT CAD Standards). Solid areas in a block act as masks. */
    .replace(/stroke:\s*#[0-9a-f]{6}/gi, `stroke: ${ink}`).replace(/fill:\s*#[0-9a-f]{6}/gi, 'fill: #ffffff')
    .replace(/stroke-width:\s*120/g, `stroke-width: ${stroke}`).replace(/INK/g, ink);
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
    const data = await rasterize(sized(recolor(text, symbol.ink, symbol.stroke)));
    const canvas = document.createElement('canvas'); canvas.width = data.width; canvas.height = data.height; canvas.getContext('2d').putImageData(data, 0, 0); SWATCH_URLS.set(symbol.key, canvas.toDataURL());
    if (!map.hasImage(symbol.key)) map.addImage(symbol.key, data, {pixelRatio: 2});
    loaded.add(symbol.key);
  }));
  return loaded;
}

/* Published map-data site. Regional street names come from the street data archive. */
const MAP_DATA = 'https://streetdesignstudio.github.io/streetdesign-map-data/';

/* Pavement marking kinds as drawn. Widths are true to the ground: crosswalk bars 24 in, crosswalk
 * lines and stop bars 12 in, lane lines 4 in, double yellow two 4 in lines 3 in apart (CA MUTCD 3A.05, 3B.16, 3B.18). */
const MARKINGS = {
  double_yellow: {sub: 'Centre lines', color: INK.yellow, groundFeet: .33, minPx: .55, gapFeet: .25, gapMinPx: .7, cap: 'butt'},
  lane_line: {sub: 'Lane lines', color: INK.mid, groundFeet: .33, minPx: .7, dasharray: [7, 10], cap: 'butt'},
  limit_line: {sub: 'Stop bars', color: INK.line, groundFeet: 1, minPx: 1.2, cap: 'butt'},
  crosswalk: {sub: 'Crosswalks', color: INK.line, groundFeet: 2, minPx: 1, cap: 'butt', opacity: .95},
  crosswalk_std: {sub: 'Crosswalks', color: INK.line, groundFeet: 1, minPx: 1, cap: 'butt', opacity: .95},
  mutcd_arrow: {sub: 'Arrows', color: INK.line, fillOpacity: .9, geom: 'polygon', minzoom: 16},
  pavement_legend: {sub: 'Legends', color: INK.line, geom: 'point', labelOnly: true, labelField: 'label', textFeet: 4, minPx: 7, minzoom: 17, allowOverlap: true},
  slow_street: {sub: 'Slow streets', color: INK.blue, width: 1.2, dasharray: [4, 3], minzoom: 14},
};
/* Route alignments published inside the markings file. They follow the street centerline, so they
 * are drawn thin, as routes, in their own rows. They are not pavement markings. */
const BUS_ROUTES = {bus_lane: {sub: 'Bus lane streets', color: INK.red, width: .9, dasharray: [6, 3], opacity: .8, minzoom: 12}};
const BIKE_ROUTES = {bikeway: {sub: 'City of LA bikeways', color: INK.green, width: .9, dasharray: [6, 3], opacity: .8, minzoom: 12, colorBy: null, colors: null}};
const DIMENSIONS = {
  lane_dim: {sub: 'Lane widths', color: INK.blue, width: .7}, lane_dim_lbl: {sub: 'Lane widths', color: INK.blue, textFeet: 3.6},
  curb_dim: {sub: 'Curb to curb', color: INK.blue, width: .7}, curb_dim_lbl: {sub: 'Curb to curb', color: INK.blue, textFeet: 3.6},
};
const kindOf = tile => Array.isArray(tile.filter) && tile.filter[0] === '==' && tile.filter[1]?.[1] === 'kind' ? tile.filter[2] : null;
/* One tile set per kind in the table. A kind the manifest does not list is read from the same archive. */
const pickKinds = table => base => {
  const tiles = base.tiles || [], first = tiles[0]; if (!first) return [];
  return Object.entries(table).map(([kind, style]) => {
    const listed = tiles.find(t => kindOf(t) === kind);
    return {...(listed || {...first, filter: ['==', ['get', 'kind'], kind]}), ...style};
  });
};
const restyle = (...styles) => base => (base.tiles || []).map((t, i) => ({...t, ...(styles[i] ?? styles[styles.length - 1])}));
/* Burbank and Pasadena base map (edition 2026-12-08-burpas-r1): every painted line was read from the 2020 county aerial
 * and sits in one archive. Each entry is [filter, style]; the widths follow the same ground sizes as MARKINGS. */
const kindIs = (...kinds) => kinds.length === 1 ? ['==', ['get', 'kind'], kinds[0]] : ['in', ['get', 'kind'], ['literal', kinds]];
const SOLID = ['==', ['get', 'pattern'], 'solid_white'], TWO_LINE = ['==', ['get', 'style'], 'two-line'], SCHOOL = ['==', ['get', 'style'], 'yellow_school'], YELLOW_BARS = ['==', ['get', 'style'], 'yellow_bars'];
const AERIAL_MARKINGS = [
  [kindIs('double_yellow'), MARKINGS.double_yellow],
  [kindIs('dashed_yellow'), {sub: 'Centre lines', color: INK.yellow, groundFeet: .33, minPx: .7, dasharray: [7, 10], cap: 'butt'}],
  [['all', kindIs('lane_line'), ['!', SOLID]], MARKINGS.lane_line],
  [['all', kindIs('lane_line'), SOLID], {...MARKINGS.lane_line, dasharray: null}],
  [kindIs('limit_line'), MARKINGS.limit_line],
  [kindIs('solid_yellow'), {sub: 'Centre lines', color: INK.yellow, groundFeet: .33, minPx: .7, cap: 'butt'}],
  [['all', kindIs('crosswalk'), ['!', TWO_LINE], ['!', SCHOOL], ['!', YELLOW_BARS]], MARKINGS.crosswalk],
  [['all', kindIs('crosswalk'), YELLOW_BARS], {...MARKINGS.crosswalk, color: INK.yellow}],
  [['all', kindIs('crosswalk'), SCHOOL], {...MARKINGS.crosswalk_std, color: INK.yellow}],
  [['all', kindIs('crosswalk'), TWO_LINE], MARKINGS.crosswalk_std],
  [kindIs('bike_lane'), {sub: 'Bike lane lines', color: INK.green, groundFeet: .5, minPx: .8, cap: 'butt'}],
  [kindIs('bus_lane'), {sub: 'Bus lane lines', color: INK.red, groundFeet: .5, minPx: .8, cap: 'butt'}],
  /* Arrows, legends and bike symbols from the drawn CAD base map, outlined true size from the standard blocks. */
  [kindIs('pavement_symbol'), {sub: 'Arrows and legends', color: INK.line, width: .8, minPx: .6, minzoom: 17}],
];
const CURB_PAINT = {red: INK.red, yellow: INK.yellow, green: INK.green, blue: INK.blue, white: INK.faint};
const AERIAL_CURB_PAINT = [[['all', kindIs('red_curb', 'curb_paint'), ['in', ['get', 'verification'],
  ['literal', ['observed_aerial', 'observed_streetview', 'agency_record_confirmed', 'cad_drawn']]]],
  {sub: 'Burbank and Pasadena', color: INK.red, colorBy: 'curb_color', colors: CURB_PAINT, width: 1.8, zoomWidth: true, opacity: .95, minzoom: 15}]];
const filtered = list => base => { const first = (base.tiles || [])[0]; return first ? list.map(([filter, style]) => ({...first, filter, ...style})) : []; };

/* Shared by the map and CAD. Preserve the full observations in the source downloads.
 * An inventory date or a nearby camera does not verify an individual asset. */
const field = key => ['upcase', ['to-string', ['coalesce', ['get', key], '']]];
const oneOf = (key, ...values) => ['in', field(key), ['literal', values]];
const UNCODED = ['', 'SIGN', 'GUIDE', 'D-SIGN', 'SIGN-OBS', 'SP', 'UNKNOWN', 'N/A', 'NONE', 'NULL'];
const REVIEW = ['CONFLICT', 'CONFLICTING', 'UNCONFIRMED', 'UNVERIFIED', 'NOT_VISIBLE', 'OBSTRUCTED', 'OCCLUDED',
  'GSV_META_ONLY', 'GSV_UNCONFIRMED', 'GSV_VEH_OCC', 'PROBABLE', 'RULE_INFERRED'];
const eligible = ['!', ['any', ...['v', 'verification', 'verification_state'].map(key => oneOf(key, ...REVIEW)),
  oneOf('src', 'MLY_3D_SIGN_BACK')]];
/* Some archives carry distinct inventory and equipment statuses. Require both for
 * County signs, even when one of them reports an active sign. A bus stop in the
 * shelter inventory needs evidence of a shelter, not just a project priority. */
const INVENTORY = {
  county_signals: oneOf('STATUS', 'ACTIVE'),
  socal_signs: ['all', oneOf('status', 'ACTIVE'), oneOf('sgn_status', 'OPERATING'), ['!', oneOf('sgn_code', ...UNCODED)]],
  socal_street_lights: oneOf('status', 'ACTIVE'),
  socal_intersection_control: ['all',
    oneOf('status', '', 'OPERATING', 'EXISTING', 'N/B FLASHER', 'E & W/B FLASHERS', 'W/B FLASHER', 'S/B FLASHER'),
    oneOf('gisstatus', '', 'ACTIVE'), oneOf('operationalstatus', '', 'OPERATIONAL')],
  socal_street_trees: oneOf('status_text', '', 'ACTIVE'),
  socal_parking_meters: oneOf('status', '', 'ACTIVE', 'A'),
  socal_transit_stops: oneOf('status_code', '', 'ACTIVE'),
  socal_bus_shelters: ['any',
    oneOf('add_shelter_status', 'EXISTING NON-AD SHELTER', 'EXISTING AD SHELTERS IN NEED OF UPGRADES',
      'EXISTING AD SHELTERS', 'EXISTING AD SHELTERS WITH PLANNED UPGRADES'),
    oneOf('existing_amenities', 'AD SHELTER', 'MARV. SHLTR', 'STOP ON METRO PROPERTY (METRO SHELTER)')],
};
export function inventoryFilter(id) {
  return Object.hasOwn(INVENTORY, id) ? ['all', eligible, INVENTORY[id]] : null;
}

/* Sign classes by reported code. A post by itself says nothing about its face. */
const label = field('label');
const starts = (...prefixes) => ['any', ...prefixes.map(p => ['==', ['slice', label, 0, p.length], p])];
const coded = ['!', ['in', label, ['literal', UNCODED]]];
/* The code only: a long description in brackets after the code is left to the record card. */
const rawLabel = ['to-string', ['coalesce', ['get', 'label'], '']];
const SIGN_CODE = ['case', ['all', ['>', ['length', rawLabel], 14], ['>', ['index-of', ' (', rawLabel], 0]], ['slice', rawLabel, 0, ['index-of', ' (', rawLabel]], rawLabel];
const codeIs = code => ['any', ['==', label, code], starts(code + ' ', code + '(')];
export const SIGN_CLASSES = [
  {sub: 'Stop signs', test: codeIs('R1-1')},
  {sub: 'Yield signs', test: codeIs('R1-2')},
  {sub: 'Speed limit signs', test: codeIs('R2-1')},
  {sub: 'Movement and control signs', test: starts('R1-3', 'R1-5', 'R3-', 'R4-', 'R5-', 'R6-', 'R9-', 'R10-')},
  {sub: 'Parking signs', test: starts('R7-', 'R8-', 'R26', 'R28', 'R30', 'R31', 'R32', 'R37', 'R38')},
  {sub: 'Warning signs', test: starts('W')},
  {sub: 'School signs', test: starts('S')},
];
const otherSign = ['!', ['any', ...SIGN_CLASSES.map(c => c.test)]];

function assets(types, {subs = {}} = {}) {
  return base => (base.tiles || []).flatMap(t => {
    // The other entry for the LA archive is an annotation pass over the same points.
    if (t.labelOnly) return [];
    if (t.sourceLayer === 'signal_arms') return types.includes('traffic_signal_head')
      ? [{...t, geom: 'line', sub: 'Burbank mast arms', minzoom: 16, color: INK.line, groundFeet: .8, minPx: .8, cap: 'butt'}] : [];
    return types.flatMap(type => {
      const filter = ['==', ['get', 'asset_type'], type];
      const tile = {...t, geom: 'point', sub: subs[type], minzoom: 16, filter, symbol: SYMBOLS[type], color: SYMBOLS[type]?.ink || INK.mid};
      if (type !== 'traffic_signal_head' || base.id !== 'burpas_assets') return [tile];
      // Pasadena's intersection coordinates do not locate poles or individual heads.
      const site = oneOf('asset', 'SIGNALIZED INTERSECTION');
      return [{...tile, sub: 'Pasadena signalized intersections', filter: ['all', filter, site], symbol: null, color: INK.blue},
        {...tile, sub: 'Burbank signal equipment', filter: ['all', filter, ['!', site]]}];
    });
  });
}
/* The sign and post block is drawn with its face line on the west side of the post, so it faces west at
 * zero rotation. Turning it clockwise by the bearing the sign faces plus 90 degrees points the face that way. */
const COMPASS = {N: 0, NE: 45, E: 90, SE: 135, S: 180, SW: 225, W: 270, NW: 315,
  NORTH: 0, NORTHEAST: 45, EAST: 90, SOUTHEAST: 135, SOUTH: 180, SOUTHWEST: 225, WEST: 270, NORTHWEST: 315,
  'NORTH EAST': 45, 'SOUTH EAST': 135, 'SOUTH WEST': 225, 'NORTH WEST': 315};
export const faceRotation = bearing => ['%', ['+', bearing, 90], 360];
/* Base map sign posts: `facing` is the compass bearing the sign faces. `rot` (direction of travel the sign
 * serves, counter-clockwise from east) is accepted as well: the sign faces back along it. */
const numeric = key => ['number', ['get', key], -1];
const validBearing = key => ['all', ['>=', numeric(key), 0], ['<', numeric(key), 360]];
const SIGN_HAS_FACE = ['any', validBearing('facing'), validBearing('rot')];
const SIGN_FACE = ['case', validBearing('facing'), numeric('facing'), ['-', 270, numeric('rot')]];
const direction = field('sgn_dir');
const compassBearing = ['match', direction, ...Object.entries(COMPASS).flat(), -1];
export function signBearing(p, agency = false) {
  const valid = v => Number.isFinite(v) && v >= 0 && v < 360;
  if (valid(p.facing)) return p.facing;
  if (agency) return COMPASS[String(p.sgn_dir || '').toUpperCase()] ?? null;
  return valid(p.rot) ? (630 - p.rot) % 360 : null;
}
/* Street data layers that record which way a sign faces. */
export const DATA_FACING = Object.freeze({
  socal_signs: {has: ['any', validBearing('facing'), oneOf('sgn_dir', ...Object.keys(COMPASS))],
    rotate: faceRotation(['case', validBearing('facing'), numeric('facing'), compassBearing])},
});
/* Signs: one block and one code label per post, by class. A post with no recorded facing draws as a plain
 * post, never as a sign facing an arbitrary way. */
function signs(base) {
  const first = (base.tiles || [])[0]; if (!first) return [];
  const shared = {url: first.url, sourceLayer: first.sourceLayer, maxzoom: first.maxzoom, sha256: first.sha256, bytes: first.bytes, bounds: first.bounds, geom: 'point'};
  const isSign = ['in', ['get', 'asset_type'], ['literal', ['mutcd_sign', 'signpost']]];
  return [...SIGN_CLASSES, {sub: 'Guide and other signs', test: otherSign}].flatMap(({sub, test}) => [
    {...shared, sub, minzoom: 16, filter: ['all', isSign, coded, test, SIGN_HAS_FACE], symbol: SYMBOLS.mutcd_sign, rotate: faceRotation(SIGN_FACE), color: INK.line},
    {...shared, sub, minzoom: 16, filter: ['all', isSign, coded, test, ['!', SIGN_HAS_FACE]], symbol: SYMBOLS.post, color: INK.line},
    {...shared, sub, minzoom: 17.6, filter: ['all', isSign, coded, test], labelOnly: true, labelExpr: SIGN_CODE, textFeet: 2.5, minPx: 8.5, color: INK.text, variableAnchor: true},
  ]);
}
const MAJOR = ['Primary', 'Secondary', 'Major', 'Major Highway', 'Arterial', 'Principal Arterial', 'Minor Arterial', 'Collector', 'Highway', 'Freeway', 'major', 'freeway'];
const NO_NAME = ['Driveway', 'Alley', 'Unpaved Road', 'Motorway/Truck Trail', 'Private', 'Walkway', 'Trail', 'Ramp', 'alley', 'private', 'ramp', 'other'];
const REGION_CENTERLINES = {url: MAP_DATA + 'data/layers/socal_centerlines.pmtiles', sourceLayer: 'socal_centerlines', maxzoom: 13};
const ROAD_CLASS = ['to-string', ['coalesce', ['get', 'road_class'], ['get', 'class'], '']], OUTSIDE_LA = ['!=', ['get', 'county'], 'Los Angeles'];
/* Street names: ROMANS, 20 degree oblique, 7.5 ft on major streets and 6.5 ft on minor streets. Close in, a name
 * moves off the roadway to the parkway side so it does not sit on striping. */
function streetNames(base) {
  const major = {textFeet: 7.5, minPx: 10, offsetFeet: 66}, minor = {textFeet: 6.5, minPx: 9, offsetFeet: 46};
  const style = {lineLabel: true, font: FONT.oblique, color: INK.street};
  /* Each name is drawn twice: along the centerline while the striping is too small to read, and at
     mid block beside the roadway once the text is at its true size. */
  const pair = (tile, size, minzoom, filter) => { const z = trueZoom(size.textFeet / 0.708, size.minPx); return [
    {...tile, ...style, ...size, offsetFeet: 0, minzoom, maxLabelZoom: z, filter},
    {...tile, ...style, ...size, minzoom: z, placement: 'line-center', filter}]; };
  const county = (base.tiles || []).flatMap(t => [
    ...pair({...t, sub: 'Los Angeles County', labelField: 'FullName'}, major, 13, ['!=', ['get', 'Type'], 'Minor']),
    ...pair({...t, sub: 'Los Angeles County', labelField: 'FullName'}, minor, 14.5, ['==', ['get', 'Type'], 'Minor'])]);
  const region = {...REGION_CENTERLINES, labelField: 'name', sub: 'Other counties'};
  return [...county,
    ...pair(region, major, 12.5, ['all', OUTSIDE_LA, ['in', ROAD_CLASS, ['literal', MAJOR]]]),
    ...pair(region, minor, 14.5, ['all', OUTSIDE_LA, ['!', ['in', ROAD_CLASS, ['literal', [...MAJOR, ...NO_NAME]]]]])];
}
/* Centerlines: the county file inside Los Angeles County, the regional file everywhere else, so no street is drawn twice. */
const centerlines = base => { const style = {color: INK.faint, width: .6, dasharray: [14, 4, 2, 4], cap: 'butt', opacity: .9};
  return [...(base.tiles || []).map(t => ({...t, ...style, sub: 'Los Angeles County'})), {...REGION_CENTERLINES, ...style, geom: 'line', minzoom: 12, sub: 'Other counties', filter: OUTSIDE_LA}]; };
/* Rule-derived hydrant and bus zones stay in the source download. Only the LADOT
 * records have evidence for a red curb. Their displayed position is modeled. */
function redCurb(base) {
  const first = (base.tiles || [])[0]; if (!first) return [];
  return [{...first, color: INK.red, width: 1.8, zoomWidth: true, opacity: .95, sub: 'Red curb, LADOT records',
    filter: ['all', kindIs('red_curb_cited'), oneOf('basis', 'AGENCY_RECORD')]}];
}
const plain = (style, sub) => base => (Array.isArray(base.tiles) ? base.tiles : base.tiles ? [base.tiles] : []).map(t => ({...t, ...style, sub}));

/* Reference layers: one entry per thing that can be drawn from the base map manifest. `from` is the manifest id. */
const REFERENCE = [
  {id: 'pavement_markings', from: 'pavement_markings', name: 'Pavement markings', tiles: pickKinds(MARKINGS)},
  {id: 'burpas_markings', from: 'burpas_markings', name: 'Pavement markings, Burbank and Pasadena', tiles: filtered(AERIAL_MARKINGS)},
  {id: 'curbs', from: 'curbs', name: 'Curb line', tiles: restyle({color: INK.line, width: 1.3, zoomWidth: true, sub: 'City of Los Angeles'})},
  {id: 'burpas_curbs', from: 'burpas_curbs', name: 'Curb line, Burbank and Pasadena', tiles: restyle({color: INK.line, width: 1.3, zoomWidth: true, sub: 'Burbank and Pasadena'})},
  {id: 'osm_kerbs', from: 'osm_kerbs', name: 'Curb line, OpenStreetMap', tiles: plain({color: INK.line, width: 1.1, zoomWidth: true}, 'Mapped by OpenStreetMap, outside agency coverage')},
  {id: 'back_sidewalk', from: 'back_sidewalk', name: 'Back of sidewalk', tiles: restyle({color: INK.soft, width: .8, zoomWidth: true, sub: 'City of Los Angeles'})},
  {id: 'burpas_back_sidewalk', from: 'burpas_back_sidewalk', name: 'Back of sidewalk, Burbank and Pasadena', tiles: restyle({color: INK.soft, width: .8, zoomWidth: true, sub: 'Burbank and Pasadena'})},
  {id: 'curb_ramps_standardized', from: 'curb_ramps_standardized', name: 'Curb ramps', tiles: restyle({color: INK.mid, width: .8, zoomWidth: true, sub: 'City of Los Angeles'})},
  {id: 'burpas_curb_ramps', from: 'burpas_curb_ramps', name: 'Curb ramps, Burbank and Pasadena', tiles: restyle({color: INK.mid, width: .8, zoomWidth: true, sub: 'Burbank and Pasadena'})},
  {id: 'ramp_inventory', from: 'ramp_inventory', name: 'Ramp inventory points', tiles: plain({color: INK.mid}, 'City inventory points (2017)')},
  {id: 'driveways', from: 'driveways', name: 'Driveways', tiles: restyle({color: INK.soft, width: .8, zoomWidth: true, sub: 'City of Los Angeles'}, {color: INK.soft, width: .6, zoomWidth: true, sub: 'City of Los Angeles'})},
  {id: 'burpas_driveways', from: 'burpas_driveways', name: 'Driveways, Burbank and Pasadena', tiles: restyle({color: INK.soft, width: .8, zoomWidth: true, sub: 'Burbank and Pasadena'})},
  {id: 'red_curb', from: 'red_curb', name: 'Red curb', tiles: redCurb},
  {id: 'burpas_curb_paint', from: 'burpas_markings', name: 'Curb paint, Burbank and Pasadena', tiles: filtered(AERIAL_CURB_PAINT)},
  {id: 'burpas_signals', from: 'burpas_assets', name: 'Traffic signals, Burbank and Pasadena', tiles: assets(['traffic_signal_head'], {subs: {traffic_signal_head: 'Burbank and Pasadena'}})},
  {id: 'burpas_lights', from: 'burpas_assets', name: 'Street lights, Burbank', tiles: assets(['streetlight'], {subs: {streetlight: 'Burbank'}})},
  {id: 'burpas_poles', from: 'burpas_assets', name: 'Utility poles, Burbank', tiles: assets(['utility_pole'], {subs: {utility_pole: 'Burbank'}})},
  {id: 'burpas_hydrants', from: 'burpas_assets', name: 'Fire hydrants, Burbank', tiles: assets(['fire_hydrant'], {subs: {fire_hydrant: 'Burbank'}})},
  {id: 'pasadena_curb_markings', from: 'pasadena_curb_markings', name: 'Curb markings, Pasadena', tiles: plain({color: INK.red, colorBy: 'curb_color', colors: CURB_PAINT, width: 1.6, zoomWidth: true}, 'Pasadena curb markings')},
  {id: 'street_names', from: 'county_street_centerlines', name: 'Street names', tiles: streetNames},
  {id: 'county_street_centerlines', from: 'county_street_centerlines', name: 'Street centerlines', tiles: centerlines},
  {id: 'signs', from: 'citywide_physical_assets', name: 'Signs', tiles: signs},
  {id: 'signals', from: 'citywide_physical_assets', name: 'Traffic signals', tiles: assets(['traffic_signal_head', 'traffic_signal_cabinet', 'pedestrian_signal_equipment'],
    {subs: {traffic_signal_head: 'Signal poles and heads', traffic_signal_cabinet: 'Controller cabinets', pedestrian_signal_equipment: 'Pedestrian heads'}})},
  {id: 'street_lights', from: 'citywide_physical_assets', name: 'Street lights', tiles: assets(['streetlight'], {subs: {streetlight: 'City of Los Angeles'}})},
  {id: 'parking_restrictions', from: 'parking_restrictions', name: 'Parking restrictions', tiles: restyle({color: INK.blue, width: 1.6, sub: 'Metered curb'}, {color: INK.yellow, width: 1.6, sub: 'Tow away, no stopping'}, {colorBy: null, colors: null, color: INK.text, textFeet: 3, textSize: null, sub: 'Regulation text'}, {color: INK.text, textFeet: 2.5, textSize: null, sub: 'Street sweeping text'})},
  {id: 'parking_meters', from: 'citywide_physical_assets', name: 'Parking meters', tiles: assets(['parking_meter'], {subs: {parking_meter: 'City of Los Angeles'}})},
  {id: 'bus_lanes', from: 'pavement_markings', name: 'Bus lanes', tiles: pickKinds(BUS_ROUTES)},
  {id: 'bikeways', from: 'pavement_markings', name: 'Bikeways', tiles: pickKinds(BIKE_ROUTES)},
  /* Bus stop posts are left to the regional transit stops layer: 85 percent of the City of Los Angeles posts
   * sit within 25 ft of a stop in that layer, so drawing both showed each stop twice. */
  {id: 'transit_furniture', from: 'citywide_physical_assets', name: 'Bus stop furniture', tiles: assets(['bus_bench', 'bus_shelter', 'transit_station', 'bike_share'],
    {subs: {bus_bench: 'Benches', bus_shelter: 'Shelters', transit_station: 'Stations', bike_share: 'Bike share docks'}})},
  {id: 'street_trees', from: 'street_trees', name: 'Street trees', tiles: base => (base.tiles || []).map(t => ({...t, colorBy: null, colors: null, symbol: SYMBOLS.street_tree, color: INK.green, sub: 'City of Los Angeles'}))},
  {id: 'utility_poles', from: 'citywide_physical_assets', name: 'Utility poles', tiles: assets(['utility_pole'])},
  {id: 'hydrants', from: 'citywide_physical_assets', name: 'Fire hydrants', tiles: assets(['fire_hydrant'])},
  {id: 'drainage', from: 'citywide_physical_assets', name: 'Catch basins and manholes', tiles: assets(['catch_basin', 'storm_manhole', 'sewer_manhole'], {subs: {catch_basin: 'Catch basins', storm_manhole: 'Storm drain manholes', sewer_manhole: 'Sewer manholes'}})},
  {id: 'other_roadside', from: 'citywide_physical_assets', name: 'Other roadside items', tiles: assets(['bollard', 'ev_charger', 'railroad_crossing', 'crossing_guard'], {subs: {bollard: 'Bollards', ev_charger: 'EV chargers', railroad_crossing: 'Railroad crossings', crossing_guard: 'Crossing guard posts'}})},
  {id: 'parcels', from: 'parcels', name: 'Parcel lines', tiles: restyle({color: INK.faint, fillOpacity: 0, sub: 'City of Los Angeles'}, {color: INK.faint, width: .6, zoomWidth: true, dasharray: [10, 3, 3, 3], opacity: .9, sub: 'City of Los Angeles'})},
  {id: 'parcel_labels', from: 'parcel_labels', name: 'Land use labels', tiles: restyle({colorBy: null, colors: null, color: INK.soft, textFeet: 3.6, textSize: null})},
  {id: 'alley_sidewalk_areas', from: 'alley_sidewalk_areas', name: 'Alley sidewalk areas', tiles: plain({color: INK.soft}, 'Alley sidewalks')},
  {id: 'sidewalk_inventory_areas', from: 'sidewalk_inventory_areas', name: 'Sidewalk inventory areas', tiles: plain({color: INK.soft}, 'Sidewalk inventory')},
  {id: 'dimensions', from: 'pavement_markings', name: 'Lane and curb dimensions', tiles: pickKinds(DIMENSIONS)},
];
/* Published layers that are left off the map: no use on a street base map, or a duplicate of a layer that is shown. */
export const NOT_SHOWN = Object.freeze({
  culver_water_areas: 'Not a street asset', culver_state_park_areas: 'Not a street asset', culver_freeway_areas: 'Not a street asset',
  noaa_lidar_tile_index: 'Index of survey tiles, not a street asset', noaa_dem_tile_index: 'Index of survey tiles, not a street asset',
  coverage_main_grid: 'Internal coverage check', osm_transport_areas: 'Sparse; the agency layers cover the same ground',
  sidewalk_compliance_parcels: 'Program record, not geometry', pavement_areas: 'Culver City only; curb line and back of sidewalk carry the same edges',
  block_areas: 'Culver City only; parcel lines carry the same edges',
});

/* Pavement marking layers (pavement_markings, burpas_markings), and the lane and curb dimensions, bus lane streets and
 * bikeway lines published inside the markings file, are
 * taken off the live map (2026-12-10). Their definitions above and their data stay; they come back by adding rows
 * and emptying OFF_LIVE. */
const OFF_LIVE = new Set(['pavement_markings', 'burpas_markings', 'dimensions', 'bus_lanes', 'bikeways']);
/* The panel: one row per asset. `ref` are reference layers above, `data` are street data layers (data/layers.json).
 * A row turns all of its members on and off together. Its members can be switched one by one inside the row. */
export const ROWS = [
  {group: 'Striping and curb', rows: [
    {id: 'curbs', name: 'Curb line', ref: ['curbs', 'burpas_curbs', 'osm_kerbs'], on: true, swatch: {color: INK.line, width: 2}},
    {id: 'back_sidewalk', name: 'Back of sidewalk', ref: ['back_sidewalk', 'burpas_back_sidewalk'], on: true, swatch: {color: INK.soft, width: 1}},
    {id: 'curb_ramps', name: 'Curb ramps', ref: ['curb_ramps_standardized', 'burpas_curb_ramps', 'ramp_inventory'], off: ['ramp_inventory'], on: true, swatch: {color: INK.mid, width: 1}},
    {id: 'driveways', name: 'Driveways', ref: ['driveways', 'burpas_driveways'], on: true, swatch: {color: INK.soft, width: 1}},
    {id: 'red_curb', name: 'Red curb and curb markings', ref: ['red_curb', 'burpas_curb_paint', 'pasadena_curb_markings'], on: true, swatch: {color: INK.red, width: 2}},
    {id: 'street_names', name: 'Street names', ref: ['street_names'], on: true, swatch: {text: 'Aa'}},
    {id: 'centerlines', name: 'Street centerlines', ref: ['county_street_centerlines'], swatch: {color: INK.faint, width: 1, dash: '6 2 1 2'}},
  ]},
  {group: 'Signs and signals', rows: [
    {id: 'signs', name: 'Signs', ref: ['signs'], data: ['socal_signs'], swatch: {symbol: 'mutcd_sign'}},
    {id: 'signals', name: 'Traffic signals', ref: ['signals', 'burpas_signals'], swatch: {symbol: 'traffic_signal_head'}},
    {id: 'control', name: 'Intersection control', data: ['socal_intersection_control'], swatch: {dot: INK.blue}},
    {id: 'street_lights', name: 'Street lights', ref: ['street_lights', 'burpas_lights'], data: ['socal_street_lights'], swatch: {symbol: 'streetlight'}},
  ]},
  {group: 'Traffic data', rows: [
    {id: 'volumes', name: 'Traffic volumes', data: ['socal_counts_combined'], swatch: {color: '#00574A', width: 2}},
    {id: 'speeds', name: '85th percentile speeds', data: ['socal_speeds_combined'], swatch: {color: '#C2551F', width: 2}},
    {id: 'tmc', name: 'Turning movement counts', data: ['lacity_tmc'], swatch: {dot: '#00242E'}},
    {id: 'walkbike', name: 'Walk and bike counts', data: ['ladot_walkbike'], swatch: {dot: '#1B795A'}},
  ]},
  {group: 'Parking', rows: [
    {id: 'parking_restrictions', name: 'Parking restrictions', ref: ['parking_restrictions'], data: ['socal_parking_regulations'], swatch: {color: INK.blue, width: 2}},
    {id: 'parking_meters', name: 'Parking meters', ref: ['parking_meters'], data: ['socal_parking_meters'], swatch: {symbol: 'parking_meter'}},
    {id: 'sweeping', name: 'Street sweeping', data: ['socal_street_sweeping'], swatch: {color: '#568CBB', width: 1, dash: '3 2'}},
  ]},
  {group: 'Transit and bikes', rows: [
    {id: 'bikeways', name: 'Bikeways', data: ['socal_bikeways'], swatch: {color: INK.green, width: 1, dash: '5 2'}},
    {id: 'transit_routes', name: 'Transit routes', data: ['socal_transit_routes'], swatch: {color: '#7A4FA0', width: 2}},
    {id: 'transit_stops', name: 'Transit stops and shelters', ref: ['transit_furniture'], data: ['socal_transit_stops', 'socal_bus_shelters'], swatch: {symbol: 'bus_bench'}},
  ]},
  {group: 'Roadside', rows: [
    {id: 'street_trees', name: 'Street trees', ref: ['street_trees'], data: ['socal_street_trees'], swatch: {symbol: 'street_tree'}},
    {id: 'utility_poles', name: 'Utility poles', ref: ['utility_poles', 'burpas_poles'], swatch: {symbol: 'utility_pole'}},
    {id: 'hydrants', name: 'Fire hydrants', ref: ['hydrants', 'burpas_hydrants'], swatch: {symbol: 'fire_hydrant'}},
    {id: 'drainage', name: 'Catch basins and manholes', ref: ['drainage'], swatch: {symbol: 'storm_manhole'}},
    {id: 'other_roadside', name: 'Other roadside items', ref: ['other_roadside'], swatch: {symbol: 'bollard'}},
  ]},
  {group: 'Property', rows: [
    {id: 'parcels', name: 'Parcel lines', ref: ['parcels'], data: ['socal_parcels'], swatch: {color: INK.faint, width: 1, dash: '5 2 2 2'}},
    {id: 'parcel_labels', name: 'Land use labels', ref: ['parcel_labels'], swatch: {text: 'Aa'}},
    {id: 'sidewalk_areas', name: 'Sidewalk areas', ref: ['alley_sidewalk_areas', 'sidewalk_inventory_areas'], swatch: {color: INK.soft, width: 1}},
  ]},
];
/* Short names for a street data layer when it is listed inside a row next to other members. */
export const DATA_MEMBER_NAMES = Object.freeze({
  socal_signs: 'Agency sign inventories', socal_street_lights: 'Agency inventories',
  socal_parking_regulations: 'Agency permit and restriction zones', socal_parking_meters: 'Agency meter inventories', socal_bikeways: 'Agency bikeway inventories',
  socal_transit_stops: 'Transit stops', socal_bus_shelters: 'Agency shelter inventories', socal_street_trees: 'Agency inventories', socal_parcels: 'Burbank and Pasadena',
});
/* Street data layers that a base map row already draws. They stay in the registry and in Sources and downloads. */
export const DATA_DRAWN_BY_BASE = Object.freeze(['socal_centerlines']);
/* Where a street data layer that no row names goes, by its registry group. */
export const DATA_GROUP_ROW = Object.freeze({volumes: 'volumes', speeds: 'speeds', tmc: 'tmc', active: 'walkbike', control: 'control', bikeways: 'bikeways'});
/* Block symbol for a street data point layer. */
export const DATA_SYMBOLS = Object.freeze({
  socal_signs: 'mutcd_sign', socal_street_lights: 'streetlight', socal_street_trees: 'street_tree', socal_bus_shelters: 'bus_shelter',
  socal_transit_stops: 'bus_stop', socal_parking_meters: 'parking_meter',
});
/* Old layer ids in saved links and presets, and what they open now. */
export const ALIASES = Object.freeze({
  citywide_physical_assets: ['signs', 'signals', 'street_lights', 'utility_poles', 'hydrants', 'drainage', 'transit_furniture', 'parking_meters', 'other_roadside'],
});
/* Members added to a row after links to the map were saved. A link that names none of them opens them with their older row mates. */
export const ADDED = Object.freeze({
  pavement_markings: ['burpas_markings'], curbs: ['burpas_curbs'], back_sidewalk: ['burpas_back_sidewalk'], curb_ramps_standardized: ['burpas_curb_ramps'],
  driveways: ['burpas_driveways'], red_curb: ['burpas_curb_paint'],
  signals: ['burpas_signals'], street_lights: ['burpas_lights'], utility_poles: ['burpas_poles'], hydrants: ['burpas_hydrants'],
});
const REF_ON = new Set(ROWS.flatMap(g => g.rows).filter(r => r.on).flatMap(r => (r.ref || []).filter(id => !(r.off || []).includes(id))));
export const DEFAULT_ON = REFERENCE.filter(i => REF_ON.has(i.id)).map(i => i.id);

/* Turn the published manifest into the reference layers the map can draw. Each keeps the source facts of the
 * manifest layer it comes from and gets a plain name and a drafting style. */
export function panelEntries(manifestLayers) {
  const base = new Map(manifestLayers.filter(l => l && l.id).map(l => [l.id, l])), out = [];
  const shared = new Map(); for (const item of REFERENCE) shared.set(item.from, (shared.get(item.from) || 0) + 1);
  for (const item of REFERENCE) {
    const source = base.get(item.from); if (!source || OFF_LIVE.has(item.id)) continue;
    const screened = /^burpas_/.test(item.from) || ['citywide_physical_assets', 'red_curb', 'driveways', 'curb_ramps_standardized'].includes(item.from);
    const tiles = item.tiles(source).map(t => screened ? {...t, filter: t.filter ? ['all', t.filter, eligible] : eligible} : t);
    out.push({...source, id: item.id, baseId: item.from, name: item.name, publishedName: source.name || source.title || source.id,
      tiles, count: shared.get(item.from) > 1 || screened ? undefined : source.count});
  }
  return out;
}
/* Published manifest layers that are left off the map, for the sources table. */
export function notShown(manifestLayers) {
  const used = new Set(REFERENCE.map(i => i.from));
  return manifestLayers.filter(l => l?.id && !used.has(l.id)).map(l => ({id: l.id, name: l.name || l.id, why: NOT_SHOWN[l.id] || 'Not yet assigned to an asset row'}));
}

export function swatchHTML(swatch, siteURL) {
  if (swatch?.symbol) {
    const url = swatchURL(SYMBOLS[swatch.symbol]?.key);
    return url ? `<img class="um-swatch um-swatch-block" src="${url}" alt="" width="18" height="18">` : '<span class="um-swatch um-swatch-box" aria-hidden="true"></span>';
  }
  if (swatch?.dot) return `<svg class="um-swatch" viewBox="0 0 22 10" width="22" height="10" aria-hidden="true"><circle cx="11" cy="5" r="3.4" fill="${swatch.dot}" stroke="#fff" stroke-width="1"/></svg>`;
  if (swatch?.text) return `<span class="um-swatch um-swatch-text" aria-hidden="true">${swatch.text}</span>`;
  const color = swatch?.color || INK.mid, width = swatch?.width || 1.5;
  return `<svg class="um-swatch" viewBox="0 0 22 10" width="22" height="10" aria-hidden="true"><line x1="1" y1="5" x2="21" y2="5" stroke="${color}" stroke-width="${width}"${swatch?.dash ? ` stroke-dasharray="${swatch.dash}"` : ''}/></svg>`;
}
