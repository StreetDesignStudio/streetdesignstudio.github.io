/** Pure geometry bridge for map sketches. No browser globals, network or provider dependencies. */
export const CONCEPT_SCHEMA = 'sss.street-concept.sketch.v1';
export const EARTH_RADIUS_M = 6371008.8;
export const METRES_PER_FOOT = 0.3048;
const DEG = Math.PI / 180;
const LIMITS = { maxFeatures: 10000, maxPositions: 200000, maxDepth: 16 };

function jsonClone(value) {
  try {
    return JSON.parse(JSON.stringify(value, (_key, item) => {
      if (typeof item === 'number' && !Number.isFinite(item)) throw new Error('nonfinite number');
      if (['undefined', 'function', 'symbol', 'bigint'].includes(typeof item)) throw new Error('non-JSON value');
      return item;
    }));
  } catch (error) {
    throw new Error(`Sketch must contain finite, serializable JSON values: ${error.message}`);
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function validateGeometry(geometry, label, state, depth = 0) {
  assert(geometry && typeof geometry === 'object', `${label}: geometry is required.`);
  assert(depth <= state.maxDepth, `${label}: geometry nesting is too deep.`);
  const position = (p, where) => {
    assert(Array.isArray(p) && (p.length === 2 || p.length === 3), `${where}: use longitude, latitude and optional elevation.`);
    assert(p.every(Number.isFinite), `${where}: coordinates must be finite numbers.`);
    assert(p[0] >= -180 && p[0] <= 180 && p[1] >= -90 && p[1] <= 90,
      `${where}: coordinates must be WGS84 longitude/latitude in degrees. Reproject projected data before importing.`);
    state.positions += 1;
    assert(state.positions <= state.maxPositions, `Sketch exceeds ${state.maxPositions.toLocaleString()} coordinate positions.`);
  };
  const line = (coords, where, ring = false) => {
    assert(Array.isArray(coords) && coords.length >= (ring ? 4 : 2), `${where}: too few positions.`);
    coords.forEach((p, i) => position(p, `${where}[${i}]`));
    if (ring) {
      const first = coords[0], last = coords.at(-1);
      assert(first.length === last.length && first.every((n, i) => n === last[i]), `${where}: polygon rings must already be closed.`);
    }
  };
  const polygon = (rings, where) => {
    assert(Array.isArray(rings) && rings.length > 0, `${where}: polygon requires an outer ring.`);
    rings.forEach((coords, i) => line(coords, `${where}[${i}]`, true));
  };
  const multi = (coords, where, each) => {
    assert(Array.isArray(coords) && coords.length > 0, `${where}: geometry cannot be empty.`);
    coords.forEach((part, i) => each(part, `${where}[${i}]`));
  };
  switch (geometry.type) {
    case 'Point': position(geometry.coordinates, label); break;
    case 'MultiPoint': multi(geometry.coordinates, label, position); break;
    case 'LineString': line(geometry.coordinates, label); break;
    case 'MultiLineString': multi(geometry.coordinates, label, line); break;
    case 'Polygon': polygon(geometry.coordinates, label); break;
    case 'MultiPolygon': multi(geometry.coordinates, label, polygon); break;
    case 'GeometryCollection':
      assert(Array.isArray(geometry.geometries) && geometry.geometries.length > 0, `${label}: geometry collection cannot be empty.`);
      geometry.geometries.forEach((g, i) => validateGeometry(g, `${label}.geometries[${i}]`, state, depth + 1));
      break;
    default: throw new Error(`${label}: unsupported geometry type ${String(geometry.type)}.`);
  }
}

/** Validate structure/coordinate range without repairing, snapping, simplifying or relabeling input. */
export function validateSketch(input, options = {}) {
  const collection = jsonClone(input);
  assert(collection && collection.type === 'FeatureCollection' && Array.isArray(collection.features),
    'A GeoJSON FeatureCollection is required.');
  if (collection.crs) {
    const name = collection.crs.properties?.name || '';
    assert(/(?:EPSG(?::|::)4326|CRS84)$/i.test(name), 'Input CRS must be WGS84 longitude/latitude; no automatic reprojection is performed.');
  }
  const state = { ...LIMITS, ...options, positions: 0 };
  assert(collection.features.length <= state.maxFeatures, `Sketch exceeds ${state.maxFeatures.toLocaleString()} features.`);
  collection.features.forEach((feature, index) => {
    const label = `Feature ${index + 1}`;
    assert(feature && feature.type === 'Feature', `${label}: expected a GeoJSON Feature.`);
    assert(feature.properties === null || (feature.properties && typeof feature.properties === 'object' && !Array.isArray(feature.properties)),
      `${label}: properties must be an object or null.`);
    if ('id' in feature) assert(typeof feature.id === 'string' || (typeof feature.id === 'number' && Number.isFinite(feature.id)),
      `${label}: id must be a string or number.`);
    validateGeometry(feature.geometry, label, state);
  });
  return collection;
}

/** Spherical horizontal distance. Input coordinate order is [longitude, latitude]. */
export function distanceMetres(a, b) {
  const lat1 = a[1] * DEG, lat2 = b[1] * DEG;
  const dlat = lat2 - lat1, dlon = (b[0] - a[0]) * DEG;
  const h = Math.sin(dlat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dlon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(Math.max(0, Math.min(1, h))));
}

export function lengthFt(coordinates) {
  let metres = 0;
  for (let i = 1; i < coordinates.length; i += 1) metres += distanceMetres(coordinates[i - 1], coordinates[i]);
  return metres / METRES_PER_FOOT;
}

/** Initial true bearing in degrees clockwise from north; coincident positions have no bearing. */
export function bearing(a, b) {
  if (distanceMetres(a, b) < 1e-9) return null;
  const lat1 = a[1] * DEG, lat2 = b[1] * DEG, dlon = (b[0] - a[0]) * DEG;
  const y = Math.sin(dlon) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dlon);
  // Antipodal pairs have no unique initial bearing.
  if (Math.abs(x) + Math.abs(y) < 1e-14) return null;
  return (Math.atan2(y, x) / DEG + 360) % 360;
}

function geometryParts(geometry) {
  switch (geometry.type) {
    case 'Point': return { points: [geometry.coordinates], paths: [] };
    case 'MultiPoint': return { points: geometry.coordinates, paths: [] };
    case 'LineString': return { points: geometry.coordinates, paths: [geometry.coordinates] };
    case 'MultiLineString': return { points: geometry.coordinates.flat(), paths: geometry.coordinates };
    case 'Polygon': return { points: geometry.coordinates.flat(), paths: geometry.coordinates };
    case 'MultiPolygon': return { points: geometry.coordinates.flat(2), paths: geometry.coordinates.flat() };
    case 'GeometryCollection': {
      const parts = geometry.geometries.map(geometryParts);
      return { points: parts.flatMap(p => p.points), paths: parts.flatMap(p => p.paths) };
    }
    default: throw new Error('Validate the geometry before measuring it.');
  }
}

export function summarizeSketch(input) {
  const collection = validateSketch(input);
  let positions = 0, totalMetres = 0;
  const bounds = [Infinity, Infinity, -Infinity, -Infinity];
  const features = collection.features.map((feature, index) => {
    const parts = geometryParts(feature.geometry);
    let metres = 0;
    parts.paths.forEach(path => { for (let i = 1; i < path.length; i += 1) metres += distanceMetres(path[i - 1], path[i]); });
    parts.points.forEach(p => {
      bounds[0] = Math.min(bounds[0], p[0]); bounds[1] = Math.min(bounds[1], p[1]);
      bounds[2] = Math.max(bounds[2], p[0]); bounds[3] = Math.max(bounds[3], p[1]);
    });
    positions += parts.points.length; totalMetres += metres;
    let initialBearing = null;
    if (feature.geometry.type === 'LineString') {
      const coords = feature.geometry.coordinates;
      for (let i = 1; i < coords.length && initialBearing === null; i += 1) initialBearing = bearing(coords[0], coords[i]);
    }
    const result = { index, geometryType: feature.geometry.type, coordinatePositions: parts.points.length,
      horizontalLengthMetres: metres, horizontalLengthFeet: metres / METRES_PER_FOOT,
      initialBearingDegrees: initialBearing };
    if ('id' in feature) result.id = feature.id;
    return result;
  });
  return { featureCount: collection.features.length, coordinatePositions: positions,
    horizontalLengthMetres: totalMetres, horizontalLengthFeet: totalMetres / METRES_PER_FOOT,
    boundingBox: positions ? bounds : null, features };
}

/** Integration-neutral project envelope. This is not the legacy Street Concept app's project schema. */
export function buildConceptProject(input, { name = 'Street concept sketch', exportedAt = new Date().toISOString() } = {}) {
  const geometry = validateSketch(input);
  assert(typeof name === 'string' && name.trim().length > 0, 'Give the sketch a name.');
  assert(typeof exportedAt === 'string' && Number.isFinite(Date.parse(exportedAt)), 'A valid export timestamp is required.');
  return { schema: CONCEPT_SCHEMA, name: name.trim(), exportedAt,
    coordinateReferenceSystem: 'EPSG:4326', coordinateOrder: ['longitude', 'latitude'],
    geometry, summary: summarizeSketch(geometry),
    measurementMethod: { model: 'spherical great-circle', radiusMetres: EARTH_RADIUS_M,
      lengthUnit: 'international foot', metresPerFoot: METRES_PER_FOOT, horizontalOnly: true,
      polygonMeasurement: 'perimeter of all rings; no area calculation' },
    geometryTreatment: 'Coordinates, feature IDs, properties and source metadata preserved; no snapping, fitting or design dimensions applied.' };
}

export function geoJSONText(input) { return JSON.stringify(validateSketch(input), null, 2) + '\n'; }
export function projectJSONText(input, options = {}) { return JSON.stringify(buildConceptProject(input, options), null, 2) + '\n'; }
