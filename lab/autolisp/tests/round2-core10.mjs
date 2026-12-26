/**
 * Round 2 Calibrated Test Suite: 10 varied core SDS commands
 *   BQSELA, COPYINPLACE, TEXTFLIP, LAYCB, RTA, VPL, TXTMRG, RADTAG, SUPERBREAK, LISPY
 * Plus edge cases (empty selection, cancel mid-prompt, locked layer, rotated UCS)
 * and independent verification via pipeline/sds_runtime_acceptance.lsp!
 *
 * Every expectation is derived by hand from the command's SDS catalog specification,
 * source code, and Autodesk AutoLISP Reference (help.autodesk.com/view/OARX/ENU/).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AutoLispSession } from '../engine/session.mjs';
import { getDxfValue } from '../engine/geometry.mjs';
import { hydrateFixtureDb } from '../fixtures/load-fixture.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LAB_ROOT = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(LAB_ROOT, '..', '..');

const FIXED_CLOCK_MS = Date.UTC(2026, 11, 23, 14, 30, 0); // 2026-12-23 14:30:00 UTC

const fixtureCache = new Map();
function loadFixture(name) {
  if (!fixtureCache.has(name)) {
    fixtureCache.set(name, fs.readFileSync(path.join(LAB_ROOT, 'fixtures', name), 'utf8'));
  }
  return hydrateFixtureDb(fixtureCache.get(name), { name, clockMs: FIXED_CLOCK_MS });
}

function readLsp(relPath) {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
}

function approx(a, b, tol = 1e-6) {
  return Math.abs(a - b) <= tol;
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

/**
 * Helper to check common invariants: no unexpected handled errors, balanced undo, sysvars restored.
 */
function assertCleanRun(res, { expectedCmdecho = 1, allowCancelled = false } = {}) {
  if (res.status === 'UNSUPPORTED') {
    throw Object.assign(new Error(res.error?.message || 'UNSUPPORTED'), { isUnsupported: true, feature: res.error?.feature });
  }
  if (!allowCancelled) {
    assert(res.status === 'OK', `Expected status OK, got ${res.status}: ${res.error?.message || ''}`);
  }
  assert(res.handledErrors.length === 0, `Unexpected handled runtime errors: ${JSON.stringify(res.handledErrors)}`);
  assert(res.undoDepth === 0, `Unbalanced UNDO depth: ${res.undoDepth}`);
  const cmdecho = res.afterSnap.sysvars.get('CMDECHO');
  assert(cmdecho === expectedCmdecho, `CMDECHO not restored: expected ${expectedCmdecho}, got ${cmdecho}`);
}

