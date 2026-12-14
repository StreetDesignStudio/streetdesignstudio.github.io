/* A selected feature describes a source observation. Keep its identifier, evidence
 * and date separate from the map edition and any modeled display geometry. */
import {signBearing} from './presentation.js?v=20261214c';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const has = v => v !== undefined && v !== null && String(v).trim() !== '' && !/^(null|none|unknown|n\/a|nan)$/i.test(String(v).trim());
const SMALL = new Set(['and', 'or', 'of', 'the', 'at', 'to', 'in', 'on', 'for', 'by', 'de', 'del', 'la', 'las', 'los', 'el']);
const KEEP_UPPER = /^(?:[NSEW]|NE|NW|SE|SW|NB|SB|EB|WB|LA|US|SR|PCH|ADA|LED|AM|PM|APN|II|III|IV|[A-Z]\d+.*|\d+[A-Z]{1,2})$/;
const SUFFIX = {AV: 'Avenue', AVE: 'Avenue', BL: 'Boulevard', BLVD: 'Boulevard', ST: 'Street', DR: 'Drive', RD: 'Road', PL: 'Place', CT: 'Court', LN: 'Lane', WY: 'Way', HWY: 'Highway', PKWY: 'Parkway', TER: 'Terrace', CIR: 'Circle'};
/* "W 22ND ST" reads "W 22nd Street". */
export function streetCase(value) {
  if (!has(value)) return '';
  const words = String(value).trim().split(/\s+/);
  return words.map((w, i) => {
    const u = w.toUpperCase();
    if (i === words.length - 1 && SUFFIX[u.replace(/\.$/, '')] && words.length > 1) return SUFFIX[u.replace(/\.$/, '')];
    if (/^\d+(ST|ND|RD|TH)$/.test(u)) return u.toLowerCase();
    if (KEEP_UPPER.test(u) && u.length <= 3) return u;
    if (i && SMALL.has(u.toLowerCase())) return u.toLowerCase();
    return u.charAt(0) + u.slice(1).toLowerCase();
  }).join(' ');
}
/* "bike_path" or "TIME LIMITED EXCEPT BY PERMIT" reads as a sentence. */
export function sentence(value) {
  if (!has(value)) return '';
  const t = String(value).replace(/_/g, ' ').trim();
  const lower = t === t.toUpperCase() || t === t.toLowerCase() ? t.toLowerCase() : t;
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}
const feet = v => has(v) && Number.isFinite(+v) ? `${(+v).toLocaleString(undefined, {maximumFractionDigits: 1})} ft` : '';
const COMPASS = {N: 'North', S: 'South', E: 'East', W: 'West', NE: 'Northeast', NW: 'Northwest', SE: 'Southeast', SW: 'Southwest', NB: 'Northbound', SB: 'Southbound', EB: 'Eastbound', WB: 'Westbound'};
const POINTS = ['North', 'Northeast', 'East', 'Southeast', 'South', 'Southwest', 'West', 'Northwest'];
/* A compass letter or a bearing in degrees, in words. */
const compass = v => !has(v) ? '' : COMPASS[String(v).toUpperCase()] || (Number.isFinite(v) && v >= 0 && v < 360 ? POINTS[Math.round(v / 45) % 8] : '');
function signDirection(p, agency = false) {
  const angle = signBearing(p, agency);
  return angle == null ? 'Direction unavailable' : `${compass(angle)} (${angle}°)`;
}
/* The layer publisher is a fallback for layers with a single source. */
const PUBLISHERS = {curbs: 'LA Bureau of Engineering',
  back_sidewalk: 'LA Bureau of Engineering', driveways: 'LA Bureau of Engineering', curb_ramps_standardized: 'LA Bureau of Engineering ramp inventory', ramp_inventory: 'LA Bureau of Engineering ramp inventory',
  street_trees: 'StreetsLA and Recreation and Parks', parcels: 'LA County Assessor parcels', parcel_labels: 'LA County Assessor parcels',
  county_street_centerlines: 'LA County street centerlines', osm_kerbs: 'OpenStreetMap contributors', pasadena_curb_markings: 'City of Pasadena'};
