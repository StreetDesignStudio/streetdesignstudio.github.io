/**
 * AutoCAD wcmatch wildcard engine and full ssget selection & DXF filter evaluator.
 * Supports:
 *   - All AutoCAD wcmatch tokens: *, ?, #, @, ., ~, [...], [~...], backtick ` escape, comma OR
 *   - Full ssget filter lists including nested -4 logical (<AND/AND>, <OR/OR>, <XOR/XOR>, <NOT/NOT>)
 *     and relational (=, /=, <>, !=, <, <=, >, >=, &, &=, *) operators
 *   - All ssget modes: _X, _I, _A, _L, _P, _W, _C, _WP, _CP, _F, _:S, _:E, _:L, _+., etc.
 * Plain ES module, zero DOM or Node dependencies.
 */
import { isNil, isNum, listToArray, LispError } from './types.mjs';
import { getDxfValue, getAllDxfValues, entityBoundingBox, pointInPolygon2D, intersectLineLine2D, intersectLineArc2D, extractLwPolyVerts, normAngle, TWO_PI } from './geometry.mjs';

// ---- AutoCAD wcmatch implementation (Autodesk AutoLISP Reference) ----

function compileSingleWcPattern(pat) {
  let negated = false;
  let i = 0;
  if (pat[0] === '~') {
    negated = true;
    i = 1;
  }
  let re = '^';
  while (i < pat.length) {
    const ch = pat[i];
    if (ch === '`' && i + 1 < pat.length) {
      re += escapeRegex(pat[i + 1]);
      i += 2;
    } else if (ch === '*') {
      re += '[\\s\\S]*';
      i++;
    } else if (ch === '?') {
      re += '[\\s\\S]';
      i++;
    } else if (ch === '#') {
      re += '[0-9]';
      i++;
    } else if (ch === '@') {
      re += '[A-Za-z]';
      i++;
    } else if (ch === '.') {
      re += '[^A-Za-z0-9]';
      i++;
    } else if (ch === '[') {
      let j = i + 1;
      let clsNeg = false;
      if (pat[j] === '~') { clsNeg = true; j++; }
      let cls = '';
      while (j < pat.length && pat[j] !== ']') {
        if (pat[j] === '`' && j + 1 < pat.length) {
          cls += escapeRegex(pat[j + 1]);
          j += 2;
        } else {
          cls += pat[j] === '\\' ? '\\\\' : pat[j];
          j++;
        }
      }
      if (j < pat.length && pat[j] === ']') {
        re += '[' + (clsNeg ? '^' : '') + cls + ']';
        i = j + 1;
      } else {
        re += '\\[';
        i++;
      }
    } else {
      re += escapeRegex(ch);
      i++;
    }
  }
  re += '$';
  return { regex: new RegExp(re), negated };
}

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Split pattern by unescaped commas (respecting backtick `).
 */
function splitWcComma(pattern) {
  const parts = [];
  let cur = '';
  for (let i = 0; i < pattern.length; i++) {
    if (pattern[i] === '`' && i + 1 < pattern.length) {
      cur += pattern[i] + pattern[i + 1];
      i++;
    } else if (pattern[i] === ',') {
      parts.push(cur);
      cur = '';
    } else {
      cur += pattern[i];
    }
  }
  parts.push(cur);
  return parts;
}

/**
 * AutoCAD wcmatch(string, pattern). Case-sensitive per Autodesk AutoLISP Reference.
 * Comma-separated patterns act as logical OR: returns true if ANY pattern matches.
 * Leading `~` negates ONLY its own comma-separated pattern (e.g. (wcmatch "Name" "~*m*,N*") => T,
 * (wcmatch "ABC" "X*,~C-L*") => T).
 */
export function wcmatch(str, pattern) {
  const s = String(str);
  const clauses = splitWcComma(String(pattern)).map(compileSingleWcPattern);
  return clauses.some(c => (c.negated ? !c.regex.test(s) : c.regex.test(s)));
}

// ---- ssget DXF Filter Evaluator ----

