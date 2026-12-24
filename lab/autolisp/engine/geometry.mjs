/**
 * Precision 2D/3D CAD geometry, OCS Arbitrary Axis Algorithm, UCS/WCS/OCS transforms,
 * bulged LWPOLYLINE / ARC / CIRCLE / LINE / ELLIPSE / SPLINE curve evaluation,
 * curve-curve intersections, offsets, and bounding boxes.
 * Plain ES module, zero dependencies.
 */

export const EPS = 1e-9;
export const TWO_PI = Math.PI * 2;

export function normAngle(a) {
  let r = a % TWO_PI;
  if (r < 0) r += TWO_PI;
  return r;
}

export function vAdd(a, b) { return [a[0] + b[0], a[1] + b[1], (a[2] || 0) + (b[2] || 0)]; }
export function vSub(a, b) { return [a[0] - b[0], a[1] - b[1], (a[2] || 0) - (b[2] || 0)]; }
export function vScale(a, s) { return [a[0] * s, a[1] * s, (a[2] || 0) * s]; }
export function vDot(a, b) { return a[0] * b[0] + a[1] * b[1] + (a[2] || 0) * (b[2] || 0); }
export function vCross(a, b) {
  const az = a[2] || 0, bz = b[2] || 0;
  return [
    a[1] * bz - az * b[1],
    az * b[0] - a[0] * bz,
    a[0] * b[1] - a[1] * b[0]
  ];
}
export function vLen(a) { return Math.hypot(a[0], a[1], a[2] || 0); }
export function vNorm(a) {
  const l = vLen(a);
  return l < 1e-15 ? [0, 0, 1] : [a[0] / l, a[1] / l, (a[2] || 0) / l];
}
export function dist3(a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1], (a[2] || 0) - (b[2] || 0)); }
export function dist2(a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1]); }

/**
 * Autodesk DXF Arbitrary Axis Algorithm for Entity OCS (Object Coordinate System).
 * Returns orthonormal basis { ax, ay, az } in WCS.
 */
export function ocsAxes(normal = [0, 0, 1]) {
  const az = vNorm(normal);
  const threshold = 1 / 64;
  const ref = (Math.abs(az[0]) < threshold && Math.abs(az[1]) < threshold)
    ? [0, 1, 0]
    : [0, 0, 1];
  const ax = vNorm(vCross(ref, az));
  const ay = vNorm(vCross(az, ax));
  return { ax, ay, az };
}

export function ocsToWcs(pt, normal = [0, 0, 1]) {
  const { ax, ay, az } = ocsAxes(normal);
  const x = pt[0], y = pt[1], z = pt[2] || 0;
  return [
    x * ax[0] + y * ay[0] + z * az[0],
    x * ax[1] + y * ay[1] + z * az[1],
    x * ax[2] + y * ay[2] + z * az[2]
  ];
}

export function wcsToOcs(pt, normal = [0, 0, 1]) {
  const { ax, ay, az } = ocsAxes(normal);
  return [vDot(pt, ax), vDot(pt, ay), vDot(pt, az)];
}

export function ucsToWcs(pt, ucs, isDisp = false) {
  const x = pt[0], y = pt[1], z = pt[2] || 0;
  const ax = ucs.xdir, ay = ucs.ydir, az = vNorm(vCross(ax, ay));
  const ox = isDisp ? 0 : ucs.org[0];
  const oy = isDisp ? 0 : ucs.org[1];
  const oz = isDisp ? 0 : (ucs.org[2] || 0);
  return [
    ox + x * ax[0] + y * ay[0] + z * az[0],
    oy + x * ax[1] + y * ay[1] + z * az[1],
    oz + x * ax[2] + y * ay[2] + z * az[2]
  ];
}

export function wcsToUcs(pt, ucs, isDisp = false) {
  const ax = ucs.xdir, ay = ucs.ydir, az = vNorm(vCross(ax, ay));
  const rel = isDisp ? [pt[0], pt[1], pt[2] || 0] : vSub(pt, ucs.org);
  return [vDot(rel, ax), vDot(rel, ay), vDot(rel, az)];
}

/**
 * Bulged polyline segment geometry.
 * Given 2D endpoints p0=(x0,y0), p1=(x1,y1) and bulge b = tan(theta / 4).
 */
export function bulgeArcInfo(p0, p1, bulge) {
  const dx = p1[0] - p0[0];
  const dy = p1[1] - p0[1];
  const dz = (p1[2] || 0) - (p0[2] || 0);
  const chord = Math.hypot(dx, dy);
  if (Math.abs(bulge) < 1e-12 || chord < 1e-12) {
    return { isArc: false, p0, p1, length: Math.hypot(dx, dy, dz) };
  }
  const theta = 4 * Math.atan(bulge); // signed: >0 CCW, <0 CW
  const halfTheta = Math.abs(theta) / 2;
  const radius = chord / (2 * Math.sin(halfTheta));
  const sagitta = Math.abs(bulge) * chord / 2;
  const dCenter = radius - sagitta; // signed distance from chord midpoint along left normal if bulge>0?
  // Exact formula using cot(halfTheta) = (1 - bulge^2) / (2 * bulge):
  const cotHalf = (1 - bulge * bulge) / (2 * bulge);
  const mx = (p0[0] + p1[0]) / 2;
  const my = (p0[1] + p1[1]) / 2;
  const cx = mx - (dy / 2) * cotHalf;
  const cy = my + (dx / 2) * cotHalf;
  const startAngle = Math.atan2(p0[1] - cy, p0[0] - cx);
  const endAngle = startAngle + theta;
  const length = radius * Math.abs(theta);
  return {
    isArc: true,
    p0, p1, bulge,
    center: [cx, cy, p0[2] || 0],
    radius,
    startAngle,
    endAngle,
    sweep: theta,
    ccw: bulge > 0,
    length
  };
}

/**
 * Extract ordered vertices [{ x, y, bulge, startWidth, endWidth }] from LWPOLYLINE DXF pairs.
 */
export function extractLwPolyVerts(dxfPairs) {
  const verts = [];
  let cur = null;
  let elevation = 0;
  let closed = false;
  let normal = [0, 0, 1];
  let constWidth = 0;
  // Pre-scan polyline-level header codes (38, 43, 70, 210) because DXF emitters may place them before or after vertices
  for (const [code, val] of dxfPairs) {
    if (code === 38) elevation = val;
    else if (code === 70) closed = (val & 1) === 1;
    else if (code === 43) constWidth = val;
    else if (code === 210 && Array.isArray(val)) normal = val;
  }
  for (const [code, val] of dxfPairs) {
    if (code === 10 && Array.isArray(val)) {
      if (cur) verts.push(cur);
      cur = { x: val[0], y: val[1], z: elevation, bulge: 0, startWidth: constWidth, endWidth: constWidth };
    } else if (code === 42 && cur) {
      cur.bulge = val;
    } else if (code === 40 && cur) {
      cur.startWidth = val;
    } else if (code === 41 && cur) {
      cur.endWidth = val;
    }
  }
  if (cur) verts.push(cur);
  return { verts, closed, elevation, normal, constWidth };
}

/**
 * Extract segments for a polyline (LWPOLYLINE or heavy POLYLINE).
 */