/* Plain names for the kinds counted in a view summary. */
const KINDS = {signalized_intersection: 'Signalized intersections', traffic_signal_head: 'Traffic signal equipment', pedestrian_signal_equipment: 'Pedestrian signal equipment',
  double_yellow: 'Double yellow centre lines', lane_line: 'Lane lines', limit_line: 'Stop bars', crosswalk: 'Crosswalks, ladder', crosswalk_std: 'Crosswalks, two lines', mutcd_arrow: 'Pavement arrows',
  pavement_legend: 'Pavement legends', slow_street: 'Slow streets', bus_lane: 'Bus lane streets', bikeway: 'Bikeways', lane_dim: 'Lane width dimensions', lane_dim_lbl: 'Lane width labels', curb_dim: 'Curb to curb dimensions',
  curb_dim_lbl: 'Curb to curb labels', red_curb_cited: 'Red curb', red_curb_hydrant: 'Red curb at hydrants', red_curb_bus: 'Red curb at bus zones', side: 'Driveway sides', x: 'Driveway aprons', meter: 'Metered curb',
  tans: 'Tow away, no stopping', lbl_meter: 'Meter text', lbl_tans: 'Tow away text', lbl_sweep: 'Street sweeping text', lbl_ppd: 'Permit district text', lbl_reg: 'Regulation text', mutcd_sign: 'Signs', signpost: 'Signs',
  dashed_yellow: 'Broken yellow centre lines', bike_lane: 'Bike lane lines', red_curb: 'Red curb', curb_paint: 'Painted curb', curb_face: 'Curb line', curb_return: 'Curb returns', median: 'Median curbs',
  island: 'Island curbs', back_sidewalk: 'Back of sidewalk', curb_ramp: 'Curb ramps', driveway: 'Driveways'};
export const kindName = kind => KINDS[kind] || RAMPS[kind] || (ASSETS[kind] ? ASSETS[kind] + 's' : sentence(kind));

/* Common sign codes in words (CA MUTCD). Anything else is shown by its code. */
const SIGN_NAMES = [
  [/^R1-1\b/, 'Stop sign'], [/^R1-2\b/, 'Yield sign'], [/^R1-3P?\b/, 'All-way plaque'], [/^R2-1\b/, 'Speed limit sign'], [/^R3-1\b/, 'No right turn sign'],
  [/^R3-2\b/, 'No left turn sign'], [/^R3-4\b/, 'No U-turn sign'], [/^R3-5[LR]?\b/, 'Turn lane sign'], [/^R3-7[LR]?\b/, 'Lane must turn sign'], [/^R3-8\b/, 'Lane use sign'],
  [/^R4-7\b/, 'Keep right sign'], [/^R5-1\b/, 'Do not enter sign'], [/^R5-1A\b/, 'Wrong way sign'], [/^R6-[12]\b/, 'One way sign'],
  [/^R(?:[78]-|2[68]|3[01278])/, 'Parking sign'], [/^R10-/, 'Signal sign'], [/^R9-/, 'Pedestrian sign'], [/^W11-2\b/, 'Pedestrian crossing warning sign'],
  [/^W11-1\b/, 'Bicycle warning sign'], [/^W3-1\b/, 'Stop ahead sign'], [/^W3-3\b/, 'Signal ahead sign'], [/^S1-1\b/, 'School crossing sign'],
  [/^SW?\d/, 'School sign'], [/^W\d/, 'Warning sign'], [/^R(?:\d|-LA-\d)/, 'Regulatory sign'], [/^[DGM]\d/, 'Guide sign'],
];
export function signName(code) {
  const c = String(code || '').trim().toUpperCase();
  const name = SIGN_NAMES.find(([re]) => re.test(c))?.[1] || 'Sign';
  const speed = c.match(/^R2-1\s+\(?(\d{1,3})\s*MPH\)?$/);
  return speed ? `Speed limit ${speed[1]} mph` : name;
}
/* Negative evidence takes priority over a publisher, a camera tag or an older
 * positive observation. A computer-vision match can be near a different asset. */
