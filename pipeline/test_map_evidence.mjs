/* Published tile and inventory examples, reduced to the fields under test.
 * Run offline with node --test pipeline/test_map_evidence.mjs. */
import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {compileFilter, matchesFilter} from '../public/js/map/cad-sources.js';
import {referenceStyleLayer} from '../public/js/map/data-utils.js';
import {createReferenceLayers} from '../public/js/map/reference-layers.js';
import {DATA_FACING, SYMBOLS, inventoryFilter, panelEntries, signBearing} from '../public/js/map/presentation.js';
import {basisOf, dataCard, dataSourceLine, kindName, referenceCard, signName} from '../public/js/map/selection-card.js';

const {layers} = JSON.parse(await readFile(new URL('../data/reference/map/basemap-layers-20261206.json', import.meta.url)));
const entries = new Map(panelEntries(layers).map(s => [s.id, s]));
const rendered = (id, p) => entries.get(id).tiles.filter(t => matchesFilter(p, t.filter));
const card = (id, properties) => referenceCard(entries.get(id), {properties});
const sign = {asset_type: 'mutcd_sign', label: 'R1-1', zoned: 'parkway'};
const site = {id: 'pas_sig_0048', kind: 'asset', asset_type: 'traffic_signal_head', asset: 'Signalized intersection',
  name: 'Columbia St and Orange Grove Blvd', src: 'City of Pasadena Traffic Signals (ArcGIS Online)',
  jurisdiction: 'pasadena', record_date: '2019-08', edition: '2026-12-08-burpas-r5', verification: 'agency_record'};
const pole = {id: 'bur_cad_x3714_asset_02414', kind: 'asset', asset_type: 'traffic_signal_head', asset: 'Signal pole with mast arm',
  jurisdiction: 'burbank', src: 'Street Design Studio CAD base map X-3714 (downtown Burbank)', basis: 'cad_basemap', verification: 'cad_drawn'};

test('the released reference filters compile for CAD and keep the retired markings off', () => {
  for (const {tiles} of entries.values()) for (const t of tiles) compileFilter(t.filter);
  for (const key of ['pavement_markings', 'burpas_markings', 'dimensions', 'bus_lanes', 'bikeways']) assert.equal(entries.has(key), false);
  assert.equal(rendered('burpas_curb_paint', {kind:'curb_paint', verification:'observed_aerial'}).length, 1);
  for (const verification of [undefined, 'agency_record', 'not_visible', 'conflict', 'rule_inferred'])
    assert.equal(rendered('burpas_curb_paint', {kind:'curb_paint', verification}).length, 0);
  for (const verification_state of ['probable', 'conflicting', 'obstructed'])
    assert.equal(rendered('burpas_curb_ramps', {kind:'curb_ramp', verification:'observed_aerial', verification_state}).length, 0);
});

test('LA signs need a face label. Neither a sign back nor a bare post is a coded observation', () => {
  for (const label of [undefined, null, '', 'SIGN', 'GUIDE', 'D-SIGN', 'SIGN-OBS', 'SP', 'unknown'])
    assert.equal(rendered('signs', {...sign, label}).length, 0);
  assert.equal(rendered('signs', {asset_type:'signpost', label:'SP'}).length, 0);
  assert.equal(rendered('signs', {...sign, label:'R7-1', src:'mly_3d_sign_back', v:'mly_3d'}).length, 0);
  for (const label of ['R1-1', 'R31', 'R31(CA)', 'R-LA-1511 (No Trucks, Symbol Over 6000 Pounds)', 'XY-989']) {
    const shown = rendered('signs', {...sign, label});
    assert.equal(shown.filter(t => t.labelOnly).length, 1);
    assert.deepEqual(shown.filter(t => !t.labelOnly).map(t => t.symbol), [SYMBOLS.post]);
    if (label.startsWith('R31')) {
      assert.equal(signName(label), 'Parking sign');
      assert.ok(shown.every(t => t.sub === 'Parking signs'));
    }
  }
  assert.equal(signName('R3-51'), 'Regulatory sign');
  assert.equal(signName('R2-1 (35 MPH)'), 'Speed limit 35 mph');
  assert.equal(signName('R2-1 inventory 24'), 'Speed limit sign');
  assert.equal(signName('XY-989'), 'Sign');
  const unknown = card('signs', {...sign, label:'XY-989 <extra>'});
  assert.match(unknown, /XY-989 &lt;extra&gt;/);
  assert.match(unknown, /Direction unavailable/);
  assert.match(unknown, /Modeled parkway position/);
  assert.match(unknown, /Not supplied in this tile/);
});