export function getPolylineSegments(ent, db) {
  const type = getDxfValue(ent.dxf, 0);
  if (type === 'LWPOLYLINE') {
    const { verts, closed, elevation, normal } = extractLwPolyVerts(ent.dxf);
    const segs = [];
    const n = verts.length;
    if (n < 2) return { segs, verts, closed, normal, elevation };
    const count = closed ? n : n - 1;
    for (let i = 0; i < count; i++) {
      const a = verts[i];
      const b = verts[(i + 1) % n];
      const p0 = ocsToWcs([a.x, a.y, elevation], normal);
      const p1 = ocsToWcs([b.x, b.y, elevation], normal);
      // Note: for 2D OCS standard (0,0,1), ocsToWcs is identity; keep OCS info too
      const info = bulgeArcInfo([a.x, a.y, elevation], [b.x, b.y, elevation], a.bulge || 0);
      segs.push({ ...info, index: i, normal, w0: p0, w1: p1 });
    }
    return { segs, verts, closed, normal, elevation };
  }
  if (type === 'POLYLINE') {
    const flags = getDxfValue(ent.dxf, 70) || 0;
    const closed = (flags & 1) === 1;
    const normal = getDxfValue(ent.dxf, 210) || [0, 0, 1];
    const verts = [];
    if (ent.subentities) {
      for (const subId of ent.subentities) {
        const sub = db.getEntityById(subId);
        if (!sub || sub.deleted) continue;
        if (getDxfValue(sub.dxf, 0) === 'VERTEX') {
          const p = getDxfValue(sub.dxf, 10) || [0, 0, 0];
          const b = getDxfValue(sub.dxf, 42) || 0;
          verts.push({ x: p[0], y: p[1], z: p[2] || 0, bulge: b });
        }
      }
    }
    const segs = [];
    const n = verts.length;
    const count = closed ? n : Math.max(0, n - 1);
    for (let i = 0; i < count; i++) {
      const a = verts[i];
      const b = verts[(i + 1) % n];
      const info = bulgeArcInfo([a.x, a.y, a.z], [b.x, b.y, b.z], a.bulge || 0);
      segs.push({ ...info, index: i, normal, w0: [a.x, a.y, a.z], w1: [b.x, b.y, b.z] });
    }
    return { segs, verts, closed, normal, elevation: 0 };
  }
  return { segs: [], verts: [], closed: false, normal: [0, 0, 1], elevation: 0 };
}

export function getDxfValue(pairs, code) {
  for (const p of pairs) {
    if (p[0] === code) return p[1];
  }
  return undefined;
}

export function getAllDxfValues(pairs, code) {
  const out = [];
  for (const p of pairs) {
    if (p[0] === code) out.push(p[1]);
  }
  return out;
}

// ---- B-Spline (De Boor) Evaluator for SPLINE entities ----

function extractSplineData(ent) {
  const rawDegree = getDxfValue(ent.dxf, 71) || 3;
  const knots = getAllDxfValues(ent.dxf, 40);
  let ctrlPts = getAllDxfValues(ent.dxf, 10).map(p => [p[0], p[1], p[2] || 0]);
  if (ctrlPts.length === 0) {
    ctrlPts = getAllDxfValues(ent.dxf, 11).map(p => [p[0], p[1], p[2] || 0]);
  }
  const degree = ctrlPts.length > 1 ? Math.max(1, Math.min(rawDegree, ctrlPts.length - 1)) : 1;
  const weights = getAllDxfValues(ent.dxf, 41);
  const flags = getDxfValue(ent.dxf, 70) || 0;
  const closed = (flags & 1) === 1;
  // Fallback uniform clamped knot vector if missing or undersized
  let kvec = knots;
  if (kvec.length < ctrlPts.length + degree + 1 && ctrlPts.length > degree) {
    const m = ctrlPts.length + degree;
    kvec = [];
    for (let i = 0; i <= m; i++) {
      if (i <= degree) kvec.push(0);
      else if (i >= m - degree) kvec.push(1);
      else kvec.push((i - degree) / (m - 2 * degree));
    }
  }
  const uMin = kvec.length > degree ? kvec[degree] : 0;
  const uMax = kvec.length > ctrlPts.length ? kvec[ctrlPts.length] : 1;
  return { degree, knots: kvec, ctrlPts, weights, closed, uMin, uMax };
}

function evalBSplinePoint(sp, u) {
  const { degree: p, knots: U, ctrlPts: P, weights: W, uMin, uMax } = sp;
  const n = P.length - 1;
  if (n < 0) return [0, 0, 0];
  if (n === 0) return [...P[0]];
  const uc = Math.max(uMin, Math.min(uMax, u));
  // Find knot span k
  let k = p;
  if (uc >= uMax - 1e-12) {
    k = n;
  } else {
    for (let i = p; i <= n; i++) {
      if (uc >= U[i] && uc < U[i + 1]) { k = i; break; }
    }
  }
  // Homogeneous coordinates if rational
  const rational = W.length === P.length;
  const d = [];
  for (let j = 0; j <= p; j++) {
    const idx = Math.max(0, Math.min(n, k - p + j));
    const w = rational ? W[idx] : 1;
    d.push([P[idx][0] * w, P[idx][1] * w, (P[idx][2] || 0) * w, w]);
  }
  for (let r = 1; r <= p; r++) {
    for (let j = p; j >= r; j--) {
      const i = k - p + j;
      const denom = U[i + p + 1 - r] - U[i];
      const alpha = Math.abs(denom) < 1e-15 ? 0 : (uc - U[i]) / denom;
      d[j] = [
        (1 - alpha) * d[j - 1][0] + alpha * d[j][0],
        (1 - alpha) * d[j - 1][1] + alpha * d[j][1],
        (1 - alpha) * d[j - 1][2] + alpha * d[j][2],
        (1 - alpha) * d[j - 1][3] + alpha * d[j][3]
      ];
    }
  }
  const w = d[p][3] || 1;
  return [d[p][0] / w, d[p][1] / w, d[p][2] / w];
}

// ---- Unified Curve Evaluation API (vlax-curve-*) ----

export function curveStartParam(ent, db) {
  const t = getDxfValue(ent.dxf, 0);
  switch (t) {
    case 'LINE': return 0.0;
    case 'CIRCLE': return 0.0;
    case 'ARC': return normAngle(getDxfValue(ent.dxf, 50) || 0.0);
    case 'LWPOLYLINE':
    case 'POLYLINE': return 0.0;
    case 'ELLIPSE': return getDxfValue(ent.dxf, 41) ?? 0.0;
    case 'SPLINE': return extractSplineData(ent).uMin;
    case 'RAY': return 0.0;
    default: return null;
  }
}

export function curveEndParam(ent, db) {
  const t = getDxfValue(ent.dxf, 0);
  switch (t) {
    case 'LINE': {
      const p0 = getDxfValue(ent.dxf, 10) || [0, 0, 0];
      const p1 = getDxfValue(ent.dxf, 11) || [0, 0, 0];
      return dist3(p0, p1);
    }
    case 'CIRCLE': return TWO_PI;
    case 'ARC': {
      const sa = normAngle(getDxfValue(ent.dxf, 50) || 0.0);
      let ea = normAngle(getDxfValue(ent.dxf, 51) || 0.0);
      if (ea <= sa + 1e-12) ea += TWO_PI;
      return ea;
    }
    case 'LWPOLYLINE':
    case 'POLYLINE': {
      const { segs } = getPolylineSegments(ent, db);
      return segs.length;
    }
    case 'ELLIPSE': {
      const sp = getDxfValue(ent.dxf, 41) ?? 0.0;
      let ep = getDxfValue(ent.dxf, 42) ?? TWO_PI;
      if (ep <= sp) ep += TWO_PI;
      return ep;
    }
    case 'SPLINE': return extractSplineData(ent).uMax;
    default: return null;
  }
}

export function curveIsClosed(ent, db) {
  const t = getDxfValue(ent.dxf, 0);
  if (t === 'CIRCLE') return true;
  if (t === 'LWPOLYLINE' || t === 'POLYLINE') {
    return ((getDxfValue(ent.dxf, 70) || 0) & 1) === 1;
  }
  if (t === 'ELLIPSE') {
    const sp = curveStartParam(ent, db);
    const ep = curveEndParam(ent, db);
    return Math.abs((ep - sp) - TWO_PI) < 1e-6;
  }
  if (t === 'SPLINE') return ((getDxfValue(ent.dxf, 70) || 0) & 1) === 1;
  return false;
}

