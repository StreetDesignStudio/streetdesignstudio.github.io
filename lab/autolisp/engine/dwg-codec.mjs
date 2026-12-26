/**
 * Real Binary DWG (AC1009-AC1032) & ASCII DXF Codec over DrawingDatabase.
 * Powered by @node-projects/acad-ts (MIT, pure ES module, runs in Node.js and Browser).
 * Preserves tables, entities, block definitions, Xref paths, layouts, viewports,
 * Named Object Dictionaries + XRecords (e.g. DYN_FAMILIES), and Dynamic Block Evaluation Graphs.
 * Plain ES module, zero DOM or Node dependencies.
 */
import * as acad from '../vendor/acad-ts.min.js';
import { DrawingDatabase } from './database.mjs';
import { importDxf, exportDxf } from './dxf.mjs';
import { getDxfValue, extractLwPolyVerts, dist2 } from './geometry.mjs';
import { createEmptyEvalGraph, buildDynamicPropsForBlock } from './dynamic-blocks.mjs';

const DWG_MAGIC_RX = /^AC10(09|12|14|15|18|21|24|27|32)/;

export function isDwgBinary(input) {
  if (!input) return false;
  let u8;
  if (input instanceof Uint8Array) u8 = input;
  else if (input instanceof ArrayBuffer) u8 = new Uint8Array(input);
  else if (ArrayBuffer.isView(input)) u8 = new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  else return false;
  if (u8.length < 6) return false;
  const magic = String.fromCharCode(u8[0], u8[1], u8[2], u8[3], u8[4], u8[5]);
  return DWG_MAGIC_RX.test(magic);
}

function toArrayBuffer(input) {
  if (input instanceof ArrayBuffer) return input;
  if (ArrayBuffer.isView(input)) return input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength);
  if (typeof input === 'string') {
    const enc = new TextEncoder().encode(input);
    return enc.buffer.slice(enc.byteOffset, enc.byteOffset + enc.byteLength);
  }
  throw new Error('Expected Uint8Array or ArrayBuffer for DWG input');
}

function handleHex(h) {
  if (h === undefined || h === null) return null;
  if (typeof h === 'bigint') return h.toString(16).toUpperCase();
  if (typeof h === 'number') return Math.trunc(h).toString(16).toUpperCase();
  return String(h).toUpperCase();
}

function xyzArr(p) {
  if (!p) return [0, 0, 0];
  return [Number(p.x) || 0, Number(p.y) || 0, Number(p.z) || 0];
}

function xyArr(p) {
  if (!p) return [0, 0];
  return [Number(p.x) || 0, Number(p.y) || 0];
}

function colorIndexFromAcad(c) {
  if (!c) return 256;
  if (typeof c.index === 'number') return c.index;
  if (typeof c === 'number') return c;
  return 256;
}

/**
 * Convert an @node-projects/acad-ts entity into DrawingDatabase DXF [[code, val], ...] pairs.
 */
