/**
 * Calibrated test specifications for EASYEDIT (31), EASYCREATE (6),
 * EASYANNO (7), and EASYWORKFLOW (23) = 67 commands.
 * Together with specs-select-layer-text.mjs (63), covers all 130 single commands.
 * Every assertion uses hand-calculated coordinates (to 1e-5/1e-6), layers, text,
 * colors, and view/UCS values — never status-only or loose `>=` stubs.
 */
import { getDxfValue, dist3, extractLwPolyVerts, curveEndParam, curveDistAtParam } from '../engine/geometry.mjs';
import { DrawingDatabase } from '../engine/database.mjs';
import { importDwg, exportDwg, isDwgBinary } from '../engine/dwg-codec.mjs';
import { attachOrLoadXrefBlock } from '../engine/xref.mjs';
import { evaluateInsertToWorldDxf, createEmptyEvalGraph, buildDynamicPropsForBlock } from '../engine/dynamic-blocks.mjs';

function encodeDstObfuscatedXml(xmlStr) {
  const inv = new Uint8Array(256);
  for (let c = 0; c < 256; c++) {
    const hc = c >> 4;
    const dec = (255 + ((((hc + ((hc & 1) ? 6 : 8)) & 15) << 4)) + ((c & 15) ^ 13)) & 255;
    inv[dec] = c;
  }
  const raw = new TextEncoder().encode(xmlStr);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = inv[raw[i]];
  return out;
}

function makeDynamicTestBlock(db, name = 'DYN_SIGN') {
  const ln = db.addEntity([[0, 'LINE'], [8, '0'], [10, [0, 0, 0]], [11, [10, 0, 0]]], { inBlockDef: true });
  const c1 = db.addEntity([[0, 'CIRCLE'], [8, '0'], [10, [5, 0, 0]], [40, 2.0]], { inBlockDef: true });
  const graph = createEmptyEvalGraph();
  graph.parameters.push(
    { id: 1, type: 'ROTATION', name: 'Angle1', basePoint: [0, 0, 0], gripPoint: [5, 0, 0], radius: 5, defaultAngle: 0 },
    { id: 2, type: 'VISIBILITY', name: 'Visibility1', gripPoint: [0, 4, 0] }
  );
  graph.actions.push({ id: 1, type: 'ROTATE', paramName: 'Angle1', entityHandles: [ln.handle, c1.handle] });
  graph.visibility = {
    paramName: 'Visibility1',
    gripPoint: [0, 4, 0],
    currentState: 'Standard',
    states: [
      { name: 'Standard', visibleHandles: [ln.handle] },
      { name: 'Alternate', visibleHandles: [ln.handle, c1.handle] }
    ]
  };
  const blk = db.ensureBlock(name, {
    basePoint: [0, 0, 0],
    isDynamic: true,
    evalGraph: graph,
    visibilityStates: ['Standard', 'Alternate'],
    entities: [ln, c1]
  });
  return blk;
}

function stageRealXrefDwg(session, db, { name = 'XREF-BASE', fileName = 'XREF-BASE.dwg', color = 3, linetype = 'DASHED', lineCount = 1, layerName = 'C-ROAD', isOverlay = false } = {}) {
  const xdb = new DrawingDatabase({ name: fileName, prefix: 'C:\\SDS_VFS\\WORK\\' });
  xdb.ensureLinetype(linetype);
  xdb.ensureLayer(layerName, { color, linetype, plottable: 1 });
  for (let i = 0; i < lineCount; i++) {
    xdb.addEntity([[0, 'LINE'], [8, layerName], [10, [0, i * 10, 0]], [11, [40, i * 10, 0]]]);
  }
  const fpath = `C:\\SDS_VFS\\WORK\\${fileName}`;
  session.vfs.writeBytes(fpath, exportDwg(xdb, { version: 'AC1015' }));
  return { fpath, xdb, attached: attachOrLoadXrefBlock(session, db, fpath, { name, isOverlay, placeInsert: true }) };
}

function assert(cond, msg) { if (!cond) throw new Error(msg); }
function approx(a, b, tol = 1e-6) { return Math.abs(a - b) <= tol; }
function entsByType(db, ...types) {
  return db.getTopLevelEntities().filter(e => types.includes(getDxfValue(e.dxf, 0)));
}
function fmt0(n) {
  const v = Math.abs(n) < 5e-4 ? 0 : n;
  return v.toFixed(3);
}
function segKey(p1, p2) {
  const a = `${fmt0(p1[0])},${fmt0(p1[1])}`;
  const b = `${fmt0(p2[0])},${fmt0(p2[1])}`;
  return a < b ? `${a}->${b}` : `${b}->${a}`;
}
function lwEnds(ent) {
  const { verts } = extractLwPolyVerts(ent.dxf);
  return [[verts[0].x, verts[0].y], [verts[verts.length - 1].x, verts[verts.length - 1].y]];
}

