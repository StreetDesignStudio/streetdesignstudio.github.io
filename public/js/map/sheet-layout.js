// SPDX-License-Identifier: GPL-3.0-or-later
// Plan sheet layout for the map CAD export: tiles a selected area with north-up viewports at
// a fixed plan scale on a standard sheet, and builds the sheet drawing (border, title strip,
// scale bar, north arrow, match lines) for sheet-dxf.js.

import {SCALES, SHEET_SIZES, sheetFrame, sheetGround} from './sheet-dxf.js?v=20261214c';
import {createProjector, CAD_CRS} from './cad-geometry.js?v=20261214c';
import {closestAci} from './cad-writer.js?v=20261214c';

export {SCALES, SHEET_SIZES};
export const SHEET_LIMITS = Object.freeze({maxSheets: 40});
export const DEFAULT_SHEET = Object.freeze({size: 'ansi-b', scale: 40});
const FEET = {'us-survey-feet': 1, feet: 1, metres: 1200 / 3937};

export const sheetSize = id => {
  const size = SHEET_SIZES.find(s => s.id === id);
  if (!size) throw Error('Choose a sheet size.');
  return size;
};

/** Projected bounding box [minX,minY,maxX,maxY] of a geographic selection [w,s,e,n]. */
export function projectedBounds(bounds, crs = 'EPSG:2229') {
  const project = createProjector(crs), [w, s, e, n] = bounds;
  const points = [[w, s], [e, s], [e, n], [w, n], [(w + e) / 2, s], [(w + e) / 2, n]].map(project);
  return [Math.min(...points.map(p => p[0])), Math.min(...points.map(p => p[1])),
    Math.max(...points.map(p => p[0])), Math.max(...points.map(p => p[1]))];
}

/** Geographic position of a projected point (Newton iteration on the forward projection). */
export function unproject(xy, crs, seed) {
  const project = createProjector(crs);
  let lon = seed[0], lat = seed[1];
  for (let i = 0; i < 8; i++) {
    const p = project([lon, lat]), h = 1e-5;
    const px = project([lon + h, lat]), py = project([lon, lat + h]);
    const a = (px[0] - p[0]) / h, b = (py[0] - p[0]) / h, c = (px[1] - p[1]) / h, d = (py[1] - p[1]) / h;
    const det = a * d - b * c, ex = xy[0] - p[0], ey = xy[1] - p[1];
    if (!Number.isFinite(det) || Math.abs(det) < 1e-9) break;
    lon += (d * ex - b * ey) / det; lat += (a * ey - c * ex) / det;
    if (Math.abs(ex) + Math.abs(ey) < 1e-4) break;
  }
  return [lon, lat];
}

/**
 * Tile a projected area with sheets. Viewports meet edge to edge at match lines.
 * Sheets are numbered west to east, then north to south.
 */
export function layoutSheets(xy, sizeId = DEFAULT_SHEET.size, scale = DEFAULT_SHEET.scale, units = 'us-survey-feet') {
  const size = sheetSize(sizeId);
  if (!SCALES.includes(scale)) throw Error('Choose a plan scale.');
  const perFoot = FEET[units];
  if (!perFoot) throw Error('Choose CAD coordinates with explicit units.');
  if (!Array.isArray(xy) || xy.length !== 4 || !xy.every(Number.isFinite) || xy[2] <= xy[0] || xy[3] <= xy[1]) throw Error('Select an area first.');
  const ground = sheetGround(size, scale), gw = ground.length * perFoot, gh = ground.width * perFoot;
  const cols = Math.max(1, Math.ceil((xy[2] - xy[0]) / gw - 1e-9)), rows = Math.max(1, Math.ceil((xy[3] - xy[1]) / gh - 1e-9));
  const count = cols * rows;
  if (count > SHEET_LIMITS.maxSheets) {
    throw Error(`This area needs ${count} sheets at 1 in = ${scale} ft on ${size.label}. The limit is ${SHEET_LIMITS.maxSheets}. Choose a smaller scale, a larger sheet or a smaller area.`);
  }
  const x0 = (xy[0] + xy[2]) / 2 - cols * gw / 2, y1 = (xy[1] + xy[3]) / 2 + rows * gh / 2;
  const width = Math.max(2, String(count).length), sheets = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const index = r * cols + c, left = x0 + c * gw, top = y1 - r * gh;
    sheets.push({index, row: r, col: c, name: 'S-' + String(index + 1).padStart(width, '0'),
      target: [left + gw / 2, top - gh / 2], bounds: [left, top - gh, left + gw, top]});
  }
  const neighbour = (r, c) => (r >= 0 && r < rows && c >= 0 && c < cols) ? sheets[r * cols + c].name : null;
  for (const s of sheets) s.match = {west: neighbour(s.row, s.col - 1), east: neighbour(s.row, s.col + 1), north: neighbour(s.row - 1, s.col), south: neighbour(s.row + 1, s.col)};
  return {size, scale, units, cols, rows, ground: {width: gw, height: gh}, sheets};
}