test('only valid bearings produce directional symbols, including zero degrees', () => {
  const symbol = props => rendered('signs', {...sign, ...props}).find(t => !t.labelOnly).symbol;
  for (const facing of [null, undefined, '', '0', 'NW', true, NaN, -1, 360, 519]) {
    assert.equal(symbol({facing}), SYMBOLS.post);
    assert.equal(symbol({rot:facing}), SYMBOLS.post);
    assert.equal(matchesFilter({facing}, DATA_FACING.socal_signs.has), false);
  }
  for (const facing of [0, 45, 270, 359.5]) {
    assert.equal(symbol({facing}), SYMBOLS.mutcd_sign);
    assert.equal(signBearing({facing}), facing);
    assert.equal(matchesFilter({facing}, DATA_FACING.socal_signs.has), true);
  }
  assert.equal(signBearing({rot:0}), 270);
  assert.equal(signBearing({rot:315}), 315);
  assert.match(card('signs', {...sign, facing:0}), /North \(0°\)/);
  for (const [sgn_dir, degrees] of [['NW',315], ['North west',315], ['e',90], ['519',null], ['ES',null]]) {
    assert.equal(matchesFilter({sgn_dir}, DATA_FACING.socal_signs.has), degrees !== null);
    assert.equal(signBearing({sgn_dir}, true), degrees);
  }
});

test('negative evidence outranks source or camera metadata on both signs and hydrants', () => {
  for (const [v, description] of [['gsv_meta_only', /metadata only/], ['gsv_unconfirmed', /did not detect/], ['gsv_veh_occ', /vehicle blocked/]]) {
    const record = {src:'LADOT', basis:'agency_record', v};
    assert.equal(rendered('signs', {...sign, ...record}).length, 0);
    assert.equal(rendered('hydrants', {...record, asset_type:'fire_hydrant'}).length, 0);
    assert.match(basisOf(record), description);
    assert.doesNotMatch(basisOf(record), /confirmed|detected in|read from|field checked/i);
  }
  assert.match(basisOf({verification:'agency_record_confirmed', verification_state:'conflicting'}), /sources conflict/);
  assert.match(basisOf({verification:'observed_aerial', verification_state:'probable'}), /inconclusive/);
  assert.match(basisOf({verification:'observed_streetview'}), /street-level imagery/);
  assert.match(basisOf({v:'gsv_cv'}), /detection near this point/);
  assert.equal(basisOf({src:'Street View metadata'}), '');
  const hydrated = {asset_type:'fire_hydrant', v:'mly_3d'};
  assert.equal(rendered('hydrants', hydrated).length, 1);
  assert.match(card('hydrants', hydrated), /Mapillary detection/);
  assert.match(card('drainage', {asset_type:'sewer_manhole', v:'nla_237'}), /NavigateLA layer 237/);
});

