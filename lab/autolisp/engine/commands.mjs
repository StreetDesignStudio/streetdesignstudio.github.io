/**
 * Real AutoCAD command state machines for (command ...), (command-s ...), (vl-cmdf ...).
 * Covers 227+ native AutoCAD commands including BEDIT/BPARAMETER/BACTIONTOOL/EXPORTLAYOUT;
 * explicitly throws UnsupportedError for unimplemented/proprietary commands (e.g., ACIS 3D solids, VSLIDE).
 * Plain ES module, zero DOM or Node dependencies.
 */
import {
  NIL, T_SYM, isNil, isNum, pointToJs, jsToPoint, makeReal, makeStr, makeEname, makePickset, makeVlaObject, arrayToList, formatLisp, LispError, UnsupportedError, CancelError
} from './types.mjs';
import { fireReactors } from './reactors.mjs';
import {
  getDxfValue, ucsToWcs, wcsToUcs, extractLwPolyVerts, bulgeArcInfo, entityBoundingBox,
  curveStartParam, curveEndParam, curveIsClosed, curvePointAtParam, curveFirstDeriv, curveParamAtPoint, curveDistAtParam, curveParamAtDist, curveClosestPointTo, curveArea,
  intersectEntities, intersectLineLine2D, dist3, dist2, vNorm, vSub, vAdd, vScale, normAngle, TWO_PI,
  entityToPolygonRing, computeRegionPropsFromRings, computeRegionBoolean2D
} from './geometry.mjs';
import { cloneDxfPairs } from './database.mjs';
import { wcmatch, entityInPolygon, entityInBox, entityHitByFence } from './selection.mjs';
import { explodeEntityToDb, offsetEntity, deepCopyBlockAcrossDbs, deepCopyEntityAcrossDbs, vlaGetProperty } from './activex.mjs';
import { attachOrLoadXrefBlock, reloadXrefs, unloadXrefs, detachXrefs, bindXrefs } from './xref.mjs';
import { executeExportLayout } from './export-layout.mjs';
import { buildDynamicPropsForBlock } from './dynamic-blocks.mjs';
import { exportDwg } from './dwg-codec.mjs';
import { exportDxf, importDxf } from './dxf.mjs';
import { importDrawing } from './dwg-codec.mjs';

function normToken(v) {
  if (v && v.tag === 'STR') return v.value.replace(/^['._]+/, '').toUpperCase();
  return '';
}

function isEmptyStr(v) {
  return v && v.tag === 'STR' && v.value === '';
}

function isPause(v) {
  return v && v.tag === 'STR' && v.value === '\\';
}

function setDxfPair(pairs, code, val) {
  const pair = pairs.find(p => p[0] === code);
  if (pair) pair[1] = val;
  else pairs.push([code, val]);
}

function resolvePointUcsToWcs(db, arg) {
  const pt = pointToJs(arg);
  return ucsToWcs(pt, db.getUcs(), false);
}

/**
 * Strip AutoCAD osnap override prefixes like "_non", "_end", "_mid", "_int", "_nea", and
 * compute real 3D midpoints for "_m2p" / "_mtp" (Mid Between 2 Points) modifiers.
 */
function consumePointArg(db, args, idxRef) {
  while (idxRef.i < args.length && args[idxRef.i]?.tag === 'STR') {
    const t = normToken(args[idxRef.i]);
    if (t === 'M2P' || t === 'MTP') {
      idxRef.i++;
      const p1 = consumePointArg(db, args, idxRef);
      const p2 = consumePointArg(db, args, idxRef);
      if (p1 && p2) {
        const mid = [(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2, ((p1[2] || 0) + (p2[2] || 0)) / 2];
        db.setSysvar('LASTPOINT', wcsToUcs(mid, db.getUcs(), false));
        return mid;
      }
      return p1 || p2 || null;
    }
    if (['NON', 'NONE', 'END', 'ENDP', 'ENDPOINT', 'MID', 'MIDPOINT', 'INT', 'INTERSECTION',
         'APP', 'APPINT', 'EXT', 'EXTEN', 'CEN', 'CENTER', 'GCE', 'NEA', 'NEAREST',
         'PER', 'PERPENDICULAR', 'TAN', 'TANGENT', 'QUA', 'QUADRANT', 'INS', 'INSERTION',
         'NOD', 'NODE', 'PAR', 'PARALLEL', 'QUI', 'FROM', 'TT'].includes(t)) {
      idxRef.i++;
      continue;
    }
    break;
  }
  if (idxRef.i >= args.length) return null;
  const a = args[idxRef.i++];
  if (a.tag === 'CONS') {
    const wcs = resolvePointUcsToWcs(db, a);
    if (wcs) db.setSysvar('LASTPOINT', wcsToUcs(wcs, db.getUcs(), false));
    return wcs;
  }
  if (a.tag === 'STR') {
    const raw = a.value.trim();
    const ucs = db.getUcs();
    const parseAngRad = (angTok) => {
      const s = angTok.trim().toLowerCase();
      if (s.endsWith('r')) {
        const v = parseFloat(s.slice(0, -1));
        return Number.isFinite(v) ? v : NaN;
      }
      if (s.endsWith('g')) {
        const v = parseFloat(s.slice(0, -1));
        return Number.isFinite(v) ? (v * Math.PI) / 200 : NaN;
      }
      const v = parseFloat(s);
      return Number.isFinite(v) ? (v * Math.PI) / 180 : NaN;
    };
    if (raw === '@') {
      const lp = db.getSysvar('LASTPOINT') || [0, 0, 0];
      const ucsPt = [lp[0] || 0, lp[1] || 0, lp[2] || 0];
      return ucsToWcs(ucsPt, ucs, false);
    }
    const isRel = raw.startsWith('@');
    const isWcs = !isRel && raw.startsWith('*');
    const body = (isRel || isWcs) ? raw.slice(1).trim() : raw;
    if (body.includes('<') && !body.includes(',')) {
      const parts = body.split('<');
      if (parts.length === 2) {
        const dist = parseFloat(parts[0]);
        const angRad = parseAngRad(parts[1]);
        if (Number.isFinite(dist) && Number.isFinite(angRad)) {
          const base = isRel ? (db.getSysvar('LASTPOINT') || [0, 0, 0]) : [0, 0, 0];
          const ucsPt = [base[0] + dist * Math.cos(angRad), base[1] + dist * Math.sin(angRad), base[2] || 0];
          db.setSysvar('LASTPOINT', ucsPt);
          return isWcs ? ucsPt : ucsToWcs(ucsPt, ucs, false);
        }
      }
    }
    if (body.includes(',')) {
      const nums = body.split(',').map(Number);
      if (nums.length >= 2 && nums.every(Number.isFinite)) {
        if (isWcs) {
          const wcsPt = [nums[0], nums[1], nums[2] || 0];
          db.setSysvar('LASTPOINT', wcsToUcs(wcsPt, ucs, false));
          return wcsPt;
        }
        const base = isRel ? (db.getSysvar('LASTPOINT') || [0, 0, 0]) : [0, 0, 0];
        const ucsPt = [base[0] + nums[0], base[1] + nums[1], (base[2] || 0) + (nums[2] || 0)];
        db.setSysvar('LASTPOINT', ucsPt);
        return ucsToWcs(ucsPt, ucs, false);
      }
    }
  }
  return null;
}

function collectEntityIdsFromArgs(db, args, idxRef) {
  const ids = [];
  while (idxRef.i < args.length) {
    const a = args[idxRef.i];
    if (isEmptyStr(a)) { idxRef.i++; break; }
    if (a.tag === 'PICKSET') {
      for (const id of a.ids) if (!ids.includes(id)) ids.push(id);
      idxRef.i++;
    } else if (a.tag === 'ENAME') {
      if (!ids.includes(a.id)) ids.push(a.id);
      idxRef.i++;
    } else if (a.tag === 'CONS' && a.car?.tag === 'ENAME') {
      // AutoCAD commands accept an (entsel) return pair (ename point) directly at Select objects: prompts
      if (!ids.includes(a.car.id)) ids.push(a.car.id);
      idxRef.i++;
    } else if (a.tag === 'STR') {
      const t = normToken(a);
      if (t === 'ALL') {
        for (const e of db.getTopLevelEntities()) if (!ids.includes(e.id)) ids.push(e.id);
        idxRef.i++;
      } else if (t === 'L' || t === 'LAST') {
        const last = db.entlast();
        if (last && !ids.includes(last.id)) ids.push(last.id);
        idxRef.i++;
      } else if (t === 'P' || t === 'PREVIOUS') {
        for (const id of db.previousSelection) if (!ids.includes(id)) ids.push(id);
        idxRef.i++;
      } else if (t === 'W' || t === 'WINDOW' || t === 'C' || t === 'CROSSING') {
        const crossing = t === 'C' || t === 'CROSSING';
        idxRef.i++;
        const p1 = consumePointArg(db, args, idxRef);
        const p2 = consumePointArg(db, args, idxRef);
        if (p1 && p2) {
          for (const e of db.getTopLevelEntities()) {
            if (!e.deleted && !ids.includes(e.id) && entityInBox(e, p1, p2, crossing, db)) ids.push(e.id);
          }
        }
      } else {
        break;
      }
    } else {
      break;
    }
  }
  return ids;
}

function findNearestEntityToPoint(db, ptWcs) {
  if (!ptWcs) return null;
  let best = null, bestD = Infinity;
  for (const e of db.getTopLevelEntities()) {
    if (e.deleted) continue;
    const cp = curveClosestPointTo(e, ptWcs, false, db);
    if (cp && cp.point) {
      const d = dist2(ptWcs, cp.point);
      if (d < bestD) { bestD = d; best = e; }
    }
  }
  return best;
}

function rotatePointAround(pt, base, ang) {
  const dx = pt[0] - base[0], dy = pt[1] - base[1];
  const ca = Math.cos(ang), sa = Math.sin(ang);
  return [base[0] + dx * ca - dy * sa, base[1] + dx * sa + dy * ca, pt[2] || 0];
}

function scalePointAround(pt, base, factor) {
  return [
    base[0] + (pt[0] - base[0]) * factor,
    base[1] + (pt[1] - base[1]) * factor,
    (base[2] || 0) + ((pt[2] || 0) - (base[2] || 0)) * factor
  ];
}

function transformEntityRotate(db, ent, baseWcs, angRad) {
  if (db.isLayerLocked(getDxfValue(ent.dxf, 8))) return false;
  const type = getDxfValue(ent.dxf, 0);
  const ca = Math.cos(angRad), sa = Math.sin(angRad);
  const rotVec = (v) => [v[0] * ca - v[1] * sa, v[0] * sa + v[1] * ca, v[2] || 0];
  for (const pair of ent.dxf) {
    const c = pair[0], v = pair[1];
    if (!Array.isArray(v)) continue;
    const isDir11 = c === 11 && (type === 'RAY' || type === 'XLINE' || type === 'ELLIPSE' || type === 'MTEXT' || type === 'IMAGE');
    const isDir12 = c === 12 && (type === 'IMAGE' || type === 'SPLINE');
    const isDir13 = c === 13 && type === 'SPLINE';
    if (isDir11 || isDir12 || isDir13) {
      pair[1] = rotVec(v);
    } else if (c === 10 || c === 11 || c === 12 || c === 13 || c === 14) {
      const r = rotatePointAround(v, baseWcs, angRad);
      pair[1] = v.length === 2 ? [r[0], r[1]] : r;
    }
  }
  if (type === 'ARC') {
    setDxfPair(ent.dxf, 50, normAngle((getDxfValue(ent.dxf, 50) || 0) + angRad));
    setDxfPair(ent.dxf, 51, normAngle((getDxfValue(ent.dxf, 51) || 0) + angRad));
  } else if (type === 'TEXT' || type === 'MTEXT' || type === 'INSERT' || type === 'ATTRIB') {
    setDxfPair(ent.dxf, 50, normAngle((getDxfValue(ent.dxf, 50) || 0) + angRad));
  } else if (type === 'MULTILEADER') {
    setDxfPair(ent.dxf, 42, normAngle((getDxfValue(ent.dxf, 42) || 0) + angRad));
  }
  if (ent.subentities) {
    for (const sid of ent.subentities) {
      const sub = db.getEntityById(sid);
      if (sub && !sub.deleted) transformEntityRotate(db, sub, baseWcs, angRad);
    }
  }
  db.modified = true;
  return true;
}

function transformEntityScale(db, ent, baseWcs, factor) {
  if (db.isLayerLocked(getDxfValue(ent.dxf, 8))) return false;
  const type = getDxfValue(ent.dxf, 0);
  for (const pair of ent.dxf) {
    const c = pair[0], v = pair[1];
    if (!Array.isArray(v)) continue;
    const isDirVec = (c === 11 && (type === 'RAY' || type === 'XLINE' || type === 'MTEXT' || type === 'IMAGE'))
      || (c === 12 && (type === 'IMAGE' || type === 'SPLINE'))
      || (c === 13 && type === 'SPLINE');
    if (c === 11 && type === 'ELLIPSE') {
      pair[1] = vScale(v, factor);
    } else if (!isDirVec && (c === 10 || c === 11 || c === 12 || c === 13 || c === 14)) {
      const s = scalePointAround(v, baseWcs, factor);
      pair[1] = v.length === 2 ? [s[0], s[1]] : s;
    }
  }
  if (type === 'CIRCLE' || type === 'ARC' || type === 'TEXT' || type === 'MTEXT' || type === 'IMAGE' || type === 'ATTRIB') {
    const h = getDxfValue(ent.dxf, 40);
    if (h !== undefined) setDxfPair(ent.dxf, 40, h * factor);
    if (type === 'MTEXT') {
      const w = getDxfValue(ent.dxf, 41);
      if (w) setDxfPair(ent.dxf, 41, w * factor);
    }
    if (type === 'IMAGE') {
      const u = getDxfValue(ent.dxf, 11), v = getDxfValue(ent.dxf, 12);
      if (Array.isArray(u)) setDxfPair(ent.dxf, 11, vScale(u, factor));
      if (Array.isArray(v)) setDxfPair(ent.dxf, 12, vScale(v, factor));
    }
  } else if (type === 'INSERT') {
    setDxfPair(ent.dxf, 41, (getDxfValue(ent.dxf, 41) ?? 1) * factor);
    setDxfPair(ent.dxf, 42, (getDxfValue(ent.dxf, 42) ?? 1) * factor);
    setDxfPair(ent.dxf, 43, (getDxfValue(ent.dxf, 43) ?? 1) * factor);
  }
  if (ent.subentities) {
    for (const sid of ent.subentities) {
      const sub = db.getEntityById(sid);
      if (sub && !sub.deleted) transformEntityScale(db, sub, baseWcs, factor);
    }
  }
  db.modified = true;
  return true;
}

/**
 * Exact AutoCAD BREAK implementation for LINE, ARC, CIRCLE, LWPOLYLINE.
 * Modifies original entity in-place to become first piece [start, p1] and adds new entity [p2, end]
 * (matching SUPERBREAK's descending-param assumption!).
 */
function executeBreak(db, ent, p1Wcs, p2Wcs) {
  if (db.isLayerLocked(getDxfValue(ent.dxf, 8))) return false;
  const type = getDxfValue(ent.dxf, 0);

  // Per AutoCAD BREAK: breaking a CIRCLE removes the CCW arc from p1 to p2,
  // converting the CIRCLE into an ARC from angle(p2) CCW to angle(p1).
  if (type === 'CIRCLE') {
    const cen = getDxfValue(ent.dxf, 10) || [0, 0, 0];
    const rad = getDxfValue(ent.dxf, 40) || 0;
    if (rad < 1e-9 || !p1Wcs || !p2Wcs) return false;
    const a1 = normAngle(Math.atan2(p1Wcs[1] - cen[1], p1Wcs[0] - cen[0]));
    const a2 = normAngle(Math.atan2(p2Wcs[1] - cen[1], p2Wcs[0] - cen[0]));
    if (Math.abs(a1 - a2) < 1e-5 || Math.abs(Math.abs(a1 - a2) - TWO_PI) < 1e-5) return false;
    const extras = ent.dxf.filter(([k]) => [5, 6, 8, 48, 62, 370, 420, 430, 410, 67].includes(k));
    ent.dxf = [[0, 'ARC'], ...extras, [10, cen], [40, rad], [50, a2], [51, a1]];
    db.modified = true;
    return true;
  }

  const sp = curveStartParam(ent, db);
  const ep = curveEndParam(ent, db);
  if (sp === null || ep === null) return false;

  let t1 = curveParamAtPoint(ent, p1Wcs, db, 1e-2);
  if (t1 === null) {
    const cp1 = curveClosestPointTo(ent, p1Wcs, false, db);
    if (cp1) t1 = cp1.param;
  }
  let t2 = p2Wcs ? curveParamAtPoint(ent, p2Wcs, db, 1e-2) : t1;
  if (t2 === null && p2Wcs) {
    const cp2 = curveClosestPointTo(ent, p2Wcs, false, db);
    if (cp2) t2 = cp2.param;
  }
  if (t1 === null) return false;
  if (t2 === null) t2 = t1;
  if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }

  const tol = 1e-6;
  // Break at endpoint is a no-op for break-at-point
  if (Math.abs(t1 - t2) < tol && (t1 <= sp + tol || t1 >= ep - tol)) return false;

  if (type === 'LINE') {
    const origP0 = getDxfValue(ent.dxf, 10);
    const origP1 = getDxfValue(ent.dxf, 11);
    const cutA = curvePointAtParam(ent, t1, db);
    const cutB = curvePointAtParam(ent, t2, db);
    const keepFront = t1 > sp + tol;
    const keepBack = t2 < ep - tol;
    if (keepFront && keepBack) {
      setDxfPair(ent.dxf, 11, cutA);
      const pairs = cloneDxfPairs(ent.dxf);
      setDxfPair(pairs, 10, cutB);
      setDxfPair(pairs, 11, origP1);
      db.addEntity(pairs, { space: ent.space });
    } else if (keepFront) {
      setDxfPair(ent.dxf, 11, cutA);
    } else if (keepBack) {
      setDxfPair(ent.dxf, 10, cutB);
    } else {
      return false;
    }
    db.modified = true;
    return true;
  }

  if (type === 'ARC') {
    const origEa = ep;
    const keepFront = t1 > sp + tol;
    const keepBack = t2 < origEa - tol;
    if (keepFront && keepBack) {
      setDxfPair(ent.dxf, 51, normAngle(t1));
      const pairs = cloneDxfPairs(ent.dxf);
      setDxfPair(pairs, 50, normAngle(t2));
      setDxfPair(pairs, 51, normAngle(origEa));
      db.addEntity(pairs, { space: ent.space });
    } else if (keepFront) {
      setDxfPair(ent.dxf, 51, normAngle(t1));
    } else if (keepBack) {
      setDxfPair(ent.dxf, 50, normAngle(t2));
    } else {
      return false;
    }
    db.modified = true;
    return true;
  }

  if (type === 'LWPOLYLINE') {
    const { verts, closed } = extractLwPolyVerts(ent.dxf);
    const n = verts.length;
    if (n < 2) return false;
    const segCount = closed ? n : n - 1;

    function slicePoly(startT, endT) {
      if (endT - startT < 1e-7) return [];
      const out = [];
      let sIdx = Math.floor(startT);
      let sFrac = startT - sIdx;
      let eIdx = Math.floor(endT);
      let eFrac = endT - eIdx;
      if (eIdx >= segCount) { eIdx = segCount - 1; eFrac = 1.0; }
      if (sIdx >= segCount) return out;

      const ptAt = (t) => curvePointAtParam(ent, t, db);
      const segBulge = (idx, f0, f1) => {
        const b = verts[idx].bulge || 0;
        if (Math.abs(b) < 1e-12) return 0;
        const theta = 4 * Math.atan(b) * (f1 - f0);
        return Math.tan(theta / 4);
      };

      if (sIdx === eIdx) {
        const a = ptAt(startT), b = ptAt(endT);
        out.push({ x: a[0], y: a[1], bulge: segBulge(sIdx, sFrac, eFrac) });
        out.push({ x: b[0], y: b[1], bulge: 0 });
        return out;
      }
      const pStart = ptAt(startT);
      out.push({ x: pStart[0], y: pStart[1], bulge: segBulge(sIdx, sFrac, 1.0) });
      for (let k = sIdx + 1; k < eIdx; k++) {
        out.push({ x: verts[k % n].x, y: verts[k % n].y, bulge: verts[k % n].bulge || 0 });
      }
      if (eFrac > 1e-9) {
        out.push({ x: verts[eIdx % n].x, y: verts[eIdx % n].y, bulge: segBulge(eIdx, 0.0, eFrac) });
        const pEnd = ptAt(endT);
        out.push({ x: pEnd[0], y: pEnd[1], bulge: 0 });
      } else {
        out.push({ x: verts[eIdx % n].x, y: verts[eIdx % n].y, bulge: 0 });
      }
      return out;
    }

    const rebuildPairs = (baseDxf, vlist) => {
      const ext210 = baseDxf.find(p => p[0] === 210);
      const thk39 = baseDxf.find(p => p[0] === 39);
      const hdr = cloneDxfPairs(baseDxf).filter(([c]) => ![10, 40, 41, 42, 90, 39, 5, -1, 210].includes(c));
      setDxfPair(hdr, 70, (getDxfValue(hdr, 70) || 0) & ~1);
      hdr.push([90, vlist.length]);
      hdr.push(thk39 ? [39, thk39[1]] : [39, 0.0]);
      for (const v of vlist) {
        hdr.push([10, [v.x, v.y]]);
        hdr.push([40, 0.0]);
        hdr.push([41, 0.0]);
        hdr.push([42, Math.abs(v.bulge) > 1e-9 ? v.bulge : 0.0]);
      }
      hdr.push(ext210 ? [210, [...ext210[1]]] : [210, [0, 0, 1]]);
      return hdr;
    };

    const front = t1 > sp + tol ? slicePoly(0, t1) : [];
    const back = t2 < segCount - tol ? slicePoly(t2, segCount) : [];
    if (front.length >= 2 && back.length >= 2) {
      const newDxf = rebuildPairs(ent.dxf, front);
      newDxf.splice(1, 0, [5, ent.handle]);
      ent.dxf = newDxf;
      db.addEntity(rebuildPairs(ent.dxf, back), { space: ent.space });
    } else if (front.length >= 2) {
      const newDxf = rebuildPairs(ent.dxf, front);
      newDxf.splice(1, 0, [5, ent.handle]);
      ent.dxf = newDxf;
    } else if (back.length >= 2) {
      const newDxf = rebuildPairs(ent.dxf, back);
      newDxf.splice(1, 0, [5, ent.handle]);
      ent.dxf = newDxf;
    } else {
      return false;
    }
    db.modified = true;
    return true;
  }

  return false;
}

/**
 * Join contiguous LINE / ARC / LWPOLYLINE segments into LWPOLYLINE(s) for PEDIT _Join and JOIN / J commands.
 */
function executeJoin(db, entityIds, fuzz = 1e-4, { mergeCollinearLines = false } = {}) {
  const segList = [];
  const consumedIds = new Set();
  const seenIds = new Set();

  for (const id of entityIds) {
    if (seenIds.has(id)) continue;
    seenIds.add(id);
    const ent = db.getEntityById(id);
    if (!ent || ent.deleted || db.isLayerLocked(getDxfValue(ent.dxf, 8))) continue;
    const type = getDxfValue(ent.dxf, 0);
    if (type === 'LINE') {
      const p0 = getDxfValue(ent.dxf, 10), p1 = getDxfValue(ent.dxf, 11);
      segList.push({ ent, verts: [{ x: p0[0], y: p0[1], bulge: 0 }, { x: p1[0], y: p1[1], bulge: 0 }] });
    } else if (type === 'ARC') {
      const c = getDxfValue(ent.dxf, 10), r = getDxfValue(ent.dxf, 40);
      const sa = getDxfValue(ent.dxf, 50), eaRaw = getDxfValue(ent.dxf, 51);
      const ea = eaRaw <= sa ? eaRaw + TWO_PI : eaRaw;
      const bulge = Math.tan((ea - sa) / 4);
      segList.push({
        ent,
        verts: [
          { x: c[0] + r * Math.cos(sa), y: c[1] + r * Math.sin(sa), bulge },
          { x: c[0] + r * Math.cos(ea), y: c[1] + r * Math.sin(ea), bulge: 0 }
        ]
      });
    } else if (type === 'LWPOLYLINE') {
      const { verts, closed } = extractLwPolyVerts(ent.dxf);
      if (!closed && verts.length >= 2) {
        segList.push({ ent, verts: verts.map(v => ({ x: v.x, y: v.y, bulge: v.bulge || 0 })) });
      }
    }
  }

  function reverseChain(verts) {
    const rev = [];
    for (let i = verts.length - 1; i >= 0; i--) {
      const b = i > 0 ? -(verts[i - 1].bulge || 0) : 0;
      rev.push({ x: verts[i].x, y: verts[i].y, bulge: b });
    }
    return rev;
  }

  const chains = [];
  const used = new Array(segList.length).fill(false);

  for (let i = 0; i < segList.length; i++) {
    if (used[i]) continue;
    used[i] = true;
    let chain = [...segList[i].verts];
    const members = [segList[i].ent];
    let grew = true;
    while (grew) {
      grew = false;
      for (let j = 0; j < segList.length; j++) {
        if (used[j]) continue;
        const cand = segList[j].verts;
        const cStart = chain[0], cEnd = chain[chain.length - 1];
        const sStart = cand[0], sEnd = cand[cand.length - 1];
        if (Math.hypot(cEnd.x - sStart.x, cEnd.y - sStart.y) <= fuzz) {
          chain[chain.length - 1].bulge = sStart.bulge;
          chain = chain.concat(cand.slice(1));
          used[j] = true; members.push(segList[j].ent); grew = true;
        } else if (Math.hypot(cEnd.x - sEnd.x, cEnd.y - sEnd.y) <= fuzz) {
          const rev = reverseChain(cand);
          chain[chain.length - 1].bulge = rev[0].bulge;
          chain = chain.concat(rev.slice(1));
          used[j] = true; members.push(segList[j].ent); grew = true;
        } else if (Math.hypot(cStart.x - sEnd.x, cStart.y - sEnd.y) <= fuzz) {
          const prefix = [...cand];
          prefix[prefix.length - 1].bulge = cStart.bulge;
          chain = prefix.concat(chain.slice(1));
          used[j] = true; members.push(segList[j].ent); grew = true;
        } else if (Math.hypot(cStart.x - sStart.x, cStart.y - sStart.y) <= fuzz) {
          const prefix = reverseChain(cand);
          prefix[prefix.length - 1].bulge = cStart.bulge;
          chain = prefix.concat(chain.slice(1));
          used[j] = true; members.push(segList[j].ent); grew = true;
        }
      }
    }
    chains.push({ chain, members });
  }

  for (const { chain, members } of chains) {
    // Only convert/join if multiple members or explicitly requested by PEDIT
    if (members.length < 2 && getDxfValue(members[0].dxf, 0) === 'LWPOLYLINE') continue;
    const base = members[0];
    const layer = getDxfValue(base.dxf, 8) || '0';
    // Native JOIN merges strictly collinear LINE chains into a single LINE (while PEDIT _J always produces LWPOLYLINE)
    if (mergeCollinearLines && members.length >= 2 &&
        members.every(m => getDxfValue(m.dxf, 0) === 'LINE') &&
        chain.every(v => Math.abs(v.bulge || 0) < 1e-9)) {
      const pStart = chain[0], pEnd = chain[chain.length - 1];
      const dx = pEnd.x - pStart.x, dy = pEnd.y - pStart.y;
      const len = Math.hypot(dx, dy);
      const isCollinear = len > 1e-9 && chain.every(v => Math.abs((v.x - pStart.x) * dy - (v.y - pStart.y) * dx) / len <= Math.max(fuzz, 1e-5));
      if (isCollinear) {
        db.addEntity([[0, 'LINE'], [8, layer], [10, [pStart.x, pStart.y, 0]], [11, [pEnd.x, pEnd.y, 0]]], { space: base.space });
        for (const m of members) {
          if (!consumedIds.has(m.id)) { db.entdel(m.id, false); consumedIds.add(m.id); }
        }
        continue;
      }
    }
    let closed = false;
    if (chain.length > 2 && Math.hypot(chain[0].x - chain[chain.length - 1].x, chain[0].y - chain[chain.length - 1].y) <= fuzz) {
      closed = true;
      chain.pop();
    }
    const pairs = [[0, 'LWPOLYLINE'], [8, layer], [70, closed ? 1 : 0], [90, chain.length]];
    const col = getDxfValue(base.dxf, 62);
    if (col !== undefined) pairs.push([62, col]);
    const lt = getDxfValue(base.dxf, 6);
    if (lt !== undefined) pairs.push([6, lt]);
    for (const v of chain) {
      pairs.push([10, [v.x, v.y]]);
      if (Math.abs(v.bulge) > 1e-9) pairs.push([42, v.bulge]);
    }
    for (let k = 1; k < members.length; k++) db.entdel(members[k].id, false);
    // Preserve base entity ID/handle in-place (matching AutoCAD PEDIT where original ename becomes the joined LWPOLYLINE)
    const keepHandle = base.handle;
    pairs.splice(1, 0, [5, keepHandle]);
    base.dxf = pairs;
    base.deleted = false;
    db.modified = true;
  }
}

function applyScaleListEditOp(db, tok, args, idx) {
  const dict = db.dictionaries.get(db.scaleListDictId);
  if (!dict) return;
  if (tok === 'R' || tok === 'RESET') {
    if (idx.i < args.length && args[idx.i]?.tag === 'STR' && /^(Y|YES|N|NO)$/i.test(normToken(args[idx.i]))) {
      const ans = normToken(args[idx.i++]);
      if (ans === 'N' || ans === 'NO') return;
    }
    dict.entries.clear();
    const s = db.addNonGraphical([[0, 'SCALE'], [300, '1:1'], [140, 1.0], [141, 1.0], [290, 1]]);
    db._dictSet(db.scaleListDictId, 'A0', s.id);
    db.setSysvar('CANNOSCALE', '1:1');
    db.setSysvar('CANNOSCALEVALUE', 1.0);
    db.modified = true;
    return;
  }
  if (tok === 'A' || tok === 'ADD') {
    const name = String(args[idx.i++]?.value ?? '').trim();
    const ratioStr = String(args[idx.i++]?.value ?? '1:1').trim();
    if (!name) return;
    const parts = ratioStr.split(':');
    const paper = Number.isFinite(parseFloat(parts[0])) && parseFloat(parts[0]) > 0 ? parseFloat(parts[0]) : 1.0;
    const drawing = Number.isFinite(parseFloat(parts[1])) && parseFloat(parts[1]) > 0 ? parseFloat(parts[1]) : 1.0;
    // Skip if scale name already exists
    for (const ent of dict.entries.values()) {
      const rec = db.entityMap.get(ent.enameId);
      if (rec && !rec.deleted && String(getDxfValue(rec.dxf, 300) || '').toUpperCase() === name.toUpperCase()) return;
    }
    const key = `A${dict.entries.size}`;
    const sRec = db.addNonGraphical([[0, 'SCALE'], [300, name], [140, paper], [141, drawing], [290, 0]]);
    db._dictSet(db.scaleListDictId, key, sRec.id);
    db.modified = true;
    return;
  }
  if (tok === 'D' || tok === 'DELETE') {
    const pat = String(args[idx.i++]?.value ?? '').trim();
    if (!pat) return;
    for (const [k, ent] of [...dict.entries.entries()]) {
      const rec = db.entityMap.get(ent.enameId);
      if (!rec || rec.deleted) continue;
      const nm = String(getDxfValue(rec.dxf, 300) || '');
      if (nm === '1:1') continue; // Current/default 1:1 scale is protected in AutoCAD
      if (wcmatch(nm.toUpperCase(), pat.toUpperCase())) {
        dict.entries.delete(k);
        db.modified = true;
      }
    }
  }
}

function syncCmdState(session) {
  const db = session.db;
  if (session.activeCommand) {
    db.setSysvar('CMDACTIVE', 1);
    db.setSysvar('CMDNAMES', String(session.activeCommand.name || '').replace(/^-/, '').toUpperCase());
  } else if (session.pendingVplayer) {
    db.setSysvar('CMDACTIVE', 1);
    db.setSysvar('CMDNAMES', 'VPLAYER');
  } else {
    db.setSysvar('CMDACTIVE', 0);
    db.setSysvar('CMDNAMES', '');
  }
}

/**
 * Execute an AutoCAD native command call: (command ...), (command-s ...), or (vl-cmdf ...).
 */
export async function executeNativeCommand(session, rawArgs, isCmdf = false) {
  session._cmdDepth = (session._cmdDepth || 0) + 1;
  if (session._cmdDepth > 32) {
    session._cmdDepth--;
    throw new LispError('Command nesting limit exceeded (max 32 nested command calls)');
  }
  const db = session.db;
  const firstRaw = rawArgs?.[0];
  const isTopCmd = !session.pendingVplayer && !session.activeCommand && firstRaw?.tag === 'STR' && firstRaw.value !== '' && firstRaw.value !== '\\';
  const topName = isTopCmd ? normToken(firstRaw).replace(/^-/, '') : '';
  const hasCmdReactors = isTopCmd && session.reactors?.some(r => r.enabled && (r.reactorType === ':VLR-COMMAND-REACTOR' || r.reactorType === ':VLR-EDITOR-REACTOR'));
  const NO_AUTO_UNDO = new Set(['UNDO', 'U', 'REDO', 'MREDO', 'OOPS', 'ZOOM', 'REGEN', 'REGENALL', 'REDRAW', 'REDRAWALL', 'LIST', 'DIST', 'ID', 'AREA', 'BCOUNT', 'STATUS', 'SETVAR', 'SELECT', 'PSELECT', 'QUIT', 'EXIT']);
  const captureAutoUndo = isTopCmd && db.undoDepth === 0 && !NO_AUTO_UNDO.has(topName) && db.entities.length <= 300;
  const preSnap = captureAutoUndo ? db.takeSnapshot() : null;
  const preMod = db.modified;
  if (captureAutoUndo) db.modified = false;
  try {
    if (hasCmdReactors) {
      await fireReactors(session, ':VLR-COMMAND-REACTOR', ':VLR-COMMANDWILLSTART', arrayToList([makeStr(topName)]));
    }
    const result = await executeNativeCommandImpl(session, rawArgs, isCmdf);
    if (captureAutoUndo) {
      if (db.modified && db.undoDepth === 0 && !session.activeCommand) {
        const histCap = db.entities.length > 500 ? 8 : 48;
        db.undoHistory.push(preSnap);
        while (db.undoHistory.length > histCap) db.undoHistory.shift();
        db.redoHistory = [];
      } else if (preMod) {
        db.modified = true;
      }
    }
    if (hasCmdReactors && !session.activeCommand && !session.pendingVplayer) {
      await fireReactors(session, ':VLR-COMMAND-REACTOR', ':VLR-COMMANDENDED', arrayToList([makeStr(topName)]));
    }
    return result;
  } catch (err) {
    if (captureAutoUndo && preMod) db.modified = true;
    if (hasCmdReactors) {
      const ev = err instanceof CancelError ? ':VLR-COMMANDCANCELLED' : ':VLR-COMMANDFAILED';
      await fireReactors(session, ':VLR-COMMAND-REACTOR', ev, arrayToList([makeStr(topName)]));
    }
    throw err;
  } finally {
    syncCmdState(session);
    session._cmdDepth = Math.max(0, (session._cmdDepth || 1) - 1);
  }
}

async function executeNativeCommandImpl(session, rawArgs, isCmdf = false) {
  const db = session.db;

  if (session.pendingVplayer) {
    if (!rawArgs || rawArgs.length === 0 || (rawArgs.length === 1 && (isNil(rawArgs[0]) || isEmptyStr(rawArgs[0])))) {
      session.pendingVplayer = false;
      db.setSysvar('CMDACTIVE', 0);
      return isCmdf ? T_SYM : NIL;
    }
    const vopt = normToken(rawArgs[0]);
    const VP_OPTS = new Set(['F', 'FREEZE', 'T', 'THAW', 'R', 'RESET', 'N', 'NEWFRZ', 'V', 'VPVISDFLT', 'C', 'COLOR', 'L', 'LTYPE', 'LW', 'LWEIGHT', 'TR', 'REMOVEOVERRIDES']);
    session.pendingVplayer = false;
    db.setSysvar('CMDACTIVE', 0);
    if (VP_OPTS.has(vopt)) {
      return executeNativeCommand(session, [makeStr('_.VPLAYER'), ...rawArgs], isCmdf);
    }
  }

  // Resolve any PAUSE ("\\") tokens via host prompt FIRST so (while (> (getvar "CMDACTIVE") 0) (command pause)) works!
  const peekCmdTok = rawArgs?.[0]?.tag === 'STR' ? normToken(rawArgs[0]) : (session.activeCommand?.name || '');
  const isSelectCmd = peekCmdTok === 'SELECT' || peekCmdTok === 'PSELECT';
  const SINGLE_PICK_CMDS = new Set(['DIVIDE', 'MEASURE', 'OFFSET', 'LENGTHEN', 'PEDIT', 'BREAK']);
  const MULTI_PICK_CMDS = new Set(['ERASE', 'MOVE', 'COPY', 'ROTATE', 'SCALE', 'MIRROR', 'EXPLODE', 'CHPROP', 'CHANGE']);
  const resolvedArgs = [];
  for (let ri = 0; ri < (rawArgs || []).length; ri++) {
    const a = rawArgs[ri];
    if (isPause(a)) {
      const prevTok = ri > 0 && rawArgs[ri - 1]?.tag === 'STR' ? normToken(rawArgs[ri - 1]) : '';
      const expectsSelect = (isSelectCmd && !['W', 'C', 'WP', 'CP', 'F', 'FENCE', 'B', 'BOX'].includes(prevTok))
        || (ri === 1 && MULTI_PICK_CMDS.has(peekCmdTok));
      const expectsEntsel = !expectsSelect && ri === 1 && SINGLE_PICK_CMDS.has(peekCmdTok);
      const resp = expectsSelect
        ? await session.host.prompt({ kind: 'SSGET', prompt: 'Select objects: ' })
        : expectsEntsel
          ? await session.host.prompt({ kind: 'ENTSEL', prompt: `Select object to ${peekCmdTok.toLowerCase()}: ` })
          : await session.host.prompt({ kind: 'GETPOINT', prompt: 'Specify point or value: ' });
      if (resp?.cancelled) {
        session.activeCommand = null;
        session.pendingVplayer = false;
        db.setSysvar('CMDACTIVE', 0);
        throw new CancelError();
      }
      if (expectsSelect) {
        if (resp?.ids && resp.ids.length > 0) resolvedArgs.push(makePickset(resp.ids));
        else if (Array.isArray(resp) && resp.length > 0 && typeof resp[0] === 'number') resolvedArgs.push(makePickset(resp));
        else resolvedArgs.push(makeStr(''));
      } else if (expectsEntsel) {
        if (resp?.id !== undefined) {
          const pt = Array.isArray(resp.point) ? jsToPoint(resp.point) : jsToPoint([0, 0, 0]);
          resolvedArgs.push(arrayToList([makeEname(resp.id), pt]));
        } else {
          resolvedArgs.push(makeStr(''));
        }
      } else if (Array.isArray(resp)) resolvedArgs.push(jsToPoint(resp));
      else if (resp?.point) resolvedArgs.push(jsToPoint(resp.point));
      else if (typeof resp === 'number') resolvedArgs.push(makeReal(resp));
      else if (resp?.value !== undefined) resolvedArgs.push(typeof resp.value === 'number' ? makeReal(resp.value) : makeStr(String(resp.value)));
      else resolvedArgs.push(makeStr(''));
    } else {
      resolvedArgs.push(a);
    }
  }

  // Handle multi-call interactive command continuation (e.g., MPJ/MPJC/MPM/JOINRIGHTANGLES splitting PEDIT across 4 (command ...) calls!)
  if (session.activeCommand) {
    if (resolvedArgs.length === 0 || (resolvedArgs.length === 1 && isNil(resolvedArgs[0]))) {
      // (command) or (command nil) cancels active command
      session.activeCommand = null;
      db.setSysvar('CMDACTIVE', 0);
      return isCmdf ? T_SYM : NIL;
    }
    // Transparent command execution (leading apostrophe e.g. "'_ZOOM", "'_PAN", "'_SETVAR", "'_OSNAP", "'_CAL", "'_VIEW") preserves activeCommand
    if (resolvedArgs[0]?.tag === 'STR' && resolvedArgs[0].value.startsWith("'")) {
      const tName = normToken(resolvedArgs[0]);
      const TRANSPARENT_CMDS = new Set([
        'ZOOM', 'PAN', 'VIEW', '-VIEW', 'REDRAW', 'REDRAWALL', 'SETVAR', 'OSNAP', '-OSNAP',
        'ORTHO', 'GRID', 'SNAP', 'CAL', 'DIST', 'ID', 'HELP', 'GRAPHSCR', 'TEXTSCR'
      ]);
      if (TRANSPARENT_CMDS.has(tName)) {
        const saved = session.activeCommand;
        session.activeCommand = null;
        try {
          await executeNativeCommand(session, [makeStr(tName), ...resolvedArgs.slice(1)], isCmdf);
        } finally {
          session.activeCommand = saved;
          db.setSysvar('CMDACTIVE', 1);
        }
        return isCmdf ? T_SYM : NIL;
      }
    }
    // Check if this call closes the active multi-call command (PEDIT / 3DPOLY / PLINE / LINE / SPLINE)
    if (session.activeCommand.name === 'PEDIT') {
      session.activeCommand.args.push(...resolvedArgs);
      const last = resolvedArgs[resolvedArgs.length - 1];
      const isMulti = session.activeCommand.args[0]?.tag === 'STR' && (normToken(session.activeCommand.args[0]) === 'M' || normToken(session.activeCommand.args[0]) === 'MULTIPLE');
      const isClose = (resolvedArgs.length === 1 && isEmptyStr(last)) ||
        (isMulti && isEmptyStr(last) && session.activeCommand.args.filter(isEmptyStr).length >= 2) ||
        (last?.tag === 'STR' && (normToken(last) === 'X' || normToken(last) === 'EXIT'));
      if (isClose) {
        const fullArgs = session.activeCommand.args;
        session.activeCommand = null;
        db.setSysvar('CMDACTIVE', 0);
        return executeNativeCommand(session, [makeStr('_.PEDIT'), ...fullArgs], isCmdf);
      }
      return isCmdf ? T_SYM : NIL;
    }
    if (session.activeCommand.name === 'DIM') {
      const firstSub = resolvedArgs[0]?.tag === 'STR' ? normToken(resolvedArgs[0]) : '';
      if (!firstSub || firstSub === 'E' || firstSub === 'EXIT') {
        session.activeCommand = null;
        db.setSysvar('CMDACTIVE', 0);
        return isCmdf ? T_SYM : NIL;
      }
      const savedActive = session.activeCommand;
      session.activeCommand = null;
      try {
        await executeNativeCommand(session, [makeStr('_.DIM1'), ...resolvedArgs], isCmdf);
      } finally {
        const hasExit = resolvedArgs.some(a => a?.tag === 'STR' && (normToken(a) === 'E' || normToken(a) === 'EXIT'));
        if (!hasExit) {
          session.activeCommand = savedActive;
          db.setSysvar('CMDACTIVE', 1);
        } else {
          session.activeCommand = null;
          db.setSysvar('CMDACTIVE', 0);
        }
      }
      return isCmdf ? T_SYM : NIL;
    }
    if (session.activeCommand.name === 'DRAWORDER') {
      session.activeCommand.args.push(...resolvedArgs);
      const aAll = session.activeCommand.args;
      const eIdx = aAll.findIndex(isEmptyStr);
      let isClose = false;
      if (eIdx >= 0 && eIdx + 1 < aAll.length) {
        const opt = normToken(aAll[eIdx + 1]);
        if (opt === 'F' || opt === 'FRONT' || opt === 'B' || opt === 'BACK') isClose = true;
        else if ((opt === 'A' || opt === 'ABOVE' || opt === 'U' || opt === 'UNDER') && aAll.slice(eIdx + 2).some(isEmptyStr)) isClose = true;
      }
      if (isClose) {
        const fullArgs = session.activeCommand.args;
        session.activeCommand = null;
        db.setSysvar('CMDACTIVE', 0);
        return executeNativeCommand(session, [makeStr('_.DRAWORDER'), ...fullArgs], isCmdf);
      }
      return isCmdf ? T_SYM : NIL;
    }
    if (session.activeCommand.name === '-HATCH') {
      session.activeCommand.args.push(...resolvedArgs);
      const aAll = session.activeCommand.args;
      const sIdx = aAll.findIndex(x => x?.tag === 'STR' && (normToken(x) === 'S' || normToken(x) === 'SELECT'));
      let isClose = false;
      if (sIdx >= 0) {
        const emptiesAfterS = aAll.slice(sIdx + 1).filter(isEmptyStr).length;
        isClose = emptiesAfterS >= 2;
      } else {
        const last = resolvedArgs[resolvedArgs.length - 1];
        isClose = isEmptyStr(last) && aAll.some(x => x?.tag === 'CONS' && isNum(x.car));
      }
      if (isClose) {
        const fullArgs = session.activeCommand.args;
        session.activeCommand = null;
        db.setSysvar('CMDACTIVE', 0);
        return executeNativeCommand(session, [makeStr('_.-HATCH'), ...fullArgs], isCmdf);
      }
      return isCmdf ? T_SYM : NIL;
    }
    if (session.activeCommand.name === '3DPOLY' || session.activeCommand.name === 'PLINE' || session.activeCommand.name === 'LINE' || session.activeCommand.name === 'SPLINE' || session.activeCommand.name === 'LEADER' || session.activeCommand.name === 'QLEADER' || session.activeCommand.name === 'MLINE' || session.activeCommand.name === 'RAY') {
      const cmdNm = session.activeCommand.name;
      session.activeCommand.args.push(...resolvedArgs);
      const last = resolvedArgs[resolvedArgs.length - 1];
      const allA = session.activeCommand.args;
      const trailingEmptyIsWidthEnd = cmdNm === 'PLINE' && isEmptyStr(last) && allA.length >= 3 &&
        allA[allA.length - 3]?.tag === 'STR' && ['W', 'WIDTH', 'H', 'HALFWIDTH'].includes(normToken(allA[allA.length - 3]));
      const isClose = (!trailingEmptyIsWidthEnd && (isEmptyStr(last) || isNil(last))) ||
        (last?.tag === 'STR' && (normToken(last) === 'C' || normToken(last) === 'CLOSE')) ||
        ((cmdNm === 'LEADER' || cmdNm === 'QLEADER') && resolvedArgs.some(isEmptyStr));
      if (isClose) {
        const fullArgs = session.activeCommand.args;
        session.activeCommand = null;
        db.setSysvar('CMDACTIVE', 0);
        return executeNativeCommand(session, [makeStr(`_.${cmdNm}`), ...fullArgs], isCmdf);
      }
      return isCmdf ? T_SYM : NIL;
    }
    if (session.activeCommand.name === 'TRIM' || session.activeCommand.name === 'EXTEND') {
      const cmdNm = session.activeCommand.name;
      // Standalone (command "") closes active TRIM/EXTEND cleanly
      if (resolvedArgs.length === 1 && isEmptyStr(resolvedArgs[0])) {
        const pending = session.activeCommand.args;
        const ranStep = !!session.activeCommand.ranStep;
        session.activeCommand = null;
        db.setSysvar('CMDACTIVE', 0);
        if (!ranStep && pending.length > 0) {
          return executeNativeCommand(session, [makeStr(`_.${cmdNm}`), ...pending, makeStr('')], isCmdf);
        }
        return isCmdf ? T_SYM : NIL;
      }
      // If cutting/boundary edges were already terminated ("" present in session.activeCommand.args)
      // and this call passes a Fence sub-option ("_F" pt1 pt2 ""), execute that fence step immediately
      // while keeping TRIM/EXTEND active until the caller sends the final (command "")!
      const edgesDone = session.activeCommand.args.some(isEmptyStr);
      const firstTok = normToken(resolvedArgs[0]);
      const isFenceCall = edgesDone && (firstTok === 'F' || firstTok === 'FENCE');
      if (isFenceCall) {
        const trailingEmpties = resolvedArgs.length >= 2 && isEmptyStr(resolvedArgs[resolvedArgs.length - 1]) && isEmptyStr(resolvedArgs[resolvedArgs.length - 2]);
        const cutArgs = session.activeCommand.args;
        const stepArgs = trailingEmpties ? resolvedArgs.slice(0, -1) : resolvedArgs;
        const saved = session.activeCommand;
        session.activeCommand = null;
        try {
          await executeNativeCommand(session, [makeStr(`_.${cmdNm}`), ...cutArgs, ...stepArgs, makeStr('')], isCmdf);
        } finally {
          if (trailingEmpties) {
            session.activeCommand = null;
            db.setSysvar('CMDACTIVE', 0);
          } else {
            saved.ranStep = true;
            session.activeCommand = saved;
            db.setSysvar('CMDACTIVE', 1);
          }
        }
        return isCmdf ? T_SYM : NIL;
      }
      session.activeCommand.args.push(...resolvedArgs);
      const empties = session.activeCommand.args.filter(isEmptyStr).length;
      if (empties >= 2) {
        const fullArgs = session.activeCommand.args;
        session.activeCommand = null;
        db.setSysvar('CMDACTIVE', 0);
        return executeNativeCommand(session, [makeStr(`_.${cmdNm}`), ...fullArgs], isCmdf);
      }
      return isCmdf ? T_SYM : NIL;
    }
    if (session.activeCommand.name === '-LAYER') {
      const LAYER_OPTS = new Set(['M', 'MAKE', 'N', 'NEW', 'S', 'SET', 'C', 'COLOR', 'L', 'LTYPE', 'LT', 'ON', 'OFF', 'OF', 'F', 'FREEZE', 'T', 'THAW', 'LO', 'LOCK', 'U', 'UNLOCK', 'P', 'PLOT', 'LW', 'LWEIGHT', 'D', 'DESCRIPTION', 'TR', 'TRANSPARENCY', 'R', 'RENAME', '?']);
      if (session.activeCommand.pendingOption) {
        const fullArgs = [...session.activeCommand.args, ...resolvedArgs];
        session.activeCommand = null;
        db.setSysvar('CMDACTIVE', 0);
        return executeNativeCommand(session, [makeStr('_.-LAYER'), ...fullArgs], isCmdf);
      }
      const firstTok = normToken(resolvedArgs[0]);
      if (resolvedArgs.length === 1 && isEmptyStr(resolvedArgs[0])) {
        const fullArgs = session.activeCommand.args;
        session.activeCommand = null;
        db.setSysvar('CMDACTIVE', 0);
        return fullArgs.length > 0 ? executeNativeCommand(session, [makeStr('_.-LAYER'), ...fullArgs, makeStr('')], isCmdf) : (isCmdf ? T_SYM : NIL);
      }
      if (LAYER_OPTS.has(firstTok)) {
        const ended = isEmptyStr(resolvedArgs[resolvedArgs.length - 1]);
        if (!ended && resolvedArgs.length === 1 && firstTok !== '?') {
          session.activeCommand.args.push(...resolvedArgs);
          session.activeCommand.pendingOption = true;
          db.setSysvar('CMDACTIVE', 1);
          return isCmdf ? T_SYM : NIL;
        }
        const fullArgs = [...session.activeCommand.args, ...resolvedArgs];
        session.activeCommand = null;
        db.setSysvar('CMDACTIVE', 0);
        await executeNativeCommand(session, [makeStr('_.-LAYER'), ...fullArgs, ...(ended ? [] : [makeStr('')])], isCmdf);
        if (!ended) {
          session.activeCommand = { name: '-LAYER', args: [] };
          db.setSysvar('CMDACTIVE', 1);
        }
        return isCmdf ? T_SYM : NIL;
      }
      // Non-layer command arrived without closing "": flush accumulated -LAYER options first, then run new command!
      const fullArgs = session.activeCommand.args;
      session.activeCommand = null;
      db.setSysvar('CMDACTIVE', 0);
      if (fullArgs.length > 0) {
        await executeNativeCommand(session, [makeStr('_.-LAYER'), ...fullArgs, makeStr('')], isCmdf);
      }
      return executeNativeCommand(session, resolvedArgs, isCmdf);
    }
    if (session.activeCommand.name === '-OSNAP') {
      session.activeCommand = null;
      db.setSysvar('CMDACTIVE', 0);
      return executeNativeCommand(session, [makeStr('_.-OSNAP'), ...resolvedArgs], isCmdf);
    }
    if (session.activeCommand.name === 'XLINE' || session.activeCommand.name === 'OFFSET' || session.activeCommand.name === 'REGION' || session.activeCommand.name === 'UNION' || session.activeCommand.name === 'INTERSECT') {
      const cmdNm = session.activeCommand.name;
      session.activeCommand.args.push(...resolvedArgs);
      if (isEmptyStr(resolvedArgs[resolvedArgs.length - 1])) {
        const fullArgs = session.activeCommand.args;
        session.activeCommand = null;
        db.setSysvar('CMDACTIVE', 0);
        return executeNativeCommand(session, [makeStr(`_.${cmdNm}`), ...fullArgs], isCmdf);
      }
      return isCmdf ? T_SYM : NIL;
    }
    if (session.activeCommand.name === 'SUBTRACT') {
      session.activeCommand.args.push(...resolvedArgs);
      const empties = session.activeCommand.args.filter(isEmptyStr).length;
      if (empties >= 2) {
        const fullArgs = session.activeCommand.args;
        session.activeCommand = null;
        db.setSysvar('CMDACTIVE', 0);
        return executeNativeCommand(session, [makeStr('_.SUBTRACT'), ...fullArgs], isCmdf);
      }
      return isCmdf ? T_SYM : NIL;
    }
    if (session.activeCommand.name === 'COPY') {
      const ac = session.activeCommand;
      const cIdx = { i: 0 };
      let closed = false;
      while (cIdx.i < resolvedArgs.length) {
        const a = resolvedArgs[cIdx.i];
        if (isEmptyStr(a)) { closed = true; cIdx.i++; break; }
        const pn = consumePointArg(db, resolvedArgs, cIdx);
        if (!pn) { cIdx.i++; continue; }
        for (const id of ac.ids) {
          db.cloneEntity(id, { dx: pn[0] - ac.basePt[0], dy: pn[1] - ac.basePt[1], dz: (pn[2] || 0) - (ac.basePt[2] || 0) });
        }
        if (ac.modeSingle) { closed = true; break; }
      }
      if (closed) {
        session.activeCommand = null;
        db.setSysvar('CMDACTIVE', 0);
      }
      return isCmdf ? T_SYM : NIL;
    }
    if (session.activeCommand.name === '-PLOT') {
      const ac = session.activeCommand;
      ac.args.push(...resolvedArgs);
      const hasOutFile = ac.args.some(a => a?.tag === 'STR' && /\.(pdf|plt|dwf|png|jpg|eps)$/i.test(a.value));
      const lastTok = normToken(resolvedArgs[resolvedArgs.length - 1]);
      if (hasOutFile || (ac.args.length >= 16 && (isEmptyStr(resolvedArgs[resolvedArgs.length - 1]) || lastTok === 'Y' || lastTok === 'YES' || lastTok === 'N' || lastTok === 'NO'))) {
        const fullArgs = ac.args;
        session.activeCommand = null;
        db.setSysvar('CMDACTIVE', 0);
        return executeNativeCommand(session, [makeStr('_.-PLOT'), ...fullArgs], isCmdf);
      }
      return isCmdf ? T_SYM : NIL;
    }
    if (session.activeCommand.name === '-LAYMRG' || session.activeCommand.name === '-LAYDEL') {
      const ac = session.activeCommand;
      const cmdNm = ac.name;
      ac.args.push(...resolvedArgs);
      const lastTok = normToken(resolvedArgs[resolvedArgs.length - 1]);
      const hasEmpty = ac.args.some(isEmptyStr);
      const done = hasEmpty && (lastTok === 'Y' || lastTok === 'YES' || lastTok === 'N' || lastTok === 'NO' || (resolvedArgs.length === 1 && isEmptyStr(resolvedArgs[0])));
      if (done) {
        const fullArgs = ac.args;
        session.activeCommand = null;
        db.setSysvar('CMDACTIVE', 0);
        return executeNativeCommand(session, [makeStr(`_.${cmdNm}`), ...fullArgs], isCmdf);
      }
      return isCmdf ? T_SYM : NIL;
    }
    if (session.activeCommand.name === '-SCALELISTEDIT') {
      const ac = session.activeCommand;
      const sIdx = { i: 0 };
      let closed = false;
      while (sIdx.i < resolvedArgs.length) {
        const tok = normToken(resolvedArgs[sIdx.i++]);
        if (!tok || tok === 'E' || tok === 'EXIT') { closed = true; break; }
        applyScaleListEditOp(db, tok, resolvedArgs, sIdx);
      }
      if (closed) {
        session.activeCommand = null;
        db.setSysvar('CMDACTIVE', 0);
      }
      return isCmdf ? T_SYM : NIL;
    }
    if (session.activeCommand.name === '-XREF_ATTACH') {
      const ac = session.activeCommand;
      const xIdx = { i: 0 };
      const insPt = consumePointArg(db, resolvedArgs, xIdx) || [0, 0, 0];
      let sx = 1, sy = 1, rot = 0;
      if (xIdx.i < resolvedArgs.length && isNum(resolvedArgs[xIdx.i])) sx = resolvedArgs[xIdx.i++].value;
      else if (xIdx.i < resolvedArgs.length && isEmptyStr(resolvedArgs[xIdx.i])) xIdx.i++;
      sy = sx;
      if (xIdx.i < resolvedArgs.length && isNum(resolvedArgs[xIdx.i])) sy = resolvedArgs[xIdx.i++].value;
      else if (xIdx.i < resolvedArgs.length && isEmptyStr(resolvedArgs[xIdx.i])) xIdx.i++;
      if (xIdx.i < resolvedArgs.length && isNum(resolvedArgs[xIdx.i])) rot = (resolvedArgs[xIdx.i++].value * Math.PI) / 180;
      attachOrLoadXrefBlock(session, db, ac.rawPath, { isOverlay: ac.isOverlay, insPt, sx, sy, rot, placeInsert: true });
      session.activeCommand = null;
      db.setSysvar('CMDACTIVE', 0);
      return isCmdf ? T_SYM : NIL;
    }
    if (session.activeCommand.name === 'COPYBASE') {
      const ac = session.activeCommand;
      const cIdx = { i: 0 };
      const ids = collectEntityIdsFromArgs(db, resolvedArgs, cIdx);
      db.clipboard = {
        basePoint: ac.basePt,
        entities: ids.map(id => {
          const e = db.getEntityById(id);
          return e && !e.deleted ? {
            id: e.id, handle: e.handle, dxf: cloneDxfPairs(e.dxf),
            xdata: e.xdata && e.xdata.size > 0 ? new Map([...e.xdata.entries()].map(([k, v]) => [k, JSON.parse(JSON.stringify(v))])) : undefined,
            regionData: e.regionData ? JSON.parse(JSON.stringify(e.regionData)) : undefined,
            tableData: e.tableData ? JSON.parse(JSON.stringify(e.tableData)) : undefined,
            mlProps: e.mlProps ? JSON.parse(JSON.stringify(e.mlProps)) : undefined
          } : null;
        }).filter(Boolean)
      };
      session.activeCommand = null;
      db.setSysvar('CMDACTIVE', 0);
      return isCmdf ? T_SYM : NIL;
    }
    if (session.activeCommand.name === 'SELECT') {
      const ac = session.activeCommand;
      const firstTok = normToken(resolvedArgs[0]);
      if (!ac.inPoly && (firstTok === 'WP' || firstTok === 'CP' || firstTok === 'F' || firstTok === 'FENCE')) {
        ac.inPoly = true;
        ac.args.push(...resolvedArgs);
        if (resolvedArgs.length > 1 && isEmptyStr(resolvedArgs[resolvedArgs.length - 1])) ac.inPoly = false;
        return isCmdf ? T_SYM : NIL;
      }
      ac.args.push(...resolvedArgs);
      if (isEmptyStr(resolvedArgs[resolvedArgs.length - 1])) {
        if (ac.inPoly) {
          ac.inPoly = false;
          return isCmdf ? T_SYM : NIL;
        }
        const fullArgs = ac.args;
        session.activeCommand = null;
        db.setSysvar('CMDACTIVE', 0);
        return executeNativeCommand(session, [makeStr('_.SELECT'), ...fullArgs], isCmdf);
      }
      return isCmdf ? T_SYM : NIL;
    }
    session.activeCommand = null;
    db.setSysvar('CMDACTIVE', 0);
  }

  if (resolvedArgs.length === 0) {
    db.setSysvar('CMDACTIVE', 0);
    return NIL;
  }

  const first = resolvedArgs[0];
  if ((isEmptyStr(first) || isNil(first)) && resolvedArgs.length === 1) {
    db.setSysvar('CMDACTIVE', 0);
    return isCmdf ? T_SYM : NIL;
  }

  const LOCALIZED_COMMAND_ALIASES = {
    // German AutoCAD localized 2D commands -> canonical English
    '-UMGRENZUNG': '-BOUNDARY', 'UMGRENZUNG': 'BOUNDARY', 'LINIE': 'LINE', 'KREIS': 'CIRCLE', 'BOGEN': 'ARC',
    'POLYLINIE': 'PLINE', 'RECHTECK': 'RECTANG', 'VERSCHIEBEN': 'MOVE', 'KOPIEREN': 'COPY', 'DREHEN': 'ROTATE',
    'SPIEGELN': 'MIRROR', 'SKALIEREN': 'SCALE', 'LÖSCHEN': 'ERASE', 'LOESCHEN': 'ERASE', 'STUTZEN': 'TRIM',
    'DEHNEN': 'EXTEND', 'VERSETZEN': 'OFFSET', 'SCHRAFFUR': 'HATCH', '-SCHRAFFUR': '-HATCH', 'EXPLODIEREN': 'EXPLODE',
    'URSPRUNG': 'EXPLODE', 'ABRUNDEN': 'FILLET', 'FASE': 'CHAMFER', 'VERBINDEN': 'JOIN',
    // Russian AutoCAD localized 2D commands -> canonical English
    'ОТРЕЗОК': 'LINE', 'КРУГ': 'CIRCLE', 'ДУГА': 'ARC', 'ПОЛИЛИНИЯ': 'PLINE', '3DПЛИНИЯ': '3DPOLY', '3ДПЛИНИЯ': '3DPOLY', '3DПЛ': '3DPOLY', 'ПРЯМОУГ': 'RECTANG',
    'ПЕРЕНЕСТИ': 'MOVE', 'КОПИРОВАТЬ': 'COPY', 'ПОВЕРНУТЬ': 'ROTATE', 'ЗЕРКАЛО': 'MIRROR', 'МАСШТАБ': 'SCALE',
    'СТЕРЕТЬ': 'ERASE', 'ОБРЕЗАТЬ': 'TRIM', 'УДЛИНИТЬ': 'EXTEND', 'СМЕСТИТЬ': 'OFFSET', 'ОБЛАСТЬ': 'REGION',
    'ОБЪЕДИНЕНИЕ': 'UNION', 'ВЫЧИТАНИЕ': 'SUBTRACT', 'ПЕРЕСЕЧЕНИЕ': 'INTERSECT', 'РАСЧЛЕНИТЬ': 'EXPLODE',
    'СОПРЯЖЕНИЕ': 'FILLET', 'ФАСКА': 'CHAMFER', 'ШТРИХ': 'HATCH', '-ШТРИХ': '-HATCH', 'КОНТУР': 'BOUNDARY', '-КОНТУР': '-BOUNDARY',
    // Spanish AutoCAD localized 2D commands -> canonical English
    'LINEA': 'LINE', 'CIRCULO': 'CIRCLE', 'ARCO': 'ARC', 'POL': 'PLINE', 'POLILINEA': 'PLINE',
    'DESPLAZA': 'MOVE', 'COPIA': 'COPY', 'GIRA': 'ROTATE', 'SIMETRIA': 'MIRROR', 'ESCALA': 'SCALE',
    'BORRA': 'ERASE', 'RECORTA': 'TRIM', 'ALARGA': 'EXTEND', 'DESFASE': 'OFFSET', 'DESCOMP': 'EXPLODE',
    'CONTORNO': 'BOUNDARY', '-CONTORNO': '-BOUNDARY', 'EMPALME': 'FILLET', 'CHAFLAN': 'CHAMFER', 'UNIR': 'JOIN',
    // French AutoCAD localized 2D commands -> canonical English
    'LIGNE': 'LINE', 'CERCLE': 'CIRCLE', 'POLYLIGN': 'PLINE', 'DEPLACER': 'MOVE', 'COPIER': 'COPY',
    'ROTATION': 'ROTATE', 'MIROIR': 'MIRROR', 'ECHELLE': 'SCALE', 'EFFACER': 'ERASE', 'AJUSTER': 'TRIM',
    'PROLONGER': 'EXTEND', 'DECALER': 'OFFSET', 'DECOMPOS': 'EXPLODE', 'CONTOUR': 'BOUNDARY', '-CONTOUR': '-BOUNDARY',
    'RACCORD': 'FILLET', 'CHANFREIN': 'CHAMFER', 'JOINDRE': 'JOIN', 'AIRE': 'AREA', 'ATTACHER': 'XATTACH', 'TEXTE': 'TEXT',
    'ПЛОЩАДЬ': 'AREA', 'FLAECHE': 'AREA', 'FLÄCHE': 'AREA',
    '-RECT': 'RECTANG', 'RECT': 'RECTANG', '-RECTANG': 'RECTANG', 'DIMLEADER': 'LEADER',
    'BE': 'BEDIT', 'FILEOPEN': 'OPEN'
  };
  const rawCmdName = normToken(first).replace(/^\++/, '');
  const cmdName = LOCALIZED_COMMAND_ALIASES[rawCmdName] || rawCmdName;
  const args = resolvedArgs.slice(1);
  const idx = { i: 0 };
  const CHAINABLE_NEXT_CMDS = new Set([
    'LINE', 'PLINE', '3DPOLY', 'CIRCLE', 'ARC', 'RECTANG', 'RECTANGLE', 'POLYGON', 'ELLIPSE', 'SPLINE', 'POINT', 'DONUT',
    'TEXT', 'DTEXT', 'MTEXT', '-MTEXT', 'LEADER', 'QLEADER', 'MLEADER', 'HATCH', '-HATCH', 'BHATCH', 'BOUNDARY', '-BOUNDARY',
    'ERASE', 'MOVE', 'COPY', 'ROTATE', 'SCALE', 'MIRROR', 'OFFSET', 'TRIM', 'EXTEND', 'FILLET', 'CHAMFER', 'BREAK', 'JOIN',
    'EXPLODE', 'PEDIT', 'CHPROP', 'CHANGE', 'ARRAY', '-ARRAY', 'DIVIDE', 'MEASURE', 'ALIGN', 'STRETCH', 'LENGTHEN', 'MATCHPROP',
    'LAYER', '-LAYER', 'LA', '-LA', 'UCS', 'ZOOM', 'PAN', 'REGEN', 'REGENALL', 'REDRAW', 'UNDO', 'U', 'VIEW', '-VIEW',
    'BLOCK', '-BLOCK', 'INSERT', '-INSERT', 'PURGE', '-PURGE', 'DRAWORDER', 'COLOR', '-COLOR', 'OSNAP', '-OSNAP', 'SETVAR',
    'QSAVE', 'AREA', 'DIST', 'REGION', 'UNION', 'SUBTRACT', 'INTERSECT'
  ]);
  const isChainableCmdArg = (a) => {
    if (a?.tag !== 'STR' || isEmptyStr(a)) return false;
    const raw = normToken(a).replace(/^\++/, '');
    const canon = LOCALIZED_COMMAND_ALIASES[raw] || raw;
    return CHAINABLE_NEXT_CMDS.has(canon);
  };
  const chainIfNextCmd = async () => {
    if (idx.i < args.length && !session.activeCommand && !session.pendingVplayer && isChainableCmdArg(args[idx.i])) {
      return executeNativeCommand(session, args.slice(idx.i), isCmdf);
    }
    return isCmdf ? T_SYM : NIL;
  };

  if (db.getSysvar('CMDECHO') !== 0) {
    session.print(`\nCommand: ${first.tag === 'STR' ? first.value : formatLisp(first)}`);
  }

  // Honor UNDEFINE / REDEFINE: non-dot-prefixed invocation of an undefined command routes to C:<cmd> if defined!
  const hasDotPrefix = first?.tag === 'STR' && /(?:^|\s)[_'"]*\.+/i.test(first.value);
  if (!hasDotPrefix && session.undefinedCommands?.has(cmdName)) {
    const customFn = session.evaluator.env.get(`C:${cmdName}`);
    if (customFn && !isNil(customFn)) {
      await session.evaluator.applyFn(customFn, [], `C:${cmdName}`);
      return isCmdf ? T_SYM : NIL;
    }
    throw new LispError(`Unknown command "${cmdName}".`);
  }

  // Detect split-call PEDIT / 3DPOLY / PLINE / LINE initiation (e.g. (command "_3dpoly") (command p1) ... (command ""))
  if (cmdName === 'PEDIT' && (args.length === 0 || (args.length === 1 && (args[0]?.tag === 'ENAME' || (args[0]?.tag === 'STR' && (normToken(args[0]) === 'M' || normToken(args[0]) === 'MULTIPLE')))))) {
    if (args[0]?.tag === 'ENAME') {
      const ent = db.getEntityById(args[0].id);
      if (ent && !ent.deleted && !db.isLayerLocked(getDxfValue(ent.dxf, 8))) {
        const t = getDxfValue(ent.dxf, 0);
        if (t === 'LINE' || t === 'ARC') {
          // Defer full conversion + join until closing ""
        }
      }
    }
    session.activeCommand = { name: 'PEDIT', args: [...args] };
    db.setSysvar('CMDACTIVE', 1);
    return isCmdf ? T_SYM : NIL;
  }
  if ((cmdName === 'REGION' || cmdName === 'UNION' || cmdName === 'INTERSECT' || cmdName === 'SUBTRACT') && args.length === 0) {
    session.activeCommand = { name: cmdName, args: [] };
    db.setSysvar('CMDACTIVE', 1);
    return isCmdf ? T_SYM : NIL;
  }
  if (cmdName === 'DIM' && args.length === 0) {
    session.activeCommand = { name: 'DIM', args: [] };
    db.setSysvar('CMDACTIVE', 1);
    return isCmdf ? T_SYM : NIL;
  }
  if (cmdName === 'DRAWORDER' && args.length === 0) {
    session.activeCommand = { name: 'DRAWORDER', args: [] };
    db.setSysvar('CMDACTIVE', 1);
    return isCmdf ? T_SYM : NIL;
  }
  if ((cmdName === 'HATCH' || cmdName === '-HATCH' || cmdName === 'BHATCH') && args.length === 0) {
    session.activeCommand = { name: '-HATCH', args: [] };
    db.setSysvar('CMDACTIVE', 1);
    return isCmdf ? T_SYM : NIL;
  }
  if ((cmdName === '3DPOLY' || cmdName === 'PLINE' || cmdName === 'LINE' || cmdName === 'SPLINE' || cmdName === 'LEADER' || cmdName === 'QLEADER' || cmdName === 'MLINE' || cmdName === 'RAY') && args.length === 0) {
    session.activeCommand = { name: cmdName, args: [] };
    db.setSysvar('CMDACTIVE', 1);
    return isCmdf ? T_SYM : NIL;
  }
  if ((cmdName === 'PLINE' || cmdName === '3DPOLY' || cmdName === 'LINE' || cmdName === 'SPLINE' || cmdName === 'MLINE') && args.length >= 1) {
    const lastArg = args[args.length - 1];
    const lastTok = normToken(lastArg);
    const trailingEmptyIsWidthEnd = cmdName === 'PLINE' && isEmptyStr(lastArg) && args.length >= 3 &&
      args[args.length - 3]?.tag === 'STR' && ['W', 'WIDTH', 'H', 'HALFWIDTH'].includes(normToken(args[args.length - 3]));
    const hasChainedFollowup = args.some((a, k) => k > 0 && isChainableCmdArg(a) && (isEmptyStr(args[k - 1]) || isNil(args[k - 1]) || ['C', 'CLOSE'].includes(normToken(args[k - 1]))));
    const hasCloseOrEnd = hasChainedFollowup || (!trailingEmptyIsWidthEnd && (isEmptyStr(lastArg) || isNil(lastArg))) || lastTok === 'C' || lastTok === 'CLOSE';
    const ptCount = args.filter(a => a?.tag === 'CONS' && isNum(a.car)).length;
    const endsWithPendingOpt = cmdName === 'PLINE' && (
      trailingEmptyIsWidthEnd ||
      (lastArg?.tag === 'STR' && ['A', 'ARC', 'L', 'LINE', 'W', 'WIDTH', 'H', 'HALFWIDTH', 'S', 'SECOND', 'R', 'RADIUS', 'D', 'DIRECTION', 'CE', 'CENTER'].includes(lastTok))
    );
    if (!hasCloseOrEnd && (cmdName === 'PLINE' || cmdName === '3DPOLY' || cmdName === 'MLINE' || ptCount < 2 || endsWithPendingOpt)) {
      session.activeCommand = { name: cmdName, args: [...args] };
      db.setSysvar('CMDACTIVE', 1);
      return isCmdf ? T_SYM : NIL;
    }
  }
  if ((cmdName === '-LAYMRG' || cmdName === 'LAYMRG' || cmdName === '-LAYDEL' || cmdName === 'LAYDEL') && args.length === 0) {
    session.activeCommand = { name: cmdName.startsWith('-') ? cmdName : `-${cmdName}`, args: [] };
    db.setSysvar('CMDACTIVE', 1);
    return isCmdf ? T_SYM : NIL;
  }
  if ((cmdName === 'TRIM' || cmdName === 'EXTEND') && (args.length === 0 || (args.length >= 2 && isEmptyStr(args[args.length - 1]) && args.filter(isEmptyStr).length === 1))) {
    session.activeCommand = { name: cmdName, args: [...args], ranStep: false };
    db.setSysvar('CMDACTIVE', 1);
    return isCmdf ? T_SYM : NIL;
  }
  if ((cmdName === 'LAYER' || cmdName === '-LAYER') && args.length === 0) {
    session.activeCommand = { name: '-LAYER', args: [] };
    db.setSysvar('CMDACTIVE', 1);
    return isCmdf ? T_SYM : NIL;
  }
  if (cmdName === 'XLINE' && (
    args.length === 0 ||
    (args.length === 1 && args[0]?.tag === 'STR' && ['H', 'HOR', 'V', 'VER', 'A', 'ANG', 'B', 'BISECT', 'O', 'OFFSET'].includes(normToken(args[0]))) ||
    (args.length === 2 && args[0]?.tag === 'STR' && ['A', 'ANG', 'O', 'OFFSET'].includes(normToken(args[0])) && !isEmptyStr(args[1])) ||
    (args.length === 1 && args[0]?.tag === 'CONS' && isNum(args[0].car))
  )) {
    session.activeCommand = { name: 'XLINE', args: [...args] };
    db.setSysvar('CMDACTIVE', 1);
    return isCmdf ? T_SYM : NIL;
  }
  if (cmdName === 'OFFSET' && args.length === 1 && (isNum(args[0]) || (args[0]?.tag === 'STR' && !isEmptyStr(args[0])))) {
    session.activeCommand = { name: 'OFFSET', args: [...args] };
    db.setSysvar('CMDACTIVE', 1);
    return isCmdf ? T_SYM : NIL;
  }
  if (cmdName === 'SELECT' && args.length === 0) {
    session.activeCommand = { name: 'SELECT', args: [], inPoly: false };
    db.setSysvar('CMDACTIVE', 1);
    return isCmdf ? T_SYM : NIL;
  }

  // ---- Dynamic Block Editor & EXPORTLAYOUT commands ----
  if (cmdName === 'BEDIT' || cmdName === '-BEDIT') {
    let bname = args[idx.i++]?.value;
    if (!bname && cmdName === 'BEDIT') {
      // Interactive BEDIT with no block name opens the first user block definition cleanly
      const userBlk = [...db.tables.BLOCK.values()].find(b => !b.isLayout && !b.isXref && !b.name.startsWith('*'));
      if (userBlk) bname = userBlk.name;
    }
    if (!bname) throw new LispError('BEDIT requires a block name');
    const res = db.enterBlockEditor(bname);
    if (!res) throw new LispError(`BEDIT: Block "${bname}" does not exist`);
    return isCmdf ? T_SYM : NIL;
  }

  if (cmdName === 'BPARAMETER') {
    if (!db.isInBlockEditor()) throw new LispError('BPARAMETER can only be run inside the Block Editor');
    const be = db.blockEditor;
    const graph = be.evalGraph;
    const kind = normToken(args[idx.i++]);

    const nextParamName = (prefix) => {
      let n = 1;
      while (graph.parameters.some(p => p.name.toUpperCase() === `${prefix}${n}`.toUpperCase())) n++;
      return `${prefix}${n}`;
    };

    if (kind === 'R' || kind === 'ROTATION') {
      const basePt = consumePointArg(db, args, idx) || [0, 0, 0];
      let gripPt = [basePt[0] + 5, basePt[1], 0];
      let radius = 5;
      if (idx.i < args.length && isNum(args[idx.i])) {
        radius = args[idx.i++].value;
        gripPt = [basePt[0] + radius, basePt[1], 0];
      } else {
        const gp = consumePointArg(db, args, idx);
        if (gp) { gripPt = gp; radius = dist2(basePt, gp) || 5; }
      }
      let defaultAngle = 0;
      if (idx.i < args.length && !isEmptyStr(args[idx.i])) {
        const a = args[idx.i++];
        if (isNum(a)) defaultAngle = (a.value * Math.PI) / 180;
        else if (a.tag === 'STR' && Number.isFinite(parseFloat(a.value))) defaultAngle = (parseFloat(a.value) * Math.PI) / 180;
      } else if (idx.i < args.length) { idx.i++; }
      const pName = nextParamName('Angle');
      const paramObj = {
        id: graph.parameters.length + 1,
        type: 'ROTATION',
        name: pName,
        basePoint: basePt,
        gripPoint: gripPt,
        radius,
        defaultAngle
      };
      graph.parameters.push(paramObj);
      db.addBlockEditorParamEntity('BLOCKROTATIONPARAMETER', paramObj, gripPt);
      db.modified = true;
      return isCmdf ? T_SYM : NIL;
    }

    if (kind === 'L' || kind === 'LINEAR') {
      const p1 = consumePointArg(db, args, idx) || [0, 0, 0];
      const p2 = consumePointArg(db, args, idx) || [p1[0] + 10, p1[1], 0];
      const labelPt = consumePointArg(db, args, idx) || [(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2, 0];
      const pName = nextParamName('Distance');
      const paramObj = {
        id: graph.parameters.length + 1,
        type: 'LINEAR',
        name: pName,
        p1,
        p2,
        baseDistance: dist2(p1, p2) || 1,
        labelPoint: labelPt,
        gripPoint: p2
      };
      graph.parameters.push(paramObj);
      db.addBlockEditorParamEntity('BLOCKLINEARPARAMETER', paramObj, p2);
      db.modified = true;
      return isCmdf ? T_SYM : NIL;
    }

    if (kind === 'F' || kind === 'FLIP') {
      const p1 = consumePointArg(db, args, idx) || [0, 0, 0];
      const p2 = consumePointArg(db, args, idx) || [p1[0], p1[1] + 10, 0];
      const labelPt = consumePointArg(db, args, idx) || p1;
      const pName = nextParamName('Flip state');
      const paramObj = {
        id: graph.parameters.length + 1,
        type: 'FLIP',
        name: pName,
        p1,
        p2,
        gripPoint: labelPt,
        baseStateName: 'Not Flipped',
        flippedStateName: 'Flipped'
      };
      graph.parameters.push(paramObj);
      db.addBlockEditorParamEntity('BLOCKFLIPPARAMETER', paramObj, labelPt);
      db.modified = true;
      return isCmdf ? T_SYM : NIL;
    }

    if (kind === 'V' || kind === 'VISIBILITY') {
      const gripPt = consumePointArg(db, args, idx) || [0, 0, 0];
      const pName = nextParamName('Visibility');
      const geomHandles = db.getBlockEditorEntities()
        .filter(e => !e.isBlockParamEntity)
        .map(e => String(e.handle).toUpperCase());
      const paramObj = {
        id: graph.parameters.length + 1,
        type: 'VISIBILITY',
        name: pName,
        gripPoint: gripPt
      };
      graph.parameters = graph.parameters.filter(p => p.type !== 'VISIBILITY');
      graph.parameters.push(paramObj);
      graph.visibility = {
        paramName: pName,
        gripPoint: gripPt,
        currentState: 'VisibilityState0',
        states: [{ name: 'VisibilityState0', visibleHandles: geomHandles }]
      };
      db.addBlockEditorParamEntity('BLOCKVISIBILITYPARAMETER', paramObj, gripPt);
      db.modified = true;
      return isCmdf ? T_SYM : NIL;
    }

    throw new UnsupportedError(`BPARAMETER:${kind}`, `BPARAMETER option "${kind}" is not implemented`);
  }

  if (cmdName === 'BACTIONTOOL') {
    if (!db.isInBlockEditor()) throw new LispError('BACTIONTOOL can only be run inside the Block Editor');
    const be = db.blockEditor;
    const graph = be.evalGraph;
    const kind = normToken(args[idx.i++]);

    // Resolve target parameter from ENAME or pick point
    const resolveParam = (expectedType) => {
      if (idx.i >= args.length) return graph.parameters.find(p => p.type === expectedType) || null;
      const a = args[idx.i];
      if (a?.tag === 'ENAME') {
        idx.i++;
        return be.paramEntityMap.get(a.id) || graph.parameters.find(p => p.type === expectedType) || null;
      }
      if (a?.tag === 'CONS' && isNum(a.car)) {
        const pickPt = consumePointArg(db, args, idx);
        let best = null, bestD = Infinity;
        for (const p of graph.parameters) {
          if (expectedType && p.type !== expectedType) continue;
          const gp = p.gripPoint || p.basePoint || p.p1 || [0, 0, 0];
          const d = dist2(pickPt, gp);
          if (d < bestD) { bestD = d; best = p; }
        }
        return best || graph.parameters.find(p => p.type === expectedType) || null;
      }
      idx.i++;
      return graph.parameters.find(p => p.type === expectedType) || null;
    };

    const idsToHandles = (ids) => {
      const hs = [];
      for (const id of ids) {
        const e = db.getEntityById(id);
        if (e && !e.deleted && !e.isBlockParamEntity) hs.push(String(e.handle).toUpperCase());
      }
      return hs;
    };

    if (kind === 'R' || kind === 'ROTATE') {
      const param = resolveParam('ROTATION');
      const ids = collectEntityIdsFromArgs(db, args, idx);
      if (param) {
        graph.actions.push({
          id: graph.actions.length + 1,
          type: 'ROTATE',
          paramName: param.name,
          entityHandles: idsToHandles(ids)
        });
      }
      db.modified = true;
      return isCmdf ? T_SYM : NIL;
    }

    if (kind === 'F' || kind === 'FLIP') {
      const param = resolveParam('FLIP');
      const ids = collectEntityIdsFromArgs(db, args, idx);
      if (param) {
        graph.actions.push({
          id: graph.actions.length + 1,
          type: 'FLIP',
          paramName: param.name,
          entityHandles: idsToHandles(ids)
        });
      }
      db.modified = true;
      return isCmdf ? T_SYM : NIL;
    }

    if (kind === 'A' || kind === 'ARRAY') {
      const param = resolveParam('LINEAR');
      const ids = collectEntityIdsFromArgs(db, args, idx);
      let colOff = 1;
      if (idx.i < args.length) {
        const v = args[idx.i++];
        if (isNum(v)) colOff = v.value;
        else if (v?.tag === 'STR' && Number.isFinite(parseFloat(v.value))) colOff = parseFloat(v.value);
      }
      if (param) {
        graph.actions.push({
          id: graph.actions.length + 1,
          type: 'ARRAY',
          paramName: param.name,
          entityHandles: idsToHandles(ids),
          columnOffset: colOff
        });
      }
      db.modified = true;
      return isCmdf ? T_SYM : NIL;
    }

    if (kind === 'S' || kind === 'STRETCH') {
      const param = resolveParam('LINEAR');
      // Optional parameter point pick or "" default
      if (idx.i < args.length && (isEmptyStr(args[idx.i]) || args[idx.i]?.tag === 'STR')) {
        idx.i++;
      }
      const fc1 = consumePointArg(db, args, idx);
      const fc2 = consumePointArg(db, args, idx);
      const ids = collectEntityIdsFromArgs(db, args, idx);
      const stretchFrame = (fc1 && fc2) ? {
        min: [Math.min(fc1[0], fc2[0]), Math.min(fc1[1], fc2[1])],
        max: [Math.max(fc1[0], fc2[0]), Math.max(fc1[1], fc2[1])]
      } : null;
      if (param) {
        graph.actions.push({
          id: graph.actions.length + 1,
          type: 'STRETCH',
          paramName: param.name,
          entityHandles: idsToHandles(ids),
          stretchFrame
        });
      }
      db.modified = true;
      return isCmdf ? T_SYM : NIL;
    }

    if (kind === 'M' || kind === 'MOVE' || kind === 'SC' || kind === 'SCALE') {
      const param = resolveParam('LINEAR');
      if (idx.i < args.length && isEmptyStr(args[idx.i])) idx.i++;
      const ids = collectEntityIdsFromArgs(db, args, idx);
      if (param) {
        graph.actions.push({
          id: graph.actions.length + 1,
          type: kind.startsWith('M') ? 'MOVE' : 'SCALE',
          paramName: param.name,
          entityHandles: idsToHandles(ids)
        });
      }
      db.modified = true;
      return isCmdf ? T_SYM : NIL;
    }

    throw new UnsupportedError(`BACTIONTOOL:${kind}`, `BACTIONTOOL option "${kind}" is not implemented`);
  }

  if (cmdName === '-BVSTATE' || cmdName === 'BVSTATE') {
    if (!db.isInBlockEditor()) throw new LispError('-BVSTATE can only be run inside the Block Editor');
    const vis = db.blockEditor.evalGraph.visibility;
    if (!vis) throw new LispError('-BVSTATE: No visibility parameter in block');
    const sub = normToken(args[idx.i++]);
    if (sub === 'N' || sub === 'NEW') {
      const stateName = args[idx.i++]?.value || `State${vis.states.length}`;
      const mode = idx.i < args.length ? normToken(args[idx.i++]) : 'C';
      let visibleHandles = [];
      if (mode === 'H' || mode === 'HIDE') {
        visibleHandles = [];
      } else if (mode === 'S' || mode === 'SHOW') {
        visibleHandles = db.getBlockEditorEntities().filter(e => !e.isBlockParamEntity).map(e => String(e.handle).toUpperCase());
      } else {
        const cur = vis.states.find(s => s.name.toUpperCase() === String(vis.currentState || '').toUpperCase());
        visibleHandles = cur ? [...cur.visibleHandles] : [];
      }
      const existing = vis.states.find(s => s.name.toUpperCase() === stateName.toUpperCase());
      if (existing) existing.visibleHandles = visibleHandles;
      else vis.states.push({ name: stateName, visibleHandles });
      vis.currentState = stateName;
    } else if (sub === 'S' || sub === 'SET') {
      const stateName = args[idx.i++]?.value || '';
      const found = vis.states.find(s => s.name.toUpperCase() === stateName.toUpperCase());
      if (found) vis.currentState = found.name;
    } else if (sub === 'R' || sub === 'RENAME') {
      const oldName = args[idx.i++]?.value || '';
      const newName = args[idx.i++]?.value || '';
      const found = vis.states.find(s => s.name.toUpperCase() === oldName.toUpperCase());
      if (found && newName) {
        if (vis.currentState?.toUpperCase() === found.name.toUpperCase()) vis.currentState = newName;
        found.name = newName;
      }
    } else if (sub === 'D' || sub === 'DELETE') {
      const stateName = args[idx.i++]?.value || '';
      vis.states = vis.states.filter(s => s.name.toUpperCase() !== stateName.toUpperCase());
      if (vis.currentState?.toUpperCase() === stateName.toUpperCase()) {
        vis.currentState = vis.states[0]?.name || null;
      }
    }
    db.modified = true;
    return isCmdf ? T_SYM : NIL;
  }

  if (cmdName === 'BVSHOW' || cmdName === 'BVHIDE') {
    if (!db.isInBlockEditor()) throw new LispError(`${cmdName} can only be run inside the Block Editor`);
    const vis = db.blockEditor.evalGraph.visibility;
    if (!vis) return isCmdf ? T_SYM : NIL;
    const ids = collectEntityIdsFromArgs(db, args, idx);
    const scope = idx.i < args.length ? normToken(args[idx.i++]) : 'C';
    const handles = ids.map(id => db.getEntityById(id)).filter(e => e && !e.deleted && !e.isBlockParamEntity).map(e => String(e.handle).toUpperCase());
    const targetStates = (scope === 'A' || scope === 'ALL')
      ? vis.states
      : vis.states.filter(s => s.name.toUpperCase() === String(vis.currentState || '').toUpperCase());
    for (const st of targetStates) {
      const set = new Set(st.visibleHandles.map(h => String(h).toUpperCase()));
      for (const h of handles) {
        if (cmdName === 'BVSHOW') set.add(h);
        else set.delete(h);
      }
      st.visibleHandles = [...set];
    }
    db.modified = true;
    return isCmdf ? T_SYM : NIL;
  }

  if (cmdName === 'BSAVE' || cmdName === 'BSAVEAS') {
    if (!db.isInBlockEditor()) throw new LispError('BSAVE can only be run inside the Block Editor');
    const optName = (idx.i < args.length && args[idx.i]?.tag === 'STR' && !isEmptyStr(args[idx.i])) ? args[idx.i++].value : null;
    db.saveBlockEditor(optName);
    return isCmdf ? T_SYM : NIL;
  }

  if (cmdName === 'BCLOSE') {
    if (!db.isInBlockEditor()) return isCmdf ? T_SYM : NIL;
    const opt = idx.i < args.length ? normToken(args[idx.i++]) : '';
    const discard = opt === 'D' || opt === 'DISCARD';
    if (opt === 'S' || opt === 'SAVE') db.saveBlockEditor();
    db.closeBlockEditor(discard);
    return isCmdf ? T_SYM : NIL;
  }

  if (cmdName === 'EXPORTLAYOUT') {
    const outPath = args[idx.i++]?.value;
    if (!outPath) throw new LispError('EXPORTLAYOUT requires an output DWG path');
    executeExportLayout(session, db, outPath);
    return isCmdf ? T_SYM : NIL;
  }

  switch (cmdName) {
    case '': {
      db.setSysvar('CMDACTIVE', 0);
      return isCmdf ? T_SYM : NIL;
    }

    case 'UNDO': {
      const a0 = args[idx.i++];
      const sub = normToken(a0);
      if (sub === 'G' || sub === 'GR' || sub === 'GRO' || sub === 'GROU' || sub === 'GROUP' || sub === 'BE' || sub === 'BEG' || sub === 'BEGI' || sub === 'BEGIN') {
        db.beginUndoGroup();
      } else if (sub === 'E' || sub === 'EN' || sub === 'END') {
        db.endUndoGroup();
      } else if (sub === 'M' || sub === 'MA' || sub === 'MAR' || sub === 'MARK') {
        db.markUndo();
      } else if (sub === 'B' || sub === 'BA' || sub === 'BAC' || sub === 'BACK') {
        db.undoToMark();
      } else if (sub === 'A' || sub === 'AU' || sub === 'AUT' || sub === 'AUTO' || sub === 'C' || sub === 'CO' || sub === 'CON' || sub === 'CONT' || sub === 'CONTR' || sub === 'CONTRO' || sub === 'CONTROL') {
        // Consume sub-option (e.g. "ON"/"OFF"/"All"/"None"/"One") if present and not a chained command
        if (idx.i < args.length && !isChainableCmdArg(args[idx.i])) idx.i++;
      } else if (isNum(a0) || /^\d+$/.test(sub)) {
        const cnt = Math.max(1, Math.trunc(isNum(a0) ? a0.value : parseInt(sub, 10)));
        for (let k = 0; k < cnt; k++) db.undoLast();
      }
      return chainIfNextCmd();
    }

    case 'ZOOM': {
      const opt = args.length > 0 ? normToken(args[0]) : 'E';
      const pushPrev = () => {
        (db._zoomHistory ||= []).push({
          ctr: [...(db.getSysvar('VIEWCTR') || [0, 0, 0])],
          size: Number(db.getSysvar('VIEWSIZE') || 100)
        });
        if (db._zoomHistory.length > 32) db._zoomHistory.shift();
      };
      if (opt === 'P' || opt === 'PREVIOUS') {
        const prev = db._zoomHistory?.pop();
        if (prev) {
          db.setSysvar('VIEWCTR', prev.ctr);
          db.setSysvar('VIEWSIZE', prev.size);
        }
        return isCmdf ? T_SYM : NIL;
      }
      if (opt === 'W' || opt === 'WINDOW') {
        pushPrev();
        const p1 = consumePointArg(db, args, { i: 1 });
        const p2 = consumePointArg(db, args, { i: 2 });
        if (p1 && p2) {
          const ucs = db.getUcs();
          const u1 = wcsToUcs(p1, ucs);
          const u2 = wcsToUcs(p2, ucs);
          db.setSysvar('VIEWCTR', [(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2, 0]);
          db.setSysvar('VIEWSIZE', Math.max(1.0, Math.abs(u2[1] - u1[1])));
        }
      } else if (opt === 'E' || opt === 'EXTENTS' || opt === 'A' || opt === 'ALL') {
        pushPrev();
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const e of db.getTopLevelEntities()) {
          const bb = entityBoundingBox(e, db);
          if (!bb) continue;
          if (bb.min[0] < minX) minX = bb.min[0];
          if (bb.min[1] < minY) minY = bb.min[1];
          if (bb.max[0] > maxX) maxX = bb.max[0];
          if (bb.max[1] > maxY) maxY = bb.max[1];
        }
        if (Number.isFinite(minX)) {
          db.setSysvar('EXTMIN', [minX, minY, 0]);
          db.setSysvar('EXTMAX', [maxX, maxY, 0]);
          db.setSysvar('VIEWCTR', [(minX + maxX) / 2, (minY + maxY) / 2, 0]);
          db.setSysvar('VIEWSIZE', Math.max(1.0, maxY - minY));
        }
      } else if (opt === 'O' || opt === 'OBJECT') {
        pushPrev();
        const ids = collectEntityIdsFromArgs(db, args, { i: 1 });
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const id of ids) {
          const e = db.getEntityById(id);
          const bb = e ? entityBoundingBox(e, db) : null;
          if (!bb) continue;
          if (bb.min[0] < minX) minX = bb.min[0];
          if (bb.min[1] < minY) minY = bb.min[1];
          if (bb.max[0] > maxX) maxX = bb.max[0];
          if (bb.max[1] > maxY) maxY = bb.max[1];
        }
        if (Number.isFinite(minX)) {
          db.setSysvar('VIEWCTR', [(minX + maxX) / 2, (minY + maxY) / 2, 0]);
          db.setSysvar('VIEWSIZE', Math.max(1.0, maxY - minY));
        }
      } else if (opt === 'C' || opt === 'CENTER') {
        pushPrev();
        const ctr = consumePointArg(db, args, { i: 1 });
        const ht = args[2] && isNum(args[2]) ? args[2].value : null;
        if (ctr) db.setSysvar('VIEWCTR', [ctr[0], ctr[1], ctr[2] || 0]);
        if (ht && ht > 0) db.setSysvar('VIEWSIZE', ht);
      } else if (opt === 'S' || opt === 'SCALE' || /^(?:\d+(?:\.\d+)?|\.\d+)(?:\s*\/\s*(?:\d+(?:\.\d+)?|\.\d+))?(?:XP|X)?$/i.test(opt)) {
        pushPrev();
        const raw = (opt === 'S' || opt === 'SCALE') ? args[1] : args[0];
        const curSize = Number(db.getSysvar('VIEWSIZE') || 100);
        if (isNum(raw) && raw.value > 0) {
          db.setSysvar('VIEWSIZE', curSize / raw.value);
        } else if (raw?.tag === 'STR') {
          const m = raw.value.trim().match(/^(\d+(?:\.\d+)?|\.\d+)(?:\s*\/\s*(\d+(?:\.\d+)?|\.\d+))?\s*(XP|X)?$/i);
          if (m) {
            const f = m[2] ? (parseFloat(m[1]) / parseFloat(m[2])) : parseFloat(m[1]);
            if (Number.isFinite(f) && f > 0) db.setSysvar('VIEWSIZE', curSize / f);
          }
        }
      }
      return isCmdf ? T_SYM : NIL;
    }
    case 'REGEN':
    case 'REGENALL': {
      return chainIfNextCmd();
    }

    case 'DIMREGEN': {
      for (const e of db.getTopLevelEntities()) {
        if (e.deleted || getDxfValue(e.dxf, 0) !== 'DIMENSION') continue;
        const flags = getDxfValue(e.dxf, 70) || 0;
        const dt = flags & 7;
        if (dt === 3 || dt === 4) {
          const p10 = getDxfValue(e.dxf, 10), p15 = getDxfValue(e.dxf, 15);
          if (p10 && p15) setDxfPair(e.dxf, 42, dist3(p10, p15));
        } else if (dt === 1) {
          const p13 = getDxfValue(e.dxf, 13), p14 = getDxfValue(e.dxf, 14);
          if (p13 && p14) setDxfPair(e.dxf, 42, dist3(p13, p14));
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'TOOLPALETTES':
    case 'TOOLPALETTESCLOSE':
    case 'PROPERTIES':
    case 'PROPERTIESCLOSE':
    case 'ADCENTER':
    case 'DESIGNCENTER':
    case 'ADCCLOSE':
    case 'CLEANSCREENON':
    case 'CLEANSCREENOFF':
    case 'RIBBON':
    case 'RIBBONCLOSE':
    case 'COMMANDLINE':
    case 'COMMANDLINEHIDE':
    case 'LAYERCLOSE':
    case 'EXTERNALREFERENCESCLOSE':
    case 'SHEETSETHIDE':
    case 'QUICKPROPERTIES': {
      const uiMap = {
        TOOLPALETTES: ['TPSTATE', 1], TOOLPALETTESCLOSE: ['TPSTATE', 0],
        PROPERTIES: ['OPMSTATE', 1], PROPERTIESCLOSE: ['OPMSTATE', 0],
        ADCENTER: ['ADCSTATE', 1], DESIGNCENTER: ['ADCSTATE', 1], ADCCLOSE: ['ADCSTATE', 0],
        CLEANSCREENON: ['CLEANSCREENSTATE', 1], CLEANSCREENOFF: ['CLEANSCREENSTATE', 0],
        RIBBON: ['RIBBONSTATE', 1], RIBBONCLOSE: ['RIBBONSTATE', 0],
        COMMANDLINE: ['CLISTATE', 1], COMMANDLINEHIDE: ['CLISTATE', 0],
        LAYERCLOSE: ['LAYERDLGMODE', 0], EXTERNALREFERENCESCLOSE: ['ERSTATE', 0],
        SHEETSETHIDE: ['SSMSTATE', 0], QUICKPROPERTIES: ['QPMODE', 1]
      };
      const [sv, val] = uiMap[cmdName];
      db.setSysvar(sv, val);
      if (args.length > 0 && args[0]?.tag === 'STR' && !isEmptyStr(args[0])) {
        return executeNativeCommand(session, args, isCmdf);
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'QSAVE': {
      session.saveDrawingToVfs(db);
      return isCmdf ? T_SYM : NIL;
    }

    case 'COPY': {
      const ids = collectEntityIdsFromArgs(db, args, idx);
      let modeSingle = false;
      while (idx.i < args.length && args[idx.i]?.tag === 'STR') {
        const t = normToken(args[idx.i]);
        if (t === 'O' || t === 'MODE') {
          idx.i++;
          const m = normToken(args[idx.i++]);
          modeSingle = m === 'S' || m === 'SINGLE';
        } else if (t === 'M' || t === 'MULTIPLE') {
          idx.i++;
          modeSingle = false;
        } else if (t === 'D' || t === 'DISPLACEMENT') {
          idx.i++;
          const disp = consumePointArg(db, args, idx) || [0, 0, 0];
          for (const id of ids) db.cloneEntity(id, { dx: disp[0], dy: disp[1], dz: disp[2] || 0 });
          return isCmdf ? T_SYM : NIL;
        } else {
          break;
        }
      }
      const p1 = consumePointArg(db, args, idx) || [0, 0, 0];
      // AutoCAD COPY Array option: basePt -> _A -> count -> [_F Fit] -> secondPt
      if (idx.i < args.length && args[idx.i]?.tag === 'STR' && (normToken(args[idx.i]) === 'A' || normToken(args[idx.i]) === 'ARRAY')) {
        idx.i++;
        const cnt = Math.max(2, isNum(args[idx.i]) ? Math.trunc(args[idx.i++].value) : parseInt(args[idx.i++]?.value || '2', 10) || 2);
        let fitMode = false;
        if (idx.i < args.length && args[idx.i]?.tag === 'STR' && (normToken(args[idx.i]) === 'F' || normToken(args[idx.i]) === 'FIT')) {
          fitMode = true;
          idx.i++;
        }
        const p2 = consumePointArg(db, args, idx) || p1;
        const stepX = fitMode ? (p2[0] - p1[0]) / (cnt - 1) : (p2[0] - p1[0]);
        const stepY = fitMode ? (p2[1] - p1[1]) / (cnt - 1) : (p2[1] - p1[1]);
        const stepZ = fitMode ? ((p2[2] || 0) - (p1[2] || 0)) / (cnt - 1) : ((p2[2] || 0) - (p1[2] || 0));
        for (let k = 1; k < cnt; k++) {
          for (const id of ids) db.cloneEntity(id, { dx: stepX * k, dy: stepY * k, dz: stepZ * k });
        }
        return isCmdf ? T_SYM : NIL;
      }
      // AutoCAD implicit Displacement: (command "_.COPY" ss "" '(dx dy dz) "")
      if (idx.i < args.length && isEmptyStr(args[idx.i])) {
        idx.i++;
        for (const id of ids) db.cloneEntity(id, { dx: p1[0], dy: p1[1], dz: p1[2] || 0 });
        return isCmdf ? T_SYM : NIL;
      }
      // Split-call COPY (e.g. (command "copy" ss "" "m" "non" p1) followed by (command "non" p2) ... (command))
      if (idx.i >= args.length && ids.length > 0) {
        session.activeCommand = { name: 'COPY', ids, basePt: p1, modeSingle };
        db.setSysvar('CMDACTIVE', 1);
        return isCmdf ? T_SYM : NIL;
      }
      let p2 = consumePointArg(db, args, idx);
      if (!p2) p2 = [0, 0, 0];
      const dx = p2[0] - p1[0], dy = p2[1] - p1[1], dz = (p2[2] || 0) - (p1[2] || 0);
      for (const id of ids) {
        db.cloneEntity(id, { dx, dy, dz });
      }
      // Handle multiple destinations if not single mode
      if (!modeSingle) {
        while (idx.i < args.length && !isEmptyStr(args[idx.i])) {
          const pn = consumePointArg(db, args, idx);
          if (!pn) break;
          for (const id of ids) {
            db.cloneEntity(id, { dx: pn[0] - p1[0], dy: pn[1] - p1[1], dz: (pn[2] || 0) - (p1[2] || 0) });
          }
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'COPYBASE': {
      const basePt = consumePointArg(db, args, idx) || [0, 0, 0];
      if (idx.i >= args.length) {
        session.activeCommand = { name: 'COPYBASE', basePt };
        db.setSysvar('CMDACTIVE', 1);
        return isCmdf ? T_SYM : NIL;
      }
      const ids = collectEntityIdsFromArgs(db, args, idx);
      db.clipboard = {
        basePoint: basePt,
        entities: ids.map(id => {
          const e = db.getEntityById(id);
          return e && !e.deleted ? {
            id: e.id, handle: e.handle, dxf: cloneDxfPairs(e.dxf),
            xdata: e.xdata && e.xdata.size > 0 ? new Map([...e.xdata.entries()].map(([k, v]) => [k, JSON.parse(JSON.stringify(v))])) : undefined,
            regionData: e.regionData ? JSON.parse(JSON.stringify(e.regionData)) : undefined,
            tableData: e.tableData ? JSON.parse(JSON.stringify(e.tableData)) : undefined,
            mlProps: e.mlProps ? JSON.parse(JSON.stringify(e.mlProps)) : undefined
          } : null;
        }).filter(Boolean)
      };
      return isCmdf ? T_SYM : NIL;
    }

    case 'CUTBASE': {
      const basePt = consumePointArg(db, args, idx) || [0, 0, 0];
      const ids = collectEntityIdsFromArgs(db, args, idx);
      const copied = [];
      for (const id of ids) {
        const e = db.getEntityById(id);
        if (!e || e.deleted) continue;
        copied.push({
          id: e.id, handle: e.handle, dxf: cloneDxfPairs(e.dxf),
          xdata: e.xdata && e.xdata.size > 0 ? new Map([...e.xdata.entries()].map(([k, v]) => [k, JSON.parse(JSON.stringify(v))])) : undefined,
          regionRings: e.regionRings ? e.regionRings.map(r => r.map(p => [...p])) : undefined,
          tableData: e.tableData ? JSON.parse(JSON.stringify(e.tableData)) : undefined,
          mlProps: e.mlProps ? JSON.parse(JSON.stringify(e.mlProps)) : undefined
        });
        if (!db.isLayerLocked(getDxfValue(e.dxf, 8))) db.entdel(e.id, false);
      }
      db.clipboard = { basePoint: basePt, entities: copied };
      return isCmdf ? T_SYM : NIL;
    }

    case 'QTEXT': {
      const opt = normToken(args[idx.i++]);
      if (opt === 'ON') db.setSysvar('QTEXTMODE', 1);
      else if (opt === 'OFF') db.setSysvar('QTEXTMODE', 0);
      return isCmdf ? T_SYM : NIL;
    }

    case '-VPOINT':
    case 'VPOINT': {
      if (idx.i < args.length && args[idx.i]?.tag === 'STR' && (normToken(args[idx.i]) === 'R' || normToken(args[idx.i]) === 'ROTATE')) {
        idx.i++;
        const az = (isNum(args[idx.i]) ? args[idx.i++].value : (args[idx.i]?.tag === 'STR' ? parseFloat(args[idx.i++].value) || 270 : 270)) * Math.PI / 180;
        const el = (isNum(args[idx.i]) ? args[idx.i++].value : (args[idx.i]?.tag === 'STR' ? parseFloat(args[idx.i++].value) || 90 : 90)) * Math.PI / 180;
        db.setSysvar('VIEWDIR', [Math.cos(el) * Math.cos(az), Math.cos(el) * Math.sin(az), Math.sin(el)]);
      } else {
        const pt = consumePointArg(db, args, idx);
        if (pt) db.setSysvar('VIEWDIR', [pt[0], pt[1], pt[2] || 0]);
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'OPEN': {
      const pathArg = args[idx.i++];
      const fpath = pathArg && pathArg.tag === 'STR' ? pathArg.value.trim() : '';
      if (fpath) {
        const found = session.vfs.findFile(fpath);
        if (found) {
          const rawBytes = session.vfs.readBytes(found);
          const newDb = rawBytes instanceof Uint8Array
            ? importDrawing(rawBytes, { name: found.split(/[\\/]/).pop() })
            : importDxf(session.vfs.readFile(found) || '', { name: found.split(/[\\/]/).pop() });
          session.documents.push(newDb);
          session.activeDocIndex = session.documents.length - 1;
          session.db = newDb;
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'LAYWALK': {
      const keep = new Set();
      while (idx.i < args.length && !isEmptyStr(args[idx.i])) {
        const a = args[idx.i++];
        if (a?.tag === 'STR' && a.value) keep.add(a.value.toUpperCase());
      }
      if (keep.size > 0) {
        for (const [k, lyr] of db.tables.LAYER.entries()) {
          const c = Math.abs(getDxfValue(lyr.dxf, 62) ?? 7) || 7;
          setDxfPair(lyr.dxf, 62, keep.has(k) ? c : -c);
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'MOVE': {
      const ids = collectEntityIdsFromArgs(db, args, idx);
      let dx = 0, dy = 0, dz = 0;
      if (idx.i < args.length && args[idx.i]?.tag === 'STR' && (normToken(args[idx.i]) === 'D' || normToken(args[idx.i]) === 'DISPLACEMENT')) {
        idx.i++;
        const disp = consumePointArg(db, args, idx) || [0, 0, 0];
        dx = disp[0]; dy = disp[1]; dz = disp[2] || 0;
      } else {
        const p1 = consumePointArg(db, args, idx) || [0, 0, 0];
        if (idx.i < args.length && isEmptyStr(args[idx.i])) {
          idx.i++;
          // AutoCAD implicit displacement: first point IS displacement when second point is Enter ""
          dx = p1[0]; dy = p1[1]; dz = p1[2] || 0;
        } else {
          const p2 = consumePointArg(db, args, idx) || p1;
          dx = p2[0] - p1[0]; dy = p2[1] - p1[1]; dz = (p2[2] || 0) - (p1[2] || 0);
        }
      }
      for (const id of ids) {
        const ent = db.getEntityById(id);
        if (!ent || ent.deleted || db.isLayerLocked(getDxfValue(ent.dxf, 8))) continue;
        db._translateDxfPairs(ent.dxf, dx, dy, dz);
        if (ent.subentities) {
          for (const sid of ent.subentities) {
            const sub = db.getEntityById(sid);
            if (sub && !sub.deleted) db._translateDxfPairs(sub.dxf, dx, dy, dz);
          }
        }
        db.modified = true;
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'ROTATE': {
      const ids = collectEntityIdsFromArgs(db, args, idx);
      const basePt = consumePointArg(db, args, idx) || [0, 0, 0];
      let angRad = 0;
      let copyMode = false;
      while (idx.i < args.length && args[idx.i]?.tag === 'STR' && (normToken(args[idx.i]) === 'C' || normToken(args[idx.i]) === 'COPY')) {
        copyMode = true;
        idx.i++;
      }
      if (idx.i < args.length) {
        const next = args[idx.i];
        if (next.tag === 'STR' && (normToken(next) === 'R' || normToken(next) === 'REFERENCE')) {
          idx.i++;
          const r1 = args[idx.i];
          let refAng = 0;
          if (isNum(r1)) { refAng = (r1.value * Math.PI) / 180; idx.i++; }
          else {
            const rp1 = consumePointArg(db, args, idx);
            const rp2 = consumePointArg(db, args, idx);
            if (rp1 && rp2) refAng = Math.atan2(rp2[1] - rp1[1], rp2[0] - rp1[0]);
          }
          let newAng = 0;
          if (idx.i < args.length && isNum(args[idx.i])) { newAng = (args[idx.i++].value * Math.PI) / 180; }
          else if (idx.i < args.length && args[idx.i].tag === 'STR' && normToken(args[idx.i]) === 'P') {
            idx.i++;
            const np1 = consumePointArg(db, args, idx);
            const np2 = consumePointArg(db, args, idx);
            if (np1 && np2) newAng = Math.atan2(np2[1] - np1[1], np2[0] - np1[0]);
          } else {
            const np = consumePointArg(db, args, idx);
            if (np) newAng = Math.atan2(np[1] - basePt[1], np[0] - basePt[0]);
          }
          angRad = newAng - refAng;
        } else if (isNum(next)) {
          angRad = (next.value * Math.PI) / 180;
        } else if (next.tag === 'STR' && Number.isFinite(parseFloat(next.value))) {
          angRad = (parseFloat(next.value) * Math.PI) / 180;
        }
      }
      for (const id of ids) {
        const ent = db.getEntityById(id);
        if (!ent || ent.deleted || db.isLayerLocked(getDxfValue(ent.dxf, 8))) continue;
        const target = copyMode ? db.cloneEntity(id) : ent;
        if (target) transformEntityRotate(db, target, basePt, angRad);
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'SCALE': {
      const ids = collectEntityIdsFromArgs(db, args, idx);
      const basePt = consumePointArg(db, args, idx) || [0, 0, 0];
      let factor = 1.0;
      let copyMode = false;
      while (idx.i < args.length && args[idx.i]?.tag === 'STR' && (normToken(args[idx.i]) === 'C' || normToken(args[idx.i]) === 'COPY')) {
        copyMode = true;
        idx.i++;
      }
      if (idx.i < args.length) {
        const next = args[idx.i];
        if (next.tag === 'STR' && (normToken(next) === 'R' || normToken(next) === 'REFERENCE')) {
          idx.i++;
          let refLen = 1.0;
          if (isNum(args[idx.i])) refLen = args[idx.i++].value;
          else {
            const rp1 = consumePointArg(db, args, idx);
            const rp2 = consumePointArg(db, args, idx);
            if (rp1 && rp2) refLen = dist3(rp1, rp2);
          }
          let newLen = refLen;
          if (idx.i < args.length && isNum(args[idx.i])) newLen = args[idx.i++].value;
          else if (idx.i < args.length && args[idx.i].tag === 'STR' && (normToken(args[idx.i]) === 'P' || normToken(args[idx.i]) === 'POINTS')) {
            idx.i++;
            const np1 = consumePointArg(db, args, idx);
            const np2 = consumePointArg(db, args, idx);
            if (np1 && np2) newLen = dist3(np1, np2);
          } else if (idx.i < args.length && args[idx.i].tag === 'CONS') {
            const np = consumePointArg(db, args, idx);
            if (np) newLen = dist3(basePt, np);
          } else if (idx.i < args.length && args[idx.i].tag === 'STR' && Number.isFinite(parseFloat(args[idx.i].value))) {
            newLen = parseFloat(args[idx.i++].value);
          }
          if (refLen > 1e-12) factor = newLen / refLen;
        } else if (isNum(next)) {
          factor = next.value;
        } else if (next.tag === 'STR' && Number.isFinite(parseFloat(next.value))) {
          factor = parseFloat(next.value);
        }
      }
      for (const id of ids) {
        const ent = db.getEntityById(id);
        if (!ent || ent.deleted || db.isLayerLocked(getDxfValue(ent.dxf, 8))) continue;
        const target = copyMode ? db.cloneEntity(id) : ent;
        if (target) transformEntityScale(db, target, basePt, factor);
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'DRAWORDER': {
      const ids = collectEntityIdsFromArgs(db, args, idx);
      const opt = idx.i < args.length ? normToken(args[idx.i++]) : 'FRONT';
      if (opt === 'F' || opt === 'FRONT') {
        for (const id of ids) {
          const e = db.getEntityById(id);
          if (e && !e.deleted) e.drawOrder = db.nextDrawOrder++;
        }
      } else if (opt === 'B' || opt === 'BACK') {
        const minOrder = db.entities.reduce((m, e) => Math.min(m, e.drawOrder), 0);
        let cur = minOrder - ids.length - 1;
        for (const id of ids) {
          const e = db.getEntityById(id);
          if (e && !e.deleted) e.drawOrder = cur++;
        }
      } else if (opt === 'A' || opt === 'ABOVE' || opt === 'U' || opt === 'UNDER') {
        const refIds = collectEntityIdsFromArgs(db, args, idx);
        const refEnt = refIds.length ? db.getEntityById(refIds[0]) : null;
        if (refEnt) {
          const delta = (opt === 'A' || opt === 'ABOVE') ? 0.5 : -0.5;
          for (const id of ids) {
            const e = db.getEntityById(id);
            if (e && !e.deleted) e.drawOrder = refEnt.drawOrder + delta;
          }
        }
      }
      if (ids.length > 0) {
        const spaceKind = (db.getSysvar('TILEMODE') ?? 1) !== 0 ? 'MODELSPACE' : 'PAPERSPACE';
        const extKey = `${spaceKind}:${session.activeDocIndex || 0}`;
        if (!db.tableExtDicts) db.tableExtDicts = new Map();
        let did = db.tableExtDicts.get(extKey);
        if (did === undefined || !db.dictionaries.has(did)) {
          did = db._createDictionary(`EXTDICT_${extKey}`);
          db.tableExtDicts.set(extKey, did);
        }
        const extDict = db.dictionaries.get(did);
        if (extDict && !extDict.entries.has('ACAD_SORTENTS')) {
          const sortRec = db.addEntity([[0, 'SORTENTSTABLE'], [1, 'ACAD_SORTENTS']], { inBlockDef: true });
          db._dictSet(did, 'ACAD_SORTENTS', sortRec.id);
        }
      }
      db.modified = true;
      return isCmdf ? T_SYM : NIL;
    }

    case 'CHPROP': {
      const ids = collectEntityIdsFromArgs(db, args, idx);
      while (idx.i < args.length && !isEmptyStr(args[idx.i])) {
        const prop = normToken(args[idx.i++]);
        if (idx.i >= args.length) break;
        const val = args[idx.i++];
        for (const id of ids) {
          const ent = db.getEntityById(id);
          if (!ent || ent.deleted || db.isLayerLocked(getDxfValue(ent.dxf, 8))) continue;
          if (prop === 'C' || prop === 'COLOR') {
            const s = val.tag === 'STR' ? val.value.toUpperCase() : String(val.value);
            const c = s === 'BYLAYER' ? 256 : s === 'BYBLOCK' ? 0 : parseInt(s, 10);
            if (Number.isFinite(c)) setDxfPair(ent.dxf, 62, c);
          } else if (prop === 'LA' || prop === 'LAYER') {
            const lyr = val.tag === 'STR' ? val.value : formatLisp(val, true);
            db.ensureLayer(lyr);
            setDxfPair(ent.dxf, 8, lyr);
          } else if (prop === 'LT' || prop === 'LTYPE') {
            setDxfPair(ent.dxf, 6, val.tag === 'STR' ? val.value : formatLisp(val, true));
          } else if (prop === 'S' || prop === 'LTSCALE') {
            const sc = isNum(val) ? val.value : parseFloat(val?.value);
            if (Number.isFinite(sc) && sc > 0) setDxfPair(ent.dxf, 48, sc);
          } else if (prop === 'LW' || prop === 'LWEIGHT') {
            let lw;
            if (isNum(val)) lw = val.value < 0 ? Math.trunc(val.value) : (val.value <= 2.5 ? Math.round(val.value * 100) : Math.round(val.value));
            else if (normToken(val) === 'BYLAYER') lw = -1;
            else if (normToken(val) === 'BYBLOCK') lw = -2;
            else if (normToken(val) === 'DEFAULT') lw = -3;
            else { const n = parseFloat(val?.value); lw = Number.isFinite(n) ? (n <= 2.5 ? Math.round(n * 100) : Math.round(n)) : -1; }
            setDxfPair(ent.dxf, 370, lw);
          } else if (prop === 'T' || prop === 'THICKNESS') {
            const th = isNum(val) ? val.value : parseFloat(val?.value);
            if (Number.isFinite(th)) setDxfPair(ent.dxf, 39, th);
          }
          db.modified = true;
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'BREAK': {
      let ent = null;
      let entselPickWcs = null;
      const a0 = args[idx.i++];
      if (a0?.tag === 'ENAME') ent = db.getEntityById(a0.id);
      else if (a0?.tag === 'CONS' && a0.car?.tag === 'ENAME') {
        ent = db.getEntityById(a0.car.id);
        if (a0.cdr?.tag === 'CONS' && a0.cdr.car?.tag === 'CONS') {
          try { entselPickWcs = ucsToWcs(pointToJs(a0.cdr.car), db.getUcs(), false); } catch { /* ignore */ }
        }
      }
      if (!ent || ent.deleted) return isCmdf ? T_SYM : NIL;
      // Optional "_First" keyword overrides the entsel pick point as p1
      let hasFirstKw = false;
      if (idx.i < args.length && args[idx.i]?.tag === 'STR' && (normToken(args[idx.i]) === 'F' || normToken(args[idx.i]) === 'FIRST')) {
        idx.i++;
        hasFirstKw = true;
      }
      const p1 = (!hasFirstKw && entselPickWcs) ? entselPickWcs : consumePointArg(db, args, idx);
      let p2 = p1;
      if (idx.i < args.length) {
        if (args[idx.i]?.tag === 'STR' && args[idx.i].value === '@') {
          idx.i++;
          p2 = p1;
        } else {
          const maybeP2 = consumePointArg(db, args, idx);
          if (maybeP2) p2 = maybeP2;
        }
      }
      if (p1) executeBreak(db, ent, p1, p2);
      return isCmdf ? T_SYM : NIL;
    }

    case 'J':
    case 'JOIN': {
      const ids = collectEntityIdsFromArgs(db, args, idx);
      executeJoin(db, ids, 1e-4, { mergeCollinearLines: true });
      return isCmdf ? T_SYM : NIL;
    }

    case 'PEDIT': {
      let ids = [];
      let multiple = false;
      if (idx.i < args.length && args[idx.i]?.tag === 'STR' && (normToken(args[idx.i]) === 'M' || normToken(args[idx.i]) === 'MULTIPLE')) {
        multiple = true;
        idx.i++;
        ids = collectEntityIdsFromArgs(db, args, idx);
      } else if (idx.i < args.length && args[idx.i]?.tag === 'ENAME') {
        ids = [args[idx.i++].id];
      } else if (idx.i < args.length && args[idx.i]?.tag === 'CONS' && args[idx.i].car?.tag === 'ENAME') {
        ids = [args[idx.i++].car.id];
      }
      // Check if any selected entity needs conversion from LINE/ARC to LWPOLYLINE
      const needsConvert = ids.some(id => {
        const e = db.getEntityById(id);
        const t = e && !e.deleted ? getDxfValue(e.dxf, 0) : '';
        return t === 'LINE' || t === 'ARC';
      });
      const peditAccept = Number(db.getSysvar('PEDITACCEPT') ?? 0) !== 0;
      // Optional "Y" or "" (Enter accepting default <Y>) convert lines/arcs prompt when PEDITACCEPT=0
      if (needsConvert && idx.i < args.length && args[idx.i]?.tag === 'STR') {
        const tok = normToken(args[idx.i]);
        if (tok === 'Y' || tok === 'YES' || (!peditAccept && isEmptyStr(args[idx.i]))) {
          idx.i++;
        }
      }
      // Convert any LINE / ARC in ids to LWPOLYLINE in-place (preserving entity ID/handle per AutoCAD PEDIT)
      const convertedIds = [];
      for (const id of ids) {
        const ent = db.getEntityById(id);
        if (!ent || ent.deleted || db.isLayerLocked(getDxfValue(ent.dxf, 8))) continue;
        const type = getDxfValue(ent.dxf, 0);
        if (type === 'LINE') {
          const p0 = getDxfValue(ent.dxf, 10), p1 = getDxfValue(ent.dxf, 11);
          const layer = getDxfValue(ent.dxf, 8) || '0';
          const extras = ent.dxf.filter(([c]) => [6, 48, 62, 370, 420, 430, 410, 67].includes(c));
          ent.dxf = [[0, 'LWPOLYLINE'], [5, ent.handle], [8, layer], ...extras, [70, 0], [90, 2], [10, [p0[0], p0[1]]], [10, [p1[0], p1[1]]]];
          db.modified = true;
          convertedIds.push(ent.id);
        } else if (type === 'ARC') {
          const c = getDxfValue(ent.dxf, 10), r = getDxfValue(ent.dxf, 40);
          const sa = getDxfValue(ent.dxf, 50), eaRaw = getDxfValue(ent.dxf, 51);
          const ea = eaRaw <= sa ? eaRaw + TWO_PI : eaRaw;
          const bulge = Math.tan((ea - sa) / 4);
          const layer = getDxfValue(ent.dxf, 8) || '0';
          const extras = ent.dxf.filter(([k]) => [6, 48, 62, 370, 420, 430, 410, 67].includes(k));
          ent.dxf = [
            [0, 'LWPOLYLINE'], [5, ent.handle], [8, layer], ...extras, [70, 0], [90, 2],
            [10, [c[0] + r * Math.cos(sa), c[1] + r * Math.sin(sa)]], [42, bulge],
            [10, [c[0] + r * Math.cos(ea), c[1] + r * Math.sin(ea)]]
          ];
          db.modified = true;
          convertedIds.push(ent.id);
        } else {
          convertedIds.push(id);
        }
      }
      while (idx.i < args.length && !isEmptyStr(args[idx.i])) {
        const op = normToken(args[idx.i++]);
        if (op === 'J' || op === 'JOIN') {
          let fuzz = 1e-4;
          if (!multiple) {
            const more = collectEntityIdsFromArgs(db, args, idx);
            convertedIds.push(...more);
          } else if (idx.i < args.length && isNum(args[idx.i])) {
            fuzz = args[idx.i++].value;
          } else if (idx.i < args.length && args[idx.i]?.tag === 'STR' && Number.isFinite(parseFloat(args[idx.i].value))) {
            fuzz = parseFloat(args[idx.i++].value);
          }
          executeJoin(db, convertedIds, fuzz);
        } else if (op === 'W' || op === 'WIDTH') {
          const w = idx.i < args.length ? (isNum(args[idx.i]) ? args[idx.i++].value : parseFloat(args[idx.i++]?.value || '0')) : 0;
          for (const id of convertedIds) {
            const e = db.getEntityById(id);
            if (e && !e.deleted) {
              if (getDxfValue(e.dxf, 0) === 'LWPOLYLINE') {
                e.dxf = e.dxf.filter(([c]) => c !== 40 && c !== 41);
              }
              setDxfPair(e.dxf, 43, w);
              db.modified = true;
            }
          }
        } else if (op === 'C' || op === 'CLOSE') {
          for (const id of convertedIds) {
            const e = db.getEntityById(id);
            if (e && !e.deleted) setDxfPair(e.dxf, 70, (getDxfValue(e.dxf, 70) || 0) | 1);
          }
        } else if (op === 'O' || op === 'OPEN') {
          for (const id of convertedIds) {
            const e = db.getEntityById(id);
            if (e && !e.deleted) setDxfPair(e.dxf, 70, (getDxfValue(e.dxf, 70) || 0) & ~1);
          }
        } else if (op === 'R' || op === 'REVERSE') {
          for (const id of convertedIds) {
            const e = db.getEntityById(id);
            if (!e || e.deleted || getDxfValue(e.dxf, 0) !== 'LWPOLYLINE') continue;
            const { verts, closed } = extractLwPolyVerts(e.dxf);
            if (verts.length < 2) continue;
            const n = verts.length;
            const header = e.dxf.filter(([c]) => c !== 10 && c !== 40 && c !== 41 && c !== 42);
            if (closed) {
              const order = [0];
              for (let k = n - 1; k >= 1; k--) order.push(k);
              for (let j = 0; j < n; j++) {
                const vi = order[j];
                const srcSegIdx = order[(j + 1) % n];
                const srcSeg = verts[srcSegIdx];
                header.push([10, [verts[vi].x, verts[vi].y]]);
                if (srcSeg.endWidth) header.push([40, srcSeg.endWidth]);
                if (srcSeg.startWidth) header.push([41, srcSeg.startWidth]);
                const b = -(srcSeg.bulge || 0);
                if (Math.abs(b) > 1e-12) header.push([42, b]);
              }
            } else {
              for (let j = 0; j < n; j++) {
                const origIdx = n - 1 - j;
                const srcSeg = j < n - 1 ? verts[origIdx - 1] : null;
                header.push([10, [verts[origIdx].x, verts[origIdx].y]]);
                if (srcSeg?.endWidth) header.push([40, srcSeg.endWidth]);
                if (srcSeg?.startWidth) header.push([41, srcSeg.startWidth]);
                const b = srcSeg ? -(srcSeg.bulge || 0) : 0;
                if (Math.abs(b) > 1e-12) header.push([42, b]);
              }
            }
            e.dxf = header;
            db.modified = true;
          }
        } else if (op === 'D' || op === 'DECURVE') {
          for (const id of convertedIds) {
            const e = db.getEntityById(id);
            if (!e || e.deleted || getDxfValue(e.dxf, 0) !== 'LWPOLYLINE') continue;
            e.dxf = e.dxf.filter(([c]) => c !== 42);
            db.modified = true;
          }
        } else if (op === 'L' || op === 'LTYPE') {
          const flTok = idx.i < args.length ? normToken(args[idx.i++]) : 'ON';
          const enable = flTok !== 'OFF';
          for (const id of convertedIds) {
            const e = db.getEntityById(id);
            if (!e || e.deleted) continue;
            const fl = getDxfValue(e.dxf, 70) || 0;
            setDxfPair(e.dxf, 70, enable ? (fl | 128) : (fl & ~128));
            db.modified = true;
          }
        } else if (op === 'X' || op === 'EXIT') {
          break;
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'EXPLODE': {
      const ids = collectEntityIdsFromArgs(db, args, idx);
      const allPieces = [];
      for (const id of ids) {
        const ent = db.getEntityById(id);
        if (!ent || ent.deleted || db.isLayerLocked(getDxfValue(ent.dxf, 8))) continue;
        const pieces = explodeEntityToDb(db, ent);
        if (pieces.length > 0) {
          db.entdel(ent.id, false);
          for (const p of pieces) allPieces.push(p.id);
        }
      }
      // Autodesk AutoCAD Reference: EXPLODE sets the Previous ("_P") selection set to the newly created exploded objects
      db.previousSelection = allPieces;
      return chainIfNextCmd();
    }

    case 'ERASE': {
      const ids = collectEntityIdsFromArgs(db, args, idx);
      const erased = [];
      for (const id of ids) {
        const e = db.getEntityById(id);
        if (e && !e.deleted && !db.isLayerLocked(getDxfValue(e.dxf, 8))) {
          db.entdel(id, false);
          erased.push(id);
        }
      }
      if (erased.length) db.lastErasedIds = erased;
      return chainIfNextCmd();
    }

    case 'OOPS': {
      if (db.lastErasedIds && db.lastErasedIds.length > 0) {
        for (const id of db.lastErasedIds) {
          const e = db.getEntityById(id);
          if (e && e.deleted) db.entdel(id, true);
        }
        db.lastErasedIds = [];
        db.modified = true;
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'UCS': {
      // Support direct 3-point UCS (command "_.UCS" org xpt ypt) used by BOXVIEW.lsp!
      if (args.length > 0 && args[0]?.tag === 'CONS') {
        const org = consumePointArg(db, args, idx) || [0, 0, 0];
        const px = consumePointArg(db, args, idx) || [org[0] + 1, org[1], org[2]];
        const py = consumePointArg(db, args, idx);
        const xdir = vNorm(vSub(px, org));
        const ydir = py ? vNorm(vSub(py, org)) : [-xdir[1], xdir[0], 0];
        db.setUcs(org, xdir, ydir);
        return isCmdf ? T_SYM : NIL;
      }
      const opt = args.length > 0 ? normToken(args[idx.i++]) : 'W';
      if (opt === 'W' || opt === 'WORLD' || opt === '' || opt === 'V' || opt === 'VIEW') {
        if (opt !== 'V' && opt !== 'VIEW') db.setUcs([0, 0, 0], [1, 0, 0], [0, 1, 0]);
      } else if (opt === 'O' || opt === 'ORIGIN') {
        const org = consumePointArg(db, args, idx) || [0, 0, 0];
        const cur = db.getUcs();
        db.setUcs(org, cur.xdir, cur.ydir);
      } else if (opt === '3' || opt === '3POINT') {
        const org = consumePointArg(db, args, idx) || [0, 0, 0];
        const px = consumePointArg(db, args, idx) || [org[0] + 1, org[1], org[2]];
        const py = consumePointArg(db, args, idx);
        const xdir = vNorm(vSub(px, org));
        const ydir = py ? vNorm(vSub(py, org)) : [-xdir[1], xdir[0], 0];
        db.setUcs(org, xdir, ydir);
      } else if (opt === 'Z') {
        const deg = idx.i < args.length ? (isNum(args[idx.i]) ? args[idx.i++].value : parseFloat(args[idx.i++]?.value || '0')) : 0;
        const rad = (deg * Math.PI) / 180;
        const cur = db.getUcs();
        const ca = Math.cos(rad), sa = Math.sin(rad);
        const nx = [cur.xdir[0] * ca - cur.xdir[1] * sa, cur.xdir[0] * sa + cur.xdir[1] * ca, 0];
        const ny = [-nx[1], nx[0], 0];
        db.setUcs(cur.org, nx, ny);
      } else if (opt === 'OB' || opt === 'OBJECT' || opt === 'E' || opt === 'ENTITY') {
        const eArg = args[idx.i++];
        const id = eArg?.tag === 'ENAME' ? eArg.id : (eArg?.tag === 'CONS' && eArg.car?.tag === 'ENAME' ? eArg.car.id : null);
        const ent = id ? db.getEntityById(id) : null;
        if (ent && !ent.deleted) {
          const et = getDxfValue(ent.dxf, 0);
          if (et === 'LINE') {
            const p0 = getDxfValue(ent.dxf, 10), p1 = getDxfValue(ent.dxf, 11);
            const xdir = vNorm(vSub(p1, p0));
            db.setUcs(p0, xdir, [-xdir[1], xdir[0], 0]);
          } else if (et === 'LWPOLYLINE') {
            const { verts, elevation } = extractLwPolyVerts(ent.dxf);
            if (verts.length >= 2) {
              const p0 = [verts[0].x, verts[0].y, elevation || 0];
              const p1 = [verts[1].x, verts[1].y, elevation || 0];
              const xdir = vNorm(vSub(p1, p0));
              db.setUcs(p0, xdir, [-xdir[1], xdir[0], 0]);
            }
          } else if (et === 'TEXT' || et === 'MTEXT' || et === 'INSERT') {
            const p0 = getDxfValue(ent.dxf, 10) || [0, 0, 0];
            const rot = getDxfValue(ent.dxf, 50) || 0;
            const xdir = [Math.cos(rot), Math.sin(rot), 0];
            db.setUcs(p0, xdir, [-xdir[1], xdir[0], 0]);
          } else if (et === 'ARC' || et === 'CIRCLE') {
            const c = getDxfValue(ent.dxf, 10) || [0, 0, 0];
            const sa = et === 'ARC' ? (getDxfValue(ent.dxf, 50) || 0) : 0;
            const xdir = [Math.cos(sa), Math.sin(sa), 0];
            db.setUcs(c, xdir, [-xdir[1], xdir[0], 0]);
          }
        }
      } else if (opt === 'S' || opt === 'SAVE') {
        const name = args[idx.i++]?.value || 'UNNAMED';
        const cur = db.getUcs();
        db.ensureUcsRecord(name, cur.org, cur.xdir, cur.ydir);
      } else if (opt === 'R' || opt === 'RESTORE') {
        const name = args[idx.i++]?.value || '';
        const rec = db.tables.UCS.get(name.toUpperCase());
        if (rec) db.setUcs(rec.org, rec.xdir, rec.ydir);
      } else if (opt === 'D' || opt === 'DELETE') {
        const name = args[idx.i++]?.value || '';
        db.tables.UCS.delete(name.toUpperCase());
      } else if (opt === 'P' || opt === 'PREVIOUS') {
        // Restore world fallback
        db.setUcs([0, 0, 0], [1, 0, 0], [0, 1, 0]);
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'PLAN': {
      const opt = args.length > 0 ? normToken(args[idx.i++]) : 'C';
      if (opt === 'W' || opt === 'WORLD') {
        db.setSysvar('VIEWDIR', [0, 0, 1]);
        db.setSysvar('VIEWTWIST', 0.0);
      } else {
        const u = db.getUcs();
        const twist = -Math.atan2(u.xdir[1], u.xdir[0]);
        db.setSysvar('VIEWDIR', [0, 0, 1]);
        db.setSysvar('VIEWTWIST', twist);
      }
      return isCmdf ? T_SYM : NIL;
    }

    case '-VIEW':
    case 'VIEW': {
      const VIEW_PRESETS = {
        TOP: [0, 0, 1], BOTTOM: [0, 0, -1], FRONT: [0, -1, 0], BACK: [0, 1, 0],
        LEFT: [-1, 0, 0], RIGHT: [1, 0, 0],
        SWISO: [-1, -1, 1], SEISO: [1, -1, 1], NEISO: [1, 1, 1], NWISO: [-1, 1, 1]
      };
      const opt = normToken(args[idx.i++]);
      if (opt === 'S' || opt === 'SAVE') {
        const name = args[idx.i++]?.value || 'V1';
        db.ensureViewRecord(name, db.getSysvar('VIEWCTR'), db.getSysvar('VIEWSIZE'), db.getSysvar('VIEWSIZE') * 1.5);
      } else if (opt === 'W' || opt === 'WINDOW') {
        const name = args[idx.i++]?.value || 'V1';
        const p1 = consumePointArg(db, args, idx);
        const p2 = consumePointArg(db, args, idx);
        if (p1 && p2) {
          const ctr = [(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2, ((p1[2] || 0) + (p2[2] || 0)) / 2];
          const w = Math.max(1e-6, Math.abs(p2[0] - p1[0]));
          const h = Math.max(1e-6, Math.abs(p2[1] - p1[1]));
          db.ensureViewRecord(name, ctr, h, w);
        }
      } else if (opt === 'R' || opt === 'RESTORE') {
        const name = args[idx.i++]?.value || '';
        const rec = db.tables.VIEW.get(name.toUpperCase());
        if (rec) {
          db.setSysvar('VIEWCTR', rec.center);
          db.setSysvar('VIEWSIZE', rec.height);
        }
      } else if (opt === 'D' || opt === 'DELETE') {
        const name = args[idx.i++]?.value || '';
        db.tables.VIEW.delete(name.toUpperCase());
      } else if (opt === 'O' || opt === 'ORTHOGRAPHIC') {
        const sub = normToken(args[idx.i++]);
        const subMap = { T: 'TOP', TOP: 'TOP', B: 'BOTTOM', BOTTOM: 'BOTTOM', F: 'FRONT', FRONT: 'FRONT', BA: 'BACK', BACK: 'BACK', L: 'LEFT', LEFT: 'LEFT', R: 'RIGHT', RIGHT: 'RIGHT' };
        const dir = VIEW_PRESETS[subMap[sub] || sub];
        if (dir) db.setSysvar('VIEWDIR', [...dir]);
      } else if (VIEW_PRESETS[opt]) {
        db.setSysvar('VIEWDIR', [...VIEW_PRESETS[opt]]);
      }
      return chainIfNextCmd();
    }

    case '-LA':
    case 'LA':
    case '-LAYER':
    case 'LAYER': {
      // Save layer snapshot for LAYERP restoration
      db._prevLayerSnapshot = new Map();
      for (const [k, l] of db.tables.LAYER.entries()) db._prevLayerSnapshot.set(k, cloneDxfPairs(l.dxf));
      let pendingLayerSlice = null;
      while (idx.i < args.length && !isEmptyStr(args[idx.i])) {
        const optStart = idx.i;
        const opt = normToken(args[idx.i++]);
        const nextStrArg = (fallback = '') => {
          const a = args[idx.i++];
          return (a && a.value !== undefined && a.value !== null) ? String(a.value) : fallback;
        };
        if (opt === 'F' || opt === 'FREEZE') {
          if (idx.i >= args.length) { pendingLayerSlice = args.slice(optStart); break; }
          const pat = nextStrArg('');
          for (const l of db.tables.LAYER.values()) {
            if (wcmatch(l.name.toUpperCase(), pat.toUpperCase()) && l.name.toUpperCase() !== (db.getSysvar('CLAYER') || '').toUpperCase()) {
              setDxfPair(l.dxf, 70, (getDxfValue(l.dxf, 70) || 0) | 1);
            }
          }
        } else if (opt === 'T' || opt === 'THAW') {
          const pat = nextStrArg('');
          for (const l of db.tables.LAYER.values()) {
            if (wcmatch(l.name.toUpperCase(), pat.toUpperCase())) {
              setDxfPair(l.dxf, 70, (getDxfValue(l.dxf, 70) || 0) & ~1);
            }
          }
        } else if (opt === 'LO' || opt === 'LOCK') {
          const pat = nextStrArg('');
          for (const l of db.tables.LAYER.values()) {
            if (wcmatch(l.name.toUpperCase(), pat.toUpperCase())) {
              setDxfPair(l.dxf, 70, (getDxfValue(l.dxf, 70) || 0) | 4);
            }
          }
        } else if (opt === 'U' || opt === 'UNLOCK') {
          const pat = nextStrArg('');
          for (const l of db.tables.LAYER.values()) {
            if (wcmatch(l.name.toUpperCase(), pat.toUpperCase())) {
              setDxfPair(l.dxf, 70, (getDxfValue(l.dxf, 70) || 0) & ~4);
            }
          }
        } else if (opt === 'ON') {
          const pat = nextStrArg('');
          for (const l of db.tables.LAYER.values()) {
            if (wcmatch(l.name.toUpperCase(), pat.toUpperCase())) {
              setDxfPair(l.dxf, 62, Math.abs(getDxfValue(l.dxf, 62) ?? 7));
            }
          }
        } else if (opt === 'OF' || opt === 'OFF') {
          const pat = nextStrArg('');
          const clayerUp = String(db.getSysvar('CLAYER') || '0').toUpperCase();
          const hitsCurrent = wcmatch(clayerUp, pat.toUpperCase());
          let turnOffCurrent = true;
          if (hitsCurrent && idx.i < args.length) {
            const nxt = args[idx.i]?.tag === 'STR' ? normToken(args[idx.i]) : '';
            if (nxt === 'Y' || nxt === 'YES') { turnOffCurrent = true; idx.i++; }
            else if (nxt === 'N' || nxt === 'NO') { turnOffCurrent = false; idx.i++; }
          }
          for (const l of db.tables.LAYER.values()) {
            if (wcmatch(l.name.toUpperCase(), pat.toUpperCase())) {
              if (l.name.toUpperCase() === clayerUp && !turnOffCurrent) continue;
              setDxfPair(l.dxf, 62, -Math.abs(getDxfValue(l.dxf, 62) ?? 7));
            }
          }
        } else if (opt === 'M' || opt === 'MAKE' || opt === 'N' || opt === 'NEW') {
          const names = nextStrArg('').split(',');
          for (const nm of names) {
            if (nm.trim()) db.ensureLayer(nm.trim());
          }
          if (opt === 'M' || opt === 'MAKE') {
            if (names[0]?.trim()) db.setSysvar('CLAYER', names[0].trim());
          }
        } else if (opt === 'S' || opt === 'SET') {
          const nm = nextStrArg('0') || '0';
          db.ensureLayer(nm);
          db.setSysvar('CLAYER', nm);
        } else if (opt === 'C' || opt === 'COLOR') {
          if (idx.i >= args.length) { pendingLayerSlice = args.slice(optStart); break; }
          const cArg = args[idx.i++];
          const cTok = cArg?.tag === 'STR' ? normToken(cArg) : '';
          let rgb420 = null;
          let col = 7;
          if (cTok === 'T' || cTok === 'TRUECOLOR') {
            if (idx.i >= args.length) { pendingLayerSlice = args.slice(optStart); break; }
            const rgbStr = nextStrArg('255,255,255');
            if (idx.i >= args.length) { pendingLayerSlice = args.slice(optStart); break; }
            const parts = rgbStr.split(',').map(x => Math.max(0, Math.min(255, parseInt(x.trim(), 10) || 0)));
            rgb420 = ((parts[0] || 0) << 16) | ((parts[1] || 0) << 8) | (parts[2] || 0);
          } else {
            if (idx.i >= args.length) { pendingLayerSlice = args.slice(optStart); break; }
            const named = { RED: 1, YELLOW: 2, GREEN: 3, CYAN: 4, BLUE: 5, MAGENTA: 6, WHITE: 7, BYLAYER: 7 };
            if (cTok in named) col = named[cTok];
            else if (isNum(cArg)) col = Math.trunc(cArg.value);
            else col = parseInt(cArg?.value ?? '7', 10) || 7;
          }
          const pat = nextStrArg('') || String(db.getSysvar('CLAYER') || '0');
          for (const l of db.tables.LAYER.values()) {
            if (wcmatch(l.name.toUpperCase(), pat.toUpperCase())) {
              if (rgb420 !== null) {
                setDxfPair(l.dxf, 420, rgb420);
              } else {
                const cur = getDxfValue(l.dxf, 62) ?? 7;
                setDxfPair(l.dxf, 62, cur < 0 ? -Math.abs(col) : Math.abs(col));
                l.dxf = l.dxf.filter(([c]) => c !== 420);
              }
            }
          }
        } else if (opt === 'L' || opt === 'LTYPE' || opt === 'LT') {
          const lt = nextStrArg('Continuous') || 'Continuous';
          const pat = nextStrArg('') || String(db.getSysvar('CLAYER') || '0');
          db.ensureLinetype(lt);
          for (const l of db.tables.LAYER.values()) {
            if (wcmatch(l.name.toUpperCase(), pat.toUpperCase())) setDxfPair(l.dxf, 6, lt);
          }
        } else if (opt === 'LW' || opt === 'LWEIGHT') {
          const lwArg = args[idx.i++];
          const lwVal = isNum(lwArg) ? Math.round(lwArg.value * 100) : (normToken(lwArg) === 'DEFAULT' ? -3 : Math.round((parseFloat(lwArg?.value) || 0) * 100));
          const pat = nextStrArg('') || String(db.getSysvar('CLAYER') || '0');
          for (const l of db.tables.LAYER.values()) {
            if (wcmatch(l.name.toUpperCase(), pat.toUpperCase())) setDxfPair(l.dxf, 370, lwVal);
          }
        } else if (opt === 'TR' || opt === 'TRANSPARENCY') {
          const trArg = args[idx.i++];
          const pct = Math.max(0, Math.min(90, isNum(trArg) ? trArg.value : (parseFloat(trArg?.value) || 0)));
          const pat = nextStrArg('') || String(db.getSysvar('CLAYER') || '0');
          for (const l of db.tables.LAYER.values()) {
            if (wcmatch(l.name.toUpperCase(), pat.toUpperCase())) l.transparency = pct;
          }
        } else if (opt === 'D' || opt === 'DESCRIPTION') {
          const desc = nextStrArg('');
          const pat = nextStrArg('') || String(db.getSysvar('CLAYER') || '0');
          for (const l of db.tables.LAYER.values()) {
            if (wcmatch(l.name.toUpperCase(), pat.toUpperCase())) l.description = desc;
          }
        } else if (opt === 'P' || opt === 'PLOT') {
          const pmode = normToken(args[idx.i++]);
          const pat = nextStrArg('*') || '*';
          const plottable = (pmode === 'P' || pmode === 'PLOT') ? 1 : 0;
          for (const l of db.tables.LAYER.values()) {
            if (wcmatch(l.name.toUpperCase(), pat.toUpperCase())) {
              setDxfPair(l.dxf, 290, plottable);
            }
          }
        }
      }
      db.modified = true;
      let closedByEmpty = false;
      if (idx.i < args.length && isEmptyStr(args[idx.i])) {
        closedByEmpty = true;
        idx.i++;
      }
      if (closedByEmpty && idx.i < args.length && !isEmptyStr(args[idx.i])) {
        const LAYER_OPTS_CHAIN = new Set(['M', 'MAKE', 'N', 'NEW', 'S', 'SET', 'C', 'COLOR', 'L', 'LTYPE', 'LT', 'ON', 'OFF', 'OF', 'F', 'FREEZE', 'T', 'THAW', 'LO', 'LOCK', 'U', 'UNLOCK', 'P', 'PLOT', 'LW', 'LWEIGHT', 'D', 'DESCRIPTION', 'TR', 'TRANSPARENCY', 'R', 'RENAME', '?']);
        const nextTok = args[idx.i]?.tag === 'STR' ? normToken(args[idx.i]) : '';
        if (nextTok === 'Y' || nextTok === 'YES' || nextTok === 'N' || nextTok === 'NO') {
          idx.i++;
          if (idx.i < args.length && isEmptyStr(args[idx.i])) idx.i++;
          if (idx.i >= args.length || isNil(args[idx.i])) return isCmdf ? T_SYM : NIL;
        }
        const nextTok2 = args[idx.i]?.tag === 'STR' ? normToken(args[idx.i]) : '';
        if (LAYER_OPTS_CHAIN.has(nextTok2)) {
          return executeNativeCommand(session, [makeStr('_.-LAYER'), ...args.slice(idx.i)], isCmdf);
        }
        return executeNativeCommand(session, args.slice(idx.i), isCmdf);
      }
      if (pendingLayerSlice && pendingLayerSlice.length > 0) {
        session.activeCommand = { name: '-LAYER', args: pendingLayerSlice, pendingOption: true };
        db.setSysvar('CMDACTIVE', 1);
        return isCmdf ? T_SYM : NIL;
      }
      // If -LAYER / LAYER was invoked without a trailing "" (including 0-arg (command "LAYER")), keep -LAYER active for subsequent calls!
      if (!closedByEmpty && (args.length === 0 || !isEmptyStr(args[args.length - 1]))) {
        session.activeCommand = { name: '-LAYER', args: [] };
        db.setSysvar('CMDACTIVE', 1);
      }
      return isCmdf ? T_SYM : NIL;
    }

    case '-VPLAYER':
    case 'VPLAYER': {
      const seedVpFrozenFromDxf = (vp) => {
        if (!vp.vpFrozenLayers) vp.vpFrozenLayers = new Set();
        for (const [c, v] of vp.dxf) {
          if ((c === 331 || c === 341) && v != null) {
            if (typeof v === 'number') {
              const lrec = db.entityMap.get(v);
              if (lrec?.name) vp.vpFrozenLayers.add(lrec.name);
            } else if (typeof v === 'string' && v.trim()) {
              vp.vpFrozenLayers.add(v.trim());
            }
          }
        }
      };
      const syncVpFrozenDxf = (vp) => {
        vp.dxf = vp.dxf.filter(p => p[0] !== 331 && p[0] !== 341);
        if (vp.vpFrozenLayers) {
          for (const nm of vp.vpFrozenLayers) vp.dxf.push([331, nm]);
        }
      };
      let endedWithEmpty = false;
      while (idx.i < args.length) {
        if (isEmptyStr(args[idx.i])) { endedWithEmpty = true; idx.i++; break; }
        const opt = normToken(args[idx.i++]);
        if (opt === 'F' || opt === 'FREEZE' || opt === 'T' || opt === 'THAW') {
          const pat = args[idx.i++]?.value || '*';
          const scope = idx.i < args.length ? normToken(args[idx.i++]) : 'C';
          let vps = [];
          if (scope === 'A' || scope === 'ALL') {
            vps = db.getTopLevelEntities().filter(e => getDxfValue(e.dxf, 0) === 'VIEWPORT' && (getDxfValue(e.dxf, 69) || 0) > 1);
          } else if (scope === 'S' || scope === 'SELECT') {
            const vpIds = collectEntityIdsFromArgs(db, args, idx);
            vps = vpIds.map(id => db.getEntityById(id)).filter(Boolean);
          } else {
            const ctab = db.getSysvar('CTAB') || 'Layout1';
            vps = db.getTopLevelEntities().filter(e => getDxfValue(e.dxf, 0) === 'VIEWPORT' && e.space.toUpperCase() === ctab.toUpperCase() && (getDxfValue(e.dxf, 69) || 0) > 1);
          }
          for (const vp of vps) {
            if (db.isLayerLocked(getDxfValue(vp.dxf, 8))) continue;
            seedVpFrozenFromDxf(vp);
            for (const l of db.tables.LAYER.values()) {
              if (wcmatch(l.name.toUpperCase(), pat.toUpperCase())) {
                if (opt === 'F' || opt === 'FREEZE') vp.vpFrozenLayers.add(l.name);
                else vp.vpFrozenLayers.delete(l.name);
              }
            }
            if (opt === 'T' || opt === 'THAW') {
              for (const existing of [...vp.vpFrozenLayers]) {
                if (wcmatch(existing.toUpperCase(), pat.toUpperCase())) vp.vpFrozenLayers.delete(existing);
              }
            }
            syncVpFrozenDxf(vp);
          }
          if (idx.i < args.length && isEmptyStr(args[idx.i])) { endedWithEmpty = true; idx.i++; }
        } else if (opt === 'N' || opt === 'NEWFRZ') {
          const names = String(args[idx.i++]?.value || '').split(',').map(s => s.trim()).filter(Boolean);
          for (const nm of names) {
            const lyr = db.ensureLayer(nm);
            setDxfPair(lyr.dxf, 70, (getDxfValue(lyr.dxf, 70) || 0) | 2);
            for (const vp of db.getTopLevelEntities().filter(e => getDxfValue(e.dxf, 0) === 'VIEWPORT' && (getDxfValue(e.dxf, 69) || 0) > 1)) {
              if (db.isLayerLocked(getDxfValue(vp.dxf, 8))) continue;
              seedVpFrozenFromDxf(vp);
              vp.vpFrozenLayers.add(lyr.name);
              syncVpFrozenDxf(vp);
            }
          }
        } else if (opt === 'V' || opt === 'VPVISDFLT') {
          const pat = args[idx.i++]?.value || '*';
          const mode = idx.i < args.length ? normToken(args[idx.i++]) : 'F';
          for (const l of db.tables.LAYER.values()) {
            if (wcmatch(l.name.toUpperCase(), pat.toUpperCase())) {
              const fl = getDxfValue(l.dxf, 70) || 0;
              setDxfPair(l.dxf, 70, (mode === 'F' || mode === 'FREEZE') ? (fl | 2) : (fl & ~2));
            }
          }
        } else if (opt === 'R' || opt === 'RESET') {
          const pat = args[idx.i++]?.value || '*';
          const scope = idx.i < args.length ? normToken(args[idx.i++]) : 'A';
          let vps = [];
          if (scope === 'S' || scope === 'SELECT') {
            const vpIds = collectEntityIdsFromArgs(db, args, idx);
            vps = vpIds.map(id => db.getEntityById(id)).filter(Boolean);
          } else {
            vps = db.getTopLevelEntities().filter(e => getDxfValue(e.dxf, 0) === 'VIEWPORT');
          }
          for (const vp of vps) {
            if (db.isLayerLocked(getDxfValue(vp.dxf, 8))) continue;
            seedVpFrozenFromDxf(vp);
            for (const l of [...vp.vpFrozenLayers]) {
              if (wcmatch(l.toUpperCase(), pat.toUpperCase())) vp.vpFrozenLayers.delete(l);
            }
            syncVpFrozenDxf(vp);
          }
        }
      }
      db.modified = true;
      if (!endedWithEmpty && args.length > 0 && !isCmdf) {
        session.pendingVplayer = true;
        db.setSysvar('CMDACTIVE', 1);
      }
      return isCmdf ? T_SYM : NIL;
    }

    case '-BLOCK':
    case 'BLOCK': {
      const bname = args[idx.i++]?.value;
      if (!bname) return isCmdf ? T_SYM : NIL;
      // Optional "Y" overwrite if block exists
      if (db.tables.BLOCK.has(bname.toUpperCase()) && idx.i < args.length && args[idx.i]?.tag === 'STR' && normToken(args[idx.i]) === 'Y') {
        idx.i++;
      }
      const basePt = consumePointArg(db, args, idx) || [0, 0, 0];
      const ids = collectEntityIdsFromArgs(db, args, idx);
      const blkEnts = [];
      const erasedByBlock = [];
      for (const id of ids) {
        const src = db.getEntityById(id);
        if (!src || src.deleted) continue;
        const pairs = cloneDxfPairs(src.dxf);
        db._translateDxfPairs(pairs, -basePt[0], -basePt[1], -(basePt[2] || 0));
        const copy = db.addEntity(pairs, { inBlockDef: true });
        blkEnts.push(copy);
        db.entdel(src.id, false);
        erasedByBlock.push(src.id);
      }
      if (erasedByBlock.length) db.lastErasedIds = erasedByBlock;
      db.ensureBlock(bname, { basePoint: [0, 0, 0], entities: blkEnts });
      return isCmdf ? T_SYM : NIL;
    }

    case '-INSERT':
    case 'INSERT': {
      const rawArg = args[idx.i++];
      let rawName = rawArg?.tag === 'STR' ? rawArg.value : (isNum(rawArg) ? String(rawArg.value) : '');
      if (!rawName) return isCmdf ? T_SYM : NIL;
      let explodeOnInsert = false;
      if (rawName.startsWith('*')) {
        explodeOnInsert = true;
        rawName = rawName.slice(1);
      }
      let bname = rawName;
      // Support AutoCAD "BlockName=FilePath.dwg" external block load/redefine from VFS
      if (rawName.includes('=')) {
        const eqIdx = rawName.indexOf('=');
        const left = rawName.slice(0, eqIdx).trim();
        const right = rawName.slice(eqIdx + 1).trim();
        const fpath = right || left;
        bname = left || fpath.replace(/^.*[\\/]/, '').replace(/\.(dwg|dxf)$/i, '');
        const found = session.vfs.findFile(fpath) || (session.vfs.exists(fpath) ? session.vfs.normalize(fpath) : null);
        if (found) {
          const rawBytes = session.vfs.readBytes(found);
          const extDb = rawBytes instanceof Uint8Array
            ? importDrawing(rawBytes, { name: found.split(/[\\/]/).pop() })
            : importDxf(session.vfs.readFile(found) || '', { name: found.split(/[\\/]/).pop() });
          const importedEnts = [];
          for (const e of extDb.getTopLevelEntities()) {
            if ((e.space || 'Model').toUpperCase() !== 'MODEL') continue;
            importedEnts.push(db.addEntity(cloneDxfPairs(e.dxf), { inBlockDef: true }));
          }
          db.ensureBlock(bname, { basePoint: [0, 0, 0], entities: importedEnts });
          if (idx.i < args.length && args[idx.i]?.tag === 'STR' && (normToken(args[idx.i]) === 'Y' || normToken(args[idx.i]) === 'YES')) idx.i++;
        }
      } else if (!db.tables.BLOCK.has(bname.toUpperCase())) {
        // Autodesk -INSERT Reference: path to an external .dwg/.dxf drawing imports it as a block named after its basename
        const extFound = session.vfs.exists(rawName)
          ? session.vfs.normalize(rawName)
          : (session.vfs.findFile(rawName) || (!/\.(dwg|dxf)$/i.test(rawName) ? (session.vfs.findFile(`${rawName}.dwg`) || session.vfs.findFile(`${rawName}.dxf`)) : null));
        if (extFound && /\.(dwg|dxf)$/i.test(extFound)) {
          bname = extFound.replace(/^.*[\\/]/, '').replace(/\.(dwg|dxf)$/i, '');
          if (!db.tables.BLOCK.has(bname.toUpperCase())) {
            const rawBytes = session.vfs.readBytes(extFound);
            const extDb = rawBytes instanceof Uint8Array
              ? importDrawing(rawBytes, { name: extFound.split(/[\\/]/).pop() })
              : importDxf(session.vfs.readFile(extFound) || '', { name: extFound.split(/[\\/]/).pop() });
            const importedEnts = [];
            for (const e of extDb.getTopLevelEntities()) {
              if ((e.space || 'Model').toUpperCase() !== 'MODEL') continue;
              importedEnts.push(db.addEntity(cloneDxfPairs(e.dxf), { inBlockDef: true }));
            }
            db.ensureBlock(bname, { basePoint: [0, 0, 0], entities: importedEnts });
          }
        }
      }
      if (idx.i >= args.length || isNil(args[idx.i])) return isCmdf ? T_SYM : NIL;
      const insPt = consumePointArg(db, args, idx) || [0, 0, 0];
      let xs = 1, ys = 1, rot = 0;
      if (idx.i < args.length && !isEmptyStr(args[idx.i])) {
        const a = args[idx.i++];
        if (isNum(a)) xs = a.value;
        else if (a.tag === 'STR' && Number.isFinite(parseFloat(a.value))) xs = parseFloat(a.value);
      } else if (idx.i < args.length) { idx.i++; }
      ys = xs;
      // Exploded *Block takes uniform single scale + rotation; normal Insert takes X, Y, rotation
      if (!explodeOnInsert) {
        if (idx.i < args.length && !isEmptyStr(args[idx.i])) {
          const a = args[idx.i++];
          if (isNum(a)) ys = a.value;
          else if (a.tag === 'STR' && Number.isFinite(parseFloat(a.value))) ys = parseFloat(a.value);
        } else if (idx.i < args.length) { idx.i++; }
      }
      if (idx.i < args.length && !isEmptyStr(args[idx.i])) {
        const a = args[idx.i++];
        if (isNum(a)) rot = (a.value * Math.PI) / 180;
        else if (a.tag === 'STR' && Number.isFinite(parseFloat(a.value))) rot = (parseFloat(a.value) * Math.PI) / 180;
      } else if (idx.i < args.length) { idx.i++; }
      const blk = db.tables.BLOCK.get(bname.toUpperCase());
      const extra = {};
      if (blk && blk.isDynamic) {
        extra.effectiveName = blk.name;
        extra.dynamicProps = buildDynamicPropsForBlock(blk);
      }
      const nonConstAttdefs = (!explodeOnInsert && blk && Array.isArray(blk.entities))
        ? blk.entities.filter(be => !be.deleted && getDxfValue(be.dxf, 0) === 'ATTDEF' && ((getDxfValue(be.dxf, 70) || 0) & 2) === 0)
        : [];
      const lay = db.getSysvar('CLAYER') || '0';
      const insRec = db.addEntity([
        [0, 'INSERT'], [8, lay], [2, blk ? blk.name : bname],
        [10, insPt], [41, xs], [42, ys], [43, 1.0], [50, rot], [66, nonConstAttdefs.length > 0 ? 1 : 0]
      ], extra);
      if (explodeOnInsert) {
        const pieces = explodeEntityToDb(db, insRec);
        if (pieces.length > 0) db.entdel(insRec.id, false);
        return isCmdf ? T_SYM : NIL;
      }
      if (nonConstAttdefs.length > 0) {
        const attreq = Number(db.getSysvar('ATTREQ') ?? 1) !== 0;
        const ca = Math.cos(rot), sa = Math.sin(rot);
        const bp = blk.basePoint || [0, 0, 0];
        insRec.subentities = [];
        for (const ad of nonConstAttdefs) {
          const ap = getDxfValue(ad.dxf, 10) || [0, 0, 0];
          const lx = (ap[0] - bp[0]) * xs, ly = (ap[1] - bp[1]) * ys;
          const wp = [insPt[0] + lx * ca - ly * sa, insPt[1] + lx * sa + ly * ca, (insPt[2] || 0) + (ap[2] || 0)];
          let valStr = String(getDxfValue(ad.dxf, 1) || '');
          if (attreq && idx.i < args.length) {
            const av = args[idx.i++];
            if (av && av.tag === 'STR' && av.value !== '') valStr = av.value;
            else if (isNum(av)) valStr = String(av.value);
          }
          const sub = db.addEntity([
            [0, 'ATTRIB'], [8, getDxfValue(ad.dxf, 8) === '0' ? lay : (getDxfValue(ad.dxf, 8) || lay)],
            [10, wp], [11, wp], [40, (getDxfValue(ad.dxf, 40) || 2.5) * Math.abs(xs)],
            [1, valStr], [2, getDxfValue(ad.dxf, 2) || 'TAG'], [50, (getDxfValue(ad.dxf, 50) || 0) + rot],
            [70, getDxfValue(ad.dxf, 70) || 0], [72, getDxfValue(ad.dxf, 72) || 0], [74, getDxfValue(ad.dxf, 74) || 0]
          ], { parentId: insRec.id, space: insRec.space });
          insRec.subentities.push(sub.id);
        }
        const sq = db.addEntity([[0, 'SEQEND'], [8, lay]], { parentId: insRec.id, space: insRec.space });
        insRec.subentities.push(sq.id);
      }
      return isCmdf ? T_SYM : NIL;
    }

    case '-ATTDEF':
    case 'ATTDEF':
    case 'DDATTDEF': {
      const lay = db.getSysvar('CLAYER') || '0';
      let modeFlags = 0;
      let lockPos = 1;
      // Consume attribute mode toggle letters until empty string ""
      while (idx.i < args.length && !isEmptyStr(args[idx.i])) {
        const tok = normToken(args[idx.i]);
        if (tok === 'I' || tok === 'INVISIBLE') { modeFlags ^= 1; idx.i++; }
        else if (tok === 'C' || tok === 'CONSTANT') { modeFlags ^= 2; idx.i++; }
        else if (tok === 'V' || tok === 'VERIFY') { modeFlags ^= 4; idx.i++; }
        else if (tok === 'P' || tok === 'PRESET') { modeFlags ^= 8; idx.i++; }
        else if (tok === 'L' || tok === 'LOCK') { lockPos = lockPos ? 0 : 1; modeFlags ^= 16; idx.i++; }
        else if (tok === 'M' || tok === 'MULTIPLE') { idx.i++; }
        else break;
      }
      if (idx.i < args.length && isEmptyStr(args[idx.i])) idx.i++;
      const tag = idx.i < args.length && args[idx.i]?.tag === 'STR' ? args[idx.i++].value : 'TAG';
      let promptStr = '';
      if ((modeFlags & 2) === 0 && idx.i < args.length && args[idx.i]?.tag === 'STR') promptStr = args[idx.i++].value;
      const defVal = idx.i < args.length && args[idx.i]?.tag === 'STR' ? args[idx.i++].value : '';
      let jH = 0, jV = 0;
      const jMap = { L: [0,0], C: [1,0], R: [2,0], M: [4,0], TL: [0,3], TC: [1,3], TR: [2,3], ML: [0,2], MC: [1,2], MR: [2,2], BL: [0,1], BC: [1,1], BR: [2,1] };
      if (idx.i < args.length && args[idx.i]?.tag === 'STR' && (normToken(args[idx.i]) === 'J' || normToken(args[idx.i]) === 'JUSTIFY')) {
        idx.i++;
        if (idx.i < args.length && args[idx.i]?.tag === 'STR') {
          const jk = normToken(args[idx.i++]);
          if (jk in jMap) [jH, jV] = jMap[jk];
        }
      }
      const pt = consumePointArg(db, args, idx) || [0, 0, 0];
      let h = db.getSysvar('TEXTSIZE') || 2.5;
      if (idx.i < args.length && isNum(args[idx.i])) h = args[idx.i++].value;
      else if (idx.i < args.length && isEmptyStr(args[idx.i])) idx.i++;
      let rotDeg = 0;
      if (idx.i < args.length && isNum(args[idx.i])) rotDeg = args[idx.i++].value;
      else if (idx.i < args.length && isEmptyStr(args[idx.i])) idx.i++;
      db.addEntity([
        [0, 'ATTDEF'], [8, lay], [10, pt], [11, pt], [40, h], [1, defVal], [2, tag], [3, promptStr],
        [50, rotDeg * Math.PI / 180], [70, modeFlags], [72, jH], [74, jV], [280, lockPos]
      ]);
      return isCmdf ? T_SYM : NIL;
    }

    case '-RENAME':
    case 'RENAME': {
      const tblType = normToken(args[idx.i++]);
      const oldPat = args[idx.i++]?.value || '';
      const newPat = args[idx.i++]?.value || '';
      const mapKey = tblType.startsWith('LA') ? 'LAYER'
        : tblType.startsWith('B') ? 'BLOCK'
        : tblType.startsWith('LT') ? 'LTYPE'
        : tblType.startsWith('S') ? 'STYLE'
        : tblType.startsWith('D') ? 'DIMSTYLE'
        : tblType.startsWith('U') ? 'UCS'
        : tblType.startsWith('V') ? 'VIEW'
        : null;
      if (mapKey && db.tables[mapKey] && oldPat && newPat) {
        const tbl = db.tables[mapKey];
        const hasWild = oldPat.includes('*') && newPat.includes('*');
        const oldPre = hasWild ? oldPat.slice(0, oldPat.indexOf('*')) : '';
        const oldSuf = hasWild ? oldPat.slice(oldPat.indexOf('*') + 1) : '';
        const newPre = hasWild ? newPat.slice(0, newPat.indexOf('*')) : '';
        const newSuf = hasWild ? newPat.slice(newPat.indexOf('*') + 1) : '';
        const targets = hasWild
          ? [...tbl.values()].filter(r => wcmatch(r.name.toUpperCase(), oldPat.toUpperCase()))
          : [tbl.get(oldPat.toUpperCase())].filter(Boolean);
        for (const rec of targets) {
          const oldUpper = rec.name.toUpperCase();
          if (mapKey === 'LAYER' && oldUpper === '0') continue;
          if ((mapKey === 'STYLE' || mapKey === 'DIMSTYLE') && oldUpper === 'STANDARD') continue;
          let targetName = newPat;
          if (hasWild) {
            const core = rec.name.slice(oldPre.length, oldSuf.length ? rec.name.length - oldSuf.length : rec.name.length);
            targetName = `${newPre}${core}${newSuf}`;
          }
          if (!targetName || tbl.has(targetName.toUpperCase())) continue;
          tbl.delete(oldUpper);
          rec.name = targetName;
          setDxfPair(rec.dxf, 2, targetName);
          tbl.set(targetName.toUpperCase(), rec);
          if (mapKey === 'LAYER') {
            for (const e of db.entities) {
              if ((getDxfValue(e.dxf, 8) || '').toUpperCase() === oldUpper) setDxfPair(e.dxf, 8, targetName);
            }
            if ((db.getSysvar('CLAYER') || '').toUpperCase() === oldUpper) db.sysvars.set('CLAYER', targetName);
          } else if (mapKey === 'BLOCK') {
            for (const e of db.entities) {
              if (getDxfValue(e.dxf, 0) === 'INSERT' && (getDxfValue(e.dxf, 2) || '').toUpperCase() === oldUpper) {
                setDxfPair(e.dxf, 2, targetName);
              }
            }
          } else if (mapKey === 'STYLE') {
            for (const e of db.entities) {
              if ((getDxfValue(e.dxf, 7) || '').toUpperCase() === oldUpper) setDxfPair(e.dxf, 7, targetName);
            }
            if ((db.getSysvar('TEXTSTYLE') || '').toUpperCase() === oldUpper) db.sysvars.set('TEXTSTYLE', targetName);
          } else if (mapKey === 'LTYPE') {
            for (const e of db.entities) {
              if ((getDxfValue(e.dxf, 6) || '').toUpperCase() === oldUpper) setDxfPair(e.dxf, 6, targetName);
            }
            if ((db.getSysvar('CELTYPE') || '').toUpperCase() === oldUpper) db.sysvars.set('CELTYPE', targetName);
          } else if (mapKey === 'DIMSTYLE') {
            for (const e of db.entities) {
              if ((getDxfValue(e.dxf, 0) === 'DIMENSION' || getDxfValue(e.dxf, 0) === 'ARC_DIMENSION') &&
                  (getDxfValue(e.dxf, 3) || '').toUpperCase() === oldUpper) {
                setDxfPair(e.dxf, 3, targetName);
              }
            }
            if ((db.getSysvar('DIMSTYLE') || '').toUpperCase() === oldUpper) db.sysvars.set('DIMSTYLE', targetName);
          }
          db.modified = true;
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case '-XREF':
    case 'XREF': {
      const rawOpt = args[idx.i++];
      const optMap = {
        '': 'ATTACH',
        ATTACHER: 'ATTACH', SUPERPOSER: 'OVERLAY',
        RECHARGER: 'RELOAD', NEULADEN: 'RELOAD', RECARGAR: 'RELOAD',
        DECHARGER: 'UNLOAD', ENTLADEN: 'UNLOAD', DESCARGAR: 'UNLOAD',
        DETACHER: 'DETACH', LOESEN: 'DETACH', DESENLAZAR: 'DETACH',
        LIER: 'BIND', BINDEN: 'BIND', UNIR: 'BIND'
      };
      const rawTok = normToken(rawOpt);
      const opt = optMap[rawTok] || rawTok;
      if (opt === 'A' || opt === 'ATTACH' || opt === 'O' || opt === 'OVERLAY') {
        let rawPath = String(args[idx.i++]?.value ?? '');
        if (rawPath === '~') {
          const resp = await session.host.prompt({ kind: 'GETFILED', title: 'Select Reference File', def: '', ext: 'dwg', flags: 0 });
          rawPath = resp?.path || resp?.value || '';
          if (!rawPath) return isCmdf ? T_SYM : NIL;
        }
        const isOverlay = opt === 'O' || opt === 'OVERLAY';
        if (idx.i >= args.length && rawPath) {
          session.activeCommand = { name: '-XREF_ATTACH', rawPath, isOverlay };
          db.setSysvar('CMDACTIVE', 1);
          return isCmdf ? T_SYM : NIL;
        }
        const insPt = consumePointArg(db, args, idx) || [0, 0, 0];
        let sx = 1, sy = 1, rot = 0;
        if (idx.i < args.length && isNum(args[idx.i])) sx = args[idx.i++].value;
        else if (idx.i < args.length && isEmptyStr(args[idx.i])) idx.i++;
        sy = sx;
        if (idx.i < args.length && isNum(args[idx.i])) sy = args[idx.i++].value;
        else if (idx.i < args.length && isEmptyStr(args[idx.i])) idx.i++;
        if (idx.i < args.length && isNum(args[idx.i])) rot = (args[idx.i++].value * Math.PI) / 180;
        attachOrLoadXrefBlock(session, db, rawPath, { isOverlay, insPt, sx, sy, rot, placeInsert: true });
        return isCmdf ? T_SYM : NIL;
      }
      if (opt === 'R' || opt === 'RELOAD') {
        const pat = String(args[idx.i++]?.value ?? '*') || '*';
        reloadXrefs(session, db, pat);
        return isCmdf ? T_SYM : NIL;
      }
      if (opt === 'U' || opt === 'UNLOAD') {
        const pat = String(args[idx.i++]?.value ?? '*') || '*';
        unloadXrefs(session, db, pat);
        return isCmdf ? T_SYM : NIL;
      }
      if (opt === 'D' || opt === 'DETACH') {
        const pat = String(args[idx.i++]?.value ?? '*') || '*';
        detachXrefs(session, db, pat);
        return isCmdf ? T_SYM : NIL;
      }
      if (opt === 'B' || opt === 'BIND') {
        const pat = String(args[idx.i++]?.value ?? '*') || '*';
        const insertStyle = Number(db.getSysvar('BINDTYPE') || 0) === 1;
        bindXrefs(session, db, pat, insertStyle);
        return isCmdf ? T_SYM : NIL;
      }
      if (opt === 'P' || opt === 'PATH') {
        const pat = String(args[idx.i++]?.value ?? '*') || '*';
        const newPath = String(args[idx.i++]?.value ?? '');
        for (const blk of db.tables.BLOCK.values()) {
          if (blk.isXref && wcmatch(blk.name.toUpperCase(), pat.toUpperCase())) {
            blk.xrefPath = newPath;
            setDxfPair(blk.dxf, 1, newPath);
          }
        }
        return isCmdf ? T_SYM : NIL;
      }
      if (opt === 'T' || opt === 'PT' || opt === 'PATHTYPE') {
        const pat = String(args[idx.i++]?.value ?? '*').trim() || '*';
        const mode = normToken(args[idx.i++]);
        const dwgPrefix = String(db.getSysvar('DWGPREFIX') || 'C:\\SDS_VFS\\WORK\\');
        const normPrefix = dwgPrefix.replace(/[/\\]+$/, '') + '\\';
        for (const blk of db.tables.BLOCK.values()) {
          if (!blk.isXref || !wcmatch(blk.name.toUpperCase(), pat.toUpperCase())) continue;
          const curPath = String(blk.xrefPath || getDxfValue(blk.dxf, 1) || `${blk.name}.dwg`);
          const baseName = curPath.replace(/^.*[\\/]/, '') || `${blk.name}.dwg`;
          let updated = curPath;
          if (mode === 'N' || mode === 'NONE' || mode === 'NOPATH') {
            updated = baseName;
          } else if (mode === 'R' || mode === 'RELATIVE') {
            const normCur = curPath.replace(/\//g, '\\');
            if (normCur.toUpperCase().startsWith(normPrefix.toUpperCase())) {
              updated = '.\\' + normCur.slice(normPrefix.length);
            } else if (!/^[a-zA-Z]:\\|^\\\\/.test(normCur)) {
              updated = normCur.startsWith('.\\') ? normCur : '.\\' + normCur.replace(/^\.\\/, '');
            } else {
              updated = '.\\' + baseName;
            }
          } else if (mode === 'F' || mode === 'FULL' || mode === 'ABSOLUTE') {
            const normCur = curPath.replace(/\//g, '\\');
            if (/^[a-zA-Z]:\\|^\\\\/.test(normCur)) updated = normCur;
            else updated = normPrefix + normCur.replace(/^\.\\/, '');
          }
          blk.xrefPath = updated;
          setDxfPair(blk.dxf, 1, updated);
          db.modified = true;
        }
        return isCmdf ? T_SYM : NIL;
      }
      if (opt === '?' || opt === 'LIST') {
        const pat = String(args[idx.i++]?.value ?? '*').trim() || '*';
        const xrefs = [...db.tables.BLOCK.values()].filter(b => b.isXref && wcmatch(b.name.toUpperCase(), pat.toUpperCase()));
        for (const xr of xrefs) {
          session.print(`\n${xr.name}  ${xr.isOverlay ? 'Overlay' : 'Attach'}  ${xr.xrefState || 'LOADED'}  ${xr.xrefPath || ''}`);
        }
        return isCmdf ? T_SYM : NIL;
      }
      throw new UnsupportedError(`XREF:${opt || 'UNKNOWN'}`, `XREF option "${opt}" is not implemented`);
    }

    case '-XATTACH':
    case 'XATTACH': {
      const rawPath = args[idx.i++]?.value || '';
      if (!rawPath) return isCmdf ? T_SYM : NIL;
      const insPt = consumePointArg(db, args, idx) || [0, 0, 0];
      let sx = 1, sy = 1, rot = 0;
      if (idx.i < args.length && isNum(args[idx.i])) sx = args[idx.i++].value;
      else if (idx.i < args.length && isEmptyStr(args[idx.i])) idx.i++;
      sy = sx;
      if (idx.i < args.length && isNum(args[idx.i])) sy = args[idx.i++].value;
      else if (idx.i < args.length && isEmptyStr(args[idx.i])) idx.i++;
      if (idx.i < args.length && isNum(args[idx.i])) rot = (args[idx.i++].value * Math.PI) / 180;
      if (/\.(png|jpe?g|tiff?|bmp|gif|webp)$/i.test(rawPath)) {
        // AutoCAD XATTACH on raster image path creates an IMAGE attachment
        const nm = rawPath.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '') || 'Image';
        const uVec = [Math.cos(rot) * sx, Math.sin(rot) * sx, 0];
        const vVec = [-Math.sin(rot) * sy, Math.cos(rot) * sy, 0];
        const img = db.addEntity([
          [0, 'IMAGE'], [8, db.getSysvar('CLAYER') || '0'],
          [1, nm], [10, insPt], [11, uVec], [12, vVec], [50, rot]
        ]);
        img.imagePath = rawPath;
        db.modified = true;
      } else {
        attachOrLoadXrefBlock(session, db, rawPath, { isOverlay: false, insPt, sx, sy, rot, placeInsert: true });
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'QUIT':
    case 'EXIT': {
      // Close secondary MDI document if open; in primary doc, exit cleanly without killing host runtime
      if (session.documents && session.documents.length > 1) {
        const cur = session.activeDocIndex || 0;
        session.documents.splice(cur, 1);
        session.activeDocIndex = Math.max(0, Math.min(cur, session.documents.length - 1));
        session.db = session.documents[session.activeDocIndex];
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'DIMALIGNED': {
      const p1 = consumePointArg(db, args, idx) || [0, 0, 0];
      const p2 = consumePointArg(db, args, idx) || [10, 0, 0];
      let textOverride = '';
      if (idx.i < args.length && args[idx.i]?.tag === 'STR' && (normToken(args[idx.i]) === 'T' || normToken(args[idx.i]) === 'TEXT')) {
        idx.i++;
        textOverride = args[idx.i++]?.value || '';
      }
      const pLine = consumePointArg(db, args, idx) || [(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2 + 2, 0];
      db.addEntity([
        [0, 'DIMENSION'], [8, db.getSysvar('CLAYER') || '0'],
        [10, pLine], [11, pLine], [13, p1], [14, p2],
        [42, dist3(p1, p2)], [1, textOverride], [70, 1]
      ]);
      return isCmdf ? T_SYM : NIL;
    }

    case 'MLEADER': {
      // AutoCAD MLEADER modes: default / _H (arrowhead first), _L (landing first), _C (content first), _O (options)
      let mode = 'H';
      while (idx.i < args.length && args[idx.i]?.tag === 'STR' && ['H', 'L', 'C', 'O'].includes(normToken(args[idx.i]))) {
        mode = normToken(args[idx.i++]);
      }
      let pArrow, pLanding;
      if (mode === 'L' || mode === 'C') {
        pLanding = consumePointArg(db, args, idx) || [5, 5, 0];
        pArrow = consumePointArg(db, args, idx) || [pLanding[0] - 5, pLanding[1] - 5, 0];
      } else {
        pArrow = consumePointArg(db, args, idx) || [0, 0, 0];
        pLanding = consumePointArg(db, args, idx) || [pArrow[0] + 5, pArrow[1] + 5, 0];
      }
      const text = (idx.i < args.length && args[idx.i]?.tag === 'STR') ? args[idx.i++].value : '';
      db.addEntity([
        [0, 'MULTILEADER'], [8, db.getSysvar('CLAYER') || '0'],
        [10, pArrow], [12, pLanding], [304, text],
        [40, db.getSysvar('TEXTSIZE') || 2.5], [42, 0.0], [172, 2], [292, 0]
      ]);
      return isCmdf ? T_SYM : NIL;
    }

    case 'PSPACE': {
      if (db.getSysvar('TILEMODE') === 0) db.setSysvar('CVPORT', 1);
      return isCmdf ? T_SYM : NIL;
    }

    case 'MSPACE': {
      if (db.getSysvar('TILEMODE') === 0) db.setSysvar('CVPORT', 2);
      return isCmdf ? T_SYM : NIL;
    }

    case 'MODEL': {
      db.setSysvar('TILEMODE', 1);
      db.setSysvar('CTAB', 'Model');
      db.setSysvar('CVPORT', 2);
      return isCmdf ? T_SYM : NIL;
    }

    case '-COLOR':
    case 'COLOR':
    case 'COLOUR': {
      if (idx.i < args.length) {
        const tok = normToken(args[idx.i]);
        if (tok === 'T' || tok === 'TRUECOLOR') {
          idx.i++;
          const rgb = args[idx.i]?.tag === 'STR' ? args[idx.i++].value : '255,255,255';
          db.setSysvar('CECOLOR', `RGB:${rgb}`);
        } else if (tok === 'CO' || tok === 'COLORBOOK') {
          idx.i++;
          const book = args[idx.i]?.tag === 'STR' ? args[idx.i++].value : '';
          const cname = args[idx.i]?.tag === 'STR' ? args[idx.i++].value : '';
          db.setSysvar('CECOLOR', `${book}$${cname}`);
        } else {
          const raw = args[idx.i++];
          const val = raw?.tag === 'STR' ? raw.value.trim() : (isNum(raw) ? String(Math.trunc(raw.value)) : 'BYLAYER');
          if (val) db.setSysvar('CECOLOR', val.toUpperCase() === 'BYLAYER' ? 'BYLAYER' : (val.toUpperCase() === 'BYBLOCK' ? 'BYBLOCK' : val));
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'GRID': {
      if (idx.i < args.length) {
        const a = args[idx.i++];
        if (isNum(a)) {
          db.setSysvar('GRIDUNIT', [a.value, a.value]);
          db.setSysvar('GRIDMODE', 1);
        } else if (a?.tag === 'STR') {
          const t = normToken(a);
          if (t === 'ON') db.setSysvar('GRIDMODE', 1);
          else if (t === 'OFF') db.setSysvar('GRIDMODE', 0);
          else if (t === 'S' || t === 'SNAP') db.setSysvar('GRIDUNIT', [0, 0]);
          else if (t === 'M' || t === 'MAJOR') {
            const v = args[idx.i++];
            if (isNum(v)) db.setSysvar('GRIDMAJOR', Math.max(1, Math.trunc(v.value)));
          } else if (t === 'L' || t === 'LIMITS') {
            const v = normToken(args[idx.i++]);
            db.setSysvar('GRIDDISPLAY', v === 'Y' || v === 'YES' ? 2 : 0);
          } else if (Number.isFinite(Number(a.value))) {
            const n = Number(a.value);
            db.setSysvar('GRIDUNIT', [n, n]);
            db.setSysvar('GRIDMODE', 1);
          }
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case '-OSNAP':
    case 'OSNAP': {
      const OSNAP_BITS = {
        NON: 0, NONE: 0, OFF: 0,
        END: 1, ENDP: 1, ENDPOINT: 1,
        MID: 2, MIDPOINT: 2,
        CEN: 4, CENTER: 4,
        NOD: 8, NODE: 8,
        QUA: 16, QUADRANT: 16,
        INT: 32, INTERSECTION: 32,
        INS: 64, INSERTION: 64,
        PER: 128, PERPENDICULAR: 128,
        TAN: 256, TANGENT: 256,
        NEA: 512, NEAREST: 512,
        QUI: 1024, QUICK: 1024,
        APP: 2048, APPINT: 2048,
        EXT: 4096, EXTENSION: 4096,
        PAR: 8192, PARALLEL: 8192
      };
      if (idx.i < args.length) {
        const raw = args[idx.i++];
        if (isNum(raw)) {
          db.setSysvar('OSMODE', Math.trunc(raw.value));
        } else if (raw?.tag === 'STR') {
          let mask = 0;
          for (const part of raw.value.split(/[,\s]+/)) {
            const k = part.replace(/^_+/, '').toUpperCase();
            if (k && OSNAP_BITS[k] !== undefined) mask |= OSNAP_BITS[k];
          }
          db.setSysvar('OSMODE', mask);
        }
      } else {
        session.activeCommand = { name: '-OSNAP', args: [] };
        db.setSysvar('CMDACTIVE', 1);
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'CUILOAD':
    case 'MENULOAD': {
      const fname = args[idx.i]?.tag === 'STR' ? args[idx.i++].value : '';
      if (fname) {
        const base = fname.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '').toUpperCase();
        if (base && !session.menuGroups.has(base)) {
          session.menuGroups.set(base, { name: base, fileName: fname, toolbars: new Map(), menus: new Map() });
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'MENU':
    case '-MENU': {
      const fname = args[idx.i]?.tag === 'STR' ? args[idx.i++].value : '';
      if (fname) {
        const clean = fname.replace(/\.[^.\\/]+$/, '');
        db.setSysvar('MENUNAME', clean);
        const base = clean.replace(/^.*[\\/]/, '').toUpperCase();
        if (base && !session.menuGroups.has(base)) {
          session.menuGroups.set(base, { name: base, fileName: fname, toolbars: new Map(), menus: new Map() });
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'CUIUNLOAD':
    case 'MENUUNLOAD': {
      const gname = args[idx.i]?.tag === 'STR' ? args[idx.i++].value.toUpperCase() : '';
      if (gname) session.menuGroups.delete(gname);
      return isCmdf ? T_SYM : NIL;
    }

    case 'UNGROUP': {
      const ids = collectEntityIdsFromArgs(db, args, idx);
      const gDict = db.dictionaries.get(db.groupDictId);
      if (gDict && ids.length > 0) {
        const idSet = new Set(ids);
        for (const [k, entry] of [...gDict.entries.entries()]) {
          const ge = db.getEntityById(entry.enameId);
          const members = ge?.groupMembers || (ge?.dxf || []).filter(p => p[0] === 340).map(p => p[1]);
          if (members.some(mid => idSet.has(mid))) {
            if (ge) ge.deleted = true;
            gDict.entries.delete(k);
            db.modified = true;
          }
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'LAYCUR': {
      const ids = collectEntityIdsFromArgs(db, args, idx);
      const curLay = db.getSysvar('CLAYER') || '0';
      for (const id of ids) {
        const e = db.getEntityById(id);
        if (!e || e.deleted || db.isLayerLocked(getDxfValue(e.dxf, 8))) continue;
        const p8 = e.dxf.find(p => p[0] === 8);
        if (p8) p8[1] = curLay;
        else e.dxf.push([8, curLay]);
        db.modified = true;
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'LAYMCH': {
      const ids = collectEntityIdsFromArgs(db, args, idx);
      let destLay = null;
      if (idx.i < args.length) {
        const tok = args[idx.i];
        if (tok?.tag === 'STR' && (normToken(tok) === 'N' || normToken(tok) === 'NAME')) {
          idx.i++;
          destLay = args[idx.i]?.tag === 'STR' ? args[idx.i++].value : null;
        } else if (tok?.tag === 'ENAME') {
          idx.i++;
          const de = db.getEntityById(tok.id);
          if (de && !de.deleted) destLay = getDxfValue(de.dxf, 8) || '0';
        } else if (tok?.tag === 'CONS' && tok.car?.tag === 'ENAME') {
          idx.i++;
          const de = db.getEntityById(tok.car.id);
          if (de && !de.deleted) destLay = getDxfValue(de.dxf, 8) || '0';
        }
      }
      if (destLay && db.tables.LAYER.has(destLay.toUpperCase())) {
        const canonical = db.tables.LAYER.get(destLay.toUpperCase()).name;
        for (const id of ids) {
          const e = db.getEntityById(id);
          if (!e || e.deleted || db.isLayerLocked(getDxfValue(e.dxf, 8))) continue;
          const p8 = e.dxf.find(p => p[0] === 8);
          if (p8) p8[1] = canonical;
          else e.dxf.push([8, canonical]);
          db.modified = true;
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'CHSPACE': {
      const ids = collectEntityIdsFromArgs(db, args, idx);
      const ctab = db.getSysvar('CTAB') || 'Layout1';
      const findViewportForLayout = (layoutName) => {
        const up = String(layoutName || '').toUpperCase();
        return db.getTopLevelEntities().find(e =>
          e.space.toUpperCase() === up &&
          getDxfValue(e.dxf, 0) === 'VIEWPORT' &&
          (getDxfValue(e.dxf, 69) || 0) > 1
        ) || null;
      };
      for (const id of ids) {
        const ent = db.getEntityById(id);
        if (!ent || ent.deleted || db.isLayerLocked(getDxfValue(ent.dxf, 8))) continue;
        const toModel = ent.space.toUpperCase() !== 'MODEL';
        const layName = toModel ? ent.space : ctab;
        const vp = findViewportForLayout(layName);
        if (vp) {
          const pCtr = getDxfValue(vp.dxf, 10) || [0, 0, 0];
          const vpH = Math.max(1e-9, getDxfValue(vp.dxf, 41) || 8);
          const mCtr = getDxfValue(vp.dxf, 12) || [0, 0, 0];
          const mTarget = getDxfValue(vp.dxf, 17) || [0, 0, 0];
          const effMCtr = [mCtr[0] + mTarget[0], mCtr[1] + mTarget[1], (mCtr[2] || 0) + (mTarget[2] || 0)];
          const mH = Math.max(1e-9, getDxfValue(vp.dxf, 45) || vpH);
          const scale = vpH / mH;
          const twist = getDxfValue(vp.dxf, 51) || 0;
          let mat;
          if (toModel) {
            // Paper -> Model: effMCtr + (1/scale) * R(-twist) * (p - pCtr)
            const invS = 1 / scale;
            const ca = Math.cos(-twist) * invS, sa = Math.sin(-twist) * invS;
            const tx = effMCtr[0] - (ca * pCtr[0] - sa * pCtr[1]);
            const ty = effMCtr[1] - (sa * pCtr[0] + ca * pCtr[1]);
            mat = [[ca, -sa, 0, tx], [sa, ca, 0, ty], [0, 0, invS, 0], [0, 0, 0, 1]];
          } else {
            // Model -> Paper: pCtr + scale * R(twist) * (m - effMCtr)
            const ca = Math.cos(twist) * scale, sa = Math.sin(twist) * scale;
            const tx = pCtr[0] - (ca * effMCtr[0] - sa * effMCtr[1]);
            const ty = pCtr[1] - (sa * effMCtr[0] + ca * effMCtr[1]);
            mat = [[ca, -sa, 0, tx], [sa, ca, 0, ty], [0, 0, scale, 0], [0, 0, 0, 1]];
          }
          db.transformEntityByMatrix(ent, mat);
        }
        ent.space = toModel ? 'Model' : ctab;
        setDxfPair(ent.dxf, 67, toModel ? 0 : 1);
        setDxfPair(ent.dxf, 410, ent.space);
        db.modified = true;
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'EXTEND': {
      // Extend LINE or 2-vertex LWPOLYLINE ends toward nearest forward boundary edges!
      let boundIds = collectEntityIdsFromArgs(db, args, idx);
      if (boundIds.length === 0) {
        boundIds = db.getTopLevelEntities().map(e => e.id);
      }
      let targetIds = collectEntityIdsFromArgs(db, args, idx);
      const pickPts = [];
      if (targetIds.length === 0 && idx.i < args.length) {
        while (idx.i < args.length && !isEmptyStr(args[idx.i])) {
          const p = consumePointArg(db, args, idx);
          if (!p) break;
          pickPts.push(p);
        }
      }

      const getEndpoints = (ent) => {
        const ty = getDxfValue(ent.dxf, 0);
        if (ty === 'LINE') {
          const p0 = getDxfValue(ent.dxf, 10), p1 = getDxfValue(ent.dxf, 11);
          return p0 && p1 ? [[p0[0], p0[1], p0[2] || 0], [p1[0], p1[1], p1[2] || 0]] : null;
        }
        if (ty === 'LWPOLYLINE') {
          const { verts, closed, elevation } = extractLwPolyVerts(ent.dxf);
          if (!closed && verts.length >= 2) {
            const last = verts.length - 1;
            return [[verts[0].x, verts[0].y, elevation || 0], [verts[last].x, verts[last].y, elevation || 0]];
          }
        }
        if (ty === 'ARC') {
          const c = getDxfValue(ent.dxf, 10), r = getDxfValue(ent.dxf, 40) || 0;
          const sa = getDxfValue(ent.dxf, 50) || 0, ea = getDxfValue(ent.dxf, 51) || 0;
          if (c && r > 1e-9) {
            return [
              [c[0] + r * Math.cos(sa), c[1] + r * Math.sin(sa), c[2] || 0],
              [c[0] + r * Math.cos(ea), c[1] + r * Math.sin(ea), c[2] || 0]
            ];
          }
        }
        return null;
      };
      const setEndpoint = (ent, which, pt) => {
        const ty = getDxfValue(ent.dxf, 0);
        if (ty === 'LINE') {
          setDxfPair(ent.dxf, which === 0 ? 10 : 11, [pt[0], pt[1], pt[2] || 0]);
        } else if (ty === 'LWPOLYLINE') {
          const idxs = [];
          for (let i = 0; i < ent.dxf.length; i++) if (ent.dxf[i][0] === 10) idxs.push(i);
          if (idxs.length >= 2) {
            const targetIdx = which === 0 ? idxs[0] : idxs[idxs.length - 1];
            ent.dxf[targetIdx][1] = [pt[0], pt[1]];
          }
        }
      };

      const bounds = boundIds.map(id => db.getEntityById(id)).filter(Boolean);
      const extendOneEnd = (ent, endIdx) => {
        const ty = getDxfValue(ent.dxf, 0);
        if (ty === 'ARC') {
          const c = getDxfValue(ent.dxf, 10), r = getDxfValue(ent.dxf, 40) || 0;
          const sa = normAngle(getDxfValue(ent.dxf, 50) || 0);
          const ea = normAngle(getDxfValue(ent.dxf, 51) || 0);
          if (!c || r < 1e-9) return;
          const circProxy = { id: ent.id, dxf: [[0, 'CIRCLE'], [10, c], [40, r]] };
          const sweep = ea > sa ? (ea - sa) : (ea + TWO_PI - sa);
          let bestDelta = Infinity, bestAng = null;
          for (const b of bounds) {
            if (b.id === ent.id || b.deleted) continue;
            const pts = intersectEntities(circProxy, b, 0, db);
            for (const ip of pts) {
              const ang = normAngle(Math.atan2(ip[1] - c[1], ip[0] - c[0]));
              const relFromStart = normAngle(ang - sa);
              if (relFromStart > 1e-5 && relFromStart < sweep - 1e-5) continue; // inside existing arc
              const delta = endIdx === 1 ? normAngle(ang - ea) : normAngle(sa - ang);
              if (delta > 1e-5 && delta < bestDelta) {
                bestDelta = delta;
                bestAng = ang;
              }
            }
          }
          if (bestAng !== null) {
            setDxfPair(ent.dxf, endIdx === 0 ? 50 : 51, bestAng);
            db.modified = true;
          }
          return;
        }
        let pAnchor, pTip, probeEnt = ent;
        if (ty === 'LWPOLYLINE') {
          const { verts, closed, elevation } = extractLwPolyVerts(ent.dxf);
          if (closed || verts.length < 2) return;
          if (endIdx === 0) {
            if (Math.abs(verts[0].bulge || 0) > 1e-9) return;
            pAnchor = [verts[1].x, verts[1].y, elevation || 0];
            pTip = [verts[0].x, verts[0].y, elevation || 0];
          } else {
            const last = verts.length - 1;
            if (Math.abs(verts[last - 1].bulge || 0) > 1e-9) return;
            pAnchor = [verts[last - 1].x, verts[last - 1].y, elevation || 0];
            pTip = [verts[last].x, verts[last].y, elevation || 0];
          }
          probeEnt = { id: ent.id, dxf: [[0, 'LINE'], [10, pAnchor], [11, pTip]] };
        } else {
          const ends = getEndpoints(ent);
          if (!ends) return;
          pAnchor = ends[1 - endIdx];
          pTip = ends[endIdx];
        }
        const dir = vSub(pTip, pAnchor);
        const segLen = Math.hypot(dir[0], dir[1]);
        if (segLen < 1e-9) return;
        const ux = dir[0] / segLen, uy = dir[1] / segLen;
        let bestPt = null, bestDist = Infinity;
        for (const b of bounds) {
          if (b.id === ent.id || b.deleted) continue;
          const pts = intersectEntities(probeEnt, b, 1, db); // extend probe only
          for (const ip of pts) {
            const proj = (ip[0] - pTip[0]) * ux + (ip[1] - pTip[1]) * uy;
            if (proj > 1e-6 && proj < bestDist) {
              bestDist = proj;
              bestPt = ip;
            }
          }
        }
        if (bestPt) {
          setEndpoint(ent, endIdx, bestPt);
          db.modified = true;
        }
      };

      if (pickPts.length > 0) {
        for (const pt of pickPts) {
          // Find entity closest to pick point
          let bestEnt = null, bestEnd = 0, bestD = 2.0;
          for (const e of db.getTopLevelEntities()) {
            if (e.deleted || db.isLayerLocked(getDxfValue(e.dxf, 8))) continue;
            const ends = getEndpoints(e);
            if (!ends) continue;
            const d0 = dist2(pt, ends[0]), d1 = dist2(pt, ends[1]);
            if (d0 < bestD) { bestD = d0; bestEnt = e; bestEnd = 0; }
            if (d1 < bestD) { bestD = d1; bestEnt = e; bestEnd = 1; }
          }
          if (bestEnt) extendOneEnd(bestEnt, bestEnd);
        }
      } else {
        for (const tid of targetIds) {
          const t = db.getEntityById(tid);
          if (!t || t.deleted || db.isLayerLocked(getDxfValue(t.dxf, 8))) continue;
          extendOneEnd(t, 1);
          extendOneEnd(t, 0);
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'LINE': {
      let startPt = null;
      if (idx.i < args.length && isEmptyStr(args[idx.i])) {
        // AutoCAD LINE: pressing Enter at "Specify first point:" continues from LASTPOINT
        idx.i++;
        const lp = db.getSysvar('LASTPOINT');
        if (Array.isArray(lp) && lp.length >= 2) {
          startPt = ucsToWcs([lp[0], lp[1], lp[2] || 0], db.getUcs(), false);
        }
      } else {
        startPt = consumePointArg(db, args, idx);
      }
      let prev = startPt;
      const chain = startPt ? [startPt] : [];
      const created = [];
      while (prev && idx.i < args.length && !isEmptyStr(args[idx.i])) {
        if (args[idx.i]?.tag === 'STR') {
          const tok = normToken(args[idx.i]);
          if (tok === 'U' || tok === 'UNDO') {
            idx.i++;
            if (created.length > 0) {
              const lastE = created.pop();
              db.entdel(lastE.id, false);
              chain.pop();
              prev = chain[chain.length - 1];
            }
            continue;
          }
          if ((tok === 'C' || tok === 'CLOSE') && chain.length >= 3) {
            idx.i++;
            db.addEntity([[0, 'LINE'], [8, db.getSysvar('CLAYER') || '0'], [10, prev], [11, startPt]]);
            break;
          }
        }
        const next = consumePointArg(db, args, idx);
        if (!next) break;
        const e = db.addEntity([[0, 'LINE'], [8, db.getSysvar('CLAYER') || '0'], [10, prev], [11, next]]);
        created.push(e);
        chain.push(next);
        prev = next;
      }
      if (idx.i < args.length && (isEmptyStr(args[idx.i]) || isNil(args[idx.i]))) idx.i++;
      return chainIfNextCmd();
    }

    case 'PLINE': {
      const verts = []; // { pt, sw, ew, bulge }
      let closed = false;
      let arcMode = false;
      let curSw = Number(db.getSysvar('PLINEWID')) || 0;
      let curEw = curSw;
      let lastDir = [1, 0];
      const firstPt = consumePointArg(db, args, idx);
      if (firstPt) verts.push({ pt: firstPt, sw: curSw, ew: curEw, bulge: 0 });
      const readNumOpt = () => {
        if (idx.i >= args.length) return 0;
        const a = args[idx.i];
        if (isNum(a)) { idx.i++; return a.value; }
        if (a?.tag === 'STR' && Number.isFinite(parseFloat(a.value))) { idx.i++; return parseFloat(a.value); }
        return 0;
      };
      const bulgeFrom3Pts = (p1, pMid, p2) => {
        const ax = p1[0], ay = p1[1], bx = pMid[0], by = pMid[1], cx = p2[0], cy = p2[1];
        const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
        if (Math.abs(d) < 1e-12) return 0;
        const ux = ((ax * ax + ay * ay) * (by - cy) + (bx * bx + by * by) * (cy - ay) + (cx * cx + cy * cy) * (ay - by)) / d;
        const uy = ((ax * ax + ay * ay) * (cx - bx) + (bx * bx + by * by) * (ax - cx) + (cx * cx + cy * cy) * (bx - ax)) / d;
        const a1 = Math.atan2(ay - uy, ax - ux), aM = Math.atan2(by - uy, bx - ux), a2 = Math.atan2(cy - uy, cx - ux);
        const ccw12 = normAngle(a2 - a1), ccw1M = normAngle(aM - a1);
        const sweep = ccw1M < ccw12 ? ccw12 : -(TWO_PI - ccw12);
        return Math.tan(sweep / 4);
      };
      const bulgeFromTangent = (p1, tan, p2) => {
        const dx = p2[0] - p1[0], dy = p2[1] - p1[1];
        const chord = Math.hypot(dx, dy);
        if (chord < 1e-12) return 0;
        const cAng = Math.atan2(dy, dx);
        const tAng = Math.atan2(tan[1], tan[0]);
        let diff = cAng - tAng;
        while (diff > Math.PI) diff -= TWO_PI;
        while (diff < -Math.PI) diff += TWO_PI;
        return Math.tan(diff / 2);
      };
      while (verts.length > 0 && idx.i < args.length && !isEmptyStr(args[idx.i]) && !isNil(args[idx.i])) {
        if (args[idx.i]?.tag === 'STR') {
          const tok = normToken(args[idx.i]);
          if (tok === 'C' || tok === 'CLOSE' || tok === 'CL') { idx.i++; closed = true; break; }
          if (tok === 'W' || tok === 'WIDTH') {
            idx.i++;
            if (idx.i < args.length && isEmptyStr(args[idx.i])) { idx.i++; }
            else curSw = readNumOpt();
            if (idx.i < args.length && isEmptyStr(args[idx.i])) { idx.i++; curEw = curSw; }
            else curEw = (idx.i < args.length && (isNum(args[idx.i]) || (args[idx.i]?.tag === 'STR' && Number.isFinite(parseFloat(args[idx.i].value))))) ? readNumOpt() : curSw;
            db.setSysvar('PLINEWID', curEw);
            verts[verts.length - 1].sw = curSw;
            verts[verts.length - 1].ew = curEw;
            continue;
          }
          if (tok === 'H' || tok === 'HALFWIDTH') {
            idx.i++;
            if (idx.i < args.length && isEmptyStr(args[idx.i])) { idx.i++; }
            else curSw = readNumOpt() * 2;
            if (idx.i < args.length && isEmptyStr(args[idx.i])) { idx.i++; curEw = curSw; }
            else curEw = (idx.i < args.length && (isNum(args[idx.i]) || (args[idx.i]?.tag === 'STR' && Number.isFinite(parseFloat(args[idx.i].value))))) ? readNumOpt() * 2 : curSw;
            db.setSysvar('PLINEWID', curEw);
            verts[verts.length - 1].sw = curSw;
            verts[verts.length - 1].ew = curEw;
            continue;
          }
          if (tok === 'U' || tok === 'UNDO') {
            idx.i++;
            if (verts.length > 1) {
              verts.pop();
              verts[verts.length - 1].bulge = 0;
              if (verts.length >= 2) {
                const a = verts[verts.length - 2], b = verts[verts.length - 1];
                const d = vNorm(vSub(b.pt, a.pt));
                if (Math.hypot(d[0], d[1]) > 1e-9) {
                  if (Math.abs(a.bulge || 0) > 1e-9) {
                    const cAng = Math.atan2(b.pt[1] - a.pt[1], b.pt[0] - a.pt[0]);
                    const endAng = cAng + 2 * Math.atan(a.bulge);
                    lastDir = [Math.cos(endAng), Math.sin(endAng)];
                  } else {
                    lastDir = [d[0], d[1]];
                  }
                }
              } else {
                lastDir = [1, 0];
              }
            }
            continue;
          }
          if (!arcMode && (tok === 'A' || tok === 'ARC')) { idx.i++; arcMode = true; continue; }
          if (arcMode && (tok === 'A' || tok === 'ANGLE')) {
            idx.i++;
            const angDeg = readNumOpt();
            const pEnd = consumePointArg(db, args, idx);
            if (pEnd) {
              const prev = verts[verts.length - 1];
              const rad = (angDeg * Math.PI) / 180;
              const clamped = Math.max(-TWO_PI + 1e-4, Math.min(TWO_PI - 1e-4, rad));
              prev.bulge = Math.tan(clamped / 4);
              prev.sw = curSw; prev.ew = curEw;
              const chordAng = Math.atan2(pEnd[1] - prev.pt[1], pEnd[0] - prev.pt[0]);
              const endAng = chordAng + 2 * Math.atan(prev.bulge);
              lastDir = [Math.cos(endAng), Math.sin(endAng)];
              curSw = curEw;
              verts.push({ pt: pEnd, sw: curSw, ew: curEw, bulge: 0 });
            }
            continue;
          }
          if (tok === 'L' || tok === 'LINE') { idx.i++; arcMode = false; continue; }
          if (arcMode && (tok === 'S' || tok === 'SECOND')) {
            idx.i++;
            const pMid = consumePointArg(db, args, idx);
            const pEnd = consumePointArg(db, args, idx);
            if (pMid && pEnd) {
              const prev = verts[verts.length - 1];
              prev.bulge = bulgeFrom3Pts(prev.pt, pMid, pEnd);
              prev.sw = curSw; prev.ew = curEw;
              const d = vNorm(vSub(pEnd, pMid)); lastDir = [d[0], d[1]];
              curSw = curEw;
              verts.push({ pt: pEnd, sw: curSw, ew: curEw, bulge: 0 });
            }
            continue;
          }
          if (arcMode && (tok === 'D' || tok === 'DIRECTION')) {
            idx.i++;
            const dPt = consumePointArg(db, args, idx);
            if (dPt) {
              const prev = verts[verts.length - 1];
              const d = vNorm(vSub(dPt, prev.pt));
              lastDir = [d[0], d[1]];
            }
            continue;
          }
        }
        const p = consumePointArg(db, args, idx);
        if (!p) break;
        const prev = verts[verts.length - 1];
        prev.sw = curSw; prev.ew = curEw;
        if (arcMode) {
          prev.bulge = bulgeFromTangent(prev.pt, lastDir, p);
          const chordAng = Math.atan2(p[1] - prev.pt[1], p[0] - prev.pt[0]);
          const endAng = chordAng + 2 * Math.atan(prev.bulge);
          lastDir = [Math.cos(endAng), Math.sin(endAng)];
        } else {
          prev.bulge = 0;
          const d = vNorm(vSub(p, prev.pt));
          if (Math.hypot(d[0], d[1]) > 1e-9) lastDir = [d[0], d[1]];
        }
        curSw = curEw;
        verts.push({ pt: p, sw: curSw, ew: curEw, bulge: 0 });
      }
      if (verts.length >= 2) {
        const pairs = [[0, 'LWPOLYLINE'], [8, db.getSysvar('CLAYER') || '0'], [70, closed ? 1 : 0], [90, verts.length]];
        for (const v of verts) {
          pairs.push([10, [v.pt[0], v.pt[1]]]);
          if (v.sw > 0 || v.ew > 0) { pairs.push([40, v.sw]); pairs.push([41, v.ew]); }
          if (Math.abs(v.bulge) > 1e-12) pairs.push([42, v.bulge]);
        }
        db.addEntity(pairs);
      }
      if (idx.i < args.length && (isEmptyStr(args[idx.i]) || isNil(args[idx.i]))) idx.i++;
      return chainIfNextCmd();
    }

    case 'C':
    case 'CIRCLE': {
      const lay = db.getSysvar('CLAYER') || '0';
      const firstTok = (idx.i < args.length && args[idx.i]?.tag === 'STR') ? normToken(args[idx.i]) : '';
      if (firstTok === '2P') {
        idx.i++;
        const p1 = consumePointArg(db, args, idx) || [0, 0, 0];
        const p2 = consumePointArg(db, args, idx) || [p1[0] + 2, p1[1], p1[2] || 0];
        const c = [(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2, ((p1[2] || 0) + (p2[2] || 0)) / 2];
        const r = dist2(p1, p2) / 2;
        if (r > 1e-12) db.addEntity([[0, 'CIRCLE'], [8, lay], [10, c], [40, r]]);
        return isCmdf ? T_SYM : NIL;
      }
      if (firstTok === '3P') {
        idx.i++;
        const p1 = consumePointArg(db, args, idx) || [0, 0, 0];
        const p2 = consumePointArg(db, args, idx) || [10, 0, 0];
        const p3 = consumePointArg(db, args, idx) || [5, 5, 0];
        const ax = p1[0], ay = p1[1], bx = p2[0], by = p2[1], cx = p3[0], cy = p3[1];
        const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
        if (Math.abs(d) > 1e-9) {
          const ux = ((ax * ax + ay * ay) * (by - cy) + (bx * bx + by * by) * (cy - ay) + (cx * cx + cy * cy) * (ay - by)) / d;
          const uy = ((ax * ax + ay * ay) * (cx - bx) + (bx * bx + by * by) * (ax - cx) + (cx * cx + cy * cy) * (bx - ax)) / d;
          const r = Math.hypot(ax - ux, ay - uy);
          db.addEntity([[0, 'CIRCLE'], [8, lay], [10, [ux, uy, p1[2] || 0]], [40, r]]);
        }
        return isCmdf ? T_SYM : NIL;
      }
      if (firstTok === 'TTR' || firstTok === 'T') {
        idx.i++;
        const readPick = () => {
          const a = args[idx.i];
          if (a?.tag === 'ENAME') { idx.i++; return { ent: db.getEntityById(a.id), pt: null }; }
          if (a?.tag === 'CONS' && a.car?.tag === 'ENAME') {
            idx.i++;
            const pt = pointToJs(a.cdr?.tag === 'CONS' ? a.cdr.car : a.cdr);
            return { ent: db.getEntityById(a.car.id), pt: pt ? ucsToWcs(pt, db.getUcs(), false) : null };
          }
          const pt = consumePointArg(db, args, idx);
          return { ent: pt ? findNearestEntityToPoint(db, pt) : null, pt };
        };
        const pk1 = readPick();
        const pk2 = readPick();
        const rArg = args[idx.i++];
        const r = isNum(rArg) ? Math.abs(rArg.value) : (rArg?.tag === 'STR' ? Math.abs(parseFloat(rArg.value)) || 1 : 1);
        const e1 = pk1.ent, e2 = pk2.ent;
        if (e1 && e2 && r > 1e-12) {
          const t1 = getDxfValue(e1.dxf, 0), t2 = getDxfValue(e2.dxf, 0);
          const refPt = pk1.pt && pk2.pt
            ? [(pk1.pt[0] + pk2.pt[0]) / 2, (pk1.pt[1] + pk2.pt[1]) / 2, 0]
            : (pk1.pt || pk2.pt || [0, 0, 0]);
          const candidates = [];
          const getLineEq = (e) => {
            const p0 = getDxfValue(e.dxf, 10) || [0, 0, 0];
            const p1 = getDxfValue(e.dxf, 11) || [1, 0, 0];
            const dx = (getDxfValue(e.dxf, 0) === 'LINE') ? (p1[0] - p0[0]) : p1[0];
            const dy = (getDxfValue(e.dxf, 0) === 'LINE') ? (p1[1] - p0[1]) : p1[1];
            const len = Math.hypot(dx, dy) || 1;
            const nx = -dy / len, ny = dx / len;
            return { nx, ny, c: nx * p0[0] + ny * p0[1] };
          };
          const isLin = (t) => t === 'LINE' || t === 'XLINE' || t === 'RAY';
          if (isLin(t1) && isLin(t2)) {
            const l1 = getLineEq(e1), l2 = getLineEq(e2);
            const det = l1.nx * l2.ny - l1.ny * l2.nx;
            if (Math.abs(det) > 1e-9) {
              for (const s1 of [1, -1]) {
                for (const s2 of [1, -1]) {
                  const rhs1 = l1.c + s1 * r, rhs2 = l2.c + s2 * r;
                  const cx = (rhs1 * l2.ny - l1.ny * rhs2) / det;
                  const cy = (l1.nx * rhs2 - rhs1 * l2.nx) / det;
                  candidates.push([cx, cy, 0]);
                }
              }
            }
          } else if ((t1 === 'CIRCLE' || t1 === 'ARC') && (t2 === 'CIRCLE' || t2 === 'ARC')) {
            const c1 = getDxfValue(e1.dxf, 10), r1 = getDxfValue(e1.dxf, 40) || 0;
            const c2 = getDxfValue(e2.dxf, 10), r2 = getDxfValue(e2.dxf, 40) || 0;
            const d = Math.hypot(c2[0] - c1[0], c2[1] - c1[1]);
            for (const R1 of [r1 + r, Math.abs(r1 - r)]) {
              for (const R2 of [r2 + r, Math.abs(r2 - r)]) {
                if (d > 1e-9 && d <= R1 + R2 + 1e-9 && d >= Math.abs(R1 - R2) - 1e-9) {
                  const a = (R1 * R1 - R2 * R2 + d * d) / (2 * d);
                  const h = Math.sqrt(Math.max(0, R1 * R1 - a * a));
                  const xm = c1[0] + a * (c2[0] - c1[0]) / d;
                  const ym = c1[1] + a * (c2[1] - c1[1]) / d;
                  const rx = -(c2[1] - c1[1]) * (h / d), ry = (c2[0] - c1[0]) * (h / d);
                  candidates.push([xm + rx, ym + ry, 0], [xm - rx, ym - ry, 0]);
                }
              }
            }
          }
          if (candidates.length > 0) {
            candidates.sort((a, b) => dist2(a, refPt) - dist2(b, refPt));
            db.addEntity([[0, 'CIRCLE'], [8, lay], [10, candidates[0]], [40, r]]);
          }
        }
        return isCmdf ? T_SYM : NIL;
      }
      const c = consumePointArg(db, args, idx) || [0, 0, 0];
      let r = 1.0;
      if (idx.i < args.length) {
        const tok = args[idx.i]?.tag === 'STR' ? normToken(args[idx.i]) : '';
        if (tok === 'D' || tok === 'DIAMETER') {
          idx.i++;
          if (idx.i < args.length && isNum(args[idx.i])) r = Math.abs(args[idx.i++].value) / 2;
          else if (idx.i < args.length && args[idx.i]?.tag === 'STR') r = Math.abs(parseFloat(args[idx.i++].value) || 2) / 2;
          else {
            const p = consumePointArg(db, args, idx);
            if (p) r = dist3(c, p) / 2;
          }
        } else if (isNum(args[idx.i])) {
          r = Math.abs(args[idx.i++].value);
        } else {
          const p = consumePointArg(db, args, idx);
          if (p) r = dist3(c, p);
        }
      }
      db.addEntity([[0, 'CIRCLE'], [8, lay], [10, c], [40, r]]);
      return chainIfNextCmd();
    }

    case 'ARC': {
      const lay = db.getSysvar('CLAYER') || '0';
      const emitCenterStartArc = (c, p1) => {
        const r = dist2(c, p1);
        let sa = normAngle(Math.atan2(p1[1] - c[1], p1[0] - c[0]));
        let ea;
        const optTok = (idx.i < args.length && args[idx.i]?.tag === 'STR') ? normToken(args[idx.i]) : '';
        if (optTok === 'A' || optTok === 'ANGLE') {
          idx.i++;
          const angArg = args[idx.i++];
          const deg = isNum(angArg) ? angArg.value : (angArg?.tag === 'STR' ? parseFloat(angArg.value) || 90 : 90);
          const rad = deg * Math.PI / 180;
          if (rad >= 0) { ea = normAngle(sa + rad); } else { ea = sa; sa = normAngle(sa + rad); }
        } else if (optTok === 'L' || optTok === 'LENGTH') {
          idx.i++;
          const lenArg = args[idx.i++];
          const chord = isNum(lenArg) ? lenArg.value : (lenArg?.tag === 'STR' ? parseFloat(lenArg.value) || r : r);
          const ratio = Math.max(-1, Math.min(1, Math.abs(chord) / Math.max(2 * r, 1e-9)));
          const rad = 2 * Math.asin(ratio);
          if (chord >= 0) { ea = normAngle(sa + rad); } else { ea = sa; sa = normAngle(sa - rad); }
        } else {
          const p2 = consumePointArg(db, args, idx) || [c[0], c[1] + 10, 0];
          ea = normAngle(Math.atan2(p2[1] - c[1], p2[0] - c[0]));
        }
        db.addEntity([[0, 'ARC'], [8, lay], [10, c], [40, r], [50, sa], [51, ea]]);
      };
      if (idx.i < args.length && args[idx.i]?.tag === 'STR' && (normToken(args[idx.i]) === 'C' || normToken(args[idx.i]) === 'CENTER')) {
        idx.i++;
        const c = consumePointArg(db, args, idx) || [0, 0, 0];
        const p1 = consumePointArg(db, args, idx) || [c[0] + 10, c[1], 0];
        emitCenterStartArc(c, p1);
      } else {
        const p1 = consumePointArg(db, args, idx) || [0, 0, 0];
        const tok2 = (idx.i < args.length && args[idx.i]?.tag === 'STR') ? normToken(args[idx.i]) : '';
        if (tok2 === 'C' || tok2 === 'CENTER') {
          idx.i++;
          const c = consumePointArg(db, args, idx) || [p1[0] - 10, p1[1], 0];
          emitCenterStartArc(c, p1);
        } else if (tok2 === 'E' || tok2 === 'END') {
          idx.i++;
          const p2 = consumePointArg(db, args, idx) || [p1[0] + 10, p1[1], 0];
          const tok3 = (idx.i < args.length && args[idx.i]?.tag === 'STR') ? normToken(args[idx.i]) : '';
          const dx = p2[0] - p1[0], dy = p2[1] - p1[1];
          const chord = Math.hypot(dx, dy);
          if (chord > 1e-12) {
            const mx = (p1[0] + p2[0]) / 2, my = (p1[1] + p2[1]) / 2;
            const nx = -dy / chord, ny = dx / chord; // left normal of p1->p2
            if (tok3 === 'R' || tok3 === 'RADIUS') {
              idx.i++;
              const rArg = args[idx.i++];
              const rSigned = isNum(rArg) ? rArg.value : (rArg?.tag === 'STR' ? parseFloat(rArg.value) || chord : chord);
              const r = Math.max(Math.abs(rSigned), chord / 2);
              const h = Math.sqrt(Math.max(0, r * r - (chord / 2) * (chord / 2)));
              // Positive radius: minor CCW arc from p1 to p2 (center to left); negative: major CCW arc (center to right)
              const sign = rSigned >= 0 ? 1 : -1;
              const c = [mx + sign * nx * h, my + sign * ny * h, p1[2] || 0];
              const sa = normAngle(Math.atan2(p1[1] - c[1], p1[0] - c[0]));
              const ea = normAngle(Math.atan2(p2[1] - c[1], p2[0] - c[0]));
              db.addEntity([[0, 'ARC'], [8, lay], [10, c], [40, r], [50, sa], [51, ea]]);
            } else if (tok3 === 'A' || tok3 === 'ANGLE') {
              idx.i++;
              const aArg = args[idx.i++];
              const deg = isNum(aArg) ? aArg.value : (aArg?.tag === 'STR' ? parseFloat(aArg.value) || 90 : 90);
              const rad = deg * Math.PI / 180;
              const half = Math.abs(rad) / 2;
              if (Math.sin(half) > 1e-9) {
                const r = (chord / 2) / Math.sin(half);
                const h = (chord / 2) / Math.tan(half);
                const sign = rad >= 0 ? 1 : -1;
                const c = [mx + sign * nx * h, my + sign * ny * h, p1[2] || 0];
                const a1 = normAngle(Math.atan2(p1[1] - c[1], p1[0] - c[0]));
                const a2 = normAngle(Math.atan2(p2[1] - c[1], p2[0] - c[0]));
                db.addEntity([[0, 'ARC'], [8, lay], [10, c], [40, r], [50, rad >= 0 ? a1 : a2], [51, rad >= 0 ? a2 : a1]]);
              }
            } else if (tok3 === 'D' || tok3 === 'DIRECTION') {
              idx.i++;
              let dirRad = 0;
              if (idx.i < args.length && isNum(args[idx.i])) dirRad = args[idx.i++].value * Math.PI / 180;
              else {
                const dp = consumePointArg(db, args, idx);
                if (dp) dirRad = Math.atan2(dp[1] - p1[1], dp[0] - p1[0]);
              }
              // Center lies on perpendicular to tangent at p1 and perpendicular bisector of p1-p2
              const tx = Math.cos(dirRad), ty = Math.sin(dirRad);
              const cross = tx * dy - ty * dx; // >0 => CCW arc (center to left of tangent)
              if (Math.abs(cross) > 1e-9) {
                const tNorm = [-ty, tx];
                // Solve p1 + s*tNorm lies on bisector: dot((p1 + s*tNorm) - M, (dx, dy)) = 0
                const denom = tNorm[0] * dx + tNorm[1] * dy;
                if (Math.abs(denom) > 1e-9) {
                  const s = ((mx - p1[0]) * dx + (my - p1[1]) * dy) / denom;
                  const c = [p1[0] + s * tNorm[0], p1[1] + s * tNorm[1], p1[2] || 0];
                  const r = Math.hypot(p1[0] - c[0], p1[1] - c[1]);
                  const a1 = normAngle(Math.atan2(p1[1] - c[1], p1[0] - c[0]));
                  const a2 = normAngle(Math.atan2(p2[1] - c[1], p2[0] - c[0]));
                  db.addEntity([[0, 'ARC'], [8, lay], [10, c], [40, r], [50, cross >= 0 ? a1 : a2], [51, cross >= 0 ? a2 : a1]]);
                }
              }
            } else {
              // Start-End-Center (default center prompt after End)
              const c = consumePointArg(db, args, idx) || [mx, my, p1[2] || 0];
              const r = dist2(c, p1);
              const sa = normAngle(Math.atan2(p1[1] - c[1], p1[0] - c[0]));
              const ea = normAngle(Math.atan2(p2[1] - c[1], p2[0] - c[0]));
              db.addEntity([[0, 'ARC'], [8, lay], [10, c], [40, r], [50, sa], [51, ea]]);
            }
          }
        } else {
          // 3-point arc
          const p2 = consumePointArg(db, args, idx) || [5, 5, 0];
          const p3 = consumePointArg(db, args, idx) || [10, 0, 0];
          const ax = p1[0], ay = p1[1], bx = p2[0], by = p2[1], cx = p3[0], cy = p3[1];
          const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
          if (Math.abs(d) > 1e-9) {
            const ux = ((ax * ax + ay * ay) * (by - cy) + (bx * bx + by * by) * (cy - ay) + (cx * cx + cy * cy) * (ay - by)) / d;
            const uy = ((ax * ax + ay * ay) * (cx - bx) + (bx * bx + by * by) * (ax - cx) + (cx * cx + cy * cy) * (bx - ax)) / d;
            const r = Math.hypot(ax - ux, ay - uy);
            const a1 = normAngle(Math.atan2(ay - uy, ax - ux));
            const a2 = normAngle(Math.atan2(by - uy, bx - ux));
            const a3 = normAngle(Math.atan2(cy - uy, cx - ux));
            const ccw = normAngle(a2 - a1) < normAngle(a3 - a1);
            db.addEntity([[0, 'ARC'], [8, lay], [10, [ux, uy, 0]], [40, r], [50, ccw ? a1 : a3], [51, ccw ? a3 : a1]]);
          }
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'RECTANG':
    case 'RECTANGLE': {
      const lay = db.getSysvar('CLAYER') || '0';
      let widthConst = 0, filletR = 0, cham1 = 0, cham2 = 0, rotDeg = 0;
      while (idx.i < args.length && args[idx.i]?.tag === 'STR') {
        const t = normToken(args[idx.i]);
        if (t === 'W' || t === 'WIDTH') { idx.i++; if (isNum(args[idx.i])) widthConst = args[idx.i++].value; }
        else if (t === 'F' || t === 'FILLET') { idx.i++; if (isNum(args[idx.i])) filletR = Math.max(0, args[idx.i++].value); cham1 = cham2 = 0; }
        else if (t === 'C' || t === 'CHAMFER') {
          idx.i++;
          if (isNum(args[idx.i])) cham1 = Math.max(0, args[idx.i++].value);
          if (isNum(args[idx.i])) cham2 = Math.max(0, args[idx.i++].value);
          else cham2 = cham1;
          filletR = 0;
        } else if (t === 'E' || t === 'ELEVATION' || t === 'T' || t === 'THICKNESS') { idx.i += 2; }
        else break;
      }
      const p1 = consumePointArg(db, args, idx) || [0, 0, 0];
      let dx = 10, dy = 10;
      while (idx.i < args.length && args[idx.i]?.tag === 'STR') {
        const t = normToken(args[idx.i]);
        if (t === 'R' || t === 'ROTATION') {
          idx.i++;
          if (isNum(args[idx.i])) rotDeg = args[idx.i++].value;
          else if (args[idx.i]?.tag === 'STR' && Number.isFinite(parseFloat(args[idx.i].value))) rotDeg = parseFloat(args[idx.i++].value);
        } else if (t === 'D' || t === 'DIMENSIONS') {
          idx.i++;
          const w = isNum(args[idx.i]) ? args[idx.i++].value : 10;
          const h = isNum(args[idx.i]) ? args[idx.i++].value : 10;
          const dir = consumePointArg(db, args, idx);
          dx = (dir && dir[0] < p1[0] ? -1 : 1) * w;
          dy = (dir && dir[1] < p1[1] ? -1 : 1) * h;
          break;
        } else if (t === 'A' || t === 'AREA') {
          idx.i++;
          const area = isNum(args[idx.i]) ? args[idx.i++].value : 100;
          const mode = args[idx.i]?.tag === 'STR' ? normToken(args[idx.i++]) : 'L';
          const dimVal = isNum(args[idx.i]) ? args[idx.i++].value : 10;
          if (mode.startsWith('W')) { dy = dimVal; dx = dimVal > 1e-9 ? area / dimVal : 10; }
          else { dx = dimVal; dy = dimVal > 1e-9 ? area / dimVal : 10; }
          break;
        } else break;
      }
      if (idx.i < args.length && args[idx.i]?.tag === 'CONS') {
        const p2 = consumePointArg(db, args, idx);
        if (p2) {
          const rad = -rotDeg * Math.PI / 180;
          const rx = p2[0] - p1[0], ry = p2[1] - p1[1];
          dx = rx * Math.cos(rad) - ry * Math.sin(rad);
          dy = rx * Math.sin(rad) + ry * Math.cos(rad);
        }
      }
      const x0 = Math.min(0, dx), x1 = Math.max(0, dx), y0 = Math.min(0, dy), y1 = Math.max(0, dy);
      const wAbs = x1 - x0, hAbs = y1 - y0;
      const rad = rotDeg * Math.PI / 180, ca = Math.cos(rad), sa = Math.sin(rad);
      const toW = (lx, ly) => [p1[0] + lx * ca - ly * sa, p1[1] + lx * sa + ly * ca];
      const pairs = [[0, 'LWPOLYLINE'], [8, lay], [70, 1]];
      if (widthConst > 0) pairs.push([43, widthConst]);
      if (filletR > 1e-7 && filletR * 2 <= Math.min(wAbs, hAbs) + 1e-6) {
        const r = filletR, b = Math.tan(Math.PI / 8);
        pairs.push([90, 8],
          [10, toW(x0 + r, y0)], [10, toW(x1 - r, y0)], [42, b],
          [10, toW(x1, y0 + r)], [10, toW(x1, y1 - r)], [42, b],
          [10, toW(x1 - r, y1)], [10, toW(x0 + r, y1)], [42, b],
          [10, toW(x0, y1 - r)], [10, toW(x0, y0 + r)], [42, b]
        );
      } else if ((cham1 > 1e-7 || cham2 > 1e-7) && (cham1 + cham2) <= Math.min(wAbs, hAbs) + 1e-6) {
        pairs.push([90, 8],
          [10, toW(x0 + cham1, y0)], [10, toW(x1 - cham1, y0)],
          [10, toW(x1, y0 + cham2)], [10, toW(x1, y1 - cham2)],
          [10, toW(x1 - cham1, y1)], [10, toW(x0 + cham1, y1)],
          [10, toW(x0, y1 - cham2)], [10, toW(x0, y0 + cham2)]
        );
      } else {
        pairs.push([90, 4], [10, toW(x0, y0)], [10, toW(x1, y0)], [10, toW(x1, y1)], [10, toW(x0, y1)]);
      }
      db.addEntity(pairs);
      return chainIfNextCmd();
    }

    case 'POLYGON': {
      const lay = db.getSysvar('CLAYER') || '0';
      const defaultSides = Math.max(3, Math.trunc(Number(db.getSysvar('POLYSIDES')) || 4));
      let sides = defaultSides;
      if (idx.i < args.length && isNum(args[idx.i])) {
        sides = Math.max(3, Math.min(1024, Math.trunc(args[idx.i++].value)));
        db.setSysvar('POLYSIDES', sides);
      } else if (idx.i < args.length && args[idx.i]?.tag === 'STR' && args[idx.i].value.trim() === '') {
        idx.i++;
      }
      if (idx.i < args.length && args[idx.i]?.tag === 'STR' && normToken(args[idx.i]).startsWith('E')) {
        idx.i++;
        const e1 = consumePointArg(db, args, idx) || [0, 0, 0];
        const e2 = consumePointArg(db, args, idx) || [e1[0] + 10, e1[1], 0];
        const sideLen = dist2(e1, e2);
        const edgeAng = Math.atan2(e2[1] - e1[1], e2[0] - e1[0]);
        const extTurn = TWO_PI / sides;
        const pairs = [[0, 'LWPOLYLINE'], [8, lay], [70, 1], [90, sides]];
        let cx = e1[0], cy = e1[1], ang = edgeAng;
        for (let k = 0; k < sides; k++) {
          pairs.push([10, [cx, cy]]);
          cx += sideLen * Math.cos(ang);
          cy += sideLen * Math.sin(ang);
          ang += extTurn;
        }
        db.addEntity(pairs);
        return isCmdf ? T_SYM : NIL;
      }
      const center = consumePointArg(db, args, idx) || [0, 0, 0];
      let circum = false;
      if (idx.i < args.length && args[idx.i]?.tag === 'STR') {
        circum = normToken(args[idx.i++]).startsWith('C');
      }
      let r = 10;
      if (idx.i < args.length) {
        if (isNum(args[idx.i])) r = args[idx.i++].value;
        else { const rp = consumePointArg(db, args, idx); if (rp) r = dist2(center, rp); }
      }
      if (circum) r = r / Math.cos(Math.PI / sides);
      const pairs = [[0, 'LWPOLYLINE'], [8, lay], [70, 1], [90, sides]];
      for (let k = 0; k < sides; k++) {
        const a = (TWO_PI * k) / sides;
        pairs.push([10, [center[0] + r * Math.cos(a), center[1] + r * Math.sin(a)]]);
      }
      db.addEntity(pairs);
      return isCmdf ? T_SYM : NIL;
    }

    case 'ELLIPSE': {
      const lay = db.getSysvar('CLAYER') || '0';
      let isArc = false;
      if (idx.i < args.length && args[idx.i]?.tag === 'STR' && (normToken(args[idx.i]) === 'A' || normToken(args[idx.i]) === 'ARC')) {
        isArc = true;
        idx.i++;
      }
      let center, majEnd;
      if (idx.i < args.length && args[idx.i]?.tag === 'STR' && (normToken(args[idx.i]) === 'C' || normToken(args[idx.i]) === 'CENTER')) {
        idx.i++;
        center = consumePointArg(db, args, idx) || [0, 0, 0];
        majEnd = consumePointArg(db, args, idx) || [center[0] + 10, center[1], 0];
      } else {
        const p1 = consumePointArg(db, args, idx) || [0, 0, 0];
        const p2 = consumePointArg(db, args, idx) || [20, 0, 0];
        center = [(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2, ((p1[2] || 0) + (p2[2] || 0)) / 2];
        majEnd = p2;
      }
      let majVec = vSub(majEnd, center);
      let aLen = Math.hypot(majVec[0], majVec[1]) || 10;
      let minorDist = aLen * 0.5;
      if (idx.i < args.length && args[idx.i]?.tag === 'STR' && (normToken(args[idx.i]) === 'R' || normToken(args[idx.i]) === 'ROTATION')) {
        idx.i++;
        const rotDeg = isNum(args[idx.i]) ? args[idx.i++].value : (args[idx.i]?.tag === 'STR' ? parseFloat(args[idx.i++].value) || 60 : 60);
        minorDist = Math.max(1e-4, aLen * Math.abs(Math.cos(rotDeg * Math.PI / 180)));
      } else if (idx.i < args.length && isNum(args[idx.i])) {
        minorDist = Math.abs(args[idx.i++].value);
      } else {
        const mp = consumePointArg(db, args, idx);
        if (mp) minorDist = dist2(center, mp);
      }
      let ratio = minorDist / aLen;
      let swapped = false;
      // AutoCAD DXF invariant: group 40 (ratio) <= 1.0 — swap major/minor axes if minorDist > aLen!
      if (ratio > 1.0 + 1e-9) {
        const perp = [-majVec[1] / aLen * minorDist, majVec[0] / aLen * minorDist, 0];
        majVec = perp;
        ratio = aLen / minorDist;
        aLen = minorDist;
        swapped = true;
      }
      ratio = Math.min(1.0, Math.max(1e-4, ratio));
      let uStart = 0.0, uEnd = TWO_PI;
      if (isArc) {
        const majAng = Math.atan2(majVec[1], majVec[0]);
        const readEllParam = (asParam) => {
          if (idx.i >= args.length) return null;
          let rawRad;
          if (isNum(args[idx.i])) rawRad = args[idx.i++].value * Math.PI / 180;
          else if (args[idx.i]?.tag === 'STR' && Number.isFinite(parseFloat(args[idx.i].value))) rawRad = parseFloat(args[idx.i++].value) * Math.PI / 180;
          else {
            const pt = consumePointArg(db, args, idx);
            if (!pt) return null;
            rawRad = Math.atan2(pt[1] - center[1], pt[0] - center[0]);
          }
          const rel = normAngle(rawRad - majAng);
          return asParam ? rel : normAngle(Math.atan2(Math.sin(rel) / ratio, Math.cos(rel)));
        };
        let pMode = false;
        if (idx.i < args.length && args[idx.i]?.tag === 'STR' && (normToken(args[idx.i]) === 'P' || normToken(args[idx.i]) === 'PARAMETER')) {
          pMode = true; idx.i++;
        }
        const sVal = readEllParam(pMode);
        if (sVal !== null) uStart = sVal;
        if (idx.i < args.length && args[idx.i]?.tag === 'STR') {
          const t2 = normToken(args[idx.i]);
          if (t2 === 'I' || t2 === 'INCLUDED') {
            idx.i++;
            const incDeg = isNum(args[idx.i]) ? args[idx.i++].value : (args[idx.i]?.tag === 'STR' ? parseFloat(args[idx.i++].value) || 90 : 90);
            const incRad = incDeg * Math.PI / 180;
            uEnd = normAngle(uStart + incRad);
            if (Math.abs(incRad) >= TWO_PI - 1e-9) uEnd = uStart + TWO_PI;
          } else if (t2 === 'P' || t2 === 'PARAMETER') {
            idx.i++;
            const eVal = readEllParam(true);
            if (eVal !== null) uEnd = eVal;
          } else {
            const eVal = readEllParam(false);
            if (eVal !== null) uEnd = eVal;
          }
        } else {
          const eVal = readEllParam(false);
          if (eVal !== null) uEnd = eVal;
        }
        if (uEnd <= uStart) uEnd += TWO_PI;
      }
      db.addEntity([[0, 'ELLIPSE'], [8, lay], [10, center], [11, majVec], [40, ratio], [41, uStart], [42, uEnd]]);
      return isCmdf ? T_SYM : NIL;
    }

    case 'SPLINE': {
      const lay = db.getSysvar('CLAYER') || '0';
      if (idx.i < args.length && args[idx.i]?.tag === 'STR' && (normToken(args[idx.i]) === 'O' || normToken(args[idx.i]) === 'OBJECT')) {
        idx.i++;
        const ids = collectEntityIdsFromArgs(db, args, idx);
        for (const id of ids) {
          const e = db.getEntityById(id);
          if (!e || e.deleted || db.isLayerLocked(getDxfValue(e.dxf, 8))) continue;
          const et = getDxfValue(e.dxf, 0);
          let pts = [], closed = false;
          if (et === 'LWPOLYLINE') {
            const info = extractLwPolyVerts(e.dxf);
            pts = info.verts.map(v => [v.x, v.y, info.elevation || 0]);
            closed = info.closed;
          } else if (et === 'POLYLINE') {
            closed = ((getDxfValue(e.dxf, 70) || 0) & 1) !== 0;
            for (const sid of (e.subentities || [])) {
              const s = db.getEntityById(sid);
              if (s && !s.deleted && getDxfValue(s.dxf, 0) === 'VERTEX') pts.push(getDxfValue(s.dxf, 10) || [0, 0, 0]);
            }
          }
          if (pts.length >= 2) {
            if (closed && dist2(pts[0], pts[pts.length - 1]) > 1e-6) pts.push([...pts[0]]);
            const deg = Math.min(3, pts.length - 1);
            const nCtrl = pts.length;
            const nKnots = nCtrl + deg + 1;
            const pairs = [[0, 'SPLINE'], [8, getDxfValue(e.dxf, 8) || lay], [70, closed ? 11 : 8], [71, deg], [72, nKnots], [73, nCtrl]];
            for (let k = 0; k < nKnots; k++) {
              const kv = k <= deg ? 0 : (k >= nCtrl ? (nCtrl - deg) : (k - deg));
              pairs.push([40, kv]);
            }
            for (const p of pts) pairs.push([10, p]);
            db.addEntity(pairs, { space: e.space });
            db.entdel(e.id, false);
          }
        }
        return isCmdf ? T_SYM : NIL;
      }
      const pts = [];
      let closed = false;
      while (idx.i < args.length && !isEmptyStr(args[idx.i])) {
        if (args[idx.i]?.tag === 'STR') {
          const t = normToken(args[idx.i]);
          if (t === 'C' || t === 'CLOSE') { closed = true; idx.i++; break; }
          if (t === 'U' || t === 'UNDO') { pts.pop(); idx.i++; continue; }
          if (t === 'M' || t === 'METHOD' || t === 'K' || t === 'KNOTS' || t === 'D' || t === 'DEGREE') {
            idx.i += 2; continue;
          }
        }
        const p = consumePointArg(db, args, idx);
        if (!p) break;
        pts.push(p);
      }
      if (pts.length >= 2) {
        if (closed && dist2(pts[0], pts[pts.length - 1]) > 1e-6) pts.push([...pts[0]]);
        const deg = Math.min(3, pts.length - 1);
        const nCtrl = pts.length;
        const nKnots = nCtrl + deg + 1;
        const pairs = [[0, 'SPLINE'], [8, lay], [70, closed ? 11 : 8], [71, deg], [72, nKnots], [73, nCtrl]];
        for (let k = 0; k < nKnots; k++) {
          const kv = k <= deg ? 0 : (k >= nCtrl ? (nCtrl - deg) : (k - deg));
          pairs.push([40, kv]);
        }
        for (const p of pts) pairs.push([10, p]);
        db.addEntity(pairs);
      }
      if (idx.i < args.length && (isEmptyStr(args[idx.i]) || isNil(args[idx.i]))) idx.i++;
      return chainIfNextCmd();
    }

    case 'POINT': {
      const p = consumePointArg(db, args, idx) || [0, 0, 0];
      db.addEntity([[0, 'POINT'], [8, db.getSysvar('CLAYER') || '0'], [10, p]]);
      return isCmdf ? T_SYM : NIL;
    }

    case '-TEXT':
    case 'TEXT':
    case 'DTEXT': {
      const lay = db.getSysvar('CLAYER') || '0';
      let jH = 0, jV = 0;
      let styleName = db.getSysvar('TEXTSTYLE') || 'Standard';
      const justTable = {
        L: [0, 0], LEFT: [0, 0], C: [1, 0], CENTER: [1, 0], R: [2, 0], RIGHT: [2, 0],
        A: [3, 0], ALIGN: [3, 0], M: [4, 0], MIDDLE: [4, 0], F: [5, 0], FIT: [5, 0],
        TL: [0, 3], TC: [1, 3], TR: [2, 3], ML: [0, 2], MC: [1, 2], MR: [2, 2],
        BL: [0, 1], BC: [1, 1], BR: [2, 1]
      };
      while (idx.i < args.length && args[idx.i]?.tag === 'STR') {
        const tok = normToken(args[idx.i]);
        if (tok === 'J' || tok === 'JUSTIFY') {
          idx.i++;
          if (idx.i < args.length && args[idx.i]?.tag === 'STR') {
            const jk = normToken(args[idx.i++]);
            if (jk in justTable) [jH, jV] = justTable[jk];
          }
        } else if (tok === 'S' || tok === 'STYLE') {
          idx.i++;
          if (idx.i < args.length && args[idx.i]?.tag === 'STR') styleName = args[idx.i++].value;
        } else if (tok in justTable && tok !== 'L' && tok !== 'R') {
          [jH, jV] = justTable[tok];
          idx.i++;
        } else break;
      }
      const p = consumePointArg(db, args, idx) || [0, 0, 0];
      let p2 = p;
      if (jH === 3 || jH === 5) p2 = consumePointArg(db, args, idx) || p;
      const stRec = db.tables.STYLE.get(styleName.toUpperCase());
      const fixedH = stRec ? Number(getDxfValue(stRec.dxf, 40) || 0) : 0;
      let h = fixedH > 0 ? fixedH : (db.getSysvar('TEXTSIZE') || 2.5);
      if (fixedH <= 0 && jH !== 3) {
        if (idx.i < args.length && isNum(args[idx.i])) h = args[idx.i++].value;
        else if (idx.i < args.length && isEmptyStr(args[idx.i])) idx.i++;
      }
      let rotDeg = 0;
      if (jH !== 3 && jH !== 5) {
        if (idx.i < args.length && isNum(args[idx.i])) rotDeg = args[idx.i++].value;
        else if (idx.i < args.length && isEmptyStr(args[idx.i])) idx.i++;
      }
      const str = idx.i < args.length && args[idx.i]?.tag === 'STR' ? args[idx.i++].value : '';
      db.addEntity([[0, 'TEXT'], [8, lay], [7, styleName], [10, p], [11, p2], [40, h], [50, rotDeg * Math.PI / 180], [72, jH], [73, jV], [1, str]]);
      return chainIfNextCmd();
    }

    case 'MTEXT':
    case '-MTEXT': {
      const lay = db.getSysvar('CLAYER') || '0';
      const p1 = consumePointArg(db, args, idx) || [0, 0, 0];
      let width = 0, height = db.getSysvar('TEXTSIZE') || 2.5, rotRad = 0, attach = 1;
      let styleName = db.getSysvar('TEXTSTYLE') || 'Standard';
      let lineSpacing = null;
      const justMap = { TL: 1, TC: 2, TR: 3, ML: 4, MC: 5, MR: 6, BL: 7, BC: 8, BR: 9 };
      while (idx.i < args.length && args[idx.i]?.tag === 'STR') {
        const tok = normToken(args[idx.i]);
        if (tok === 'W' || tok === 'WIDTH') {
          idx.i++;
          if (idx.i < args.length) {
            if (isNum(args[idx.i])) width = args[idx.i++].value;
            else if (args[idx.i]?.tag === 'STR' && Number.isFinite(parseFloat(args[idx.i].value))) width = parseFloat(args[idx.i++].value);
          }
        } else if (tok === 'H' || tok === 'HEIGHT') {
          idx.i++;
          if (idx.i < args.length) {
            if (isNum(args[idx.i])) height = args[idx.i++].value;
            else if (args[idx.i]?.tag === 'STR' && Number.isFinite(parseFloat(args[idx.i].value))) height = parseFloat(args[idx.i++].value);
          }
        } else if (tok === 'R' || tok === 'ROTATION') {
          idx.i++;
          if (idx.i < args.length) {
            if (isNum(args[idx.i])) rotRad = args[idx.i++].value * Math.PI / 180;
            else if (args[idx.i]?.tag === 'STR' && Number.isFinite(parseFloat(args[idx.i].value))) rotRad = parseFloat(args[idx.i++].value) * Math.PI / 180;
          }
        } else if (tok === 'J' || tok === 'JUSTIFY') {
          idx.i++;
          if (idx.i < args.length && args[idx.i]?.tag === 'STR') {
            const jv = normToken(args[idx.i++]);
            if (jv in justMap) attach = justMap[jv];
          }
        } else if (tok === 'S' || tok === 'STYLE') {
          idx.i++;
          if (idx.i < args.length && args[idx.i]?.tag === 'STR') styleName = args[idx.i++].value;
        } else if (tok === 'LS' || tok === 'LINESPACING') {
          idx.i++;
          if (idx.i < args.length && args[idx.i]?.tag === 'STR' && !Number.isFinite(parseFloat(args[idx.i].value))) idx.i++; // At least / Exact
          if (idx.i < args.length && isNum(args[idx.i])) lineSpacing = args[idx.i++].value;
        } else break;
      }
      if (idx.i < args.length && args[idx.i]?.tag === 'CONS') {
        const p2 = consumePointArg(db, args, idx);
        if (p2 && width === 0) width = Math.abs(p2[0] - p1[0]);
      }
      const lines = [];
      while (idx.i < args.length && !isEmptyStr(args[idx.i])) {
        if (args[idx.i]?.tag === 'STR') lines.push(args[idx.i++].value);
        else break;
      }
      const pairs = [[0, 'MTEXT'], [8, lay], [7, styleName], [10, p1], [40, height], [41, width], [50, rotRad], [71, attach]];
      if (lineSpacing !== null) pairs.push([44, lineSpacing]);
      const fullTxt = lines.join('\\P');
      if (fullTxt.length > 250) {
        let pos = 0;
        while (fullTxt.length - pos > 250) {
          pairs.push([3, fullTxt.slice(pos, pos + 250)]);
          pos += 250;
        }
        pairs.push([1, fullTxt.slice(pos)]);
      } else {
        pairs.push([1, fullTxt]);
      }
      db.addEntity(pairs);
      return isCmdf ? T_SYM : NIL;
    }

    case 'DONUT':
    case 'DOUGHNUT': {
      const lay = db.getSysvar('CLAYER') || '0';
      let idia = Number(db.getSysvar('DONUTID') ?? 0.5);
      if (idx.i < args.length && isNum(args[idx.i])) idia = args[idx.i++].value;
      else if (idx.i < args.length && isEmptyStr(args[idx.i])) idx.i++;
      let odia = Number(db.getSysvar('DONUTOD') ?? 1.0);
      if (idx.i < args.length && isNum(args[idx.i])) odia = args[idx.i++].value;
      else if (idx.i < args.length && isEmptyStr(args[idx.i])) idx.i++;
      db.setSysvar('DONUTID', idia);
      db.setSysvar('DONUTOD', odia);
      const r = (idia + odia) / 4;
      const w = Math.max(0, (odia - idia) / 2);
      while (idx.i < args.length && !isEmptyStr(args[idx.i])) {
        const c = consumePointArg(db, args, idx);
        if (!c) break;
        db.addEntity([
          [0, 'LWPOLYLINE'], [8, lay], [70, 1], [43, w], [90, 2],
          [10, [c[0] - r, c[1]]], [42, 1.0], [10, [c[0] + r, c[1]]], [42, 1.0]
        ]);
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'XLINE':
    case 'RAY': {
      const lay = db.getSysvar('CLAYER') || '0';
      if (cmdName === 'XLINE' && idx.i < args.length && args[idx.i]?.tag === 'STR') {
        const opt = normToken(args[idx.i]);
        if (opt === 'H' || opt === 'HOR' || opt === 'V' || opt === 'VER') {
          idx.i++;
          const dir = (opt === 'H' || opt === 'HOR') ? [1, 0, 0] : [0, 1, 0];
          let added = 0;
          while (idx.i < args.length && !isEmptyStr(args[idx.i])) {
            const p = consumePointArg(db, args, idx);
            if (!p) break;
            db.addEntity([[0, 'XLINE'], [8, lay], [10, p], [11, dir]]);
            added++;
          }
          if (added === 0) db.addEntity([[0, 'XLINE'], [8, lay], [10, [0, 0, 0]], [11, dir]]);
          return isCmdf ? T_SYM : NIL;
        }
        if (opt === 'A' || opt === 'ANG') {
          idx.i++;
          const deg = (idx.i < args.length && isNum(args[idx.i])) ? args[idx.i++].value : 0;
          const rad = (deg * Math.PI) / 180;
          const dir = [Math.cos(rad), Math.sin(rad), 0];
          let added = 0;
          while (idx.i < args.length && !isEmptyStr(args[idx.i])) {
            const p = consumePointArg(db, args, idx);
            if (!p) break;
            db.addEntity([[0, 'XLINE'], [8, lay], [10, p], [11, dir]]);
            added++;
          }
          if (added === 0) db.addEntity([[0, 'XLINE'], [8, lay], [10, [0, 0, 0]], [11, dir]]);
          return isCmdf ? T_SYM : NIL;
        }
        if (opt === 'B' || opt === 'BISECT') {
          idx.i++;
          const pv = consumePointArg(db, args, idx) || [0, 0, 0];
          const p1 = consumePointArg(db, args, idx) || [pv[0] + 1, pv[1], 0];
          const p2 = consumePointArg(db, args, idx) || [pv[0], pv[1] + 1, 0];
          const u1 = vNorm(vSub(p1, pv));
          const u2 = vNorm(vSub(p2, pv));
          const dir = vNorm(vAdd(u1, u2));
          db.addEntity([[0, 'XLINE'], [8, lay], [10, pv], [11, dir]]);
          return isCmdf ? T_SYM : NIL;
        }
        if (opt === 'O' || opt === 'OFFSET') {
          idx.i++;
          let through = false, dist = 1.0;
          if (idx.i < args.length && args[idx.i]?.tag === 'STR' && (normToken(args[idx.i]) === 'T' || normToken(args[idx.i]) === 'THROUGH')) {
            through = true; idx.i++;
          } else if (idx.i < args.length && isNum(args[idx.i])) {
            dist = Math.abs(args[idx.i++].value);
          } else if (idx.i < args.length && args[idx.i]?.tag === 'STR' && !isEmptyStr(args[idx.i])) {
            dist = Math.abs(parseFloat(args[idx.i++].value) || 1.0);
          }
          while (idx.i < args.length && !isEmptyStr(args[idx.i])) {
            let srcEnt = null;
            if (args[idx.i]?.tag === 'ENAME') { srcEnt = db.getEntityById(args[idx.i++].id); }
            else if (args[idx.i]?.tag === 'CONS' && args[idx.i].car?.tag === 'ENAME') { srcEnt = db.getEntityById(args[idx.i++].car.id); }
            else {
              const pt = consumePointArg(db, args, idx);
              if (!pt) break;
              srcEnt = findNearestEntityToPoint(db, pt);
            }
            const sidePt = consumePointArg(db, args, idx);
            if (!srcEnt || !sidePt) break;
            const st = getDxfValue(srcEnt.dxf, 0);
            if (st === 'LINE' || st === 'XLINE' || st === 'RAY') {
              const p0 = getDxfValue(srcEnt.dxf, 10) || [0, 0, 0];
              const p1 = getDxfValue(srcEnt.dxf, 11) || [1, 0, 0];
              const dir = st === 'LINE' ? vNorm(vSub(p1, p0)) : vNorm(p1);
              if (through) {
                db.addEntity([[0, 'XLINE'], [8, lay], [10, sidePt], [11, dir]]);
              } else {
                const nrm = [-dir[1], dir[0], 0];
                const cross = (sidePt[0] - p0[0]) * nrm[0] + (sidePt[1] - p0[1]) * nrm[1];
                const sgn = cross >= 0 ? 1 : -1;
                const pt = [p0[0] + sgn * nrm[0] * dist, p0[1] + sgn * nrm[1] * dist, p0[2] || 0];
                db.addEntity([[0, 'XLINE'], [8, lay], [10, pt], [11, dir]]);
              }
            }
          }
          return isCmdf ? T_SYM : NIL;
        }
      }
      const p1 = consumePointArg(db, args, idx) || [0, 0, 0];
      let added = 0;
      while (idx.i < args.length && !isEmptyStr(args[idx.i])) {
        const p2 = consumePointArg(db, args, idx);
        if (!p2) break;
        db.addEntity([[0, cmdName], [8, lay], [10, p1], [11, vNorm(vSub(p2, p1))]]);
        added++;
      }
      if (added === 0) db.addEntity([[0, cmdName], [8, lay], [10, p1], [11, [1, 0, 0]]]);
      return isCmdf ? T_SYM : NIL;
    }

    case 'SOLID': {
      const lay = db.getSysvar('CLAYER') || '0';
      const p1 = consumePointArg(db, args, idx) || [0, 0, 0];
      const p2 = consumePointArg(db, args, idx) || [10, 0, 0];
      const p3 = consumePointArg(db, args, idx) || [0, 10, 0];
      const p4 = consumePointArg(db, args, idx) || p3;
      db.addEntity([[0, 'SOLID'], [8, lay], [10, p1], [11, p2], [12, p3], [13, p4]]);
      return isCmdf ? T_SYM : NIL;
    }

    case '3DFACE': {
      const lay = db.getSysvar('CLAYER') || '0';
      const readVert = () => {
        let invis = false;
        if (idx.i < args.length && args[idx.i]?.tag === 'STR' && (normToken(args[idx.i]) === 'I' || normToken(args[idx.i]) === 'INVISIBLE')) {
          invis = true; idx.i++;
        }
        if (idx.i >= args.length || isEmptyStr(args[idx.i])) return null;
        const pt = consumePointArg(db, args, idx);
        return pt ? { pt, invis } : null;
      };
      const v1 = readVert(), v2 = readVert(), v3 = readVert();
      if (v1 && v2 && v3) {
        const v4 = readVert();
        let flags = (v1.invis ? 1 : 0) | (v2.invis ? 2 : 0) | (v3.invis ? 4 : 0) | (v4?.invis ? 8 : 0);
        let p3 = v3.pt, p4 = v4 ? v4.pt : v3.pt;
        db.addEntity([[0, '3DFACE'], [8, lay], [10, v1.pt], [11, v2.pt], [12, p3], [13, p4], [70, flags]]);
        // Chained faces: previous p4/p3 become next p1/p2
        while (v4 && idx.i < args.length && !isEmptyStr(args[idx.i])) {
          const n3 = readVert();
          if (!n3) break;
          const n4 = readVert();
          const nf = (n3.invis ? 4 : 0) | (n4?.invis ? 8 : 0);
          const np4 = n4 ? n4.pt : n3.pt;
          db.addEntity([[0, '3DFACE'], [8, lay], [10, p4], [11, p3], [12, n3.pt], [13, np4], [70, nf]]);
          p3 = n3.pt; p4 = np4;
          if (!n4) break;
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'TRACE': {
      const lay = db.getSysvar('CLAYER') || '0';
      let wid = Number(db.getSysvar('TRACEWID')) || 0.05;
      if (idx.i < args.length && isNum(args[idx.i])) {
        wid = Math.max(0, args[idx.i++].value);
        db.setSysvar('TRACEWID', wid);
      } else if (idx.i < args.length && isEmptyStr(args[idx.i])) {
        idx.i++;
      }
      const pts = [];
      while (idx.i < args.length && !isEmptyStr(args[idx.i])) {
        const p = consumePointArg(db, args, idx);
        if (!p) break;
        pts.push(p);
      }
      const hw = wid / 2;
      for (let i = 0; i + 1 < pts.length; i++) {
        const a = pts[i], b = pts[i + 1];
        const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
        if (len < 1e-12) continue;
        const nx = (-dy / len) * hw, ny = (dx / len) * hw;
        db.addEntity([
          [0, 'TRACE'], [8, lay],
          [10, [a[0] + nx, a[1] + ny, a[2] || 0]],
          [11, [a[0] - nx, a[1] - ny, a[2] || 0]],
          [12, [b[0] + nx, b[1] + ny, b[2] || 0]],
          [13, [b[0] - nx, b[1] - ny, b[2] || 0]]
        ]);
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'HATCH':
    case '-HATCH':
    case 'BHATCH':
    case '-BHATCH': {
      const lay = db.getSysvar('CLAYER') || '0';
      let pat = 'SOLID';
      let patScale = 1.0;
      let patAngle = 0.0;
      const verts = [];
      const selectedIds = [];
      let totalSelectedArea = 0;
      while (idx.i < args.length && !isEmptyStr(args[idx.i])) {
        const a = args[idx.i];
        if (a?.tag === 'STR') {
          const t = normToken(a);
          if (t === 'P' || t === 'PROPERTIES') {
            idx.i++;
            if (args[idx.i]?.tag === 'STR') pat = args[idx.i++].value;
            if (idx.i < args.length && isNum(args[idx.i])) patScale = args[idx.i++].value;
            if (idx.i < args.length && isNum(args[idx.i])) patAngle = args[idx.i++].value;
            while (idx.i < args.length && isNum(args[idx.i])) idx.i++;
          } else if (t === 'S' || t === 'SELECT') {
            idx.i++;
            const ids = collectEntityIdsFromArgs(db, args, idx);
            for (const id of ids) {
              const e = db.getEntityById(id);
              if (!e || e.deleted) continue;
              selectedIds.push(e.id);
              const ea = curveArea(e, db);
              if (Number.isFinite(ea) && ea > 0) totalSelectedArea += ea;
              const et = getDxfValue(e.dxf, 0);
              if (et === 'LWPOLYLINE') {
                for (const v of extractLwPolyVerts(e.dxf).verts) verts.push({ pt: [v.x, v.y], bulge: v.bulge || 0 });
              } else if (et === 'CIRCLE') {
                const c = getDxfValue(e.dxf, 10) || [0, 0, 0];
                const r = getDxfValue(e.dxf, 40) || 1.0;
                verts.push({ pt: [c[0] - r, c[1]], bulge: 1.0 }, { pt: [c[0] + r, c[1]], bulge: 1.0 });
              } else if (et === 'POLYLINE') {
                for (const sid of (e.subentities || [])) {
                  const s = db.getEntityById(sid);
                  if (s && !s.deleted && getDxfValue(s.dxf, 0) === 'VERTEX') {
                    const p = getDxfValue(s.dxf, 10);
                    if (p) verts.push({ pt: [p[0], p[1]], bulge: getDxfValue(s.dxf, 42) || 0 });
                  }
                }
              }
            }
          } else if (t === 'A' || t === 'ADVANCED') {
            idx.i++;
            while (idx.i < args.length && !isEmptyStr(args[idx.i])) idx.i++;
            if (isEmptyStr(args[idx.i])) idx.i++;
          } else {
            idx.i++;
          }
        } else if (a?.tag === 'CONS' && isNum(a.car)) {
          const pt = consumePointArg(db, args, idx);
          if (pt) verts.push({ pt: [pt[0], pt[1]], bulge: 0 });
        } else {
          idx.i++;
        }
      }
      const hasBulge = verts.some(v => Math.abs(v.bulge || 0) > 1e-9);
      const pairs = [
        [0, 'HATCH'], [8, lay], [210, [0, 0, 1]], [2, pat],
        [70, pat.toUpperCase() === 'SOLID' ? 1 : 0],
        [71, selectedIds.length > 0 ? 1 : 0],
        [91, verts.length >= 2 ? 1 : 0]
      ];
      if (verts.length >= 2) {
        pairs.push([92, 2], [72, hasBulge ? 1 : 0], [73, 1], [93, verts.length]);
        for (const v of verts) {
          pairs.push([10, v.pt]);
          if (hasBulge || Math.abs(v.bulge || 0) > 1e-9) pairs.push([42, v.bulge || 0]);
        }
        pairs.push([97, 0]);
      }
      pairs.push([75, 0], [76, 1], [52, patAngle], [41, patScale], [77, 0], [78, 0], [98, 0]);
      const hEnt = db.addEntity(pairs);
      if (selectedIds.length > 0) {
        hEnt.hatchLoops = selectedIds.map((id, i) => ({ isOuter: i === 0, ids: [id] }));
        hEnt.computedHatchArea = totalSelectedArea;
      } else if (verts.length >= 3) {
        let sum = 0;
        for (let i = 0; i < verts.length; i++) {
          const a = verts[i].pt, b = verts[(i + 1) % verts.length].pt;
          sum += a[0] * b[1] - b[0] * a[1];
        }
        hEnt.computedHatchArea = Math.abs(sum) / 2;
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'BOUNDARY':
    case '-BOUNDARY':
    case 'BO':
    case '-BO':
    case 'BPOLY':
    case '-BPOLY': {
      // Real 2D planar graph face-tracing closed boundary detector around interior seed point(s).
      // Collects LINE & LWPOLYLINE segments in active space, splits at all pairwise intersections,
      // ray-casts +X from seed point to find nearest boundary half-edge, and traces minimal closed CCW face.
      const seedPts = [];
      while (idx.i < args.length && !isEmptyStr(args[idx.i])) {
        const tok = normToken(args[idx.i]);
        if (tok === 'A' || tok === 'ADVANCED') {
          idx.i++;
          // Consume advanced sub-options until blank Enter
          while (idx.i < args.length && !isEmptyStr(args[idx.i])) idx.i++;
          if (isEmptyStr(args[idx.i])) idx.i++;
          continue;
        }
        const p = consumePointArg(db, args, idx);
        if (!p) { idx.i++; continue; }
        seedPts.push(p);
      }
      if (seedPts.length === 0) return isCmdf ? T_SYM : NIL;

      const curSpace = db.getSysvar('TILEMODE') === 1 ? 'Model' : (db.getSysvar('CTAB') || 'Layout1');
      const rawSegs = [];
      const rawCircles = [];
      for (const e of db.getTopLevelEntities()) {
        if ((e.space || 'Model').toUpperCase() !== curSpace.toUpperCase()) continue;
        if (session._bpolyFilterIds && !session._bpolyFilterIds.has(e.id)) continue;
        const ty = getDxfValue(e.dxf, 0);
        if (ty === 'CIRCLE') {
          const c = getDxfValue(e.dxf, 10), r = getDxfValue(e.dxf, 40) || 0;
          if (c && r > 1e-7) rawCircles.push({ c, r });
        } else if (ty === 'LINE') {
          const p0 = getDxfValue(e.dxf, 10), p1 = getDxfValue(e.dxf, 11);
          if (p0 && p1 && Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) > 1e-7) rawSegs.push([[p0[0], p0[1]], [p1[0], p1[1]]]);
        } else if (ty === 'LWPOLYLINE') {
          const { verts, closed } = extractLwPolyVerts(e.dxf);
          const n = verts.length;
          for (let j = 0; j < (closed ? n : n - 1); j++) {
            const a = verts[j], b = verts[(j + 1) % n];
            if (Math.hypot(b.x - a.x, b.y - a.y) > 1e-7) rawSegs.push([[a.x, a.y], [b.x, b.y]]);
          }
        }
      }
      if (rawSegs.length < 3 && rawCircles.length > 0) {
        const lay = db.getSysvar('CLAYER') || '0';
        for (const seed of seedPts) {
          let best = null;
          for (const ci of rawCircles) {
            if (Math.hypot(seed[0] - ci.c[0], seed[1] - ci.c[1]) < ci.r - 1e-6) {
              if (!best || ci.r < best.r) best = ci;
            }
          }
          if (best) {
            db.addEntity([
              [0, 'LWPOLYLINE'], [8, lay], [70, 1], [90, 2],
              [10, [best.c[0] - best.r, best.c[1]]], [42, 1.0],
              [10, [best.c[0] + best.r, best.c[1]]], [42, 1.0]
            ], { space: curSpace });
          }
        }
        return isCmdf ? T_SYM : NIL;
      }
      if (rawSegs.length < 3 || rawSegs.length > 400) return isCmdf ? T_SYM : NIL;

      // Split raw segments at all pairwise intersections to form a clean planar arrangement
      const splits = rawSegs.map(() => [0, 1]);
      for (let i = 0; i < rawSegs.length; i++) {
        for (let j = i + 1; j < rawSegs.length; j++) {
          const [a0, a1] = rawSegs[i], [b0, b1] = rawSegs[j];
          const dax = a1[0] - a0[0], day = a1[1] - a0[1];
          const dbx = b1[0] - b0[0], dby = b1[1] - b0[1];
          const denom = dax * dby - day * dbx;
          if (Math.abs(denom) < 1e-10) continue;
          const dx = b0[0] - a0[0], dy = b0[1] - a0[1];
          const ta = (dx * dby - dy * dbx) / denom;
          const tb = (dx * day - dy * dax) / denom;
          if (ta >= -1e-7 && ta <= 1 + 1e-7 && tb >= -1e-7 && tb <= 1 + 1e-7) {
            splits[i].push(Math.max(0, Math.min(1, ta)));
            splits[j].push(Math.max(0, Math.min(1, tb)));
          }
        }
      }

      const vKey = (x, y) => `${Math.round(x * 1e4)},${Math.round(y * 1e4)}`;
      const vertsMap = new Map();
      const adj = new Map();
      const getVert = (x, y) => {
        const k = vKey(x, y);
        if (!vertsMap.has(k)) { vertsMap.set(k, [x, y]); adj.set(k, []); }
        return k;
      };
      const halfEdges = [];
      const edgeSet = new Set();
      for (let i = 0; i < rawSegs.length; i++) {
        const [a0, a1] = rawSegs[i];
        const ts = splits[i].sort((u, v) => u - v);
        for (let k = 0; k < ts.length - 1; k++) {
          if (ts[k + 1] - ts[k] < 1e-6) continue;
          const x0 = a0[0] + (a1[0] - a0[0]) * ts[k], y0 = a0[1] + (a1[1] - a0[1]) * ts[k];
          const x1 = a0[0] + (a1[0] - a0[0]) * ts[k + 1], y1 = a0[1] + (a1[1] - a0[1]) * ts[k + 1];
          const u = getVert(x0, y0), v = getVert(x1, y1);
          if (u === v) continue;
          const ek = u < v ? `${u}|${v}` : `${v}|${u}`;
          if (edgeSet.has(ek)) continue;
          edgeSet.add(ek);
          const id1 = halfEdges.length;
          const id2 = id1 + 1;
          halfEdges.push({ id: id1, from: u, to: v, twin: id2, angle: Math.atan2(y1 - y0, x1 - x0) });
          halfEdges.push({ id: id2, from: v, to: u, twin: id1, angle: Math.atan2(y0 - y1, x0 - x1) });
          adj.get(u).push(id1);
          adj.get(v).push(id2);
        }
      }
      for (const list of adj.values()) list.sort((a, b) => halfEdges[a].angle - halfEdges[b].angle);

      const lay = db.getSysvar('CLAYER') || '0';
      for (const seed of seedPts) {
        const sx = seed[0], sy = seed[1];
        // Cast +X horizontal ray from (sx, sy) to find nearest intersected segment
        let bestX = Infinity, bestHe = -1;
        for (let i = 0; i < halfEdges.length; i += 2) {
          const he = halfEdges[i];
          const p0 = vertsMap.get(he.from), p1 = vertsMap.get(he.to);
          const y0 = p0[1], y1 = p1[1];
          if ((y0 <= sy && y1 > sy) || (y1 <= sy && y0 > sy)) {
            const t = (sy - y0) / (y1 - y0);
            const ix = p0[0] + t * (p1[0] - p0[0]);
            if (ix > sx + 1e-7 && ix < bestX) {
              bestX = ix;
              // Orient half-edge so seed (sx,sy) is on its LEFT (upward edge y1 > y0 keeps left interior!)
              bestHe = y1 > y0 ? he.id : he.twin;
            }
          }
        }
        if (bestHe < 0) continue;

        // Trace minimal CCW face by taking next CW outgoing edge after incoming twin
        const loop = [];
        let cur = bestHe;
        const visited = new Set();
        for (let step = 0; step < 500; step++) {
          if (visited.has(cur)) break;
          visited.add(cur);
          const he = halfEdges[cur];
          loop.push(vertsMap.get(he.from));
          const outList = adj.get(he.to);
          const twinPos = outList.indexOf(he.twin);
          const nextIdx = (twinPos - 1 + outList.length) % outList.length;
          cur = outList[nextIdx];
          if (cur === bestHe) break;
        }
        if (cur === bestHe && loop.length >= 3) {
          // Verify positive (CCW) signed area so we found an interior bounded face, not the outer infinite face
          let area2 = 0;
          for (let i = 0; i < loop.length; i++) {
            const a = loop[i], b = loop[(i + 1) % loop.length];
            area2 += a[0] * b[1] - b[0] * a[1];
          }
          if (area2 > 1e-5) {
            const pairs = [[0, 'LWPOLYLINE'], [8, lay], [70, 1], [90, loop.length]];
            for (const pt of loop) pairs.push([10, [pt[0], pt[1]]]);
            db.addEntity(pairs, { space: curSpace });
          }
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'DIMLINEAR': {
      const lay = db.getSysvar('CLAYER') || '0';
      const p1 = consumePointArg(db, args, idx) || [0, 0, 0];
      const p2 = consumePointArg(db, args, idx) || [p1[0] + 10, p1[1], 0];
      let forceMode = null, txtOverride = '';
      while (idx.i < args.length && args[idx.i]?.tag === 'STR') {
        const tok = normToken(args[idx.i]);
        if (tok === 'H' || tok === 'HORIZONTAL') { forceMode = 'H'; idx.i++; }
        else if (tok === 'V' || tok === 'VERTICAL') { forceMode = 'V'; idx.i++; }
        else if (tok === 'T' || tok === 'TEXT' || tok === 'M' || tok === 'MTEXT') {
          idx.i++;
          if (idx.i < args.length && args[idx.i]?.tag === 'STR') txtOverride = args[idx.i++].value;
        } else break;
      }
      const loc = consumePointArg(db, args, idx) || [(p1[0] + p2[0]) / 2, Math.max(p1[1], p2[1]) + 4, 0];
      const dx = Math.abs(p2[0] - p1[0]), dy = Math.abs(p2[1] - p1[1]);
      const midX = (p1[0] + p2[0]) / 2, midY = (p1[1] + p2[1]) / 2;
      const isVert = forceMode === 'V' ? true : (forceMode === 'H' ? false : (Math.abs(loc[0] - midX) > Math.abs(loc[1] - midY) && dy > 1e-9));
      const meas = isVert ? dy : dx;
      db.addEntity([[0, 'DIMENSION'], [8, lay], [10, loc], [11, loc], [13, p1], [14, p2], [42, meas], [50, isVert ? Math.PI / 2 : 0.0], [70, 32], [1, txtOverride]]);
      return isCmdf ? T_SYM : NIL;
    }

    case 'DIMRADIUS':
    case 'DIMDIAMETER': {
      const lay = db.getSysvar('CLAYER') || '0';
      const isDia = cmdName === 'DIMDIAMETER';
      let target = null, pickPt = null;
      const a0 = args[idx.i];
      if (a0?.tag === 'ENAME') {
        target = db.getEntityById(a0.id);
        idx.i++;
      } else if (a0?.tag === 'CONS' && a0.car?.tag === 'ENAME') {
        target = db.getEntityById(a0.car.id);
        if (a0.cdr?.tag === 'CONS' && a0.cdr.car?.tag === 'CONS') {
          try { pickPt = ucsToWcs(pointToJs(a0.cdr.car), db.getUcs(), false); } catch { /* ignore */ }
        }
        idx.i++;
      } else {
        pickPt = consumePointArg(db, args, idx);
        if (pickPt) target = findNearestEntityToPoint(db, pickPt);
      }
      let txtOverride = '';
      if (idx.i < args.length && args[idx.i]?.tag === 'STR') {
        const tok = normToken(args[idx.i]);
        if (tok === 'T' || tok === 'TEXT' || tok === 'M' || tok === 'MTEXT') {
          idx.i++;
          if (idx.i < args.length && args[idx.i]?.tag === 'STR') txtOverride = args[idx.i++].value;
        }
      }
      const loc = consumePointArg(db, args, idx) || pickPt || [0, 0, 0];
      if (target && !target.deleted && (getDxfValue(target.dxf, 0) === 'CIRCLE' || getDxfValue(target.dxf, 0) === 'ARC')) {
        const cen = getDxfValue(target.dxf, 10) || [0, 0, 0];
        const rad = Number(getDxfValue(target.dxf, 40) || 0);
        const dir = vNorm(vSub(loc, cen));
        const ux = Math.hypot(dir[0], dir[1]) > 1e-9 ? dir[0] : 1;
        const uy = Math.hypot(dir[0], dir[1]) > 1e-9 ? dir[1] : 0;
        const p15 = [cen[0] + ux * rad, cen[1] + uy * rad, cen[2] || 0];
        const p10 = isDia ? [cen[0] - ux * rad, cen[1] - uy * rad, cen[2] || 0] : [...cen];
        const meas = isDia ? rad * 2 : rad;
        const dimType = isDia ? 35 : 36;
        db.addEntity([[0, 'DIMENSION'], [8, lay], [10, p10], [11, loc], [15, p15], [42, meas], [70, dimType], [1, txtOverride]]);
      } else {
        const p1 = pickPt || [0, 0, 0];
        const meas = dist3(p1, loc);
        db.addEntity([[0, 'DIMENSION'], [8, lay], [10, p1], [11, loc], [15, loc], [42, meas], [70, isDia ? 35 : 36], [1, txtOverride]]);
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'DIMANGULAR': {
      const lay = db.getSysvar('CLAYER') || '0';
      const p1 = consumePointArg(db, args, idx) || [0, 0, 0];
      const p2 = consumePointArg(db, args, idx) || [p1[0] + 10, p1[1], 0];
      const loc = consumePointArg(db, args, idx) || [(p1[0] + p2[0]) / 2, Math.max(p1[1], p2[1]) + 4, 0];
      db.addEntity([[0, 'DIMENSION'], [8, lay], [10, loc], [11, loc], [13, p1], [14, p2], [70, 32]]);
      return isCmdf ? T_SYM : NIL;
    }

    case 'MINSERT':
    case '-MINSERT': {
      // AutoCAD MINSERT: blockName insPt xScale yScale rot rows cols rowSpacing colSpacing
      const bArg = args[idx.i++];
      const bname = bArg?.tag === 'STR' ? bArg.value.trim() : '';
      if (!bname) return isCmdf ? T_SYM : NIL;
      const insPt = consumePointArg(db, args, idx) || [0, 0, 0];
      const readNumOr = (def) => {
        if (idx.i >= args.length || isEmptyStr(args[idx.i])) { if (idx.i < args.length) idx.i++; return def; }
        const a = args[idx.i++];
        const n = isNum(a) ? a.value : parseFloat(a?.value);
        return Number.isFinite(n) ? n : def;
      };
      const sx = readNumOr(1.0);
      const sy = readNumOr(sx);
      const rotDeg = readNumOr(0.0);
      const rows = Math.max(1, Math.trunc(readNumOr(1)));
      const cols = Math.max(1, Math.trunc(readNumOr(1)));
      const rowSp = rows > 1 ? readNumOr(0.0) : 0.0;
      const colSp = cols > 1 ? readNumOr(0.0) : 0.0;
      const lay = db.getSysvar('CLAYER') || '0';
      const blk = db.tables.BLOCK.get(bname.toUpperCase());
      db.addEntity([
        [0, 'INSERT'], [8, lay], [2, blk ? blk.name : bname],
        [10, insPt], [41, sx], [42, sy], [43, 1.0],
        [50, (rotDeg * Math.PI) / 180],
        [70, cols], [71, rows], [44, colSp], [45, rowSp], [66, 0]
      ]);
      db.modified = true;
      return isCmdf ? T_SYM : NIL;
    }

    case 'QLEADER':
    case 'LEADER': {
      const lay = db.getSysvar('CLAYER') || '0';
      const OSNAP_SET = new Set(['NON', 'NONE', 'END', 'ENDP', 'ENDPOINT', 'MID', 'MIDPOINT', 'INT', 'INTERSECTION',
        'APP', 'APPINT', 'EXT', 'EXTEN', 'CEN', 'CENTER', 'GCE', 'NEA', 'NEAREST', 'PER', 'PERPENDICULAR',
        'TAN', 'TANGENT', 'QUA', 'QUADRANT', 'INS', 'INSERTION', 'NOD', 'NODE', 'PAR', 'PARALLEL', 'QUI', 'FROM', 'TT', 'M2P', 'MTP']);
      const pts = [];
      while (idx.i < args.length && !isEmptyStr(args[idx.i])) {
        if (args[idx.i]?.tag === 'STR' && !args[idx.i].value.includes(',') && !OSNAP_SET.has(normToken(args[idx.i]))) break;
        const p = consumePointArg(db, args, idx);
        if (!p) break;
        pts.push(p);
      }
      while (idx.i < args.length && isEmptyStr(args[idx.i])) idx.i++;
      const p0 = pts[0] || [0, 0, 0];
      const pEnd = pts[pts.length - 1] || [p0[0] + 5, p0[1] + 5, 0];
      let txt = '';
      if (idx.i < args.length && args[idx.i]?.tag === 'STR') {
        const t = normToken(args[idx.i]);
        if (t !== 'N' && t !== 'NONE' && t !== 'A' && t !== 'ANNOTATION') txt = args[idx.i++].value;
      }
      db.addEntity([[0, 'MULTILEADER'], [8, lay], [10, p0], [12, pEnd], [304, txt]]);
      return isCmdf ? T_SYM : NIL;
    }

    case 'MVIEW': {
      const lay = db.getSysvar('CLAYER') || '0';
      const curSpace = db.getSysvar('TILEMODE') === 0 ? (db.getSysvar('CTAB') || 'Layout1') : 'Layout1';
      const nextVpNum = () => {
        let maxId = 1;
        for (const e of db.getTopLevelEntities(curSpace)) {
          if (getDxfValue(e.dxf, 0) === 'VIEWPORT') {
            const n = Number(getDxfValue(e.dxf, 69) || 0);
            if (n > maxId) maxId = n;
          }
        }
        return maxId + 1;
      };
      const addVp = (cx, cy, w, h, extraPairs = []) => db.addEntity([
        [0, 'VIEWPORT'], [8, lay], [67, 1], [68, 2], [69, nextVpNum()],
        [10, [cx, cy, 0]], [40, Math.max(1e-4, w)], [41, Math.max(1e-4, h)], [45, Math.max(1e-4, h)], [90, 0],
        ...extraPairs
      ], { space: curSpace });

      const firstTok = (idx.i < args.length && args[idx.i]?.tag === 'STR') ? normToken(args[idx.i]) : '';
      if (firstTok === 'L' || firstTok === 'LOCK') {
        idx.i++;
        const modeTok = idx.i < args.length && args[idx.i]?.tag === 'STR' ? normToken(args[idx.i++]) : 'ON';
        const lockOn = modeTok !== 'OFF';
        const vpIds = collectEntityIdsFromArgs(db, args, idx);
        for (const id of vpIds) {
          const vp = db.getEntityById(id);
          if (!vp || vp.deleted || getDxfValue(vp.dxf, 0) !== 'VIEWPORT') continue;
          const st = Number(getDxfValue(vp.dxf, 90) || 0);
          setDxfPair(vp.dxf, 90, lockOn ? (st | 16384) : (st & ~16384));
          db.modified = true;
        }
      } else if (firstTok === 'ON' || firstTok === 'OFF') {
        idx.i++;
        const turnOn = firstTok === 'ON';
        const vpIds = collectEntityIdsFromArgs(db, args, idx);
        for (const id of vpIds) {
          const vp = db.getEntityById(id);
          if (!vp || vp.deleted || getDxfValue(vp.dxf, 0) !== 'VIEWPORT') continue;
          setDxfPair(vp.dxf, 68, turnOn ? 2 : 0);
          db.modified = true;
        }
      } else if (firstTok === 'F' || firstTok === 'FIT') {
        idx.i++;
        const lo = db.layouts.get(curSpace) || [...db.layouts.values()].find(l => l.name.toUpperCase() === curSpace.toUpperCase());
        const pw = lo?.paperWidth || 24, ph = lo?.paperHeight || 18;
        addVp(pw / 2, ph / 2, pw, ph);
      } else if (firstTok === 'O' || firstTok === 'OBJECT') {
        idx.i++;
        const a = args[idx.i++];
        const eid = a?.tag === 'ENAME' ? a.id : (a?.tag === 'CONS' && a.car?.tag === 'ENAME' ? a.car.id : null);
        const clipEnt = eid ? db.getEntityById(eid) : null;
        const bb = clipEnt ? entityBoundingBox(clipEnt, db) : null;
        const cx = bb ? (bb.min[0] + bb.max[0]) / 2 : 10;
        const cy = bb ? (bb.min[1] + bb.max[1]) / 2 : 8;
        const w = bb ? (bb.max[0] - bb.min[0]) : 10;
        const h = bb ? (bb.max[1] - bb.min[1]) : 8;
        const vp = addVp(cx, cy, w, h, clipEnt ? [[340, clipEnt.handle]] : []);
        if (clipEnt) {
          setDxfPair(vp.dxf, 90, (getDxfValue(vp.dxf, 90) || 0) | 65536);
          vp.clipEntityId = clipEnt.id;
        }
      } else if (firstTok === 'P' || firstTok === 'POLYGONAL') {
        idx.i++;
        const pts = [];
        while (idx.i < args.length && !isEmptyStr(args[idx.i])) {
          const tok = args[idx.i]?.tag === 'STR' ? normToken(args[idx.i]) : '';
          if (tok === 'C' || tok === 'CLOSE') { idx.i++; break; }
          const p = consumePointArg(db, args, idx);
          if (p) pts.push(p);
          else break;
        }
        if (pts.length >= 3) {
          const plPairs = [[0, 'LWPOLYLINE'], [8, lay], [70, 1], [90, pts.length], ...pts.map(p => [10, [p[0], p[1]]])];
          const pl = db.addEntity(plPairs, { space: curSpace });
          const bb = entityBoundingBox(pl, db);
          const vp = addVp((bb.min[0] + bb.max[0]) / 2, (bb.min[1] + bb.max[1]) / 2, bb.max[0] - bb.min[0], bb.max[1] - bb.min[1], [[340, pl.handle]]);
          setDxfPair(vp.dxf, 90, (getDxfValue(vp.dxf, 90) || 0) | 65536);
          vp.clipEntityId = pl.id;
        }
      } else if (firstTok === '2' || firstTok === '3' || firstTok === '4') {
        idx.i++;
        let horiz = false;
        if (firstTok === '2' && idx.i < args.length && args[idx.i]?.tag === 'STR') {
          const orient = normToken(args[idx.i]);
          if (orient === 'H' || orient === 'HORIZONTAL' || orient === 'V' || orient === 'VERTICAL') {
            horiz = orient.startsWith('H');
            idx.i++;
          }
        }
        let p1 = [1, 1, 0], p2 = [21, 15, 0];
        if (idx.i < args.length && args[idx.i]?.tag === 'STR' && (normToken(args[idx.i]) === 'F' || normToken(args[idx.i]) === 'FIT')) {
          idx.i++;
          const lo = db.layouts.get(curSpace);
          p1 = [0, 0, 0]; p2 = [lo?.paperWidth || 24, lo?.paperHeight || 18, 0];
        } else {
          p1 = consumePointArg(db, args, idx) || p1;
          p2 = consumePointArg(db, args, idx) || p2;
        }
        const x0 = Math.min(p1[0], p2[0]), x1 = Math.max(p1[0], p2[0]);
        const y0 = Math.min(p1[1], p2[1]), y1 = Math.max(p1[1], p2[1]);
        const W = Math.max(1, x1 - x0), H = Math.max(1, y1 - y0);
        if (firstTok === '2') {
          if (horiz) { addVp(x0 + W / 2, y0 + H * 0.25, W, H / 2); addVp(x0 + W / 2, y0 + H * 0.75, W, H / 2); }
          else { addVp(x0 + W * 0.25, y0 + H / 2, W / 2, H); addVp(x0 + W * 0.75, y0 + H / 2, W / 2, H); }
        } else if (firstTok === '3') {
          addVp(x0 + W * 0.25, y0 + H * 0.25, W / 2, H / 2);
          addVp(x0 + W * 0.25, y0 + H * 0.75, W / 2, H / 2);
          addVp(x0 + W * 0.75, y0 + H / 2, W / 2, H);
        } else {
          addVp(x0 + W * 0.25, y0 + H * 0.25, W / 2, H / 2);
          addVp(x0 + W * 0.75, y0 + H * 0.25, W / 2, H / 2);
          addVp(x0 + W * 0.25, y0 + H * 0.75, W / 2, H / 2);
          addVp(x0 + W * 0.75, y0 + H * 0.75, W / 2, H / 2);
        }
      } else {
        const p1 = consumePointArg(db, args, idx) || [1, 1, 0];
        const p2 = consumePointArg(db, args, idx) || [20, 14, 0];
        const cx = (p1[0] + p2[0]) / 2, cy = (p1[1] + p2[1]) / 2;
        const w = Math.abs(p2[0] - p1[0]) || 10, h = Math.abs(p2[1] - p1[1]) || 8;
        addVp(cx, cy, w, h);
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'VPCLIP': {
      const a = args[idx.i++];
      const vpId = a?.tag === 'ENAME' ? a.id : (a?.tag === 'CONS' && a.car?.tag === 'ENAME' ? a.car.id : null);
      const vp = vpId ? db.getEntityById(vpId) : null;
      if (vp && !vp.deleted && getDxfValue(vp.dxf, 0) === 'VIEWPORT') {
        const nextTok = (idx.i < args.length && args[idx.i]?.tag === 'STR') ? normToken(args[idx.i]) : '';
        if (nextTok === 'D' || nextTok === 'DELETE') {
          idx.i++;
          vp.dxf = vp.dxf.filter(([c]) => c !== 340);
          setDxfPair(vp.dxf, 90, (getDxfValue(vp.dxf, 90) || 0) & ~65536);
          delete vp.clipEntityId;
          db.modified = true;
        } else if (nextTok === 'P' || nextTok === 'POLYGONAL') {
          idx.i++;
          const pts = [];
          while (idx.i < args.length && !isEmptyStr(args[idx.i])) {
            const tok = args[idx.i]?.tag === 'STR' ? normToken(args[idx.i]) : '';
            if (tok === 'C' || tok === 'CLOSE') { idx.i++; break; }
            const p = consumePointArg(db, args, idx);
            if (p) pts.push(p);
            else break;
          }
          if (pts.length >= 3) {
            const lay = getDxfValue(vp.dxf, 8) || db.getSysvar('CLAYER') || '0';
            const pl = db.addEntity([[0, 'LWPOLYLINE'], [8, lay], [70, 1], [90, pts.length], ...pts.map(p => [10, [p[0], p[1]]])], { space: vp.space });
            setDxfPair(vp.dxf, 340, pl.handle);
            setDxfPair(vp.dxf, 90, (getDxfValue(vp.dxf, 90) || 0) | 65536);
            vp.clipEntityId = pl.id;
            db.modified = true;
          }
        } else {
          const ca = args[idx.i++];
          const cid = ca?.tag === 'ENAME' ? ca.id : (ca?.tag === 'CONS' && ca.car?.tag === 'ENAME' ? ca.car.id : null);
          const clipEnt = cid ? db.getEntityById(cid) : null;
          if (clipEnt && !clipEnt.deleted) {
            setDxfPair(vp.dxf, 340, clipEnt.handle);
            setDxfPair(vp.dxf, 90, (getDxfValue(vp.dxf, 90) || 0) | 65536);
            vp.clipEntityId = clipEnt.id;
            db.modified = true;
          }
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'MIRROR': {
      const ids = collectEntityIdsFromArgs(db, args, idx);
      const p1 = consumePointArg(db, args, idx);
      const p2 = consumePointArg(db, args, idx);
      let delSrc = false;
      if (idx.i < args.length && args[idx.i]?.tag === 'STR') {
        delSrc = normToken(args[idx.i++]).startsWith('Y');
      }
      if (p1 && p2) {
        for (const id of ids) {
          const e = db.getEntityById(id);
          if (!e || e.deleted) continue;
          if (delSrc && db.isLayerLocked(getDxfValue(e.dxf, 8))) continue;
          db.mirrorEntity(id, p1, p2, delSrc);
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'OFFSET': {
      let dist = db.getSysvar('OFFSETDIST');
      let throughMode = false;
      let eraseSrc = false;
      let layerMode = 'SOURCE';
      if (!(typeof dist === 'number' && dist > 0)) dist = 1.0;
      while (idx.i < args.length) {
        const a = args[idx.i];
        if (isNum(a)) {
          dist = a.value;
          if (dist > 0) db.setSysvar('OFFSETDIST', dist);
          idx.i++;
          break;
        }
        if (a?.tag === 'STR') {
          const t = normToken(a);
          if (t === 'T' || t === 'THROUGH') {
            db.setSysvar('OFFSETDIST', -1.0);
            throughMode = true;
            idx.i++;
            break;
          } else if (t === 'E' || t === 'ERASE') {
            idx.i++;
            const ans = idx.i < args.length && args[idx.i]?.tag === 'STR' ? normToken(args[idx.i++]) : 'N';
            eraseSrc = ans.startsWith('Y');
            continue;
          } else if (t === 'L' || t === 'LAYER') {
            idx.i++;
            const ans = idx.i < args.length && args[idx.i]?.tag === 'STR' ? normToken(args[idx.i++]) : 'S';
            layerMode = ans.startsWith('C') ? 'CURRENT' : 'SOURCE';
            continue;
          } else if (t === '') {
            idx.i++;
            break;
          }
        }
        break;
      }
      while (idx.i < args.length && !isEmptyStr(args[idx.i])) {
        let ent = null;
        const a = args[idx.i];
        if (a?.tag === 'ENAME') { ent = db.getEntityById(a.id); idx.i++; }
        else if (a?.tag === 'CONS' && a.car?.tag === 'ENAME') { ent = db.getEntityById(a.car.id); idx.i++; }
        else if (a?.tag === 'STR' && (normToken(a) === 'L' || normToken(a) === 'LAST')) { ent = db.entlast(); idx.i++; }
        else {
          const pickPt = consumePointArg(db, args, idx);
          if (!pickPt) break;
          ent = findNearestEntityToPoint(db, pickPt);
        }
        const sidePt = consumePointArg(db, args, idx);
        if (ent && !ent.deleted) {
          const et = getDxfValue(ent.dxf, 0);
          let effDist = dist;
          if (throughMode && sidePt) {
            if (et === 'CIRCLE' || et === 'ARC') {
              const cen = getDxfValue(ent.dxf, 10) || [0, 0, 0];
              const rad = getDxfValue(ent.dxf, 40) || 0;
              effDist = Math.abs(dist2(sidePt, cen) - rad);
            } else {
              const cp = curveClosestPointTo(ent, sidePt, et === 'LINE', db);
              if (cp) effDist = dist2(sidePt, cp.point);
            }
          }
          let signed = effDist;
          if (sidePt && et === 'LINE') {
            const p0 = getDxfValue(ent.dxf, 10), p1 = getDxfValue(ent.dxf, 11);
            const cross = (p1[0] - p0[0]) * (sidePt[1] - p0[1]) - (p1[1] - p0[1]) * (sidePt[0] - p0[0]);
            if (cross < 0) signed = -Math.abs(effDist);
          } else if (sidePt && (et === 'CIRCLE' || et === 'ARC')) {
            const cen = getDxfValue(ent.dxf, 10) || [0, 0, 0];
            const rad = getDxfValue(ent.dxf, 40) || 0;
            signed = dist2(sidePt, cen) < rad ? -Math.abs(effDist) : Math.abs(effDist);
          } else if (sidePt && et === 'LWPOLYLINE') {
            const { verts, closed } = extractLwPolyVerts(ent.dxf);
            const cp = curveClosestPointTo(ent, sidePt, false, db);
            if (cp && verts.length >= 2) {
              const maxSeg = closed ? verts.length - 1 : verts.length - 2;
              const si = Math.min(maxSeg, Math.max(0, Math.floor(cp.param)));
              const va = verts[si], vb = verts[(si + 1) % verts.length];
              const cross = (vb.x - va.x) * (sidePt[1] - va.y) - (vb.y - va.y) * (sidePt[0] - va.x);
              // offsetEntity on LWPOLYLINE offsets RIGHT for +dist (cross < 0) and LEFT for -dist (cross > 0)
              signed = cross < 0 ? Math.abs(effDist) : -Math.abs(effDist);
            }
          }
          if (Math.abs(signed) > 1e-9) {
            let made = [];
            try {
              made = offsetEntity(db, ent, signed);
            } catch (offErr) {
              // Per AutoCAD native OFFSET command behavior: inward collapse prints message without throwing an AutoLISP exception
              session.print('\nCannot offset that object.');
              made = [];
            }
            if (layerMode === 'CURRENT' && made.length) {
              const curLay = db.getSysvar('CLAYER') || '0';
              for (const m of made) setDxfPair(m.dxf, 8, curLay);
            }
            if (eraseSrc && made.length && !db.isLayerLocked(getDxfValue(ent.dxf, 8))) {
              db.entdel(ent.id, false);
            }
          }
        }
      }
      if (idx.i < args.length && (isEmptyStr(args[idx.i]) || isNil(args[idx.i]))) idx.i++;
      return chainIfNextCmd();
    }

    case 'TRIM': {
      let cutIds = collectEntityIdsFromArgs(db, args, idx);
      if (cutIds.length === 0) cutIds = db.getTopLevelEntities().map(e => e.id);
      const cutEnts = cutIds.map(id => db.getEntityById(id)).filter(Boolean);
      const trimOne = (target, pick) => {
        if (!target || target.deleted || db.isLayerLocked(getDxfValue(target.dxf, 8))) return;
        const tType = getDxfValue(target.dxf, 0);
        if (tType === 'LINE') {
          const p0 = getDxfValue(target.dxf, 10), p1 = getDxfValue(target.dxf, 11);
          const dx = p1[0] - p0[0], dy = p1[1] - p0[1], dz = (p1[2] || 0) - (p0[2] || 0);
          const len2 = dx * dx + dy * dy;
          if (len2 > 1e-12) {
            const ts = [];
            for (const c of cutEnts) {
              if (c.id === target.id || c.deleted) continue;
              for (const ip of intersectEntities(target, c, 0, db)) {
                const t = ((ip[0] - p0[0]) * dx + (ip[1] - p0[1]) * dy) / len2;
                if (t > 1e-5 && t < 1 - 1e-5 && !ts.some(x => Math.abs(x - t) < 1e-5)) ts.push(t);
              }
            }
            if (ts.length > 0) {
              ts.sort((a, b) => a - b);
              const tPick = pick ? (((pick[0] - p0[0]) * dx + (pick[1] - p0[1]) * dy) / len2) : 1.0;
              const boundsT = [0, ...ts, 1];
              let segIdx = boundsT.length - 2;
              for (let k = 0; k < boundsT.length - 1; k++) {
                if (tPick <= boundsT[k + 1] + 1e-6) { segIdx = k; break; }
              }
              const tLo = boundsT[segIdx], tHi = boundsT[segIdx + 1];
              const ptAt = (t) => [p0[0] + t * dx, p0[1] + t * dy, (p0[2] || 0) + t * dz];
              if (tLo <= 1e-6) {
                setDxfPair(target.dxf, 10, ptAt(tHi));
              } else if (tHi >= 1 - 1e-6) {
                setDxfPair(target.dxf, 11, ptAt(tLo));
              } else {
                // Interior pick between two cutting edges: split LINE into two outer segments!
                const extras = target.dxf.filter(([k]) => [6, 8, 48, 62, 370, 420, 410, 67].includes(k));
                setDxfPair(target.dxf, 11, ptAt(tLo));
                db.addEntity([[0, 'LINE'], ...extras, [10, ptAt(tHi)], [11, [...p1]]], { space: target.space });
              }
              db.modified = true;
            }
          }
        } else if (tType === 'ARC' || tType === 'CIRCLE') {
          const cen = getDxfValue(target.dxf, 10) || [0, 0, 0];
          const rad = getDxfValue(target.dxf, 40) || 0;
          const allIps = [];
          for (const c of cutEnts) {
            if (c.id === target.id) continue;
            for (const ip of intersectEntities(target, c, 0, db)) {
              const ang = normAngle(Math.atan2(ip[1] - cen[1], ip[0] - cen[0]));
              if (!allIps.some(a => Math.abs(a - ang) < 1e-5)) allIps.push(ang);
            }
          }
          if (tType === 'ARC' && allIps.length >= 1) {
            const sa = normAngle(getDxfValue(target.dxf, 50) || 0);
            let ea = normAngle(getDxfValue(target.dxf, 51) || 0);
            const sweep = ea <= sa ? (ea + TWO_PI - sa) : (ea - sa);
            const pickRel = pick ? normAngle(Math.atan2(pick[1] - cen[1], pick[0] - cen[0]) - sa) : sweep;
            const cutAng = allIps[0];
            if (pickRel < sweep / 2) setDxfPair(target.dxf, 50, cutAng);
            else setDxfPair(target.dxf, 51, cutAng);
            db.modified = true;
          } else if (tType === 'CIRCLE' && allIps.length >= 2) {
            allIps.sort((a, b) => a - b);
            const pickAng = pick ? normAngle(Math.atan2(pick[1] - cen[1], pick[0] - cen[0])) : ((allIps[0] + allIps[1]) / 2);
            let segStart = allIps[allIps.length - 1], segEnd = allIps[0];
            for (let k = 0; k < allIps.length; k++) {
              const a = allIps[k], b = allIps[(k + 1) % allIps.length];
              const sw = b > a ? (b - a) : (b + TWO_PI - a);
              const rel = normAngle(pickAng - a);
              if (rel <= sw + 1e-6) { segStart = b; segEnd = a; break; }
            }
            const extras = target.dxf.filter(([k]) => [5, 6, 8, 48, 62, 370, 420, 410, 67].includes(k));
            target.dxf = [[0, 'ARC'], ...extras, [10, cen], [40, rad], [50, segStart], [51, segEnd]];
            db.modified = true;
          }
        }
      };
      while (idx.i < args.length && !isEmptyStr(args[idx.i])) {
        const a = args[idx.i];
        if (a?.tag === 'STR') {
          const tok = normToken(a);
          if (tok === 'F' || tok === 'FENCE') {
            idx.i++;
            const fpts = [];
            while (idx.i < args.length && !isEmptyStr(args[idx.i])) {
              const fp = consumePointArg(db, args, idx);
              if (!fp) break;
              fpts.push(fp);
            }
            if (idx.i < args.length && isEmptyStr(args[idx.i])) idx.i++;
            for (let fi = 0; fi + 1 < fpts.length; fi++) {
              const fenceSeg = { id: -999999, dxf: [[0, 'LINE'], [10, fpts[fi]], [11, fpts[fi + 1]]] };
              const snapshotEnts = [...db.getTopLevelEntities()];
              for (const cand of snapshotEnts) {
                if (cand.deleted) continue;
                const ips = intersectEntities(cand, fenceSeg, 0, db);
                if (ips.length > 0) trimOne(cand, ips[0]);
              }
            }
            continue;
          }
          if (tok === 'P' || tok === 'PROJECT' || tok === 'E' || tok === 'EDGE') {
            idx.i++;
            if (idx.i < args.length && args[idx.i]?.tag === 'STR') idx.i++;
            continue;
          }
        }
        let target = null, pick = null;
        if (a?.tag === 'ENAME') { target = db.getEntityById(a.id); idx.i++; }
        else if (a?.tag === 'CONS' && a.car?.tag === 'ENAME') {
          target = db.getEntityById(a.car.id);
          pick = a.cdr?.tag === 'CONS' ? pointToJs(a.cdr.car) : null;
          idx.i++;
        } else {
          const p = consumePointArg(db, args, idx);
          if (!p) break;
          target = findNearestEntityToPoint(db, p);
          pick = p;
        }
        trimOne(target, pick);
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'FILLET': {
      let radius = db.getSysvar('FILLETRAD') ?? 0.0;
      let trimMode = (db.getSysvar('TRIMMODE') ?? 1) !== 0;
      let polyMode = false;
      let multipleMode = false;
      const ucs = db.getUcs();
      const consumeOptions = () => {
        while (idx.i < args.length && args[idx.i]?.tag === 'STR') {
          const t = normToken(args[idx.i]);
          if (t === 'R' || t === 'RADIUS') {
            idx.i++;
            if (idx.i < args.length && isNum(args[idx.i])) {
              radius = args[idx.i++].value;
              db.setSysvar('FILLETRAD', radius);
            }
          } else if (t === 'T' || t === 'TRIM') {
            idx.i++;
            if (idx.i < args.length && args[idx.i]?.tag === 'STR') {
              const tm = normToken(args[idx.i++]);
              trimMode = !tm.startsWith('N');
              db.setSysvar('TRIMMODE', trimMode ? 1 : 0);
            }
          } else if (t === 'P' || t === 'POLYLINE') {
            polyMode = true;
            idx.i++;
          } else if (t === 'M' || t === 'MULTIPLE') {
            multipleMode = true;
            idx.i++;
          } else break;
        }
      };
      const getEntPick = () => {
        if (idx.i >= args.length) return null;
        const a = args[idx.i];
        if (a?.tag === 'STR' && a.value === '') { idx.i++; return null; }
        if (isChainableCmdArg(a)) return null;
        if (a?.tag === 'STR' && (normToken(a) === 'L' || normToken(a) === 'LAST')) {
          idx.i++;
          return { ent: db.entlast(), pickPt: null };
        }
        if (a?.tag === 'ENAME') { idx.i++; return { ent: db.getEntityById(a.id), pickPt: null }; }
        if (a?.tag === 'CONS' && a.car?.tag === 'ENAME') {
          idx.i++;
          let pickPt = null;
          if (a.cdr?.tag === 'CONS' && a.cdr.car?.tag === 'CONS') {
            try { pickPt = ucsToWcs(pointToJs(a.cdr.car), ucs, false); } catch { pickPt = null; }
          }
          return { ent: db.getEntityById(a.car.id), pickPt };
        }
        const pickPt = consumePointArg(db, args, idx);
        if (pickPt) return { ent: findNearestEntityToPoint(db, pickPt), pickPt };
        idx.i++;
        return null;
      };
      const pickKeptEndpoint = (p0, p1, ip, pickPt) => {
        if (pickPt) {
          const vPick = [pickPt[0] - ip[0], pickPt[1] - ip[1]];
          const d0 = (p0[0] - ip[0]) * vPick[0] + (p0[1] - ip[1]) * vPick[1];
          const d1 = (p1[0] - ip[0]) * vPick[0] + (p1[1] - ip[1]) * vPick[1];
          if (Math.abs(d0 - d1) > 1e-9) return d0 > d1 ? p0 : p1;
        }
        return dist2(p0, ip) >= dist2(p1, ip) ? p0 : p1;
      };
      const doSingleFillet = (p1, p2) => {
        const e1 = p1?.ent, e2 = p2?.ent;
        if (e1 && e2 && !e1.deleted && !e2.deleted &&
            !db.isLayerLocked(getDxfValue(e1.dxf, 8)) && !db.isLayerLocked(getDxfValue(e2.dxf, 8)) &&
            getDxfValue(e1.dxf, 0) === 'LINE' && getDxfValue(e2.dxf, 0) === 'LINE') {
          const a0 = getDxfValue(e1.dxf, 10), a1 = getDxfValue(e1.dxf, 11);
          const b0 = getDxfValue(e2.dxf, 10), b1 = getDxfValue(e2.dxf, 11);
          const ips = intersectLineLine2D(a0, a1, b0, b1, true, true);
          if (ips.length > 0) {
            const ip = ips[0];
            const farA = pickKeptEndpoint(a0, a1, ip, p1.pickPt);
            const farB = pickKeptEndpoint(b0, b1, ip, p2.pickPt);
            const uA = vNorm(vSub(farA, ip));
            const uB = vNorm(vSub(farB, ip));
            if (radius <= 1e-9) {
              if (trimMode) {
                setDxfPair(e1.dxf, farA === a0 ? 11 : 10, ip);
                setDxfPair(e2.dxf, farB === b0 ? 11 : 10, ip);
              }
            } else {
              const dot = Math.max(-1, Math.min(1, uA[0] * uB[0] + uA[1] * uB[1]));
              const halfAng = Math.acos(dot) / 2;
              const tDist = radius / Math.tan(halfAng);
              const tA = vAdd(ip, vScale(uA, tDist));
              const tB = vAdd(ip, vScale(uB, tDist));
              const bis = vNorm(vAdd(uA, uB));
              const center = vAdd(ip, vScale(bis, radius / Math.sin(halfAng)));
              if (trimMode) {
                setDxfPair(e1.dxf, farA === a0 ? 11 : 10, tA);
                setDxfPair(e2.dxf, farB === b0 ? 11 : 10, tB);
              }
              const angA = normAngle(Math.atan2(tA[1] - center[1], tA[0] - center[0]));
              const angB = normAngle(Math.atan2(tB[1] - center[1], tB[0] - center[0]));
              const ccw = normAngle(angB - angA) < Math.PI;
              db.addEntity([[0, 'ARC'], [8, getDxfValue(e1.dxf, 8) || '0'], [10, center], [40, radius], [50, ccw ? angA : angB], [51, ccw ? angB : angA]]);
            }
            db.modified = true;
          }
        }
      };
      consumeOptions();
      if (polyMode) {
        const pe = getEntPick()?.ent;
        if (pe && !pe.deleted && getDxfValue(pe.dxf, 0) === 'LWPOLYLINE' && !db.isLayerLocked(getDxfValue(pe.dxf, 8)) && radius > 1e-9) {
          const { verts, closed } = extractLwPolyVerts(pe.dxf);
          const n = verts.length;
          if (n >= 3) {
            const newVerts = [];
            for (let k = 0; k < n; k++) {
              const isCorner = closed || (k > 0 && k < n - 1);
              if (!isCorner) { newVerts.push({ x: verts[k].x, y: verts[k].y, bulge: 0 }); continue; }
              const prev = verts[(k - 1 + n) % n], cur = verts[k], next = verts[(k + 1) % n];
              const d1 = dist2([cur.x, cur.y], [prev.x, prev.y]);
              const d2 = dist2([cur.x, cur.y], [next.x, next.y]);
              const u1 = vNorm([prev.x - cur.x, prev.y - cur.y, 0]);
              const u2 = vNorm([next.x - cur.x, next.y - cur.y, 0]);
              const dot = Math.max(-1, Math.min(1, u1[0] * u2[0] + u1[1] * u2[1]));
              const halfAng = Math.acos(dot) / 2;
              const tDist = Math.tan(halfAng) > 1e-9 ? radius / Math.tan(halfAng) : Infinity;
              if (tDist < d1 * 0.499 && tDist < d2 * 0.499 && Math.sin(halfAng) > 1e-6) {
                const pA = [cur.x + u1[0] * tDist, cur.y + u1[1] * tDist];
                const pB = [cur.x + u2[0] * tDist, cur.y + u2[1] * tDist];
                // Cross product of incoming (-u1) x outgoing (u2) determines CCW (+) vs CW (-) turn!
                const cross = (-u1[0]) * u2[1] - (-u1[1]) * u2[0];
                const sweep = Math.PI - 2 * halfAng;
                const bulge = (cross >= 0 ? 1 : -1) * Math.tan(sweep / 4);
                newVerts.push({ x: pA[0], y: pA[1], bulge });
                newVerts.push({ x: pB[0], y: pB[1], bulge: 0 });
              } else {
                newVerts.push({ x: cur.x, y: cur.y, bulge: 0 });
              }
            }
            const ext210 = pe.dxf.find(p => p[0] === 210);
            const thk39 = pe.dxf.find(p => p[0] === 39);
            const header = pe.dxf.filter(([c]) => ![10, 40, 41, 42, 90, 39, 210].includes(c));
            header.push([90, newVerts.length]);
            header.push(thk39 ? [39, thk39[1]] : [39, 0.0]);
            for (const v of newVerts) {
              header.push([10, [v.x, v.y]]);
              header.push([40, 0.0]);
              header.push([41, 0.0]);
              header.push([42, Math.abs(v.bulge) > 1e-12 ? v.bulge : 0.0]);
            }
            header.push(ext210 ? [210, [...ext210[1]]] : [210, [0, 0, 1]]);
            pe.dxf = header;
            db.modified = true;
          }
        }
        return chainIfNextCmd();
      }
      do {
        consumeOptions();
        const p1 = getEntPick();
        if (!p1) break;
        const p2 = getEntPick();
        if (!p2) break;
        doSingleFillet(p1, p2);
      } while (multipleMode && idx.i < args.length);
      return chainIfNextCmd();
    }

    case 'CHAMFER': {
      let d1 = db.getSysvar('CHAMFERA') ?? 0.0;
      let d2 = db.getSysvar('CHAMFERB') ?? 0.0;
      let trimMode = (db.getSysvar('TRIMMODE') ?? 1) !== 0;
      let polyMode = false;
      let multipleMode = false;
      const ucs = db.getUcs();
      const consumeOptions = () => {
        while (idx.i < args.length && args[idx.i]?.tag === 'STR') {
          const t = normToken(args[idx.i]);
          if (t === 'D' || t === 'DISTANCES') {
            idx.i++;
            if (isNum(args[idx.i])) { d1 = args[idx.i++].value; db.setSysvar('CHAMFERA', d1); }
            if (isNum(args[idx.i])) { d2 = args[idx.i++].value; db.setSysvar('CHAMFERB', d2); }
            db.setSysvar('CHAMMODE', 0);
          } else if (t === 'A' || t === 'ANGLE') {
            idx.i++;
            const len = isNum(args[idx.i]) ? args[idx.i++].value : 0.0;
            const deg = isNum(args[idx.i]) ? args[idx.i++].value : 45.0;
            d1 = len;
            d2 = len * Math.tan((deg * Math.PI) / 180);
            db.setSysvar('CHAMFERA', d1);
            db.setSysvar('CHAMFERB', d2);
            db.setSysvar('CHAMFERC', len);
            db.setSysvar('CHAMFERD', deg);
            db.setSysvar('CHAMMODE', 1);
          } else if (t === 'E' || t === 'METHOD') {
            idx.i++;
            if (idx.i < args.length && args[idx.i]?.tag === 'STR') {
              const mm = normToken(args[idx.i++]);
              db.setSysvar('CHAMMODE', mm.startsWith('A') ? 1 : 0);
            }
          } else if (t === 'T' || t === 'TRIM') {
            idx.i++;
            if (idx.i < args.length && args[idx.i]?.tag === 'STR') {
              trimMode = !normToken(args[idx.i++]).startsWith('N');
              db.setSysvar('TRIMMODE', trimMode ? 1 : 0);
            }
          } else if (t === 'P' || t === 'POLYLINE') {
            polyMode = true;
            idx.i++;
          } else if (t === 'M' || t === 'MULTIPLE') {
            multipleMode = true;
            idx.i++;
          } else break;
        }
      };
      const getEntPick = () => {
        if (idx.i >= args.length) return null;
        const a = args[idx.i];
        if (a?.tag === 'STR' && a.value === '') { idx.i++; return null; }
        if (isChainableCmdArg(a)) return null;
        if (a?.tag === 'STR' && (normToken(a) === 'L' || normToken(a) === 'LAST')) {
          idx.i++;
          return { ent: db.entlast(), pickPt: null };
        }
        if (a?.tag === 'ENAME') { idx.i++; return { ent: db.getEntityById(a.id), pickPt: null }; }
        if (a?.tag === 'CONS' && a.car?.tag === 'ENAME') {
          idx.i++;
          let pickPt = null;
          if (a.cdr?.tag === 'CONS' && a.cdr.car?.tag === 'CONS') {
            try { pickPt = ucsToWcs(pointToJs(a.cdr.car), ucs, false); } catch { pickPt = null; }
          }
          return { ent: db.getEntityById(a.car.id), pickPt };
        }
        const pickPt = consumePointArg(db, args, idx);
        if (pickPt) return { ent: findNearestEntityToPoint(db, pickPt), pickPt };
        idx.i++;
        return null;
      };
      const pickKeptEndpoint = (p0, p1, ip, pickPt) => {
        if (pickPt) {
          const vPick = [pickPt[0] - ip[0], pickPt[1] - ip[1]];
          const k0 = (p0[0] - ip[0]) * vPick[0] + (p0[1] - ip[1]) * vPick[1];
          const k1 = (p1[0] - ip[0]) * vPick[0] + (p1[1] - ip[1]) * vPick[1];
          if (Math.abs(k0 - k1) > 1e-9) return k0 > k1 ? p0 : p1;
        }
        return dist2(p0, ip) >= dist2(p1, ip) ? p0 : p1;
      };
      consumeOptions();
      if (polyMode) {
        const pe = getEntPick()?.ent;
        if (pe && !pe.deleted && getDxfValue(pe.dxf, 0) === 'LWPOLYLINE' && !db.isLayerLocked(getDxfValue(pe.dxf, 8)) && (d1 > 1e-9 || d2 > 1e-9)) {
          const { verts, closed } = extractLwPolyVerts(pe.dxf);
          const n = verts.length;
          if (n >= 3) {
            const newVerts = [];
            for (let k = 0; k < n; k++) {
              const isCorner = closed || (k > 0 && k < n - 1);
              if (!isCorner) { newVerts.push({ x: verts[k].x, y: verts[k].y, bulge: 0 }); continue; }
              const prev = verts[(k - 1 + n) % n], cur = verts[k], next = verts[(k + 1) % n];
              const len1 = dist2([cur.x, cur.y], [prev.x, prev.y]);
              const len2 = dist2([cur.x, cur.y], [next.x, next.y]);
              if (d1 < len1 * 0.499 && d2 < len2 * 0.499 && len1 > 1e-9 && len2 > 1e-9) {
                const u1 = vNorm([prev.x - cur.x, prev.y - cur.y, 0]);
                const u2 = vNorm([next.x - cur.x, next.y - cur.y, 0]);
                newVerts.push({ x: cur.x + u1[0] * d1, y: cur.y + u1[1] * d1, bulge: 0 });
                newVerts.push({ x: cur.x + u2[0] * d2, y: cur.y + u2[1] * d2, bulge: 0 });
              } else {
                newVerts.push({ x: cur.x, y: cur.y, bulge: 0 });
              }
            }
            const ext210 = pe.dxf.find(p => p[0] === 210);
            const thk39 = pe.dxf.find(p => p[0] === 39);
            const header = pe.dxf.filter(([c]) => ![10, 40, 41, 42, 90, 39, 210].includes(c));
            header.push([90, newVerts.length]);
            header.push(thk39 ? [39, thk39[1]] : [39, 0.0]);
            for (const v of newVerts) {
              header.push([10, [v.x, v.y]]);
              header.push([40, 0.0]);
              header.push([41, 0.0]);
              header.push([42, 0.0]);
            }
            header.push(ext210 ? [210, [...ext210[1]]] : [210, [0, 0, 1]]);
            pe.dxf = header;
            db.modified = true;
          }
        }
        return isCmdf ? T_SYM : NIL;
      }
      do {
        consumeOptions();
        const p1 = getEntPick();
        if (!p1) break;
        const p2 = getEntPick();
        if (!p2) break;
        const e1 = p1.ent, e2 = p2.ent;
        if (e1 && e2 && !e1.deleted && !e2.deleted &&
            !db.isLayerLocked(getDxfValue(e1.dxf, 8)) && !db.isLayerLocked(getDxfValue(e2.dxf, 8)) &&
            getDxfValue(e1.dxf, 0) === 'LINE' && getDxfValue(e2.dxf, 0) === 'LINE') {
          const a0 = getDxfValue(e1.dxf, 10), a1 = getDxfValue(e1.dxf, 11);
          const b0 = getDxfValue(e2.dxf, 10), b1 = getDxfValue(e2.dxf, 11);
          const ips = intersectLineLine2D(a0, a1, b0, b1, true, true);
          if (ips.length > 0) {
            const ip = ips[0];
            const farA = pickKeptEndpoint(a0, a1, ip, p1.pickPt);
            const farB = pickKeptEndpoint(b0, b1, ip, p2.pickPt);
            const cA = vAdd(ip, vScale(vNorm(vSub(farA, ip)), d1));
            const cB = vAdd(ip, vScale(vNorm(vSub(farB, ip)), d2));
            if (trimMode) {
              setDxfPair(e1.dxf, farA === a0 ? 11 : 10, cA);
              setDxfPair(e2.dxf, farB === b0 ? 11 : 10, cB);
            }
            if (d1 > 1e-9 || d2 > 1e-9) {
              db.addEntity([[0, 'LINE'], [8, getDxfValue(e1.dxf, 8) || '0'], [10, cA], [11, cB]]);
            }
            db.modified = true;
          }
        }
      } while (multipleMode && idx.i < args.length);
      return isCmdf ? T_SYM : NIL;
    }

    case 'STRETCH': {
      let stretchBox = null;
      let ids = [];
      if (idx.i < args.length && args[idx.i]?.tag === 'STR' && (normToken(args[idx.i]) === 'C' || normToken(args[idx.i]) === 'CROSSING')) {
        idx.i++;
        const c1 = consumePointArg(db, args, idx);
        const c2 = consumePointArg(db, args, idx);
        if (c1 && c2) {
          stretchBox = {
            minX: Math.min(c1[0], c2[0]) - 1e-6, maxX: Math.max(c1[0], c2[0]) + 1e-6,
            minY: Math.min(c1[1], c2[1]) - 1e-6, maxY: Math.max(c1[1], c2[1]) + 1e-6
          };
          for (const e of db.getTopLevelEntities()) {
            if (entityInBox(e, c1, c2, true, db)) ids.push(e.id);
          }
        }
        if (idx.i < args.length && isEmptyStr(args[idx.i])) idx.i++;
      } else {
        ids = collectEntityIdsFromArgs(db, args, idx);
      }
      const p1 = consumePointArg(db, args, idx) || [0, 0, 0];
      let dx = 0, dy = 0, dz = 0;
      if (idx.i < args.length && isEmptyStr(args[idx.i])) {
        idx.i++;
        // AutoCAD implicit displacement: first point IS displacement when second point is Enter ""
        dx = p1[0]; dy = p1[1]; dz = p1[2] || 0;
      } else {
        const p2 = consumePointArg(db, args, idx) || p1;
        dx = p2[0] - p1[0]; dy = p2[1] - p1[1]; dz = (p2[2] || 0) - (p1[2] || 0);
      }
      const inBox = (pt) => !stretchBox || (pt[0] >= stretchBox.minX && pt[0] <= stretchBox.maxX && pt[1] >= stretchBox.minY && pt[1] <= stretchBox.maxY);
      for (const id of ids) {
        const e = db.getEntityById(id);
        if (!e || e.deleted || db.isLayerLocked(getDxfValue(e.dxf, 8))) continue;
        if (!stretchBox) {
          db._translateDxfPairs(e.dxf, dx, dy, dz);
          if (e.subentities) {
            for (const sid of e.subentities) {
              const sub = db.getEntityById(sid);
              if (sub && !sub.deleted) db._translateDxfPairs(sub.dxf, dx, dy, dz);
            }
          }
        } else {
          const et = getDxfValue(e.dxf, 0);
          if (et === 'LINE' || et === 'LWPOLYLINE' || et === 'SOLID' || et === '3DFACE' || et === 'DIMENSION') {
            for (const pair of e.dxf) {
              const c = pair[0], v = pair[1];
              if (!Array.isArray(v)) continue;
              if (c === 10 || c === 11 || c === 12 || c === 13 || c === 14) {
                if (inBox(v)) {
                  pair[1] = v.length === 2 ? [v[0] + dx, v[1] + dy] : [v[0] + dx, v[1] + dy, (v[2] || 0) + dz];
                }
              }
            }
            if (et === 'DIMENSION') {
              const p13 = getDxfValue(e.dxf, 13), p14 = getDxfValue(e.dxf, 14);
              const dType = (getDxfValue(e.dxf, 70) || 0) & 7;
              if (p13 && p14) {
                if (dType === 0) {
                  const rot = getDxfValue(e.dxf, 50) || 0.0;
                  setDxfPair(e.dxf, 42, Math.abs((p14[0] - p13[0]) * Math.cos(rot) + (p14[1] - p13[1]) * Math.sin(rot)));
                } else {
                  setDxfPair(e.dxf, 42, dist3(p13, p14));
                }
              }
            }
          } else if (et === 'POLYLINE' && e.subentities) {
            for (const sid of e.subentities) {
              const sub = db.getEntityById(sid);
              if (!sub || sub.deleted || getDxfValue(sub.dxf, 0) !== 'VERTEX') continue;
              const vp = getDxfValue(sub.dxf, 10);
              if (vp && inBox(vp)) setDxfPair(sub.dxf, 10, [vp[0] + dx, vp[1] + dy, (vp[2] || 0) + dz]);
            }
          } else {
            const p10 = getDxfValue(e.dxf, 10);
            if (p10 && inBox(p10)) {
              db._translateDxfPairs(e.dxf, dx, dy, dz);
              if (e.subentities) {
                for (const sid of e.subentities) {
                  const sub = db.getEntityById(sid);
                  if (sub && !sub.deleted) db._translateDxfPairs(sub.dxf, dx, dy, dz);
                }
              }
            }
          }
        }
        db.modified = true;
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'LENGTHEN': {
      // Per AutoCAD LENGTHEN command: selecting an entity directly (no DE/P/T/DY option)
      // reports its current length and sets PERIMETER without modifying the entity!
      const isModeStr = idx.i < args.length && args[idx.i]?.tag === 'STR' && /^(?:DE|DELTA|P|PERCENT|T|TOTAL|DY|DYNAMIC)$/i.test(normToken(args[idx.i]));
      if (!isModeStr && idx.i < args.length) {
        const qIds = collectEntityIdsFromArgs(db, args, idx);
        for (const id of qIds) {
          const e = db.getEntityById(id);
          if (!e || e.deleted) continue;
          const ep = curveEndParam(e, db);
          if (ep !== null) {
            const len = curveDistAtParam(e, ep, db);
            db.setSysvar('PERIMETER', len);
            session.print(`\nCurrent length: ${len.toFixed(4)}`);
          }
        }
        return isCmdf ? T_SYM : NIL;
      }
      const mode = isModeStr ? normToken(args[idx.i++]) : 'T';
      const val = idx.i < args.length && isNum(args[idx.i]) ? args[idx.i++].value : 10;
      const ids = collectEntityIdsFromArgs(db, args, idx);
      for (const id of ids) {
        const e = db.getEntityById(id);
        if (!e || e.deleted || db.isLayerLocked(getDxfValue(e.dxf, 8))) continue;
        const et = getDxfValue(e.dxf, 0);
        if (et === 'LINE') {
          const p0 = getDxfValue(e.dxf, 10), p1 = getDxfValue(e.dxf, 11);
          const curL = dist3(p0, p1);
          if (curL < 1e-9) continue;
          const targetL = mode.startsWith('DE') ? curL + val : mode.startsWith('P') ? curL * (val / 100) : val;
          const dir = vNorm(vSub(p1, p0));
          setDxfPair(e.dxf, 11, vAdd(p0, vScale(dir, Math.max(1e-6, targetL))));
          db.modified = true;
        } else if (et === 'ARC') {
          const r = getDxfValue(e.dxf, 40) || 1;
          const sa = getDxfValue(e.dxf, 50) || 0;
          let ea = getDxfValue(e.dxf, 51) || 0;
          if (ea <= sa) ea += TWO_PI;
          const curSweep = ea - sa;
          const curL = r * curSweep;
          const targetL = mode.startsWith('DE') ? curL + val : mode.startsWith('P') ? curL * (val / 100) : val;
          const newSweep = Math.max(1e-6, Math.min(TWO_PI - 1e-6, targetL / r));
          setDxfPair(e.dxf, 51, normAngle(sa + newSweep));
          db.modified = true;
        } else if (et === 'LWPOLYLINE') {
          const { verts, closed } = extractLwPolyVerts(e.dxf);
          const ep = curveEndParam(e, db);
          if (!closed && verts.length >= 2 && ep !== null) {
            const curL = curveDistAtParam(e, ep, db);
            const targetL = mode.startsWith('DE') ? curL + val : mode.startsWith('P') ? curL * (val / 100) : val;
            const delta = targetL - curL;
            const last = verts.length - 1;
            const va = verts[last - 1], vb = verts[last];
            const segLen = Math.hypot(vb.x - va.x, vb.y - va.y);
            if (segLen > 1e-9 && segLen + delta > 1e-6) {
              const ux = (vb.x - va.x) / segLen, uy = (vb.y - va.y) / segLen;
              const newEnd = [vb.x + ux * delta, vb.y + uy * delta];
              for (let k = e.dxf.length - 1; k >= 0; k--) {
                if (e.dxf[k][0] === 10) { e.dxf[k][1] = newEnd; break; }
              }
              db.modified = true;
            }
          }
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'DIVIDE':
    case 'MEASURE': {
      const lay = db.getSysvar('CLAYER') || '0';
      const ucs = db.getUcs();
      const a = args[idx.i++];
      let ent = null;
      let pickPt = null;
      if (a?.tag === 'ENAME') ent = db.getEntityById(a.id);
      else if (a?.tag === 'CONS' && a.car?.tag === 'ENAME') {
        ent = db.getEntityById(a.car.id);
        if (a.cdr?.tag === 'CONS' && a.cdr.car?.tag === 'CONS') {
          try { pickPt = ucsToWcs(pointToJs(a.cdr.car), ucs, false); } catch { pickPt = null; }
        }
      }
      let blockName = null;
      let alignBlock = true;
      if (idx.i < args.length && args[idx.i]?.tag === 'STR' && normToken(args[idx.i]).startsWith('B')) {
        idx.i++;
        blockName = args[idx.i]?.tag === 'STR' ? args[idx.i++].value : null;
        if (idx.i < args.length && args[idx.i]?.tag === 'STR') {
          const tok = normToken(args[idx.i++]);
          alignBlock = !tok.startsWith('N');
        }
      }
      let param = 2;
      if (idx.i < args.length) {
        if (isNum(args[idx.i])) param = args[idx.i++].value;
        else if (args[idx.i]?.tag === 'STR' && Number.isFinite(parseFloat(args[idx.i].value))) param = parseFloat(args[idx.i++].value);
      }
      if (ent && !ent.deleted) {
        const sp = curveStartParam(ent, db);
        const ep = curveEndParam(ent, db);
        const totalLen = ep !== null ? curveDistAtParam(ent, ep, db) : 0;
        const closed = curveIsClosed(ent, db);
        const dists = [];
        if (cmdName === 'DIVIDE' && param >= 2) {
          const startK = closed ? 0 : 1;
          for (let k = startK; k < param; k++) dists.push((totalLen * k) / param);
        } else if (cmdName === 'MEASURE' && param > 1e-9) {
          let reverseFromEnd = false;
          if (!closed && pickPt && sp !== null && ep !== null) {
            const pStart = curvePointAtParam(ent, sp, db);
            const pEnd = curvePointAtParam(ent, ep, db);
            if (pStart && pEnd && dist3(pickPt, pEnd) < dist3(pickPt, pStart)) reverseFromEnd = true;
          }
          if (reverseFromEnd) {
            for (let d = totalLen - param; d > 1e-9; d -= param) dists.push(d);
          } else {
            for (let d = param; d < totalLen - 1e-9; d += param) dists.push(d);
          }
        }
        const createdIds = [];
        for (const d of dists) {
          const u = curveParamAtDist(ent, d, db);
          if (u === null) continue;
          const pt = curvePointAtParam(ent, u, db);
          if (blockName) {
            let rot = 0.0;
            if (alignBlock) {
              const drv = curveFirstDeriv(ent, u, db);
              if (drv && Math.hypot(drv[0], drv[1]) > 1e-12) rot = normAngle(Math.atan2(drv[1], drv[0]));
            }
            const ins = db.addEntity([[0, 'INSERT'], [8, lay], [2, blockName], [10, pt], [41, 1.0], [42, 1.0], [43, 1.0], [50, rot]]);
            if (ins) createdIds.push(ins.id);
          } else {
            const pEnt = db.addEntity([[0, 'POINT'], [8, lay], [10, pt]]);
            if (pEnt) createdIds.push(pEnt.id);
          }
        }
        // Autodesk AutoCAD Reference: DIVIDE and MEASURE place created POINT/INSERT objects in the Previous selection set
        if (createdIds.length > 0) db.previousSelection = createdIds;
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'ARRAY':
    case '-ARRAY': {
      const ids = collectEntityIdsFromArgs(db, args, idx);
      const kind = idx.i < args.length && args[idx.i]?.tag === 'STR' ? normToken(args[idx.i++]) : 'R';
      if (kind.startsWith('P')) {
        const center = consumePointArg(db, args, idx) || [0, 0, 0];
        const count = Math.max(1, isNum(args[idx.i]) ? Math.trunc(args[idx.i++].value) : 4);
        const fillDeg = isNum(args[idx.i]) ? args[idx.i++].value : 360;
        let rotateItems = true;
        if (idx.i < args.length && args[idx.i]?.tag === 'STR') {
          const rTok = normToken(args[idx.i]);
          if (rTok === 'N' || rTok === 'NO') { rotateItems = false; idx.i++; }
          else if (rTok === 'Y' || rTok === 'YES' || rTok === '') { idx.i++; }
        }
        const fillRad = fillDeg * Math.PI / 180;
        const step = Math.abs(Math.abs(fillDeg) - 360) < 1e-6 ? fillRad / count : fillRad / Math.max(1, count - 1);
        for (const id of ids) {
          const srcEnt = db.getEntityById(id);
          const bb = srcEnt ? entityBoundingBox(srcEnt, db) : null;
          const refPt = bb ? [(bb.min[0] + bb.max[0]) / 2, (bb.min[1] + bb.max[1]) / 2] : [center[0], center[1]];
          for (let k = 1; k < count; k++) {
            const cp = db.cloneEntity(id);
            if (!cp) continue;
            const a = step * k, ca = Math.cos(a), sa = Math.sin(a);
            if (rotateItems) {
              db.transformEntityByMatrix(cp, [
                [ca, -sa, 0, center[0] - center[0] * ca + center[1] * sa],
                [sa,  ca, 0, center[1] - center[0] * sa - center[1] * ca],
                [0, 0, 1, 0], [0, 0, 0, 1]
              ]);
            } else {
              const rx = refPt[0] - center[0], ry = refPt[1] - center[1];
              const nx = center[0] + rx * ca - ry * sa;
              const ny = center[1] + rx * sa + ry * ca;
              db.transformEntityByMatrix(cp, [
                [1, 0, 0, nx - refPt[0]],
                [0, 1, 0, ny - refPt[1]],
                [0, 0, 1, 0], [0, 0, 0, 1]
              ]);
            }
          }
        }
      } else {
        const rows = Math.max(1, isNum(args[idx.i]) ? Math.trunc(args[idx.i++].value) : 2);
        const cols = Math.max(1, isNum(args[idx.i]) ? Math.trunc(args[idx.i++].value) : 2);
        let rowDist = 10, colDist = 10;
        if (rows === 1 && cols > 1) {
          const d1 = isNum(args[idx.i]) ? args[idx.i++].value : 10;
          if (idx.i < args.length && isNum(args[idx.i])) { rowDist = d1; colDist = args[idx.i++].value; }
          else { colDist = d1; }
        } else if (cols === 1 && rows > 1) {
          rowDist = isNum(args[idx.i]) ? args[idx.i++].value : 10;
          if (idx.i < args.length && isNum(args[idx.i])) colDist = args[idx.i++].value;
        } else {
          rowDist = isNum(args[idx.i]) ? args[idx.i++].value : 10;
          colDist = isNum(args[idx.i]) ? args[idx.i++].value : 10;
        }
        for (const id of ids) {
          for (let r = 0; r < rows; r++) {
            for (let c = 0; c < cols; c++) {
              if (r === 0 && c === 0) continue;
              db.cloneEntity(id, { dx: c * colDist, dy: r * rowDist });
            }
          }
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'ALIGN': {
      const ids = collectEntityIdsFromArgs(db, args, idx);
      const s1 = consumePointArg(db, args, idx);
      const d1 = consumePointArg(db, args, idx);
      const s2 = consumePointArg(db, args, idx);
      const d2 = consumePointArg(db, args, idx);
      if (idx.i < args.length && isEmptyStr(args[idx.i])) idx.i++;
      const doScale = idx.i < args.length && args[idx.i]?.tag === 'STR' && normToken(args[idx.i++]).startsWith('Y');
      if (s1 && d1) {
        const ang = (s2 && d2) ? Math.atan2(d2[1] - d1[1], d2[0] - d1[0]) - Math.atan2(s2[1] - s1[1], s2[0] - s1[0]) : 0;
        const sc = (doScale && s2 && d2 && dist2(s1, s2) > 1e-9) ? dist2(d1, d2) / dist2(s1, s2) : 1.0;
        const ca = Math.cos(ang) * sc, sa = Math.sin(ang) * sc;
        const mat = [
          [ca, -sa, 0, d1[0] - (ca * s1[0] - sa * s1[1])],
          [sa,  ca, 0, d1[1] - (sa * s1[0] + ca * s1[1])],
          [0, 0, sc, (d1[2] || 0) - sc * (s1[2] || 0)],
          [0, 0, 0, 1]
        ];
        for (const id of ids) {
          const e = db.getEntityById(id);
          if (e && !e.deleted && !db.isLayerLocked(getDxfValue(e.dxf, 8))) db.transformEntityByMatrix(e, mat);
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'CHANGE': {
      const ids = collectEntityIdsFromArgs(db, args, idx);
      if (idx.i < args.length && args[idx.i]?.tag === 'STR' && normToken(args[idx.i]).startsWith('P')) {
        idx.i++;
        const colorMap = { BYLAYER: 256, BYBLOCK: 0, RED: 1, YELLOW: 2, GREEN: 3, CYAN: 4, BLUE: 5, MAGENTA: 6, WHITE: 7 };
        while (idx.i < args.length && !isEmptyStr(args[idx.i])) {
          const prop = normToken(args[idx.i++]);
          const val = args[idx.i++];
          if (!val) break;
          for (const id of ids) {
            const e = db.getEntityById(id);
            if (!e || e.deleted || db.isLayerLocked(getDxfValue(e.dxf, 8))) continue;
            if (prop === 'LA' || prop === 'LAYER') { const nm = val.value; db.ensureLayer(nm); setDxfPair(e.dxf, 8, nm); }
            else if (prop === 'C' || prop === 'COLOR') {
              let ci = 256;
              if (isNum(val)) ci = Math.trunc(val.value);
              else if (val.tag === 'STR') {
                const up = val.value.trim().toUpperCase();
                if (up in colorMap) ci = colorMap[up];
                else if (/^\d+$/.test(up)) ci = parseInt(up, 10);
              }
              setDxfPair(e.dxf, 62, ci);
            } else if (prop === 'LT' || prop === 'LTYPE') setDxfPair(e.dxf, 6, val.value);
            else if (prop === 'S' || prop === 'LTSCALE') setDxfPair(e.dxf, 48, isNum(val) ? val.value : parseFloat(val.value) || 1.0);
            else if (prop === 'LW' || prop === 'LWEIGHT') {
              const raw = isNum(val) ? val.value : parseFloat(val.value);
              setDxfPair(e.dxf, 370, Number.isFinite(raw) ? (raw < 10 && raw > 0 ? Math.round(raw * 100) : Math.trunc(raw)) : -1);
            } else if (prop === 'T' || prop === 'THICKNESS') setDxfPair(e.dxf, 39, isNum(val) ? val.value : parseFloat(val.value) || 0);
            else if (prop === 'E' || prop === 'ELEV') {
              const elev = isNum(val) ? val.value : (parseFloat(val.value) || 0);
              const et = getDxfValue(e.dxf, 0);
              if (et === 'LWPOLYLINE') setDxfPair(e.dxf, 38, elev);
              else {
                for (const p of e.dxf) {
                  if ((p[0] === 10 || p[0] === 11 || p[0] === 12 || p[0] === 13) && Array.isArray(p[1])) {
                    p[1] = [p[1][0], p[1][1], elev];
                  }
                }
              }
            }
            db.modified = true;
          }
        }
      } else if (idx.i < args.length) {
        // Direct CHANGE point/text modification (no _P): moves closest LINE endpoint, resizes CIRCLE radius, or edits TEXT properties
        const changePt = isEmptyStr(args[idx.i]) ? (idx.i++, null) : consumePointArg(db, args, idx);
        for (const id of ids) {
          const e = db.getEntityById(id);
          if (!e || e.deleted || db.isLayerLocked(getDxfValue(e.dxf, 8))) continue;
          const et = getDxfValue(e.dxf, 0);
          if (et === 'LINE' && changePt) {
            const p0 = getDxfValue(e.dxf, 10) || [0, 0, 0];
            const p1 = getDxfValue(e.dxf, 11) || [0, 0, 0];
            if (dist2(p0, changePt) <= dist2(p1, changePt)) setDxfPair(e.dxf, 10, changePt);
            else setDxfPair(e.dxf, 11, changePt);
            db.modified = true;
          } else if (et === 'CIRCLE' && changePt) {
            const c = getDxfValue(e.dxf, 10) || [0, 0, 0];
            const r = dist2(c, changePt);
            if (r > 1e-12) { setDxfPair(e.dxf, 40, r); db.modified = true; }
          } else if (et === 'TEXT') {
            if (changePt) setDxfPair(e.dxf, 10, changePt);
            if (idx.i < args.length) {
              const stArg = args[idx.i++];
              if (stArg?.tag === 'STR' && stArg.value !== '') setDxfPair(e.dxf, 7, stArg.value);
            }
            if (idx.i < args.length) {
              const hArg = args[idx.i++];
              if (isNum(hArg)) setDxfPair(e.dxf, 40, hArg.value);
              else if (hArg?.tag === 'STR' && hArg.value !== '' && Number.isFinite(parseFloat(hArg.value))) setDxfPair(e.dxf, 40, parseFloat(hArg.value));
            }
            if (idx.i < args.length) {
              const rArg = args[idx.i++];
              if (isNum(rArg)) setDxfPair(e.dxf, 50, normAngle(rArg.value * Math.PI / 180));
              else if (rArg?.tag === 'STR' && rArg.value !== '' && Number.isFinite(parseFloat(rArg.value))) setDxfPair(e.dxf, 50, normAngle(parseFloat(rArg.value) * Math.PI / 180));
            }
            if (idx.i < args.length) {
              const tArg = args[idx.i++];
              if (tArg?.tag === 'STR' && tArg.value !== '') setDxfPair(e.dxf, 1, tArg.value);
            }
            db.modified = true;
          }
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'MATCHPROP': {
      const srcArg = args[idx.i++];
      const srcId = srcArg?.tag === 'ENAME' ? srcArg.id
        : (srcArg?.tag === 'CONS' && srcArg.car?.tag === 'ENAME' ? srcArg.car.id : null);
      const src = srcId != null ? db.getEntityById(srcId) : null;
      const dstIds = collectEntityIdsFromArgs(db, args, idx);
      if (src && !src.deleted) {
        const srcType = String(getDxfValue(src.dxf, 0) || '').toUpperCase();
        const copyOrClear = (d, code) => {
          const v = getDxfValue(src.dxf, code);
          if (v !== undefined) setDxfPair(d.dxf, code, v);
          else {
            const pIdx = d.dxf.findIndex(p => p[0] === code);
            if (pIdx >= 0) d.dxf.splice(pIdx, 1);
          }
        };
        const lay = getDxfValue(src.dxf, 8);
        for (const id of dstIds) {
          const d = db.getEntityById(id);
          if (!d || d.deleted || db.isLayerLocked(getDxfValue(d.dxf, 8))) continue;
          if (lay) setDxfPair(d.dxf, 8, lay);
          for (const code of [62, 420, 430, 6, 48, 370, 440, 39, 390]) copyOrClear(d, code);
          const dstType = String(getDxfValue(d.dxf, 0) || '').toUpperCase();
          if ((srcType === 'TEXT' || srcType === 'MTEXT') && (dstType === 'TEXT' || dstType === 'MTEXT')) {
            for (const code of [7, 40]) {
              const v = getDxfValue(src.dxf, code);
              if (v !== undefined) setDxfPair(d.dxf, code, v);
            }
          } else if (srcType === 'LWPOLYLINE' && dstType === 'LWPOLYLINE') {
            copyOrClear(d, 43);
          } else if (srcType === 'HATCH' && dstType === 'HATCH') {
            for (const code of [2, 41, 52]) {
              const v = getDxfValue(src.dxf, code);
              if (v !== undefined) setDxfPair(d.dxf, code, v);
            }
          } else if (['DIMENSION', 'LEADER', 'MULTILEADER'].includes(srcType) && ['DIMENSION', 'LEADER', 'MULTILEADER'].includes(dstType)) {
            const v = getDxfValue(src.dxf, 3);
            if (v !== undefined) setDxfPair(d.dxf, 3, v);
          }
          db.modified = true;
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'PASTECLIP':
    case 'PASTEORIG': {
      const base = db.clipboard.basePoint || [0, 0, 0];
      const targetPt = cmdName === 'PASTEORIG' ? base : (consumePointArg(db, args, idx) || [0, 0, 0]);
      const dx = targetPt[0] - base[0], dy = targetPt[1] - base[1], dz = (targetPt[2] || 0) - (base[2] || 0);
      for (const item of db.clipboard.entities || []) {
        const pairs = cloneDxfPairs(item.dxf);
        if (dx !== 0 || dy !== 0 || dz !== 0) db._translateDxfPairs(pairs, dx, dy, dz);
        const added = db.addEntity(pairs, { xdata: item.xdata });
        if (item.regionData) {
          const rings = (item.regionData.rings || []).map(r => ({
            pts: (r.pts || []).map(p => [p[0] + dx, p[1] + dy]),
            sign: r.sign ?? 1
          }));
          added.regionData = rings.length > 0 ? computeRegionPropsFromRings(rings) : JSON.parse(JSON.stringify(item.regionData));
        }
        if (item.tableData) added.tableData = JSON.parse(JSON.stringify(item.tableData));
        if (item.mlProps) added.mlProps = JSON.parse(JSON.stringify(item.mlProps));
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'PURGE':
    case '-PURGE': {
      const kind = idx.i < args.length && args[idx.i]?.tag === 'STR' ? normToken(args[idx.i++]) : 'A';
      if (kind === 'Z' || kind === 'ZERO' || kind === 'ZEROLENGTH') {
        for (const e of db.getTopLevelEntities()) {
          if (e.deleted || db.isLayerLocked(getDxfValue(e.dxf, 8))) continue;
          const et = getDxfValue(e.dxf, 0);
          if (et === 'LINE') {
            const p0 = getDxfValue(e.dxf, 10), p1 = getDxfValue(e.dxf, 11);
            if (p0 && p1 && dist3(p0, p1) < 1e-9) db.entdel(e.id, false);
          } else if (et === 'LWPOLYLINE') {
            const ep = curveEndParam(e, db);
            if (ep !== null && curveDistAtParam(e, ep, db) < 1e-9) db.entdel(e.id, false);
          }
        }
        return isCmdf ? T_SYM : NIL;
      }
      if (kind === 'E' || kind === 'EMPTY' || kind === 'EMPTYTEXT') {
        for (const e of db.getTopLevelEntities()) {
          if (e.deleted || db.isLayerLocked(getDxfValue(e.dxf, 8))) continue;
          const et = getDxfValue(e.dxf, 0);
          if (et === 'TEXT' || et === 'MTEXT') {
            let txt = '';
            for (const [c, v] of e.dxf) if ((c === 3 || c === 1) && typeof v === 'string') txt += v;
            if (txt.trim() === '') db.entdel(e.id, false);
          }
        }
        return isCmdf ? T_SYM : NIL;
      }
      const pat = (idx.i < args.length && args[idx.i]?.tag === 'STR' && !['Y', 'N', 'YES', 'NO'].includes(normToken(args[idx.i])))
        ? args[idx.i++].value
        : '*';
      const usedLayers = new Set(['0', 'DEFPOINTS', (db.getSysvar('CLAYER') || '0').toUpperCase()]);
      const usedBlocks = new Set(['*MODEL_SPACE', '*PAPER_SPACE']);
      const usedStyles = new Set(['STANDARD', (db.getSysvar('TEXTSTYLE') || 'STANDARD').toUpperCase()]);
      const usedLtypes = new Set(['CONTINUOUS', 'BYLAYER', 'BYBLOCK', (db.getSysvar('CELTYPE') || 'BYLAYER').toUpperCase()]);
      const usedDims = new Set(['STANDARD', (db.getSysvar('DIMSTYLE') || 'STANDARD').toUpperCase()]);
      const usedApps = new Set(['ACAD']);
      const scanEnt = (e) => {
        if (!e || e.deleted) return;
        usedLayers.add((getDxfValue(e.dxf, 8) || '0').toUpperCase());
        const et = getDxfValue(e.dxf, 0);
        if (et === 'INSERT') usedBlocks.add((getDxfValue(e.dxf, 2) || '').toUpperCase());
        const st = getDxfValue(e.dxf, 7); if (st) usedStyles.add(String(st).toUpperCase());
        const lt = getDxfValue(e.dxf, 6); if (lt) usedLtypes.add(String(lt).toUpperCase());
        if (et === 'DIMENSION' || et === 'ARC_DIMENSION' || et === 'LEADER') {
          const ds = getDxfValue(e.dxf, 3); if (ds) usedDims.add(String(ds).toUpperCase());
        }
        if (e.xdata) for (const app of e.xdata.keys()) usedApps.add(app.toUpperCase());
      };
      for (const e of db.getTopLevelEntities()) scanEnt(e);
      for (const b of db.tables.BLOCK.values()) {
        for (const be of b.entities || []) scanEnt(be);
      }
      for (const l of db.tables.LAYER.values()) {
        const lt = getDxfValue(l.dxf, 6); if (lt) usedLtypes.add(String(lt).toUpperCase());
        if (l.xdata) for (const app of l.xdata.keys()) usedApps.add(app.toUpperCase());
      }
      const doAll = (kind === 'A' || kind === 'ALL');
      if (doAll || kind === 'LA' || kind === 'LAYERS') {
        for (const [k, l] of [...db.tables.LAYER.entries()]) {
          if (!usedLayers.has(k) && wcmatch(l.name.toUpperCase(), pat.toUpperCase())) db.tables.LAYER.delete(k);
        }
      }
      if (doAll || kind === 'B' || kind === 'BLOCKS') {
        for (const [k, b] of [...db.tables.BLOCK.entries()]) {
          if (!b.isLayout && !usedBlocks.has(k) && wcmatch(b.name.toUpperCase(), pat.toUpperCase())) db.tables.BLOCK.delete(k);
        }
      }
      if (doAll || kind === 'ST' || kind === 'STYLES') {
        for (const [k, s] of [...db.tables.STYLE.entries()]) {
          if (!usedStyles.has(k) && wcmatch(s.name.toUpperCase(), pat.toUpperCase())) db.tables.STYLE.delete(k);
        }
      }
      if (doAll || kind === 'LT' || kind === 'LTYPES' || kind === 'LINETYPES') {
        for (const [k, lt] of [...db.tables.LTYPE.entries()]) {
          if (!usedLtypes.has(k) && wcmatch(lt.name.toUpperCase(), pat.toUpperCase())) db.tables.LTYPE.delete(k);
        }
      }
      if (doAll || kind === 'D' || kind === 'DIMSTYLES') {
        for (const [k, ds] of [...db.tables.DIMSTYLE.entries()]) {
          if (!usedDims.has(k) && wcmatch(ds.name.toUpperCase(), pat.toUpperCase())) db.tables.DIMSTYLE.delete(k);
        }
      }
      if (kind === 'R' || kind === 'REGAPPS') {
        for (const [k, a] of [...db.tables.APPID.entries()]) {
          if (!usedApps.has(k) && wcmatch(a.name.toUpperCase(), pat.toUpperCase())) db.tables.APPID.delete(k);
        }
      }
      db.modified = true;
      return isCmdf ? T_SYM : NIL;
    }

    case 'LAYOUT':
    case '-LAYOUT': {
      const argToName = (a) => a?.tag === 'STR' ? a.value : (isNum(a) ? String(a.value) : '');
      const sub = idx.i < args.length && args[idx.i]?.tag === 'STR' ? normToken(args[idx.i++]) : 'N';
      if (sub === 'N' || sub === 'NEW') {
        const nm = argToName(args[idx.i]) ? argToName(args[idx.i++]) : `Layout${db.layouts.size}`;
        db.ensureLayout(nm);
      } else if (sub === 'S' || sub === 'SET') {
        const nm = argToName(args[idx.i]) ? argToName(args[idx.i++]) : 'Model';
        const foundLay = [...db.layouts.values()].find(l => l.name.toUpperCase() === nm.toUpperCase());
        if (foundLay) db.setSysvar('CTAB', foundLay.name);
        else session.print(`\nLayout "${nm}" not found.`);
      } else if (sub === 'D' || sub === 'DELETE') {
        const nm = argToName(args[idx.i]) ? argToName(args[idx.i++]) : '';
        if (nm && nm.toUpperCase() !== 'MODEL') {
          for (const k of [...db.layouts.keys()]) if (k.toUpperCase() === nm.toUpperCase()) db.layouts.delete(k);
          for (const e of db.entities) {
            if (!e.deleted && (e.space || '').toUpperCase() === nm.toUpperCase()) db.entdel(e.id, false);
          }
        }
      } else if (sub === 'R' || sub === 'RENAME') {
        const oldNm = argToName(args[idx.i]) ? argToName(args[idx.i++]) : '';
        const newNm = argToName(args[idx.i]) ? argToName(args[idx.i++]) : '';
        const rec = [...db.layouts.values()].find(l => l.name.toUpperCase() === oldNm.toUpperCase());
        if (rec && newNm && rec.name.toUpperCase() !== 'MODEL') {
          const oldUpper = rec.name.toUpperCase();
          db.layouts.delete(rec.name);
          rec.name = newNm;
          db.layouts.set(newNm, rec);
          for (const e of db.entities) {
            if ((e.space || '').toUpperCase() === oldUpper) {
              e.space = newNm;
              setDxfPair(e.dxf, 410, newNm);
            }
          }
          if ((db.getSysvar('CTAB') || '').toUpperCase() === oldUpper) db.sysvars.set('CTAB', newNm);
          db.modified = true;
        }
      } else if (sub === 'C' || sub === 'COPY') {
        const srcNmRaw = (idx.i < args.length && args[idx.i]?.tag === 'STR' && !isEmptyStr(args[idx.i]))
          ? args[idx.i++].value
          : (idx.i < args.length && isEmptyStr(args[idx.i]) ? (idx.i++, db.getSysvar('CTAB') || 'Layout1') : (db.getSysvar('CTAB') || 'Layout1'));
        const dstNm = (idx.i < args.length && args[idx.i]?.tag === 'STR' && args[idx.i].value) ? args[idx.i++].value : `${srcNmRaw} (2)`;
        const srcRec = [...db.layouts.values()].find(l => l.name.toUpperCase() === srcNmRaw.toUpperCase());
        if (srcRec && srcRec.name.toUpperCase() !== 'MODEL') {
          const dstRec = db.ensureLayout(dstNm);
          for (const k of ['configName', 'canonicalMediaName', 'styleSheet', 'paperUnits', 'plotRotation', 'plotType', 'standardScale']) {
            if (srcRec[k] !== undefined) dstRec[k] = srcRec[k];
          }
          const srcEnts = db.getTopLevelEntities(srcRec.name);
          for (const se of srcEnts) {
            const clonedPairs = cloneDxfPairs(se.dxf);
            setDxfPair(clonedPairs, 410, dstRec.name);
            const ne = db.addEntity(clonedPairs, { space: dstRec.name });
            if (se.vpFrozenLayers) ne.vpFrozenLayers = new Set(se.vpFrozenLayers);
          }
          db.modified = true;
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'TEXTTOFRONT': {
      for (const e of db.getTopLevelEntities()) {
        const t = getDxfValue(e.dxf, 0);
        if (t === 'TEXT' || t === 'MTEXT' || t === 'DIMENSION' || t === 'MULTILEADER') e.drawOrder = db.nextDrawOrder++;
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'HATCHTOBACK': {
      let minOrder = 0;
      for (const e of db.entities) if (e.drawOrder < minOrder) minOrder = e.drawOrder;
      for (const e of db.getTopLevelEntities()) {
        if (getDxfValue(e.dxf, 0) === 'HATCH') e.drawOrder = --minOrder;
      }
      return isCmdf ? T_SYM : NIL;
    }

    case '-OVERKILL':
    case 'OVERKILL': {
      const ids = collectEntityIdsFromArgs(db, args, idx);
      const seen = new Set();
      for (const id of ids) {
        const e = db.getEntityById(id);
        if (!e || e.deleted || db.isLayerLocked(getDxfValue(e.dxf, 8))) continue;
        const et = getDxfValue(e.dxf, 0);
        const lay = getDxfValue(e.dxf, 8) || '0';
        let sig = null;
        if (et === 'LINE') {
          const p0 = getDxfValue(e.dxf, 10), p1 = getDxfValue(e.dxf, 11);
          const a = `${p0[0].toFixed(4)},${p0[1].toFixed(4)}`, b = `${p1[0].toFixed(4)},${p1[1].toFixed(4)}`;
          sig = `LINE|${lay}|${a < b ? a + '|' + b : b + '|' + a}`;
        } else if (et === 'CIRCLE') {
          const c = getDxfValue(e.dxf, 10) || [0, 0, 0], r = getDxfValue(e.dxf, 40) || 0;
          sig = `CIRCLE|${lay}|${c[0].toFixed(4)},${c[1].toFixed(4)}|${r.toFixed(4)}`;
        } else if (et === 'ARC') {
          const c = getDxfValue(e.dxf, 10) || [0, 0, 0], r = getDxfValue(e.dxf, 40) || 0;
          const sa = normAngle(getDxfValue(e.dxf, 50) || 0), ea = normAngle(getDxfValue(e.dxf, 51) || 0);
          sig = `ARC|${lay}|${c[0].toFixed(4)},${c[1].toFixed(4)}|${r.toFixed(4)}|${sa.toFixed(4)}|${ea.toFixed(4)}`;
        } else if (et === 'LWPOLYLINE') {
          const { verts, closed } = extractLwPolyVerts(e.dxf);
          const fwd = verts.map(v => `${v.x.toFixed(4)},${v.y.toFixed(4)}`).join(';');
          const rev = [...verts].reverse().map(v => `${v.x.toFixed(4)},${v.y.toFixed(4)}`).join(';');
          sig = `LWPOLY|${lay}|${closed ? 1 : 0}|${fwd < rev ? fwd : rev}`;
        }
        if (sig) {
          if (seen.has(sig)) db.entdel(e.id, false);
          else seen.add(sig);
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'BURST': {
      const ids = collectEntityIdsFromArgs(db, args, idx);
      for (const id of ids) {
        const e = db.getEntityById(id);
        if (!e || e.deleted || getDxfValue(e.dxf, 0) !== 'INSERT' || db.isLayerLocked(getDxfValue(e.dxf, 8))) continue;
        // Convert visible ATTRIB subentities into standalone TEXT before exploding block geometry!
        if (e.subentities) {
          for (const sid of e.subentities) {
            const sub = db.getEntityById(sid);
            if (sub && !sub.deleted && getDxfValue(sub.dxf, 0) === 'ATTRIB') {
              if ((getDxfValue(sub.dxf, 70) || 0) & 1) continue; // invisible attributes are discarded by BURST
              const txtPairs = cloneDxfPairs(sub.dxf).filter(([c]) => c !== 0 && c !== 2);
              txtPairs.unshift([0, 'TEXT']);
              db.addEntity(txtPairs, { space: e.space });
            }
          }
        }
        explodeEntityToDb(db, e);
        db.entdel(e.id, false);
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'FLATTEN': {
      const ids = collectEntityIdsFromArgs(db, args, idx);
      const flatPairs = (dxf) => {
        for (const pair of dxf) {
          if (Array.isArray(pair[1]) && pair[1].length >= 3 && pair[0] !== 210) {
            pair[1] = [pair[1][0], pair[1][1], 0.0];
          } else if (pair[0] === 38) {
            pair[1] = 0.0;
          }
        }
      };
      for (const id of ids) {
        const e = db.getEntityById(id);
        if (!e || e.deleted || db.isLayerLocked(getDxfValue(e.dxf, 8))) continue;
        flatPairs(e.dxf);
        if (Array.isArray(e.subentities)) {
          for (const sid of e.subentities) {
            const sub = db.getEntityById(sid);
            if (sub && !sub.deleted) flatPairs(sub.dxf);
          }
        }
        db.modified = true;
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'SETVAR': {
      // AutoCAD native SETVAR command: (command "_.SETVAR" varName value) or "?" wildcard query
      let varArg = args[idx.i++];
      if (isPause(varArg)) {
        const r = await session.host.prompt({ kind: 'GETSTRING', prompt: '\nEnter variable name or [?]: ' });
        if (r?.cancelled) throw new CancelError();
        varArg = makeStr(String(r?.value ?? ''));
      }
      const varName = varArg && varArg.tag === 'STR' ? varArg.value.trim().toUpperCase() : '';
      if (!varName) return isCmdf ? T_SYM : NIL;
      if (varName === '?') {
        const patArg = args[idx.i++];
        const pat = patArg && patArg.tag === 'STR' && patArg.value ? patArg.value : '*';
        for (const [k, v] of db.sysvars.entries()) {
          if (wcmatch(k, pat.toUpperCase())) session.print(`\n${k} = ${JSON.stringify(v)}`);
        }
        return isCmdf ? T_SYM : NIL;
      }
      let valArg = args[idx.i++];
      if (isPause(valArg)) {
        const r = await session.host.prompt({ kind: 'GETSTRING', prompt: `\nEnter new value for ${varName}: ` });
        if (r?.cancelled) throw new CancelError();
        const raw = r?.value;
        if (raw !== undefined && raw !== '') {
          const n = Number(raw);
          valArg = Number.isFinite(n) && String(raw).trim() !== '' ? makeReal(n) : makeStr(String(raw));
        }
      }
      if (valArg !== undefined && !isNil(valArg) && !isEmptyStr(valArg)) {
        let jsVal;
        if (valArg.tag === 'INT' || valArg.tag === 'REAL') jsVal = valArg.value;
        else if (valArg.tag === 'STR') {
          const cur = db.getSysvar(varName);
          jsVal = (typeof cur === 'number' && valArg.value.trim() !== '' && Number.isFinite(Number(valArg.value)))
            ? Number(valArg.value) : valArg.value;
        } else if (valArg.tag === 'CONS') {
          jsVal = pointToJs(valArg);
        }
        if (jsVal !== undefined) db.setSysvar(varName, jsVal);
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'ORTHO': {
      const tok = normToken(args[idx.i]);
      if (tok === 'ON' || tok === '1') db.setSysvar('ORTHOMODE', 1);
      else if (tok === 'OFF' || tok === '0') db.setSysvar('ORTHOMODE', 0);
      else db.setSysvar('ORTHOMODE', db.getSysvar('ORTHOMODE') ? 0 : 1);
      return isCmdf ? T_SYM : NIL;
    }

    case 'SNAP': {
      const a0 = args[idx.i];
      const tok = normToken(a0);
      if (tok === 'ON') db.setSysvar('SNAPMODE', 1);
      else if (tok === 'OFF') db.setSysvar('SNAPMODE', 0);
      else if (isNum(a0)) { db.setSysvar('SNAPMODE', 1); db.setSysvar('SNAPUNIT', [a0.value, a0.value]); }
      return isCmdf ? T_SYM : NIL;
    }

    case 'SELECT': {
      const ids = [];
      let removeMode = false;
      const applyId = (id) => {
        if (removeMode) {
          const pos = ids.indexOf(id);
          if (pos >= 0) ids.splice(pos, 1);
        } else if (!ids.includes(id)) {
          ids.push(id);
        }
      };
      const curSpace = db.getSysvar('TILEMODE') === 1 ? 'Model' : (db.getSysvar('CTAB') || 'Layout1');
      while (idx.i < args.length) {
        const cur = args[idx.i];
        if (isEmptyStr(cur)) { idx.i++; break; }
        const tok = cur?.tag === 'STR' ? normToken(cur) : '';
        if (tok === 'R' || tok === 'REMOVE') { removeMode = true; idx.i++; continue; }
        if (tok === 'A' || tok === 'ADD') { removeMode = false; idx.i++; continue; }
        if (tok === 'AU' || tok === 'AUTO' || tok === 'SI' || tok === 'SINGLE' || tok === 'M' || tok === 'MULTIPLE') {
          idx.i++;
          continue;
        }
        if (tok === 'ALL') {
          idx.i++;
          for (const e of db.getTopLevelEntities()) {
            if (e.deleted || e.space !== curSpace) continue;
            const lay = db.tables.LAYER.get((getDxfValue(e.dxf, 8) || '0').toUpperCase());
            if (lay && ((lay.flags || 0) & 1) !== 0) continue; // frozen
            applyId(e.id);
          }
        } else if (tok === 'L' || tok === 'LAST') {
          idx.i++;
          const last = db.entlast();
          if (last) applyId(last.id);
        } else if (tok === 'P' || tok === 'PREVIOUS') {
          idx.i++;
          for (const id of db.previousSelection) applyId(id);
        } else if (tok === 'G' || tok === 'GROUP') {
          idx.i++;
          const gname = args[idx.i]?.tag === 'STR' ? args[idx.i++].value.toUpperCase() : '';
          const grp = gname ? db.groups.get(gname) : null;
          if (grp) {
            for (const eid of grp.entityIds) {
              const e = db.getEntityById(eid);
              if (e && !e.deleted) applyId(e.id);
            }
          }
        } else if (tok === 'WP' || tok === 'CP' || tok === 'F' || tok === 'FENCE') {
          idx.i++;
          const pts = [];
          while (idx.i < args.length && !isEmptyStr(args[idx.i])) {
            const p = consumePointArg(db, args, idx);
            if (!p) break;
            pts.push(p);
          }
          if (idx.i < args.length && isEmptyStr(args[idx.i])) idx.i++;
          if (pts.length >= 2) {
            for (const e of db.getTopLevelEntities()) {
              if (e.deleted || e.space !== curSpace || !db.isLayerVisible(getDxfValue(e.dxf, 8))) continue;
              const hit = (tok === 'F' || tok === 'FENCE')
                ? entityHitByFence(e, pts, db)
                : entityInPolygon(e, pts, tok === 'CP', db);
              if (hit) applyId(e.id);
            }
          }
        } else if (tok === 'W' || tok === 'C' || tok === 'B' || tok === 'BOX') {
          idx.i++;
          const p1 = consumePointArg(db, args, idx);
          const p2 = consumePointArg(db, args, idx);
          if (p1 && p2) {
            const crossing = tok === 'C' || ((tok === 'B' || tok === 'BOX') && p2[0] < p1[0]);
            for (const e of db.getTopLevelEntities()) {
              if (e.deleted || e.space !== curSpace || !db.isLayerVisible(getDxfValue(e.dxf, 8))) continue;
              if (entityInBox(e, p1, p2, crossing, db)) applyId(e.id);
            }
          }
        } else if (cur?.tag === 'PICKSET') {
          idx.i++;
          for (const id of cur.ids) applyId(id);
        } else if (cur?.tag === 'ENAME') {
          idx.i++;
          applyId(cur.id);
        } else if (cur?.tag === 'CONS' && cur.car?.tag === 'ENAME') {
          idx.i++;
          applyId(cur.car.id);
        } else if (cur?.tag === 'CONS' && isNum(cur.car)) {
          const pt = consumePointArg(db, args, idx);
          if (pt) {
            const near = findNearestEntityToPoint(db, pt);
            if (near) applyId(near.id);
          }
        } else {
          idx.i++;
        }
      }
      db.previousSelection = ids;
      return isCmdf ? T_SYM : NIL;
    }

    case 'PSELECT': {
      const ids = collectEntityIdsFromArgs(db, args, idx);
      db.previousSelection = ids;
      db.impliedSelection = [...ids];
      return isCmdf ? T_SYM : NIL;
    }

    case '-STYL':
    case '-STYLE':
    case 'STYLE': {
      const nameArg = args[idx.i++];
      const sname = nameArg && nameArg.tag === 'STR' ? nameArg.value.trim() : '';
      if (sname) {
        const existed = db.tables.STYLE.has(sname.toUpperCase());
        const rec = db.ensureStyle(sname, { font: 'txt.shx', height: 0.0, widthFactor: 1.0 });
        const readOpt = () => idx.i < args.length ? args[idx.i++] : null;
        const fontArg = readOpt();
        if (fontArg?.tag === 'STR' && fontArg.value !== '') setDxfPair(rec.dxf, 3, fontArg.value);
        else if (!existed) setDxfPair(rec.dxf, 3, 'txt.shx');
        const htArg = readOpt();
        if (isNum(htArg)) setDxfPair(rec.dxf, 40, htArg.value);
        else if (htArg?.tag === 'STR' && htArg.value !== '' && Number.isFinite(Number(htArg.value))) setDxfPair(rec.dxf, 40, Number(htArg.value));
        const wfArg = readOpt();
        if (isNum(wfArg)) setDxfPair(rec.dxf, 41, wfArg.value);
        else if (wfArg?.tag === 'STR' && wfArg.value !== '' && Number.isFinite(Number(wfArg.value))) setDxfPair(rec.dxf, 41, Number(wfArg.value));
        const obArg = readOpt();
        if (isNum(obArg)) setDxfPair(rec.dxf, 50, (obArg.value * Math.PI) / 180);
        else if (obArg?.tag === 'STR' && obArg.value !== '' && Number.isFinite(Number(obArg.value))) setDxfPair(rec.dxf, 50, (Number(obArg.value) * Math.PI) / 180);
        const bwArg = readOpt();
        if (bwArg?.tag === 'STR' && bwArg.value !== '') {
          const t = normToken(bwArg);
          const f71 = getDxfValue(rec.dxf, 71) || 0;
          if (t === 'Y' || t === 'YES') setDxfPair(rec.dxf, 71, f71 | 2);
          else if (t === 'N' || t === 'NO') setDxfPair(rec.dxf, 71, f71 & ~2);
        }
        const udArg = readOpt();
        if (udArg?.tag === 'STR' && udArg.value !== '') {
          const t = normToken(udArg);
          const f71 = getDxfValue(rec.dxf, 71) || 0;
          if (t === 'Y' || t === 'YES') setDxfPair(rec.dxf, 71, f71 | 4);
          else if (t === 'N' || t === 'NO') setDxfPair(rec.dxf, 71, f71 & ~4);
        }
        const vertArg = readOpt();
        if (vertArg?.tag === 'STR' && vertArg.value !== '') {
          const t = normToken(vertArg);
          const f70 = getDxfValue(rec.dxf, 70) || 0;
          if (t === 'Y' || t === 'YES') setDxfPair(rec.dxf, 70, f70 | 4);
          else if (t === 'N' || t === 'NO') setDxfPair(rec.dxf, 70, f70 & ~4);
        }
        db.setSysvar('TEXTSTYLE', rec.name);
        db.modified = true;
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'LT':
    case '-LINETYPE':
    case 'LINETYPE': {
      const STD_LTYPES = [
        { name: 'DASHED', desc: 'Dashed __ __ __ __ __ __ __ __ __ __ __ __ __ _', pattern: [0.5, -0.25] },
        { name: 'DASHED2', desc: 'Dashed (.5x) _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _', pattern: [0.25, -0.125] },
        { name: 'HIDDEN', desc: 'Hidden __ __ __ __ __ __ __ __ __ __ __ __ __ _', pattern: [0.25, -0.125] },
        { name: 'HIDDEN2', desc: 'Hidden (.5x) _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _', pattern: [0.125, -0.0625] },
        { name: 'CENTER', desc: 'Center ____ _ ____ _ ____ _ ____ _ ____ _ ____', pattern: [1.25, -0.25, 0.25, -0.25] },
        { name: 'CENTER2', desc: 'Center (.5x) ___ _ ___ _ ___ _ ___ _ ___ _ ___', pattern: [0.75, -0.125, 0.125, -0.125] },
        { name: 'PHANTOM', desc: 'Phantom ______  __  __  ______  __  __  ______', pattern: [1.25, -0.25, 0.25, -0.25, 0.25, -0.25] },
        { name: 'DOT', desc: 'Dot . . . . . . . . . . . . . . . . . . . . . . . .', pattern: [0.0, -0.25] },
        { name: 'DASHDOT', desc: 'Dash dot __ . __ . __ . __ . __ . __ . __ . __', pattern: [0.5, -0.25, 0.0, -0.25] },
        { name: 'BORDER', desc: 'Border __ __ . __ __ . __ __ . __ __ . __ __ .', pattern: [0.5, -0.25, 0.5, -0.25, 0.0, -0.25] },
        { name: 'DIVIDE', desc: 'Divide ____ . . ____ . . ____ . . ____ . . ____', pattern: [0.5, -0.25, 0.0, -0.25, 0.0, -0.25] }
      ];
      const parseLinCatalog = (linPath) => {
        if (!linPath) return STD_LTYPES;
        const found = session.vfs.findFile(linPath) || (session.vfs.exists(linPath) ? session.vfs.normalize(linPath) : null);
        if (!found) return STD_LTYPES;
        const txt = session.vfs.readFile(found) || '';
        const lines = txt.split(/\r?\n/);
        const out = [];
        for (let k = 0; k < lines.length; k++) {
          const ln = lines[k].trim();
          if (!ln.startsWith('*')) continue;
          const comma = ln.indexOf(',');
          const name = (comma >= 0 ? ln.slice(1, comma) : ln.slice(1)).trim();
          const desc = comma >= 0 ? ln.slice(comma + 1).trim() : '';
          let pat = [];
          if (k + 1 < lines.length && /^A\s*,/i.test(lines[k + 1].trim())) {
            pat = lines[k + 1].trim().slice(2).split(',').map(s => Number(s.trim())).filter(Number.isFinite);
          }
          if (name) out.push({ name, desc, pattern: pat });
        }
        return out.length > 0 ? out : STD_LTYPES;
      };
      while (idx.i < args.length && !isEmptyStr(args[idx.i])) {
        const opt = normToken(args[idx.i++]);
        if (opt === 'S' || opt === 'SET') {
          const lt = args[idx.i++];
          if (lt && lt.tag === 'STR' && lt.value) db.setSysvar('CELTYPE', lt.value);
        } else if (opt === 'L' || opt === 'LOAD') {
          const lt = args[idx.i++];
          const fileArg = args[idx.i++]; // e.g. acad.lin
          if (lt && lt.tag === 'STR' && lt.value) {
            const catalog = parseLinCatalog(fileArg?.tag === 'STR' ? fileArg.value : '');
            const pats = lt.value.split(',').map(s => s.trim()).filter(Boolean);
            for (const p of pats) {
              if (/[*?[\]~#@]/.test(p)) {
                for (const item of catalog) {
                  if (wcmatch(item.name.toUpperCase(), p.toUpperCase())) {
                    const rec = db.ensureLinetype(item.name, { description: item.desc, pattern: item.pattern });
                    rec.pattern = item.pattern;
                    setDxfPair(rec.dxf, 3, item.desc);
                    setDxfPair(rec.dxf, 73, item.pattern.length);
                    setDxfPair(rec.dxf, 40, item.pattern.reduce((s, v) => s + Math.abs(v), 0));
                  }
                }
              } else {
                const match = catalog.find(item => item.name.toUpperCase() === p.toUpperCase());
                const rec = db.ensureLinetype(match ? match.name : p, { description: match?.desc || fileArg?.value || '', pattern: match?.pattern || [] });
                if (match) {
                  rec.pattern = match.pattern;
                  setDxfPair(rec.dxf, 3, match.desc);
                  setDxfPair(rec.dxf, 73, match.pattern.length);
                  setDxfPair(rec.dxf, 40, match.pattern.reduce((s, v) => s + Math.abs(v), 0));
                }
              }
            }
          }
        } else if (opt === 'C' || opt === 'CREATE') {
          const nm = args[idx.i++];
          if (nm && nm.tag === 'STR' && nm.value) db.ensureLinetype(nm.value);
          break;
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'AREA': {
      const measureObj = (ent) => {
        const ar = Math.abs(curveArea(ent, db));
        const ep = curveEndParam(ent, db);
        const per = ep !== null ? curveDistAtParam(ent, ep, db) : 0;
        return { ar, per };
      };
      const measurePts = (pts) => {
        if (pts.length < 3) return { ar: 0, per: 0 };
        let sum = 0, per = 0;
        for (let i = 0; i < pts.length; i++) {
          const a = pts[i], b = pts[(i + 1) % pts.length];
          sum += a[0] * b[1] - b[0] * a[1];
          per += dist3(a, b);
        }
        return { ar: Math.abs(sum) * 0.5, per };
      };
      const firstTok = normToken(args[idx.i]);
      if (firstTok === 'A' || firstTok === 'ADD' || firstTok === 'S' || firstTok === 'SUBTRACT') {
        let totalArea = 0, lastPerim = 0;
        let sign = 1;
        while (idx.i < args.length) {
          const cur = args[idx.i];
          if (isEmptyStr(cur)) { idx.i++; continue; }
          const t = normToken(cur);
          if (t === 'A' || t === 'ADD') { sign = 1; idx.i++; continue; }
          if (t === 'S' || t === 'SUBTRACT') { sign = -1; idx.i++; continue; }
          if (/^(?:O|OB|OBJ|OBJE|OBJEC|OBJECT|E|EN|ENT|ENTI|ENTIT|ENTITY)$/.test(t)) {
            idx.i++;
            const ids = collectEntityIdsFromArgs(db, args, idx);
            for (const id of ids) {
              const e = db.getEntityById(id);
              if (e && !e.deleted) {
                const { ar, per } = measureObj(e);
                totalArea += sign * ar;
                lastPerim = per;
              }
            }
            continue;
          }
          const pts = [];
          while (idx.i < args.length && !isEmptyStr(args[idx.i])) {
            const p = consumePointArg(db, args, idx);
            if (!p) break;
            pts.push(p);
          }
          if (pts.length >= 3) {
            const { ar, per } = measurePts(pts);
            totalArea += sign * ar;
            lastPerim = per;
          } else if (pts.length === 0) {
            idx.i++;
          }
        }
        db.setSysvar('AREA', Math.max(0, totalArea));
        db.setSysvar('PERIMETER', Math.max(0, lastPerim));
        return isCmdf ? T_SYM : NIL;
      }
      if (/^(?:O|OB|OBJ|OBJE|OBJEC|OBJECT|E|EN|ENT|ENTI|ENTIT|ENTITY)$/.test(firstTok)) {
        idx.i++;
        const ids = collectEntityIdsFromArgs(db, args, idx);
        const ent = ids.length ? db.getEntityById(ids[0]) : null;
        if (ent && !ent.deleted) {
          const { ar, per } = measureObj(ent);
          db.setSysvar('AREA', ar);
          db.setSysvar('PERIMETER', per);
        }
      } else {
        const pts = [];
        while (idx.i < args.length && !isEmptyStr(args[idx.i])) {
          const p = consumePointArg(db, args, idx);
          if (!p) break;
          pts.push(p);
        }
        if (pts.length >= 3) {
          const { ar, per } = measurePts(pts);
          db.setSysvar('AREA', ar);
          db.setSysvar('PERIMETER', per);
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'REDRAW':
    case 'REDRAWALL': {
      session.transientGraphics = [];
      return isCmdf ? T_SYM : NIL;
    }

    case '3DPOLY': {
      const pts = [];
      let closed = false;
      while (idx.i < args.length && !isEmptyStr(args[idx.i])) {
        const t = normToken(args[idx.i]);
        if (t === 'C' || t === 'CLOSE') { closed = true; idx.i++; break; }
        if (t === 'U' || t === 'UNDO') { pts.pop(); idx.i++; continue; }
        const p = consumePointArg(db, args, idx);
        if (!p) break;
        pts.push(p);
      }
      if (pts.length >= 2) {
        const lay = db.getSysvar('CLAYER') || '0';
        const p3d = db.addEntity([[0, 'POLYLINE'], [8, lay], [66, 1], [70, 8 | (closed ? 1 : 0)], [10, [0, 0, 0]]]);
        p3d.subentities = [];
        for (const p of pts) {
          const ve = db.addEntity([[0, 'VERTEX'], [8, lay], [70, 32], [10, [p[0], p[1], p[2] || 0]]], { parentId: p3d.id, space: p3d.space });
          p3d.subentities.push(ve.id);
        }
        const sq = db.addEntity([[0, 'SEQEND'], [8, lay]], { parentId: p3d.id, space: p3d.space });
        p3d.subentities.push(sq.id);
      }
      if (idx.i < args.length && (isEmptyStr(args[idx.i]) || isNil(args[idx.i]))) idx.i++;
      return chainIfNextCmd();
    }

    case 'HANDLES': {
      // Legacy AutoCAD HANDLES command (handles are permanently ON since R13)
      if (idx.i < args.length) idx.i++;
      session.print('\nHandles are enabled.');
      return isCmdf ? T_SYM : NIL;
    }

    case 'TABLESTYLE':
    case '-TABLESTYLE': {
      while (idx.i < args.length && !isEmptyStr(args[idx.i])) {
        const tok = normToken(args[idx.i++]);
        if (tok === 'S' || tok === 'SET' || tok === 'C' || tok === 'CURRENT') {
          const stName = args[idx.i]?.tag === 'STR' ? args[idx.i++].value : '';
          if (stName) db.setSysvar('CTABLESTYLE', stName);
        } else if (tok && !tok.startsWith('?')) {
          db.setSysvar('CTABLESTYLE', tok);
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'ATTDISP': {
      const tok = idx.i < args.length ? normToken(args[idx.i++]) : '';
      if (tok === 'ON') db.setSysvar('ATTMODE', 2);
      else if (tok === 'OF' || tok === 'OFF') db.setSysvar('ATTMODE', 0);
      else if (tok === 'N' || tok === 'NORMAL') db.setSysvar('ATTMODE', 1);
      return isCmdf ? T_SYM : NIL;
    }

    case 'OLEFRAME': {
      if (idx.i < args.length) {
        const a = args[idx.i++];
        const v = isNum(a) ? Math.trunc(a.value) : parseInt(String(a?.value || ''), 10);
        if (!Number.isNaN(v) && v >= 0 && v <= 2) db.setSysvar('OLEFRAME', v);
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'SETBYLAYER':
    case '-SETBYLAYER': {
      const ids = collectEntityIdsFromArgs(db, args, idx);
      let changeByBlock = true;
      let includeBlocks = true;
      if (idx.i < args.length && args[idx.i]?.tag === 'STR') {
        const t1 = normToken(args[idx.i]);
        if (t1 === 'N' || t1 === 'NO') { changeByBlock = false; idx.i++; }
        else if (t1 === 'Y' || t1 === 'YES' || t1 === '') { idx.i++; }
      }
      if (idx.i < args.length && args[idx.i]?.tag === 'STR') {
        const t2 = normToken(args[idx.i]);
        if (t2 === 'N' || t2 === 'NO') { includeBlocks = false; idx.i++; }
        else if (t2 === 'Y' || t2 === 'YES' || t2 === '') { idx.i++; }
      }
      const resetEntToByLayer = (e) => {
        if (!e || e.deleted || db.isLayerLocked(getDxfValue(e.dxf, 8))) return;
        e.dxf = e.dxf.filter(([c, v]) => {
          if (c === 62) return !changeByBlock && v === 0;
          if (c === 6) return !changeByBlock && String(v || '').toUpperCase() === 'BYBLOCK';
          if (c === 370) return !changeByBlock && v === -2;
          if (c === 420 || c === 430 || c === 440 || c === 390) return false;
          return true;
        });
        delete e.entityTransparency;
        delete e.plotStyleName;
        db.modified = true;
      };
      const visitedBlocks = new Set();
      for (const id of ids) {
        const e = db.getEntityById(id);
        if (!e || e.deleted) continue;
        resetEntToByLayer(e);
        if (includeBlocks && getDxfValue(e.dxf, 0) === 'INSERT') {
          for (const sid of (e.subentities || [])) {
            const sub = db.getEntityById(sid);
            if (sub && getDxfValue(sub.dxf, 0) === 'ATTRIB') resetEntToByLayer(sub);
          }
          const bName = String(getDxfValue(e.dxf, 2) || '').toUpperCase();
          if (bName && !visitedBlocks.has(bName)) {
            visitedBlocks.add(bName);
            const blk = db.tables.BLOCK.get(bName);
            if (blk && !blk.isLayout) {
              for (const beId of (blk.entityIds || [])) resetEntToByLayer(db.getEntityById(beId));
            }
          }
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'U': {
      db.undoLast();
      return isCmdf ? T_SYM : NIL;
    }

    case 'DELAY': {
      // Safe deterministic script delay (does not block test runner)
      return isCmdf ? T_SYM : NIL;
    }

    case 'SAVEASR12':
    case 'SAVEAS':
    case 'SAVE': {
      // Skip optional version string like "" (default), "2018", "LT2018", "DXF" before file path
      let outPath = null;
      while (idx.i < args.length) {
        const a = args[idx.i++];
        if (a && a.tag === 'STR' && /[\\/.]/.test(a.value)) { outPath = a.value; break; }
      }
      if (!outPath) outPath = (db.getSysvar('DWGPREFIX') || 'C:\\SDS_VFS\\WORK\\') + (db.getSysvar('DWGNAME') || 'Drawing1.dwg');
      if (outPath.toLowerCase().endsWith('.dxf')) {
        session.vfs.writeFile(outPath, exportDxf(db));
      } else {
        session.vfs.writeBytes(outPath, exportDwg(db, { version: 'AC1015' }));
      }
      db.modified = false;
      db.saved = true;
      return isCmdf ? T_SYM : NIL;
    }

    case '-WBLOCK':
    case 'WBLOCK': {
      const fileArg = args[idx.i++];
      const outPathRaw = fileArg && fileArg.tag === 'STR' ? fileArg.value : 'C:\\SDS_VFS\\WORK\\wblock.dwg';
      const outPath = outPathRaw.toLowerCase().endsWith('.dwg') ? outPathRaw : outPathRaw + '.dwg';
      const targetArg = args[idx.i++];
      const baseName = outPath.replace(/^.*[\\/]/, '');
      const wdb = new db.constructor({ name: baseName, prefix: outPath.replace(/[^\\/]+$/, ''), titled: true, clockMs: session.clockMs });
      if (targetArg && targetArg.tag === 'STR' && targetArg.value === '*') {
        // Whole drawing: clone all non-layout blocks, layers, styles, linetypes, and entities + subentities
        for (const l of db.tables.LAYER.values()) {
          wdb.ensureLayer(l.name, {
            flags: getDxfValue(l.dxf, 70) || 0, color: getDxfValue(l.dxf, 62) ?? 7,
            linetype: getDxfValue(l.dxf, 6) || 'Continuous', plottable: getDxfValue(l.dxf, 290) ?? 1,
            lineweight: getDxfValue(l.dxf, 370) ?? -3
          });
        }
        for (const b of db.tables.BLOCK.values()) {
          if (!b.isLayout) deepCopyBlockAcrossDbs(db, b, wdb, true);
        }
        for (const e of db.getTopLevelEntities()) {
          deepCopyEntityAcrossDbs(db, e, wdb, { space: e.space });
        }
      } else if (targetArg && targetArg.tag === 'STR' && targetArg.value) {
        const blkName = targetArg.value === '=' ? baseName.replace(/\.dwg$/i, '') : targetArg.value;
        const blk = db.tables.BLOCK.get(blkName.toUpperCase());
        if (blk) {
          const bp = blk.basePoint || [0, 0, 0];
          for (const e of blk.entities) {
            if (!e || e.deleted || e.isBlockParamEntity) continue;
            deepCopyEntityAcrossDbs(db, e, wdb, { space: 'Model', translate: [-bp[0], -bp[1], -(bp[2] || 0)], forceModelSpace: true });
          }
        }
      } else {
        const bp = consumePointArg(db, args, idx) || [0, 0, 0];
        const ids = collectEntityIdsFromArgs(db, args, idx);
        for (const id of ids) {
          const e = db.getEntityById(id);
          if (!e || e.deleted) continue;
          deepCopyEntityAcrossDbs(db, e, wdb, { space: 'Model', translate: [-bp[0], -bp[1], -(bp[2] || 0)], forceModelSpace: true });
        }
      }
      session.vfs.writeBytes(outPath, exportDwg(wdb, { version: 'AC1015' }));
      return isCmdf ? T_SYM : NIL;
    }

    case '-ATTEDIT':
    case 'DDATTE':
    case 'ATTEDIT': {
      // Command-line -ATTEDIT global value replacement: -ATTEDIT N N blkSpec tagSpec valSpec oldStr newStr
      const a0 = normToken(args[idx.i]);
      if (a0 === 'N' || a0 === 'NO') {
        const blkPat = (args[idx.i + 2]?.tag === 'STR' && args[idx.i + 2].value) ? args[idx.i + 2].value.toUpperCase() : '*';
        const tagPat = (args[idx.i + 3]?.tag === 'STR' && args[idx.i + 3].value) ? args[idx.i + 3].value.toUpperCase() : '*';
        const valPat = (args[idx.i + 4]?.tag === 'STR' && args[idx.i + 4].value) ? args[idx.i + 4].value.toUpperCase() : '*';
        const oldStr = args[idx.i + 5]?.tag === 'STR' ? args[idx.i + 5].value : '';
        const newStr = args[idx.i + 6]?.tag === 'STR' ? args[idx.i + 6].value : '';
        for (const e of db.getTopLevelEntities()) {
          if (getDxfValue(e.dxf, 0) !== 'INSERT' || !e.subentities) continue;
          if (db.isLayerLocked(getDxfValue(e.dxf, 8))) continue;
          const bn = (getDxfValue(e.dxf, 2) || '').toUpperCase();
          if (!wcmatch(bn, blkPat)) continue;
          for (const sid of e.subentities) {
            const sub = db.getEntityById(sid);
            if (!sub || sub.deleted || getDxfValue(sub.dxf, 0) !== 'ATTRIB') continue;
            if (db.isLayerLocked(getDxfValue(sub.dxf, 8))) continue;
            const tg = (getDxfValue(sub.dxf, 2) || '').toUpperCase();
            if (!wcmatch(tg, tagPat)) continue;
            const cur = getDxfValue(sub.dxf, 1) || '';
            if (!wcmatch(cur.toUpperCase(), valPat)) continue;
            if (oldStr) {
              if (cur.includes(oldStr)) {
                setDxfPair(sub.dxf, 1, cur.replaceAll(oldStr, newStr));
                db.modified = true;
              }
            } else {
              setDxfPair(sub.dxf, 1, newStr + cur);
              db.modified = true;
            }
          }
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'ELEV': {
      const eArg = args[idx.i++];
      const tArg = args[idx.i++];
      if (isNum(eArg)) db.setSysvar('ELEVATION', eArg.value);
      else if (eArg?.tag === 'STR' && eArg.value !== '' && Number.isFinite(Number(eArg.value))) db.setSysvar('ELEVATION', Number(eArg.value));
      if (isNum(tArg)) db.setSysvar('THICKNESS', tArg.value);
      else if (tArg?.tag === 'STR' && tArg.value !== '' && Number.isFinite(Number(tArg.value))) db.setSysvar('THICKNESS', Number(tArg.value));
      return isCmdf ? T_SYM : NIL;
    }

    case 'LAYERP': {
      if (db._prevLayerSnapshot) {
        for (const [k, snap] of db._prevLayerSnapshot.entries()) {
          const rec = db.tables.LAYER.get(k);
          if (rec) rec.dxf = cloneDxfPairs(snap);
        }
        db.modified = true;
      }
      return isCmdf ? T_SYM : NIL;
    }

    case '3DMESH': {
      const mCnt = Math.trunc(isNum(args[idx.i]) ? args[idx.i++].value : Number(args[idx.i++]?.value || 0));
      const nCnt = Math.trunc(isNum(args[idx.i]) ? args[idx.i++].value : Number(args[idx.i++]?.value || 0));
      const pts = [];
      const need = mCnt > 0 && nCnt > 0 ? mCnt * nCnt : 0;
      for (let k = 0; k < need && idx.i < args.length; k++) {
        const p = consumePointArg(db, args, idx);
        if (!p) break;
        pts.push(p);
      }
      if (pts.length >= 4 && mCnt >= 2 && nCnt >= 2) {
        const lay = db.getSysvar('CLAYER') || '0';
        for (let r = 0; r < mCnt - 1; r++) {
          for (let c = 0; c < nCnt - 1; c++) {
            const p0 = pts[r * nCnt + c];
            const p1 = pts[r * nCnt + c + 1];
            const p2 = pts[(r + 1) * nCnt + c + 1];
            const p3 = pts[(r + 1) * nCnt + c];
            if (p0 && p1 && p2 && p3) {
              db.addEntity([[0, '3DFACE'], [8, lay], [10, p0], [11, p1], [12, p2], [13, p3]]);
            }
          }
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'VSLIDE': {
      throw new UnsupportedError('COMMAND:VSLIDE', 'Binary .sld slide rendering via VSLIDE is not supported in emulator');
    }

    case 'DIM':
    case 'DIM1': {
      // AutoCAD legacy DIM sub-command mode (LEADER, HOR, VER, ALI, RAD, DIA, EXIT)
      while (idx.i < args.length) {
        const sub = normToken(args[idx.i++]);
        if (!sub || sub === 'E' || sub === 'EXIT') break;
        if (sub === 'L' || sub === 'LEADER') {
          const pts = [];
          while (idx.i < args.length && !isEmptyStr(args[idx.i])) {
            const p = consumePointArg(db, args, idx);
            if (!p) break;
            pts.push(p);
          }
          if (isEmptyStr(args[idx.i])) idx.i++;
          const txtArg = args[idx.i++];
          const txt = txtArg && txtArg.tag === 'STR' ? txtArg.value : '';
          if (pts.length >= 1) {
            const lay = db.getSysvar('CLAYER') || '0';
            db.addEntity([[0, 'MULTILEADER'], [8, lay], [10, pts[pts.length - 1]], [304, txt], [40, db.getSysvar('TEXTSIZE') || 2.5]]);
          }
        } else if (sub === 'HOR' || sub === 'HORIZONTAL' || sub === 'VER' || sub === 'VERTICAL' || sub === 'ALI' || sub === 'ALIGNED') {
          const p1 = consumePointArg(db, args, idx);
          const p2 = consumePointArg(db, args, idx);
          const loc = consumePointArg(db, args, idx);
          const txtArg = args[idx.i++];
          if (p1 && p2) {
            const meas = sub.startsWith('HOR') ? Math.abs(p2[0] - p1[0])
              : sub.startsWith('VER') ? Math.abs(p2[1] - p1[1]) : dist3(p1, p2);
            db.addEntity([
              [0, 'DIMENSION'], [8, db.getSysvar('CLAYER') || '0'], [70, sub.startsWith('ALI') ? 1 : 0],
              [13, p1], [14, p2], [10, loc || p2], [42, meas], [1, txtArg?.tag === 'STR' ? txtArg.value : '']
            ]);
          }
        } else if (sub === 'DIA' || sub === 'DIAMETER' || sub === 'RAD' || sub === 'RADIUS') {
          const isDia = sub.startsWith('DIA');
          let ent = null, pickPt = null;
          const a = args[idx.i];
          if (a?.tag === 'ENAME') { ent = db.getEntityById(a.id); idx.i++; }
          else if (a?.tag === 'CONS' && a.car?.tag === 'ENAME') { ent = db.getEntityById(a.car.id); idx.i++; }
          else { pickPt = consumePointArg(db, args, idx); if (pickPt) ent = findNearestEntityToPoint(db, pickPt); }
          const txtArg = idx.i < args.length && args[idx.i]?.tag === 'STR' ? args[idx.i++] : null;
          let ldrPt = null;
          if (idx.i < args.length) {
            if (isNum(args[idx.i])) idx.i++; // leader length
            else if (args[idx.i]?.tag === 'CONS') ldrPt = consumePointArg(db, args, idx);
            else if (isEmptyStr(args[idx.i])) idx.i++;
          }
          const cen = (ent && getDxfValue(ent.dxf, 10)) || pickPt || [0, 0, 0];
          const rad = (ent && Number(getDxfValue(ent.dxf, 40))) || 5.0;
          const meas = isDia ? rad * 2.0 : rad;
          const p15 = pickPt || [cen[0] + rad, cen[1], cen[2] || 0];
          db.addEntity([
            [0, 'DIMENSION'], [8, db.getSysvar('CLAYER') || '0'], [70, isDia ? 3 : 4],
            [10, ldrPt || cen], [15, p15], [42, meas], [1, txtArg ? txtArg.value : '']
          ]);
        } else if (sub === 'ORD' || sub === 'ORDINATE') {
          const p1 = consumePointArg(db, args, idx);
          const p2 = consumePointArg(db, args, idx);
          const txtArg = idx.i < args.length && args[idx.i]?.tag === 'STR' ? args[idx.i++] : null;
          if (p1) {
            const pEnd = p2 || [p1[0] + 5, p1[1], p1[2] || 0];
            const isX = Math.abs(pEnd[1] - p1[1]) >= Math.abs(pEnd[0] - p1[0]);
            db.addEntity([
              [0, 'DIMENSION'], [8, db.getSysvar('CLAYER') || '0'], [70, isX ? 70 : 6],
              [13, p1], [14, pEnd], [10, [0, 0, 0]], [42, isX ? p1[0] : p1[1]], [1, txtArg ? txtArg.value : '']
            ]);
          }
        } else if (sub === 'CEN' || sub === 'CENTER') {
          let ent = null;
          const a = args[idx.i];
          if (a?.tag === 'ENAME') { ent = db.getEntityById(a.id); idx.i++; }
          else { const pt = consumePointArg(db, args, idx); if (pt) ent = findNearestEntityToPoint(db, pt); }
          if (ent) {
            const cen = getDxfValue(ent.dxf, 10) || [0, 0, 0];
            const sz = Math.abs(Number(db.getSysvar('DIMCEN')) || 0.09) * Math.max(1, Number(db.getSysvar('DIMSCALE')) || 1);
            const lay = db.getSysvar('CLAYER') || '0';
            db.addEntity([[0, 'LINE'], [8, lay], [10, [cen[0] - sz, cen[1], cen[2] || 0]], [11, [cen[0] + sz, cen[1], cen[2] || 0]]]);
            db.addEntity([[0, 'LINE'], [8, lay], [10, [cen[0], cen[1] - sz, cen[2] || 0]], [11, [cen[0], cen[1] + sz, cen[2] || 0]]]);
          }
        } else if (sub === 'SAV' || sub === 'SAVE') {
          const nm = args[idx.i++]?.value;
          if (nm) db.ensureDimStyle(nm);
        } else if (sub === 'RES' || sub === 'RESTORE') {
          const nm = args[idx.i++]?.value;
          if (nm) db.setSysvar('DIMSTYLE', nm);
        } else if (sub === 'UP' || sub === 'UPDATE') {
          collectEntityIdsFromArgs(db, args, idx);
        } else if (sub === 'CON' || sub === 'CONTINUE' || sub === 'BAS' || sub === 'BASELINE') {
          const p2 = consumePointArg(db, args, idx);
          const txtArg = idx.i < args.length && args[idx.i]?.tag === 'STR' ? args[idx.i++] : null;
          if (p2) {
            db.addEntity([[0, 'DIMENSION'], [8, db.getSysvar('CLAYER') || '0'], [70, 0], [13, [0, 0, 0]], [14, p2], [10, p2], [42, dist3([0, 0, 0], p2)], [1, txtArg ? txtArg.value : '']]);
          }
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case '-LAYDEL':
    case 'LAYDEL': {
      // -LAYDEL N layerName "" Y  OR  -LAYDEL ent "" Y -> deletes all entities on layer(s) and removes layer record
      const targetLayers = new Set();
      while (idx.i < args.length) {
        const a = args[idx.i];
        const tok = normToken(a);
        if (a?.tag === 'ENAME' || (a?.tag === 'CONS' && a.car?.tag === 'ENAME')) {
          const eid = a.tag === 'ENAME' ? a.id : a.car.id;
          const e = db.getEntityById(eid);
          if (e && !e.deleted) targetLayers.add((getDxfValue(e.dxf, 8) || '0').toUpperCase());
          idx.i++;
        } else if (tok === 'N' || tok === 'NAME') {
          idx.i++;
          const ln = args[idx.i++];
          if (ln && ln.tag === 'STR' && ln.value) targetLayers.add(ln.value.toUpperCase());
        } else {
          idx.i++;
        }
      }
      for (const lyrUpper of targetLayers) {
        if (lyrUpper === '0' || lyrUpper === 'DEFPOINTS' || lyrUpper === (db.getSysvar('CLAYER') || '').toUpperCase()) continue;
        for (const e of db.getTopLevelEntities()) {
          if ((getDxfValue(e.dxf, 8) || '').toUpperCase() === lyrUpper) db.entdel(e.id, false);
        }
        for (const b of db.tables.BLOCK.values()) {
          if (Array.isArray(b.entities)) {
            b.entities = b.entities.filter(be => (getDxfValue(be.dxf, 8) || '').toUpperCase() !== lyrUpper);
          }
        }
        db.tables.LAYER.delete(lyrUpper);
        db.modified = true;
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'DIMEDIT': {
      const sub = normToken(args[idx.i++]);
      if (sub === 'N' || sub === 'NEW') {
        const newTxt = args[idx.i++]?.tag === 'STR' ? args[idx.i - 1].value : '';
        const ids = collectEntityIdsFromArgs(db, args, idx);
        for (const id of ids) {
          const e = db.getEntityById(id);
          if (e && !e.deleted && getDxfValue(e.dxf, 0) === 'DIMENSION' && !db.isLayerLocked(getDxfValue(e.dxf, 8))) {
            setDxfPair(e.dxf, 1, newTxt);
            db.modified = true;
          }
        }
      } else if (sub === 'H' || sub === 'HOME') {
        const ids = collectEntityIdsFromArgs(db, args, idx);
        for (const id of ids) {
          const e = db.getEntityById(id);
          if (e && !e.deleted && getDxfValue(e.dxf, 0) === 'DIMENSION' && !db.isLayerLocked(getDxfValue(e.dxf, 8))) {
            setDxfPair(e.dxf, 53, 0.0); db.modified = true;
          }
        }
      } else if (sub === 'R' || sub === 'ROTATE') {
        const deg = isNum(args[idx.i]) ? args[idx.i++].value : Number(args[idx.i++]?.value || 0);
        const ids = collectEntityIdsFromArgs(db, args, idx);
        for (const id of ids) {
          const e = db.getEntityById(id);
          if (e && !e.deleted && getDxfValue(e.dxf, 0) === 'DIMENSION' && !db.isLayerLocked(getDxfValue(e.dxf, 8))) {
            setDxfPair(e.dxf, 53, (deg * Math.PI) / 180); db.modified = true;
          }
        }
      } else if (sub === 'O' || sub === 'OBLIQUE') {
        const ids = collectEntityIdsFromArgs(db, args, idx);
        const deg = isNum(args[idx.i]) ? args[idx.i++].value : Number(args[idx.i++]?.value || 0);
        for (const id of ids) {
          const e = db.getEntityById(id);
          if (e && !e.deleted && getDxfValue(e.dxf, 0) === 'DIMENSION' && !db.isLayerLocked(getDxfValue(e.dxf, 8))) {
            setDxfPair(e.dxf, 52, (deg * Math.PI) / 180); db.modified = true;
          }
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'AUDIT': {
      session.print('\nAuditing Header, Tables, Entities... Total errors found 0 fixed 0');
      return isCmdf ? T_SYM : NIL;
    }

    case 'STATUS': {
      const top = db.getTopLevelEntities();
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const e of top) {
        const bb = entityBoundingBox(e, db);
        if (!bb) continue;
        if (bb.min[0] < minX) minX = bb.min[0];
        if (bb.min[1] < minY) minY = bb.min[1];
        if (bb.max[0] > maxX) maxX = bb.max[0];
        if (bb.max[1] > maxY) maxY = bb.max[1];
      }
      const extMin = Number.isFinite(minX) ? [minX, minY, 0] : (db.getSysvar('EXTMIN') || [0, 0, 0]);
      const extMax = Number.isFinite(maxX) ? [maxX, maxY, 0] : (db.getSysvar('EXTMAX') || [0, 0, 0]);
      if (Number.isFinite(minX)) {
        db.setSysvar('EXTMIN', extMin);
        db.setSysvar('EXTMAX', extMax);
      }
      const clayer = db.getSysvar('CLAYER') || '0';
      const ctab = db.getSysvar('CTAB') || 'Model';
      session.print(`\n${top.length} objects in ${db.name || 'drawing.dwg'}`);
      session.print(`\nModel space uses X=${extMin[0].toFixed(4)}..${extMax[0].toFixed(4)} Y=${extMin[1].toFixed(4)}..${extMax[1].toFixed(4)}`);
      session.print(`\nCurrent layer: ${clayer}  Space: ${ctab}  LUNITS=${db.getSysvar('LUNITS')}  INSUNITS=${db.getSysvar('INSUNITS')}`);
      return isCmdf ? T_SYM : NIL;
    }

    case 'TIME': {
      session.print(`\nCurrent time: ${db.getSysvar('CDATE')}  Created: ${db.getSysvar('TDCREATE')}  Updated: ${db.getSysvar('TDUPDATE')}  Total editing time: ${db.getSysvar('TDINDWG')} days`);
      return isCmdf ? T_SYM : NIL;
    }

    case 'TFRAMES': {
      const cur = Number(db.getSysvar('IMAGEFRAME') || 0);
      const nxt = cur === 0 ? 1 : 0;
      db.setSysvar('IMAGEFRAME', nxt);
      db.setSysvar('WIPEOUTFRAME', nxt);
      db.setSysvar('FRAME', nxt);
      session.print(`\nIMAGE/WIPEOUT frames are toggled ${nxt ? 'ON' : 'OFF'}.`);
      return isCmdf ? T_SYM : NIL;
    }

    case 'COPYTOLAYER':
    case '-COPYTOLAYER': {
      const ids = collectEntityIdsFromArgs(db, args, idx);
      let targetLayer = db.getSysvar('CLAYER') || '0';
      if (idx.i < args.length) {
        const a = args[idx.i];
        if (a?.tag === 'STR' && (normToken(a) === 'N' || normToken(a) === 'NAME')) {
          idx.i++;
          if (idx.i < args.length && args[idx.i]?.tag === 'STR') targetLayer = args[idx.i++].value;
        } else if (a?.tag === 'ENAME' || (a?.tag === 'CONS' && a.car?.tag === 'ENAME')) {
          const eid = a.tag === 'ENAME' ? a.id : a.car.id;
          const te = db.getEntityById(eid);
          if (te && !te.deleted) targetLayer = getDxfValue(te.dxf, 8) || targetLayer;
          idx.i++;
        } else if (a?.tag === 'STR' && !isEmptyStr(a)) {
          targetLayer = a.value;
          idx.i++;
        }
      }
      let dx = 0, dy = 0, dz = 0;
      if (idx.i < args.length && !isEmptyStr(args[idx.i])) {
        const p1 = consumePointArg(db, args, idx);
        if (p1) {
          const p2 = (idx.i < args.length && !isEmptyStr(args[idx.i])) ? consumePointArg(db, args, idx) : null;
          if (p2) { dx = p2[0] - p1[0]; dy = p2[1] - p1[1]; dz = (p2[2] || 0) - (p1[2] || 0); }
        }
      }
      if (!db.tables.LAYER.has(targetLayer.toUpperCase())) db.ensureLayer(targetLayer);
      if (!db.isLayerLocked(targetLayer)) {
        for (const id of ids) {
          const src = db.getEntityById(id);
          if (!src || src.deleted) continue;
          const copy = db.addEntity(cloneDxfPairs(src.dxf), { space: src.space });
          setDxfPair(copy.dxf, 8, targetLayer);
          if (dx || dy || dz) db._translateDxfPairs(copy.dxf, dx, dy, dz);
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'SPLINEDIT': {
      // AutoCAD SPLINEDIT: _P (Convert to Polyline), _C (Close), _O (Open), _R (Refine -> _E Elevate order / or Reverse), _E (Elevate order / rEverse), _REV (Reverse)
      let ent = null;
      const a0 = args[idx.i++];
      if (a0?.tag === 'ENAME') ent = db.getEntityById(a0.id);
      else if (a0?.tag === 'PICKSET' && a0.ids.length) ent = db.getEntityById(a0.ids[0]);
      else if (a0?.tag === 'STR' && (normToken(a0) === 'L' || normToken(a0) === 'LAST')) ent = db.entlast();
      if (!ent || ent.deleted || getDxfValue(ent.dxf, 0) !== 'SPLINE' || db.isLayerLocked(getDxfValue(ent.dxf, 8))) {
        return isCmdf ? T_SYM : NIL;
      }
      const reverseSpline = () => {
        const ctrlIdx = [];
        ent.dxf.forEach((p, i) => { if (p[0] === 10) ctrlIdx.push(i); });
        const vals = ctrlIdx.map(i => ent.dxf[i][1]).reverse();
        ctrlIdx.forEach((pos, k) => { ent.dxf[pos][1] = vals[k]; });
        const knotIdx = [];
        ent.dxf.forEach((p, i) => { if (p[0] === 40) knotIdx.push(i); });
        if (knotIdx.length >= 2) {
          const kVals = knotIdx.map(i => Number(ent.dxf[i][1]) || 0);
          const kSum = kVals[0] + kVals[kVals.length - 1];
          const revK = kVals.map(v => kSum - v).reverse();
          knotIdx.forEach((pos, k) => { ent.dxf[pos][1] = revK[k]; });
        }
        db.modified = true;
      };
      const elevateSplineOrder = (targetOrderRaw) => {
        const curDeg = Math.max(1, Math.trunc(getDxfValue(ent.dxf, 71) || 3));
        const targetOrder = Math.max(curDeg + 1, Math.min(26, Math.trunc(targetOrderRaw)));
        const targetDeg = targetOrder - 1;
        if (targetDeg <= curDeg) return;
        let pts = ent.dxf.filter(([c]) => c === 10).map(([, v]) => [v[0] || 0, v[1] || 0, v[2] || 0]);
        if (pts.length === 0) pts = ent.dxf.filter(([c]) => c === 11).map(([, v]) => [v[0] || 0, v[1] || 0, v[2] || 0]);
        if (pts.length < 2) return;
        let p = Math.min(curDeg, pts.length - 1);
        let U = ent.dxf.filter(([c]) => c === 40).map(([, v]) => Number(v) || 0);
        if (U.length < pts.length + p + 1) {
          const m = pts.length + p;
          U = [];
          for (let i = 0; i <= m; i++) {
            if (i <= p) U.push(0);
            else if (i >= m - p) U.push(1);
            else U.push((i - p) / (m - 2 * p));
          }
        }
        // Step-by-step exact degree elevation (Boehm knot-insertion to Bezier spans + analytical Bezier degree raise)
        while (p < targetDeg) {
          // 1. Collect distinct interior knots and insert each until multiplicity === p
          const uMin = U[p], uMax = U[pts.length];
          const interior = [];
          for (let i = p + 1; i < pts.length; i++) {
            const uk = U[i];
            if (uk > uMin + 1e-12 && uk < uMax - 1e-12) {
              if (!interior.length || Math.abs(uk - interior[interior.length - 1]) > 1e-12) interior.push(uk);
            }
          }
          for (const uk of interior) {
            let mult = 0;
            for (let i = 0; i < U.length; i++) if (Math.abs(U[i] - uk) <= 1e-12) mult++;
            while (mult < p) {
              // Find span k where U[k] <= uk < U[k+1]
              let k = p;
              for (let i = p; i < pts.length; i++) {
                if (uk >= U[i] - 1e-12 && uk < U[i + 1] - 1e-12) { k = i; break; }
              }
              const nextPts = new Array(pts.length + 1);
              for (let i = 0; i <= k - p; i++) nextPts[i] = [...pts[i]];
              for (let i = k - p + 1; i <= k; i++) {
                const denom = U[i + p] - U[i];
                const alpha = Math.abs(denom) > 1e-15 ? (uk - U[i]) / denom : 0;
                nextPts[i] = [
                  alpha * pts[i][0] + (1 - alpha) * pts[i - 1][0],
                  alpha * pts[i][1] + (1 - alpha) * pts[i - 1][1],
                  alpha * pts[i][2] + (1 - alpha) * pts[i - 1][2]
                ];
              }
              for (let i = k + 1; i <= pts.length; i++) nextPts[i] = [...pts[i - 1]];
              const nextU = [...U.slice(0, k + 1), uk, ...U.slice(k + 1)];
              pts = nextPts;
              U = nextU;
              mult++;
            }
          }
          // 2. Elevate each Bezier segment of degree p to degree p + 1
          const numSegs = Math.max(1, Math.floor((pts.length - 1) / p));
          const elevatedPts = [];
          for (let s = 0; s < numSegs; s++) {
            const base = s * p;
            const seg = pts.slice(base, base + p + 1);
            if (seg.length < p + 1) break;
            const eSeg = new Array(p + 2);
            eSeg[0] = [...seg[0]];
            eSeg[p + 1] = [...seg[p]];
            for (let i = 1; i <= p; i++) {
              const a = i / (p + 1);
              eSeg[i] = [
                a * seg[i - 1][0] + (1 - a) * seg[i][0],
                a * seg[i - 1][1] + (1 - a) * seg[i][1],
                a * seg[i - 1][2] + (1 - a) * seg[i][2]
              ];
            }
            if (s === 0) elevatedPts.push(...eSeg);
            else elevatedPts.push(...eSeg.slice(1));
          }
          // 3. Build elevated clamped knot vector preserving exact knot breaks
          const nextDeg = p + 1;
          const nextKnots = [];
          for (let r = 0; r < nextDeg + 1; r++) nextKnots.push(uMin);
          for (const uk of interior) {
            for (let r = 0; r < nextDeg; r++) nextKnots.push(uk);
          }
          for (let r = 0; r < nextDeg + 1; r++) nextKnots.push(uMax);
          pts = elevatedPts;
          U = nextKnots;
          p = nextDeg;
        }
        // Rewrite SPLINE DXF preserving non-geometry pairs
        const headerPairs = ent.dxf.filter(([c]) => c !== 10 && c !== 11 && c !== 40 && c !== 41 && c !== 71 && c !== 72 && c !== 73 && c !== 74);
        headerPairs.push([71, p], [72, U.length], [73, pts.length], [74, 0]);
        for (const k of U) headerPairs.push([40, k]);
        for (const pt of pts) headerPairs.push([10, pt]);
        ent.dxf = headerPairs;
        db.modified = true;
      };
      const parseNumArg = (v) => {
        if (isNum(v)) return v.value;
        if (v?.tag === 'STR' && v.value.trim() !== '' && Number.isFinite(Number(v.value.trim()))) return Number(v.value.trim());
        return null;
      };
      while (idx.i < args.length && !isEmptyStr(args[idx.i])) {
        const opt = normToken(args[idx.i++]);
        if (opt === 'X' || opt === 'EXIT') break;
        if (opt === 'P' || opt === 'POLYLINE') {
          let prec = 10;
          if (idx.i < args.length && !isEmptyStr(args[idx.i])) {
            const pv = parseNumArg(args[idx.i++]);
            if (pv !== null) prec = Math.max(2, Math.min(99, Math.trunc(pv)));
          }
          const sp = curveStartParam(ent, db) ?? 0;
          const ep = curveEndParam(ent, db) ?? 1;
          const segs = Math.max(4, Math.min(64, prec * 2));
          const pts = [];
          for (let k = 0; k <= segs; k++) {
            const u = sp + ((ep - sp) * k) / segs;
            const pt = curvePointAtParam(ent, u, db);
            if (pt) pts.push(pt);
          }
          if (pts.length >= 2) {
            const closed = ((getDxfValue(ent.dxf, 70) || 0) & 1) === 1;
            const pairs = [
              [0, 'LWPOLYLINE'],
              [8, getDxfValue(ent.dxf, 8) || '0'],
              [70, closed ? 1 : 0],
              [90, pts.length]
            ];
            const col = getDxfValue(ent.dxf, 62);
            if (col !== undefined) pairs.push([62, col]);
            for (const p of pts) pairs.push([10, [p[0], p[1]]]);
            db.addEntity(pairs, { space: ent.space });
            db.entdel(ent.id, false);
          }
          break;
        } else if (opt === 'C' || opt === 'CLOSE') {
          setDxfPair(ent.dxf, 70, (getDxfValue(ent.dxf, 70) || 0) | 1);
          db.modified = true;
        } else if (opt === 'O' || opt === 'OPEN') {
          setDxfPair(ent.dxf, 70, (getDxfValue(ent.dxf, 70) || 0) & ~1);
          db.modified = true;
        } else if (opt === 'REVERSE' || opt === 'REV') {
          reverseSpline();
        } else if (opt === 'REFINE' || opt === 'R') {
          const peek = idx.i < args.length ? normToken(args[idx.i]) : '';
          if (opt === 'REFINE' || ['E', 'ELEVATE', 'A', 'ADD', 'W', 'WEIGHT', 'X', 'EXIT'].includes(peek)) {
            while (idx.i < args.length && !isEmptyStr(args[idx.i])) {
              const sub = normToken(args[idx.i++]);
              if (sub === 'X' || sub === 'EXIT') break;
              if (sub === 'E' || sub === 'ELEVATE') {
                const ord = idx.i < args.length ? parseNumArg(args[idx.i]) : null;
                if (ord !== null) { idx.i++; elevateSplineOrder(ord); }
              }
            }
          } else {
            reverseSpline();
          }
        } else if (opt === 'E' || opt === 'ELEVATE') {
          const ord = idx.i < args.length ? parseNumArg(args[idx.i]) : null;
          if (ord !== null) {
            idx.i++;
            elevateSplineOrder(ord);
          } else if (opt === 'E') {
            reverseSpline();
          }
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case '-GROUP':
    case 'GROUP': {
      // AutoCAD -GROUP: _C (Create), _E (Explode/delete), _A (Add), _R (Remove), _REN (Rename), _S (Selectable)
      const opt = normToken(args[idx.i++]);
      const gDict = db.dictionaries.get(db.groupDictId);
      if (!gDict) return isCmdf ? T_SYM : NIL;
      if (opt === 'C' || opt === 'CREATE') {
        const rawName = args[idx.i]?.tag === 'STR' ? args[idx.i++].value : '*';
        const gname = (!rawName || rawName === '*') ? `*A${gDict.entries.size + 1}` : rawName;
        const desc = args[idx.i]?.tag === 'STR' ? args[idx.i++].value : '';
        const ids = collectEntityIdsFromArgs(db, args, idx);
        const grpPairs = [[0, 'GROUP'], [300, desc], [70, gname.startsWith('*') ? 1 : 0], [71, 1]];
        for (const id of ids) grpPairs.push([340, id]);
        const grpEnt = db.addEntity(grpPairs, { inBlockDef: true });
        grpEnt.groupMembers = [...ids];
        db._dictSet(db.groupDictId, gname, grpEnt.id);
        db.modified = true;
      } else if (opt === 'E' || opt === 'EXPLODE') {
        const gname = args[idx.i]?.tag === 'STR' ? args[idx.i++].value : '';
        if (gname) {
          gDict.entries.delete(gname.toUpperCase());
          db.modified = true;
        }
      } else if (opt === 'A' || opt === 'ADD' || opt === 'R' || opt === 'REMOVE') {
        const gname = args[idx.i]?.tag === 'STR' ? args[idx.i++].value : '';
        const entry = gDict.entries.get(gname.toUpperCase());
        const grpEnt = entry ? db.getEntityById(entry.enameId) : null;
        if (grpEnt) {
          const ids = collectEntityIdsFromArgs(db, args, idx);
          if (!grpEnt.groupMembers) grpEnt.groupMembers = [];
          if (opt.startsWith('A')) {
            for (const id of ids) if (!grpEnt.groupMembers.includes(id)) grpEnt.groupMembers.push(id);
          } else {
            const drop = new Set(ids);
            grpEnt.groupMembers = grpEnt.groupMembers.filter(id => !drop.has(id));
          }
          grpEnt.dxf = grpEnt.dxf.filter(([c]) => c !== 340);
          for (const id of grpEnt.groupMembers) grpEnt.dxf.push([340, id]);
          db.modified = true;
        }
      } else if (opt === 'REN' || opt === 'RENAME') {
        const oldN = args[idx.i]?.tag === 'STR' ? args[idx.i++].value : '';
        const newN = args[idx.i]?.tag === 'STR' ? args[idx.i++].value : '';
        if (oldN && newN) {
          db.dictRename(db.groupDictId, oldN, newN);
          db.modified = true;
        }
      } else if (opt === 'S' || opt === 'SELECTABLE') {
        const gname = args[idx.i]?.tag === 'STR' ? args[idx.i++].value : '';
        const yn = normToken(args[idx.i++]);
        const entry = gDict.entries.get(gname.toUpperCase());
        const grpEnt = entry ? db.getEntityById(entry.enameId) : null;
        if (grpEnt) { setDxfPair(grpEnt.dxf, 71, yn === 'N' || yn === 'NO' ? 0 : 1); db.modified = true; }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case '-PLOT':
    case 'PLOT': {
      // AutoCAD command-line -PLOT: captures plotter, paper, style sheet, and writes sandboxed PDF/PLT artifact in VFS
      const curTab = db.getSysvar('CTAB') || 'Model';
      const lay = [...db.layouts.values()].find(l => l.name.toUpperCase() === curTab.toUpperCase());
      let outFile = null;
      const strArgs = [];
      while (idx.i < args.length) {
        const a = args[idx.i++];
        if (a && a.tag === 'STR') strArgs.push(a.value);
      }
      for (const s of strArgs) {
        if (/\.pc3$/i.test(s) && lay) lay.configName = s;
        else if (/\.(ctb|stb)$/i.test(s) && lay) lay.styleSheet = s;
        else if (/\.(pdf|plt|dwf|png|jpg|eps)$/i.test(s)) outFile = s;
      }
      // Split-call detailed -PLOT awaiting plot-to-file path / confirmation in follow-up (command ...) call
      const isDetailed = strArgs.length > 0 && /^(?:_?Y|_?YES)$/i.test(strArgs[0]);
      const usesFilePlotter = strArgs.some(s => /(?:PDF|DWF|PNG|JPG|EPS|PLT)\.pc3$/i.test(s));
      if (isDetailed && usesFilePlotter && !outFile && strArgs.length >= 4 && strArgs.length < 16) {
        session.activeCommand = { name: '-PLOT', args: [...args] };
        db.setSysvar('CMDACTIVE', 1);
        return isCmdf ? T_SYM : NIL;
      }
      if (!outFile) {
        const base = (db.getSysvar('DWGNAME') || 'Drawing1').replace(/\.[^.]+$/, '');
        outFile = `C:\\SDS_VFS\\WORK\\${base}-${curTab}.pdf`;
      }
      session.vfs.writeFile(outFile, `%PDF-1.4\n% SDS AutoLISP Lab -PLOT output (${curTab})\n%%EOF\n`);
      return isCmdf ? T_SYM : NIL;
    }

    case 'SCRIPT': {
      const fArg = args[idx.i++];
      const rawPath = fArg && fArg.tag === 'STR' ? fArg.value : '';
      let resolved = rawPath ? (session.vfs.findFile(rawPath) || (!rawPath.toLowerCase().endsWith('.scr') ? session.vfs.findFile(rawPath + '.scr') : null)) : null;
      if (resolved) {
        const txt = session.vfs.readFile(resolved) || '';
        for (const rawLine of txt.split(/\r?\n/)) {
          const line = rawLine.trim();
          if (!line || line.startsWith(';')) continue;
          if (line.startsWith('(')) {
            await session.evaluator.evalSource(line, resolved);
          } else {
            const toks = line.split(/\s+/).filter(Boolean).map(t => {
              const n = Number(t);
              return Number.isFinite(n) && t !== '' ? makeReal(n) : makeStr(t);
            });
            if (toks.length) await executeNativeCommand(session, toks, isCmdf);
          }
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'CONVERTPSTYLES': {
      db.setSysvar('PSTYLEMODE', db.getSysvar('PSTYLEMODE') ? 0 : 1);
      return isCmdf ? T_SYM : NIL;
    }

    case 'VISUALSTYLES':
    case '-VISUALSTYLES': {
      const opt = normToken(args[idx.i++]);
      if (opt === 'C' || opt === 'CURRENT') {
        const st = args[idx.i++];
        if (st && st.tag === 'STR' && st.value) db.setSysvar('VISUALSTYLE', st.value);
      } else if (opt) {
        db.setSysvar('VISUALSTYLE', opt);
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'HATCHGENERATEBOUNDARY': {
      const ids = collectEntityIdsFromArgs(db, args, idx);
      const lay = db.getSysvar('CLAYER') || '0';
      for (const id of ids) {
        const e = db.getEntityById(id);
        if (!e || e.deleted || getDxfValue(e.dxf, 0) !== 'HATCH') continue;
        const hasLoopHeader = e.dxf.some(([c]) => c === 91);
        const loops = [];
        if (hasLoopHeader) {
          let inLoops = false;
          let curLoop = null;
          let expected = 0;
          for (const [c, v] of e.dxf) {
            if (c === 91) { inLoops = true; continue; }
            if (c === 98 || c === 75) { inLoops = false; break; }
            if (!inLoops) continue;
            if (c === 92) {
              if (curLoop && curLoop.length >= 2) loops.push(curLoop);
              curLoop = [];
              expected = 0;
            } else if (c === 93) {
              expected = Number(v) || 0;
            } else if (c === 10 && Array.isArray(v) && curLoop) {
              if (expected === 0 || curLoop.length < expected) curLoop.push({ pt: [v[0], v[1]], bulge: 0 });
            } else if (c === 42 && curLoop && curLoop.length > 0) {
              curLoop[curLoop.length - 1].bulge = Number(v) || 0;
            }
          }
          if (curLoop && curLoop.length >= 2) loops.push(curLoop);
        } else {
          const verts = [];
          for (const [c, v] of e.dxf) {
            if (c === 98) break;
            if (c === 10 && Array.isArray(v)) verts.push({ pt: [v[0], v[1]], bulge: 0 });
            else if (c === 42 && verts.length > 0) verts[verts.length - 1].bulge = Number(v) || 0;
          }
          if (verts.length >= 2) loops.push(verts);
        }
        for (const verts of loops) {
          if (verts.length < 2) continue;
          const pairs = [[0, 'LWPOLYLINE'], [8, getDxfValue(e.dxf, 8) || lay], [70, 1], [90, verts.length]];
          for (const v of verts) {
            pairs.push([10, [v.pt[0], v.pt[1]]]);
            if (Math.abs(v.bulge || 0) > 1e-9) pairs.push([42, v.bulge]);
          }
          db.addEntity(pairs, { space: e.space });
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case '-PUBLISH':
    case 'PUBLISH': {
      const dsdArg = args[idx.i++];
      const dsdPath = dsdArg?.tag === 'STR' ? dsdArg.value : '';
      const outPdf = dsdPath ? dsdPath.replace(/\.dsd$/i, '.pdf') : 'C:\\SDS_VFS\\WORK\\published.pdf';
      session.vfs.writeFile(outPdf, `%PDF-1.4\n% Published from ${dsdPath || db.getSysvar('DWGNAME')}\n%%EOF\n`);
      return isCmdf ? T_SYM : NIL;
    }

    case 'TEXTEDIT':
    case 'DDEDIT': {
      const entArg = args[idx.i++];
      const eid = entArg?.tag === 'ENAME' ? entArg.id : (entArg?.tag === 'CONS' && entArg.car?.tag === 'ENAME' ? entArg.car.id : null);
      const newStrArg = args[idx.i++];
      if (eid && newStrArg?.tag === 'STR') {
        const e = db.getEntityById(eid);
        if (e && !e.deleted && !db.isLayerLocked(getDxfValue(e.dxf, 8))) {
          const t = getDxfValue(e.dxf, 0);
          setDxfPair(e.dxf, t === 'MULTILEADER' ? 304 : 1, newStrArg.value);
          db.modified = true;
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'UNITS':
    case '-UNITS':
    case 'DDUNITS': {
      const takeOptInt = (sv) => {
        if (idx.i >= args.length) return;
        const a = args[idx.i];
        if (isEmptyStr(a)) { idx.i++; return; }
        if (isNum(a)) { db.setSysvar(sv, Math.trunc(a.value)); idx.i++; }
        else if (a?.tag === 'STR' && Number.isFinite(Number(a.value))) { db.setSysvar(sv, Math.trunc(Number(a.value))); idx.i++; }
      };
      takeOptInt('LUNITS');
      takeOptInt('LUPREC');
      takeOptInt('AUNITS');
      takeOptInt('AUPREC');
      if (idx.i < args.length) {
        const a = args[idx.i];
        if (isEmptyStr(a)) idx.i++;
        else if (isNum(a)) { db.setSysvar('ANGBASE', (a.value * Math.PI) / 180); idx.i++; }
        else if (a?.tag === 'STR' && Number.isFinite(Number(a.value))) { db.setSysvar('ANGBASE', (Number(a.value) * Math.PI) / 180); idx.i++; }
      }
      if (idx.i < args.length) {
        const a = args[idx.i];
        if (isEmptyStr(a)) idx.i++;
        else {
          const t = normToken(a);
          if (t === 'Y' || t === 'YES') { db.setSysvar('ANGDIR', 1); idx.i++; }
          else if (t === 'N' || t === 'NO') { db.setSysvar('ANGDIR', 0); idx.i++; }
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'DIST':
    case 'DI': {
      const p1 = consumePointArg(db, args, idx);
      const p2 = consumePointArg(db, args, idx);
      if (p1 && p2) {
        const dx = p2[0] - p1[0], dy = p2[1] - p1[1], dz = (p2[2] || 0) - (p1[2] || 0);
        const d = Math.hypot(dx, dy, dz);
        const ang = normAngle(Math.atan2(dy, dx));
        db.setSysvar('DISTANCE', d);
        db.setSysvar('LASTANGLE', ang);
        session.print(`\nDistance = ${d.toFixed(4)},  Angle in XY Plane = ${(ang * 180 / Math.PI).toFixed(2)},  Angle from XY Plane = 0.00\nDelta X = ${dx.toFixed(4)},  Delta Y = ${dy.toFixed(4)},  Delta Z = ${dz.toFixed(4)}\n`);
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'ID': {
      const p = consumePointArg(db, args, idx);
      if (p) {
        db.setSysvar('LASTPOINT', [p[0], p[1], p[2] || 0]);
        session.print(`\nX = ${p[0].toFixed(4)}     Y = ${p[1].toFixed(4)}     Z = ${(p[2] || 0).toFixed(4)}\n`);
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'NCOPY': {
      // Copies nested entity (or top-level entity) into current space with optional displacement
      const ids = [];
      let parentMat = null;
      while (idx.i < args.length && !isEmptyStr(args[idx.i])) {
        const a = args[idx.i];
        if (a?.tag === 'ENAME') { ids.push(a.id); idx.i++; }
        else if (a?.tag === 'CONS' && a.car?.tag === 'ENAME') {
          ids.push(a.car.id);
          // Optional 4-element nentsel/nentselp list: (ename pt mat parents)
          const parts = [];
          let cur = a;
          while (cur && cur.tag === 'CONS') { parts.push(cur.car); cur = cur.cdr; }
          if (parts.length >= 3 && parts[2]?.tag === 'CONS') {
            const rows = [];
            let rCur = parts[2];
            while (rCur && rCur.tag === 'CONS') {
              const vals = [];
              let cCur = rCur.car;
              while (cCur && cCur.tag === 'CONS') { vals.push(isNum(cCur.car) ? cCur.car.value : 0); cCur = cCur.cdr; }
              rows.push(vals);
              rCur = rCur.cdr;
            }
            if (rows.length === 4 && rows[0].length === 4) parentMat = rows;
            else if (rows.length === 4 && rows[0].length === 3) {
              // 4x3 column-vector nentsel format -> 4x4 affine matrix
              parentMat = [
                [rows[0][0], rows[1][0], rows[2][0], rows[3][0]],
                [rows[0][1], rows[1][1], rows[2][1], rows[3][1]],
                [rows[0][2], rows[1][2], rows[2][2], rows[3][2]],
                [0, 0, 0, 1]
              ];
            }
          }
          idx.i++;
        } else break;
      }
      if (idx.i < args.length && isEmptyStr(args[idx.i])) idx.i++;
      let dx = 0, dy = 0, dz = 0;
      const p1 = consumePointArg(db, args, idx);
      if (p1) {
        if (idx.i < args.length && isEmptyStr(args[idx.i])) {
          idx.i++;
          dx = p1[0]; dy = p1[1]; dz = p1[2] || 0;
        } else {
          const p2 = consumePointArg(db, args, idx);
          if (p2) { dx = p2[0] - p1[0]; dy = p2[1] - p1[1]; dz = (p2[2] || 0) - (p1[2] || 0); }
        }
      }
      const curSpace = db.getSysvar('TILEMODE') === 1 ? 'Model' : (db.getSysvar('CTAB') || 'Layout1');
      for (const id of ids) {
        const src = db.getEntityById(id);
        if (!src || src.deleted) continue;
        const copy = db.addEntity(cloneDxfPairs(src.dxf), { space: curSpace });
        if (parentMat) db.transformEntityByMatrix(copy, parentMat);
        if (dx !== 0 || dy !== 0 || dz !== 0) db._translateDxfPairs(copy.dxf, dx, dy, dz);
        db.modified = true;
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'UPDATEFIELD': {
      const ids = collectEntityIdsFromArgs(db, args, idx);
      const targets = ids.length ? ids.map(id => db.getEntityById(id)).filter(Boolean) : db.getTopLevelEntities();
      const formatFieldVal = (val, fmt) => {
        if (val && (val.tag === 'REAL' || val.tag === 'INT')) {
          const prMatch = fmt && /%pr(\d+)/i.exec(fmt);
          if (prMatch) return Number(val.value).toFixed(parseInt(prMatch[1], 10));
          return String(val.value);
        }
        if (val && val.tag === 'STR') return val.value;
        if (typeof val === 'number') {
          const prMatch = fmt && /%pr(\d+)/i.exec(fmt);
          if (prMatch) return val.toFixed(parseInt(prMatch[1], 10));
          return String(val);
        }
        return val == null ? '' : String(val);
      };
      const evalFieldExpr = (raw) => {
        if (!raw || !raw.includes('%<\\')) return raw;
        let out = raw;
        // %<\AcObjProp Object(%<\_ObjId N>%).Prop \f "...">%
        out = out.replace(/%<\\AcObjProp(?:\.\d+)?\s+Object\(%<\\_ObjId\s+(\d+)>%\)\.([A-Za-z0-9_]+)(?:\s+\\f\s+"([^"]*)")?\s*>%/gi, (full, idStr, propName, fmt) => {
          const tgt = db.getEntityById(parseInt(idStr, 10));
          if (!tgt || tgt.deleted) return '####';
          try {
            const v = vlaGetProperty(session, makeVlaObject('ENTITY', tgt.id), propName);
            return formatFieldVal(v, fmt);
          } catch (_) {
            return full;
          }
        });
        // %<\AcVar NAME \f "...">%
        out = out.replace(/%<\\AcVar\s+([A-Za-z0-9_]+)(?:\s+\\f\s+"([^"]*)")?\s*>%/gi, (full, varName, fmt) => {
          const v = db.getSysvar(varName.toUpperCase());
          return v !== undefined ? formatFieldVal(v, fmt) : full;
        });
        return out;
      };
      for (const e of targets) {
        if (!e || e.deleted) continue;
        const t = getDxfValue(e.dxf, 0);
        const code = t === 'MULTILEADER' ? 304 : 1;
        const cur = getDxfValue(e.dxf, code);
        const raw = e.fieldCode ?? (typeof cur === 'string' && cur.includes('%<\\') ? cur : null);
        if (raw) {
          e.fieldCode = raw;
          const evaluated = evalFieldExpr(raw);
          const pair = e.dxf.find(p => p[0] === code);
          if (pair) pair[1] = evaluated;
          else e.dxf.push([code, evaluated]);
          db.modified = true;
        }
        e.fieldsUpdated = true;
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'XCLIP': {
      const ids = collectEntityIdsFromArgs(db, args, idx);
      const opt = normToken(args[idx.i++]);
      let newBoundaryPts = null;
      if (opt !== 'D' && opt !== 'DELETE' && opt !== 'OFF' && opt !== 'ON' && opt !== 'I' && opt !== 'INVERT' && opt !== 'INVERTCLIP') {
        // Parse new boundary ONCE so multi-insert XCLIP applies the same boundary to every selected INSERT
        const sub = normToken(args[idx.i]);
        if (sub === 'Y' || sub === 'YES') idx.i++;
        const mode = normToken(args[idx.i]);
        if (mode === 'R' || mode === 'RECTANGULAR' || mode === 'P' || mode === 'POLYGONAL') idx.i++;
        newBoundaryPts = [];
        while (idx.i < args.length && !isEmptyStr(args[idx.i])) {
          const p = consumePointArg(db, args, idx);
          if (p) newBoundaryPts.push(p);
          else break;
        }
      }
      for (const id of ids) {
        const e = db.getEntityById(id);
        if (!e || e.deleted || getDxfValue(e.dxf, 0) !== 'INSERT') continue;
        if (opt === 'D' || opt === 'DELETE') {
          delete e.xclip;
        } else if (opt === 'OFF') {
          (e.xclip ||= { boundary: [] }).enabled = false;
        } else if (opt === 'ON') {
          (e.xclip ||= { boundary: [] }).enabled = true;
        } else if (opt === 'I' || opt === 'INVERT' || opt === 'INVERTCLIP') {
          (e.xclip ||= { enabled: true, boundary: [] }).inverted = !e.xclip.inverted;
        } else {
          e.xclip = { enabled: true, inverted: false, boundary: (newBoundaryPts || []).map(p => [...p]) };
        }
        db.modified = true;
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'MLEADERALIGN': {
      const ids = collectEntityIdsFromArgs(db, args, idx);
      const refArg = args[idx.i++];
      const refId = refArg?.tag === 'ENAME' ? refArg.id : (refArg?.tag === 'CONS' && refArg.car?.tag === 'ENAME' ? refArg.car.id : ids[0]);
      const refEnt = refId ? db.getEntityById(refId) : null;
      const refPt = refEnt ? (getDxfValue(refEnt.dxf, 12) || getDxfValue(refEnt.dxf, 10) || [0, 0, 0]) : [0, 0, 0];
      for (const id of ids) {
        const e = db.getEntityById(id);
        if (!e || e.deleted || getDxfValue(e.dxf, 0) !== 'MULTILEADER' || db.isLayerLocked(getDxfValue(e.dxf, 8))) continue;
        const cur = getDxfValue(e.dxf, 12) || [0, 0, 0];
        setDxfPair(e.dxf, 12, [refPt[0], cur[1], cur[2] || 0]);
        db.modified = true;
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'WIPEOUT': {
      const lay = db.getSysvar('CLAYER') || '0';
      const firstTok = (idx.i < args.length && args[idx.i]?.tag === 'STR') ? normToken(args[idx.i]) : '';
      if (firstTok === 'F' || firstTok === 'FRAMES') {
        idx.i++;
        const mode = normToken(args[idx.i++]);
        if (mode === 'ON') db.setSysvar('WIPEOUTFRAME', 1);
        else if (mode === 'OFF') db.setSysvar('WIPEOUTFRAME', 0);
        else if (mode === 'D' || mode === 'DISPLAY') db.setSysvar('WIPEOUTFRAME', 2);
      } else if (firstTok === 'P' || firstTok === 'POLYLINE') {
        idx.i++;
        const entArg = args[idx.i++];
        const eid = entArg?.tag === 'ENAME' ? entArg.id : (entArg?.tag === 'CONS' && entArg.car?.tag === 'ENAME' ? entArg.car.id : null);
        const delArg = normToken(args[idx.i++]);
        const src = eid ? db.getEntityById(eid) : null;
        if (src && !src.deleted) {
          const { verts } = extractLwPolyVerts(src.dxf);
          const pts = verts.map(v => [v.x, v.y, 0]);
          const pairs = [[0, 'WIPEOUT'], [8, getDxfValue(src.dxf, 8) || lay], [10, pts[0] || [0, 0, 0]]];
          for (const p of pts) pairs.push([14, p]);
          db.addEntity(pairs, { space: src.space });
          if (delArg === 'Y' || delArg === 'YES') db.entdel(src.id, false);
        }
      } else {
        const pts = [];
        while (idx.i < args.length && !isEmptyStr(args[idx.i])) {
          const p = consumePointArg(db, args, idx);
          if (p) pts.push(p);
          else break;
        }
        if (pts.length >= 3) {
          const pairs = [[0, 'WIPEOUT'], [8, lay], [10, pts[0]]];
          for (const p of pts) pairs.push([14, p]);
          db.addEntity(pairs);
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case '-SCALELISTEDIT':
    case 'SCALELISTEDIT': {
      // Stateful -SCALELISTEDIT over ACAD_SCALELIST dictionary supporting both single-call and split-call (_Add/_Delete/_Reset/_Exit)
      if (args.length === 0) {
        session.activeCommand = { name: '-SCALELISTEDIT', args: [] };
        db.setSysvar('CMDACTIVE', 1);
        return isCmdf ? T_SYM : NIL;
      }
      let closed = false;
      while (idx.i < args.length) {
        const tok = normToken(args[idx.i++]);
        if (!tok || tok === 'E' || tok === 'EXIT') { closed = true; break; }
        applyScaleListEditOp(db, tok, args, idx);
      }
      if (!closed) {
        session.activeCommand = { name: '-SCALELISTEDIT', args: [] };
        db.setSysvar('CMDACTIVE', 1);
      }
      return isCmdf ? T_SYM : NIL;
    }

    case '-TOOLBAR':
    case 'TOOLBAR': {
      const tbName = String(args[idx.i++]?.value ?? '').trim();
      const action = normToken(args[idx.i++]);
      if (!tbName) return isCmdf ? T_SYM : NIL;
      const mg = session.menuGroups?.get('ACAD') || [...(session.menuGroups?.values() || [])][0];
      if (mg) {
        mg.toolbars ||= new Map();
        const isAll = tbName.toUpperCase() === 'ALL';
        const show = action === 'S' || action === 'SHOW' || action === 'T' || action === 'TOP' || action === 'B' || action === 'BOTTOM' || action === 'L' || action === 'LEFT' || action === 'R' || action === 'RIGHT' || action === 'F' || action === 'FLOAT';
        const hide = action === 'H' || action === 'HIDE';
        if (isAll) {
          for (const tb of mg.toolbars.values()) {
            if (show) tb.visible = true;
            else if (hide) tb.visible = false;
          }
        } else {
          let tb = mg.toolbars.get(tbName.toUpperCase());
          if (!tb) {
            tb = { name: tbName, visible: true, items: [], dockStatus: 4, left: 0, top: 0, floatingRows: 1 };
            mg.toolbars.set(tbName.toUpperCase(), tb);
          }
          if (show) tb.visible = true;
          else if (hide) tb.visible = false;
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'SELECTALL': {
      const curSpace = db.getSysvar('TILEMODE') === 1 ? 'Model' : (db.getSysvar('CTAB') || 'Layout1');
      const ids = db.getTopLevelEntities()
        .filter(e => !e.deleted && e.space.toUpperCase() === curSpace.toUpperCase() && !db.isLayerFrozen(getDxfValue(e.dxf, 8)))
        .map(e => e.id);
      db.impliedSelection = ids;
      db.previousSelection = ids;
      return isCmdf ? T_SYM : NIL;
    }

    case 'TXT2MTXT':
    case '-TXT2MTXT': {
      const ids = collectEntityIdsFromArgs(db, args, idx);
      const txts = ids.map(id => db.getEntityById(id))
        .filter(e => e && !e.deleted && ['TEXT', 'MTEXT'].includes(getDxfValue(e.dxf, 0)) && !db.isLayerLocked(getDxfValue(e.dxf, 8)));
      if (txts.length > 0) {
        // AutoCAD TXT2MTXT sorts selected text objects top-to-bottom (descending Y, then ascending X)
        txts.sort((a, b) => {
          const pa = getDxfValue(a.dxf, 10) || [0, 0, 0];
          const pb = getDxfValue(b.dxf, 10) || [0, 0, 0];
          if (Math.abs(pb[1] - pa[1]) > 1e-4) return pb[1] - pa[1];
          return pa[0] - pb[0];
        });
        const first = txts[0];
        const joined = txts.map(e => getDxfValue(e.dxf, 1) || '').join('\\P');
        const lay = getDxfValue(first.dxf, 8) || db.getSysvar('CLAYER') || '0';
        const pt = getDxfValue(first.dxf, 10) || [0, 0, 0];
        const h = getDxfValue(first.dxf, 40) || 2.5;
        const st = getDxfValue(first.dxf, 7) || 'Standard';
        for (const e of txts) db.entdel(e.id, false);
        db.addEntity([[0, 'MTEXT'], [8, lay], [10, pt], [40, h], [41, 0.0], [7, st], [71, 1], [1, joined]], { space: first.space });
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'REGENAUTO': {
      const tok = normToken(args[idx.i++]);
      if (tok === 'OFF' || tok === '0') db.setSysvar('REGENMODE', 0);
      else if (tok === 'ON' || tok === '1') db.setSysvar('REGENMODE', 1);
      return isCmdf ? T_SYM : NIL;
    }

    case 'HIDEOBJECTS': {
      const ids = collectEntityIdsFromArgs(db, args, idx);
      for (const id of ids) {
        const e = db.getEntityById(id);
        if (e && !e.deleted) {
          setDxfPair(e.dxf, 60, 1);
          db.modified = true;
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'ISOLATEOBJECTS': {
      const keep = new Set(collectEntityIdsFromArgs(db, args, idx));
      if (keep.size > 0) {
        const curSpace = db.getSysvar('TILEMODE') === 1 ? 'Model' : (db.getSysvar('CTAB') || 'Layout1');
        for (const e of db.getTopLevelEntities(curSpace)) {
          if (!keep.has(e.id)) {
            setDxfPair(e.dxf, 60, 1);
            db.modified = true;
          }
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'UNISOLATEOBJECTS':
    case 'UNHIDEOBJECTS': {
      for (const e of db.entities) {
        if (!e.deleted && getDxfValue(e.dxf, 60) === 1) {
          setDxfPair(e.dxf, 60, 0);
          db.modified = true;
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case '-HATCHEDIT':
    case 'HATCHEDIT': {
      const entArg = args[idx.i++];
      const eid = entArg?.tag === 'ENAME' ? entArg.id : (entArg?.tag === 'CONS' && entArg.car?.tag === 'ENAME' ? entArg.car.id : null);
      const h = eid ? db.getEntityById(eid) : null;
      if (!h || h.deleted || getDxfValue(h.dxf, 0) !== 'HATCH') return isCmdf ? T_SYM : NIL;
      const opt = normToken(args[idx.i++]);
      if (opt === 'B' || opt === 'BOUNDARY') {
        const btype = normToken(args[idx.i++]); // P (Polyline) or R (Region)
        const assocOpt = normToken(args[idx.i++]); // Y or N
        // Extract boundary vertices from hatch DXF 10 pairs (skipping first origin 10 if > 3 points or all 10s after 93)
        let pts = [];
        let seenBoundary = false;
        for (const [c, v] of h.dxf) {
          if (c === 93 || c === 92) seenBoundary = true;
          if (seenBoundary && c === 10 && Array.isArray(v)) pts.push([v[0], v[1]]);
        }
        if (pts.length < 3) {
          const bb = entityBoundingBox(h, db);
          if (bb) {
            pts = [[bb.min[0], bb.min[1]], [bb.max[0], bb.min[1]], [bb.max[0], bb.max[1]], [bb.min[0], bb.max[1]]];
          }
        }
        if (pts.length >= 3) {
          const lay = getDxfValue(h.dxf, 8) || db.getSysvar('CLAYER') || '0';
          const pairs = [[0, btype === 'R' || btype === 'REGION' ? 'REGION' : 'LWPOLYLINE'], [8, lay], [70, 1], [90, pts.length]];
          for (const p of pts) pairs.push([10, p]);
          const created = db.addEntity(pairs, { space: h.space });
          if (assocOpt === 'Y' || assocOpt === 'YES') {
            setDxfPair(h.dxf, 71, 1);
            h.dxf.push([330, created.id]);
          }
          db.modified = true;
        }
      } else if (opt === 'DI' || opt === 'DISASSOCIATE') {
        setDxfPair(h.dxf, 71, 0);
        db.modified = true;
      } else if (opt === 'P' || opt === 'PROPERTIES') {
        const pat = args[idx.i++];
        if (pat?.tag === 'STR' && pat.value) setDxfPair(h.dxf, 2, pat.value);
        if (idx.i < args.length && isNum(args[idx.i])) setDxfPair(h.dxf, 41, args[idx.i++].value);
        if (idx.i < args.length && isNum(args[idx.i])) setDxfPair(h.dxf, 52, args[idx.i++].value);
        db.modified = true;
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'MLINE': {
      const lay = db.getSysvar('CLAYER') || '0';
      const pts = [];
      let closed = false;
      while (idx.i < args.length && !isEmptyStr(args[idx.i])) {
        const a = args[idx.i];
        if (a?.tag === 'STR') {
          const tok = normToken(a);
          if (tok === 'J' || tok === 'JUSTIFICATION') {
            idx.i++;
            const jt = normToken(args[idx.i++]);
            if (jt === 'T' || jt === 'TOP') db.setSysvar('CMLJUST', 0);
            else if (jt === 'Z' || jt === 'ZERO') db.setSysvar('CMLJUST', 1);
            else if (jt === 'B' || jt === 'BOTTOM') db.setSysvar('CMLJUST', 2);
            continue;
          }
          if (tok === 'S' || tok === 'SCALE') {
            idx.i++;
            const sv = args[idx.i++];
            const num = isNum(sv) ? sv.value : parseFloat(sv?.value);
            if (Number.isFinite(num)) db.setSysvar('CMLSCALE', num);
            continue;
          }
          if (tok === 'ST' || tok === 'STYLE') {
            idx.i++;
            const stv = args[idx.i++];
            if (stv?.tag === 'STR' && stv.value) db.setSysvar('CMLSTYLE', stv.value);
            continue;
          }
          if (tok === 'C' || tok === 'CLOSE') { closed = true; idx.i++; break; }
        }
        const p = consumePointArg(db, args, idx);
        if (p) pts.push(p);
        else idx.i++;
      }
      if (pts.length >= 2) {
        const pairs = [
          [0, 'MLINE'], [8, lay], [2, db.getSysvar('CMLSTYLE') || 'STANDARD'],
          [40, db.getSysvar('CMLSCALE') || 1.0], [70, db.getSysvar('CMLJUST') || 0],
          [71, closed ? 3 : 1], [10, pts[0]], [72, pts.length]
        ];
        for (const p of pts) pairs.push([11, p]);
        db.addEntity(pairs);
      }
      if (idx.i < args.length && (isEmptyStr(args[idx.i]) || isNil(args[idx.i]))) idx.i++;
      return chainIfNextCmd();
    }

    case '-REVCLOUD':
    case 'REVCLOUD': {
      const lay = db.getSysvar('CLAYER') || '0';
      const pts = [];
      let objSrc = null;
      while (idx.i < args.length && !isEmptyStr(args[idx.i])) {
        const a = args[idx.i];
        if (a?.tag === 'STR') {
          const tok = normToken(a);
          if (tok === 'A' || tok === 'ARC') {
            idx.i++;
            const v1 = args[idx.i++];
            const n1 = isNum(v1) ? v1.value : parseFloat(v1?.value);
            if (Number.isFinite(n1) && n1 > 0) db.setSysvar('REVCLOUDMINARCLENGTH', n1);
            if (idx.i < args.length && !isEmptyStr(args[idx.i])) {
              const v2 = args[idx.i];
              const n2 = isNum(v2) ? v2.value : (v2?.tag === 'STR' && /^\s*\d/.test(v2.value) ? parseFloat(v2.value) : NaN);
              if (Number.isFinite(n2) && n2 > 0) { db.setSysvar('REVCLOUDMAXARCLENGTH', n2); idx.i++; }
            }
            continue;
          }
          if (tok === 'O' || tok === 'OBJECT') {
            idx.i++;
            const ea = args[idx.i++];
            const eid = ea?.tag === 'ENAME' ? ea.id : (ea?.tag === 'CONS' && ea.car?.tag === 'ENAME' ? ea.car.id : null);
            if (eid) objSrc = db.getEntityById(eid);
            continue;
          }
          if (tok === 'S' || tok === 'STYLE' || tok === 'R' || tok === 'RECTANGULAR' || tok === 'P' || tok === 'POLYGONAL' || tok === 'F' || tok === 'FREEHAND' || tok === 'N' || tok === 'NO' || tok === 'Y' || tok === 'YES') {
            idx.i++;
            continue;
          }
        }
        const p = consumePointArg(db, args, idx);
        if (p) pts.push(p);
        else idx.i++;
      }
      if (objSrc && !objSrc.deleted) {
        const { verts } = extractLwPolyVerts(objSrc.dxf);
        const vpts = verts.length >= 2 ? verts.map(v => [v.x, v.y]) : [];
        if (vpts.length >= 2) {
          const pairs = [[0, 'LWPOLYLINE'], [8, getDxfValue(objSrc.dxf, 8) || lay], [70, 1], [90, vpts.length]];
          for (const p of vpts) { pairs.push([10, p]); pairs.push([42, 0.5206]); }
          db.addEntity(pairs, { space: objSrc.space });
          db.entdel(objSrc.id, false);
        }
      } else if (pts.length >= 2) {
        const vpts = pts.length === 2
          ? [[pts[0][0], pts[0][1]], [pts[1][0], pts[0][1]], [pts[1][0], pts[1][1]], [pts[0][0], pts[1][1]]]
          : pts.map(p => [p[0], p[1]]);
        const pairs = [[0, 'LWPOLYLINE'], [8, lay], [70, 1], [90, vpts.length]];
        for (const p of vpts) { pairs.push([10, p]); pairs.push([42, 0.5206]); }
        db.addEntity(pairs);
      }
      if (idx.i < args.length && (isEmptyStr(args[idx.i]) || isNil(args[idx.i]))) idx.i++;
      return chainIfNextCmd();
    }

    case 'LWEIGHT':
    case '-LWEIGHT': {
      const a = args[idx.i++];
      if (a) {
        if (isNum(a)) {
          const v = a.value;
          db.setSysvar('CELWEIGHT', v < 0 ? Math.trunc(v) : (v <= 2.5 ? Math.round(v * 100) : Math.round(v)));
        } else if (a.tag === 'STR') {
          const t = normToken(a);
          if (t === 'BYLAYER') db.setSysvar('CELWEIGHT', -1);
          else if (t === 'BYBLOCK') db.setSysvar('CELWEIGHT', -2);
          else if (t === 'DEFAULT') db.setSysvar('CELWEIGHT', -3);
          else {
            const num = parseFloat(a.value);
            if (Number.isFinite(num)) db.setSysvar('CELWEIGHT', num < 0 ? Math.trunc(num) : (num <= 2.5 ? Math.round(num * 100) : Math.round(num)));
          }
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'COPYCLIP': {
      let ids = collectEntityIdsFromArgs(db, args, idx);
      if (ids.length === 0 && db.impliedSelection.length > 0) ids = [...db.impliedSelection];
      const ents = ids.map(id => db.getEntityById(id)).filter(e => e && !e.deleted);
      if (ents.length > 0) {
        let minX = Infinity, minY = Infinity;
        for (const e of ents) {
          const bb = entityBoundingBox(e, db);
          if (bb) { minX = Math.min(minX, bb.min[0]); minY = Math.min(minY, bb.min[1]); }
        }
        const bp = Number.isFinite(minX) ? [minX, minY, 0] : [0, 0, 0];
        db.clipboard = {
          basePoint: bp,
          entities: ents.map(e => ({ dxf: cloneDxfPairs(e.dxf), space: e.space }))
        };
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'SELECTSIMILAR': {
      let ids = collectEntityIdsFromArgs(db, args, idx);
      if (ids.length === 0 && db.impliedSelection.length > 0) ids = [...db.impliedSelection];
      const mode = Number(db.getSysvar('SELECTSIMILARMODE') ?? 130);
      const templates = ids.map(id => db.getEntityById(id)).filter(e => e && !e.deleted);
      if (templates.length > 0) {
        const curSpace = db.getSysvar('TILEMODE') === 1 ? 'Model' : (db.getSysvar('CTAB') || 'Layout1');
        const matched = [];
        for (const e of db.getTopLevelEntities(curSpace)) {
          const et = getDxfValue(e.dxf, 0);
          const elay = (getDxfValue(e.dxf, 8) || '0').toUpperCase();
          const ecol = getDxfValue(e.dxf, 62) ?? 256;
          const elt = (getDxfValue(e.dxf, 6) || 'BYLAYER').toUpperCase();
          const eblk = (getDxfValue(e.dxf, 2) || '').toUpperCase();
          const ok = templates.some(t => {
            if (getDxfValue(t.dxf, 0) !== et) return false;
            if ((mode & 2) && (getDxfValue(t.dxf, 8) || '0').toUpperCase() !== elay) return false;
            if ((mode & 1) && (getDxfValue(t.dxf, 62) ?? 256) !== ecol) return false;
            if ((mode & 4) && (getDxfValue(t.dxf, 6) || 'BYLAYER').toUpperCase() !== elt) return false;
            if ((mode & 128) && et === 'INSERT' && (getDxfValue(t.dxf, 2) || '').toUpperCase() !== eblk) return false;
            return true;
          });
          if (ok) matched.push(e.id);
        }
        db.impliedSelection = matched;
        db.previousSelection = [...matched];
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'DIMCONTINUE':
    case 'DIMCONT':
    case 'DCO':
    case 'DIMBASELINE':
    case 'DIMBASE':
    case 'DBA': {
      const isBaseline = cmdName === 'DIMBASELINE' || cmdName === 'DIMBASE' || cmdName === 'DBA';
      const lay = db.getSysvar('CLAYER') || '0';
      const existingDims = db.getTopLevelEntities().filter(e => getDxfValue(e.dxf, 0) === 'DIMENSION');
      let baseDim = existingDims.length ? existingDims[existingDims.length - 1] : null;
      let p1 = baseDim ? (getDxfValue(baseDim.dxf, isBaseline ? 13 : 14) || [0, 0, 0]) : [0, 0, 0];
      let loc = baseDim ? (getDxfValue(baseDim.dxf, 10) || [p1[0], p1[1] + 5, 0]) : [0, 5, 0];
      let stepIdx = 0;
      while (idx.i < args.length && !isEmptyStr(args[idx.i])) {
        const a = args[idx.i];
        if (a?.tag === 'STR' && (normToken(a) === 'S' || normToken(a) === 'SELECT')) {
          idx.i++;
          const ea = args[idx.i++];
          const eid = ea?.tag === 'ENAME' ? ea.id : (ea?.tag === 'CONS' && ea.car?.tag === 'ENAME' ? ea.car.id : null);
          const picked = eid ? db.getEntityById(eid) : null;
          if (picked && getDxfValue(picked.dxf, 0) === 'DIMENSION') {
            baseDim = picked;
            p1 = getDxfValue(baseDim.dxf, isBaseline ? 13 : 14) || p1;
            loc = getDxfValue(baseDim.dxf, 10) || loc;
          }
          continue;
        }
        const p2 = consumePointArg(db, args, idx);
        if (!p2) { idx.i++; continue; }
        stepIdx++;
        const dyOff = isBaseline ? stepIdx * (Number(db.getSysvar('DIMTXT') || 2.5) * 2) : 0;
        const dimLoc = [p2[0], (loc[1] ?? p2[1]) + dyOff, loc[2] || 0];
        const meas = dist3(p1, p2);
        db.addEntity([
          [0, 'DIMENSION'], [8, lay], [3, db.getSysvar('DIMSTYLE') || 'Standard'],
          [70, 32], [10, dimLoc], [13, p1], [14, p2], [42, meas], [1, '']
        ]);
        if (!isBaseline) p1 = p2;
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'LAYON': {
      for (const lyr of db.tables.LAYER.values()) {
        const col = getDxfValue(lyr.dxf, 62) ?? 7;
        if (col < 0) setDxfPair(lyr.dxf, 62, Math.abs(col));
      }
      db.modified = true;
      return isCmdf ? T_SYM : NIL;
    }

    case 'LAYTHW': {
      for (const lyr of db.tables.LAYER.values()) {
        const flags = getDxfValue(lyr.dxf, 70) || 0;
        if (flags & 1) setDxfPair(lyr.dxf, 70, flags & ~1);
      }
      db.modified = true;
      return isCmdf ? T_SYM : NIL;
    }

    case 'LAYOFF':
    case 'LAYFRZ':
    case 'LAYLCK':
    case 'LAYLOCK':
    case 'LAYULK':
    case 'LAYMCUR':
    case 'LAYISO': {
      const ids = collectEntityIdsFromArgs(db, args, idx);
      const targetLayers = new Set();
      for (const id of ids) {
        const e = db.getEntityById(id);
        if (e && !e.deleted) targetLayers.add((getDxfValue(e.dxf, 8) || '0').toUpperCase());
      }
      if (cmdName === 'LAYMCUR') {
        const firstLay = [...targetLayers][0];
        if (firstLay && db.tables.LAYER.has(firstLay)) {
          db.setSysvar('CLAYER', db.tables.LAYER.get(firstLay).name);
        }
      } else if (cmdName === 'LAYISO') {
        if (targetLayers.size > 0) {
          session._layIsoSaved = new Map();
          for (const [k, lyr] of db.tables.LAYER.entries()) {
            const col = getDxfValue(lyr.dxf, 62) ?? 7;
            const flags = getDxfValue(lyr.dxf, 70) || 0;
            session._layIsoSaved.set(k, { col, flags });
            if (!targetLayers.has(k)) {
              setDxfPair(lyr.dxf, 62, -Math.abs(col || 7));
            }
          }
          db.modified = true;
        }
      } else {
        const curLay = String(db.getSysvar('CLAYER') || '0').toUpperCase();
        for (const k of targetLayers) {
          const lyr = db.tables.LAYER.get(k);
          if (!lyr) continue;
          const flags = getDxfValue(lyr.dxf, 70) || 0;
          const col = getDxfValue(lyr.dxf, 62) ?? 7;
          if (cmdName === 'LAYOFF') setDxfPair(lyr.dxf, 62, -Math.abs(col || 7));
          else if (cmdName === 'LAYFRZ' && k !== curLay) setDxfPair(lyr.dxf, 70, flags | 1);
          else if (cmdName === 'LAYLCK' || cmdName === 'LAYLOCK') setDxfPair(lyr.dxf, 70, flags | 4);
          else if (cmdName === 'LAYULK') setDxfPair(lyr.dxf, 70, flags & ~4);
        }
        db.modified = true;
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'LAYUNISO': {
      if (session._layIsoSaved) {
        for (const [k, st] of session._layIsoSaved.entries()) {
          const lyr = db.tables.LAYER.get(k);
          if (!lyr) continue;
          setDxfPair(lyr.dxf, 62, st.col);
          setDxfPair(lyr.dxf, 70, st.flags);
        }
        session._layIsoSaved = null;
        db.modified = true;
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'LAYMRG':
    case '-LAYMRG': {
      // Collect source layers (by entity or _N <name>), then target layer (by entity or _N <name>)
      const srcLayers = new Set();
      let targetLayer = null;
      let inTarget = false;
      while (idx.i < args.length) {
        const a = args[idx.i];
        if (isEmptyStr(a)) { idx.i++; inTarget = true; continue; }
        if (a?.tag === 'STR' && (normToken(a) === 'N' || normToken(a) === 'NAME')) {
          idx.i++;
          const nm = args[idx.i++];
          if (nm?.tag === 'STR' && nm.value) {
            if (!inTarget) srcLayers.add(nm.value.toUpperCase());
            else targetLayer = nm.value;
          }
          continue;
        }
        if (a?.tag === 'STR' && (normToken(a) === 'Y' || normToken(a) === 'YES')) { idx.i++; continue; }
        if (a?.tag === 'ENAME' || (a?.tag === 'CONS' && a.car?.tag === 'ENAME')) {
          const eid = a.tag === 'ENAME' ? a.id : a.car.id;
          const e = db.getEntityById(eid);
          if (e && !e.deleted) {
            const ln = getDxfValue(e.dxf, 8) || '0';
            if (!inTarget) srcLayers.add(ln.toUpperCase());
            else targetLayer = ln;
          }
          idx.i++;
          continue;
        }
        idx.i++;
      }
      if (targetLayer && srcLayers.size > 0) {
        const tgtRec = db.ensureLayer(targetLayer);
        const tgtUpper = tgtRec.name.toUpperCase();
        const remapEnt = (e) => {
          if (!e || e.deleted) return;
          const ln = String(getDxfValue(e.dxf, 8) || '0').toUpperCase();
          if (srcLayers.has(ln) && ln !== tgtUpper) setDxfPair(e.dxf, 8, tgtRec.name);
          for (const sid of (e.subentities || [])) remapEnt(db.getEntityById(sid));
        };
        for (const e of db.entities) remapEnt(e);
        for (const blk of db.tables.BLOCK.values()) {
          for (const be of (blk.entities || [])) remapEnt(be);
        }
        for (const sl of srcLayers) {
          if (sl !== tgtUpper && sl !== '0' && sl !== 'DEFPOINTS') {
            if (String(db.getSysvar('CLAYER') || '0').toUpperCase() === sl) db.setSysvar('CLAYER', tgtRec.name);
            db.tables.LAYER.delete(sl);
          }
        }
        db.modified = true;
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'REVERSE': {
      const ids = collectEntityIdsFromArgs(db, args, idx);
      for (const id of ids) {
        const e = db.getEntityById(id);
        if (!e || e.deleted || db.isLayerLocked(getDxfValue(e.dxf, 8))) continue;
        const t = getDxfValue(e.dxf, 0);
        if (t === 'LINE') {
          const p0 = getDxfValue(e.dxf, 10), p1 = getDxfValue(e.dxf, 11);
          if (p0 && p1) { setDxfPair(e.dxf, 10, [...p1]); setDxfPair(e.dxf, 11, [...p0]); db.modified = true; }
        } else if (t === 'LWPOLYLINE') {
          const { verts, closed } = extractLwPolyVerts(e.dxf);
          const n = verts.length;
          if (n >= 2) {
            const header = e.dxf.filter(([c]) => c !== 10 && c !== 40 && c !== 41 && c !== 42);
            if (closed) {
              const order = [0];
              for (let k = n - 1; k >= 1; k--) order.push(k);
              for (let j = 0; j < n; j++) {
                const vi = order[j];
                const srcSeg = verts[order[(j + 1) % n]];
                header.push([10, [verts[vi].x, verts[vi].y]]);
                if (srcSeg.endWidth) header.push([40, srcSeg.endWidth]);
                if (srcSeg.startWidth) header.push([41, srcSeg.startWidth]);
                const b = -(srcSeg.bulge || 0);
                if (Math.abs(b) > 1e-12) header.push([42, b]);
              }
            } else {
              for (let j = 0; j < n; j++) {
                const origIdx = n - 1 - j;
                const srcSeg = j < n - 1 ? verts[origIdx - 1] : null;
                header.push([10, [verts[origIdx].x, verts[origIdx].y]]);
                if (srcSeg?.endWidth) header.push([40, srcSeg.endWidth]);
                if (srcSeg?.startWidth) header.push([41, srcSeg.startWidth]);
                const b = srcSeg ? -(srcSeg.bulge || 0) : 0;
                if (Math.abs(b) > 1e-12) header.push([42, b]);
              }
            }
            e.dxf = header;
            db.modified = true;
          }
        } else if (t === 'SPLINE') {
          const cps = e.dxf.filter(([c]) => c === 10).map(([, v]) => [...v]).reverse();
          const fps = e.dxf.filter(([c]) => c === 11).map(([, v]) => [...v]).reverse();
          const ws = e.dxf.filter(([c]) => c === 41).map(([, v]) => v).reverse();
          const ks = e.dxf.filter(([c]) => c === 40).map(([, v]) => Number(v));
          const revKs = ks.length >= 2 ? ks.map(k => ks[ks.length - 1] + ks[0] - k).reverse() : ks;
          const stTan = getDxfValue(e.dxf, 12);
          const enTan = getDxfValue(e.dxf, 13);
          const header = e.dxf.filter(([c]) => ![10, 11, 12, 13, 40, 41].includes(c));
          if (enTan) header.push([12, [-enTan[0], -enTan[1], -(enTan[2] || 0)]]);
          if (stTan) header.push([13, [-stTan[0], -stTan[1], -(stTan[2] || 0)]]);
          for (const k of revKs) header.push([40, k]);
          for (const w of ws) header.push([41, w]);
          for (const p of cps) header.push([10, p]);
          for (const p of fps) header.push([11, p]);
          e.dxf = header;
          db.modified = true;
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'TCIRCLE': {
      // Express Tools TCIRCLE: enclose selected TEXT/MTEXT with CIRCLE, SLOT, or RECTANGLE LWPOLYLINE
      const ids = collectEntityIdsFromArgs(db, args, idx);
      const offsetFactor = idx.i < args.length && isNum(args[idx.i]) ? args[idx.i++].value
        : (idx.i < args.length && args[idx.i]?.tag === 'STR' && Number.isFinite(parseFloat(args[idx.i].value)) ? parseFloat(args[idx.i++].value) : 0.35);
      let shape = 'RECTANGLE';
      if (idx.i < args.length && args[idx.i]?.tag === 'STR') {
        const st = normToken(args[idx.i++]);
        if (st.startsWith('C')) shape = 'CIRCLE';
        else if (st.startsWith('S')) shape = 'SLOT';
        else shape = 'RECTANGLE';
      }
      if (idx.i < args.length && args[idx.i]?.tag === 'STR') idx.i++; // Variable/Constant
      const lay = db.getSysvar('CLAYER') || '0';
      for (const id of ids) {
        const e = db.getEntityById(id);
        if (!e || e.deleted) continue;
        const et = getDxfValue(e.dxf, 0);
        if (et !== 'TEXT' && et !== 'MTEXT') continue;
        const bb = entityBoundingBox(e, db);
        if (!bb) continue;
        const h = Number(getDxfValue(e.dxf, 40) || 2.5);
        const pad = h * Math.max(0.05, offsetFactor);
        const cx = (bb.min[0] + bb.max[0]) / 2, cy = (bb.min[1] + bb.max[1]) / 2;
        const x0 = bb.min[0] - pad, x1 = bb.max[0] + pad, y0 = bb.min[1] - pad, y1 = bb.max[1] + pad;
        if (shape === 'CIRCLE') {
          const rad = Math.hypot((bb.max[0] - bb.min[0]) / 2, (bb.max[1] - bb.min[1]) / 2) + pad;
          db.addEntity([[0, 'CIRCLE'], [8, lay], [10, [cx, cy, 0]], [40, rad]]);
        } else if (shape === 'SLOT') {
          const r = (y1 - y0) / 2;
          db.addEntity([
            [0, 'LWPOLYLINE'], [8, lay], [70, 1], [90, 4],
            [10, [x0, y0]], [10, [x1, y0]], [42, 1.0],
            [10, [x1, y1]], [10, [x0, y1]], [42, 1.0]
          ]);
        } else {
          db.addEntity([
            [0, 'LWPOLYLINE'], [8, lay], [70, 1], [90, 4],
            [10, [x0, y0]], [10, [x1, y0]], [10, [x1, y1]], [10, [x0, y1]]
          ]);
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'TCOUNT': {
      // Express Tools TCOUNT: automatic sequential numbering of TEXT/MTEXT by X, Y, or Select-order
      const ids = collectEntityIdsFromArgs(db, args, idx);
      let sortBy = 'SELECT';
      if (idx.i < args.length && args[idx.i]?.tag === 'STR') {
        const s = normToken(args[idx.i++]);
        if (s === 'X') sortBy = 'X';
        else if (s === 'Y') sortBy = 'Y';
      }
      let startNum = 1, inc = 1;
      if (idx.i < args.length) {
        const a = args[idx.i++];
        if (a?.tag === 'STR') {
          const parts = a.value.split(',').map(p => parseFloat(p.trim()));
          if (Number.isFinite(parts[0])) startNum = parts[0];
          if (Number.isFinite(parts[1])) inc = parts[1];
        } else if (isNum(a)) {
          startNum = a.value;
        }
      }
      let mode = 'OVERWRITE';
      if (idx.i < args.length && args[idx.i]?.tag === 'STR') {
        const m = normToken(args[idx.i++]);
        if (m.startsWith('P')) mode = 'PREFIX';
        else if (m.startsWith('S')) mode = 'SUFFIX';
        else if (m.startsWith('F')) mode = 'FIND';
        else mode = 'OVERWRITE';
      }
      let findStr = '';
      if (mode === 'FIND' && idx.i < args.length && args[idx.i]?.tag === 'STR') {
        findStr = args[idx.i++].value;
      }
      const items = ids.map(id => db.getEntityById(id))
        .filter(e => e && !e.deleted && !db.isLayerLocked(getDxfValue(e.dxf, 8)) && ['TEXT', 'MTEXT'].includes(getDxfValue(e.dxf, 0)));
      if (sortBy === 'X') items.sort((a, b) => (getDxfValue(a.dxf, 10)?.[0] ?? 0) - (getDxfValue(b.dxf, 10)?.[0] ?? 0));
      else if (sortBy === 'Y') items.sort((a, b) => (getDxfValue(b.dxf, 10)?.[1] ?? 0) - (getDxfValue(a.dxf, 10)?.[1] ?? 0));
      let cur = startNum;
      for (const e of items) {
        const old = String(getDxfValue(e.dxf, 1) || '');
        const numStr = String(cur);
        let next = numStr;
        if (mode === 'PREFIX') next = `${numStr}${old}`;
        else if (mode === 'SUFFIX') next = `${old}${numStr}`;
        else if (mode === 'FIND' && findStr) next = old.split(findStr).join(numStr);
        setDxfPair(e.dxf, 1, next);
        cur += inc;
        db.modified = true;
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'ATTSYNC':
    case '-ATTSYNC':
    case 'BATTMAN':
    case '-BATTMAN': {
      let targetBlkName = null;
      while (idx.i < args.length && !isEmptyStr(args[idx.i])) {
        const a = args[idx.i];
        if (a?.tag === 'STR') {
          const tok = normToken(a);
          if (tok === 'N' || tok === 'NAME') {
            idx.i++;
            const nm = args[idx.i++];
            if (nm?.tag === 'STR') targetBlkName = nm.value;
            continue;
          }
          if (tok === 'S' || tok === 'SELECT') {
            idx.i++;
            const ea = args[idx.i++];
            const eid = ea?.tag === 'ENAME' ? ea.id : (ea?.tag === 'CONS' && ea.car?.tag === 'ENAME' ? ea.car.id : null);
            const ent = eid ? db.getEntityById(eid) : null;
            if (ent && getDxfValue(ent.dxf, 0) === 'INSERT') targetBlkName = getDxfValue(ent.dxf, 2);
            continue;
          }
          if (tok === 'Y' || tok === 'YES') { idx.i++; continue; }
          if (!targetBlkName) targetBlkName = a.value;
          idx.i++;
        } else if (a?.tag === 'ENAME' || (a?.tag === 'CONS' && a.car?.tag === 'ENAME')) {
          const eid = a.tag === 'ENAME' ? a.id : a.car.id;
          const ent = db.getEntityById(eid);
          if (ent && getDxfValue(ent.dxf, 0) === 'INSERT') targetBlkName = getDxfValue(ent.dxf, 2);
          idx.i++;
        } else {
          idx.i++;
        }
      }
      if (targetBlkName) {
        const blk = db.tables.BLOCK.get(targetBlkName.toUpperCase());
        if (blk) {
          const attdefs = blk.entities.filter(e => !e.deleted && getDxfValue(e.dxf, 0) === 'ATTDEF');
          const validTags = new Set(attdefs.map(ad => String(getDxfValue(ad.dxf, 2) || '').toUpperCase()));
          for (const ins of db.entities) {
            if (ins.deleted || getDxfValue(ins.dxf, 0) !== 'INSERT') continue;
            if (String(getDxfValue(ins.dxf, 2) || '').toUpperCase() !== blk.name.toUpperCase()) continue;
            if (!ins.subentities) ins.subentities = [];
            const existingByTag = new Map();
            const keptSubs = [];
            for (const sid of ins.subentities) {
              const sub = db.getEntityById(sid);
              if (!sub || sub.deleted) continue;
              if (getDxfValue(sub.dxf, 0) === 'ATTRIB') {
                const upTag = String(getDxfValue(sub.dxf, 2) || '').toUpperCase();
                if (!validTags.has(upTag)) {
                  sub.deleted = true;
                  continue;
                }
                existingByTag.set(upTag, sub);
              }
              keptSubs.push(sid);
            }
            ins.subentities = keptSubs;
            const insPt = getDxfValue(ins.dxf, 10) || [0, 0, 0];
            for (const ad of attdefs) {
              const tag = String(getDxfValue(ad.dxf, 2) || '');
              const upTag = tag.toUpperCase();
              const defVal = String(getDxfValue(ad.dxf, 1) || '');
              const lay = getDxfValue(ad.dxf, 8) || '0';
              const h = getDxfValue(ad.dxf, 40) || 2.5;
              const sty = getDxfValue(ad.dxf, 7);
              const existing = existingByTag.get(upTag);
              if (existing) {
                setDxfPair(existing.dxf, 8, lay);
                setDxfPair(existing.dxf, 40, h);
                if (sty) setDxfPair(existing.dxf, 7, sty);
              } else {
                const adPt = getDxfValue(ad.dxf, 10) || [0, 0, 0];
                const newAtt = db.addEntity([
                  [0, 'ATTRIB'], [8, lay], [2, tag], [1, defVal], [40, h],
                  ...(sty ? [[7, sty]] : []),
                  [10, [insPt[0] + adPt[0], insPt[1] + adPt[1], (insPt[2] || 0) + (adPt[2] || 0)]]
                ], { space: ins.space, parentId: ins.id });
                const seqIdx = ins.subentities.findIndex(sid => {
                  const sub = db.getEntityById(sid);
                  return sub && getDxfValue(sub.dxf, 0) === 'SEQEND';
                });
                if (seqIdx >= 0) ins.subentities.splice(seqIdx, 0, newAtt.id);
                else ins.subentities.push(newAtt.id);
              }
            }
            if (attdefs.length > 0) {
              const hasSeq = ins.subentities.some(sid => {
                const sub = db.getEntityById(sid);
                return sub && !sub.deleted && getDxfValue(sub.dxf, 0) === 'SEQEND';
              });
              if (!hasSeq) {
                const sq = db.addEntity([[0, 'SEQEND'], [8, getDxfValue(ins.dxf, 8) || '0']], { space: ins.space, parentId: ins.id });
                ins.subentities.push(sq.id);
              }
              setDxfPair(ins.dxf, 66, 1);
            } else {
              for (const sid of ins.subentities) {
                const sub = db.getEntityById(sid);
                if (sub) sub.deleted = true;
              }
              ins.subentities = [];
              setDxfPair(ins.dxf, 66, 0);
            }
            db.modified = true;
          }
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'TCASE':
    case '-TCASE': {
      const ids = collectEntityIdsFromArgs(db, args, idx);
      const modeTok = idx.i < args.length ? normToken(args[idx.i++]) : 'U';
      const transform = (s) => {
        if (modeTok === 'L' || modeTok === 'LOWER') return s.toLowerCase();
        if (modeTok === 'S' || modeTok === 'SENTENCE') return s.toLowerCase().replace(/(^\s*[a-z]|[.!?]\s+[a-z])/g, m => m.toUpperCase());
        if (modeTok === 'T' || modeTok === 'TITLE') return s.toLowerCase().replace(/\b[a-z]/g, m => m.toUpperCase());
        if (modeTok === 'G' || modeTok === 'TOGGLE') return [...s].map(c => c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase()).join('');
        return s.toUpperCase();
      };
      for (const id of ids) {
        const e = db.getEntityById(id);
        if (!e || e.deleted || db.isLayerLocked(getDxfValue(e.dxf, 8))) continue;
        const t = getDxfValue(e.dxf, 0);
        if (t === 'TEXT' || t === 'MTEXT' || t === 'ATTRIB') {
          setDxfPair(e.dxf, 1, transform(String(getDxfValue(e.dxf, 1) || '')));
          db.modified = true;
        } else if (t === 'MULTILEADER') {
          setDxfPair(e.dxf, 304, transform(String(getDxfValue(e.dxf, 304) || '')));
          db.modified = true;
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'TORIENT': {
      const ids = collectEntityIdsFromArgs(db, args, idx);
      let explicitRad = null;
      if (idx.i < args.length && !isEmptyStr(args[idx.i])) {
        const a = args[idx.i];
        if (isNum(a)) { explicitRad = (a.value * Math.PI) / 180; idx.i++; }
        else if (a?.tag === 'STR' && (normToken(a) === 'M' || normToken(a) === 'MOST')) { idx.i++; }
      }
      for (const id of ids) {
        const e = db.getEntityById(id);
        if (!e || e.deleted || db.isLayerLocked(getDxfValue(e.dxf, 8))) continue;
        const t = getDxfValue(e.dxf, 0);
        if (t !== 'TEXT' && t !== 'MTEXT' && t !== 'ATTRIB') continue;
        let rot = explicitRad !== null ? explicitRad : (getDxfValue(e.dxf, 50) || 0);
        if (explicitRad === null) {
          rot = normAngle(rot);
          if (rot > Math.PI / 2 + 1e-9 && rot <= 1.5 * Math.PI + 1e-9) rot = normAngle(rot + Math.PI);
          if (rot > Math.PI) rot -= TWO_PI;
        }
        setDxfPair(e.dxf, 50, rot);
        db.modified = true;
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'TJUST': {
      const ids = collectEntityIdsFromArgs(db, args, idx);
      const justTok = (idx.i < args.length && args[idx.i]?.tag === 'STR') ? normToken(args[idx.i++]) : 'START';
      const textJustMap = {
        START: [0, 0], L: [0, 0], LEFT: [0, 0], C: [1, 0], CENTER: [1, 0], R: [2, 0], RIGHT: [2, 0],
        A: [3, 0], ALIGN: [3, 0], M: [4, 0], MIDDLE: [4, 0], F: [5, 0], FIT: [5, 0],
        TL: [0, 3], TC: [1, 3], TR: [2, 3], ML: [0, 2], MC: [1, 2], MR: [2, 2], BL: [0, 1], BC: [1, 1], BR: [2, 1]
      };
      const mtextJustMap = {
        START: 1, L: 1, LEFT: 1, TL: 1, TC: 2, C: 2, CENTER: 2, TR: 3, R: 3, RIGHT: 3,
        ML: 4, MC: 5, M: 5, MIDDLE: 5, MR: 6, BL: 7, BC: 8, BR: 9
      };
      for (const id of ids) {
        const e = db.getEntityById(id);
        if (!e || e.deleted || db.isLayerLocked(getDxfValue(e.dxf, 8))) continue;
        const t = getDxfValue(e.dxf, 0);
        if (t === 'TEXT' || t === 'ATTRIB' || t === 'ATTDEF') {
          const [jH, jV] = textJustMap[justTok] || [0, 0];
          const bb = entityBoundingBox(e, db);
          const p10 = getDxfValue(e.dxf, 10) || [0, 0, 0];
          setDxfPair(e.dxf, 72, jH);
          setDxfPair(e.dxf, t === 'TEXT' ? 73 : 74, jV);
          let ax = p10[0], ay = p10[1];
          if (bb) {
            ax = jH === 0 ? bb.min[0] : (jH === 2 ? bb.max[0] : (bb.min[0] + bb.max[0]) / 2);
            ay = jV === 3 ? bb.max[1] : (jV === 2 || jH === 4 ? (bb.min[1] + bb.max[1]) / 2 : bb.min[1]);
          }
          if (jH !== 0 || jV !== 0) setDxfPair(e.dxf, 11, [ax, ay, p10[2] || 0]);
          else setDxfPair(e.dxf, 10, [ax, ay, p10[2] || 0]);
          db.modified = true;
        } else if (t === 'MTEXT') {
          setDxfPair(e.dxf, 71, mtextJustMap[justTok] || 1);
          db.modified = true;
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'BREAKATPOINT': {
      const entArg = args[idx.i++];
      const eid = entArg?.tag === 'ENAME' ? entArg.id : (entArg?.tag === 'CONS' && entArg.car?.tag === 'ENAME' ? entArg.car.id : null);
      const bp = consumePointArg(db, args, idx);
      const e = eid ? db.getEntityById(eid) : null;
      if (e && !e.deleted && bp && !db.isLayerLocked(getDxfValue(e.dxf, 8))) {
        const t = getDxfValue(e.dxf, 0);
        if (t === 'LINE') {
          const p0 = getDxfValue(e.dxf, 10), p1 = getDxfValue(e.dxf, 11);
          const lay = getDxfValue(e.dxf, 8) || '0';
          setDxfPair(e.dxf, 11, [...bp]);
          db.addEntity([[0, 'LINE'], [8, lay], [10, [...bp]], [11, [...p1]]], { space: e.space });
          db.modified = true;
        } else if (t === 'ARC') {
          const cen = getDxfValue(e.dxf, 10), rad = getDxfValue(e.dxf, 40);
          const sa = getDxfValue(e.dxf, 50), ea = getDxfValue(e.dxf, 51);
          const midA = normAngle(Math.atan2(bp[1] - cen[1], bp[0] - cen[0]));
          setDxfPair(e.dxf, 51, midA);
          db.addEntity([[0, 'ARC'], [8, getDxfValue(e.dxf, 8) || '0'], [10, [...cen]], [40, rad], [50, midA], [51, ea]], { space: e.space });
          db.modified = true;
        } else if (t === 'LWPOLYLINE') {
          const { verts, closed } = extractLwPolyVerts(e.dxf);
          const cp = curveClosestPointTo(e, bp, false, db);
          if (!closed && verts.length >= 2 && cp && cp.param > 1e-6 && cp.param < verts.length - 1 - 1e-6) {
            const segIdx = Math.floor(cp.param);
            const lay = getDxfValue(e.dxf, 8) || '0';
            const extras = e.dxf.filter(([c]) => [6, 43, 48, 62, 370, 420, 410, 67].includes(c));
            const leftVerts = [...verts.slice(0, segIdx + 1).map(v => [v.x, v.y]), [cp.point[0], cp.point[1]]];
            const rightVerts = [[cp.point[0], cp.point[1]], ...verts.slice(segIdx + 1).map(v => [v.x, v.y])];
            e.dxf = [[0, 'LWPOLYLINE'], [5, e.handle], [8, lay], ...extras, [70, 0], [90, leftVerts.length], ...leftVerts.map(p => [10, p])];
            db.addEntity([[0, 'LWPOLYLINE'], [8, lay], ...extras, [70, 0], [90, rightVerts.length], ...rightVerts.map(p => [10, p])], { space: e.space });
            db.modified = true;
          }
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'BCOUNT': {
      let ids = collectEntityIdsFromArgs(db, args, idx);
      if (ids.length === 0) ids = db.getTopLevelEntities().map(e => e.id);
      const counts = new Map();
      for (const id of ids) {
        const e = db.getEntityById(id);
        if (!e || e.deleted || getDxfValue(e.dxf, 0) !== 'INSERT') continue;
        const bn = e.effectiveName || getDxfValue(e.dxf, 2) || '';
        counts.set(bn, (counts.get(bn) || 0) + 1);
      }
      session.print('\nBlock.........................Count\n-----------------------------------');
      for (const [bn, c] of [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
        session.print(`\n${bn.padEnd(30, '.')}${c}`);
      }
      return isCmdf ? T_SYM : NIL;
    }

    case '-ATTEXT':
    case 'ATTEXT': {
      // AutoCAD -ATTEXT: [Objects <ss> ""] <Cdf|Sdf|Dxf> <templateFile> <outputFile>
      let selectedIds = null;
      if (idx.i < args.length && args[idx.i]?.tag === 'STR' && (normToken(args[idx.i]) === 'O' || normToken(args[idx.i]) === 'OBJECTS')) {
        idx.i++;
        selectedIds = new Set(collectEntityIdsFromArgs(db, args, idx));
      }
      const fmtTok = idx.i < args.length && args[idx.i]?.tag === 'STR' ? normToken(args[idx.i++]) : 'C';
      const fmt = fmtTok.startsWith('S') ? 'S' : fmtTok.startsWith('D') ? 'D' : 'C';
      const tplArg = idx.i < args.length && args[idx.i]?.tag === 'STR' ? args[idx.i++].value : '';
      const outArg = idx.i < args.length && args[idx.i]?.tag === 'STR' ? args[idx.i++].value : '';
      const outPath = outArg || ((db.getSysvar('DWGPREFIX') || 'C:\\SDS_VFS\\WORK\\') + 'attext.txt');
      // Parse template fields: <NAME> <C|N><WWW><DDD>
      const fields = [];
      const tplResolved = tplArg ? (session.vfs.exists(tplArg) ? session.vfs.normalize(tplArg) : session.vfs.findFile(tplArg)) : null;
      if (tplResolved) {
        const tplText = session.vfs.readFile(tplResolved) || '';
        for (const rawLine of tplText.split(/\r?\n/)) {
          const line = rawLine.trim();
          if (!line) continue;
          const m = line.match(/^(\S+)\s+([CN])(\d{3})(\d{3})$/i);
          if (m) {
            fields.push({ name: m[1].toUpperCase(), kind: m[2].toUpperCase(), width: parseInt(m[3], 10), dec: parseInt(m[4], 10) });
          }
        }
      }
      if (fields.length === 0) {
        fields.push({ name: 'BL:NAME', kind: 'C', width: 20, dec: 0 }, { name: 'BL:X', kind: 'N', width: 10, dec: 3 }, { name: 'BL:Y', kind: 'N', width: 10, dec: 3 });
      }
      const rows = [];
      let recNum = 0;
      for (const e of db.getTopLevelEntities()) {
        if (getDxfValue(e.dxf, 0) !== 'INSERT') continue;
        if (selectedIds && !selectedIds.has(e.id)) continue;
        recNum++;
        const pt = getDxfValue(e.dxf, 10) || [0, 0, 0];
        const attrs = new Map();
        for (const sid of (e.subentities || [])) {
          const sub = db.getEntityById(sid);
          if (sub && !sub.deleted && getDxfValue(sub.dxf, 0) === 'ATTRIB') {
            const tag = String(getDxfValue(sub.dxf, 2) || '').toUpperCase();
            attrs.set(tag, String(getDxfValue(sub.dxf, 1) ?? ''));
          }
        }
        const vals = fields.map(f => {
          let raw = '';
          if (f.name === 'BL:NAME') raw = e.effectiveName || getDxfValue(e.dxf, 2) || '';
          else if (f.name === 'BL:LAYER') raw = getDxfValue(e.dxf, 8) || '0';
          else if (f.name === 'BL:X') raw = pt[0] || 0;
          else if (f.name === 'BL:Y') raw = pt[1] || 0;
          else if (f.name === 'BL:Z') raw = pt[2] || 0;
          else if (f.name === 'BL:XSCALE') raw = getDxfValue(e.dxf, 41) ?? 1;
          else if (f.name === 'BL:YSCALE') raw = getDxfValue(e.dxf, 42) ?? 1;
          else if (f.name === 'BL:ZSCALE') raw = getDxfValue(e.dxf, 43) ?? 1;
          else if (f.name === 'BL:ORIENT') raw = ((getDxfValue(e.dxf, 50) || 0) * 180) / Math.PI;
          else if (f.name === 'BL:NUMBER') raw = recNum;
          else if (f.name === 'BL:LEVEL') raw = 1;
          else if (f.name === 'BL:HANDLE') raw = e.handle || '';
          else raw = attrs.get(f.name) ?? (f.kind === 'N' ? 0 : '');

          if (f.kind === 'N') {
            const n = Number(raw);
            const s = (Number.isFinite(n) ? n : 0).toFixed(f.dec);
            return fmt === 'S' ? s.padStart(f.width, ' ').slice(-f.width) : s;
          } else {
            const s = String(raw);
            return fmt === 'S' ? s.padEnd(f.width, ' ').slice(0, f.width) : `'${s.replace(/'/g, "''")}'`;
          }
        });
        rows.push(fmt === 'S' ? vals.join('') : vals.join(','));
      }
      session.vfs.writeFile(outPath, rows.join('\n') + (rows.length ? '\n' : ''));
      session.print(`\n${rows.length} records in extract file.`);
      return isCmdf ? T_SYM : NIL;
    }

    case 'REGION': {
      const ids = collectEntityIdsFromArgs(db, args, idx);
      const lay = db.getSysvar('CLAYER') || '0';
      const delObj = Number(db.getSysvar('DELOBJ') ?? 3) > 0;
      let created = 0;
      const openLines = [];
      const others = [];
      for (const id of ids) {
        const e = db.getEntityById(id);
        if (!e || e.deleted || db.isLayerLocked(getDxfValue(e.dxf, 8))) continue;
        if (getDxfValue(e.dxf, 0) === 'LINE') openLines.push(e);
        else others.push(e);
      }
      // Chain touching LINE segments into closed planar loops (matching vla-AddRegion)
      const usedLines = new Set();
      for (let s = 0; s < openLines.length; s++) {
        if (usedLines.has(s)) continue;
        const e0 = openLines[s];
        const a0 = getDxfValue(e0.dxf, 10) || [0, 0, 0];
        const b0 = getDxfValue(e0.dxf, 11) || [0, 0, 0];
        const chain = [e0];
        const chainIdx = [s];
        const pts = [[a0[0], a0[1]], [b0[0], b0[1]]];
        let closed = false;
        for (let step = 0; step < openLines.length; step++) {
          const tip = pts[pts.length - 1];
          if (pts.length >= 4 && Math.hypot(tip[0] - pts[0][0], tip[1] - pts[0][1]) <= 1e-4) {
            pts.pop();
            closed = true;
            break;
          }
          let found = -1, flip = false;
          for (let j = 0; j < openLines.length; j++) {
            if (usedLines.has(j) || chainIdx.includes(j)) continue;
            const ej = openLines[j];
            const aj = getDxfValue(ej.dxf, 10) || [0, 0, 0];
            const bj = getDxfValue(ej.dxf, 11) || [0, 0, 0];
            if (Math.hypot(aj[0] - tip[0], aj[1] - tip[1]) <= 1e-4) { found = j; flip = false; break; }
            if (Math.hypot(bj[0] - tip[0], bj[1] - tip[1]) <= 1e-4) { found = j; flip = true; break; }
          }
          if (found < 0) break;
          chainIdx.push(found);
          chain.push(openLines[found]);
          const ef = openLines[found];
          const nxt = flip ? (getDxfValue(ef.dxf, 10) || [0, 0, 0]) : (getDxfValue(ef.dxf, 11) || [0, 0, 0]);
          pts.push([nxt[0], nxt[1]]);
        }
        if (closed && pts.length >= 3) {
          for (const ci of chainIdx) usedLines.add(ci);
          const rData = computeRegionPropsFromRings([{ pts, sign: 1 }]);
          const reg = db.addEntity([[0, 'REGION'], [8, getDxfValue(e0.dxf, 8) || lay], [10, [rData.centroid[0], rData.centroid[1], 0]]], { space: e0.space });
          reg.regionData = rData;
          if (delObj) for (const ce of chain) db.entdel(ce.id, false);
          created++;
        }
      }
      for (const e of others) {
        const ring = entityToPolygonRing(e, db);
        let rData;
        if (ring && ring.length >= 3) {
          rData = computeRegionPropsFromRings([{ pts: ring, sign: 1 }]);
        } else {
          const ep = curveEndParam(e, db);
          const area = curveArea(e, db);
          const perim = ep !== null ? curveDistAtParam(e, ep, db) : 0;
          const bb = entityBoundingBox(e, db);
          const centroid = bb ? [(bb.min[0] + bb.max[0]) / 2, (bb.min[1] + bb.max[1]) / 2] : [0, 0];
          rData = { area: Math.abs(area || 0), perimeter: perim || 0, centroid, rings: [] };
        }
        const reg = db.addEntity([[0, 'REGION'], [8, getDxfValue(e.dxf, 8) || lay], [10, [rData.centroid[0], rData.centroid[1], 0]]], { space: e.space });
        reg.regionData = rData;
        if (delObj) db.entdel(e.id, false);
        created++;
      }
      session.print(`\n${created} Region(s) created.`);
      return isCmdf ? T_SYM : NIL;
    }

    case 'UNION':
    case 'INTERSECT':
    case 'SUBTRACT': {
      // Exact 2D planar REGION boolean operations; any 3D solid or non-REGION invocation stays honest UNSUPPORTED
      if (cmdName === 'SUBTRACT') {
        const baseIds = collectEntityIdsFromArgs(db, args, idx);
        const subIds = collectEntityIdsFromArgs(db, args, idx);
        const baseRegs = baseIds.map(id => db.getEntityById(id)).filter(e => e && !e.deleted);
        const subRegs = subIds.map(id => db.getEntityById(id)).filter(e => e && !e.deleted);
        if (baseRegs.length === 0 || baseRegs.some(e => getDxfValue(e.dxf, 0) !== 'REGION') || subRegs.some(e => getDxfValue(e.dxf, 0) !== 'REGION')) {
          throw new UnsupportedError('COMMAND:SUBTRACT', 'AutoCAD native command "SUBTRACT" for 3D solids is not implemented in emulator (only 2D REGIONs are modeled)');
        }
        const target = baseRegs[0];
        const baseSet = new Set(baseRegs.map(e => e.id));
        const filteredSubs = subRegs.filter(e => !baseSet.has(e.id));
        if (!db.isLayerLocked(getDxfValue(target.dxf, 8))) {
          let accRings = target.regionData?.rings || [];
          for (let k = 1; k < baseRegs.length; k++) {
            const merged = computeRegionBoolean2D(accRings, baseRegs[k].regionData?.rings || [], 'UNION');
            accRings = merged.rings;
            db.entdel(baseRegs[k].id, false);
          }
          for (const sr of filteredSubs) {
            const diff = computeRegionBoolean2D(accRings, sr.regionData?.rings || [], 'SUBTRACT');
            accRings = diff.rings;
            db.entdel(sr.id, false);
          }
          target.regionData = computeRegionPropsFromRings(accRings);
          const p10 = target.dxf.find(p => p[0] === 10);
          if (p10) p10[1] = [target.regionData.centroid[0], target.regionData.centroid[1], 0];
          db.modified = true;
        }
        return isCmdf ? T_SYM : NIL;
      }
      const ids = collectEntityIdsFromArgs(db, args, idx);
      const regs = ids.map(id => db.getEntityById(id)).filter(e => e && !e.deleted);
      if (regs.length === 0 || regs.some(e => getDxfValue(e.dxf, 0) !== 'REGION')) {
        throw new UnsupportedError(`COMMAND:${cmdName}`, `AutoCAD native command "${cmdName}" for 3D solids is not implemented in emulator (only 2D REGIONs are modeled)`);
      }
      const target = regs[0];
      if (!db.isLayerLocked(getDxfValue(target.dxf, 8))) {
        let accRings = target.regionData?.rings || [];
        for (let k = 1; k < regs.length; k++) {
          const res = computeRegionBoolean2D(accRings, regs[k].regionData?.rings || [], cmdName);
          accRings = res.rings;
          db.entdel(regs[k].id, false);
        }
        target.regionData = computeRegionPropsFromRings(accRings);
        const p10 = target.dxf.find(p => p[0] === 10);
        if (p10) p10[1] = [target.regionData.centroid[0], target.regionData.centroid[1], 0];
        db.modified = true;
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'LIST': {
      let ids = collectEntityIdsFromArgs(db, args, idx);
      if (ids.length === 0 && db.impliedSelection.length > 0) ids = [...db.impliedSelection];
      for (const id of ids) {
        const e = db.getEntityById(id);
        if (!e || e.deleted) continue;
        const t = getDxfValue(e.dxf, 0);
        const lay = getDxfValue(e.dxf, 8) || '0';
        const ep = curveEndParam(e, db);
        const len = ep !== null ? curveDistAtParam(e, ep, db) : null;
        session.print(`\n  ${t}  Layer: "${lay}"  Handle = ${e.handle}${len !== null ? `  Length = ${len.toFixed(4)}` : ''}`);
      }
      return isCmdf ? T_SYM : NIL;
    }

    case '-DIMSTYLE':
    case 'DIMSTYLE': {
      const DIM_SNAP_VARS = [
        'DIMTXT', 'DIMASZ', 'DIMSCALE', 'DIMDEC', 'DIMLFAC', 'DIMZIN', 'DIMCLRD', 'DIMCLRE',
        'DIMCLRT', 'DIMTXSTY', 'DIMEXE', 'DIMEXO', 'DIMDLI', 'DIMADEC', 'DIMTIH', 'DIMTOH',
        'DIMTAD', 'DIMBLK', 'DIMRND', 'DIMALT', 'DIMTOL', 'DIMALTD', 'DIMCEN', 'DIMDLE'
      ];
      const opt = idx.i < args.length ? normToken(args[idx.i++]) : '';
      if (opt === 'R' || opt === 'RESTORE') {
        const nm = args[idx.i++];
        if (nm?.tag === 'STR' && nm.value) {
          const rec = db.ensureDimStyle(nm.value);
          if (rec.dimVars) {
            for (const [k, v] of Object.entries(rec.dimVars)) db.setSysvar(k, v);
          }
          db.setSysvar('DIMSTYLE', rec.name);
        }
      } else if (opt === 'S' || opt === 'SAVE') {
        const nm = args[idx.i++];
        if (nm?.tag === 'STR' && nm.value) {
          const existed = db.tables.DIMSTYLE.has(nm.value.toUpperCase());
          const rec = db.ensureDimStyle(nm.value);
          if (existed && idx.i < args.length && args[idx.i]?.tag === 'STR' && ['Y', 'YES', 'N', 'NO'].includes(normToken(args[idx.i]))) {
            const ans = normToken(args[idx.i++]);
            if (ans === 'N' || ans === 'NO') return isCmdf ? T_SYM : NIL;
          }
          rec.dimVars = {};
          for (const k of DIM_SNAP_VARS) {
            const v = db.getSysvar(k);
            if (v !== undefined) rec.dimVars[k] = v;
          }
          db.setSysvar('DIMSTYLE', rec.name);
          db.modified = true;
        }
      } else if (opt === 'A' || opt === 'APPLY') {
        const curStyle = db.getSysvar('DIMSTYLE') || 'Standard';
        const ids = collectEntityIdsFromArgs(db, args, idx);
        for (const id of ids) {
          const e = db.getEntityById(id);
          if (e && !e.deleted && !db.isLayerLocked(getDxfValue(e.dxf, 8))) {
            const et = getDxfValue(e.dxf, 0);
            if (et === 'DIMENSION' || et === 'ARC_DIMENSION' || et === 'LEADER') {
              setDxfPair(e.dxf, 3, curStyle);
              db.modified = true;
            }
          }
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case '-MLEADERSTYLE':
    case 'MLEADERSTYLE': {
      // AutoCAD -MLEADERSTYLE: _N (New <name> [_C <base>]), _R / _S (Restore / Set current <name>), _D (Delete <name>), _? (List)
      const mlDict = db.getOrCreateSubDictionary('ACAD_MLEADERSTYLE');
      while (idx.i < args.length) {
        if (isEmptyStr(args[idx.i])) { idx.i++; break; }
        const opt = normToken(args[idx.i++]);
        if (opt === 'N' || opt === 'NEW') {
          const nmArg = args[idx.i++];
          const nm = nmArg?.tag === 'STR' ? nmArg.value.trim() : '';
          if (nm) {
            let baseProps = { name: nm, description: '' };
            if (idx.i < args.length && args[idx.i]?.tag === 'STR' && ['C', 'COPY'].includes(normToken(args[idx.i]))) {
              idx.i++;
              const srcArg = args[idx.i++];
              const srcNm = srcArg?.tag === 'STR' ? srcArg.value.trim() : 'Standard';
              const srcEntry = mlDict.entries.get(srcNm.toUpperCase());
              const srcRec = srcEntry ? db.entityMap.get(srcEntry.enameId) : null;
              if (srcRec?.mleaderStyle) baseProps = { ...srcRec.mleaderStyle, name: nm };
            }
            if (!mlDict.entries.has(nm.toUpperCase())) {
              const rec = db.addNonGraphical([[0, 'MLEADERSTYLE'], [100, 'AcDbMLeaderStyle'], [3, nm], [1, nm], [40, 0.18], [45, 0.18], [170, 2]]);
              rec.mleaderStyle = baseProps;
              db._dictSet(mlDict.id, nm, rec.id);
              db.modified = true;
            }
            db.setSysvar('CMLEADERSTYLE', nm);
          }
        } else if (opt === 'R' || opt === 'RESTORE' || opt === 'S' || opt === 'SET' || opt === 'C' || opt === 'CURRENT') {
          const nmArg = args[idx.i++];
          const nm = nmArg?.tag === 'STR' ? nmArg.value.trim() : '';
          if (nm && mlDict.entries.has(nm.toUpperCase())) {
            db.setSysvar('CMLEADERSTYLE', mlDict.entries.get(nm.toUpperCase()).key);
          }
        } else if (opt === 'D' || opt === 'DELETE') {
          const nmArg = args[idx.i++];
          const nm = nmArg?.tag === 'STR' ? nmArg.value.trim() : '';
          if (nm && nm.toUpperCase() !== 'STANDARD') {
            db.dictRemove(mlDict.id, nm);
            db.modified = true;
          }
        } else if (opt === '?' || opt === 'LIST') {
          const names = [...mlDict.entries.values()].map(v => v.key);
          session.print(`\nMLeader styles: ${names.join(', ')}\n`);
        } else {
          break;
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case '-VPORTS':
    case 'VPORTS': {
      // AutoCAD -VPORTS: _L (Lock _ON/_OFF <ss>), _ON / _OFF <ss>, _F (Fit), _S (Save), _R (Restore), _SI/2/3/4
      const opt = idx.i < args.length ? normToken(args[idx.i++]) : '';
      if (opt === 'L' || opt === 'LOCK') {
        const mode = idx.i < args.length ? normToken(args[idx.i++]) : 'ON';
        const lockOn = (mode !== 'OFF');
        const ids = collectEntityIdsFromArgs(db, args, idx);
        for (const id of ids) {
          const e = db.getEntityById(id);
          if (e && !e.deleted && getDxfValue(e.dxf, 0) === 'VIEWPORT' && !db.isLayerLocked(getDxfValue(e.dxf, 8))) {
            const fl = getDxfValue(e.dxf, 90) || 0;
            setDxfPair(e.dxf, 90, lockOn ? (fl | 16384) : (fl & ~16384));
            db.modified = true;
          }
        }
      } else if (opt === 'ON' || opt === 'OFF') {
        const ids = collectEntityIdsFromArgs(db, args, idx);
        for (const id of ids) {
          const e = db.getEntityById(id);
          if (e && !e.deleted && getDxfValue(e.dxf, 0) === 'VIEWPORT' && !db.isLayerLocked(getDxfValue(e.dxf, 8))) {
            setDxfPair(e.dxf, 68, opt === 'ON' ? Math.max(1, getDxfValue(e.dxf, 68) || 1) : 0);
            db.modified = true;
          }
        }
      } else {
        while (idx.i < args.length && !isEmptyStr(args[idx.i])) idx.i++;
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'DVIEW': {
      // AutoCAD DVIEW: select objects (or "" for DVIEWBLOCK), then _PO (Points), _TW (Twist), _CL (Clip), _Z (Zoom), _CA, _TA, _X
      collectEntityIdsFromArgs(db, args, idx);
      while (idx.i < args.length && !isEmptyStr(args[idx.i])) {
        const opt = normToken(args[idx.i++]);
        if (opt === 'X' || opt === 'EXIT') break;
        if (opt === 'TW' || opt === 'TWIST') {
          const deg = isNum(args[idx.i]) ? args[idx.i++].value : Number(args[idx.i++]?.value || 0);
          db.setSysvar('VIEWTWIST', (deg * Math.PI) / 180);
        } else if (opt === 'PO' || opt === 'POINTS') {
          const tgt = consumePointArg(db, args, idx);
          const cam = consumePointArg(db, args, idx);
          if (tgt) db.setSysvar('TARGET', tgt);
          if (tgt && cam) {
            const dx = cam[0] - tgt[0], dy = cam[1] - tgt[1], dz = (cam[2] || 0) - (tgt[2] || 0);
            const len = Math.hypot(dx, dy, dz) || 1;
            db.setSysvar('VIEWDIR', [dx / len, dy / len, dz / len]);
          }
        } else if (opt === 'CL' || opt === 'CLIP') {
          const cm = idx.i < args.length ? normToken(args[idx.i++]) : 'O';
          if ((cm === 'F' || cm === 'FRONT' || cm === 'B' || cm === 'BACK') && idx.i < args.length && !isEmptyStr(args[idx.i])) {
            const nxt = args[idx.i];
            if (isNum(nxt) || (nxt?.tag === 'STR' && !['O', 'OFF', 'X', 'EXIT', 'CL', 'PO', 'TW'].includes(normToken(nxt)))) idx.i++;
          }
        } else if (opt === 'Z' || opt === 'ZOOM') {
          const v = isNum(args[idx.i]) ? args[idx.i++].value : Number(args[idx.i++]?.value || 0);
          if (v > 0) db.setSysvar('VIEWSIZE', v);
        } else if (opt === 'CA' || opt === 'CAMERA' || opt === 'TA' || opt === 'TARGET') {
          if (idx.i < args.length && !isEmptyStr(args[idx.i])) idx.i++;
          if (idx.i < args.length && !isEmptyStr(args[idx.i]) && isNum(args[idx.i])) idx.i++;
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'NAVVCUBE': {
      const tok = idx.i < args.length ? normToken(args[idx.i++]) : '';
      if (tok === 'OFF') db.setSysvar('NAVVCUBEDISPLAY', 0);
      else if (tok === 'ON') db.setSysvar('NAVVCUBEDISPLAY', 3);
      return isCmdf ? T_SYM : NIL;
    }

    case 'PASTEBLOCK': {
      const insPt = consumePointArg(db, args, idx) || [0, 0, 0];
      const clip = db.clipboard?.entities || session.clipboardEntities || [];
      const bp = db.clipboard?.basePoint || [0, 0, 0];
      if (clip.length === 0) return isCmdf ? T_SYM : NIL;
      let n = 1;
      while (db.tables.BLOCK.has(`*U${n}`)) n++;
      const bname = `*U${n}`;
      const blkEnts = [];
      for (const item of clip) {
        const pairs = cloneDxfPairs(item.dxf);
        if (bp[0] !== 0 || bp[1] !== 0 || (bp[2] || 0) !== 0) {
          db._translateDxfPairs(pairs, -bp[0], -bp[1], -(bp[2] || 0));
        }
        const c = db.addEntity(pairs, { inBlockDef: true });
        blkEnts.push(c);
      }
      db.ensureBlock(bname, { basePoint: [0, 0, 0], entities: blkEnts });
      db.addEntity([[0, 'INSERT'], [8, db.getSysvar('CLAYER') || '0'], [2, bname], [10, insPt], [41, 1], [42, 1], [43, 1], [50, 0]]);
      db.modified = true;
      return isCmdf ? T_SYM : NIL;
    }

    case '-IMAGE':
    case 'IMAGE': {
      // AutoCAD -IMAGE: _D (Detach), _U (Unload), _R (Reload), _A (Attach), _P (Path), _? (List)
      const opt = idx.i < args.length ? normToken(args[idx.i++]) : '?';
      if (opt === 'D' || opt === 'DETACH') {
        const pat = (idx.i < args.length && args[idx.i]?.tag === 'STR') ? args[idx.i++].value : '*';
        for (const e of db.getTopLevelEntities()) {
          if (getDxfValue(e.dxf, 0) === 'IMAGE') {
            const nm = String(getDxfValue(e.dxf, 1) || e.imageName || '');
            if (wcmatch(nm.toUpperCase(), pat.toUpperCase())) db.entdel(e.id, false);
          }
        }
        const rootDict = db.dictionaries.get(db.namedObjDictId);
        const imgEntry = rootDict?.entries.get('ACAD_IMAGE_DICT');
        if (imgEntry) {
          const d = db.dictionaries.get(imgEntry.enameId);
          if (d) {
            for (const [k, rec] of [...d.entries.entries()]) {
              if (wcmatch(rec.key.toUpperCase(), pat.toUpperCase())) d.entries.delete(k);
            }
          }
        }
        db.modified = true;
      } else if (opt === 'A' || opt === 'ATTACH') {
        const fpath = (idx.i < args.length && args[idx.i]?.tag === 'STR') ? args[idx.i++].value : 'image.png';
        const pt = consumePointArg(db, args, idx) || [0, 0, 0];
        const sc = (idx.i < args.length && isNum(args[idx.i])) ? args[idx.i++].value : 1.0;
        const rot = (idx.i < args.length && isNum(args[idx.i])) ? args[idx.i++].value : 0.0;
        const nm = fpath.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '') || 'Image';
        const img = db.addEntity([[0, 'IMAGE'], [8, db.getSysvar('CLAYER') || '0'], [1, nm], [10, pt], [11, [sc, 0, 0]], [12, [0, sc, 0]], [50, rot]]);
        img.imagePath = fpath;
        db.modified = true;
      } else {
        while (idx.i < args.length && !isEmptyStr(args[idx.i])) idx.i++;
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'DIMARC': {
      const a0 = args[idx.i++];
      const eid = a0?.tag === 'ENAME' ? a0.id : (a0?.tag === 'CONS' && a0.car?.tag === 'ENAME' ? a0.car.id : null);
      const locPt = consumePointArg(db, args, idx) || [0, 5, 0];
      const e = eid ? db.getEntityById(eid) : null;
      let arcLen = 0;
      let p1 = [0, 0, 0], p2 = [10, 0, 0];
      if (e && !e.deleted) {
        const ep = curveEndParam(e, db);
        if (ep !== null) arcLen = curveDistAtParam(e, ep, db) || 0;
        const sp = curveStartParam(e, db);
        if (sp !== null) p1 = curvePointAtParam(e, sp, db) || p1;
        if (ep !== null) p2 = curvePointAtParam(e, ep, db) || p2;
      }
      db.addEntity([[0, 'DIMENSION'], [8, db.getSysvar('CLAYER') || '0'], [70, 5], [10, locPt], [13, p1], [14, p2], [42, arcLen], [1, '']]);
      db.modified = true;
      return isCmdf ? T_SYM : NIL;
    }

    case 'DIMORDINATE':
    case 'DIMORD': {
      const feat = consumePointArg(db, args, idx) || [0, 0, 0];
      let isY = false;
      if (idx.i < args.length && args[idx.i]?.tag === 'STR') {
        const tok = normToken(args[idx.i]);
        if (tok === 'X' || tok === 'XDATUM') { isY = false; idx.i++; }
        else if (tok === 'Y' || tok === 'YDATUM') { isY = true; idx.i++; }
      }
      const endPt = consumePointArg(db, args, idx) || [feat[0], feat[1] + 5, feat[2] || 0];
      const isXDatum = !isY && Math.abs(endPt[1] - feat[1]) >= Math.abs(endPt[0] - feat[0]);
      const meas = isXDatum ? feat[0] : feat[1];
      db.addEntity([[0, 'DIMENSION'], [8, db.getSysvar('CLAYER') || '0'], [70, isXDatum ? 70 : 6], [10, [0, 0, 0]], [13, feat], [14, endPt], [42, meas], [1, '']]);
      db.modified = true;
      return isCmdf ? T_SYM : NIL;
    }

    case 'DIMROTATED': {
      // AutoCAD DIMROTATED: angleDeg (or 2 pts) -> extPt1 -> extPt2 -> dimLinePt
      let angleRad = 0;
      if (idx.i < args.length && isNum(args[idx.i])) {
        angleRad = args[idx.i++].value * Math.PI / 180;
      } else if (idx.i < args.length && args[idx.i]?.tag === 'STR' && !isEmptyStr(args[idx.i]) && !Number.isNaN(Number(args[idx.i].value))) {
        angleRad = Number(args[idx.i++].value) * Math.PI / 180;
      } else if (idx.i < args.length && isEmptyStr(args[idx.i])) {
        idx.i++;
      } else {
        const ap1 = consumePointArg(db, args, idx);
        const ap2 = consumePointArg(db, args, idx);
        if (ap1 && ap2) angleRad = Math.atan2(ap2[1] - ap1[1], ap2[0] - ap1[0]);
      }
      const p1 = consumePointArg(db, args, idx) || [0, 0, 0];
      const p2 = consumePointArg(db, args, idx) || [10, 0, 0];
      const loc = consumePointArg(db, args, idx) || [(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2 + 5, 0];
      const meas = Math.abs((p2[0] - p1[0]) * Math.cos(angleRad) + (p2[1] - p1[1]) * Math.sin(angleRad));
      db.addEntity([[0, 'DIMENSION'], [8, db.getSysvar('CLAYER') || '0'], [70, 32], [50, angleRad], [10, loc], [11, loc], [13, p1], [14, p2], [42, meas], [1, '']]);
      db.modified = true;
      return isCmdf ? T_SYM : NIL;
    }

    case 'DIMREASSOCIATE': {
      // AutoCAD DIMREASSOCIATE: <dims...> "" [osnap pt1] [osnap pt2] ...
      const OSNAP_TOKENS = new Set(['END', 'ENDP', 'MID', 'CEN', 'CENTER', 'INT', 'APPINT', 'EXT', 'INS', 'PER', 'PERP', 'TAN', 'NEA', 'NEAR', 'NOD', 'NODE', 'QUA', 'QUAD', 'NON', 'NONE', 'M2P', 'MTP', 'FROM']);
      const ids = collectEntityIdsFromArgs(db, args, idx);
      const pts = [];
      while (idx.i < args.length) {
        const cur = args[idx.i];
        if (isEmptyStr(cur)) { idx.i++; continue; }
        if (cur?.tag === 'STR' && OSNAP_TOKENS.has(normToken(cur))) { idx.i++; continue; }
        const pt = consumePointArg(db, args, idx);
        if (pt) pts.push(pt);
        else idx.i++;
      }
      let pi = 0;
      for (const id of ids) {
        const e = db.getEntityById(id);
        if (!e || e.deleted || getDxfValue(e.dxf, 0) !== 'DIMENSION') continue;
        if (db.isLayerLocked(getDxfValue(e.dxf, 8))) continue;
        const dimType = (getDxfValue(e.dxf, 70) || 0) & 7;
        if ((dimType === 3 || dimType === 4) && pi < pts.length) {
          setDxfPair(e.dxf, 15, pts[pi++]);
        } else {
          if (pi < pts.length) setDxfPair(e.dxf, 13, pts[pi++]);
          if (pi < pts.length) setDxfPair(e.dxf, 14, pts[pi++]);
        }
        e.associative = true;
        db.modified = true;
      }
      return isCmdf ? T_SYM : NIL;
    }

    case '-PAN':
    case 'PAN': {
      const p1 = consumePointArg(db, args, idx);
      const p2 = consumePointArg(db, args, idx);
      const ctr = db.getSysvar('VIEWCTR') || [0, 0, 0];
      if (p1 && p2) {
        db.setSysvar('VIEWCTR', [ctr[0] - (p2[0] - p1[0]), ctr[1] - (p2[1] - p1[1]), ctr[2] || 0]);
      } else if (p1) {
        db.setSysvar('VIEWCTR', [ctr[0] - p1[0], ctr[1] - p1[1], ctr[2] || 0]);
      }
      return isCmdf ? T_SYM : NIL;
    }

    case '-DWGUNITS':
    case 'DWGUNITS': {
      // AutoCAD -DWGUNITS: unitCode (1=in,2=ft,3=mm,4=cm,5=dm,6=m), displayFmt, prec, scaleOther, matchIns, scaleModel
      const unitMap = { 1: 1, 2: 2, 3: 4, 4: 5, 5: 14, 6: 6 };
      const nextNum = () => {
        if (idx.i >= args.length) return null;
        const a = args[idx.i++];
        if (isNum(a)) return Math.trunc(a.value);
        if (a?.tag === 'STR' && a.value.trim() !== '' && !Number.isNaN(Number(a.value))) return Math.trunc(Number(a.value));
        return null;
      };
      const uCode = nextNum();
      if (uCode && unitMap[uCode]) db.setSysvar('INSUNITS', unitMap[uCode]);
      const fmtCode = nextNum();
      if (fmtCode && fmtCode >= 1 && fmtCode <= 5) db.setSysvar('LUNITS', fmtCode);
      const prec = nextNum();
      if (prec !== null && prec >= 0 && prec <= 8) db.setSysvar('LUPREC', prec);
      while (idx.i < args.length) idx.i++;
      db.modified = true;
      return isCmdf ? T_SYM : NIL;
    }

    case 'PTYPE':
    case 'DDPTYPE': {
      if (idx.i < args.length && isNum(args[idx.i])) db.setSysvar('PDMODE', Math.trunc(args[idx.i++].value));
      if (idx.i < args.length && isNum(args[idx.i])) db.setSysvar('PDSIZE', args[idx.i++].value);
      return isCmdf ? T_SYM : NIL;
    }

    case 'MLEADERCOLLECT': {
      const ids = collectEntityIdsFromArgs(db, args, idx);
      const targetPt = consumePointArg(db, args, idx) || [0, 0, 0];
      const mls = ids.map(id => db.getEntityById(id)).filter(e => e && !e.deleted && getDxfValue(e.dxf, 0) === 'MULTILEADER');
      if (mls.length >= 2) {
        const primary = mls[0];
        const parts = mls.map(e => getDxfValue(e.dxf, 304) || '').filter(Boolean);
        if (!db.isLayerLocked(getDxfValue(primary.dxf, 8))) {
          setDxfPair(primary.dxf, 304, parts.join('\\P'));
          setDxfPair(primary.dxf, 10, targetPt);
          for (let k = 1; k < mls.length; k++) {
            if (!db.isLayerLocked(getDxfValue(mls[k].dxf, 8))) db.entdel(mls[k].id, false);
          }
          db.modified = true;
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'DCALIGNED': {
      const p1 = consumePointArg(db, args, idx) || [0, 0, 0];
      const p2 = consumePointArg(db, args, idx) || [10, 0, 0];
      const loc = consumePointArg(db, args, idx) || [(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2 + 4, 0];
      const d = Math.hypot(p2[0] - p1[0], p2[1] - p1[1], (p2[2] || 0) - (p1[2] || 0));
      const ent = db.addEntity([[0, 'DIMENSION'], [8, db.getSysvar('CLAYER') || '0'], [70, 33], [10, loc], [11, loc], [13, p1], [14, p2], [42, d], [1, '']]);
      ent.isConstraint = true;
      db.modified = true;
      return isCmdf ? T_SYM : NIL;
    }

    case 'ARRAYRECT': {
      const ids = collectEntityIdsFromArgs(db, args, idx);
      let cols = 4, rows = 3, colDist = 10, rowDist = 10;
      while (idx.i < args.length && !isEmptyStr(args[idx.i])) {
        const cur = args[idx.i++];
        const tok = cur?.tag === 'STR' ? normToken(cur) : '';
        if (tok === 'COL' || tok === 'COLUMNS') {
          if (idx.i < args.length && isNum(args[idx.i])) cols = Math.max(1, Math.trunc(args[idx.i++].value));
          if (idx.i < args.length && isNum(args[idx.i])) colDist = args[idx.i++].value;
        } else if (tok === 'R' || tok === 'ROWS') {
          if (idx.i < args.length && isNum(args[idx.i])) rows = Math.max(1, Math.trunc(args[idx.i++].value));
          if (idx.i < args.length && isNum(args[idx.i])) rowDist = args[idx.i++].value;
          if (idx.i < args.length && isNum(args[idx.i])) idx.i++; // optional elevation delta
        } else if (tok === 'X' || tok === 'EXIT') {
          break;
        }
      }
      for (const id of ids) {
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            if (r === 0 && c === 0) continue;
            db.cloneEntity(id, { dx: c * colDist, dy: r * rowDist });
          }
        }
      }
      db.modified = true;
      return isCmdf ? T_SYM : NIL;
    }

    case 'ARRAYPOLAR': {
      const ids = collectEntityIdsFromArgs(db, args, idx);
      const center = consumePointArg(db, args, idx) || [0, 0, 0];
      let count = 6, fillDeg = 360;
      while (idx.i < args.length && !isEmptyStr(args[idx.i])) {
        const cur = args[idx.i++];
        const tok = cur?.tag === 'STR' ? normToken(cur) : '';
        if (tok === 'I' || tok === 'ITEMS') {
          if (idx.i < args.length && isNum(args[idx.i])) count = Math.max(1, Math.trunc(args[idx.i++].value));
        } else if (tok === 'F' || tok === 'FILL') {
          if (idx.i < args.length && isNum(args[idx.i])) fillDeg = args[idx.i++].value;
        } else if (tok === 'X' || tok === 'EXIT') {
          break;
        }
      }
      const fillRad = fillDeg * Math.PI / 180;
      const step = Math.abs(Math.abs(fillDeg) - 360) < 1e-6 ? fillRad / count : fillRad / Math.max(1, count - 1);
      for (const id of ids) {
        for (let k = 1; k < count; k++) {
          const cp = db.cloneEntity(id);
          if (!cp) continue;
          const a = step * k, ca = Math.cos(a), sa = Math.sin(a);
          db.transformEntityByMatrix(cp, [
            [ca, -sa, 0, center[0] - center[0] * ca + center[1] * sa],
            [sa,  ca, 0, center[1] - center[0] * sa - center[1] * ca],
            [0, 0, 1, 0], [0, 0, 0, 1]
          ]);
        }
      }
      db.modified = true;
      return isCmdf ? T_SYM : NIL;
    }

    case 'OBJECTSCALE':
    case '-OBJECTSCALE': {
      const ids = collectEntityIdsFromArgs(db, args, idx);
      const action = idx.i < args.length && args[idx.i]?.tag === 'STR' ? normToken(args[idx.i++]) : 'ADD';
      const scales = [];
      while (idx.i < args.length && !isEmptyStr(args[idx.i])) {
        if (args[idx.i]?.tag === 'STR') scales.push(args[idx.i++].value);
        else idx.i++;
      }
      for (const id of ids) {
        const e = db.getEntityById(id);
        if (!e || e.deleted || db.isLayerLocked(getDxfValue(e.dxf, 8))) continue;
        e.annotativeScales ||= new Set(['1:1']);
        if (action.startsWith('D')) {
          for (const sc of scales) e.annotativeScales.delete(sc);
        } else {
          for (const sc of scales) e.annotativeScales.add(sc);
        }
        db.modified = true;
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'TOLERANCE': {
      const pt = consumePointArg(db, args, idx) || [0, 0, 0];
      const str = (idx.i < args.length && args[idx.i]?.tag === 'STR') ? args[idx.i++].value : '{\\Fgdt;j}%%v0.05%%vA';
      db.addEntity([[0, 'TOLERANCE'], [8, db.getSysvar('CLAYER') || '0'], [10, pt], [11, [1, 0, 0]], [1, str]]);
      db.modified = true;
      return isCmdf ? T_SYM : NIL;
    }

    case '-HYPERLINK':
    case 'HYPERLINK': {
      // Supports both standard AutoCAD (-HYPERLINK _I/_R _O <ss> "" url [subloc] [desc]) and compact (-HYPERLINK url <ss> "")
      let remove = false;
      let url = '';
      let ids = [];
      if (idx.i < args.length && args[idx.i]?.tag === 'STR') {
        const t0 = normToken(args[idx.i]);
        if (t0 === 'I' || t0 === 'INSERT' || t0 === 'R' || t0 === 'REMOVE') {
          remove = t0 === 'R' || t0 === 'REMOVE';
          idx.i++;
          if (idx.i < args.length && args[idx.i]?.tag === 'STR' && ['O', 'OBJECT', 'A', 'AREA'].includes(normToken(args[idx.i]))) idx.i++;
          ids = collectEntityIdsFromArgs(db, args, idx);
          if (!remove && idx.i < args.length && args[idx.i]?.tag === 'STR') url = args[idx.i++].value;
          while (idx.i < args.length && !isEmptyStr(args[idx.i])) idx.i++;
        } else {
          url = args[idx.i++].value;
          remove = url === '';
          ids = collectEntityIdsFromArgs(db, args, idx);
        }
      } else {
        ids = collectEntityIdsFromArgs(db, args, idx);
      }
      for (const id of ids) {
        const e = db.getEntityById(id);
        if (!e || e.deleted || db.isLayerLocked(getDxfValue(e.dxf, 8))) continue;
        if (remove) {
          e.hyperlinks = [];
        } else if (url) {
          e.hyperlinks ||= [];
          e.hyperlinks.push({ url, description: url, urlNamedLocation: '' });
        }
        db.modified = true;
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'JUSTIFYTEXT': {
      const ids = collectEntityIdsFromArgs(db, args, idx);
      const mode = idx.i < args.length && args[idx.i]?.tag === 'STR' ? normToken(args[idx.i++]) : 'LEFT';
      const txtMap = {
        L: [0, 0], LEFT: [0, 0], C: [1, 0], CENTER: [1, 0], R: [2, 0], RIGHT: [2, 0],
        A: [3, 0], ALIGN: [3, 0], M: [4, 0], MIDDLE: [4, 0], F: [5, 0], FIT: [5, 0],
        TL: [0, 3], TC: [1, 3], TR: [2, 3], ML: [0, 2], MC: [1, 2], MR: [2, 2],
        BL: [0, 1], BC: [1, 1], BR: [2, 1]
      };
      const mtMap = { TL: 1, TC: 2, TR: 3, ML: 4, MC: 5, M: 5, MIDDLE: 5, MR: 6, BL: 7, L: 7, LEFT: 7, BC: 8, C: 8, CENTER: 8, BR: 9, R: 9, RIGHT: 9 };
      for (const id of ids) {
        const e = db.getEntityById(id);
        if (!e || e.deleted || db.isLayerLocked(getDxfValue(e.dxf, 8))) continue;
        const t = getDxfValue(e.dxf, 0);
        if (t === 'TEXT' || t === 'ATTRIB' || t === 'ATTDEF') {
          const [h, v] = txtMap[mode] || [0, 0];
          const bb = entityBoundingBox(e, db);
          const p10 = getDxfValue(e.dxf, 10) || [0, 0, 0];
          setDxfPair(e.dxf, 72, h);
          setDxfPair(e.dxf, 73, v);
          if (h !== 0 || v !== 0) {
            let ax = p10[0], ay = p10[1];
            if (bb) {
              ax = h === 0 ? bb.min[0] : (h === 2 ? bb.max[0] : (bb.min[0] + bb.max[0]) / 2);
              ay = v === 3 ? bb.max[1] : (v === 2 || h === 4 ? (bb.min[1] + bb.max[1]) / 2 : bb.min[1]);
            }
            setDxfPair(e.dxf, 11, [ax, ay, p10[2] || 0]);
          }
          db.modified = true;
        } else if (t === 'MTEXT') {
          setDxfPair(e.dxf, 71, mtMap[mode] || 1);
          db.modified = true;
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'SCALETEXT': {
      // AutoCAD SCALETEXT: <ss> "" [BasePoint: _E/_L/_C/_M/_R/_TL/_TC/_TR/_ML/_MC/_MR/_BL/_BC/_BR] (<newHeight> | _M <ent> | _S <factor>)
      const ids = collectEntityIdsFromArgs(db, args, idx);
      if (idx.i < args.length && args[idx.i]?.tag === 'STR') {
        const bpTok = normToken(args[idx.i]);
        if (['E', 'EXISTING', 'L', 'LEFT', 'C', 'CENTER', 'M', 'MIDDLE', 'R', 'RIGHT', 'TL', 'TC', 'TR', 'ML', 'MC', 'MR', 'BL', 'BC', 'BR', ''].includes(bpTok)) {
          idx.i++;
        }
      }
      let targetHeight = null;
      let scaleFactor = null;
      if (idx.i < args.length) {
        const a = args[idx.i];
        if (a?.tag === 'STR') {
          const opt = normToken(a);
          if (opt === 'S' || opt === 'SCALE') {
            idx.i++;
            if (idx.i < args.length && isNum(args[idx.i])) scaleFactor = args[idx.i++].value;
            else if (idx.i < args.length && args[idx.i]?.tag === 'STR') scaleFactor = parseFloat(args[idx.i++].value);
          } else if (opt === 'M' || opt === 'MATCH') {
            idx.i++;
            const refA = args[idx.i++];
            const refId = refA?.tag === 'ENAME' ? refA.id : (refA?.tag === 'CONS' && refA.car?.tag === 'ENAME' ? refA.car.id : null);
            const refE = refId ? db.getEntityById(refId) : null;
            if (refE && !refE.deleted) targetHeight = Number(getDxfValue(refE.dxf, 40) || 2.5);
          } else if (Number.isFinite(parseFloat(a.value))) {
            targetHeight = parseFloat(args[idx.i++].value);
          }
        } else if (isNum(a)) {
          targetHeight = args[idx.i++].value;
        }
      }
      for (const id of ids) {
        const e = db.getEntityById(id);
        if (!e || e.deleted || db.isLayerLocked(getDxfValue(e.dxf, 8))) continue;
        const t = getDxfValue(e.dxf, 0);
        if (t !== 'TEXT' && t !== 'MTEXT' && t !== 'ATTRIB') continue;
        const curH = Number(getDxfValue(e.dxf, 40) || 2.5);
        const newH = (scaleFactor !== null && Number.isFinite(scaleFactor) && scaleFactor > 0)
          ? curH * scaleFactor
          : (targetHeight !== null && Number.isFinite(targetHeight) && targetHeight > 0 ? targetHeight : null);
        if (newH !== null && curH > 1e-12) {
          const ratio = newH / curH;
          setDxfPair(e.dxf, 40, newH);
          if (t === 'MTEXT') {
            const curW = Number(getDxfValue(e.dxf, 41) || 0);
            if (curW > 0) setDxfPair(e.dxf, 41, curW * ratio);
          }
          db.modified = true;
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'ATTIPEDIT': {
      const a0 = args[idx.i++];
      const eid = a0?.tag === 'ENAME' ? a0.id : (a0?.tag === 'CONS' && a0.car?.tag === 'ENAME' ? a0.car.id : null);
      const newVal = (idx.i < args.length && args[idx.i]?.tag === 'STR') ? args[idx.i++].value : null;
      const e = eid ? db.getEntityById(eid) : null;
      if (e && !e.deleted && newVal !== null && getDxfValue(e.dxf, 0) === 'ATTRIB' && !db.isLayerLocked(getDxfValue(e.dxf, 8))) {
        setDxfPair(e.dxf, 1, newVal);
        db.modified = true;
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'DIMOVERRIDE': {
      // AutoCAD DIMOVERRIDE: varName val ... "" <ss> "" (or _C Clear <ss> "")
      const firstOpt = idx.i < args.length ? normToken(args[idx.i]) : '';
      if (firstOpt === 'C' || firstOpt === 'CLEAR') {
        idx.i++;
        const ids = collectEntityIdsFromArgs(db, args, idx);
        for (const id of ids) {
          const e = db.getEntityById(id);
          if (e && !e.deleted && getDxfValue(e.dxf, 0) === 'DIMENSION') { delete e.dimOverrides; db.modified = true; }
        }
      } else {
        const overrides = {};
        while (idx.i < args.length && !isEmptyStr(args[idx.i])) {
          const vn = normToken(args[idx.i++]);
          if (idx.i < args.length && !isEmptyStr(args[idx.i])) {
            const vv = args[idx.i++];
            overrides[vn] = isNum(vv) ? vv.value : (vv?.tag === 'STR' ? vv.value : '');
          }
        }
        if (idx.i < args.length && isEmptyStr(args[idx.i])) idx.i++;
        const ids = collectEntityIdsFromArgs(db, args, idx);
        for (const id of ids) {
          const e = db.getEntityById(id);
          if (e && !e.deleted && getDxfValue(e.dxf, 0) === 'DIMENSION' && !db.isLayerLocked(getDxfValue(e.dxf, 8))) {
            e.dimOverrides = { ...(e.dimOverrides || {}), ...overrides };
            db.modified = true;
          }
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'MASSPROP': {
      const ids = collectEntityIdsFromArgs(db, args, idx);
      let totalArea = 0, totalPerim = 0;
      for (const id of ids) {
        const e = db.getEntityById(id);
        if (!e || e.deleted) continue;
        const area = getDxfValue(e.dxf, 0) === 'REGION' ? (e.regionData?.area ?? 0) : Math.abs(curveArea(e, db) || 0);
        const ep = curveEndParam(e, db);
        const perim = getDxfValue(e.dxf, 0) === 'REGION' ? (e.regionData?.perimeter ?? 0) : (ep !== null ? (curveDistAtParam(e, ep, db) || 0) : 0);
        totalArea += area;
        totalPerim += perim;
      }
      db.setSysvar('AREA', totalArea);
      db.setSysvar('PERIMETER', totalPerim);
      session.print(`\n ----------------   REGIONS   ----------------\nArea:                    ${totalArea.toFixed(4)}\nPerimeter:               ${totalPerim.toFixed(4)}\n`);
      return isCmdf ? T_SYM : NIL;
    }

    case 'SYSWINDOWS': {
      let opt = '';
      while (idx.i < args.length && !isEmptyStr(args[idx.i])) {
        const t = normToken(args[idx.i++]);
        if (t) opt = t;
      }
      if (opt) session.sysWindowLayout = opt;
      return isCmdf ? T_SYM : NIL;
    }

    case 'GRAPHSCR':
    case 'TEXTSCR': {
      session.screenMode = cmdName === 'TEXTSCR' ? 'TEXT' : 'GRAPH';
      return isCmdf ? T_SYM : NIL;
    }

    case 'LIMITS': {
      if (idx.i < args.length && args[idx.i]?.tag === 'STR') {
        const tok = normToken(args[idx.i]);
        if (tok === 'ON') { db.setSysvar('LIMCHECK', 1); idx.i++; return isCmdf ? T_SYM : NIL; }
        if (tok === 'OFF') { db.setSysvar('LIMCHECK', 0); idx.i++; return isCmdf ? T_SYM : NIL; }
      }
      if (idx.i < args.length && !isEmptyStr(args[idx.i])) {
        const p1 = consumePointArg(db, args, idx);
        if (p1) db.setSysvar('LIMMIN', [p1[0], p1[1]]);
      } else if (idx.i < args.length) {
        idx.i++;
      }
      if (idx.i < args.length && !isEmptyStr(args[idx.i])) {
        const p2 = consumePointArg(db, args, idx);
        if (p2) db.setSysvar('LIMMAX', [p2[0], p2[1]]);
      }
      return isCmdf ? T_SYM : NIL;
    }

    case '-REFEDIT':
    case 'REFEDIT': {
      // AutoCAD REFEDIT: select block reference -> enter in-place block editing, set REFEDITNAME
      const a0 = args[idx.i++];
      const eid = a0?.tag === 'ENAME' ? a0.id : (a0?.tag === 'CONS' && a0.car?.tag === 'ENAME' ? a0.car.id : null);
      const ent = eid ? db.getEntityById(eid) : null;
      if (ent && !ent.deleted && getDxfValue(ent.dxf, 0) === 'INSERT') {
        const bname = ent.effectiveName || getDxfValue(ent.dxf, 2) || '';
        if (bname && db.tables.BLOCK.has(bname.toUpperCase())) {
          db.enterBlockEditor(bname);
          db.setSysvar('REFEDITNAME', bname);
        }
      }
      while (idx.i < args.length && !isEmptyStr(args[idx.i])) idx.i++;
      return isCmdf ? T_SYM : NIL;
    }

    case 'REFCLOSE': {
      const opt = idx.i < args.length ? normToken(args[idx.i++]) : 'S';
      if (db.blockEditor) {
        if (opt === 'D' || opt === 'DISCARD') db.closeBlockEditor(false);
        else { db.saveBlockEditor(); db.closeBlockEditor(true); }
      }
      db.setSysvar('REFEDITNAME', '');
      return isCmdf ? T_SYM : NIL;
    }

    case 'SHADEMODE':
    case 'VSCURRENT': {
      const rawVs = (idx.i < args.length && args[idx.i]?.tag === 'STR' && args[idx.i].value) ? args[idx.i++].value : '2DWireframe';
      const tok = rawVs.replace(/^['._]+/, '').toUpperCase();
      const modeMap = {
        '2': ['2dWireframe', 3], '2D': ['2dWireframe', 3], '2DWIREFRAME': ['2dWireframe', 3],
        '3': ['Wireframe', 3], '3D': ['Wireframe', 3], '3DWIREFRAME': ['Wireframe', 3], 'W': ['Wireframe', 3], 'WIREFRAME': ['Wireframe', 3],
        'H': ['Hidden', 2], 'HIDDEN': ['Hidden', 2], '3DHIDDEN': ['Hidden', 2],
        'F': ['Flat', 0], 'FLAT': ['Flat', 0], 'G': ['Gouraud', 1], 'GOURAUD': ['Gouraud', 1],
        'L': ['Flat+Edges', 0], 'O': ['Gouraud+Edges', 1],
        'C': ['Conceptual', 1], 'CONCEPTUAL': ['Conceptual', 1],
        'R': ['Realistic', 1], 'REALISTIC': ['Realistic', 1],
        'S': ['Shaded', 1], 'SHADED': ['Shaded', 1],
        'E': ['Shaded with edges', 0], 'X': ['X-Ray', 1], 'X-RAY': ['X-Ray', 1]
      };
      const entry = modeMap[tok];
      db.setSysvar('VSSTYLE', rawVs);
      db.sysvars.set('VSCURRENT', entry ? entry[0] : rawVs);
      if (entry) db.setSysvar('SHADEDGE', entry[1]);
      db.modified = true;
      return isCmdf ? T_SYM : NIL;
    }

    case '-IMAGEATTACH':
    case 'IMAGEATTACH': {
      const fpath = (idx.i < args.length && args[idx.i]?.tag === 'STR') ? args[idx.i++].value : 'image.png';
      const pt = consumePointArg(db, args, idx) || [0, 0, 0];
      const sc = (idx.i < args.length && isNum(args[idx.i])) ? args[idx.i++].value : 1.0;
      const rot = (idx.i < args.length && isNum(args[idx.i])) ? args[idx.i++].value : 0.0;
      const nm = fpath.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '') || 'Image';
      const img = db.addEntity([[0, 'IMAGE'], [8, db.getSysvar('CLAYER') || '0'], [1, nm], [10, pt], [11, [sc, 0, 0]], [12, [0, sc, 0]], [13, [10 * sc, 10 * sc]], [50, rot]]);
      img.imagePath = fpath;
      img.imageWidth = 10 * sc;
      img.imageHeight = 10 * sc;
      db.modified = true;
      return isCmdf ? T_SYM : NIL;
    }

    case 'IMAGECLIP': {
      const a0 = args[idx.i++];
      const eid = a0?.tag === 'ENAME' ? a0.id : (a0?.tag === 'CONS' && a0.car?.tag === 'ENAME' ? a0.car.id : null);
      const e = eid ? db.getEntityById(eid) : null;
      const opt = idx.i < args.length ? normToken(args[idx.i++]) : 'N';
      if (e && !e.deleted && getDxfValue(e.dxf, 0) === 'IMAGE') {
        if (opt === 'D' || opt === 'DELETE') { delete e.clipBoundary; e.clipped = false; }
        else if (opt === 'OFF') { e.clipped = false; }
        else if (opt === 'ON') { e.clipped = true; }
        else {
          const pts = [];
          while (idx.i < args.length && !isEmptyStr(args[idx.i])) {
            const p = consumePointArg(db, args, idx);
            if (p) pts.push(p); else idx.i++;
          }
          e.clipBoundary = pts;
          e.clipped = true;
        }
        db.modified = true;
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'ARRAYPATH': {
      const ids = collectEntityIdsFromArgs(db, args, idx);
      const pathArg = args[idx.i++];
      const pathId = pathArg?.tag === 'ENAME' ? pathArg.id : (pathArg?.tag === 'CONS' && pathArg.car?.tag === 'ENAME' ? pathArg.car.id : null);
      const pathEnt = pathId ? db.getEntityById(pathId) : null;
      let spacing = 5.0;
      while (idx.i < args.length && !isEmptyStr(args[idx.i])) {
        const tok = normToken(args[idx.i++]);
        if ((tok === 'I' || tok === 'ITEMS') && idx.i < args.length && isNum(args[idx.i])) {
          spacing = Math.max(1e-6, args[idx.i++].value);
        }
      }
      if (pathEnt && !pathEnt.deleted && ids.length > 0) {
        const ep = curveEndParam(pathEnt, db);
        const totalLen = ep !== null ? (curveDistAtParam(pathEnt, ep, db) || 0) : 0;
        const p0 = curvePointAtParam(pathEnt, curveStartParam(pathEnt, db) ?? 0, db) || [0, 0, 0];
        const steps = Math.min(200, Math.floor(totalLen / spacing));
        for (let k = 1; k <= steps; k++) {
          const prm = curveParamAtDist(pathEnt, k * spacing, db);
          const pt = prm !== null ? curvePointAtParam(pathEnt, prm, db) : null;
          if (!pt) continue;
          const dx = pt[0] - p0[0], dy = pt[1] - p0[1], dz = (pt[2] || 0) - (p0[2] || 0);
          for (const id of ids) db.cloneEntity(id, { dx, dy, dz });
        }
        db.modified = true;
      }
      return isCmdf ? T_SYM : NIL;
    }

    case '3DROTATE':
    case 'ROTATE3D': {
      const ids = collectEntityIdsFromArgs(db, args, idx);
      let u = [0, 0, 1], basePt = [0, 0, 0];
      if (idx.i < args.length && args[idx.i]?.tag === 'STR') {
        const tok = normToken(args[idx.i++]);
        if (tok === 'X' || tok === 'XAXIS') u = [1, 0, 0];
        else if (tok === 'Y' || tok === 'YAXIS') u = [0, 1, 0];
        else u = [0, 0, 1];
        basePt = consumePointArg(db, args, idx) || [0, 0, 0];
      } else {
        basePt = consumePointArg(db, args, idx) || [0, 0, 0];
        const p2 = consumePointArg(db, args, idx);
        if (p2) {
          const dx = p2[0] - basePt[0], dy = p2[1] - basePt[1], dz = (p2[2] || 0) - (basePt[2] || 0);
          const len = Math.hypot(dx, dy, dz);
          if (len > 1e-12) u = [dx / len, dy / len, dz / len];
        }
      }
      const deg = (idx.i < args.length && isNum(args[idx.i])) ? args[idx.i++].value : Number(args[idx.i++]?.value || 0);
      const rad = (deg * Math.PI) / 180;
      const c = Math.cos(rad), s = Math.sin(rad), t = 1 - c;
      const [ux, uy, uz] = u;
      const [bx, by, bz] = [basePt[0], basePt[1], basePt[2] || 0];
      // Exact Rodrigues 3D rotation matrix around arbitrary unit axis u through basePt
      const r00 = t * ux * ux + c,      r01 = t * ux * uy - s * uz, r02 = t * ux * uz + s * uy;
      const r10 = t * ux * uy + s * uz, r11 = t * uy * uy + c,      r12 = t * uy * uz - s * ux;
      const r20 = t * ux * uz - s * uy, r21 = t * uy * uz + s * ux, r22 = t * uz * uz + c;
      const mat = [
        [r00, r01, r02, bx - (r00 * bx + r01 * by + r02 * bz)],
        [r10, r11, r12, by - (r10 * bx + r11 * by + r12 * bz)],
        [r20, r21, r22, bz - (r20 * bx + r21 * by + r22 * bz)],
        [0, 0, 0, 1]
      ];
      for (const id of ids) {
        const e = db.getEntityById(id);
        if (e && !e.deleted && !db.isLayerLocked(getDxfValue(e.dxf, 8))) db.transformEntityByMatrix(e, mat);
      }
      db.modified = true;
      return isCmdf ? T_SYM : NIL;
    }

    case 'MIRROR3D': {
      // AutoCAD MIRROR3D: <ss> "" (XY|YZ|ZX <pt> | 3points <p1> <p2> <p3>) [Delete source: Y/N]
      const ids = collectEntityIdsFromArgs(db, args, idx);
      let planePt = [0, 0, 0];
      let n = [0, 0, 1];
      if (idx.i < args.length && args[idx.i]?.tag === 'STR') {
        const tok = normToken(args[idx.i++]);
        if (tok === 'XY') { n = [0, 0, 1]; planePt = consumePointArg(db, args, idx) || [0, 0, 0]; }
        else if (tok === 'YZ') { n = [1, 0, 0]; planePt = consumePointArg(db, args, idx) || [0, 0, 0]; }
        else if (tok === 'ZX' || tok === 'XZ') { n = [0, 1, 0]; planePt = consumePointArg(db, args, idx) || [0, 0, 0]; }
        else {
          const p1 = consumePointArg(db, args, idx) || [0, 0, 0];
          const p2 = consumePointArg(db, args, idx) || [1, 0, 0];
          const p3 = consumePointArg(db, args, idx) || [0, 1, 0];
          planePt = p1;
          const a = vSub(p2, p1), b = vSub(p3, p1);
          const cr = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
          n = vNorm(cr);
        }
      } else {
        const p1 = consumePointArg(db, args, idx) || [0, 0, 0];
        const p2 = consumePointArg(db, args, idx) || [1, 0, 0];
        const p3 = consumePointArg(db, args, idx) || [0, 1, 0];
        planePt = p1;
        const a = vSub(p2, p1), b = vSub(p3, p1);
        const cr = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
        n = vNorm(cr);
      }
      let delSrc = false;
      if (idx.i < args.length && args[idx.i]?.tag === 'STR') {
        delSrc = normToken(args[idx.i++]).startsWith('Y');
      }
      const [nx, ny, nz] = n;
      const d = nx * planePt[0] + ny * planePt[1] + nz * (planePt[2] || 0);
      // Householder 3D reflection matrix across plane n . x = d
      const mat = [
        [1 - 2 * nx * nx, -2 * nx * ny, -2 * nx * nz, 2 * nx * d],
        [-2 * ny * nx, 1 - 2 * ny * ny, -2 * ny * nz, 2 * ny * d],
        [-2 * nz * nx, -2 * nz * ny, 1 - 2 * nz * nz, 2 * nz * d],
        [0, 0, 0, 1]
      ];
      for (const id of ids) {
        const e = db.getEntityById(id);
        if (!e || e.deleted) continue;
        if (delSrc) {
          if (db.isLayerLocked(getDxfValue(e.dxf, 8))) continue;
          db.transformEntityByMatrix(e, mat);
        } else {
          const cp = db.cloneEntity(id);
          if (cp) db.transformEntityByMatrix(cp, mat);
        }
      }
      db.modified = true;
      return isCmdf ? T_SYM : NIL;
    }

    case 'REDO':
    case 'MREDO': {
      let cnt = 1;
      if (cmdName === 'MREDO' && idx.i < args.length) {
        const a = args[idx.i++];
        const t = normToken(a);
        if (t === 'A' || t === 'ALL') cnt = (db.redoHistory || []).length;
        else if (isNum(a)) cnt = Math.max(1, Math.trunc(a.value));
        else if (/^\d+$/.test(t)) cnt = Math.max(1, parseInt(t, 10));
      }
      for (let k = 0; k < cnt; k++) {
        if (db.redoHistory && db.redoHistory.length > 0) {
          const snap = db.redoHistory.pop();
          db.undoHistory.push(db.takeSnapshot());
          db.restoreSnapshot(snap);
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'CONVERTPOLY': {
      const mode = normToken(args[idx.i++]);
      const ids = collectEntityIdsFromArgs(db, args, idx);
      for (const id of ids) {
        const e = db.getEntityById(id);
        if (!e || e.deleted || db.isLayerLocked(getDxfValue(e.dxf, 8))) continue;
        const t = getDxfValue(e.dxf, 0);
        const lay = getDxfValue(e.dxf, 8) || '0';
        const extras = e.dxf.filter(([c]) => [6, 48, 62, 370, 420, 430, 39, 410, 67].includes(c));
        if ((mode === 'L' || mode === 'LIGHT') && t === 'POLYLINE' && (((getDxfValue(e.dxf, 70) || 0) & (8 | 16 | 64)) === 0)) {
          const verts = [];
          for (const sid of (e.subentities || [])) {
            const s = db.getEntityById(sid);
            if (s && !s.deleted && getDxfValue(s.dxf, 0) === 'VERTEX') {
              const p = getDxfValue(s.dxf, 10) || [0, 0, 0];
              verts.push({ x: p[0], y: p[1], bulge: getDxfValue(s.dxf, 42) || 0, sw: getDxfValue(s.dxf, 40) || 0, ew: getDxfValue(s.dxf, 41) || 0 });
            }
          }
          if (verts.length >= 2) {
            const closed = ((getDxfValue(e.dxf, 70) || 0) & 1) === 1;
            const elev = (getDxfValue(e.dxf, 10) || [0, 0, 0])[2] || 0;
            const cw = getDxfValue(e.dxf, 40) || 0;
            const pairs = [[0, 'LWPOLYLINE'], [8, lay], ...extras, [70, closed ? 1 : 0], [90, verts.length]];
            if (Math.abs(elev) > 1e-9) pairs.push([38, elev]);
            if (cw > 0) pairs.push([43, cw]);
            for (const v of verts) {
              pairs.push([10, [v.x, v.y]]);
              if (v.sw > 0) pairs.push([40, v.sw]);
              if (v.ew > 0) pairs.push([41, v.ew]);
              if (Math.abs(v.bulge) > 1e-9) pairs.push([42, v.bulge]);
            }
            // AutoCAD CONVERTPOLY converts in-place, preserving handle and ENAME
            for (const sid of (e.subentities || [])) {
              const s = db.getEntityById(sid);
              if (s) s.deleted = true;
            }
            e.subentities = undefined;
            e.dxf = [[0, 'LWPOLYLINE'], [5, e.handle], ...pairs.slice(1)];
            db.modified = true;
          }
        } else if ((mode === 'H' || mode === 'HEAVY') && t === 'LWPOLYLINE') {
          const { verts, closed, elevation } = extractLwPolyVerts(e.dxf);
          const cw = getDxfValue(e.dxf, 43) || 0;
          if (verts.length >= 2) {
            const pHeader = [[0, 'POLYLINE'], [5, e.handle], [8, lay], ...extras, [66, 1], [70, closed ? 1 : 0], [10, [0, 0, elevation || 0]]];
            if (cw > 0) pHeader.push([40, cw], [41, cw]);
            e.dxf = pHeader;
            e.subentities = [];
            for (const v of verts) {
              const vp = [[0, 'VERTEX'], [8, lay], [70, 0], [10, [v.x, v.y, elevation || 0]]];
              if (v.startWidth > 0) vp.push([40, v.startWidth]);
              if (v.endWidth > 0) vp.push([41, v.endWidth]);
              if (Math.abs(v.bulge) > 1e-9) vp.push([42, v.bulge]);
              const ve = db.addEntity(vp, { parentId: e.id, space: e.space });
              e.subentities.push(ve.id);
            }
            const sq = db.addEntity([[0, 'SEQEND'], [8, lay]], { parentId: e.id, space: e.space });
            e.subentities.push(sq.id);
            db.modified = true;
          }
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'DIMDISASSOCIATE': {
      const ids = collectEntityIdsFromArgs(db, args, idx);
      for (const id of ids) {
        const e = db.getEntityById(id);
        if (e && !e.deleted && getDxfValue(e.dxf, 0) === 'DIMENSION' && !db.isLayerLocked(getDxfValue(e.dxf, 8))) {
          e.dimAssoc = false;
          db.modified = true;
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'DIMBREAK': {
      let remove = false;
      if (idx.i < args.length && args[idx.i]?.tag === 'STR' && normToken(args[idx.i]) === 'M') idx.i++;
      const ids = collectEntityIdsFromArgs(db, args, idx);
      while (idx.i < args.length && !isEmptyStr(args[idx.i])) {
        const tok = normToken(args[idx.i++]);
        if (tok === 'R' || tok === 'REMOVE') remove = true;
      }
      for (const id of ids) {
        const e = db.getEntityById(id);
        if (e && !e.deleted && getDxfValue(e.dxf, 0) === 'DIMENSION' && !db.isLayerLocked(getDxfValue(e.dxf, 8))) {
          e.dimBroken = !remove;
          db.modified = true;
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'UCSICON': {
      while (idx.i < args.length && !isEmptyStr(args[idx.i])) {
        const tok = normToken(args[idx.i++]);
        const cur = Number(db.getSysvar('UCSICON') ?? 3);
        if (tok === 'ON') db.setSysvar('UCSICON', cur | 1);
        else if (tok === 'OFF') db.setSysvar('UCSICON', cur & ~1);
        else if (tok === 'OR' || tok === 'ORIGIN') db.setSysvar('UCSICON', cur | 2);
        else if (tok === 'N' || tok === 'NOORIGIN') db.setSysvar('UCSICON', cur & ~2);
      }
      return isCmdf ? T_SYM : NIL;
    }

    case '-DXFOUT':
    case 'EXPORT':
    case '-EXPORT': {
      const pathArg = args[idx.i++];
      const rawPath = (pathArg && pathArg.tag === 'STR' && pathArg.value.trim()) ? pathArg.value.trim() : '';
      if (!rawPath) return isCmdf ? T_SYM : NIL;
      const extM = rawPath.match(/\.([a-z0-9]+)$/i);
      const ext = extM ? extM[1].toLowerCase() : '';
      if (ext !== 'dwg' && ext !== 'dxf') {
        throw new UnsupportedError(`COMMAND:${cmdName}`, `EXPORT to ".${ext || 'unknown'}" binary format is not implemented in emulator (only .dwg and .dxf are modeled)`);
      }
      let targetDb = db;
      const selIds = collectEntityIdsFromArgs(db, args, idx);
      if (selIds.length > 0) {
        const baseName = rawPath.replace(/^.*[\\/]/, '');
        const pref = rawPath.slice(0, rawPath.length - baseName.length);
        const subDb = new db.constructor({ name: baseName, prefix: pref, titled: true, clockMs: session.clockMs });
        for (const id of selIds) {
          const e = db.getEntityById(id);
          if (e && !e.deleted) subDb.addEntity(cloneDxfPairs(e.dxf), { space: 'Model' });
        }
        targetDb = subDb;
      }
      if (ext === 'dwg') session.vfs.writeBytes(rawPath, exportDwg(targetDb, { version: 'AC1015' }));
      else session.vfs.writeFile(rawPath, exportDxf(targetDb));
      return isCmdf ? T_SYM : NIL;
    }

    case 'DXFOUT': {
      const outArg = args[idx.i++];
      const outPathRaw = (outArg && outArg.tag === 'STR' && outArg.value.trim()) ? outArg.value.trim() : 'C:\\SDS_VFS\\WORK\\export.dxf';
      const outPath = /\.[a-z0-9]+$/i.test(outPathRaw) ? outPathRaw : outPathRaw + '.dxf';
      let targetDb = db;
      while (idx.i < args.length && !isEmptyStr(args[idx.i])) {
        const tok = normToken(args[idx.i]);
        if (tok === 'O' || tok === 'OBJECTS') {
          idx.i++;
          const selIds = collectEntityIdsFromArgs(db, args, idx);
          const baseName = outPath.replace(/^.*[\\/]/, '');
          const pref = outPath.slice(0, outPath.length - baseName.length);
          const subDb = new db.constructor({ name: baseName, prefix: pref, titled: true, clockMs: session.clockMs });
          for (const sv of ['INSBASE', 'LIMMIN', 'LIMMAX', 'INSUNITS', 'LUNITS', 'LUPREC', 'DIMSCALE', 'LTSCALE', 'MEASUREMENT']) {
            const v = db.getSysvar(sv);
            if (v !== undefined) subDb.setSysvar(sv, Array.isArray(v) ? [...v] : v);
          }
          for (const id of selIds) {
            const e = db.getEntityById(id);
            if (!e || e.deleted) continue;
            deepCopyEntityAcrossDbs(db, e, subDb, { space: e.space });
          }
          targetDb = subDb;
        } else if (tok === 'V' || tok === 'VERSION') {
          idx.i++;
          if (idx.i < args.length && !isEmptyStr(args[idx.i])) idx.i++;
        } else if (tok === 'B' || tok === 'BINARY') {
          idx.i++;
        } else {
          // Optional decimal places of accuracy (0-16)
          idx.i++;
        }
      }
      session.vfs.writeFile(outPath, exportDxf(targetDb));
      return isCmdf ? T_SYM : NIL;
    }

    case '-DXFIN':
    case 'DXFIN': {
      const inArg = args[idx.i++];
      const inPathRaw = (inArg && inArg.tag === 'STR' && inArg.value.trim()) ? inArg.value.trim() : '';
      if (!inPathRaw) return NIL;
      const candidates = [inPathRaw, /\.[a-z0-9]+$/i.test(inPathRaw) ? '' : inPathRaw + '.dxf'].filter(Boolean);
      let resolved = null;
      for (const cand of candidates) {
        if (session.vfs.exists(cand)) { resolved = session.vfs.normalize(cand); break; }
        const f = session.vfs.findFile(cand);
        if (f) { resolved = f; break; }
      }
      if (!resolved) {
        session.print(`Cannot find DXF file: ${inPathRaw}\n`);
        return NIL;
      }
      const dxfText = session.vfs.readFile(resolved) || '';
      const baseName = resolved.replace(/^.*[\\/]/, '');
      const pref = resolved.slice(0, resolved.length - baseName.length);
      const srcDb = importDxf(dxfText, { name: baseName, prefix: pref, titled: true, clockMs: session.clockMs });
      const wasEmpty = db.getTopLevelEntities().length === 0;
      if (wasEmpty) {
        for (const sv of ['INSBASE', 'LIMMIN', 'LIMMAX', 'INSUNITS', 'LUNITS', 'LUPREC']) {
          const v = srcDb.getSysvar(sv);
          if (v !== undefined) db.setSysvar(sv, Array.isArray(v) ? [...v] : v);
        }
      }
      for (const l of srcDb.tables.LAYER.values()) {
        if (!db.tables.LAYER.has(l.name.toUpperCase())) {
          db.ensureLayer(l.name, {
            flags: getDxfValue(l.dxf, 70) || 0,
            color: getDxfValue(l.dxf, 62) ?? 7,
            linetype: getDxfValue(l.dxf, 6) || 'Continuous',
            plottable: getDxfValue(l.dxf, 290) ?? 1,
            lineweight: getDxfValue(l.dxf, 370) ?? -3
          });
        }
      }
      for (const b of srcDb.tables.BLOCK.values()) {
        if (!b.isLayout && !db.tables.BLOCK.has(b.name.toUpperCase())) {
          deepCopyBlockAcrossDbs(srcDb, b, db, false);
        }
      }
      for (const e of srcDb.getTopLevelEntities()) {
        deepCopyEntityAcrossDbs(srcDb, e, db, { space: e.space });
      }
      db.modified = true;
      return isCmdf ? T_SYM : NIL;
    }

    case '-BASE':
    case 'BASE': {
      if (idx.i < args.length && !isEmptyStr(args[idx.i])) {
        const ptWcs = consumePointArg(db, args, idx);
        if (ptWcs) {
          const ptUcs = wcsToUcs(ptWcs, db.getUcs(), false);
          db.setSysvar('INSBASE', [ptUcs[0] || 0, ptUcs[1] || 0, ptUcs[2] || 0]);
          db.modified = true;
        }
      } else {
        const cur = db.getSysvar('INSBASE') || [0, 0, 0];
        session.print(`Enter base point <${cur[0]},${cur[1]},${cur[2] || 0}>:\n`);
      }
      return isCmdf ? T_SYM : NIL;
    }

    case '-RECOVER':
    case 'RECOVER': {
      const fArg = args[idx.i++];
      const fpath = (fArg && fArg.tag === 'STR' && fArg.value.trim()) ? fArg.value.trim() : '';
      if (!fpath) return NIL;
      const candidates = [fpath, /\.[a-z0-9]+$/i.test(fpath) ? '' : fpath + '.dwg', /\.[a-z0-9]+$/i.test(fpath) ? '' : fpath + '.dxf'].filter(Boolean);
      let resolved = null;
      for (const cand of candidates) {
        if (session.vfs.exists(cand)) { resolved = session.vfs.normalize(cand); break; }
        const f = session.vfs.findFile(cand);
        if (f) { resolved = f; break; }
      }
      if (!resolved) {
        session.print(`Unable to locate drawing file for recovery: ${fpath}\n`);
        return NIL;
      }
      const rawBytes = session.vfs.readBytes(resolved);
      const baseName = resolved.replace(/^.*[\\/]/, '');
      const pref = resolved.slice(0, resolved.length - baseName.length);
      const recDb = importDrawing(rawBytes, { name: baseName, prefix: pref, titled: true, clockMs: session.clockMs });
      // Ensure every entity layer exists in recovered table
      for (const e of recDb.entities) {
        if (e.deleted) continue;
        const lyr = getDxfValue(e.dxf, 8);
        if (lyr && !recDb.tables.LAYER.has(lyr.toUpperCase())) recDb.ensureLayer(lyr);
      }
      recDb.modified = false;
      const total = recDb.entities.filter(e => !e.deleted).length;
      session.documents.push(recDb);
      session.activeDocIndex = session.documents.length - 1;
      session.db = recDb;
      session.print(`Opening an AutoCAD 2000 format file.\nAuditing Header\nAuditing Tables\nAuditing Entities Pass 1\nPass 1 ${total} objects audited\nTotal errors found 0 fixed 0\n`);
      return isCmdf ? T_SYM : NIL;
    }

    case 'AIOBJECTSCALEADD': {
      const ids = collectEntityIdsFromArgs(db, args, idx);
      const scaleName = (idx.i < args.length && args[idx.i]?.tag === 'STR' && args[idx.i].value) ? args[idx.i++].value : (db.getSysvar('CANNOSCALE') || '1:1');
      for (const id of ids) {
        const e = db.getEntityById(id);
        if (e && !e.deleted && !db.isLayerLocked(getDxfValue(e.dxf, 8))) {
          e.annoScales ||= [];
          if (!e.annoScales.includes(scaleName)) e.annoScales.push(scaleName);
          db.modified = true;
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'PAGESETUP':
    case '-PAGESETUP': {
      let setupName = '';
      while (idx.i < args.length && !isEmptyStr(args[idx.i])) {
        const a = args[idx.i++];
        if (a?.tag === 'STR' && a.value && !setupName) setupName = a.value;
      }
      if (setupName && db.plotConfigurations?.has(setupName.toUpperCase())) {
        const src = db.plotConfigurations.get(setupName.toUpperCase());
        const ctab = db.getSysvar('CTAB') || 'Model';
        const lay = [...db.layouts.values()].find(l => l.name.toUpperCase() === ctab.toUpperCase());
        if (lay) {
          for (const k of ['configName', 'canonicalMediaName', 'styleSheet', 'paperUnits', 'plotRotation', 'plotType', 'centerPlot', 'standardScale', 'useStandardScale', 'plotWithPlotStyles', 'plotWithLineweights']) {
            if (src[k] !== undefined) lay[k] = src[k];
          }
          db.modified = true;
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case '-PSETUPIN':
    case 'PSETUPIN': {
      const fArg = args[idx.i++];
      const srcPath = fArg && fArg.tag === 'STR' ? fArg.value : '';
      const setupNames = [];
      while (idx.i < args.length && !isEmptyStr(args[idx.i])) {
        const a = args[idx.i++];
        if (a && a.tag === 'STR' && a.value) setupNames.push(a.value);
      }
      const targetNames = setupNames.length ? setupNames : ['*'];
      db.plotConfigurations ||= new Map();
      // If template exists in VFS, import its layouts/plot setups; otherwise register requested setup names
      const resolved = srcPath ? (session.vfs.exists(srcPath) ? session.vfs.normalize(srcPath) : session.vfs.findFile(srcPath)) : null;
      if (resolved) {
        try {
          const srcDb = importDrawing(session.vfs.readBytes(resolved), { name: resolved.split(/[\\/]/).pop() });
          for (const [k, pc] of (srcDb.plotConfigurations || new Map()).entries()) {
            if (targetNames.some(p => wcmatch(k.toUpperCase(), p.toUpperCase()))) {
              db.plotConfigurations.set(k, { ...pc });
            }
          }
        } catch {}
      }
      for (const nm of targetNames) {
        if (nm !== '*' && !/[*?]/.test(nm) && !db.plotConfigurations.has(nm.toUpperCase())) {
          db.plotConfigurations.set(nm.toUpperCase(), { name: nm, configName: 'DWG To PDF.pc3', canonicalMediaName: 'ANSI_D', styleSheet: 'monochrome.ctb', modelType: false });
        }
      }
      db.modified = true;
      return isCmdf ? T_SYM : NIL;
    }

    case 'LTS':
    case 'LTSCALE': {
      const v = args[idx.i++];
      if (isNum(v) && v.value > 0) db.setSysvar('LTSCALE', v.value);
      else if (v && v.tag === 'STR' && Number.isFinite(Number(v.value)) && Number(v.value) > 0) db.setSysvar('LTSCALE', Number(v.value));
      return isCmdf ? T_SYM : NIL;
    }

    case 'CLOSE': {
      if (session.documents.length > 1 && session.activeDocIndex > 0) {
        session.documents.splice(session.activeDocIndex, 1);
        session.activeDocIndex = Math.max(0, session.activeDocIndex - 1);
        session.db = session.documents[session.activeDocIndex];
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'CLOSEALL': {
      if (session.documents.length > 1) {
        session.documents.splice(1);
        session.activeDocIndex = 0;
        session.db = session.documents[0];
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'NEW':
    case 'QNEW': {
      const tplArg = args[idx.i++];
      const tplPath = (tplArg?.tag === 'STR' && tplArg.value.trim()) ? tplArg.value.trim() : null;
      let newDb = null;
      if (tplPath) {
        const resPath = session.vfs.exists(tplPath) ? session.vfs.normalize(tplPath) : session.vfs.findFile(tplPath);
        if (resPath) {
          try {
            newDb = importDrawing(session.vfs.readBytes(resPath), { name: `Drawing${session.documents.length + 1}.dwg`, clockMs: session.clockMs });
          } catch {}
        }
      }
      if (!newDb) {
        newDb = new db.constructor({ name: `Drawing${session.documents.length + 1}.dwg`, titled: false, clockMs: session.clockMs });
      }
      const newIdx = session.addDocument(newDb);
      session.activeDocIndex = newIdx;
      session.db = newDb;
      return isCmdf ? T_SYM : NIL;
    }

    case 'CAL': {
      const exprArg = args[idx.i++];
      const raw = (exprArg?.tag === 'STR') ? exprArg.value.trim() : '';
      if (!raw) return isCmdf ? T_SYM : NIL;
      // Safe pure arithmetic & AutoCAD CAL geometry expression parser (zero eval/Function!)
      const val = evalCalExpr(raw);
      if (val !== null) {
        session.lastCalResult = val;
        if (Array.isArray(val)) {
          session.print(`\n(${val.map(n => Number(n).toFixed(4)).join(' ')})`);
        } else {
          session.print(`\n${val}`);
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'UNDEFINE': {
      const target = args[idx.i++];
      if (target?.tag === 'STR' && target.value.trim()) {
        session.undefinedCommands ||= new Set();
        session.undefinedCommands.add(normToken(target));
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'REDEFINE': {
      const target = args[idx.i++];
      if (target?.tag === 'STR' && target.value.trim()) {
        session.undefinedCommands?.delete(normToken(target));
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'QDIM': {
      const ids = collectEntityIdsFromArgs(db, args, idx);
      let mode = 'C';
      while (idx.i < args.length && args[idx.i]?.tag === 'STR' && !isEmptyStr(args[idx.i]) && !args[idx.i].value.includes(',')) {
        const tok = normToken(args[idx.i++]);
        if (tok === 'C' || tok === 'CONTINUOUS') mode = 'C';
        else if (tok === 'B' || tok === 'BASELINE') mode = 'B';
        else if (tok === 'S' || tok === 'STAGGERED') mode = 'S';
        else if (tok === 'O' || tok === 'ORDINATE') mode = 'O';
        else if (tok === 'R' || tok === 'RADIUS') mode = 'R';
        else if (tok === 'D' || tok === 'DIAMETER') mode = 'D';
      }
      const locPt = consumePointArg(db, args, idx) || [0, -5, 0];
      const lay = db.getSysvar('CLAYER') || '0';
      const dli = Number(db.getSysvar('DIMDLI') ?? 0.38) * (Number(db.getSysvar('DIMSCALE') ?? 1) || 1);
      if (mode === 'R' || mode === 'D') {
        for (const id of ids) {
          const e = db.getEntityById(id);
          if (!e || e.deleted) continue;
          const et = getDxfValue(e.dxf, 0);
          if (et !== 'CIRCLE' && et !== 'ARC') continue;
          const cen = getDxfValue(e.dxf, 10) || [0, 0, 0];
          const rad = getDxfValue(e.dxf, 40) || 1.0;
          const p15 = [cen[0] + rad, cen[1], cen[2] || 0];
          const p10 = mode === 'D' ? [cen[0] - rad, cen[1], cen[2] || 0] : cen;
          db.addEntity([[0, 'DIMENSION'], [8, lay], [70, mode === 'D' ? 3 : 4], [10, p10], [15, p15], [42, mode === 'D' ? 2 * rad : rad], [1, '']]);
        }
      } else {
        const pts = [];
        for (const id of ids) {
          const e = db.getEntityById(id);
          if (!e || e.deleted) continue;
          const et = getDxfValue(e.dxf, 0);
          if (et === 'LINE') {
            pts.push(getDxfValue(e.dxf, 10), getDxfValue(e.dxf, 11));
          } else if (et === 'LWPOLYLINE') {
            for (const v of extractLwPolyVerts(e.dxf).verts) pts.push([v.x, v.y, 0]);
          } else if (et === 'POINT' || et === 'CIRCLE' || et === 'INSERT') {
            pts.push(getDxfValue(e.dxf, 10));
          }
        }
        const valid = pts.filter(Boolean);
        const xs = valid.map(p => p[0]), ys = valid.map(p => p[1]);
        const minX = Math.min(...xs), maxX = Math.max(...xs);
        const minY = Math.min(...ys), maxY = Math.max(...ys);
        const isVert = valid.length > 0 && (locPt[0] < minX - 1e-6 || locPt[0] > maxX + 1e-6) && locPt[1] >= minY && locPt[1] <= maxY;
        const axis = isVert ? 1 : 0;
        const sorted = [...valid].sort((a, b) => a[axis] - b[axis]);
        const uniq = [];
        for (const p of sorted) {
          if (uniq.length === 0 || Math.abs(p[axis] - uniq[uniq.length - 1][axis]) > 1e-5) uniq.push(p);
        }
        if (mode === 'O') {
          for (const p of uniq) {
            const leaderEnd = isVert ? [locPt[0], p[1], 0] : [p[0], locPt[1], 0];
            db.addEntity([[0, 'DIMENSION'], [8, lay], [70, isVert ? 38 : 102], [13, p], [14, leaderEnd], [10, [0, 0, 0]], [11, [...leaderEnd]], [42, Math.abs(p[axis])], [1, '']]);
          }
        } else if (uniq.length >= 2) {
          const rot = isVert ? Math.PI / 2 : 0;
          const stepSign = isVert ? (locPt[0] >= maxX ? 1 : -1) : (locPt[1] >= maxY ? 1 : -1);
          for (let k = 0; k < uniq.length - 1; k++) {
            const pA = mode === 'B' ? uniq[0] : uniq[k];
            const pB = uniq[k + 1];
            const off = mode === 'B' ? k * dli * stepSign : 0;
            const dimPt = isVert ? [locPt[0] + off, pB[1], 0] : [pB[0], locPt[1] + off, 0];
            const midPt = isVert ? [dimPt[0], (pA[1] + pB[1]) / 2, 0] : [(pA[0] + pB[0]) / 2, dimPt[1], 0];
            db.addEntity([[0, 'DIMENSION'], [8, lay], [70, 32], [50, rot], [13, pA], [14, pB], [10, dimPt], [11, midPt], [42, Math.abs(pB[axis] - pA[axis])], [1, '']]);
          }
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'DIMSPACE': {
      const baseArg = args[idx.i++];
      const baseId = baseArg?.tag === 'ENAME' ? baseArg.id : (baseArg?.tag === 'CONS' && baseArg.car?.tag === 'ENAME' ? baseArg.car.id : null);
      const baseEnt = baseId ? db.getEntityById(baseId) : null;
      const ids = collectEntityIdsFromArgs(db, args, idx);
      let gap = 2 * Number(db.getSysvar('DIMTXT') ?? 0.18) * (Number(db.getSysvar('DIMSCALE') ?? 1) || 1);
      if (idx.i < args.length) {
        const gArg = args[idx.i++];
        if (isNum(gArg)) gap = gArg.value;
        else if (gArg?.tag === 'STR' && gArg.value !== '' && normToken(gArg) !== 'A' && normToken(gArg) !== 'AUTO' && Number.isFinite(Number(gArg.value))) {
          gap = Number(gArg.value);
        }
      }
      if (baseEnt && !baseEnt.deleted && getDxfValue(baseEnt.dxf, 0) === 'DIMENSION') {
        const b10 = getDxfValue(baseEnt.dxf, 10) || [0, 0, 0];
        const bRot = getDxfValue(baseEnt.dxf, 50) || 0;
        const nx = -Math.sin(bRot), ny = Math.cos(bRot);
        const targetDims = ids.map(id => db.getEntityById(id)).filter(e => e && !e.deleted && e.id !== baseEnt.id && getDxfValue(e.dxf, 0) === 'DIMENSION' && !db.isLayerLocked(getDxfValue(e.dxf, 8)));
        // Sort by current signed perpendicular offset from base dimension
        targetDims.sort((a, b) => {
          const pa = getDxfValue(a.dxf, 10) || [0, 0, 0];
          const pb = getDxfValue(b.dxf, 10) || [0, 0, 0];
          return Math.abs((pa[0] - b10[0]) * nx + (pa[1] - b10[1]) * ny) - Math.abs((pb[0] - b10[0]) * nx + (pb[1] - b10[1]) * ny);
        });
        for (let k = 0; k < targetDims.length; k++) {
          const d = targetDims[k];
          const p10 = getDxfValue(d.dxf, 10) || [0, 0, 0];
          const curDot = (p10[0] - b10[0]) * nx + (p10[1] - b10[1]) * ny;
          const sign = curDot < -1e-9 ? -1 : 1;
          const desired = gap === 0 ? 0 : (k + 1) * gap * sign;
          const delta = desired - curDot;
          setDxfPair(d.dxf, 10, [p10[0] + nx * delta, p10[1] + ny * delta, p10[2] || 0]);
        }
        db.modified = true;
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'MOCORO': {
      const ids = collectEntityIdsFromArgs(db, args, idx);
      let bp = consumePointArg(db, args, idx) || [0, 0, 0];
      while (idx.i < args.length && !isEmptyStr(args[idx.i])) {
        const tok = args[idx.i]?.tag === 'STR' ? normToken(args[idx.i++]) : '';
        if (!tok || tok === 'X' || tok === 'EXIT') break;
        if (tok === 'M' || tok === 'MOVE') {
          const tp = consumePointArg(db, args, idx);
          if (tp) {
            const dx = tp[0] - bp[0], dy = tp[1] - bp[1], dz = (tp[2] || 0) - (bp[2] || 0);
            const mMat = [[1, 0, 0, dx], [0, 1, 0, dy], [0, 0, 1, dz], [0, 0, 0, 1]];
            for (const id of ids) {
              const e = db.getEntityById(id);
              if (e && !e.deleted && !db.isLayerLocked(getDxfValue(e.dxf, 8))) db.transformEntityByMatrix(e, mMat);
            }
            bp = tp;
          }
        } else if (tok === 'C' || tok === 'COPY') {
          while (idx.i < args.length && !isEmptyStr(args[idx.i])) {
            const tp = consumePointArg(db, args, idx);
            if (!tp) break;
            const dx = tp[0] - bp[0], dy = tp[1] - bp[1], dz = (tp[2] || 0) - (bp[2] || 0);
            for (const id of ids) db.cloneEntity(id, { dx, dy, dz });
          }
          if (idx.i < args.length && isEmptyStr(args[idx.i])) idx.i++;
        } else if (tok === 'R' || tok === 'ROTATE') {
          const angArg = args[idx.i++];
          const deg = isNum(angArg) ? angArg.value : (angArg?.tag === 'STR' ? parseFloat(angArg.value) : 0);
          if (Number.isFinite(deg)) {
            const rad = (deg * Math.PI) / 180;
            for (const id of ids) {
              const e = db.getEntityById(id);
              if (e && !e.deleted && !db.isLayerLocked(getDxfValue(e.dxf, 8))) transformEntityRotate(db, e, bp, rad);
            }
          }
        } else if (tok === 'S' || tok === 'SCALE') {
          const scArg = args[idx.i++];
          const fac = isNum(scArg) ? scArg.value : (scArg?.tag === 'STR' ? parseFloat(scArg.value) : 1);
          if (Number.isFinite(fac) && fac > 0) {
            for (const id of ids) {
              const e = db.getEntityById(id);
              if (e && !e.deleted && !db.isLayerLocked(getDxfValue(e.dxf, 8))) transformEntityScale(db, e, bp, fac);
            }
          }
        } else if (tok === 'B' || tok === 'BASE') {
          const np = consumePointArg(db, args, idx);
          if (np) bp = np;
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'ATTOUT': {
      const fileArg = args[idx.i++];
      const outPath = fileArg?.tag === 'STR' && fileArg.value ? fileArg.value : 'C:\\SDS_VFS\\WORK\\attout.txt';
      let ids = collectEntityIdsFromArgs(db, args, idx);
      if (ids.length === 0) ids = db.getTopLevelEntities().map(e => e.id);
      const rows = [];
      const tagSet = [];
      for (const id of ids) {
        const ins = db.getEntityById(id);
        if (!ins || ins.deleted || getDxfValue(ins.dxf, 0) !== 'INSERT' || !ins.subentities?.length) continue;
        const vals = new Map();
        for (const sid of ins.subentities) {
          const sub = db.getEntityById(sid);
          if (!sub || sub.deleted || getDxfValue(sub.dxf, 0) !== 'ATTRIB') continue;
          const tag = String(getDxfValue(sub.dxf, 2) || '').toUpperCase();
          if (tag && !tagSet.includes(tag)) tagSet.push(tag);
          vals.set(tag, String(getDxfValue(sub.dxf, 1) || ''));
        }
        if (vals.size > 0) rows.push({ handle: ins.handle, blk: getDxfValue(ins.dxf, 2) || '', vals });
      }
      const lines = [['HANDLE', 'BLOCKNAME', ...tagSet].join('\t')];
      for (const r of rows) {
        lines.push([`'${r.handle}`, r.blk, ...tagSet.map(t => r.vals.has(t) ? r.vals.get(t) : '<>')].join('\t'));
      }
      session.vfs.writeFile(outPath, lines.join('\r\n') + '\r\n');
      return isCmdf ? T_SYM : NIL;
    }

    case 'ATTIN': {
      const fileArg = args[idx.i++];
      const inPath = fileArg?.tag === 'STR' && fileArg.value ? fileArg.value : '';
      const raw = inPath ? session.vfs.readFile(inPath) : null;
      if (typeof raw === 'string') {
        const lines = raw.split(/\r?\n/).filter(l => l.trim().length > 0);
        if (lines.length >= 2) {
          const headers = lines[0].split('\t').map(h => h.trim().toUpperCase());
          for (let li = 1; li < lines.length; li++) {
            const cols = lines[li].split('\t');
            const handle = (cols[0] || '').trim().replace(/^'/, '').toUpperCase();
            const ins = db.getEntityByHandle(handle);
            if (!ins || ins.deleted || getDxfValue(ins.dxf, 0) !== 'INSERT' || !ins.subentities?.length) continue;
            if (db.isLayerLocked(getDxfValue(ins.dxf, 8))) continue;
            for (let ci = 2; ci < headers.length && ci < cols.length; ci++) {
              const tag = headers[ci];
              const newVal = cols[ci];
              if (newVal === '<>') continue;
              for (const sid of ins.subentities) {
                const sub = db.getEntityById(sid);
                if (!sub || sub.deleted || getDxfValue(sub.dxf, 0) !== 'ATTRIB') continue;
                if (String(getDxfValue(sub.dxf, 2) || '').toUpperCase() === tag) {
                  setDxfPair(sub.dxf, 1, newVal);
                  db.modified = true;
                }
              }
            }
          }
        }
      }
      return isCmdf ? T_SYM : NIL;
    }

    case 'VIEWRES': {
      const fzArg = args[idx.i++];
      const pctArg = args[idx.i++];
      const fastZoom = !(fzArg?.tag === 'STR' && /^N/i.test(normToken(fzArg)));
      const rawPct = isNum(pctArg) ? pctArg.value : (pctArg?.tag === 'STR' && Number.isFinite(Number(pctArg.value)) ? Number(pctArg.value) : 1000);
      const percent = Math.max(1, Math.min(20000, Math.trunc(rawPct)));
      db.viewres = { fastZoom, percent };
      return isCmdf ? T_SYM : NIL;
    }

    default: {
      // Per AutoCAD CLI behavior: typing any known system variable name at the command prompt
      // (e.g. (command "EXPERT" 5), (command "FILLETRAD" 2.5)) invokes its transparent setter!
      const cleanName = cmdName.replace(/^-/, '');
      if (db.sysvars.has(cleanName)) {
        const valArg = args[idx.i++];
        const valWasEmpty = valArg === undefined || isNil(valArg) || isEmptyStr(valArg);
        if (!valWasEmpty) {
          let jsVal;
          if (valArg.tag === 'INT' || valArg.tag === 'REAL') jsVal = valArg.value;
          else if (valArg.tag === 'STR') {
            const cur = db.getSysvar(cleanName);
            const rawStr = valArg.value.trim();
            if (typeof cur === 'number' && rawStr !== '') {
              const fracM = rawStr.match(/^([+-]?\d+(?:\.\d+)?)\s*\/\s*([+-]?\d+(?:\.\d+)?)$/);
              if (fracM && Number(fracM[2]) !== 0) {
                jsVal = Number(fracM[1]) / Number(fracM[2]);
              } else if (Number.isFinite(Number(rawStr))) {
                jsVal = Number(rawStr);
              } else {
                jsVal = valArg.value;
              }
            } else {
              jsVal = valArg.value;
            }
          } else if (valArg.tag === 'CONS') jsVal = pointToJs(valArg);
          if (jsVal !== undefined) db.setSysvar(cleanName, jsVal);
        }
        if (idx.i < args.length && args[idx.i]?.tag === 'STR' && !isEmptyStr(args[idx.i])) {
          const nextRaw = args[idx.i].value.trim();
          const nextClean = nextRaw.replace(/^['._-]+/, '').toUpperCase();
          const nextIsWord = nextRaw.length > 0 && !/\s/.test(nextRaw) && !/^[+-]?\d+(\.\d+)?$/.test(nextRaw);
          if (!valWasEmpty || (nextIsWord && db.sysvars.has(nextClean))) {
            return executeNativeCommand(session, args.slice(idx.i), isCmdf);
          }
        }
        return isCmdf ? T_SYM : NIL;
      }
      const vlaxFn = session.vlaxCmds?.get(cleanName);
      if (vlaxFn) {
        await session.evaluator.applyFn(vlaxFn, [], cleanName);
        return isCmdf ? T_SYM : NIL;
      }
      throw new UnsupportedError(`COMMAND:${cmdName}`, `AutoCAD native command "${cmdName}" is not implemented in emulator`);
    }
  }
}

export function evalCalExpr(src) {
  const toks = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (/[0-9.]/.test(ch)) {
      let s = '';
      while (i < src.length && /[0-9.eE]/.test(src[i])) {
        s += src[i++];
        if ((s.endsWith('e') || s.endsWith('E')) && (src[i] === '+' || src[i] === '-')) s += src[i++];
      }
      toks.push({ t: 'NUM', v: Number(s) });
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let s = '';
      while (i < src.length && /[a-zA-Z0-9_]/.test(src[i])) s += src[i++];
      toks.push({ t: 'ID', v: s.toLowerCase() });
      continue;
    }
    if ('+-*/^()[],'.includes(ch)) { toks.push({ t: ch, v: ch }); i++; continue; }
    return null;
  }
  let p = 0;
  const peek = () => toks[p];
  const next = () => toks[p++];
  const addV = (a, b, sign) => {
    if (Array.isArray(a) && Array.isArray(b)) return [a[0] + sign * b[0], a[1] + sign * b[1], (a[2] || 0) + sign * (b[2] || 0)];
    return Number(a) + sign * Number(b);
  };
  const mulV = (a, b) => {
    if (Array.isArray(a) && typeof b === 'number') return [a[0] * b, a[1] * b, (a[2] || 0) * b];
    if (typeof a === 'number' && Array.isArray(b)) return [a * b[0], a * b[1], a * (b[2] || 0)];
    if (Array.isArray(a) && Array.isArray(b)) return a[0] * b[0] + a[1] * b[1] + (a[2] || 0) * (b[2] || 0);
    return Number(a) * Number(b);
  };
  const parseExpr = () => {
    let v = parseTerm();
    while (peek() && (peek().t === '+' || peek().t === '-')) {
      const op = next().t;
      v = addV(v, parseTerm(), op === '+' ? 1 : -1);
    }
    return v;
  };
  const parseTerm = () => {
    let v = parsePow();
    while (peek() && (peek().t === '*' || peek().t === '/')) {
      const op = next().t;
      const r = parsePow();
      if (op === '*') v = mulV(v, r);
      else v = Array.isArray(v) ? [v[0] / r, v[1] / r, (v[2] || 0) / r] : (Number(v) / Number(r));
    }
    return v;
  };
  const parsePow = () => {
    let v = parseUnary();
    if (peek()?.t === '^') { next(); v = Math.pow(Number(v), Number(parsePow())); }
    return v;
  };
  const parseUnary = () => {
    if (peek()?.t === '-') { next(); const v = parseUnary(); return Array.isArray(v) ? [-v[0], -v[1], -(v[2] || 0)] : -Number(v); }
    if (peek()?.t === '+') { next(); return parseUnary(); }
    return parsePrimary();
  };
  const parsePrimary = () => {
    const tk = next();
    if (!tk) return 0;
    if (tk.t === 'NUM') return tk.v;
    if (tk.t === '(') { const v = parseExpr(); if (peek()?.t === ')') next(); return v; }
    if (tk.t === '[') {
      const coords = [];
      while (peek() && peek().t !== ']') {
        coords.push(Number(parseExpr()));
        if (peek()?.t === ',') next();
      }
      if (peek()?.t === ']') next();
      return [coords[0] || 0, coords[1] || 0, coords[2] || 0];
    }
    if (tk.t === 'ID') {
      if (tk.v === 'pi') return Math.PI;
      if (peek()?.t === '(') {
        next();
        const a = [];
        while (peek() && peek().t !== ')') {
          a.push(parseExpr());
          if (peek()?.t === ',') next();
        }
        if (peek()?.t === ')') next();
        const d2r = Math.PI / 180;
        switch (tk.v) {
          case 'sin': return Math.sin(Number(a[0]) * d2r);
          case 'cos': return Math.cos(Number(a[0]) * d2r);
          case 'tan':
          case 'tang': return Math.tan(Number(a[0]) * d2r);
          case 'asin': return Math.asin(Number(a[0])) / d2r;
          case 'acos': return Math.acos(Number(a[0])) / d2r;
          case 'atan': return Math.atan(Number(a[0])) / d2r;
          case 'sqr': return Number(a[0]) * Number(a[0]);
          case 'sqrt': return Math.sqrt(Number(a[0]));
          case 'abs': return Array.isArray(a[0]) ? Math.hypot(a[0][0], a[0][1], a[0][2] || 0) : Math.abs(Number(a[0]));
          case 'round': return Math.round(Number(a[0]));
          case 'trunc': return Math.trunc(Number(a[0]));
          case 'exp': return Math.exp(Number(a[0]));
          case 'exp10': return Math.pow(10, Number(a[0]));
          case 'ln': return Math.log(Number(a[0]));
          case 'log': return Math.log10(Number(a[0]));
          case 'dist': return Array.isArray(a[0]) && Array.isArray(a[1]) ? dist3(a[0], a[1]) : 0;
          case 'ang': return Array.isArray(a[0]) && Array.isArray(a[1]) ? (normAngle(Math.atan2(a[1][1] - a[0][1], a[1][0] - a[0][0])) / d2r) : 0;
          case 'plt': return Array.isArray(a[0]) && Array.isArray(a[1]) ? [a[0][0] + (a[1][0] - a[0][0]) * Number(a[2]), a[0][1] + (a[1][1] - a[0][1]) * Number(a[2]), (a[0][2] || 0) + ((a[1][2] || 0) - (a[0][2] || 0)) * Number(a[2])] : [0, 0, 0];
          case 'pld': {
            if (!Array.isArray(a[0]) || !Array.isArray(a[1])) return [0, 0, 0];
            const L = dist3(a[0], a[1]); const t = L > 1e-12 ? Number(a[2]) / L : 0;
            return [a[0][0] + (a[1][0] - a[0][0]) * t, a[0][1] + (a[1][1] - a[0][1]) * t, (a[0][2] || 0) + ((a[1][2] || 0) - (a[0][2] || 0)) * t];
          }
          case 'ill': {
            if (!Array.isArray(a[0]) || !Array.isArray(a[1]) || !Array.isArray(a[2]) || !Array.isArray(a[3])) return [0, 0, 0];
            const pts = intersectLineLine2D(a[0], a[1], a[2], a[3], true, true);
            return pts.length > 0 ? pts[0] : [0, 0, 0];
          }
          case 'vec': return Array.isArray(a[0]) && Array.isArray(a[1]) ? vSub(a[1], a[0]) : [0, 0, 0];
          case 'vec1': return Array.isArray(a[0]) && Array.isArray(a[1]) ? vNorm(vSub(a[1], a[0])) : [0, 0, 0];
          case 'nor': {
            if (Array.isArray(a[0]) && Array.isArray(a[1])) {
              const d = vNorm(vSub(a[1], a[0]));
              return [-d[1], d[0], 0];
            }
            if (Array.isArray(a[0])) return vNorm(a[0]);
            return [0, 0, 1];
          }
          case 'rot': {
            if (!Array.isArray(a[0]) || !Array.isArray(a[1])) return [0, 0, 0];
            return rotatePointAround(a[0], a[1], Number(a[2] || 0) * d2r);
          }
          case 'd2r': return Number(a[0]) * d2r;
          case 'r2d': return Number(a[0]) / d2r;
          default: return 0;
        }
      }
      return 0;
    }
    return 0;
  };
  try {
    const res = parseExpr();
    return (Array.isArray(res) || (typeof res === 'number' && Number.isFinite(res))) ? res : null;
  } catch {
    return null;
  }
}
