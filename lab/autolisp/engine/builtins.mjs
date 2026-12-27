/**
 * Complete AutoLISP core, database, selection, interaction, DCL, DIESEL menucmd,
 * and Visual LISP (vl-*) built-in function library.
 * Verified against Autodesk's AutoCAD Developer & ObjectARX AutoLISP Reference.
 * Plain ES module, zero DOM or Node dependencies.
 */
import {
  NIL, T_SYM, sym, makeInt, makeReal, makeStr, cons, arrayToList, listToArray,
  listToArrayAllowImproper, makeEname, makePickset, makeFileDesc, makeCatchError,
  isNil, isTruthy, isNum, numVal, intVal, strVal, pointToJs, jsToPoint,
  lispEqual, lispEq, lispTypeSym, formatLisp, LispError, UnsupportedError, CancelError, ExitError, StepLimitError
} from './types.mjs';
import {
  TWO_PI, getDxfValue, dist3, dist2, ucsToWcs, wcsToUcs, ocsToWcs, wcsToOcs,
  intersectLineLine2D, intersectEntities, entityBoundingBox, normAngle, extractLwPolyVerts, bulgeArcInfo, curveClosestPointTo,
  curveStartParam, curveEndParam, curvePointAtParam, curveDistAtParam, curveArea
} from './geometry.mjs';
import {
  wcmatch, compileFilter, parseSsgetMode, entityInBox, entityInPolygon, entityHitByFence, entityNearPoint
} from './selection.mjs';
import { filenameDirectory, filenameBase, filenameExtension } from './vfs.mjs';
import { executeNativeCommand, evalCalExpr } from './commands.mjs';
import { explodeEntityToDb } from './activex.mjs';
import { fireReactors, fireObjectReactors } from './reactors.mjs';
import { readOne } from './reader.mjs';

function makeRealOrInt(val, isFloat) {
  return isFloat ? makeReal(val) : makeInt(val);
}

function gcdInt(a, b) {
  a = Math.abs(Math.trunc(a));
  b = Math.abs(Math.trunc(b));
  while (b !== 0) { const t = a % b; a = b; b = t; }
  return a || 1;
}

function formatFraction(absVal, prec) {
  const denom = 1 << Math.max(0, Math.min(8, prec));
  const scaled = Math.round(absVal * denom);
  const whole = Math.floor(scaled / denom);
  const rem = scaled % denom;
  if (rem === 0) return String(whole);
  const g = gcdInt(rem, denom);
  const num = rem / g, den = denom / g;
  return whole > 0 ? `${whole} ${num}/${den}` : `${num}/${den}`;
}

/**
 * AutoLISP (rtos number [mode [precision]]) — all 5 official AutoCAD linear modes:
 * 1=Scientific, 2=Decimal, 3=Engineering, 4=Architectural, 5=Fractional.
 */
function formatRtos(val, mode = 2, prec = 4, dimzin = 0) {
  const n = Number(val);
  const p = Math.max(0, Math.min(12, Math.trunc(prec)));
  const sign = n < 0 ? '-' : '';
  const abs = Math.abs(n);
  if (mode === 1) return n.toExponential(p).toUpperCase();
  if (mode === 3) {
    // Engineering feet-decimal inches
    const feet = Math.floor(abs / 12);
    const inches = abs - feet * 12;
    return `${sign}${feet}'-${inches.toFixed(p)}"`;
  }
  if (mode === 4) {
    // Architectural feet-fractional inches (binary denominator 2^prec)
    const denom = 1 << Math.max(0, Math.min(8, p));
    const totalTicks = Math.round(abs * denom);
    const totalInches = Math.floor(totalTicks / denom);
    const remTicks = totalTicks % denom;
    const feet = Math.floor(totalInches / 12);
    const remInches = totalInches % 12;
    let inchStr;
    if (remTicks === 0) {
      inchStr = `${remInches}"`;
    } else {
      const g = gcdInt(remTicks, denom);
      const frac = `${remTicks / g}/${denom / g}`;
      inchStr = remInches > 0 ? `${remInches} ${frac}"` : `${frac}"`;
    }
    return `${sign}${feet}'-${inchStr}`;
  }
  if (mode === 5) {
    return `${sign}${formatFraction(abs, p)}`;
  }
  // Mode 2 (Decimal) with DIMZIN bit 4 (suppress leading zero) and bit 8 (suppress trailing zeros)
  let s = n.toFixed(p);
  if (s === '-0' || /^-0\.0+$/.test(s)) s = s.slice(1);
  if ((dimzin & 8) && s.includes('.')) {
    s = s.replace(/0+$/, '').replace(/\.$/, '');
  }
  if (dimzin & 4) {
    if (s.startsWith('0.')) s = s.slice(1);
    else if (s.startsWith('-0.')) s = '-' + s.slice(2);
  }
  return s === '' || s === '-' ? '0' : s;
}

function formatDms(absDeg, prec) {
  const d = Math.floor(absDeg + 1e-12);
  const mFull = Math.max(0, (absDeg - d) * 60);
  const m = Math.floor(mFull + 1e-12);
  const s = Math.max(0, (mFull - m) * 60);
  if (prec <= 0) return `${Math.round(absDeg)}d`;
  if (prec <= 2) {
    const mRnd = Math.round(mFull);
    if (mRnd >= 60) return `${d + 1}d0'`;
    return `${d}d${mRnd}'`;
  }
  const secPrec = Math.max(0, Math.min(8, prec - 4));
  const sStr = s.toFixed(secPrec);
  return `${d}d${m}'${sStr}"`;
}

/**
 * AutoLISP (angtos angle [mode [precision]]) — all 5 official AutoCAD angular modes:
 * 0=Decimal degrees, 1=DMS, 2=Grads, 3=Radians, 4=Surveyor's units.
 */
function formatAngtos(rad, mode = 0, prec = 4) {
  const p = Math.max(0, Math.min(12, Math.trunc(prec)));
  const deg = (rad * 180) / Math.PI;
  if (mode === 3) return Number(rad).toFixed(p); // Radians
  if (mode === 2) return ((rad * 200) / Math.PI).toFixed(p) + 'g'; // Grads
  if (mode === 1) {
    return `${deg < 0 ? '-' : ''}${formatDms(Math.abs(deg), p)}`;
  }
  if (mode === 4) {
    // Surveyor's bearings: 0° = East, 90° = North, 180° = West, 270° = South
    const norm = ((deg % 360) + 360) % 360;
    const eps = 1e-7;
    if (Math.abs(norm) < eps || Math.abs(norm - 360) < eps) return 'E';
    if (Math.abs(norm - 90) < eps) return 'N';
    if (Math.abs(norm - 180) < eps) return 'W';
    if (Math.abs(norm - 270) < eps) return 'S';
    if (norm < 90) return `N ${formatDms(90 - norm, p)} E`;
    if (norm < 180) return `N ${formatDms(norm - 90, p)} W`;
    if (norm < 270) return `S ${formatDms(270 - norm, p)} W`;
    return `S ${formatDms(norm - 270, p)} E`;
  }
  return deg.toFixed(p);
}

/**
 * AutoLISP (angtof string [mode]) — parses all 5 AutoCAD angular formats + explicit unit suffixes.
 */
