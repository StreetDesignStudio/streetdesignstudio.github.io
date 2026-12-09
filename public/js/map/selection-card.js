/* What the record card says about a clicked feature: a plain title, the few identifiers that matter for
 * that kind of asset, how the feature was established, and its source. No raw field names or data codes. */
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
const compass = v => !has(v) ? '' : COMPASS[String(v).toUpperCase()] || (Number.isFinite(+v) ? POINTS[Math.round((((+v % 360) + 360) % 360) / 45) % 8] : /^(forward|backward|both)$/i.test(String(v)) ? '' : sentence(v));
/* Publisher in a few words. The full source string stays in the sources table under the map. */
const PUBLISHERS = {pavement_markings: 'LADOT records and imagery review', citywide_physical_assets: 'City of Los Angeles NavigateLA, LA Metro and imagery review', curbs: 'LA Bureau of Engineering',
  back_sidewalk: 'LA Bureau of Engineering', driveways: 'LA Bureau of Engineering', curb_ramps_standardized: 'LA Bureau of Engineering ramp inventory', ramp_inventory: 'LA Bureau of Engineering ramp inventory',
  red_curb: 'LADOT red curb records', parking_restrictions: 'LADOT parking records', street_trees: 'StreetsLA and Recreation and Parks', parcels: 'LA County Assessor parcels', parcel_labels: 'LA County Assessor parcels',
  county_street_centerlines: 'LA County street centerlines', burpas_markings: 'Los Angeles County aerial imagery', burpas_curbs: 'Los Angeles County aerial imagery',
  burpas_back_sidewalk: 'Los Angeles County aerial imagery', burpas_curb_ramps: 'Los Angeles County aerial imagery', burpas_driveways: 'Los Angeles County aerial imagery', osm_kerbs: 'OpenStreetMap contributors', pasadena_curb_markings: 'City of Pasadena'};
const shortDate = v => (String(v || '').match(/\d{4}-\d{2}-\d{2}|\b(?:19|20)\d{2}\b/) || [''])[0];
/* Plain names for the kinds counted in a view summary. */
const KINDS = {double_yellow: 'Double yellow centre lines', lane_line: 'Lane lines', limit_line: 'Stop bars', crosswalk: 'Crosswalks, ladder', crosswalk_std: 'Crosswalks, two lines', mutcd_arrow: 'Pavement arrows',
  pavement_legend: 'Pavement legends', slow_street: 'Slow streets', bus_lane: 'Bus lane streets', bikeway: 'Bikeways', lane_dim: 'Lane width dimensions', lane_dim_lbl: 'Lane width labels', curb_dim: 'Curb to curb dimensions',
  curb_dim_lbl: 'Curb to curb labels', red_curb_cited: 'Red curb', red_curb_hydrant: 'Red curb at hydrants', red_curb_bus: 'Red curb at bus zones', side: 'Driveway sides', x: 'Driveway aprons', meter: 'Metered curb',
  tans: 'Tow away, no stopping', lbl_meter: 'Meter text', lbl_tans: 'Tow away text', lbl_sweep: 'Street sweeping text', lbl_ppd: 'Permit district text', lbl_reg: 'Regulation text', mutcd_sign: 'Signs', signpost: 'Signs',
  dashed_yellow: 'Broken yellow centre lines', bike_lane: 'Bike lane lines', red_curb: 'Red curb', curb_paint: 'Painted curb', curb_face: 'Curb line', curb_return: 'Curb returns', median: 'Median curbs',
  island: 'Island curbs', back_sidewalk: 'Back of sidewalk', curb_ramp: 'Curb ramps', driveway: 'Driveways'};
export const kindName = kind => KINDS[kind] || RAMPS[kind] || (ASSETS[kind] ? ASSETS[kind] + 's' : sentence(kind));

