// SPDX-License-Identifier: GPL-3.0-or-later
// R2000 DXF writer for a base map drawing and its plan sheets: layers with linetypes,
// polylines, ROMANS text, block symbols, an external reference, and paper space layouts
// with scaled, rotated viewports. Tag order mirrors ezdxf output (see
// pipeline/browser_cad/build_sheet_template.py). Native DWG encoding is done by
// cad-codec/engine.js.

import {mapRecordTags,formatBulge} from './cad-writer.js?v=20261214d';
import {TEMPLATE,MODEL_HANDLE,PAPER_HANDLE,LAYOUT1_HANDLE,LAYOUT_DICT_HANDLE,LAYER_TABLE_HANDLE,
  BLOCK_TABLE_HANDLE,PLOTSTYLE_HANDLE,FIRST_HANDLE} from './sheet-template.js';

/* Plan scales, feet per plotted inch. */
export const SCALES = Object.freeze([5,10,20,30,40,50,100,250,500]);
/* Landscape sheets, inches. Media names are the AutoCAD "DWG To PDF.pc3" full bleed sizes. */
export const SHEET_SIZES = Object.freeze([
  {id:'ansi-a',label:'8.5 x 11 (Letter)',w:11,h:8.5,media:'ANSI_full_bleed_A_(11.00_x_8.50_Inches)'},
  {id:'ansi-b',label:'11 x 17 (Tabloid)',w:17,h:11,media:'ANSI_full_bleed_B_(17.00_x_11.00_Inches)'},
  {id:'arch-c',label:'18 x 24 (ARCH C)',w:24,h:18,media:'ARCH_full_bleed_C_(24.00_x_18.00_Inches)'},
  {id:'ansi-d',label:'22 x 34 (ANSI D)',w:34,h:22,media:'ANSI_full_bleed_D_(34.00_x_22.00_Inches)'},
  {id:'arch-d',label:'24 x 36 (ARCH D)',w:36,h:24,media:'ARCH_full_bleed_D_(36.00_x_24.00_Inches)'},
  {id:'arch-e1',label:'30 x 42 (ARCH E1)',w:42,h:30,media:'ARCH_full_bleed_E1_(42.00_x_30.00_Inches)'},
  {id:'arch-e',label:'36 x 48 (ARCH E)',w:48,h:36,media:'ARCH_full_bleed_E_(48.00_x_36.00_Inches)'}
].map(Object.freeze));

/* Border, title strip and viewport of a sheet, in paper inches. */
export function sheetFrame(size) {
  const margin = size.h <= 11 ? 0.4 : 0.5, strip = size.h <= 11 ? 0.55 : 0.75;
  const x0 = margin, y0 = margin, x1 = size.w - margin, y1 = size.h - margin;
  return {margin, strip, border:[x0,y0,x1,y1],
    viewport:{cx:(x0+x1)/2, cy:(y0+strip+y1)/2, w:x1-x0, h:y1-y0-strip}};
}
/* Ground size of the viewport of a sheet at a scale, feet. */
export function sheetGround(size, scale) {
  const {viewport} = sheetFrame(size);
  return {length: viewport.w * scale, width: viewport.h * scale};
}

const UNIT_CODES = Object.freeze({'us-survey-feet':21,'feet':2,'metres':6});
const BAD_NAME = /[<>/\\":;?*|=,`\x00-\x1f\x7f]/;
const MAX_ENTITIES = 60000, MAX_VERTICES = 300000, MAX_BYTES = 25 * 1024 * 1024;

function cadString(value) {
  let out = '';
  for (const unit of String(value ?? '').replace(/[\r\n\x00-\x1f]/g,' ')) {
    for (let i = 0; i < unit.length; i++) {
      const code = unit.charCodeAt(i);
      out += code > 127 ? '\\U+' + code.toString(16).toUpperCase().padStart(4,'0') : unit[i];
    }
  }
  return out.slice(0, 250);
}
const num = value => {
  if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > 1e10) throw Error('The drawing contains an invalid coordinate.');
  return String(Object.is(value,-0) ? 0 : Math.round(value * 1e6) / 1e6);
};
const pairs = (...values) => values.join('\n') + '\n';