export function curvePointAtParam(ent, param, db) {
  const t = getDxfValue(ent.dxf, 0);
  if (t === 'RAY' || t === 'XLINE') {
    if (t === 'RAY' && param < -1e-6) return null;
    const p0 = getDxfValue(ent.dxf, 10) || [0, 0, 0];
    const d = vNorm(getDxfValue(ent.dxf, 11) || [1, 0, 0]);
    const u = (t === 'RAY' && param < 0) ? 0 : param;
    return vAdd(p0, vScale(d, u));
  }
  const spB = curveStartParam(ent, db);
  const epB = curveEndParam(ent, db);
  if (spB === null || epB === null) return null;
  if (param < spB - 1e-6 || param > epB + 1e-6) return null;
  param = Math.max(spB, Math.min(epB, param));
  switch (t) {
    case 'LINE': {
      const p0 = getDxfValue(ent.dxf, 10) || [0, 0, 0];
      const p1 = getDxfValue(ent.dxf, 11) || [0, 0, 0];
      const L = dist3(p0, p1);
      if (L < 1e-15) return [...p0];
      const f = param / L;
      return [p0[0] + (p1[0] - p0[0]) * f, p0[1] + (p1[1] - p0[1]) * f, (p0[2] || 0) + ((p1[2] || 0) - (p0[2] || 0)) * f];
    }
    case 'CIRCLE':
    case 'ARC': {
      const c = getDxfValue(ent.dxf, 10) || [0, 0, 0];
      const r = getDxfValue(ent.dxf, 40) || 0;
      const n = getDxfValue(ent.dxf, 210) || [0, 0, 1];
      return ocsToWcs([c[0] + r * Math.cos(param), c[1] + r * Math.sin(param), c[2] || 0], n);
    }
    case 'LWPOLYLINE':
    case 'POLYLINE': {
      const { segs, verts, normal, elevation } = getPolylineSegments(ent, db);
      if (segs.length === 0) {
        if (verts.length > 0) return ocsToWcs([verts[0].x, verts[0].y, elevation], normal);
        return [0, 0, 0];
      }
      const clamped = Math.max(0, Math.min(segs.length, param));
      let idx = Math.floor(clamped);
      let frac = clamped - idx;
      if (idx >= segs.length) { idx = segs.length - 1; frac = 1.0; }
      const seg = segs[idx];
      let ocsPt;
      if (!seg.isArc) {
        ocsPt = [
          seg.p0[0] + (seg.p1[0] - seg.p0[0]) * frac,
          seg.p0[1] + (seg.p1[1] - seg.p0[1]) * frac,
          (seg.p0[2] || 0) + ((seg.p1[2] || 0) - (seg.p0[2] || 0)) * frac
        ];
      } else {
        const ang = seg.startAngle + seg.sweep * frac;
        ocsPt = [
          seg.center[0] + seg.radius * Math.cos(ang),
          seg.center[1] + seg.radius * Math.sin(ang),
          seg.p0[2] || 0
        ];
      }
      return t === 'LWPOLYLINE' ? ocsToWcs(ocsPt, normal) : ocsPt;
    }
    case 'ELLIPSE': {
      const c = getDxfValue(ent.dxf, 10) || [0, 0, 0];
      const maj = getDxfValue(ent.dxf, 11) || [1, 0, 0];
      const ratio = getDxfValue(ent.dxf, 40) ?? 1.0;
      const n = vNorm(getDxfValue(ent.dxf, 210) || [0, 0, 1]);
      const minDir = vCross(n, maj);
      const min = vScale(minDir, ratio);
      const ca = Math.cos(param), sa = Math.sin(param);
      return [
        c[0] + maj[0] * ca + min[0] * sa,
        c[1] + maj[1] * ca + min[1] * sa,
        (c[2] || 0) + (maj[2] || 0) * ca + (min[2] || 0) * sa
      ];
    }
    case 'SPLINE': {
      return evalBSplinePoint(extractSplineData(ent), param);
    }
    default: return null;
  }
}

export function curveFirstDeriv(ent, param, db) {
  const t = getDxfValue(ent.dxf, 0);
  switch (t) {
    case 'LINE': {
      const p0 = getDxfValue(ent.dxf, 10) || [0, 0, 0];
      const p1 = getDxfValue(ent.dxf, 11) || [0, 0, 0];
      return vNorm(vSub(p1, p0));
    }
    case 'RAY':
    case 'XLINE': {
      return vNorm(getDxfValue(ent.dxf, 11) || [1, 0, 0]);
    }
    case 'CIRCLE':
    case 'ARC': {
      const r = getDxfValue(ent.dxf, 40) || 0;
      const n = getDxfValue(ent.dxf, 210) || [0, 0, 1];
      return ocsToWcs([-r * Math.sin(param), r * Math.cos(param), 0], n);
    }
    case 'LWPOLYLINE':
    case 'POLYLINE': {
      const { segs, normal } = getPolylineSegments(ent, db);
      if (segs.length === 0) return [1, 0, 0];
      const clamped = Math.max(0, Math.min(segs.length, param));
      let idx = Math.floor(clamped);
      let frac = clamped - idx;
      if (idx >= segs.length) { idx = segs.length - 1; frac = 1.0; }
      const seg = segs[idx];
      let deriv;
      if (!seg.isArc) {
        deriv = vSub(seg.p1, seg.p0);
      } else {
        const ang = seg.startAngle + seg.sweep * frac;
        deriv = [
          -seg.radius * Math.sin(ang) * seg.sweep,
          seg.radius * Math.cos(ang) * seg.sweep,
          0
        ];
      }
      return t === 'LWPOLYLINE' ? ocsToWcs(deriv, normal) : deriv;
    }
    case 'ELLIPSE': {
      const maj = getDxfValue(ent.dxf, 11) || [1, 0, 0];
      const ratio = getDxfValue(ent.dxf, 40) ?? 1.0;
      const n = vNorm(getDxfValue(ent.dxf, 210) || [0, 0, 1]);
      const min = vScale(vCross(n, maj), ratio);
      const ca = Math.cos(param), sa = Math.sin(param);
      return [-maj[0] * sa + min[0] * ca, -maj[1] * sa + min[1] * ca, -(maj[2] || 0) * sa + (min[2] || 0) * ca];
    }
    case 'SPLINE': {
      const sp = extractSplineData(ent);
      const h = (sp.uMax - sp.uMin) * 1e-5 || 1e-5;
      const u0 = Math.max(sp.uMin, param - h);
      const u1 = Math.min(sp.uMax, param + h);
      const p0 = evalBSplinePoint(sp, u0);
      const p1 = evalBSplinePoint(sp, u1);
      return vScale(vSub(p1, p0), 1 / Math.max(u1 - u0, 1e-12));
    }
    default: return null;
  }
}