function compareRel(op, actual, target) {
  const ops = String(op).split(',');
  if (Array.isArray(actual) && Array.isArray(target)) {
    // Point relational comparison component-by-component (e.g. ">,>,*")
    for (let i = 0; i < Math.min(actual.length, target.length); i++) {
      const compOp = (ops[i] || ops[0] || '=').trim();
      if (compOp === '*') continue;
      if (!compareScalar(compOp, actual[i], target[i])) return false;
    }
    return true;
  }
  return compareScalar(op.trim(), actual, target);
}

function compareScalar(op, a, b) {
  if (typeof a === 'number' && typeof b === 'number') {
    const eps = 1e-9;
    switch (op) {
      case '=': case '==': return Math.abs(a - b) <= eps;
      case '/=': case '<>': case '!=': return Math.abs(a - b) > eps;
      case '<': return a < b - eps;
      case '<=': return a <= b + eps;
      case '>': return a > b + eps;
      case '>=': return a >= b - eps;
      case '&': return (Math.trunc(a) & Math.trunc(b)) !== 0;
      case '&=': return (Math.trunc(a) & Math.trunc(b)) === Math.trunc(b);
      case '*': return true;
      default: return Math.abs(a - b) <= eps;
    }
  }
  if (typeof a === 'string' && typeof b === 'string') {
    const eq = wcmatch(a.toUpperCase(), b.toUpperCase());
    if (op === '/=' || op === '<>' || op === '!=') return !eq;
    return eq;
  }
  return a === b;
}

function parseFilterAst(filterLisp) {
  if (isNil(filterLisp)) return null;
  const unwrap = (node) => {
    if (!node || isNil(node)) return null;
    if (node.tag === 'STR' || isNum(node)) return node.value;
    if (node.tag === 'CONS') return listToArray(node).map(unwrap);
    return node;
  };
  const items = listToArray(filterLisp);
  const pairs = items.map(it => {
    if (!it || it.tag !== 'CONS' || !isNum(it.car)) {
      throw new LispError('bad ssget filter list item');
    }
    return { code: it.car.value, val: unwrap(it.cdr) };
  });

  let pos = 0;
  function parseGroup(endToken = null) {
    const nodes = [];
    while (pos < pairs.length) {
      const p = pairs[pos];
      if (p.code === -4) {
        const s = String(p.val).trim().toUpperCase();
        if (endToken && s === endToken) {
          pos++;
          return nodes;
        }
        if (s === '<AND' || s === '<OR' || s === '<XOR' || s === '<NOT') {
          pos++;
          const op = s.slice(1);
          const children = parseGroup(op + '>');
          nodes.push({ kind: op, children });
          continue;
        }
        // Relational operator applying to next pair
        pos++;
        const next = pairs[pos++];
        if (!next) throw new LispError(`ssget filter: missing operand after (-4 . "${p.val}")`);
        nodes.push({ kind: 'TEST', code: next.code, target: next.val, rel: s });
        continue;
      }
      pos++;
      nodes.push({ kind: 'TEST', code: p.code, target: p.val, rel: '=' });
    }
    return nodes;
  }

  return { kind: 'AND', children: parseGroup(null) };
}

function matchTest(ent, test) {
  const { code, target, rel } = test;
  if (code === -3) {
    // Xdata appid filter
    if (!ent.xdata || ent.xdata.size === 0) return false;
    const wanted = Array.isArray(target) ? target.map(x => (Array.isArray(x) ? x[0] : x)) : [target];
    return wanted.some(app => {
      for (const k of ent.xdata.keys()) {
        if (wcmatch(k.toUpperCase(), String(app).toUpperCase())) return true;
      }
      return false;
    });
  }

  const values = getAllDxfValues(ent.dxf, code);
  // AutoCAD implicit defaults for omitted DXF codes
  if (values.length === 0) {
    if (code === 62) values.push(256); // ByLayer
    else if (code === 6) values.push('BYLAYER');
    else if (code === 67) values.push(ent.space && ent.space.toUpperCase() !== 'MODEL' ? 1 : 0);
    else if (code === 410) values.push(ent.space || 'Model');
    else if (code === 70 || code === 71 || code === 72 || code === 73) values.push(0);
    else if (code === 43 || code === 50 || code === 38 || code === 39) values.push(0.0);
    else if (code === 48) values.push(1.0);
    else if (code === 370) values.push(-1);
    else if (code === 210) values.push([0, 0, 1]);
    else return false;
  }

  for (const actual of values) {
    if (typeof actual === 'string' && typeof target === 'string') {
      // AutoCAD DXF type/layer/block/linetype/text string matching in ssget is case-insensitive with wcmatch wildcards
      const matched = wcmatch(actual.toUpperCase(), target.toUpperCase());
      if (rel === '/=' || rel === '<>' || rel === '!=') {
        if (!matched) return true;
      } else {
        if (matched) return true;
      }
    } else if (compareRel(rel, actual, target)) {
      return true;
    }
  }
  return false;
}