function acadEntityToDxf(ent) {
  const cls = ent.constructor?.name || '';
  const objName = String(ent.objectName || '').toUpperCase();
  const layer = ent.layer?.name || '0';
  const color = colorIndexFromAcad(ent.color);
  const ltype = ent.lineType?.name || null;
  const lw = typeof ent.lineWeight === 'number' ? ent.lineWeight : null;
  const common = [[8, layer]];
  if (color !== 256) common.push([62, color]);
  if (ltype && ltype.toUpperCase() !== 'BYLAYER') common.push([6, ltype]);
  if (lw !== null && lw !== -1) common.push([370, lw]);

  if (cls === 'Line' || objName === 'LINE') {
    return [[0, 'LINE'], ...common, [10, xyzArr(ent.startPoint)], [11, xyzArr(ent.endPoint)]];
  }
  if (cls === 'Circle' || objName === 'CIRCLE') {
    return [[0, 'CIRCLE'], ...common, [10, xyzArr(ent.center)], [40, Number(ent.radius) || 1]];
  }
  if (cls === 'Arc' || objName === 'ARC') {
    return [[0, 'ARC'], ...common, [10, xyzArr(ent.center)], [40, Number(ent.radius) || 1], [50, Number(ent.startAngle) || 0], [51, Number(ent.endAngle) || Math.PI]];
  }
  if (cls === 'LwPolyline' || objName === 'LWPOLYLINE') {
    const verts = ent.vertices || [];
    const pairs = [[0, 'LWPOLYLINE'], ...common, [70, ent.isClosed ? 1 : 0], [43, Number(ent.constantWidth) || 0], [38, Number(ent.elevation) || 0], [90, verts.length]];
    for (const v of verts) {
      pairs.push([10, xyArr(v.location)]);
      if (v.startWidth) pairs.push([40, Number(v.startWidth)]);
      if (v.endWidth) pairs.push([41, Number(v.endWidth)]);
      if (v.bulge && Math.abs(v.bulge) > 1e-12) pairs.push([42, Number(v.bulge)]);
    }
    return pairs;
  }
  if (cls === 'Polyline2D' || cls === 'Polyline3D' || objName === 'POLYLINE') {
    const verts = ent.vertices ? [...ent.vertices] : [];
    const pairs = [[0, 'LWPOLYLINE'], ...common, [70, ent.isClosed ? 1 : 0], [90, verts.length]];
    for (const v of verts) {
      pairs.push([10, xyArr(v.location)]);
      if (v.bulge && Math.abs(v.bulge) > 1e-12) pairs.push([42, Number(v.bulge)]);
    }
    return pairs;
  }
  if (cls === 'TextEntity' || cls === 'AttributeEntity' || cls === 'AttributeDefinition' || objName === 'TEXT' || objName === 'ATTRIB' || objName === 'ATTDEF') {
    const type = cls === 'AttributeEntity' ? 'ATTRIB' : cls === 'AttributeDefinition' ? 'ATTDEF' : 'TEXT';
    const pairs = [
      [0, type], ...common,
      [10, xyzArr(ent.insertPoint)],
      [11, xyzArr(ent.alignmentPoint || ent.insertPoint)],
      [40, Number(ent.height) || 2.5],
      [1, String(ent.value ?? '')],
      [50, Number(ent.rotation) || 0],
      [41, Number(ent.widthFactor) || 1],
      [51, Number(ent.obliqueAngle) || 0],
      [7, ent.style?.name || 'Standard'],
      [71, Number(ent.mirror ?? ent._mirror) || 0],
      [72, Number(ent.horizontalAlignment) || 0],
      [73, Number(ent.verticalAlignment) || 0]
    ];
    if (type !== 'TEXT') pairs.push([2, String(ent.tag || '')]);
    return pairs;
  }
  if (cls === 'MText' || objName === 'MTEXT') {
    return [
      [0, 'MTEXT'], ...common,
      [10, xyzArr(ent.insertPoint)],
      [40, Number(ent.height) || 2.5],
      [41, Number(ent.rectangleWidth) || 0],
      [71, Number(ent.attachmentPoint) || 1],
      [72, Number(ent.drawingDirection) || 5],
      [1, String(ent.value ?? '')],
      [7, ent.style?.name || 'Standard'],
      [50, Number(ent.rotation) || 0],
      [90, Number(ent.backgroundFillFlags) || 0],
      [45, Number(ent.backgroundScale) || 1.5]
    ];
  }
  if (cls === 'Insert' || objName === 'INSERT') {
    const bname = ent.block?.name || '';
    const hasAttrs = !!(ent.attributes && [...ent.attributes].length > 0);
    const cols = Number(ent.columnCount) || 1;
    const rows = Number(ent.rowCount) || 1;
    const pairs = [
      [0, 'INSERT'], ...common,
      [2, bname],
      [10, xyzArr(ent.insertPoint)],
      [41, Number(ent.xScale) || 1],
      [42, Number(ent.yScale) || 1],
      [43, Number(ent.zScale) || 1],
      [50, Number(ent.rotation) || 0],
      [66, hasAttrs ? 1 : 0]
    ];
    if (cols > 1 || rows > 1 || Number(ent.columnSpacing) || Number(ent.rowSpacing)) {
      pairs.push(
        [70, cols],
        [71, rows],
        [44, Number(ent.columnSpacing) || 0],
        [45, Number(ent.rowSpacing) || 0]
      );
    }
    return pairs;
  }
  if (cls === 'Solid' || objName === 'SOLID') {
    return [
      [0, 'SOLID'], ...common,
      [10, xyzArr(ent.firstCorner)],
      [11, xyzArr(ent.secondCorner)],
      [12, xyzArr(ent.thirdCorner)],
      [13, xyzArr(ent.fourthCorner || ent.thirdCorner)]
    ];
  }
  if (cls === 'Face3D' || objName === '3DFACE') {
    return [
      [0, '3DFACE'], ...common,
      [10, xyzArr(ent.firstCorner)],
      [11, xyzArr(ent.secondCorner)],
      [12, xyzArr(ent.thirdCorner)],
      [13, xyzArr(ent.fourthCorner || ent.thirdCorner)],
      [70, Number(ent.flags) || 0]
    ];
  }
  if (cls === 'Point' || objName === 'POINT') {
    return [[0, 'POINT'], ...common, [10, xyzArr(ent.location)]];
  }
  if (cls === 'Ellipse' || objName === 'ELLIPSE') {
    return [
      [0, 'ELLIPSE'], ...common,
      [10, xyzArr(ent.center)],
      [11, xyzArr(ent.majorAxisEndPoint || ent.majorAxis)],
      [40, Number(ent.radiusRatio) || 0.5],
      [41, Number(ent.startParameter) || 0],
      [42, Number(ent.endParameter) || Math.PI * 2]
    ];
  }
  if (cls === 'Spline' || objName === 'SPLINE') {
    const cps = ent.controlPoints || [];
    const fps = ent.fitPoints || [];
    const ks = ent.knots || [];
    const ws = ent.weights || [];
    const flags = Number(ent._flags ?? (ent.isClosed ? 1 : 8)) || 8;
    const pairs = [[0, 'SPLINE'], ...common, [70, flags], [71, Number(ent.degree) || 3], [72, ks.length], [73, cps.length], [74, fps.length]];
    if (ent.fitTolerance) pairs.push([44, Number(ent.fitTolerance)]);
    if (ent.startTangent) pairs.push([12, xyzArr(ent.startTangent)]);
    if (ent.endTangent) pairs.push([13, xyzArr(ent.endTangent)]);
    for (const k of ks) pairs.push([40, Number(k) || 0]);
    for (const w of ws) pairs.push([41, Number(w) || 1]);
    for (const cp of cps) pairs.push([10, xyzArr(cp)]);
    for (const fp of fps) pairs.push([11, xyzArr(fp)]);
    return pairs;
  }
  if (cls === 'Hatch' || objName === 'HATCH') {
    const patName = ent.pattern?.name || (ent.isSolid ? 'SOLID' : 'ANSI31');
    const pairs = [
      [0, 'HATCH'], ...common,
      [2, patName],
      [70, ent.isSolid ? 1 : 0],
      [71, ent.isAssociative ? 1 : 0],
      [41, Number(ent.patternScale) || 1],
      [52, Number(ent.patternAngle) || 0],
      [76, Number(ent.patternType) || 1]
    ];
    // Extract boundary vertices from paths so bbox & renderer draw exact filled shapes!
    for (const pathObj of ent.paths || []) {
      for (const edge of pathObj.edges || []) {
        if (edge.vertices) {
          for (const v of edge.vertices) pairs.push([10, [Number(v.x) || 0, Number(v.y) || 0]]);
        } else if (edge.start) {
          pairs.push([10, [Number(edge.start.x) || 0, Number(edge.start.y) || 0]]);
        } else if (edge.center && edge.radius) {
          const cx = Number(edge.center.x) || 0, cy = Number(edge.center.y) || 0, r = Number(edge.radius) || 1;
          pairs.push([10, [cx - r, cy]], [10, [cx + r, cy]], [10, [cx, cy - r]], [10, [cx, cy + r]]);
        }
      }
    }
    return pairs;
  }
  if (cls === 'Viewport' || objName === 'VIEWPORT') {
    const status = Number(ent.status) || 0;
    const locked = (status & 16384) ? 16384 : 0;
    const pairs = [
      [0, 'VIEWPORT'], ...common,
      [10, xyzArr(ent.center)],
      [40, Number(ent.width) || 10],
      [41, Number(ent.height) || 8],
      [69, Number(ent.id) || 2],
      [90, status | locked],
      [12, xyzArr(ent.viewCenter)],
      [17, xyzArr(ent.viewTarget)],
      [45, Number(ent.viewHeight) || 100],
      [51, Number(ent.twistAngle) || 0]
    ];
    return pairs;
  }
  if (cls === 'Ray' || cls === 'XLine' || objName === 'RAY' || objName === 'XLINE') {
    return [[0, objName === 'RAY' || cls === 'Ray' ? 'RAY' : 'XLINE'], ...common, [10, xyzArr(ent.startPoint)], [11, xyzArr(ent.direction)]];
  }
  if (cls === 'Leader' || objName === 'LEADER') {
    const pairs = [
      [0, 'LEADER'], ...common,
      [71, ent.arrowHeadEnabled === false ? 0 : 1],
      [72, Number(ent.pathType) || 0]
    ];
    for (const v of ent.vertices || []) pairs.push([10, xyzArr(v)]);
    return pairs;
  }
  if (cls === 'MultiLeader' || objName === 'MULTILEADER') {
    return [[0, 'MULTILEADER'], ...common, [10, xyzArr(ent.contextData?.basePoint || [0, 0, 0])], [12, xyzArr(ent.contextData?.textLocation || [5, 5, 0])], [304, String(ent.contextData?.textLabel || '')]];
  }
  if (objName.includes('DIMENSION') || cls.includes('Dimension')) {
    if (cls === 'DimensionRadius' || cls === 'DimensionDiameter') {
      const isRad = cls === 'DimensionRadius';
      const p10 = xyzArr(ent.definitionPoint);
      const p15 = xyzArr(ent.angleVertex || ent.definitionPoint);
      const p11 = xyzArr(ent.textMiddlePoint || p15);
      const meas = Number(ent.measurement) || Math.hypot(p15[0] - p10[0], p15[1] - p10[1], (p15[2] || 0) - (p10[2] || 0));
      return [
        [0, 'DIMENSION'], ...common,
        [10, p10],
        [11, p11],
        [15, p15],
        [40, Number(ent.leaderLength) || 0],
        [1, String(ent.text || '')],
        [42, meas],
        [70, isRad ? 36 : 35]
      ];
    }
    if (cls === 'DimensionOrdinate') {
      const p13 = xyzArr(ent.featureLocation || ent.firstPoint || ent.definitionPoint);
      const p14 = xyzArr(ent.leaderEndpoint || ent.secondPoint || p13);
      const isX = ent.isOrdinateTypeX !== false;
      return [
        [0, 'DIMENSION'], ...common,
        [10, xyzArr(ent.definitionPoint)],
        [11, xyzArr(ent.textMiddlePoint || p14)],
        [13, p13],
        [14, p14],
        [1, String(ent.text || '')],
        [42, Number(ent.measurement) || Math.abs(isX ? p13[0] : p13[1])],
        [70, isX ? 102 : 38]
      ];
    }
    if (cls === 'DimensionLinear') {
      return [
        [0, 'DIMENSION'], ...common,
        [10, xyzArr(ent.definitionPoint)],
        [11, xyzArr(ent.textMiddlePoint || ent.definitionPoint)],
        [13, xyzArr(ent.firstPoint || ent.definitionPoint)],
        [14, xyzArr(ent.secondPoint || ent.definitionPoint)],
        [50, Number(ent.rotation) || 0],
        [1, String(ent.text || '')],
        [42, Number(ent.measurement) || 0],
        [70, 32]
      ];
    }
    return [
      [0, 'DIMENSION'], ...common,
      [10, xyzArr(ent.definitionPoint)],
      [11, xyzArr(ent.textMiddlePoint || ent.definitionPoint)],
      [13, xyzArr(ent.firstPoint || ent.definitionPoint)],
      [14, xyzArr(ent.secondPoint || ent.definitionPoint)],
      [1, String(ent.text || '')],
      [42, Number(ent.measurement) || 0],
      [70, 33]
    ];
  }
  return null;
}

/**
 * Extract AutoCAD native ACAD_ENHANCEDBLOCK EvaluationGraph from an acad-ts BlockRecord
 * into our clean internal evalGraph representation.
 */