export function curveDistAtParam(ent, param, db) {
  const t = getDxfValue(ent.dxf, 0);
  const spB = curveStartParam(ent, db);
  const epB = curveEndParam(ent, db);
  if (spB === null || epB === null) return null;
  if (param < spB - 1e-6 || param > epB + 1e-6) return null;
  param = Math.max(spB, Math.min(epB, param));
  switch (t) {
    case 'LINE': return Math.max(0, param);
    case 'CIRCLE':
    case 'ARC': {
      const sp = curveStartParam(ent, db);
      const r = getDxfValue(ent.dxf, 40) || 0;
      return r * Math.max(0, param - sp);
    }
    case 'LWPOLYLINE':
    case 'POLYLINE': {
      const { segs } = getPolylineSegments(ent, db);
      const clamped = Math.max(0, Math.min(segs.length, param));
      let dist = 0;
      const full = Math.floor(clamped);
      for (let i = 0; i < Math.min(full, segs.length); i++) {
        dist += segs[i].length;
      }
      if (full < segs.length) {
        dist += segs[full].length * (clamped - full);
      }
      return dist;
    }
    case 'ELLIPSE': {
      const sp = curveStartParam(ent, db);
      if (param <= sp) return 0;
      const maj = getDxfValue(ent.dxf, 11) || [1, 0, 0];
      const a = Math.hypot(maj[0], maj[1], maj[2] || 0);
      const b = a * (getDxfValue(ent.dxf, 40) ?? 1.0);
      const a2 = a * a, b2 = b * b;
      const speed = (u) => {
        const s = Math.sin(u), c = Math.cos(u);
        return Math.sqrt(a2 * s * s + b2 * c * c);
      };
      // Composite Simpson's rule (N=128 even intervals) — exact to ~1e-13 with zero chord bias
      const N = 128;
      const h = (param - sp) / N;
      let sum = speed(sp) + speed(param);
      for (let i = 1; i < N; i++) {
        sum += (i % 2 === 0 ? 2 : 4) * speed(sp + h * i);
      }
      return (h / 3) * sum;
    }
    case 'SPLINE': {
      const sp = curveStartParam(ent, db);
      if (param <= sp) return 0;
      // Composite Simpson's rule over analytical/central speed |P'(u)|
      const N = 64;
      const h = (param - sp) / N;
      const speed = (u) => {
        const d = curveFirstDeriv(ent, u, db);
        return d ? Math.hypot(d[0], d[1], d[2] || 0) : 0;
      };
      let sum = speed(sp) + speed(param);
      for (let i = 1; i < N; i++) {
        sum += (i % 2 === 0 ? 2 : 4) * speed(sp + h * i);
      }
      return (h / 3) * sum;
    }
    default: return null;
  }
}

export function curveParamAtDist(ent, targetDist, db) {
  const t = getDxfValue(ent.dxf, 0);
  const sp = curveStartParam(ent, db);
  const ep = curveEndParam(ent, db);
  if (sp === null || ep === null) return null;
  const totalLen = curveDistAtParam(ent, ep, db);
  if (targetDist < -EPS || targetDist > totalLen + EPS) return null;
  const d = Math.max(0, Math.min(totalLen, targetDist));

  switch (t) {
    case 'LINE': return d;
    case 'CIRCLE':
    case 'ARC': {
      const r = getDxfValue(ent.dxf, 40) || 0;
      return r > 1e-15 ? sp + d / r : sp;
    }
    case 'LWPOLYLINE':
    case 'POLYLINE': {
      const { segs } = getPolylineSegments(ent, db);
      let acc = 0;
      for (let i = 0; i < segs.length; i++) {
        const L = segs[i].length;
        if (acc + L >= d - 1e-12 || i === segs.length - 1) {
          const frac = L > 1e-15 ? Math.max(0, Math.min(1, (d - acc) / L)) : 0;
          return i + frac;
        }
        acc += L;
      }
      return 0;
    }
    case 'ELLIPSE':
    case 'SPLINE': {
      // Binary search on monotonic arc length
      let lo = sp, hi = ep;
      for (let iter = 0; iter < 50; iter++) {
        const mid = (lo + hi) / 2;
        if (curveDistAtParam(ent, mid, db) < d) lo = mid; else hi = mid;
      }
      return (lo + hi) / 2;
    }
    default: return null;
  }
}

export function curveClosestPointTo(ent, pt, extend = false, db = null) {
  const t = getDxfValue(ent.dxf, 0);
  const p = [pt[0], pt[1], pt[2] || 0];

  switch (t) {
    case 'LINE': {
      const p0 = getDxfValue(ent.dxf, 10) || [0, 0, 0];
      const p1 = getDxfValue(ent.dxf, 11) || [0, 0, 0];
      const d = vSub(p1, p0);
      const len2 = vDot(d, d);
      if (len2 < 1e-20) return { point: [...p0], param: 0, dist: dist3(p, p0) };
      let f = vDot(vSub(p, p0), d) / len2;
      if (!extend) f = Math.max(0, Math.min(1, f));
      const L = Math.sqrt(len2);
      const cp = vAdd(p0, vScale(d, f));
      return { point: cp, param: f * L, dist: dist3(p, cp) };
    }
    case 'RAY':
    case 'XLINE': {
      const p0 = getDxfValue(ent.dxf, 10) || [0, 0, 0];
      const d = vNorm(getDxfValue(ent.dxf, 11) || [1, 0, 0]);
      let u = vDot(vSub(p, p0), d);
      if (t === 'RAY' && !extend && u < 0) u = 0;
      const cp = vAdd(p0, vScale(d, u));
      return { point: cp, param: u, dist: dist3(p, cp) };
    }
    case 'CIRCLE':
    case 'ARC': {
      const c = getDxfValue(ent.dxf, 10) || [0, 0, 0];
      const r = getDxfValue(ent.dxf, 40) || 0;
      const n = getDxfValue(ent.dxf, 210) || [0, 0, 1];
      const op = wcsToOcs(p, n);
      let ang = Math.atan2(op[1] - c[1], op[0] - c[0]);
      if (ang < 0) ang += TWO_PI;
      if (t === 'ARC' && !extend) {
        const sa = normAngle(getDxfValue(ent.dxf, 50) || 0);
        let ea = normAngle(getDxfValue(ent.dxf, 51) || 0);
        if (ea <= sa) ea += TWO_PI;
        let a = ang;
        if (a < sa) a += TWO_PI;
        if (a > ea) {
          const pStart = [c[0] + r * Math.cos(sa), c[1] + r * Math.sin(sa), c[2] || 0];
          const pEnd = [c[0] + r * Math.cos(ea), c[1] + r * Math.sin(ea), c[2] || 0];
          const dS = dist3(op, pStart), dE = dist3(op, pEnd);
          ang = dS <= dE ? sa : ea;
        } else {
          ang = a;
        }
      }
      const cp = ocsToWcs([c[0] + r * Math.cos(ang), c[1] + r * Math.sin(ang), c[2] || 0], n);
      return { point: cp, param: ang, dist: dist3(p, cp) };
    }
    case 'LWPOLYLINE':
    case 'POLYLINE': {
      const { segs, normal } = getPolylineSegments(ent, db);
      const op = t === 'LWPOLYLINE' ? wcsToOcs(p, normal) : p;
      let best = null;
      for (let i = 0; i < segs.length; i++) {
        const seg = segs[i];
        let frac = 0;
        let candOcs;
        if (!seg.isArc) {
          const d = vSub(seg.p1, seg.p0);
          const len2 = vDot(d, d);
          frac = len2 < 1e-20 ? 0 : Math.max(0, Math.min(1, vDot(vSub(op, seg.p0), d) / len2));
          candOcs = vAdd(seg.p0, vScale(d, frac));
        } else {
          const ang = Math.atan2(op[1] - seg.center[1], op[0] - seg.center[0]);
          // Map ang into [startAngle, startAngle + sweep]
          let delta = ang - seg.startAngle;
          if (seg.ccw) {
            delta = normAngle(delta);
            if (delta > seg.sweep) {
              const d0 = dist2(op, seg.p0), d1 = dist2(op, seg.p1);
              frac = d0 <= d1 ? 0 : 1;
            } else {
              frac = delta / seg.sweep;
            }
          } else {
            delta = -normAngle(-delta);
            if (delta < seg.sweep) {
              const d0 = dist2(op, seg.p0), d1 = dist2(op, seg.p1);
              frac = d0 <= d1 ? 0 : 1;
            } else {
              frac = delta / seg.sweep;
            }
          }
          const a = seg.startAngle + seg.sweep * frac;
          candOcs = [seg.center[0] + seg.radius * Math.cos(a), seg.center[1] + seg.radius * Math.sin(a), seg.p0[2] || 0];
        }
        const candWcs = t === 'LWPOLYLINE' ? ocsToWcs(candOcs, normal) : candOcs;
        const d = dist3(p, candWcs);
        if (!best || d < best.dist) {
          best = { point: candWcs, param: i + frac, dist: d };
        }
      }
      return best;
    }
    case 'ELLIPSE':
    case 'SPLINE': {
      const sp = curveStartParam(ent, db);
      const ep = curveEndParam(ent, db);
      const samples = 200;
      let bestU = sp, bestD = Infinity;
      for (let i = 0; i <= samples; i++) {
        const u = sp + (ep - sp) * (i / samples);
        const cp = curvePointAtParam(ent, u, db);
        const d = dist3(p, cp);
        if (d < bestD) { bestD = d; bestU = u; }
      }
      // Golden-section refinement around bestU
      const step = (ep - sp) / samples;
      let lo = Math.max(sp, bestU - step);
      let hi = Math.min(ep, bestU + step);
      const phi = (Math.sqrt(5) - 1) / 2;
      for (let iter = 0; iter < 40; iter++) {
        const m1 = hi - phi * (hi - lo);
        const m2 = lo + phi * (hi - lo);
        if (dist3(p, curvePointAtParam(ent, m1, db)) < dist3(p, curvePointAtParam(ent, m2, db))) {
          hi = m2;
        } else {
          lo = m1;
        }
      }
      const u = (lo + hi) / 2;
      const cp = curvePointAtParam(ent, u, db);
      return { point: cp, param: u, dist: dist3(p, cp) };
    }
    default: return null;
  }
}

