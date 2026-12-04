// Attach the unmodified catalog DWG for each placement. The source DWGs travel beside
// this drawing, preserving all blocks, layers, text styles and dynamic evaluation graphs.
import {convertDrawing} from '../cad-codec/engine.js';

function parseRecords(text) {
  const lines = text.trimEnd().split(/\r?\n/);
  if (lines.length % 2) throw Error('Incomplete workspace DXF.');
  const records = [];
  let record;
  for (let i = 0; i < lines.length; i += 2) {
    const group = Number(lines[i].trim()), value = lines[i + 1];
    if (!Number.isInteger(group)) throw Error('Invalid DXF group code.');
    if (group === 0 || !record) {
      record = [];
      records.push(record);
    }
    record.push([group, value]);
  }
  return records;
}

const value = (record, code) => record.find(pair => pair[0] === code)?.[1];
const type = record => record[0][0] === 0 ? record[0][1] : '';

function headerValue(header, name, values) {
  const index = header.findIndex(([code, val]) => code === 9 && val === name);
  if (index < 0) { header.push([9, name], ...values); return; }
  let end = index + 1;
  while (end < header.length && header[end][0] !== 9) end++;
  header.splice(index + 1, end - index - 1, ...values);
}

function currentExtent(header, name) {
  const index = header.findIndex(([code, val]) => code === 9 && val === name);
  if (index < 0) return null;
  const x = Number(header[index + 1]?.[1]), y = Number(header[index + 2]?.[1]);
  return Number.isFinite(x) && Number.isFinite(y) && Math.max(Math.abs(x), Math.abs(y)) < 1e19 ? [x, y] : null;
}

function scope(records, tag, name, endType) {
  const index = records.findIndex(r => type(r) === tag && value(r, 2) === name);
  const end = records.findIndex((r, i) => i > index && type(r) === endType);
  if (index < 0 || end < 0) throw Error('Workspace drawing lacks ' + name + ' ' + tag.toLowerCase() + '.');
  return {header: records[index], end: records[end], members: records.slice(index + 1, end)};
}

async function blankDrawing() {
  const response = await fetch('/cad-legend/template.dxf.in', {cache: 'no-cache'});
  if (!response.ok) throw Error('The catalog drawing template could not load.');
  const fields = {RECORDS:'', BLOCKS:'', ENTITIES:'', NEXT:'400', COUNT:2, ZERO:0, EXTMINX:0, EXTMINY:0,
    EXTMAXX:1, EXTMAXY:1, LIMMINX:0, LIMMINY:0, LIMMAXX:1, LIMMAXY:1, CENTERX:0, CENTERY:0, VHEIGHT:1};
  const template = await response.text();
  return template.replace(/@([A-Z]+)@(\n?)/g, (_, key, newline) => {
    if (!Object.hasOwn(fields, key)) throw Error('Unexpected workspace template field: ' + key);
    return String(fields[key]) + (fields[key] === '' ? '' : newline);
  });
}

function referenceTransform(p) {
  const x = Number(p.x ?? 0), y = Number(p.y ?? 0), rot = Number(p.rot ?? 0);
  const scale = Number(p.scale ?? 1) * (p.row.units === 'in' ? 1 / 12 : 1);
  if (![x, y, rot, scale].every(Number.isFinite) || scale <= 0) throw Error('Invalid block placement: ' + p.row.code);
  const sx = p.flip ? -scale : scale;
  const radians = rot * Math.PI / 180, c = Math.cos(radians), s = Math.sin(radians);
  const world = (u, v) => [x + u*sx*c - v*scale*s, y + u*sx*s + v*scale*c];
  const [x0, y0, x1, y1] = p.row.bounds;
  // Native design files insert at 0,0. A sign file instead contains a plotted legend cell
  // whose artwork is scaled and translated inside a lower-left-origin block.
  const fit = p.row.kind === 'sign' ? self.SSSLegendDXF.fit(p.row.bounds) : {s: 1, x: 0, y: 0};
  if (![fit.s, fit.x, fit.y].every(Number.isFinite) || fit.s <= 0) throw Error('Invalid catalog cell size: ' + p.row.code);
  const origin = world(-fit.x / fit.s, -fit.y / fit.s);
  // XCLIP uses coordinates of the source DWG. A small margin admits edge lineweights and
  // gives a finite clipping window for single-line blocks. The separate source caption sits outside.
  const pad = p.row.kind === 'sign' ? 0.015 : Math.max(0.001, Math.min(0.05, 0.005 * Math.max(x1 - x0, y1 - y0)));
  const clip = [x0*fit.s+fit.x-pad, y0*fit.s+fit.y-pad, x1*fit.s+fit.x+pad, y1*fit.s+fit.y+pad];
  const corners = [[x0,y0], [x0,y1], [x1,y0], [x1,y1]].map(([u,v]) => world(u,v));
  return {origin, sx: sx / fit.s, sy: scale / fit.s, rot, clip, corners};
}

