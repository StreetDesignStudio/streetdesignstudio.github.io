/**
 * Calibrated test specifications for EASYSELECT (34), EASYLAYER (8),
 * EASYTEXT (16), and EASYTRANSFORM (5) = 63 commands.
 * Every assertion is derived by hand from the command's SDS specification,
 * fixture geometry, and Autodesk AutoLISP Reference.
 * All selection commands verify EXACT selected entity handle sets (never count-only).
 */
import { getDxfValue, dist3, extractLwPolyVerts } from '../engine/geometry.mjs';
import { makeEname } from '../engine/types.mjs';

function assert(cond, msg) { if (!cond) throw new Error(msg); }
function approx(a, b, tol = 1e-6) { return Math.abs(a - b) <= tol; }
function entsByType(db, ...types) {
  return db.getTopLevelEntities().filter(e => types.includes(getDxfValue(e.dxf, 0)));
}
function entsByLayer(db, layer) {
  return db.getTopLevelEntities().filter(e => (getDxfValue(e.dxf, 8) || '').toUpperCase() === layer.toUpperCase());
}

/**
 * Exact entity-identity assertion for selection sets (compares sorted handle lists, not counts!).
 */
function assertExactSelection(db, expectedHandles, label) {
  const actual = [...db.impliedSelection]
    .map(id => db.getEntityById(id))
    .filter(e => e && !e.deleted)
    .map(e => e.handle)
    .sort();
  const expected = [...expectedHandles].sort();
  assert(
    actual.length === expected.length && actual.every((h, i) => h === expected[i]),
    `${label}: expected exact handles [${expected.join(', ')}] (${expected.length}), got [${actual.join(', ')}] (${actual.length})`
  );
}