function extractEvalGraphFromBlockRecord(br) {
  let eg = null;
  if (br.evaluationGraph) eg = br.evaluationGraph;
  else if (br.xDictionary) {
    for (const entry of br.xDictionary) {
      if (entry && String(entry.name || '').toUpperCase() === 'ACAD_ENHANCEDBLOCK') {
        eg = entry;
        break;
      }
    }
  }
  if (!eg || !eg.nodes || eg.nodes.length === 0) return null;

  const graph = createEmptyEvalGraph();
  const nodeById = new Map();
  for (const n of eg.nodes) {
    if (n && n.id !== undefined) nodeById.set(n.id, n);
  }

  // First pass: parameters
  const paramByNodeId = new Map();
  for (const n of eg.nodes) {
    const ex = n?.expression;
    if (!ex) continue;
    const cls = ex.constructor?.name || '';
    if (cls === 'BlockVisibilityParameter') {
      const states = [];
      if (ex.states) {
        for (const entry of ex.states) {
          const st = Array.isArray(entry) ? entry[1] : entry;
          if (!st || !st.name) continue;
          const handles = (st.entities ? [...st.entities] : []).map(e => handleHex(e?.handle ?? e)).filter(Boolean);
          states.push({ name: String(st.name), visibleHandles: handles });
        }
      }
      const pName = String(ex.name || 'Visibility1');
      const pObj = {
        id: n.id,
        type: 'VISIBILITY',
        name: pName,
        gripPoint: xyzArr(ex.location),
        states: states.map(s => s.name)
      };
      graph.parameters.push(pObj);
      paramByNodeId.set(n.id, pObj);
      graph.visibility = {
        paramName: pName,
        gripPoint: xyzArr(ex.location),
        currentState: states[0]?.name || 'VisibilityState0',
        states
      };
    } else if (cls === 'BlockRotationParameter') {
      const bp = xyzArr(ex.firstPoint);
      const gp = xyzArr(ex.secondPoint || ex.point);
      const pObj = {
        id: n.id,
        type: 'ROTATION',
        name: String(ex.name || ex.label || 'Angle1'),
        basePoint: bp,
        gripPoint: gp,
        radius: dist2(bp, gp) || 5,
        defaultAngle: Number(ex.value141 || 0)
      };
      graph.parameters.push(pObj);
      paramByNodeId.set(n.id, pObj);
    } else if (cls === 'BlockLinearParameter') {
      const p1 = xyzArr(ex.firstPoint);
      const p2 = xyzArr(ex.secondPoint);
      const pObj = {
        id: n.id,
        type: 'LINEAR',
        name: String(ex.label || ex.name || 'Distance1'),
        p1,
        p2,
        baseDistance: dist2(p1, p2) || 1
      };
      graph.parameters.push(pObj);
      paramByNodeId.set(n.id, pObj);
    } else if (cls === 'BlockFlipParameter') {
      const p1 = xyzArr(ex.firstPoint);
      const p2 = xyzArr(ex.secondPoint);
      const pObj = {
        id: n.id,
        type: 'FLIP',
        name: String(ex.caption || ex.name || 'Flip state1'),
        p1,
        p2,
        gripPoint: xyzArr(ex.captionLocation || ex.firstPoint),
        baseStateName: String(ex.baseStateName || 'Not Flipped'),
        flippedStateName: String(ex.flippedStateName || 'Flipped')
      };
      graph.parameters.push(pObj);
      paramByNodeId.set(n.id, pObj);
    }
  }

  // Second pass: actions
  const findParamForType = (expectedType) => graph.parameters.find(p => p.type === expectedType)?.name || null;
  for (const n of eg.nodes) {
    const ex = n?.expression;
    if (!ex) continue;
    const cls = ex.constructor?.name || '';
    const entHandles = (ex.entities ? [...ex.entities] : []).map(e => handleHex(e?.handle ?? e)).filter(Boolean);
    if (cls === 'BlockRotationAction') {
      const pName = findParamForType('ROTATION');
      if (pName) graph.actions.push({ id: n.id, type: 'ROTATE', paramName: pName, entityHandles: entHandles, actionPoint: xyzArr(ex.actionPoint) });
    } else if (cls === 'BlockFlipAction') {
      const pName = findParamForType('FLIP');
      if (pName) graph.actions.push({ id: n.id, type: 'FLIP', paramName: pName, entityHandles: entHandles, actionPoint: xyzArr(ex.actionPoint) });
    } else if (cls === 'BlockArrayAction') {
      const pName = findParamForType('LINEAR');
      if (pName) graph.actions.push({ id: n.id, type: 'ARRAY', paramName: pName, entityHandles: entHandles, columnOffset: Number(ex.columnOffset) || 1, rowOffset: Number(ex.rowOffset) || 0 });
    } else if (cls === 'BlockStretchAction') {
      const pName = findParamForType('LINEAR');
      if (pName) graph.actions.push({ id: n.id, type: 'STRETCH', paramName: pName, entityHandles: entHandles, distanceMultiplier: Number(ex.distanceMultiplier) || 1, angleOffset: Number(ex.angleOffset) || 0 });
    } else if (cls === 'BlockMoveAction') {
      const pName = findParamForType('LINEAR');
      if (pName) graph.actions.push({ id: n.id, type: 'MOVE', paramName: pName, entityHandles: entHandles, distanceMultiplier: Number(ex.distanceMultiplier) || 1 });
    } else if (cls === 'BlockScaleAction') {
      const pName = findParamForType('LINEAR');
      if (pName) graph.actions.push({ id: n.id, type: 'SCALE', paramName: pName, entityHandles: entHandles });
    }
  }

  return graph.parameters.length > 0 ? graph : null;
}

/**
 * Import a real binary DWG (AC1009..AC1032) into a DrawingDatabase.
 */