/**
 * Write one drawing.
 *   layers: [{name, color (ACI 1-255), linetype?, plot?}]
 *   blocks: [{name, entities}]            entities are polylines on layer 0
 *   xrefs:  [{name, path, layer}]         attached at 0,0, scale 1, rotation 0
 *   model:  [entity]
 *   sheets: [{name, size (SHEET_SIZES entry), entities, viewports:[{cx,cy,w,h,target:[x,y],viewHeight,twist}]}]
 * Entities: {type:'pl',layer,points:[[x,y]...],closed?,width?,bulges?}
 *           {type:'text',layer,at:[x,y],height,text,style?,rotation?,oblique?,align?:'mc'|'ml'|'mr'}
 *           {type:'insert',layer,name,at:[x,y],rotation?,scale?}
 *           {type:'point',layer,at:[x,y]}
 */
export function createSheetDxf({title='Street Design Studio map drawing',units='us-survey-feet',layers=[],blocks=[],
  xrefs=[],model=[],sheets=[]}={}) {
  const unitCode = UNIT_CODES[units];
  if (!unitCode) throw Error('Select an explicit projected CAD coordinate system and units.');
  let next = FIRST_HANDLE, entityCount = 0, vertexCount = 0;
  const handle = () => (next++).toString(16).toUpperCase();
  const names = new Set(['0','DEFPOINTS']), layerNames = new Set(['0']);
  const layerRows = [];
  for (const layer of layers) {
    const name = String(layer.name || '').trim();
    if (!name || name.length > 255 || BAD_NAME.test(name) || names.has(name.toUpperCase())) throw Error('Invalid or duplicate CAD layer name: ' + name + '.');
    if (!Number.isInteger(layer.color) || layer.color < 1 || layer.color > 255) throw Error('Invalid CAD layer color on ' + name + '.');
    names.add(name.toUpperCase()); layerNames.add(name);
    layerRows.push(pairs(0,'LAYER',5,handle(),330,LAYER_TABLE_HANDLE,100,'AcDbSymbolTableRecord',100,'AcDbLayerTableRecord',
      2,name,70,0,62,layer.color,6,layer.linetype || 'Continuous',...(layer.plot === false ? [290,0] : []),370,-3,390,PLOTSTYLE_HANDLE));
  }
  const blockNames = new Set();
  const extents = [Infinity,Infinity,-Infinity,-Infinity];
  const grow = ([x,y]) => {extents[0]=Math.min(extents[0],x);extents[1]=Math.min(extents[1],y);extents[2]=Math.max(extents[2],x);extents[3]=Math.max(extents[3],y);};

  function entity(e, owner, {paper=false, track=false, inBlock=false} = {}) {
    const layer = inBlock ? '0' : e.layer;
    if (!layerNames.has(layer)) throw Error('Entity on an undefined CAD layer: ' + layer + '.');
    if (++entityCount > MAX_ENTITIES) throw Error('The drawing exceeds the CAD export limit. Use fewer sheets or fewer layers.');
    const kind = {pl:'LWPOLYLINE', text:'TEXT', insert:'INSERT', point:'POINT'}[e.type];
    if (!kind) throw Error('Unsupported CAD entity: ' + String(e.type));
    const head = pairs(0,kind,5,handle(),330,owner,100,'AcDbEntity',...(paper ? [67,1] : []),8,layer);
    if (e.type === 'point') {
      if (track) grow(e.at);
      vertexCount++;
      return head + pairs(100,'AcDbPoint',10,num(e.at[0]),20,num(e.at[1]),30,0);
    }
    if (e.type === 'pl') {
      const points = e.points, closed = !!e.closed;
      if (!Array.isArray(points) || points.length < 2) throw Error('A polyline has too few vertices.');
      vertexCount += points.length;
      if (vertexCount > MAX_VERTICES) throw Error('The drawing exceeds the CAD export limit. Use fewer sheets or fewer layers.');
      let body = pairs(100,'AcDbPolyline',90,points.length,70,closed ? 1 : 0,...(e.width ? [43,num(e.width)] : []));
      if (track) e.extrema?.forEach(grow);
      points.forEach((p,i) => {
        if (track) grow(p);
        body += pairs(10,num(p[0]),20,num(p[1]),...(e.bulges && e.bulges[i] ? [42,formatBulge(e.bulges[i])] : []));
      });
      return head + body;
    }
    if (e.type === 'text') {
      const [x,y] = e.at, text = cadString(e.text);
      if (!text.trim()) throw Error('Empty text entity.');
      if (track) grow(e.at);
      const align = {ml:[0,2], mc:[1,2], mr:[2,2]}[e.align || 'ml'];
      return head + pairs(100,'AcDbText',10,num(x),20,num(y),30,0,40,num(e.height),1,text,
        ...(e.rotation ? [50,num(e.rotation)] : []),...(e.oblique ? [51,num(e.oblique)] : []),7,e.style || '36',
        ...(align[0] ? [72,align[0]] : []),11,num(x),21,num(y),31,0,100,'AcDbText',73,align[1]);
    }
    if (e.type === 'insert') {
      if (!blockNames.has(e.name)) throw Error('Insert of an undefined block: ' + e.name + '.');
      if (track) grow(e.at);
      const scale = e.scale ?? 1;
      return head + pairs(100,'AcDbBlockReference',2,e.name,10,num(e.at[0]),20,num(e.at[1]),30,0,
        ...(scale !== 1 ? [41,num(scale),42,num(scale),43,num(scale)] : []),...(e.rotation ? [50,num(e.rotation)] : []));
    }
    throw Error('Unsupported CAD entity: ' + String(e.type));
  }

  let blockRecords = '', blockSection = '', entities = '', layoutDict = '', objects = '';
  const record = (name, layoutHandle = '0') => {
    const h = handle();
    blockRecords += pairs(0,'BLOCK_RECORD',5,h,330,BLOCK_TABLE_HANDLE,100,'AcDbSymbolTableRecord',100,'AcDbBlockTableRecord',2,name,340,layoutHandle);
    return h;
  };
  const blockBegin = (owner, name, flags = 0, path = '') => pairs(0,'BLOCK',5,handle(),330,owner,100,'AcDbEntity',8,'0',100,'AcDbBlockBegin',
    2,name,70,flags,10,0,20,0,30,0,3,name,1,path);
  const blockEnd = owner => pairs(0,'ENDBLK',5,handle(),330,owner,100,'AcDbEntity',8,'0',100,'AcDbBlockEnd');
  const defineName = name => {
    const value = String(name || '');
    if (!value || BAD_NAME.test(value) || value.startsWith('*') || blockNames.has(value)) throw Error('Invalid or duplicate block name: ' + value + '.');
    blockNames.add(value); return value;
  };

  for (const block of blocks) {
    const name = defineName(block.name), owner = record(name);
    blockSection += blockBegin(owner, name) + block.entities.map(e => entity(e, owner, {inBlock:true})).join('') + blockEnd(owner);
  }
  for (const xref of xrefs) {
    const name = defineName(xref.name), owner = record(name);
    // 4 = external reference, 16 = externally dependent (as ezdxf writes an attached xref).
    blockSection += blockBegin(owner, name, 20, cadString(xref.path)) + blockEnd(owner);
    entities += entity({type:'insert',layer:xref.layer,name,at:[0,0]}, MODEL_HANDLE);
  }
  for (const e of model) {
    entities += entity(e, MODEL_HANDLE, {track:true});
    if (e.mapRecord) {
      const {feature,layerId,crs}=e.mapRecord;
      entities += mapRecordTags(feature,layerId,crs);
    }
  }

  /* Paper space. The first layout is the active *Paper_Space block of the template, and its
   * entities live in the ENTITIES section. Later layouts are *Paper_Space0, *Paper_Space1 ... */
  const layoutList = sheets.length ? sheets : [{name:'Layout1',size:SHEET_SIZES[1],entities:[],viewports:[]}];
  const sheetNames = new Set(['MODEL']);
  layoutList.forEach((sheet, index) => {
    const name = String(sheet.name || '').trim();
    if (!name || name.length > 60 || BAD_NAME.test(name) || sheetNames.has(name.toUpperCase())) throw Error('Invalid or duplicate sheet name: ' + name + '.');
    sheetNames.add(name.toUpperCase());
    const size = sheet.size, first = index === 0;
    const layoutHandle = first ? LAYOUT1_HANDLE : handle();
    const owner = first ? PAPER_HANDLE : record('*Paper_Space' + (index - 1), layoutHandle);
    const viewport = (v, id, flags) => {
      if (++entityCount > MAX_ENTITIES) throw Error('The drawing exceeds the CAD export limit.');
      const h = handle();
      return [h, pairs(0,'VIEWPORT',5,h,330,owner,100,'AcDbEntity',67,1,8,v.layer || '0',100,'AcDbViewport',
        10,num(v.cx),20,num(v.cy),30,0,40,num(v.w),41,num(v.h),68,id,69,id,
        12,num(v.center?.[0] ?? 0),22,num(v.center?.[1] ?? 0),13,0,23,0,14,10,24,10,15,10,25,10,16,0,26,0,36,1,
        17,num(v.target?.[0] ?? 0),27,num(v.target?.[1] ?? 0),37,0,42,50,43,0,44,0,45,num(v.viewHeight),50,0,51,num(v.twist || 0),
        72,100,90,flags,1,'',281,0,71,0,74,0,110,0,120,0,130,0,111,1,121,0,131,0,112,0,122,1,132,0,79,0,146,0)];
    };
    // Viewport 1 is the layout's own overall view (not a window into model space).
    const [mainHandle, mainTags] = viewport({cx:size.w/2,cy:size.h/2,w:size.w*1.1,h:size.h*1.1,center:[size.w/2,size.h/2],viewHeight:size.h*1.1}, 1, 557088);
    let content = mainTags;
    for (const e of sheet.entities || []) content += entity(e, owner, {paper:true});
    (sheet.viewports || []).forEach((v, i) => {
      if (!layerNames.has(v.layer || '0')) throw Error('Viewport on an undefined CAD layer.');
      content += viewport(v, i + 2, 0)[1];
    });
    if (first) entities += content;
    else blockSection += blockBegin(owner, '*Paper_Space' + (index - 1)) + content + blockEnd(owner);
    layoutDict += pairs(3,name,350,layoutHandle);
    const mm = 25.4;
    objects += pairs(0,'LAYOUT',5,layoutHandle,330,LAYOUT_DICT_HANDLE,100,'AcDbPlotSettings',1,'',2,'DWG To PDF.pc3',4,size.media,6,'',
      40,0,41,0,42,0,43,0,44,num(size.w*mm),45,num(size.h*mm),46,0,47,0,48,0,49,0,140,0,141,0,142,1,143,1,
      70,672,72,0,73,0,74,5,7,'',75,16,76,0,77,2,78,300,147,num(1/mm),148,0,149,0,
      100,'AcDbLayout',1,name,70,1,71,index + 1,10,0,20,0,11,num(size.w),21,num(size.h),12,0,22,0,32,0,
      14,'1e+20',24,'1e+20',34,'1e+20',15,'-1e+20',25,'-1e+20',35,'-1e+20',146,0,13,0,23,0,33,0,16,1,26,0,36,0,17,0,27,1,37,0,
      76,1,330,owner,331,mainHandle);
  });

  if (!Number.isFinite(extents[0])) { extents[0] = extents[1] = 0; extents[2] = extents[3] = 100; }
  const [minX,minY,maxX,maxY] = extents, width = Math.max(maxX - minX, 1), height = Math.max(maxY - minY, 1);
  const values = {MINX:num(minX),MINY:num(minY),MAXX:num(maxX),MAXY:num(maxY),ZERO:0,UNITCODE:unitCode,MEASUREMENT:unitCode === 6 ? 1 : 0,
    NEXT:(next + 16).toString(16).toUpperCase(),LAYERCOUNT:layerRows.length + 2,CENTERX:num((minX+maxX)/2),CENTERY:num((minY+maxY)/2),
    VHEIGHT:num(Math.max(height, width / 1.34) * 1.08),LAYERS:layerRows.join(''),BLOCKRECORDS:blockRecords,BLOCKS:blockSection,
    ENTITIES:entities,LAYOUTDICT:layoutDict,OBJECTS:objects};
  const multi = new Set(['LAYERS','BLOCKRECORDS','BLOCKS','ENTITIES','LAYOUTDICT','OBJECTS']);
  const dxf = pairs(999,cadString(title)) + TEMPLATE.replace(/@([A-Z]+)@(\n?)/g, (_, key, newline) => {
    if (!Object.hasOwn(values, key)) throw Error('Unknown drawing template field: ' + key);
    return String(values[key]) + (multi.has(key) ? '' : newline);
  });
  if (dxf.length > MAX_BYTES) throw Error('The drawing exceeds the 25 MiB export limit. Use fewer sheets or fewer layers.');
  return {dxf, summary:{units, unitCode, extents, entities:entityCount, vertices:vertexCount, layers:layerRows.length,
    blocks:blocks.length, xrefs:xrefs.map(x => x.path), sheets:layoutList.map(s => s.name), bytes:dxf.length}};
}
