import assert from 'node:assert/strict';
import test from 'node:test';
import { CAD_LIMITS, CAD_CRS, SQUARE_METRES_PER_SQUARE_MILE, measureBounds, validateBounds,
  clipGeometry, createProjector, makeLayerNames, prepareDrawing } from '../public/js/map/cad-geometry.js';

const bounds = [-118.26, 34.04, -118.25, 34.05];
const point = (coordinates, id) => ({ type: 'Feature', ...(id === undefined ? {} : { id }), properties: {}, geometry: { type: 'Point', coordinates } });
const line = (coordinates, id) => ({ type: 'Feature', ...(id === undefined ? {} : { id }), properties: {}, geometry: { type: 'LineString', coordinates } });
const polygon = coordinates => ({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates } });
const layer = (features, id = 'curbs', name = 'Curbs') => ({ id, name, color: '#00574A', features });
const closeTo = (actual, expected, tolerance = 1e-6) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} differs from ${expected} by more than ${tolerance}`);
function areaBounds(squareMiles) {
  const west = -118.25, south = 34.05, east = -118.235;
  let lo = south, hi = south + .03;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (measureBounds([west, south, east, mid]).areaSqMi < squareMiles) lo = mid; else hi = mid;
  }
  return [west, south, east, (lo + hi) / 2];
}

test('area is an ellipsoid ground area and enforces the one-square-mile ceiling', () => {
  assert.equal(SQUARE_METRES_PER_SQUARE_MILE, 2589988.110336);
  const inside = areaBounds(.9999999), outside = areaBounds(1.0000001);
  closeTo(measureBounds(inside).areaSqMi, .9999999, 1e-10);
  assert.equal(validateBounds(inside).bounds[0], inside[0]);
  assert.throws(() => validateBounds(outside), { code: 'AREA_LIMIT' });
  // Small area alone cannot authorize an extremely long, narrow download.
  assert.throws(() => validateBounds([-118.3, 34.05, -118.25, 34.0501]), { code: 'SIDE_LIMIT' });
  assert.throws(() => validateBounds(outside, { maxAreaSqMi: 100, maxAreaM2: 1e12 }), { code: 'AREA_LIMIT' });
  const measured = measureBounds(bounds);
  assert.ok(measured.widthM > 923 && measured.widthM < 924);
  assert.ok(measured.heightM > 1109 && measured.heightM < 1110);
  assert.ok(measured.areaSqMi > .39 && measured.areaSqMi < .40);
});

test('bounds validation rejects world wrap, reversed coordinates, zero area and nonfinite input', () => {
  for (const b of [[-118, 34, -119, 35], [179, 34, -179, 35], [-118, 34, -118, 35],
    [-181, 34, -180, 35], [-118, 34, -117, Infinity], [-118, 85, -117, 86], [1, 2, 3]]) {
    assert.throws(() => validateBounds(b), { code: 'INVALID_BOUNDS' });
  }
});

test('lines are clipped even when both original endpoints lie outside; no connectors are invented', () => {
  const clipped = clipGeometry({ type: 'LineString', coordinates: [[-118.28, 34.045], [-118.23, 34.045]] }, bounds);
  assert.deepEqual(clipped, { type: 'LineString', coordinates: [[-118.26, 34.045], [-118.25, 34.045]] });
  const u = clipGeometry({ type: 'LineString', coordinates: [[-118.255, 34.045], [-118.24, 34.045], [-118.24, 34.047], [-118.255, 34.047]] }, bounds);
  assert.equal(u.type, 'MultiLineString'); assert.equal(u.coordinates.length, 2);
  assert.deepEqual(u.coordinates[0].at(-1), [-118.25, 34.045]);
  assert.deepEqual(u.coordinates[1][0], [-118.25, 34.047]);
  assert.equal(clipGeometry({ type: 'LineString', coordinates: [[-118.28, 34.06], [-118.23, 34.06]] }, bounds), null);
});

test('polygon holes remain closed and surrounding polygon does not invent crop-boundary linework', () => {
  const outer = [[-118.259, 34.041], [-118.251, 34.041], [-118.251, 34.049], [-118.259, 34.049], [-118.259, 34.041]];
  const hole = [[-118.257, 34.043], [-118.253, 34.043], [-118.253, 34.047], [-118.257, 34.047], [-118.257, 34.043]];
  const clipped = clipGeometry({ type: 'Polygon', coordinates: [outer, hole] }, bounds);
  assert.equal(clipped.type, 'MultiLineString'); assert.deepEqual(clipped.coordinates, [outer, hole]);
  const enclosing = [[-118.28, 34.02], [-118.23, 34.02], [-118.23, 34.07], [-118.28, 34.07], [-118.28, 34.02]];
  assert.equal(clipGeometry({ type: 'Polygon', coordinates: [enclosing] }, bounds), null);
  const crossing = [[-118.255, 34.042], [-118.24, 34.042], [-118.24, 34.048], [-118.255, 34.048], [-118.255, 34.042]];
  const cropped = clipGeometry({ type: 'Polygon', coordinates: [crossing] }, bounds);
  assert.equal(cropped.type, 'LineString'); assert.equal(cropped.coordinates.length, 4);
  assert.notDeepEqual(cropped.coordinates[0], cropped.coordinates.at(-1));
  assert.deepEqual(cropped.coordinates[0], [-118.25, 34.048]);
  assert.deepEqual(cropped.coordinates.at(-1), [-118.25, 34.042]);
});

test('multi-geometries and geometry collections retain only in-area points and linework', () => {
  const geometry = { type: 'GeometryCollection', geometries: [
    { type: 'MultiPoint', coordinates: [[-118.255, 34.045], [-118.26, 34.04], [-118.3, 34.05]] },
    { type: 'MultiLineString', coordinates: [[[-118.255, 34.045], [-118.255, 34.06]], [[-118.28, 34.07], [-118.27, 34.08]]] },
    { type: 'MultiPolygon', coordinates: [[[[ -118.259, 34.041], [-118.258, 34.041], [-118.258, 34.042], [-118.259, 34.041]]]] },
  ] };
  const result = clipGeometry(geometry, bounds);
  assert.equal(result.type, 'GeometryCollection');
  assert.equal(result.geometries[0].coordinates.length, 2);
  assert.equal(result.geometries[1].type, 'MultiLineString');
  assert.equal(result.geometries[1].coordinates.length, 2);
  assert.deepEqual(result.geometries[1].coordinates[0].at(-1), [-118.255, 34.05]);
});

test('invalid geometry and excessive recursive nesting fail explicitly', () => {
  assert.throws(() => clipGeometry({ type: 'Point', coordinates: [NaN, 34] }, bounds), { code: 'INVALID_GEOMETRY' });
  assert.throws(() => clipGeometry({ type: 'Polygon', coordinates: [[[-118.25, 34.04], [-118.26, 34.04], [-118.26, 34.05], [-118.25, 34.05]]] }, bounds), /closed/);
  let nested = { type: 'Point', coordinates: [-118.255, 34.045] };
  for (let i = 0; i < 10; i++) nested = { type: 'GeometryCollection', geometries: [nested] };
  assert.throws(() => clipGeometry(nested, bounds), { code: 'GEOMETRY_DEPTH' });
});

// Independent expected values from PROJ 9.6.0 / pyproj 3.7.1 EPSG database,
// Transformer.from_crs(4326, target, always_xy=True); NAD83 uses its available null shift.
const projectionChecks = {
  'EPSG:2229': [
    [[-118.25, 34.05], [6485936.669755765, 1840672.3178556412]],
    [[-120, 34.5], [5959124.257091624, 2010336.451722028]],
    [[-117.16, 32.72], [6820162.007338188, 1357586.502486858]],
    [[-114.15, 34.5], [7721353.741656164, 2026553.7215539918]],
  ],
  'EPSG:2230': [
    [[-118.25, 34.05], [5955841.609766849, 2331511.762086044]],
    [[-120, 34.5], [5431809.32477344, 2509806.8797772587]],
    [[-117.16, 32.72], [6281779.126791243, 1842971.1687665728]],
    [[-114.15, 34.5], [7194480.42154475, 2495859.479968263]],
  ],
  'EPSG:32611': [
    [[-118.25, 34.05], [384629.44543459365, 3768404.621077889]],
    [[-120, 34.5], [224544.8014676469, 3821684.052935102]],
    [[-117.16, 32.72], [485006.42677006876, 3620258.1294893203]],
    [[-114.15, 34.5], [761678.2298897589, 3821285.3344938937]],
  ],
};
test('all supported projections match independent PROJ reference coordinates', () => {
  for (const [crs, checks] of Object.entries(projectionChecks)) {
    const project = createProjector(crs);
    for (const [ll, expected] of checks) {
      const actual = project(ll);
      actual.forEach((value, i) => closeTo(value, expected[i], crs === 'EPSG:32611' ? .002 : .00001));
    }
  }
  assert.throws(() => createProjector('EPSG:4326'), { code: 'INVALID_CRS' });
  assert.throws(() => createProjector('EPSG:2229')([-74, 40]), { code: 'CRS_EXTENT' });
  assert.equal(CAD_CRS['EPSG:2229'].units, 'us-survey-feet');
  assert.equal(CAD_CRS['EPSG:32611'].units, 'metres');
});

test('layer names preserve map titles and resolve CAD-forbidden characters/collisions deterministically', () => {
  const input = [layer([], 'b', 'Curbs / LA'), layer([], 'a', 'Curbs / LA'), layer([], 'c', '0'), layer([], 'd', 'Café: side|walk')];
  const assigned = makeLayerNames(input), reverse = makeLayerNames(input.slice().reverse());
  assert.equal(assigned.find(x => x.id === 'a').name, 'Curbs - LA');
  assert.equal(assigned.find(x => x.id === 'b').name, 'Curbs - LA_2');
  assert.equal(assigned.find(x => x.id === 'c').name, '0_2');
  assert.equal(assigned.find(x => x.id === 'd').name, 'Cafe- side-walk');
  assert.equal(assigned.find(x => x.id === 'd').sourceName, 'Café: side|walk');
  for (const item of assigned) assert.equal(item.name, reverse.find(x => x.id === item.id).name);
  assert.throws(() => makeLayerNames([layer([], 'a'), layer([], 'a')]));
});

test('exact/reversed/ring-rotated duplicates are removed, complementary same-ID fragments survive', () => {
  const one = [[-118.259, 34.045], [-118.255, 34.045]], two = [[-118.255, 34.045], [-118.251, 34.045]];
  const ring = [[-118.259, 34.041], [-118.251, 34.041], [-118.251, 34.043], [-118.259, 34.041]];
  const rotation = [ring[1], ring[2], ring[0], ring[1]];
  const result = prepareDrawing([layer([line(one, 1), line(one.slice().reverse(), 1), line(two, 1), polygon([ring]), polygon([rotation]), point([-118.255, 34.046]), point([-118.255, 34.046])])], bounds);
  assert.equal(result.stats.features, 4); assert.equal(result.stats.entities, 4); assert.equal(result.stats.duplicatesRemoved, 3);
  assert.equal(result.stats.vertices, 8);
  assert.equal(result.crs.code, 'EPSG:2229');
  assert.ok(result.bounds.projected[0] > 6e6); // Full State Plane easting, not an arbitrary drawing origin.
  assert.deepEqual(result.bounds.geographic, bounds);
});

test('coincident geometry on different map layers is retained and enabled empty layers remain mapped', () => {
  const features = [point([-118.255, 34.045])];
  const result = prepareDrawing([layer(features, 'a', 'Curbs'), layer(features, 'b', 'Sidewalk'), layer([], 'c', 'Signals')], bounds);
  assert.equal(result.stats.entities, 2); assert.equal(result.layers.length, 3);
  assert.equal(result.layers[2].features.length, 0);
});

test('all data ceilings fail instead of returning truncated drawings and limits cannot be relaxed', () => {
  const many = Array.from({ length: 5 }, (_, i) => point([-118.259 + .001 * i, 34.045]));
  assert.throws(() => prepareDrawing([layer(many)], bounds, { limits: { maxFeatures: 4 } }), { code: 'FEATURE_LIMIT' });
  assert.throws(() => prepareDrawing([layer(many)], bounds, { limits: { maxEntities: 4 } }), { code: 'ENTITY_LIMIT' });
  assert.throws(() => prepareDrawing([layer(many)], bounds, { limits: { maxVertices: 4 } }), { code: 'VERTEX_LIMIT' });
  assert.throws(() => prepareDrawing([layer(many)], bounds, { limits: { maxInputVertices: 4 } }), { code: 'INPUT_VERTEX_LIMIT' });
  assert.throws(() => prepareDrawing([layer(many)], bounds, { limits: { maxInputFeatures: 4 } }), { code: 'INPUT_FEATURE_LIMIT' });
  assert.throws(() => prepareDrawing([layer(many)], bounds, { limits: { maxOutputBytes: 4200 } }), { code: 'OUTPUT_LIMIT' });
  const aboveLimit = Array.from({ length: CAD_LIMITS.maxFeatures + 1 }, (_, i) => point([-118.259 + i * .0000001, 34.045]));
  assert.throws(() => prepareDrawing([layer(aboveLimit)], bounds, { limits: { maxFeatures: 999999 } }), { code: 'FEATURE_LIMIT' });
  assert.throws(() => prepareDrawing([], bounds), { code: 'EMPTY_LAYERS' });
  assert.throws(() => prepareDrawing([layer([point([-118.3, 34.1])])], bounds), { code: 'EMPTY_GEOMETRY' });
});