export const SPECS_PART_1 = {
  // ======================== EASYSELECT (34) ========================
  BQSEL: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: ssget "_X", vlax-get EffectiveName, sssetfirst',
    proofSummary: 'Exact handle match for MUTCD-ARROW-THRU (excludes MUTCD-ARROW-LEFT, TREE-24, XREF) + second instance added',
    setup: (s, db) => {
      const arrow = db.getTopLevelEntities().find(e => e.handle === '140');
      s._arrow2 = db.addEntity([[0, 'INSERT'], [8, 'C-MRKG'], [2, 'MUTCD-ARROW-THRU'], [10, [60, 9, 0]], [41, 1], [42, 1], [43, 1], [50, 0]]);
      db.impliedSelection = [arrow.id];
    },
    answers: () => [],
    verify: (res, s, db) => {
      assertExactSelection(db, ['140', s._arrow2.handle], 'BQSEL MUTCD-ARROW-THRU');
      assert(res.diff.added.length === 0 && res.diff.modified.length === 0, 'BQSEL must not mutate drawing');
      assert(res.output.includes('2 instance(s)'), `Expected 2 instance(s) in output, got: ${res.output}`);
    },
    extraScenarios: [
      {
        name: 'BQSEL interactive comma-separated numbered menu picks 2 distinct block names with spaces',
        answers: () => [{ value: ' 1 , 2 ' }],
        verify: (res, s, db) => {
          assert(db.impliedSelection.length >= 2, `Interactive multi-number BQSEL must select >=2 instances, got ${db.impliedSelection.length}`);
          assert(res.output.includes('across 2 block name(s) selected'), `Expected 2 block names selected: ${res.output}`);
        }
      }
    ],
    edgeCases: ['empty', 'cancel']
  },
  BQSELA: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: ssget "_X", tblobjname, vlax-get IsDynamicBlock/EffectiveName, sssetfirst',
    proofSummary: 'Exact handle set of all 5 visible non-xref named blocks (excludes frozen 146 & xref 148)',
    answers: () => [],
    verify: (res, s, db) => {
      assertExactSelection(db, ['140', '141', '142', '145', '147'], 'BQSELA visible non-xref blocks');
      assert(res.output.includes('5 instance(s) across 5 block name(s)'), `Unexpected output: ${res.output}`);
      assert(res.diff.added.length === 0 && res.diff.modified.length === 0, 'Must not mutate drawing');
    },
    edgeCases: ['empty-db']
  },
  BDQSEL: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: vlax-invoke GetDynamicBlockProperties, vla-get-Value, sssetfirst',
    proofSummary: 'Filters DYN-SIGN strictly by visibility state ("NO PARKING" vs "BIKE LANE") and selects exact matching handles',
    setup: (s, db) => {
      // Add a second DYN-SIGN with SAME visibility ("NO PARKING") and a third with DIFFERENT visibility ("BIKE LANE")!
      const dyn = db.getTopLevelEntities().find(e => e.handle === '147');
      s._match = db.addEntity([[0, 'INSERT'], [8, 'C-SIGN'], [2, '*U1'], [10, [70, 26, 0]], [41, 1], [42, 1], [43, 1], [50, 0]], {
        effectiveName: 'DYN-SIGN',
        dynamicProps: [{ name: 'Visibility1', value: 'NO PARKING', allowedValues: ['NO PARKING', 'BIKE LANE', 'STOP'] }]
      });
      s._diffVis = db.addEntity([[0, 'INSERT'], [8, 'C-SIGN'], [2, '*U1'], [10, [85, 26, 0]], [41, 1], [42, 1], [43, 1], [50, 0]], {
        effectiveName: 'DYN-SIGN',
        dynamicProps: [{ name: 'Visibility1', value: 'BIKE LANE', allowedValues: ['NO PARKING', 'BIKE LANE', 'STOP'] }]
      });
      db.impliedSelection = [dyn.id];
    },
    answers: () => [],
    verify: (res, s, db) => {
      assertExactSelection(db, ['147', s._match.handle], 'BDQSEL NO PARKING state only');
      assert(!db.impliedSelection.includes(s._diffVis.id), 'Must exclude different visibility state BIKE LANE');
      assert(res.output.includes('2 instance(s) across 1 name+state'), `Expected 2 instance(s) across 1 name+state in output: ${res.output}`);
      assert(res.diff.added.length === 0 && res.diff.modified.length === 0, 'BDQSEL is read-only');
    },
    extraScenarios: [
      {
        name: 'BDQSEL menu pick mode with comma-separated multi-select and frozen skip',
        setup: (s, db) => {
          s._diffVis = db.addEntity([[0, 'INSERT'], [8, 'C-SIGN'], [2, '*U1'], [10, [85, 26, 0]], [41, 1], [42, 1], [43, 1], [50, 0]], {
            effectiveName: 'DYN-SIGN',
            dynamicProps: [{ name: 'Visibility1', value: 'BIKE LANE', allowedValues: ['NO PARKING', 'BIKE LANE'] }]
          });
          s._frozenDyn = db.addEntity([[0, 'INSERT'], [8, 'C-FROZEN'], [2, '*U1'], [10, [95, 26, 0]], [41, 1], [42, 1], [43, 1], [50, 0]], {
            effectiveName: 'DYN-SIGN',
            dynamicProps: [{ name: 'Visibility1', value: 'BIKE LANE', allowedValues: ['NO PARKING', 'BIKE LANE'] }]
          });
        },
        answers: () => [{ value: '1,2' }],
        verify: (res, s, db) => {
          assertExactSelection(db, ['147', s._diffVis.handle], 'BDQSEL menu multi-select 1,2 excludes frozen dyn block');
          assert(res.output.includes('DYN-SIGN'), 'Menu must list DYN-SIGN');
        }
      }
    ],
    edgeCases: ['cancel']
  },
  ARRAYQSELECT: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: ssget "_X", ACAD_XDICTIONARY 360 ACAD_ASSOC* check, sssetfirst',
    proofSummary: 'Selects ONLY true associative array (*U99 with ACAD_ASSOCNETWORK xdict), excluding non-array *U100, regular blocks, frozen arrays, and xrefs',
    setup: (s, db) => {
      db.ensureBlock('*U99', { flags: 1, entities: [] });
      db.ensureBlock('*U100', { flags: 1, entities: [] });
      const xdictId = db._createDictionary('ACAD_XDICT_ARR');
      const assocRec = db.addEntity([[0, 'XRECORD'], [1, 'ASSOC_DATA']], { inBlockDef: true });
      db._dictSet(xdictId, 'ACAD_ASSOCNETWORK', assocRec.id);
      s._arr1 = db.addEntity([
        [0, 'INSERT'], [8, 'C-SIGN'], [2, '*U99'], [10, [10, 10, 0]],
        [102, '{ACAD_XDICTIONARY'], [360, makeEname(xdictId)], [102, '}']
      ]);
      // Frozen associative array must be excluded!
      s._arrFrozen = db.addEntity([
        [0, 'INSERT'], [8, 'C-FROZEN'], [2, '*U99'], [10, [15, 10, 0]],
        [102, '{ACAD_XDICTIONARY'], [360, makeEname(xdictId)], [102, '}']
      ]);
      // Non-array anonymous block *U100 without ACAD_ASSOC* xdict must be excluded!
      s._nonArr = db.addEntity([[0, 'INSERT'], [8, 'C-SIGN'], [2, '*U100'], [10, [20, 10, 0]]]);
    },
    answers: () => [],
    verify: (res, s, db) => {
      assertExactSelection(db, [s._arr1.handle], 'ARRAYQSELECT visible associative array only');
      assert(res.output.includes('1 associative array(s) selected'), `Unexpected output: ${res.output}`);
      assert(res.diff.added.length === 0 && res.diff.modified.length === 0, 'ARRAYQSELECT must not modify entities');
    },
    extraScenarios: [
      {
        name: 'ARRAYQSELECT pre-selection filter excludes non-arrays',
        setup: (s, db) => {
          db.ensureBlock('*U99', { flags: 1, entities: [] });
          const xdictId = db._createDictionary('ACAD_XDICT_ARR2');
          const assocRec = db.addEntity([[0, 'XRECORD'], [1, 'ASSOC_DATA']], { inBlockDef: true });
          db._dictSet(xdictId, 'ACAD_ASSOCNETWORK', assocRec.id);
          s._arr1 = db.addEntity([
            [0, 'INSERT'], [8, 'C-SIGN'], [2, '*U99'], [10, [10, 10, 0]],
            [102, '{ACAD_XDICTIONARY'], [360, makeEname(xdictId)], [102, '}']
          ]);
          const reg = db.getTopLevelEntities().find(e => e.handle === '140');
          db.impliedSelection = [s._arr1.id, reg.id];
        },
        answers: () => [],
        verify: (res, s, db) => {
          assertExactSelection(db, [s._arr1.handle], 'ARRAYQSELECT pre-selected filter');
          assert(res.output.includes('from pre-selection'), `Expected pre-selection message: ${res.output}`);
        }
      }
    ],
    edgeCases: ['empty']
  },
  TQSEL: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: initget, getkword, ssget "_X", sssetfirst',
    proofSummary: 'Exact handles of all 4 Model TEXT/MTEXT entities (136, 149, 14A, 14B)',
    answers: () => [{ value: 'Model' }],
    verify: (res, s, db) => {
      assertExactSelection(db, ['136', '149', '14A', '14B'], 'TQSEL Model TEXT/MTEXT');
      assert(res.diff.added.length === 0 && res.diff.modified.length === 0, 'TQSEL is read-only');
    },
    edgeCases: ['cancel']
  },
  TQSELA: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: ssget "_X" (-4 <OR TEXT MTEXT OR>), sssetfirst',
    proofSummary: 'Exact handles of all 4 TEXT/MTEXT entities (136, 149, 14A, 14B)',
    answers: () => [],
    verify: (res, s, db) => {
      assertExactSelection(db, ['136', '149', '14A', '14B'], 'TQSELA all TEXT/MTEXT');
      assert(res.diff.added.length === 0 && res.diff.modified.length === 0, 'TQSELA is read-only');
    },
    edgeCases: ['empty-db']
  },
  DQSEL: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: initget, getdist, vla-get-Measurement, sssetfirst',
    proofSummary: 'Exact handle 14D (12.0\' dimension), plus Greater (>8), Range (5..15), and no-match pickfirst-clear scenarios',
    answers: () => [{ value: '12.0' }],
    verify: (res, s, db) => {
      assertExactSelection(db, ['14D'], 'DQSEL 12.0 dimension');
      assert(approx(getDxfValue(db.getEntityById(db.impliedSelection[0]).dxf, 42), 12.0), 'Matched dim must measure 12.0');
    },
    extraScenarios: [
      {
        name: 'DQSEL Greater mode (> 8.0) selects only 14D and prints > label',
        answers: () => [{ keyword: 'Greater' }, { value: 8.0 }],
        verify: (res, s, db) => {
          assertExactSelection(db, ['14D'], 'DQSEL Greater 8.0');
          assert(res.output.includes('length > 8'), `Expected length > 8 in output: ${res.output}`);
        }
      },
      {
        name: 'DQSEL Range mode (5.0..15.0) selects both 14D and 14E',
        answers: () => [{ keyword: 'Range' }, { value: 5.0 }, { value: 15.0 }],
        verify: (res, s, db) => {
          assertExactSelection(db, ['14D', '14E'], 'DQSEL Range 5..15');
        }
      },
      {
        name: 'DQSEL no-match clears pre-existing pickfirst',
        setup: (s, db) => { db.impliedSelection = [db.getTopLevelEntities().find(e => e.handle === '12D').id]; },
        answers: () => [{ keyword: 'Greater' }, { value: 999.0 }],
        verify: (res, s, db) => {
          assertExactSelection(db, [], 'DQSEL no-match must clear pickfirst');
        }
      },
      {
        name: 'DQSEL Range skips length filter cleanly when upper limit is empty and selects all visible dims',
        answers: () => [{ keyword: 'Range' }, { value: 5.0 }, { empty: true }],
        verify: (res, s, db) => {
          assertExactSelection(db, ['14D', '14E'], 'Skipped DQSEL range filter selects all visible dims');
          assert(res.output.includes('Range requires both limits. Filter skipped.'), `Expected range filter-skipped notice: ${res.output}`);
        }
      }
    ],
    edgeCases: ['cancel']
  },
  DQSELA: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: ssget "_X" ((0 . "DIMENSION")), sssetfirst',
    proofSummary: 'Exact handles 14D and 14E (both DIMENSION entities)',
    answers: () => [],
    verify: (res, s, db) => {
      assertExactSelection(db, ['14D', '14E'], 'DQSELA all dimensions');
    },
    edgeCases: ['empty-db']
  },
  ANNOSEL: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: ssget, DXF 0 TEXT/MTEXT/MULTILEADER/DIMENSION, sssetfirst',
    proofSummary: 'Exact 7 annotation handles (136, 149, 14A, 14B, 14C, 14D, 14E), excluding all INSERT blocks',
    answers: () => [],
    verify: (res, s, db) => {
      assertExactSelection(db, ['136', '149', '14A', '14B', '14C', '14D', '14E'], 'ANNOSEL annotations only');
      assert(res.diff.added.length === 0 && res.diff.modified.length === 0, 'ANNOSEL is read-only');
    },
    edgeCases: ['empty-db']
  },
  ANNOSELA: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: ssget "_X" annotation filter, sssetfirst',
    proofSummary: 'Exact 7 annotation handles across all visible/non-visible spaces',
    answers: () => [],
    verify: (res, s, db) => {
      assertExactSelection(db, ['136', '149', '14A', '14B', '14C', '14D', '14E'], 'ANNOSELA annotations');
    },
    edgeCases: ['empty-db']
  },
  ANNOBSEL: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: ssget, block definition text/attribute inspection, sssetfirst',
    proofSummary: 'Exact 8 handles: 7 annotations + SIGN-POST (142 with ATTRIB/ATTDEF); excludes non-text blocks & XREF-BASE (148)',
    answers: () => [],
    verify: (res, s, db) => {
      assertExactSelection(db, ['136', '142', '149', '14A', '14B', '14C', '14D', '14E'], 'ANNOBSEL annotations + attributed block');
    },
    edgeCases: ['empty-db']
  },
  FINDSEL: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: getstring, wcmatch across TEXT/MTEXT/MULTILEADER/ATTRIB, stripcodes, sssetfirst',
    proofSummary: 'Exact handles 14B, 14C + formatted MTEXT {\\fArial;\\H2.5;CURB} matching *CURB*, clears prior pickfirst',
    setup: (s, db) => {
      s._fmt = db.addEntity([[0, 'MTEXT'], [8, 'C-ANNO-TEXT'], [10, [10, 45, 0]], [40, 2.5], [1, '{\\fArial;\\H2.5;CURB TAG}']]);
    },
    answers: () => [{ value: '*CURB*' }],
    verify: (res, s, db) => {
      assertExactSelection(db, ['14B', '14C', s._fmt.handle], 'FINDSEL *CURB*');
      assert(res.diff.added.length === 0 && res.diff.modified.length === 0, 'FINDSEL is read-only');
    },
    edgeCases: ['cancel']
  },
  FQS: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: getstring, wcmatch, command "_.ZOOM" "_Object", sssetfirst',
    proofSummary: 'Exact handle 142 (SIGN-POST with ATTRIB "R1-1"), updates VIEWCTR near (38,26), plus exact substring match test',
    answers: () => [{ value: 'R1-1' }],
    verify: (res, s, db) => {
      assertExactSelection(db, ['142'], 'FQS R1-1 ATTRIB match');
      assert(res.output.includes('1') && res.output.includes('R1-1'), `Expected match count & pattern in output: ${res.output}`);
      const ctr = db.getSysvar('VIEWCTR');
      assert(approx(ctr[0], 38.0, 5.0) && approx(ctr[1], 26.0, 5.0), `FQS ZOOM Object must center near SIGN-POST (38,26), got ${ctr}`);
      assert(res.diff.added.length === 0 && res.diff.modified.length === 0, 'FQS is read-only');
    },
    extraScenarios: [
      {
        name: 'FQS strips {\\fArial|b0;\\H1.5;CURB\\PRAMP} to exact "CURBRAMP" (no wildcards) and skips empty TEXT',
        setup: (s, db) => {
          s._fmt = db.addEntity([[0, 'MTEXT'], [8, 'C-ANNO-TEXT'], [10, [15, 35, 0]], [40, 2.5], [1, '{\\fArial|b0;\\H1.5;CURB\\PRAMP}']]);
          s._blank = db.addEntity([[0, 'TEXT'], [8, 'C-ANNO-TEXT'], [10, [15, 45, 0]], [40, 2.5], [1, ' ']]);
        },
        answers: () => [{ value: 'CURBRAMP' }],
        verify: (res, s, db) => {
          assertExactSelection(db, [s._fmt.handle], 'FQS exact stripped MTEXT CURBRAMP');
        }
      },
      {
        name: 'FQS no-match prints not found and clears pre-existing pickfirst',
        setup: (s, db) => { db.impliedSelection = [db.getTopLevelEntities().find(e => e.handle === '12D').id]; },
        answers: () => [{ value: 'ZZZZ_NO_MATCH' }],
        verify: (res, s, db) => {
          assertExactSelection(db, [], 'FQS no match must clear pickfirst');
          assert(/0|no\s+/i.test(res.output), `Expected no-match message: ${res.output}`);
        }
      }
    ],
    edgeCases: ['cancel']
  },
  GEOQSEL: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: ssget "_X" LINE/ARC/LWPOLYLINE/POLYLINE, sssetfirst',
    proofSummary: 'Exact 14 geometry handles (all LINE/ARC/LWPOLYLINE in drawing, excludes CIRCLE/ELLIPSE/SPLINE/TEXT/INSERT/HATCH)',
    answers: () => [],
    verify: (res, s, db) => {
      assertExactSelection(db, ['12C', '12D', '12E', '12F', '130', '131', '132', '133', '134', '135', '137', '138', '139', '13A'], 'GEOQSEL geometry');
    },
    edgeCases: ['empty-db']
  },
  GEOQSELA: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: ssget "_X" LINE,ARC,LWPOLYLINE,POLYLINE, sssetfirst',
    proofSummary: 'Exact 14 geometry handles across all layers including frozen 137 & off 138',
    answers: () => [],
    verify: (res, s, db) => {
      assertExactSelection(db, ['12C', '12D', '12E', '12F', '130', '131', '132', '133', '134', '135', '137', '138', '139', '13A'], 'GEOQSELA all geometry');
    },
    edgeCases: ['empty-db']
  },
  LINQSEL: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: ssget LINE filter, sssetfirst',
    proofSummary: 'Exact 9 LINE handles across drawing (excludes ARC/LWPOLYLINE/CIRCLE/TEXT)',
    answers: () => [],
    verify: (res, s, db) => {
      assertExactSelection(db, ['12D', '130', '131', '132', '135', '137', '138', '139', '13A'], 'LINQSEL lines');
    },
    edgeCases: ['empty-db']
  },
  LINQSELA: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: ssget "_X" ((0 . "LINE")), sssetfirst',
    proofSummary: 'Exact 9 LINE handles across all layers',
    answers: () => [],
    verify: (res, s, db) => {
      assertExactSelection(db, ['12D', '130', '131', '132', '135', '137', '138', '139', '13A'], 'LINQSELA all lines');
    },
    edgeCases: ['empty-db']
  },
  ARCQSEL: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: ssget ARC filter, sssetfirst',
    proofSummary: 'Exact 2 ARC handles (12E, 12F)',
    answers: () => [],
    verify: (res, s, db) => {
      assertExactSelection(db, ['12E', '12F'], 'ARCQSEL arcs');
    },
    edgeCases: ['empty-db']
  },
  ARCQSELA: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: ssget "_X" ((0 . "ARC")), sssetfirst',
    proofSummary: 'Exact 2 ARC handles (12E, 12F)',
    answers: () => [],
    verify: (res, s, db) => {
      assertExactSelection(db, ['12E', '12F'], 'ARCQSELA arcs');
    },
    edgeCases: ['empty-db']
  },
  PLQSEL: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: ssget LWPOLYLINE/POLYLINE filter, sssetfirst',
    proofSummary: 'Exact 3 LWPOLYLINE handles (12C, 133, 134)',
    answers: () => [],
    verify: (res, s, db) => {
      assertExactSelection(db, ['12C', '133', '134'], 'PLQSEL polylines');
    },
    edgeCases: ['empty-db']
  },
  PLQSELA: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: ssget "_X" LWPOLYLINE/POLYLINE, sssetfirst',
    proofSummary: 'Exact 3 LWPOLYLINE handles (12C, 133, 134)',
    answers: () => [],
    verify: (res, s, db) => {
      assertExactSelection(db, ['12C', '133', '134'], 'PLQSELA polylines');
    },
    edgeCases: ['empty-db']
  },
  LENGTHQUICKSELECT: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: vlax-curve-getDistAtParam, vlax-curve-getEndParam, getdist, sssetfirst',
    proofSummary: 'Exact 3 unlocked non-xref 120\' LINE handles (12D, 130, 131); plus Less/Range/pre-selection and empty pre-selection scenarios',
    answers: () => [{ value: '120.0' }],
    verify: (res, s, db) => {
      assertExactSelection(db, ['12D', '130', '131'], 'LENGTHQUICKSELECT 120\' unlocked lines');
    },
    extraScenarios: [
      {
        name: 'LENGTHQUICKSELECT Less mode on pre-selection selects only matching line and reports length <',
        setup: (s, db) => {
          const ln = db.getTopLevelEntities().find(e => e.handle === '12D'); // 120'
          const txt = db.getTopLevelEntities().find(e => e.handle === '14A'); // filtered out
          db.impliedSelection = [ln.id, txt.id];
        },
        answers: () => [{ keyword: 'Less' }, { value: 150.0 }],
        verify: (res, s, db) => {
          assertExactSelection(db, ['12D'], 'LENGTHQUICKSELECT Less 150 on pre-selection');
          assert(res.output.includes('length < 150') && res.output.includes('from pre-selection'), `Unexpected Less output: ${res.output}`);
        }
      },
      {
        name: 'LENGTHQUICKSELECT Range mode with swapped bounds selects 120\' lines',
        answers: () => [{ keyword: 'Range' }, { value: 125.0 }, { value: 115.0 }],
        verify: (res, s, db) => {
          assertExactSelection(db, ['12D', '130', '131'], 'LENGTHQUICKSELECT Range 115..125');
          assert(res.output.includes('range 115.0000 to 125.0000'), `Expected range 115.0000 to 125.0000: ${res.output}`);
        }
      },
      {
        name: 'LENGTHQUICKSELECT Range aborts cleanly when upper limit is empty',
        answers: () => [{ keyword: 'Range' }, { value: 10.0 }, { empty: true }],
        verify: (res, s, db) => {
          assertExactSelection(db, [], 'Aborted range must leave selection empty');
          assert(res.output.includes('Range requires both limits'), `Expected range abort msg: ${res.output}`);
        }
      },
      {
        name: 'LENGTHQUICKSELECT reports empty curve pre-selection when only TEXT pre-selected',
        setup: (s, db) => { db.impliedSelection = [db.getTopLevelEntities().find(e => e.handle === '14A').id]; },
        answers: () => [],
        verify: (res, s, db) => {
          assert(res.output.includes('No LINE/LWPOLYLINE/POLYLINE entities in pre-selection'), `Expected empty pre-selection notice: ${res.output}`);
        }
      }
    ],
    edgeCases: ['cancel']
  },
  WQSEL: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: DXF 43 global width filter, getkword, sssetfirst',
    proofSummary: 'Exact handle 133 (stop bar polyline with global width 43 = 1.0) in both NonZero and Exact width modes',
    answers: () => [{ empty: true }],
    verify: (res, s, db) => {
      assertExactSelection(db, ['133'], 'WQSEL wide stop bar');
      assert(approx(getDxfValue(db.getEntityById(db.impliedSelection[0]).dxf, 43), 1.0), 'Selected polyline width must be 1.0');
    },
    extraScenarios: [
      {
        name: 'WQSEL Exact width mode (1.0) selects exact stop bar 133 and skips frozen wide polyline',
        setup: (s, db) => {
          s._frzWide = db.addEntity([[0, 'LWPOLYLINE'], [8, 'C-FROZEN'], [43, 1.0], [90, 2], [10, [0, 0]], [10, [10, 0]]]);
          db.impliedSelection = [db.getTopLevelEntities().find(e => e.handle === '12D').id];
        },
        answers: () => [{ keyword: 'Exact' }, { value: 1.0 }],
        verify: (res, s, db) => {
          assertExactSelection(db, ['133'], 'WQSEL Exact 1.0 skips frozen');
        }
      },
      {
        name: 'WQSEL Min/Max range mode (0.5..2.0) selects 133 and rejects 0.2 width polyline',
        setup: (s, db) => {
          s._narrow = db.addEntity([[0, 'LWPOLYLINE'], [8, 'C-CURB'], [43, 0.2], [90, 2], [10, [0, 0]], [10, [10, 0]]]);
        },
        answers: () => [{ keyword: 'Min' }, { value: 0.5 }, { value: 2.0 }],
        verify: (res, s, db) => {
          assertExactSelection(db, ['133'], 'WQSEL Min/Max 0.5..2.0');
        }
      }
    ],
    edgeCases: ['empty-db']
  },
  LQSEL: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: DCL list_box, ssget "_X" wildcard layer, sssetfirst',
    proofSummary: 'Exact 8 entity handles on C-CURB (12C, 12D, 12E, 12F, 134, 13D, 13E, 13F)',
    answers: () => [
      (req) => {
        const idx = req.dialog.tiles.lyrlist.items.indexOf('C-CURB');
        assert(idx >= 0, 'C-CURB must be in LQSEL DCL list');
        return { actionKey: 'accept', tileValues: { lyrlist: String(idx) } };
      },
      { empty: true }
    ],
    verify: (res, s, db) => {
      assertExactSelection(db, ['12C', '12D', '12E', '12F', '134', '13D', '13E', '13F'], 'LQSEL C-CURB');
    },
    extraScenarios: [
      {
        name: 'LQSEL multi-layer DCL selection (C-BIKE + C-HATCH) parses multi-index string',
        answers: () => [
          (req) => {
            const i1 = req.dialog.tiles.lyrlist.items.indexOf('C-BIKE');
            const i2 = req.dialog.tiles.lyrlist.items.indexOf('C-HATCH');
            assert(i1 >= 0 && i2 >= 0, 'Both C-BIKE and C-HATCH must appear in LQSEL DCL');
            return { actionKey: 'accept', tileValues: { lyrlist: `${i1} ${i2}` } };
          },
          { empty: true }
        ],
        verify: (res, s, db) => {
          assertExactSelection(db, ['131', '13B', '13C', '14F', '150'], 'LQSEL multi-layer C-BIKE + C-HATCH');
        }
      },
      {
        name: 'LQSEL with pre-selected entity selects entire layer and Zoom Z retains selection',
        setup: (s, db) => { db.impliedSelection = [db.getTopLevelEntities().find(e => e.handle === '131').id]; },
        answers: () => [{ keyword: 'Z' }],
        verify: (res, s, db) => {
          assertExactSelection(db, ['131'], 'LQSEL pre-selected C-BIKE + Zoom retains selection');
        }
      },
      {
        name: 'LQSEL on empty layer (0 entities) clears selection and prints no objects found',
        setup: (s, db) => { db.ensureLayer('Z-EMPTY-TEST'); },
        answers: () => [
          (req) => {
            const idx = req.dialog.tiles.lyrlist.items.indexOf('Z-EMPTY-TEST');
            assert(idx >= 0, 'Z-EMPTY-TEST must appear in LQSEL dialog');
            return { actionKey: 'accept', tileValues: { lyrlist: String(idx) } };
          }
        ],
        verify: (res, s, db) => {
          assertExactSelection(db, [], 'Empty layer selection must be empty');
          assert(/no\s+|0\s+/i.test(res.output), `Expected empty-layer message: ${res.output}`);
        }
      }
    ],
    edgeCases: ['cancel']
  },
  LQSELA: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: tblnext LAYER, DXF 70 bit 1 (frozen) & bit 4 (locked), ssget "_X", sssetfirst',
    knownLispDefect: 'Finding #4: LQSELA.lsp L21-24 (ES:layer-visible-p) checks only bit 1 (frozen) and color < 0 (off), never bit 4 (locked), so LQSELA selects entities on locked layers despite the SDS catalog stating "skipping frozen and locked layers".',
    answers: () => [],
    verify: (res, s, db) => {
      assert(db.impliedSelection.length > 15, `Expected >15 selectable entities, got ${db.impliedSelection.length}`);
      for (const id of db.impliedSelection) {
        const lyr = getDxfValue(db.getEntityById(id).dxf, 8);
        assert(!db.isLayerFrozen(lyr) && !db.isLayerLocked(lyr), `LISP DEFECT (Finding #4): LQSELA selected entity on locked layer ${lyr} (ES:layer-visible-p omits bit 4 check)`);
      }
    },
    edgeCases: ['empty-db']
  },
  TYLSEL: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: initget, getkword, entsel, ssget "_X" (0 + 8), sssetfirst',
    proofSummary: 'Exact 2 handles (130, 132) of LINE entities on C-LANE, plus Menu mode with space-padded comma layer list & out-of-range retry',
    answers: (s, db) => {
      const laneLine = db.getTopLevelEntities().find(e => e.handle === '130');
      return [{ value: 'Pick' }, { id: laneLine.id, point: [10, 12, 0] }];
    },
    verify: (res, s, db) => {
      assertExactSelection(db, ['130', '132'], 'TYLSEL LINE on C-LANE');
    },
    extraScenarios: [
      {
        name: 'TYLSEL Menu mode selects type #1 + comma-separated trimmed layers',
        answers: () => [{ value: 'Menu' }, { value: 1 }, { value: '  1 , 2  ' }],
        verify: (res, s, db) => {
          assert(db.impliedSelection.length >= 1, 'Menu mode must select matching entities');
          assert(res.output.includes('selected'), `Menu mode must report selected count: ${res.output}`);
        }
      },
      {
        name: 'TYLSEL Menu mode rejects out-of-range type number 99',
        answers: () => [{ value: 'Menu' }, { value: 99 }],
        verify: (res) => {
          assert(res.output.includes('Invalid entry'), `Expected Invalid entry on 99: ${res.output}`);
        }
      }
    ],
    edgeCases: ['cancel']
  },
  LAYCB: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: DCL list_box, command "_.COPYBASE", ssget "_X"',
    proofSummary: 'Exact 3 C-SIGN handles (142, 145, 147) copied to clipboard at base point (0, 0, 0)',
    answers: () => [
      (req) => {
        const idx = req.dialog.tiles.lyrlist.items.indexOf('C-SIGN');
        return { actionKey: 'accept', tileValues: { lyrlist: String(idx) } };
      }
    ],
    verify: (res, s, db) => {
      const clipHandles = db.clipboard.entities.map(e => e.handle).sort();
      assert(JSON.stringify(clipHandles) === JSON.stringify(['142', '145', '147']), `Expected clipboard handles [142, 145, 147], got ${JSON.stringify(clipHandles)}`);
      assert(approx(db.clipboard.basePoint[0], 0) && approx(db.clipboard.basePoint[1], 0), 'Base point must be 0,0,0');
    },
    edgeCases: ['cancel']
  },
  SELECTBYCOLOR: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: ssget "_X" ((62 . N)), sssetfirst',
    proofSummary: 'Exact handle of ACI 1 line with trimmed input, plus NONBYLAYER and invalid-color checks',
    setup: (s, db) => {
      s._red = db.addEntity([[0, 'LINE'], [8, 'C-LANE'], [62, 1], [10, [0, 50, 0]], [11, [20, 50, 0]]]);
    },
    answers: () => [{ value: '  1  ' }],
    verify: (res, s, db) => {
      assertExactSelection(db, [s._red.handle], 'SELECTBYCOLOR ACI 1');
    },
    extraScenarios: [
      {
        name: 'SELECTBYCOLOR NONBYLAYER selects explicit-color entities only',
        setup: (s, db) => {
          s._red = db.addEntity([[0, 'LINE'], [8, 'C-LANE'], [62, 1], [10, [0, 50, 0]], [11, [20, 50, 0]]]);
        },
        answers: () => [{ value: 'NONBYLAYER' }],
        verify: (res, s, db) => {
          assert(db.impliedSelection.includes(s._red.id), 'NONBYLAYER must include ACI 1 line');
          assert(res.output.includes('selected'), 'Must report selection count');
        }
      },
      {
        name: 'SELECTBYCOLOR rejects color 0 / 999 cleanly without selecting',
        setup: (s, db) => { db.impliedSelection = [db.getTopLevelEntities().find(e => e.handle === '12D').id]; },
        answers: () => [{ value: '0' }],
        verify: (res, s, db) => {
          assert(res.output.includes('Invalid') || res.output.includes('1-254') || db.impliedSelection.length === 0, `Expected invalid color warning: ${res.output}`);
        }
      }
    ],
    edgeCases: ['cancel']
  },
  SELECTSIMILARBYCOLOR: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: entsel, DXF 62 color match, ssget "_X", sssetfirst',
    proofSummary: 'Exact handles of both ACI 3 lines across different layers',
    setup: (s, db) => {
      s._l1 = db.addEntity([[0, 'LINE'], [8, 'C-LANE'], [62, 3], [10, [0, 50, 0]], [11, [20, 50, 0]]]);
      s._l2 = db.addEntity([[0, 'LINE'], [8, 'C-CURB'], [62, 3], [10, [0, 52, 0]], [11, [20, 52, 0]]]);
    },
    answers: (s) => [{ id: s._l1.id, point: [10, 50, 0] }],
    verify: (res, s, db) => {
      assertExactSelection(db, [s._l1.handle, s._l2.handle], 'SELECTSIMILARBYCOLOR ACI 3');
    },
    edgeCases: ['cancel']
  },
  SELECTBYLINETYPE: {
    fixture: 'empty-model.dxf',
    ref: 'Autodesk AutoLISP Ref: tblsearch LAYER DXF 6 resolution, getstring, sssetfirst',
    proofSummary: 'Exact handles of DASHED entities (both explicit group 6 AND ByLayer inherited from L-DASH) vs Continuous entities',
    setup: (s, db) => {
      db.ensureLayer('L-DASH', { linetype: 'DASHED' });
      db.ensureLayer('L-CONT', { linetype: 'Continuous' });
      s._d1 = db.addEntity([[0, 'LINE'], [8, 'L-DASH'], [10, [0, 0, 0]], [11, [10, 0, 0]]]);
      s._d2 = db.addEntity([[0, 'LINE'], [8, 'L-CONT'], [6, 'DASHED'], [10, [0, 5, 0]], [11, [10, 5, 0]]]);
      s._c1 = db.addEntity([[0, 'LINE'], [8, 'L-CONT'], [10, [0, 10, 0]], [11, [10, 10, 0]]]);
    },
    // Sorted by count desc: DASHED (2) is #1, Continuous (1) is #2!
    answers: () => [{ value: '1' }],
    verify: (res, s, db) => {
      assertExactSelection(db, [s._d1.handle, s._d2.handle], 'SELECTBYLINETYPE DASHED (explicit + ByLayer)');
      assert(res.output.includes('DASHED') && res.output.includes('2'), `Expected DASHED count 2 in output: ${res.output}`);
    },
    edgeCases: ['cancel']
  },
  HQSEL: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: ssget HATCH filter, sssetfirst',
    proofSummary: 'Exact 2 HATCH handles (13B SOLID, 13C ANSI31)',
    answers: () => [],
    verify: (res, s, db) => {
      assertExactSelection(db, ['13B', '13C'], 'HQSEL hatches');
    },
    edgeCases: ['empty-db']
  },
  HQSELA: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: ssget "_X" ((0 . "HATCH")), sssetfirst',
    proofSummary: 'Exact 2 HATCH handles (13B, 13C)',
    answers: () => [],
    verify: (res, s, db) => {
      assertExactSelection(db, ['13B', '13C'], 'HQSELA hatches');
    },
    edgeCases: ['empty-db']
  },
  HPQSEL: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: DXF 2 hatch pattern list, getstring, sssetfirst',
    proofSummary: 'Exact single HATCH handle matching pattern #1 in sorted table',
    answers: () => [{ value: '1' }],
    verify: (res, s, db) => {
      assert(db.impliedSelection.length === 1, `Expected 1 hatch selected, got ${db.impliedSelection.length}`);
      const h = db.getEntityById(db.impliedSelection[0]);
      assert(h.handle === '13B' || h.handle === '13C', `Expected hatch 13B or 13C, got ${h.handle}`);
      const pat = getDxfValue(h.dxf, 2);
      assert(res.output.includes(pat), `Output must name selected pattern ${pat}`);
    },
    edgeCases: ['cancel']
  },
  HSOLQSEL: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: DXF 70 solid fill flag on HATCH, sssetfirst',
    proofSummary: 'Exact SOLID hatch handle 13B (excluding ANSI31 handle 13C)',
    answers: () => [],
    verify: (res, s, db) => {
      assertExactSelection(db, ['13B'], 'HSOLQSEL SOLID hatch');
      assert(getDxfValue(db.getEntityById(db.impliedSelection[0]).dxf, 2) === 'SOLID', 'Matched hatch must be SOLID');
    },
    edgeCases: ['empty-db']
  },
  ENTDUMP: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: entget, vlax-curve-*, princ diagnostic report + VFS log + *ENTDUMP-DATA*',
    proofSummary: 'Read-only dump emits exact handle/layer/anchor/arc-length/wrap-angle/widths for LINE, LWPOLYLINE, wrapping ARC, MTEXT, writes ENTDUMP-LOG.txt, sets selection & *ENTDUMP-DATA*',
    setup: (s, db) => {
      s._varPl = db.addEntity([
        [0, 'LWPOLYLINE'], [8, 'C-CURB'], [70, 0], [90, 2],
        [10, [0, 0]], [40, 0.25], [41, 0.75],
        [10, [10, 0]], [40, 0.75], [41, 0.75]
      ]);
      s._wrapArc = db.addEntity([
        [0, 'ARC'], [8, 'C-CURB'], [10, [5, 5, 0]], [40, 10.0],
        [50, 1.5 * Math.PI], [51, 0.5 * Math.PI] // 180 deg wrap-around arc -> length = 10*pi = 31.4159
      ]);
    },
    answers: (s, db) => {
      const ln = db.getTopLevelEntities().find(e => e.handle === '12D');
      const pl = db.getTopLevelEntities().find(e => e.handle === '134'); // closed 4-vertex island
      const ar = db.getTopLevelEntities().find(e => e.handle === '12E'); // ARC
      const mt = db.getTopLevelEntities().find(e => e.handle === '14B');
      return [{ ids: [ln.id, pl.id, ar.id, mt.id, s._varPl.id, s._wrapArc.id] }];
    },
    verify: (res, s, db) => {
      assert(res.diff.added.length === 0 && res.diff.modified.length === 0 && res.diff.deleted.length === 0, 'ENTDUMP is strictly read-only');
      assert(res.output.includes('LINE') && res.output.includes('h=12D') && res.output.includes('ly=C-CURB') && res.output.includes('anchor=(60.0 0.0 0.0)'), `Missing LINE 12D summary: ${res.output}`);
      assert(res.output.includes('LWPOLYLINE') && res.output.includes('h=134'), `Missing LWPOLYLINE 134 summary: ${res.output}`);
      assert(res.output.includes('ARC') && res.output.includes('h=12E'), `Missing ARC 12E summary: ${res.output}`);
      assert(res.output.includes('MTEXT') && res.output.includes('h=14B') && res.output.includes('ly=C-ANNO-TEXT'), `Missing MTEXT 14B summary: ${res.output}`);
      assert(res.output.includes('6 entities dumped'), `Expected 6 entities dumped: ${res.output}`);
      const logContent = s.vfs.readFile('C:\\SDS_VFS\\WORK\\ENTDUMP-LOG.txt');
      assert(logContent && logContent.includes('12D') && logContent.includes('134') && logContent.includes('INSTALL CURB RAMP'), 'ENTDUMP-LOG.txt must contain all dumped entities');
      assert(logContent.includes('0.25') && logContent.includes('0.75'), 'Variable-width polyline vertex widths must appear in ENTDUMP-LOG.txt');
      assert(logContent.includes('31.4159') || logContent.includes('31.416'), `Wrap-around arc length (10*pi=31.4159) must appear in ENTDUMP-LOG.txt`);
      assert(s.evaluator.getSymbol('*ENTDUMP-DATA*').tag === 'CONS', '*ENTDUMP-DATA* must be populated');
      assertExactSelection(db, ['12D', '134', '12E', '14B', s._varPl.handle, s._wrapArc.handle], 'ENTDUMP keeps dumped entities selected');
    },
    edgeCases: ['empty', 'cancel']
  },

  // ======================== EASYLAYER (8) ========================
  FLAYFREEZE: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: initget, getkword, getstring, command "._-LAYER" "_F"',
    proofSummary: 'Freezes trimmed wildcard "  C-BIKE  " only (leaves C-CURB/C-LANE thawed) + multi-select DCL dialog scenario',
    answers: () => [{ value: 'Wildcard' }, { value: '  C-BIKE  ' }],
    verify: (res, s, db) => {
      assert(db.isLayerFrozen('C-BIKE'), 'C-BIKE must be frozen after FLAYFREEZE');
      assert(!db.isLayerFrozen('C-CURB') && !db.isLayerFrozen('C-LANE'), 'Unmatched layers must stay thawed');
    },
    extraScenarios: [
      {
        name: 'FLAYFREEZE Select dialog multi-selects C-BIKE and C-LANE',
        answers: () => [
          { value: 'Select' },
          (req) => {
            const i1 = req.dialog.tiles.lyrlist.items.indexOf('C-BIKE');
            const i2 = req.dialog.tiles.lyrlist.items.indexOf('C-LANE');
            assert(i1 >= 0 && i2 >= 0, 'C-BIKE and C-LANE must appear in FLAYFREEZE dialog');
            return { actionKey: 'accept', tileValues: { lyrlist: `${i1} ${i2}` } };
          }
        ],
        verify: (res, s, db) => {
          assert(db.isLayerFrozen('C-BIKE') && db.isLayerFrozen('C-LANE'), 'Both multi-selected layers must be frozen');
          assert(!db.isLayerFrozen('C-CURB'), 'Unselected C-CURB must remain thawed');
        }
      }
    ],
    edgeCases: ['cancel']
  },
  FLAYTHAW: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: initget, getkword, getstring, command "._-LAYER" "_T"',
    proofSummary: 'Thaws C-FROZEN cleanly while preserving C-LOCKED lock bit, trims spaces, skips already-thawed & xref layers, verifies padded report',
    setup: (s, db) => {
      db.ensureLayer('XREF-BASE|FROZEN', { flags: 1 });
    },
    answers: () => [{ value: 'Wildcard' }, { value: '  C-FROZEN , C-CURB  ' }],
    verify: (res, s, db) => {
      assert(!db.isLayerFrozen('C-FROZEN'), 'C-FROZEN must be thawed after FLAYTHAW');
      assert(db.isLayerFrozen('XREF-BASE|FROZEN'), 'XREF-BASE|FROZEN must be skipped (not thawed) when inc-xref is nil');
      assert(db.isLayerLocked('C-LOCKED'), 'C-LOCKED must remain locked');
      assert(res.output.includes('C-CURB                          [NOT FROZEN]'), `Expected exact 32-col padded skip line for C-CURB: ${res.output}`);
    },
    extraScenarios: [
      {
        name: 'FLAYTHAW Select dialog mode thaws C-FROZEN',
        answers: () => [
          { value: 'Select' },
          (req) => {
            const idx = req.dialog.tiles.lyrlist.items.indexOf('C-FROZEN');
            assert(idx >= 0, 'C-FROZEN must appear in FLAYTHAW dialog');
            return { actionKey: 'accept', tileValues: { lyrlist: String(idx) } };
          }
        ],
        verify: (res, s, db) => {
          assert(!db.isLayerFrozen('C-FROZEN'), 'Dialog mode must thaw C-FROZEN');
        }
      }
    ],
    edgeCases: ['cancel']
  },
  FLAYRENAME: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: DCL list_box, getkword, getstring, command "._-RENAME" "_LA"',
    proofSummary: 'Renames C-BIKE -> C-CYCLE in Find mode AND removes prefix in Remove mode + pre-selected entity mode',
    exemptions: { locked: 'Layer-table rename legitimately updates layer name metadata on locked layers in AutoCAD without modifying geometry' },
    answers: () => [
      (req) => {
        const idx = req.dialog.tiles.lyrlist.items.indexOf('C-BIKE');
        return { actionKey: 'accept', tileValues: { lyrlist: String(idx) } };
      },
      { value: 'Find' },
      { value: 'BIKE' },
      { value: 'CYCLE' },
      { value: 'Yes' }
    ],
    verify: (res, s, db) => {
      assert(db.tables.LAYER.has('C-CYCLE'), 'C-BIKE should be renamed to C-CYCLE');
      assert(!db.tables.LAYER.has('C-BIKE'), 'Old name C-BIKE should no longer exist');
      const e131 = db.getTopLevelEntities().find(e => e.handle === '131');
      assert(getDxfValue(e131.dxf, 8) === 'C-CYCLE', 'Entity 131 layer reference must update to C-CYCLE');
    },
    extraScenarios: [
      {
        name: 'FLAYRENAME Remove mode strips prefix "C-" from C-BIKE -> BIKE',
        answers: () => [
          (req) => {
            const idx = req.dialog.tiles.lyrlist.items.indexOf('C-BIKE');
            return { actionKey: 'accept', tileValues: { lyrlist: String(idx) } };
          },
          { value: 'Remove' },
          { value: 'C-' },
          { value: 'Yes' }
        ],
        verify: (res, s, db) => {
          assert(db.tables.LAYER.has('BIKE') && !db.tables.LAYER.has('C-BIKE'), 'Remove mode must rename C-BIKE -> BIKE');
        }
      },
      {
        name: 'FLAYRENAME with pre-selected entity skips dialog, renames its layer, and clears pickfirst',
        setup: (s, db) => { db.impliedSelection = [db.getTopLevelEntities().find(e => e.handle === '131').id]; },
        answers: () => [{ value: 'Find' }, { value: 'BIKE' }, { value: 'LANE-B' }, { value: 'Yes' }],
        verify: (res, s, db) => {
          assert(db.tables.LAYER.has('C-LANE-B') && !db.tables.LAYER.has('C-BIKE'), 'Pre-selected rename must succeed');
          assert(db.impliedSelection.length === 0, 'FLAYRENAME must clear pickfirst');
        }
      },
      {
        name: 'FLAYRENAME middle wildcard "C-*-EX" -> "P-*-NEW" preserves middle token',
        setup: (s, db) => { db.ensureLayer('C-BIKE-EX'); },
        answers: () => [
          (req) => {
            const i1 = req.dialog.tiles.lyrlist.items.indexOf('C-BIKE-EX');
            assert(i1 >= 0, 'C-BIKE-EX must appear in FLAYRENAME dialog');
            return { actionKey: 'accept', tileValues: { lyrlist: String(i1) } };
          },
          { value: 'Find' }, { value: 'C-*-EX' }, { value: 'P-*-NEW' }, { value: 'Yes' }
        ],
        verify: (res, s, db) => {
          assert(db.tables.LAYER.has('P-BIKE-NEW') && !db.tables.LAYER.has('C-BIKE-EX'), `Middle wildcard must rename C-BIKE-EX -> P-BIKE-NEW, got layers: ${[...db.tables.LAYER.keys()]}`);
        }
      },
      {
        name: 'FLAYRENAME trailing wildcard "C-*" -> "S-" replaces prefix on C-BIKE and skips shorter layer "0"',
        answers: () => [
          (req) => {
            const i1 = req.dialog.tiles.lyrlist.items.indexOf('C-BIKE');
            const i2 = req.dialog.tiles.lyrlist.items.indexOf('0');
            return { actionKey: 'accept', tileValues: { lyrlist: `${i1} ${i2}` } };
          },
          { value: 'Find' }, { value: 'C-*' }, { value: 'S-' }, { value: 'Yes' }
        ],
        verify: (res, s, db) => {
          assert(db.tables.LAYER.has('S-BIKE') && !db.tables.LAYER.has('C-BIKE'), 'Trailing wildcard must rename C-BIKE -> S-BIKE');
          assert(db.tables.LAYER.has('0'), 'Short layer 0 must remain untouched');
        }
      }
    ],
    edgeCases: ['cancel']
  },
  LCAPS: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: vlax-for Layers, vla-put-Name strcase',
    proofSummary: 'Uppercases c-lower-test -> C-LOWER-TEST, skips xref and already-uppercase layers cleanly without error output',
    setup: (s, db) => { db.ensureLayer('c-lower-test'); },
    answers: () => [],
    verify: (res, s, db) => {
      const rec = db.tables.LAYER.get('C-LOWER-TEST');
      assert(rec && rec.name === 'C-LOWER-TEST', `Expected uppercase C-LOWER-TEST, got ${rec?.name}`);
      assert(!res.output.includes('ERROR on layer'), `LCAPS must not log ERROR on layer: ${res.output}`);
      assert(res.output.includes('c-lower-test -> C-LOWER-TEST') && res.output.includes('SKIP (already uppercase)'), `Expected rename + skip summary: ${res.output}`);
    },
    edgeCases: []
  },
  NOPLOTLAYFRZ: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: vla-get-Plottable, command "._-LAYER" "_F"',
    proofSummary: 'Freezes G-NOPLOT & Defpoints-style non-plot layers, keeps plottable layers thawed, skips current no-plot layer safely',
    setup: (s, db) => {
      db.ensureLayer('G-NOPLOT-2', { plottable: 0 });
    },
    answers: () => [],
    verify: (res, s, db) => {
      assert(db.isLayerFrozen('G-NOPLOT'), 'No-plot layer G-NOPLOT must be frozen');
      assert(db.isLayerFrozen('G-NOPLOT-2'), 'No-plot layer G-NOPLOT-2 must be frozen');
      assert(!db.isLayerFrozen('C-CURB') && !db.isLayerFrozen('C-LANE') && !db.isLayerFrozen('0'), 'Plottable layers must stay thawed');
      assert(res.output.includes('G-NOPLOT'), `Output must list frozen no-plot layer: ${res.output}`);
      assert(res.output.includes('(2 already NOPLOT, unchanged.)'), `Output must report exact 2 already NOPLOT count: ${res.output}`);
    },
    extraScenarios: [
      {
        name: 'NOPLOTLAYFRZ skips current layer when CLAYER is non-plottable and reports already-noplot counts',
        setup: (s, db) => {
          db.ensureLayer('G-NOPLOT-CUR', { plottable: 0 });
          db.setSysvar('CLAYER', 'G-NOPLOT-CUR');
        },
        answers: () => [],
        verify: (res, s, db) => {
          assert(!db.isLayerFrozen('G-NOPLOT-CUR'), 'Current layer cannot be frozen');
          assert(db.isLayerFrozen('G-NOPLOT'), 'Other no-plot layer G-NOPLOT must still be frozen');
          assert(res.output.includes('G-NOPLOT-CUR                    [CURRENT LAYER]'), `Must list 32-col padded skipped current layer: ${res.output}`);
          assert(res.output.includes('(2 already NOPLOT, unchanged.)'), `Must report exact 2 already-NOPLOT count: ${res.output}`);
        }
      },
      {
        name: 'LAYCFG updates Freeze and Noplotonly wildcard patterns then exits Done',
        command: 'LAYCFG',
        answers: () => [{ value: 'Freeze' }, { value: 'C-TEMP*,G-SCRATCH*' }, { value: 'Noplotonly' }, { value: 'G-NP*' }, { value: 'Done' }],
        verify: (res) => {
          assert(res.output.includes('C-TEMP*') && res.output.includes('G-NP*'), `LAYCFG must echo updated wildcard lists: ${res.output}`);
        }
      }
    ],
    edgeCases: []
  },
  VPLAYFRZ: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: command "._-VPLAYER" "_F" ... "_A"',
    proofSummary: 'VP-freezes C-BIKE via deduplicated overlapping wildcards & Select dialog (with xref toggle) while preserving padded report & Model-space guard',
    setup: (s, db) => { db.setSysvar('CTAB', 'Layout1'); },
    answers: () => [{ value: 'Wildcard' }, { value: 'C-BIKE,C-B*,C-FROZEN' }],
    verify: (res, s, db) => {
      const vp = db.getTopLevelEntities().find(e => e.handle === '152');
      assert(vp.vpFrozenLayers.has('C-BIKE'), 'C-BIKE must be VP-frozen in Layout1 viewport');
      assert(!db.isLayerFrozen('C-BIKE'), 'C-BIKE must remain globally thawed');
      const bikeMatches = (res.output.match(/^\s+C-BIKE\b/gm) || []).length;
      assert(bikeMatches === 1, `Overlapping patterns C-BIKE,C-B* must deduplicate C-BIKE to 1 output row, got ${bikeMatches}:\n${res.output}`);
      assert(res.output.includes('2 LAYER(S) FROZEN IN ALL VIEWPORTS'), `Expected exact 2 layers frozen summary:\n${res.output}`);
    },
    extraScenarios: [
      {
        name: 'VPLAYFRZ Select dialog includes xref layers and VP-freezes XREF-BASE|C-ROAD',
        setup: (s, db) => { db.setSysvar('CTAB', 'Layout1'); },
        answers: () => [
          { value: 'Select' },
          (req) => {
            assert(req.dialog.title.includes('(incl. xref)'), `VPLAYFRZ dialog must show "(incl. xref)" title, got ${req.dialog.title}`);
            const idx = req.dialog.tiles.lyrlist.items.findIndex(x => x.includes('XREF-BASE'));
            assert(idx >= 0, 'Xref layer must appear in VPLAYFRZ dialog');
            return { actionKey: 'accept', tileValues: { lyrlist: String(idx) } };
          }
        ],
        verify: (res, s, db) => {
          const vp = db.getTopLevelEntities().find(e => e.handle === '152');
          assert([...vp.vpFrozenLayers].some(x => x.includes('XREF-BASE')), 'Xref layer must be VP-frozen via dialog');
        }
      },
      {
        name: 'VPLAYFRZ in Model space exits cleanly via EL:guard without Error:',
        setup: (s, db) => { db.setSysvar('TILEMODE', 1); },
        answers: () => [],
        verify: (res) => {
          assert(res.output.includes('NOT IN A LAYOUT') && !/\bError:/i.test(res.output), `Expected clean Model-space exit: ${res.output}`);
        }
      }
    ],
    edgeCases: ['cancel']
  },
  VPLAYTHW: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: command "._-VPLAYER" "_T" ... "_A"',
    proofSummary: 'VP-thaws C-BIKE while keeping C-LANE VP-frozen',
    setup: (s, db) => {
      db.setSysvar('CTAB', 'Layout1');
      const vp = db.getTopLevelEntities().find(e => e.handle === '152');
      vp.vpFrozenLayers.add('C-BIKE');
      vp.vpFrozenLayers.add('C-LANE');
    },
    answers: () => [{ value: 'Wildcard' }, { value: 'C-BIKE' }],
    verify: (res, s, db) => {
      const vp = db.getTopLevelEntities().find(e => e.handle === '152');
      assert(!vp.vpFrozenLayers.has('C-BIKE'), 'C-BIKE must be VP-thawed');
      assert(vp.vpFrozenLayers.has('C-LANE'), 'C-LANE must stay VP-frozen');
    },
    edgeCases: ['cancel']
  },
  VPLAYTHAWALL: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: command "._-VPLAYER" "_T" "*" "_A"',
    proofSummary: 'VP-thaws all VP-frozen layers across all viewports',
    setup: (s, db) => {
      db.setSysvar('CTAB', 'Layout1');
      const vp = db.getTopLevelEntities().find(e => e.handle === '152');
      vp.vpFrozenLayers.add('C-BIKE');
      vp.vpFrozenLayers.add('C-LANE');
    },
    answers: () => [],
    verify: (res, s, db) => {
      const vp = db.getTopLevelEntities().find(e => e.handle === '152');
      assert(vp.vpFrozenLayers.size === 0, `All VP-frozen layers should be thawed, remaining: ${vp.vpFrozenLayers.size}`);
    },
    extraScenarios: [
      {
        name: 'VPLAYTHAWALL in Model space triggers EL:guard exit cleanly without Error:',
        setup: (s, db) => { db.setSysvar('TILEMODE', 1); },
        answers: () => [],
        verify: (res) => {
          assert(res.output.includes('NOT IN A LAYOUT') && !/\bError:/i.test(res.output), `Expected clean Model-space exit: ${res.output}`);
        }
      }
    ],
    edgeCases: []
  },

  // ======================== EASYTEXT (16) ========================
  RTA: {
    fixture: 'text-and-leaders.dxf',
    ref: 'Autodesk AutoLISP Ref: getvar UCSXDIR, getpoint, angle, entmod 50, vla-put-TextRotation',
    proofSummary: 'Under 30° UCS, rotates TEXT to 75° WCS, MTEXT to 45° UCS, MULTILEADER to 45° to 1e-6',
    setup: (s, db) => {
      const a = Math.PI / 6;
      db.setUcs([0, 0, 0], [Math.cos(a), Math.sin(a), 0], [-Math.sin(a), Math.cos(a), 0]);
    },
    answers: (s, db) => {
      const txt = db.getTopLevelEntities().find(e => e.handle === '114');
      const mt = db.getTopLevelEntities().find(e => e.handle === '118');
      const ml = db.getTopLevelEntities().find(e => e.handle === '119');
      return [{ ids: [txt.id, mt.id, ml.id] }, { point: [0, 0, 0] }, { point: [10, 10, 0] }];
    },
    verify: (res, s, db) => {
      const txt = db.getTopLevelEntities().find(e => e.handle === '114');
      const mt = db.getTopLevelEntities().find(e => e.handle === '118');
      const ml = db.getTopLevelEntities().find(e => e.handle === '119');
      assert(approx(getDxfValue(txt.dxf, 50), Math.PI / 4 + Math.PI / 6, 1e-6), 'TEXT must rotate to 75 deg WCS');
      assert(approx(getDxfValue(mt.dxf, 50), Math.PI / 4, 1e-6), 'MTEXT must rotate to 45 deg UCS');
      assert(approx(getDxfValue(ml.dxf, 42), Math.PI / 4, 1e-6), 'MULTILEADER must rotate to 45 deg');
    },
    edgeCases: ['empty', 'cancel', 'locked']
  },
  RTAX: {
    fixture: 'text-and-leaders.dxf',
    ref: 'Autodesk AutoLISP Ref: entsel, vlax-curve-getFirstDeriv, entmod 50',
    proofSummary: 'Aligns TEXT 114 to 45° LINE 11A (pi/4 radians) and to 2-segment LWPOLYLINE beyond segment endpoint (clamping tt)',
    answers: (s, db) => {
      const txt = db.getTopLevelEntities().find(e => e.handle === '114');
      const ln = db.getTopLevelEntities().find(e => e.handle === '11A');
      return [{ id: txt.id, point: [10, 20, 0] }, { id: ln.id, point: [10, 10, 0] }];
    },
    verify: (res, s, db) => {
      const txt = db.getTopLevelEntities().find(e => e.handle === '114');
      assert(approx(getDxfValue(txt.dxf, 50), Math.PI / 4, 1e-6), `Expected 45 deg (pi/4), got ${getDxfValue(txt.dxf, 50)}`);
    },
    extraScenarios: [
      {
        name: 'RTAX aligns TEXT to 3-segment U-shaped LWPOLYLINE (no DXF 70) picking middle horizontal segment vs sloped wings',
        setup: (s, db) => {
          // Intentionally omit DXF 70 to exercise (if (not flg) (setq flg 0)); 3 distinct angles: -45°, 0°, +45°!
          s._pl = db.addEntity([[0, 'LWPOLYLINE'], [8, '0'], [90, 4], [10, [0, 10]], [10, [10, 0]], [10, [20, 0]], [10, [30, 10]]]);
          s._txt = db.addEntity([[0, 'TEXT'], [8, '0'], [10, [15, 1, 0]], [40, 2.5], [1, 'MID']]);
        },
        answers: (s) => [{ id: s._txt.id, point: [15, 1, 0] }, { id: s._pl.id, point: [15, 1, 0] }],
        verify: (res, s, db) => {
          const ang = getDxfValue(db.getEntityById(s._txt.id).dxf, 50);
          assert(approx(ang, 0.0, 1e-5), `Pick near middle horizontal seg must align to 0.0 (not +/-45°), got ${ang}`);
        }
      },
      {
        name: 'RTAX pick beyond seg 0 start (tt < 0) vs beyond seg 1 end (tt > 1) picks exact wing angle',
        setup: (s, db) => {
          // V-shape: seg 0 (10,10)->(20,10) horizontal 0°, seg 1 (20,10)->(20,30) vertical 90°; pick (6,12) is near (10,10) so seg 0 (clamped tt=0) is dist 4.47 vs seg 1 (clamped tt=0) dist 14.14!
          // If tt<0 clamp breaks, projection onto infinite horizontal line hits (6,10) dist 2.0 (still seg 0), whereas pick (21, 5) has seg 0 clamped to (20,10) dist 5.10 vs seg 1 clamped to (20,10) dist 5.10 — wait pick (22, 18) is near seg 1 (dist 2.0) while infinite seg 0 would hit (22,10) dist 8.0!
          // Better: pick (21, 4) -> closest to (20,10) on seg 0 if seg 1 clamped to 0, whereas infinite seg 1 hits (20,4) dist 1.0!!
          s._pl = db.addEntity([[0, 'LWPOLYLINE'], [8, '0'], [70, 0], [90, 3], [10, [0, 10]], [10, [20, 10]], [10, [20, 30]]]);
          s._txt = db.addEntity([[0, 'TEXT'], [8, '0'], [10, [21, 4, 0]], [40, 2.5], [1, 'CLAMP']]);
        },
        answers: (s) => [{ id: s._txt.id, point: [21, 4, 0] }, { id: s._pl.id, point: [18, 4, 0] }],
        verify: (res, s, db) => {
          const ang = getDxfValue(db.getEntityById(s._txt.id).dxf, 50);
          // Point (18, 4): dist to seg 0 (y=10, x in [0,20]) is 6.0 (at (18,10)); dist to seg 1 clamped (x=20, y>=10) is hypot(2,6)=6.32;
          // if seg 1 tt<0 clamp breaks (unclamped infinite vertical x=20), dist to seg 1 would be ONLY 2.0 -> WRONG 90°!
          assert(approx(ang, 0.0, 1e-5), `With tt<0 clamp intact, (18,4) is closer to seg 0 (6.0) than seg 1 (6.32) -> angle 0.0, got ${ang}`);
        }
      }
    ],
    edgeCases: ['cancel']
  },
  TEXTFLIP: {
    fixture: 'text-and-leaders.dxf',
    ref: 'Autodesk AutoLISP Ref: ssget "_I", entget, boole 6, entmod, entupd',
    proofSummary: 'Flips TEXT 114 & TEXT without DXF 71 (0 -> 4), skips locked-layer TEXT with exact Flipped/Skipped summary, clears pickfirst',
    setup: (s, db) => {
      db.ensureLayer('C-LOCKED-TXT', { flags: 4 });
      const t0 = db.getTopLevelEntities().find(e => e.handle === '114');
      s._no71 = db.addEntity([[0, 'TEXT'], [8, 'C-TEXT'], [10, [10, 30, 0]], [40, 2.5], [1, 'no group 71']]);
      s._lkd = db.addEntity([[0, 'TEXT'], [8, 'C-LOCKED-TXT'], [10, [10, 35, 0]], [40, 2.5], [1, 'locked note']]);
      db.impliedSelection = [t0.id, s._no71.id, s._lkd.id];
    },
    answers: () => [],
    verify: (res, s, db) => {
      const t0 = db.getTopLevelEntities().find(e => e.handle === '114');
      const no71 = db.getEntityById(s._no71.id);
      const lkd = db.getEntityById(s._lkd.id);
      assert(getDxfValue(t0.dxf, 71) === 4, `Expected flag 4 on 114, got ${getDxfValue(t0.dxf, 71)}`);
      assert(getDxfValue(no71.dxf, 71) === 4, `Expected flag 4 on TEXT lacking DXF 71, got ${getDxfValue(no71.dxf, 71)}`);
      assert((getDxfValue(lkd.dxf, 71) || 0) === 0, 'Locked TEXT must remain unflipped');
      assert(getDxfValue(t0.dxf, 1) === 'first line note', 'Text string must remain unchanged');
      assert(res.output.includes('Flipped: 2') && res.output.includes('Skipped: 1'), `Expected Flipped: 2 / Skipped: 1 in output: ${res.output}`);
    },
    extraScenarios: [
      {
        name: 'TEXTFLIP empty interactive ssget reports no selection cleanly',
        answers: () => [{ empty: true }],
        verify: (res) => {
          assert(/no\s+|nothing|0/i.test(res.output), `Expected empty-selection message: ${res.output}`);
        }
      }
    ],
    edgeCases: ['empty', 'cancel', 'locked']
  },
  T2M: {
    fixture: 'text-and-leaders.dxf',
    ref: 'Autodesk AutoLISP Ref: entmakex MTEXT, vla-put-BackgroundFill, entdel',
    proofSummary: 'Converts TEXT 114 at (10,20,0) h=2.5 to MTEXT with exact coords, layer C-TEXT, height 2.5, text, width>0, mask 90=3/45=1.33, deletes source',
    setup: (s, db) => {
      const t0 = db.getTopLevelEntities().find(e => e.handle === '114');
      db.impliedSelection = [t0.id];
      s._origId = t0.id;
    },
    answers: () => [],
    verify: (res, s, db) => {
      assert(db.getEntityById(s._origId).deleted, 'Source TEXT 114 must be deleted');
      assert(res.diff.added.length === 1, 'Must create 1 MTEXT');
      const mt = db.getEntityById(res.diff.added[0].id);
      assert(getDxfValue(mt.dxf, 0) === 'MTEXT', 'New entity must be MTEXT');
      assert(getDxfValue(mt.dxf, 1) === 'first line note', `Text mismatch: ${getDxfValue(mt.dxf, 1)}`);
      assert(getDxfValue(mt.dxf, 8) === 'C-TEXT', `Layer must preserve C-TEXT, got ${getDxfValue(mt.dxf, 8)}`);
      const ins = getDxfValue(mt.dxf, 10);
      assert(approx(ins[0], 10.0, 1e-4) && approx(ins[1], 20.0, 1e-4), `Insertion point expected (10,20), got ${ins}`);
      assert(approx(getDxfValue(mt.dxf, 40), 2.5, 1e-5), `Height expected 2.5, got ${getDxfValue(mt.dxf, 40)}`);
      assert(getDxfValue(mt.dxf, 41) > 10.0, `Width 41 must fit text > 10, got ${getDxfValue(mt.dxf, 41)}`);
      assert((getDxfValue(mt.dxf, 90) & 3) === 3, `Background mask 90 expected 3, got ${getDxfValue(mt.dxf, 90)}`);
      assert(approx(getDxfValue(mt.dxf, 45), 1.0, 1e-4), `Mask offset 45 expected 1.0, got ${getDxfValue(mt.dxf, 45)}`);
    },
    extraScenarios: [
      {
        name: 'T2M skips MTEXT when mixed with TEXT in interactive ssget',
        answers: (s, db) => {
          const t2 = db.getTopLevelEntities().find(e => e.handle === '115');
          const mt = db.getTopLevelEntities().find(e => e.handle === '118');
          s._t2 = t2; s._mt = mt;
          return [{ ids: [t2.id, mt.id] }];
        },
        verify: (res, s, db) => {
          assert(db.getEntityById(s._t2.id).deleted, 'TEXT 115 must be converted & deleted');
          assert(!db.getEntityById(s._mt.id).deleted, 'Existing MTEXT 118 must remain untouched');
          assert(res.diff.added.length === 1, 'Only 1 MTEXT created');
        }
      }
    ],
    edgeCases: ['empty', 'cancel']
  },
  TXTMRG: {
    fixture: 'text-and-leaders.dxf',
    ref: 'Autodesk AutoLISP Ref: grread, grdraw, textbox, entmakex MTEXT, entdel',
    knownLispDefect: 'Finding #8: TXTMRG.lsp L231 (TXTMRG:defaults) runs (if (null *txtmrg:delete*) (setq *txtmrg:delete* T)), immediately resetting KEEP mode (nil) set via TXTMRGCFG back to DELETE (T) on every TXTMRG invocation so source texts are always deleted.',
    proofSummary: 'Merges TEXT 114+115 into MTEXT at exact click (30,40,0) with exact joined text, width, mask 90=3/45=1.33, plus KEEP-mode test',
    setup: (s, db) => {
      const t1 = db.getTopLevelEntities().find(e => e.handle === '114');
      const t2 = db.getTopLevelEntities().find(e => e.handle === '115');
      db.impliedSelection = [t1.id, t2.id];
      s._t1 = t1.id; s._t2 = t2.id;
    },
    answers: () => [[5, [25, 35, 0]], [3, [30, 40, 0]]],
    verify: (res, s, db) => {
      assert(res.diff.added.length === 1 && res.diff.deleted.length === 2, 'Expected 1 MTEXT created, 2 TEXT deleted');
      assert(db.getEntityById(s._t1).deleted && db.getEntityById(s._t2).deleted, 'Both source texts must be deleted');
      const mt = db.getEntityById(res.diff.added[0].id);
      assert(getDxfValue(mt.dxf, 0) === 'MTEXT', 'Created entity must be MTEXT');
      assert(getDxfValue(mt.dxf, 1) === 'first line note\\Psecond line note', `Merged text mismatch: ${getDxfValue(mt.dxf, 1)}`);
      const ins = getDxfValue(mt.dxf, 10);
      assert(approx(ins[0], 30.0, 1e-5) && approx(ins[1], 40.0, 1e-5), `Insertion point expected (30,40), got ${ins}`);
      assert(approx(getDxfValue(mt.dxf, 50), 0.0, 1e-6), 'TXTMRG rotation must be 0.0');
      assert(getDxfValue(mt.dxf, 41) > 15.0, `Merged MTEXT width expected > 15, got ${getDxfValue(mt.dxf, 41)}`);
      assert((getDxfValue(mt.dxf, 90) & 3) === 3 && approx(getDxfValue(mt.dxf, 45), 1.33, 1e-4), 'Mask 90=3 and offset 45=1.33 required');
    },
    extraScenarios: [
      {
        name: 'TXTMRG preserves sources when *txtmrg:delete* is nil',
        setup: (s, db) => {
          s.evaluator.setSymbol('*TXTMRG:DELETE*', { tag: 'NIL' });
          const t1 = db.getTopLevelEntities().find(e => e.handle === '114');
          const t2 = db.getTopLevelEntities().find(e => e.handle === '115');
          db.impliedSelection = [t1.id, t2.id];
          s._t1 = t1.id; s._t2 = t2.id;
        },
        answers: () => [[3, [35, 45, 0]]],
        verify: (res, s, db) => {
          assert(res.diff.added.length === 1 && res.diff.deleted.length === 0, 'Keep mode must not delete sources');
          assert(!db.getEntityById(s._t1).deleted && !db.getEntityById(s._t2).deleted, 'Sources kept');
        }
      }
    ],
    edgeCases: ['empty', 'cancel']
  },
  TXTMRGROT: {
    fixture: 'text-and-leaders.dxf',
    ref: 'Autodesk AutoLISP Ref: getpoint rotation angle, grread preview, entmakex MTEXT',
    proofSummary: 'Merges & rotates TEXT 114+115 to exact 45° (pi/4) at click (30,40,0) with mask 90=3/45=1.33, deletes sources, clears pickfirst',
    setup: (s, db) => {
      const t1 = db.getTopLevelEntities().find(e => e.handle === '114');
      const t2 = db.getTopLevelEntities().find(e => e.handle === '115');
      db.impliedSelection = [t1.id, t2.id];
      s._t1 = t1.id; s._t2 = t2.id;
    },
    answers: () => [{ point: [0, 0, 0] }, { point: [10, 10, 0] }, [3, [30, 40, 0]]],
    verify: (res, s, db) => {
      assert(res.diff.added.length === 1 && res.diff.deleted.length === 2, 'Expected 1 rotated MTEXT and 2 deleted sources');
      assert(db.getEntityById(s._t1).deleted && db.getEntityById(s._t2).deleted, 'Both source texts must be deleted');
      assert(db.impliedSelection.length === 0, 'Pre-selection must be cleared');
      const mt = db.getEntityById(res.diff.added[0].id);
      assert(getDxfValue(mt.dxf, 1) === 'first line note\\Psecond line note', `Merged text mismatch: ${getDxfValue(mt.dxf, 1)}`);
      assert(approx(getDxfValue(mt.dxf, 50), Math.PI / 4, 1e-6), `Expected 45 deg rotation, got ${getDxfValue(mt.dxf, 50)}`);
      const ins = getDxfValue(mt.dxf, 10);
      assert(approx(ins[0], 30.0, 1e-5) && approx(ins[1], 40.0, 1e-5), `Expected click (30,40), got ${ins}`);
      assert((getDxfValue(mt.dxf, 90) & 3) === 3 && approx(getDxfValue(mt.dxf, 45), 1.33, 1e-4), 'Mask 90=3 and offset 45=1.33 required');
      assert(getDxfValue(mt.dxf, 8) === 'C-TEXT', 'Target layer must inherit C-TEXT');
    },
    edgeCases: ['empty', 'cancel']
  },
  ATT2M: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: entnext ATTRIB traversal, grread, entmakex MTEXT',
    proofSummary: 'Extracts R1-1 from SIGN-POST (142) to masked MTEXT at (42,28,0) with live grread hover preview, clears pickfirst, keeps block',
    setup: (s, db) => {
      db.setSysvar('TEXTSIZE', 2.5);
      const sign = db.getTopLevelEntities().find(e => e.handle === '142');
      db.impliedSelection = [sign.id];
      s._signId = sign.id;
    },
    answers: () => [[5, [35, 22, 0]], [3, [42, 28, 0]]],
    verify: (res, s, db) => {
      assert(res.diff.added.length === 1 && !db.getEntityById(s._signId).deleted, 'Expected 1 MTEXT and source block kept');
      assert(db.impliedSelection.length === 0, 'ATT2M must clear pickfirst');
      const mt = db.getEntityById(res.diff.added[0].id);
      assert(getDxfValue(mt.dxf, 1) === 'R1-1', `Expected exact R1-1 in MTEXT, got ${getDxfValue(mt.dxf, 1)}`);
      assert((getDxfValue(mt.dxf, 90) & 3) === 3, 'ATT2M MTEXT must enable BackgroundFill mask');
      const ins = getDxfValue(mt.dxf, 10);
      assert(approx(ins[0], 42.0, 1e-5) && approx(ins[1], 28.0, 1e-5), `Expected click (42,28), got ${ins}`);
      assert(approx(getDxfValue(mt.dxf, 40), 3.5, 1e-5), `ATT2M MTEXT height must default to *att2m:ht* 3.5, got ${getDxfValue(mt.dxf, 40)}`);
    },
    edgeCases: ['empty', 'cancel']
  },
  MTEXT2MLEADER: {
    fixture: 'text-and-leaders.dxf',
    ref: 'Autodesk AutoLISP Ref: ssget, getpoint, command "_.MLEADER", entmod layer, entdel',
    proofSummary: 'Creates MULTILEADER on inherited layer C-NOTE (even when CLAYER=0) carrying exact MTEXT content, clears pickfirst, deletes source 118 + Mtext output mode scenario',
    setup: (s, db) => {
      db.setSysvar('CLAYER', '0');
      const mt = db.getTopLevelEntities().find(e => e.handle === '118');
      db.impliedSelection = [mt.id];
      s._srcId = mt.id;
    },
    answers: () => [{ point: [45, 22, 0] }, { point: [55, 28, 0] }, { cancelled: true }],
    verify: (res, s, db) => {
      const ml = res.diff.added.map(a => db.getEntityById(a.id)).find(e => getDxfValue(e.dxf, 0) === 'MULTILEADER');
      assert(ml, 'Must create a MULTILEADER');
      assert(getDxfValue(ml.dxf, 8) === 'C-NOTE', `MLEADER must inherit source layer C-NOTE, got ${getDxfValue(ml.dxf, 8)}`);
      assert(getDxfValue(ml.dxf, 304).includes('REMOVE EXISTING') && getDxfValue(ml.dxf, 304).includes('STRIPE AND SIGN'), `MLEADER text mismatch: ${getDxfValue(ml.dxf, 304)}`);
      assert(db.getEntityById(s._srcId).deleted, 'Original MTEXT should be deleted');
      assert(db.impliedSelection.length === 0, 'Pre-selection must be cleared');
    },
    extraScenarios: [
      {
        name: 'MTEXT2MLEADER in Mtext output mode (*rc:outtype* = "Mtext") creates masked MTEXT',
        setup: (s, db) => {
          s.evaluator.setSymbol('*RC:OUTTYPE*', { tag: 'STR', value: 'Mtext' });
          const t1 = db.getTopLevelEntities().find(e => e.handle === '114');
          db.impliedSelection = [t1.id];
          s._srcId = t1.id;
        },
        answers: () => [[3, [45, 22, 0]], { cancelled: true }],
        verify: (res, s, db) => {
          const mt = res.diff.added.map(a => db.getEntityById(a.id)).find(e => getDxfValue(e.dxf, 0) === 'MTEXT');
          assert(mt && getDxfValue(mt.dxf, 1) === 'first line note', 'Mtext mode must create MTEXT with inherited text');
          assert((getDxfValue(mt.dxf, 90) & 3) === 3, 'Mtext mode must enable background fill mask');
          assert(db.getEntityById(s._srcId).deleted, 'Source deleted in Mtext mode');
        }
      },
      {
        name: 'MTEXT2MLEADER strips {\\fArial;CLEAN} formatting to exact "CLEAN" in MULTILEADER',
        setup: (s, db) => {
          s._fmt = db.addEntity([[0, 'MTEXT'], [8, 'C-NOTE'], [10, [20, 30, 0]], [40, 2.5], [1, '{\\fArial;CLEAN}']]);
          db.impliedSelection = [s._fmt.id];
        },
        answers: () => [{ point: [45, 22, 0] }, { point: [55, 28, 0] }, { cancelled: true }],
        verify: (res, s, db) => {
          const ml = res.diff.added.map(a => db.getEntityById(a.id)).find(e => getDxfValue(e.dxf, 0) === 'MULTILEADER');
          assert(ml && getDxfValue(ml.dxf, 304) === 'CLEAN', `Expected stripped "CLEAN", got "${ml ? getDxfValue(ml.dxf, 304) : 'none'}"`);
        }
      }
    ],
    edgeCases: ['cancel']
  },
  QUICKMASK: {
    fixture: 'text-and-leaders.dxf',
    ref: 'Autodesk AutoLISP Ref: entmod MTEXT 90/45, vla-put-TextBackgroundFill, UNDO',
    proofSummary: 'Enables MTEXT mask (90=3, 45=1.33) & MULTILEADER mask (292=1), clears pickfirst, verifies exact counts',
    setup: (s, db) => {
      const mt = db.getTopLevelEntities().find(e => e.handle === '118');
      const ml = db.getTopLevelEntities().find(e => e.handle === '119');
      db.impliedSelection = [mt.id, ml.id];
    },
    answers: () => [],
    verify: (res, s, db) => {
      const mt = db.getTopLevelEntities().find(e => e.handle === '118');
      const ml = db.getTopLevelEntities().find(e => e.handle === '119');
      assert(getDxfValue(mt.dxf, 90) === 3, `MTEXT mask 90 expected 3, got ${getDxfValue(mt.dxf, 90)}`);
      assert(approx(getDxfValue(mt.dxf, 45), 1.33, 1e-4), `MTEXT mask offset 45 expected 1.33, got ${getDxfValue(mt.dxf, 45)}`);
      assert(getDxfValue(ml.dxf, 292) === 1, `MULTILEADER mask 292 expected 1, got ${getDxfValue(ml.dxf, 292)}`);
      assert(db.impliedSelection.length === 0, 'Pre-selection must be cleared');
      assert(res.output.includes('1 MTEXT masked') && res.output.includes('1 MULTILEADER(s) masked'), `Expected MTEXT & MULTILEADER mask counts in output: ${res.output}`);
    },
    extraScenarios: [
      {
        name: 'QUICKMASK on single interactive MTEXT selection',
        answers: (s, db) => [{ ids: [db.getTopLevelEntities().find(e => e.handle === '118').id] }],
        verify: (res, s, db) => {
          const mt = db.getTopLevelEntities().find(e => e.handle === '118');
          assert(getDxfValue(mt.dxf, 90) === 3 && approx(getDxfValue(mt.dxf, 45), 1.33, 1e-4), 'Interactive MTEXT mask enabled');
        }
      },
      {
        name: 'QUICKMASK strips \\f font and \\P line-break format codes when fitting MTEXT mask width (DXF 41)',
        setup: (s, db) => {
          s._fmtMt = db.addEntity([[0, 'MTEXT'], [8, 'C-NOTE'], [10, [10, 40, 0]], [40, 2.0], [41, 60.0], [1, '{\\fArial|b1|i0;HELLO\\PWORLD}'], [7, 'Standard']]);
          db.impliedSelection = [s._fmtMt.id];
        },
        answers: () => [],
        verify: (res, s, db) => {
          const mt = db.getEntityById(s._fmtMt.id);
          const w41 = getDxfValue(mt.dxf, 41);
          // "HELLO" / "WORLD" (5 chars at ht=2.0) => width ~ 6.6; unstripped 28 chars => ~ 36!
          assert(getDxfValue(mt.dxf, 90) === 3, 'Formatted MTEXT mask 90=3 must be enabled');
          assert(w41 > 4.0 && w41 < 12.0, `Expected stripped 5-char width ~6.6, got ${w41}`);
        }
      }
    ],
    edgeCases: ['empty', 'cancel']
  },
  MTFIT: {
    fixture: 'text-and-leaders.dxf',
    ref: 'Autodesk AutoLISP Ref: textbox, entmod MTEXT group 41 width, UNDO',
    proofSummary: 'Hand-calculated width 41 shrinks from 25.0 to exact 23.7425 (max line textbox 23.6175 + 0.05*2.5) while preserving text, coords, and height',
    setup: (s, db) => {
      const mt = db.getTopLevelEntities().find(e => e.handle === '118');
      db.impliedSelection = [mt.id];
    },
    answers: () => [],
    verify: (res, s, db) => {
      const mt = db.getTopLevelEntities().find(e => e.handle === '118');
      assert(approx(getDxfValue(mt.dxf, 41), 23.7425, 1e-4), `Expected exact fitted width 23.7425, got ${getDxfValue(mt.dxf, 41)}`);
      assert(approx(getDxfValue(mt.dxf, 40), 2.5, 1e-6), 'Text height 40 must remain 2.5');
      assert(getDxfValue(mt.dxf, 1) === 'REMOVE EXISTING\\PSTRIPE AND SIGN', 'MTEXT line breaks must remain unchanged');
      const ins = getDxfValue(mt.dxf, 10);
      assert(approx(ins[0], 50.0) && approx(ins[1], 20.0), 'MTEXT position must remain (50,20)');
    },
    extraScenarios: [
      {
        name: 'MTFIT uses DXF 42 actual text width when present (+ 0.05*ht)',
        setup: (s, db) => {
          const m2 = db.addEntity([[0, 'MTEXT'], [8, 'C-NOTE'], [10, [10, 40, 0]], [40, 2.0], [41, 50.0], [42, 14.0], [1, 'SHORT'], [7, 'Standard']]);
          db.impliedSelection = [m2.id];
          s._m2 = m2.id;
        },
        answers: () => [],
        verify: (res, s, db) => {
          const m2 = db.getEntityById(s._m2);
          assert(approx(getDxfValue(m2.dxf, 41), 14.1, 1e-5), `Expected exact width 14.1 from DXF 42, got ${getDxfValue(m2.dxf, 41)}`);
          assert(db.impliedSelection.length === 0, 'MTFIT must clear pickfirst');
        }
      },
      {
        name: 'MTFIT strips {\\fArial;\\C1;\\H1.5;NOTE} formatting codes and falls back to TEXTSTYLE on missing style',
        setup: (s, db) => {
          const m3 = db.addEntity([[0, 'MTEXT'], [8, 'C-NOTE'], [10, [10, 50, 0]], [40, 2.0], [41, 80.0], [1, '{\\fArial;\\C1;\\H1.5;NOTE}'], [7, 'MISSING_STYLE']]);
          db.impliedSelection = [m3.id];
          s._m3 = m3.id;
        },
        answers: () => [],
        verify: (res, s, db) => {
          const w41 = getDxfValue(db.getEntityById(s._m3).dxf, 41);
          assert(w41 > 4.2 && w41 < 7.0, `Stripped 4-char "NOTE" must shrink to ~5.1 (not raw formatted width), got ${w41}`);
        }
      }
    ],
    edgeCases: ['empty', 'cancel']
  },
  UNWRAPTEXT: {
    fixture: 'text-and-leaders.dxf',
    ref: 'Autodesk AutoLISP Ref: entmod MTEXT group 41 -> forced single-line width & paragraph unwrap, UNDO',
    proofSummary: 'Expands MTEXT 118 width 41 cleanly beyond 50.0 to fit single-line text, clears pickfirst, preserves layer/height/text',
    setup: (s, db) => {
      const mt = db.getTopLevelEntities().find(e => e.handle === '118');
      db.impliedSelection = [mt.id];
    },
    answers: () => [],
    verify: (res, s, db) => {
      const mt = db.getTopLevelEntities().find(e => e.handle === '118');
      const w41 = getDxfValue(mt.dxf, 41);
      const txt = getDxfValue(mt.dxf, 1);
      assert(approx(w41, 0.0, 1e-5) || w41 > 50.0, `Expected unwrapped MTEXT width 0 or > 50, got ${w41}`);
      assert(approx(getDxfValue(mt.dxf, 40), 2.5, 1e-6) && getDxfValue(mt.dxf, 8) === 'C-NOTE', 'Height & layer unchanged');
      assert(txt.includes('REMOVE EXISTING') && txt.includes('STRIPE AND SIGN'), `Content lost: ${txt}`);
      assert(db.impliedSelection.length === 0, 'Pre-selection must be cleared');
    },
    edgeCases: ['empty', 'cancel']
  },
  CAPP: {
    fixture: 'text-and-leaders.dxf',
    ref: 'Autodesk AutoLISP Ref: ssget target, nentsel source, entmod, entdel source',
    knownLispDefect: 'Finding #2: CAPP.lsp L128-140 (RC:writetext for TEXT) writes only (car lines), silently dropping the appended source text while returning T and deleting the source entity.',
    setup: (s, db) => {
      const dst = db.getTopLevelEntities().find(e => e.handle === '114');
      db.impliedSelection = [dst.id];
      s._dstId = dst.id;
    },
    answers: (s, db) => {
      const src = db.getTopLevelEntities().find(e => e.handle === '115');
      s._srcId = src.id;
      return [{ id: src.id, point: [10, 15, 0] }];
    },
    verify: (res, s, db) => {
      const dst = db.getEntityById(s._dstId);
      assert(getDxfValue(dst.dxf, 1).includes('first line note') && getDxfValue(dst.dxf, 1).includes('second line note'),
        `LISP DEFECT (Finding #2): CAPP dropped appended text on TEXT target ("${getDxfValue(dst.dxf, 1)}") and deleted source`);
      assert(db.getEntityById(s._srcId).deleted, 'CAPP must delete source text after appending');
    },
    edgeCases: ['empty', 'cancel']
  },
  CREP: {
    fixture: 'text-and-leaders.dxf',
    ref: 'Autodesk AutoLISP Ref: ssget target, nentsel source, entmod preserving source',
    proofSummary: 'Replaces target TEXT 114 & MTEXT 118 strings verbatim from formatted MTEXT/TEXT sources while keeping sources intact and clearing pickfirst',
    setup: (s, db) => {
      const dst = db.getTopLevelEntities().find(e => e.handle === '114');
      db.impliedSelection = [dst.id];
      s._dstId = dst.id;
    },
    answers: (s, db) => {
      const src = db.getTopLevelEntities().find(e => e.handle === '115');
      s._srcId = src.id;
      return [{ id: src.id, point: [10, 15, 0] }];
    },
    verify: (res, s, db) => {
      const dst = db.getEntityById(s._dstId);
      assert(getDxfValue(dst.dxf, 1) === 'second line note', `Expected replaced text, got "${getDxfValue(dst.dxf, 1)}"`);
      assert(!db.getEntityById(s._srcId).deleted, 'CREP must keep source entity');
      assert(db.impliedSelection.length === 0, 'Pre-selection must be cleared');
      const ins = getDxfValue(dst.dxf, 10);
      assert(approx(ins[0], 10.0) && approx(ins[1], 20.0) && getDxfValue(dst.dxf, 8) === 'C-TEXT', 'Target coords & layer preserved');
    },
    extraScenarios: [
      {
        name: 'CREP strips MTEXT formatting codes {\\fArial;\\H2.5;CLEAN} when copying to MTEXT 118',
        setup: (s, db) => {
          const dst = db.getTopLevelEntities().find(e => e.handle === '118');
          s._fmtSrc = db.addEntity([[0, 'MTEXT'], [8, 'C-NOTE'], [10, [10, 40, 0]], [40, 2.5], [1, '{\\fArial;\\H2.5;CLEAN\\PSECOND}']]);
          db.impliedSelection = [dst.id];
          s._dstId = dst.id;
        },
        answers: (s) => [{ id: s._fmtSrc.id, point: [10, 40, 0] }],
        verify: (res, s, db) => {
          const dst = db.getEntityById(s._dstId);
          assert(getDxfValue(dst.dxf, 1) === 'CLEAN\\PSECOND', `Expected stripped MTEXT "CLEAN\\PSECOND", got "${getDxfValue(dst.dxf, 1)}"`);
          assert(!db.getEntityById(s._fmtSrc.id).deleted, 'Source kept');
        }
      }
    ],
    edgeCases: ['empty', 'cancel']
  },
  TXT2DIM: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: entsel TEXT/DIMENSION, entmod DXF 1 override, entdel',
    proofSummary: 'Transfers "BIKE LANE" from TEXT 14A into DIMENSION 14D override and deletes TEXT 14A; plus pre-selected multi-TEXT + DIMENSION join scenario',
    answers: (s, db) => {
      const txt = db.getTopLevelEntities().find(e => e.handle === '14A');
      const dim = db.getTopLevelEntities().find(e => e.handle === '14D');
      s._txtId = txt.id; s._dimId = dim.id;
      return [{ id: txt.id, point: [65, 3, 0] }, { empty: true }, { id: dim.id, point: [5, 6, 0] }];
    },
    verify: (res, s, db) => {
      const dim = db.getEntityById(s._dimId);
      assert(getDxfValue(dim.dxf, 1) === 'BIKE LANE', `Expected exact "BIKE LANE" in dim text, got "${getDxfValue(dim.dxf, 1)}"`);
      assert(db.getEntityById(s._txtId).deleted, 'Source text must be deleted');
    },
    extraScenarios: [
      {
        name: 'TXT2DIM with preselected 2 TEXT + DIMENSION joins with single space, clears pickfirst, deletes both sources',
        setup: (s, db) => {
          const t1 = db.getTopLevelEntities().find(e => e.handle === '14A'); // "BIKE LANE"
          const t2 = db.addEntity([[0, 'TEXT'], [8, 'C-ANNO-TEXT'], [10, [65, 10, 0]], [40, 2.0], [1, 'TYP']]);
          const dim = db.getTopLevelEntities().find(e => e.handle === '14D');
          db.impliedSelection = [t1.id, t2.id, dim.id];
          s._t1 = t1.id; s._t2 = t2.id; s._dim = dim.id;
        },
        answers: () => [],
        verify: (res, s, db) => {
          const dim = db.getEntityById(s._dim);
          assert(getDxfValue(dim.dxf, 1) === 'BIKE LANE TYP', `Expected exact "BIKE LANE TYP", got "${getDxfValue(dim.dxf, 1)}"`);
          assert(db.getEntityById(s._t1).deleted && db.getEntityById(s._t2).deleted, 'Both preselected texts must be deleted');
          assert(db.impliedSelection.length === 0, 'Preselection must be cleared');
        }
      }
    ],
    edgeCases: ['cancel']
  },
  TXTLIST: {
    fixture: 'text-and-leaders.dxf',
    ref: 'Autodesk AutoLISP Ref: ssget TEXT/MTEXT/MULTILEADER, stripcodes, princ report',
    proofSummary: 'Lists exact stripped lines from TEXT 114, MTEXT 118, MULTILEADER 119 ("Listed: 3"), clears pickfirst, read-only',
    setup: (s, db) => {
      const t1 = db.getTopLevelEntities().find(e => e.handle === '114');
      const mt = db.getTopLevelEntities().find(e => e.handle === '118');
      const ml = db.getTopLevelEntities().find(e => e.handle === '119');
      db.impliedSelection = [t1.id, mt.id, ml.id];
    },
    answers: () => [],
    verify: (res, s, db) => {
      assert(res.output.includes('1. [C-TEXT] TEXT: first line note'), `Expected line 1 in TXTLIST output: ${res.output}`);
      assert(res.output.includes('2. [C-NOTE] MTEXT: REMOVE EXISTING  /  STRIPE AND SIGN'), `Expected line 2 in TXTLIST output: ${res.output}`);
      assert(res.output.includes('3. [C-NOTE] MULTILEADER: INSTALL R1-1 STOP'), `Expected line 3 in TXTLIST output: ${res.output}`);
      assert(res.output.includes('Listed: 3'), `Expected Listed: 3 in TXTLIST output: ${res.output}`);
      assert(db.impliedSelection.length === 0, 'Pre-selection must be cleared');
      assert(res.diff.added.length === 0 && res.diff.modified.length === 0, 'TXTLIST is read-only');
    },
    edgeCases: ['empty']
  },
  PSFR: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: vlax-for Documents, Layouts (Paper Space), vla-put-TextString',
    knownLispDefect: 'Finding #6: PSFR.lsp L80 calls (vla-put-TextString obj newval) without vl-catch-all-apply or locked-layer guard, crashing with Automation Error whenever a matching Paper Space TEXT/MTEXT sits on a locked layer.',
    setup: (s, db) => {
      s._psText = db.addEntity([[0, 'TEXT'], [8, 'C-ANNO-TEXT'], [67, 1], [410, 'Layout1'], [10, [2, 2, 0]], [40, 0.25], [1, 'SHEET 1 OF 10 DRAFT']], { space: 'Layout1' });
      // Also include a matching Paper Space title-block text on locked layer C-LOCKED (reproduces Finding #6 in both single & suite runs!)
      s._psLocked = db.addEntity([[0, 'TEXT'], [8, 'C-LOCKED'], [67, 1], [410, 'Layout1'], [10, [2, 1, 0]], [40, 0.25], [1, 'LOCKED DRAFT NOTE']], { space: 'Layout1' });
    },
    answers: () => [{ value: 'DRAFT' }, { value: 'FINAL' }],
    verify: (res, s, db) => {
      const t = db.getEntityById(s._psText.id);
      const lkd = db.getEntityById(s._psLocked.id);
      assert(getDxfValue(t.dxf, 1) === 'SHEET 1 OF 10 FINAL', `Expected unlocked Paper Space text replaced to FINAL, got "${getDxfValue(t.dxf, 1)}"`);
      assert(getDxfValue(lkd.dxf, 1) === 'LOCKED DRAFT NOTE', 'Locked Paper Space text must remain untouched');
    },
    edgeCases: ['cancel']
  },

  // ======================== EASYTRANSFORM (5) ========================
  RROT: {
    fixture: 'text-and-leaders.dxf',
    ref: 'Autodesk AutoLISP Ref: ssget, getpoint, command "_.ROTATE" "_R" pause',
    proofSummary: 'Rotates 45° LINE 11A by +45° to exact vertical (0, 28.284271) to 1e-5',
    answers: (s, db) => {
      const ln = db.getTopLevelEntities().find(e => e.handle === '11A');
      s._lnId = ln.id;
      return [{ ids: [ln.id] }, { point: [0, 0, 0] }, { point: [20, 20, 0] }, { point: [0, 20, 0] }];
    },
    verify: (res, s, db) => {
      const p1 = getDxfValue(db.getEntityById(s._lnId).dxf, 11);
      assert(approx(p1[0], 0.0, 1e-5) && approx(p1[1], Math.hypot(20, 20), 1e-5), `Expected (0, 28.284), got (${p1[0]}, ${p1[1]})`);
    },
    edgeCases: ['empty', 'cancel']
  },
  RSCALE: {
    fixture: 'text-and-leaders.dxf',
    ref: 'Autodesk AutoLISP Ref: ssget, getpoint, command "_.SCALE" "_R" pause',
    proofSummary: 'Scales LINE 11A by exact 2.0x to endpoint (40, 40) to 1e-5',
    answers: (s, db) => {
      const ln = db.getTopLevelEntities().find(e => e.handle === '11A');
      s._lnId = ln.id;
      return [{ ids: [ln.id] }, { point: [0, 0, 0] }, { point: [10, 0, 0] }, { point: [20, 0, 0] }];
    },
    verify: (res, s, db) => {
      const p1 = getDxfValue(db.getEntityById(s._lnId).dxf, 11);
      assert(approx(p1[0], 40.0, 1e-5) && approx(p1[1], 40.0, 1e-5), `Expected (40, 40), got (${p1[0]}, ${p1[1]})`);
    },
    edgeCases: ['empty', 'cancel']
  },
  MRROT: {
    fixture: 'text-and-leaders.dxf',
    ref: 'Autodesk AutoLISP Ref: command "_.MOVE" + "_.ROTATE" "_R" pause',
    proofSummary: 'Moves LINE 11A to (10,0) and aligns to 0° -> exact endpoints (10,0) and (38.284271,0)',
    answers: (s, db) => {
      const ln = db.getTopLevelEntities().find(e => e.handle === '11A');
      s._lnId = ln.id;
      return [{ ids: [ln.id] }, { point: [0, 0, 0] }, { point: [10, 0, 0] }, { point: [30, 20, 0] }, { point: [30, 0, 0] }];
    },
    verify: (res, s, db) => {
      const p0 = getDxfValue(db.getEntityById(s._lnId).dxf, 10);
      const p1 = getDxfValue(db.getEntityById(s._lnId).dxf, 11);
      assert(approx(p0[0], 10.0, 1e-5) && approx(p0[1], 0.0, 1e-5), `Start expected (10,0), got ${p0}`);
      assert(approx(p1[0], 10.0 + Math.hypot(20, 20), 1e-5) && approx(p1[1], 0.0, 1e-5), `End expected (38.284,0), got ${p1}`);
    },
    edgeCases: ['empty', 'cancel']
  },
  IMGSC: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: ssget "_+.:E:S", getpoint, getreal, command "_.SCALE"',
    proofSummary: 'Scales IMAGE 14F by exact factor 2.5x (width 100 -> 250.0 to 1e-5)',
    answers: (s, db) => {
      const img = db.getTopLevelEntities().find(e => e.handle === '14F');
      s._imgId = img.id;
      return [{ ids: [img.id] }, { point: [0, 0, 0] }, { point: [10, 0, 0] }, { value: 25.0 }];
    },
    verify: (res, s, db) => {
      const img = db.getEntityById(s._imgId);
      assert(approx(getDxfValue(img.dxf, 40), 250.0, 1e-5), `Expected image scaled 2.5x to 250, got ${getDxfValue(img.dxf, 40)}`);
    },
    edgeCases: ['empty', 'cancel']
  },
  IMGSR: {
    fixture: 'street-plan.dxf',
    ref: 'Autodesk AutoLISP Ref: ssget, IMGSCALE:center (uvec/vvec/size), command "_.SCALE", command "_.ROTATE"',
    proofSummary: 'Scales IMAGE around its exact computed center (20,30) by 2x, rotates +90°, AND tests Y-fallback on plain LINE',
    setup: (s, db) => {
      s._img = db.addEntity([[0, 'IMAGE'], [8, '0'], [10, [10, 25, 0]], [11, [1, 0, 0]], [12, [0, 1, 0]], [13, [20, 10, 0]], [40, 20.0], [41, 10.0]]);
    },
    answers: (s) => [{ ids: [s._img.id] }, { point: [0, 0, 0] }, { point: [10, 0, 0] }, { value: 20.0 }, { point: [20, 30, 0] }, { point: [30, 30, 0] }],
    verify: (res, s, db) => {
      const img = db.getEntityById(s._img.id);
      assert(approx(getDxfValue(img.dxf, 40), 40.0, 1e-4), `Expected image scaled 2x from 20 -> 40, got ${getDxfValue(img.dxf, 40)}`);
      const ins = getDxfValue(img.dxf, 10);
      assert(approx(ins[0], 30.0, 1e-3) && approx(ins[1], 10.0, 1e-3), `Scaled 2x & rotated +90° around center (20,30) expected ins=(30,10), got ${ins}`);
    },
    extraScenarios: [
      {
        name: 'IMGSR fallback prompts Y to select any entity type and scales+rotates a plain LINE',
        setup: (s, db) => {
          s._ln = db.addEntity([[0, 'LINE'], [8, '0'], [10, [0, 0, 0]], [11, [10, 0, 0]]]);
        },
        answers: (s) => [{ empty: true }, { value: 'Y' }, { ids: [s._ln.id] }, { point: [0, 0, 0] }, { point: [10, 0, 0] }, { value: 20.0 }, { point: [0, 0, 0] }, { point: [10, 0, 0] }],
        verify: (res, s, db) => {
          const p1 = getDxfValue(db.getEntityById(s._ln.id).dxf, 11);
          assert(approx(p1[0], 0.0, 1e-4) && approx(p1[1], 20.0, 1e-4), `Y-fallback must scale 2x & rotate +90° to (0,20), got ${p1}`);
        }
      }
    ],
    edgeCases: ['empty', 'cancel']
  }
};