export async function runCore10Tests() {
  const results = [];

  async function runCase(name, refCitation, fn) {
    const t0 = performance.now();
    try {
      const detail = await fn();
      results.push({ name, status: 'PASS', ref: refCitation, durationMs: Math.round(performance.now() - t0), detail });
    } catch (err) {
      results.push({
        name,
        status: err.isUnsupported ? 'UNSUPPORTED' : 'FAIL',
        ref: refCitation,
        durationMs: Math.round(performance.now() - t0),
        error: err.message
      });
    }
  }

  // 1. BQSELA (Select every named visible non-xref block instance, including dynamic blocks resolved by EffectiveName)
  await runCase('BQSELA', 'Autodesk AutoLISP Ref: ssget "_X", tblobjname, vlax-get IsDynamicBlock/EffectiveName, sssetfirst', async () => {
    const db = loadFixture('street-plan.dxf');
    const session = new AutoLispSession({ db, clockMs: FIXED_CLOCK_MS });
    await session.loadSource(readLsp('public/downloads/autolisp/commands/BQSELA.lsp'), 'BQSELA.lsp');
    const res = await session.runCommand('BQSELA', []);
    assertCleanRun(res);
    // Hand count in street-plan.dxf:
    // Visible non-xref named blocks: MUTCD-ARROW-THRU (1), MUTCD-ARROW-LEFT (1), SIGN-POST (1), TREE-24 on C-SIGN (1), DYN-SIGN (*U1 dynamic -> EffectiveName="DYN-SIGN") (1) = 5 instances across 5 names!
    // Excluded: TREE-24 on C-FROZEN (frozen!), XREF-BASE (xref bit 4!)
    assert(session.db.impliedSelection.length === 5, `Expected 5 named visible non-xref blocks selected, got ${session.db.impliedSelection.length}`);
    assert(res.diff.added.length === 0 && res.diff.modified.length === 0 && res.diff.deleted.length === 0, 'BQSELA must not modify drawing');
    assert(res.output.includes('5 instance(s) across 5 block name(s)'), `Unexpected output: ${res.output}`);

    // Empty drawing edge case
    const emptySess = new AutoLispSession({ db: loadFixture('empty-model.dxf'), clockMs: FIXED_CLOCK_MS });
    await emptySess.loadSource(readLsp('public/downloads/autolisp/commands/BQSELA.lsp'), 'BQSELA.lsp');
    const resEmpty = await emptySess.runCommand('BQSELA', []);
    assertCleanRun(resEmpty);
    assert(emptySess.db.impliedSelection.length === 0, 'Empty drawing should select 0 blocks');
    assert(resEmpty.output.includes('No named block instances found'), `Unexpected empty output: ${resEmpty.output}`);
    return '5 visible non-xref named blocks selected (dynamic *U1 resolved, frozen & xref excluded); empty drawing clean';
  });

  // 2. COPYINPLACE (Copies selection in place onto current layer and brings copies to front)
  await runCase('COPYINPLACE', 'Autodesk AutoLISP Ref: ssget, entlast, entnext, command "_.COPY", vla-put-Layer, command "_.DRAWORDER"', async () => {
    const db = loadFixture('text-and-leaders.dxf');
    db.setSysvar('CLAYER', 'C-NOTE');
    const srcText = db.getTopLevelEntities().find(e => getDxfValue(e.dxf, 1) === 'first line note');
    const origLayer = getDxfValue(srcText.dxf, 8);
    assert(origLayer === 'C-TEXT', 'Fixture sanity: source text on C-TEXT');
    const session = new AutoLispSession({ db, clockMs: FIXED_CLOCK_MS });
    await session.loadSource(readLsp('public/downloads/autolisp/commands/COPYINPLACE.lsp'), 'COPYINPLACE.lsp');

    // Implied selection test
    db.impliedSelection = [srcText.id];
    const res = await session.runCommand('COPYINPLACE', []);
    assertCleanRun(res);
    assert(res.diff.added.length === 1, `Expected 1 added entity, got ${res.diff.added.length}`);
    const copy = db.getEntityById(res.diff.added[0].id);
    assert(getDxfValue(copy.dxf, 0) === 'TEXT', 'Copy must be TEXT');
    assert(getDxfValue(copy.dxf, 8) === 'C-NOTE', `Copy layer expected C-NOTE, got ${getDxfValue(copy.dxf, 8)}`);
    assert(getDxfValue(srcText.dxf, 8) === 'C-TEXT', 'Original layer must remain C-TEXT');
    const pOrig = getDxfValue(srcText.dxf, 10), pCopy = getDxfValue(copy.dxf, 10);
    assert(approx(pOrig[0], pCopy[0]) && approx(pOrig[1], pCopy[1]), 'Copy coordinates must match original to 1e-6');
    assert(copy.drawOrder > srcText.drawOrder, 'Copy must be brought to front (higher drawOrder)');

    // Edge case: empty selection + cancel
    const resEmpty = await session.runCommand('COPYINPLACE', [{ empty: true }]);
    assertCleanRun(resEmpty);
    assert(resEmpty.diff.added.length === 0, 'Empty selection must add 0 entities');
    const resCancel = await session.runCommand('COPYINPLACE', [{ cancelled: true }]);
    assertCleanRun(resCancel, { allowCancelled: true });

    // Edge case: copying entity from locked layer -> copy lands on locked original layer first, so vla-put-Layer rejects moving locked copy (matches real AutoCAD!)
    const lockedText = db.getTopLevelEntities().find(e => getDxfValue(e.dxf, 8) === 'C-LOCKED');
    db.impliedSelection = [lockedText.id];
    const resLocked = await session.runCommand('COPYINPLACE', []);
    assertCleanRun(resLocked);
    assert(resLocked.output.includes('Copies left on their original layers: 1'), `Expected locked-layer fallback notice, got: ${resLocked.output}`);
    return 'Coincident copy placed on CLAYER at front; empty, cancel, and locked-layer paths verified';
  });

  // 3. TEXTFLIP (Toggles bit 4 of DXF group 71 on TEXT; preserves geometry; skips locked layer)
  await runCase('TEXTFLIP', 'Autodesk AutoLISP Ref: ssget "_I", entget, boole 6 (XOR), entmod, entupd', async () => {
    const db = loadFixture('text-and-leaders.dxf');
    const session = new AutoLispSession({ db, clockMs: FIXED_CLOCK_MS });
    await session.loadSource(readLsp('public/downloads/autolisp/commands/TEXTFLIP.lsp'), 'TEXTFLIP.lsp');
    const t0 = db.getTopLevelEntities().find(e => getDxfValue(e.dxf, 1) === 'first line note'); // flag 0 -> 4
    const t2 = db.getTopLevelEntities().find(e => getDxfValue(e.dxf, 1) === 'second line note'); // flag 2 -> 6
    const t4 = db.getTopLevelEntities().find(e => getDxfValue(e.dxf, 1) === 'upside down text'); // flag 4 -> 0
    const tLocked = db.getTopLevelEntities().find(e => getDxfValue(e.dxf, 8) === 'C-LOCKED'); // locked -> skipped!

    db.impliedSelection = [t0.id, t2.id, t4.id, tLocked.id];
    const res = await session.runCommand('TEXTFLIP', []);
    assertCleanRun(res);
    assert(getDxfValue(t0.dxf, 71) === 4, `Flag 0 should flip to 4, got ${getDxfValue(t0.dxf, 71)}`);
    assert(getDxfValue(t2.dxf, 71) === 6, `Flag 2 should flip to 6, got ${getDxfValue(t2.dxf, 71)}`);
    assert(getDxfValue(t4.dxf, 71) === 0, `Flag 4 should flip to 0, got ${getDxfValue(t4.dxf, 71)}`);
    assert(getDxfValue(tLocked.dxf, 71) === 0, 'Locked TEXT must remain unchanged (flag 0)');
    assert(res.output.includes('Flipped: 3') && res.output.includes('Skipped: 1'), `Unexpected output: ${res.output}`);

    // Empty & cancel edge cases
    db.impliedSelection = [];
    const resEmpty = await session.runCommand('TEXTFLIP', [{ empty: true }]);
    assertCleanRun(resEmpty);
    assert(resEmpty.output.includes('nothing selected'), 'Empty selection should report nothing selected');
    const resCancel = await session.runCommand('TEXTFLIP', [{ cancelled: true }]);
    assertCleanRun(resCancel, { allowCancelled: true });
    return 'Flags 0->4, 2->6, 4->0 toggled; locked layer skipped cleanly; empty & cancel handled';
  });

  // 4. LAYCB (Implied selection path AND full DCL dialog path -> COPYBASE at 0,0,0)
  await runCase('LAYCB', 'Autodesk AutoLISP Ref: tblnext, load_dialog, new_dialog, start_list, action_tile, start_dialog, command "_.COPYBASE"', async () => {
    const db = loadFixture('street-plan.dxf');
    const session = new AutoLispSession({ db, clockMs: FIXED_CLOCK_MS });
    await session.loadSource(readLsp('public/downloads/autolisp/commands/LAYCB.lsp'), 'LAYCB.lsp');

    // Path A: DCL dialog selection (no pre-selection -> opens es_lqsel_pick DCL dialog!)
    const resDcl = await session.runCommand('LAYCB', [
      (req) => {
        assert(req.kind === 'DCL_DIALOG', `Expected DCL_DIALOG prompt, got ${req.kind}`);
        const items = req.dialog.tiles.lyrlist.items;
        // Xref layers (containing |) must be excluded by ES:layer-is-xref-p!
        assert(!items.some(nm => nm.includes('|')), `Xref layers leaked into DCL list: ${items.join(', ')}`);
        const idxSign = items.indexOf('C-SIGN');
        assert(idxSign >= 0, 'C-SIGN must appear in DCL layer list');
        return { actionKey: 'accept', tileValues: { lyrlist: String(idxSign) } };
      }
    ]);
    assertCleanRun(resDcl);
    const expectedSignCount = db.getTopLevelEntities().filter(e => getDxfValue(e.dxf, 8) === 'C-SIGN').length;
    assert(db.clipboard.entities.length === expectedSignCount, `Clipboard expected ${expectedSignCount} C-SIGN entities, got ${db.clipboard.entities.length}`);
    assert(approx(db.clipboard.basePoint[0], 0) && approx(db.clipboard.basePoint[1], 0), 'COPYBASE base point must be (0,0,0)');
    // Verify temp .dcl was deleted from VFS!
    assert(!session.vfs.exists('C:\\SDS_VFS\\TEMP\\es_lqsel_pick.dcl'), 'Temp DCL file must be cleaned up');

    // Path B: Dialog cancel
    const resCancel = await session.runCommand('LAYCB', [{ actionKey: 'cancel', tileValues: {} }]);
    assertCleanRun(resCancel);
    assert(resCancel.output.includes('No layers selected'), 'DCL cancel must abort cleanly');

    // Path C: Implied selection
    const curbEnt = db.getTopLevelEntities().find(e => getDxfValue(e.dxf, 8) === 'C-CURB');
    db.impliedSelection = [curbEnt.id];
    const resImp = await session.runCommand('LAYCB', []);
    assertCleanRun(resImp);
    const expectedCurbCount = db.getTopLevelEntities().filter(e => getDxfValue(e.dxf, 8) === 'C-CURB').length;
    assert(db.clipboard.entities.length === expectedCurbCount, `Implied LAYCB expected ${expectedCurbCount} C-CURB entities, got ${db.clipboard.entities.length}`);
    return `DCL dialog selected C-SIGN (${expectedSignCount} ents), implied selected C-CURB (${expectedCurbCount} ents), temp DCL cleaned, cancel clean`;
  });

  // 5. RTA (Rotate TEXT, MTEXT, MULTILEADER about own insertion point; test standard AND rotated UCS!)
  await runCase('RTA', 'Autodesk AutoLISP Ref: getvar "UCSXDIR", getpoint, angle, entmod group 50, vla-put-TextRotation, UNDO', async () => {
    const db = loadFixture('text-and-leaders.dxf');
    // Rotate UCS by 30 degrees (pi/6) to test rotated UCS handling!
    const ucsRad = Math.PI / 6;
    db.setUcs([0, 0, 0], [Math.cos(ucsRad), Math.sin(ucsRad), 0], [-Math.sin(ucsRad), Math.cos(ucsRad), 0]);
    const session = new AutoLispSession({ db, clockMs: FIXED_CLOCK_MS });
    await session.loadSource(readLsp('public/downloads/autolisp/commands/RTA.lsp'), 'RTA.lsp');

    const txt = db.getTopLevelEntities().find(e => getDxfValue(e.dxf, 1) === 'first line note');
    const mtxt = db.getTopLevelEntities().find(e => getDxfValue(e.dxf, 0) === 'MTEXT');
    const mldr = db.getTopLevelEntities().find(e => getDxfValue(e.dxf, 0) === 'MULTILEADER');
    const locked = db.getTopLevelEntities().find(e => getDxfValue(e.dxf, 8) === 'C-LOCKED');
    const origPos = [...getDxfValue(txt.dxf, 10)];

    // Pick two points defining 45 deg (pi/4) in current UCS -> WCS target = 30 + 45 = 75 deg (5*pi/12) for TEXT, raw 45 deg (pi/4) for MTEXT & MULTILEADER
    const res = await session.runCommand('RTA', [
      { ids: [txt.id, mtxt.id, mldr.id, locked.id] },
      { point: [0, 0, 0] },
      { point: [10, 10, 0] }
    ]);
    assertCleanRun(res);
    const expectedTextAng = Math.PI / 4 + ucsRad; // 75 deg
    const expectedRawAng = Math.PI / 4; // 45 deg
    assert(approx(getDxfValue(txt.dxf, 50), expectedTextAng, 1e-6), `TEXT rot expected ${expectedTextAng}, got ${getDxfValue(txt.dxf, 50)}`);
    assert(approx(getDxfValue(mtxt.dxf, 50), expectedRawAng, 1e-6), `MTEXT rot expected ${expectedRawAng}, got ${getDxfValue(mtxt.dxf, 50)}`);
    assert(approx(getDxfValue(mldr.dxf, 42), expectedRawAng, 1e-6), `MULTILEADER rot expected ${expectedRawAng}, got ${getDxfValue(mldr.dxf, 42)}`);
    assert(approx(getDxfValue(locked.dxf, 50), 0.0, 1e-6), 'Locked TEXT must not rotate');
    // Insertion point unchanged
    const newPos = getDxfValue(txt.dxf, 10);
    assert(approx(newPos[0], origPos[0]) && approx(newPos[1], origPos[1]), 'TEXT insertion point must stay in place');
    // OSMODE restored
    assert(db.getSysvar('OSMODE') === 4133, `OSMODE not restored: ${db.getSysvar('OSMODE')}`);

    // Empty & mid-prompt cancel
    const resEmpty = await session.runCommand('RTA', [{ empty: true }]);
    assertCleanRun(resEmpty);
    const resCancel = await session.runCommand('RTA', [{ ids: [txt.id] }, { cancelled: true }]);
    assertCleanRun(resCancel, { allowCancelled: true });
    assert(db.getSysvar('OSMODE') === 4133, 'OSMODE must be restored on mid-prompt cancel');
    return 'Rotated UCS (30 deg) + 45 deg pick -> TEXT=75 deg WCS, MTEXT/MLEADER=45 deg, locked skipped, OSMODE & UNDO balanced';
  });

  // 6. VPL (Locks one selected viewport via DisplayLocked :vlax-true; skips locked layer)
  await runCase('VPL', 'Autodesk AutoLISP Ref: ssget "_+.:E:S:L", vla-put-DisplayLocked :vlax-true, DXF 69/90', async () => {
    const db = loadFixture('street-plan.dxf');
    db.setSysvar('CTAB', 'Layout1'); // Switch to Paper Space Layout1 where unlocked VP id=69:2 lives
    const vp = db.getTopLevelEntities().find(e => getDxfValue(e.dxf, 0) === 'VIEWPORT' && e.space === 'Layout1' && getDxfValue(e.dxf, 69) === 2);
    assert(vp && ((getDxfValue(vp.dxf, 90) & 16384) === 0), 'Fixture sanity: Layout1 VP 2 starts unlocked');

    const session = new AutoLispSession({ db, clockMs: FIXED_CLOCK_MS });
    await session.loadSource(readLsp('public/downloads/autolisp/commands/VPL.lsp'), 'VPL.lsp');
    const res = await session.runCommand('VPL', [{ ids: [vp.id] }]);
    assertCleanRun(res);
    assert((getDxfValue(vp.dxf, 90) & 16384) === 16384, 'Viewport DisplayLocked bit 16384 must be set');
    assert(res.output.includes('Viewport locked.'), `Unexpected output: ${res.output}`);

    // Empty & cancel & locked layer edge case
    const resEmpty = await session.runCommand('VPL', [{ empty: true }]);
    assertCleanRun(resEmpty);
    assert(resEmpty.output.includes('No viewport selected'), 'Empty selection should report no viewport');
    // Put VP on locked layer -> ssget :L must exclude it
    db.tables.LAYER.get('C-VP').dxf.find(p => p[0] === 70)[1] |= 4;
    const resLocked = await session.runCommand('VPL', [{ ids: [vp.id] }]);
    assertCleanRun(resLocked);
    assert(resLocked.output.includes('No viewport selected'), 'Locked-layer VP must be excluded by :L mode');
    return 'Layout1 viewport locked (DXF 90 bit 16384 set); empty & locked-layer :L exclusion verified';
  });

  // 7. TXTMRG (Merges TEXT + MTEXT + MULTILEADER into one masked MTEXT via grread preview & grdraw, deletes sources)
  await runCase('TXTMRG', 'Autodesk AutoLISP Ref: grread, grdraw, textbox, entmakex MTEXT, vla-put-BackgroundFill, entdel', async () => {
    const db = loadFixture('text-and-leaders.dxf');
    const t1 = db.getTopLevelEntities().find(e => getDxfValue(e.dxf, 1) === 'first line note');
    const t2 = db.getTopLevelEntities().find(e => getDxfValue(e.dxf, 1) === 'second line note');
    const session = new AutoLispSession({ db, clockMs: FIXED_CLOCK_MS });
    await session.loadSource(readLsp('public/downloads/autolisp/commands/TXTMRG.lsp'), 'TXTMRG.lsp');

    // Implied selection of 2 TEXT entities on C-TEXT, move cursor with grread code 5, then click at (30, 40, 0) with grread code 3!
    db.impliedSelection = [t1.id, t2.id];
    const res = await session.runCommand('TXTMRG', [
      [5, [25.0, 35.0, 0.0]],
      [3, [30.0, 40.0, 0.0]]
    ]);
    assertCleanRun(res);
    assert(res.diff.added.length === 1, `Expected 1 new MTEXT, got ${res.diff.added.length}`);
    assert(res.diff.deleted.length === 2, `Expected 2 source TEXT deleted, got ${res.diff.deleted.length}`);
    const mt = db.getEntityById(res.diff.added[0].id);
    assert(getDxfValue(mt.dxf, 0) === 'MTEXT', 'Created entity must be MTEXT');
    assert(getDxfValue(mt.dxf, 8) === 'C-TEXT', `Same-layer sources must place merged MTEXT on C-TEXT, got ${getDxfValue(mt.dxf, 8)}`);
    assert(getDxfValue(mt.dxf, 1) === 'first line note\\Psecond line note', `Merged text mismatch: ${getDxfValue(mt.dxf, 1)}`);
    assert((getDxfValue(mt.dxf, 90) & 1) === 1, 'Merged MTEXT must have background fill mask enabled');
    const ins = getDxfValue(mt.dxf, 10);
    assert(approx(ins[0], 30.0) && approx(ins[1], 40.0), `Insertion point mismatch: ${ins}`);

    // Empty & cancel edge cases
    const resEmpty = await session.runCommand('TXTMRG', [{ empty: true }]);
    assertCleanRun(resEmpty);
    const t3 = db.getTopLevelEntities().find(e => getDxfValue(e.dxf, 1) === 'upside down text');
    const resCancel = await session.runCommand('TXTMRG', [{ ids: [t3.id] }, { cancelled: true }]);
    assertCleanRun(resCancel, { allowCancelled: true });
    assert(!t3.deleted, 'Cancel during grread must not delete source text');
    return 'Merged 2 TEXT into 1 masked MTEXT at (30,40) via grread+grdraw; sources deleted; cancel leaves source intact';
  });

  // 8. RADTAG (Labels radii on ARC & bulged LWPOLYLINE, filters R<3', computes exact rounded R=15', R=25', R=20' labels!)
  await runCase('RADTAG', 'Autodesk AutoLISP Ref: entget, trans OCS->WCS, entmakex MTEXT, vla-put-BackgroundFill, initget', async () => {
    const db = loadFixture('curves-and-intersections.dxf');
    const session = new AutoLispSession({ db, clockMs: FIXED_CLOCK_MS });
    await session.loadSource(readLsp('public/downloads/autolisp/commands/RADTAG.lsp'), 'RADTAG.lsp');
    const arcsAndPl = db.getTopLevelEntities().filter(e => ['ARC', 'LWPOLYLINE'].includes(getDxfValue(e.dxf, 0)));

    // Prompt 1: getpoint (Enter -> empty -> proceed to ssget), Prompt 2: ssget all arcs/polylines
    const res = await session.runCommand('RADTAG', [
      { empty: true },
      { ids: arcsAndPl.map(e => e.id) }
    ]);
    assertCleanRun(res);
    // Hand expectation in curves-and-intersections.dxf:
    // - ARC R=15' -> labeled "R=15'"
    // - ARC R=25' -> labeled "R=25'"
    // - ARC R=2'  -> skipped (< default *RTG-MIN-RADIUS* = 3.0)
    // - Bulged LWPOLYLINE R=20' -> labeled "R=20'"
    // - Straight L-polyline (bulge=0) -> 0 arc segments
    assert(res.diff.added.length === 3, `Expected 3 radius MTEXT labels, got ${res.diff.added.length}`);
    const labels = res.diff.added.map(a => getDxfValue(db.getEntityById(a.id).dxf, 1)).sort();
    assert(JSON.stringify(labels) === JSON.stringify(["R=15'", "R=20'", "R=25'"]), `Expected ["R=15'","R=20'","R=25'"], got ${JSON.stringify(labels)}`);
    // Verify BackgroundFill mask on each placed label
    for (const a of res.diff.added) {
      const m = db.getEntityById(a.id);
      assert((getDxfValue(m.dxf, 90) & 1) === 1, 'RADTAG MTEXT must have background mask');
    }

    // Re-running on same arcs should suppress all 3 duplicates via *RTG-RELABEL-TOL*!
    const resDup = await session.runCommand('RADTAG', [{ empty: true }, { ids: arcsAndPl.map(e => e.id) }]);
    assertCleanRun(resDup);
    assert(resDup.diff.added.length === 0, `Duplicate pass should add 0 labels, got ${resDup.diff.added.length}`);
    return 'Placed exact R=15\', R=20\', R=25\' masked MTEXT labels, skipped R=2\' (<min), suppressed duplicates on re-run';
  });

  // 9. SUPERBREAK (Breaks LWPOLYLINE at <=150 deg sharp corner AND breaks all crossings at exact intersections while respecting locked cutting edge!)
  await runCase('SUPERBREAK', 'Autodesk AutoLISP Ref: entmakex, entdel, vla-IntersectWith, vlax-curve-getParamAtPoint, command "._break", UNDO', async () => {
    const db = loadFixture('curves-and-intersections.dxf');
    const poly = db.getTopLevelEntities().find(e => getDxfValue(e.dxf, 0) === 'LWPOLYLINE' && getDxfValue(e.dxf, 90) === 3);
    const crossLine = db.getTopLevelEntities().find(e => getDxfValue(e.dxf, 8) === 'C-LANE');
    const lockedLine = db.getTopLevelEntities().find(e => getDxfValue(e.dxf, 8) === 'C-LOCKED');
    const session = new AutoLispSession({ db, clockMs: FIXED_CLOCK_MS });
    await session.loadSource(readLsp('public/downloads/autolisp/commands/SUPERBREAK.lsp'), 'SUPERBREAK.lsp');

    db.impliedSelection = [poly.id, crossLine.id, lockedLine.id];
    const res = await session.runCommand('SUPERBREAK', []);
    assertCleanRun(res);
    // Hand geometry calculation:
    // 1. Corner-break phase splits L-polyline [(0,0)-(20,0)-(20,20)] at 90-deg corner (20,0) into 2 pieces:
    //    Piece A: (0,0)->(20,0), Piece B: (20,0)->(20,20). Original L-poly deleted!
    // 2. Intersection-break phase:
    //    - Piece A crosses lockedLine at (10,0) -> Piece A broken into (0,0)-(10,0) and (10,0)-(20,0) [2 pieces]; lockedLine NOT broken (locked)!
    //    - Piece B crosses crossLine at (20,10) -> Piece B broken into (20,0)-(20,10) and (20,10)-(20,20) [2 pieces]; crossLine broken into (10,10)-(20,10) and (20,10)-(30,10) [2 pieces]!
    // Total unlocked pieces from poly+crossLine: 4 LWPOLYLINE pieces + 2 LINE pieces = 6! Plus 1 unbroken lockedLine = 7!
    assert(poly.deleted, 'Original L-shaped polyline must be deleted after corner split');
    const survivingCurbPlines = db.getTopLevelEntities().filter(e => getDxfValue(e.dxf, 0) === 'LWPOLYLINE' && getDxfValue(e.dxf, 90) === 2 && !e.dxf.some(p => p[0] === 42 && Math.abs(p[1]) > 1e-4));
    const survivingLaneLines = db.getTopLevelEntities().filter(e => getDxfValue(e.dxf, 0) === 'LINE' && getDxfValue(e.dxf, 8) === 'C-LANE');
    const survivingLockedLines = db.getTopLevelEntities().filter(e => getDxfValue(e.dxf, 0) === 'LINE' && getDxfValue(e.dxf, 8) === 'C-LOCKED');
    assert(survivingCurbPlines.length === 4, `Expected 4 broken curb polyline segments, got ${survivingCurbPlines.length}`);
    assert(survivingLaneLines.length === 2, `Expected 2 broken lane line halves, got ${survivingLaneLines.length}`);
    assert(survivingLockedLines.length === 1, `Locked cutting edge must stay 1 unbroken entity, got ${survivingLockedLines.length}`);
    assert(res.output.includes('1 on locked layer(s) used as cutting edge only'), `Expected locked cutting edge summary: ${res.output}`);
    return 'Corner split (1->2) + intersection breaks (4 curb pieces, 2 lane halves) + locked cutting edge preserved unbroken';
  });

  // 10. LISPY (VFS directory scan, FSO DateLastModified OLE date filter, newest-first reload, old file skipped, skip-folder respected)
  await runCase('LISPY', 'Autodesk AutoLISP Ref: getenv, vl-directory-files, vlax-create-object FSO, load, getvar CDATE', async () => {
    const db = loadFixture('empty-model.dxf');
    const session = new AutoLispSession({
      db,
      clockMs: FIXED_CLOCK_MS,
      envVars: {
        LISPY_FOLDER: 'C:\\SDS_VFS\\LISP',
        LISPY_HOURS: '12.0',
        LISPY_SUBFOLDERS: '1',
        LISPY_SAVE: '0'
      }
    });
    // Populate virtual LISP folder: 2 recent files (1 hr ago, 3 hr ago), 1 stale file (48 hr ago), 1 file in ARCHIVE (must be skipped!)
    session.vfs.writeFile('C:\\SDS_VFS\\LISP\\recent_a.lsp', '(setq *load-order* (cons "A" *load-order*))\n', FIXED_CLOCK_MS - 3 * 3600 * 1000);
    session.vfs.writeFile('C:\\SDS_VFS\\LISP\\recent_b.lsp', '(setq *load-order* (cons "B" *load-order*))\n', FIXED_CLOCK_MS - 1 * 3600 * 1000);
    session.vfs.writeFile('C:\\SDS_VFS\\LISP\\old_c.lsp', '(setq *load-order* (cons "OLD" *load-order*))\n', FIXED_CLOCK_MS - 48 * 3600 * 1000);
    session.vfs.writeFile('C:\\SDS_VFS\\LISP\\ARCHIVE\\skip_d.lsp', '(setq *load-order* (cons "ARCH" *load-order*))\n', FIXED_CLOCK_MS - 10 * 60 * 1000);

    await session.loadSource(readLsp('public/downloads/autolisp/commands/LISPY.lsp'), 'LISPY.lsp');
    const res = await session.runCommand('LISPY', []);
    assertCleanRun(res);
    // Newest first means recent_b loads first (cons "B" nil -> ("B")), then recent_a loads second (cons "A" ("B") -> ("A" "B"))!
    const orderVal = session.evaluator.getSymbol('*LOAD-ORDER*');
    assert(orderVal && orderVal.tag === 'CONS' && orderVal.car.value === 'A' && orderVal.cdr.car.value === 'B' && orderVal.cdr.cdr.tag === 'NIL',
      `Expected newest-first load order (B then A => ("A" "B")), got ${JSON.stringify(orderVal)}`);
    assert(res.output.includes('2 loaded.'), `Expected "2 loaded." in output: ${res.output}`);
    return 'Loaded 2 recent VFS .lsp files newest-first via FSO DateLastModified; skipped 48h stale & ARCHIVE folder';
  });

  // 11. Independent check: pipeline/sds_runtime_acceptance.lsp (BOTH SDSQASINGLE and SDSQASUITE modes!)
  await runCase('ACCEPTANCE:SDSQASINGLE+SDSQASUITE', 'pipeline/sds_runtime_acceptance.lsp & pipeline/check_sds_runtime_logs.py', async () => {
    for (const mode of ['SINGLE', 'SUITE']) {
      const db = loadFixture('empty-model.dxf');
      db.setSysvar('DWGTITLED', 0);
      db.modified = false;
      const session = new AutoLispSession({ db, clockMs: FIXED_CLOCK_MS });
      // Stage required SDS files inside isolated VFS
      const vfsRoot = 'C:\\SDS_VFS\\SDS_REPO\\public\\downloads\\autolisp';
      for (const f of ['EASYTEXT.lsp', 'EASYSELECT.lsp', 'EASYEDIT.lsp', 'EASYWORKFLOW.lsp',
                       'commands/TEXTFLIP.lsp', 'commands/LAYCB.lsp', 'commands/COPYINPLACE.lsp', 'commands/LISPY.lsp']) {
        session.vfs.writeFile(`${vfsRoot}\\${f.replace(/\//g, '\\')}`, readLsp(`public/downloads/autolisp/${f}`), FIXED_CLOCK_MS);
      }
      await session.loadSource(readLsp('pipeline/sds_runtime_acceptance.lsp'), 'sds_runtime_acceptance.lsp');
      const cmd = mode === 'SINGLE' ? 'SDSQASINGLE' : 'SDSQASUITE';
      const res = await session.runCommand(cmd, [
        { path: `${vfsRoot}\\EASYTEXT.lsp` }
      ]);
      assertCleanRun(res);
      // Locate generated log in VFS TEMPPREFIX and run the exact same checks as pipeline/check_sds_runtime_logs.py!
      const tempFiles = session.vfs.listAllFiles().filter(f => f.path.endsWith(`.${mode}.log`));
      assert(tempFiles.length === 1, `Expected 1 ${mode} log file in VFS, found ${tempFiles.length}`);
      const logText = session.vfs.readFile(tempFiles[0].path);
      const rows = logText.trim().split('\n');
      assert(rows.length === 27, `${mode}: expected 27 log rows (check_sds_runtime_logs.py spec), got ${rows.length}\n${logText}`);
      assert(rows[rows.length - 1] === 'END|PASS', `${mode}: expected END|PASS, got ${rows[rows.length - 1]}`);
      const passRows = rows.slice(1, -2);
      assert(passRows.length === 24 && new Set(passRows).size === 24 && passRows.every(r => r.startsWith('PASS|')),
        `${mode}: expected 24 distinct PASS rows, got:\n${passRows.join('\n')}`);
    }
    return 'Both SDSQASINGLE and SDSQASUITE produced 27-row logs with 24 distinct PASS rows and END|PASS (matches check_sds_runtime_logs.py)';
  });

  return results;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const res = await runCore10Tests();
  let pass = 0, fail = 0, unsup = 0;
  for (const r of res) {
    if (r.status === 'PASS') pass++;
    else if (r.status === 'UNSUPPORTED') unsup++;
    else fail++;
    console.log(`[${r.status}] ${r.name} (${r.durationMs}ms) — ${r.detail || r.error}`);
  }
  console.log(`\nRound 2 Summary: ${pass} PASS, ${fail} FAIL, ${unsup} UNSUPPORTED`);
  if (fail > 0 || unsup > 0) process.exit(1);
}