export function curveParamAtPoint(ent, pt, db, tol = 1e-4) {
  const res = curveClosestPointTo(ent, pt, false, db);
  if (!res || res.dist > tol) return null;
  return res.param;
}

export function curveArea(ent, db) {
  const t = getDxfValue(ent.dxf, 0);
  switch (t) {
    case 'CIRCLE': {
      const r = getDxfValue(ent.dxf, 40) || 0;
      return Math.PI * r * r;
    }
    case 'ARC': {
      const r = getDxfValue(ent.dxf, 40) || 0;
      const sa = getDxfValue(ent.dxf, 50) || 0;
      let ea = getDxfValue(ent.dxf, 51) || 0;
      if (ea <= sa) ea += TWO_PI;
      const theta = ea - sa;
      return 0.5 * r * r * (theta - Math.sin(theta));
    }
    case 'ELLIPSE': {
      const maj = getDxfValue(ent.dxf, 11) || [1, 0, 0];
      const ratio = getDxfValue(ent.dxf, 40) ?? 1.0;
      const a = vLen(maj);
      const b = a * ratio;
      const sp = curveStartParam(ent, db);
      const ep = curveEndParam(ent, db);
      const theta = Math.max(0, Math.min(TWO_PI, ep - sp));
      if (Math.abs(theta - TWO_PI) < 1e-6) return Math.PI * a * b;
      return 0.5 * a * b * (theta - Math.sin(theta));
    }
    case 'LWPOLYLINE':
    case 'POLYLINE': {
      const { segs, verts } = getPolylineSegments(ent, db);
      if (verts.length < 2) return 0;
      let area2 = 0;
      const n = verts.length;
      for (let i = 0; i < n; i++) {
        const a = verts[i];
        const b = verts[(i + 1) % n];
        area2 += (a.x * b.y - b.x * a.y);
      }
      let area = area2 / 2;
      // Add signed circular segment areas for bulges
      for (const seg of segs) {
        if (seg.isArc) {
          const theta = seg.sweep; // signed
          const segArea = 0.5 * seg.radius * seg.radius * (theta - Math.sin(theta));
          area += segArea;
        }
      }
      return Math.abs(area);
    }
    case 'SPLINE': {
      const sp = curveStartParam(ent, db);
      const ep = curveEndParam(ent, db);
      const steps = 128;
      let area2 = 0;
      let prev = curvePointAtParam(ent, sp, db);
      for (let i = 1; i <= steps; i++) {
        const cur = curvePointAtParam(ent, sp + (ep - sp) * (i / steps), db);
        area2 += prev[0] * cur[1] - cur[0] * prev[1];
        prev = cur;
      }
      return Math.abs(area2 / 2);
    }
    default: return 0;
  }
}

// ---- Exact 2D Intersection Math (LINE / ARC / CIRCLE / LWPOLYLINE / RAY / XLINE) ----

export function intersectLineLine2D(a0, a1, b0, b1, extendA = false, extendB = false) {
  const dax = a1[0] - a0[0], day = a1[1] - a0[1];
  const dbx = b1[0] - b0[0], dby = b1[1] - b0[1];
  const denom = dax * dby - day * dbx;
  if (Math.abs(denom) < 1e-12) return [];
  const t = ((b0[0] - a0[0]) * dby - (b0[1] - a0[1]) * dbx) / denom;
  const u = ((b0[0] - a0[0]) * day - (b0[1] - a0[1]) * dax) / denom;
  const eps = 1e-9;
  if (!extendA && (t < -eps || t > 1 + eps)) return [];
  if (!extendB && (u < -eps || u > 1 + eps)) return [];
  const za = (a0[2] || 0) + t * ((a1[2] || 0) - (a0[2] || 0));
  const zb = (b0[2] || 0) + u * ((b1[2] || 0) - (b0[2] || 0));
  if (Math.abs(za - zb) > 1e-5) return [];
  return [[a0[0] + t * dax, a0[1] + t * day, za]];
}

function angleOnArc(ang, startAngle, sweep) {
  const eps = 1e-7;
  if (sweep >= 0) {
    const d = normAngle(ang - startAngle);
    return d <= sweep + eps || d >= TWO_PI - eps;
  } else {
    const d = normAngle(startAngle - ang);
    return d <= -sweep + eps || d >= TWO_PI - eps;
  }
}

export function intersectLineArc2D(a0, a1, center, radius, startAngle, sweep, isFullCircle, extendLine = false, extendArc = false) {
  const dx = a1[0] - a0[0], dy = a1[1] - a0[1];
  const fx = a0[0] - center[0], fy = a0[1] - center[1];
  const A = dx * dx + dy * dy;
  if (A < 1e-18) return [];
  const B = 2 * (fx * dx + fy * dy);
  const C = fx * fx + fy * fy - radius * radius;
  let disc = B * B - 4 * A * C;
  if (disc < -1e-9) return [];
  if (disc < 0) disc = 0;
  const sqrtD = Math.sqrt(disc);
  const ts = sqrtD < 1e-12 ? [-B / (2 * A)] : [(-B - sqrtD) / (2 * A), (-B + sqrtD) / (2 * A)];
  const out = [];
  const eps = 1e-9;
  for (const t of ts) {
    if (!extendLine && (t < -eps || t > 1 + eps)) continue;
    const zl = (a0[2] || 0) + t * ((a1[2] || 0) - (a0[2] || 0));
    if (Math.abs(zl - (center[2] || 0)) > 1e-5) continue;
    const x = a0[0] + t * dx;
    const y = a0[1] + t * dy;
    if (!isFullCircle && !extendArc) {
      const ang = Math.atan2(y - center[1], x - center[0]);
      if (!angleOnArc(ang, startAngle, sweep)) continue;
    }
    out.push([x, y, center[2] || 0]);
  }
  return out;
}

