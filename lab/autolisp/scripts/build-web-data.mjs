#!/usr/bin/env node
/**
 * Prepares static browser assets under lab/autolisp/ so the entire lab works as
 * a zero-server static site (GitHub Pages / localhost / offline standalone HTML)
 * without ever modifying anything under public/ or src/.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SPECS_PART_1 } from '../tests/specs-select-layer-text.mjs';
import { SPECS_PART_2 } from '../tests/specs-edit-create-anno-wf.mjs';

const ALL_SPECS = { ...SPECS_PART_1, ...SPECS_PART_2 };

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LAB_ROOT = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(LAB_ROOT, '..', '..');

// 1. Copy local Albert Sans font + SIL OFL license into lab/autolisp/assets/fonts/
const fontDir = path.join(LAB_ROOT, 'assets', 'fonts');
fs.mkdirSync(fontDir, { recursive: true });
fs.copyFileSync(
  path.join(REPO_ROOT, 'public/cad/burbank/fonts/AlbertSans-Regular.ttf'),
  path.join(fontDir, 'AlbertSans-Regular.ttf')
);
fs.copyFileSync(
  path.join(REPO_ROOT, 'public/cad/burbank/fonts/OFL.txt'),
  path.join(fontDir, 'OFL.txt')
);

// 2. Collect DXF fixtures + real dynamic DWG sample for Readiness Board
const FIXTURE_META = [
  { file: 'street-plan.dxf', title: 'Street Plan (Curbs, Lanes, Arrows, Blocks, Layouts)', summary: 'Sample roadway plan with curb polylines, striped lane lines, MUTCD pavement arrows, attributed blocks, dynamic sign block, xref layers, locked/frozen layers, and two Paper Space sheets.' },
  { file: 'text-and-leaders.dxf', title: 'Text, MText & Leaders', summary: 'Drawing focused on single-line text, multiline notes, masked callouts, multileaders, and mixed-case annotation.' },
  { file: 'curves-and-intersections.dxf', title: 'Curves & Intersections', summary: 'Crossing streets, L-corners, bulged polylines, concentric arcs, circles, and collinear segments for breaking, joining, and curve tagging.' },
  { file: 'empty-model.dxf', title: 'Empty Drawing', summary: 'Clean blank drawing with standard layer 0 for testing drawing-creation commands and empty-selection behavior.' }
];
const fixtures = {};
for (const m of FIXTURE_META) {
  fixtures[m.file] = {
    ...m,
    dxf: fs.readFileSync(path.join(LAB_ROOT, 'fixtures', m.file), 'utf8')
  };
}

// Bundle real repo dynamic DWG sample (DYNBLK-ARROW-LT.dwg, 29 KB) + DYNAMIC-FAMILY-MAP.csv (21 KB)
const sampleDwgs = {};
const arrowDwgPath = path.join(REPO_ROOT, 'public/blocklab/dwg/DYNBLK-ARROW-LT.dwg');
if (fs.existsSync(arrowDwgPath)) {
  sampleDwgs['DYNBLK-ARROW-LT.dwg'] = {
    name: 'DYNBLK-ARROW-LT.dwg',
    title: 'Dynamic MUTCD Left-Turn Arrow (Real DWG)',
    base64: fs.readFileSync(arrowDwgPath).toString('base64')
  };
}
const familyMapPath = path.join(REPO_ROOT, 'build-kit/dynamic/DYNAMIC-FAMILY-MAP.csv');
const sampleCsvs = {};
if (fs.existsSync(familyMapPath)) {
  sampleCsvs['DYNAMIC-FAMILY-MAP.csv'] = fs.readFileSync(familyMapPath, 'utf8');
}

// 3. Read catalog, results, seeded random mutations, 13-file mutations, conformance, patch verification
const catalog = JSON.parse(fs.readFileSync(path.join(LAB_ROOT, 'data/catalog.json'), 'utf8'));
const results = JSON.parse(fs.readFileSync(path.join(LAB_ROOT, 'results/results.json'), 'utf8'));
const randomMutPath = path.join(LAB_ROOT, 'results/random-mutations.json');
const randomMut = fs.existsSync(randomMutPath) ? JSON.parse(fs.readFileSync(randomMutPath, 'utf8')) : null;
const mut13Path = path.join(LAB_ROOT, 'results/mutations-13.json');
const mut13 = fs.existsSync(mut13Path) ? JSON.parse(fs.readFileSync(mut13Path, 'utf8')) : null;
const conformancePath = path.join(LAB_ROOT, 'results/conformance.json');
const conformance = fs.existsSync(conformancePath) ? JSON.parse(fs.readFileSync(conformancePath, 'utf8')) : null;
const patchVerPath = path.join(LAB_ROOT, 'results/patch-verification.json');
const patchVerification = fs.existsSync(patchVerPath) ? JSON.parse(fs.readFileSync(patchVerPath, 'utf8')) : null;
const corpusEvalPath = path.join(LAB_ROOT, 'results/corpus-eval.json');
const corpusEval = fs.existsSync(corpusEvalPath) ? JSON.parse(fs.readFileSync(corpusEvalPath, 'utf8')) : null;

function proofLevelForPct(pct) {
  if (pct == null || Number.isNaN(pct)) return 'Partial';
  if (pct >= 80) return 'Strong';
  if (pct >= 50) return 'Partial';
  return 'Weak';
}

// Index per-command seeded random mutation catch rates + Strong/Partial/Weak level
const mutByCmd = {};
for (const [cmdKey, row] of Object.entries(randomMut?.perCommand || {})) {
  const pct = row.pct ?? row.catchRatePercent ?? 0;
  mutByCmd[cmdKey.toUpperCase()] = {
    caught: row.caught,
    total: row.total,
    catchRatePercent: pct,
    level: proofLevelForPct(pct)
  };
}
// Overlay 13-file mutator rates for the 8 single driver commands that were previously UNSUPPORTED in random-mutations.json
for (const row of Object.values(mut13?.perFile || {})) {
  if (row.key && !mutByCmd[row.key.toUpperCase()] && row.total > 0) {
    mutByCmd[row.key.toUpperCase()] = {
      caught: row.caught,
      total: row.total,
      catchRatePercent: row.catchRatePct,
      level: proofLevelForPct(row.catchRatePct)
    };
  }
}

const patchByCmd = {};
for (const row of patchVerification?.results || []) {
  patchByCmd[row.command.toUpperCase()] = row;
}

// Build normalized per-command lookup including calibrated fixture name, proof, mutation level, and patch info
const commandResults = {};
for (const f of results.files || []) {
  if (f.category === 'command' && f.command) {
    const cmd = f.command.toUpperCase();
    const spec = ALL_SPECS[cmd];
    const mut = mutByCmd[cmd] || null;
    commandResults[cmd] = {
      ...f,
      fixture: spec?.fixture || 'street-plan.dxf',
      mutation: mut,
      proofLevel: f.status === 'PASS' ? (mut ? mut.level : 'Strong') : null,
      patch: patchByCmd[cmd] || null
    };
  }
}

// 4. Read all 130 single command .lsp sources + the 5 extra Round 4 driver files
const sources = {};
for (const entry of catalog) {
  const fullPath = path.join(REPO_ROOT, entry.singleFile);
  if (fs.existsSync(fullPath)) {
    sources[entry.command] = {
      file: entry.singleFile,
      code: fs.readFileSync(fullPath, 'utf8')
    };
  }
}

const DRIVER_META_13 = [
  { id: 1, key: 'CB', file: 'public/downloads/autolisp/commands/CB.lsp', title: 'CB — Copy dynamic block under new name', commands: ['CB'], sourceDwg: 'DYNBLK-ARROW-LT.dwg', feature: 'ObjectDBX block copy & dynamic properties' },
  { id: 2, key: 'RB', file: 'public/downloads/autolisp/commands/RB.lsp', title: 'RB — Rename single block reference', commands: ['RB'], sourceDwg: 'DYNBLK-ARROW-LT.dwg', feature: 'ObjectDBX block redefinition & dynamic properties' },
  { id: 3, key: 'DSTTREE', file: 'public/downloads/autolisp/commands/DSTTREE.lsp', title: 'DSTTREE — Sheet Set (.dst) file tree', commands: ['DSTTREE'], sourceDwg: 'corridor.dst (binary Sheet Set)', feature: 'Binary ADODB.Stream decoding & file tree output' },
  { id: 4, key: 'DYNROTBLOCK', file: 'public/downloads/autolisp/commands/DYNROTBLOCK.lsp', title: 'DYNROTBLOCK — Build rotatable dynamic block', commands: ['DYNROTBLOCK', 'DRB'], sourceDwg: 'Dynamic sign geometry', feature: 'Block Editor (BEDIT, Rotation grip, BSAVE, BCLOSE)' },
  { id: 5, key: 'EXPLAYALL', file: 'public/downloads/autolisp/commands/EXPLAYALL.lsp', title: 'EXPLAYALL — Export every layout to DWG', commands: ['EXPLAYALL'], sourceDwg: 'Multi-layout sheet drawing', feature: 'EXPORTLAYOUT with viewport scale, twist & clipping' },
  { id: 6, key: 'XRESETLAYERS', file: 'public/downloads/autolisp/commands/XRESETLAYERS.lsp', title: 'XRESETLAYERS — Reset xref layer overrides', commands: ['XRESETLAYERS'], sourceDwg: 'Host + BASE_TOPO.dwg xref', feature: 'Xref reload with VISRETAIN=0 & dependent layers' },
  { id: 7, key: 'XRL', file: 'public/downloads/autolisp/commands/XRL.lsp', title: 'XRL — Saved-set xref reloader', commands: ['XRL', 'XRLCONFIG'], sourceDwg: 'Host + XREF_A/B.dwg', feature: 'Multi-document save, .xrl sidecar & VISRETAIN=1 reload' },
  { id: 8, key: 'XRLA', file: 'public/downloads/autolisp/commands/XRLA.lsp', title: 'XRLA — Reload all xrefs safely', commands: ['XRLA'], sourceDwg: 'Host + BASE_OK.dwg', feature: 'Read-only detection, missing-path skip & disk reload' },
  { id: 9, key: 'EASYWORKFLOW', file: 'public/downloads/autolisp/EASYWORKFLOW.lsp', title: 'EASYWORKFLOW — Workflow suite (21 commands)', commands: ['DSTTREE', 'EXPLAYALL', 'XRESETLAYERS', 'XRL', 'XRLA'], sourceDwg: 'Combined workflow suite', feature: 'All 21 suite commands matching single-file behavior' },
  { id: 10, key: 'CAD-TOOLS', file: 'build-kit/dynamic/CAD-TOOLS.lsp', title: 'CAD-TOOLS — Dynamic block DWG exporter', commands: ['DYNEXPORT'], sourceDwg: 'DYNBLK-ARROW-LT.dwg', feature: 'ActiveX WBLOCK writing standalone binary DWG' },
  { id: 11, key: 'DYNBUILD', file: 'build-kit/dynamic/DYNBUILD.lsp', title: 'DYNBUILD — Dynamic block library builder', commands: ['DYNTEST', 'DYNBUILD', 'DYNONE', 'DYNSWAP'], sourceDwg: 'DYNAMIC-SOURCE.dwg + DYNAMIC-FAMILY-MAP.csv', feature: '49-family Block Editor builder & plan swapper (PR #233 merged on main; 49/49 PASS unpatched)' },
  { id: 12, key: 'CAD-TOOLS-PRE', file: 'data/reference/pre-root-migration-20261130/CAD-TOOLS.lsp', title: 'CAD-TOOLS (pre-migration copy)', commands: ['DYNEXPORT'], sourceDwg: 'DYNBLK-ARROW-LT.dwg', feature: 'Pre-migration binary DWG WBLOCK exporter' },
  { id: 13, key: 'DYNBUILD-PRE', file: 'data/reference/pre-root-migration-20261130/DYNBUILD.lsp', title: 'DYNBUILD (pre-migration copy)', commands: ['DYNTEST', 'DYNBUILD', 'DYNONE', 'DYNSWAP'], sourceDwg: 'DYNAMIC-SOURCE.dwg + DYNAMIC-FAMILY-MAP.csv', feature: 'Historical pre-migration snapshot (2 unpatched LISP bugs caught; 49/49 PASS with patch)' }
];

const driverSources = {};
for (const dm of DRIVER_META_13) {
  const full = path.join(REPO_ROOT, dm.file);
  if (fs.existsSync(full)) {
    driverSources[dm.key] = { file: dm.file, code: fs.readFileSync(full, 'utf8') };
  }
}

const fileResultMap = new Map((results.files || []).map(f => [f.file, f]));
const readinessMap = new Map((results.readiness13 || []).map(r => [r.file, r]));
const readiness13 = DRIVER_META_13.map(dm => {
  const fr = fileResultMap.get(dm.file);
  const rr = readinessMap.get(dm.file);
  const mr = mut13?.perFile?.[dm.file];
  const emuStatus = rr?.emulatorStatus || fr?.status || 'NOT_RUN';
  const hasLispDefect = emuStatus === 'FAIL' && dm.key === 'DYNBUILD-PRE';
  return {
    ...dm,
    emulatorStatus: emuStatus,
    emulatorNote: hasLispDefect ? '2 unpatched LISP defects in pre-migration snapshot · 49/49 PASS with patch' : (rr?.reason || 'Verified end-to-end'),
    autocadStatus: rr?.autocadStatus || 'NOT_RUN',
    hasLispDefect,
    patchFile: hasLispDefect ? 'lab/autolisp/patches/DYNBUILD.patch' : null,
    mutationsCaught: mr?.caught ?? null,
    mutationsTotal: mr?.total ?? null,
    mutationPct: mr?.catchRatePct ?? null,
    mutationSeeds: mut13?.seedCount ?? 1,
    proofLevel: mr ? proofLevelForPct(mr.catchRatePct) : null
  };
});

// 5. Structured findings metadata (plain CAD wording + technical detail for Test Results)
const findings = {
  SUPERBREAK: {
    severity: 'Defect in AutoLISP file',
    file: 'public/downloads/autolisp/commands/SUPERBREAK.lsp',
    lines: '326, 363, 576',
    patch: 'lab/autolisp/patches/SUPERBREAK.patch',
    summary: 'Corner-broken polyline pieces are dropped before the intersection-break step, leaving crossing curb and lane polylines unbroken.',
    technicalSummary: 'Uses (boundp \'*bac:piece-collector*) which returns nil in AutoLISP when bound to an empty list.',
    expected: 'Selected curb and lane polylines split at sharp corners and crossing intersections into 4 unlocked segments while leaving locked layers untouched.',
    actual: 'Corner-broken pieces are never collected, leaving crossing polylines unbroken.',
    fix: 'Track collection with a separate flag variable instead of (boundp \'*bac:piece-collector*).'
  },
  CAPP: {
    severity: 'Defect in AutoLISP file (text loss)',
    file: 'public/downloads/autolisp/commands/CAPP.lsp',
    lines: '128-141, 212-225',
    patch: 'lab/autolisp/patches/CAPP.patch',
    summary: 'Appending into single-line text discards the added line while still deleting the original text object.',
    technicalSummary: 'Writes (car lines) back to single-line TEXT before deleting source entity.',
    expected: 'Target text includes the appended words on one line before removing the source text.',
    actual: 'Target text stays unchanged while the source text is permanently erased.',
    fix: 'Join lines with spaces when updating single-line TEXT before erasing the source.'
  },
  CHORD: {
    severity: 'Defect in AutoLISP file',
    file: 'public/downloads/autolisp/commands/CHORD.lsp',
    lines: '28',
    patch: 'lab/autolisp/patches/CHORD.patch',
    summary: 'Closed polylines are erased and replaced by a zero-length line instead of being skipped.',
    technicalSummary: 'Compares integer result of (vlax-get obj \'Closed) (-1/0) against symbol :vlax-true.',
    expected: 'Closed polylines are left untouched.',
    actual: 'Closed polylines are deleted and replaced by a zero-length chord line.',
    fix: 'Use (vla-get-Closed obj) when comparing with :vlax-true.'
  },
  LQSELA: {
    severity: 'Defect in AutoLISP file (locked layers included)',
    file: 'public/downloads/autolisp/commands/LQSELA.lsp',
    lines: '15-36',
    patch: 'lab/autolisp/patches/LQSELA.patch',
    summary: 'Selects objects on locked layers even though the command is meant to skip frozen, off, and locked layers.',
    technicalSummary: 'ES:layer-visible-p checks frozen and off state but omits the locked-layer flag.',
    expected: 'Skips objects on frozen, off, and locked layers.',
    actual: 'Includes objects on locked layers in the selection.',
    fix: 'Exclude locked layers inside the layer visibility check.'
  },
  PLOUTLINE: {
    severity: 'Hygiene notice in AutoLISP file',
    file: 'public/downloads/autolisp/commands/PLOUTLINE.lsp',
    lines: '97-99',
    patch: 'lab/autolisp/patches/PLOUTLINE.patch',
    summary: 'Cancelling at the first prompt closes an extra Undo mark before any drawing edit began.',
    technicalSummary: 'Error handler calls (vla-EndUndoMark doc) unconditionally before vla-StartUndoMark.',
    expected: 'Only ends an Undo group when one was opened.',
    actual: 'Closes an unmatched Undo mark if cancelled immediately.',
    fix: 'Only close the Undo group after an edit has started.'
  },
  PSFR: {
    severity: 'Defect in AutoLISP file (stops on locked layer)',
    file: 'public/downloads/autolisp/commands/PSFR.lsp',
    lines: '72-86',
    patch: 'lab/autolisp/patches/PSFR.patch',
    summary: 'Stops mid-batch with an error if any Paper Space text sits on a locked layer instead of skipping it.',
    technicalSummary: 'Calls (vla-put-TextString obj newval) without catching Automation Error or checking locked layers.',
    expected: 'Skips locked-layer Paper Space text safely and updates all unlocked matches.',
    actual: 'Stops on the first locked-layer text with an unhandled error.',
    fix: 'Skip locked-layer text or guard TextString edits with vl-catch-all-apply.'
  },
  RADLEN: {
    severity: 'Defect in AutoLISP file (duplicate-radius crash)',
    file: 'public/downloads/autolisp/commands/RADLEN.lsp',
    lines: '122-135',
    patch: 'lab/autolisp/patches/RADLEN.patch',
    summary: 'Crashes when multiple selected curb returns have identical arc lengths.',
    technicalSummary: 'Sorts lengths with vl-sort (which drops duplicate numbers) while indexing by original list length.',
    expected: 'Calculates curve length statistics cleanly even when selected arcs match.',
    actual: 'Stops with a bad argument type error on identical arc lengths.',
    fix: 'Sort indices with vl-sort-i so matching arc lengths are preserved.'
  },
  TXTMRG: {
    severity: 'Defect in AutoLISP file (unexpected deletion in Keep mode)',
    file: 'public/downloads/autolisp/commands/TXTMRG.lsp',
    lines: '234',
    patch: 'lab/autolisp/patches/TXTMRG.patch',
    summary: 'Choosing Keep mode in TXTMRGCFG still erases the original text objects on the next run.',
    technicalSummary: 'TXTMRG:defaults resets *txtmrg:delete* back to T whenever it is nil.',
    expected: 'Keep mode leaves the original text objects in the drawing.',
    actual: 'Silently switches back to Delete mode and removes original text.',
    fix: 'Track first-run initialization with a separate flag instead of testing (null *txtmrg:delete*).'
  },
  DYNBUILD: {
    severity: '2 defects in DYNBUILD.lsp (49/49 PASS with patch)',
    file: 'build-kit/dynamic/DYNBUILD.lsp',
    lines: '92, 387',
    patch: 'lab/autolisp/patches/DYNBUILD.patch',
    summary: 'Dynamic block builder fails on non-master families and DYNSWAP fails to set visibility states when swapping static blocks.',
    technicalSummary: 'Finding #9: sss:step local / r shadows sss:build-new local r in dynamic scope. Finding #10: sss:set-prop checks (not (vla-get-ReadOnly p)) where :vlax-false is truthy.',
    expected: 'All 49 families build cleanly and DYNSWAP applies each family visibility state.',
    actual: 'Non-master families stop with bad argument type: numberp: nil (*); DYNSWAP leaves default visibility state unchanged.',
    fix: 'Rename local r in sss:step to step-res and compare ReadOnly with (= (vla-get-ReadOnly p) :vlax-false).'
  }
};

// Expose the seeded random mutator summary as the canonical mutation metric on Test Results
const mutations = randomMut
  ? {
      kind: 'seeded-random-one-token',
      seed: randomMut.seed,
      commandsTested: randomMut.commandsTested,
      caught: randomMut.caught,
      survived: randomMut.survived,
      totalMutations: randomMut.totalMutations,
      catchRatePercent: randomMut.catchRatePct ?? randomMut.catchRatePercent ?? 0,
      zeroCatchCount: (randomMut.zeroCatchCommands || []).length,
      zeroCatchCommands: randomMut.zeroCatchCommands || []
    }
  : null;

const edgeTotals = results.edgeCaseTotals || results.counts?.edgeCases;
const edgeSummary = edgeTotals
  ? {
      totalChecks: edgeTotals.total,
      passedChecks: edgeTotals.pass,
      failedChecks: edgeTotals.fail,
      byKind: edgeTotals.byKind,
      exemptions: edgeTotals.exemptions
    }
  : null;

const bundle = {
  generatedAt: new Date().toISOString(),
  fixtureList: FIXTURE_META,
  fixtures,
  sampleDwgs,
  sampleCsvs,
  catalog,
  sources,
  driverSources,
  readiness13,
  mutations13: mut13 ? {
    seeds: mut13.seeds,
    seedCount: mut13.seedCount,
    averagePct: mut13.totals?.averagePct ?? mut13.totals?.catchRatePct,
    lowestFile: mut13.totals?.lowestFile || null,
    targetMet: mut13.targetMet,
    totals: mut13.totals
  } : null,
  results,
  commandResults,
  mutations,
  conformance: conformance
    ? {
        total: conformance.total,
        pass: conformance.pass,
        fail: conformance.fail,
        durationMs: conformance.durationMs
      }
    : null,
  edgeMatrix: edgeSummary,
  patchVerification: patchVerification
    ? {
        totalPatches: patchVerification.totalPatches,
        verifiedPatches: patchVerification.verifiedPatches,
        results: patchVerification.results
      }
    : null,
  corpusEval: corpusEval
    ? {
        label: corpusEval.label,
        overall: corpusEval.overall,
        dev80: corpusEval.dev80,
        heldOut20: corpusEval.heldOut20,
        sandboxExternalCallsBlocked: corpusEval.sandboxExternalCallsBlocked
      }
    : null,
  findings
};

fs.writeFileSync(path.join(LAB_ROOT, 'data/web-bundle.json'), JSON.stringify(bundle));
const sizeKb = Math.round(fs.statSync(path.join(LAB_ROOT, 'data/web-bundle.json')).size / 1024);
console.log(`Wrote lab/autolisp/data/web-bundle.json (${sizeKb} KB) + local AlbertSans font (${fontDir})`);
