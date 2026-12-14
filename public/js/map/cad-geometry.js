/** Bounded, deterministic map-to-CAD geometry. Browser/worker/Node; no network or DOM. */
const DEG = Math.PI / 180;
const WGS84 = { a: 6378137, e2: 0.0066943799901413165 };
const GRS80 = { a: 6378137, e2: 0.006694380022900787 };
export const METRES_PER_US_SURVEY_FOOT = 1200 / 3937;
export const SQUARE_METRES_PER_SQUARE_MILE = 1609.344 ** 2;
export const CAD_LIMITS = Object.freeze({
  maxAreaSqMi: 1, maxAreaM2: SQUARE_METRES_PER_SQUARE_MILE,
  maxSideM: 2 * 1609.344, maxFeatures: 20000, maxEntities: 50000,
  maxVertices: 250000, maxOutputBytes: 25 * 1024 * 1024,
  maxSourceBytes: 64 * 1024 * 1024, maxInputFeatures: 200000,
  maxInputVertices: 1000000, maxGeometryDepth: 8,
});

export const CAD_CRS = Object.freeze({
  'EPSG:2229': Object.freeze({ code: 'EPSG:2229', name: 'NAD83 / California zone 5 (US survey feet)',
    units: 'us-survey-feet', metresPerUnit: METRES_PER_US_SURVEY_FOOT,
    datumOperation: 'WGS84 to NAD83 null shift; no survey datum or epoch adjustment.' }),
  'EPSG:2230': Object.freeze({ code: 'EPSG:2230', name: 'NAD83 / California zone 6 (US survey feet)',
    units: 'us-survey-feet', metresPerUnit: METRES_PER_US_SURVEY_FOOT,
    datumOperation: 'WGS84 to NAD83 null shift; no survey datum or epoch adjustment.' }),
  'EPSG:32611': Object.freeze({ code: 'EPSG:32611', name: 'WGS84 / UTM zone 11N (metres)',
    units: 'metres', metresPerUnit: 1, datumOperation: 'WGS84; no datum shift.' }),
});

function fail(message, code = 'INVALID_GEOMETRY') {
  const error = new Error(message); error.code = code; throw error;
}
function assert(test, message, code) { if (!test) fail(message, code); }
function limitsFor(overrides = {}) {
  const limits = { ...CAD_LIMITS };
  for (const [key, value] of Object.entries(overrides)) {
    assert(key in limits && Number.isFinite(value) && value > 0, 'Invalid CAD export limit.');
    // Callers may tighten limits, never bypass the published ceilings.
    limits[key] = Math.min(limits[key], value);
  }
  return limits;
}
function checkedBounds(bounds) {
  assert(Array.isArray(bounds) && bounds.length === 4 && bounds.every(Number.isFinite),
    'Choose a rectangular export area on the map.', 'INVALID_BOUNDS');
  const [west, south, east, north] = bounds;
  assert(west >= -180 && east <= 180 && south >= -80 && north <= 84 && west < east && south < north && east - west <= 180,
    'The export area must have valid, ordered longitude and latitude bounds.', 'INVALID_BOUNDS');
  return bounds;
}

/** Exact WGS84 ellipsoid surface integral between parallels and meridians, not Web Mercator area. */
export function measureBounds(bounds) {
  const [west, south, east, north] = checkedBounds(bounds);
  const { a, e2 } = WGS84, e = Math.sqrt(e2);
  const primitive = latitude => {
    const u = Math.sin(latitude * DEG);
    return u / (2 * (1 - e2 * u * u)) + Math.atanh(e * u) / (2 * e);
  };
  const areaM2 = a * a * (1 - e2) * (east - west) * DEG * (primitive(north) - primitive(south));
  const closestToEquator = south <= 0 && north >= 0 ? 0 : Math.min(Math.abs(south), Math.abs(north));
  const latitude = closestToEquator * DEG;
  const widthM = (east - west) * DEG * a * Math.cos(latitude) / Math.sqrt(1 - e2 * Math.sin(latitude) ** 2);
  // Simpson integration is sub-millimetre over the permitted two-mile extent.
  const radius = lat => a * (1 - e2) / (1 - e2 * Math.sin(lat) ** 2) ** 1.5;
  const s = south * DEG, n = north * DEG;
  const heightM = (n - s) * (radius(s) + 4 * radius((n + s) / 2) + radius(n)) / 6;
  return { bounds: bounds.slice(), areaM2, areaSqMi: areaM2 / SQUARE_METRES_PER_SQUARE_MILE,
    widthM, heightM, widthMi: widthM / 1609.344, heightMi: heightM / 1609.344 };
}

