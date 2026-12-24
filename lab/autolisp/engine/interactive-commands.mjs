/**
 * Interactive native AutoCAD command runner for the Drafting Desk (and standalone lab).
 * Lets CAD users type native commands like LINE, PLINE, CIRCLE, ARC, RECTANG, MOVE,
 * COPY, ROTATE, SCALE, MIRROR, OFFSET, FILLET, CHAMFER, TRIM, EXTEND, ERASE, EXPLODE,
 * JOIN, BREAK, ZOOM, UCS, LAYER, UNDO directly on the command line with interactive
 * canvas prompts, OSNAP, live rubber-band preview, and inline coordinate support.
 * Plain ES module, zero DOM or Node dependencies.
 */
import {
  makeStr, makeReal, makeInt, jsToPoint, makePickset, makeEname,
  CancelError, UnsupportedError
} from './types.mjs';
import { executeNativeCommand } from './commands.mjs';
import { DrawingDatabase } from './database.mjs';
import { getDxfValue, ucsToWcs, wcsToUcs } from './geometry.mjs';

export const NATIVE_COMMAND_ALIASES = {
  L: 'LINE',
  PL: 'PLINE',
  C: 'CIRCLE',
  A: 'ARC',
  REC: 'RECTANG',
  RECTANGLE: 'RECTANG',
  POL: 'POLYGON',
  EL: 'ELLIPSE',
  PO: 'POINT',
  DT: 'TEXT',
  DTEXT: 'TEXT',
  MT: 'MTEXT',
  T: 'MTEXT',
  DO: 'DONUT',
  XL: 'XLINE',
  M: 'MOVE',
  CO: 'COPY',
  CP: 'COPY',
  RO: 'ROTATE',
  SC: 'SCALE',
  MI: 'MIRROR',
  O: 'OFFSET',
  F: 'FILLET',
  CHA: 'CHAMFER',
  TR: 'TRIM',
  EX: 'EXTEND',
  E: 'ERASE',
  X: 'EXPLODE',
  J: 'JOIN',
  BR: 'BREAK',
  DIV: 'DIVIDE',
  ME: 'MEASURE',
  MA: 'MATCHPROP',
  CH: 'CHPROP',
  Z: 'ZOOM',
  LA: 'LAYER',
  '-LA': '-LAYER',
  U: 'UNDO',
  RE: 'REGEN',
  REA: 'REGENALL',
  R: 'REDRAW',
  PU: 'PURGE',
  MS: 'MSPACE',
  PS: 'PSPACE',
  DI: 'DIST',
  AA: 'AREA',
  LI: 'LIST'
};

