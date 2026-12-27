#!/usr/bin/env node
/**
 * SDS AutoLISP Test Lab Runner
 * Usage:
 *   node lab/autolisp/run.mjs --all            Run all 143 tracked .lsp files, aliases, full suite parity, strict edge cases, acceptance
 *   node lab/autolisp/run.mjs BQSELA           Run one command (single file + suite copy + edge cases + parity)
 *
 * Writes:
 *   lab/autolisp/results/results.json
 *   lab/autolisp/results/report.html
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AutoLispSession } from './engine/session.mjs';
import { hydrateFixtureDb } from './fixtures/load-fixture.mjs';
import { getDxfValue, wcsToUcs } from './engine/geometry.mjs';
import { SPECS_PART_1 } from './tests/specs-select-layer-text.mjs';
import { SPECS_PART_2 } from './tests/specs-edit-create-anno-wf.mjs';
import { testCadToolsFile, testDynBuildFile } from './tests/build-tool-specs.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LAB_ROOT = __dirname;
const REPO_ROOT = path.resolve(LAB_ROOT, '..', '..');
const FIXED_CLOCK_MS = Date.UTC(2026, 11, 23, 14, 30, 0);

export const ALL_SPECS = { ...SPECS_PART_1, ...SPECS_PART_2 };

const fixtureCache = new Map();
export function loadFixture(name) {
  if (!fixtureCache.has(name)) {
    fixtureCache.set(name, fs.readFileSync(path.join(LAB_ROOT, 'fixtures', name), 'utf8'));
  }
  return hydrateFixtureDb(fixtureCache.get(name), { name, clockMs: FIXED_CLOCK_MS });
}

export function readRepoFile(relPath) {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
}

const inventory = JSON.parse(fs.readFileSync(path.join(LAB_ROOT, 'data/inventory.json'), 'utf8'));
const catalog = JSON.parse(fs.readFileSync(path.join(LAB_ROOT, 'data/catalog.json'), 'utf8'));
const catalogMap = new Map(catalog.map(c => [c.command, c]));

const TRACKED_SYSVARS = [
  'CLAYER', 'CMDECHO', 'OSMODE', 'ORTHOMODE', 'TILEMODE', 'CTAB',
  'UCSORG', 'UCSXDIR', 'UCSYDIR', 'VIEWCTR', 'VIEWSIZE', 'VIEWTWIST',
  'VISRETAIN', 'ATTREQ', 'INSUNITS'
];

const POINT_PROMPT_KINDS = new Set(['GETPOINT', 'GRREAD', 'GETCORNER', 'GETANGLE', 'GETDIST']);

function roundVal(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v * 1e5) / 1e5 : String(v);
  if (Array.isArray(v)) return v.map(roundVal);
  return v;
}

function canonicalizeDxfPairs(pairs) {
  const VOLATILE_CODES = new Set([-1, 5, 330, 340, 350, 360]);
  return pairs
    .filter(([c]) => !VOLATILE_CODES.has(c))
    .map(([c, v]) => [c, roundVal(v)]);
}

function canonicalizeEntity(ent, db) {
  const xdata = ent.xdata && ent.xdata.size > 0
    ? [...ent.xdata.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([k, v]) => [k, v.map(([c, x]) => [c, roundVal(x)])])
    : [];
  const subs = ent.subentities
    ? ent.subentities
        .map(sid => db.getEntityById(sid))
        .filter(s => s && !s.deleted)
        .map(s => canonicalizeDxfPairs(s.dxf))
    : [];
  return {
    space: ent.space,
    dxf: canonicalizeDxfPairs(ent.dxf),
    effectiveName: ent.effectiveName || null,
    xdata,
    subs
  };
}

/**
 * Full canonical snapshot of database, exact selection, sysvars, and output for true suite parity.
 */