export function validateBounds(bounds, overrides = {}) {
  const result = measureBounds(bounds), limits = limitsFor(overrides);
  assert(result.areaM2 <= Math.min(limits.maxAreaM2, limits.maxAreaSqMi * SQUARE_METRES_PER_SQUARE_MILE),
    `The selected area is ${result.areaSqMi.toFixed(3)} sq mi. Reduce it to 1 sq mi or less.`, 'AREA_LIMIT');
  assert(Math.max(result.widthM, result.heightM) <= limits.maxSideM,
    'Keep each side of the export area at 2 miles or less.', 'SIDE_LIMIT');
  return result;
}

function cleanName(value) {
  const name = String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[<>/\\":;?*|=,\x00-\x1f\x7f-\uffff]/g, '-').replace(/\s+/g, ' ').trim();
  return (name || 'Map layer').slice(0, 120);
}

/** Keep map titles whenever CAD permits; case-insensitive collisions receive stable suffixes. */
export function makeLayerNames(layers) {
  assert(Array.isArray(layers), 'The map layer list is unavailable.');
  const ids = new Set(), names = new Map(), used = new Set(['0', 'defpoints']);
  const ordered = layers.map(layer => {
    assert(layer && typeof layer.id === 'string' && layer.id && !ids.has(layer.id), 'Every export layer must have a unique ID.');
    ids.add(layer.id);
    return { id: layer.id, base: cleanName(layer.name || layer.title || layer.id) };
  }).sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  for (const layer of ordered) {
    let candidate = layer.base, suffix = 1;
    while (used.has(candidate.toLowerCase())) candidate = `${layer.base.slice(0, 112)}_${++suffix}`;
    used.add(candidate.toLowerCase()); names.set(layer.id, candidate);
  }
  return layers.map(layer => ({ ...layer, sourceName: layer.name || layer.title || layer.id, name: names.get(layer.id) }));
}

const same = (a, b) => a[0] === b[0] && a[1] === b[1];
const inside = (p, b) => p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3];
function position(value, state) {
  assert(Array.isArray(value) && value.length >= 2 && Number.isFinite(value[0]) && Number.isFinite(value[1]) &&
    value[0] >= -180 && value[0] <= 180 && value[1] >= -90 && value[1] <= 90,
  'Map geometry contains invalid longitude or latitude coordinates.');
  if (state) {
    state.inputVertices++;
    assert(state.inputVertices <= state.maxInputVertices,
      'The source geometry is too detailed. Choose fewer layers or a smaller area.', 'INPUT_VERTEX_LIMIT');
  }
  return [value[0], value[1]];
}

/** Liang-Barsky segment clipping preserves original segments and never adds boundary connectors. */
function clipSegment(a, z, bounds) {
  const dx = z[0] - a[0], dy = z[1] - a[1];
  let begin = 0, end = 1;
  const p = [-dx, dx, -dy, dy], q = [a[0] - bounds[0], bounds[2] - a[0], a[1] - bounds[1], bounds[3] - a[1]];
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) { if (q[i] < 0) return null; continue; }
    const r = q[i] / p[i];
    if (p[i] < 0) begin = Math.max(begin, r); else end = Math.min(end, r);
    if (begin > end) return null;
  }
  const point = t => [Math.min(bounds[2], Math.max(bounds[0], a[0] + t * dx)), Math.min(bounds[3], Math.max(bounds[1], a[1] + t * dy))];
  const start = begin === 0 ? a.slice() : point(begin), stop = end === 1 ? z.slice() : point(end);
  return same(start, stop) ? null : [start, stop];
}

function clipPath(raw, bounds, state, ring = false) {
  assert(Array.isArray(raw) && raw.length >= (ring ? 4 : 2), 'Map geometry contains an incomplete line or polygon ring.');
  const coords = raw.map(p => position(p, state));
  if (ring) assert(same(coords[0], coords.at(-1)), 'Map polygon rings must be closed.');
  const paths = []; let active = null;
  for (let i = 1; i < coords.length; i++) {
    const segment = clipSegment(coords[i - 1], coords[i], bounds);
    if (!segment) {
      // Repeated vertices on an otherwise continuous line do not break the path.
      if (!same(coords[i - 1], coords[i]) || !inside(coords[i], bounds)) active = null;
      continue;
    }
    if (active && same(active.at(-1), segment[0])) {
      if (!same(active.at(-1), segment[1])) active.push(segment[1]);
    } else { active = segment; paths.push(active); }
  }
  if (ring && paths.length > 1 && same(paths.at(-1).at(-1), paths[0][0])) {
    const joined = paths.pop().concat(paths.shift().slice(1)); paths.unshift(joined);
  }
  return paths;
}

