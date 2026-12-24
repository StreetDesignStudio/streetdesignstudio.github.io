/**
 * Core AutoLISP runtime types, value helpers, and structured errors.
 * Plain ES module, zero DOM or Node dependencies.
 */

export class LispError extends Error {
  constructor(message, { file = '<eval>', line = 0, stack = [], code = 'LISP_ERROR' } = {}) {
    super(message);
    this.name = 'LispError';
    this.file = file;
    this.line = line;
    this.lispStack = stack;
    this.code = code;
  }
}

export class UnsupportedError extends LispError {
  constructor(feature, detail = '', loc = {}) {
    super(`UNSUPPORTED: ${feature}${detail ? ` — ${detail}` : ''}`, { ...loc, code: 'UNSUPPORTED' });
    this.name = 'UnsupportedError';
    this.feature = feature;
    this.detail = detail;
  }
}

export class CancelError extends LispError {
  constructor(message = 'Function cancelled', loc = {}) {
    super(message, { ...loc, code: 'CANCEL' });
    this.name = 'CancelError';
  }
}

export class ExitError extends LispError {
  constructor(message = 'quit / exit abort', loc = {}) {
    super(message, { ...loc, code: 'EXIT' });
    this.name = 'ExitError';
  }
}

export class StepLimitError extends LispError {
  constructor(limit, loc = {}) {
    super(`Execution stopped: exceeded step limit (${limit})`, { ...loc, code: 'STEP_LIMIT' });
    this.name = 'StepLimitError';
    this.limit = limit;
  }
}

// ---- Runtime Value Tagged Objects ----

export const NIL = Object.freeze({ tag: 'NIL' });

const symbolTable = new Map();
export function sym(name) {
  const key = String(name).toUpperCase();
  if (key === 'NIL') return NIL;
  let s = symbolTable.get(key);
  if (!s) {
    s = Object.freeze({ tag: 'SYM', name: key });
    symbolTable.set(key, s);
  }
  return s;
}

export const T_SYM = sym('T');
export const VLAX_TRUE = sym(':VLAX-TRUE');
export const VLAX_FALSE = sym(':VLAX-FALSE');
export const VLAX_NULL = sym(':VLAX-NULL');

export function makeInt(value) {
  // AutoLISP 32-bit signed integer semantics where representable, keep exact finite integer
  const n = Math.trunc(Number(value));
  return { tag: 'INT', value: Object.is(n, -0) ? 0 : n };
}

export function makeReal(value) {
  const n = Number(value);
  return { tag: 'REAL', value: Object.is(n, -0) ? 0.0 : n };
}

export function makeStr(value) {
  return { tag: 'STR', value: String(value) };
}

export function cons(car, cdr) {
  return { tag: 'CONS', car: car ?? NIL, cdr: cdr ?? NIL };
}

export function makeEname(id) {
  return { tag: 'ENAME', id: Number(id) };
}

export function makePickset(ids = []) {
  return { tag: 'PICKSET', ids: [...ids] };
}

export function makeVlaObject(kind, ref, meta = null) {
  return { tag: 'VLA-OBJECT', kind, ref, meta, released: false };
}

export function makeVariant(vtype, value) {
  return { tag: 'VARIANT', vtype, value };
}

export function makeSafearray(vtype, dims, data) {
  return { tag: 'SAFEARRAY', vtype, dims, data };
}

export function makeFileDesc(id) {
  return { tag: 'FILE', id };
}

export function makeSubr(name, fn, special = false) {
  return { tag: 'SUBR', name: name.toUpperCase(), fn, special };
}

export function makeUsubr(name, params, locals, body, file = '<eval>', line = 0) {
  return { tag: 'USUBR', name: name ? name.toUpperCase() : null, params, locals, body, file, line };
}

export function makeCatchError(message, unsupportedFeature = null) {
  return { tag: 'VL-CATCH-ALL-APPLY-ERROR', message: String(message), unsupportedFeature };
}

// ---- Predicates & Conversions ----

export function isNil(v) {
  return v == null || v.tag === 'NIL';
}

export function isTruthy(v) {
  return !isNil(v);
}

export function isNum(v) {
  return v != null && (v.tag === 'INT' || v.tag === 'REAL');
}

export function numVal(v, ctx = 'number') {
  if (!isNum(v)) throw new LispError(`bad argument type: numberp: ${formatLisp(v)} (${ctx})`);
  return v.value;
}