function evalFilterNode(ent, node) {
  if (!node) return true;
  switch (node.kind) {
    case 'TEST': return matchTest(ent, node);
    case 'AND': return node.children.every(c => evalFilterNode(ent, c));
    case 'OR': return node.children.some(c => evalFilterNode(ent, c));
    case 'NOT': return node.children.length === 0 ? true : !evalFilterNode(ent, node.children[0]);
    case 'XOR': {
      let count = 0;
      for (const c of node.children) if (evalFilterNode(ent, c)) count++;
      return count === 1;
    }
    default: return true;
  }
}

export function compileFilter(filterLisp) {
  if (isNil(filterLisp)) return () => true;
  const ast = parseFilterAst(filterLisp);
  return (ent) => evalFilterNode(ent, ast);
}

// ---- Spatial Geometry Tests for W, C, WP, CP, F, Point-pick ----

function getLinearSegments(ent) {
  const type = getDxfValue(ent.dxf, 0);
  if (type === 'LINE') {
    const p1 = getDxfValue(ent.dxf, 10), p2 = getDxfValue(ent.dxf, 11);
    return (p1 && p2) ? [[p1, p2]] : null;
  }
  if (type === 'LWPOLYLINE') {
    const { verts, closed } = extractLwPolyVerts(ent.dxf);
    if (verts.length < 2) return null;
    if (verts.some(v => Math.abs(v.bulge || 0) > 1e-6)) return null; // bulged arcs fall back to bbox
    const segs = [];
    for (let i = 0; i < verts.length - 1; i++) segs.push([[verts[i].x, verts[i].y], [verts[i + 1].x, verts[i + 1].y]]);
    if (closed && verts.length > 2) segs.push([[verts[verts.length - 1].x, verts[verts.length - 1].y], [verts[0].x, verts[0].y]]);
    return segs;
  }
  return null;
}

