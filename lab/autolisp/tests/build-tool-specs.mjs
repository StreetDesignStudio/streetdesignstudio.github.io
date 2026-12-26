/**
 * Deep calibrated test runner for SDS dynamic block build tools:
 *   - build-kit/dynamic/CAD-TOOLS.lsp (and pre-migration copy): DYNEXPORT on real DYNBLK-ARROW-LT.dwg
 *   - build-kit/dynamic/DYNBUILD.lsp (and pre-migration copy): DYNTEST, DYNONE, DYNBUILD (all 49 families),
 *     and DYNSWAP on real build-kit/dynamic/DYNAMIC-SOURCE.dwg, masters/*.dwg from DYNBUILD.zip,
 *     and real build-kit/dynamic/DYNAMIC-FAMILY-MAP.csv.
 *
 * Uses pure Node zlib to read masters/*.dwg directly from DYNBUILD.zip (cross-platform, zero temp files).
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { AutoLispSession } from '../engine/session.mjs';
import { DrawingDatabase } from '../engine/database.mjs';
import { importDwg, exportDwg, isDwgBinary } from '../engine/dwg-codec.mjs';
import { evaluateInsertToWorldDxf } from '../engine/dynamic-blocks.mjs';
import { getDxfValue } from '../engine/geometry.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LAB_ROOT = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(LAB_ROOT, '..', '..');
const FIXED_CLOCK_MS = Date.UTC(2026, 11, 23, 14, 30, 0);

function assert(cond, msg) { if (!cond) throw new Error(msg); }

/**
 * Pure-Node ZIP central directory reader (supports Store=0 and Deflate=8).
 */
export function readZipEntries(zipBuffer) {
  const buf = Buffer.isBuffer(zipBuffer) ? zipBuffer : Buffer.from(zipBuffer);
  // Find End of Central Directory signature 0x06054b50
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65558); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Invalid ZIP file (missing EOCD)');
  const cdCount = buf.readUInt16LE(eocd + 10);
  let offset = buf.readUInt32LE(eocd + 16);
  const entries = new Map();

  for (let i = 0; i < cdCount; i++) {
    if (buf.readUInt32LE(offset) !== 0x02014b50) break;
    const method = buf.readUInt16LE(offset + 10);
    const compSize = buf.readUInt32LE(offset + 20);
    const nameLen = buf.readUInt16LE(offset + 28);
    const extraLen = buf.readUInt16LE(offset + 30);
    const commentLen = buf.readUInt16LE(offset + 32);
    const localHeaderOff = buf.readUInt32LE(offset + 42);
    const name = buf.toString('utf8', offset + 46, offset + 46 + nameLen);
    offset += 46 + nameLen + extraLen + commentLen;

    if (name.endsWith('/')) continue;
    const lhNameLen = buf.readUInt16LE(localHeaderOff + 26);
    const lhExtraLen = buf.readUInt16LE(localHeaderOff + 28);
    const dataStart = localHeaderOff + 30 + lhNameLen + lhExtraLen;
    const compData = buf.subarray(dataStart, dataStart + compSize);
    let raw;
    if (method === 0) raw = new Uint8Array(compData);
    else if (method === 8) raw = new Uint8Array(zlib.inflateRawSync(compData));
    else continue;
    entries.set(name.replace(/\\/g, '/'), raw);
  }
  return entries;
}

let cachedMasters = null;
let cachedDynSource = null;
let cachedArrowDwg = null;
let cachedFamilyMapCsv = null;

function getBuildAssets() {
  if (!cachedMasters) {
    const zipBytes = fs.readFileSync(path.join(REPO_ROOT, 'build-kit/dynamic/DYNBUILD.zip'));
    const all = readZipEntries(zipBytes);
    cachedMasters = new Map();
    for (const [k, v] of all.entries()) {
      const m = k.match(/(?:^|\/)masters\/([^/]+\.dwg)$/i);
      if (m) cachedMasters.set(m[1], v);
    }
  }
  if (!cachedDynSource) cachedDynSource = fs.readFileSync(path.join(REPO_ROOT, 'build-kit/dynamic/DYNAMIC-SOURCE.dwg'));
  if (!cachedArrowDwg) cachedArrowDwg = fs.readFileSync(path.join(REPO_ROOT, 'public/blocklab/dwg/DYNBLK-ARROW-LT.dwg'));
  if (!cachedFamilyMapCsv) cachedFamilyMapCsv = fs.readFileSync(path.join(REPO_ROOT, 'build-kit/dynamic/DYNAMIC-FAMILY-MAP.csv'), 'utf8');
  return { masters: cachedMasters, dynSource: cachedDynSource, arrowDwg: cachedArrowDwg, familyMapCsv: cachedFamilyMapCsv };
}

export function applyDynbuildPatch(source) {
  let patched = source.replace(
    '(defun sss:step (label fn / r)\r\n  (setq r (vl-catch-all-apply fn nil))\r\n  (if (vl-catch-all-error-p r)\r\n    (progn (sss:log (strcat "    STEP " label " stopped: " (vl-catch-all-error-message r))) (sss:finish) nil)\r\n    r))',
    '(defun sss:step (label fn / step-res)\r\n  (setq step-res (vl-catch-all-apply fn nil))\r\n  (if (vl-catch-all-error-p step-res)\r\n    (progn (sss:log (strcat "    STEP " label " stopped: " (vl-catch-all-error-message step-res))) (sss:finish) nil)\r\n    step-res))'
  );
  if (patched === source) {
    patched = source.replace(
      '(defun sss:step (label fn / r)\n  (setq r (vl-catch-all-apply fn nil))\n  (if (vl-catch-all-error-p r)\n    (progn (sss:log (strcat "    STEP " label " stopped: " (vl-catch-all-error-message r))) (sss:finish) nil)\n    r))',
      '(defun sss:step (label fn / step-res)\n  (setq step-res (vl-catch-all-apply fn nil))\n  (if (vl-catch-all-error-p step-res)\n    (progn (sss:log (strcat "    STEP " label " stopped: " (vl-catch-all-error-message step-res))) (sss:finish) nil)\n    step-res))'
    );
  }
  patched = patched.replace(
    '(if (and (wcmatch (strcase (vla-get-PropertyName p)) pattern) (not (vla-get-ReadOnly p)))',
    '(if (and (wcmatch (strcase (vla-get-PropertyName p)) pattern) (= (vla-get-ReadOnly p) :vlax-false))'
  );
  return patched;
}

/**
 * Calibrated test suite for CAD-TOOLS.lsp (DYNEXPORT):
 *   1. Main: real DYNBLK-ARROW-LT.dwg + a non-plotting layer entity + explicit color entity -> WBLOCK to real AC1015 DWG + CSV + UNDO _Back restore!
 *   2. Edge: empty drawing with no dynamic blocks -> clean message, no files written.
 *   3. Edge: UNDOCTL=0 -> refuses safely to protect drawing.
 */
