#!/usr/bin/env node
/**
 * Seeded, Repeatable Random One-Token Mutator (Round 2 Item #1).
 * Generates up to 8 realistic single-token code mutations per passing command:
 *   - Swapped relational/arithmetic operators (= <-> /=, < <-> >, <= <-> >=, + <-> -, * <-> /)
 *   - Swapped logical operators (and <-> or)
 *   - Negated (if <cond> ...) -> (if (not <cond>) ...)
 *   - Swapped list accessors (car <-> cadr)
 *   - Dropped side-effect calls (entmod, setvar, sssetfirst, entdel, entmakex, vla-put-*) -> nil
 *
 * Runs each mutated copy in-memory against the command's calibrated spec (never touches source files!).
 * Writes: lab/autolisp/results/random-mutations.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ALL_SPECS, runCommandSpec, runEdgeCases, readRepoFile } from '../run.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LAB_ROOT = path.resolve(__dirname, '..');

const DEFAULT_SEED = 20261223;
const MAX_PER_CMD = 8;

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

const OP_SWAPS = {
  '=': '/=', '/=': '=',
  '<': '>', '>': '<',
  '<=': '>=', '>=': '<=',
  '+': '-', '-': '+',
  '*': '/', '/': '*',
  'AND': 'OR', 'OR': 'AND',
  'CAR': 'CADR', 'CADR': 'CAR'
};

const DROP_CALLS = new Set([
  'ENTMOD', 'SETVAR', 'SSSETFIRST', 'ENTDEL', 'ENTMAKEX', 'ENTMAKE'
]);

/**
 * Scan AutoLISP source outside strings and comments to find balanced head-position mutation candidates.
 */