export function entityInBox(ent, p1, p2, crossing, db) {
  const bb = entityBoundingBox(ent, db);
  if (!bb) return false;
  const minX = Math.min(p1[0], p2[0]), maxX = Math.max(p1[0], p2[0]);
  const minY = Math.min(p1[1], p2[1]), maxY = Math.max(p1[1], p2[1]);
  if (crossing) {
    if (bb.max[0] < minX - 1e-9 || bb.min[0] > maxX + 1e-9 || bb.max[1] < minY - 1e-9 || bb.min[1] > maxY + 1e-9) return false;
    // Exact geometric crossing check for CIRCLE, ARC, LINE, and straight LWPOLYLINE so empty interiors/corners don't false-hit!
    const et = getDxfValue(ent.dxf, 0);
    if (et === 'CIRCLE') {
      const c = getDxfValue(ent.dxf, 10) || [0, 0, 0];
      const r = getDxfValue(ent.dxf, 40) || 0;
      const nx = Math.max(minX, Math.min(c[0], maxX));
      const ny = Math.max(minY, Math.min(c[1], maxY));
      const dMin = Math.hypot(c[0] - nx, c[1] - ny);
      const dMax = Math.max(
        Math.hypot(c[0] - minX, c[1] - minY), Math.hypot(c[0] - maxX, c[1] - minY),
        Math.hypot(c[0] - maxX, c[1] - maxY), Math.hypot(c[0] - minX, c[1] - maxY)
      );
      const circleInsideBox = (c[0] - r >= minX - 1e-9 && c[0] + r <= maxX + 1e-9 && c[1] - r >= minY - 1e-9 && c[1] + r <= maxY + 1e-9);
      return circleInsideBox || (dMin <= r + 1e-9 && dMax >= r - 1e-9);
    }
    if (et === 'ARC') {
      const c = getDxfValue(ent.dxf, 10) || [0, 0, 0];
      const r = getDxfValue(ent.dxf, 40) || 0;
      const sa = getDxfValue(ent.dxf, 50) || 0;
      let ea = getDxfValue(ent.dxf, 51) || 0;
      const sweep = ea <= sa ? (ea + TWO_PI - sa) : (ea - sa);
      const inB = (pt) => pt[0] >= minX - 1e-9 && pt[0] <= maxX + 1e-9 && pt[1] >= minY - 1e-9 && pt[1] <= maxY + 1e-9;
      if (inB([c[0] + r * Math.cos(sa), c[1] + r * Math.sin(sa)]) || inB([c[0] + r * Math.cos(sa + sweep), c[1] + r * Math.sin(sa + sweep)])) return true;
      const boxEdges = [
        [[minX, minY], [maxX, minY]], [[maxX, minY], [maxX, maxY]],
        [[maxX, maxY], [minX, maxY]], [[minX, maxY], [minX, minY]]
      ];
      for (const [e0, e1] of boxEdges) {
        if (intersectLineArc2D(e0, e1, c, r, sa, sweep, false, false, false).length > 0) return true;
      }
      return false;
    }
    const segs = getLinearSegments(ent);
    if (segs) {
      const boxEdges = [
        [[minX, minY], [maxX, minY]], [[maxX, minY], [maxX, maxY]],
        [[maxX, maxY], [minX, maxY]], [[minX, maxY], [minX, minY]]
      ];
      const inB = (pt) => pt[0] >= minX - 1e-9 && pt[0] <= maxX + 1e-9 && pt[1] >= minY - 1e-9 && pt[1] <= maxY + 1e-9;
      for (const [a, b] of segs) {
        if (inB(a) || inB(b)) return true;
        for (const [c, d] of boxEdges) {
          if (intersectLineLine2D(a, b, c, d).length > 0) return true;
        }
      }
      return false;
    }
    return true;
  }
  return bb.min[0] >= minX - 1e-9 && bb.max[0] <= maxX + 1e-9 &&
         bb.min[1] >= minY - 1e-9 && bb.max[1] <= maxY + 1e-9;
}

