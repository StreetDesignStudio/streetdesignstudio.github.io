/**
 * Dynamic Block Evaluation Graph & Geometry Evaluator.
 * Models AutoCAD dynamic block parameters (Visibility, Linear, Flip, Rotation, Polar, BasePoint),
 * actions (Array, Stretch, Flip, Rotate, Move, Scale), and grips over DrawingDatabase block definitions.
 * Plain ES module, zero DOM or Node dependencies.
 */
import { getDxfValue, normAngle, dist2, vSub, vNorm } from './geometry.mjs';

function clonePairs(pairs) {
  return pairs.map(([c, v]) => [c, Array.isArray(v) ? [...v] : v]);
}

function setPair(pairs, code, val) {
  const p = pairs.find(x => x[0] === code);
  if (p) p[1] = val;
  else pairs.push([code, val]);
}

export function createEmptyEvalGraph() {
  return {
    parameters: [], // { id, type: 'ROTATION'|'LINEAR'|'FLIP'|'VISIBILITY'|'POLAR'|'BASEPOINT', name, ... }
    actions: [],    // { id, type: 'ROTATE'|'ARRAY'|'STRETCH'|'FLIP'|'MOVE'|'SCALE', paramName, entityHandles, ... }
    visibility: null // { paramName, gripPoint, currentState, states: [ { name, visibleHandles: [...] } ] }
  };
}

export function cloneEvalGraph(g) {
  if (!g) return null;
  return JSON.parse(JSON.stringify(g));
}

/**
 * Derive AutoCAD ActiveX GetDynamicBlockProperties array for an INSERT of a dynamic block.
 * Preserves existing values when an insert already has dynamicProps set.
 */
export function buildDynamicPropsForBlock(blk, existingProps = null) {
  if (!blk || !blk.isDynamic) return [];
  const graph = blk.evalGraph || createEmptyEvalGraph();
  const prevByName = new Map();
  if (Array.isArray(existingProps)) {
    for (const p of existingProps) {
      if (p && p.name) prevByName.set(String(p.name).toUpperCase(), p);
    }
  }
  const props = [];

  for (const param of graph.parameters || []) {
    const key = String(param.name || '').toUpperCase();
    const prev = prevByName.get(key);
    if (param.type === 'VISIBILITY') {
      const stateNames = (graph.visibility?.states || param.states || []).map(s => typeof s === 'string' ? s : s.name);
      const defVal = prev?.value ?? (graph.visibility?.currentState || stateNames[0] || 'VisibilityState0');
      props.push({
        name: param.name || 'Visibility1',
        value: String(defVal),
        unitsType: 0, // acNoUnits
        readOnly: false,
        allowedValues: stateNames,
        paramType: 'VISIBILITY'
      });
    } else if (param.type === 'ROTATION') {
      const defAngle = prev?.value ?? (param.defaultAngle ?? 0.0);
      props.push({
        name: param.name || 'Angle1',
        value: Number(defAngle),
        unitsType: 1, // acAngular (radians in ActiveX!)
        readOnly: false,
        allowedValues: Array.isArray(param.allowedValues) ? [...param.allowedValues] : [],
        paramType: 'ROTATION'
      });
    } else if (param.type === 'LINEAR') {
      const baseDist = param.baseDistance ?? dist2(param.p1 || [0, 0], param.p2 || [1, 0]);
      const defDist = prev?.value ?? baseDist;
      props.push({
        name: param.name || 'Distance1',
        value: Number(defDist),
        unitsType: 2, // acDistance
        readOnly: false,
        allowedValues: Array.isArray(param.allowedValues) ? [...param.allowedValues] : [],
        paramType: 'LINEAR'
      });
    } else if (param.type === 'FLIP') {
      const defFlip = prev?.value ?? 0;
      props.push({
        name: param.name || 'Flip state1',
        value: Number(defFlip),
        unitsType: 0,
        readOnly: false,
        allowedValues: [0, 1],
        paramType: 'FLIP'
      });
    }
  }

  // Fallback for legacy visibilityStates without full evalGraph
  if (props.length === 0 && Array.isArray(blk.visibilityStates) && blk.visibilityStates.length > 0) {
    const prev = prevByName.get('VISIBILITY1') || prevByName.get('VISIBILITY');
    props.push({
      name: 'Visibility1',
      value: prev?.value ?? blk.visibilityStates[0],
      unitsType: 0,
      readOnly: false,
      allowedValues: [...blk.visibilityStates],
      paramType: 'VISIBILITY'
    });
  }

  // AutoCAD always appends read-only "Origin" dynamic property on dynamic blocks
  props.push({
    name: 'Origin',
    value: 0.0,
    unitsType: 0,
    readOnly: true,
    allowedValues: [],
    paramType: 'ORIGIN'
  });

  return props;
}

