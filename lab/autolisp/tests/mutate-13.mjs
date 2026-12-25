#!/usr/bin/env node
/**
 * Multi-Seed One-Token Mutator dedicated to the 13 Driver Files (Round 5 Item #2).
 * Evaluates all 13 driver files across TEN FRESH SEEDS (default: 101..1010, or --seeds=...),
 * testing up to 8 diverse single-token mutations per file per seed (1,040 mutant runs across 10 seeds).
 * Reports per-seed rates, 10-seed average (target >= 80.0%), and lowest file (target >= 65.0%).
 * Runs build-kit/dynamic/DYNBUILD.lsp UNPATCHED (PR #233 merged to main); applies DYNBUILD patch
 * ONLY to the historical pre-root-migration-20261130/DYNBUILD.lsp snapshot.
 * Never edits any tracked LISP source file; runs all mutations in memory.
 * Writes: lab/autolisp/results/mutations-13.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ALL_SPECS, runCommandSpec, readRepoFile } from '../run.mjs';
import { testCadToolsFile, testDynBuildFile, applyDynbuildPatch } from './build-tool-specs.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LAB_ROOT = path.resolve(__dirname, '..');

const OP_SWAPS = {
  '=': '/=', '/=': '=',
  '<': '>', '>': '<',
  '<=': '>=', '>=': '<=',
  '+': '-', '-': '+',
  '*': '/', '/': '*',
  'AND': 'OR', 'OR': 'AND',
  'CAR': 'CADR', 'CADR': 'CAR'
};
const DROP_CALLS = new Set(['ENTMOD', 'SETVAR', 'SSSETFIRST', 'ENTDEL', 'ENTMAKEX', 'ENTMAKE']);

function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seededShuffle(arr, rng) {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function hashKey(seed, key) {
  let h = seed >>> 0;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}

function findMutationCandidates(src) {
  const candidates = [];
  const n = src.length;
  let i = 0;
  let line = 1;

  const findMatchingParen = (openIdx) => {
    let depth = 0, p = openIdx;
    while (p < n) {
      const ch = src[p];
      if (ch === ';') {
        if (src[p + 1] === '|') { p += 2; while (p < n - 1 && !(src[p] === '|' && src[p + 1] === ';')) p++; p += 2; continue; }
        while (p < n && src[p] !== '\n') p++;
        continue;
      }
      if (ch === '"') { p++; while (p < n && src[p] !== '"') { if (src[p] === '\\') p++; p++; } p++; continue; }
      if (ch === '(') depth++;
      else if (ch === ')') { depth--; if (depth === 0) return p; }
      p++;
    }
    return -1;
  };

  const skipWs = (p) => {
    while (p < n) {
      const ch = src[p];
      if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') { p++; continue; }
      if (ch === ';') { while (p < n && src[p] !== '\n') p++; continue; }
      break;
    }
    return p;
  };

  const readNextFormRange = (start) => {
    const p = skipWs(start);
    if (p >= n || src[p] === ')') return null;
    if (src[p] === '(') { const end = findMatchingParen(p); return end >= 0 ? [p, end + 1] : null; }
    if (src[p] === '"') { let q = p + 1; while (q < n && src[q] !== '"') { if (src[q] === '\\') q++; q++; } return [p, q + 1]; }
    if (src[p] === "'") { const inner = readNextFormRange(p + 1); return inner ? [p, inner[1]] : null; }
    let q = p;
    while (q < n && !/[\s();"']/.test(src[q])) q++;
    return [p, q];
  };

  while (i < n) {
    const ch = src[i];
    if (ch === '\n') { line++; i++; continue; }
    if (ch === ';') {
      if (src[i + 1] === '|') {
        i += 2;
        while (i < n - 1 && !(src[i] === '|' && src[i + 1] === ';')) { if (src[i] === '\n') line++; i++; }
        i += 2; continue;
      }
      while (i < n && src[i] !== '\n') i++;
      continue;
    }
    if (ch === '"') {
      i++;
      while (i < n && src[i] !== '"') { if (src[i] === '\\') i++; if (src[i] === '\n') line++; i++; }
      i++; continue;
    }
    if (ch === '(') {
      if (i > 0 && src[i - 1] === "'") {
        const end = findMatchingParen(i);
        if (end > i) { for (let k = i; k <= end; k++) if (src[k] === '\n') line++; i = end + 1; continue; }
      }
      let s = i + 1;
      while (s < n && (src[s] === ' ' || src[s] === '\t')) s++;
      let e = s;
      while (e < n && !/[\s();"']/.test(src[e])) e++;
      const tok = src.slice(s, e);
      const up = tok.toUpperCase();
      if (up === '/') {
        const beforeCtx = src.slice(Math.max(0, i - 120), i);
        if (/\(\s*(?:defun(?:-q)?\s+[^\s()]+|lambda)\s*$/i.test(beforeCtx)) { i++; continue; }
      }
      if (OP_SWAPS[up]) {
        const rep = OP_SWAPS[up];
        const kind = (up === 'AND' || up === 'OR') ? 'logic-swap'
          : (up === 'CAR' || up === 'CADR') ? 'accessor-swap'
          : (['+', '-', '*', '/'].includes(up) ? 'arith-swap' : 'cmp-swap');
        candidates.push({ kind, line, start: s, end: e, before: tok, after: rep });
      } else if (up === 'IF') {
        const condRange = readNextFormRange(e);
        if (condRange) {
          const condSrc = src.slice(condRange[0], condRange[1]);
          candidates.push({
            kind: 'if-negate', line, start: condRange[0], end: condRange[1],
            before: condSrc.slice(0, 60), after: `(not ${condSrc.slice(0, 54)})`,
            replacement: `(not ${condSrc})`
          });
        }
      } else if (DROP_CALLS.has(up) || up.startsWith('VLA-PUT-')) {
        const closeIdx = findMatchingParen(i);
        if (closeIdx > i) {
          const formSrc = src.slice(i, closeIdx + 1);
          candidates.push({
            kind: `drop-${up.startsWith('VLA-PUT-') ? 'vla-put' : up.toLowerCase()}`,
            line, start: i, end: closeIdx + 1,
            before: formSrc.slice(0, 72).replace(/\s+/g, ' '), after: 'nil', replacement: 'nil'
          });
        }
      }
    }
    i++;
  }
  return candidates;
}

function selectMutations(candidates, rng, limit = 8) {
  if (candidates.length <= limit) return seededShuffle(candidates, rng);
  const byKind = new Map();
  for (const c of candidates) {
    if (!byKind.has(c.kind)) byKind.set(c.kind, []);
    byKind.get(c.kind).push(c);
  }
  const kinds = seededShuffle([...byKind.keys()], rng);
  for (const k of kinds) byKind.set(k, seededShuffle(byKind.get(k), rng));
  const picked = [];
  const used = new Set();
  let round = 0;
  while (picked.length < limit) {
    let added = false;
    for (const k of kinds) {
      const list = byKind.get(k);
      if (round < list.length) {
        const c = list[round];
        const key = `${c.start}:${c.end}:${c.kind}`;
        if (!used.has(key)) { used.add(key); picked.push(c); added = true; if (picked.length >= limit) break; }
      }
    }
    if (!added) break;
    round++;
  }
  return picked;
}

const TARGETS_13 = [
  { id: 1, key: 'CB', file: 'public/downloads/autolisp/commands/CB.lsp', mode: 'single', limit: 8 },
  { id: 2, key: 'RB', file: 'public/downloads/autolisp/commands/RB.lsp', mode: 'single', limit: 8 },
  { id: 3, key: 'DSTTREE', file: 'public/downloads/autolisp/commands/DSTTREE.lsp', mode: 'single', limit: 8 },
  { id: 4, key: 'DYNROTBLOCK', file: 'public/downloads/autolisp/commands/DYNROTBLOCK.lsp', mode: 'single', limit: 8 },
  { id: 5, key: 'EXPLAYALL', file: 'public/downloads/autolisp/commands/EXPLAYALL.lsp', mode: 'single', limit: 8 },
  { id: 6, key: 'XRESETLAYERS', file: 'public/downloads/autolisp/commands/XRESETLAYERS.lsp', mode: 'single', limit: 8 },
  { id: 7, key: 'XRL', file: 'public/downloads/autolisp/commands/XRL.lsp', mode: 'single', limit: 8 },
  { id: 8, key: 'XRLA', file: 'public/downloads/autolisp/commands/XRLA.lsp', mode: 'single', limit: 8 },
  { id: 9, key: 'EASYWORKFLOW', file: 'public/downloads/autolisp/EASYWORKFLOW.lsp', mode: 'suite-wf', limit: 8 },
  { id: 10, key: 'CAD-TOOLS', file: 'build-kit/dynamic/CAD-TOOLS.lsp', mode: 'cad-tools', limit: 8 },
  { id: 11, key: 'DYNBUILD', file: 'build-kit/dynamic/DYNBUILD.lsp', mode: 'dynbuild-live', limit: 8 },
  { id: 12, key: 'CAD-TOOLS-PRE', file: 'data/reference/pre-root-migration-20261130/CAD-TOOLS.lsp', mode: 'cad-tools', limit: 8 },
  { id: 13, key: 'DYNBUILD-PRE', file: 'data/reference/pre-root-migration-20261130/DYNBUILD.lsp', mode: 'dynbuild-pre', limit: 8 }
];

const DEFAULT_SEEDS = [101, 202, 303, 404, 505, 606, 707, 808, 909, 1010];
const seedArg = process.argv.find(a => a.startsWith('--seeds='));
const noWrite = process.argv.includes('--no-write');
const SEEDS = seedArg
  ? seedArg.slice('--seeds='.length).split(',').map(s => Number(s.trim())).filter(Number.isFinite)
  : DEFAULT_SEEDS;

const catalog = JSON.parse(fs.readFileSync(path.join(LAB_ROOT, 'data/catalog.json'), 'utf8'));
const wfCmds = catalog.filter(c => c.suite === 'EASYWORKFLOW').map(c => c.command);

const perFile = {};
const perSeedTotals = SEEDS.map(s => ({ seed: s, caught: 0, total: 0, catchRatePct: 0 }));

// Memoize mutant outcomes per (file, start, end, rep) so duplicate picks across 10 seeds execute once cleanly!
let grandCaught = 0, grandTotal = 0;

for (const t of TARGETS_13) {
  let src = readRepoFile(t.file);
  if (t.mode === 'dynbuild-pre') src = applyDynbuildPatch(src);

  const runTarget = async (code) => {
    if (t.mode === 'single') return await runCommandSpec(t.key, t.file, ALL_SPECS[t.key], { sourceOverride: code });
    if (t.mode === 'suite-wf') {
      for (const subCmd of wfCmds) {
        if (!ALL_SPECS[subCmd]) continue;
        const r = await runCommandSpec(subCmd, t.file, ALL_SPECS[subCmd], { sourceOverride: code });
        if (r.status !== 'PASS') return { status: r.status, reason: `${subCmd} ${r.status}: ${r.reason || ''}` };
      }
      // Also exercise the EASYWORKFLOW / EASYWF suite menu launcher itself (numeric dispatch, alias, invalid, blank exit)!
      const menuSpec = {
        fixture: 'empty-model.dxf',
        setup: (s, db) => { db.setUcs([10, 20, 0], [0, 1, 0], [-1, 0, 0]); },
        answers: () => [{ value: '6' }], // #6 = CWORLD -> resets rotated UCS to World!
        verify: (res, s, db) => {
          const u = db.getUcs();
          if (Math.abs(u.org[0]) > 1e-6 || Math.abs(u.xdir[0] - 1) > 1e-6) throw new Error('EASYWORKFLOW #6 failed to dispatch CWORLD');
          if (!res.output.includes('EASYWORKFLOW  |  WORKFLOW TOOLS')) throw new Error('Missing EASYWORKFLOW menu header');
        },
        extraScenarios: [
          {
            name: 'alias-cwcs-and-invalid-menu-item',
            fixture: 'empty-model.dxf',
            command: 'EASYWF',
            setup: (s, db) => { db.setUcs([5, 5, 0], [0, 1, 0], [-1, 0, 0]); },
            answers: () => [{ value: 'CWCS' }],
            verify: (res, s, db) => {
              if (Math.abs(db.getUcs().org[0]) > 1e-6) throw new Error('EASYWF alias CWCS failed to reset UCS');
            }
          },
          {
            name: 'invalid-menu-choice',
            fixture: 'empty-model.dxf',
            answers: () => [{ value: 'NOPE99' }],
            verify: (res) => {
              if (!res.output.includes('is not on the EASYWORKFLOW menu')) throw new Error(`Expected invalid menu warning: ${res.output}`);
            }
          },
          {
            name: 'blank-menu-exit-and-all-suite-aliases',
            fixture: 'empty-model.dxf',
            answers: () => [{ value: '' }],
            verify: (res) => {
              if (res.output.includes('is not on the EASYWORKFLOW menu')) throw new Error('Blank Enter must exit cleanly');
            }
          },
          {
            name: 'suite-alias-ela-explayall',
            fixture: 'empty-model.dxf',
            command: 'ELA',
            setup: (s, db) => {
              db.setSysvar('DWGNAME', 'alias.dwg');
              db.addEntity([[0, 'TEXT'], [8, '0'], [10, [1, 1, 0]], [40, 1], [1, 'AL']], { space: 'Layout1' });
            },
            answers: () => [],
            verify: (res, s) => {
              if (!s.vfs.exists('C:\\SDS_VFS\\WORK\\Layouts\\alias-Layout1.dwg')) throw new Error('ELA alias failed to export layout');
            }
          },
          {
            name: 'suite-alias-reloadlisp',
            fixture: 'empty-model.dxf',
            command: 'RELOADLISP',
            setup: (s) => {
              s.vfs.mkdir('C:\\SDS_VFS\\LISP_AL');
              s.envVars.set('LISPY_FOLDER', 'C:\\SDS_VFS\\LISP_AL');
              s.envVars.set('LISPY_HOURS', '4.0');
              s.envVars.set('LISPY_SUBFOLDERS', '0');
              s.envVars.set('LISPY_SAVE', '0');
              s.vfs.writeFile('C:\\SDS_VFS\\LISP_AL\\a.lsp', '(setq *al-ok* 7)\n', s.vfs.nowMs() - 60000);
            },
            answers: () => [],
            verify: (res, s) => {
              if (s.evaluator.getSymbol('*AL-OK*').value !== 7) throw new Error('RELOADLISP alias failed to load a.lsp');
            }
          }
        ]
      };
      const mr = await runCommandSpec('EASYWORKFLOW', t.file, menuSpec, { sourceOverride: code });
      if (mr.status !== 'PASS') return { status: mr.status, reason: `EASYWORKFLOW menu ${mr.status}: ${mr.reason || ''}` };
      return { status: 'PASS', reason: 'all EASYWORKFLOW commands + menu launcher passed' };
    }
    if (t.mode === 'cad-tools') return await testCadToolsFile(t.file, { sourceOverride: code });
    if (t.mode === 'dynbuild-live' || t.mode === 'dynbuild-pre') {
      return await testDynBuildFile(t.file, { sourceOverride: code, usePatch: false, runFull49: false });
    }
    throw new Error(`Unknown mode ${t.mode}`);
  };

  const baseline = await runTarget(src);
  if (baseline.status !== 'PASS') {
    throw new Error(`BASELINE FAILED for ${t.key} (${t.file}): ${baseline.status} — ${baseline.reason}`);
  }

  const candidates = findMutationCandidates(src);
  const cache = new Map();
  let fileCaught = 0, fileTotal = 0;
  const bySeed = [];

  for (let si = 0; si < SEEDS.length; si++) {
    const seed = SEEDS[si];
    const chosen = selectMutations(candidates, mulberry32(hashKey(seed, t.key)), t.limit);
    let sc = 0;
    for (const m of chosen) {
      const rep = m.replacement !== undefined ? m.replacement : m.after;
      const ck = `${m.start}:${m.end}:${rep}`;
      let outcome = cache.get(ck);
      if (!outcome) {
        const mutated = src.slice(0, m.start) + rep + src.slice(m.end);
        let isCaught = false, reason = '';
        try {
          const r = await runTarget(mutated);
          if (r.status !== 'PASS') { isCaught = true; reason = `${r.status}: ${(r.reason || '').slice(0, 120)}`; }
          else reason = 'SURVIVED';
        } catch (err) {
          isCaught = true;
          reason = `THREW: ${err.message.slice(0, 120)}`;
        }
        outcome = { isCaught, reason };
        cache.set(ck, outcome);
      }
      if (outcome.isCaught) sc++;
    }
    fileCaught += sc;
    fileTotal += chosen.length;
    perSeedTotals[si].caught += sc;
    perSeedTotals[si].total += chosen.length;
    bySeed.push({ seed, caught: sc, total: chosen.length, catchRatePct: chosen.length ? Math.round((sc / chosen.length) * 1000) / 10 : 0 });
  }

  grandCaught += fileCaught;
  grandTotal += fileTotal;
  const avgPct = fileTotal ? Math.round((fileCaught / fileTotal) * 1000) / 10 : 0;
  const minSeedPct = Math.min(...bySeed.map(x => x.catchRatePct));
  const maxSeedPct = Math.max(...bySeed.map(x => x.catchRatePct));
  perFile[t.file] = {
    id: t.id, key: t.key, file: t.file,
    caught: fileCaught, total: fileTotal, catchRatePct: avgPct,
    minSeedPct, maxSeedPct, uniqueMutantsTested: cache.size, candidatePool: candidates.length,
    bySeed
  };
  console.log(`[${String(t.id).padStart(2)}/13] ${t.key.padEnd(14)} ${String(fileCaught).padStart(2)}/${fileTotal} (${String(avgPct).padStart(5)}%)  [seed range: ${minSeedPct}%..${maxSeedPct}%, unique=${cache.size}/${candidates.length}]`);
}

for (const ps of perSeedTotals) {
  ps.catchRatePct = ps.total ? Math.round((ps.caught / ps.total) * 1000) / 10 : 0;
}
const overallAvgPct = grandTotal ? Math.round((grandCaught / grandTotal) * 1000) / 10 : 0;
const fileRows = Object.values(perFile);
const lowestFile = fileRows.reduce((best, r) => (r.catchRatePct < best.catchRatePct ? r : best), fileRows[0]);
const meetsTarget = overallAvgPct >= 80.0 && lowestFile.catchRatePct >= 65.0;

const report = {
  seeds: SEEDS,
  seedCount: SEEDS.length,
  generatedAt: new Date().toISOString(),
  target: { averagePct: 80.0, lowestFilePct: 65.0 },
  meetsTarget,
  totals: {
    caught: grandCaught,
    total: grandTotal,
    catchRatePct: overallAvgPct,
    averagePct: overallAvgPct,
    lowestFile: { key: lowestFile.key, file: lowestFile.file, catchRatePct: lowestFile.catchRatePct, caught: lowestFile.caught, total: lowestFile.total }
  },
  perSeed: perSeedTotals,
  perFile
};

if (!noWrite) {
  fs.writeFileSync(path.join(LAB_ROOT, 'results/mutations-13.json'), JSON.stringify(report, null, 2) + '\n');
}
console.log(`\n=== 13-FILE 10-SEED MUTATION SUMMARY ===`);
console.log(`Seeds (${SEEDS.length}): ${SEEDS.join(', ')}`);
console.log(`Per-seed rates: ${perSeedTotals.map(s => `${s.seed}=${s.catchRatePct}%`).join(' | ')}`);
console.log(`10-Seed Average: ${grandCaught}/${grandTotal} (${overallAvgPct}%) [target >= 80.0%]`);
console.log(`Lowest File:     ${lowestFile.key} (${lowestFile.caught}/${lowestFile.total} = ${lowestFile.catchRatePct}%) [target >= 65.0%]`);
console.log(`Gate:            ${meetsTarget ? 'PASS' : 'FAIL'}`);
if (!meetsTarget) process.exit(1);