export function importDwg(bytesOrAb, dbOpts = {}) {
  const ab = toArrayBuffer(bytesOrAb);
  const warnings = [];
  const doc = acad.DwgReader.readFromStream(ab, (_sender, e) => {
    if (e?.message) warnings.push(e.message);
  });

  const effectiveOpts = (dbOpts.titled === undefined && dbOpts.name && !/^drawing\d*\.dwg$/i.test(String(dbOpts.name)))
    ? { ...dbOpts, titled: true }
    : dbOpts;
  const db = new DrawingDatabase(effectiveOpts);
  db.dwgSourceVersion = doc.header?.version ?? null;
  db.dwgImportWarnings = warnings;

  // 1. Header sysvars
  if (doc.header) {
    if (doc.header.currentLayerName) {
      db.ensureLayer(doc.header.currentLayerName);
      db.sysvars.set('CLAYER', doc.header.currentLayerName);
    }
    if (doc.header.textHeight > 0) db.sysvars.set('TEXTSIZE', doc.header.textHeight);
    if (doc.header.lineTypeScale > 0) db.sysvars.set('LTSCALE', doc.header.lineTypeScale);
    if (doc.header.dimensionScaleFactor > 0) db.sysvars.set('DIMSCALE', doc.header.dimensionScaleFactor);
    if (typeof doc.header.insUnits === 'number') db.sysvars.set('INSUNITS', doc.header.insUnits);
    if (typeof doc.header.retainXRefDependentVisibilitySettings === 'boolean') {
      db.sysvars.set('VISRETAIN', doc.header.retainXRefDependentVisibilitySettings ? 1 : 0);
    }
    if (doc.header.modelSpaceInsertionBase) {
      const b = doc.header.modelSpaceInsertionBase;
      db.sysvars.set('INSBASE', [Number(b.x) || 0, Number(b.y) || 0, Number(b.z) || 0]);
    }
    if (doc.header.modelSpaceLimitsMin) {
      const mn = doc.header.modelSpaceLimitsMin;
      db.sysvars.set('LIMMIN', [Number(mn.x) || 0, Number(mn.y) || 0]);
    }
    if (doc.header.modelSpaceLimitsMax) {
      const mx = doc.header.modelSpaceLimitsMax;
      db.sysvars.set('LIMMAX', [Number(mx.x) || 0, Number(mx.y) || 0]);
    }
  }

  // 2. Layers, Linetypes, Styles, AppIds
  for (const lt of doc.lineTypes || []) {
    if (lt?.name) db.ensureLinetype(lt.name, { description: lt.description || '' });
  }
  for (const st of doc.textStyles || []) {
    if (st?.name) db.ensureStyle(st.name, { font: st.filename || 'txt.shx', height: Number(st.height) || 0 });
  }
  for (const app of doc.appIds || []) {
    if (app?.name) db.registerAppId(app.name);
  }
  for (const lyr of doc.layers || []) {
    if (!lyr?.name) continue;
    const rawFlags = Number(lyr.flags ?? lyr.layerFlags ?? 0);
    const colIdx = Math.abs(colorIndexFromAcad(lyr.color) || 7);
    const signedCol = lyr.isOn === false ? -colIdx : colIdx;
    db.ensureLayer(lyr.name, {
      flags: rawFlags,
      color: signedCol,
      linetype: lyr.lineType?.name || 'Continuous',
      plottable: lyr.plotFlag === false ? 0 : 1,
      lineweight: typeof lyr.lineWeight === 'number' ? lyr.lineWeight : -3
    });
  }

  // 3. Check rootDictionary for SDS_DYNBLOCK_EVAL metadata (from our DwgWriter round-trips)
  const sdsEvalMeta = new Map();
  if (doc.rootDictionary) {
    for (const entry of doc.rootDictionary) {
      if (entry && String(entry.name || '').toUpperCase() === 'SDS_DYNBLOCK_EVAL') {
        for (const xr of entry) {
          if (xr?.name && xr.entries?.length) {
            const chunks = xr.entries.filter(e => e.code === 1 || e.code === 300).map(e => String(e.value ?? '')).join('');
            try { sdsEvalMeta.set(String(xr.name).toUpperCase(), JSON.parse(chunks)); } catch {}
          }
        }
      }
    }
  }

  // 4. Blocks (non-layout blocks + evaluation graphs)
  for (const br of doc.blockRecords || []) {
    if (!br?.name) continue;
    const uname = br.name.toUpperCase();
    if (uname === '*MODEL_SPACE' || uname.startsWith('*PAPER_SPACE')) continue;

    const blkEnts = [];
    for (const e of br.entities || []) {
      const pairs = acadEntityToDxf(e);
      if (!pairs) continue;
      const h = handleHex(e.handle);
      const rec = db.addEntity(pairs, { inBlockDef: true, handle: h || undefined });
      blkEnts.push(rec);
    }

    const bFlags = (Number(br.flags ?? br.blockFlags ?? 0) | Number(br.blockEntity?.flags ?? 0));
    const xrefPath = String(br.blockEntity?.xRefPath || br.blockEntity?.xrefPath || '');
    const isXref = !!xrefPath || (bFlags & 4) === 4 || (bFlags & 8) === 8;
    const evalGraph = extractEvalGraphFromBlockRecord(br) || sdsEvalMeta.get(uname) || null;
    if (evalGraph && sdsEvalMeta.has(uname)) {
      // Remap handle references from entityIndices when DwgWriter reassigned sequential handles!
      const idxToHandle = (idxs) => idxs.map(i => blkEnts[i]?.handle).filter(Boolean);
      if (evalGraph.visibility?.states) {
        for (const st of evalGraph.visibility.states) {
          if (Array.isArray(st.visibleIndices) && st.visibleIndices.length > 0) {
            st.visibleHandles = idxToHandle(st.visibleIndices);
          }
        }
      }
      if (Array.isArray(evalGraph.actions)) {
        for (const act of evalGraph.actions) {
          if (Array.isArray(act.entityIndices) && act.entityIndices.length > 0) {
            act.entityHandles = idxToHandle(act.entityIndices);
          }
        }
      }
    }
    const isDynamic = !!(evalGraph || br.isDynamic);
    const visStates = evalGraph?.visibility?.states?.map(s => s.name) || null;

    const blk = db.ensureBlock(br.name, {
      flags: bFlags,
      basePoint: xyzArr(br.blockEntity?.basePoint),
      xrefPath,
      isXref,
      isOverlay: (bFlags & 8) === 8,
      isUnloaded: !!br.isUnloaded,
      isDynamic,
      visibilityStates: visStates,
      comments: String(br.blockEntity?.comments || ''),
      entities: blkEnts
    });
    if (evalGraph) blk.evalGraph = evalGraph;
  }

  // 5. Layouts & Model/Paper Space Entities
  const layoutByBlockName = new Map();
  if (doc.layouts) {
    for (const lay of doc.layouts) {
      if (!lay?.name) continue;
      const bName = lay.associatedBlock?.name || (lay.name.toUpperCase() === 'MODEL' ? '*Model_Space' : `*Paper_Space_${lay.name}`);
      db.ensureLayout(lay.name, { tabOrder: Number(lay.tabOrder) || 0, blockName: bName });
      layoutByBlockName.set(bName.toUpperCase(), lay.name);
    }
  }

  const importSpaceEntities = (entitiesIter, spaceName) => {
    for (const e of entitiesIter || []) {
      const pairs = acadEntityToDxf(e);
      if (!pairs) continue;
      const h = handleHex(e.handle);
      const extra = { space: spaceName, handle: h || undefined };
      if (e.constructor?.name === 'Viewport' && e.frozenLayers) {
        extra.vpFrozenLayers = new Set([...e.frozenLayers].map(fl => fl?.name || String(fl)).filter(Boolean));
        for (const flName of extra.vpFrozenLayers) {
          if (!pairs.some(p => p[0] === 331 && String(p[1]).toUpperCase() === flName.toUpperCase())) {
            pairs.push([331, flName]);
          }
        }
      }
      if (e.constructor?.name === 'Insert') {
        const bname = e.block?.name || '';
        const blk = db.tables.BLOCK.get(bname.toUpperCase());
        if (blk && blk.isDynamic) {
          extra.effectiveName = blk.name;
          extra.dynamicProps = buildDynamicPropsForBlock(blk);
        }
      }
      const rec = db.addEntity(pairs, extra);
      if (e.extendedData && typeof e.extendedData.entries === 'function') {
        for (const [appKey, edObj] of e.extendedData.entries()) {
          const appName = appKey?.name ? String(appKey.name) : String(appKey || '');
          if (!appName || !edObj?.records?.length) continue;
          db.registerAppId(appName);
          const xPairs = [];
          for (const xr of edObj.records) {
            const c = Number(xr.code);
            const v = xr.value;
            if (v && typeof v === 'object' && 'x' in v && 'y' in v) {
              xPairs.push([c, [Number(v.x) || 0, Number(v.y) || 0, Number(v.z) || 0]]);
            } else {
              xPairs.push([c, v]);
            }
          }
          if (xPairs.length > 0) rec.xdata.set(appName, xPairs);
        }
      }
      // Import Insert attributes if present
      if (e.constructor?.name === 'Insert' && e.attributes) {
        const attrs = [...e.attributes];
        if (attrs.length > 0) {
          rec.subentities = [];
          for (const a of attrs) {
            const ap = acadEntityToDxf(a);
            if (!ap) continue;
            const sub = db.addEntity(ap, { parentId: rec.id, space: spaceName, handle: handleHex(a.handle) || undefined });
            rec.subentities.push(sub.id);
          }
          const seq = db.addEntity([[0, 'SEQEND'], [8, getDxfValue(rec.dxf, 8) || '0']], { parentId: rec.id, space: spaceName });
          rec.subentities.push(seq.id);
        }
      }
    }
  };

  importSpaceEntities(doc.modelSpace?.entities, 'Model');
  for (const br of doc.blockRecords || []) {
    if (!br?.name) continue;
    const uname = br.name.toUpperCase();
    if (uname.startsWith('*PAPER_SPACE')) {
      const layName = layoutByBlockName.get(uname) || 'Layout1';
      db.ensureLayout(layName, { blockName: br.name });
      importSpaceEntities(br.entities, layName);
    }
  }

  // 6. Named Object Dictionary & Sub-Dictionaries + XRecords (crucial for DYN_FAMILIES!)
  const skipBuiltins = new Set(['ACAD_LAYOUT', 'ACAD_GROUP', 'ACAD_MLEADERSTYLE', 'SDS_DYNBLOCK_EVAL']);
  if (doc.rootDictionary) {
    for (const entry of doc.rootDictionary) {
      if (!entry || !entry.name) continue;
      const uname = String(entry.name).toUpperCase();
      if (skipBuiltins.has(uname)) continue;
      if (entry.constructor?.name === 'CadDictionary' || entry.constructor?.name === 'CadDictionaryWithDefault') {
        const subId = db._createDictionary(entry.name);
        db._dictSet(db.namedObjDictId, entry.name, subId);
        for (const child of entry) {
          if (!child || !child.name) continue;
          if (child.constructor?.name === 'XRecord') {
            const xPairs = [[0, 'XRECORD'], [100, 'AcDbXrecord']];
            for (const xre of child.entries || []) {
              const v = xre.value;
              if (v && typeof v === 'object' && 'x' in v && 'y' in v) {
                xPairs.push([xre.code, [Number(v.x) || 0, Number(v.y) || 0, Number(v.z) || 0]]);
              } else {
                xPairs.push([xre.code, v]);
              }
            }
            const xrec = {
              id: db._allocId(),
              handle: handleHex(child.handle) || db._allocHandle(),
              isNonGraphical: true,
              deleted: false,
              dxf: xPairs,
              xdata: new Map()
            };
            db.entityMap.set(xrec.id, xrec);
            db.handleMap.set(xrec.handle, xrec);
            db._dictSet(subId, child.name, xrec.id);
          }
        }
      }
    }
  }

  // Advance nextHandle past all imported hex handles to guarantee zero handle collisions
  let maxH = db.nextHandle;
  for (const h of db.handleMap.keys()) {
    const n = parseInt(h, 16);
    if (Number.isFinite(n) && n >= maxH) maxH = n + 1;
  }
  db.nextHandle = maxH;
  db.modified = false;
  return db;
}