export function entityInPolygon(ent, poly, crossing, db) {
  const bb = entityBoundingBox(ent, db);
  if (!bb) return false;
  const corners = [
    [bb.min[0], bb.min[1]], [bb.max[0], bb.min[1]],
    [bb.max[0], bb.max[1]], [bb.min[0], bb.max[1]]
  ];
  if (!crossing) {
    return corners.every(c => pointInPolygon2D(c, poly));
  }
  const et = getDxfValue(ent.dxf, 0);
  if (et === 'CIRCLE') {
    const c = getDxfValue(ent.dxf, 10) || [0, 0, 0];
    const r = getDxfValue(ent.dxf, 40) || 0;
    let minEdgeDist = Infinity;
    for (let j = 0; j < poly.length; j++) {
      const p0 = poly[j], p1 = poly[(j + 1) % poly.length];
      const dx = p1[0] - p0[0], dy = p1[1] - p0[1];
      const len2 = dx * dx + dy * dy;
      const t = len2 < 1e-12 ? 0 : Math.max(0, Math.min(1, ((c[0] - p0[0]) * dx + (c[1] - p0[1]) * dy) / len2));
      const dMin = Math.hypot(c[0] - (p0[0] + t * dx), c[1] - (p0[1] + t * dy));
      const dMax = Math.max(Math.hypot(c[0] - p0[0], c[1] - p0[1]), Math.hypot(c[0] - p1[0], c[1] - p1[1]));
      if (dMin < minEdgeDist) minEdgeDist = dMin;
      if (dMin <= r + 1e-9 && dMax >= r - 1e-9) return true; // polygon edge crosses circle perimeter
    }
    // Circle strictly inside polygon (center inside & polygon does not lie strictly inside circle)
    return pointInPolygon2D([c[0], c[1]], poly) && minEdgeDist >= r - 1e-9;
  }
  if (et === 'ARC') {
    const c = getDxfValue(ent.dxf, 10) || [0, 0, 0];
    const r = getDxfValue(ent.dxf, 40) || 0;
    const sa = getDxfValue(ent.dxf, 50) || 0;
    const ea = getDxfValue(ent.dxf, 51) || 0;
    const sweep = ea <= sa ? (ea + TWO_PI - sa) : (ea - sa);
    if (pointInPolygon2D([c[0] + r * Math.cos(sa), c[1] + r * Math.sin(sa)], poly)) return true;
    if (pointInPolygon2D([c[0] + r * Math.cos(sa + sweep), c[1] + r * Math.sin(sa + sweep)], poly)) return true;
    for (let j = 0; j < poly.length; j++) {
      if (intersectLineArc2D(poly[j], poly[(j + 1) % poly.length], c, r, sa, sweep, false, false, false).length > 0) return true;
    }
    return false;
  }
  if (corners.some(c => pointInPolygon2D(c, poly))) return true;
  if (poly.some(p => p[0] >= bb.min[0] && p[0] <= bb.max[0] && p[1] >= bb.min[1] && p[1] <= bb.max[1])) return true;
  // Check bounding box edges against polygon edges
  for (let i = 0; i < 4; i++) {
    const a = corners[i], b = corners[(i + 1) % 4];
    for (let j = 0; j < poly.length; j++) {
      const c = poly[j], d = poly[(j + 1) % poly.length];
      if (intersectLineLine2D(a, b, c, d).length > 0) return true;
    }
  }
  return false;
}

export function entityHitByFence(ent, pts, db) {
  const bb = entityBoundingBox(ent, db);
  if (!bb) return false;
  if (getDxfValue(ent.dxf, 0) === 'CIRCLE') {
    const c = getDxfValue(ent.dxf, 10) || [0, 0, 0];
    const r = getDxfValue(ent.dxf, 40) || 0;
    for (let s = 0; s < pts.length - 1; s++) {
      const p0 = pts[s], p1 = pts[s + 1];
      const dx = p1[0] - p0[0], dy = p1[1] - p0[1];
      const len2 = dx * dx + dy * dy;
      const t = len2 < 1e-12 ? 0 : Math.max(0, Math.min(1, ((c[0] - p0[0]) * dx + (c[1] - p0[1]) * dy) / len2));
      const dMin = Math.hypot(c[0] - (p0[0] + t * dx), c[1] - (p0[1] + t * dy));
      const dMax = Math.max(Math.hypot(c[0] - p0[0], c[1] - p0[1]), Math.hypot(c[0] - p1[0], c[1] - p1[1]));
      if (dMin <= r + 1e-9 && dMax >= r - 1e-9) return true;
    }
    return false;
  }
  if (getDxfValue(ent.dxf, 0) === 'ARC') {
    const c = getDxfValue(ent.dxf, 10) || [0, 0, 0];
    const r = getDxfValue(ent.dxf, 40) || 0;
    const sa = getDxfValue(ent.dxf, 50) || 0;
    const ea = getDxfValue(ent.dxf, 51) || 0;
    const sweep = ea <= sa ? (ea + TWO_PI - sa) : (ea - sa);
    for (let s = 0; s < pts.length - 1; s++) {
      if (intersectLineArc2D(pts[s], pts[s + 1], c, r, sa, sweep, false, false, false).length > 0) return true;
    }
    return false;
  }
  const segs = getLinearSegments(ent);
  if (segs) {
    const segsTouchOrOverlap = (p0, p1, a, b) => {
      if (intersectLineLine2D(p0, p1, a, b).length > 0) return true;
      // Collinear overlapping segments (cross product ~ 0 and bounding intervals overlap)
      const dx = p1[0] - p0[0], dy = p1[1] - p0[1];
      const len = Math.hypot(dx, dy);
      if (len < 1e-12) return false;
      const cA = Math.abs((a[0] - p0[0]) * dy - (a[1] - p0[1]) * dx) / len;
      const cB = Math.abs((b[0] - p0[0]) * dy - (b[1] - p0[1]) * dx) / len;
      if (cA <= 1e-7 && cB <= 1e-7) {
        const minX1 = Math.min(p0[0], p1[0]) - 1e-7, maxX1 = Math.max(p0[0], p1[0]) + 1e-7;
        const minY1 = Math.min(p0[1], p1[1]) - 1e-7, maxY1 = Math.max(p0[1], p1[1]) + 1e-7;
        const minX2 = Math.min(a[0], b[0]), maxX2 = Math.max(a[0], b[0]);
        const minY2 = Math.min(a[1], b[1]), maxY2 = Math.max(a[1], b[1]);
        if (maxX1 >= minX2 && maxX2 >= minX1 && maxY1 >= minY2 && maxY2 >= minY1) return true;
      }
      return false;
    };
    for (let s = 0; s < pts.length - 1; s++) {
      const p0 = pts[s], p1 = pts[s + 1];
      for (const [a, b] of segs) {
        if (segsTouchOrOverlap(p0, p1, a, b)) return true;
      }
    }
    return false;
  }
  const corners = [
    [bb.min[0], bb.min[1]], [bb.max[0], bb.min[1]],
    [bb.max[0], bb.max[1]], [bb.min[0], bb.max[1]]
  ];
  for (let s = 0; s < pts.length - 1; s++) {
    const p0 = pts[s], p1 = pts[s + 1];
    // Endpoint inside bbox
    for (const p of [p0, p1]) {
      if (p[0] >= bb.min[0] && p[0] <= bb.max[0] && p[1] >= bb.min[1] && p[1] <= bb.max[1]) return true;
    }
    for (let i = 0; i < 4; i++) {
      if (intersectLineLine2D(p0, p1, corners[i], corners[(i + 1) % 4]).length > 0) return true;
    }
  }
  return false;
}