export function intVal(v, ctx = 'integer') {
  if (!v || v.tag !== 'INT') throw new LispError(`bad argument type: fixnump: ${formatLisp(v)} (${ctx})`);
  return v.value;
}

export function strVal(v, ctx = 'string') {
  if (!v || v.tag !== 'STR') throw new LispError(`bad argument type: stringp: ${formatLisp(v)} (${ctx})`);
  return v.value;
}

export function arrayToList(arr) {
  let acc = NIL;
  for (let i = arr.length - 1; i >= 0; i--) {
    acc = cons(arr[i], acc);
  }
  return acc;
}

export function listToArray(v) {
  const out = [];
  let cur = v;
  let guard = 0;
  while (cur && cur.tag === 'CONS') {
    out.push(cur.car);
    cur = cur.cdr;
    if (++guard > 1000000) throw new LispError('List cycle or excessive list length');
  }
  if (!isNil(cur)) {
    throw new LispError(`bad list (improper dotted list): ${formatLisp(v)}`);
  }
  return out;
}

export function listToArrayAllowImproper(v) {
  const items = [];
  let cur = v;
  let guard = 0;
  while (cur && cur.tag === 'CONS') {
    items.push(cur.car);
    cur = cur.cdr;
    if (++guard > 1000000) throw new LispError('List cycle or excessive list length');
  }
  return { items, tail: cur ?? NIL };
}

export function pointToJs(v, ctx = 'point') {
  if (!v || v.tag !== 'CONS') throw new LispError(`bad point value: ${formatLisp(v)} (${ctx})`);
  const arr = listToArray(v);
  if (arr.length < 2 || arr.length > 3 || !arr.every(isNum)) {
    throw new LispError(`bad point value: ${formatLisp(v)} (${ctx})`);
  }
  return [arr[0].value, arr[1].value, arr.length === 3 ? arr[2].value : 0.0];
}

export function jsToPoint(pt, force2d = false) {
  if (force2d) return arrayToList([makeReal(pt[0]), makeReal(pt[1])]);
  return arrayToList([makeReal(pt[0]), makeReal(pt[1]), makeReal(pt[2] ?? 0.0)]);
}

export function lispEqual(a, b, fuzz = 0) {
  if (a === b) return true;
  if (isNil(a) && isNil(b)) return true;
  if (isNil(a) || isNil(b)) return false;
  if (isNum(a) && isNum(b)) {
    return Math.abs(a.value - b.value) <= fuzz;
  }
  if (a.tag !== b.tag) return false;
  switch (a.tag) {
    case 'SYM': return a.name === b.name;
    case 'STR': return a.value === b.value;
    case 'ENAME': return a.id === b.id;
    case 'PICKSET': return a === b;
    case 'FILE': return a.id === b.id;
    case 'VLA-OBJECT': return a.kind === b.kind && a.ref === b.ref;
    case 'CONS': return lispEqual(a.car, b.car, fuzz) && lispEqual(a.cdr, b.cdr, fuzz);
    default: return a === b;
  }
}

export function lispEq(a, b) {
  if (a === b) return true;
  if (isNil(a) && isNil(b)) return true;
  if (isNil(a) || isNil(b)) return false;
  if (a.tag !== b.tag) return false;
  if (a.tag === 'SYM') return a.name === b.name;
  if (a.tag === 'INT') return a.value === b.value;
  if (a.tag === 'REAL') return a.value === b.value;
  if (a.tag === 'STR') return a.value === b.value;
  if (a.tag === 'ENAME') return a.id === b.id;
  if (a.tag === 'VLA-OBJECT') return a.kind === b.kind && a.ref === b.ref;
  return a === b;
}

export function lispTypeSym(v) {
  if (isNil(v)) return NIL;
  switch (v.tag) {
    case 'INT': return sym('INT');
    case 'REAL': return sym('REAL');
    case 'STR': return sym('STR');
    case 'SYM': return sym('SYM');
    case 'CONS': return sym('LIST');
    case 'ENAME': return sym('ENAME');
    case 'PICKSET': return sym('PICKSET');
    case 'FILE': return sym('FILE');
    case 'SUBR': return sym('SUBR');
    case 'USUBR': return sym('USUBR');
    case 'VLA-OBJECT': return sym('VLA-OBJECT');
    case 'VARIANT': return sym('VARIANT');
    case 'SAFEARRAY': return sym('SAFEARRAY');
    case 'VL-CATCH-ALL-APPLY-ERROR': return sym('VL-CATCH-ALL-APPLY-ERROR');
    default: return sym('SYM');
  }
}

