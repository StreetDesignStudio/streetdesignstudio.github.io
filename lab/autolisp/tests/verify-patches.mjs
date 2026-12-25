#!/usr/bin/env node
/**
 * Automated Patch Verification Suite (Round 2 Items #11 & #12).
 * Reads every unified diff patch in lab/autolisp/patches/*.patch, applies it STRICTLY IN MEMORY
 * (never touching tracked source files under public/), and proves that BOTH the single command file
 * AND its suite copy flip from FAIL -> PASS (and PLOUTLINE flips unmatchedEndUndoCount 1 -> 0).
 *
 * Writes: lab/autolisp/results/patch-verification.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ALL_SPECS, runCommandSpec, loadFixture, readRepoFile } from '../run.mjs';
import { AutoLispSession } from '../engine/session.mjs';
import { testDynBuildFile } from './build-tool-specs.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LAB_ROOT = path.resolve(__dirname, '..');
const PATCH_DIR = path.join(LAB_ROOT, 'patches');
const FIXED_CLOCK_MS = Date.UTC(2026, 11, 23, 14, 30, 0);

/**
 * Parse a standard multi-file unified diff into Map<relPath, hunks[]>.
 */
function parseUnifiedPatch(patchText) {
  const files = new Map();
  const lines = patchText.replace(/\r\n/g, '\n').split('\n');
  let curFile = null;
  let curHunk = null;

  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (l.startsWith('--- a/')) {
      continue;
    }
    if (l.startsWith('+++ b/')) {
      curFile = l.slice(6).trim();
      files.set(curFile, []);
      curHunk = null;
      continue;
    }
    const m = l.match(/^@@ -(\d+),(\d+) \+(\d+),(\d+) @@/);
    if (m && curFile) {
      curHunk = { oldStart: Number(m[1]), oldCount: Number(m[2]), newStart: Number(m[3]), newCount: Number(m[4]), ops: [] };
      files.get(curFile).push(curHunk);
      continue;
    }
    if (curHunk && (l.startsWith(' ') || l.startsWith('-') || l.startsWith('+'))) {
      curHunk.ops.push({ kind: l[0], text: l.slice(1) });
    }
  }
  return files;
}

/**
 * Apply parsed unified diff hunks strictly in memory to source text, validating exact context & removed lines!
 */
function applyUnifiedHunks(source, hunks, relPath) {
  const srcLines = source.replace(/\r\n/g, '\n').split('\n');
  const out = [];
  let cursor = 0; // 0-indexed into srcLines

  for (const h of hunks) {
    const targetStart = h.oldStart - 1;
    if (targetStart < cursor) {
      throw new Error(`Overlapping hunk at line ${h.oldStart} in ${relPath}`);
    }
    while (cursor < targetStart) out.push(srcLines[cursor++]);
    for (const op of h.ops) {
      if (op.kind === ' ') {
        if (srcLines[cursor] !== op.text) {
          throw new Error(`Context mismatch at ${relPath}:${cursor + 1}: expected "${op.text}", got "${srcLines[cursor]}"`);
        }
        out.push(srcLines[cursor++]);
      } else if (op.kind === '-') {
        if (srcLines[cursor] !== op.text) {
          throw new Error(`Removal mismatch at ${relPath}:${cursor + 1}: expected "${op.text}", got "${srcLines[cursor]}"`);
        }
        cursor++;
      } else if (op.kind === '+') {
        out.push(op.text);
      }
    }
  }
  while (cursor < srcLines.length) out.push(srcLines[cursor++]);
  return out.join('\n');
}

