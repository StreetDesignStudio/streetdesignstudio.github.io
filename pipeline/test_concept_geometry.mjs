import assert from 'node:assert/strict';
import test from 'node:test';
import {
  validateSketch, distanceMetres, bearing, lengthFt, summarizeSketch,
  buildConceptProject, geoJSONText, projectJSONText, EARTH_RADIUS_M, METRES_PER_FOOT,
} from '../public/js/map/concept-geometry.js';

const feature = (geometry, extra = {}) => ({ type: 'Feature', properties: { source: 'drawn concept' }, geometry, ...extra });
const fc = (...features) => ({ type: 'FeatureCollection', features });
const line = coordinates => feature({ type: 'LineString', coordinates });
const near = (actual, expected, tolerance = 1e-6) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} != ${expected}`);

test('coordinates, elevations, IDs, properties and foreign source metadata survive export', () => {
  const input = fc(feature({ type: 'LineString', coordinates: [[-118.44, 34.06, 22], [-118.439, 34.061, 25]] },
    { id: 'curb-17', properties: { source: 'manual trace', geom_role: 'concept', approved: false } }));
  input.sourceRevision = { dataset: 'test', edition: 2 };
  assert.deepEqual(JSON.parse(geoJSONText(input)), input);
  const cloned = validateSketch(input);
  cloned.features[0].geometry.coordinates[0][0] = 0;
  assert.equal(input.features[0].geometry.coordinates[0][0], -118.44);
});

test('great-circle quarter circumference has the analytic distance', () => {
  near(distanceMetres([0, 0], [90, 0]), Math.PI * EARTH_RADIUS_M / 2);
  near(lengthFt([[0, 0], [90, 0]]), Math.PI * EARTH_RADIUS_M / (2 * METRES_PER_FOOT));
});

test('bearing uses north clockwise and handles undefined pairs', () => {
  near(bearing([0, 0], [0, 1]), 0);
  near(bearing([0, 0], [1, 0]), 90);
  near(bearing([0, 0], [-1, 0]), 270);
  assert.equal(bearing([0, 0], [0, 0]), null);
  assert.equal(bearing([0, 0], [180, 0]), null);
});

test('antimeridian distance follows the short two-degree arc', () => {
  near(distanceMetres([179, 0], [-179, 0]), 2 * Math.PI * EARTH_RADIUS_M / 180);
});

test('horizontal measurements preserve but do not measure elevation', () => {
  const a = summarizeSketch(fc(line([[0, 0, 0], [0, 1, 10000]])));
  const b = summarizeSketch(fc(line([[0, 0], [0, 1]])));
  near(a.horizontalLengthMetres, b.horizontalLengthMetres);
});

test('multipart and polygon holes are included without joining separate paths', () => {
  const outer = [[0, 0], [1, 0], [1, 1], [0, 0]];
  const hole = [[0.2, 0.2], [0.3, 0.2], [0.3, 0.3], [0.2, 0.2]];
  const input = fc(feature({ type: 'MultiLineString', coordinates: [[[0, 0], [0, 1]], [[10, 0], [10, 1]]] }),
    feature({ type: 'Polygon', coordinates: [outer, hole] }));
  const summary = summarizeSketch(input);
  assert.equal(summary.featureCount, 2);
  assert.equal(summary.coordinatePositions, 12);
  near(summary.features[0].horizontalLengthFeet, 2 * lengthFt([[0, 0], [0, 1]]));
  near(summary.features[1].horizontalLengthFeet, lengthFt(outer) + lengthFt(hole));
});

test('geometry collections and points are retained and measured structurally', () => {
  const input = fc(feature({ type: 'GeometryCollection', geometries: [
    { type: 'Point', coordinates: [-118, 34] },
    { type: 'MultiPoint', coordinates: [[-118.1, 34.2], [-117.9, 34.3]] },
  ] }));
  const summary = summarizeSketch(input);
  assert.equal(summary.coordinatePositions, 3);
  assert.equal(summary.horizontalLengthMetres, 0);
  assert.deepEqual(summary.boundingBox, [-118.1, 34, -117.9, 34.3]);
});

test('projected or reversed LA coordinates are rejected rather than guessed', () => {
  assert.throws(() => validateSketch(fc(line([[6400000, 1800000], [6400010, 1800010]]))), /longitude\/latitude/);
  assert.throws(() => validateSketch(fc(line([[34, -118], [34.1, -118.1]]))), /longitude\/latitude/);
  const input = fc(line([[0, 0], [1, 1]]));
  input.crs = { type: 'name', properties: { name: 'EPSG:2229' } };
  assert.throws(() => validateSketch(input), /Input CRS/);
});

test('unclosed rings, null geometries and short lines fail without repair', () => {
  assert.throws(() => validateSketch(fc(feature({ type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 1]]] }))), /already be closed/);
  assert.throws(() => validateSketch(fc(feature(null))), /geometry is required/);
  assert.throws(() => validateSketch(fc(line([[0, 0]]))), /too few positions/);
});

test('nonfinite values and circular metadata are rejected before serialization', () => {
  assert.throws(() => validateSketch(fc(line([[0, 0], [Infinity, 1]]))), /finite/);
  const input = fc(line([[0, 0], [1, 1]]));
  input.features[0].properties.self = input;
  assert.throws(() => validateSketch(input), /serializable/);
});

test('input limits prevent silently truncated output', () => {
  const input = fc(line([[0, 0], [1, 1], [2, 2]]));
  assert.throws(() => validateSketch(input, { maxPositions: 2 }), /exceeds/);
  assert.throws(() => validateSketch(input, { maxFeatures: 0 }), /exceeds/);
});

test('portable project envelope preserves geometry and records explicit method', () => {
  const input = fc(line([[-118.44, 34.06], [-118.439, 34.061]]));
  const before = JSON.stringify(input);
  const options = { name: 'Westwood sketch', exportedAt: '2026-11-30T00:00:00.000Z' };
  const project = buildConceptProject(input, options);
  assert.equal(project.schema, 'sss.street-concept.sketch.v1');
  assert.equal(project.coordinateReferenceSystem, 'EPSG:4326');
  assert.equal(project.measurementMethod.lengthUnit, 'international foot');
  assert.deepEqual(project.geometry, input);
  assert.deepEqual(JSON.parse(projectJSONText(input, options)), project);
  assert.equal(JSON.stringify(input), before);
});

test('empty collection is valid and has no invented bounds or direction', () => {
  const summary = summarizeSketch(fc());
  assert.equal(summary.featureCount, 0);
  assert.equal(summary.boundingBox, null);
  assert.equal(summary.horizontalLengthFeet, 0);
});