export const NATIVE_COMMAND_CATALOG = [
  { cmd: 'LINE', aliases: ['L'], label: 'Native · Draw straight line segments' },
  { cmd: 'PLINE', aliases: ['PL'], label: 'Native · Draw 2D lightweight polyline' },
  { cmd: 'CIRCLE', aliases: ['C'], label: 'Native · Draw circle by center and radius' },
  { cmd: 'ARC', aliases: ['A'], label: 'Native · Draw 3-point arc' },
  { cmd: 'RECTANG', aliases: ['REC'], label: 'Native · Draw rectangular polyline' },
  { cmd: 'POLYGON', aliases: ['POL'], label: 'Native · Draw regular polygon' },
  { cmd: 'ELLIPSE', aliases: ['EL'], label: 'Native · Draw ellipse' },
  { cmd: 'POINT', aliases: ['PO'], label: 'Native · Place point object' },
  { cmd: 'TEXT', aliases: ['DT', 'DTEXT'], label: 'Native · Create single-line text' },
  { cmd: 'MTEXT', aliases: ['MT', 'T'], label: 'Native · Create multiline text' },
  { cmd: 'DONUT', aliases: ['DO'], label: 'Native · Draw filled ring polyline' },
  { cmd: 'XLINE', aliases: ['XL'], label: 'Native · Draw infinite construction line' },
  { cmd: 'RAY', aliases: [], label: 'Native · Draw semi-infinite ray' },
  { cmd: 'MOVE', aliases: ['M'], label: 'Native · Move selected objects' },
  { cmd: 'COPY', aliases: ['CO', 'CP'], label: 'Native · Copy selected objects' },
  { cmd: 'ROTATE', aliases: ['RO'], label: 'Native · Rotate objects around base point' },
  { cmd: 'SCALE', aliases: ['SC'], label: 'Native · Scale objects around base point' },
  { cmd: 'MIRROR', aliases: ['MI'], label: 'Native · Mirror objects across an axis' },
  { cmd: 'OFFSET', aliases: ['O'], label: 'Native · Offset curve by distance' },
  { cmd: 'FILLET', aliases: ['F'], label: 'Native · Fillet two lines with radius' },
  { cmd: 'CHAMFER', aliases: ['CHA'], label: 'Native · Chamfer two lines' },
  { cmd: 'TRIM', aliases: ['TR'], label: 'Native · Trim objects to cutting edges' },
  { cmd: 'EXTEND', aliases: ['EX'], label: 'Native · Extend objects to boundary edges' },
  { cmd: 'ERASE', aliases: ['E'], label: 'Native · Erase selected objects' },
  { cmd: 'EXPLODE', aliases: ['X'], label: 'Native · Explode blocks or polylines' },
  { cmd: 'JOIN', aliases: ['J'], label: 'Native · Join collinear/connected segments' },
  { cmd: 'BREAK', aliases: ['BR'], label: 'Native · Break an entity between points' },
  { cmd: 'DIVIDE', aliases: ['DIV'], label: 'Native · Place points dividing a curve equally' },
  { cmd: 'MEASURE', aliases: ['ME'], label: 'Native · Place points at fixed intervals along curve' },
  { cmd: 'MATCHPROP', aliases: ['MA'], label: 'Native · Match layer, color, and linetype' },
  { cmd: 'CHPROP', aliases: ['CH'], label: 'Native · Change color, layer, or linetype' },
  { cmd: 'OVERKILL', aliases: [], label: 'Native · Remove duplicate overlapping lines' },
  { cmd: 'BURST', aliases: [], label: 'Native · Explode attributed block keeping text' },
  { cmd: 'FLATTEN', aliases: [], label: 'Native · Flatten Z elevations to 0.0' },
  { cmd: 'ZOOM', aliases: ['Z'], label: 'Native · Zoom view (Extents / Window / Center)' },
  { cmd: 'PLAN', aliases: [], label: 'Native · Align view to current UCS plan' },
  { cmd: 'UCS', aliases: [], label: 'Native · Set UCS (World / Origin / Z rotation)' },
  { cmd: 'LAYER', aliases: ['LA', '-LAYER'], label: 'Native · Create, set, freeze, lock, or toggle layers' },
  { cmd: 'UNDO', aliases: ['U'], label: 'Native · Undo last drawing operation' },
  { cmd: 'PURGE', aliases: ['PU', '-PURGE'], label: 'Native · Purge unused layers and blocks' },
  { cmd: 'QSAVE', aliases: ['SAVE'], label: 'Native · Save drawing DXF to virtual filesystem' },
  { cmd: 'REGEN', aliases: ['RE', 'REGENALL', 'REA'], label: 'Native · Regenerate drawing extents' },
  { cmd: 'REDRAW', aliases: ['R'], label: 'Native · Clear temporary graphics' },
  { cmd: 'MSPACE', aliases: ['MS'], label: 'Native · Switch to Model Space' },
  { cmd: 'PSPACE', aliases: ['PS'], label: 'Native · Switch to Paper Space' },
  { cmd: 'TEXTTOFRONT', aliases: [], label: 'Native · Bring text and annotations to front' },
  { cmd: 'HATCHTOBACK', aliases: [], label: 'Native · Send hatches to back' },
  { cmd: 'DIST', aliases: ['DI'], label: 'Native · Measure distance and angle between two points' },
  { cmd: 'AREA', aliases: ['AA'], label: 'Native · Calculate area and perimeter of object or points' },
  { cmd: 'LIST', aliases: ['LI'], label: 'Native · Display DXF properties of selected objects' },
  { cmd: 'CAL', aliases: [], label: 'Native · Geometry and math expression calculator' },
  { cmd: 'REDO', aliases: [], label: 'Native · Redo last undone operation' }
];

const SUPPORTED_SET = new Set([
  ...NATIVE_COMMAND_CATALOG.map(c => c.cmd),
  ...Object.keys(NATIVE_COMMAND_ALIASES),
  '-LAYER', '-PURGE', '-VIEW', 'VIEW', '-VPLAYER', 'VPLAYER', '-LAYOUT', 'LAYOUT',
  'DRAWORDER', 'CHSPACE', 'COPYBASE', 'PASTECLIP', 'PASTEORIG', 'SAVE', 'REGENALL',
  'DTEXT', 'RECTANGLE', 'SOLID', 'HATCH', 'SPLINE', 'DIMLINEAR', 'DIMALIGNED',
  'DIMRADIUS', 'DIMDIAMETER', 'DIMANGULAR', 'LEADER', 'MLEADER', 'MVIEW',
  'STRETCH', 'LENGTHEN', 'ARRAY', '-ARRAY', 'ALIGN', 'CHANGE', 'PEDIT',
  'BLOCK', '-BLOCK', 'INSERT', '-INSERT', 'RENAME', '-RENAME', 'XREF', '-XREF',
  'BEDIT', '-BEDIT', 'BPARAMETER', 'BACTIONTOOL', 'BSAVE', 'BCLOSE', 'EXPORTLAYOUT', 'BOUNDARY', '-BOUNDARY'
]);

export function canonicalNativeCommand(raw) {
  const clean = String(raw || '').trim().replace(/^[._]+/, '').toUpperCase();
  return NATIVE_COMMAND_ALIASES[clean] || clean;
}

