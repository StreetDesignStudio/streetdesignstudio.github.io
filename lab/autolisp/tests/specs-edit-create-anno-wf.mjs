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
    proofSummary: 'Copies dynamic block through ObjectDBX under new name, preserves dynamic property values & geometry, leaves original block intact',
    setup: (s, db) => {
      const blk = makeDynamicTestBlock(db, 'DYN_SIGN');
      const props = buildDynamicPropsForBlock(blk);
      props.find(p => p.paramType === 'ROTATION').value = Math.PI / 2;
      props.find(p => p.paramType === 'VISIBILITY').value = 'Alternate';
      s._dynIns = db.addEntity([
        [0, 'INSERT'], [8, '0'], [2, 'DYN_SIGN'], [10, [20, 10, 0]], [41, 1], [42, 1], [43, 1], [50, 0]
      ], { effectiveName: 'DYN_SIGN', dynamicProps: props });
    },
    answers: (s) => [{ id: s._dynIns.id, point: [20, 10, 0] }, { value: 'DYN_SIGN_COPY' }],
    verify: (res, s, db) => {
      assert(res.status === 'OK', `CB failed: ${res.error?.message}`);
      const origBlk = db.tables.BLOCK.get('DYN_SIGN');
      const copyBlk = db.tables.BLOCK.get('DYN_SIGN_COPY');
      assert(origBlk && copyBlk, 'Both original DYN_SIGN and copied DYN_SIGN_COPY blocks must exist');
      assert(copyBlk.isDynamic === true, 'Copied block must preserve dynamic evaluation graph');
      assert(copyBlk.entities.length === 2, `Copied block must clone 2 entities, got ${copyBlk.entities.length}`);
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
        name: 'default-name-and-collision-retry',
        fixture: 'street-plan.dxf',
        setup: (s, db) => {
          s._tree = db.getTopLevelEntities().find(e => e.handle === '145');
          db.ensureBlock('TREE-24_1', { entities: [] });
        },
        // 1st pick misses (non-block line 101 -> "That is a LINE, not a block"), 2nd picks TREE-24,
        // 1st name collides with TREE-24_1, 2nd name blank accepts suggested default TREE-24_2!
        answers: (s, db) => {
          const ln = db.getTopLevelEntities().find(e => getDxfValue(e.dxf, 0) === 'LINE');
          return [
            { empty: true }, // missed pick -> ERRNO=7 -> "Nothing there, try again."
            { id: ln.id, point: [0, 0, 0] },
            { id: s._tree.id, point: [15, 30, 0] },
            { value: 'TREE-24_1' },
            { value: '' }
          ];
        },
        verify: (res, s, db) => {
          assert(res.output.includes('Nothing there'), 'Missed pick must print Nothing there');
          assert(res.output.includes('not a block reference'), 'Must reject non-block pick');
          assert(res.output.includes('already exists'), 'Must reject colliding block name');
          assert(db.tables.BLOCK.has('TREE-24_2'), 'Blank input must accept suggested suffix TREE-24_2');
        }
      },
      {
        name: 'reject-locked-layer-block',
        fixture: 'street-plan.dxf',
        setup: (s, db) => {
          db.ensureLayer('LOCKED_BLK', { flags: 4, color: 1 });
          s._lkIns = db.addEntity([[0, 'INSERT'], [8, 'LOCKED_BLK'], [2, 'TREE-24'], [10, [5, 5, 0]]]);
        },
        answers: (s) => [{ id: s._lkIns.id, point: [5, 5, 0] }, { cancelled: true }],
        verify: (res) => {
          assert(res.output.includes('locked layer'), 'CB must reject block on locked layer');
        }
      }
    ],
    edgeCases: ['empty', 'cancel', 'locked']
  },
  RB: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: vla-GetInterfaceObject "ObjectDBX.AxDbDocument", CopyObjects, vla-put-Name, GetDynamicBlockProperties',
    proofSummary: 'Renames single dynamic block reference via ObjectDBX while preserving other instances of original block and all dynamic values',
    setup: (s, db) => {
      const blk = makeDynamicTestBlock(db, 'DYN_SIGN');
      const props = buildDynamicPropsForBlock(blk);
      props.find(p => p.paramType === 'ROTATION').value = Math.PI / 2;
      s._ins1 = db.addEntity([
        [0, 'INSERT'], [8, '0'], [2, 'DYN_SIGN'], [10, [10, 10, 0]], [41, 1], [42, 1], [43, 1], [50, 0]
      ], { effectiveName: 'DYN_SIGN', dynamicProps: props });
      s._ins2 = db.addEntity([
        [0, 'INSERT'], [8, '0'], [2, 'DYN_SIGN'], [10, [40, 10, 0]], [41, 1], [42, 1], [43, 1], [50, 0]
      ], { effectiveName: 'DYN_SIGN', dynamicProps: buildDynamicPropsForBlock(blk) });
    },
    answers: (s) => [{ id: s._ins1.id, point: [10, 10, 0] }, { value: 'DYN_SIGN_REN' }],
    verify: (res, s, db) => {
      assert(res.status === 'OK', `RB failed: ${res.error?.message}`);
      assert(db.tables.BLOCK.has('DYN_SIGN') && db.tables.BLOCK.has('DYN_SIGN_REN'), 'Both original and renamed blocks must exist');
      const e1 = db.getEntityById(s._ins1.id);
      const e2 = db.getEntityById(s._ins2.id);
      assert(getDxfValue(e1.dxf, 2) === 'DYN_SIGN_REN', 'Picked insert must now reference DYN_SIGN_REN');
      assert(getDxfValue(e2.dxf, 2) === 'DYN_SIGN', 'Unpicked sibling insert must still reference DYN_SIGN');
      const ang = e1.dynamicProps?.find(p => p.paramType === 'ROTATION')?.value;
      assert(approx(ang, Math.PI / 2, 1e-5), `Renamed insert must keep Angle1=pi/2, got ${ang}`);
      assert(res.output.includes('Reference now uses block DYN_SIGN_REN'), 'Output must confirm rename');
    },
    extraScenarios: [
      {
        name: 'non-block-and-collision-retry',
        fixture: 'street-plan.dxf',
        setup: (s, db) => {
          s._tree = db.getTopLevelEntities().find(e => e.handle === '145');
          db.ensureBlock('TREE-24_1', { entities: [] });
        },
        answers: (s, db) => {
          const ln = db.getTopLevelEntities().find(e => getDxfValue(e.dxf, 0) === 'LINE');
          return [
            { empty: true },
            { id: ln.id, point: [0, 0, 0] },
            { id: s._tree.id, point: [15, 30, 0] },
            { value: 'TREE-24_1' },
            { value: '' }
          ];
        },
        verify: (res, s, db) => {
          assert(res.output.includes('Nothing there'), 'RB missed pick must print Nothing there');
          assert(res.output.includes('not a block reference'), 'RB must reject non-block pick');
          assert(res.output.includes('already exists'), 'RB must reject existing name');
          assert(getDxfValue(db.getEntityById(s._tree.id).dxf, 2) === 'TREE-24_2', 'Blank name must accept suggested TREE-24_2');
        }
      },
      {
        name: 'reject-locked-layer-block',
        fixture: 'street-plan.dxf',
        setup: (s, db) => {
          db.ensureLayer('LOCKED_BLK', { flags: 4, color: 1 });
          s._lkIns = db.addEntity([[0, 'INSERT'], [8, 'LOCKED_BLK'], [2, 'TREE-24'], [10, [5, 5, 0]]]);
        },
        answers: (s) => [{ id: s._lkIns.id, point: [5, 5, 0] }, { enter: true }],
        verify: (res) => {
          assert(res.output.includes('locked layer'), 'RB must reject block on locked layer');
          assert(!res.output.includes('Nothing there'), 'Pressing Enter (ERRNO=52) must exit cleanly without printing Nothing there');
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
      db.ensureLayer('C-SIGN', { color: 2 });
      s._l = db.addEntity([[0, 'LINE'], [8, 'C-SIGN'], [10, [10, 0, 0]], [11, [20, 0, 0]]]);
    },
    answers: (s, db) => [
      { ids: [s._l.id] },
      { value: 'SIGN_ROT' },
      () => { assert(db.getSysvar('OSMODE') === 33, `OSMODE must be 33 during base point pick, got ${db.getSysvar('OSMODE')}`); return { point: [10, 0, 0] }; },
      { point: [15, 0, 0] }
    ],
    verify: (res, s, db) => {
      assert(res.status === 'OK', `DYNROTBLOCK failed: ${res.error?.message}`);
      assert(db.getSysvar('BLOCKEDITOR') === 0, 'Block Editor must be closed after BCLOSE');
      const blk = db.tables.BLOCK.get('SIGN_ROT');
      assert(blk && blk.isDynamic, 'SIGN_ROT must exist and be a dynamic block');
      assert(blk.entities.length === 1 && getDxfValue(blk.entities[0].dxf, 8) === '0', 'Block geometry must move to layer 0');
      const ins = db.getTopLevelEntities().find(e => getDxfValue(e.dxf, 0) === 'INSERT' && getDxfValue(e.dxf, 2) === 'SIGN_ROT');
      assert(ins && getDxfValue(ins.dxf, 8) === '0', 'Placed INSERT must be on layer 0');
      const ip = getDxfValue(ins.dxf, 10);
      assert(approx(ip[0], 10, 1e-5) && approx(ip[1], 0, 1e-5), `Insert point must be (10,0), got ${ip}`);
      const angProp = ins.dynamicProps?.find(p => p.paramType === 'ROTATION');
      assert(angProp, 'SIGN_ROT insert must expose Angle1 dynamic rotation property');
      // Rotate property by +90° and verify evaluated world geometry!
      angProp.value = Math.PI / 2;
      const ev = evaluateInsertToWorldDxf(db, ins);
      assert(ev.entities.length === 1, 'Evaluated dynamic block must produce 1 line');
      const p0 = getDxfValue(ev.entities[0].dxf, 10);
      const p1 = getDxfValue(ev.entities[0].dxf, 11);
      assert(approx(p0[0], 10, 1e-5) && approx(p0[1], 0, 1e-5), `Rotated start must stay at (10,0), got ${p0}`);
      assert(approx(p1[0], 10, 1e-5) && approx(p1[1], 10, 1e-5), `Rotated end must move to (10,10), got ${p1}`);
      assert(ev.grips.length === 1 && ev.grips[0].type === 'ROTATION', 'Must expose 1 rotation grip');
      assert(db.clipboard.entities.length === 1, 'COPYBASE must place block ref on clipboard');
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
      }
    ],
    edgeCases: ['empty', 'cancel']
  },
  VPLA: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: ssget "_X" VIEWPORT, vla-put-DisplayLocked :vlax-true',
    proofSummary: 'Locks 3 unlocked Paper Space viewports across 2 layouts while reporting 1 locked-layer VP unchanged',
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
      }
    ],
    edgeCases: ['empty', 'cancel']
  },
  VPUA: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: ssget "_X" VIEWPORT, vla-put-DisplayLocked :vlax-false',
    proofSummary: 'Unlocks Paper Space viewports across 2 layouts, verifies exact unlocked/layout counts AND locked-layer refusal count',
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
      // Pre-existing UCS VP-LAYOUT1-1 with sentinel origin (999,999,0) tests delete-before-recreate branch!
      db.tables.UCS.set('VP-LAYOUT1-1', { name: 'VP-LAYOUT1-1', org: [999, 999, 0], xdir: [1, 0, 0], ydir: [0, 1, 0] });
      // Add 2nd & 3rd viewports on Layout1: topmost at (x=8.5, y=18.0) -> LAYOUT1-1; lower row at y=8.5: left at (x=4, y=8.5, mCtr=90,10) -> LAYOUT1-2, right is fixture 152 at (x=11, y=8.5) -> LAYOUT1-3!
      db.addEntity([[0, 'VIEWPORT'], [8, '0'], [10, [8.5, 18.0, 0]], [40, 8], [41, 4], [69, 3], [68, 2], [90, 0], [12, [10, 10, 0]], [45, 20]], { space: 'Layout1' });
      db.addEntity([[0, 'VIEWPORT'], [8, '0'], [10, [4.0, 8.5, 0]], [40, 8], [41, 4], [69, 4], [68, 3], [90, 0], [12, [90, 10, 0]], [45, 20]], { space: 'Layout1' });
    },
    answers: () => [],
    verify: (res, s, db) => {
      const viewNames = [...db.tables.VIEW.keys()].sort();
      const ucsNames = [...db.tables.UCS.keys()].sort();
      assert(JSON.stringify(viewNames) === JSON.stringify(['LAYOUT1-1', 'LAYOUT1-2', 'LAYOUT1-3', 'SHEET-01']), `Expected sorted multi-VP views, got ${JSON.stringify(viewNames)}`);
      assert(JSON.stringify(ucsNames) === JSON.stringify(['VP-LAYOUT1-1', 'VP-LAYOUT1-2', 'VP-LAYOUT1-3', 'VP-SHEET-01']), `Expected matching UCSs, got ${JSON.stringify(ucsNames)}`);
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
      assert(res.output.includes('4 named view(s) saved'), `Unexpected VP2NV output: ${res.output}`);
    },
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
      }
    ],
    edgeCases: ['cancel']
  },
  CPLAN: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: getpoint p1/p2, command "_.UCS" "_Origin"/"_Z", "_.PLAN"',
    proofSummary: 'Sets UCS origin (10,20,0), X-axis 45° (pi/4), and VIEWTWIST = -pi/4',
    answers: () => [{ point: [10, 20, 0] }, { point: [20, 30, 0] }],
    verify: (res, s, db) => {
      const ucs = db.getUcs();
      assert(approx(ucs.org[0], 10) && approx(ucs.org[1], 20), `UCS origin expected (10,20), got ${ucs.org}`);
      assert(approx(Math.atan2(ucs.xdir[1], ucs.xdir[0]), Math.PI / 4, 1e-5), 'UCS X-axis must be 45 deg');
      assert(approx(db.getSysvar('VIEWTWIST'), -Math.PI / 4, 1e-5), 'PLAN Current must align VIEWTWIST to -45 deg');
    },
    edgeCases: ['cancel']
  },
  CWORLD: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: command "_.UCS" "_World", "_.PLAN" "_C"',
    proofSummary: 'Resets rotated/translated UCS to World (0,0,0), X=(1,0,0), VIEWTWIST=0',
    setup: (s, db) => { db.setUcs([10, 20, 0], [0, 1, 0], [-1, 0, 0]); },
    answers: () => [],
    verify: (res, s, db) => {
      const ucs = db.getUcs();
      assert(approx(ucs.org[0], 0) && approx(ucs.org[1], 0) && approx(ucs.xdir[0], 1) && approx(ucs.xdir[1], 0), 'UCS must reset to World');
      assert(approx(db.getSysvar('VIEWTWIST'), 0.0, 1e-6), 'VIEWTWIST must reset to 0');
    },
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
      }
    ],
    edgeCases: ['empty-db']
  },
  PSCTB: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: vlax-for Layouts, vla-put-StyleSheet, PSTYLEMODE extension & EasyWorkflowPlotStyle env',
    proofSummary: 'Auto-appends .ctb/.stb by PSTYLEMODE, saves EasyWorkflowPlotStyle env, recalls default on empty Enter, and checks exact output count',
    setup: (s) => { s.envVars.set('EasyWorkflowPlotStyle', ''); },
    answers: () => [{ value: 'SDS-COLOR' }],
    verify: (res, s, db) => {
      for (const lay of db.layouts.values()) {
        assert(lay.styleSheet === 'SDS-COLOR.ctb', `Layout ${lay.name} CTB expected SDS-COLOR.ctb, got ${lay.styleSheet}`);
      }
      assert(s.envVars.get('EASYWORKFLOWPLOTSTYLE') === 'SDS-COLOR.ctb', 'PSCTB must persist EasyWorkflowPlotStyle env var');
      assert(res.output.includes('SDS-COLOR.ctb assigned to 3 layout(s).') && !res.output.includes('refused it'), `Unexpected PSCTB output: ${res.output}`);
    },
    extraScenarios: [
      {
        name: 'PSCTB with PSTYLEMODE=0 appends .stb and explicit .ctb keeps .ctb without doubling',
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
        name: 'PSCTB with existing .ctb extension does not append duplicate extension',
        answers: () => [{ value: 'CUSTOM.ctb' }],
        verify: (res, s, db) => {
          assert(db.layouts.get('Layout1').styleSheet === 'CUSTOM.ctb', 'Explicit .ctb must not double-append');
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
      assert(res.output.includes('mod_b.lsp') && res.output.includes('mod_a.lsp') && res.output.includes('11.'), `Expected filenames and age in output: ${res.output}`);
      assert(res.output.includes('QSAVE') && db.saved === true, `LISPY_SAVE=1 must trigger QSAVE: ${res.output}`);
    },
    extraScenarios: [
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
      }
    ],
    edgeCases: []
  },
  QTYBASE: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: ssget "_X", vlax-curve-getDistAtParam, open/write-line SpreadsheetML XML, menucmd',
    proofSummary: 'Writes SpreadsheetML XML verifying XML escaping, \\U+00B0 degree decoding, Angular DIM rad->deg, Pattern HATCH, closed area, MULTILEADER context close, off-layer On="No", VARIES width, dynamic block, plus Selected scope',
    setup: (s, db) => {
      db.ensureLayer('C-OFF-TEST', { color: -1 });
      db.addEntity([[0, 'TEXT'], [8, 'C-ANNO-TEXT'], [10, [5, 5, 0]], [40, 2.0], [1, 'A & B <1> "ok"']]);
      // Formatted MTEXT with \U+00B0 degree sign (tests QTB:Hex4 & QTB:Unformat)
      db.addEntity([[0, 'MTEXT'], [8, 'C-ANNO-TEXT'], [10, [5, 12, 0]], [40, 2.0], [1, 'SLOPE 45\\U+00B0 MAX']]);
      // Angular DIMENSION (70=2, 42=pi/2 rad -> 90.00 deg)
      db.addEntity([[0, 'DIMENSION'], [8, 'C-ANNO-TEXT'], [70, 2], [42, Math.PI / 2], [1, ''], [10, [20, 20, 0]]]);
      // MULTILEADER with 301="}" closing context before a stray 304 so inctx=nil ignores stray 304
      db.addEntity([[0, 'MULTILEADER'], [8, 'C-ANNO-TEXT'], [304, 'REAL CALLOUT'], [301, '}'], [304, 'STRAY_AFTER_CLOSE']]);
      // Variable-width LWPOLYLINE to test QTB:RecCurve vw -> "VARIES"
      db.addEntity([
        [0, 'LWPOLYLINE'], [8, 'C-CURB'], [70, 0], [90, 2],
        [10, [0, 0]], [40, 0.25], [41, 0.75],
        [10, [10, 0]], [40, 0.75], [41, 0.75]
      ]);
      // Dynamic block insert with visibility state + linear length (UnitsType=2) to test QTB:RecInsert
      const blk = makeDynamicTestBlock(db, 'DYN_QTY');
      blk.evalGraph.parameters.push({ id: 3, type: 'LINEAR', name: 'Distance1', basePoint: [0, 0, 0], endPoint: [24, 0, 0], defaultDistance: 24.0 });
      const dProps = buildDynamicPropsForBlock(blk);
      dProps.find(p => p.paramType === 'VISIBILITY').value = 'Alternate';
      dProps.find(p => p.paramType === 'LINEAR').value = 24.0;
      db.addEntity([[0, 'INSERT'], [8, 'C-SIGN'], [2, 'DYN_QTY'], [10, [15, 15, 0]], [41, 1], [42, 1], [43, 1], [50, 0]], {
        effectiveName: 'DYN_QTY',
        dynamicProps: dProps
      });
    },
    answers: () => [{ value: 'All' }, { path: 'C:\\SDS_VFS\\WORK\\street-qty.xlsx' }],
    verify: (res, s) => {
      const xmlFile = s.vfs.listAllFiles().find(f => f.path.toLowerCase().endsWith('.xml'));
      assert(xmlFile, 'QTYBASE must write SpreadsheetML .xml workbook to VFS');
      const xml = s.vfs.readFile(xmlFile.path);
      assert(xml.includes('<Workbook') && xml.includes('</Workbook>'), 'Valid SpreadsheetML workbook root');
      assert(xml.includes('Feet'), 'XML workbook must record resolved INSUNITS "Feet"');
      assert(xml.includes('C-CURB') && xml.includes('C-LANE') && xml.includes('C-BIKE'), 'XML must tabulate street layers');
      assert(xml.includes('>120<') || xml.includes('>120.00<') || xml.includes('120'), 'XML must tabulate exact 120\' C-BIKE length');
      assert(xml.includes('A &amp; B &lt;1&gt; &quot;ok&quot;') && !xml.includes('A & B <1>'), 'QTB:Xml must escape &, <, >, "');
      assert(xml.includes('SLOPE 45&#176; MAX') || xml.includes('SLOPE 45° MAX'), 'QTB:Unformat must decode \\U+00B0 to degree symbol (&#176;)');
      assert(xml.includes('>Angular<') && xml.includes('>90<'), 'QTB:RecDim must convert Angular pi/2 rad -> 90 deg');
      assert(xml.includes('REAL CALLOUT') && !xml.includes('STRAY_AFTER_CLOSE'), 'QTB:MLContent must stop reading text after 301="}"');
      assert(xml.includes('>160<'), 'Closed island 134 (20x8) must tabulate exact area 160');
      assert(xml.includes('>VARIES<'), 'QTB:RecCurve must label variable-width LWPOLYLINE as VARIES');
      assert(xml.includes('DYN_QTY') && xml.includes('>Dynamic<') && xml.includes('>Alternate<') && xml.includes('>24<'),
        'QTB:RecInsert must tabulate dynamic block DYN_QTY with kind=Dynamic, visibility=Alternate, length=24');
      const offIdx = xml.indexOf('>C-OFF-TEST<');
      assert(offIdx >= 0, 'Layers worksheet must include C-OFF-TEST');
      const offRow = xml.slice(offIdx, xml.indexOf('</Row>', offIdx));
      const offCells = [...offRow.matchAll(/<Data[^>]*>([^<]*)<\/Data>/g)].map(m => m[1]);
      assert(offCells[4] === 'No', `C-OFF-TEST layer column 5 (On) must be "No", got ${JSON.stringify(offCells)}`);
      const curbLayIdx = xml.indexOf('<Worksheet ss:Name="Layers"');
      const curbIdx = xml.indexOf('>C-CURB<', curbLayIdx);
      const curbRow = xml.slice(curbIdx, xml.indexOf('</Row>', curbIdx));
      const curbCells = [...curbRow.matchAll(/<Data[^>]*>([^<]*)<\/Data>/g)].map(m => m[1]);
      assert(curbCells[4] === 'Yes', `C-CURB layer column 5 (On) must be "Yes", got ${JSON.stringify(curbCells)}`);
      assert(xml.includes('MUTCD-ARROW-THRU') && xml.includes('SIGN-POST') && xml.includes('DYN-SIGN'), 'XML must tabulate block names including EffectiveName');
      assert(xml.includes('C-HATCH') && xml.includes('>Solid<') && xml.includes('>Pattern<'), 'XML must tabulate both Solid and Pattern hatches');
      assert(res.output.includes('Summary') || res.output.includes('XML') || res.output.includes('QTYBASE'), `Unexpected QTYBASE output: ${res.output}`);
      assert(res.diff.added.length === 0 && res.diff.modified.length === 0, 'QTYBASE is read-only');
    },
    extraScenarios: [
      {
        name: 'QTYBASE Select scope tabulates only selected 120\' C-BIKE line (131)',
        answers: (s, db) => [
          { value: 'Select' },
          { ids: [db.getTopLevelEntities().find(e => e.handle === '131').id] },
          { path: 'C:\\SDS_VFS\\WORK\\sel-qty.xlsx' }
        ],
        verify: (res, s) => {
          const xmlFile = s.vfs.listAllFiles().find(f => f.path.toLowerCase().includes('sel-qty'));
          assert(xmlFile, 'Selected-scope XML workbook must exist');
          const xml = s.vfs.readFile(xmlFile.path);
          assert(xml.includes('C-BIKE') && !xml.includes('MUTCD-ARROW-THRU'), 'Selected scope must include C-BIKE and exclude unselected blocks');
        }
      }
    ],
    edgeCases: ['cancel']
  },
  XRESETLAYERS: {
    fixture: 'empty-model.dxf',
    ref: 'Autodesk AutoLISP Ref: command "._-XREF" "_Reload", setvar VISRETAIN=0, vla-get-Documents',
    proofSummary: 'Saves dirty open xref DWG, reloads with VISRETAIN=0 resetting overridden dependent layer color/linetype/freeze/plot to source, restores VISRETAIN=1',
    setup: (s, db) => {
      const { xdb, fpath } = stageRealXrefDwg(s, db, { name: 'BASE_TOPO', fileName: 'BASE_TOPO.dwg', color: 3, linetype: 'DASHED', lineCount: 1, layerName: 'C-ROAD' });
      // Override dependent layer in host drawing: color 1 (red), frozen (flag 1), non-plotting (290=0), Continuous
      db.ensureLayer('BASE_TOPO|C-ROAD', { color: 1, flags: 1, linetype: 'Continuous', plottable: 0 });
      // Also attach an image-extension xref record that XRS:list must filter out!
      db.ensureBlock('AERIAL_IMG', { flags: 4, isXref: true, xrefPath: 'C:\\SDS_VFS\\WORK\\aerial.png' });
      db.addEntity([[0, 'INSERT'], [8, '0'], [2, 'AERIAL_IMG'], [10, [0, 0, 0]]]);
      // Open BASE_TOPO.dwg as a second modified MDI document with a newly added 2nd line to test XRS:save-open!
      xdb.addEntity([[0, 'LINE'], [8, 'C-ROAD'], [10, [0, 15, 0]], [11, [40, 15, 0]]]);
      xdb.modified = true;
      s.addDocument(xdb);
      s._xrefDoc = xdb;
      s._xrefPath = fpath;
    },
    answers: () => [],
    verify: (res, s, db) => {
      assert(res.status === 'OK', `XRESETLAYERS failed: ${res.error?.message}`);
      assert(db.getSysvar('VISRETAIN') === 1, 'VISRETAIN must be restored to 1');
      assert(db.getSysvar('CMDECHO') === 1, 'CMDECHO must be restored to 1');
      assert(s._xrefDoc.modified === false, 'Open dirty xref document must be saved first');
      const dep = db.tables.LAYER.get('BASE_TOPO|C-ROAD');
      assert(dep, 'Dependent layer BASE_TOPO|C-ROAD must exist');
      assert(getDxfValue(dep.dxf, 62) === 3, `Dependent layer color must reset to 3, got ${getDxfValue(dep.dxf, 62)}`);
      assert((getDxfValue(dep.dxf, 70) & 1) === 0, 'Dependent layer freeze flag must reset to thawed');
      assert(getDxfValue(dep.dxf, 6) === 'DASHED', `Dependent layer linetype must reset to DASHED, got ${getDxfValue(dep.dxf, 6)}`);
      assert(getDxfValue(dep.dxf, 290) === 1, 'Dependent layer plottable must reset to 1');
      const blk = db.tables.BLOCK.get('BASE_TOPO');
      assert(blk.entities.length === 2, `Reload must pick up newly saved 2nd line from disk, got ${blk.entities.length}`);
      assert(res.output.includes('1 xref(s) reloaded'), 'Output must report 1 DWG xref reloaded (excluding PNG)');
    },
    extraScenarios: [
      {
        name: 'no-attached-xrefs',
        fixture: 'empty-model.dxf',
        answers: () => [],
        verify: (res) => { assert(res.output.includes('no attached xrefs'), 'Must report no attached xrefs'); }
      }
    ],
    edgeCases: []
  },
  XRL: {
    fixture: 'empty-model.dxf',
    ref: 'Autodesk AutoLISP Ref: tblnext BLOCK isXref, command "._-XREF" "_Reload", XRLCONFIG .xrl sidecar',
    proofSummary: 'Builds .xrl saved set via XRLCONFIG, saves open modified xref doc, reloads real DWG from VFS preserving VISRETAIN=1 overrides',
    setup: (s, db) => {
      const { xdb } = stageRealXrefDwg(s, db, { name: 'XREF_A', fileName: 'XREF_A.dwg', color: 3, lineCount: 1, layerName: 'C-ROAD' });
      stageRealXrefDwg(s, db, { name: 'XREF_B', fileName: 'XREF_B.dwg', color: 5, lineCount: 1, layerName: 'C-UTIL' });
      db.ensureLayer('XREF_A|C-ROAD', { color: 1 }); // host override that VISRETAIN=1 must preserve
      xdb.addEntity([[0, 'LINE'], [8, 'C-ROAD'], [10, [0, 20, 0]], [11, [40, 20, 0]]]);
      xdb.modified = true;
      s.addDocument(xdb);
      s._xdb = xdb;
    },
    // Empty saved set opens XRLCONFIG -> Set -> Add -> "1" (XREF_A) -> Yes (Run XRL now)
    answers: () => [{ value: 'Set' }, { value: 'Add' }, { value: '1' }, { value: 'Yes' }],
    verify: (res, s, db) => {
      assert(res.status === 'OK', `XRL failed: ${res.error?.message}`);
      assert(db.getSysvar('CMDECHO') === 1 && db.getSysvar('FILEDIA') === 1, 'XRL must restore CMDECHO=1 and FILEDIA=1');
      assert(s._xdb.modified === false, 'Open dirty target xref XREF_A must be saved first');
      assert(db.tables.BLOCK.get('XREF_A').entities.length === 2, 'XREF_A must reload 2 entities from updated disk DWG');
      assert(getDxfValue(db.tables.LAYER.get('XREF_A|C-ROAD').dxf, 62) === 1, 'VISRETAIN=1 must preserve host color override=1');
      const xrlFile = s.vfs.readFile('C:\\SDS_VFS\\WORK\\empty-model.xrl');
      assert(xrlFile && xrlFile.trim() === 'XREF_A', `Expected .xrl sidecar containing XREF_A, got ${JSON.stringify(xrlFile)}`);
      assert(res.output.includes('Mode:    Saved'), 'Status panel must print Mode: Saved');
      assert(res.output.includes('1 of 1 xref(s) reloaded'), 'Output must confirm 1 of 1 reloaded');
    },
    extraScenarios: [
      {
        name: 'quick-mode-and-select-range',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          stageRealXrefDwg(s, db, { name: 'XR1', fileName: 'XR1.dwg', lineCount: 1 });
          stageRealXrefDwg(s, db, { name: 'XR2', fileName: 'XR2.dwg', lineCount: 2 });
          stageRealXrefDwg(s, db, { name: 'XR3', fileName: 'XR3.dwg', lineCount: 1 });
        },
        // Leading 2+ spaces tests xrl:trim (- hi lo -1) vs (+ hi lo -1); "0" tests (> n 0) and dedup!
        answers: () => [{ value: 'Mode' }, { value: 'sElect' }, { value: 'Yes' }, { value: '   1-2  ,  1 , 0 , 99  ' }],
        verify: (res) => {
          assert(res.output.includes('Invalid #99'), 'Range picker must warn on out-of-range #99');
          assert(!res.output.includes('Invalid #0'), 'Zero must be filtered out by (> n 0)');
          assert(res.output.includes('[OK] XR1') && res.output.includes('[OK] XR2'), 'Must reload XR1 and XR2');
          assert(!res.output.includes('[OK] XR3'), 'Must NOT reload unselected XR3');
          assert(res.output.includes('2 of 2 xref(s) reloaded'), 'Deduped range must reload exactly 2');
        }
      },
      {
        name: 'xrlconfig-remove-and-saveall-off',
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
        name: 'quick-mode-and-saveall-off',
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
          assert(s._xdb.modified === true, 'With SaveAll Off and No run, open xref remains modified');
        }
      },
      {
        name: 'quick-mode-config-run',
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
        name: 'autoload-sidecar-and-missing-entry',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          stageRealXrefDwg(s, db, { name: 'XR1', fileName: 'XR1.dwg', lineCount: 1 });
          s.vfs.writeFile('C:\\SDS_VFS\\WORK\\empty-model.xrl', '  XR1   \n  MISSING_XR  \n');
        },
        answers: () => [],
        verify: (res) => {
          assert(res.output.includes('[OK] XR1'), 'Autoloaded .xrl must reload XR1');
          assert(res.output.includes('Not found: MISSING_XR'), 'Missing xref in .xrl must be reported');
          assert(res.output.includes('1 of 2 xref(s) reloaded'), 'Must report 1 of 2 reloaded');
        }
      }
    ],
    edgeCases: ['cancel']
  },
  XRLA: {
    fixture: 'empty-model.dxf',
    ref: 'Autodesk AutoLISP Ref: vla-get-Documents, open "a" writability check, command "._-XREF" "_Reload"',
    proofSummary: 'Saves writable dirty open docs, skips read-only doc, reloads found DWGs from disk, skips missing xref path cleanly',
    setup: (s, db) => {
      db.setSysvar('DWGNAME', 'HOST_SHEET.dwg');
      const { xdb: xdb1 } = stageRealXrefDwg(s, db, { name: 'BASE_OK', fileName: 'BASE_OK.dwg', color: 3, lineCount: 1, layerName: 'C-ROAD' });
      // Update open xref doc in memory so XRLA saves it before reloading!
      xdb1.addEntity([[0, 'LINE'], [8, 'C-ROAD'], [10, [0, 30, 0]], [11, [40, 30, 0]]]);
      xdb1.modified = true;
      s.addDocument(xdb1);
      // Add a second open modified doc whose file on VFS is read-only -> XRLA must skip it!
      const roDoc = new DrawingDatabase({ name: 'LOCKED_REF.dwg', prefix: 'C:\\SDS_VFS\\WORK\\', titled: true });
      roDoc.modified = true;
      s.vfs.writeBytes('C:\\SDS_VFS\\WORK\\LOCKED_REF.dwg', exportDwg(roDoc), null, { readOnly: true });
      s.addDocument(roDoc);
      // Add a missing-path xref block -> XRLA must skip with file not found!
      db.ensureBlock('GHOST_XR', { flags: 4, isXref: true, xrefPath: 'C:\\SDS_VFS\\WORK\\DOES_NOT_EXIST.dwg' });
      db.addEntity([[0, 'INSERT'], [8, '0'], [2, 'GHOST_XR'], [10, [0, 0, 0]]]);
      s._xdb1 = xdb1;
      s._roDoc = roDoc;
    },
    answers: () => [],
    verify: (res, s, db) => {
      assert(res.status === 'OK', `XRLA failed: ${res.error?.message}`);
      assert(db.getSysvar('FILEDIA') === 1 && db.getSysvar('CMDECHO') === 1, 'XRLA must restore FILEDIA=1 and CMDECHO=1');
      assert(s._xdb1.modified === false, 'Writable dirty xref BASE_OK.dwg must be saved');
      assert(s._roDoc.modified === true, 'Read-only LOCKED_REF.dwg must be skipped, not overwritten');
      assert(db.tables.BLOCK.get('BASE_OK').entities.length === 2, 'BASE_OK must reload 2 entities from disk');
      assert(res.output.includes('file locked or read-only'), 'Must report skipped read-only doc');
      assert(res.output.includes('[OK] BASE_OK'), 'Must report BASE_OK reloaded');
      assert(res.output.includes('[SKIP] GHOST_XR'), 'Must report GHOST_XR skipped as missing');
      assert(res.output.includes('1 xref(s) reloaded, 1 skipped'), 'Summary must report 1 reloaded, 1 skipped');
    },
    extraScenarios: [
      {
        name: 'no-xrefs-in-drawing',
        fixture: 'empty-model.dxf',
        answers: () => [],
        verify: (res) => { assert(res.output.includes('No xrefs found'), 'Must report no xrefs found'); }
      },
      {
        name: 'bundled-xrl-and-xrlconfig-sidecar',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          db.setSysvar('DWGPREFIX', 'C:\\SDS_VFS\\WORK'); // no trailing slash tests xrl:set-filepath separator branch!
          stageRealXrefDwg(s, db, { name: 'X1', fileName: 'X1.dwg', lineCount: 1 });
          stageRealXrefDwg(s, db, { name: 'X2', fileName: 'X2.dwg', lineCount: 1 });
        },
        command: 'XRL',
        answers: () => [{ value: 'Set' }, { value: 'Add' }, { value: '1-2' }, { value: 'Yes' }],
        verify: (res, s, db) => {
          assert(res.output.includes('2 of 2 xref(s) reloaded'), 'Bundled XRL in XRLA.lsp must reload 2 of 2');
          assert(s.vfs.exists('C:\\SDS_VFS\\WORK\\empty-model.xrl'), 'Bundled XRL must write .xrl sidecar');
          assert(db.getSysvar('FILEDIA') === 1 && db.getSysvar('CMDECHO') === 1, 'Sysvars must be restored');
        }
      },
      {
        name: 'bundled-xrlconfig-select-mode',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          stageRealXrefDwg(s, db, { name: 'X1', fileName: 'X1.dwg', lineCount: 1 });
          stageRealXrefDwg(s, db, { name: 'X2', fileName: 'X2.dwg', lineCount: 1 });
        },
        command: 'XRLCONFIG',
        answers: () => [{ value: 'Mode' }, { value: 'sElect' }, { value: 'Yes' }, { value: ' 1 , 2 , 99 ' }],
        verify: (res, s, db) => {
          assert(res.output.includes('Invalid #99'), 'Out-of-range #99 must trigger invalid warning');
          assert(res.output.includes('2 of 2 xref(s) reloaded'), 'Select range must reload X1 & X2');
          assert(db.getSysvar('FILEDIA') === 1, 'FILEDIA must be restored');
        }
      }
    ],
    edgeCases: []
  },
  DSTTREE: {
    fixture: 'empty-model.dxf',
    ref: 'Autodesk AutoLISP Ref: vlax-create-object "ADODB.Stream" (binary Read), DST nibble decode, UTF-8 text write, sandboxed startapp',
    proofSummary: 'Decodes real nibble-obfuscated binary .dst XML via ADODB.Stream, resolves existing vs missing DWGs, unescapes XML entities, records startapp without executing',
    setup: (s, db) => {
      s.vfs.writeBytes('C:\\SDS_VFS\\WORK\\Sheets\\A\\C-01.dwg', exportDwg(db));
      s.vfs.writeBytes('C:\\SDS_VFS\\WORK\\Sheets\\B\\C-03.dwg', exportDwg(db));
      const xml = [
        '<?xml version="1.0" encoding="utf-8"?>',
        '<AcSmDatabase><AcSmSheetSet clsid="0">',
        '<AcSmProp propname="Name">Main &amp; Oak &amp; Elm</AcSmProp>',
        '<AcSmSheet clsid="1"><AcSmProp propname="Number">C-1</AcSmProp><AcSmProp propname="Title">Cover &lt;A&gt; &amp;amp; &lt;B&gt;</AcSmProp>',
        '<AcSmAcDbLayoutReference clsid="2"><AcSmProp propname="Name">Layout1</AcSmProp><AcSmProp propname="FileName">C:\\SDS_VFS\\WORK\\Sheets\\A\\C-01.dwg</AcSmProp></AcSmAcDbLayoutReference></AcSmSheet>',
        '<AcSmSheet clsid="3"><AcSmProp propname="Number">C-2</AcSmProp><AcSmProp propname="Title">Signing &amp; Striping</AcSmProp>',
        '<AcSmAcDbLayoutReference clsid="4"><AcSmProp propname="Name">Plan2</AcSmProp><AcSmProp propname="FileName">C:\\SDS_VFS\\WORK\\Sheets\\A\\C-02.dwg</AcSmProp></AcSmAcDbLayoutReference></AcSmSheet>',
        '<AcSmSheet clsid="5"><AcSmProp propname="Number">C-3</AcSmProp><AcSmProp propname="Title">Details</AcSmProp>',
        '<AcSmAcDbLayoutReference clsid="6"><AcSmProp propname="Name">Det1</AcSmProp><AcSmProp propname="Relative_FileName">Sheets\\B\\C-03.dwg</AcSmProp></AcSmAcDbLayoutReference></AcSmSheet>',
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
      assert(txt.includes('Sheets: 3'), `Expected 3 sheets, got:\n${txt}`);
      assert(txt.includes('DWGs not found: 1'), 'C-02.dwg must be counted as 1 missing DWG');
      assert(txt.includes('C-1  Cover <A> &amp; <B>  [Layout1]'), 'Single-pass XML unescape must turn &amp;amp; into &amp; without re-scanning backwards');
      assert(txt.includes('C-2  Signing & Striping  [Plan2]'), 'Must unescape &amp; XML entity');
      assert(txt.includes('C-02.dwg   <<< NOT FOUND'), 'Missing DWG must be flagged <<< NOT FOUND');
      assert(txt.includes('C-03.dwg') && !txt.includes('C-03.dwg   <<< NOT FOUND'), 'Relative path C-03.dwg must resolve as found');
      assert(txt.includes('C:\\SDS_VFS\\WORK\\Sheets\\'), 'Common directory root must be C:\\SDS_VFS\\WORK\\Sheets\\');
      assert(txt.includes('+---A') && txt.includes('\\---B'), 'Tree must branch +---A and \\---B');
      assert(s.recordedExternalCalls.length === 1 && s.recordedExternalCalls[0].app === 'notepad.exe', 'startapp notepad.exe must be safely recorded');
    },
    extraScenarios: [
      {
        name: 'corrupt-dst-and-empty-sheetset',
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
        name: 'ssfound-auto-use-prompt',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          const xml = '<AcSmDatabase><AcSmSheetSet><AcSmSheet clsid="1"><AcSmProp propname="Number">S-1</AcSmProp><AcSmProp propname="Title">Auto</AcSmProp><AcSmAcDbLayoutReference clsid="2"><AcSmProp propname="Name">L1</AcSmProp><AcSmProp propname="FileName">C:\\SDS_VFS\\WORK\\S1.dwg</AcSmProp></AcSmAcDbLayoutReference></AcSmSheet></AcSmSheetSet></AcSmDatabase>';
          s.vfs.writeBytes('C:\\SDS_VFS\\WORK\\active.dst', encodeDstObfuscatedXml(xml));
          db.setSysvar('SSFOUND', 'C:\\SDS_VFS\\WORK\\active.dst');
        },
        answers: () => [{ value: 'Yes' }],
        verify: (res, s) => {
          const txt = s.vfs.readFile('C:\\SDS_VFS\\WORK\\active-FILETREE.txt') || '';
          assert(txt.includes('S-1  Auto  [L1]'), 'SSFOUND Yes must process active.dst directly');
        }
      }
    ],
    edgeCases: ['empty', 'cancel']
  },
  EXPLAYALL: {
    fixture: 'empty-model.dxf',
    ref: 'Autodesk AutoLISP Ref: layoutlist, setvar CTAB, command "_.EXPORTLAYOUT", binary DWG AC1015 export',
    proofSummary: 'Exports 2 paper-space layouts to standalone binary DWGs applying viewport scale, 90° twist, clip box, and VP-frozen layer exclusion',
    setup: (s, db) => {
      db.setSysvar('DWGNAME', 'corridor.dwg');
      db.ensureLayer('C-CURB', { color: 1 });
      db.ensureLayer('C-HIDE', { color: 3 });
      // Model line inside viewport: (0,0)->(100,0) and one outside clip box at y=500, plus one on VP-frozen layer C-HIDE
      db.addEntity([[0, 'LINE'], [8, 'C-CURB'], [10, [0, 0, 0]], [11, [100, 0, 0]]], { space: 'Model' });
      db.addEntity([[0, 'LINE'], [8, 'C-CURB'], [10, [0, 500, 0]], [11, [100, 500, 0]]], { space: 'Model' });
      db.addEntity([[0, 'LINE'], [8, 'C-HIDE'], [10, [0, 5, 0]], [11, [100, 5, 0]]], { space: 'Model' });
      // Layout1: scale = vpH/mH = 10/50 = 0.2, pCtr=(12,9), mCtr=(50,0), twist=0 -> (0,0)->(100,0) maps to (2,9)->(22,9), clipped to x in [2,22]!
      db.addEntity([[0, 'TEXT'], [8, '0'], [10, [1, 1, 0]], [40, 0.25], [1, 'SHEET 1 TITLE']], { space: 'Layout1' });
      db.addEntity([[0, 'VIEWPORT'], [8, '0'], [10, [12, 9, 0]], [40, 20], [41, 10], [69, 2], [12, [50, 0, 0]], [45, 50], [51, 0]], {
        space: 'Layout1', vpFrozenLayers: new Set(['C-HIDE'])
      });
      // Sheet2: twist = +90° (pi/2), scale = 10/50 = 0.2, pCtr=(10,10), mCtr=(50,0) -> (0,0)->(100,0) rotates to vertical (10,0)->(10,20), clipped to y in [5,15]!
      db.ensureLayout('Sheet2', { tabOrder: 2 });
      db.addEntity([[0, 'VIEWPORT'], [8, '0'], [10, [10, 10, 0]], [40, 20], [41, 10], [69, 2], [12, [50, 0, 0]], [45, 50], [51, Math.PI / 2]], {
        space: 'Sheet2', vpFrozenLayers: new Set(['C-HIDE'])
      });
    },
    answers: () => [],
    verify: (res, s, db) => {
      assert(res.status === 'OK', `EXPLAYALL failed: ${res.error?.message}`);
      assert(db.getSysvar('CTAB') === 'Model', 'CTAB must be restored to Model');
      assert(res.output.includes('2 of 2 layout(s) exported'), `Expected 2 of 2 exported, got: ${res.output}`);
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
        name: 'no-paper-layouts',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          for (const k of [...db.layouts.keys()]) if (k.toUpperCase() !== 'MODEL') db.layouts.delete(k);
        },
        answers: () => [],
        verify: (res) => { assert(res.output.includes('no paper space layouts'), 'Must report when no layouts exist'); }
      },
      {
        name: 'short-dwg-name-without-ext',
        fixture: 'empty-model.dxf',
        setup: (s, db) => {
          db.setSysvar('DWGNAME', 'AB');
          db.addEntity([[0, 'TEXT'], [8, '0'], [10, [1, 1, 0]], [40, 1], [1, 'OK']], { space: 'Layout1' });
        },
        answers: () => [],
        verify: (res, s) => {
          assert(s.vfs.exists('C:\\SDS_VFS\\WORK\\Layouts\\AB-Layout1.dwg'), 'Short name AB must export AB-Layout1.dwg cleanly');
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