/**
 * Convert a DrawingDatabase entity DXF array into an @node-projects/acad-ts entity.
 */
function dxfEntityToAcad(ent, doc, layerMap, blockMap, ltMap = null, appIdMap = null) {
  const type = getDxfValue(ent.dxf, 0);
  const lyrName = getDxfValue(ent.dxf, 8) || '0';
  const lyrObj = layerMap.get(lyrName.toUpperCase()) || layerMap.get('0');
  const col = getDxfValue(ent.dxf, 62);
  const ltName = getDxfValue(ent.dxf, 6);
  const lw = getDxfValue(ent.dxf, 370);

  const applyCommon = (obj) => {
    if (lyrObj) obj.layer = lyrObj;
    if (col !== undefined && col !== 256) obj.color = new acad.Color(Math.abs(col));
    if (ltName && ltMap && ltMap.has(ltName.toUpperCase())) obj.lineType = ltMap.get(ltName.toUpperCase());
    if (typeof lw === 'number') obj.lineWeight = lw;
    if (ent.xdata && ent.xdata.size > 0 && obj.extendedData && appIdMap) {
      for (const [appName, pairs] of ent.xdata.entries()) {
        if (!Array.isArray(pairs) || pairs.length === 0) continue;
        const ak = String(appName).toUpperCase();
        let appObj = appIdMap.get(ak);
        if (!appObj) {
          appObj = new acad.AppId(String(appName));
          doc.appIds.add(appObj);
          appIdMap.set(ak, appObj);
        }
        const recs = [];
        for (const [code, val] of pairs) {
          if (code === 1000) recs.push(new acad.ExtendedDataString(String(val ?? '')));
          else if (code === 1002) recs.push(new acad.ExtendedDataControlString(val === '}'));
          else if (code === 1003) recs.push(new acad.ExtendedDataLayer(0n));
          else if (code === 1005) recs.push(new acad.ExtendedDataHandle(BigInt('0x' + String(val || '0'))));
          else if (code === 1010 && Array.isArray(val)) recs.push(new acad.ExtendedDataCoordinate(new acad.XYZ(val[0] || 0, val[1] || 0, val[2] || 0)));
          else if (code === 1011 && Array.isArray(val)) recs.push(new acad.ExtendedDataWorldCoordinate(new acad.XYZ(val[0] || 0, val[1] || 0, val[2] || 0)));
          else if (code === 1012 && Array.isArray(val)) recs.push(new acad.ExtendedDataDisplacement(new acad.XYZ(val[0] || 0, val[1] || 0, val[2] || 0)));
          else if (code === 1013 && Array.isArray(val)) recs.push(new acad.ExtendedDataDirection(new acad.XYZ(val[0] || 0, val[1] || 0, val[2] || 0)));
          else if (code === 1040) recs.push(new acad.ExtendedDataReal(Number(val) || 0));
          else if (code === 1041) recs.push(new acad.ExtendedDataDistance(Number(val) || 0));
          else if (code === 1042) recs.push(new acad.ExtendedDataScale(Number(val) || 0));
          else if (code === 1070) recs.push(new acad.ExtendedDataInteger16(Math.trunc(Number(val) || 0)));
          else if (code === 1071) recs.push(new acad.ExtendedDataInteger32(Math.trunc(Number(val) || 0)));
        }
        if (recs.length > 0) obj.extendedData.addWithRecords(appObj, recs);
      }
    }
    return obj;
  };

  if (type === 'LINE') {
    const o = new acad.Line();
    const p0 = getDxfValue(ent.dxf, 10) || [0, 0, 0];
    const p1 = getDxfValue(ent.dxf, 11) || [0, 0, 0];
    o.startPoint = new acad.XYZ(p0[0], p0[1], p0[2] || 0);
    o.endPoint = new acad.XYZ(p1[0], p1[1], p1[2] || 0);
    return applyCommon(o);
  }
  if (type === 'CIRCLE') {
    const o = new acad.Circle();
    const c = getDxfValue(ent.dxf, 10) || [0, 0, 0];
    o.center = new acad.XYZ(c[0], c[1], c[2] || 0);
    o.radius = Number(getDxfValue(ent.dxf, 40)) || 1;
    return applyCommon(o);
  }
  if (type === 'ARC') {
    const o = new acad.Arc();
    const c = getDxfValue(ent.dxf, 10) || [0, 0, 0];
    o.center = new acad.XYZ(c[0], c[1], c[2] || 0);
    o.radius = Number(getDxfValue(ent.dxf, 40)) || 1;
    o.startAngle = Number(getDxfValue(ent.dxf, 50)) || 0;
    o.endAngle = Number(getDxfValue(ent.dxf, 51)) || Math.PI;
    return applyCommon(o);
  }
  if (type === 'LWPOLYLINE' || type === 'POLYLINE') {
    const o = new acad.LwPolyline();
    const { verts, closed, constWidth, elevation } = extractLwPolyVerts(ent.dxf);
    o.isClosed = !!closed;
    if (constWidth) o.constantWidth = constWidth;
    if (elevation) o.elevation = elevation;
    for (const v of verts) {
      const vx = new acad.LwPolylineVertex(new acad.XY(v.x, v.y));
      if (v.startWidth) vx.startWidth = Number(v.startWidth);
      if (v.endWidth) vx.endWidth = Number(v.endWidth);
      if (v.bulge) vx.bulge = Number(v.bulge);
      o.vertices.push(vx);
    }
    return applyCommon(o);
  }
  if (type === 'TEXT') {
    const o = new acad.TextEntity();
    const p0 = getDxfValue(ent.dxf, 10) || [0, 0, 0];
    const p1 = getDxfValue(ent.dxf, 11) || p0;
    o.insertPoint = new acad.XYZ(p0[0], p0[1], p0[2] || 0);
    o.alignmentPoint = new acad.XYZ(p1[0], p1[1], p1[2] || 0);
    o.height = Number(getDxfValue(ent.dxf, 40)) || 2.5;
    o.value = String(getDxfValue(ent.dxf, 1) ?? '');
    o.rotation = Number(getDxfValue(ent.dxf, 50)) || 0;
    o.widthFactor = Number(getDxfValue(ent.dxf, 41)) || 1;
    o.obliqueAngle = Number(getDxfValue(ent.dxf, 51)) || 0;
    o.horizontalAlignment = Number(getDxfValue(ent.dxf, 72)) || 0;
    o.verticalAlignment = Number(getDxfValue(ent.dxf, 73)) || 0;
    const g71 = Number(getDxfValue(ent.dxf, 71)) || 0;
    if (g71) o._mirror = g71;
    return applyCommon(o);
  }
  if (type === 'MTEXT') {
    const o = new acad.MText();
    const p0 = getDxfValue(ent.dxf, 10) || [0, 0, 0];
    o.insertPoint = new acad.XYZ(p0[0], p0[1], p0[2] || 0);
    o.height = Number(getDxfValue(ent.dxf, 40)) || 2.5;
    o.rectangleWidth = Number(getDxfValue(ent.dxf, 41)) || 0;
    const chunks = ent.dxf.filter(p => p[0] === 3).map(p => String(p[1] ?? '')).join('');
    o.value = chunks + String(getDxfValue(ent.dxf, 1) ?? '');
    o.rotation = Number(getDxfValue(ent.dxf, 50)) || 0;
    const g71 = getDxfValue(ent.dxf, 71);
    if (g71 !== undefined) o.attachmentPoint = Number(g71);
    const g72 = getDxfValue(ent.dxf, 72);
    if (g72 !== undefined) o.drawingDirection = Number(g72);
    return applyCommon(o);
  }
  if (type === 'ATTDEF') {
    const o = new acad.AttributeDefinition();
    const p0 = getDxfValue(ent.dxf, 10) || [0, 0, 0];
    const p1 = getDxfValue(ent.dxf, 11) || p0;
    o.insertPoint = new acad.XYZ(p0[0], p0[1], p0[2] || 0);
    o.alignmentPoint = new acad.XYZ(p1[0], p1[1], p1[2] || 0);
    o.height = Number(getDxfValue(ent.dxf, 40)) || 2.5;
    o.tag = String(getDxfValue(ent.dxf, 2) ?? '');
    o.prompt = String(getDxfValue(ent.dxf, 3) ?? '');
    o.value = String(getDxfValue(ent.dxf, 1) ?? '');
    o.rotation = Number(getDxfValue(ent.dxf, 50)) || 0;
    return applyCommon(o);
  }
  if (type === 'INSERT') {
    const bname = String(getDxfValue(ent.dxf, 2) || '');
    let br = blockMap.get(bname.toUpperCase());
    if (!br) {
      br = new acad.BlockRecord(bname || 'BLOCK_REF');
      doc.blockRecords.add(br);
      blockMap.set(br.name.toUpperCase(), br);
    }
    const o = new acad.Insert(br);
    const p = getDxfValue(ent.dxf, 10) || [0, 0, 0];
    o.insertPoint = new acad.XYZ(p[0], p[1], p[2] || 0);
    o.xScale = Number(getDxfValue(ent.dxf, 41) ?? 1);
    o.yScale = Number(getDxfValue(ent.dxf, 42) ?? 1);
    o.zScale = Number(getDxfValue(ent.dxf, 43) ?? 1);
    o.rotation = Number(getDxfValue(ent.dxf, 50) ?? 0);
    const cols = Number(getDxfValue(ent.dxf, 70) ?? 1);
    const rows = Number(getDxfValue(ent.dxf, 71) ?? 1);
    if (cols > 1 || rows > 1) {
      o.columnCount = Math.max(1, Math.trunc(cols));
      o.rowCount = Math.max(1, Math.trunc(rows));
      o.columnSpacing = Number(getDxfValue(ent.dxf, 44) ?? 0);
      o.rowSpacing = Number(getDxfValue(ent.dxf, 45) ?? 0);
    }
    return applyCommon(o);
  }
  if (type === 'SOLID') {
    const o = new acad.Solid();
    const p0 = getDxfValue(ent.dxf, 10) || [0, 0, 0];
    const p1 = getDxfValue(ent.dxf, 11) || p0;
    const p2 = getDxfValue(ent.dxf, 12) || p1;
    const p3 = getDxfValue(ent.dxf, 13) || p2;
    o.firstCorner = new acad.XYZ(p0[0], p0[1], p0[2] || 0);
    o.secondCorner = new acad.XYZ(p1[0], p1[1], p1[2] || 0);
    o.thirdCorner = new acad.XYZ(p2[0], p2[1], p2[2] || 0);
    o.fourthCorner = new acad.XYZ(p3[0], p3[1], p3[2] || 0);
    return applyCommon(o);
  }
  if (type === '3DFACE') {
    const o = new acad.Face3D();
    const p0 = getDxfValue(ent.dxf, 10) || [0, 0, 0];
    const p1 = getDxfValue(ent.dxf, 11) || p0;
    const p2 = getDxfValue(ent.dxf, 12) || p1;
    const p3 = getDxfValue(ent.dxf, 13) || p2;
    o.firstCorner = new acad.XYZ(p0[0], p0[1], p0[2] || 0);
    o.secondCorner = new acad.XYZ(p1[0], p1[1], p1[2] || 0);
    o.thirdCorner = new acad.XYZ(p2[0], p2[1], p2[2] || 0);
    o.fourthCorner = new acad.XYZ(p3[0], p3[1], p3[2] || 0);
    o.flags = Number(getDxfValue(ent.dxf, 70)) || 0;
    return applyCommon(o);
  }
  if (type === 'SPLINE') {
    const o = new acad.Spline();
    o.degree = Number(getDxfValue(ent.dxf, 71)) || 3;
    const cps = ent.dxf.filter(p => p[0] === 10 && Array.isArray(p[1])).map(p => p[1]);
    const fps = ent.dxf.filter(p => p[0] === 11 && Array.isArray(p[1])).map(p => p[1]);
    const ks = ent.dxf.filter(p => p[0] === 40).map(p => Number(p[1]) || 0);
    const ws = ent.dxf.filter(p => p[0] === 41).map(p => Number(p[1]) || 1);
    for (const p of cps) o.controlPoints.push(new acad.XYZ(p[0], p[1], p[2] || 0));
    for (const p of fps) o.fitPoints.push(new acad.XYZ(p[0], p[1], p[2] || 0));
    for (const k of ks) o.knots.push(k);
    for (const w of ws) o.weights.push(w);
    const st = getDxfValue(ent.dxf, 12);
    const en = getDxfValue(ent.dxf, 13);
    if (Array.isArray(st)) o.startTangent = new acad.XYZ(st[0], st[1], st[2] || 0);
    if (Array.isArray(en)) o.endTangent = new acad.XYZ(en[0], en[1], en[2] || 0);
    const ft = getDxfValue(ent.dxf, 44);
    if (ft !== undefined) o.fitTolerance = Number(ft) || 0;
    return applyCommon(o);
  }
  if (type === 'POINT') {
    const o = new acad.Point();
    const p = getDxfValue(ent.dxf, 10) || [0, 0, 0];
    o.location = new acad.XYZ(p[0], p[1], p[2] || 0);
    return applyCommon(o);
  }
  if (type === 'ELLIPSE') {
    const o = new acad.Ellipse();
    const c = getDxfValue(ent.dxf, 10) || [0, 0, 0];
    const m = getDxfValue(ent.dxf, 11) || [1, 0, 0];
    o.center = new acad.XYZ(c[0], c[1], c[2] || 0);
    o.majorAxisEndPoint = new acad.XYZ(m[0], m[1], m[2] || 0);
    o.radiusRatio = Number(getDxfValue(ent.dxf, 40)) || 0.5;
    o.startParameter = Number(getDxfValue(ent.dxf, 41)) || 0;
    o.endParameter = Number(getDxfValue(ent.dxf, 42)) || Math.PI * 2;
    return applyCommon(o);
  }
  if (type === 'RAY' || type === 'XLINE') {
    const o = type === 'RAY' ? new acad.Ray() : new acad.XLine();
    const p = getDxfValue(ent.dxf, 10) || [0, 0, 0];
    const d = getDxfValue(ent.dxf, 11) || [1, 0, 0];
    o.startPoint = new acad.XYZ(p[0], p[1], p[2] || 0);
    o.direction = new acad.XYZ(d[0], d[1], d[2] || 0);
    return applyCommon(o);
  }
  if (type === 'HATCH') {
    const o = new acad.Hatch();
    const patName = String(getDxfValue(ent.dxf, 2) || 'ANSI31');
    o.isSolid = (Number(getDxfValue(ent.dxf, 70)) || 0) === 1 || patName.toUpperCase() === 'SOLID';
    o.isAssociative = (Number(getDxfValue(ent.dxf, 71)) || 0) === 1;
    o.pattern = new acad.HatchPattern(patName);
    o.patternScale = Number(getDxfValue(ent.dxf, 41)) || 1.0;
    o.patternAngle = Number(getDxfValue(ent.dxf, 52)) || 0.0;
    const pts = ent.dxf.filter(([c, v]) => c === 10 && Array.isArray(v)).map(([, v]) => v);
    if (pts.length >= 3) {
      const bp = new acad.HatchBoundaryPath();
      const pe = new acad.HatchBoundaryPathPolyline();
      pe.isClosed = true;
      for (const p of pts) pe.vertices.push(new acad.XYZ(p[0], p[1], 0));
      bp.edges.push(pe);
      o.paths.push(bp);
    }
    return applyCommon(o);
  }
  if (type === 'LEADER') {
    const o = new acad.Leader();
    o.arrowHeadEnabled = (getDxfValue(ent.dxf, 71) ?? 1) !== 0;
    o.pathType = Number(getDxfValue(ent.dxf, 72)) || 0;
    const pts = ent.dxf.filter(([c, v]) => c === 10 && Array.isArray(v)).map(([, v]) => v);
    for (const p of pts) o.vertices.push(new acad.XYZ(p[0], p[1], p[2] || 0));
    if (o.vertices.length < 2) {
      o.vertices.push(new acad.XYZ(0, 0, 0), new acad.XYZ(5, 5, 0));
    }
    return applyCommon(o);
  }
  if (type === 'MULTILEADER') {
    const p0 = getDxfValue(ent.dxf, 10) || [0, 0, 0];
    const p1 = getDxfValue(ent.dxf, 12) || [p0[0] + 5, p0[1] + 5, 0];
    const o = new acad.Leader();
    o.vertices.push(new acad.XYZ(p0[0], p0[1], p0[2] || 0), new acad.XYZ(p1[0], p1[1], p1[2] || 0));
    return applyCommon(o);
  }
  if (type === 'DIMENSION') {
    const flags = Number(getDxfValue(ent.dxf, 70) ?? 1);
    const dimType = flags & 7;
    const txt = getDxfValue(ent.dxf, 1);
    if ((dimType === 3 || dimType === 4) && acad.DimensionRadius && acad.DimensionDiameter) {
      const p10 = getDxfValue(ent.dxf, 10) || [0, 0, 0];
      const p15 = getDxfValue(ent.dxf, 15) || [10, 0, 0];
      const p11 = getDxfValue(ent.dxf, 11) || p15;
      const o = dimType === 4 ? new acad.DimensionRadius() : new acad.DimensionDiameter();
      o.definitionPoint = new acad.XYZ(p10[0], p10[1], p10[2] || 0);
      o.angleVertex = new acad.XYZ(p15[0], p15[1], p15[2] || 0);
      o.textMiddlePoint = new acad.XYZ(p11[0], p11[1], p11[2] || 0);
      o.leaderLength = Number(getDxfValue(ent.dxf, 40)) || 0;
      if (txt) o.text = String(txt);
      return applyCommon(o);
    }
    if (dimType === 6 && acad.DimensionOrdinate) {
      const p10 = getDxfValue(ent.dxf, 10) || [0, 0, 0];
      const p13 = getDxfValue(ent.dxf, 13) || [0, 0, 0];
      const p14 = getDxfValue(ent.dxf, 14) || p13;
      const p11 = getDxfValue(ent.dxf, 11) || p14;
      const o = new acad.DimensionOrdinate();
      o.definitionPoint = new acad.XYZ(p10[0], p10[1], p10[2] || 0);
      o.featureLocation = new acad.XYZ(p13[0], p13[1], p13[2] || 0);
      o.leaderEndpoint = new acad.XYZ(p14[0], p14[1], p14[2] || 0);
      o.textMiddlePoint = new acad.XYZ(p11[0], p11[1], p11[2] || 0);
      o.isOrdinateTypeX = (flags & 64) !== 0;
      if (txt) o.text = String(txt);
      return applyCommon(o);
    }
    const p0 = getDxfValue(ent.dxf, 13) || getDxfValue(ent.dxf, 10) || [0, 0, 0];
    const p1 = getDxfValue(ent.dxf, 14) || getDxfValue(ent.dxf, 11) || [10, 0, 0];
    const defPt = getDxfValue(ent.dxf, 10) || p1;
    const midPt = getDxfValue(ent.dxf, 11) || [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, 0];
    const o = (dimType === 0 && acad.DimensionLinear) ? new acad.DimensionLinear() : new acad.DimensionAligned();
    o.firstPoint = new acad.XYZ(p0[0], p0[1], p0[2] || 0);
    o.secondPoint = new acad.XYZ(p1[0], p1[1], p1[2] || 0);
    o.definitionPoint = new acad.XYZ(defPt[0], defPt[1], defPt[2] || 0);
    o.textMiddlePoint = new acad.XYZ(midPt[0], midPt[1], midPt[2] || 0);
    if (dimType === 0) o.rotation = Number(getDxfValue(ent.dxf, 50)) || 0;
    if (txt) o.text = String(txt);
    return applyCommon(o);
  }
  if (type === 'VIEWPORT') {
    const o = new acad.Viewport();
    const c = getDxfValue(ent.dxf, 10) || [5, 5, 0];
    const vc = getDxfValue(ent.dxf, 12) || [0, 0, 0];
    const vt = getDxfValue(ent.dxf, 17) || [0, 0, 0];
    o.center = new acad.XYZ(c[0], c[1], c[2] || 0);
    o.width = Number(getDxfValue(ent.dxf, 40)) || 10;
    o.height = Number(getDxfValue(ent.dxf, 41)) || 8;
    const vpId = Number(getDxfValue(ent.dxf, 69)) || 2;
    o.id = vpId;
    o.status = Number(getDxfValue(ent.dxf, 90)) || 32864;
    o.viewCenter = acad.XY ? new acad.XY(vc[0], vc[1]) : new acad.XYZ(vc[0], vc[1], 0);
    o.viewTarget = new acad.XYZ(vt[0], vt[1], vt[2] || 0);
    o.viewHeight = Number(getDxfValue(ent.dxf, 45)) || 100;
    o.twistAngle = Number(getDxfValue(ent.dxf, 51)) || 0;
    const flNames = new Set([...(ent.vpFrozenLayers || [])].map(s => String(s).toUpperCase()));
    for (const [code, val] of ent.dxf) {
      if ((code === 331 || code === 341) && val) flNames.add(String(val).toUpperCase());
    }
    for (const flUpper of flNames) {
      const lObj = layerMap.get(flUpper);
      if (lObj) o.frozenLayers.push(lObj);
    }
    return applyCommon(o);
  }
  return null;
}