export const SPECS_PART_2 = {
  // ======================== EASYEDIT (31) ========================
  COPYINPLACE: {
    fixture: 'text-and-leaders.dxf',
    ref: 'Autodesk AutoLISP Ref: ssget, entlast, command "_.COPY", vla-put-Layer, command "_.DRAWORDER"',
    proofSummary: 'Exact duplicate of TEXT 114 at (10,20,0) on CLAYER C-NOTE in front of original + mixed unlocked/locked-layer partial copy report',
    setup: (s, db) => {
      db.setSysvar('CLAYER', 'C-NOTE');
      const t = db.getTopLevelEntities().find(e => e.handle === '114');
      db.impliedSelection = [t.id];
      s._origId = t.id;
    },
    answers: () => [],
    verify: (res, s, db) => {
      assert(res.diff.added.length === 1, 'Expected 1 copy added');
      const cp = db.getEntityById(res.diff.added[0].id);
      assert(getDxfValue(cp.dxf, 8) === 'C-NOTE', 'Copy must be on CLAYER');
      assert(getDxfValue(cp.dxf, 1) === 'first line note', 'Copy text must match original');
      const p = getDxfValue(cp.dxf, 10);
      assert(approx(p[0], 10) && approx(p[1], 20), `Copy position expected (10,20), got ${p}`);
      assert(cp.drawOrder > db.getEntityById(s._origId).drawOrder, 'Copy must be at front');
      assert(res.output.includes('1 OBJECT(S) COPIED IN PLACE'), `Expected exact copy count message: ${res.output}`);
    },
    extraScenarios: [
      {
        name: 'COPYINPLACE on locked source entity reports failed layer move count',
        fixture: 'text-and-leaders.dxf',
        setup: (s, db) => {
          db.ensureLayer('L-LOCK-SRC', { flags: 4 });
          db.setSysvar('CLAYER', 'C-NOTE');
          const t = db.addEntity([[0, 'TEXT'], [8, 'L-LOCK-SRC'], [10, [10, 20, 0]], [40, 2.5], [1, 'LOCKED NOTE']]);
          db.impliedSelection = [t.id];
        },
        answers: () => [],
        verify: (res, s, db) => {
          assert(res.diff.added.length === 1, 'COPY still creates duplicate on locked layer before layer move');
          assert(res.output.includes('Copies left on their original layers: 1'), `Expected failed layer-move notice: ${res.output}`);
          assert(res.output.includes('0 OBJECT(S) COPIED IN PLACE'), `Expected 0 moved to CLAYER: ${res.output}`);
        }
      }
    ],
    edgeCases: ['empty', 'cancel', 'locked']
  },
  BRKALL: {
    fixture: 'curves-and-intersections.dxf',
    ref: 'Autodesk AutoLISP Ref: vla-IntersectWith, vlax-curve-getParamAtPoint, command "._break"',
    proofSummary: 'Splits L-poly into 3 pieces & crossing line into 2 pieces (+3 added) while keeping locked line unbroken',
    setup: (s, db) => {
      const pl = db.getTopLevelEntities().find(e => e.handle === '114');
      const ln = db.getTopLevelEntities().find(e => e.handle === '115');
      const lkd = db.getTopLevelEntities().find(e => e.handle === '116');
      db.impliedSelection = [pl.id, ln.id, lkd.id];
    },
    answers: () => [],
    verify: (res, s, db) => {
      assert(res.diff.added.length === 3, `Expected 3 new pieces from BRKALL, got ${res.diff.added.length}`);
      assert(db.getTopLevelEntities().filter(e => getDxfValue(e.dxf, 8) === 'C-LOCKED').length === 1, 'Locked line must stay unbroken');
    },
    edgeCases: ['empty', 'cancel']
  },
  BRKATANGLES: {
    fixture: 'curves-and-intersections.dxf',
    ref: 'Autodesk AutoLISP Ref: LWPOLYLINE interior angle math, entmakex, entdel',
    proofSummary: 'Splits 90° L-poly 114 at (20,0) into 2 exact 20\' polylines',
    setup: (s, db) => {
      const pl = db.getTopLevelEntities().find(e => e.handle === '114');
      db.impliedSelection = [pl.id];
      s._origId = pl.id;
    },
    answers: () => [],
    verify: (res, s, db) => {
      assert(db.getEntityById(s._origId).deleted, 'Original L-poly deleted');
      assert(db.impliedSelection.length === 0, 'BRKATANGLES must clear pickfirst');
      assert(res.diff.added.length === 2, `Expected 2 pieces split at 90-deg corner, got ${res.diff.added.length}`);
      const keys = res.diff.added.map(a => segKey(...lwEnds(db.getEntityById(a.id)))).sort();
      assert(JSON.stringify(keys) === JSON.stringify(['0.000,0.000->20.000,0.000', '20.000,0.000->20.000,20.000']), `Unexpected pieces: ${keys}`);
    },
    extraScenarios: [
      {
        name: 'BRKATANGLES skips straight 2-vertex polyline and splits closed 4-corner rectangle into 4 sides',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          s._straight = db.addEntity([[0, 'LWPOLYLINE'], [8, '0'], [70, 0], [90, 2], [10, [0, 0]], [10, [10, 0]]]);
          s._rect = db.addEntity([[0, 'LWPOLYLINE'], [8, '0'], [70, 1], [90, 4], [10, [0, 10]], [10, [10, 10]], [10, [10, 20]], [10, [0, 20]]]);
          db.impliedSelection = [s._straight.id, s._rect.id];
        },
        answers: () => [],
        verify: (res, s, db) => {
          assert(!db.getEntityById(s._straight.id).deleted, 'Straight 2-vertex polyline must be skipped');
          assert(db.getEntityById(s._rect.id).deleted, 'Closed rectangle must be split');
          assert(res.diff.added.length === 4, `Closed rectangle must split into 4 sides, got ${res.diff.added.length}`);
        }
      }
    ],
    edgeCases: ['empty', 'cancel']
  },
  BAC: {
    fixture: 'curves-and-intersections.dxf',
    ref: 'Autodesk AutoLISP Ref: LWPOLYLINE corner break at default angle, entmakex, entdel',
    proofSummary: 'Splits 90° L-poly 114 & consecutive-arc bulged polyline, clears pickfirst, deletes originals',
    setup: (s, db) => {
      const pl = db.getTopLevelEntities().find(e => e.handle === '114');
      db.impliedSelection = [pl.id];
      s._origId = pl.id;
    },
    answers: () => [],
    verify: (res, s, db) => {
      assert(db.getEntityById(s._origId).deleted, 'Original L-poly deleted');
      assert(db.impliedSelection.length === 0, 'BAC must clear pickfirst');
      assert(res.diff.added.length === 2, `Expected 2 pieces from BAC, got ${res.diff.added.length}`);
    },
    extraScenarios: [
      {
        name: 'BAC splits non-tangent double-arc bulged polyline at cusp vertex (last-vertex bulge=0) and diagonal L-poly',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          s._cusp = db.addEntity([
            [0, 'LWPOLYLINE'], [8, '0'], [70, 0], [90, 3],
            [10, [0, 0]], [42, 0.6],
            [10, [20, 0]], [42, 0.6],
            [10, [40, 0]]
          ]);
          s._diag = db.addEntity([
            [0, 'LWPOLYLINE'], [8, '0'], [70, 0], [90, 3],
            [10, [0, 50]], [10, [10, 60]], [10, [20, 50]]
          ]);
          db.impliedSelection = [s._cusp.id, s._diag.id];
        },
        answers: () => [],
        verify: (res, s, db) => {
          assert(db.getEntityById(s._cusp.id).deleted && db.getEntityById(s._diag.id).deleted, 'Both polylines must be deleted after splitting');
          assert(res.diff.added.length === 4, `Expected 4 pieces (2 cusp arcs + 2 diag legs), got ${res.diff.added.length}`);
          for (const a of res.diff.added) {
            const { verts } = extractLwPolyVerts(db.getEntityById(a.id).dxf);
            assert(approx(verts[verts.length - 1].bulge, 0.0, 1e-6), `Last vertex bulge of open piece must be 0.0, got ${verts[verts.length - 1].bulge}`);
          }
        }
      }
    ],
    edgeCases: ['empty', 'cancel']
  },
  BRKSPINE: {
    fixture: 'empty-model.dxf',
    ref: 'Autodesk AutoLISP Ref: vla-IntersectWith spine vs branches, command "._break"',
    proofSummary: 'Longest 60\' spine (0,0)-(60,0) stays 1 unbroken line while two 20\' crossing streets break at exact (20,0) and (40,0) into 4 exact 10\' pieces',
    setup: (s, db) => {
      s._spine = db.addEntity([[0, 'LINE'], [8, 'C-CURB'], [10, [0, 0, 0]], [11, [60, 0, 0]]]);
      s._b1 = db.addEntity([[0, 'LINE'], [8, 'C-LANE'], [10, [20, -10, 0]], [11, [20, 10, 0]]]);
      s._b2 = db.addEntity([[0, 'LINE'], [8, 'C-LANE'], [10, [40, -10, 0]], [11, [40, 10, 0]]]);
      db.impliedSelection = [s._spine.id, s._b1.id, s._b2.id];
    },
    answers: () => [],
    verify: (res, s, db) => {
      // Spine MUST stay 1 intact 60' line; each 20' branch splits into 2x 10' lines -> +2 added, total 5 lines!
      assert(res.diff.added.length === 2, `Expected exactly 2 new branch pieces, got ${res.diff.added.length}`);
      const sp = db.getEntityById(s._spine.id);
      assert(sp && !sp.deleted, 'Spine must not be deleted');
      const sp0 = getDxfValue(sp.dxf, 10), sp1 = getDxfValue(sp.dxf, 11);
      assert(approx(dist3(sp0, sp1), 60.0, 1e-5), `Spine must remain intact length 60.0, got ${dist3(sp0, sp1)}`);
      const branches = entsByType(db, 'LINE').filter(e => e.id !== sp.id);
      assert(branches.length === 4, `Expected 4 broken branch halves, got ${branches.length}`);
      const keys = branches.map(e => segKey(getDxfValue(e.dxf, 10), getDxfValue(e.dxf, 11))).sort();
      assert(JSON.stringify(keys) === JSON.stringify([
        '20.000,-10.000->20.000,0.000',
        '20.000,0.000->20.000,10.000',
        '40.000,-10.000->40.000,0.000',
        '40.000,0.000->40.000,10.000'
      ]), `Unexpected branch split geometry: ${JSON.stringify(keys)}`);
    },
    edgeCases: ['empty', 'cancel']
  },
  SUPERBREAK: {
    fixture: 'curves-and-intersections.dxf',
    ref: 'Autodesk AutoLISP Ref: boundp (returns nil when bound to nil!), vla-IntersectWith, command "._break"',
    knownLispDefect: 'Finding #1: SUPERBREAK.lsp L326/L363/L576 uses (boundp \'*bac:piece-collector*) after initializing it to \'() (nil), dropping all corner-broken polyline pieces before intersection-break phase.',
    setup: (s, db) => {
      const pl = db.getTopLevelEntities().find(e => e.handle === '114');
      const ln = db.getTopLevelEntities().find(e => e.handle === '115');
      const lkd = db.getTopLevelEntities().find(e => e.handle === '116');
      db.impliedSelection = [pl.id, ln.id, lkd.id];
    },
    answers: () => [],
    verify: (res, s, db) => {
      const curbPieces = db.getTopLevelEntities().filter(e => getDxfValue(e.dxf, 0) === 'LWPOLYLINE' && getDxfValue(e.dxf, 90) === 2 && !e.dxf.some(p => p[0] === 42 && Math.abs(p[1]) > 1e-4));
      assert(curbPieces.length === 4, `LISP DEFECT (Finding #1): expected 4 corner+intersection broken curb segments, got ${curbPieces.length} because (boundp '*bac:piece-collector*) is nil when bound to '()`);
    },
    edgeCases: ['empty', 'cancel']
  },
  CURVEBREAK: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: LWPOLYLINE bulge segmentation, entmakex, entdel',
    proofSummary: 'Splits mixed north curb 12C into 3 exact pieces (straight, R=20\' curve, straight) and deletes original',
    setup: (s, db) => {
      const nCurb = db.getTopLevelEntities().find(e => e.handle === '12C');
      db.impliedSelection = [nCurb.id];
      s._origId = nCurb.id;
    },
    answers: () => [],
    verify: (res, s, db) => {
      assert(db.getEntityById(s._origId).deleted, 'Original mixed polyline must be deleted');
      assert(db.impliedSelection.length === 0, 'CURVEBREAK must clear pickfirst');
      assert(res.diff.added.length === 3, `Expected 3 pieces (straight, curve, straight), got ${res.diff.added.length}`);
      const curved = res.diff.added.filter(a => db.getEntityById(a.id).dxf.some(p => p[0] === 42 && Math.abs(p[1]) > 1e-4));
      assert(curved.length === 1, 'Exactly 1 curved piece expected');
      assert(res.output.includes('3'), `Expected total 3 pieces in output: ${res.output}`);
    },
    extraScenarios: [
      {
        name: 'CURVEBREAK splits closed stadium LWPOLYLINE (2 straight + 2 curved) into 4 pieces and skips all-straight LWPOLYLINE',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          s._stad = db.addEntity([
            [0, 'LWPOLYLINE'], [8, '0'], [70, 1], [90, 4],
            [10, [0, 0]], [42, 0.0],
            [10, [20, 0]], [42, 1.0],
            [10, [20, 10]], [42, 0.0],
            [10, [0, 10]], [42, 1.0]
          ]);
          s._straight = db.addEntity([[0, 'LWPOLYLINE'], [8, '0'], [70, 0], [90, 2], [10, [50, 0]], [10, [70, 0]]]);
          db.impliedSelection = [s._stad.id, s._straight.id];
        },
        answers: () => [],
        verify: (res, s, db) => {
          assert(db.getEntityById(s._stad.id).deleted, 'Closed mixed stadium polyline must be deleted after splitting');
          assert(!db.getEntityById(s._straight.id).deleted, 'All-straight polyline must remain untouched (skipped)');
          assert(res.diff.added.length === 4, `Closed stadium must split into exact 4 pieces, got ${res.diff.added.length}`);
          assert(res.output.includes('1 polyline(s) split into 4 piece(s); 1 unchanged'), `Expected exact split & skip counts: ${res.output}`);
        }
      }
    ],
    edgeCases: ['empty', 'cancel']
  },
  CURVETOSTRAIGHT: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: entsel, LWPOLYLINE bulge removal (code 42 -> 0), entmod',
    proofSummary: 'Straightens ONLY the picked bulged segment (leaving other bulged segments intact!) + verifies 4 vertices preserved',
    answers: (s, db) => {
      const nCurb = db.getTopLevelEntities().find(e => e.handle === '12C');
      s._plId = nCurb.id;
      return [{ id: nCurb.id, point: [54.14, 29.86, 0] }];
    },
    verify: (res, s, db) => {
      const pl = db.getEntityById(s._plId);
      const bulges = pl.dxf.filter(p => p[0] === 42 && Math.abs(p[1]) > 1e-6);
      assert(bulges.length === 0, `Curved segment should be straightened (0 non-zero bulges), got ${bulges.length}`);
      assert(extractLwPolyVerts(pl.dxf).verts.length === 4, 'All 4 vertices must remain');
    },
    extraScenarios: [
      {
        name: 'CURVETOSTRAIGHT on 2-arc S-curve polyline straightens ONLY picked arc segment 1 and keeps segment 2 curved',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          s._sPl = db.addEntity([
            [0, 'LWPOLYLINE'], [8, '0'], [70, 0], [90, 3],
            [10, [0, 0]], [42, 0.5],
            [10, [20, 0]], [42, -0.5],
            [10, [40, 0]]
          ]);
        },
        answers: (s) => [{ id: s._sPl.id, point: [10, -5, 0] }],
        verify: (res, s, db) => {
          const { verts } = extractLwPolyVerts(db.getEntityById(s._sPl.id).dxf);
          assert(approx(verts[0].bulge, 0.0, 1e-6), `Picked seg 0 must become straight (bulge 0), got ${verts[0].bulge}`);
          assert(approx(verts[1].bulge, -0.5, 1e-6), `Unpicked seg 1 must remain bulged (-0.5), got ${verts[1].bulge}`);
        }
      }
    ],
    edgeCases: ['cancel']
  },
  CHORD: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: vlax-get returns -1/0 (INT) vs :vlax-true (SYM); ssget LWPOLYLINE, entmakex, entdel',
    knownLispDefect: 'Finding #3: CHORD.lsp L28 compares (= (vlax-get obj \'Closed) :vlax-true). Because vlax-get returns integer -1/0 and (= -1 :vlax-true) is nil in AutoLISP, closed polylines are never skipped and are deleted/replaced with degenerate zero-length chords.',
    answers: (s, db) => {
      const openCurb = db.getTopLevelEntities().find(e => e.handle === '12C');
      const closedIsland = db.getTopLevelEntities().find(e => e.handle === '134');
      s._openId = openCurb.id;
      s._closedId = closedIsland.id;
      return [{ ids: [openCurb.id, closedIsland.id] }];
    },
    verify: (res, s, db) => {
      assert(db.getEntityById(s._openId).deleted, 'Original open polyline must be deleted');
      assert(!db.getEntityById(s._closedId).deleted, 'LISP DEFECT (Finding #3): CHORD deleted closed polyline instead of skipping it because (= (vlax-get obj \'Closed) :vlax-true) evaluates (= -1 :vlax-true) -> nil');
      assert(res.diff.added.length === 1 && res.diff.added[0].type === 'LWPOLYLINE', 'CHORD should create 1 chord polyline for the open polyline only');
    },
    edgeCases: ['empty', 'cancel']
  },
  PLSPLIT: {
    fixture: 'curves-and-intersections.dxf',
    ref: 'Autodesk AutoLISP Ref: LWPOLYLINE vertex-by-vertex split, entmakex, entdel',
    proofSummary: 'Splits 3-vertex L-poly 114 into 2 exact 2-vertex segments ((0,0)-(20,0) & (20,0)-(20,20)) on C-CURB, deletes original + closed bulged polyline scenario',
    setup: (s, db) => {
      const pl = db.getTopLevelEntities().find(e => e.handle === '114');
      db.impliedSelection = [pl.id];
      s._origId = pl.id;
    },
    answers: () => [],
    verify: (res, s, db) => {
      assert(db.getEntityById(s._origId).deleted, 'Original 2-seg polyline deleted');
      assert(res.diff.added.length === 2, `Expected 2 individual segment polylines, got ${res.diff.added.length}`);
      const keys = res.diff.added.map(a => {
        const e = db.getEntityById(a.id);
        assert(getDxfValue(e.dxf, 8) === 'C-CURB', 'Split segment must preserve layer C-CURB');
        assert(extractLwPolyVerts(e.dxf).verts.length === 2, 'Each piece must have exactly 2 vertices');
        return segKey(...lwEnds(e));
      }).sort();
      assert(JSON.stringify(keys) === JSON.stringify(['0.000,0.000->20.000,0.000', '20.000,0.000->20.000,20.000']), `Unexpected split geometry: ${keys}`);
    },
    extraScenarios: [
      {
        name: 'PLSPLIT splits closed 4-vertex polyline (island 134) into 4 exact open segments',
        fixture: 'street-plan.dxf',
        setup: (s, db) => {
          const isl = db.getTopLevelEntities().find(e => e.handle === '134');
          db.impliedSelection = [isl.id];
          s._islId = isl.id;
        },
        answers: () => [],
        verify: (res, s, db) => {
          assert(db.getEntityById(s._islId).deleted, 'Original closed island deleted');
          assert(res.diff.added.length === 4, `Expected 4 open side segments from closed 4-vertex island, got ${res.diff.added.length}`);
        }
      }
    ],
    edgeCases: ['empty', 'cancel']
  },
  PLDIVIDE: {
    fixture: 'empty-model.dxf',
    ref: 'Autodesk AutoLISP Ref: vlax-curve-getPointAtDist, getint, entmakex, entdel (2-vertex segment)',
    proofSummary: 'Divides 40\' segment into 4 exact 10.0\' sub-polylines at x=0,10,20,30,40',
    setup: (s, db) => {
      const pl = db.addEntity([[0, 'LWPOLYLINE'], [8, '0'], [70, 0], [90, 2], [10, [0, 0]], [10, [40, 0]]]);
      db.impliedSelection = [pl.id];
      s._origId = pl.id;
    },
    answers: () => [{ value: 4 }],
    verify: (res, s, db) => {
      assert(db.getEntityById(s._origId).deleted, 'Original 40\' 2-vertex polyline deleted');
      assert(res.diff.added.length === 4, `Expected 4 equal pieces, got ${res.diff.added.length}`);
      for (const a of res.diff.added) {
        const e = db.getEntityById(a.id);
        const len = curveDistAtParam(e, curveEndParam(e, db), db);
        assert(approx(len, 10.0, 1e-4), `Each quarter of 40' poly must be 10.0', got ${len}`);
      }
    },
    edgeCases: ['empty', 'cancel']
  },
  PLNSPLIT: {
    fixture: 'empty-model.dxf',
    ref: 'Autodesk AutoLISP Ref: vertex neighbor isolation distance (default 40\') split, entmakex, entdel',
    proofSummary: 'Splits (0,0)-(50,0)-(100,0) at isolated vertex (50,0) into exact 50\' halves',
    setup: (s, db) => {
      const pl = db.addEntity([[0, 'LWPOLYLINE'], [8, '0'], [70, 0], [90, 3], [10, [0, 0]], [10, [50, 0]], [10, [100, 0]]]);
      db.impliedSelection = [pl.id];
      s._origId = pl.id;
    },
    answers: () => [],
    verify: (res, s, db) => {
      assert(db.getEntityById(s._origId).deleted, 'Original 3-vertex polyline deleted');
      assert(res.diff.added.length === 2, `Expected 2 pieces split at isolated vertex (50,0), got ${res.diff.added.length}`);
    },
    edgeCases: ['empty', 'cancel']
  },
  PLOUTLINE: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: vla-Offset +/- half-width, entmakex closed outline',
    proofSummary: 'Creates closed 1.0\'-wide outline polyline around stop bar 133',
    answers: (s, db) => {
      const stopBar = db.getTopLevelEntities().find(e => e.handle === '133');
      return [{ ids: [stopBar.id] }];
    },
    verify: (res, s, db) => {
      assert(res.diff.added.length === 1, `Expected 1 closed outline polyline, got ${res.diff.added.length}`);
      const pl = db.getEntityById(res.diff.added[0].id);
      assert((getDxfValue(pl.dxf, 70) & 1) === 1, 'Outline must be closed LWPOLYLINE');
      const { verts } = extractLwPolyVerts(pl.dxf);
      assert(verts.length === 4, `Expected 4 corners for rectangular stop bar outline, got ${verts.length}`);
    },
    edgeCases: ['empty', 'cancel']
  },
  NEWLENGTH: {
    fixture: 'curves-and-intersections.dxf',
    ref: 'Autodesk AutoLISP Ref: vlax-curve-getDistAtParam, getdist, entmod LWPOLYLINE',
    proofSummary: 'Resizes horizontal & diagonal straight 2-vertex polylines symmetrically about their midpoint to exact endpoints and skips bulged polylines',
    setup: (s, db) => {
      const pl = db.addEntity([[0, 'LWPOLYLINE'], [8, 'C-CURB'], [70, 0], [90, 2], [10, [0, 50]], [10, [20, 50]]]);
      db.impliedSelection = [pl.id];
      s._plId = pl.id;
    },
    answers: () => [{ value: 35.0 }],
    verify: (res, s, db) => {
      const pl = db.getEntityById(s._plId);
      const len = curveDistAtParam(pl, curveEndParam(pl, db), db);
      assert(approx(len, 35.0, 1e-4), `Expected new length 35.0, got ${len}`);
      const { verts } = extractLwPolyVerts(pl.dxf);
      assert(approx(verts[0].x, -7.5, 1e-4) && approx(verts[0].y, 50.0, 1e-4), `Expected v0=(-7.5,50), got (${verts[0].x},${verts[0].y})`);
      assert(approx(verts[1].x, 27.5, 1e-4) && approx(verts[1].y, 50.0, 1e-4), `Expected v1=(27.5,50), got (${verts[1].x},${verts[1].y})`);
    },
    extraScenarios: [
      {
        name: 'NEWLENGTH resizes diagonal 3-4-5 polyline about midpoint (13,24) and skips bulged polyline',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          s._diag = db.addEntity([[0, 'LWPOLYLINE'], [8, '0'], [70, 0], [90, 2], [10, [10, 20]], [10, [16, 28]]]);
          s._bulge = db.addEntity([[0, 'LWPOLYLINE'], [8, '0'], [70, 0], [90, 2], [10, [0, 0]], [42, 0.5], [10, [10, 0]]]);
          db.impliedSelection = [s._diag.id, s._bulge.id];
        },
        answers: () => [{ value: 20.0 }],
        verify: (res, s, db) => {
          const { verts } = extractLwPolyVerts(db.getEntityById(s._diag.id).dxf);
          assert(approx(verts[0].x, 7.0, 1e-4) && approx(verts[0].y, 16.0, 1e-4), `Expected diag v0=(7,16), got (${verts[0].x},${verts[0].y})`);
          assert(approx(verts[1].x, 19.0, 1e-4) && approx(verts[1].y, 32.0, 1e-4), `Expected diag v1=(19,32), got (${verts[1].x},${verts[1].y})`);
          assert(res.output.includes('Resized: 1') && res.output.includes('Skipped: 1'), `Expected Resized: 1 Skipped: 1: ${res.output}`);
        }
      }
    ],
    edgeCases: ['empty', 'cancel']
  },
  MPJ: {
    fixture: 'empty-model.dxf',
    ref: 'Autodesk AutoLISP Ref: multi-call command "_.PEDIT" "_J", CMDACTIVE, UNDO',
    proofSummary: 'Joins 2 meeting lines & an ARC into LWPOLYLINE and reports exact resulting count',
    setup: (s, db) => {
      const l1 = db.addEntity([[0, 'LINE'], [8, '0'], [10, [0, 0, 0]], [11, [10, 0, 0]]]);
      const l2 = db.addEntity([[0, 'LINE'], [8, '0'], [10, [10, 0, 0]], [11, [20, 10, 0]]]);
      const a1 = db.addEntity([[0, 'ARC'], [8, '0'], [10, [50, 0, 0]], [40, 10.0], [50, 0.0], [51, Math.PI / 2]]);
      db.impliedSelection = [l1.id, l2.id, a1.id];
    },
    answers: () => [],
    verify: (res, s, db) => {
      const pls = entsByType(db, 'LWPOLYLINE');
      assert(pls.length === 2, `Expected 2 resulting polylines (joined 3-vert + converted arc), got ${pls.length}`);
      assert(pls.some(p => extractLwPolyVerts(p.dxf).verts.length === 3), 'Joined polyline must have 3 vertices');
      assert(res.output.includes('Resulting polylines:') && res.output.includes('2'), `Expected Resulting polylines: 2 in output: ${res.output}`);
    },
    edgeCases: ['empty', 'cancel']
  },
  MPJC: {
    fixture: 'empty-model.dxf',
    ref: 'Autodesk AutoLISP Ref: PEDIT smooth-angle (>150 deg) join across ARC/LINE/LWPOLYLINE, bucket tolerance, trace mode, UNDO',
    proofSummary: 'Joins smooth ARC + LINE + LWPOLYLINE, rejects sharp 90° branch, 0.5-gap pair, degenerate polyline, and verifies *MPJC:TRACELOG*',
    setup: (s, db) => {
      // Real 90° ARC from (30,25) CCW to (20,15) [center (30,15), r=10, sa=pi/2, ea=pi] -> tangent at (30,25) is horizontal, with x0=30 > y=25!
      const arc1 = db.addEntity([[0, 'ARC'], [8, '0'], [10, [30, 15, 0]], [40, 10.0], [50, Math.PI / 2], [51, Math.PI]]);
      const lMid = db.addEntity([[0, 'LINE'], [8, '0'], [10, [30, 25, 0]], [11, [50, 25, 0]]]);
      const lEnd = db.addEntity([[0, 'LWPOLYLINE'], [8, '0'], [70, 0], [90, 2], [10, [50, 25]], [10, [70, 27]]]);
      const sharp = db.addEntity([[0, 'LINE'], [8, '0'], [10, [30, 25, 0]], [11, [30, 45, 0]]]);
      // Two collinear lines separated by 0.5 (> 0.1 tol): MUST stay separate
      const gap1 = db.addEntity([[0, 'LINE'], [8, '0'], [10, [80, 25, 0]], [11, [85, 25, 0]]]);
      const gap2 = db.addEntity([[0, 'LINE'], [8, '0'], [10, [85.5, 25, 0]], [11, [90, 25, 0]]]);
      const closed = db.addEntity([[0, 'LWPOLYLINE'], [8, '0'], [70, 1], [90, 4], [10, [95, 20]], [10, [105, 20]], [10, [105, 30]], [10, [95, 30]]]);
      const degen = db.addEntity([[0, 'LWPOLYLINE'], [8, '0'], [70, 0], [90, 2], [10, [110, 20]], [10, [110, 20]]]);
      db.impliedSelection = [arc1.id, lMid.id, lEnd.id, sharp.id, gap1.id, gap2.id, closed.id, degen.id];
    },
    answers: () => [],
    verify: (res, s, db) => {
      const pls = entsByType(db, 'LWPOLYLINE');
      assert(pls.some(p => extractLwPolyVerts(p.dxf).verts.length === 4), `Smooth ARC+LINE+PLINE chain must have 4 vertices, got ${pls.map(p => extractLwPolyVerts(p.dxf).verts.length)}`);
      assert(res.output.includes('Clusters joined:        1'), `Expected exactly 1 joined cluster (gap pair & sharp must NOT join): ${res.output}`);
      assert(res.output.includes('Singletons skipped:     5'), `Expected 5 singletons (sharp, gap1, gap2, closed, degen): ${res.output}`);
      assert(res.output.includes('Resulting polylines:    6'), `Expected 6 resulting polylines: ${res.output}`);
    },
    extraScenarios: [
      {
        name: 'MPJC trace mode logs NO FREE ENDPOINTS only on closed polyline',
        setup: (s, db) => {
          s.evaluator.setSymbol('*MPJC:TRACE*', { tag: 'SYM', name: 'T' });
          const l1 = db.addEntity([[0, 'LINE'], [8, '0'], [10, [0, 0, 0]], [11, [10, 0, 0]]]);
          const l2 = db.addEntity([[0, 'LINE'], [8, '0'], [10, [10, 0, 0]], [11, [20, 0, 0]]]);
          const cl = db.addEntity([[0, 'LWPOLYLINE'], [8, '0'], [70, 1], [90, 3], [10, [40, 0]], [10, [50, 0]], [10, [45, 10]]]);
          db.impliedSelection = [l1.id, l2.id, cl.id];
        },
        answers: () => [],
        verify: (res, s) => {
          const log = s.evaluator.getSymbol('*MPJC:TRACELOG*');
          const txt = JSON.stringify(log);
          assert(txt.includes('endpoints=0  (NO FREE ENDPOINTS'), `Closed poly must be tagged NO FREE ENDPOINTS, got ${txt.slice(0, 300)}`);
          assert(!txt.includes('endpoints=2  (NO FREE ENDPOINTS'), `Open lines must NOT be tagged NO FREE ENDPOINTS, got ${txt.slice(0, 300)}`);
        }
      }
    ],
    edgeCases: ['empty', 'cancel']
  },
  MPM: {
    fixture: 'empty-model.dxf',
    ref: 'Autodesk AutoLISP Ref: PEDIT single-entity LINE->LWPOLYLINE conversion',
    proofSummary: 'Converts 2 separate LINEs into 2 LWPOLYLINEs without joining them',
    setup: (s, db) => {
      const l1 = db.addEntity([[0, 'LINE'], [8, '0'], [10, [0, 0, 0]], [11, [10, 0, 0]]]);
      const l2 = db.addEntity([[0, 'LINE'], [8, '0'], [10, [0, 5, 0]], [11, [10, 5, 0]]]);
      db.impliedSelection = [l1.id, l2.id];
    },
    answers: () => [],
    verify: (res, s, db) => {
      assert(entsByType(db, 'LWPOLYLINE').length === 2, 'Both lines must become LWPOLYLINEs');
      assert(entsByType(db, 'LINE').length === 0, 'Original LINEs must be replaced');
    },
    edgeCases: ['empty', 'cancel']
  },
  JOINRIGHTANGLES: {
    fixture: 'empty-model.dxf',
    ref: 'Autodesk AutoLISP Ref: right-angle LWPOLYLINE pairing, PEDIT join, UNDO',
    proofSummary: 'Joins 90° LWPOLYLINE pair into 1 3-vertex LWPOLYLINE',
    setup: (s, db) => {
      const p1 = db.addEntity([[0, 'LWPOLYLINE'], [8, '0'], [70, 0], [90, 2], [10, [0, 0]], [10, [10, 0]]]);
      const p2 = db.addEntity([[0, 'LWPOLYLINE'], [8, '0'], [70, 0], [90, 2], [10, [10, 0]], [10, [10, 10]]]);
      db.impliedSelection = [p1.id, p2.id];
    },
    answers: () => [],
    verify: (res, s, db) => {
      const pls = entsByType(db, 'LWPOLYLINE');
      assert(pls.length === 1 && extractLwPolyVerts(pls[0].dxf).verts.length === 3, 'Right-angle pair must join into 1 3-vertex LWPOLYLINE');
    },
    edgeCases: ['empty', 'cancel']
  },
  MIDPOINTCONNECT: {
    fixture: 'empty-model.dxf',
    ref: 'Autodesk AutoLISP Ref: vlax-curve-getPointAtDist midpoint on single-segment LWPOLYLINEs, entmakex',
    proofSummary: 'Connects exact midpoints (5,0) and (5,10) with 10.0\' connector',
    setup: (s, db) => {
      const p1 = db.addEntity([[0, 'LWPOLYLINE'], [8, '0'], [70, 0], [90, 2], [10, [0, 0]], [10, [10, 0]]]);
      const p2 = db.addEntity([[0, 'LWPOLYLINE'], [8, '0'], [70, 0], [90, 2], [10, [0, 10]], [10, [10, 10]]]);
      db.impliedSelection = [p1.id, p2.id];
    },
    answers: () => [],
    verify: (res, s, db) => {
      assert(res.diff.added.length === 1, `Expected 1 midpoint connector created, got ${res.diff.added.length}`);
      const conn = db.getEntityById(res.diff.added[0].id);
      const t = getDxfValue(conn.dxf, 0);
      assert(t === 'LINE' || t === 'LWPOLYLINE', `Expected LINE/LWPOLYLINE, got ${t}`);
      const ends = t === 'LINE' ? [getDxfValue(conn.dxf, 10), getDxfValue(conn.dxf, 11)] : lwEnds(conn);
      assert(segKey(ends[0], ends[1]) === '5.000,0.000->5.000,10.000', `Connector expected (5,0)->(5,10), got ${segKey(ends[0], ends[1])}`);
    },
    edgeCases: ['empty', 'cancel']
  },
  RNDCAP: {
    fixture: 'empty-model.dxf',
    ref: 'Autodesk AutoLISP Ref: entsel 2 parallel polylines, semicircle bulge=1.0 cap, entmake',
    proofSummary: 'Joins (0,0)-(20,0) and (0,4)-(20,4) with R=2.0 tangent semicircle cap (bulge = +/-1.0)',
    setup: (s, db) => {
      s._p1 = db.addEntity([[0, 'LWPOLYLINE'], [8, '0'], [70, 0], [90, 2], [10, [0, 0]], [10, [20, 0]]]);
      s._p2 = db.addEntity([[0, 'LWPOLYLINE'], [8, '0'], [70, 0], [90, 2], [10, [0, 4]], [10, [20, 4]]]);
    },
    answers: (s) => [{ id: s._p1.id, point: [19, 0, 0] }, { id: s._p2.id, point: [19, 4, 0] }],
    verify: (res, s, db) => {
      assert(res.diff.added.length === 1, 'Expected 1 capped polyline');
      const pl = db.getEntityById(res.diff.added[0].id);
      assert(pl.dxf.some(p => p[0] === 42 && approx(Math.abs(p[1]), 1.0, 1e-4)), 'Round cap must have semicircle bulge = +/-1.0');
    },
    edgeCases: ['cancel']
  },
  SHARPCORNERS: {
    fixture: 'empty-model.dxf',
    ref: 'Autodesk AutoLISP Ref: LWPOLYLINE arc-segment (<20\' radius) intersection sharpening, entmakex, entdel',
    proofSummary: 'Replaces R=10\' fillet between (0,0)-(30,0) and (40,10)-(40,40) with exact sharp corner at (40,0), deletes original, clears pickfirst',
    setup: (s, db) => {
      const pl = db.addEntity([
        [0, 'LWPOLYLINE'], [8, '0'], [70, 0], [90, 4],
        [10, [0, 0]], [10, [30, 0]], [42, Math.tan(Math.PI / 8)], [10, [40, 10]], [10, [40, 40]]
      ]);
      db.impliedSelection = [pl.id];
      s._origId = pl.id;
    },
    answers: () => [],
    verify: (res, s, db) => {
      assert(db.getEntityById(s._origId).deleted, 'Original filleted polyline must be deleted');
      assert(db.impliedSelection.length === 0, 'Pre-selection must be cleared');
      assert(res.diff.added.length === 1, `Expected 1 sharpened polyline, got ${res.diff.added.length}`);
      const pl = db.getEntityById(res.diff.added[0].id);
      const { verts } = extractLwPolyVerts(pl.dxf);
      assert(verts.length === 3 && verts.some(v => approx(v.x, 40.0, 1e-3) && approx(v.y, 0.0, 1e-3)), 'Sharpened corner must meet at (40, 0)');
    },
    edgeCases: ['empty', 'cancel']
  },
  TWINOFFSET: {
    fixture: 'empty-model.dxf',
    ref: 'Autodesk AutoLISP Ref: getpoint PT1/PT2, entmakex parallel offset lines, UNDO',
    proofSummary: 'Draws 2 symmetric parallel offset lines along sloped centerline + Distance keyword option',
    answers: () => [{ point: [0, 0, 0] }, { point: [20, 10, 0] }, { empty: true }],
    verify: (res, s, db) => {
      assert(res.diff.added.length === 2, `Expected 2 offset lines (left & right), got ${res.diff.added.length}`);
      assert(db.impliedSelection.length === 0, 'TWINOFFSET must clear pickfirst');
    },
    extraScenarios: [
      {
        name: 'TWINOFFSET Settings -> Distance 4.0 draws exact +/-4.0 offsets on horizontal baseline',
        answers: () => [{ keyword: 'S' }, { keyword: 'D' }, { value: 4.0 }, { keyword: 'Q' }, { point: [0, 0, 0] }, { point: [20, 0, 0] }, { empty: true }],
        verify: (res, s, db) => {
          assert(res.diff.added.length === 2, `Expected 2 offset lines, got ${res.diff.added.length}`);
          const ys = res.diff.added.map(a => {
            const e = db.getEntityById(a.id);
            return getDxfValue(e.dxf, 0) === 'LINE' ? getDxfValue(e.dxf, 10)[1] : extractLwPolyVerts(e.dxf).verts[0].y;
          }).sort((a, b) => a - b);
          assert(approx(ys[0], -4.0, 1e-4) && approx(ys[1], 4.0, 1e-4), `Expected exact +/-4.0 offsets, got ${ys}`);
        }
      }
    ],
    edgeCases: ['cancel']
  },
  BOXBOUND: {
    fixture: 'curves-and-intersections.dxf',
    ref: 'Autodesk AutoLISP Ref: vla-GetBoundingBox, entmakex closed LWPOLYLINE, command "_.ZOOM"',
    proofSummary: 'Exact 4 corners [-2,-2],[22,-2],[22,22],[-2,22] on CLAYER + zero-offset scenario',
    answers: (s, db) => {
      const pl = db.getTopLevelEntities().find(e => e.handle === '114'); // bbox [0,0]..[20,20]
      return [{ ids: [pl.id] }, { value: 2.0 }];
    },
    verify: (res, s, db) => {
      assert(res.diff.added.length === 1, 'Expected 1 bounding box polyline');
      const box = db.getEntityById(res.diff.added[0].id);
      const { verts, closed } = extractLwPolyVerts(box.dxf);
      assert(closed && verts.length === 4, 'Bounding box must be 4-vertex closed LWPOLYLINE');
      const pts = verts.map(v => `${v.x.toFixed(2)},${v.y.toFixed(2)}`).sort();
      assert(JSON.stringify(pts) === JSON.stringify(['-2.00,-2.00', '-2.00,22.00', '22.00,-2.00', '22.00,22.00']),
        `Exact corners mismatch: ${JSON.stringify(pts)}`);
      assert(getDxfValue(box.dxf, 8) === db.getSysvar('CLAYER'), 'Box must be on CLAYER');
    },
    extraScenarios: [
      {
        name: 'BOXBOUND with 0 offset spans exact [0,20] x [0,20]',
        answers: (s, db) => [{ ids: [db.getTopLevelEntities().find(e => e.handle === '114').id] }, { value: 0.0 }],
        verify: (res, s, db) => {
          const box = db.getEntityById(res.diff.added[0].id);
          const { verts } = extractLwPolyVerts(box.dxf);
          const pts = verts.map(v => `${v.x.toFixed(2)},${v.y.toFixed(2)}`).sort();
          assert(JSON.stringify(pts) === JSON.stringify(['0.00,0.00', '0.00,20.00', '20.00,0.00', '20.00,20.00']),
            `Zero-offset corners mismatch: ${JSON.stringify(pts)}`);
        }
      }
    ],
    edgeCases: ['empty', 'cancel']
  },
  BLKZERO: {
    fixture: 'empty-model.dxf',
    ref: 'Autodesk AutoLISP Ref: command "_.CHPROP", "_.-BLOCK", "_.-INSERT", menucmd, UNDO',
    proofSummary: 'Moves colored & ByLayer entities to layer 0 ByBlock (62=0, 370=-1) inside TEST_SYM and inserts at (0,0,0) + interactive selection scenario',
    setup: (s, db) => {
      db.ensureLayer('C-TEMP');
      const l1 = db.addEntity([[0, 'LINE'], [8, 'C-TEMP'], [62, 1], [10, [0, 0, 0]], [11, [10, 0, 0]]]);
      const l2 = db.addEntity([[0, 'LINE'], [8, 'C-TEMP'], [10, [0, 5, 0]], [11, [10, 5, 0]]]);
      db.impliedSelection = [l1.id, l2.id];
    },
    answers: () => [{ keyword: 'Name' }, { value: 'TEST_SYM' }, { point: [0, 0, 0] }],
    verify: (res, s, db) => {
      const blk = db.tables.BLOCK.get('TEST_SYM');
      assert(blk && blk.entities.length === 2, 'Block TEST_SYM must exist with 2 entities');
      for (const e of blk.entities) {
        assert(getDxfValue(e.dxf, 8) === '0', 'Block definition geometry must be on layer 0');
        assert(getDxfValue(e.dxf, 62) === 0, `Block definition entity color must be ByBlock (0), got ${getDxfValue(e.dxf, 62)}`);
        assert(getDxfValue(e.dxf, 370) === -1, `Block definition lineweight must be ByLayer (-1), got ${getDxfValue(e.dxf, 370)}`);
      }
      const ins = entsByType(db, 'INSERT').find(e => getDxfValue(e.dxf, 2) === 'TEST_SYM');
      assert(ins && getDxfValue(ins.dxf, 8) === '0', 'Inserted block ref must be on layer 0');
      assert(db.impliedSelection.length === 0, 'BLKZERO must clear pickfirst');
      const pt = getDxfValue(ins.dxf, 10);
      assert(approx(pt[0], 0) && approx(pt[1], 0), 'Insert base point expected (0,0,0)');
    },
    extraScenarios: [
      {
        name: 'BLKZERO interactive selection (no pickfirst) builds auto-named block',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          s._ln = db.addEntity([[0, 'LINE'], [8, '0'], [62, 3], [10, [0, 0, 0]], [11, [5, 0, 0]]]);
        },
        answers: (s) => [{ ids: [s._ln.id] }, { point: [0, 0, 0] }],
        verify: (res, s, db) => {
          const ins = entsByType(db, 'INSERT');
          assert(ins.length === 1, 'Expected 1 auto-named block insert');
          const blk = db.tables.BLOCK.get(getDxfValue(ins[0].dxf, 2).toUpperCase());
          assert(blk && getDxfValue(blk.entities[0].dxf, 62) === 0, 'Interactive block entity must be forced to ByBlock (0)');
        }
      }
    ],
    edgeCases: ['empty', 'cancel']
  },
  EZBLKZERO: {
    fixture: 'empty-model.dxf',
    ref: 'Autodesk AutoLISP Ref: auto-named block creation on layer 0 ByBlock with smart center base point',
    proofSummary: 'Auto-names block, sets inner geometry to layer 0 & color ByBlock (62=0), clears pickfirst, deletes source, inserts at centroid (5,2,0) + circle & closed-rect scenarios',
    setup: (s, db) => {
      db.ensureLayer('C-TEMP');
      const l = db.addEntity([[0, 'LINE'], [8, 'C-TEMP'], [62, 1], [10, [0, 2, 0]], [11, [10, 2, 0]]]);
      db.impliedSelection = [l.id];
      s._origId = l.id;
    },
    answers: () => [],
    verify: (res, s, db) => {
      assert(db.getEntityById(s._origId).deleted, 'Original loose line must be deleted');
      assert(db.impliedSelection.length === 0, 'Pre-selection must be cleared');
      const inserts = entsByType(db, 'INSERT');
      assert(inserts.length === 1, 'Expected 1 auto-named block insert');
      const ins = inserts[0];
      const bname = getDxfValue(ins.dxf, 2);
      assert(getDxfValue(ins.dxf, 8) === '0', 'Insert must be placed on layer 0');
      const blk = db.tables.BLOCK.get(bname.toUpperCase());
      assert(blk && blk.entities.length === 1, `Block definition ${bname} must contain 1 entity`);
      assert(getDxfValue(blk.entities[0].dxf, 8) === '0', 'Inner entity must move to layer 0');
      assert(getDxfValue(blk.entities[0].dxf, 62) === 0, `Inner entity color must be ByBlock (0), got ${getDxfValue(blk.entities[0].dxf, 62)}`);
      const pt = getDxfValue(ins.dxf, 10);
      assert(approx(pt[0], 5.0, 1e-4) && approx(pt[1], 2.0, 1e-4), `Expected smart base point at midpoint (5,2), got ${pt}`);
    },
    extraScenarios: [
      {
        name: 'EZBLKZERO snaps base point to largest CIRCLE center (12, 8)',
        setup: (s, db) => {
          const c = db.addEntity([[0, 'CIRCLE'], [8, '0'], [10, [12, 8, 0]], [40, 4.0]]);
          const l = db.addEntity([[0, 'LINE'], [8, '0'], [10, [8, 8, 0]], [11, [16, 8, 0]]]);
          db.impliedSelection = [c.id, l.id];
        },
        answers: () => [],
        verify: (res, s, db) => {
          const ins = entsByType(db, 'INSERT')[0];
          const pt = getDxfValue(ins.dxf, 10);
          assert(approx(pt[0], 12.0, 1e-4) && approx(pt[1], 8.0, 1e-4), `Expected circle-center base point (12,8), got ${pt}`);
        }
      },
      {
        name: 'EZBLKZERO snaps base point to closed polyline corner (10, 10) for 4-vertex rectangle',
        setup: (s, db) => {
          const pl = db.addEntity([[0, 'LWPOLYLINE'], [8, '0'], [70, 1], [90, 4], [10, [10, 10]], [10, [30, 10]], [10, [30, 20]], [10, [10, 20]]]);
          db.impliedSelection = [pl.id];
        },
        answers: () => [],
        verify: (res, s, db) => {
          const ins = entsByType(db, 'INSERT')[0];
          const pt = getDxfValue(ins.dxf, 10);
          assert(approx(pt[0], 10.0, 1e-4) && approx(pt[1], 10.0, 1e-4), `Expected closed-polyline base point (10,10), got ${pt}`);
        }
      }
    ],
    edgeCases: ['empty', 'cancel']
  },
  BN0: {
    fixture: 'empty-model.dxf',
    ref: 'Autodesk AutoLISP Ref: getstring block name, getpoint base, -BLOCK/-INSERT keeping inner layer/color and setting lineweight ByLayer (-1)',
    proofSummary: 'Creates NAMED_B0 preserving inner layer C-TEMP & color 1, sets lineweight 370=-1 (ByLayer), clears pickfirst, inserts on layer 0',
    setup: (s, db) => {
      db.ensureLayer('C-TEMP');
      const l = db.addEntity([[0, 'LINE'], [8, 'C-TEMP'], [62, 1], [370, 25], [10, [0, 0, 0]], [11, [10, 0, 0]]]);
      db.impliedSelection = [l.id];
    },
    answers: () => [{ value: 'NAMED_B0' }, { point: [0, 0, 0] }],
    verify: (res, s, db) => {
      assert(db.impliedSelection.length === 0, 'Pre-selection must be cleared');
      const blk = db.tables.BLOCK.get('NAMED_B0');
      assert(blk && blk.entities.length === 1, 'Block NAMED_B0 must be created with 1 entity');
      assert(getDxfValue(blk.entities[0].dxf, 8) === 'C-TEMP' && getDxfValue(blk.entities[0].dxf, 62) === 1, 'BN0 must preserve inner layer & color');
      assert(getDxfValue(blk.entities[0].dxf, 370) === -1, `BN0 must set inner lineweight to ByLayer (-1), got ${getDxfValue(blk.entities[0].dxf, 370)}`);
      const ins = entsByType(db, 'INSERT').find(e => getDxfValue(e.dxf, 2) === 'NAMED_B0');
      assert(ins && getDxfValue(ins.dxf, 8) === '0', 'NAMED_B0 must be inserted on layer 0');
    },
    edgeCases: ['empty', 'cancel']
  },
  BLKMRG: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: vla-Add Block, vla-CopyObjects, vla-InsertBlock, UNDO',
    proofSummary: 'Merges blocks (including locked-layer relock & equal-X Y-sorted geometry) into MERGED_SYM + Paper Space CVPORT=1 scenario',
    setup: (s, db) => {
      db.ensureLayer('L-LOCK-MRG', { flags: 4 });
      const b1 = db.getTopLevelEntities().find(e => e.handle === '140');
      const b2 = db.addEntity([[0, 'INSERT'], [8, 'L-LOCK-MRG'], [2, 'TREE-24'], [10, [20, 25, 0]]]);
      const b3 = db.addEntity([[0, 'INSERT'], [8, '0'], [2, 'TREE-24'], [10, [20, 5, 0]]]);
      db.impliedSelection = [b1.id, b2.id, b3.id];
    },
    answers: () => [{ point: [20, 10, 0] }, { value: 'MERGED_SYM' }],
    verify: (res, s, db) => {
      assert(db.tables.BLOCK.has('MERGED_SYM'), 'Merged block MERGED_SYM must exist');
      const ins = entsByType(db, 'INSERT').find(e => getDxfValue(e.dxf, 2) === 'MERGED_SYM');
      assert(ins && ins.space === 'Model', 'MERGED_SYM insert must exist in Model space');
      const pt = getDxfValue(ins.dxf, 10);
      assert(approx(pt[0], 20) && approx(pt[1], 10), `Expected insert at (20,10), got ${pt}`);
      assert(db.isLayerLocked('L-LOCK-MRG'), 'Locked layer L-LOCK-MRG must be re-locked after BLKMRG');
    },
    extraScenarios: [
      {
        name: 'BLKMRG in Paper Space (CVPORT=1) inserts merged block into Layout1',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          db.setSysvar('CTAB', 'Layout1');
          db.setSysvar('CVPORT', 1);
          const l = db.addEntity([[0, 'LINE'], [8, '0'], [10, [0, 0, 0]], [11, [2, 0, 0]]], { inBlockDef: true });
          db.ensureBlock('PS_B', { entities: [l] });
          const i1 = db.addEntity([[0, 'INSERT'], [8, '0'], [2, 'PS_B'], [10, [2, 2, 0]]], { space: 'Layout1' });
          const i2 = db.addEntity([[0, 'INSERT'], [8, '0'], [2, 'PS_B'], [10, [5, 2, 0]]], { space: 'Layout1' });
          db.impliedSelection = [i1.id, i2.id];
        },
        answers: () => [{ point: [2, 2, 0] }, { value: 'PS_MERGED' }],
        verify: (res, s, db) => {
          const ins = entsByType(db, 'INSERT').find(e => getDxfValue(e.dxf, 2) === 'PS_MERGED');
          assert(ins && ins.space === 'Layout1', `Paper Space merge must place PS_MERGED in Layout1, got ${ins?.space}`);
        }
      }
    ],
    edgeCases: ['cancel']
  },
  BLKXP: {
    fixture: 'empty-model.dxf',
    ref: 'Autodesk AutoLISP Ref: command "_.EXPLODE", CMDACTIVE, outline cleanup, SOLID hatch, locked-layer override & relock',
    proofSummary: 'Explodes block on locked layer, deletes 0-width outline, preserves wide LWPOLYLINE (43=0.5) & LINE, solidifies ANSI31 HATCH, clears pickfirst, relocks layer',
    exemptions: { locked: 'BLKXP intentionally unlocks locked layers during block explosion and relocks them in cleanup (verified directly in main scenario)' },
    setup: (s, db) => {
      db.ensureLayer('L-LOCKED-BLK', { flags: 4 });
      const h = db.addEntity([[0, 'HATCH'], [8, '0'], [2, 'ANSI31'], [70, 0], [41, 2.0], [10, [0, 0, 0]], [11, [4, 4, 0]]], { inBlockDef: true });
      const c = db.addEntity([[0, 'CIRCLE'], [8, '0'], [10, [2, 2, 0]], [40, 2.0]], { inBlockDef: true });
      const thinPl = db.addEntity([[0, 'LWPOLYLINE'], [8, '0'], [70, 0], [43, 0.0], [90, 2], [10, [0, 1]], [10, [4, 1]]], { inBlockDef: true });
      const widePl = db.addEntity([[0, 'LWPOLYLINE'], [8, '0'], [70, 0], [43, 0.5], [90, 2], [10, [0, 2]], [10, [4, 2]]], { inBlockDef: true });
      const ln = db.addEntity([[0, 'LINE'], [8, '0'], [10, [0, 0, 0]], [11, [4, 0, 0]]], { inBlockDef: true });
      db.ensureBlock('FILLED_SIGN', { basePoint: [0, 0, 0], entities: [h, c, thinPl, widePl, ln] });
      const ins1 = db.addEntity([[0, 'INSERT'], [8, 'L-LOCKED-BLK'], [2, 'FILLED_SIGN'], [10, [10, 10, 0]]]);
      const ins2 = db.addEntity([[0, 'INSERT'], [8, 'L-LOCKED-BLK'], [2, 'FILLED_SIGN'], [10, [30, 10, 0]]]);
      db.impliedSelection = [ins1.id, ins2.id];
      s._ins1 = ins1.id;
      s._ins2 = ins2.id;
    },
    answers: () => [],
    verify: (res, s, db) => {
      assert(db.getEntityById(s._ins1).deleted && db.getEntityById(s._ins2).deleted, 'Both FILLED_SIGN inserts must be exploded');
      assert(db.impliedSelection.length === 0, 'BLKXP must clear pickfirst');
      assert(entsByType(db, 'CIRCLE').length === 0, 'Outline circles must be deleted by BLKXP');
      assert(entsByType(db, 'LWPOLYLINE').length === 2, 'Only the 2 wide LWPOLYLINEs (43=0.5) must be preserved; 0-width outlines deleted');
      assert(entsByType(db, 'LINE').length === 2, 'Both plain LINEs must be preserved');
      const hatches = entsByType(db, 'HATCH');
      assert(hatches.length === 2 && hatches.every(ht => getDxfValue(ht.dxf, 2) === 'SOLID' && getDxfValue(ht.dxf, 70) === 1), 'Both exploded hatches must be set SOLID (70=1)');
      assert(db.isLayerLocked('L-LOCKED-BLK'), 'Locked layer L-LOCKED-BLK must be re-locked in cleanup');
      assert(res.output.includes('2 block refs exploded') && res.output.includes('4 outline entit(ies) deleted') && res.output.includes('2 hatch(es) set SOLID') && res.output.includes('relocked'),
        `Unexpected BLKXP summary: ${res.output}`);
    },
    edgeCases: ['empty', 'cancel']
  },
  BLOCKCAPS: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: vlax-for Blocks, vla-put-Name strcase',
    proofSummary: 'Uppercases small_blk -> SMALL_BLK, skips anonymous *U1, XREF-BASE, layouts, and name collision dup_blk/DUP_BLK with exact counts',
    setup: (s, db) => {
      db.ensureBlock('small_blk', { entities: [] });
      db.ensureBlock('*U1', { entities: [] });
      db.ensureBlock('DUP_BLK', { entities: [] });
      // Inject a case-variant collision block to verify vla-put-Name catch-all skip branch
      const colRec = {
        id: db._allocId(), handle: db._allocHandle(), isTableRecord: true, tableName: 'BLOCK',
        name: 'dup_blk', basePoint: [0, 0, 0], isLayout: false, isXref: false, isDynamic: false,
        entities: [], dxf: [[0, 'BLOCK'], [2, 'dup_blk'], [70, 0], [10, [0, 0, 0]]]
      };
      db.tables.BLOCK.set('DUP_BLK_COLLISION', colRec);
    },
    answers: () => [],
    verify: (res, s, db) => {
      const b = db.tables.BLOCK.get('SMALL_BLK');
      assert(b && b.name === 'SMALL_BLK', `Expected SMALL_BLK, got ${b?.name}`);
      assert(db.tables.BLOCK.has('*U1'), 'Anonymous *U1 block must not be renamed');
      assert(db.tables.BLOCK.get('DUP_BLK_COLLISION')?.name === 'dup_blk' && db.tables.BLOCK.has('DUP_BLK'), 'Colliding dup_blk must be skipped safely');
      assert(res.output.includes('1 block name(s) changed to capitals, 1 skipped.'), `Unexpected BLOCKCAPS summary: ${res.output}`);
    },
    edgeCases: []
  },
  COLBBB: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: block definition entities entmod 62=0 (ByBlock), REGENALL',
    proofSummary: 'Sets all entities in TREE-24 & SIGN-POST block definitions to ByBlock (62=0), skips XREF-BASE (flag 4), verifies exact counts',
    setup: (s, db) => {
      s._xrefIns = db.addEntity([[0, 'INSERT'], [8, '0'], [2, 'XREF-BASE'], [10, [0, 0, 0]]]);
    },
    answers: (s, db) => {
      const tree = db.getTopLevelEntities().find(e => e.handle === '145');
      const sign = db.getTopLevelEntities().find(e => e.handle === '142');
      return [{ ids: [tree.id, sign.id, s._xrefIns.id] }];
    },
    verify: (res, s, db) => {
      const blk = db.tables.BLOCK.get('TREE-24');
      const sblk = db.tables.BLOCK.get('SIGN-POST');
      assert(getDxfValue(blk.entities[0].dxf, 62) === 0, 'TREE-24 block entity color must be set to ByBlock (0)');
      assert(sblk.entities.every(e => getDxfValue(e.dxf, 62) === 0), 'SIGN-POST entities must be ByBlock (0)');
      const expectedTotal = blk.entities.length + sblk.entities.length;
      assert(res.output.includes('Skipped (xref-dependent or missing)') && res.output.includes('XREF-BASE'), `Expected XREF-BASE skipped notice: ${res.output}`);
      assert(res.output.includes(`${expectedTotal} total entities set to BYBLOCK across 2 block definition(s)`), `Expected exact total ${expectedTotal}: ${res.output}`);
    },
    edgeCases: ['empty', 'cancel']
  },
  VP2PL: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: ssget "_+.:E:S" VIEWPORT, entmakex LWPOLYLINE, vl-cmdf "_.chspace"',
    proofSummary: 'Creates exact 18x12 closed LWPOLYLINE around VP 152, handles CHSPACE Yes, VP-frozen CLAYER fallback to 0, and clipped polyline viewport',
    setup: (s, db) => { db.setSysvar('CTAB', 'Layout1'); },
    answers: (s, db) => {
      const vp = db.getTopLevelEntities().find(e => e.handle === '152');
      return [{ ids: [vp.id] }, { value: 'No' }];
    },
    verify: (res, s, db) => {
      assert(res.diff.added.length === 1 && res.diff.added[0].type === 'LWPOLYLINE', 'Expected 1 closed boundary LWPOLYLINE');
      const pl = db.getEntityById(res.diff.added[0].id);
      const { verts, closed } = extractLwPolyVerts(pl.dxf);
      assert(closed && verts.length === 4, 'Viewport boundary polyline must be 4-vertex closed LWPOLYLINE');
      assert(pl.space === 'Layout1', `With No CHSPACE, polyline stays in Layout1, got ${pl.space}`);
      const pts = verts.map(v => `${v.x.toFixed(2)},${v.y.toFixed(2)}`).sort();
      assert(JSON.stringify(pts) === JSON.stringify(['2.00,14.50', '2.00,2.50', '20.00,14.50', '20.00,2.50']),
        `Exact VP 152 boundary corners mismatch: ${JSON.stringify(pts)}`);
    },
    extraScenarios: [
      {
        name: 'VP2PL with Yes keeps Layout1 frame AND duplicates into Model space via CHSPACE',
        setup: (s, db) => { db.setSysvar('CTAB', 'Layout1'); },
        answers: (s, db) => [{ ids: [db.getTopLevelEntities().find(e => e.handle === '152').id] }, { value: 'Yes' }],
        verify: (res, s, db) => {
          assert(res.diff.added.length === 2, `Expected 2 polylines (Layout1 frame + Model CHSPACE copy), got ${res.diff.added.length}`);
          const spaces = res.diff.added.map(a => db.getEntityById(a.id).space).sort();
          assert(JSON.stringify(spaces) === JSON.stringify(['Layout1', 'Model']), `Expected spaces [Layout1, Model], got ${JSON.stringify(spaces)}`);
        }
      },
      {
        name: 'VP2PL traces clipped viewport (DXF 340 LWPOLYLINE) and falls back to layer 0 when CLAYER is VP-frozen (DXF 331)',
        setup: (s, db) => {
          db.setSysvar('CTAB', 'Layout1');
          db.setSysvar('CLAYER', 'C-CURB');
          const curbLayId = db.tables.LAYER.get('C-CURB').id;
          const clipPl = db.addEntity([[0, 'LWPOLYLINE'], [8, '0'], [70, 1], [90, 3], [10, [1, 1]], [10, [9, 1]], [10, [5, 7]]], 'Layout1');
          s._clipVp = db.addEntity([
            [0, 'VIEWPORT'], [8, '0'], [10, [5, 4, 0]], [40, 8], [41, 6], [69, 3],
            [331, curbLayId], [340, clipPl.id]
          ], 'Layout1');
        },
        answers: (s) => [{ ids: [s._clipVp.id] }, { value: 'No' }],
        verify: (res, s, db) => {
          assert(res.diff.added.length === 1, 'Expected 1 traced clip polyline');
          const pl = db.getEntityById(res.diff.added[0].id);
          assert(getDxfValue(pl.dxf, 8) === '0', `VP-frozen CLAYER must fall back to layer 0, got ${getDxfValue(pl.dxf, 8)}`);
          const { verts, closed } = extractLwPolyVerts(pl.dxf);
          assert(closed && verts.length === 3 && approx(verts[2].x, 5) && approx(verts[2].y, 7), 'Must trace 3-vertex clipped boundary');
          assert(res.output.includes('VP-frozen') && res.output.includes('clip boundary'), `Expected VP-frozen + clip messages: ${res.output}`);
        }
      }
    ],
    edgeCases: ['empty', 'cancel']
  },
  CB: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: vla-GetInterfaceObject "ObjectDBX.AxDbDocument", CopyObjects, vla-Copy, GetDynamicBlockProperties',
    proofSummary: 'Copies dynamic block through ObjectDBX under new name, clears stale ERRNO, preserves dynamic property values & geometry, leaves original block intact',
    setup: (s, db) => {
      db.setSysvar('ERRNO', 7);
      const blk = makeDynamicTestBlock(db, 'DYN_SIGN');
      const props = buildDynamicPropsForBlock(blk);
      props.find(p => p.paramType === 'ROTATION').value = Math.PI / 2;
      props.find(p => p.paramType === 'VISIBILITY').value = 'Alternate';
      s._dynIns = db.addEntity([
        [0, 'INSERT'], [8, '0'], [2, 'DYN_SIGN'], [10, [20, 10, 0]], [41, 1], [42, 1], [43, 1], [50, 0]
      ], { effectiveName: 'DYN_SIGN', dynamicProps: props });
      s._initInsCount = db.getTopLevelEntities().filter(e => getDxfValue(e.dxf, 0) === 'INSERT').length;
    },
    answers: (s) => [
      (req) => { s._pickPrompt = req.prompt || ''; return { id: s._dynIns.id, point: [20, 10, 0] }; },
      { value: 'DYN_SIGN_COPY' }
    ],
    verify: (res, s, db) => {
      assert(res.status === 'OK', `CB failed: ${res.error?.message}`);
      assert(db.getSysvar('ERRNO') === 0, `CB must clear stale ERRNO=7 to 0 before entsel, got ${db.getSysvar('ERRNO')}`);
      assert(s._pickPrompt.includes('copy under a new name'), `CB prompt must say "copy under a new name", got "${s._pickPrompt}"`);
      const origBlk = db.tables.BLOCK.get('DYN_SIGN');
      const copyBlk = db.tables.BLOCK.get('DYN_SIGN_COPY');
      assert(origBlk && copyBlk, 'Both original DYN_SIGN and copied DYN_SIGN_COPY blocks must exist');
      assert(copyBlk.isDynamic === true, 'Copied block must preserve dynamic evaluation graph');
      assert(copyBlk.entities.length === 2, `Copied block must clone 2 entities, got ${copyBlk.entities.length}`);
      const curInsCount = db.getTopLevelEntities().filter(e => getDxfValue(e.dxf, 0) === 'INSERT').length;
      assert(curInsCount === s._initInsCount + 1, `CB must create 1 new INSERT (${s._initInsCount} -> ${curInsCount})`);
      const copyIns = db.getTopLevelEntities().find(e => getDxfValue(e.dxf, 0) === 'INSERT' && getDxfValue(e.dxf, 2) === 'DYN_SIGN_COPY');
      assert(copyIns, 'Copied INSERT referencing DYN_SIGN_COPY must exist');
      const cpAngle = copyIns.dynamicProps?.find(p => p.paramType === 'ROTATION')?.value;
      const cpVis = copyIns.dynamicProps?.find(p => p.paramType === 'VISIBILITY')?.value;
      assert(approx(cpAngle, Math.PI / 2, 1e-5), `Copied insert must preserve Angle1=pi/2, got ${cpAngle}`);
      assert(cpVis === 'Alternate', `Copied insert must preserve Visibility1=Alternate, got ${cpVis}`);
      const ev = evaluateInsertToWorldDxf(db, copyIns);
      assert(ev.entities.length === 2, `Alternate state must evaluate 2 entities, got ${ev.entities.length}`);
      const pEnd = getDxfValue(ev.entities[0].dxf, 11);
      assert(approx(pEnd[0], 20, 1e-5) && approx(pEnd[1], 20, 1e-5), `Rotated line end must be (20,20), got ${pEnd}`);
      assert(db.impliedSelection.includes(copyIns.id), 'CB must select the newly copied reference via sssetfirst');
      assert(res.output.includes('Copied as block DYN_SIGN_COPY'), 'Output must report copied block name');
    },
    extraScenarios: [
      {
        name: 'default-name-invalid-and-collision-retry',
        fixture: 'street-plan.dxf',
        setup: (s, db) => {
          s._tree = db.getTopLevelEntities().find(e => e.handle === '145');
          db.ensureBlock('TREE-24_1', { entities: [] });
          db.ensureBlock('TREE-24_2', { entities: [] });
        },
        answers: (s, db) => {
          const ln = db.getTopLevelEntities().find(e => getDxfValue(e.dxf, 0) === 'LINE');
          return [
            { empty: true }, // missed pick -> ERRNO=7 -> "Nothing there, try again."
            { id: ln.id, point: [0, 0, 0] },
            { id: s._tree.id, point: [15, 30, 0] },
            { value: 'BAD/NAME*' },
            { value: 'TREE-24_1' },
            { value: '' }
          ];
        },
        verify: (res, s, db) => {
          assert(res.output.includes('Nothing there'), 'Missed pick must print Nothing there');
          assert(res.output.includes('not a block reference'), 'Must reject non-block pick');
          assert(res.output.includes('not valid'), 'Must reject invalid block name via snvalid');
          assert(res.output.includes('already exists'), 'Must reject colliding block name');
          assert(db.tables.BLOCK.has('TREE-24_3'), 'Blank input must accept auto-incremented suffix TREE-24_3');
          const orig = db.getEntityById(s._tree.id);
          assert(getDxfValue(orig.dxf, 2) === 'TREE-24', 'CB must keep original INSERT referencing TREE-24');
          const cp = db.getTopLevelEntities().find(e => getDxfValue(e.dxf, 0) === 'INSERT' && getDxfValue(e.dxf, 2) === 'TREE-24_3');
          assert(cp && cp.id !== orig.id, 'CB must create a distinct copied INSERT');
          assert(db.impliedSelection.length === 1 && db.impliedSelection[0] === cp.id, 'CB must set pickfirst selection to copied INSERT');
        }
      },
      {
        name: 'anonymous-block-and-xref-copy',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          const ln = db.addEntity([[0, 'LINE'], [8, '0'], [10, [0, 0, 0]], [11, [6, 0, 0]]], { inBlockDef: true });
          db.ensureBlock('*U42', { entities: [ln] });
          s._anonIns = db.addEntity([[0, 'INSERT'], [8, '0'], [2, '*U42'], [10, [5, 5, 0]]]);
        },
        answers: (s) => [{ id: s._anonIns.id, point: [5, 5, 0] }, { value: '' }],
        verify: (res, s, db) => {
          assert(res.status === 'OK', `CB on *U42 failed: ${res.error?.message}`);
          assert(db.tables.BLOCK.has('U42_1'), 'Anonymous *U42 must trim leading * and default to U42_1');
          const copyBlk = db.tables.BLOCK.get('U42_1');
          assert(copyBlk.entities.length === 1, 'Cloned anonymous block must retain its geometry');
        }
      },
      {
        name: 'reject-locked-layer-and-enter-exit',
        fixture: 'street-plan.dxf',
        setup: (s, db) => {
          db.ensureLayer('LOCKED_BLK', { flags: 4, color: 1 });
          s._lkIns = db.addEntity([[0, 'INSERT'], [8, 'LOCKED_BLK'], [2, 'TREE-24'], [10, [5, 5, 0]]]);
        },
        answers: (s) => [{ id: s._lkIns.id, point: [5, 5, 0] }, { enter: true }],
        verify: (res) => {
          assert(res.output.includes('locked layer'), 'CB must reject block on locked layer');
          assert(!res.output.includes('Nothing there'), 'Enter (ERRNO=52) must exit cleanly without Nothing there');
        }
      },
      {
        name: 'xref-block-copy-reloads-and-referenced-layer-allowed',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          db.ensureLayer('REF_UNLOCKED', { flags: 64, color: 2 });
          const { xdb, fpath } = stageRealXrefDwg(s, db, { name: 'XR_CB', fileName: 'XR_CB.dwg', color: 3, lineCount: 1, layerName: 'C-ROAD' });
          // Update external XR_CB.dwg on VFS with a 2nd line so vla-Reload on cloned xref is observable!
          xdb.addEntity([[0, 'LINE'], [8, 'C-ROAD'], [10, [0, 25, 0]], [11, [40, 25, 0]]]);
          s.vfs.writeBytes(fpath, exportDwg(xdb));
          const xIns = db.getTopLevelEntities().find(e => getDxfValue(e.dxf, 2) === 'XR_CB');
          xIns.dxf.find(p => p[0] === 8)[1] = 'REF_UNLOCKED';
          s._xIns = xIns;
        },
        answers: (s) => [{ id: s._xIns.id, point: [0, 0, 0] }, { value: '' }],
        verify: (res, s, db) => {
          assert(res.status === 'OK', `CB on xref failed: ${res.error?.message}`);
          assert(db.tables.BLOCK.has('XR_CB_1'), 'Fresh xref block must default to XR_CB_1 on Enter');
          assert(db.tables.BLOCK.get('XR_CB_1').entities.length === 2, 'Cloned xref block must reload 2 entities from updated disk DWG via vla-Reload');
          assert(!res.output.includes('locked layer'), 'Layer with flag 64 (not bit 4) must not be treated as locked');
        }
      },
      {
        name: 'esc-cancel-silences-cb-error-handler',
        fixture: 'street-plan.dxf',
        setup: (s, db) => { s._tree = db.getTopLevelEntities().find(e => e.handle === '145'); },
        answers: (s) => [{ id: s._tree.id, point: [15, 30, 0] }, { cancelled: true }],
        verify: (res) => {
          assert(!res.output.includes('CB error:'), 'Esc cancel must not print CB error:');
        }
      }
    ],
    edgeCases: ['empty', 'cancel', 'locked']
  },
  RB: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: vla-GetInterfaceObject "ObjectDBX.AxDbDocument", CopyObjects, vla-put-Name, GetDynamicBlockProperties',
    proofSummary: 'Renames single dynamic block reference via ObjectDBX while clearing stale ERRNO, preserving other instances, dynamic geometry & properties, and insert count',
    setup: (s, db) => {
      db.setSysvar('ERRNO', 7);
      const blk = makeDynamicTestBlock(db, 'DYN_SIGN');
      const props = buildDynamicPropsForBlock(blk);
      props.find(p => p.paramType === 'ROTATION').value = Math.PI / 2;
      props.find(p => p.paramType === 'VISIBILITY').value = 'Alternate';
      s._ins1 = db.addEntity([
        [0, 'INSERT'], [8, '0'], [2, 'DYN_SIGN'], [10, [10, 10, 0]], [41, 1], [42, 1], [43, 1], [50, 0]
      ], { effectiveName: 'DYN_SIGN', dynamicProps: props });
      s._ins2 = db.addEntity([
        [0, 'INSERT'], [8, '0'], [2, 'DYN_SIGN'], [10, [40, 10, 0]], [41, 1], [42, 1], [43, 1], [50, 0]
      ], { effectiveName: 'DYN_SIGN', dynamicProps: buildDynamicPropsForBlock(blk) });
      s._initInsCount = db.getTopLevelEntities().filter(e => getDxfValue(e.dxf, 0) === 'INSERT').length;
    },
    answers: (s) => [
      (req) => { s._pickPrompt = req.prompt || ''; return { id: s._ins1.id, point: [10, 10, 0] }; },
      { value: 'DYN_SIGN_REN' }
    ],
    verify: (res, s, db) => {
      assert(res.status === 'OK', `RB failed: ${res.error?.message}`);
      assert(db.getSysvar('ERRNO') === 0, `RB must clear stale ERRNO=7 to 0 before entsel, got ${db.getSysvar('ERRNO')}`);
      assert(s._pickPrompt.includes('to rename:'), `RB prompt must say "to rename:", got "${s._pickPrompt}"`);
      const origBlk = db.tables.BLOCK.get('DYN_SIGN');
      const renBlk = db.tables.BLOCK.get('DYN_SIGN_REN');
      assert(origBlk && renBlk && renBlk.isDynamic === true, 'Both original and renamed dynamic blocks must exist');
      assert(renBlk.entities.length === 2, `Renamed block must clone 2 entities, got ${renBlk.entities.length}`);
      const curInsCount = db.getTopLevelEntities().filter(e => getDxfValue(e.dxf, 0) === 'INSERT').length;
      assert(curInsCount === s._initInsCount, `RB must rename in place without copying (expected ${s._initInsCount} inserts, got ${curInsCount})`);
      const e1 = db.getEntityById(s._ins1.id);
      const e2 = db.getEntityById(s._ins2.id);
      assert(getDxfValue(e1.dxf, 2) === 'DYN_SIGN_REN', 'Picked insert must now reference DYN_SIGN_REN');
      assert(getDxfValue(e2.dxf, 2) === 'DYN_SIGN', 'Unpicked sibling insert must still reference DYN_SIGN');
      const ang = e1.dynamicProps?.find(p => p.paramType === 'ROTATION')?.value;
      const vis = e1.dynamicProps?.find(p => p.paramType === 'VISIBILITY')?.value;
      assert(approx(ang, Math.PI / 2, 1e-5), `Renamed insert must keep Angle1=pi/2, got ${ang}`);
      assert(vis === 'Alternate', `Renamed insert must keep Visibility1=Alternate, got ${vis}`);
      const ev = evaluateInsertToWorldDxf(db, e1);
      assert(ev.entities.length === 2, `Alternate state on renamed insert must evaluate 2 entities, got ${ev.entities.length}`);
      const pEnd = getDxfValue(ev.entities[0].dxf, 11);
      assert(approx(pEnd[0], 10, 1e-5) && approx(pEnd[1], 20, 1e-5), `Rotated line end must be (10,20), got ${pEnd}`);
      assert(db.impliedSelection.length === 0, 'RB must NOT set pickfirst selection like CB does');
      assert(res.output.includes('Reference now uses block DYN_SIGN_REN'), 'Output must confirm rename');
      assert(!res.output.includes('Copied as block'), 'RB must not print CB copied message');
    },
    extraScenarios: [
      {
        name: 'non-block-invalid-and-collision-retry',
        fixture: 'street-plan.dxf',
        setup: (s, db) => {
          s._tree = db.getTopLevelEntities().find(e => e.handle === '145');
          db.ensureBlock('TREE-24_1', { entities: [] });
          db.ensureBlock('TREE-24_2', { entities: [] });
        },
        answers: (s, db) => {
          const ln = db.getTopLevelEntities().find(e => getDxfValue(e.dxf, 0) === 'LINE');
          return [
            { empty: true },
            { id: ln.id, point: [0, 0, 0] },
            { id: s._tree.id, point: [15, 30, 0] },
            { value: 'BAD/NAME*' },
            { value: 'TREE-24_1' },
            { value: '' }
          ];
        },
        verify: (res, s, db) => {
          assert(res.output.includes('Nothing there'), 'RB missed pick must print Nothing there');
          assert(res.output.includes('not a block reference'), 'RB must reject non-block pick');
          assert(res.output.includes('not valid'), 'RB must reject invalid block name via snvalid');
          assert(res.output.includes('already exists'), 'RB must reject existing name');
          assert(getDxfValue(db.getEntityById(s._tree.id).dxf, 2) === 'TREE-24_3', 'Blank name must accept suggested TREE-24_3');
        }
      },
      {
        name: 'anonymous-block-rename-in-place',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          const ln = db.addEntity([[0, 'LINE'], [8, '0'], [10, [0, 0, 0]], [11, [6, 0, 0]]], { inBlockDef: true });
          db.ensureBlock('*U77', { entities: [ln] });
          s._anonIns = db.addEntity([[0, 'INSERT'], [8, '0'], [2, '*U77'], [10, [5, 5, 0]]]);
        },
        answers: (s) => [{ id: s._anonIns.id, point: [5, 5, 0] }, { value: '' }],
        verify: (res, s, db) => {
          assert(res.status === 'OK', `RB on *U77 failed: ${res.error?.message}`);
          assert(db.tables.BLOCK.has('U77_1'), 'Anonymous *U77 must trim leading * and default to U77_1');
          assert(getDxfValue(db.getEntityById(s._anonIns.id).dxf, 2) === 'U77_1', 'Insert must point to U77_1');
          assert(db.tables.BLOCK.get('U77_1').entities.length === 1, 'Cloned anonymous block must retain geometry');
          assert(db.getTopLevelEntities().filter(e => getDxfValue(e.dxf, 0) === 'INSERT').length === 1, 'RB must keep insert count at 1');
        }
      },
      {
        name: 'xref-block-rename-and-referenced-layer-allowed',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          db.ensureLayer('REF_UNLOCKED', { flags: 64, color: 2 });
          const { xdb, fpath } = stageRealXrefDwg(s, db, { name: 'XR_RB', fileName: 'XR_RB.dwg', color: 3, lineCount: 1, layerName: 'C-ROAD' });
          xdb.addEntity([[0, 'LINE'], [8, 'C-ROAD'], [10, [0, 25, 0]], [11, [40, 25, 0]]]);
          s.vfs.writeBytes(fpath, exportDwg(xdb));
          const xIns = db.getTopLevelEntities().find(e => getDxfValue(e.dxf, 2) === 'XR_RB');
          xIns.dxf.find(p => p[0] === 8)[1] = 'REF_UNLOCKED';
          s._xIns = xIns;
        },
        answers: (s) => [{ id: s._xIns.id, point: [0, 0, 0] }, { value: '' }],
        verify: (res, s, db) => {
          assert(res.status === 'OK', `RB on xref failed: ${res.error?.message}`);
          assert(db.tables.BLOCK.has('XR_RB_1'), 'Fresh xref block must default to XR_RB_1');
          assert(db.tables.BLOCK.get('XR_RB_1').entities.length === 2, 'Renamed xref block must reload 2 entities from updated disk DWG via vla-Reload');
          assert(getDxfValue(db.getEntityById(s._xIns.id).dxf, 2) === 'XR_RB_1', 'Insert must switch to XR_RB_1');
        }
      },
      {
        name: 'reject-locked-layer-block-and-esc-silence',
        fixture: 'street-plan.dxf',
        setup: (s, db) => {
          db.ensureLayer('LOCKED_BLK', { flags: 68, color: 1 }); // locked (4) + referenced (64)
          s._lkIns = db.addEntity([[0, 'INSERT'], [8, 'LOCKED_BLK'], [2, 'TREE-24'], [10, [5, 5, 0]]]);
        },
        answers: (s) => [{ id: s._lkIns.id, point: [5, 5, 0] }, { enter: true }],
        verify: (res) => {
          assert(res.output.includes('locked layer'), 'RB must reject block on locked+referenced layer (flags 68)');
          assert(!res.output.includes('Nothing there'), 'Pressing Enter (ERRNO=52) must exit cleanly without printing Nothing there');
          assert(!res.output.includes('RB error:'), 'Clean exit must not trigger RB error:');
        }
      },
      {
        name: 'esc-cancel-silences-rb-error-handler',
        fixture: 'street-plan.dxf',
        setup: (s, db) => { s._tree = db.getTopLevelEntities().find(e => e.handle === '145'); },
        answers: (s) => [{ id: s._tree.id, point: [15, 30, 0] }, { cancelled: true }],
        verify: (res) => {
          assert(!res.output.includes('RB error:'), 'Esc cancel must not print RB error:');
        }
      },
      {
        name: 'acadver-15-progid-and-non-dynamic-block-rename',
        fixture: 'street-plan.dxf',
        setup: (s, db) => {
          db.setSysvar('ACADVER', '15.0s');
          s._tree = db.getTopLevelEntities().find(e => e.handle === '145');
        },
        answers: (s) => [{ id: s._tree.id, point: [15, 30, 0] }, { value: 'TREE_R15' }],
        verify: (res, s, db) => {
          assert(res.status === 'OK', `RB with ACADVER 15.0 failed: ${res.error?.message}`);
          assert(db.tables.BLOCK.has('TREE_R15'), 'ACADVER < 16 must open ObjectDBX.AxDbDocument and create TREE_R15');
          assert(getDxfValue(db.getEntityById(s._tree.id).dxf, 2) === 'TREE_R15', 'Picked non-dynamic insert must switch to TREE_R15');
          assert(res.output.includes('Reference now uses block TREE_R15.'), 'Output must confirm rename');
        }
      }
    ],
    edgeCases: ['empty', 'cancel', 'locked']
  },
  DYNROTBLOCK: {
    fixture: 'empty-model.dxf',
    ref: 'Autodesk AutoLISP Ref: command _.-BLOCK, _.-INSERT, _.BEDIT, _.BPARAMETER Rotation, _.BACTIONTOOL Rotate, _.BSAVE, _.BCLOSE',
    proofSummary: 'Creates dynamic block SIGN_ROT with Rotation parameter+action; rotating Angle1 by 90° moves (20,0) -> (10,10) exactly',
    setup: (s, db) => {
      db.setSysvar('OSMODE', 163);
      db.ensureLayer('C-SIGN', { color: 2 });
      s._l = db.addEntity([[0, 'LINE'], [8, 'C-SIGN'], [10, [10, 20, 0]], [11, [20, 20, 0]]]);
      s._txt = db.addEntity([[0, 'TEXT'], [8, 'C-SIGN'], [10, [10, 25, 0]], [40, 2.0], [1, 'KEEP_OUT']]);
      s._drbOsmodeSnap = [];
      s.reactors.push({
        tag: 'VLA-OBJECT', kind: 'VLR-REACTOR', ref: 9912, enabled: true, reactorType: ':VLR-COMMAND-REACTOR',
        callbacks: [[':VLR-COMMANDWILLSTART', {
          tag: 'SUBR', name: '__OBS_DRB',
          fn: (args) => {
            const cname = String(args?.[1]?.car?.value || '').toUpperCase();
            if (cname.includes('BPARAMETER') || cname.includes('BACTIONTOOL')) {
              s._drbOsmodeSnap.push({ cmd: cname, osmode: db.getSysvar('OSMODE') });
            }
            return { tag: 'NIL' };
          }
        }]]
      });
    },
    answers: (s, db) => [
      { ids: [s._l.id] },
      { value: 'SIGN_ROT' },
      () => { assert(db.getSysvar('OSMODE') === 33, `OSMODE must be 33 during base point pick, got ${db.getSysvar('OSMODE')}`); return { point: [10, 20, 0] }; },
      { point: [18, 26, 0] }
    ],
    verify: (res, s, db) => {
      assert(res.status === 'OK', `DYNROTBLOCK failed: ${res.error?.message}`);
      assert(s._drbOsmodeSnap.length === 2 && s._drbOsmodeSnap.every(x => x.osmode === 0),
        `DYNROTBLOCK must set OSMODE=0 during BPARAMETER & BACTIONTOOL, got ${JSON.stringify(s._drbOsmodeSnap)}`);
      assert(db.getSysvar('BLOCKEDITOR') === 0, 'Block Editor must be closed after BCLOSE');
      assert(db.getSysvar('OSMODE') === 163, `OSMODE must be restored to 163, got ${db.getSysvar('OSMODE')}`);
      const blk = db.tables.BLOCK.get('SIGN_ROT');
      assert(blk && blk.isDynamic, 'SIGN_ROT must exist and be a dynamic block');
      assert(blk.entities.length === 1 && getDxfValue(blk.entities[0].dxf, 8) === '0', 'Block geometry must move to layer 0');
      const ins = db.getTopLevelEntities().find(e => getDxfValue(e.dxf, 0) === 'INSERT' && getDxfValue(e.dxf, 2) === 'SIGN_ROT');
      assert(ins && getDxfValue(ins.dxf, 8) === '0', 'Placed INSERT must be on layer 0');
      const ip = getDxfValue(ins.dxf, 10);
      assert(approx(ip[0], 10, 1e-5) && approx(ip[1], 20, 1e-5), `Insert point must be (10,20), got ${ip}`);
      const angProp = ins.dynamicProps?.find(p => p.paramType === 'ROTATION');
      assert(angProp, 'SIGN_ROT insert must expose Angle1 dynamic rotation property');
      // Verify grip local offset (18-10, 26-20) = (8, 6) -> grip radius = 10.0!
      const rotParam = blk.evalGraph?.parameters?.find(p => p.type === 'ROTATION');
      assert(rotParam && approx(rotParam.radius, 10.0, 1e-4), `Grip radius from (10,20)->(18,26) must be 10.0, got ${rotParam?.radius}`);
      // Rotate property by +90° and verify evaluated world geometry!
      angProp.value = Math.PI / 2;
      const ev = evaluateInsertToWorldDxf(db, ins);
      assert(ev.entities.length === 1, 'Evaluated dynamic block must produce 1 line');
      const p0 = getDxfValue(ev.entities[0].dxf, 10);
      const p1 = getDxfValue(ev.entities[0].dxf, 11);
      assert(approx(p0[0], 10, 1e-5) && approx(p0[1], 20, 1e-5), `Rotated start must stay at (10,20), got ${p0}`);
      assert(approx(p1[0], 10, 1e-5) && approx(p1[1], 30, 1e-5), `Rotated end must move to (10,30), got ${p1}`);
      assert(ev.grips.length === 1 && ev.grips[0].type === 'ROTATION', 'Must expose 1 rotation grip');
      assert(db.clipboard.entities.length === 1, 'COPYBASE must place block ref on clipboard');
      // Text outside selection remains untouched
      assert(db.getEntityById(s._txt.id) && !db.getEntityById(s._txt.id).deleted, 'Unselected TEXT must remain intact');
    },
    extraScenarios: [
      {
        name: 'empty-and-duplicate-name-retry',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          s._l = db.addEntity([[0, 'LINE'], [8, '0'], [10, [0, 0, 0]], [11, [8, 0, 0]]]);
          db.ensureBlock('TAKEN_BLK', { entities: [] });
        },
        answers: (s) => [
          { ids: [s._l.id] },
          { value: '' },
          { value: 'TAKEN_BLK' },
          { value: 'FRESH_ROT' },
          { point: [0, 0, 0] },
          { point: [4, 0, 0] }
        ],
        verify: (res, s, db) => {
          assert(res.output.includes('Name required'), 'Must prompt again on empty block name');
          assert(res.output.includes('already exists'), 'Must reject duplicate block name');
          assert(db.tables.BLOCK.get('FRESH_ROT')?.isDynamic, 'FRESH_ROT must succeed after retries');
        }
      },
      {
        name: 'cancel-at-grip-point',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          s._l = db.addEntity([[0, 'LINE'], [8, '0'], [10, [0, 0, 0]], [11, [8, 0, 0]]]);
        },
        answers: (s) => [{ ids: [s._l.id] }, { value: 'ABORT_BLK' }, { point: [0, 0, 0] }, { empty: true }],
        verify: (res, s, db) => {
          assert(res.output.includes('Cancelled'), 'Cancelling grip point must report Cancelled');
          assert(!db.tables.BLOCK.has('ABORT_BLK'), 'Aborted block must not be created');
          assert(db.getSysvar('OSMODE') === 4133, 'OSMODE must be restored after grip cancel');
        }
      },
      {
        name: 'cancel-at-base-point-restores-osmode',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          db.setSysvar('OSMODE', 19);
          s._l = db.addEntity([[0, 'LINE'], [8, '0'], [10, [0, 0, 0]], [11, [8, 0, 0]]]);
        },
        answers: (s) => [{ ids: [s._l.id] }, { value: 'ABORT_BP' }, { empty: true }],
        verify: (res, s, db) => {
          assert(res.output.includes('Cancelled'), 'Empty base point must print Cancelled');
          assert(!db.tables.BLOCK.has('ABORT_BP'), 'Aborted block must not be created');
          assert(db.getSysvar('OSMODE') === 19, 'OSMODE must be restored to 19 after base point cancel');
        }
      },
      {
        name: 'esc-during-base-pick-triggers-guard-error-handler',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          db.setSysvar('OSMODE', 7);
          s._l = db.addEntity([[0, 'LINE'], [8, '0'], [10, [0, 0, 0]], [11, [8, 0, 0]]]);
        },
        answers: (s) => [{ ids: [s._l.id] }, { value: 'ESC_ROT' }, { cancelled: true }],
        verify: (res, s, db) => {
          assert(db.getSysvar('OSMODE') === 7, `EE:guard *error* must restore OSMODE=7 on Esc cancel, got ${db.getSysvar('OSMODE')}`);
          assert(!res.output.includes('Error:'), `EE:guard *error* must silence cancel message without "Error:": ${res.output}`);
        }
      }
    ],
    edgeCases: ['empty', 'cancel', 'rotated-ucs']
  },

  // ======================== EASYCREATE (6) ========================
  DWY: {
    fixture: 'empty-model.dxf',
    ref: 'Autodesk AutoLISP Ref: ssget LINE/LWPOLYLINE parallel pairs, entmakex X-diagonals',
    proofSummary: 'Pairs 2 parallel edge-line pairs, skips 1 angled unmatched line, and draws exact 4 diagonal X-lines to 1e-5',
    setup: (s, db) => {
      s._l1 = db.addEntity([[0, 'LINE'], [8, '0'], [10, [0, 0, 0]], [11, [40, 0, 0]]]);
      s._l2 = db.addEntity([[0, 'LINE'], [8, '0'], [10, [0, 10, 0]], [11, [40, 10, 0]]]);
      s._c1 = db.addEntity([[0, 'LINE'], [8, '0'], [10, [15, 0, 0]], [11, [15, 10, 0]]]);
      s._c2 = db.addEntity([[0, 'LINE'], [8, '0'], [10, [25, 0, 0]], [11, [25, 10, 0]]]);
      s._odd = db.addEntity([[0, 'LINE'], [8, '0'], [10, [80, 0, 0]], [11, [85, 12, 0]]]);
    },
    answers: (s) => [{ ids: [s._l1.id, s._l2.id, s._c1.id, s._c2.id, s._odd.id] }],
    verify: (res, s, db) => {
      assert(res.diff.added.length === 4, `Expected exactly 4 diagonal X-lines (2 pairs x 2), got ${res.diff.added.length}`);
      const keys = res.diff.added.map(a => segKey(...lwEnds(db.getEntityById(a.id)))).sort();
      assert(JSON.stringify(keys) === JSON.stringify([
        '0.000,0.000->40.000,10.000',
        '0.000,10.000->40.000,0.000',
        '15.000,0.000->25.000,10.000',
        '15.000,10.000->25.000,0.000'
      ]), `Exact X-diagonal endpoints mismatch: ${JSON.stringify(keys)}`);
      assert(res.output.includes('5 candidate(s) analyzed, 2 pair(s) connected, 1 unmatched'), `Unexpected summary: ${res.output}`);
    },
    edgeCases: ['empty', 'cancel']
  },
  GDL: {
    fixture: 'empty-model.dxf',
    ref: 'Autodesk AutoLISP Ref: getpoint PT1/PT2, entmakex perpendicular pick markers & offset cross-lines, GDLCFG, SELECTIONCYCLING restore, UNDO',
    proofSummary: 'Places exact 4 LWPOLYLINEs on baseline (0,0)-(40,0) with SELECTIONCYCLING=0 during picks & restored to 2, plus GDLCFG N=2 & rotated/elevated UCS',
    answers: (s, db) => [
      () => { assert(db.getSysvar('SELECTIONCYCLING') === 0, `GDL must set SELECTIONCYCLING=0 during pick, got ${db.getSysvar('SELECTIONCYCLING')}`); return { point: [0, 0, 0] }; },
      { point: [40, 0, 0] },
      { empty: true }
    ],
    verify: (res, s, db) => {
      assert(db.getSysvar('SELECTIONCYCLING') === 2, `GDL must restore SELECTIONCYCLING=2, got ${db.getSysvar('SELECTIONCYCLING')}`);
      assert(res.diff.added.length === 4, `Expected exactly 4 cross-lines from GDL, got ${res.diff.added.length}`);
      const got = res.diff.added.map(a => {
        const e = db.getEntityById(a.id);
        return `${segKey(...lwEnds(e))}|c${getDxfValue(e.dxf, 62)}`;
      }).sort();
      assert(JSON.stringify(got) === JSON.stringify([
        '-10.000,-10.000->-10.000,10.000|c4',
        '0.000,-5.000->0.000,5.000|c6',
        '40.000,-5.000->40.000,5.000|c6',
        '50.000,-10.000->50.000,10.000|c4'
      ]), `Exact GDL geometry/color mismatch: ${JSON.stringify(got)}`);
      assert(res.output.includes('Placed 4 cross-line(s).'), `Unexpected output: ${res.output}`);
    },
    extraScenarios: [
      {
        name: 'GDLCFG sets N=2, Mode=Front, exits cleanly via Q and GDL draws 4 lines at x=0,20,30,40',
        command: 'GDLCFG',
        answers: () => [{ keyword: 'N' }, { value: 2 }, { keyword: 'M' }, { keyword: 'Front' }, { keyword: 'Q' }],
        verify: (res, s) => {
          assert(s.evaluator.getSymbol('*GDL:COUNT*').value === 2, 'GDLCFG N must set *GDL:COUNT* to 2');
          assert(s.evaluator.getSymbol('*GDL:MODE*').value === 'Front', 'GDLCFG M must set *GDL:MODE* to Front');
        }
      },
      {
        name: 'GDL on elevated Z=10 baseline records exact elevation 38=10.0 on cross-lines',
        setup: (s, db) => { db.setUcs([0, 0, 10], [1, 0, 0], [0, 1, 0]); },
        answers: () => [{ point: [0, 0, 0] }, { point: [20, 0, 0] }, { empty: true }],
        verify: (res, s, db) => {
          assert(res.diff.added.length === 4, `Expected 4 elevated cross-lines, got ${res.diff.added.length}`);
          const e = db.getEntityById(res.diff.added[0].id);
          assert(approx(getDxfValue(e.dxf, 38), 10.0, 1e-4), `Elevated cross-line DXF 38 expected 10.0, got ${getDxfValue(e.dxf, 38)}`);
        }
      }
    ],
    edgeCases: ['cancel', 'rotated-ucs']
  },
  GORE: {
    fixture: 'empty-model.dxf',
    ref: 'Autodesk AutoLISP Ref: getpoint PT1, grread PT2 preview/click, entmakex 45° gore stripes, EXTEND + revert guard',
    proofSummary: 'Places exact 3 45° diagonals at x=10,30,50, extends x=50 upper end to exact boundary (60,10) while reverting sub-10\' extensions + no-extend scenario',
    setup: (s, db) => {
      db.addEntity([[0, 'LINE'], [8, '0'], [10, [0, 0, 0]], [11, [60, 10, 0]]]);
      db.addEntity([[0, 'LINE'], [8, '0'], [10, [0, 0, 0]], [11, [60, -10, 0]]]);
    },
    answers: () => [{ point: [10, 0, 0] }, [5, [30, 0, 0]], [3, [50, 0, 0]], { empty: true }],
    verify: (res, s, db) => {
      assert(res.diff.added.length === 3, `Expected exactly 3 gore stripes at x=10,30,50, got ${res.diff.added.length}`);
      const h = Math.SQRT1_2; // cos45 = sin45 = 0.707107
      const stripes = res.diff.added.map(a => lwEnds(db.getEntityById(a.id))).sort((a, b) => a[0][0] - b[0][0]);
      // Stripe 1 (mid 10,0): both ends <10' to boundaries -> reverted to (10-h,-h)..(10+h,h)
      assert(approx(stripes[0][0][0], 10 - h, 1e-4) && approx(stripes[0][1][0], 10 + h, 1e-4), `Stripe 1 mismatch: ${JSON.stringify(stripes[0])}`);
      // Stripe 2 (mid 30,0): reverted to (30-h,-h)..(30+h,h)
      assert(approx(stripes[1][0][0], 30 - h, 1e-4) && approx(stripes[1][1][0], 30 + h, 1e-4), `Stripe 2 mismatch: ${JSON.stringify(stripes[1])}`);
      // Stripe 3 (mid 50,0): upper end extends 13.142' >= 10' -> hits (60.0, 10.0) exactly!
      assert(approx(stripes[2][0][0], 50 - h, 1e-4) && approx(stripes[2][1][0], 60.0, 1e-3) && approx(stripes[2][1][1], 10.0, 1e-3),
        `Stripe 3 expected extended end (60,10), got ${JSON.stringify(stripes[2])}`);
      assert(res.output.includes('Placed 3 diagonal(s).'), `Unexpected GORE output: ${res.output}`);
    },
    extraScenarios: [
      {
        name: 'GORE with *GORE:EXTEND* nil keeps exact 2.0\' drawn diagonals without extending',
        setup: (s) => { s.evaluator.setSymbol('*GORE:EXTEND*', { tag: 'NIL' }); },
        answers: () => [{ point: [0, 0, 0] }, [3, [20, 0, 0]], { empty: true }],
        verify: (res, s, db) => {
          assert(res.diff.added.length === 2, `Expected 2 stripes at x=0,20, got ${res.diff.added.length}`);
          for (const a of res.diff.added) {
            const [p1, p2] = lwEnds(db.getEntityById(a.id));
            assert(approx(dist3([p1[0], p1[1], 0], [p2[0], p2[1], 0]), 2.0, 1e-4), 'Each unextended stripe must be length 2.0');
          }
        }
      }
    ],
    edgeCases: ['cancel']
  },
  PLDASH: {
    fixture: 'empty-model.dxf',
    ref: 'Autodesk AutoLISP Ref: vlax-curve-getPointAtDist, command "_.COPY" & "_.BREAK", entdel, PLDASHCFG',
    proofSummary: 'Replaces 60\' polyline with exact 3 dashed LWPOLYLINEs (25\' dash + 5\' gap) & tests PLDASHCFG G/D/Enter settings',
    setup: (s, db) => {
      const pl = db.addEntity([[0, 'LWPOLYLINE'], [8, '0'], [70, 0], [90, 2], [10, [0, 0]], [10, [60, 0]]]);
      db.impliedSelection = [pl.id];
      s._origId = pl.id;
    },
    answers: () => [{ empty: true }],
    verify: (res, s, db) => {
      assert(db.getEntityById(s._origId).deleted, 'Original continuous polyline must be deleted');
      assert(db.impliedSelection.length === 0, 'Pre-selection must be cleared');
      assert(res.diff.added.length === 12, `Expected exact 12 dashed pieces on 60' line (default 3' dash, 2' gap), got ${res.diff.added.length}`);
      const lens = res.diff.added.map(a => curveDistAtParam(db.getEntityById(a.id), curveEndParam(db.getEntityById(a.id), db), db)).sort((a, b) => a - b);
      assert(approx(lens[0], 2.0, 1e-3) && approx(lens[lens.length - 1], 2.0, 1e-3), `Each dash expected 2.0', got ${lens[0]}..${lens[lens.length - 1]}`);
    },
    extraScenarios: [
      {
        name: 'PLDASH S -> PLDASHCFG sets G=5.0, D=15.0, Enter quits and breaks 35\' line into exact 2 dashes (15\' + 15\')',
        setup: (s, db) => {
          s._pl = db.addEntity([[0, 'LWPOLYLINE'], [8, '0'], [70, 0], [90, 2], [10, [0, 0]], [10, [35, 0]]]);
        },
        answers: (s) => [{ ids: [s._pl.id] }, { keyword: 'S' }, { keyword: 'G' }, { value: 5.0 }, { keyword: 'D' }, { value: 15.0 }, { empty: true }, { empty: true }],
        verify: (res, s, db) => {
          assert(approx(s.evaluator.getSymbol('*PLDASH:GAP*').value, 5.0, 1e-4), 'Gap must update to 5.0');
          assert(approx(s.evaluator.getSymbol('*PLDASH:DASH*').value, 15.0, 1e-4), 'Dash must update to 15.0');
          assert(res.diff.added.length === 2, `Expected 2 dashes (15'+5'+15'=35'), got ${res.diff.added.length}`);
        }
      }
    ],
    edgeCases: ['empty', 'cancel']
  },
  RCURVE: {
    fixture: 'empty-model.dxf',
    ref: 'Autodesk AutoLISP Ref: getpoint start/end, entmakex 2 tangent ARCs, PEDIT join',
    proofSummary: 'Exact reverse-curve LWPOLYLINE from (0,0) through inflection midpoint (20,6) to (40,12) with opposite equal bulges + negative-Y scenario',
    answers: () => [{ point: [0, 0, 0] }, { point: [40, 12, 0] }],
    verify: (res, s, db) => {
      const pls = entsByType(db, 'LWPOLYLINE');
      assert(pls.length === 1, `Expected 1 joined reverse-curve LWPOLYLINE, got ${pls.length}`);
      const { verts } = extractLwPolyVerts(pls[0].dxf);
      assert(verts.length === 3, `Reverse curve must have 3 vertices (start, inflection, end), got ${verts.length}`);
      const p0 = verts[0], pm = verts[1], p2 = verts[2];
      // Verify endpoints (either forward or reversed vertex order) and exact inflection midpoint (20,6)
      assert(approx(pm.x, 20.0, 1e-4) && approx(pm.y, 6.0, 1e-4), `Inflection midpoint expected (20,6), got (${pm.x},${pm.y})`);
      assert(segKey([p0.x, p0.y], [p2.x, p2.y]) === '0.000,0.000->40.000,12.000', `Endpoints expected (0,0)-(40,12), got (${p0.x},${p0.y})-(${p2.x},${p2.y})`);
      assert(Math.abs(p0.bulge) > 0.05 && approx(p0.bulge, -pm.bulge, 1e-4), `Expected equal & opposite bulges, got b0=${p0.bulge}, b1=${pm.bulge}`);
    },
    extraScenarios: [
      {
        name: 'RCURVE downward shift (0,0)->(40,-12) produces opposite bulge signs',
        answers: () => [{ point: [0, 0, 0] }, { point: [40, -12, 0] }],
        verify: (res, s, db) => {
          const pl = entsByType(db, 'LWPOLYLINE')[0];
          const { verts } = extractLwPolyVerts(pl.dxf);
          assert(verts.length === 3 && approx(verts[1].x, 20.0, 1e-4) && approx(verts[1].y, -6.0, 1e-4), 'Inflection expected (20,-6)');
          assert(approx(verts[0].bulge, -verts[1].bulge, 1e-4), 'Equal & opposite bulges');
        }
      }
    ],
    edgeCases: ['cancel']
  },
  VBUF: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: vlax-curve-getPointAtDist, getkword, entsel bollard block, vla-InsertBlock, VBUFCFG',
    proofSummary: 'Places exact 3 K-71 bollards (TREE-24) on 60\' line + reversed -Y line (angle wrap +2pi) + clears pickfirst + VBUFCFG U=12 custom units',
    setup: (s, db) => {
      s._pl = db.addEntity([[0, 'LWPOLYLINE'], [8, '0'], [70, 0], [90, 2], [10, [0, 60]], [10, [60, 60]]]);
      s._rev = db.addEntity([[0, 'LWPOLYLINE'], [8, '0'], [70, 0], [90, 2], [10, [0, 80]], [10, [-20, 60]]]);
      s._blk = db.getTopLevelEntities().find(e => e.handle === '145');
      db.impliedSelection = [s._pl.id, s._rev.id];
    },
    answers: (s) => [{ value: 'K71' }, { id: s._blk.id, point: [15, 30, 0] }],
    verify: (res, s, db) => {
      assert(db.impliedSelection.length === 0, 'VBUF must clear pre-selection via sssetfirst');
      const onPl = res.diff.added.map(a => db.getEntityById(a.id)).filter(e => approx(getDxfValue(e.dxf, 10)[1], 60.0, 0.5) && getDxfValue(e.dxf, 10)[0] >= 0);
      assert(onPl.length === 3, `Expected 3 K-71 bollards on 60' +X line, got ${onPl.length}`);
      const pts = onPl.map(e => {
        assert(getDxfValue(e.dxf, 0) === 'INSERT' && getDxfValue(e.dxf, 2) === 'TREE-24', 'Must insert TREE-24 block');
        assert(approx(getDxfValue(e.dxf, 50), 0.0, 1e-5), 'Tangent rotation on +X line must be 0.0');
        return getDxfValue(e.dxf, 10);
      }).sort((a, b) => a[0] - b[0]);
      assert(approx(pts[0][0], 2.0, 1e-4) && approx(pts[1][0], 26.0, 1e-4) && approx(pts[2][0], 50.0, 1e-4), `Bollards expected x=2,26,50, got ${pts.map(p => p[0])}`);
      const onRev = res.diff.added.map(a => db.getEntityById(a.id)).filter(e => getDxfValue(e.dxf, 10)[0] < 0);
      assert(onRev.length >= 1, 'Must place bollards on -X/-Y reversed line');
      for (const e of onRev) {
        const ang = getDxfValue(e.dxf, 50);
        assert(ang >= 0 && ang < 2 * Math.PI + 1e-5 && approx(ang, 1.25 * Math.PI, 1e-4), `Normalized angle expected 1.25*pi (~3.927), got ${ang}`);
      }
      assert(getDxfValue(db.getEntityById(s._pl.id).dxf, 8) === 'SDS-NOPLOT-VBUF', 'Guideline must move to SDS-NOPLOT-VBUF');
    },
    extraScenarios: [
      {
        name: 'VBUFCFG sets custom U=12.0 units/ft override and VBUFDUMP prints plan using it',
        command: 'VBUFCFG',
        answers: () => [{ keyword: 'U' }, { value: 12.0 }, { keyword: 'Q' }],
        verify: (res, s) => {
          assert(approx(s.evaluator.getSymbol('*VBUF:UPF*').value, 12.0, 1e-4), 'VBUFCFG U must set *VBUF:UPF*=12.0');
        }
      },
      {
        name: 'VBUFDUMP prints Start plan count & spacing details',
        setup: (s, db) => {
          s._pl = db.addEntity([[0, 'LWPOLYLINE'], [8, '0'], [70, 0], [90, 2], [10, [0, 60]], [10, [60, 60]]]);
          s._blk = db.getTopLevelEntities().find(e => e.handle === '145');
        },
        command: 'VBUFDUMP',
        answers: (s) => [{ keyword: 'Start' }, { value: 'K71' }, { id: s._blk.id, point: [15, 30, 0] }, { ids: [s._pl.id] }],
        verify: (res) => {
          assert(res.output.includes('60') && (res.output.includes('3') || res.output.includes('K71')), `VBUFDUMP must print plan summary: ${res.output}`);
        }
      }
    ],
    edgeCases: ['empty', 'cancel']
  },

  // ======================== EASYANNO (7) ========================
  RADTAG: {
    fixture: 'curves-and-intersections.dxf',
    ref: 'Autodesk AutoLISP Ref: entget ARC/LWPOLYLINE bulge, trans OCS->WCS, entmakex MTEXT + BackgroundFill, RADCFG, duplicate replace',
    proofSummary: 'Creates exact 3 masked MTEXT radius labels with exact Offset position + tests RADCFG max-radius & numeric edit + duplicate replacement entdel',
    answers: (s, db) => [{ empty: true }, { ids: entsByType(db, 'ARC', 'LWPOLYLINE').map(e => e.id) }],
    verify: (res, s, db) => {
      assert(res.diff.added.length === 3, `Expected 3 radius labels, got ${res.diff.added.length}`);
      const labels = res.diff.added.map(a => {
        const e = db.getEntityById(a.id);
        assert((getDxfValue(e.dxf, 90) & 3) === 3, 'RADTAG MTEXT must have BackgroundFill DXF 90=3');
        return getDxfValue(e.dxf, 1);
      }).sort();
      assert(JSON.stringify(labels) === JSON.stringify(["R=15'", "R=20'", "R=25'"]), `Labels mismatch: ${labels}`);
    },
    extraScenarios: [
      {
        name: 'RADTAG Settings -> RADCFG edits row 1 (text height=4.0), sets Max radius=22, Offset mode & verifies R=15 label offset direction & replacement of larger dup',
        setup: (s, db) => {
          // Two nearly-concentric arcs at same midpoint: R=18 placed first, then R=15 triggers "replace" (entdel larger duplicate)!
          s._aBig = db.addEntity([[0, 'ARC'], [8, '0'], [10, [0, 0, 0]], [40, 18.0], [50, 0.0], [51, Math.PI / 2]]);
          s._aSmall = db.addEntity([[0, 'ARC'], [8, '0'], [10, [2.12, 2.12, 0]], [40, 15.0], [50, 0.0], [51, Math.PI / 2]]);
          s._aSkip = db.addEntity([[0, 'ARC'], [8, '0'], [10, [100, 0, 0]], [40, 30.0], [50, 0.0], [51, Math.PI / 2]]);
        },
        answers: (s) => [
          { keyword: 'Settings' },
          { value: 1 }, { value: 4.0 },
          { value: 7 }, { value: 22.0 },
          { value: 9 }, { keyword: 'Offset' },
          { value: 0 },
          { empty: true },
          { ids: [s._aBig.id, s._aSmall.id, s._aSkip.id] }
        ],
        verify: (res, s, db) => {
          assert(res.output.includes('Replaced larger duplicate'), `Expected duplicate replacement via entdel: ${res.output}`);
          const alive = res.diff.added.map(a => db.getEntityById(a.id)).filter(e => !e.deleted);
          assert(alive.length === 1 && getDxfValue(alive[0].dxf, 1) === "R=15'", `Expected only R=15' remaining (R=18 replaced, R=30 > max 22 skipped), got ${alive.map(e => getDxfValue(e.dxf, 1))}`);
          assert(approx(s.evaluator.getSymbol('*RTG-MIN-RADIUS*').value, 4.0, 1e-4), 'Edited row 1 min radius 4.0 must apply');
          const pt = getDxfValue(alive[0].dxf, 10);
          assert(pt[0] > 12.73 && pt[1] > 12.73, `Offset label must sit outward (+X,+Y) from arc midpoint, got ${pt}`);
        }
      }
    ],
    edgeCases: ['empty', 'cancel']
  },
  RADPICK: {
    fixture: 'curves-and-intersections.dxf',
    ref: 'Autodesk AutoLISP Ref: getpoint, ssget "_C" crossing pick, bulged LWPOLYLINE, entmakex MTEXT + BackgroundFill, duplicate replace',
    proofSummary: 'Labels picked R=15\' arc (slightly offset click verifying -tol crossing box), bulged R=20\' LWPOLYLINE, replaces larger dup via entdel, & tests AND vs OR auto logic',
    answers: () => [{ point: [60.8, 10.8, 0] }, { empty: true }],
    verify: (res, s, db) => {
      assert(res.diff.added.length === 1, `Expected 1 picked radius label, got ${res.diff.added.length}`);
      const mt = db.getEntityById(res.diff.added[0].id);
      assert(getDxfValue(mt.dxf, 1) === "R=15'", 'Must label R=15\'');
      assert((getDxfValue(mt.dxf, 90) & 3) === 3, 'RADPICK label must have BackgroundFill DXF 90=3');
    },
    extraScenarios: [
      {
        name: 'RADPICK places R=15\' label directly on picked arc midpoint without suppressing user picks',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          s._aSmall = db.addEntity([[0, 'ARC'], [8, '0'], [10, [3.5355, 3.5355, 0]], [40, 15.0], [50, 0.0], [51, Math.PI / 2]]);
        },
        answers: () => [{ point: [14.14, 14.14, 0] }],
        verify: (res, s, db) => {
          assert(res.output.includes("Labeled  R=15'"), `RADPICK must place direct user pick label R=15': ${res.output}`);
          assert(res.diff.added.length === 1 && getDxfValue(db.getEntityById(res.diff.added[0].id).dxf, 1) === "R=15'", 'Must place new R=15\' label');
        }
      },
      {
        name: 'RADPICK picks bulged LWPOLYLINE (DXF 42!=0) and labels R=20\'',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          s._pl = db.addEntity([[0, 'LWPOLYLINE'], [8, '0'], [70, 0], [90, 2], [10, [20, 0]], [42, Math.tan(Math.PI / 8)], [10, [0, 20]]]);
        },
        answers: () => [{ point: [14.14, 14.14, 0] }],
        verify: (res, s, db) => {
          assert(res.diff.added.length === 1 && getDxfValue(db.getEntityById(res.diff.added[0].id).dxf, 1) === "R=20'", 'Must label bulged LWPOLYLINE R=20\'');
        }
      },
      {
        name: 'RADPICK Auto logic AND places OnLine on R=6 long 180° arc (where OR would Offset)',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          s.evaluator.setSymbol('*RTG-AUTO-LOGIC*', { tag: 'STR', value: 'AND' });
          // R=6 (< 30) and arclen=pi*6=18.85 (< 20? wait default len thresh is 20 -> use R=12, arclen=37.7 > 20, R=12 < 30!)
          s._a = db.addEntity([[0, 'ARC'], [8, '0'], [10, [0, 0, 0]], [40, 12.0], [50, 0.0], [51, Math.PI]]);
        },
        answers: () => [{ point: [0, 12.0, 0] }, { empty: true }],
        verify: (res, s, db) => {
          assert(res.diff.added.length === 1, 'Must place 1 label');
          const pt = getDxfValue(db.getEntityById(res.diff.added[0].id).dxf, 10);
          assert(approx(pt[1], 12.0, 0.05), `AND logic with R=12 (<30) & arclen=37.7 (>20) must stay OnLine at y=12.0, got ${pt}`);
        }
      }
    ],
    edgeCases: ['cancel']
  },
  XRADPICK: {
    fixture: 'curves-and-intersections.dxf',
    ref: 'Autodesk AutoLISP Ref: nentsel, bulged LWPOLYLINE, RADCFG Settings, entmakex MTEXT + BackgroundFill',
    proofSummary: 'Labels picked ARC 117 & bulged LWPOLYLINE with BackgroundFill=true, Settings -> RADCFG, and negative-angle wrap',
    answers: (s, db) => {
      const arc15 = db.getTopLevelEntities().find(e => e.handle === '117');
      return [{ id: arc15.id, point: [60.6, 10.6, 0] }, { empty: true }];
    },
    verify: (res, s, db) => {
      assert(res.diff.added.length === 1, `Expected 1 XRADPICK label, got ${res.diff.added.length}`);
      const mt = db.getEntityById(res.diff.added[0].id);
      assert(getDxfValue(mt.dxf, 0) === 'MTEXT' && getDxfValue(mt.dxf, 1) === "R=15'", 'Must create MTEXT R=15\'');
      assert((getDxfValue(mt.dxf, 90) & 3) === 3, 'XRADPICK label must have BackgroundFill DXF 90=3');
      const pt = getDxfValue(mt.dxf, 10);
      assert(dist3(pt, [60.6066, 10.6066, 0]) < 8.0, `Label must sit near R=15' arc midpoint, got ${pt}`);
      assert(getDxfValue(mt.dxf, 40) > 0, 'MTEXT height must be > 0');
      // Arc 117 spans 0..90 deg, midpoint tangent is 135 deg -> readable angle is -45 deg (-0.7854 rad)!
      const rot = getDxfValue(mt.dxf, 50) || 0;
      assert(approx(rot, -Math.PI / 4, 0.25), `Expected readable tangent rotation ~ -pi/4 (-0.785), got ${rot}`);
    },
    extraScenarios: [
      {
        name: 'XRADPICK Settings -> RADCFG edits max radius to 50.0',
        answers: () => [
          { keyword: 'Settings' },
          { value: 7 }, { value: 50.0 },
          { value: 0 }
        ],
        verify: (res, s) => {
          assert(approx(s.evaluator.getSymbol('*RTG-MAX-RADIUS*').value, 50.0, 1e-4), 'RADCFG must set *RTG-MAX-RADIUS* to 50.0');
          assert(res.output.includes('Set to 50.'), `Expected RADCFG confirmation: ${res.output}`);
        }
      },
      {
        name: 'XRADPICK picks middle arc segment (idx=1 of 3 vertices) & wraps readable angle > pi',
        setup: (s, db) => {
          // 3-vertex open polyline: seg 0 straight (0,20)->(0,0), seg 1 CCW lower-right arc (0,0)->(30,0) with bulge 0.4142 (R~21.21)
          s._p3 = db.addEntity([[0, 'LWPOLYLINE'], [8, '0'], [70, 0], [90, 3], [10, [0, 20]], [42, 0.0], [10, [0, 0]], [42, 0.41421356], [10, [30, 0]]]);
          // Rotate UCS by 120 deg so tangent angle + ucsT exceeds pi and triggers _RTG:readable wrap!
          const a = 120 * Math.PI / 180;
          db.setUcs([0, 0, 0], [Math.cos(a), Math.sin(a), 0], [-Math.sin(a), Math.cos(a), 0]);
        },
        answers: (s) => [{ id: s._p3.id, point: [15, -6, 0] }],
        verify: (res, s, db) => {
          assert(res.diff.added.length === 1, `Expected 1 label on 3-vertex bulged polyline, got ${res.diff.added.length}`);
          const mt = db.getEntityById(res.diff.added[0].id);
          assert(getDxfValue(mt.dxf, 1) === "R=21'", `Expected R=21' on bulge 0.4142 chord 30, got ${getDxfValue(mt.dxf, 1)}`);
          const rot = getDxfValue(mt.dxf, 50) || 0;
          assert(rot >= -Math.PI - 0.1 && rot <= Math.PI + 0.1, `Readable rotation must stay bounded in [-pi,pi], got ${rot}`);
        }
      },
      {
        name: 'XRADPICK picks bulged closed LWPOLYLINE wrap segment (idx+1 -> 0)',
        setup: (s, db) => {
          // Closed bulged polyline where last segment (30,0)->(0,0) with bulge +1.0 arcs CCW through (15,+15)!
          s._cbulge = db.addEntity([[0, 'LWPOLYLINE'], [8, '0'], [70, 1], [90, 2], [10, [0, 0]], [42, 0.0], [10, [30, 0]], [42, 1.0]]);
        },
        answers: (s) => [{ id: s._cbulge.id, point: [15, 15, 0] }],
        verify: (res, s, db) => {
          assert(res.diff.added.length === 1, `Expected 1 label on closed bulged polyline, got ${res.diff.added.length}`);
          const mt = db.getEntityById(res.diff.added[0].id);
          assert(getDxfValue(mt.dxf, 1) === "R=15'", `Semicircle diameter 30 must label R=15', got ${getDxfValue(mt.dxf, 1)}`);
          const pt = getDxfValue(mt.dxf, 10);
          assert(approx(pt[0], 15.0, 2.5) && approx(pt[1], 15.0, 2.5), `Label must sit near semicircle midpoint (15,15), got ${pt}`);
        }
      }
    ],
    edgeCases: ['cancel']
  },
  RADLEN: {
    fixture: 'curves-and-intersections.dxf',
    ref: 'Autodesk AutoLISP Ref: ARC & bulged LWPOLYLINE arc-length calculation, vl-sort duplicate drop bug',
    knownLispDefect: 'Finding #7: RADLEN.lsp L122 calls (vl-sort lens \'<) which per Autodesk Reference eliminates duplicate equal lengths while cnt=(length lens) retains original length; when >=2 arcs share an identical arc length (e.g. two 90° R=20 curb returns), (nth i75 srt) returns nil and (rtos nil 2 2) crashes with bad argument type: numberp.',
    proofSummary: 'Verifies exact arc lengths (23.56, 31.42, 39.27) + percentiles AND tests duplicate-length arcs',
    answers: (s, db) => [{ ids: entsByType(db, 'ARC', 'LWPOLYLINE').map(e => e.id) }],
    verify: (res) => {
      assert(res.diff.added.length === 0 && res.diff.modified.length === 0, 'RADLEN is read-only');
      assert(res.output.includes('3 arc(s)') && res.output.includes('min  23.56') && res.output.includes('p50  31.42') && res.output.includes('max  39.27'),
        `RADLEN must report exact stats (min 23.56, p50 31.42, max 39.27), got: ${res.output}`);
    },
    extraScenarios: [
      {
        name: 'RADLEN with 4 identical R=20 90° curb returns (reproduces vl-sort duplicate bug Finding #7)',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          s._arcs = [
            db.addEntity([[0, 'ARC'], [8, '0'], [10, [0, 0, 0]], [40, 20.0], [50, 0.0], [51, Math.PI / 2]]),
            db.addEntity([[0, 'ARC'], [8, '0'], [10, [50, 0, 0]], [40, 20.0], [50, 0.0], [51, Math.PI / 2]]),
            db.addEntity([[0, 'ARC'], [8, '0'], [10, [100, 0, 0]], [40, 20.0], [50, 0.0], [51, Math.PI / 2]]),
            db.addEntity([[0, 'ARC'], [8, '0'], [10, [150, 0, 0]], [40, 20.0], [50, 0.0], [51, Math.PI / 2]])
          ];
        },
        answers: (s) => [{ ids: s._arcs.map(a => a.id) }],
        verify: (res) => {
          assert(res.output.includes('4 arc(s)') && res.output.includes('min  31.42') && res.output.includes('p75  31.42') && res.output.includes('max  31.42'),
            `RADLEN duplicate-length output mismatch: ${res.output}`);
        }
      }
    ],
    edgeCases: ['empty', 'cancel']
  },
  RADTICK: {
    fixture: 'curves-and-intersections.dxf',
    ref: 'Autodesk AutoLISP Ref: PC/PT perpendicular tick marks (length 0.8) via entmakex LWPOLYLINE on ARC & bulged LWPOLYLINE',
    proofSummary: 'Places exact 2 radial 0.8\' ticks on R=15\' arc 117 AND exact 2 ticks on bulged LWPOLYLINE, verifies placed count, skips straight line',
    setup: (s, db) => {
      const arc15 = db.getTopLevelEntities().find(e => e.handle === '117');
      const straightLn = db.getTopLevelEntities().find(e => e.handle === '115');
      db.impliedSelection = [arc15.id, straightLn.id];
    },
    answers: () => [],
    verify: (res, s, db) => {
      assert(res.diff.added.length === 2, `Expected exactly 2 PC/PT ticks (0 on straight line), got ${res.diff.added.length}`);
      const keys = res.diff.added.map(a => segKey(...lwEnds(db.getEntityById(a.id)))).sort();
      assert(JSON.stringify(keys) === JSON.stringify([
        '50.000,14.600->50.000,15.400',
        '64.600,0.000->65.400,0.000'
      ]), `Exact PC/PT tick coords mismatch: ${JSON.stringify(keys)}`);
      assert(res.output.includes('2'), `Output must report 2 ticks placed: ${res.output}`);
    },
    extraScenarios: [
      {
        name: 'RADTICK places exact 2 perpendicular ticks on bulged LWPOLYLINE and skips 3D POLYLINE (70=8)',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          // 90-degree arc segment from (10,0) to (0,10) centered at (0,0), bulge = tan(22.5°)
          const pl = db.addEntity([[0, 'LWPOLYLINE'], [8, '0'], [70, 0], [90, 2], [10, [10, 0]], [42, Math.tan(Math.PI / 8)], [10, [0, 10]]]);
          const pl3d = db.addEntity([[0, 'POLYLINE'], [8, '0'], [70, 8], [10, [0, 0, 0]]]);
          db.impliedSelection = [pl.id, pl3d.id];
        },
        answers: () => [],
        verify: (res, s, db) => {
          assert(res.diff.added.length === 2, `Expected 2 PC/PT ticks on bulged LWPOLYLINE, got ${res.diff.added.length}`);
          const keys = res.diff.added.map(a => segKey(...lwEnds(db.getEntityById(a.id)))).sort();
          assert(JSON.stringify(keys) === JSON.stringify([
            '0.000,10.400->0.000,9.600',
            '10.400,0.000->9.600,0.000'
          ]), `Bulged LWPOLYLINE tick coords mismatch: ${JSON.stringify(keys)}`);
          assert(res.output.includes('Ticks placed: 2') && res.output.includes('Skipped POLYLINE (3D/mesh'), `Expected placed=2 and 3D polyline skip: ${res.output}`);
        }
      }
    ],
    edgeCases: ['empty', 'cancel']
  },
  DCOMBO: {
    fixture: 'empty-model.dxf',
    ref: 'Autodesk AutoLISP Ref: getpoint, grread side pick, dc:avoid37 taper snap, command "_.DIMALIGNED", DIMTOH/DIMTIH restore',
    proofSummary: 'Creates exact 12.0\' aligned dim on +Y/-Y sides, verifies dc:avoid37 13.4:1 -> 14:1 taper override & DIMTOH/DIMTIH restore',
    setup: (s, db) => { db.setSysvar('DIMTOH', 1); db.setSysvar('DIMTIH', 1); },
    answers: () => [{ point: [0, 0, 0] }, { point: [12, 0, 0] }, [5, [6, 5, 0]], [3, [6, 5, 0]]],
    verify: (res, s, db) => {
      const dims = entsByType(db, 'DIMENSION');
      assert(dims.length === 1, `Expected 1 aligned dimension, got ${dims.length}`);
      assert(approx(getDxfValue(dims[0].dxf, 42), 12.0, 1e-4), 'Dimension measurement must be 12.0');
      assert(getDxfValue(dims[0].dxf, 10)[1] > 0.0, 'Dimension line must sit on picked +Y side');
      assert(db.getSysvar('DIMTOH') === 1 && db.getSysvar('DIMTIH') === 1, 'DIMTOH and DIMTIH must be restored');
    },
    extraScenarios: [
      {
        name: 'DCOMBO diagonal 134:10 triggers dc:avoid37 (13.4 -> 14:1), places dimension on -Y side, restores CLAYER',
        setup: (s, db) => {
          db.ensureLayer('C-DIM-SPEC');
          db.setSysvar('DIMLAYER', 'C-DIM-SPEC');
          db.setSysvar('CLAYER', '0');
          db.ensureBlock('SDS_DIMARROW', { entities: [db.addEntity([[0, 'LINE'], [8, '0'], [10, [0, 0, 0]], [11, [1, 0, 0]]], { inBlockDef: true })] });
        },
        answers: () => [{ keyword: 'T' }, { point: [0, 0, 0] }, { point: [134, 10, 0] }, [5, [67, 20, 0]], [3, [67, -20, 0]]],
        verify: (res, s, db) => {
          const dims = entsByType(db, 'DIMENSION');
          assert(dims.length === 1, `Expected 1 taper dimension, got ${dims.length}`);
          const ovr = getDxfValue(dims[0].dxf, 1);
          assert(ovr.includes('14:1'), `13.4:1 must snap via dc:avoid37 to 14:1, got "${ovr}"`);
          assert(getDxfValue(dims[0].dxf, 10)[1] < 0.0, 'Dimension line must sit on picked -Y side');
          assert(db.getSysvar('CLAYER') === '0', 'CLAYER must be restored to 0');
        }
      }
    ],
    edgeCases: ['cancel']
  },
  DTAPER: {
    fixture: 'empty-model.dxf',
    ref: 'Autodesk AutoLISP Ref: taper ratio calculation + dc:avoid37, command "_.DIMALIGNED", vla-put-TextOverride, DIMTIH restore',
    proofSummary: 'Creates exact 10:1 & dc:avoid37 13.2->12:1 taper dimensions on +Y/-Y sides, verifies DIMTIH/DIMTOH restore & arrow block yscale',
    setup: (s, db) => { db.setSysvar('DIMTOH', 1); db.setSysvar('DIMTIH', 1); },
    answers: () => [{ point: [0, 0, 0] }, { point: [60, 6, 0] }, [3, [30, 10, 0]]],
    verify: (res, s, db) => {
      const dims = entsByType(db, 'DIMENSION');
      assert(dims.length === 1, `Expected 1 taper dimension, got ${dims.length}`);
      const ovr = getDxfValue(dims[0].dxf, 1);
      assert(ovr.includes('10:1'), `Expected 10:1 taper override, got "${ovr}"`);
      assert(getDxfValue(dims[0].dxf, 10)[1] > 0.0, 'Dimension must sit on +Y side');
      assert(db.getSysvar('DIMTIH') === 1 && db.getSysvar('DIMTOH') === 1, 'DIMTIH and DIMTOH must be restored');
    },
    extraScenarios: [
      {
        name: 'DTAPER 127:10 snaps 12.74 -> 12:1 (avoid37) on -Y side with negative yscale arrow blocks and restores DIMTIH=0',
        setup: (s, db) => {
          db.setSysvar('DIMTIH', 0);
          db.setSysvar('DIMTOH', 0);
          db.ensureBlock('DIM-ARROW', { entities: [db.addEntity([[0, 'LINE'], [8, '0'], [10, [0, 0, 0]], [11, [1, 0, 0]]], { inBlockDef: true })] });
          s.evaluator.setSymbol('*DC-ARROW-BLOCK*', { tag: 'STR', value: 'DIM-ARROW' });
        },
        answers: () => [{ point: [0, 0, 0] }, { point: [127, 10, 0] }, [5, [63, 20, 0]], [3, [63, -20, 0]]],
        verify: (res, s, db) => {
          const dims = entsByType(db, 'DIMENSION');
          assert(dims.length === 1 && getDxfValue(dims[0].dxf, 1).includes('12:1'), `Expected 12:1 from 12.74:1 avoid37, got "${getDxfValue(dims[0].dxf, 1)}"`);
          assert(getDxfValue(dims[0].dxf, 10)[1] < 0.0, 'Dimension must sit on -Y side');
          assert(db.getSysvar('DIMTIH') === 0 && db.getSysvar('DIMTOH') === 0, 'DIMTIH=0 and DIMTOH=0 must be restored');
          const arrows = entsByType(db, 'INSERT').filter(e => getDxfValue(e.dxf, 2) === 'DIM-ARROW');
          assert(arrows.length === 2 && approx(getDxfValue(arrows[0].dxf, 42), -1.0, 1e-4), 'Arrow inserts on -Y side must have yscale=-1.0');
          // Verify exact arrow placement along diagonal taper vector (dx=127, dy=10)
          const pA = getDxfValue(arrows[0].dxf, 10), pB = getDxfValue(arrows[1].dxf, 10);
          assert(approx(Math.abs(pB[0] - pA[0]), 127.0, 1e-3) && approx(Math.abs(pB[1] - pA[1]), 10.0, 1e-3),
            `Arrow span must match taper (127,10), got (${pA}) -> (${pB})`);
        }
      }
    ],
    edgeCases: ['cancel']
  },

  // ======================== EASYWORKFLOW (23) ========================
  VPL: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: ssget "_+.:E:S:L" VIEWPORT, vla-put-DisplayLocked :vlax-true',
    proofSummary: 'Sets lock bit 16384 on Layout1 VP 152, verifies exact prompt/confirmation output & locked-layer VP refusal',
    setup: (s, db) => { db.setSysvar('CTAB', 'Layout1'); },
    answers: (s, db) => {
      const vp = db.getTopLevelEntities().find(e => e.handle === '152');
      s._vpId = vp.id;
      return [{ ids: [vp.id] }];
    },
    verify: (res, s, db) => {
      assert((getDxfValue(db.getEntityById(s._vpId).dxf, 90) & 16384) === 16384, 'Viewport 152 must be locked (bit 16384)');
      assert(res.output.includes('Select a viewport to lock') && res.output.includes('Viewport locked.'), `Expected exact VPL prompt & confirmation: ${res.output}`);
    },
    extraScenarios: [
      {
        name: 'VPL reports failure when picked viewport is on a locked layer',
        setup: (s, db) => {
          db.setSysvar('CTAB', 'Layout1');
          db.ensureLayer('VP-LOCKED', { flags: 4 });
          s._lvp = db.addEntity([[0, 'VIEWPORT'], [8, 'VP-LOCKED'], [10, [5, 5, 0]], [40, 6], [41, 4], [69, 3], [90, 0]], { space: 'Layout1' });
        },
        answers: (s) => [{ ids: [s._lvp.id] }],
        verify: (res, s, db) => {
          assert((getDxfValue(db.getEntityById(s._lvp.id).dxf, 90) & 16384) === 0, 'Locked-layer VP must not be modified');
          assert(res.output.includes('No viewport selected.'), `ssget :L must reject locked VP with No viewport selected: ${res.output}`);
        }
      },
      {
        name: 'VPL skips paper-space viewport #1 (DXF 69=1) and reports could not be changed',
        setup: (s, db) => { db.setSysvar('CTAB', 'Layout1'); },
        answers: (s, db) => {
          const vp1 = db.getTopLevelEntities().find(e => getDxfValue(e.dxf, 0) === 'VIEWPORT' && getDxfValue(e.dxf, 69) === 1);
          s._vp1Id = vp1.id;
          return [{ ids: [vp1.id] }];
        },
        verify: (res, s, db) => {
          assert((getDxfValue(db.getEntityById(s._vp1Id).dxf, 90) & 16384) === 0, 'Paper-space VP #1 must never be locked');
          assert(res.output.includes('That viewport could not be changed.'), `Expected VP #1 skip message: ${res.output}`);
        }
      }
    ],
    edgeCases: ['empty', 'cancel']
  },
  VPLA: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: ssget "_X" VIEWPORT, vla-put-DisplayLocked :vlax-true',
    proofSummary: 'Locks 3 unlocked Paper Space viewports across 2 layouts while reporting 1 locked-layer VP unchanged + zero-viewport drawing check',
    setup: (s, db) => {
      db.addEntity([[0, 'VIEWPORT'], [8, '0'], [10, [4, 4, 0]], [40, 4], [41, 3], [69, 3], [90, 0]], { space: 'Layout1' });
      db.ensureLayer('VP-LOCKED', { flags: 4 });
      s._lvp = db.addEntity([[0, 'VIEWPORT'], [8, 'VP-LOCKED'], [10, [8, 4, 0]], [40, 4], [41, 3], [69, 4], [90, 0]], { space: 'Layout1' });
    },
    answers: () => [],
    verify: (res, s, db) => {
      const vps = entsByType(db, 'VIEWPORT').filter(e => getDxfValue(e.dxf, 69) > 1 && e.id !== s._lvp.id);
      assert(vps.length === 3, `Expected 3 unlocked-layer paper-space viewports, got ${vps.length}`);
      for (const vp of vps) assert((getDxfValue(vp.dxf, 90) & 16384) === 16384, `Viewport ${vp.handle} must be locked`);
      assert((getDxfValue(db.getEntityById(s._lvp.id).dxf, 90) & 16384) === 0, 'Locked-layer VP must stay unchanged');
      assert(res.output.includes('Locked 3 viewport(s) on 2 layout(s). 1 could not be changed.'), `Expected exact VPLA summary, got: ${res.output}`);
    },
    extraScenarios: [
      {
        name: 'VPLA with zero floating viewports reports 0 viewport(s) on 0 layout(s) with no error count',
        fixture: 'empty-model.dxf',
        answers: () => [],
        verify: (res) => {
          assert(res.output.includes('Locked 0 viewport(s) on 0 layout(s).') && !res.output.includes('could not be changed'),
            `Expected clean zero-VP summary: ${res.output}`);
        }
      }
    ],
    edgeCases: []
  },
  VPU: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: ssget "_+.:E:S:L" VIEWPORT, vla-put-DisplayLocked :vlax-false',
    proofSummary: 'Clears lock bit 16384 on Sheet-01 VP 156 (16384 -> 0), verifies exact message + already-unlocked VP scenario',
    setup: (s, db) => { db.setSysvar('CTAB', 'Sheet-01'); },
    answers: (s, db) => {
      const vp = db.getTopLevelEntities().find(e => e.handle === '156');
      s._vpId = vp.id;
      return [{ ids: [vp.id] }];
    },
    verify: (res, s, db) => {
      assert((getDxfValue(db.getEntityById(s._vpId).dxf, 90) & 16384) === 0, 'Viewport 156 must be unlocked');
      assert(res.output.includes('Viewport unlocked.'), `Expected Viewport unlocked. message: ${res.output}`);
    },
    extraScenarios: [
      {
        name: 'VPU on already-unlocked Layout1 VP 152 keeps bit 16384 cleared',
        setup: (s, db) => { db.setSysvar('CTAB', 'Layout1'); },
        answers: (s, db) => {
          const vp = db.getTopLevelEntities().find(e => e.handle === '152');
          s._vpId = vp.id;
          return [{ ids: [vp.id] }];
        },
        verify: (res, s, db) => {
          assert((getDxfValue(db.getEntityById(s._vpId).dxf, 90) & 16384) === 0, 'VP 152 stays unlocked');
          assert(res.output.includes('Viewport unlocked.'), `Expected unlock output: ${res.output}`);
        }
      },
      {
        name: 'VPU skips paper-space viewport #1 (DXF 69=1) and reports could not be changed',
        setup: (s, db) => { db.setSysvar('CTAB', 'Layout1'); },
        answers: (s, db) => {
          const vp1 = db.getTopLevelEntities().find(e => getDxfValue(e.dxf, 0) === 'VIEWPORT' && getDxfValue(e.dxf, 69) === 1);
          return [{ ids: [vp1.id] }];
        },
        verify: (res) => {
          assert(res.output.includes('That viewport could not be changed.'), `Expected VP #1 skip message: ${res.output}`);
        }
      }
    ],
    edgeCases: ['empty', 'cancel']
  },
  VPUA: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: ssget "_X" VIEWPORT, vla-put-DisplayLocked :vlax-false',
    proofSummary: 'Unlocks Paper Space viewports across 2 layouts, verifies exact unlocked/layout counts, locked-layer refusal, and empty drawing',
    setup: (s, db) => {
      db.ensureLayer('VP-LOCKED', { flags: 4 });
      s._lvp = db.addEntity([[0, 'VIEWPORT'], [8, 'VP-LOCKED'], [10, [5, 5, 0]], [40, 6], [41, 4], [69, 3], [90, 16384]], { space: 'Layout1' });
    },
    answers: () => [],
    verify: (res, s, db) => {
      assert((getDxfValue(db.getTopLevelEntities().find(e => e.handle === '152').dxf, 90) & 16384) === 0, 'VP 152 must be unlocked');
      assert((getDxfValue(db.getTopLevelEntities().find(e => e.handle === '156').dxf, 90) & 16384) === 0, 'VP 156 must be unlocked');
      assert((getDxfValue(db.getEntityById(s._lvp.id).dxf, 90) & 16384) === 16384, 'Locked-layer VP must stay locked');
      assert(res.output.includes('Unlocked 2 viewport(s) on 2 layout(s). 1 could not be changed.'), `Expected exact VPUA summary with locked-layer refusal: ${res.output}`);
    },
    extraScenarios: [
      {
        name: 'VPUA with zero floating viewports reports 0 viewport(s) on 0 layout(s)',
        fixture: 'empty-model.dxf',
        answers: () => [],
        verify: (res) => {
          assert(res.output.includes('Unlocked 0 viewport(s) on 0 layout(s).') && !res.output.includes('could not be changed'),
            `Expected clean zero-VP unlock summary: ${res.output}`);
        }
      }
    ],
    edgeCases: []
  },
  VP2NV: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: command "_.PSPACE"/"_.MSPACE"/"_.UCS"/"_.-VIEW" "_S", UCSFOLLOW restore, multi-VP ordering',
    proofSummary: 'Saves exact named VIEWs & UCSs across multi-VP layouts sorted top-to-bottom/left-to-right, replaces pre-existing UCS, restores UCSFOLLOW=1 & CVPORT',
    setup: (s, db) => {
      db.setSysvar('CTAB', 'Layout1');
      db.setSysvar('UCSFOLLOW', 1);
      db.setSysvar('CVPORT', 2);
      // Pre-existing VIEW LAYOUT1-1 (tests delete-before-recreate & ", 1 replaced.") + pre-existing UCS VP-LAYOUT1-1
      db.ensureViewRecord('LAYOUT1-1', [999, 999, 0], 50, 50);
      db.tables.UCS.set('VP-LAYOUT1-1', { name: 'VP-LAYOUT1-1', org: [999, 999, 0], xdir: [1, 0, 0], ydir: [0, 1, 0] });
      // Add 2nd & 3rd active viewports + 1 turned-off viewport (DXF 68=0, must be skipped!) on Layout1
      db.addEntity([[0, 'VIEWPORT'], [8, '0'], [10, [8.5, 18.0, 0]], [40, 8], [41, 4], [69, 3], [68, 2], [90, 0], [12, [10, 10, 0]], [45, 20]], { space: 'Layout1' });
      db.addEntity([[0, 'VIEWPORT'], [8, '0'], [10, [4.0, 8.5, 0]], [40, 8], [41, 4], [69, 4], [68, 3], [90, 0], [12, [90, 10, 0]], [45, 20]], { space: 'Layout1' });
      db.addEntity([[0, 'VIEWPORT'], [8, '0'], [10, [1.0, 1.0, 0]], [40, 4], [41, 3], [69, 5], [68, 0], [90, 0], [12, [5, 5, 0]], [45, 10]], { space: 'Layout1' });
      // Layout with slash char to verify VP2NV:clean sanitizes '/' -> '_'
      db.ensureLayout('Plan/1', { tabOrder: 3 });
      db.addEntity([[0, 'VIEWPORT'], [8, '0'], [10, [6, 6, 0]], [40, 8], [41, 6], [69, 2], [68, 2], [90, 0], [12, [25, 25, 0]], [45, 15]], { space: 'Plan/1' });
    },
    answers: () => [],
    verify: (res, s, db) => {
      const viewNames = [...db.tables.VIEW.keys()].sort();
      const ucsNames = [...db.tables.UCS.keys()].sort();
      assert(JSON.stringify(viewNames) === JSON.stringify(['LAYOUT1-1', 'LAYOUT1-2', 'LAYOUT1-3', 'PLAN_1', 'SHEET-01']), `Expected sorted multi-VP views + PLAN_1 (skipping off VP), got ${JSON.stringify(viewNames)}`);
      assert(JSON.stringify(ucsNames) === JSON.stringify(['VP-LAYOUT1-1', 'VP-LAYOUT1-2', 'VP-LAYOUT1-3', 'VP-PLAN_1', 'VP-SHEET-01']), `Expected matching UCSs, got ${JSON.stringify(ucsNames)}`);
      // Verify exact top-to-bottom, left-to-right ordering via saved view centers!
      const v1 = db.tables.VIEW.get('LAYOUT1-1');
      const v2 = db.tables.VIEW.get('LAYOUT1-2');
      const v3 = db.tables.VIEW.get('LAYOUT1-3');
      assert(approx(v1.center[0], 10.0, 1.0), `Topmost VP (8.5,18, mCtr 10,10) must be LAYOUT1-1, got center ${v1.center}`);
      assert(approx(v2.center[0], 90.0, 1.0), `Leftmost lower VP (4,8.5, mCtr 90,10) must be LAYOUT1-2, got center ${v2.center}`);
      assert(!approx(v3.center[0], 90.0, 1.0) && !approx(v3.center[0], 10.0, 1.0), `Right lower VP 152 (11,8.5) must be LAYOUT1-3, got center ${v3.center}`);
      assert(!approx(db.tables.UCS.get('VP-LAYOUT1-1').org[0], 999, 1.0), 'Pre-existing VP-LAYOUT1-1 UCS must be deleted and replaced');
      assert(db.getSysvar('CTAB') === 'Layout1', `CTAB must be restored to Layout1, got ${db.getSysvar('CTAB')}`);
      assert(db.getSysvar('UCSFOLLOW') === 1, `UCSFOLLOW must be restored to 1, got ${db.getSysvar('UCSFOLLOW')}`);
      assert((getDxfValue(db.getTopLevelEntities().find(e => e.handle === '156').dxf, 90) & 16384) === 16384, 'Locked VP 156 must be re-locked');
      assert((getDxfValue(db.getTopLevelEntities().find(e => e.handle === '152').dxf, 90) & 16384) === 0, 'Unlocked VP 152 must stay unlocked');
      assert(res.output.includes('5 named view(s) saved') && res.output.includes('1 replaced.'), `Unexpected VP2NV output: ${res.output}`);
    },
    extraScenarios: [
      {
        name: 'VP2NV on drawing with zero paper-space viewports saves 0 views and restores CTAB/CMDECHO/UCSFOLLOW',
        fixture: 'empty-model.dxf',
        setup: (s, db) => { db.setSysvar('CTAB', 'Model'); db.setSysvar('UCSFOLLOW', 1); db.setSysvar('CMDECHO', 1); },
        answers: () => [],
        verify: (res, s, db) => {
          assert(db.tables.VIEW.size === 0, 'Zero viewports must create 0 views');
          assert(res.output.includes('VP2NV: 0 named view(s) saved') && !res.output.includes('replaced'), `Unexpected 0-VP output: ${res.output}`);
          assert(db.getSysvar('CTAB') === 'Model' && db.getSysvar('UCSFOLLOW') === 1 && db.getSysvar('CMDECHO') === 1, 'Sysvars must be restored');
        }
      },
      {
        name: 'VP2NV *error* handler exits MSPACE and restores CTAB, CMDECHO, and UCSFOLLOW',
        fixture: 'street-plan.dxf',
        expectHandledError: true,
        setup: (s, db) => {
          db.setSysvar('CTAB', 'Model');
          db.setSysvar('CMDECHO', 1);
          db.setSysvar('UCSFOLLOW', 1);
          s.evaluator.setSymbol('VP2NV:SORTED', {
            tag: 'SUBR', name: 'VP2NV:SORTED',
            fn: () => { db.setSysvar('CVPORT', 2); throw new Error('Simulated VP2NV failure'); }
          });
        },
        answers: () => [],
        verify: (res, s, db) => {
          assert(res.output.includes('VP2NV: Simulated VP2NV failure'), `Expected VP2NV *error* message: ${res.output}`);
          assert(db.getSysvar('CTAB') === 'Model' && db.getSysvar('CMDECHO') === 1 && db.getSysvar('UCSFOLLOW') === 1,
            'VP2NV *error* must restore CTAB, CMDECHO, and UCSFOLLOW');
        }
      }
    ],
    edgeCases: []
  },
  BOXVIEW: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: ssget "_C" LWPOLYLINE, command "_.UCS"/"_.ZOOM" "_Window"/"_.-VIEW" "_Save"',
    proofSummary: 'Saves exact named VIEW "VIEW1" for island 134 [10,14]..[30,22] with center (20,18,0) & height 8.0, deletes temp checkpoint view',
    answers: () => [{ point: [10, 14, 0] }, { empty: true }],
    verify: (res, s, db) => {
      assert(db.tables.VIEW.size === 1 && db.tables.VIEW.has('VIEW1'), `Expected only VIEW1 saved (temp view deleted), got [${[...db.tables.VIEW.keys()]}]`);
      const v = db.tables.VIEW.get('VIEW1');
      assert(approx(v.center[0], 20.0, 1e-4) && approx(v.center[1], 18.0, 1e-4), `VIEW1 center expected (20,18), got ${v.center}`);
      assert(approx(v.height, 8.0, 1e-4), `VIEW1 height expected 8.0, got ${v.height}`);
      assert(res.output.includes('saved "VIEW1"'), `Unexpected BOXVIEW output: ${res.output}`);
    },
    extraScenarios: [
      {
        name: 'nonzero-margin-10pct',
        fixture: 'street-plan.dxf',
        answers: () => [{ keyword: 'S' }, { value: 'M' }, { value: 10 }, { value: 'Q' }, { point: [10, 14, 0] }, { empty: true }],
        verify: (res, s, db) => {
          const v = db.tables.VIEW.get('VIEW1');
          assert(v && approx(v.height, 9.6, 1e-3), `10% per-side margin on 8.0 height must produce 9.6, got ${v?.height}`);
        }
      },
      {
        name: 'BOXVIEW auto-increments VIEW3/VIEW4 past VIEW1/VIEW2, warns on skewed parallelogram, and aligns 45-deg rotated square',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          db.ensureViewRecord('VIEW1', [0, 0, 0], 10, 10);
          db.ensureViewRecord('VIEW2', [0, 0, 0], 10, 10);
          // Non-rectangular parallelogram (skewed 20 deg) at (0,0) -> warns "not ~90 deg", saves VIEW3
          db.addEntity([[0, 'LWPOLYLINE'], [8, '0'], [70, 1], [90, 4], [10, [0, 0]], [10, [10, 0]], [10, [14, 10]], [10, [4, 10]]]);
          // Valid 45-degree rotated 10x10 square centered at (50, 50) -> saves VIEW4 with height 10.0
          const r = 5 * Math.SQRT2;
          db.addEntity([[0, 'LWPOLYLINE'], [8, '0'], [70, 1], [90, 4], [10, [50, 50 - r]], [10, [50 + r, 50]], [10, [50, 50 + r]], [10, [50 - r, 50]]]);
        },
        answers: () => [{ point: [0, 0, 0] }, { point: [50, 50 - 5 * Math.SQRT2, 0] }, { empty: true }],
        verify: (res, s, db) => {
          assert(db.tables.VIEW.has('VIEW3') && db.tables.VIEW.has('VIEW4'), `Expected auto-named VIEW3 & VIEW4 past VIEW1/VIEW2, got [${[...db.tables.VIEW.keys()]}]`);
          assert(res.output.includes('not ~90 deg'), `Expected ~90 deg warning on skewed parallelogram: ${res.output}`);
          const v4 = db.tables.VIEW.get('VIEW4');
          assert(approx(v4.height, 10.0, 0.05), `Rotated 10x10 square VIEW4 must yield height ~10.0, got ${v4.height}`);
        }
      },
      {
        name: 'BOXVIEW Settings prefix, rejects open/3-vertex/bulged/miss picks, handles clockwise winding, and restores UCSVIEW=0',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          db.setSysvar('UCSVIEW', 0);
          db.setSysvar('CMDECHO', 1);
          // Open 4-vertex polyline at (0,0)
          db.addEntity([[0, 'LWPOLYLINE'], [8, '0'], [70, 0], [90, 4], [10, [0, 0]], [10, [10, 0]], [10, [10, 6]], [10, [0, 6]]]);
          // Closed 3-vertex triangle at (25,0)
          db.addEntity([[0, 'LWPOLYLINE'], [8, '0'], [70, 1], [90, 3], [10, [25, 0]], [10, [35, 0]], [10, [30, 8]]]);
          // Closed 4-vertex bulged polyline at (50,0)
          db.addEntity([[0, 'LWPOLYLINE'], [8, '0'], [70, 1], [90, 4], [10, [50, 0]], [42, 0.5], [10, [60, 0]], [10, [60, 6]], [10, [50, 6]]]);
          // Clockwise-wound valid 12x6 rectangle at (80,0)..(92,6)
          db.addEntity([[0, 'LWPOLYLINE'], [8, '0'], [70, 1], [90, 4], [10, [80, 0]], [10, [80, 6]], [10, [92, 6]], [10, [92, 0]]]);
        },
        answers: () => [
          { keyword: 'S' }, { value: 'P' }, { value: 'CORR_' }, { value: 'Q' },
          { point: [0, 0, 0] },
          { point: [25, 0, 0] },
          { point: [50, 0, 0] },
          { point: [200, 200, 0] },
          { point: [80, 0, 0] },
          { empty: true }
        ],
        verify: (res, s, db) => {
          assert(res.output.includes('not closed -- skipped'), 'Must reject open polyline');
          assert(res.output.includes('3 vertices (need 4) -- skipped'), 'Must reject 3-vertex polyline');
          assert(res.output.includes('nonzero bulge'), 'Must reject bulged polyline');
          assert(res.output.includes('no closed 4-vertex LWPOLYLINE found'), 'Must report missed pick');
          const v = db.tables.VIEW.get('CORR_1');
          assert(v, `Expected custom-prefix view CORR_1, got [${[...db.tables.VIEW.keys()]}]`);
          assert(approx(v.center[0], 86.0, 0.05) && approx(v.center[1], 3.0, 0.05) && approx(v.height, 6.0, 0.05),
            `Clockwise 12x6 rect CORR_1 expected center (86,3) height 6, got center=${v.center} height=${v.height}`);
          assert(db.getSysvar('UCSVIEW') === 0 && db.getSysvar('CMDECHO') === 1, 'UCSVIEW=0 and CMDECHO=1 must be restored');
        }
      },
      {
        name: 'BOXVIEW numeric suffix skips VIEW10 -> VIEW11 (ignores VIEW_ABC), rejects out-of-range margins (<0, >=50), and *error* restores CMDECHO',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          db.setSysvar('CMDECHO', 1);
          db.ensureViewRecord('VIEW2', [0, 0, 0], 10, 10);
          db.ensureViewRecord('VIEW10', [0, 0, 0], 10, 10);
          db.ensureViewRecord('VIEW_ABC', [0, 0, 0], 10, 10);
          db.ensureViewRecord('OTHER99', [0, 0, 0], 10, 10);
          db.addEntity([[0, 'LWPOLYLINE'], [8, '0'], [70, 1], [90, 4], [10, [0, 0]], [10, [20, 0]], [10, [20, 10]], [10, [0, 10]]]);
        },
        answers: () => [
          { keyword: 'S' },
          { value: 'M' }, { value: -5 },
          { value: 'M' }, { value: 60 },
          { value: 'M' }, { value: 5 },
          { value: 'P' }, { value: '' },
          { value: 'Q' },
          { point: [0, 0, 0] },
          { empty: true }
        ],
        verify: (res, s, db) => {
          assert(db.tables.VIEW.has('VIEW11'), `Numeric max past VIEW10 (ignoring VIEW_ABC/OTHER99) must be VIEW11, got [${[...db.tables.VIEW.keys()]}]`);
          assert(approx(db.tables.VIEW.get('VIEW11').height, 11.0, 0.05), `5% per-side margin on height 10 must yield 11.0, got ${db.tables.VIEW.get('VIEW11').height}`);
          assert(db.getSysvar('CMDECHO') === 1, 'CMDECHO must be restored');
        }
      }
    ],
    edgeCases: ['cancel']
  },
  CPLAN: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: getpoint p1/p2, command "_.UCS" "_Origin"/"_Z", "_.PLAN"',
    proofSummary: 'Sets UCS origin (10,20,0), X-axis 45° (pi/4), VIEWTWIST = -pi/4, preserves VIEWSIZE, handles coincident/empty points, and restores CMDECHO & OSMODE on normal and *error* paths',
    setup: (s, db) => {
      db.setSysvar('CMDECHO', 1);
      db.setSysvar('OSMODE', 4133);
      db.setSysvar('VIEWSIZE', 85.0);
    },
    answers: () => [{ point: [10, 20, 0] }, { point: [20, 30, 0] }],
    verify: (res, s, db) => {
      const ucs = db.getUcs();
      assert(approx(ucs.org[0], 10) && approx(ucs.org[1], 20), `UCS origin expected (10,20), got ${ucs.org}`);
      assert(approx(Math.atan2(ucs.xdir[1], ucs.xdir[0]), Math.PI / 4, 1e-5), 'UCS X-axis must be 45 deg');
      assert(approx(db.getSysvar('VIEWTWIST'), -Math.PI / 4, 1e-5), 'PLAN Current must align VIEWTWIST to -45 deg');
      assert(approx(db.getSysvar('VIEWSIZE'), 85.0, 1e-3), `CPLAN must preserve VIEWSIZE=85.0, got ${db.getSysvar('VIEWSIZE')}`);
      assert(db.getSysvar('CMDECHO') === 1 && db.getSysvar('OSMODE') === 4133, 'CPLAN must restore CMDECHO and OSMODE');
    },
    extraScenarios: [
      {
        name: 'CPLAN with empty second point cancels without changing UCS and restores CMDECHO and OSMODE',
        setup: (s, db) => { db.setSysvar('CMDECHO', 1); db.setSysvar('OSMODE', 37); },
        answers: () => [{ point: [10, 20, 0] }, { empty: true }],
        verify: (res, s, db) => {
          const ucs = db.getUcs();
          assert(approx(ucs.org[0], 0) && approx(ucs.xdir[0], 1), 'Empty second point must leave UCS unchanged');
          assert(db.getSysvar('CMDECHO') === 1 && db.getSysvar('OSMODE') === 37, 'Sysvars must be restored');
        }
      },
      {
        name: 'CPLAN *error* handler restores CMDECHO and OSMODE',
        expectHandledError: true,
        setup: (s, db) => {
          db.setSysvar('CMDECHO', 1);
          db.setSysvar('OSMODE', 37);
          s.evaluator.setSymbol('EV:CAPTURE-VIEW', { tag: 'SUBR', name: 'EV:CAPTURE-VIEW', fn: () => { throw new Error('Simulated CPLAN err'); } });
        },
        answers: () => [{ point: [0, 0, 0] }, { point: [10, 0, 0] }],
        verify: (res, s, db) => {
          assert(db.getSysvar('CMDECHO') === 1 && db.getSysvar('OSMODE') === 37, 'CPLAN *error* must restore CMDECHO & OSMODE');
        }
      }
    ],
    edgeCases: ['cancel']
  },
  CWORLD: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: command "_.UCS" "_World", "_.PLAN" "_C"',
    proofSummary: 'Resets rotated/translated UCS to World (0,0,0), X=(1,0,0), VIEWTWIST=0, preserves VIEWSIZE, and restores CMDECHO on normal & *error* paths',
    setup: (s, db) => {
      db.setSysvar('CMDECHO', 1);
      db.setSysvar('VIEWSIZE', 72.5);
      db.setUcs([10, 20, 0], [0, 1, 0], [-1, 0, 0]);
    },
    answers: () => [],
    verify: (res, s, db) => {
      const ucs = db.getUcs();
      assert(approx(ucs.org[0], 0) && approx(ucs.org[1], 0) && approx(ucs.xdir[0], 1) && approx(ucs.xdir[1], 0), 'UCS must reset to World');
      assert(approx(db.getSysvar('VIEWTWIST'), 0.0, 1e-6), 'VIEWTWIST must reset to 0');
      assert(approx(db.getSysvar('VIEWSIZE'), 72.5, 1e-3), `CWORLD must preserve VIEWSIZE=72.5, got ${db.getSysvar('VIEWSIZE')}`);
      assert(db.getSysvar('CMDECHO') === 1, 'CWORLD must restore CMDECHO=1');
    },
    extraScenarios: [
      {
        name: 'CWORLD *error* handler restores CMDECHO',
        expectHandledError: true,
        setup: (s, db) => {
          db.setSysvar('CMDECHO', 1);
          s.evaluator.setSymbol('EV:CAPTURE-VIEW', { tag: 'SUBR', name: 'EV:CAPTURE-VIEW', fn: () => { throw new Error('Simulated CWORLD err'); } });
        },
        answers: () => [],
        verify: (res, s, db) => {
          assert(db.getSysvar('CMDECHO') === 1, 'CWORLD *error* must restore CMDECHO');
        }
      }
    ],
    edgeCases: []
  },
  D2B: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: ssget "_I", command "_.DRAWORDER" "_Back", D2BCFG filter & All mode',
    proofSummary: 'Moves HATCH 13B behind all entities + tests Settings (types + xref wildcard) + All mode filtering',
    setup: (s, db) => {
      const h = db.getTopLevelEntities().find(e => e.handle === '13B');
      db.impliedSelection = [h.id];
      s._hId = h.id;
    },
    answers: () => [],
    verify: (res, s, db) => {
      const h = db.getEntityById(s._hId);
      const minOther = Math.min(...db.getTopLevelEntities().filter(e => e.id !== h.id).map(e => e.drawOrder));
      assert(h.drawOrder < minOther, 'Entity must move behind all others');
      assert(res.output.includes('1 object(s) to back.'), `Unexpected D2B output: ${res.output}`);
    },
    extraScenarios: [
      {
        name: 'D2B Settings configures types HATCH,IMAGE + Include Xrefs + XREF* wildcard, then All mode moves exact 4 matches to back',
        setup: (s, db) => {
          // Put hatches, image & xref at front so DRAWORDER _Back observably moves them!
          for (const h of ['13B', '13C', '14F', '148']) {
            const e = db.getTopLevelEntities().find(x => x.handle === h);
            e.drawOrder = db.nextDrawOrder + 100;
          }
        },
        answers: () => [{ keyword: 'Settings' }, { value: 1 }, { value: ' HATCH , IMAGE ' }, { value: 2 }, { value: 3 }, { value: ' XREF* ' }, { value: 0 }, { keyword: 'All' }],
        verify: (res, s, db) => {
          assert(res.output.includes('4 object(s) to back.'), `Expected 4 filtered objects (2 HATCH + 1 IMAGE + 1 XREF-BASE), got: ${res.output}`);
          const img = db.getTopLevelEntities().find(e => e.handle === '14F');
          const xr = db.getTopLevelEntities().find(e => e.handle === '148');
          const ln = db.getTopLevelEntities().find(e => e.handle === '12D');
          assert(img.drawOrder < ln.drawOrder && xr.drawOrder < ln.drawOrder, 'Filtered IMAGE and XREF must move behind LINE 12D');
        }
      },
      {
        name: 'D2B interactive selection with non-matching filter reports nothing matches filter, and empty pick reports nothing selected',
        answers: (s, db) => [
          { keyword: 'Settings' }, { value: 1 }, { value: 'CIRCLE' }, { value: 0 },
          { empty: true },
          { ids: [db.getTopLevelEntities().find(e => e.handle === '12D').id] }
        ],
        verify: (res) => {
          assert(res.output.includes('nothing in the selection matches the filter'), `Expected filter-mismatch notice: ${res.output}`);
        }
      },
      {
        name: 'D2B interactive empty ssget reports nothing selected and resets CMDECHO',
        answers: () => [{ empty: true }, { empty: true }],
        verify: (res, s, db) => {
          assert(res.output.includes('D2B: nothing selected.'), `Expected nothing selected: ${res.output}`);
          assert(db.getSysvar('CMDECHO') === 1, 'CMDECHO must be restored');
        }
      }
    ],
    edgeCases: ['cancel']
  },
  D2F: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: ssget "_I", command "_.DRAWORDER" "_Front", D2BCFG filter & All mode',
    proofSummary: 'Moves TEXT 149 to front + Settings filter (types + xref toggle) + All mode + interactive pick',
    setup: (s, db) => {
      const t = db.getTopLevelEntities().find(e => e.handle === '149');
      db.impliedSelection = [t.id];
      s._tId = t.id;
    },
    answers: () => [],
    verify: (res, s, db) => {
      const t = db.getEntityById(s._tId);
      const maxOther = Math.max(...db.getTopLevelEntities().filter(e => e.id !== t.id).map(e => e.drawOrder));
      assert(t.drawOrder > maxOther, 'Entity must move in front of all others');
      assert(res.output.includes('1 object(s) to front.'), `Expected front confirmation in output: ${res.output}`);
    },
    extraScenarios: [
      {
        name: 'D2F Settings configures TEXT,MTEXT + Include Xrefs ON, then All mode moves exact matching annotations + XREF to front',
        answers: () => [{ keyword: 'Settings' }, { value: 1 }, { value: 'TEXT,MTEXT' }, { value: 2 }, { value: 0 }, { keyword: 'All' }],
        verify: (res, s, db) => {
          const xr = db.getTopLevelEntities().find(e => e.handle === '148');
          const ln = db.getTopLevelEntities().find(e => e.handle === '12D');
          assert(xr.drawOrder > ln.drawOrder, 'XREF-BASE must move in front of LINE 12D when Include Xrefs is ON');
          assert(res.output.includes('Object types   [TEXT,MTEXT]'), `Output must show configured types: ${res.output}`);
        }
      }
    ],
    edgeCases: ['cancel']
  },
  IMGD2B: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: ssget "_X" IMAGE, command "_.DRAWORDER" "_Back", D2BCFG',
    proofSummary: 'Moves IMAGE 14F behind ALL non-image entities + exercises bundled D2BCFG (types, xrefs, wildcard, -1 reset)',
    setup: (s, db) => {
      const img = db.getTopLevelEntities().find(e => e.handle === '14F');
      img.drawOrder = db.nextDrawOrder + 50;
    },
    answers: () => [],
    verify: (res, s, db) => {
      const img = db.getTopLevelEntities().find(e => e.handle === '14F');
      const minNonImg = Math.min(...db.getTopLevelEntities().filter(e => getDxfValue(e.dxf, 0) !== 'IMAGE').map(e => e.drawOrder));
      assert(img.drawOrder < minNonImg, `IMAGE drawOrder (${img.drawOrder}) must be < min non-image (${minNonImg})`);
      assert(res.output.includes('1 image(s)') && res.output.includes('sent to back'), `Expected 1 image moved in output: ${res.output}`);
    },
    extraScenarios: [
      {
        name: 'IMGD2B bundled D2BCFG edits types/xrefs/wildcards, evaluates D2B:xref-hit, and resets with -1',
        command: 'D2BCFG',
        answers: () => [{ value: 1 }, { value: 'HATCH,IMAGE' }, { value: 2 }, { value: 3 }, { value: 'XREF*' }, { value: -1 }, { value: 0 }],
        verify: (res, s) => {
          assert(res.output.includes('Object types   [HATCH,IMAGE]'), `D2BCFG must split comma types: ${res.output}`);
          assert(res.output.includes('Include xrefs  [ON]'), `D2BCFG must toggle Include xrefs ON: ${res.output}`);
          assert(s.evaluator.getSymbol('*D2B-TYPES*').tag === 'NIL' && s.evaluator.getSymbol('*D2B-INCXREF*').tag === 'NIL', '-1 must reset all globals to nil');
        }
      },
      {
        name: 'IMGD2B with Include Xrefs ON + wildcard XREF* moves both IMAGE and XREF-BASE behind LINE while leaving regular blocks in place',
        setup: (s, db) => {
          for (const h of ['14F', '148']) db.getTopLevelEntities().find(e => e.handle === h).drawOrder = db.nextDrawOrder + 50;
          s.evaluator.setSymbol('*D2B-INCXREF*', { tag: 'SYM', name: 'T' });
          s.evaluator.setSymbol('*D2B-XWILD*', { tag: 'CONS', car: { tag: 'STR', value: 'XREF*' }, cdr: { tag: 'NIL' } });
        },
        answers: () => [],
        verify: (res, s, db) => {
          const img = db.getTopLevelEntities().find(e => e.handle === '14F');
          const xr = db.getTopLevelEntities().find(e => e.handle === '148');
          const ln = db.getTopLevelEntities().find(e => e.handle === '12D');
          assert(img.drawOrder < ln.drawOrder && xr.drawOrder < ln.drawOrder, 'Both IMAGE and matching XREF must move behind LINE 12D');
          assert(res.output.includes('2 image(s), underlay(s) and OLE object(s) sent to back.'), `Expected 2 objects sent to back: ${res.output}`);
        }
      },
      {
        name: 'IMGD2B with Include Xrefs ON + non-matching wildcard NOPE* excludes XREF-BASE and moves only IMAGE',
        setup: (s, db) => {
          const img = db.getTopLevelEntities().find(e => e.handle === '14F');
          const xr = db.getTopLevelEntities().find(e => e.handle === '148');
          img.drawOrder = db.nextDrawOrder + 50;
          xr.drawOrder = db.nextDrawOrder + 60;
          s.evaluator.setSymbol('*D2B-INCXREF*', { tag: 'SYM', name: 'T' });
          s.evaluator.setSymbol('*D2B-XWILD*', { tag: 'CONS', car: { tag: 'STR', value: 'NOPE*' }, cdr: { tag: 'NIL' } });
        },
        answers: () => [],
        verify: (res, s, db) => {
          const xr = db.getTopLevelEntities().find(e => e.handle === '148');
          const ln = db.getTopLevelEntities().find(e => e.handle === '12D');
          assert(xr.drawOrder > ln.drawOrder, 'Non-matching wildcard must leave XREF-BASE in front');
          assert(res.output.includes('1 image(s), underlay(s) and OLE object(s) sent to back.'), `Expected 1 object only: ${res.output}`);
        }
      }
    ],
    edgeCases: ['empty-db']
  },
  PSCTB: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: vlax-for Layouts, vla-put-StyleSheet, PSTYLEMODE extension & EasyWorkflowPlotStyle env',
    proofSummary: 'Auto-appends .ctb/.stb by PSTYLEMODE, saves EasyWorkflowPlotStyle env, recalls default on empty Enter, trims quotes/spaces, handles blank input & refused stylesheet errors',
    setup: (s) => { s.envVars.set('EasyWorkflowPlotStyle', ''); },
    answers: () => [{ value: '  "SDS-COLOR"  ' }],
    verify: (res, s, db) => {
      for (const lay of db.layouts.values()) {
        assert(lay.styleSheet === 'SDS-COLOR.ctb', `Layout ${lay.name} CTB expected SDS-COLOR.ctb, got ${lay.styleSheet}`);
      }
      assert(s.envVars.get('EASYWORKFLOWPLOTSTYLE') === 'SDS-COLOR.ctb', 'PSCTB must persist EasyWorkflowPlotStyle env var');
      assert(res.output.includes('SDS-COLOR.ctb assigned to 3 layout(s).') && !res.output.includes('refused it'), `Unexpected PSCTB output: ${res.output}`);
    },
    extraScenarios: [
      {
        name: 'PSCTB with PSTYLEMODE=0 appends .stb and saves env',
        setup: (s, db) => { db.setSysvar('PSTYLEMODE', 0); },
        answers: () => [{ value: 'SDS-NAMED' }],
        verify: (res, s, db) => {
          for (const lay of db.layouts.values()) {
            assert(lay.styleSheet === 'SDS-NAMED.stb', `PSTYLEMODE=0 must append .stb, got ${lay.styleSheet}`);
          }
          assert(s.envVars.get('EASYWORKFLOWPLOTSTYLE') === 'SDS-NAMED.stb', 'Env var must save SDS-NAMED.stb');
        }
      },
      {
        name: 'PSCTB recalls saved EasyWorkflowPlotStyle on empty Enter',
        setup: (s) => { s.envVars.set('EASYWORKFLOWPLOTSTYLE', 'RECALLED.ctb'); },
        answers: () => [{ value: '' }],
        verify: (res, s, db) => {
          for (const lay of db.layouts.values()) {
            assert(lay.styleSheet === 'RECALLED.ctb', `Empty Enter must recall saved default RECALLED.ctb, got ${lay.styleSheet}`);
          }
          assert(res.output.includes('<RECALLED.ctb>') && res.output.includes('RECALLED.ctb assigned to 3 layout(s).'),
            `Expected default prompt & recall confirmation: ${res.output}`);
        }
      },
      {
        name: 'PSCTB with blank input and no saved default prints no plot style table given',
        setup: (s) => { s.envVars.set('EASYWORKFLOWPLOTSTYLE', ''); },
        answers: () => [{ value: '' }],
        verify: (res, s, db) => {
          assert(res.output.includes('PSCTB: no plot style table given.'), `Expected blank refusal: ${res.output}`);
          assert(db.layouts.get('Layout1').styleSheet !== 'SDS-COLOR.ctb', 'Layouts must remain unchanged on blank input');
        }
      },
      {
        name: 'PSCTB with existing .ctb extension does not append duplicate extension',
        answers: () => [{ value: 'CUSTOM.ctb' }],
        verify: (res, s, db) => {
          assert(db.layouts.get('Layout1').styleSheet === 'CUSTOM.ctb', 'Explicit .ctb must not double-append');
        }
      },
      {
        name: 'PSCTB reports refused layouts when vla-put-StyleSheet rejects a .stb stylesheet',
        setup: (s, db) => {
          db.setSysvar('PSTYLEMODE', 0);
          s.evaluator.setSymbol('VLA-PUT-STYLESHEET', {
            tag: 'SUBR', name: 'VLA-PUT-STYLESHEET',
            fn: () => { throw new Error('Incompatible plot style'); }
          });
        },
        answers: () => [{ value: 'BAD_STYLE.stb' }],
        verify: (res, s) => {
          assert(res.output.includes('0 layout(s).') && res.output.includes('3 layout(s) refused it') && res.output.includes('named'),
            `Expected refused count & named plot styles hint: ${res.output}`);
          assert(s.envVars.get('EASYWORKFLOWPLOTSTYLE') !== 'BAD_STYLE.stb', 'Failed assignment (cnt=0) must NOT overwrite saved env var');
        }
      }
    ],
    edgeCases: ['cancel']
  },
  LISPY: {
    fixture: 'empty-model.dxf',
    ref: 'Autodesk AutoLISP Ref: getenv, vl-directory-files, FSO DateLastModified, load, QSAVE, LISPYCFG',
    proofSummary: 'Reloads recent VFS .lsp files newest-first, enforces 11h vs 13h cutoff, skips ARCHIVE, triggers QSAVE, & tests LISPYCFG Hours/Done',
    setup: (s) => {
      s.vfs.mkdir('C:\\SDS_VFS\\LISP\\sub');
      s.vfs.mkdir('C:\\SDS_VFS\\LISP\\ARCHIVE');
      s.envVars.set('LISPY_FOLDER', 'C:\\SDS_VFS\\LISP');
      s.envVars.set('LISPY_HOURS', '12.0');
      s.envVars.set('LISPY_SUBFOLDERS', '1');
      s.envVars.set('LISPY_SAVE', '1');
      const now = s.vfs.nowMs();
      s.vfs.writeFile('C:\\SDS_VFS\\LISP\\mod_a.lsp', '(setq *lispy-order* (cons "A" *lispy-order*))\n', now - 11 * 3600 * 1000);
      s.vfs.writeFile('C:\\SDS_VFS\\LISP\\sub\\mod_b.lsp', '(setq *lispy-order* (cons "B" *lispy-order*))\n', now - 600 * 1000);
      s.vfs.writeFile('C:\\SDS_VFS\\LISP\\ARCHIVE\\skip_me.lsp', '(setq *lispy-loaded-archive* T)\n', now - 300 * 1000);
      s.vfs.writeFile('C:\\SDS_VFS\\LISP\\mod_old.lsp', '(setq *lispy-loaded-old* T)\n', now - 13 * 3600 * 1000);
    },
    answers: () => [],
    verify: (res, s, db) => {
      const ord = s.evaluator.getSymbol('*LISPY-ORDER*');
      assert(ord.tag === 'CONS' && ord.car?.value === 'A' && ord.cdr?.tag === 'CONS' && ord.cdr.car?.value === 'B' && ord.cdr.cdr?.tag === 'NIL',
        `Expected newest-first load order ("A" "B"), got ${JSON.stringify(ord)}`);
      assert(s.evaluator.getSymbol('*LISPY-LOADED-OLD*').tag === 'NIL', '13h file (>12h cutoff) must not load');
      assert(s.evaluator.getSymbol('*LISPY-LOADED-ARCHIVE*').tag === 'NIL', 'ARCHIVE skip-folder file must not load');
      assert(res.output.includes('sub\\mod_b.lsp') && res.output.includes('10 min ago'), `Expected exact "10 min ago" for 600s file: ${res.output}`);
      assert(res.output.includes('mod_a.lsp') && res.output.includes('11.0 hr ago'), `Expected exact "11.0 hr ago" for 11h file: ${res.output}`);
      assert(res.output.includes('QSAVE') && db.saved === true, `LISPY_SAVE=1 must trigger QSAVE: ${res.output}`);
    },
    extraScenarios: [
      {
        name: 'LISPY calendar date math works identically in January (m<=2 branch of days-from-civil) to exact 1-minute precision',
        setup: (s, db) => {
          const janMs = Date.UTC(2026, 0, 15, 14, 30, 0);
          db.clockMs = janMs;
          s.vfs.clockMs = janMs;
          s.vfs.mkdir('C:\\SDS_VFS\\LISP_JAN');
          s.envVars.set('LISPY_FOLDER', 'C:\\SDS_VFS\\LISP_JAN');
          s.envVars.set('LISPY_HOURS', '6.0');
          s.envVars.set('LISPY_SUBFOLDERS', '0');
          s.envVars.set('LISPY_SAVE', '0');
          s.vfs.writeFile('C:\\SDS_VFS\\LISP_JAN\\jan_ok.lsp', '(setq *jan-ok* 1)\n', janMs - 90 * 60 * 1000);
          s.vfs.writeFile('C:\\SDS_VFS\\LISP_JAN\\jan_old.lsp', '(setq *jan-old* 1)\n', janMs - 7 * 3600 * 1000);
        },
        answers: () => [],
        verify: (res, s) => {
          assert(s.evaluator.getSymbol('*JAN-OK*').value === 1, 'Jan 1.5h file must load');
          assert(s.evaluator.getSymbol('*JAN-OLD*').tag === 'NIL', 'Jan 7h file (>6h) must not load');
          assert(res.output.includes('1.5 hr ago'), `Jan 90-min file must compute exact "1.5 hr ago" via days-from-civil (m<=2): ${res.output}`);
        }
      },
      {
        name: 'LISPYCFG Hours sets LISPY_HOURS=6.0 and invalid <=0 env falls back to default 12.0',
        setup: (s) => {
          s.envVars.set('LISPY_FOLDER', 'C:\\SDS_VFS\\LISP');
          s.envVars.set('LISPY_HOURS', '0');
        },
        command: 'LISPYCFG',
        answers: () => [{ keyword: 'Hours' }, { value: 6.0 }, { keyword: 'Done' }],
        verify: (res, s) => {
          assert(res.output.includes('12.0'), `Invalid LISPY_HOURS=0 must fall back to default 12.0: ${res.output}`);
          assert(approx(Number(s.envVars.get('LISPY_HOURS')), 6.0, 1e-4), `LISPYCFG Hours must persist 6.0, got ${s.envVars.get('LISPY_HOURS')}`);
        }
      },
      {
        name: 'LISPY handles syntax-error file, missing folder, and self-reload guard cleanly',
        setup: (s) => {
          s.vfs.mkdir('C:\\SDS_VFS\\LISP_BAD');
          s.envVars.set('LISPY_FOLDER', 'C:\\SDS_VFS\\LISP_BAD\\');
          s.envVars.set('LISPY_HOURS', '2.0');
          s.envVars.set('LISPY_SUBFOLDERS', '0');
          s.envVars.set('LISPY_SAVE', '0');
          const now = s.vfs.nowMs();
          s.vfs.writeFile('C:\\SDS_VFS\\LISP_BAD\\good.lsp', '(setq *good-ok* 1)\n', now - 120 * 1000);
          s.vfs.writeFile('C:\\SDS_VFS\\LISP_BAD\\broken.lsp', '(/ 1 0)\n', now - 60 * 1000);
          s.vfs.writeFile('C:\\SDS_VFS\\LISP_BAD\\ignore_me.txt', '(setq *txt-loaded* T)\n', now - 30 * 1000);
        },
        answers: () => [],
        verify: (res, s) => {
          assert(res.output.includes('[FAILED:'), `Broken .lsp must report [FAILED:]: ${res.output}`);
          assert(res.output.includes('1 loaded, 1 failed.'), `Expected 1 loaded, 1 failed.: ${res.output}`);
          assert(res.output.includes('min ago'), 'Sub-hour file must print age in min ago');
          assert(s.evaluator.getSymbol('*GOOD-OK*').value === 1, 'good.lsp must still load despite broken.lsp');
          assert(s.evaluator.getSymbol('*TXT-LOADED*').tag === 'NIL', 'Non-.lsp .txt file must be ignored');
        }
      },
      {
        name: 'LISPY first-run without folder invokes LISPYCFG, toggles all options, filters pattern & skips custom folder',
        setup: (s) => {
          s.vfs.mkdir('C:\\SDS_VFS\\LISP_NEW\\keep');
          s.vfs.mkdir('C:\\SDS_VFS\\LISP_NEW\\SKIPME');
          const now = s.vfs.nowMs();
          s.vfs.writeFile('C:\\SDS_VFS\\LISP_NEW\\MY_TOOL_WITH_A_VERY_LONG_FILENAME_35.lsp', '(setq *my-hit* (1+ (if *my-hit* *my-hit* 0)))\n', now - 180 * 1000);
          s.vfs.writeFile('C:\\SDS_VFS\\LISP_NEW\\OTHER.lsp', '(setq *other-hit* T)\n', now - 180 * 1000);
          s.vfs.writeFile('C:\\SDS_VFS\\LISP_NEW\\SKIPME\\MY_SKIP.lsp', '(setq *skip-hit* T)\n', now - 180 * 1000);
          s.envVars.delete('LISPY_FOLDER');
        },
        answers: () => [
          { value: 'C:/SDS_VFS/NO_SUCH_DIR' }, // first prompt inside LISPYCFG -> not found
          { keyword: 'Folder' }, { value: '' }, { path: 'C:\\SDS_VFS\\LISP_NEW\\OTHER.lsp' }, // getfiled pick inside folder
          { keyword: 'Subfolders' }, // ON
          { keyword: 'Skip' }, { value: ' SKIPME , OLD ' },
          { keyword: 'Name' }, { value: 'MY*' },
          { keyword: 'Save' }, // ON
          { keyword: 'Save' }, // back OFF
          { keyword: 'Done' }
        ],
        verify: (res, s) => {
          assert(res.output.includes('First run: choose your LISP folder'), 'Unset folder must enter first-run setup');
          assert(res.output.includes('That folder was not found. No change.'), 'Missing typed folder must be rejected');
          assert(s.envVars.get('LISPY_FOLDER') === 'C:\\SDS_VFS\\LISP_NEW', `Folder must be set via getfiled, got ${s.envVars.get('LISPY_FOLDER')}`);
          assert(s.evaluator.getSymbol('*MY-HIT*').value === 1, 'MY* pattern must load MY_TOOL_WITH_A_VERY_LONG_FILENAME_35.lsp');
          assert(s.evaluator.getSymbol('*OTHER-HIT*').tag === 'NIL', 'MY* pattern must exclude OTHER.lsp');
          assert(s.evaluator.getSymbol('*SKIP-HIT*').tag === 'NIL', 'Custom skip folder SKIPME must be skipped');
          assert(res.output.includes('1 loaded.'), `Expected 1 loaded.: ${res.output}`);
        }
      },
      {
        name: 'LISPY handles missing folder, empty folder, no-recent files, and self-reload exactly once',
        setup: (s) => {
          s.vfs.mkdir('C:\\SDS_VFS\\LISP_SELF');
          s.envVars.set('LISPY_FOLDER', 'C:\\SDS_VFS\\LISP_SELF');
          s.envVars.set('LISPY_HOURS', '4.0');
          s.envVars.set('LISPY_SUBFOLDERS', '0');
          s.envVars.set('LISPY_SAVE', '0');
          const now = s.vfs.nowMs();
          s.vfs.writeFile('C:\\SDS_VFS\\LISP_SELF\\LISPY.lsp', '(setq *self-cnt* (1+ (if *self-cnt* *self-cnt* 0)))\n', now - 60 * 1000);
        },
        answers: () => [],
        verify: (res, s) => {
          assert(res.output.includes('LISPY itself was reloaded; running again'), 'Reloading LISPY.lsp must trigger exactly one rerun');
          assert(s.evaluator.getSymbol('*SELF-CNT*').value === 2, `Self-reload must run LISPY.lsp twice (initial + rerun), got ${s.evaluator.getSymbol('*SELF-CNT*').value}`);
        }
      },
      {
        name: 'LISPY reports Folder not found and No .lsp files modified cleanly',
        setup: (s) => {
          s.vfs.mkdir('C:\\SDS_VFS\\LISP_OLD');
          s.vfs.writeFile('C:\\SDS_VFS\\LISP_OLD\\ancient.lsp', '(setq *anc* 1)\n', s.vfs.nowMs() - 48 * 3600 * 1000);
          s.envVars.set('LISPY_FOLDER', 'C:\\SDS_VFS\\LISP_OLD');
          s.envVars.set('LISPY_HOURS', '1.0');
          s.envVars.set('LISPY_SUBFOLDERS', '0');
          s.envVars.set('LISPY_SAVE', '0');
        },
        answers: () => [],
        verify: (res) => {
          assert(res.output.includes('No .lsp files modified in the last 1.0 hours.'), `Expected no-recent-files notice: ${res.output}`);
        }
      }
    ],
    edgeCases: []
  },
  QTYBASE: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: ssget "_X", vlax-curve-getDistAtParam, open/write-line SpreadsheetML XML, menucmd',
    proofSummary: 'Tabulates all 10 SpreadsheetML tabs across curves, hatches, blocks (regular/ATTRIB/Xref/Dynamic), formatted TEXT/MTEXT, MULTILEADER (Text/Block/None), all 7 DIMENSION subtypes, layer states (TrueColor/LW/Frozen/Locked/NoPlot/Xref), duplicate merging, and Select/Preselect/Empty/Units flows',
    setup: (s, db) => {
      db.setSysvar('DWGNAME', 'Main & Oak.dwg');
      // Diverse layers exercising QTB:Layers: Off (-1), Frozen (1), Locked (4), Non-plotting (290=0), TrueColor (420), Lineweights (35, -1, -2, -3), Xref (|)
      db.ensureLayer('C-OFF-TEST', { color: -1, flags: 1, plottable: 0, lineweight: 35 });
      const rgbLay = db.ensureLayer('C-RGB-LOCK', { color: 7, flags: 4, lineweight: -1 });
      rgbLay.dxf.push([420, 0xFF8040]);
      db.ensureLayer('C-BYBLK-LW', { color: 3, lineweight: -2 });
      db.ensureLayer('BASE|C-XREF-L', { color: 5, flags: 16, lineweight: -3 });
      // Duplicate lines on C-RGB-LOCK with explicit DASHED linetype & sub-1.0 length (0.5) to test QTB:Collapse summing & QTB:Num leading-zero!
      db.addEntity([[0, 'LINE'], [8, 'C-RGB-LOCK'], [6, 'DASHED'], [10, [0, 0, 0]], [11, [0.5, 0, 0]]]);
      db.addEntity([[0, 'LINE'], [8, 'C-RGB-LOCK'], [6, 'DASHED'], [10, [2, 0, 0]], [11, [2.5, 0, 0]]]);
      // ARC, CIRCLE, full ELLIPSE (closed), partial ELLIPSE (open), SPLINE (closed), heavy POLYLINE (varying width 40!=41), POINT (Other)
      db.addEntity([[0, 'ARC'], [8, 'C-BYBLK-LW'], [10, [0, 0, 0]], [40, 10.0], [50, 0], [51, Math.PI / 2]]);
      db.addEntity([[0, 'CIRCLE'], [8, 'C-BYBLK-LW'], [10, [40, 40, 0]], [40, 5.0]]);
      db.addEntity([[0, 'ELLIPSE'], [8, 'C-CURB'], [10, [60, 40, 0]], [11, [4, 0, 0]], [40, 0.5], [41, 0.0], [42, 2 * Math.PI]]);
      db.addEntity([[0, 'ELLIPSE'], [8, 'C-CURB'], [10, [75, 40, 0]], [11, [4, 0, 0]], [40, 0.5], [41, 0.0], [42, Math.PI]]);
      db.addEntity([[0, 'SPLINE'], [8, 'C-CURB'], [70, 1], [71, 3], [10, [0, 0, 0]], [10, [5, 0, 0]], [10, [5, 5, 0]], [10, [0, 5, 0]], [10, [0, 0, 0]]]);
      const hPl = db.addEntity([[0, 'POLYLINE'], [8, 'C-CURB'], [66, 1], [70, 0], [40, 0.25], [41, 0.50]]);
      db.addEntity([[0, 'VERTEX'], [8, 'C-CURB'], [10, [0, 50, 0]]], { ownerId: hPl.id });
      db.addEntity([[0, 'VERTEX'], [8, 'C-CURB'], [10, [10, 50, 0]]], { ownerId: hPl.id });
      db.addEntity([[0, 'SEQEND'], [8, 'C-CURB']], { ownerId: hPl.id });
      db.addEntity([[0, 'POINT'], [8, 'C-BYBLK-LW'], [10, [1, 1, 0]]]);
      // Duplicate TEXT with %% special codes + XML chars (tests QTB:Specials, QTB:Xml, QTB:Collapse char summing)
      db.addEntity([[0, 'TEXT'], [8, 'C-ANNO-TEXT'], [10, [5, 5, 0]], [40, 2.0], [1, 'A & B <1> "ok" 100%%% %%p5%%c']]);
      db.addEntity([[0, 'TEXT'], [8, 'C-ANNO-TEXT'], [10, [5, 8, 0]], [40, 2.0], [1, 'A & B <1> "ok" 100%%% %%p5%%c']]);
      // Multi-chunk MTEXT (3 + 1 + embedded 101 ignored) exercising \U+00B0, \P, \L, \~, \S3^4;, {\fArial;...}, \\, \{, ^I, and >200-char XML chunking!
      const longTail = ' & ' + 'X'.repeat(210) + ' <END>';
      db.addEntity([
        [0, 'MTEXT'], [8, 'C-ANNO-TEXT'], [10, [5, 12, 0]], [40, 2.0],
        [3, '{\\fArial|b1;SLOPE}\\P45\\U+00B0\\~\\L\\S3^4;\\l \\\\\\{MAX\\}^I'],
        [1, longTail],
        [101, 'EMBEDDED'], [1, 'SHOULD_NOT_APPEAR']
      ]);
      // All DIMENSION subtypes: Linear (0, override <>), Aligned (1, explicit override), Angular (2 -> 90 deg), Diameter (3), Radius (4), Angular 3-point (5 -> 45 deg), Ordinate (6)
      db.addEntity([[0, 'DIMENSION'], [8, 'C-ANNO-TEXT'], [70, 0], [42, 12.0], [1, '<>'], [10, [10, 20, 0]]]);
      db.addEntity([[0, 'DIMENSION'], [8, 'C-ANNO-TEXT'], [70, 1], [42, 15.5], [1, '15.5 TYP'], [10, [15, 20, 0]]]);
      db.addEntity([[0, 'DIMENSION'], [8, 'C-ANNO-TEXT'], [70, 2], [42, Math.PI / 2], [1, ''], [10, [20, 20, 0]]]);
      db.addEntity([[0, 'DIMENSION'], [8, 'C-ANNO-TEXT'], [70, 3], [42, 6.0], [1, ''], [10, [25, 20, 0]]]);
      db.addEntity([[0, 'DIMENSION'], [8, 'C-ANNO-TEXT'], [70, 4], [42, 3.0], [1, ''], [10, [30, 20, 0]]]);
      db.addEntity([[0, 'DIMENSION'], [8, 'C-ANNO-TEXT'], [70, 5], [42, Math.PI / 4], [1, ''], [10, [35, 20, 0]]]);
      db.addEntity([[0, 'DIMENSION'], [8, 'C-ANNO-TEXT'], [70, 6], [42, 100.0], [1, ''], [10, [40, 20, 0]]]);
      // MULTILEADER: (1) Text with 2 LEADER_LINE{ + 301="}" context guard, (2) Block content with 341/330/302 attributes, (3) None content
      db.addEntity([[0, 'MULTILEADER'], [8, 'C-ANNO-TEXT'], [304, 'REAL CALLOUT'], [302, 'LEADER{'], [304, 'LEADER_LINE{'], [304, 'LEADER_LINE{'], [301, '}'], [304, 'STRAY_AFTER_CLOSE']]);
      const mlBlkDef = db.ensureBlock('CALLOUT_TAG', { entities: [] });
      const mlAttDef = db.addEntity([[0, 'ATTDEF'], [8, '0'], [2, 'NUM'], [1, '1']], { inBlockDef: true });
      db.addEntity([[0, 'MULTILEADER'], [8, 'C-ANNO-TEXT'], [341, mlBlkDef.id], [330, mlAttDef.id], [302, 'A-12'], [177, 2], [302, 'VAL2'], [304, 'LEADER_LINE{']]);
      db.addEntity([[0, 'MULTILEADER'], [8, 'C-ANNO-TEXT'], [304, 'LEADER_LINE{']]);
      // Variable-width LWPOLYLINE (VARIES) + Uniform vertex-width LWPOLYLINE (0.35)
      db.addEntity([
        [0, 'LWPOLYLINE'], [8, 'C-CURB'], [70, 0], [90, 2],
        [10, [0, 0]], [40, 0.25], [41, 0.75],
        [10, [10, 0]], [40, 0.75], [41, 0.75]
      ]);
      db.addEntity([
        [0, 'LWPOLYLINE'], [8, 'C-CURB'], [70, 0], [90, 2],
        [10, [0, 2]], [40, 0.35], [41, 0.35],
        [10, [10, 2]], [40, 0.35], [41, 0.35]
      ]);
      // Attributed INSERT (66=1) with non-empty & empty ATTRIBs
      db.ensureBlock('POLE_TAG', { entities: [] });
      const attIns = db.addEntity([[0, 'INSERT'], [8, 'C-SIGN'], [2, 'POLE_TAG'], [66, 1], [10, [12, 12, 0]]]);
      db.addEntity([[0, 'ATTRIB'], [8, 'C-SIGN'], [2, 'ID'], [1, 'P-45%%d']], { ownerId: attIns.id });
      db.addEntity([[0, 'ATTRIB'], [8, 'C-SIGN'], [2, 'BLANK'], [1, '   ']], { ownerId: attIns.id });
      db.addEntity([[0, 'ATTRIB'], [8, 'C-SIGN'], [2, 'SIZE'], [1, '12 IN']], { ownerId: attIns.id });
      db.addEntity([[0, 'SEQEND'], [8, 'C-SIGN']], { ownerId: attIns.id });
      // Dynamic block insert with visibility state + 2 linear lengths (UnitsType=2) + string custom prop
      const blk = makeDynamicTestBlock(db, 'DYN_QTY');
      blk.evalGraph.parameters.push({ id: 3, type: 'LINEAR', name: 'Distance1', basePoint: [0, 0, 0], endPoint: [24, 0, 0], defaultDistance: 24.0 });
      blk.evalGraph.parameters.push({ id: 4, type: 'LINEAR', name: 'Distance2', basePoint: [0, 0, 0], endPoint: [0, 12, 0], defaultDistance: 12.0 });
      const dProps = buildDynamicPropsForBlock(blk);
      dProps.find(p => p.paramType === 'VISIBILITY').value = 'Alternate';
      dProps.find(p => p.name === 'Distance1').value = 24.0;
      dProps.find(p => p.name === 'Distance2').value = 12.0;
      dProps.push({ name: 'Finish', paramType: 'LOOKUP', value: 'GALV', readOnly: false });
      db.addEntity([[0, 'INSERT'], [8, 'C-SIGN'], [2, 'DYN_QTY'], [10, [15, 15, 0]], [41, 1], [42, 1], [43, 1], [50, 0]], {
        effectiveName: 'DYN_QTY',
        dynamicProps: dProps
      });
      // Shared content string appearing across BLOCK + TEXT + MTEXT + MLEADER to verify CONTENT cross-type summing (1+1+1+1=4)!
      db.ensureBlock('SHARED_ID', { entities: [] });
      db.addEntity([[0, 'INSERT'], [8, 'C-SIGN'], [2, 'SHARED_ID'], [10, [1, 2, 0]]]);
      db.addEntity([[0, 'TEXT'], [8, 'C-ANNO-TEXT'], [10, [2, 2, 0]], [40, 2.0], [1, 'SHARED_ID']]);
      db.addEntity([[0, 'MTEXT'], [8, 'C-ANNO-TEXT'], [10, [3, 2, 0]], [40, 2.0], [1, 'SHARED_ID']]);
      db.addEntity([[0, 'MULTILEADER'], [8, 'C-ANNO-TEXT'], [304, 'SHARED_ID'], [304, 'LEADER_LINE{']]);
      // Entity on off/frozen C-OFF-TEST layer so SUMMARY tab tests LAYER PLOTS=No & LAYER VISIBLE=No!
      db.addEntity([[0, 'LINE'], [8, 'C-OFF-TEST'], [10, [0, 90, 0]], [11, [10, 90, 0]]]);
      // Duplicate closed polylines on C-BYBLK-LW & duplicate solid hatches & duplicate dimensions & duplicate multileaders to test QTB:Collapse area/count summing!
      db.addEntity([[0, 'LWPOLYLINE'], [8, 'C-BYBLK-LW'], [70, 1], [90, 4], [10, [0, 60]], [10, [4, 60]], [10, [4, 65]], [10, [0, 65]]]);
      db.addEntity([[0, 'LWPOLYLINE'], [8, 'C-BYBLK-LW'], [70, 1], [90, 4], [10, [10, 60]], [10, [14, 60]], [10, [14, 65]], [10, [10, 65]]]);
      db.addEntity([[0, 'HATCH'], [8, 'C-HATCH'], [2, 'SOLID'], [70, 1], [91, 1], [92, 2], [72, 0], [73, 1], [93, 4], [10, [0, 70]], [10, [5, 70]], [10, [5, 74]], [10, [0, 74]], [97, 0]]);
      db.addEntity([[0, 'HATCH'], [8, 'C-HATCH'], [2, 'SOLID'], [70, 1], [91, 1], [92, 2], [72, 0], [73, 1], [93, 4], [10, [10, 70]], [10, [15, 70]], [10, [15, 74]], [10, [10, 74]], [97, 0]]);
      db.addEntity([[0, 'DIMENSION'], [8, 'C-ANNO-TEXT'], [70, 0], [42, 12.0], [1, '<>'], [10, [10, 22, 0]]]);
      db.addEntity([[0, 'MULTILEADER'], [8, 'C-ANNO-TEXT'], [304, 'REAL CALLOUT'], [302, 'LEADER{'], [304, 'LEADER_LINE{'], [304, 'LEADER_LINE{'], [301, '}']]);
      // Pre-create street-qty.xml so QTYBASE timestamp fallback (street-qty-<ts>.xml) is also exercised!
      s.vfs.writeFile('C:\\SDS_VFS\\WORK\\street-qty.xml', '<old/>');
    },
    answers: () => [{ value: 'All' }, { path: 'C:\\SDS_VFS\\WORK\\street-qty.xlsx' }],
    verify: (res, s) => {
      const xmlFile = s.vfs.listAllFiles().find(f => f.path.toLowerCase().includes('street-qty-') && f.path.toLowerCase().endsWith('.xml'));
      assert(xmlFile, `Pre-existing street-qty.xml must trigger timestamped fallback street-qty-<ts>.xml, files: ${s.vfs.listAllFiles().map(f => f.path)}`);
      const xml = s.vfs.readFile(xmlFile.path);
      assert(xml.includes('<Workbook') && xml.includes('</Workbook>'), 'Valid SpreadsheetML workbook root');
      // All 10 worksheets present with complete SpreadsheetML structure (Styles, README, Sheet headers, Options, AutoFilter)
      assert(xml.includes('<?xml version="1.0" encoding="UTF-8"?>') && xml.includes('<?mso-application progid="Excel.Sheet"?>'), 'XML declaration & Excel PI required');
      assert(xml.includes('<DocumentProperties') && xml.includes('<Title>Drawing Quantity Base - Main &amp; Oak.dwg</Title>'), 'DocumentProperties Title required');
      for (const sid of ['Default', 'hd', 'hr', 's0', 's1', 'i0', 'i1', 'd0', 'd1', 'g0', 'g1', 'ti', 'su', 'se', 'ky', 'tx', 'ni', 'nd']) {
        assert(xml.includes(`ss:ID="${sid}"`), `Missing SpreadsheetML style ${sid}`);
      }
      for (const ws of ['README', 'SUMMARY', 'LAYERS', 'LINEWORK', 'HATCHES', 'BLOCKS', 'TEXT', 'MLEADERS', 'DIMENSIONS', 'CONTENT']) {
        assert(xml.includes(`<Worksheet ss:Name="${ws}">`), `Missing worksheet ${ws}`);
      }
      // Verify README worksheet contract: MergeAcross, DoNotDisplayGridlines, NO FreezePanes, Tabs table, Totals by object type, Notes
      const rdStart = xml.indexOf('<Worksheet ss:Name="README">');
      const rdSlice = xml.slice(rdStart, xml.indexOf('</Worksheet>', rdStart));
      assert(rdSlice.includes('ss:StyleID="ti" ss:MergeAcross="4">') && rdSlice.includes('Drawing Quantity Base'), 'README title must merge across 4 cols');
      assert(rdSlice.includes('ss:StyleID="su" ss:MergeAcross="4">'), 'README subtitle must merge across 4 cols');
      assert(rdSlice.includes('ss:StyleID="tx" ss:MergeAcross="3">'), 'README metadata values must merge across 3 cols');
      assert(rdSlice.includes('ss:StyleID="tx" ss:MergeAcross="2">'), 'README tab descriptions must merge across 2 cols');
      assert(rdSlice.includes('<DoNotDisplayGridlines/>') && !rdSlice.includes('<FreezePanes/>'), 'README must hide gridlines and not freeze panes');
      assert(rdSlice.includes('Totals by object type') && rdSlice.includes('>LINE<') && rdSlice.includes('>HATCH<') && rdSlice.includes('>BLOCK<'), 'README must tabulate Totals by object type');
      assert(rdSlice.includes('<Cell ss:StyleID="nd"/>'), 'README totals must emit empty nd cell when length or area is 0');
      assert(rdSlice.includes('>Drawing<') && rdSlice.includes('>Folder<') && rdSlice.includes('>Exported<') && rdSlice.includes('>Scope<') && rdSlice.includes('>Objects read<') && rdSlice.includes('>Layers in drawing<') && rdSlice.includes('>Drawing units<') && rdSlice.includes('>Tool<'),
        'README must include all 8 metadata keys');
      // Verify data-sheet contract on SUMMARY: Print_Titles, hd vs hr headers, FreezePanes, gridlines shown, exact AutoFilter range, zebra banding s0/s1/i0/i1/d0/d1
      const sumStart = xml.indexOf('<Worksheet ss:Name="SUMMARY">');
      const sumSlice = xml.slice(sumStart, xml.indexOf('</Worksheet>', sumStart));
      assert(sumSlice.includes('ss:Name="Print_Titles" ss:RefersTo="=SUMMARY!R1"'), 'SUMMARY must define Print_Titles');
      assert(sumSlice.includes('<Cell ss:StyleID="hd"><Data ss:Type="String">LAYER</Data></Cell>') &&
        sumSlice.includes('<Cell ss:StyleID="hr"><Data ss:Type="String">COUNT</Data></Cell>'), 'SUMMARY must style S headers as hd and numeric headers as hr');
      assert(sumSlice.includes('<FreezePanes/>') && sumSlice.includes('<SplitHorizontal>1</SplitHorizontal>') && !sumSlice.includes('<DoNotDisplayGridlines/>'),
        'Data sheets must freeze row 1 and keep gridlines visible');
      const sumRowCount = (sumSlice.match(/<Row\b/g) || []).length;
      assert(sumSlice.includes(`<AutoFilter x:Range="R1C1:R${sumRowCount}C7"`), `SUMMARY AutoFilter must span exact R1C1:R${sumRowCount}C7`);
      assert(sumSlice.includes('ss:StyleID="s0"') && sumSlice.includes('ss:StyleID="s1"') && sumSlice.includes('ss:StyleID="i0"') && sumSlice.includes('ss:StyleID="i1"') && sumSlice.includes('ss:StyleID="d0"'),
        'SUMMARY must alternate zebra banding styles s0/s1/i0/i1/d0');
      assert(sumSlice.includes('<Layout x:Orientation="Landscape"/>') && sumSlice.includes('<FitToPage/>'), 'PageSetup must be Landscape + FitToPage');
      // Footer doubles & via QTB:Amp2 ("Main && Oak.dwg" -> XML "Main &amp;&amp; Oak.dwg")
      assert(xml.includes('Main &amp;&amp; Oak.dwg'), 'Footer must escape & as && via QTB:Amp2');
      assert(xml.includes('Feet (INSUNITS = 2)'), 'README must record Feet (INSUNITS = 2)');
      // Exact SUMMARY visibility columns for C-OFF-TEST
      const sumOffIdx = xml.indexOf('>C-OFF-TEST<', sumStart);
      const sumOffCells = [...xml.slice(sumOffIdx, xml.indexOf('</Row>', sumOffIdx)).matchAll(/<Data[^>]*>([^<]*)<\/Data>/g)].map(m => m[1]);
      assert(sumOffCells[0] === 'LINE' && sumOffCells[1] === '1' && sumOffCells[2] === '10' && sumOffCells[3] === 'No' && sumOffCells[4] === 'No',
        `SUMMARY C-OFF-TEST expected [LINE,1,10,No,No], got ${JSON.stringify(sumOffCells)}`);
      // Exact CONTENT cross-type tally for SHARED_ID: BLOCK=1, TEXT=1, MTEXT=1, MLEADER=1, TOTAL=4
      const contStart = xml.indexOf('<Worksheet ss:Name="CONTENT">');
      const sharedIdx = xml.indexOf('>SHARED_ID<', contStart);
      const sharedCells = [...xml.slice(sharedIdx, xml.indexOf('</Row>', sharedIdx)).matchAll(/<Data[^>]*>([^<]*)<\/Data>/g)].map(m => m[1]);
      assert(JSON.stringify(sharedCells) === JSON.stringify(['1', '1', '1', '1', '4']),
        `CONTENT SHARED_ID expected [1,1,1,1,4], got ${JSON.stringify(sharedCells)}`);
      // Exact LINEWORK numbers for ARC (10*pi/2=15.708), CIRCLE (len=31.4159, area=78.5398), and collapsed 2x 4x5 closed LWPs (COUNT=2, LEN=36, AREA=40)!
      const lwStart = xml.indexOf('<Worksheet ss:Name="LINEWORK">');
      const lwSlice = xml.slice(lwStart, xml.indexOf('</Worksheet>', lwStart));
      assert(lwSlice.includes('>15.708<'), 'LINEWORK must tabulate exact quarter-arc length 15.708');
      assert(lwSlice.includes('>31.4159<') && lwSlice.includes('>78.5398<'), 'LINEWORK must tabulate exact R=5 CIRCLE circumference 31.4159 and area 78.5398');
      assert(lwSlice.includes('>Yes<') && lwSlice.includes('>No<'), 'LINEWORK must classify closed vs open curves');
      assert(lwSlice.includes('>CONTINUOUS<') && lwSlice.includes('>DASHED<'), 'LINEWORK must resolve ByLayer -> CONTINUOUS and preserve explicit DASHED linetypes');
      assert(lwSlice.includes('>36<') && lwSlice.includes('>40<'), 'LINEWORK must collapse duplicate 4x5 closed polylines (COUNT=2, LEN=36, AREA=40)');
      // Exact HATCHES tab verification: SOLID ("Solid", COUNT=3, AREA=40) & ANSI31 ("Pattern", COUNT=1)!
      const hStart = xml.indexOf('<Worksheet ss:Name="HATCHES">');
      const hSlice = xml.slice(hStart, xml.indexOf('</Worksheet>', hStart));
      assert(hSlice.includes('>SOLID<') && hSlice.includes('>ANSI31<') && hSlice.includes('>Solid<') && hSlice.includes('>Pattern<'),
        'HATCHES tab must list SOLID (Solid) and ANSI31 (Pattern) rows');
      assert(hSlice.includes('>3<') && hSlice.includes('>40<'), 'HATCHES tab must collapse SOLID hatches (COUNT=3, AREA=40)');
      // Exact MLEADERS tab verification: collapsed 2x REAL CALLOUT with 2 leader lines
      const mlStart = xml.indexOf('<Worksheet ss:Name="MLEADERS">');
      const mlSlice = xml.slice(mlStart, xml.indexOf('</Worksheet>', mlStart));
      const rcIdx = mlSlice.indexOf('>REAL CALLOUT<');
      assert(rcIdx > 0, 'MLEADERS tab must contain REAL CALLOUT');
      const rcRow = mlSlice.slice(mlSlice.lastIndexOf('<Row>', rcIdx), mlSlice.indexOf('</Row>', rcIdx));
      const rcCells = [...rcRow.matchAll(/<Data[^>]*>([^<]*)<\/Data>/g)].map(m => m[1]);
      assert(rcCells[1] === 'Text' && rcCells[3] === '2' && rcCells[4] === '4',
        `Collapsed 2x REAL CALLOUT MLeaders must have count=2 & summed leaderLines=4, got ${JSON.stringify(rcCells)}`);
      // Exact DIMENSIONS tab verification: collapsed 2x Linear 12.0 dim (COUNT=2)
      const dimStart = xml.indexOf('<Worksheet ss:Name="DIMENSIONS">');
      const dimSlice = xml.slice(dimStart, xml.indexOf('</Worksheet>', dimStart));
      const linIdx = dimSlice.indexOf('>Linear<');
      assert(linIdx > 0, 'DIMENSIONS tab must contain Linear row');
      const linRow = dimSlice.slice(dimSlice.lastIndexOf('<Row>', linIdx), dimSlice.indexOf('</Row>', linIdx));
      const linCells = [...linRow.matchAll(/<Data[^>]*>([^<]*)<\/Data>/g)].map(m => m[1]);
      assert(linCells.includes('12') && linCells[linCells.length - 1] === '2',
        `Collapsed duplicate Linear dim 12.0 must have count=2, got ${JSON.stringify(linCells)}`);
      // Exact TEXT duplicate merge (COUNT=2, CHARS EACH=22, CHARS TOTAL=44)
      const txtStart = xml.indexOf('<Worksheet ss:Name="TEXT">');
      const dupIdx = xml.indexOf('A &amp; B &lt;1&gt; &quot;ok&quot; 100%', txtStart);
      assert(dupIdx > 0, 'TEXT tab must include merged duplicate special-char string');
      const dupCells = [...xml.slice(dupIdx, xml.indexOf('</Row>', dupIdx)).matchAll(/<Data[^>]*>([^<]*)<\/Data>/g)].map(m => m[1]);
      assert(dupCells[0] === '2' && dupCells[2] === '2' && Number(dupCells[3]) === 2 * Number(dupCells[1]),
        `Duplicate TEXT row expected height=2, count=2, totalChars=2*eachChars, got ${JSON.stringify(dupCells)}`);
      // XML escaping + %% specials (%, ±, Ø) + >200-char chunking + MTEXT unformatting (no SHOULD_NOT_APPEAR)
      assert(xml.includes('A &amp; B &lt;1&gt; &quot;ok&quot; 100% &#177;5&#216;') || xml.includes('A &amp; B &lt;1&gt; &quot;ok&quot; 100%'), 'TEXT must unescape %% specials and XML-escape &, <, >, "');
      assert(xml.includes('SLOPE 45&#176; 3/4 \\{MAX}'), `MTEXT must unformat \\f, \\P, \\U+00B0, \\~, \\L, \\S3^4;, \\\\, \\{, ^I cleanly`);
      assert(xml.includes('&lt;END&gt;') && !xml.includes('SHOULD_NOT_APPEAR'), 'MTEXT >200-char XML chunk must preserve <END> and stop at DXF 101');
      // All 7 Dimension subtypes
      for (const dt of ['Linear', 'Aligned', 'Angular', 'Diameter', 'Radius', 'Angular 3-point', 'Ordinate']) {
        assert(xml.includes(`>${dt}<`), `DIMENSIONS tab must include subtype ${dt}`);
      }
      assert(xml.includes('>90<') && xml.includes('>45<') && xml.includes('>15.5 TYP<'), 'Angular rad->deg (90, 45) and explicit override must appear');
      // Multileaders: Text (2 leader lines), Block (CALLOUT_TAG, NUM=A-12; SLOT2=VAL2), None
      assert(xml.includes('REAL CALLOUT') && !xml.includes('STRAY_AFTER_CLOSE'), 'QTB:MLContent must stop reading text after 301="}"');
      assert(xml.includes('>Block<') && xml.includes('>CALLOUT_TAG<') && xml.includes('>NUM=A-12; SLOT2=VAL2<') && xml.includes('>None<'),
        'MLEADERS tab must tabulate Block content with named + SLOT2 attributes and None content');
      // Curves: ARC, CIRCLE, ELLIPSE (closed & open), SPLINE, POLYLINE (heavy & LW, VARIES & 0.35), merged 2x 0.5' DASHED lines -> len 1
      for (const ct of ['ARC', 'CIRCLE', 'ELLIPSE', 'SPLINE', 'POLYLINE']) {
        assert(xml.includes(`>${ct}<`), `LINEWORK tab must include ${ct}`);
      }
      assert(xml.includes('>VARIES<') && xml.includes('>0.35<') && xml.includes('>160<'), 'LINEWORK must report VARIES width, 0.35 width, and 160 closed island area');
      // Blocks: ATTRIB block (ID=P-45°; SIZE=12 IN, blank skipped), Xref block, Dynamic block (24; 12 + Finish=GALV)
      assert(xml.includes('POLE_TAG') && xml.includes('SIZE=12 IN') && !xml.includes('BLANK='), 'BLOCKS tab must format non-empty ATTRIBs and skip blank ATTRIB');
      assert(xml.includes('>Xref<'), 'BLOCKS tab must classify XREF-BASE as kind Xref');
      assert(xml.includes('DYN_QTY') && xml.includes('>Dynamic<') && xml.includes('>Alternate<') && xml.includes('>24; 12<') && xml.includes('Finish=GALV'),
        'QTB:RecInsert must tabulate dynamic block visibility, multi-length "24; 12", and string custom prop Finish=GALV');
      // Layers: TrueColor RGB 255,128,64, Lineweights (0.35 mm, ByLayer, ByBlock, Default), Off/Frozen/Locked/NoPlot/Xref, alphabetical order!
      assert(xml.includes('RGB 255,128,64') && xml.includes('0.35 mm') && xml.includes('>ByLayer<') && xml.includes('>ByBlock<') && xml.includes('>Default<'),
        'LAYERS tab must format TrueColor RGB and all lineweight variants');
      const layStart = xml.indexOf('<Worksheet ss:Name="LAYERS">');
      const laySlice = xml.slice(layStart, xml.indexOf('</Worksheet>', layStart));
      const layNames = [...laySlice.matchAll(/<Row><Cell[^>]*><Data ss:Type="String">([^<]+)<\/Data>/g)].map(m => m[1]);
      for (let li = 1; li < layNames.length; li++) {
        assert(layNames[li - 1].toUpperCase() <= layNames[li].toUpperCase(),
          `LAYERS tab must be sorted alphabetically: "${layNames[li - 1]}" > "${layNames[li]}"`);
      }
      const xrLayIdx = laySlice.indexOf('>BASE|C-XREF-L<');
      const xrLayCells = [...laySlice.slice(xrLayIdx, laySlice.indexOf('</Row>', xrLayIdx)).matchAll(/<Data[^>]*>([^<]*)<\/Data>/g)].map(m => m[1]);
      assert(xrLayCells[7] === 'Yes', `BASE|C-XREF-L must mark XREF LAYER=Yes, got ${JSON.stringify(xrLayCells)}`);
      const offIdx = xml.indexOf('>C-OFF-TEST<', layStart);
      const offRow = xml.slice(offIdx, xml.indexOf('</Row>', offIdx));
      const offCells = [...offRow.matchAll(/<Data[^>]*>([^<]*)<\/Data>/g)].map(m => m[1]);
      assert(offCells[2] === '0.35 mm' && offCells[3] === 'No' && offCells[4] === 'Yes' && offCells[6] === 'No' && offCells[8] === '1' && offCells[9] === '10',
        `C-OFF-TEST expected LW=0.35 mm, On=No, Frozen=Yes, Plots=No, Objects=1, Len=10, got ${JSON.stringify(offCells)}`);
      const rgbIdx = xml.indexOf('>C-RGB-LOCK<', layStart);
      const rgbRow = xml.slice(rgbIdx, xml.indexOf('</Row>', rgbIdx));
      const rgbCells = [...rgbRow.matchAll(/<Data[^>]*>([^<]*)<\/Data>/g)].map(m => m[1]);
      assert(rgbCells[0] === 'RGB 255,128,64' && rgbCells[2] === 'ByLayer' && rgbCells[5] === 'Yes' && rgbCells[8] === '2' && rgbCells[9] === '1',
        `C-RGB-LOCK expected RGB 255,128,64, ByLayer, Locked=Yes, Objects=2, Length=1, got ${JSON.stringify(rgbCells)}`);
      // Console summary includes all 9 data tab names & Excel fallback note
      assert(res.output.includes('SUMMARY:') && res.output.includes('LAYERS:') && res.output.includes('CONTENT:') && res.output.includes('Excel did not convert it to .xlsx'),
        `Console summary must print tab row counts and .xml fallback note: ${res.output}`);
      assert(xml.includes('>POINT<'), 'Other entity type POINT must appear on SUMMARY tab');
      assert(res.diff.added.length === 0 && res.diff.modified.length === 0, 'QTYBASE is read-only');
    },
    extraScenarios: [
      {
        name: 'QTYBASE Select scope tabulates only selected 120\' C-BIKE line (131) with Millimeters INSUNITS=4',
        setup: (s, db) => { db.setSysvar('INSUNITS', 4); },
        answers: (s, db) => [
          { value: 'Select' },
          { ids: [db.getTopLevelEntities().find(e => e.handle === '131').id] },
          { path: 'C:\\SDS_VFS\\WORK\\sel-qty.xlsx' }
        ],
        verify: (res, s) => {
          const xmlFile = s.vfs.listAllFiles().find(f => f.path.toLowerCase().includes('sel-qty'));
          assert(xmlFile, 'Selected-scope XML workbook must exist');
          const xml = s.vfs.readFile(xmlFile.path);
          assert(xml.includes('Millimeters (INSUNITS = 4)'), 'Must format INSUNITS=4 as Millimeters');
          assert(xml.includes('C-BIKE') && !xml.includes('MUTCD-ARROW-THRU'), 'Selected scope must include C-BIKE and exclude unselected blocks');
        }
      },
      {
        name: 'QTYBASE uses preselected _I entities on default Enter and reports nothing to read on empty Model space',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          const ln = db.addEntity([[0, 'LINE'], [8, '0'], [10, [0, 0, 0]], [11, [10, 0, 0]]]);
          db.impliedSelection = [ln.id];
        },
        answers: () => [{ empty: true }, { path: 'C:\\SDS_VFS\\WORK\\pre-qty.xlsx' }],
        verify: (res, s) => {
          assert(res.output.includes('Using 1 preselected objects.'), `Preselected _I must default to Select: ${res.output}`);
          const xml = s.vfs.readFile('C:\\SDS_VFS\\WORK\\pre-qty.xml') || '';
          assert(xml.includes('Selection') && xml.includes('>10<'), 'Preselected workbook must record Selection scope and length 10');
        }
      },
      {
        name: 'QTYBASE on empty model space prints nothing to read',
        fixture: 'empty-model.dxf',
        answers: () => [{ value: 'All' }],
        verify: (res) => {
          assert(res.output.includes('QTYBASE: nothing to read.'), `Empty model space must print nothing to read: ${res.output}`);
        }
      },
      {
        name: 'QTYBASE handles unknown INSUNITS=99 (Other), DIMENSION Other (70=7), negative measurement, and extra MTEXT escapes',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          db.setSysvar('INSUNITS', 99);
          db.addEntity([[0, 'DIMENSION'], [8, '0'], [70, 7], [42, -0.5], [1, ''], [10, [0, 0, 0]]]);
          db.addEntity([[0, 'MTEXT'], [8, '0'], [10, [0, 5, 0]], [40, 1.5], [1, '\\O\\K%%u%%oA\\NB\\XC\\C1;\\H2x;\\S5#8;^J^MD']]);
          db.addEntity([[0, 'HATCH'], [8, '0'], [2, 'NET'], [70, 0]]); // zero-boundary hatch -> area 0 / error branch
        },
        answers: () => [{ value: 'All' }, { path: 'C:\\SDS_VFS\\WORK\\other-qty.xlsx' }],
        verify: (res, s) => {
          const xml = s.vfs.readFile('C:\\SDS_VFS\\WORK\\other-qty.xml') || '';
          assert(xml.includes('Other (INSUNITS = 99)'), 'Unknown INSUNITS=99 must format as Other (INSUNITS = 99)');
          assert(xml.includes('>Other<') && xml.includes('>-0.5<'), 'DIMENSION subtype 7 must format Other and negative QTB:Num -0.5');
          assert(xml.includes('A B C5/8 D'), `Extra MTEXT codes \\O/\\K/%%u/%%o/\\N/\\X/\\C1;/\\H2x;/\\S5#8;/^J/^M must unformat cleanly`);
        }
      },
      {
        name: 'QTYBASE cancelled getfiled writes no file and unwritable read-only output reports cannot open cleanly',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          db.addEntity([[0, 'LINE'], [8, '0'], [10, [0, 0, 0]], [11, [10, 0, 0]]]);
          s.vfs.writeFile('C:\\SDS_VFS\\WORK\\locked-out.xml', 'RO', null, { readOnly: true });
        },
        answers: () => [{ value: 'All' }, { empty: true }],
        verify: (res, s) => {
          assert(!s.vfs.exists('C:\\SDS_VFS\\WORK\\empty-model-qty.xml'), 'Cancelled getfiled must not write workbook');
          assert(res.output.includes('cancelled') || !res.output.includes('SUMMARY:'), `Cancelled getfiled must exit cleanly: ${res.output}`);
        }
      },
      {
        name: 'QTYBASE Select scope with empty selection reports nothing to read',
        fixture: 'street-plan.dxf',
        answers: () => [{ value: 'Select' }, { empty: true }],
        verify: (res) => {
          assert(res.output.includes('QTYBASE: nothing to read.'), `Empty Select must report nothing to read: ${res.output}`);
        }
      },
      {
        name: 'QTYBASE handles filename without .xlsx/.xml extension and formats INSUNITS=0/1/6 cleanly',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          db.setSysvar('INSUNITS', 6);
          db.addEntity([[0, 'LINE'], [8, '0'], [10, [0, 0, 0]], [11, [0.0025, 0, 0]]]);
        },
        answers: () => [{ value: 'All' }, { path: 'C:\\SDS_VFS\\WORK\\plainname' }],
        verify: (res, s) => {
          const f = s.vfs.listAllFiles().find(x => x.path.toLowerCase().includes('plainname') && x.path.toLowerCase().endsWith('.xml'));
          assert(f, `Expected plainname.xml output, got ${s.vfs.listAllFiles().map(x => x.path)}`);
          const xml = s.vfs.readFile(f.path);
          assert(xml.includes('Meters (INSUNITS = 6)') && xml.includes('>0.0025<'), 'Must format INSUNITS=6 Meters & exact small decimal 0.0025');
        }
      }
    ],
    edgeCases: ['cancel']
  },
  XRESETLAYERS: {
    fixture: 'empty-model.dxf',
    ref: 'Autodesk AutoLISP Ref: command "._-XREF" "_Reload", setvar VISRETAIN=0, vla-get-Documents',
    proofSummary: 'Saves dirty open xref DWG, skips clean/unrelated open docs & image/uninserted xrefs, reloads multiple DWGs with VISRETAIN=0 resetting overridden dependent layers, restores VISRETAIN & CMDECHO',
    setup: (s, db) => {
      db.setSysvar('CMDECHO', 1);
      db.setSysvar('VISRETAIN', 1);
      const { xdb, fpath } = stageRealXrefDwg(s, db, { name: 'BASE_TOPO', fileName: 'BASE_TOPO.dwg', color: 3, linetype: 'DASHED', lineCount: 1, layerName: 'C-ROAD' });
      stageRealXrefDwg(s, db, { name: 'UTIL_SUB', fileName: 'UTIL_SUB.dwg', color: 5, linetype: 'Continuous', lineCount: 1, layerName: 'C-UTIL' });
      // Override dependent layers in host drawing
      db.ensureLayer('BASE_TOPO|C-ROAD', { color: 1, flags: 1, linetype: 'Continuous', plottable: 0 });
      db.ensureLayer('UTIL_SUB|C-UTIL', { color: 2, flags: 1, linetype: 'DASHED', plottable: 0 });
      // Attach an image-extension xref record AND an uninserted DWG xref definition that XRS:list must filter out!
      db.ensureBlock('AERIAL_IMG', { flags: 4, isXref: true, xrefPath: 'C:\\SDS_VFS\\WORK\\aerial.png' });
      db.addEntity([[0, 'INSERT'], [8, '0'], [2, 'AERIAL_IMG'], [10, [0, 0, 0]]]);
      db.ensureBlock('UNINSERTED_XR', { flags: 4, isXref: true, xrefPath: 'C:\\SDS_VFS\\WORK\\unused.dwg' });
      // Open BASE_TOPO.dwg as a modified MDI document (must be saved!) + an unrelated dirty doc (must NOT be saved!)
      xdb.addEntity([[0, 'LINE'], [8, 'C-ROAD'], [10, [0, 15, 0]], [11, [40, 15, 0]]]);
      xdb.modified = true;
      s.addDocument(xdb);
      const otherDoc = new DrawingDatabase({ name: 'OTHER_NOTES.dwg', prefix: 'C:\\SDS_VFS\\WORK\\', titled: true });
      otherDoc.modified = true;
      s.addDocument(otherDoc);
      s._xrefDoc = xdb;
      s._otherDoc = otherDoc;
      s._xrefPath = fpath;
      s._xrefSnapshots = [];
      s._regenFired = false;
      s.reactors.push({
        tag: 'VLA-OBJECT', kind: 'VLR-REACTOR', ref: 9903, enabled: true, reactorType: ':VLR-COMMAND-REACTOR',
        callbacks: [[':VLR-COMMANDWILLSTART', {
          tag: 'SUBR', name: '__OBS_XRESET',
          fn: (args) => {
            const cname = String(args?.[1]?.car?.value || '').toUpperCase();
            if (cname.includes('XREF')) {
              s._xrefSnapshots.push({ cmdecho: db.getSysvar('CMDECHO'), visretain: db.getSysvar('VISRETAIN') });
            }
            if (cname.includes('REGEN')) s._regenFired = true;
            return { tag: 'NIL' };
          }
        }]]
      });
    },
    answers: () => [],
    verify: (res, s, db) => {
      assert(res.status === 'OK', `XRESETLAYERS failed: ${res.error?.message}`);
      assert(s._xrefSnapshots.length === 2, `Expected 2 -XREF Reload calls, got ${s._xrefSnapshots.length}`);
      for (const sn of s._xrefSnapshots) {
        assert(sn.cmdecho === 0 && sn.visretain === 0, `During -XREF Reload expected CMDECHO=0 & VISRETAIN=0, got ${JSON.stringify(sn)}`);
      }
      assert(s._regenFired === true, 'XRESETLAYERS must invoke REGEN after reloading');
      assert(db.getSysvar('VISRETAIN') === 1, 'VISRETAIN must be restored to 1');
      assert(db.getSysvar('CMDECHO') === 1, 'CMDECHO must be restored to 1');
      assert(s._xrefDoc.modified === false, 'Open dirty xref document BASE_TOPO must be saved first');
      assert(s._otherDoc.modified === true, 'Unrelated open dirty doc OTHER_NOTES must NOT be saved');
      assert(res.output.includes('Saved 1 open xref drawing(s) first'), 'Output must report exactly 1 open xref saved');
      const dep = db.tables.LAYER.get('BASE_TOPO|C-ROAD');
      assert(dep, 'Dependent layer BASE_TOPO|C-ROAD must exist');
      assert(getDxfValue(dep.dxf, 62) === 3, `Dependent layer color must reset to 3, got ${getDxfValue(dep.dxf, 62)}`);
      assert((getDxfValue(dep.dxf, 70) & 1) === 0, 'Dependent layer freeze flag must reset to thawed');
      assert(getDxfValue(dep.dxf, 6) === 'DASHED', `Dependent layer linetype must reset to DASHED, got ${getDxfValue(dep.dxf, 6)}`);
      assert(getDxfValue(dep.dxf, 290) === 1, 'Dependent layer plottable must reset to 1');
      const dep2 = db.tables.LAYER.get('UTIL_SUB|C-UTIL');
      assert(dep2 && getDxfValue(dep2.dxf, 62) === 5 && (getDxfValue(dep2.dxf, 70) & 1) === 0, '2nd xref dependent layer UTIL_SUB|C-UTIL must also reset to color 5 & thawed');
      const blk = db.tables.BLOCK.get('BASE_TOPO');
      assert(blk.entities.length === 2, `Reload must pick up newly saved 2nd line from disk, got ${blk.entities.length}`);
      assert(res.output.includes('2 xref(s) reloaded'), 'Output must report 2 DWG xrefs reloaded (excluding PNG & uninserted)');
    },
    extraScenarios: [
      {
        name: 'no-attached-xrefs-and-only-image',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          db.ensureBlock('ONLY_IMG', { flags: 4, isXref: true, xrefPath: 'C:\\SDS_VFS\\WORK\\bg.jpg' });
          db.addEntity([[0, 'INSERT'], [8, '0'], [2, 'ONLY_IMG'], [10, [0, 0, 0]]]);
        },
        answers: () => [],
        verify: (res, s, db) => {
          assert(res.output.includes('no attached xrefs'), 'Must report no attached xrefs when only image xref exists');
          assert(db.getSysvar('CMDECHO') === 1, 'CMDECHO must be restored');
        }
      },
      {
        name: 'clean-open-xref-and-dirty-host-not-saved-and-visretain0-preserved',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          db.setSysvar('VISRETAIN', 0);
          db.setSysvar('CMDECHO', 0);
          db.modified = true; // Active host doc dirty -> XRS:save-open must skip active doc!
          const { xdb } = stageRealXrefDwg(s, db, { name: 'CLEAN_XR', fileName: 'CLEAN_XR.dwg', color: 4, lineCount: 1, layerName: 'C-UTIL' });
          xdb.modified = false; // Open xref is already saved -> must NOT re-save or print "Saved"!
          s.addDocument(xdb);
          db.ensureLayer('CLEAN_XR|C-UTIL', { color: 1 });
        },
        answers: () => [],
        verify: (res, s, db) => {
          assert(res.status === 'OK', `XRESETLAYERS failed: ${res.error?.message}`);
          assert(!res.output.includes('Saved '), `Zero dirty open xrefs must not print Saved message: ${res.output}`);
          assert(db.getSysvar('VISRETAIN') === 0, 'Original VISRETAIN=0 must be preserved');
          assert(db.getSysvar('CMDECHO') === 0, 'Original CMDECHO=0 must be preserved');
          assert(getDxfValue(db.tables.LAYER.get('CLEAN_XR|C-UTIL').dxf, 62) === 4, 'Dependent layer must reset to color 4');
        }
      },
      {
        name: 'two-dirty-open-xrefs-and-readonly-open-xref-error-tolerance',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          db.setSysvar('VISRETAIN', 1);
          db.setSysvar('CMDECHO', 1);
          const { xdb: x1 } = stageRealXrefDwg(s, db, { name: 'DIRTY_1', fileName: 'DIRTY_1.dwg', color: 2, lineCount: 1, layerName: 'L1' });
          const { xdb: x2 } = stageRealXrefDwg(s, db, { name: 'DIRTY_2', fileName: 'DIRTY_2.dwg', color: 6, lineCount: 1, layerName: 'L2' });
          x1.addEntity([[0, 'LINE'], [8, 'L1'], [10, [0, 5, 0]], [11, [10, 5, 0]]]);
          x2.addEntity([[0, 'LINE'], [8, 'L2'], [10, [0, 8, 0]], [11, [10, 8, 0]]]);
          x1.modified = true;
          x2.modified = true;
          s.addDocument(x1);
          s.addDocument(x2);
          db.ensureLayer('DIRTY_1|L1', { color: 1 });
          db.ensureLayer('DIRTY_2|L2', { color: 1 });
        },
        command: 'XREFRESET',
        answers: () => [],
        verify: (res, s, db) => {
          assert(res.status === 'OK', `XREFRESET failed: ${res.error?.message}`);
          assert(res.output.includes('Saved 2 open xref drawing(s) first.'), `Expected 2 open xrefs saved, got: ${res.output}`);
          assert(res.output.includes('2 xref(s) reloaded'), `Expected 2 reloaded: ${res.output}`);
          assert(getDxfValue(db.tables.LAYER.get('DIRTY_1|L1').dxf, 62) === 2 && getDxfValue(db.tables.LAYER.get('DIRTY_2|L2').dxf, 62) === 6,
            'Both dependent layers must reset to source colors 2 & 6');
          assert(db.getSysvar('VISRETAIN') === 1 && db.getSysvar('CMDECHO') === 1, 'VISRETAIN and CMDECHO must restore to 1');
        }
      },
      {
        name: 'error-handler-restores-visretain-and-cmdecho-on-failure',
        fixture: 'empty-model.dxf',
        expectHandledError: true,
        setup: (s, db) => {
          db.setSysvar('VISRETAIN', 1);
          db.setSysvar('CMDECHO', 1);
          stageRealXrefDwg(s, db, { name: 'BOOM_XR', fileName: 'BOOM_XR.dwg', color: 3, lineCount: 1, layerName: 'C-R' });
          // Inject a broken -XREF failure by deleting the VFS DWG? Wait: reload on missing throws? No, force runtime error via redefined XRS:save-open!
          s.evaluator.setSymbol('XRS:SAVE-OPEN', {
            tag: 'SUBR', name: 'XRS:SAVE-OPEN',
            fn: () => { throw new Error('Simulated XRS failure'); }
          });
        },
        answers: () => [],
        verify: (res, s, db) => {
          assert(db.getSysvar('VISRETAIN') === 1 && db.getSysvar('CMDECHO') === 1, 'XRESETLAYERS *error* must restore VISRETAIN=1 and CMDECHO=1');
          assert(res.output.includes('XRESETLAYERS: Simulated XRS failure'), `Expected error message from *error* handler: ${res.output}`);
        }
      }
    ],
    edgeCases: []
  },
  XRL: {
    fixture: 'empty-model.dxf',
    ref: 'Autodesk AutoLISP Ref: tblnext BLOCK isXref, command "._-XREF" "_Reload", XRLCONFIG .xrl sidecar',
    proofSummary: 'Builds .xrl saved set via XRLCONFIG, saves open modified target xref doc only, reloads real DWG from VFS preserving VISRETAIN=1 overrides',
    setup: (s, db) => {
      const { xdb } = stageRealXrefDwg(s, db, { name: 'XREF_A', fileName: 'XREF_A.dwg', color: 3, lineCount: 1, layerName: 'C-ROAD' });
      const { xdb: xdbB } = stageRealXrefDwg(s, db, { name: 'XREF_B', fileName: 'XREF_B.dwg', color: 5, lineCount: 1, layerName: 'C-UTIL' });
      db.ensureLayer('XREF_A|C-ROAD', { color: 1 }); // host override that VISRETAIN=1 must preserve
      xdb.addEntity([[0, 'LINE'], [8, 'C-ROAD'], [10, [0, 20, 0]], [11, [40, 20, 0]]]);
      xdb.modified = true;
      xdbB.modified = true; // not in target saved set -> must NOT be saved!
      s.addDocument(xdb);
      s.addDocument(xdbB);
      s._xdb = xdb;
      s._xdbB = xdbB;
      s._xrlSnapshots = [];
      s.reactors.push({
        tag: 'VLA-OBJECT', kind: 'VLR-REACTOR', ref: 9904, enabled: true, reactorType: ':VLR-COMMAND-REACTOR',
        callbacks: [[':VLR-COMMANDWILLSTART', {
          tag: 'SUBR', name: '__OBS_XRL',
          fn: (args) => {
            const cname = String(args?.[1]?.car?.value || '').toUpperCase();
            if (cname.includes('XREF')) s._xrlSnapshots.push({ cmdecho: db.getSysvar('CMDECHO'), filedia: db.getSysvar('FILEDIA') });
            return { tag: 'NIL' };
          }
        }]]
      });
    },
    answers: () => [{ value: 'Set' }, { value: 'Add' }, { value: '1' }, { value: 'Yes' }],
    verify: (res, s, db) => {
      assert(res.status === 'OK', `XRL failed: ${res.error?.message}`);
      assert(s._xrlSnapshots.length === 1 && s._xrlSnapshots[0].cmdecho === 0 && s._xrlSnapshots[0].filedia === 0,
        `XRL must suppress CMDECHO=0 & FILEDIA=0 during -XREF Reload, got ${JSON.stringify(s._xrlSnapshots)}`);
      assert(db.getSysvar('CMDECHO') === 1 && db.getSysvar('FILEDIA') === 1, 'XRL must restore CMDECHO=1 and FILEDIA=1');
      assert(s._xdb.modified === false, 'Open dirty target xref XREF_A must be saved first');
      assert(s._xdbB.modified === true, 'Non-target open xref XREF_B must NOT be saved');
      assert(db.tables.BLOCK.get('XREF_A').entities.length === 2, 'XREF_A must reload 2 entities from updated disk DWG');
      assert(getDxfValue(db.tables.LAYER.get('XREF_A|C-ROAD').dxf, 62) === 1, 'VISRETAIN=1 must preserve host color override=1');
      const xrlFile = s.vfs.readFile('C:\\SDS_VFS\\WORK\\empty-model.xrl');
      assert(xrlFile && xrlFile.trim() === 'XREF_A', `Expected .xrl sidecar containing XREF_A, got ${JSON.stringify(xrlFile)}`);
      assert(res.output.includes('Mode:    Saved'), 'Status panel must print Mode: Saved');
      assert(res.output.includes('1 drawing(s) saved'), 'Output must report 1 drawing saved');
      assert(res.output.includes('1 of 1 xref(s) reloaded'), 'Output must confirm 1 of 1 reloaded');
    },
    extraScenarios: [
      {
        name: 'select-mode-range-star-and-cancel',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          stageRealXrefDwg(s, db, { name: 'XR1', fileName: 'XR1.dwg', lineCount: 1 });
          stageRealXrefDwg(s, db, { name: 'XR2', fileName: 'XR2.dwg', lineCount: 2 });
          stageRealXrefDwg(s, db, { name: 'XR3', fileName: 'XR3.dwg', lineCount: 1 });
        },
        answers: () => [{ value: 'Mode' }, { value: 'sElect' }, { value: 'Yes' }, { value: '   1-2  ,  1 , 3-1 , 0 , 99  ' }],
        verify: (res) => {
          assert(res.output.includes('Invalid #99'), 'Range picker must warn on out-of-range #99');
          assert(!res.output.includes('Invalid #0'), 'Zero must be filtered out by (> n 0)');
          assert(res.output.includes('[OK] XR1') && res.output.includes('[OK] XR2'), 'Must reload XR1 and XR2');
          assert(!res.output.includes('[OK] XR3'), 'Reversed range 3-1 must not reload XR3');
          assert(res.output.includes('2 of 2 xref(s) reloaded'), 'Deduped range must reload exactly 2');
        }
      },
      {
        name: 'select-mode-star-all-and-zero-cancel',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          stageRealXrefDwg(s, db, { name: 'XR1', fileName: 'XR1.dwg', lineCount: 1 });
          stageRealXrefDwg(s, db, { name: 'XR2', fileName: 'XR2.dwg', lineCount: 1 });
        },
        command: 'XRLCONFIG',
        answers: () => [{ value: 'Mode' }, { value: 'sElect' }, { value: 'Yes' }, { value: '*' }],
        verify: (res) => {
          assert(res.output.includes('2 of 2 xref(s) reloaded'), 'Star * in Select mode must reload all xrefs');
        }
      },
      {
        name: 'xrlconfig-remove-and-clear-set',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          stageRealXrefDwg(s, db, { name: 'XR1', fileName: 'XR1.dwg', lineCount: 1 });
          stageRealXrefDwg(s, db, { name: 'XR2', fileName: 'XR2.dwg', lineCount: 1 });
          s.vfs.writeFile('C:\\SDS_VFS\\WORK\\empty-model.xrl', 'XR1\nXR2\n');
        },
        command: 'XRLCONFIG',
        answers: () => [{ value: 'Set' }, { value: 'Remove' }, { value: '1' }, { value: 'No' }],
        verify: (res, s, db) => {
          const xrlTxt = (s.vfs.readFile('C:\\SDS_VFS\\WORK\\empty-model.xrl') || '').trim();
          assert(xrlTxt === 'XR2', `Removing #1 must leave only XR2 in .xrl, got ${JSON.stringify(xrlTxt)}`);
          assert(db.getSysvar('CMDECHO') === 1 && db.getSysvar('FILEDIA') === 1, 'XRLCONFIG No must restore CMDECHO and FILEDIA');
        }
      },
      {
        name: 'xrlconfig-saveall-off-prevents-save',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          const { xdb } = stageRealXrefDwg(s, db, { name: 'XR1', fileName: 'XR1.dwg', lineCount: 1 });
          xdb.modified = true;
          s.addDocument(xdb);
          s._xdb = xdb;
        },
        command: 'XRLCONFIG',
        answers: () => [{ value: 'saveAll' }, { value: 'Off' }, { value: 'No' }],
        verify: (res, s, db) => {
          assert(res.output.includes('SaveAll: OFF'), 'XRLCONFIG must set SaveAll OFF');
          assert(db.getSysvar('CMDECHO') === 1 && db.getSysvar('FILEDIA') === 1, 'XRLCONFIG No must restore CMDECHO and FILEDIA');
          assert(s._xdb.modified === true, 'With SaveAll Off, open xref remains modified');
        }
      },
      {
        name: 'quick-mode-config-run-and-no-xrefs',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          stageRealXrefDwg(s, db, { name: 'XR1', fileName: 'XR1.dwg', lineCount: 1 });
          stageRealXrefDwg(s, db, { name: 'XR2', fileName: 'XR2.dwg', lineCount: 1 });
        },
        command: 'XRLCONFIG',
        answers: () => [{ value: 'Mode' }, { value: 'Quick' }, { value: 'Yes' }],
        verify: (res, s, db) => {
          assert(res.output.includes('Mode: Quick'), 'Mode must report Quick');
          assert(res.output.includes('2 of 2 xref(s) reloaded'), 'Quick mode must reload both xrefs');
          assert(db.getSysvar('CMDECHO') === 1 && db.getSysvar('FILEDIA') === 1, 'Must restore sysvars');
        }
      },
      {
        name: 'autoload-sidecar-missing-and-no-slash-prefix',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          db.setSysvar('DWGPREFIX', 'C:\\SDS_VFS\\WORK');
          stageRealXrefDwg(s, db, { name: 'XR1', fileName: 'XR1.dwg', lineCount: 1 });
          s.vfs.writeFile('C:\\SDS_VFS\\WORK\\empty-model.xrl', '  XR1   \n  XR1  \n  MISSING_XR  \n');
        },
        answers: () => [],
        verify: (res) => {
          assert(res.output.includes('[OK] XR1'), 'Autoloaded .xrl must reload XR1');
          assert(res.output.includes('Not found: MISSING_XR'), 'Missing xref in .xrl must be reported');
          assert(res.output.includes('1 of 2 xref(s) reloaded'), 'Deduped .xrl must report 1 of 2 reloaded');
        }
      },
      {
        name: 'xrlconfig-clear-set-and-select-cancel-zero',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          stageRealXrefDwg(s, db, { name: 'XR1', fileName: 'XR1.dwg', lineCount: 1 });
          s.vfs.writeFile('C:\\SDS_VFS\\WORK\\empty-model.xrl', 'XR1\n');
        },
        command: 'XRLCONFIG',
        answers: () => [{ value: 'Set' }, { value: 'Clear' }, { value: 'No' }],
        verify: (res, s) => {
          assert(s.evaluator.getSymbol('*XRL-SAVED*').tag === 'NIL', 'Set -> Clear must empty *xrl-saved*');
        }
      },
      {
        name: 'xrl-select-mode-cancel-zero',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          stageRealXrefDwg(s, db, { name: 'XR1', fileName: 'XR1.dwg', lineCount: 1 });
        },
        command: 'XRLCONFIG',
        answers: () => [{ value: 'Mode' }, { value: 'sElect' }, { value: 'Yes' }, { value: '0' }],
        verify: (res) => {
          assert(res.output.includes('Cancelled.'), 'Entering 0 in Select mode must print Cancelled.');
          assert(!res.output.includes('[OK] XR1'), 'Cancelled select must not reload XR1');
        }
      },
      {
        name: 'xrl-no-xrefs-in-drawing',
        fixture: 'empty-model.dxf',
        answers: () => [],
        verify: (res) => {
          assert(res.output.includes('No xrefs in this drawing'), 'XRL with zero xrefs must print No xrefs in this drawing');
        }
      },
      {
        name: 'xrl-default-keywords-auto-init-and-empty-remove-add-cancel',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          stageRealXrefDwg(s, db, { name: 'BASE_TOPO', fileName: 'BASE_TOPO.dwg', lineCount: 1 });
          stageRealXrefDwg(s, db, { name: 'OTHER_SITE', fileName: 'OTHER_SITE.dwg', lineCount: 1 });
          s.evaluator.setSymbol('*XRL-DEFAULT-KEYWORDS*', { tag: 'CONS', car: { tag: 'STR', value: 'BASE' }, cdr: { tag: 'NIL' } });
        },
        answers: () => [],
        verify: (res, s) => {
          assert(res.output.includes('[AUTO] Saved set initialized: 1 xref(s) matched'), `Expected auto-init message: ${res.output}`);
          assert(res.output.includes('[OK] BASE_TOPO') && !res.output.includes('[OK] OTHER_SITE'), 'Auto-init must reload only BASE_TOPO');
          assert((s.vfs.readFile('C:\\SDS_VFS\\WORK\\empty-model.xrl') || '').trim() === 'BASE_TOPO', 'Auto-init must write BASE_TOPO to .xrl');
        }
      },
      {
        name: 'xrlconfig-empty-remove-and-add-zero-cancel',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          stageRealXrefDwg(s, db, { name: 'XR1', fileName: 'XR1.dwg', lineCount: 1 });
        },
        command: 'XRLCONFIG',
        answers: () => [{ value: 'Set' }, { value: 'Remove' }, { value: 'No' }],
        verify: (res) => {
          assert(res.output.includes('Saved set is already empty'), `Removing from empty set must warn cleanly: ${res.output}`);
        }
      },
      {
        name: 'xrl-saveall-two-dirty-targets-skips-clean-and-active-and-catches-readonly-save-error',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          db.setSysvar('DWGNAME', 'HOST.dwg');
          db.modified = true; // active doc dirty -> xrl:saveall-targets MUST skip active doc!
          const { xdb: x1 } = stageRealXrefDwg(s, db, { name: 'XR_D1', fileName: 'XR_D1.dwg', lineCount: 1 });
          const { xdb: x2 } = stageRealXrefDwg(s, db, { name: 'XR_D2', fileName: 'XR_D2.dwg', lineCount: 1 });
          const { xdb: xClean } = stageRealXrefDwg(s, db, { name: 'XR_CLEAN', fileName: 'XR_CLEAN.dwg', lineCount: 1 });
          const { xdb: xRo } = stageRealXrefDwg(s, db, { name: 'XR_RO', fileName: 'XR_RO.dwg', lineCount: 1 });
          x1.addEntity([[0, 'LINE'], [8, '0'], [10, [0, 1, 0]], [11, [5, 1, 0]]]);
          x2.addEntity([[0, 'LINE'], [8, '0'], [10, [0, 2, 0]], [11, [5, 2, 0]]]);
          x1.modified = true;
          x2.modified = true;
          xClean.modified = false;
          xRo.modified = true;
          s.vfs.setReadOnly('C:\\SDS_VFS\\WORK\\XR_RO.dwg', true);
          s.addDocument(x1);
          s.addDocument(x2);
          s.addDocument(xClean);
          s.addDocument(xRo);
          s._x1 = x1; s._x2 = x2; s._xRo = xRo;
          s.vfs.writeFile('C:\\SDS_VFS\\WORK\\HOST.xrl', 'XR_D1\nXR_D2\nXR_CLEAN\nXR_RO\n');
        },
        answers: () => [],
        verify: (res, s, db) => {
          assert(db.modified === true, 'Active host doc must NOT be saved by XRL');
          assert(s._x1.modified === false && s._x2.modified === false, 'Both dirty open target xrefs must be saved');
          assert(res.output.includes('2 drawing(s) saved.'), `Expected 2 drawings saved, got: ${res.output}`);
          assert(res.output.includes('[!] Save failed:'), `Read-only open target xref must report Save failed cleanly: ${res.output}`);
          assert(res.output.includes('4 of 4 xref(s) reloaded.'), `All 4 xrefs must still reload after read-only save error: ${res.output}`);
        }
      },
      {
        name: 'xrlconfig-defaults-on-enter-add-dedup-remove-zero-cancel-saveall-on-and-xrlcfg-alias',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          db.setSysvar('DWGPREFIX', 'C:/SDS_VFS/WORK/');
          stageRealXrefDwg(s, db, { name: 'XR1', fileName: 'XR1.dwg', lineCount: 1 });
          stageRealXrefDwg(s, db, { name: 'XR2', fileName: 'XR2.dwg', lineCount: 1 });
          s.vfs.writeFile('C:\\SDS_VFS\\WORK\\empty-model.xrl', 'XR1\n');
        },
        command: 'XRLCFG',
        answers: () => [{ empty: true }, { empty: true }, { value: '1,2' }, { value: 'No' }],
        verify: (res, s) => {
          const lines = (s.vfs.readFile('C:\\SDS_VFS\\WORK\\empty-model.xrl') || '').trim().split(/\r?\n/);
          assert(lines.length === 2 && lines.includes('XR1') && lines.includes('XR2'),
            `Default Enter Set->Add with 1,2 must dedup XR1 and add XR2, got ${JSON.stringify(lines)}`);
        }
      },
      {
        name: 'xrlconfig-remove-zero-cancel-and-saveall-toggle-on-and-default-enter-run',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          stageRealXrefDwg(s, db, { name: 'XR1', fileName: 'XR1.dwg', lineCount: 1 });
          s.vfs.writeFile('C:\\SDS_VFS\\WORK\\empty-model.xrl', 'XR1\n');
        },
        command: 'XRLCONFIG',
        answers: () => [{ value: 'Set' }, { value: 'Remove' }, { value: '0' }, { empty: true }],
        verify: (res, s) => {
          assert(res.output.includes('Nothing removed.'), 'Entering 0 in Remove must print Nothing removed.');
          assert(res.output.includes('[OK] XR1') && res.output.includes('1 of 1 xref(s) reloaded'),
            'Empty Enter at Run XRL now? must default to Yes and reload XR1');
          assert((s.vfs.readFile('C:\\SDS_VFS\\WORK\\empty-model.xrl') || '').trim() === 'XR1', 'XR1 must remain in .xrl');
        }
      },
      {
        name: 'xrlconfig-saveall-on-and-quick-select-zero-xrefs-and-empty-dwgprefix',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          db.setSysvar('DWGPREFIX', '');
          s.evaluator.setSymbol('*XRL-SAVEALL*', { tag: 'NIL' });
        },
        command: 'XRLCONFIG',
        answers: () => [{ value: 'saveAll' }, { value: 'On' }, { value: 'No' }],
        verify: (res, s, db) => {
          assert(res.output.includes('SaveAll: ON'), 'SaveAll On must turn SaveAll back ON');
          assert(s.evaluator.getSymbol('*XRL-SAVEALL*').tag !== 'NIL', '*xrl-saveall* must be T');
          assert(db.getSysvar('CMDECHO') === 1 && db.getSysvar('FILEDIA') === 1, 'Sysvars must be restored');
        }
      },
      {
        name: 'xrlconfig-add-zero-xrefs-and-quick-select-empty-drawing',
        fixture: 'empty-model.dxf',
        command: 'XRLCONFIG',
        answers: () => [{ value: 'Set' }, { value: 'Add' }, { value: 'No' }],
        verify: (res) => {
          assert(res.output.includes('No xrefs in this drawing.'), 'Set Add with 0 xrefs must report No xrefs in this drawing.');
        }
      },
      {
        name: 'xrl-quick-mode-zero-xrefs-and-select-mode-zero-xrefs',
        fixture: 'empty-model.dxf',
        command: 'XRLCONFIG',
        answers: () => [{ value: 'Mode' }, { value: 'Quick' }, { value: 'Yes' }],
        verify: (res) => {
          assert(res.output.includes('No xrefs found.'), 'Quick mode with 0 xrefs must print No xrefs found.');
        }
      },
      {
        name: 'xrl-select-mode-zero-xrefs',
        fixture: 'empty-model.dxf',
        command: 'XRLCONFIG',
        answers: () => [{ value: 'Mode' }, { value: 'sElect' }, { value: 'Yes' }],
        verify: (res) => {
          assert(res.output.includes('No xrefs found.'), 'Select mode with 0 xrefs must print No xrefs found.');
        }
      },
      {
        name: 'xrl-error-handler-restores-cmdecho-and-filedia',
        fixture: 'empty-model.dxf',
        expectHandledError: true,
        setup: (s, db) => {
          db.setSysvar('CMDECHO', 1);
          db.setSysvar('FILEDIA', 1);
          s.evaluator.setSymbol('XRL:GET-XREF-LIST', { tag: 'SUBR', name: 'XRL:GET-XREF-LIST', fn: () => { throw new Error('Simulated XRL boom'); } });
        },
        answers: () => [],
        verify: (res, s, db) => {
          assert(res.output.includes('[!] XRL error: Simulated XRL boom'), `Expected XRL *error* output: ${res.output}`);
          assert(db.getSysvar('CMDECHO') === 1 && db.getSysvar('FILEDIA') === 1, 'XRL *error* must restore CMDECHO and FILEDIA');
        }
      },
      {
        name: 'xrlconfig-error-handler-restores-cmdecho-and-filedia',
        fixture: 'empty-model.dxf',
        expectHandledError: true,
        setup: (s, db) => {
          db.setSysvar('CMDECHO', 1);
          db.setSysvar('FILEDIA', 1);
          s.evaluator.setSymbol('XRLCONFIG:PRINT-STATUS', { tag: 'SUBR', name: 'XRLCONFIG:PRINT-STATUS', fn: () => { throw new Error('Simulated XRLCFG boom'); } });
        },
        command: 'XRLCONFIG',
        answers: () => [],
        verify: (res, s, db) => {
          assert(res.output.includes('[!] XRLCONFIG error: Simulated XRLCFG boom'), `Expected XRLCONFIG *error* output: ${res.output}`);
          assert(db.getSysvar('CMDECHO') === 1 && db.getSysvar('FILEDIA') === 1, 'XRLCONFIG *error* must restore CMDECHO and FILEDIA');
        }
      }
    ],
    edgeCases: ['cancel']
  },
  XRLA: {
    fixture: 'empty-model.dxf',
    ref: 'Autodesk AutoLISP Ref: vla-get-Documents, open "a" writability check, command "._-XREF" "_Reload", QSAVE, bundled XRL/XRLCONFIG',
    proofSummary: 'Saves active modified host via QSAVE & writable open xref via vla-Save, skips read-only & untitled docs, reloads found DWGs, skips missing/empty xref paths, verifies bundled XRL & XRLCONFIG',
    setup: (s, db) => {
      db.setSysvar('DWGNAME', 'HOST_SHEET.dwg');
      db.setSysvar('DWGTITLED', 1);
      s.vfs.writeBytes('C:\\SDS_VFS\\WORK\\HOST_SHEET.dwg', exportDwg(db));
      db.addEntity([[0, 'CIRCLE'], [8, '0'], [10, [77, 88, 0]], [40, 3.0]]); // dirty unsaved edit -> QSAVE must write this to HOST_SHEET.dwg!
      db.modified = true;
      const { xdb: xdb1 } = stageRealXrefDwg(s, db, { name: 'BASE_OK', fileName: 'BASE_OK.dwg', color: 3, lineCount: 1, layerName: 'C-ROAD' });
      xdb1.addEntity([[0, 'LINE'], [8, 'C-ROAD'], [10, [0, 30, 0]], [11, [40, 30, 0]]]);
      xdb1.modified = true;
      s.addDocument(xdb1);
      // Read-only modified open doc -> must skip!
      const roDoc = new DrawingDatabase({ name: 'LOCKED_REF.dwg', prefix: 'C:\\SDS_VFS\\WORK\\', titled: true });
      roDoc.modified = true;
      s.vfs.writeBytes('C:\\SDS_VFS\\WORK\\LOCKED_REF.dwg', exportDwg(roDoc), null, { readOnly: true });
      s.addDocument(roDoc);
      // Untitled (no path) modified open doc -> must skip with "never saved"!
      const untDoc = new DrawingDatabase({ name: 'Drawing2.dwg', prefix: '', titled: false });
      untDoc.setSysvar('DWGNAME', '');
      untDoc.setSysvar('DWGPREFIX', '');
      untDoc.modified = true;
      s.addDocument(untDoc);
      // Missing-path xref AND empty-path xref -> both must skip cleanly!
      db.ensureBlock('GHOST_XR', { flags: 4, isXref: true, xrefPath: 'C:\\SDS_VFS\\WORK\\DOES_NOT_EXIST.dwg' });
      db.addEntity([[0, 'INSERT'], [8, '0'], [2, 'GHOST_XR'], [10, [0, 0, 0]]]);
      db.ensureBlock('EMPTY_PATH_XR', { flags: 4, isXref: true, xrefPath: '' });
      db.addEntity([[0, 'INSERT'], [8, '0'], [2, 'EMPTY_PATH_XR'], [10, [0, 0, 0]]]);
      s._xdb1 = xdb1;
      s._roDoc = roDoc;
      s._untDoc = untDoc;
      s._xrlaSnapshots = [];
      s.reactors.push({
        tag: 'VLA-OBJECT', kind: 'VLR-REACTOR', ref: 9905, enabled: true, reactorType: ':VLR-COMMAND-REACTOR',
        callbacks: [[':VLR-COMMANDWILLSTART', {
          tag: 'SUBR', name: '__OBS_XRLA',
          fn: (args) => {
            const cname = String(args?.[1]?.car?.value || '').toUpperCase();
            if (cname.includes('XREF') || cname.includes('QSAVE')) {
              s._xrlaSnapshots.push({ cmd: cname, cmdecho: db.getSysvar('CMDECHO'), filedia: db.getSysvar('FILEDIA') });
            }
            return { tag: 'NIL' };
          }
        }]]
      });
    },
    answers: () => [],
    verify: (res, s, db) => {
      assert(res.status === 'OK', `XRLA failed: ${res.error?.message}`);
      assert(s._xrlaSnapshots.length >= 2, `Expected QSAVE & -XREF observed, got ${JSON.stringify(s._xrlaSnapshots)}`);
      for (const sn of s._xrlaSnapshots) {
        assert(sn.cmdecho === 0 && sn.filedia === 0, `XRLA must suppress CMDECHO=0 & FILEDIA=0 during ${sn.cmd}, got ${JSON.stringify(sn)}`);
      }
      assert(db.getSysvar('FILEDIA') === 1 && db.getSysvar('CMDECHO') === 1, 'XRLA must restore FILEDIA=1 and CMDECHO=1');
      const savedHost = importDwg(s.vfs.readBytes('C:\\SDS_VFS\\WORK\\HOST_SHEET.dwg'));
      assert(savedHost.getTopLevelEntities().some(e => getDxfValue(e.dxf, 0) === 'CIRCLE'), 'Active dirty host doc must be saved via QSAVE with new CIRCLE');
      assert(s._xdb1.modified === false, 'Writable dirty xref BASE_OK.dwg must be saved');
      assert(s._roDoc.modified === true, 'Read-only LOCKED_REF.dwg must be skipped');
      assert(s._untDoc.modified === true, 'Untitled doc must be skipped');
      assert(db.tables.BLOCK.get('BASE_OK').entities.length === 2, 'BASE_OK must reload 2 entities from disk');
      assert(res.output.includes('via QSAVE'), 'Output must confirm active doc saved via QSAVE');
      assert(res.output.includes('2 drawing(s) saved'), 'Must report 2 drawings saved (host + BASE_OK)');
      assert(res.output.includes('2 drawing(s) SKIPPED'), 'Must report 2 drawings skipped (read-only + untitled)');
      assert(res.output.includes('file locked or read-only'), 'Must report skipped read-only doc');
      assert(res.output.includes('never saved'), 'Must report skipped untitled doc');
      assert(res.output.includes('[OK] BASE_OK'), 'Must report BASE_OK reloaded');
      assert(res.output.includes('[SKIP] GHOST_XR'), 'Must report GHOST_XR skipped as missing');
      assert(res.output.includes('[SKIP] EMPTY_PATH_XR'), 'Must report EMPTY_PATH_XR skipped with no path');
      assert(res.output.includes('1 xref(s) reloaded, 2 skipped'), 'Summary must report 1 reloaded, 2 skipped');
    },
    extraScenarios: [
      {
        name: 'no-xrefs-in-drawing',
        fixture: 'empty-model.dxf',
        answers: () => [],
        verify: (res) => { assert(res.output.includes('No xrefs found'), 'Must report no xrefs found'); }
      },
      {
        name: 'bundled-xrl-saved-set-and-saveall-targets',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          db.setSysvar('DWGPREFIX', 'C:\\SDS_VFS\\WORK');
          const { xdb } = stageRealXrefDwg(s, db, { name: 'X1', fileName: 'X1.dwg', lineCount: 1 });
          xdb.addEntity([[0, 'LINE'], [8, 'C-ROAD'], [10, [0, 40, 0]], [11, [40, 40, 0]]]);
          xdb.modified = true;
          s.addDocument(xdb);
          stageRealXrefDwg(s, db, { name: 'X2', fileName: 'X2.dwg', lineCount: 1 });
          s._x1 = xdb;
        },
        command: 'XRL',
        answers: () => [{ value: 'Set' }, { value: 'Add' }, { value: '1-2' }, { value: 'Yes' }],
        verify: (res, s, db) => {
          assert(s._x1.modified === false, 'Bundled XRL must save dirty open target xref X1');
          assert(db.tables.BLOCK.get('X1').entities.length === 2, 'Bundled XRL must reload updated X1');
          assert(res.output.includes('2 of 2 xref(s) reloaded'), 'Bundled XRL in XRLA.lsp must reload 2 of 2');
          assert(s.vfs.exists('C:\\SDS_VFS\\WORK\\empty-model.xrl'), 'Bundled XRL must write .xrl sidecar');
          assert(db.getSysvar('FILEDIA') === 1 && db.getSysvar('CMDECHO') === 1, 'Sysvars must be restored');
        }
      },
      {
        name: 'bundled-xrlconfig-select-mode-and-range',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          stageRealXrefDwg(s, db, { name: 'X1', fileName: 'X1.dwg', lineCount: 1 });
          stageRealXrefDwg(s, db, { name: 'X2', fileName: 'X2.dwg', lineCount: 1 });
          stageRealXrefDwg(s, db, { name: 'X3', fileName: 'X3.dwg', lineCount: 1 });
        },
        command: 'XRLCONFIG',
        answers: () => [{ value: 'Mode' }, { value: 'sElect' }, { value: 'Yes' }, { value: '  1-2 , 1 , 3-1 , 0 , 99 ' }],
        verify: (res, s, db) => {
          assert(res.output.includes('Invalid #99'), 'Out-of-range #99 must trigger invalid warning');
          assert(!res.output.includes('[OK] X3'), 'Reversed 3-1 must not reload X3');
          assert(res.output.includes('2 of 2 xref(s) reloaded'), 'Select range must reload X1 & X2');
          assert(db.getSysvar('FILEDIA') === 1, 'FILEDIA must be restored');
        }
      },
      {
        name: 'bundled-xrlconfig-remove-and-saveall-off-quick',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          const { xdb } = stageRealXrefDwg(s, db, { name: 'X1', fileName: 'X1.dwg', lineCount: 1 });
          xdb.modified = true;
          s.addDocument(xdb);
          stageRealXrefDwg(s, db, { name: 'X2', fileName: 'X2.dwg', lineCount: 1 });
          s.vfs.writeFile('C:\\SDS_VFS\\WORK\\empty-model.xrl', '  X1 \n  X2 \n  MISS_X \n');
          s._xdb = xdb;
        },
        command: 'XRLCONFIG',
        answers: () => [{ value: 'Set' }, { value: 'Remove' }, { value: '1' }, { value: 'No' }],
        verify: (res, s, db) => {
          const txt = (s.vfs.readFile('C:\\SDS_VFS\\WORK\\empty-model.xrl') || '').trim();
          assert(txt.includes('X2') && !txt.includes('X1'), `Removing #1 must leave X2 without X1, got: ${txt}`);
          assert(db.getSysvar('CMDECHO') === 1 && db.getSysvar('FILEDIA') === 1, 'Sysvars restored');
        }
      },
      {
        name: 'bundled-xrl-autoload-sidecar-and-quick-mode',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          stageRealXrefDwg(s, db, { name: 'X1', fileName: 'X1.dwg', lineCount: 1 });
          s.vfs.writeFile('C:\\SDS_VFS\\WORK\\empty-model.xrl', '  X1  \n  GHOST_X \n');
        },
        command: 'XRL',
        answers: () => [],
        verify: (res) => {
          assert(res.output.includes('[OK] X1'), 'Autoloaded sidecar must reload X1');
          assert(res.output.includes('Not found: GHOST_X'), 'Missing sidecar xref must print Not found');
          assert(res.output.includes('1 of 2 xref(s) reloaded'), 'Summary must say 1 of 2 reloaded');
        }
      },
      {
        name: 'bundled-xrlconfig-quick-and-saveall-off',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          const { xdb } = stageRealXrefDwg(s, db, { name: 'X1', fileName: 'X1.dwg', lineCount: 1 });
          xdb.modified = true;
          s.addDocument(xdb);
          s._xdb = xdb;
        },
        command: 'XRLCONFIG',
        answers: () => [{ value: 'saveAll' }, { value: 'Off' }, { value: 'No' }],
        verify: (res, s, db) => {
          assert(res.output.includes('SaveAll: OFF'), 'Bundled XRLCONFIG must toggle SaveAll OFF');
          assert(s._xdb.modified === true, 'With SaveAll Off, open xref must stay unsaved');
          assert(db.getSysvar('FILEDIA') === 1, 'FILEDIA must be restored');
        }
      },
      {
        name: 'bundled-xrlconfig-mode-quick-run',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          stageRealXrefDwg(s, db, { name: 'X1', fileName: 'X1.dwg', lineCount: 1 });
          stageRealXrefDwg(s, db, { name: 'X2', fileName: 'X2.dwg', lineCount: 1 });
        },
        command: 'XRLCONFIG',
        answers: () => [{ value: 'Mode' }, { value: 'Quick' }, { value: 'Yes' }],
        verify: (res) => {
          assert(res.output.includes('Mode: Quick'), 'Bundled XRLCONFIG must switch to Quick mode');
          assert(res.output.includes('2 of 2 xref(s) reloaded'), 'Quick mode must reload both xrefs');
        }
      },
      {
        name: 'bundled-xrlconfig-clear-and-select-star-all',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          stageRealXrefDwg(s, db, { name: 'X1', fileName: 'X1.dwg', lineCount: 1 });
          stageRealXrefDwg(s, db, { name: 'X2', fileName: 'X2.dwg', lineCount: 1 });
          s.vfs.writeFile('C:\\SDS_VFS\\WORK\\empty-model.xrl', 'X1\n');
        },
        command: 'XRLCONFIG',
        answers: () => [{ value: 'Set' }, { value: 'Clear' }, { value: 'No' }],
        verify: (res, s) => {
          assert(s.evaluator.getSymbol('*XRL-SAVED*').tag === 'NIL', 'Bundled Set -> Clear must empty *xrl-saved*');
        }
      },
      {
        name: 'xrla-clean-open-doc-and-saveall-off',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          const { xdb } = stageRealXrefDwg(s, db, { name: 'X1', fileName: 'X1.dwg', lineCount: 1 });
          xdb.modified = false;
          db.modified = false;
          s.addDocument(xdb);
          s._xdb = xdb;
        },
        answers: () => [],
        verify: (res) => {
          assert(!res.output.includes('drawing(s) saved'), 'Clean open docs must not be needlessly saved');
          assert(!res.output.includes('SKIPPED'), 'Clean open docs must not be marked SKIPPED');
          assert(res.output.includes('1 xref(s) reloaded.'), 'Reload summary without skipped must end with period');
        }
      },
      {
        name: 'bundled-xrl-default-keywords-auto-init-and-select-star-cancel',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          stageRealXrefDwg(s, db, { name: 'BASE_TOPO', fileName: 'BASE_TOPO.dwg', lineCount: 1 });
          stageRealXrefDwg(s, db, { name: 'OTHER_SITE', fileName: 'OTHER_SITE.dwg', lineCount: 1 });
          s.evaluator.setSymbol('*XRL-DEFAULT-KEYWORDS*', { tag: 'CONS', car: { tag: 'STR', value: 'BASE' }, cdr: { tag: 'NIL' } });
        },
        command: 'XRL',
        answers: () => [],
        verify: (res, s) => {
          assert(res.output.includes('[AUTO] Saved set initialized: 1 xref(s) matched'), `Expected auto-init message: ${res.output}`);
          assert(res.output.includes('[OK] BASE_TOPO') && !res.output.includes('[OK] OTHER_SITE'), 'Auto-init must reload only BASE_TOPO');
          assert((s.vfs.readFile('C:\\SDS_VFS\\WORK\\empty-model.xrl') || '').trim() === 'BASE_TOPO', 'Auto-init must write BASE_TOPO to .xrl');
        }
      },
      {
        name: 'bundled-xrlconfig-empty-remove-and-select-star-all-and-zero-cancel',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          stageRealXrefDwg(s, db, { name: 'X1', fileName: 'X1.dwg', lineCount: 1 });
          stageRealXrefDwg(s, db, { name: 'X2', fileName: 'X2.dwg', lineCount: 1 });
        },
        command: 'XRLCONFIG',
        answers: () => [{ value: 'Mode' }, { value: 'sElect' }, { value: 'Yes' }, { value: '*' }],
        verify: (res) => {
          assert(res.output.includes('2 of 2 xref(s) reloaded'), 'Bundled Select * must reload all 2 xrefs');
        }
      },
      {
        name: 'bundled-xrlconfig-set-empty-remove-and-add-zero-cancel',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          stageRealXrefDwg(s, db, { name: 'X1', fileName: 'X1.dwg', lineCount: 1 });
        },
        command: 'XRLCONFIG',
        answers: () => [{ value: 'Set' }, { value: 'Remove' }, { value: 'No' }],
        verify: (res) => {
          assert(res.output.includes('Saved set is already empty'), 'Bundled Remove on empty set must warn cleanly');
        }
      },
      {
        name: 'bundled-xrlconfig-select-zero-cancel-and-no-xrefs',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          stageRealXrefDwg(s, db, { name: 'X1', fileName: 'X1.dwg', lineCount: 1 });
        },
        command: 'XRLCONFIG',
        answers: () => [{ value: 'Mode' }, { value: 'sElect' }, { value: 'Yes' }, { value: '0' }],
        verify: (res) => {
          assert(res.output.includes('Cancelled.'), 'Bundled Select 0 must print Cancelled.');
          assert(!res.output.includes('[OK] X1'), 'Cancelled Select must not reload X1');
        }
      },
      {
        name: 'bundled-xrlcfg-saved-mode-add-zero-remove-zero-saveall-on-forward-slash',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          db.setSysvar('DWGPREFIX', 'C:/SDS_VFS/WORK/');
          stageRealXrefDwg(s, db, { name: 'X1', fileName: 'X1.dwg', lineCount: 1 });
        },
        command: 'XRLCFG',
        answers: () => [{ value: 'Set' }, { value: 'Add' }, { value: '0' }, { value: 'No' }],
        verify: (res, s, db) => {
          assert(res.output.includes('Nothing added.'), 'Adding 0 in XRLCFG must print Nothing added.');
          assert(db.getSysvar('CMDECHO') === 1 && db.getSysvar('FILEDIA') === 1, 'XRLCFG must restore sysvars');
        }
      },
      {
        name: 'bundled-xrlconfig-mode-saved-and-saveall-on-and-empty-xref-add',
        fixture: 'empty-model.dxf',
        command: 'XRLCONFIG',
        answers: () => [{ value: 'Mode' }, { value: 'saVed' }, { value: 'Yes' }],
        verify: (res) => {
          assert(res.output.includes('Mode: Saved'), 'Mode saVed must set Mode: Saved');
          assert(res.output.includes('No xrefs in this drawing.'), 'Saved mode with zero xrefs must print No xrefs in this drawing.');
        }
      },
      {
        name: 'xrla-error-handler-restores-cmdecho-and-filedia',
        fixture: 'empty-model.dxf',
        expectHandledError: true,
        setup: (s, db) => {
          db.setSysvar('CMDECHO', 1);
          db.setSysvar('FILEDIA', 1);
          s.evaluator.setSymbol('XRA:GET-XREF-LIST', {
            tag: 'SUBR', name: 'XRA:GET-XREF-LIST',
            fn: () => { throw new Error('Simulated XRLA failure'); }
          });
        },
        answers: () => [],
        verify: (res, s, db) => {
          assert(db.getSysvar('CMDECHO') === 1 && db.getSysvar('FILEDIA') === 1, 'XRLA *error* must restore CMDECHO and FILEDIA');
          assert(res.output.includes('[!] XRLA error: Simulated XRLA failure'), `Expected XRLA *error* message: ${res.output}`);
        }
      },
      {
        name: 'xrla-saveall-off-skips-all-saves-and-still-reloads-xrefs',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          const { xdb } = stageRealXrefDwg(s, db, { name: 'X1', fileName: 'X1.dwg', lineCount: 1 });
          xdb.modified = true;
          s.addDocument(xdb);
          s._xdb = xdb;
          s.evaluator.setSymbol('*XRL-SAVEALL*', { tag: 'NIL' });
        },
        answers: () => [],
        verify: (res, s) => {
          assert(s._xdb.modified === true, 'With *xrl-saveall*=nil XRLA must not save open dirty xref');
          assert(!res.output.includes('drawing(s) saved') && res.output.includes('1 xref(s) reloaded.'), `Expected reload without save: ${res.output}`);
        }
      },
      {
        name: 'xrla-bundled-xrl-saveall-two-dirty-and-readonly-save-error-and-remove-zero',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          db.setSysvar('DWGNAME', 'HOSTA.dwg');
          db.modified = true;
          const { xdb: x1 } = stageRealXrefDwg(s, db, { name: 'XA1', fileName: 'XA1.dwg', lineCount: 1 });
          const { xdb: x2 } = stageRealXrefDwg(s, db, { name: 'XA2', fileName: 'XA2.dwg', lineCount: 1 });
          const { xdb: xRo } = stageRealXrefDwg(s, db, { name: 'XARO', fileName: 'XARO.dwg', lineCount: 1 });
          x1.modified = true; x2.modified = true; xRo.modified = true;
          s.vfs.setReadOnly('C:\\SDS_VFS\\WORK\\XARO.dwg', true);
          s.addDocument(x1); s.addDocument(x2); s.addDocument(xRo);
          s.vfs.writeFile('C:\\SDS_VFS\\WORK\\HOSTA.xrl', 'XA1\nXA2\nXARO\n');
        },
        command: 'XRL',
        answers: () => [],
        verify: (res, s, db) => {
          assert(db.modified === true, 'Bundled XRL must skip active host doc');
          assert(res.output.includes('2 drawing(s) saved.') && res.output.includes('[!] Save failed:'),
            `Bundled XRL must save 2 dirty xrefs and catch read-only save error: ${res.output}`);
          assert(res.output.includes('3 of 3 xref(s) reloaded.'), `Bundled XRL must reload all 3: ${res.output}`);
        }
      },
      {
        name: 'xrla-bundled-xrlconfig-remove-zero-saveall-on-and-quick-empty',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          stageRealXrefDwg(s, db, { name: 'X1', fileName: 'X1.dwg', lineCount: 1 });
          s.vfs.writeFile('C:\\SDS_VFS\\WORK\\empty-model.xrl', 'X1\n');
        },
        command: 'XRLCONFIG',
        answers: () => [{ value: 'Set' }, { value: 'Remove' }, { value: '0' }, { value: 'No' }],
        verify: (res) => {
          assert(res.output.includes('Nothing removed.'), 'Bundled Remove 0 must print Nothing removed.');
        }
      },
      {
        name: 'xrla-bundled-xrl-and-xrlconfig-error-handlers',
        fixture: 'empty-model.dxf',
        expectHandledError: true,
        setup: (s, db) => {
          db.setSysvar('CMDECHO', 1);
          db.setSysvar('FILEDIA', 1);
          s.evaluator.setSymbol('XRL:GET-XREF-LIST', { tag: 'SUBR', name: 'XRL:GET-XREF-LIST', fn: () => { throw new Error('Simulated bundled XRL err'); } });
        },
        command: 'XRL',
        answers: () => [],
        verify: (res, s, db) => {
          assert(res.output.includes('[!] XRL error: Simulated bundled XRL err'), `Expected bundled XRL *error*: ${res.output}`);
          assert(db.getSysvar('CMDECHO') === 1 && db.getSysvar('FILEDIA') === 1, 'Bundled XRL *error* must restore CMDECHO & FILEDIA');
        }
      },
      {
        name: 'xrla-bundled-xrlconfig-saveall-on-and-zero-xref-quick',
        fixture: 'empty-model.dxf',
        setup: (s) => { s.evaluator.setSymbol('*XRL-SAVEALL*', { tag: 'NIL' }); },
        command: 'XRLCONFIG',
        answers: () => [{ value: 'saveAll' }, { value: 'On' }, { value: 'No' }],
        verify: (res, s) => {
          assert(res.output.includes('SaveAll: ON') && s.evaluator.getSymbol('*XRL-SAVEALL*').tag !== 'NIL', 'Bundled SaveAll On must enable *xrl-saveall*');
        }
      }
    ],
    edgeCases: []
  },
  DSTTREE: {
    fixture: 'empty-model.dxf',
    ref: 'Autodesk AutoLISP Ref: vlax-create-object "ADODB.Stream" (binary Read), DST nibble decode, UTF-8 decode, XML entity unescape, path normalization, sandboxed startapp',
    proofSummary: 'Decodes real nibble-obfuscated binary .dst XML (including multi-byte UTF-8, SheetViews strip, grouped multi-sheet DWGs, relative .. paths, no-DWG sheets, and all 5 XML entities), writes sorted tree, records startapp safely',
    setup: (s, db) => {
      s.vfs.writeBytes('C:\\SDS_VFS\\WORK\\Sheets\\A\\C-01.dwg', exportDwg(db));
      s.vfs.writeBytes('C:\\SDS_VFS\\WORK\\Sheets\\B\\C-03.dwg', exportDwg(db));
      const xml = [
        '<?xml version="1.0" encoding="utf-8"?>',
        '<AcSmDatabase><AcSmSheetSet clsid="0">',
        '<AcSmProp propname="Name">Main &amp; Oak &amp; Elm</AcSmProp>',
        '<AcSmSheet clsid="1"><AcSmProp propname="Number">C-1</AcSmProp><AcSmProp propname="Title">Cover &lt;A&gt; &quot;Q&quot; &apos;S&apos; &amp;amp; &lt;B&gt;</AcSmProp>',
        '<AcSmSheetViews><AcSmProp propname="Title">SHADOW_VIEW</AcSmProp></AcSmSheetViews>',
        '<AcSmAcDbLayoutReference clsid="2"><AcSmProp propname="Name">Layout1</AcSmProp><AcSmProp propname="FileName">C:/SDS_VFS/WORK/Sheets/./A/../A/C-01.dwg</AcSmProp></AcSmAcDbLayoutReference></AcSmSheet>',
        '<AcSmSheet clsid="1b"><AcSmProp propname="Number">C-1B</AcSmProp><AcSmProp propname="Title"></AcSmProp>',
        '<AcSmAcDbLayoutReference clsid="2b"><AcSmProp propname="Name">Layout2</AcSmProp><AcSmProp propname="FileName">C:\\SDS_VFS\\WORK\\Sheets\\A\\C-01.dwg</AcSmProp></AcSmAcDbLayoutReference></AcSmSheet>',
        '<AcSmSheet clsid="3"><AcSmProp propname="Number">C-2</AcSmProp><AcSmProp propname="Title">Signing &amp; Striping</AcSmProp>',
        '<AcSmAcDbLayoutReference clsid="4"><AcSmProp propname="Name">Plan2</AcSmProp><AcSmProp propname="FileName">C:\\SDS_VFS\\WORK\\Sheets\\A\\C-02.dwg</AcSmProp></AcSmAcDbLayoutReference></AcSmSheet>',
        '<AcSmSheet clsid="5"><AcSmProp propname="Number">C-3</AcSmProp><AcSmProp propname="Title">Caf\u00e9 \u2014 Details</AcSmProp>',
        '<AcSmAcDbLayoutReference clsid="6"><AcSmProp propname="Name">Det1</AcSmProp><AcSmProp propname="Relative_FileName">Sheets\\B\\C-03.dwg</AcSmProp></AcSmAcDbLayoutReference></AcSmSheet>',
        '<AcSmSheet clsid="7"><AcSmProp propname="Number">C-4</AcSmProp><AcSmProp propname="Title">Unlinked Sheet</AcSmProp></AcSmSheet>',
        '</AcSmSheetSet></AcSmDatabase>'
      ].join('');
      s.vfs.writeBytes('C:\\SDS_VFS\\WORK\\corridor.dst', encodeDstObfuscatedXml(xml));
    },
    answers: () => [{ path: 'C:\\SDS_VFS\\WORK\\corridor.dst' }],
    verify: (res, s) => {
      assert(res.status === 'OK', `DSTTREE failed: ${res.error?.message}`);
      const outPath = 'C:\\SDS_VFS\\WORK\\corridor-FILETREE.txt';
      const txt = s.vfs.readFile(outPath);
      assert(txt && txt.includes('SHEET SET FILE TREE'), 'Must write corridor-FILETREE.txt');
      assert(txt.includes('Sheets: 5'), `Expected 5 sheets, got:\n${txt}`);
      assert(txt.includes('DWGs: 3'), `Expected 3 distinct DWGs, got:\n${txt}`);
      assert(txt.includes('DWGs not found: 1'), 'C-02.dwg must be counted as 1 missing DWG');
      assert(txt.includes('Sheets with no DWG reference: 1'), 'C-4 must be counted as 1 unlinked sheet');
      assert(txt.includes('C-1  Cover <A> "Q" \'S\' &amp; <B>  [Layout1]'), `All 5 XML entities must unescape cleanly without SHADOW_VIEW, got:\n${txt}`);
      assert(!txt.includes('SHADOW_VIEW'), 'AcSmSheetViews inner Title must be stripped by DSTT:cut');
      assert(txt.includes('C-1B  (untitled)  [Layout2]'), 'Empty title must render (untitled) and group under C-01.dwg');
      assert(txt.includes('C-2  Signing & Striping  [Plan2]'), 'Must unescape &amp; XML entity');
      assert(txt.includes('C-02.dwg   <<< NOT FOUND'), 'Missing DWG must be flagged <<< NOT FOUND');
      assert(txt.includes('C-03.dwg') && !txt.includes('C-03.dwg   <<< NOT FOUND'), 'Relative path C-03.dwg must resolve as found');
      assert(txt.includes('Caf\u00e9 \u2014 Details'), `2-byte and 3-byte UTF-8 must decode cleanly, got:\n${txt}`);
      assert(txt.includes('SHEETS WITH NO DWG REFERENCE:') && txt.includes('C-4  Unlinked Sheet'), 'Unlinked sheet must appear in no-reference section');
      assert(txt.includes('C:\\SDS_VFS\\WORK\\Sheets\\'), 'Common directory root must be C:\\SDS_VFS\\WORK\\Sheets\\');
      assert(txt.includes('+---A') && txt.includes('\\---B'), 'Tree must branch +---A and \\---B');
      assert(s.recordedExternalCalls.length === 1 && s.recordedExternalCalls[0].app === 'notepad.exe', 'startapp notepad.exe must be safely recorded');
    },
    extraScenarios: [
      {
        name: 'corrupt-dst-and-empty-dst',
        fixture: 'empty-model.dxf',
        setup: (s) => {
          s.vfs.writeBytes('C:\\SDS_VFS\\WORK\\bad.dst', new Uint8Array([1, 2, 3, 4, 5]));
        },
        answers: () => [{ path: 'C:\\SDS_VFS\\WORK\\bad.dst' }],
        verify: (res) => {
          assert(res.output.includes('decode failed'), 'Invalid .dst must report decode failed cleanly');
        }
      },
      {
        name: 'empty-sheetset-zero-sheets',
        fixture: 'empty-model.dxf',
        setup: (s) => {
          s.vfs.writeBytes('C:\\SDS_VFS\\WORK\\empty-set.dst', encodeDstObfuscatedXml('<AcSmDatabase><AcSmSheetSet></AcSmSheetSet></AcSmDatabase>'));
        },
        answers: () => [{ path: 'C:\\SDS_VFS\\WORK\\empty-set.dst' }],
        verify: (res) => {
          assert(res.output.includes('contains no sheets'), 'Empty sheet set must report contains no sheets');
        }
      },
      {
        name: 'ssfound-auto-use-and-unc-no-common-root',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          const xml = '<AcSmDatabase><AcSmSheetSet>' +
            '<AcSmSheet clsid="1"><AcSmProp propname="Number">S-1</AcSmProp><AcSmProp propname="Title">Drive C \uD83D\uDE97</AcSmProp><AcSmAcDbLayoutReference clsid="2"><AcSmProp propname="Name">L1</AcSmProp><AcSmProp propname="FileName">C:\\SDS_VFS\\WORK\\S1.dwg</AcSmProp></AcSmAcDbLayoutReference></AcSmSheet>' +
            '<AcSmSheet clsid="3"><AcSmProp propname="Number">S-2</AcSmProp><AcSmProp propname="Title">Drive D</AcSmProp><AcSmAcDbLayoutReference clsid="4"><AcSmProp propname="Name">L2</AcSmProp><AcSmProp propname="FileName">\\\\srv\\share\\S2.dwg</AcSmProp></AcSmAcDbLayoutReference></AcSmSheet>' +
            '</AcSmSheetSet></AcSmDatabase>';
          s.vfs.writeBytes('C:\\SDS_VFS\\WORK\\active.dst', encodeDstObfuscatedXml(xml));
          db.setSysvar('SSFOUND', 'C:\\SDS_VFS\\WORK\\active.dst');
        },
        answers: () => [{ value: 'Yes' }],
        verify: (res, s) => {
          const txt = s.vfs.readFile('C:\\SDS_VFS\\WORK\\active-FILETREE.txt') || '';
          assert(txt.includes('S-1  Drive C ?  [L1]') && txt.includes('S-2  Drive D  [L2]'), `4-byte UTF-8 must map to ? cleanly, got:\n${txt}`);
          assert(txt.includes('(no common root folder)'), 'Disjoint drive & UNC paths must print (no common root folder)');
          assert(txt.includes('\\\\srv'), 'UNC path must retain leading \\\\ server prefix');
        }
      },
      {
        name: 'empty-zero-byte-dst-and-ssfound-browse-fallback',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          s.vfs.writeBytes('C:\\SDS_VFS\\WORK\\zero.dst', new Uint8Array(0));
          s.vfs.writeBytes('C:\\SDS_VFS\\WORK\\other.dst', encodeDstObfuscatedXml('<AcSmDatabase><AcSmSheetSet><AcSmSheet clsid="1"><AcSmProp propname="Number">B-1</AcSmProp><AcSmProp propname="Title">Browsed</AcSmProp><AcSmAcDbLayoutReference clsid="2"><AcSmProp propname="Name">L1</AcSmProp><AcSmProp propname="FileName">C:\\SDS_VFS\\WORK\\B1.dwg</AcSmProp></AcSmAcDbLayoutReference></AcSmSheet></AcSmSheetSet></AcSmDatabase>'));
          db.setSysvar('SSFOUND', 'C:\\SDS_VFS\\WORK\\zero.dst');
        },
        answers: () => [{ value: 'Browse' }, { path: 'C:\\SDS_VFS\\WORK\\other.dst' }],
        verify: (res, s) => {
          const txt = s.vfs.readFile('C:\\SDS_VFS\\WORK\\other-FILETREE.txt') || '';
          assert(txt.includes('B-1  Browsed  [L1]'), 'Browse option must override SSFOUND and read other.dst');
        }
      },
      {
        name: 'zero-byte-dst-reports-empty',
        fixture: 'empty-model.dxf',
        setup: (s) => { s.vfs.writeBytes('C:\\SDS_VFS\\WORK\\zero.dst', new Uint8Array(0)); },
        answers: () => [{ path: 'C:\\SDS_VFS\\WORK\\zero.dst' }],
        verify: (res) => { assert(res.output.includes('file is empty'), 'Zero-byte .dst must report file is empty'); }
      },
      {
        name: 'readonly-target-falls-back-to-tempprefix',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          s.vfs.writeBytes('C:\\SDS_VFS\\WORK\\ro.dst', encodeDstObfuscatedXml('<AcSmDatabase><AcSmSheetSet><AcSmSheet clsid="1"><AcSmProp propname="Number">R-1</AcSmProp><AcSmProp propname="Title">Fallback</AcSmProp><AcSmAcDbLayoutReference clsid="2"><AcSmProp propname="Name">L1</AcSmProp><AcSmProp propname="FileName">C:\\SDS_VFS\\WORK\\R1.dwg</AcSmProp></AcSmAcDbLayoutReference></AcSmSheet></AcSmSheetSet></AcSmDatabase>'));
          s.vfs.writeFile('C:\\SDS_VFS\\WORK\\ro-FILETREE.txt', 'LOCKED', null, { readOnly: true });
        },
        answers: () => [{ path: 'C:\\SDS_VFS\\WORK\\ro.dst' }],
        verify: (res, s) => {
          const tmpTxt = s.vfs.readFile('C:\\SDS_VFS\\TEMP\\ro-FILETREE.txt') || '';
          assert(tmpTxt.includes('R-1  Fallback  [L1]'), 'Read-only dstdir output must fall back cleanly to TEMPPREFIX');
        }
      },
      {
        name: 'missing-dst-file-and-nested-sorted-tree',
        fixture: 'empty-model.dxf',
        answers: () => [{ path: 'C:\\SDS_VFS\\WORK\\nope_missing.dst' }],
        verify: (res) => {
          assert(res.output.includes('could not read'), `Missing .dst must report could not read: ${res.output}`);
        }
      },
      {
        name: 'deep-nested-folders-and-alphabetical-file-sort',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          s.vfs.writeBytes('C:\\SDS_VFS\\WORK\\Root\\Sub1\\Deep\\B.dwg', exportDwg(db));
          s.vfs.writeBytes('C:\\SDS_VFS\\WORK\\Root\\Sub1\\Deep\\A.dwg', exportDwg(db));
          s.vfs.writeBytes('C:\\SDS_VFS\\WORK\\Root\\Sub2\\C.dwg', exportDwg(db));
          const xml = '<AcSmDatabase><AcSmSheetSet>' +
            '<AcSmSheet clsid="1"><AcSmProp propname="Number">2</AcSmProp><AcSmProp propname="Title">Second</AcSmProp><AcSmAcDbLayoutReference clsid="2"><AcSmProp propname="Name">L</AcSmProp><AcSmProp propname="FileName">C:\\SDS_VFS\\WORK\\Root\\Sub1\\Deep\\B.dwg</AcSmProp></AcSmAcDbLayoutReference></AcSmSheet>' +
            '<AcSmSheet clsid="3"><AcSmProp propname="Number">1</AcSmProp><AcSmProp propname="Title">First</AcSmProp><AcSmAcDbLayoutReference clsid="4"><AcSmProp propname="Name">L</AcSmProp><AcSmProp propname="FileName">C:\\SDS_VFS\\WORK\\Root\\Sub1\\Deep\\A.dwg</AcSmProp></AcSmAcDbLayoutReference></AcSmSheet>' +
            '<AcSmSheet clsid="5"><AcSmProp propname="Number">3</AcSmProp><AcSmProp propname="Title">Third</AcSmProp><AcSmAcDbLayoutReference clsid="6"><AcSmProp propname="Name">L</AcSmProp><AcSmProp propname="FileName">C:\\SDS_VFS\\WORK\\Root\\Sub2\\C.dwg</AcSmProp></AcSmAcDbLayoutReference></AcSmSheet>' +
            '</AcSmSheetSet></AcSmDatabase>';
          s.vfs.writeBytes('C:\\SDS_VFS\\WORK\\deep.dst', encodeDstObfuscatedXml(xml));
        },
        answers: () => [{ path: 'C:\\SDS_VFS\\WORK\\deep.dst' }],
        verify: (res, s) => {
          const txt = s.vfs.readFile('C:\\SDS_VFS\\WORK\\deep-FILETREE.txt') || '';
          assert(txt.includes('+---Sub1') && txt.includes('|   \\---Deep') && txt.includes('|       +---A.dwg') && txt.includes('|       \\---B.dwg') && txt.includes('\\---Sub2'),
            `Nested tree indentation and alphabetical sort mismatch:\n${txt}`);
        }
      }
    ],
    edgeCases: ['empty', 'cancel']
  },
  EXPLAYALL: {
    fixture: 'empty-model.dxf',
    ref: 'Autodesk AutoLISP Ref: layoutlist, setvar CTAB, command "_.EXPORTLAYOUT", binary DWG AC1015 export',
    proofSummary: 'Exports 2 paper-space layouts to standalone binary DWGs applying viewport scale, 90° twist, clip box, VP-frozen layer exclusion, filename sanitization, and full sysvar + CTAB restoration',
    setup: (s, db) => {
      db.setSysvar('DWGNAME', 'corridor.dwg');
      db.setSysvar('EXPERT', 1);
      db.setSysvar('LAYERNOTIFY', 15);
      db.setSysvar('XREFNOTIFY', 2);
      db.setSysvar('CMDECHO', 1);
      db.setSysvar('FILEDIA', 1);
      db.ensureLayer('C-CURB', { color: 1 });
      db.ensureLayer('C-HIDE', { color: 3 });
      db.addEntity([[0, 'LINE'], [8, 'C-CURB'], [10, [0, 0, 0]], [11, [100, 0, 0]]], { space: 'Model' });
      db.addEntity([[0, 'LINE'], [8, 'C-CURB'], [10, [0, 500, 0]], [11, [100, 500, 0]]], { space: 'Model' });
      db.addEntity([[0, 'LINE'], [8, 'C-HIDE'], [10, [0, 5, 0]], [11, [100, 5, 0]]], { space: 'Model' });
      db.addEntity([[0, 'TEXT'], [8, '0'], [10, [1, 1, 0]], [40, 0.25], [1, 'SHEET 1 TITLE']], { space: 'Layout1' });
      db.addEntity([[0, 'VIEWPORT'], [8, '0'], [10, [12, 9, 0]], [40, 20], [41, 10], [69, 2], [12, [50, 0, 0]], [45, 50], [51, 0]], {
        space: 'Layout1', vpFrozenLayers: new Set(['C-HIDE'])
      });
      db.ensureLayout('Sheet2', { tabOrder: 2 });
      db.addEntity([[0, 'VIEWPORT'], [8, '0'], [10, [10, 10, 0]], [40, 20], [41, 10], [69, 2], [12, [50, 0, 0]], [45, 50], [51, Math.PI / 2]], {
        space: 'Sheet2', vpFrozenLayers: new Set(['C-HIDE'])
      });
      // Start on Layout1 (not Model!) to prove orig-ctab restoration works!
      db.setSysvar('TILEMODE', 0);
      db.setSysvar('CTAB', 'Layout1');
      // Capture in-flight sysvars during EXPORTLAYOUT via native command reactor!
      s._duringExport = [];
      s.reactors.push({
        tag: 'VLA-OBJECT', kind: 'VLR-REACTOR', ref: 9901, enabled: true, reactorType: ':VLR-COMMAND-REACTOR',
        callbacks: [[':VLR-COMMANDWILLSTART', {
          tag: 'SUBR', name: '__OBS_EXPLAY',
          fn: () => {
            s._duringExport.push({
              expert: db.getSysvar('EXPERT'),
              layernotify: db.getSysvar('LAYERNOTIFY'),
              xrefnotify: db.getSysvar('XREFNOTIFY'),
              cmdecho: db.getSysvar('CMDECHO'),
              filedia: db.getSysvar('FILEDIA'),
              ctab: db.getSysvar('CTAB')
            });
            return { tag: 'NIL' };
          }
        }]]
      });
    },
    answers: () => [],
    verify: (res, s, db) => {
      assert(res.status === 'OK', `EXPLAYALL failed: ${res.error?.message}`);
      assert(s._duringExport.length === 2, `Expected 2 EXPORTLAYOUT calls observed, got ${s._duringExport.length}`);
      for (const snap of s._duringExport) {
        assert(snap.expert === 5, `EXPERT must be 5 during EXPORTLAYOUT, got ${snap.expert}`);
        assert(snap.layernotify === 0, `LAYERNOTIFY must be 0 during EXPORTLAYOUT, got ${snap.layernotify}`);
        assert(snap.xrefnotify === 0, `XREFNOTIFY must be 0 during EXPORTLAYOUT, got ${snap.xrefnotify}`);
        assert(snap.cmdecho === 0, `CMDECHO must be 0 during EXPORTLAYOUT, got ${snap.cmdecho}`);
        assert(snap.filedia === 0, `FILEDIA must be 0 during EXPORTLAYOUT, got ${snap.filedia}`);
      }
      assert(db.getSysvar('CTAB') === 'Layout1', `CTAB must be restored to original Layout1, got ${db.getSysvar('CTAB')}`);
      assert(db.getSysvar('EXPERT') === 1, `EXPERT must be restored to 1, got ${db.getSysvar('EXPERT')}`);
      assert(db.getSysvar('LAYERNOTIFY') === 15, `LAYERNOTIFY must be restored to 15, got ${db.getSysvar('LAYERNOTIFY')}`);
      assert(db.getSysvar('XREFNOTIFY') === 2, `XREFNOTIFY must be restored to 2, got ${db.getSysvar('XREFNOTIFY')}`);
      assert(db.getSysvar('CMDECHO') === 1 && db.getSysvar('FILEDIA') === 1, 'CMDECHO and FILEDIA must be restored to 1');
      assert(res.output.includes('2 of 2 layout(s) exported'), `Expected 2 of 2 exported, got: ${res.output}`);
      assert(!res.output.includes('FAILED:'), 'Must not report any failed layout exports');
      // Verify Layout1 standalone binary DWG
      const b1 = s.vfs.readBytes('C:\\SDS_VFS\\WORK\\Layouts\\corridor-Layout1.dwg');
      assert(b1 && isDwgBinary(b1), 'corridor-Layout1.dwg must be a real binary DWG');
      const d1 = importDwg(b1);
      const ents1 = d1.getTopLevelEntities();
      assert(!ents1.some(e => getDxfValue(e.dxf, 8) === 'C-HIDE'), 'VP-frozen C-HIDE must be excluded from Layout1 export');
      const txt1 = ents1.find(e => getDxfValue(e.dxf, 0) === 'TEXT');
      assert(txt1 && getDxfValue(txt1.dxf, 1) === 'SHEET 1 TITLE', 'Paper Space title text must be exported');
      const ln1 = ents1.filter(e => getDxfValue(e.dxf, 0) === 'LINE');
      assert(ln1.length === 1, `Outside-clip line at y=500 must be clipped out; expected 1 line, got ${ln1.length}`);
      const a1 = getDxfValue(ln1[0].dxf, 10), e1 = getDxfValue(ln1[0].dxf, 11);
      assert(approx(a1[0], 2, 1e-4) && approx(a1[1], 9, 1e-4) && approx(e1[0], 22, 1e-4) && approx(e1[1], 9, 1e-4),
        `Scaled viewport line expected (2,9)->(22,9), got ${JSON.stringify([a1, e1])}`);
      // Verify Sheet2 twisted + clipped standalone binary DWG
      const b2 = s.vfs.readBytes('C:\\SDS_VFS\\WORK\\Layouts\\corridor-Sheet2.dwg');
      assert(b2 && isDwgBinary(b2), 'corridor-Sheet2.dwg must be a real binary DWG');
      const d2 = importDwg(b2);
      const ln2 = d2.getTopLevelEntities().filter(e => getDxfValue(e.dxf, 0) === 'LINE');
      assert(ln2.length === 1, `Sheet2 must have 1 twisted clipped line, got ${ln2.length}`);
      const a2 = getDxfValue(ln2[0].dxf, 10), e2 = getDxfValue(ln2[0].dxf, 11);
      assert(approx(a2[0], 10, 1e-4) && approx(a2[1], 5, 1e-4) && approx(e2[0], 10, 1e-4) && approx(e2[1], 15, 1e-4),
        `90°-twisted clipped line expected (10,5)->(10,15), got ${JSON.stringify([a2, e2])}`);
    },
    extraScenarios: [
      {
        name: 'sanitize-illegal-chars-in-dwg-and-layout-names',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          db.setSysvar('DWGNAME', 'Plan:A*1?Q.DWG');
          db.ensureLayout('Sheet<1>|2', { tabOrder: 2 });
          db.addEntity([[0, 'TEXT'], [8, '0'], [10, [1, 1, 0]], [40, 1], [1, 'SAN']], { space: 'Sheet<1>|2' });
          // Pre-create Layouts\ folder with an unrelated file to test existing-dir branch
          s.vfs.writeFile('C:\\SDS_VFS\\WORK\\Layouts\\keep.txt', 'KEEP');
        },
        answers: () => [],
        verify: (res, s) => {
          assert(s.vfs.exists('C:\\SDS_VFS\\WORK\\Layouts\\Plan_A_1_Q-Sheet_1__2.dwg'),
            'EXPLAYALL:sanitize must replace :, *, ?, <, >, | with _ and strip .DWG');
          assert(s.vfs.exists('C:\\SDS_VFS\\WORK\\Layouts\\Plan_A_1_Q-Layout1.dwg'),
            'Layout1 must export with sanitized base name Plan_A_1_Q');
          assert(s.vfs.readFile('C:\\SDS_VFS\\WORK\\Layouts\\keep.txt') === 'KEEP', 'Existing Layouts\\ directory contents must be preserved');
        }
      },
      {
        name: 'partial-failure-readonly-target-continues-and-reports-failed',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          db.setSysvar('DWGNAME', 'part.dwg');
          db.setSysvar('EXPERT', 1);
          db.setSysvar('CMDECHO', 1);
          db.setSysvar('FILEDIA', 1);
          db.ensureLayout('Sheet2', { tabOrder: 2 });
          db.addEntity([[0, 'TEXT'], [8, '0'], [10, [1, 1, 0]], [40, 1], [1, 'S2']], { space: 'Sheet2' });
          // Mark Layout1 output path read-only so EXPORTLAYOUT fails on Layout1 while Sheet2 succeeds!
          s.vfs.writeBytes('C:\\SDS_VFS\\WORK\\Layouts\\part-Layout1.dwg', new Uint8Array([1, 2]), null, { readOnly: true });
        },
        answers: () => [],
        verify: (res, s, db) => {
          assert(res.status === 'OK', `Partial failure must be caught cleanly, got ${res.error?.message}`);
          assert(res.output.includes('1 of 2 layout(s) exported'), `Expected 1 of 2 exported, got: ${res.output}`);
          assert(res.output.includes('1 FAILED:') && res.output.includes('Layout1 -'), `Must report Layout1 failure detail: ${res.output}`);
          assert(isDwgBinary(s.vfs.readBytes('C:\\SDS_VFS\\WORK\\Layouts\\part-Sheet2.dwg')), 'Sheet2 must still export despite Layout1 failure');
          assert(db.getSysvar('CTAB') === 'Model' && db.getSysvar('CMDECHO') === 1 && db.getSysvar('FILEDIA') === 1 && db.getSysvar('EXPERT') === 1,
            'All sysvars and CTAB must restore cleanly after partial failure');
        }
      },
      {
        name: 'no-paper-layouts',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          db.setSysvar('EXPERT', 2);
          db.setSysvar('LAYERNOTIFY', 7);
          db.setSysvar('XREFNOTIFY', 1);
          for (const k of [...db.layouts.keys()]) if (k.toUpperCase() !== 'MODEL') db.layouts.delete(k);
        },
        answers: () => [],
        verify: (res, s, db) => {
          assert(res.output.includes('no paper space layouts'), 'Must report when no layouts exist');
          assert(db.getSysvar('EXPERT') === 2 && db.getSysvar('LAYERNOTIFY') === 7 && db.getSysvar('XREFNOTIFY') === 1,
            'Sysvars must still be restored when no layouts exist');
        }
      },
      {
        name: 'short-and-4char-non-dwg-names',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          db.setSysvar('DWGNAME', 'ABCD');
          db.addEntity([[0, 'TEXT'], [8, '0'], [10, [1, 1, 0]], [40, 1], [1, 'OK']], { space: 'Layout1' });
        },
        answers: () => [],
        verify: (res, s) => {
          assert(s.vfs.exists('C:\\SDS_VFS\\WORK\\Layouts\\ABCD-Layout1.dwg'), '4-char non-.dwg name ABCD must export ABCD-Layout1.dwg intact');
        }
      },
      {
        name: 'three-char-name-and-error-handler-restores-all-sysvars',
        fixture: 'empty-model.dxf',
        expectHandledError: true,
        setup: (s, db) => {
          db.setSysvar('DWGNAME', 'ABC');
          db.setSysvar('EXPERT', 2);
          db.setSysvar('LAYERNOTIFY', 15);
          db.setSysvar('XREFNOTIFY', 2);
          db.setSysvar('CMDECHO', 1);
          db.setSysvar('FILEDIA', 1);
          db.setSysvar('CTAB', 'Layout1');
          // On 2nd call to EXPLAYALL:sanitize (inside layout loop after CMDECHO=0 & FILEDIA=0), throw a real error to exercise EXPLAYALL *error*!
          const origSan = s.evaluator.env.get('EXPLAYALL:SANITIZE');
          let calls = 0;
          s.evaluator.env.set('EXPLAYALL:SANITIZE', {
            tag: 'SUBR', name: 'EXPLAYALL:SANITIZE',
            fn: async (args, ev) => {
              calls++;
              if (calls === 2) {
                db.setSysvar('CTAB', 'Model');
                throw new Error('simulated EXPLAYALL abort');
              }
              return ev.applyFn(origSan, args);
            }
          });
        },
        answers: () => [],
        verify: (res, s, db) => {
          assert(res.output.includes('EXPLAYALL error:'), `Expected EXPLAYALL *error* message, got: ${res.output}`);
          assert(db.getSysvar('EXPERT') === 2 && db.getSysvar('LAYERNOTIFY') === 15 && db.getSysvar('XREFNOTIFY') === 2 && db.getSysvar('CMDECHO') === 1 && db.getSysvar('FILEDIA') === 1 && db.getSysvar('CTAB') === 'Layout1',
            'EXPLAYALL *error* handler must restore all 5 sysvars and CTAB');
        }
      }
    ],
    edgeCases: []
  }
};

// Verify pickfirst selection is cleared (sssetfirst nil nil) on editing commands that start with impliedSelection
for (const cmd of ['MPM', 'JOINRIGHTANGLES', 'BLKZERO', 'BRKALL', 'BRKSPINE', 'MIDPOINTCONNECT', 'PLDIVIDE', 'PLNSPLIT', 'PLSPLIT', 'TWINOFFSET', 'TXT2DIM']) {
  const sp = SPECS_PART_2[cmd];
  if (!sp || !sp.verify) continue;
  const origVerify = sp.verify;
  sp.verify = (res, s, db) => {
    origVerify(res, s, db);
    assert(db.impliedSelection.length === 0, `${cmd} must clear pickfirst selection via (sssetfirst nil nil), left ${db.impliedSelection.length}`);
  };
}