export function basisOf(p) {
  const tags = [p.verification, p.verification_state, p.v, p.provenance, p.basis, p.src].filter(has).map(v => String(v).toLowerCase());
  const includes = (...values) => values.some(v => tags.includes(v));
  if (includes('conflict', 'conflicting') || p.conflict === true) return 'Review needed. The sources conflict.';
  if (includes('gsv_meta_only')) return 'Street View metadata only. Asset presence remains unverified.';
  if (includes('gsv_veh_occ')) return 'A vehicle blocked the Street View image. Asset presence remains unverified.';
  if (includes('gsv_unconfirmed')) return 'The Street View check did not detect this asset. Its presence remains unresolved.';
  if (includes('not_visible', 'obstructed', 'occluded')) return 'The asset was obscured or outside the image. Review needed.';
  if (includes('unconfirmed', 'unverified', 'flagged')) return 'Review needed. The record lacks confirmation.';
  if (includes('mly_3d_sign_back')) return 'Only the back of the sign was detected. The face and code remain unverified.';
  if (includes('probable')) return 'Possible feature. The image evidence is inconclusive.';
  if (includes('rule_inferred', 'estimated')) return 'Estimated from a rule. The geometry does not establish visible paint.';
  if (includes('cad_basemap', 'cad_drawn')) return 'Drawn on a CAD base map.';
  if (includes('agency_record_confirmed')) return 'The source reports an agency record with supporting imagery.';
  if (includes('gsv_mly_cv')) return 'Street View and Mapillary detections near this point.';
  if (includes('gsv_cv')) return 'Automated Street View detection near this point.';
  if (includes('mly_3d') || tags.some(v => /^(?:mly_3d_|mapillary )/.test(v))) return 'Mapillary detection near this point.';
  if (includes('observed_streetview')) return 'Observed in street-level imagery.';
  if (includes('observed_aerial', 'aerial', 'aerial_paint_match', 'aerial_paint_read')) return 'Interpreted from aerial imagery.';
  if (includes('reconstructed', 'modeled', 'model')) return 'Modeled geometry.';
  if (includes('agency_record', 'ladwp_parkway') || tags.some(v => /^(?:nla_\d+|la_boe_\d+|ladot\b|la metro\b)/.test(v))) return 'Agency inventory record.';
  return '';
}
const ARROWS = {left: 'Left turn arrow', right: 'Right turn arrow', through: 'Through arrow', straight: 'Through arrow', thru: 'Through arrow', left_through: 'Left and through arrow',
  through_left: 'Left and through arrow', right_through: 'Right and through arrow', through_right: 'Right and through arrow', uturn: 'U-turn arrow', merge: 'Lane drop arrow'};
const RAMPS = {'RMP-DIAG-CORNER': 'Diagonal corner curb ramp', 'RMP-PERP-SINGLE': 'Perpendicular curb ramp', 'RMP-PERP-DUAL': 'Pair of perpendicular curb ramps', 'RMP-PARALLEL': 'Parallel curb ramp'};
const ASSETS = {mutcd_sign: 'Sign', signpost: 'Sign', traffic_signal_head: 'Traffic signal', traffic_signal_cabinet: 'Signal controller cabinet', pedestrian_signal_equipment: 'Pedestrian signal',
  streetlight: 'Street light', utility_pole: 'Utility pole', fire_hydrant: 'Fire hydrant', catch_basin: 'Catch basin', storm_manhole: 'Storm drain manhole', sewer_manhole: 'Sewer manhole',
  parking_meter: 'Parking meter', bus_bench: 'Bus bench', bus_stop: 'Bus stop', bus_shelter: 'Bus shelter', transit_station: 'Transit station', bike_share: 'Bike share dock', bollard: 'Bollard',
  ev_charger: 'EV charger', railroad_crossing: 'Railroad crossing', crossing_guard: 'Crossing guard post', street_tree: 'Street tree', park_tree: 'Park tree'};
const blockName = s => String(s || '').replace(/^CT-A24A-TYPE-/, 'Caltrans A24A Type ').replace(/-([LR])$/, ' ($1)');