export function formatLisp(v, princMode = false, depth = 0) {
  if (depth > 60) return '...';
  if (isNil(v)) return 'nil';
  switch (v.tag) {
    case 'SYM': return v.name;
    case 'INT': return String(v.value);
    case 'REAL': {
      const s = String(v.value);
      return /[.eE]/.test(s) ? s : `${s}.0`;
    }
    case 'STR': {
      if (princMode) return v.value;
      const esc = v.value
        .replace(/\\/g, '\\\\')
        .replace(/"/g, '\\"')
        .replace(/\n/g, '\\n')
        .replace(/\r/g, '\\r')
        .replace(/\t/g, '\\t');
      return `"${esc}"`;
    }
    case 'CONS': {
      const parts = [];
      let cur = v;
      let count = 0;
      while (cur && cur.tag === 'CONS' && count < 500) {
        parts.push(formatLisp(cur.car, princMode, depth + 1));
        cur = cur.cdr;
        count++;
      }
      if (!isNil(cur)) {
        return `(${parts.join(' ')} . ${formatLisp(cur, princMode, depth + 1)})`;
      }
      return `(${parts.join(' ')})`;
    }
    case 'ENAME': return `<Entity name: ${v.id.toString(16)}>`;
    case 'PICKSET': return `<Selection set: ${v.ids.length}>`;
    case 'VLA-OBJECT': return `#<VLA-OBJECT ${v.kind} ${v.ref}>`;
    case 'VARIANT': return `#<variant ${v.vtype} ${formatLisp(v.value, false, depth + 1)}>`;
    case 'SAFEARRAY': return `#<safearray ${v.vtype} [${v.dims.join(',')}]>`;
    case 'FILE': return `#<file ${v.id}>`;
    case 'SUBR': return `#<SUBR @${v.name}>`;
    case 'USUBR': return `#<USUBR @${v.name || 'LAMBDA'}>`;
    case 'VL-CATCH-ALL-APPLY-ERROR': return `#<%catch-all-apply-error% ${v.message}>`;
    default: return String(v);
  }
}

/**
 * Convert JS DXF pair value to AutoLISP value and vice versa.
 */
export function dxfValToLisp(code, val) {
  if (val === null || val === undefined) return NIL;
  if (val && typeof val === 'object' && val.tag) return val;
  if (Array.isArray(val)) {
    return arrayToList(val.map(n => makeReal(n)));
  }
  if (typeof val === 'string') return makeStr(val);
  if (typeof val === 'number') {
    // DXF object pointer / owner IDs (330-369: soft/hard pointer & owner IDs like 330 owner, 331 VP-frozen layer, 340 viewport clip, 350 dict entry)
    if (code >= 330 && code <= 369 && Number.isInteger(val) && val > 0) {
      return makeEname(val);
    }
    // DXF group code conventions:
    // 10-59: reals (points/angles/scales/lengths), 40-59 reals, 60-79 ints, 90-99 ints,
    // 140-149 reals, 170-179 ints, 210-239 reals, 270-299 ints/bools, 370-389 ints, 400-409 ints, 420-429 ints, 440-449 ints
    const isRealCode = (code >= 40 && code <= 59) || (code >= 140 && code <= 149) || (code >= 460 && code <= 469) || (code >= 1040 && code <= 1042) || (code >= 1010 && code <= 1033);
    if (isRealCode || !Number.isInteger(val)) return makeReal(val);
    return makeInt(val);
  }
  return NIL;
}

export function lispToDxfVal(v) {
  if (isNil(v)) return null;
  if (v.tag === 'INT' || v.tag === 'REAL') return v.value;
  if (v.tag === 'STR') return v.value;
  if (v.tag === 'ENAME') return v;
  if (v.tag === 'CONS') {
    const arr = listToArray(v);
    if (arr.every(isNum)) return arr.map(x => x.value);
    return arr.map(lispToDxfVal);
  }
  if (v.tag === 'SYM') return v.name;
  return v;
}