export const SHEET_LAYERS = Object.freeze({
  border: 'G-ANNO-TTLB', text: 'G-ANNO-TTLB-TEXT', match: 'G-ANNO-MATCH', viewport: 'NOPLOT-VPORT', xref: 'X-BASEMAP'
});

const rect = (layer, x0, y0, x1, y1, width) => ({type: 'pl', layer, closed: true, points: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], ...(width ? {width} : {})});
const text = (layer, at, height, value, align = 'ml', rotation = 0) => ({type: 'text', layer, at, height, text: value, align, ...(rotation ? {rotation} : {})});

/** Paper space linework of one sheet, inches. */
export function sheetEntities(layout, sheet, {title = 'STREET DESIGN STUDIO BASE MAP', crsLabel = '', date = ''} = {}) {
  const {size, scale} = layout, f = sheetFrame(size), [x0, y0, x1, y1] = f.border, L = SHEET_LAYERS;
  const small = size.h <= 11, narrow = size.w < 17, big = narrow ? 0.12 : small ? 0.14 : 0.18, fine = small ? 0.07 : 0.09, top = y0 + f.strip;
  const out = [rect(L.border, x0, y0, x1, y1, small ? 0.02 : 0.03), {type: 'pl', layer: L.border, points: [[x0, top], [x1, top]]}];
  // Title, left.
  out.push(text(L.text, [x0 + 0.15, y0 + f.strip * 0.64], big, title.toUpperCase()));
  out.push(text(L.text, [x0 + 0.15, y0 + f.strip * 0.24], fine, 'REFERENCE GEOMETRY FROM PUBLISHED MAP LAYERS. NOT A SURVEY.'));
  // Scale and bar, centre. The bar is two inches of paper: 0, one scale unit, two scale units.
  const cx = (x0 + x1) / 2, by = y0 + f.strip * 0.2, bh = 0.05;
  out.push(text(L.text, [cx, y0 + f.strip * 0.68], big * 0.8, `SCALE: 1" = ${scale}'`, 'mc'));
  out.push(rect(L.border, cx - 1, by, cx + 1, by + bh));
  out.push({type: 'pl', layer: L.border, points: [[cx, by], [cx, by + bh]]});
  out.push({type: 'pl', layer: L.border, points: [[cx - 1, by + bh / 2], [cx, by + bh / 2]], width: bh});
  [[-1, '0'], [0, String(scale)], [1, `${scale * 2} FT`]].forEach(([dx, label]) => out.push(text(L.text, [cx + dx, by + bh + fine * 0.9], fine, label, 'mc')));
  // North arrow (viewports are north up), right of the scale.
  const nx = cx + 1.9, ny = y0 + f.strip * 0.42, nh = f.strip * 0.3;
  out.push({type: 'pl', layer: L.border, closed: true, points: [[nx, ny + nh], [nx - nh * 0.38, ny - nh], [nx, ny - nh * 0.55], [nx + nh * 0.38, ny - nh]]});
  out.push(text(L.text, [nx + nh * 0.75, ny], big * 0.8, 'N', 'mc'));
  // Sheet number, coordinates and date, right.
  out.push(text(L.text, [x1 - 0.15, y0 + f.strip * 0.64], big, `SHEET ${sheet.index + 1} OF ${layout.sheets.length}`, 'mr'));
  out.push(text(L.text, [x1 - 0.15, y0 + f.strip * 0.24], fine, [sheet.name, narrow ? String(crsLabel).split(' ')[0] : crsLabel, date].filter(Boolean).join('   ').toUpperCase(), 'mr'));
  // Match lines on the viewport edges that have a neighbour.
  const v = f.viewport, vx0 = v.cx - v.w / 2, vx1 = v.cx + v.w / 2, vy0 = v.cy - v.h / 2, vy1 = v.cy + v.h / 2, gap = fine * 1.4;
  const label = name => `MATCH LINE - SEE SHEET ${name}`;
  if (sheet.match.north) out.push(text(L.match, [v.cx, vy1 - gap], fine, label(sheet.match.north), 'mc'));
  if (sheet.match.south) out.push(text(L.match, [v.cx, vy0 + gap], fine, label(sheet.match.south), 'mc'));
  if (sheet.match.west) out.push(text(L.match, [vx0 + gap, v.cy], fine, label(sheet.match.west), 'mc', 90));
  if (sheet.match.east) out.push(text(L.match, [vx1 - gap, v.cy], fine, label(sheet.match.east), 'mc', 90));
  return out;
}