export function entityNearPoint(ent, pt, tol, db) {
  const bb = entityBoundingBox(ent, db);
  if (!bb) return false;
  return pt[0] >= bb.min[0] - tol && pt[0] <= bb.max[0] + tol &&
         pt[1] >= bb.min[1] - tol && pt[1] <= bb.max[1] + tol;
}

/**
 * Parse ssget mode string such as "_X", "_I", "_+.:E:S:L", "_W", "_C", "_CP", "_WP", "_F", "_A", "_L", "_P".
 */
export function parseSsgetMode(rawMode) {
  const s = String(rawMode || '').toUpperCase().replace(/^_+/, '');
  const flags = {
    allDb: false,        // X
    allNonFrozen: false, // A
    implied: false,      // I
    last: false,         // L
    previous: false,     // P
    window: false,       // W
    crossing: false,     // C
    box: false,          // B (auto W when p2.x >= p1.x, C when p2.x < p1.x)
    wPoly: false,        // WP
    cPoly: false,        // CP
    fence: false,        // F
    single: false,       // :S
    excludeLocked: false,// :L
    singlePickPoint: false, // :E or +.
    interactive: false
  };

  if (s.includes(':S')) flags.single = true;
  if (s.includes(':L')) flags.excludeLocked = true;
  if (s.includes(':E') || s.includes('+.')) flags.singlePickPoint = true;

  const base = s.split(':')[0].replace(/^\+\.?/, '');
  if (base === 'X') flags.allDb = true;
  else if (base === 'A') flags.allNonFrozen = true;
  else if (base === 'I') flags.implied = true;
  else if (base === 'L') flags.last = true;
  else if (base === 'P') flags.previous = true;
  else if (base === 'W') flags.window = true;
  else if (base === 'C') flags.crossing = true;
  else if (base === 'B') flags.box = true;
  else if (base === 'WP') flags.wPoly = true;
  else if (base === 'CP') flags.cPoly = true;
  else if (base === 'F') flags.fence = true;
  else flags.interactive = true;
  return flags;
}