function geometryParts(geometry, bounds, state, depth = 0) {
  assert(geometry && typeof geometry === 'object', 'Map geometry is unavailable.');
  assert(depth <= state.maxGeometryDepth, 'Map geometry nesting is too deep.', 'GEOMETRY_DEPTH');
  const result = { points: [], paths: [] }, c = geometry.coordinates;
  const points = raw => {
    assert(Array.isArray(raw), 'Map point coordinates are unavailable.');
    for (const value of raw) { const p = position(value, state); if (inside(p, bounds)) result.points.push(p); }
  };
  const paths = (raw, ring = false) => {
    assert(Array.isArray(raw), 'Map line coordinates are unavailable.');
    for (const line of raw) for (const part of clipPath(line, bounds, state, ring)) result.paths.push(part);
  };
  switch (geometry.type) {
    case 'Point': points([c]); break;
    case 'MultiPoint': points(c); break;
    case 'LineString': paths([c]); break;
    case 'MultiLineString': paths(c); break;
    case 'Polygon': paths(c, true); break;
    case 'MultiPolygon':
      assert(Array.isArray(c), 'Map polygon coordinates are unavailable.');
      for (const polygon of c) paths(polygon, true); break;
    case 'GeometryCollection':
      assert(Array.isArray(geometry.geometries), 'Map geometry collection is unavailable.');
      for (const child of geometry.geometries) {
        const part = geometryParts(child, bounds, state, depth + 1);
        for (const point of part.points) result.points.push(point);
        for (const path of part.paths) result.paths.push(path);
      }
      break;
    default: fail(`Unsupported map geometry: ${String(geometry.type)}.`);
  }
  return result;
}

function combineParts({ points, paths }) {
  const geometries = [];
  if (points.length) geometries.push(points.length === 1 ? { type: 'Point', coordinates: points[0] } : { type: 'MultiPoint', coordinates: points });
  if (paths.length) geometries.push(paths.length === 1 ? { type: 'LineString', coordinates: paths[0] } : { type: 'MultiLineString', coordinates: paths });
  return geometries.length === 0 ? null : geometries.length === 1 ? geometries[0] : { type: 'GeometryCollection', geometries };
}

/** Polygon boundaries become linework; holes survive and no edges are invented along the crop. */
export function clipGeometry(geometry, bounds, options = {}) {
  checkedBounds(bounds);
  const limits = limitsFor(options.limits), state = { ...limits, inputVertices: 0 };
  return combineParts(geometryParts(geometry, bounds, state));
}

// LCC 2SP, EPSG/PROJ definitions; see https://proj.org/en/stable/operations/projections/lcc.html.
function lccProjector(code) {
  const { a, e2 } = GRS80, e = Math.sqrt(e2);
  const p = code === 'EPSG:2229' ? { lat0: 33.5, lon0: -118, lat1: 35 + 28 / 60, lat2: 34 + 2 / 60 } :
    { lat0: 32 + 10 / 60, lon0: -116.25, lat1: 33 + 53 / 60, lat2: 32 + 47 / 60 };
  const t = phi => Math.tan(Math.PI / 4 - phi / 2) / ((1 - e * Math.sin(phi)) / (1 + e * Math.sin(phi))) ** (e / 2);
  const m = phi => Math.cos(phi) / Math.sqrt(1 - e2 * Math.sin(phi) ** 2);
  const p1 = p.lat1 * DEG, p2 = p.lat2 * DEG;
  const n = (Math.log(m(p1)) - Math.log(m(p2))) / (Math.log(t(p1)) - Math.log(t(p2)));
  const F = m(p1) / (n * t(p1) ** n), rho0 = a * F * t(p.lat0 * DEG) ** n;
  // EPSG false origins are stored as 6,561,666.667 and 1,640,416.667 US ft.
  const x0 = 6561666.667 * METRES_PER_US_SURVEY_FOOT, y0 = 1640416.667 * METRES_PER_US_SURVEY_FOOT;
  return ([lon, lat]) => {
    const rho = a * F * t(lat * DEG) ** n, theta = n * (lon - p.lon0) * DEG;
    return [(x0 + rho * Math.sin(theta)) / METRES_PER_US_SURVEY_FOOT,
      (y0 + rho0 - rho * Math.cos(theta)) / METRES_PER_US_SURVEY_FOOT];
  };
}