export function isNativeInteractiveCommand(raw) {
  const clean = String(raw || '').trim().replace(/^[._]+/, '').toUpperCase();
  return SUPPORTED_SET.has(clean) || SUPPORTED_SET.has(NATIVE_COMMAND_ALIASES[clean] || '');
}

function parsePointToken(tok, basePoint = null) {
  if (typeof tok !== 'string') return null;
  let s = tok.trim();
  const isRel = s.startsWith('@');
  if (isRel) s = s.slice(1);
  const bx = (isRel && basePoint) ? (basePoint[0] || 0) : 0;
  const by = (isRel && basePoint) ? (basePoint[1] || 0) : 0;
  const bz = (isRel && basePoint) ? (basePoint[2] || 0) : 0;
  // Polar coordinate: dist<angleDeg (or @dist<angleDeg)
  const pm = s.match(/^([+-]?(?:\d+\.?\d*|\.\d+))<([+-]?(?:\d+\.?\d*|\.\d+))$/);
  if (pm) {
    const dist = Number(pm[1]), ang = (Number(pm[2]) * Math.PI) / 180;
    if (Number.isFinite(dist) && Number.isFinite(ang)) {
      return [bx + dist * Math.cos(ang), by + dist * Math.sin(ang), bz];
    }
  }
  const parts = s.split(',').map(Number);
  if (parts.length >= 2 && parts.every(Number.isFinite)) {
    return [bx + parts[0], by + parts[1], bz + (parts[2] || 0)];
  }
  return null;
}

function toLispPt(pt) {
  return jsToPoint([pt[0] || 0, pt[1] || 0, pt[2] || 0]);
}

async function askPoint(session, prompt, { basePoint = null, keywords = '', kind = 'GETPOINT', rubberShape = null, queue = null } = {}) {
  if (queue && queue.length > 0) {
    const raw = queue.shift();
    if (raw === '' || raw === '""') return { empty: true };
    const pt = parsePointToken(raw, basePoint);
    if (pt) return { point: pt };
    if (keywords) {
      const kws = keywords.split(/\s+/).filter(Boolean);
      const hit = kws.find(k => k.toUpperCase().startsWith(raw.toUpperCase()));
      if (hit) return { keyword: hit };
    }
    throw new Error(`Invalid point "${raw}"`);
  }
  const ans = await session.host.prompt({
    kind,
    prompt,
    basePoint: basePoint ? ucsToWcs(basePoint, session.db.getUcs(), false) : null,
    keywords,
    rubberShape
  });
  if (!ans || ans.cancelled) throw new CancelError();
  if (ans.empty) return { empty: true };
  if (ans.keyword && !ans.point) return { keyword: ans.keyword };
  if (Array.isArray(ans.point)) {
    return { point: wcsToUcs([ans.point[0], ans.point[1], ans.point[2] || 0], session.db.getUcs(), false) };
  }
  return { empty: true };
}

async function askNumber(session, prompt, { kind = 'GETREAL', basePoint = null, defaultVal = null, rubberShape = null, queue = null } = {}) {
  if (queue && queue.length > 0) {
    const raw = queue.shift();
    if (raw === '' && defaultVal !== null) return defaultVal;
    const n = Number(raw);
    if (Number.isFinite(n)) return kind === 'GETANGLE' ? (n * Math.PI / 180) : n;
    throw new Error(`Expected number, got "${raw}"`);
  }
  const ans = await session.host.prompt({
    kind,
    prompt,
    basePoint: basePoint ? ucsToWcs(basePoint, session.db.getUcs(), false) : null,
    rubberShape
  });
  if (!ans || ans.cancelled) throw new CancelError();
  if (ans.empty) {
    if (defaultVal !== null) return defaultVal;
    return null;
  }
  if (typeof ans.value === 'number' && Number.isFinite(ans.value)) return ans.value;
  const parsed = Number(ans.value);
  return Number.isFinite(parsed) ? parsed : defaultVal;
}

async function askString(session, prompt, { defaultVal = '', keywords = '', kind = 'GETSTRING', queue = null } = {}) {
  if (queue && queue.length > 0) {
    return queue.shift();
  }
  const ans = await session.host.prompt({ kind, prompt, keywords });
  if (!ans || ans.cancelled) throw new CancelError();
  if (ans.empty) return defaultVal;
  return String(ans.keyword || ans.value || defaultVal);
}

async function askSelection(session, prompt = 'Select objects:') {
  const implied = (session.db.impliedSelection || []).filter(id => {
    const e = session.db.getEntityById(id);
    return e && !e.deleted;
  });
  if (implied.length > 0) {
    session.db.impliedSelection = [];
    session.print(`${implied.length} preselected object${implied.length === 1 ? '' : 's'} found.\n`);
    return implied;
  }
  const ans = await session.host.prompt({ kind: 'SSGET', prompt });
  if (!ans || ans.cancelled) throw new CancelError();
  const ids = (ans.entityIds || ans.ids || []).filter(id => {
    const e = session.db.getEntityById(id);
    return e && !e.deleted;
  });
  if (ids.length === 0) {
    session.print('0 objects selected.\n');
    return [];
  }
  session.db.previousSelection = [...ids];
  return ids;
}