/* Burbank and Pasadena base map: the city, the imagery date and how sure the reading is, in words. */
const cityOf = p => has(p.jurisdiction) ? `City of ${streetCase(p.jurisdiction)}` : '';
const FLAGS = {partial_tree_occlusion: 'partly under trees', low_confidence: 'weak edge in the image', non_tangent: 'return does not meet the curb line smoothly', compound_arc_2: 'two-radius return'};
const flagsOf = p => String(p.flags || '').split(',').map(f => FLAGS[f.trim()]).filter(Boolean).join(', ') || 'check against the aerial';
const seenRows = p => [
  ['Geometry', p.basis === 'cad_basemap' ? 'CAD reference' : p.method === 'gap_profile' ? 'Gap filled from aerial imagery'
    : p.basis === 'aerial' || p.verification === 'observed_aerial' ? 'Image interpretation' : ''],
  ['Position check', p.qc_status === 'flagged' ? flagsOf(p) : ''],
];
const POSITIONS = {parkway: 'Modeled parkway position', corner_parkway: 'Grouped at a modeled corner position', curb_flush: 'Aligned to the curb'};
/* Title, sub-title and rows for a base map feature. Rows are [label, value]; empty values are dropped. */
function describeReference(spec, p) {
  const kind = String(p.kind || ''), type = String(p.asset_type || '');
  switch (spec.baseId) {
    case 'pavement_markings': {
      if (kind === 'mutcd_arrow') return {title: ARROWS[String(p.arrow_kind || '').toLowerCase().replace(/-/g, '_')] || 'Pavement arrow', rows: [['Standard block', blockName(p.symbol)],
        ...(p.basis === 'aerial_paint_match' ? [['Confidence', p.confidence]] : [])]};
      if (p.basis === 'aerial_paint_read') return {title: {double_yellow: 'Double yellow centre line', dashed_yellow: 'Broken yellow centre line', solid_yellow: 'Solid yellow line', lane_line: p.pattern === 'solid_white' ? 'Solid white line' : 'Broken white lane line'}[kind] || 'Pavement marking',
        rows: [['Confidence', p.confidence], ...(p.qa_flags ? [['Check', String(p.qa_flags).replace(/_/g, ' ')]] : [])]};
      if (kind === 'pavement_legend') return {title: `${String(p.label || 'Pavement').toUpperCase()} legend`, rows: []};
      if (kind === 'bus_lane') return {title: 'Bus lane street', sub: streetCase(p.street), rows: [['Hours', p.hours], ['Shown as', 'Route along the street centerline. Lane paint is not drawn yet.']]};
      if (kind === 'bikeway') return {title: {bike_path: 'Bike path', bike_lane: 'Bike lane', bike_route: 'Bike route', protected: 'Protected bike lane'}[p.bike_class] || 'Bikeway', sub: streetCase(p.street),
        rows: [['Shown as', 'Route along the street centerline. Lane paint is not drawn yet.']]};
      if (kind === 'slow_street') return {title: 'Slow street', sub: streetCase(p.street), rows: []};
      if (/_dim/.test(kind)) return {title: kind.startsWith('curb') ? 'Curb to curb width' : 'Lane width', rows: [['Modeled width', feet(p.w ?? p.curb_w)]]};
      return {title: {double_yellow: 'Double yellow centre line', lane_line: 'Lane line', limit_line: 'Stop bar', crosswalk: 'Crosswalk, ladder', crosswalk_std: 'Crosswalk, two lines'}[kind] || 'Pavement marking',
        rows: [['Drawing width', {double_yellow: 'Two 4 in lines', lane_line: '4 in', limit_line: '12 in', crosswalk: '24 in bars', crosswalk_std: '12 in lines'}[kind]]]};
    }
    case 'citywide_physical_assets': {
      const position = ['Position', POSITIONS[p.zoned] || 'Approximate map location'];
      if (type === 'mutcd_sign' || type === 'signpost') {
        const label = p.label || p.mutcd || p.code;
        const other = p.mutcd || p.code;
        return {title: signName(label), sub: label, rows: [
          ['Source code', other !== label ? other : ''], ['Sign faces', signDirection(p)], position]};
      }
      if (type === 'bus_stop') return {title: 'Bus stop', sub: streetCase(p.name), rows: [['Stop number', p.stop_id], ['Operator', p.agency], ['Routes', String(p.label || '').replace(/^BUS\s*/i, '')]]};
      if (type === 'traffic_signal_head' || type === 'pedestrian_signal_equipment') return {title: ASSETS[type], rows: [['Head observations', p.obs_heads], position]};
      return {title: ASSETS[type] || sentence(type) || spec.name, sub: has(p.name) ? streetCase(p.name) : '', rows: [position]};
    }
    case 'curbs': case 'osm_kerbs': return {title: 'Curb line', rows: []};
    case 'burpas_curbs': return {title: {curb_return: 'Curb return', median: 'Median curb', island: 'Island curb'}[kind] || 'Curb line', sub: cityOf(p),
      rows: [['Drawn radius', kind === 'curb_return' ? feet(p.radius_ft) : ''], ...seenRows(p)]};
    case 'burpas_back_sidewalk': return {title: 'Back of sidewalk', sub: cityOf(p), rows: [['Drawn width', feet(p.sidewalk_width_ft)], ...seenRows(p)]};
    case 'burpas_curb_ramps': return {title: {diagonal_corner: 'Diagonal corner curb ramp', directional_landing: 'Directional curb ramp'}[p.ramp_type] || 'Curb ramp', sub: cityOf(p),
      rows: [['Drawn width', feet(p.w)], ['Drawn length', feet(p.d)], ['Detectable warning', p.detectable_warning_confirmed === true ? 'Reported present' : ''], ...seenRows(p)]};
    case 'burpas_driveways': return {title: 'Driveway', sub: cityOf(p), rows: [['Drawn width', feet(p.width_ft)], ['Drawn depth', feet(p.depth_ft)], ...seenRows(p)]};
    case 'burpas_assets': {
      if (kind === 'mast_arm') return {title: 'Signal mast arm', sub: cityOf(p), rows: [['Length', 'Drawn at block size, not measured'], ...seenRows(p)]};
      if (p.asset === 'Signalized intersection') return {title: p.asset, sub: p.name || cityOf(p),
        rows: [['Position', 'Intersection only. Equipment locations unavailable.']]};
      return {title: p.asset || ASSETS[type] || sentence(type) || spec.name, sub: has(p.name) ? p.name : cityOf(p),
        rows: [['Note', p.note], ...seenRows(p)]};
    }
    case 'burpas_markings': {
      if (kind === 'pavement_symbol') return {title: p.label || 'Pavement legend', sub: cityOf(p), rows: [['Standard block', blockName(p.block)], ...seenRows(p)]};
      if (kind === 'solid_yellow') return {title: 'Solid yellow line', sub: cityOf(p), rows: [['Drawing width', '4 in'], ...seenRows(p)]};
      if (kind === 'red_curb' || kind === 'curb_paint') return {title: `${sentence(p.curb_color || 'Painted')} curb`, sub: cityOf(p), rows: [['Length', feet(p.curb_length_ft)], ['Position', p.position], ['Note', 'Curb colour as seen. The posted sign governs.'], ...seenRows(p)]};
      const school = p.style === 'yellow_school', twoLine = p.style === 'two-line' || school;
      return {title: {double_yellow: 'Double yellow centre line', dashed_yellow: 'Broken yellow centre line', lane_line: p.pattern === 'solid_white' ? 'Solid white line' : 'Lane line', limit_line: 'Stop bar',
        crosswalk: school ? 'School crosswalk, yellow' : twoLine ? 'Crosswalk, two lines' : p.style === 'ladder' ? 'Crosswalk, ladder' : 'Crosswalk, continental', bike_lane: 'Bike lane line', bus_lane: 'Bus lane line'}[kind] || 'Pavement marking', sub: cityOf(p),
        rows: [['Drawing width', {double_yellow: 'Two 4 in lines', dashed_yellow: '4 in', lane_line: '4 in', limit_line: '12 in', crosswalk: twoLine ? '12 in lines' : '24 in bars', bike_lane: '6 in', bus_lane: '6 in'}[kind]],
          ['Ramp at each end', kind === 'crosswalk' && has(p.receiving_ramp_left) ? (p.receiving_ramp_left && p.receiving_ramp_right ? 'Yes' : 'Not at both ends') : ''], ...seenRows(p)]};
    }
    case 'back_sidewalk': return {title: 'Back of sidewalk', rows: []};
    case 'curb_ramps_standardized': return {title: RAMPS[p.f] || 'Curb ramp', rows: [['Geometry', 'Standard ramp template'], ['Modeled width', feet(p.w)], ['Modeled length', feet(p.d)]]};
    case 'ramp_inventory': return {title: 'Curb ramp (city inventory point)', rows: []};
    case 'driveways': return {title: 'Driveway', rows: [['Geometry', 'Standardized driveway outline'], ['Modeled width', feet(p.w)], ['Modeled depth', feet(p.d)]]};
    case 'red_curb': return {title: {red_curb_hydrant: 'Estimated hydrant zone', red_curb_bus: 'Estimated bus zone'}[kind] || 'Red curb record', sub: has(p.addr) ? String(p.addr).split(',')[0] : '',
      rows: [['Modeled length', feet(p.len_ft)], ['Position', p.geom_basis === 'curb_line' ? 'Modeled from the curb line' : ''],
        ['Curb offset', has(p.offset_ft) ? `${p.offset_ft} ft` : ''], ['Position shift', feet(p.moved_ft)]]};
    case 'pasadena_curb_markings': return {title: `${sentence(p.curb_color || p.color || p.kind || 'Painted')} curb`, sub: 'Pasadena', rows: [['Length', feet(p.len_ft ?? p.CURB_LENGTH ?? p.length)], ['Note', 'City pilot inventory. The posted sign governs.']]};
    case 'parking_restrictions': return {title: /sweep/.test(kind) ? 'Street sweeping restriction' : /ppd/.test(kind) ? 'Permit parking district' : /tans/.test(kind) ? 'Tow away, no stopping' : 'Metered parking',
      sub: sentence(p.label), rows: [['Block', streetCase(p.blockface || p.street)], ['Spaces', p.spaces], ['Rate', p.rate], ['Time limit', p.limit], ['Hours', p.policy], ['Permit district', p.ppd], ['Length', feet(p.len_ft)]]};
    case 'county_street_centerlines': return {title: streetCase(p.FullName || p.name) || 'Street centerline', rows: [['Class', sentence(p.Type || p.road_class || p.class)], ['City', streetCase(p.City || p.city)]]};
    case 'street_trees': return {title: has(p.common || p.common_name || p.species) ? streetCase(p.common || p.common_name || p.species) : 'Street tree', rows: [['Botanical name', streetCase(p.botanical || p.genus)], ['Trunk diameter', has(p.dbh) ? `${p.dbh} in` : '']]};
    case 'parcels': return {title: 'Parcel line', rows: [['Parcel number', p.apn || p.ain], ['Land use', sentence(p.lu || p.use)]]};
    case 'parcel_labels': return {title: 'Land use label', sub: sentence(p.label || p.lu), rows: []};
    default: return {title: spec.name, rows: []};
  }
}
const tableOf = rows => { const kept = rows.filter(([, v]) => has(v)); return kept.length ? `<table class="facts"><tbody>${kept.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join('')}</tbody></table>` : ''; };
const head = (title, sub) => `<div class="sc-code">${esc(title)}</div>${has(sub) ? `<div class="sc-name">${esc(sub)}</div>` : ''}`;