async function runPloutlineCancelProbe(relPath, sourceOverride = null) {
  const db = loadFixture('street-plan.dxf');
  const session = new AutoLispSession({ db, clockMs: FIXED_CLOCK_MS });
  const src = sourceOverride !== null ? sourceOverride : readRepoFile(relPath);
  await session.loadSource(src, relPath);
  const res = await session.runCommand('PLOUTLINE', [{ cancelled: true }]);
  return {
    status: db.unmatchedEndUndoCount === 0 && res.undoDepth === 0 ? 'PASS' : 'FAIL',
    unmatchedEndUndoCount: db.unmatchedEndUndoCount,
    undoDepth: res.undoDepth,
    reason: db.unmatchedEndUndoCount > 0
      ? `unmatchedEndUndoCount=${db.unmatchedEndUndoCount} on cancel before vla-StartUndoMark`
      : 'Clean cancel (unmatchedEndUndoCount=0, undoDepth=0)'
  };
}

export async function verifyAllPatches() {
  const patchFiles = fs.readdirSync(PATCH_DIR).filter(f => f.endsWith('.patch')).sort();
  const report = [];
  let allVerified = true;

  for (const pf of patchFiles) {
    const cmd = path.basename(pf, '.patch');
    const patchRel = `lab/autolisp/patches/${pf}`;
    const patchText = fs.readFileSync(path.join(PATCH_DIR, pf), 'utf8');
    const parsed = parseUnifiedPatch(patchText);
    const spec = ALL_SPECS[cmd];
    if (!spec && cmd !== 'DYNBUILD') throw new Error(`No spec for patched command ${cmd}`);

    const targets = [];
    for (const [relPath, hunks] of parsed.entries()) {
      const origSource = readRepoFile(relPath);
      const patchedSource = applyUnifiedHunks(origSource, hunks, relPath);
      const isSuite = relPath.includes('EASY') || relPath.includes('pre-root-migration');

      let before, after;
      if (cmd === 'DYNBUILD') {
        const b = await testDynBuildFile(relPath, { sourceOverride: origSource, usePatch: false, runFull49: false });
        const a = await testDynBuildFile(relPath, { sourceOverride: patchedSource, usePatch: false, runFull49: false });
        before = { status: b.status, reason: b.reason };
        after = { status: a.status, reason: a.reason };
      } else if (cmd === 'PLOUTLINE') {
        before = await runPloutlineCancelProbe(relPath, origSource);
        after = await runPloutlineCancelProbe(relPath, patchedSource);
        // Also verify normal PLOUTLINE spec still passes after patch!
        const mainAfter = await runCommandSpec(cmd, relPath, spec, { sourceOverride: patchedSource });
        if (mainAfter.status !== 'PASS') {
          after = { ...after, status: 'FAIL', reason: `Main spec regressed: ${mainAfter.reason}` };
        }
      } else {
        const b = await runCommandSpec(cmd, relPath, spec, { sourceOverride: origSource });
        const a = await runCommandSpec(cmd, relPath, spec, { sourceOverride: patchedSource });
        before = { status: b.status, reason: b.reason };
        after = { status: a.status, reason: a.reason || 'All calibrated assertions & scenarios passed' };
      }

      const flipped = before.status === 'FAIL' && after.status === 'PASS';
      if (!flipped) allVerified = false;
      targets.push({
        file: relPath,
        scope: isSuite ? 'suite' : 'single',
        hunks: hunks.length,
        before,
        after,
        flipped
      });
    }

    report.push({
      command: cmd,
      patchFile: patchRel,
      verified: targets.length >= 1 && targets.every(t => t.flipped),
      targets
    });
  }

  // Also confirm that all 9 fixes merged to origin/main (PR #232 + PR #233) now PASS completely unpatched!
  const retiredMergedChecks = [];
  const mergedCmds = [
    ['CAPP', 'public/downloads/autolisp/commands/CAPP.lsp'],
    ['CAPP', 'public/downloads/autolisp/EASYTEXT.lsp'],
    ['TXTMRG', 'public/downloads/autolisp/commands/TXTMRG.lsp'],
    ['TXTMRG', 'public/downloads/autolisp/EASYTEXT.lsp'],
    ['CHORD', 'public/downloads/autolisp/commands/CHORD.lsp'],
    ['CHORD', 'public/downloads/autolisp/EASYANNO.lsp'],
    ['LQSELA', 'public/downloads/autolisp/commands/LQSELA.lsp'],
    ['LQSELA', 'public/downloads/autolisp/EASYSELECT.lsp'],
    ['SUPERBREAK', 'public/downloads/autolisp/commands/SUPERBREAK.lsp'],
    ['SUPERBREAK', 'public/downloads/autolisp/EASYEDIT.lsp'],
    ['PLOUTLINE', 'public/downloads/autolisp/commands/PLOUTLINE.lsp'],
    ['PLOUTLINE', 'public/downloads/autolisp/EASYEDIT.lsp'],
    ['PSFR', 'public/downloads/autolisp/commands/PSFR.lsp'],
    ['PSFR', 'public/downloads/autolisp/EASYWORKFLOW.lsp'],
    ['RADLEN', 'public/downloads/autolisp/commands/RADLEN.lsp'],
    ['RADLEN', 'public/downloads/autolisp/EASYANNO.lsp']
  ];
  for (const [mCmd, mFile] of mergedCmds) {
    const r = mCmd === 'PLOUTLINE'
      ? await (async () => {
          const c = await runPloutlineCancelProbe(mFile);
          const mainR = await runCommandSpec(mCmd, mFile, ALL_SPECS[mCmd]);
          return (c.status === 'PASS' && mainR.status === 'PASS') ? { status: 'PASS', reason: 'Unpatched main PASS (main + clean cancel)' } : { status: 'FAIL', reason: `${c.reason}; ${mainR.reason}` };
        })()
      : await runCommandSpec(mCmd, mFile, ALL_SPECS[mCmd]);
    if (r.status !== 'PASS') allVerified = false;
    retiredMergedChecks.push({ command: mCmd, file: mFile, status: r.status, reason: r.reason || 'PASS unpatched on main' });
  }
  const dbLive = await testDynBuildFile('build-kit/dynamic/DYNBUILD.lsp', { usePatch: false, runFull49: false });
  if (dbLive.status !== 'PASS') allVerified = false;
  retiredMergedChecks.push({ command: 'DYNBUILD', file: 'build-kit/dynamic/DYNBUILD.lsp', status: dbLive.status, reason: dbLive.reason });

  const summary = {
    generatedAt: new Date().toISOString(),
    totalPatches: report.length,
    verifiedPatches: report.filter(r => r.verified).length,
    retiredMergedVerified: retiredMergedChecks.filter(x => x.status === 'PASS').length,
    retiredMergedTotal: retiredMergedChecks.length,
    allVerified,
    note: 'PR #232 (8 commands + suite copies) and PR #233 (build-kit/dynamic/DYNBUILD.lsp) are merged to main and pass unpatched. Only the historical pre-migration DYNBUILD.lsp copy retains a lab patch.',
    patches: report,
    retiredMergedChecks
  };

  fs.mkdirSync(path.join(LAB_ROOT, 'results'), { recursive: true });
  fs.writeFileSync(path.join(LAB_ROOT, 'results/patch-verification.json'), JSON.stringify(summary, null, 2) + '\n');
  return summary;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const sum = await verifyAllPatches();
  console.log(`\n=== PATCH VERIFICATION SUITE (${sum.verifiedPatches}/${sum.totalPatches} ACTIVE PATCHES + ${sum.retiredMergedVerified}/${sum.retiredMergedTotal} MERGED MAIN FIXES VERIFIED UNPATCHED) ===`);
  for (const p of sum.patches) {
    console.log(`[${p.verified ? 'OK' : 'ERR'}] ${p.command} (${p.patchFile})`);
    for (const t of p.targets) {
      console.log(`    ${t.scope.padEnd(6)} ${t.file}: ${t.before.status} -> ${t.after.status}`);
    }
  }
  for (const m of sum.retiredMergedChecks || []) {
    console.log(`[${m.status === 'PASS' ? 'OK' : 'ERR'}] MERGED-UNPATCHED ${m.command.padEnd(11)} ${m.file}: ${m.status}`);
  }
  if (!sum.allVerified) process.exit(1);
}