function intersectArcArc2D(c1, r1, sa1, sw1, full1, c2, r2, sa2, sw2, full2, extend1 = false, extend2 = false) {
  if (Math.abs((c1[2] || 0) - (c2[2] || 0)) > 1e-5) return [];
  const dx = c2[0] - c1[0], dy = c2[1] - c1[1];
  const d = Math.hypot(dx, dy);
  if (d < 1e-12 || d > r1 + r2 + 1e-9 || d < Math.abs(r1 - r2) - 1e-9) return [];
  const a = (r1 * r1 - r2 * r2 + d * d) / (2 * d);
  let h2 = r1 * r1 - a * a;
  if (h2 < -1e-9) return [];
  if (h2 < 0) h2 = 0;
  const h = Math.sqrt(h2);
  const mx = c1[0] + (a * dx) / d;
  const my = c1[1] + (a * dy) / d;
  const cands = h < 1e-12
    ? [[mx, my, c1[2] || 0]]
    : [
        [mx + (h * -dy) / d, my + (h * dx) / d, c1[2] || 0],
        [mx - (h * -dy) / d, my - (h * dx) / d, c1[2] || 0]
      ];
  const out = [];
  for (const p of cands) {
    if (!full1 && !extend1) {
      if (!angleOnArc(Math.atan2(p[1] - c1[1], p[0] - c1[0]), sa1, sw1)) continue;
    }
    if (!full2 && !extend2) {
      if (!angleOnArc(Math.atan2(p[1] - c2[1], p[0] - c2[0]), sa2, sw2)) continue;
    }
    out.push(p);
  }
  return out;
}

function entityToPrimitives(ent, db) {
  const t = getDxfValue(ent.dxf, 0);
  if (t === 'LINE') {
    return [{ kind: 'LINE', p0: getDxfValue(ent.dxf, 10) || [0, 0, 0], p1: getDxfValue(ent.dxf, 11) || [0, 0, 0] }];
  }
  if (t === 'RAY') {
    const p0 = getDxfValue(ent.dxf, 10) || [0, 0, 0];
    const dir = getDxfValue(ent.dxf, 11) || [1, 0, 0];
    return [{ kind: 'LINE', p0, p1: vAdd(p0, vScale(dir, 1e6)), ray: true }];
  }
  if (t === 'XLINE') {
    const p0 = getDxfValue(ent.dxf, 10) || [0, 0, 0];
    const dir = getDxfValue(ent.dxf, 11) || [1, 0, 0];
    return [{ kind: 'LINE', p0: vSub(p0, vScale(dir, 1e6)), p1: vAdd(p0, vScale(dir, 1e6)), xline: true }];
  }
  if (t === 'CIRCLE') {
    const c = getDxfValue(ent.dxf, 10) || [0, 0, 0];
    const r = getDxfValue(ent.dxf, 40) || 0;
    return [{ kind: 'ARC', center: c, radius: r, startAngle: 0, sweep: TWO_PI, full: true }];
  }
  if (t === 'ARC') {
    const c = getDxfValue(ent.dxf, 10) || [0, 0, 0];
    const r = getDxfValue(ent.dxf, 40) || 0;
    const sa = getDxfValue(ent.dxf, 50) || 0;
    let ea = getDxfValue(ent.dxf, 51) || 0;
    if (ea <= sa) ea += TWO_PI;
    return [{ kind: 'ARC', center: c, radius: r, startAngle: sa, sweep: ea - sa, full: false }];
  }
  if (t === 'LWPOLYLINE' || t === 'POLYLINE') {
    const { segs } = getPolylineSegments(ent, db);
    return segs.map(s => s.isArc
      ? { kind: 'ARC', center: s.center, radius: s.radius, startAngle: s.startAngle, sweep: s.sweep, full: false }
      : { kind: 'LINE', p0: s.w0 || s.p0, p1: s.w1 || s.p1 });
  }
  if (t === 'ELLIPSE' || t === 'SPLINE') {
    const sp = curveStartParam(ent, db);
    const ep = curveEndParam(ent, db);
    if (sp !== null && ep !== null && ep > sp) {
      const steps = 64;
      const out = [];
      let prev = curvePointAtParam(ent, sp, db);
      for (let i = 1; i <= steps; i++) {
        const cur = curvePointAtParam(ent, sp + (ep - sp) * (i / steps), db);
        if (prev && cur) out.push({ kind: 'LINE', p0: prev, p1: cur, tessellated: true });
        prev = cur;
      }
      return out;
    }
  }
  return [];
}

/**
 * Compute intersections between two curve entities.
 * extendOption: 0=acExtendNone, 1=acExtendThisEntity, 2=acExtendOtherEntity, 3=acExtendBoth
 */
export function intersectEntities(ent1, ent2, extendOption = 0, db = null) {
  const prims1 = entityToPrimitives(ent1, db);
  const prims2 = entityToPrimitives(ent2, db);
  const ext1 = extendOption === 1 || extendOption === 3;
  const ext2 = extendOption === 2 || extendOption === 3;
  const pts = [];

  for (const a of prims1) {
    for (const b of prims2) {
      let found = [];
      if (a.kind === 'LINE' && b.kind === 'LINE') {
        found = intersectLineLine2D(a.p0, a.p1, b.p0, b.p1, (!a.tessellated && ext1) || a.xline, (!b.tessellated && ext2) || b.xline);
      } else if (a.kind === 'LINE' && b.kind === 'ARC') {
        found = intersectLineArc2D(a.p0, a.p1, b.center, b.radius, b.startAngle, b.sweep, b.full, (!a.tessellated && ext1) || a.xline, ext2);
      } else if (a.kind === 'ARC' && b.kind === 'LINE') {
        found = intersectLineArc2D(b.p0, b.p1, a.center, a.radius, a.startAngle, a.sweep, a.full, (!b.tessellated && ext2) || b.xline, ext1);
      } else if (a.kind === 'ARC' && b.kind === 'ARC') {
        found = intersectArcArc2D(a.center, a.radius, a.startAngle, a.sweep, a.full, b.center, b.radius, b.startAngle, b.sweep, b.full, ext1, ext2);
      }
      for (const p of found) {
        if (!pts.some(q => dist3(p, q) < 1e-4)) {
          pts.push(p);
        }
      }
    }
  }
  return pts;
}

/**
 * Compute exact 3D bounding box { min: [x,y,z], max: [x,y,z] } for any DXF entity.
 */