test('model dimensions and offsets are explicit. Inferred curb zones stay out of reported paint', () => {
  const red = {kind:'red_curb_cited', basis:'agency_record', verification:'agency_record', src:'LADOT red curb records',
    geom_basis:'curb_line', offset_ft:0.75, moved_ft:4.7, len_ft:17.1};
  assert.equal(rendered('red_curb', red).length, 1);
  assert.match(card('red_curb', red), /Modeled length.*17\.1 ft.*Curb offset.*0\.75 ft.*Position shift.*4\.7 ft/);
  for (const kind of ['red_curb_hydrant', 'red_curb_bus']) {
    const zone = {...red, kind, basis:'estimated', verification:'rule_inferred'};
    assert.equal(rendered('red_curb', zone).length, 0);
    assert.match(card('red_curb', zone), /Estimated from a rule/);
    assert.doesNotMatch(card('red_curb', zone), /No stopping|No parking/);
  }
  assert.match(card('curb_ramps_standardized', {f:'RMP-PERP-SINGLE', w:4, d:4}), /Standard ramp template.*Modeled width.*4 ft/);
  const drive = card('driveways', {part:'x', w:13.5, d:5.5, src:'mly_3d_driveway'});
  assert.match(drive, /Modeled width.*13\.5 ft.*Mapillary/);
  assert.doesNotMatch(drive, /Bureau of Engineering/);
});

test('site coordinates, grouped observations and CAD equipment describe different things', () => {
  const point = p => rendered('burpas_signals', p).find(t => t.geom === 'point');
  const symbolType = p => referenceStyleLayer(entries.get('burpas_signals'), point(p), 'source', 'physical_assets', 'test').type;
  assert.equal(symbolType(site), 'circle');
  assert.equal(symbolType(pole), 'symbol');
  assert.match(card('burpas_signals', site), /Signalized intersection.*Equipment locations unavailable.*City of Pasadena Traffic Signals.*2019-08.*2026-12-08-burpas-r5/);
  assert.doesNotMatch(card('burpas_signals', site), /signal head|imagery|CAD/i);
  assert.match(card('burpas_signals', pole), /Signal pole with mast arm.*X-3714/);
  assert.doesNotMatch(card('burpas_signals', pole), /approved|observed|confirmed|aerial/i);
  assert.match(card('signals', {asset_type:'traffic_signal_head', obs_heads:3, zoned:'corner_parkway'}), /Head observations.*3.*modeled corner position/);
  for (const id of ['ladot_signals', 'county_signals', 'socal_intersection_control'])
    assert.match(dataCard({id}, {control:'Signal'}), /Site only\. Equipment locations unavailable/);
});

test('lifecycle filters preserve operational evidence and reject contradictory signs and proposal-only stops', () => {
  const ok = (id, p) => matchesFilter(p, inventoryFilter(id));
  const base = {sgn_code:'R32', status:'ACTIVE', sgn_status:'OPERATING'};
  assert.equal(ok('socal_signs', base), true);
  for (const changed of [{status:'PROPOSED'}, {status:'INACTIVE'}, {sgn_status:'PENDING'}, {sgn_status:undefined}, {sgn_code:null}, {v:'gsv_meta_only'}])
    assert.equal(ok('socal_signs', {...base, ...changed}), false);
  assert.equal(ok('county_signals', {STATUS:'ACTIVE'}), true);
  assert.equal(ok('county_signals', {STATUS:'ABANDONED'}), false);
  assert.equal(ok('socal_street_lights', {status:'ACTIVE'}), true);
  for (const status of ['PENDING', 'INACTIVE', undefined]) assert.equal(ok('socal_street_lights', {status}), false);
  for (const status of ['Future','Approved','T&L PENDING','Approved N/B FLASHER','Eliminated?']) assert.equal(ok('socal_intersection_control',{status}), false);
  assert.equal(ok('socal_intersection_control', {status:'Existing',gisstatus:'Future'}), false);
  assert.equal(ok('socal_intersection_control', {status:'Existing'}), true);
  assert.equal(ok('socal_parking_meters', {status:'Bagged'}), false);
  assert.equal(ok('socal_parking_meters', {status:'A'}), true);
  assert.equal(ok('socal_bus_shelters', {add_shelter_status:'County Priority Bus Stops', existing_amenities:'Trash Receptacle'}), false);
  assert.equal(ok('socal_bus_shelters', {add_shelter_status:'Existing Ad Shelters in Need of Upgrades'}), true);
  assert.equal(ok('socal_bus_shelters', {existing_amenities:'Marv. shltr'}), true);
  assert.equal(inventoryFilter('socal_counts_combined'), null);
});