/** Arguments for createSheetDxf: the sheet set, with the base map attached or drawn in model space. */
export function buildSheetSet(layout, {title, crsLabel, date, xrefPath = 'basemap.dwg', drawing = null} = {}) {
  const L = SHEET_LAYERS, perFoot = FEET[layout.units];
  const layers = [{name: L.border, color: 7}, {name: L.text, color: 7}, {name: L.match, color: 7}, {name: L.viewport, color: 8, plot: false}];
  const model = [], xrefs = [];
  if (drawing) {
    const taken = new Set(layers.map(l => l.name.toUpperCase()));
    for (const layer of drawing.layers) {
      if (taken.has(layer.name.toUpperCase())) throw Error('A map layer uses a reserved sheet layer name: ' + layer.name + '.');
      taken.add(layer.name.toUpperCase());
      layers.push({name: layer.name, color: closestAci(layer.color)});
      for (const feature of layer.features) {
        const first=model.length;
        geometryEntities(feature.geometry, layer.name, model);
        if (feature.sdsSourceLayer) {
          const record={feature,layerId:layer.id,crs:drawing.crs};
          for (let i=first;i<model.length;i++) model[i].mapRecord=record;
        }
      }
    }
  } else {
    layers.push({name: L.xref, color: 7});
    xrefs.push({name: 'basemap', path: xrefPath, layer: L.xref});
  }
  const f = sheetFrame(layout.size);
  const sheets = layout.sheets.map(sheet => ({name: sheet.name, size: layout.size,
    entities: sheetEntities(layout, sheet, {title, crsLabel, date}),
    viewports: [{layer: L.viewport, cx: f.viewport.cx, cy: f.viewport.cy, w: f.viewport.w, h: f.viewport.h,
      target: sheet.target, viewHeight: f.viewport.h * layout.scale * perFoot, twist: 0}]}));
  return {title: title || 'Street Design Studio plan sheets', units: layout.units, layers, xrefs, model, sheets};
}

function geometryEntities(geometry, layer, out) {
  if (!geometry) return;
  const line = (coordinates, closed = false) => {
    const points = coordinates.map(p => [p[0], p[1]]).filter((p, i, list) => !i || p[0] !== list[i - 1][0] || p[1] !== list[i - 1][1]);
    if (points.length > 2 && points[0][0] === points.at(-1)[0] && points[0][1] === points.at(-1)[1]) { closed = true; points.pop(); }
    if (points.length >= (closed ? 3 : 2)) out.push({type: 'pl', layer, points, closed});
  };
  const c = geometry.coordinates;
  switch (geometry.type) {
    case 'Point': out.push({type: 'point', layer, at: [c[0], c[1]]}); break;
    case 'MultiPoint': c.forEach(p => out.push({type: 'point', layer, at: [p[0], p[1]]})); break;
    case 'LineString': line(c); break;
    case 'MultiLineString': c.forEach(part => line(part)); break;
    case 'Polygon': c.forEach(ring => line(ring, true)); break;
    case 'MultiPolygon': c.forEach(rings => rings.forEach(ring => line(ring, true))); break;
    case 'GeometryCollection': geometry.geometries.forEach(g => geometryEntities(g, layer, out)); break;
    default: throw Error('Unsupported map geometry: ' + String(geometry.type));
  }
}

/* Short label for the title strip, for example "EPSG:2229 (US survey feet)". */
export const crsLabel = code => CAD_CRS[code] ? `${code} (${{'us-survey-feet': 'US survey feet', feet: 'feet', metres: 'metres'}[CAD_CRS[code].units]})` : code;

export const sheetReadme = ({layout, crs, xref, date}) => [
  'STREET DESIGN STUDIO MAP EXPORT',
  '',
  xref ? 'basemap.dwg   Base map linework in model space, one CAD layer per map layer.' : 'sheets.dwg    Base map linework in model space and the plan sheets as layouts.',
  ...(xref ? ['sheets.dwg    Plan sheets. Attaches basemap.dwg as an external reference at 0,0, scale 1, rotation 0.',
    '', 'Keep both files in one folder. The reference path is relative (basemap.dwg).'] : []),
  '',
  `Sheets: ${layout.sheets.length} (${layout.cols} across, ${layout.rows} down), ${layout.size.label}, landscape.`,
  `Plan scale: 1 in = ${layout.scale} ft. Viewports are north up and meet at match lines.`,
  `Coordinates: ${crs}${CAD_CRS[crs] ? ', ' + CAD_CRS[crs].name : ''}.`,
  `Created: ${date}.`,
  '',
  'Layers: G-ANNO-TTLB border and title strip, G-ANNO-TTLB-TEXT sheet text, G-ANNO-MATCH match line labels,',
  'NOPLOT-VPORT viewport frames (does not plot)' + (xref ? ', X-BASEMAP external reference.' : '.'),
  '',
  'Reference geometry from published map layers. Not a survey.',
  ''
].join('\r\n');