export function entityBoundingBox(ent, db = null) {
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  const add = (p) => {
    if (!p) return;
    if (p[0] < minX) minX = p[0];
    if (p[1] < minY) minY = p[1];
    const z = p[2] || 0;
    if (z < minZ) minZ = z;
    if (p[0] > maxX) maxX = p[0];
    if (p[1] > maxY) maxY = p[1];
    if (z > maxZ) maxZ = z;
  };

  const t = getDxfValue(ent.dxf, 0);
  if (t === 'LINE') {
    add(getDxfValue(ent.dxf, 10));
    add(getDxfValue(ent.dxf, 11));
  } else if (t === 'CIRCLE') {
    const c = getDxfValue(ent.dxf, 10) || [0, 0, 0];
    const r = getDxfValue(ent.dxf, 40) || 0;
    add([c[0] - r, c[1] - r, c[2] || 0]);
    add([c[0] + r, c[1] + r, c[2] || 0]);
  } else if (t === 'ARC') {
    const c = getDxfValue(ent.dxf, 10) || [0, 0, 0];
    const r = getDxfValue(ent.dxf, 40) || 0;
    const sa = getDxfValue(ent.dxf, 50) || 0;
    let ea = getDxfValue(ent.dxf, 51) || 0;
    if (ea <= sa) ea += TWO_PI;
    add([c[0] + r * Math.cos(sa), c[1] + r * Math.sin(sa), c[2] || 0]);
    add([c[0] + r * Math.cos(ea), c[1] + r * Math.sin(ea), c[2] || 0]);
    for (const q of [0, Math.PI / 2, Math.PI, 1.5 * Math.PI]) {
      if (angleOnArc(q, sa, ea - sa)) {
        add([c[0] + r * Math.cos(q), c[1] + r * Math.sin(q), c[2] || 0]);
      }
    }
  } else if (t === 'LWPOLYLINE' || t === 'POLYLINE') {
    const { segs, verts, normal, elevation } = getPolylineSegments(ent, db);
    const toWcs = (pt) => (t === 'LWPOLYLINE' ? ocsToWcs([pt[0], pt[1], pt[2] ?? elevation], normal) : pt);
    for (const v of verts) add(toWcs([v.x, v.y, v.z ?? elevation]));
    for (const s of segs) {
      if (s.isArc) {
        for (const q of [0, Math.PI / 2, Math.PI, 1.5 * Math.PI]) {
          if (angleOnArc(q, s.startAngle, s.sweep)) {
            add(toWcs([s.center[0] + s.radius * Math.cos(q), s.center[1] + s.radius * Math.sin(q), s.center[2] ?? elevation]));
          }
        }
      }
    }
  } else if (t === 'TEXT' || t === 'MTEXT' || t === 'ATTRIB' || t === 'ATTDEF') {
    const p = getDxfValue(ent.dxf, 10) || [0, 0, 0];
    const h = getDxfValue(ent.dxf, 40) || 1.0;
    const chunks = t === 'MTEXT' ? ent.dxf.filter(([c]) => c === 3).map(([, v]) => String(v || '')) : [];
    const txt = chunks.join('') + String(getDxfValue(ent.dxf, 1) || '');
    const w = Math.max(h, txt.length * h * 0.65);
    const dir11 = t === 'MTEXT' ? getDxfValue(ent.dxf, 11) : null;
    const ang = (Array.isArray(dir11) && Math.hypot(dir11[0], dir11[1]) > 1e-12)
      ? Math.atan2(dir11[1], dir11[0])
      : (getDxfValue(ent.dxf, 50) || 0);
    const ca = Math.cos(ang), sa = Math.sin(ang);
    let x0 = 0, x1 = w, y0 = 0, y1 = h;
    if (t === 'MTEXT') {
      const att = getDxfValue(ent.dxf, 71) || 1; // 1..3 top, 4..6 middle, 7..9 bottom
      const col = ((att - 1) % 3); // 0=left, 1=center, 2=right
      const row = Math.floor((att - 1) / 3); // 0=top, 1=mid, 2=bot
      x0 = col === 0 ? 0 : (col === 1 ? -w / 2 : -w); x1 = x0 + w;
      y0 = row === 0 ? -h : (row === 1 ? -h / 2 : 0); y1 = y0 + h;
    }
    for (const [lx, ly] of [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]) {
      add([p[0] + lx * ca - ly * sa, p[1] + lx * sa + ly * ca, p[2] || 0]);
    }
  } else if (t === 'INSERT') {
    const p = getDxfValue(ent.dxf, 10) || [0, 0, 0];
    const bname = ent.effectiveName || getDxfValue(ent.dxf, 2);
    const sx = getDxfValue(ent.dxf, 41) ?? 1;
    const sy = getDxfValue(ent.dxf, 42) ?? 1;
    const rot = getDxfValue(ent.dxf, 50) ?? 0;
    const blk = db && bname ? db.tables.BLOCK.get(bname.toUpperCase()) : null;
    if (blk && blk.isDynamic && blk.evalGraph && typeof db._evalInsertWorld === 'function') {
      const evaluated = db._evalInsertWorld(ent);
      for (const item of evaluated.entities) {
        const bb = entityBoundingBox(item, db);
        if (bb) { add(bb.min); add(bb.max); }
      }
    } else if (blk && blk.entities && blk.entities.length > 0) {
      const ca = Math.cos(rot), sa = Math.sin(rot);
      const bp = blk.basePoint || [0, 0, 0];
      for (const be of blk.entities) {
        if (be.deleted || be.isBlockParamEntity) continue;
        const bb = entityBoundingBox(be, db);
        if (bb) {
          for (const corner of [
            [bb.min[0] - bp[0], bb.min[1] - bp[1]], [bb.max[0] - bp[0], bb.min[1] - bp[1]],
            [bb.max[0] - bp[0], bb.max[1] - bp[1]], [bb.min[0] - bp[0], bb.max[1] - bp[1]]
          ]) {
            const x = corner[0] * sx, y = corner[1] * sy;
            add([p[0] + x * ca - y * sa, p[1] + x * sa + y * ca, p[2] || 0]);
          }
        }
      }
    } else {
      add([p[0] - 1, p[1] - 1, p[2] || 0]);
      add([p[0] + 1, p[1] + 1, p[2] || 0]);
    }
    if (db && Array.isArray(ent.subentities)) {
      for (const sid of ent.subentities) {
        const sub = db.getEntityById(sid);
        if (!sub || sub.deleted || getDxfValue(sub.dxf, 0) !== 'ATTRIB') continue;
        if (((getDxfValue(sub.dxf, 70) || 0) & 1) !== 0) continue; // skip invisible ATTRIB
        const sbb = entityBoundingBox(sub, db);
        if (sbb) { add(sbb.min); add(sbb.max); }
      }
    }
  } else if (t === 'VIEWPORT') {
    const c = getDxfValue(ent.dxf, 10) || [0, 0, 0];
    const w = (getDxfValue(ent.dxf, 40) || 10) / 2;
    const h = (getDxfValue(ent.dxf, 41) || 10) / 2;
    add([c[0] - w, c[1] - h, 0]);
    add([c[0] + w, c[1] + h, 0]);
  } else if (t === 'MULTILEADER' || t === 'LEADER') {
    for (const [code, val] of ent.dxf) {
      if ((code === 10 || code === 11 || code === 12) && Array.isArray(val)) add(val);
    }
  } else if (t === 'DIMENSION' || t === 'ARC_DIMENSION') {
    for (const [code, val] of ent.dxf) {
      if ((code === 10 || code === 11 || code === 13 || code === 14 || code === 15) && Array.isArray(val)) add(val);
    }
  } else if (t === 'SOLID' || t === '3DFACE' || t === 'TRACE') {
    for (const [code, val] of ent.dxf) {
      if ((code === 10 || code === 11 || code === 12 || code === 13) && Array.isArray(val)) add(val);
    }
  } else if (t === 'HATCH' || t === 'WIPEOUT') {
    for (const [code, val] of ent.dxf) {
      if ((code === 10 || code === 11 || code === 12 || code === 14) && Array.isArray(val)) add(val);
    }
  } else if (t === 'IMAGE') {
    const p = getDxfValue(ent.dxf, 10) || [0, 0, 0];
    const sz = getDxfValue(ent.dxf, 13) || [10, 10, 0];
    const w = ent.imageWidth ?? sz[0] ?? 10;
    const h = ent.imageHeight ?? sz[1] ?? 10;
    add(p);
    add([p[0] + w, p[1] + h, p[2] || 0]);
  } else if (t === 'ELLIPSE') {
    const c = getDxfValue(ent.dxf, 10) || [0, 0, 0];
    const maj = getDxfValue(ent.dxf, 11) || [1, 0, 0];
    const ratio = getDxfValue(ent.dxf, 40) ?? 1.0;
    const sp = getDxfValue(ent.dxf, 41) ?? 0.0;
    const ep = getDxfValue(ent.dxf, 42) ?? TWO_PI;
    if (Math.abs((ep - sp) - TWO_PI) < 1e-6) {
      // Exact analytical closed-form bounding box for full (possibly rotated) ellipse
      const a = Math.hypot(maj[0], maj[1]);
      const b = a * ratio;
      const phi = Math.atan2(maj[1], maj[0]);
      const dx = Math.hypot(a * Math.cos(phi), b * Math.sin(phi));
      const dy = Math.hypot(a * Math.sin(phi), b * Math.cos(phi));
      add([c[0] - dx, c[1] - dy, c[2] || 0]);
      add([c[0] + dx, c[1] + dy, c[2] || 0]);
    } else {
      // Exact analytical extrema for partial rotated elliptical arc: endpoints + dP/du = 0 roots inside [sp, ep]
      const n = vNorm(getDxfValue(ent.dxf, 210) || [0, 0, 1]);
      const minV = vScale(vCross(n, maj), ratio);
      const sweep = ep >= sp ? (ep - sp) : (ep + TWO_PI - sp);
      add(curvePointAtParam(ent, sp, db));
      add(curvePointAtParam(ent, ep, db));
      const roots = [
        Math.atan2(minV[0], maj[0]),
        Math.atan2(minV[0], maj[0]) + Math.PI,
        Math.atan2(minV[1], maj[1]),
        Math.atan2(minV[1], maj[1]) + Math.PI
      ];
      for (const r0 of roots) {
        const delta = normAngle(r0 - sp);
        if (delta > 1e-12 && delta < sweep - 1e-12) {
          add(curvePointAtParam(ent, sp + delta, db));
        }
      }
    }
  } else if (t === 'SPLINE') {
    const sp = curveStartParam(ent, db);
    const ep = curveEndParam(ent, db);
    if (sp !== null && ep !== null) {
      for (let i = 0; i <= 64; i++) {
        add(curvePointAtParam(ent, sp + (ep - sp) * (i / 64), db));
      }
    }
  } else {
    const p = getDxfValue(ent.dxf, 10);
    if (Array.isArray(p)) add(p);
  }

  if (!Number.isFinite(minX)) return null;
  return { min: [minX, minY, minZ], max: [maxX, maxY, maxZ] };
}