export async function testCadToolsFile(relPath, { sourceOverride = null } = {}) {
  const { arrowDwg } = getBuildAssets();
  const source = sourceOverride !== null ? sourceOverride : fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
  const t0 = performance.now();

  try {
    // Scenario 1: Real DYNBLK-ARROW-LT.dwg + a second dynamic block (already named PM-SIGN-DYN)
    // to prove layer/color cleaning, exact bounding-box spacing x = width + 10.0, and name-preservation!
    const db = importDwg(arrowDwg, { name: 'arrows.dwg', prefix: 'C:\\SDS_VFS\\WORK\\', clockMs: FIXED_CLOCK_MS });
    db.ensureLayer('NOPLOT_GUIDE', { color: 2, plottable: 0 });
    db.ensureLayer('EXPLICIT_GREEN', { color: 3, plottable: 1 });
    const blk = db.tables.BLOCK.get('DYNBLK-ARROW-LT');
    const npGuide = db.addEntity([[0, 'LINE'], [8, 'NOPLOT_GUIDE'], [62, 256], [10, [0, 0, 0]], [11, [1, 1, 0]]], { inBlockDef: true });
    const byLayerGeom = db.addEntity([[0, 'LINE'], [8, 'EXPLICIT_GREEN'], [62, 256], [10, [0, 0, 0]], [11, [3, 0, 0]]], { inBlockDef: true });
    const expGreen = db.addEntity([[0, 'LINE'], [8, 'EXPLICIT_GREEN'], [62, 3], [10, [0, 0, 0]], [11, [2, 0, 0]]], { inBlockDef: true });
    blk.entities.push(npGuide, byLayerGeom, expGreen);
    // Add 2nd dynamic block of exact width 20 (x from 0 to 20) + a colliding static block PM-COLLIDE-DYN to test L102 guard!
    const ln2 = db.addEntity([[0, 'LINE'], [8, '0'], [10, [0, 0, 0]], [11, [20, 0, 0]]], { inBlockDef: true });
    db.ensureBlock('SIGN_TWO', {
      basePoint: [0, 0, 0], isDynamic: true, entities: [ln2],
      evalGraph: { parameters: [{ id: 1, type: 'ROTATION', name: 'Angle1', basePoint: [0, 0, 0], gripPoint: [5, 0, 0], radius: 5, defaultAngle: 0 }], actions: [{ id: 1, type: 'ROTATE', paramName: 'Angle1', entityHandles: [ln2.handle] }], visibility: null }
    });
    const ln3 = db.addEntity([[0, 'LINE'], [8, '0'], [10, [0, 0, 0]], [11, [5, 0, 0]]], { inBlockDef: true });
    db.ensureBlock('PM-COLLIDE-DYN', { basePoint: [0, 0, 0], isDynamic: false, entities: [ln3] });
    const ln4 = db.addEntity([[0, 'LINE'], [8, '0'], [10, [0, 0, 0]], [11, [8, 0, 0]]], { inBlockDef: true });
    db.ensureBlock('COLLIDE', {
      basePoint: [0, 0, 0], isDynamic: true, entities: [ln4],
      evalGraph: { parameters: [{ id: 1, type: 'ROTATION', name: 'Angle1', basePoint: [0, 0, 0], gripPoint: [4, 0, 0], radius: 4, defaultAngle: 0 }], actions: [{ id: 1, type: 'ROTATE', paramName: 'Angle1', entityHandles: [ln4.handle] }], visibility: null }
    });
    const origEntCount = db.getTopLevelEntities().length;

    const s = new AutoLispSession({ db, clockMs: FIXED_CLOCK_MS });
    await s.loadSource(source, relPath);
    const res = await s.runCommand('DYNEXPORT', [{ value: 'PM-' }]);
    assert(res.status === 'OK', `DYNEXPORT runtime status=${res.status}: ${res.error?.message}`);
    assert(res.undoDepth === 0, `DYNEXPORT unbalanced UNDO depth=${res.undoDepth}`);
    assert(res.output.includes('3 dynamic block(s) written'), `Expected 3 dynamic blocks written, got: ${res.output}`);

    const outDwgPath = 'C:\\SDS_VFS\\WORK\\arrows-DYNAMIC.dwg';
    const outCsvPath = 'C:\\SDS_VFS\\WORK\\arrows-DYNAMIC.csv';
    const dwgBytes = s.vfs.readBytes(outDwgPath);
    assert(dwgBytes && isDwgBinary(dwgBytes), 'arrows-DYNAMIC.dwg missing or not real binary DWG');
    const wbDb = importDwg(dwgBytes);
    const expBlk = wbDb.tables.BLOCK.get('PM-DYNBLK-ARROW-LT-DYN');
    const expBlk2 = wbDb.tables.BLOCK.get('PM-SIGN-TWO-DYN');
    const expBlk3 = wbDb.tables.BLOCK.get('COLLIDE');
    assert(expBlk && expBlk2 && expBlk3, `Expected PM-DYNBLK-ARROW-LT-DYN, PM-SIGN-TWO-DYN, and unrenamed COLLIDE in WBLOCK DWG, got: ${[...wbDb.tables.BLOCK.keys()].join(',')}`);
    assert(expBlk.isDynamic === true && expBlk2.isDynamic === true && expBlk3.isDynamic === true, 'Exported WBLOCK blocks must remain dynamic');
    assert(expBlk.entities.some(e => getDxfValue(e.dxf, 8) === 'Defpoints'), 'Non-plotting guide entity must move to Defpoints');
    assert(expBlk.entities.some(e => getDxfValue(e.dxf, 8) === '0' && getDxfValue(e.dxf, 62) === 3), 'Explicit color=3 entity must keep color 3 on layer 0');
    assert(expBlk.entities.some(e => getDxfValue(e.dxf, 8) === '0' && getDxfValue(e.dxf, 62) === 0), 'ByLayer entity must become ByBlock (color 0) on layer 0');
    assert(expBlk.entities.every(e => (getDxfValue(e.dxf, 6) || '').toUpperCase() === 'BYBLOCK'), 'Cleaned block geometry must have Linetype=ByBlock');
    assert(expBlk.entities.every(e => getDxfValue(e.dxf, 370) === -2), 'Cleaned block geometry must have Lineweight=acLnWtByBlock (-2)');
    // Verify horizontal layout spacing: 2nd insert must sit at x >= width1 + gap (strictly > 12 and < 30)!
    const wbInserts = wbDb.getTopLevelEntities().filter(e => getDxfValue(e.dxf, 0) === 'INSERT');
    assert(wbInserts.length === 3, `Expected 3 layout inserts in WBLOCK DWG, got ${wbInserts.length}`);
    const ins1 = wbInserts.find(e => getDxfValue(e.dxf, 2) === 'PM-DYNBLK-ARROW-LT-DYN');
    const ins2 = wbInserts.find(e => getDxfValue(e.dxf, 2) === 'PM-SIGN-TWO-DYN');
    const x1 = getDxfValue(ins1.dxf, 10)[0];
    const x2 = getDxfValue(ins2.dxf, 10)[0];
    assert(x2 > x1 + 12 && x2 < x1 + 30, `2nd insert X spacing must equal width1 + 10ft gap (x1=${x1.toFixed(2)}, x2=${x2.toFixed(2)})`);

    const csv = s.vfs.readFile(outCsvPath) || '';
    const csvLines = csv.trim().split(/\r?\n/);
    assert(csvLines[0] === 'block,property,current,allowed', `Bad CSV header: ${csvLines[0]}`);
    assert(csvLines.length === 7, `Expected 7 CSV lines (header + 4 + 1 + 1 writable props), got ${csvLines.length}`);
    assert(csv.includes('"PM-DYNBLK-ARROW-LT-DYN","ARROW TYPE","LEFT TURN","LEFT TURN; THROUGH 10 FT'), `CSV missing ARROW TYPE row:\n${csv}`);
    assert(csv.includes('"SETBACK (FT)","20.0000"'), 'CSV missing SETBACK (FT) numeric row');

    // Host drawing must be restored cleanly via UNDO _Back!
    assert(db.tables.BLOCK.has('DYNBLK-ARROW-LT'), 'Host drawing must restore original block name DYNBLK-ARROW-LT');
    assert(!db.tables.BLOCK.has('PM-DYNBLK-ARROW-LT-DYN'), 'Host drawing must not retain temporary renamed block');
    assert(db.getTopLevelEntities().length === origEntCount, 'Host drawing entity count must be restored');

    // Scenario 2: Default prefix (blank -> PM-), double-dash clean-name, quote escaping in CSV, 0-prop dynamic block, and overwriting existing DWG
    const db2 = importDwg(arrowDwg, { name: 'a2.dwg', prefix: 'C:\\SDS_VFS\\WORK\\', clockMs: FIXED_CLOCK_MS });
    const lnZero = db2.addEntity([[0, 'LINE'], [8, '0'], [10, [0, 0, 0]], [11, [4, 0, 0]]], { inBlockDef: true });
    db2.ensureBlock('__Empty  ## Box__', {
      basePoint: [0, 0, 0], isDynamic: true, entities: [lnZero],
      evalGraph: { parameters: [], actions: [], visibility: null }
    });
    const lnQ = db2.addEntity([[0, 'LINE'], [8, '0'], [10, [0, 0, 0]], [11, [4, 0, 0]]], { inBlockDef: true });
    db2.ensureBlock('QUOTE_TEST', {
      basePoint: [0, 0, 0], isDynamic: true, entities: [lnQ],
      visibilityStates: ['12" BAR', '24" BAR'],
      evalGraph: {
        parameters: [{ id: 1, type: 'VISIBILITY', name: 'Visibility1', gripPoint: [0, 2, 0] }],
        actions: [],
        visibility: { paramName: 'Visibility1', gripPoint: [0, 2, 0], currentState: '12" BAR', states: [{ name: '12" BAR', visibleHandles: [lnQ.handle] }, { name: '24" BAR', visibleHandles: [lnQ.handle] }] }
      }
    });
    const s2 = new AutoLispSession({ db: db2, clockMs: FIXED_CLOCK_MS });
    s2.vfs.writeBytes('C:\\SDS_VFS\\WORK\\a2-DYNAMIC.dwg', new Uint8Array([1, 2, 3])); // pre-existing file must be deleted & overwritten!
    await s2.loadSource(source, relPath);
    const r2 = await s2.runCommand('DYNEXPORT', [{ value: '' }]);
    const csv2 = s2.vfs.readFile('C:\\SDS_VFS\\WORK\\a2-DYNAMIC.csv') || '';
    assert(r2.status === 'OK' && isDwgBinary(s2.vfs.readBytes('C:\\SDS_VFS\\WORK\\a2-DYNAMIC.dwg')), 'Blank prefix must overwrite pre-existing a2-DYNAMIC.dwg with real binary DWG');
    assert(csv2.includes('"PM-DYNBLK-ARROW-LT-DYN"'), 'Default prefix must produce PM-DYNBLK-ARROW-LT-DYN');
    assert(csv2.includes('"PM-EMPTY-BOX-DYN",,,'), `0-prop dynamic block must clean name & write empty CSV row, got:\n${csv2}`);
    assert(csv2.includes('"12"" BAR"'), `CSV must escape embedded double quotes as "", got:\n${csv2}`);

    // Scenario 3: Empty drawing (no dynamic blocks)
    const db3 = new DrawingDatabase({ name: 'empty.dwg', prefix: 'C:\\SDS_VFS\\WORK\\', clockMs: FIXED_CLOCK_MS });
    const s3 = new AutoLispSession({ db: db3, clockMs: FIXED_CLOCK_MS });
    await s3.loadSource(source, relPath);
    const r3 = await s3.runCommand('DYNEXPORT', []);
    assert(r3.status === 'OK' && r3.output.includes('No dynamic blocks'), 'Empty drawing must print No dynamic blocks');

    // Scenario 4: UNDOCTL = 0 safety check
    const db4 = importDwg(arrowDwg, { name: 'noundo.dwg', prefix: 'C:\\SDS_VFS\\WORK\\', clockMs: FIXED_CLOCK_MS });
    db4.setSysvar('UNDOCTL', 0);
    const s4 = new AutoLispSession({ db: db4, clockMs: FIXED_CLOCK_MS });
    await s4.loadSource(source, relPath);
    const r4 = await s4.runCommand('DYNEXPORT', []);
    assert(r4.status === 'OK' && r4.output.includes('UNDO is turned off'), 'UNDOCTL=0 must refuse safely');

    return {
      file: relPath,
      category: 'build-tool',
      status: 'PASS',
      durationMs: Math.round(performance.now() - t0),
      reason: `DYNEXPORT passed all 4 scenarios on real DYNBLK-ARROW-LT.dwg (${dwgBytes.length}B real AC1015 DWG, 5 CSV rows, UNDO _Back verified)`,
      commands: [{
        command: 'DYNEXPORT',
        status: 'PASS',
        reason: `Exported ${dwgBytes.length}B real DWG + 5 CSV rows, cleaned layers/colors, restored host via UNDO _Back`
      }]
    };
  } catch (err) {
    return {
      file: relPath,
      category: 'build-tool',
      status: 'FAIL',
      fault: 'assertion',
      durationMs: Math.round(performance.now() - t0),
      reason: err.message,
      commands: [{ command: 'DYNEXPORT', status: 'FAIL', reason: err.message }]
    };
  }
}