/**
 * Apply a 2D affine matrix [[a,b,tx],[c,d,ty]] to cloned DXF pairs in block-local coordinates.
 */
function transformLocalDxf(pairs, a, b, tx, c, d, ty) {
  const type = getDxfValue(pairs, 0);
  const det = a * d - b * c;
  const reflected = det < 0;
  const scaleX = Math.hypot(a, c) || 1;
  const rot = Math.atan2(c, a);
  const applyPt = (p) => {
    const x = p[0], y = p[1];
    const nx = a * x + b * y + tx;
    const ny = c * x + d * y + ty;
    return p.length === 2 ? [nx, ny] : [nx, ny, p[2] || 0];
  };
  const applyVec = (v) => [a * v[0] + b * v[1], c * v[0] + d * v[1], v[2] || 0];

  for (const pair of pairs) {
    const code = pair[0], v = pair[1];
    if (Array.isArray(v)) {
      const isDir11 = code === 11 && (type === 'RAY' || type === 'XLINE' || type === 'ELLIPSE' || type === 'MTEXT');
      if (isDir11) pair[1] = applyVec(v);
      else if (code === 10 || code === 11 || code === 12 || code === 13 || code === 14 || code === 15 || code === 16) {
        pair[1] = applyPt(v);
      }
    } else if (typeof v === 'number') {
      if (code === 40 && (type === 'CIRCLE' || type === 'ARC' || type === 'TEXT' || type === 'MTEXT' || type === 'ATTRIB')) {
        pair[1] = v * scaleX;
      } else if (code === 42 && type === 'LWPOLYLINE' && reflected) {
        pair[1] = -v;
      } else if (code === 50 && (type === 'TEXT' || type === 'MTEXT' || type === 'INSERT' || type === 'ATTRIB')) {
        pair[1] = reflected ? normAngle(2 * Math.atan2(c, a) - v) : normAngle(v + rot);
      }
    }
  }
  if (type === 'ARC') {
    const sa = getDxfValue(pairs, 50) || 0;
    const ea = getDxfValue(pairs, 51) || 0;
    const d0 = applyVec([Math.cos(sa), Math.sin(sa), 0]);
    const d1 = applyVec([Math.cos(ea), Math.sin(ea), 0]);
    const na0 = normAngle(Math.atan2(d0[1], d0[0]));
    const na1 = normAngle(Math.atan2(d1[1], d1[0]));
    if (reflected) {
      setPair(pairs, 50, na1);
      setPair(pairs, 51, na0);
    } else {
      setPair(pairs, 50, na0);
      setPair(pairs, 51, na1);
    }
  }
}

function pointInBox(pt, box) {
  if (!box) return true;
  const minX = Math.min(box.min[0], box.max[0]) - 1e-6;
  const maxX = Math.max(box.min[0], box.max[0]) + 1e-6;
  const minY = Math.min(box.min[1], box.max[1]) - 1e-6;
  const maxY = Math.max(box.min[1], box.max[1]) + 1e-6;
  return pt[0] >= minX && pt[0] <= maxX && pt[1] >= minY && pt[1] <= maxY;
}

function stretchLocalDxf(pairs, frame, dx, dy) {
  const type = getDxfValue(pairs, 0);
  for (const pair of pairs) {
    const c = pair[0], v = pair[1];
    if (!Array.isArray(v)) continue;
    const isDir11 = c === 11 && (type === 'RAY' || type === 'XLINE' || type === 'ELLIPSE' || type === 'MTEXT');
    if (c === 10 || (c === 11 && !isDir11) || c === 12 || c === 13 || c === 14) {
      if (pointInBox(v, frame)) {
        pair[1] = v.length === 2 ? [v[0] + dx, v[1] + dy] : [v[0] + dx, v[1] + dy, v[2] || 0];
      }
    }
  }
}