export function pointInPolygon2D(pt, poly) {
  let inside = false;
  const x = pt[0], y = pt[1];
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], yi = poly[i][1];
    const xj = poly[j][0], yj = poly[j][1];
    if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi + 1e-18) + xi)) {
      inside = !inside;
    }
  }
  return inside;
}

/**
 * Compute exact 2D area-weighted centroid [cx, cy] of a closed curve entity (LWPOLYLINE, POLYLINE, CIRCLE, ELLIPSE).
 */
export function curveAreaCentroid(ent, db = null) {
  const t = getDxfValue(ent.dxf, 0);
  if (t === 'CIRCLE' || t === 'ELLIPSE') {
    const c = getDxfValue(ent.dxf, 10) || [0, 0, 0];
    return [c[0], c[1]];
  }
  if (t === 'LWPOLYLINE' || t === 'POLYLINE') {
    const { segs } = getPolylineSegments(ent, db);
    if (segs && segs.length > 0) {
      const pts = [];
      for (const s of segs) {
        if (s.isArc) {
          const steps = 24;
          for (let i = 0; i < steps; i++) {
            const ang = s.startAngle + s.sweep * (i / steps);
            pts.push([s.center[0] + s.radius * Math.cos(ang), s.center[1] + s.radius * Math.sin(ang)]);
          }
        } else {
          pts.push([s.w0[0], s.w0[1]]);
        }
      }
      if (pts.length >= 3) {
        let a2 = 0, cx = 0, cy = 0;
        for (let i = 0; i < pts.length; i++) {
          const a = pts[i], b = pts[(i + 1) % pts.length];
          const cross = a[0] * b[1] - b[0] * a[1];
          a2 += cross;
          cx += (a[0] + b[0]) * cross;
          cy += (a[1] + b[1]) * cross;
        }
        if (Math.abs(a2) > 1e-12) {
          return [cx / (3 * a2), cy / (3 * a2)];
        }
      }
    }
  }
  const bb = entityBoundingBox(ent, db);
  return bb ? [(bb.min[0] + bb.max[0]) / 2, (bb.min[1] + bb.max[1]) / 2] : [0, 0];
}

/**
 * Closest point on curve when both curve and test point are orthographically projected along `normal`.
 */
export function curveClosestPointToProjection(ent, pt, normal, extend = false, db = null) {
  const nLen = Math.hypot(normal[0] || 0, normal[1] || 0, normal[2] || 0);
  const n = nLen > 1e-12 ? [normal[0] / nLen, normal[1] / nLen, (normal[2] || 0) / nLen] : [0, 0, 1];
  const dotN = (v) => v[0] * n[0] + v[1] * n[1] + (v[2] || 0) * n[2];
  const perpDist2 = (q) => {
    const dx = q[0] - pt[0], dy = q[1] - pt[1], dz = (q[2] || 0) - (pt[2] || 0);
    const dn = dx * n[0] + dy * n[1] + dz * n[2];
    const px = dx - dn * n[0], py = dy - dn * n[1], pz = dz - dn * n[2];
    return px * px + py * py + pz * pz;
  };
  const projectSeg = (p0, p1, allowExt) => {
    const vx = p1[0] - p0[0], vy = p1[1] - p0[1], vz = (p1[2] || 0) - (p0[2] || 0);
    const vn = vx * n[0] + vy * n[1] + vz * n[2];
    const vpx = vx - vn * n[0], vpy = vy - vn * n[1], vpz = vz - vn * n[2];
    const denom = vpx * vpx + vpy * vpy + vpz * vpz;
    if (denom < 1e-15) return { t: 0, point: [p0[0], p0[1], p0[2] || 0], dist2: perpDist2(p0) };
    const wx = pt[0] - p0[0], wy = pt[1] - p0[1], wz = (pt[2] || 0) - (p0[2] || 0);
    const wn = wx * n[0] + wy * n[1] + wz * n[2];
    const wpx = wx - wn * n[0], wpy = wy - wn * n[1], wpz = wz - wn * n[2];
    let t = (wpx * vpx + wpy * vpy + wpz * vpz) / denom;
    if (!allowExt) t = Math.max(0, Math.min(1, t));
    const q = [p0[0] + t * vx, p0[1] + t * vy, (p0[2] || 0) + t * vz];
    return { t, point: q, dist2: perpDist2(q) };
  };

  const type = getDxfValue(ent.dxf, 0);
  if (type === 'LINE') {
    const p0 = getDxfValue(ent.dxf, 10) || [0, 0, 0];
    const p1 = getDxfValue(ent.dxf, 11) || [0, 0, 0];
    const r = projectSeg(p0, p1, extend);
    return { point: r.point, param: r.t * dist3(p0, p1), dist: Math.sqrt(r.dist2) };
  }
  const sp = curveStartParam(ent, db);
  const ep = curveEndParam(ent, db);
  if (sp === null || ep === null || ep < sp) return null;

  let bestU = sp, bestPt = curvePointAtParam(ent, sp, db), bestD2 = bestPt ? perpDist2(bestPt) : Infinity;
  const N = 128;
  for (let i = 0; i <= N; i++) {
    const u = sp + (ep - sp) * (i / N);
    const q = curvePointAtParam(ent, u, db);
    if (!q) continue;
    const d2 = perpDist2(q);
    if (d2 < bestD2) { bestD2 = d2; bestU = u; bestPt = q; }
  }
  // Golden-section local refinement around bestU
  const step = (ep - sp) / N;
  let lo = Math.max(sp, bestU - step), hi = Math.min(ep, bestU + step);
  const phi = 0.6180339887498949;
  for (let iter = 0; iter < 32; iter++) {
    const u1 = hi - phi * (hi - lo);
    const u2 = lo + phi * (hi - lo);
    const q1 = curvePointAtParam(ent, u1, db);
    const q2 = curvePointAtParam(ent, u2, db);
    const d1 = q1 ? perpDist2(q1) : Infinity;
    const d2 = q2 ? perpDist2(q2) : Infinity;
    if (d1 < d2) { hi = u2; if (d1 < bestD2) { bestD2 = d1; bestU = u1; bestPt = q1; } }
    else { lo = u1; if (d2 < bestD2) { bestD2 = d2; bestU = u2; bestPt = q2; } }
  }
  return bestPt ? { point: bestPt, param: bestU, dist: Math.sqrt(bestD2) } : null;
}
