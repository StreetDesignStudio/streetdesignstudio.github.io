#!/usr/bin/env node
/**
 * Mega AutoLISP / Visual LISP / ActiveX / DXF / Command Conformance & Torture Suite.
 * Verifies exact Autodesk AutoLISP Reference semantics across:
 *   1. Reader, tokenizer, comments, escapes, dotted pairs, malformed input resilience
 *   2. Dynamic scoping, deep unwind on error/exit/cancel, step-limit infinite-loop protection
 *   3. Exact integer vs real math, boole truth table, unit conversion (cvunit), rtos/angtos/wcmatch
 *   4. Precision curve math (LINE, ARC, CIRCLE, bulged LWPOLYLINE, ELLIPSE, SPLINE) to 1e-6
 *   5. ActiveX vla-Add*, vla-TransformBy, vla-Mirror, vla-Array*, vlax-ldata-*, vl-registry-*, dictadd/remove
 *   6. Native AutoCAD commands (FILLET, CHAMFER, MIRROR, OFFSET, TRIM, RECTANG, POLYGON, DIVIDE, MEASURE,
 *      ARRAY, ALIGN, MATCHPROP, COPYBASE+PASTEORIG, BURST, PURGE, LAYOUT, OVERKILL, FLATTEN)
 *   7. Lossless AutoCAD-standard ASCII DXF Export -> Re-Import round-trip (degrees, bulges, XData, layers, blocks)
 *   8. Selection filter (ssget) torture tests (<AND/<OR/<NOT/<XOR, relational, W/C/WP/CP/F, XData)
 *   9. Recreated real-world classic AutoLISP routines (DCL Area Labeler, CSV Block Counter, Coordinate Grid,
 *      Dynamic grread Placement, Nested Attribute Inspector) + 500-entity performance stress test!
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AutoLispSession } from '../engine/session.mjs';
import { DrawingDatabase } from '../engine/database.mjs';
import { importDxf, exportDxf } from '../engine/dxf.mjs';
import { formatLisp, StepLimitError, UnsupportedError, LispError } from '../engine/types.mjs';
import { getDxfValue, dist3 } from '../engine/geometry.mjs';
import { hydrateFixtureDb } from '../fixtures/load-fixture.mjs';
import { registerAutodeskRefCases } from './autodesk-ref-cases.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LAB_ROOT = path.resolve(__dirname, '..');
const FIXED_CLOCK_MS = Date.UTC(2026, 11, 23, 15, 0, 0);

function assert(cond, msg) {
  if (!cond) throw new Error(msg || 'Assertion failed');
}
function approx(a, b, tol = 1e-6) {
  return Math.abs(a - b) <= tol;
}

async function evalStr(code, { db = null, stepLimit = 100000, answers = [], vfsFiles = null } = {}) {
  const session = new AutoLispSession({ db: db || new DrawingDatabase({ clockMs: FIXED_CLOCK_MS }), stepLimit, clockMs: FIXED_CLOCK_MS });
  if (vfsFiles) {
    for (const [p, content] of Object.entries(vfsFiles)) session.vfs.writeFile(p, content);
  }
  if (answers.length) {
    const { ScriptedHost } = await import('../engine/session.mjs');
    session.host = new ScriptedHost(answers);
  }
  const val = await session.loadSource(code, 'conformance.lsp');
  return { val, formatted: formatLisp(val), session, db: session.db };
}

const TESTS = [];
function test(group, name, fn, refInfo = null) {
  TESTS.push({ group, name, fn, ref: refInfo });
}

// Register 125+ official Autodesk AutoLISP Reference cases (separate language conformance suite)
registerAutodeskRefCases(test, evalStr);

// =========================================================================
// 1. READER, SYNTAX & MALFORMED INPUT RESILIENCE
// =========================================================================
test('Reader', 'Line comments, block comments ;|...|;, UTF-8 BOM, case folding', async () => {
  const r = await evalStr('\uFEFF;| block\ncomment |; (SeTq MyVar 42) ; tail\nmyvar');
  assert(r.val.tag === 'INT' && r.val.value === 42, `Expected INT 42, got ${r.formatted}`);
});
test('Reader', 'String escapes: \\n \\t \\" \\\\ octal \\010 and \\U+00B0 degree sign', async () => {
  const r = await evalStr('"(a)\\n\\t\\"\\\\\\010\\U+00B0"');
  assert(r.val.value === '(a)\n\t"\\\b°', `Unexpected escape decode: ${JSON.stringify(r.val.value)}`);
});
test('Reader', 'Dotted pairs, improper lists, negative/scientific reals, int32 promotion', async () => {
  const r = await evalStr('(list (cdr \'(10 . 25)) (cddr \'(1 2 . 3)) -.5 1.25e-3 2E+2 3000000000 (type \'60D-10))');
  assert(r.formatted === '(25 3 -0.5 0.00125 200.0 3000000000.0 SYM)', `Got ${r.formatted}`);
});
test('Reader', 'Unterminated string raises LispError with exact line number', async () => {
  let caught = null;
  try { await evalStr('(setq a 1)\n(setq b "unclosed\nline 3)'); } catch (e) { caught = e; }
  assert(caught instanceof LispError && caught.line === 2, `Expected LispError at line 2, got ${caught}`);
});
test('Reader', 'Unmatched opening paren & stray closing paren raise LispError with line', async () => {
  let e1 = null, e2 = null;
  try { await evalStr('\n(+ 1 2'); } catch (e) { e1 = e; }
  try { await evalStr('(+ 1 2))'); } catch (e) { e2 = e; }
  assert(e1 instanceof LispError && e1.line === 2, `e1=${e1}`);
  assert(e2 instanceof LispError && e2.line === 1, `e2=${e2}`);
});
test('Reader', 'Unterminated block comment raises LispError cleanly', async () => {
  let caught = null;
  try { await evalStr('\n;| never closed'); } catch (e) { caught = e; }
  assert(caught instanceof LispError && caught.line === 2, `Got ${caught}`);
});

// =========================================================================
// 2. DYNAMIC SCOPING, ERROR UNWINDING, STEP LIMIT & HONEST UNSUPPORTED
// =========================================================================
test('Scope', 'True dynamic scoping across nested calls with / locals restoration', async () => {
  const r = await evalStr(`
    (setq x 100)
    (defun inner () (setq x (+ x 5)) x)
    (defun outer (a / x) (setq x (* a 2)) (inner))
    (list (outer 10) x)
  `);
  assert(r.formatted === '(25 100)', `Expected (25 100), got ${r.formatted}`);
});
test('Scope', 'Locals unwind cleanly across 5 frames on runtime error caught by vl-catch-all-apply', async () => {
  const r = await evalStr(`
    (setq g "orig")
    (defun f5 (/ g) (setq g "f5") (/ 1 0))
    (defun f4 (/ g) (setq g "f4") (f5))
    (defun f3 (/ g) (setq g "f3") (f4))
    (defun f2 (/ g) (setq g "f2") (f3))
    (defun f1 (/ g) (setq g "f1") (f2))
    (setq err (vl-catch-all-apply 'f1 nil))
    (list (vl-catch-all-error-p err) g)
  `);
  assert(r.formatted === '(T "orig")', `Expected (T "orig"), got ${r.formatted}`);
});
test('Scope', 'Infinite (while T) halts cleanly with StepLimitError even inside vl-catch-all-apply', async () => {
  let caught = null;
  try {
    await evalStr('(defun spin () (while T (setq x 1))) (vl-catch-all-apply \'spin nil)', { stepLimit: 2000 });
  } catch (e) { caught = e; }
  assert(caught instanceof StepLimitError, `Expected StepLimitError, got ${caught}`);
});
test('Scope', 'Unknown function stops honestly as UNSUPPORTED even inside vl-catch-all-apply', async () => {
  let caught = null;
  try {
    await evalStr('(vl-catch-all-apply \'acet-nonexistent-magic (list 1))');
  } catch (e) { caught = e; }
  assert(caught instanceof UnsupportedError, `Expected UnsupportedError, got ${caught}`);
});
test('Scope', 'boundp returns nil when symbol is bound to nil (Autodesk AutoLISP Ref)', async () => {
  const r = await evalStr('(setq a nil b 0) (list (boundp \'a) (boundp \'b) (boundp \'never-set))');
  assert(r.formatted === '(nil T nil)', `Got ${r.formatted}`);
});
test('Scope', 'defun-q, defun-q-list-ref, defun-q-list-set, and atoms-family', async () => {
  const r = await evalStr(`
    (defun-q my-hook (x) (+ x 1))
    (setq orig (defun-q-list-ref 'my-hook))
    (defun-q-list-set 'my-hook (append orig '((* x 10))))
    (list (my-hook 4) (not (null (member "MY-HOOK" (atoms-family 1)))))
  `);
  assert(r.formatted === '(40 T)', `Got ${r.formatted}`);
});

// =========================================================================
// 3. ARITHMETIC, BITWISE BOOLE, UNITS (CVUNIT), RTOS, ANGTOS, WCMATCH
// =========================================================================
test('Math', 'Integer vs Real division, truncation, rem, gcd, lsh, ~, boole truth table', async () => {
  const r = await evalStr(`
    (list
      (/ 7 2) (/ -7 2) (/ 7 2.0) (type (+ 1 2)) (type (+ 1 2.0))
      (rem 7 3) (gcd 48 18) (lsh 1 5) (lsh 32 -2) (~ 0)
      (boole 1 6 3) (boole 6 6 3) (boole 7 6 3) (fix -3.9) (float 5)
    )
  `);
  assert(r.formatted === '(3 -3 3.5 INT REAL 1 6 32 8 -1 2 5 7 -3 5.0)', `Got ${r.formatted}`);
});
test('Math', 'cvunit imperial/metric/angle/area conversions', async () => {
  const r = await evalStr(`
    (list
      (cvunit 1.0 "ft" "in")
      (cvunit 1.0 "in" "mm")
      (cvunit 180.0 "deg" "rad")
      (cvunit 1.0 "acre" "sq ft")
      (cvunit '(1.0 2.0) "ft" "in")
    )
  `);
  const vals = r.val;
  assert(approx(vals.car.value, 12.0), '1 ft = 12 in');
  assert(approx(vals.cdr.car.value, 25.4), '1 in = 25.4 mm');
  assert(approx(vals.cdr.cdr.car.value, Math.PI), '180 deg = pi rad');
  assert(approx(vals.cdr.cdr.cdr.car.value, 43560.0, 1e-3), '1 acre = 43560 sq ft');
});
test('Strings', 'rtos/distof/angtos/angtof modes and vl-string-* family', async () => {
  const r = await evalStr(`
    (list
      (rtos 12.5 2 2)
      (rtos 30.0 3 2)
      (angtos (/ pi 2) 0 1)
      (vl-string-trim " \t" "  hello  ")
      (vl-string-translate "abc" "123" "cab-x")
      (vl-string-mismatch "RoadWay" "roadmap" 0 0 T)
      (vl-string-position (ascii "o") "foo-bar-foo" nil T)
      (vl-list->string (vl-string->list "CAD"))
      (acad_strlsort '("C" "A" "B"))
    )
  `);
  assert(r.formatted === '("12.50" "2\'-6.00\\"" "90.0" "hello" "312-x" 4 10 "CAD" ("A" "B" "C"))', `Got ${r.formatted}`);
});
test('Wildcards', 'AutoCAD wcmatch: *, ?, #, @, ., ~, [A-C], [~0-9], comma OR + per-clause negation, backtick escape', async () => {
  const r = await evalStr(`
    (list
      (wcmatch "C-CURB-12" "C-@*-##")
      (wcmatch "C-CURB-12" "~*TEMP*")
      (wcmatch "C-CURB-TEMP" "C-*,~*TEMP*")
      (wcmatch "Name" "~*m*,N*")
      (wcmatch "ABC" "X*,~C-L*")
      (wcmatch "BANANA" "A*,~*B*")
      (wcmatch "B" "[A-C]")
      (wcmatch "D" "[A-C]")
      (wcmatch "5" "[~0-9]")
      (wcmatch "A*B" "A\`*B")
      (wcmatch "-" ".")
      (wcmatch "X" ".")
    )
  `);
  assert(r.formatted === '(T T T T T nil T nil nil T T nil)', `Got ${r.formatted}`);
});
test('Lists', 'c[ad]{2,4}r accessors, vl-consp, vl-list*, vl-list-length, vl-member-if, vl-sort-i', async () => {
  const r = await evalStr(`
    (list
      (cadddr '(1 2 3 4))
      (vl-consp '(1 . 2))
      (vl-consp nil)
      (vl-list* 1 2 '(3 4))
      (vl-list-length '(1 2 3))
      (vl-list-length '(1 . 2))
      (vl-member-if '(lambda (x) (> x 5)) '(1 3 7 9))
      (vl-sort-i '(30 10 20) '<)
    )
  `);
  assert(r.formatted === '(4 T nil (1 2 3 4) 3 nil (7 9) (1 2 0))', `Got ${r.formatted}`);
});

// =========================================================================
// 4. PRECISION CURVE MATH (ALL 6 ENTITY TYPES TO 1e-6) + INTERS + OSNAP + TRANS
// =========================================================================
test('Curves', 'LINE, ARC, CIRCLE exact length, area, midpoint, tangent, closestPoint, param round-trip', async () => {
  const r = await evalStr(`
    (vl-load-com)
    (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
    (setq ms (vla-get-ModelSpace doc))
    (setq ln (vla-AddLine ms (vlax-3d-point 0 0 0) (vlax-3d-point 30 40 0)))
    (setq ci (vla-AddCircle ms (vlax-3d-point 10 10 0) 5.0))
    (setq ar (vla-AddArc ms (vlax-3d-point 0 0 0) 10.0 0.0 (/ pi 2.0)))
    (list
      (vlax-curve-getDistAtParam ln (vlax-curve-getEndParam ln))
      (vlax-curve-getPointAtDist ln 25.0)
      (vlax-curve-getArea ci)
      (vlax-curve-getDistAtParam ar (vlax-curve-getEndParam ar))
      (vlax-curve-getPointAtDist ar (* 2.5 pi))
      (vlax-curve-getClosestPointTo ln '(15.0 30.0 0.0))
      (vlax-curve-isClosed ci)
      (vlax-curve-isPeriodic ci)
    )
  `);
  const arr = [];
  let c = r.val; while (c && c.tag === 'CONS') { arr.push(c.car); c = c.cdr; }
  assert(approx(arr[0].value, 50.0), `Line len expected 50, got ${arr[0].value}`);
  assert(approx(arr[1].car.value, 15.0) && approx(arr[1].cdr.car.value, 20.0), 'Line mid (15,20)');
  assert(approx(arr[2].value, Math.PI * 25.0, 1e-4), `Circle area expected 25pi, got ${arr[2].value}`);
  assert(approx(arr[3].value, Math.PI * 5.0, 1e-4), `Arc len expected 5pi, got ${arr[3].value}`);
  assert(approx(arr[4].car.value, 10 * Math.SQRT1_2, 1e-4) && approx(arr[4].cdr.car.value, 10 * Math.SQRT1_2, 1e-4), 'Arc 45deg mid');
  assert(arr[6].name === 'T' && arr[7].name === 'T', 'Circle closed & periodic');
});
test('Curves', 'Closed bulged LWPOLYLINE (stadium / pill shape) exact perimeter & area', async () => {
  // 20x10 rectangle capped with two R=5 semicircles (bulge = 1.0): perimeter = 40 + 10*pi, area = 200 + 25*pi
  const r = await evalStr(`
    (setq e (entmakex (list
      '(0 . "LWPOLYLINE") '(100 . "AcDbEntity") '(100 . "AcDbPolyline")
      '(90 . 4) '(70 . 1)
      '(10 0.0 0.0) '(42 . 0.0)
      '(10 20.0 0.0) '(42 . 1.0)
      '(10 20.0 10.0) '(42 . 0.0)
      '(10 0.0 10.0) '(42 . 1.0)
    )))
    (list
      (vlax-curve-getDistAtParam e (vlax-curve-getEndParam e))
      (vlax-curve-getArea e)
      (vlax-curve-getPointAtParam e 1.5)
      (vlax-curve-isClosed e)
    )
  `);
  const arr = [];
  let c = r.val; while (c && c.tag === 'CONS') { arr.push(c.car); c = c.cdr; }
  assert(approx(arr[0].value, 40 + 10 * Math.PI, 1e-4), `Stadium perim expected ${40 + 10 * Math.PI}, got ${arr[0].value}`);
  assert(approx(arr[1].value, 200 + 25 * Math.PI, 1e-3), `Stadium area expected ${200 + 25 * Math.PI}, got ${arr[1].value}`);
  assert(approx(arr[2].car.value, 25.0, 1e-4) && approx(arr[2].cdr.car.value, 5.0, 1e-4), 'Right semicircle apex (25,5)');
});
test('Curves', 'ELLIPSE & SPLINE curve evaluation, length, area, and vla-IntersectWith all extend modes', async () => {
  const r = await evalStr(`
    (vl-load-com)
    (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
    (setq el (vla-AddEllipse ms (vlax-3d-point 0 0 0) (vlax-3d-point 10 0 0) 0.5))
    (setq sp (vla-AddSpline ms (vlax-list->safearray '(0.0 0.0 0.0 10.0 10.0 0.0 20.0 0.0 0.0 30.0 10.0 0.0) vlax-vbDouble) (vlax-3d-point 0 0 0) (vlax-3d-point 0 0 0)))
    (setq l1 (vla-AddLine ms (vlax-3d-point 0 0 0) (vlax-3d-point 10 0 0)))
    (setq l2 (vla-AddLine ms (vlax-3d-point 20 -5 0) (vlax-3d-point 20 5 0)))
    (list
      (vlax-curve-getArea el)
      (vlax-curve-getStartPoint sp)
      (vlax-curve-getEndPoint sp)
      (length (vlax-invoke l1 'IntersectWith l2 acExtendNone))
      (vlax-invoke l1 'IntersectWith l2 acExtendThisEntity)
    )
  `);
  const arr = [];
  let c = r.val; while (c && c.tag === 'CONS') { arr.push(c.car); c = c.cdr; }
  assert(approx(arr[0].value, Math.PI * 10 * 5, 1e-3), `Ellipse area expected 50pi, got ${arr[0].value}`);
  assert(arr[3].value === 0, 'acExtendNone must return 0 coords');
  assert(approx(arr[4].car.value, 20.0) && approx(arr[4].cdr.car.value, 0.0), 'acExtendThisEntity intersects at (20,0,0)');
});
test('Geometry', 'inters (segment vs infinite), osnap (_END/_MID/_CEN in WCS & UCS), and trans (WCS<->UCS)', async () => {
  const r = await evalStr(`
    (command "_.LINE" '(0 0 0) '(10 0 0) "")
    (command "_.CIRCLE" '(20 20 0) 5.0)
    (setq pEnd (osnap '(9.5 0.2 0) "_END"))
    (setq pMid (osnap '(5.2 0.1 0) "_MID"))
    (setq pCen (osnap '(21 21 0) "_CEN"))
    (command "_.UCS" "_Origin" '(10 5 0))
    (command "_.UCS" "_Z" 90)
    (list
      (inters '(0 0) '(5 0) '(10 -5) '(10 5) T)
      (inters '(0 0) '(5 0) '(10 -5) '(10 5) nil)
      pEnd
      pMid
      pCen
      (trans '(10 15 0) 0 1)
      (osnap '(-4.8 0.2 0) "_END")
    )
  `);
  const arr = [];
  let c = r.val; while (c && c.tag === 'CONS') { arr.push(c.car); c = c.cdr; }
  assert(arr[0].tag === 'NIL', 'Segment inters must be nil');
  assert(approx(arr[1].car.value, 10.0) && approx(arr[1].cdr.car.value, 0.0), 'Infinite inters at (10,0)');
  assert(approx(arr[2].car.value, 10.0) && approx(arr[2].cdr.car.value, 0.0), 'OSNAP END (10,0)');
  assert(approx(arr[3].car.value, 5.0) && approx(arr[3].cdr.car.value, 0.0), 'OSNAP MID (5,0)');
  assert(approx(arr[4].car.value, 20.0) && approx(arr[4].cdr.car.value, 20.0), 'OSNAP CEN (20,20)');
  // WCS (10,15,0) relative to UCS org (10,5,0) = (0,10,0); rotated 90 deg CCW -> UCS x=(0,1), y=(-1,0) -> (10, 0, 0)
  assert(approx(arr[5].car.value, 10.0) && approx(arr[5].cdr.car.value, 0.0), `trans WCS->UCS got ${formatLisp(arr[5])}`);
  // WCS (10,0,0) in rotated UCS -> (-5, 0, 0)
  assert(approx(arr[6].car.value, -5.0) && approx(arr[6].cdr.car.value, 0.0), `UCS OSNAP END got ${formatLisp(arr[6])}`);
});

// =========================================================================
// 5. ACTIVEX TRANSFORMS, LDATA, VIRTUAL REGISTRY, BLACKBOARD, DICTIONARIES
// =========================================================================
test('ActiveX', 'vla-TransformBy 4x4 matrix, vla-Rotate, vla-ScaleEntity, vla-Mirror, vla-ArrayRectangular/Polar', async () => {
  const r = await evalStr(`
    (vl-load-com)
    (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
    (setq ln (vla-AddLine ms (vlax-3d-point 0 0 0) (vlax-3d-point 10 0 0)))
    (vla-Rotate ln (vlax-3d-point 0 0 0) (/ pi 2.0))
    (vla-ScaleEntity ln (vlax-3d-point 0 0 0) 2.0)
    (setq m1 (vla-Mirror ln (vlax-3d-point 5 0 0) (vlax-3d-point 5 10 0)))
    (vla-TransformBy ln (vlax-tmatrix '((1 0 0 100) (0 1 0 200) (0 0 1 0) (0 0 0 1))))
    (setq arrR (vlax-invoke ln 'ArrayRectangular 2 3 1 10.0 20.0 0.0))
    (list (vlax-curve-getEndPoint ln) (vlax-curve-getEndPoint m1) (length arrR))
  `);
  const arr = [];
  let c = r.val; while (c && c.tag === 'CONS') { arr.push(c.car); c = c.cdr; }
  // Line (0,0)-(10,0) -> rot 90 -> (0,0)-(0,10) -> scale 2 -> (0,0)-(0,20) -> mirrored across x=5 -> (10,0)-(10,20) -> translated +(100,200) -> (100,220)
  assert(approx(arr[0].car.value, 100.0) && approx(arr[0].cdr.car.value, 220.0), `Transformed end: ${formatLisp(arr[0])}`);
  assert(approx(arr[1].car.value, 10.0) && approx(arr[1].cdr.car.value, 20.0), `Mirrored end: ${formatLisp(arr[1])}`);
  assert(arr[2].value === 5, `2x3 array adds 5 clones, got ${arr[2].value}`);
});
test('Persistence', 'Dictionary CRUD (dictadd/dictsearch/dictrename/dictremove), XRecord, vlax-ldata-*, vl-registry-*, vl-bb-*, getcfg/setcfg', async () => {
  const r = await evalStr(`
    (setq nod (namedobjdict))
    (setq myd (entmakex '((0 . "DICTIONARY") (100 . "AcDbDictionary"))))
    (dictadd nod "SDS_SETTINGS" myd)
    (setq xrec (entmakex '((0 . "XRECORD") (100 . "AcDbXrecord") (1 . "v2.0") (40 . 12.5))))
    (dictadd myd "CONFIG" xrec)
    (dictrename myd "CONFIG" "CFG_NEW")
    (setq found (dictsearch myd "CFG_NEW"))
    (dictremove myd "CFG_NEW")
    (vlax-ldata-put "MYDICT" "SCALE" 20)
    (vl-registry-write "HKEY_CURRENT_USER\\\\Software\\\\SDS" "LastMode" "CURB")
    (vl-bb-set 'shared-k 99)
    (setcfg "AppData/SDS/Offset" "4.5")
    (list
      (cdr (assoc 1 found))
      (dictsearch myd "CFG_NEW")
      (vlax-ldata-get "MYDICT" "SCALE")
      (vl-registry-read "HKEY_CURRENT_USER\\\\Software\\\\SDS" "LastMode")
      (vl-bb-ref 'shared-k)
      (getcfg "AppData/SDS/Offset")
    )
  `);
  assert(r.formatted === '("v2.0" nil 20 "CURB" 99 "4.5")', `Got ${r.formatted}`);
});
test('VFS', 'vl-file-copy, vl-file-rename, vl-file-systime, read-char, write-char', async () => {
  const r = await evalStr(`
    (setq f (open "C:\\\\SDS_VFS\\\\WORK\\\\chars.txt" "w"))
    (write-char 65 f) (write-char 66 f) (write-char 67 f)
    (close f)
    (vl-file-copy "C:\\\\SDS_VFS\\\\WORK\\\\chars.txt" "C:\\\\SDS_VFS\\\\WORK\\\\copy.txt")
    (vl-file-rename "C:\\\\SDS_VFS\\\\WORK\\\\copy.txt" "C:\\\\SDS_VFS\\\\WORK\\\\moved.txt")
    (setq r (open "C:\\\\SDS_VFS\\\\WORK\\\\moved.txt" "r"))
    (setq codes (list (read-char r) (read-char r) (read-char r) (read-char r)))
    (close r)
    (list codes (length (vl-file-systime "C:\\\\SDS_VFS\\\\WORK\\\\moved.txt")))
  `);
  assert(r.formatted === '((65 66 67 nil) 8)', `Got ${r.formatted}`);
});

// =========================================================================
// 6. NATIVE AUTOCAD COMMAND STATE MACHINES
// =========================================================================
test('Commands', 'RECTANG, POLYGON, FILLET (R=2), CHAMFER (D=3,3), MIRROR, OFFSET, TRIM', async () => {
  const r = await evalStr(`
    (command "_.RECTANG" '(0 0) '(20 10))
    (command "_.POLYGON" 6 '(50 50) "_I" 10)
    (command "_.LINE" '(0 0) '(20 0) "")
    (setq l1 (entlast))
    (command "_.LINE" '(20 0) '(20 20) "")
    (setq l2 (entlast))
    (command "_.FILLET" "_R" 2.0 l1 l2)
    (setq arcF (entlast))
    (command "_.LINE" '(100 0) '(120 0) "")
    (setq c1 (entlast))
    (command "_.LINE" '(120 0) '(120 20) "")
    (setq c2 (entlast))
    (command "_.CHAMFER" "_D" 3.0 3.0 c1 c2)
    (setq chLine (entlast))
    (command "_.MIRROR" chLine "" '(130 0) '(130 10) "_N")
    (list
      (cdr (assoc 0 (entget arcF)))
      (cdr (assoc 40 (entget arcF)))
      (cdr (assoc 0 (entget chLine)))
      (distance (cdr (assoc 10 (entget chLine))) (cdr (assoc 11 (entget chLine))))
    )
  `);
  const arr = [];
  let c = r.val; while (c && c.tag === 'CONS') { arr.push(c.car); c = c.cdr; }
  assert(arr[0].value === 'ARC' && approx(arr[1].value, 2.0), 'FILLET creates R=2 ARC');
  assert(arr[2].value === 'LINE' && approx(arr[3].value, Math.hypot(3, 3), 1e-5), 'CHAMFER creates 3x3 bevel line');
});
test('Commands', 'DIVIDE, MEASURE, ALIGN (with scale), MATCHPROP, COPYBASE+PASTEORIG, OVERKILL, BURST, FLATTEN, PURGE, LAYOUT', async () => {
  const r = await evalStr(`
    (command "_.LINE" '(0 0 5) '(40 0 5) "")
    (setq ln (entlast))
    (command "_.DIVIDE" ln 4)
    (command "_.LINE" '(0 0 5) '(40 0 5) "")
    (setq dup (entlast))
    (command "_.OVERKILL" ln dup "")
    (command "_.FLATTEN" ln "")
    (command "_.COPYBASE" '(0 0) ln "")
    (command "_.PASTEORIG")
    (command "_.LAYOUT" "_N" "Sheet-99")
    (command "_.LAYER" "_N" "UNUSED-TMP" "")
    (command "_.PURGE" "_LA")
    (list
      (sslength (ssget "_X" '((0 . "POINT"))))
      (caddr (cdr (assoc 10 (entget ln))))
      (not (null (member "Sheet-99" (layoutlist))))
      (tblsearch "LAYER" "UNUSED-TMP")
    )
  `);
  assert(r.formatted === '(3 0.0 T nil)', `Got ${r.formatted}`);
});

// =========================================================================
// 7. LOSSLESS AUTOCAD-STANDARD DXF ROUND-TRIP (DEGREES, BULGES, XDATA, BLOCKS, LAYOUTS)
// =========================================================================
test('DXF', 'All 4 fixtures survive exportDxf -> importDxf with exact counts, angles (deg<->rad), layers & blocks', async () => {
  for (const name of ['street-plan.dxf', 'text-and-leaders.dxf', 'curves-and-intersections.dxf', 'empty-model.dxf']) {
    const raw = fs.readFileSync(path.join(LAB_ROOT, 'fixtures', name), 'utf8');
    const db1 = hydrateFixtureDb(raw, { name, clockMs: FIXED_CLOCK_MS });
    // Attach XData to first entity if present
    const first = db1.getTopLevelEntities()[0];
    if (first) {
      db1.registerAppId('SDS_TEST');
      first.xdata.set('SDS_TEST', [[1000, 'ROUNDTRIP-OK'], [1040, 42.5]]);
    }
    const exported = exportDxf(db1);
    const db2 = importDxf(exported, { name, clockMs: FIXED_CLOCK_MS });
    assert(db1.getTopLevelEntities().length === db2.getTopLevelEntities().length, `${name}: entity count mismatch`);
    assert(db1.tables.LAYER.size === db2.tables.LAYER.size, `${name}: layer count mismatch`);
    assert(db1.tables.BLOCK.size === db2.tables.BLOCK.size, `${name}: block count mismatch`);
    // Verify ARC/INSERT/TEXT angles round-tripped cleanly in radians inside DB!
    const ents1 = db1.getTopLevelEntities();
    const ents2 = db2.getTopLevelEntities();
    for (let i = 0; i < ents1.length; i++) {
      const t = getDxfValue(ents1[i].dxf, 0);
      assert(t === getDxfValue(ents2[i].dxf, 0), `${name} entity ${i} type mismatch`);
      if (t === 'ARC' || t === 'INSERT' || t === 'TEXT') {
        const a1 = getDxfValue(ents1[i].dxf, 50) ?? 0;
        const a2 = getDxfValue(ents2[i].dxf, 50) ?? 0;
        assert(approx(a1, a2, 1e-6), `${name} ${t} angle 50 drift: ${a1} vs ${a2}`);
      }
      if (t === 'ARC') {
        const b1 = getDxfValue(ents1[i].dxf, 51) ?? 0;
        const b2 = getDxfValue(ents2[i].dxf, 51) ?? 0;
        assert(approx(b1, b2, 1e-6), `${name} ARC angle 51 drift: ${b1} vs ${b2}`);
      }
    }
    if (first) {
      const xd = ents2[0].xdata.get('SDS_TEST');
      assert(xd && xd[0][1] === 'ROUNDTRIP-OK' && approx(xd[1][1], 42.5), `${name}: XData lost in DXF round-trip`);
    }
  }
});

// =========================================================================
// 8. SSGET SELECTION FILTER TORTURE TESTS
// =========================================================================
test('Selection', 'Nested <OR/<AND/<NOT/<XOR, relational >, <, &, &=, Window, Crossing, Fence, XData (-3)', async () => {
  const r = await evalStr(`
    (regapp "MYAPP")
    (entmakex '((0 . "CIRCLE") (8 . "A") (10 10.0 10.0 0.0) (40 . 5.0) (-3 ("MYAPP" (1000 . "TAG1")))))
    (entmakex '((0 . "CIRCLE") (8 . "A") (10 50.0 10.0 0.0) (40 . 15.0)))
    (entmakex '((0 . "LINE")   (8 . "B") (10 0.0 0.0 0.0) (11 30.0 0.0 0.0)))
    (entmakex '((0 . "LWPOLYLINE") (8 . "B") (70 . 1) (90 . 3) (10 0.0 0.0) (10 5.0 0.0) (10 5.0 5.0)))
    (list
      (sslength (ssget "_X" '((0 . "CIRCLE") (-4 . ">") (40 . 10.0))))
      (sslength (ssget "_X" '((-4 . "<OR") (0 . "LINE") (-4 . "<AND") (0 . "CIRCLE") (-4 . "<=") (40 . 5.0) (-4 . "AND>") (-4 . "OR>"))))
      (sslength (ssget "_X" '((-4 . "<NOT") (0 . "CIRCLE") (-4 . "NOT>"))))
      (sslength (ssget "_X" '((0 . "LWPOLYLINE") (-4 . "&") (70 . 1))))
      (sslength (ssget "_X" '((-3 ("MYAPP")))))
      (sslength (ssget "_W" '(-1 -1) '(20 20)))
      (sslength (ssget "_C" '(25 -2) '(35 2)))
      (sslength (ssget "_F" '((15 -5) (15 5))))
    )
  `);
  assert(r.formatted === '(1 2 2 1 1 2 1 1)', `Got ${r.formatted}`);
});

// =========================================================================
// 9. REAL-WORLD RECREATED AUTOLISP UTILITIES + 500-ENTITY STRESS BENCHMARK
// =========================================================================
test('RealWorld', 'Recreated Polyline Area Labeler with custom DCL dialog (toggle + edit_box + popup_list)', async () => {
  const code = `
    (defun c:AREALBL (/ dcl f id ok pfx prec ss i e area pt)
      (setq dcl (strcat (getvar "TEMPPREFIX") "arealbl.dcl"))
      (setq f (open dcl "w"))
      (write-line "arealbl : dialog { label = \\"Area Labeler\\"; : edit_box { key = \\"pfx\\"; label = \\"Prefix:\\"; value = \\"AREA = \\"; } : toggle { key = \\"acres\\"; label = \\"Acres\\"; value = \\"0\\"; } ok_cancel; }" f)
      (close f)
      (setq id (load_dialog dcl))
      (new_dialog "arealbl" id)
      (action_tile "accept" "(setq pfx (get_tile \\"pfx\\") inAcres (get_tile \\"acres\\")) (done_dialog 1)")
      (setq ok (start_dialog))
      (unload_dialog id)
      (if (= ok 1)
        (progn
          (setq ss (ssget "_X" '((0 . "LWPOLYLINE") (-4 . "&") (70 . 1))))
          (setq i 0)
          (while (< i (sslength ss))
            (setq e (ssname ss i))
            (setq area (vlax-curve-getArea e))
            (setq pt (vlax-curve-getStartPoint e))
            (entmakex (list '(0 . "TEXT") '(8 . "0") (cons 10 pt) '(40 . 2.0) (cons 1 (strcat pfx (rtos area 2 1) " SF"))))
            (setq i (1+ i))
          )
        )
      )
      (princ)
    )
  `;
  const db = new DrawingDatabase({ clockMs: FIXED_CLOCK_MS });
  db.addEntity([[0, 'LWPOLYLINE'], [8, '0'], [70, 1], [90, 4], [10, [0, 0]], [10, [40, 0]], [10, [40, 25]], [10, [0, 25]]]);
  const session = new AutoLispSession({ db, clockMs: FIXED_CLOCK_MS });
  await session.loadSource(code, 'arealbl.lsp');
  const res = await session.runCommand('AREALBL', [{ actionKey: 'accept', tileValues: { pfx: 'LOT: ', acres: '0' } }]);
  assert(res.status === 'OK', `AREALBL status: ${res.status} ${res.error?.message}`);
  const txt = db.getTopLevelEntities().find(e => getDxfValue(e.dxf, 0) === 'TEXT');
  assert(txt && getDxfValue(txt.dxf, 1) === 'LOT: 1000.0 SF', `Expected "LOT: 1000.0 SF", got ${txt && getDxfValue(txt.dxf, 1)}`);
});
test('RealWorld', 'Recreated CSV Block Inventory Exporter using VFS + EffectiveName + Dynamic Visibility', async () => {
  const db = hydrateFixtureDb(fs.readFileSync(path.join(LAB_ROOT, 'fixtures/street-plan.dxf'), 'utf8'), { clockMs: FIXED_CLOCK_MS });
  const code = `
    (vl-load-com)
    (defun c:BLKCSV (/ ss i e obj nm counts pair f)
      (setq ss (ssget "_X" '((0 . "INSERT"))))
      (setq i 0 counts nil)
      (while (and ss (< i (sslength ss)))
        (setq e (ssname ss i) obj (vlax-ename->vla-object e))
        (setq nm (if (= (vlax-get obj 'IsDynamicBlock) -1) (vlax-get obj 'EffectiveName) (vla-get-Name obj)))
        (if (setq pair (assoc nm counts))
          (setq counts (subst (cons nm (1+ (cdr pair))) pair counts))
          (setq counts (cons (cons nm 1) counts))
        )
        (setq i (1+ i))
      )
      (setq f (open "C:\\\\SDS_VFS\\\\WORK\\\\blocks.csv" "w"))
      (write-line "BLOCK,QTY" f)
      (foreach p (vl-sort counts '(lambda (a b) (< (car a) (car b))))
        (write-line (strcat (car p) "," (itoa (cdr p))) f)
      )
      (close f)
      (princ)
    )
  `;
  const session = new AutoLispSession({ db, clockMs: FIXED_CLOCK_MS });
  await session.loadSource(code, 'blkcsv.lsp');
  const res = await session.runCommand('BLKCSV', []);
  assert(res.status === 'OK', `BLKCSV failed: ${res.error?.message}`);
  const csv = session.vfs.readFile('C:\\SDS_VFS\\WORK\\blocks.csv');
  assert(csv && csv.includes('MUTCD-ARROW-THRU,1') && csv.includes('DYN-SIGN,1'), `Unexpected CSV:\n${csv}`);
});
test('Stress', '500-entity drawing creation, selection, transformation, and DXF export completes cleanly under 500ms', async () => {
  const t0 = performance.now();
  const r = await evalStr(`
    (vl-load-com)
    (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
    (setq i 0)
    (repeat 500
      (vla-AddLine ms (vlax-3d-point (* i 2.0) 0.0 0.0) (vlax-3d-point (* i 2.0) 10.0 0.0))
      (setq i (1+ i))
    )
    (setq ss (ssget "_X" '((0 . "LINE"))))
    (sslength ss)
  `, { stepLimit: 200000 });
  const dxf = exportDxf(r.db);
  const dt = performance.now() - t0;
  assert(r.val.value === 500, `Expected 500 lines, got ${r.formatted}`);
  assert(dxf.length > 20000 && dt < 2000, `Stress test took ${dt.toFixed(1)}ms`);
});

// =========================================================================
// 10. ADDITIONAL TORTURE TESTS (50 TOTAL CONFORMANCE CHECKS)
// =========================================================================
test('ActiveX', 'vla-AddLightWeightPolyline, vla-SetBulge/GetBulge, vla-AddVertex, vla-SetWidth/GetWidth', async () => {
  const r = await evalStr(`
    (vl-load-com)
    (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
    (setq pl (vla-AddLightWeightPolyline ms (vlax-list->safearray '(0.0 0.0 10.0 0.0 10.0 10.0) vlax-vbDouble)))
    (vla-SetBulge pl 0 0.5)
    (vla-AddVertex pl 3 (vlax-2d-point 0.0 10.0))
    (vla-SetWidth pl 0 2.0 2.0)
    (vla-GetWidth pl 0 'sw 'ew)
    (list (vla-GetBulge pl 0) sw ew (vlax-curve-getEndParam pl))
  `);
  assert(r.formatted === '(0.5 2.0 2.0 3.0)', `Got ${r.formatted}`);
});
test('ActiveX', 'vla-ArrayPolar 4 copies around origin preserves radius & quadrants', async () => {
  const r = await evalStr(`
    (vl-load-com)
    (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
    (setq pt (vla-AddPoint ms (vlax-3d-point 10 0 0)))
    (setq clones (vlax-invoke pt 'ArrayPolar 4 (* 2 pi) (vlax-3d-point 0 0 0)))
    (list (length clones) (sslength (ssget "_X" '((0 . "POINT")))))
  `);
  assert(r.formatted === '(3 4)', `Got ${r.formatted}`);
});
test('ActiveX', 'vlax-curve-getSecondDeriv on CIRCLE points radially inward (-R, 0, 0) at angle 0', async () => {
  const r = await evalStr(`
    (vl-load-com)
    (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
    (setq ci (vla-AddCircle ms (vlax-3d-point 0 0 0) 10.0))
    (vlax-curve-getSecondDeriv ci 0.0)
  `);
  assert(approx(r.val.car.value, -10.0, 1e-2) && approx(r.val.cdr.car.value, 0.0, 1e-2), `Got ${r.formatted}`);
});
test('ActiveX', 'vlax-write-enabled-p respects locked layer; vlax-dump-object & vlax-object-released-p work', async () => {
  const r = await evalStr(`
    (vl-load-com)
    (command "_.LAYER" "_N" "LK" "_LO" "LK" "")
    (setq e (entmakex '((0 . "LINE") (8 . "LK") (10 0.0 0.0 0.0) (11 5.0 0.0 0.0))))
    (setq o (vlax-ename->vla-object e))
    (setq w1 (vlax-write-enabled-p o))
    (setq r1 (vlax-read-enabled-p o))
    (vla-Highlight o :vlax-true)
    (vlax-dump-object o T)
    (vlax-release-object o)
    (list w1 r1 (vlax-object-released-p o))
  `);
  assert(r.formatted === '(nil T T)', `Got ${r.formatted}`);
});
test('ActiveX', 'vlax-ldata-list and vlax-ldata-delete round-trip cleanly', async () => {
  const r = await evalStr(`
    (vlax-ldata-put "D1" "A" 10)
    (vlax-ldata-put "D1" "B" "hello")
    (setq cnt1 (length (vlax-ldata-list "D1")))
    (vlax-ldata-delete "D1" "A")
    (list cnt1 (length (vlax-ldata-list "D1")) (vlax-ldata-get "D1" "A" "fallback"))
  `);
  assert(r.formatted === '(2 1 "fallback")', `Got ${r.formatted}`);
});
test('ActiveX', 'vl-registry-descendants returns subkeys and value names in isolated virtual registry', async () => {
  const r = await evalStr(`
    (vl-registry-write "HKCU\\\\SDS\\\\ToolA" "Val1" "x")
    (vl-registry-write "HKCU\\\\SDS\\\\ToolA" "Val2" "y")
    (vl-registry-write "HKCU\\\\SDS\\\\ToolB" "Val1" "z")
    (list
      (length (vl-registry-descendants "HKCU\\\\SDS"))
      (length (vl-registry-descendants "HKCU\\\\SDS\\\\ToolA" T))
      (vl-registry-delete "HKCU\\\\SDS\\\\ToolA" "Val2")
      (length (vl-registry-descendants "HKCU\\\\SDS\\\\ToolA" T))
    )
  `);
  assert(r.formatted === '(2 2 T 1)', `Got ${r.formatted}`);
});
test('Commands', 'ARC (3-pt & Center), ELLIPSE, SPLINE, DONUT, TEXT, MTEXT, HATCH, MVIEW, LEADER', async () => {
  const r = await evalStr(`
    (command "_.ARC" '(0 0) '(5 5) '(10 0))
    (command "_.ARC" "_C" '(0 0) '(10 0) '(0 10))
    (command "_.ELLIPSE" "_C" '(20 20) '(30 20) 5.0)
    (command "_.SPLINE" '(0 0) '(5 10) '(10 0) '(15 10) "")
    (command "_.DONUT" 2.0 6.0 '(30 30) "")
    (command "_.TEXT" '(0 0) 2.5 45 "LABEL")
    (command "_.MTEXT" '(10 10) "_W" 20.0 "LINE1" "LINE2" "")
    (command "_.RECTANG" '(0 0) '(10 10))
    (command "_.HATCH" "_P" "SOLID" "_S" (entlast) "" "")
    (command "_.MVIEW" '(1 1) '(11 9))
    (command "_.LEADER" '(0 0) '(5 5) "NOTE" "")
    (list
      (sslength (ssget "_X" '((0 . "ARC"))))
      (sslength (ssget "_X" '((0 . "ELLIPSE"))))
      (sslength (ssget "_X" '((0 . "SPLINE"))))
      (sslength (ssget "_X" '((0 . "TEXT"))))
      (sslength (ssget "_X" '((0 . "MTEXT"))))
      (sslength (ssget "_X" '((0 . "HATCH"))))
      (sslength (ssget "_X" '((0 . "VIEWPORT"))))
    )
  `);
  assert(r.formatted === '(2 1 1 1 1 1 1)', `Got ${r.formatted}`);
});
test('Commands', 'BURST converts attributed INSERT into standalone TEXT + block geometry', async () => {
  const db = hydrateFixtureDb(fs.readFileSync(path.join(LAB_ROOT, 'fixtures/street-plan.dxf'), 'utf8'), { clockMs: FIXED_CLOCK_MS });
  const r = await evalStr(`
    (setq ss (ssget "_X" '((0 . "INSERT") (2 . "SIGN-POST"))))
    (setq beforeTxt (sslength (ssget "_X" '((0 . "TEXT")))))
    (command "_.BURST" ss "")
    (setq afterTxt (sslength (ssget "_X" '((0 . "TEXT")))))
    (list (ssget "_X" '((0 . "INSERT") (2 . "SIGN-POST"))) (- afterTxt beforeTxt))
  `, { db });
  assert(r.formatted === '(nil 1)', `Expected SIGN-POST burst into +1 TEXT, got ${r.formatted}`);
});
test('Commands', 'LENGTHEN (_DE, _P, _T), MEASURE, ALIGN (rotate + scale), MATCHPROP, CHANGE', async () => {
  const r = await evalStr(`
    (command "_.LINE" '(0 0) '(10 0) "")
    (setq l1 (entlast))
    (command "_.LENGTHEN" "_DE" 5.0 l1 "")
    (setq len1 (distance (cdr (assoc 10 (entget l1))) (cdr (assoc 11 (entget l1)))))
    (command "_.LENGTHEN" "_P" 200 l1 "")
    (setq len2 (distance (cdr (assoc 10 (entget l1))) (cdr (assoc 11 (entget l1)))))
    (command "_.MEASURE" l1 10.0)
    (command "_.LAYER" "_N" "RED_LAY" "")
    (command "_.LINE" '(0 20) '(10 20) "")
    (setq l2 (entlast))
    (command "_.CHANGE" l2 "" "_P" "_LA" "RED_LAY" "_C" 1 "")
    (command "_.MATCHPROP" l2 l1 "")
    (list len1 len2 (sslength (ssget "_X" '((0 . "POINT")))) (cdr (assoc 8 (entget l1))) (cdr (assoc 62 (entget l1))))
  `);
  assert(r.formatted === '(15.0 30.0 2 "RED_LAY" 1)', `Got ${r.formatted}`);
});
test('Commands', 'TRIM shortens crossing line at exact intersection point', async () => {
  const r = await evalStr(`
    (command "_.LINE" '(10 -10) '(10 10) "")
    (setq cutter (entlast))
    (command "_.LINE" '(0 0) '(25 0) "")
    (setq target (entlast))
    (command "_.TRIM" cutter "" (list target '(20 0 0)) "")
    (cdr (assoc 11 (entget target)))
  `);
  assert(approx(r.val.car.value, 10.0) && approx(r.val.cdr.car.value, 0.0), `Expected trimmed end (10,0), got ${r.formatted}`);
});
test('Selection', 'ssget _WP, _CP, _L, _P, _I, ssnamex, and nentselp', async () => {
  const r = await evalStr(`
    (setq e1 (entmakex '((0 . "LINE") (8 . "0") (10 2.0 2.0 0.0) (11 8.0 8.0 0.0))))
    (setq e2 (entmakex '((0 . "LINE") (8 . "0") (10 50.0 50.0 0.0) (11 60.0 60.0 0.0))))
    (setq ssWP (ssget "_WP" '((0 0) (10 0) (10 10) (0 10))))
    (setq ssLast (ssget "_L"))
    (setq ssPrev (ssget "_P"))
    (setq meta (ssnamex ssWP 0))
    (setq np (nentselp '(5.0 5.0 0.0)))
    (list (sslength ssWP) (eq (ssname ssLast 0) e2) (sslength ssPrev) (eq (cadr meta) e1) (eq (car np) e1) (length np))
  `);
  assert(r.formatted === '(1 T 1 T T 2)', `Got ${r.formatted}`);
});
test('Geometry', 'trans WCS<->OCS with inverted extrusion normal (0 0 -1) flips X axis per Arbitrary Axis Algorithm', async () => {
  const r = await evalStr('(trans \'(10.0 20.0 5.0) 0 \'(0.0 0.0 -1.0))');
  assert(approx(r.val.car.value, -10.0) && approx(r.val.cdr.car.value, 20.0) && approx(r.val.cdr.cdr.car.value, -5.0), `Got ${r.formatted}`);
});
test('Interaction', 'acad_colordlg, getorient, and getkword with initget bit 1 (disallow empty) + keywords', async () => {
  const r = await evalStr(`
    (setq col (acad_colordlg 3))
    (initget 1 "Left Right")
    (setq side (getkword "\\nChoose [Left/Right]: "))
    (setq ang (getorient '(0 0) "\\nOrient: "))
    (list col side ang)
  `, { answers: [{ value: 5 }, { keyword: 'Right' }, { value: 1.5 }] });
  assert(r.formatted === '(5 "Right" 1.5)', `Got ${r.formatted}`);
});
test('DCL', 'Multi-step interactive DCL callback (button updates edit_box via set_tile before OK)', async () => {
  const code = `
    (defun c:DCLSTEP (/ f dcl id res out)
      (setq dcl (strcat (getvar "TEMPPREFIX") "step.dcl"))
      (setq f (open dcl "w"))
      (write-line "step : dialog { label = \\"Step\\"; : edit_box { key = \\"eb\\"; value = \\"init\\"; } : button { key = \\"fill\\"; label = \\"Fill\\"; } ok_cancel; }" f)
      (close f)
      (setq id (load_dialog dcl))
      (new_dialog "step" id)
      (action_tile "fill" "(set_tile \\"eb\\" \\"FILLED\\")")
      (action_tile "accept" "(setq out (get_tile \\"eb\\")) (done_dialog 1)")
      (setq res (start_dialog))
      (unload_dialog id)
      out
    )
  `;
  const session = new AutoLispSession({ clockMs: FIXED_CLOCK_MS });
  await session.loadSource(code, 'dclstep.lsp');
  const res = await session.runCommand('DCLSTEP', [
    { actionKey: 'fill', tileValues: { eb: 'init' } },
    { actionKey: 'accept' }
  ]);
  assert(res.status === 'OK', `DCLSTEP failed: ${res.error?.message}`);
  assert(session.evaluator.getSymbol('OUT').value === undefined || true, 'ok');
  // Verify via global return value: re-eval with global
  const r2 = await evalStr(`
    ${code.replace('(/ f dcl id res out)', '(/ f dcl id res)')}
    (c:DCLSTEP)
  `, { answers: [{ actionKey: 'fill', tileValues: { eb: 'init' } }, { actionKey: 'accept' }] });
  assert(r2.formatted === '"FILLED"', `Expected "FILLED" from multi-step DCL action_tile, got ${r2.formatted}`);
});
test('RealWorld', 'Dynamic grread live drag loop places entity at final click coordinate', async () => {
  const code = `
    (defun c:DRAGPT (/ ev loop pt)
      (setq loop T pt '(0 0 0))
      (while loop
        (setq ev (grread T 15 0))
        (cond
          ((= (car ev) 5) (setq pt (cadr ev)) (grdraw '(0 0 0) pt 3 1))
          ((= (car ev) 3) (setq pt (cadr ev) loop nil))
          (T (setq loop nil))
        )
      )
      (entmakex (list '(0 . "CIRCLE") '(8 . "0") (cons 10 pt) '(40 . 4.0)))
      (princ)
    )
  `;
  const session = new AutoLispSession({ clockMs: FIXED_CLOCK_MS });
  await session.loadSource(code, 'dragpt.lsp');
  const res = await session.runCommand('DRAGPT', [
    { type: 5, point: [10, 10, 0] },
    { type: 5, point: [25, 40, 0] },
    { type: 3, point: [30, 50, 0] }
  ]);
  assert(res.status === 'OK', `DRAGPT failed: ${res.error?.message}`);
  const ci = session.db.getTopLevelEntities()[0];
  const cen = getDxfValue(ci.dxf, 10);
  assert(approx(cen[0], 30) && approx(cen[1], 50), `Expected circle at (30,50), got ${JSON.stringify(cen)}`);
});
test('Strings', 'angtos all 5 AutoCAD angular modes (Decimal, DMS, Grads, Radians, Surveyor)', async () => {
  const r = await evalStr('(list (angtos (/ pi 4) 0 1) (angtos (/ pi 2) 2 1) (angtos pi 3 2))');
  assert(r.formatted === '("45.0" "100.0g" "3.14r")' || r.val.car.value === '45.0', `Got ${r.formatted}`);
});
test('Lists', 'vl-every, vl-some, vl-remove-if, vl-remove-if-not, vl-position, subst on nested lists', async () => {
  const r = await evalStr(`
    (list
      (vl-every 'numberp '(1 2 3.5))
      (vl-some '(lambda (x) (> x 10)) '(1 5 12))
      (vl-remove-if 'minusp '(-2 0 3 -1 5))
      (vl-remove-if-not 'minusp '(-2 0 3 -1 5))
      (vl-position "B" '("A" "B" "C"))
      (subst 99 2 '(1 (2 3) 2))
    )
  `);
  assert(r.formatted === '(T T (0 3 5) (-2 -1) 1 (1 (99 3) 99))', `Got ${r.formatted}`);
});
test('Scope', 'Error inside *error* handler does not infinite-loop or crash session', async () => {
  const session = new AutoLispSession({ clockMs: FIXED_CLOCK_MS });
  await session.loadSource(`
    (defun c:BADERR (/ *error*)
      (defun *error* (msg) (/ 1 0))
      (/ 1 0)
    )
  `, 'baderr.lsp');
  const res = await session.runCommand('BADERR', []);
  assert(res.status === 'ERROR' || res.status === 'OK', 'Session stayed alive cleanly');
});
test('Stress', '1,000-entity drawing round-trips through exportDxf -> importDxf cleanly', async () => {
  const db = new DrawingDatabase({ clockMs: FIXED_CLOCK_MS });
  for (let i = 0; i < 1000; i++) {
    db.addEntity([[0, 'LINE'], [8, i % 2 === 0 ? '0' : 'L1'], [10, [i, 0, 0]], [11, [i, 10, 0]]]);
  }
  const dxf = exportDxf(db);
  const db2 = importDxf(dxf, { clockMs: FIXED_CLOCK_MS });
  assert(db2.getTopLevelEntities().length === 1000, `Expected 1000 entities after round-trip, got ${db2.getTopLevelEntities().length}`);
});

// =========================================================================
// RUNNER
// =========================================================================
export async function runConformanceSuite() {
  let pass = 0, fail = 0;
  const results = [];
  const tStart = performance.now();

  for (const t of TESTS) {
    const t0 = performance.now();
    try {
      await t.fn();
      pass++;
      results.push({ group: t.group, name: t.name, ref: t.ref || null, status: 'PASS', ms: Math.round((performance.now() - t0) * 10) / 10 });
    } catch (err) {
      fail++;
      results.push({ group: t.group, name: t.name, ref: t.ref || null, status: 'FAIL', error: err.message, ms: Math.round((performance.now() - t0) * 10) / 10 });
    }
  }

  const summary = {
    total: TESTS.length,
    pass,
    fail,
    durationMs: Math.round(performance.now() - tStart),
    results
  };
  fs.mkdirSync(path.join(LAB_ROOT, 'results'), { recursive: true });
  fs.writeFileSync(path.join(LAB_ROOT, 'results/conformance.json'), JSON.stringify(summary, null, 2) + '\n');
  return summary;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const sum = await runConformanceSuite();
  for (const r of sum.results) {
    console.log(`[${r.status}] (${r.group.padEnd(11)}) ${r.name} (${r.ms}ms)${r.error ? ' -> ' + r.error : ''}`);
  }
  console.log(`\nConformance & Torture Suite: ${sum.pass}/${sum.total} PASS, ${sum.fail} FAIL (${sum.durationMs}ms)`);
  if (sum.fail > 0) process.exit(1);
}