function utm11([lon, lat]) {
  const { a, e2 } = WGS84, ep2 = e2 / (1 - e2), phi = lat * DEG;
  const sin = Math.sin(phi), cos = Math.cos(phi), tan = Math.tan(phi);
  const N = a / Math.sqrt(1 - e2 * sin * sin), T = tan * tan, C = ep2 * cos * cos, A = (lon + 117) * DEG * cos;
  const e4 = e2 * e2, e6 = e4 * e2;
  const M = a * ((1 - e2 / 4 - 3 * e4 / 64 - 5 * e6 / 256) * phi -
    (3 * e2 / 8 + 3 * e4 / 32 + 45 * e6 / 1024) * Math.sin(2 * phi) +
    (15 * e4 / 256 + 45 * e6 / 1024) * Math.sin(4 * phi) - 35 * e6 / 3072 * Math.sin(6 * phi));
  return [500000 + 0.9996 * N * (A + (1 - T + C) * A ** 3 / 6 + (5 - 18 * T + T ** 2 + 72 * C - 58 * ep2) * A ** 5 / 120),
    0.9996 * (M + N * tan * (A ** 2 / 2 + (5 - T + 9 * C + 4 * C ** 2) * A ** 4 / 24 + (61 - 58 * T + T ** 2 + 600 * C - 330 * ep2) * A ** 6 / 720))];
}

/** Coordinates remain in the selected CRS's full easting/northing, never a shifted local origin. */
export function createProjector(code = 'EPSG:2229') {
  assert(typeof code === 'string' && Object.hasOwn(CAD_CRS, code), 'Choose a supported CAD coordinate system.', 'INVALID_CRS');
  const project = code === 'EPSG:32611' ? utm11 : lccProjector(code);
  return value => {
    const p = position(value);
    assert(p[1] >= 0 && p[1] < 84 && Math.abs(p[0] + 117) <= 6,
      'This CAD coordinate system is intended for the Southern California map.', 'CRS_EXTENT');
    const xy = project(p);
    assert(xy.every(Number.isFinite), 'A map coordinate could not be projected.', 'PROJECTION_FAILED');
    return xy;
  };
}

const pointKey = p => `${p[0].toFixed(10)},${p[1].toFixed(10)}`;
function leastRotation(values) {
  // Booth's algorithm makes closed-ring de-duplication linear, including long pavement outlines.
  const n = values.length, doubled = values.concat(values); let i = 0, j = 1, k = 0;
  while (i < n && j < n && k < n) {
    const a = doubled[i + k], b = doubled[j + k];
    if (a === b) { k++; continue; }
    if (a > b) { i += k + 1; if (i === j) i++; }
    else { j += k + 1; if (i === j) j++; }
    k = 0;
  }
  const start = Math.min(i, j); return doubled.slice(start, start + n).join(';');
}
function pathKey(path) {
  const closed = same(path[0], path.at(-1));
  const keys = (closed ? path.slice(0, -1) : path).map(pointKey);
  const forward = closed ? leastRotation(keys) : keys.join(';');
  const reverse = closed ? leastRotation(keys.reverse()) : keys.reverse().join(';');
  return `${closed ? 'R' : 'L'}:${forward < reverse ? forward : reverse}`;
}

/**
 * Prepare source layers [{id,name,color,features}] for the native DWG writer.
 * Input is WGS84 GeoJSON. All limits are hard stops; a partial drawing is never returned.
 * Only identical geometry is removed. Same-id complementary vector-tile fragments survive.
 */