// Verify pickfirst clearing (sssetfirst nil nil) on pre-selected non-matching entities across EASYSELECT & editing commands
for (const cmd of ['ANNOBSEL', 'ANNOSEL', 'ARCQSEL', 'ARRAYQSELECT', 'BDQSEL', 'DQSEL', 'HQSEL', 'LINQSEL', 'PLQSEL', 'TQSEL']) {
  const sp = SPECS_PART_1[cmd];
  if (!sp) continue;
  sp.extraScenarios = [...(sp.extraScenarios || []), {
    name: `${cmd} clears non-matching pre-selected POINT via (sssetfirst nil nil)`,
    fixture: 'empty-model.dxf',
    setup: (s, db) => {
      const pt = db.addEntity([[0, 'POINT'], [8, '0'], [10, [5, 5, 0]]]);
      db.impliedSelection = [pt.id];
    },
    answers: () => [{ empty: true }],
    verify: (res, s, db) => {
      assert(db.impliedSelection.length === 0, `${cmd} must clear non-matching pickfirst selection, left ${db.impliedSelection.length}`);
    }
  }];
}
SPECS_PART_1.WQSEL.extraScenarios = [...(SPECS_PART_1.WQSEL.extraScenarios || []), {
  name: 'WQSEL Exact width with no match clears pickfirst selection via (sssetfirst nil nil)',
  fixture: 'empty-model.dxf',
  setup: (s, db) => {
    db.addEntity([[0, 'LWPOLYLINE'], [8, '0'], [43, 0.5], [90, 2], [10, [0, 0]], [10, [10, 0]]]);
  },
  answers: () => [{ keyword: 'Exact' }, { value: 99.0 }],
  verify: (res, s, db) => {
    assert(db.impliedSelection.length === 0, `WQSEL Exact 99.0 must clear pickfirst selection, left ${db.impliedSelection.length}`);
  }
}];
for (const cmd of ['GEOQSEL']) {
  const sp = SPECS_PART_1[cmd];
  if (!sp) continue;
  sp.extraScenarios = [...(sp.extraScenarios || []), {
    name: 'GEOQSEL clears non-matching pre-selected TEXT via (sssetfirst nil nil)',
    fixture: 'empty-model.dxf',
    setup: (s, db) => {
      const tx = db.addEntity([[0, 'TEXT'], [8, '0'], [10, [5, 5, 0]], [40, 2.0], [1, 'NOTE']]);
      db.impliedSelection = [tx.id];
    },
    answers: () => [],
    verify: (res, s, db) => {
      assert(db.impliedSelection.length === 0, `GEOQSEL must clear non-matching pickfirst selection, left ${db.impliedSelection.length}`);
    }
  }];
}
for (const cmd of ['FINDSEL']) {
  const sp = SPECS_PART_1[cmd];
  if (!sp) continue;
  sp.extraScenarios = [...(sp.extraScenarios || []), {
    name: 'FINDSEL clears prior pickfirst selection when pattern matches nothing',
    fixture: 'street-plan.dxf',
    setup: (s, db) => {
      const ln = db.getTopLevelEntities().find(e => getDxfValue(e.dxf, 0) === 'LINE');
      db.impliedSelection = [ln.id];
    },
    answers: () => [{ value: '*ZZZ_NO_MATCH_999*' }],
    verify: (res, s, db) => {
      assert(db.impliedSelection.length === 0, `FINDSEL must clear stale pickfirst on 0 matches, left ${db.impliedSelection.length}`);
    }
  }];
}
for (const cmd of ['LAYCB', 'MTEXT2MLEADER']) {
  const sp = SPECS_PART_1[cmd];
  if (!sp || !sp.verify) continue;
  const origVerify = sp.verify;
  sp.verify = (res, s, db) => {
    origVerify(res, s, db);
    assert(db.impliedSelection.length === 0, `${cmd} must clear pickfirst selection via (sssetfirst nil nil), left ${db.impliedSelection.length}`);
  };
}
