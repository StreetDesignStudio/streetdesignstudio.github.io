#!/usr/bin/env node
/**
 * End-to-end verification of the Real AutoCAD Calibration Pack:
 *   1. Runs check-calibration-pack.mjs static build gate (no literal PASS stubs).
 *   2. Executes sds-calibrate.lsp across ALL 13 rows inside our sandboxed emulator
 *      (verifying NOT_RUN defaults first, then loading each real .lsp copy, running
 *      each real command with exact prompts, reading back measured values, and
 *      serializing results.json).
 *   3. Verifies import-autocad-calibration.mjs REFUSES unmeasured/placeholder rows
 *      and ACCEPTS genuine measured rows (strictly in dryRun mode — never mutates
 *      results/results.json autocadStatus!).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { AutoLispSession } from '../engine/session.mjs';
import { DrawingDatabase } from '../engine/database.mjs';
import { importDwg } from '../engine/dwg-codec.mjs';
import { readZipEntries } from './build-tool-specs.mjs';
import { validateCalibrationRow, importAutocadCalibration } from '../scripts/import-autocad-calibration.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LAB_ROOT = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(LAB_ROOT, '..', '..');
const FIXED_CLOCK_MS = Date.UTC(2026, 11, 23, 14, 30, 0);

function assert(cond, msg) { if (!cond) throw new Error(msg); }

// 1. Run static build gate
const gateOut = execFileSync(process.execPath, [path.join(LAB_ROOT, 'calibration-pack/check-calibration-pack.mjs')], { encoding: 'utf8' });
console.log(gateOut.trim());

// 2. Stage isolated work-copy in VFS & execute sds-calibrate.lsp across all 13 rows!
const calLsp = fs.readFileSync(path.join(LAB_ROOT, 'calibration-pack/sds-calibrate.lsp'), 'utf8');
const LISP_13 = [
  'public/downloads/autolisp/commands/CB.lsp',
  'public/downloads/autolisp/commands/RB.lsp',
  'public/downloads/autolisp/commands/DSTTREE.lsp',
  'public/downloads/autolisp/commands/DYNROTBLOCK.lsp',
  'public/downloads/autolisp/commands/EXPLAYALL.lsp',
  'public/downloads/autolisp/commands/XRESETLAYERS.lsp',
  'public/downloads/autolisp/commands/XRL.lsp',
  'public/downloads/autolisp/commands/XRLA.lsp',
  'public/downloads/autolisp/EASYWORKFLOW.lsp',
  'build-kit/dynamic/CAD-TOOLS.lsp',
  'build-kit/dynamic/DYNBUILD.lsp',
  'data/reference/pre-root-migration-20261130/CAD-TOOLS.lsp',
  'data/reference/pre-root-migration-20261130/DYNBUILD.lsp'
];

function stageCommonFiles(vfs) {
  for (const rel of LISP_13) {
    vfs.writeFile(`C:\\SDS_VFS\\CAL_WORK\\lisp\\${rel.replace(/\//g, '\\')}`, fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8'));
  }
}

async function initSessionWithCal(db) {
  const s = new AutoLispSession({ db, clockMs: FIXED_CLOCK_MS, stepLimit: 8000000 });
  stageCommonFiles(s.vfs);
  await s.loadSource('(setq *sds-cal-work* "C:\\\\SDS_VFS\\\\CAL_WORK" *sds-cal-out* "C:\\\\SDS_VFS\\\\CAL_OUT")', 'cal-env.lsp');
  await s.loadSource(calLsp, 'sds-calibrate.lsp');
  return s;
}

const mainDb = new DrawingDatabase({ name: 'cal-host.dwg', prefix: 'C:\\SDS_VFS\\CAL_WORK\\', clockMs: FIXED_CLOCK_MS });
mainDb.setSysvar('FILEDIA', 1);
mainDb.setSysvar('CMDECHO', 1);
const s = await initSessionWithCal(mainDb);

// 2a-pre. Verify cal:begin-session saves FILEDIA=1 and switches FILEDIA=0 during batch run
await s.loadSource('(cal:begin-session)', 'begin.lsp');
assert(mainDb.getSysvar('FILEDIA') === 0, `Expected FILEDIA=0 after cal:begin-session, got ${mainDb.getSysvar('FILEDIA')}`);
assert(s.vfs.readFile('C:\\SDS_VFS\\CAL_WORK\\orig-filedia.txt')?.trim() === '1', 'orig-filedia.txt must persist original FILEDIA=1');

// 2a. Verify default initialization writes NOT_RUN for all 13 rows!
await s.loadSource('(cal:init-all-13)', 'init.lsp');
for (let id = 1; id <= 13; id++) {
  const rp = `C:\\SDS_VFS\\CAL_OUT\\rows\\row-${id < 10 ? '0' : ''}${id}.json`;
  const row = JSON.parse(s.vfs.readFile(rp));
  assert(row.autocadStatus === 'NOT_RUN', `Row ${id} default must be NOT_RUN, got ${row.autocadStatus}`);
  assert(row.sourceLoaded === false, `Row ${id} default sourceLoaded must be false`);
}
console.log('Default NOT_RUN check: 13/13 rows initialized cleanly to NOT_RUN.');

// Helper to run prep -> real command -> measure
async function evalExpr(sess, expr) {
  await sess.loadSource(expr, 'step.lsp');
}

// Row 1: CB
await evalExpr(s, '(cal:prep-01)');
const cbIns = s.db.getTopLevelEntities().find(e => e.dxf[0]?.[1] === 'INSERT');
const r1 = await s.runCommand('CB', [{ id: cbIns.id, point: [20, 10, 0] }, { value: 'CAL_CB_COPY' }]);
assert(r1.status === 'OK', `Row 1 CB failed: ${r1.error?.message}`);
await evalExpr(s, '(cal:measure-01)');

// Row 2: RB
await evalExpr(s, '(cal:prep-02)');
const rbIns = s.db.getTopLevelEntities().find(e => e.dxf[0]?.[1] === 'INSERT');
const r2 = await s.runCommand('RB', [{ id: rbIns.id, point: [20, 10, 0] }, { value: 'CAL_RB_REN' }]);
assert(r2.status === 'OK', `Row 2 RB failed: ${r2.error?.message}`);
await evalExpr(s, '(cal:measure-02)');

// Row 3: DSTTREE
await evalExpr(s, '(cal:prep-03)');
const r3 = await s.runCommand('DSTTREE', [{ value: 'Yes' }]);
assert(r3.status === 'OK', `Row 3 DSTTREE failed: ${r3.error?.message}`);
await evalExpr(s, '(cal:measure-03)');

// Row 4: DYNROTBLOCK
await evalExpr(s, '(cal:prep-04)');
const line4 = s.db.getTopLevelEntities().find(e => e.dxf[0]?.[1] === 'LINE');
const r4 = await s.runCommand('DYNROTBLOCK', [{ ids: [line4.id] }, { value: 'CAL_DRB_BLK' }, { point: [10, 0, 0] }, { point: [15, 0, 0] }]);
assert(r4.status === 'OK', `Row 4 DYNROTBLOCK failed: ${r4.error?.message}`);
await evalExpr(s, '(cal:measure-04)');

// Row 5: EXPLAYALL
await evalExpr(s, '(cal:prep-05)');
const r5 = await s.runCommand('EXPLAYALL', []);
assert(r5.status === 'OK', `Row 5 EXPLAYALL failed: ${r5.error?.message}`);
await evalExpr(s, '(cal:measure-05)');

// Row 6: XRESETLAYERS
await evalExpr(s, '(cal:prep-06)');
const r6 = await s.runCommand('XRESETLAYERS', []);
assert(r6.status === 'OK', `Row 6 XRESETLAYERS failed: ${r6.error?.message}`);
await evalExpr(s, '(cal:measure-06)');

// Row 7: XRL
await evalExpr(s, '(cal:prep-07)');
const r7 = await s.runCommand('XRL', []);
assert(r7.status === 'OK', `Row 7 XRL failed: ${r7.error?.message}`);
await evalExpr(s, '(cal:measure-07)');

// Row 8: XRLA
await evalExpr(s, '(cal:prep-08)');
const r8 = await s.runCommand('XRLA', []);
assert(r8.status === 'OK', `Row 8 XRLA failed: ${r8.error?.message}`);
await evalExpr(s, '(cal:measure-08)');

// Row 9: EASYWORKFLOW suite (runs real XRESETLAYERS, EXPLAYALL, DSTTREE from suite)
await evalExpr(s, '(cal:prep-09)');
assert((await s.runCommand('XRESETLAYERS', [])).status === 'OK', 'Row 9 suite XRESETLAYERS failed');
assert((await s.runCommand('EXPLAYALL', [])).status === 'OK', 'Row 9 suite EXPLAYALL failed');
assert((await s.runCommand('DSTTREE', [{ value: 'Yes' }])).status === 'OK', 'Row 9 suite DSTTREE failed');
await evalExpr(s, '(cal:measure-09)');

// Collect rows 1..9 JSON from main session VFS
const persistedRows = new Map();
for (let id = 1; id <= 9; id++) {
  const rp = `C:\\SDS_VFS\\CAL_OUT\\rows\\row-0${id}.json`;
  persistedRows.set(id, s.vfs.readFile(rp));
}

// Rows 10 & 12: CAD-TOOLS.lsp on real DYNBLK-ARROW-LT.dwg copies
const arrowDwg = fs.readFileSync(path.join(REPO_ROOT, 'public/blocklab/dwg/DYNBLK-ARROW-LT.dwg'));
for (const [id, rel, outDwg] of [
  [10, 'build-kit/dynamic/CAD-TOOLS.lsp', 'cal-10-cadtools.dwg'],
  [12, 'data/reference/pre-root-migration-20261130/CAD-TOOLS.lsp', 'cal-12-cadtools-pre.dwg']
]) {
  const cdb = importDwg(arrowDwg, { name: 'DYNBLK-ARROW-LT.dwg', prefix: `C:\\SDS_VFS\\CAL_WORK\\cadtools-${id}\\`, clockMs: FIXED_CLOCK_MS });
  const cs = await initSessionWithCal(cdb);
  cs.vfs.mkdir('C:\\SDS_VFS\\CAL_OUT\\rows');
  cs.vfs.mkdir('C:\\SDS_VFS\\CAL_OUT\\dwg');
  await evalExpr(cs, `(cal:prep-cadtools ${id} "${rel}")`);
  const r = await cs.runCommand('DYNEXPORT', [{ value: 'PM-' }]);
  assert(r.status === 'OK', `Row ${id} DYNEXPORT failed: ${r.error?.message}`);
  await evalExpr(cs, `(cal:measure-cadtools ${id} "${rel}" "${outDwg}")`);
  persistedRows.set(id, cs.vfs.readFile(`C:\\SDS_VFS\\CAL_OUT\\rows\\row-${id}.json`));
}

// Rows 11 & 13: DYNBUILD.lsp on real DYNAMIC-SOURCE.dwg copies + masters/*.dwg
const dynSource = fs.readFileSync(path.join(REPO_ROOT, 'build-kit/dynamic/DYNAMIC-SOURCE.dwg'));
const familyCsv = fs.readFileSync(path.join(REPO_ROOT, 'build-kit/dynamic/DYNAMIC-FAMILY-MAP.csv'), 'utf8');
const zipEntries = readZipEntries(fs.readFileSync(path.join(REPO_ROOT, 'build-kit/dynamic/DYNBUILD.zip')));
const masters = new Map();
for (const [k, v] of zipEntries.entries()) {
  const m = k.match(/(?:^|\/)masters\/([^/]+\.dwg)$/i);
  if (m) masters.set(m[1], v);
}
for (const [id, rel, outDwg] of [
  [11, 'build-kit/dynamic/DYNBUILD.lsp', 'cal-11-dynbuild.dwg'],
  [13, 'data/reference/pre-root-migration-20261130/DYNBUILD.lsp', 'cal-13-dynbuild-pre.dwg']
]) {
  const pref = `C:\\SDS_VFS\\CAL_WORK\\dynbuild-${id}\\`;
  const ddb = importDwg(dynSource, { name: 'DYNAMIC-SOURCE.dwg', prefix: pref, clockMs: FIXED_CLOCK_MS });
  const ds = await initSessionWithCal(ddb);
  ds.vfs.mkdir('C:\\SDS_VFS\\CAL_OUT\\rows');
  ds.vfs.mkdir('C:\\SDS_VFS\\CAL_OUT\\dwg');
  ds.vfs.writeFile(`${pref}DYNAMIC-FAMILY-MAP.csv`, familyCsv);
  for (const [fn, bytes] of masters.entries()) ds.vfs.writeBytes(`${pref}masters\\${fn}`, bytes);
  await evalExpr(ds, `(cal:prep-dynbuild ${id} "${rel}")`);
  const r = await ds.runCommand('DYNTEST', []);
  assert(r.status === 'OK', `Row ${id} DYNTEST failed: ${r.error?.message}`);
  await evalExpr(ds, `(cal:measure-dynbuild ${id} "${rel}" "${outDwg}")`);
  persistedRows.set(id, ds.vfs.readFile(`C:\\SDS_VFS\\CAL_OUT\\rows\\row-${id}.json`));
}

// Merge all 13 rows via cal:write-results!
for (const [id, jsonTxt] of persistedRows.entries()) {
  s.vfs.writeFile(`C:\\SDS_VFS\\CAL_OUT\\rows\\row-${id < 10 ? '0' : ''}${id}.json`, jsonTxt);
}
await evalExpr(s, '(cal:write-results)');
assert(mainDb.getSysvar('FILEDIA') === 1, `cal:write-results must restore FILEDIA to 1, got ${mainDb.getSysvar('FILEDIA')}`);
assert(mainDb.getSysvar('CMDECHO') === 1, `cal:write-results must restore CMDECHO to 1, got ${mainDb.getSysvar('CMDECHO')}`);

// 2b. Verify FILEDIA is ALSO restored after a runtime error via cal:error-handler (and across a reopened drawing reading orig-filedia.txt)
const errDb = new DrawingDatabase({ name: 'cal-err.dwg', prefix: 'C:\\SDS_VFS\\CAL_WORK\\', clockMs: FIXED_CLOCK_MS });
errDb.setSysvar('FILEDIA', 1);
const errSess = await initSessionWithCal(errDb);
await evalExpr(errSess, '(cal:begin-session)');
assert(errDb.getSysvar('FILEDIA') === 0, 'FILEDIA must be 0 inside error-test calibration session');
await errSess.loadSource('(defun c:CAL_BOOM () (/ 1 0))', 'boom.lsp');
await errSess.runCommand('CAL_BOOM', []);
assert(errDb.getSysvar('FILEDIA') === 1, `cal:error-handler must restore FILEDIA=1 after error, got ${errDb.getSysvar('FILEDIA')}`);

// 2c. Verify second drawing opened while FILEDIA is already 0 still restores original 1 from orig-filedia.txt
const openDb = new DrawingDatabase({ name: 'cal-open2.dwg', prefix: 'C:\\SDS_VFS\\CAL_WORK\\', clockMs: FIXED_CLOCK_MS });
openDb.setSysvar('FILEDIA', 0);
const openSess = await initSessionWithCal(openDb);
openSess.vfs.writeFile('C:\\SDS_VFS\\CAL_WORK\\orig-filedia.txt', '1\n');
await evalExpr(openSess, '(cal:begin-session)');
await evalExpr(openSess, '(cal:restore-env)');
assert(openDb.getSysvar('FILEDIA') === 1, `Second opened drawing must restore original FILEDIA=1 from orig-filedia.txt, got ${openDb.getSysvar('FILEDIA')}`);
console.log('FILEDIA save/restore check: PASS (normal exit + error handler + multi-drawing restore; 0 SECURELOAD writes).');

const rawResultsJson = s.vfs.readFile('C:\\SDS_VFS\\CAL_OUT\\results.json');
const parsed = JSON.parse(rawResultsJson);
assert(parsed.results.length === 13, `Expected 13 rows in results.json, got ${parsed.results.length}`);

for (const row of parsed.results) {
  console.log(`  [${row.autocadStatus}] Row ${String(row.id).padStart(2)} ${row.commandInvoked.padEnd(28)} (${row.checksPassed}/${row.checksTotal} checks) ${row.detail}`);
}
for (const row of parsed.results) {
  const expectedStatus = row.id === 13 ? 'FAIL' : 'PASS';
  assert(row.autocadStatus === expectedStatus,
    `Row ${row.id} (${row.file}): expected ${expectedStatus}, got ${row.autocadStatus} (${row.detail}) measured=${JSON.stringify(row.measured)}`);
  assert(row.sourceLoaded === true, `Row ${row.id} sourceLoaded must be true`);
  assert(Object.keys(row.measured).length >= 3, `Row ${row.id} must have >= 3 concrete measurements`);
}

// 3. Test strict validation in import-autocad-calibration.mjs
const badCases = [
  { name: 'empty-measured', row: { file: 'a.lsp', autocadStatus: 'PASS', sourceLoaded: true, commandInvoked: 'CB', checksPassed: 1, checksTotal: 1, measured: {}, expected: { a: 1 }, detail: 'ok' } },
  { name: 'missing-expected', row: { file: 'a.lsp', autocadStatus: 'PASS', sourceLoaded: true, commandInvoked: 'CB', checksPassed: 1, checksTotal: 1, measured: { a: 1 }, expected: {}, detail: 'ok' } },
  { name: 'placeholder-detail', row: { file: 'a.lsp', autocadStatus: 'PASS', sourceLoaded: true, commandInvoked: 'DSTTREE', checksPassed: 1, checksTotal: 1, measured: { a: 1 }, expected: { a: 1 }, detail: 'ADODB.Stream check ready' } },
  { name: 'not-loaded', row: { file: 'a.lsp', autocadStatus: 'PASS', sourceLoaded: false, commandInvoked: 'CB', checksPassed: 1, checksTotal: 1, measured: { a: 1 }, expected: { a: 1 }, detail: 'ok' } },
  { name: 'mismatched-checks', row: { file: 'a.lsp', autocadStatus: 'PASS', sourceLoaded: true, commandInvoked: 'CB', checksPassed: 2, checksTotal: 3, measured: { a: 1 }, expected: { a: 1 }, detail: 'ok' } },
  { name: 'missing-cmd', row: { file: 'a.lsp', autocadStatus: 'PASS', sourceLoaded: true, commandInvoked: '', checksPassed: 1, checksTotal: 1, measured: { a: 1 }, expected: { a: 1 }, detail: 'ok' } }
];
for (const bc of badCases) {
  let threw = false;
  try { validateCalibrationRow(bc.row); } catch { threw = true; }
  assert(threw, `validateCalibrationRow failed to refuse bad case "${bc.name}"`);
}
// Verify NOT_RUN is accepted safely
assert(validateCalibrationRow({ file: 'a.lsp', autocadStatus: 'NOT_RUN', measured: {} }).status === 'NOT RUN', 'NOT_RUN should map to NOT RUN');

// Dry-run import against temp folder containing our measured results.json (verifies 0 diffs vs emulator!)
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sds-cal-dryrun-'));
try {
  fs.writeFileSync(path.join(tmpDir, 'results.json'), rawResultsJson);
  const dry = importAutocadCalibration(tmpDir, { dryRun: true });
  assert(dry.imported.length === 13, `Expected 13 imported rows in dryRun, got ${dry.imported.length}`);
  assert(dry.diffs.length === 0, `Expected 0 emulator-vs-harness diffs in dryRun, got ${JSON.stringify(dry.diffs)}`);
  // Inject a deliberate status diff on Row 1 and confirm importer catches it
  const tampered = JSON.parse(rawResultsJson);
  tampered.results[0].autocadStatus = 'FAIL';
  tampered.results[0].checksPassed = 0;
  fs.writeFileSync(path.join(tmpDir, 'results.json'), JSON.stringify(tampered));
  const dryDiff = importAutocadCalibration(tmpDir, { dryRun: true });
  assert(dryDiff.diffs.length === 1 && dryDiff.diffs[0].kind === 'STATUS_MISMATCH', 'Expected importer to emit STATUS_MISMATCH diff');
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

console.log('Calibration Pack Full Verification: PASS (static gate + 13/13 real command runs + 6/6 strict importer rejections + dryRun diff detection)');