const note = text => has(text) ? `<p class="note-x">${esc(text)}</p>` : '';
const sourceLink = (name, url) => /^https?:\/\//i.test(url || '')
  ? `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(name)}</a>` : esc(name);
const SOURCES = {
  la_boe_325: 'LA Bureau of Engineering layer 325', lariac6_2020: 'LA County LARIAC6 aerial imagery',
  mly_3d_driveway: 'Mapillary 3D', mly_3d_sign_back: 'Mapillary 3D sign back', ladwp_parkway: 'LADWP',
};
function recordSource(p) {
  const name = p.src || p.agency || p.source_name;
  if (has(name)) return SOURCES[name] || name;
  if (/^nla_\d+$/.test(p.v)) return 'NavigateLA layer ' + p.v.slice(4);
  return SOURCES[p.v];
}
/* A capture month is meaningful. Do not truncate it to a year or substitute
 * a file edition for a missing observation date. */
function dates(p) {
  const rows = [['Record date', p.record_date], ['Image date', p.source_image_date || p.img_date], ['Street View date', p.streetview_pano_date]];
  if (has(p.source_date) && p.source_date !== p.record_date) {
    const basis = String(p.source_date_basis || '').trim();
    const labels = {'record last edit': 'Record last edited', 'agency last edit': 'Agency layer last edited',
      'OSM object last edit': 'OSM object last edited', 'inventory read date': 'Inventory retrieved',
      'feed read date': 'Feed retrieved', 'layer title year': 'Year in layer title'};
    const download = /^download date/i.test(basis);
    const label = download ? 'Downloaded' : labels[basis] || sentence(basis) || 'Source date';
    rows.push([label, basis === 'layer title year' ? String(p.source_date).slice(0, 4) : p.source_date]);
    if (download && !has(p.record_date)) rows.push(['Record date', 'Not supplied']);
  }
  return rows;
}
function layerDate(spec, p) {
  if (has(p.edition)) return 'Map edition ' + p.edition;
  const text = String(spec.sourceDate || '');
  if (/^retrieved|^agency edit/i.test(text)) return text.split(';')[0];
  if (/^\d{4} imagery/i.test(text)) return text;
  const values = [...new Set(text.match(/\b(?:19|20)\d{2}(?:-\d{2}(?:-\d{2})?)?\b/g))];
  if (!values.length) return '';
  return (values.length > 1 ? 'Layer dates ' : 'Layer date ') + values.join(' · ');
}
export function referenceCard(spec, feature, {sourceURL, sourceName} = {}) {
  const p = feature.properties || {}, d = describeReference(spec, p), basis = basisOf(p);
  const source = recordSource(p), cityAsset = spec.baseId === 'citywide_physical_assets';
  const rows = [...d.rows, ['Record source', source || (cityAsset ? 'Not supplied in this tile' : '')],
    ['Record ID', p.source_id ?? p.id], ...dates(p)];
  if (cityAsset && !rows.some(([k, v]) => /date/i.test(k) && has(v))) rows.push(['Record date', 'Not supplied']);
  if (has(p.v) && !basis && !source) rows.push(['Evidence tag', p.v]);
  const layer = (!source && PUBLISHERS[spec.baseId]) || spec.publishedName || spec.name || sourceName;
  const when = layerDate(spec, p);
  const info = [layer && sourceLink(layer, sourceURL), esc(when)].filter(Boolean).join(' · ');
  return head(d.title, d.sub) + tableOf(rows) + note(basis) + (info ? `<p class="note-x">${info}</p>` : '');
}