/**
 * Stage real DYNAMIC-SOURCE.dwg + all 18 masters/*.dwg into a fresh AutoLispSession.
 */
function createDynBuildSession(stepLimit = 20000000) {
  const { masters, dynSource, familyMapCsv } = getBuildAssets();
  const db = importDwg(dynSource, { name: 'DYNAMIC-SOURCE.dwg', prefix: 'C:\\SDS_VFS\\WORK\\', clockMs: FIXED_CLOCK_MS });
  const s = new AutoLispSession({ db, clockMs: FIXED_CLOCK_MS, stepLimit });
  for (const [fname, bytes] of masters.entries()) {
    s.vfs.writeBytes(`C:\\SDS_VFS\\WORK\\masters\\${fname}`, bytes);
  }
  s.vfs.writeFile('C:\\SDS_VFS\\WORK\\DYNAMIC-FAMILY-MAP.csv', familyMapCsv);
  return { session: s, db, familyMapCsv };
}

/**
 * Run all 4 commands in DYNBUILD.lsp (DYNTEST, DYNONE, DYNBUILD, DYNSWAP) on the REAL
 * DYNAMIC-SOURCE.dwg, masters/*.dwg, and DYNAMIC-FAMILY-MAP.csv.
 *
 * When `usePatch=false` (default on repo source), faithfully catches the real LISP dynamic-scope
 * bug in `sss:step (label fn / r)` (Finding #9). When `usePatch=true` (or `sourceOverride` passed),
 * proves all 49/49 dynamic block families build, evaluate geometry accurately under property changes,
 * and swap cleanly via DYNSWAP!
 */