/**
 * Evaluate a dynamic block definition at given property values (map or array of {name, value}).
 * Returns an array of evaluated local entities `{ handle, dxf }` in block-local coordinates
 * plus evaluated grip locations `{ type, paramName, point, value }`.
 */
export function evaluateDynamicBlockLocal(blk, dynamicProps = null) {
  if (!blk) return { entities: [], grips: [] };
  const graph = blk.evalGraph;
  const propMap = new Map();
  const props = dynamicProps || buildDynamicPropsForBlock(blk);
  for (const p of props) {
    if (p && p.name) propMap.set(String(p.name).toUpperCase(), p.value);
  }

  // 1. Visibility filter
  let visibleSet = null;
  if (graph?.visibility && Array.isArray(graph.visibility.states) && graph.visibility.states.length > 0) {
    const vpName = String(graph.visibility.paramName || 'Visibility1').toUpperCase();
    const curStateName = String(propMap.get(vpName) ?? graph.visibility.currentState ?? graph.visibility.states[0].name);
    const st = graph.visibility.states.find(s => s.name.toUpperCase() === curStateName.toUpperCase()) || graph.visibility.states[0];
    if (st && Array.isArray(st.visibleHandles)) {
      visibleSet = new Set(st.visibleHandles.map(h => String(h).toUpperCase()));
    }
  }

  let working = [];
  for (const ent of blk.entities || []) {
    if (!ent || ent.deleted) continue;
    const t = getDxfValue(ent.dxf, 0);
    if (t === 'ATTDEF') continue;
    if (visibleSet && !visibleSet.has(String(ent.handle).toUpperCase())) continue;
    working.push({ handle: String(ent.handle).toUpperCase(), dxf: clonePairs(ent.dxf) });
  }

  if (!graph) return { entities: working, grips: [] };

  const paramByName = new Map();
  for (const p of graph.parameters || []) {
    paramByName.set(String(p.name || '').toUpperCase(), p);
  }

  // 2. Execute actions in graph order (Array, Stretch, Move, Scale, Flip, Rotate)
  const actions = [...(graph.actions || [])];
  const order = { ARRAY: 1, STRETCH: 2, MOVE: 3, SCALE: 4, FLIP: 5, ROTATE: 6 };
  actions.sort((a, b) => (order[a.type] || 9) - (order[b.type] || 9));

  for (const act of actions) {
    const param = paramByName.get(String(act.paramName || '').toUpperCase());
    if (!param) continue;
    const pKey = String(param.name || '').toUpperCase();
    const val = propMap.get(pKey);
    const targetHandles = Array.isArray(act.entityHandles) && act.entityHandles.length > 0
      ? new Set(act.entityHandles.map(h => String(h).toUpperCase()))
      : null;
    const matches = (item) => !targetHandles || targetHandles.has(item.handle) || (item.sourceHandle && targetHandles.has(item.sourceHandle));

    if (act.type === 'ARRAY' && param.type === 'LINEAR') {
      const p1 = param.p1 || [0, 0, 0];
      const p2 = param.p2 || [1, 0, 0];
      const dir = vNorm(vSub(p2, p1));
      const baseDist = param.baseDistance ?? dist2(p1, p2);
      const curDist = typeof val === 'number' ? val : baseDist;
      const step = Math.max(1e-6, Math.abs(act.columnOffset || baseDist || 1));
      const count = Math.max(1, Math.floor((curDist + 1e-6) / step));
      const added = [];
      for (const item of working) {
        if (!matches(item)) continue;
        for (let k = 1; k < count; k++) {
          const dup = { handle: `${item.handle}_ARR_${k}`, sourceHandle: item.sourceHandle || item.handle, dxf: clonePairs(item.dxf) };
          transformLocalDxf(dup.dxf, 1, 0, dir[0] * step * k, 0, 1, dir[1] * step * k);
          added.push(dup);
        }
      }
      working.push(...added);
    } else if (act.type === 'STRETCH' && param.type === 'LINEAR') {
      const p1 = param.p1 || [0, 0, 0];
      const p2 = param.p2 || [1, 0, 0];
      const dir = vNorm(vSub(p2, p1));
      const baseDist = param.baseDistance ?? dist2(p1, p2);
      const curDist = typeof val === 'number' ? val : baseDist;
      const delta = (curDist - baseDist) * (act.distanceMultiplier ?? 1);
      if (Math.abs(delta) > 1e-9) {
        const angOff = act.angleOffset || 0;
        const ca = Math.cos(angOff), sa = Math.sin(angOff);
        const ux = dir[0] * ca - dir[1] * sa;
        const uy = dir[0] * sa + dir[1] * ca;
        for (const item of working) {
          if (!matches(item)) continue;
          stretchLocalDxf(item.dxf, act.stretchFrame || null, ux * delta, uy * delta);
        }
      }
    } else if (act.type === 'MOVE' && param.type === 'LINEAR') {
      const p1 = param.p1 || [0, 0, 0];
      const p2 = param.p2 || [1, 0, 0];
      const dir = vNorm(vSub(p2, p1));
      const baseDist = param.baseDistance ?? dist2(p1, p2);
      const curDist = typeof val === 'number' ? val : baseDist;
      const delta = (curDist - baseDist) * (act.distanceMultiplier ?? 1);
      if (Math.abs(delta) > 1e-9) {
        for (const item of working) {
          if (!matches(item)) continue;
          transformLocalDxf(item.dxf, 1, 0, dir[0] * delta, 0, 1, dir[1] * delta);
        }
      }
    } else if (act.type === 'SCALE' && param.type === 'LINEAR') {
      const p1 = param.p1 || [0, 0, 0];
      const baseDist = Math.max(1e-9, param.baseDistance ?? dist2(p1, param.p2 || [1, 0, 0]));
      const curDist = typeof val === 'number' ? val : baseDist;
      const s = curDist / baseDist;
      if (Math.abs(s - 1) > 1e-9) {
        for (const item of working) {
          if (!matches(item)) continue;
          transformLocalDxf(item.dxf, s, 0, p1[0] * (1 - s), 0, s, p1[1] * (1 - s));
        }
      }
    } else if (act.type === 'FLIP' && param.type === 'FLIP') {
      const flipped = Number(val || 0) !== 0;
      if (flipped) {
        const p1 = param.p1 || [0, 0, 0];
        const p2 = param.p2 || [0, 1, 0];
        const dx = p2[0] - p1[0], dy = p2[1] - p1[1];
        const len = Math.hypot(dx, dy);
        if (len > 1e-9) {
          const ux = dx / len, uy = dy / len;
          const r00 = 2 * ux * ux - 1;
          const r01 = 2 * ux * uy;
          const r10 = r01;
          const r11 = 2 * uy * uy - 1;
          const tx = p1[0] - (r00 * p1[0] + r01 * p1[1]);
          const ty = p1[1] - (r10 * p1[0] + r11 * p1[1]);
          for (const item of working) {
            if (!matches(item)) continue;
            transformLocalDxf(item.dxf, r00, r01, tx, r10, r11, ty);
          }
        }
      }
    } else if (act.type === 'ROTATE' && param.type === 'ROTATION') {
      const baseAng = param.defaultAngle ?? 0;
      const curAng = typeof val === 'number' ? val : baseAng;
      const delta = curAng - baseAng;
      if (Math.abs(delta) > 1e-9) {
        const bp = param.basePoint || [0, 0, 0];
        const ca = Math.cos(delta), sa = Math.sin(delta);
        const tx = bp[0] - (bp[0] * ca - bp[1] * sa);
        const ty = bp[1] - (bp[0] * sa + bp[1] * ca);
        for (const item of working) {
          if (!matches(item)) continue;
          transformLocalDxf(item.dxf, ca, -sa, tx, sa, ca, ty);
        }
      }
    }
  }

  // 3. Evaluate interactive grips in block-local coordinates
  const grips = [];
  for (const param of graph.parameters || []) {
    const val = propMap.get(String(param.name || '').toUpperCase());
    if (param.type === 'VISIBILITY') {
      grips.push({
        type: 'VISIBILITY',
        paramName: param.name,
        point: param.gripPoint || graph.visibility?.gripPoint || [0, 0, 0],
        value: val ?? graph.visibility?.currentState,
        states: (graph.visibility?.states || []).map(s => s.name)
      });
    } else if (param.type === 'ROTATION') {
      const bp = param.basePoint || [0, 0, 0];
      const rad = param.radius || dist2(bp, param.gripPoint || [bp[0] + 5, bp[1], 0]) || 5;
      const ang = typeof val === 'number' ? val : (param.defaultAngle ?? 0);
      const baseGripAng = param.gripPoint ? Math.atan2(param.gripPoint[1] - bp[1], param.gripPoint[0] - bp[0]) : 0;
      const a = baseGripAng + (ang - (param.defaultAngle ?? 0));
      grips.push({
        type: 'ROTATION',
        paramName: param.name,
        basePoint: bp,
        radius: rad,
        point: [bp[0] + rad * Math.cos(a), bp[1] + rad * Math.sin(a), 0],
        value: ang
      });
    } else if (param.type === 'LINEAR') {
      const p1 = param.p1 || [0, 0, 0];
      const p2 = param.p2 || [10, 0, 0];
      const dir = vNorm(vSub(p2, p1));
      const curDist = typeof val === 'number' ? val : (param.baseDistance ?? dist2(p1, p2));
      grips.push({
        type: 'LINEAR',
        paramName: param.name,
        basePoint: p1,
        dir,
        point: [p1[0] + dir[0] * curDist, p1[1] + dir[1] * curDist, 0],
        value: curDist
      });
    } else if (param.type === 'FLIP') {
      grips.push({
        type: 'FLIP',
        paramName: param.name,
        axisP1: param.p1 || [0, 0, 0],
        axisP2: param.p2 || [0, 1, 0],
        point: param.gripPoint || param.p1 || [0, 0, 0],
        value: Number(val || 0)
      });
    }
  }

  return { entities: working, grips };
}