/**
 * Export a DrawingDatabase to a real binary AutoCAD DWG (default AC1015 / R2000 for maximum compatibility
 * with AutoCAD 2000-2026 AND GNU LibreDWG zero-error verification).
 */
export function exportDwg(db, { version = 'AC1015' } = {}) {
  const doc = new acad.CadDocument();
  doc.header.version = acad.ACadVersion[version] ?? acad.ACadVersion.AC1015;
  doc.header.textHeight = Number(db.getSysvar('TEXTSIZE')) || 2.5;
  doc.header.lineTypeScale = Number(db.getSysvar('LTSCALE')) || 1.0;
  doc.header.dimensionScaleFactor = Number(db.getSysvar('DIMSCALE')) || 1.0;
  const insUnits = Number(db.getSysvar('INSUNITS'));
  if (Number.isFinite(insUnits)) doc.header.insUnits = insUnits;
  const insBase = db.getSysvar('INSBASE');
  if (Array.isArray(insBase)) {
    doc.header.modelSpaceInsertionBase = { x: Number(insBase[0]) || 0, y: Number(insBase[1]) || 0, z: Number(insBase[2]) || 0 };
  }
  const limMin = db.getSysvar('LIMMIN');
  if (Array.isArray(limMin)) {
    doc.header.modelSpaceLimitsMin = { x: Number(limMin[0]) || 0, y: Number(limMin[1]) || 0 };
  }
  const limMax = db.getSysvar('LIMMAX');
  if (Array.isArray(limMax)) {
    doc.header.modelSpaceLimitsMax = { x: Number(limMax[0]) || 0, y: Number(limMax[1]) || 0 };
  }

  // 0. Linetypes & AppIds
  const appIdMap = new Map();
  for (const existing of doc.appIds || []) appIdMap.set(existing.name.toUpperCase(), existing);
  for (const appRec of db.tables.APPID?.values() || []) {
    const k = appRec.name.toUpperCase();
    if (!appIdMap.has(k)) {
      const a = new acad.AppId(appRec.name);
      doc.appIds.add(a);
      appIdMap.set(k, a);
    }
  }
  const ltMap = new Map();
  for (const existing of doc.lineTypes || []) ltMap.set(existing.name.toUpperCase(), existing);
  for (const ltRec of db.tables.LTYPE.values()) {
    const k = ltRec.name.toUpperCase();
    if (!ltMap.has(k)) {
      const lt = new acad.LineType(ltRec.name);
      lt.description = getDxfValue(ltRec.dxf, 3) || '';
      doc.lineTypes.add(lt);
      ltMap.set(k, lt);
    }
  }

  // 1. Layers
  const layerMap = new Map();
  for (const existing of doc.layers) layerMap.set(existing.name.toUpperCase(), existing);
  for (const lrec of db.tables.LAYER.values()) {
    const k = lrec.name.toUpperCase();
    let lObj = layerMap.get(k);
    if (!lObj) {
      lObj = new acad.Layer(lrec.name);
      doc.layers.add(lObj);
      layerMap.set(k, lObj);
    }
    const flags = getDxfValue(lrec.dxf, 70) || 0;
    const col = getDxfValue(lrec.dxf, 62) ?? 7;
    const ltName = getDxfValue(lrec.dxf, 6) || 'Continuous';
    lObj.flags = flags;
    lObj.layerFlags = flags;
    lObj.isOn = col >= 0;
    lObj.color = new acad.Color(Math.abs(col) || 7);
    lObj.plotFlag = (getDxfValue(lrec.dxf, 290) ?? 1) !== 0;
    if (ltMap.has(ltName.toUpperCase())) lObj.lineType = ltMap.get(ltName.toUpperCase());
  }

  // 2. Non-layout blocks (pass 1: create BlockRecords so nested inserts resolve)
  const blockMap = new Map();
  for (const existing of doc.blockRecords) blockMap.set(existing.name.toUpperCase(), existing);
  const dynamicEvalEntries = [];

  for (const blk of db.tables.BLOCK.values()) {
    if (blk.isLayout) continue;
    const k = blk.name.toUpperCase();
    let br = blockMap.get(k);
    if (!br) {
      br = new acad.BlockRecord(blk.name);
      doc.blockRecords.add(br);
      blockMap.set(k, br);
    }
    if (blk.basePoint && br.blockEntity) {
      br.blockEntity.basePoint = new acad.XYZ(blk.basePoint[0] || 0, blk.basePoint[1] || 0, blk.basePoint[2] || 0);
    }
    const blkFlags = getDxfValue(blk.dxf, 70) || (blk.isXref ? (4 | (blk.isOverlay ? 8 : 0)) : 0);
    if (blkFlags && br.blockEntity) {
      br.blockEntity.flags = blkFlags;
    }
    if (blk.xrefPath && br.blockEntity) {
      br.blockEntity.xRefPath = blk.xrefPath;
      br.blockEntity.xrefPath = blk.xrefPath;
    }
    if (blk.comments && br.blockEntity) {
      br.blockEntity.comments = blk.comments;
    }
    if (blk.isDynamic && blk.evalGraph) {
      // Snapshot entity indices alongside handles so re-import maps cleanly after DwgWriter assigns fresh handles
      const handleToIdx = new Map();
      (blk.entities || []).forEach((be, i) => {
        if (be && !be.deleted) handleToIdx.set(String(be.handle).toUpperCase(), i);
      });
      const graphCopy = JSON.parse(JSON.stringify(blk.evalGraph));
      if (graphCopy.visibility?.states) {
        for (const st of graphCopy.visibility.states) {
          if (Array.isArray(st.visibleHandles)) {
            st.visibleIndices = st.visibleHandles.map(h => handleToIdx.get(String(h).toUpperCase())).filter(i => i !== undefined);
          }
        }
      }
      if (Array.isArray(graphCopy.actions)) {
        for (const act of graphCopy.actions) {
          if (Array.isArray(act.entityHandles)) {
            act.entityIndices = act.entityHandles.map(h => handleToIdx.get(String(h).toUpperCase())).filter(i => i !== undefined);
          }
        }
      }
      dynamicEvalEntries.push([blk.name, graphCopy]);
    }
  }

  // Helper to attach ATTRIB subentities to an exported Insert and register handles with doc
  const attachInsertAttributes = (ent, ae) => {
    if (!ent.subentities || !ent.subentities.length || !ae || !ae.attributes) return;
    let added = 0;
    for (const sid of ent.subentities) {
      const sub = db.entityMap.get(sid);
      if (!sub || sub.deleted || getDxfValue(sub.dxf, 0) !== 'ATTRIB') continue;
      const att = new acad.AttributeEntity();
      const ap0 = getDxfValue(sub.dxf, 10) || [0, 0, 0];
      const ap1 = getDxfValue(sub.dxf, 11) || ap0;
      att.insertPoint = new acad.XYZ(ap0[0], ap0[1], ap0[2] || 0);
      att.alignmentPoint = new acad.XYZ(ap1[0], ap1[1], ap1[2] || 0);
      att.height = Number(getDxfValue(sub.dxf, 40)) || 2.5;
      att.tag = String(getDxfValue(sub.dxf, 2) ?? '');
      att.value = String(getDxfValue(sub.dxf, 1) ?? '');
      att.rotation = Number(getDxfValue(sub.dxf, 50)) || 0;
      const alName = getDxfValue(sub.dxf, 8) || '0';
      const alObj = layerMap.get(alName.toUpperCase()) || layerMap.get('0');
      if (alObj) att.layer = alObj;
      att.owner = ae;
      ae.attributes.push(att);
      if (typeof doc._addCadObject === 'function') doc._addCadObject(att);
      added++;
    }
    if (added > 0 && acad.Seqend) {
      const sq = new acad.Seqend(ae);
      sq.owner = ae;
      ae.attributes.seqend = sq;
      if (typeof doc._addCadObject === 'function') doc._addCadObject(sq);
    }
  };

  // Pass 2: populate block definition entities (mapping local handles inside evalGraph if needed)
  for (const blk of db.tables.BLOCK.values()) {
    if (blk.isLayout) continue;
    const br = blockMap.get(blk.name.toUpperCase());
    if (!br) continue;
    for (const be of blk.entities || []) {
      if (!be || be.deleted) continue;
      const ae = dxfEntityToAcad(be, doc, layerMap, blockMap, ltMap, appIdMap);
      if (ae) {
        br.entities.add(ae);
        attachInsertAttributes(be, ae);
      }
    }
  }

  // 3. Model space entities
  for (const ent of db.getTopLevelEntities()) {
    if (ent.space.toUpperCase() !== 'MODEL') continue;
    const ae = dxfEntityToAcad(ent, doc, layerMap, blockMap, ltMap, appIdMap);
    if (ae) {
      doc.modelSpace.entities.add(ae);
      attachInsertAttributes(ent, ae);
    }
  }

  // 3b. Paper space entities (Layout1 -> doc.paperSpace; preserve VIEWPORTs & frozenLayers)
  if (doc.paperSpace?.entities) {
    const psEnts = db.getTopLevelEntities().filter(ent => ent.space.toUpperCase() !== 'MODEL');
    const hasUserVp = psEnts.some(ent => getDxfValue(ent.dxf, 0) === 'VIEWPORT' && (Number(getDxfValue(ent.dxf, 69)) || 0) > 1);
    const hasMasterVp = psEnts.some(ent => getDxfValue(ent.dxf, 0) === 'VIEWPORT' && Number(getDxfValue(ent.dxf, 69)) === 1);
    if (hasUserVp && !hasMasterVp) {
      const mvp = new acad.Viewport();
      mvp.id = 1;
      mvp.center = new acad.XYZ(0, 0, 0);
      mvp.width = 12;
      mvp.height = 9;
      mvp.status = 32864;
      doc.paperSpace.entities.add(mvp);
    }
    for (const ent of psEnts) {
      const ae = dxfEntityToAcad(ent, doc, layerMap, blockMap, ltMap, appIdMap);
      if (ae) {
        doc.paperSpace.entities.add(ae);
        attachInsertAttributes(ent, ae);
      }
    }
  }

  // 4. Named Object Dictionary custom sub-dictionaries & XRecords
  const rootD = db.dictionaries.get(db.namedObjDictId);
  const skipBuiltins = new Set(['ACAD_LAYOUT', 'ACAD_GROUP', 'ACAD_MLEADERSTYLE', 'SDS_DYNBLOCK_EVAL']);
  if (rootD) {
    for (const { key, enameId } of rootD.entries.values()) {
      if (skipBuiltins.has(key.toUpperCase())) continue;
      const subDict = db.dictionaries.get(enameId);
      if (!subDict) continue;
      const cd = new acad.CadDictionary(key);
      for (const { key: ck, enameId: ceid } of subDict.entries.values()) {
        const rec = db.entityMap.get(ceid);
        if (!rec || getDxfValue(rec.dxf, 0) !== 'XRECORD') continue;
        const xr = new acad.XRecord(ck);
        for (const [c, v] of rec.dxf) {
          if (c === 0 || c === 5 || c === 100) continue;
          if (Array.isArray(v)) xr.createEntry(c, new acad.XYZ(v[0] || 0, v[1] || 0, v[2] || 0));
          else xr.createEntry(c, v);
        }
        cd.add(xr);
      }
      doc.rootDictionary.add(cd);
    }
  }

  // Persist dynamic block evaluation graphs in root dictionary XRecords (survives DWG write -> read!)
  if (dynamicEvalEntries.length > 0) {
    const evalDict = new acad.CadDictionary('SDS_DYNBLOCK_EVAL');
    for (const [bName, graph] of dynamicEvalEntries) {
      const xr = new acad.XRecord(bName);
      const json = JSON.stringify(graph);
      // Split into <=200-char DXF code 1 strings for strict R2000 compatibility
      for (let i = 0; i < json.length; i += 200) {
        xr.createEntry(1, json.slice(i, i + 200));
      }
      evalDict.add(xr);
    }
    doc.rootDictionary.add(evalDict);
  }

  const out = acad.DwgWriter.writeToBuffer(doc);
  return out instanceof Uint8Array ? out : new Uint8Array(out);
}

/**
 * Auto-detect binary DWG vs ASCII DXF and import into a DrawingDatabase.
 */
export function importDrawing(input, dbOpts = {}) {
  if (isDwgBinary(input)) return importDwg(input, dbOpts);
  const text = typeof input === 'string'
    ? input
    : new TextDecoder('utf-8', { fatal: false }).decode(input instanceof Uint8Array ? input : new Uint8Array(input));
  return importDxf(text, dbOpts);
}

export { exportDxf, importDxf };