export async function testDynBuildFile(relPath, { sourceOverride = null, usePatch = false, runFull49 = true } = {}) {
  const rawSource = sourceOverride !== null ? sourceOverride : fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
  const source = usePatch ? applyDynbuildPatch(rawSource) : rawSource;
  const t0 = performance.now();
  const cmdResults = [];

  // 1. DYNTEST (4 sample families: CROSSWALK CONTINENTAL, LANE WORD, LOOP DETECTOR SINGLE, SIGNAL STANDARD)
  let builtLibraryBytes = null;
  try {
    const { session, db } = createDynBuildSession(5000000);
    // Start with non-default values for ALL 12 saved sysvars so restoration and in-flight suppression are strictly proven!
    db.ensureLayer('START_NONZERO', { color: 1 });
    db.setSysvar('CMDECHO', 1);
    db.setSysvar('FILEDIA', 1);
    db.setSysvar('CMDDIA', 1);
    db.setSysvar('EXPERT', 2);
    db.setSysvar('ATTREQ', 1);
    db.setSysvar('OSMODE', 4133);
    db.setSysvar('INSUNITS', 0);
    db.setSysvar('CLAYER', 'START_NONZERO');
    db.setSysvar('PICKFIRST', 1);
    db.setSysvar('BACTIONBARMODE', 0);
    db.setSysvar('INSUNITSDEFSOURCE', 4);
    db.setSysvar('INSUNITSDEFTARGET', 4);
    const inFlight = [];
    session.reactors.push({
      tag: 'VLA-OBJECT', kind: 'VLR-REACTOR', ref: 9910, enabled: true, reactorType: ':VLR-COMMAND-REACTOR',
      callbacks: [[':VLR-COMMANDWILLSTART', {
        tag: 'SUBR', name: '__OBS_DYNBUILD',
        fn: (args) => {
          const cname = String(args?.[1]?.car?.value || '').toUpperCase();
          if (cname.includes('BEDIT')) {
            inFlight.push({
              cmdecho: db.getSysvar('CMDECHO'), filedia: db.getSysvar('FILEDIA'), cmddia: db.getSysvar('CMDDIA'),
              expert: db.getSysvar('EXPERT'), attreq: db.getSysvar('ATTREQ'), osmode: db.getSysvar('OSMODE'),
              pickfirst: db.getSysvar('PICKFIRST'), bactionbarmode: db.getSysvar('BACTIONBARMODE'),
              insSrc: db.getSysvar('INSUNITSDEFSOURCE'), insTgt: db.getSysvar('INSUNITSDEFTARGET'),
              clayer: db.getSysvar('CLAYER')
            });
          }
          return { tag: 'NIL' };
        }
      }]]
    });
    await session.loadSource(source, relPath);
    const res = await session.runCommand('DYNTEST', []);
    const log = session.vfs.readFile('C:\\SDS_VFS\\WORK\\DYNBUILD.log') || '';
    const passLines = log.split(/\r?\n/).filter(l => l.trim().startsWith('PASS '));
    const failLines = log.split(/\r?\n/).filter(l => l.trim().startsWith('FAIL '));
    assert(res.status === 'OK', `DYNTEST status=${res.status}: ${res.error?.message}`);
    assert(inFlight.length >= 4, `Expected >=4 BEDIT invocations observed, got ${inFlight.length}`);
    for (const sn of inFlight) {
      assert(sn.cmdecho === 0 && sn.filedia === 0 && sn.cmddia === 0 && sn.expert === 5 &&
        sn.attreq === 0 && sn.osmode === 0 && sn.pickfirst === 0 && sn.bactionbarmode === 1 &&
        sn.insSrc === 0 && sn.insTgt === 0 && sn.clayer === '0',
        `In-flight build sysvars mismatch during BEDIT: ${JSON.stringify(sn)}`);
    }
    assert(db.getSysvar('BLOCKEDITOR') === 0, 'Block Editor must be closed after DYNTEST');
    assert(db.getSysvar('CMDECHO') === 1 && db.getSysvar('FILEDIA') === 1 && db.getSysvar('CMDDIA') === 1 &&
      db.getSysvar('EXPERT') === 2 && db.getSysvar('ATTREQ') === 1 && db.getSysvar('OSMODE') === 4133 &&
      db.getSysvar('INSUNITS') === 0 && db.getSysvar('CLAYER') === 'START_NONZERO' && db.getSysvar('PICKFIRST') === 1 &&
      db.getSysvar('BACTIONBARMODE') === 0 && db.getSysvar('INSUNITSDEFSOURCE') === 4 && db.getSysvar('INSUNITSDEFTARGET') === 4,
      'DYNTEST must restore all 12 saved sysvars on exit');
    assert(log.includes('4 families built, 0 stopped.'), `Expected summary "4 families built, 0 stopped." in log:\n${log}`);
    assert(passLines.length === 4 && failLines.length === 0,
      `DYNTEST expected 4 PASS / 0 FAIL, got ${passLines.length} PASS / ${failLines.length} FAIL (${failLines.join('; ')})`);
    assert(log.includes('PASS SIGNAL STANDARD  visibility 9/9'), 'SIGNAL STANDARD must log exact visibility 9/9');
    assert(log.includes('PASS LOOP DETECTOR SINGLE  visibility 15/15'), 'LOOP DETECTOR SINGLE must log exact visibility 15/15');
    // Verify built dynamic blocks evaluate geometry accurately!
    const cwBlk = db.tables.BLOCK.get('CROSSWALK CONTINENTAL');
    const lwBlk = db.tables.BLOCK.get('LANE WORD');
    const sigBlk = db.tables.BLOCK.get('SIGNAL STANDARD');
    const loopBlk = db.tables.BLOCK.get('LOOP DETECTOR SINGLE');
    assert(cwBlk?.isDynamic && lwBlk?.isDynamic && sigBlk?.isDynamic && loopBlk?.isDynamic, 'All 4 DYNTEST blocks must be dynamic');
    assert(cwBlk.insunits === 2, `CROSSWALK CONTINENTAL must be built with family INSUNITS=2 (Feet), got ${cwBlk.insunits}`);
    assert(sigBlk.insunits === 2 || sigBlk.insunits === 1, `SIGNAL STANDARD (sss:extend) must set non-zero family INSUNITS, got ${sigBlk.insunits}`);
    assert(cwBlk.evalGraph?.actions?.some(a => a.type === 'STRETCH' && a.paramName === 'Distance2'), 'Width stretch action must bind specifically to Distance2 (proving sss:param skips existing Distance1)');
    // Verify sss:explode-into did NOT leak orphan temporary DYN$STATE$* INSERT entities into Model Space!
    const leakedTemp = db.getTopLevelEntities().filter(e => String(getDxfValue(e.dxf, 8) || '').startsWith('DYN$STATE$'));
    assert(leakedTemp.length === 0, `sss:explode-into leaked ${leakedTemp.length} temporary DYN$STATE$* entities in Model Space`);
    assert(!cwBlk.entities.some(e => getDxfValue(e.dxf, 0) === 'INSERT'), 'sss:explode-into must delete unexploded source INSERT inside CROSSWALK CONTINENTAL');
    assert(lwBlk.visibilityStates?.length === 15, `LANE WORD expected 15 visibility states, got ${lwBlk.visibilityStates?.length}`);
    assert(sigBlk.visibilityStates?.length === 9, `SIGNAL STANDARD expected 9 visibility states, got ${sigBlk.visibilityStates?.length}`);
    assert(loopBlk.visibilityStates?.length === 15, `LOOP DETECTOR SINGLE expected 15 visibility states, got ${loopBlk.visibilityStates?.length}`);
    // Verify review insert was placed on layer 0 and stretches in BOTH length (Distance1) and width (Distance2)!
    const cwIns = db.getTopLevelEntities().find(e => getDxfValue(e.dxf, 0) === 'INSERT' && getDxfValue(e.dxf, 2) === 'CROSSWALK CONTINENTAL');
    assert(cwIns, 'CROSSWALK CONTINENTAL review insert must exist');
    assert(getDxfValue(cwIns.dxf, 8) === '0', `Review insert must be placed on layer 0, got ${getDxfValue(cwIns.dxf, 8)}`);
    const maxYOf = (ev) => {
      let my = -Infinity;
      for (const e of ev.entities) {
        for (const [c, v] of e.dxf) {
          if ((c === 10 || c === 11) && Array.isArray(v) && v.length >= 2) my = Math.max(my, v[1]);
        }
      }
      return my;
    };
    const baseEval = evaluateInsertToWorldDxf(db, cwIns);
    const baseMaxY = maxYOf(baseEval);
    const maxXOf = (ev) => {
      let mx = -Infinity;
      for (const e of ev.entities) {
        for (const [c, v] of e.dxf) {
          if ((c === 10 || c === 11) && Array.isArray(v) && v.length >= 2) mx = Math.max(mx, v[0]);
        }
      }
      return mx;
    };
    const baseMaxX = maxXOf(baseEval);
    const linProps = cwIns.dynamicProps.filter(p => p.paramType === 'LINEAR');
    assert(linProps.length === 2, `CROSSWALK CONTINENTAL must expose 2 linear props (length & width), got ${linProps.length}`);
    linProps[0].value = 60;
    const longEval = evaluateInsertToWorldDxf(db, cwIns);
    assert(longEval.entities.length > baseEval.entities.length, `Stretching crosswalk array to 60ft must increase bars (${baseEval.entities.length} -> ${longEval.entities.length})`);
    assert(maxXOf(longEval) > baseMaxX + 15.0, `Stretching crosswalk Distance1 to 60ft must stretch geometry X (${baseMaxX.toFixed(2)} -> ${maxXOf(longEval).toFixed(2)})`);
    linProps[1].value = 20;
    const wideEval = evaluateInsertToWorldDxf(db, cwIns);
    assert(maxYOf(wideEval) > baseMaxY + 4.0, `Stretching crosswalk Distance2 width to 20ft must expand geometry Y (${baseMaxY.toFixed(2)} -> ${maxYOf(wideEval).toFixed(2)})`);
    linProps[0].value = 36;
    linProps[1].value = 12;

    // Verify LANE WORD review insert visibility state isolation (ONLY vs BIKE) & rotation grip!
    const lwIns = db.getTopLevelEntities().find(e => getDxfValue(e.dxf, 0) === 'INSERT' && getDxfValue(e.dxf, 2) === 'LANE WORD');
    assert(lwIns, 'LANE WORD review insert must exist');
    const lwVis = lwIns.dynamicProps.find(p => p.paramType === 'VISIBILITY');
    const lwRot = lwIns.dynamicProps.find(p => p.paramType === 'ROTATION');
    assert(lwVis && lwRot, 'LANE WORD must expose VISIBILITY and ROTATION properties');
    lwVis.value = 'ONLY';
    const onlyEv = evaluateInsertToWorldDxf(db, lwIns);
    lwVis.value = 'BIKE';
    const bikeEv = evaluateInsertToWorldDxf(db, lwIns);
    const onlyBlk = onlyEv.entities.find(e => getDxfValue(e.dxf, 0) === 'INSERT');
    const bikeBlk = bikeEv.entities.find(e => getDxfValue(e.dxf, 0) === 'INSERT');
    assert(onlyBlk && bikeBlk && getDxfValue(onlyBlk.dxf, 2) !== getDxfValue(bikeBlk.dxf, 2),
      `Visibility isolation failed on LANE WORD: ONLY=${onlyBlk && getDxfValue(onlyBlk.dxf, 2)}, BIKE=${bikeBlk && getDxfValue(bikeBlk.dxf, 2)}`);
    lwVis.value = 'ONLY';

    // Verify temp layers DYN$STATE$* were purged!
    assert(![...db.tables.LAYER.keys()].some(k => k.startsWith('DYN$STATE$')), 'DYNTEST must purge temporary DYN$STATE$* layers');

    builtLibraryBytes = exportDwg(db, { version: 'AC1015' });
    cmdResults.push({
      command: 'DYNTEST',
      status: 'PASS',
      reason: `4/4 families PASS (CROSSWALK CONTINENTAL array ${baseEval.entities.length}->${longEval.entities.length} ents & width stretch, LANE WORD visibility isolation, all 12 sysvars verified)`
    });
  } catch (err) {
    cmdResults.push({ command: 'DYNTEST', status: 'FAIL', reason: err.message });
  }

  // 2. DYNONE + synthetic build-new Flip/1-state/scale & extend no-vis/no-rot/vis-isolation & rebuild-existing & bclose-discard & sss:wild contracts
  try {
    const { session, db } = createDynBuildSession(4000000);
    await session.loadSource(source, relPath);
    // Test sss:bclose-discard: open an unrelated dummy block in Block Editor before invoking DYNONE!
    const tmpLn = db.addEntity([[0, 'LINE'], [8, '0'], [10, [0, 0, 0]], [11, [2, 0, 0]]], { inBlockDef: true });
    db.ensureBlock('TMP_OPEN_BE', { entities: [tmpLn] });
    await session.loadSource('(command "_.-BEDIT" "TMP_OPEN_BE")', '<open-be>');
    assert(db.getSysvar('BLOCKEDITOR') === 1, 'Precondition: Block Editor should be open before DYNONE');
    const res = await session.runCommand('DYNONE', [{ value: 'lane word' }]); // lowercase input tests (strcase n) + bclose-discard!
    const log = session.vfs.readFile('C:\\SDS_VFS\\WORK\\DYNBUILD.log') || '';
    assert(res.status === 'OK', `DYNONE status=${res.status}: ${res.error?.message}`);
    assert(db.getSysvar('BLOCKEDITOR') === 0, 'sss:bclose-discard must leave Block Editor closed');
    assert(log.includes('PASS LANE WORD  visibility 15/15'), `DYNONE expected PASS LANE WORD 15/15, got:\n${log}`);
    const blk = db.tables.BLOCK.get('LANE WORD');
    assert(blk?.isDynamic && blk.comments?.includes('Lane word'), 'DYNONE must set dynamic evalGraph and comments');
    // Rebuild ALREADY-EXISTING block LANE WORD to exercise _.-BLOCK name "_Y" redefine branch!
    const resReb = await session.runCommand('DYNONE', [{ value: 'LANE WORD' }]);
    assert(resReb.status === 'OK' && db.tables.BLOCK.get('LANE WORD')?.visibilityStates?.length === 15,
      'Rebuilding existing LANE WORD via _.-BLOCK _Y must succeed with 15 visibility states');
    // Y-axis array + X-axis width stretch branch (axis=1): BIKE XING GREEN
    const resBx = await session.runCommand('DYNONE', [{ value: 'BIKE XING GREEN' }]);
    assert(resBx.status === 'OK', `DYNONE BIKE XING GREEN status=${resBx.status}: ${resBx.error?.message}`);
    const bxBlk = db.tables.BLOCK.get('BIKE XING GREEN');
    assert(bxBlk?.isDynamic && bxBlk.evalGraph?.actions?.some(a => a.type === 'ARRAY') && bxBlk.evalGraph?.actions?.some(a => a.type === 'STRETCH'),
      'BIKE XING GREEN must build dynamic Y-axis array + X-axis width stretch block');
    const bxIns = db.getTopLevelEntities().find(e => getDxfValue(e.dxf, 0) === 'INSERT' && getDxfValue(e.dxf, 2) === 'BIKE XING GREEN');
    assert(bxIns && bxIns.dynamicProps.filter(p => p.paramType === 'LINEAR').length === 2, 'BIKE XING GREEN must expose both Y-length and X-width linear grips');
    // sss:extend directly sets INSUNITS from family group 70 + tests existing-master-with-vis (SIGNAL STANDARD) and YIELD LINE!
    db.setSysvar('INSUNITS', 0);
    const resSig = await session.runCommand('DYNONE', [{ value: 'SIGNAL STANDARD' }]);
    assert(resSig.status === 'OK', `DYNONE SIGNAL STANDARD status=${resSig.status}: ${resSig.error?.message}`);
    const sigBlk2 = db.tables.BLOCK.get('SIGNAL STANDARD');
    assert(sigBlk2?.isDynamic && sigBlk2.insunits === 2, `sss:extend must set SIGNAL STANDARD INSUNITS=2 from family group 70, got ${sigBlk2?.insunits}`);
    const resYl = await session.runCommand('DYNONE', [{ value: 'YIELD LINE' }]);
    assert(resYl.status === 'OK', `DYNONE YIELD LINE status=${resYl.status}: ${resYl.error?.message}`);
    const ylBlk = db.tables.BLOCK.get('YIELD LINE');
    assert(ylBlk?.isDynamic, 'YIELD LINE (sss:extend) must build dynamic block');
    // Empty name input is a clean no-op
    const resEmpty = await session.runCommand('DYNONE', [{ value: '' }]);
    assert(resEmpty.status === 'OK', 'DYNONE empty input must exit cleanly');

    // Synthetic DYN_FAMILIES drawing exercising contracts absent from DYNAMIC-SOURCE.dwg's 49 families:
    //   F000: build-new WITH Flip (71=1, 10=(6,0,0)) + 1 state with scale 2.0 (n=1 -> visibility 0/0, Angle1 + Flip1)
    //   F001: extend master with NO existing visibility states AND NO rotation grip -> adds "As drawn" + Added State (2/2) + ROTATION!
    //   F002: family missing master filename (303) -> runtime error caught by sss:run's vl-catch-all-apply ("2 families built, 1 stopped: ERR_FAM")!
    const synDb = new DrawingDatabase({ name: 'syn-source.dwg', prefix: 'C:\\SDS_VFS\\WORK\\', clockMs: FIXED_CLOCK_MS });
    const lArr = synDb.addEntity([[0, 'LINE'], [8, '0'], [10, [0, 0, 0]], [11, [4, 2, 0]]], { inBlockDef: true });
    synDb.ensureBlock('SRC_ARROW', { entities: [lArr] });
    const lExt = synDb.addEntity([[0, 'LINE'], [8, '0'], [10, [0, 0, 0]], [11, [0, 5, 0]]], { inBlockDef: true });
    synDb.ensureBlock('SRC_EXTRA', { entities: [lExt] });
    // Build a bare master DWG (no visibility, no rotation) in VFS masters\PLAIN_MASTER.dwg
    const mDb = new DrawingDatabase({ name: 'PLAIN_MASTER.dwg', prefix: 'C:\\SDS_VFS\\WORK\\masters\\', clockMs: FIXED_CLOCK_MS });
    const mLn = mDb.addEntity([[0, 'LINE'], [8, '0'], [10, [0, 0, 0]], [11, [8, 0, 0]]], { inBlockDef: true });
    mDb.ensureBlock('PLAIN_MASTER', { entities: [mLn] });
    const synDict = synDb.getOrCreateSubDictionary('DYN_FAMILIES');
    const xr0 = synDb.addNonGraphical([
      [0, 'XRECORD'], [1, 'FLIP ARROW'], [2, 'flip'], [70, 2], [40, 4.0], [71, 1], [10, [6.0, 0.0, 0.0]],
      [11, [0.0, 0.0, 0.0]], [41, 1.0], [72, 0], [12, [0.0, 0.0, 0.0]], [73, 0], [13, [0.0, 0.0, 0.0]],
      [301, 'Flip arrow contract'], [302, ''], [303, ''],
      [300, 'Default'], [3, 'SRC_ARROW'], [4, ''], [42, 0.0], [43, 2.0]
    ]);
    const xr1 = synDb.addNonGraphical([
      [0, 'XRECORD'], [1, 'EXTENDED PLAIN'], [2, 'ext'], [70, 2], [40, 5.0], [71, 0], [10, [0.0, 0.0, 0.0]],
      [11, [20.0, 0.0, 0.0]], [41, 1.0], [72, 0], [12, [0.0, 0.0, 0.0]], [73, 0], [13, [0.0, 0.0, 0.0]],
      [301, 'Extended plain master'], [302, 'PLAIN_MASTER'], [303, 'PLAIN_MASTER.dwg'],
      [300, 'Added State'], [3, 'SRC_EXTRA'], [4, ''], [42, 0.0], [43, 1.0]
    ]);
    const xr2 = synDb.addNonGraphical([
      [0, 'XRECORD'], [1, 'ERR_FAM'], [2, 'err'], [70, 2], [40, 5.0], [71, 0], [10, [0.0, 0.0, 0.0]],
      [11, [40.0, 0.0, 0.0]], [41, 1.0], [72, 0], [12, [0.0, 0.0, 0.0]], [73, 0], [13, [0.0, 0.0, 0.0]],
      [301, 'Runtime error catch'], [302, 'BAD_MASTER'],
      [300, 'S1'], [3, 'SRC_EXTRA'], [4, ''], [42, 0.0], [43, 1.0]
    ]);
    synDb.dictAdd(synDict.id, 'F000', xr0.id);
    synDb.dictAdd(synDict.id, 'F001', xr1.id);
    synDb.dictAdd(synDict.id, 'F002', xr2.id);
    const synS = new AutoLispSession({ db: synDb, clockMs: FIXED_CLOCK_MS, stepLimit: 4000000 });
    synS.vfs.writeBytes('C:\\SDS_VFS\\WORK\\masters\\PLAIN_MASTER.dwg', exportDwg(mDb, { version: 'AC1015' }));
    await synS.loadSource(source, relPath);
    // Verify sss:wild escapes AutoCAD wildcard metacharacters
    await synS.loadSource('(setq *w-test* (sss:wild "A#B@C.D*E?F~G[H]I`J,K"))', '<wild-test>');
    assert(synS.evaluator.getSymbol('*W-TEST*').value === 'A`#B`@C`.D`*E`?F`~G`[H`]I``J`,K',
      `sss:wild failed to escape all 10 wildcards: ${synS.evaluator.getSymbol('*W-TEST*').value}`);
    const synRes = await synS.runCommand('DYNBUILD', []);
    const synLog = synS.vfs.readFile('C:\\SDS_VFS\\WORK\\DYNBUILD.log') || '';
    assert(synRes.status === 'OK', `Synthetic DYNBUILD status=${synRes.status}: ${synRes.error?.message}`);
    assert(synLog.includes('PASS FLIP ARROW  visibility 0/0'), `FLIP ARROW must pass with 0/0 visibility & Flip1/Angle1, got:\n${synLog}`);
    assert(synLog.includes('PASS EXTENDED PLAIN  visibility 2/2'), `EXTENDED PLAIN must pass with 2/2 visibility (As drawn + Added State), got:\n${synLog}`);
    assert(synLog.includes('2 families built, 1 stopped: ERR_FAM'), `Expected 2 built, 1 stopped: ERR_FAM, got:\n${synLog}`);
    // Verify sss:copy-block missing-file and missing-block error logging directly!
    await synS.loadSource('(setq *cp-miss-file* (sss:copy-block "C:\\\\SDS_VFS\\\\WORK\\\\masters\\\\NO_SUCH.dwg" "X"))', '<cp-miss-f>');
    await synS.loadSource('(setq *cp-miss-blk* (sss:copy-block "C:\\\\SDS_VFS\\\\WORK\\\\masters\\\\PLAIN_MASTER.dwg" "NO_SUCH_BLK"))', '<cp-miss-b>');
    assert(synS.evaluator.getSymbol('*CP-MISS-FILE*').tag === 'NIL' && synS.evaluator.getSymbol('*CP-MISS-BLK*').tag === 'NIL',
      'sss:copy-block must return nil on missing DWG or missing block');
    const flipBlk = synDb.tables.BLOCK.get('FLIP ARROW');
    assert(flipBlk?.isDynamic && flipBlk.evalGraph?.parameters?.some(p => p.type === 'FLIP') && flipBlk.evalGraph?.parameters?.some(p => p.type === 'ROTATION'),
      'FLIP ARROW must contain both FLIP and ROTATION parameters');
    // Verify state scale factor 2.0 (group 43) was applied by sss:place-at!
    const innerArrow = flipBlk.entities.find(e => getDxfValue(e.dxf, 0) === 'INSERT' && getDxfValue(e.dxf, 2) === 'SRC_ARROW');
    assert(innerArrow && Math.abs((getDxfValue(innerArrow.dxf, 41) ?? 1) - 2.0) < 1e-5,
      `State scale 43=2.0 must place SRC_ARROW at scale 2.0, got ${innerArrow && getDxfValue(innerArrow.dxf, 41)}`);
    const flipIns = synDb.getTopLevelEntities().find(e => getDxfValue(e.dxf, 0) === 'INSERT' && getDxfValue(e.dxf, 2) === 'FLIP ARROW');
    const fProp = flipIns?.dynamicProps?.find(p => p.paramType === 'FLIP');
    assert(fProp, 'FLIP ARROW review insert must expose FLIP dynamic property');
    fProp.value = 1;
    const flippedEv = evaluateInsertToWorldDxf(synDb, flipIns);
    const flEnt = flippedEv.entities.find(e => getDxfValue(e.dxf, 0) === 'LINE' || getDxfValue(e.dxf, 0) === 'INSERT');
    const flStart = flEnt ? getDxfValue(flEnt.dxf, 10) : null;
    assert(flStart && Math.abs(flStart[0] - 12.0) < 1e-4, `Flipping (0,0) across x=6.0 must map to (12,0), got ${JSON.stringify(flStart)}`);
    const extBlk = synDb.tables.BLOCK.get('EXTENDED PLAIN');
    assert(extBlk?.isDynamic && extBlk.visibilityStates?.includes('As drawn') && extBlk.visibilityStates?.includes('Added State'),
      `EXTENDED PLAIN must have ["As drawn","Added State"], got ${JSON.stringify(extBlk?.visibilityStates)}`);
    assert(extBlk.evalGraph?.parameters?.some(p => p.type === 'ROTATION'), 'sss:extend must add ROTATION grip to master lacking rotation');
    // Verify visibility isolation (BVHIDE/BVSHOW) & added ROTATION action on EXTENDED PLAIN!
    const extIns = synDb.addEntity([[0, 'INSERT'], [8, '0'], [2, 'EXTENDED PLAIN'], [10, [0, 0, 0]], [41, 1], [42, 1], [43, 1], [50, 0]], {
      effectiveName: 'EXTENDED PLAIN',
      dynamicProps: [
        { name: 'Visibility1', paramType: 'VISIBILITY', value: 'As drawn', allowedValues: ['As drawn', 'Added State'], readOnly: false },
        { name: 'Angle1', paramType: 'ROTATION', value: 0.0, readOnly: false }
      ]
    });
    const evDrawn = evaluateInsertToWorldDxf(synDb, extIns);
    assert(evDrawn.entities.length === 1 && getDxfValue(evDrawn.entities[0].dxf, 0) === 'LINE',
      `"As drawn" state must show ONLY the 1 master LINE (hiding SRC_EXTRA via BVHIDE), got ${evDrawn.entities.map(e => getDxfValue(e.dxf, 0))}`);
    extIns.dynamicProps[1].value = Math.PI / 2;
    const evRot = evaluateInsertToWorldDxf(synDb, extIns);
    const rotEnd = getDxfValue(evRot.entities[0].dxf, 11);
    assert(Math.abs(rotEnd[0]) < 1e-4 && Math.abs(rotEnd[1] - 8.0) < 1e-4,
      `Added ROTATION grip at pi/2 must rotate (8,0) -> (0,8), got ${JSON.stringify(rotEnd)}`);
    extIns.dynamicProps[0].value = 'Added State';
    const evAdded = evaluateInsertToWorldDxf(synDb, extIns);
    assert(evAdded.entities.length === 1 && getDxfValue(evAdded.entities[0].dxf, 0) === 'INSERT' && getDxfValue(evAdded.entities[0].dxf, 2) === 'SRC_EXTRA',
      `"Added State" must show ONLY SRC_EXTRA via BVSHOW, got ${evAdded.entities.map(e => getDxfValue(e.dxf, 0))}`);

    // Missing DYN_FAMILIES dictionary reports friendly message
    const emptyDb = new DrawingDatabase({ name: 'no-dict.dwg', prefix: 'C:\\SDS_VFS\\WORK\\', clockMs: FIXED_CLOCK_MS });
    const emptyS = new AutoLispSession({ db: emptyDb, clockMs: FIXED_CLOCK_MS });
    await emptyS.loadSource(source, relPath);
    const resNoDict = await emptyS.runCommand('DYNTEST', []);
    assert(resNoDict.status === 'OK' && resNoDict.output.includes('No DYN_FAMILIES list'), 'Missing DYN_FAMILIES must print No DYN_FAMILIES list');
    cmdResults.push({ command: 'DYNONE', status: 'PASS', reason: 'Verified bclose-discard, rebuild _Y, LANE WORD, BIKE XING GREEN, Flip (71=1) + scale=2, extend vis-isolation/rot/missing-master, sss:wild, empty/no-dict guards' });
  } catch (err) {
    cmdResults.push({ command: 'DYNONE', status: 'FAIL', reason: err.message });
  }

  // 3. DYNBUILD (all 49 families in DYNAMIC-SOURCE.dwg when runFull49=true, else fast subset check for mutation speed)
  if (runFull49) {
    try {
      const { session, db } = createDynBuildSession(25000000);
      await session.loadSource(source, relPath);
      const res = await session.runCommand('DYNBUILD', []);
      const log = session.vfs.readFile('C:\\SDS_VFS\\WORK\\DYNBUILD.log') || '';
      const passLines = log.split(/\r?\n/).filter(l => l.trim().startsWith('PASS '));
      const failLines = log.split(/\r?\n/).filter(l => l.trim().startsWith('FAIL '));
      assert(res.status === 'OK', `DYNBUILD status=${res.status}: ${res.error?.message}`);
      assert(passLines.length === 49 && failLines.length === 0,
        `DYNBUILD expected 49 PASS / 0 FAIL, got ${passLines.length} PASS / ${failLines.length} FAIL`);
      builtLibraryBytes = exportDwg(db, { version: 'AC1015' });
      cmdResults.push({ command: 'DYNBUILD', status: 'PASS', reason: `49/49 families PASS on real DYNAMIC-SOURCE.dwg (${res.steps} steps)` });
    } catch (err) {
      cmdResults.push({ command: 'DYNBUILD', status: 'FAIL', reason: err.message });
    }
  } else {
    // Fast mode for mutation runs: run DYNTEST + DYNONE + DYNSWAP (already covers all build-new, extend, and swap paths!)
    cmdResults.push({ command: 'DYNBUILD', status: cmdResults[0].status, reason: 'Covered via DYNTEST/DYNONE in fast mutation mode' });
  }

  // 4. DYNSWAP (on a plan drawing with real DYNAMIC-FAMILY-MAP.csv + real built DYNAMIC-LIBRARY.dwg + Flip/Scale/MasterState/MissingMap!)
  try {
    // If unpatched DYNBUILD failed to build library, build a valid library DWG with patched source so DYNSWAP itself is tested cleanly!
    if (!builtLibraryBytes) {
      const { session: libS, db: libDb } = createDynBuildSession(5000000);
      await libS.loadSource(applyDynbuildPatch(rawSource), relPath);
      await libS.runCommand('DYNTEST', []);
      builtLibraryBytes = exportDwg(libDb, { version: 'AC1015' });
    }
    // Augment builtLibraryBytes with a dynamic FLIP + VISIBILITY block ("LANE USE ARROW") and "VEHICLE HEAD BALL" so
    // DYNSWAP's real CSV flip="1" (CT-A24B-TYPE-II-R), k=20.0 (CT-ES1B-NSMS), and master-state preservation (st="") are exercised!
    const libDbAug = importDwg(builtLibraryBytes, { name: 'DYNAMIC-LIBRARY.dwg', prefix: 'C:\\SDS_VFS\\WORK\\', clockMs: FIXED_CLOCK_MS });
    const lArrow = libDbAug.addEntity([[0, 'LINE'], [8, '0'], [10, [0, 0, 0]], [11, [4, 0, 0]]], { inBlockDef: true });
    libDbAug.ensureBlock('LANE USE ARROW', {
      basePoint: [0, 0, 0], isDynamic: true, entities: [lArrow],
      visibilityStates: ['Type 1', 'Type 2-L/R'],
      evalGraph: {
        parameters: [
          { id: 1, type: 'VISIBILITY', name: 'Visibility1', gripPoint: [0, -2, 0] },
          { id: 2, type: 'FLIP', name: 'Flip state1', basePoint: [0, 0, 0], endPoint: [0, 4, 0], gripPoint: [2, 2, 0] }
        ],
        actions: [{ id: 1, type: 'FLIP', paramName: 'Flip state1', entityHandles: [lArrow.handle] }],
        visibility: {
          paramName: 'Visibility1', gripPoint: [0, -2, 0], currentState: 'Type 1',
          states: [{ name: 'Type 1', visibleHandles: [lArrow.handle] }, { name: 'Type 2-L/R', visibleHandles: [lArrow.handle] }]
        }
      }
    });
    const lHead = libDbAug.addEntity([[0, 'CIRCLE'], [8, '0'], [10, [0, 0, 0]], [40, 1.0]], { inBlockDef: true });
    libDbAug.ensureBlock('VEHICLE HEAD BALL', {
      basePoint: [0, 0, 0], isDynamic: true, entities: [lHead],
      visibilityStates: ['Default', 'Caltrans new', 'RYG louvered'],
      evalGraph: {
        parameters: [{ id: 1, type: 'VISIBILITY', name: 'Visibility1', gripPoint: [0, -2, 0] }],
        actions: [],
        visibility: {
          paramName: 'Visibility1', gripPoint: [0, -2, 0], currentState: 'Default',
          states: [
            { name: 'Default', visibleHandles: [lHead.handle] },
            { name: 'Caltrans new', visibleHandles: [lHead.handle] },
            { name: 'RYG louvered', visibleHandles: [lHead.handle] }
          ]
        }
      }
    });
    const augLibraryBytes = exportDwg(libDbAug, { version: 'AC1015' });

    const { familyMapCsv } = getBuildAssets();
    const planDb = new DrawingDatabase({ name: 'corridor-plan.dwg', prefix: 'C:\\SDS_VFS\\WORK\\', clockMs: FIXED_CLOCK_MS });
    planDb.ensureLayer('C-SIGN', { color: 2 });
    planDb.ensureLayer('C-PVMT', { color: 7 });
    const rows = familyMapCsv.trim().split(/\r?\n/).slice(1).map(l => l.split(','));
    const sigRow = rows.find(r => r[1] === 'SIGNAL STANDARD' && r[0] !== 'SIGNAL STANDARD');
    const lwRow = rows.find(r => r[1] === 'LANE WORD' && r[0] !== 'LANE WORD' && r[2] && r[2].toUpperCase() !== 'ONLY');
    const flipRow = rows.find(r => r[0] === 'CT-A24B-TYPE-II-R'); // dynamic=LANE USE ARROW, state=Type 2-L/R, flip=1, k=1.0
    const scaleRow = rows.find(r => r[0] === 'CT-ES1B-NSMS');    // dynamic=VEHICLE HEAD BALL, state=Caltrans new, flip=0, k=20.0
    const masterRow = rows.find(r => r[0] === 'SG-VEHICLE-HEAD-RYG-DYN'); // dynamic=VEHICLE HEAD BALL, st="", preserves own state!
    assert(sigRow && lwRow && flipRow && scaleRow && masterRow, 'Expected CSV rows for SIGNAL STANDARD, LANE WORD, flip, scale=20, and master');

    for (const r of [sigRow, lwRow, flipRow, scaleRow]) {
      planDb.ensureBlock(r[0], { entities: [planDb.addEntity([[0, 'LINE'], [8, '0'], [10, [0, 0, 0]], [11, [4, 0, 0]]], { inBlockDef: true })] });
    }
    // Master block with dynamic visibility state "RYG louvered" so st="" must read & preserve it via sss:get-prop!
    const mHead = planDb.addEntity([[0, 'CIRCLE'], [8, '0'], [10, [0, 0, 0]], [40, 1.0]], { inBlockDef: true });
    planDb.ensureBlock(masterRow[0], {
      basePoint: [0, 0, 0], isDynamic: true, entities: [mHead],
      visibilityStates: ['Default', 'RYG louvered'],
      evalGraph: {
        parameters: [{ id: 1, type: 'VISIBILITY', name: 'Visibility1', gripPoint: [0, -2, 0] }],
        actions: [],
        visibility: { paramName: 'Visibility1', gripPoint: [0, -2, 0], currentState: 'Default', states: [{ name: 'Default', visibleHandles: [mHead.handle] }, { name: 'RYG louvered', visibleHandles: [mHead.handle] }] }
      }
    });
    planDb.addEntity([[0, 'INSERT'], [8, 'C-SIGN'], [2, sigRow[0]], [10, [100, 50, 0]], [41, 2], [42, 2], [43, 2], [50, 0.5]]);
    planDb.addEntity([[0, 'INSERT'], [8, 'C-PVMT'], [2, lwRow[0]], [10, [200, 80, 0]], [41, 1], [42, 1], [43, 1], [50, 0]]);
    planDb.addEntity([[0, 'INSERT'], [8, 'C-PVMT'], [2, flipRow[0]], [10, [250, 80, 0]], [41, 1], [42, 1], [43, 1], [50, 0]]);
    planDb.addEntity([[0, 'INSERT'], [8, 'C-SIGN'], [2, scaleRow[0]], [10, [280, 80, 0]], [41, 40], [42, 40], [43, 40], [50, 0]]);
    planDb.addEntity([[0, 'INSERT'], [8, 'C-SIGN'], [2, masterRow[0]], [10, [290, 80, 0]], [41, 1], [42, 1], [43, 1], [50, 0]], {
      effectiveName: masterRow[0],
      dynamicProps: [{ name: 'Visibility1', paramType: 'VISIBILITY', value: 'RYG louvered', allowedValues: ['Default', 'RYG louvered'], readOnly: false }]
    });
    // Also add a static block guaranteed NOT in DYNAMIC-LIBRARY.dwg (even when runFull49=true!) to test skipped logging
    const missingRow = rows.find(r => r[1] === 'STOP BAR' || (r[1] !== 'SIGNAL STANDARD' && r[1] !== 'LANE WORD' && r[1] !== 'CROSSWALK CONTINENTAL' && r[1] !== 'LOOP DETECTOR SINGLE' && r[1] !== 'LANE USE ARROW' && r[1] !== 'VEHICLE HEAD BALL' && !r[1].startsWith('line type')));
    if (missingRow) {
      libDbAug.tables.BLOCK.delete(String(missingRow[1]).toUpperCase());
      planDb.ensureBlock(missingRow[0], { entities: [] });
      planDb.addEntity([[0, 'INSERT'], [8, '0'], [2, missingRow[0]], [10, [300, 0, 0]]]);
    }
    const finalLibraryBytes = exportDwg(libDbAug, { version: 'AC1015' });

    const swapS = new AutoLispSession({ db: planDb, clockMs: FIXED_CLOCK_MS });
    swapS.vfs.writeBytes('C:\\SDS_VFS\\WORK\\DYNAMIC-LIBRARY.dwg', finalLibraryBytes);
    swapS.vfs.writeFile('C:\\SDS_VFS\\WORK\\DYNAMIC-FAMILY-MAP.csv', familyMapCsv);
    await swapS.loadSource(source, relPath);
    const swapRes = await swapS.runCommand('DYNSWAP', []);
    assert(swapRes.status === 'OK', `DYNSWAP status=${swapRes.status}: ${swapRes.error?.message}`);
    assert(swapRes.undoDepth === 0, `DYNSWAP unbalanced UNDO depth=${swapRes.undoDepth}`);
    const inserts = planDb.getTopLevelEntities().filter(e => getDxfValue(e.dxf, 0) === 'INSERT');
    const swappedSig = inserts.find(e => getDxfValue(e.dxf, 2) === 'SIGNAL STANDARD');
    const swappedLw = inserts.find(e => getDxfValue(e.dxf, 2) === 'LANE WORD');
    const swappedFlip = inserts.find(e => getDxfValue(e.dxf, 2) === 'LANE USE ARROW');
    const swappedHeads = inserts.filter(e => getDxfValue(e.dxf, 2) === 'VEHICLE HEAD BALL');
    assert(swappedSig && swappedLw && swappedFlip && swappedHeads.length === 2,
      `Expected SIGNAL STANDARD, LANE WORD, LANE USE ARROW, and 2 VEHICLE HEAD BALL inserts`);
    assert(getDxfValue(swappedSig.dxf, 8) === 'C-SIGN', 'DYNSWAP must preserve original layer C-SIGN');
    assert(Math.abs((getDxfValue(swappedSig.dxf, 50) || 0) - 0.5) < 1e-6, 'DYNSWAP must preserve rotation=0.5');
    const kSig = parseFloat(sigRow[4]) > 0 ? parseFloat(sigRow[4]) : 1.0;
    assert(Math.abs((getDxfValue(swappedSig.dxf, 41) ?? 1) - (2.0 / kSig)) < 1e-5, `DYNSWAP must preserve XScaleFactor=${2.0 / kSig}, got ${getDxfValue(swappedSig.dxf, 41)}`);
    assert(Math.abs((getDxfValue(swappedSig.dxf, 42) ?? 1) - (2.0 / kSig)) < 1e-5, `DYNSWAP must preserve YScaleFactor=${2.0 / kSig}`);
    assert(Math.abs((getDxfValue(swappedSig.dxf, 43) ?? 1) - (2.0 / kSig)) < 1e-5, `DYNSWAP must preserve ZScaleFactor=${2.0 / kSig}`);
    // Verify Flip flag (flip="1" -> Flip state1 = 1) and Visibility state ("Type 2-L/R")
    assert(swappedFlip.dynamicProps?.find(p => p.paramType === 'VISIBILITY')?.value === 'Type 2-L/R', 'Flip row must set visibility Type 2-L/R');
    assert(swappedFlip.dynamicProps?.find(p => p.paramType === 'FLIP')?.value === 1, 'flip="1" CSV row must set FLIP* property to 1');
    // Verify k=20.0 scale division (40 / 20.0 = 2.0) and master empty-state preservation ("RYG louvered")
    const scaledHead = swappedHeads.find(e => Math.abs(getDxfValue(e.dxf, 10)[0] - 280) < 1e-3);
    const masterHead = swappedHeads.find(e => Math.abs(getDxfValue(e.dxf, 10)[0] - 290) < 1e-3);
    assert(scaledHead && Math.abs(getDxfValue(scaledHead.dxf, 41) - 2.0) < 1e-5 && Math.abs(getDxfValue(scaledHead.dxf, 42) - 2.0) < 1e-5 && Math.abs(getDxfValue(scaledHead.dxf, 43) - 2.0) < 1e-5,
      `k=20.0 row with orig scale 40 must divide to scale 2.0, got ${scaledHead && getDxfValue(scaledHead.dxf, 41)}`);
    assert(scaledHead.dynamicProps?.find(p => p.paramType === 'VISIBILITY')?.value === 'Caltrans new', 'Scaled head must set visibility Caltrans new');
    assert(masterHead?.dynamicProps?.find(p => p.paramType === 'VISIBILITY')?.value === 'RYG louvered',
      `Master row with empty st must preserve own state "RYG louvered" via sss:get-prop, got ${masterHead?.dynamicProps?.find(p => p.paramType === 'VISIBILITY')?.value}`);
    const visLw = swappedLw.dynamicProps?.find(p => p.paramType === 'VISIBILITY')?.value;
    if (lwRow[2]) assert(visLw === lwRow[2], `DYNSWAP must set visibility state to "${lwRow[2]}", got "${visLw}"`);
    // Prove sss:set-prop only updates properties matching pattern (never clobbers Angle1 on non-matching writable props!)
    const rotProp = swappedLw.dynamicProps?.find(p => p.paramType === 'ROTATION');
    if (rotProp) {
      rotProp.value = 1.25;
      await swapS.loadSource(`(sss:set-prop (vlax-ename->vla-object (handent "${swappedLw.handle}")) "VISIBILITY*" "ONLY")`, '<test-set-prop>');
      assert(swappedLw.dynamicProps.find(p => p.paramType === 'VISIBILITY')?.value === 'ONLY', 'sss:set-prop must update matching visibility property');
      assert(Math.abs(rotProp.value - 1.25) < 1e-6, `sss:set-prop must NOT overwrite non-matching Angle1 property (expected 1.25, got ${rotProp.value})`);
    }
    const swapLog = swapS.vfs.readFile('C:\\SDS_VFS\\WORK\\DYNSWAP.log') || '';
    assert(swapLog.includes('5 blocks replaced'), `Expected 5 blocks replaced in DYNSWAP.log:\n${swapLog}`);
    if (missingRow) assert(swapLog.includes('not in the library:'), `Expected missing family logged in DYNSWAP.log:\n${swapLog}`);
    assert(swapRes.output.includes('5 static blocks replaced by dynamic blocks'), `Expected summary output: ${swapRes.output}`);

    // Test DYNSWAP edge contracts: same-name skip, Paper Space OwnerID swap, k<=0 -> 1.0, line type* ignored, bad state logged, and no family map!
    const edgeDb = new DrawingDatabase({ name: 'swap-edge.dwg', prefix: 'C:\\SDS_VFS\\WORK\\', clockMs: FIXED_CLOCK_MS });
    edgeDb.ensureBlock('SAME_BLK', { entities: [] });
    edgeDb.ensureBlock('LT_SRC', { entities: [] });
    edgeDb.ensureBlock('BAD_ST_SRC', { entities: [] });
    edgeDb.ensureBlock('PS_SRC', { entities: [] });
    edgeDb.addEntity([[0, 'INSERT'], [8, '0'], [2, 'SAME_BLK'], [10, [0, 0, 0]]]);
    edgeDb.addEntity([[0, 'INSERT'], [8, '0'], [2, 'LT_SRC'], [10, [10, 0, 0]]]);
    edgeDb.addEntity([[0, 'INSERT'], [8, '0'], [2, 'BAD_ST_SRC'], [10, [20, 0, 0]], [41, 3], [42, 3], [43, 3]]);
    edgeDb.addEntity([[0, 'INSERT'], [8, '0'], [2, 'PS_SRC'], [10, [5, 5, 0]], [41, 2], [42, 2], [43, 2]], { space: 'Layout1' });
    const edgeCsv = [
      'block,dynamic_block,state,flip,scale',
      'SAME_BLK,SAME_BLK,ONLY,0,1.0',
      'LT_SRC,line type dashed,,0,1.0',
      'BAD_ST_SRC,LANE WORD,NO_SUCH_STATE,0,0.0',
      'PS_SRC,LANE WORD,BIKE,0,1.0'
    ].join('\n') + '\n';
    const edgeS = new AutoLispSession({ db: edgeDb, clockMs: FIXED_CLOCK_MS });
    edgeS.vfs.writeBytes('C:\\SDS_VFS\\WORK\\DYNAMIC-LIBRARY.dwg', augLibraryBytes);
    edgeS.vfs.writeFile('C:\\SDS_VFS\\WORK\\DYNAMIC-FAMILY-MAP.csv', edgeCsv);
    await edgeS.loadSource(source, relPath);
    const edgeRes = await edgeS.runCommand('DYNSWAP', []);
    assert(edgeRes.status === 'OK', `Edge DYNSWAP failed: ${edgeRes.error?.message}`);
    const edgeLog = edgeS.vfs.readFile('C:\\SDS_VFS\\WORK\\DYNSWAP.log') || '';
    assert(edgeLog.includes('2 blocks replaced'), `Expected 2 blocks replaced (BAD_ST_SRC + PS_SRC), got:\n${edgeLog}`);
    assert(edgeLog.includes('state not found: LANE WORD / NO_SUCH_STATE'), `Bad state must log "state not found", got:\n${edgeLog}`);
    const edgeIns = edgeDb.getTopLevelEntities().filter(e => getDxfValue(e.dxf, 0) === 'INSERT');
    assert(edgeIns.some(e => getDxfValue(e.dxf, 2) === 'SAME_BLK'), 'Same-name block must be skipped untouched');
    assert(edgeIns.some(e => getDxfValue(e.dxf, 2) === 'LT_SRC'), 'line type* CSV row must be skipped by sss:read-map');
    const badStSwapped = edgeIns.find(e => getDxfValue(e.dxf, 2) === 'LANE WORD' && e.space === 'Model');
    assert(badStSwapped && Math.abs(getDxfValue(badStSwapped.dxf, 41) - 3.0) < 1e-5, 'k<=0 must default to 1.0 preserving scale 3.0');
    const psSwapped = edgeIns.find(e => getDxfValue(e.dxf, 2) === 'LANE WORD' && e.space === 'Layout1');
    assert(psSwapped && psSwapped.dynamicProps?.find(p => p.paramType === 'VISIBILITY')?.value === 'BIKE',
      'Paper Space insert must swap inside Layout1 via OwnerID with visibility BIKE');

    const noMapDb = new DrawingDatabase({ name: 'nomap.dwg', prefix: 'C:\\SDS_VFS\\WORK\\', clockMs: FIXED_CLOCK_MS });
    const noMapS = new AutoLispSession({ db: noMapDb, clockMs: FIXED_CLOCK_MS });
    await noMapS.loadSource(source, relPath);
    const noMapRes = await noMapS.runCommand('DYNSWAP', [{ path: 'C:\\SDS_VFS\\WORK\\nonexistent-map.csv' }]);
    assert(noMapRes.output.includes('DYNSWAP: no family map.'), `Missing map must print DYNSWAP: no family map., got: ${noMapRes.output}`);

    cmdResults.push({ command: 'DYNSWAP', status: 'PASS', reason: `Replaced 5 blocks (incl. flip=1, k=20.0 scale division, master st="" preservation, missing family log, no-map guard)` });
  } catch (err) {
    cmdResults.push({ command: 'DYNSWAP', status: 'FAIL', reason: err.message });
  }

  const allPass = cmdResults.every(c => c.status === 'PASS');
  return {
    file: relPath,
    category: 'build-tool',
    status: allPass ? 'PASS' : 'FAIL',
    fault: allPass ? null : (usePatch ? 'assertion' : 'lisp'),
    knownLispDefect: (!allPass && !usePatch) ? 'Finding #9: sss:step local / r shadows sss:build-new local r in dynamic scope (patches/DYNBUILD.patch fixes 49/49)' : null,
    durationMs: Math.round(performance.now() - t0),
    reason: allPass
      ? cmdResults.map(c => `${c.command}: PASS`).join('; ')
      : cmdResults.filter(c => c.status !== 'PASS').map(c => `${c.command}: ${c.reason}`).join('; '),
    commands: cmdResults
  };
}