/**
 * Evaluate a block INSERT (dynamic or static) into World Space DXF entity records.
 */
export function evaluateInsertToWorldDxf(db, insEnt) {
  const bname = insEnt.effectiveName || getDxfValue(insEnt.dxf, 2) || '';
  const blk = db.tables.BLOCK.get(bname.toUpperCase());
  if (!blk) return { entities: [], grips: [] };
  const insPt = getDxfValue(insEnt.dxf, 10) || [0, 0, 0];
  const sx = getDxfValue(insEnt.dxf, 41) ?? 1;
  const sy = getDxfValue(insEnt.dxf, 42) ?? 1;
  const rot = getDxfValue(insEnt.dxf, 50) ?? 0;
  const bp = blk.basePoint || [0, 0, 0];
  const ca = Math.cos(rot), sa = Math.sin(rot);
  // World transform: T(insPt) * R(rot) * S(sx, sy) * T(-bp)
  const a = ca * sx, b = -sa * sy;
  const c = sa * sx, d = ca * sy;
  const tx = insPt[0] - (a * bp[0] + b * bp[1]);
  const ty = insPt[1] - (c * bp[0] + d * bp[1]);

  const local = evaluateDynamicBlockLocal(blk, insEnt.dynamicProps);
  const insLayer = getDxfValue(insEnt.dxf, 8) || '0';
  const outEnts = [];
  for (const item of local.entities) {
    const dxf = clonePairs(item.dxf);
    transformLocalDxf(dxf, a, b, tx, c, d, ty);
    const lyr = getDxfValue(dxf, 8);
    if (!lyr || lyr === '0') setPair(dxf, 8, insLayer);
    outEnts.push({ handle: item.handle, dxf });
  }
  const xformPt = (pt) => [a * pt[0] + b * pt[1] + tx, c * pt[0] + d * pt[1] + ty, 0];
  const outGrips = local.grips.map(g => {
    const ng = { ...g, point: xformPt(g.point) };
    if (g.basePoint) ng.basePoint = xformPt(g.basePoint);
    if (g.axisP1) ng.axisP1 = xformPt(g.axisP1);
    if (g.axisP2) ng.axisP2 = xformPt(g.axisP2);
    if (g.dir) {
      const dx = a * g.dir[0] + b * g.dir[1], dy = c * g.dir[0] + d * g.dir[1];
      const l = Math.hypot(dx, dy) || 1;
      ng.dir = [dx / l, dy / l, 0];
    }
    return ng;
  });
  return { entities: outEnts, grips: outGrips };
}