function findMutationCandidates(src) {
  const candidates = [];
  const n = src.length;
  let i = 0;
  let line = 1;

  function findMatchingParen(openIdx) {
    let depth = 0;
    let p = openIdx;
    while (p < n) {
      const ch = src[p];
      if (ch === ';') {
        if (src[p + 1] === '|') {
          p += 2;
          while (p < n - 1 && !(src[p] === '|' && src[p + 1] === ';')) p++;
          p += 2;
          continue;
        }
        while (p < n && src[p] !== '\n') p++;
        continue;
      }
      if (ch === '"') {
        p++;
        while (p < n && src[p] !== '"') {
          if (src[p] === '\\') p++;
          p++;
        }
        p++;
        continue;
      }
      if (ch === '(') depth++;
      else if (ch === ')') {
        depth--;
        if (depth === 0) return p;
      }
      p++;
    }
    return -1;
  }

  function skipWsAndComments(p) {
    while (p < n) {
      const ch = src[p];
      if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') { p++; continue; }
      if (ch === ';') {
        if (src[p + 1] === '|') {
          p += 2;
          while (p < n - 1 && !(src[p] === '|' && src[p + 1] === ';')) p++;
          p += 2;
          continue;
        }
        while (p < n && src[p] !== '\n') p++;
        continue;
      }
      break;
    }
    return p;
  }

  function readNextFormRange(start) {
    const p = skipWsAndComments(start);
    if (p >= n || src[p] === ')') return null;
    if (src[p] === '(') {
      const end = findMatchingParen(p);
      return end >= 0 ? [p, end + 1] : null;
    }
    if (src[p] === '"') {
      let q = p + 1;
      while (q < n && src[q] !== '"') { if (src[q] === '\\') q++; q++; }
      return [p, q + 1];
    }
    if (src[p] === "'") {
      const inner = readNextFormRange(p + 1);
      return inner ? [p, inner[1]] : null;
    }
    let q = p;
    while (q < n && !/[\s();"']/.test(src[q])) q++;
    return [p, q];
  }

  while (i < n) {
    const ch = src[i];
    if (ch === '\n') { line++; i++; continue; }
    if (ch === ';') {
      if (src[i + 1] === '|') {
        i += 2;
        while (i < n - 1 && !(src[i] === '|' && src[i + 1] === ';')) {
          if (src[i] === '\n') line++;
          i++;
        }
        i += 2;
        continue;
      }
      while (i < n && src[i] !== '\n') i++;
      continue;
    }
    if (ch === '"') {
      i++;
      while (i < n && src[i] !== '"') {
        if (src[i] === '\\') i++;
        if (src[i] === '\n') line++;
        i++;
      }
      i++;
      continue;
    }

    if (ch === '(') {
      // Skip quoted lists like '((0 . "LINE"))
      if (i > 0 && src[i - 1] === "'") {
        const end = findMatchingParen(i);
        if (end > i) {
          for (let k = i; k <= end; k++) if (src[k] === '\n') line++;
          i = end + 1;
          continue;
        }
      }
      // Read head symbol right after '('
      let s = i + 1;
      while (s < n && (src[s] === ' ' || src[s] === '\t')) s++;
      let e = s;
      while (e < n && !/[\s();"']/.test(src[e])) e++;
      const tok = src.slice(s, e);
      const up = tok.toUpperCase();

      // Skip defun/defun-q/lambda parameter lists like (defun foo ( / a b) ...) so '/' is not mistaken for division!
      if (up === '/') {
        const beforeCtx = src.slice(Math.max(0, i - 120), i);
        if (/\(\s*(?:defun(?:-q)?\s+[^\s()]+|lambda)\s*$/i.test(beforeCtx)) {
          i++;
          continue;
        }
      }

      if (OP_SWAPS[up]) {
        const rep = OP_SWAPS[up];
        // Avoid swapping unary (- x) to (+ x) where it may still be subtle? Keep it — it's real!
        // Avoid swapping (/ ...) inside parameter lists (defun foo (a / b)) -> checked because tok would be after '('!
        const kind = (up === 'AND' || up === 'OR') ? 'logic-swap'
          : (up === 'CAR' || up === 'CADR') ? 'accessor-swap'
          : (['+', '-', '*', '/'].includes(up) ? 'arith-swap' : 'cmp-swap');
        candidates.push({
          kind,
          line,
          start: s,
          end: e,
          before: tok,
          after: rep
        });
      } else if (up === 'IF') {
        const condRange = readNextFormRange(e);
        if (condRange) {
          const condSrc = src.slice(condRange[0], condRange[1]);
          candidates.push({
            kind: 'if-negate',
            line,
            start: condRange[0],
            end: condRange[1],
            before: condSrc.slice(0, 60),
            after: `(not ${condSrc.slice(0, 54)})`,
            replacement: `(not ${condSrc})`
          });
        }
      } else if (DROP_CALLS.has(up) || up.startsWith('VLA-PUT-')) {
        const closeIdx = findMatchingParen(i);
        if (closeIdx > i) {
          // Do not drop setvar inside *error* cleanup? Actually dropping any setvar tests CMDECHO/sysvar restoration too!
          const formSrc = src.slice(i, closeIdx + 1);
          candidates.push({
            kind: `drop-${up.startsWith('VLA-PUT-') ? 'vla-put' : up.toLowerCase()}`,
            line,
            start: i,
            end: closeIdx + 1,
            before: formSrc.slice(0, 72).replace(/\s+/g, ' '),
            after: 'nil',
            replacement: 'nil'
          });
        }
      }
    }
    i++;
  }

  return candidates;
}

/**
 * Pick up to MAX_PER_CMD diverse mutations using the seeded PRNG (prioritizing distinct kinds & lines).
 */
function selectMutations(candidates, rng, limit = MAX_PER_CMD) {
  if (candidates.length <= limit) return seededShuffle(candidates, rng);
  // Group by kind for diversity, then sample deterministically
  const byKind = new Map();
  for (const c of candidates) {
    if (!byKind.has(c.kind)) byKind.set(c.kind, []);
    byKind.get(c.kind).push(c);
  }
  const kinds = seededShuffle([...byKind.keys()], rng);
  for (const k of kinds) byKind.set(k, seededShuffle(byKind.get(k), rng));

  const picked = [];
  const usedKeys = new Set();
  let round = 0;
  while (picked.length < limit) {
    let addedAny = false;
    for (const k of kinds) {
      const list = byKind.get(k);
      if (round < list.length) {
        const c = list[round];
        const key = `${c.start}:${c.end}:${c.kind}`;
        if (!usedKeys.has(key)) {
          usedKeys.add(key);
          picked.push(c);
          addedAny = true;
          if (picked.length >= limit) break;
        }
      }
    }
    if (!addedAny) break;
    round++;
  }
  return picked;
}

function hashCmd(seed, cmd) {
  let h = seed >>> 0;
  for (let i = 0; i < cmd.length; i++) {
    h = Math.imul(h ^ cmd.charCodeAt(i), 0x01000193) >>> 0;
  }
  return h;
}

export async function runSeededMutations({ seed = DEFAULT_SEED, maxPerCmd = MAX_PER_CMD, filterCmd = null, writeOutput = true } = {}) {
  const resultsPath = path.join(LAB_ROOT, 'results/results.json');
  const baseReport = JSON.parse(fs.readFileSync(resultsPath, 'utf8'));
  const passingSingle = baseReport.files.filter(f => f.category === 'command' && f.status === 'PASS');

  const perCommand = {};
  let totalMutations = 0;
  let totalCaught = 0;
  const zeroCatchCommands = [];
  const t0 = performance.now();

  for (const entry of passingSingle) {
    const cmd = entry.command;
    if (filterCmd && cmd !== filterCmd.toUpperCase()) continue;
    const spec = ALL_SPECS[cmd];
    if (!spec) continue;

    const src = readRepoFile(entry.file);
    // Strict baseline verification: confirm both main spec and edge cases pass unmutated!
    const baseMain = await runCommandSpec(cmd, entry.file, spec, { sourceOverride: src });
    if (baseMain.status !== 'PASS') {
      throw new Error(`Baseline main spec FAILED for ${cmd}: ${baseMain.reason}`);
    }
    const baseEdge = await runEdgeCases(cmd, entry.file, spec, baseMain, { sourceOverride: src });
    const baseEdgeFail = baseEdge.edgeResults.find(e => e.status !== 'PASS');
    if (baseEdgeFail) {
      throw new Error(`Baseline edge case (${baseEdgeFail.kind}) FAILED for ${cmd}: ${baseEdgeFail.reason}`);
    }

    const candidates = findMutationCandidates(src);
    const cmdRng = mulberry32(hashCmd(seed, cmd));
    const chosen = selectMutations(candidates, cmdRng, maxPerCmd);

    const mutResults = [];
    let cmdCaught = 0;

    for (let idx = 0; idx < chosen.length; idx++) {
      const m = chosen[idx];
      const rep = m.replacement !== undefined ? m.replacement : m.after;
      const mutatedSrc = src.slice(0, m.start) + rep + src.slice(m.end);
      let caught = false;
      let reason = '';
      try {
        const r = await runCommandSpec(cmd, entry.file, spec, { sourceOverride: mutatedSrc });
        if (r.status !== 'PASS') {
          caught = true;
          reason = `${r.status}: ${(r.reason || '').slice(0, 140)}`;
        } else {
          // Also run the command's full edge-case battery (empty, cancel, locked, rotated-ucs)!
          const edge = await runEdgeCases(cmd, entry.file, spec, r, { sourceOverride: mutatedSrc });
          const badEdge = edge.edgeResults.find(e => e.status !== 'PASS');
          if (badEdge) {
            caught = true;
            reason = `EDGE(${badEdge.kind}): ${(badEdge.reason || '').slice(0, 130)}`;
          } else {
            reason = 'SURVIVED (spec + edge cases still passed)';
          }
        }
      } catch (err) {
        caught = true;
        reason = `THREW: ${err.message.slice(0, 140)}`;
      }
      if (caught) cmdCaught++;
      mutResults.push({
        id: `${cmd}#${idx + 1}`,
        kind: m.kind,
        line: m.line,
        before: m.before,
        after: m.after,
        caught,
        reason
      });
    }

    totalMutations += mutResults.length;
    totalCaught += cmdCaught;
    if (mutResults.length > 0 && cmdCaught === 0) zeroCatchCommands.push(cmd);

    const pct = mutResults.length > 0 ? Math.round((cmdCaught / mutResults.length) * 1000) / 10 : 100;
    perCommand[cmd] = {
      command: cmd,
      file: entry.file,
      candidatesFound: candidates.length,
      caught: cmdCaught,
      total: mutResults.length,
      pct,
      level: pct >= 80 ? 'Strong' : (pct >= 50 ? 'Partial' : 'Weak'),
      mutations: mutResults
    };
  }

  const levels = { Strong: 0, Partial: 0, Weak: 0 };
  for (const r of Object.values(perCommand)) levels[r.level] = (levels[r.level] || 0) + 1;

  const summary = {
    seed,
    maxPerCommand: maxPerCmd,
    generatedAt: new Date().toISOString(),
    durationMs: Math.round(performance.now() - t0),
    commandsTested: Object.keys(perCommand).length,
    totalMutations,
    caught: totalCaught,
    survived: totalMutations - totalCaught,
    catchRatePct: totalMutations > 0 ? Math.round((totalCaught / totalMutations) * 1000) / 10 : 0,
    levels,
    zeroCatchCommands,
    perCommand
  };

  if (writeOutput && !filterCmd) {
    fs.mkdirSync(path.join(LAB_ROOT, 'results'), { recursive: true });
    const outName = seed === DEFAULT_SEED ? 'results/random-mutations.json' : `results/random-mutations-seed-${seed}.json`;
    fs.writeFileSync(path.join(LAB_ROOT, outName), JSON.stringify(summary, null, 2) + '\n');
  }
  return summary;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const args = process.argv.slice(2);
  if (args.includes('--heldout')) {
    const heldOut = [];
    for (const s of [1, 2, 3]) {
      const sum = await runSeededMutations({ seed: s, writeOutput: false });
      heldOut.push({
        seed: s,
        commandsTested: sum.commandsTested,
        caught: sum.caught,
        totalMutations: sum.totalMutations,
        catchRatePct: sum.catchRatePct,
        levels: sum.levels,
        zeroCatchCommands: sum.zeroCatchCommands,
        under50: Object.values(sum.perCommand).filter(c => c.total > 0 && c.pct < 50).map(c => ({ command: c.command, caught: c.caught, total: c.total, pct: c.pct }))
      });
      console.log(`[Held-out seed=${s}] Caught ${sum.caught}/${sum.totalMutations} (${sum.catchRatePct}%) | Strong=${sum.levels.Strong} Partial=${sum.levels.Partial} Weak=${sum.levels.Weak} | Zero=${sum.zeroCatchCommands.length}`);
    }
    const aggCaught = heldOut.reduce((a, x) => a + x.caught, 0);
    const aggTotal = heldOut.reduce((a, x) => a + x.totalMutations, 0);
    const aggPct = aggTotal ? Math.round((aggCaught / aggTotal) * 1000) / 10 : 0;
    const out = { generatedAt: new Date().toISOString(), aggregate: { caught: aggCaught, totalMutations: aggTotal, catchRatePct: aggPct }, seeds: heldOut };
    fs.writeFileSync(path.join(LAB_ROOT, 'results/heldout-mutations.json'), JSON.stringify(out, null, 2) + '\n');
    console.log(`\n=== HELD-OUT SEEDS (1, 2, 3) AGGREGATE: ${aggCaught}/${aggTotal} (${aggPct}%) ===`);
  } else {
    const seedIdx = args.indexOf('--seed');
    const seed = seedIdx >= 0 ? Number(args[seedIdx + 1]) : DEFAULT_SEED;
    const filter = args.find(a => !a.startsWith('--') && (seedIdx < 0 || a !== args[seedIdx + 1])) || null;
    const sum = await runSeededMutations({ seed, filterCmd: filter });
    console.log(`\n=== SEEDED RANDOM ONE-TOKEN MUTATOR (seed=${sum.seed}) ===`);
    console.log(`Commands tested: ${sum.commandsTested} | Levels: Strong=${sum.levels.Strong} Partial=${sum.levels.Partial} Weak=${sum.levels.Weak}`);
    console.log(`Caught: ${sum.caught}/${sum.totalMutations} (${sum.catchRatePct}%), Survived: ${sum.survived}, Duration: ${sum.durationMs}ms`);
    console.log(`Zero-catch commands (${sum.zeroCatchCommands.length}): ${sum.zeroCatchCommands.join(', ') || 'NONE'}`);
    const low = Object.values(sum.perCommand).filter(c => c.total > 0 && c.pct < 50).sort((a, b) => a.pct - b.pct);
    if (low.length) {
      console.log(`\nCommands <50% (${low.length}):`);
      for (const c of low.slice(0, 35)) {
        console.log(`  ${c.command.padEnd(22)} ${c.caught}/${c.total} (${c.pct}%)`);
      }
    }
  }
}