export function buildCanonicalState(db, res) {
  const entities = db.getTopLevelEntities()
    .map(e => canonicalizeEntity(e, db))
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));

  const layers = [...db.tables.LAYER.values()]
    .map(l => ({
      name: l.name,
      flags: getDxfValue(l.dxf, 70) || 0,
      color: getDxfValue(l.dxf, 62) ?? 7,
      linetype: getDxfValue(l.dxf, 6) || 'Continuous',
      plot: getDxfValue(l.dxf, 290) ?? 1
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const blocks = [...db.tables.BLOCK.values()]
    .filter(b => !b.isLayout)
    .map(b => ({
      name: b.name,
      isXref: !!b.isXref,
      basePoint: roundVal(b.basePoint),
      entities: (b.entities || []).filter(e => !e.deleted).map(e => canonicalizeDxfPairs(e.dxf))
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const views = [...db.tables.VIEW.values()]
    .map(v => ({
      name: v.name,
      center: roundVal(v.center),
      height: roundVal(v.height),
      width: roundVal(v.width)
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const ucsTable = [...db.tables.UCS.values()]
    .map(u => ({ name: u.name, org: roundVal(u.org), xdir: roundVal(u.xdir), ydir: roundVal(u.ydir) }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const selection = [...db.impliedSelection]
    .map(id => db.getEntityById(id))
    .filter(e => e && !e.deleted)
    .map(e => canonicalizeEntity(e, db))
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));

  const sysvars = {};
  for (const sv of TRACKED_SYSVARS) {
    sysvars[sv] = roundVal(db.getSysvar(sv));
  }

  return {
    status: res.status,
    undoDepth: res.undoDepth,
    entities,
    layers,
    blocks,
    views,
    ucsTable,
    layouts: [...db.layouts.keys()],
    selection,
    sysvars,
    output: String(res.output || '').replace(/\r\n/g, '\n').trim()
  };
}

function compareCanonicalStates(singleState, suiteState) {
  const diffs = [];
  if (!singleState || !suiteState) return diffs;
  if (singleState.status !== suiteState.status) {
    diffs.push(`status: single=${singleState.status} vs suite=${suiteState.status}`);
  }
  if (singleState.undoDepth !== suiteState.undoDepth) {
    diffs.push(`undoDepth: single=${singleState.undoDepth} vs suite=${suiteState.undoDepth}`);
  }
  if (JSON.stringify(singleState.entities) !== JSON.stringify(suiteState.entities)) {
    diffs.push(`entities: single(${singleState.entities.length}) != suite(${suiteState.entities.length}) database state`);
  }
  if (JSON.stringify(singleState.layers) !== JSON.stringify(suiteState.layers)) {
    diffs.push(`layers: single(${singleState.layers.length}) != suite(${suiteState.layers.length}) table state`);
  }
  if (JSON.stringify(singleState.blocks) !== JSON.stringify(suiteState.blocks)) {
    diffs.push(`blocks: single(${singleState.blocks.length}) != suite(${suiteState.blocks.length}) table state`);
  }
  if (JSON.stringify(singleState.views) !== JSON.stringify(suiteState.views)) {
    diffs.push(`views: single(${singleState.views.length}) != suite(${suiteState.views.length}) table state`);
  }
  if (JSON.stringify(singleState.ucsTable) !== JSON.stringify(suiteState.ucsTable)) {
    diffs.push(`ucsTable: single != suite`);
  }
  if (JSON.stringify(singleState.layouts) !== JSON.stringify(suiteState.layouts)) {
    diffs.push(`layouts: single=${singleState.layouts.join(',')} vs suite=${suiteState.layouts.join(',')}`);
  }
  if (JSON.stringify(singleState.selection) !== JSON.stringify(suiteState.selection)) {
    diffs.push(`selection: single(${singleState.selection.length}) != suite(${suiteState.selection.length}) exact entities`);
  }
  const svDiffs = [];
  for (const sv of TRACKED_SYSVARS) {
    if (JSON.stringify(singleState.sysvars[sv]) !== JSON.stringify(suiteState.sysvars[sv])) {
      svDiffs.push(`${sv}(${JSON.stringify(singleState.sysvars[sv])} vs ${JSON.stringify(suiteState.sysvars[sv])})`);
    }
  }
  if (svDiffs.length > 0) diffs.push(`sysvars: ${svDiffs.join(', ')}`);
  if (singleState.output !== suiteState.output) {
    diffs.push(`output differs (single ${singleState.output.length}ch vs suite ${suiteState.output.length}ch)`);
  }
  return diffs;
}

function countSpecAssertions(spec) {
  // Base invariant checks run on every passing command: balanced undo, CMDECHO restore, 0 handled errors
  let count = 3;
  if (spec && typeof spec.verify === 'function') {
    const src = spec.verify.toString();
    const matches = src.match(/\bassert(?:ExactSelection|SelectionHandles|Approx|Coords|Layer|Text|View|Equal)?\s*\(/g);
    count += matches ? matches.length : 0;
  }
  return count;
}

function hasInvalidNumbers(db) {
  for (const e of db.getTopLevelEntities()) {
    for (const [, val] of e.dxf) {
      if (typeof val === 'number' && !Number.isFinite(val)) return true;
      if (Array.isArray(val) && val.some(n => typeof n === 'number' && !Number.isFinite(n))) return true;
    }
  }
  return false;
}

/**
 * Execute one command from a given .lsp file path (or overridden source string) using its spec.
 */
export async function runCommandSpec(cmdName, lspRelPath, spec, { sourceOverride = null, includeCanonical = false } = {}) {
  const t0 = performance.now();
  const db = loadFixture(spec.fixture || 'street-plan.dxf');
  const session = new AutoLispSession({ db, clockMs: FIXED_CLOCK_MS });
  const source = sourceOverride !== null ? sourceOverride : readRepoFile(lspRelPath);

  let loadErr = null;
  try {
    await session.loadSource(source, lspRelPath);
  } catch (err) {
    loadErr = err;
  }
  if (loadErr) {
    return {
      command: cmdName,
      file: lspRelPath,
      status: loadErr.code === 'UNSUPPORTED' ? 'UNSUPPORTED' : 'FAIL',
      fault: loadErr.code === 'UNSUPPORTED' ? 'emulator' : 'load',
      reason: loadErr.message,
      ref: spec.ref,
      durationMs: Math.round(performance.now() - t0)
    };
  }

  if (spec.setup) spec.setup(session, db);
  const restoreVars = [
    'CMDECHO', 'OSMODE', 'EXPERT', 'SELECTIONCYCLING', 'PEDITACCEPT', 'UCSFOLLOW', 'FILEDIA',
    'DIMTIH', 'DIMTOH', 'DYNPROMPT', 'ORTHOMODE', 'PICKFIRST', 'NOMUTT', 'REGENMODE',
    'MIRRTEXT', 'ATTREQ', 'COPYMODE', 'VISRETAIN'
  ];
  const varsBefore = Object.fromEntries(restoreVars.map(v => [v, db.getSysvar(v)]));
  const answers = typeof spec.answers === 'function' ? spec.answers(session, db) : (spec.answers || []);
  const res = await session.runCommand(cmdName, answers);
  const canonicalState = includeCanonical ? buildCanonicalState(db, res) : null;

  // Honest limits: check UNSUPPORTED first
  if (res.status === 'UNSUPPORTED') {
    return {
      command: cmdName,
      file: lspRelPath,
      status: 'UNSUPPORTED',
      unsupportedFeature: res.error?.feature || spec.expectUnsupported || 'unknown',
      reason: res.error?.message || 'Unsupported feature',
      ref: spec.ref,
      steps: res.steps,
      durationMs: Math.round(performance.now() - t0),
      diff: res.diff,
      output: res.output.slice(0, 600),
      selectionCount: db.impliedSelection.length,
      canonicalState
    };
  }
  if (res.status === 'STEP_LIMIT' || res.status === 'ERROR') {
    return {
      command: cmdName,
      file: lspRelPath,
      status: 'FAIL',
      fault: 'runtime',
      reason: `${res.status}: ${res.error?.message} (${res.error?.file}:${res.error?.line})`,
      stack: res.error?.stack || [],
      ref: spec.ref,
      steps: res.steps,
      durationMs: Math.round(performance.now() - t0),
      diff: res.diff,
      output: res.output.slice(0, 600),
      selectionCount: db.impliedSelection.length,
      canonicalState
    };
  }
  if (res.handledErrors.length > 0) {
    return {
      command: cmdName,
      file: lspRelPath,
      status: 'FAIL',
      fault: 'runtime-handled',
      reason: `Handled runtime error in *error*: ${res.handledErrors[0].message} (${res.handledErrors[0].file}:${res.handledErrors[0].line})`,
      ref: spec.ref,
      steps: res.steps,
      durationMs: Math.round(performance.now() - t0),
      diff: res.diff,
      output: res.output.slice(0, 600),
      selectionCount: db.impliedSelection.length,
      canonicalState
    };
  }

  // Verify balanced undo, restored CMDECHO, finite coordinates, and hand-derived expectations
  try {
    if (res.undoDepth !== 0) {
      throw new Error(`Unbalanced UNDO depth (${res.undoDepth}) — missing UNDO _End`);
    }
    for (const v of restoreVars) {
      const afterV = db.getSysvar(v);
      if (afterV !== varsBefore[v]) {
        throw new Error(`${v} leaked: before=${varsBefore[v]}, after=${afterV}`);
      }
    }
    if (hasInvalidNumbers(db)) {
      throw new Error('Produced non-finite (NaN/Infinity) entity coordinate or DXF number');
    }
    if (spec.expectUnsupported) {
      throw new Error(`Expected UNSUPPORTED (${spec.expectUnsupported}) but finished OK`);
    }
    if (spec.verify) {
      spec.verify(res, session, db);
    }
  } catch (err) {
    return {
      command: cmdName,
      file: lspRelPath,
      status: 'FAIL',
      fault: spec.knownLispDefect ? 'lisp' : 'assertion',
      reason: err.message,
      knownLispDefect: spec.knownLispDefect || null,
      ref: spec.ref,
      steps: res.steps,
      durationMs: Math.round(performance.now() - t0),
      diff: res.diff,
      output: res.output.slice(0, 600),
      selectionCount: db.impliedSelection.length,
      canonicalState
    };
  }

  // Run optional additional branch scenarios (for high mutation coverage across multi-branch commands!)
  let extraScenarioAssertions = 0;
  if (Array.isArray(spec.extraScenarios) && spec.extraScenarios.length > 0) {
    for (const sc of spec.extraScenarios) {
      const scDb = loadFixture(sc.fixture || spec.fixture || 'street-plan.dxf');
      const scSession = new AutoLispSession({ db: scDb, clockMs: FIXED_CLOCK_MS });
      await scSession.loadSource(source, lspRelPath);
      if (sc.setup) sc.setup(scSession, scDb);
      const scCmdecho0 = scDb.getSysvar('CMDECHO');
      const scAns = typeof sc.answers === 'function' ? sc.answers(scSession, scDb) : (sc.answers || []);
      const scRes = await scSession.runCommand(sc.command || cmdName, scAns);
      try {
        if (scRes.status === 'UNSUPPORTED') throw new Error(`Scenario "${sc.name}" hit UNSUPPORTED: ${scRes.error?.message}`);
        if (scRes.status === 'ERROR' || scRes.status === 'STEP_LIMIT') throw new Error(`Scenario "${sc.name}" crashed: ${scRes.error?.message}`);
        if (!sc.expectHandledError && scRes.handledErrors.length > 0) throw new Error(`Scenario "${sc.name}" handled error: ${scRes.handledErrors[0].message}`);
        if (scRes.undoDepth !== 0) throw new Error(`Scenario "${sc.name}" unbalanced UNDO (${scRes.undoDepth})`);
        if (scDb.getSysvar('CMDECHO') !== scCmdecho0) throw new Error(`Scenario "${sc.name}" leaked CMDECHO`);
        if (hasInvalidNumbers(scDb)) throw new Error(`Scenario "${sc.name}" produced NaN coordinates`);
        if (sc.verify) sc.verify(scRes, scSession, scDb);
        extraScenarioAssertions += countSpecAssertions(sc);
      } catch (err) {
        return {
          command: cmdName,
          file: lspRelPath,
          status: 'FAIL',
          fault: spec.knownLispDefect ? 'lisp' : 'scenario',
          reason: `[${sc.name}] ${err.message}`,
          ref: spec.ref,
          steps: res.steps + scRes.steps,
          durationMs: Math.round(performance.now() - t0),
          diff: res.diff,
          output: res.output.slice(0, 600),
          selectionCount: db.impliedSelection.length,
          canonicalState
        };
      }
    }
  }

  return {
    command: cmdName,
    file: lspRelPath,
    status: 'PASS',
    ref: spec.ref,
    proofSummary: spec.proofSummary || spec.ref,
    assertionsCount: countSpecAssertions(spec) + extraScenarioAssertions,
    scenariosRun: 1 + (spec.extraScenarios ? spec.extraScenarios.length : 0),
    steps: res.steps,
    durationMs: Math.round(performance.now() - t0),
    diff: res.diff,
    output: res.output.slice(0, 600),
    selectionCount: db.impliedSelection.length,
    prompts: res.prompts,
    canonicalState
  };
}

/**
 * Run strict, universal edge-case battery (empty, cancel, locked, rotated-ucs)
 * on EVERY passing command where applicable, recording explicit exemptions with reasons.
 * Never ignores UNSUPPORTED, ERROR, STEP_LIMIT, handledErrors, unbalanced UNDO, or leaked sysvars!
 */
export async function runEdgeCases(cmdName, lspRelPath, spec, mainResult, { sourceOverride = null } = {}) {
  const edgeResults = [];
  const exemptions = [];
  const src = sourceOverride !== null ? sourceOverride : readRepoFile(lspRelPath);
  const srcNoComments = src.replace(/;[^\r\n]*/g, '');
  const prompts = mainResult.prompts || [];
  const hasPrompts = prompts.length > 0;
  // Detect commands that DO prompt interactively when no PICKFIRST implied selection is pre-populated
  const canPromptWhenUnselected = hasPrompts || /\(\s*(?:entsel|nentsel|getpoint|getcorner|getdist|getangle|getorient|getkword|getstring|getint|getreal|getfiled|grread|start_dialog)\b/i.test(srcNoComments)
    || /\(\s*ssget(?:\s*\)|\s+['(]|\s+["'](?:_?:|:|_?\$|\+))/i.test(srcNoComments);
  const takesPoints = spec.takesPoints === true
    || prompts.some(p => POINT_PROMPT_KINDS.has(p.kind))
    || /\(\s*(?:getpoint|getcorner|grread|trans)\b/i.test(srcNoComments);
  const modifiesEntities =
    spec.testsLockedLayer === true ||
    (mainResult.diff && (mainResult.diff.modified.length > 0 || mainResult.diff.deleted.length > 0));
  const explicitExempt = spec.exemptions || {};
  const edgeRestoreVars = [
    'CMDECHO', 'OSMODE', 'EXPERT', 'SELECTIONCYCLING', 'PEDITACCEPT', 'UCSFOLLOW', 'FILEDIA',
    'DIMTIH', 'DIMTOH', 'DYNPROMPT', 'ORTHOMODE', 'PICKFIRST', 'NOMUTT', 'REGENMODE',
    'MIRRTEXT', 'ATTREQ', 'COPYMODE', 'VISRETAIN'
  ];

  // ---- 1. EMPTY SELECTION / EMPTY DRAWING ----
  if (explicitExempt.empty) {
    exemptions.push({ kind: 'empty', reason: explicitExempt.empty });
  } else {
    try {
      const useEmptyDb = spec.edgeCases?.includes('empty-db') || !canPromptWhenUnselected;
      const db = loadFixture(useEmptyDb ? 'empty-model.dxf' : (spec.fixture || 'street-plan.dxf'));
      const session = new AutoLispSession({ db, clockMs: FIXED_CLOCK_MS });
      await session.loadSource(src, lspRelPath);
      if (spec.setup && !useEmptyDb) spec.setup(session, db);
      // Clear implied selection so PICKFIRST commands truly test their empty-selection prompt!
      db.impliedSelection = [];
      const vars0 = Object.fromEntries(edgeRestoreVars.map(v => [v, db.getSysvar(v)]));
      const res = await session.runCommand(cmdName, [{ empty: true }, { empty: true }, { cancelled: true }]);
      if (res.status === 'UNSUPPORTED' || res.status === 'ERROR' || res.status === 'STEP_LIMIT') {
        throw new Error(`Empty input returned ${res.status}: ${res.error?.message}`);
      }
      if (res.handledErrors.length > 0) {
        throw new Error(`Empty input raised handled error: ${res.handledErrors[0].message}`);
      }
      if (res.undoDepth !== 0) throw new Error(`Empty input unbalanced UNDO: ${res.undoDepth}`);
      for (const v of edgeRestoreVars) {
        if (db.getSysvar(v) !== vars0[v]) throw new Error(`Empty input leaked ${v} (${vars0[v]} -> ${db.getSysvar(v)})`);
      }
      edgeResults.push({ kind: 'empty', status: 'PASS' });
    } catch (err) {
      edgeResults.push({ kind: 'empty', status: 'FAIL', reason: err.message });
    }
  }

  // ---- 2. MID-PROMPT CANCEL ----
  if (explicitExempt.cancel) {
    exemptions.push({ kind: 'cancel', reason: explicitExempt.cancel });
  } else if (!canPromptWhenUnselected) {
    exemptions.push({ kind: 'cancel', reason: 'Zero-prompt command has no interactive prompt to cancel mid-execution' });
  } else {
    try {
      const db = loadFixture(spec.fixture || 'street-plan.dxf');
      const session = new AutoLispSession({ db, clockMs: FIXED_CLOCK_MS });
      await session.loadSource(src, lspRelPath);
      if (spec.setup) spec.setup(session, db);
      // Clear implied selection if the main run had no prompts so PICKFIRST commands enter their prompt & cancel cleanly!
      if (!hasPrompts) db.impliedSelection = [];
      const vars0 = Object.fromEntries(edgeRestoreVars.map(v => [v, db.getSysvar(v)]));
      const res = await session.runCommand(cmdName, [{ cancelled: true }]);
      if (res.status === 'UNSUPPORTED' || res.status === 'ERROR' || res.status === 'STEP_LIMIT') {
        throw new Error(`Cancel returned ${res.status}: ${res.error?.message}`);
      }
      if (res.handledErrors.length > 0) {
        throw new Error(`Cancel raised handled error: ${res.handledErrors[0].message}`);
      }
      if (/\berror\s*:/i.test(res.output)) {
        throw new Error(`Cancel printed error message instead of silencing cancel: ${res.output.trim().slice(0, 120)}`);
      }
      if (res.undoDepth !== 0) throw new Error(`Cancel left unbalanced UNDO: ${res.undoDepth}`);
      for (const v of edgeRestoreVars) {
        if (db.getSysvar(v) !== vars0[v]) throw new Error(`Cancel leaked ${v} (${vars0[v]} -> ${db.getSysvar(v)})`);
      }
      // If the command has >= 2 prompts, also test mid-command cancel at prompt #2 (exercises post-selection UNDO/sysvar cleanup!)
      if (prompts.length >= 2) {
        const db2 = loadFixture(spec.fixture || 'street-plan.dxf');
        const sess2 = new AutoLispSession({ db: db2, clockMs: FIXED_CLOCK_MS });
        await sess2.loadSource(src, lspRelPath);
        if (spec.setup) spec.setup(sess2, db2);
        const vars2 = Object.fromEntries(edgeRestoreVars.map(v => [v, db2.getSysvar(v)]));
        const fullAns = typeof spec.answers === 'function' ? spec.answers(sess2, db2) : (spec.answers || []);
        const midAns = fullAns.length >= 1 ? [fullAns[0], { cancelled: true }] : [{ cancelled: true }];
        const res2 = await sess2.runCommand(cmdName, midAns);
        if (res2.status === 'UNSUPPORTED' || res2.status === 'ERROR' || res2.status === 'STEP_LIMIT') {
          throw new Error(`Mid-prompt cancel returned ${res2.status}: ${res2.error?.message}`);
        }
        if (res2.handledErrors.length > 0) {
          throw new Error(`Mid-prompt cancel raised handled error: ${res2.handledErrors[0].message}`);
        }
        if (/\berror\s*:/i.test(res2.output)) {
          throw new Error(`Mid-prompt cancel printed error message: ${res2.output.trim().slice(0, 120)}`);
        }
        if (res2.undoDepth !== 0) throw new Error(`Mid-prompt cancel left unbalanced UNDO: ${res2.undoDepth}`);
        for (const v of edgeRestoreVars) {
          if (db2.getSysvar(v) !== vars2[v]) throw new Error(`Mid-prompt cancel leaked ${v} (${vars2[v]} -> ${db2.getSysvar(v)})`);
        }
      }
      edgeResults.push({ kind: 'cancel', status: 'PASS' });
    } catch (err) {
      edgeResults.push({ kind: 'cancel', status: 'FAIL', reason: err.message });
    }
  }

  // ---- 3. LOCKED LAYER PROTECTION ----
  if (explicitExempt.locked) {
    exemptions.push({ kind: 'locked', reason: explicitExempt.locked });
  } else if (!modifiesEntities) {
    const reason = (mainResult.diff?.added?.length > 0)
      ? 'Creation-only command adds new geometry on current layer without modifying existing entities'
      : 'Non-mutating command (selection, query, view/UCS, layer-table, or export only)';
    exemptions.push({ kind: 'locked', reason });
  } else {
    try {
      const db = loadFixture(spec.fixture || 'street-plan.dxf');
      const session = new AutoLispSession({ db, clockMs: FIXED_CLOCK_MS });
      await session.loadSource(src, lspRelPath);
      if (spec.setup) spec.setup(session, db);
      // Lock ALL layers that hold existing fixture entities. If the command also creates new entities
      // on CLAYER, place CLAYER on a fresh unlocked working layer so creation succeeds while every
      // pre-existing fixture entity remains strictly protected on a locked layer.
      const existingLayers = new Set(db.getTopLevelEntities().map(e => (getDxfValue(e.dxf, 8) || '0').toUpperCase()));
      for (const lyr of db.tables.LAYER.values()) {
        if (!existingLayers.has(lyr.name.toUpperCase())) continue;
        const flags = getDxfValue(lyr.dxf, 70) || 0;
        const idx70 = lyr.dxf.findIndex(([c]) => c === 70);
        if (idx70 >= 0) lyr.dxf[idx70][1] = flags | 4;
        else lyr.dxf.push([70, flags | 4]);
      }
      if (mainResult.diff?.added?.length > 0 && existingLayers.has((db.getSysvar('CLAYER') || '0').toUpperCase())) {
        db.ensureLayer('SDS_UNLOCKED_WORK');
        db.setSysvar('CLAYER', 'SDS_UNLOCKED_WORK');
      }
      const lockedSnapBefore = new Map();
      for (const e of db.getTopLevelEntities()) {
        lockedSnapBefore.set(e.id, JSON.stringify(canonicalizeEntity(e, db)));
      }
      const vars0 = Object.fromEntries(edgeRestoreVars.map(v => [v, db.getSysvar(v)]));
      const answers = typeof spec.answers === 'function' ? spec.answers(session, db) : (spec.answers || []);
      // Append cancel sentinel in case a command rejects the locked entity pick and loops back to re-prompt (e.g., CB/RB)
      const res = await session.runCommand(cmdName, [...answers, { cancelled: true }]);
      if (res.status === 'UNSUPPORTED' || res.status === 'ERROR' || res.status === 'STEP_LIMIT') {
        throw new Error(`Locked-layer run returned ${res.status}: ${res.error?.message}`);
      }
      const unexpectedHandled = res.handledErrors.filter(e => !e.userTriggered);
      if (unexpectedHandled.length > 0) {
        throw new Error(`Locked-layer run raised handled error: ${unexpectedHandled[0].message}`);
      }
      if (res.undoDepth !== 0) throw new Error(`Locked-layer run left unbalanced UNDO: ${res.undoDepth}`);
      for (const v of edgeRestoreVars) {
        if (db.getSysvar(v) !== vars0[v]) throw new Error(`Locked-layer run leaked ${v} (${vars0[v]} -> ${db.getSysvar(v)})`);
      }
      for (const [id, beforeJson] of lockedSnapBefore.entries()) {
        const entAfter = db.getEntityById(id);
        if (!entAfter || entAfter.deleted) {
          throw new Error(`Locked-layer entity #${id} was deleted!`);
        }
        const afterJson = JSON.stringify(canonicalizeEntity(entAfter, db));
        if (afterJson !== beforeJson) {
          throw new Error(`Locked-layer entity #${id} (${getDxfValue(entAfter.dxf, 0)} on ${getDxfValue(entAfter.dxf, 8)}) was modified!`);
        }
      }
      edgeResults.push({ kind: 'locked', status: 'PASS', lockedEntitiesChecked: lockedSnapBefore.size });
    } catch (err) {
      edgeResults.push({ kind: 'locked', status: 'FAIL', reason: err.message });
    }
  }

  // ---- 4. ROTATED UCS (30° Z-rotation + origin shift (15, 25, 0)) ----
  if (explicitExempt.rotatedUcs) {
    exemptions.push({ kind: 'rotated-ucs', reason: explicitExempt.rotatedUcs });
  } else if (!takesPoints) {
    exemptions.push({ kind: 'rotated-ucs', reason: 'Command does not prompt for coordinates or perform UCS point transforms' });
  } else {
    try {
      const db = loadFixture(spec.fixture || 'street-plan.dxf');
      const session = new AutoLispSession({ db, clockMs: FIXED_CLOCK_MS });
      await session.loadSource(src, lspRelPath);
      if (spec.setup) spec.setup(session, db);
      const ang = Math.PI / 6; // 30 degrees
      db.setUcs([15, 25, 0], [Math.cos(ang), Math.sin(ang), 0], [-Math.sin(ang), Math.cos(ang), 0]);
      const vars0 = Object.fromEntries(edgeRestoreVars.map(v => [v, db.getSysvar(v)]));
      const rawAnswers = typeof spec.answers === 'function' ? spec.answers(session, db) : (spec.answers || []);
      // Convert WCS fixture coordinates in scripted point answers to current rotated UCS
      // (simulating the user clicking the same physical drawing locations while UCS is rotated 30°)
      const ucsAnswers = rawAnswers.map(a => {
        if (!a || typeof a !== 'object') return a;
        if (a.point && Array.isArray(a.point) && !a.entityId && a.type === undefined) {
          return { ...a, point: wcsToUcs(a.point, db.getUcs()) };
        }
        if (a.type !== undefined && a.point && Array.isArray(a.point)) {
          return { ...a, point: wcsToUcs(a.point, db.getUcs()) };
        }
        return a;
      });
      const res = await session.runCommand(cmdName, ucsAnswers);
      if (res.status === 'UNSUPPORTED' || res.status === 'ERROR' || res.status === 'STEP_LIMIT') {
        throw new Error(`Rotated-UCS run returned ${res.status}: ${res.error?.message}`);
      }
      if (res.handledErrors.length > 0) {
        throw new Error(`Rotated-UCS run raised handled error: ${res.handledErrors[0].message}`);
      }
      if (res.undoDepth !== 0) throw new Error(`Rotated-UCS run left unbalanced UNDO: ${res.undoDepth}`);
      for (const v of edgeRestoreVars) {
        if (db.getSysvar(v) !== vars0[v]) throw new Error(`Rotated-UCS run leaked ${v} (${vars0[v]} -> ${db.getSysvar(v)})`);
      }
      if (hasInvalidNumbers(db)) throw new Error('Rotated-UCS run produced non-finite coordinates');
      if (spec.verifyRotatedUcs) spec.verifyRotatedUcs(res, session, db);
      edgeResults.push({ kind: 'rotated-ucs', status: 'PASS', angleDeg: 30, origin: [15, 25, 0] });
    } catch (err) {
      edgeResults.push({ kind: 'rotated-ucs', status: 'FAIL', reason: err.message });
    }
  }

  return { edgeResults, exemptions };
}

/**
 * Test every alias defined in a file at least to the same first prompt (or full run if promptless) as its parent.
 */
async function runAliasCheck(aliasName, parentCmd, lspRelPath, spec) {
  const db = loadFixture(spec?.fixture || 'street-plan.dxf');
  const session = new AutoLispSession({ db, clockMs: FIXED_CLOCK_MS });
  try {
    await session.loadSource(readRepoFile(lspRelPath), lspRelPath);
    if (spec?.setup) spec.setup(session, db);
    const answers = typeof spec?.answers === 'function' ? spec.answers(session, db) : [];
    const firstAnswers = answers.length > 0 ? [{ cancelled: true }] : [];
    const res = await session.runCommand(aliasName, firstAnswers);
    if (res.status === 'UNSUPPORTED' && !spec?.expectUnsupported) {
      return { alias: aliasName, parent: parentCmd, status: 'UNSUPPORTED', reason: res.error?.message };
    }
    if (res.status === 'ERROR' || res.status === 'STEP_LIMIT') {
      return { alias: aliasName, parent: parentCmd, status: 'FAIL', reason: res.error?.message };
    }
    return {
      alias: aliasName,
      parent: parentCmd,
      status: res.status === 'UNSUPPORTED' ? 'UNSUPPORTED' : 'PASS',
      firstPrompt: res.prompts[0]?.kind || (answers.length === 0 ? 'NONE' : 'DISPATCHED')
    };
  } catch (err) {
    return { alias: aliasName, parent: parentCmd, status: 'FAIL', reason: err.message };
  }
}

/**
 * Run pipeline/sds_runtime_acceptance.lsp in BOTH SDSQASINGLE and SDSQASUITE modes.
 */
async function runAcceptanceHarness() {
  const lspRel = 'pipeline/sds_runtime_acceptance.lsp';
  const modes = ['SINGLE', 'SUITE'];
  const details = [];
  let allPass = true;
  for (const mode of modes) {
    const db = loadFixture('empty-model.dxf');
    db.setSysvar('DWGTITLED', 0);
    db.modified = false;
    const session = new AutoLispSession({ db, clockMs: FIXED_CLOCK_MS });
    const vfsRoot = 'C:\\SDS_VFS\\SDS_REPO\\public\\downloads\\autolisp';
    for (const f of ['EASYTEXT.lsp', 'EASYSELECT.lsp', 'EASYEDIT.lsp', 'EASYWORKFLOW.lsp',
                     'commands/TEXTFLIP.lsp', 'commands/LAYCB.lsp', 'commands/COPYINPLACE.lsp', 'commands/LISPY.lsp']) {
      session.vfs.writeFile(`${vfsRoot}\\${f.replace(/\//g, '\\')}`, readRepoFile(`public/downloads/autolisp/${f}`), FIXED_CLOCK_MS);
    }
    await session.loadSource(readRepoFile(lspRel), lspRel);
    const cmd = mode === 'SINGLE' ? 'SDSQASINGLE' : 'SDSQASUITE';
    const res = await session.runCommand(cmd, [{ path: `${vfsRoot}\\EASYTEXT.lsp` }]);
    const logs = session.vfs.listAllFiles().filter(f => f.path.endsWith(`.${mode}.log`));
    const logText = logs.length === 1 ? session.vfs.readFile(logs[0].path) : '';
    const rows = logText.trim() ? logText.trim().split('\n') : [];
    const passRows = rows.slice(1, -2);
    const ok = res.status === 'OK' && rows.length === 27 && rows[rows.length - 1] === 'END|PASS' &&
               passRows.length === 24 && new Set(passRows).size === 24 && passRows.every(r => r.startsWith('PASS|'));
    if (!ok) allPass = false;
    details.push({ mode, command: cmd, status: ok ? 'PASS' : 'FAIL', rows: rows.length, passRecords: passRows.length });
  }
  return {
    file: lspRel,
    category: 'acceptance',
    status: allPass ? 'PASS' : 'FAIL',
    modes: details
  };
}

/**
 * Run build-kit/dynamic/ and pre-migration build tools on the REAL repository DWGs & CSV:
 *   - CAD-TOOLS.lsp (both copies): DYNEXPORT on real public/blocklab/dwg/DYNBLK-ARROW-LT.dwg
 *   - DYNBUILD.lsp (both copies): DYNTEST, DYNONE, DYNBUILD (49 families), DYNSWAP on real
 *     build-kit/dynamic/DYNAMIC-SOURCE.dwg, masters/*.dwg from DYNBUILD.zip, and DYNAMIC-FAMILY-MAP.csv.
 * Also tests patched DYNBUILD.lsp (via patches/DYNBUILD.patch, never modifying tracked source) so
 * both the real LISP defect (Finding #9) and the 49/49 patched proof are recorded honestly.
 */
async function runBuildTools() {
  const buildFiles = inventory.files.filter(f => f.category === 'build-tool');
  const results = [];
  for (const bf of buildFiles) {
    if (bf.path.endsWith('CAD-TOOLS.lsp')) {
      results.push(await testCadToolsFile(bf.path));
    } else if (bf.path.endsWith('DYNBUILD.lsp')) {
      const isPreMigration = bf.path.includes('pre-root-migration');
      const unpatched = await testDynBuildFile(bf.path, { usePatch: false, runFull49: !isPreMigration });
      if (unpatched.status !== 'PASS') {
        const patched = await testDynBuildFile(bf.path, { usePatch: true, runFull49: true });
        unpatched.patchedResult = {
          patch: 'lab/autolisp/patches/DYNBUILD.patch',
          status: patched.status,
          reason: patched.reason,
          commands: patched.commands
        };
      }
      results.push(unpatched);
    }
  }
  return results;
}

function renderHtmlReport(report) {
  const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const rows = report.files.map(f => {
    const badgeCls = f.status === 'PASS' ? 'pass' : (f.status === 'UNSUPPORTED' ? 'unsup' : (f.status === 'FAIL' ? 'fail' : 'notrun'));
    const proof = f.proof ? `${f.proof.assertionsCount} checks · edges: ${f.proof.edgeCasesRun.join(',') || 'none'}` : '';
    return `<tr>
      <td><code>${esc(f.file)}</code></td>
      <td>${esc(f.category)}</td>
      <td><span class="st ${badgeCls}">${esc(f.status)}</span></td>
      <td>${esc(f.durationMs ?? '')}</td>
      <td>${esc(proof)}</td>
      <td>${esc(f.reason || f.detail || '')}</td>
    </tr>`;
  }).join('\n');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>SDS AutoLISP Lab — Test Report</title>
<style>
  :root { --slate:#00242E; --emerald:#00574A; --jade:#1B795A; --pale:#D9F1D6; --cream:#EEEDE8; --grid:#E7E8E8; }
  body { font-family:"Albert Sans",system-ui,sans-serif; color:var(--slate); background:#fff; margin:0; padding:1.5rem 2rem; line-height:1.45; }
  h1 { margin:0 0 .35rem; font-size:1.5rem; }
  .meta { color:#455d64; font-size:.9rem; margin-bottom:1.25rem; }
  .cards { display:grid; grid-template-columns:repeat(auto-fit,minmax(150px,1fr)); gap:.75rem; margin-bottom:1.5rem; }
  .card { border:1px solid var(--grid); border-top:4px solid var(--emerald); border-radius:8px; padding:.75rem 1rem; background:#fff; }
  .card b { display:block; font-size:1.55rem; color:var(--emerald); }
  .card.fail { border-top-color:#c8463d; } .card.fail b { color:#c8463d; }
  .card.unsup { border-top-color:#d9a21b; } .card.unsup b { color:#9a6b00; }
  table { width:100%; border-collapse:collapse; font-size:.85rem; }
  th { background:var(--emerald); color:#fff; text-align:left; padding:.55rem .7rem; position:sticky; top:0; }
  td { border-bottom:1px solid var(--grid); padding:.45rem .7rem; vertical-align:top; }
  tr:nth-child(even) td { background:#f8f9f8; }
  .st { display:inline-block; padding:.1rem .55rem; border-radius:999px; font-weight:700; font-size:.75rem; }
  .st.pass { background:var(--pale); color:var(--emerald); }
  .st.fail { background:#fde8e6; color:#b42318; }
  .st.unsup { background:#fff4d6; color:#8a5a00; }
  .st.notrun { background:var(--cream); color:#536870; }
  code { font-family:ui-monospace,Consolas,monospace; font-size:.82rem; }
</style>
</head>
<body>
  <h1>SDS AutoLISP Test Lab — Full Corpus Report</h1>
  <p class="meta">Emulator run only (not verified in AutoCAD). Commit <code>${esc(report.commit)}</code> · Generated ${esc(report.generatedAt)}</p>
  <div class="cards">
    <div class="card"><span>Files PASS</span><b>${report.counts.files.PASS}</b></div>
    <div class="card fail"><span>Files FAIL</span><b>${report.counts.files.FAIL}</b></div>
    <div class="card unsup"><span>Files UNSUPPORTED</span><b>${report.counts.files.UNSUPPORTED}</b></div>
    <div class="card"><span>Files NOT RUN</span><b>${report.counts.files.NOT_RUN}</b></div>
    <div class="card"><span>Commands PASS</span><b>${report.counts.commands.PASS}</b></div>
    <div class="card"><span>Edge Cases Run</span><b>${report.edgeCaseTotals.total}</b></div>
    <div class="card"><span>Full Suite Parity Diffs</span><b>${report.suiteParityDiffs.length}</b></div>
  </div>
  <table>
    <thead><tr><th>File</th><th>Category</th><th>Status</th><th>ms</th><th>Proof</th><th>Evidence / Reason</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
</body>
</html>`;
}

// ---- Main CLI Entry ----
async function main() {
  const args = process.argv.slice(2);
  const targetArg = args.find(a => !a.startsWith('--'));
  const runAll = args.includes('--all') || !targetArg;

  const singleFiles = inventory.files.filter(f => f.category === 'command');
  const missingSpecs = singleFiles
    .map(f => path.basename(f.path, '.lsp'))
    .filter(name => !ALL_SPECS[name]);
  if (missingSpecs.length > 0) {
    console.error(`Missing calibrated specs for ${missingSpecs.length} command(s): ${missingSpecs.join(', ')}`);
  }

  if (!runAll && targetArg) {
    const cmd = targetArg.toUpperCase();
    const spec = ALL_SPECS[cmd];
    if (!spec) {
      console.error(`No spec found for command "${cmd}"`);
      process.exit(1);
    }
    const singleRel = `public/downloads/autolisp/commands/${cmd}.lsp`;
    const r = await runCommandSpec(cmd, singleRel, spec, { includeCanonical: true });
    const edgeBundle = r.status === 'PASS' ? await runEdgeCases(cmd, singleRel, spec, r) : { edgeResults: [], exemptions: [] };
    const catEntry = catalogMap.get(cmd);
    let suiteRes = null;
    let parityDiffs = [];
    if (catEntry?.suiteFile) {
      suiteRes = await runCommandSpec(cmd, catEntry.suiteFile, spec, { includeCanonical: true });
      parityDiffs = compareCanonicalStates(r.canonicalState, suiteRes.canonicalState);
    }
    const { canonicalState: _s1, ...cleanSingle } = r;
    const cleanSuite = suiteRes ? (({ canonicalState: _s2, ...rest }) => rest)(suiteRes) : null;
    console.log(JSON.stringify({ single: cleanSingle, edgeCases: edgeBundle.edgeResults, exemptions: edgeBundle.exemptions, suite: cleanSuite, parityDiffs }, null, 2));
    process.exit(r.status === 'FAIL' ? 1 : 0);
  }

  // Full --all run across all 143 files!
  const fileResults = [];
  const commandResults = [];
  const aliasResults = [];
  const suiteParityDiffs = [];
  const singleCanonicalMap = new Map();
  const edgeTotals = { total: 0, pass: 0, fail: 0, byKind: { empty: 0, cancel: 0, locked: 0, 'rotated-ucs': 0 }, exemptions: 0 };

  // 1. All 130 single command files
  for (const sf of singleFiles) {
    const cmd = path.basename(sf.path, '.lsp');
    const spec = ALL_SPECS[cmd];
    if (!spec) {
      fileResults.push({ file: sf.path, category: 'command', status: 'NOT_RUN', reason: 'Missing calibrated spec' });
      commandResults.push({ command: cmd, source: 'single', file: sf.path, status: 'NOT_RUN' });
      continue;
    }
    const r = await runCommandSpec(cmd, sf.path, spec, { includeCanonical: true });
    singleCanonicalMap.set(cmd, r.canonicalState);
    const edgeBundle = r.status === 'PASS' ? await runEdgeCases(cmd, sf.path, spec, r) : { edgeResults: [], exemptions: [] };
    const edges = edgeBundle.edgeResults;
    const exemptions = edgeBundle.exemptions;
    for (const e of edges) {
      edgeTotals.total++;
      if (e.status === 'PASS') edgeTotals.pass++;
      else edgeTotals.fail++;
      if (edgeTotals.byKind[e.kind] !== undefined) edgeTotals.byKind[e.kind]++;
    }
    edgeTotals.exemptions += exemptions.length;

    const edgeFailed = edges.filter(e => e.status === 'FAIL');
    let finalStatus = r.status;
    let finalReason = r.reason || `${r.steps} steps, +${r.diff?.added?.length || 0}/~${r.diff?.modified?.length || 0}/-${r.diff?.deleted?.length || 0} ents, sel=${r.selectionCount}`;
    let finalFault = r.fault || null;
    if (finalStatus === 'PASS' && edgeFailed.length > 0) {
      finalStatus = 'FAIL';
      finalFault = 'edge-case';
      finalReason = `Edge case(s) failed: ${edgeFailed.map(e => `${e.kind}: ${e.reason}`).join('; ')}`;
    }

    const proof = finalStatus === 'PASS' ? {
      summary: r.proofSummary || spec.ref,
      assertionsCount: r.assertionsCount || countSpecAssertions(spec),
      scenariosRun: r.scenariosRun || 1,
      edgeCasesRun: edges.map(e => e.kind),
      exemptions
    } : null;

    fileResults.push({
      file: sf.path,
      category: 'command',
      command: cmd,
      status: finalStatus,
      fault: finalFault,
      unsupportedFeature: r.unsupportedFeature || null,
      knownLispDefect: r.knownLispDefect || null,
      reason: finalReason,
      ref: r.ref,
      durationMs: r.durationMs,
      steps: r.steps,
      diff: r.diff,
      edgeCases: edges,
      exemptions,
      proof,
      selectionCount: r.selectionCount
    });
    commandResults.push({ command: cmd, source: 'single', file: sf.path, status: finalStatus, reason: finalReason, durationMs: r.durationMs });

    // Test every alias in this single file
    for (const defCmd of sf.commands) {
      if (defCmd === cmd) continue;
      const aRes = await runAliasCheck(defCmd, cmd, sf.path, spec);
      aliasResults.push({ ...aRes, file: sf.path });
      commandResults.push({ command: defCmd, source: 'single-alias', parent: cmd, file: sf.path, status: aRes.status, reason: aRes.reason || aRes.firstPrompt });
    }
  }

  const singleByCmd = new Map(fileResults.filter(f => f.category === 'command').map(f => [f.command, f]));

  // 2. All 8 suite files + FULL Single-vs-Suite parity comparison + 16 suite menu commands
  const suiteFiles = inventory.files.filter(f => f.category === 'suite');
  for (const stf of suiteFiles) {
    const suiteName = path.basename(stf.path, '.lsp');
    const suiteCmdRuns = [];
    const t0 = performance.now();

    const suiteCatalogCmds = catalog.filter(c => c.suite === suiteName).map(c => c.command);
    for (const cmd of suiteCatalogCmds) {
      const spec = ALL_SPECS[cmd];
      if (!spec) continue;
      const sr = await runCommandSpec(cmd, stf.path, spec, { includeCanonical: true });
      suiteCmdRuns.push(sr);

      // Full-state parity comparison: DB entities, layers, blocks, views, layouts, exact selection, sysvars, output!
      const single = singleByCmd.get(cmd);
      const singleState = singleCanonicalMap.get(cmd);
      if (single && singleState && sr.canonicalState) {
        const diffNotes = compareCanonicalStates(singleState, sr.canonicalState);
        if (diffNotes.length > 0) {
          suiteParityDiffs.push({ command: cmd, suite: suiteName, singleFile: single.file, suiteFile: stf.path, diffs: diffNotes });
        }
      }
    }

    // Run suite help/menu commands (e.g. EASYSELECT, EASYSEL)
    const menuCmds = stf.commands.filter(c => !inventory.singleCommands[c]);
    for (const mc of menuCmds) {
      const db = loadFixture('empty-model.dxf');
      const session = new AutoLispSession({ db, clockMs: FIXED_CLOCK_MS });
      await session.loadSource(readRepoFile(stf.path), stf.path);
      const mr = await session.runCommand(mc, []);
      const ok = mr.status === 'OK' && mr.output.length > 20 && mr.diff.added.length === 0;
      suiteCmdRuns.push({ command: mc, status: ok ? 'PASS' : 'FAIL', reason: ok ? 'Suite menu printed' : (mr.error?.message || 'Empty menu output') });
      commandResults.push({ command: mc, source: 'suite-menu', file: stf.path, status: ok ? 'PASS' : 'FAIL' });
    }

    const failCnt = suiteCmdRuns.filter(r => r.status === 'FAIL').length;
    const unsupCnt = suiteCmdRuns.filter(r => r.status === 'UNSUPPORTED').length;
    const passCnt = suiteCmdRuns.filter(r => r.status === 'PASS').length;
    const suiteStatus = failCnt > 0 ? 'FAIL' : (unsupCnt > 0 ? 'UNSUPPORTED' : 'PASS');
    const details = `${passCnt} PASS, ${failCnt} FAIL, ${unsupCnt} UNSUPPORTED across ${suiteCmdRuns.length} suite commands` +
      (failCnt > 0 ? ` (fails: ${suiteCmdRuns.filter(r => r.status === 'FAIL').map(r => r.command).join(', ')})` : '') +
      (unsupCnt > 0 ? ` (unsupported: ${suiteCmdRuns.filter(r => r.status === 'UNSUPPORTED').map(r => `${r.command}:${r.unsupportedFeature}`).join(', ')})` : '');

    fileResults.push({
      file: stf.path,
      category: 'suite',
      suite: suiteName,
      status: suiteStatus,
      reason: details,
      durationMs: Math.round(performance.now() - t0),
      passCount: passCnt,
      failCount: failCnt,
      unsupportedCount: unsupCnt
    });
  }

  // 3. All 4 build tools
  const buildResults = await runBuildTools();
  for (const br of buildResults) {
    fileResults.push(br);
    for (const bc of br.commands) {
      commandResults.push({ command: bc.command, source: 'build-tool', file: br.file, status: bc.status, reason: bc.reason });
    }
  }

  // 4. Acceptance harness
  const accRes = await runAcceptanceHarness();
  fileResults.push({
    file: accRes.file,
    category: 'acceptance',
    status: accRes.status,
    reason: accRes.modes.map(m => `${m.command}: ${m.status} (${m.passRecords}/24 PASS)`).join('; ')
  });
  for (const m of accRes.modes) {
    commandResults.push({ command: m.command, source: 'acceptance', file: accRes.file, status: m.status });
  }

  // Aggregate counts
  const countBy = (arr) => ({
    PASS: arr.filter(x => x.status === 'PASS').length,
    FAIL: arr.filter(x => x.status === 'FAIL').length,
    UNSUPPORTED: arr.filter(x => x.status === 'UNSUPPORTED').length,
    NOT_RUN: arr.filter(x => x.status === 'NOT_RUN').length
  });

  // Build the Round 4 13-File Readiness Board (separate Emulator vs AutoCAD columns!)
  const DRIVER_13 = [
    { id: 1, file: 'public/downloads/autolisp/commands/CB.lsp', title: 'CB — ObjectDBX Copy Block', commands: ['CB'] },
    { id: 2, file: 'public/downloads/autolisp/commands/RB.lsp', title: 'RB — ObjectDBX Rename Block', commands: ['RB'] },
    { id: 3, file: 'public/downloads/autolisp/commands/DSTTREE.lsp', title: 'DSTTREE — ADODB.Stream Sheet Set Tree', commands: ['DSTTREE'] },
    { id: 4, file: 'public/downloads/autolisp/commands/DYNROTBLOCK.lsp', title: 'DYNROTBLOCK — Dynamic Rotation Block Editor', commands: ['DYNROTBLOCK', 'DRB'] },
    { id: 5, file: 'public/downloads/autolisp/commands/EXPLAYALL.lsp', title: 'EXPLAYALL — Export Layouts to Binary DWG', commands: ['EXPLAYALL', 'ELA'] },
    { id: 6, file: 'public/downloads/autolisp/commands/XRESETLAYERS.lsp', title: 'XRESETLAYERS — Xref Reload + VISRETAIN=0', commands: ['XRESETLAYERS', 'XREFRESET'] },
    { id: 7, file: 'public/downloads/autolisp/commands/XRL.lsp', title: 'XRL — Xref Reload + XRLCONFIG Sidecar', commands: ['XRL', 'XRLCONFIG', 'XRLCFG'] },
    { id: 8, file: 'public/downloads/autolisp/commands/XRLA.lsp', title: 'XRLA — Save Writable Docs + Reload All Xrefs', commands: ['XRLA'] },
    { id: 9, file: 'public/downloads/autolisp/EASYWORKFLOW.lsp', title: 'EASYWORKFLOW — Suite (DSTTREE, EXPLAYALL, XRESETLAYERS, XRL, XRLA)', commands: ['EASYWORKFLOW'] },
    { id: 10, file: 'build-kit/dynamic/CAD-TOOLS.lsp', title: 'CAD-TOOLS — DYNEXPORT ActiveX WBLOCK', commands: ['DYNEXPORT'] },
    { id: 11, file: 'build-kit/dynamic/DYNBUILD.lsp', title: 'DYNBUILD — 49-Family Dynamic Block Builder + DYNSWAP', commands: ['DYNTEST', 'DYNBUILD', 'DYNONE', 'DYNSWAP'] },
    { id: 12, file: 'data/reference/pre-root-migration-20261130/CAD-TOOLS.lsp', title: 'CAD-TOOLS (Pre-Migration) — DYNEXPORT', commands: ['DYNEXPORT'] },
    { id: 13, file: 'data/reference/pre-root-migration-20261130/DYNBUILD.lsp', title: 'DYNBUILD (Pre-Migration) — 49-Family Builder + DYNSWAP', commands: ['DYNTEST', 'DYNBUILD', 'DYNONE', 'DYNSWAP'] }
  ];
  const fileByPath = new Map(fileResults.map(f => [f.file, f]));
  const readiness13 = DRIVER_13.map(d => {
    const fr = fileByPath.get(d.file);
    return {
      id: d.id,
      file: d.file,
      title: d.title,
      commands: d.commands,
      emulatorStatus: fr?.status || 'NOT_RUN',
      patchedEmulatorStatus: fr?.patchedResult?.status || null,
      knownLispDefect: fr?.knownLispDefect || null,
      autocadStatus: 'NOT RUN',
      reason: fr?.reason || '',
      patchedReason: fr?.patchedResult?.reason || null,
      durationMs: fr?.durationMs ?? null
    };
  });

  const report = {
    commit: inventory.repoCommit,
    generatedAt: new Date().toISOString(),
    disclaimer: 'All results produced in the SDS AutoLISP emulator (PASS (AutoCAD) stays NOT RUN until real AutoCAD Calibration Pack outputs are imported).',
    counts: {
      totalFiles: fileResults.length,
      files: countBy(fileResults),
      singleCommandFiles: countBy(fileResults.filter(f => f.category === 'command')),
      commands: countBy(commandResults),
      aliases: countBy(aliasResults)
    },
    readiness13,
    edgeCaseTotals: edgeTotals,
    missingSpecs,
    suiteParityDiffs,
    files: fileResults,
    commands: commandResults,
    aliases: aliasResults
  };

  fs.mkdirSync(path.join(LAB_ROOT, 'results'), { recursive: true });
  fs.writeFileSync(path.join(LAB_ROOT, 'results/results.json'), JSON.stringify(report, null, 2) + '\n');
  fs.writeFileSync(path.join(LAB_ROOT, 'results/report.html'), renderHtmlReport(report));

  console.log('\n=== SDS AUTOLISP LAB FULL CORPUS RUN ===');
  console.log('Files (143):', report.counts.files);
  console.log('Single Cmds (130):', report.counts.singleCommandFiles);
  console.log('All Commands+Aliases:', report.counts.commands);
  console.log('Edge Cases:', edgeTotals);
  console.log('Full Suite Parity Diffs:', suiteParityDiffs.length);
  if (missingSpecs.length) console.log('Missing Specs:', missingSpecs);

  const nonPass = fileResults.filter(f => f.status !== 'PASS');
  if (nonPass.length) {
    console.log('\n--- Non-PASS Files ---');
    for (const np of nonPass) {
      console.log(`[${np.status}] ${np.file} — ${np.reason}`);
    }
  }
  if (suiteParityDiffs.length) {
    console.log('\n--- Suite Parity Diffs ---');
    for (const d of suiteParityDiffs) console.log(`${d.command} (${d.suite}): ${d.diffs.join('; ')}`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  main().catch(err => { console.error(err); process.exit(1); });
}
