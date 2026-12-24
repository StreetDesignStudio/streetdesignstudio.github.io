#!/usr/bin/env node
/**
 * Mutation Testing Suite (30 distinct commands).
 * Creates temporary mutated copies in os.tmpdir() — NEVER touches tracked repo files —
 * introduces realistic AutoLISP defects, runs each mutated file against its calibrated test,
 * and proves our assertions genuinely fail when commands break.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AutoLispSession } from '../engine/session.mjs';
import { hydrateFixtureDb } from '../fixtures/load-fixture.mjs';
import { ALL_SPECS } from '../run.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LAB_ROOT = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(LAB_ROOT, '..', '..');
const FIXED_CLOCK_MS = Date.UTC(2026, 11, 23, 14, 30, 0);

const fixtureCache = new Map();
function loadFixture(name) {
  if (!fixtureCache.has(name)) {
    fixtureCache.set(name, fs.readFileSync(path.join(LAB_ROOT, 'fixtures', name), 'utf8'));
  }
  return hydrateFixtureDb(fixtureCache.get(name), { name, clockMs: FIXED_CLOCK_MS });
}

const MUTATIONS = [
  { cmd: 'BQSELA', desc: 'Invert xref filter (select xrefs too)', find: '(not (ES:is-xref-p ent))', replace: 'T' },
  { cmd: 'COPYINPLACE', desc: 'Send copies to Back instead of Front', find: '"_Front"', replace: '"_Back"' },
  { cmd: 'TEXTFLIP', desc: 'Toggle wrong DXF 71 bit (2 backwards instead of 4 upside-down)', find: '(boole 6 old 4)', replace: '(boole 6 old 2)' },
  { cmd: 'LAYCB', desc: 'Wrong COPYBASE base point (10,10,0 instead of 0,0,0)', find: '(list 0.0 0.0 0.0)', replace: '(list 10.0 10.0 0.0)' },
  { cmd: 'RTA', desc: 'Drop UCS rotation offset for TEXT', find: '(+ (angle p1 p2) ucsT)', replace: '(angle p1 p2)' },
  { cmd: 'VPL', desc: 'Pass :vlax-false instead of :vlax-true (unlocks instead of locks)', find: '(EW:vp-one :vlax-true)', replace: '(EW:vp-one :vlax-false)' },
  { cmd: 'VPU', desc: 'Pass :vlax-true instead of :vlax-false', find: '(EW:vp-one :vlax-false)', replace: '(EW:vp-one :vlax-true)' },
  { cmd: 'VPLA', desc: 'Unlock all instead of lock all', customMutate: s => s.replaceAll(':vlax-true', ':vlax-false') },
  { cmd: 'TXTMRG', desc: 'Disable background fill mask on merged MTEXT', find: '(vla-put-BackgroundFill eobj :vlax-true)', replace: '(vla-put-BackgroundFill eobj :vlax-false)' },
  { cmd: 'RADTAG', desc: 'Double minimum radius filter (skips R=15\')', find: '(setq *RTG-MIN-RADIUS* 3.0)', replace: '(setq *RTG-MIN-RADIUS* 18.0)' },
  { cmd: 'LISPY', desc: 'Wrong lookback window (load 100h old files too)', find: '(/ hrs 24.0)', replace: '(/ 200.0 24.0)' },
  { cmd: 'T2M', desc: 'Fail to delete source TEXT after converting to MTEXT', find: '(entdel src)', replace: '(princ)' },
  { cmd: 'QUICKMASK', desc: 'Set MTEXT background mask off (90 . 0) instead of on', customMutate: s => s.replace(/\(entmod\s+newdata\)/g, '(princ)') },
  { cmd: 'BRKALL', desc: 'Drop UNDO _End (leaves unbalanced undo stack)', find: '(command "._undo" "_end")', replace: '(princ)' },
  { cmd: 'BRKATANGLES', desc: 'Set cutoff angle to 10 deg (misses 90 deg corner)', find: '(setq *braa:angle* 150.0)', replace: '(setq *braa:angle* 10.0)' },
  { cmd: 'CURVEBREAK', desc: 'Forget to delete original mixed polyline', find: '(entdel ent)', replace: '(princ)' },
  { cmd: 'PLDIVIDE', desc: 'Fail to delete original polyline after dividing', customMutate: s => s.replace(/\(entdel\s+ent\)/g, '(princ)') },
  { cmd: 'NEWLENGTH', desc: 'Drop entmod so polyline length stays unchanged', customMutate: s => s.replace(/\(entmod\s+newed\)/g, '(princ)') },
  { cmd: 'MPJ', desc: 'Skip _J join option in PEDIT', find: '(command "_J")', replace: '(princ)' },
  { cmd: 'RNDCAP', desc: 'Zero semicircle bulge (flat cap instead of rounded arc)', customMutate: s => s.replace('(setq bulgeVal (if (< cz 0.0) 1.0 -1.0))', '(setq bulgeVal 0.0)') },
  { cmd: 'BOXBOUND', desc: 'Force offset distance to 0.0 instead of user offset', customMutate: s => s.replaceAll('(- (car minpt) offd)', '(car minpt)').replaceAll('(+ (car maxpt) offd)', '(car maxpt)') },
  { cmd: 'BLKZERO', desc: 'Fail to move source geometry & insert to layer 0', customMutate: s => s.replaceAll('"_LA" "0"', '"_LA" "C-TEMP"') },
  { cmd: 'COLBBB', desc: 'Set block entities to color 1 instead of ByBlock (0)', customMutate: s => s.replaceAll('(cons 62 0)', '(cons 62 1)') },
  { cmd: 'PSCTB', desc: 'Write wrong CTB stylesheet name', customMutate: s => s.replace('(list lay nm)', '(list lay "WRONG.ctb")') },
  { cmd: 'PSFR', desc: 'Skip Paper Space layouts instead of skipping Model', find: '(/= (strcase (vla-get-Name lo)) "MODEL")', replace: '(= (strcase (vla-get-Name lo)) "MODEL")' },
  { cmd: 'FLAYFREEZE', desc: 'Thaw instead of Freeze', find: '"_F"', replace: '"_T"' },
  { cmd: 'LCAPS', desc: 'Lowercase layer names instead of uppercase', customMutate: s => s.replace(/\(strcase\s+([^)\s]+)\)/g, '(strcase $1 T)') },
  { cmd: 'CPLAN', desc: 'Negate Z rotation angle', find: '(command "_.UCS" "_Z" ang)', replace: '(command "_.UCS" "_Z" (- ang))' },
  { cmd: 'FINDSEL', desc: 'Drop sssetfirst call (leaves nothing selected)', find: '(sssetfirst nil ssout)', replace: '(princ)' },
  { cmd: 'QTYBASE', desc: 'Drop Workbook XML header write', customMutate: s => s.replace(/Workbook/g, 'BrokenRoot') },
  // 20 additional mutations across all 8 suites (50 total!)
  { cmd: 'TQSELA', desc: 'Drop sssetfirst so text selection is never highlighted', find: '(sssetfirst nil ss)', replace: '(princ)' },
  { cmd: 'HQSELA', desc: 'Drop sssetfirst so hatch selection is never highlighted', find: '(sssetfirst nil ss)', replace: '(princ)' },
  { cmd: 'PLQSELA', desc: 'Drop sssetfirst so polyline selection is never highlighted', find: '(sssetfirst nil ss)', replace: '(princ)' },
  { cmd: 'ARCQSEL', desc: 'Drop sssetfirst so arc selection is never highlighted', find: '(sssetfirst nil ss)', replace: '(princ)' },
  { cmd: 'FLAYTHAW', desc: 'Freeze instead of Thaw', find: '"_T"', replace: '"_F"' },
  { cmd: 'FLAYRENAME', desc: 'Skip _-RENAME command so layers stay unrenamed', find: '(command "._-RENAME" "_LA" old new)', replace: '(princ)' },
  { cmd: 'NOPLOTLAYFRZ', desc: 'Thaw instead of Freeze matching no-plot layers', find: '"_F"', replace: '"_T"' },
  { cmd: 'ATT2M', desc: 'Skip creating MTEXT via entmakex/AddMText', customMutate: s => s.replaceAll('entmakex', 'list') },
  { cmd: 'CREP', desc: 'Drop entmod so target text is never replaced', customMutate: s => s.replaceAll("'entmod", "'list") },
  { cmd: 'UNWRAPTEXT', desc: 'Drop text width/MTEXT update', customMutate: s => s.replaceAll('vla-put-Width', 'vla-get-Width').replaceAll('entmod', 'list') },
  { cmd: 'MTEXT2MLEADER', desc: 'Skip MLEADER command creation', customMutate: s => s.replaceAll('"_.MLEADER"', '"_.REDRAW"') },
  { cmd: 'RROT', desc: 'Pass wrong angle 0 instead of pause to ROTATE', find: '(command "_.ROTATE" ss "" basept "_R" basept refpt pause)', replace: '(command "_.ROTATE" ss "" basept 0.0)' },
  { cmd: 'RSCALE', desc: 'Pass scale 1.0 instead of reference pause to SCALE', find: '(command "_.SCALE" ss "" basept "_R" basept refpt pause)', replace: '(command "_.SCALE" ss "" basept 1.0)' },
  { cmd: 'CURVETOSTRAIGHT', desc: 'Preserve non-zero bulge instead of zeroing curves', customMutate: s => s.replaceAll('(cons 42 0.0)', '(cons 42 0.5)') },
  { cmd: 'TWINOFFSET', desc: 'Drop entmakex so offset lines are never created', find: '(entmakex dxf)', replace: 'nil' },
  { cmd: 'SHARPCORNERS', desc: 'Skip entdel/entmod so rounded corners remain unchanged', customMutate: s => s.replaceAll('entmakex', 'list').replaceAll('entmod', 'list') },
  { cmd: 'MIDPOINTCONNECT', desc: 'Skip entmakex so connecting polyline is never created', find: '(entmakex dxf)', replace: 'nil' },
  { cmd: 'RADLEN', desc: 'Raise minimum radius threshold so R=15/20 curves are skipped', customMutate: s => s.replace('(setq *RTG-MIN-RADIUS* 3.0)', '(setq *RTG-MIN-RADIUS* 22.0)') },
  { cmd: 'VPUA', desc: 'Lock all viewports instead of unlocking all', customMutate: s => s.replaceAll(':vlax-false', ':vlax-true') },
  { cmd: 'VP2PL', desc: 'Skip creating boundary polyline via entmakex', customMutate: s => s.replaceAll('(entmakex', '(list') },
  { cmd: 'D2F', desc: 'Send to Back instead of Front', find: '(command "_.DRAWORDER" fss "" dir)', replace: '(command "_.DRAWORDER" fss "" "_Back")' },
  { cmd: 'BLOCKCAPS', desc: 'Lowercase block names instead of uppercase', find: '(strcase n)', replace: '(strcase n T)' }
];

// No extra overrides needed — all customMutate handlers defined inline above.

export async function runMutationSuite() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sds-autolisp-mut-'));
  const results = [];
  let caught = 0;

  try {
    for (const mut of MUTATIONS) {
      const srcPath = path.join(REPO_ROOT, 'public/downloads/autolisp/commands', `${mut.cmd}.lsp`);
      const orig = fs.readFileSync(srcPath, 'utf8');
      const mutated = mut.customMutate ? mut.customMutate(orig) : orig.replace(mut.find, mut.replace);
      if (mutated === orig) {
        results.push({ cmd: mut.cmd, desc: mut.desc, status: 'MUTATION_NOT_APPLIED', caught: false });
        continue;
      }
      const mutFile = path.join(tmpDir, `${mut.cmd}.mut.lsp`);
      fs.writeFileSync(mutFile, mutated, 'utf8');

      const spec = ALL_SPECS[mut.cmd];
      const db = loadFixture(spec.fixture || 'street-plan.dxf');
      const session = new AutoLispSession({ db, clockMs: FIXED_CLOCK_MS });
      let failed = false;
      let reason = '';
      try {
        await session.loadSource(fs.readFileSync(mutFile, 'utf8'), `${mut.cmd}.mut.lsp`);
        if (spec.setup) spec.setup(session, db);
        const cmdecho0 = db.getSysvar('CMDECHO');
        const answers = typeof spec.answers === 'function' ? spec.answers(session, db) : [];
        const res = await session.runCommand(mut.cmd, answers);
        if (res.status !== 'OK' || res.handledErrors.length > 0 || res.undoDepth !== 0 || db.getSysvar('CMDECHO') !== cmdecho0) {
          failed = true;
          reason = res.error?.message || res.handledErrors[0]?.message || `undoDepth=${res.undoDepth} cmdecho=${db.getSysvar('CMDECHO')}`;
        } else {
          spec.verify(res, session, db);
        }
      } catch (err) {
        failed = true;
        reason = err.message;
      }

      if (failed) caught++;
      results.push({ cmd: mut.cmd, desc: mut.desc, caught, okCaught: failed, reason: failed ? reason : 'SURVIVED (test did not catch mutation!)' });
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  const total = results.length;
  const catchRate = total > 0 ? Math.round((caught / total) * 1000) / 10 : 0;
  const summary = {
    totalMutations: total,
    caught,
    survived: total - caught,
    catchRatePercent: catchRate,
    results: results.map(r => ({ cmd: r.cmd, desc: r.desc, caught: r.okCaught ?? false, reason: r.reason }))
  };

  fs.mkdirSync(path.join(LAB_ROOT, 'results'), { recursive: true });
  fs.writeFileSync(path.join(LAB_ROOT, 'results/mutations.json'), JSON.stringify(summary, null, 2) + '\n');
  return summary;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const sum = await runMutationSuite();
  for (const r of sum.results) {
    console.log(`[${r.caught ? 'CAUGHT' : 'SURVIVED'}] ${r.cmd.padEnd(14)} — ${r.desc} (${r.reason})`);
  }
  console.log(`\nMutation Catch Rate: ${sum.caught}/${sum.totalMutations} (${sum.catchRatePercent}%)`);
  if (sum.survived > 0) process.exit(1);
}