/* Common sign codes in words (CA MUTCD). Anything else is shown by its code. */
const SIGN_NAMES = [
  [/^R1-1\b/, 'Stop sign'], [/^R1-2\b/, 'Yield sign'], [/^R1-3/, 'All-way plaque'], [/^R2-1\b/, 'Speed limit sign'], [/^R3-1\b/, 'No right turn sign'],
  [/^R3-2\b/, 'No left turn sign'], [/^R3-4\b/, 'No U-turn sign'], [/^R3-5/, 'Turn lane sign'], [/^R3-7/, 'Lane must turn sign'], [/^R3-8/, 'Lane use sign'],
  [/^R4-7/, 'Keep right sign'], [/^R5-1\b/, 'Do not enter sign'], [/^R5-1a/i, 'Wrong way sign'], [/^R6-1/, 'One way sign'], [/^R6-2/, 'One way sign'],
  [/^R7-|^R8-|^R2[68]|^R3[0278]/, 'Parking sign'], [/^R10-/, 'Signal sign'], [/^R9-/, 'Pedestrian sign'], [/^W11-2\b/, 'Pedestrian crossing warning sign'],
  [/^W11-1\b/, 'Bicycle warning sign'], [/^W3-1\b/, 'Stop ahead sign'], [/^W3-3\b/, 'Signal ahead sign'], [/^S1-1\b/, 'School crossing sign'],
  [/^SW?\d/, 'School sign'], [/^W/, 'Warning sign'], [/^R/, 'Regulatory sign'], [/^[DGM]\d/, 'Guide sign'],
];
export function signName(code) {
  const c = String(code || '').trim();
  const name = SIGN_NAMES.find(([re]) => re.test(c))?.[1] || 'Sign';
  const speed = /^R2-1\b/.test(c) && c.match(/(\d{2})\s*(?:MPH)?\)?$/i);
  return speed ? `Speed limit ${speed[1]} sign` : name;
}
/* How a published feature was established, from its provenance field. */
export function basisOf(p) {
  const v = String(p.provenance || p.basis || p.src || p.v || '').toLowerCase();
  if (/streetview/.test(String(p.verification || ''))) return 'Read from street-level imagery by image recognition. Not field checked.';
  if (p.verification === 'agency_record_confirmed') return 'From an agency record, confirmed in the imagery. Not field checked.';
  if (!v) return '';
  if (/^reconstructed|estimated|rule|model/.test(v)) return 'Estimated from street width and marking rules. Not read from the pavement.';
  if (/satellite|aerial|lariac|google_maps/.test(v)) return 'Read from aerial imagery by image recognition. Not field checked.';
  if (/mapillary|gsv|street_view|streetview/.test(v)) return 'Read from street-level imagery by image recognition. Not field checked.';
  if (/authoritative|ladot|boe|nla|navigatela|geohub|metro|agency|cvc/.test(v)) return 'From an agency record.';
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
const seenRows = p => [['Certainty', p.verification_state === 'probable' ? 'Probable, not confirmed' : ''], ['Image date', p.streetview_pano_date || p.img_date],
  ['Source', p.basis === 'cad_basemap' ? 'Drawn CAD base map (approved source)' : p.basis === 'aerial' && p.method === 'gap_profile' ? 'Aerial edge read to close a gap in the curb line' : '']];
/* Title, sub-title and rows for a base map feature. Rows are [label, value]; empty values are dropped. */
function describeReference(spec, p) {
  const kind = String(p.kind || ''), type = String(p.asset_type || '');
  switch (spec.baseId) {
    case 'pavement_markings': {
      if (kind === 'mutcd_arrow') return {title: ARROWS[String(p.arrow_kind || '').toLowerCase().replace(/-/g, '_')] || 'Pavement arrow', rows: [['Standard block', blockName(p.symbol)],
        ...(p.basis === 'aerial_paint_match' ? [['Source', 'Found in the paint on the 2020 county aerial'], ['Confidence', p.confidence === 'H' ? 'High' : 'Medium']] : [])]};
      if (p.basis === 'aerial_paint_read') return {title: {double_yellow: 'Double yellow centre line', dashed_yellow: 'Broken yellow centre line', solid_yellow: 'Solid yellow line', lane_line: p.pattern === 'solid_white' ? 'Solid white line' : 'Broken white lane line'}[kind] || 'Pavement marking',
        rows: [['Source', 'Read from the paint on the 2020 county aerial'], ['Confidence', p.confidence === 'H' ? 'High' : 'Medium'], ...(p.qa_flags ? [['Check', String(p.qa_flags).replace(/_/g, ' ')]] : [])]};
      if (kind === 'pavement_legend') return {title: `${String(p.label || 'Pavement').toUpperCase()} legend`, rows: []};
      if (kind === 'bus_lane') return {title: 'Bus lane street', sub: streetCase(p.street), rows: [['Hours', p.hours], ['Shown as', 'Route along the street centerline. Lane paint is not drawn yet.']]};
      if (kind === 'bikeway') return {title: {bike_path: 'Bike path', bike_lane: 'Bike lane', bike_route: 'Bike route', protected: 'Protected bike lane'}[p.bike_class] || 'Bikeway', sub: streetCase(p.street),
        rows: [['Shown as', 'Route along the street centerline. Lane paint is not drawn yet.']]};
      if (kind === 'slow_street') return {title: 'Slow street', sub: streetCase(p.street), rows: []};
      if (/_dim/.test(kind)) return {title: kind.startsWith('curb') ? 'Curb to curb width' : 'Lane width', rows: [['Width', feet(p.w ?? p.curb_w)]]};
      return {title: {double_yellow: 'Double yellow centre line', lane_line: 'Lane line', limit_line: 'Stop bar', crosswalk: 'Crosswalk, ladder', crosswalk_std: 'Crosswalk, two lines'}[kind] || 'Pavement marking',
        rows: [['Painted width', {double_yellow: 'Two 4 in lines', lane_line: '4 in', limit_line: '12 in', crosswalk: '24 in bars', crosswalk_std: '12 in lines'}[kind]]]};
    }
    case 'citywide_physical_assets': {
      if (type === 'mutcd_sign' || type === 'signpost') return {title: signName(p.label), sub: p.label, rows: []};
      if (type === 'bus_stop') return {title: 'Bus stop', sub: streetCase(p.name), rows: [['Stop number', p.stop_id], ['Operator', p.agency], ['Routes', String(p.label || '').replace(/^BUS\s*/i, '')]]};
      if (type === 'traffic_signal_head' || type === 'pedestrian_signal_equipment') return {title: ASSETS[type], rows: [['Heads seen', p.obs_heads]]};
      return {title: ASSETS[type] || sentence(type) || spec.name, sub: has(p.name) ? streetCase(p.name) : '', rows: []};
    }
    case 'curbs': case 'osm_kerbs': return {title: 'Curb line', rows: []};
    case 'burpas_curbs': return {title: {curb_return: 'Curb return', median: 'Median curb', island: 'Island curb'}[kind] || 'Curb line', sub: cityOf(p),
      rows: [['Radius', kind === 'curb_return' ? feet(p.radius_ft) : ''], ['Position check', p.qc_status === 'flagged' ? 'Flagged for review: ' + flagsOf(p) : ''], ...seenRows(p)]};
    case 'burpas_back_sidewalk': return {title: 'Back of sidewalk', sub: cityOf(p), rows: [['Sidewalk width', feet(p.sidewalk_width_ft)], ...seenRows(p)]};
    case 'burpas_curb_ramps': return {title: {diagonal_corner: 'Diagonal corner curb ramp', directional_landing: 'Directional curb ramp'}[p.ramp_type] || 'Curb ramp', sub: cityOf(p),
      rows: [['Ramp width', feet(p.w)], ['Ramp length', feet(p.d)], ['Detectable warning', p.detectable_warning_confirmed ? 'Seen at street level' : ''], ...seenRows(p)]};
    case 'burpas_driveways': return {title: 'Driveway', sub: cityOf(p), rows: [['Width at curb', feet(p.width_ft)], ['Depth', feet(p.depth_ft)], ...seenRows(p)]};
    case 'burpas_assets': {
      if (kind === 'mast_arm') return {title: 'Signal mast arm', sub: cityOf(p), rows: [['Length', 'Drawn at block size, not measured'], ...seenRows(p)]};
      return {title: type === 'traffic_signal_head' && p.jurisdiction === 'pasadena' ? 'Signalized intersection' : (ASSETS[type] || sentence(type) || spec.name), sub: has(p.name) ? p.name : cityOf(p),
        rows: [['Record date', p.record_date], ['Note', p.note], ...seenRows(p)]};
    }
    case 'burpas_markings': {
      if (kind === 'pavement_symbol') return {title: p.label || 'Pavement legend', sub: cityOf(p), rows: [['Standard block', blockName(p.block)], ...seenRows(p)]};
      if (kind === 'solid_yellow') return {title: 'Solid yellow line', sub: cityOf(p), rows: [['Painted width', '4 in'], ...seenRows(p)]};
      if (kind === 'red_curb' || kind === 'curb_paint') return {title: `${sentence(p.curb_color || 'Painted')} curb`, sub: cityOf(p), rows: [['Length', feet(p.curb_length_ft)], ['Position', p.position], ['Note', 'Curb colour as seen. The posted sign governs.'], ...seenRows(p)]};
      const school = p.style === 'yellow_school', twoLine = p.style === 'two-line' || school;
      return {title: {double_yellow: 'Double yellow centre line', dashed_yellow: 'Broken yellow centre line', lane_line: p.pattern === 'solid_white' ? 'Solid white line' : 'Lane line', limit_line: 'Stop bar',
        crosswalk: school ? 'School crosswalk, yellow' : twoLine ? 'Crosswalk, two lines' : p.style === 'ladder' ? 'Crosswalk, ladder' : 'Crosswalk, continental', bike_lane: 'Bike lane line', bus_lane: 'Bus lane line'}[kind] || 'Pavement marking', sub: cityOf(p),
        rows: [['Painted width', {double_yellow: 'Two 4 in lines', dashed_yellow: '4 in', lane_line: '4 in', limit_line: '12 in', crosswalk: twoLine ? '12 in lines' : '24 in bars', bike_lane: '6 in', bus_lane: '6 in'}[kind]],
          ['Ramp at each end', kind === 'crosswalk' && has(p.receiving_ramp_left) ? (p.receiving_ramp_left && p.receiving_ramp_right ? 'Yes' : 'Not at both ends') : ''], ...seenRows(p)]};
    }
    case 'back_sidewalk': return {title: 'Back of sidewalk', rows: []};
    case 'curb_ramps_standardized': return {title: RAMPS[p.f] || 'Curb ramp', rows: [['Ramp width', feet(p.w)], ['Ramp length', feet(p.d)]]};
    case 'ramp_inventory': return {title: 'Curb ramp (city inventory point)', rows: []};
    case 'driveways': return {title: 'Driveway', rows: [['Width at curb', feet(p.w)], ['Depth', feet(p.d)]]};
    case 'red_curb': return {title: {red_curb_hydrant: 'Red curb at a fire hydrant', red_curb_bus: 'Red curb at a bus zone'}[kind] || 'Red curb', sub: has(p.addr) ? String(p.addr).split(',')[0] : '',
      rows: [['Length', feet(p.len_ft)], ['Rule', kind === 'red_curb_hydrant' ? 'No parking within 15 ft of a hydrant (CVC 22514)' : 'No stopping any time'],
        ['Basis', p.basis === 'estimated' ? 'Estimated from a rule, not seen as paint' : p.basis === 'agency_record' ? 'LADOT record' : sentence(p.basis)],
        ['Position', p.geom_basis === 'curb_line' ? (p.offset_ft ? `${p.offset_ft} ft into the sidewalk from the curb line` : 'On the curb line') : '']]};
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

export function referenceCard(spec, feature, {sourceURL, sourceName} = {}) {
  const p = feature.properties || {}, d = describeReference(spec, p), basis = basisOf(p);
  const name = PUBLISHERS[spec.baseId] || String(sourceName || '').replace(/\s*\[[^\]]*\]/g, '').split(' + ')[0].trim(), when = shortDate(spec.sourceDate);
  const source = name ? (sourceURL ? `<a href="${esc(sourceURL)}" target="_blank" rel="noopener">${esc(name)}</a>` : esc(name)) : '';
  return `${head(d.title, d.sub)}${tableOf(d.rows)}${basis ? `<p class="note-x">${esc(basis)}</p>` : ''}<p class="note-x">${source ? `Source: ${source}` : ''}${when ? `${source ? ' · ' : ''}${esc(when)}` : ''}</p>`;
}

/* Street data layers: the identifiers that matter per layer. Layers not listed use their registry card fields. */
const join = (...parts) => parts.filter(has).join(' ');
const DATA = {
  socal_signs: p => ({title: signName(p.sgn_code), sub: p.sgn_code, rows: [['Location', streetCase(p.location)], ['Sign faces', compass(p.sgn_dir)], ['Status', sentence(p.sgn_status || p.status)]]}),
  socal_street_lights: p => ({title: 'Street light', rows: [['Lamp', join(has(p.watts) ? `${p.watts} W` : '', p.progress_led === 'YES' ? 'LED' : '')], ['Output', has(p.lumen) ? `${(+p.lumen).toLocaleString()} lumens` : ''], ['Wiring', sentence(p.wiring)], ['Maintained by', streetCase(p.maint_by)]]}),
  socal_intersection_control: p => ({title: p.control || 'Intersection control', sub: has(p.st1) ? [p.st1, p.st2, p.st3].filter(has).map(streetCase).join(' and ') : streetCase(p.street || p.address || ''), rows: [['Sign faces', compass(p.face_direc)]]}),
  socal_centerlines: p => ({title: streetCase(p.name) || 'Unnamed street', rows: [['Class', sentence(p.road_class || p.class)], ['City', p.city]]}),
  socal_street_trees: p => ({title: streetCase(p.common_name) || 'Street tree', rows: [['Botanical name', has(p.genus) ? `${streetCase(p.genus)} ${String(p.species || '').toLowerCase()}`.trim() : ''], ['Trunk diameter', has(p.trunk_dia) ? `${p.trunk_dia} in` : ''], ['Address', streetCase(join(p.address, p.street_direction, p.street_name, p.street_type))]]}),
  socal_bus_shelters: p => ({title: 'Bus shelter', sub: p.intersection || join(p.street, p.cross_street), rows: [['Direction', p.direction], ['Stop position', p.corner], ['Routes', p.route], ['Amenities', p.existing_amenities]]}),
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
  return `${head(d.title, d.sub)}${tableOf(d.rows)}`;
}
/* One line: who published the record and when. */
export function dataSourceLine(layer, p, index, url) {
  const who = join(p.agency || layer.source?.agency), when = p.source_date || index?.as_of || '';
  const name = who || layer.source?.name || 'Source';
  return `<p class="note-x">Source: ${url ? `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(name)}</a>` : esc(name)}${has(when) ? ` · ${esc(when)}` : ''}</p>`;
}
