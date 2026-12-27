#!/usr/bin/env node
/**
 * Offline regression runner for the permissively licensed (MIT / Apache-2.0 / Unlicense)
 * third-party open-source AutoLISP files redistributed in ./redistributable/.
 * Runs strictly in the isolated emulator sandbox (zero network, zero host FS, zero shell).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AutoLispSession } from '../engine/session.mjs';
import { hydrateFixtureDb } from '../fixtures/load-fixture.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REDIST_DIR = path.join(__dirname, 'redistributable');
const LAB_ROOT = path.resolve(__dirname, '..');
const STREET_DXF = fs.readFileSync(path.join(LAB_ROOT, 'fixtures', 'street-plan.dxf'), 'utf8');

function createDb() {
  const db = hydrateFixtureDb(STREET_DXF, { name: 'street-plan.dxf' });
  db.clockMs = new Date(2026, 11, 23, 14, 30, 0).getTime();
  db.addEntity([[0, 'CIRCLE'], [8, 'C-CURB'], [10, [60, 40, 0]], [40, 8.0]]);
  db.addEntity([[0, 'DIMENSION'], [8, 'C-ANNO-TEXT'], [70, 33], [13, [0, 0, 0]], [14, [20, 0, 0]], [10, [10, -5, 0]], [11, [10, -5, 0]], [42, 20.0], [1, '']]);
  return db;
}

function createHost(db) {
  let pc = 0;
  return {
    async prompt(req) {
      pc++;
      if (pc > 16) return { empty: true };
      const all = db.getTopLevelEntities();
      const pick = t => all.find(e => e.dxf[0]?.[1] === t) || all[0];
      if (req.kind === 'SSGET') return pc > 10 ? { empty: true } : { ids: all.map(e => e.id) };
      if (req.kind === 'ENTSEL' || req.kind === 'NENTSEL') {
        if (pc > 10) return { enter: true };
        const pr = (req.prompt || '').toLowerCase();
        const t = /text|mtext/.test(pr) ? (all.find(e => ['TEXT', 'MTEXT'].includes(e.dxf[0]?.[1])) || all[0]) :
                  /circ/.test(pr) ? pick('CIRCLE') :
                  /block|insert/.test(pr) ? pick('INSERT') :
                  /dim/.test(pr) ? pick('DIMENSION') : pick('LWPOLYLINE');
        return { id: t.id, point: [20, 10, 0] };
      }
      if (req.kind === 'GETPOINT' || req.kind === 'GETCORNER') {
        return { point: [[0, 0, 0], [30, 0, 0], [30, 20, 0], [0, 20, 0]][(pc - 1) % 4] };
      }
      if (req.kind === 'GETDIST' || req.kind === 'GETREAL') return { value: 10.0 };
      if (req.kind === 'GETINT') return { value: 2 };
      if (req.kind === 'GETANGLE' || req.kind === 'GETORIENT') return { value: 0.7853981633974483 };
      if (req.kind === 'GETKWORD') return req.initget?.keywords?.length ? { keyword: req.initget.keywords[0] } : { empty: true };
      if (req.kind === 'GETSTRING') {
        if (/\blayers?\b/i.test(req.prompt || '')) return { value: 'C-CURB' };
        return { value: 'TEST' };
      }
      return { empty: true };
    }
  };
}

const index = JSON.parse(fs.readFileSync(path.join(REDIST_DIR, 'index.json'), 'utf8'));
let passed = 0;
let failed = 0;

for (const item of index.files) {
  const src = fs.readFileSync(path.join(REDIST_DIR, item.file), 'utf8');
  const db = createDb();
  const session = new AutoLispSession({ db, stepLimit: 150000 });
  session.host = createHost(db);
  try {
    await session.loadSource(src, item.file);
    const res = await session.runCommand(item.command);
    const diffCount = res.diff.added.length + res.diff.modified.length + res.diff.deleted.length;
    const outLen = (res.output || '').trim().length;
    const ok = res.status === 'OK' &&
      (res.unsupportedEncountered || []).length === 0 &&
      session.db.undoDepth === 0 &&
      (diffCount > 0 || outLen > 20);
    if (ok) {
      passed++;
      console.log(`[PASS] ${item.file.padEnd(32)} (${item.license.padEnd(10)}) :: ${item.command.padEnd(20)} diff=${diffCount}, out=${outLen}ch`);
    } else {
      failed++;
      console.error(`[FAIL] ${item.file} :: ${item.command} -> status=${res.status} err=${res.error?.message || ''}`);
    }
  } catch (err) {
    failed++;
    console.error(`[FAIL] ${item.file} :: ${item.command} -> ${err.message}`);
  }
}

console.log(`\nRedistributable Open-Source Benchmark: ${passed}/${index.files.length} PASS, ${failed} FAIL`);
if (failed > 0) process.exit(1);
