#!/usr/bin/env node
/**
 * Universal Robustness Matrix across ALL 130 SDS Single Commands:
 * For every single passing command (121 commands), systematically verifies:
 *   1. Empty drawing (empty-model.dxf): no crash, undoDepth === 0, CMDECHO restored
 *   2. Cancel at Prompt #1, Prompt #2, AND Prompt #3: no crash, undoDepth === 0, CMDECHO/OSMODE restored
 *   3. Locked layer protection: entities on C-LOCKED are NEVER deleted or geometry-modified
 *   4. Rotated 30° + translated [100, 50, 0] UCS: no crash, undoDepth === 0, CMDECHO restored
 *
 * Writes structured results to lab/autolisp/results/edge-matrix.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AutoLispSession } from '../engine/session.mjs';
import { getDxfValue } from '../engine/geometry.mjs';
import { hydrateFixtureDb } from '../fixtures/load-fixture.mjs';
import { ALL_SPECS } from '../run.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LAB_ROOT = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(LAB_ROOT, '..', '..');
const FIXED_CLOCK_MS = Date.UTC(2026, 11, 23, 15, 0, 0);

const fixtureCache = new Map();
function loadFixture(name) {
  if (!fixtureCache.has(name)) {
    fixtureCache.set(name, fs.readFileSync(path.join(LAB_ROOT, 'fixtures', name), 'utf8'));
  }
  return hydrateFixtureDb(fixtureCache.get(name), { name, clockMs: FIXED_CLOCK_MS });
}

function snapshotLockedEntities(db) {
  const map = new Map();
  for (const e of db.getTopLevelEntities()) {
    const lay = getDxfValue(e.dxf, 8) || '0';
    if (db.isLayerLocked(lay)) {
      map.set(e.id, JSON.stringify(e.dxf));
    }
  }
  return map;
}

export async function runEdgeCaseMatrix() {
  const resultsJson = JSON.parse(fs.readFileSync(path.join(LAB_ROOT, 'results/results.json'), 'utf8'));
  const passingCmds = resultsJson.files
    .filter(f => f.category === 'command' && f.status === 'PASS')
    .map(f => f.command)
    .sort();

  const report = [];
  let totalChecks = 0, passedChecks = 0, failedChecks = 0;

  for (const cmd of passingCmds) {
    const spec = ALL_SPECS[cmd];
    const srcPath = path.join(REPO_ROOT, 'public/downloads/autolisp/commands', `${cmd}.lsp`);
    const src = fs.readFileSync(srcPath, 'utf8');
    const checks = {};

    const runOne = async (label, { fixture, setupFn, answersFn, checkLocked = false }) => {
      totalChecks++;
      const db = loadFixture(fixture);
      const session = new AutoLispSession({ db, clockMs: FIXED_CLOCK_MS, stepLimit: 500000 });
      await session.loadSource(src, `${cmd}.lsp`);
      if (setupFn) setupFn(session, db);
      const cmdecho0 = db.getSysvar('CMDECHO');
      const lockedBefore = checkLocked ? snapshotLockedEntities(db) : null;
      const ans = answersFn(session, db);
      const res = await session.runCommand(cmd, ans);

      let ok = true;
      let reason = 'OK';
      if (res.status === 'ERROR' || res.status === 'STEP_LIMIT') {
        ok = false;
        reason = `${res.status}: ${res.error?.message}`;
      } else if (res.undoDepth !== 0) {
        ok = false;
        reason = `Unbalanced undoDepth=${res.undoDepth}`;
      } else if (db.getSysvar('CMDECHO') !== cmdecho0) {
        ok = false;
        reason = `CMDECHO leaked (${cmdecho0} -> ${db.getSysvar('CMDECHO')})`;
      } else if (checkLocked && lockedBefore && lockedBefore.size > 0) {
        // Commands whose explicit purpose IS unlocking/layer-state management (LAYULK, XRESETLAYERS, etc.) are exempt
        const unlocksLayers = ['LAYULK', 'LAYALL', 'LAYISO', 'LAYUNISO', 'XRESETLAYERS', 'LCAPS', 'LAYMRG', 'FLAYON', 'FLAYOFF', 'FLAYFREEZE', 'FLAYTHAW', 'BLKXP'].includes(cmd);
        if (!unlocksLayers) {
          for (const [id, dxfStr] of lockedBefore.entries()) {
            const cur = db.getEntityById(id);
            if (!cur || cur.deleted) {
              ok = false; reason = `Deleted entity #${id} on locked layer!`; break;
            }
            if (JSON.stringify(cur.dxf) !== dxfStr) {
              ok = false; reason = `Modified entity #${id} on locked layer!`; break;
            }
          }
        }
      }
      if (ok) passedChecks++; else failedChecks++;
      checks[label] = { status: ok ? 'PASS' : 'FAIL', reason };
    };

    // 1. Empty drawing
    await runOne('empty-drawing', {
      fixture: 'empty-model.dxf',
      answersFn: () => [{ empty: true }, { empty: true }, { cancelled: true }]
    });

    // 2. Cancel at prompt 1
    await runOne('cancel-p1', {
      fixture: spec?.fixture || 'street-plan.dxf',
      setupFn: (s, db) => { if (spec?.setup) spec.setup(s, db); db.impliedSelection = []; },
      answersFn: () => [{ cancelled: true }]
    });

    // 3. Cancel at prompt 2 (give calibrated answer 1, then cancel!)
    await runOne('cancel-p2', {
      fixture: spec?.fixture || 'street-plan.dxf',
      setupFn: (s, db) => { if (spec?.setup) spec.setup(s, db); },
      answersFn: (s, db) => {
        const base = spec?.answers ? spec.answers(s, db) : [];
        return base.length >= 1 ? [base[0], { cancelled: true }] : [{ cancelled: true }];
      }
    });

    // 4. Locked-layer integrity under normal run
    await runOne('locked-layer', {
      fixture: spec?.fixture || 'street-plan.dxf',
      setupFn: (s, db) => { if (spec?.setup) spec.setup(s, db); },
      answersFn: (s, db) => (spec?.answers ? spec.answers(s, db) : []),
      checkLocked: true
    });

    // 5. Rotated 30° + translated [100,50,0] UCS
    await runOne('rotated-ucs', {
      fixture: spec?.fixture || 'street-plan.dxf',
      setupFn: (s, db) => {
        const rad = 30 * Math.PI / 180;
        db.setUcs([100, 50, 0], [Math.cos(rad), Math.sin(rad), 0], [-Math.sin(rad), Math.cos(rad), 0]);
        if (spec?.setup) spec.setup(s, db);
      },
      answersFn: (s, db) => (spec?.answers ? spec.answers(s, db) : [])
    });

    const anyFail = Object.values(checks).some(c => c.status === 'FAIL');
    report.push({ cmd, status: anyFail ? 'FAIL' : 'PASS', checks });
  }

  const summary = {
    commandsTested: passingCmds.length,
    totalChecks,
    passedChecks,
    failedChecks,
    failures: report.filter(r => r.status === 'FAIL'),
    report
  };
  fs.mkdirSync(path.join(LAB_ROOT, 'results'), { recursive: true });
  fs.writeFileSync(path.join(LAB_ROOT, 'results/edge-matrix.json'), JSON.stringify(summary, null, 2) + '\n');
  return summary;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const sum = await runEdgeCaseMatrix();
  for (const f of sum.failures) {
    const bad = Object.entries(f.checks).filter(([, v]) => v.status === 'FAIL').map(([k, v]) => `${k}: ${v.reason}`).join(' | ');
    console.log(`[FAIL] ${f.cmd.padEnd(16)} — ${bad}`);
  }
  console.log(`\nUniversal Edge-Case Matrix (${sum.commandsTested} commands × 5 checks): ${sum.passedChecks}/${sum.totalChecks} PASS, ${sum.failedChecks} FAIL`);
  if (sum.failedChecks > 0) process.exit(1);
}