test('a download, a dataset edit, a record edit and a layer snapshot have separate dates', () => {
  const agency = {id:'socal_intersection_control'};
  const p = {agency:'LADOT', control:'Signal', source_name:'Signal Locations', source_id:'50', merged_records:2,
    source_date:'2026-12-08', source_date_basis:'download date (agency publishes no edit date)'};
  assert.match(dataCard(agency, p), /Source ID.*50.*Merged records.*2.*Downloaded.*2026-12-08.*Record date.*Not supplied/);
  assert.match(dataSourceLine(agency, p, {as_of:'2026-12-11'}, 'https://maps.lacity.org/'), /LADOT · Signal Locations.*Layer snapshot 2026-12-11/);
  for (const [source_date_basis, label] of [['agency last edit','Agency layer last edited'], ['record last edit','Record last edited'],
    ['OSM object last edit','OSM object last edited'], ['inventory read date','Inventory retrieved'], ['feed read date','Feed retrieved']])
    assert.ok(dataCard(agency, {...p, source_date_basis}).includes(label));
  const unsafe = dataSourceLine(agency, {agency:'<agency>', source_name:'"street"'}, {}, 'javascript:alert(1)');
  assert.doesNotMatch(unsafe, /href|<agency>/);
  assert.match(unsafe, /&lt;agency&gt;/);
});

test('the view summary and CAD selection respect individually hidden signal sites', async t => {
  const published = layers.filter(s => ['burpas_assets','parking_restrictions','citywide_physical_assets'].includes(s.id));
  t.mock.method(globalThis, 'fetch', async () => Response.json({layers:published}));
  globalThis.location = new URL('https://example.test/map/?r=none');
  globalThis.document = {createElement() {const input = {}, status = {}; return {querySelector: key => key === 'input' ? input : status};}};
  t.after(() => {delete globalThis.location; delete globalThis.document;});
  const root = {querySelector: () => ({append(){}, replaceChildren(){}})};
  const styles = new Map();
  const map = {
    on(){}, off(){}, addSource(){}, getZoom:() => 19, getLayer:id => styles.get(id), addLayer:s => styles.set(s.id,s),
    setLayoutProperty:(id, name, value) => styles.get(id).layout[name] = value, getLayoutProperty:(id, name) => styles.get(id).layout[name],
    queryRenderedFeatures:({layers:ids}) => ids.flatMap(id => {
      const s = styles.get(id);
      if (s['source-layer'] !== 'physical_assets') return [];
      return [site, pole].filter(p => matchesFilter(p, s.filter)).map(properties => ({properties, sourceLayer:'physical_assets'}));
    }),
  };
  const refs = await createReferenceLayers({root, map, siteURL:x=>x, siteBase:'https://example.test/', setQuery(){}});
  refs.setVisible('burpas_signals', true);
  const kinds = () => refs.summarize()[0].kinds.map(([key]) => kindName(key)).sort();
  assert.deepEqual(kinds(), ['Signalized intersections', 'Traffic signal equipment']);
  refs.setSub('burpas_signals', 'Pasadena signalized intersections', false);
  assert.deepEqual(kinds(), ['Traffic signal equipment']);
  const exported = refs.getExportLayers()[0].tiles.filter(t => t.sourceLayer === 'physical_assets');
  assert.equal(exported.some(t => matchesFilter(site, t.filter)), false);
  assert.equal(exported.some(t => matchesFilter(pole, t.filter)), true);
  refs.setVisible('parking_restrictions', true);
  refs.setVisible('signs', true);
  refs.setSub('signs', 'Stop signs', false);
  const cad = refs.getExportLayers();
  assert.ok(cad.every(s => s.tiles.every(t => !t.lineLabel && !t.labelOnly)));
  const signs = cad.find(s => s.id === 'reference-signs').tiles;
  assert.ok(signs.every(t => !matchesFilter(sign, t.filter)));
  assert.equal(signs.filter(t => matchesFilter({...sign, label:'R31(CA)'}, t.filter)).length, 1);
  refs.destroy();
});