export function prepareDrawing(inputLayers, bounds, options = {}) {
  const limits = limitsFor(options.limits), selection = validateBounds(bounds, limits);
  const code = options.crs || 'EPSG:2229', project = createProjector(code), crs = CAD_CRS[code];
  const sourceLayers = makeLayerNames(inputLayers);
  assert(sourceLayers.length > 0, 'Turn on at least one vector layer to export.', 'EMPTY_LAYERS');
  const stats = { sourceFeatures: 0, features: 0, entities: 0, vertices: 0, duplicatesRemoved: 0,
    inputVertices: 0, estimatedBytes: 4096, layers: 0 };
  const state = { ...limits, inputVertices: 0 }, layers = [], xyBounds = [Infinity, Infinity, -Infinity, -Infinity];
  function quota() {
    assert(stats.features <= limits.maxFeatures, 'The selection exceeds 20,000 features. Choose fewer layers or a smaller area.', 'FEATURE_LIMIT');
    assert(stats.entities <= limits.maxEntities, 'The selection exceeds 50,000 CAD entities. Choose fewer layers or a smaller area.', 'ENTITY_LIMIT');
    assert(stats.vertices <= limits.maxVertices, 'The selection exceeds 250,000 vertices. Choose fewer layers or a smaller area.', 'VERTEX_LIMIT');
    assert(stats.estimatedBytes <= limits.maxOutputBytes, 'The estimated drawing exceeds 25 MiB. Choose fewer layers or a smaller area.', 'OUTPUT_LIMIT');
  }
  const projected = p => {
    const xy = project(p);
    xyBounds[0] = Math.min(xyBounds[0], xy[0]); xyBounds[1] = Math.min(xyBounds[1], xy[1]);
    xyBounds[2] = Math.max(xyBounds[2], xy[0]); xyBounds[3] = Math.max(xyBounds[3], xy[1]);
    return xy;
  };
  for (const layer of sourceLayers) {
    const source = layer.features?.type === 'FeatureCollection' ? layer.features.features : layer.features;
    assert(Array.isArray(source), `The ${layer.sourceName} layer has no readable geometry.`);
    const seen = new Set(), features = [];
    for (const feature of source) {
      stats.sourceFeatures++;
      assert(stats.sourceFeatures <= limits.maxInputFeatures,
        'The source contains too many features. Choose fewer layers or a smaller area.', 'INPUT_FEATURE_LIMIT');
      assert(feature?.type === 'Feature', `The ${layer.sourceName} layer contains an invalid feature.`);
      if (feature.geometry === null) continue; // GeoJSON explicitly permits null geometry.
      const parts = geometryParts(feature.geometry, bounds, state), unique = { points: [], paths: [] };
      // Archive-local IDs can collide across jurisdictions. Even within a
      // single source several signs may occupy the very same post.
      const props=feature.properties||{};
      const record=feature.sdsSourceLayer ? JSON.stringify([feature.sdsSourceLayer,feature.id,
        Object.keys(props).sort().map(k=>[k,props[k]])]) : '';
      for (const p of parts.points) {
        const key = `P:${record}:${pointKey(p)}`;
        if (seen.has(key)) { stats.duplicatesRemoved++; continue; }
        seen.add(key); unique.points.push(p);
      }
      for (const path of parts.paths) {
        const key = record + '|' + pathKey(path);
        if (seen.has(key)) { stats.duplicatesRemoved++; continue; }
        seen.add(key); unique.paths.push(path);
      }
      if (!unique.points.length && !unique.paths.length) continue;
      stats.features++; stats.entities += unique.points.length + unique.paths.length;
      const vertices = unique.points.length + unique.paths.reduce((sum, path) => sum + path.length - (same(path[0], path.at(-1)) ? 1 : 0), 0);
      stats.vertices += vertices; stats.estimatedBytes += vertices * 80 + (unique.points.length + unique.paths.length) * 400;
      quota();
      const geometry = combineParts({ points: unique.points.map(projected), paths: unique.paths.map(path => path.map(projected)) });
      const output = { type: 'Feature', geometry, properties: feature.properties || {} };
      if (feature.id !== undefined) output.id = feature.id;
      if (feature.sdsSourceLayer) output.sdsSourceLayer=feature.sdsSourceLayer;
      // A clipped tile path can still carry the original full native primitive.
      // At the selection edge the clipped geometry must win over those attributes.
      if (props.primitive && unique.paths.some(path=>path.some(([x,y])=>
        x<=bounds[0]+1e-10||x>=bounds[2]-1e-10||y<=bounds[1]+1e-10||y>=bounds[3]-1e-10))) output.sdsClipped=true;
      features.push(output);
    }
    // Include empty enabled layers in the drawing's layer table; preserve exact map-to-CAD mapping.
    layers.push({ id: layer.id, name: layer.name, sourceName: layer.sourceName, color: layer.color || '#00574A', features });
    stats.estimatedBytes += 512;
    quota();
  }
  stats.inputVertices = state.inputVertices; stats.layers = layers.length;
  assert(stats.entities > 0, 'No vector geometry intersects this area. Choose another area or turn on more layers.', 'EMPTY_GEOMETRY');
  return { layers, crs, units: crs.units, bounds: { geographic: bounds.slice(), projected: xyBounds }, selection, stats,
    geometryTreatment: '2D original boundary linework clipped to the selection; polygon holes retained; no artificial crop edges, curve fitting or snapping.' };
}