async function askEntity(session, prompt = 'Select object:') {
  const ans = await session.host.prompt({ kind: 'ENTSEL', prompt });
  if (!ans || ans.cancelled) throw new CancelError();
  if (ans.empty || !ans.entityId) return null;
  const e = session.db.getEntityById(ans.entityId);
  if (!e || e.deleted) return null;
  const pickPt = Array.isArray(ans.point)
    ? wcsToUcs(ans.point, session.db.getUcs(), false)
    : [0, 0, 0];
  return { id: e.id, point: pickPt };
}

/**
 * Execute an interactive native AutoCAD command on the session.
 * Returns a standard command result object matching session.runCommand().
 */
export async function runInteractiveNativeCommand(session, rawCmd, inlineTokens = []) {
  const cmd = canonicalNativeCommand(rawCmd);
  const queue = [...inlineTokens];
  const t0 = Date.now();
  const beforeSnap = session.db.takeSnapshot();
  const txStart = session.transcript.length;
  const needsUndo = cmd !== 'UNDO' && cmd !== 'REDO' && cmd !== 'ZOOM' && cmd !== 'REGEN' && cmd !== 'REGENALL' && cmd !== 'REDRAW' && cmd !== 'DIST' && cmd !== 'LIST' && cmd !== 'CAL';
  let status = 'OK';
  let error = null;

  if (needsUndo) session.db.beginUndoGroup();

  try {
    switch (cmd) {
      case 'LINE': {
        const p1 = await askPoint(session, 'LINE Specify first point:', { queue });
        if (p1.empty || !p1.point) break;
        const pts = [p1.point];
        const createdIds = [];
        while (true) {
          const kws = pts.length >= 3 ? 'Close Undo' : (pts.length >= 2 ? 'Undo' : '');
          const label = pts.length >= 3
            ? 'LINE Specify next point or [Close/Undo]:'
            : (pts.length >= 2 ? 'LINE Specify next point or [Undo]:' : 'LINE Specify next point:');
          const nxt = await askPoint(session, label, { basePoint: pts[pts.length - 1], keywords: kws, queue });
          if (nxt.empty) break;
          if (nxt.keyword && nxt.keyword.toUpperCase() === 'UNDO') {
            if (createdIds.length > 0) {
              session.db.entdel(createdIds.pop(), false);
              pts.pop();
              session.print('Last segment undone.\n');
            }
            continue;
          }
          if (nxt.keyword && nxt.keyword.toUpperCase() === 'CLOSE' && pts.length >= 3) {
            await executeNativeCommand(session, [makeStr('LINE'), toLispPt(pts[pts.length - 1]), toLispPt(pts[0]), makeStr('')], false);
            break;
          }
          if (nxt.point) {
            await executeNativeCommand(session, [makeStr('LINE'), toLispPt(pts[pts.length - 1]), toLispPt(nxt.point), makeStr('')], false);
            const last = session.db.entlast();
            if (last) createdIds.push(last.id);
            pts.push(nxt.point);
          }
          if (inlineTokens.length > 0 && queue.length === 0) break;
        }
        break;
      }

      case 'PLINE': {
        const p1 = await askPoint(session, 'PLINE Specify start point:', { queue });
        if (p1.empty || !p1.point) break;
        const pts = [p1.point];
        let closed = false;
        while (true) {
          const kws = pts.length >= 3 ? 'Close Undo' : (pts.length >= 2 ? 'Undo' : '');
          const nxt = await askPoint(session, `PLINE Specify next point${kws ? ` or [${kws.replace(' ', '/')}]` : ''}:`, {
            basePoint: pts[pts.length - 1],
            keywords: kws,
            queue
          });
          if (nxt.empty) break;
          if (nxt.keyword && nxt.keyword.toUpperCase() === 'UNDO' && pts.length > 1) {
            pts.pop();
            continue;
          }
          if (nxt.keyword && nxt.keyword.toUpperCase() === 'CLOSE' && pts.length >= 3) {
            closed = true;
            break;
          }
          if (nxt.point) pts.push(nxt.point);
          if (inlineTokens.length > 0 && queue.length === 0) break;
        }
        if (pts.length >= 2) {
          const cmdArgs = [makeStr('PLINE'), ...pts.map(toLispPt), makeStr(closed ? 'C' : '')];
          await executeNativeCommand(session, cmdArgs, false);
        }
        break;
      }

      case 'CIRCLE': {
        const cen = await askPoint(session, 'CIRCLE Specify center point for circle:', { queue });
        if (cen.empty || !cen.point) break;
        const rad = await askNumber(session, 'CIRCLE Specify radius of circle (click or type distance):', {
          kind: 'GETDIST',
          basePoint: cen.point,
          rubberShape: 'circle',
          queue
        });
        if (rad && rad > 0) {
          await executeNativeCommand(session, [makeStr('CIRCLE'), toLispPt(cen.point), makeReal(rad)], false);
        }
        break;
      }

      case 'ARC': {
        const p1 = await askPoint(session, 'ARC Specify start point of arc:', { queue });
        if (p1.empty || !p1.point) break;
        const p2 = await askPoint(session, 'ARC Specify second point of arc:', { basePoint: p1.point, queue });
        if (p2.empty || !p2.point) break;
        const p3 = await askPoint(session, 'ARC Specify end point of arc:', { basePoint: p2.point, queue });
        if (p3.empty || !p3.point) break;
        await executeNativeCommand(session, [makeStr('ARC'), toLispPt(p1.point), toLispPt(p2.point), toLispPt(p3.point)], false);
        break;
      }

      case 'RECTANG': {
        const p1 = await askPoint(session, 'RECTANG Specify first corner point:', { queue });
        if (p1.empty || !p1.point) break;
        const p2 = await askPoint(session, 'RECTANG Specify other corner point:', {
          basePoint: p1.point,
          kind: 'GETCORNER',
          queue
        });
        if (p2.empty || !p2.point) break;
        await executeNativeCommand(session, [makeStr('RECTANG'), toLispPt(p1.point), toLispPt(p2.point)], false);
        break;
      }

      case 'POLYGON': {
        const sides = await askNumber(session, 'POLYGON Enter number of sides <6>:', { kind: 'GETINT', defaultVal: 6, queue });
        const cen = await askPoint(session, 'POLYGON Specify center of polygon:', { queue });
        if (cen.empty || !cen.point) break;
        const rad = await askNumber(session, 'POLYGON Specify radius of circle:', {
          kind: 'GETDIST',
          basePoint: cen.point,
          rubberShape: 'circle',
          defaultVal: 10,
          queue
        });
        if (rad && rad > 0) {
          await executeNativeCommand(session, [makeStr('POLYGON'), makeInt(Math.max(3, Math.round(sides || 6))), toLispPt(cen.point), makeStr('I'), makeReal(rad)], false);
        }
        break;
      }

      case 'ELLIPSE': {
        const p1 = await askPoint(session, 'ELLIPSE Specify axis endpoint 1:', { queue });
        if (p1.empty || !p1.point) break;
        const p2 = await askPoint(session, 'ELLIPSE Specify other endpoint of axis:', { basePoint: p1.point, queue });
        if (p2.empty || !p2.point) break;
        const mid = [(p1.point[0] + p2.point[0]) / 2, (p1.point[1] + p2.point[1]) / 2, 0];
        const dist = await askNumber(session, 'ELLIPSE Specify distance to other axis:', { kind: 'GETDIST', basePoint: mid, defaultVal: 5, queue });
        if (dist && dist > 0) {
          await executeNativeCommand(session, [makeStr('ELLIPSE'), toLispPt(p1.point), toLispPt(p2.point), makeReal(dist)], false);
        }
        break;
      }

      case 'POINT': {
        const p = await askPoint(session, 'POINT Specify a point:', { queue });
        if (p.point) await executeNativeCommand(session, [makeStr('POINT'), toLispPt(p.point)], false);
        break;
      }

      case 'TEXT': {
        const p = await askPoint(session, 'TEXT Specify start point of text:', { queue });
        if (p.empty || !p.point) break;
        const h = await askNumber(session, 'TEXT Specify height <2.5>:', { defaultVal: 2.5, queue });
        const rotDeg = await askNumber(session, 'TEXT Specify rotation angle in degrees <0>:', { defaultVal: 0, queue });
        const txt = await askString(session, 'TEXT Enter text:', { defaultVal: 'Label', queue });
        await executeNativeCommand(session, [makeStr('TEXT'), toLispPt(p.point), makeReal(h || 2.5), makeReal(rotDeg || 0), makeStr(txt)], false);
        break;
      }

      case 'MTEXT': {
        const p1 = await askPoint(session, 'MTEXT Specify first corner:', { queue });
        if (p1.empty || !p1.point) break;
        const p2 = await askPoint(session, 'MTEXT Specify opposite corner:', { basePoint: p1.point, kind: 'GETCORNER', queue });
        if (p2.empty || !p2.point) break;
        const txt = await askString(session, 'MTEXT Enter multiline text:', { defaultVal: 'Multiline note', queue });
        await executeNativeCommand(session, [makeStr('-MTEXT'), toLispPt(p1.point), toLispPt(p2.point), makeStr(txt), makeStr('')], false);
        break;
      }

      case 'DONUT': {
        const dIn = await askNumber(session, 'DONUT Specify inside diameter <4.0>:', { defaultVal: 4, queue });
        const dOut = await askNumber(session, 'DONUT Specify outside diameter <8.0>:', { defaultVal: 8, queue });
        const cen = await askPoint(session, 'DONUT Specify center of donut:', { queue });
        if (cen.point) {
          await executeNativeCommand(session, [makeStr('DONUT'), makeReal(dIn ?? 4), makeReal(dOut ?? 8), toLispPt(cen.point), makeStr('')], false);
        }
        break;
      }

      case 'XLINE':
      case 'RAY': {
        const p1 = await askPoint(session, `${cmd} Specify a point:`, { queue });
        if (p1.empty || !p1.point) break;
        const p2 = await askPoint(session, `${cmd} Specify through point:`, { basePoint: p1.point, queue });
        if (p2.point) {
          await executeNativeCommand(session, [makeStr(cmd), toLispPt(p1.point), toLispPt(p2.point), makeStr('')], false);
        }
        break;
      }

      case 'MOVE':
      case 'COPY': {
        const ids = await askSelection(session, `${cmd} Select objects:`);
        if (!ids.length) break;
        const p1 = await askPoint(session, `${cmd} Specify base point:`, { queue });
        if (p1.empty || !p1.point) break;
        const p2 = await askPoint(session, `${cmd} Specify second point:`, { basePoint: p1.point, queue });
        if (p2.empty || !p2.point) break;
        await executeNativeCommand(session, [makeStr(cmd), makePickset(ids), makeStr(''), toLispPt(p1.point), toLispPt(p2.point)], false);
        break;
      }

      case 'ROTATE': {
        const ids = await askSelection(session, 'ROTATE Select objects:');
        if (!ids.length) break;
        const base = await askPoint(session, 'ROTATE Specify base point:', { queue });
        if (base.empty || !base.point) break;
        const angRad = await askNumber(session, 'ROTATE Specify rotation angle (degrees or pick point):', {
          kind: 'GETANGLE',
          basePoint: base.point,
          defaultVal: Math.PI / 2,
          queue
        });
        const deg = (angRad || 0) * 180 / Math.PI;
        await executeNativeCommand(session, [makeStr('ROTATE'), makePickset(ids), makeStr(''), toLispPt(base.point), makeReal(deg)], false);
        break;
      }

      case 'SCALE': {
        const ids = await askSelection(session, 'SCALE Select objects:');
        if (!ids.length) break;
        const base = await askPoint(session, 'SCALE Specify base point:', { queue });
        if (base.empty || !base.point) break;
        const factor = await askNumber(session, 'SCALE Specify scale factor <2.0>:', { defaultVal: 2.0, queue });
        if (factor && factor > 0) {
          await executeNativeCommand(session, [makeStr('SCALE'), makePickset(ids), makeStr(''), toLispPt(base.point), makeReal(factor)], false);
        }
        break;
      }

      case 'MIRROR': {
        const ids = await askSelection(session, 'MIRROR Select objects:');
        if (!ids.length) break;
        const p1 = await askPoint(session, 'MIRROR Specify first point of mirror line:', { queue });
        if (p1.empty || !p1.point) break;
        const p2 = await askPoint(session, 'MIRROR Specify second point of mirror line:', { basePoint: p1.point, queue });
        if (p2.empty || !p2.point) break;
        const erase = await askString(session, 'MIRROR Erase source objects? [Yes/No] <No>:', {
          kind: 'GETKWORD',
          keywords: 'Yes No',
          defaultVal: 'No',
          queue
        });
        await executeNativeCommand(session, [makeStr('MIRROR'), makePickset(ids), makeStr(''), toLispPt(p1.point), toLispPt(p2.point), makeStr(erase.startsWith('Y') ? 'Y' : 'N')], false);
        break;
      }

      case 'OFFSET': {
        const dist = await askNumber(session, 'OFFSET Specify offset distance <5.0>:', { kind: 'GETDIST', defaultVal: 5.0, queue });
        if (!dist || dist <= 0) break;
        const ent = await askEntity(session, 'OFFSET Select object to offset:');
        if (!ent) break;
        const side = await askPoint(session, 'OFFSET Specify point on side to offset:', { basePoint: ent.point, queue });
        if (side.point) {
          await executeNativeCommand(session, [makeStr('OFFSET'), makeReal(dist), makeEname(ent.id), toLispPt(side.point), makeStr('')], false);
        }
        break;
      }

      case 'FILLET':
      case 'CHAMFER': {
        const e1 = await askEntity(session, `${cmd} Select first object:`);
        if (!e1) break;
        const e2 = await askEntity(session, `${cmd} Select second object:`);
        if (!e2) break;
        await executeNativeCommand(session, [makeStr(cmd), makeEname(e1.id), makeEname(e2.id)], false);
        break;
      }

      case 'TRIM':
      case 'EXTEND': {
        const edges = await askSelection(session, `${cmd} Select boundary/cutting edges:`);
        if (!edges.length) break;
        const target = await askEntity(session, `${cmd} Select object to ${cmd.toLowerCase()}:`);
        if (!target) break;
        await executeNativeCommand(session, [makeStr(cmd), makePickset(edges), makeStr(''), makeEname(target.id), makeStr('')], false);
        break;
      }

      case 'ERASE':
      case 'EXPLODE':
      case 'JOIN':
      case 'OVERKILL':
      case 'BURST':
      case 'FLATTEN': {
        const ids = await askSelection(session, `${cmd} Select objects:`);
        if (!ids.length) break;
        await executeNativeCommand(session, [makeStr(cmd), makePickset(ids), makeStr('')], false);
        break;
      }

      case 'BREAK': {
        const ent = await askEntity(session, 'BREAK Select object (pick first break point):');
        if (!ent) break;
        const p2 = await askPoint(session, 'BREAK Specify second break point:', { basePoint: ent.point, queue });
        if (p2.point) {
          await executeNativeCommand(session, [makeStr('BREAK'), makeEname(ent.id), makeStr('F'), toLispPt(ent.point), toLispPt(p2.point)], false);
        }
        break;
      }

      case 'DIVIDE':
      case 'MEASURE': {
        const ent = await askEntity(session, `${cmd} Select object:`);
        if (!ent) break;
        const val = await askNumber(session, cmd === 'DIVIDE' ? 'DIVIDE Enter number of segments <4>:' : 'MEASURE Specify length of segment <10.0>:', {
          kind: cmd === 'DIVIDE' ? 'GETINT' : 'GETDIST',
          defaultVal: cmd === 'DIVIDE' ? 4 : 10,
          queue
        });
        if (val && val > 0) {
          await executeNativeCommand(session, [makeStr(cmd), makeEname(ent.id), cmd === 'DIVIDE' ? makeInt(Math.round(val)) : makeReal(val)], false);
        }
        break;
      }

      case 'MATCHPROP': {
        const src = await askEntity(session, 'MATCHPROP Select source object:');
        if (!src) break;
        const dst = await askSelection(session, 'MATCHPROP Select destination objects:');
        if (!dst.length) break;
        await executeNativeCommand(session, [makeStr('MATCHPROP'), makeEname(src.id), makePickset(dst), makeStr('')], false);
        break;
      }

      case 'CHPROP': {
        const ids = await askSelection(session, 'CHPROP Select objects:');
        if (!ids.length) break;
        const prop = await askString(session, 'CHPROP Enter property to change [Color/LAyer/LType] <LAyer>:', {
          kind: 'GETKWORD',
          keywords: 'Color LAyer LType',
          defaultVal: 'LAyer',
          queue
        });
        const val = await askString(session, `CHPROP Enter new ${prop} value:`, { defaultVal: prop === 'Color' ? '1' : '0', queue });
        await executeNativeCommand(session, [makeStr('CHPROP'), makePickset(ids), makeStr(''), makeStr(prop), makeStr(val), makeStr('')], false);
        break;
      }

      case 'ZOOM': {
        const opt = await askString(session, 'ZOOM [Extents/All/Window/Center] <Extents>:', {
          kind: 'GETKWORD',
          keywords: 'Extents All Window Center',
          defaultVal: 'Extents',
          queue
        });
        const u = opt.toUpperCase();
        if (u.startsWith('W')) {
          const p1 = await askPoint(session, 'ZOOM Specify first corner:', { queue });
          const p2 = p1.point ? await askPoint(session, 'ZOOM Specify opposite corner:', { basePoint: p1.point, kind: 'GETCORNER', queue }) : null;
          if (p1.point && p2?.point) {
            await executeNativeCommand(session, [makeStr('ZOOM'), makeStr('W'), toLispPt(p1.point), toLispPt(p2.point)], false);
          }
        } else if (u.startsWith('C')) {
          const cen = await askPoint(session, 'ZOOM Specify center point:', { queue });
          const ht = cen.point ? await askNumber(session, 'ZOOM Specify view height <60>:', { defaultVal: 60, queue }) : null;
          if (cen.point) {
            await executeNativeCommand(session, [makeStr('ZOOM'), makeStr('C'), toLispPt(cen.point), makeReal(ht || 60)], false);
          }
        } else {
          await executeNativeCommand(session, [makeStr('ZOOM'), makeStr(u.startsWith('A') ? 'A' : 'E')], false);
        }
        break;
      }

      case 'UCS': {
        const opt = await askString(session, 'UCS Specify origin or [World/Origin/Z] <World>:', {
          kind: 'GETKWORD',
          keywords: 'World Origin Z',
          defaultVal: 'World',
          queue
        });
        const u = opt.toUpperCase();
        if (u.startsWith('Z')) {
          const deg = await askNumber(session, 'UCS Specify rotation angle about Z axis (degrees) <30>:', { defaultVal: 30, queue });
          await executeNativeCommand(session, [makeStr('UCS'), makeStr('Z'), makeReal(deg || 0)], false);
        } else if (u.startsWith('O')) {
          const p = await askPoint(session, 'UCS Specify new origin point:', { queue });
          if (p.point) await executeNativeCommand(session, [makeStr('UCS'), makeStr('O'), toLispPt(p.point)], false);
        } else {
          await executeNativeCommand(session, [makeStr('UCS'), makeStr('W')], false);
        }
        break;
      }

      case 'LAYER':
      case '-LAYER': {
        const opt = await askString(session, '-LAYER Enter an option [Make/Set/New/Off/On/Freeze/Thaw/Lock/Unlock] <New>:', {
          kind: 'GETKWORD',
          keywords: 'Make Set New Off On Freeze Thaw Lock Unlock',
          defaultVal: 'New',
          queue
        });
        const name = await askString(session, `-LAYER Enter layer name for ${opt}:`, { defaultVal: 'C-NEW', queue });
        await executeNativeCommand(session, [makeStr('-LAYER'), makeStr(opt), makeStr(name), makeStr('')], false);
        break;
      }

      case 'UNDO': {
        await executeNativeCommand(session, [makeStr('UNDO'), makeStr('1')], false);
        session.print('\nLast command undone.\n');
        break;
      }

      case 'REDO': {
        await executeNativeCommand(session, [makeStr('REDO')], false);
        break;
      }

      case 'DIST': {
        const p1 = await askPoint(session, 'DIST Specify first point:', { queue });
        const p2 = p1.point ? await askPoint(session, 'DIST Specify second point:', { basePoint: p1.point, queue }) : null;
        if (p1.point && p2?.point) {
          await executeNativeCommand(session, [makeStr('DIST'), toLispPt(p1.point), toLispPt(p2.point)], false);
        }
        break;
      }

      case 'LIST': {
        const ids = await askSelection(session, 'LIST Select objects:');
        if (ids.length > 0) {
          await executeNativeCommand(session, [makeStr('LIST'), makePickset(ids), makeStr('')], false);
        }
        break;
      }

      case 'CAL': {
        const expr = queue.length > 0 ? queue.join(' ') : await askString(session, 'CAL >> Expression:', { queue });
        if (expr) await executeNativeCommand(session, [makeStr('CAL'), makeStr(expr)], false);
        break;
      }

      case 'AREA': {
        const ent = queue.length === 0 ? await askEntity(session, 'AREA Select object:') : null;
        if (ent) {
          await executeNativeCommand(session, [makeStr('AREA'), makeStr('_O'), makeEname(ent.id)], false);
        } else if (queue.length > 0) {
          const pts = [];
          while (queue.length > 0) {
            const p = parsePointToken(queue.shift(), pts[pts.length - 1] || null);
            if (p) pts.push(toLispPt(p));
          }
          if (pts.length >= 3) await executeNativeCommand(session, [makeStr('AREA'), ...pts, makeStr('')], false);
        }
        break;
      }

      case 'PLAN':
      case 'PURGE':
      case '-PURGE':
      case 'QSAVE':
      case 'SAVE':
      case 'REGEN':
      case 'REGENALL':
      case 'REDRAW':
      case 'MSPACE':
      case 'PSPACE':
      case 'TEXTTOFRONT':
      case 'HATCHTOBACK': {
        const extra = queue.map(tok => {
          const pt = parsePointToken(tok);
          return pt ? toLispPt(pt) : makeStr(tok);
        });
        await executeNativeCommand(session, [makeStr(cmd), ...extra], false);
        break;
      }

      default: {
        // Pass through to executeNativeCommand so unsupported commands (BEDIT, EXPORTLAYOUT, BOUNDARY, etc.)
        // raise their exact typed UnsupportedError rather than silent nil!
        const extra = queue.map(tok => {
          const pt = parsePointToken(tok);
          return pt ? toLispPt(pt) : makeStr(tok);
        });
        await executeNativeCommand(session, [makeStr(cmd), ...extra], false);
        break;
      }
    }
  } catch (err) {
    if (err instanceof CancelError) {
      status = 'CANCELLED';
      session.print('*Cancel*\n');
    } else if (err instanceof UnsupportedError) {
      status = 'UNSUPPORTED';
      error = { code: 'UNSUPPORTED', feature: err.feature, message: err.message };
    } else {
      status = 'ERROR';
      error = { code: err.code || 'CMD_ERROR', message: err.message || String(err), file: '<native-command>', line: 0 };
    }
  } finally {
    if (needsUndo && session.db.undoDepth > 0) {
      session.db.endUndoGroup();
    }
  }

  const afterSnap = session.db.takeSnapshot();
  const diff = DrawingDatabase.diffSnapshots(beforeSnap, afterSnap);

  return {
    command: cmd,
    status,
    error,
    handledErrors: [],
    steps: 1,
    durationMs: Date.now() - t0,
    undoDepth: session.db.undoDepth,
    output: session.transcript.slice(txStart),
    prompts: session.host?.promptLog || [],
    diff,
    nativeCommand: true
  };
}