/* Street data layers: the identifiers that matter per layer. Layers not listed use their registry card fields. */
const join = (...parts) => parts.filter(has).join(' ');
const SITE = 'Site only. Equipment locations unavailable.';
const DATA = {
  ladot_signals: p => ({title: 'Signal location', sub: p.name, rows: [['Signal ID', p.sid], ['Position', SITE], ['List date', p.date]]}),
  county_signals: p => ({title: 'County signal location', sub: p.EQNUM, rows: [['Position', SITE], ['List date', p.date]]}),
  socal_signs: p => ({title: signName(p.sgn_code), sub: p.sgn_code, rows: [['Location', streetCase(p.location)], ['Asset number', p.assetnum], ['Sign faces', signDirection(p, true)], ['Sign status', sentence(p.sgn_status)]]}),
  socal_street_lights: p => ({title: 'Street light', rows: [['Lamp', join(has(p.watts) ? `${p.watts} W` : '', p.progress_led === 'YES' ? 'LED' : '')], ['Output', has(p.lumen) ? `${(+p.lumen).toLocaleString()} lumens` : ''], ['Wiring', sentence(p.wiring)], ['Maintained by', streetCase(p.maint_by)]]}),
  socal_intersection_control: p => ({title: p.control === 'Signal' ? 'Signal location' : p.control || 'Intersection control', sub: has(p.st1) ? [p.st1, p.st2, p.st3].filter(has).map(streetCase).join(' and ') : streetCase(p.street || p.address || ''),
    rows: [['Sign faces', compass(p.face_direc)], ['Position', p.geometry_basis || (/signal/i.test(p.control) ? SITE : '')]]}),
  socal_centerlines: p => ({title: streetCase(p.name) || 'Unnamed street', rows: [['Class', sentence(p.road_class || p.class)], ['City', p.city]]}),
  socal_street_trees: p => ({title: streetCase(p.common_name) || 'Street tree', rows: [['Botanical name', has(p.genus) ? `${streetCase(p.genus)} ${String(p.species || '').toLowerCase()}`.trim() : ''], ['Trunk diameter', has(p.trunk_dia) ? `${p.trunk_dia} in` : ''], ['Address', streetCase(join(p.address, p.street_direction, p.street_name, p.street_type))]]}),
  socal_bus_shelters: p => ({title: 'Bus shelter inventory', sub: p.intersection || join(p.street, p.cross_street), rows: [['Direction', p.direction], ['Stop position', p.corner], ['Routes', p.route], ['Amenities', p.existing_amenities], ['Shelter status', p.add_shelter_status]]}),
  socal_transit_stops: p => ({title: streetCase(p.stop_name || p.busstop_name) || 'Transit stop', rows: [['Stop code', p.stop_code], ['Operator', p.agency]]}),
  socal_transit_routes: p => ({title: join(p.agency || p.operator, p.route), sub: has(p.name) && p.name !== p.route ? p.name : '', rows: [['Mode', p.mode]]}),
  socal_bikeways: p => ({title: streetCase(p.name) || 'Bikeway', rows: [['Facility', sentence(p.existing_facilities || p.facility || p.class)]]}),
  socal_parking_regulations: p => ({title: p.kind || 'Parking regulation', rows: [['Zone', p.zone || p.permit_zone], ['Street', streetCase(p.street || join(p.st_direction, p.st_name))], ['Rule', sentence(p.rule || p.type)], ['Time limit', has(p.hour_limit) ? `${p.hour_limit} hr` : ''], ['Hours', p.hours || p.time_range]]}),
  socal_street_sweeping: p => ({title: `Street sweeping, ${join(p.day, p.time) || 'posted'}`, rows: [['Weeks', p.frequency || p.weeks], ['Route limits', p.bounds], ['Posted', sentence(p.posted)]]}),
  socal_parcels: p => ({title: streetCase(p.saddress) || 'Parcel', rows: [['Parcel number', p.apn_string || p.ain], ['Zoning', p.zoningcode || p.zoning_1], ['Use', sentence(p.use_descri)]]}),
  socal_parking_meters: p => ({title: `Parking meter ${p.meter_id || ''}`.trim(), rows: [['Block', streetCase(p.blockface)], ['Rate', p.rate], ['Time limit', p.time_limit || p.timelimit], ['Hours', join(p.days, p.hours)], ['Meter', p.meter_type]]}),
};
/* Registry card fields that are bookkeeping, not identifiers. They go to the source line or stay in the download. */
const BOOKKEEPING = /^(source|page|also reported|license|agency or fill|date basis|prior|agency$)/i;
export function dataCard(layer, p, {fields = [], title = '', sub = ''} = {}) {
  const d = DATA[layer.id]?.(p) || {title: title || layer.title, sub, rows: fields.filter(([k]) => !BOOKKEEPING.test(k)).slice(0, 8)};
  const status = p.status ?? p.STATUS ?? p.status_text ?? p.status_code;
  const rows = [...d.rows, ['Inventory status', sentence(status)], ['Source ID', p.source_id ?? p.src_id],
    ['Merged records', p.merged_records], ['Nearby records', p.colocated], ...dates(p)];
  const basis = basisOf(p) || (p.source_type === 'fill' ? 'Supplemental map data.' : '');
  return head(d.title, d.sub) + tableOf(rows) + note(basis);
}
/* The registry snapshot can be newer than the source observation. */
export function dataSourceLine(layer, p, index, url) {
  const who = p.agency || p.src || layer.source?.agency;
  const name = [...new Set([who, p.source_name].filter(has))].join(' · ') || layer.source?.name || 'Layer source';
  const snapshot = has(index?.as_of) ? ` · Layer snapshot ${esc(index.as_of)}` : '';
  return `<p class="note-x">${sourceLink(name, url)}${snapshot}</p>`;
}