function parseAngtof(str, mode = 0) {
  const s = String(str || '').trim();
  if (!s) return null;
  // Surveyor's units: N, S, E, W or N/S <deg/dms> E/W
  const u = s.toUpperCase();
  if (u === 'E') return 0.0;
  if (u === 'N') return Math.PI / 2;
  if (u === 'W') return Math.PI;
  if (u === 'S') return (3 * Math.PI) / 2;
  const surv = u.match(/^([NS])\s*([0-9.]+)(?:[D°](?:\s*([0-9.]+)')?(?:\s*([0-9.]+)")?)?\s*([EW])$/);
  if (surv) {
    const ns = surv[1], ew = surv[5];
    const deg = (parseFloat(surv[2]) || 0) + (parseFloat(surv[3]) || 0) / 60 + (parseFloat(surv[4]) || 0) / 3600;
    if (deg < 0 || deg > 90 + 1e-9) return null;
    let acDeg;
    if (ns === 'N' && ew === 'E') acDeg = 90 - deg;
    else if (ns === 'N' && ew === 'W') acDeg = 90 + deg;
    else if (ns === 'S' && ew === 'W') acDeg = 270 - deg;
    else acDeg = 270 + deg;
    return (acDeg * Math.PI) / 180;
  }
  // Explicit suffix overrides: r (radians), g (grads)
  if (/^[+-]?(?:\d+\.?\d*|\.\d+)[rR]$/.test(s)) {
    const v = parseFloat(s.slice(0, -1));
    return Number.isFinite(v) ? v : null;
  }
  if (/^[+-]?(?:\d+\.?\d*|\.\d+)[gG]$/.test(s)) {
    const v = parseFloat(s.slice(0, -1));
    return Number.isFinite(v) ? (v * Math.PI) / 200 : null;
  }
  // DMS format: e.g. 45d30'15" or 45°30'15" or -12d30' or 90d
  const dms = s.match(/^([+-]?)(\d+(?:\.\d+)?)[dD°](?:(\d+(?:\.\d+)?)'(?:(\d+(?:\.\d+)?)"?)?)?$/);
  if (dms) {
    const sign = dms[1] === '-' ? -1 : 1;
    const deg = (parseFloat(dms[2]) || 0) + (parseFloat(dms[3]) || 0) / 60 + (parseFloat(dms[4]) || 0) / 3600;
    return sign * (deg * Math.PI) / 180;
  }
  // Plain numeric interpreted according to mode (0/1=deg, 2=grads, 3=radians, 4=deg)
  if (/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(s)) {
    const v = parseFloat(s);
    if (!Number.isFinite(v)) return null;
    if (mode === 3) return v;
    if (mode === 2) return (v * Math.PI) / 200;
    return (v * Math.PI) / 180;
  }
  return null;
}

/**
 * AutoLISP (distof string [mode]) — parses Decimal, Scientific, Engineering, Architectural & Fractional strings.
 */
function parseDistof(str) {
  const s = String(str || '').trim();
  if (!s) return null;
  if (/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(s)) {
    const v = parseFloat(s);
    return Number.isFinite(v) ? v : null;
  }
  // Standalone fraction or mixed number (with space or hyphen and optional "), e.g. "3/8", "6 3/4", "6-3/4", "-6 1/2\""
  const frac = s.match(/^([+-]?)(?:(\d+)[\s-]+)?(\d+)\/(\d+)"?$/);
  if (frac) {
    const den = parseFloat(frac[4]);
    if (!den) return null;
    const sign = frac[1] === '-' ? -1 : 1;
    return sign * ((parseFloat(frac[2]) || 0) + (parseFloat(frac[3]) || 0) / den);
  }
  // Plain inches with quote: e.g. 6.5", .5", -.25"
  const inchOnly = s.match(/^([+-]?(?:\d+(?:\.\d+)?|\.\d+))"$/);
  if (inchOnly) return parseFloat(inchOnly[1]);
  // Architectural / Engineering feet-inches: e.g. 12'-6 1/2", 12'-6-1/2", -1'-6 1/2", 12'-6.5", 12'-1/2", 12'
  const arch = s.match(/^([+-]?)(\d+(?:\.\d+)?)'(?:-?\s*(?:(\d+(?:\.\d+)?)(?:[\s-]+(\d+)\/(\d+))?|(\d+)\/(\d+))?"?)?$/);
  if (arch) {
    const sign = arch[1] === '-' ? -1 : 1;
    const ft = parseFloat(arch[2]) || 0;
    let inch = parseFloat(arch[3]) || 0;
    if (arch[4] && arch[5]) {
      const den = parseFloat(arch[5]);
      if (!den) return null;
      inch += (parseFloat(arch[4]) || 0) / den;
    } else if (arch[6] && arch[7]) {
      const den = parseFloat(arch[7]);
      if (!den) return null;
      inch += (parseFloat(arch[6]) || 0) / den;
    }
    return sign * (ft * 12 + inch);
  }
  return null;
}

/**
 * DIESEL expression evaluator for (menucmd "M=$(edtime,$(getvar,date),YYYY-MO-DD HH:MM)")
 */
function splitDieselArgs(argStr) {
  const parts = [];
  let cur = '', inQ = false;
  for (let i = 0; i < argStr.length; i++) {
    const ch = argStr[i];
    if (ch === '"') {
      if (inQ && argStr[i + 1] === '"') { cur += '"'; i++; }
      else inQ = !inQ;
    } else if (ch === ',' && !inQ) {
      parts.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  parts.push(cur);
  return parts;
}

function evalDiesel(expr, db, session = null) {
  let s = String(expr || '');
  if (s.startsWith('M=') || s.startsWith('m=')) s = s.slice(2);
  // Evaluate innermost $(fn,args...) recursively (complete official Autodesk DIESEL function table)
  for (let guard = 0; guard < 64; guard++) {
    const m = s.match(/\$\(([a-zA-Z0-9_+\-*/=<>!]+),([^()$]*)\)/);
    if (!m) break;
    const fn = m[1].toLowerCase();
    const parts = splitDieselArgs(m[2]);
    let rep = '';
    if (fn === 'getvar') {
      const v = db.getSysvar(parts[0].trim());
      rep = v !== undefined ? (Array.isArray(v) ? v.join(',') : String(v)) : '';
    } else if (fn === 'getenv') {
      const key = parts[0].trim();
      rep = session?.envVars?.get(key) ?? session?.envVars?.get(key.toUpperCase()) ?? '';
    } else if (fn === 'edtime') {
      const jul = parseFloat(parts[0]);
      const fmt = parts.slice(1).join(',');
      const ms = Number.isFinite(jul) && jul > 1000 ? (jul - 2440587.5) * 86400000 : db._nowDate().getTime();
      const d = new Date(ms);
      const pad2 = n => String(n).padStart(2, '0');
      const monthsShort = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      const monthsFull = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
      const daysShort = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      const daysFull = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
      const hr24 = d.getHours();
      const hasAmPm = /\b(?:am\/pm|a\/p)\b/i.test(fmt);
      const hrDisp = hasAmPm ? ((hr24 % 12) || 12) : hr24;
      rep = fmt.replace(/YYYY|YY|MONTH|MON|MO|DDDD|DDD|DD|D|HH|H|MM|MSEC|SS|AM\/PM|am\/pm|A\/P|a\/p|M/g, (tok) => {
        switch (tok) {
          case 'YYYY': return String(d.getFullYear());
          case 'YY': return String(d.getFullYear()).slice(-2);
          case 'MONTH': return monthsFull[d.getMonth()];
          case 'MON': return monthsShort[d.getMonth()];
          case 'MO': return pad2(d.getMonth() + 1);
          case 'M': return String(d.getMonth() + 1);
          case 'DDDD': return daysFull[d.getDay()];
          case 'DDD': return daysShort[d.getDay()];
          case 'DD': return pad2(d.getDate());
          case 'D': return String(d.getDate());
          case 'HH': return pad2(hrDisp);
          case 'H': return String(hrDisp);
          case 'MM': return pad2(d.getMinutes());
          case 'SS': return pad2(d.getSeconds());
          case 'MSEC': return String(d.getMilliseconds()).padStart(3, '0');
          case 'AM/PM': return hr24 >= 12 ? 'PM' : 'AM';
          case 'am/pm': return hr24 >= 12 ? 'pm' : 'am';
          case 'A/P': return hr24 >= 12 ? 'P' : 'A';
          case 'a/p': return hr24 >= 12 ? 'p' : 'a';
          default: return tok;
        }
      });
    } else if (fn === '+') {
      rep = String(parts.reduce((acc, x) => acc + (parseFloat(x) || 0), 0));
    } else if (fn === '-') {
      rep = String(parts.slice(1).reduce((acc, x) => acc - (parseFloat(x) || 0), parseFloat(parts[0]) || 0));
    } else if (fn === '*') {
      rep = String(parts.reduce((acc, x) => acc * (parseFloat(x) || 0), 1));
    } else if (fn === '/') {
      rep = String(parts.slice(1).reduce((acc, x) => { const d = parseFloat(x); return d ? acc / d : acc; }, parseFloat(parts[0]) || 0));
    } else if (fn === 'fix') {
      rep = String(Math.trunc(parseFloat(parts[0]) || 0));
    } else if (fn === 'and') {
      rep = String(parts.reduce((acc, x, idx) => idx === 0 ? (Math.trunc(parseFloat(x) || 0) | 0) : (acc & (Math.trunc(parseFloat(x) || 0) | 0)), 0));
    } else if (fn === 'or') {
      rep = String(parts.reduce((acc, x) => acc | (Math.trunc(parseFloat(x) || 0) | 0), 0));
    } else if (fn === 'xor') {
      rep = String(parts.reduce((acc, x) => acc ^ (Math.trunc(parseFloat(x) || 0) | 0), 0));
    } else if (fn === '=') {
      rep = (parseFloat(parts[0]) || 0) === (parseFloat(parts[1]) || 0) ? '1' : '0';
    } else if (fn === '!=') {
      rep = (parseFloat(parts[0]) || 0) !== (parseFloat(parts[1]) || 0) ? '1' : '0';
    } else if (fn === '<') {
      rep = (parseFloat(parts[0]) || 0) < (parseFloat(parts[1]) || 0) ? '1' : '0';
    } else if (fn === '<=') {
      rep = (parseFloat(parts[0]) || 0) <= (parseFloat(parts[1]) || 0) ? '1' : '0';
    } else if (fn === '>') {
      rep = (parseFloat(parts[0]) || 0) > (parseFloat(parts[1]) || 0) ? '1' : '0';
    } else if (fn === '>=') {
      rep = (parseFloat(parts[0]) || 0) >= (parseFloat(parts[1]) || 0) ? '1' : '0';
    } else if (fn === 'eq') {
      rep = parts[0]?.trim() === parts[1]?.trim() ? '1' : '0';
    } else if (fn === 'if') {
      const cond = parseFloat(parts[0]);
      rep = (Number.isFinite(cond) ? cond !== 0 : Boolean(parts[0]?.trim())) ? (parts[1] ?? '') : (parts[2] ?? '');
    } else if (fn === 'index') {
      const which = Math.trunc(parseFloat(parts[0]) || 0);
      const list = (parts[1] ?? '').split(',');
      rep = (which >= 0 && which < list.length) ? list[which] : '';
    } else if (fn === 'nth') {
      const which = Math.trunc(parseFloat(parts[0]) || 0);
      rep = (which >= 0 && which + 1 < parts.length) ? parts[which + 1] : '';
    } else if (fn === 'upper') {
      rep = (parts[0] ?? '').toUpperCase();
    } else if (fn === 'lower') {
      rep = (parts[0] ?? '').toLowerCase();
    } else if (fn === 'strlen') {
      rep = String((parts[0] ?? '').length);
    } else if (fn === 'substr') {
      const src = parts[0] ?? '';
      const st = Math.max(1, parseInt(parts[1], 10) || 1) - 1;
      const ln = parts[2] !== undefined ? parseInt(parts[2], 10) : undefined;
      rep = ln !== undefined ? src.slice(st, st + Math.max(0, ln)) : src.slice(st);
    } else if (fn === 'rtos') {
      rep = formatRtos(parseFloat(parts[0]) || 0, parseInt(parts[1], 10) || (db.getSysvar('LUNITS') || 2), parseInt(parts[2], 10) || (db.getSysvar('LUPREC') ?? 4));
    } else if (fn === 'angtos') {
      const deg = parseFloat(parts[0]) || 0;
      const mode = parts[1] !== undefined && parts[1].trim() !== '' ? parseInt(parts[1], 10) : (db.getSysvar('AUNITS') || 0);
      const prec = parts[2] !== undefined && parts[2].trim() !== '' ? parseInt(parts[2], 10) : (db.getSysvar('AUPREC') ?? 4);
      rep = formatAngtos((deg * Math.PI) / 180, mode, prec);
    } else {
      rep = '';
    }
    s = s.slice(0, m.index) + rep + s.slice(m.index + m[0].length);
  }
  return s;
}

/**
 * Match a user input string against AutoLISP initget keyword list.
 * Supports capitalized abbreviations (e.g. "Settings" matches "S", "SE", "SET", "SETTINGS"),
 * and underscores ("_Settings").
 */
function matchKeyword(input, keywordsStr) {
  if (!keywordsStr || !input) return null;
  const raw = String(input).trim();
  if (!raw) return null;
  const up = raw.replace(/^_/, '').toUpperCase();
  const tokens = keywordsStr.trim().split(/\s+/).filter(Boolean);
  for (const tok of tokens) {
    if (tok === '_') continue;
    const clean = tok.replace(/^_/, '');
    const cleanUp = clean.toUpperCase();
    // Extract uppercase abbreviation letters (e.g. "OnLine" -> "OL" or prefix "O")
    const caps = clean.replace(/[^A-Z0-9]/g, '');
    if (cleanUp === up || cleanUp.startsWith(up) || (caps && caps === up)) {
      return clean;
    }
  }
  return null;
}

export function registerCoreBuiltins(env, session) {
  const def = (name, fn) => env.setGlobal(name, { tag: 'SUBR', name: name.toUpperCase(), fn, special: false });

  // Constants
  env.setGlobal('T', T_SYM);
  env.setGlobal('PI', makeReal(Math.PI));
  env.setGlobal('PAUSE', makeStr('\\'));

  // ---- Arithmetic (32-bit signed integer wrap-around per Autodesk AutoLISP Reference) ----
  def('+', (args) => {
    const isFloat = args.some(a => a && a.tag === 'REAL');
    if (isFloat) {
      let sum = 0.0;
      for (const a of args) sum += numVal(a, '+');
      return makeReal(sum);
    }
    let sum = 0;
    for (const a of args) sum = (sum + intVal(a, '+')) | 0;
    return makeInt(sum);
  });

  def('-', (args) => {
    if (args.length === 0) return makeInt(0);
    if (args.length === 1) {
      return args[0].tag === 'REAL' ? makeReal(-args[0].value) : makeInt((-intVal(args[0], '-')) | 0);
    }
    const isFloat = args.some(a => a && a.tag === 'REAL');
    if (isFloat) {
      let acc = numVal(args[0], '-');
      for (let i = 1; i < args.length; i++) acc -= numVal(args[i], '-');
      return makeReal(acc);
    }
    let acc = intVal(args[0], '-');
    for (let i = 1; i < args.length; i++) acc = (acc - intVal(args[i], '-')) | 0;
    return makeInt(acc);
  });

  def('*', (args) => {
    const isFloat = args.some(a => a && a.tag === 'REAL');
    if (isFloat) {
      let prod = 1.0;
      for (const a of args) prod *= numVal(a, '*');
      return makeReal(prod);
    }
    let prod = 1;
    for (const a of args) prod = Math.imul(prod, intVal(a, '*'));
    return makeInt(prod);
  });

  def('/', (args) => {
    if (args.length === 0) return makeInt(0);
    if (args.length === 1) return args[0];
    let isFloat = args[0].tag === 'REAL';
    let acc = numVal(args[0], '/');
    for (let i = 1; i < args.length; i++) {
      if (args[i].tag === 'REAL') isFloat = true;
      const d = numVal(args[i], '/');
      if (d === 0) throw new LispError('divide by zero');
      acc = isFloat ? acc / d : (Math.trunc(acc / d) | 0);
    }
    return makeRealOrInt(acc, isFloat);
  });

  def('1+', ([a]) => a.tag === 'REAL' ? makeReal(a.value + 1) : makeInt((intVal(a, '1+') + 1) | 0));
  def('1-', ([a]) => a.tag === 'REAL' ? makeReal(a.value - 1) : makeInt((intVal(a, '1-') - 1) | 0));
  def('ABS', ([a]) => a.tag === 'REAL' ? makeReal(Math.abs(a.value)) : makeInt(Math.abs(intVal(a, 'abs')) | 0));
  def('FIX', ([a]) => makeInt(Math.trunc(numVal(a, 'fix'))));
  def('FLOAT', ([a]) => makeReal(numVal(a, 'float')));
  def('SQRT', ([a]) => {
    const n = numVal(a, 'sqrt');
    if (n < 0) throw new LispError('sqrt of negative number');
    return makeReal(Math.sqrt(n));
  });
  def('EXPT', ([a, b]) => {
    const isFloat = a.tag === 'REAL' || b.tag === 'REAL' || numVal(b) < 0;
    return makeRealOrInt(Math.pow(numVal(a), numVal(b)), isFloat);
  });
  def('EXP', ([a]) => makeReal(Math.exp(numVal(a))));
  def('LOG', ([a]) => {
    const n = numVal(a, 'log');
    if (n <= 0) throw new LispError('log: bad argument value: positive required');
    return makeReal(Math.log(n));
  });
  def('SIN', ([a]) => makeReal(Math.sin(numVal(a))));
  def('COS', ([a]) => makeReal(Math.cos(numVal(a))));
  def('ATAN', ([a, b]) => b !== undefined ? makeReal(Math.atan2(numVal(a), numVal(b))) : makeReal(Math.atan(numVal(a))));
  def('REM', (args) => {
    if (args.length === 0) return makeInt(0);
    let isFloat = args.some(a => a.tag === 'REAL');
    let acc = numVal(args[0], 'rem');
    for (let i = 1; i < args.length; i++) {
      const d = numVal(args[i], 'rem');
      if (d === 0) throw new LispError('divide by zero in rem');
      acc = acc % d;
    }
    return makeRealOrInt(acc, isFloat);
  });
  def('GCD', ([a, b]) => {
    let x = Math.abs(intVal(a)), y = Math.abs(intVal(b));
    while (y !== 0) { const t = x % y; x = y; y = t; }
    return makeInt(x);
  });
  def('MIN', (args) => {
    if (args.length === 0) return makeInt(0);
    let isFloat = false;
    let best = Infinity;
    for (let i = 0; i < args.length; i++) {
      if (args[i]?.tag === 'REAL') isFloat = true;
      const v = numVal(args[i], 'min');
      if (v < best) best = v;
    }
    return makeRealOrInt(best, isFloat);
  });
  def('MAX', (args) => {
    if (args.length === 0) return makeInt(0);
    let isFloat = false;
    let best = -Infinity;
    for (let i = 0; i < args.length; i++) {
      if (args[i]?.tag === 'REAL') isFloat = true;
      const v = numVal(args[i], 'max');
      if (v > best) best = v;
    }
    return makeRealOrInt(best, isFloat);
  });
  def('MINUSP', ([a]) => numVal(a) < 0 ? T_SYM : NIL);
  def('ZEROP', ([a]) => numVal(a) === 0 ? T_SYM : NIL);

  // Bitwise
  def('~', ([a]) => makeInt(~intVal(a, '~')));
  def('LOGAND', (args) => {
    if (args.length === 0) return makeInt(0);
    let r = intVal(args[0], 'logand');
    for (let i = 1; i < args.length; i++) r &= intVal(args[i], 'logand');
    return makeInt(r);
  });
  def('LOGIOR', (args) => {
    let r = 0;
    for (const a of args) r |= intVal(a, 'logior');
    return makeInt(r);
  });
  def('LSH', ([a, b]) => {
    const n = intVal(a, 'lsh');
    const shift = intVal(b, 'lsh');
    if (shift >= 32 || shift <= -32) return makeInt(0);
    return makeInt((shift >= 0 ? (n << shift) : (n >>> (-shift))) | 0);
  });
  def('BOOLE', ([op, ...nums]) => {
    const f = intVal(op, 'boole') & 15;
    if (nums.length === 0) return makeInt(0);
    let acc = intVal(nums[0], 'boole');
    for (let i = 1; i < nums.length; i++) {
      const b = intVal(nums[i], 'boole');
      let res = 0;
      for (let bit = 0; bit < 32; bit++) {
        const ba = (acc >>> bit) & 1;
        const bb = (b >>> bit) & 1;
        const tableIdx = (ba << 1) | bb;
        // Autodesk AutoLISP boole truth table: bit 0=(0,0), bit 1=(0,1), bit 2=(1,0), bit 3=(1,1)
        // Wait: verify Autodesk BOOLE!
        // In AutoLISP: boole 1 = AND (only (1,1)=1 -> 1 = 0001? Wait: bit 0 in AutoLISP boole is (1,1)!)
        // CHECK: TEXTFLIP.lsp line 35: (boole 6 old 4) => XOR!! 6 = 0110!
        // SUPERBREAK.lsp line 378: (boole 1 (cdr (assoc 70 edata)) 1) => AND!! 1 = 0001!
        // YES! In AutoLISP: bit 0 (1)=(1,1), bit 1 (2)=(1,0), bit 2 (4)=(0,1), bit 3 (8)=(0,0)!
        // Let's verify: AND = (1,1)->1 => 1. XOR = (1,0) and (0,1) => 2+4 = 6. IOR = 1+2+4 = 7. NOR = 8!
        const shiftIdx = ((1 - ba) << 1) | (1 - bb);
        if ((f >>> shiftIdx) & 1) res |= (1 << bit);
      }
      acc = res | 0;
    }
    return makeInt(acc);
  });

  // ---- Comparisons & Predicates ----
  function cmpChain(args, cmpNum, cmpStr) {
    if (args.length < 2) return T_SYM;
    for (let i = 0; i < args.length - 1; i++) {
      const a = args[i], b = args[i + 1];
      if (isNum(a) && isNum(b)) {
        if (!cmpNum(a.value, b.value)) return NIL;
      } else if (a.tag === 'STR' && b.tag === 'STR') {
        if (!cmpStr(a.value, b.value)) return NIL;
      } else {
        // AutoLISP `=` and `/=` also compare symbols/enames/nil
        if (cmpNum === eqNum) {
          if (!lispEqual(a, b, 0)) return NIL;
        } else if (cmpNum === neqNum) {
          if (lispEqual(a, b, 0)) return NIL;
        } else {
          return NIL;
        }
      }
    }
    return T_SYM;
  }
  const eqNum = (x, y) => x === y;
  const neqNum = (x, y) => x !== y;
  def('=', (args) => cmpChain(args, eqNum, (x, y) => x === y));
  def('/=', (args) => {
    if (args.length < 2) return T_SYM;
    // /= returns T if no two consecutive? In AutoLISP (/= a b) is true if a != b
    for (let i = 0; i < args.length - 1; i++) {
      if (lispEqual(args[i], args[i + 1], 0)) return NIL;
    }
    return T_SYM;
  });
  def('<', (args) => cmpChain(args, (x, y) => x < y, (x, y) => x < y));
  def('<=', (args) => cmpChain(args, (x, y) => x <= y, (x, y) => x <= y));
  def('>', (args) => cmpChain(args, (x, y) => x > y, (x, y) => x > y));
  def('>=', (args) => cmpChain(args, (x, y) => x >= y, (x, y) => x >= y));

  def('EQ', ([a, b]) => lispEq(a, b) ? T_SYM : NIL);
  def('EQUAL', ([a, b, fuzz]) => lispEqual(a, b, fuzz && !isNil(fuzz) ? numVal(fuzz) : 0) ? T_SYM : NIL);
  def('NOT', ([a]) => isNil(a) ? T_SYM : NIL);
  def('NULL', ([a]) => isNil(a) ? T_SYM : NIL);
  def('ATOM', ([a]) => (isNil(a) || a.tag !== 'CONS') ? T_SYM : NIL);
  def('LISTP', ([a]) => (isNil(a) || a.tag === 'CONS') ? T_SYM : NIL);
  def('NUMBERP', ([a]) => isNum(a) ? T_SYM : NIL);
  def('BOUNDP', ([s]) => {
    if (!s || s.tag !== 'SYM') return NIL;
    return isNil(env.get(s.name)) ? NIL : T_SYM;
  });
  def('TYPE', ([a]) => lispTypeSym(a));

  // ---- List Operations ----
  def('CONS', ([a, b]) => cons(a ?? NIL, b ?? NIL));
  def('LIST', (args) => arrayToList(args));
  def('CAR', ([a]) => isNil(a) ? NIL : (a.tag === 'CONS' ? a.car : (() => { throw new LispError(`bad argument type: listp: ${formatLisp(a)}`); })()));
  def('CDR', ([a]) => isNil(a) ? NIL : (a.tag === 'CONS' ? a.cdr : (() => { throw new LispError(`bad argument type: listp: ${formatLisp(a)}`); })()));

  // All c[ad]{2,4}r combinations!
  for (const len of [2, 3, 4]) {
    const count = 1 << len;
    for (let mask = 0; mask < count; mask++) {
      let ops = '';
      for (let b = 0; b < len; b++) ops += ((mask >> b) & 1) ? 'D' : 'A';
      def('C' + ops + 'R', ([v]) => {
        let cur = v ?? NIL;
        for (let k = ops.length - 1; k >= 0; k--) {
          if (isNil(cur)) return NIL;
          if (cur.tag !== 'CONS') throw new LispError(`bad argument type: listp: ${formatLisp(cur)}`);
          cur = ops[k] === 'A' ? cur.car : cur.cdr;
        }
        return cur;
      });
    }
  }

  def('LENGTH', ([a]) => isNil(a) ? makeInt(0) : makeInt(listToArray(a).length));
  def('REVERSE', ([a]) => isNil(a) ? NIL : arrayToList(listToArray(a).reverse()));
  def('LAST', ([a]) => {
    if (isNil(a)) return NIL;
    const arr = listToArray(a);
    return arr.length ? arr[arr.length - 1] : NIL;
  });
  def('NTH', ([idx, lst]) => {
    const n = intVal(idx, 'nth');
    if (n < 0 || isNil(lst)) return NIL;
    // Autodesk AutoLISP Reference: nth walks cdr n times and takes car, so (nth 0 '(100 . "AcDb")) => 100
    let cur = lst;
    for (let i = 0; i < n; i++) {
      if (isNil(cur)) return NIL;
      if (cur.tag !== 'CONS') throw new LispError(`bad list (improper dotted list): ${formatLisp(cur)}`);
      cur = cur.cdr;
    }
    if (isNil(cur)) return NIL;
    if (cur.tag !== 'CONS') throw new LispError(`bad list (improper dotted list): ${formatLisp(cur)}`);
    return cur.car;
  });
  def('APPEND', (args) => {
    const nonNil = args.filter(a => !isNil(a));
    if (nonNil.length === 0) return NIL;
    const out = [];
    let tail = NIL;
    for (let i = 0; i < nonNil.length; i++) {
      const a = nonNil[i];
      if (i === nonNil.length - 1) {
        if (a.tag !== 'CONS') { tail = a; break; }
        const { items, tail: t } = listToArrayAllowImproper(a);
        if (out.length + items.length > 500000) throw new LispError('append: list length limit exceeded');
        for (let j = 0; j < items.length; j++) out.push(items[j]);
        tail = t ?? NIL;
      } else {
        const items = listToArray(a);
        if (out.length + items.length > 500000) throw new LispError('append: list length limit exceeded');
        for (let j = 0; j < items.length; j++) out.push(items[j]);
      }
    }
    let res = tail;
    for (let i = out.length - 1; i >= 0; i--) res = cons(out[i], res);
    return res;
  });
  def('ASSOC', ([key, alist]) => {
    if (isNil(alist)) return NIL;
    const items = listToArray(alist);
    for (const it of items) {
      if (it && it.tag === 'CONS' && lispEqual(it.car, key, 0)) return it;
    }
    return NIL;
  });
  def('MEMBER', ([elem, lst]) => {
    let cur = lst ?? NIL;
    while (cur && cur.tag === 'CONS') {
      if (lispEqual(cur.car, elem, 0)) return cur;
      cur = cur.cdr;
    }
    return NIL;
  });
  def('SUBST', ([newItem, oldItem, lst]) => {
    // Per Autodesk AutoLISP Reference: subst on empty list nil ALWAYS returns nil,
    // even when oldItem is nil (e.g. (subst '(50 . 0.0) nil nil) => nil).
    if (isNil(lst)) return NIL;
    // subst walks proper list elements recursively and NEVER replaces the terminating NIL cdr
    // of a proper list when oldItem is NIL.
    const ni = newItem ?? NIL;
    const oi = oldItem ?? NIL;
    function sub(node) {
      if (lispEqual(node, oi, 0)) return ni;
      if (node && node.tag === 'CONS') {
        const elems = [];
        let cur = node;
        while (cur && cur.tag === 'CONS') {
          elems.push(sub(cur.car));
          cur = cur.cdr;
        }
        let tail = (!cur || cur.tag === 'NIL') ? NIL : sub(cur);
        for (let i = elems.length - 1; i >= 0; i--) tail = cons(elems[i], tail);
        return tail;
      }
      return node;
    }
    return sub(lst ?? NIL);
  });

  // ---- Higher-order & Meta ----
  def('SET', ([s, v]) => {
    if (!s || s.tag !== 'SYM') throw new LispError(`set: bad symbol ${formatLisp(s)}`);
    env.set(s.name, v ?? NIL);
    return v ?? NIL;
  });
  def('EVAL', async ([expr]) => session.evaluator.evalNode(expr));
  def('APPLY', async ([fn, argList]) => {
    const f = session.evaluator.resolveCallable(fn);
    const args = isNil(argList) ? [] : listToArray(argList);
    return session.evaluator.applyFn(f, args, fn.name || 'APPLY');
  });
  def('MAPCAR', async ([fn, ...lists]) => {
    const f = session.evaluator.resolveCallable(fn);
    const arrs = lists.map(l => isNil(l) ? [] : listToArray(l));
    if (arrs.length === 0) return NIL;
    let len = arrs[0].length;
    for (let i = 1; i < arrs.length; i++) if (arrs[i].length < len) len = arrs[i].length;
    const out = [];
    for (let i = 0; i < len; i++) {
      out.push(await session.evaluator.applyFn(f, arrs.map(a => a[i]), 'MAPCAR'));
    }
    return arrayToList(out);
  });
  def('READ', ([str]) => {
    if (!str || isNil(str)) return NIL;
    return readOne(strVal(str), '<read>');
  });
  def('EXIT', () => { throw new ExitError(); });
  def('QUIT', () => { throw new ExitError(); });
  def('*PUSH-ERROR-USING-COMMAND*', () => {
    if (!session.errorModeStack) session.errorModeStack = [];
    session.errorModeStack.push('command');
    return T_SYM;
  });
  def('*PUSH-ERROR-USING-STACK*', () => {
    if (!session.errorModeStack) session.errorModeStack = [];
    session.errorModeStack.push('stack');
    return T_SYM;
  });
  def('*POP-ERROR-MODE*', () => {
    if (!session.errorModeStack || session.errorModeStack.length === 0) return NIL;
    session.errorModeStack.pop();
    return T_SYM;
  });
  def('ERROR', ([msg]) => {
    const err = new LispError(msg ? formatLisp(msg, true) : 'error');
    err.userTriggered = true;
    throw err;
  });

  // ---- Strings & Conversions ----
  def('STRCAT', (args) => {
    let total = 0;
    const parts = args.map(a => {
      const s = strVal(a, 'strcat');
      total += s.length;
      if (total > 16000000) throw new LispError('strcat: string length limit exceeded');
      return s;
    });
    return makeStr(parts.join(''));
  });
  def('STRLEN', (args) => makeInt(args.reduce((acc, a) => acc + strVal(a, 'strlen').length, 0)));
  def('SUBSTR', ([s, start, len]) => {
    const str = strVal(s, 'substr');
    const st = intVal(start, 'substr');
    if (st < 1) throw new LispError('substr: start index must be >= 1');
    if (st > str.length) return makeStr('');
    if (len === undefined || isNil(len)) return makeStr(str.slice(st - 1));
    const l = Math.max(0, intVal(len, 'substr'));
    return makeStr(str.slice(st - 1, st - 1 + l));
  });
  def('STRCASE', ([s, which]) => {
    const str = strVal(s, 'strcase');
    return makeStr(isTruthy(which) ? str.toLowerCase() : str.toUpperCase());
  });
  def('ITOA', ([n]) => makeStr(String(intVal(n, 'itoa'))));
  def('ATOI', ([s]) => {
    const m = strVal(s, 'atoi').trim().match(/^[+-]?\d+/);
    return makeInt(m ? parseInt(m[0], 10) : 0);
  });
  def('ATOF', ([s]) => {
    const raw = strVal(s, 'atof').trim().replace(/^([+-]?(?:\d+\.?\d*|\.\d+))[dD]([+-]?\d+)/, '$1e$2');
    const v = parseFloat(raw);
    return makeReal(Number.isFinite(v) ? v : 0.0);
  });
  def('ASCII', ([s]) => {
    const str = strVal(s, 'ascii');
    return makeInt(str.length ? str.charCodeAt(0) : 0);
  });
  def('CHR', ([n]) => makeStr(String.fromCharCode(intVal(n, 'chr'))));
  def('RTOS', ([n, mode, prec]) => makeStr(formatRtos(
    numVal(n, 'rtos'),
    mode && !isNil(mode) ? intVal(mode) : (session.db.getSysvar('LUNITS') ?? 2),
    prec && !isNil(prec) ? intVal(prec) : (session.db.getSysvar('LUPREC') ?? 4),
    Number(session.db.getSysvar('DIMZIN') || 0)
  )));
  def('ANGTOS', ([a, mode, prec]) => makeStr(formatAngtos(
    numVal(a, 'angtos'),
    mode && !isNil(mode) ? intVal(mode) : (session.db.getSysvar('AUNITS') ?? 0),
    prec && !isNil(prec) ? intVal(prec) : (session.db.getSysvar('AUPREC') ?? 4)
  )));
  def('DISTOF', ([s]) => {
    const v = parseDistof(strVal(s, 'distof'));
    return v === null ? NIL : makeReal(v);
  });
  def('ANGTOF', ([s, mode]) => {
    const m = mode && !isNil(mode) ? intVal(mode) : (session.db.getSysvar('AUNITS') ?? 0);
    const v = parseAngtof(strVal(s, 'angtof'), m);
    return v === null ? NIL : makeReal(v);
  });
  def('WCMATCH', ([s, pat]) => wcmatch(strVal(s, 'wcmatch'), strVal(pat, 'wcmatch')) ? T_SYM : NIL);

  // ---- Geometry Built-ins ----
  def('DISTANCE', ([p1, p2]) => makeReal(dist3(pointToJs(p1), pointToJs(p2))));
  def('ANGLE', ([p1, p2]) => {
    const a = pointToJs(p1), b = pointToJs(p2);
    return makeReal(normAngle(Math.atan2(b[1] - a[1], b[0] - a[0])));
  });
  def('POLAR', ([pt, ang, dist]) => {
    const p = pointToJs(pt);
    const a = numVal(ang), d = numVal(dist);
    return jsToPoint([p[0] + d * Math.cos(a), p[1] + d * Math.sin(a), p[2] || 0]);
  });
  def('INTERS', ([p1, p2, p3, p4, onSeg]) => {
    const a0 = pointToJs(p1), a1 = pointToJs(p2), b0 = pointToJs(p3), b1 = pointToJs(p4);
    const infinite = onSeg !== undefined && isNil(onSeg);
    const pts = intersectLineLine2D(a0, a1, b0, b1, infinite, infinite);
    if (!pts.length) return NIL;
    const is2D = listToArray(p1).length === 2 && listToArray(p2).length === 2 && listToArray(p3).length === 2 && listToArray(p4).length === 2;
    return jsToPoint(pts[0], is2D);
  });
  def('TRANS', ([pt, fromArg, toArg, disp]) => {
    const p = pointToJs(pt);
    const isDisp = isTruthy(disp) && (!isNum(disp) || disp.value !== 0);
    const db = session.db;
    const ucs = db.getUcs();

    function getActiveVp() {
      const ctab = (db.getSysvar('CTAB') || 'Model').toUpperCase();
      const cvport = Number(db.getSysvar('CVPORT')) || 2;
      const vps = db.getTopLevelEntities().filter(e => getDxfValue(e.dxf, 0) === 'VIEWPORT' && (getDxfValue(e.dxf, 69) || 0) > 1);
      return vps.find(v => v.space.toUpperCase() === ctab && getDxfValue(v.dxf, 69) === cvport)
          || vps.find(v => v.space.toUpperCase() === ctab)
          || vps[0]
          || null;
    }

    function dcsToWcs(point) {
      const twist = Number(db.getSysvar('VIEWTWIST')) || 0;
      const ct = Math.cos(-twist), st = Math.sin(-twist);
      const rx = point[0] * ct - point[1] * st;
      const ry = point[0] * st + point[1] * ct;
      return [rx, ry, point[2] || 0];
    }

    function wcsToDcs(point) {
      const twist = Number(db.getSysvar('VIEWTWIST')) || 0;
      const ct = Math.cos(twist), st = Math.sin(twist);
      const rx = point[0] * ct - point[1] * st;
      const ry = point[0] * st + point[1] * ct;
      return [rx, ry, point[2] || 0];
    }

    function psdcsToDcs(point) {
      const vp = getActiveVp();
      if (!vp) return point;
      const pCtr = getDxfValue(vp.dxf, 10) || [0, 0, 0];
      const vCtr = getDxfValue(vp.dxf, 12) || [0, 0, 0];
      const pH = getDxfValue(vp.dxf, 41) || 12.0;
      const vH = getDxfValue(vp.dxf, 45) || pH;
      const scale = pH > 1e-12 ? (pH / vH) : 1.0;
      if (isDisp) return [point[0] / scale, point[1] / scale, (point[2] || 0) / scale];
      return [(point[0] - pCtr[0]) / scale + vCtr[0], (point[1] - pCtr[1]) / scale + vCtr[1], point[2] || 0];
    }

    function dcsToPsdcs(point) {
      const vp = getActiveVp();
      if (!vp) return point;
      const pCtr = getDxfValue(vp.dxf, 10) || [0, 0, 0];
      const vCtr = getDxfValue(vp.dxf, 12) || [0, 0, 0];
      const pH = getDxfValue(vp.dxf, 41) || 12.0;
      const vH = getDxfValue(vp.dxf, 45) || pH;
      const scale = pH > 1e-12 ? (pH / vH) : 1.0;
      if (isDisp) return [point[0] * scale, point[1] * scale, (point[2] || 0) * scale];
      return [(point[0] - vCtr[0]) * scale + pCtr[0], (point[1] - vCtr[1]) * scale + pCtr[1], point[2] || 0];
    }

    function toWcs(point, spec) {
      if (isNum(spec)) {
        if (spec.value === 0) return point;
        if (spec.value === 1) return ucsToWcs(point, ucs, isDisp);
        if (spec.value === 2) return dcsToWcs(point);
        if (spec.value === 3) return dcsToWcs(psdcsToDcs(point));
        return point;
      }
      if (spec.tag === 'ENAME') {
        const e = db.getEntityById(spec.id);
        const norm = (e && getDxfValue(e.dxf, 210)) || [0, 0, 1];
        return ocsToWcs(point, norm);
      }
      if (spec.tag === 'CONS') {
        return ocsToWcs(point, pointToJs(spec));
      }
      return point;
    }

    function fromWcs(point, spec) {
      if (isNum(spec)) {
        if (spec.value === 0) return point;
        if (spec.value === 1) return wcsToUcs(point, ucs, isDisp);
        if (spec.value === 2) return wcsToDcs(point);
        if (spec.value === 3) return dcsToPsdcs(wcsToDcs(point));
        return point;
      }
      if (spec.tag === 'ENAME') {
        const e = db.getEntityById(spec.id);
        const norm = (e && getDxfValue(e.dxf, 210)) || [0, 0, 1];
        return wcsToOcs(point, norm);
      }
      if (spec.tag === 'CONS') {
        return wcsToOcs(point, pointToJs(spec));
      }
      return point;
    }

    return jsToPoint(fromWcs(toWcs(p, fromArg), toArg));
  });

  def('TEXTBOX', ([elist]) => {
    const items = listToArray(elist);
    let txt = '', ht = null, wfac = null, oblique = null, styleName = null;
    for (const it of items) {
      if (it?.tag === 'CONS' && isNum(it.car)) {
        if (it.car.value === 1 && it.cdr.tag === 'STR') txt = it.cdr.value;
        if (it.car.value === 40 && isNum(it.cdr)) ht = it.cdr.value;
        if (it.car.value === 41 && isNum(it.cdr)) wfac = it.cdr.value;
        if (it.car.value === 51 && isNum(it.cdr)) oblique = it.cdr.value;
        if (it.car.value === 7 && it.cdr.tag === 'STR') styleName = it.cdr.value;
      }
    }
    if (txt.length === 0) {
      return arrayToList([jsToPoint([0, 0, 0]), jsToPoint([0, 0, 0])]);
    }
    const stName = (styleName || session.db.getSysvar('TEXTSTYLE') || 'Standard').toUpperCase();
    const stRec = session.db.tables.STYLE?.get(stName);
    const stFixedHt = stRec ? Number(getDxfValue(stRec.dxf, 40) || 0) : 0;
    const stWfac = stRec ? Number(getDxfValue(stRec.dxf, 41) || 1.0) : 1.0;
    const stObl = stRec ? Number(getDxfValue(stRec.dxf, 50) || 0.0) : 0.0;
    if (ht === null || ht <= 0) ht = stFixedHt > 0 ? stFixedHt : (session.db.getSysvar('TEXTSIZE') || 2.5);
    if (wfac === null || wfac <= 0) wfac = stWfac > 0 ? stWfac : 1.0;
    if (oblique === null) oblique = stObl;
    let width = 0;
    for (const ch of txt) {
      if ('iIl1.,;:\'!| '.includes(ch)) width += ht * 0.42 * wfac;
      else if ('mMwW@%'.includes(ch)) width += ht * 0.85 * wfac;
      else width += ht * 0.667 * wfac;
    }
    const shear = Math.abs(oblique) > 1e-9 ? ht * Math.tan(oblique) : 0;
    const xMin = Math.min(0, shear);
    const xMax = width + Math.max(0, shear);
    return arrayToList([jsToPoint([xMin, 0, 0]), jsToPoint([xMax, ht, 0])]);
  });

  // ---- System Variables & Environment ----
  // Per Autodesk AutoLISP Reference: getvar and setvar accept both string names ("CLAYER")
  // and quoted symbols ('CLAYER, 'ERRNO, 'MYDOCUMENTSPREFIX).
  const sysvarName = (arg, fn) => {
    if (arg && arg.tag === 'STR') return arg.value.toUpperCase();
    if (arg && arg.tag === 'SYM') return arg.name.toUpperCase();
    return strVal(arg, fn).toUpperCase();
  };
  def('GETVAR', ([name]) => {
    const key = sysvarName(name, 'getvar');
    const val = session.db.getSysvar(key);
    if (val === undefined) return NIL;
    if (typeof val === 'string') return makeStr(val);
    if (Array.isArray(val)) return jsToPoint(val, val.length === 2);
    if (typeof val === 'number') {
      const realVars = new Set(['TEXTSIZE', 'DIMSCALE', 'LTSCALE', 'ANGBASE', 'VIEWSIZE', 'VIEWTWIST', 'CDATE', 'DATE', 'TDINDWG', 'TDCREATE', 'CPUTICKS', 'TDUSRTIMER', 'ELEVATION', 'THICKNESS', 'AREA', 'PERIMETER', 'DISTANCE', 'LASTANGLE', 'FILLETRAD', 'OFFSETDIST', 'CHAMFERA', 'CHAMFERB', 'DIMTXT', 'DIMASZ', 'DIMEXO', 'DIMEXE', 'DIMGAP', 'DIMLFAC', 'DIMRND', 'DIMALTF', 'DIMDLI', 'DIMDLE', 'DIMCEN', 'DIMTP', 'DIMTM', 'DIMTSZ', 'DIMTVP', 'DIMTFAC', 'DIMALTRND', 'FACETRES', 'CANNOSCALEVALUE', 'PLINEWID', 'CMLSCALE', 'REVCLOUDMINARCLENGTH', 'REVCLOUDMAXARCLENGTH', 'PDSIZE', 'DONUTID', 'DONUTOD', 'HPSCALE', 'HPANG', 'HPGAPTOL', 'CELTSCALE', 'SNAPANG', 'POLARANG', 'PSVPSCALE', 'TSPACEFAC', 'USERR1', 'USERR2', 'USERR3', 'USERR4', 'USERR5']);
      return (realVars.has(key) || !Number.isInteger(val)) ? makeReal(val) : makeInt(val);
    }
    return NIL;
  });
  def('SETVAR', async ([name, val]) => {
    const key = sysvarName(name, 'setvar');
    const pt2dVars = new Set(['LIMMIN', 'LIMMAX', 'PLIMMIN', 'PLIMMAX', 'GRIDUNIT', 'SNAPUNIT', 'SNAPBASE', 'SCREENSIZE', 'VSMIN', 'VSMAX']);
    let jsVal;
    if (!val || isNil(val)) {
      throw new LispError(`AutoCAD variable setting rejected: "${key}" nil`);
    }
    if (val.tag === 'STR') jsVal = val.value;
    else if (isNum(val)) jsVal = val.value;
    else if (val.tag === 'CONS') {
      const pt = pointToJs(val);
      jsVal = pt2dVars.has(key) ? [pt[0] || 0, pt[1] || 0] : pt;
    }
    else throw new LispError(`AutoCAD variable setting rejected: "${key}" ${formatLisp(val)}`);
    const hasSysReactors = session.reactors?.some(r => r.enabled && (r.reactorType === ':VLR-SYSVAR-REACTOR' || r.reactorType === ':VLR-EDITOR-REACTOR'));
    if (hasSysReactors) {
      await fireReactors(session, ':VLR-SYSVAR-REACTOR', ':VLR-SYSVARWILLCHANGE', arrayToList([makeStr(key)]));
    }
    session.db.setSysvar(key, jsVal);
    if (hasSysReactors) {
      await fireReactors(session, ':VLR-SYSVAR-REACTOR', ':VLR-SYSVARCHANGED', arrayToList([makeStr(key), T_SYM]));
    }
    return val;
  });
  def('GETENV', ([k]) => {
    const key = strVal(k, 'getenv').toUpperCase();
    return session.envVars.has(key) ? makeStr(session.envVars.get(key)) : NIL;
  });
  def('SETENV', ([k, v]) => {
    const key = strVal(k, 'setenv').toUpperCase();
    const val = strVal(v, 'setenv');
    session.envVars.set(key, val);
    if (key === 'CMDHISTLINES' && session.preferences?.display) {
      const parsed = parseInt(val, 10);
      if (Number.isFinite(parsed) && parsed > 0) session.preferences.display.historyLines = parsed;
    }
    return makeStr(val);
  });
  def('MENUCMD', ([expr]) => makeStr(evalDiesel(strVal(expr, 'menucmd'), session.db, session)));
  def('LAYOUTLIST', () => arrayToList(
    [...session.db.layouts.keys()].filter(n => n.toUpperCase() !== 'MODEL').map(makeStr)
  ));

  // ---- Database Functions ----
  def('ENTGET', ([en, appList]) => {
    if (!en || en.tag !== 'ENAME') return NIL;
    const apps = (appList && !isNil(appList)) ? listToArray(appList).map(a => strVal(a)) : null;
    return session.db.entgetLisp(en.id, apps);
  });
  def('ENTMOD', async ([elist]) => {
    if (isNil(elist)) return NIL;
    const rec = session.db.entmodLisp(elist);
    if (rec && !rec.isTableRecord && session.reactors?.length) {
      await fireObjectReactors(session, rec.id, ':VLR-MODIFIED');
      await fireReactors(session, ':VLR-ACDB-REACTOR', ':VLR-OBJECTMODIFIED', arrayToList([makeEname(rec.id)]));
    }
    return rec ? elist : NIL;
  });
  def('ENTMAKE', async ([elist]) => {
    if (isNil(elist)) {
      if (session.db._pendingBlock) {
        const pb = session.db._pendingBlock;
        if (!pb._preExisted) {
          session.db.tables.BLOCK.delete(String(pb.name).toUpperCase());
          session.db.entityMap.delete(pb.id);
          session.db.handleMap.delete(pb.handle);
        }
        session.db._pendingBlock = null;
      }
      if (session.db._pendingComplex) {
        const pc = session.db._pendingComplex;
        pc.deleted = true;
        for (const sid of (pc.subentities || [])) {
          const se = session.db.entityMap.get(sid);
          if (se) se.deleted = true;
        }
        session.db._pendingComplex = null;
      }
      return NIL;
    }
    const rec = session.db.entmakeLisp(elist);
    if (!rec) return NIL;
    if (typeof rec.endblkName === 'string') return makeStr(rec.endblkName);
    if (!rec.isTableRecord && rec.id != null && session.reactors?.length) {
      await fireReactors(session, ':VLR-ACDB-REACTOR', ':VLR-OBJECTAPPENDED', arrayToList([makeEname(rec.id)]));
    }
    return elist;
  });
  def('ENTMAKEX', async ([elist]) => {
    if (isNil(elist)) return NIL;
    const rec = session.db.entmakeLisp(elist);
    if (!rec) return NIL;
    if (!rec.isTableRecord && rec.id != null && session.reactors?.length) {
      await fireReactors(session, ':VLR-ACDB-REACTOR', ':VLR-OBJECTAPPENDED', arrayToList([makeEname(rec.id)]));
    }
    return makeEname(rec.id);
  });
  def('ENTDEL', async ([en]) => {
    if (!en || en.tag !== 'ENAME') throw new LispError('entdel: bad argument type');
    const rec = session.db.entdel(en.id, false);
    if (rec && session.reactors?.length) {
      await fireObjectReactors(session, en.id, rec.deleted ? ':VLR-ERASED' : ':VLR-UNERASED');
      await fireReactors(session, ':VLR-ACDB-REACTOR', rec.deleted ? ':VLR-OBJECTERASED' : ':VLR-OBJECTUNERASED', arrayToList([en]));
    }
    return rec ? en : NIL;
  });
  def('ENTNEXT', ([en]) => {
    const next = session.db.entnext(en && en.tag === 'ENAME' ? en.id : null);
    return next ? makeEname(next.id) : NIL;
  });
  def('ENTLAST', () => {
    const last = session.db.entlast();
    return last ? makeEname(last.id) : NIL;
  });
  def('ENTUPD', ([en]) => en ?? NIL);
  def('HANDENT', ([h]) => {
    const rec = session.db.getEntityByHandle(strVal(h, 'handent'));
    return rec && !rec.deleted ? makeEname(rec.id) : NIL;
  });
  def('REGAPP', ([name]) => {
    const nm = strVal(name, 'regapp');
    session.db.registerAppId(nm);
    return makeStr(nm);
  });
  def('SNVALID', ([name, flag]) => {
    const s = strVal(name, 'snvalid');
    const extNames = Number(session.db.getSysvar('EXTNAMES') ?? 1) !== 0;
    const allowBar = flag !== undefined && !isNil(flag) && intVal(flag) === 1;
    if (!s || s.length > (extNames ? 255 : 31)) return NIL;
    if (allowBar && (s.startsWith('|') || s.endsWith('|'))) return NIL;
    if (!extNames) {
      const rx = allowBar ? /^[A-Za-z0-9$_|-]+$/ : /^[A-Za-z0-9$_-]+$/;
      return rx.test(s) ? T_SYM : NIL;
    }
    if (allowBar) {
      if (/[<>\/\\":;?*,=`]/.test(s)) return NIL;
    } else {
      if (/[<>\/\\":;?*|,=`]/.test(s)) return NIL;
    }
    return T_SYM;
  });

  // Symbol tables
  def('TBLSEARCH', ([tblName, symName, setNext]) => {
    const t = strVal(tblName, 'tblsearch').toUpperCase();
    const tbl = session.db.tables[t];
    if (!tbl) return NIL;
    const key = strVal(symName, 'tblsearch').toUpperCase();
    const rec = tbl.get(key);
    if (!rec) return NIL;
    if (isTruthy(setNext)) {
      const keys = [...tbl.keys()];
      session.db.tableIterators.set(t, { keys, index: keys.indexOf(key) + 1 });
    }
    return session.db.tblRecordLisp(rec.id);
  });
  def('TBLNEXT', ([tblName, rewind]) => {
    const t = strVal(tblName, 'tblnext').toUpperCase();
    const tbl = session.db.tables[t];
    if (!tbl) return NIL;
    let it = session.db.tableIterators.get(t);
    if (isTruthy(rewind) || !it) {
      it = { keys: [...tbl.keys()], index: 0 };
      session.db.tableIterators.set(t, it);
    }
    if (it.index >= it.keys.length) return NIL;
    const rec = tbl.get(it.keys[it.index++]);
    return rec ? session.db.tblRecordLisp(rec.id) : NIL;
  });
  def('TBLOBJNAME', ([tblName, symName]) => {
    const t = strVal(tblName, 'tblobjname').toUpperCase();
    const tbl = session.db.tables[t];
    if (!tbl) return NIL;
    const rec = tbl.get(strVal(symName, 'tblobjname').toUpperCase());
    return rec ? makeEname(rec.id) : NIL;
  });

  // Dictionaries
  def('NAMEDOBJDICT', () => makeEname(session.db.namedObjDictId));
  def('DICTSEARCH', ([dictEn, key]) => {
    if (!dictEn || dictEn.tag !== 'ENAME') return NIL;
    const dict = session.db.dictionaries.get(dictEn.id);
    if (!dict) return NIL;
    const entry = dict.entries.get(strVal(key).toUpperCase());
    return entry ? session.db.entgetLisp(entry.enameId) : NIL;
  });
  def('DICTNEXT', ([dictEn, rewind]) => {
    if (!dictEn || dictEn.tag !== 'ENAME') return NIL;
    const dict = session.db.dictionaries.get(dictEn.id);
    if (!dict) return NIL;
    if (isTruthy(rewind) || !dict._iter) dict._iter = { vals: [...dict.entries.values()], idx: 0 };
    if (dict._iter.idx >= dict._iter.vals.length) return NIL;
    return session.db.entgetLisp(dict._iter.vals[dict._iter.idx++].enameId);
  });

  // ---- Selection Sets ----
  def('SSADD', ([en, ss]) => {
    if (!en || isNil(en)) return makePickset([]);
    if (en.tag === 'ENAME') {
      const target = (ss && ss.tag === 'PICKSET') ? ss : makePickset([]);
      if (!target.ids.includes(en.id)) target.ids.push(en.id);
      return target;
    }
    throw new LispError('ssadd: bad argument type');
  });
  def('SSDEL', ([en, ss]) => {
    if (!en || en.tag !== 'ENAME' || !ss || ss.tag !== 'PICKSET') throw new LispError('ssdel: bad argument type');
    const beforeLen = ss.ids.length;
    ss.ids = ss.ids.filter(id => id !== en.id);
    return ss.ids.length < beforeLen ? ss : NIL;
  });
  def('SSLENGTH', ([ss]) => {
    if (!ss || ss.tag !== 'PICKSET') throw new LispError('sslength: bad argument type');
    return makeInt(ss.ids.length);
  });
  def('SSNAME', ([ss, idx]) => {
    if (!ss || ss.tag !== 'PICKSET') throw new LispError('ssname: bad argument type');
    // Autodesk AutoLISP Reference: ssname accepts Integer or Real index (supports >32,767 selection sets)
    const i = Math.trunc(numVal(idx, 'ssname'));
    if (i < 0 || i >= ss.ids.length) return NIL;
    return makeEname(ss.ids[i]);
  });
  def('SSMEMB', ([en, ss]) => {
    if (!en || en.tag !== 'ENAME' || !ss || ss.tag !== 'PICKSET') return NIL;
    return ss.ids.includes(en.id) ? en : NIL;
  });
  def('SSSETFIRST', ([grips, pickfirst]) => {
    const src = (pickfirst && pickfirst.tag === 'PICKSET') ? pickfirst : ((grips && grips.tag === 'PICKSET') ? grips : null);
    session.db.impliedSelection = src ? [...src.ids] : [];
    return arrayToList([NIL, src || NIL]);
  });
  def('SSGETFIRST', () => {
    const ps = session.db.impliedSelection.length ? makePickset(session.db.impliedSelection) : NIL;
    return arrayToList([NIL, ps]);
  });

  def('SSGET', async (args) => {
    const db = session.db;
    let modeStr = '';
    let pt1 = null, pt2 = null, ptList = null, filterLisp = NIL;

    // Parse overloaded ssget signatures:
    // (ssget), (ssget filter), (ssget mode), (ssget mode filter),
    // (ssget mode pt1 [pt2] [filter]), (ssget pt [filter])
    let pos = 0;
    if (pos < args.length && args[pos].tag === 'STR') {
      modeStr = args[pos++].value;
    } else if (pos < args.length && args[pos].tag === 'CONS') {
      // Distinguish point vs filter list (filter elements are pairs whose car is INT!)
      if (isNum(args[pos].car)) {
        pt1 = ucsToWcs(pointToJs(args[pos++]), db.getUcs(), false);
        modeStr = '_:E';
      } else {
        filterLisp = args[pos++];
      }
    }

    const mode = parseSsgetMode(modeStr);
    if (mode.window || mode.crossing || mode.box) {
      if (pos < args.length && args[pos].tag === 'CONS' && isNum(args[pos].car)) {
        pt1 = ucsToWcs(pointToJs(args[pos++]), db.getUcs(), false);
      }
      if (pos < args.length && args[pos].tag === 'CONS' && isNum(args[pos].car)) {
        pt2 = ucsToWcs(pointToJs(args[pos++]), db.getUcs(), false);
      }
    } else if (mode.wPoly || mode.cPoly || mode.fence) {
      if (pos < args.length && args[pos].tag === 'CONS') {
        ptList = listToArray(args[pos++]).map(p => ucsToWcs(pointToJs(p), db.getUcs(), false));
      }
    } else if (modeStr && pos < args.length && args[pos].tag === 'CONS' && isNum(args[pos].car)) {
      pt1 = ucsToWcs(pointToJs(args[pos++]), db.getUcs(), false);
    }

    if (pos < args.length && !isNil(args[pos])) {
      filterLisp = args[pos++];
    }

    const filterFn = compileFilter(filterLisp);
    const curSpace = db.getSysvar('TILEMODE') === 1 ? 'Model' : (db.getSysvar('CTAB') || 'Layout1');
    const allTop = db.isInBlockEditor() ? db.getBlockEditorEntities() : db.getTopLevelEntities();

    let selected = [];
    if (mode.allDb) {
      selected = allTop.filter(e => (!mode.excludeLocked || !db.isLayerLocked(getDxfValue(e.dxf, 8))) && filterFn(e));
    } else if (mode.allNonFrozen) {
      selected = allTop.filter(e =>
        e.space.toUpperCase() === curSpace.toUpperCase() &&
        !db.isLayerFrozen(getDxfValue(e.dxf, 8)) &&
        (!mode.excludeLocked || !db.isLayerLocked(getDxfValue(e.dxf, 8))) &&
        filterFn(e)
      );
    } else if (mode.implied) {
      if (db.getSysvar('PICKFIRST') !== 0 && db.impliedSelection.length > 0) {
        selected = db.impliedSelection
          .map(id => db.getEntityById(id))
          .filter(e => e && !e.deleted && (!mode.excludeLocked || !db.isLayerLocked(getDxfValue(e.dxf, 8))) && filterFn(e));
      }
    } else if (mode.last) {
      const last = db.entlast();
      if (last && (!mode.excludeLocked || !db.isLayerLocked(getDxfValue(last.dxf, 8))) && filterFn(last)) selected = [last];
    } else if (mode.previous) {
      selected = db.previousSelection
        .map(id => db.getEntityById(id))
        .filter(e => e && !e.deleted && (!mode.excludeLocked || !db.isLayerLocked(getDxfValue(e.dxf, 8))) && filterFn(e));
    } else if (mode.window || mode.crossing || mode.box) {
      const isCrossing = mode.crossing || (mode.box && pt1 && pt2 && pt2[0] < pt1[0]);
      selected = allTop.filter(e =>
        e.space.toUpperCase() === curSpace.toUpperCase() &&
        db.isLayerVisible(getDxfValue(e.dxf, 8)) &&
        (!mode.excludeLocked || !db.isLayerLocked(getDxfValue(e.dxf, 8))) &&
        pt1 && pt2 && entityInBox(e, pt1, pt2, isCrossing, db) &&
        filterFn(e)
      );
    } else if (mode.wPoly || mode.cPoly) {
      selected = allTop.filter(e =>
        e.space.toUpperCase() === curSpace.toUpperCase() &&
        db.isLayerVisible(getDxfValue(e.dxf, 8)) &&
        (!mode.excludeLocked || !db.isLayerLocked(getDxfValue(e.dxf, 8))) &&
        ptList && entityInPolygon(e, ptList, mode.cPoly, db) &&
        filterFn(e)
      );
    } else if (mode.fence) {
      selected = allTop.filter(e =>
        e.space.toUpperCase() === curSpace.toUpperCase() &&
        db.isLayerVisible(getDxfValue(e.dxf, 8)) &&
        (!mode.excludeLocked || !db.isLayerLocked(getDxfValue(e.dxf, 8))) &&
        ptList && entityHitByFence(e, ptList, db) &&
        filterFn(e)
      );
    } else if (pt1) {
      const tol = (db.getSysvar('VIEWSIZE') || 200) * 0.025;
      selected = allTop.filter(e =>
        e.space.toUpperCase() === curSpace.toUpperCase() &&
        db.isLayerVisible(getDxfValue(e.dxf, 8)) &&
        (!mode.excludeLocked || !db.isLayerLocked(getDxfValue(e.dxf, 8))) &&
        entityNearPoint(e, pt1, tol, db) && filterFn(e)
      );
      if (mode.single && selected.length > 1) selected = [selected[0]];
    } else {
      // Interactive selection: if PICKFIRST=1 and implied selection exists (and not single-pick forced), AutoCAD consumes implied selection!
      if (!mode.single && !mode.singlePickPoint && db.getSysvar('PICKFIRST') !== 0 && db.impliedSelection.length > 0) {
        selected = db.impliedSelection
          .map(id => db.getEntityById(id))
          .filter(e => e && !e.deleted && (!mode.excludeLocked || !db.isLayerLocked(getDxfValue(e.dxf, 8))) && filterFn(e));
        db.impliedSelection = [];
      } else {
        const eligible = allTop.filter(e =>
          e.space.toUpperCase() === curSpace.toUpperCase() &&
          db.isLayerVisible(getDxfValue(e.dxf, 8)) &&
          (!mode.excludeLocked || !db.isLayerLocked(getDxfValue(e.dxf, 8))) &&
          filterFn(e)
        );
        const resp = await session.host.prompt({
          kind: 'SSGET',
          mode: modeStr,
          single: mode.single,
          excludeLocked: mode.excludeLocked,
          eligibleIds: eligible.map(e => e.id),
          prompt: mode.single ? 'Select object:' : 'Select objects:'
        });
        if (resp?.cancelled) throw new CancelError();
        if (resp === 'ALL' || resp?.all) {
          selected = eligible;
        } else if (Array.isArray(resp?.ids)) {
          selected = resp.ids
            .map(id => db.getEntityById(id))
            .filter(e => e && !e.deleted && (!mode.excludeLocked || !db.isLayerLocked(getDxfValue(e.dxf, 8))) && filterFn(e));
        } else if (resp?.handles) {
          selected = resp.handles
            .map(h => db.getEntityByHandle(h))
            .filter(e => e && !e.deleted && (!mode.excludeLocked || !db.isLayerLocked(getDxfValue(e.dxf, 8))) && filterFn(e));
        } else if (resp?.point) {
          const wpt = ucsToWcs(resp.point, db.getUcs(), false);
          const tol = (db.getSysvar('VIEWSIZE') || 200) * 0.04;
          selected = eligible.filter(e => entityNearPoint(e, wpt, tol, db));
        } else {
          selected = [];
        }
        if (mode.single && selected.length > 1) selected = [selected[0]];
      }
    }

    if (selected.length === 0) return NIL;
    const ids = selected.map(e => e.id);
    db.previousSelection = ids;
    const ps = makePickset(ids);
    ps.methodId = mode.fence ? 4
      : (mode.crossing || mode.cPoly) ? 3
      : (mode.window || mode.wPoly) ? 2
      : pt1 ? 1
      : 0;
    return ps;
  });

  // ---- Interactive Prompt & Console Functions ----
  def('PRINC', ([v, fd]) => {
    if (v === undefined) return makeStr('');
    const s = formatLisp(v, true);
    if (fd && fd.tag === 'FILE') session.vfs.writeRaw(fd.id, s);
    else session.print(s);
    return v;
  });
  def('PRIN1', ([v, fd]) => {
    if (v === undefined) return makeStr('');
    const s = formatLisp(v, false);
    if (fd && fd.tag === 'FILE') session.vfs.writeRaw(fd.id, s);
    else session.print(s);
    return v;
  });
  def('PRINT', ([v, fd]) => {
    const s = '\n' + formatLisp(v ?? NIL, false) + ' ';
    if (fd && fd.tag === 'FILE') session.vfs.writeRaw(fd.id, s);
    else session.print(s);
    return v ?? NIL;
  });
  def('PROMPT', ([s]) => { session.print(strVal(s, 'prompt')); return NIL; });
  def('TERPRI', () => { session.print('\n'); return NIL; });
  def('ALERT', ([s]) => { session.print(`\n[ALERT] ${strVal(s, 'alert')}\n`); return NIL; });
  def('TEXTSCR', () => { session.screenMode = 'TEXT'; return NIL; });
  def('TEXTPAGE', () => { session.screenMode = 'TEXT'; return NIL; });
  def('GRAPHSCR', () => { session.screenMode = 'GRAPHICS'; return NIL; });
  def('REDRAW', () => { session.transientGraphics = []; return NIL; });
  def('VMON', () => NIL);
  def('INITDIA', ([flag]) => {
    session.nextCmdDialogFlag = (flag === undefined || isNil(flag) || (isNum(flag) && flag.value !== 0)) ? 1 : 0;
    return NIL;
  });
  def('TRACE', (args) => {
    let last = NIL;
    for (const a of args) {
      const nm = a?.tag === 'SYM' ? a.name : (a?.name || null);
      if (nm) { session.tracedFunctions.add(nm.toUpperCase()); last = sym(nm.toUpperCase()); }
    }
    return last;
  });
  def('UNTRACE', (args) => {
    let last = NIL;
    for (const a of args) {
      const nm = a?.tag === 'SYM' ? a.name : (a?.name || null);
      if (nm) { session.tracedFunctions.delete(nm.toUpperCase()); last = sym(nm.toUpperCase()); }
    }
    return last;
  });
  // Default AutoCAD *error* handler (Autodesk AutoLISP Reference): bound at session start so
  // routines can save `(setq olderr *error*)` and call `(*error* msg)` or `(olderr msg)`.
  def('*ERROR*', ([msg]) => {
    const s = msg && msg.tag === 'STR' ? msg.value : '';
    if (s && !/cancel|quit|exit/i.test(s)) {
      session.print(`\nerror: ${s}`);
    }
    return NIL;
  });

  def('INITGET', ([bits, kwords]) => {
    let b = 0, kw = '';
    if (bits && isNum(bits)) {
      b = bits.value;
      if (kwords && kwords.tag === 'STR') kw = kwords.value;
    } else if (bits && bits.tag === 'STR') {
      kw = bits.value;
    }
    session.initget = { bits: b, keywords: kw };
    return NIL;
  });

  function consumeInitget() {
    const ig = session.initget || { bits: 0, keywords: '' };
    session.initget = { bits: 0, keywords: '' };
    return ig;
  }

  function parsePtAndPrompt(args, defaultPrompt) {
    let basePt = null, prompt = defaultPrompt;
    for (const a of args) {
      if (!a || isNil(a)) continue;
      if (a.tag === 'STR') prompt = a.value;
      else if (a.tag === 'CONS') basePt = pointToJs(a);
      else throw new LispError(`bad argument type: ${formatLisp(a)}`);
    }
    return { basePt, prompt };
  }

  def('GETPOINT', async (args) => {
    const ig = consumeInitget();
    const { basePt, prompt } = parsePtAndPrompt(args, 'Specify point: ');
    session.print(prompt);
    const resp = await session.host.prompt({ kind: 'GETPOINT', prompt, basePt, initget: ig });
    if (resp?.cancelled) throw new CancelError();
    if (resp === null || resp === undefined || resp.empty) {
      if (ig.bits & 1) throw new LispError('Null input disallowed by initget');
      return NIL;
    }
    const strResp = typeof resp === 'string' ? resp : (resp.keyword ?? (typeof resp.value === 'string' ? resp.value : undefined));
    if (strResp !== undefined) {
      const kw = matchKeyword(strResp, ig.keywords);
      if (kw) return makeStr(kw);
      if (ig.bits & 128) return makeStr(String(strResp));
      return NIL;
    }
    const pt = Array.isArray(resp) ? resp : resp.point;
    if (pt) {
      session.db.setSysvar('LASTPOINT', [pt[0] || 0, pt[1] || 0, pt[2] || 0]);
      return jsToPoint(pt);
    }
    return NIL;
  });

  def('GETCORNER', async (args) => {
    const ig = consumeInitget();
    const { basePt: pt0, prompt } = parsePtAndPrompt(args, 'Specify opposite corner: ');
    if (!pt0) throw new LispError('getcorner requires a base point');
    session.print(prompt);
    const resp = await session.host.prompt({ kind: 'GETCORNER', prompt, basePt: pt0, initget: ig });
    if (resp?.cancelled) throw new CancelError();
    if (!resp || resp.empty) return NIL;
    const pt = Array.isArray(resp) ? resp : resp.point;
    if (pt) {
      session.db.setSysvar('LASTPOINT', [pt[0] || 0, pt[1] || 0, pt[2] || 0]);
      return jsToPoint(pt);
    }
    return NIL;
  });

  def('GETKWORD', async ([promptArg]) => {
    const ig = consumeInitget();
    const prompt = promptArg?.tag === 'STR' ? promptArg.value : '';
    for (let attempt = 0; attempt < 8; attempt++) {
      if (prompt) session.print(prompt);
      const resp = await session.host.prompt({ kind: 'GETKWORD', prompt, initget: ig });
      if (resp?.cancelled) throw new CancelError();
      const raw = typeof resp === 'string' ? resp : (resp?.value ?? resp?.keyword ?? resp?.string ?? '');
      if (!raw || resp?.empty) {
        if ((ig.bits & 1) !== 0 && attempt < 7) { session.print('\nInvalid option keyword.\n'); continue; }
        return NIL;
      }
      const matched = matchKeyword(raw, ig.keywords);
      if (matched) return makeStr(matched);
      if ((ig.bits & 128) !== 0) return makeStr(String(raw));
      if (attempt < 7 && ig.keywords.length > 0) { session.print('\nInvalid option keyword.\n'); continue; }
      return makeStr(String(raw));
    }
    return NIL;
  });

  def('GETSTRING', async (args) => {
    consumeInitget();
    let allowSpaces = false, prompt = '';
    if (args.length === 1) {
      if (args[0].tag === 'STR') prompt = args[0].value;
      else allowSpaces = isTruthy(args[0]);
    } else if (args.length >= 2) {
      allowSpaces = isTruthy(args[0]);
      if (args[1].tag === 'STR') prompt = args[1].value;
    }
    if (prompt) session.print(prompt);
    const resp = await session.host.prompt({ kind: 'GETSTRING', prompt, allowSpaces });
    if (resp?.cancelled) throw new CancelError();
    if (resp === null || resp === undefined || resp.empty) return makeStr('');
    let strVal = typeof resp === 'string' ? resp : String(resp.value ?? '');
    if (!allowSpaces) {
      const wsIdx = strVal.search(/[ \t\r\n]/);
      if (wsIdx >= 0) strVal = strVal.slice(0, wsIdx);
    }
    return makeStr(strVal);
  });

  def('GETINT', async ([promptArg]) => {
    const ig = consumeInitget();
    const prompt = promptArg?.tag === 'STR' ? promptArg.value : '';
    for (let attempt = 0; attempt < 8; attempt++) {
      if (prompt) session.print(prompt);
      const resp = await session.host.prompt({ kind: 'GETINT', prompt, initget: ig });
      if (resp?.cancelled) throw new CancelError();
      if (resp === null || resp === undefined || resp.empty) {
        if ((ig.bits & 1) !== 0 && attempt < 7) { session.print('\nRequires an integer value.\n'); continue; }
        return NIL;
      }
      const raw = typeof resp === 'object' ? (resp.value ?? resp.keyword ?? resp.string) : resp;
      if (typeof raw === 'string') {
        const kw = matchKeyword(raw, ig.keywords);
        if (kw) return makeStr(kw);
        const n = parseInt(raw, 10);
        if (!Number.isNaN(n)) {
          if ((ig.bits & 2) !== 0 && n === 0 && attempt < 7) { session.print('\nValue must be nonzero.\n'); continue; }
          if ((ig.bits & 4) !== 0 && n < 0 && attempt < 7) { session.print('\nValue must not be negative.\n'); continue; }
          return makeInt(n);
        }
        if ((ig.bits & 128) !== 0) return makeStr(raw);
        return NIL;
      }
      const n = Math.trunc(Number(raw));
      if ((ig.bits & 2) !== 0 && n === 0 && attempt < 7) { session.print('\nValue must be nonzero.\n'); continue; }
      if ((ig.bits & 4) !== 0 && n < 0 && attempt < 7) { session.print('\nValue must not be negative.\n'); continue; }
      return makeInt(n);
    }
    return NIL;
  });

  def('GETREAL', async ([promptArg]) => {
    const ig = consumeInitget();
    const prompt = promptArg?.tag === 'STR' ? promptArg.value : '';
    for (let attempt = 0; attempt < 8; attempt++) {
      if (prompt) session.print(prompt);
      const resp = await session.host.prompt({ kind: 'GETREAL', prompt, initget: ig });
      if (resp?.cancelled) throw new CancelError();
      if (resp === null || resp === undefined || resp.empty) {
        if ((ig.bits & 1) !== 0 && attempt < 7) { session.print('\nRequires numeric value.\n'); continue; }
        return NIL;
      }
      const raw = typeof resp === 'object' ? (resp.value ?? resp.keyword ?? resp.string) : resp;
      if (typeof raw === 'string') {
        const kw = matchKeyword(raw, ig.keywords);
        if (kw) return makeStr(kw);
        const n = parseFloat(raw);
        if (Number.isFinite(n)) {
          if ((ig.bits & 2) !== 0 && n === 0 && attempt < 7) { session.print('\nValue must be nonzero.\n'); continue; }
          if ((ig.bits & 4) !== 0 && n < 0 && attempt < 7) { session.print('\nValue must not be negative.\n'); continue; }
          return makeReal(n);
        }
        if ((ig.bits & 128) !== 0) return makeStr(raw);
        return NIL;
      }
      const n = Number(raw);
      if ((ig.bits & 2) !== 0 && n === 0 && attempt < 7) { session.print('\nValue must be nonzero.\n'); continue; }
      if ((ig.bits & 4) !== 0 && n < 0 && attempt < 7) { session.print('\nValue must not be negative.\n'); continue; }
      return makeReal(n);
    }
    return NIL;
  });

  def('GETDIST', async (args) => {
    const ig = consumeInitget();
    const { basePt, prompt } = parsePtAndPrompt(args, '');
    for (let attempt = 0; attempt < 8; attempt++) {
      if (prompt) session.print(prompt);
      const resp = await session.host.prompt({ kind: 'GETDIST', prompt, basePt, initget: ig });
      if (resp?.cancelled) throw new CancelError();
      if (resp === null || resp === undefined || resp.empty) {
        if ((ig.bits & 1) !== 0 && attempt < 7) { session.print('\nRequires numeric distance or two points.\n'); continue; }
        return NIL;
      }
      const raw = typeof resp === 'object' ? (resp.value ?? resp.keyword ?? resp.string ?? resp.point) : resp;
      if (Array.isArray(raw) && basePt) {
        const d = (ig.bits & 64) !== 0
          ? Math.hypot((raw[0] || 0) - (basePt[0] || 0), (raw[1] || 0) - (basePt[1] || 0))
          : dist3(basePt, raw);
        if ((ig.bits & 2) !== 0 && d === 0 && attempt < 7) { session.print('\nValue must be nonzero.\n'); continue; }
        return makeReal(d);
      }
      if (typeof raw === 'string') {
        const kw = matchKeyword(raw, ig.keywords);
        if (kw) return makeStr(kw);
        const n = parseDistof(raw);
        if (n !== null) {
          if ((ig.bits & 2) !== 0 && n === 0 && attempt < 7) { session.print('\nValue must be nonzero.\n'); continue; }
          if ((ig.bits & 4) !== 0 && n < 0 && attempt < 7) { session.print('\nValue must not be negative.\n'); continue; }
          return makeReal(n);
        }
        if ((ig.bits & 128) !== 0) return makeStr(raw);
        return NIL;
      }
      const n = Number(raw);
      if ((ig.bits & 2) !== 0 && n === 0 && attempt < 7) { session.print('\nValue must be nonzero.\n'); continue; }
      if ((ig.bits & 4) !== 0 && n < 0 && attempt < 7) { session.print('\nValue must not be negative.\n'); continue; }
      return makeReal(n);
    }
    return NIL;
  });

  def('GETANGLE', async (args) => {
    const ig = consumeInitget();
    const { basePt, prompt } = parsePtAndPrompt(args, '');
    for (let attempt = 0; attempt < 8; attempt++) {
      if (prompt) session.print(prompt);
      const resp = await session.host.prompt({ kind: 'GETANGLE', prompt, basePt, initget: ig });
      if (resp?.cancelled) throw new CancelError();
      if (resp === null || resp === undefined || resp.empty) {
        if ((ig.bits & 1) !== 0 && attempt < 7) { session.print('\nRequires valid numeric angle or second point.\n'); continue; }
        return NIL;
      }
      const raw = typeof resp === 'object' ? (resp.value ?? resp.keyword ?? resp.string ?? resp.point) : resp;
      if (typeof raw === 'string') {
        const kw = matchKeyword(raw, ig.keywords);
        if (kw) return makeStr(kw);
        const parsed = parseAngtof(raw, Number(session.db.getSysvar('AUNITS') || 0));
        if (parsed !== null) {
          if ((ig.bits & 2) !== 0 && Math.abs(parsed) < 1e-12 && attempt < 7) { session.print('\nValue must be nonzero.\n'); continue; }
          return makeReal(normAngle(parsed));
        }
        if ((ig.bits & 128) !== 0) return makeStr(raw);
        return NIL;
      }
      if (Array.isArray(raw) && basePt) {
        const rawAng = Math.atan2(raw[1] - basePt[1], raw[0] - basePt[0]);
        const angbase = Number(session.db.getSysvar('ANGBASE') || 0);
        const angdir = Number(session.db.getSysvar('ANGDIR') || 0);
        return makeReal(normAngle(angdir ? (angbase - rawAng) : (rawAng - angbase)));
      }
      const rad = (Number(raw) * Math.PI) / 180;
      if ((ig.bits & 2) !== 0 && Math.abs(rad) < 1e-12 && attempt < 7) { session.print('\nValue must be nonzero.\n'); continue; }
      return makeReal(rad);
    }
    return NIL;
  });

  def('ENTSEL', async ([promptArg]) => {
    const ig = consumeInitget();
    const prompt = promptArg?.tag === 'STR' ? promptArg.value : '\nSelect object: ';
    session.print(prompt);
    const resp = await session.host.prompt({ kind: 'ENTSEL', prompt, initget: ig });
    if (resp?.cancelled) throw new CancelError();
    if (!resp || resp.empty || resp.enter) {
      session.db.setSysvar('ERRNO', resp?.enter ? 52 : (resp?.errno ?? 7));
      return NIL;
    }
    if (typeof resp === 'string' || resp.keyword) {
      const kw = matchKeyword(resp.keyword ?? resp, ig.keywords);
      if (kw) return makeStr(kw);
    }
    let ent = null;
    if (resp.id !== undefined) ent = session.db.getEntityById(resp.id);
    else if (resp.handle) ent = session.db.getEntityByHandle(resp.handle);
    else if (resp.point) {
      const wpt = ucsToWcs(resp.point, session.db.getUcs(), false);
      const tol = (session.db.getSysvar('VIEWSIZE') || 200) * 0.04;
      ent = session.db.getTopLevelEntities().find(e => entityNearPoint(e, wpt, tol, session.db));
    }
    if (!ent || ent.deleted) {
      session.db.setSysvar('ERRNO', 7);
      return NIL;
    }
    const pickPt = resp.point || getDxfValue(ent.dxf, 10) || [0, 0, 0];
    return arrayToList([makeEname(ent.id), jsToPoint(pickPt)]);
  });

  const buildInsertChainMatrix4 = (parentIds) => {
    const mul4 = (A, B) => {
      const C = [[0,0,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0]];
      for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) for (let k = 0; k < 4; k++) C[r][c] += A[r][k] * B[k][c];
      return C;
    };
    let M = [[1,0,0,0],[0,1,0,0],[0,0,1,0],[0,0,0,1]];
    // parentIds are innermost -> outermost; compose outer * inner
    for (let i = parentIds.length - 1; i >= 0; i--) {
      const p = session.db.getEntityById(parentIds[i]);
      if (!p || getDxfValue(p.dxf, 0) !== 'INSERT') continue;
      const ins = getDxfValue(p.dxf, 10) || [0, 0, 0];
      const sx = getDxfValue(p.dxf, 41) ?? 1, sy = getDxfValue(p.dxf, 42) ?? 1, sz = getDxfValue(p.dxf, 43) ?? 1;
      const rot = getDxfValue(p.dxf, 50) ?? 0;
      const ca = Math.cos(rot), sa = Math.sin(rot);
      const bname = String(getDxfValue(p.dxf, 2) || '').toUpperCase();
      const bp = session.db.tables.BLOCK.get(bname)?.basePoint || [0, 0, 0];
      const tx = ins[0] - (ca * sx * bp[0] - sa * sy * bp[1]);
      const ty = ins[1] - (sa * sx * bp[0] + ca * sy * bp[1]);
      const tz = (ins[2] || 0) - sz * (bp[2] || 0);
      const L = [[ca * sx, -sa * sy, 0, tx], [sa * sx, ca * sy, 0, ty], [0, 0, sz, tz], [0, 0, 0, 1]];
      M = mul4(M, L);
    }
    return M;
  };

  def('NENTSEL', async ([promptArg]) => {
    const ig = consumeInitget();
    const prompt = promptArg?.tag === 'STR' ? promptArg.value : '\nSelect nested object: ';
    session.print(prompt);
    const resp = await session.host.prompt({ kind: 'NENTSEL', prompt, initget: ig });
    if (resp?.cancelled) throw new CancelError();
    if (!resp || resp.empty || resp.enter) {
      session.db.setSysvar('ERRNO', resp?.enter ? 52 : (resp?.errno ?? 7));
      return NIL;
    }
    if (typeof resp === 'string' || resp.keyword) {
      const kw = matchKeyword(resp.keyword ?? resp, ig.keywords);
      if (kw) return makeStr(kw);
    }
    const ent = resp.id !== undefined ? session.db.getEntityById(resp.id)
      : (resp.entityId !== undefined ? session.db.getEntityById(resp.entityId)
      : (resp.handle ? session.db.getEntityByHandle(resp.handle) : null));
    if (!ent || ent.deleted) {
      session.db.setSysvar('ERRNO', 7);
      return NIL;
    }
    const pickPt = resp.point || getDxfValue(ent.dxf, 10) || [0, 0, 0];
    if (resp.nested || (Array.isArray(resp.parents) && resp.parents.length > 0) || ent.parentId) {
      const parentIds = Array.isArray(resp.parents) && resp.parents.length > 0
        ? resp.parents
        : (ent.parentId ? [ent.parentId] : [ent.id]);
      const M = buildInsertChainMatrix4(parentIds);
      // Per Autodesk Reference: nentsel returns 4x3 column vectors: (xVec yVec zVec originPt)
      const mat4x3 = [
        [M[0][0], M[1][0], M[2][0]],
        [M[0][1], M[1][1], M[2][1]],
        [M[0][2], M[1][2], M[2][2]],
        [M[0][3], M[1][3], M[2][3]]
      ].map(r => arrayToList(r.map(makeReal)));
      return arrayToList([makeEname(ent.id), jsToPoint(pickPt), arrayToList(mat4x3), arrayToList(parentIds.map(makeEname))]);
    }
    return arrayToList([makeEname(ent.id), jsToPoint(pickPt)]);
  });

  def('GRREAD', async ([track, allkeys, curtype]) => {
    const resp = await session.host.prompt({
      kind: 'GRREAD',
      track: isTruthy(track),
      allkeys: allkeys && !isNil(allkeys) ? numVal(allkeys) : 0,
      curtype: curtype && !isNil(curtype) ? numVal(curtype) : 0
    });
    if (resp?.cancelled) throw new CancelError();
    if (Array.isArray(resp)) {
      const code = resp[0];
      const val = Array.isArray(resp[1]) ? jsToPoint(resp[1]) : makeInt(resp[1]);
      return arrayToList([makeInt(code), val]);
    }
    if (resp && typeof resp === 'object') {
      if (resp.empty) return arrayToList([makeInt(2), makeInt(13)]);
      if (resp.mouse !== undefined) return arrayToList([makeInt(5), jsToPoint(resp.mouse)]);
      if (resp.click !== undefined) return arrayToList([makeInt(3), jsToPoint(resp.click)]);
      if (resp.key !== undefined && resp.code === undefined && resp.type === undefined) {
        return arrayToList([makeInt(2), makeInt(resp.key)]);
      }
      const code = resp.code ?? resp.type ?? 3;
      const rawVal = resp.value !== undefined ? resp.value : (resp.point !== undefined ? resp.point : (resp.key !== undefined ? resp.key : 13));
      const val = Array.isArray(rawVal) ? jsToPoint(rawVal) : makeInt(rawVal);
      return arrayToList([makeInt(code), val]);
    }
    throw new CancelError();
  });

  def('GRDRAW', ([from, to, color, highlight]) => {
    const p1 = ucsToWcs(pointToJs(from), session.db.getUcs(), false);
    const p2 = ucsToWcs(pointToJs(to), session.db.getUcs(), false);
    const c = intVal(color, 'grdraw');
    if (c === 0) {
      // AutoCAD grdraw with color 0 erases matching transient segment
      session.transientGraphics = session.transientGraphics.filter(g =>
        !(dist2(g.p1, p1) < 1e-6 && dist2(g.p2, p2) < 1e-6)
      );
    } else {
      session.transientGraphics.push({ kind: 'LINE', p1, p2, color: c, highlight: isTruthy(highlight) });
    }
    session.emitGraphics?.();
    return NIL;
  });

  def('GRVECS', ([vlist, trans]) => {
    const items = listToArray(vlist);
    let mat = null;
    if (trans && !isNil(trans)) {
      const rows = listToArray(trans).map(r => listToArray(r).map(x => numVal(x)));
      if (rows.length >= 3 && rows[0].length >= 4) mat = rows;
    }
    const xform = (pt) => {
      if (!mat) return pt;
      const [x, y, z = 0] = pt;
      return [
        mat[0][0] * x + mat[0][1] * y + mat[0][2] * z + mat[0][3],
        mat[1][0] * x + mat[1][1] * y + mat[1][2] * z + mat[1][3],
        mat[2][0] * x + mat[2][1] * y + mat[2][2] * z + mat[2][3]
      ];
    };
    let col = 7;
    let i = 0;
    while (i < items.length) {
      if (isNum(items[i])) {
        col = items[i++].value;
      } else if (i + 1 < items.length && items[i].tag === 'CONS' && items[i + 1].tag === 'CONS') {
        const p1 = ucsToWcs(xform(pointToJs(items[i])), session.db.getUcs(), false);
        const p2 = ucsToWcs(xform(pointToJs(items[i + 1])), session.db.getUcs(), false);
        if (col === 0) {
          session.transientGraphics = session.transientGraphics.filter(g =>
            !(dist2(g.p1, p1) < 1e-6 && dist2(g.p2, p2) < 1e-6)
          );
        } else {
          session.transientGraphics.push({ kind: 'LINE', p1, p2, color: Math.abs(col), highlight: col < 0 });
        }
        i += 2;
      } else {
        i++;
      }
    }
    session.emitGraphics?.();
    return NIL;
  });

  def('GETFILED', async ([title, defPath, ext, flags]) => {
    const resp = await session.host.prompt({
      kind: 'GETFILED',
      title: strVal(title, 'getfiled'),
      defaultPath: defPath?.tag === 'STR' ? defPath.value : '',
      ext: ext?.tag === 'STR' ? ext.value : '',
      flags: flags && !isNil(flags) ? intVal(flags) : 0
    });
    if (!resp || resp.cancelled || resp.empty) return NIL;
    return makeStr(typeof resp === 'string' ? resp : (resp.path || resp.value || ''));
  });

  // ---- Native AutoCAD Commands ----
  def('COMMAND', async (args) => {
    // AutoCAD 2015+ rule: (command ...) inside *error* fails unless (*push-error-using-command*) is active
    if (session.evaluator.inErrorHandler > 0 && session.errorModeStack?.at(-1) !== 'command') {
      throw new LispError('Cannot invoke (command) from *error* without prior call to (*push-error-using-command*)');
    }
    return executeNativeCommand(session, args, false);
  });
  def('COMMAND-S', async (args) => executeNativeCommand(session, args, false));
  def('VL-CMDF', async (args) => {
    if (session.evaluator.inErrorHandler > 0 && session.errorModeStack?.at(-1) !== 'command') {
      throw new LispError('Cannot invoke (command) from *error* without prior call to (*push-error-using-command*)');
    }
    return executeNativeCommand(session, args, true);
  });

  // ---- Virtual File System I/O ----
  def('OPEN', ([fpath, mode, enc]) => {
    const id = session.vfs.open(strVal(fpath, 'open'), strVal(mode, 'open'), enc && enc.tag === 'STR' ? enc.value : null);
    return id === null ? NIL : makeFileDesc(id);
  });
  def('CLOSE', ([fd]) => {
    if (!fd || fd.tag !== 'FILE') return NIL;
    session.vfs.close(fd.id);
    return NIL;
  });
  def('READ-LINE', ([fd]) => {
    if (!fd || fd.tag !== 'FILE') throw new LispError('read-line: bad file descriptor');
    const ln = session.vfs.readLine(fd.id);
    return ln === null ? NIL : makeStr(ln);
  });
  def('WRITE-LINE', ([str, fd]) => {
    const s = strVal(str, 'write-line');
    if (fd && fd.tag === 'FILE') session.vfs.writeLine(fd.id, s);
    else session.print(s + '\n');
    return makeStr(s);
  });
  def('FINDFILE', ([name]) => {
    const found = session.vfs.findFile(strVal(name, 'findfile'));
    return found ? makeStr(found) : NIL;
  });
  def('LOAD', async ([fpath, onFail]) => {
    let target = strVal(fpath, 'load');
    const tryFind = (cand) => {
      // First check relative to the currently loading file's VFS directory (supports "../lib/foo.lsp" and "sub/bar")
      if (!/^[a-zA-Z]:[\\/]/.test(cand) && session.loadDirStack?.length) {
        const curDir = session.loadDirStack[session.loadDirStack.length - 1];
        const rel = session.vfs.normalize(`${curDir}\\${cand}`);
        if (session.vfs.exists(rel)) return session.vfs.files.get(rel.toLowerCase()).path;
      }
      return session.vfs.findFile(cand);
    };
    let found = tryFind(target);
    if (!found && !target.toLowerCase().endsWith('.lsp')) found = tryFind(target + '.lsp');
    if (!found) {
      if (onFail !== undefined) return onFail;
      throw new LispError(`LOAD failed: "${target}" not found in virtual filesystem`);
    }
    const src = session.vfs.readFile(found);
    const foundDir = found.replace(/[\\/][^\\/]+$/, '');
    if (!session.loadDirStack) session.loadDirStack = [];
    session.loadDirStack.push(foundDir);
    try {
      return await session.evaluator.evalSource(src, found);
    } finally {
      session.loadDirStack.pop();
    }
  });
  def('STARTAPP', ([app, ...rest]) => {
    const appStr = strVal(app, 'startapp');
    const argStr = rest.map(a => a && a.tag === 'STR' ? a.value : formatLisp(a, true)).join(' ');
    // Sandboxed: record external launch request without ever spawning a host OS process!
    session.recordedExternalCalls.push({ kind: 'startapp', app: appStr, arg: argStr });
    return makeInt(1);
  });

  // ---- DCL Dialog Functions ----
  def('LOAD_DIALOG', ([fpath]) => makeInt(session.dcl.loadDialog(session.vfs, strVal(fpath, 'load_dialog'))));
  def('NEW_DIALOG', ([dlgName, dclId, defAction]) => session.dcl.newDialog(
    strVal(dlgName), intVal(dclId), defAction && defAction.tag === 'STR' ? defAction.value : null
  ) ? T_SYM : NIL);
  def('UNLOAD_DIALOG', ([dclId]) => { session.dcl.unloadDialog(intVal(dclId)); return NIL; });
  def('START_LIST', ([key, op, idx]) => {
    const k = session.dcl.startList(strVal(key), op && !isNil(op) ? intVal(op) : 3, idx && !isNil(idx) ? intVal(idx) : 0);
    return k ? makeStr(k) : NIL;
  });
  def('ADD_LIST', ([s]) => {
    const v = session.dcl.addList(strVal(s));
    return v !== null ? makeStr(v) : NIL;
  });
  def('END_LIST', () => { session.dcl.endList(); return NIL; });
  def('ACTION_TILE', ([key, expr]) => session.dcl.actionTile(strVal(key), strVal(expr)) ? T_SYM : NIL);
  def('SET_TILE', ([key, val]) => makeStr(session.dcl.setTile(strVal(key), strVal(val))));
  def('GET_TILE', ([key]) => makeStr(session.dcl.getTile(strVal(key))));
  def('MODE_TILE', ([key, mode]) => { session.dcl.modeTile(strVal(key), intVal(mode)); return NIL; });
  def('CLIENT_DATA_TILE', ([key, data]) => { session.dcl.clientDataTile(strVal(key), strVal(data)); return NIL; });
  def('DONE_DIALOG', ([status]) => {
    const pt = session.dcl.doneDialog(status && !isNil(status) ? intVal(status) : 0);
    return jsToPoint(pt, true);
  });
  def('TERM_DIALOG', () => { session.dcl.termDialog(); return NIL; });
  def('START_DIALOG', async () => {
    const status = await session.dcl.startDialog(session.host, async (actionExpr, dclVars) => {
      // Bind $key, $value, $data, $reason, $x, $y dynamically in current scope and evaluate action string!
      const saved = env.pushLocals(['$KEY', '$VALUE', '$DATA', '$REASON', '$X', '$Y']);
      env.set('$KEY', makeStr(dclVars.$key || ''));
      env.set('$VALUE', makeStr(dclVars.$value || ''));
      env.set('$DATA', makeStr(dclVars.$data || ''));
      env.set('$REASON', makeInt(dclVars.$reason || 1));
      env.set('$X', makeInt(dclVars.$x ?? 0));
      env.set('$Y', makeInt(dclVars.$y ?? 0));
      try {
        await session.evaluator.evalSource(actionExpr, '<dcl-action>');
      } finally {
        env.popLocals(saved);
      }
    });
    return makeInt(status);
  });

  // ---- Visual LISP (vl-*) Functions ----
  def('VL-CATCH-ALL-APPLY', async ([fn, argList]) => {
    try {
      const f = session.evaluator.resolveCallable(fn);
      const args = isNil(argList) ? [] : listToArray(argList);
      return await session.evaluator.applyFn(f, args, fn.name || 'VL-CATCH-ALL-APPLY');
    } catch (err) {
      if (err instanceof CancelError || err instanceof ExitError || err instanceof StepLimitError) throw err;
      if (err instanceof UnsupportedError) {
        session.unsupportedEncountered.push({ feature: err.feature, detail: err.detail, file: err.file, line: err.line });
        // Only allow catch-all fallback for explicit optional external integrations (e.g., optional Excel conversion in QTYBASE)
        if (!err.allowCatchAllFallback) {
          throw err;
        }
        return makeCatchError(err.message, err.feature);
      }
      return makeCatchError(err.message || String(err));
    }
  });
  def('VL-CATCH-ALL-ERROR-P', ([v]) => (v && v.tag === 'VL-CATCH-ALL-APPLY-ERROR') ? T_SYM : NIL);
  def('VL-CATCH-ALL-ERROR-MESSAGE', ([v]) => {
    if (!v || v.tag !== 'VL-CATCH-ALL-APPLY-ERROR') throw new LispError('bad argument type: VL-CATCH-ALL-APPLY-ERROR');
    return makeStr(v.message);
  });

  def('VL-STRING-SEARCH', ([pat, str, startPos]) => {
    const s = strVal(str, 'vl-string-search');
    const p = strVal(pat, 'vl-string-search');
    const pos = s.indexOf(p, startPos && !isNil(startPos) ? intVal(startPos) : 0);
    return pos >= 0 ? makeInt(pos) : NIL;
  });
  def('VL-STRING-TRIM', ([chars, str]) => {
    const set = new Set(strVal(chars));
    let s = strVal(str);
    let a = 0, b = s.length;
    while (a < b && set.has(s[a])) a++;
    while (b > a && set.has(s[b - 1])) b--;
    return makeStr(s.slice(a, b));
  });
  def('VL-STRING-LEFT-TRIM', ([chars, str]) => {
    const set = new Set(strVal(chars));
    let s = strVal(str);
    let a = 0;
    while (a < s.length && set.has(s[a])) a++;
    return makeStr(s.slice(a));
  });
  def('VL-STRING-RIGHT-TRIM', ([chars, str]) => {
    const set = new Set(strVal(chars));
    let s = strVal(str);
    let b = s.length;
    while (b > 0 && set.has(s[b - 1])) b--;
    return makeStr(s.slice(0, b));
  });
  def('VL-STRING-TRANSLATE', ([srcSet, dstSet, str]) => {
    const src = strVal(srcSet), dst = strVal(dstSet), s = strVal(str);
    let out = '';
    for (const ch of s) {
      const i = src.indexOf(ch);
      out += (i >= 0 && i < dst.length) ? dst[i] : ch;
    }
    return makeStr(out);
  });
  def('VL-STRING-SUBST', ([newStr, pat, str, startPos]) => {
    const s = strVal(str), p = strVal(pat), rep = strVal(newStr);
    const from = startPos && !isNil(startPos) ? intVal(startPos) : 0;
    const idx = s.indexOf(p, from);
    if (idx < 0) return makeStr(s);
    return makeStr(s.slice(0, idx) + rep + s.slice(idx + p.length));
  });
  def('VL-STRING->LIST', ([s]) => arrayToList([...strVal(s)].map(c => makeInt(c.charCodeAt(0)))));
  def('VL-LIST->STRING', ([lst]) => makeStr(listToArray(lst).map(n => String.fromCharCode(intVal(n))).join('')));
  def('VL-PRINC-TO-STRING', ([v]) => makeStr(formatLisp(v ?? NIL, true)));
  def('VL-PRIN1-TO-STRING', ([v]) => makeStr(formatLisp(v ?? NIL, false)));
  def('VL-SYMBOL-NAME', ([s]) => {
    if (isNil(s)) return makeStr('NIL');
    if (!s || s.tag !== 'SYM') throw new LispError('vl-symbol-name: bad argument type');
    return makeStr(s.name);
  });

  def('VL-SORT', async ([lst, cmpFn]) => {
    if (isNil(lst)) return NIL;
    const arr = listToArray(lst);
    const f = cmpFn.tag === 'SYM' ? env.get(cmpFn.name) : cmpFn;
    // Stable async merge sort (cannot use JS sync Array.prototype.sort with async Lisp comparator!)
    async function mergeSort(a) {
      if (a.length <= 1) return a;
      const mid = a.length >> 1;
      const left = await mergeSort(a.slice(0, mid));
      const right = await mergeSort(a.slice(mid));
      const res = [];
      let i = 0, j = 0;
      while (i < left.length && j < right.length) {
        const lt = await session.evaluator.applyFn(f, [right[j], left[i]], 'VL-SORT');
        if (isTruthy(lt)) res.push(right[j++]);
        else res.push(left[i++]);
      }
      while (i < left.length) res.push(left[i++]);
      while (j < right.length) res.push(right[j++]);
      return res;
    }
    const sorted = await mergeSort(arr);
    // Per Autodesk AutoLISP Reference (vl-sort): duplicate equal elements are eliminated
    // (e.g. (vl-sort '(3 2 1 3) '<) => (1 2 3)), while non-equal structures (e.g. association pairs
    // with distinct keys) are retained. Use vl-sort-i to preserve all duplicate indices.
    const deduped = [];
    for (const item of sorted) {
      if (deduped.length === 0 || !lispEqual(deduped[deduped.length - 1], item, 0)) {
        deduped.push(item);
      }
    }
    return arrayToList(deduped);
  });

  def('VL-SORT-I', async ([lst, cmpFn]) => {
    if (isNil(lst)) return NIL;
    const arr = listToArray(lst).map((val, idx) => ({ val, idx }));
    const f = cmpFn.tag === 'SYM' ? env.get(cmpFn.name) : cmpFn;
    async function mergeSort(a) {
      if (a.length <= 1) return a;
      const mid = a.length >> 1;
      const left = await mergeSort(a.slice(0, mid));
      const right = await mergeSort(a.slice(mid));
      const res = [];
      let i = 0, j = 0;
      while (i < left.length && j < right.length) {
        const lt = await session.evaluator.applyFn(f, [right[j].val, left[i].val], 'VL-SORT-I');
        if (isTruthy(lt)) res.push(right[j++]);
        else res.push(left[i++]);
      }
      while (i < left.length) res.push(left[i++]);
      while (j < right.length) res.push(right[j++]);
      return res;
    }
    return arrayToList((await mergeSort(arr)).map(x => makeInt(x.idx)));
  });

  def('VL-REMOVE', ([elem, lst]) => {
    if (isNil(lst)) return NIL;
    return arrayToList(listToArray(lst).filter(x => !lispEqual(x, elem, 0)));
  });
  def('VL-REMOVE-IF', async ([pred, lst]) => {
    if (isNil(lst)) return NIL;
    const f = pred.tag === 'SYM' ? env.get(pred.name) : pred;
    const out = [];
    for (const x of listToArray(lst)) {
      if (isNil(await session.evaluator.applyFn(f, [x], 'VL-REMOVE-IF'))) out.push(x);
    }
    return arrayToList(out);
  });
  def('VL-REMOVE-IF-NOT', async ([pred, lst]) => {
    if (isNil(lst)) return NIL;
    const f = pred.tag === 'SYM' ? env.get(pred.name) : pred;
    const out = [];
    for (const x of listToArray(lst)) {
      if (isTruthy(await session.evaluator.applyFn(f, [x], 'VL-REMOVE-IF-NOT'))) out.push(x);
    }
    return arrayToList(out);
  });
  def('VL-SOME', async ([pred, ...lists]) => {
    const f = pred.tag === 'SYM' ? env.get(pred.name) : pred;
    const arrs = lists.map(l => isNil(l) ? [] : listToArray(l));
    let len = arrs[0].length;
    for (let i = 1; i < arrs.length; i++) if (arrs[i].length < len) len = arrs[i].length;
    for (let i = 0; i < len; i++) {
      const r = await session.evaluator.applyFn(f, arrs.map(a => a[i]), 'VL-SOME');
      if (isTruthy(r)) return r;
    }
    return NIL;
  });
  def('VL-EVERY', async ([pred, ...lists]) => {
    const f = pred.tag === 'SYM' ? env.get(pred.name) : pred;
    const arrs = lists.map(l => isNil(l) ? [] : listToArray(l));
    let len = arrs[0].length;
    for (let i = 1; i < arrs.length; i++) if (arrs[i].length < len) len = arrs[i].length;
    for (let i = 0; i < len; i++) {
      const r = await session.evaluator.applyFn(f, arrs.map(a => a[i]), 'VL-EVERY');
      if (isNil(r)) return NIL;
    }
    return T_SYM;
  });
  def('VL-POSITION', ([elem, lst]) => {
    if (isNil(lst)) return NIL;
    const idx = listToArray(lst).findIndex(x => lispEqual(x, elem, 0));
    return idx >= 0 ? makeInt(idx) : NIL;
  });

  // Visual LISP VFS file helpers
  def('VL-FILE-DELETE', ([p]) => session.vfs.deleteFile(strVal(p)) ? T_SYM : NIL);
  def('VL-FILE-DIRECTORY-P', ([p]) => session.vfs.isDirectory(strVal(p)) ? T_SYM : NIL);
  def('VL-FILE-SIZE', ([p]) => {
    const st = session.vfs.stat(strVal(p));
    return st ? makeInt(st.size) : NIL;
  });
  def('VL-MKDIR', ([p]) => session.vfs.mkdir(strVal(p)) ? T_SYM : NIL);
  def('VL-DIRECTORY-FILES', ([dir, pat, mode]) => {
    const d = dir && dir.tag === 'STR' ? dir.value : 'C:\\SDS_VFS\\WORK';
    const p = pat && pat.tag === 'STR' ? pat.value : '*';
    const m = mode && isNum(mode) ? mode.value : 0;
    const list = session.vfs.listDirectory(d, p, m, (name, pattern) => wcmatch(name.toUpperCase(), pattern.toUpperCase()));
    return list ? arrayToList(list.map(makeStr)) : NIL;
  });
  def('VL-FILENAME-DIRECTORY', ([p]) => makeStr(filenameDirectory(strVal(p))));
  def('VL-FILENAME-BASE', ([p]) => makeStr(filenameBase(strVal(p))));
  def('VL-FILENAME-EXTENSION', ([p]) => {
    const ext = filenameExtension(strVal(p));
    return ext ? makeStr(ext) : NIL;
  });
  def('VL-FILENAME-MKTEMP', ([pat, dir, ext]) => makeStr(session.vfs.mktemp(
    pat && pat.tag === 'STR' ? pat.value : 'tmp',
    dir && dir.tag === 'STR' ? dir.value : session.db.getSysvar('TEMPPREFIX'),
    ext && ext.tag === 'STR' ? ext.value : '.tmp'
  )));
  def('VL-FILE-COPY', ([src, dst, append]) => {
    const n = session.vfs.copyFile(strVal(src, 'vl-file-copy'), strVal(dst, 'vl-file-copy'), isTruthy(append), false);
    return n === null ? NIL : makeInt(n);
  });
  def('VL-FILE-RENAME', ([src, dst]) => session.vfs.renameFile(strVal(src), strVal(dst)) ? T_SYM : NIL);
  def('VL-FILE-SYSTIME', ([p]) => {
    const st = session.vfs.systime(strVal(p));
    return st ? arrayToList(st.map(makeInt)) : NIL;
  });

  // ---- Extended Universal AutoLISP & Visual LISP Library ----
  // Ensures third-party / recreated AutoLISP routines work faithfully online!

  // Symbol & meta introspection
  def('ATOMS-FAMILY', ([fmt, symList]) => {
    const asStr = intVal(fmt, 'atoms-family') === 1;
    const emitSym = (name) => asStr ? makeStr(name) : sym(name);
    if (symList && !isNil(symList)) {
      return arrayToList(listToArray(symList).map(s => {
        const nm = s.tag === 'STR' ? s.value.toUpperCase() : s.tag === 'SYM' ? s.name : '';
        return env.bindings.has(nm) ? emitSym(nm) : NIL;
      }));
    }
    return arrayToList([...env.bindings.keys()].map(emitSym));
  });
  def('DEFUN-Q-LIST-REF', ([fnSym]) => {
    if (!fnSym || fnSym.tag !== 'SYM') return NIL;
    const fn = env.get(fnSym.name);
    if (!fn || isNil(fn)) return NIL;
    if (fn.tag === 'CONS') return fn;
    if (fn.tag !== 'USUBR') return NIL;
    const pList = arrayToList([
      ...fn.params.map(sym),
      ...(fn.locals.length ? [sym('/'), ...fn.locals.map(sym)] : [])
    ]);
    return cons(pList, arrayToList(fn.body));
  });
  def('DEFUN-Q-LIST-SET', ([fnSym, defList]) => {
    if (!fnSym || fnSym.tag !== 'SYM' || isNil(defList) || defList.tag !== 'CONS') return NIL;
    env.set(fnSym.name, defList);
    return fnSym;
  });
  def('ACAD_STRLSORT', ([lst]) => {
    if (isNil(lst)) return NIL;
    const arr = listToArray(lst).map(x => strVal(x, 'acad_strlsort'));
    arr.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    return arrayToList(arr.map(makeStr));
  });
  def('ACAD_COLORDLG', async ([defaultColor, flag]) => {
    const defCol = defaultColor && isNum(defaultColor) ? intVal(defaultColor) : 7;
    const resp = await session.host.prompt({ kind: 'GETINT', prompt: `\nSelect ACI color <${defCol}>: `, defaultValue: defCol });
    if (!resp || resp.cancelled) return NIL;
    if (resp.empty) return makeInt(defCol);
    return makeInt(typeof resp === 'number' ? resp : Number(resp.value ?? defCol));
  });
  def('VER', () => makeStr('Visual LISP 2024 (SDS Emulator)'));
  def('GC', () => NIL);
  def('ALLOC', ([n]) => makeInt(n && isNum(n) ? intVal(n) : 1024));
  def('MEM', () => NIL);
  def('GETCNAME', ([name]) => {
    const s = strVal(name, 'getcname');
    return makeStr(s.startsWith('_') ? s.slice(1) : '_' + s);
  });
  def('GETORIENT', async (args) => {
    const ig = consumeInitget();
    const { basePt, prompt: promptStr } = parsePtAndPrompt(args, '\nSpecify angle: ');
    if (promptStr) session.print(promptStr);
    const resp = await session.host.prompt({ kind: 'GETANGLE', prompt: promptStr, basePoint: basePt, basePt, initget: ig, keywords: ig.keywords, bits: ig.bits });
    if (!resp || resp.cancelled) throw new CancelError('Function cancelled');
    if (resp.empty) return NIL;
    if (resp.keyword) {
      const kw = matchKeyword(resp.keyword, ig.keywords);
      return makeStr(kw || resp.keyword);
    }
    const raw = typeof resp === 'object' ? (resp.value ?? resp.string ?? resp.point) : resp;
    if (typeof raw === 'string') {
      const kw = matchKeyword(raw, ig.keywords);
      if (kw) return makeStr(kw);
      const parsed = parseAngtof(raw, Number(session.db.getSysvar('AUNITS') || 0));
      if (parsed !== null) return makeReal(normAngle(parsed));
      return NIL;
    }
    if (Array.isArray(raw) && basePt) {
      return makeReal(normAngle(Math.atan2(raw[1] - basePt[1], raw[0] - basePt[0])));
    }
    return makeReal(typeof raw === 'number' ? raw : Number(raw ?? 0));
  });

  // Character-level VFS I/O
  def('READ-CHAR', ([fd]) => {
    if (!fd || fd.tag !== 'FILE') throw new LispError('read-char: bad file descriptor');
    const c = session.vfs.readChar(fd.id);
    return c === null ? NIL : makeInt(c);
  });
  def('WRITE-CHAR', ([code, fd]) => {
    const ch = intVal(code, 'write-char');
    if (fd && fd.tag === 'FILE') session.vfs.writeChar(ch, fd.id);
    else session.print(String.fromCharCode(ch));
    return makeInt(ch);
  });

  // Dictionary CRUD
  def('DICTADD', ([dictEname, key, objEname]) => {
    if (!dictEname || dictEname.tag !== 'ENAME' || !objEname || objEname.tag !== 'ENAME') return NIL;
    const res = session.db.dictAdd(dictEname.id, strVal(key, 'dictadd'), objEname.id);
    return res !== null ? makeEname(res) : NIL;
  });
  def('DICTREMOVE', ([dictEname, key]) => {
    if (!dictEname || dictEname.tag !== 'ENAME') return NIL;
    const res = session.db.dictRemove(dictEname.id, strVal(key, 'dictremove'));
    return res !== null ? makeEname(res) : NIL;
  });
  def('DICTRENAME', ([dictEname, oldKey, newKey]) => {
    if (!dictEname || dictEname.tag !== 'ENAME') return NIL;
    const res = session.db.dictRename(dictEname.id, strVal(oldKey), strVal(newKey));
    return res !== null ? makeStr(res) : NIL;
  });

  // Nested entity pick with 4x4 transform matrix
  const resolveNestedPick = (ent, wpt, tol, depth = 0) => {
    if (!ent || ent.deleted || depth > 16) return null;
    const etype = getDxfValue(ent.dxf, 0);
    if (etype !== 'INSERT') return { entId: ent.id, parents: ent.parentId ? [ent.parentId] : [] };
    // Check ATTRIB subentities attached to this INSERT first
    if (Array.isArray(ent.subentities)) {
      for (const sid of ent.subentities) {
        const sub = session.db.getEntityById(sid);
        if (sub && !sub.deleted && getDxfValue(sub.dxf, 0) === 'ATTRIB' && entityNearPoint(sub, wpt, tol, session.db)) {
          return { entId: sub.id, parents: [ent.id] };
        }
      }
    }
    const bname = String(getDxfValue(ent.dxf, 2) || '').toUpperCase();
    const blk = session.db.tables.BLOCK.get(bname);
    if (!blk || !Array.isArray(blk.entities) || blk.entities.length === 0) return { entId: ent.id, parents: [] };
    const ins = getDxfValue(ent.dxf, 10) || [0, 0, 0];
    const sx = getDxfValue(ent.dxf, 41) ?? 1, sy = getDxfValue(ent.dxf, 42) ?? 1, sz = getDxfValue(ent.dxf, 43) ?? 1;
    const rot = getDxfValue(ent.dxf, 50) ?? 0;
    const ca = Math.cos(rot), sa = Math.sin(rot);
    const bp = blk.basePoint || [0, 0, 0];
    const dx = (wpt[0] || 0) - (ins[0] || 0);
    const dy = (wpt[1] || 0) - (ins[1] || 0);
    const dz = (wpt[2] || 0) - (ins[2] || 0);
    const rx = ca * dx + sa * dy;
    const ry = -sa * dx + ca * dy;
    const lpt = [
      (Math.abs(sx) > 1e-12 ? rx / sx : rx) + (bp[0] || 0),
      (Math.abs(sy) > 1e-12 ? ry / sy : ry) + (bp[1] || 0),
      (Math.abs(sz) > 1e-12 ? dz / sz : dz) + (bp[2] || 0)
    ];
    const localTol = tol / Math.max(1e-6, Math.min(Math.abs(sx) || 1, Math.abs(sy) || 1));
    for (const child of blk.entities) {
      if (!child || child.deleted) continue;
      if (entityNearPoint(child, lpt, localTol, session.db)) {
        const deeper = resolveNestedPick(child, lpt, localTol, depth + 1);
        if (deeper) return { entId: deeper.entId, parents: [...deeper.parents, ent.id] };
        return { entId: child.id, parents: [ent.id] };
      }
    }
    return { entId: ent.id, parents: [] };
  };

  def('NENTSELP', async (args) => {
    let promptStr = '\nSelect object: ';
    let pickPt = null;
    if (args.length === 1) {
      if (args[0].tag === 'STR') promptStr = args[0].value;
      else pickPt = pointToJs(args[0]);
    } else if (args.length >= 2) {
      promptStr = strVal(args[0]);
      pickPt = pointToJs(args[1]);
    }
    let entId = null;
    let respParents = null;
    let pt = pickPt || [0, 0, 0];
    if (pickPt) {
      const wpt = ucsToWcs(pickPt, session.db.getUcs(), false);
      const hit = session.db.getTopLevelEntities().find(e => entityNearPoint(e, wpt, 2.0, session.db));
      if (hit) {
        const resolved = resolveNestedPick(hit, wpt, 2.0, 0);
        entId = resolved ? resolved.entId : hit.id;
        if (resolved && resolved.parents.length) respParents = resolved.parents;
      }
    } else {
      const resp = await session.host.prompt({ kind: 'NENTSEL', prompt: promptStr });
      if (!resp || resp.cancelled) throw new CancelError('Function cancelled');
      if (resp.empty || resp.enter) {
        session.db.setSysvar('ERRNO', resp.enter ? 52 : (resp.errno ?? 7));
        return NIL;
      }
      entId = resp.entityId ?? resp.id ?? null;
      if (Array.isArray(resp.parents)) respParents = resp.parents;
      if (resp.point) pt = resp.point;
    }
    if (!entId) {
      session.db.setSysvar('ERRNO', 7);
      return NIL;
    }
    const ent = session.db.getEntityById(entId);
    const parentIds = (respParents && respParents.length) ? respParents : (ent && ent.parentId ? [ent.parentId] : []);
    // Per Autodesk AutoLISP Reference: nentselp returns a 2-element list (ename pickpt)
    // for non-nested top-level entities, and a 4-element list (ename pickpt 4x4-matrix parents)
    // only when the selected entity is nested inside a block/xref/complex entity.
    if (parentIds.length === 0) {
      return arrayToList([makeEname(entId), jsToPoint(pt)]);
    }
    const M = buildInsertChainMatrix4(parentIds);
    const mat4x4 = M.map(r => arrayToList(r.map(makeReal)));
    const parents = arrayToList(parentIds.map(makeEname));
    return arrayToList([makeEname(entId), jsToPoint(pt), arrayToList(mat4x4), parents]);
  });

  // Selection set metadata (method IDs: 0=non-specific, 1=pick, 2=window/WP, 3=crossing/CP, 4=fence)
  def('SSNAMEX', ([ss, idx]) => {
    if (!ss || ss.tag !== 'PICKSET') return NIL;
    const mid = Number.isInteger(ss.methodId) ? ss.methodId : 0;
    const makeEntry = (id) => arrayToList([makeInt(mid), makeEname(id), makeInt(0)]);
    if (idx !== undefined && !isNil(idx)) {
      const i = Math.trunc(numVal(idx, 'ssnamex'));
      if (i < 0 || i >= ss.ids.length) return NIL;
      return makeEntry(ss.ids[i]);
    }
    return arrayToList(ss.ids.map(makeEntry));
  });

  // Geometric OSNAP solver
  def('OSNAP', ([ptLisp, modeStr]) => {
    const ucs = session.db.getUcs();
    const pt = ucsToWcs(pointToJs(ptLisp), ucs, false);
    const modes = strVal(modeStr, 'osnap').toUpperCase().split(',').map(s => s.trim().replace(/^_+/, ''));
    let bestPt = null;
    let bestD = Infinity;
    const consider = (cand) => {
      if (!cand) return;
      const d = dist3(pt, cand);
      if (d < bestD) { bestD = d; bestPt = [cand[0], cand[1], cand[2] || 0]; }
    };
    const want = (k) => modes.some(m => m.startsWith(k));
    const visibleEnts = session.db.getTopLevelEntities().filter(e => session.db.isLayerVisible(getDxfValue(e.dxf, 8) || '0'));
    for (const ent of visibleEnts) {
      const t = getDxfValue(ent.dxf, 0);
      if (t === 'LINE') {
        const p0 = getDxfValue(ent.dxf, 10), p1 = getDxfValue(ent.dxf, 11);
        if (want('END')) { consider(p0); consider(p1); }
        if (want('MID')) consider([(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, ((p0[2] || 0) + (p1[2] || 0)) / 2]);
        if (want('NEA') || want('PER')) {
          const cp = curveClosestPointTo(ent, pt, false, session.db);
          if (cp) consider(cp.point);
        }
      } else if (t === 'CIRCLE' || t === 'ARC') {
        const c = getDxfValue(ent.dxf, 10), r = getDxfValue(ent.dxf, 40) || 0;
        const sa = t === 'ARC' ? normAngle(getDxfValue(ent.dxf, 50) || 0) : 0;
        let ea = t === 'ARC' ? normAngle(getDxfValue(ent.dxf, 51) || 0) : TWO_PI;
        if (t === 'ARC' && ea <= sa) ea += TWO_PI;
        if (want('CEN')) consider(c);
        if (want('QUA')) {
          for (const a of [0, Math.PI / 2, Math.PI, 1.5 * Math.PI]) {
            if (t === 'ARC') {
              const onArc = (a >= sa - 1e-9 && a <= ea + 1e-9) || (a + TWO_PI >= sa - 1e-9 && a + TWO_PI <= ea + 1e-9);
              if (!onArc) continue;
            }
            consider([c[0] + r * Math.cos(a), c[1] + r * Math.sin(a), c[2] || 0]);
          }
        }
        if (t === 'ARC') {
          if (want('END')) {
            consider([c[0] + r * Math.cos(sa), c[1] + r * Math.sin(sa), c[2] || 0]);
            consider([c[0] + r * Math.cos(ea), c[1] + r * Math.sin(ea), c[2] || 0]);
          }
          if (want('MID')) {
            const ma = (sa + ea) / 2;
            consider([c[0] + r * Math.cos(ma), c[1] + r * Math.sin(ma), c[2] || 0]);
          }
        }
        if (want('TAN') && r > 1e-12) {
          const dx = pt[0] - c[0], dy = pt[1] - c[1];
          const d = Math.hypot(dx, dy);
          if (d > r + 1e-9) {
            const baseA = Math.atan2(dy, dx);
            const alpha = Math.acos(Math.min(1, r / d));
            for (const ta of [baseA + alpha, baseA - alpha]) {
              consider([c[0] + r * Math.cos(ta), c[1] + r * Math.sin(ta), c[2] || 0]);
            }
          }
        }
        if (want('NEA') || want('PER')) {
          const cp = curveClosestPointTo(ent, pt, false, session.db);
          if (cp) consider(cp.point);
        }
      } else if (t === 'ELLIPSE' || t === 'SPLINE') {
        if (t === 'ELLIPSE' && want('CEN')) consider(getDxfValue(ent.dxf, 10));
        if (want('END')) {
          const sp = curveStartParam(ent, session.db), ep = curveEndParam(ent, session.db);
          if (sp !== null) consider(curvePointAtParam(ent, sp, session.db));
          if (ep !== null) consider(curvePointAtParam(ent, ep, session.db));
        }
        if (want('NEA')) {
          const cp = curveClosestPointTo(ent, pt, false, session.db);
          if (cp) consider(cp.point);
        }
      } else if (t === 'LWPOLYLINE') {
        const { verts, closed, elevation } = extractLwPolyVerts(ent.dxf);
        if (want('END')) for (const v of verts) consider([v.x, v.y, elevation]);
        if (want('MID')) {
          const cnt = closed ? verts.length : verts.length - 1;
          for (let i = 0; i < cnt; i++) {
            const a = verts[i], b = verts[(i + 1) % verts.length];
            if (Math.abs(a.bulge || 0) > 1e-9) {
              const mp = curvePointAtParam(ent, i + 0.5, session.db);
              if (mp) consider(mp);
            } else {
              consider([(a.x + b.x) / 2, (a.y + b.y) / 2, elevation]);
            }
          }
        }
        if (want('NEA') || want('PER')) {
          const cp = curveClosestPointTo(ent, pt, false, session.db);
          if (cp) consider(cp.point);
        }
      } else if ((t === 'INSERT' || t === 'TEXT' || t === 'MTEXT') && want('INS')) {
        consider(getDxfValue(ent.dxf, 10));
      } else if (t === 'POINT' && want('NOD')) {
        consider(getDxfValue(ent.dxf, 10));
      }
    }
    if (want('INT')) {
      const curves = visibleEnts.filter(e =>
        ['LINE', 'CIRCLE', 'ARC', 'LWPOLYLINE', 'POLYLINE', 'ELLIPSE'].includes(getDxfValue(e.dxf, 0))
      );
      for (let i = 0; i < curves.length; i++) {
        for (let j = i + 1; j < curves.length; j++) {
          const pts = intersectEntities(curves[i], curves[j], 0, session.db);
          for (const ip of pts) consider(ip);
        }
      }
    }
    return bestPt ? jsToPoint(wcsToUcs(bestPt, ucs, false)) : NIL;
  });

  // AutoCAD Unit Conversion (cvunit — aligned with acad.unt)
  const UNIT_MAP = {
    // Length -> meters
    M: ['len', 1], METER: ['len', 1], METERS: ['len', 1], METRE: ['len', 1], METRES: ['len', 1],
    CM: ['len', 0.01], CENTIMETER: ['len', 0.01], CENTIMETERS: ['len', 0.01],
    MM: ['len', 0.001], MILLIMETER: ['len', 0.001], MILLIMETERS: ['len', 0.001], MILLIMETRE: ['len', 0.001], MILLIMETRES: ['len', 0.001],
    CM: ['len', 0.01], CENTIMETER: ['len', 0.01], CENTIMETERS: ['len', 0.01], CENTIMETRE: ['len', 0.01], CENTIMETRES: ['len', 0.01],
    M: ['len', 1], METER: ['len', 1], METERS: ['len', 1], METRE: ['len', 1], METRES: ['len', 1],
    MICRON: ['len', 1e-6], MICRONS: ['len', 1e-6], MICROMETER: ['len', 1e-6], MICROMETERS: ['len', 1e-6],
    KM: ['len', 1000], KILOMETER: ['len', 1000], KILOMETERS: ['len', 1000], KILOMETRE: ['len', 1000], KILOMETRES: ['len', 1000],
    IN: ['len', 0.0254], INCH: ['len', 0.0254], INCHES: ['len', 0.0254],
    FT: ['len', 0.3048], FOOT: ['len', 0.3048], FEET: ['len', 0.3048],
    'SURVEY FOOT': ['len', 1200 / 3937], 'SURVEY FEET': ['len', 1200 / 3937],
    YD: ['len', 0.9144], YARD: ['len', 0.9144], YARDS: ['len', 0.9144],
    CHAIN: ['len', 20.1168], CHAINS: ['len', 20.1168],
    ROD: ['len', 5.0292], RODS: ['len', 5.0292],
    FURLONG: ['len', 201.168], FURLONGS: ['len', 201.168],
    MI: ['len', 1609.344], MILE: ['len', 1609.344], MILES: ['len', 1609.344],
    'NAUTICAL MILE': ['len', 1852], 'NAUTICAL MILES': ['len', 1852],
    // Angle -> radians
    RAD: ['ang', 1], RADIAN: ['ang', 1], RADIANS: ['ang', 1],
    DEG: ['ang', Math.PI / 180], DEGREE: ['ang', Math.PI / 180], DEGREES: ['ang', Math.PI / 180],
    GRAD: ['ang', Math.PI / 200], GRADS: ['ang', Math.PI / 200],
    CIRCLE: ['ang', TWO_PI], CIRCLES: ['ang', TWO_PI],
    // Area -> square meters
    'SQ M': ['area', 1], 'SQ METER': ['area', 1], 'SQ METERS': ['area', 1], 'SQ METRE': ['area', 1], 'SQ METRES': ['area', 1],
    'SQUARE M': ['area', 1], 'SQUARE METER': ['area', 1], 'SQUARE METERS': ['area', 1], 'SQUARE METRE': ['area', 1], 'SQUARE METRES': ['area', 1],
    'SQ CM': ['area', 1e-4], 'SQ CENTIMETER': ['area', 1e-4], 'SQ CENTIMETERS': ['area', 1e-4], 'SQUARE CENTIMETER': ['area', 1e-4], 'SQUARE CENTIMETERS': ['area', 1e-4],
    'SQ MM': ['area', 1e-6], 'SQ MILLIMETER': ['area', 1e-6], 'SQ MILLIMETERS': ['area', 1e-6], 'SQUARE MILLIMETER': ['area', 1e-6], 'SQUARE MILLIMETERS': ['area', 1e-6],
    'SQ KM': ['area', 1e6], 'SQ KILOMETER': ['area', 1e6], 'SQ KILOMETERS': ['area', 1e6], 'SQUARE KILOMETER': ['area', 1e6], 'SQUARE KILOMETERS': ['area', 1e6],
    'SQ FT': ['area', 0.09290304], 'SQ FOOT': ['area', 0.09290304], 'SQ FEET': ['area', 0.09290304],
    'SQUARE FT': ['area', 0.09290304], 'SQUARE FOOT': ['area', 0.09290304], 'SQUARE FEET': ['area', 0.09290304],
    'SQ IN': ['area', 0.00064516], 'SQ INCH': ['area', 0.00064516], 'SQ INCHES': ['area', 0.00064516], 'SQUARE INCH': ['area', 0.00064516], 'SQUARE INCHES': ['area', 0.00064516],
    'SQ YD': ['area', 0.83612736], 'SQ YARD': ['area', 0.83612736], 'SQ YARDS': ['area', 0.83612736], 'SQUARE YARD': ['area', 0.83612736], 'SQUARE YARDS': ['area', 0.83612736],
    'SQ MI': ['area', 2589988.110336], 'SQ MILE': ['area', 2589988.110336], 'SQ MILES': ['area', 2589988.110336], 'SQUARE MILE': ['area', 2589988.110336], 'SQUARE MILES': ['area', 2589988.110336],
    ACRE: ['area', 4046.8564224], ACRES: ['area', 4046.8564224],
    HECTARE: ['area', 10000], HECTARES: ['area', 10000],
    // Volume -> cubic meters
    'CU M': ['vol', 1], 'CU METER': ['vol', 1], 'CU METERS': ['vol', 1], 'CUBIC METER': ['vol', 1], 'CUBIC METERS': ['vol', 1],
    'CU FT': ['vol', 0.028316846592], 'CU FOOT': ['vol', 0.028316846592], 'CU FEET': ['vol', 0.028316846592], 'CUBIC FOOT': ['vol', 0.028316846592], 'CUBIC FEET': ['vol', 0.028316846592],
    'CU IN': ['vol', 0.000016387064], 'CU INCH': ['vol', 0.000016387064], 'CU INCHES': ['vol', 0.000016387064], 'CUBIC INCH': ['vol', 0.000016387064], 'CUBIC INCHES': ['vol', 0.000016387064],
    'CU YD': ['vol', 0.764554857984], 'CU YARD': ['vol', 0.764554857984], 'CU YARDS': ['vol', 0.764554857984], 'CUBIC YARD': ['vol', 0.764554857984], 'CUBIC YARDS': ['vol', 0.764554857984],
    LITER: ['vol', 0.001], LITERS: ['vol', 0.001], LITRE: ['vol', 0.001], LITRES: ['vol', 0.001],
    GALLON: ['vol', 0.003785411784], GALLONS: ['vol', 0.003785411784],
    // Time -> seconds
    SEC: ['time', 1], SECOND: ['time', 1], SECONDS: ['time', 1],
    MIN: ['time', 60], MINUTE: ['time', 60], MINUTES: ['time', 60],
    HR: ['time', 3600], HOUR: ['time', 3600], HOURS: ['time', 3600],
    DAY: ['time', 86400], DAYS: ['time', 86400],
    // Mass -> kilograms
    GRAM: ['mass', 0.001], GRAMS: ['mass', 0.001], KG: ['mass', 1], KILOGRAM: ['mass', 1], KILOGRAMS: ['mass', 1],
    LB: ['mass', 0.45359237], LBS: ['mass', 0.45359237], POUND: ['mass', 0.45359237], POUNDS: ['mass', 0.45359237],
    OZ: ['mass', 0.028349523125], OUNCE: ['mass', 0.028349523125], OUNCES: ['mass', 0.028349523125],
    TON: ['mass', 907.18474], TONS: ['mass', 907.18474], TONNE: ['mass', 1000], TONNES: ['mass', 1000], 'METRIC TON': ['mass', 1000]
  };
  const normUnitKey = (s) => s.trim().replace(/[_\s]+/g, ' ').toUpperCase();
  def('CVUNIT', ([val, fromStr, toStr]) => {
    const f = UNIT_MAP[normUnitKey(strVal(fromStr, 'cvunit'))];
    const t = UNIT_MAP[normUnitKey(strVal(toStr, 'cvunit'))];
    if (!f || !t || f[0] !== t[0]) return NIL;
    const factor = f[1] / t[1];
    if (isNum(val)) return makeReal(val.value * factor);
    if (val && val.tag === 'CONS') {
      return arrayToList(listToArray(val).map(x => makeReal(numVal(x, 'cvunit') * factor)));
    }
    return NIL;
  });

  // Session-local cfg, status, vports, DCL image tiles
  def('GETCFG', ([key]) => {
    const k = strVal(key, 'getcfg').toUpperCase();
    return session.cfgStore.has(k) ? makeStr(session.cfgStore.get(k)) : NIL;
  });
  def('SETCFG', ([key, val]) => {
    const k = strVal(key, 'setcfg').toUpperCase();
    const v = strVal(val, 'setcfg');
    session.cfgStore.set(k, v);
    return makeStr(v);
  });
  def('GRCLEAR', () => { session.transientGraphics = []; session.emitGraphics(); return NIL; });
  def('BPOLY', async ([ptArg, ssArg, _optsArg]) => {
    if (!ptArg || isNil(ptArg)) return NIL;
    const pt = pointToJs(ptArg);
    const prevLastId = session.db.entlast()?.id ?? null;
    const prevFilter = session._bpolyFilterIds || null;
    if (ssArg && ssArg.tag === 'PICKSET') session._bpolyFilterIds = new Set(ssArg.ids);
    try {
      await executeNativeCommand(session, [makeStr('_.-BOUNDARY'), jsToPoint(pt), makeStr('')], false);
    } finally {
      session._bpolyFilterIds = prevFilter;
    }
    const afterLast = session.db.entlast();
    return (afterLast && afterLast.id !== prevLastId) ? makeEname(afterLast.id) : NIL;
  });
  def('GRTEXT', ([box, text]) => text && text.tag === 'STR' ? text : NIL);
  def('VPORTS', () => arrayToList([arrayToList([makeInt(session.db.getSysvar('CVPORT') || 2), jsToPoint([0, 0], true), jsToPoint([1, 1], true)])]));
  def('MENUGROUP', ([name]) => {
    const k = strVal(name, 'menugroup').toUpperCase();
    const rec = session.menuGroups.get(k);
    return rec ? makeStr(rec.name) : NIL;
  });
  def('VL-LOAD-ALL', async ([fileArg]) => {
    const fn = strVal(fileArg, 'vl-load-all');
    const tryNames = /\.[a-z0-9]+$/i.test(fn) ? [fn] : [fn, fn + '.lsp'];
    let resolved = null;
    for (const cand of tryNames) {
      resolved = session.vfs.findFile(cand) || (session.vfs.exists(cand) ? cand : null);
      if (resolved) break;
    }
    if (!resolved) throw new LispError(`vl-load-all failed: "${fn}" not found in virtual filesystem`);
    const src = session.vfs.readFile(resolved);
    return session.evaluator.evalSource(src, resolved);
  });
  def('VL-EXIT-WITH-ERROR', ([msg]) => {
    throw new LispError(msg?.tag === 'STR' ? msg.value : formatLisp(msg ?? NIL));
  });
  def('VL-EXIT-WITH-VALUE', ([val]) => val ?? NIL);
  // Official Autodesk Express Tools error/sysvar/undo helpers
  const restoreAcetErrorRecord = (rec) => {
    if (!rec) return;
    for (const [nm, val] of rec.saved) {
      try { session.db.setSysvar(nm, val); } catch { /* ignore read-only */ }
    }
    if (rec.undoStarted && session.db.undoDepth > 0) session.db.endUndoGroup();
    if (rec.prevError !== undefined) {
      session.evaluator.env.set('*ERROR*', rec.prevError);
      session.evaluator.errorFrameDepth = rec.prevErrDepth ?? -1;
    }
  };
  def('ACET-ERROR-INIT', ([specList]) => {
    const saved = [];
    let undoStarted = false;
    let customErrExpr = null;
    if (specList && !isNil(specList) && specList.tag === 'CONS') {
      const items = listToArray(specList);
      const svList = items[0];
      if (svList && !isNil(svList) && svList.tag === 'CONS') {
        const flat = listToArray(svList);
        for (let i = 0; i + 1 < flat.length; i += 2) {
          const nm = flat[i]?.tag === 'STR' ? flat[i].value.toUpperCase() : (flat[i]?.tag === 'SYM' ? flat[i].name.toUpperCase() : null);
          if (!nm) continue;
          const prev = session.db.getSysvar(nm);
          if (prev !== undefined) saved.push([nm, prev]);
          const nv = flat[i + 1];
          if (isNum(nv)) session.db.setSysvar(nm, nv.value);
          else if (nv?.tag === 'STR') session.db.setSysvar(nm, nv.value);
          else if (nv?.tag === 'CONS') session.db.setSysvar(nm, pointToJs(nv));
        }
      }
      if (items[1] && isTruthy(items[1])) {
        session.db.beginUndoGroup();
        undoStarted = true;
      }
      if (items[2] && !isNil(items[2])) customErrExpr = items[2];
    }
    const prevError = session.evaluator.env.get('*ERROR*');
    const prevErrDepth = session.evaluator.errorFrameDepth;
    const rec = { saved, undoStarted, customErrExpr, prevError, prevErrDepth };
    session.acetErrorStack.push(rec);
    const acetErrHandler = {
      tag: 'SUBR',
      name: 'ACET-ERROR-HANDLER',
      special: false,
      fn: async ([msg]) => {
        const idx = session.acetErrorStack.lastIndexOf(rec);
        if (idx >= 0) session.acetErrorStack.splice(idx, 1);
        if (rec.customErrExpr) {
          try { await session.evaluator.evalNode(rec.customErrExpr); } catch { /* ignore cleanup error */ }
        }
        restoreAcetErrorRecord(rec);
        const m = msg?.tag === 'STR' ? msg.value : '';
        if (m && !/cancel|quit|exit/i.test(m)) session.print(`\n; error: ${m}`);
        return NIL;
      }
    };
    session.evaluator.setSymbol('*ERROR*', acetErrHandler);
    return T_SYM;
  });
  def('ACET-ERROR-RESTORE', () => {
    const rec = session.acetErrorStack.pop();
    restoreAcetErrorRecord(rec);
    return NIL;
  });
  def('ACET-UCS-GET', ([nameArg]) => {
    if (nameArg && nameArg.tag === 'STR') {
      const rec = session.db.tables.UCS.get(nameArg.value.toUpperCase());
      if (!rec) return NIL;
      return arrayToList([jsToPoint(rec.org), jsToPoint(rec.xdir), jsToPoint(rec.ydir)]);
    }
    const u = session.db.getUcs();
    return arrayToList([jsToPoint(u.org), jsToPoint(u.xdir), jsToPoint(u.ydir)]);
  });
  def('ACET-UCS-SET', ([spec]) => {
    if (spec && spec.tag === 'CONS') {
      const parts = listToArray(spec);
      if (parts.length >= 3) {
        session.db.setSysvar('UCSORG', pointToJs(parts[0]));
        session.db.setSysvar('UCSXDIR', pointToJs(parts[1]));
        session.db.setSysvar('UCSYDIR', pointToJs(parts[2]));
        return T_SYM;
      }
    }
    return NIL;
  });
  def('ARX', () => arrayToList(['acismui.arx', 'geom3d.crx'].map(makeStr)));
  def('ACET-SS-REDRAW', ([ss, mode]) => {
    if (ss && ss.tag === 'PICKSET') {
      const m = mode && isNum(mode) ? mode.value : 1;
      for (const id of ss.ids) {
        const e = session.db.getEntityById(id);
        if (e && !e.deleted) e.highlighted = (m === 3);
      }
    }
    return NIL;
  });
  def('ACET-STR-FIND', ([findArg, strArg, ignoreCase, startPos]) => {
    let f = strVal(findArg, 'acet-str-find');
    let s = strVal(strArg, 'acet-str-find');
    if (isTruthy(ignoreCase)) { f = f.toUpperCase(); s = s.toUpperCase(); }
    const from = startPos && isNum(startPos) ? Math.max(0, intVal(startPos) - 1) : 0;
    const pos = s.indexOf(f, from);
    return pos >= 0 ? makeInt(pos + 1) : NIL;
  });
  def('ACET-STR-TO-LIST', ([delimArg, strArg]) => {
    const d = strVal(delimArg, 'acet-str-to-list');
    const s = strVal(strArg, 'acet-str-to-list');
    if (!d) return arrayToList([makeStr(s)]);
    return arrayToList(s.split(d).map(makeStr));
  });
  def('ACET-STR-REPLACE', ([findArg, replArg, strArg, ignoreCase]) => {
    const f = strVal(findArg, 'acet-str-replace');
    const r = strVal(replArg, 'acet-str-replace');
    const s = strVal(strArg, 'acet-str-replace');
    if (!f) return makeStr(s);
    const rx = new RegExp(f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), isTruthy(ignoreCase) ? 'gi' : 'g');
    return makeStr(s.replace(rx, () => r));
  });
  def('ACET-STR-FORMAT', (args) => {
    let fmt = strVal(args[0], 'acet-str-format');
    for (let i = 1; i < args.length; i++) {
      const a = args[i];
      const v = a?.tag === 'STR' ? a.value : formatLisp(a ?? NIL);
      fmt = fmt.replace(new RegExp(`%${i}`, 'g'), () => v);
    }
    return makeStr(fmt);
  });
  def('ACET-LIST-REMOVE-DUPLICATES', ([lst, fuzzArg]) => {
    if (isNil(lst)) return NIL;
    const fuzz = fuzzArg && isNum(fuzzArg) ? fuzzArg.value : 0;
    const out = [];
    for (const item of listToArray(lst)) {
      if (!out.some(prev => lispEqual(prev, item, fuzz))) out.push(item);
    }
    return arrayToList(out);
  });
  def('ACET-LIST-M-ASSOC', ([key, alist]) => {
    if (isNil(alist)) return NIL;
    const hits = [];
    for (const pair of listToArray(alist)) {
      if (pair?.tag === 'CONS' && lispEqual(pair.car, key)) hits.push(pair);
    }
    return hits.length ? arrayToList(hits) : NIL;
  });
  def('ACET-LIST-REMOVE-NTH', ([nArg, lst]) => {
    if (isNil(lst)) return NIL;
    const n = intVal(nArg, 'acet-list-remove-nth');
    const arr = listToArray(lst);
    if (n >= 0 && n < arr.length) arr.splice(n, 1);
    return arrayToList(arr);
  });
  def('SETFUNHELP', ([cfunc, helpfile, topic]) => {
    const fn = strVal(cfunc, 'setfunhelp').toUpperCase();
    session.cfgStore.set(`FUNHELP:${fn}`, `${helpfile && !isNil(helpfile) ? strVal(helpfile) : ''}|${topic && !isNil(topic) ? strVal(topic) : ''}`);
    return makeStr(fn);
  });
  def('START_IMAGE', ([key]) => {
    const k = strVal(key, 'start_image');
    session.activeImageTile = k;
    session.dclImageTiles.set(k, []);
    return makeStr(k);
  });
  def('FILL_IMAGE', ([x1, y1, width, height, color]) => {
    if (!session.activeImageTile) throw new LispError('fill_image: no active image tile (call start_image first)');
    session.dclImageTiles.get(session.activeImageTile).push({
      op: 'fill', x: intVal(x1), y: intVal(y1), w: intVal(width), h: intVal(height), color: intVal(color)
    });
    return makeInt(intVal(color));
  });
  def('VECTOR_IMAGE', ([x1, y1, x2, y2, color]) => {
    if (!session.activeImageTile) throw new LispError('vector_image: no active image tile (call start_image first)');
    session.dclImageTiles.get(session.activeImageTile).push({
      op: 'vector', x1: intVal(x1), y1: intVal(y1), x2: intVal(x2), y2: intVal(y2), color: intVal(color)
    });
    return makeInt(intVal(color));
  });
  def('SLIDE_IMAGE', ([_x1, _y1, _w, _h, sld]) => {
    throw new UnsupportedError('FUNCTION:SLIDE_IMAGE', `Binary AutoCAD slide file "${sld ? strVal(sld) : ''}" cannot be rendered in emulator`);
  });
  def('END_IMAGE', () => {
    const prev = session.activeImageTile;
    session.activeImageTile = null;
    return prev ? makeStr(prev) : NIL;
  });
  def('DIMX_TILE', () => makeInt(120));
  def('DIMY_TILE', () => makeInt(60));

  // Visual LISP extended list / string / symbol / blackboard / isolated virtual registry
  def('VL-CONSP', ([x]) => (x && x.tag === 'CONS') ? T_SYM : NIL);
  def('VL-LIST*', (args) => {
    if (args.length === 0) return NIL;
    let tail = args[args.length - 1];
    for (let i = args.length - 2; i >= 0; i--) tail = cons(args[i], tail);
    return tail;
  });
  def('VL-LIST-LENGTH', ([lst]) => {
    if (isNil(lst)) return makeInt(0);
    let cur = lst, n = 0;
    while (cur && cur.tag === 'CONS') { n++; cur = cur.cdr; }
    return isNil(cur) ? makeInt(n) : NIL;
  });
  def('VL-SYMBOLP', ([x]) => (x && (x.tag === 'SYM' || isNil(x))) ? T_SYM : NIL);
  def('VL-SYMBOL-VALUE', ([s]) => {
    if (isNil(s)) return NIL;
    if (!s || s.tag !== 'SYM') throw new LispError('vl-symbol-value: expected symbol');
    return env.get(s.name);
  });
  def('VL-STRING-ELT', ([str, pos]) => {
    const s = strVal(str), i = intVal(pos);
    if (i < 0 || i >= s.length) throw new LispError('vl-string-elt: index out of range');
    return makeInt(s.charCodeAt(i));
  });
  def('VL-STRING-MISMATCH', ([s1, s2, p1, p2, ignoreCase]) => {
    let a = strVal(s1).slice(p1 && !isNil(p1) ? intVal(p1) : 0);
    let b = strVal(s2).slice(p2 && !isNil(p2) ? intVal(p2) : 0);
    if (isTruthy(ignoreCase)) { a = a.toUpperCase(); b = b.toUpperCase(); }
    let i = 0;
    while (i < a.length && i < b.length && a[i] === b[i]) i++;
    return makeInt(i);
  });
  def('VL-STRING-POSITION', ([charCode, str, startPos, fromEnd]) => {
    const ch = String.fromCharCode(intVal(charCode));
    const s = strVal(str);
    const start = startPos && !isNil(startPos) ? Math.max(0, intVal(startPos)) : 0;
    if (isTruthy(fromEnd)) {
      const idx = s.lastIndexOf(ch);
      return idx >= start ? makeInt(idx) : NIL;
    }
    const idx = s.indexOf(ch, start);
    return idx >= 0 ? makeInt(idx) : NIL;
  });
  def('VL-MEMBER-IF', async ([pred, lst]) => {
    const f = session.evaluator.resolveCallable(pred);
    let cur = lst ?? NIL;
    while (cur && cur.tag === 'CONS') {
      if (isTruthy(await session.evaluator.applyFn(f, [cur.car], 'VL-MEMBER-IF'))) return cur;
      cur = cur.cdr;
    }
    return NIL;
  });
  def('VL-MEMBER-IF-NOT', async ([pred, lst]) => {
    const f = session.evaluator.resolveCallable(pred);
    let cur = lst ?? NIL;
    while (cur && cur.tag === 'CONS') {
      if (isNil(await session.evaluator.applyFn(f, [cur.car], 'VL-MEMBER-IF-NOT'))) return cur;
      cur = cur.cdr;
    }
    return NIL;
  });
  def('VL-BT', () => {
    const lines = session.evaluator.callStack.map((f, i) => `[${i}] (${f.name}) ${f.file}:${f.line}`);
    session.print('\n' + lines.join('\n') + '\n');
    return NIL;
  });
  def('VL-BB-SET', ([s, v]) => {
    if (!s || s.tag !== 'SYM') throw new LispError('vl-bb-set: expected symbol');
    session.blackboard.set(s.name, v ?? NIL);
    return v ?? NIL;
  });
  def('VL-BB-REF', ([s]) => {
    if (!s || s.tag !== 'SYM') return NIL;
    return session.blackboard.has(s.name) ? session.blackboard.get(s.name) : NIL;
  });
  def('VL-PROPAGATE', ([s]) => {
    if (!s || s.tag !== 'SYM') return NIL;
    const v = env.get(s.name);
    session.blackboard.set(s.name.toUpperCase(), v);
    return v;
  });
  def('VL-DOC-SET', ([s, v]) => {
    if (!s || s.tag !== 'SYM') return NIL;
    return env.set(s.name, v ?? NIL);
  });
  def('VL-DOC-REF', ([s]) => (s && s.tag === 'SYM') ? env.get(s.name) : NIL);

  // Express Tools filename utilities (acet-filename-*)
  def('ACET-FILENAME-EXT-REMOVE', ([p]) => {
    if (!p || p.tag !== 'STR') return NIL;
    const s = p.value;
    const lastSep = Math.max(s.lastIndexOf('\\'), s.lastIndexOf('/'));
    const lastDot = s.lastIndexOf('.');
    return makeStr(lastDot > lastSep ? s.slice(0, lastDot) : s);
  });
  def('ACET-FILENAME-PATH-REMOVE', ([p]) => {
    if (!p || p.tag !== 'STR') return NIL;
    const s = p.value;
    const lastSep = Math.max(s.lastIndexOf('\\'), s.lastIndexOf('/'));
    return makeStr(lastSep >= 0 ? s.slice(lastSep + 1) : s);
  });
  def('ACET-FILENAME-DIRECTORY', ([p]) => {
    if (!p || p.tag !== 'STR') return NIL;
    const s = p.value;
    const lastSep = Math.max(s.lastIndexOf('\\'), s.lastIndexOf('/'));
    return makeStr(lastSep >= 0 ? s.slice(0, lastSep) : '');
  });
  def('ACET-FILENAME-EXTENSION', ([p]) => {
    if (!p || p.tag !== 'STR') return NIL;
    const s = p.value;
    const lastSep = Math.max(s.lastIndexOf('\\'), s.lastIndexOf('/'));
    const lastDot = s.lastIndexOf('.');
    return lastDot > lastSep ? makeStr(s.slice(lastDot)) : NIL;
  });
  def('ACET-FILENAME-VALID', ([p]) => {
    if (!p || p.tag !== 'STR' || !p.value) return NIL;
    return /[<>"|?*]/.test(p.value) ? NIL : T_SYM;
  });

  // Express Tools selection-set utilities
  def('ACET-SS-NEW', ([ename]) => {
    const ids = [];
    if (ename && ename.tag === 'ENAME') ids.push(ename.id);
    return makePickset(ids);
  });
  def('ACET-SS-TO-LIST', ([ss]) => {
    if (!ss || ss.tag !== 'PICKSET') return NIL;
    return arrayToList(ss.ids.map(makeEname));
  });
  def('ACET-LIST-TO-SS', ([lst]) => {
    if (isNil(lst)) return makePickset([]);
    const ids = listToArray(lst).filter(x => x && x.tag === 'ENAME').map(x => x.id);
    return makePickset([...new Set(ids)]);
  });
  def('ACET-SS-UNION', (args) => {
    const ids = new Set();
    for (const a of args) {
      if (a && a.tag === 'PICKSET') {
        for (let i = 0; i < a.ids.length; i++) ids.add(a.ids[i]);
      } else if (a && a.tag === 'CONS') {
        for (const item of listToArray(a)) {
          if (item && item.tag === 'PICKSET') {
            for (let i = 0; i < item.ids.length; i++) ids.add(item.ids[i]);
          }
        }
      }
    }
    return makePickset([...ids]);
  });
  def('ACET-SS-INTERSECTION', (args) => {
    const sets = [];
    for (const a of args) {
      if (a && a.tag === 'PICKSET') sets.push(a.ids);
      else if (a && a.tag === 'CONS') {
        for (const item of listToArray(a)) if (item && item.tag === 'PICKSET') sets.push(item.ids);
      }
    }
    if (sets.length === 0) return NIL;
    let common = [...sets[0]];
    for (let i = 1; i < sets.length; i++) {
      const s = new Set(sets[i]);
      common = common.filter(id => s.has(id));
    }
    return makePickset(common);
  });
  def('ACET-SS-REMOVE', ([remArg, fromArg]) => {
    if (!fromArg || fromArg.tag !== 'PICKSET') return NIL;
    const drop = new Set();
    if (remArg && remArg.tag === 'PICKSET') for (const id of remArg.ids) drop.add(id);
    else if (remArg && remArg.tag === 'ENAME') drop.add(remArg.id);
    return makePickset(fromArg.ids.filter(id => !drop.has(id)));
  });
  def('ACET-ENT-GEOMEXTENTS', ([ename]) => {
    if (!ename || ename.tag !== 'ENAME') throw new LispError('acet-ent-geomextents: bad argument type');
    const ent = session.db.getEntityById(ename.id);
    if (!ent || ent.deleted) return NIL;
    const bb = entityBoundingBox(ent, session.db);
    return bb ? arrayToList([jsToPoint(bb.min), jsToPoint(bb.max)]) : NIL;
  });
  def('ACET-GEOM-EXTENTS', ([ss]) => {
    if (!ss || ss.tag !== 'PICKSET' || ss.ids.length === 0) return NIL;
    let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (const id of ss.ids) {
      const e = session.db.getEntityById(id);
      if (!e || e.deleted) continue;
      const bb = entityBoundingBox(e, session.db);
      if (!bb) continue;
      minX = Math.min(minX, bb.min[0]); minY = Math.min(minY, bb.min[1]); minZ = Math.min(minZ, bb.min[2] || 0);
      maxX = Math.max(maxX, bb.max[0]); maxY = Math.max(maxY, bb.max[1]); maxZ = Math.max(maxZ, bb.max[2] || 0);
    }
    return Number.isFinite(minX) ? arrayToList([jsToPoint([minX, minY, minZ]), jsToPoint([maxX, maxY, maxZ])]) : NIL;
  });
  def('ACET-GEOM-MIDPOINT', ([p1, p2]) => {
    const a = pointToJs(p1), b = pointToJs(p2);
    return jsToPoint([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, ((a[2] || 0) + (b[2] || 0)) / 2]);
  });
  def('ACET-GEOM-VECTOR-ADD', ([p1, p2]) => {
    const a = pointToJs(p1), b = pointToJs(p2);
    return jsToPoint([a[0] + b[0], a[1] + b[1], (a[2] || 0) + (b[2] || 0)]);
  });
  def('ACET-GEOM-VECTOR-SUB', ([p1, p2]) => {
    const a = pointToJs(p1), b = pointToJs(p2);
    return jsToPoint([a[0] - b[0], a[1] - b[1], (a[2] || 0) - (b[2] || 0)]);
  });
  def('ACET-GEOM-VECTOR-SCALE', ([v, s]) => {
    const a = pointToJs(v), k = numVal(s);
    return jsToPoint([a[0] * k, a[1] * k, (a[2] || 0) * k]);
  });
  def('ACET-GEOM-UNIT-VECTOR', ([p1, p2]) => {
    const a = pointToJs(p1), b = p2 ? pointToJs(p2) : null;
    const dx = b ? (b[0] - a[0]) : a[0], dy = b ? (b[1] - a[1]) : a[1], dz = b ? ((b[2] || 0) - (a[2] || 0)) : (a[2] || 0);
    const len = Math.hypot(dx, dy, dz);
    return len > 1e-12 ? jsToPoint([dx / len, dy / len, dz / len]) : jsToPoint([0, 0, 0]);
  });
  def('ACET-GEOM-DOT-PRODUCT', ([p1, p2]) => {
    const a = pointToJs(p1), b = pointToJs(p2);
    return makeReal(a[0] * b[0] + a[1] * b[1] + (a[2] || 0) * (b[2] || 0));
  });
  def('ACET-GEOM-CROSS-PRODUCT', ([p1, p2]) => {
    const a = pointToJs(p1), b = pointToJs(p2);
    const az = a[2] || 0, bz = b[2] || 0;
    return jsToPoint([a[1] * bz - az * b[1], az * b[0] - a[0] * bz, a[0] * b[1] - a[1] * b[0]]);
  });
  def('ACET-GEOM-VERTEX-LIST', ([ename]) => {
    if (!ename || ename.tag !== 'ENAME') return NIL;
    const ent = session.db.getEntityById(ename.id);
    if (!ent || ent.deleted) return NIL;
    const t = getDxfValue(ent.dxf, 0);
    if (t === 'LWPOLYLINE') {
      const { verts, elevation } = extractLwPolyVerts(ent.dxf);
      return arrayToList(verts.map(v => jsToPoint([v.x, v.y, elevation || 0])));
    }
    if (t === 'LINE') return arrayToList([jsToPoint(getDxfValue(ent.dxf, 10) || [0, 0, 0]), jsToPoint(getDxfValue(ent.dxf, 11) || [0, 0, 0])]);
    if (t === 'POLYLINE') {
      const pts = [];
      for (const sid of (ent.subentities || [])) {
        const s = session.db.getEntityById(sid);
        if (s && !s.deleted && getDxfValue(s.dxf, 0) === 'VERTEX') pts.push(jsToPoint(getDxfValue(s.dxf, 10) || [0, 0, 0]));
      }
      return arrayToList(pts);
    }
    return NIL;
  });
  def('ACET-GEOM-OBJECT-POINT-LIST', ([ename, fuzz]) => {
    if (!ename || ename.tag !== 'ENAME') return NIL;
    const ent = session.db.getEntityById(ename.id);
    if (!ent || ent.deleted) return NIL;
    const t = getDxfValue(ent.dxf, 0);
    if (t === 'LINE') {
      return arrayToList([jsToPoint(getDxfValue(ent.dxf, 10) || [0, 0, 0]), jsToPoint(getDxfValue(ent.dxf, 11) || [0, 0, 0])]);
    }
    if (t === 'LWPOLYLINE') {
      const { verts, closed, elevation } = extractLwPolyVerts(ent.dxf);
      const pts = verts.map(v => jsToPoint([v.x, v.y, elevation || 0]));
      if (closed && pts.length) pts.push(pts[0]);
      return arrayToList(pts);
    }
    const sp = curveStartParam(ent, session.db);
    const ep = curveEndParam(ent, session.db);
    if (sp !== null && ep !== null && ep > sp) {
      const n = 24;
      const pts = [];
      for (let i = 0; i <= n; i++) {
        const pt = curvePointAtParam(ent, sp + ((ep - sp) * i) / n, session.db);
        if (pt) pts.push(jsToPoint(pt));
      }
      return arrayToList(pts);
    }
    const bb = entityBoundingBox(ent, session.db);
    if (bb) {
      return arrayToList([
        jsToPoint([bb.min[0], bb.min[1], bb.min[2] || 0]),
        jsToPoint([bb.max[0], bb.min[1], bb.min[2] || 0]),
        jsToPoint([bb.max[0], bb.max[1], bb.max[2] || 0]),
        jsToPoint([bb.min[0], bb.max[1], bb.max[2] || 0]),
        jsToPoint([bb.min[0], bb.min[1], bb.min[2] || 0])
      ]);
    }
    return NIL;
  });
  def('ACET-SS-VISIBLE', ([ss, flag]) => {
    if (!ss || ss.tag !== 'PICKSET') return NIL;
    const hide = isNum(flag) ? flag.value !== 0 : isTruthy(flag);
    for (const id of ss.ids) {
      const e = session.db.getEntityById(id);
      if (e && !e.deleted && !session.db.isLayerLocked(getDxfValue(e.dxf, 8))) {
        const pair = e.dxf.find(p => p[0] === 60);
        if (pair) pair[1] = hide ? 1 : 0; else e.dxf.push([60, hide ? 1 : 0]);
      }
    }
    session.db.modified = true;
    return T_SYM;
  });
  def('ACET-SS-ZOOM-EXTENTS', ([ss]) => {
    if (!ss || ss.tag !== 'PICKSET' || ss.ids.length === 0) return NIL;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const id of ss.ids) {
      const e = session.db.getEntityById(id);
      if (!e || e.deleted) continue;
      const bb = entityBoundingBox(e, session.db);
      if (!bb) continue;
      if (bb.min[0] < minX) minX = bb.min[0];
      if (bb.min[1] < minY) minY = bb.min[1];
      if (bb.max[0] > maxX) maxX = bb.max[0];
      if (bb.max[1] > maxY) maxY = bb.max[1];
    }
    if (!Number.isFinite(minX)) return NIL;
    session.db.setSysvar('VIEWCTR', [(minX + maxX) / 2, (minY + maxY) / 2, 0]);
    session.db.setSysvar('VIEWSIZE', Math.max(1e-3, Math.max(maxX - minX, maxY - minY) * 1.05));
    return T_SYM;
  });

  def('ACET-UI-PICKDIR', ([_msg, startDir]) => {
    const d = startDir && startDir.tag === 'STR' && startDir.value ? startDir.value : 'C:\\SDS_VFS\\WORK';
    return makeStr(d);
  });
  def('ACET-UI-MESSAGE', ([msg, caption]) => {
    const text = msg && msg.tag === 'STR' ? msg.value : formatLisp(msg || NIL);
    const cap = caption && caption.tag === 'STR' && caption.value ? `[${caption.value}] ` : '';
    session.print(`\n${cap}${text}`);
    return makeInt(1); // IDOK
  });
  def('ACET-UI-PROGRESS', ([a, b]) => {
    // Express Tools progress bar: nil closes, (label max) opens, (int) updates
    if (isNil(a)) return T_SYM;
    return T_SYM;
  });
  def('ACET-UI-PROGRESS-INIT', ([label, max]) => {
    if (label && label.tag === 'STR' && label.value) session.print(`\n${label.value}`);
    return T_SYM;
  });
  def('ACET-UI-PROGRESS-SAFE', ([pos]) => T_SYM);
  def('ACET-UI-PROGRESS-DONE', () => T_SYM);
  def('ACET-SYS-SHIFT-DOWN', () => NIL);
  def('ACET-SYS-CONTROL-DOWN', () => NIL);
  def('ACET-UI-STATUS', ([msg]) => {
    session.statusBarText = (!msg || isNil(msg)) ? '' : strVal(msg, 'acet-ui-status');
    return T_SYM;
  });
  def('ACET-SYS-CONTROL-DOWN', () => NIL);
  def('ACET-SYS-KEYSTATE', ([vk]) => { numVal(vk, 'acet-sys-keystate'); return makeInt(0); });
  def('ACET-SYS-SLEEP', ([ms]) => {
    const n = numVal(ms, 'acet-sys-sleep');
    if (n < 0) throw new LispError('acet-sys-sleep: negative duration');
    return NIL;
  });
  def('ACET-STR-SPACE-TRIM', ([s]) => makeStr(strVal(s, 'acet-str-space-trim').trim()));
  def('ACET-STR-LR-TRIM', ([charsArg, strArg]) => {
    const chSet = new Set(strVal(charsArg, 'acet-str-lr-trim').split(''));
    const s = strVal(strArg, 'acet-str-lr-trim');
    let a = 0, b = s.length;
    while (a < b && chSet.has(s[a])) a++;
    while (b > a && chSet.has(s[b - 1])) b--;
    return makeStr(s.slice(a, b));
  });
  def('ACET-LIST-PUT-NTH', ([val, lst, nArg]) => {
    const idx = Math.trunc(numVal(nArg, 'acet-list-put-nth'));
    const arr = isNil(lst) ? [] : listToArray(lst);
    if (idx < 0 || idx >= arr.length) return lst;
    arr[idx] = val;
    return arrayToList(arr);
  });
  def('ACET-LIST-ASSOC-PUT', ([newPair, alist]) => {
    if (!newPair || newPair.tag !== 'CONS') throw new LispError('acet-list-assoc-put: expected dotted pair');
    const arr = isNil(alist) ? [] : listToArray(alist);
    const key = newPair.car;
    let replaced = false;
    const out = arr.map(item => {
      if (!replaced && item && item.tag === 'CONS' && lispEqual(item.car, key, 1e-9)) {
        replaced = true;
        return newPair;
      }
      return item;
    });
    if (!replaced) out.push(newPair);
    return arrayToList(out);
  });
  def('ACET-LIST-ASSOC-REMOVE', ([key, alist]) => {
    const arr = isNil(alist) ? [] : listToArray(alist);
    return arrayToList(arr.filter(item => !(item && item.tag === 'CONS' && lispEqual(item.car, key, 1e-9))));
  });
  def('ACET-GEOM-ARC-D2B', ([deltaArg]) => makeReal(Math.tan(numVal(deltaArg, 'acet-geom-arc-d2b') / 4)));
  def('ACET-GEOM-ARC-B2D', ([bulgeArg]) => makeReal(4 * Math.atan(numVal(bulgeArg, 'acet-geom-arc-b2d'))));
  def('ACET-GEOM-Z-AXIS', ([p1, p2]) => {
    if (isNil(p1) && isNil(p2)) {
      return jsToPoint(session.db.getUcs().zdir);
    }
    const a = pointToJs(p1), b = pointToJs(p2);
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = (b[2] || 0) - (a[2] || 0);
    const len = Math.hypot(dx, dy, dz);
    return len > 1e-12 ? jsToPoint([dx / len, dy / len, dz / len]) : jsToPoint([0, 0, 1]);
  });
  def('ACET-GEOM-ARC-CENTER', ([p1Arg, p2Arg, bulgeArg]) => {
    const p1 = pointToJs(p1Arg), p2 = pointToJs(p2Arg);
    const b = numVal(bulgeArg, 'acet-geom-arc-center');
    if (Math.abs(b) < 1e-12) return NIL;
    const info = bulgeArcInfo(p1, p2, b);
    return info?.center ? jsToPoint([info.center[0], info.center[1], p1[2] || 0]) : NIL;
  });
  def('ACET-GEOM-ARC-BULGE', ([p1Arg, p2Arg, p3Arg]) => {
    // Three-point arc p1 (start) -> p2 (mid-arc) -> p3 (end) signed bulge = tan(includedAngle / 4)
    const p1 = pointToJs(p1Arg), p2 = pointToJs(p2Arg), p3 = pointToJs(p3Arg);
    const ax = p1[0] - p2[0], ay = p1[1] - p2[1];
    const bx = p3[0] - p2[0], by = p3[1] - p2[1];
    const cross = ax * by - ay * bx; // >0 => p1->p2->p3 is CW (negative bulge), <0 => CCW (positive bulge)
    if (Math.abs(cross) < 1e-12) return makeReal(0.0);
    const dot = ax * bx + ay * by;
    const theta = Math.atan2(Math.abs(cross), dot); // interior angle at p2 in (0, pi)
    const included = 2 * (Math.PI - theta);
    const sign = cross > 0 ? -1 : 1;
    return makeReal(sign * Math.tan(included / 4));
  });
  def('ACET-VIEWPORT-FROZEN-LAYER-LIST', ([vpArg]) => {
    const ent = (vpArg && vpArg.tag === 'ENAME') ? session.db.getEntityById(vpArg.id)
      : (vpArg && vpArg.tag === 'VLA-OBJECT' && vpArg.kind === 'ENTITY') ? session.db.getEntityById(vpArg.ref)
      : null;
    if (!ent || getDxfValue(ent.dxf, 0) !== 'VIEWPORT') return NIL;
    const names = [];
    const seen = new Set();
    const pushName = (nm) => {
      const s = String(nm || '').trim();
      if (!s) return;
      const u = s.toUpperCase();
      if (!seen.has(u)) { seen.add(u); names.push(s); }
    };
    if (ent.vpFrozenLayers) for (const l of ent.vpFrozenLayers) pushName(l);
    for (const [c, v] of ent.dxf) {
      if ((c === 331 || c === 341) && v) {
        const lyr = typeof v === 'string'
          ? (session.db.getEntityByHandle(v) || session.db.tables.LAYER.get(v.toUpperCase()))
          : session.db.getEntityById(v);
        if (lyr?.name) pushName(lyr.name);
        else if (typeof v === 'string' && session.db.tables.LAYER.has(v.toUpperCase())) pushName(v);
      }
    }
    if (ent.xdata && ent.xdata.has('ACAD')) {
      for (const [c, v] of ent.xdata.get('ACAD')) {
        if (c === 1003 && typeof v === 'string') pushName(v);
      }
    }
    return names.length ? arrayToList(names.map(makeStr)) : NIL;
  });
  def('ACET-FILE-CWD', () => makeStr((session.db.getSysvar('DWGPREFIX') || 'C:\\SDS_VFS\\WORK\\').replace(/[\\/]+$/, '')));
  def('ACET-TCASE', ([targetArg, modeArg]) => {
    const m = (modeArg && !isNil(modeArg) ? strVal(modeArg, 'acet-tcase') : 'Title').trim().toUpperCase();
    const convertCase = (s) => {
      if (m.startsWith('U')) return s.toUpperCase();
      if (m.startsWith('L')) return s.toLowerCase();
      if (m.startsWith('S')) {
        const low = s.toLowerCase();
        return low.replace(/(^|[.!?]\s+)([a-z])/g, (_, pre, ch) => pre + ch.toUpperCase());
      }
      if (m.startsWith('TO')) {
        return [...s].map(ch => ch === ch.toUpperCase() ? ch.toLowerCase() : ch.toUpperCase()).join('');
      }
      return s.toLowerCase().replace(/(^|[\s\-_/])([a-z])/g, (_, pre, ch) => pre + ch.toUpperCase());
    };
    if (targetArg?.tag === 'PICKSET' || targetArg?.tag === 'ENAME') {
      const ids = targetArg.tag === 'PICKSET' ? targetArg.ids : [targetArg.id];
      let changed = 0;
      for (const id of ids) {
        const ent = session.db.getEntityById(id);
        if (!ent || ent.deleted) continue;
        if (session.db.isLayerLocked(getDxfValue(ent.dxf, 8))) continue;
        const t = getDxfValue(ent.dxf, 0);
        if (t === 'TEXT' || t === 'MTEXT' || t === 'ATTRIB' || t === 'ATTDEF' || t === 'DIMENSION') {
          const p = ent.dxf.find(pair => pair[0] === 1);
          if (p && typeof p[1] === 'string') {
            p[1] = convertCase(p[1]);
            changed++;
            session.db.modified = true;
          }
        }
      }
      return makeInt(changed);
    }
    return makeStr(convertCase(strVal(targetArg, 'acet-tcase')));
  });
  def('ACET-UI-SINGLE-SELECT', async ([filterArg, lockedArg]) => {
    const excludeLocked = isTruthy(lockedArg);
    const resp = await session.host.prompt({ kind: 'ENTSEL', prompt: '\nSelect object: ' });
    if (resp?.cancelled) throw new CancelError('Function cancelled');
    if (!resp || resp.empty || resp.enter) return NIL;
    const id = resp.entityId ?? resp.id ?? null;
    if (!id) return NIL;
    const ent = session.db.getEntityById(id);
    if (!ent || ent.deleted) return NIL;
    if (excludeLocked && session.db.isLayerLocked(getDxfValue(ent.dxf, 8))) return NIL;
    if (filterArg && !isNil(filterArg)) {
      const fn = compileFilter(filterArg);
      if (!fn(ent)) return NIL;
    }
    return makeEname(ent.id);
  });
  def('ACET-UI-FENCE-SELECT', async ([ptsArg, filterArg]) => {
    let pts = (!ptsArg || isNil(ptsArg)) ? null : listToArray(ptsArg).map(p => ucsToWcs(pointToJs(p), session.db.getUcs(), false));
    if (!pts || pts.length < 2) {
      const r1 = await session.host.prompt({ kind: 'GETPOINT', prompt: '\nFirst fence point: ' });
      const r2 = await session.host.prompt({ kind: 'GETPOINT', prompt: '\nNext fence point: ' });
      if (!r1?.point || !r2?.point) return NIL;
      pts = [ucsToWcs(r1.point, session.db.getUcs(), false), ucsToWcs(r2.point, session.db.getUcs(), false)];
    }
    const fn = compileFilter(filterArg && !isNil(filterArg) ? filterArg : NIL);
    const curSpace = session.db.getSysvar('CTAB') || 'Model';
    const hits = session.db.getTopLevelEntities().filter(e =>
      e.space.toUpperCase() === curSpace.toUpperCase() &&
      session.db.isLayerVisible(getDxfValue(e.dxf, 8)) &&
      entityHitByFence(e, pts, session.db) && fn(e)
    );
    return hits.length ? makePickset(hits.map(e => e.id)) : NIL;
  });
  def('ACET-UI-POLYGON-SELECT', async ([ptsArg, modeArg, filterArg]) => {
    const pts = (!ptsArg || isNil(ptsArg)) ? [] : listToArray(ptsArg).map(p => ucsToWcs(pointToJs(p), session.db.getUcs(), false));
    if (pts.length < 3) return NIL;
    const crossing = modeArg && !isNil(modeArg) && String(modeArg.value || '').toUpperCase().startsWith('C');
    const fn = compileFilter(filterArg && !isNil(filterArg) ? filterArg : NIL);
    const curSpace = session.db.getSysvar('CTAB') || 'Model';
    const hits = session.db.getTopLevelEntities().filter(e =>
      e.space.toUpperCase() === curSpace.toUpperCase() &&
      session.db.isLayerVisible(getDxfValue(e.dxf, 8)) &&
      entityInPolygon(e, pts, crossing, session.db) && fn(e)
    );
    return hits.length ? makePickset(hits.map(e => e.id)) : NIL;
  });
  def('ACET-SYS-BEEP', () => NIL);
  def('ACET-SYS-COMMAND', async ([cmdListArg]) => {
    const tokens = (!cmdListArg || isNil(cmdListArg)) ? [] : listToArray(cmdListArg);
    if (tokens.length === 0) return NIL;
    return executeNativeCommand(session, tokens, false);
  });
  def('ACET-SS-FILTER-CURRENT-UCS', ([ssArg]) => {
    if (!ssArg || ssArg.tag !== 'PICKSET') return NIL;
    const zdir = session.db.getUcs().zdir || [0, 0, 1];
    const kept = [];
    for (const id of ssArg.ids) {
      const ent = session.db.getEntityById(id);
      if (!ent || ent.deleted) continue;
      const n = getDxfValue(ent.dxf, 210) || [0, 0, 1];
      const dot = Math.abs(n[0] * zdir[0] + n[1] * zdir[1] + n[2] * zdir[2]);
      if (dot > 1 - 1e-4) kept.push(id);
    }
    return kept.length ? makePickset(kept) : NIL;
  });
  const makeAcetTextMask = (entArg, offsetArg, kind, colorArg) => {
    const id = entArg?.tag === 'ENAME' ? entArg.id : (entArg?.tag === 'VLA-OBJECT' && entArg.kind === 'ENTITY' ? entArg.ref : null);
    if (!id) return NIL;
    const ent = session.db.getEntityById(id);
    if (!ent || ent.deleted) return NIL;
    const bb = entityBoundingBox(ent, session.db);
    if (!bb) return NIL;
    const h = Number(getDxfValue(ent.dxf, 40) || 2.5);
    const pad = (isNum(offsetArg) ? offsetArg.value : 0.35) * h;
    const x0 = bb.min[0] - pad, y0 = bb.min[1] - pad, x1 = bb.max[0] + pad, y1 = bb.max[1] + pad;
    const lay = getDxfValue(ent.dxf, 8) || '0';
    let maskEnt;
    if (kind === 'WIPEOUT') {
      maskEnt = session.db.addEntity([
        [0, 'WIPEOUT'], [8, lay], [10, [x0, y0, 0]], [11, [x1 - x0, 0, 0]], [12, [0, y1 - y0, 0]],
        [14, [0, 0]], [14, [1, 0]], [14, [1, 1]], [14, [0, 1]]
      ], { space: ent.space });
    } else if (kind === '3DFACE') {
      maskEnt = session.db.addEntity([
        [0, '3DFACE'], [8, lay], [10, [x0, y0, 0]], [11, [x1, y0, 0]], [12, [x1, y1, 0]], [13, [x0, y1, 0]], [70, 15]
      ], { space: ent.space });
    } else {
      const col = isNum(colorArg) ? Math.trunc(colorArg.value) : 255;
      maskEnt = session.db.addEntity([
        [0, 'SOLID'], [8, lay], [62, col], [10, [x0, y0, 0]], [11, [x1, y0, 0]], [12, [x0, y1, 0]], [13, [x1, y1, 0]]
      ], { space: ent.space });
    }
    maskEnt.textMaskTargetId = ent.id;
    ent.textMaskId = maskEnt.id;
    return makeEname(maskEnt.id);
  };
  def('ACET-TEXTMASK-MAKE-WIPEOUT', ([e, off]) => makeAcetTextMask(e, off, 'WIPEOUT', null));
  def('ACET-TEXTMASK-MAKE-SOLID', ([e, off, col]) => makeAcetTextMask(e, off, 'SOLID', col));
  def('ACET-TEXTMASK-MAKE-3DFACE', ([e, off]) => makeAcetTextMask(e, off, '3DFACE', null));
  def('ACET-TEXTMASK-UNMASK', ([e]) => {
    const id = e?.tag === 'ENAME' ? e.id : (e?.tag === 'VLA-OBJECT' && e.kind === 'ENTITY' ? e.ref : null);
    if (!id) return NIL;
    const ent = session.db.getEntityById(id);
    if (!ent || ent.deleted) return NIL;
    let removed = false;
    if (ent.textMaskId) {
      session.db.entdel(ent.textMaskId, false);
      ent.textMaskId = null;
      removed = true;
    }
    if (getDxfValue(ent.dxf, 0) === 'MTEXT') {
      const p90 = ent.dxf.find(p => p[0] === 90);
      if (p90 && (p90[1] & 1)) { p90[1] &= ~1; removed = true; }
    }
    return removed ? T_SYM : NIL;
  });
  def('ACET-GEOM-POINT-INSIDE', ([ptArg, polyListArg]) => {
    const pt = pointToJs(ptArg);
    const verts = isNil(polyListArg) ? [] : listToArray(polyListArg).map(pointToJs);
    if (verts.length < 3) return NIL;
    let inside = false;
    for (let i = 0, j = verts.length - 1; i < verts.length; j = i++) {
      const xi = verts[i][0], yi = verts[i][1], xj = verts[j][0], yj = verts[j][1];
      const intersect = ((yi > pt[1]) !== (yj > pt[1])) && (pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi);
      if (intersect) inside = !inside;
    }
    return inside ? T_SYM : NIL;
  });
  def('ACET-DXF', ([code, elist]) => {
    if (!isNum(code) || isNil(elist)) return NIL;
    const target = code.value;
    for (const pair of listToArray(elist)) {
      if (pair && pair.tag === 'CONS' && isNum(pair.car) && pair.car.value === target) return pair.cdr;
    }
    return NIL;
  });
  def('ACET-FLATN', ([lst]) => {
    const out = [];
    const walk = (node) => {
      if (isNil(node)) return;
      if (node.tag === 'CONS') {
        walk(node.car);
        walk(node.cdr);
      } else {
        out.push(node);
      }
    };
    walk(lst);
    return arrayToList(out);
  });
  def('ACET-LAYER-LOCKED', ([layerName]) => {
    if (!layerName || layerName.tag !== 'STR') return NIL;
    return session.db.isLayerLocked(layerName.value) ? T_SYM : NIL;
  });
  def('ACET-LAYER-FROZEN', ([layerName]) => {
    if (!layerName || layerName.tag !== 'STR') return NIL;
    return session.db.isLayerFrozen(layerName.value) ? T_SYM : NIL;
  });
  def('ACET-TJUST', ([ssArg, justArg]) => {
    if (!ssArg || ssArg.tag !== 'PICKSET' || !justArg || justArg.tag !== 'STR') return NIL;
    const j = justArg.value.toUpperCase().replace(/^_/, '');
    const map = {
      L: [0, 0], LEFT: [0, 0], C: [1, 0], CENTER: [1, 0], R: [2, 0], RIGHT: [2, 0],
      M: [4, 0], MIDDLE: [4, 0], TL: [0, 3], TC: [1, 3], TR: [2, 3],
      ML: [0, 2], MC: [1, 2], MR: [2, 2], BL: [0, 1], BC: [1, 1], BR: [2, 1]
    };
    const mMap = { TL: 1, TC: 2, TR: 3, ML: 4, MC: 5, M: 5, MR: 6, BL: 7, L: 7, BC: 8, C: 8, BR: 9, R: 9 };
    const pair = map[j];
    const setPair = (dxf, code, val) => { const p = dxf.find(x => x[0] === code); if (p) p[1] = val; else dxf.push([code, val]); };
    let count = 0;
    for (const id of ssArg.ids) {
      const e = session.db.getEntityById(id);
      if (!e || e.deleted || session.db.isLayerLocked(getDxfValue(e.dxf, 8))) continue;
      const t = getDxfValue(e.dxf, 0);
      if ((t === 'TEXT' || t === 'ATTRIB' || t === 'ATTDEF') && pair) {
        setPair(e.dxf, 72, pair[0]);
        setPair(e.dxf, t === 'TEXT' ? 73 : 74, pair[1]);
        if (pair[0] !== 0 || pair[1] !== 0) {
          const p10 = getDxfValue(e.dxf, 10) || [0, 0, 0];
          if (!e.dxf.some(([c]) => c === 11)) setPair(e.dxf, 11, [...p10]);
        }
        session.db.modified = true;
        count++;
      } else if (t === 'MTEXT' && mMap[j]) {
        setPair(e.dxf, 71, mMap[j]);
        session.db.modified = true;
        count++;
      }
    }
    return makeInt(count);
  });
  def('ACET-SYSVAR-SET', ([pairsList]) => {
    session._acetSysvarStack ||= [];
    const saved = [];
    const arr = isNil(pairsList) ? [] : listToArray(pairsList);
    for (let i = 0; i + 1 < arr.length; i += 2) {
      const key = strVal(arr[i], 'acet-sysvar-set').toUpperCase();
      const prev = session.db.getSysvar(key);
      if (prev !== undefined) saved.push([key, prev]);
      const v = arr[i + 1];
      if (!isNil(v)) {
        const jsVal = v.tag === 'STR' ? v.value : isNum(v) ? v.value : (v.tag === 'CONS' ? pointToJs(v) : '');
        session.db.setSysvar(key, jsVal);
      }
    }
    session._acetSysvarStack.push(saved);
    return T_SYM;
  });
  def('ACET-SYSVAR-RESTORE', () => {
    const saved = session._acetSysvarStack?.pop();
    if (!saved) return NIL;
    for (const [k, v] of saved) {
      try { session.db.setSysvar(k, v); } catch {}
    }
    return T_SYM;
  });
  def('ACET-UNDO-BEGIN', () => {
    session.db.beginUndoGroup();
    return T_SYM;
  });
  def('ACET-UNDO-END', () => {
    session.db.endUndoGroup();
    return T_SYM;
  });
  def('ACET-SS-ENTDEL', ([ss]) => {
    if (!ss || ss.tag !== 'PICKSET') return NIL;
    for (const id of ss.ids) {
      const e = session.db.getEntityById(id);
      if (e && !session.db.isLayerLocked(getDxfValue(e.dxf, 8))) session.db.entdel(id);
    }
    return ss;
  });
  def('ACET-EXPLODE', ([target]) => {
    const ids = target?.tag === 'PICKSET' ? [...target.ids] : (target?.tag === 'ENAME' ? [target.id] : []);
    if (ids.length === 0) return NIL;
    const createdIds = [];
    for (const id of ids) {
      const ent = session.db.getEntityById(id);
      if (!ent || ent.deleted || session.db.isLayerLocked(getDxfValue(ent.dxf, 8))) continue;
      if (getDxfValue(ent.dxf, 0) === 'INSERT') {
        const bname = (ent.effectiveName || getDxfValue(ent.dxf, 2) || '').toUpperCase();
        const blk = session.db.tables.BLOCK.get(bname);
        if (blk && blk.explodable === false) continue;
      }
      const res = explodeEntityToDb(session.db, ent);
      if (res && res.length > 0) {
        for (const ne of res) if (ne && ne.id !== undefined) createdIds.push(ne.id);
        session.db.entdel(ent.id, false);
      }
    }
    return createdIds.length > 0 ? makePickset(createdIds) : NIL;
  });
  def('ACET-SS-FILTER', ([argList]) => {
    const parts = isNil(argList) ? [] : listToArray(argList);
    const ss = parts[0], flt = parts[1], retTuple = isTruthy(parts[2]);
    if (!ss || ss.tag !== 'PICKSET') return NIL;
    // Detect Express Tools multi-stage filter list: elements are sublists like
    // (dxfFilterList msg1 msg2) or ("LAYERUNLOCKED") or ("CURRENTUCS")
    let preds = [];
    if (!isNil(flt) && flt.tag === 'CONS') {
      const fltItems = listToArray(flt);
      const isStandardDxfFilter = fltItems.every(it => it && it.tag === 'CONS' && isNum(it.car));
      if (isStandardDxfFilter) {
        preds.push(compileFilter(flt, session.db));
      } else {
        const zdir = session.db.getUcs().zdir || [0, 0, 1];
        const curTab = String(session.db.getSysvar('CTAB') || 'Model').toUpperCase();
        for (const stage of fltItems) {
          if (!stage || stage.tag !== 'CONS') continue;
          const head = stage.car;
          if (head?.tag === 'STR') {
            const kw = head.value.toUpperCase();
            if (kw === 'LAYERUNLOCKED') {
              preds.push(e => !session.db.isLayerLocked(getDxfValue(e.dxf, 8) || '0'));
            } else if (kw === 'LAYERON' || kw === 'LAYERTHAWED' || kw === 'LAYERVISIBLE') {
              preds.push(e => session.db.isLayerVisible(getDxfValue(e.dxf, 8) || '0'));
            } else if (kw === 'CURRENTUCS') {
              preds.push(e => {
                const n = getDxfValue(e.dxf, 210) || [0, 0, 1];
                return Math.abs(n[0] * zdir[0] + n[1] * zdir[1] + n[2] * zdir[2]) > 1 - 1e-4;
              });
            } else if (kw === 'CURRENTSPACE' || kw === 'CURSPACE') {
              preds.push(e => String(e.space || 'Model').toUpperCase() === curTab);
            }
          } else if (head?.tag === 'CONS') {
            preds.push(compileFilter(head, session.db));
          }
        }
      }
    }
    const matched = [];
    for (const id of ss.ids) {
      const e = session.db.getEntityById(id);
      if (e && !e.deleted && preds.every(p => p(e))) matched.push(id);
    }
    const outSs = matched.length ? makePickset(matched) : NIL;
    if (retTuple) {
      return outSs === NIL ? NIL : arrayToList([outSs, makeInt(ss.ids.length - matched.length)]);
    }
    return outSs;
  });
  def('ACET-GEOM-SS-EXTENTS', ([ss, _shrink]) => {
    if (!ss || ss.tag !== 'PICKSET' || ss.ids.length === 0) return NIL;
    let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (const id of ss.ids) {
      const e = session.db.getEntityById(id);
      if (!e || e.deleted) continue;
      const bb = entityBoundingBox(e, session.db);
      if (!bb) continue;
      if (bb.min[0] < minX) minX = bb.min[0];
      if (bb.min[1] < minY) minY = bb.min[1];
      if ((bb.min[2] || 0) < minZ) minZ = bb.min[2] || 0;
      if (bb.max[0] > maxX) maxX = bb.max[0];
      if (bb.max[1] > maxY) maxY = bb.max[1];
      if ((bb.max[2] || 0) > maxZ) maxZ = bb.max[2] || 0;
    }
    if (!Number.isFinite(minX)) return NIL;
    return arrayToList([jsToPoint([minX, minY, minZ]), jsToPoint([maxX, maxY, maxZ])]);
  });
  def('ACET-GEOM-SS-EXTENTS-FAST', (args) => env.get('ACET-GEOM-SS-EXTENTS').fn(args));
  def('ACET-GEOM-SELF-INTERSECT', ([ptsList, allFlag]) => {
    const pts = isNil(ptsList) ? [] : listToArray(ptsList).map(pointToJs);
    if (pts.length < 4) return NIL;
    const nSeg = pts.length - 1;
    const isClosed = dist2(pts[0], pts[pts.length - 1]) < 1e-6;
    const hits = [];
    for (let i = 0; i < nSeg; i++) {
      for (let j = i + 2; j < nSeg; j++) {
        if (isClosed && i === 0 && j === nSeg - 1) continue;
        const res = intersectLineLine2D(pts[i], pts[i + 1], pts[j], pts[j + 1], false, false);
        if (res.length) {
          const p = res[0];
          // Ignore tiny numerical touches at shared vertices
          if (dist2(p, pts[i]) < 1e-7 || dist2(p, pts[i + 1]) < 1e-7) continue;
          hits.push(jsToPoint([p[0], p[1], 0]));
          if (!isTruthy(allFlag)) return hits[0];
        }
      }
    }
    return hits.length ? arrayToList(hits) : NIL;
  });
  def('ACET-GEOM-INTERSECTWITH', ([e1Arg, e2Arg, extArg]) => {
    const resolveEnt = (a) => {
      if (!a || isNil(a)) return null;
      if (a.tag === 'ENAME') return session.db.getEntityById(a.id);
      if (a.tag === 'VLA_OBJ' && a.kind === 'ENTITY') return session.db.getEntityById(a.ref);
      return null;
    };
    const ent1 = resolveEnt(e1Arg), ent2 = resolveEnt(e2Arg);
    if (!ent1 || !ent2 || ent1.deleted || ent2.deleted) return NIL;
    const mode = isNum(extArg) ? Math.trunc(extArg.value) : 0;
    const pts = intersectEntities(ent1, ent2, mode, session.db);
    return pts && pts.length ? arrayToList(pts.map(p => jsToPoint(p))) : NIL;
  });
  def('ACET-GEOM-ZOOM-FOR-SELECT', ([ptsList]) => {
    const pts = isNil(ptsList) ? [] : listToArray(ptsList).map(pointToJs);
    if (pts.length === 0) return NIL;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of pts) {
      if (p[0] < minX) minX = p[0];
      if (p[1] < minY) minY = p[1];
      if (p[0] > maxX) maxX = p[0];
      if (p[1] > maxY) maxY = p[1];
    }
    session.db.setSysvar('VIEWCTR', [(minX + maxX) / 2, (minY + maxY) / 2, 0]);
    session.db.setSysvar('VIEWSIZE', Math.max(1.0, (maxY - minY) * 1.15, (maxX - minX) * 0.8));
    return T_SYM;
  });
  def('ACET-UCS-SET-Z', ([zArg]) => {
    const zRaw = isNil(zArg) ? [0, 0, 1] : pointToJs(zArg);
    const len = Math.hypot(zRaw[0], zRaw[1], zRaw[2] || 0);
    if (len < 1e-12) return NIL;
    const z = [zRaw[0] / len, zRaw[1] / len, (zRaw[2] || 0) / len];
    // AutoCAD Arbitrary Axis Algorithm (AAA)
    const ref = (Math.abs(z[0]) < 1 / 64 && Math.abs(z[1]) < 1 / 64) ? [0, 1, 0] : [0, 0, 1];
    const cx = ref[1] * z[2] - ref[2] * z[1];
    const cy = ref[2] * z[0] - ref[0] * z[2];
    const cz = ref[0] * z[1] - ref[1] * z[0];
    const cl = Math.hypot(cx, cy, cz) || 1;
    const xdir = [cx / cl, cy / cl, cz / cl];
    const ydir = [
      z[1] * xdir[2] - z[2] * xdir[1],
      z[2] * xdir[0] - z[0] * xdir[2],
      z[0] * xdir[1] - z[1] * xdir[0]
    ];
    const curOrg = session.db.getSysvar('UCSORG') || [0, 0, 0];
    session.db.setUcs(curOrg, xdir, ydir);
    return T_SYM;
  });
  def('ACET-LAYERP-MARK', ([flag]) => {
    if (!session._layerpStack) session._layerpStack = [];
    if (isTruthy(flag)) {
      const snap = new Map();
      for (const [k, l] of session.db.tables.LAYER.entries()) {
        snap.set(k, { flags: getDxfValue(l.dxf, 70) || 0, color: getDxfValue(l.dxf, 62) ?? 7 });
      }
      session._layerpStack.push(snap);
    } else if (session._layerpStack.length > 0) {
      session._layerpStack.pop();
    }
    return T_SYM;
  });
  def('ACET-GETVAR', ([spec]) => {
    if (!session._acetVars) session._acetVars = new Map();
    const name = spec?.tag === 'CONS' ? (spec.car?.tag === 'STR' ? spec.car.value : '') : (spec?.tag === 'STR' ? spec.value : '');
    if (!name) return NIL;
    const k = name.toUpperCase();
    return session._acetVars.has(k) ? session._acetVars.get(k) : NIL;
  });
  def('ACET-SETVAR', ([spec, valArg]) => {
    if (!session._acetVars) session._acetVars = new Map();
    let name = '', val = NIL;
    if (spec?.tag === 'CONS') {
      const arr = listToArray(spec);
      name = arr[0]?.tag === 'STR' ? arr[0].value : '';
      val = arr[1] ?? NIL;
    } else if (spec?.tag === 'STR') {
      name = spec.value;
      val = valArg ?? NIL;
    }
    if (!name) return NIL;
    session._acetVars.set(name.toUpperCase(), val);
    return val;
  });
  def('ACET-XDATA-GET', ([spec, appArg]) => {
    let ename = null, appName = '', keyName = null;
    if (spec?.tag === 'CONS') {
      const arr = listToArray(spec);
      ename = arr[0];
      appName = arr[1]?.tag === 'STR' ? arr[1].value : '';
      keyName = arr[2]?.tag === 'STR' ? arr[2].value : null;
    } else {
      ename = spec;
      appName = appArg?.tag === 'STR' ? appArg.value : '';
    }
    if (!ename || ename.tag !== 'ENAME' || !appName) return NIL;
    const rec = session.db.getEntityById(ename.id);
    if (!rec || !rec.xdata) return NIL;
    const pairs = rec.xdata.get(appName.toUpperCase());
    if (!pairs || !pairs.length) return NIL;
    const toVal = (v) => Array.isArray(v) ? jsToPoint(v) : (typeof v === 'number' ? (Number.isInteger(v) ? makeInt(v) : makeReal(v)) : makeStr(String(v)));
    if (keyName) {
      for (let i = 0; i < pairs.length - 1; i++) {
        if (pairs[i][0] === 1000 && String(pairs[i][1]).toUpperCase() === keyName.toUpperCase()) {
          return toVal(pairs[i + 1][1]);
        }
      }
      return NIL;
    }
    return arrayToList(pairs.map(([c, v]) => cons(makeInt(c), toVal(v))));
  });
  def('ACET-SS-REMOVE-DUPS', ([ss, fuzzArg]) => {
    if (!ss || ss.tag !== 'PICKSET') return NIL;
    const fuzz = isNum(fuzzArg) && fuzzArg.value > 0 ? fuzzArg.value : 1e-4;
    const q = (v) => Math.round(v / fuzz);
    const seen = new Set();
    const uniq = [], dups = [];
    for (const id of ss.ids) {
      const e = session.db.getEntityById(id);
      if (!e || e.deleted) continue;
      const t = getDxfValue(e.dxf, 0), lay = (getDxfValue(e.dxf, 8) || '0').toUpperCase();
      let sig = `${t}|${lay}`;
      if (t === 'LINE') {
        const a = getDxfValue(e.dxf, 10) || [0, 0, 0], b = getDxfValue(e.dxf, 11) || [0, 0, 0];
        const s1 = `${q(a[0])},${q(a[1])},${q(a[2] || 0)}`, s2 = `${q(b[0])},${q(b[1])},${q(b[2] || 0)}`;
        sig += '|' + (s1 < s2 ? `${s1}|${s2}` : `${s2}|${s1}`);
      } else if (t === 'CIRCLE' || t === 'POINT') {
        const c = getDxfValue(e.dxf, 10) || [0, 0, 0], r = getDxfValue(e.dxf, 40) || 0;
        sig += `|${q(c[0])},${q(c[1])},${q(c[2] || 0)}|${q(r)}`;
      } else {
        const bb = entityBoundingBox(e, session.db);
        sig += bb ? `|${q(bb.min[0])},${q(bb.min[1])},${q(bb.max[0])},${q(bb.max[1])}` : `|id:${id}`;
      }
      if (seen.has(sig)) dups.push(id);
      else { seen.add(sig); uniq.push(id); }
    }
    return arrayToList([uniq.length ? makePickset(uniq) : NIL, dups.length ? makePickset(dups) : NIL]);
  });
  def('ACET-TABLE-NAME-LIST', ([spec]) => {
    let tblName = '', exclMask = 0;
    if (spec?.tag === 'STR') tblName = spec.value.toUpperCase();
    else if (spec?.tag === 'CONS') {
      const arr = listToArray(spec);
      tblName = arr[0]?.tag === 'STR' ? arr[0].value.toUpperCase() : '';
      if (arr[1] && isNum(arr[1])) exclMask = Math.trunc(arr[1].value);
    }
    const tbl = session.db.tables[tblName];
    if (!tbl) return NIL;
    const names = [];
    for (const rec of tbl.values()) {
      const flags = getDxfValue(rec.dxf, 70) || 0;
      if (exclMask && (flags & exclMask) !== 0) continue;
      names.push(makeStr(rec.name));
    }
    return names.length ? arrayToList(names) : NIL;
  });
  def('ACET-SPINNER', () => {
    session._acetSpinnerIdx = ((session._acetSpinnerIdx || 0) + 1) % 4;
    return NIL;
  });
  def('ACET-GEOM-LIST-EXTENTS', ([ptsList]) => {
    const pts = isNil(ptsList) ? [] : listToArray(ptsList).map(pointToJs);
    if (pts.length === 0) return NIL;
    let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (const p of pts) {
      if (p[0] < minX) minX = p[0];
      if (p[1] < minY) minY = p[1];
      if ((p[2] || 0) < minZ) minZ = p[2] || 0;
      if (p[0] > maxX) maxX = p[0];
      if (p[1] > maxY) maxY = p[1];
      if ((p[2] || 0) > maxZ) maxZ = p[2] || 0;
    }
    return arrayToList([jsToPoint([minX, minY, minZ]), jsToPoint([maxX, maxY, maxZ])]);
  });
  def('ACET-GEOM-DELTA-VECTOR', ([p1, p2]) => {
    const a = pointToJs(p1), b = pointToJs(p2);
    return jsToPoint([b[0] - a[0], b[1] - a[1], (b[2] || 0) - (a[2] || 0)]);
  });
  def('ACET-GEOM-M-TRANS', ([ptsList, fromSys, toSys]) => {
    if (isNil(ptsList)) return NIL;
    const transFn = env.get('TRANS');
    const out = [];
    for (const p of listToArray(ptsList)) {
      out.push(transFn.fn([p, fromSys, toSys]));
    }
    return arrayToList(out);
  });
  def('ACET-GEOM-PIXEL-UNIT', () => {
    const vs = Number(session.db.getSysvar('VIEWSIZE')) || 100.0;
    return makeReal(vs / 768.0);
  });
  def('ACET-GEOM-VIEW-POINTS', () => {
    const ctr = session.db.getSysvar('VIEWCTR') || [0, 0, 0];
    const h = (Number(session.db.getSysvar('VIEWSIZE')) || 100.0) / 2;
    const w = h * 1.5;
    return arrayToList([jsToPoint([ctr[0] - w, ctr[1] - h, 0]), jsToPoint([ctr[0] + w, ctr[1] + h, 0])]);
  });
  def('ACET-GEOM-TEXTBOX', ([elistOrEn, offArg]) => {
    let dxf = null;
    if (elistOrEn?.tag === 'ENAME') {
      dxf = session.db.getEntityById(elistOrEn.id)?.dxf || null;
    } else if (elistOrEn?.tag === 'CONS') {
      const pairs = listToArray(elistOrEn);
      const enPair = pairs.find(p => p?.tag === 'CONS' && isNum(p.car) && p.car.value === -1);
      if (enPair && enPair.cdr?.tag === 'ENAME') {
        dxf = session.db.getEntityById(enPair.cdr.id)?.dxf || null;
      }
      if (!dxf) {
        dxf = [];
        for (const p of pairs) {
          if (p?.tag === 'CONS' && isNum(p.car)) {
            const c = Math.trunc(p.car.value);
            if (p.cdr?.tag === 'STR') dxf.push([c, p.cdr.value]);
            else if (isNum(p.cdr)) dxf.push([c, p.cdr.value]);
            else if (p.cdr?.tag === 'CONS') dxf.push([c, pointToJs(p.cdr)]);
          }
        }
      }
    }
    if (!dxf || !dxf.length) return NIL;
    const off = isNum(offArg) ? offArg.value : 0.0;
    const p10 = getDxfValue(dxf, 10) || [0, 0, 0];
    const stName = String(getDxfValue(dxf, 7) || session.db.getSysvar('TEXTSTYLE') || 'Standard').toUpperCase();
    const stRec = session.db.tables.STYLE?.get(stName);
    const stWfac = stRec ? Number(getDxfValue(stRec.dxf, 41) || 1.0) : 1.0;
    const h = Number(getDxfValue(dxf, 40)) || session.db.getSysvar('TEXTSIZE') || 2.5;
    const wfac = Number(getDxfValue(dxf, 41)) || stWfac || 1.0;
    const txt = String(getDxfValue(dxf, 1) || '');
    const rot = Number(getDxfValue(dxf, 50)) || 0;
    const obl = Number(getDxfValue(dxf, 51)) || 0;
    let w = 0;
    for (const ch of txt) {
      if ('iIl1.,;:\'!| '.includes(ch)) w += h * 0.42 * wfac;
      else if ('mMwW@%'.includes(ch)) w += h * 0.85 * wfac;
      else w += h * 0.667 * wfac;
    }
    if (w === 0 && txt.length === 0) w = 0;
    const shear = Math.abs(obl) > 1e-9 ? h * Math.tan(obl) : 0;
    const x0 = Math.min(0, shear) - off;
    const x1 = w + Math.max(0, shear) + off;
    const ca = Math.cos(rot), sa = Math.sin(rot);
    const pt = (lx, ly) => jsToPoint([p10[0] + lx * ca - ly * sa, p10[1] + lx * sa + ly * ca, p10[2] || 0]);
    return arrayToList([pt(x0, -off), pt(x1, -off), pt(x1, h + off), pt(x0, h + off)]);
  });
  def('ACET-PLINE-MAKE', ([argList]) => {
    const outer = isNil(argList) ? [] : listToArray(argList);
    const ptsRaw = outer.length && outer[0]?.tag === 'CONS' && outer[0].car?.tag === 'CONS' ? listToArray(outer[0]) : outer;
    const pts = ptsRaw.map(pointToJs);
    if (pts.length < 2) return NIL;
    const pairs = [[0, 'LWPOLYLINE'], [8, session.db.getSysvar('CLAYER') || '0'], [70, 0], [90, pts.length]];
    for (const p of pts) pairs.push([10, [p[0], p[1]]]);
    const rec = session.db.addEntity(pairs);
    return makeEname(rec.id);
  });
  def('ACET-CURRENTVIEWPORT-ENAME', () => {
    const ctab = (session.db.getSysvar('CTAB') || 'Model').toUpperCase();
    const cvport = Number(session.db.getSysvar('CVPORT')) || 2;
    const vp = session.db.getTopLevelEntities().find(e =>
      e.space.toUpperCase() === ctab &&
      getDxfValue(e.dxf, 0) === 'VIEWPORT' &&
      (getDxfValue(e.dxf, 69) === cvport || (getDxfValue(e.dxf, 69) || 0) > 1)
    );
    return vp ? makeEname(vp.id) : NIL;
  });
  def('ACET-VIEWPORT-LOCK-SET', ([vpEn, lockFlag]) => {
    if (!vpEn || vpEn.tag !== 'ENAME') return NIL;
    const vp = session.db.getEntityById(vpEn.id);
    if (!vp || vp.deleted || getDxfValue(vp.dxf, 0) !== 'VIEWPORT') return NIL;
    const on = isTruthy(lockFlag);
    const cur = Number(getDxfValue(vp.dxf, 90)) || 0;
    const next = on ? (cur | 16384) : (cur & ~16384);
    const pair = vp.dxf.find(p => p[0] === 90);
    if (pair) pair[1] = next; else vp.dxf.push([90, next]);
    session.db.modified = true;
    return T_SYM;
  });
  def('ACET-ATTSYNC', async ([blkName]) => {
    const nm = strVal(blkName, 'acet-attsync');
    await executeNativeCommand(session, [makeStr('_.ATTSYNC'), makeStr('_N'), makeStr(nm)], false);
    return T_SYM;
  });
  def('ACET-UCS-CMD', async ([argList]) => {
    const items = isNil(argList) ? [] : listToArray(argList);
    await executeNativeCommand(session, [makeStr('_.UCS'), ...items], false);
    return T_SYM;
  });
  def('ACET-UCS-TO-OBJECT', async ([ename]) => {
    if (!ename || ename.tag !== 'ENAME') return NIL;
    await executeNativeCommand(session, [makeStr('_.UCS'), makeStr('_OB'), ename], false);
    return T_SYM;
  });
  def('ACET-GROUP-MAKE-ANON', ([ss, descArg]) => {
    if (!ss || ss.tag !== 'PICKSET' || ss.ids.length === 0) return NIL;
    const desc = descArg && descArg.tag === 'STR' ? descArg.value : '';
    const gDict = session.db.getOrCreateSubDictionary('ACAD_GROUP');
    let n = 1;
    while (gDict.entries.has(`*A${n}`)) n++;
    const gName = `*A${n}`;
    const pairs = [[0, 'GROUP'], [100, 'AcDbGroup'], [300, desc], [70, 1], [71, 1]];
    for (const id of ss.ids) pairs.push([340, id]);
    const gRec = session.db.addNonGraphical(pairs);
    gRec.groupName = gName;
    gRec.groupMembers = [...ss.ids];
    session.db._dictSet(gDict.id, gName, gRec.id);
    return makeStr(gName);
  });
  def('ACET-XDATA-SET', ([argList]) => {
    const parts = isNil(argList) ? [] : listToArray(argList);
    if (parts.length < 3 || parts[0]?.tag !== 'ENAME') return NIL;
    const ent = session.db.getEntityById(parts[0].id);
    if (!ent || ent.deleted) return NIL;
    const app = strVal(parts[1], 'acet-xdata-set');
    session.db.registerAppId(app);
    const xdPairs = [];
    for (let i = 2; i < parts.length; i++) {
      const item = parts[i];
      if (item?.tag === 'CONS' && isNum(item.car)) {
        const v = item.cdr;
        xdPairs.push([item.car.value, v.tag === 'STR' ? v.value : isNum(v) ? v.value : (v.tag === 'CONS' ? pointToJs(v) : '')]);
      } else if (item?.tag === 'STR') {
        xdPairs.push([1000, item.value]);
      } else if (isNum(item)) {
        xdPairs.push([1040, item.value]);
      }
    }
    ent.xdata.set(app, xdPairs);
    session.db.modified = true;
    return T_SYM;
  });
  const registerAcetAutoload = (specs, fnName, defaultCmdPrefix) => {
    if (isNil(specs)) return NIL;
    const rawList = listToArray(specs);
    if (rawList.length === 0) return NIL;
    // Express Tools acet-autoload / acet-autoload2 accept EITHER a single spec
    // '("FILE.LSP" (fn a b) ...) OR a list of specs '(("FILE.LSP" "cmd1" ...))
    const entries = rawList[0]?.tag === 'STR' ? [rawList] : rawList.map(e => listToArray(e));
    for (const parts of entries) {
      if (parts.length < 2 || parts[0]?.tag !== 'STR') continue;
      const fname = parts[0].value;
      for (let i = 1; i < parts.length; i++) {
        const item = parts[i];
        let symName = null;
        if (item?.tag === 'STR') {
          const up = item.value.toUpperCase();
          symName = (defaultCmdPrefix && !up.startsWith('C:')) ? `C:${up}` : up;
        } else if (item?.tag === 'SYM') {
          symName = item.name.toUpperCase();
        } else if (item?.tag === 'CONS' && item.car?.tag === 'SYM') {
          symName = item.car.name.toUpperCase();
        }
        if (!symName) continue;
        // Preserve already-defined built-in/user functions (Express Tools does not clobber built-ins!)
        const existing = env.get(symName);
        if (existing && !isNil(existing)) continue;
        env.setGlobal(symName, {
          tag: 'SUBR',
          name: symName,
          special: false,
          fn: async (callArgs) => {
            const found = session.vfs.findFile(fname) || session.vfs.findFile(fname + '.lsp');
            if (!found) throw new LispError(`${fnName} failed: "${fname}" not found in virtual filesystem`);
            await session.loadSource(session.vfs.readFile(found), found);
            const loadedFn = env.get(symName);
            if (loadedFn && loadedFn.tag === 'USUBR') return session.evaluator.applyFn(loadedFn, callArgs, symName);
            return NIL;
          }
        });
      }
    }
    return T_SYM;
  };
  def('ACET-AUTOLOAD', ([specs]) => registerAcetAutoload(specs, 'acet-autoload', true));
  def('ACET-AUTOLOAD2', ([specs]) => registerAcetAutoload(specs, 'acet-autoload2', false));

  // Express Tools INI file parser/writer on isolated VFS (acet-ini-get / acet-ini-set)
  const parseIniSections = (text) => {
    const sections = new Map(); // upper -> { name, entries: Map<upperKey, { key, value }> }
    let cur = null;
    for (const rawLine of String(text || '').split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith(';') || line.startsWith('#')) continue;
      const sm = line.match(/^\[([^\]]+)\]$/);
      if (sm) {
        const name = sm[1].trim();
        const up = name.toUpperCase();
        if (!sections.has(up)) sections.set(up, { name, entries: new Map() });
        cur = sections.get(up);
        continue;
      }
      const eq = line.indexOf('=');
      if (eq > 0 && cur) {
        const k = line.slice(0, eq).trim();
        const v = line.slice(eq + 1).trim();
        cur.entries.set(k.toUpperCase(), { key: k, value: v });
      }
    }
    return sections;
  };
  def('ACET-INI-GET', ([fileArg, secArg, keyArg]) => {
    if (!fileArg || fileArg.tag !== 'STR') return NIL;
    const resolved = session.vfs.findFile(fileArg.value);
    if (!resolved) return NIL;
    const sections = parseIniSections(session.vfs.readFile(resolved));
    if (!secArg || isNil(secArg)) {
      const names = [...sections.values()].map(s => makeStr(s.name));
      return names.length ? arrayToList(names) : NIL;
    }
    const sec = sections.get(strVal(secArg, 'acet-ini-get').toUpperCase());
    if (!sec) return NIL;
    if (!keyArg || isNil(keyArg)) {
      const keys = [...sec.entries.values()].map(e => makeStr(e.key));
      return keys.length ? arrayToList(keys) : NIL;
    }
    const entry = sec.entries.get(strVal(keyArg, 'acet-ini-get').toUpperCase());
    return entry ? makeStr(entry.value) : NIL;
  });
  def('ACET-INI-SET', ([fileArg, secArg, keyArg, valArg]) => {
    if (!fileArg || fileArg.tag !== 'STR' || !secArg || secArg.tag !== 'STR') return NIL;
    const fpath = fileArg.value;
    const resolved = session.vfs.findFile(fpath) || fpath;
    const sections = session.vfs.exists(resolved) ? parseIniSections(session.vfs.readFile(resolved)) : new Map();
    const secName = secArg.value.trim();
    const secUp = secName.toUpperCase();
    if (!keyArg || isNil(keyArg)) {
      sections.delete(secUp);
    } else {
      if (!sections.has(secUp)) sections.set(secUp, { name: secName, entries: new Map() });
      const sec = sections.get(secUp);
      const kName = strVal(keyArg, 'acet-ini-set').trim();
      const kUp = kName.toUpperCase();
      if (!valArg || isNil(valArg)) sec.entries.delete(kUp);
      else sec.entries.set(kUp, { key: kName, value: valArg.tag === 'STR' ? valArg.value : formatLisp(valArg) });
    }
    const outLines = [];
    for (const sec of sections.values()) {
      outLines.push(`[${sec.name}]`);
      for (const e of sec.entries.values()) outLines.push(`${e.key}=${e.value}`);
      outLines.push('');
    }
    session.vfs.writeFile(resolved, outLines.join('\n'));
    return T_SYM;
  });

  def('ACET-LOAD-EXPRESSTOOLS', () => T_SYM);

  // Express Tools drag-move helper: prompts for destination point, translates selection set, returns destination point or nil
  def('ACET-SS-DRAG-MOVE', async ([ss, basePt, promptStr]) => {
    if (!ss || ss.tag !== 'PICKSET') return NIL;
    const bp = pointToJs(basePt);
    const pr = promptStr && promptStr.tag === 'STR' ? promptStr.value : '\nSpecify second point: ';
    const ans = await session.host.prompt({ kind: 'GETPOINT', prompt: pr, basePoint: bp });
    if (!ans || ans.cancelled || ans.empty || !ans.point) return NIL;
    const dp = Array.isArray(ans.point) ? ans.point : pointToJs(ans.point);
    const dx = dp[0] - bp[0], dy = dp[1] - bp[1], dz = (dp[2] || 0) - (bp[2] || 0);
    const db = session.db;
    for (const id of ss.ids) {
      const e = db.getEntityById(id);
      if (!e || e.deleted || db.isLayerLocked(getDxfValue(e.dxf, 8))) continue;
      db._translateDxfPairs(e.dxf, dx, dy, dz);
      if (e.subentities) {
        for (const sid of e.subentities) {
          const sub = db.getEntityById(sid);
          if (sub && !sub.deleted) db._translateDxfPairs(sub.dxf, dx, dy, dz);
        }
      }
      db.modified = true;
    }
    return jsToPoint(dp);
  });

  // Isolated Virtual Registry (strictly in-memory, NEVER touches host OS registry!)
  def('VL-REGISTRY-WRITE', ([key, name, val]) => {
    const rawKey = strVal(key).replace(/\\+$/, '');
    const k = rawKey.toUpperCase();
    session.virtualRegistryCase ||= new Map();
    if (!session.virtualRegistryCase.has(k)) session.virtualRegistryCase.set(k, rawKey);
    if (!session.virtualRegistry.has(k)) session.virtualRegistry.set(k, new Map());
    const n = (name && name.tag === 'STR') ? name.value : '';
    const v = val !== undefined ? val : makeStr('');
    session.virtualRegistry.get(k).set(n.toUpperCase(), { name: n, value: v });
    return v;
  });
  def('VL-REGISTRY-READ', ([key, name]) => {
    const k = strVal(key).replace(/\\+$/, '').toUpperCase();
    const bucket = session.virtualRegistry.get(k);
    if (!bucket) return NIL;
    const n = (name && name.tag === 'STR') ? name.value.toUpperCase() : '';
    const rec = bucket.get(n);
    return rec ? rec.value : NIL;
  });
  def('VL-REGISTRY-DELETE', ([key, name]) => {
    const k = strVal(key).replace(/\\+$/, '').toUpperCase();
    const bucket = session.virtualRegistry.get(k);
    if (!bucket) return NIL;
    if (name && name.tag === 'STR') {
      return bucket.delete(name.value.toUpperCase()) ? T_SYM : NIL;
    }
    session.virtualRegistryCase?.delete(k);
    return session.virtualRegistry.delete(k) ? T_SYM : NIL;
  });
  const vlRegDescendentsFn = ([key, wantVals]) => {
    const k = strVal(key).toUpperCase().replace(/\\+$/, '');
    if (isTruthy(wantVals)) {
      const bucket = session.virtualRegistry.get(k);
      return bucket ? arrayToList([...bucket.values()].map(v => makeStr(v.name))) : NIL;
    }
    const prefix = k + '\\';
    const subs = new Map();
    for (const rk of session.virtualRegistry.keys()) {
      if (rk.startsWith(prefix)) {
        const orig = session.virtualRegistryCase?.get(rk) || rk;
        const rest = orig.slice(prefix.length).split('\\')[0];
        if (rest && !subs.has(rest.toUpperCase())) subs.set(rest.toUpperCase(), rest);
      }
    }
    return arrayToList([...subs.values()].map(makeStr));
  };
  // Official Autodesk Visual LISP spelling is vl-registry-descendents (-ents); keep -ants alias too
  def('VL-REGISTRY-DESCENDENTS', vlRegDescendentsFn);
  def('VL-REGISTRY-DESCENDANTS', vlRegDescendentsFn);

  // ---- Official Autodesk AutoLISP / DCL / Modern Object-Properties & Visual LISP Completions ----

  def('GET_ATTR', ([key, attr]) => makeStr(session.dcl.getAttr(strVal(key, 'get_attr'), strVal(attr, 'get_attr'))));
  def('GRAPHCR', () => NIL);
  def('FINDTRUSTEDFILE', ([fname]) => {
    const found = session.vfs.findFile(strVal(fname, 'findtrustedfile'));
    return found ? makeStr(found) : NIL;
  });
  def('INITCOMMANDVERSION', ([ver]) => {
    const v = ver !== undefined && !isNil(ver) ? intVal(ver, 'initcommandversion') : 1;
    if (v !== 1 && v !== 2) return NIL;
    session.commandVersion = v;
    return T_SYM;
  });

  // XData byte-size helpers per Autodesk AutoLISP Reference (16,383 byte DXF XData limit)
  const calcXdataPairsBytes = (pairs) => {
    let bytes = 0;
    for (const [code, val] of pairs) {
      if (code === 1000 || code === 1001 || code === 1003 || code === 1005) {
        bytes += 3 + String(val ?? '').length;
      } else if (code === 1002) {
        bytes += 2;
      } else if (code === 1004) {
        bytes += 3 + Math.ceil(String(val ?? '').length / 2);
      } else if (code >= 1010 && code <= 1033) {
        bytes += 25;
      } else if (code >= 1040 && code <= 1042) {
        bytes += 9;
      } else if (code === 1070) {
        bytes += 3;
      } else if (code === 1071) {
        bytes += 5;
      } else {
        bytes += 4;
      }
    }
    return bytes;
  };
  def('XDSIZE', ([elist]) => {
    if (isNil(elist)) return makeInt(0);
    // Per Autodesk AutoLISP Reference: (xdsize '(-3 ("APP" (1000 . "val")))) accepts the (-3 ...) list directly
    // (as returned by (assoc -3 (entget e '("*")))), or an entity list containing (-3 ...).
    const xdNodes = (elist.tag === 'CONS' && isNum(elist.car) && elist.car.value === -3)
      ? [elist]
      : listToArray(elist).filter(it => it && it.tag === 'CONS' && isNum(it.car) && it.car.value === -3);
    let total = 0;
    for (const it of xdNodes) {
      for (const appEntry of listToArray(it.cdr)) {
        const parts = listToArray(appEntry);
        if (parts.length && parts[0].tag === 'STR') {
          const pairs = [[1001, parts[0].value]];
          for (let k = 1; k < parts.length; k++) {
            const p = parts[k];
            if (p && p.tag === 'CONS' && isNum(p.car)) pairs.push([p.car.value, p.cdr.tag === 'STR' ? p.cdr.value : (isNum(p.cdr) ? p.cdr.value : '')]);
          }
          total += calcXdataPairsBytes(pairs);
        }
      }
    }
    return makeInt(total);
  });
  def('XDROOM', ([ename]) => {
    if (!ename || ename.tag !== 'ENAME') throw new LispError('xdroom: bad argument type: lentityp');
    const ent = session.db.getEntityById(ename.id);
    if (!ent || ent.deleted) return NIL;
    let used = 0;
    for (const [appName, pairs] of ent.xdata.entries()) {
      used += calcXdataPairsBytes([[1001, appName], ...pairs]);
    }
    return makeInt(Math.max(0, 16383 - used));
  });

  def('AUTOLOAD', ([fname, cmdList]) => {
    const fileStr = strVal(fname, 'autoload');
    const cmds = isNil(cmdList) ? [] : listToArray(cmdList).map(x => strVal(x, 'autoload'));
    for (const cmd of cmds) {
      const fnName = `C:${cmd.toUpperCase()}`;
      env.set(fnName, {
        tag: 'SUBR',
        name: fnName,
        special: false,
        fn: async (args) => {
          const resolved = session.vfs.findFile(fileStr) || (!/\.lsp$/i.test(fileStr) ? session.vfs.findFile(fileStr + '.lsp') : null);
          if (!resolved) throw new LispError(`LOAD failed: "${fileStr}" not found in virtual filesystem`);
          const src = session.vfs.readFile(resolved);
          await session.evaluator.evalSource(src, resolved);
          const loaded = env.get(fnName);
          if (loaded && loaded.tag === 'USUBR') {
            return await session.evaluator.applyFn(loaded, args, fnName);
          }
          return NIL;
        }
      });
    }
    return NIL;
  });

  def('SETVIEW', ([vdesc]) => {
    if (!vdesc || vdesc.tag !== 'CONS') return NIL;
    const pairs = listToArray(vdesc);
    for (const p of pairs) {
      if (!p || p.tag !== 'CONS' || !isNum(p.car)) continue;
      const code = p.car.value;
      if (code === 10) {
        const pt = pointToJs(p.cdr);
        session.db.setSysvar('VIEWCTR', [pt[0], pt[1], pt[2] || 0]);
      } else if (code === 12) {
        const pt = pointToJs(p.cdr);
        session.db.setSysvar('TARGET', [pt[0], pt[1], pt[2] || 0]);
      } else if (code === 40 && isNum(p.cdr)) {
        session.db.setSysvar('VIEWSIZE', p.cdr.value);
      } else if (code === 11) {
        session.db.setSysvar('VIEWDIR', pointToJs(p.cdr));
      } else if ((code === 50 || code === 51) && isNum(p.cdr)) {
        session.db.setSysvar('VIEWTWIST', p.cdr.value);
      }
    }
    return vdesc;
  });

  const parseTrueColorResult = (colorArg, resp) => {
    if (resp && resp.cancelled) return NIL;
    if (resp && typeof resp.rgb === 'number') {
      const pairs = [cons(makeInt(62), makeInt(resp.aci ?? 7)), cons(makeInt(420), makeInt(resp.rgb))];
      if (resp.colorBook) pairs.push(cons(makeInt(430), makeStr(resp.colorBook)));
      return arrayToList(pairs);
    }
    if (resp && typeof resp.value === 'number') return arrayToList([cons(makeInt(62), makeInt(resp.value))]);
    if (colorArg?.tag === 'CONS' && isNum(colorArg.car)) {
      const code = colorArg.car.value;
      if (code === 420 && isNum(colorArg.cdr)) return arrayToList([cons(makeInt(62), makeInt(7)), cons(makeInt(420), makeInt(colorArg.cdr.value))]);
      if (code === 62 && isNum(colorArg.cdr)) return arrayToList([cons(makeInt(62), makeInt(colorArg.cdr.value))]);
    }
    const aci = isNum(colorArg) ? colorArg.value : 7;
    return arrayToList([cons(makeInt(62), makeInt(aci))]);
  };
  def('ACAD_TRUECOLORDLG', async ([colorArg, allowByLayer]) => {
    const resp = await session.host.prompt({ kind: 'ACAD_COLORDLG', defaultColor: colorArg, allowByLayer: allowByLayer === undefined ? true : isTruthy(allowByLayer) });
    return parseTrueColorResult(colorArg, resp);
  });
  def('ACAD_TRUECOLORCLI', async ([colorArg]) => {
    const resp = await session.host.prompt({ kind: 'ACAD_COLORDLG', defaultColor: colorArg });
    return parseTrueColorResult(colorArg, resp);
  });

  // Modern AutoCAD 2012+ Object Property API: getpropertyvalue / setpropertyvalue / ispropertyreadonly / dumpallproperties
  const READONLY_PROPS = new Set(['HANDLE', 'CLASSNAME', 'OBJECTID', 'AREA', 'LENGTH', 'CIRCUMFERENCE', 'DIAMETER', 'ARCLENGTH', 'TOTALANGLE', 'MEASUREMENT', 'BLOCKTABLERECORD', 'ISDYNAMICBLOCK', 'ISANONYMOUS', 'ISLAYOUT', 'ISFROMEXTERNALREFERENCE']);
  const resolveObjPropRead = (ent, propPath) => {
    const db = session.db;
    const type = ent.isTableRecord ? ent.tableType : getDxfValue(ent.dxf, 0);
    const parts = propPath.toUpperCase().split('/');
    const p0 = parts[0];
    const axis = parts[1];
    const pickAxis = (pt) => {
      if (!axis) return jsToPoint(pt);
      if (axis === 'X') return makeReal(pt[0] || 0);
      if (axis === 'Y') return makeReal(pt[1] || 0);
      if (axis === 'Z') return makeReal(pt[2] || 0);
      return jsToPoint(pt);
    };
    switch (p0) {
      case 'BLOCKTABLERECORD': {
        if (type !== 'INSERT') throw new LispError(`getpropertyvalue: property "${propPath}" not found on ${type}`);
        const bname = String(getDxfValue(ent.dxf, 2) || '');
        const blkRec = db.tables.BLOCK.get(bname.toUpperCase());
        if (!blkRec) throw new LispError(`getpropertyvalue: block record "${bname}" not found`);
        if (axis === 'NAME') return makeStr(blkRec.name || bname);
        if (axis === 'ORIGIN') return jsToPoint(blkRec.basePoint || getDxfValue(blkRec.dxf, 10) || [0, 0, 0]);
        return makeEname(blkRec.id);
      }
      case 'ORIGIN': {
        if (type === 'BLOCK') return pickAxis(ent.basePoint || getDxfValue(ent.dxf, 10) || [0, 0, 0]);
        if (type === 'UCS') return pickAxis(ent.org || getDxfValue(ent.dxf, 10) || [0, 0, 0]);
        return pickAxis(getDxfValue(ent.dxf, 10) || [0, 0, 0]);
      }
      case 'ISDYNAMICBLOCK': {
        if (type === 'BLOCK') return makeInt(ent.isDynamic ? 1 : 0);
        if (type === 'INSERT') {
          const bname = String(ent.effectiveName || getDxfValue(ent.dxf, 2) || '');
          const blkRec = db.tables.BLOCK.get(bname.toUpperCase());
          return makeInt((ent.dynamicProps?.length > 0 || blkRec?.isDynamic) ? 1 : 0);
        }
        throw new LispError(`getpropertyvalue: property "${propPath}" not found on ${type}`);
      }
      case 'TAG': {
        if (type !== 'ATTRIB' && type !== 'ATTDEF') throw new LispError(`getpropertyvalue: property "${propPath}" not found on ${type}`);
        return makeStr(getDxfValue(ent.dxf, 2) || '');
      }
      case 'DIMSE1': {
        if (type === 'DIMSTYLE') return makeInt(getDxfValue(ent.dxf, 75) ?? (db.getSysvar('DIMSE1') ?? 0));
        return makeInt(ent.dimProps?.dimse1 ?? (db.getSysvar('DIMSE1') ?? 0));
      }
      case 'DIMSE2': {
        if (type === 'DIMSTYLE') return makeInt(getDxfValue(ent.dxf, 76) ?? (db.getSysvar('DIMSE2') ?? 0));
        return makeInt(ent.dimProps?.dimse2 ?? (db.getSysvar('DIMSE2') ?? 0));
      }
      case 'DESCRIPTION':
      case 'COMMENTS': {
        if (type === 'LAYER') return makeStr(ent.description || '');
        if (type === 'BLOCK') return makeStr(ent.comments || '');
        if (type === 'LTYPE') return makeStr(getDxfValue(ent.dxf, 3) || '');
        throw new LispError(`getpropertyvalue: property "${propPath}" not found on ${type}`);
      }
      case 'ISFROZEN': {
        if (type !== 'LAYER') throw new LispError(`getpropertyvalue: property "${propPath}" not found on ${type}`);
        return makeInt(((getDxfValue(ent.dxf, 70) || 0) & 1) ? 1 : 0);
      }
      case 'ISLOCKED': {
        if (type !== 'LAYER') throw new LispError(`getpropertyvalue: property "${propPath}" not found on ${type}`);
        return makeInt(((getDxfValue(ent.dxf, 70) || 0) & 4) ? 1 : 0);
      }
      case 'ISOFF': {
        if (type !== 'LAYER') throw new LispError(`getpropertyvalue: property "${propPath}" not found on ${type}`);
        return makeInt((getDxfValue(ent.dxf, 62) ?? 7) < 0 ? 1 : 0);
      }
      case 'ISPLOTTABLE': {
        if (type !== 'LAYER') throw new LispError(`getpropertyvalue: property "${propPath}" not found on ${type}`);
        return makeInt((getDxfValue(ent.dxf, 290) ?? 1) !== 0 ? 1 : 0);
      }
      case 'PLOTSTYLENAME': return makeStr(ent.plotStyleName || getDxfValue(ent.dxf, 390) || 'Color_7');
      case 'FILENAME':
      case 'FONTFILE': {
        if (type !== 'STYLE') throw new LispError(`getpropertyvalue: property "${propPath}" not found on ${type}`);
        return makeStr(getDxfValue(ent.dxf, 3) || 'txt.shx');
      }
      case 'BIGFONTFILE': {
        if (type !== 'STYLE') throw new LispError(`getpropertyvalue: property "${propPath}" not found on ${type}`);
        return makeStr(getDxfValue(ent.dxf, 4) || '');
      }
      case 'TEXTSIZE': {
        if (type !== 'STYLE') throw new LispError(`getpropertyvalue: property "${propPath}" not found on ${type}`);
        return makeReal(getDxfValue(ent.dxf, 40) ?? 0.0);
      }
      case 'XSCALE': {
        if (type !== 'STYLE') throw new LispError(`getpropertyvalue: property "${propPath}" not found on ${type}`);
        return makeReal(getDxfValue(ent.dxf, 41) ?? 1.0);
      }
      case 'OBLIQUINGANGLE':
      case 'OBLIQUEANGLE': {
        if (type !== 'STYLE') throw new LispError(`getpropertyvalue: property "${propPath}" not found on ${type}`);
        return makeReal(getDxfValue(ent.dxf, 50) ?? 0.0);
      }
      case 'PATTERNLENGTH': {
        if (type !== 'LTYPE') throw new LispError(`getpropertyvalue: property "${propPath}" not found on ${type}`);
        return makeReal(getDxfValue(ent.dxf, 40) ?? 0.0);
      }
      case 'ISANONYMOUS': {
        if (type !== 'BLOCK') throw new LispError(`getpropertyvalue: property "${propPath}" not found on ${type}`);
        return makeInt((((getDxfValue(ent.dxf, 70) || 0) & 1) || String(ent.name || '').startsWith('*')) ? 1 : 0);
      }
      case 'ISLAYOUT': {
        if (type !== 'BLOCK') throw new LispError(`getpropertyvalue: property "${propPath}" not found on ${type}`);
        return makeInt(ent.isLayout ? 1 : 0);
      }
      case 'ISFROMEXTERNALREFERENCE': {
        if (type !== 'BLOCK') throw new LispError(`getpropertyvalue: property "${propPath}" not found on ${type}`);
        return makeInt((ent.isXref || ((getDxfValue(ent.dxf, 70) || 0) & 4)) ? 1 : 0);
      }
      case 'PATHNAME': {
        if (type !== 'BLOCK') throw new LispError(`getpropertyvalue: property "${propPath}" not found on ${type}`);
        return makeStr(ent.xrefPath || getDxfValue(ent.dxf, 1) || '');
      }
      case 'EXPLODABLE': {
        if (type !== 'BLOCK') throw new LispError(`getpropertyvalue: property "${propPath}" not found on ${type}`);
        return makeInt(ent.explodable === false ? 0 : 1);
      }
      case 'UNITS': {
        if (type !== 'BLOCK') throw new LispError(`getpropertyvalue: property "${propPath}" not found on ${type}`);
        return makeInt(ent.units ?? (db.getSysvar('INSUNITS') ?? 0));
      }
      case 'LAYER':
      case 'LAYERID': return makeStr(getDxfValue(ent.dxf, 8) || '0');
      case 'COLOR': return makeStr(String(getDxfValue(ent.dxf, 62) ?? 'ByLayer'));
      case 'LINETYPE': return makeStr(getDxfValue(ent.dxf, 6) || 'ByLayer');
      case 'LINETYPESCALE': return makeReal(getDxfValue(ent.dxf, 48) ?? 1.0);
      case 'LINEWEIGHT': return makeInt(getDxfValue(ent.dxf, 370) ?? -1);
      case 'HANDLE': return makeStr(ent.handle);
      case 'CLASSNAME': return makeStr(`AcDb${type}`);
      case 'VISIBLE': return makeInt((getDxfValue(ent.dxf, 60) || 0) === 0 ? 1 : 0);
      case 'STARTPOINT': {
        if (!['LINE', 'ARC', 'ELLIPSE', 'LWPOLYLINE', 'POLYLINE', 'SPLINE'].includes(type)) {
          throw new LispError(`getpropertyvalue: property "${propPath}" not found on ${type}`);
        }
        return pickAxis(getDxfValue(ent.dxf, 10) || [0, 0, 0]);
      }
      case 'ENDPOINT': {
        if (!['LINE', 'ARC', 'ELLIPSE', 'LWPOLYLINE', 'POLYLINE', 'SPLINE'].includes(type)) {
          throw new LispError(`getpropertyvalue: property "${propPath}" not found on ${type}`);
        }
        return pickAxis(getDxfValue(ent.dxf, 11) || [0, 0, 0]);
      }
      case 'CENTER':
      case 'LOCATION':
      case 'POSITION': return pickAxis(getDxfValue(ent.dxf, 10) || [0, 0, 0]);
      case 'RADIUS': {
        if (type !== 'CIRCLE' && type !== 'ARC') {
          throw new LispError(`getpropertyvalue: property "${propPath}" not found on ${type}`);
        }
        return makeReal(getDxfValue(ent.dxf, 40) ?? 0.0);
      }
      case 'DIAMETER': {
        if (type !== 'CIRCLE') throw new LispError(`getpropertyvalue: property "${propPath}" not found on ${type}`);
        return makeReal((getDxfValue(ent.dxf, 40) ?? 0.0) * 2.0);
      }
      case 'CIRCUMFERENCE': {
        if (type !== 'CIRCLE') throw new LispError(`getpropertyvalue: property "${propPath}" not found on ${type}`);
        return makeReal((getDxfValue(ent.dxf, 40) ?? 0.0) * 2.0 * Math.PI);
      }
      case 'LENGTH': {
        if (!['LINE', 'ARC', 'ELLIPSE', 'LWPOLYLINE', 'POLYLINE', 'SPLINE'].includes(type)) {
          throw new LispError(`getpropertyvalue: property "${propPath}" not found on ${type}`);
        }
        const p10 = getDxfValue(ent.dxf, 10) || [0, 0, 0], p11 = getDxfValue(ent.dxf, 11) || [0, 0, 0];
        if (type === 'LINE') return makeReal(dist3(p10, p11));
        const ep = curveEndParam(ent, db);
        return makeReal(ep !== null ? (curveDistAtParam(ent, ep, db) || 0) : 0);
      }
      case 'AREA': {
        if (!['CIRCLE', 'ELLIPSE', 'LWPOLYLINE', 'POLYLINE', 'SPLINE', 'HATCH', 'REGION', 'SOLID', '3DFACE', 'WIPEOUT', 'VIEWPORT'].includes(type)) {
          throw new LispError(`getpropertyvalue: property "${propPath}" not found on ${type}`);
        }
        return makeReal(curveArea(ent, db) || 0);
      }
      case 'TEXTSTRING':
      case 'CONTENTS':
      case 'TEXT': {
        if (type === 'MTEXT') {
          let s = '';
          for (const [c, v] of ent.dxf) if (c === 3 && typeof v === 'string') s += v;
          const tail = getDxfValue(ent.dxf, 1);
          if (typeof tail === 'string') s += tail;
          return makeStr(s);
        }
        return makeStr(getDxfValue(ent.dxf, type === 'MULTILEADER' ? 304 : 1) || '');
      }
      case 'HEIGHT':
      case 'TEXTHEIGHT': return makeReal(getDxfValue(ent.dxf, 40) ?? 2.5);
      case 'WIDTH':
      case 'DEFINEDWIDTH': return makeReal(getDxfValue(ent.dxf, 41) ?? 0.0);
      case 'ATTACHMENT': return makeInt(getDxfValue(ent.dxf, 71) ?? 1);
      case 'LINESPACEFACTOR': return makeReal(getDxfValue(ent.dxf, 44) ?? 1.0);
      case 'BACKGROUNDFILL': return makeInt(((getDxfValue(ent.dxf, 90) || 0) & 1) ? 1 : 0);
      case 'USEBACKGROUNDCOLOR': return makeInt(((getDxfValue(ent.dxf, 90) || 0) & 2) ? 1 : 0);
      case 'BACKGROUNDSCALEFACTOR': return makeReal(getDxfValue(ent.dxf, 45) ?? 1.5);
      case 'BACKGROUNDFILLCOLOR': return makeInt(getDxfValue(ent.dxf, 63) ?? 256);
      case 'OBLIQUE': return makeReal(getDxfValue(ent.dxf, 51) ?? 0.0);
      case 'WIDTHFACTOR': return makeReal(getDxfValue(ent.dxf, 41) ?? 1.0);
      case 'ROTATION': return makeReal(getDxfValue(ent.dxf, 50) ?? 0.0);
      case 'DIMTFILL': return makeInt(ent.dimProps?.dimtfill ?? (db.getSysvar('DIMTFILL') ?? 0));
      case 'DIMTFILLCLR': return makeInt(ent.dimProps?.dimtfillclr ?? (db.getSysvar('DIMTFILLCLR') ?? 0));
      case 'DIMTXT': return makeReal(ent.dimProps?.dimtxt ?? (db.getSysvar('DIMTXT') ?? 2.5));
      case 'DIMSCALE': return makeReal(ent.dimProps?.dimscale ?? (db.getSysvar('DIMSCALE') ?? 1.0));
      case 'MEASUREMENT': return makeReal(getDxfValue(ent.dxf, 42) ?? 0.0);
      case 'DIMENSIONTEXT':
      case 'TEXTOVERRIDE': return makeStr(getDxfValue(ent.dxf, 1) || '');
      case 'DIMSTYLENAME': return makeStr(getDxfValue(ent.dxf, 3) || db.getSysvar('DIMSTYLE') || 'Standard');
      case 'CLOSED': return makeInt(((getDxfValue(ent.dxf, 70) || 0) & 1) ? 1 : 0);
      case 'ELEVATION': return makeReal(getDxfValue(ent.dxf, 38) ?? 0.0);
      case 'NAME': return makeStr(ent.effectiveName || getDxfValue(ent.dxf, 2) || '');
      case 'SCALEFACTORS': return pickAxis([getDxfValue(ent.dxf, 41) ?? 1, getDxfValue(ent.dxf, 42) ?? 1, getDxfValue(ent.dxf, 43) ?? 1]);
      case 'NORMAL': return pickAxis(getDxfValue(ent.dxf, 210) || [0, 0, 1]);
      case 'VISIBILITYEDGE1':
      case 'VISIBILITYEDGE2':
      case 'VISIBILITYEDGE3':
      case 'VISIBILITYEDGE4': {
        if (type !== '3DFACE') throw new LispError(`getpropertyvalue: property "${propPath}" not found on ${type}`);
        const bit = 1 << (parseInt(p0.slice(-1), 10) - 1);
        return makeInt(((getDxfValue(ent.dxf, 70) || 0) & bit) === 0 ? 1 : 0);
      }
      case 'VERTEX1':
      case 'VERTEX2':
      case 'VERTEX3':
      case 'VERTEX4': {
        if (type !== '3DFACE' && type !== 'SOLID' && type !== 'TRACE') {
          throw new LispError(`getpropertyvalue: property "${propPath}" not found on ${type}`);
        }
        const code = 9 + parseInt(p0.slice(-1), 10);
        return pickAxis(getDxfValue(ent.dxf, code) || [0, 0, 0]);
      }
      default:
        throw new LispError(`getpropertyvalue: property "${propPath}" not found on ${type}`);
    }
  };
  def('GETPROPERTYVALUE', ([ename, propName]) => {
    if (!ename || ename.tag !== 'ENAME') throw new LispError('getpropertyvalue: bad argument type: lentityp');
    const ent = session.db.getEntityById(ename.id);
    if (!ent || ent.deleted) throw new LispError('getpropertyvalue: erased entity');
    return resolveObjPropRead(ent, strVal(propName, 'getpropertyvalue'));
  });
  def('SETPROPERTYVALUE', ([ename, propName, val]) => {
    if (!ename || ename.tag !== 'ENAME') throw new LispError('setpropertyvalue: bad argument type: lentityp');
    const db = session.db;
    const ent = db.getEntityById(ename.id);
    if (!ent || ent.deleted) throw new LispError('setpropertyvalue: erased entity');
    if (!ent.isTableRecord && db.isLayerLocked(getDxfValue(ent.dxf, 8))) throw new LispError('setpropertyvalue: entity is on a locked layer');
    const propPath = strVal(propName, 'setpropertyvalue');
    const parts = propPath.toUpperCase().split('/');
    const p0 = parts[0], axis = parts[1];
    if (READONLY_PROPS.has(p0)) throw new LispError(`setpropertyvalue: property "${propPath}" is read-only`);
    const setPair = (code, v) => {
      const pair = ent.dxf.find(p => p[0] === code);
      if (pair) pair[1] = v; else ent.dxf.push([code, v]);
    };
    const setPtAxis = (code) => {
      const cur = [...(getDxfValue(ent.dxf, code) || [0, 0, 0])];
      if (axis === 'X') cur[0] = numVal(val);
      else if (axis === 'Y') cur[1] = numVal(val);
      else if (axis === 'Z') cur[2] = numVal(val);
      else { const np = pointToJs(val); cur[0] = np[0]; cur[1] = np[1]; cur[2] = np[2] || 0; }
      setPair(code, cur);
    };
    const type = ent.isTableRecord ? ent.tableType : getDxfValue(ent.dxf, 0);
    switch (p0) {
      case 'LAYER': setPair(8, strVal(val)); break;
      case 'COLOR': setPair(62, isNum(val) ? Math.trunc(val.value) : (strVal(val).toUpperCase() === 'BYLAYER' ? 256 : parseInt(strVal(val), 10) || 7)); break;
      case 'LINETYPE': setPair(6, strVal(val)); break;
      case 'LINETYPESCALE': setPair(48, numVal(val)); break;
      case 'LINEWEIGHT': setPair(370, Math.trunc(numVal(val))); break;
      case 'VISIBLE': setPair(60, isTruthy(val) && !(isNum(val) && val.value === 0) ? 0 : 1); break;
      case 'STARTPOINT':
      case 'CENTER':
      case 'LOCATION':
      case 'POSITION': setPtAxis(10); break;
      case 'ENDPOINT': setPtAxis(11); break;
      case 'RADIUS': setPair(40, numVal(val)); break;
      case 'TEXTSTRING':
      case 'CONTENTS':
      case 'TEXT': {
        const txt = strVal(val);
        if (type === 'MTEXT') {
          for (let i = ent.dxf.length - 1; i >= 0; i--) {
            if (ent.dxf[i][0] === 3 || ent.dxf[i][0] === 1) ent.dxf.splice(i, 1);
          }
          let pos = 0;
          while (txt.length - pos > 250) { ent.dxf.push([3, txt.slice(pos, pos + 250)]); pos += 250; }
          ent.dxf.push([1, txt.slice(pos)]);
        } else {
          setPair(type === 'MULTILEADER' ? 304 : 1, txt);
        }
        break;
      }
      case 'HEIGHT':
      case 'TEXTHEIGHT': setPair(40, numVal(val)); break;
      case 'WIDTH':
      case 'DEFINEDWIDTH':
      case 'WIDTHFACTOR': setPair(41, numVal(val)); break;
      case 'ATTACHMENT': setPair(71, Math.trunc(numVal(val))); break;
      case 'LINESPACEFACTOR': setPair(44, numVal(val)); break;
      case 'BACKGROUNDFILL': {
        const fl = getDxfValue(ent.dxf, 90) || 0;
        const on = isNum(val) ? val.value !== 0 : isTruthy(val);
        setPair(90, on ? (fl | 1) : (fl & ~1));
        break;
      }
      case 'USEBACKGROUNDCOLOR': {
        const fl = getDxfValue(ent.dxf, 90) || 0;
        const on = isNum(val) ? val.value !== 0 : isTruthy(val);
        setPair(90, on ? (fl | 2) : (fl & ~2));
        break;
      }
      case 'BACKGROUNDSCALEFACTOR': setPair(45, numVal(val)); break;
      case 'BACKGROUNDFILLCOLOR': setPair(63, Math.trunc(numVal(val))); break;
      case 'OBLIQUE': setPair(51, numVal(val)); break;
      case 'ROTATION': setPair(50, numVal(val)); break;
      case 'DIMTFILL': (ent.dimProps ||= {}).dimtfill = Math.trunc(numVal(val)); break;
      case 'DIMTFILLCLR': (ent.dimProps ||= {}).dimtfillclr = Math.trunc(numVal(val)); break;
      case 'DIMTXT': (ent.dimProps ||= {}).dimtxt = numVal(val); break;
      case 'DIMSCALE': (ent.dimProps ||= {}).dimscale = numVal(val); break;
      case 'DIMSE1': {
        const v = Math.trunc(numVal(val)) ? 1 : 0;
        if (type === 'DIMSTYLE') setPair(75, v);
        else (ent.dimProps ||= {}).dimse1 = v;
        break;
      }
      case 'DIMSE2': {
        const v = Math.trunc(numVal(val)) ? 1 : 0;
        if (type === 'DIMSTYLE') setPair(76, v);
        else (ent.dimProps ||= {}).dimse2 = v;
        break;
      }
      case 'TAG': {
        if (type !== 'ATTRIB' && type !== 'ATTDEF') throw new LispError(`setpropertyvalue: property "${propPath}" cannot be set on ${type}`);
        setPair(2, strVal(val));
        break;
      }
      case 'DESCRIPTION':
      case 'COMMENTS': {
        const s = strVal(val);
        if (type === 'LAYER') ent.description = s;
        else if (type === 'BLOCK') ent.comments = s;
        else if (type === 'LTYPE') setPair(3, s);
        else throw new LispError(`setpropertyvalue: property "${propPath}" cannot be set on ${type}`);
        break;
      }
      case 'ISFROZEN': {
        if (type !== 'LAYER') throw new LispError(`setpropertyvalue: property "${propPath}" cannot be set on ${type}`);
        const on = isNum(val) ? val.value !== 0 : isTruthy(val);
        const fl = getDxfValue(ent.dxf, 70) || 0;
        setPair(70, on ? (fl | 1) : (fl & ~1));
        break;
      }
      case 'ISLOCKED': {
        if (type !== 'LAYER') throw new LispError(`setpropertyvalue: property "${propPath}" cannot be set on ${type}`);
        const on = isNum(val) ? val.value !== 0 : isTruthy(val);
        const fl = getDxfValue(ent.dxf, 70) || 0;
        setPair(70, on ? (fl | 4) : (fl & ~4));
        break;
      }
      case 'ISOFF': {
        if (type !== 'LAYER') throw new LispError(`setpropertyvalue: property "${propPath}" cannot be set on ${type}`);
        const off = isNum(val) ? val.value !== 0 : isTruthy(val);
        const c = Math.abs(getDxfValue(ent.dxf, 62) ?? 7) || 7;
        setPair(62, off ? -c : c);
        break;
      }
      case 'ISPLOTTABLE': {
        if (type !== 'LAYER') throw new LispError(`setpropertyvalue: property "${propPath}" cannot be set on ${type}`);
        const on = isNum(val) ? val.value !== 0 : isTruthy(val);
        setPair(290, on ? 1 : 0);
        break;
      }
      case 'FILENAME':
      case 'FONTFILE': {
        if (type !== 'STYLE') throw new LispError(`setpropertyvalue: property "${propPath}" cannot be set on ${type}`);
        setPair(3, strVal(val));
        break;
      }
      case 'BIGFONTFILE': {
        if (type !== 'STYLE') throw new LispError(`setpropertyvalue: property "${propPath}" cannot be set on ${type}`);
        setPair(4, strVal(val));
        break;
      }
      case 'TEXTSIZE': {
        if (type !== 'STYLE') throw new LispError(`setpropertyvalue: property "${propPath}" cannot be set on ${type}`);
        setPair(40, numVal(val));
        break;
      }
      case 'XSCALE': {
        if (type !== 'STYLE') throw new LispError(`setpropertyvalue: property "${propPath}" cannot be set on ${type}`);
        setPair(41, numVal(val));
        break;
      }
      case 'OBLIQUINGANGLE':
      case 'OBLIQUEANGLE': {
        if (type !== 'STYLE') throw new LispError(`setpropertyvalue: property "${propPath}" cannot be set on ${type}`);
        setPair(50, numVal(val));
        break;
      }
      case 'EXPLODABLE': {
        if (type !== 'BLOCK') throw new LispError(`setpropertyvalue: property "${propPath}" cannot be set on ${type}`);
        ent.explodable = isNum(val) ? val.value !== 0 : isTruthy(val);
        break;
      }
      case 'UNITS': {
        if (type !== 'BLOCK') throw new LispError(`setpropertyvalue: property "${propPath}" cannot be set on ${type}`);
        ent.units = Math.trunc(numVal(val));
        break;
      }
      case 'DIMENSIONTEXT':
      case 'TEXTOVERRIDE': setPair(1, strVal(val)); break;
      case 'DIMSTYLENAME': setPair(3, strVal(val)); break;
      case 'CLOSED': {
        const fl = getDxfValue(ent.dxf, 70) || 0;
        const on = isNum(val) ? val.value !== 0 : isTruthy(val);
        setPair(70, on ? (fl | 1) : (fl & ~1));
        break;
      }
      case 'ELEVATION': setPair(38, numVal(val)); break;
      case 'VISIBILITYEDGE1':
      case 'VISIBILITYEDGE2':
      case 'VISIBILITYEDGE3':
      case 'VISIBILITYEDGE4': {
        if (type !== '3DFACE') throw new LispError(`setpropertyvalue: property "${propPath}" cannot be set on ${type}`);
        const bit = 1 << (parseInt(p0.slice(-1), 10) - 1);
        const fl = getDxfValue(ent.dxf, 70) || 0;
        const vis = isNum(val) ? val.value !== 0 : isTruthy(val);
        setPair(70, vis ? (fl & ~bit) : (fl | bit));
        break;
      }
      case 'VERTEX1':
      case 'VERTEX2':
      case 'VERTEX3':
      case 'VERTEX4': {
        if (type !== '3DFACE' && type !== 'SOLID' && type !== 'TRACE') {
          throw new LispError(`setpropertyvalue: property "${propPath}" cannot be set on ${type}`);
        }
        const code = 9 + parseInt(p0.slice(-1), 10);
        setPtAxis(code);
        break;
      }
      default:
        throw new LispError(`setpropertyvalue: property "${propPath}" cannot be set on ${type}`);
    }
    db.modified = true;
    return NIL;
  });
  def('ISPROPERTYREADONLY', ([ename, propName]) => {
    if (!ename || ename.tag !== 'ENAME') throw new LispError('ispropertyreadonly: bad argument type: lentityp');
    const p0 = strVal(propName, 'ispropertyreadonly').toUpperCase().split('/')[0];
    return makeInt(READONLY_PROPS.has(p0) ? 1 : 0);
  });
  def('DUMPALLPROPERTIES', ([ename]) => {
    if (!ename || ename.tag !== 'ENAME') throw new LispError('dumpallproperties: bad argument type: lentityp');
    const ent = session.db.getEntityById(ename.id);
    if (!ent || ent.deleted) return NIL;
    const type = getDxfValue(ent.dxf, 0);
    session.print(`\nBegin dumping object (class: AcDb${type})\n`);
    session.print(`Layer (type: string) = "${getDxfValue(ent.dxf, 8) || '0'}"\n`);
    session.print(`Handle (type: string) (RO) = "${ent.handle}"\n`);
    if (type === 'CIRCLE' || type === 'ARC') {
      const r = getDxfValue(ent.dxf, 40) || 0;
      const c = getDxfValue(ent.dxf, 10) || [0, 0, 0];
      session.print(`Center (type: AcGePoint3d) = (${c[0]}, ${c[1]}, ${c[2] || 0})\n`);
      session.print(`Radius (type: double) = ${r}\n`);
      session.print(`Area (type: double) (RO) = ${Math.PI * r * r}\n`);
    } else if (type === 'LINE') {
      const p0 = getDxfValue(ent.dxf, 10) || [0, 0, 0];
      const p1 = getDxfValue(ent.dxf, 11) || [0, 0, 0];
      session.print(`StartPoint (type: AcGePoint3d) = (${p0[0]}, ${p0[1]}, ${p0[2] || 0})\n`);
      session.print(`EndPoint (type: AcGePoint3d) = (${p1[0]}, ${p1[1]}, ${p1[2] || 0})\n`);
      session.print(`Length (type: double) (RO) = ${dist3(p0, p1)}\n`);
    } else if (type === 'TEXT' || type === 'MTEXT') {
      session.print(`TextString (type: string) = "${getDxfValue(ent.dxf, 1) || ''}"\n`);
      session.print(`Height (type: double) = ${getDxfValue(ent.dxf, 40) || 2.5}\n`);
    } else if (type === 'INSERT') {
      session.print(`Name (type: string) (RO) = "${getDxfValue(ent.dxf, 2) || ''}"\n`);
    }
    session.print(`End object dump\n`);
    return NIL;
  });

  // Visual LISP numeric, reactor, namespace & backtrace helpers
  def('VL-INFP', ([v]) => (v && isNum(v) && !Number.isFinite(v.value) && !Number.isNaN(v.value)) ? T_SYM : NIL);
  def('VL-NANP', ([v]) => (v && isNum(v) && Number.isNaN(v.value)) ? T_SYM : NIL);
  def('VL-LOAD-REACTORS', () => NIL);
  def('VL-LIST-LOADED-VLX', () => NIL);
  def('VL-VLX-LOADED-P', () => NIL);
  def('VL-UNLOAD-VLX', () => NIL);
  def('VL-INIT', () => NIL);
  def('VL-GET-RESOURCE', () => NIL);
  def('VL-BT-ON', () => { session.backtraceEnabled = true; return T_SYM; });
  def('VL-BT-OFF', () => { session.backtraceEnabled = false; return T_SYM; });
  def('VL-ACAD-DEFUN', ([s]) => {
    if (!s || s.tag !== 'SYM') return NIL;
    (session.exportedFunctions ||= new Set()).add(s.name);
    return T_SYM;
  });
  def('VL-ACAD-UNDEFUN', ([s]) => {
    if (!s || s.tag !== 'SYM') return NIL;
    session.exportedFunctions?.delete(s.name);
    return T_SYM;
  });
  def('VL-DOC-EXPORT', ([s]) => {
    if (!s || s.tag !== 'SYM') return NIL;
    (session.exportedFunctions ||= new Set()).add(s.name);
    return NIL;
  });
  def('VL-DOC-IMPORT', ([_app, s]) => (s && s.tag === 'SYM') ? T_SYM : NIL);
  def('VL-LIST-EXPORTED-FUNCTIONS', () => {
    const arr = [...(session.exportedFunctions || [])].map(makeStr);
    return arr.length ? arrayToList(arr) : NIL;
  });
  def('CAL', ([expr]) => {
    const val = evalCalExpr(strVal(expr, 'cal'));
    if (val === null) return NIL;
    if (Array.isArray(val)) return jsToPoint(val);
    return Number.isInteger(val) && Math.abs(val) <= 2147483647 ? makeInt(val) : makeReal(val);
  });

  // Official Autodesk ai_utils.lsp utility functions shipped with AutoCAD
  def('AI_SYSVAR', ([vars]) => {
    session.aiSysvarStack ||= [];
    if (isNil(vars)) {
      while (session.aiSysvarStack.length > 0) {
        const [k, oldJs] = session.aiSysvarStack.pop();
        try { session.db.setSysvar(k, oldJs); } catch { /* ignore read-only */ }
      }
      return NIL;
    }
    for (const pair of listToArray(vars)) {
      if (!pair || pair.tag !== 'CONS') continue;
      const name = strVal(pair.car, 'ai_sysvar').toUpperCase();
      const oldJs = session.db.getSysvar(name);
      if (oldJs !== undefined) session.aiSysvarStack.push([name, oldJs]);
      try {
        const raw = pair.cdr;
        const jsVal = raw?.tag === 'INT' || raw?.tag === 'REAL' ? raw.value
          : raw?.tag === 'STR' ? raw.value
          : raw?.tag === 'CONS' ? pointToJs(raw)
          : isNil(raw) ? 0 : raw?.value;
        session.db.setSysvar(name, jsVal);
      } catch { /* ignore read-only */ }
    }
    return NIL;
  });
  def('AI_UNDO_PUSH', () => {
    session.aiUndoDepth = (session.aiUndoDepth || 0) + 1;
    session.db.beginUndoGroup();
    return NIL;
  });
  def('AI_UNDO_POP', () => {
    if ((session.aiUndoDepth || 0) > 0) {
      session.aiUndoDepth--;
      session.db.endUndoGroup();
    }
    return NIL;
  });
  def('AI_STRLTRIM', ([s]) => isNil(s) ? makeStr('') : makeStr(strVal(s, 'ai_strltrim').replace(/^[ \t]+/, '')));
  def('AI_STRRTRIM', ([s]) => isNil(s) ? makeStr('') : makeStr(strVal(s, 'ai_strrtrim').replace(/[ \t]+$/, '')));
  def('AI_STRTRIM', ([s]) => isNil(s) ? makeStr('') : makeStr(strVal(s, 'ai_strtrim').replace(/^[ \t]+|[ \t]+$/g, '')));
  def('AI_BEEP', () => NIL);
  def('AI_RETURN', ([v]) => v ?? NIL);
  def('AI_NOTRANS', () => {
    if ((session.db.getSysvar('CMDACTIVE') || 0) > 0) {
      session.print('\nThis command may not be invoked transparently.');
      return NIL;
    }
    return T_SYM;
  });
  def('AI_ABORT', ([app, msg]) => {
    if (msg && !isNil(msg)) {
      const prefix = app && !isNil(app) ? `${strVal(app, 'ai_abort')}: ` : '';
      session.print(`\n${prefix}${strVal(msg, 'ai_abort')}`);
    }
    while ((session.aiSysvarStack || []).length > 0) {
      const [k, oldJs] = session.aiSysvarStack.pop();
      try { session.db.setSysvar(k, oldJs); } catch { /* ignore */ }
    }
    while ((session.aiUndoDepth || 0) > 0) {
      session.aiUndoDepth--;
      session.db.endUndoGroup();
    }
    return NIL;
  });
  def('AI_SSGET', ([ss]) => {
    if (!ss || ss.tag !== 'PICKSET') return NIL;
    const unlocked = ss.ids.filter(id => {
      const e = session.db.getEntityById(id);
      return e && !e.deleted && !session.db.isLayerLocked(getDxfValue(e.dxf, 8) || '0');
    });
    return unlocked.length > 0 ? makePickset(unlocked) : NIL;
  });
  def('AI_UNDO_OFF', () => {
    session.aiUndoCtlStack ||= [];
    session.aiUndoCtlStack.push(session.db.getSysvar('UNDOCTL') ?? 53);
    session.db.sysvars.set('UNDOCTL', 0);
    return NIL;
  });
  def('AI_UNDO_ON', () => {
    session.aiUndoCtlStack ||= [];
    const prev = session.aiUndoCtlStack.length > 0 ? session.aiUndoCtlStack.pop() : 53;
    session.db.sysvars.set('UNDOCTL', prev & ~8);
    return NIL;
  });
  def('AI_RTOS', ([val]) => {
    const n = numVal(val, 'ai_rtos');
    const lunits = session.db.getSysvar('LUNITS') ?? 2;
    const luprec = session.db.getSysvar('LUPREC') ?? 4;
    const dimzin = session.db.getSysvar('DIMZIN') ?? 0;
    return makeStr(formatRtos(n, lunits, luprec, dimzin));
  });
  def('AI_ACADAPP', () => T_SYM);
  def('AI_ASELECT', async () => {
    if (session.db.impliedSelection && session.db.impliedSelection.length > 0) {
      const ids = [...session.db.impliedSelection];
      session.db.impliedSelection = [];
      return makePickset(ids);
    }
    const ssgetFn = env.get('SSGET');
    return ssgetFn ? session.evaluator.applyFn(ssgetFn, [], 'SSGET') : NIL;
  });
  def('AI_SELECT', async () => {
    const ssgetFn = env.get('SSGET');
    return ssgetFn ? session.evaluator.applyFn(ssgetFn, [], 'SSGET') : NIL;
  });
  def('AI_TILEDVP', ([n, flg]) => {
    const tm = session.db.getSysvar('TILEMODE') ?? 1;
    const cv = session.db.getSysvar('CVPORT') ?? 2;
    if (tm === 0 && cv === 1) {
      if (flg && isTruthy(flg)) session.print('\nCannot perform operation in Paper space.');
      return NIL;
    }
    return T_SYM;
  });
  def('AI_TABLE', ([tblName, bitArg]) => {
    const tbl = strVal(tblName, 'ai_table').toUpperCase();
    const mask = (bitArg && !isNil(bitArg)) ? intVal(bitArg, 'ai_table') : 0;
    const map = session.db.tables[tbl];
    if (!map) return NIL;
    const out = [];
    for (const rec of map.values()) {
      const nm = getDxfValue(rec.dxf, 2) || rec.name || '';
      const fl = Number(getDxfValue(rec.dxf, 70) || 0);
      if ((fl & mask) === 0 && nm) out.push(makeStr(nm));
    }
    return out.length > 0 ? arrayToList(out) : NIL;
  });
  def('AI_ERRMSG', ([msg]) => {
    if (msg && !isNil(msg)) session.print(`\n${strVal(msg, 'ai_errmsg')}`);
    return NIL;
  });

  // Official Autodesk acadapp.arx DBMOD stack helpers (acad-push-dbmod / acad-pop-dbmod)
  def('ACAD-PUSH-DBMOD', () => {
    session.dbmodStack ||= [];
    session.dbmodStack.push(session.db.modified ? 1 : 0);
    return T_SYM;
  });
  def('ACAD-POP-DBMOD', () => {
    session.dbmodStack ||= [];
    if (session.dbmodStack.length === 0) return NIL;
    const saved = session.dbmodStack.pop();
    session.db.modified = saved !== 0;
    return T_SYM;
  });

  // Official Autodesk Express Tools (acetutil) selection, string, and geometry helpers
  def('ACET-SS-CLEAR-PREV', () => {
    session.db.previousSelection = [];
    return NIL;
  });
  def('ACET-STR-EQUAL', ([s1, s2]) => (
    strVal(s1, 'acet-str-equal').toUpperCase() === strVal(s2, 'acet-str-equal').toUpperCase() ? T_SYM : NIL
  ));
  def('ACET-GEOM-ELLIPSE-TO-PLINE', ([entArg]) => {
    const db = session.db;
    let ent = null;
    if (entArg && entArg.tag === 'ENAME') ent = db.getEntityById(entArg.id);
    if (!ent || ent.deleted || getDxfValue(ent.dxf, 0) !== 'ELLIPSE') return NIL;
    const sp = curveStartParam(ent, db);
    const ep = curveEndParam(ent, db);
    if (sp === null || ep === null) return NIL;
    const closed = Math.abs((ep - sp) - TWO_PI) < 1e-4;
    const segs = 16;
    const dxf = [
      [0, 'LWPOLYLINE'],
      [8, getDxfValue(ent.dxf, 8) || '0'],
      [90, closed ? segs : segs + 1],
      [70, closed ? 1 : 0]
    ];
    const col = getDxfValue(ent.dxf, 62);
    if (col !== undefined) dxf.push([62, col]);
    const lt = getDxfValue(ent.dxf, 6);
    if (lt) dxf.push([6, lt]);
    const count = closed ? segs : segs + 1;
    for (let i = 0; i < count; i++) {
      const u = sp + ((ep - sp) * i) / segs;
      const p = curvePointAtParam(ent, u, db);
      dxf.push([10, [p[0], p[1]]]);
    }
    const pl = db.addEntity(dxf, { space: ent.space });
    return pl ? makeEname(pl.id) : NIL;
  });
}