function addReferences(text, placements, hasBase) {
  const records = parseRecords(text);
  const tables = {};
  for (const name of ['BLOCK_RECORD','LAYER']) tables[name] = scope(records, 'TABLE', name, 'ENDTAB');
  const blocks = scope(records, 'SECTION', 'BLOCKS', 'ENDSEC');
  const entities = scope(records, 'SECTION', 'ENTITIES', 'ENDSEC');
  const objects = scope(records, 'SECTION', 'OBJECTS', 'ENDSEC');
  const classes = scope(records, 'SECTION', 'CLASSES', 'ENDSEC');
  const header = scope(records, 'SECTION', 'HEADER', 'ENDSEC').header;
  const viewport = scope(records, 'TABLE', 'VPORT', 'ENDTAB').members.find(r => value(r, 2)?.toUpperCase() === '*ACTIVE');
  const blockTable = tables.BLOCK_RECORD;
  const model = blockTable.members.find(r => value(r, 2)?.toUpperCase() === '*MODEL_SPACE');
  if (!model) throw Error('Workspace model space is missing.');

  // Seed from both the allocator and existing objects. A reused handle breaks block references in AutoCAD.
  let maxHandle = 0x400;
  for (const rec of records) for (const [code, val] of rec) {
    if (code === 5 || code === 105) maxHandle = Math.max(maxHandle, parseInt(val, 16) || 0);
  }
  const handle = () => (++maxHandle).toString(16).toUpperCase();
  const tableNames = {};
  for (const [name, table] of Object.entries(tables)) {
    table.additions = [];
    tableNames[name] = new Set(table.members.map(rec => value(rec, 2)?.toUpperCase()));
  }
  function addTableRecord(tableName, name, fields) {
    const recordHandle = handle();
    tables[tableName].additions.push([[0, tableName], [5, recordHandle], [330, value(tables[tableName].header, 5)],
      [100, 'AcDbSymbolTableRecord'], ...fields]);
    tableNames[tableName].add(name.toUpperCase());
    return recordHandle;
  }
  function ensureLayer(name) {
    if (!name || tableNames.LAYER.has(name.toUpperCase())) return;
    const noPlot = ['DEFPOINTS','NOPLOT'].includes(name.toUpperCase());
    addTableRecord('LAYER', name, [[100, 'AcDbLayerTableRecord'], [2,name], [70,0], [62,7], [6,'Continuous'], [290,noPlot ? 0 : 1]]);
  }
  const definitions = [], inserts = [], filters = [], registered = new Map();
  function define(row) {
    if (registered.has(row.sha256)) return registered.get(row.sha256);
    let name = row.blockName;
    for (let suffix = 2; tableNames.BLOCK_RECORD.has(name.toUpperCase()); suffix++) name = row.blockName + '_' + suffix;
    const owner = addTableRecord('BLOCK_RECORD', name, [[100,'AcDbBlockTableRecord'],[2,name],[340,'0']]);
    definitions.push([[0,'BLOCK'],[5,handle()],[330,owner],[100,'AcDbEntity'],[8,'0'],[100,'AcDbBlockBegin'],
      [2,name],[70,20],[10,0],[20,0],[30,0],[3,name],[1,'sources/' + row.sha256 + '.dwg']]);
    definitions.push([[0,'ENDBLK'],[5,handle()],[330,owner],[100,'AcDbEntity'],[8,'0'],[100,'AcDbBlockEnd']]);
    // The native sign caption lives on a separate layer. Persist an xref-layer override as well
    // as the clip, so CAD font substitution cannot reflow a long catalog code into the sign face.
    if (row.kind === 'sign') {
      const caption = name + '|P-SIGN-TEXT';
      addTableRecord('LAYER', caption, [[100,'AcDbLayerTableRecord'],[2,caption],[70,17],[62,-7],[6,'Continuous'],[290,0]]);
    }
    registered.set(row.sha256, name);
    return name;
  }
  function addClip(insertHandle, clip) {
    const extension = handle(), directory = handle(), filter = handle();
    function dictionary(id, owner, key, child) {
      return [[0,'DICTIONARY'],[5,id],[330,owner],[100,'AcDbDictionary'],[280,1],[281,1],[3,key],[350,child]];
    }
    const identity = [1,0,0,0, 0,1,0,0, 0,0,1,0].map(v => [40,v]);
    filters.push(dictionary(extension, insertHandle, 'ACAD_FILTER', directory), dictionary(directory, extension, 'SPATIAL', filter),
      [[0,'SPATIAL_FILTER'],[5,filter],[102,'{ACAD_REACTORS'],[330,directory],[102,'}'],[330,directory],
        [100,'AcDbFilter'],[100,'AcDbSpatialFilter'],[70,2],[10,clip[0]],[20,clip[1]],[10,clip[2]],[20,clip[3]],
        [210,0],[220,0],[230,1],[11,0],[21,0],[31,0],[71,1],[72,0],[73,0], ...identity, ...identity]);
    return extension;
  }

  let extentMin = hasBase ? currentExtent(header, '$EXTMIN') : null;
  let extentMax = hasBase ? currentExtent(header, '$EXTMAX') : null;
  for (const p of placements) {
    const name = define(p.row);
    const {origin, sx, sy, rot, clip, corners} = referenceTransform(p);
    const layer = p.layer || '0';
    ensureLayer(layer);
    const id = handle(), extension = addClip(id, clip);
    inserts.push([[0,'INSERT'],[5,id],[102,'{ACAD_XDICTIONARY'],[360,extension],[102,'}'],[330,value(model,5)],
      [100,'AcDbEntity'],[8,layer],[100,'AcDbBlockReference'],
      [2,name],[10,origin[0]],[20,origin[1]],[30,0],[41,sx],[42,sy],[43,sy],[50,rot]]);
    for (const [px,py] of corners) {
      extentMin = extentMin ? [Math.min(extentMin[0], px), Math.min(extentMin[1], py)] : [px,py];
      extentMax = extentMax ? [Math.max(extentMax[0], px), Math.max(extentMax[1], py)] : [px,py];
    }
  }

  const before = new Map([[blocks.end, definitions], [entities.end, inserts], [objects.end, filters]]);
  // This ObjectDBX class is required for DWG encoders to preserve native XCLIP objects.
  if (!classes.members.some(r => value(r, 1) === 'SPATIAL_FILTER')) {
    before.set(classes.end, [[[0,'CLASS'],[1,'SPATIAL_FILTER'],[2,'AcDbSpatialFilter'],[3,'ObjectDBX Classes'],[90,0],[280,0],[281,0]]]);
  }
  for (const table of Object.values(tables)) {
    if (!table.additions.length) continue;
    before.set(table.end, table.additions);
    const count = table.header.find(([code]) => code === 70);
    if (count) count[1] = table.members.length + table.additions.length;
  }
  headerValue(header, '$HANDSEED', [[5,handle()]]);
  headerValue(header, '$INSUNITS', [[70,2]]);
  headerValue(header, '$VISRETAIN', [[70,1]]);
  headerValue(header, '$XCLIPFRAME', [[280,0]]);
  if (extentMin && extentMax) {
    for (const [name, extent] of [['$EXTMIN',extentMin],['$EXTMAX',extentMax],['$LIMMIN',extentMin],['$LIMMAX',extentMax]]) {
      const coords = [[10,extent[0]],[20,extent[1]]];
      if (name.startsWith('$EXT')) coords.push([30,0]);
      headerValue(header, name, coords);
    }
    if (viewport) {
      const dimensions = [extentMax[0]-extentMin[0], extentMax[1]-extentMin[1]];
      const ratio = Number(value(viewport, 41)) || 1;
      const values = {12:(extentMin[0]+extentMax[0])/2,22:(extentMin[1]+extentMax[1])/2,
        40:Math.max(1, dimensions[0]/ratio, dimensions[1])*1.08};
      for (const pair of viewport) if (Object.hasOwn(values,pair[0])) pair[1]=values[pair[0]];
    }
  }
  const out = [];
  const append = rec => { for (const [key, val] of rec) out.push(key, val); };
  for (const rec of records) {
    for (const extra of before.get(rec) || []) append(extra);
    append(rec);
  }
  return out.join('\n') + '\n';
}

export async function composeWorkspace(baseDwg, placements) {
  if (!placements.length) {
    if (!baseDwg) throw Error('The workspace is empty.');
    return baseDwg;
  }
  if (placements.some(p => p.row.kind === 'sign') && !self.SSSLegendDXF) await import('../js/sign-legend-dxf.js');
  const text = baseDwg ? new TextDecoder().decode(await convertDrawing(baseDwg, false)) : await blankDrawing();
  const dxf = addReferences(text, placements, Boolean(baseDwg));
  return convertDrawing(new TextEncoder().encode(dxf), true);
}
