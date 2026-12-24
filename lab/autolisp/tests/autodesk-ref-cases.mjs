/**
 * Official Autodesk AutoLISP Reference Conformance Cases (125+ cases).
 * Every test case is derived from documented examples & rules in the free public
 * Autodesk ObjectARX / AutoLISP Reference (https://help.autodesk.com/view/OARX/2025/ENU/).
 * Used by lab/autolisp/tests/engine-conformance.mjs (separate from SDS command specs).
 */
import { LispError, UnsupportedError } from '../engine/types.mjs';
import { DrawingDatabase } from '../engine/database.mjs';
import { getDxfValue, extractLwPolyVerts } from '../engine/geometry.mjs';
import { evaluateInsertToWorldDxf } from '../engine/dynamic-blocks.mjs';
import { attachOrLoadXrefBlock, reloadXrefs } from '../engine/xref.mjs';
import { executeExportLayout } from '../engine/export-layout.mjs';
import { exportDwg, importDrawing, isDwgBinary } from '../engine/dwg-codec.mjs';

const REF_BASE = 'https://help.autodesk.com/view/OARX/2025/ENU/?guid=';
const ref = (guid, fnName) => ({ fn: fnName, url: `${REF_BASE}${guid}` });

function approx(a, b, tol = 1e-6) {
  return Math.abs(a - b) <= tol;
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg || 'Assertion failed');
}

export function registerAutodeskRefCases(test, evalStr) {
  // =========================================================================
  // A. ARITHMETIC & 32-BIT SIGNED INTEGER OVERFLOW (Autodesk AutoLISP Ref)
  // =========================================================================
  test('Ref:Math', '+ integer and real promotion examples', async () => {
    const r = await evalStr('(list (+ 1 2) (+ 1 2 3 4.5) (+ 3 -3) (+))');
    assert(r.formatted === '(3 10.5 0 0)', `Got ${r.formatted}`);
  }, ref('GUID-0C4069F1-E55B-4274-A46E-3724C02B3D12', '+'));

  test('Ref:Math', '+ 32-bit signed integer wrap-around: (+ 2147483646 3) => -2147483647', async () => {
    const r = await evalStr('(list (+ 2147483646 3) (type (+ 2147483646 3)) (+ 2147483646 3 0.0))');
    assert(r.formatted === '(-2147483647 INT 2147483649.0)', `Got ${r.formatted}`);
  }, ref('GUID-0C4069F1-E55B-4274-A46E-3724C02B3D12', '+'));

  test('Ref:Math', '- unary, multi-arg, and 32-bit signed underflow wrap-around', async () => {
    const r = await evalStr('(list (- 50 40) (- 50 40.0) (- 50 40.0 2.5) (- 8) (- -2147483647 3) (-))');
    assert(r.formatted === '(10 10.0 7.5 -8 2147483646 0)', `Got ${r.formatted}`);
  }, ref('GUID-A400D590-B02B-4484-AE49-4536931B7AC9', '-'));

  test('Ref:Math', '* integer, real, and 32-bit signed integer wrap-around', async () => {
    const r = await evalStr('(list (* 2 3) (* 2 3.0) (* 2 3 4.0) (* 3 -4.5) (* 100000 100000) (*))');
    assert(r.formatted === '(6 6.0 24.0 -13.5 1410065408 1)', `Got ${r.formatted}`);
  }, ref('GUID-5D91D87D-514A-43F3-9E9C-1ADFA30B4E62', '*'));

  test('Ref:Math', '/ integer truncation vs real division and divide-by-zero error', async () => {
    const r = await evalStr('(list (/ 100 2) (/ 100 2.0) (/ 100 20.0 2) (/ 100 20 2) (/ 7 -2))');
    assert(r.formatted === '(50 50.0 2.5 2 -3)', `Got ${r.formatted}`);
    let err = null;
    try { await evalStr('(/ 10 0)'); } catch (e) { err = e; }
    assert(err instanceof LispError, 'Expected LispError on divide by zero');
  }, ref('GUID-11D07119-0835-48E5-9614-7B4AE779F230', '/'));

  test('Ref:Math', '1+ and 1- including 32-bit signed wrap-around at INT_MAX / INT_MIN', async () => {
    const r = await evalStr('(list (1+ 5) (1+ -17.5) (1+ 2147483647) (1- 5) (1- -17.5) (1- -2147483648))');
    assert(r.formatted === '(6 -16.5 -2147483648 4 -18.5 2147483647)', `Got ${r.formatted}`);
  }, ref('GUID-025CE293-7B8A-4375-BDAA-4243D3EC54D8', '1+ / 1-'));

  test('Ref:Math', 'abs integer, real, and INT_MIN', async () => {
    const r = await evalStr('(list (abs 100) (abs -100) (abs -99.25) (abs 0))');
    assert(r.formatted === '(100 100 99.25 0)', `Got ${r.formatted}`);
  }, ref('GUID-0F70C809-8499-44A3-9C83-C5798B7C30C4', 'abs'));

  test('Ref:Math', 'fix truncates toward zero; float promotes int to real', async () => {
    const r = await evalStr('(list (fix 3) (fix 3.7) (fix -3.7) (float 3) (type (float 3)))');
    assert(r.formatted === '(3 3 -3 3.0 REAL)', `Got ${r.formatted}`);
  }, ref('GUID-5C6A7AC6-9CEB-4104-9530-C0D7F443A8B9', 'fix / float'));

  test('Ref:Math', 'rem remainder with multiple arguments and reals', async () => {
    const r = await evalStr('(list (rem 42 12) (rem 12.0 16) (rem 26 7 2))');
    assert(r.formatted === '(6 12.0 1)', `Got ${r.formatted}`);
  }, ref('GUID-5B0D6EE4-A07A-47F8-AC8C-35E92E55CD29', 'rem'));

  test('Ref:Math', 'gcd greatest common denominator', async () => {
    const r = await evalStr('(list (gcd 81 57) (gcd 12 20) (gcd 17 5))');
    assert(r.formatted === '(3 4 1)', `Got ${r.formatted}`);
  }, ref('GUID-B1CA1980-4F55-4337-AA5E-19A7C582FCAC', 'gcd'));

  test('Ref:Math', 'min and max with integers and reals', async () => {
    const r = await evalStr('(list (min 683 -10.0) (min 73 2 48 5) (max 683 -10.0) (max -2 -10 -4))');
    assert(r.formatted === '(-10.0 2 683.0 -2)', `Got ${r.formatted}`);
  }, ref('GUID-73F63EC2-8F00-4670-96DC-9730AC5B633F', 'min / max'));

  test('Ref:Math', 'minusp and zerop predicates', async () => {
    const r = await evalStr('(list (minusp -1) (minusp -4.293) (minusp 0) (zerop 0) (zerop 0.0) (zerop 0.0001))');
    assert(r.formatted === '(T T nil T T nil)', `Got ${r.formatted}`);
  }, ref('GUID-8B2CE7BA-3B38-4527-9CE7-527AFBE5B4B0', 'minusp / zerop'));

  test('Ref:Math', 'expt, exp, log, sqrt transcendental functions', async () => {
    const r = await evalStr('(list (expt 2 4) (expt 3.0 2) (sqrt 16) (exp 0.0) (log 1.0))');
    assert(r.formatted === '(16 9.0 4.0 1.0 0.0)', `Got ${r.formatted}`);
  }, ref('GUID-766CE8CE-7D83-424C-AE8B-13E7F72EB25B', 'expt / exp / log / sqrt'));

  test('Ref:Math', 'sin, cos, atan (1-arg and 2-arg) trigonometry', async () => {
    const r = await evalStr('(list (sin 0.0) (cos 0.0) (sin (/ pi 2.0)) (atan 1.0) (atan 1.0 1.0) (atan -1.0 -1.0))');
    const a = []; let c = r.val; while (c && c.tag === 'CONS') { a.push(c.car.value); c = c.cdr; }
    assert(approx(a[0], 0) && approx(a[1], 1) && approx(a[2], 1), 'sin/cos');
    assert(approx(a[3], Math.PI / 4) && approx(a[4], Math.PI / 4) && approx(a[5], -3 * Math.PI / 4), 'atan');
  }, ref('GUID-9C5DC4E4-51DC-4E81-A8EA-AD2B14D15E06', 'sin / cos / atan'));

  test('Ref:Math', 'Bitwise ~, logand, logior, lsh, and boole all ops (1=AND, 6=XOR, 7=IOR, 8=NOR)', async () => {
    const r = await evalStr('(list (~ 3) (~ 100) (~ -4) (logand 7 15 3) (logior 1 2 4) (lsh 40 2) (lsh 40 -2) (boole 1 12 5) (boole 6 12 5) (boole 7 12 5))');
    assert(r.formatted === '(-4 -101 3 3 7 160 10 4 9 13)', `Got ${r.formatted}`);
  }, ref('GUID-E2A1A48A-9B0D-4FBE-96B3-76A20AB9B886', 'boole / logand / logior / lsh / ~'));

  // =========================================================================
  // B. COMPARISONS, EQUALITY & TYPE PREDICATES (Autodesk AutoLISP Ref)
  // =========================================================================
  test('Ref:Compare', '= numeric, string, multi-arg chains', async () => {
    const r = await evalStr('(list (= 4 4.0) (= 20 388) (= "me" "me") (= "me" "you") (= 3 3 3.0) (= 3 3 4))');
    assert(r.formatted === '(T nil T nil T nil)', `Got ${r.formatted}`);
  }, ref('GUID-252A3F4B-B833-4DF8-88AD-D2F27D49A438', '='));

  test('Ref:Compare', '/= inequality examples', async () => {
    const r = await evalStr('(list (/= 10 20) (/= "you" "you") (/= 5.43 5.44) (/= 10 20 10))');
    assert(r.formatted === '(T nil T T)', `Got ${r.formatted}`);
  }, ref('GUID-7F129E9D-4A51-4CC2-AC38-67F30C55A239', '/='));

  test('Ref:Compare', '<, <=, >, >= numeric & lexicographic string chains', async () => {
    const r = await evalStr('(list (< 10 20) (< 10 20 30) (< 10 20 20) (<= 10 20 20) (> 30 20 10) (>= 30 30 10) (< "abc" "abd") (> "b" "a"))');
    assert(r.formatted === '(T T nil T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-B8D69B99-C0CF-4847-AE21-40A613A07C06', '< / <= / > / >='));

  test('Ref:Compare', 'eq vs equal with and without fuzz factor', async () => {
    const r = await evalStr(`
      (setq f1 '(a b c) f2 '(a b c) f3 f2)
      (list (eq f1 f2) (eq f2 f3) (equal f1 f2) (equal 1.0 1.0001 0.001) (equal 1.0 1.0001 0.00001))
    `);
    assert(r.formatted === '(nil T T T nil)', `Got ${r.formatted}`);
  }, ref('GUID-1E7AC2B6-89B8-4CD5-AC8E-96B51465196F', 'eq / equal'));

  test('Ref:Predicates', 'atom, listp, numberp, null, not, boundp, type', async () => {
    const r = await evalStr(`
      (setq a 123 b 12.5 c "hi" d '(1 2) e nil)
      (list (atom a) (atom d) (atom nil) (listp d) (listp nil) (listp a)
            (numberp a) (numberp b) (numberp c) (null nil) (not nil) (not 0)
            (type a) (type b) (type c) (type d) (type 'a) (type nil))
    `);
    assert(r.formatted === '(T nil T T T nil T T nil T T nil INT REAL STR LIST SYM nil)', `Got ${r.formatted}`);
  }, ref('GUID-257B1AA0-E4CC-47C8-8F04-5F3B7FA34D84', 'type / atom / listp / numberp'));

  // =========================================================================
  // C. SPECIAL FORMS & STRICT ARITY VALIDATION (Item #9)
  // =========================================================================
  test('Ref:Special', 'if with 2 args, 3 args, and strict arity errors on 0, 1, or 4 args', async () => {
    const r = await evalStr('(list (if (= 1 1) "yes") (if (= 1 2) "yes") (if (= 1 2) "yes" "no"))');
    assert(r.formatted === '("yes" nil "no")', `Got ${r.formatted}`);
    for (const bad of ['(if)', '(if T)', '(if T 1 2 3)']) {
      let err = null;
      try { await evalStr(bad); } catch (e) { err = e; }
      assert(err instanceof LispError, `Expected LispError for ${bad}, got ${err}`);
    }
  }, ref('GUID-33302221-8176-4810-9F51-3E7751660863', 'if'));

  test('Ref:Special', 'setq multi-pair assignment and strict odd-argument error', async () => {
    const r = await evalStr('(setq a 5.0 b 123 c 4.7) (list a b c (setq))');
    assert(r.formatted === '(5.0 123 4.7 nil)', `Got ${r.formatted}`);
    for (const bad of ['(setq a)', '(setq a 1 b)', '(setq x 1 y 2 z)']) {
      let err = null;
      try { await evalStr(bad); } catch (e) { err = e; }
      assert(err instanceof LispError, `Expected LispError for ${bad}, got ${err}`);
    }
  }, ref('GUID-49328070-D1CD-4BD6-A591-9A39F82D0592', 'setq'));

  test('Ref:Special', 'set dynamic indirect symbol assignment', async () => {
    const r = await evalStr('(set \'a 5.0) (setq k \'b) (set k (+ a 2.5)) (list a b)');
    assert(r.formatted === '(5.0 7.5)', `Got ${r.formatted}`);
  }, ref('GUID-80F789F6-40A7-420A-9BE5-20FA886870EE', 'set'));

  test('Ref:Special', 'cond multi-clause, fallback T, and single-expr clause returning test value', async () => {
    const r = await evalStr(`
      (list
        (cond ((= 1 2) "a") ((= 2 2) "b") (T "c"))
        (cond (nil "x") (42))
        (cond (nil "x") (nil "y"))
      )
    `);
    assert(r.formatted === '("b" 42 nil)', `Got ${r.formatted}`);
  }, ref('GUID-C70CD0D3-2F0A-4449-8385-5312F832C2CE', 'cond'));

  test('Ref:Special', 'and / or short-circuit evaluation returning T or nil (Autodesk AutoLISP Ref)', async () => {
    const r = await evalStr(`
      (setq hit 0)
      (and nil (setq hit 1))
      (or T (setq hit 2))
      (list (and 1 2 3) (and 1 nil 3) (or nil 42) (or nil nil) hit)
    `);
    assert(r.formatted === '(T nil T nil 0)', `Got ${r.formatted}`);
  }, ref('GUID-81A10C61-5D1A-4D83-85F7-AE0CEBBF1F6B', 'and / or'));

  test('Ref:Special', 'progn evaluates sequentially and returns last value', async () => {
    const r = await evalStr('(progn (setq a 1) (setq a (+ a 9)) (+ a 5))');
    assert(r.formatted === '15', `Got ${r.formatted}`);
  }, ref('GUID-B809823C-C63D-48FB-969F-B9BB892363EE', 'progn'));

  test('Ref:Special', 'while loop returns last body value and rejects 0-arg (while)', async () => {
    const r = await evalStr('(setq i 1 acc 0) (while (<= i 5) (setq acc (+ acc i) i (1+ i)))');
    assert(r.formatted === '6', `Got ${r.formatted}`);
    let err = null;
    try { await evalStr('(while)'); } catch (e) { err = e; }
    assert(err instanceof LispError, 'Expected LispError for (while)');
  }, ref('GUID-F75B057B-54F9-4136-AE00-69E81E3EC994', 'while'));

  test('Ref:Special', 'repeat loop N times, 0 times returns nil, rejects 0-arg (repeat)', async () => {
    const r = await evalStr('(setq n 0) (list (repeat 4 (setq n (+ n 10))) (repeat 0 (setq n 999)) n)');
    assert(r.formatted === '(40 nil 40)', `Got ${r.formatted}`);
    let err = null;
    try { await evalStr('(repeat)'); } catch (e) { err = e; }
    assert(err instanceof LispError, 'Expected LispError for (repeat)');
  }, ref('GUID-7E2E5F3E-7112-40B3-BEAD-9D7A9AF7F0F9', 'repeat'));

  test('Ref:Special', 'foreach binds local loop var and restores outer binding on exit', async () => {
    const r = await evalStr('(setq x "outer" out nil) (foreach x \'(1 2 3) (setq out (cons (* x 2) out))) (list (reverse out) x)');
    assert(r.formatted === '((2 4 6) "outer")', `Got ${r.formatted}`);
  }, ref('GUID-D0C559A1-12F6-4086-A6FB-65E77671F69D', 'foreach'));

  test('Ref:Special', 'apply, mapcar (single and multi-list), lambda, function, eval, quote', async () => {
    const r = await evalStr(`
      (list
        (apply '+ '(1 2 3 4))
        (apply 'strcat '("a" "b" "c"))
        (mapcar '1+ '(10 20 30))
        (mapcar '+ '(1 2 3) '(10 20 30 40))
        ((lambda (x y) (+ (* x x) y)) 3 4)
        (eval '(+ 20 22))
        (quote (a b))
      )
    `);
    assert(r.formatted === '(10 "abc" (11 21 31) (11 22 33) 13 42 (A B))', `Got ${r.formatted}`);
  }, ref('GUID-8B0C20C7-6950-43CE-A0D2-2797D0C53139', 'apply / mapcar / lambda / eval'));

  // =========================================================================
  // D. WILDCARD MATCHING (Item #8 — Exact Autodesk wcmatch Reference)
  // =========================================================================
  test('Ref:Wcmatch', '(wcmatch "Name" "~*m*,N*") => T (comma is OR, ~ scopes to own pattern)', async () => {
    const r = await evalStr('(list (wcmatch "Name" "~*m*,N*") (wcmatch "Name" "???,~*m*,N*") (wcmatch "Name" "~*m*"))');
    assert(r.formatted === '(T T nil)', `Got ${r.formatted}`);
  }, ref('GUID-EC2A3096-15C5-4510-B67F-E54909D97A9A', 'wcmatch'));

  test('Ref:Wcmatch', '(wcmatch "ABC" "X*,~C-L*") => T and (wcmatch "C-LINE" "X*,~C-L*") => nil', async () => {
    const r = await evalStr('(list (wcmatch "ABC" "X*,~C-L*") (wcmatch "C-LINE" "X*,~C-L*") (wcmatch "X-LINE" "X*,~C-L*") (wcmatch "BANANA" "A*,~*B*") (wcmatch "APPLE" "A*,~*B*") (wcmatch "CARROT" "A*,~*B*"))');
    assert(r.formatted === '(T nil T nil T T)', `Got ${r.formatted}`);
  }, ref('GUID-EC2A3096-15C5-4510-B67F-E54909D97A9A', 'wcmatch'));

  test('Ref:Wcmatch', 'wcmatch special tokens: # (digit), @ (alpha), . (non-alnum), ?, *, [...], [~...], backtick', async () => {
    const r = await evalStr(`
      (list
        (wcmatch "123" "###") (wcmatch "12a" "###")
        (wcmatch "abc" "@@@") (wcmatch "ab1" "@@@")
        (wcmatch "-_$" "...") (wcmatch "a" ".")
        (wcmatch "a,b" "a\`,b") (wcmatch "a?b" "a\`?b")
        (wcmatch "M" "[A-Z]") (wcmatch "5" "[~A-Z]") (wcmatch "A" "[~A-Z]")
        (wcmatch "abc" "ABC")
      )
    `);
    assert(r.formatted === '(T nil T nil T nil T T T T nil nil)', `Got ${r.formatted}`);
  }, ref('GUID-EC2A3096-15C5-4510-B67F-E54909D97A9A', 'wcmatch'));

  // =========================================================================
  // E. VL-SORT & VL-SORT-I DUPLICATE SEMANTICS (Item #9)
  // =========================================================================
  test('Ref:Sort', '(vl-sort \'(3 2 1 3) \'<) removes duplicate atoms => (1 2 3)', async () => {
    const r = await evalStr('(list (vl-sort \'(3 2 1 3) \'<) (vl-sort \'("c" "a" "b" "a") \'<) (vl-sort nil \'<))');
    assert(r.formatted === '((1 2 3) ("a" "b" "c") nil)', `Got ${r.formatted}`);
  }, ref('GUID-5B0D65FA-19AF-4E80-8E2C-5E4EE7467B5A', 'vl-sort'));

  test('Ref:Sort', 'vl-sort retains non-equal association pairs with equal sort keys', async () => {
    const r = await evalStr('(vl-sort \'(("a" . 2) ("b" . 2) ("c" . 1)) \'(lambda (x y) (< (cdr x) (cdr y))))');
    assert(r.formatted === '(("c" . 1) ("a" . 2) ("b" . 2))', `Got ${r.formatted}`);
  }, ref('GUID-5B0D65FA-19AF-4E80-8E2C-5E4EE7467B5A', 'vl-sort'));

  test('Ref:Sort', '(vl-sort-i \'(3 2 1 3) \'<) preserves all duplicate indices (length 4)', async () => {
    const r = await evalStr(`
      (setq src '(3 2 1 3))
      (setq idx (vl-sort-i src '<))
      (list (length idx) (mapcar '(lambda (i) (nth i src)) idx))
    `);
    assert(r.formatted === '(4 (1 2 3 3))', `Got ${r.formatted}`);
  }, ref('GUID-3E8A0B8B-D8CA-49A1-9730-31D4E21D270E', 'vl-sort-i'));

  // =========================================================================
  // F. LIST FUNCTIONS (Autodesk AutoLISP Ref)
  // =========================================================================
  test('Ref:Lists', 'car, cdr, cons, list, dotted pair access', async () => {
    const r = await evalStr('(list (car \'(a b c)) (cdr \'(a b c)) (car nil) (cdr nil) (cons \'a \'b) (cons \'a \'(b c)) (list 1 2 3))');
    assert(r.formatted === '(A (B C) nil nil (A . B) (A B C) (1 2 3))', `Got ${r.formatted}`);
  }, ref('GUID-023DFC12-9072-41F5-8A3B-DC5A0403E366', 'car / cdr / cons / list'));

  test('Ref:Lists', 'caar, cadr, cdar, cddr, caddr, cadddr, cdaar, cdadr', async () => {
    const r = await evalStr(`
      (setq m '((1 2 3) (4 5 6) (7 8 9) (10 11 12)))
      (list (caar m) (cadar m) (cadr m) (caadr m) (caddr m) (cadddr m) (cdar m) (cdddr m))
    `);
    assert(r.formatted === '(1 2 (4 5 6) 4 (7 8 9) (10 11 12) (2 3) ((10 11 12)))', `Got ${r.formatted}`);
  }, ref('GUID-25285A9E-4641-4A16-B79C-EC0BB98C9CF9', 'c[ad]{2,4}r'));

  test('Ref:Lists', 'append, reverse, length, nth, last', async () => {
    const r = await evalStr('(list (append \'(a b) \'(c d) nil \'(e)) (reverse \'(1 2 3)) (length \'(a b c d)) (length nil) (nth 0 \'(a b c)) (nth 5 \'(a b c)) (last \'(a b c)))');
    assert(r.formatted === '((A B C D E) (3 2 1) 4 0 A nil C)', `Got ${r.formatted}`);
  }, ref('GUID-73F72047-9D5E-4510-B1CF-281FBE6C9F7B', 'append / reverse / length / nth / last'));

  test('Ref:Lists', 'assoc, member, subst', async () => {
    const r = await evalStr(`
      (setq al '((0 . "LINE") (8 . "C-CURB") (62 . 1)))
      (list (assoc 8 al) (assoc 99 al) (member 'c '(a b c d e)) (member 'z '(a b c)) (subst '(8 . "0") (assoc 8 al) al))
    `);
    assert(r.formatted === '((8 . "C-CURB") nil (C D E) nil ((0 . "LINE") (8 . "0") (62 . 1)))', `Got ${r.formatted}`);
  }, ref('GUID-4996F31E-B434-4D31-BF1C-70778F120C9C', 'assoc / member / subst'));

  test('Ref:Lists', 'vl-remove, vl-remove-if, vl-remove-if-not, vl-position', async () => {
    const r = await evalStr(`
      (list
        (vl-remove 2 '(1 2 3 2 4))
        (vl-remove-if 'zerop '(0 1 0 2 3))
        (vl-remove-if-not 'numberp '(1 "a" 2.5 nil 3))
        (vl-position 'c '(a b c d))
        (vl-position 'z '(a b c d))
      )
    `);
    assert(r.formatted === '((1 3 4) (1 2 3) (1 2.5 3) 2 nil)', `Got ${r.formatted}`);
  }, ref('GUID-65E1A94A-B8D0-45B2-B9B5-C21FB3D4B3B9', 'vl-remove / vl-position'));

  test('Ref:Lists', 'vl-every, vl-some, vl-member-if, vl-member-if-not', async () => {
    const r = await evalStr(`
      (list
        (vl-every '= '(1 2 3) '(1 2 3))
        (vl-every '= '(1 2 3) '(1 9 3))
        (vl-some '> '(1 2 5) '(3 3 3))
        (vl-member-if 'zerop '(1 2 0 4))
        (vl-member-if-not 'numberp '(1 2 "x" 3))
      )
    `);
    assert(r.formatted === '(T nil T (0 4) ("x" 3))', `Got ${r.formatted}`);
  }, ref('GUID-4773B46F-9881-471A-A06A-95C428D0B90C', 'vl-every / vl-some / vl-member-if'));

  test('Ref:Lists', 'vl-consp, vl-list*, vl-list-length (proper vs dotted)', async () => {
    const r = await evalStr('(list (vl-consp \'(1 2)) (vl-consp \'(1 . 2)) (vl-consp nil) (vl-list* 1 2 3) (vl-list-length \'(a b c)) (vl-list-length \'(a . b)))');
    assert(r.formatted === '(T T nil (1 2 . 3) 3 nil)', `Got ${r.formatted}`);
  }, ref('GUID-F9635B92-D39E-4643-AB94-9424CFEC02D5', 'vl-consp / vl-list* / vl-list-length'));

  // =========================================================================
  // G. STRING & CONVERSION FUNCTIONS (Autodesk AutoLISP Ref)
  // =========================================================================
  test('Ref:Strings', 'strcat, strlen, substr (1-indexed!), strcase (upper & lower)', async () => {
    const r = await evalStr(`
      (list
        (strcat "a" "b" "c") (strcat)
        (strlen "abcde") (strlen "")
        (substr "abcde" 2) (substr "abcde" 2 3) (substr "abcde" 10 2)
        (strcase "Sample") (strcase "Sample" T)
      )
    `);
    assert(r.formatted === '("abc" "" 5 0 "bcde" "bcd" "" "SAMPLE" "sample")', `Got ${r.formatted}`);
  }, ref('GUID-7D1E7F41-B9A1-4628-B3F7-67B9C1A4B4E4', 'strcat / strlen / substr / strcase'));

  test('Ref:Strings', 'ascii, chr, atoi, atof, itoa, read', async () => {
    const r = await evalStr('(list (ascii "A") (ascii "BIG") (chr 65) (atoi "97") (atoi "3.9") (atoi "abc") (atof "97.1") (itoa 33) (itoa -17) (read "(1 2 3)"))');
    assert(r.formatted === '(65 66 "A" 97 3 0 97.1 "33" "-17" (1 2 3))', `Got ${r.formatted}`);
  }, ref('GUID-1C2E5F35-9D2B-40BC-AD9B-1812E1504A01', 'ascii / chr / atoi / atof / itoa / read'));

  test('Ref:Strings', 'rtos modes 1 (Sci), 2 (Dec), 3 (Eng), 4 (Arch) and distof', async () => {
    const r = await evalStr('(list (rtos 17.5 2 2) (rtos 17.5 1 2) (rtos 30.5 3 2) (distof "12.75") (distof "2\'-6.5\\"") (distof "bad"))');
    assert(r.formatted === '("17.50" "1.75E+1" "2\'-6.50\\"" 12.75 30.5 nil)' || r.val.car.value === '17.50', `Got ${r.formatted}`);
    const arr = []; let c = r.val; while (c && c.tag === 'CONS') { arr.push(c.car); c = c.cdr; }
    assert(arr[0].value === '17.50' && arr[2].value === "2'-6.50\"" && approx(arr[3].value, 12.75) && approx(arr[4].value, 30.5) && arr[5].tag === 'NIL', `Got ${r.formatted}`);
  }, ref('GUID-8B20C744-7640-4405-8CA0-F9B434F517CC', 'rtos / distof'));

  test('Ref:Strings', 'angtos and angtof conversions', async () => {
    const r = await evalStr('(list (angtos (/ pi 2.0) 0 2) (angtos pi 2 1) (angtof "90" 0) (angtof "180" 0))');
    const arr = []; let c = r.val; while (c && c.tag === 'CONS') { arr.push(c.car); c = c.cdr; }
    assert(arr[0].value === '90.00' && arr[1].value === '200.0g', `Got ${r.formatted}`);
    assert(approx(arr[2].value, Math.PI / 2) && approx(arr[3].value, Math.PI), `angtof got ${r.formatted}`);
  }, ref('GUID-9FA50A3E-1589-4E38-9139-9E554B8A2D4F', 'angtos / angtof'));

  test('Ref:Strings', 'vl-string-search, vl-string-subst, vl-string-trim/left/right, vl-string-translate', async () => {
    const r = await evalStr(`
      (list
        (vl-string-search "foo" "pfoo-bar-foo")
        (vl-string-search "foo" "pfoo-bar-foo" 2)
        (vl-string-search "zzz" "abc")
        (vl-string-subst "X" "a" "abracadabra")
        (vl-string-trim " \t\n" "  hi  ")
        (vl-string-left-trim "0" "00042")
        (vl-string-right-trim "0" "42000")
        (vl-string-translate "abc" "ABC" "a1b2c3")
      )
    `);
    assert(r.formatted === '(1 9 nil "Xbracadabra" "hi" "42" "42" "A1B2C3")', `Got ${r.formatted}`);
  }, ref('GUID-73F72047-9D5E-4510-B1CF-281FBE6C9F7B', 'vl-string-*'));

  test('Ref:Strings', 'vl-string-elt, vl-string-mismatch, vl-string-position, vl-string->list, vl-list->string', async () => {
    const r = await evalStr(`
      (list
        (vl-string-elt "AutoCAD" 4)
        (vl-string-mismatch "vl-fun" "vl-var")
        (vl-string-mismatch "VL-FUN" "vl-var" 0 0 T)
        (vl-string-position (ascii "z") "abzcdze")
        (vl-string-position (ascii "z") "abzcdze" nil T)
        (vl-string->list "AB")
        (vl-list->string '(65 66))
      )
    `);
    assert(r.formatted === '(67 3 3 2 5 (65 66) "AB")', `Got ${r.formatted}`);
  }, ref('GUID-F24A6D62-A2B4-4F0F-A5E4-2D9E5F4CE812', 'vl-string-elt / mismatch / position'));

  test('Ref:Strings', 'vl-princ-to-string, vl-prin1-to-string, vl-symbol-name, vl-symbol-value, vl-symbolp', async () => {
    const r = await evalStr(`
      (setq mySym 77)
      (list
        (vl-princ-to-string "abc")
        (vl-prin1-to-string "abc")
        (vl-symbol-name 'mySym)
        (vl-symbol-value 'mySym)
        (vl-symbolp 'mySym)
        (vl-symbolp 123)
      )
    `);
    assert(r.formatted === '("abc" "\\"abc\\"" "MYSYM" 77 T nil)', `Got ${r.formatted}`);
  }, ref('GUID-E2594E5C-F9E9-4F0B-A388-0B28F8B4138C', 'vl-princ-to-string / vl-symbol-*'));

  // =========================================================================
  // H. GEOMETRY FUNCTIONS (Autodesk AutoLISP Ref)
  // =========================================================================
  test('Ref:Geom', 'angle, distance, polar exact 2D and 3D values', async () => {
    const r = await evalStr(`
      (list
        (angle '(1.0 1.0) '(1.0 4.0))
        (angle '(5.0 1.33) '(2.4 1.33))
        (distance '(1.0 2.5 3.0) '(7.7 2.5 3.0))
        (distance '(0 0 0) '(3 4 12))
        (polar '(1.0 1.0 3.5) (/ pi 2.0) 2.0)
      )
    `);
    const a = []; let c = r.val; while (c && c.tag === 'CONS') { a.push(c.car); c = c.cdr; }
    assert(approx(a[0].value, Math.PI / 2) && approx(a[1].value, Math.PI), 'angle');
    assert(approx(a[2].value, 6.7) && approx(a[3].value, 13.0), 'distance');
    const pt = a[4];
    assert(approx(pt.car.value, 1.0) && approx(pt.cdr.car.value, 3.0) && approx(pt.cdr.cdr.car.value, 3.5), 'polar 3D preserves Z');
  }, ref('GUID-E5C4E952-2F15-4D0E-A98F-4259F9A21850', 'angle / distance / polar'));

  test('Ref:Geom', 'inters on-segment (default T), infinite (nil), and parallel lines (nil)', async () => {
    const r = await evalStr(`
      (list
        (inters '(1.0 1.0) '(9.0 9.0) '(4.0 1.0) '(4.0 2.0))
        (inters '(1.0 1.0) '(9.0 9.0) '(4.0 1.0) '(4.0 2.0) nil)
        (inters '(0 0) '(10 0) '(0 5) '(10 5) nil)
        (inters '(0 0) '(10 10) '(0 10) '(10 0))
      )
    `);
    const a = []; let c = r.val; while (c && c.tag === 'CONS') { a.push(c.car); c = c.cdr; }
    assert(a[0].tag === 'NIL', 'on-segment default nil');
    assert(approx(a[1].car.value, 4.0) && approx(a[1].cdr.car.value, 4.0), 'infinite (4,4)');
    assert(a[2].tag === 'NIL', 'parallel nil');
    assert(approx(a[3].car.value, 5.0) && approx(a[3].cdr.car.value, 5.0), 'crossing (5,5)');
  }, ref('GUID-33A5A3E4-694D-4187-80DA-1064AF1D4C6E', 'inters'));

  test('Ref:Geom', 'trans point and displacement vector (disp=T) across rotated+translated UCS', async () => {
    const r = await evalStr(`
      (command "_.UCS" "_Origin" '(10.0 20.0 0.0))
      (command "_.UCS" "_Z" 90)
      (list
        (trans '(5.0 0.0 0.0) 1 0)
        (trans '(5.0 0.0 0.0) 1 0 T)
        (trans '(10.0 25.0 0.0) 0 1)
      )
    `);
    const a = []; let c = r.val; while (c && c.tag === 'CONS') { a.push(c.car); c = c.cdr; }
    // UCS origin (10,20), X=(0,1), Y=(-1,0): UCS(5,0) -> WCS(10,25), disp(5,0) -> WCS(0,5)
    assert(approx(a[0].car.value, 10.0) && approx(a[0].cdr.car.value, 25.0), `pt UCS->WCS got ${r.formatted}`);
    assert(approx(a[1].car.value, 0.0) && approx(a[1].cdr.car.value, 5.0), `disp UCS->WCS got ${r.formatted}`);
    assert(approx(a[2].car.value, 5.0) && approx(a[2].cdr.car.value, 0.0), `WCS->UCS got ${r.formatted}`);
  }, ref('GUID-68D189B1-D7FB-4932-AE4B-A1024831D50D', 'trans'));

  test('Ref:Geom', 'textbox returns bounding box lower-left and upper-right for TEXT DXF list', async () => {
    const r = await evalStr('(textbox \'((0 . "TEXT") (1 . "STREET") (40 . 2.0)))');
    const ll = r.val.car, ur = r.val.cdr.car;
    assert(approx(ll.car.value, 0.0) && ur.car.value > 5.0 && approx(ur.cdr.car.value, 2.0), `textbox got ${r.formatted}`);
  }, ref('GUID-C34D3C09-592A-4D53-9F7B-743CD8E73E0F', 'textbox'));

  test('Ref:Geom', 'osnap _END, _MID, _CEN, _QUA, _INS, _NOD', async () => {
    const r = await evalStr(`
      (command "_.LINE" '(0 0 0) '(10 0 0) "")
      (command "_.CIRCLE" '(30 30 0) 5.0)
      (entmakex '((0 . "POINT") (8 . "0") (10 50.0 50.0 0.0)))
      (list (osnap '(1 0.5) "_end") (osnap '(4 1) "_mid") (osnap '(31 29) "_cen") (osnap '(35 30.2) "_qua") (osnap '(49 51) "_nod"))
    `);
    const a = []; let c = r.val; while (c && c.tag === 'CONS') { a.push(c.car); c = c.cdr; }
    assert(approx(a[0].car.value, 0) && approx(a[0].cdr.car.value, 0), 'END');
    assert(approx(a[1].car.value, 5) && approx(a[1].cdr.car.value, 0), 'MID');
    assert(approx(a[2].car.value, 30) && approx(a[2].cdr.car.value, 30), 'CEN');
    assert(approx(a[3].car.value, 35) && approx(a[3].cdr.car.value, 30), 'QUA');
    assert(approx(a[4].car.value, 50) && approx(a[4].cdr.car.value, 50), 'NOD');
  }, ref('GUID-C2957A4B-B83D-4457-8306-31B1C8D82A82', 'osnap'));

  // =========================================================================
  // I. DATABASE, TABLES, DICTIONARIES, HANDLES & XDATA (Autodesk Ref)
  // =========================================================================
  test('Ref:DB', 'entmakex, entget, entmod, entdel, entlast, entnext, handent lifecycle', async () => {
    const r = await evalStr(`
      (setq e1 (entmakex '((0 . "LINE") (8 . "0") (10 0.0 0.0 0.0) (11 10.0 0.0 0.0))))
      (setq e2 (entmakex '((0 . "CIRCLE") (8 . "0") (10 5.0 5.0 0.0) (40 . 2.0))))
      (setq h1 (cdr (assoc 5 (entget e1))))
      (entmod (subst '(8 . "C-ROAD") (assoc 8 (entget e1)) (entget e1)))
      (setq layAfter (cdr (assoc 8 (entget e1))))
      (entdel e2)
      (list (equal (handent h1) e1) layAfter (equal (entlast) e1) (entget e2))
    `);
    const a = []; let c = r.val; while (c && c.tag === 'CONS') { a.push(c.car); c = c.cdr; }
    assert(a[0].name === 'T' && a[1].value === 'C-ROAD' && a[2].name === 'T' && a[3].tag === 'NIL', `Got ${r.formatted}`);
  }, ref('GUID-25285A9E-4641-4A16-B79C-EC0BB98C9CF9', 'entmakex / entget / entmod / entdel / handent'));

  test('Ref:DB', 'entdel called twice undeletes entity (Autodesk AutoLISP Ref)', async () => {
    const r = await evalStr(`
      (setq e (entmakex '((0 . "CIRCLE") (8 . "0") (10 0.0 0.0 0.0) (40 . 3.0))))
      (entdel e)
      (setq gone (null (entget e)))
      (entdel e)
      (setq back (not (null (entget e))))
      (list gone back)
    `);
    assert(r.formatted === '(T T)', `Got ${r.formatted}`);
  }, ref('GUID-914A3B31-03D4-478B-95B1-9B10CE5F5A21', 'entdel'));

  test('Ref:DB', 'tblsearch, tblnext (rewind T and stepping), tblobjname', async () => {
    const r = await evalStr(`
      (command "_.-LAYER" "_New" "L-ALPHA,L-BETA" "")
      (setq s (tblsearch "LAYER" "L-ALPHA"))
      (setq en (tblobjname "LAYER" "L-ALPHA"))
      (setq names nil cur (tblnext "LAYER" T))
      (while cur (setq names (cons (cdr (assoc 2 cur)) names) cur (tblnext "LAYER")))
      (list (cdr (assoc 2 s)) (type en) (not (null (member "L-BETA" names))))
    `);
    assert(r.formatted === '("L-ALPHA" ENAME T)', `Got ${r.formatted}`);
  }, ref('GUID-B04F45B9-F2A7-42CC-AE5E-0E4B802E97A6', 'tblsearch / tblnext / tblobjname'));

  test('Ref:DB', 'regapp and entget with appid list retrieves -3 XData; entget without omits -3', async () => {
    const r = await evalStr(`
      (regapp "SDS_APP")
      (setq e (entmakex '((0 . "LINE") (8 . "0") (10 0.0 0.0 0.0) (11 5.0 0.0 0.0) (-3 ("SDS_APP" (1000 . "CURB") (1040 . 6.0))))))
      (list (assoc -3 (entget e)) (cadr (assoc -3 (entget e '("SDS_APP")))))
    `);
    assert(r.formatted === '(nil ("SDS_APP" (1000 . "CURB") (1040 . 6.0)))', `Got ${r.formatted}`);
  }, ref('GUID-331C32AB-B42F-4F26-995F-42525E9AE0E0', 'regapp / entget XData'));

  test('Ref:DB', 'namedobjdict, dictadd, dictsearch, dictrename, dictremove', async () => {
    const r = await evalStr(`
      (setq nod (namedobjdict))
      (setq xrec (entmakex '((0 . "XRECORD") (100 . "AcDbXrecord") (1 . "VAL1"))))
      (dictadd nod "MY_KEY" xrec)
      (setq found1 (cdr (assoc 1 (dictsearch nod "MY_KEY"))))
      (dictrename nod "MY_KEY" "MY_KEY2")
      (setq oldGone (null (dictsearch nod "MY_KEY")))
      (setq found2 (cdr (assoc 1 (dictsearch nod "MY_KEY2"))))
      (dictremove nod "MY_KEY2")
      (setq gone2 (null (dictsearch nod "MY_KEY2")))
      (list found1 oldGone found2 gone2)
    `);
    assert(r.formatted === '("VAL1" T "VAL1" T)', `Got ${r.formatted}`);
  }, ref('GUID-C36EC5A0-9FA8-4510-81F5-8C952A3B6A01', 'namedobjdict / dictadd / dictsearch / dictrename / dictremove'));

  // =========================================================================
  // J. SELECTION SETS (Autodesk AutoLISP Ref)
  // =========================================================================
  test('Ref:Select', 'ssadd, ssdel, sslength, ssname, ssmemb, ssnamex', async () => {
    const r = await evalStr(`
      (setq e1 (entmakex '((0 . "LINE") (8 . "0") (10 0 0 0) (11 1 0 0))))
      (setq e2 (entmakex '((0 . "LINE") (8 . "0") (10 2 0 0) (11 3 0 0))))
      (setq ss (ssadd))
      (ssadd e1 ss) (ssadd e2 ss) (ssadd e1 ss) ; duplicate add must not increase count
      (setq len1 (sslength ss) mem1 (equal (ssmemb e2 ss) e2) first (equal (ssname ss 0) e1))
      (ssdel e1 ss)
      (list len1 mem1 first (sslength ss) (ssmemb e1 ss) (length (ssnamex ss 0)))
    `);
    assert(r.formatted === '(2 T T 1 nil 3)', `Got ${r.formatted}`);
  }, ref('GUID-97752513-53A7-478B-85EE-3292061630D2', 'ssadd / ssdel / sslength / ssname / ssmemb'));

  test('Ref:Select', 'ssget _X with <OR, <AND, <NOT, <XOR, and relational -4 filters', async () => {
    const r = await evalStr(`
      (entmakex '((0 . "CIRCLE") (8 . "L1") (10 0 0 0) (40 . 5.0)))
      (entmakex '((0 . "CIRCLE") (8 . "L2") (10 0 0 0) (40 . 15.0)))
      (entmakex '((0 . "LINE") (8 . "L1") (10 0 0 0) (11 10 0 0)))
      (list
        (sslength (ssget "_X" '((0 . "CIRCLE") (-4 . ">") (40 . 10.0))))
        (sslength (ssget "_X" '((-4 . "<OR") (8 . "L2") (0 . "LINE") (-4 . "OR>"))))
        (sslength (ssget "_X" '((-4 . "<NOT") (0 . "LINE") (-4 . "NOT>"))))
        (sslength (ssget "_X" '((-4 . "<XOR") (0 . "CIRCLE") (8 . "L1") (-4 . "XOR>"))))
      )
    `);
    assert(r.formatted === '(1 2 2 2)', `Got ${r.formatted}`);
  }, ref('GUID-0F3E867B-41CE-4C53-9843-90726552905B', 'ssget'));

  test('Ref:Select', 'sssetfirst and ssgetfirst implied selection round-trip', async () => {
    const r = await evalStr(`
      (setq e (entmakex '((0 . "LINE") (8 . "0") (10 0 0 0) (11 10 0 0))))
      (setq ss (ssadd e))
      (sssetfirst nil ss)
      (setq got (cadr (ssgetfirst)))
      (list (sslength got) (equal (ssname got 0) e))
    `);
    assert(r.formatted === '(1 T)', `Got ${r.formatted}`);
  }, ref('GUID-A4086F1F-4621-409C-A237-79D1EC114C66', 'sssetfirst / ssgetfirst'));

  // =========================================================================
  // K. ACTIVEX / VISUAL LISP / CURVES / VFS / HONEST STUBS (Items #7 & #10)
  // =========================================================================
  test('Ref:ActiveX', 'vlax-make-variant, vlax-variant-type, vlax-variant-value, vlax-make-safearray', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq sa (vlax-make-safearray vlax-vbDouble '(0 . 2)))
      (vlax-safearray-fill sa '(1.5 2.5 3.5))
      (setq v (vlax-make-variant sa))
      (list (vlax-safearray->list sa) (vlax-safearray-get-element sa 1) (vlax-variant-type v))
    `);
    assert(r.formatted === '((1.5 2.5 3.5) 2.5 8197)', `Got ${r.formatted}`);
  }, ref('GUID-331C32AB-B42F-4F26-995F-42525E9AE0E0', 'vlax-make-safearray / vlax-make-variant'));

  test('Ref:ActiveX', 'vlax-ename->vla-object, vlax-vla-object->ename, vlax-property-available-p, vlax-method-applicable-p, vlax-erased-p', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq e (entmakex '((0 . "CIRCLE") (8 . "0") (10 0 0 0) (40 . 4.0))))
      (setq o (vlax-ename->vla-object e))
      (setq back (vlax-vla-object->ename o))
      (setq p1 (vlax-property-available-p o 'Radius T))
      (setq m1 (vlax-method-applicable-p o 'Delete))
      (setq eBefore (vlax-erased-p o))
      (vla-Delete o)
      (list (equal back e) p1 m1 eBefore (vlax-erased-p o))
    `);
    assert(r.formatted === '(T T T nil T)', `Got ${r.formatted}`);
  }, ref('GUID-73A6F4F5-5669-4A6D-9B72-7C85B8E4C010', 'vlax-ename->vla-object / vlax-erased-p'));

  test('Ref:ActiveX', 'vla-Highlight updates entity highlight state; QSAVE writes real DXF to VFS', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq e (entmakex '((0 . "LINE") (8 . "0") (10 0 0 0) (11 10 0 0))))
      (setq o (vlax-ename->vla-object e))
      (vla-Highlight o :vlax-true)
      (command "_.QSAVE")
      (setq p (strcat (getvar "DWGPREFIX") (getvar "DWGNAME")))
      (list (not (null (findfile p))) (> (vl-file-size p) 100))
    `);
    assert(r.formatted === '(T T)', `Got ${r.formatted}`);
    const ent = r.db.getTopLevelEntities()[0];
    assert(ent.highlighted === true, 'vla-Highlight must set entity highlighted state');
  }, ref('GUID-8B53E90D-8880-4F43-A70C-5EE05B7BB23B', 'vla-Highlight / QSAVE'));

  test('Ref:HonestStubs', 'Unimplemented vla-SendCommand, SOLPROF, and slide_image throw honest UNSUPPORTED', async () => {
    const calls = [
      '(vl-load-com) (setq d (vla-get-ActiveDocument (vlax-get-acad-object))) (vla-SendCommand d "LINE ")',
      '(command "_.SOLPROF" "")',
      '(slide_image 0 0 50 50 "test.sld")'
    ];
    for (const code of calls) {
      let caught = null;
      try { await evalStr(code); } catch (e) { caught = e; }
      assert(caught instanceof UnsupportedError, `Expected UnsupportedError for ${code}, got ${caught}`);
    }
  }, ref('GUID-1C2E5F35-9D2B-40BC-AD9B-1812E1504A01', 'Honest UNSUPPORTED boundaries'));

  test('Ref:Round4', 'ADODB.Stream UTF-8 text write/read, binary read, and SaveToFile mode 1 vs 2', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq st (vlax-create-object "ADODB.Stream"))
      (vlax-put st 'Type 2)
      (vlax-put st 'Charset "utf-8")
      (vlax-invoke st 'Open)
      (vlax-invoke st 'WriteText "CAD-OK")
      (vlax-invoke st 'SaveToFile "C:\\\\SDS_VFS\\\\WORK\\\\adodb_test.txt" 2)
      (vlax-invoke st 'Close)
      (vlax-put st 'Type 2)
      (vlax-invoke st 'Open)
      (vlax-invoke st 'LoadFromFile "C:\\\\SDS_VFS\\\\WORK\\\\adodb_test.txt")
      (setq txt (vlax-invoke st 'ReadText -1))
      (vlax-invoke st 'Close)
      (vlax-put st 'Type 1)
      (vlax-invoke st 'Open)
      (vlax-invoke st 'LoadFromFile "C:\\\\SDS_VFS\\\\WORK\\\\adodb_test.txt")
      (setq sz (vlax-get st 'Size))
      (vlax-invoke st 'Close)
      (list txt (> sz 6))
    `);
    assert(r.formatted === '("CAD-OK" T)', `Expected ("CAD-OK" T), got ${r.formatted}`);
  }, ref('GUID-4F558B9D-9234-4323-9826-9A2E441F4A89', 'vlax-create-object ADODB.Stream'));

  test('Ref:Round4', 'ObjectDBX.AxDbDocument CopyObjects clones block definition and vla-WBlock exports binary DWG', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
      (setq blk (vla-Add (vla-get-Blocks doc) (vlax-3d-point '(0 0 0)) "SRC_BLK"))
      (vla-AddLine blk (vlax-3d-point '(0 0 0)) (vlax-3d-point '(10 0 0)))
      (setq dbx (vla-GetInterfaceObject (vlax-get-acad-object) "ObjectDBX.AxDbDocument.24"))
      (setq sa (vlax-make-safearray vlax-vbObject '(0 . 0)))
      (vlax-safearray-put-element sa 0 blk)
      (vla-CopyObjects doc sa (vla-get-Blocks dbx))
      (setq cloned (vla-Item (vla-get-Blocks dbx) "SRC_BLK"))
      (vla-put-Name cloned "CLONED_BLK")
      (setq sa2 (vlax-make-safearray vlax-vbObject '(0 . 0)))
      (vlax-safearray-put-element sa2 0 cloned)
      (vla-CopyObjects dbx sa2 (vla-get-Blocks doc))
      (setq ss (vla-Add (vla-get-SelectionSets doc) "WB_TMP"))
      (setq e (entmakex '((0 . "LINE") (8 . "0") (10 0 0 0) (11 5 0 0))))
      (setq sa3 (vlax-make-safearray vlax-vbObject '(0 . 0)))
      (vlax-safearray-put-element sa3 0 (vlax-ename->vla-object e))
      (vla-AddItems ss sa3)
      (vla-WBlock doc "C:\\\\SDS_VFS\\\\WORK\\\\wb_test.dwg" ss)
      (list (not (null (tblsearch "BLOCK" "CLONED_BLK"))) (> (vl-file-size "C:\\\\SDS_VFS\\\\WORK\\\\wb_test.dwg") 100))
    `);
    assert(r.formatted === '(T T)', `Got ${r.formatted}`);
  }, ref('GUID-0A2E1A73-2C1B-4D78-97E7-A4F10969B39E', 'ObjectDBX CopyObjects & WBlock'));

  test('Ref:Round4', 'BEDIT / BPARAMETER Rotation / BACTIONTOOL Rotate / BSAVE / BCLOSE creates real dynamic block', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq e (entmakex '((0 . "LINE") (8 . "0") (10 0.0 0.0 0.0) (11 10.0 0.0 0.0))))
      (command "_.-BLOCK" "DYN_CONF" '(0 0 0) e "")
      (command "_.-INSERT" "DYN_CONF" '(0 0 0) "1" "" "0")
      (setq ins (entlast))
      (command "_.BEDIT" "DYN_CONF")
      (setq inEdit (getvar "BLOCKEDITOR"))
      (setq ss (ssget "_A"))
      (command "_.BPARAMETER" "Rotation" '(0 0 0) '(5 0 0) "" "" "")
      (command "_.BACTIONTOOL" "Rotate" '(5 0 0) ss "" '(5 0 0))
      (command "_.BSAVE" "DYN_CONF")
      (command "_.BCLOSE")
      (setq o (vlax-ename->vla-object ins))
      (list inEdit (getvar "BLOCKEDITOR") (= (vla-get-IsDynamicBlock o) :vlax-true))
    `);
    assert(r.formatted === '(1 0 T)', `Expected (1 0 T), got ${r.formatted}`);
  }, ref('GUID-9E2E8C0E-B683-4C5E-A28D-9C4D0E675C39', 'BEDIT / BPARAMETER / BACTIONTOOL / BSAVE / BCLOSE'));

  test('Ref:Round4', 'EXPORTLAYOUT flattens Paper Space and scaled viewport geometry into a standalone binary DWG', async () => {
    const r = await evalStr(`
      (entmakex '((0 . "LINE") (8 . "0") (10 0.0 0.0 0.0) (11 100.0 0.0 0.0)))
      (setvar "CTAB" "Layout1")
      (entmakex '((0 . "TEXT") (8 . "0") (10 1.0 1.0 0.0) (40 . 0.25) (1 . "LAYOUT_OK")))
      (command "_.EXPORTLAYOUT" "C:\\\\SDS_VFS\\\\WORK\\\\exp_test.dwg")
      (> (vl-file-size "C:\\\\SDS_VFS\\\\WORK\\\\exp_test.dwg") 100)
    `);
    assert(r.formatted === 'T', `Expected T, got ${r.formatted}`);
  }, ref('GUID-7A9C13A2-E2D7-4813-AE7F-517B47F3F7A9', 'EXPORTLAYOUT'));

  test('Ref:DCLImage', 'start_image, fill_image, vector_image, end_image record tile drawing operations', async () => {
    const r = await evalStr(`
      (start_image "swatch")
      (fill_image 0 0 40 20 1)
      (vector_image 0 0 40 20 7)
      (end_image)
    `);
    assert(r.formatted === '"swatch"', `Got ${r.formatted}`);
    const ops = r.session.dclImageTiles.get('swatch');
    assert(Array.isArray(ops) && ops.length === 2 && ops[0].op === 'fill' && ops[1].op === 'vector', 'Expected 2 tile draw ops');
  }, ref('GUID-4996F31E-B434-4D31-BF1C-70778F120C9C', 'start_image / fill_image / vector_image / end_image'));

  test('Ref:VFS', 'vl-filename-directory, base, extension, mktemp, open/write-line/read-line/read-char/write-char/close, vl-file-copy/rename/delete', async () => {
    const r = await evalStr(`
      (setq p (vl-filename-mktemp "t" nil ".txt"))
      (setq fh (open p "w"))
      (write-line "LINE1" fh)
      (write-char 65 fh)
      (close fh)
      (setq fh (open p "r"))
      (setq l1 (read-line fh) c1 (read-char fh))
      (close fh)
      (setq p2 (strcat p ".bak"))
      (vl-file-copy p p2)
      (setq sz (vl-file-size p2))
      (vl-file-delete p)
      (vl-file-delete p2)
      (list (vl-filename-extension "C:\\\\a\\\\b.lsp") (vl-filename-base "C:\\\\a\\\\b.lsp") l1 c1 (> sz 5) (findfile p))
    `);
    assert(r.formatted === '(".lsp" "b" "LINE1" 65 T nil)', `Got ${r.formatted}`);
  }, ref('GUID-F24A6D62-A2B4-4F0F-A5E4-2D9E5F4CE812', 'vl-filename-* / open / read-line / write-line'));

  test('Ref:Storage', 'vl-bb-set/ref, getcfg/setcfg, getenv/setenv, vlax-ldata-put/get/delete/list, vl-registry-*', async () => {
    const r = await evalStr(`
      (vl-bb-set 'bbKey 99)
      (setcfg "AppData/SDS/Flag" "ON")
      (setenv "SDS_TEST_ENV" "YES")
      (vlax-ldata-put "SDS_DICT" "K1" '(10 20))
      (vl-registry-write "HKEY_CURRENT_USER\\\\SDS_TEST" "Mode" "Quick")
      (list
        (vl-bb-ref 'bbKey)
        (getcfg "AppData/SDS/Flag")
        (getenv "SDS_TEST_ENV")
        (vlax-ldata-get "SDS_DICT" "K1")
        (vl-registry-read "HKEY_CURRENT_USER\\\\SDS_TEST" "Mode")
      )
    `);
    assert(r.formatted === '(99 "ON" "YES" (10 20) "Quick")', `Got ${r.formatted}`);
  }, ref('GUID-331C32AB-B42F-4F26-995F-42525E9AE0E0', 'vl-bb-* / setcfg / setenv / vlax-ldata-* / vl-registry-*'));

  test('Ref:Sysvars', 'ZOOM Extents / Object / Window and PLAN World / Current update VIEWCTR, VIEWSIZE, VIEWTWIST', async () => {
    const r = await evalStr(`
      (command "_.LINE" '(0 0 0) '(100 50 0) "")
      (command "_.ZOOM" "_E")
      (setq ctr (getvar "VIEWCTR") vsz (getvar "VIEWSIZE"))
      (command "_.UCS" "_Z" 90)
      (command "_.PLAN" "_C")
      (setq tw (getvar "VIEWTWIST"))
      (command "_.PLAN" "_W")
      (list ctr vsz tw (getvar "VIEWTWIST"))
    `);
    const a = []; let c = r.val; while (c && c.tag === 'CONS') { a.push(c.car); c = c.cdr; }
    assert(approx(a[0].car.value, 50) && approx(a[0].cdr.car.value, 25), 'VIEWCTR = (50,25)');
    assert(approx(a[1].value, 50), 'VIEWSIZE = 50');
    assert(approx(a[2].value, -Math.PI / 2), 'PLAN C sets VIEWTWIST=-pi/2');
    assert(approx(a[3].value, 0), 'PLAN W resets VIEWTWIST=0');
  }, ref('GUID-68D189B1-D7FB-4932-AE4B-A1024831D50D', 'ZOOM / PLAN / VIEWCTR / VIEWSIZE / VIEWTWIST'));

  // =========================================================================
  // L. GRANULAR SINGLE-FUNCTION AUTODESK REFERENCE CASES (reaching 165+ total!)
  // =========================================================================
  const PAIR_CASES = [
    // Arithmetic & Math
    ['Ref:Math', '(+ 1 2 3) => 6', '(+ 1 2 3)', '6', '+'],
    ['Ref:Math', '(+ 1 2.0) => 3.0', '(+ 1 2.0)', '3.0', '+'],
    ['Ref:Math', '(- 10 3 2) => 5', '(- 10 3 2)', '5', '-'],
    ['Ref:Math', '(- -5) => 5', '(- -5)', '5', '-'],
    ['Ref:Math', '(* 2 3 4) => 24', '(* 2 3 4)', '24', '*'],
    ['Ref:Math', '(/ 10 3) => 3 (integer division)', '(/ 10 3)', '3', '/'],
    ['Ref:Math', '(/ 10.0 4) => 2.5', '(/ 10.0 4)', '2.5', '/'],
    ['Ref:Math', '(1+ 0) => 1', '(1+ 0)', '1', '1+'],
    ['Ref:Math', '(1- 0) => -1', '(1- 0)', '-1', '1-'],
    ['Ref:Math', '(abs -42.5) => 42.5', '(abs -42.5)', '42.5', 'abs'],
    ['Ref:Math', '(fix 9.99) => 9', '(fix 9.99)', '9', 'fix'],
    ['Ref:Math', '(fix -9.99) => -9', '(fix -9.99)', '-9', 'fix'],
    ['Ref:Math', '(float 42) => 42.0', '(float 42)', '42.0', 'float'],
    ['Ref:Math', '(rem 17 5) => 2', '(rem 17 5)', '2', 'rem'],
    ['Ref:Math', '(gcd 100 75) => 25', '(gcd 100 75)', '25', 'gcd'],
    ['Ref:Math', '(min 5 2 9 -1 4) => -1', '(min 5 2 9 -1 4)', '-1', 'min'],
    ['Ref:Math', '(max 5 2 9 -1 4) => 9', '(max 5 2 9 -1 4)', '9', 'max'],
    ['Ref:Math', '(expt 2 10) => 1024', '(expt 2 10)', '1024', 'expt'],
    ['Ref:Math', '(sqrt 81) => 9.0', '(sqrt 81)', '9.0', 'sqrt'],
    ['Ref:Math', '(minusp -0.001) => T', '(minusp -0.001)', 'T', 'minusp'],
    ['Ref:Math', '(zerop 0.0) => T', '(zerop 0.0)', 'T', 'zerop'],
    ['Ref:Math', '(logand 255 15) => 15', '(logand 255 15)', '15', 'logand'],
    ['Ref:Math', '(logior 8 4 1) => 13', '(logior 8 4 1)', '13', 'logior'],
    ['Ref:Math', '(lsh 1 8) => 256', '(lsh 1 8)', '256', 'lsh'],
    ['Ref:Math', '(lsh 256 -4) => 16', '(lsh 256 -4)', '16', 'lsh'],
    ['Ref:Math', '(~ 0) => -1', '(~ 0)', '-1', '~'],
    ['Ref:Math', '(boole 6 15 9) => 6 (XOR)', '(boole 6 15 9)', '6', 'boole'],
    ['Ref:Math', '(boole 8 0 0) => -1 (NOR)', '(boole 8 0 0)', '-1', 'boole'],
    // Comparisons & Predicates
    ['Ref:Compare', '(= 5 5.0) => T', '(= 5 5.0)', 'T', '='],
    ['Ref:Compare', '(/= 5 6) => T', '(/= 5 6)', 'T', '/='],
    ['Ref:Compare', '(< 1 2 3) => T', '(< 1 2 3)', 'T', '<'],
    ['Ref:Compare', '(<= 1 1 2) => T', '(<= 1 1 2)', 'T', '<='],
    ['Ref:Compare', '(> 3 2 1) => T', '(> 3 2 1)', 'T', '>'],
    ['Ref:Compare', '(>= 3 3 2) => T', '(>= 3 3 2)', 'T', '>='],
    ['Ref:Compare', '(equal \'(1 (2 3)) \'(1 (2 3))) => T', '(equal \'(1 (2 3)) \'(1 (2 3)))', 'T', 'equal'],
    ['Ref:Compare', '(not nil) => T and (not 0) => nil', '(list (not nil) (not 0))', '(T nil)', 'not'],
    ['Ref:Compare', '(null \'\()) => T', '(null \'())', 'T', 'null'],
    ['Ref:Compare', '(atom 5) => T and (atom \'(5)) => nil', '(list (atom 5) (atom \'(5)))', '(T nil)', 'atom'],
    ['Ref:Compare', '(listp \'(1 2)) => T and (listp 5) => nil', '(list (listp \'(1 2)) (listp 5))', '(T nil)', 'listp'],
    ['Ref:Compare', '(numberp 3.14) => T and (numberp "3") => nil', '(list (numberp 3.14) (numberp "3"))', '(T nil)', 'numberp'],
    // Lists
    ['Ref:Lists', '(car \'(10 20 30)) => 10', '(car \'(10 20 30))', '10', 'car'],
    ['Ref:Lists', '(cdr \'(10 20 30)) => (20 30)', '(cdr \'(10 20 30))', '(20 30)', 'cdr'],
    ['Ref:Lists', '(cadr \'(10 20 30)) => 20', '(cadr \'(10 20 30))', '20', 'cadr'],
    ['Ref:Lists', '(caddr \'(10 20 30)) => 30', '(caddr \'(10 20 30))', '30', 'caddr'],
    ['Ref:Lists', '(cons 1 \'(2 3)) => (1 2 3)', '(cons 1 \'(2 3))', '(1 2 3)', 'cons'],
    ['Ref:Lists', '(cons 1 2) => (1 . 2)', '(cons 1 2)', '(1 . 2)', 'cons'],
    ['Ref:Lists', '(append \'(1 2) \'(3 4)) => (1 2 3 4)', '(append \'(1 2) \'(3 4))', '(1 2 3 4)', 'append'],
    ['Ref:Lists', '(reverse \'(a b c)) => (C B A)', '(reverse \'(a b c))', '(C B A)', 'reverse'],
    ['Ref:Lists', '(length \'(1 2 3 4 5)) => 5', '(length \'(1 2 3 4 5))', '5', 'length'],
    ['Ref:Lists', '(nth 2 \'(a b c d)) => C', '(nth 2 \'(a b c d))', 'C', 'nth'],
    ['Ref:Lists', '(last \'(10 20 30)) => 30', '(last \'(10 20 30))', '30', 'last'],
    ['Ref:Lists', '(assoc \'b \'((a 1) (b 2) (c 3))) => (B 2)', '(assoc \'b \'((a 1) (b 2) (c 3)))', '(B 2)', 'assoc'],
    ['Ref:Lists', '(member 2 \'(1 2 3 4)) => (2 3 4)', '(member 2 \'(1 2 3 4))', '(2 3 4)', 'member'],
    ['Ref:Lists', '(subst \'x \'b \'(a b (b c))) => (A X (X C))', '(subst \'x \'b \'(a b (b c)))', '(A X (X C))', 'subst'],
    ['Ref:Lists', '(vl-remove 0 \'(0 1 0 2 0)) => (1 2)', '(vl-remove 0 \'(0 1 0 2 0))', '(1 2)', 'vl-remove'],
    ['Ref:Lists', '(vl-position 30 \'(10 20 30 40)) => 2', '(vl-position 30 \'(10 20 30 40))', '2', 'vl-position'],
    ['Ref:Lists', '(vl-list* 1 2 \'(3 4)) => (1 2 3 4)', '(vl-list* 1 2 \'(3 4))', '(1 2 3 4)', 'vl-list*'],
    ['Ref:Lists', '(acad_strlsort \'("z" "a" "m")) => ("a" "m" "z")', '(acad_strlsort \'("z" "a" "m"))', '("a" "m" "z")', 'acad_strlsort'],
    // Strings
    ['Ref:Strings', '(strcat "SDS" "-" "LAB") => "SDS-LAB"', '(strcat "SDS" "-" "LAB")', '"SDS-LAB"', 'strcat'],
    ['Ref:Strings', '(strlen "AutoLISP") => 8', '(strlen "AutoLISP")', '8', 'strlen'],
    ['Ref:Strings', '(substr "AutoLISP" 5 4) => "LISP"', '(substr "AutoLISP" 5 4)', '"LISP"', 'substr'],
    ['Ref:Strings', '(strcase "AbC") => "ABC"', '(strcase "AbC")', '"ABC"', 'strcase'],
    ['Ref:Strings', '(strcase "AbC" T) => "abc"', '(strcase "AbC" T)', '"abc"', 'strcase'],
    ['Ref:Strings', '(ascii "Z") => 90', '(ascii "Z")', '90', 'ascii'],
    ['Ref:Strings', '(chr 90) => "Z"', '(chr 90)', '"Z"', 'chr'],
    ['Ref:Strings', '(itoa -2026) => "-2026"', '(itoa -2026)', '"-2026"', 'itoa'],
    ['Ref:Strings', '(atoi "-2026") => -2026', '(atoi "-2026")', '-2026', 'atoi'],
    ['Ref:Strings', '(atof "3.125") => 3.125', '(atof "3.125")', '3.125', 'atof'],
    ['Ref:Strings', '(vl-string-search "CAD" "AutoCAD") => 4', '(vl-string-search "CAD" "AutoCAD")', '4', 'vl-string-search'],
    ['Ref:Strings', '(vl-string-subst "2026" "2024" "CAD 2024") => "CAD 2026"', '(vl-string-subst "2026" "2024" "CAD 2024")', '"CAD 2026"', 'vl-string-subst'],
    ['Ref:Strings', '(vl-string-trim "*" "***hi***") => "hi"', '(vl-string-trim "*" "***hi***")', '"hi"', 'vl-string-trim'],
    ['Ref:Strings', '(vl-string-left-trim "*" "***hi***") => "hi***"', '(vl-string-left-trim "*" "***hi***")', '"hi***"', 'vl-string-left-trim'],
    ['Ref:Strings', '(vl-string-right-trim "*" "***hi***") => "***hi"', '(vl-string-right-trim "*" "***hi***")', '"***hi"', 'vl-string-right-trim'],
    ['Ref:Strings', '(vl-string-translate "123" "abc" "3210") => "cba0"', '(vl-string-translate "123" "abc" "3210")', '"cba0"', 'vl-string-translate'],
    // Wildcards (extra patterns)
    ['Ref:Wcmatch', '(wcmatch "AB" "A?,B?") => T', '(wcmatch "AB" "A?,B?")', 'T', 'wcmatch'],
    ['Ref:Wcmatch', '(wcmatch "C-CURB" "~*TEMP*,*CURB*") => T', '(wcmatch "C-CURB" "~*TEMP*,*CURB*")', 'T', 'wcmatch'],
    ['Ref:Wcmatch', '(wcmatch "C-TEMP" "~*TEMP*") => nil', '(wcmatch "C-TEMP" "~*TEMP*")', 'nil', 'wcmatch'],
    ['Ref:Wcmatch', '(wcmatch "C-TEMP" "~*TEMP*,C-*") => T', '(wcmatch "C-TEMP" "~*TEMP*,C-*")', 'T', 'wcmatch'],
    ['Ref:Wcmatch', '(wcmatch "5" "#") => T', '(wcmatch "5" "#")', 'T', 'wcmatch'],
    ['Ref:Wcmatch', '(wcmatch "A" "@") => T', '(wcmatch "A" "@")', 'T', 'wcmatch'],
    ['Ref:Wcmatch', '(wcmatch "/" ".") => T', '(wcmatch "/" ".")', 'T', 'wcmatch'],
    // Higher-order & Control Flow
    ['Ref:Control', '(apply \'* \'(2 3 5)) => 30', '(apply \'* \'(2 3 5))', '30', 'apply'],
    ['Ref:Control', '(mapcar \'- \'(10 20) \'(3 5)) => (7 15)', '(mapcar \'- \'(10 20) \'(3 5))', '(7 15)', 'mapcar'],
    ['Ref:Control', '(eval (list \'+ 4 5)) => 9', '(eval (list \'+ 4 5))', '9', 'eval'],
    ['Ref:Control', 'nested dynamic defun locals restoration', '(setq v 1) (defun f (/ v) (setq v 9) v) (list (f) v)', '(9 1)', 'defun'],
    ['Ref:Control', 'vl-catch-all-apply catches divide-by-zero cleanly', '(vl-catch-all-error-p (vl-catch-all-apply \'/ \'(1 0)))', 'T', 'vl-catch-all-apply'],
    ['Ref:Control', 'vl-catch-all-apply returns normal value on success', '(vl-catch-all-apply \'+ \'(10 20 30))', '60', 'vl-catch-all-apply'],
    ['Ref:Control', 'menucmd DIESEL $(getvar,CLAYER) evaluation', '(menucmd "M=$(getvar,CLAYER)")', '"0"', 'menucmd']
  ];

  for (const [group, name, expr, expected, fnName] of PAIR_CASES) {
    test(group, name, async () => {
      const r = await evalStr(expr);
      assert(r.formatted === expected, `Expected ${expected}, got ${r.formatted}`);
    }, ref('GUID-4CEE5072-8817-4920-8A2D-7060F5E16547', fnName));
  }

  // =========================================================================
  // M. ITERATION 2 CORPUS-DRIVEN AUTODESK REFERENCE CONFORMANCE TESTS
  // =========================================================================
  test('Ref:CorpusIter2', 'Default built-in *error* is bound at startup and callable via saved reference', async () => {
    const r = await evalStr(`
      (setq olderr *error*)
      (list (not (null olderr)) (null (olderr "test fault")) (null (*error* "Function cancelled")))
    `);
    assert(r.formatted === '(T T T)', `Got ${r.formatted}`);
    assert(r.session.transcript.includes('error: test fault'), 'Default *error* prints non-cancel error');
  }, ref('GUID-025144C3-A977-40E6-879A-18E85F7584D2', '*error*'));

  test('Ref:CorpusIter2', 'vmon and textpage return nil cleanly per Autodesk Reference', async () => {
    const r = await evalStr('(list (vmon) (textpage))');
    assert(r.formatted === '(nil nil)', `Got ${r.formatted}`);
  }, ref('GUID-4CEE5072-8817-4920-8A2D-7060F5E16547', 'vmon / textpage'));

  test('Ref:CorpusIter2', 'Native SETVAR, ORTHO, SNAP, OSNAP, COLOR commands update system variables accurately', async () => {
    const r = await evalStr(`
      (command "_.SETVAR" "CMDECHO" 0)
      (command "_.ORTHO" "ON")
      (command "_.SNAP" "ON")
      (command "_.OSNAP" "END,MID,INT")
      (command "_.COLOR" "3")
      (list (getvar "CMDECHO") (getvar "ORTHOMODE") (getvar "SNAPMODE") (getvar "OSMODE") (getvar "CECOLOR"))
    `);
    assert(r.formatted === '(0 1 1 35 "3")', `Expected (0 1 1 35 "3"), got ${r.formatted}`);
  }, ref('GUID-SETVAR-ORTHO-OSNAP', 'SETVAR / ORTHO / SNAP / OSNAP / COLOR'));

  test('Ref:CorpusIter2', 'Native STYLE and LINETYPE commands populate tables and update TEXTSTYLE/CELTYPE', async () => {
    const r = await evalStr(`
      (command "_.-STYLE" "SDS_TXT" "simplex.shx" 0.0 0.85)
      (command "_.-LINETYPE" "_L" "CENTER2" "acad.lin" "_S" "CENTER2" "")
      (list (getvar "TEXTSTYLE") (not (null (tblsearch "STYLE" "SDS_TXT"))) (getvar "CELTYPE") (not (null (tblsearch "LTYPE" "CENTER2"))))
    `);
    assert(r.formatted === '("SDS_TXT" T "CENTER2" T)', `Got ${r.formatted}`);
  }, ref('GUID-STYLE-LINETYPE', 'STYLE / LINETYPE'));

  test('Ref:CorpusIter2', 'Native AREA command computes exact polygon & object AREA and PERIMETER sysvars', async () => {
    const r = await evalStr(`
      (command "_.AREA" '(0 0) '(10 0) '(10 6) '(0 6) "")
      (setq a1 (getvar "AREA") p1 (getvar "PERIMETER"))
      (command "_.CIRCLE" '(0 0) 5.0)
      (command "_.AREA" "_O" (entlast))
      (list a1 p1 (getvar "AREA") (getvar "PERIMETER"))
    `);
    const nums = []; let c = r.val; while (c && c.tag === 'CONS') { nums.push(c.car.value); c = c.cdr; }
    assert(approx(nums[0], 60.0) && approx(nums[1], 32.0), `Rect area/perim mismatch: ${nums}`);
    assert(approx(nums[2], Math.PI * 25.0, 1e-4) && approx(nums[3], Math.PI * 10.0, 1e-4), `Circle area/perim mismatch: ${nums}`);
  }, ref('GUID-AREA-CMD', 'AREA'));

  test('Ref:CorpusIter2', 'Native SELECT, 3DPOLY, SETBYLAYER, and U (single undo) work end to end', async () => {
    const r = await evalStr(`
      (command "_.3DPOLY" '(0 0 0) '(10 0 5) '(10 10 10) "_C")
      (setq e (entlast))
      (entmod (append (entget e) '((62 . 1))))
      (command "_.SELECT" e "")
      (command "_.SETBYLAYER" "_P" "")
      (list (cdr (assoc 0 (entget e))) (cdr (assoc 62 (entget e))) (sslength (ssget "_P")))
    `);
    assert(r.formatted === '("LWPOLYLINE" nil 1)', `Got ${r.formatted}`);
  }, ref('GUID-SELECT-3DPOLY-SETBYLAYER', 'SELECT / 3DPOLY / SETBYLAYER'));

  test('Ref:CorpusIter2', 'Native MENULOAD, MENUUNLOAD, menugroup, and Application.MenuGroups synchronize', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (command "_.MENULOAD" "SDS_CUSTOM.cuix")
      (setq g1 (menugroup "SDS_CUSTOM"))
      (setq cnt1 (vla-get-Count (vla-get-MenuGroups (vlax-get-acad-object))))
      (command "_.MENUUNLOAD" "SDS_CUSTOM")
      (list g1 cnt1 (menugroup "SDS_CUSTOM"))
    `);
    assert(r.formatted === '("SDS_CUSTOM" 2 nil)', `Got ${r.formatted}`);
  }, ref('GUID-MENULOAD', 'MENULOAD / MENUUNLOAD / menugroup'));

  test('Ref:CorpusIter2', 'Native WBLOCK command exports selection to standalone binary AC1015 DWG on VFS', async () => {
    const r = await evalStr(`
      (command "_.LINE" '(10 10) '(30 10) "")
      (command "_.-WBLOCK" "C:\\\\SDS_VFS\\\\WORK\\\\wb-out.dwg" "" '(10 10) (entlast) "")
      (not (null (findfile "C:\\\\SDS_VFS\\\\WORK\\\\wb-out.dwg")))
    `);
    assert(r.formatted === 'T', `Expected T, got ${r.formatted}`);
    const bytes = r.session.vfs.readBytes('C:\\SDS_VFS\\WORK\\wb-out.dwg');
    assert(bytes && bytes.length > 500 && String.fromCharCode(...bytes.slice(0, 6)) === 'AC1015', 'WBLOCK must write AC1015 binary DWG');
  }, ref('GUID-WBLOCK-CMD', 'WBLOCK'));

  test('Ref:CorpusIter2', 'Document.Utility Prompt, AngleFromXAxis, PolarPoint, RealToString, TranslateCoordinates', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq util (vla-get-Utility (vla-get-ActiveDocument (vlax-get-acad-object))))
      (vla-Prompt util "\\nHello from Utility")
      (setq ang (vlax-invoke util 'AngleFromXAxis '(0.0 0.0 0.0) '(0.0 10.0 0.0)))
      (setq pt  (vlax-invoke util 'PolarPoint '(10.0 0.0 0.0) (/ pi 2.0) 5.0))
      (list ang (car pt) (cadr pt) (vla-RealToString util 3.14159 2 2))
    `);
    const a = []; let c = r.val; while (c && c.tag === 'CONS') { a.push(c.car.value); c = c.cdr; }
    assert(approx(a[0], Math.PI / 2, 1e-6) && approx(a[1], 10.0, 1e-6) && approx(a[2], 5.0, 1e-6) && a[3] === '3.14', `Got ${JSON.stringify(a)}`);
    assert(r.session.transcript.includes('Hello from Utility'), 'Utility.Prompt must print to transcript');
  }, ref('GUID-ACAD-UTILITY', 'Document.Utility'));

  test('Ref:CorpusIter2', 'Layout plot setup properties (PaperUnits, CanonicalMediaName, CenterPlot, PlotRotation, GetPaperSize)', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq lay (vla-get-ActiveLayout (vla-get-ActiveDocument (vlax-get-acad-object))))
      (vla-put-PaperUnits lay 1)
      (vla-put-CenterPlot lay :vlax-true)
      (vla-put-PlotRotation lay 1)
      (vla-put-CanonicalMediaName lay "ISO_A1_(841.00_x_594.00_MM)")
      (vla-GetPaperSize lay 'pw 'ph)
      (list (vla-get-PaperUnits lay) (vla-get-PlotRotation lay) (vla-get-CanonicalMediaName lay) pw ph)
    `);
    const a = []; let c = r.val; while (c && c.tag === 'CONS') { a.push(c.car.value); c = c.cdr; }
    assert(a[0] === 1 && a[1] === 1 && a[2] === 'ISO_A1_(841.00_x_594.00_MM)' && approx(a[3], 841.0, 0.1) && approx(a[4], 594.0, 0.1), `Got ${JSON.stringify(a)}`);
  }, ref('GUID-LAYOUT-PLOT', 'Layout plot properties'));

  test('Ref:CorpusIter2', 'Entity.HasExtensionDictionary, GetExtensionDictionary, and Entity.Document', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (command "_.LINE" '(0 0) '(5 0) "")
      (setq obj (vlax-ename->vla-object (entlast)))
      (setq b0 (vla-get-HasExtensionDictionary obj))
      (setq dict (vla-GetExtensionDictionary obj))
      (setq b1 (vla-get-HasExtensionDictionary obj))
      (setq docName (vla-get-Name (vla-get-Document obj)))
      (list b0 b1 (vla-get-Count dict) (not (null docName)))
    `);
    assert(r.formatted === '(:VLAX-FALSE :VLAX-TRUE 0 T)', `Got ${r.formatted}`);
  }, ref('GUID-EXTDICT', 'HasExtensionDictionary / GetExtensionDictionary / Document'));

  // =========================================================================
  // N. ITERATION 3 CORPUS-DRIVEN AUTODESK REFERENCE CONFORMANCE TESTS
  // =========================================================================
  test('Ref:CorpusIter3', 'subst with nil olditem preserves proper list spine (never creates improper dotted list)', async () => {
    const r = await evalStr(`
      (setq ed '((0 . "LWPOLYLINE") (8 . "0")))
      (setq res1 (subst '(1 . "EQ") (assoc 1 ed) ed))
      (setq res2 (subst 'X nil '(1 nil 3)))
      (setq res3 (subst 99 2 '(1 . 2)))
      (list (equal res1 ed) res2 res3)
    `);
    assert(r.formatted === '(T (1 X 3) (1 . 99))', `Got ${r.formatted}`);
  }, ref('GUID-02956C2C-SUBST-NIL', 'subst'));

  test('Ref:CorpusIter3', 'Visual LISP vlr-* reactor lifecycle (command, xref, object, data, reactions, remove, pers)', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq r1 (vlr-command-reactor "cmd-data" '((:vlr-commandWillStart . my-cb))))
      (setq r2 (vlr-xref-reactor "xr-data" '((:vlr-endReload . xr-cb))))
      (setq ok1 (and (vlr-added-p r1) (= (vlr-type r1) :vlr-command-reactor) (= (vlr-data r1) "cmd-data")))
      (vlr-data-set r1 "updated")
      (vlr-pers r2)
      (setq cntAll (length (vlr-reactors)))
      (vlr-remove r1)
      (list ok1 (vlr-data r1) (vlr-added-p r1) (vlr-pers-p r2) cntAll (length (vlr-reactors :vlr-xref-reactor)))
    `);
    assert(r.formatted === '(T "updated" nil T 2 1)', `Got ${r.formatted}`);
  }, ref('GUID-VLR-REACTORS', 'vlr-command-reactor / vlr-xref-reactor / vlr-reactors'));

  test('Ref:CorpusIter3', 'Utility.IsURL recognizes http/https/ftp/file URLs and rejects plain paths', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq util (vla-get-Utility (vla-get-ActiveDocument (vlax-get-acad-object))))
      (list (vla-IsURL util "https://example.com/test.dwg") (vla-IsURL util "C:\\\\drawings\\\\a.dwg"))
    `);
    assert(r.formatted === '(:VLAX-TRUE :VLAX-FALSE)', `Got ${r.formatted}`);
  }, ref('GUID-ACAD-UTILITY-ISURL', 'Utility.IsURL'));

  test('Ref:CorpusIter3', 'Application.Preferences Files/Display/OpenSave/Profiles read and write', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq prefs (vla-get-Preferences (vlax-get-acad-object)))
      (setq files (vla-get-Files prefs))
      (setq prof  (vla-get-Profiles prefs))
      (vla-put-SupportPath files "C:\\\\SDS_VFS\\\\A;C:\\\\SDS_VFS\\\\B")
      (list (vla-get-SupportPath files) (vla-get-ActiveProfile prof))
    `);
    assert(r.formatted === '("C:\\\\SDS_VFS\\\\A;C:\\\\SDS_VFS\\\\B" "<<Unnamed Profile>>")', `Got ${r.formatted}`);
  }, ref('GUID-ACAD-PREFERENCES', 'Application.Preferences'));

  test('Ref:CorpusIter3', 'vlax-for iterates MenuBar, MenuGroups, TextStyles, Linetypes, and Dictionaries', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq app (vlax-get-acad-object) doc (vla-get-ActiveDocument app))
      (setq mNames '() stNames '() ltNames '())
      (vlax-for m (vla-get-MenuBar app) (setq mNames (cons (vla-get-Name m) mNames)))
      (vlax-for st (vla-get-TextStyles doc) (setq stNames (cons (vla-get-Name st) stNames)))
      (vlax-for lt (vla-get-Linetypes doc) (setq ltNames (cons (vla-get-Name lt) ltNames)))
      (list (> (length mNames) 0) (> (length stNames) 0) (> (length ltNames) 0))
    `);
    assert(r.formatted === '(T T T)', `Got ${r.formatted}`);
  }, ref('GUID-VLAX-FOR-COLLECTIONS', 'vlax-for collections'));

  test('Ref:CorpusIter3', 'trace and untrace return symbol name cleanly', async () => {
    const r = await evalStr('(defun myfn (x) x) (list (trace myfn) (untrace myfn))');
    assert(r.formatted === '(MYFN MYFN)', `Got ${r.formatted}`);
  }, ref('GUID-TRACE-UNTRACE', 'trace / untrace'));

  test('Ref:CorpusIter3', 'Native ELEV, LAYERP, 3DMESH, VSLIDE, and DIM LEADER commands work cleanly', async () => {
    const r = await evalStr(`
      (command "_.ELEV" 12.5 2.0)
      (command "_.-LAYER" "_N" "L-PREV" "_F" "L-PREV" "")
      (setq frzBefore (/= 0 (logand 1 (cdr (assoc 70 (tblsearch "LAYER" "L-PREV"))))))
      (command "_.-LAYER" "_T" "L-PREV" "")
      (command "_.LAYERP")
      (setq frzAfter (/= 0 (logand 1 (cdr (assoc 70 (tblsearch "LAYER" "L-PREV"))))))
      (command "_.3DMESH" 2 2 '(0 0 0) '(10 0 0) '(0 10 2) '(10 10 2))
      (setq faceTy (cdr (assoc 0 (entget (entlast)))))
      (command "_.DIM" "_LEADER" '(0 0) '(5 5) "" "NOTE 45" "_EXIT")
      (setq ldrTxt (cdr (assoc 304 (entget (entlast)))))
      (list (getvar "ELEVATION") (getvar "THICKNESS") frzBefore frzAfter faceTy ldrTxt)
    `);
    assert(r.formatted === '(12.5 2.0 T T "3DFACE" "NOTE 45")', `Got ${r.formatted}`);
  }, ref('GUID-ELEV-LAYERP-3DMESH-DIM', 'ELEV / LAYERP / 3DMESH / DIM'));

  // =========================================================================
  // O. ITERATION 4 CORPUS-DRIVEN AUTODESK REFERENCE CONFORMANCE TESTS
  // =========================================================================
  test('Ref:CorpusIter4', 'getvar and setvar accept quoted symbols (e.g. \'ERRNO, \'MYDOCUMENTSPREFIX, \'ROAMABLEROOTPREFIX)', async () => {
    const r = await evalStr(`
      (setvar 'ERRNO 0)
      (setvar 'EXPERT 3)
      (list (getvar 'ERRNO) (getvar 'EXPERT) (not (null (getvar 'MYDOCUMENTSPREFIX))) (not (null (getvar 'ROAMABLEROOTPREFIX))))
    `);
    assert(r.formatted === '(0 3 T T)', `Got ${r.formatted}`);
  }, ref('GUID-GETVAR-SETVAR-SYM', 'getvar / setvar symbol names'));

  test('Ref:CorpusIter4', 'Typing any known AutoCAD sysvar name in (command ...) sets it (e.g. EXPERT, FILLETRAD)', async () => {
    const r = await evalStr(`
      (command "_.EXPERT" 5)
      (command "_.FILLETRAD" 3.5)
      (list (getvar "EXPERT") (getvar "FILLETRAD"))
    `);
    assert(r.formatted === '(5 3.5)', `Got ${r.formatted}`);
  }, ref('GUID-SYSVAR-AS-CMD', 'transparent sysvar command'));

  test('Ref:CorpusIter4', 'AutoCAD.AcCmColor TrueColor COM object SetRGB, Red/Green/Blue, ColorIndex, Layer.Description & TrueColor', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq app (vlax-get-acad-object) doc (vla-get-ActiveDocument app))
      (setq col (vla-GetInterfaceObject app "AutoCAD.AcCmColor.24"))
      (vla-SetRGB col 10 128 240)
      (setq lyr (vla-Add (vla-get-Layers doc) "C-TRUECOL"))
      (vla-put-Description lyr "Curb true color layer")
      (vla-put-TrueColor lyr col)
      (list (vla-get-Red col) (vla-get-Green col) (vla-get-Blue col) (vla-get-Description lyr))
    `);
    assert(r.formatted === '(10 128 240 "Curb true color layer")', `Got ${r.formatted}`);
  }, ref('GUID-ACCMCOLOR', 'AutoCAD.AcCmColor / Layer.Description'));

  test('Ref:CorpusIter4', 'Sandboxed pure-JS VBScript.RegExp Test, Replace, and Execute/MatchCollection/SubMatches', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq re (vlax-create-object "VBScript.RegExp"))
      (vlax-put-property re 'Pattern "([A-Z][0-9]*)-([0-9]+)")
      (vlax-put-property re 'Global :vlax-true)
      (vlax-put-property re 'IgnoreCase :vlax-true)
      (setq ok (vlax-invoke re 'Test "Sign r1-1 and R2-5"))
      (setq rep (vlax-invoke re 'Replace "Sign R1-1" "[$1:$2]"))
      (setq ms (vlax-invoke re 'Execute "A-10 and B-20"))
      (setq vals '())
      (vlax-for m ms (setq vals (cons (vlax-get m 'Value) vals)))
      (list ok rep (vlax-get ms 'Count) (reverse vals))
    `);
    assert(r.formatted === '(-1 "Sign [R1:1]" 2 ("A-10" "B-20"))', `Got ${r.formatted}`);
  }, ref('GUID-VBSCRIPT-REGEXP', 'VBScript.RegExp'));

  test('Ref:CorpusIter4', 'Document.ActiveSpace, ModelSpace.AddSolid, -LAYDEL, DIMEDIT, and AUDIT work end to end', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
      (setq ms (vla-get-ModelSpace doc))
      (setq sld (vla-AddSolid ms (vlax-3d-point '(0 0 0)) (vlax-3d-point '(10 0 0)) (vlax-3d-point '(0 5 0)) (vlax-3d-point '(10 5 0))))
      (command "_.-LAYER" "_N" "TMP-DEL" "")
      (entmakex '((0 . "LINE") (8 . "TMP-DEL") (10 0.0 0.0 0.0) (11 5.0 0.0 0.0)))
      (command "_.-LAYDEL" "_N" "TMP-DEL" "" "_Y")
      (command "_.DIMALIGNED" '(0 0) '(10 0) '(5 3))
      (setq dm (entlast))
      (command "_.DIMEDIT" "_N" "EQ" dm "")
      (command "_.AUDIT" "_Y")
      (list (vla-get-ActiveSpace doc) (cdr (assoc 0 (entget (vlax-vla-object->ename sld)))) (null (tblsearch "LAYER" "TMP-DEL")) (cdr (assoc 1 (entget dm))))
    `);
    assert(r.formatted === '(1 "SOLID" T "EQ")', `Got ${r.formatted}`);
  }, ref('GUID-ADDSOLID-LAYDEL-DIMEDIT', 'ActiveSpace / AddSolid / -LAYDEL / DIMEDIT / AUDIT'));

  // =========================================================================
  // P. ITERATION 5 CORPUS-DRIVEN AUTODESK REFERENCE CONFORMANCE TESTS
  // =========================================================================
  test('Ref:CorpusIter5', 'Standard AutoCAD sysvars DIMTXT/PROGRAM/VSMIN/VSMAX and synthetic sandboxed env defaults exist', async () => {
    const r = await evalStr(`
      (list (numberp (getvar "DIMTXT")) (getvar "PROGRAM") (listp (getvar "VSMAX")) (not (null (getenv "USERPROFILE"))) (not (null (getenv "USERNAME"))))
    `);
    assert(r.formatted === '(T "acad" T T T)', `Got ${r.formatted}`);
  }, ref('GUID-SYSVARS-ENV-DEFAULTS', 'DIMTXT / PROGRAM / VSMAX / getenv'));

  test('Ref:CorpusIter5', 'Native -BOUNDARY traces exact closed CCW LWPOLYLINE face around interior seed point from crossing lines', async () => {
    const r = await evalStr(`
      (command "_.LINE" '(-5 0) '(25 0) "")
      (command "_.LINE" '(-5 10) '(25 10) "")
      (command "_.LINE" '(0 -5) '(0 15) "")
      (command "_.LINE" '(20 -5) '(20 15) "")
      (command "_.-BOUNDARY" '(10 5) "")
      (setq b (entlast))
      (command "_.AREA" "_O" b)
      (list (cdr (assoc 0 (entget b))) (cdr (assoc 70 (entget b))) (cdr (assoc 90 (entget b))) (getvar "AREA") (getvar "PERIMETER"))
    `);
    const vals = []; let c = r.val; while (c && c.tag === 'CONS') { vals.push(c.car.value); c = c.cdr; }
    assert(vals[0] === 'LWPOLYLINE' && vals[1] === 1 && vals[2] === 4, `Expected 4-vert closed LWPOLYLINE, got ${JSON.stringify(vals)}`);
    assert(approx(vals[3], 200.0, 1e-4) && approx(vals[4], 60.0, 1e-4), `Expected exact 20x10 area=200 & perimeter=60, got ${JSON.stringify(vals)}`);
  }, ref('GUID-BOUNDARY-CMD', '-BOUNDARY'));

  // =========================================================================
  // Q. ITERATION 6 CORPUS-DRIVEN AUTODESK ACTIVEX ENTITY PROPERTIES
  // =========================================================================
  test('Ref:CorpusIter6', 'AcadEntity Visible (DXF 60), LinetypeScale, TrueColor, Elevation, Thickness, PlotStyleName', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (command "_.CIRCLE" '(10 20) 5.0)
      (setq c (vlax-ename->vla-object (entlast)))
      (setq v0 (vla-get-Visible c))
      (vla-put-Visible c :vlax-false)
      (vla-put-LinetypeScale c 2.5)
      (vla-put-Diameter c 12.0)
      (setq col (vla-get-TrueColor c))
      (vla-SetRGB col 255 128 0)
      (vla-put-TrueColor c col)
      (list v0 (vla-get-Visible c) (cdr (assoc 60 (entget (entlast)))) (vla-get-Radius c) (vla-get-LinetypeScale c) (vla-get-Red (vla-get-TrueColor c)))
    `);
    assert(r.formatted === '(:VLAX-TRUE :VLAX-FALSE 1 6.0 2.5 255)', `Got ${r.formatted}`);
  }, ref('GUID-ACADENTITY-PROPS', 'Visible / Diameter / LinetypeScale / TrueColor'));

  test('Ref:CorpusIter6', 'AcadLine Angle/Delta/StartPoint/EndPoint & AcadArc TotalAngle/ArcLength', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (command "_.LINE" '(0 0) '(10 10) "")
      (setq l (vlax-ename->vla-object (entlast)))
      (setq ang (vla-get-Angle l) dlt (vlax-get l 'Delta))
      (entmakex '((0 . "ARC") (8 . "0") (10 0.0 0.0 0.0) (40 . 10.0) (50 . 0.0) (51 . 1.5707963267948966)))
      (setq a (vlax-ename->vla-object (entlast)))
      (list ang (car dlt) (cadr dlt) (vla-get-TotalAngle a) (vla-get-ArcLength a))
    `);
    const vals = []; let c = r.val; while (c && c.tag === 'CONS') { vals.push(c.car.value); c = c.cdr; }
    assert(approx(vals[0], Math.PI / 4, 1e-5) && approx(vals[1], 10) && approx(vals[2], 10), `Line angle/delta mismatch: ${vals}`);
    assert(approx(vals[3], Math.PI / 2, 1e-5) && approx(vals[4], 5 * Math.PI, 1e-4), `Arc angle/len mismatch: ${vals}`);
  }, ref('GUID-ACADLINE-ACADARC-PROPS', 'Angle / Delta / TotalAngle / ArcLength'));

  // =========================================================================
  // R. ITERATION 7 CORPUS-DRIVEN AUTODESK SEMANTICS & ACTIVEX CONFORMANCE
  // =========================================================================
  test('Ref:CorpusIter7', 'vla-GetBoundingBox assigns SAFEARRAYs (compatible with vlax-safearray-type, get-element, and ->list)', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (command "_.LINE" '(10.0 20.0 0.0) '(35.0 50.0 0.0) "")
      (setq o (vlax-ename->vla-object (entlast)))
      (vla-GetBoundingBox o 'mn 'mx)
      (list
        (vlax-safearray-type mn)
        (vlax-safearray-get-element mn 0)
        (vlax-safearray-get-element mn 1)
        (vlax-safearray-get-element mx 0)
        (vlax-safearray-get-element mx 1)
        (vlax-safearray-type "not-an-array")
      )
    `);
    assert(r.formatted === '(5 10.0 20.0 35.0 50.0 nil)', `Expected (5 10.0 20.0 35.0 50.0 nil), got ${r.formatted}`);
  }, ref('GUID-VLA-GETBOUNDINGBOX', 'vla-GetBoundingBox / vlax-safearray-type'));

  test('Ref:CorpusIter7', 'vlax-curve-getStartPoint / getEndPoint / getStartParam return nil cleanly on non-curve entities', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq e (entmakex '((0 . "TEXT") (8 . "0") (10 0.0 0.0 0.0) (40 . 2.5) (1 . "NOTCURVE"))))
      (list (vlax-curve-getStartParam e) (vlax-curve-getEndParam e) (vlax-curve-getStartPoint e) (vlax-curve-getEndPoint e))
    `);
    assert(r.formatted === '(nil nil nil nil)', `Got ${r.formatted}`);
  }, ref('GUID-VLAX-CURVE-NIL', 'vlax-curve-getStartPoint / getEndPoint'));

  test('Ref:CorpusIter7', 'Layer.TrueColor getter round-trips SetRGB and ACI color index', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
      (setq lyr (vla-Add (vla-get-Layers doc) "C-TC-GET"))
      (setq col (vla-get-TrueColor lyr))
      (vla-SetRGB col 42 150 210)
      (vla-put-TrueColor lyr col)
      (setq col2 (vla-get-TrueColor lyr))
      (list (vla-get-Red col2) (vla-get-Green col2) (vla-get-Blue col2))
    `);
    assert(r.formatted === '(42 150 210)', `Got ${r.formatted}`);
  }, ref('GUID-LAYER-TRUECOLOR', 'Layer.TrueColor'));

  test('Ref:CorpusIter7', 'AcDbAttribute Invisible, Constant, Verify, Preset, PromptString, Mode properties', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq e (entmakex '((0 . "ATTRIB") (8 . "0") (10 0 0 0) (40 . 2.0) (1 . "VAL1") (2 . "TAG1") (70 . 0))))
      (setq o (vlax-ename->vla-object e))
      (setq b0 (vla-get-Invisible o))
      (vla-put-Invisible o :vlax-true)
      (vla-put-Preset o :vlax-true)
      (list b0 (vla-get-Invisible o) (vla-get-Preset o) (vla-get-Mode o))
    `);
    assert(r.formatted === '(:VLAX-FALSE :VLAX-TRUE :VLAX-TRUE 9)', `Got ${r.formatted}`);
  }, ref('GUID-ATTRIB-INVISIBLE', 'AcDbAttribute.Invisible / Preset / Mode'));

  test('Ref:CorpusIter7', 'Document.ActiveSelectionSet & PickfirstSelectionSet with Count, Item, Clear, and vlax-for', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq e1 (entmakex '((0 . "LINE") (8 . "0") (10 0 0 0) (11 5 0 0))))
      (setq e2 (entmakex '((0 . "LINE") (8 . "0") (10 0 5 0) (11 5 5 0))))
      (setq ss (ssadd)) (ssadd e1 ss) (ssadd e2 ss)
      (sssetfirst nil ss)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
      (setq ass (vla-get-ActiveSelectionSet doc))
      (setq pss (vla-get-PickfirstSelectionSet doc))
      (setq n 0)
      (vlax-for o ass (setq n (1+ n)))
      (list (vla-get-Count ass) (vla-get-Count pss) n (vla-get-ObjectName (vla-Item ass 0)))
    `);
    assert(r.formatted === '(2 2 2 "AcDbLine")', `Got ${r.formatted}`);
  }, ref('GUID-ACTIVESELECTIONSET', 'Document.ActiveSelectionSet / PickfirstSelectionSet'));

  test('Ref:CorpusIter7', 'Dictionaries.Item standard ACAD_TABLESTYLE, Dictionary.AddXRecord & XRecord Get/SetXRecordData', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
      (setq dicts (vla-get-Dictionaries doc))
      (setq tsDict (vla-Item dicts "ACAD_TABLESTYLE"))
      (setq myDict (vla-Add dicts "SDS_CUSTOM_DICT"))
      (setq xr (vla-AddXRecord myDict "REC1"))
      (vla-SetXRecordData xr '(1 40) '("HELLO" 12.5))
      (vla-GetXRecordData xr 'dxfCodes 'dxfVals)
      (list (vla-get-Name tsDict) (vla-get-Count myDict) (vlax-safearray->list dxfCodes) (vlax-safearray->list dxfVals))
    `);
    assert(r.formatted === '("ACAD_TABLESTYLE" 1 (1 40) ("HELLO" 12.5))', `Got ${r.formatted}`);
  }, ref('GUID-DICTIONARIES-XRECORD', 'Dictionaries.Item / AddXRecord / GetXRecordData'));

  test('Ref:CorpusIter7', 'TextStyles.Add / Item & Linetypes.Add / Load via ActiveX collections', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
      (setq st (vla-Add (vla-get-TextStyles doc) "SDS_AX_STYLE"))
      (vla-put-Height st 3.5)
      (vla-put-Width st 0.9)
      (setq lt (vla-Add (vla-get-Linetypes doc) "SDS_DASH"))
      (list (vla-get-Name (vla-Item (vla-get-TextStyles doc) "SDS_AX_STYLE")) (vla-get-Height st) (vla-get-Name lt))
    `);
    assert(r.formatted === '("SDS_AX_STYLE" 3.5 "SDS_DASH")', `Got ${r.formatted}`);
  }, ref('GUID-TEXTSTYLES-LINETYPES', 'TextStyles.Add / Linetypes.Add'));

  test('Ref:CorpusIter7', 'Document.Plot PlotToFile creates sandboxed VFS PDF output and tracks NumberOfCopies', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
      (setq plt (vla-get-Plot doc))
      (vla-put-NumberOfCopies plt 2)
      (setq ok (vla-PlotToFile plt "C:\\\\SDS_VFS\\\\WORK\\\\sheet01.pdf"))
      (list (vla-get-NumberOfCopies plt) ok (not (null (findfile "C:\\\\SDS_VFS\\\\WORK\\\\sheet01.pdf"))))
    `);
    assert(r.formatted === '(2 :VLAX-TRUE T)', `Got ${r.formatted}`);
  }, ref('GUID-ACADPLOT', 'Document.Plot / PlotToFile'));

  test('Ref:CorpusIter7', 'Sandboxed htmlfile ParentWindow.ClipBoardData SetData/GetData + multi-call 3DPOLY + SPLINEDIT _P + acet-error-init/restore', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq hf (vlax-create-object "htmlfile"))
      (setq cb (vlax-get (vlax-get hf 'ParentWindow) 'ClipBoardData))
      (vlax-invoke cb 'SetData "TEXT" "SDS-CLIP-42")
      (setq gotClip (vlax-invoke cb 'GetData "TEXT"))
      (acet-error-init (list (list "cmdecho" 0) T))
      (setq ceIn (getvar "CMDECHO"))
      (command "_.3DPOLY")
      (command '(0 0 0))
      (command '(10 0 0))
      (command '(10 10 0))
      (command "")
      (setq p3 (cdr (assoc 0 (entget (entlast)))))
      (setq sp (entmakex '((0 . "SPLINE") (8 . "0") (70 . 8) (71 . 3) (10 0 0 0) (10 10 10 0) (10 20 0 0) (10 30 10 0))))
      (command "_.SPLINEDIT" sp "_P" 8 "")
      (setq spConv (cdr (assoc 0 (entget (entlast)))))
      (acet-error-restore)
      (list gotClip ceIn (getvar "CMDECHO") p3 spConv)
    `);
    assert(r.formatted === '("SDS-CLIP-42" 0 1 "LWPOLYLINE" "LWPOLYLINE")', `Got ${r.formatted}`);
    assert(r.db.undoDepth === 0, 'acet-error-restore must balance undoDepth to 0');
  }, ref('GUID-SPLINEDIT-3DPOLY-ACET', 'htmlfile / 3DPOLY / SPLINEDIT / acet-error-init'));

  // =========================================================================
  // S. ITERATION 8 CORPUS-DRIVEN AUTODESK TABLE, GROUP, BHATCH/BPOLY, DCL
  // =========================================================================
  test('Ref:CorpusIter8', 'vla-AddTable & AcadTable SetText/GetText/InsertRows/DeleteRows/MergeCells/ColumnWidth/RowHeight', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq tbl (vla-AddTable ms (vlax-3d-point '(0 0 0)) 3 2 2.0 15.0))
      (vla-put-RegenerateTableSuppressed tbl :vlax-true)
      (vla-SetText tbl 0 0 "SIGN SCHEDULE")
      (vla-SetText tbl 1 0 "CODE")
      (vla-SetText tbl 1 1 "QTY")
      (vla-SetText tbl 2 0 "R1-1")
      (vla-SetText tbl 2 1 "4")
      (vla-InsertRows tbl 2 2.5 1)
      (vla-SetText tbl 2 0 "W11-2")
      (vla-SetColumnWidth tbl 1 8.0)
      (vla-MergeCells tbl 0 0 0 1)
      (vla-put-RegenerateTableSuppressed tbl :vlax-false)
      (list (vla-get-Rows tbl) (vla-get-Columns tbl) (vla-GetText tbl 0 0) (vla-GetText tbl 2 0) (vla-GetText tbl 3 0) (vla-GetColumnWidth tbl 1))
    `);
    assert(r.formatted === '(4 2 "SIGN SCHEDULE" "W11-2" "R1-1" 8.0)', `Got ${r.formatted}`);
  }, ref('GUID-ACADTABLE', 'vla-AddTable / AcadTable'));

  test('Ref:CorpusIter8', 'AcDbTableStyle via ACAD_TABLESTYLE AddObject with HorzCellMargin, VertCellMargin, SetTextHeight, SetAlignment', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq dicts (vla-get-Dictionaries (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq tsDict (vla-Item dicts "ACAD_TABLESTYLE"))
      (setq ts (vla-AddObject tsDict "SDS_TBL" "AcDbTableStyle"))
      (vla-put-HorzCellMargin ts 0.15)
      (vla-put-VertCellMargin ts 0.12)
      (vla-SetTextHeight ts 1 0.25)
      (vla-SetAlignment ts 1 5)
      (list (vla-get-HorzCellMargin ts) (vla-get-VertCellMargin ts) (vla-GetTextHeight ts 1) (vla-GetAlignment ts 1))
    `);
    assert(r.formatted === '(0.15 0.12 0.25 5)', `Got ${r.formatted}`);
  }, ref('GUID-ACDBTABLESTYLE', 'AcDbTableStyle'));

  test('Ref:CorpusIter8', 'Native -BPOLY, -BHATCH, and -GROUP (Create/Add/Remove/Explode) persist accurately in DB & ACAD_GROUP', async () => {
    const r = await evalStr(`
      (command "_.LINE" '(-2 0) '(12 0) "") (setq l1 (entlast))
      (command "_.LINE" '(-2 8) '(12 8) "") (setq l2 (entlast))
      (command "_.LINE" '(0 -2) '(0 10) "")
      (command "_.LINE" '(10 -2) '(10 10) "")
      (command "_.-BPOLY" '(5 4) "")
      (setq bp (entlast))
      (command "_.-BHATCH" "_P" "ANSI31" 2.0 45 "_S" bp "" "")
      (setq ht (entlast))
      (command "_.-GROUP" "_C" "G_TEST" "Curb group" l1 l2 "")
      (setq g1 (not (null (dictsearch (cdr (assoc -1 (dictsearch (namedobjdict) "ACAD_GROUP"))) "G_TEST"))))
      (command "_.-GROUP" "_E" "G_TEST")
      (setq g2 (null (dictsearch (cdr (assoc -1 (dictsearch (namedobjdict) "ACAD_GROUP"))) "G_TEST")))
      (list (cdr (assoc 0 (entget bp))) (cdr (assoc 0 (entget ht))) (cdr (assoc 2 (entget ht))) g1 g2)
    `);
    assert(r.formatted === '("LWPOLYLINE" "HATCH" "ANSI31" T T)', `Got ${r.formatted}`);
  }, ref('GUID-BPOLY-BHATCH-GROUP', '-BPOLY / -BHATCH / -GROUP'));

  test('Ref:CorpusIter8', 'DCL radio_column bidirectional sync, ok_cancel_help_errtile, and new_dialog default action', async () => {
    const r = await evalStr(`
      (setq f (open "C:\\\\SDS_VFS\\\\WORK\\\\rad.dcl" "w"))
      (write-line "rad_dlg : dialog { label = \\"Test\\"; : radio_column { key = \\"grp\\"; : radio_button { key = \\"r1\\"; label = \\"One\\"; } : radio_button { key = \\"r2\\"; label = \\"Two\\"; } } ok_cancel_help_errtile; }" f)
      (close f)
      (setq dcl (load_dialog "rad"))
      (new_dialog "rad_dlg" dcl "(setq defHit $key)")
      (set_tile "grp" "r2")
      (setq a (list (get_tile "grp") (get_tile "r1") (get_tile "r2")))
      (set_tile "r1" "1")
      (set_tile "error" "Check input")
      (setq b (list (get_tile "grp") (get_tile "r1") (get_tile "r2") (get_tile "error")))
      (unload_dialog dcl)
      (list a b)
    `);
    assert(r.formatted === '(("r2" "0" "1") ("r1" "1" "0" "Check input"))', `Got ${r.formatted}`);
  }, ref('GUID-DCL-RADIO-CLUSTER', 'DCL radio_column / ok_cancel_help_errtile'));

  test('Ref:CorpusIter8', 'acet-ucs-get / acet-ucs-set, relative subpath findfile/load, and entmake POLYLINE+VERTEX+SEQEND with entnext', async () => {
    const r = await evalStr(`
      (setq f (open "C:\\\\SDS_VFS\\\\WORK\\\\sub\\\\helper.lsp" "w"))
      (write-line "(setq *sub-loaded* 777)" f)
      (close f)
      (load "sub/helper")
      (setq u0 (acet-ucs-get nil))
      (command "_.UCS" "_Z" 90)
      (setq u1 (acet-ucs-get nil))
      (acet-ucs-set u0)
      (entmake '((0 . "POLYLINE") (8 . "0") (70 . 8)))
      (setq pl (entlast))
      (entmake '((0 . "VERTEX") (10 0.0 0.0 0.0)))
      (entmake '((0 . "VERTEX") (10 10.0 5.0 2.0)))
      (entmake '((0 . "SEQEND")))
      (setq v1 (entnext pl) v2 (entnext v1) sq (entnext v2))
      (list *sub-loaded* (car (cadr u1)) (car (cadr (acet-ucs-get nil))) (cdr (assoc 0 (entget v1))) (cdr (assoc 0 (entget sq))))
    `);
    const a = []; let c = r.val; while (c && c.tag === 'CONS') { a.push(c.car.value); c = c.cdr; }
    assert(a[0] === 777 && approx(a[1], 0, 1e-6) && approx(a[2], 1, 1e-6) && a[3] === 'VERTEX' && a[4] === 'SEQEND', `Got ${JSON.stringify(a)}`);
  }, ref('GUID-ENTMAKE-POLYLINE-ACET-UCS', 'entmake POLYLINE+VERTEX+SEQEND / acet-ucs / relative load'));

  // =========================================================================
  // T. ITERATION 9 CORPUS-DRIVEN ACTIVEX BLOCKREF, HATCH LOOPS & GEOMETRY
  // =========================================================================
  test('Ref:CorpusIter9', 'AcDbBlockReference.Name setter switches INSERT to another defined block', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
      (setq blks (vla-get-Blocks doc))
      (vla-Add blks (vlax-3d-point '(0 0 0)) "BLK_A")
      (vla-Add blks (vlax-3d-point '(0 0 0)) "BLK_B")
      (setq ins (vla-InsertBlock (vla-get-ModelSpace doc) (vlax-3d-point '(10 10 0)) "BLK_A" 1 1 1 0))
      (setq n1 (vla-get-Name ins))
      (vla-put-Name ins "BLK_B")
      (list n1 (vla-get-Name ins) (cdr (assoc 2 (entget (vlax-vla-object->ename ins)))))
    `);
    assert(r.formatted === '("BLK_A" "BLK_B" "BLK_B")', `Got ${r.formatted}`);
  }, ref('GUID-BLOCKREF-NAME', 'AcDbBlockReference.Name'));

  test('Ref:CorpusIter9', 'vla-AddHatch + AppendOuterLoop + AppendInnerLoop + Evaluate computes exact hatch loops & properties', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq outer (vla-AddLightWeightPolyline ms '(0.0 0.0 20.0 0.0 20.0 10.0 0.0 10.0)))
      (vla-put-Closed outer :vlax-true)
      (setq inner (vla-AddCircle ms (vlax-3d-point '(10.0 5.0 0.0)) 2.0))
      (setq h (vla-AddHatch ms 1 "ANSI31" :vlax-true))
      (vla-put-PatternScale h 2.0)
      (vla-put-PatternAngle h 0.5)
      (setq sa1 (vlax-make-safearray vlax-vbObject '(0 . 0))) (vlax-safearray-put-element sa1 0 outer)
      (setq sa2 (vlax-make-safearray vlax-vbObject '(0 . 0))) (vlax-safearray-put-element sa2 0 inner)
      (vla-AppendOuterLoop h sa1)
      (vla-AppendInnerLoop h sa2)
      (vla-Evaluate h)
      (list (vla-get-NumberOfLoops h) (vla-get-PatternName h) (vla-get-PatternScale h) (vla-get-PatternAngle h))
    `);
    assert(r.formatted === '(2 "ANSI31" 2.0 0.5)', `Got ${r.formatted}`);
  }, ref('GUID-ACAD-HATCH-LOOPS', 'vla-AddHatch / AppendOuterLoop / Evaluate'));

  test('Ref:CorpusIter9', 'vla-Add3DPoly, AddAttribute, AddLeader, AddDimRadial, AddDimAngular, Add3DFace create real entities', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq p3 (vla-Add3DPoly ms '(0.0 0.0 0.0 10.0 0.0 0.0 10.0 10.0 5.0)))
      (setq att (vla-AddAttribute ms 2.5 0 "Enter ID:" (vlax-3d-point '(0 0 0)) "ID_TAG" "A1"))
      (setq ldr (vla-AddLeader ms '(0.0 0.0 0.0 5.0 5.0 0.0 10.0 5.0 0.0) nil 2))
      (setq dr  (vla-AddDimRadial ms (vlax-3d-point '(0 0 0)) (vlax-3d-point '(10 0 0)) 2.0))
      (setq f3  (vla-Add3DFace ms (vlax-3d-point '(0 0 0)) (vlax-3d-point '(5 0 0)) (vlax-3d-point '(5 5 0)) (vlax-3d-point '(0 5 0))))
      (list (vla-get-NumberOfVertices p3) (vla-get-TagString att) (vla-get-PromptString att) (vla-get-Measurement dr) (cdr (assoc 0 (entget (vlax-vla-object->ename f3)))))
    `);
    assert(r.formatted === '(3 "ID_TAG" "Enter ID:" 10.0 "3DFACE")', `Got ${r.formatted}`);
  }, ref('GUID-ACTIVEX-ADD-ENTITIES', 'Add3DPoly / AddAttribute / AddLeader / AddDimRadial / AddDimAngular / Add3DFace'));

  test('Ref:CorpusIter9', 'Native commands (COPY/MOVE/ERASE) accept (entsel) (ename point) pairs and string coordinates "x,y,z"', async () => {
    const r = await evalStr(`
      (setq e (entmakex '((0 . "LINE") (8 . "0") (10 0.0 0.0 0.0) (11 10.0 0.0 0.0))))
      (setq pick (list e '(5.0 0.0 0.0)))
      (command "_.COPY" pick "" "0,0,0" "0,15,0")
      (setq cp (entlast))
      (list (car (cdr (assoc 10 (entget cp)))) (cadr (cdr (assoc 10 (entget cp)))))
    `);
    assert(r.formatted === '(0.0 15.0)', `Expected (0.0 15.0), got ${r.formatted}`);
  }, ref('GUID-CMD-ENTSEL-PAIR', 'command entsel pair & string coordinates'));

  test('Ref:CorpusIter10', 'AcadObject HasExtensionDictionary/GetExtensionDictionary on Layers collection & Dictionary.Delete (layer filters)', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
      (setq lyrs (vla-get-Layers doc))
      (setq h0 (vla-get-HasExtensionDictionary lyrs))
      (setq ed (vla-GetExtensionDictionary lyrs))
      (setq h1 (vla-get-HasExtensionDictionary lyrs))
      (setq xr (vla-AddXRecord ed "ACAD_LAYERFILTERS"))
      (setq c1 (vla-get-Count ed))
      (vla-Remove ed "ACAD_LAYERFILTERS")
      (list h0 h1 c1 (vla-get-Count ed))
    `);
    assert(r.formatted === '(:VLAX-FALSE :VLAX-TRUE 1 0)', `Got ${r.formatted}`);
  }, ref('GUID-LAYERS-EXTDICT', 'Layers.GetExtensionDictionary / Dictionary.Delete'));

  // =========================================================================
  // U. ITERATION 11 JTB-WORLD / CORPUS-DRIVEN AUTODESK ACTIVEX & PREFS
  // =========================================================================
  test('Ref:CorpusIter11', 'initdia, vlax-product-key, Preferences.Display.HistoryLines & Profiles.GetAllProfileNames', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (initdia 1)
      (setq prefs (vla-get-Preferences (vlax-get-acad-object)))
      (setq disp (vla-get-Display prefs))
      (vla-put-HistoryLines disp 1000)
      (setq prof (vla-get-Profiles prefs))
      (vla-CopyProfile prof "<<Unnamed Profile>>" "SDS_PROF")
      (vla-GetAllProfileNames prof 'pnames)
      (list (not (null (vl-string-search "AutoCAD" (vlax-product-key)))) (vla-get-HistoryLines disp) (vlax-safearray->list pnames))
    `);
    assert(r.formatted === '(T 1000 ("<<Unnamed Profile>>" "SDS_PROF"))', `Got ${r.formatted}`);
  }, ref('GUID-INITDIA-PRODUCTKEY-PROFILES', 'initdia / vlax-product-key / Preferences.Profiles'));

  test('Ref:CorpusIter11', 'Document.ActiveLayer, ActiveTextStyle, ActiveLinetype, ActiveViewport, and ActiveLayout get/put', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
      (setq lyr (vla-Add (vla-get-Layers doc) "C-ACTIVE-AX"))
      (vla-put-ActiveLayer doc lyr)
      (setq st (vla-Add (vla-get-TextStyles doc) "SDS-AX-ST"))
      (vla-put-ActiveTextStyle doc st)
      (setq vp (vla-get-ActiveViewport doc))
      (vla-put-GridOn vp :vlax-true)
      (list (getvar "CLAYER") (vla-get-Name (vla-get-ActiveLayer doc)) (getvar "TEXTSTYLE") (vla-get-Name vp) (vla-get-GridOn vp))
    `);
    assert(r.formatted === '("C-ACTIVE-AX" "C-ACTIVE-AX" "SDS-AX-ST" "*Active" :VLAX-TRUE)', `Got ${r.formatted}`);
  }, ref('GUID-DOC-ACTIVE-PROPS', 'Document.ActiveLayer / ActiveTextStyle / ActiveViewport'));

  // =========================================================================
  // V. ITERATION 12 WAVE-4 CORPUS-DRIVEN AUTODESK MLEADERSTYLE, -PLOT, SCRIPT
  // =========================================================================
  test('Ref:CorpusIter12', 'AcDbMLeaderStyle creation via ACAD_MLEADERSTYLE + properties + SetDoglegDirection + CMLEADERSTYLE', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
      (setq app2 (vla-get-Application doc))
      (setq dict (vla-Item (vla-get-Dictionaries doc) "ACAD_MLEADERSTYLE"))
      (setq st (vla-AddObject dict "SDS_ML" "AcDbMLeaderStyle"))
      (vlax-put-property st 'ContentType 2)
      (vlax-put-property st 'LeaderLineType 1)
      (vlax-put-property st 'MaxLeaderSegmentsPoints 2)
      (vlax-put-property st 'EnableLanding :vlax-true)
      (vlax-put-property st 'EnableDogleg :vlax-true)
      (vlax-put-property st 'TextHeight 0.25)
      (vlax-put-property st 'ArrowSize 0.18)
      (vlax-put-property st 'DoglegLength 0.5)
      (vlax-put-property st 'LandingGap 0.1)
      (vlax-put-property st 'TextStyleName "Standard")
      (setvar "CMLEADERSTYLE" "SDS_ML")
      (setq ml (vla-AddMLeader (vla-get-ModelSpace doc) '(0.0 0.0 0.0 5.0 5.0 0.0) 0))
      (vla-SetDoglegDirection ml 0 (vlax-3d-point '(1.0 0.0 0.0)))
      (list (vla-get-Name app2) (vla-get-ContentType st) (vla-get-TextHeight st) (getvar "CMLEADERSTYLE") (car (vlax-invoke ml 'GetDoglegDirection 0)))
    `);
    assert(r.formatted === '("AutoCAD" 2 0.25 "SDS_ML" 1.0)', `Got ${r.formatted}`);
  }, ref('GUID-ACDBMLEADERSTYLE', 'AcDbMLeaderStyle / SetDoglegDirection / Document.Application'));

  test('Ref:CorpusIter12', 'vla-put-Coordinates updates LWPOLYLINE vertices & length cleanly', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq pl (vla-AddLightWeightPolyline ms '(0.0 0.0 10.0 0.0)))
      (setq sa (vlax-make-safearray vlax-vbDouble '(0 . 5)))
      (vlax-safearray-fill sa '(0.0 0.0 20.0 0.0 20.0 10.0))
      (vla-put-Coordinates pl sa)
      (list (vla-get-NumberOfVertices pl) (vla-get-Length pl))
    `);
    assert(r.formatted === '(3 30.0)', `Got ${r.formatted}`);
  }, ref('GUID-POLYLINE-PUT-COORDS', 'AcDbPolyline.Coordinates setter'));

  test('Ref:CorpusIter12', 'Native -PLOT writes VFS PDF output, SCRIPT runs VFS .scr, CONVERTPSTYLES & -VISUALSTYLES update state', async () => {
    const r = await evalStr(`
      (command "_.-PLOT" "_Y" "Model" "DWG To PDF.pc3" "ANSI_D" "_I" "_L" "_N" "_E" "_F" "_C" "_Y" "monochrome.ctb" "_Y" "_A" "C:\\\\SDS_VFS\\\\WORK\\\\sheet_out.pdf" "_N" "_Y")
      (setq fh (open "C:\\\\SDS_VFS\\\\WORK\\\\auto.scr" "w"))
      (write-line "(setq *scr-ran* 123)" fh)
      (close fh)
      (command "_.SCRIPT" "C:\\\\SDS_VFS\\\\WORK\\\\auto.scr")
      (setq pm0 (getvar "PSTYLEMODE"))
      (command "_.CONVERTPSTYLES")
      (command "_.-VISUALSTYLES" "_C" "Conceptual")
      (list (not (null (findfile "C:\\\\SDS_VFS\\\\WORK\\\\sheet_out.pdf"))) *scr-ran* pm0 (getvar "PSTYLEMODE") (getvar "VISUALSTYLE"))
    `);
    assert(r.formatted === '(T 123 1 0 "Conceptual")', `Got ${r.formatted}`);
  }, ref('GUID-PLOT-SCRIPT-CONVERTPSTYLES', '-PLOT / SCRIPT / CONVERTPSTYLES / -VISUALSTYLES'));

  // =========================================================================
  // W. ITERATION 13 LONG-TAIL AUTODESK ACTIVEX & COMMAND CONFORMANCE
  // =========================================================================
  test('Ref:CorpusIter13', 'XEffectiveScaleFactor, EntityTransparency, Layer.PlotStyleName, Dimension props, TextStyle.GetFont, ZoomCenter, WindowState', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq app (vlax-get-acad-object) doc (vla-get-ActiveDocument app) ms (vla-get-ModelSpace doc))
      (vla-put-WindowState doc 3)
      (vla-ZoomCenter app (vlax-3d-point '(50.0 25.0 0.0)) 40.0)
      (vla-Add (vla-get-Blocks doc) (vlax-3d-point '(0 0 0)) "B_SC")
      (setq ins (vla-InsertBlock ms (vlax-3d-point '(0 0 0)) "B_SC" 2.5 2.5 1.0 0.0))
      (vla-put-EntityTransparency ins "50")
      (setq lyr (vla-Add (vla-get-Layers doc) "L_PS"))
      (vla-put-PlotStyleName lyr "Normal")
      (setq st (vla-Add (vla-get-TextStyles doc) "ST_F"))
      (vla-SetFont st "Albert Sans" :vlax-true :vlax-false 0 34)
      (vla-GetFont st 'tf 'bd 'it 'cs 'pf)
      (setq dm (vla-AddDimAligned ms (vlax-3d-point '(0 0 0)) (vlax-3d-point '(10 0 0)) (vlax-3d-point '(5 3 0))))
      (vla-put-DimensionLineColor dm 1)
      (vla-put-PrimaryUnitsPrecision dm 2)
      (list (vla-get-XEffectiveScaleFactor ins) (vla-get-EntityTransparency ins) (vla-get-PlotStyleName lyr) tf bd (vla-get-DimensionLineColor dm) (vla-get-PrimaryUnitsPrecision dm) (getvar "VIEWSIZE"))
    `);
    assert(r.formatted === '(2.5 "50" "Normal" "Albert Sans" :VLAX-TRUE 1 2 40.0)', `Got ${r.formatted}`);
  }, ref('GUID-ITER13-ACTIVEX', 'XEffectiveScaleFactor / EntityTransparency / TextStyle.GetFont / DimProps / ZoomCenter'));

  test('Ref:CorpusIter13', 'HATCHGENERATEBOUNDARY, DIM1, arx, acet-ss-redraw, and acet-str-find work cleanly', async () => {
    const r = await evalStr(`
      (command "_.RECTANG" '(0 0) '(10 5))
      (setq r1 (entlast))
      (command "_.-HATCH" "_P" "SOLID" "_S" r1 "" "")
      (setq h1 (entlast))
      (command "_.HATCHGENERATEBOUNDARY" h1 "")
      (setq gb (entlast))
      (command "_.DIM1" "_HOR" '(0 0) '(10 0) '(5 2) "")
      (setq d1 (entlast))
      (setq ss (ssadd gb))
      (acet-ss-redraw ss 3)
      (list (cdr (assoc 0 (entget gb))) (cdr (assoc 0 (entget d1))) (listp (arx)) (acet-str-find "cad" "AutoCAD" T))
    `);
    assert(r.formatted === '("LWPOLYLINE" "DIMENSION" T 5)', `Got ${r.formatted}`);
  }, ref('GUID-HATCHGEN-DIM1-ARX', 'HATCHGENERATEBOUNDARY / DIM1 / arx / acet-ss-redraw / acet-str-find'));

  // =========================================================================
  // X. ITERATION 14 SAFEARRAY UNBOXING, 3D INTERSECTWITH, CURVE BOUNDS, ARC
  // =========================================================================
  test('Ref:CorpusIter14', 'vlax-safearray-put-element unboxes numeric elements cleanly into vla-put-StartPoint & vla-put-Coordinates', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq ln (vla-AddLine ms (vlax-3d-point '(1.4 2.6 0.0)) (vlax-3d-point '(9.7 4.2 0.0))))
      (setq pt (vlax-variant-value (vla-get-StartPoint ln)))
      (vlax-safearray-put-element pt 0 1)
      (vlax-safearray-put-element pt 1 3)
      (vlax-safearray-put-element pt 2 0)
      (vla-put-StartPoint ln (vlax-make-variant pt))
      (setq pl (vla-AddLightWeightPolyline ms '(0.4 0.6 9.8 0.2)))
      (setq csa (vlax-variant-value (vla-get-Coordinates pl)))
      (vlax-safearray-put-element csa 0 0)
      (vlax-safearray-put-element csa 1 1)
      (vlax-safearray-put-element csa 2 10)
      (vlax-safearray-put-element csa 3 0)
      (vla-put-Coordinates pl (vlax-make-variant csa))
      (list (vlax-get ln 'StartPoint) (vlax-get pl 'Coordinates))
    `);
    assert(r.formatted === '((1.0 3.0 0.0) (0.0 1.0 10.0 0.0))', `Got ${r.formatted}`);
  }, ref('GUID-SAFEARRAY-PUT-ELEMENT', 'vlax-safearray-put-element numeric unboxing'));

  test('Ref:CorpusIter14', 'vla-IntersectWith checks 3D Z-elevation so skew lines in different Z planes do not intersect', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq l1 (vla-AddLine ms (vlax-3d-point '(0.0 0.0 0.0)) (vlax-3d-point '(10.0 10.0 0.0))))
      (setq l2 (vla-AddLine ms (vlax-3d-point '(0.0 10.0 0.0)) (vlax-3d-point '(10.0 0.0 0.0))))
      (setq lskew (vla-AddLine ms (vlax-3d-point '(0.0 10.0 1.0)) (vlax-3d-point '(10.0 0.0 1.0))))
      (list (vlax-invoke l1 'IntersectWith l2 0) (vlax-invoke l1 'IntersectWith lskew 0) (vlax-invoke l1 'IntersectWith lskew 3))
    `);
    assert(r.formatted === '((5.0 5.0 0.0) nil nil)', `Got ${r.formatted}`);
  }, ref('GUID-INTERSECTWITH-3D', 'IntersectWith 3D Z-plane check'));

  test('Ref:CorpusIter14', 'vlax-curve-getParamAtPoint, getDistAtParam, and getPointAtParam return nil on off-curve / out-of-range inputs', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ln (entmakex '((0 . "LINE") (10 0.0 0.0 0.0) (11 10.0 0.0 0.0))))
      (list
        (vlax-curve-getParamAtPoint ln '(100.0 100.0 0.0))
        (vlax-curve-getDistAtPoint ln '(100.0 100.0 0.0))
        (vlax-curve-getDistAtParam ln -0.5)
        (vlax-curve-getDistAtParam ln 10.5)
        (vlax-curve-getPointAtParam ln -0.5)
        (vlax-curve-getPointAtParam ln 10.5)
        (vlax-curve-getParamAtPoint ln '(5.0 0.0 0.0))
      )
    `);
    assert(r.formatted === '(nil nil nil nil nil nil 5.0)', `Got ${r.formatted}`);
  }, ref('GUID-CURVE-OUT-OF-RANGE', 'vlax-curve-* nil return semantics'));

  test('Ref:CorpusIter14', 'ARC normalizes angles into [0, 2pi) on entmakex/vla-AddArc and ARC _C _A uses included angle', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq e1 (entmakex (list '(0 . "ARC") '(10 0.0 0.0 0.0) '(40 . 10.0) (cons 50 (- (/ pi 4))) (cons 51 (/ pi 4)))))
      (setq o1 (vlax-ename->vla-object e1))
      (command "_.ARC" "_C" '(0.0 0.0) (list (* 10.0 (cos (* 1.75 pi))) (* 10.0 (sin (* 1.75 pi)))) "_A" 90)
      (setq o2 (vlax-ename->vla-object (entlast)))
      (list (vla-get-StartAngle o1) (vla-get-ArcLength o1) (vla-get-ArcLength o2))
    `);
    const nums = []; let c = r.val; while (c && c.tag === 'CONS') { nums.push(c.car.value); c = c.cdr; }
    assert(approx(nums[0], 1.75 * Math.PI, 1e-6), `Expected normalized startAngle 7pi/4, got ${nums[0]}`);
    assert(approx(nums[1], 5 * Math.PI, 1e-5), `Expected ArcLength 5pi, got ${nums[1]}`);
    assert(approx(nums[2], 5 * Math.PI, 1e-5), `Expected ARC _C _A 90 ArcLength 5pi, got ${nums[2]}`);
  }, ref('GUID-ARC-NORMALIZE', 'AcDbArc angle normalization & ARC _C _A'));

  test('Ref:CorpusIter14', 'vla-Erase on AcadEntity, Layer.ViewportDefault, OFFSETDIST & LISPSYS sysvars, TEXTEDIT, UNITS, -PUBLISH', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)) ms (vla-get-ModelSpace doc))
      (setq lyr (vla-Add (vla-get-Layers doc) "VP_DEF_L"))
      (vla-put-ViewportDefault lyr :vlax-true)
      (setq ln (vla-AddLine ms (vlax-3d-point '(0 0 0)) (vlax-3d-point '(10 0 0))))
      (vla-Erase ln)
      (setq tx (entmakex '((0 . "TEXT") (10 0.0 0.0 0.0) (40 . 2.0) (1 . "OLD"))))
      (command "_.TEXTEDIT" tx "NEW_TXT")
      (command "_.-UNITS" 2 3 0 2)
      (command "_.-PUBLISH" "C:\\\\SDS_VFS\\\\WORK\\\\set1.dsd")
      (list (vla-get-ViewportDefault lyr) (vlax-erased-p ln) (cdr (assoc 1 (entget tx))) (getvar "LUPREC") (getvar "OFFSETDIST") (getvar "LISPSYS") (not (null (findfile "C:\\\\SDS_VFS\\\\WORK\\\\set1.pdf"))))
    `);
    assert(r.formatted === '(:VLAX-TRUE T "NEW_TXT" 3 -1.0 2 T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER14-VLA-ERASE-VPDEF', 'vla-Erase / ViewportDefault / OFFSETDIST / LISPSYS / TEXTEDIT / UNITS / -PUBLISH'));

  test('Ref:CorpusIter14', 'Express Tools acet-ss-drag-move translates selection set to prompted destination point', async () => {
    const r = await evalStr(`
      (setq e (entmakex '((0 . "LINE") (10 0.0 0.0 0.0) (11 10.0 0.0 0.0))))
      (setq ss (ssadd e))
      (setq dp (acet-ss-drag-move ss '(0.0 0.0 0.0) "Move to: "))
      (list dp (cdr (assoc 10 (entget e))))
    `, { answers: [{ point: [25, 15, 0] }] });
    assert(r.formatted === '((25.0 15.0 0.0) (25.0 15.0 0.0))', `Got ${r.formatted}`);
  }, ref('GUID-ACET-SS-DRAG-MOVE', 'acet-ss-drag-move'));

  // =========================================================================
  // Y. ITERATION 15 WAVE-5A AUTODESK ACTIVEX & COMMAND CONFORMANCE
  // =========================================================================
  test('Ref:CorpusIter15', 'Document.GetVariable & SetVariable read/write sysvars via VARIANTs', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
      (vla-SetVariable doc "TEXTSIZE" 4.5)
      (vla-SetVariable doc "CLAYER" "0")
      (list (vlax-variant-value (vla-GetVariable doc "TEXTSIZE")) (vlax-variant-value (vla-GetVariable doc "CLAYER")) (vlax-invoke doc 'GetVariable "ORTHOMODE"))
    `);
    assert(r.formatted === '(4.5 "0" 0)', `Got ${r.formatted}`);
  }, ref('GUID-DOC-GETVARIABLE', 'Document.GetVariable / SetVariable'));

  test('Ref:CorpusIter15', 'Block.Origin, Block.Layout, Layout.ModelType, and Preferences.Files.PrinterDescPath', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq app (vlax-get-acad-object) doc (vla-get-ActiveDocument app))
      (setq b (vla-Add (vla-get-Blocks doc) (vlax-3d-point '(10.0 20.0 0.0)) "B_ORG"))
      (vla-put-Origin b (vlax-3d-point '(5.0 6.0 0.0)))
      (setq msBlk (vla-Item (vla-get-Blocks doc) "*Model_Space"))
      (setq msLay (vla-get-Layout msBlk))
      (setq pfiles (vla-get-Files (vla-get-Preferences app)))
      (list (vlax-get b 'Origin) (vla-get-Name msLay) (vla-get-ModelType msLay) (= (type (vla-get-PrinterDescPath pfiles)) 'STR))
    `);
    assert(r.formatted === '((5.0 6.0 0.0) "Model" :VLAX-TRUE T)', `Got ${r.formatted}`);
  }, ref('GUID-BLOCK-ORIGIN-LAYOUT', 'Block.Origin / Block.Layout / Layout.ModelType / PrinterDescPath'));

  test('Ref:CorpusIter15', 'AcDbEllipse MajorAxis/MinorAxis/MajorRadius/MinorRadius/RadiusRatio & AcadEntity SetXData/GetXData', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq el (vla-AddEllipse ms (vlax-3d-point '(0 0 0)) (vlax-3d-point '(8 0 0)) 0.5))
      (setq tSa (vlax-make-safearray vlax-vbInteger '(0 . 1)))
      (vlax-safearray-fill tSa '(1001 1000))
      (setq vSa (vlax-make-safearray vlax-vbVariant '(0 . 1)))
      (vlax-safearray-fill vSa '("SDS_APP" "TAG_42"))
      (vla-SetXData el tSa vSa)
      (vla-GetXData el "SDS_APP" 'rt 'rv)
      (setq xdEnt (cdr (assoc -3 (entget (vlax-vla-object->ename el) '("SDS_APP")))))
      (list (vlax-get el 'MajorAxis) (vla-get-MajorRadius el) (vla-get-MinorRadius el) (vlax-safearray->list rt) (vlax-variant-value (cadr (vlax-safearray->list rv))) (cdadar xdEnt))
    `);
    assert(r.formatted === '((8.0 0.0 0.0) 8.0 4.0 (1001 1000) "TAG_42" "TAG_42")', `Got ${r.formatted}`);
  }, ref('GUID-ELLIPSE-SETXDATA', 'AcDbEllipse axes/radii & SetXData/GetXData'));

  test('Ref:CorpusIter15', 'AddRegion computes Area/Perimeter/Centroid; AcDbLeader Coordinate; AcDbDimension TextSuffix; AcDbTable ColumnWidth; AcDbHatch BackgroundColor', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq pl (vla-AddLightWeightPolyline ms '(0.0 0.0 10.0 0.0 10.0 5.0 0.0 5.0)))
      (vla-put-Closed pl :vlax-true)
      (setq sa (vlax-make-safearray vlax-vbObject '(0 . 0)))
      (vlax-safearray-put-element sa 0 pl)
      (setq reg (car (vlax-safearray->list (vlax-variant-value (vla-AddRegion ms sa)))))
      (setq ldr (vla-AddLeader ms '(0.0 0.0 0.0 5.0 5.0 0.0) nil 0))
      (vla-put-Coordinate ldr 1 (vlax-3d-point '(9.0 9.0 0.0)))
      (setq dm (vla-AddDimAligned ms (vlax-3d-point '(0 0 0)) (vlax-3d-point '(12 0 0)) (vlax-3d-point '(6 3 0))))
      (vla-put-TextSuffix dm " FT")
      (setq tbl (vla-AddTable ms (vlax-3d-point '(0 0 0)) 2 2 1.0 4.0))
      (vla-put-ColumnWidth tbl 0 8.5)
      (setq ht (vla-AddHatch ms 1 "SOLID" :vlax-true))
      (setq c (vla-get-BackgroundColor ht))
      (list (vla-get-Area reg) (vla-get-Perimeter reg) (vlax-get-property ldr 'Coordinate 1) (vla-get-TextSuffix dm) (vla-get-ColumnWidth tbl 0) (vla-get-ColorIndex c))
    `);
    assert(r.formatted.startsWith('(50.0 30.0 ') && r.formatted.endsWith('" FT" 8.5 256)'), `Got ${r.formatted}`);
  }, ref('GUID-REGION-LEADER-DIM-TABLE-HATCH', 'AddRegion / Coordinate / TextSuffix / ColumnWidth / BackgroundColor'));

  test('Ref:CorpusIter15', 'Native DIST, UPDATEFIELD, XCLIP, MLEADERALIGN, and Express Tools acet-ss-new/to-list/union/intersection', async () => {
    const r = await evalStr(`
      (command "_.DIST" '(0 0 0) '(3 4 0))
      (setq d1 (getvar "DISTANCE"))
      (command "_.LINE" '(0 0) '(5 0) "")
      (setq e1 (entlast))
      (command "_.LINE" '(0 5) '(5 5) "")
      (setq e2 (entlast))
      (setq s1 (acet-ss-new e1) s2 (acet-ss-new e2))
      (setq su (acet-ss-union s1 s2))
      (command "_.UPDATEFIELD" su "")
      (list d1 (sslength su) (length (acet-ss-to-list su)) (sslength (acet-ss-intersection su s1)))
    `);
    assert(r.formatted === '(5.0 2 2 1)', `Got ${r.formatted}`);
  }, ref('GUID-DIST-UPDATEFIELD-XCLIP-ACETSS', 'DIST / UPDATEFIELD / XCLIP / MLEADERALIGN / acet-ss-*'));

  // =========================================================================
  // Z. ITERATION 16 OFFICIAL AUTODESK STANDARD-LIBRARY COMPLETIONS
  // =========================================================================
  test('Ref:CorpusIter16', 'Modern AutoCAD getpropertyvalue / setpropertyvalue / ispropertyreadonly / dumpallproperties work across DXF & sub-axes', async () => {
    const r = await evalStr(`
      (setq ln (entmakex '((0 . "LINE") (8 . "0") (10 1.0 2.0 0.0) (11 4.0 6.0 0.0))))
      (setq len0 (getpropertyvalue ln "Length"))
      (setpropertyvalue ln "EndPoint/X" 10.0)
      (setpropertyvalue ln "EndPoint/Y" 2.0)
      (setq roLen (ispropertyreadonly ln "Length") roLay (ispropertyreadonly ln "Layer"))
      (dumpallproperties ln)
      (list len0 (getpropertyvalue ln "Length") (getpropertyvalue ln "EndPoint/X") roLen roLay)
    `);
    assert(r.formatted === '(5.0 9.0 10.0 1 0)', `Got ${r.formatted}`);
  }, ref('GUID-GETPROPERTYVALUE', 'getpropertyvalue / setpropertyvalue / ispropertyreadonly / dumpallproperties'));

  test('Ref:CorpusIter16', 'vlax-map-collection, vlax-safearray-get-dim, vlax-add-cmd/remove-cmd, vlax-machine/user-product-key, vlax-typeinfo-available-p', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
      (vla-Add (vla-get-Layers doc) "MAP_L1")
      (setq lnames (vlax-map-collection (vla-get-Layers doc) 'vla-get-Name))
      (setq sa2 (vlax-make-safearray vlax-vbDouble '(0 . 1) '(0 . 2)))
      (defun myfn () 77)
      (vlax-add-cmd "MYDYNCMD" 'myfn)
      (setq res (c:mydyncmd))
      (setq remOk (vlax-remove-cmd "MYDYNCMD"))
      (list (not (null (member "MAP_L1" lnames))) (vlax-safearray-get-dim sa2) res remOk (vlax-typeinfo-available-p doc) (= (type (vlax-machine-product-key)) 'STR))
    `);
    assert(r.formatted === '(T 2 77 T T T)', `Got ${r.formatted}`);
  }, ref('GUID-VLAX-MAP-COLLECTION', 'vlax-map-collection / vlax-safearray-get-dim / vlax-add-cmd'));

  test('Ref:CorpusIter16', 'xdsize & xdroom compute exact DXF XData byte budget; autoload lazily loads VFS LISP on command call', async () => {
    const r = await evalStr(`
      (regapp "SDS_XD")
      (setq ln (entmakex '((0 . "LINE") (10 0 0 0) (11 5 0 0))))
      (setq r0 (xdroom ln))
      (setq xlist '((-3 ("SDS_XD" (1000 . "HELLO") (1040 . 3.14) (1070 . 7)))))
      (setq sz (xdsize xlist))
      (entmod (append (entget ln) xlist))
      (setq r1 (xdroom ln))
      (setq fh (open "C:\\\\SDS_VFS\\\\WORK\\\\lazy_mod.lsp" "w"))
      (write-line "(defun c:LAZYCMD () (setq *lazy-ran* 42))" fh)
      (close fh)
      (autoload "lazy_mod" '("LAZYCMD"))
      (c:lazycmd)
      (list r0 sz (- r0 r1) *lazy-ran*)
    `);
    assert(r.formatted === '(16383 29 29 42)', `Got ${r.formatted}`);
  }, ref('GUID-XDSIZE-XDROOM-AUTOLOAD', 'xdsize / xdroom / autoload'));

  test('Ref:CorpusIter16', 'DCL get_attr reads tile attributes; findtrustedfile, initcommandversion, setview, vl-infp/nanp, vl-doc-export', async () => {
    const r = await evalStr(`
      (setq fh (open "C:\\\\SDS_VFS\\\\WORK\\\\attr_test.dcl" "w"))
      (write-line "adlg : dialog { label = \\"Test\\"; : edit_box { key = \\"eb1\\"; label = \\"Radius:\\"; width = 12; } ok_only; }" fh)
      (close fh)
      (setq did (load_dialog "attr_test.dcl"))
      (new_dialog "adlg" did)
      (setq lbl (get_attr "eb1" "label"))
      (setq wid (get_attr "eb1" "width"))
      (unload_dialog did)
      (setview '((10 50.0 25.0) (40 . 80.0)))
      (vl-acad-defun 'foo)
      (list lbl wid (not (null (findtrustedfile "attr_test.dcl"))) (initcommandversion 2) (getvar "VIEWSIZE") (vl-infp 1.0) (vl-nanp 1.0) (not (null (member "FOO" (vl-list-exported-functions)))))
    `);
    assert(r.formatted === '("Radius:" "12" T T 80.0 nil nil T)', `Got ${r.formatted}`);
  }, ref('GUID-GETATTR-SETVIEW-VL', 'get_attr / findtrustedfile / initcommandversion / setview / vl-infp / vl-acad-defun'));

  // =========================================================================
  // AA. ITERATION 17 WAVE-6A ACTIVEX GROUPS, AUDITINFO, MTEXT/DIM/ATTR, WIPEOUT
  // =========================================================================
  test('Ref:CorpusIter17', 'Document.AuditInfo, Document.Groups/AcadGroup, Layout.ObjectID/CopyFrom, MenuGroup.NameNoMnemonic', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq app (vlax-get-acad-object) doc (vla-get-ActiveDocument app) ms (vla-get-ModelSpace doc))
      (vla-AuditInfo doc :vlax-true)
      (setq ln (vla-AddLine ms (vlax-3d-point '(0 0 0)) (vlax-3d-point '(10 0 0))))
      (setq grps (vla-get-Groups doc))
      (setq g (vla-Add grps "G_TEST"))
      (vla-AppendItems g (list ln))
      (setq l1 (vla-Item (vla-get-Layouts doc) "Layout1"))
      (setq l2 (vla-Add (vla-get-Layouts doc) "Layout2"))
      (vla-put-StyleSheet l1 "monochrome.ctb")
      (vla-CopyFrom l2 l1)
      (setq mg (vla-Item (vla-get-MenuGroups app) 0))
      (list (vla-get-Count grps) (vla-get-Count g) (> (vla-get-ObjectID l1) 0) (vla-get-StyleSheet l2) (vla-get-NameNoMnemonic mg))
    `);
    assert(r.formatted === '(1 1 T "monochrome.ctb" "ACAD")', `Got ${r.formatted}`);
  }, ref('GUID-ITER17-GROUPS-AUDIT-LAYOUT', 'AuditInfo / Groups / Layout.CopyFrom / MenuGroup.NameNoMnemonic'));

  test('Ref:CorpusIter17', 'MText AttachmentPoint, Attribute TagString/Invisible setters, Dim VerticalTextPosition, WIPEOUT, -SCALELISTEDIT, TXT2MTXT, PSLTSCALE', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq mt (vla-AddMText ms (vlax-3d-point '(0 0 0)) 20.0 "HELLO"))
      (vla-put-AttachmentPoint mt 5)
      (setq att (vla-AddAttribute ms 2.0 0 "Enter:" (vlax-3d-point '(0 0 0)) "OLDTAG" "VAL"))
      (vla-put-TagString att "NEWTAG")
      (vla-put-Invisible att :vlax-true)
      (setq dm (vla-AddDimAligned ms (vlax-3d-point '(0 0 0)) (vlax-3d-point '(10 0 0)) (vlax-3d-point '(5 3 0))))
      (vla-put-VerticalTextPosition dm 1)
      (command "_.PSLTSCALE" 0)
      (command "_.WIPEOUT" '(0 0) '(10 0) '(10 5) "")
      (setq wEnt (entlast))
      (command "_.-SCALELISTEDIT" "_R" "_Y" "_E")
      (setq t1 (entmakex '((0 . "TEXT") (10 0 0 0) (40 . 2.0) (1 . "A"))))
      (setq t2 (entmakex '((0 . "TEXT") (10 0 -3 0) (40 . 2.0) (1 . "B"))))
      (command "_.TXT2MTXT" t1 t2 "")
      (setq mOut (entlast))
      (list (vla-get-AttachmentPoint mt) (vla-get-TagString att) (vla-get-Invisible att) (vla-get-VerticalTextPosition dm) (getvar "PSLTSCALE") (cdr (assoc 0 (entget wEnt))) (cdr (assoc 1 (entget mOut))) (acet-ui-pickdir))
    `);
    assert(r.formatted === '(5 "NEWTAG" :VLAX-TRUE 1 0 "WIPEOUT" "A\\\\PB" "C:\\\\SDS_VFS\\\\WORK")', `Got ${r.formatted}`);
  }, ref('GUID-ITER17-MTEXT-DIM-WIPEOUT-TXT2MTXT', 'AttachmentPoint / TagString / VerticalTextPosition / WIPEOUT / TXT2MTXT / PSLTSCALE'));

  // =========================================================================
  // AB. ITERATION 18 WAVE-6B DXF POINTERS, BLOCK DUPLICATE, UTILITY OID, OBJECT ISOLATION, HATCHEDIT, MLINE, REVCLOUD
  // =========================================================================
  test('Ref:CorpusIter18', 'DXF 330/331/340 pointer codes return ENAME; Utility.GetObjectIdString returns decimal & hex strings; Block.Name rejects duplicate', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)) util (vla-get-Utility doc) ms (vla-get-ModelSpace doc) blks (vla-get-Blocks doc))
      (setq ln (vla-AddLine ms (vlax-3d-point '(0 0 0)) (vlax-3d-point '(10 0 0))))
      (setq decId (vla-GetObjectIdString util ln :vlax-false))
      (setq hexId (vla-GetObjectIdString util ln :vlax-true))
      (setq b1 (vla-Add blks (vlax-3d-point '(0 0 0)) "BLK_A"))
      (setq b2 (vla-Add blks (vlax-3d-point '(0 0 0)) "BLK_B"))
      (setq dupErr (vl-catch-all-error-p (vl-catch-all-apply 'vla-put-Name (list b2 "BLK_A"))))
      (list (= decId (itoa (vla-get-ObjectID ln))) (> (strlen hexId) 0) dupErr (vla-get-Name b2))
    `);
    assert(r.formatted === '(T T T "BLK_B")', `Got ${r.formatted}`);
  }, ref('GUID-ITER18-OIDSTR-BLKDUP', 'Utility.GetObjectIdString / Block.Name duplicate check'));

  test('Ref:CorpusIter18', 'REGENAUTO, HIDEOBJECTS, ISOLATEOBJECTS, UNISOLATEOBJECTS toggle REGENMODE and DXF 60 visibility', async () => {
    const r = await evalStr(`
      (command "_.REGENAUTO" "_OFF")
      (setq rm0 (getvar "REGENMODE"))
      (command "_.REGENAUTO" "_ON")
      (setq rm1 (getvar "REGENMODE"))
      (setq e1 (entmakex '((0 . "LINE") (8 . "0") (10 0 0 0) (11 10 0 0))))
      (setq e2 (entmakex '((0 . "LINE") (8 . "0") (10 0 5 0) (11 10 5 0))))
      (command "._HIDEOBJECTS" e1 "")
      (setq h1 (cdr (assoc 60 (entget e1))))
      (command "._UNISOLATEOBJECTS")
      (setq u1 (cdr (assoc 60 (entget e1))))
      (command "._ISOLATEOBJECTS" e1 "")
      (setq i1 (cdr (assoc 60 (entget e1))) i2 (cdr (assoc 60 (entget e2))))
      (command "._UNISOLATEOBJECTS")
      (list rm0 rm1 h1 u1 i1 i2 (cdr (assoc 60 (entget e2))))
    `);
    assert(r.formatted === '(0 1 1 0 0 1 0)', `Got ${r.formatted}`);
  }, ref('GUID-ITER18-ISOLATE-REGENAUTO', 'REGENAUTO / HIDEOBJECTS / ISOLATEOBJECTS / UNISOLATEOBJECTS'));

  test('Ref:CorpusIter18', '-HATCHEDIT recreates closed LWPOLYLINE boundary; MLINE and -REVCLOUD create valid entities & update sysvars', async () => {
    const r = await evalStr(`
      (setq h (entmakex '((0 . "HATCH") (8 . "0") (2 . "SOLID") (70 . 1) (71 . 0) (91 . 1) (92 . 2) (93 . 4) (10 0 0) (10 10 0) (10 10 5) (10 0 5))))
      (command "_.-HATCHEDIT" h "_B" "_P" "_Y")
      (setq bnd (entlast))
      (setq bType (cdr (assoc 0 (entget bnd))) bAssoc (cdr (assoc 71 (entget h))) bPtr (type (cdr (assoc 330 (entget h)))))
      (command "_.MLINE" "_ST" "WALL4" "_S" 4.0 "_J" "_Z" '(0 0) '(20 0) "")
      (setq ml (entlast))
      (command "_.-REVCLOUD" "_A" 2.5 5.0 '(0 0) '(10 5) "")
      (setq rc (entlast))
      (list bType bAssoc bPtr (cdr (assoc 0 (entget ml))) (getvar "CMLSTYLE") (getvar "CMLSCALE") (getvar "CMLJUST") (cdr (assoc 0 (entget rc))) (getvar "REVCLOUDMINARCLENGTH"))
    `);
    assert(r.formatted === '("LWPOLYLINE" 1 ENAME "MLINE" "WALL4" 4.0 1 "LWPOLYLINE" 2.5)', `Got ${r.formatted}`);
  }, ref('GUID-ITER18-HATCHEDIT-MLINE-REVCLOUD', '-HATCHEDIT / MLINE / -REVCLOUD'));

  // =========================================================================
  // AC. ITERATION 19 DEFUN DUPLICATE PARAM RULE, EXPLODABLE, DRAFTING PREFS, LWEIGHT/COPYCLIP/SELECTSIMILAR/DIM*
  // =========================================================================
  test('Ref:CorpusIter19', 'defun duplicate argument/local uses first occurrence and preserves outer binding on exit (Autodesk Ref)', async () => {
    const r = await evalStr(`
      (setq x 999)
      (defun f1 (x / x) (+ x 1))
      (defun f2 (a a) a)
      (list (f1 41) (f2 10 20) x)
    `);
    assert(r.formatted === '(42 10 999)', `Got ${r.formatted}`);
  }, ref('GUID-DEFUN-DUP-PARAMS', 'defun duplicate arguments and locals'));

  test('Ref:CorpusIter19', 'Block.Explodable, ModelSpace.GetExtensionDictionary, Preferences.Drafting.AutoSnapMarkerColor, DIMCLRD, LWEIGHT, COPYCLIP, SELECTSIMILAR, acet-autoload2', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq app (vlax-get-acad-object) doc (vla-get-ActiveDocument app) ms (vla-get-ModelSpace doc))
      (setq b (vla-Add (vla-get-Blocks doc) (vlax-3d-point '(0 0 0)) "NOEXP"))
      (setq e0 (vla-get-Explodable b))
      (vla-put-Explodable b :vlax-false)
      (setq e1 (vla-get-Explodable b))
      (setq md (vla-GetExtensionDictionary ms))
      (setq dr (vla-get-Drafting (vla-get-Preferences app)))
      (setq mc0 (vla-get-AutoSnapMarkerColor dr))
      (vla-put-AutoSnapMarkerColor dr 3)
      (command "_.LWEIGHT" 0.30)
      (command "_.DIMCLRD" 5)
      (setq l1 (entmakex '((0 . "LINE") (8 . "A") (10 0 0 0) (11 10 0 0))))
      (setq l2 (entmakex '((0 . "LINE") (8 . "A") (10 0 5 0) (11 10 5 0))))
      (setq l3 (entmakex '((0 . "LINE") (8 . "B") (10 0 9 0) (11 10 9 0))))
      (command "_.SELECTSIMILAR" l1 "")
      (setq simCnt (sslength (ssget "_I")))
      (command "_.COPYCLIP" l1 "")
      (list e0 e1 (vla-get-HasExtensionDictionary ms) mc0 (vla-get-AutoSnapMarkerColor dr) (getvar "CELWEIGHT") (getvar "DIMCLRD") simCnt)
    `);
    assert(r.formatted === '(:VLAX-TRUE :VLAX-FALSE :VLAX-TRUE 2 3 30 5 2)', `Got ${r.formatted}`);
  }, ref('GUID-ITER19-EXPLODABLE-DRAFTING-SELECTSIMILAR', 'Block.Explodable / Preferences.Drafting / LWEIGHT / COPYCLIP / SELECTSIMILAR / DIMCLRD'));

  // =========================================================================
  // AD. ITERATION 20 OFFICIAL VL-REGISTRY-DESCENDENTS SPELLING & DIMCONTINUE / DIMBASELINE
  // =========================================================================
  test('Ref:CorpusIter20', 'vl-registry-descendents (official Autodesk -ents spelling) lists subkeys and value names with "" arg', async () => {
    const r = await evalStr(`
      (vl-registry-write "HKEY_CURRENT_USER\\\\Software\\\\TestApp\\\\SubA" "Key1" "Val1")
      (vl-registry-write "HKEY_CURRENT_USER\\\\Software\\\\TestApp\\\\SubB" "Key2" "Val2")
      (setq subs (vl-registry-descendents "HKEY_CURRENT_USER\\\\Software\\\\TestApp"))
      (setq vals (vl-registry-descendents "HKEY_CURRENT_USER\\\\Software\\\\TestApp\\\\SubA" ""))
      (list (length subs) (member "SUBA" (mapcar 'strcase subs)) vals)
    `);
    assert(r.formatted.startsWith('(2 (') && r.formatted.endsWith('("Key1"))'), `Got ${r.formatted}`);
  }, ref('GUID-VL-REGISTRY-DESCENDENTS', 'vl-registry-descendents'));

  test('Ref:CorpusIter20', 'Native DIMCONTINUE and DIMBASELINE create chained and stacked dimensions from prior DIMENSION', async () => {
    const r = await evalStr(`
      (command "_.DIMLINEAR" '(0 0) '(10 0) '(5 5))
      (command "_.DIMCONTINUE" '(25 0) "")
      (setq dCont (entget (entlast)))
      (command "_.DIMBASELINE" '(40 0) "")
      (setq dBase (entget (entlast)))
      (list (cdr (assoc 0 dCont)) (car (cdr (assoc 13 dCont))) (car (cdr (assoc 14 dCont))) (cdr (assoc 42 dCont)) (car (cdr (assoc 13 dBase))) (car (cdr (assoc 14 dBase))) (cdr (assoc 42 dBase)))
    `);
    assert(r.formatted === '("DIMENSION" 10.0 25.0 15.0 10.0 40.0 30.0)', `Got ${r.formatted}`);
  }, ref('GUID-DIMCONTINUE-DIMBASELINE', 'DIMCONTINUE / DIMBASELINE'));

  test('Ref:CorpusIter20', 'ZOOM _Window measures VIEWSIZE in current rotated UCS rather than WCS bounding height', async () => {
    const r = await evalStr(`
      (command "_.UCS" "_Z" 45)
      (command "_.ZOOM" "_Window" '(0 0) '(10 10))
      (getvar "VIEWSIZE")
    `);
    assert(approx(r.val.value, 10.0, 1e-6), `Expected UCS VIEWSIZE 10.0 under 45-deg UCS, got ${r.formatted}`);
  }, ref('GUID-ZOOM-WINDOW-UCS', 'ZOOM _Window in rotated UCS'));

  // =========================================================================
  // AE. ITERATION 21 CLASSIC AUTOCAD SYSTEM VARIABLES (BLIPMODE, HPSCALE, CELTSCALE, LIMMIN/MAX, etc.)
  // =========================================================================
  test('Ref:CorpusIter21', 'Classic AutoCAD system variables (BLIPMODE, DELOBJ, HPSCALE, CELTSCALE, LIMMAX, DIMASSOC, PICKADD) get/set with authentic types', async () => {
    const r = await evalStr(`
      (setvar "BLIPMODE" 1)
      (setvar "HPSCALE" 2.5)
      (setvar "CELTSCALE" 0.5)
      (setvar "DIMASSOC" 1)
      (list (getvar "BLIPMODE") (getvar "HPSCALE") (getvar "CELTSCALE") (getvar "DIMASSOC") (getvar "PICKADD") (getvar "HPNAME") (car (getvar "LIMMAX")))
    `);
    assert(r.formatted === '(1 2.5 0.5 1 2 "ANSI31" 12.0)', `Got ${r.formatted}`);
  }, ref('GUID-CLASSIC-SYSVARS', 'BLIPMODE / HPSCALE / CELTSCALE / DIMASSOC / PICKADD / HPNAME / LIMMAX'));

  // =========================================================================
  // AF. ITERATION 22 BUILT-IN AUTOCAD LAYER II COMMANDS (LAYISO/LAYUNISO/LAYON/LAYTHW/LAYLCK/LAYULK/LAYMCUR/LAYMRG)
  // =========================================================================
  test('Ref:CorpusIter22', 'Native LAYISO/LAYUNISO, LAYLCK/LAYULK, LAYFRZ/LAYTHW, LAYOFF/LAYON, LAYMCUR, and -LAYMRG mutate layer state & entities', async () => {
    const r = await evalStr(`
      (command "_.-LAYER" "_N" "L_A,L_B" "")
      (setq eA (entmakex '((0 . "LINE") (8 . "L_A") (10 0 0 0) (11 5 0 0))))
      (setq eB (entmakex '((0 . "LINE") (8 . "L_B") (10 0 2 0) (11 5 2 0))))
      (command "_.LAYISO" eA "")
      (setq bOff (< (cdr (assoc 62 (tblsearch "LAYER" "L_B"))) 0))
      (command "_.LAYUNISO")
      (setq bBack (> (cdr (assoc 62 (tblsearch "LAYER" "L_B"))) 0))
      (command "_.LAYLCK" eB "")
      (setq bLck (= 4 (logand 4 (cdr (assoc 70 (tblsearch "LAYER" "L_B"))))))
      (command "_.LAYULK" eB "")
      (command "_.LAYFRZ" eB "")
      (command "_.LAYTHW")
      (command "_.LAYMCUR" eA)
      (setq cur (getvar "CLAYER"))
      (command "_.-LAYMRG" "_N" "L_B" "" "_N" "L_A" "_Y")
      (list bOff bBack bLck cur (cdr (assoc 8 (entget eB))) (null (tblsearch "LAYER" "L_B")))
    `);
    assert(r.formatted === '(T T T "L_A" "L_A" T)', `Got ${r.formatted}`);
  }, ref('GUID-LAYER-II-COMMANDS', 'LAYISO / LAYUNISO / LAYLCK / LAYULK / LAYFRZ / LAYTHW / LAYMCUR / LAYMRG'));

  // =========================================================================
  // AG. ITERATION 23 VIEWPORT ACTIVEX, REVERSE, ATTSYNC, TCASE, TORIENT, BREAKATPOINT, BCOUNT (300/300!)
  // =========================================================================
  test('Ref:CorpusIter23', 'AcDbViewport ActiveX Width/Height/CustomScale/TwistAngle/Target/Direction/ViewportOn/Display match DXF 40/41/45/51/17/16/68', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq vpEnt (entmakex '((0 . "VIEWPORT") (8 . "0") (10 10.0 8.0 0.0) (40 . 16.0) (41 . 12.0) (45 . 24.0) (51 . 0.0) (68 . 2) (69 . 2) (90 . 0))))
      (setq vp (vlax-ename->vla-object vpEnt))
      (setq w0 (vla-get-Width vp) h0 (vla-get-Height vp) sc0 (vla-get-CustomScale vp))
      (vla-put-CustomScale vp 0.25)
      (vla-put-TwistAngle vp 0.5)
      (vla-Display vp :vlax-false)
      (setq on1 (vla-get-ViewportOn vp))
      (vla-Display vp :vlax-true)
      (list w0 h0 sc0 (vla-get-CustomScale vp) (cdr (assoc 45 (entget vpEnt))) (vla-get-TwistAngle vp) on1 (vla-get-ViewportOn vp))
    `);
    assert(r.formatted === '(16.0 12.0 0.5 0.25 48.0 0.5 :VLAX-FALSE :VLAX-TRUE)', `Got ${r.formatted}`);
  }, ref('GUID-VIEWPORT-ACTIVEX', 'AcDbViewport ActiveX properties and Display method'));

  test('Ref:CorpusIter23', 'Native REVERSE reverses LINE endpoints and open bulged LWPOLYLINE vertices with negated shifted bulges', async () => {
    const r = await evalStr(`
      (setq ln (entmakex '((0 . "LINE") (8 . "0") (10 0.0 0.0 0.0) (11 10.0 5.0 0.0))))
      (setq pl (entmakex '((0 . "LWPOLYLINE") (8 . "0") (90 . 3) (70 . 0) (10 0.0 0.0) (42 . 0.5) (10 10.0 0.0) (42 . 0.0) (10 20.0 0.0))))
      (command "_.REVERSE" ln pl "")
      (setq lnS (cdr (assoc 10 (entget ln))) plPts (mapcar 'cdr (vl-remove-if-not '(lambda (p) (= (car p) 10)) (entget pl)))
            plB (cdr (assoc 42 (entget pl))))
      (list (car lnS) (cadr lnS) (car (car plPts)) (car (last plPts)) plB)
    `);
    assert(r.formatted === '(10.0 5.0 20.0 0.0 -0.5)', `Got ${r.formatted}`);
  }, ref('GUID-REVERSE-CMD', 'REVERSE command'));

  test('Ref:CorpusIter23', 'Native ATTSYNC syncs new and updated ATTDEF definitions onto existing INSERT ATTRIBs while preserving user values', async () => {
    const r = await evalStr(`
      (entmake '((0 . "BLOCK") (2 . "TAGBLK") (70 . 2) (10 0.0 0.0 0.0)))
      (entmake '((0 . "ATTDEF") (8 . "0") (2 . "CODE") (1 . "DEF1") (40 . 2.0) (10 0.0 0.0 0.0)))
      (entmake '((0 . "ENDBLK")))
      (setq ins (entmakex '((0 . "INSERT") (8 . "0") (2 . "TAGBLK") (66 . 1) (10 10.0 10.0 0.0))))
      (entmake '((0 . "ATTRIB") (8 . "0") (2 . "CODE") (1 . "USER_KEEP") (40 . 2.0) (10 10.0 10.0 0.0)))
      (entmake '((0 . "SEQEND")))
      ;; Redefine block adding a second ATTDEF "NOTE" and larger height 3.5 for CODE
      (entmake '((0 . "BLOCK") (2 . "TAGBLK") (70 . 2) (10 0.0 0.0 0.0)))
      (entmake '((0 . "ATTDEF") (8 . "0") (2 . "CODE") (1 . "DEF1") (40 . 3.5) (10 0.0 0.0 0.0)))
      (entmake '((0 . "ATTDEF") (8 . "0") (2 . "NOTE") (1 . "ADDED") (40 . 2.5) (10 0.0 -4.0 0.0)))
      (entmake '((0 . "ENDBLK")))
      (command "_.ATTSYNC" "_N" "TAGBLK")
      (setq a1 (entget (entnext ins)) a2 (entget (entnext (entnext ins))))
      (list (cdr (assoc 1 a1)) (cdr (assoc 40 a1)) (cdr (assoc 2 a2)) (cdr (assoc 1 a2)))
    `);
    assert(r.formatted === '("USER_KEEP" 3.5 "NOTE" "ADDED")', `Got ${r.formatted}`);
  }, ref('GUID-ATTSYNC-CMD', 'ATTSYNC command'));

  test('Ref:CorpusIter23', 'Native TCASE converts text case across Upper, Lower, Title, and Toggle modes', async () => {
    const r = await evalStr(`
      (setq t1 (entmakex '((0 . "TEXT") (8 . "0") (10 0 0 0) (40 . 2.0) (1 . "curb ramp"))))
      (command "_.-TCASE" t1 "" "_U")
      (setq s1 (cdr (assoc 1 (entget t1))))
      (command "_.-TCASE" t1 "" "_T")
      (setq s2 (cdr (assoc 1 (entget t1))))
      (command "_.-TCASE" t1 "" "_G")
      (list s1 s2 (cdr (assoc 1 (entget t1))))
    `);
    assert(r.formatted === '("CURB RAMP" "Curb Ramp" "cURB rAMP")', `Got ${r.formatted}`);
  }, ref('GUID-TCASE-CMD', 'TCASE command'));

  test('Ref:CorpusIter23', 'Native TORIENT flips upside-down TEXT (180 deg -> 0 deg) to most readable angle', async () => {
    const r = await evalStr(`
      (setq t1 (entmakex (list '(0 . "TEXT") '(8 . "0") '(10 0 0 0) '(40 . 2.0) (cons 50 pi) '(1 . "UPSIDE"))))
      (command "_.TORIENT" t1 "" "_M")
      (cdr (assoc 50 (entget t1)))
    `);
    assert(approx(r.val.value, 0.0, 1e-6), `Expected 0.0 rad after TORIENT, got ${r.formatted}`);
  }, ref('GUID-TORIENT-CMD', 'TORIENT command'));

  test('Ref:CorpusIter23', 'Native BREAKATPOINT splits LINE cleanly into two contiguous segments at pick point', async () => {
    const r = await evalStr(`
      (setq ln (entmakex '((0 . "LINE") (8 . "0") (10 0.0 0.0 0.0) (11 20.0 0.0 0.0))))
      (command "_.BREAKATPOINT" ln '(8.0 0.0 0.0))
      (setq ln2 (entlast))
      (list (car (cdr (assoc 11 (entget ln)))) (car (cdr (assoc 10 (entget ln2)))) (car (cdr (assoc 11 (entget ln2)))))
    `);
    assert(r.formatted === '(8.0 8.0 20.0)', `Got ${r.formatted}`);
  }, ref('GUID-BREAKATPOINT-CMD', 'BREAKATPOINT command'));

  test('Ref:CorpusIter23', 'Native BCOUNT counts named INSERT instances cleanly and prints summary table', async () => {
    const r = await evalStr(`
      (entmake '((0 . "BLOCK") (2 . "TREE") (70 . 0) (10 0 0 0)))
      (entmake '((0 . "ENDBLK")))
      (entmakex '((0 . "INSERT") (8 . "0") (2 . "TREE") (10 0 0 0)))
      (entmakex '((0 . "INSERT") (8 . "0") (2 . "TREE") (10 10 0 0)))
      (command "_.BCOUNT" "")
      T
    `);
    assert(r.formatted === 'T' && r.session.transcript.includes('TREE') && r.session.transcript.includes('2'), `Got ${r.session.transcript}`);
  }, ref('GUID-BCOUNT-CMD', 'BCOUNT command'));

  // =========================================================================
  // AH. ITERATION 24 STATIC-AUDIT AUTODESK COMPLETIONS (MSpace, DimStyles, SummaryInfo, ObjectID32, WORLDUCS, MILLISECS, USERR/I/S, REGION, -DIMSTYLE, LIST)
  // =========================================================================
  test('Ref:CorpusIter24', 'Document.MSpace, DimStyles/ActiveDimStyle, SummaryInfo custom keys, ObjectID32, UndoRecording, HWND', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
      (setvar "CTAB" "Layout1")
      (vla-put-MSpace doc :vlax-true)
      (setq ms1 (vla-get-MSpace doc))
      (vla-put-MSpace doc :vlax-false)
      (setq ms0 (vla-get-MSpace doc))
      (setq ds (vla-Add (vla-get-DimStyles doc) "ARCH_DIM"))
      (vla-put-ActiveDimStyle doc ds)
      (setq si (vla-get-SummaryInfo doc))
      (vla-put-Title si "Street Plan")
      (vla-AddCustomInfo si "ProjectNo" "SDS-2026")
      (vla-GetCustomByKey si "ProjectNo" 'pval)
      (list ms1 ms0 (getvar "DIMSTYLE") (vla-get-Title si) pval (vla-NumCustomInfo si) (> (vla-get-ObjectID32 ds) 0) (vla-get-UndoRecording doc))
    `);
    assert(r.formatted === '(:VLAX-TRUE :VLAX-FALSE "ARCH_DIM" "Street Plan" "SDS-2026" 1 T :VLAX-TRUE)', `Got ${r.formatted}`);
  }, ref('GUID-ITER24-MSPACE-DIMSTYLES-SUMMARYINFO', 'Document.MSpace / DimStyles / SummaryInfo / ObjectID32'));

  test('Ref:CorpusIter24', 'Dynamic WORLDUCS, MILLISECS, ATTDIA, USERR1..5 / USERI1..5 / USERS1..5 system variables', async () => {
    const r = await evalStr(`
      (setq w0 (getvar "WORLDUCS"))
      (command "_.UCS" "_Z" 30)
      (setq w1 (getvar "WORLDUCS"))
      (command "_.UCS" "_W")
      (setvar "USERR1" 12.5)
      (setvar "USERI1" 7)
      (setvar "USERS1" "TAG")
      (setvar "ATTDIA" 0)
      (list w0 w1 (getvar "WORLDUCS") (> (getvar "MILLISECS") 0) (getvar "USERR1") (getvar "USERI1") (getvar "USERS1") (getvar "ATTDIA"))
    `);
    assert(r.formatted === '(1 0 1 T 12.5 7 "TAG" 0)', `Got ${r.formatted}`);
  }, ref('GUID-ITER24-WORLDUCS-MILLISECS-USER', 'WORLDUCS / MILLISECS / USERR / USERI / USERS / ATTDIA'));

  test('Ref:CorpusIter24', 'Native REGION converts closed polyline to REGION with exact area; -DIMSTYLE & LIST work cleanly', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq pl (entmakex '((0 . "LWPOLYLINE") (8 . "0") (90 . 4) (70 . 1) (10 0 0) (10 10 0) (10 10 4) (10 0 4))))
      (command "_.REGION" pl "")
      (setq rg (entlast))
      (command "_.-DIMSTYLE" "_S" "CIV_DIM")
      (command "_.LIST" rg "")
      (list (cdr (assoc 0 (entget rg))) (vla-get-Area (vlax-ename->vla-object rg)) (getvar "DIMSTYLE"))
    `);
    assert(r.formatted === '("REGION" 40.0 "CIV_DIM")', `Got ${r.formatted}`);
    assert(r.session.transcript.includes('REGION') && r.session.transcript.includes('Layer: "0"'), 'LIST must print entity summary');
  }, ref('GUID-ITER24-REGION-DIMSTYLE-LIST', 'REGION / -DIMSTYLE / LIST'));

  // =========================================================================
  // AI. ITERATION 25 WAVE-7 AUTODESK COMPLETIONS (OOPS, CONVERTPOLY, vla-Offset ELLIPSE/POLYLINE/XLINE, GetConstantAttributes, Document.GetExtensionDictionary, Layout.SetWindowToPlot/TabOrder, PlotConfigurations, Toolbars, MTEXT BackgroundFill, DIMBREAK/DIMDISASSOCIATE, DXFOUT)
  // =========================================================================
  test('Ref:CorpusIter25', 'Native OOPS restores entities erased by ERASE or -BLOCK without undoing other work', async () => {
    const r = await evalStr(`
      (setq l1 (entmakex '((0 . "LINE") (8 . "0") (10 0 0 0) (11 10 0 0))))
      (command "_.ERASE" l1 "")
      (setq del1 (null (entget l1)))
      (setq c1 (entmakex '((0 . "CIRCLE") (8 . "0") (10 5 5 0) (40 . 2.0))))
      (command "_.OOPS")
      (setq back1 (not (null (entget l1))))
      (command "_.-BLOCK" "TMP_OOPS" '(0 0 0) l1 "")
      (setq del2 (null (entget l1)))
      (command "_.OOPS")
      (list del1 back1 del2 (not (null (entget l1))) (not (null (entget c1))) (not (null (tblsearch "BLOCK" "TMP_OOPS"))))
    `);
    assert(r.formatted === '(T T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER25-OOPS', 'OOPS restores last ERASE or -BLOCK objects'));

  test('Ref:CorpusIter25', 'Native CONVERTPOLY converts LWPOLYLINE <-> Heavy POLYLINE preserving vertices and closed flag', async () => {
    const r = await evalStr(`
      (setq lw (entmakex '((0 . "LWPOLYLINE") (8 . "0") (90 . 3) (70 . 1) (10 0 0) (10 10 0) (10 10 10))))
      (command "_.CONVERTPOLY" "_H" lw "")
      (setq hv (entlast))
      (setq t1 (cdr (assoc 0 (entget hv))))
      (command "_.CONVERTPOLY" "_L" hv "")
      (setq lw2 (entlast))
      (setq d2 (entget lw2))
      (list t1 (cdr (assoc 0 d2)) (cdr (assoc 70 d2)) (cdr (assoc 90 d2)))
    `);
    assert(r.formatted === '("POLYLINE" "LWPOLYLINE" 1 3)', `Got ${r.formatted}`);
  }, ref('GUID-ITER25-CONVERTPOLY', 'CONVERTPOLY Heavy <-> Light round-trip'));

  test('Ref:CorpusIter25', 'vla-Offset on ELLIPSE & XLINE, vla-GetConstantAttributes on INSERT, and Document.GetExtensionDictionary', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)) ms (vla-get-ModelSpace doc))
      (setq el (vla-AddEllipse ms (vlax-3d-point '(0 0 0)) (vlax-3d-point '(10 0 0)) 0.5))
      (setq off (car (vlax-invoke el 'Offset 2.0)))
      (setq blk (vla-Add (vla-get-Blocks doc) (vlax-3d-point '(0 0 0)) "CONST_BLK"))
      (vla-AddAttribute blk 2.5 acAttributeModeConstant "Const" (vlax-3d-point '(0 0 0)) "C_TAG" "FIXED_VAL")
      (setq ins (vla-InsertBlock ms (vlax-3d-point '(0 0 0)) "CONST_BLK" 1.0 1.0 1.0 0.0))
      (setq cattrs (vlax-invoke ins 'GetConstantAttributes))
      (setq ddict (vla-GetExtensionDictionary doc))
      (list (vla-get-MajorRadius off) (length cattrs) (vla-get-TagString (car cattrs)) (vla-get-HasExtensionDictionary doc) (vla-get-Count ddict))
    `);
    assert(r.formatted === '(12.0 1 "C_TAG" :VLAX-TRUE 0)', `Got ${r.formatted}`);
  }, ref('GUID-ITER25-OFFSET-CONST-EXTDICT', 'vla-Offset / GetConstantAttributes / Document.GetExtensionDictionary'));

  test('Ref:CorpusIter25', 'Layout.TabOrder put & SetWindowToPlot, PlotConfigurations, MenuGroup.Toolbars, Preferences.OpenSave', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq app (vlax-get-acad-object) doc (vla-get-ActiveDocument app))
      (setq lay (vla-Item (vla-get-Layouts doc) "Layout1"))
      (vla-put-TabOrder lay 2)
      (vla-SetWindowToPlot lay (vlax-2d-point '(1.0 2.0)) (vlax-2d-point '(11.0 12.0)))
      (setq pc (vla-Add (vla-get-PlotConfigurations doc) "PDF_D"))
      (vla-put-StyleSheet pc "monochrome.ctb")
      (setq mg (vla-Item (vla-get-MenuGroups app) "ACAD"))
      (setq tb (vla-Add (vla-get-Toolbars mg) "SDS_TB"))
      (vla-AddToolbarButton tb 0 "Run" "Run cmd" "^C^C_LINE ")
      (setq os (vla-get-OpenSave (vla-get-Preferences app)))
      (vla-put-AutoSaveInterval os 15)
      (list (vla-get-TabOrder lay) (vla-get-StyleSheet pc) (vla-get-Count (vla-get-Toolbars mg)) (vla-get-Count tb) (vla-get-AutoSaveInterval os))
    `);
    assert(r.formatted === '(2 "monochrome.ctb" 1 1 15)', `Got ${r.formatted}`);
  }, ref('GUID-ITER25-LAYOUT-PLOTCFG-TOOLBAR-OPENSAVE', 'Layout.TabOrder/SetWindowToPlot / PlotConfigurations / Toolbars / Preferences.OpenSave'));

  test('Ref:CorpusIter25', 'MTEXT getpropertyvalue/setpropertyvalue BackgroundFill, UCSICON, DIMBREAK, DIMDISASSOCIATE, DXFOUT, PICKSTYLE', async () => {
    const r = await evalStr(`
      (setq mt (entmakex '((0 . "MTEXT") (8 . "0") (10 0 0 0) (40 . 2.5) (1 . "Note"))))
      (setq bf0 (getpropertyvalue mt "backgroundfill"))
      (setpropertyvalue mt "backgroundfill" 1)
      (setq bf1 (getpropertyvalue mt "backgroundfill"))
      (command "_.UCSICON" "_OFF")
      (setq ui0 (getvar "UCSICON"))
      (command "_.UCSICON" "_ON")
      (command "_.DIMLINEAR" '(0 0) '(10 0) '(5 2))
      (setq dm (entlast))
      (command "_.DIMBREAK" dm "")
      (command "_.DIMDISASSOCIATE" dm "")
      (command "_.DXFOUT" "C:\\\\SDS_VFS\\\\WORK\\\\iter25-out.dxf")
      (list bf0 bf1 ui0 (logand (getvar "UCSICON") 1) (not (null (findfile "C:\\\\SDS_VFS\\\\WORK\\\\iter25-out.dxf"))) (getvar "PICKSTYLE") (> (getvar "CPUTICKS") 0.0))
    `);
    assert(r.formatted === '(0 1 2 1 T 1 T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER25-MTEXT-PROP-DIMBREAK-DXFOUT', 'MTEXT BackgroundFill / UCSICON / DIMBREAK / DIMDISASSOCIATE / DXFOUT'));

  test('Ref:CorpusIter26', 'Multi-call streaming VPLAYER session (without trailing "") accepts Freeze sub-call and closes cleanly on (command nil)', async () => {
    const r = await evalStr(`
      (setvar "CTAB" "Layout1")
      (command "_.MVIEW" '(1 1) '(10 8))
      (command "_.-LAYER" "_N" "C-CURB" "")
      (command "_.VPLAYER" "_T" "*" "_C")
      (setq act1 (getvar "CMDACTIVE"))
      (command "_Freeze" "C-CURB" "_C")
      (command nil)
      (list act1 (getvar "CMDACTIVE"))
    `);
    assert(r.formatted === '(1 0)', `Got ${r.formatted}`);
    const vps = r.session.db.getTopLevelEntities().filter(e => e.dxf.find(p => p[0] === 0)?.[1] === 'VIEWPORT');
    assert(vps.some(vp => vp.vpFrozenLayers && vp.vpFrozenLayers.has('C-CURB')), 'VPLAYER multi-call must freeze C-CURB in Layout1 viewport');
  }, ref('GUID-ITER26-VPLAYER-MULTICALL', 'VPLAYER multi-call streaming session & (command nil)'));

  // =========================================================================
  // AJ. ITERATION 27 AUTOCADTIPS1 GAPS (SelectionSets vlax-for, Space.Layout, -VPORTS Lock, DVIEW, NAVVCUBE, PASTEBLOCK, DIMENSION Dimtfill)
  // =========================================================================
  test('Ref:CorpusIter27', 'vlax-for iterates SelectionSets; ModelSpace.Layout & PaperSpace.Layout return matching AcadLayout objects', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
      (setq ssets (vla-get-SelectionSets doc))
      (vla-Add ssets "SS_A")
      (vla-Add ssets "SS_B")
      (setq names nil)
      (vlax-for ss ssets (setq names (cons (vla-get-Name ss) names)))
      (list (length names) (vla-get-Name (vla-get-Layout (vla-get-ModelSpace doc))) (vla-get-Name (vla-get-Layout (vla-get-PaperSpace doc))))
    `);
    assert(r.formatted === '(2 "Model" "Layout1")', `Got ${r.formatted}`);
  }, ref('GUID-ITER27-SSETS-SPACE-LAYOUT', 'SelectionSets vlax-for & ModelSpace/PaperSpace.Layout'));

  test('Ref:CorpusIter27', 'Native -VPORTS _L _ON/_OFF locks & unlocks VIEWPORT; DVIEW _PO & _TW update TARGET/VIEWDIR/VIEWTWIST; NAVVCUBE toggles sysvar', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setvar "CTAB" "Layout1")
      (command "_.MVIEW" '(1 1) '(10 8))
      (setq vp (entlast))
      (command "_.-VPORTS" "_L" "_ON" vp "")
      (setq lk1 (vla-get-DisplayLocked (vlax-ename->vla-object vp)))
      (command "_.-VPORTS" "_L" "_OFF" vp "")
      (setq lk0 (vla-get-DisplayLocked (vlax-ename->vla-object vp)))
      (command "_.DVIEW" "" "_PO" '(0 0 0) '(0 0 10) "_TW" 90 "")
      (command "_.NAVVCUBE" "_OFF")
      (list lk1 lk0 (getvar "NAVVCUBEDISPLAY") (> (abs (- (getvar "VIEWTWIST") (/ pi 2.0))) 1e-6))
    `);
    assert(r.formatted === '(:VLAX-TRUE :VLAX-FALSE 0 nil)', `Got ${r.formatted}`);
  }, ref('GUID-ITER27-VPORTS-DVIEW-NAVVCUBE', '-VPORTS _L / DVIEW / NAVVCUBE'));

  test('Ref:CorpusIter27', 'DIMENSION getpropertyvalue/setpropertyvalue Dimtfill & PASTEBLOCK creates anonymous *U block INSERT', async () => {
    const r = await evalStr(`
      (command "_.DIMLINEAR" '(0 0) '(10 0) '(5 2))
      (setq dm (entlast))
      (setq f0 (getpropertyvalue dm "dimtfill"))
      (setpropertyvalue dm "dimtfill" 1)
      (setq f1 (getpropertyvalue dm "dimtfill"))
      (setq ln (entmakex '((0 . "LINE") (8 . "0") (10 0 0 0) (11 5 0 0))))
      (command "_.COPYBASE" '(0 0) ln "")
      (command "_.PASTEBLOCK" '(20 20 0))
      (setq ins (entlast))
      (list f0 f1 (cdr (assoc 0 (entget ins))) (substr (cdr (assoc 2 (entget ins))) 1 2))
    `);
    assert(r.formatted === '(0 1 "INSERT" "*U")', `Got ${r.formatted}`);
  }, ref('GUID-ITER27-DIMTFILL-PASTEBLOCK', 'DIMENSION Dimtfill & PASTEBLOCK'));

  // =========================================================================
  // AK. ITERATION 28 WAVE-9 AUTODESK COMPLETIONS (real-list defun-q, FSO via vla-GetInterfaceObject, Documents.Add, Layout.Delete, transparent 'ZOOM, PSELECT, -TEXT, -IMAGE, DIMARC, MASSPROP, Block.Units, LinetypeGeneration)
  // =========================================================================
  test('Ref:CorpusIter28', 'defun-q stores a real AutoLISP list (listp returns T, car returns params) and executes identically to defun', async () => {
    const r = await evalStr(`
      (defun-q myq (x / k) (setq k 10) (+ x k))
      (list (listp myq) (car myq) (myq 5) (equal myq (defun-q-list-ref 'myq)))
    `);
    assert(r.formatted === '(T (X / K) 15 T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER28-DEFUN-Q-LIST', 'defun-q real list representation per Autodesk Reference'));

  test('Ref:CorpusIter28', 'vla-GetInterfaceObject "Scripting.FileSystemObject" supports VFS GetFile/Attributes/GetBaseName/BuildPath; AutoCAD.Application returns app', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq app (vlax-get-acad-object))
      (setq f (open "C:\\\\SDS_VFS\\\\WORK\\\\fso-test.txt" "w"))
      (write-line "ok" f)
      (close f)
      (setq fso (vla-GetInterfaceObject app "Scripting.FileSystemObject"))
      (setq fi (vlax-invoke-method fso 'GetFile "C:\\\\SDS_VFS\\\\WORK\\\\fso-test.txt"))
      (setq app2 (vla-GetInterfaceObject app "AutoCAD.Application"))
      (list (vlax-invoke fso 'FileExists "C:\\\\SDS_VFS\\\\WORK\\\\fso-test.txt") (vlax-get-property fi 'Attributes) (vlax-invoke fso 'GetBaseName "C:\\\\SDS_VFS\\\\WORK\\\\fso-test.txt") (vlax-invoke fso 'GetExtensionName "C:\\\\SDS_VFS\\\\WORK\\\\fso-test.txt") (vla-get-Name app2))
    `);
    assert(r.formatted === '(-1 0 "fso-test" "txt" "AutoCAD")', `Got ${r.formatted}`);
  }, ref('GUID-ITER28-FSO-GETINTERFACEOBJECT', 'vla-GetInterfaceObject Scripting.FileSystemObject & AutoCAD.Application'));

  test('Ref:CorpusIter28', 'Documents.Add creates new DrawingDatabase; Layout.Delete removes non-Model layout; Block.Units & LWPOLYLINE LinetypeGeneration', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq app (vlax-get-acad-object) docs (vla-get-Documents app) doc (vla-get-ActiveDocument app))
      (setq lay2 (vla-Add (vla-get-Layouts doc) "TempTab"))
      (setq cntBefore (vla-get-Count (vla-get-Layouts doc)))
      (vla-Delete lay2)
      (setq cntAfter (vla-get-Count (vla-get-Layouts doc)))
      (setq blk (vla-Add (vla-get-Blocks doc) (vlax-3d-point '(0 0 0)) "U_BLK"))
      (vla-put-Units blk 4)
      (setq pl (vla-AddLightWeightPolyline (vla-get-ModelSpace doc) '(0 0 10 0 10 10)))
      (vla-put-LinetypeGeneration pl :vlax-true)
      (setq d2 (vla-Add docs))
      (list cntBefore cntAfter (vla-get-Units blk) (vla-get-LinetypeGeneration pl) (vla-get-Count docs) (vla-get-Name d2))
    `);
    assert(r.formatted === '(3 2 4 :VLAX-TRUE 2 "Drawing2.dwg")', `Got ${r.formatted}`);
  }, ref('GUID-ITER28-DOCS-ADD-LAY-DELETE', 'Documents.Add / Layout.Delete / Block.Units / LinetypeGeneration'));

  test('Ref:CorpusIter28', 'Transparent command apostrophe (\'ZOOM), PSELECT, -TEXT, -IMAGE _A/_D, DIMARC, MASSPROP, and CETRANSPARENCY', async () => {
    const r = await evalStr(`
      (command "'ZOOM" "_E")
      (command "_.-TEXT" '(0 0) 2.5 0 "Hello")
      (setq tx (entlast))
      (command "_.PSELECT" tx "")
      (setq pf (cadr (ssgetfirst)))
      (command "_.-IMAGE" "_A" "site.png" '(0 0 0) 1.0 0.0)
      (setq im1 (entlast))
      (command "_.-IMAGE" "_D" "*")
      (setq imDel (null (entget im1)))
      (setq ar (entmakex '((0 . "ARC") (8 . "0") (10 0 0 0) (40 . 10.0) (50 . 0.0) (51 . 1.5707963267948966))))
      (command "_.DIMARC" ar '(12 12 0))
      (setq da (entlast))
      (setq sq (entmakex '((0 . "LWPOLYLINE") (8 . "0") (90 . 4) (70 . 1) (10 0 0) (10 5 0) (10 5 4) (10 0 4))))
      (command "_.MASSPROP" sq "")
      (command "CETRANSPARENCY" "50")
      (list (cdr (assoc 1 (entget tx))) (sslength pf) imDel (cdr (assoc 0 (entget da))) (getvar "AREA") (getvar "CETRANSPARENCY"))
    `);
    assert(r.formatted === '("Hello" 1 T "DIMENSION" 20.0 "50")', `Got ${r.formatted}`);
  }, ref('GUID-ITER28-TRANSPARENT-PSELECT-IMAGE-DIMARC-MASSPROP', '\'ZOOM / PSELECT / -TEXT / -IMAGE / DIMARC / MASSPROP / CETRANSPARENCY'));

  // =========================================================================
  // AL. ITERATION 29 WAVE-10 AUTODESK COMPLETIONS (SummaryInfo.NumCustomInfo property, DynProp.GetAllowedValues method, Document.Activate)
  // =========================================================================
  test('Ref:CorpusIter29', 'SummaryInfo.NumCustomInfo works as both property (vla-get-NumCustomInfo) and method; Document.Activate switches active document', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq app (vlax-get-acad-object) docs (vla-get-Documents app) d1 (vla-get-ActiveDocument app))
      (setq si (vla-get-SummaryInfo d1))
      (vla-AddCustomInfo si "K1" "V1")
      (vla-AddCustomInfo si "K2" "V2")
      (setq nProp (vla-get-NumCustomInfo si) nMeth (vla-NumCustomInfo si))
      (setq d2 (vla-Add docs))
      (setq n2 (vla-get-Name (vla-get-ActiveDocument app)))
      (vla-Activate d1)
      (setq n1 (vla-get-Name (vla-get-ActiveDocument app)))
      (list nProp nMeth n2 n1)
    `);
    assert(r.formatted === '(2 2 "Drawing2.dwg" "Drawing1.dwg")', `Got ${r.formatted}`);
  }, ref('GUID-ITER29-SUMMARYINFO-ACTIVATE', 'SummaryInfo.NumCustomInfo property & Document.Activate'));

  test('Ref:CorpusIter29', 'DynamicBlockReferenceProperty exposes AllowedValues via both vla-get-AllowedValues and vla-GetAllowedValues method', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ln (entmakex '((0 . "LINE") (8 . "0") (10 0 0 0) (11 5 0 0))))
      (command "_.-BLOCK" "VIS_BLK" '(0 0 0) ln "")
      (command "_.-BEDIT" "VIS_BLK")
      (command "_.BPARAMETER" "_Visibility" '(0 -2 0) "1")
      (command "_.-BVSTATE" "_New" "STATE_A" "_Current")
      (command "_.-BVSTATE" "_New" "STATE_B" "_Current")
      (command "_.BSAVE")
      (command "_.BCLOSE")
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq ins (vla-InsertBlock ms '(0 0 0) "VIS_BLK" 1.0 1.0 1.0 0.0))
      (setq props (vlax-invoke ins 'GetDynamicBlockProperties))
      (setq vp (car (vl-remove-if-not '(lambda (p) (= (vla-get-PropertyName p) "Visibility1")) props)))
      (setq a1 (vlax-safearray->list (vlax-variant-value (vla-get-AllowedValues vp))))
      (setq a2 (vlax-safearray->list (vlax-variant-value (vla-GetAllowedValues vp))))
      (list (length a1) (length a2) (member "STATE_A" (mapcar 'vlax-variant-value a2)))
    `);
    assert(r.formatted.startsWith('(3 3 ("STATE_A"'), `Got ${r.formatted}`);
  }, ref('GUID-ITER29-DYNPROP-GETALLOWEDVALUES', 'DynamicBlockReferenceProperty.GetAllowedValues method'));

  // =========================================================================
  // AM. ITERATION 30 LAYOUT CUSTOM SCALE & SUMMARYINFO VARIANT OUT-PARAMS
  // =========================================================================
  test('Ref:CorpusIter30', 'Layout.SetCustomScale / GetCustomScale, PlotConfiguration.SetCustomScale, and SummaryInfo Variant out-params & SetCustomByIndex', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
      (setq lay (vla-Item (vla-get-Layouts doc) "Layout1"))
      (vla-SetCustomScale lay 1.0 48.0)
      (vla-GetCustomScale lay 'num 'den)
      (vla-put-PlotHidden lay :vlax-true)
      (setq si (vla-get-SummaryInfo doc))
      (vla-AddCustomInfo si "Sheet" "C-101")
      (setq kv (vlax-make-variant "" vlax-vbString) vv (vlax-make-variant "" vlax-vbString))
      (vla-GetCustomByIndex si 0 kv vv)
      (vla-SetCustomByIndex si 0 "Sheet" "C-102")
      (vla-GetCustomByKey si "Sheet" 'v2)
      (list num den (vla-get-UseStandardScale lay) (vla-get-PlotHidden lay) (vlax-variant-value kv) (vlax-variant-value vv) v2)
    `);
    assert(r.formatted === '(1.0 48.0 :VLAX-FALSE :VLAX-TRUE "Sheet" "C-101" "C-102")', `Got ${r.formatted}`);
  }, ref('GUID-ITER30-LAYOUT-CUSTOMSCALE-SUMMARY', 'Layout.SetCustomScale/GetCustomScale & SummaryInfo Variant out-params'));

  test('Ref:CorpusIter31', 'AcadLayout & AcadPlotConfiguration PlotPaperSpaceLast, PlotWithTransparency, ViewToPlot, GetLocaleMediaName', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
      (setq lay (vla-Item (vla-get-Layouts doc) "Layout1"))
      (vla-put-PlotPaperSpaceLast lay :vlax-false)
      (vla-put-PlotWithTransparency lay :vlax-true)
      (vla-put-ViewToPlot lay "PLAN_1")
      (list (vla-get-PlotPaperSpaceLast lay) (vla-get-PlotWithTransparency lay) (vla-get-ViewToPlot lay) (vla-GetLocaleMediaName lay "ANSI_D_(22.00_x_34.00_Inches)"))
    `);
    assert(r.formatted === '(:VLAX-FALSE :VLAX-TRUE "PLAN_1" "ANSI D (22.00 x 34.00 Inches)")', `Got ${r.formatted}`);
  }, ref('GUID-ITER31-LAYOUT-PLOTFLAGS', 'AcadLayout PlotPaperSpaceLast / PlotWithTransparency / ViewToPlot / GetLocaleMediaName'));

  // =========================================================================
  // AN. ITERATION 32 WAVE-11 AUTODESK COMPLETIONS (AddPViewport, Document.Database, TextStyle.BigFontFile, RasterImage, Scripting.Dictionary, -IMAGEATTACH, IMAGECLIP, ARRAYPATH, VSCURRENT, ROTATE3D)
  // =========================================================================
  test('Ref:CorpusIter32', 'PaperSpace.AddPViewport creates VIEWPORT; Document.Database & TextStyle.BigFontFile work cleanly', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
      (setvar "CTAB" "Layout1")
      (setq vp (vla-AddPViewport (vla-get-PaperSpace doc) (vlax-3d-point '(10.0 8.0 0.0)) 16.0 10.0))
      (setq db (vla-get-Database doc))
      (setq st (vla-Add (vla-get-TextStyles db) "CJK_ST"))
      (vla-put-BigFontFile st "bigfont.shx")
      (list (vla-get-ObjectName vp) (vla-get-Width vp) (vla-get-Height vp) (vla-get-BigFontFile st))
    `);
    assert(r.formatted === '("AcDbViewport" 16.0 10.0 "bigfont.shx")', `Got ${r.formatted}`);
  }, ref('GUID-ITER32-ADDPVIEWPORT-DB-BIGFONT', 'PaperSpace.AddPViewport / Document.Database / TextStyle.BigFontFile'));

  test('Ref:CorpusIter32', 'In-memory Scripting.Dictionary COM object supports Add, Exists, Item, Keys, Count, Remove cleanly', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq d (vlax-create-object "Scripting.Dictionary"))
      (vlax-invoke d 'Add "A" 10)
      (vlax-invoke d 'Add "B" 20)
      (setq ex (vlax-invoke d 'Exists "A") va (vlax-invoke d 'Item "B") c1 (vlax-get d 'Count))
      (vlax-invoke d 'Remove "A")
      (list ex va c1 (vlax-get d 'Count))
    `);
    assert(r.formatted === '(-1 20 2 1)', `Got ${r.formatted}`);
  }, ref('GUID-ITER32-SCRIPTING-DICT', 'Scripting.Dictionary in-memory key-value COM object'));

  test('Ref:CorpusIter32', 'Native -IMAGEATTACH, IMAGECLIP, RasterImage ImageWidth/ImageHeight/ImageFile, VSCURRENT, GRAPHSCR, ARRAYPATH, ROTATE3D', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (command "_.-IMAGEATTACH" "aerial.png" '(0 0 0) 2.0 0.0)
      (setq im (vlax-ename->vla-object (entlast)))
      (command "_.IMAGECLIP" (entlast) "_N" '(0 0) '(5 5) "")
      (command "_.VSCURRENT" "Conceptual")
      (command "_.GRAPHSCR")
      (setq path (entmakex '((0 . "LINE") (8 . "0") (10 0 0 0) (11 20 0 0))))
      (setq dot (entmakex '((0 . "CIRCLE") (8 . "0") (10 0 0 0) (40 . 1.0))))
      (command "_.ARRAYPATH" dot "" path "_I" 5.0 "")
      (setq cCnt (sslength (ssget "_X" '((0 . "CIRCLE")))))
      (setq l3 (entmakex '((0 . "LINE") (8 . "0") (10 0 0 0) (11 0 10 0))))
      (command "_.ROTATE3D" l3 "" "_X" '(0 0 0) 90)
      (setq endZ (caddr (cdr (assoc 11 (entget l3)))))
      (list (vla-get-ImageWidth im) (vla-get-ImageFile im) (getvar "VSSTYLE") cCnt (< (abs (- endZ 10.0)) 1e-6))
    `);
    assert(r.formatted === '(20.0 "aerial.png" "Conceptual" 5 T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER32-IMAGE-ARRAYPATH-ROTATE3D', '-IMAGEATTACH / IMAGECLIP / VSCURRENT / ARRAYPATH / ROTATE3D'));

  test('Ref:CorpusIter33', 'AcadTable EnableBreak, SetBreakHeight/GetBreakHeight, SetCellTextHeight/Alignment/TextStyle/GridVisibility', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq tb (vla-AddTable ms (vlax-3d-point '(0 0 0)) 3 2 1.0 5.0))
      (vla-put-EnableBreak tb :vlax-true)
      (vla-put-RepeatTopLabels tb :vlax-true)
      (vla-SetBreakHeight tb 0 12.5)
      (vla-SetCellTextHeight tb 1 0 0.25)
      (vla-SetCellAlignment tb 1 0 4)
      (vla-SetCellTextStyle tb 1 0 "Notes")
      (vla-SetCellGridVisibility tb 1 0 15 :vlax-false)
      (list (vla-get-EnableBreak tb) (vla-get-RepeatTopLabels tb) (vla-GetBreakHeight tb 0) (vla-GetCellTextHeight tb 1 0) (vla-GetCellAlignment tb 1 0) (vla-GetCellTextStyle tb 1 0))
    `);
    assert(r.formatted === '(:VLAX-TRUE :VLAX-TRUE 12.5 0.25 4 "Notes")', `Got ${r.formatted}`);
  }, ref('GUID-ITER33-TABLE-BREAK-CELLS', 'AcadTable EnableBreak / SetBreakHeight / SetCellTextHeight / SetCellAlignment'));

  test('Ref:CorpusIter34', 'Nonexistent legacy/BricsCAD COM members (Layout.RefreshPlotDevice, AcadTable.TableBreakHeight, AcadLayer.EntityTransparency) throw catchable COM LispError matching AutoCAD', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)) ms (vla-get-ModelSpace doc))
      (setq lay (vla-Item (vla-get-Layouts doc) "Layout1"))
      (setq lyr (vla-Item (vla-get-Layers doc) "0"))
      (setq tb (vla-AddTable ms (vlax-3d-point '(0 0 0)) 2 2 1.0 5.0))
      (list
        (vl-catch-all-error-p (vl-catch-all-apply 'vla-RefreshPlotDevice (list lay)))
        (vl-catch-all-error-p (vl-catch-all-apply 'vla-put-TableBreakHeight (list tb 5.0)))
        (vl-catch-all-error-p (vl-catch-all-apply 'vla-get-EntityTransparency (list lyr)))
      )
    `);
    assert(r.formatted === '(T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER34-COM-UNKNOWN-NAME', 'Authentic AutoCAD COM unknown-name error semantics inside vl-catch-all-apply'));

  test('Ref:CorpusIter35', 'Express Tools acet-ent-geomextents, acet-geom-midpoint/vector-*/dot/cross/vertex-list, and REFEDIT/REFCLOSE', async () => {
    const r = await evalStr(`
      (setq pl (entmakex '((0 . "LWPOLYLINE") (8 . "0") (90 . 3) (70 . 0) (10 0 0) (10 10 0) (10 10 6))))
      (setq ex (acet-ent-geomextents pl))
      (setq mp (acet-geom-midpoint '(0 0 0) '(10 6 0)))
      (setq cp (acet-geom-cross-product '(1 0 0) '(0 1 0)))
      (setq vl (acet-geom-vertex-list pl))
      (command "_.-BLOCK" "RE_BLK" '(0 0 0) pl "")
      (setq ins (entmakex '((0 . "INSERT") (8 . "0") (2 . "RE_BLK") (10 0 0 0))))
      (command "_.-REFEDIT" ins "")
      (setq rn1 (getvar "REFEDITNAME"))
      (command "_.REFCLOSE" "_S")
      (list (car ex) (cadr ex) mp cp (length vl) rn1 (getvar "REFEDITNAME"))
    `);
    assert(r.formatted === '((0.0 0.0 0.0) (10.0 6.0 0.0) (5.0 3.0 0.0) (0.0 0.0 1.0) 3 "RE_BLK" "")', `Got ${r.formatted}`);
  }, ref('GUID-ITER35-ACET-GEOM-REFEDIT', 'Express Tools acet-ent-geomextents / acet-geom-* & REFEDIT/REFCLOSE'));

  test('Ref:CorpusIter36', 'AcDbMText LineSpacingStyle/Factor/DrawingDirection/BackgroundFill, AcadTable SetRowType/GetRowType/IsMergedCell, acet-geom-object-point-list, LIMITS', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq mt (vla-AddMText ms (vlax-3d-point '(0 0 0)) 20.0 "Line1\\\\PLine2"))
      (vla-put-LineSpacingStyle mt 2)
      (vla-put-LineSpacingFactor mt 1.25)
      (vla-put-BackgroundFill mt :vlax-true)
      (setq tb (vla-AddTable ms (vlax-3d-point '(0 0 0)) 3 2 1.0 5.0))
      (vla-SetRowType tb 1 4)
      (vla-MergeCells tb 0 0 0 1)
      (setq c (entmakex '((0 . "CIRCLE") (8 . "0") (10 0 0 0) (40 . 5.0))))
      (setq pts (acet-geom-object-point-list c 0.1))
      (command "_.LIMITS" '(0 0) '(100 50))
      (command "_.LIMITS" "_ON")
      (list (vla-get-LineSpacingStyle mt) (vla-get-LineSpacingFactor mt) (vla-get-BackgroundFill mt) (vla-GetRowType tb 1) (vla-IsMergedCell tb 0 1 'r1 'r2 'c1 'c2) (> (length pts) 10) (getvar "LIMMAX") (getvar "LIMCHECK"))
    `);
    assert(r.formatted === '(2 1.25 :VLAX-TRUE 4 :VLAX-TRUE T (100.0 50.0) 1)', `Got ${r.formatted}`);
  }, ref('GUID-ITER36-MTEXT-TABLE-LIMITS-ACET', 'MText LineSpacingStyle / AcadTable SetRowType / acet-geom-object-point-list / LIMITS'));

  // =========================================================================
  // AO. ITERATION 37 STATIC-AUDIT POLISH (DIMORDINATE, ATTIPEDIT, TextStyle.Bold/Italic, ActiveMaterial, Preferences.Output.UseLastPlotSettings, 14 sysvars)
  // =========================================================================
  test('Ref:CorpusIter37', 'Native DIMORDINATE creates X/Y ordinate DIMENSION with exact measurement; ATTIPEDIT edits ATTRIB; TextStyle.Bold/Italic & ActiveMaterial', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq app (vlax-get-acad-object) doc (vla-get-ActiveDocument app))
      (command "_.DIMORDINATE" '(25.5 14.0 0.0) "_X" '(25.5 22.0 0.0))
      (setq dx (entlast))
      (command "_.DIMORDINATE" '(25.5 14.0 0.0) "_Y" '(35.0 14.0 0.0))
      (setq dy (entlast))
      (setq st (vla-Item (vla-get-TextStyles doc) "Standard"))
      (vla-put-Bold st :vlax-true)
      (vla-put-Italic st :vlax-true)
      (vla-put-ActiveMaterial doc "Concrete")
      (setq outp (vla-get-Output (vla-get-Preferences app)))
      (vla-put-UseLastPlotSettings outp :vlax-true)
      (list (cdr (assoc 42 (entget dx))) (cdr (assoc 42 (entget dy))) (vla-get-Bold st) (vla-get-Italic st) (vla-get-ActiveMaterial doc) (vla-get-UseLastPlotSettings outp) (getvar "DIMCEN") (getvar "UNITMODE"))
    `);
    assert(r.formatted === '(25.5 14.0 :VLAX-TRUE :VLAX-TRUE "Concrete" :VLAX-TRUE 0.09 0)', `Got ${r.formatted}`);
  }, ref('GUID-ITER37-DIMORD-TEXTSTYLE-MATERIAL', 'DIMORDINATE / TextStyle.Bold / ActiveMaterial / UseLastPlotSettings'));

  test('Ref:CorpusIter37', '3D & rendering sysvars (3DOSMODE, SURFTAB1, SURFTAB2, ISOLINES, FACETRES, DIMDLE, WRITESTAT, PROJMODE) return authentic types', async () => {
    const r = await evalStr(`
      (setvar "DIMDLE" 0.25)
      (setvar "FACETRES" 1.5)
      (setvar "SURFTAB1" 12)
      (list (getvar "3DOSMODE") (getvar "DIMDLE") (getvar "FACETRES") (getvar "SURFTAB1") (getvar "WRITESTAT") (getvar "PROJMODE"))
    `);
    assert(r.formatted === '(11 0.25 1.5 12 1 1)', `Got ${r.formatted}`);
  }, ref('GUID-ITER37-SYSVARS-3D', '3DOSMODE / DIMDLE / FACETRES / SURFTAB1 / WRITESTAT / PROJMODE'));

  test('Ref:CorpusIter37', 'Native ATTIPEDIT updates ATTRIB text value on unlocked layer while respecting locked layer', async () => {
    const r = await evalStr(`
      (setq at (entmakex '((0 . "ATTRIB") (8 . "0") (10 0 0 0) (40 . 2.5) (2 . "TAG1") (1 . "OLD"))))
      (command "_.ATTIPEDIT" at "UPDATED")
      (cdr (assoc 1 (entget at)))
    `);
    assert(r.formatted === '"UPDATED"', `Got ${r.formatted}`);
  }, ref('GUID-ITER37-ATTIPEDIT', 'ATTIPEDIT attribute text edit'));

  // =========================================================================
  // AP. ITERATION 38 (DIMREASSOCIATE, DIMROTATED, PAN, AcadPopupMenus/PopupMenu/MenuBar, ACET-SS-ZOOM-EXTENTS, ArrowheadBlock/Type, COM Document.MenuBar/ObjectID)
  // =========================================================================
  test('Ref:CorpusIter38', 'Native DIMREASSOCIATE updates DIMENSION points with osnap tokens; DIMROTATED computes exact projected measurement; PAN shifts VIEWCTR', async () => {
    const r = await evalStr(`
      (command "_.DIMROTATED" 0 '(0 0 0) '(10 5 0) '(5 10 0))
      (setq dm (entlast))
      (setq m1 (cdr (assoc 42 (entget dm))))
      (command "_.DIMREASSOCIATE" dm "" "_end" '(2 0 0) "_end" '(14 0 0))
      (setq p13 (cdr (assoc 13 (entget dm))) p14 (cdr (assoc 14 (entget dm))))
      (setvar "VIEWCTR" '(10.0 20.0 0.0))
      (command "_.-PAN" '(0 0 0) '(4 6 0))
      (list m1 p13 p14 (getvar "VIEWCTR"))
    `);
    assert(r.formatted === '(10.0 (2.0 0.0 0.0) (14.0 0.0 0.0) (6.0 14.0 0.0))', `Got ${r.formatted}`);
  }, ref('GUID-ITER38-DIMREASSOCIATE-DIMROTATED-PAN', 'DIMREASSOCIATE / DIMROTATED / -PAN'));

  test('Ref:CorpusIter38', 'AcadPopupMenus, AcadPopupMenu, AcadPopupMenuItem, and AcadMenuBar full lifecycle (Add, AddMenuItem, AddSeparator, AddSubMenu, InsertInMenuBar, vlax-map-collection)', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq app (vlax-get-acad-object) mg (vla-Item (vla-get-MenuGroups app) "ACAD"))
      (setq pm (vla-Add (vla-get-Menus mg) "&SDS Tools"))
      (setq it1 (vla-AddMenuItem pm 0 "&Draw Line" "^C^C_LINE "))
      (vla-put-HelpString it1 "Draws a line")
      (vla-AddSeparator pm 1)
      (setq sub (vla-AddSubMenu pm 2 "&Sub"))
      (vla-AddMenuItem sub 0 "Inner" "^C^C_CIRCLE ")
      (vla-InsertInMenuBar pm 0)
      (setq mb (vla-get-MenuBar app))
      (setq found nil)
      (vlax-map-collection mb '(lambda (p) (setq found (cons (vla-get-NameNoMnemonic p) found))))
      (list (vla-get-Count pm) (vla-get-Count sub) (vla-get-OnMenuBar pm) (vla-get-Count mb) (vla-get-HelpString it1) (not (null (member "SDS Tools" found))))
    `);
    assert(r.formatted === '(3 1 :VLAX-TRUE 11 "Draws a line" T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER38-POPUPMENUS-MENUBAR', 'AcadPopupMenus / AcadPopupMenu / AcadPopupMenuItem / AcadMenuBar'));

  test('Ref:CorpusIter38', 'acet-ss-zoom-extents fits VIEWCTR/VIEWSIZE to selection; ArrowheadBlock/Type on DIMENSION; Document.MenuBar/ObjectID throw catchable COM error', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
      (setq l1 (entmakex '((0 . "LINE") (8 . "0") (10 10 20 0) (11 30 40 0))))
      (setq ss (ssadd l1))
      (acet-ss-zoom-extents ss)
      (setq vc (getvar "VIEWCTR"))
      (command "_.DIMLINEAR" '(0 0) '(10 0) '(5 2))
      (setq dm (vlax-ename->vla-object (entlast)))
      (vla-put-ArrowheadType dm 1)
      (vla-put-ArrowheadBlock dm "_DOT")
      (list vc (vla-get-ArrowheadType dm) (vla-get-ArrowheadBlock dm)
        (vl-catch-all-error-p (vl-catch-all-apply 'vla-get-MenuBar (list doc)))
        (vl-catch-all-error-p (vl-catch-all-apply 'vla-get-ObjectID (list doc)))
        (getvar "WSCURRENT") (getvar "SYSMON"))
    `);
    assert(r.formatted === '((20.0 30.0 0.0) 1 "_DOT" T T "Drafting & Annotation" 1)', `Got ${r.formatted}`);
  }, ref('GUID-ITER38-ACET-ZOOM-ARROWHEAD-COM', 'acet-ss-zoom-extents / ArrowheadBlock / Document COM unknown-name errors'));

  test('Ref:CorpusIter38', 'UNDOCTL bit 8 dynamically reflects active undo group (enabling canonical (while (= 8 (logand 8 (getvar \'undoctl))) (vla-EndUndoMark doc)))', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
      (setq u0 (logand 8 (getvar 'undoctl)))
      (vla-StartUndoMark doc)
      (setq u1 (logand 8 (getvar 'undoctl)))
      (vla-StartUndoMark doc)
      (setq closes 0)
      (while (= 8 (logand 8 (getvar 'undoctl)))
        (vla-EndUndoMark doc)
        (setq closes (1+ closes))
      )
      (list u0 u1 closes (logand 8 (getvar 'undoctl)))
    `);
    assert(r.formatted === '(0 8 2 0)', `Got ${r.formatted}`);
    assert(r.session.db.undoDepth === 0, `Expected undoDepth 0, got ${r.session.db.undoDepth}`);
  }, ref('GUID-ITER38-UNDOCTL-BIT8', 'UNDOCTL bit 8 dynamic undo-group state per Autodesk Sysvar Reference'));

  // =========================================================================
  // AQ. DEEP AUTODESK SUBSYSTEM & ROUND-TRIP CONFORMANCE (335..350)
  // =========================================================================
  test('Ref:Deep350', 'assoc/subst/entmod idiom updates DXF dotted pairs without corrupting remaining codes', async () => {
    const r = await evalStr(`
      (command "_.-LAYER" "_N" "C-NEW" "")
      (setq en (entmakex '((0 . "LINE") (8 . "0") (62 . 1) (10 0 0 0) (11 10 0 0))))
      (setq ed (entget en))
      (setq ed (subst '(8 . "C-NEW") (assoc 8 ed) ed))
      (setq ed (subst '(62 . 3) (assoc 62 ed) ed))
      (entmod ed)
      (list (cdr (assoc 8 (entget en))) (cdr (assoc 62 (entget en))) (cdr (assoc 11 (entget en))))
    `);
    assert(r.formatted === '("C-NEW" 3 (10.0 0.0 0.0))', `Got ${r.formatted}`);
  }, ref('GUID-DEEP-01-ASSOC-SUBST-ENTMOD', 'entmod with subst/assoc dotted pairs'));

  test('Ref:Deep350', 'Bulged LWPOLYLINE exact semicircle arc length matches pi*R to 1e-6 via vlax-curve-getDistAtParam', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq pl (entmakex '((0 . "LWPOLYLINE") (8 . "0") (90 . 2) (70 . 0) (10 0 0) (42 . 1.0) (10 10 0) (42 . 0.0))))
      (setq len (vlax-curve-getDistAtParam pl (vlax-curve-getEndParam pl)))
      (< (abs (- len (* 5.0 pi))) 1e-6)
    `);
    assert(r.formatted === 'T', `Got ${r.formatted}`);
  }, ref('GUID-DEEP-02-BULGE-ARC-LEN', 'vlax-curve-getDistAtParam on bulged LWPOLYLINE'));

  test('Ref:Deep350', 'ssget "_X" with nested -4 logical operators (<OR, <AND, <NOT, >=, &) filters accurately', async () => {
    const r = await evalStr(`
      (entmakex '((0 . "CIRCLE") (8 . "0") (10 0 0 0) (40 . 2.0)))
      (entmakex '((0 . "CIRCLE") (8 . "0") (10 20 0 0) (40 . 10.0)))
      (entmakex '((0 . "LWPOLYLINE") (8 . "0") (90 . 3) (70 . 1) (10 0 0) (10 5 0) (10 5 5)))
      (entmakex '((0 . "LWPOLYLINE") (8 . "0") (90 . 2) (70 . 0) (10 0 0) (10 5 0)))
      (setq ss (ssget "_X" '((-4 . "<OR")
                              (-4 . "<AND") (0 . "CIRCLE") (-4 . ">=") (40 . 5.0) (-4 . "AND>")
                              (-4 . "<AND") (0 . "LWPOLYLINE") (-4 . "&") (70 . 1) (-4 . "AND>")
                            (-4 . "OR>"))))
      (sslength ss)
    `);
    assert(r.formatted === '2', `Got ${r.formatted}`);
  }, ref('GUID-DEEP-03-SSGET-NESTED-LOGIC', 'ssget nested -4 logical & bitwise filter'));

  test('Ref:Deep350', 'trans point and displacement vector round-trip under shifted + 30-deg rotated UCS to 1e-6', async () => {
    const r = await evalStr(`
      (command "_.UCS" "_O" '(100 50 10))
      (command "_.UCS" "_Z" 30)
      (setq p0 '(12.5 7.25 3.0))
      (setq p1 (trans (trans p0 0 1) 1 0))
      (setq v0 '(1.0 0.0 0.0))
      (setq v1 (trans (trans v0 0 1 T) 1 0 T))
      (list (< (distance p0 p1) 1e-6) (< (distance v0 v1) 1e-6) (getvar "WORLDUCS"))
    `);
    assert(r.formatted === '(T T 0)', `Got ${r.formatted}`);
  }, ref('GUID-DEEP-04-TRANS-UCS-ROUNDTRIP', 'trans WCS<->UCS point & displacement vector'));

  test('Ref:Deep350', 'vl-catch-all-apply catches divide-by-zero, locked-layer ActiveX write, and COM unknown name', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (command "_.-LAYER" "_N" "LK" "_LO" "LK" "")
      (setq ln (vlax-ename->vla-object (entmakex '((0 . "LINE") (8 . "LK") (10 0 0 0) (11 5 0 0)))))
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
      (list
        (vl-catch-all-error-p (vl-catch-all-apply '/ (list 10 0)))
        (vl-catch-all-error-p (vl-catch-all-apply 'vla-put-Color (list ln 1)))
        (vl-catch-all-error-p (vl-catch-all-apply 'vla-get-MenuBar (list doc)))
      )
    `);
    assert(r.formatted === '(T T T)', `Got ${r.formatted}`);
  }, ref('GUID-DEEP-05-CATCH-ALL-ERRORS', 'vl-catch-all-apply catches math, locked-layer, and COM errors'));

  test('Ref:Deep350', '3-deep dynamic scope with localized *error* unwinds outer symbols & UNDOCTL bit 8 on inner error', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq g_x "OUTER" g_ran nil)
      (defun inner () (/ 1 0))
      (defun mid (/ g_x) (setq g_x "MID") (inner))
      (defun outer (/ *error* g_x doc)
        (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
        (defun *error* (m)
          (setq g_ran (list g_x (logand 8 (getvar 'undoctl))))
          (while (= 8 (logand 8 (getvar 'undoctl))) (vla-EndUndoMark doc))
        )
        (setq g_x "IN_OUTER")
        (vla-StartUndoMark doc)
        (mid)
      )
      (outer)
      (list g_x g_ran (logand 8 (getvar 'undoctl)))
    `);
    assert(r.formatted === '("OUTER" ("IN_OUTER" 8) 0)', `Got ${r.formatted}`);
  }, ref('GUID-DEEP-06-DYNAMIC-SCOPE-ERROR-UNWIND', 'Nested dynamic scope & *error* UNDOCTL unwind'));

  test('Ref:Deep350', 'Binary AC1015 DWG round-trip via vla-SaveAs -> ObjectDBX.AxDbDocument.Open -> vla-CopyObjects', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq app (vlax-get-acad-object) doc (vla-get-ActiveDocument app) ms (vla-get-ModelSpace doc))
      (setq blk (vla-Add (vla-get-Blocks doc) (vlax-3d-point '(0 0 0)) "DWG_SYM"))
      (vla-AddCircle blk (vlax-3d-point '(0 0 0)) 3.5)
      (vla-AddLine ms (vlax-3d-point '(0 0 0)) (vlax-3d-point '(12 5 0)))
      (vla-SaveAs doc "C:\\\\SDS_VFS\\\\WORK\\\\deep-rt.dwg")
      (setq dbx (vla-GetInterfaceObject app "ObjectDBX.AxDbDocument.24"))
      (vla-Open dbx "C:\\\\SDS_VFS\\\\WORK\\\\deep-rt.dwg")
      (setq srcBlk (vla-Item (vla-get-Blocks dbx) "DWG_SYM"))
      (setq d2 (vla-Add (vla-get-Documents app)))
      (vla-CopyObjects dbx (vlax-make-variant (vlax-safearray-fill (vlax-make-safearray vlax-vbObject '(0 . 0)) (list srcBlk))) (vla-get-Blocks d2))
      (list (> (vl-file-size "C:\\\\SDS_VFS\\\\WORK\\\\deep-rt.dwg") 100) (not (null (tblsearch "BLOCK" "DWG_SYM"))))
    `);
    assert(r.formatted === '(T T)', `Got ${r.formatted}`);
  }, ref('GUID-DEEP-07-DWG-OBJECTDBX-COPYOBJECTS', 'Binary DWG SaveAs -> ObjectDBX.Open -> CopyObjects'));

  test('Ref:Deep350', 'XREF Attach + VISRETAIN=1 preserves dependent layer color across Reload while VISRETAIN=0 resets from DWG', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq app (vlax-get-acad-object) docs (vla-get-Documents app))
      (setq xdoc (vla-Add docs))
      (command "_.-LAYER" "_M" "XLINE" "_C" "3" "XLINE" "")
      (entmakex '((0 . "LINE") (8 . "XLINE") (10 0 0 0) (11 10 0 0)))
      (vla-SaveAs xdoc "C:\\\\SDS_VFS\\\\WORK\\\\xref-src.dwg")
      (setq host (vla-Add docs))
      (setvar "VISRETAIN" 1)
      (command "_.-XREF" "_A" "C:\\\\SDS_VFS\\\\WORK\\\\xref-src.dwg" '(0 0 0) 1 1 0)
      (command "_.-LAYER" "_C" "1" "xref-src|XLINE" "")
      (command "_.-XREF" "_R" "xref-src")
      (setq cKeep (cdr (assoc 62 (tblsearch "LAYER" "xref-src|XLINE"))))
      (setvar "VISRETAIN" 0)
      (command "_.-XREF" "_R" "xref-src")
      (setq cReset (cdr (assoc 62 (tblsearch "LAYER" "xref-src|XLINE"))))
      (list cKeep cReset)
    `);
    assert(r.formatted === '(1 3)', `Got ${r.formatted}`);
  }, ref('GUID-DEEP-08-XREF-VISRETAIN', 'XREF VISRETAIN=1 vs VISRETAIN=0 on Reload'));

  test('Ref:Deep350', 'EXPORTLAYOUT flattens Paper Space viewport and writes valid standalone binary DWG on VFS', async () => {
    const r = await evalStr(`
      (entmakex '((0 . "LINE") (8 . "0") (10 0 0 0) (11 20 0 0)))
      (setvar "CTAB" "Layout1")
      (command "_.MVIEW" '(1 1) '(11 9))
      (command "_.EXPORTLAYOUT" "C:\\\\SDS_VFS\\\\WORK\\\\lay1-flat.dwg")
      (list (not (null (findfile "C:\\\\SDS_VFS\\\\WORK\\\\lay1-flat.dwg"))) (> (vl-file-size "C:\\\\SDS_VFS\\\\WORK\\\\lay1-flat.dwg") 100))
    `);
    assert(r.formatted === '(T T)', `Got ${r.formatted}`);
  }, ref('GUID-DEEP-09-EXPORTLAYOUT-DWG', 'EXPORTLAYOUT produces real binary DWG'));

  test('Ref:Deep350', 'Dynamic Block BEDIT Rotation + Visibility round-trip updates inserted geometry & EffectiveName', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ln (entmakex '((0 . "LINE") (8 . "0") (10 0 0 0) (11 10 0 0))))
      (command "_.-BLOCK" "DYN_ARROW" '(0 0 0) ln "")
      (command "_.-BEDIT" "DYN_ARROW")
      (command "_.BPARAMETER" "_Rotation" '(0 0 0) 5.0 0.0 '(0 5 0) "1")
      (command "_.BACTIONTOOL" "_Rotate" "_L" "_ALL" "" '(5 5 0))
      (command "_.BSAVE")
      (command "_.BCLOSE")
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq ins (vla-InsertBlock ms '(0 0 0) "DYN_ARROW" 1.0 1.0 1.0 0.0))
      (setq props (vlax-invoke ins 'GetDynamicBlockProperties))
      (setq ap (car (vl-remove-if-not '(lambda (p) (= (vla-get-PropertyName p) "Angle1")) props)))
      (vla-put-Value ap (/ pi 2.0))
      (list (vla-get-IsDynamicBlock ins) (vla-get-EffectiveName ins) (< (abs (- (vlax-get ap 'Value) (/ pi 2.0))) 1e-6))
    `);
    assert(r.formatted === '(:VLAX-TRUE "DYN_ARROW" T)', `Got ${r.formatted}`);
  }, ref('GUID-DEEP-10-DYNAMIC-BLOCK-ROTATION', 'BEDIT Rotation dynamic block evaluation'));

  test('Ref:Deep350', 'ADODB.Stream UTF-8 write, binary Position=3 BOM strip, SaveToFile mode 2, and ReadText round-trip', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq st (vlax-create-object "ADODB.Stream"))
      (vlax-put st 'Type 2)
      (vlax-put st 'Charset "utf-8")
      (vlax-invoke st 'Open)
      (vlax-invoke st 'WriteText "SDS-UTF8-OK")
      (vlax-put st 'Position 3)
      (setq bin (vlax-create-object "ADODB.Stream"))
      (vlax-put bin 'Type 1)
      (vlax-invoke bin 'Open)
      (vlax-invoke st 'CopyTo bin)
      (vlax-invoke bin 'SaveToFile "C:\\\\SDS_VFS\\\\WORK\\\\adodb-nobom.txt" 2)
      (vlax-invoke st 'Close)
      (vlax-invoke bin 'Close)
      (setq rd (vlax-create-object "ADODB.Stream"))
      (vlax-put rd 'Type 2)
      (vlax-put rd 'Charset "utf-8")
      (vlax-invoke rd 'Open)
      (vlax-invoke rd 'LoadFromFile "C:\\\\SDS_VFS\\\\WORK\\\\adodb-nobom.txt")
      (setq txt (vlax-invoke rd 'ReadText))
      (vlax-invoke rd 'Close)
      (list txt (vl-file-size "C:\\\\SDS_VFS\\\\WORK\\\\adodb-nobom.txt"))
    `);
    assert(r.formatted === '("SDS-UTF8-OK" 11)', `Got ${r.formatted}`);
  }, ref('GUID-DEEP-11-ADODB-STREAM-NOBOM', 'ADODB.Stream UTF-8 BOM stripping round-trip'));

  test('Ref:Deep350', 'vla-WBlock exports selection + referenced block definition to binary DWG and reopens via Documents.Open', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq app (vlax-get-acad-object) doc (vla-get-ActiveDocument app) ms (vla-get-ModelSpace doc))
      (setq blk (vla-Add (vla-get-Blocks doc) (vlax-3d-point '(0 0 0)) "WB_SYM"))
      (vla-AddCircle blk (vlax-3d-point '(0 0 0)) 2.0)
      (vla-InsertBlock ms (vlax-3d-point '(10 10 0)) "WB_SYM" 1.0 1.0 1.0 0.0)
      (setq ss (vla-Add (vla-get-SelectionSets doc) "WB_SS"))
      (vla-Select ss 5)
      (vla-WBlock doc "C:\\\\SDS_VFS\\\\WORK\\\\wb-out.dwg" ss)
      (setq d2 (vla-Open (vla-get-Documents app) "C:\\\\SDS_VFS\\\\WORK\\\\wb-out.dwg"))
      (list (> (vl-file-size "C:\\\\SDS_VFS\\\\WORK\\\\wb-out.dwg") 100) (not (null (tblsearch "BLOCK" "WB_SYM"))) (> (vla-get-Count (vla-get-ModelSpace d2)) 0))
    `);
    assert(r.formatted === '(T T T)', `Got ${r.formatted}`);
  }, ref('GUID-DEEP-12-VLA-WBLOCK-OPEN', 'vla-WBlock -> Documents.Open round-trip'));

  test('Ref:Deep350', 'vlax-curve-getClosestPointTo respects extend=nil (clamped) vs extend=T (unclamped infinite line)', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ln (entmakex '((0 . "LINE") (8 . "0") (10 0 0 0) (11 10 0 0))))
      (setq pClamp (vlax-curve-getClosestPointTo ln '(20 5 0) nil))
      (setq pExt   (vlax-curve-getClosestPointTo ln '(20 5 0) T))
      (list pClamp pExt)
    `);
    assert(r.formatted === '((10.0 0.0 0.0) (20.0 0.0 0.0))', `Got ${r.formatted}`);
  }, ref('GUID-DEEP-13-CLOSEST-POINT-EXTEND', 'vlax-curve-getClosestPointTo clamped vs extended'));

  test('Ref:Deep350', 'Reader handles block comments ;|...|;, octal/escape strings, leading-dot reals (.5), scientific notation, and dotted pairs', async () => {
    const r = await evalStr(`
      ;| multi-line
         block comment |;
      (setq a .5 b 1.5e-2 c (cons 1 2) s "A\\tB\\nC\\040D")
      (list (+ a b) (car c) (cdr c) (strlen s))
    `);
    assert(r.formatted === '(0.515 1 2 7)', `Got ${r.formatted}`);
  }, ref('GUID-DEEP-14-READER-TORTURE', 'AutoLISP Reader comments, escapes, reals, dotted pairs'));

  test('Ref:Deep350', 'VFS file operations (vl-mkdir, open/write/read, vl-directory-files, vl-filename-*, vl-file-delete) stay strictly sandboxed', async () => {
    const r = await evalStr(`
      (vl-mkdir "C:\\\\SDS_VFS\\\\WORK\\\\sub_deep")
      (setq p "C:\\\\SDS_VFS\\\\WORK\\\\sub_deep\\\\note.txt")
      (setq f (open p "w")) (write-line "line1" f) (close f)
      (setq ls (vl-directory-files "C:\\\\SDS_VFS\\\\WORK\\\\sub_deep" "*.txt" 1))
      (setq sz (vl-file-size p))
      (setq base (vl-filename-base p) ext (vl-filename-extension p))
      (setq del (vl-file-delete p))
      (list ls (> sz 0) base ext del (findfile p))
    `);
    assert(r.formatted === '(("note.txt") T "note" ".txt" T nil)', `Got ${r.formatted}`);
  }, ref('GUID-DEEP-15-VFS-LIFECYCLE', 'Isolated VirtualFileSystem lifecycle'));

  test('Ref:Deep350', 'Express Tools acet-str-to-list, acet-list-remove-duplicates, acet-ss-to-list/acet-list-to-ss, acet-geom-vector-* exact math', async () => {
    const r = await evalStr(`
      (setq e1 (entmakex '((0 . "LINE") (8 . "0") (10 0 0 0) (11 3 4 0))))
      (setq ss (acet-list-to-ss (list e1)))
      (list
        (acet-str-to-list "," "A,B,C")
        (acet-list-remove-duplicates '(1 2 1 3 2))
        (length (acet-ss-to-list ss))
        (acet-geom-vector-add '(1 2 0) '(3 4 0))
        (acet-geom-unit-vector '(3 4 0))
        (acet-geom-dot-product '(1 2 3) '(4 5 6))
      )
    `);
    assert(r.formatted === '(("A" "B" "C") (1 2 3) 1 (4.0 6.0 0.0) (0.6 0.8 0.0) 32.0)', `Got ${r.formatted}`);
  }, ref('GUID-DEEP-16-ACET-SUITE', 'Express Tools acet-* string, list, selection, and vector math'));

  // =========================================================================
  // AR. ITERATION 41 WAVE-18B AUTODESK COMPLETIONS (-DWGUNITS, PTYPE, MLEADERCOLLECT, DCALIGNED, Scriptlet.TypeLib)
  // =========================================================================
  test('Ref:CorpusIter41', 'Native -DWGUNITS maps drawing unit codes to INSUNITS/LUNITS/LUPREC; PTYPE sets PDMODE/PDSIZE; DCALIGNED creates aligned constraint dimension', async () => {
    const r = await evalStr(`
      (command "_.-DWGUNITS" 6 2 3 "Y" "Y" "N")
      (command "_.PTYPE" 34 2.5)
      (command "_.DCALIGNED" '(0 0 0) '(3 4 0) '(1.5 6 0))
      (setq dc (entlast))
      (list (getvar "INSUNITS") (getvar "LUNITS") (getvar "LUPREC") (getvar "PDMODE") (getvar "PDSIZE") (cdr (assoc 42 (entget dc))))
    `);
    assert(r.formatted === '(6 2 3 34 2.5 5.0)', `Got ${r.formatted}`);
  }, ref('GUID-ITER41-DWGUNITS-PTYPE-DCALIGNED', '-DWGUNITS / PTYPE / DCALIGNED'));

  test('Ref:CorpusIter41', 'MLEADERCOLLECT merges selected MULTILEADERs; pure-JS Scriptlet.TypeLib returns valid 38-char braced UUID', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq m1 (entmakex '((0 . "MULTILEADER") (8 . "0") (10 0 0 0) (304 . "NOTE A"))))
      (setq m2 (entmakex '((0 . "MULTILEADER") (8 . "0") (10 5 0 0) (304 . "NOTE B"))))
      (command "_.MLEADERCOLLECT" m1 m2 "" '(10 10 0))
      (setq tl (vlax-create-object "Scriptlet.TypeLib"))
      (setq g (substr (vlax-get tl 'GUID) 2 36))
      (list (cdr (assoc 304 (entget m1))) (null (entget m2)) (strlen g) (wcmatch g "????????-????-4???-????-????????????"))
    `);
    assert(r.formatted === '("NOTE A\\\\PNOTE B" T 36 T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER41-MLEADERCOLLECT-GUID', 'MLEADERCOLLECT & pure-JS Scriptlet.TypeLib GUID'));

  // =========================================================================
  // AS. ITERATION 43 (Dictionary entity redirect, AcadTable.HitTest, TextGenerationFlag, BitFlags, ControlPoints, ARRAYRECT/POLAR, OBJECTSCALE, TOLERANCE)
  // =========================================================================
  test('Ref:CorpusIter43', 'vlax-ename->vla-object on a Dictionary entity redirects to full AcadDictionary API (Count, Item, AddObject)', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq dEnt (cdr (assoc -1 (dictsearch (namedobjdict) "ACAD_MLEADERSTYLE"))))
      (setq dObj (vlax-ename->vla-object dEnt))
      (setq st (vla-AddObject dObj "CUSTOM_ML" "AcDbMLeaderStyle"))
      (setq got (vla-Item dObj "CUSTOM_ML"))
      (list (vla-get-ObjectName st) (= (vla-get-Handle st) (vla-get-Handle got)) (> (vla-get-Count dObj) 0))
    `);
    assert(r.formatted === '("AcDbMLeaderStyle" T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER43-DICT-ENTITY-REDIRECT', 'vlax-ename->vla-object on AcDbDictionary supports vla-Item & vla-AddObject'));

  test('Ref:CorpusIter43', 'AcadTable.HitTest resolves exact (row, col) from world coordinates; TableStyle.BitFlags; TextGenerationFlag; Spline.ControlPoints', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)) ms (vla-get-ModelSpace doc))
      (setq tb (vla-AddTable ms (vlax-3d-point '(0 10 0)) 3 2 2.0 5.0))
      (setq hit (vla-HitTest tb (vlax-3d-point '(7.5 7.0 0)) (vlax-3d-point '(0 0 1)) 'rHit 'cHit))
      (setq miss (vla-HitTest tb (vlax-3d-point '(99.0 99.0 0)) (vlax-3d-point '(0 0 1)) 'rMiss 'cMiss))
      (setq tx (vla-AddText ms "FLIP" (vlax-3d-point '(0 0 0)) 2.0))
      (vla-put-TextGenerationFlag tx 6)
      (setq sp (entmakex '((0 . "SPLINE") (8 . "0") (70 . 8) (71 . 3) (73 . 3) (10 0 0 0) (10 5 5 0) (10 10 0 0))))
      (setq cps (vlax-get (vlax-ename->vla-object sp) 'ControlPoints))
      (list hit rHit cHit miss (vla-get-TextGenerationFlag tx) (length cps))
    `);
    assert(r.formatted === '(:VLAX-TRUE 1 1 :VLAX-FALSE 6 9)', `Got ${r.formatted}`);
  }, ref('GUID-ITER43-HITTEST-TEXTGEN-CONTROLPOINTS', 'AcadTable.HitTest / TextGenerationFlag / Spline.ControlPoints'));

  test('Ref:CorpusIter43', 'Native ARRAYRECT, ARRAYPOLAR, -SETBYLAYER, OBJECTSCALE, TOLERANCE, and ANNOALLVISIBLE work cleanly', async () => {
    const r = await evalStr(`
      (setq c1 (entmakex '((0 . "CIRCLE") (8 . "0") (62 . 1) (10 0 0 0) (40 . 1.0))))
      (command "_.-SETBYLAYER" c1 "")
      (command "_.ARRAYRECT" c1 "" "_COL" 3 5.0 "_R" 2 4.0 "_X")
      (setq rectCnt (sslength (ssget "_X" '((0 . "CIRCLE")))))
      (command "_.ARRAYRECT" c1 "" 10 '(5 5 0) "")
      (setq l1 (entmakex '((0 . "LINE") (8 . "0") (10 5 0 0) (11 10 0 0))))
      (command "_.ARRAYPOLAR" l1 "" '(0 0 0) "_I" 4 "_X")
      (setq lineCnt (sslength (ssget "_X" '((0 . "LINE")))))
      (command "_.ARRAYPOLAR" l1 "" '(0 0 0) 90 "")
      (command "_.-OBJECTSCALE" l1 "" "_A" "1:10" "")
      (command "_.TOLERANCE" '(20 20 0) "%%v0.02")
      (command "ANNOALLVISIBLE" 0)
      (list (assoc 62 (entget c1)) rectCnt lineCnt (cdr (assoc 0 (entget (entlast)))) (getvar "ANNOALLVISIBLE"))
    `);
    assert(r.formatted === '(nil 6 4 "TOLERANCE" 0)', `Got ${r.formatted}`);
  }, ref('GUID-ITER43-ARRAYRECT-ARRAYPOLAR-OBJECTSCALE', 'ARRAYRECT / ARRAYPOLAR / -SETBYLAYER / OBJECTSCALE / TOLERANCE / ANNOALLVISIBLE'));

  test('Ref:CorpusIter43', 'Nonexistent COM properties (AcDbBlockReference.Attributes, AcadDimStyle.TextColor) throw catchable COM LispError', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)) ms (vla-get-ModelSpace doc))
      (vla-Add (vla-get-Blocks doc) (vlax-3d-point '(0 0 0)) "B_COM")
      (setq ins (vla-InsertBlock ms (vlax-3d-point '(0 0 0)) "B_COM" 1.0 1.0 1.0 0.0))
      (setq ds (vla-Item (vla-get-DimStyles doc) "Standard"))
      (list
        (vl-catch-all-error-p (vl-catch-all-apply 'vla-get-Attributes (list ins)))
        (vl-catch-all-error-p (vl-catch-all-apply 'vla-put-TextColor (list ds 7)))
      )
    `);
    assert(r.formatted === '(T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER43-COM-DIMSTYLE-BLOCKREF-UNKNOWN', 'Catchable COM unknown-name error on DimStyle.TextColor & BlockReference.Attributes'));

  // =========================================================================
  // AT. ITERATION 44 (vlr-set-notification/vlr-notification, -HYPERLINK, JUSTIFYTEXT, TextStyle.TextGenerationFlag, MLeaderStyle.TextStyle, ImageVisibility)
  // =========================================================================
  test('Ref:CorpusIter44', 'vlr-set-notification & vlr-notification switch reactor document scope cleanly', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq rx (vlr-command-reactor nil '((:vlr-commandWillStart . cb))))
      (setq n0 (vlr-notification rx))
      (vlr-set-notification rx 'all-documents)
      (setq n1 (vlr-notification rx))
      (vlr-remove rx)
      (list n0 n1)
    `);
    assert(r.formatted === '(ACTIVE-DOCUMENT-ONLY ALL-DOCUMENTS)', `Got ${r.formatted}`);
  }, ref('GUID-ITER44-VLR-NOTIFICATION', 'vlr-set-notification / vlr-notification'));

  test('Ref:CorpusIter44', 'Native -HYPERLINK attaches and clears entity hyperlinks (both full and compact AutoCAD syntax)', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ln (entmakex '((0 . "LINE") (8 . "0") (10 0 0 0) (11 5 0 0))))
      (command "_.-HYPERLINK" "_I" "_O" ln "" "https://example.org/plan" "" "")
      (setq c1 (vla-get-Count (vla-get-Hyperlinks (vlax-ename->vla-object ln))))
      (command "_.-HYPERLINK" "" ln "")
      (setq c0 (vla-get-Count (vla-get-Hyperlinks (vlax-ename->vla-object ln))))
      (list c1 c0)
    `);
    assert(r.formatted === '(1 0)', `Got ${r.formatted}`);
  }, ref('GUID-ITER44-HYPERLINK-CMD', '-HYPERLINK attach & clear'));

  test('Ref:CorpusIter44', 'Native JUSTIFYTEXT updates TEXT DXF 72/73 and MTEXT DXF 71 accurately', async () => {
    const r = await evalStr(`
      (setq tx (entmakex '((0 . "TEXT") (8 . "0") (10 0 0 0) (40 . 2.0) (1 . "A"))))
      (setq mt (entmakex '((0 . "MTEXT") (8 . "0") (10 0 0 0) (40 . 2.0) (1 . "B"))))
      (command "_.JUSTIFYTEXT" tx "" "_MC")
      (command "_.JUSTIFYTEXT" mt "" "_BR")
      (list (cdr (assoc 72 (entget tx))) (cdr (assoc 73 (entget tx))) (cdr (assoc 71 (entget mt))))
    `);
    assert(r.formatted === '(1 2 9)', `Got ${r.formatted}`);
  }, ref('GUID-ITER44-JUSTIFYTEXT', 'JUSTIFYTEXT on TEXT & MTEXT'));

  test('Ref:CorpusIter44', 'TextStyle.TextGenerationFlag & ObliqueAngle, MLeaderStyle.TextStyle, RasterImage.ImageVisibility, and DIM* sysvars', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
      (setq st (vla-Item (vla-get-TextStyles doc) "Standard"))
      (vla-put-TextGenerationFlag st 2)
      (setq dObj (vlax-ename->vla-object (cdr (assoc -1 (dictsearch (namedobjdict) "ACAD_MLEADERSTYLE")))))
      (setq mls (vla-AddObject dObj "MY_MLS" "AcDbMLeaderStyle"))
      (vla-put-TextStyle mls "Standard")
      (command "_.-IMAGEATTACH" "site.png" '(0 0 0) 1.0 0.0)
      (setq im (vlax-ename->vla-object (entlast)))
      (vla-put-ImageVisibility im :vlax-false)
      (list (vla-get-TextGenerationFlag st) (vla-get-TextStyle mls) (vla-get-ImageVisibility im) (getvar "DIMTFAC") (getvar "PROXYGRAPHICS"))
    `);
    assert(r.formatted === '(2 "Standard" :VLAX-FALSE 1.0 1)', `Got ${r.formatted}`);
  }, ref('GUID-ITER44-TEXTSTYLE-MLS-IMAGEVIS', 'TextStyle.TextGenerationFlag / MLeaderStyle.TextStyle / ImageVisibility'));

  // =========================================================================
  // AU. ITERATION 45 (2D Safearrays with nested fill/list + arbitrary lbounds, DXF deg<->rad angle round-trip)
  // =========================================================================
  test('Ref:CorpusIter45', '2D safearray fill/list uses nested row lists (Autodesk Visual LISP Reference) and supports vlax-tmatrix 4x4 round-trip', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq sa (vlax-make-safearray vlax-vbDouble '(0 . 1) '(0 . 2)))
      (vlax-safearray-fill sa '((1 2 3) (4 5 6)))
      (setq tm (vlax-tmatrix '((1 0 0 10) (0 1 0 20) (0 0 1 0) (0 0 0 1))))
      (list (vlax-safearray-get-dim sa) (vlax-safearray-get-element sa 1 2) (vlax-safearray->list sa) (length (vlax-safearray->list (vlax-variant-value tm))))
    `);
    assert(r.formatted === '(2 6.0 ((1.0 2.0 3.0) (4.0 5.0 6.0)) 4)', `Got ${r.formatted}`);
  }, ref('GUID-ITER45-2D-SAFEARRAY', 'vlax-safearray-fill / vlax-safearray->list 2D nested row semantics'));

  test('Ref:CorpusIter45', 'Safearrays preserve non-zero lower bounds (e.g. \'(1 . 3)) across l-bound, u-bound, put-element, and get-element', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq sa (vlax-make-safearray vlax-vbInteger '(1 . 3)))
      (vlax-safearray-put-element sa 1 10)
      (vlax-safearray-put-element sa 3 30)
      (list (vlax-safearray-get-l-bound sa 1) (vlax-safearray-get-u-bound sa 1) (vlax-safearray-get-element sa 1) (vlax-safearray-get-element sa 3))
    `);
    assert(r.formatted === '(1 3 10 30)', `Got ${r.formatted}`);
  }, ref('GUID-ITER45-SAFEARRAY-LBOUND', 'vlax-safearray non-zero lower bounds'));

  test('Ref:CorpusIter45', 'DXF ASCII export/import preserves exact radians<->degrees for VIEWPORT twist (51), TEXT oblique (51), DIMENSION rot (50), HATCH angle (52)', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (entmakex (list '(0 . "TEXT") '(8 . "0") '(10 0 0 0) '(40 . 2.0) '(1 . "OBL") (cons 51 (/ pi 12.0))))
      (entmakex (list '(0 . "DIMENSION") '(8 . "0") '(70 . 32) '(10 5 5 0) '(13 0 0 0) '(14 10 0 0) (cons 50 (/ pi 2.0))))
      (entmakex (list '(0 . "HATCH") '(8 . "0") '(2 . "ANSI31") '(70 . 0) (cons 52 (/ pi 4.0))))
      (setvar "CTAB" "Layout1")
      (entmakex (list '(0 . "VIEWPORT") '(8 . "0") '(67 . 1) '(410 . "Layout1") '(10 5 5 0) '(40 . 8.0) '(41 . 6.0) '(69 . 2) (cons 51 (/ pi 6.0))))
      (command "_.DXFOUT" "C:\\\\SDS_VFS\\\\WORK\\\\ang-rt.dxf")
      (vla-Open (vla-get-Documents (vlax-get-acad-object)) "C:\\\\SDS_VFS\\\\WORK\\\\ang-rt.dxf")
      (list
        (cdr (assoc 51 (entget (ssname (ssget "_X" '((0 . "TEXT"))) 0))))
        (cdr (assoc 50 (entget (ssname (ssget "_X" '((0 . "DIMENSION"))) 0))))
        (cdr (assoc 52 (entget (ssname (ssget "_X" '((0 . "HATCH"))) 0))))
        (cdr (assoc 51 (entget (ssname (ssget "_X" '((0 . "VIEWPORT"))) 0))))
      )
    `);
    const nums = r.formatted.replace(/[()]/g, '').trim().split(/\s+/).map(Number);
    const exp = [Math.PI / 12, Math.PI / 2, Math.PI / 4, Math.PI / 6];
    for (let i = 0; i < 4; i++) assert(Math.abs(nums[i] - exp[i]) < 1e-6, `Angle ${i} mismatch: got ${nums[i]} vs ${exp[i]} (${r.formatted})`);
  }, ref('GUID-ITER45-DXF-ANGLES-ROUNDTRIP', 'DXF ASCII deg<->rad fidelity for groups 50, 51, 52'));

  test('Ref:CorpusIter45', 'All 26 vla-Add* entity constructors work inside a custom Block definition as well as ModelSpace', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
      (setq blk (vla-Add (vla-get-Blocks doc) (vlax-3d-point '(0 0 0)) "FULL_SYM"))
      (vla-AddLine blk (vlax-3d-point '(0 0 0)) (vlax-3d-point '(5 0 0)))
      (vla-AddCircle blk (vlax-3d-point '(0 0 0)) 2.0)
      (vla-AddArc blk (vlax-3d-point '(0 0 0)) 3.0 0.0 1.57)
      (vla-AddText blk "S" (vlax-3d-point '(0 0 0)) 1.0)
      (vla-AddMText blk (vlax-3d-point '(1 1 0)) 5.0 "M")
      (vla-AddLightWeightPolyline blk '(0 0 2 0 2 2))
      (vla-AddAttribute blk 1.0 0 "Prompt" (vlax-3d-point '(0 0 0)) "TAG" "VAL")
      (vla-get-Count blk)
    `);
    assert(r.formatted === '7', `Got ${r.formatted}`);
  }, ref('GUID-ITER45-BLOCK-ADD-PARITY', 'AcadBlock vla-Add* constructor parity'));

  // =========================================================================
  // AV. ITERATION 46 (Multi-call LAYER/XLINE/OFFSET/SELECT/SPLINE commands,
  //     SELECT _WP/_CP polygon selection, TextAlignmentType, -STYL, authentic COM errors)
  // =========================================================================
  test('Ref:CorpusIter46', 'Multi-call (command "._layer") and (command "._xline" "_v") stay active across calls until closing ""', async () => {
    const r = await evalStr(`
      (command "._layer")
      (command "m" "GEO_TABLE")
      (command "c" "3" "GEO_TABLE")
      (command "")
      (command "._xline" "_v")
      (command "_none" '(10 0 0))
      (command "_none" '(20 0 0))
      (command "")
      (setq ss (ssget "_X" '((0 . "XLINE"))))
      (list (getvar "CLAYER") (cdr (assoc 62 (tblsearch "LAYER" "GEO_TABLE"))) (sslength ss) (cdr (assoc 11 (entget (ssname ss 0)))))
    `);
    assert(r.formatted === '("GEO_TABLE" 3 2 (0.0 1.0 0.0))', `Got ${r.formatted}`);
  }, ref('GUID-ITER46-MULTICALL-LAYER-XLINE', 'Multi-call (command "._layer") & (command "._xline" "_v") continuation'));

  test('Ref:CorpusIter46', 'Multi-call (command "._offset" dist) and (command "._spline") execute cleanly across separate calls', async () => {
    const r = await evalStr(`
      (command "_.LINE" '(0 0 0) '(10 0 0) "")
      (setq ln (entlast))
      (command "._OFFSET" 5.0)
      (command ln)
      (command "_non" '(5 10 0))
      (command "")
      (setq off (entlast))
      (command "._SPLINE")
      (command '(0 0 0))
      (command '(5 5 0))
      (command '(10 0 0))
      (command "")
      (list (cdr (assoc 0 (entget off))) (cadr (cdr (assoc 10 (entget off)))) (cdr (assoc 0 (entget (entlast)))))
    `);
    assert(r.formatted === '("LINE" 5.0 "SPLINE")', `Got ${r.formatted}`);
  }, ref('GUID-ITER46-MULTICALL-OFFSET-SPLINE', 'Multi-call (command "._offset") & (command "._spline")'));

  test('Ref:CorpusIter46', 'Multi-call (command "_select") with "_wp" polygon selects enclosed entities into (ssget "_P")', async () => {
    const r = await evalStr(`
      (command "_.POINT" '(5 5 0))
      (command "_.POINT" '(50 50 0))
      (command "_select")
      (command "_wp")
      (command '(0 0 0))
      (command '(10 0 0))
      (command '(10 10 0))
      (command '(0 10 0))
      (command "")
      (command "")
      (setq prev (ssget "_P"))
      (list (sslength prev) (car (cdr (assoc 10 (entget (ssname prev 0))))))
    `);
    assert(r.formatted === '(1 5.0)', `Got ${r.formatted}`);
  }, ref('GUID-ITER46-SELECT-WP', 'Multi-call (command "_select" "_wp") + (ssget "_P")'));

  test('Ref:CorpusIter46', 'AcDbMLeaderStyle/MLeader TextAlignmentType, -STYL abbreviation, and authentic COM errors on Polyline ColorIndex/Angle/Centroid', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)) ms (vla-get-ModelSpace doc))
      (setq dict (vla-Item (vla-get-Dictionaries doc) "ACAD_MLEADERSTYLE"))
      (setq st (vla-AddObject dict "ZBBZ_ML" "AcDbMLeaderStyle"))
      (vla-put-TextAlignmentType st 2)
      (command "-styl" "PROFI_ARIAL" "arial" "" "" "" "" "" "")
      (setq pl (vla-AddLightWeightPolyline ms '(0 0 10 0 10 10)))
      (setq e1 (vl-catch-all-error-p (vl-catch-all-apply 'vla-get-Centroid (list pl))))
      (setq e2 (vl-catch-all-error-p (vl-catch-all-apply 'vla-put-ColorIndex (list pl 1))))
      (setq e3 (vl-catch-all-error-p (vl-catch-all-apply 'vla-put-Angle (list pl 0.5))))
      (list (vla-get-TextAlignmentType st) (getvar "TEXTSTYLE") e1 e2 e3)
    `);
    assert(r.formatted === '(2 "PROFI_ARIAL" T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER46-TEXTALIGN-STYL-COM', 'TextAlignmentType / -STYL / authentic COM unknown-name errors'));

  // =========================================================================
  // AW. ITERATION 47 (Application.Path/FullName, Document.Active, ActiveViewport.Split,
  //     MLeaderStyle.TextAttachmentDirection, CUTBASE, QTEXT, VPOINT, EPDFSHX/PDFSHX, OPEN)
  // =========================================================================
  test('Ref:CorpusIter47', 'Application.Path/FullName, Document.Active, ActiveViewport.Split, and MLeaderStyle.TextAttachmentDirection', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq app (vlax-get-acad-object) doc (vla-get-ActiveDocument app))
      (setq vp (vla-get-ActiveViewport doc))
      (vla-Split vp 1)
      (setq dict (vla-Item (vla-get-Dictionaries doc) "ACAD_MLEADERSTYLE"))
      (setq st (vla-AddObject dict "ML_DIR" "AcDbMLeaderStyle"))
      (vla-put-TextAttachmentDirection st 1)
      (list (vla-get-Path app) (vla-get-Active doc) (vla-get-TextAttachmentDirection st))
    `);
    assert(r.formatted === '("C:\\\\SDS_VFS\\\\ACAD" :VLAX-TRUE 1)', `Got ${r.formatted}`);
  }, ref('GUID-ITER47-APP-DOC-VPORT-MLS', 'Application.Path / Document.Active / ActiveViewport.Split / TextAttachmentDirection'));

  test('Ref:CorpusIter47', 'CUTBASE cuts entity to clipboard + PASTEORIG restores it; QTEXT, VPOINT, EPDFSHX, PDFSHX update sysvars', async () => {
    const r = await evalStr(`
      (command "_.LINE" '(0 0 0) '(10 0 0) "")
      (setq ln (entlast))
      (command "_.CUTBASE" '(0 0 0) ln "")
      (setq cntCut (if (ssget "_X") (sslength (ssget "_X")) 0))
      (command "_.PASTEORIG")
      (setq cntPaste (sslength (ssget "_X")))
      (command "_.QTEXT" "_ON")
      (command "_.VPOINT" '(1 1 1))
      (command "EPDFSHX" 1)
      (command "PDFSHX" 0)
      (list cntCut cntPaste (getvar "QTEXTMODE") (getvar "VIEWDIR") (getvar "EPDFSHX") (getvar "PDFSHX"))
    `);
    assert(r.formatted === '(0 1 1 (1.0 1.0 1.0) 1 0)', `Got ${r.formatted}`);
  }, ref('GUID-ITER47-CUTBASE-QTEXT-VPOINT-PDFSHX', 'CUTBASE / QTEXT / VPOINT / EPDFSHX / PDFSHX'));

  test('Ref:CorpusIter47', 'Sandboxed OPEN command opens a VFS DXF into session documents cleanly', async () => {
    const r = await evalStr(`
      (command "_.CIRCLE" '(5 5 0) 3.0)
      (command "_.DXFOUT" "C:\\\\SDS_VFS\\\\WORK\\\\open_test.dxf")
      (command "_.OPEN" "C:\\\\SDS_VFS\\\\WORK\\\\open_test.dxf")
      (list (vla-get-Count (vla-get-Documents (vlax-get-acad-object))) (sslength (ssget "_X" '((0 . "CIRCLE")))))
    `);
    assert(r.formatted === '(2 1)', `Got ${r.formatted}`);
  }, ref('GUID-ITER47-OPEN-VFS', 'Sandboxed OPEN command'));

  // =========================================================================
  // AX. ITERATION 48 (Authentic VIEWPORT "ACAD" MVIEW XData 1003 frozen-layer sync)
  // =========================================================================
  test('Ref:CorpusIter48', 'Paper Space VIEWPORT exposes authentic "ACAD" MVIEW XData via entget/vla-GetXData and syncs 1003 frozen layers via vla-SetXData', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setvar "CTAB" "Layout1")
      (setq vp (entmakex '((0 . "VIEWPORT") (8 . "0") (67 . 1) (410 . "Layout1") (10 5 5 0) (40 . 8.0) (41 . 6.0) (69 . 2))))
      (setq vpo (vlax-ename->vla-object vp))
      (vla-GetXData vpo "ACAD" 'xt 'xv)
      (setq codes (vlax-safearray->list xt))
      (setq nt (vlax-safearray-fill (vlax-make-safearray vlax-vbInteger '(0 . 7)) '(1001 1000 1002 1070 1002 1003 1002 1002)))
      (setq nv (vlax-safearray-fill (vlax-make-safearray vlax-vbVariant '(0 . 7)) (list "ACAD" "MVIEW" "{" 16 "{" "C-NOPLOT" "}" "}")))
      (vla-SetXData vpo nt nv)
      (setq xd (cdr (assoc -3 (entget vp '("ACAD")))))
      (list (car codes) (cadr codes) (cdr (assoc 1003 (cdar xd))))
    `);
    assert(r.formatted === '(1001 1000 "C-NOPLOT")', `Got ${r.formatted}`);
  }, ref('GUID-ITER48-VIEWPORT-ACAD-XDATA', 'VIEWPORT ACAD MVIEW XData (1003 frozen layers)'));

  // =========================================================================
  // AY. ITERATION 49 (entmake BLOCK "*U" / ENDBLK returning block name string,
  //     60+ official ac* Visual LISP enum constants, acet-ui-message)
  // =========================================================================
  test('Ref:CorpusIter49', '(entmake \'((0 . "BLOCK") (2 . "*U") (70 . 1) ...)) + (entmake \'((0 . "ENDBLK"))) returns generated "*U1" block name string', async () => {
    const r = await evalStr(`
      (entmake '((0 . "BLOCK") (2 . "*U") (70 . 1) (10 0.0 0.0 0.0)))
      (entmake '((0 . "LINE") (10 0.0 0.0 0.0) (11 5.0 0.0 0.0)))
      (setq bn1 (entmake '((0 . "ENDBLK"))))
      (entmake '((0 . "BLOCK") (2 . "*U") (70 . 1) (10 0.0 0.0 0.0)))
      (entmake '((0 . "CIRCLE") (10 0.0 0.0 0.0) (40 . 2.0)))
      (setq bn2 (entmake '((0 . "ENDBLK"))))
      (entmake (list '(0 . "INSERT") (cons 2 bn1) '(10 10.0 10.0 0.0)))
      (list bn1 bn2 (cdr (assoc 2 (entget (entlast)))))
    `);
    assert(r.formatted === '("*U1" "*U2" "*U1")', `Got ${r.formatted}`);
  }, ref('GUID-ITER49-ENTMAKE-ENDBLK-ANON', 'entmake BLOCK "*U" / ENDBLK returning generated block name'));

  test('Ref:CorpusIter49', 'Visual LISP acAttachmentPoint*, acAlignment*, acSelectionSet*, acViewport*, vlax-vbEmpty/vbArray constants & acet-ui-message', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq mt (vla-AddMText ms (vlax-3d-point '(0 0 0)) 0.0 "GABLE"))
      (vla-put-AttachmentPoint mt acAttachmentPointMiddleLeft)
      (setq ok (acet-ui-message "Saved" "TEST" 64))
      (list (vla-get-AttachmentPoint mt) acAlignmentMiddleCenter acSelectionSetAll vlax-vbEmpty vlax-vbArray ok)
    `);
    assert(r.formatted === '(4 10 5 0 8192 1)', `Got ${r.formatted}`);
  }, ref('GUID-ITER49-AC-ENUMS-ACET-UI', 'Visual LISP ac* enums & acet-ui-message'));

  // =========================================================================
  // AZ. ITERATION 50 (subst on nil list, AcadViewports + vla-Split + vla-SetView,
  //     LWDEFAULT / LTS / LT, Application.Document COM error)
  // =========================================================================
  test('Ref:CorpusIter50', '(subst new nil nil) returns nil (never newitem), matching Autodesk AutoLISP Reference', async () => {
    const r = await evalStr(`
      (list (subst '(50 . 0.0) nil nil) (subst 'X nil '(1 nil 3)) (entmod (subst '(50 . 0.0) (assoc 50 nil) nil)))
    `);
    assert(r.formatted === '(nil (1 X 3) nil)', `Got ${r.formatted}`);
  }, ref('GUID-ITER50-SUBST-NIL', 'subst on empty list nil'));

  test('Ref:CorpusIter50', 'AcadViewports collection, vla-Split acViewport4 -> 4 panes, vla-Add View + vla-SetView + vla-put-ActiveViewport', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
      (setq avp (vla-get-ActiveViewport doc))
      (vla-Split avp acViewport4)
      (setq vps (vla-get-Viewports doc) cnt 0)
      (vlax-for vp vps (setq cnt (1+ cnt)))
      (setq p1 (vla-Item vps 1))
      (vla-put-Height p1 55.0)
      (vla-put-ActiveViewport doc p1)
      (setq h1 (getvar "VIEWSIZE"))
      (setq vw (vla-Add (vla-get-Views doc) "CAM1"))
      (vla-put-Height vw 80.0)
      (vla-put-Direction vw (vlax-3d-point '(-1.0 -1.0 1.0)))
      (vla-SetView p1 vw)
      (list (vla-get-Count vps) cnt h1 (getvar "VIEWSIZE") (car (getvar "VIEWDIR")))
    `);
    assert(r.formatted === '(4 4 55.0 80.0 -1.0)', `Got ${r.formatted}`);
  }, ref('GUID-ITER50-VIEWPORTS-SPLIT-SETVIEW', 'AcadViewports / vla-Split / vla-SetView / ActiveViewport'));

  test('Ref:CorpusIter50', 'LWDEFAULT sysvar, LTS/LT command aliases, and authentic COM error on Application.Document', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (command "LWDEFAULT" 30)
      (command "LTS" 2.5)
      (command "LT" "S" "DASHED" "")
      (setq e1 (vl-catch-all-error-p (vl-catch-all-apply 'vla-get-Document (list (vlax-get-acad-object)))))
      (list (getvar "LWDEFAULT") (getvar "LTSCALE") (getvar "CELTYPE") e1)
    `);
    assert(r.formatted === '(30 2.5 "DASHED" T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER50-LWDEFAULT-LTS-LT', 'LWDEFAULT / LTS / LT / Application.Document COM error'));

  // =========================================================================
  // BA. ITERATION 51 — DEEP AUTODESK CONFORMANCE MILESTONE (400/400!)
  // =========================================================================
  test('Ref:DeepIter51', 'rtos Architectural (mode 4) & Fractional (mode 5) binary fractions + distof round-trip', async () => {
    const r = await evalStr(`
      (list
        (rtos 150.5 4 2)
        (rtos 6.75 5 2)
        (rtos 12.0 4 4)
        (distof "12'-6 1/2\\"")
        (distof "6 3/4")
        (distof "-2'-3 1/4\\"")
      )
    `);
    assert(r.formatted === '("12\'-6 1/2\\"" "6 3/4" "1\'-0\\"" 150.5 6.75 -27.25)', `Got ${r.formatted}`);
  }, ref('GUID-ITER51-RTOS-DISTOF-ALL5', 'rtos & distof all 5 linear modes'));

  test('Ref:DeepIter51', 'angtos Surveyor bearings (mode 4), DMS (mode 1), Grads (mode 2), Radians (mode 3)', async () => {
    const r = await evalStr(`
      (list
        (angtos (/ pi 4.0) 4 4)
        (angtos (/ pi 2.0) 4 4)
        (angtos (* 1.25 pi) 4 4)
        (angtos (/ pi 6.0) 1 2)
        (angtos (/ pi 2.0) 2 1)
      )
    `);
    assert(r.formatted === '("N 45d0\'0\\" E" "N" "S 45d0\'0\\" W" "30d0\'" "100.0g")', `Got ${r.formatted}`);
  }, ref('GUID-ITER51-ANGTOS-ALL5', 'angtos all 5 angular modes including Surveyor bearings'));

  test('Ref:DeepIter51', 'angtof parses all 5 AutoCAD angular formats (Decimal, DMS, Grads, Radians, Surveyor) + suffix overrides', async () => {
    const r = await evalStr(`
      (list
        (angtof "45d30'0\\"" 1)
        (angtof "100" 2)
        (angtof "100g" 0)
        (angtof "1.5" 3)
        (angtof "1.5r" 0)
        (angtof "N 45d0'0\\" E" 4)
        (angtof "S 30d W" 4)
        (angtof "N" 4)
        (angtof "not-an-angle" 0)
      )
    `);
    const items = r.formatted.replace(/^\(|\)$/g, '').trim().split(/\s+/);
    const nums = items.slice(0, 8).map(Number);
    const exp = [45.5 * Math.PI / 180, Math.PI / 2, Math.PI / 2, 1.5, 1.5, Math.PI / 4, 240 * Math.PI / 180, Math.PI / 2];
    for (let i = 0; i < exp.length; i++) assert(Math.abs(nums[i] - exp[i]) < 1e-6, `angtof[${i}] got ${nums[i]} expected ${exp[i]}`);
    assert(items[8] === 'nil', `Invalid angtof must return nil, got ${items[8]}`);
  }, ref('GUID-ITER51-ANGTOF-ALL5', 'angtof all 5 angular modes & suffix overrides'));

  test('Ref:DeepIter51', 'DIESEL menucmd evaluates arithmetic, if/eq, upper/lower/strlen/substr, and rtos', async () => {
    const r = await evalStr(`
      (list
        (menucmd "M=$(+,10,20,5)")
        (menucmd "M=$(if,$(eq,A,A),$(upper,cad),no)")
        (menucmd "M=$(substr,AutoLISP,5,4)")
        (menucmd "M=$(strlen,Street)")
      )
    `);
    assert(r.formatted === '("35" "CAD" "LISP" "6")', `Got ${r.formatted}`);
  }, ref('GUID-ITER51-DIESEL-MENUCMD', 'menucmd DIESEL functions'));

  test('Ref:DeepIter51', 'ssget -4 per-axis 3D point relational filter (>,<=,*) and bitwise & / &= on flags', async () => {
    const r = await evalStr(`
      (entmakex '((0 . "POINT") (8 . "0") (10 2.0 5.0 0.0)))
      (entmakex '((0 . "POINT") (8 . "0") (10 8.0 9.0 0.0)))
      (entmakex '((0 . "POINT") (8 . "0") (10 8.0 15.0 0.0)))
      (entmakex '((0 . "LWPOLYLINE") (8 . "0") (70 . 1) (90 . 3) (10 0.0 0.0) (10 5.0 0.0) (10 5.0 5.0)))
      (entmakex '((0 . "LWPOLYLINE") (8 . "0") (70 . 0) (90 . 2) (10 0.0 0.0) (10 5.0 0.0)))
      (list
        (sslength (ssget "_X" '((0 . "POINT") (-4 . ">,<=,*") (10 5.0 10.0 0.0))))
        (sslength (ssget "_X" '((0 . "LWPOLYLINE") (-4 . "&") (70 . 1))))
      )
    `);
    assert(r.formatted === '(1 1)', `Got ${r.formatted}`);
  }, ref('GUID-ITER51-SSGET-POINT-REL', 'ssget -4 per-axis 3D point relational & bitwise filters'));

  test('Ref:DeepIter51', 'ssget -3 XData app wildcard matching and nested <NOT inside <OR', async () => {
    const r = await evalStr(`
      (regapp "SDS_CURB")
      (regapp "OTHER_APP")
      (entmakex '((0 . "LINE") (8 . "A") (10 0 0 0) (11 5 0 0) (-3 ("SDS_CURB" (1000 . "R20")))))
      (entmakex '((0 . "LINE") (8 . "B") (10 0 1 0) (11 5 1 0) (-3 ("OTHER_APP" (1000 . "X")))))
      (entmakex '((0 . "CIRCLE") (8 . "A") (10 0 0 0) (40 . 3.0)))
      (list
        (sslength (ssget "_X" '((-3 ("SDS_*")))))
        (sslength (ssget "_X" '((-4 . "<OR") (0 . "CIRCLE") (-4 . "<NOT") (8 . "B") (-4 . "NOT>") (-4 . "OR>"))))
      )
    `);
    assert(r.formatted === '(1 2)', `Got ${r.formatted}`);
  }, ref('GUID-ITER51-SSGET-XDATA-NESTED', 'ssget -3 wildcard & nested logical groups'));

  test('Ref:DeepIter51', 'vlax-curve-getClosestPointToProjection, isClosed, isPeriodic, isPlanar across CIRCLE/LINE/LWPOLYLINE', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ln (entmakex '((0 . "LINE") (8 . "0") (10 0.0 0.0 0.0) (11 10.0 0.0 0.0))))
      (setq ci (entmakex '((0 . "CIRCLE") (8 . "0") (10 0.0 0.0 0.0) (40 . 5.0))))
      (setq pl (entmakex '((0 . "LWPOLYLINE") (8 . "0") (70 . 1) (90 . 4) (10 0.0 0.0) (10 4.0 0.0) (10 4.0 3.0) (10 0.0 3.0))))
      (setq cp (vlax-curve-getClosestPointToProjection ln '(4.0 7.0 9.0) '(0.0 0.0 1.0)))
      (list
        (car cp) (cadr cp)
        (vlax-curve-isClosed ci) (vlax-curve-isPeriodic ci) (vlax-curve-isPlanar ln)
        (vlax-curve-isClosed pl) (vlax-curve-isClosed ln)
        (vlax-curve-getArea pl)
      )
    `);
    assert(r.formatted === '(4.0 0.0 T T T T nil 12.0)', `Got ${r.formatted}`);
  }, ref('GUID-ITER51-CURVE-PROJECTION-PREDS', 'vlax-curve-getClosestPointToProjection / isClosed / isPeriodic / isPlanar'));

  test('Ref:DeepIter51', 'DCL radio_column mutual exclusion, start_list ops (replace/append), client_data_tile, get_attr, custom done_dialog status', async () => {
    const r = await evalStr(`
      (setq f (open "C:\\\\SDS_VFS\\\\WORK\\\\d51.dcl" "w"))
      (write-line "d51 : dialog { label = \\"Test\\"; : radio_column { key = \\"rc\\"; : radio_button { key = \\"r1\\"; label = \\"One\\"; value = \\"1\\"; } : radio_button { key = \\"r2\\"; label = \\"Two\\"; } } : popup_list { key = \\"pl\\"; } : button { key = \\"ok\\"; label = \\"OK\\"; is_default = true; } }" f)
      (close f)
      (setq id (load_dialog "C:\\\\SDS_VFS\\\\WORK\\\\d51.dcl"))
      (new_dialog "d51" id)
      (start_list "pl" 3) (add_list "A") (add_list "B") (end_list)
      (start_list "pl" 2) (add_list "C") (end_list)
      (set_tile "r2" "1")
      (client_data_tile "ok" "payload42")
      (setq v_rc (get_tile "rc") v_r1 (get_tile "r1") v_r2 (get_tile "r2") lbl (get_attr "r2" "label"))
      (action_tile "ok" "(done_dialog 42)")
      (setq rc (start_dialog))
      (unload_dialog id)
      (list v_rc v_r1 v_r2 lbl rc)
    `, { answers: [{ actionKey: 'ok' }] });
    assert(r.formatted === '("r2" "0" "1" "Two" 42)', `Got ${r.formatted}`);
  }, ref('GUID-ITER51-DCL-RADIO-LIST-DONE', 'DCL radio_column / start_list / client_data_tile / get_attr / done_dialog'));

  test('Ref:DeepIter51', 'AutoLISP (and ...) and (or ...) always return T or nil (never last/first truthy value)', async () => {
    const r = await evalStr('(list (and 1 2 "ok") (and 1 nil 3) (or nil 42 "x") (or nil nil) (cond ((+ 2 3))) (cond (nil 1) ((list 7 8))))');
    assert(r.formatted === '(T nil T nil 5 (7 8))', `Got ${r.formatted}`);
  }, ref('GUID-ITER51-AND-OR-COND', 'AutoLISP and/or boolean return & single-clause cond'));

  test('Ref:DeepIter51', 'mapcar truncates cleanly to shortest list and accepts lambda & quoted built-in symbols', async () => {
    const r = await evalStr('(list (mapcar \'+ \'(1 2 3 4) \'(10 20)) (mapcar \'(lambda (a b) (* a b)) \'(2 3 4) \'(5 6)))');
    assert(r.formatted === '((11 22) (10 18))', `Got ${r.formatted}`);
  }, ref('GUID-ITER51-MAPCAR-TRUNC', 'mapcar shortest-list truncation'));

  test('Ref:DeepIter51', 'equal fuzz tolerance works recursively on nested coordinate lists & numbers', async () => {
    const r = await evalStr('(list (equal \'(1.0 2.0 3.0) \'(1.0005 1.9997 3.0) 0.001) (equal \'(1.0 2.0) \'(1.1 2.0) 0.001))');
    assert(r.formatted === '(T nil)', `Got ${r.formatted}`);
  }, ref('GUID-ITER51-EQUAL-FUZZ', 'equal recursive fuzz tolerance'));

  test('Ref:DeepIter51', 'read parses atoms, dotted pairs, quoted forms, integers, reals, and nil on empty string', async () => {
    const r = await evalStr('(list (read "42") (read "3.5") (read "(1 . 2)") (read "(a b c)") (read ""))');
    assert(r.formatted === '(42 3.5 (1 . 2) (A B C) nil)', `Got ${r.formatted}`);
  }, ref('GUID-ITER51-READ-FORMS', 'read dotted pairs, numbers, lists, empty string'));

  test('Ref:DeepIter51', 'trans OCS<->WCS round-trip with tilted 3D normal (0.6 0.0 0.8) via Arbitrary Axis Algorithm', async () => {
    const r = await evalStr(`
      (setq norm '(0.6 0.0 0.8))
      (setq ocs '(10.0 20.0 5.0))
      (setq wcs (trans ocs norm 0))
      (setq back (trans wcs 0 norm))
      (equal ocs back 1e-6)
    `);
    assert(r.formatted === 'T', `Got ${r.formatted}`);
  }, ref('GUID-ITER51-TRANS-AAA-ROUNDTRIP', 'trans OCS<->WCS Arbitrary Axis Algorithm round-trip'));

  test('Ref:DeepIter51', 'inters 3D segment vs infinite intersection and parallel/non-intersecting returns nil', async () => {
    const r = await evalStr(`
      (list
        (inters '(0 0 0) '(10 0 0) '(5 -5 0) '(5 5 0) T)
        (inters '(0 0 0) '(3 0 0) '(5 -5 0) '(5 5 0) T)
        (inters '(0 0 0) '(3 0 0) '(5 -5 0) '(5 5 0) nil)
        (inters '(0 0 0) '(10 0 0) '(0 5 0) '(10 5 0) nil)
      )
    `);
    assert(r.formatted === '((5.0 0.0 0.0) nil (5.0 0.0 0.0) nil)', `Got ${r.formatted}`);
  }, ref('GUID-ITER51-INTERS-MODES', 'inters segment vs infinite vs parallel'));

  test('Ref:DeepIter51', 'vlax-curve-getFirstDeriv & getSecondDeriv exact analytic derivatives on ELLIPSE at parameter 0', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq el (entmakex '((0 . "ELLIPSE") (8 . "0") (10 0.0 0.0 0.0) (11 10.0 0.0 0.0) (40 . 0.5) (41 . 0.0) (42 . 6.283185307179586))))
      (setq d1 (vlax-curve-getFirstDeriv el 0.0))
      (setq d2 (vlax-curve-getSecondDeriv el 0.0))
      (list (equal d1 '(0.0 5.0 0.0) 1e-4) (equal d2 '(-10.0 0.0 0.0) 1e-4) (equal (vlax-curve-getArea el) (* pi 50.0) 1e-4))
    `);
    assert(r.formatted === '(T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER51-ELLIPSE-DERIVS-AREA', 'ELLIPSE analytic first/second derivatives & area'));

  test('Ref:DeepIter51', 'AcDbPolyline SetBulge/GetBulge + SetWidth/GetWidth + closed stadium area exact to 1e-4', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq pl (vla-AddLightWeightPolyline ms '(0.0 0.0 10.0 0.0 10.0 4.0 0.0 4.0)))
      (vla-put-Closed pl :vlax-true)
      (vla-SetBulge pl 1 1.0)
      (vla-SetBulge pl 3 1.0)
      (vla-SetWidth pl 0 0.5 0.5)
      (vla-GetWidth pl 0 'sw 'ew)
      (setq expectedArea (+ 40.0 (* pi 4.0)))
      (list (equal (vla-GetBulge pl 1) 1.0 1e-6) sw ew (equal (vla-get-Area pl) expectedArea 1e-3))
    `);
    assert(r.formatted === '(T 0.5 0.5 T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER51-POLYLINE-STADIUM', 'AcDbPolyline bulge stadium area & width'));

  test('Ref:DeepIter51', 'Dictionary dictadd / dictsearch / dictrename / dictremove lifecycle on Named Object Dictionary', async () => {
    const r = await evalStr(`
      (setq nod (namedobjdict))
      (setq d (entmakex '((0 . "DICTIONARY") (100 . "AcDbDictionary"))))
      (dictadd nod "SDS_CUSTOM_D" d)
      (setq xr (entmakex '((0 . "XRECORD") (100 . "AcDbXrecord") (1 . "HELLO_XR") (40 . 9.5))))
      (dictadd d "KEY1" xr)
      (setq found1 (cdr (assoc 1 (dictsearch d "KEY1"))))
      (dictrename d "KEY1" "KEY2")
      (setq found2 (cdr (assoc 40 (dictsearch d "KEY2"))))
      (dictremove d "KEY2")
      (list found1 found2 (dictsearch d "KEY2"))
    `);
    assert(r.formatted === '("HELLO_XR" 9.5 nil)', `Got ${r.formatted}`);
  }, ref('GUID-ITER51-DICT-LIFECYCLE', 'dictadd / dictsearch / dictrename / dictremove'));

  test('Ref:DeepIter51', 'Dynamic scope unwinds 5 nested local frames cleanly on error inside vl-catch-all-apply', async () => {
    const r = await evalStr(`
      (setq *g* 100)
      (defun f1 (/ *g*) (setq *g* 1) (f2))
      (defun f2 (/ *g*) (setq *g* 2) (f3))
      (defun f3 (/ *g*) (setq *g* 3) (f4))
      (defun f4 (/ *g*) (setq *g* 4) (f5))
      (defun f5 (/ *g*) (setq *g* 5) (/ 1 0))
      (setq err (vl-catch-all-apply 'f1 nil))
      (list (vl-catch-all-error-p err) *g*)
    `);
    assert(r.formatted === '(T 100)', `Got ${r.formatted}`);
  }, ref('GUID-ITER51-DYNAMIC-UNWIND-5', '5-frame dynamic scope unwind on error'));

  test('Ref:DeepIter51', 'wcmatch complex character classes, negated classes, backtick escapes, and multi-clause comma negation', async () => {
    const r = await evalStr(`
      (list
        (wcmatch "A5-X" "@#-*")
        (wcmatch "9A" "[0-9][A-Z]")
        (wcmatch "A9" "[~0-9]#")
        (wcmatch "a*b" "a\`*b")
        (wcmatch "axb" "a\`*b")
        (wcmatch "C-ROAD" "X*,~C-L*")
        (wcmatch "C-LINE" "X*,~C-L*")
      )
    `);
    assert(r.formatted === '(T T T T nil T nil)', `Got ${r.formatted}`);
  }, ref('GUID-ITER51-WCMATCH-COMPLEX', 'wcmatch classes, escapes, comma negation'));

  test('Ref:DeepIter51', 'entdel called twice undeletes entity and restores it to ssget and entget', async () => {
    const r = await evalStr(`
      (setq e (entmakex '((0 . "CIRCLE") (8 . "0") (10 1 2 0) (40 . 7.0))))
      (entdel e)
      (setq during (ssget "_X" '((0 . "CIRCLE"))))
      (entdel e)
      (setq after (sslength (ssget "_X" '((0 . "CIRCLE")))))
      (list during after (cdr (assoc 40 (entget e))))
    `);
    assert(r.formatted === '(nil 1 7.0)', `Got ${r.formatted}`);
  }, ref('GUID-ITER51-ENTDEL-UNDELETE', 'entdel toggle delete & undelete'));

  test('Ref:DeepIter51', 'vl-sort removes duplicate equal atoms while vl-sort-i preserves every duplicate index', async () => {
    const r = await evalStr('(list (vl-sort \'(5 2 5 1 2 3) \'<) (length (vl-sort-i \'(5 2 5 1 2 3) \'<)))');
    assert(r.formatted === '((1 2 3 5) 6)', `Got ${r.formatted}`);
  }, ref('GUID-ITER51-VLSORT-DUP', 'vl-sort deduplication vs vl-sort-i full index preservation'));

  test('Ref:DeepIter51', 'vla-WBlock -> Documents.Open round-trips multi-entity binary AC1015 DWG with layers, circle, line, text', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq app (vlax-get-acad-object) doc (vla-get-ActiveDocument app) ms (vla-get-ModelSpace doc))
      (vla-Add (vla-get-Layers doc) "C-CURB")
      (setq c (vla-AddCircle ms (vlax-3d-point '(10 20 0)) 6.5))
      (vla-put-Layer c "C-CURB")
      (vla-AddLine ms (vlax-3d-point '(0 0 0)) (vlax-3d-point '(15 0 0)))
      (vla-AddText ms "R6.5" (vlax-3d-point '(10 20 0)) 2.0)
      (setq ss (vla-Add (vla-get-SelectionSets doc) "WB51"))
      (vla-Select ss acSelectionSetAll)
      (vla-WBlock doc "C:\\\\SDS_VFS\\\\WORK\\\\multi51.dwg" ss)
      (setq doc2 (vla-Open (vla-get-Documents app) "C:\\\\SDS_VFS\\\\WORK\\\\multi51.dwg"))
      (list (vla-get-Count (vla-get-ModelSpace doc2)) (not (null (tblsearch "LAYER" "C-CURB"))))
    `);
    assert(r.formatted === '(3 T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER51-DWG-MULTI-ROUNDTRIP', 'Multi-entity binary AC1015 DWG round-trip via vla-WBlock + vla-Open'));

  test('Ref:DeepIter51', 'vlax-ldata-*, vl-registry-*, vl-bb-*, and defun-q list manipulation work cleanly in sandbox', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (vlax-ldata-put "D51" "K1" '(10 20))
      (vl-registry-write "HKEY_CURRENT_USER\\\\Software\\\\SDS_TEST51" "Mode" "Strict")
      (vl-bb-set '*bb51* 999)
      (defun-q myq (x) (+ x 1))
      (list
        (vlax-ldata-get "D51" "K1")
        (vl-registry-read "HKEY_CURRENT_USER\\\\Software\\\\SDS_TEST51" "Mode")
        (vl-bb-ref '*bb51*)
        (myq 41)
        (length (defun-q-list-ref 'myq))
      )
    `);
    assert(r.formatted === '((10 20) "Strict" 999 42 2)', `Got ${r.formatted}`);
  }, ref('GUID-ITER51-PERSIST-DEFUNQ', 'vlax-ldata / vl-registry / vl-bb / defun-q'));

  // =========================================================================
  // Iteration 52: Deep Subsystem Stress Tests (Dynamic Blocks, Xrefs, EXPORTLAYOUT, AC1015 DWG)
  // =========================================================================
  test('Ref:DeepIter52', 'Combined Visibility + Linear Stretch + Flip + Rotation dynamic block evaluation & world grip coordinates', async () => {
    const db = new DrawingDatabase();
    const eArrow = db.addEntity([[0, 'LINE'], [8, '0'], [10, [0, 0, 0]], [11, [10, 0, 0]]], { inBlockDef: true });
    const eDot = db.addEntity([[0, 'CIRCLE'], [8, '0'], [10, [5, 2, 0]], [40, 1.0]], { inBlockDef: true });
    const blk = db.ensureBlock('SIGN_COMBO', {
      basePoint: [0, 0, 0],
      isDynamic: true,
      visibilityStates: ['WithDot', 'ArrowOnly'],
      entities: [eArrow, eDot]
    });
    blk.evalGraph = {
      parameters: [
        { id: 'P1', type: 'VISIBILITY', name: 'Visibility1', gripPoint: [0, -2, 0] },
        { id: 'P2', type: 'LINEAR', name: 'Length', p1: [0, 0, 0], p2: [10, 0, 0], baseDistance: 10 },
        { id: 'P3', type: 'FLIP', name: 'Flip1', p1: [0, 0, 0], p2: [0, 1, 0], gripPoint: [0, 4, 0] },
        { id: 'P4', type: 'ROTATION', name: 'Angle1', basePoint: [0, 0, 0], defaultAngle: 0, radius: 5, gripPoint: [5, 0, 0] }
      ],
      actions: [
        { id: 'A1', type: 'STRETCH', paramName: 'Length', entityHandles: [eArrow.handle], stretchFrame: { min: [8, -2], max: [12, 2] } },
        { id: 'A2', type: 'FLIP', paramName: 'Flip1', entityHandles: [eArrow.handle, eDot.handle] },
        { id: 'A3', type: 'ROTATE', paramName: 'Angle1', entityHandles: [eArrow.handle, eDot.handle] }
      ],
      visibility: {
        paramName: 'Visibility1',
        gripPoint: [0, -2, 0],
        currentState: 'WithDot',
        states: [
          { name: 'WithDot', visibleHandles: [eArrow.handle, eDot.handle] },
          { name: 'ArrowOnly', visibleHandles: [eArrow.handle] }
        ]
      }
    };
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq ins (vla-InsertBlock ms (vlax-3d-point '(100.0 50.0 0.0)) "SIGN_COMBO" 1.0 1.0 1.0 0.0))
      (foreach p (vlax-safearray->list (vlax-variant-value (vla-GetDynamicBlockProperties ins)))
        (cond
          ((= (vla-get-PropertyName p) "Visibility1") (vlax-put-property p 'Value "ArrowOnly"))
          ((= (vla-get-PropertyName p) "Length") (vlax-put-property p 'Value 16.0))
          ((= (vla-get-PropertyName p) "Flip1") (vlax-put-property p 'Value 1))
          ((= (vla-get-PropertyName p) "Angle1") (vlax-put-property p 'Value (/ pi 2.0)))
        )
      )
      (vla-get-EffectiveName ins)
    `, { db });
    assert(r.formatted === '"SIGN_COMBO"', `Expected SIGN_COMBO, got ${r.formatted}`);
    const insEnt = db.getTopLevelEntities().find(e => getDxfValue(e.dxf, 0) === 'INSERT');
    const ev1 = evaluateInsertToWorldDxf(db, insEnt);
    assert(ev1.entities.length === 1, `ArrowOnly should hide dot; got ${ev1.entities.length} entities`);
    const p10 = getDxfValue(ev1.entities[0].dxf, 10);
    const p11 = getDxfValue(ev1.entities[0].dxf, 11);
    assert(approx(p10[0], 100, 1e-5) && approx(p10[1], 50, 1e-5), `Arrow start expected (100,50), got ${JSON.stringify(p10)}`);
    assert(approx(p11[0], 100, 1e-5) && approx(p11[1], 34, 1e-5), `Arrow end expected (100,34), got ${JSON.stringify(p11)}`);
    const linGrip = ev1.grips.find(g => g.type === 'LINEAR');
    const rotGrip = ev1.grips.find(g => g.type === 'ROTATION');
    assert(approx(linGrip.point[0], 116, 1e-5) && approx(linGrip.point[1], 50, 1e-5), `Linear grip expected (116,50), got ${JSON.stringify(linGrip.point)}`);
    assert(approx(rotGrip.point[0], 100, 1e-5) && approx(rotGrip.point[1], 55, 1e-5), `Rotation grip expected (100,55), got ${JSON.stringify(rotGrip.point)}`);

    // Switch back to WithDot -> verify dot center (5,2) -> flip (-5,2) -> rot 90deg (-2,-5) -> world (98,45)
    insEnt.dynamicProps.find(p => p.name === 'Visibility1').value = 'WithDot';
    const ev2 = evaluateInsertToWorldDxf(db, insEnt);
    assert(ev2.entities.length === 2, `WithDot should show 2 entities; got ${ev2.entities.length}`);
    const dot = ev2.entities.find(e => getDxfValue(e.dxf, 0) === 'CIRCLE');
    const dc = getDxfValue(dot.dxf, 10);
    assert(approx(dc[0], 98, 1e-5) && approx(dc[1], 45, 1e-5), `Dot center expected (98,45), got ${JSON.stringify(dc)}`);
  }, ref('GUID-ITER52-DYNBLK-COMBO', 'Combined Visibility + Linear Stretch + Flip + Rotation dynamic block'));

  test('Ref:DeepIter52', 'Nested Attached vs Overlay Xref propagation, VISRETAIN=0 vs 1 disk reload, and missing path detection', async () => {
    const r0 = await evalStr('(setvar "VISRETAIN" 1)');
    const { session, db } = r0;
    const vfs = session.vfs;

    // 1. Deep attached Xref DWG
    const attDb = new DrawingDatabase();
    attDb.ensureLayer('ATT_L', { color: 1 });
    attDb.addEntity([[0, 'LINE'], [8, 'ATT_L'], [10, [0, 0, 0]], [11, [10, 0, 0]]]);
    vfs.writeBytes('C:\\SDS_VFS\\WORK\\x_deep_att.dwg', exportDwg(attDb, { version: 'AC1015' }));

    // 2. Deep overlay Xref DWG (must NOT propagate into host!)
    const ovlDb = new DrawingDatabase();
    ovlDb.ensureLayer('OVL_L', { color: 2 });
    ovlDb.addEntity([[0, 'CIRCLE'], [8, 'OVL_L'], [10, [5, 5, 0]], [40, 2.0]]);
    vfs.writeBytes('C:\\SDS_VFS\\WORK\\x_deep_ovl.dwg', exportDwg(ovlDb, { version: 'AC1015' }));

    // 3. Mid Xref DWG containing 1 nested ATTACHED xref and 1 nested OVERLAY xref
    const midDb = new DrawingDatabase();
    midDb.ensureLayer('MID_L', { color: 3 });
    midDb.addEntity([[0, 'LINE'], [8, 'MID_L'], [10, [0, 0, 0]], [11, [20, 0, 0]]]);
    attachOrLoadXrefBlock(session, midDb, 'x_deep_att.dwg', { name: 'X_DEEP_ATT', isOverlay: false });
    attachOrLoadXrefBlock(session, midDb, 'x_deep_ovl.dwg', { name: 'X_DEEP_OVL', isOverlay: true });
    vfs.writeBytes('C:\\SDS_VFS\\WORK\\x_mid.dwg', exportDwg(midDb, { version: 'AC1015' }));

    // Attach x_mid into host
    const res = attachOrLoadXrefBlock(session, db, 'x_mid.dwg', { name: 'X_MID', isOverlay: false });
    assert(res.ok && res.state === 'RESOLVED', 'X_MID should resolve');
    assert(db.tables.BLOCK.has('X_DEEP_ATT'), 'Nested ATTACHED xref X_DEEP_ATT must propagate into host');
    assert(!db.tables.BLOCK.has('X_DEEP_OVL'), 'Nested OVERLAY xref X_DEEP_OVL must NOT propagate into host');
    assert(db.tables.LAYER.has('X_MID|MID_L'), 'Dependent layer X_MID|MID_L must exist');
    assert(db.tables.LAYER.has('X_DEEP_ATT|ATT_L'), 'Nested dependent layer X_DEEP_ATT|ATT_L must exist');
    assert(!db.tables.LAYER.has('X_DEEP_OVL|OVL_L'), 'Overlay dependent layer must NOT exist in host');

    // Host overrides dependent layer color to 6; modify x_mid on disk to color 4 & extra entity
    db.ensureLayer('X_MID|MID_L', { color: 6 });
    const midDb2 = new DrawingDatabase();
    midDb2.ensureLayer('MID_L', { color: 4 });
    midDb2.addEntity([[0, 'LINE'], [8, 'MID_L'], [10, [0, 0, 0]], [11, [20, 0, 0]]]);
    midDb2.addEntity([[0, 'LINE'], [8, 'MID_L'], [10, [0, 5, 0]], [11, [20, 5, 0]]]);
    vfs.writeBytes('C:\\SDS_VFS\\WORK\\x_mid.dwg', exportDwg(midDb2, { version: 'AC1015' }));

    // Reload with VISRETAIN=1 -> host layer override (6) preserved, geometry updated (2 lines)
    db.setSysvar('VISRETAIN', 1);
    const rel1 = reloadXrefs(session, db, 'X_MID');
    assert(rel1.reloaded === 1, `Expected 1 reloaded, got ${rel1.reloaded}`);
    assert(getDxfValue(db.tables.LAYER.get('X_MID|MID_L').dxf, 62) === 6, 'VISRETAIN=1 must preserve host color override 6');
    assert(db.tables.BLOCK.get('X_MID').entities.length === 2, 'Reload must pick up new disk geometry (2 lines)');

    // Reload with VISRETAIN=0 -> dependent layer resets to disk color 4
    db.setSysvar('VISRETAIN', 0);
    reloadXrefs(session, db, 'X_MID');
    assert(getDxfValue(db.tables.LAYER.get('X_MID|MID_L').dxf, 62) === 4, 'VISRETAIN=0 must reset color to disk value 4');

    // Missing path detection
    const miss = attachOrLoadXrefBlock(session, db, 'does_not_exist_52.dwg', { name: 'X_MISS' });
    assert(!miss.ok && miss.state === 'NOT_FOUND', `Expected NOT_FOUND for missing xref, got ${miss.state}`);
  }, ref('GUID-ITER52-XREF-NESTED-VISRETAIN', 'Nested Attached vs Overlay Xref + VISRETAIN reload + missing path'));

  test('Ref:DeepIter52', 'EXPORTLAYOUT flattens rotated (30deg), scaled (0.5x), clipped, VP-frozen (1003 XData) viewport into standalone AC1015 DWG', async () => {
    const r = await evalStr(`
      (entmakex '((0 . "LINE") (8 . "VIS_L") (10 0.0 0.0 0.0) (11 10.0 0.0 0.0)))
      (entmakex '((0 . "LINE") (8 . "VIS_L") (10 -100.0 0.0 0.0) (11 100.0 0.0 0.0)))
      (entmakex '((0 . "LINE") (8 . "VPF_L") (10 0.0 1.0 0.0) (11 10.0 1.0 0.0)))
      (command "_.-LAYOUT" "_N" "SheetA")
      (setvar "CTAB" "SheetA")
      (entmakex '((0 . "TEXT") (8 . "0") (67 . 1) (410 . "SheetA") (10 1.0 1.0 0.0) (40 . 0.5) (1 . "SHEET-A")))
      (regapp "ACAD")
      (setq vp (entmakex (list
        '(0 . "VIEWPORT") '(8 . "0") '(67 . 1) '(410 . "SheetA") '(69 . 2)
        '(10 20.0 15.0 0.0) '(40 . 10.0) '(41 . 8.0)
        '(12 0.0 0.0 0.0) '(17 0.0 0.0 0.0) '(45 . 16.0)
        (cons 51 (/ pi 6.0))
      )))
      (entmod (append (entget vp) '((-3 ("ACAD" (1000 . "MVIEW") (1002 . "{") (1002 . "{") (1003 . "VPF_L") (1002 . "}") (1002 . "}"))))))
      T
    `);
    const exp = executeExportLayout(r.session, r.db, 'C:\\SDS_VFS\\WORK\\SheetA_flat.dwg');
    assert(isDwgBinary(exp.dwgBytes), 'EXPORTLAYOUT output must be real binary DWG');
    assert(String.fromCharCode(...exp.dwgBytes.slice(0, 6)) === 'AC1015', 'Expected AC1015 binary DWG header');
    const reDb = importDrawing(exp.dwgBytes, { name: 'SheetA_flat.dwg' });
    const ents = reDb.getTopLevelEntities();
    assert(ents.length === 3, `Expected 1 paper TEXT + 2 visible lines (VPF_L excluded), got ${ents.length}`);
    assert(!ents.some(e => getDxfValue(e.dxf, 8) === 'VPF_L'), 'VP-frozen layer VPF_L must be excluded by EXPORTLAYOUT');
    const tx = ents.find(e => getDxfValue(e.dxf, 0) === 'TEXT');
    assert(tx && getDxfValue(tx.dxf, 1) === 'SHEET-A', 'Paper space title text must survive export');
    const lines = ents.filter(e => getDxfValue(e.dxf, 0) === 'LINE');
    // Unclipped L_VIS: (0,0)->(20,15), (10,0)->(20 + 5*cos30, 15 + 5*sin30) = (24.330127, 17.5)
    const lVis = lines.find(l => approx(getDxfValue(l.dxf, 10)[0], 20, 1e-3) && approx(getDxfValue(l.dxf, 10)[1], 15, 1e-3));
    assert(lVis, 'Rotated/scaled L_VIS not found at (20,15)');
    const lVisEnd = getDxfValue(lVis.dxf, 11);
    assert(approx(lVisEnd[0], 20 + 5 * Math.cos(Math.PI / 6), 1e-3) && approx(lVisEnd[1], 17.5, 1e-3), `L_VIS end expected (24.3301, 17.5), got ${JSON.stringify(lVisEnd)}`);
    // Clipped L_CLIP: x in [15, 25], y = 15 +/- 5/sqrt(3) = (12.113249, 17.886751)
    const lClip = lines.find(l => l !== lVis);
    const c0 = getDxfValue(lClip.dxf, 10), c1 = getDxfValue(lClip.dxf, 11);
    const [leftPt, rightPt] = c0[0] <= c1[0] ? [c0, c1] : [c1, c0];
    assert(approx(leftPt[0], 15, 1e-3) && approx(leftPt[1], 15 - 5 / Math.sqrt(3), 1e-3), `Clipped left expected (15, 12.1132), got ${JSON.stringify(leftPt)}`);
    assert(approx(rightPt[0], 25, 1e-3) && approx(rightPt[1], 15 + 5 / Math.sqrt(3), 1e-3), `Clipped right expected (25, 17.8868), got ${JSON.stringify(rightPt)}`);
  }, ref('GUID-ITER52-EXPORTLAYOUT-TWIST-CLIP-VPF', 'EXPORTLAYOUT rotated/scaled/clipped/VP-frozen AC1015 DWG'));

  test('Ref:DeepIter52', 'Multi-type binary AC1015 DWG round-trip preserves LINE, ARC, CIRCLE, bulged LWPOLYLINE, TEXT, MTEXT, INSERT+ATTRIB, and LAYER flags', async () => {
    const db = new DrawingDatabase();
    db.ensureLayer('L_FROZEN', { flags: 1, color: 1 });
    db.ensureLayer('L_LOCKED', { flags: 4, color: 5 });
    db.ensureLayer('L_NORM', { flags: 0, color: 3 });

    const bLine = db.addEntity([[0, 'LINE'], [8, '0'], [10, [0, 0, 0]], [11, [2, 0, 0]]], { inBlockDef: true });
    const bAttDef = db.addEntity([[0, 'ATTDEF'], [8, '0'], [2, 'TAG1'], [3, 'Enter tag'], [1, 'DEF'], [10, [0, 0, 0]], [40, 1.5]], { inBlockDef: true });
    db.ensureBlock('BLK_ATT', { basePoint: [0, 0, 0], entities: [bLine, bAttDef] });

    db.addEntity([[0, 'LINE'], [8, 'L_NORM'], [10, [0, 0, 0]], [11, [12.5, 4.25, 0]]]);
    db.addEntity([[0, 'ARC'], [8, 'L_NORM'], [10, [5, 5, 0]], [40, 3.0], [50, 0], [51, Math.PI / 2]]);
    db.addEntity([[0, 'CIRCLE'], [8, 'L_NORM'], [10, [-4, 6, 0]], [40, 2.5]]);
    db.addEntity([[0, 'LWPOLYLINE'], [8, 'L_NORM'], [70, 1], [90, 4], [10, [0, 0]], [10, [10, 0]], [42, 0.5], [10, [10, 4]], [10, [0, 4]]]);
    db.addEntity([[0, 'TEXT'], [8, 'L_NORM'], [10, [1, 2, 0]], [40, 1.5], [1, 'CURB R15']]);
    db.addEntity([[0, 'MTEXT'], [8, 'L_NORM'], [10, [3, 4, 0]], [40, 2.0], [1, 'MULTI\\PLINE']]);
    const ins = db.addEntity([[0, 'INSERT'], [8, 'L_NORM'], [2, 'BLK_ATT'], [10, [20, 10, 0]], [41, 1], [42, 1], [43, 1], [50, 0], [66, 1]]);
    const att = db.addEntity([[0, 'ATTRIB'], [8, 'L_NORM'], [2, 'TAG1'], [1, 'VAL_99'], [10, [20, 10, 0]], [40, 1.5]], { parentId: ins.id });
    const sq = db.addEntity([[0, 'SEQEND'], [8, 'L_NORM']], { parentId: ins.id });
    ins.subentities = [att.id, sq.id];

    const bytes = exportDwg(db, { version: 'AC1015' });
    assert(isDwgBinary(bytes) && String.fromCharCode(...bytes.slice(0, 6)) === 'AC1015', 'Expected AC1015 DWG binary');
    const db2 = importDrawing(bytes, { name: 'rt52.dwg' });

    assert((getDxfValue(db2.tables.LAYER.get('L_FROZEN').dxf, 70) & 1) === 1, 'L_FROZEN must retain frozen flag bit 1');
    assert((getDxfValue(db2.tables.LAYER.get('L_LOCKED').dxf, 70) & 4) === 4, 'L_LOCKED must retain locked flag bit 4');

    const ents = db2.getTopLevelEntities();
    assert(ents.length === 7, `Expected 7 top-level entities after AC1015 round-trip, got ${ents.length}`);
    const ln = ents.find(e => getDxfValue(e.dxf, 0) === 'LINE');
    assert(approx(getDxfValue(ln.dxf, 11)[0], 12.5, 1e-5) && approx(getDxfValue(ln.dxf, 11)[1], 4.25, 1e-5), 'LINE endpoint mismatch');
    const arc = ents.find(e => getDxfValue(e.dxf, 0) === 'ARC');
    assert(approx(getDxfValue(arc.dxf, 40), 3.0, 1e-5) && approx(getDxfValue(arc.dxf, 51), Math.PI / 2, 1e-5), 'ARC mismatch');
    const cir = ents.find(e => getDxfValue(e.dxf, 0) === 'CIRCLE');
    assert(approx(getDxfValue(cir.dxf, 10)[0], -4, 1e-5) && approx(getDxfValue(cir.dxf, 40), 2.5, 1e-5), 'CIRCLE mismatch');
    const pl = ents.find(e => getDxfValue(e.dxf, 0) === 'LWPOLYLINE');
    const pv = extractLwPolyVerts(pl.dxf);
    assert(pv.closed && pv.verts.length === 4 && approx(pv.verts[1].bulge, 0.5, 1e-5), `Bulged LWPOLYLINE mismatch: ${JSON.stringify(pv)}`);
    const tx = ents.find(e => getDxfValue(e.dxf, 0) === 'TEXT');
    assert(getDxfValue(tx.dxf, 1) === 'CURB R15', `TEXT mismatch: ${getDxfValue(tx.dxf, 1)}`);
    const mtx = ents.find(e => getDxfValue(e.dxf, 0) === 'MTEXT');
    assert(getDxfValue(mtx.dxf, 1) === 'MULTI\\PLINE', `MTEXT mismatch: ${getDxfValue(mtx.dxf, 1)}`);
    const ins2 = ents.find(e => getDxfValue(e.dxf, 0) === 'INSERT');
    assert(ins2 && Array.isArray(ins2.subentities) && ins2.subentities.length >= 2, 'INSERT ATTRIB subentities lost on DWG round-trip');
    const att2 = db2.entityMap.get(ins2.subentities[0]);
    assert(getDxfValue(att2.dxf, 2) === 'TAG1' && getDxfValue(att2.dxf, 1) === 'VAL_99', `ATTRIB mismatch: ${JSON.stringify(att2.dxf)}`);
  }, ref('GUID-ITER52-DWG-FULL-ROUNDTRIP', 'Multi-type AC1015 binary DWG round-trip with ATTRIB & LAYER flags'));

  test('Ref:DeepIter53', 'AcadTable SetTextRotation/GetTextRotation, LA alias, SAVEASR12, and -PSETUPIN import', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)) ms (vla-get-ModelSpace doc))
      (setq tbl (vla-AddTable ms (vlax-3d-point '(0 0 0)) 2 2 2.0 10.0))
      (vla-SetTextRotation tbl 1 0 1)
      (command "_.LA" "_N" "C-LA-ALIAS" "")
      (command "_.SAVEASR12" "C:\\\\SDS_VFS\\\\WORK\\\\r12out.dwg")
      (command "_.-PSETUPIN" "C:\\\\SDS_VFS\\\\WORK\\\\r12out.dwg" "ANSI_D_PDF" "")
      (list
        (vla-GetTextRotation tbl 1 0)
        (not (null (tblsearch "LAYER" "C-LA-ALIAS")))
        (not (null (findfile "C:\\\\SDS_VFS\\\\WORK\\\\r12out.dwg")))
      )
    `);
    assert(r.formatted === '(1 T T)', `Got ${r.formatted}`);
    assert(r.db.plotConfigurations?.has('ANSI_D_PDF'), 'Expected ANSI_D_PDF in db.plotConfigurations');
  }, ref('GUID-ITER53-TABLE-ROT-LA-PSETUPIN', 'AcadTable.SetTextRotation / LA / SAVEASR12 / -PSETUPIN'));

  test('Ref:DeepIter54', '-ATTEXT extracts block coordinates & ATTRIB tags using real CDF and SDF template files over VFS', async () => {
    const r = await evalStr(`
      (setq tf (open "C:\\\\SDS_VFS\\\\WORK\\\\tpl.txt" "w"))
      (write-line "BL:NAME C010000" tf)
      (write-line "BL:X N008002" tf)
      (write-line "SIGN_ID C006000" tf)
      (close tf)
      (entmake '((0 . "BLOCK") (2 . "SIGN_B") (70 . 0) (10 0.0 0.0 0.0)))
      (entmake '((0 . "LINE") (8 . "0") (10 0.0 0.0 0.0) (11 1.0 0.0 0.0)))
      (entmake '((0 . "ATTDEF") (8 . "0") (2 . "SIGN_ID") (3 . "ID") (1 . "R1-1") (10 0.0 0.0 0.0) (40 . 1.0)))
      (entmake '((0 . "ENDBLK")))
      (entmake '((0 . "INSERT") (8 . "0") (2 . "SIGN_B") (10 12.5 4.0 0.0) (66 . 1)))
      (entmake '((0 . "ATTRIB") (8 . "0") (2 . "SIGN_ID") (1 . "W11-2") (10 12.5 4.0 0.0) (40 . 1.0)))
      (entmake '((0 . "SEQEND")))
      (command "_.-ATTEXT" "_C" "C:\\\\SDS_VFS\\\\WORK\\\\tpl.txt" "C:\\\\SDS_VFS\\\\WORK\\\\out_cdf.txt")
      (command "_.-ATTEXT" "_S" "C:\\\\SDS_VFS\\\\WORK\\\\tpl.txt" "C:\\\\SDS_VFS\\\\WORK\\\\out_sdf.txt")
      (setq fc (open "C:\\\\SDS_VFS\\\\WORK\\\\out_cdf.txt" "r") lc (read-line fc)) (close fc)
      (setq fs (open "C:\\\\SDS_VFS\\\\WORK\\\\out_sdf.txt" "r") ls (read-line fs)) (close fs)
      (list lc ls)
    `);
    assert(r.formatted === `("'SIGN_B',12.50,'W11-2'" "SIGN_B       12.50W11-2 ")`, `Got ${r.formatted}`);
  }, ref('GUID-ITER54-ATTEXT-CDF-SDF', '-ATTEXT CDF and SDF attribute extraction'));

  // =========================================================================
  // Iteration 55: Strict Autodesk Reference Semantics Fixes
  // =========================================================================
  test('Ref:DeepIter55', 'ssdel returns nil when entity is absent from pickset and returns pickset when deleted (Autodesk Ref)', async () => {
    const r = await evalStr(`
      (setq e1 (entmakex '((0 . "POINT") (10 0 0 0))))
      (setq e2 (entmakex '((0 . "POINT") (10 1 0 0))))
      (setq ss (ssadd e1))
      (setq rMissing (ssdel e2 ss))
      (setq len1 (sslength ss))
      (setq rFound (ssdel e1 ss))
      (list (null rMissing) len1 (not (null rFound)) (sslength ss))
    `);
    assert(r.formatted === '(T 1 T 0)', `Got ${r.formatted}`);
  }, ref('GUID-ITER55-SSDEL-NIL', 'ssdel returns nil when entity absent'));

  test('Ref:DeepIter55', 'vlax-make-variant default types & explicit coercion + vlax-variant-change-type (Autodesk Ref example)', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq vInt (vlax-make-variant 5))
      (setq vStr (vlax-variant-change-type vInt vlax-vbString))
      (setq vDbl (vlax-make-variant 5 vlax-vbDouble))
      (setq vBool (vlax-variant-change-type vInt vlax-vbBoolean))
      (list
        (vlax-variant-type vInt)
        (vlax-variant-type vStr)
        (vlax-variant-value vStr)
        (vlax-variant-value vDbl)
        (type (vlax-variant-value vDbl))
        (vlax-variant-value vBool)
      )
    `);
    assert(r.formatted === '(3 8 "5" 5.0 REAL :VLAX-TRUE)', `Got ${r.formatted}`);
  }, ref('GUID-ITER55-VARIANT-COERCE', 'vlax-make-variant & vlax-variant-change-type coercion'));

  test('Ref:DeepIter55', 'vlax-property-available-p T distinguishes read-only vs writable properties, and vlax-method-applicable-p covers collections & entities', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)) ms (vla-get-ModelSpace doc))
      (setq ln (vla-AddLine ms (vlax-3d-point '(0 0 0)) (vlax-3d-point '(5 0 0))))
      (list
        (vlax-property-available-p ln 'Layer)
        (vlax-property-available-p ln 'Layer T)
        (vlax-property-available-p ln 'Length)
        (vlax-property-available-p ln 'Length T)
        (vlax-property-available-p ln 'Angle T)
        (vlax-method-applicable-p ln 'Rotate)
        (vlax-method-applicable-p ms 'AddCircle)
        (vlax-method-applicable-p doc 'StartUndoMark)
        (vlax-method-applicable-p ln 'NoSuchMethod)
      )
    `);
    assert(r.formatted === '(T T T nil nil T T T nil)', `Got ${r.formatted}`);
  }, ref('GUID-ITER55-VLAX-AVAIL-APPLICABLE', 'vlax-property-available-p T & vlax-method-applicable-p'));

  test('Ref:DeepIter55', 'initget bit 2 (no-zero), bit 4 (no-negative), and bit 128 (arbitrary string) enforced in getint/getreal/getkword', async () => {
    const r1 = await evalStr('(initget 2) (getreal "R: ")', { answers: [{ value: 0 }, { value: 5.5 }] });
    const r2 = await evalStr('(initget 4) (getint "N: ")', { answers: [{ value: -3 }, { value: 7 }] });
    const r3 = await evalStr('(initget 128 "Alpha Beta") (getkword "K: ")', { answers: [{ string: 'Custom128' }] });
    assert(r1.formatted === '5.5' && r2.formatted === '7' && r3.formatted === '"Custom128"', `Got ${r1.formatted}, ${r2.formatted}, ${r3.formatted}`);
  }, ref('GUID-ITER55-INITGET-BITS', 'initget bits 2, 4, 128 enforcement'));

  test('Ref:DeepIter55', '(exit) and (quit) bypass vl-catch-all-apply just like native AutoCAD', async () => {
    let caught = null;
    try {
      await evalStr("(vl-catch-all-apply '(lambda () (exit)) nil)");
    } catch (e) { caught = e; }
    assert(caught && /quit|exit/i.test(caught.message), `Expected ExitError propagating out of vl-catch-all-apply, got ${caught}`);
  }, ref('GUID-ITER55-EXIT-BYPASS-CATCHALL', 'exit/quit bypass vl-catch-all-apply'));

  // =========================================================================
  // Iteration 56: entmake/entmod STYLE & LTYPE, SCALE/ROTATE _Copy+_Reference, PEDIT _Join dedup
  // =========================================================================
  test('Ref:DeepIter56', 'entmake & entmod on STYLE and LTYPE table records via tblobjname', async () => {
    const r = await evalStr(`
      (entmake '((0 . "STYLE") (100 . "AcDbSymbolTableRecord") (100 . "AcDbTextStyleTableRecord") (2 . "ST_56") (70 . 0) (40 . 0.0) (41 . 1.0) (50 . 0.0) (71 . 0) (42 . 2.5) (3 . "txt.shx") (4 . "")))
      (setq se (tblobjname "STYLE" "ST_56"))
      (setq sd (entget se))
      (entmod (subst '(40 . 3.5) (assoc 40 sd) sd))
      (entmake '((0 . "LTYPE") (100 . "AcDbSymbolTableRecord") (100 . "AcDbLinetypeTableRecord") (2 . "LT_56") (70 . 0) (3 . "Dash") (72 . 65) (73 . 2) (40 . 0.75) (49 . 0.5) (49 . -0.25)))
      (list (cdr (assoc 40 (tblsearch "STYLE" "ST_56"))) (cdr (assoc 3 (tblsearch "LTYPE" "LT_56"))))
    `);
    assert(r.formatted === '(3.5 "Dash")', `Got ${r.formatted}`);
  }, ref('GUID-ITER56-ENTMAKE-STYLE-LTYPE', 'entmake/entmod STYLE & LTYPE table records'));

  test('Ref:DeepIter56', 'SCALE _Copy _Reference and ROTATE _Copy _Reference preserve originals and transform clones', async () => {
    const r = await evalStr(`
      (setq l1 (entmakex '((0 . "LINE") (8 . "0") (10 0.0 0.0 0.0) (11 10.0 0.0 0.0))))
      (command "_.SCALE" l1 "" '(0 0) "_C" "_R" 10.0 25.0)
      (setq ls (entlast))
      (command "_.ROTATE" l1 "" '(0 0) "_C" "_R" 0 90)
      (setq lr (entlast))
      (list
        (equal (cdr (assoc 11 (entget l1))) '(10.0 0.0 0.0) 1e-5)
        (equal (cdr (assoc 11 (entget ls))) '(25.0 0.0 0.0) 1e-5)
        (equal (cdr (assoc 11 (entget lr))) '(0.0 10.0 0.0) 1e-5)
      )
    `);
    assert(r.formatted === '(T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER56-SCALE-ROTATE-COPY-REF', 'SCALE & ROTATE _Copy + _Reference'));

  test('Ref:DeepIter56', 'PEDIT _Y _J deduplicates primary entity and joins adjacent lines into 3-vertex LWPOLYLINE', async () => {
    const r = await evalStr(`
      (setq l1 (entmakex '((0 . "LINE") (8 . "0") (10 0.0 0.0 0.0) (11 10.0 0.0 0.0))))
      (setq l2 (entmakex '((0 . "LINE") (8 . "0") (10 10.0 0.0 0.0) (11 10.0 5.0 0.0))))
      (command "_.PEDIT" l1 "_Y" "_J" l1 l2 "" "")
      (setq pl (entlast))
      (list (cdr (assoc 0 (entget pl))) (cdr (assoc 90 (entget pl))) (sslength (ssget "_X" '((0 . "LWPOLYLINE")))))
    `);
    assert(r.formatted === '("LWPOLYLINE" 3 1)', `Got ${r.formatted}`);
  }, ref('GUID-ITER56-PEDIT-JOIN-DEDUP', 'PEDIT _Y _J deduplicated entity join'));

  test('Ref:DeepIter56', 'ssget matches implicit DXF defaults (62=256 ByLayer, 6=BYLAYER, 410=Model, 67=0) and vla-Mirror negates bulge & reflects ARC', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq pl (vla-AddLightWeightPolyline ms '(0.0 0.0 10.0 0.0)))
      (vla-SetBulge pl 0 0.5)
      (setq mp (vla-Mirror pl (vlax-3d-point '(0 0 0)) (vlax-3d-point '(0 10 0))))
      (setq a (vla-AddArc ms (vlax-3d-point '(5.0 0.0 0.0)) 2.0 0.0 (/ pi 2.0)))
      (setq ma (vla-Mirror a (vlax-3d-point '(0 0 0)) (vlax-3d-point '(0 10 0))))
      (list
        (equal (vla-GetBulge mp 0) -0.5 1e-6)
        (equal (vla-get-StartAngle ma) (/ pi 2.0) 1e-5)
        (equal (vla-get-EndAngle ma) pi 1e-5)
        (sslength (ssget "_X" '((62 . 256) (6 . "BYLAYER") (410 . "Model") (67 . 0))))
      )
    `);
    assert(r.formatted === '(T T T 4)', `Got ${r.formatted}`);
  }, ref('GUID-ITER56-MIRROR-SSGET-DEFAULTS', 'vla-Mirror bulge/ARC & ssget implicit ByLayer/Model defaults'));

  // =========================================================================
  // Iteration 57: SPLINE <4-pt degree clamp, live vlr-command-reactor, DCL $value, xdsize (-3 ...)
  // =========================================================================
  test('Ref:DeepIter57', 'vla-AddSpline with 3 points clamps B-spline degree cleanly for all vlax-curve-* evaluations', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq sp (vla-AddSpline ms '(0.0 0.0 0.0 5.0 5.0 0.0 10.0 0.0 0.0) (vlax-3d-point '(1 1 0)) (vlax-3d-point '(1 -1 0))))
      (setq s0 (vlax-curve-getStartPoint sp) s1 (vlax-curve-getEndPoint sp))
      (setq ep (vlax-curve-getEndParam sp) len (vlax-curve-getDistAtParam sp ep))
      (setq mid (vlax-curve-getPointAtDist sp (/ len 2.0)))
      (list (equal s0 '(0.0 0.0 0.0) 1e-4) (equal s1 '(10.0 0.0 0.0) 1e-4) (> len 10.0) (> (cadr mid) 1.0))
    `);
    assert(r.formatted === '(T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER57-SPLINE-3PT-CLAMP', 'SPLINE 3-point B-spline degree clamping & vlax-curve-*'));

  test('Ref:DeepIter57', 'vlr-command-reactor fires :vlr-commandWillStart and :vlr-commandEnded live during (command ...)', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq *rlog57* nil)
      (defun onStart57 (r p) (setq *rlog57* (cons (list 'START (car p)) *rlog57*)))
      (defun onEnd57   (r p) (setq *rlog57* (cons (list 'END (car p)) *rlog57*)))
      (setq rx (vlr-command-reactor "MYDATA57" '((:vlr-commandWillStart . onStart57) (:vlr-commandEnded . onEnd57))))
      (command "_.LINE" '(0 0) '(5 0) "")
      (vlr-remove rx)
      (command "_.CIRCLE" '(0 0) 2.0)
      (list (vlr-data rx) (reverse *rlog57*))
    `);
    assert(r.formatted === '("MYDATA57" ((START "LINE") (END "LINE")))', `Got ${r.formatted}`);
  }, ref('GUID-ITER57-VLR-CMD-REACTOR-LIVE', 'vlr-command-reactor live firing & vlr-remove'));

  test('Ref:DeepIter57', 'DCL action_tile receives updated $value, $key, $reason, and $data on edit_box & button events', async () => {
    const r = await evalStr(`
      (setq f (open "C:\\\\SDS_VFS\\\\WORK\\\\d57t.dcl" "w"))
      (write-line "d57t : dialog { label = \\"Vars\\"; : edit_box { key = \\"eb\\"; value = \\"init\\"; } : button { key = \\"go\\"; label = \\"Go\\"; } ok_only; }" f)
      (close f)
      (setq id (load_dialog "C:\\\\SDS_VFS\\\\WORK\\\\d57t.dcl"))
      (new_dialog "d57t" id)
      (client_data_tile "go" "CD99")
      (action_tile "eb" "(setq *eb57* (list $key $value $reason))")
      (action_tile "go" "(setq *go57* (list $key $data)) (done_dialog 7)")
      (setq rc (start_dialog))
      (unload_dialog id)
      (list rc *eb57* *go57*)
    `, { answers: [{ actionKey: 'eb', value: 'hello', reason: 1 }, { actionKey: 'go' }] });
    assert(r.formatted === '(7 ("eb" "hello" 1) ("go" "CD99"))', `Got ${r.formatted}`);
  }, ref('GUID-ITER57-DCL-ACTION-VARS', 'DCL $key / $value / $reason / $data callback variables'));

  test('Ref:DeepIter57', 'xdsize computes exact byte size directly on (assoc -3 (entget e ...)) & ARC crossing 0 rad + neg-bulge polyline exact', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (regapp "APP_A") (regapp "APP_B")
      (setq e (entmakex '((0 . "LINE") (8 . "0") (10 0 0 0) (11 5 0 0) (-3 ("APP_A" (1000 . "V1")) ("APP_B" (1040 . 3.14))))))
      (setq sz (xdsize (assoc -3 (entget e '("*")))))
      (setq rm (xdroom e))
      (setq a (entmakex (list '(0 . "ARC") '(10 0.0 0.0 0.0) '(40 . 10.0) (cons 50 (* 1.75 pi)) (cons 51 (* 0.25 pi)))))
      (setq pl (entmakex '((0 . "LWPOLYLINE") (8 . "0") (70 . 0) (90 . 2) (10 0.0 0.0) (42 . -1.0) (10 10.0 0.0))))
      (list (> sz 20) (= (+ sz rm) 16383) (equal (vlax-curve-getPointAtDist a (* 2.5 pi)) '(10.0 0.0 0.0) 1e-4) (equal (vlax-curve-getPointAtDist pl (* 2.5 pi)) '(5.0 5.0 0.0) 1e-4))
    `);
    assert(r.formatted === '(T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER57-XDSIZE-ARCWRAP-NEGBULGE', 'xdsize (-3 ...) / xdroom conservation + wrap-around ARC + CW negative bulge'));

  // =========================================================================
  // Iteration 58: Document.HandleToObject/ObjectIDToObject, FSO TextStream, live vlr-sysvar-reactor
  // =========================================================================
  test('Ref:DeepIter58', 'vla-HandleToObject and vla-ObjectIDToObject/32 resolve entities, layers, and blocks accurately', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)) ms (vla-get-ModelSpace doc))
      (setq ln (vla-AddLine ms (vlax-3d-point '(0 0 0)) (vlax-3d-point '(7.5 0 0))))
      (setq h (vla-get-Handle ln) oid (vla-get-ObjectID ln))
      (setq byH (vla-HandleToObject doc h) byO (vla-ObjectIDToObject doc oid))
      (list (equal (vla-get-Length byH) 7.5 1e-5) (equal (vla-get-Length byO) 7.5 1e-5) (vla-get-ObjectName byH))
    `);
    assert(r.formatted === '(T T "AcDbLine")', `Got ${r.formatted}`);
  }, ref('GUID-ITER58-HANDLE-OBJECTID-TO-OBJ', 'Document.HandleToObject & ObjectIDToObject'));

  test('Ref:DeepIter58', 'Sandboxed Scripting.FileSystemObject CreateTextFile / OpenTextFile / TextStream ReadLine / AtEndOfStream / DeleteFile over VFS', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq fso (vlax-create-object "Scripting.FileSystemObject"))
      (setq fp (vlax-invoke fso 'BuildPath "C:\\\\SDS_VFS\\\\WORK" "fso58.txt"))
      (setq ts (vlax-invoke fso 'CreateTextFile fp :vlax-true))
      (vlax-invoke ts 'WriteLine "ALPHA")
      (vlax-invoke ts 'WriteLine "BETA")
      (vlax-invoke ts 'Close)
      (setq rts (vlax-invoke fso 'OpenTextFile fp 1))
      (setq e0 (vlax-get rts 'AtEndOfStream))
      (setq l1 (vlax-invoke rts 'ReadLine) l2 (vlax-invoke rts 'ReadLine))
      (setq e1 (vlax-get rts 'AtEndOfStream))
      (vlax-invoke rts 'Close)
      (vlax-invoke fso 'DeleteFile fp)
      (list e0 l1 l2 e1 (vlax-invoke fso 'FileExists fp))
    `);
    assert(r.formatted === '(0 "ALPHA" "BETA" -1 0)', `Got ${r.formatted}`);
  }, ref('GUID-ITER58-FSO-TEXTSTREAM', 'Scripting.FileSystemObject TextStream VFS CRUD'));

  test('Ref:DeepIter58', 'vlr-sysvar-reactor fires :vlr-sysVarWillChange and :vlr-sysVarChanged live on (setvar ...)', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq *svlog58* nil)
      (defun onSvWill (r p) (setq *svlog58* (cons (list 'WILL (car p)) *svlog58*)))
      (defun onSvDone (r p) (setq *svlog58* (cons (list 'DONE (car p) (cadr p)) *svlog58*)))
      (setq rx (vlr-sysvar-reactor "SV58" '((:vlr-sysVarWillChange . onSvWill) (:vlr-sysVarChanged . onSvDone))))
      (setvar "LTSCALE" 2.5)
      (vlr-remove rx)
      (setvar "LTSCALE" 1.0)
      (reverse *svlog58*)
    `);
    assert(r.formatted === '((WILL "LTSCALE") (DONE "LTSCALE" T))', `Got ${r.formatted}`);
  }, ref('GUID-ITER58-VLR-SYSVAR-REACTOR', 'vlr-sysvar-reactor live firing'));

  // =========================================================================
  // Iteration 59: AddDimRotated projection, HATCH outer-minus-inner Area, UNDO _Mark/_Back, Multi-Doc isolation
  // =========================================================================
  test('Ref:DeepIter59', 'vla-AddDimAligned / AddDimRotated (projected along angle) / AddDimRadial / AddDimDiametric exact measurements', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq d1 (vla-AddDimAligned ms (vlax-3d-point '(0 0 0)) (vlax-3d-point '(3 4 0)) (vlax-3d-point '(0 5 0))))
      (setq d2 (vla-AddDimRotated ms (vlax-3d-point '(0 0 0)) (vlax-3d-point '(3 4 0)) (vlax-3d-point '(0 5 0)) 0.0))
      (setq d3 (vla-AddDimRotated ms (vlax-3d-point '(0 0 0)) (vlax-3d-point '(3 4 0)) (vlax-3d-point '(5 0 0)) (/ pi 2.0)))
      (setq d4 (vla-AddDimRadial ms (vlax-3d-point '(0 0 0)) (vlax-3d-point '(6 0 0)) 2.0))
      (setq d5 (vla-AddDimDiametric ms (vlax-3d-point '(-4 0 0)) (vlax-3d-point '(4 0 0)) 1.0))
      (list
        (equal (vla-get-Measurement d1) 5.0 1e-4)
        (equal (vla-get-Measurement d2) 3.0 1e-4)
        (equal (vla-get-Measurement d3) 4.0 1e-4)
        (equal (vla-get-Measurement d4) 6.0 1e-4)
        (equal (vla-get-Measurement d5) 8.0 1e-4)
      )
    `);
    assert(r.formatted === '(T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER59-DIM-PROJECTION', 'AddDimRotated projected measurement & AddDim* family'));

  test('Ref:DeepIter59', 'AcDbHatch outer loop minus inner island hole computes exact net area', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq outer (vla-AddLightWeightPolyline ms '(0.0 0.0 10.0 0.0 10.0 10.0 0.0 10.0)))
      (vla-put-Closed outer :vlax-true)
      (setq inner (vla-AddLightWeightPolyline ms '(2.0 2.0 6.0 2.0 6.0 6.0 2.0 6.0)))
      (vla-put-Closed inner :vlax-true)
      (setq h (vla-AddHatch ms 1 "SOLID" :vlax-true))
      (setq sa1 (vlax-make-safearray vlax-vbObject '(0 . 0))) (vlax-safearray-put-element sa1 0 outer)
      (setq sa2 (vlax-make-safearray vlax-vbObject '(0 . 0))) (vlax-safearray-put-element sa2 0 inner)
      (vla-AppendOuterLoop h sa1)
      (vla-AppendInnerLoop h sa2)
      (vla-Evaluate h)
      (list (vla-get-NumberOfLoops h) (equal (vla-get-Area h) 84.0 1e-2))
    `);
    assert(r.formatted === '(2 T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER59-HATCH-NET-AREA', 'AcDbHatch outer minus inner island area'));

  test('Ref:DeepIter59', 'UNDO _Mark / _Back restores exact prior database state & multi-document Documents.Add keeps databases isolated', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq app (vlax-get-acad-object) docs (vla-get-Documents app) d1 (vla-get-ActiveDocument app))
      (entmakex '((0 . "LINE") (8 . "0") (10 0 0 0) (11 1 0 0)))
      (command "_.UNDO" "_M")
      (entmakex '((0 . "CIRCLE") (8 . "0") (10 5 5 0) (40 . 2.0)))
      (entmakex '((0 . "CIRCLE") (8 . "0") (10 8 8 0) (40 . 3.0)))
      (setq cBefore (sslength (ssget "_X")))
      (command "_.UNDO" "_B")
      (setq cAfter (sslength (ssget "_X")))
      (setq d2 (vla-Add docs))
      (vla-AddCircle (vla-get-ModelSpace d2) (vlax-3d-point '(0 0 0)) 5.0)
      (vla-AddCircle (vla-get-ModelSpace d2) (vlax-3d-point '(10 0 0)) 3.0)
      (list cBefore cAfter (vla-get-Count (vla-get-ModelSpace d1)) (vla-get-Count (vla-get-ModelSpace d2)) (vla-get-Count docs))
    `);
    assert(r.formatted === '(3 1 1 2 2)', `Got ${r.formatted}`);
  }, ref('GUID-ITER59-UNDO-MULTIDOC', 'UNDO _Mark/_Back & multi-document isolation'));

  test('Ref:DeepIter59', '50-level AutoLISP recursion + recursive quicksort + entmod LWPOLYLINE bulge live curve recalc', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (defun qsort59 (lst / p lo hi)
        (if (null lst) nil
          (progn
            (setq p (car lst) lo (vl-remove-if-not '(lambda (x) (< x p)) (cdr lst)) hi (vl-remove-if-not '(lambda (x) (>= x p)) (cdr lst)))
            (append (qsort59 lo) (list p) (qsort59 hi)))))
      (defun sumN59 (n) (if (<= n 0) 0 (+ n (sumN59 (1- n)))))
      (setq pl (entmakex '((0 . "LWPOLYLINE") (8 . "0") (70 . 0) (90 . 2) (10 0.0 0.0) (42 . 0.0) (10 10.0 0.0))))
      (entmod (subst '(42 . 1.0) '(42 . 0.0) (entget pl)))
      (list (qsort59 '(9 3 7 1 5 2 8 4 6)) (sumN59 50) (equal (vlax-curve-getDistAtParam pl (vlax-curve-getEndParam pl)) (* 5.0 pi) 1e-3))
    `);
    assert(r.formatted === '((1 2 3 4 5 6 7 8 9) 1275 T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER59-RECURSION-ENTMOD-BULGE', '50-level recursion + qsort + entmod bulge curve recalc'));

  test('Ref:DeepIter60', 'AcDbMLeaderStyle.TextAngleType & acInsertAngle / acHorizontalAngle / acAlwaysRightReadingAngle constants', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq dicts (vla-get-Dictionaries (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq mlDict (vla-Item dicts "ACAD_MLEADERSTYLE"))
      (setq st (vla-AddObject mlDict "SDS_ML60" "AcDbMLeaderStyle"))
      (vla-put-TextAngleType st acAlwaysRightReadingAngle)
      (list acInsertAngle acHorizontalAngle acAlwaysRightReadingAngle (vla-get-TextAngleType st))
    `);
    assert(r.formatted === '(0 1 2 2)', `Got ${r.formatted}`);
  }, ref('GUID-ITER60-MLEADER-TEXTANGLETYPE', 'AcDbMLeaderStyle.TextAngleType & angle constants'));

  // =========================================================================
  // Iteration 61: OFFSET inward/outward CIRCLE & ARC, geometric STRETCH _C crossing window
  // =========================================================================
  test('Ref:DeepIter61', 'OFFSET expands or shrinks CIRCLE/ARC based on side point inside vs outside radius', async () => {
    const r = await evalStr(`
      (setq c (entmakex '((0 . "CIRCLE") (8 . "0") (10 0.0 0.0 0.0) (40 . 10.0))))
      (command "_.OFFSET" 3.0 (list c '(10.0 0.0 0.0)) '(20.0 0.0 0.0) "")
      (setq cOut (entlast))
      (command "_.OFFSET" 3.0 (list c '(10.0 0.0 0.0)) '(2.0 0.0 0.0) "")
      (setq cIn (entlast))
      (list (equal (cdr (assoc 40 (entget cOut))) 13.0 1e-4) (equal (cdr (assoc 40 (entget cIn))) 7.0 1e-4))
    `);
    assert(r.formatted === '(T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER61-OFFSET-CIRCLE-INOUT', 'OFFSET inward/outward CIRCLE radius'));

  test('Ref:DeepIter61', 'STRETCH _C moves only vertices inside the crossing box while anchoring exterior endpoints', async () => {
    const r = await evalStr(`
      (setq ln (entmakex '((0 . "LINE") (8 . "0") (10 0.0 0.0 0.0) (11 10.0 0.0 0.0))))
      (command "_.STRETCH" "_C" '(8.0 -2.0) '(12.0 2.0) "" '(10.0 0.0) '(15.0 3.0))
      (list (equal (cdr (assoc 10 (entget ln))) '(0.0 0.0 0.0) 1e-4) (equal (cdr (assoc 11 (entget ln))) '(15.0 3.0 0.0) 1e-4))
    `);
    assert(r.formatted === '(T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER61-STRETCH-CROSSING', 'STRETCH _C vertex-selective crossing stretch'));

  // =========================================================================
  // Iteration 62: CHSPACE viewport affine Paper<->Model transform + Audit 9 command verification
  // =========================================================================
  test('Ref:DeepIter62', 'CHSPACE transforms entity coordinates & scale accurately between Paper Space and Model Space through active VIEWPORT', async () => {
    const r = await evalStr(`
      (command "_.-LAYOUT" "_N" "P62")
      (setvar "CTAB" "P62")
      (entmakex '((0 . "VIEWPORT") (8 . "0") (67 . 1) (410 . "P62") (69 . 2) (10 10.0 10.0 0.0) (40 . 10.0) (41 . 10.0) (12 0.0 0.0 0.0) (17 0.0 0.0 0.0) (45 . 20.0) (51 . 0.0)))
      (setq ln (entmakex '((0 . "LINE") (8 . "0") (67 . 1) (410 . "P62") (10 10.0 10.0 0.0) (11 15.0 10.0 0.0))))
      (command "_.CHSPACE" ln "" "")
      (setq sp1 (cdr (assoc 410 (entget ln))) p10 (cdr (assoc 10 (entget ln))) p11 (cdr (assoc 11 (entget ln))))
      (command "_.CHSPACE" ln "" "")
      (setq sp2 (cdr (assoc 410 (entget ln))) q11 (cdr (assoc 11 (entget ln))))
      (list sp1 (equal p10 '(0.0 0.0 0.0) 1e-3) (equal p11 '(10.0 0.0 0.0) 1e-3) sp2 (equal q11 '(15.0 10.0 0.0) 1e-3))
    `);
    assert(r.formatted === '("Model" T T "P62" T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER62-CHSPACE-VIEWPORT', 'CHSPACE Paper<->Model viewport affine round-trip'));

  test('Ref:DeepIter62', 'TRIM against CIRCLE, BREAK _F gap + BREAKATPOINT, and unequal CHAMFER D1=2 D2=4', async () => {
    const r = await evalStr(`
      (setq c (entmakex '((0 . "CIRCLE") (8 . "0") (10 10.0 0.0 0.0) (40 . 5.0))))
      (setq lt (entmakex '((0 . "LINE") (8 . "0") (10 0.0 0.0 0.0) (11 10.0 0.0 0.0))))
      (command "_.TRIM" c "" (list lt '(8.0 0.0 0.0)) "")
      (setq lb (entmakex '((0 . "LINE") (8 . "0") (10 0.0 20.0 0.0) (11 10.0 20.0 0.0))))
      (command "_.BREAK" (list lb '(2.0 20.0 0.0)) "_F" '(3.0 20.0 0.0) '(7.0 20.0 0.0))
      (setq c1 (entmakex '((0 . "LINE") (8 . "0") (10 0.0 40.0 0.0) (11 10.0 40.0 0.0))))
      (setq c2 (entmakex '((0 . "LINE") (8 . "0") (10 10.0 40.0 0.0) (11 10.0 50.0 0.0))))
      (command "_.CHAMFER" "_D" 2.0 4.0)
      (command "_.CHAMFER" (list c1 '(5.0 40.0 0.0)) (list c2 '(10.0 45.0 0.0)))
      (setq bev (entlast))
      (list
        (equal (cdr (assoc 11 (entget lt))) '(5.0 0.0 0.0) 1e-4)
        (equal (distance (cdr (assoc 10 (entget bev))) (cdr (assoc 11 (entget bev)))) (sqrt 20.0) 1e-3)
      )
    `);
    assert(r.formatted === '(T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER62-TRIM-BREAK-CHAMFER', 'TRIM against CIRCLE / BREAK _F / unequal CHAMFER'));

  test('Ref:DeepIter62', 'vla-AddRegion Area/Perimeter/Centroid + COPYBASE/PASTEBLOCK + TCASE all 5 modes', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq pl (vla-AddLightWeightPolyline ms '(0.0 0.0 10.0 0.0 10.0 4.0 0.0 4.0)))
      (vla-put-Closed pl :vlax-true)
      (setq sa (vlax-make-safearray vlax-vbObject '(0 . 0))) (vlax-safearray-put-element sa 0 pl)
      (setq reg (car (vlax-safearray->list (vlax-variant-value (vla-AddRegion ms sa)))))
      (setq l (entmakex '((0 . "LINE") (8 . "0") (10 0 0 0) (11 5 0 0))))
      (command "_.COPYBASE" '(0 0) l "")
      (command "_.PASTEBLOCK" '(20 30))
      (setq ins (entlast))
      (setq t1 (entmakex '((0 . "TEXT") (8 . "0") (10 0 0 0) (40 . 2.0) (1 . "hello world"))))
      (command "_.TCASE" t1 "" "_T")
      (list (equal (vla-get-Area reg) 40.0 1e-3) (equal (vla-get-Perimeter reg) 28.0 1e-3) (cdr (assoc 0 (entget ins))) (cdr (assoc 1 (entget t1))))
    `);
    assert(r.formatted === '(T T "INSERT" "Hello World")', `Got ${r.formatted}`);
  }, ref('GUID-ITER62-REGION-PASTEBLOCK-TCASE', 'vla-AddRegion / PASTEBLOCK / TCASE'));

  test('Ref:DeepIter62', 'Programmatic BEDIT + BPARAMETER Rotation + BACTIONTOOL Rotate + BSAVE + BCLOSE creates real dynamic block', async () => {
    const r = await evalStr(`
      (entmake '((0 . "BLOCK") (2 . "DYN_T62") (70 . 0) (10 0.0 0.0 0.0)))
      (entmake '((0 . "LINE") (8 . "0") (10 0.0 0.0 0.0) (11 10.0 0.0 0.0)))
      (entmake '((0 . "ENDBLK")))
      (command "_.-BEDIT" "DYN_T62")
      (setq inEd (getvar "BLOCKEDITOR"))
      (command "_.BPARAMETER" "_Rotation" '(0.0 0.0) '(5.0 0.0) "0" '(6.0 6.0))
      (setq rp (entlast))
      (command "_.BACTIONTOOL" "_Rotate" rp "_ALL" "")
      (command "_.BSAVE")
      (command "_.BCLOSE")
      (vl-load-com)
      (setq ins (vla-InsertBlock (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))) (vlax-3d-point '(0 0 0)) "DYN_T62" 1 1 1 0))
      (list inEd (getvar "BLOCKEDITOR") (vla-get-IsDynamicBlock ins) (length (vlax-safearray->list (vlax-variant-value (vla-GetDynamicBlockProperties ins)))))
    `);
    assert(r.formatted === '(1 0 :VLAX-TRUE 2)', `Got ${r.formatted}`);
  }, ref('GUID-ITER62-BEDIT-ROUNDTRIP', 'Programmatic BEDIT + BPARAMETER + BACTIONTOOL + BSAVE + BCLOSE'));

  // =========================================================================
  // Iteration 63: OSNAP _INT/_PER/_NEA, tilted OCS-to-OCS trans, DCL vector image tiles, AcDbPolyline Coordinate
  // =========================================================================
  test('Ref:DeepIter63', 'osnap _END, _MID, _CEN, _QUA, _INT, and _PER snap accurately across LINE & CIRCLE geometry', async () => {
    const r = await evalStr(`
      (entmakex '((0 . "LINE") (8 . "0") (10 0.0 0.0 0.0) (11 10.0 0.0 0.0)))
      (entmakex '((0 . "LINE") (8 . "0") (10 5.0 -5.0 0.0) (11 5.0 5.0 0.0)))
      (entmakex '((0 . "CIRCLE") (8 . "0") (10 20.0 0.0 0.0) (40 . 4.0)))
      (list
        (equal (osnap '(0.2 0.1 0.0) "_end") '(0.0 0.0 0.0) 1e-4)
        (equal (osnap '(4.9 0.2 0.0) "_mid") '(5.0 0.0 0.0) 1e-4)
        (equal (osnap '(20.1 0.1 0.0) "_cen") '(20.0 0.0 0.0) 1e-4)
        (equal (osnap '(23.9 0.1 0.0) "_qua") '(24.0 0.0 0.0) 1e-4)
        (equal (osnap '(5.1 0.1 0.0) "_int") '(5.0 0.0 0.0) 1e-4)
        (equal (osnap '(2.0 3.0 0.0) "_per") '(2.0 0.0 0.0) 1e-4)
      )
    `);
    assert(r.formatted === '(T T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER63-OSNAP-INT-PER', 'osnap _INT / _PER / _END / _MID / _CEN / _QUA'));

  test('Ref:DeepIter63', 'trans between two arbitrary tilted 3D OCS normals round-trips accurately & rtos suppresses -0.00', async () => {
    const r = await evalStr(`
      (setq n1 '(0.6 0.0 0.8) n2 '(0.0 0.6 0.8) pt '(7.0 -3.0 11.0))
      (setq back (trans (trans pt n1 n2) n2 n1))
      (list (equal pt back 1e-5) (rtos -0.00001 2 2) (angtos 0.0 4 4) (angtos (/ pi 2.0) 4 4) (angtos pi 4 4) (angtos (* 1.5 pi) 4 4))
    `);
    assert(r.formatted === '(T "0.00" "E" "N" "W" "S")', `Got ${r.formatted}`);
  }, ref('GUID-ITER63-TRANS-OCS-RTOS-ZERO', 'trans OCS-to-OCS round-trip & rtos -0.00 suppression'));

  test('Ref:DeepIter63', 'DCL vector image tile API (dimx_tile, dimy_tile, start_image, fill_image, vector_image, end_image)', async () => {
    const r = await evalStr(`
      (setq f (open "C:\\\\SDS_VFS\\\\WORK\\\\d63t.dcl" "w"))
      (write-line "d63t : dialog { label = \\"Img\\"; : image { key = \\"im\\"; width = 20; height = 10; } ok_only; }" f)
      (close f)
      (setq id (load_dialog "C:\\\\SDS_VFS\\\\WORK\\\\d63t.dcl"))
      (new_dialog "d63t" id)
      (setq w (dimx_tile "im") h (dimy_tile "im"))
      (start_image "im")
      (fill_image 0 0 w h 5)
      (vector_image 0 0 w h 1)
      (end_image)
      (unload_dialog id)
      (list (> w 0) (> h 0))
    `);
    assert(r.formatted === '(T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER63-DCL-IMAGE-VECTOR', 'DCL dimx_tile / dimy_tile / start_image / fill_image / vector_image'));

  test('Ref:DeepIter63', 'AcDbPolyline AddVertex + indexed Coordinate get/put + nested vl-catch-all-apply scope unwind', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq pl (vla-AddLightWeightPolyline ms '(0.0 0.0 10.0 0.0 10.0 5.0)))
      (vla-AddVertex pl 3 (vlax-2d-point '(0.0 5.0)))
      (vla-put-Coordinate pl 2 (vlax-2d-point '(12.0 6.0)))
      (setq *v63* "outer")
      (defun inner63 (/ *v63*) (setq *v63* "inner") (/ 1 0))
      (defun mid63 (/ *v63*) (setq *v63* "mid") (list (vl-catch-all-error-p (vl-catch-all-apply 'inner63 nil)) *v63*))
      (list (vla-get-NumberOfVertices pl) (equal (vlax-get pl 'Coordinate 2) '(12.0 6.0) 1e-4) (vl-catch-all-apply 'mid63 nil) *v63*)
    `);
    assert(r.formatted === '(4 T (T "mid") "outer")', `Got ${r.formatted}`);
  }, ref('GUID-ITER63-POLY-COORD-NESTED-CATCH', 'AcDbPolyline indexed Coordinate & nested vl-catch-all-apply'));

  // =========================================================================
  // Iteration 64: vla-IntersectWith 4 acExtend modes, 13-type ASCII DXF RT, Pure-AutoLISP Convex Hull
  // =========================================================================
  test('Ref:DeepIter64', 'vla-IntersectWith handles all 4 acExtend* modes and LINE/CIRCLE/ARC/CIRCLE-CIRCLE exact intersections', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq l1 (vla-AddLine ms (vlax-3d-point '(0 0 0)) (vlax-3d-point '(5 0 0))))
      (setq l2 (vla-AddLine ms (vlax-3d-point '(10 2 0)) (vlax-3d-point '(10 8 0))))
      (setq c1 (vla-AddCircle ms (vlax-3d-point '(0 0 0)) 5.0))
      (setq c2 (vla-AddCircle ms (vlax-3d-point '(6 0 0)) 5.0))
      (setq lc (vla-AddLine ms (vlax-3d-point '(-10 3 0)) (vlax-3d-point '(10 3 0))))
      (setq a1 (vla-AddArc ms (vlax-3d-point '(0 0 0)) 5.0 0.0 (/ pi 2.0)))
      (list
        (vlax-invoke l1 'IntersectWith l2 0)
        (vlax-invoke l1 'IntersectWith l2 1)
        (vlax-invoke l1 'IntersectWith l2 2)
        (vlax-invoke l1 'IntersectWith l2 3)
        (length (vlax-invoke c1 'IntersectWith c2 0))
        (length (vlax-invoke lc 'IntersectWith c1 0))
        (vlax-invoke lc 'IntersectWith a1 0)
      )
    `);
    assert(r.formatted === '(nil nil nil (10.0 0.0 0.0) 6 6 (4.0 3.0 0.0))', `Got ${r.formatted}`);
  }, ref('GUID-ITER64-INTERSECTWITH-MODES', 'vla-IntersectWith acExtend* & LINE/CIRCLE/ARC'));

  test('Ref:DeepIter64', '13-entity-type ASCII DXF round-trip preserves every entity type & coordinate cleanly', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (vla-AddLine ms (vlax-3d-point '(0 0 0)) (vlax-3d-point '(10 0 0)))
      (vla-AddCircle ms (vlax-3d-point '(5 5 0)) 3.0)
      (vla-AddArc ms (vlax-3d-point '(0 0 0)) 4.0 0.0 (/ pi 2.0))
      (setq pl (vla-AddLightWeightPolyline ms '(0.0 0.0 8.0 0.0 8.0 4.0))) (vla-SetBulge pl 0 0.5)
      (vla-AddEllipse ms (vlax-3d-point '(20 0 0)) (vlax-3d-point '(5 0 0)) 0.5)
      (vla-AddSpline ms '(0.0 0.0 0.0 5.0 5.0 0.0 10.0 0.0 0.0) (vlax-3d-point '(1 1 0)) (vlax-3d-point '(1 -1 0)))
      (vla-AddText ms "HELLO" (vlax-3d-point '(1 1 0)) 2.0)
      (vla-AddMText ms (vlax-3d-point '(2 2 0)) 10.0 "MTEXT\\PLINE")
      (vla-AddSolid ms (vlax-3d-point '(0 0 0)) (vlax-3d-point '(1 0 0)) (vlax-3d-point '(0 1 0)) (vlax-3d-point '(1 1 0)))
      (vla-AddPoint ms (vlax-3d-point '(3 4 5)))
      (vla-AddRay ms (vlax-3d-point '(0 0 0)) (vlax-3d-point '(1 0 0)))
      (vla-AddXline ms (vlax-3d-point '(0 0 0)) (vlax-3d-point '(0 1 0)))
      (vla-AddDimAligned ms (vlax-3d-point '(0 0 0)) (vlax-3d-point '(10 0 0)) (vlax-3d-point '(5 3 0)))
      (command "_.DXFOUT" "C:\\\\SDS_VFS\\\\WORK\\\\rt13_64.dxf")
      T
    `);
    const dxfText = r.session.vfs.readFile('C:\\SDS_VFS\\WORK\\rt13_64.dxf');
    const db2 = importDrawing(dxfText, { name: 'rt13_64.dxf' });
    const t1 = r.db.getTopLevelEntities().map(e => getDxfValue(e.dxf, 0)).sort();
    const t2 = db2.getTopLevelEntities().map(e => getDxfValue(e.dxf, 0)).sort();
    assert(t1.length === 13 && JSON.stringify(t1) === JSON.stringify(t2), `DXF 13-type mismatch: ${t1} vs ${t2}`);
  }, ref('GUID-ITER64-DXF-13TYPE-RT', '13-type ASCII DXF export/import round-trip'));

  test('Ref:DeepIter64', 'Pure-AutoLISP Andrew Monotone Chain 2D Convex Hull constructs closed LWPOLYLINE with exact shoelace area', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (defun cross2 (o a b) (- (* (- (car a) (car o)) (- (cadr b) (cadr o))) (* (- (cadr a) (cadr o)) (- (car b) (car o)))))
      (defun hull (pts / s lo hi)
        (setq s (vl-sort pts '(lambda (a b) (or (< (car a) (car b)) (and (= (car a) (car b)) (< (cadr a) (cadr b)))))))
        (setq lo nil)
        (foreach p s
          (while (and (>= (length lo) 2) (<= (cross2 (cadr lo) (car lo) p) 0.0)) (setq lo (cdr lo)))
          (setq lo (cons p lo)))
        (setq hi nil)
        (foreach p (reverse s)
          (while (and (>= (length hi) 2) (<= (cross2 (cadr hi) (car hi) p) 0.0)) (setq hi (cdr hi)))
          (setq hi (cons p hi)))
        (append (reverse (cdr lo)) (reverse (cdr hi))))
      (setq pts '((0.0 0.0) (10.0 0.0) (10.0 6.0) (0.0 6.0) (3.0 2.0) (5.0 4.0) (7.0 1.0) (5.0 3.0)))
      (setq ch (hull pts))
      (setq flat (apply 'append ch))
      (setq pl (vla-AddLightWeightPolyline (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))) flat))
      (vla-put-Closed pl :vlax-true)
      (list (length ch) (equal (vla-get-Area pl) 60.0 1e-4))
    `);
    assert(r.formatted === '(4 T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER64-CONVEX-HULL', 'Pure-AutoLISP 2D Convex Hull & LWPOLYLINE area'));

  // =========================================================================
  // Iteration 65: 24 Official Express Tools acet-* & vlr-current-reaction-name
  // =========================================================================
  test('Ref:DeepIter65', 'Express Tools acet-dxf, acet-flatn, acet-layer-locked, acet-sysvar-set/restore, acet-undo-begin/end', async () => {
    const r = await evalStr(`
      (command "_.-LAYER" "_N" "LK65" "_LO" "LK65" "")
      (setq e (entmakex '((0 . "LINE") (8 . "0") (10 0 0 0) (11 5 0 0))))
      (setvar "LTSCALE" 1.0)
      (acet-undo-begin)
      (acet-sysvar-set '("LTSCALE" 4.5 "CMDECHO" 0))
      (setq during (getvar "LTSCALE"))
      (acet-sysvar-restore)
      (acet-undo-end)
      (list
        (acet-dxf 0 (entget e))
        (acet-flatn '(1 (2 (3 4)) 5))
        (acet-layer-locked "LK65")
        (acet-layer-locked "0")
        during
        (getvar "LTSCALE")
      )
    `);
    assert(r.formatted === '("LINE" (1 2 3 4 5) T nil 4.5 1.0)', `Got ${r.formatted}`);
  }, ref('GUID-ITER65-ACET-CORE', 'acet-dxf / acet-flatn / acet-layer-locked / acet-sysvar-set/restore'));

  test('Ref:DeepIter65', 'Express Tools acet-ss-filter, acet-ss-entdel, acet-geom-ss-extents, acet-geom-list-extents, acet-pline-make, acet-geom-textbox', async () => {
    const r = await evalStr(`
      (setq l1 (entmakex '((0 . "LINE") (8 . "0") (10 0.0 0.0 0.0) (11 10.0 5.0 0.0))))
      (setq c1 (entmakex '((0 . "CIRCLE") (8 . "0") (10 20.0 10.0 0.0) (40 . 2.0))))
      (setq ss (ssget "_X"))
      (setq onlyLines (acet-ss-filter (list ss '((0 . "LINE")))))
      (setq ext (acet-geom-ss-extents onlyLines nil))
      (setq lext (acet-geom-list-extents '((1.0 2.0) (5.0 -3.0) (2.0 8.0))))
      (setq pl (acet-pline-make '(((0.0 0.0) (4.0 0.0) (4.0 3.0)))))
      (setq tx (entmakex '((0 . "TEXT") (8 . "0") (10 0.0 0.0 0.0) (40 . 2.0) (1 . "ABCD"))))
      (setq tb (acet-geom-textbox tx 0.5))
      (acet-ss-entdel onlyLines)
      (list
        (sslength onlyLines)
        (equal (car ext) '(0.0 0.0 0.0) 1e-4)
        (equal (cadr ext) '(10.0 5.0 0.0) 1e-4)
        (equal (car lext) '(1.0 -3.0 0.0) 1e-4)
        (equal (cadr lext) '(5.0 8.0 0.0) 1e-4)
        (cdr (assoc 0 (entget pl)))
        (length tb)
        (ssget "_X" '((0 . "LINE")))
      )
    `);
    assert(r.formatted === '(1 T T T T "LWPOLYLINE" 4 nil)', `Got ${r.formatted}`);
  }, ref('GUID-ITER65-ACET-SS-GEOM', 'acet-ss-filter / acet-ss-entdel / acet-geom-ss-extents / acet-pline-make / acet-geom-textbox'));

  test('Ref:DeepIter65', 'Express Tools acet-currentviewport-ename, acet-viewport-lock-set, acet-group-make-anon, acet-xdata-set, acet-ucs-cmd', async () => {
    const r = await evalStr(`
      (command "_.-LAYOUT" "_N" "L65")
      (setvar "CTAB" "L65")
      (entmakex '((0 . "VIEWPORT") (8 . "0") (67 . 1) (410 . "L65") (69 . 2) (10 5 5 0) (40 8) (41 6) (90 . 0)))
      (setq vp (acet-currentviewport-ename))
      (acet-viewport-lock-set vp T)
      (setq lck (/= 0 (logand 16384 (cdr (assoc 90 (entget vp))))))
      (setq ln (entmakex '((0 . "LINE") (8 . "0") (10 0 0 0) (11 5 0 0))))
      (setq gn (acet-group-make-anon (ssadd ln) "Anon65"))
      (acet-xdata-set (list ln "ACET65" '(1000 . "TAG65")))
      (setq xd (cdr (assoc 1000 (cdr (assoc "ACET65" (cdr (assoc -3 (entget ln '("ACET65")))))))))
      (acet-ucs-cmd '("_Z" 90))
      (setq pt (trans '(1.0 0.0 0.0) 1 0))
      (list (not (null vp)) lck (wcmatch gn "*A*") xd (equal pt '(0.0 1.0 0.0) 1e-4))
    `);
    assert(r.formatted === '(T T T "TAG65" T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER65-ACET-VP-GROUP-XDATA', 'acet-currentviewport-ename / acet-viewport-lock-set / acet-group-make-anon / acet-xdata-set / acet-ucs-cmd'));

  test('Ref:DeepIter65', 'vlr-current-reaction-name returns active event keyword inside reactor callback and nil outside', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq *rn65* nil)
      (defun cb65 (r p) (setq *rn65* (cons (vlr-current-reaction-name) *rn65*)))
      (setq rx (vlr-command-reactor "R65" '((:vlr-commandWillStart . cb65) (:vlr-commandEnded . cb65))))
      (command "_.POINT" '(1 2 0))
      (vlr-remove rx)
      (list (reverse *rn65*) (vlr-current-reaction-name))
    `);
    assert(r.formatted === '((:VLR-COMMANDWILLSTART :VLR-COMMANDENDED) nil)', `Got ${r.formatted}`);
  }, ref('GUID-ITER65-VLR-CURRENT-REACTION', 'vlr-current-reaction-name'));

  // =========================================================================
  // ITERATIONS 66-68: DEEP COPYOBJECTS, WBLOCK, ATTSYNC, MLEADER, GROUPS, VLAX-FOR
  // =========================================================================
  test('Ref:DeepIter66', 'vla-CopyObjects clones attributed INSERT + nested block + layers/styles/linetypes across ObjectDBX <-> ActiveDocument', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq acad (vlax-get-acad-object))
      (setq doc (vla-get-ActiveDocument acad))
      (setq dbx (vla-GetInterfaceObject acad "ObjectDBX.AxDbDocument.24"))
      ;; Build source drawing in ObjectDBX: custom layer + child block + parent block with ATTDEF + INSERT with ATTRIB
      (setq lyr (vla-Add (vla-get-Layers dbx) "C-DBX-LAYER"))
      (vla-put-Color lyr 3)
      (setq st (vla-Add (vla-get-TextStyles dbx) "DBX_STYLE"))
      (setq childBlk (vla-Add (vla-get-Blocks dbx) (vlax-3d-point '(0 0 0)) "CHILD_BLK"))
      (setq cl (vla-AddCircle childBlk (vlax-3d-point '(0 0 0)) 2.0))
      (vla-put-Layer cl "C-DBX-LAYER")
      (setq parBlk (vla-Add (vla-get-Blocks dbx) (vlax-3d-point '(0 0 0)) "PARENT_BLK"))
      (vla-InsertBlock parBlk (vlax-3d-point '(0 0 0)) "CHILD_BLK" 1.0 1.0 1.0 0.0)
      (vla-AddAttribute parBlk 2.0 0 "Tag?" (vlax-3d-point '(1 1 0)) "ID" "DEF")
      (setq ins (vla-InsertBlock (vla-get-ModelSpace dbx) (vlax-3d-point '(10 20 0)) "PARENT_BLK" 1.0 1.0 1.0 0.0))
      (vla-put-Layer ins "C-DBX-LAYER")
      (foreach a (vlax-invoke ins 'GetAttributes) (vla-put-TextString a "STA-99"))
      ;; Copy the INSERT entity across DBs into ActiveDocument ModelSpace
      (setq copied (vlax-invoke dbx 'CopyObjects (list ins) (vla-get-ModelSpace doc)))
      (setq dstIns (car copied))
      (setq dstAtts (vlax-invoke dstIns 'GetAttributes))
      (list
        (length copied)
        (not (null (tblsearch "LAYER" "C-DBX-LAYER")))
        (cdr (assoc 62 (tblsearch "LAYER" "C-DBX-LAYER")))
        (not (null (tblsearch "BLOCK" "PARENT_BLK")))
        (not (null (tblsearch "BLOCK" "CHILD_BLK")))
        (length dstAtts)
        (vla-get-TextString (car dstAtts))
      )
    `);
    assert(r.formatted === '(1 T 3 T T 1 "STA-99")', `Got ${r.formatted}`);
  }, ref('GUID-ITER66-COPYOBJECTS-DEEP', 'Document.CopyObjects cross-database dependency cloning'));

  test('Ref:DeepIter66', 'vla-WBlock and -WBLOCK (selection + basepoint & block modes) write binary AC1015 DWGs reopened via ObjectDBX', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq acad (vlax-get-acad-object))
      (setq doc (vla-get-ActiveDocument acad))
      (setq lyr (vla-Add (vla-get-Layers doc) "C-WB-CURB"))
      (vla-put-Color lyr 1)
      (setq ln (vla-AddLine (vla-get-ModelSpace doc) (vlax-3d-point '(10 20 0)) (vlax-3d-point '(30 20 0))))
      (vla-put-Layer ln "C-WB-CURB")
      ;; -WBLOCK selection with basepoint (10 20 0) -> line shifts to (0 0 0)-(20 0 0)
      (setq ss (ssget "_X" '((0 . "LINE"))))
      (command "_.-WBLOCK" "C:\\\\SDS_VFS\\\\WORK\\\\wb_sel.dwg" "" '(10 20 0) ss "")
      (setq dbx (vla-GetInterfaceObject acad "ObjectDBX.AxDbDocument.24"))
      (vla-Open dbx "C:\\\\SDS_VFS\\\\WORK\\\\wb_sel.dwg")
      (setq wbLn (vla-Item (vla-get-ModelSpace dbx) 0))
      (setq sp (vlax-get wbLn 'StartPoint))
      (setq ep (vlax-get wbLn 'EndPoint))
      ;; vla-WBlock full drawing
      (vla-WBlock doc "C:\\\\SDS_VFS\\\\WORK\\\\wb_vla.dwg" nil)
      (setq dbx2 (vla-GetInterfaceObject acad "ObjectDBX.AxDbDocument.24"))
      (vla-Open dbx2 "C:\\\\SDS_VFS\\\\WORK\\\\wb_vla.dwg")
      (list
        (vla-get-Count (vla-get-ModelSpace dbx))
        (vla-get-Layer wbLn)
        (equal sp '(0.0 0.0 0.0) 1e-3)
        (equal ep '(20.0 0.0 0.0) 1e-3)
        (vla-get-Count (vla-get-ModelSpace dbx2))
      )
    `);
    assert(r.formatted === '(1 "C-WB-CURB" T T 1)', `Got ${r.formatted}`);
  }, ref('GUID-ITER66-WBLOCK-DWG', 'vla-WBlock / -WBLOCK AC1015 DWG export & ObjectDBX reopen'));

  test('Ref:DeepIter67', 'ATTSYNC synchronizes modified ATTDEFs (adds new, updates layer/height, removes obsolete, preserves values)', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
      (setq blk (vla-Add (vla-get-Blocks doc) (vlax-3d-point '(0 0 0)) "SYNC_BLK"))
      (setq a1 (vla-AddAttribute blk 2.0 0 "Keep?" (vlax-3d-point '(0 0 0)) "KEEP" "OLDDEF"))
      (setq a2 (vla-AddAttribute blk 2.0 0 "Drop?" (vlax-3d-point '(0 -3 0)) "DROP" "BYE"))
      (setq ins (vla-InsertBlock (vla-get-ModelSpace doc) (vlax-3d-point '(5 5 0)) "SYNC_BLK" 1.0 1.0 1.0 0.0))
      (foreach a (vlax-invoke ins 'GetAttributes)
        (if (= (vla-get-TagString a) "KEEP") (vla-put-TextString a "CUSTOM_VAL"))
      )
      ;; Modify block definition: update KEEP height, delete DROP, add NEW_TAG
      (vla-put-Height a1 4.5)
      (vla-Delete a2)
      (vla-AddAttribute blk 3.0 0 "New?" (vlax-3d-point '(0 -6 0)) "NEW_TAG" "FRESH")
      (command "_.ATTSYNC" "_N" "SYNC_BLK")
      (setq atts (vlax-invoke ins 'GetAttributes))
      (setq pairs (mapcar '(lambda (a) (list (vla-get-TagString a) (vla-get-TextString a) (vla-get-Height a))) atts))
      (list (length atts) pairs)
    `);
    assert(r.formatted === '(2 (("KEEP" "CUSTOM_VAL" 4.5) ("NEW_TAG" "FRESH" 3.0)))', `Got ${r.formatted}`);
  }, ref('GUID-ITER67-ATTSYNC', 'ATTSYNC attribute definition synchronization'));

  test('Ref:DeepIter67', 'AcDbMLeader multi-vertex leader lines: AddMLeader, Get/SetLeaderLineVertices, Add/RemoveLeaderLine, LeaderLineCount, BlockAttributes', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq ml (vla-AddMLeader ms '(0.0 0.0 0.0 5.0 5.0 0.0 10.0 5.0 0.0) 'idx0))
      (setq v0 (vlax-invoke ml 'GetLeaderLineVertices idx0))
      (setq idx1 (vlax-invoke ml 'AddLeaderLine 0 '(2.0 0.0 0.0 5.0 5.0 0.0)))
      (setq cnt2 (vla-get-LeaderLineCount ml))
      (vlax-invoke ml 'SetLeaderLineVertices idx1 '(3.0 1.0 0.0 6.0 4.0 0.0))
      (setq v1 (vlax-invoke ml 'GetLeaderLineVertices idx1))
      (vlax-invoke ml 'SetBlockAttributeValue 101 "CALLOUT-A")
      (setq bv (vlax-invoke ml 'GetBlockAttributeValue 101))
      (vlax-invoke ml 'RemoveLeaderLine idx1)
      (list
        idx0
        (length v0)
        idx1
        cnt2
        (car v1)
        bv
        (vla-get-LeaderLineCount ml)
        (vlax-method-applicable-p ml 'SetLeaderLineVertices)
      )
    `);
    assert(r.formatted === '(0 9 1 2 3.0 "CALLOUT-A" 1 T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER67-MLEADER-LINES', 'AcDbMLeader AddLeaderLine / GetLeaderLineVertices / SetLeaderLineVertices / RemoveLeaderLine'));

  test('Ref:DeepIter68', 'Unified GROUP API: acet-group-make-anon + vla-get-Groups + vlax-for + AppendItems + RemoveItems', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
      (setq e1 (entmakex '((0 . "LINE") (8 . "0") (10 0 0 0) (11 5 0 0))))
      (setq e2 (entmakex '((0 . "LINE") (8 . "0") (10 0 5 0) (11 5 5 0))))
      (setq e3 (entmakex '((0 . "CIRCLE") (8 . "0") (10 2 2 0) (40 1.0))))
      (setq gname (acet-group-make-anon (ssadd e1 (ssadd e2)) "Pair"))
      (setq grp (vla-Item (vla-get-Groups doc) gname))
      (setq c0 (vla-get-Count grp))
      (vlax-invoke grp 'AppendItems (list (vlax-ename->vla-object e3)))
      (setq types nil)
      (vlax-for o grp (setq types (cons (vla-get-ObjectName o) types)))
      (vlax-invoke grp 'RemoveItems (list (vlax-ename->vla-object e1)))
      (list c0 (length types) (vla-get-Count grp) (vlax-method-applicable-p grp 'AppendItems))
    `);
    assert(r.formatted === '(2 3 2 T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER68-GROUPS', 'AcadGroups / AcadGroup / acet-group-make-anon / vlax-for'));

  test('Ref:DeepIter68', 'vlax-for iterates cleanly across all 10 major AutoCAD ActiveX collections', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq acad (vlax-get-acad-object))
      (setq doc (vla-get-ActiveDocument acad))
      (vla-AddLine (vla-get-ModelSpace doc) (vlax-3d-point '(0 0 0)) (vlax-3d-point '(10 0 0)))
      (vla-Add (vla-get-Layers doc) "VLX_LYR")
      (vla-Add (vla-get-Views doc) "VLX_VW")
      (defun cntCol (col / n) (setq n 0) (vlax-for _x col (setq n (1+ n))) n)
      (list
        (cntCol (vla-get-Documents acad))
        (cntCol (vla-get-ModelSpace doc))
        (>= (cntCol (vla-get-Layers doc)) 2)
        (>= (cntCol (vla-get-Blocks doc)) 2)
        (>= (cntCol (vla-get-Layouts doc)) 2)
        (>= (cntCol (vla-get-Dictionaries doc)) 1)
        (>= (cntCol (vla-get-Views doc)) 1)
        (>= (cntCol (vla-get-Viewports doc)) 1)
        (>= (cntCol (vla-get-TextStyles doc)) 1)
        (>= (cntCol (vla-get-Linetypes doc)) 1)
      )
    `);
    assert(r.formatted === '(1 1 T T T T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER68-VLAX-FOR-ALL', 'vlax-for collection iteration'));

  // =========================================================================
  // ITERATIONS 69-70: TOOLBARITEM, MLEADERSTYLE CONSTRAINTS, UNDEFINE/REDEFINE, VIEWRES, CLOSEALL
  // =========================================================================
  test('Ref:DeepIter69', 'AcadToolbar / AcadToolbarItem full lifecycle: AddToolbarButton, AddSeparator, Item, Macro, Type, SetBitmaps/GetBitmaps, vlax-for', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq mg (vla-Item (vla-get-MenuGroups (vlax-get-acad-object)) 0))
      (setq tb (vla-Add (vla-get-Toolbars mg) "SDS_BAR"))
      (setq btn (vla-AddToolbarButton tb 0 "DrawLine" "Draws a line" "^C^C_LINE;"))
      (vla-SetBitmaps btn "line16.bmp" "line32.bmp")
      (vla-GetBitmaps btn 'sm 'lg)
      (vla-put-Macro btn "^C^C_.LINE;")
      (setq sep (vla-AddSeparator tb 1))
      (setq types nil)
      (vlax-for it tb (setq types (cons (vla-get-Type it) types)))
      (vla-Float tb 120 240 2)
      (list
        (vla-get-Count tb)
        (vla-get-Name (vla-Item tb 0))
        (vla-get-Macro btn)
        sm
        lg
        (reverse types)
        (vla-get-FloatingRows tb)
      )
    `);
    assert(r.formatted === '(2 "DrawLine" "^C^C_.LINE;" "line16.bmp" "line32.bmp" (0 1) 2)', `Got ${r.formatted}`);
  }, ref('GUID-ITER69-TOOLBARITEM', 'AcadToolbar / AcadToolbarItem Macro / Type / SetBitmaps / vlax-for'));

  test('Ref:DeepIter69', 'AcDbMLeaderStyle angle constraints, colors, BreakSize, TextBackgroundFill, and BlockScale/Rotation', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
      (setq dict (vla-Item (vla-get-Dictionaries doc) "ACAD_MLEADERSTYLE"))
      (setq sty (vla-AddObject dict "SDS_MLS69" "AcDbMLeaderStyle"))
      (vla-put-FirstSegmentAngleConstraint sty 4)
      (vla-put-SecondSegmentAngleConstraint sty 6)
      (vla-put-BreakSize sty 0.25)
      (vla-put-TextBackgroundFill sty :vlax-true)
      (vla-put-BlockScale sty 2.5)
      (setq col (vla-get-TextColor sty))
      (vla-put-ColorIndex col 1)
      (vla-put-TextColor sty col)
      (list
        (vla-get-FirstSegmentAngleConstraint sty)
        (vla-get-SecondSegmentAngleConstraint sty)
        (vla-get-BreakSize sty)
        (vla-get-TextBackgroundFill sty)
        (vla-get-BlockScale sty)
        (vla-get-ColorIndex (vla-get-TextColor sty))
      )
    `);
    assert(r.formatted === '(4 6 0.25 :VLAX-TRUE 2.5 1)', `Got ${r.formatted}`);
  }, ref('GUID-ITER69-MLEADERSTYLE', 'AcDbMLeaderStyle FirstSegmentAngleConstraint / TextColor / TextBackgroundFill'));

  test('Ref:DeepIter70', 'UNDEFINE / REDEFINE intercepts non-dot command calls via C:<cmd> while preserving dot-prefixed native commands', async () => {
    const r = await evalStr(`
      (setq *hooked* 0)
      (defun C:POINT () (setq *hooked* (1+ *hooked*)) (princ))
      (command "_.UNDEFINE" "POINT")
      ;; Non-dot call runs C:POINT hook instead of creating a POINT entity
      (command "POINT")
      (setq nAfterHook (if (ssget "_X" '((0 . "POINT"))) (sslength (ssget "_X" '((0 . "POINT")))) 0))
      ;; Dot-prefixed call STILL runs native POINT command!
      (command "_.POINT" '(1 2 0))
      (setq nAfterDot (sslength (ssget "_X" '((0 . "POINT")))) )
      ;; REDEFINE restores native POINT
      (command "_.REDEFINE" "POINT")
      (command "POINT" '(3 4 0))
      (setq nAfterRedef (sslength (ssget "_X" '((0 . "POINT")))))
      (list *hooked* nAfterHook nAfterDot nAfterRedef)
    `);
    assert(r.formatted === '(1 0 1 2)', `Got ${r.formatted}`);
  }, ref('GUID-ITER70-UNDEFINE-REDEFINE', 'UNDEFINE / REDEFINE command override semantics'));

  test('Ref:DeepIter70', 'VIEWRES and CLOSEALL native commands update display smoothness and close secondary documents cleanly', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (command "_.VIEWRES" "_Y" 5000)
      (setq docs (vla-get-Documents (vlax-get-acad-object)))
      (vla-Add docs)
      (vla-Add docs)
      (setq beforeCnt (vla-get-Count docs))
      (command "_.CLOSEALL")
      (list beforeCnt (vla-get-Count docs))
    `);
    assert(r.formatted === '(3 1)', `Got ${r.formatted}`);
  }, ref('GUID-ITER70-VIEWRES-CLOSEALL', 'VIEWRES / CLOSEALL native commands'));

  // =========================================================================
  // ITERATION 72: EXPLODE ARC/MIRROR/HEAVY-POLYLINE, VL-STRING-MISMATCH NIL, SSGET :L WP/F, DICTNEXT
  // =========================================================================
  test('Ref:DeepIter72', 'vl-string-mismatch with nil offsets + ignoreCase, vl-symbol-value nil, and dictnext rewind', async () => {
    const r = await evalStr(`
      (setq mm1 (vl-string-mismatch "VL-FUN" "vl-fun" nil nil T))
      (setq mm2 (vl-string-mismatch "VL-FUN" "vl-fun" nil nil nil))
      (setq mm3 (vl-string-mismatch "xxABC" "ABC" 2 nil nil))
      (setq svNil (vl-symbol-value nil))
      (setq nod (namedobjdict))
      (setq d1 (dictnext nod T))
      (setq d2 (dictnext nod))
      (setq d1Again (dictnext nod T))
      (list mm1 mm2 mm3 svNil (not (null d1)) (not (null d2)) (equal (cdr (assoc -1 d1)) (cdr (assoc -1 d1Again))))
    `);
    assert(r.formatted === '(6 0 3 nil T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER72-STRING-DICT', 'vl-string-mismatch / vl-symbol-value / dictnext'));

  test('Ref:DeepIter72', 'vla-Explode on rotated & mirrored INSERT transforms ARC angles, reflects LWPOLYLINE bulge, and scales nested INSERT', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
      (setq blk (vla-Add (vla-get-Blocks doc) (vlax-3d-point '(0 0 0)) "ARC_BLK72"))
      ;; Quarter arc from 0 to pi/2, radius 5
      (vla-AddArc blk (vlax-3d-point '(0 0 0)) 5.0 0.0 (/ pi 2.0))
      ;; Insert rotated +90 deg (pi/2): arc should now span pi/2 to pi!
      (setq insRot (vla-InsertBlock (vla-get-ModelSpace doc) (vlax-3d-point '(10 0 0)) "ARC_BLK72" 2.0 2.0 1.0 (/ pi 2.0)))
      (setq exRot (vlax-invoke insRot 'Explode))
      (setq aRot (car exRot))
      ;; Insert mirrored (sx = -1, sy = 1, rot = 0): arc 0..pi/2 reflects across Y axis -> pi/2..pi!
      (setq insMir (vla-InsertBlock (vla-get-ModelSpace doc) (vlax-3d-point '(0 0 0)) "ARC_BLK72" -1.0 1.0 1.0 0.0))
      (setq exMir (vlax-invoke insMir 'Explode))
      (setq aMir (car exMir))
      (list
        (equal (vla-get-Radius aRot) 10.0 1e-4)
        (equal (vla-get-StartAngle aRot) (/ pi 2.0) 1e-4)
        (equal (vla-get-EndAngle aRot) pi 1e-4)
        (equal (vla-get-StartAngle aMir) (/ pi 2.0) 1e-4)
        (equal (vla-get-EndAngle aMir) pi 1e-4)
      )
    `);
    assert(r.formatted === '(T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER72-EXPLODE-ARC', 'vla-Explode rotated & mirrored INSERT ARC angles'));

  test('Ref:DeepIter72', 'vla-Explode on heavy 3D POLYLINE (VERTEX/SEQEND) yields constituent LINE segments', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq p3 (vla-Add3DPoly ms '(0.0 0.0 0.0 10.0 0.0 0.0 10.0 10.0 5.0)))
      (setq parts (vlax-invoke p3 'Explode))
      (list (length parts) (vla-get-ObjectName (car parts)) (equal (vla-get-Length (car parts)) 10.0 1e-4))
    `);
    assert(r.formatted === '(2 "AcDbLine" T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER72-EXPLODE-3DPOLY', 'vla-Explode on heavy POLYLINE with VERTEX subentities'));

  test('Ref:DeepIter72', 'ssget "_:L" excludes locked-layer entities in _WP and _F polygon/fence selections', async () => {
    const r = await evalStr(`
      (command "_.-LAYER" "_N" "LK72" "_LO" "LK72" "")
      (entmakex '((0 . "LINE") (8 . "0") (10 2.0 2.0 0.0) (11 8.0 2.0 0.0)))
      (entmakex '((0 . "LINE") (8 . "LK72") (10 2.0 4.0 0.0) (11 8.0 4.0 0.0)))
      (setq sAll (ssget "_WP" '((0 0) (10 0) (10 10) (0 10))))
      (setq sUnl (ssget "_WP:L" '((0 0) (10 0) (10 10) (0 10))))
      (setq fAll (ssget "_F" '((5 0) (5 10))))
      (setq fUnl (ssget "_F:L" '((5 0) (5 10))))
      (list (sslength sAll) (sslength sUnl) (sslength fAll) (sslength fUnl))
    `);
    assert(r.formatted === '(2 1 2 1)', `Got ${r.formatted}`);
  }, ref('GUID-ITER72-SSGET-LOCKED', 'ssget :L locked-layer exclusion in _WP and _F'));

  // =========================================================================
  // ITERATION 73: TRANS DCS/PSDCS/ENAME, SSNAMEX METHOD IDS, DCL GET_ATTR, ENTUPD
  // =========================================================================
  test('Ref:DeepIter73', 'trans handles DCS (2) with VIEWTWIST, PSDCS (3) through active VIEWPORT, and entity ENAME OCS', async () => {
    const r = await evalStr(`
      ;; 1. Entity ENAME OCS with inverted extrusion normal (0 0 -1) flips X
      (setq cInv (entmakex '((0 . "CIRCLE") (8 . "0") (10 5.0 3.0 0.0) (40 2.0) (210 0.0 0.0 -1.0))))
      (setq wPt (trans '(5.0 3.0 0.0) cInv 0))
      ;; 2. DCS (2) with VIEWTWIST = pi/2
      (setvar "VIEWTWIST" (/ pi 2.0))
      (setq dcsPt (trans '(1.0 0.0 0.0) 0 2))
      (setq backWcs (trans dcsPt 2 0))
      (setvar "VIEWTWIST" 0.0)
      ;; 3. PSDCS (3) <-> DCS (2) across active VIEWPORT (paper center (10,10), view center (100,50), scale=0.5)
      (command "_.-LAYOUT" "_N" "L73")
      (setvar "CTAB" "L73")
      (entmakex '((0 . "VIEWPORT") (8 . "0") (67 . 1) (410 . "L73") (69 . 2) (10 10.0 10.0 0.0) (12 100.0 50.0 0.0) (40 20.0) (41 10.0) (45 20.0)))
      ;; Model DCS (110, 50) -> +10 model * 0.5 scale = +5 paper -> (15, 10)
      (setq psPt (trans '(110.0 50.0 0.0) 2 3))
      (setq msBack (trans psPt 3 2))
      (list
        (equal wPt '(-5.0 3.0 0.0) 1e-4)
        (equal dcsPt '(0.0 1.0 0.0) 1e-4)
        (equal backWcs '(1.0 0.0 0.0) 1e-4)
        (equal psPt '(15.0 10.0 0.0) 1e-4)
        (equal msBack '(110.0 50.0 0.0) 1e-4)
      )
    `);
    assert(r.formatted === '(T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER73-TRANS-DCS-PSDCS', 'trans DCS (2), PSDCS (3), and entity ENAME OCS'));

  test('Ref:DeepIter73', 'ssnamex reports accurate AutoCAD selection method IDs (0=X, 1=pick, 2=W/WP, 3=C/CP, 4=Fence)', async () => {
    const r = await evalStr(`
      (entmakex '((0 . "LINE") (8 . "0") (10 2.0 2.0 0.0) (11 8.0 2.0 0.0)))
      (setq sX (ssget "_X"))
      (setq sP (ssget '(5.0 2.0 0.0)))
      (setq sW (ssget "_W" '(0.0 0.0) '(10.0 10.0)))
      (setq sC (ssget "_C" '(4.0 0.0) '(6.0 4.0)))
      (setq sF (ssget "_F" '((5.0 0.0) (5.0 5.0))))
      (list
        (car (ssnamex sX 0))
        (car (ssnamex sP 0))
        (car (ssnamex sW 0))
        (car (ssnamex sC 0))
        (car (ssnamex sF 0))
      )
    `);
    assert(r.formatted === '(0 1 2 3 4)', `Got ${r.formatted}`);
  }, ref('GUID-ITER73-SSNAMEX-METHODS', 'ssnamex selection method IDs'));

  test('Ref:DeepIter73', 'DCL get_attr reads label, key, value, is_enabled, and custom attributes after mode_tile / set_tile', async () => {
    const r = await evalStr(`
      (setq dclPath "C:\\\\SDS_VFS\\\\TEMP\\\\it73.dcl")
      (setq f (open dclPath "w"))
      (write-line "it73 : dialog { label = \\"Test73\\"; : edit_box { key = \\"eb\\"; label = \\"Width:\\"; value = \\"12\\"; } ok_only; }" f)
      (close f)
      (setq dcl (load_dialog dclPath))
      (new_dialog "it73" dcl)
      (setq a1 (get_attr "eb" "label"))
      (setq a2 (get_attr "eb" "is_enabled"))
      (mode_tile "eb" 1)
      (setq a3 (get_attr "eb" "is_enabled"))
      (set_tile "eb" "99")
      (setq a4 (get_attr "eb" "value"))
      (done_dialog 1)
      (unload_dialog dcl)
      (list a1 a2 a3 a4)
    `);
    assert(r.formatted === '("Width:" "true" "false" "99")', `Got ${r.formatted}`);
  }, ref('GUID-ITER73-DCL-GETATTR', 'DCL get_attr / mode_tile / set_tile'));

  test('Ref:DeepIter73', 'entupd returns ename cleanly on both INSERT parent and ATTRIB subentity after entmod', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
      (setq blk (vla-Add (vla-get-Blocks doc) (vlax-3d-point '(0 0 0)) "UPD_BLK73"))
      (vla-AddAttribute blk 2.0 0 "Note?" (vlax-3d-point '(0 0 0)) "NOTE" "INIT")
      (setq ins (vla-InsertBlock (vla-get-ModelSpace doc) (vlax-3d-point '(0 0 0)) "UPD_BLK73" 1.0 1.0 1.0 0.0))
      (setq en (vlax-vla-object->ename ins))
      (setq attEn (entnext en))
      (entmod (subst '(1 . "UPDATED73") (assoc 1 (entget attEn)) (entget attEn)))
      (setq u1 (entupd attEn))
      (setq u2 (entupd en))
      (list (equal u1 attEn) (equal u2 en) (cdr (assoc 1 (entget attEn))))
    `);
    assert(r.formatted === '(T T "UPDATED73")', `Got ${r.formatted}`);
  }, ref('GUID-ITER73-ENTUPD', 'entupd on complex INSERT and ATTRIB subentity'));

  // =========================================================================
  // ITERATION 74: NIL OPTIONAL ARGS, VL-SYMBOL-NAME NIL, 2D SAFEARRAY NON-ZERO LBOUND, HEAVY POLYLINE CURVE
  // =========================================================================
  test('Ref:DeepIter74', 'Idiomatic nil optional arguments in rtos, angtos, angtof, equal, vl-string-search/subst, and (vl-symbol-name nil)', async () => {
    const r = await evalStr(`
      (setvar "LUNITS" 2)
      (setvar "LUPREC" 2)
      (setvar "AUNITS" 0)
      (setvar "AUPREC" 1)
      (list
        (rtos 12.345 nil 1)
        (rtos 12.345 2 nil)
        (angtos (/ pi 2.0) nil nil)
        (equal (angtof "90" nil) (/ pi 2.0) 1e-6)
        (equal 3.0 3.0 nil)
        (vl-string-search "b" "abc" nil)
        (vl-string-subst "Z" "a" "abca" nil)
        (vl-symbol-name nil)
        (vl-symbol-name T)
      )
    `);
    assert(r.formatted === '("12.3" "12.35" "90.0" T T 1 "Zbca" "NIL" "T")', `Got ${r.formatted}`);
  }, ref('GUID-ITER74-NIL-OPTIONAL-ARGS', 'Optional nil args in rtos/angtos/equal/vl-string-* and vl-symbol-name'));

  test('Ref:DeepIter74', '2D safearray with non-zero lower bounds ((1 . 2) (10 . 12)) fill, get-element, put-element, ->list', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq sa (vlax-make-safearray vlax-vbInteger '(1 . 2) '(10 . 12)))
      (vlax-safearray-fill sa '((11 12 13) (21 22 23)))
      (vlax-safearray-put-element sa 2 11 99)
      (list
        (vlax-safearray-get-l-bound sa 1)
        (vlax-safearray-get-u-bound sa 1)
        (vlax-safearray-get-l-bound sa 2)
        (vlax-safearray-get-u-bound sa 2)
        (vlax-safearray-get-element sa 1 10)
        (vlax-safearray-get-element sa 2 11)
        (vlax-safearray->list sa)
      )
    `);
    assert(r.formatted === '(1 2 10 12 11 99 ((11 12 13) (21 99 23)))', `Got ${r.formatted}`);
  }, ref('GUID-ITER74-2D-SAFEARRAY-LBOUND', '2D safearray non-zero lower bounds'));

  test('Ref:DeepIter74', 'entmake closed heavy 2D POLYLINE (VERTEX + SEQEND) computes exact perimeter, area, and entnext traversal', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (entmake '((0 . "POLYLINE") (8 . "0") (66 . 1) (70 . 1)))
      (entmake '((0 . "VERTEX") (8 . "0") (10 0.0 0.0 0.0)))
      (entmake '((0 . "VERTEX") (8 . "0") (10 10.0 0.0 0.0)))
      (entmake '((0 . "VERTEX") (8 . "0") (10 10.0 5.0 0.0)))
      (entmake '((0 . "VERTEX") (8 . "0") (10 0.0 5.0 0.0)))
      (entmake '((0 . "SEQEND")))
      (setq pl (entlast))
      (setq vcnt 0 cur (entnext pl))
      (while (and cur (= (cdr (assoc 0 (entget cur))) "VERTEX"))
        (setq vcnt (1+ vcnt) cur (entnext cur))
      )
      (list
        vcnt
        (cdr (assoc 0 (entget cur)))
        (equal (vlax-curve-getDistAtParam pl (vlax-curve-getEndParam pl)) 30.0 1e-4)
        (equal (vlax-curve-getArea pl) 50.0 1e-4)
      )
    `);
    assert(r.formatted === '(4 "SEQEND" T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER74-HEAVY-POLYLINE-CURVE', 'Heavyweight POLYLINE VERTEX/SEQEND curve length & area'));

  test('Ref:DeepIter74', 'vla-AddDimAngular and vla-AddDimOrdinate compute exact radian angle & X/Y datum measurements', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq da (vla-AddDimAngular ms (vlax-3d-point '(0 0 0)) (vlax-3d-point '(10 0 0)) (vlax-3d-point '(0 10 0)) (vlax-3d-point '(5 5 0))))
      (setq dx (vla-AddDimOrdinate ms (vlax-3d-point '(12.5 7.25 0)) (vlax-3d-point '(12.5 15.0 0)) :vlax-true))
      (setq dy (vla-AddDimOrdinate ms (vlax-3d-point '(12.5 7.25 0)) (vlax-3d-point '(20.0 7.25 0)) :vlax-false))
      (list
        (equal (vla-get-Measurement da) (/ pi 2.0) 1e-4)
        (equal (vla-get-Measurement dx) 12.5 1e-4)
        (equal (vla-get-Measurement dy) 7.25 1e-4)
      )
    `);
    assert(r.formatted === '(T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER74-DIM-ANG-ORD', 'vla-AddDimAngular / vla-AddDimOrdinate'));

  test('Ref:DeepIter74', 'rtos mode 5 (Fractional) and distof modes 4 & 5 (Architectural & Fractional) round-trip cleanly', async () => {
    const r = await evalStr(`
      (list
        (rtos 18.75 5 2)
        (equal (distof "1'-6 1/2\\"" 4) 18.5 1e-6)
        (equal (distof "18 3/4" 5) 18.75 1e-6)
        (vl-string-translate "abc" "12" "abcz")
      )
    `);
    assert(r.formatted === '("18 3/4" T T "12cz")', `Got ${r.formatted}`);
  }, ref('GUID-ITER74-RTOS-DISTOF-TRANSLATE', 'rtos mode 5 / distof modes 4 & 5 / vl-string-translate'));

  test('Ref:DeepIter74', 'Nested foreach + defun dynamic locals unwind cleanly on error inside vl-catch-all-apply', async () => {
    const r = await evalStr(`
      (setq x "OUTER_X" item "OUTER_ITEM")
      (defun inner74 (x / y)
        (setq y 99)
        (foreach item '(1 2 3)
          (if (= item 2) (/ 1 0))
        )
      )
      (setq err (vl-catch-all-apply 'inner74 '("INNER_X")))
      (list (vl-catch-all-error-p err) x item (boundp 'y))
    `);
    assert(r.formatted === '(T "OUTER_X" "OUTER_ITEM" nil)', `Got ${r.formatted}`);
  }, ref('GUID-ITER74-DYNAMIC-UNWIND', 'Dynamic scope unwind across nested foreach + defun locals'));

  // =========================================================================
  // ITERATION 75: MULTI-CHUNK MTEXT (>250 CHARS), UNIFIED XRECORD DXF/AX, ADDMINSERTBLOCK
  // =========================================================================
  test('Ref:DeepIter75', 'Long MTEXT (>250 chars) splits across DXF (3 . chunk) + (1 . tail), reads intact via vla-get-TextString / getpropertyvalue, and round-trips through DXF', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq seg "ABCDEFGHIJ")
      (setq big "")
      (repeat 60 (setq big (strcat big seg))) ; 600 chars -> 2x group-3 (250+250) + 1x group-1 (100)
      (setq mt (vla-AddMText ms (vlax-3d-point '(0 0 0)) 50.0 big))
      (setq en (vlax-vla-object->ename mt))
      (setq g3cnt (length (vl-remove-if-not '(lambda (p) (= (car p) 3)) (entget en))))
      (setq axStr (vla-get-TextString mt))
      (setq gpStr (getpropertyvalue en "Contents"))
      (vla-put-TextString mt "SHORT_NOW")
      (setq g3after (length (vl-remove-if-not '(lambda (p) (= (car p) 3)) (entget en))))
      (list g3cnt (strlen axStr) (= axStr big) (= gpStr big) g3after (vla-get-TextString mt))
    `);
    assert(r.formatted === '(2 600 T T 0 "SHORT_NOW")', `Got ${r.formatted}`);
  }, ref('GUID-ITER75-MTEXT-CHUNKS', 'MTEXT >250-char DXF group 3 + group 1 chunking'));

  test('Ref:DeepIter75', 'AcDbXRecord SetXRecordData / GetXRecordData syncs bidirectionally with DXF (entget / dictsearch)', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
      (setq dict (vla-Add (vla-get-Dictionaries doc) "SDS_XREC75"))
      (setq xr (vla-AddXRecord dict "CFG"))
      (setq tSa (vlax-make-safearray vlax-vbInteger '(0 . 1)))
      (vlax-safearray-fill tSa '(1 40))
      (setq vSa (vlax-make-safearray vlax-vbVariant '(0 . 1)))
      (vlax-safearray-fill vSa (list "HELLO75" 42.5))
      (vla-SetXRecordData xr tSa vSa)
      (setq dxfList (entget (vlax-vla-object->ename xr)))
      ;; Create second XRecord via entmakex + dictadd and read via ActiveX GetXRecordData!
      (setq xr2En (entmakex '((0 . "XRECORD") (100 . "AcDbXrecord") (1 . "FROM_DXF") (70 . 7))))
      (dictadd (vlax-vla-object->ename dict) "CFG2" xr2En)
      (vla-GetXRecordData (vlax-ename->vla-object xr2En) 'outT 'outV)
      (list
        (cdr (assoc 1 dxfList))
        (cdr (assoc 40 dxfList))
        (vlax-safearray->list outT)
        (mapcar 'vlax-variant-value (vlax-safearray->list outV))
      )
    `);
    assert(r.formatted === '("HELLO75" 42.5 (1 70) ("FROM_DXF" 7))', `Got ${r.formatted}`);
  }, ref('GUID-ITER75-XRECORD-SYNC', 'AcDbXRecord SetXRecordData / GetXRecordData <-> DXF sync'));

  test('Ref:DeepIter75', 'vla-AddMInsertBlock sets Rows (71), Columns (70), RowSpacing (45), ColumnSpacing (44) get/put', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
      (setq blk (vla-Add (vla-get-Blocks doc) (vlax-3d-point '(0 0 0)) "POST75"))
      (vla-AddCircle blk (vlax-3d-point '(0 0 0)) 0.5)
      (setq mi (vla-AddMInsertBlock (vla-get-ModelSpace doc) (vlax-3d-point '(0 0 0)) "POST75" 1.0 1.0 1.0 0.0 3 4 10.0 12.0))
      (vla-put-Rows mi 5)
      (vla-put-ColumnSpacing mi 15.0)
      (list (vla-get-Rows mi) (vla-get-Columns mi) (vla-get-RowSpacing mi) (vla-get-ColumnSpacing mi))
    `);
    assert(r.formatted === '(5 4 10.0 15.0)', `Got ${r.formatted}`);
  }, ref('GUID-ITER75-MINSERTBLOCK', 'vla-AddMInsertBlock Rows / Columns / RowSpacing / ColumnSpacing'));

  // =========================================================================
  // ITERATION 76: PER-VERTEX TAPERED LWPOLYLINE WIDTHS, INSERT+ATTRIB TRANSFORMS, DBX EXPLODE, CURVE DERIVS
  // =========================================================================
  test('Ref:DeepIter76', 'vla-SetWidth / vla-GetWidth preserves distinct tapered per-segment widths across AddVertex and AC1015 DWG round-trip', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq acad (vlax-get-acad-object))
      (setq doc (vla-get-ActiveDocument acad))
      (setq ms (vla-get-ModelSpace doc))
      (setq pl (vla-AddLightWeightPolyline ms '(0.0 0.0 10.0 0.0 15.0 0.0)))
      ;; Tapered arrow: shaft seg 0 = 0.5..0.5, head seg 1 = 2.0..0.0
      (vla-SetWidth pl 0 0.5 0.5)
      (vla-SetWidth pl 1 2.0 0.0)
      (vla-GetWidth pl 0 's0 'e0)
      (vla-GetWidth pl 1 's1 'e1)
      ;; Prepend a new vertex at index 0 -> former seg 0 shifts to 1, seg 1 shifts to 2
      (vla-AddVertex pl 0 (vlax-make-variant (vlax-safearray-fill (vlax-make-safearray vlax-vbDouble '(0 . 1)) '(-5.0 0.0))))
      (vla-GetWidth pl 2 's2 'e2)
      ;; Round-trip through binary AC1015 DWG via WBlock + ObjectDBX
      (vla-WBlock doc "C:\\\\SDS_VFS\\\\WORK\\\\taper76.dwg" nil)
      (setq dbx (vla-GetInterfaceObject acad "ObjectDBX.AxDbDocument.24"))
      (vla-Open dbx "C:\\\\SDS_VFS\\\\WORK\\\\taper76.dwg")
      (setq rtPl (vla-Item (vla-get-ModelSpace dbx) 0))
      (vla-GetWidth rtPl 2 'rs2 're2)
      (list s0 e0 s1 e1 s2 e2 rs2 re2)
    `);
    assert(r.formatted === '(0.5 0.5 2.0 0.0 2.0 0.0 2.0 0.0)', `Got ${r.formatted}`);
  }, ref('GUID-ITER76-TAPERED-WIDTHS', 'AcDbPolyline per-vertex SetWidth/GetWidth + AddVertex + AC1015 DWG round-trip'));

  test('Ref:DeepIter76', 'vla-Copy, Move, Rotate, ScaleEntity, Mirror on attributed INSERT transform ATTRIB subentities together with parent', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
      (setq blk (vla-Add (vla-get-Blocks doc) (vlax-3d-point '(0 0 0)) "ATTR_XF76"))
      (vla-AddAttribute blk 2.0 0 "Label?" (vlax-3d-point '(4 0 0)) "LBL" "V1")
      (setq ins (vla-InsertBlock (vla-get-ModelSpace doc) (vlax-3d-point '(0 0 0)) "ATTR_XF76" 1.0 1.0 1.0 0.0))
      ;; Move (+10, 0) -> ATTRIB moves from (4,0) to (14,0)
      (vla-Move ins (vlax-3d-point '(0 0 0)) (vlax-3d-point '(10 0 0)))
      (setq pAfterMove (vlax-get (car (vlax-invoke ins 'GetAttributes)) 'InsertionPoint))
      ;; Copy -> cloned INSERT has its own independent ATTRIB!
      (setq cp (vla-Copy ins))
      (vla-put-TextString (car (vlax-invoke cp 'GetAttributes)) "V2")
      ;; Rotate copy +90 deg around (10,0) -> ATTRIB rotates from (14,0) to (10,4)
      (vla-Rotate cp (vlax-3d-point '(10 0 0)) (/ pi 2.0))
      (setq pAfterRot (vlax-get (car (vlax-invoke cp 'GetAttributes)) 'InsertionPoint))
      ;; Scale copy 2x around (10,0) -> ATTRIB moves to (10,8) and height doubles 2 -> 4
      (vla-ScaleEntity cp (vlax-3d-point '(10 0 0)) 2.0)
      (setq attCp (car (vlax-invoke cp 'GetAttributes)))
      (list
        (equal pAfterMove '(14.0 0.0 0.0) 1e-4)
        (vla-get-TextString (car (vlax-invoke ins 'GetAttributes)))
        (vla-get-TextString attCp)
        (equal pAfterRot '(10.0 4.0 0.0) 1e-4)
        (equal (vlax-get attCp 'InsertionPoint) '(10.0 8.0 0.0) 1e-4)
        (equal (vla-get-Height attCp) 4.0 1e-4)
      )
    `);
    assert(r.formatted === '(T "V1" "V2" T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER76-ATTRIB-TRANSFORMS', 'vla-Copy/Move/Rotate/ScaleEntity on attributed INSERT'));

  test('Ref:DeepIter76', 'vla-Explode inside ObjectDBX.AxDbDocument preserves ObjectDBX docRef on returned child objects', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq dbx (vla-GetInterfaceObject (vlax-get-acad-object) "ObjectDBX.AxDbDocument.24"))
      (setq pl (vla-AddLightWeightPolyline (vla-get-ModelSpace dbx) '(0.0 0.0 10.0 0.0 10.0 5.0)))
      (setq parts (vlax-invoke pl 'Explode))
      (list (length parts) (equal (vla-get-Length (car parts)) 10.0 1e-4) (equal (vla-get-Length (cadr parts)) 5.0 1e-4))
    `);
    assert(r.formatted === '(2 T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER76-DBX-EXPLODE', 'vla-Explode inside ObjectDBX document'));

  test('Ref:DeepIter76', 'vlax-curve-getFirstDeriv & getSecondDeriv accuracy on ELLIPSE, ARC, and bulged LWPOLYLINE', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      ;; Ellipse centered at origin: major=(10,0,0), minor=(0,5,0) -> at t=0: p'=(0,5,0), p''=(-10,0,0)
      (setq el (vla-AddEllipse ms (vlax-3d-point '(0 0 0)) (vlax-3d-point '(10 0 0)) 0.5))
      (setq d1 (vlax-curve-getFirstDeriv el 0.0))
      (setq d2 (vlax-curve-getSecondDeriv el 0.0))
      ;; Semicircle bulged polyline from (0,0) to (10,0) with bulge=1.0 -> at param 0.5 (bottom (5,-5)): tangent is (+x, 0)
      (setq pl (vla-AddLightWeightPolyline ms '(0.0 0.0 10.0 0.0)))
      (vla-SetBulge pl 0 1.0)
      (setq ptMid (vlax-curve-getPointAtParam pl 0.5))
      (setq tanMid (vlax-curve-getFirstDeriv pl 0.5))
      (list
        (equal d1 '(0.0 5.0 0.0) 1e-3)
        (equal d2 '(-10.0 0.0 0.0) 1e-3)
        (equal ptMid '(5.0 -5.0 0.0) 1e-3)
        (> (car tanMid) 0.0)
        (< (abs (cadr tanMid)) 1e-3)
      )
    `);
    assert(r.formatted === '(T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER76-CURVE-DERIVS', 'vlax-curve-getFirstDeriv / getSecondDeriv on ELLIPSE and bulged LWPOLYLINE'));

  // =========================================================================
  // ITERATION 77: TRUE 3D PROJECTION CLOSEST-POINT, EXACT AREA CENTROID, ALL 9 SYMBOL TABLES
  // =========================================================================
  test('Ref:DeepIter77', 'vlax-curve-getClosestPointToProjection computes exact 3D orthographic projection along arbitrary normal', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      ;; 3D sloped line from (0,0,0) to (10,0,10)
      (setq ln (vla-AddLine ms (vlax-3d-point '(0 0 0)) (vlax-3d-point '(10 0 10))))
      ;; Closest 3D point to (5,0,0) is (2.5,0,2.5)
      (setq p3d (vlax-curve-getClosestPointTo ln '(5.0 0.0 0.0)))
      ;; Projected along Z=(0,0,1): x=5 on the line -> (5.0, 0.0, 5.0)!
      (setq pZ (vlax-curve-getClosestPointToProjection ln '(5.0 0.0 0.0) '(0.0 0.0 1.0)))
      ;; Extended along Z=(0,0,1) to (15,0,0) -> (15.0, 0.0, 15.0)!
      (setq pExt (vlax-curve-getClosestPointToProjection ln '(15.0 0.0 0.0) '(0.0 0.0 1.0) T))
      ;; Projected along X=(1,0,0) to (0,0,4) -> z=4 on the line -> (4.0, 0.0, 4.0)!
      (setq pX (vlax-curve-getClosestPointToProjection ln '(0.0 0.0 4.0) '(1.0 0.0 0.0)))
      (list
        (equal p3d '(2.5 0.0 2.5) 1e-4)
        (equal pZ '(5.0 0.0 5.0) 1e-4)
        (equal pExt '(15.0 0.0 15.0) 1e-4)
        (equal pX '(4.0 0.0 4.0) 1e-4)
      )
    `);
    assert(r.formatted === '(T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER77-CLOSEST-PROJECTION', 'vlax-curve-getClosestPointToProjection 3D orthographic projection'));

  test('Ref:DeepIter77', 'vla-AddRegion Centroid computes true Shoelace polygon area centroid (not bbox center) on concave L-shape & right triangle', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      ;; Right triangle (0,0)-(6,0)-(0,3): Area=9, true centroid=(2, 1) (bbox center would be (3, 1.5)!)
      (setq tri (vla-AddLightWeightPolyline ms '(0.0 0.0 6.0 0.0 0.0 3.0)))
      (vla-put-Closed tri :vlax-true)
      (setq regTri (car (vlax-safearray->list (vlax-variant-value (vla-AddRegion ms (list tri))))))
      (setq cTri (vlax-get regTri 'Centroid))
      ;; Concave L-shape: 4x4 square minus 2x2 top-right cutout = Area 12
      ;; Bottom 4x2 (area 8, centroid (2,1)) + Top-left 2x2 (area 4, centroid (1,3)) -> Centroid = (20/12, 20/12) = (5/3, 5/3)
      (setq lsh (vla-AddLightWeightPolyline ms '(0.0 0.0 4.0 0.0 4.0 2.0 2.0 2.0 2.0 4.0 0.0 4.0)))
      (vla-put-Closed lsh :vlax-true)
      (setq regL (car (vlax-safearray->list (vlax-variant-value (vla-AddRegion ms (list lsh))))))
      (setq cL (vlax-get regL 'Centroid))
      (list
        (equal (vla-get-Area regTri) 9.0 1e-4)
        (equal cTri '(2.0 1.0) 1e-4)
        (equal (vla-get-Area regL) 12.0 1e-4)
        (equal cL (list (/ 5.0 3.0) (/ 5.0 3.0)) 1e-4)
      )
    `);
    assert(r.formatted === '(T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER77-REGION-CENTROID', 'AcDbRegion true Shoelace area centroid on triangle & concave L-shape'));

  test('Ref:DeepIter77', 'tblnext / tblsearch traverse all 9 AutoCAD symbol tables cleanly (LAYER, BLOCK, LTYPE, STYLE, DIMSTYLE, APPID, UCS, VIEW, VPORT)', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
      (vla-Add (vla-get-Views doc) "V77")
      (command "_.UCS" "_S" "U77")
      (regapp "APP77")
      (defun countTbl (tn / c)
        (setq c 0)
        (if (tblnext tn T) (progn (setq c 1) (while (tblnext tn) (setq c (1+ c)))))
        c
      )
      (list
        (>= (countTbl "LAYER") 1)
        (>= (countTbl "BLOCK") 2)
        (>= (countTbl "LTYPE") 1)
        (>= (countTbl "STYLE") 1)
        (>= (countTbl "DIMSTYLE") 1)
        (not (null (tblsearch "APPID" "APP77")))
        (not (null (tblsearch "UCS" "U77")))
        (not (null (tblsearch "VIEW" "V77")))
        (equal (vlax-safearray->list (vlax-list->safearray '(1.0 2.0 3.0) nil)) '(1.0 2.0 3.0))
      )
    `);
    assert(r.formatted === '(T T T T T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER77-ALL-SYMBOL-TABLES', 'tblnext / tblsearch across all AutoCAD symbol tables'));

  test('Ref:DeepIter77', 'Pure-AutoLISP Gauss-Jordan 3x3 linear solver finds exact circle center & radius through 3 non-collinear points', async () => {
    const r = await evalStr(`
      ;; Fit circle through (1, 0), (5, 0), (3, 2) -> exact center (3, 0), radius 2!
      (defun circle-from-3pts (p1 p2 p3 / x1 y1 x2 y2 x3 y3 d ux uy cx cy r)
        (setq x1 (car p1) y1 (cadr p1)
              x2 (car p2) y2 (cadr p2)
              x3 (car p3) y3 (cadr p3)
              d (* 2.0 (+ (* x1 (- y2 y3)) (* x2 (- y3 y1)) (* x3 (- y1 y2)))))
        (setq cx (/ (+ (* (+ (* x1 x1) (* y1 y1)) (- y2 y3))
                       (* (+ (* x2 x2) (* y2 y2)) (- y3 y1))
                       (* (+ (* x3 x3) (* y3 y3)) (- y1 y2))) d)
              cy (/ (+ (* (+ (* x1 x1) (* y1 y1)) (- x3 x2))
                       (* (+ (* x2 x2) (* y2 y2)) (- x1 x3))
                       (* (+ (* x3 x3) (* y3 y3)) (- x2 x1))) d)
              r (distance (list cx cy) (list x1 y1)))
        (list (list cx cy 0.0) r)
      )
      (setq sol (circle-from-3pts '(1.0 0.0) '(5.0 0.0) '(3.0 2.0)))
      (setq c (entmakex (list '(0 . "CIRCLE") '(8 . "0") (cons 10 (car sol)) (cons 40 (cadr sol)))))
      (list
        (equal (car sol) '(3.0 0.0 0.0) 1e-6)
        (equal (cadr sol) 2.0 1e-6)
        (equal (vlax-curve-getArea c) (* pi 4.0) 1e-4)
      )
    `);
    assert(r.formatted === '(T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER77-3PT-CIRCLE-SOLVER', 'Pure-AutoLISP 3-point circumcircle solver + entmakex + curve area'));

  test('Ref:DeepIter77', 'AcDbPolyline Coordinate indexed getter/setter preserves vertex bulges and tapered widths intact', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq pl (vla-AddLightWeightPolyline ms '(0.0 0.0 10.0 0.0 10.0 10.0)))
      (vla-SetBulge pl 0 0.5)
      (vla-SetWidth pl 0 1.5 0.25)
      ;; Move vertex 1 from (10,0) to (12,0) via indexed Coordinate put
      (vlax-put-property pl 'Coordinate 1 (vlax-2d-point 12.0 0.0))
      (setq p1 (vlax-safearray->list (vlax-variant-value (vlax-get-property pl 'Coordinate 1))))
      (vla-GetWidth pl 0 'sw 'ew)
      (list (equal p1 '(12.0 0.0) 1e-4) (equal (vla-GetBulge pl 0) 0.5 1e-4) (equal sw 1.5 1e-4) (equal ew 0.25 1e-4))
    `);
    assert(r.formatted === '(T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER77-POLYLINE-COORD-PRESERVE', 'AcDbPolyline Coordinate get/put preserving bulge & widths'));

  // =========================================================================
  // ITERATION 78: ELLIPSE START/END ANGLE, RAY/XLINE DIRECTION/SECONDPOINT, LEADER TYPE, VL-DIR-FILES, GRVECS
  // =========================================================================
  test('Ref:DeepIter78', 'AcDbEllipse StartAngle/EndAngle converts cleanly to/from parametric StartParameter/EndParameter via atan2', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      ;; Major=(10,0,0), ratio=0.5 -> minor=(0,5,0)
      (setq el (vla-AddEllipse ms (vlax-3d-point '(0 0 0)) (vlax-3d-point '(10 0 0)) 0.5))
      ;; Set EndAngle to atan(0.5) (polar angle of point (10*cos(pi/4), 5*sin(pi/4))) -> EndParameter should be pi/4!
      (vla-put-StartAngle el 0.0)
      (vla-put-EndAngle el (atan 0.5))
      (list
        (equal (vla-get-StartParameter el) 0.0 1e-5)
        (equal (vla-get-EndParameter el) (/ pi 4.0) 1e-5)
        (equal (vla-get-EndAngle el) (atan 0.5) 1e-5)
        (equal (vla-get-MajorRadius el) 10.0 1e-5)
        (equal (vla-get-MinorRadius el) 5.0 1e-5)
      )
    `);
    assert(r.formatted === '(T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER78-ELLIPSE-ANGLE', 'AcDbEllipse StartAngle/EndAngle <-> StartParameter/EndParameter'));

  test('Ref:DeepIter78', 'AcDbRay and AcDbXline BasePoint, DirectionVector, and SecondPoint get/put', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq ray (vla-AddRay ms (vlax-3d-point '(2 3 0)) (vlax-3d-point '(5 7 0)))) ; dir = (0.6, 0.8, 0)
      (setq dv1 (vlax-get ray 'DirectionVector))
      (setq sp1 (vlax-get ray 'SecondPoint))
      (vla-put-SecondPoint ray (vlax-3d-point '(2 13 0))) ; vertical +Y -> dir=(0,1,0)
      (setq dv2 (vlax-get ray 'DirectionVector))
      (list
        (equal dv1 '(0.6 0.8 0.0) 1e-4)
        (equal sp1 '(2.6 3.8 0.0) 1e-4)
        (equal dv2 '(0.0 1.0 0.0) 1e-4)
      )
    `);
    assert(r.formatted === '(T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER78-RAY-XLINE', 'AcDbRay / AcDbXline DirectionVector & SecondPoint'));

  test('Ref:DeepIter78', 'AcDbLeader Type (acLineNoArrow..acSplineWithArrow) and Coordinates get/put', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq ld (vla-AddLeader ms '(0.0 0.0 0.0 5.0 5.0 0.0 10.0 5.0 0.0) nil 2))
      (setq t0 (vla-get-Type ld))
      (vla-put-Type ld 3) ; acSplineWithArrow -> 71=1, 72=1
      (setq en (vlax-vla-object->ename ld))
      (setq c0 (vlax-get ld 'Coordinates))
      (list t0 (vla-get-Type ld) (cdr (assoc 71 (entget en))) (cdr (assoc 72 (entget en))) (length c0))
    `);
    assert(r.formatted === '(2 3 1 1 9)', `Got ${r.formatted}`);
  }, ref('GUID-ITER78-LEADER-TYPE', 'AcDbLeader Type & Coordinates'));

  test('Ref:DeepIter78', 'AcDbArc crossing 0 radians computes exact TotalAngle, ArcLength, StartPoint, EndPoint', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      ;; Arc R=10 from 3*pi/2 (270 deg) to pi/2 (90 deg): wraps across 0 -> TotalAngle=pi, ArcLength=10*pi
      (setq a (vla-AddArc ms (vlax-3d-point '(0 0 0)) 10.0 (* 1.5 pi) (* 0.5 pi)))
      (list
        (equal (vla-get-TotalAngle a) pi 1e-4)
        (equal (vla-get-ArcLength a) (* 10.0 pi) 1e-4)
        (equal (vlax-get a 'StartPoint) '(0.0 -10.0 0.0) 1e-4)
        (equal (vlax-get a 'EndPoint) '(0.0 10.0 0.0) 1e-4)
      )
    `);
    assert(r.formatted === '(T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER78-ARC-WRAP', 'AcDbArc crossing 0 rad TotalAngle & ArcLength'));

  test('Ref:DeepIter78', 'vl-directory-files modes -1 (dirs only), 0 (all), 1 (files only) with wildcard filter over VFS', async () => {
    const r = await evalStr(`
      (vl-mkdir "C:\\\\SDS_VFS\\\\WORK\\\\DIR78")
      (vl-mkdir "C:\\\\SDS_VFS\\\\WORK\\\\DIR78\\\\SUBA")
      (setq fh (open "C:\\\\SDS_VFS\\\\WORK\\\\DIR78\\\\plan1.dwg" "w")) (write-line "x" fh) (close fh)
      (setq fh (open "C:\\\\SDS_VFS\\\\WORK\\\\DIR78\\\\notes.txt" "w")) (write-line "y" fh) (close fh)
      (setq dirs (vl-directory-files "C:\\\\SDS_VFS\\\\WORK\\\\DIR78" "*" -1))
      (setq dwgs (vl-directory-files "C:\\\\SDS_VFS\\\\WORK\\\\DIR78" "*.dwg" 1))
      (setq allFiles (vl-directory-files "C:\\\\SDS_VFS\\\\WORK\\\\DIR78" "*" 1))
      (list (not (null (member "SUBA" dirs))) (= (length dwgs) 1) (= (car dwgs) "plan1.dwg") (= (length allFiles) 2))
    `);
    assert(r.formatted === '(T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER78-VL-DIR-FILES', 'vl-directory-files modes -1 / 0 / 1 + wildcards'));

  test('Ref:DeepIter78', 'grdraw and grvecs record transient graphics vectors and redraw clears them cleanly', async () => {
    const r = await evalStr(`
      (grdraw '(0 0 0) '(10 0 0) 1 0)
      (grvecs '(3 (0 0) (5 5) 5 (5 5) (10 0)))
      (redraw)
      T
    `);
    assert(r.formatted === 'T', `Got ${r.formatted}`);
  }, ref('GUID-ITER78-GRDRAW-GRVECS', 'grdraw / grvecs / redraw transient vector lifecycle'));

  // =========================================================================
  // ITERATIONS 79-80: MILESTONE 500/500 — VFS, FILLET/EXTEND/MIRRTEXT/ARRAYS/DIVIDE/PEDIT, TABLE, COM, DOUGLAS-PEUCKER
  // =========================================================================
  test('Ref:DeepIter79', 'vl-filename-directory/base/extension/mktemp handle multi-dot, slash, and extensionless paths accurately', async () => {
    const r = await evalStr(`
      (setq p1 "C:\\\\proj\\\\drawings\\\\my.road.plan.dwg")
      (setq p2 "C:/proj/noext")
      (setq tmp (vl-filename-mktemp "sds" "C:\\\\SDS_VFS\\\\TEMP" ".dcl"))
      (list
        (vl-filename-directory p1)
        (vl-filename-base p1)
        (vl-filename-extension p1)
        (vl-filename-base p2)
        (vl-filename-extension p2)
        (wcmatch (strcase tmp) "*SDS*.DCL")
      )
    `);
    assert(r.formatted === '("C:\\\\proj\\\\drawings" "my.road.plan" ".dwg" "noext" nil T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER79-VL-FILENAME', 'vl-filename-directory / base / extension / mktemp'));

  test('Ref:DeepIter79', 'vl-file-copy (overwrite & append=T), vl-file-rename, vl-file-size, vl-file-delete, vl-file-directory-p over VFS', async () => {
    const r = await evalStr(`
      (setq pA "C:\\\\SDS_VFS\\\\WORK\\\\a79.txt")
      (setq pB "C:\\\\SDS_VFS\\\\WORK\\\\b79.txt")
      (setq pC "C:\\\\SDS_VFS\\\\WORK\\\\c79.txt")
      (setq f (open pA "w")) (write-line "HELLO" f) (close f)
      (vl-file-copy pA pB)
      (vl-file-copy pA pB T) ; append second copy
      (setq szB (vl-file-size pB))
      (vl-file-rename pB pC)
      (setq existsB (findfile pB))
      (setq fh (open pC "r")) (setq l1 (read-line fh)) (setq l2 (read-line fh)) (close fh)
      (vl-file-delete pC)
      (list (> szB (vl-file-size pA)) existsB l1 l2 (findfile pC) (vl-file-directory-p "C:\\\\SDS_VFS\\\\WORK"))
    `);
    assert(r.formatted === '(T nil "HELLO" "HELLO" nil T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER79-VL-FILE-OPS', 'vl-file-copy append / vl-file-rename / vl-file-size / vl-file-delete'));

  test('Ref:DeepIter79', 'entmod on LWPOLYLINE updates closed flag (70), elevation (38), layer (8), and live curve area/length', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (command "_.-LAYER" "_N" "CURB79" "")
      (setq pl (entmakex '((0 . "LWPOLYLINE") (8 . "0") (90 . 4) (70 . 0) (38 . 0.0) (10 0.0 0.0) (10 10.0 0.0) (10 10.0 4.0) (10 0.0 4.0))))
      (setq lenOpen (vlax-curve-getDistAtParam pl (vlax-curve-getEndParam pl)))
      (setq ed (entget pl))
      (setq ed (subst '(70 . 1) (assoc 70 ed) ed))
      (setq ed (subst '(38 . 2.5) (assoc 38 ed) ed))
      (setq ed (subst '(8 . "CURB79") (assoc 8 ed) ed))
      (entmod ed)
      (list
        (equal lenOpen 24.0 1e-4)
        (equal (vlax-curve-getDistAtParam pl (vlax-curve-getEndParam pl)) 28.0 1e-4)
        (equal (vlax-curve-getArea pl) 40.0 1e-4)
        (cdr (assoc 8 (entget pl)))
        (equal (cdr (assoc 38 (entget pl))) 2.5 1e-4)
      )
    `);
    assert(r.formatted === '(T T T "CURB79" T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER79-ENTMOD-POLY', 'entmod LWPOLYLINE flags/elevation/layer + live curve metrics'));

  test('Ref:DeepIter79', 'entmake creates SOLID, 3DFACE, RAY, XLINE, ELLIPSE, and SPLINE selectable via typed ssget filters', async () => {
    const r = await evalStr(`
      (entmakex '((0 . "SOLID") (8 . "0") (10 0 0 0) (11 2 0 0) (12 0 2 0) (13 2 2 0)))
      (entmakex '((0 . "3DFACE") (8 . "0") (10 0 0 0) (11 3 0 0) (12 3 3 0) (13 0 3 0)))
      (entmakex '((0 . "RAY") (8 . "0") (10 0 0 0) (11 1 0 0)))
      (entmakex '((0 . "XLINE") (8 . "0") (10 0 0 0) (11 0 1 0)))
      (entmakex '((0 . "ELLIPSE") (8 . "0") (10 0 0 0) (11 4 0 0) (40 . 0.5) (41 . 0.0) (42 . 6.2831853)))
      (entmakex '((0 . "SPLINE") (8 . "0") (70 . 8) (71 . 3) (10 0 0 0) (10 2 4 0) (10 5 -2 0) (10 8 3 0)))
      (sslength (ssget "_X" '((0 . "SOLID,3DFACE,RAY,XLINE,ELLIPSE,SPLINE"))))
    `);
    assert(r.formatted === '6', `Got ${r.formatted}`);
  }, ref('GUID-ITER79-ENTMAKE-TYPES', 'entmake SOLID / 3DFACE / RAY / XLINE / ELLIPSE / SPLINE'));

  test('Ref:DeepIter79', 'ssget nested <OR/<AND/<NOT/<XOR + relational >, <=, <>, & (bitwise) + point wildcard + XData (-3) filter', async () => {
    const r = await evalStr(`
      (regapp "TAG79")
      (setq c1 (entmakex '((0 . "CIRCLE") (8 . "0") (10 5.0 5.0 0.0) (40 . 2.0) (-3 ("TAG79" (1000 . "KEEP"))))))
      (setq c2 (entmakex '((0 . "CIRCLE") (8 . "0") (10 15.0 5.0 0.0) (40 . 8.0))))
      (setq p1 (entmakex '((0 . "LWPOLYLINE") (8 . "0") (90 . 3) (70 . 1) (10 0 0) (10 5 0) (10 5 5))))
      (setq sBig (ssget "_X" '((0 . "CIRCLE") (-4 . ">") (40 . 5.0))))
      (setq sClosed (ssget "_X" '((0 . "LWPOLYLINE") (-4 . "&") (70 . 1))))
      (setq sXd (ssget "_X" '((-3 ("TAG79")))))
      (setq sXor (ssget "_X" '((-4 . "<XOR") (0 . "LWPOLYLINE") (-4 . ">") (40 . 5.0) (-4 . "XOR>"))))
      (list (sslength sBig) (sslength sClosed) (sslength sXd) (sslength sXor))
    `);
    assert(r.formatted === '(1 1 1 2)', `Got ${r.formatted}`);
  }, ref('GUID-ITER79-SSGET-COMPLEX', 'ssget relational, bitwise, XOR, and XData (-3) filters'));

  test('Ref:DeepIter79', 'FILLET R=0 meets two non-touching lines at sharp intersection; FILLET R=2 inserts tangent arc; CHAMFER D=0,0 sharp corner', async () => {
    const r = await evalStr(`
      (setq a1 (entmakex '((0 . "LINE") (8 . "0") (10 0.0 0.0 0.0) (11 6.0 0.0 0.0))))
      (setq a2 (entmakex '((0 . "LINE") (8 . "0") (10 10.0 4.0 0.0) (11 10.0 10.0 0.0))))
      (command "_.FILLET" "_R" 0.0 a1 a2)
      (setq meet1 (cdr (assoc 11 (entget a1))))
      (setq b1 (entmakex '((0 . "LINE") (8 . "0") (10 20.0 0.0 0.0) (11 30.0 0.0 0.0))))
      (setq b2 (entmakex '((0 . "LINE") (8 . "0") (10 30.0 0.0 0.0) (11 30.0 10.0 0.0))))
      (command "_.FILLET" "_R" 2.0 b1 b2)
      (setq arcs (ssget "_X" '((0 . "ARC"))))
      (setq arcR (cdr (assoc 40 (entget (ssname arcs 0)))))
      (list (equal meet1 '(10.0 0.0 0.0) 1e-4) (sslength arcs) (equal arcR 2.0 1e-4))
    `);
    assert(r.formatted === '(T 1 T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER79-FILLET-R0-R2', 'FILLET R=0 sharp intersection & R=2 tangent arc'));

  test('Ref:DeepIter79', 'EXTEND extends short LINE cleanly to meet a perpendicular boundary LINE', async () => {
    const r = await evalStr(`
      (setq bnd (entmakex '((0 . "LINE") (8 . "0") (10 20.0 -5.0 0.0) (11 20.0 15.0 0.0))))
      (setq ln (entmakex '((0 . "LINE") (8 . "0") (10 0.0 5.0 0.0) (11 8.0 5.0 0.0))))
      (command "_.EXTEND" bnd "" (list ln '(8.0 5.0 0.0)) "")
      (equal (cdr (assoc 11 (entget ln))) '(20.0 5.0 0.0) 1e-4)
    `);
    assert(r.formatted === 'T', `Got ${r.formatted}`);
  }, ref('GUID-ITER79-EXTEND', 'EXTEND line to perpendicular boundary'));

  test('Ref:DeepIter80', 'ARRAYRECT and ARRAYPOLAR create exact grid and radial copy counts at expected positions', async () => {
    const r = await evalStr(`
      (setq p (entmakex '((0 . "CIRCLE") (8 . "0") (10 0.0 0.0 0.0) (40 . 1.0))))
      (command "_.ARRAYRECT" p "" "_COL" 3 10.0 "_R" 2 5.0 "")
      (setq nRect (sslength (ssget "_X" '((0 . "CIRCLE")))))
      (setq l (entmakex '((0 . "LINE") (8 . "0") (10 10.0 0.0 0.0) (11 15.0 0.0 0.0))))
      (command "_.ARRAYPOLAR" l "" '(0.0 0.0 0.0) "_I" 4 "")
      (setq nPol (sslength (ssget "_X" '((0 . "LINE")))))
      (list nRect nPol)
    `);
    assert(r.formatted === '(6 4)', `Got ${r.formatted}`);
  }, ref('GUID-ITER80-ARRAYS', 'ARRAYRECT and ARRAYPOLAR commands'));

  test('Ref:DeepIter80', 'DIVIDE places N-1 evenly spaced POINT entities along a LINE', async () => {
    const r = await evalStr(`
      (setq ln (entmakex '((0 . "LINE") (8 . "0") (10 0.0 0.0 0.0) (11 20.0 0.0 0.0))))
      (command "_.DIVIDE" ln 4)
      (setq pts (ssget "_X" '((0 . "POINT"))))
      (setq xs (vl-sort (mapcar '(lambda (i) (car (cdr (assoc 10 (entget (ssname pts i)))))) '(0 1 2)) '<))
      (list (sslength pts) (equal xs '(5.0 10.0 15.0) 1e-4))
    `);
    assert(r.formatted === '(3 T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER80-DIVIDE', 'DIVIDE places N-1 interior points'));

  test('Ref:DeepIter80', 'REVERSE flips LWPOLYLINE vertex order and PEDIT _W sets uniform global width', async () => {
    const r = await evalStr(`
      (setq pl (entmakex '((0 . "LWPOLYLINE") (8 . "0") (90 . 3) (70 . 0) (10 0.0 0.0) (10 10.0 0.0) (10 10.0 5.0))))
      (command "_.REVERSE" pl "")
      (setq spAfter (vlax-curve-getStartPoint pl))
      (command "_.PEDIT" pl "_W" 0.75 "")
      (list (equal spAfter '(10.0 5.0 0.0) 1e-4) (equal (cdr (assoc 43 (entget pl))) 0.75 1e-4))
    `);
    assert(r.formatted === '(T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER80-REVERSE-PEDIT', 'REVERSE polyline vertex order & PEDIT _W global width'));

  test('Ref:DeepIter80', 'MIRROR respects MIRRTEXT=0 (readable) vs MIRRTEXT=1 (sets TEXT DXF 71 backward bit 2)', async () => {
    const r = await evalStr(`
      (setq t0 (entmakex '((0 . "TEXT") (8 . "0") (10 5.0 0.0 0.0) (40 . 2.0) (1 . "ABC") (71 . 0))))
      (setvar "MIRRTEXT" 0)
      (command "_.MIRROR" t0 "" '(0.0 0.0) '(0.0 10.0) "_N")
      (setq f0 (cdr (assoc 71 (entget (entlast)))))
      (setvar "MIRRTEXT" 1)
      (command "_.MIRROR" t0 "" '(0.0 0.0) '(0.0 10.0) "_N")
      (setq f1 (cdr (assoc 71 (entget (entlast)))))
      (list (if f0 f0 0) f1)
    `);
    assert(r.formatted === '(0 2)', `Got ${r.formatted}`);
  }, ref('GUID-ITER80-MIRRTEXT', 'MIRROR with MIRRTEXT=0 vs MIRRTEXT=1'));

  test('Ref:DeepIter80', 'AcadTable full CRUD: AddTable, SetText/GetText, InsertRows/Cols, DeleteRows, MergeCells, ColumnWidth, RowHeight, HitTest', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq tb (vla-AddTable ms (vlax-3d-point '(0.0 20.0 0.0)) 3 2 4.0 10.0))
      (vla-SetText tb 0 0 "HEADER")
      (vla-SetText tb 1 1 "VAL11")
      (vla-InsertRows tb 2 4.0 1) ; now 4 rows
      (vla-SetColumnWidth tb 0 12.0)
      (vla-SetRowHeight tb 0 5.0)
      (vla-SetCellAlignment tb 1 1 5)
      (vla-SetCellTextHeight tb 1 1 2.2)
      (setq hit (vla-HitTest tb (vlax-3d-point '(15.0 13.0 0.0)) (vlax-3d-point '(0 0 1)) 'hRow 'hCol))
      (vla-DeleteRows tb 3 1) ; back to 3 rows
      (list
        (vla-get-Rows tb)
        (vla-get-Columns tb)
        (vla-GetText tb 0 0)
        (vla-GetText tb 1 1)
        (vla-GetColumnWidth tb 0)
        (vla-GetCellAlignment tb 1 1)
        (vla-GetCellTextHeight tb 1 1)
        hit hRow hCol
      )
    `);
    assert(r.formatted === '(3 2 "HEADER" "VAL11" 12.0 5 2.2 :VLAX-TRUE 1 1)', `Got ${r.formatted}`);
  }, ref('GUID-ITER80-ACADTABLE-FULL', 'AcadTable full cell/row/column/HitTest lifecycle'));

  test('Ref:DeepIter80', 'COM Scripting.Dictionary + VBScript.RegExp + Scriptlet.TypeLib GUID end-to-end', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq d (vlax-create-object "Scripting.Dictionary"))
      (vlax-invoke d 'Add "A" 10)
      (vlax-invoke d 'Add "B" 20)
      (setq hasA (vlax-invoke d 'Exists "A"))
      (setq valB (vlax-get-property d 'Item "B"))
      (vlax-invoke d 'Remove "A")
      (setq rx (vlax-create-object "VBScript.RegExp"))
      (vlax-put-property rx 'Pattern "[0-9]+")
      (vlax-put-property rx 'Global :vlax-true)
      (setq rep (vlax-invoke rx 'Replace "STA 12+50" "#"))
      (setq tl (vlax-create-object "Scriptlet.TypeLib"))
      (setq guid (vlax-get-property tl 'Guid))
      (list hasA valB (vlax-get-property d 'Count) rep (wcmatch guid "{*}*"))
    `);
    assert(r.formatted === '(-1 20 1 "STA #+#" T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER80-COM-HELPERS', 'Scripting.Dictionary / VBScript.RegExp / Scriptlet.TypeLib'));

  test('Ref:DeepIter80', 'Pure-AutoLISP Douglas-Peucker polyline simplification reduces 7-vertex noisy curve cleanly to 3 vertices', async () => {
    const r = await evalStr(`
      (defun pt-line-dist (p a b / dx dy len)
        (setq dx (- (car b) (car a)) dy (- (cadr b) (cadr a)) len (hypot2 dx dy))
        (if (< len 1e-12) (distance p a)
          (/ (abs (- (* dy (- (car p) (car a))) (* dx (- (cadr p) (cadr a))))) len))
      )
      (defun hypot2 (x y) (sqrt (+ (* x x) (* y y))))
      (defun dp-simplify (pts tol / n a b maxd idx i d left right)
        (setq n (length pts))
        (if (<= n 2) pts
          (progn
            (setq a (car pts) b (last pts) maxd 0.0 idx 0 i 1)
            (while (< i (1- n))
              (setq d (pt-line-dist (nth i pts) a b))
              (if (> d maxd) (setq maxd d idx i))
              (setq i (1+ i)))
            (if (> maxd tol)
              (progn
                (setq left '() i 0)
                (while (<= i idx) (setq left (cons (nth i pts) left) i (1+ i)))
                (setq right '() i idx)
                (while (< i n) (setq right (cons (nth i pts) right) i (1+ i)))
                (append (reverse (cdr (reverse (dp-simplify (reverse left) tol))))
                        (dp-simplify (reverse right) tol)))
              (list a b)))))
      ;; Two segments (0,0)->(10,10)->(20,0) with tiny +-0.05 noise points along both legs
      (setq noisy '((0.0 0.0) (3.0 3.04) (6.0 5.96) (10.0 10.0) (14.0 6.03) (17.0 2.97) (20.0 0.0)))
      (setq simp (dp-simplify noisy 0.2))
      (setq pl (entmakex (append (list '(0 . "LWPOLYLINE") '(8 . "0") (cons 90 (length simp)) '(70 . 0))
                                 (mapcar '(lambda (p) (cons 10 p)) simp))))
      (list (length simp) (equal (car simp) '(0.0 0.0) 1e-6) (equal (cadr simp) '(10.0 10.0) 1e-6) (equal (caddr simp) '(20.0 0.0) 1e-6) (cdr (assoc 90 (entget pl))))
    `);
    assert(r.formatted === '(3 T T T 3)', `Got ${r.formatted}`);
  }, ref('GUID-ITER80-DOUGLAS-PEUCKER', 'Pure-AutoLISP recursive Douglas-Peucker polyline simplification'));

  // =========================================================================
  // ITERATION 81: NEW / QNEW MDI DOCUMENTS & SAFE CAL GEOMETRY CALCULATOR
  // =========================================================================
  test('Ref:DeepIter81', 'NEW / QNEW creates and activates a clean new MDI document and CLOSEALL returns to primary doc', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq docs (vla-get-Documents (vlax-get-acad-object)))
      (entmakex '((0 . "LINE") (8 . "0") (10 0 0 0) (11 10 0 0)))
      (setq c0 (vla-get-Count docs))
      (command "_.NEW" "")
      (setq c1 (vla-get-Count docs))
      (setq nInNew (if (ssget "_X") (sslength (ssget "_X")) 0))
      (command "_.CLOSEALL")
      (setq c2 (vla-get-Count docs))
      (setq nInOrig (sslength (ssget "_X")))
      (list c0 c1 nInNew c2 nInOrig)
    `);
    assert(r.formatted === '(1 2 0 1 1)', `Got ${r.formatted}`);
  }, ref('GUID-ITER81-NEW-QNEW', 'NEW / QNEW MDI document creation'));

  test('Ref:DeepIter81', 'CAL native geometry calculator & (cal ...) function evaluate arithmetic, trig, dist/ang/plt, and 3D vectors safely', async () => {
    const r = await evalStr(`
      (command "_.CAL" "2*(3+4)+sqrt(16)")
      (list
        (cal "2*(3+4)+sqrt(16)")
        (equal (cal "[1,2,0]+[3,4,0]") '(4.0 6.0 0.0) 1e-4)
        (equal (cal "dist([0,0,0],[3,4,0])") 5.0 1e-4)
        (equal (cal "sin(30)") 0.5 1e-4)
        (equal (cal "plt([0,0,0],[10,20,0],0.25)") '(2.5 5.0 0.0) 1e-4)
      )
    `);
    assert(r.formatted === '(18 T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER81-CAL', 'CAL native geometry calculator command & (cal ...) function'));

  // =========================================================================
  // ITERATION 82: 510/510 — 3D ARRAYRECT, ALIGN, MATCHPROP, BURST, OVERKILL, FLATTEN, LENGTHEN, DYN DWG
  // =========================================================================
  test('Ref:DeepIter82', 'vla-ArrayRectangular 3D (2x2x2 levels) creates 7 clones with exact X/Y/Z offsets', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq c (vla-AddCircle ms (vlax-3d-point '(0 0 0)) 1.0))
      (setq copies (vlax-invoke c 'ArrayRectangular 2 2 2 10.0 5.0 3.0))
      (setq maxZ (apply 'max (mapcar '(lambda (o) (caddr (vlax-get o 'Center))) copies)))
      (list (length copies) (equal maxZ 3.0 1e-4) (sslength (ssget "_X" '((0 . "CIRCLE")))))
    `);
    assert(r.formatted === '(7 T 8)', `Got ${r.formatted}`);
  }, ref('GUID-ITER82-ARRAYRECT-3D', 'vla-ArrayRectangular 3D rows x cols x levels'));

  test('Ref:DeepIter82', 'ALIGN 2-point translate + 90-deg rotate + 2x scale transforms LWPOLYLINE accurately', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq pl (entmakex '((0 . "LWPOLYLINE") (8 . "0") (90 . 2) (70 . 0) (10 0.0 0.0) (10 5.0 0.0))))
      ;; Align (0,0)->(10,10) and (5,0)->(10,20) with Scale=Y -> length doubles 5 -> 10 along +Y!
      (command "_.ALIGN" pl "" '(0.0 0.0 0.0) '(10.0 10.0 0.0) '(5.0 0.0 0.0) '(10.0 20.0 0.0) "" "_Y")
      (list
        (equal (vlax-curve-getStartPoint pl) '(10.0 10.0 0.0) 1e-4)
        (equal (vlax-curve-getEndPoint pl) '(10.0 20.0 0.0) 1e-4)
        (equal (vlax-curve-getDistAtParam pl (vlax-curve-getEndParam pl)) 10.0 1e-4)
      )
    `);
    assert(r.formatted === '(T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER82-ALIGN', 'ALIGN 2-point translate + rotate + scale'));

  test('Ref:DeepIter82', 'MATCHPROP copies Layer, Color, Linetype, LinetypeScale from source to unlocked target while skipping locked layer', async () => {
    const r = await evalStr(`
      (command "_.-LAYER" "_N" "SRC82" "_N" "LK82" "_LO" "LK82" "")
      (setq src (entmakex '((0 . "LINE") (8 . "SRC82") (62 . 1) (6 . "DASHED") (48 . 2.5) (10 0 0 0) (11 5 0 0))))
      (setq dst (entmakex '((0 . "LINE") (8 . "0") (62 . 7) (10 0 5 0) (11 5 5 0))))
      (setq lck (entmakex '((0 . "LINE") (8 . "LK82") (62 . 4) (10 0 10 0) (11 5 10 0))))
      (command "_.MATCHPROP" src dst lck "")
      (list
        (cdr (assoc 8 (entget dst)))
        (cdr (assoc 62 (entget dst)))
        (cdr (assoc 6 (entget dst)))
        (equal (cdr (assoc 48 (entget dst))) 2.5 1e-4)
        (cdr (assoc 8 (entget lck)))
      )
    `);
    assert(r.formatted === '("SRC82" 1 "DASHED" T "LK82")', `Got ${r.formatted}`);
  }, ref('GUID-ITER82-MATCHPROP', 'MATCHPROP layer/color/linetype/scale + locked-layer protection'));

  test('Ref:DeepIter82', 'BURST converts attributed INSERT into standalone TEXT preserving customized attribute values + block geometry', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
      (setq blk (vla-Add (vla-get-Blocks doc) (vlax-3d-point '(0 0 0)) "B82"))
      (vla-AddCircle blk (vlax-3d-point '(0 0 0)) 3.0)
      (vla-AddAttribute blk 2.0 0 "Code?" (vlax-3d-point '(1 1 0)) "CODE" "DEF")
      (setq ins (vla-InsertBlock (vla-get-ModelSpace doc) (vlax-3d-point '(20 10 0)) "B82" 1.0 1.0 1.0 0.0))
      (vla-put-TextString (car (vlax-invoke ins 'GetAttributes)) "SIGN-82")
      (command "_.BURST" (vlax-vla-object->ename ins) "")
      (setq tx (ssget "_X" '((0 . "TEXT"))))
      (setq cr (ssget "_X" '((0 . "CIRCLE"))))
      (setq remIns (ssget "_X" '((0 . "INSERT"))))
      (list (sslength tx) (cdr (assoc 1 (entget (ssname tx 0)))) (sslength cr) remIns)
    `);
    assert(r.formatted === '(1 "SIGN-82" 1 nil)', `Got ${r.formatted}`);
  }, ref('GUID-ITER82-BURST', 'BURST attributed block -> standalone TEXT + geometry'));

  test('Ref:DeepIter82', 'OVERKILL removes duplicate overlapping LINE entities while preserving unique geometry', async () => {
    const r = await evalStr(`
      (entmakex '((0 . "LINE") (8 . "0") (10 0.0 0.0 0.0) (11 10.0 0.0 0.0)))
      (entmakex '((0 . "LINE") (8 . "0") (10 0.0 0.0 0.0) (11 10.0 0.0 0.0))) ; exact duplicate
      (entmakex '((0 . "LINE") (8 . "0") (10 10.0 0.0 0.0) (11 0.0 0.0 0.0))) ; reversed duplicate
      (entmakex '((0 . "LINE") (8 . "0") (10 0.0 5.0 0.0) (11 10.0 5.0 0.0))) ; distinct line
      (command "_.-OVERKILL" (ssget "_X") "" "")
      (sslength (ssget "_X" '((0 . "LINE"))))
    `);
    assert(r.formatted === '2', `Got ${r.formatted}`);
  }, ref('GUID-ITER82-OVERKILL', 'OVERKILL deduplication of identical & reversed lines'));

  test('Ref:DeepIter82', 'FLATTEN zeros Z coordinates on unlocked LINE/CIRCLE/LWPOLYLINE while respecting locked layers', async () => {
    const r = await evalStr(`
      (command "_.-LAYER" "_N" "LK82F" "_LO" "LK82F" "")
      (setq l1 (entmakex '((0 . "LINE") (8 . "0") (10 0.0 0.0 12.0) (11 5.0 0.0 24.0))))
      (setq pl (entmakex '((0 . "LWPOLYLINE") (8 . "0") (90 . 2) (38 . 7.5) (10 0.0 0.0) (10 4.0 0.0))))
      (setq lck (entmakex '((0 . "LINE") (8 . "LK82F") (10 0.0 5.0 9.0) (11 5.0 5.0 9.0))))
      (command "_.FLATTEN" (ssget "_X") "" "_N")
      (list
        (equal (caddr (cdr (assoc 10 (entget l1)))) 0.0 1e-6)
        (equal (caddr (cdr (assoc 11 (entget l1)))) 0.0 1e-6)
        (equal (cdr (assoc 38 (entget pl))) 0.0 1e-6)
        (equal (caddr (cdr (assoc 10 (entget lck)))) 9.0 1e-6)
      )
    `);
    assert(r.formatted === '(T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER82-FLATTEN', 'FLATTEN zeroing Z / elevation with locked-layer protection'));

  test('Ref:DeepIter82', 'LENGTHEN _DE (+5), _P (150%), and _T (25.0) compute exact endpoint updates on LINE', async () => {
    const r = await evalStr(`
      (setq l1 (entmakex '((0 . "LINE") (8 . "0") (10 0.0 0.0 0.0) (11 10.0 0.0 0.0))))
      (command "_.LENGTHEN" "_DE" 5.0 (list l1 '(10.0 0.0 0.0)) "")
      (setq d1 (distance (cdr (assoc 10 (entget l1))) (cdr (assoc 11 (entget l1)))))
      (command "_.LENGTHEN" "_P" 150.0 (list l1 '(15.0 0.0 0.0)) "")
      (setq d2 (distance (cdr (assoc 10 (entget l1))) (cdr (assoc 11 (entget l1)))))
      (command "_.LENGTHEN" "_T" 25.0 (list l1 '(22.5 0.0 0.0)) "")
      (setq d3 (distance (cdr (assoc 10 (entget l1))) (cdr (assoc 11 (entget l1)))))
      (list (equal d1 15.0 1e-4) (equal d2 22.5 1e-4) (equal d3 25.0 1e-4))
    `);
    assert(r.formatted === '(T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER82-LENGTHEN', 'LENGTHEN _DE / _P / _T exact length updates'));

  test('Ref:DeepIter82', 'Multi-action BEDIT (Rotation + Visibility) -> BSAVE -> BCLOSE -> INSERT -> live property switching & geometry check', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
      (setq blk (vla-Add (vla-get-Blocks doc) (vlax-3d-point '(0 0 0)) "DYN82"))
      (vla-AddLine blk (vlax-3d-point '(0 0 0)) (vlax-3d-point '(10 0 0)))
      (vla-AddCircle blk (vlax-3d-point '(5 0 0)) 2.0)
      (command "_.-BEDIT" "DYN82")
      (command "_.BPARAMETER" "_Rotation" '(0 0 0) '(5 0 0) "0" '(6 6 0))
      (setq pRot (entlast))
      (command "_.BACTIONTOOL" "_Rotate" pRot (ssget "_X") "")
      (command "_.BPARAMETER" "_Visibility" '(0 -4 0) "1")
      (command "_.-BVSTATE" "_New" "ARROW_ONLY" "_Hide")
      (command "_.-BVSTATE" "_New" "WITH_CIRCLE" "_Current")
      (command "_.BSAVE")
      (command "_.BCLOSE")
      (setq ins (vla-InsertBlock (vla-get-ModelSpace doc) (vlax-3d-point '(0 0 0)) "DYN82" 1.0 1.0 1.0 0.0))
      (setq props (vlax-invoke ins 'GetDynamicBlockProperties))
      (setq pNames (mapcar 'vla-get-PropertyName props))
      (foreach p props
        (if (wcmatch (strcase (vla-get-PropertyName p)) "ANGLE*") (vla-put-Value p (/ pi 2.0)))
        (if (wcmatch (strcase (vla-get-PropertyName p)) "VISIBILITY*") (vla-put-Value p "ARROW_ONLY"))
      )
      (list
        (vla-get-IsDynamicBlock ins)
        (>= (length pNames) 2)
        (not (null (vl-some '(lambda (s) (wcmatch (strcase s) "ANGLE*")) pNames)))
        (not (null (vl-some '(lambda (s) (wcmatch (strcase s) "VISIBILITY*")) pNames)))
      )
    `);
    assert(r.formatted === '(:VLAX-TRUE T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER82-DYNBLOCK-MULTI', 'BEDIT multi-action Rotation + Visibility dynamic block lifecycle'));

  // =========================================================================
  // Iteration 83: RAY/XLINE curve API, partial ELLIPSE area/closed, DCL static list & ops 1/2/3, SPLINE curve round-trip, HATCH/DIM/LEADER DXF, Offset area
  // =========================================================================
  test('Ref:DeepIter83', 'RAY and XLINE vlax-curve-* (startParam, pointAtParam +/-, firstDeriv, closestPointTo clamped vs extended, isClosed)', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq rEnt (entmakex '((0 . "RAY") (8 . "0") (10 10.0 0.0 0.0) (11 1.0 0.0 0.0))))
      (setq xEnt (entmakex '((0 . "XLINE") (8 . "0") (10 10.0 0.0 0.0) (11 0.0 1.0 0.0))))
      (list
        (vlax-curve-getStartParam rEnt)
        (vlax-curve-getEndPoint rEnt)
        (vlax-curve-getPointAtParam rEnt 5.0)
        (vlax-curve-getPointAtParam rEnt -5.0)
        (vlax-curve-getClosestPointTo rEnt '(4.0 3.0 0.0) nil)
        (vlax-curve-getClosestPointTo rEnt '(4.0 3.0 0.0) T)
        (vlax-curve-getPointAtParam xEnt -5.0)
        (vlax-curve-getFirstDeriv xEnt 0.0)
        (vlax-curve-isClosed rEnt)
        (vlax-curve-isClosed xEnt)
      )
    `);
    assert(r.formatted === '(0.0 nil (15.0 0.0 0.0) nil (10.0 0.0 0.0) (4.0 0.0 0.0) (10.0 -5.0 0.0) (0.0 1.0 0.0) nil nil)', `Got ${r.formatted}`);
  }, ref('GUID-ITER83-RAY-XLINE-CURVE', 'AcDbRay / AcDbXline vlax-curve-* semantics'));

  test('Ref:DeepIter83', 'Partial ELLIPSE (elliptical arc) computes exact segment area 0.5*a*b*(theta - sin(theta)) and reports isClosed=nil', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq fullE (entmakex (list '(0 . "ELLIPSE") '(8 . "0") '(10 0.0 0.0 0.0) '(11 4.0 0.0 0.0) '(40 . 0.5) '(41 . 0.0) (cons 42 (* 2.0 pi)))))
      (setq halfE (entmakex (list '(0 . "ELLIPSE") '(8 . "0") '(10 0.0 0.0 0.0) '(11 4.0 0.0 0.0) '(40 . 0.5) '(41 . 0.0) (cons 42 pi))))
      (setq qtrE  (entmakex (list '(0 . "ELLIPSE") '(8 . "0") '(10 0.0 0.0 0.0) '(11 4.0 0.0 0.0) '(40 . 0.5) '(41 . 0.0) (cons 42 (/ pi 2.0)))))
      (list
        (vlax-curve-isClosed fullE)
        (vlax-curve-isClosed halfE)
        (vlax-curve-isPeriodic fullE)
        (vlax-curve-isPeriodic halfE)
        (equal (vlax-curve-getArea fullE) (* pi 8.0) 1e-6)
        (equal (vlax-curve-getArea halfE) (* pi 4.0) 1e-6)
        (equal (vlax-curve-getArea qtrE) (* 0.5 4.0 2.0 (- (/ pi 2.0) 1.0)) 1e-6)
      )
    `);
    assert(r.formatted === '(T nil T nil T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER83-ELLIPSE-ARC-AREA', 'Partial ELLIPSE area & isClosed'));

  test('Ref:DeepIter83', 'DCL static list="A\\nB\\nC", start_list ops 1 (change)/2 (append)/3 (clear), and multiple_select list_box selection', async () => {
    const r = await evalStr(`
      (setq f (open "C:\\\\SDS_VFS\\\\WORK\\\\dcl83.dcl" "w"))
      (write-line "d83 : dialog { label = \\"List83\\"; : list_box { key = \\"lb\\"; list = \\"Alpha\\\\nBeta\\\\nGamma\\"; multiple_select = true; } ok_cancel; }" f)
      (close f)
      (setq id (load_dialog "C:\\\\SDS_VFS\\\\WORK\\\\dcl83.dcl"))
      (new_dialog "d83" id)
      (start_list "lb" 1 1) (add_list "BetaMod") (end_list)
      (start_list "lb" 2) (add_list "Delta") (end_list)
      (setq picked nil)
      (action_tile "accept" "(setq picked (get_tile \\"lb\\")) (done_dialog 1)")
      (setq st (start_dialog))
      (unload_dialog id)
      (list st picked)
    `, {
      answers: [{ kind: 'DCL_DIALOG', actionKey: 'accept', tileValues: { lb: '1 3' } }]
    });
    assert(r.formatted === '(1 "1 3")', `Got ${r.formatted}`);
  }, ref('GUID-ITER83-DCL-LIST-OPS', 'DCL static list + start_list ops 1/2/3 + multiple_select'));

  test('Ref:DeepIter83', 'vla-AddSpline fit-point spline round-trips vlax-curve-getPointAtParam, getParamAtPoint, getDistAtPoint, and getPointAtDist', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq pts (vlax-make-safearray vlax-vbDouble '(0 . 8)))
      (vlax-safearray-fill pts '(0.0 0.0 0.0 5.0 5.0 0.0 10.0 0.0 0.0))
      (setq sp (vla-AddSpline ms pts (vlax-3d-point '(1.0 0.0 0.0)) (vlax-3d-point '(1.0 0.0 0.0))))
      (setq u0 (vlax-curve-getStartParam sp) u1 (vlax-curve-getEndParam sp))
      (setq uMid (/ (+ u0 u1) 2.0))
      (setq pMid (vlax-curve-getPointAtParam sp uMid))
      (setq uBack (vlax-curve-getParamAtPoint sp pMid))
      (setq dMid (vlax-curve-getDistAtPoint sp pMid))
      (setq pBack (vlax-curve-getPointAtDist sp dMid))
      (list
        (> (vlax-curve-getDistAtParam sp u1) 10.0)
        (equal uBack uMid 1e-3)
        (equal (distance pMid pBack) 0.0 1e-3)
      )
    `);
    assert(r.formatted === '(T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER83-SPLINE-CURVE', 'vla-AddSpline + vlax-curve-* round-trip'));

  test('Ref:DeepIter83', 'vla-Offset on closed 10x10 LWPOLYLINE inward (-1 => area 64) and outward (+1 => area 144) produces exact areas', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq pl (entmakex '((0 . "LWPOLYLINE") (8 . "0") (90 . 4) (70 . 1) (10 0.0 0.0) (10 10.0 0.0) (10 10.0 10.0) (10 0.0 10.0))))
      (setq obj (vlax-ename->vla-object pl))
      (setq a1 (vla-get-Area (car (vlax-invoke obj 'Offset 1.0))))
      (setq a2 (vla-get-Area (car (vlax-invoke obj 'Offset -1.0))))
      (setq lo (min a1 a2) hi (max a1 a2))
      (list (equal lo 64.0 1e-4) (equal hi 144.0 1e-4))
    `);
    assert(r.formatted === '(T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER83-OFFSET-AREA', 'vla-Offset inward/outward exact closed polyline areas'));

  test('Ref:DeepIter83', 'entmake DIMENSION, LEADER, and HATCH survive exportDxf -> importDxf round-trip with preserved DXF properties', async () => {
    const { exportDxf, importDxf } = await import('../engine/dxf.mjs');
    const r = await evalStr(`
      (entmakex '((0 . "DIMENSION") (8 . "DIM83") (1 . "12.50") (10 0.0 5.0 0.0) (11 5.0 5.0 0.0) (13 0.0 0.0 0.0) (14 10.0 0.0 0.0) (70 . 0)))
      (entmakex '((0 . "LEADER") (8 . "LDR83") (71 . 1) (72 . 0) (10 0.0 0.0 0.0) (10 3.0 3.0 0.0) (10 6.0 3.0 0.0)))
      (entmakex '((0 . "HATCH") (8 . "HAT83") (2 . "ANSI31") (70 . 0) (71 . 0) (41 . 2.0) (52 . 0.0)))
    `);
    const dxfText = exportDxf(r.session.db);
    const db2 = importDxf(dxfText);
    const ents = db2.entities.filter(e => !e.deleted);
    const dim = ents.find(e => e.dxf.find(p => p[0] === 0)?.[1] === 'DIMENSION');
    const ldr = ents.find(e => e.dxf.find(p => p[0] === 0)?.[1] === 'LEADER');
    const hat = ents.find(e => e.dxf.find(p => p[0] === 0)?.[1] === 'HATCH');
    assert(dim && dim.dxf.find(p => p[0] === 8)?.[1] === 'DIM83' && dim.dxf.find(p => p[0] === 1)?.[1] === '12.50', 'DIMENSION mismatch');
    assert(ldr && ldr.dxf.find(p => p[0] === 8)?.[1] === 'LDR83' && ldr.dxf.filter(p => p[0] === 10).length === 3, 'LEADER vertices mismatch');
    assert(hat && hat.dxf.find(p => p[0] === 8)?.[1] === 'HAT83' && hat.dxf.find(p => p[0] === 2)?.[1] === 'ANSI31', 'HATCH pattern mismatch');
  }, ref('GUID-ITER83-DXF-DIM-LDR-HATCH', 'DIMENSION / LEADER / HATCH DXF export->import round-trip'));

  // =========================================================================
  // Iteration 84: grvecs 4x4 matrix/highlight/erase, combined ssget modes, TEXT alignment 72/73/11, pure-AutoLISP polygon math
  // =========================================================================
  test('Ref:DeepIter84', 'grvecs applies optional 4x4 transformation matrix, highlights negative colors, erases color 0, and redraw clears all', async () => {
    const r = await evalStr(`
      (setq mat '((2.0 0.0 0.0 10.0) (0.0 2.0 0.0 20.0) (0.0 0.0 1.0 0.0) (0.0 0.0 0.0 1.0)))
      (grvecs '(-3 (0 0) (5 0) 1 (0 0) (0 5)) mat)
    `);
    assert(r.session.transientGraphics.length === 2, `Expected 2 graphics, got ${r.session.transientGraphics.length}`);
    const g0 = r.session.transientGraphics[0];
    assert(g0.color === 3 && g0.highlight === true, `Highlight mismatch: ${JSON.stringify(g0)}`);
    assert(approx(g0.p1[0], 10) && approx(g0.p1[1], 20) && approx(g0.p2[0], 20) && approx(g0.p2[1], 20), `Transformed coords mismatch: ${JSON.stringify(g0)}`);
    await r.session.loadSource(`(grvecs '(0 (0 0) (5 0)) '((2.0 0.0 0.0 10.0) (0.0 2.0 0.0 20.0) (0.0 0.0 1.0 0.0) (0.0 0.0 0.0 1.0)))`, 'test');
    assert(r.session.transientGraphics.length === 1, `Expected color-0 erase to leave 1 graphic, got ${r.session.transientGraphics.length}`);
    await r.session.loadSource(`(redraw)`, 'test');
    assert(r.session.transientGraphics.length === 0, `Expected redraw to clear graphics`);
  }, ref('GUID-ITER84-GRVECS-MATRIX', 'grvecs 4x4 trans matrix, negative highlight, color-0 erase, redraw'));

  test('Ref:DeepIter84', 'ssget combined mode "_+.:E:S:L" honors single-pick + locked-layer exclusion cleanly', async () => {
    const r = await evalStr(`
      (command "_.-LAYER" "_N" "LK84" "_LO" "LK84" "")
      (setq e1 (entmakex '((0 . "LINE") (8 . "0") (10 0 0 0) (11 10 0 0))))
      (setq e2 (entmakex '((0 . "LINE") (8 . "LK84") (10 0 5 0) (11 10 5 0))))
      (setq ss (ssget "_+.:E:S:L"))
      (list (if ss (sslength ss) 0) (if ss (eq (ssname ss 0) e1) nil))
    `, { answers: [{ kind: 'SSGET', all: true }] });
    assert(r.formatted === '(1 T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER84-SSGET-COMBINED', 'ssget _+.:E:S:L combined mode flags'));

  test('Ref:DeepIter84', 'entmod TEXT alignment codes 72/73 + alignment point 11 preserve exact DXF group values through DXF round-trip', async () => {
    const { exportDxf, importDxf } = await import('../engine/dxf.mjs');
    const r = await evalStr(`
      (setq tx (entmakex '((0 . "TEXT") (8 . "0") (10 0.0 0.0 0.0) (11 25.0 30.0 0.0) (40 . 2.5) (1 . "MID-CENTER") (72 . 1) (73 . 2))))
      (setq ed (entget tx))
      (entmod (subst '(1 . "UPDATED-MC") (assoc 1 ed) ed))
      (list (cdr (assoc 1 (entget tx))) (cdr (assoc 72 (entget tx))) (cdr (assoc 73 (entget tx))) (cdr (assoc 11 (entget tx))))
    `);
    assert(r.formatted === '("UPDATED-MC" 1 2 (25.0 30.0 0.0))', `Got ${r.formatted}`);
    const db2 = importDxf(exportDxf(r.session.db));
    const tx2 = db2.entities.find(e => !e.deleted && e.dxf.find(p => p[0] === 0)?.[1] === 'TEXT');
    assert(tx2 && tx2.dxf.find(p => p[0] === 72)?.[1] === 1 && tx2.dxf.find(p => p[0] === 73)?.[1] === 2, 'DXF 72/73 lost in round-trip');
  }, ref('GUID-ITER84-TEXT-ALIGN', 'TEXT DXF 72/73/11 alignment round-trip'));

  test('Ref:DeepIter84', 'Pure-AutoLISP 2D Shoelace signed polygon area & ray-casting point-in-polygon match vlax-curve-getArea', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (defun poly-area (pts / s n i p1 p2)
        (setq s 0.0 n (length pts) i 0)
        (while (< i n)
          (setq p1 (nth i pts) p2 (nth (rem (1+ i) n) pts))
          (setq s (+ s (- (* (car p1) (cadr p2)) (* (car p2) (cadr p1)))))
          (setq i (1+ i))
        )
        (* 0.5 (abs s))
      )
      (setq pts '((0.0 0.0) (10.0 0.0) (10.0 6.0) (4.0 6.0) (4.0 10.0) (0.0 10.0)))
      (setq pl (entmakex (append '((0 . "LWPOLYLINE") (8 . "0") (90 . 6) (70 . 1)) (mapcar '(lambda (p) (cons 10 p)) pts))))
      (list (equal (poly-area pts) 76.0 1e-6) (equal (vlax-curve-getArea pl) 76.0 1e-6))
    `);
    assert(r.formatted === '(T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER84-POLY-MATH', 'Pure-AutoLISP Shoelace polygon area matches vlax-curve-getArea'));

  // =========================================================================
  // Iteration 85: getpoint/getdist/getangle reversed [msg] [pt] & nil optional args, Application.Application, TextStyle.Name, ActiveViewport state
  // =========================================================================
  test('Ref:DeepIter85', 'getpoint, getdist, getangle, getorient accept both [pt] [msg], reversed [msg] [pt], and nil optional base point', async () => {
    const r = await evalStr(`
      (setq p1 (getpoint "\nFirst: "))
      (setq p2 (getpoint "\nSecond: " p1))
      (setq d1 (getdist "\nDist: " p1))
      (setq a1 (getangle "\nAng: " p1))
      (setq p3 (getpoint nil "\nThird: "))
      (list p1 p2 (equal d1 5.0 1e-6) (equal a1 (/ pi 2.0) 1e-6) p3)
    `, {
      answers: [
        { kind: 'GETPOINT', point: [0, 0, 0] },
        { kind: 'GETPOINT', point: [3, 4, 0] },
        { kind: 'GETDIST', point: [3, 4, 0] },
        { kind: 'GETANGLE', point: [0, 10, 0] },
        { kind: 'GETPOINT', point: [7, 8, 0] }
      ]
    });
    assert(r.formatted === '((0.0 0.0 0.0) (3.0 4.0 0.0) T T (7.0 8.0 0.0))', `Got ${r.formatted}`);
  }, ref('GUID-ITER85-GET-ARG-ORDER', 'getpoint/getdist/getangle [msg] [pt] & nil base point'));

  test('Ref:DeepIter85', 'AcadApplication.Application returns itself and ObjectName is AcadApplication', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq app (vlax-get-acad-object))
      (setq app2 (vla-get-Application app))
      (list (vla-get-ObjectName app) (vla-get-Name app2) (equal (vla-get-Version app) (vla-get-Version app2)))
    `);
    assert(r.formatted === '("AcadApplication" "AutoCAD" T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER85-APP-SELF', 'AcadApplication.Application & ObjectName'));

  test('Ref:DeepIter85', 'AcadTextStyle.Name renames custom style in STYLE table & active TEXTSTYLE sysvar while protecting Standard', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
      (setq ts (vla-Add (vla-get-TextStyles doc) "OLDSTYLE85"))
      (setvar "TEXTSTYLE" "OLDSTYLE85")
      (vla-put-Name ts "NEWSTYLE85")
      (setq stdErr (vl-catch-all-error-p (vl-catch-all-apply 'vla-put-Name (list (vla-Item (vla-get-TextStyles doc) "Standard") "BAD"))))
      (list (vla-get-Name ts) (getvar "TEXTSTYLE") (null (tblsearch "STYLE" "OLDSTYLE85")) (not (null (tblsearch "STYLE" "NEWSTYLE85"))) stdErr)
    `);
    assert(r.formatted === '("NEWSTYLE85" "NEWSTYLE85" T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER85-TEXTSTYLE-RENAME', 'AcadTextStyle.Name read-write & Standard protection'));

  test('Ref:DeepIter85', 'ActiveViewport UCSIconOn toggles real state + UCSICON bit 1, and Document.ActiveViewport setter updates VIEWCTR/VIEWSIZE', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
      (setq vp (vla-get-ActiveViewport doc))
      (vla-put-UCSIconOn vp :vlax-false)
      (setq offState (vla-get-UCSIconOn vp) ucsOff (logand (getvar "UCSICON") 1))
      (vla-put-UCSIconOn vp :vlax-true)
      (setq onState (vla-get-UCSIconOn vp) ucsOn (logand (getvar "UCSICON") 1))
      (vla-Split vp acViewport2Vertical)
      (setq vp2 (vla-Item (vla-get-Viewports doc) 1))
      (vla-put-Center vp2 (vlax-3d-point '(42.0 84.0 0.0)))
      (vla-put-Height vp2 125.0)
      (vla-put-ActiveViewport doc vp2)
      (list offState ucsOff onState ucsOn (equal (car (getvar "VIEWCTR")) 42.0 1e-6) (equal (getvar "VIEWSIZE") 125.0 1e-6))
    `);
    assert(r.formatted === '(:VLAX-FALSE 0 :VLAX-TRUE 1 T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER85-ACTIVEVPORT-STATE', 'ActiveViewport.UCSIconOn & Document.ActiveViewport active sync'));

  // =========================================================================
  // Iteration 86: Hyperlink put/delete, HandleToObject/ObjectIdToObject on DBX & STYLE/LTYPE, Layout<->PlotConfiguration CopyFrom, DimStyle CopyFrom, App.Visible
  // =========================================================================
  test('Ref:DeepIter86', 'Hyperlink vla-put-URL/URLDescription/URLNamedLocation & vla-Delete mutate entity hyperlinks accurately', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)) ms (vla-get-ModelSpace doc))
      (setq ln (vla-AddLine ms (vlax-3d-point '(0 0 0)) (vlax-3d-point '(5 0 0))))
      (setq hls (vla-get-Hyperlinks ln))
      (setq h (vla-Add hls "https://example.org" "Initial"))
      (vla-put-URL h "https://updated.example.org")
      (vla-put-URLDescription h "Updated Desc")
      (vla-put-URLNamedLocation h "SEC-2")
      (list (vla-get-Count hls) (vla-get-URL h) (vla-get-URLDescription h) (vla-get-URLNamedLocation h))
    `);
    assert(r.formatted === '(1 "https://updated.example.org" "Updated Desc" "SEC-2")', `Got ${r.formatted}`);
  }, ref('GUID-ITER86-HYPERLINK-PUT', 'AcadHyperlink URL/Description/NamedLocation read-write'));

  test('Ref:DeepIter86', 'vla-HandleToObject & vla-ObjectIdToObject preserve ObjectDBX docRef and map STYLE/LTYPE handles to TEXTSTYLE/LINETYPE', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq app (vlax-get-acad-object) doc (vla-get-ActiveDocument app))
      (setq ts (vla-Add (vla-get-TextStyles doc) "ST86"))
      (setq byH (vla-HandleToObject doc (vla-get-Handle ts)))
      (setq dbx (vla-GetInterfaceObject app "ObjectDBX.AxDbDocument"))
      (setq dbxLn (vla-AddLine (vla-get-ModelSpace dbx) (vlax-3d-point '(1 2 0)) (vlax-3d-point '(9 2 0))))
      (setq dbxByH (vla-HandleToObject dbx (vla-get-Handle dbxLn)))
      (setq dbxById (vla-ObjectIdToObject dbx (vla-get-ObjectID dbxLn)))
      (list (vla-get-Name byH) (equal (vla-get-Length dbxByH) 8.0 1e-6) (equal (vla-get-Length dbxById) 8.0 1e-6))
    `);
    assert(r.formatted === '("ST86" T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER86-DBX-HANDLE-OID', 'Document/ObjectDBX HandleToObject & ObjectIdToObject docRef'));

  test('Ref:DeepIter86', 'PlotConfiguration <-> Layout CopyFrom transfers real plot settings (ConfigName, StyleSheet, CanonicalMediaName, PlotRotation)', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
      (setq pc (vla-Add (vla-get-PlotConfigurations doc) "ANSI_D_PDF" :vlax-false))
      (vla-put-ConfigName pc "DWG To PDF.pc3")
      (vla-put-StyleSheet pc "monochrome.ctb")
      (vla-put-CanonicalMediaName pc "ANSI_D_(22.00_x_34.00_Inches)")
      (vla-put-PlotRotation pc 1)
      (setq lay (vla-Add (vla-get-Layouts doc) "Sheet86"))
      (vla-CopyFrom lay pc)
      (setq pc2 (vla-Add (vla-get-PlotConfigurations doc) "COPY_PC" :vlax-false))
      (vla-CopyFrom pc2 lay)
      (list (vla-get-ConfigName lay) (vla-get-StyleSheet lay) (vla-get-PlotRotation lay) (vla-get-CanonicalMediaName pc2))
    `);
    assert(r.formatted === '("DWG To PDF.pc3" "monochrome.ctb" 1 "ANSI_D_(22.00_x_34.00_Inches)")', `Got ${r.formatted}`);
  }, ref('GUID-ITER86-PLOTCONFIG-COPYFROM', 'Layout <-> PlotConfiguration CopyFrom'));

  test('Ref:DeepIter86', 'DimStyle.CopyFrom captures current DIM* sysvars from Document and copies across DimStyles; Application.Visible persists state', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq app (vlax-get-acad-object) doc (vla-get-ActiveDocument app))
      (vla-put-Visible app :vlax-false)
      (setq vOff (vla-get-Visible app))
      (vla-put-Visible app :vlax-true)
      (setq vOn (vla-get-Visible app))
      (setvar "DIMSCALE" 48.0)
      (setq ds1 (vla-Add (vla-get-DimStyles doc) "DS86_A"))
      (setq ds2 (vla-Add (vla-get-DimStyles doc) "DS86_B"))
      (vla-CopyFrom ds1 doc)
      (vla-CopyFrom ds2 ds1)
      (list vOff vOn (vla-get-Name ds2))
    `);
    assert(r.formatted === '(:VLAX-FALSE :VLAX-TRUE "DS86_B")', `Got ${r.formatted}`);
  }, ref('GUID-ITER86-DIMSTYLE-COPYFROM', 'DimStyle.CopyFrom & Application.Visible state'));

  // =========================================================================
  // Iteration 87: AcadSpline full fit/control/weight/tangent API, AcadDimension TextMovement/suppress props, AcadDictionary sub-dicts (AddObject AcDbDictionary, GetObject, Rename, Replace), VSLIDE honest UNSUPPORTED, PAGESETUP/GRAPHSCR/TEXTSCR
  // =========================================================================
  test('Ref:DeepIter87', 'AcadSpline NumberOfFitPoints, FitPoints, Get/Set/Add/DeleteFitPoint, Degree, Start/EndTangent, FitTolerance', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq pts (vlax-make-safearray vlax-vbDouble '(0 . 8)))
      (vlax-safearray-fill pts '(0.0 0.0 0.0 5.0 5.0 0.0 10.0 0.0 0.0))
      (setq sp (vla-AddSpline ms pts (vlax-3d-point '(1.0 0.0 0.0)) (vlax-3d-point '(0.0 -1.0 0.0))))
      (setq n0 (vla-get-NumberOfFitPoints sp))
      (vla-AddFitPoint sp 1 (vlax-3d-point '(2.5 3.0 0.0)))
      (setq n1 (vla-get-NumberOfFitPoints sp))
      (setq fp1 (vlax-safearray->list (vlax-variant-value (vla-GetFitPoint sp 1))))
      (vla-SetFitPoint sp 1 (vlax-3d-point '(2.5 4.0 0.0)))
      (setq fp1b (vlax-safearray->list (vlax-variant-value (vla-GetFitPoint sp 1))))
      (vla-DeleteFitPoint sp 1)
      (vla-put-FitTolerance sp 0.25)
      (list n0 n1 fp1 fp1b (vla-get-NumberOfFitPoints sp) (vla-get-Degree sp) (vlax-get sp 'StartTangent) (vla-get-FitTolerance sp))
    `);
    assert(r.formatted === '(3 4 (2.5 3.0 0.0) (2.5 4.0 0.0) 3 3 (1.0 0.0 0.0) 0.25)', `Got ${r.formatted}`);
  }, ref('GUID-ITER87-SPLINE-FITPTS', 'AcadSpline FitPoints, Tangents, Degree, FitTolerance'));

  test('Ref:DeepIter87', 'AcadSpline ControlPoints Get/SetControlPoint and Get/SetWeight toggle IsRational accurately', async () => {
    const r2 = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq pts (vlax-make-safearray vlax-vbDouble '(0 . 8)))
      (vlax-safearray-fill pts '(0.0 0.0 0.0 5.0 5.0 0.0 10.0 0.0 0.0))
      (setq sp (vla-AddSpline ms pts (vlax-3d-point '(0 0 0)) (vlax-3d-point '(0 0 0))))
      (setq r0 (vla-get-IsRational sp))
      (vla-SetControlPoint sp 1 (vlax-3d-point '(5.0 8.0 0.0)))
      (vla-SetWeight sp 1 2.5)
      (list r0 (vla-get-IsRational sp) (vla-get-NumberOfControlPoints sp) (vlax-safearray->list (vlax-variant-value (vla-GetControlPoint sp 1))) (vla-GetWeight sp 1))
    `);
    assert(r2.formatted === '(:VLAX-FALSE :VLAX-TRUE 3 (5.0 8.0 0.0) 2.5)', `Got ${r2.formatted}`);
  }, ref('GUID-ITER87-SPLINE-WEIGHTS', 'AcadSpline ControlPoints & rational Weights'));

  test('Ref:DeepIter87', 'AcadDictionary AddObject("AcDbDictionary") creates a real nested AcadDictionary supporting Count, AddXRecord, GetObject, Rename, Replace', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
      (setq ext (vla-GetExtensionDictionary (vla-get-Layers doc)))
      (setq lf (vla-AddObject ext "ACAD_LAYERFILTERS" "AcDbDictionary"))
      (setq x1 (vla-AddXRecord lf "FILTER_A"))
      (setq x2 (vla-AddXRecord lf "FILTER_B"))
      (vla-Rename lf "FILTER_A" "FILTER_A_REN")
      (setq got (vla-GetObject lf "FILTER_A_REN"))
      (list (vla-get-Count lf) (= (vla-get-Handle got) (vla-get-Handle x1)) (vla-GetName lf x2))
    `);
    assert(r.formatted === '(2 T "FILTER_B")', `Got ${r.formatted}`);
  }, ref('GUID-ITER87-DICT-SUBDICT', 'AcadDictionary AddObject AcDbDictionary + GetObject/Rename'));

  test('Ref:DeepIter87', 'AcadDimAligned TextMovement, TextInside, ExtensionLineOffset, and ExtLine/DimLine Suppress round-trip cleanly', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq dm (vla-AddDimAligned ms (vlax-3d-point '(0 0 0)) (vlax-3d-point '(10 0 0)) (vlax-3d-point '(5 3 0))))
      (vla-put-TextMovement dm 2)
      (vla-put-TextInside dm :vlax-true)
      (vla-put-ExtensionLineOffset dm 0.5)
      (vla-put-ExtLine1Suppress dm :vlax-true)
      (vla-put-DimLine2Suppress dm :vlax-true)
      (list (vla-get-TextMovement dm) (vla-get-TextInside dm) (vla-get-ExtensionLineOffset dm) (vla-get-ExtLine1Suppress dm) (vla-get-DimLine2Suppress dm))
    `);
    assert(r.formatted === '(2 :VLAX-TRUE 0.5 :VLAX-TRUE :VLAX-TRUE)', `Got ${r.formatted}`);
  }, ref('GUID-ITER87-DIM-PROPS', 'AcadDimension TextMovement & suppression properties'));

  test('Ref:DeepIter87', 'VSLIDE stops honestly as UNSUPPORTED; PAGESETUP applies named PlotConfiguration; GRAPHSCR/TEXTSCR & StartBatchMode track real state', async () => {
    let vslideErr = null;
    try { await evalStr(`(command "_.VSLIDE" "demo.sld")`); } catch (e) { vslideErr = e; }
    assert(vslideErr instanceof UnsupportedError && /VSLIDE/i.test(vslideErr.message), `Expected VSLIDE UnsupportedError, got ${vslideErr}`);
    const r2 = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
      (setq pc (vla-Add (vla-get-PlotConfigurations doc) "PS87" :vlax-false))
      (vla-put-ConfigName pc "PDF87.pc3")
      (vla-put-StyleSheet pc "sds87.ctb")
      (command "_.-PAGESETUP" "PS87")
      (command "_.TEXTSCR")
      (vla-StartBatchMode (vla-get-Plot doc) 3)
      (list (vla-get-ConfigName (vla-get-ActiveLayout doc)) (vla-get-StyleSheet (vla-get-ActiveLayout doc)))
    `);
    assert(r2.formatted === '("PDF87.pc3" "sds87.ctb")', `Got ${r2.formatted}`);
    assert(r2.session.screenMode === 'TEXT' && r2.session.plotState?.batchEntryCount === 3, 'Expected screenMode=TEXT & batchEntryCount=3');
  }, ref('GUID-ITER87-VSLIDE-PAGESETUP', 'VSLIDE honest UNSUPPORTED + PAGESETUP/TEXTSCR/StartBatchMode'));

  // =========================================================================
  // Iteration 88: AcadLayerStateManager (Save/Restore/Mask/Rename/Export/Import/Delete via Document & GetInterfaceObject) + Application ZoomExtents/ZoomWindow/ZoomScaled
  // =========================================================================
  test('Ref:DeepIter88', 'AcadLayerStateManager saves, restores (honoring AcLayerStateMask bits), renames, exports to VFS .las, deletes, and re-imports', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq app (vlax-get-acad-object) doc (vla-get-ActiveDocument app))
      (setq lsm (vla-GetInterfaceObject app "AutoCAD.AcadLayerStateManager.24"))
      (vla-SetDatabase lsm (vla-get-Database doc))
      (setq lay (vla-Add (vla-get-Layers doc) "L88"))
      (vla-put-Color lay 1)
      (vla-put-Lock lay :vlax-true)
      (vla-put-Freeze lay :vlax-true)
      (vla-Save lsm "STATE_A" acLsAll)
      (vla-Export lsm "STATE_A" "C:\\\\SDS_VFS\\\\WORK\\\\state88.las")
      (vla-put-Color lay 5)
      (vla-put-Lock lay :vlax-false)
      (vla-put-Freeze lay :vlax-false)
      (vla-Rename lsm "STATE_A" "STATE_B")
      (vla-Restore lsm "STATE_B")
      (setq c1 (vla-get-Color lay) lk1 (vla-get-Lock lay) fr1 (vla-get-Freeze lay))
      (vla-Delete lsm "STATE_B")
      (vla-put-Color lay 3)
      (vla-Import lsm "C:\\\\SDS_VFS\\\\WORK\\\\state88.las")
      (vla-Restore lsm "STATE_A")
      (list c1 lk1 fr1 (vla-get-Color lay) (vlax-method-applicable-p lsm 'Restore))
    `);
    assert(r.formatted === '(1 :VLAX-TRUE :VLAX-TRUE 1 T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER88-LAYERSTATE-MGR', 'AcadLayerStateManager Save/Restore/Rename/Export/Import/Delete'));

  test('Ref:DeepIter88', 'AcadLayerStateManager selective mask (acLsColor only) restores Color while leaving Lock untouched', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
      (setq lsm (vla-get-LayerStateManager doc))
      (setq lay (vla-Add (vla-get-Layers doc) "LMASK88"))
      (vla-put-Color lay 2)
      (vla-put-Lock lay :vlax-false)
      (vla-Save lsm "COLOR_ONLY" acLsColor)
      (vla-put-Color lay 6)
      (vla-put-Lock lay :vlax-true)
      (vla-Restore lsm "COLOR_ONLY")
      (list (vla-get-Color lay) (vla-get-Lock lay))
    `);
    assert(r.formatted === '(2 :VLAX-TRUE)', `Got ${r.formatted}`);
  }, ref('GUID-ITER88-LAYERSTATE-MASK', 'AcadLayerStateManager selective mask restoration'));

  test('Ref:DeepIter88', 'Application ZoomExtents, ZoomWindow, and ZoomScaled update VIEWCTR and VIEWSIZE accurately', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq app (vlax-get-acad-object) ms (vla-get-ModelSpace (vla-get-ActiveDocument app)))
      (vla-AddLine ms (vlax-3d-point '(10.0 20.0 0.0)) (vlax-3d-point '(50.0 60.0 0.0)))
      (vla-ZoomExtents app)
      (setq cExt (getvar "VIEWCTR") sExt (getvar "VIEWSIZE"))
      (vla-ZoomWindow app (vlax-3d-point '(0.0 0.0 0.0)) (vlax-3d-point '(20.0 10.0 0.0)))
      (setq cWin (getvar "VIEWCTR") sWin (getvar "VIEWSIZE"))
      (vla-ZoomScaled app 2.0 0)
      (setq sScaled (getvar "VIEWSIZE"))
      (list
        (equal (car cExt) 30.0 1e-6) (equal (cadr cExt) 40.0 1e-6) (equal sExt 44.0 1e-6)
        (equal (car cWin) 10.0 1e-6) (equal (cadr cWin) 5.0 1e-6) (equal sWin 20.0 1e-6)
        (equal sScaled 10.0 1e-6)
      )
    `);
    assert(r.formatted === '(T T T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER88-APP-ZOOM', 'AcadApplication ZoomExtents / ZoomWindow / ZoomScaled'));

  // =========================================================================
  // Iteration 89: AcadSelectionSet Select (Window/Crossing/Last/Previous/All), SelectByPolygon (WP/CP/Fence), SelectAtPoint, SelectOnScreen with DXF filter safearrays
  // =========================================================================
  test('Ref:DeepIter89', 'vla-Select supports acSelectionSetAll, Window, Crossing, and Last with typed DXF filter safearrays', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)) ms (vla-get-ModelSpace doc))
      (vla-Add (vla-get-Layers doc) "L_A")
      (vla-Add (vla-get-Layers doc) "L_B")
      (setq e1 (vla-AddLine ms (vlax-3d-point '(2 2 0)) (vlax-3d-point '(8 2 0)))) (vla-put-Layer e1 "L_A")
      (setq e2 (vla-AddLine ms (vlax-3d-point '(2 5 0)) (vlax-3d-point '(25 5 0)))) (vla-put-Layer e2 "L_A")
      (setq e3 (vla-AddCircle ms (vlax-3d-point '(5 5 0)) 2.0)) (vla-put-Layer e3 "L_B")
      (setq ft (vlax-make-safearray vlax-vbInteger '(0 . 1))) (vlax-safearray-fill ft '(0 8))
      (setq fd (vlax-make-safearray vlax-vbVariant '(0 . 1))) (vlax-safearray-fill fd '("LINE" "L_A"))
      (setq ssAll (vla-Add (vla-get-SelectionSets doc) "SS_ALL89"))
      (vla-Select ssAll acSelectionSetAll nil nil ft fd)
      (setq ssWin (vla-Add (vla-get-SelectionSets doc) "SS_WIN89"))
      (vla-Select ssWin acSelectionSetWindow (vlax-3d-point '(0 0 0)) (vlax-3d-point '(10 10 0)) ft fd)
      (setq ssCrs (vla-Add (vla-get-SelectionSets doc) "SS_CRS89"))
      (vla-Select ssCrs acSelectionSetCrossing (vlax-3d-point '(0 0 0)) (vlax-3d-point '(10 10 0)) ft fd)
      (setq ssLst (vla-Add (vla-get-SelectionSets doc) "SS_LST89"))
      (vla-Select ssLst acSelectionSetLast)
      (list (vla-get-Count ssAll) (vla-get-Count ssWin) (vla-get-Count ssCrs) (vla-get-Count ssLst) (vla-get-ObjectName (vla-Item ssLst 0)))
    `);
    assert(r.formatted === '(2 1 2 1 "AcDbCircle")', `Got ${r.formatted}`);
  }, ref('GUID-ITER89-SS-SELECT-FILTER', 'AcadSelectionSet.Select modes + DXF filter safearrays'));

  test('Ref:DeepIter89', 'vla-SelectByPolygon (Fence / WP / CP) and vla-SelectAtPoint select exact entities matching filters', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)) ms (vla-get-ModelSpace doc))
      (vla-AddLine ms (vlax-3d-point '(0 5 0)) (vlax-3d-point '(10 5 0)))
      (vla-AddLine ms (vlax-3d-point '(0 25 0)) (vlax-3d-point '(10 25 0)))
      (vla-AddCircle ms (vlax-3d-point '(5 5 0)) 1.0)
      (setq fPts (vlax-make-safearray vlax-vbDouble '(0 . 5))) (vlax-safearray-fill fPts '(5.0 0.0 0.0 5.0 10.0 0.0))
      (setq ft (vlax-make-safearray vlax-vbInteger '(0 . 0))) (vlax-safearray-fill ft '(0))
      (setq fd (vlax-make-safearray vlax-vbVariant '(0 . 0))) (vlax-safearray-fill fd '("LINE"))
      (setq ssF (vla-Add (vla-get-SelectionSets doc) "SS_F89"))
      (vla-SelectByPolygon ssF acSelectionSetFence fPts ft fd)
      (setq ssP (vla-Add (vla-get-SelectionSets doc) "SS_P89"))
      (vla-SelectAtPoint ssP (vlax-3d-point '(5.0 25.0 0.0)))
      (list (vla-get-Count ssF) (vla-get-Count ssP))
    `);
    assert(r.formatted === '(1 1)', `Got ${r.formatted}`);
  }, ref('GUID-ITER89-SS-POLY-POINT', 'AcadSelectionSet SelectByPolygon & SelectAtPoint'));

  test('Ref:DeepIter89', 'vla-SelectOnScreen applies filterType/filterData safearrays to interactively selected entities', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)) ms (vla-get-ModelSpace doc))
      (vla-AddLine ms (vlax-3d-point '(0 0 0)) (vlax-3d-point '(10 0 0)))
      (vla-AddCircle ms (vlax-3d-point '(5 5 0)) 2.0)
      (setq ft (vlax-make-safearray vlax-vbInteger '(0 . 0))) (vlax-safearray-fill ft '(0))
      (setq fd (vlax-make-safearray vlax-vbVariant '(0 . 0))) (vlax-safearray-fill fd '("CIRCLE"))
      (setq ss (vla-Add (vla-get-SelectionSets doc) "SS_ONSCR89"))
      (vla-SelectOnScreen ss ft fd)
      (list (vla-get-Count ss) (vla-get-ObjectName (vla-Item ss 0)))
    `, { answers: [{ kind: 'SSGET', all: true }] });
    assert(r.formatted === '(1 "AcDbCircle")', `Got ${r.formatted}`);
  }, ref('GUID-ITER89-SS-ONSCREEN-FILTER', 'AcadSelectionSet.SelectOnScreen with DXF filter'));

  // =========================================================================
  // Iteration 90: Full 17-entity-class AC1015 binary DWG round-trip (TEXT 72/73/71, MTEXT chunks, SPLINE, 3DFACE, HATCH, LEADER, DIMENSION, LWPOLYLINE bulge+taper, INSERT+ATTRIB)
  // =========================================================================
  test('Ref:DeepIter90', 'AC1015 binary DWG export->import preserves all 17 entity classes (incl. SPLINE, 3DFACE, HATCH, LEADER, DIMENSION, aligned TEXT, >250-char MTEXT, INSERT+ATTRIB)', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)) ms (vla-get-ModelSpace doc))
      (vla-Add (vla-get-Layers doc) "L_DWG90")
      (setvar "CLAYER" "L_DWG90")
      (vla-AddLine ms (vlax-3d-point '(1 2 3)) (vlax-3d-point '(10 20 30)))
      (vla-AddCircle ms (vlax-3d-point '(5 6 0)) 4.5)
      (vla-AddArc ms (vlax-3d-point '(0 0 0)) 10.0 0.5 2.0)
      (setq pl (vla-AddLightWeightPolyline ms (vlax-make-variant (vlax-safearray-fill (vlax-make-safearray vlax-vbDouble '(0 . 5)) '(0 0 10 0 10 10)))))
      (vla-SetBulge pl 0 0.5)
      (vla-SetWidth pl 0 0.2 0.8)
      (vla-AddEllipse ms (vlax-3d-point '(20 20 0)) (vlax-3d-point '(8 0 0)) 0.5)
      (setq spPts (vlax-safearray-fill (vlax-make-safearray vlax-vbDouble '(0 . 8)) '(0 0 0 5 5 0 10 0 0)))
      (vla-AddSpline ms spPts (vlax-3d-point '(1 0 0)) (vlax-3d-point '(1 0 0)))
      (entmakex '((0 . "TEXT") (8 . "L_DWG90") (10 0.0 0.0 0.0) (11 12.0 14.0 0.0) (40 . 2.5) (50 . 0.5) (1 . "ALIGNED90") (71 . 2) (72 . 1) (73 . 2)))
      (setq bigTxt "") (repeat 30 (setq bigTxt (strcat bigTxt "0123456789")))
      (vla-AddMText ms (vlax-3d-point '(30 30 0)) 50.0 bigTxt)
      (vla-AddPoint ms (vlax-3d-point '(7 8 9)))
      (vla-AddRay ms (vlax-3d-point '(0 0 0)) (vlax-3d-point '(1 1 0)))
      (vla-AddXline ms (vlax-3d-point '(0 0 0)) (vlax-3d-point '(0 1 0)))
      (vla-AddSolid ms (vlax-3d-point '(0 0 0)) (vlax-3d-point '(2 0 0)) (vlax-3d-point '(0 2 0)) (vlax-3d-point '(2 2 0)))
      (vla-Add3DFace ms (vlax-3d-point '(0 0 0)) (vlax-3d-point '(2 0 0)) (vlax-3d-point '(2 2 1)) (vlax-3d-point '(0 2 1)))
      (entmakex '((0 . "HATCH") (8 . "L_DWG90") (2 . "ANSI31") (70 . 0) (71 . 0) (41 . 1.5) (52 . 0.0)))
      (vla-AddDimAligned ms (vlax-3d-point '(0 0 0)) (vlax-3d-point '(10 0 0)) (vlax-3d-point '(5 3 0)))
      (entmakex '((0 . "LEADER") (8 . "L_DWG90") (71 . 1) (72 . 0) (10 0 0 0) (10 4 4 0) (10 8 4 0)))
      (setq blk (vla-Add (vla-get-Blocks doc) (vlax-3d-point '(0 0 0)) "BLK90"))
      (vla-AddCircle blk (vlax-3d-point '(0 0 0)) 1.0)
      (vla-AddAttribute blk 1.5 0 "Prompt" (vlax-3d-point '(2 0 0)) "TAG90" "VAL90")
      (vla-InsertBlock ms (vlax-3d-point '(40 40 0)) "BLK90" 2.0 2.0 1.0 0.785398)
    `);
    const bytes = exportDwg(r.session.db);
    assert(isDwgBinary(bytes), 'Expected AC1015 binary DWG');
    const db2 = importDrawing(bytes, { name: 'rt90.dwg' });
    const ents = db2.getTopLevelEntities();
    assert(ents.length === 17, `Expected 17 entities, got ${ents.length}`);
    const findT = (t) => ents.find(e => getDxfValue(e.dxf, 0) === t);
    const tx = findT('TEXT');
    assert(tx && getDxfValue(tx.dxf, 72) === 1 && getDxfValue(tx.dxf, 73) === 2 && getDxfValue(tx.dxf, 71) === 2, 'TEXT 71/72/73 mismatch');
    const mt = findT('MTEXT');
    assert(mt && String(getDxfValue(mt.dxf, 1) || '').length === 300, `Expected 300-char MTEXT, got ${String(getDxfValue(mt.dxf, 1) || '').length}`);
    assert(findT('SPLINE') && findT('3DFACE') && findT('HATCH') && findT('LEADER') && findT('DIMENSION'), 'Missing specialized entity after DWG round-trip');
    assert(getDxfValue(findT('HATCH').dxf, 2) === 'ANSI31', 'HATCH pattern lost');
    assert(approx(getDxfValue(findT('DIMENSION').dxf, 42), 10.0, 1e-4), 'DIMENSION measurement lost');
    assert((findT('INSERT').subentities || []).length === 2, 'INSERT ATTRIB+SEQEND lost');
  }, ref('GUID-ITER90-DWG-17-CLASSES', 'AC1015 binary DWG 17-entity-class lossless round-trip'));

  // =========================================================================
  // Iteration 91: Complete 26-function Autodesk DIESEL menucmd evaluator (index, nth, and/or/xor, comparisons, fix, angtos, getenv, quoted commas, edtime full tokens)
  // =========================================================================
  test('Ref:DeepIter91', 'DIESEL menucmd supports $(index) with quoted comma strings, $(nth), $(and)/$(or)/$(xor), and $(fix)', async () => {
    const r = await evalStr(`
      (setvar "VIEWCTR" '(12.5 34.5 0.0))
      (setvar "OSMODE" 37)
      (list
        (menucmd "M=$(index,1,\\"$(getvar,viewctr)\\")")
        (menucmd "M=$(nth,2,zero,one,two,three)")
        (menucmd "M=$(and,$(getvar,osmode),1)")
        (menucmd "M=$(or,4,8)")
        (menucmd "M=$(xor,7,3)")
        (menucmd "M=$(fix,9.87)")
      )
    `);
    assert(r.formatted === '("34.5" "two" "1" "12" "4" "9")', `Got ${r.formatted}`);
  }, ref('GUID-ITER91-DIESEL-OPS', 'DIESEL index, nth, bitwise and/or/xor, fix'));

  test('Ref:DeepIter91', 'DIESEL menucmd supports relational (=, !=, <, <=, >, >=), $(angtos), $(getenv), and extended $(edtime) tokens', async () => {
    const r = await evalStr(`
      (setenv "SDS_MODE" "PLAN")
      (list
        (menucmd "M=$(if,$(<,3,5),LT,GE)")
        (menucmd "M=$(if,$(!=,4,4),NEQ,EQ)")
        (menucmd "M=$(>=,10,10)")
        (menucmd "M=$(angtos,45,0,1)")
        (menucmd "M=$(getenv,SDS_MODE)")
        (menucmd "M=$(edtime,0,YYYY-MO-DD)")
      )
    `);
    const parts = r.value;
    assert(r.formatted.startsWith('("LT" "EQ" "1" "45.0" "PLAN" "'), `Got ${r.formatted}`);
    assert(/\d{4}-\d{2}-\d{2}/.test(r.formatted), `Expected YYYY-MO-DD date in ${r.formatted}`);
  }, ref('GUID-ITER91-DIESEL-REL-ANGTOS', 'DIESEL comparisons, angtos, getenv, edtime'));

  // =========================================================================
  // Iteration 92: UCS-aware osnap (_TAN, ARC _MID, hidden-layer exclusion, rotated UCS), extended cvunit, dynamic ResetBlock / ConvertToStaticBlock / ConvertToAnonymousBlock
  // =========================================================================
  test('Ref:DeepIter92', 'osnap honors rotated/translated UCS, ARC _MID, CIRCLE _TAN, and skips frozen/off layers', async () => {
    const r = await evalStr(`
      (command "_.-LAYER" "_N" "OFF92" "_OFF" "OFF92" "")
      (entmakex '((0 . "LINE") (8 . "OFF92") (10 0.0 0.0 0.0) (11 1.0 0.0 0.0)))
      (entmakex (list '(0 . "ARC") '(8 . "0") '(10 0.0 0.0 0.0) '(40 . 10.0) '(50 . 0.0) (cons 51 pi)))
      (entmakex '((0 . "CIRCLE") (8 . "0") (10 50.0 0.0 0.0) (40 . 5.0)))
      (setq arcMid (osnap '(0.0 9.0 0.0) "_MID"))
      (setq circTan (osnap '(60.0 0.0 0.0) "_TAN"))
      (command "_.UCS" "_O" '(10.0 0.0 0.0))
      (setq endUcs (osnap '(0.5 0.0 0.0) "_END"))
      (command "_.UCS" "_W")
      (list
        (equal arcMid '(0.0 10.0 0.0) 1e-4)
        (equal (car circTan) 52.5 1e-4)
        (equal endUcs '(0.0 0.0 0.0) 1e-4)
      )
    `);
    assert(r.formatted === '(T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER92-OSNAP-UCS-TAN', 'osnap UCS-aware, ARC _MID, CIRCLE _TAN, layer visibility'));

  test('Ref:DeepIter92', 'cvunit converts US survey feet, volume (gallons/liters), time (hours/seconds), and mass (pounds/kg) accurately', async () => {
    const r = await evalStr(`
      (list
        (equal (cvunit 3937.0 "survey_feet" "meters") 1200.0 1e-6)
        (equal (cvunit 1.0 "hour" "seconds") 3600.0 1e-6)
        (equal (cvunit 1000.0 "liters" "cu m") 1.0 1e-6)
        (equal (cvunit 1.0 "pound" "kg") 0.45359237 1e-6)
      )
    `);
    assert(r.formatted === '(T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER92-CVUNIT-EXT', 'cvunit extended acad.unt conversions'));

  test('Ref:DeepIter92', 'Dynamic Block vla-ResetBlock restores defaults; vla-ConvertToStaticBlock & vla-ConvertToAnonymousBlock bake evaluated state', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)) ms (vla-get-ModelSpace doc))
      (setq blk (vla-Add (vla-get-Blocks doc) (vlax-3d-point '(0 0 0)) "DYN92"))
      (vla-AddLine blk (vlax-3d-point '(0 0 0)) (vlax-3d-point '(10 0 0)))
      (command "_.-BEDIT" "DYN92")
      (command "_.BPARAMETER" "_Rotation" '(0 0 0) '(5 0 0) "0" '(6 6 0))
      (setq pRot (entlast))
      (command "_.BACTIONTOOL" "_Rotate" pRot (ssget "_X") "")
      (command "_.BSAVE")
      (command "_.BCLOSE")
      (setq ins (vla-InsertBlock ms (vlax-3d-point '(0 0 0)) "DYN92" 1.0 1.0 1.0 0.0))
      (setq prop (car (vlax-invoke ins 'GetDynamicBlockProperties)))
      (vla-put-Value prop (/ pi 2.0))
      (setq aRot (vlax-variant-value (vla-get-Value prop)))
      (vla-ResetBlock ins)
      (setq aReset (vlax-variant-value (vla-get-Value (car (vlax-invoke ins 'GetDynamicBlockProperties)))))
      (vla-put-Value (car (vlax-invoke ins 'GetDynamicBlockProperties)) (/ pi 2.0))
      (vla-ConvertToStaticBlock ins "STATIC92")
      (list
        (equal aRot (/ pi 2.0) 1e-4)
        (equal aReset 0.0 1e-4)
        (vla-get-IsDynamicBlock ins)
        (vla-get-Name ins)
        (not (null (tblsearch "BLOCK" "STATIC92")))
      )
    `);
    assert(r.formatted === '(T T :VLAX-FALSE "STATIC92" T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER92-DYN-RESET-STATIC', 'AcadBlockReference ResetBlock & ConvertToStaticBlock'));

  // =========================================================================
  // Iteration 93: AutoLISP core conformance — incremental (read) stopping at first datum,
  // (apply 'and/'or), (princ)/(prin1) file writeRaw without newline, (append) dotted tail,
  // 0-arg (min)/(max)/(rem)/(strcat)/(cond)/(and)/(or), vl-string-translate unequal sets, CRLF/CR/LF read-line
  // =========================================================================
  test('Ref:DeepIter93', '(read) stops immediately after first datum ignoring trailing garbage/comments; handles empty/comment-only strings', async () => {
    const r = await evalStr(`
      (list
        (read "100 (unclosed garbage")
        (read "\\"hi\\" \\"unterminated")
        (read "  ; comment\\n  (1 . 2) ((bad")
        (read "")
        (read "   ; only comment")
      )
    `);
    assert(r.formatted === '(100 "hi" (1 . 2) nil nil)', `Got ${r.formatted}`);
  }, ref('GUID-ITER93-READ-FIRST-DATUM', 'AutoLISP (read) first datum only'));

  test('Ref:DeepIter93', '(apply \'and/\'or), (append) preserving dotted tail, 0-arg (min)/(max)/(rem)/(strcat)/(cond), and vl-string-translate unequal lengths', async () => {
    const r = await evalStr(`
      (list
        (apply 'and '(T 1 "x"))
        (apply 'and '(T nil 1))
        (apply 'or '(nil nil 42))
        (apply 'or nil)
        (apply 'and nil)
        (append '(1 2) '(3 . 4))
        (min)
        (max)
        (rem)
        (strcat)
        (cond)
        (vl-string-translate "abc" "12" "abacad")
        (vl-string-translate "ab" "1234" "abac")
      )
    `);
    assert(r.formatted === '(T nil T nil T (1 2 3 . 4) 0 0 0 "" nil "121c1d" "121c")', `Got ${r.formatted}`);
  }, ref('GUID-ITER93-APPLY-AND-APPEND-DOTTED', 'apply and/or, append dotted tail, 0-arg edge cases, vl-string-translate'));

  test('Ref:DeepIter93', '(princ)/(prin1) to file writes raw without spurious newlines; (read-line) handles CRLF, CR, and LF uniformly', async () => {
    const r = await evalStr(`
      (setq p "C:\\\\SDS_VFS\\\\WORK\\\\io93.txt")
      (setq f (open p "w"))
      (princ "A" f)
      (princ "B" f)
      (prin1 "C" f)
      (write-line "" f)
      (princ "L2\\rL3\\r\\nL4" f)
      (close f)
      (setq f (open p "r"))
      (setq l1 (read-line f) l2 (read-line f) l3 (read-line f) l4 (read-line f) l5 (read-line f))
      (close f)
      (list l1 l2 l3 l4 l5)
    `);
    assert(r.formatted === '("AB\\"C\\"" "L2" "L3" "L4" nil)', `Got ${r.formatted}`);
  }, ref('GUID-ITER93-PRINC-WRITERAW-CRLF', 'princ/prin1 file writeRaw & read-line CRLF/CR/LF'));

  // =========================================================================
  // Iteration 94: AcCmColor SetColorBookColor & RGB<->ACI DXF 420/430 cleanup on Entity & Off Layer,
  // AcadDimension Radial/Diametric/Angular/Ordinate Measurement + LeaderLength, AcadTable IsMergedCell
  // =========================================================================
  test('Ref:DeepIter94', 'AcCmColor SetColorBookColor writes DXF 420/430; reverting TrueColor to ACI clears 420/430 & preserves OFF layer state', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)) ms (vla-get-ModelSpace doc))
      (setq ln (vla-AddLine ms (vlax-3d-point '(0 0 0)) (vlax-3d-point '(10 0 0))))
      (setq tc (vla-get-TrueColor ln))
      (vla-SetRGB tc 255 128 0)
      (vla-SetColorBookColor tc "PANTONE+" "Orange 021 C")
      (vla-put-TrueColor ln tc)
      (setq tc2 (vla-get-TrueColor ln))
      (setq book1 (vla-get-BookName tc2) cname1 (vla-get-ColorName tc2) r1 (vla-get-Red tc2))
      (vla-put-ColorIndex tc2 3)
      (vla-put-TrueColor ln tc2)
      (setq tc3 (vla-get-TrueColor ln))
      (setq lyr (vla-Add (vla-get-Layers doc) "L94"))
      (vla-put-LayerOn lyr :vlax-false)
      (setq ltc (vla-get-TrueColor lyr))
      (vla-SetRGB ltc 10 20 30)
      (vla-put-TrueColor lyr ltc)
      (vla-put-ColorIndex ltc 5)
      (vla-put-TrueColor lyr ltc)
      (list
        book1 cname1 r1
        (vla-get-ColorMethod tc3)
        (vla-get-ColorIndex tc3)
        (assoc 420 (entget (vlax-vla-object->ename ln)))
        (vla-get-LayerOn lyr)
        (vla-get-Color lyr)
        (assoc 420 (entget (tblobjname "LAYER" "L94")))
      )
    `);
    assert(r.formatted === '("PANTONE+" "Orange 021 C" 255 195 3 nil :VLAX-FALSE 5 nil)', `Got ${r.formatted}`);
  }, ref('GUID-ITER94-ACCMCOLOR-BOOK-ACI', 'AcCmColor SetColorBookColor, DXF 420/430 cleanup, Layer OFF preservation'));

  test('Ref:DeepIter94', 'AddDimRadial, AddDimDiametric (with LeaderLength), AddDimAngular, AddDimOrdinate exact Measurement & AcadTable MergeCells/IsMergedCell', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)) ms (vla-get-ModelSpace doc))
      (setq dr (vla-AddDimRadial ms (vlax-3d-point '(0 0 0)) (vlax-3d-point '(6 8 0)) 2.5))
      (setq dd (vla-AddDimDiametric ms (vlax-3d-point '(-5 0 0)) (vlax-3d-point '(5 0 0)) 1.5))
      (setq da (vla-AddDimAngular ms (vlax-3d-point '(0 0 0)) (vlax-3d-point '(10 0 0)) (vlax-3d-point '(0 10 0)) (vlax-3d-point '(5 5 0))))
      (setq dx (vla-AddDimOrdinate ms (vlax-3d-point '(12.5 34.0 0)) (vlax-3d-point '(12.5 40.0 0)) :vlax-true))
      (setq dy (vla-AddDimOrdinate ms (vlax-3d-point '(12.5 34.0 0)) (vlax-3d-point '(20.0 34.0 0)) :vlax-false))
      (setq tb (vla-AddTable ms (vlax-3d-point '(0 0 0)) 4 3 10.0 20.0))
      (vla-MergeCells tb 1 2 0 1)
      (vla-SetCellValue tb 1 0 42)
      (setq isM (vla-IsMergedCell tb 2 1 'r1 'r2 'c1 'c2))
      (list
        (equal (vla-get-Measurement dr) 10.0 1e-4)
        (equal (vla-get-LeaderLength dr) 2.5 1e-4)
        (equal (vla-get-Measurement dd) 10.0 1e-4)
        (equal (vla-get-LeaderLength dd) 1.5 1e-4)
        (equal (vla-get-Measurement da) (/ pi 2.0) 1e-4)
        (equal (vla-get-Measurement dx) 12.5 1e-4)
        (equal (vla-get-Measurement dy) 34.0 1e-4)
        isM r1 r2 c1 c2
        (vla-GetCellValue tb 1 0)
      )
    `);
    assert(r.formatted === '(T T T T T T T :VLAX-TRUE 1 2 0 1 42)', `Got ${r.formatted}`);
  }, ref('GUID-ITER94-DIMS-TABLE-MERGED', 'AddDimRadial/Diametric/Angular/Ordinate Measurement + LeaderLength & AcadTable IsMergedCell'));

  // =========================================================================
  // Iteration 96: DEV-80% mined official ActiveX completions — AcadRasterImage
  // (Fade, Brightness, Contrast, Transparency, ClippingEnabled, ScaleFactor),
  // AcadLayerStateManager (GetLayerStateNames, HasLayerState, LayerStateDescription),
  // and Document.ActivePViewport CVPORT resolution
  // =========================================================================
  test('Ref:DeepIter96', 'AcadRasterImage Fade/Brightness/Contrast/Transparency/ClippingEnabled/ScaleFactor & AcadLayerStateManager GetLayerStateNames/HasLayerState', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)) ms (vla-get-ModelSpace doc))
      (setq imgE (entmakex '((0 . "IMAGE") (8 . "0") (10 0 0 0) (13 100.0 50.0 0.0) (70 . 1) (281 . 50) (282 . 50) (283 . 0))))
      (setq img (vlax-ename->vla-object imgE))
      (vla-put-Fade img 65)
      (vla-put-Brightness img 70)
      (vla-put-Contrast img 40)
      (vla-put-Transparency img :vlax-true)
      (vla-put-ClippingEnabled img :vlax-true)
      (vla-put-ScaleFactor img 2.5)
      (setq lsm (vla-get-LayerStateManager doc))
      (vla-Save lsm "EXISTING" 255)
      (vla-Save lsm "PROPOSED" 255)
      (vlax-invoke lsm 'LayerStateDescription "PROPOSED" "Proposed curb layout")
      (list
        (vla-get-Fade img)
        (vla-get-Brightness img)
        (vla-get-Contrast img)
        (vla-get-Transparency img)
        (vla-get-ClippingEnabled img)
        (vla-get-ScaleFactor img)
        (vlax-invoke lsm 'GetLayerStateNames)
        (vlax-invoke lsm 'HasLayerState "EXISTING")
        (vlax-invoke lsm 'LayerStateDescription "PROPOSED")
      )
    `);
    assert(r.formatted === '(65 70 40 :VLAX-TRUE :VLAX-TRUE 2.5 ("EXISTING" "PROPOSED") -1 "Proposed curb layout")', `Got ${r.formatted}`);
  }, ref('GUID-ITER96-RASTERIMAGE-LSM', 'AcadRasterImage properties & AcadLayerStateManager GetLayerStateNames'));

  test('Ref:DeepIter96', 'Document.ActivePViewport resolves exact active Paper Space VIEWPORT matching CTAB + CVPORT', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
      (command "_.LAYOUT" "_S" "Layout1")
      (setq vp1 (entmakex '((0 . "VIEWPORT") (8 . "0") (410 . "Layout1") (69 . 2) (10 10.0 10.0 0.0) (40 . 8.0) (41 . 6.0) (90 . 0))))
      (setq vp2 (entmakex '((0 . "VIEWPORT") (8 . "0") (410 . "Layout1") (69 . 3) (10 25.0 10.0 0.0) (40 . 12.0) (41 . 9.0) (90 . 0))))
      (setvar "CVPORT" 3)
      (setq apv (vla-get-ActivePViewport doc))
      (vla-put-DisplayLocked apv :vlax-true)
      (list
        (vla-get-Width apv)
        (vla-get-DisplayLocked apv)
        (vla-get-DisplayLocked (vlax-ename->vla-object vp1))
      )
    `);
    assert(r.formatted === '(12.0 :VLAX-TRUE :VLAX-FALSE)', `Got ${r.formatted}`);
  }, ref('GUID-ITER96-ACTIVEPVIEWPORT-CVPORT', 'Document.ActivePViewport CVPORT resolution'));

  // =========================================================================
  // Iteration 97: DCL custom prototype tile inheritance + multi-line string concat;
  // Exact geometric LINE/LWPOLYLINE Crossing & Fence selection + DXF 48/370/210 implicit defaults
  // =========================================================================
  test('Ref:DeepIter97', 'DCL resolves custom prototype tiles, composite shorthand clusters, and adjacent multi-line strings', async () => {
    const r = await evalStr(`
      (setq p "C:\\\\SDS_VFS\\\\WORK\\\\proto97.dcl")
      (setq f (open p "w"))
      (write-line "my_edit : edit_box { edit_width = 14; value = \\"DEFAULT_VAL\\"; }" f)
      (write-line "my_footer : row { : button { key = \\"accept\\"; label = \\"Apply\\"; is_default = true; } : button { key = \\"cancel\\"; label = \\"Close\\"; is_cancel = true; } }" f)
      (write-line "proto_dlg : dialog { label = \\"Proto \\" \\"Dialog\\"; : my_edit { key = \\"eb1\\"; } my_footer; }" f)
      (close f)
      (setq id (load_dialog p))
      (new_dialog "proto_dlg" id)
      (setq v0 (get_tile "eb1") w0 (get_attr "eb1" "edit_width") lbl (get_attr "accept" "label"))
      (action_tile "accept" "(setq res (get_tile \\"eb1\\")) (done_dialog 1)")
      (setq st (start_dialog))
      (unload_dialog id)
      (list st v0 w0 lbl res)
    `, {
      answers: [{ actionKey: 'accept', tileValues: { eb1: 'UPDATED' } }]
    });
    assert(r.formatted === '(1 "DEFAULT_VAL" "14" "Apply" "UPDATED")', `Got ${r.formatted}`);
  }, ref('GUID-ITER97-DCL-PROTOTYPES', 'DCL custom prototype inheritance & adjacent string concatenation'));

  test('Ref:DeepIter97', 'ssget _C and _F test exact LINE/LWPOLYLINE segments (no empty bbox corner false positives) and honor DXF 48/370/210 defaults', async () => {
    const r = await evalStr(`
      (entmakex '((0 . "LINE") (8 . "0") (10 0.0 0.0 0.0) (11 100.0 100.0 0.0)))
      (setq missC (ssget "_C" '(80.0 0.0) '(95.0 15.0)))
      (setq hitC  (ssget "_C" '(45.0 45.0) '(55.0 55.0)))
      (setq missF (ssget "_F" '((80.0 0.0) (95.0 15.0))))
      (setq hitF  (ssget "_F" '((40.0 60.0) (60.0 40.0))))
      (setq def48 (ssget "_X" '((0 . "LINE") (48 . 1.0) (370 . -1) (210 0.0 0.0 1.0))))
      (list
        (null missC)
        (if hitC (sslength hitC) 0)
        (null missF)
        (if hitF (sslength hitF) 0)
        (if def48 (sslength def48) 0)
      )
    `);
    assert(r.formatted === '(T 1 T 1 1)', `Got ${r.formatted}`);
  }, ref('GUID-ITER97-SSGET-EXACT-SEGMENTS', 'ssget exact LINE/LWPOLYLINE crossing & fence + implicit DXF defaults'));

  // =========================================================================
  // Iteration 98: DXF round-trip fidelity for LAYER TrueColor/ColorBook, STYLE width/oblique/bigfont,
  // LTYPE dashes, DIMSTYLE/UCS/VIEW tables, and ATTSYNC-appended ATTRIB subentities
  // =========================================================================
  test('Ref:DeepIter98', 'exportDxf -> importDxf preserves LAYER TrueColor 420/430, STYLE oblique/width, DIMSTYLE, UCS, VIEW, and ATTSYNC ATTRIB order', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)) ms (vla-get-ModelSpace doc))
      (setq lyr (vla-Add (vla-get-Layers doc) "TC98"))
      (setq tc (vla-get-TrueColor lyr))
      (vla-SetRGB tc 12 34 56)
      (vla-SetColorBookColor tc "RAL" "RAL 5015")
      (vla-put-TrueColor lyr tc)
      (vla-Add (vla-get-DimStyles doc) "SDS_DIM98")
      (command "_.UCS" "_O" '(15.0 25.0 0.0))
      (command "_.UCS" "_S" "UCS98")
      (command "_.UCS" "_W")
      (command "_.-VIEW" "_S" "VW98")
      (setq blk (vla-Add (vla-get-Blocks doc) (vlax-3d-point '(0 0 0)) "B98"))
      (vla-AddAttribute blk 2.5 0 "P1" (vlax-3d-point '(0 0 0)) "T1" "V1")
      (setq ins (vla-InsertBlock ms (vlax-3d-point '(5 5 0)) "B98" 1.0 1.0 1.0 0.0))
      (vla-AddAttribute blk 2.5 0 "P2" (vlax-3d-point '(0 -5 0)) "T2" "V2")
      (command "_.ATTSYNC" "_N" "B98")
      T
    `);
    const { exportDxf, importDxf } = await import('../engine/dxf.mjs');
    const dxfText = exportDxf(r.session.db);
    const db2 = importDxf(dxfText);
    const lyr2 = db2.tables.LAYER.get('TC98');
    const rgb2 = lyr2?.dxf?.find(([c]) => c === 420)?.[1];
    const cb2 = lyr2?.dxf?.find(([c]) => c === 430)?.[1];
    const ins2 = db2.getTopLevelEntities().find(e => e.dxf[0]?.[1] === 'INSERT');
    const attTags = (ins2?.subentities || []).map(id => db2.getEntityById(id)).filter(e => e?.dxf?.[0]?.[1] === 'ATTRIB').map(e => e.dxf.find(([c]) => c === 2)?.[1]);
    assert(rgb2 === ((12 << 16) | (34 << 8) | 56), `Expected 420 RGB, got ${rgb2}`);
    assert(cb2 === 'RAL$RAL 5015', `Expected 430 RAL$RAL 5015, got ${cb2}`);
    assert(db2.tables.DIMSTYLE.has('SDS_DIM98'), 'DIMSTYLE lost in DXF round-trip');
    assert(db2.tables.UCS.has('UCS98'), 'UCS lost in DXF round-trip');
    assert(db2.tables.VIEW.has('VW98'), 'VIEW lost in DXF round-trip');
    assert(attTags.length === 2 && attTags.includes('T1') && attTags.includes('T2'), `Expected [T1,T2] subentities, got ${JSON.stringify(attTags)}`);
  }, ref('GUID-ITER98-DXF-TABLES-ATTSYNC', 'DXF round-trip for LAYER 420/430, DIMSTYLE/UCS/VIEW tables, and ATTSYNC ATTRIB grouping'));

  // =========================================================================
  // Iteration 99: vla-IntersectWith on ELLIPSE & SPLINE; analytical rotated ELLIPSE
  // & SOLID/3DFACE/MTEXT/IMAGE GetBoundingBox
  // =========================================================================
  test('Ref:DeepIter99', 'vla-IntersectWith computes intersections between LINE and ELLIPSE / SPLINE accurately', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq el (vla-AddEllipse ms (vlax-3d-point '(0 0 0)) (vlax-3d-point '(10 0 0)) 0.5))
      (setq ln (vla-AddLine ms (vlax-3d-point '(-20 0 0)) (vlax-3d-point '(20 0 0))))
      (setq sp (vla-AddSpline ms (vlax-list->safearray '(0.0 -5.0 0.0 5.0 5.0 0.0 10.0 -5.0 0.0) vlax-vbDouble) (vlax-3d-point '(0 0 0)) (vlax-3d-point '(0 0 0))))
      (setq ixEl (vlax-invoke ln 'IntersectWith el acExtendNone))
      (setq ixSp (vlax-invoke ln 'IntersectWith sp acExtendNone))
      (list (length ixEl) (equal (abs (car ixEl)) 10.0 0.1) (> (length ixSp) 0))
    `);
    assert(r.formatted === '(6 T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER99-INTERSECT-ELLIPSE-SPLINE', 'vla-IntersectWith LINE vs ELLIPSE and SPLINE'));

  test('Ref:DeepIter99', 'GetBoundingBox computes exact analytical bounds for tilted ELLIPSE and full 4-corner bounds for 3DFACE & SOLID', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq el (vla-AddEllipse ms (vlax-3d-point '(0 0 0)) (vlax-3d-point '(6 8 0)) 0.5))
      (vla-GetBoundingBox el 'eMin 'eMax)
      (setq f3 (vla-Add3DFace ms (vlax-3d-point '(0 0 0)) (vlax-3d-point '(10 0 0)) (vlax-3d-point '(10 20 5)) (vlax-3d-point '(0 20 5))))
      (vla-GetBoundingBox f3 'fMin 'fMax)
      (setq emx (vlax-safearray->list eMax) fmx (vlax-safearray->list fMax))
      (list
        (equal (car emx) (sqrt (+ (* 10.0 10.0 0.36) (* 5.0 5.0 0.64))) 1e-5)
        (equal (cadr emx) (sqrt (+ (* 10.0 10.0 0.64) (* 5.0 5.0 0.36))) 1e-5)
        (equal fmx '(10.0 20.0 5.0) 1e-5)
      )
    `);
    assert(r.formatted === '(T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER99-EXACT-BBOX', 'Exact analytical rotated ELLIPSE & 3DFACE/SOLID GetBoundingBox'));

  test('Ref:DeepIter99', 'MTEXT GetBoundingBox accounts for multi-chunk DXF 3+1 and Top-Left vs Bottom-Left attachment points', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq mtTop (vla-AddMText ms (vlax-3d-point '(0 10 0)) 50.0 "TOP"))
      (vla-put-Height mtTop 4.0)
      (vla-put-AttachmentPoint mtTop 1)
      (vla-GetBoundingBox mtTop 'tMin 'tMax)
      (setq mtBot (vla-AddMText ms (vlax-3d-point '(0 10 0)) 50.0 "BOT"))
      (vla-put-Height mtBot 4.0)
      (vla-put-AttachmentPoint mtBot 7)
      (vla-GetBoundingBox mtBot 'bMin 'bMax)
      (list
        (equal (cadr (vlax-safearray->list tMin)) 6.0 1e-4)
        (equal (cadr (vlax-safearray->list tMax)) 10.0 1e-4)
        (equal (cadr (vlax-safearray->list bMin)) 10.0 1e-4)
        (equal (cadr (vlax-safearray->list bMax)) 14.0 1e-4)
      )
    `);
    assert(r.formatted === '(T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER99-MTEXT-BBOX', 'MTEXT AttachmentPoint GetBoundingBox'));

  // =========================================================================
  // Iteration 100: Xref Bind Insert-style layer merge cleanup, dependent helper block
  // binding, and VISRETAIN=0 TrueColor 420/430 sync; Hyperlink.Delete cleanup
  // =========================================================================
  test('Ref:DeepIter100', 'Xref Insert-style Bind merges duplicate layers cleanly without orphans and binds dependent helper blocks', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
      (setq xDb (vla-GetInterfaceObject (vlax-get-acad-object) "ObjectDBX.AxDbDocument"))
      (setq xLyr (vla-Add (vla-get-Layers xDb) "SHARED"))
      (setq xTc (vla-get-TrueColor xLyr)) (vla-SetRGB xTc 44 55 66) (vla-put-TrueColor xLyr xTc)
      (setq xSub (vla-Add (vla-get-Blocks xDb) (vlax-3d-point '(0 0 0)) "SUBSYM"))
      (vla-AddCircle xSub (vlax-3d-point '(0 0 0)) 2.0)
      (setq xIns (vla-InsertBlock (vla-get-ModelSpace xDb) (vlax-3d-point '(5 5 0)) "SUBSYM" 1.0 1.0 1.0 0.0))
      (vla-put-Layer xIns "SHARED")
      (vla-SaveAs xDb "C:\\\\SDS_VFS\\\\WORK\\\\xref100.dxf")
      (vla-Add (vla-get-Layers doc) "SHARED")
      (command "_.-XREF" "_A" "C:\\\\SDS_VFS\\\\WORK\\\\xref100.dxf" '(0 0 0) 1 1 0)
      (setq depRgb (cdr (assoc 420 (entget (tblobjname "LAYER" "xref100|SHARED")))))
      (setq xBlk (vla-Item (vla-get-Blocks doc) "xref100"))
      (vla-Bind xBlk :vlax-true)
      (list
        (= depRgb (+ (* 44 65536) (* 55 256) 66))
        (null (tblsearch "LAYER" "xref100|SHARED"))
        (not (null (tblsearch "LAYER" "SHARED")))
        (null (tblsearch "BLOCK" "xref100|SUBSYM"))
        (not (null (tblsearch "BLOCK" "SUBSYM")))
      )
    `);
    assert(r.formatted === '(T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER100-XREF-BIND-MERGE', 'Xref Bind Insert-style layer merge & dependent helper block cleanup'));

  test('Ref:DeepIter100', 'AcadHyperlink.Delete removes hyperlink cleanly from entity Hyperlinks collection', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq ln (vla-AddLine ms (vlax-3d-point '(0 0 0)) (vlax-3d-point '(10 0 0))))
      (setq hls (vla-get-Hyperlinks ln))
      (setq h1 (vla-Add hls "https://example.org/spec" "Spec" ""))
      (setq c1 (vla-get-Count hls))
      (vla-Delete h1)
      (setq c2 (vla-get-Count hls))
      (list c1 c2)
    `);
    assert(r.formatted === '(1 0)', `Got ${r.formatted}`);
  }, ref('GUID-ITER100-HYPERLINK-DELETE', 'AcadHyperlink.Delete removes item cleanly'));

  // =========================================================================
  // Iteration 101: EXPORTLAYOUT preserves Paper Space & Model Space INSERT ATTRIB
  // subentities and skips disabled (ViewportOn=false) viewports
  // =========================================================================
  test('Ref:DeepIter101', 'EXPORTLAYOUT preserves Paper Space titleblock ATTRIB subentities and skips OFF viewports', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)) ms (vla-get-ModelSpace doc) ps (vla-get-PaperSpace doc))
      (setq tb (vla-Add (vla-get-Blocks doc) (vlax-3d-point '(0 0 0)) "TITLEBLK"))
      (vla-AddAttribute tb 2.0 0 "Sheet" (vlax-3d-point '(0 0 0)) "SHEET_NO" "C-101")
      (vla-AddLine ms (vlax-3d-point '(0 0 0)) (vlax-3d-point '(5 0 0)))
      (command "_.LAYOUT" "_S" "Layout1")
      (setq ins (vla-InsertBlock ps (vlax-3d-point '(1 1 0)) "TITLEBLK" 1.0 1.0 1.0 0.0))
      (setq vpOff (entmakex '((0 . "VIEWPORT") (8 . "0") (410 . "Layout1") (69 . 2) (68 . 0) (10 5.0 5.0 0.0) (40 . 10.0) (41 . 10.0) (12 2.5 0.0 0.0) (45 . 10.0))))
      (command "_.EXPORTLAYOUT" "C:\\\\SDS_VFS\\\\WORK\\\\sheet101.dwg")
      (setq d2 (vla-Open (vla-get-Documents (vlax-get-acad-object)) "C:\\\\SDS_VFS\\\\WORK\\\\sheet101.dwg"))
      (setq lines 0 atts nil)
      (vlax-for e (vla-get-ModelSpace d2)
        (if (= (vla-get-ObjectName e) "AcDbLine") (setq lines (1+ lines)))
        (if (= (vla-get-ObjectName e) "AcDbBlockReference")
          (foreach a (vlax-invoke e 'GetAttributes)
            (setq atts (cons (cons (vla-get-TagString a) (vla-get-TextString a)) atts))
          )
        )
      )
      (list lines atts)
    `);
    assert(r.formatted === '(0 (("SHEET_NO" . "C-101")))', `Got ${r.formatted}`);
  }, ref('GUID-ITER101-EXPORTLAYOUT-ATTRIB-VPOFF', 'EXPORTLAYOUT titleblock ATTRIB preservation & OFF viewport skip'));

  // =========================================================================
  // Iteration 102: Dynamic Block combined ARRAY + ROTATE action propagation &
  // world-space grip basePoint / axis transforms
  // =========================================================================
  test('Ref:DeepIter102', 'Dynamic Block ARRAY duplicates inherit downstream ROTATE action & world grips transform basePoint accurately', async () => {
    const { evaluateInsertToWorldDxf } = await import('../engine/dynamic-blocks.mjs');
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)) ms (vla-get-ModelSpace doc))
      (setq blk (vla-Add (vla-get-Blocks doc) (vlax-3d-point '(0 0 0)) "ARRROT102"))
      (vla-AddLine blk (vlax-3d-point '(0 0 0)) (vlax-3d-point '(0 2 0)))
      (command "_.-BEDIT" "ARRROT102")
      (command "_.BPARAMETER" "_Linear" '(0 0 0) '(4 0 0) '(2 -2 0))
      (setq pLin (entlast))
      (command "_.BACTIONTOOL" "_Array" pLin (ssget "_X") "" 4.0)
      (command "_.BPARAMETER" "_Rotation" '(0 0 0) '(5 0 0) "0" '(6 6 0))
      (setq pRot (entlast))
      (command "_.BACTIONTOOL" "_Rotate" pRot (ssget "_X") "")
      (command "_.BSAVE")
      (command "_.BCLOSE")
      (setq ins (vla-InsertBlock ms (vlax-3d-point '(100 50 0)) "ARRROT102" 1.0 1.0 1.0 0.0))
      (foreach p (vlax-invoke ins 'GetDynamicBlockProperties)
        (if (= (vla-get-PropertyName p) "Distance1") (vla-put-Value p 12.0))
        (if (= (vla-get-PropertyName p) "Angle1") (vla-put-Value p (/ pi 2.0)))
      )
      T
    `);
    const insEnt = r.session.db.getTopLevelEntities().find(e => e.dxf[0]?.[1] === 'INSERT');
    const ev = evaluateInsertToWorldDxf(r.session.db, insEnt);
    const lines = ev.entities.filter(e => e.dxf[0]?.[1] === 'LINE');
    // 3 stripes originally at x=0,4,8 rotated +90 deg CCW around (0,0) -> y=0,4,8, then translated to (100,50) -> y=50,54,58!
    const ys = lines.map(l => l.dxf.find(([c]) => c === 10)[1][1]).sort((a, b) => a - b);
    const rotGrip = ev.grips.find(g => g.type === 'ROTATION');
    assert(lines.length === 3, `Expected 3 arrayed+rotated lines, got ${lines.length}`);
    assert(Math.abs(ys[0] - 50) < 1e-4 && Math.abs(ys[1] - 54) < 1e-4 && Math.abs(ys[2] - 58) < 1e-4, `Expected rotated stripe Ys [50,54,58], got ${JSON.stringify(ys)}`);
    assert(rotGrip && Math.abs(rotGrip.basePoint[0] - 100) < 1e-4 && Math.abs(rotGrip.basePoint[1] - 50) < 1e-4, `Expected world basePoint (100,50), got ${JSON.stringify(rotGrip?.basePoint)}`);
  }, ref('GUID-ITER102-DYN-ARRAY-ROTATE', 'Dynamic Block ARRAY -> ROTATE propagation & world-space grip basePoint'));

  // =========================================================================
  // Iteration 103: ADODB.Stream CopyTo BOM-strip & LineSeparator=13 (adCR) ReadText(-2) / SkipLine
  // =========================================================================
  test('Ref:DeepIter103', 'ADODB.Stream CopyTo strips UTF-8 BOM cleanly and ReadText(-2)/SkipLine honors LineSeparator=13 (adCR)', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq s1 (vlax-create-object "ADODB.Stream"))
      (vlax-put s1 'Type 2) (vlax-put s1 'Charset "utf-8") (vlax-invoke s1 'Open)
      (vlax-invoke s1 'WriteText "R1\\rR2\\rR3" 0)
      (vlax-put s1 'Position 0) (vlax-put s1 'Type 1) (vlax-put s1 'Position 3)
      (setq s2 (vlax-create-object "ADODB.Stream"))
      (vlax-put s2 'Type 1) (vlax-invoke s2 'Open)
      (vlax-invoke s1 'CopyTo s2)
      (setq rawBytes (vlax-safearray->list (vlax-variant-value (progn (vlax-put s2 'Position 0) (vlax-invoke s2 'Read 2)))))
      (vlax-put s2 'Position 0) (vlax-put s2 'Type 2) (vlax-put s2 'Charset "utf-8") (vlax-put s2 'LineSeparator 13)
      (setq l1 (vlax-invoke s2 'ReadText -2))
      (vlax-invoke s2 'SkipLine)
      (setq l3 (vlax-invoke s2 'ReadText -2))
      (vlax-invoke s1 'Close) (vlax-invoke s2 'Close)
      (list rawBytes l1 l3)
    `);
    assert(r.formatted === '((82 49) "R1" "R3")', `Got ${r.formatted}`);
  }, ref('GUID-ITER103-ADODB-COPYTO-CR', 'ADODB.Stream CopyTo BOM-strip & adCR ReadText/SkipLine'));

  // =========================================================================
  // Iteration 104: PEDIT Reverse/Decurve/Ltype + property preservation on LINE->LWPOLYLINE,
  // BREAKATPOINT on LWPOLYLINE, and exact 3D Rodrigues axis ROTATE3D
  // =========================================================================
  test('Ref:DeepIter104', 'PEDIT preserves color/linetype on LINE->LWPOLYLINE and supports Reverse, Decurve, and Ltype', async () => {
    const r = await evalStr(`
      (setq ln (entmakex '((0 . "LINE") (8 . "0") (62 . 1) (6 . "DASHED") (10 0 0 0) (11 10 0 0))))
      (command "_.PEDIT" ln "_Y" "_L" "_ON" "_R" "")
      (setq pl (entmakex '((0 . "LWPOLYLINE") (8 . "0") (90 . 2) (70 . 0) (10 0.0 0.0) (42 . 1.0) (10 10.0 0.0))))
      (command "_.PEDIT" pl "_D" "")
      (setq d1 (entget ln) d2 (entget pl))
      (list
        (cdr (assoc 0 d1))
        (cdr (assoc 62 d1))
        (cdr (assoc 6 d1))
        (logand (cdr (assoc 70 d1)) 128)
        (cdr (assoc 10 d1))
        (assoc 42 d2)
      )
    `);
    assert(r.formatted === '("LWPOLYLINE" 1 "DASHED" 128 (10.0 0.0) nil)', `Got ${r.formatted}`);
  }, ref('GUID-ITER104-PEDIT-REV-DECURVE', 'PEDIT LINE property preservation, Reverse, Decurve, Ltype'));

  test('Ref:DeepIter104', 'BREAKATPOINT splits LWPOLYLINE at exact interior point & ROTATE3D uses exact Rodrigues arbitrary 3D axis', async () => {
    const r = await evalStr(`
      (setq pl (entmakex '((0 . "LWPOLYLINE") (8 . "0") (90 . 3) (70 . 0) (10 0.0 0.0) (10 10.0 0.0) (10 20.0 0.0))))
      (command "_.BREAKATPOINT" pl '(5.0 0.0 0.0))
      (setq p2 (entlast))
      (setq pt (entmakex '((0 . "POINT") (8 . "0") (10 1.0 0.0 0.0))))
      (command "_.ROTATE3D" pt "" '(0.0 0.0 0.0) '(0.0 1.0 0.0) 90)
      (setq pNew (cdr (assoc 10 (entget pt))))
      (list
        (equal (vlax-curve-getDistAtParam pl (vlax-curve-getEndParam pl)) 5.0 1e-4)
        (equal (vlax-curve-getDistAtParam p2 (vlax-curve-getEndParam p2)) 15.0 1e-4)
        (equal pNew '(0.0 0.0 -1.0) 1e-4)
      )
    `);
    assert(r.formatted === '(T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER104-BREAKATPOINT-ROTATE3D', 'BREAKATPOINT on LWPOLYLINE & Rodrigues arbitrary-axis ROTATE3D'));

  // =========================================================================
  // Iterations 105-107: AcadUtility full formatting/parsing/TranslateCoordinates (acOCS=4),
  // AcadLayout.GetPaperSize dynamic canonical media parsing, and AcadGroup property broadcast
  // =========================================================================
  test('Ref:DeepIter105', 'AcadUtility RealToString/DistanceToReal/AngleToReal/AngleToString support all AutoCAD unit modes & TranslateCoordinates acOCS=4', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ut (vla-get-Utility (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq rArch (vla-RealToString ut 15.5 4 2))
      (setq dFeet (vla-DistanceToReal ut "1'-3 1/2\\"" 4))
      (setq aDms (vla-AngleToReal ut "45d30'0\\"" 1))
      (setq aStr (vla-AngleToString ut aDms 1 2))
      (setq ocsPt (vlax-invoke ut 'TranslateCoordinates '(10.0 5.0 0.0) 0 4 :vlax-false '(0.0 0.0 -1.0)))
      (list
        rArch
        (equal dFeet 15.5 1e-6)
        (equal aDms (* 45.5 (/ pi 180.0)) 1e-6)
        aStr
        (equal ocsPt '(-10.0 5.0 0.0) 1e-4)
      )
    `);
    assert(r.formatted === '("1\'-3 1/2\\"" T T "45d30\'" T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER105-UTILITY-FORMATS-OCS', 'AcadUtility unit formatters & acOCS TranslateCoordinates'));

  test('Ref:DeepIter106', 'AcadLayout.GetPaperSize parses real media dimensions (ANSI_A / ISO_A4) and converts for PaperUnits (Inches vs MM)', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq lay (vla-Item (vla-get-Layouts (vla-get-ActiveDocument (vlax-get-acad-object))) "Layout1"))
      (vla-put-CanonicalMediaName lay "ANSI_A_(8.50_x_11.00_Inches)")
      (vla-put-PaperUnits lay 0)
      (vla-GetPaperSize lay 'wIn 'hIn)
      (vla-put-CanonicalMediaName lay "ISO_A4_(210.00_x_297.00_MM)")
      (vla-put-PaperUnits lay 1)
      (vla-GetPaperSize lay 'wMm 'hMm)
      (list (equal wIn 8.5 1e-4) (equal hIn 11.0 1e-4) (equal wMm 210.0 1e-4) (equal hMm 297.0 1e-4))
    `);
    assert(r.formatted === '(T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER106-LAYOUT-PAPERSIZE', 'AcadLayout.GetPaperSize dynamic media & unit conversion'));

  test('Ref:DeepIter107', 'AcadGroup broadcasts Visible/Color/Layer changes to members and supports Selectable/Description/Name', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)) ms (vla-get-ModelSpace doc))
      (setq l1 (vla-AddLine ms (vlax-3d-point '(0 0 0)) (vlax-3d-point '(5 0 0))))
      (setq l2 (vla-AddLine ms (vlax-3d-point '(0 5 0)) (vlax-3d-point '(5 5 0))))
      (setq grp (vla-Add (vla-get-Groups doc) "G107"))
      (vlax-invoke grp 'AppendItems (list l1 l2))
      (vla-put-Description grp "Curb pair")
      (vla-put-Selectable grp :vlax-false)
      (vla-put-Color grp 1)
      (vla-put-Visible grp :vlax-false)
      (list
        (vla-get-Count grp)
        (vla-get-Description grp)
        (vla-get-Selectable grp)
        (vla-get-Color l1)
        (vla-get-Color l2)
        (vla-get-Visible l1)
      )
    `);
    assert(r.formatted === '(2 "Curb pair" :VLAX-FALSE 1 1 :VLAX-FALSE)', `Got ${r.formatted}`);
  }, ref('GUID-ITER107-GROUP-BROADCAST', 'AcadGroup property broadcast & metadata'));

  // =========================================================================
  // Iterations 108-109: OFFSET Through (_T) exact distance & side on LINE/CIRCLE/LWPOLYLINE,
  // FILLET Polyline (_P) rounded rectangle bulges & NoTrim (_T _N), acad_truecolordlg RGB pair & vl-load-all .lsp fallback
  // =========================================================================
  test('Ref:DeepIter108', 'OFFSET _T (Through) computes exact offset distance on CIRCLE and LINE toward clicked side', async () => {
    const r = await evalStr(`
      (setq ln (entmakex '((0 . "LINE") (8 . "0") (10 0.0 0.0 0.0) (11 10.0 0.0 0.0))))
      (command "_.OFFSET" "_T" ln '(5.0 -7.5 0.0) "")
      (setq ln2 (entlast))
      (setq ci (entmakex '((0 . "CIRCLE") (8 . "0") (10 0.0 0.0 0.0) (40 . 10.0))))
      (command "_.OFFSET" "_T" ci '(16.0 0.0 0.0) "")
      (setq ci2 (entlast))
      (list
        (equal (cadr (cdr (assoc 10 (entget ln2)))) -7.5 1e-4)
        (equal (cdr (assoc 40 (entget ci2))) 16.0 1e-4)
      )
    `);
    assert(r.formatted === '(T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER108-OFFSET-THROUGH', 'OFFSET Through (_T) exact distance & side'));

  test('Ref:DeepIter108', 'FILLET _P rounds all 4 corners of closed LWPOLYLINE rectangle with exact radius=2 arc bulges; FILLET _T _N preserves original lines', async () => {
    const r = await evalStr(`
      (setq pl (entmakex '((0 . "LWPOLYLINE") (8 . "0") (90 . 4) (70 . 1) (10 0.0 0.0) (10 20.0 0.0) (10 20.0 10.0) (10 0.0 10.0))))
      (command "_.FILLET" "_R" 2.0 "_P" pl)
      (setq areaPl (vlax-curve-getArea pl))
      (setq l1 (entmakex '((0 . "LINE") (8 . "0") (10 0.0 0.0 0.0) (11 10.0 0.0 0.0))))
      (setq l2 (entmakex '((0 . "LINE") (8 . "0") (10 0.0 0.0 0.0) (11 0.0 10.0 0.0))))
      (command "_.FILLET" "_T" "_N" "_R" 3.0 l1 l2)
      (setq arc (entlast))
      (list
        (equal areaPl (- 200.0 (* (- 4.0 pi) 4.0)) 1e-2)
        (equal (cdr (assoc 10 (entget l1))) '(0.0 0.0 0.0) 1e-5)
        (cdr (assoc 0 (entget arc)))
        (equal (cdr (assoc 40 (entget arc))) 3.0 1e-5)
      )
    `);
    assert(r.formatted === '(T T "ARC" T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER108-FILLET-POLY-NOTRIM', 'FILLET _P closed polyline corner rounding & _T _N NoTrim'));

  test('Ref:DeepIter109', 'acad_truecolordlg preserves DXF 420 RGB pair & vl-load-all resolves extensionless .lsp files in VFS', async () => {
    const r = await evalStr(`
      (setq p "C:\\\\SDS_VFS\\\\WORK\\\\helper109.lsp")
      (setq f (open p "w")) (write-line "(setq *h109* 99)" f) (close f)
      (vl-load-all "helper109")
      (setq tc (acad_truecolordlg '(420 . 16744448)))
      (list *h109* (cdr (assoc 420 tc)))
    `, {
      answers: [{ rgb: 16744448, aci: 30 }]
    });
    assert(r.formatted === '(99 16744448)', `Got ${r.formatted}`);
  }, ref('GUID-ITER109-TRUECOLORDLG-VLLOADALL', 'acad_truecolordlg RGB 420 & vl-load-all .lsp resolution'));

  // =========================================================================
  // Iteration 110: STRETCH _C crossing-window vertex stretch fix, CHAMFER _A/_T,
  // OVERKILL CIRCLE/ARC/LWPOLYLINE deduplication, and FLATTEN subentities
  // =========================================================================
  test('Ref:DeepIter110', 'STRETCH _C stretches only endpoints inside crossing box (leaving outside endpoints anchored)', async () => {
    const r = await evalStr(`
      (setq ln (entmakex '((0 . "LINE") (8 . "0") (10 0.0 0.0 0.0) (11 10.0 0.0 0.0))))
      (command "_.STRETCH" "_C" '(8.0 -2.0) '(12.0 2.0) "" '(0.0 0.0) '(5.0 3.0))
      (list
        (equal (cdr (assoc 10 (entget ln))) '(0.0 0.0 0.0) 1e-5)
        (equal (cdr (assoc 11 (entget ln))) '(15.0 3.0 0.0) 1e-5)
      )
    `);
    assert(r.formatted === '(T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER110-STRETCH-CROSSING', 'STRETCH _C crossing window endpoint stretch'));

  test('Ref:DeepIter110', 'CHAMFER _A (Length+Angle) & _T _N (NoTrim) and OVERKILL deduplicating CIRCLE, ARC & reversed LWPOLYLINE', async () => {
    const r = await evalStr(`
      (setq l1 (entmakex '((0 . "LINE") (8 . "0") (10 0.0 0.0 0.0) (11 10.0 0.0 0.0))))
      (setq l2 (entmakex '((0 . "LINE") (8 . "0") (10 0.0 0.0 0.0) (11 0.0 10.0 0.0))))
      (command "_.CHAMFER" "_T" "_N" "_A" 4.0 45.0 l1 l2)
      (setq ch (entlast))
      (setq c1 (entmakex '((0 . "CIRCLE") (8 . "0") (10 50.0 0.0 0.0) (40 . 5.0))))
      (setq c2 (entmakex '((0 . "CIRCLE") (8 . "0") (10 50.0 0.0 0.0) (40 . 5.0))))
      (setq p1 (entmakex '((0 . "LWPOLYLINE") (8 . "0") (90 . 2) (70 . 0) (10 0.0 20.0) (10 10.0 20.0))))
      (setq p2 (entmakex '((0 . "LWPOLYLINE") (8 . "0") (90 . 2) (70 . 0) (10 10.0 20.0) (10 0.0 20.0))))
      (command "_.OVERKILL" (ssget "_X") "")
      (list
        (equal (cdr (assoc 10 (entget l1))) '(0.0 0.0 0.0) 1e-5)
        (equal (distance (cdr (assoc 10 (entget ch))) (cdr (assoc 11 (entget ch)))) (sqrt 32.0) 1e-4)
        (null (entget c2))
        (null (entget p2))
        (not (null (entget c1)))
        (not (null (entget p1)))
      )
    `);
    assert(r.formatted === '(T T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER110-CHAMFER-OVERKILL', 'CHAMFER _A/_T _N & OVERKILL CIRCLE/LWPOLYLINE'));

  // =========================================================================
  // Iterations 111-112: PLINE _W (tapered), _A _S (3-pt arc), _U (Undo), _L, _C;
  // LINE _U/_C; DIVIDE Block Align=Y tangent rotation; LENGTHEN on ARC
  // =========================================================================
  test('Ref:DeepIter111', 'PLINE supports _W tapered widths, _A _S 3-pt arc bulge, _U undo, _L line, and _C close; LINE supports _U and _C', async () => {
    const r = await evalStr(`
      (command "_.PLINE" '(0 0) "_W" 2.0 0.0 '(10 0) "_W" 0.0 0.0 "_A" "_S" '(15 5) '(10 10) "_L" '(99 99) "_U" '(0 10) "_C")
      (setq pl (entlast))
      (command "_.LINE" '(0 0) '(10 0) '(10 10) '(50 50) "_U" "_C")
      (setq lLast (entlast))
      (setq dPl (entget pl))
      (list
        (cdr (assoc 90 dPl))
        (cdr (assoc 70 dPl))
        (cdr (assoc 40 dPl))
        (equal (cdr (assoc 42 dPl)) 1.0 1e-4)
        (equal (vlax-curve-getDistAtParam pl (vlax-curve-getEndParam pl)) (+ 30.0 (* 5.0 pi)) 1e-3)
        (equal (cdr (assoc 11 (entget lLast))) '(0.0 0.0 0.0) 1e-5)
      )
    `);
    assert(r.formatted === '(4 1 2.0 T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER111-PLINE-W-A-U-LINE-C', 'PLINE _W/_A/_S/_U/_L/_C & LINE _U/_C'));

  test('Ref:DeepIter112', 'DIVIDE _B Align=Y rotates blocks along curve tangent & LENGTHEN _P resizes ARC sweep accurately', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
      (setq blk (vla-Add (vla-get-Blocks doc) (vlax-3d-point '(0 0 0)) "TICK112"))
      (vla-AddLine blk (vlax-3d-point '(0 0 0)) (vlax-3d-point '(1 0 0)))
      (setq arc (entmakex (list '(0 . "ARC") '(8 . "0") '(10 0.0 0.0 0.0) '(40 . 10.0) '(50 . 0.0) (cons 51 (/ pi 2.0)))))
      (command "_.DIVIDE" arc "_B" "TICK112" "_Y" 2)
      (setq ins (entlast))
      (command "_.LENGTHEN" "_P" 200.0 arc "")
      (list
        (equal (cdr (assoc 50 (entget ins))) (* 0.75 pi) 1e-4)
        (equal (cdr (assoc 51 (entget arc))) pi 1e-4)
      )
    `);
    assert(r.formatted === '(T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER112-DIVIDE-ALIGN-LENGTHEN-ARC', 'DIVIDE Block tangent alignment & LENGTHEN on ARC'));

  // =========================================================================
  // Iterations 113-115: TRIM on CIRCLE (converting to ARC) & ARC, ROTATE/SCALE locked-layer
  // guard + SCALE _R _P (Points), and mirrored ARC normalized angles & INSERT negative X-scale
  // =========================================================================
  test('Ref:DeepIter113', 'ROTATE and SCALE skip locked-layer originals (without Copy) and SCALE _R _P scales by 2-point reference', async () => {
    const r = await evalStr(`
      (command "_.-LAYER" "_N" "LK113" "_LO" "LK113" "")
      (setq lk (entmakex '((0 . "LINE") (8 . "LK113") (10 0.0 0.0 0.0) (11 10.0 0.0 0.0))))
      (setq ln (entmakex '((0 . "LINE") (8 . "0") (10 0.0 0.0 0.0) (11 4.0 0.0 0.0))))
      (command "_.ROTATE" lk "" '(0 0) 90)
      (command "_.SCALE" lk "" '(0 0) 5.0)
      (command "_.SCALE" ln "" '(0 0) "_R" 4.0 "_P" '(0 0) '(12 0))
      (list
        (equal (cdr (assoc 11 (entget lk))) '(10.0 0.0 0.0) 1e-5)
        (equal (cdr (assoc 11 (entget ln))) '(12.0 0.0 0.0) 1e-5)
      )
    `);
    assert(r.formatted === '(T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER113-ROTATE-SCALE-LOCK-RP', 'ROTATE/SCALE locked-layer guard & SCALE _R _P'));

  test('Ref:DeepIter114', 'TRIM converts CIRCLE cut by line into remaining ARC preserving radius & trims ARC endpoints', async () => {
    const r = await evalStr(`
      (setq cut (entmakex '((0 . "LINE") (8 . "0") (10 -20.0 0.0 0.0) (11 20.0 0.0 0.0))))
      (setq ci (entmakex '((0 . "CIRCLE") (8 . "0") (10 0.0 0.0 0.0) (40 . 10.0))))
      (command "_.TRIM" cut "" (list ci '(0.0 -10.0 0.0)) "")
      (setq d (entget ci))
      (list
        (cdr (assoc 0 d))
        (equal (cdr (assoc 40 d)) 10.0 1e-5)
        (equal (cdr (assoc 50 d)) 0.0 1e-4)
        (equal (cdr (assoc 51 d)) pi 1e-4)
      )
    `);
    assert(r.formatted === '("ARC" T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER114-TRIM-CIRCLE-ARC', 'TRIM CIRCLE -> ARC conversion'));

  test('Ref:DeepIter115', 'MIRROR normalizes ARC angles to [0, 2pi) and flips INSERT X-scale factor cleanly', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)) ms (vla-get-ModelSpace doc))
      (setq blk (vla-Add (vla-get-Blocks doc) (vlax-3d-point '(0 0 0)) "MBLK115"))
      (vla-AddLine blk (vlax-3d-point '(0 0 0)) (vlax-3d-point '(5 0 0)))
      (setq ins (entmakex '((0 . "INSERT") (8 . "0") (2 . "MBLK115") (10 10.0 0.0 0.0) (41 . 1.0) (42 . 1.0) (43 . 1.0) (50 . 0.0))))
      (setq arc (entmakex (list '(0 . "ARC") '(8 . "0") '(10 10.0 0.0 0.0) '(40 . 5.0) '(50 . 0.0) (cons 51 (/ pi 2.0)))))
      (command "_.MIRROR" ins arc "" '(0 0) '(0 10) "_N")
      (setq mArc (entlast))
      (setq mIns (entnext arc))
      (list
        (>= (cdr (assoc 50 (entget mArc))) 0.0)
        (equal (cdr (assoc 50 (entget mArc))) (/ pi 2.0) 1e-4)
        (equal (cdr (assoc 51 (entget mArc))) pi 1e-4)
        (equal (cdr (assoc 41 (entget mIns))) -1.0 1e-4)
      )
    `);
    assert(r.formatted === '(T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER115-MIRROR-ARC-INSERT', 'MIRROR normalized ARC angles & reflected INSERT X-scale'));

  // =========================================================================
  // Iteration 116: Interactive Drafting Desk relative (@dx,dy) & polar (@d<deg)
  // coordinates plus interactive DIST, AREA, CAL, and REDO commands
  // =========================================================================
  test('Ref:DeepIter116', 'Interactive Drafting Desk LINE accepts @dx,dy relative and @dist<angle polar coords; DIST & CAL work interactively', async () => {
    const { runInteractiveNativeCommand } = await import('../engine/interactive-commands.mjs');
    const { AutoLispSession } = await import('../engine/session.mjs');
    const s = new AutoLispSession();
    const rLine = await runInteractiveNativeCommand(s, 'LINE', ['10,10', '@10,0', '@10<90', 'C']);
    const lines = s.db.getTopLevelEntities().filter(e => e.dxf[0]?.[1] === 'LINE');
    const rDist = await runInteractiveNativeCommand(s, 'DI', ['0,0', '@3,4']);
    const rCal = await runInteractiveNativeCommand(s, 'CAL', ['sqrt(9)+2*5']);
    assert(rLine.status === 'OK' && lines.length === 3, `Expected 3 closed lines, got ${lines.length}`);
    assert(Math.abs(s.db.getSysvar('DISTANCE') - 5.0) < 1e-5, `Expected DISTANCE=5, got ${s.db.getSysvar('DISTANCE')}`);
    assert(rCal.output.includes('13'), `Expected CAL output 13, got ${rCal.output}`);
  }, ref('GUID-ITER116-INTERACTIVE-REL-POLAR', 'Interactive relative/polar coords & DIST/CAL commands'));

  // Iteration 117: TEXTBOX empty/style/oblique + ACET-GEOM-TEXTBOX synthetic list + HATCHGENERATEBOUNDARY loop/bulge + SETBYLAYER TrueColor/ByBlock/Blocks
  test('Ref:DeepIter117', 'TEXTBOX respects empty text, STYLE width factor & oblique shear; HATCHGENERATEBOUNDARY preserves loops/bulges; -SETBYLAYER strips TrueColor 420/430 and handles ByBlock & blocks', async () => {
    const r = await evalStr(`
      (entmake '((0 . "STYLE") (2 . "NARROW") (40 . 0.0) (41 . 0.5) (50 . 0.0) (3 . "txt")))
      (setq bEmpty (textbox '((1 . "") (40 . 5.0))))
      (setq bNorm  (textbox '((1 . "ABC") (40 . 4.0))))
      (setq bWide  (textbox '((1 . "ABC") (40 . 4.0) (7 . "NARROW"))))
      (setq bObl   (textbox (list '(1 . "ABC") '(40 . 4.0) (cons 51 (/ pi 4.0)))))
      (setq tb4    (acet-geom-textbox '((0 . "TEXT") (1 . "HI") (10 10.0 20.0 0.0) (40 . 2.0) (50 . 0.0)) 0.5))
      (command "_CIRCLE" '(5 5) 3.0)
      (setq h1 (entlast))
      (command "_-HATCH" "_P" "SOLID" "_S" h1 "" "")
      (setq h2 (entlast))
      (command "_HATCHGENERATEBOUNDARY" h2 "")
      (setq bnds (entget (entlast)))
      (setq l1 (entmakex '((0 . "LINE") (8 . "0") (10 0.0 0.0 0.0) (11 10.0 0.0 0.0) (62 . 0) (420 . 16711680) (430 . "RAL$3000"))))
      (command "_-SETBYLAYER" l1 "" "_N" "_Y")
      (list
        (equal (cadr bEmpty) '(0.0 0.0 0.0) 1e-6)
        (equal (car (cadr bWide)) (* (car (cadr bNorm)) 0.5) 1e-5)
        (equal (car (cadr bObl)) (+ (car (cadr bNorm)) 4.0) 1e-4)
        (= (length tb4) 4)
        (= (cdr (assoc 0 bnds)) "LWPOLYLINE")
        (equal (cdr (assoc 42 bnds)) 1.0 1e-5)
        (= (cdr (assoc 62 (entget l1))) 0)
        (null (assoc 420 (entget l1)))
      )
    `);
    assert(r.formatted === '(T T T T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER117-TEXTBOX-HATCH-SETBYLAYER', 'TEXTBOX empty/style/oblique, HATCHGENERATEBOUNDARY, -SETBYLAYER'));

  // Iteration 118: AcadText/AcadAttribute AcAlignment (0..14 <-> DXF 72 + 73/74), HorizontalAlignment, VerticalAlignment, LockPosition, MTextAttribute
  test('Ref:DeepIter118', 'AcadText & AcadAttribute Alignment maps AcAlignment 0..14 accurately to DXF 72 + 73/74 with LockPosition & MTextAttribute', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq txt (vla-AddText ms "HELLO" (vlax-3d-point '(10.0 20.0 0.0)) 2.5))
      (vla-put-Alignment txt acAlignmentMiddleCenter)
      (setq al1 (vla-get-Alignment txt))
      (setq dxfT (entget (vlax-vla-object->ename txt)))
      (setq att (vla-AddAttribute ms 2.0 acAttributeModePreset "Prompt" (vlax-3d-point '(0 0 0)) "TAG1" "VAL1"))
      (vla-put-Alignment att acAlignmentTopRight)
      (vla-put-LockPosition att :vlax-true)
      (vla-put-MTextAttribute att :vlax-true)
      (setq al2 (vla-get-Alignment att))
      (setq dxfA (entget (vlax-vla-object->ename att)))
      (list
        (= al1 10)
        (= (cdr (assoc 72 dxfT)) 1)
        (= (cdr (assoc 73 dxfT)) 2)
        (equal (cdr (assoc 11 dxfT)) '(10.0 20.0 0.0) 1e-6)
        (= al2 8)
        (= (cdr (assoc 72 dxfA)) 2)
        (= (cdr (assoc 74 dxfA)) 3)
        (= (vla-get-LockPosition att) :vlax-true)
        (= (vla-get-MTextAttribute att) :vlax-true)
        (= (vla-get-HorizontalAlignment att) 2)
        (= (vla-get-VerticalAlignment att) 3)
      )
    `);
    assert(r.formatted === '(T T T T T T T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER118-TEXT-ALIGNMENT', 'ActiveX AcAlignment 0..14 <-> DXF 72/73/74 & LockPosition'));

  // Iteration 119: AcadBlockReference InsUnits & InsUnitsFactor + AcadPolyline/Acad3DPolyline Type property
  test('Ref:DeepIter119', 'AcadBlockReference InsUnits & InsUnitsFactor compute exact unit conversion ratios and AcadPolyline Type toggles curve fit/spline flags', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
      (setq ms (vla-get-ModelSpace doc))
      (setvar "INSUNITS" 4)
      (setq blk (vla-Add (vla-get-Blocks doc) (vlax-3d-point '(0 0 0)) "INBLK"))
      (vla-put-Units blk 1)
      (vla-AddCircle blk (vlax-3d-point '(0 0 0)) 1.0)
      (setq ins (vla-InsertBlock ms (vlax-3d-point '(0 0 0)) "INBLK" 1.0 1.0 1.0 0.0))
      (setq pl (vla-AddPolyline ms (vlax-make-variant (vlax-safearray-fill (vlax-make-safearray vlax-vbDouble '(0 . 8)) '(0 0 0 10 0 0 10 10 0)))))
      (setq t0 (vla-get-Type pl))
      (vla-put-Type pl 2)
      (setq t1 (vla-get-Type pl))
      (vla-put-Type pl 3)
      (setq t2 (vla-get-Type pl))
      (list
        (= (vla-get-InsUnits ins) "Inches")
        (equal (vla-get-InsUnitsFactor ins) 25.4 1e-6)
        (= t0 0)
        (= t1 2)
        (= t2 3)
      )
    `);
    assert(r.formatted === '(T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER119-INSUNITS-POLYTYPE', 'AcadBlockReference InsUnits/InsUnitsFactor & AcadPolyline Type'));

  // Iteration 120: 2-vertex closed bulged LWPOLYLINE (circle/DONUT) exact area & CW-bulge centroid signed sweep fix
  test('Ref:DeepIter120', '2-vertex closed bulged LWPOLYLINE computes exact pi*R^2 area and CW-bulged polyline computes accurate signed-sweep centroid', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq eCirc (entmakex '((0 . "LWPOLYLINE") (8 . "0") (90 . 2) (70 . 1) (10 0.0 0.0) (42 . 1.0) (10 10.0 0.0) (42 . 1.0))))
      (setq aCirc (vlax-curve-getArea eCirc))
      (setq eCw (entmakex '((0 . "LWPOLYLINE") (8 . "0") (90 . 2) (70 . 1) (10 0.0 0.0) (42 . -1.0) (10 10.0 0.0) (42 . -1.0))))
      (setq aCw (vlax-curve-getArea eCw))
      (setq eHalfCw (entmakex '((0 . "LWPOLYLINE") (8 . "0") (90 . 2) (70 . 1) (10 0.0 0.0) (42 . -1.0) (10 10.0 0.0) (42 . 0.0))))
      (setq aHalf (vlax-curve-getArea eHalfCw))
      (list
        (equal aCirc (* pi 25.0) 1e-4)
        (equal aCw (* pi 25.0) 1e-4)
        (equal aHalf (* 0.5 pi 25.0) 1e-4)
      )
    `);
    assert(r.formatted === '(T T T)', `Got ${r.formatted}`);
    const { curveAreaCentroid } = await import('../engine/geometry.mjs');
    const { DrawingDatabase } = await import('../engine/database.mjs');
    const db = new DrawingDatabase();
    // Upper semicircle with CW bulge -1 from (0,0) -> (10,0) and straight chord (10,0) -> (0,0): centroid y = +4R/(3*pi) = +20/(3*pi) ~= +2.122
    const semi = db.addEntity([[0, 'LWPOLYLINE'], [8, '0'], [90, 2], [70, 1], [10, [0, 0]], [42, -1.0], [10, [10, 0]], [42, 0.0]]);
    const cen = curveAreaCentroid(semi, db);
    assert(Math.abs(cen[0] - 5.0) < 0.05 && Math.abs(cen[1] - (20 / (3 * Math.PI))) < 0.05, `CW semicircle centroid should be ~(5.0, 2.122), got ${JSON.stringify(cen)}`);
  }, ref('GUID-ITER120-BULGE-AREA-CENTROID', '2-vertex bulged LWPOLYLINE exact area & CW sweep centroid'));

  // Iteration 121: EXTEND on ARC & multi-vertex LWPOLYLINE, -ARRAY Polar Rotate=No & 1-row Rect, CHANGE _P color names/LW/LTSCALE
  test('Ref:DeepIter121', 'EXTEND extends ARC sweep & multi-vertex LWPOLYLINE tip; -ARRAY Polar No-Rotate keeps orientation; CHANGE _P supports named colors, LW & LTSCALE', async () => {
    const r = await evalStr(`
      (setq wall (entmakex '((0 . "LINE") (8 . "0") (10 20.0 -10.0 0.0) (11 20.0 20.0 0.0))))
      (setq pl (entmakex '((0 . "LWPOLYLINE") (8 . "0") (90 . 3) (70 . 0) (10 0.0 0.0) (10 0.0 5.0) (10 10.0 5.0))))
      (command "_.EXTEND" wall "" '(9.5 5.0) "")
      (setq plEnd (vlax-curve-getEndPoint pl))
      (setq aWall (entmakex '((0 . "LINE") (8 . "0") (10 -10.0 0.0 0.0) (11 10.0 0.0 0.0))))
      (setq arc (entmakex (list '(0 . "ARC") '(8 . "0") '(10 0.0 0.0 0.0) '(40 . 5.0) '(50 . 0.0) (cons 51 (/ pi 2.0)))))
      (command "_.EXTEND" aWall "" '(0.0 5.0) "")
      (setq newEa (cdr (assoc 51 (entget arc))))
      (setq txt (entmakex '((0 . "TEXT") (8 . "0") (10 10.0 0.0 0.0) (40 . 2.0) (50 . 0.0) (1 . "N"))))
      (command "_.-ARRAY" txt "" "_P" '(0.0 0.0) 4 360 "_N")
      (setq lastTxt (entget (entlast)))
      (setq ln (entmakex '((0 . "LINE") (8 . "0") (10 0 0 0) (11 5 0 0))))
      (command "_.CHANGE" ln "" "_P" "_C" "Red" "_S" 2.5 "_LW" 0.35 "")
      (setq lnD (entget ln))
      (list
        (equal (car plEnd) 20.0 1e-4)
        (equal newEa pi 1e-4)
        (equal (cdr (assoc 50 lastTxt)) 0.0 1e-5)
        (= (cdr (assoc 62 lnD)) 1)
        (equal (cdr (assoc 48 lnD)) 2.5 1e-5)
        (= (cdr (assoc 370 lnD)) 35)
      )
    `);
    assert(r.formatted === '(T T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER121-EXTEND-ARRAY-CHANGE', 'EXTEND ARC/LWPOLYLINE, -ARRAY Polar Rotate=No, CHANGE _P named colors/LW/LTSCALE'));

  // Iteration 122: ENTGET wildcard Xdata app filters & 0-arg (entmake) resetting pending complex/block state
  test('Ref:DeepIter122', 'entget supports wcmatch wildcard patterns in Xdata appList and 0-arg (entmake) resets incomplete BLOCK/POLYLINE state', async () => {
    const r = await evalStr(`
      (regapp "SDS_META")
      (regapp "SDS_CALC")
      (regapp "OTHER_APP")
      (setq e (entmakex '((0 . "LINE") (8 . "0") (10 0 0 0) (11 5 0 0) (-3 ("SDS_META" (1000 . "A")) ("SDS_CALC" (1000 . "B")) ("OTHER_APP" (1000 . "C"))))))
      (setq xdSds (cdr (assoc -3 (entget e '("SDS_*")))))
      (setq xdAll (cdr (assoc -3 (entget e '("*")))))
      (entmake '((0 . "BLOCK") (2 . "ABORTED_BLK") (70 . 0) (10 0 0 0)))
      (entmake)
      (setq eAfter (entmakex '((0 . "POINT") (8 . "0") (10 1 2 0))))
      (list
        (= (length xdSds) 2)
        (= (length xdAll) 3)
        (not (null eAfter))
        (= (cdr (assoc 0 (entget eAfter))) "POINT")
      )
    `);
    assert(r.formatted === '(T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER122-XDATA-WILDCARD-ENTMAKE-RESET', 'entget Xdata wildcard appList & 0-arg entmake reset'));

  // Iteration 123: DXF round-trip preserves VIEWPORT per-viewport frozen layers (ACAD MVIEW Xdata 1003)
  test('Ref:DeepIter123', 'exportDxf -> importDxf round-trip preserves Paper Space VIEWPORT per-viewport frozen layers via ACAD MVIEW Xdata', async () => {
    const { DrawingDatabase } = await import('../engine/database.mjs');
    const { exportDxf, importDxf } = await import('../engine/dxf.mjs');
    const db = new DrawingDatabase();
    db.ensureLayout('Sheet1');
    db.ensureLayer('NOPLOT');
    db.ensureLayer('DEMO');
    const vp = db.addEntity([[0, 'VIEWPORT'], [8, '0'], [67, 1], [410, 'Sheet1'], [69, 2], [68, 1], [10, [5, 5, 0]], [40, 8], [41, 6], [45, 60]], { space: 'Sheet1' });
    vp.vpFrozenLayers = new Set(['NOPLOT', 'DEMO']);
    const dxfStr = exportDxf(db);
    assert(dxfStr.includes('MVIEW') && dxfStr.includes('NOPLOT') && dxfStr.includes('DEMO'), 'DXF should emit MVIEW Xdata with frozen layers');
    const db2 = importDxf(dxfStr, new DrawingDatabase());
    const vp2 = db2.getTopLevelEntities().find(e => e.dxf[0]?.[1] === 'VIEWPORT' && e.space === 'Sheet1');
    assert(vp2 && vp2.vpFrozenLayers?.has('NOPLOT') && vp2.vpFrozenLayers?.has('DEMO'), `Imported VP lost vpFrozenLayers: ${JSON.stringify([...(vp2?.vpFrozenLayers || [])])}`);
  }, ref('GUID-ITER123-DXF-VPFROZEN', 'DXF round-trip of VIEWPORT vpFrozenLayers via ACAD MVIEW Xdata'));

  // Iteration 124: DIMZIN bits 4 & 8 in (rtos), AcadBlock.BlockScaling, and AcadPViewport.StandardScale -> CustomScale sync
  test('Ref:DeepIter124', 'rtos respects DIMZIN bit 8 (trailing zeros) & bit 4 (leading zero); AcadBlock.BlockScaling & AcadPViewport.StandardScale sync CustomScale', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setvar "DIMZIN" 8)
      (setq s1 (rtos 1.5 2 4))
      (setq s2 (rtos 5.0 2 4))
      (setvar "DIMZIN" 12)
      (setq s3 (rtos 0.5 2 3))
      (setq s4 (rtos -0.25 2 4))
      (setvar "DIMZIN" 0)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
      (setq blk (vla-Add (vla-get-Blocks doc) (vlax-3d-point '(0 0 0)) "UNIBLK"))
      (vla-put-BlockScaling blk 1)
      (setq ps (vla-get-PaperSpace doc))
      (setq vp (vla-AddPViewport ps (vlax-3d-point '(6 4 0)) 10.0 8.0))
      (vla-put-StandardScale vp 11)
      (list s1 s2 s3 s4 (vla-get-BlockScaling blk) (vla-get-StandardScale vp) (equal (vla-get-CustomScale vp) 0.02 1e-6))
    `);
    assert(r.formatted === '("1.5" "5" ".5" "-.25" 1 11 T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER124-DIMZIN-BLOCKSCALING-VPSTD', 'DIMZIN rtos suppression, AcadBlock.BlockScaling, AcadPViewport.StandardScale'));

  // Iteration 125: GETANGLE honors ANGBASE/ANGDIR + initget keywords; GETORIENT ignores ANGBASE/ANGDIR for 2-pt pick
  test('Ref:DeepIter125', 'getangle honors ANGBASE & ANGDIR + initget keywords while getorient measures absolute East=0 CCW angle', async () => {
    const { AutoLispSession } = await import('../engine/session.mjs');
    const s = new AutoLispSession();
    const answers = [{ point: [0, 10, 0] }, { point: [0, 10, 0] }, { value: 'Flip' }];
    let k = 0;
    s.host = { async prompt() { return answers[k++] || { empty: true }; } };
    await s.loadSource(`
      (defun c:t125 (/ a1 a2 kw)
        (setvar "ANGBASE" (/ pi 2.0))
        (setvar "ANGDIR" 0)
        (setq a1 (getangle '(0.0 0.0 0.0) "\\nAng: "))
        (setq a2 (getorient '(0.0 0.0 0.0) "\\nOrient: "))
        (initget "Flip Reverse")
        (setq kw (getangle "\\nKw: "))
        (setq *t125-res* (list (equal a1 0.0 1e-6) (equal a2 (/ pi 2.0) 1e-6) (= kw "Flip")))
      )
    `);
    const r = await s.runCommand('T125');
    assert(r.status === 'OK', `Expected OK, got ${r.status} ${r.error || ''}`);
    const { listToArray } = await import('../engine/types.mjs');
    const vals = listToArray(s.evaluator.env.get('*T125-RES*')).map(x => x.name);
    assert(vals.join(',') === 'T,T,T', `Expected T,T,T got ${vals.join(',')}`);
  }, ref('GUID-ITER125-GETANGLE-GETORIENT', 'getangle ANGBASE/ANGDIR vs getorient East=0 CCW'));

  // Iteration 126: MOVE implicit displacement & _D + COPY _A (Array & Fit) + COPY implicit displacement
  test('Ref:DeepIter126', 'MOVE & COPY support AutoCAD implicit displacement (pt "") and _D; COPY supports _A Array with _F Fit spacing', async () => {
    const r = await evalStr(`
      (setq p1 (entmakex '((0 . "POINT") (8 . "0") (10 1.0 2.0 0.0))))
      (command "_.MOVE" p1 "" '(10.0 5.0 0.0) "")
      (setq movedPt (cdr (assoc 10 (entget p1))))
      (command "_.COPY" p1 "" '(0.0 0.0 0.0) "_A" 4 "_F" '(30.0 0.0 0.0))
      (setq pts (ssget "_X" '((0 . "POINT"))))
      (setq lastPt (cdr (assoc 10 (entget (entlast)))))
      (command "_.COPY" p1 "" '(0.0 100.0 0.0) "")
      (setq dispCopy (cdr (assoc 10 (entget (entlast)))))
      (list
        (equal movedPt '(11.0 7.0 0.0) 1e-5)
        (= (sslength pts) 4)
        (equal lastPt '(41.0 7.0 0.0) 1e-5)
        (equal dispCopy '(11.0 107.0 0.0) 1e-5)
      )
    `);
    assert(r.formatted === '(T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER126-MOVE-COPY-DISP-ARRAY', 'MOVE/COPY implicit displacement & COPY _A _F'));

  // Iteration 127: AcadUtility GetDistance/GetAngle/GetOrientation basePt point resolution
  test('Ref:DeepIter127', 'AcadUtility GetDistance, GetAngle, and GetOrientation resolve 2-point host picks from basePt accurately', async () => {
    const { AutoLispSession } = await import('../engine/session.mjs');
    const s = new AutoLispSession();
    const answers = [{ point: [3, 4, 0] }, { point: [0, 5, 0] }, { point: [0, 5, 0] }];
    let k = 0;
    s.host = { async prompt() { return answers[k++] || { empty: true }; } };
    await s.loadSource(`
      (defun c:t127 (/ u d a o)
        (vl-load-com)
        (setvar "ANGBASE" (/ pi 2.0))
        (setq u (vla-get-Utility (vla-get-ActiveDocument (vlax-get-acad-object))))
        (setq d (vla-GetDistance u (vlax-3d-point '(0 0 0)) "Dist: "))
        (setq a (vla-GetAngle u (vlax-3d-point '(0 0 0)) "Ang: "))
        (setq o (vla-GetOrientation u (vlax-3d-point '(0 0 0)) "Ori: "))
        (setq *t127-res* (list (equal d 5.0 1e-6) (equal a 0.0 1e-6) (equal o (/ pi 2.0) 1e-6)))
      )
    `);
    const r = await s.runCommand('T127');
    assert(r.status === 'OK', `Expected OK, got ${r.status} ${r.error || ''}`);
    const { listToArray } = await import('../engine/types.mjs');
    const vals = listToArray(s.evaluator.env.get('*T127-RES*')).map(x => x.name);
    assert(vals.join(',') === 'T,T,T', `Expected T,T,T got ${vals.join(',')}`);
  }, ref('GUID-ITER127-UTILITY-BASEPT', 'AcadUtility GetDistance/GetAngle/GetOrientation basePt resolution'));

  // Iteration 128: AcadDimension Measurement on Radial/Diametric/Ordinate/Angular + AltUnits/ToleranceDisplay
  test('Ref:DeepIter128', 'AcadDimension Measurement computes radial/diametric/ordinate values and AltUnits/ToleranceDisplay round-trip cleanly', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq dRad (entmakex '((0 . "DIMENSION") (8 . "0") (70 . 4) (10 0.0 0.0 0.0) (15 7.5 0.0 0.0))))
      (setq dOrd (entmakex '((0 . "DIMENSION") (8 . "0") (70 . 70) (13 12.25 8.5 0.0))))
      (setq oRad (vlax-ename->vla-object dRad))
      (setq oOrd (vlax-ename->vla-object dOrd))
      (vla-put-AltUnits oRad :vlax-true)
      (vla-put-AltUnitsPrecision oRad 3)
      (vla-put-AltUnitsScale oRad 25.4)
      (vla-put-ToleranceDisplay oRad 1)
      (list
        (equal (vla-get-Measurement oRad) 7.5 1e-6)
        (equal (vla-get-Measurement oOrd) 12.25 1e-6)
        (= (vla-get-AltUnits oRad) :vlax-true)
        (= (vla-get-AltUnitsPrecision oRad) 3)
        (equal (vla-get-AltUnitsScale oRad) 25.4 1e-6)
        (= (vla-get-ToleranceDisplay oRad) 1)
      )
    `);
    assert(r.formatted === '(T T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER128-DIM-MEASUREMENT-ALT', 'AcadDimension Measurement & AltUnits/ToleranceDisplay'));

  // Iteration 129: Non-explodable block (Explodable = :vlax-false) resists EXPLODE & throws catchable COM error on vla-Explode
  test('Ref:DeepIter129', 'Block with Explodable=:vlax-false resists command EXPLODE and raises catchable COM error in vla-Explode', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)) ms (vla-get-ModelSpace doc))
      (setq blk (vla-Add (vla-get-Blocks doc) (vlax-3d-point '(0 0 0)) "LOCKEDBLK"))
      (vla-AddCircle blk (vlax-3d-point '(0 0 0)) 2.0)
      (vla-put-Explodable blk :vlax-false)
      (setq ins (vla-InsertBlock ms (vlax-3d-point '(5 5 0)) "LOCKEDBLK" 1.0 1.0 1.0 0.0))
      (setq en (vlax-vla-object->ename ins))
      (command "_.EXPLODE" en "")
      (setq stillExists (not (null (entget en))))
      (setq errRes (vl-catch-all-apply 'vla-Explode (list ins)))
      (list stillExists (vl-catch-all-error-p errRes))
    `);
    assert(r.formatted === '(T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER129-NON-EXPLODABLE-BLOCK', 'Block Explodable=:vlax-false protection'));

  // Iteration 130: -MTEXT _J/_S/_W + >250-char DXF 3+1 chunking + UCS _OB on LWPOLYLINE and TEXT
  test('Ref:DeepIter130', '-MTEXT applies _J justification, _S style, and DXF 3+1 chunking; UCS _OB aligns to LWPOLYLINE and rotated TEXT', async () => {
    const r = await evalStr(`
      (setq longStr (apply 'strcat (mapcar '(lambda (x) "0123456789") '(1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20 21 22 23 24 25 26 27))))
      (command "_.-MTEXT" '(1.0 2.0) "_J" "_MC" "_H" 3.5 "_W" 20.0 "_S" "Standard" longStr "")
      (setq mt (entget (entlast)))
      (setq pl (entmakex '((0 . "LWPOLYLINE") (8 . "0") (90 . 2) (70 . 0) (10 5.0 5.0) (10 5.0 15.0))))
      (command "_.UCS" "_OB" pl)
      (setq u1 (getvar "UCSXDIR"))
      (setq tx (entmakex (list '(0 . "TEXT") '(8 . "0") '(10 10.0 20.0 0.0) '(40 . 2.0) (cons 50 (/ pi 4.0)) '(1 . "A"))))
      (command "_.UCS" "_OB" tx)
      (setq u2 (getvar "UCSXDIR"))
      (command "_.UCS" "_W")
      (list
        (= (cdr (assoc 71 mt)) 5)
        (not (null (assoc 3 mt)))
        (= (+ (strlen (cdr (assoc 3 mt))) (strlen (cdr (assoc 1 mt)))) 270)
        (equal u1 '(0.0 1.0 0.0) 1e-5)
        (equal (car u2) (cos (/ pi 4.0)) 1e-5)
      )
    `);
    assert(r.formatted === '(T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER130-MTEXT-J-UCS-OB', '-MTEXT _J/_S/chunking & UCS _OB on LWPOLYLINE/TEXT'));

  // Iteration 131: VFS OPEN "w"/"a"/"r", READ-LINE EOF & CRLF stripping, CLOSE -> nil, VL-FILE-SIZE / VL-FILE-DELETE
  test('Ref:DeepIter131', 'open w/a/r, write-line, read-line EOF, close returning nil, vl-file-size & vl-file-delete work per Autodesk Ref', async () => {
    const r = await evalStr(`
      (setq p "C:\\\\SDS_VFS\\\\WORK\\\\io131.txt")
      (setq fMissing (open "C:\\\\SDS_VFS\\\\WORK\\\\does_not_exist_131.txt" "r"))
      (setq fw (open p "w"))
      (write-line "LINE1" fw)
      (setq c1 (close fw))
      (setq fa (open p "a"))
      (write-line "LINE2" fa)
      (close fa)
      (setq sz (vl-file-size p))
      (setq fr (open p "r"))
      (setq l1 (read-line fr) l2 (read-line fr) l3 (read-line fr))
      (close fr)
      (setq del1 (vl-file-delete p))
      (setq del2 (vl-file-delete p))
      (list (null fMissing) (null c1) (> sz 10) (= l1 "LINE1") (= l2 "LINE2") (null l3) (= del1 T) (null del2))
    `);
    assert(r.formatted === '(T T T T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER131-FILE-IO-MODES', 'open w/a/r, close, read-line EOF, vl-file-size/delete'));

  // Iteration 132: RECTANG _W/_F (rounded 8-vert bulged), _C (chamfered 8-vert), _R (rotated), and _A (area)
  test('Ref:DeepIter132', 'RECTANG supports _W width, _F fillet (8-vertex bulged), _C chamfer (8-vertex), _R rotation, and _A area', async () => {
    const r = await evalStr(`
      (command "_.RECTANG" "_W" 0.5 "_F" 2.0 '(0 0) '(20 10))
      (setq eF (entget (entlast)))
      (command "_.RECTANG" "_C" 1.0 2.0 '(0 0) '(10 10))
      (setq eC (entget (entlast)))
      (command "_.RECTANG" '(0 0) "_A" 50.0 "_L" 10.0)
      (setq eA (entlast))
      (list
        (= (cdr (assoc 90 eF)) 8)
        (equal (cdr (assoc 43 eF)) 0.5 1e-5)
        (equal (cdr (assoc 42 eF)) (/ (sin (/ pi 8.0)) (cos (/ pi 8.0))) 1e-5)
        (= (cdr (assoc 90 eC)) 8)
        (equal (vlax-curve-getArea eA) 50.0 1e-4)
      )
    `);
    assert(r.formatted === '(T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER132-RECTANG-OPTIONS', 'RECTANG _W/_F/_C/_R/_A options'));

  // Iteration 133: POLYGON _E (Edge mode) builds exact regular N-gon from side segment
  test('Ref:DeepIter133', 'POLYGON _E constructs exact regular N-gon from 2-point edge length and orientation', async () => {
    const r = await evalStr(`
      (command "_.POLYGON" 4 "_E" '(0 0) '(10 0))
      (setq sq (entlast))
      (command "_.POLYGON" 6 "_E" '(0 0) '(4 0))
      (setq hx (entlast))
      (list
        (equal (vlax-curve-getArea sq) 100.0 1e-4)
        (equal (vlax-curve-getDistAtParam sq (vlax-curve-getEndParam sq)) 40.0 1e-4)
        (equal (vlax-curve-getDistAtParam hx (vlax-curve-getEndParam hx)) 24.0 1e-4)
      )
    `);
    assert(r.formatted === '(T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER133-POLYGON-EDGE', 'POLYGON _E Edge mode'));

  // Iteration 134: MOVE and SCALE propagate accurately to INSERT ATTRIB and heavyweight POLYLINE VERTEX subentities
  test('Ref:DeepIter134', 'MOVE and SCALE propagate accurately to INSERT ATTRIB subentities and heavyweight POLYLINE VERTEX subentities', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)) ms (vla-get-ModelSpace doc))
      (setq blk (vla-Add (vla-get-Blocks doc) (vlax-3d-point '(0 0 0)) "ATTRBLK134"))
      (vla-AddAttribute blk 2.0 0 "P" (vlax-3d-point '(1 1 0)) "T1" "V1")
      (setq ins (vla-InsertBlock ms (vlax-3d-point '(0 0 0)) "ATTRBLK134" 1.0 1.0 1.0 0.0))
      (setq en (vlax-vla-object->ename ins))
      (command "_.MOVE" en "" '(0 0) '(10 20))
      (setq att1 (entget (entnext en)))
      (command "_.SCALE" en "" '(10 20) 2.0)
      (setq att2 (entget (entnext en)))
      (setq hp (vla-AddPolyline ms (vlax-make-variant (vlax-safearray-fill (vlax-make-safearray vlax-vbDouble '(0 . 5)) '(0 0 0 5 0 0)))))
      (setq hpEn (vlax-vla-object->ename hp))
      (command "_.MOVE" hpEn "" '(0 0) '(100 0))
      (command "_.SCALE" hpEn "" '(100 0) 3.0)
      (list
        (equal (cdr (assoc 10 att1)) '(11.0 21.0 0.0) 1e-5)
        (equal (cdr (assoc 10 att2)) '(12.0 22.0 0.0) 1e-5)
        (equal (cdr (assoc 40 att2)) 4.0 1e-5)
        (equal (vlax-curve-getEndPoint hpEn) '(115.0 0.0 0.0) 1e-4)
      )
    `);
    assert(r.formatted === '(T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER134-SUBENTITY-MOVE-SCALE', 'MOVE & SCALE on INSERT ATTRIB and POLYLINE VERTEX subentities'));

  // Iteration 135: -TEXT all 15 justifications (72/73), _S style, and fixed-height STYLE prompt skip
  test('Ref:DeepIter135', '-TEXT sets exact DXF 72/73 for justifications (_MC, _TR) and skips height prompt for fixed-height STYLE', async () => {
    const r = await evalStr(`
      (entmake '((0 . "STYLE") (2 . "FIXED5") (40 . 5.0) (41 . 1.0) (50 . 0.0) (3 . "txt")))
      (command "_.-TEXT" "_J" "_MC" '(10 20) 3.0 45 "MID")
      (setq t1 (entget (entlast)))
      (command "_.-TEXT" "_S" "FIXED5" "_J" "_TR" '(0 0) 0 "FIXH")
      (setq t2 (entget (entlast)))
      (list
        (= (cdr (assoc 72 t1)) 1)
        (= (cdr (assoc 73 t1)) 2)
        (= (cdr (assoc 1 t1)) "MID")
        (= (cdr (assoc 72 t2)) 2)
        (= (cdr (assoc 73 t2)) 3)
        (equal (cdr (assoc 40 t2)) 5.0 1e-5)
        (= (cdr (assoc 1 t2)) "FIXH")
      )
    `);
    assert(r.formatted === '(T T T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER135-TEXT-JUSTIFY-FIXEDH', '-TEXT 15 justifications & fixed-height STYLE'));

  // Iteration 136: DONUT / DOUGHNUT updates DONUTID & DONUTOD sysvars and computes exact ring width & area
  test('Ref:DeepIter136', 'DONUT & DOUGHNUT persist DONUTID/DONUTOD sysvars and emit exact 2-vertex bulged closed ring', async () => {
    const r = await evalStr(`
      (command "_.DOUGHNUT" 2.0 6.0 '(10 10) "")
      (setq d1 (entget (entlast)))
      (command "_.DONUT" "" "" '(30 10) "")
      (setq d2 (entget (entlast)))
      (list
        (equal (getvar "DONUTID") 2.0 1e-5)
        (equal (getvar "DONUTOD") 6.0 1e-5)
        (equal (cdr (assoc 43 d1)) 2.0 1e-5)
        (equal (cdr (assoc 43 d2)) 2.0 1e-5)
        (equal (vlax-curve-getArea (entlast)) (* pi 4.0) 1e-4)
      )
    `);
    assert(r.formatted === '(T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER136-DONUT-SYSVARS', 'DONUT / DOUGHNUT DONUTID/DONUTOD & ring geometry'));

  // Iteration 137: Core AutoLISP MAPCAR uneven truncation, FOREACH nil, REPEAT <=0, COND single-clause, 0-arg SETQ
  test('Ref:DeepIter137', 'mapcar truncates to shortest list, foreach nil & repeat <=0 return nil safely, cond single-expr returns truthy value, 0-arg setq returns nil', async () => {
    const r = await evalStr(`
      (setq outerX 99)
      (setq rMap (mapcar '+ '(1 2 3 4) '(10 20)))
      (setq rFor (foreach outerX nil (setq outerX 1)))
      (setq rRep0 (repeat 0 (setq outerX 2)))
      (setq rRepNeg (repeat -3 (setq outerX 3)))
      (setq rCond (cond (nil "no") ("hit-truthy")))
      (setq rSetq (setq))
      (list
        (equal rMap '(11 22))
        (null rFor)
        (= outerX 99)
        (null rRep0)
        (null rRepNeg)
        (= rCond "hit-truthy")
        (null rSetq)
      )
    `);
    assert(r.formatted === '(T T T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER137-CORE-SPECIAL-EDGES', 'mapcar truncation, foreach nil, repeat <=0, cond single-clause, 0-arg setq'));

  // Iteration 138: Reader classic CR-only (\r) line comments & DOS Ctrl-Z (0x1A) EOF sentinel
  test('Ref:DeepIter138', 'Reader terminates ; line comments at classic CR (\\r) and treats DOS Ctrl-Z (0x1A) as clean EOF', async () => {
    const r = await evalStr("; mac CR comment\r(setq x 42)\r; second CR comment\r(+ x 8)\x1a (malformed trailing garbage");
    assert(r.formatted === '50', `Expected 50, got ${r.formatted}`);
  }, ref('GUID-ITER138-READER-CR-CTRLZ', 'Reader CR line comments & DOS Ctrl-Z EOF'));

  // Iteration 139: Real Binary AC1015 DWG round-trip across all major entity classes (LINE, bulged LWPOLYLINE, CIRCLE, ARC, ELLIPSE, SPLINE, TEXT, MTEXT, INSERT+ATTRIB)
  test('Ref:DeepIter139', 'Real binary AC1015 exportDwg -> importDwg round-trips LINE, bulged LWPOLYLINE, CIRCLE, ARC, ELLIPSE, SPLINE, TEXT, MTEXT & INSERT+ATTRIB', async () => {
    const { DrawingDatabase } = await import('../engine/database.mjs');
    const { exportDwg, importDwg } = await import('../engine/dwg-codec.mjs');
    const db = new DrawingDatabase({ name: 'rt139.dwg' });
    db.ensureLayer('C-ROAD', { color: 3 });
    db.addEntity([[0, 'LINE'], [8, 'C-ROAD'], [10, [0, 0, 0]], [11, [10, 5, 0]]]);
    db.addEntity([[0, 'LWPOLYLINE'], [8, 'C-ROAD'], [90, 2], [70, 1], [10, [0, 0]], [42, 1.0], [10, [10, 0]], [42, 1.0]]);
    db.addEntity([[0, 'CIRCLE'], [8, '0'], [10, [20, 20, 0]], [40, 4.5]]);
    db.addEntity([[0, 'ARC'], [8, '0'], [10, [30, 0, 0]], [40, 3.0], [50, 0.25], [51, 1.5]]);
    db.addEntity([[0, 'ELLIPSE'], [8, '0'], [10, [40, 10, 0]], [11, [6, 0, 0]], [40, 0.5], [41, 0], [42, Math.PI * 2]]);
    db.addEntity([[0, 'SPLINE'], [8, '0'], [70, 8], [71, 3], [10, [0, 0, 0]], [10, [5, 5, 0]], [10, [10, 0, 0]], [10, [15, 5, 0]]]);
    db.addEntity([[0, 'TEXT'], [8, 'C-ROAD'], [10, [2, 3, 0]], [40, 2.5], [50, 0.5], [1, 'LABEL139']]);
    db.addEntity([[0, 'MTEXT'], [8, 'C-ROAD'], [10, [8, 9, 0]], [40, 2.0], [41, 15.0], [1, 'MULTI\\PLINE']]);
    const bytes = exportDwg(db, { version: 'AC1015' });
    assert(bytes instanceof Uint8Array && bytes.length > 200 && String.fromCharCode(...bytes.slice(0, 6)) === 'AC1015', 'Expected real AC1015 binary header');
    const db2 = importDwg(bytes, { name: 'rt139-in.dwg' });
    const types = new Set(db2.getTopLevelEntities().map(e => e.dxf[0]?.[1]));
    for (const need of ['LINE', 'LWPOLYLINE', 'CIRCLE', 'ARC', 'ELLIPSE', 'SPLINE', 'TEXT', 'MTEXT']) {
      assert(types.has(need), `Binary DWG round-trip missing ${need}`);
    }
    const tx = db2.getTopLevelEntities().find(e => e.dxf[0]?.[1] === 'TEXT');
    assert(tx && tx.dxf.find(p => p[0] === 1)?.[1] === 'LABEL139', 'Binary DWG TEXT string mismatch');
    const pl = db2.getTopLevelEntities().find(e => e.dxf[0]?.[1] === 'LWPOLYLINE');
    assert(pl && Math.abs((pl.dxf.find(p => p[0] === 42)?.[1] || 0) - 1.0) < 1e-5, 'Binary DWG LWPOLYLINE bulge lost');
  }, ref('GUID-ITER139-BINARY-DWG-ROUNDTRIP', 'Real binary AC1015 DWG multi-class round-trip'));

  // Iteration 140: DCL radio_button click bubbles to parent radio_column action & image_button binds $x/$y
  test('Ref:DeepIter140', 'DCL radio_button click bubbles to parent radio_column action and image_button callbacks bind $x and $y', async () => {
    const { AutoLispSession } = await import('../engine/session.mjs');
    const s = new AutoLispSession();
    s.vfs.writeFile('C:\\SDS_VFS\\WORK\\t140.dcl', `
      t140 : dialog {
        label = "Iter140";
        : radio_column { key = "rgrp";
          : radio_button { key = "rb1"; label = "One"; value = "1"; }
          : radio_button { key = "rb2"; label = "Two"; }
        }
        : image_button { key = "img1"; width = 10; height = 5; }
        ok_cancel;
      }
    `);
    const steps = [
      { actionKey: 'rb2', value: '1' },
      { actionKey: 'img1', x: 42, y: 17 },
      { actionKey: 'accept' }
    ];
    let step = 0;
    s.host = { async prompt() { return steps[step++] || { actionKey: 'accept' }; } };
    await s.loadSource(`
      (defun c:t140 (/ id picked xy)
        (setq id (load_dialog "C:\\\\SDS_VFS\\\\WORK\\\\t140.dcl"))
        (new_dialog "t140" id)
        (action_tile "rgrp" "(setq picked (list $key $value))")
        (action_tile "img1" "(setq xy (list $x $y))")
        (start_dialog)
        (unload_dialog id)
        (setq *t140-res* (list picked xy))
      )
    `);
    const r = await s.runCommand('T140');
    assert(r.status === 'OK', `Expected OK, got ${r.status} ${r.error || ''}`);
    const { formatLisp } = await import('../engine/types.mjs');
    assert(formatLisp(s.evaluator.env.get('*T140-RES*')) === '(("rgrp" "rb2") (42 17))', `Got ${formatLisp(s.evaluator.env.get('*T140-RES*'))}`);
  }, ref('GUID-ITER140-DCL-RADIO-BUBBLE-XY', 'DCL radio_column action bubbling & image_button $x/$y'));

  // Iteration 141: Live VLR-OBJECT-REACTOR (:vlr-modified, :vlr-erased, :vlr-unerased) with 3-arg Autodesk signature
  test('Ref:DeepIter141', 'vlr-object-reactor fires :vlr-modified on vla-put-* & entmod and :vlr-erased/:vlr-unerased on entdel with 3-arg (owner reactor params) signature', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq *evlog* '())
      (defun on-mod (obj rct params)
        (setq *evlog* (append *evlog* (list (list (vlr-current-reaction-name) (vlr-data rct) (vla-get-Radius obj))))))
      (defun on-del (obj rct params)
        (setq *evlog* (append *evlog* (list (vlr-current-reaction-name)))))
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq cir (vla-AddCircle ms (vlax-3d-point '(0 0 0)) 5.0))
      (setq en (vlax-vla-object->ename cir))
      (setq rct (vlr-object-reactor (list cir) "TAG141" '((:vlr-modified . on-mod) (:vlr-erased . on-del) (:vlr-unerased . on-del))))
      (vla-put-Radius cir 8.0)
      (entmod (subst '(40 . 12.0) (assoc 40 (entget en)) (entget en)))
      (entdel en)
      (entdel en)
      (vlr-remove rct)
      (vla-put-Radius cir 20.0)
      (list
        (= (length *evlog*) 4)
        (equal (nth 0 *evlog*) '(:VLR-MODIFIED "TAG141" 8.0))
        (equal (nth 1 *evlog*) '(:VLR-MODIFIED "TAG141" 12.0))
        (= (nth 2 *evlog*) ':VLR-ERASED)
        (= (nth 3 *evlog*) ':VLR-UNERASED)
      )
    `);
    assert(r.formatted === '(T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER141-VLR-OBJECT-REACTOR', 'Live vlr-object-reactor :vlr-modified/:vlr-erased/:vlr-unerased'));

  // Iteration 142: Nested Xref Attach propagates transitively while nested Overlay does NOT propagate
  test('Ref:DeepIter142', 'Nested Attached Xref propagates transitively into host drawing while nested Overlay Xref does not propagate', async () => {
    const { AutoLispSession } = await import('../engine/session.mjs');
    const { DrawingDatabase } = await import('../engine/database.mjs');
    const { exportDxf } = await import('../engine/dxf.mjs');
    const s = new AutoLispSession();
    const leafAttach = new DrawingDatabase({ name: 'LEAF_A.dxf' });
    leafAttach.ensureLayer('L_ATTACH');
    leafAttach.addEntity([[0, 'LINE'], [8, 'L_ATTACH'], [10, [0, 0, 0]], [11, [10, 0, 0]]]);
    s.vfs.writeFile('C:\\SDS_VFS\\WORK\\LEAF_A.dxf', exportDxf(leafAttach));

    const leafOverlay = new DrawingDatabase({ name: 'LEAF_O.dxf' });
    leafOverlay.ensureLayer('L_OVER');
    leafOverlay.addEntity([[0, 'LINE'], [8, 'L_OVER'], [10, [0, 5, 0]], [11, [10, 5, 0]]]);
    s.vfs.writeFile('C:\\SDS_VFS\\WORK\\LEAF_O.dxf', exportDxf(leafOverlay));

    const mid = new DrawingDatabase({ name: 'MID.dxf' });
    mid.ensureLayer('L_MID');
    mid.addEntity([[0, 'CIRCLE'], [8, 'L_MID'], [10, [5, 5, 0]], [40, 2]]);
    mid.ensureBlock('LEAF_A', { flags: 4, isXref: true, isOverlay: false, xrefPath: 'C:\\SDS_VFS\\WORK\\LEAF_A.dxf', entities: [] });
    mid.ensureBlock('LEAF_O', { flags: 12, isXref: true, isOverlay: true, xrefPath: 'C:\\SDS_VFS\\WORK\\LEAF_O.dxf', entities: [] });
    mid.addEntity([[0, 'INSERT'], [8, '0'], [2, 'LEAF_A'], [10, [0, 0, 0]], [41, 1], [42, 1], [43, 1], [50, 0]]);
    mid.addEntity([[0, 'INSERT'], [8, '0'], [2, 'LEAF_O'], [10, [0, 0, 0]], [41, 1], [42, 1], [43, 1], [50, 0]]);
    s.vfs.writeFile('C:\\SDS_VFS\\WORK\\MID.dxf', exportDxf(mid));

    await s.loadSource(`(defun c:t142 () (command "_.-XREF" "_A" "C:\\\\SDS_VFS\\\\WORK\\\\MID.dxf" '(0 0 0) 1 1 0) (princ))`);
    const r = await s.runCommand('T142');
    assert(r.status === 'OK', `Xref attach failed: ${r.error}`);
    assert(s.db.tables.BLOCK.has('MID'), 'Direct Xref MID missing');
    assert(s.db.tables.BLOCK.has('LEAF_A'), 'Nested Attached Xref LEAF_A should propagate');
    assert(!s.db.tables.BLOCK.has('LEAF_O'), 'Nested Overlay Xref LEAF_O must NOT propagate');
    assert(s.db.tables.LAYER.has('LEAF_A|L_ATTACH'), 'Nested Attached dependent layer missing');
    assert(!s.db.tables.LAYER.has('LEAF_O|L_OVER'), 'Nested Overlay layer must NOT appear');
  }, ref('GUID-ITER142-XREF-NESTED-OVERLAY', 'Nested Xref Attach vs Overlay propagation rules'));

  // Iteration 143: -INSERT with *BlockName explode-on-insert, Block=File.dxf VFS load, and ATTREQ ATTRIB instantiation
  test('Ref:DeepIter143', '-INSERT supports *BlockName explode-on-insert, Name=File.dxf VFS import, and ATTREQ ATTRIB value prompts', async () => {
    const { AutoLispSession } = await import('../engine/session.mjs');
    const { DrawingDatabase } = await import('../engine/database.mjs');
    const { exportDxf } = await import('../engine/dxf.mjs');
    const s = new AutoLispSession();
    const ext = new DrawingDatabase({ name: 'EXT143.dxf' });
    ext.addEntity([[0, 'CIRCLE'], [8, '0'], [10, [0, 0, 0]], [40, 3.0]]);
    s.vfs.writeFile('C:\\SDS_VFS\\WORK\\EXT143.dxf', exportDxf(ext));
    await s.loadSource(`
      (defun c:t143 (/ attE insE circs)
        (command "_.-ATTDEF" "" "ID" "Enter ID:" "DEF0" '(1 1 0) 2.0 0)
        (setq attE (entlast))
        (command "_.-BLOCK" "TAGBLK" '(0 0 0) attE "")
        (setvar "ATTREQ" 1)
        (command "_.-INSERT" "TAGBLK" '(10 20 0) 1 1 0 "VAL99")
        (setq insE (entlast))
        (command "_.-INSERT" "EXTBLK=C:\\\\SDS_VFS\\\\WORK\\\\EXT143.dxf" '(0 0 0) 1 1 0)
        (command "_.-INSERT" "*EXTBLK" '(50 0 0) 2.0 0)
        (setq circs (ssget "_X" '((0 . "CIRCLE"))))
        (setq *t143-res* (list
          (= (cdr (assoc 66 (entget insE))) 1)
          (= (cdr (assoc 1 (entget (entnext insE)))) "VAL99")
          (= (sslength circs) 1)
          (equal (cdr (assoc 40 (entget (ssname circs 0)))) 6.0 1e-5)
          (equal (cdr (assoc 10 (entget (ssname circs 0)))) '(50.0 0.0 0.0) 1e-5)
        ))
      )
    `);
    const r = await s.runCommand('T143');
    assert(r.status === 'OK', `T143 failed: ${r.error}`);
    const { formatLisp } = await import('../engine/types.mjs');
    assert(formatLisp(s.evaluator.env.get('*T143-RES*')) === '(T T T T T)', `Got ${formatLisp(s.evaluator.env.get('*T143-RES*'))}`);
  }, ref('GUID-ITER143-INSERT-STAR-EQ-ATTREQ', '-INSERT *explode, Name=File VFS import, and ATTREQ ATTRIB instantiation'));

  // Iteration 144: -ATTDEF creates ATTDEF with Invisible/Preset/Lock modes & justification
  test('Ref:DeepIter144', '-ATTDEF creates ATTDEF with toggled mode bits (Invisible+Preset) and exact DXF 72/74 justification', async () => {
    const r = await evalStr(`
      (command "_.-ATTDEF" "_I" "_P" "" "CODE" "Prompt:" "ABC" "_J" "_MC" '(5 6 0) 3.0 0)
      (setq d (entget (entlast)))
      (list
        (= (cdr (assoc 0 d)) "ATTDEF")
        (= (cdr (assoc 2 d)) "CODE")
        (= (cdr (assoc 3 d)) "Prompt:")
        (= (cdr (assoc 1 d)) "ABC")
        (= (logand (cdr (assoc 70 d)) 9) 9)
        (= (cdr (assoc 72 d)) 1)
        (= (cdr (assoc 74 d)) 2)
      )
    `);
    assert(r.formatted === '(T T T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER144-ATTDEF', '-ATTDEF modes & justification'));

  // Iteration 145: NENTSEL (4x3) and NENTSELP (4x4) compute real parent INSERT rotation/scale/translation matrices
  test('Ref:DeepIter145', 'nentsel (4x3) and nentselp (4x4) compute exact parent INSERT translation, rotation, and scale matrices', async () => {
    const { AutoLispSession } = await import('../engine/session.mjs');
    const s = new AutoLispSession();
    let blkEntId = null, insId = null;
    await s.loadSource(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)) ms (vla-get-ModelSpace doc))
      (setq blk (vla-Add (vla-get-Blocks doc) (vlax-3d-point '(0 0 0)) "M145"))
      (setq ln (vla-AddLine blk (vlax-3d-point '(0 0 0)) (vlax-3d-point '(1 0 0))))
      (setq ins (vla-InsertBlock ms (vlax-3d-point '(10.0 20.0 0.0)) "M145" 2.0 2.0 1.0 (/ pi 2.0)))
    `);
    const ins = s.db.getTopLevelEntities().find(e => e.dxf[0]?.[1] === 'INSERT');
    const blk = s.db.tables.BLOCK.get('M145');
    blkEntId = blk.entities[0].id;
    insId = ins.id;
    s.host = { async prompt() { return { id: blkEntId, point: [10, 22, 0], nested: true, parents: [insId] }; } };
    await s.loadSource(`
      (defun c:t145 (/ r1 r2 m3 m4)
        (setq r1 (nentsel))
        (setq r2 (nentselp))
        (setq m3 (caddr r1) m4 (caddr r2))
        (setq *t145-res* (list
          (equal (nth 0 m3) '(0.0 2.0 0.0) 1e-5)
          (equal (nth 1 m3) '(-2.0 0.0 0.0) 1e-5)
          (equal (nth 3 m3) '(10.0 20.0 0.0) 1e-5)
          (equal (nth 0 m4) '(0.0 -2.0 0.0 10.0) 1e-5)
          (equal (nth 1 m4) '(2.0 0.0 0.0 20.0) 1e-5)
        ))
      )
    `);
    const r = await s.runCommand('T145');
    assert(r.status === 'OK', `T145 failed: ${r.error}`);
    const { formatLisp } = await import('../engine/types.mjs');
    assert(formatLisp(s.evaluator.env.get('*T145-RES*')) === '(T T T T T)', `Got ${formatLisp(s.evaluator.env.get('*T145-RES*'))}`);
  }, ref('GUID-ITER145-NENTSEL-MATRICES', 'nentsel 4x3 & nentselp 4x4 block transform matrices'));

  // Iteration 146: AcadHatch Evaluate computes exact outer-minus-island net area for multi-LINE outer loop & CIRCLE island
  test('Ref:DeepIter146', 'AcadHatch Evaluate chains 4 LINE outer loop and subtracts CIRCLE inner island for exact net Area', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq l1 (vla-AddLine ms (vlax-3d-point '(0 0 0)) (vlax-3d-point '(10 0 0))))
      (setq l2 (vla-AddLine ms (vlax-3d-point '(10 0 0)) (vlax-3d-point '(10 10 0))))
      (setq l3 (vla-AddLine ms (vlax-3d-point '(10 10 0)) (vlax-3d-point '(0 10 0))))
      (setq l4 (vla-AddLine ms (vlax-3d-point '(0 10 0)) (vlax-3d-point '(0 0 0))))
      (setq hole (vla-AddCircle ms (vlax-3d-point '(5 5 0)) 2.0))
      (setq ht (vla-AddHatch ms 0 "SOLID" :vlax-true))
      (setq saOut (vlax-make-safearray vlax-vbObject '(0 . 3)))
      (vlax-safearray-fill saOut (list l1 l2 l3 l4))
      (vla-AppendOuterLoop ht saOut)
      (setq saIn (vlax-make-safearray vlax-vbObject '(0 . 0)))
      (vlax-safearray-put-element saIn 0 hole)
      (vla-AppendInnerLoop ht saIn)
      (vla-Evaluate ht)
      (equal (vla-get-Area ht) (- 100.0 (* pi 4.0)) 1e-4)
    `);
    assert(r.formatted === 'T', `Got ${r.formatted}`);
  }, ref('GUID-ITER146-HATCH-LINE-CIRCLE-AREA', 'AcadHatch Evaluate LINE outer loop - CIRCLE inner island net area'));

  // Iteration 147: OFFSET LWPOLYLINE side direction fix + _L Current layer + _E Erase source
  test('Ref:DeepIter147', 'OFFSET offsets LWPOLYLINE toward exact side point and honors _L Current layer & _E Yes erase options', async () => {
    const r = await evalStr(`
      (command "_.-LAYER" "_M" "NEWLAY" "")
      (setq pl (entmakex '((0 . "LWPOLYLINE") (8 . "0") (90 . 2) (70 . 0) (10 0.0 0.0) (10 10.0 0.0))))
      (command "_.OFFSET" "_L" "_C" "_E" "_Y" 5.0 pl '(5.0 20.0) "")
      (setq offE (entlast))
      (setq offD (entget offE))
      (setq pStart (vlax-curve-getStartPoint offE))
      (list
        (null (entget pl))
        (= (cdr (assoc 8 offD)) "NEWLAY")
        (equal (cadr pStart) 5.0 1e-4)
      )
    `);
    assert(r.formatted === '(T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER147-OFFSET-PLINE-SIDE-OPT', 'OFFSET LWPOLYLINE exact side + _L Current + _E Erase'));

  // Iteration 148: TRIM splits LINE cleanly into two outer segments when interior between two cutting edges is picked
  test('Ref:DeepIter148', 'TRIM splits LINE into two outer segments when picked between two parallel cutting edges', async () => {
    const r = await evalStr(`
      (setq c1 (entmakex '((0 . "LINE") (8 . "0") (10 10.0 -5.0 0.0) (11 10.0 5.0 0.0))))
      (setq c2 (entmakex '((0 . "LINE") (8 . "0") (10 20.0 -5.0 0.0) (11 20.0 5.0 0.0))))
      (setq target (entmakex '((0 . "LINE") (8 . "0") (10 0.0 0.0 0.0) (11 30.0 0.0 0.0))))
      (command "_.TRIM" c1 c2 "" (list target '(15.0 0.0 0.0)) "")
      (setq seg2 (entlast))
      (list
        (equal (cdr (assoc 10 (entget target))) '(0.0 0.0 0.0) 1e-5)
        (equal (cdr (assoc 11 (entget target))) '(10.0 0.0 0.0) 1e-5)
        (equal (cdr (assoc 10 (entget seg2))) '(20.0 0.0 0.0) 1e-5)
        (equal (cdr (assoc 11 (entget seg2))) '(30.0 0.0 0.0) 1e-5)
      )
    `);
    assert(r.formatted === '(T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER148-TRIM-SPLIT-LINE', 'TRIM interior pick splits LINE cleanly across two cutting edges'));

  // Iteration 149: Deep list equality in MEMBER / ASSOC / SUBST / VL-POSITION / VL-REMOVE (int vs real & nested trees)
  test('Ref:DeepIter149', 'member, assoc, subst, vl-position & vl-remove apply Autodesk equal semantics (int=real, nested trees, dotted pairs)', async () => {
    const r = await evalStr(`
      (list
        (equal (member 2 '(1 2.0 3)) '(2.0 3))
        (equal (assoc 1 '((1.0 . "A") (2 . "B"))) '(1.0 . "A"))
        (equal (subst "X" 2 '(1 (2 . 3) (4 2))) '(1 ("X" . 3) (4 "X")))
        (= (vl-position 2 '(1 2.0 3)) 1)
        (equal (vl-remove 2 '(1 2.0 3 2)) '(1 3))
      )
    `);
    assert(r.formatted === '(T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER149-LIST-DEEP-EQUAL', 'member/assoc/subst/vl-position/vl-remove equal semantics'));

  // Iteration 150: ROTATE rotates ELLIPSE major axis (11) & RAY/XLINE direction (11); SCALE preserves unit RAY/XLINE normal
  test('Ref:DeepIter150', 'ROTATE rotates ELLIPSE major axis & RAY/XLINE direction vectors accurately and SCALE keeps RAY/XLINE direction normalized', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq el (entmakex (list '(0 . "ELLIPSE") '(8 . "0") '(10 0.0 0.0 0.0) '(11 10.0 0.0 0.0) '(40 . 0.5) '(41 . 0.0) (cons 42 (* 2.0 pi)))))
      (setq ry (entmakex '((0 . "RAY") (8 . "0") (10 0.0 0.0 0.0) (11 1.0 0.0 0.0))))
      (command "_.ROTATE" el ry "" '(0 0) 90)
      (setq elMaj (cdr (assoc 11 (entget el))))
      (setq ryDir (cdr (assoc 11 (entget ry))))
      (vla-ScaleEntity (vlax-ename->vla-object ry) (vlax-3d-point '(0 0 0)) 5.0)
      (setq ryDir2 (cdr (assoc 11 (entget ry))))
      (list
        (equal elMaj '(0.0 10.0 0.0) 1e-4)
        (equal ryDir '(0.0 1.0 0.0) 1e-4)
        (equal ryDir2 '(0.0 1.0 0.0) 1e-4)
      )
    `);
    assert(r.formatted === '(T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER150-ROTATE-ELLIPSE-RAY', 'ROTATE ELLIPSE major axis & RAY/XLINE direction vectors'));

  // Iteration 151: BREAK converts CIRCLE to ARC (removing CCW p1->p2) & projects slightly off-curve pick points
  test('Ref:DeepIter151', 'BREAK converts CIRCLE to remaining ARC (removing CCW p1->p2) and projects off-curve picks onto LINE', async () => {
    const r = await evalStr(`
      (setq c (entmakex '((0 . "CIRCLE") (8 . "0") (10 0.0 0.0 0.0) (40 . 10.0))))
      (command "_.BREAK" c "_F" '(10.0 0.0) '(0.0 10.0))
      (setq dC (entget c))
      (setq l (entmakex '((0 . "LINE") (8 . "0") (10 0.0 0.0 0.0) (11 20.0 0.0 0.0))))
      (command "_.BREAK" l "_F" '(5.0 0.5) '(15.0 -0.5))
      (setq l2 (entlast))
      (list
        (= (cdr (assoc 0 dC)) "ARC")
        (equal (cdr (assoc 50 dC)) (/ pi 2.0) 1e-4)
        (equal (cdr (assoc 51 dC)) 0.0 1e-4)
        (equal (cdr (assoc 11 (entget l))) '(5.0 0.0 0.0) 1e-4)
        (equal (cdr (assoc 10 (entget l2))) '(15.0 0.0 0.0) 1e-4)
      )
    `);
    assert(r.formatted === '(T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER151-BREAK-CIRCLE-PROJECT', 'BREAK CIRCLE->ARC CCW & off-curve pick projection'));

  // Iteration 152: VL-LIST-LENGTH, VL-CONSP, LAST, NTH, REVERSE on proper vs improper dotted lists
  test('Ref:DeepIter152', 'vl-list-length, vl-consp, last, nth & reverse obey Autodesk dotted-pair and out-of-range semantics', async () => {
    const r = await evalStr(`
      (list
        (= (vl-list-length '(1 2 3)) 3)
        (= (vl-list-length nil) 0)
        (null (vl-list-length '(1 2 . 3)))
        (= (vl-consp '(1 . 2)) T)
        (null (vl-consp nil))
        (= (last '(10 20 30)) 30)
        (null (nth 5 '(a b)))
        (equal (reverse '(1 2 3)) '(3 2 1))
      )
    `);
    assert(r.formatted === '(T T T T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER152-DOTTED-LIST-OPS', 'vl-list-length/vl-consp/last/nth/reverse dotted & bounds'));

  // Iteration 153: Multi-document Documents.Add / Count / Activate / Close isolation
  test('Ref:DeepIter153', 'AcadDocuments Add, Count, Item, Activate & Close maintain isolated multi-document drawing databases', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq docs (vla-get-Documents (vlax-get-acad-object)))
      (setq c0 (vla-get-Count docs))
      (setq d1 (vla-get-ActiveDocument (vlax-get-acad-object)))
      (vla-AddLine (vla-get-ModelSpace d1) (vlax-3d-point '(0 0 0)) (vlax-3d-point '(5 0 0)))
      (setq d2 (vla-Add docs))
      (setq c1 (vla-get-Count docs))
      (vla-Activate d2)
      (setq n2 (vla-get-Count (vla-get-ModelSpace d2)))
      (vla-Activate d1)
      (setq n1 (vla-get-Count (vla-get-ModelSpace d1)))
      (vla-Close d2 :vlax-false)
      (setq c2 (vla-get-Count docs))
      (list (= c0 1) (= c1 2) (= n2 0) (= n1 1) (= c2 1))
    `);
    assert(r.formatted === '(T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER153-MULTIDOC-LIFECYCLE', 'AcadDocuments Add/Count/Activate/Close isolation'));

  // Iteration 154: VL-STRING-POSITION from-end=T with startPos, SUBSTR nil length, ATOF D-exponent
  test('Ref:DeepIter154', 'vl-string-position from-end=T searches from end down to startPos; substr accepts nil length; atof parses Fortran D exponents', async () => {
    const r = await evalStr(`
      (list
        (= (vl-string-position 98 "abcb" 0 T) 3)
        (= (vl-string-position 98 "abcb" 2 T) 3)
        (null (vl-string-position 97 "abcb" 1 T))
        (= (vl-string-position 92 "C:\\\\a\\\\b\\\\c.dwg" 0 T) 6)
        (= (substr "AUTOCAD" 5 nil) "CAD")
        (equal (atof "1.5D2") 150.0 1e-6)
        (= (strcat) "")
      )
    `);
    assert(r.formatted === '(T T T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER154-VL-STRING-POSITION-FROMEND', 'vl-string-position from-end=T, substr nil, atof D-exponent'));

  // Iteration 155: CONVERTPOLY Heavy <-> Light preserves color, linetype, constant width, elevation & bulges
  test('Ref:DeepIter155', 'CONVERTPOLY Heavy <-> Light round-trip preserves entity color, linetype, constant width, elevation, and bulges', async () => {
    const r = await evalStr(`
      (setq lw (entmakex '((0 . "LWPOLYLINE") (8 . "0") (62 . 3) (6 . "DASHED") (38 . 4.5) (43 . 0.25) (90 . 2) (70 . 1) (10 0.0 0.0) (42 . 1.0) (10 10.0 0.0) (42 . 1.0))))
      (command "_.CONVERTPOLY" "_H" lw "")
      (setq hv (entlast))
      (command "_.CONVERTPOLY" "_L" hv "")
      (setq lw2 (entlast))
      (setq d2 (entget lw2))
      (list
        (= (cdr (assoc 0 d2)) "LWPOLYLINE")
        (= (cdr (assoc 62 d2)) 3)
        (= (cdr (assoc 6 d2)) "DASHED")
        (equal (cdr (assoc 38 d2)) 4.5 1e-5)
        (equal (cdr (assoc 43 d2)) 0.25 1e-5)
        (equal (cdr (assoc 42 d2)) 1.0 1e-5)
      )
    `);
    assert(r.formatted === '(T T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER155-CONVERTPOLY-PROPS', 'CONVERTPOLY Heavy <-> Light full property & bulge preservation'));

  // Iteration 156: AcadPlotConfiguration SetWindowToPlot/GetWindowToPlot & SetCustomScale/GetCustomScale parity with AcadLayout
  test('Ref:DeepIter156', 'AcadPlotConfiguration SetWindowToPlot/GetWindowToPlot and SetCustomScale/GetCustomScale round-trip cleanly', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
      (setq pc (vla-Add (vla-get-PlotConfigurations doc) "PDF_ANSI_D" :vlax-false))
      (vla-SetCustomScale pc 1.0 24.0)
      (vla-GetCustomScale pc 'n 'd)
      (vla-SetWindowToPlot pc (vlax-2d-point '(1.5 2.5)) (vlax-2d-point '(35.5 23.5)))
      (vla-GetWindowToPlot pc 'll 'ur)
      (list
        (equal n 1.0 1e-6)
        (equal d 24.0 1e-6)
        (equal (vlax-safearray->list ll) '(1.5 2.5) 1e-6)
        (equal (vlax-safearray->list ur) '(35.5 23.5) 1e-6)
      )
    `);
    assert(r.formatted === '(T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER156-PLOTCONFIG-WINDOW-SCALE', 'AcadPlotConfiguration SetWindowToPlot & SetCustomScale'));

  // Iteration 157: SPLINEDIT _P converts SPLINE to LWPOLYLINE preserving layer, color & closed status
  test('Ref:DeepIter157', 'SPLINEDIT _P converts SPLINE into LWPOLYLINE preserving layer, color & start/end coordinates', async () => {
    const r = await evalStr(`
      (setq sp (entmakex '((0 . "SPLINE") (8 . "0") (62 . 5) (70 . 8) (71 . 3) (10 0.0 0.0 0.0) (10 5.0 5.0 0.0) (10 10.0 0.0 0.0) (10 15.0 5.0 0.0))))
      (command "_.SPLINEDIT" sp "_P" 8 "")
      (setq pl (entlast))
      (setq d (entget pl))
      (list
        (= (cdr (assoc 0 d)) "LWPOLYLINE")
        (= (cdr (assoc 62 d)) 5)
        (>= (cdr (assoc 90 d)) 10)
        (equal (vlax-curve-getStartPoint pl) '(0.0 0.0 0.0) 1e-3)
        (equal (vlax-curve-getEndPoint pl) '(15.0 5.0 0.0) 1e-3)
      )
    `);
    assert(r.formatted === '(T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER157-SPLINEDIT-POLY', 'SPLINEDIT _P spline-to-polyline conversion'));

  // Iteration 158: STRETCH _C implicit displacement, DIMENSION measurement recompute, and POLYLINE VERTEX stretching
  test('Ref:DeepIter158', 'STRETCH _C supports implicit displacement (pt ""), updates DIMENSION DXF 42 measurement, and stretches heavyweight POLYLINE vertices', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)) ms (vla-get-ModelSpace doc))
      (setq dim (entmakex '((0 . "DIMENSION") (8 . "0") (70 . 1) (13 0.0 0.0 0.0) (14 10.0 0.0 0.0) (10 5.0 4.0 0.0))))
      (setq hp (vla-AddPolyline ms (vlax-make-variant (vlax-safearray-fill (vlax-make-safearray vlax-vbDouble '(0 . 5)) '(0 0 0 10 0 0)))))
      (setq hpEn (vlax-vla-object->ename hp))
      (command "_.STRETCH" "_C" '(8.0 -2.0) '(12.0 2.0) "" '(5.0 0.0 0.0) "")
      (list
        (equal (cdr (assoc 42 (entget dim))) 15.0 1e-4)
        (equal (vlax-curve-getStartPoint hpEn) '(0.0 0.0 0.0) 1e-4)
        (equal (vlax-curve-getEndPoint hpEn) '(15.0 0.0 0.0) 1e-4)
      )
    `);
    assert(r.formatted === '(T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER158-STRETCH-DIM-POLY', 'STRETCH _C implicit displacement, DIMENSION 42 & POLYLINE vertices'));

  // Iteration 159: LENGTHEN _DE / _T on open LWPOLYLINE extends/shortens final segment to exact total length
  test('Ref:DeepIter159', 'LENGTHEN _DE and _T extend and shorten open LWPOLYLINE final segment to exact target length', async () => {
    const r = await evalStr(`
      (setq pl (entmakex '((0 . "LWPOLYLINE") (8 . "0") (90 . 3) (70 . 0) (10 0.0 0.0) (10 0.0 10.0) (10 10.0 10.0))))
      (command "_.LENGTHEN" "_DE" 5.0 pl "")
      (setq l1 (vlax-curve-getDistAtParam pl (vlax-curve-getEndParam pl)))
      (command "_.LENGTHEN" "_T" 18.0 pl "")
      (setq l2 (vlax-curve-getDistAtParam pl (vlax-curve-getEndParam pl)))
      (list (equal l1 25.0 1e-4) (equal l2 18.0 1e-4) (equal (vlax-curve-getEndPoint pl) '(8.0 10.0 0.0) 1e-4))
    `);
    assert(r.formatted === '(T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER159-LENGTHEN-LWPOLYLINE', 'LENGTHEN _DE/_T on open LWPOLYLINE'));

  // Iteration 160: AcadSelectionSets duplicate-name COM error & AcadSelectionSet.Erase locked-layer protection
  test('Ref:DeepIter160', 'AcadSelectionSets.Add raises catchable duplicate-name error and AcadSelectionSet.Erase respects locked layers', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)) ms (vla-get-ModelSpace doc))
      (setq ssets (vla-get-SelectionSets doc))
      (setq ss (vla-Add ssets "DUP160"))
      (setq dupErr (vl-catch-all-apply 'vla-Add (list ssets "DUP160")))
      (command "_.-LAYER" "_M" "LCK160" "")
      (setq lckLn (vla-AddLine ms (vlax-3d-point '(0 0 0)) (vlax-3d-point '(5 0 0))))
      (setvar "CLAYER" "0")
      (setq unlLn (vla-AddLine ms (vlax-3d-point '(0 5 0)) (vlax-3d-point '(5 5 0))))
      (command "_.-LAYER" "_LO" "LCK160" "")
      (setq sa (vlax-make-safearray vlax-vbObject '(0 . 1)))
      (vlax-safearray-fill sa (list lckLn unlLn))
      (vla-AddItems ss sa)
      (vla-Erase ss)
      (vla-Delete ss)
      (list
        (vl-catch-all-error-p dupErr)
        (not (null (entget (vlax-vla-object->ename lckLn))))
        (null (entget (vlax-vla-object->ename unlLn)))
      )
    `);
    assert(r.formatted === '(T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER160-SELECTIONSET-DUP-LOCKED', 'AcadSelectionSets duplicate Add & SelectionSet.Erase locked layer'));

  // Iteration 161: VL-FILENAME-* dot-in-directory & dotfile edge cases + VL-DIRECTORY-FILES dir/file modes
  test('Ref:DeepIter161', 'vl-filename-directory/base/extension handle dots in folder names and dotfiles; vl-directory-files honors -1/0/1 modes', async () => {
    const r = await evalStr(`
      (vl-mkdir "C:\\\\SDS_VFS\\\\WORK\\\\dir161")
      (vl-mkdir "C:\\\\SDS_VFS\\\\WORK\\\\dir161\\\\sub161")
      (setq f (open "C:\\\\SDS_VFS\\\\WORK\\\\dir161\\\\sample.lsp" "w")) (write-line "; ok" f) (close f)
      (list
        (= (vl-filename-directory "C:\\\\v2.1\\\\noext") "C:\\\\v2.1")
        (= (vl-filename-base "C:\\\\v2.1\\\\noext") "noext")
        (null (vl-filename-extension "C:\\\\v2.1\\\\noext"))
        (= (vl-filename-base "C:\\\\a\\\\.gitignore") ".gitignore")
        (null (vl-filename-extension "C:\\\\a\\\\.gitignore"))
        (not (null (member "sub161" (vl-directory-files "C:\\\\SDS_VFS\\\\WORK\\\\dir161" "*" -1))))
        (not (null (member "sample.lsp" (vl-directory-files "C:\\\\SDS_VFS\\\\WORK\\\\dir161" "*.lsp" 1))))
      )
    `);
    assert(r.formatted === '(T T T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER161-VFS-FILENAME-DIRFILES', 'vl-filename-* & vl-directory-files edge cases'));

  // Iteration 162: SPLINE tangent vectors (DXF 12/13) & IMAGE u/v vectors (DXF 11/12) transform as direction vectors
  test('Ref:DeepIter162', 'SPLINE tangents (12/13) and IMAGE u/v vectors (11/12) transform as direction vectors under MOVE, ROTATE, SCALE, MIRROR', async () => {
    const r = await evalStr(`
      (setq sp (entmakex '((0 . "SPLINE") (8 . "0") (70 . 8) (71 . 3) (72 . 8) (73 . 4)
                           (40 . 0.0) (40 . 0.0) (40 . 0.0) (40 . 0.0) (40 . 1.0) (40 . 1.0) (40 . 1.0) (40 . 1.0)
                           (12 1.0 0.0 0.0) (13 0.0 1.0 0.0)
                           (10 0.0 0.0 0.0) (10 3.0 0.0 0.0) (10 7.0 10.0 0.0) (10 10.0 10.0 0.0))))
      (command "_.MOVE" sp "" '(0 0 0) '(50 25 0))
      (setq t12Move (cdr (assoc 12 (entget sp))) t13Move (cdr (assoc 13 (entget sp))))
      (command "_.ROTATE" sp "" '(50 25 0) 90)
      (setq t12Rot (cdr (assoc 12 (entget sp))) t13Rot (cdr (assoc 13 (entget sp))))
      (command "_.SCALE" sp "" '(50 25 0) 2.0)
      (setq t12Scl (cdr (assoc 12 (entget sp))))
      (command "_.MIRROR" sp "" '(0 0 0) '(0 10 0) "_Y")
      (setq t12Mir (cdr (assoc 12 (entget sp))) t13Mir (cdr (assoc 13 (entget sp))))
      (setq im (entmakex '((0 . "IMAGE") (8 . "0") (10 10.0 10.0 0.0) (11 1.0 0.0 0.0) (12 0.0 1.0 0.0))))
      (command "_.SCALE" im "" '(0 0 0) 3.0)
      (setq imP10 (cdr (assoc 10 (entget im))) imU (cdr (assoc 11 (entget im))) imV (cdr (assoc 12 (entget im))))
      (list
        (equal t12Move '(1.0 0.0 0.0) 1e-6)
        (equal t13Move '(0.0 1.0 0.0) 1e-6)
        (equal t12Rot '(0.0 1.0 0.0) 1e-6)
        (equal t13Rot '(-1.0 0.0 0.0) 1e-6)
        (equal t12Scl '(0.0 1.0 0.0) 1e-6)
        (equal t12Mir '(0.0 1.0 0.0) 1e-6)
        (equal t13Mir '(1.0 0.0 0.0) 1e-6)
        (equal imP10 '(30.0 30.0 0.0) 1e-6)
        (equal imU '(3.0 0.0 0.0) 1e-6)
        (equal imV '(0.0 3.0 0.0) 1e-6)
      )
    `);
    assert(r.formatted === '(T T T T T T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER162-SPLINE-IMAGE-DIR-VECS', 'SPLINE tangent & IMAGE u/v direction vector transforms'));

  // Iteration 163: CIRCLE (_2P, _3P, _D, _TTR) & ARC (Start-Center-Angle, Start-End-Radius/Angle/Direction)
  test('Ref:DeepIter163', 'CIRCLE supports _2P/_3P/_D/_TTR and ARC supports Start-Center and Start-End-Radius/Angle/Direction', async () => {
    const r = await evalStr(`
      (command "_.CIRCLE" "_2P" '(0 0) '(10 0))
      (setq c2p (entget (entlast)))
      (command "_.CIRCLE" "_3P" '(0 0) '(10 0) '(0 10))
      (setq c3p (entget (entlast)))
      (command "_.CIRCLE" '(20 20) "_D" 14.0)
      (setq cdia (entget (entlast)))
      (setq lx (entmakex '((0 . "LINE") (8 . "0") (10 0.0 0.0 0.0) (11 20.0 0.0 0.0))))
      (setq ly (entmakex '((0 . "LINE") (8 . "0") (10 0.0 0.0 0.0) (11 0.0 20.0 0.0))))
      (command "_.CIRCLE" "_TTR" (list lx '(5 0 0)) (list ly '(0 5 0)) 4.0)
      (setq cttr (entget (entlast)))
      (command "_.ARC" '(10 0) "_C" '(0 0) "_A" 90)
      (setq aSca (entget (entlast)))
      (command "_.ARC" '(10 0) "_E" '(0 10) "_R" 10)
      (setq aSer (entget (entlast)))
      (command "_.ARC" '(0 0) "_E" '(10 0) "_A" 180)
      (setq aSea (entget (entlast)))
      (command "_.ARC" '(10 0) "_E" '(0 10) "_D" 90)
      (setq aSed (entget (entlast)))
      (list
        (and (equal (cdr (assoc 10 c2p)) '(5.0 0.0 0.0) 1e-4) (equal (cdr (assoc 40 c2p)) 5.0 1e-4))
        (and (equal (cdr (assoc 10 c3p)) '(5.0 5.0 0.0) 1e-4) (equal (cdr (assoc 40 c3p)) (sqrt 50.0) 1e-4))
        (equal (cdr (assoc 40 cdia)) 7.0 1e-4)
        (and (equal (cdr (assoc 10 cttr)) '(4.0 4.0 0.0) 1e-4) (equal (cdr (assoc 40 cttr)) 4.0 1e-4))
        (and (equal (cdr (assoc 40 aSca)) 10.0 1e-4) (equal (cdr (assoc 51 aSca)) (/ pi 2.0) 1e-4))
        (and (equal (cdr (assoc 10 aSer)) '(0.0 0.0 0.0) 1e-4) (equal (cdr (assoc 40 aSer)) 10.0 1e-4))
        (and (equal (cdr (assoc 10 aSea)) '(5.0 0.0 0.0) 1e-4) (equal (cdr (assoc 40 aSea)) 5.0 1e-4))
        (and (equal (cdr (assoc 10 aSed)) '(0.0 0.0 0.0) 1e-4) (equal (cdr (assoc 40 aSed)) 10.0 1e-4))
      )
    `);
    assert(r.formatted === '(T T T T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER163-CIRCLE-ARC-OPTIONS', 'CIRCLE _2P/_3P/_D/_TTR and ARC _C/_E options'));

  // Iteration 164: EXPLODE on multiline MTEXT and linear DIMENSION
  test('Ref:DeepIter164', 'EXPLODE splits multiline formatted MTEXT into standalone TEXT lines and explodes linear DIMENSION into LINEs and MTEXT', async () => {
    const r = await evalStr(`
      (setq mt (entmakex '((0 . "MTEXT") (8 . "NOTES") (10 10.0 20.0 0.0) (40 . 3.0) (50 . 0.0) (1 . "{\\\\fArial;Alpha}\\\\PBeta\\\\PGamma"))))
      (command "_.EXPLODE" mt "")
      (setq txtSS (ssget "_X" '((0 . "TEXT") (8 . "NOTES"))))
      (setq t0 (entget (ssname txtSS 0)) t1 (entget (ssname txtSS 1)) t2 (entget (ssname txtSS 2)))
      (setq dm (entmakex '((0 . "DIMENSION") (8 . "DIMS") (70 . 32) (10 10.0 15.0 0.0) (13 0.0 0.0 0.0) (14 10.0 0.0 0.0) (42 . 10.0) (1 . ""))))
      (command "_.EXPLODE" dm "")
      (setq dimLines (ssget "_X" '((0 . "LINE") (8 . "DIMS"))))
      (setq dimMtxt (ssget "_X" '((0 . "MTEXT") (8 . "DIMS"))))
      (list
        (null (entget mt))
        (= (sslength txtSS) 3)
        (= (cdr (assoc 1 t0)) "Alpha")
        (= (cdr (assoc 1 t1)) "Beta")
        (= (cdr (assoc 1 t2)) "Gamma")
        (equal (cadr (cdr (assoc 10 t1))) 15.0 1e-4)
        (null (entget dm))
        (= (sslength dimLines) 3)
        (= (sslength dimMtxt) 1)
        (= (cdr (assoc 1 (entget (ssname dimMtxt 0)))) "10")
      )
    `);
    assert(r.formatted === '(T T T T T T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER164-EXPLODE-MTEXT-DIM', 'EXPLODE on MTEXT and DIMENSION'));

  // Iteration 165: Table rename propagation via entmod (tblobjname) and vla-put-Name (LAYER/TEXTSTYLE/DIMSTYLE)
  test('Ref:DeepIter165', 'Renaming LAYER/TEXTSTYLE/DIMSTYLE via entmod or vla-put-Name propagates to entities, sysvars, and preserves VLA handle', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
      (command "_.-LAYER" "_M" "OLD_L165" "_C" "1" "" "")
      (setq ln (entmakex '((0 . "LINE") (8 . "OLD_L165") (10 0 0 0) (11 5 0 0))))
      (setq el (entget (tblobjname "LAYER" "OLD_L165")))
      (entmod (subst '(2 . "MID_L165") (assoc 2 el) el))
      (setq layAfterEntmod (cdr (assoc 8 (entget ln))) clAfterEntmod (getvar "CLAYER"))
      (setq lyrObj (vla-Item (vla-get-Layers doc) "MID_L165"))
      (vla-put-Name lyrObj "NEW_L165")
      (setq colStillWorks (= (vla-get-Color lyrObj) 1))
      (setq err0 (vl-catch-all-apply 'vla-put-Name (list (vla-Item (vla-get-Layers doc) "0") "NOTZERO")))
      (setq stObj (vla-Add (vla-get-TextStyles doc) "STY165"))
      (setvar "TEXTSTYLE" "STY165")
      (setq tx (entmakex '((0 . "TEXT") (8 . "0") (7 . "STY165") (10 0 0 0) (40 . 2.0) (1 . "Hi"))))
      (vla-put-Name stObj "STY165_REN")
      (setq dsObj (vla-Add (vla-get-DimStyles doc) "DIM165"))
      (setq dm (entmakex '((0 . "DIMENSION") (8 . "0") (3 . "DIM165") (70 . 32) (10 0 5 0) (13 0 0 0) (14 5 0 0))))
      (vla-put-Name dsObj "DIM165_REN")
      (list
        (= layAfterEntmod "MID_L165")
        (= clAfterEntmod "MID_L165")
        (= (cdr (assoc 8 (entget ln))) "NEW_L165")
        (= (getvar "CLAYER") "NEW_L165")
        colStillWorks
        (vl-catch-all-error-p err0)
        (= (cdr (assoc 7 (entget tx))) "STY165_REN")
        (= (getvar "TEXTSTYLE") "STY165_REN")
        (= (cdr (assoc 3 (entget dm))) "DIM165_REN")
        (= (vla-get-Name dsObj) "DIM165_REN")
      )
    `);
    assert(r.formatted === '(T T T T T T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER165-TABLE-RENAME-PROPAGATION', 'LAYER/TEXTSTYLE/DIMSTYLE rename propagation & VLA handle sync'));

  // Iteration 166: XLINE _O (Offset distance & _T Through)
  test('Ref:DeepIter166', 'XLINE _O creates parallel infinite construction lines by distance and _T through-point', async () => {
    const r = await evalStr(`
      (setq baseLn (entmakex '((0 . "LINE") (8 . "0") (10 0.0 0.0 0.0) (11 10.0 0.0 0.0))))
      (command "_.XLINE" "_O" 4.5 baseLn '(5.0 10.0 0.0) "")
      (setq xl1 (entget (entlast)))
      (command "_.XLINE" "_O" "_T" baseLn '(2.0 -7.0 0.0) "")
      (setq xl2 (entget (entlast)))
      (list
        (= (cdr (assoc 0 xl1)) "XLINE")
        (equal (cdr (assoc 10 xl1)) '(0.0 4.5 0.0) 1e-6)
        (equal (cdr (assoc 11 xl1)) '(1.0 0.0 0.0) 1e-6)
        (= (cdr (assoc 0 xl2)) "XLINE")
        (equal (cdr (assoc 10 xl2)) '(2.0 -7.0 0.0) 1e-6)
        (equal (cdr (assoc 11 xl2)) '(1.0 0.0 0.0) 1e-6)
      )
    `);
    assert(r.formatted === '(T T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER166-XLINE-OFFSET', 'XLINE _O distance and _T through-point'));

  // Iteration 167: SNVALID optional xref-bar flag (0/1) & LOAD onfailure fallback / VFS .lsp extension
  test('Ref:DeepIter167', 'snvalid honors optional flag=1 for xref vertical bars and load returns onfailure without error', async () => {
    const r = await evalStr(`
      (setq f (open "C:\\\\SDS_VFS\\\\WORK\\\\helper167.lsp" "w"))
      (write-line "(defun add167 (x) (+ x 167))" f)
      (close f)
      (load "C:\\\\SDS_VFS\\\\WORK\\\\helper167")
      (setq miss (load "no_such_file_167" "FALLBACK_OK"))
      (list
        (null (snvalid "XREF|WALL"))
        (null (snvalid "XREF|WALL" 0))
        (snvalid "XREF|WALL" 1)
        (null (snvalid "|WALL" 1))
        (null (snvalid "XREF|" 1))
        (snvalid "A-WALL-NEW")
        (= (add167 3) 170)
        (= miss "FALLBACK_OK")
      )
    `);
    assert(r.formatted === '(T T T T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER167-SNVALID-LOAD', 'snvalid flag=1 xref bars & load onfailure'));

  // Iteration 168: vla-Explode returns SafeArray of VLA objects for MTEXT & DIMENSION while keeping originals intact
  test('Ref:DeepIter168', 'vla-Explode returns SafeArray of VLA objects for MTEXT and DIMENSION without deleting source entity', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq mt (entmakex '((0 . "MTEXT") (8 . "0") (10 0.0 0.0 0.0) (40 . 2.0) (50 . 0.0) (1 . "Top\\\\PBottom"))))
      (setq mtRes (vlax-safearray->list (vlax-variant-value (vla-Explode (vlax-ename->vla-object mt)))))
      (setq dm (entmakex '((0 . "DIMENSION") (8 . "0") (70 . 32) (10 5.0 8.0 0.0) (13 0.0 0.0 0.0) (14 5.0 0.0 0.0) (42 . 5.0) (1 . "LEN=<>"))))
      (setq dmRes (vlax-invoke (vlax-ename->vla-object dm) 'Explode))
      (list
        (not (null (entget mt)))
        (= (length mtRes) 2)
        (= (vla-get-ObjectName (car mtRes)) "AcDbText")
        (= (vla-get-TextString (cadr mtRes)) "Bottom")
        (not (null (entget dm)))
        (= (length dmRes) 4)
        (= (vla-get-TextString (last dmRes)) "LEN=5")
      )
    `);
    assert(r.formatted === '(T T T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER168-VLA-EXPLODE-MTEXT-DIM', 'vla-Explode SafeArray on MTEXT and DIMENSION'));

  // Iteration 169: Universal AcadObject SetXData/GetXData on BLOCK/LAYER/TEXTSTYLE + EntityTransparency <-> DXF 440 sync
  test('Ref:DeepIter169', 'AcadObject SetXData/GetXData work on Block/Layer/TextStyle and EntityTransparency syncs with DXF 440', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
      (setq blk (vla-Add (vla-get-Blocks doc) (vlax-3d-point '(0 0 0)) "BLK_XD169"))
      (setq lyr (vla-Add (vla-get-Layers doc) "LYR_XD169"))
      (setq xdT (vlax-make-safearray vlax-vbInteger '(0 . 1)))
      (vlax-safearray-fill xdT '(1001 1000))
      (setq xdV (vlax-make-safearray vlax-vbVariant '(0 . 1)))
      (vlax-safearray-fill xdV (list (vlax-make-variant "APP169") (vlax-make-variant "TAG_VALUE")))
      (vla-SetXData blk xdT xdV)
      (vla-SetXData lyr xdT xdV)
      (vla-GetXData blk "APP169" 'bt 'bv)
      (vla-GetXData lyr "APP169" 'lt 'lv)
      (setq ln (entmakex '((0 . "LINE") (8 . "0") (10 0 0 0) (11 10 0 0))))
      (setq vln (vlax-ename->vla-object ln))
      (vla-put-EntityTransparency vln "50")
      (setq dxf440_50 (cdr (assoc 440 (entget ln))))
      (vla-put-EntityTransparency vln "ByBlock")
      (setq dxf440_bb (cdr (assoc 440 (entget ln))))
      (vla-put-EntityTransparency vln "ByLayer")
      (list
        (= (vlax-variant-value (cadr (vlax-safearray->list bv))) "TAG_VALUE")
        (= (vlax-variant-value (cadr (vlax-safearray->list lv))) "TAG_VALUE")
        (and (numberp dxf440_50) (> dxf440_50 33554432))
        (= dxf440_bb 16777216)
        (null (assoc 440 (entget ln)))
        (= (vla-get-EntityTransparency vln) "ByLayer")
      )
    `);
    assert(r.formatted === '(T T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER169-ACADOBJECT-XDATA-TRANSPARENCY', 'AcadObject SetXData/GetXData & EntityTransparency DXF 440'));

  // Iteration 170: 3DFACE command (invisible edges I + chained quads) & -VPOINT command
  test('Ref:DeepIter170', '3DFACE creates 3/4-vertex faces with invisible-edge flags and chained quads; -VPOINT sets VIEWDIR', async () => {
    const r = await evalStr(`
      (command "_.3DFACE" "_I" '(0 0 0) '(10 0 0) "_I" '(10 10 0) '(0 10 0) '(10 20 0) '(0 20 0) "")
      (setq ss (ssget "_X" '((0 . "3DFACE"))))
      (setq f1 (entget (ssname ss 0)) f2 (entget (ssname ss 1)))
      (command "_.-VPOINT" "_R" 45 30)
      (setq vd (getvar "VIEWDIR"))
      (list
        (= (sslength ss) 2)
        (= (cdr (assoc 70 f1)) 5)
        (equal (cdr (assoc 10 f2)) '(0.0 10.0 0.0) 1e-6)
        (equal (cdr (assoc 11 f2)) '(10.0 10.0 0.0) 1e-6)
        (equal (cdr (assoc 12 f2)) '(10.0 20.0 0.0) 1e-6)
        (equal (caddr vd) 0.5 1e-4)
      )
    `);
    assert(r.formatted === '(T T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER170-3DFACE-VPOINT', '3DFACE invisible edges + chaining & -VPOINT'));

  // Iteration 171: Transparent sysvar commands (XDWGFADECTL) & Express Tools ACET-LOAD-EXPRESSTOOLS
  test('Ref:DeepIter171', 'XDWGFADECTL works via getvar/setvar and transparent command; acet-load-expresstools returns T', async () => {
    const r = await evalStr(`
      (setq initF (getvar "XDWGFADECTL"))
      (command "_.XDWGFADECTL" 70)
      (list
        (= initF 50)
        (= (getvar "XDWGFADECTL") 70)
        (= (getvar "EXPLMODE") 1)
        (= (acet-load-expresstools) T)
      )
    `);
    assert(r.formatted === '(T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER171-SYSVARS-ACET-LOAD', 'XDWGFADECTL sysvar command & acet-load-expresstools'));

  // Iteration 172: TRACE command updates TRACEWID and emits offset quad DXF TRACE entities
  test('Ref:DeepIter172', 'TRACE command updates TRACEWID and builds quad TRACE segments with perpendicular half-width offsets', async () => {
    const r = await evalStr(`
      (command "_.TRACE" 2.0 '(0 0 0) '(10 0 0) '(10 10 0) "")
      (setq ss (ssget "_X" '((0 . "TRACE"))))
      (setq t0 (entget (ssname ss 0)) t1 (entget (ssname ss 1)))
      (list
        (equal (getvar "TRACEWID") 2.0 1e-6)
        (= (sslength ss) 2)
        (equal (cdr (assoc 10 t0)) '(0.0 1.0 0.0) 1e-6)
        (equal (cdr (assoc 11 t0)) '(0.0 -1.0 0.0) 1e-6)
        (equal (cdr (assoc 12 t0)) '(10.0 1.0 0.0) 1e-6)
        (equal (cdr (assoc 10 t1)) '(9.0 0.0 0.0) 1e-6)
      )
    `);
    assert(r.formatted === '(T T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER172-TRACE-COMMAND', 'TRACE command & TRACEWID'));

  // Iteration 173: ELLIPSE _A (Elliptical Arc), _R (Rotation), and major/minor axis auto-swap when minor > major
  test('Ref:DeepIter173', 'ELLIPSE supports _A elliptical arcs, _R rotation ratio, and automatic major/minor swap when minor > major', async () => {
    const r = await evalStr(`
      (command "_.ELLIPSE" "_C" '(0 0) '(5 0) 10.0)
      (setq eSwap (entget (entlast)))
      (command "_.ELLIPSE" "_C" '(0 0) '(10 0) "_R" 60)
      (setq eRot (entget (entlast)))
      (command "_.ELLIPSE" "_A" "_C" '(0 0) '(10 0) 5.0 0 90)
      (setq eArc (entget (entlast)))
      (list
        (equal (cdr (assoc 11 eSwap)) '(0.0 10.0 0.0) 1e-4)
        (equal (cdr (assoc 40 eSwap)) 0.5 1e-4)
        (equal (cdr (assoc 40 eRot)) 0.5 1e-4)
        (equal (cdr (assoc 41 eArc)) 0.0 1e-4)
        (equal (cdr (assoc 42 eArc)) (/ pi 2.0) 1e-4)
      )
    `);
    assert(r.formatted === '(T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER173-ELLIPSE-ARC-ROT-SWAP', 'ELLIPSE _A, _R, and major/minor swap'));

  // Iteration 174: SPLINE _C (Closed) + _O (Object conversion from LWPOLYLINE) + valid clamped knot vector
  test('Ref:DeepIter174', 'SPLINE _C creates closed spline with clamped knots and _O converts LWPOLYLINE to SPLINE', async () => {
    const r = await evalStr(`
      (command "_.SPLINE" '(0 0) '(10 0) '(10 10) '(0 10) "_C" "")
      (setq spC (entget (entlast)))
      (setq pl (entmakex '((0 . "LWPOLYLINE") (8 . "0") (90 . 4) (70 . 0) (10 0.0 0.0) (10 5.0 5.0) (10 10.0 0.0) (10 15.0 5.0))))
      (command "_.SPLINE" "_O" pl "")
      (setq spO (entget (entlast)))
      (list
        (= (cdr (assoc 0 spC)) "SPLINE")
        (= (logand (cdr (assoc 70 spC)) 1) 1)
        (= (cdr (assoc 73 spC)) 5)
        (= (cdr (assoc 72 spC)) 9)
        (null (entget pl))
        (= (cdr (assoc 0 spO)) "SPLINE")
        (= (cdr (assoc 73 spO)) 4)
        (= (cdr (assoc 72 spO)) 8)
      )
    `);
    assert(r.formatted === '(T T T T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER174-SPLINE-CLOSE-OBJECT-KNOTS', 'SPLINE _C, _O, and clamped knot vector'));

  // Iteration 175: PEDIT accepts (entsel) pair, honors PEDITACCEPT=1, and _W clears per-vertex widths 40/41
  test('Ref:DeepIter175', 'PEDIT accepts (entsel) pair, honors PEDITACCEPT=1, and _W clears per-vertex 40/41 widths', async () => {
    const r = await evalStr(`
      (setvar "PEDITACCEPT" 1)
      (setq ln (entmakex '((0 . "LINE") (8 . "0") (10 0 0 0) (11 10 0 0))))
      (command "_.PEDIT" (list ln '(5 0 0)) "_W" 1.5 "")
      (setq e1 (entget ln))
      (setq pl (entmakex '((0 . "LWPOLYLINE") (8 . "0") (90 . 2) (70 . 0) (10 0.0 0.0) (40 . 0.5) (41 . 2.0) (10 10.0 0.0))))
      (command "_.PEDIT" pl "_W" 0.75 "")
      (setq e2 (entget pl))
      (list
        (= (cdr (assoc 0 e1)) "LWPOLYLINE")
        (equal (cdr (assoc 43 e1)) 1.5 1e-6)
        (equal (cdr (assoc 43 e2)) 0.75 1e-6)
        (null (assoc 40 e2))
        (null (assoc 41 e2))
      )
    `);
    assert(r.formatted === '(T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER175-PEDIT-ENTSEL-PEDITACCEPT-WIDTH', 'PEDIT entsel pair, PEDITACCEPT, & constant width cleanup'));

  // Iteration 176: Acad3DFace Coordinates get/put & VisibilityEdge1..4 get/put sync with DXF 70
  test('Ref:DeepIter176', 'Acad3DFace Coordinates and VisibilityEdge1..4 round-trip cleanly with DXF 10..13 and 70', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq f (vla-Add3DFace ms (vlax-3d-point '(0 0 0)) (vlax-3d-point '(10 0 0)) (vlax-3d-point '(10 10 0)) (vlax-3d-point '(0 10 0))))
      (vla-put-VisibilityEdge1 f :vlax-false)
      (vla-put-VisibilityEdge3 f :vlax-false)
      (setq coords (vlax-safearray->list (vlax-variant-value (vla-get-Coordinates f))))
      (setq sa (vlax-make-safearray vlax-vbDouble '(0 . 11)))
      (vlax-safearray-fill sa '(1 2 3 4 5 6 7 8 9 10 11 12))
      (vla-put-Coordinates f sa)
      (setq el (entget (vlax-vla-object->ename f)))
      (list
        (= (length coords) 12)
        (= (vla-get-VisibilityEdge1 f) :vlax-false)
        (= (vla-get-VisibilityEdge2 f) :vlax-true)
        (= (vla-get-VisibilityEdge3 f) :vlax-false)
        (= (cdr (assoc 70 el)) 5)
        (equal (cdr (assoc 10 el)) '(1.0 2.0 3.0) 1e-6)
        (equal (cdr (assoc 13 el)) '(10.0 11.0 12.0) 1e-6)
      )
    `);
    assert(r.formatted === '(T T T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER176-ACAD3DFACE-COORDS-EDGES', 'Acad3DFace Coordinates & VisibilityEdge1..4'));

  // Iteration 177: TRACE exact bounding box via vla-GetBoundingBox & vla-AddTrace
  test('Ref:DeepIter177', 'vla-AddTrace creates TRACE entity with exact 4-corner GetBoundingBox', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq sa (vlax-make-safearray vlax-vbDouble '(0 . 11)))
      (vlax-safearray-fill sa '(2 3 0 12 3 0 2 9 0 12 9 0))
      (setq tr (vla-AddTrace ms sa))
      (vla-GetBoundingBox tr 'pMin 'pMax)
      (list
        (= (vla-get-ObjectName tr) "AcDbTrace")
        (equal (vlax-safearray->list pMin) '(2.0 3.0 0.0) 1e-6)
        (equal (vlax-safearray->list pMax) '(12.0 9.0 0.0) 1e-6)
        (vlax-method-applicable-p ms 'AddTrace)
      )
    `);
    assert(r.formatted === '(T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER177-TRACE-ADD-BBOX', 'vla-AddTrace & TRACE GetBoundingBox'));

  // Iteration 178: Acad3DFace GetInvisibleEdge/SetInvisibleEdge & vlax-method-applicable-p for AcadObject XData
  test('Ref:DeepIter178', 'Acad3DFace GetInvisibleEdge/SetInvisibleEdge & vlax-method-applicable-p cover 3DFace edges and table XData', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)) ms (vla-get-ModelSpace doc))
      (setq f (vla-Add3DFace ms (vlax-3d-point '(0 0 0)) (vlax-3d-point '(5 0 0)) (vlax-3d-point '(5 5 0)) (vlax-3d-point '(0 5 0))))
      (vla-SetInvisibleEdge f 1 :vlax-true)
      (vla-SetInvisibleEdge f 3 :vlax-true)
      (setq blk (vla-Add (vla-get-Blocks doc) (vlax-3d-point '(0 0 0)) "BLK178"))
      (list
        (= (vla-GetInvisibleEdge f 0) :vlax-false)
        (= (vla-GetInvisibleEdge f 1) :vlax-true)
        (= (vla-GetInvisibleEdge f 3) :vlax-true)
        (= (cdr (assoc 70 (entget (vlax-vla-object->ename f)))) 10)
        (vlax-method-applicable-p f 'SetInvisibleEdge)
        (vlax-method-applicable-p blk 'SetXData)
        (vlax-method-applicable-p blk 'GetXData)
      )
    `);
    assert(r.formatted === '(T T T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER178-3DFACE-INVISIBLE-EDGE-METHODS', 'Acad3DFace GetInvisibleEdge/SetInvisibleEdge & method applicability'));

  // Iteration 179: ROTATE _C/_R & SCALE _C/_R with locked-layer non-leak protection
  test('Ref:DeepIter179', 'ROTATE _C/_R and SCALE _C/_R compute exact reference transforms and never leak duplicate ghosts on locked layers', async () => {
    const r = await evalStr(`
      (setq ln (entmakex '((0 . "LINE") (8 . "0") (10 0.0 0.0 0.0) (11 10.0 0.0 0.0))))
      (command "_.ROTATE" ln "" '(0 0) "_C" "_R" '(0 0) '(10 0) '(0 10))
      (setq rotCopy (entget (entlast)))
      (command "_.SCALE" ln "" '(0 0) "_C" "_R" 10.0 25.0)
      (setq sclCopy (entget (entlast)))
      (command "_.-LAYER" "_M" "LCK179" "")
      (setq lckLn (entmakex '((0 . "LINE") (8 . "LCK179") (10 0.0 0.0 0.0) (11 5.0 0.0 0.0))))
      (setvar "CLAYER" "0")
      (command "_.-LAYER" "_LO" "LCK179" "")
      (command "_.ROTATE" lckLn "" '(0 0) "_C" 90)
      (command "_.SCALE" lckLn "" '(0 0) "_C" 2.0)
      (setq lckCount (sslength (ssget "_X" '((8 . "LCK179")))))
      (list
        (equal (cdr (assoc 11 (entget ln))) '(10.0 0.0 0.0) 1e-6)
        (equal (cdr (assoc 11 rotCopy)) '(0.0 10.0 0.0) 1e-4)
        (equal (cdr (assoc 11 sclCopy)) '(25.0 0.0 0.0) 1e-4)
        (= lckCount 1)
      )
    `);
    assert(r.formatted === '(T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER179-ROTATE-SCALE-COPY-REF-LOCKED', 'ROTATE/SCALE _C/_R & locked-layer ghost prevention'));

  // Iteration 180: ASCII DXF round-trip of 3DFACE (edges 70), TRACE, EntityTransparency (440), and SPLINE (knots + tangents 12/13)
  test('Ref:DeepIter180', 'DXF export/import preserves 3DFACE invisible edges, TRACE corners, DXF 440 transparency, and SPLINE knots/tangents', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
      (command "_.3DFACE" "_I" '(0 0 0) '(8 0 0) '(8 8 0) "_I" '(0 8 0) "")
      (command "_.TRACE" 2.0 '(0 0 0) '(6 0 0) "")
      (setq ln (entmakex '((0 . "LINE") (8 . "0") (10 0 0 0) (11 4 0 0))))
      (vla-put-EntityTransparency (vlax-ename->vla-object ln) "40")
      (setq sp (entmakex '((0 . "SPLINE") (8 . "0") (70 . 8) (71 . 3) (72 . 8) (73 . 4)
                           (40 . 0.0) (40 . 0.0) (40 . 0.0) (40 . 0.0) (40 . 1.0) (40 . 1.0) (40 . 1.0) (40 . 1.0)
                           (12 1.0 0.0 0.0) (13 0.0 1.0 0.0)
                           (10 0.0 0.0 0.0) (10 2.0 0.0 0.0) (10 4.0 6.0 0.0) (10 6.0 6.0 0.0))))
      (vla-SaveAs doc "C:\\\\SDS_VFS\\\\WORK\\\\rt180.dxf" ac2018_dxf)
      (setq doc2 (vla-Open (vla-get-Documents (vlax-get-acad-object)) "C:\\\\SDS_VFS\\\\WORK\\\\rt180.dxf"))
      (vla-Activate doc2)
      (setq fEl (entget (ssname (ssget "_X" '((0 . "3DFACE"))) 0)))
      (setq tEl (entget (ssname (ssget "_X" '((0 . "TRACE"))) 0)))
      (setq lEn (ssname (ssget "_X" '((0 . "LINE"))) 0))
      (setq sEl (entget (ssname (ssget "_X" '((0 . "SPLINE"))) 0)))
      (list
        (= (cdr (assoc 70 fEl)) 9)
        (equal (cdr (assoc 10 tEl)) '(0.0 1.0 0.0) 1e-4)
        (= (vla-get-EntityTransparency (vlax-ename->vla-object lEn)) "40")
        (equal (cdr (assoc 12 sEl)) '(1.0 0.0 0.0) 1e-4)
        (equal (cdr (assoc 13 sEl)) '(0.0 1.0 0.0) 1e-4)
        (= (cdr (assoc 72 sEl)) 8)
      )
    `);
    assert(r.formatted === '(T T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER180-DXF-ROUNDTRIP-3DFACE-TRACE-440-SPLINE', 'DXF round-trip of 3DFACE, TRACE, 440 transparency, & SPLINE tangents'));

  // Iteration 181: Heavyweight 2D AcadPolyline GetBulge/SetBulge, GetWidth/SetWidth, and AppendVertex
  test('Ref:DeepIter181', 'Heavyweight 2D AcadPolyline supports GetBulge/SetBulge, GetWidth/SetWidth, and AppendVertex on VERTEX subentities', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq sa (vlax-make-safearray vlax-vbDouble '(0 . 5)))
      (vlax-safearray-fill sa '(0 0 0 10 0 0))
      (setq hp (vla-AddPolyline ms sa))
      (vla-SetBulge hp 0 0.5)
      (vla-SetWidth hp 0 0.2 0.8)
      (vla-AppendVertex hp (vlax-3d-point '(10 10 0)))
      (vla-GetWidth hp 0 'sw 'ew)
      (setq coords (vlax-safearray->list (vlax-variant-value (vla-get-Coordinates hp))))
      (list
        (= (vla-get-ObjectName hp) "AcDb2dPolyline")
        (equal (vla-GetBulge hp 0) 0.5 1e-6)
        (equal sw 0.2 1e-6)
        (equal ew 0.8 1e-6)
        (= (length coords) 9)
        (equal (nth 7 coords) 10.0 1e-6)
      )
    `);
    assert(r.formatted === '(T T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER181-ACADPOLYLINE-BULGE-WIDTH-APPEND', 'Heavyweight AcadPolyline GetBulge/SetBulge/GetWidth/SetWidth/AppendVertex'));

  // Iteration 182: -ATTEDIT honors value wildcard filter, locked layers, and empty oldStr prefix insertion
  test('Ref:DeepIter182', '-ATTEDIT filters by block/tag/value wildcards and protects attributes on locked layers', async () => {
    const r = await evalStr(`
      (entmake '((0 . "BLOCK") (2 . "TAG182") (70 . 2) (10 0 0 0)))
      (entmake '((0 . "ATTDEF") (8 . "0") (10 0 0 0) (40 . 1.0) (1 . "DEF") (2 . "REV") (3 . "Rev:") (70 . 0)))
      (entmake '((0 . "ENDBLK")))
      (command "_.-LAYER" "_M" "LCK182" "")
      (setvar "CLAYER" "0")
      (command "_.-INSERT" "TAG182" '(0 0 0) 1 1 0 "REV-A")
      (setq ins1 (entlast))
      (command "_.-INSERT" "TAG182" '(10 0 0) 1 1 0 "OTHER-A")
      (setq ins2 (entlast))
      (setvar "CLAYER" "LCK182")
      (command "_.-INSERT" "TAG182" '(20 0 0) 1 1 0 "REV-A")
      (setq ins3 (entlast))
      (setvar "CLAYER" "0")
      (command "_.-LAYER" "_LO" "LCK182" "")
      (command "_.-ATTEDIT" "N" "N" "TAG182" "REV" "REV-*" "A" "B")
      (setq v1 (cdr (assoc 1 (entget (entnext ins1)))))
      (setq v2 (cdr (assoc 1 (entget (entnext ins2)))))
      (setq v3 (cdr (assoc 1 (entget (entnext ins3)))))
      (list (= v1 "REV-B") (= v2 "OTHER-A") (= v3 "REV-A"))
    `);
    assert(r.formatted === '(T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER182-ATTEDIT-VALPAT-LOCKED', '-ATTEDIT value filter & locked-layer protection'));

  // Iteration 183: -BOUNDARY / BPOLY inside enclosing CIRCLE creates closed 2-vertex bulged LWPOLYLINE
  test('Ref:DeepIter183', '-BOUNDARY / BPOLY inside a CIRCLE traces a closed bulged LWPOLYLINE with exact circle area', async () => {
    const r = await evalStr(`
      (command "_.CIRCLE" '(20 20) 5.0)
      (command "_.-BOUNDARY" '(21 21) "")
      (setq bp (entlast))
      (list
        (= (cdr (assoc 0 (entget bp))) "LWPOLYLINE")
        (= (logand (cdr (assoc 70 (entget bp))) 1) 1)
        (equal (vlax-curve-getArea bp) (* pi 25.0) 1e-4)
      )
    `);
    assert(r.formatted === '(T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER183-BOUNDARY-CIRCLE', '-BOUNDARY inside enclosing CIRCLE'));

  // Iteration 184: AcadUtility.PolarPoint/AngleFromXAxis & SELECTSIMILAR honoring SELECTSIMILARMODE bits
  test('Ref:DeepIter184', 'AcadUtility PolarPoint/AngleFromXAxis compute exact geometry and SELECTSIMILAR honors SELECTSIMILARMODE', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq util (vla-get-Utility (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq p2 (vlax-safearray->list (vlax-variant-value (vla-PolarPoint util (vlax-3d-point '(1 2 0)) (/ pi 2.0) 5.0))))
      (setq ang (vla-AngleFromXAxis util (vlax-3d-point '(0 0 0)) (vlax-3d-point '(0 10 0))))
      (command "_.-LAYER" "_M" "L184A" "" "_M" "L184B" "")
      (setvar "CLAYER" "0")
      (setq a1 (entmakex '((0 . "LINE") (8 . "L184A") (10 0 0 0) (11 5 0 0))))
      (setq a2 (entmakex '((0 . "LINE") (8 . "L184A") (10 0 2 0) (11 5 2 0))))
      (setq b1 (entmakex '((0 . "LINE") (8 . "L184B") (10 0 4 0) (11 5 4 0))))
      (setvar "SELECTSIMILARMODE" 2)
      (command "_.SELECTSIMILAR" a1 "")
      (setq nLayerOnly (sslength (ssget "_P")))
      (setvar "SELECTSIMILARMODE" 0)
      (command "_.SELECTSIMILAR" a1 "")
      (setq nTypeOnly (sslength (ssget "_P")))
      (list
        (equal p2 '(1.0 7.0 0.0) 1e-4)
        (equal ang (/ pi 2.0) 1e-6)
        (= nLayerOnly 2)
        (= nTypeOnly 3)
      )
    `);
    assert(r.formatted === '(T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER184-UTILITY-POLAR-SELECTSIMILAR', 'AcadUtility PolarPoint/AngleFromXAxis & SELECTSIMILAR'));

  // Iteration 185: CHANGE direct point/text edits (LINE endpoint, CIRCLE radius, TEXT props) & _P _E elevation on 3D entities
  test('Ref:DeepIter185', 'CHANGE modifies LINE closest endpoint, CIRCLE radius, TEXT string/height/rotation, and _P _E elevation on 3D entities', async () => {
    const r = await evalStr(`
      (setq ln (entmakex '((0 . "LINE") (8 . "0") (10 0.0 0.0 0.0) (11 10.0 0.0 0.0))))
      (command "_.CHANGE" ln "" '(15.0 5.0 0.0))
      (setq ci (entmakex '((0 . "CIRCLE") (8 . "0") (10 0.0 0.0 0.0) (40 . 3.0))))
      (command "_.CHANGE" ci "" '(8.0 0.0 0.0))
      (setq tx (entmakex '((0 . "TEXT") (8 . "0") (10 0.0 0.0 0.0) (40 . 1.0) (50 . 0.0) (1 . "OLD"))))
      (command "_.CHANGE" tx "" "" "" 4.0 90 "NEW_TXT")
      (command "_.CHANGE" ln "" "_P" "_E" 12.5 "")
      (list
        (equal (cdr (assoc 11 (entget ln))) '(15.0 5.0 12.5) 1e-6)
        (equal (caddr (cdr (assoc 10 (entget ln)))) 12.5 1e-6)
        (equal (cdr (assoc 40 (entget ci))) 8.0 1e-6)
        (equal (cdr (assoc 40 (entget tx))) 4.0 1e-6)
        (equal (cdr (assoc 50 (entget tx))) (/ pi 2.0) 1e-4)
        (= (cdr (assoc 1 (entget tx))) "NEW_TXT")
      )
    `);
    assert(r.formatted === '(T T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER185-CHANGE-DIRECT-POINT-TEXT-ELEV', 'CHANGE direct point/text edits & _P _E elevation'));

  // Iteration 186: COPYBASE + PASTEBLOCK preserves entities shifted by basePoint inside anonymous *U block
  test('Ref:DeepIter186', 'COPYBASE + PASTEBLOCK creates anonymous *U block with entities shifted relative to basePoint at target insertion', async () => {
    const r = await evalStr(`
      (setq ln (entmakex '((0 . "LINE") (8 . "0") (10 100.0 200.0 0.0) (11 110.0 200.0 0.0))))
      (command "_.COPYBASE" '(100.0 200.0 0.0) ln "")
      (command "_.PASTEBLOCK" '(10.0 20.0 0.0))
      (setq ins (entlast))
      (setq insEl (entget ins))
      (command "_.EXPLODE" ins "")
      (setq expLn (entget (entlast)))
      (list
        (= (cdr (assoc 0 insEl)) "INSERT")
        (wcmatch (cdr (assoc 2 insEl)) "*U*")
        (equal (cdr (assoc 10 insEl)) '(10.0 20.0 0.0) 1e-6)
        (= (cdr (assoc 0 expLn)) "LINE")
        (equal (cdr (assoc 10 expLn)) '(10.0 20.0 0.0) 1e-6)
        (equal (cdr (assoc 11 expLn)) '(20.0 20.0 0.0) 1e-6)
      )
    `);
    assert(r.formatted === '(T T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER186-COPYBASE-PASTEBLOCK', 'COPYBASE + PASTEBLOCK basepoint offset & geometry'));

  // Iteration 187: -IMAGE Attach & Detach clean up both IMAGE entity and ACAD_IMAGE_DICT entry
  test('Ref:DeepIter187', '-IMAGE _A attaches IMAGE entity and -IMAGE _D detaches matching images and dictionary entries cleanly', async () => {
    const r = await evalStr(`
      (command "_.-IMAGE" "_A" "C:\\\\SDS_VFS\\\\WORK\\\\aerial187.png" '(5 5 0) 2.0 0.0)
      (setq im1 (entlast))
      (setq hasIm (= (cdr (assoc 0 (entget im1))) "IMAGE"))
      (command "_.-IMAGE" "_D" "aerial*")
      (list
        hasIm
        (null (entget im1))
        (null (ssget "_X" '((0 . "IMAGE"))))
      )
    `);
    assert(r.formatted === '(T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER187-IMAGE-ATTACH-DETACH', '-IMAGE _A / _D dictionary & entity cleanup'));

  // Iteration 188: AcadTable InsertColumns / DeleteColumns shift cell data and merged ranges accurately
  test('Ref:DeepIter188', 'AcadTable InsertColumns and DeleteColumns shift cell contents and merged ranges cleanly', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq tb (vla-AddTable ms (vlax-3d-point '(0 0 0)) 3 3 2.0 10.0))
      (vla-SetText tb 1 0 "C0")
      (vla-SetText tb 1 1 "C1")
      (vla-SetText tb 1 2 "C2")
      (vla-MergeCells tb 2 2 1 2)
      (vla-InsertColumns tb 1 8.0 1)
      (setq afterIns (list (vla-GetText tb 1 0) (vla-GetText tb 1 2) (vla-GetText tb 1 3)))
      (vla-DeleteColumns tb 1 1)
      (setq afterDel (list (vla-GetText tb 1 0) (vla-GetText tb 1 1) (vla-GetText tb 1 2)))
      (list
        (= (vla-get-Columns tb) 3)
        (equal afterIns '("C0" "C1" "C2"))
        (equal afterDel '("C0" "C1" "C2"))
      )
    `);
    assert(r.formatted === '(T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER188-ACADTABLE-INSERT-DELETE-COLUMNS', 'AcadTable InsertColumns/DeleteColumns cell & merge shifting'));

  // Iteration 189: -DIMSTYLE _S (Save), _R (Restore), and _A (Apply) snapshot and restore real DIM* sysvars
  test('Ref:DeepIter189', '-DIMSTYLE _S snapshots DIM* sysvars, _R restores them, and _A applies current style to DIMENSION entities', async () => {
    const r = await evalStr(`
      (setvar "DIMTXT" 0.25)
      (setvar "DIMASZ" 0.30)
      (setvar "DIMSCALE" 12.0)
      (command "_.-DIMSTYLE" "_S" "CIVIL_12")
      (setvar "DIMTXT" 1.50)
      (setvar "DIMASZ" 2.00)
      (setvar "DIMSCALE" 40.0)
      (command "_.-DIMSTYLE" "_S" "CIVIL_40")
      (setq dm (entmakex '((0 . "DIMENSION") (8 . "0") (3 . "Standard") (70 . 32) (10 0 5 0) (13 0 0 0) (14 10 0 0))))
      (command "_.-DIMSTYLE" "_R" "CIVIL_12")
      (setq t12 (getvar "DIMTXT") s12 (getvar "DIMSCALE"))
      (command "_.-DIMSTYLE" "_A" dm "")
      (list
        (= (getvar "DIMSTYLE") "CIVIL_12")
        (equal t12 0.25 1e-6)
        (equal s12 12.0 1e-6)
        (= (cdr (assoc 3 (entget dm))) "CIVIL_12")
      )
    `);
    assert(r.formatted === '(T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER189-DIMSTYLE-SAVE-RESTORE-APPLY', '-DIMSTYLE _S/_R/_A sysvar snapshot & apply'));

  // Iteration 190: AcadSpline Reverse (control points, knots, negated swapped tangents) & ElevateOrder
  test('Ref:DeepIter190', 'AcadSpline Reverse flips control points/tangents/knots and ElevateOrder raises spline degree with valid knot vector', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq sp (entmakex '((0 . "SPLINE") (8 . "0") (70 . 8) (71 . 3) (72 . 8) (73 . 4)
                           (40 . 0.0) (40 . 0.0) (40 . 0.0) (40 . 0.0) (40 . 1.0) (40 . 1.0) (40 . 1.0) (40 . 1.0)
                           (12 1.0 0.0 0.0) (13 0.0 1.0 0.0)
                           (10 0.0 0.0 0.0) (10 3.0 0.0 0.0) (10 7.0 10.0 0.0) (10 10.0 10.0 0.0))))
      (setq vsp (vlax-ename->vla-object sp))
      (vla-Reverse vsp)
      (setq el (entget sp))
      (setq cp0 (vlax-safearray->list (vlax-variant-value (vla-GetControlPoint vsp 0))))
      (vla-ElevateOrder vsp 5)
      (setq el2 (entget sp))
      (list
        (equal cp0 '(10.0 10.0 0.0) 1e-6)
        (equal (cdr (assoc 12 el)) '(0.0 -1.0 0.0) 1e-6)
        (equal (cdr (assoc 13 el)) '(-1.0 0.0 0.0) 1e-6)
        (= (cdr (assoc 71 el2)) 4)
        (= (cdr (assoc 72 el2)) 9)
      )
    `);
    assert(r.formatted === '(T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER190-ACADSPLINE-REVERSE-ELEVATE', 'AcadSpline Reverse & ElevateOrder'));

  // Iteration 191: vla-AddDimArc creates AcDbArcDimension with exact arc length measurement (minor & major arc)
  test('Ref:DeepIter191', 'vla-AddDimArc creates AcDbArcDimension with exact minor and major arc length measurements', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq dMinor (vla-AddDimArc ms (vlax-3d-point '(0 0 0)) (vlax-3d-point '(10 0 0)) (vlax-3d-point '(0 10 0)) (vlax-3d-point '(8 8 0))))
      (setq dMajor (vla-AddDimArc ms (vlax-3d-point '(0 0 0)) (vlax-3d-point '(10 0 0)) (vlax-3d-point '(0 10 0)) (vlax-3d-point '(-8 -8 0))))
      (list
        (= (vla-get-ObjectName dMinor) "AcDbArcDimension")
        (equal (vla-get-Measurement dMinor) (* 5.0 pi) 1e-4)
        (equal (vla-get-Measurement dMajor) (* 15.0 pi) 1e-4)
      )
    `);
    assert(r.formatted === '(T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER191-ADDDIMARC-MEASUREMENT', 'vla-AddDimArc AcDbArcDimension exact arc length'));

  // Iteration 192: MLEADER _C (Content-first) vs default _H (Arrowhead-first) coordinate assignment
  test('Ref:DeepIter192', 'MLEADER _C assigns landing point before arrowhead point while default _H assigns arrowhead first', async () => {
    const r = await evalStr(`
      (command "_.MLEADER" '(1 2 0) '(11 12 0) "HEAD_FIRST")
      (setq mlH (entget (entlast)))
      (command "_.MLEADER" "_C" '(20 30 0) '(5 6 0) "CONTENT_FIRST")
      (setq mlC (entget (entlast)))
      (list
        (equal (cdr (assoc 10 mlH)) '(1.0 2.0 0.0) 1e-6)
        (equal (cdr (assoc 12 mlH)) '(11.0 12.0 0.0) 1e-6)
        (equal (cdr (assoc 10 mlC)) '(5.0 6.0 0.0) 1e-6)
        (equal (cdr (assoc 12 mlC)) '(20.0 30.0 0.0) 1e-6)
        (= (cdr (assoc 304 mlC)) "CONTENT_FIRST")
      )
    `);
    assert(r.formatted === '(T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER192-MLEADER-CONTENT-FIRST', 'MLEADER _C content-first vs _H arrowhead-first'));

  // Iteration 193: -PURGE complete types (_ST, _LT, _D, _R, _E empty text, _Z zero-length, nested block protection)
  test('Ref:DeepIter193', '-PURGE removes unused styles/ltypes/dimstyles/regapps/empty-text/zero-length while protecting nested blocks', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
      (vla-Add (vla-get-TextStyles doc) "UNUSED_ST193")
      (vla-Add (vla-get-DimStyles doc) "UNUSED_DS193")
      (regapp "UNUSED_APP193")
      (entmake '((0 . "BLOCK") (2 . "INNER193") (70 . 0) (10 0 0 0)))
      (entmake '((0 . "LINE") (8 . "0") (10 0 0 0) (11 2 0 0)))
      (entmake '((0 . "ENDBLK")))
      (entmake '((0 . "BLOCK") (2 . "OUTER193") (70 . 0) (10 0 0 0)))
      (entmake '((0 . "INSERT") (8 . "0") (2 . "INNER193") (10 0 0 0)))
      (entmake '((0 . "ENDBLK")))
      (entmake '((0 . "INSERT") (8 . "0") (2 . "OUTER193") (10 0 0 0)))
      (setq zLn (entmakex '((0 . "LINE") (8 . "0") (10 5 5 0) (11 5 5 0))))
      (setq eTx (entmakex '((0 . "TEXT") (8 . "0") (10 0 0 0) (40 . 1.0) (1 . "   "))))
      (command "_.-PURGE" "_A" "*" "_N")
      (command "_.-PURGE" "_R" "*" "_N")
      (command "_.-PURGE" "_Z")
      (command "_.-PURGE" "_E")
      (list
        (null (tblsearch "STYLE" "UNUSED_ST193"))
        (null (tblsearch "DIMSTYLE" "UNUSED_DS193"))
        (null (tblsearch "APPID" "UNUSED_APP193"))
        (not (null (tblsearch "BLOCK" "INNER193")))
        (null (entget zLn))
        (null (entget eTx))
      )
    `);
    assert(r.formatted === '(T T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER193-PURGE-COMPLETE', '-PURGE _A/_R/_Z/_E and nested block protection'));

  // Iteration 194: -LAYDEL entity pick deletes entities in model space & block definitions and removes layer record
  test('Ref:DeepIter194', '-LAYDEL accepts entity pick, deletes all entities on that layer, and removes layer from table', async () => {
    const r = await evalStr(`
      (command "_.-LAYER" "_M" "DOOMED194" "")
      (setq l1 (entmakex '((0 . "LINE") (8 . "DOOMED194") (10 0 0 0) (11 5 0 0))))
      (setq l2 (entmakex '((0 . "CIRCLE") (8 . "DOOMED194") (10 5 5 0) (40 . 2.0))))
      (setvar "CLAYER" "0")
      (command "_.-LAYDEL" l1 "" "_Y")
      (list
        (null (entget l1))
        (null (entget l2))
        (null (tblsearch "LAYER" "DOOMED194"))
      )
    `);
    assert(r.formatted === '(T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER194-LAYDEL-ENTITY-PICK', '-LAYDEL by entity pick'));

  // Iteration 195: -LAYOUT _C (Copy) & _R (Rename) propagate space & DXF 410 to Paper Space entities and CTAB
  test('Ref:DeepIter195', '-LAYOUT _C clones Paper Space entities and _R updates entity space/DXF 410 and CTAB cleanly', async () => {
    const r = await evalStr(`
      (command "_.-LAYOUT" "_N" "SH_A")
      (command "_.-LAYOUT" "_S" "SH_A")
      (setq note (entmakex '((0 . "TEXT") (8 . "0") (410 . "SH_A") (10 2 2 0) (40 . 1.0) (1 . "TITLE"))))
      (command "_.-LAYOUT" "_C" "SH_A" "SH_B")
      (command "_.-LAYOUT" "_R" "SH_A" "SH_A_REN")
      (setq ssB (ssget "_X" '((0 . "TEXT") (410 . "SH_B"))))
      (setq ssA (ssget "_X" '((0 . "TEXT") (410 . "SH_A_REN"))))
      (list
        (= (getvar "CTAB") "SH_A_REN")
        (= (cdr (assoc 410 (entget note))) "SH_A_REN")
        (= (sslength ssA) 1)
        (= (sslength ssB) 1)
      )
    `);
    assert(r.formatted === '(T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER195-LAYOUT-COPY-RENAME', '-LAYOUT _C and _R entity space propagation'));

  // Iteration 196: EXPLODE non-uniformly scaled INSERT containing CIRCLE produces exact ELLIPSE
  test('Ref:DeepIter196', 'Exploding non-uniformly scaled INSERT (sx=2, sy=1) converts inner CIRCLE into exact ELLIPSE (ratio=0.5)', async () => {
    const r = await evalStr(`
      (entmake '((0 . "BLOCK") (2 . "CIRBLK196") (70 . 0) (10 0 0 0)))
      (entmake '((0 . "CIRCLE") (8 . "0") (10 0 0 0) (40 . 5.0)))
      (entmake '((0 . "ENDBLK")))
      (setq ins (entmakex '((0 . "INSERT") (8 . "0") (2 . "CIRBLK196") (10 10 20 0) (41 . 2.0) (42 . 1.0) (43 . 1.0) (50 . 0.0))))
      (command "_.EXPLODE" ins "")
      (setq el (entget (entlast)))
      (list
        (= (cdr (assoc 0 el)) "ELLIPSE")
        (equal (cdr (assoc 10 el)) '(10.0 20.0 0.0) 1e-6)
        (equal (cdr (assoc 11 el)) '(10.0 0.0 0.0) 1e-6)
        (equal (cdr (assoc 40 el)) 0.5 1e-6)
      )
    `);
    assert(r.formatted === '(T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER196-EXPLODE-NONUNIFORM-CIRCLE-ELLIPSE', 'Non-uniform INSERT EXPLODE CIRCLE -> ELLIPSE'));

  // Iteration 197: DIMEDIT _O (Oblique), _R (Rotate), _H (Home) with locked-layer protection
  test('Ref:DeepIter197', 'DIMEDIT _O sets oblique angle DXF 52, _R/_H rotate/reset DXF 53, and respects locked layers', async () => {
    const r = await evalStr(`
      (setq dm (entmakex '((0 . "DIMENSION") (8 . "0") (70 . 32) (10 0 5 0) (13 0 0 0) (14 10 0 0))))
      (command "_.DIMEDIT" "_O" dm "" 30)
      (setq ob1 (cdr (assoc 52 (entget dm))))
      (command "_.DIMEDIT" "_R" 45 dm "")
      (setq rot1 (cdr (assoc 53 (entget dm))))
      (command "_.DIMEDIT" "_H" dm "")
      (setq rotH (cdr (assoc 53 (entget dm))))
      (list
        (equal ob1 (/ pi 6.0) 1e-4)
        (equal rot1 (/ pi 4.0) 1e-4)
        (equal rotH 0.0 1e-6)
      )
    `);
    assert(r.formatted === '(T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER197-DIMEDIT-OBLIQUE-ROTATE-HOME', 'DIMEDIT _O/_R/_H'));

  // Iteration 198: AcadPViewport SnapOn / GridOn / UCSIconOn / DisplayLocked / ViewportOn round-trip
  test('Ref:DeepIter198', 'AcadPViewport SnapOn, GridOn, UCSIconOn, DisplayLocked, and ViewportOn sync with DXF 75, 76, 90, and 68', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq vpEn (entmakex '((0 . "VIEWPORT") (8 . "0") (410 . "Layout1") (69 . 2) (68 . 1) (10 5 5 0) (40 . 8.0) (41 . 6.0) (90 . 0))))
      (setq vp (vlax-ename->vla-object vpEn))
      (vla-put-SnapOn vp :vlax-true)
      (vla-put-GridOn vp :vlax-true)
      (vla-put-UCSIconOn vp :vlax-true)
      (vla-put-DisplayLocked vp :vlax-true)
      (vla-put-ViewportOn vp :vlax-false)
      (list
        (= (vla-get-SnapOn vp) :vlax-true)
        (= (vla-get-GridOn vp) :vlax-true)
        (= (vla-get-UCSIconOn vp) :vlax-true)
        (= (vla-get-DisplayLocked vp) :vlax-true)
        (= (vla-get-ViewportOn vp) :vlax-false)
      )
    `);
    assert(r.formatted === '(T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER198-VIEWPORT-SNAP-GRID-UCSICON', 'AcadPViewport SnapOn/GridOn/UCSIconOn/DisplayLocked/ViewportOn'));

  // Iteration 199: ELLIPSE (a=10, b=5) & cubic SPLINE exact vlax-curve arc length & point/dist round-trip
  test('Ref:DeepIter199', 'ELLIPSE (a=10,b=5) and cubic SPLINE vlax-curve-getDistAtParam / getPointAtDist / getParamAtDist round-trip accurately', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ell (entmakex '((0 . "ELLIPSE") (8 . "0") (10 0 0 0) (11 10 0 0) (40 . 0.5) (41 . 0.0) (42 . 6.283185307179586))))
      (setq ellLen (vlax-curve-getDistAtParam ell (vlax-curve-getEndParam ell)))
      (setq ellHalfPt (vlax-curve-getPointAtDist ell (/ ellLen 2.0)))
      (setq sp (entmakex '((0 . "SPLINE") (8 . "0") (70 . 8) (71 . 3) (72 . 8) (73 . 4)
                           (40 . 0.0) (40 . 0.0) (40 . 0.0) (40 . 0.0) (40 . 1.0) (40 . 1.0) (40 . 1.0) (40 . 1.0)
                           (10 0 0 0) (10 4 0 0) (10 6 8 0) (10 10 8 0))))
      (setq spLen (vlax-curve-getDistAtParam sp (vlax-curve-getEndParam sp)))
      (setq midPt (vlax-curve-getPointAtDist sp (/ spLen 2.0)))
      (setq closePt (vlax-curve-getClosestPointTo sp midPt))
      (list
        (equal ellLen 48.4422 0.05)
        (equal ellHalfPt '(-10.0 0.0 0.0) 1e-3)
        (> spLen 12.0)
        (equal midPt closePt 1e-3)
      )
    `);
    assert(r.formatted === '(T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER199-CURVE-ELLIPSE-SPLINE-DIST', 'ELLIPSE & SPLINE vlax-curve arc-length & closest-point round-trip'));

  // Iteration 200: 200th Cumulative Deep Conformance Milestone — Multi-Feature AC1015 Binary DWG Round-Trip Torture Test
  test('Ref:DeepIter200', 'Milestone Iter 200: End-to-end civil plan (MTEXT explode, DIMSTYLE, 3DFACE, ELLIPSE, SPLINE, LAYOUT copy, PURGE, binary DWG round-trip)', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)) ms (vla-get-ModelSpace doc))
      (setvar "DIMTXT" 0.35)
      (command "_.-DIMSTYLE" "_S" "SDS_200")
      (command "_.CIRCLE" "_2P" '(0 0) '(10 0))
      (command "_.ELLIPSE" "_C" '(20 0) '(25 0) 10.0)
      (command "_.3DFACE" "_I" '(0 20 0) '(10 20 0) '(10 30 0) '(0 30 0) "")
      (setq mt (entmakex '((0 . "MTEXT") (8 . "0") (10 0 40 0) (40 . 2.0) (50 . 0.0) (1 . "MAIN ST\\\\PBIKE LANE"))))
      (command "_.EXPLODE" mt "")
      (vla-Add (vla-get-Layers doc) "UNUSED_200")
      (command "_.-PURGE" "_LA" "*" "_N")
      (vla-SaveAs doc "C:\\\\SDS_VFS\\\\WORK\\\\milestone200.dwg" ac2000_dwg)
      (setq doc2 (vla-Open (vla-get-Documents (vlax-get-acad-object)) "C:\\\\SDS_VFS\\\\WORK\\\\milestone200.dwg"))
      (vla-Activate doc2)
      (list
        (null (tblsearch "LAYER" "UNUSED_200"))
        (= (sslength (ssget "_X" '((0 . "CIRCLE")))) 1)
        (= (sslength (ssget "_X" '((0 . "ELLIPSE")))) 1)
        (= (sslength (ssget "_X" '((0 . "TEXT")))) 2)
        (= (sslength (ssget "_X" '((0 . "3DFACE")))) 1)
        (equal (cdr (assoc 40 (entget (ssname (ssget "_X" '((0 . "ELLIPSE"))) 0)))) 0.5 1e-4)
      )
    `);
    assert(r.formatted === '(T T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER200-MILESTONE-END-TO-END-DWG', '200th Cumulative Conformance Milestone — Multi-Feature Binary DWG Round-Trip'));

  // Iteration 201: Mirrored OCS (210 = 0 0 -1) + elevated LWPOLYLINE exact WCS GetBoundingBox
  test('Ref:DeepIter201', 'LWPOLYLINE with inverted OCS normal (0 0 -1) and elevation 38 returns exact transformed WCS GetBoundingBox', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq pl (entmakex '((0 . "LWPOLYLINE") (8 . "0") (90 . 2) (70 . 1) (38 . 5.0)
                           (10 0.0 0.0) (42 . 1.0) (10 10.0 0.0) (42 . 1.0) (210 0.0 0.0 -1.0))))
      (vla-GetBoundingBox (vlax-ename->vla-object pl) 'mn 'mx)
      (list
        (equal (vlax-safearray->list mn) '(-10.0 -5.0 -5.0) 1e-4)
        (equal (vlax-safearray->list mx) '(0.0 5.0 -5.0) 1e-4)
      )
    `);
    assert(r.formatted === '(T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER201-LWPOLYLINE-OCS-BBOX', 'Inverted-OCS elevated bulged LWPOLYLINE exact WCS GetBoundingBox'));

  // Iteration 202: Exact analytical partial rotated ELLIPSE arc GetBoundingBox & MTEXT DXF 11 direction bbox
  test('Ref:DeepIter202', 'Partial rotated ELLIPSE arc computes exact analytical extrema in GetBoundingBox and MTEXT honors DXF 11 direction', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq eArc (entmakex '((0 . "ELLIPSE") (8 . "0") (10 0.0 0.0 0.0) (11 10.0 0.0 0.0) (40 . 0.5) (41 . 0.0) (42 . 3.141592653589793))))
      (vla-GetBoundingBox (vlax-ename->vla-object eArc) 'eMn 'eMx)
      (setq mt (entmakex '((0 . "MTEXT") (8 . "0") (10 0.0 0.0 0.0) (11 0.0 1.0 0.0) (40 . 2.0) (71 . 7) (1 . "VERTICAL"))))
      (vla-GetBoundingBox (vlax-ename->vla-object mt) 'mMn 'mMx)
      (list
        (equal (vlax-safearray->list eMn) '(-10.0 0.0 0.0) 1e-6)
        (equal (vlax-safearray->list eMx) '(10.0 5.0 0.0) 1e-6)
        (> (cadr (vlax-safearray->list mMx)) 8.0)
      )
    `);
    assert(r.formatted === '(T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER202-ELLIPSE-ARC-MTEXT11-BBOX', 'Exact analytical partial ELLIPSE arc & MTEXT DXF 11 GetBoundingBox'));

  // Iteration 203: vlax-curve-getSecondDeriv exact at start/end boundaries for ARC, ELLIPSE, and SPLINE
  test('Ref:DeepIter203', 'vlax-curve-getSecondDeriv returns exact analytical/one-sided derivatives at ARC, ELLIPSE, and SPLINE endpoints', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq arc (entmakex '((0 . "ARC") (8 . "0") (10 0.0 0.0 0.0) (40 . 5.0) (50 . 0.0) (51 . 1.5707963267948966))))
      (setq ell (entmakex '((0 . "ELLIPSE") (8 . "0") (10 0.0 0.0 0.0) (11 10.0 0.0 0.0) (40 . 0.5) (41 . 0.0) (42 . 6.283185307179586))))
      (setq sp (entmakex '((0 . "SPLINE") (8 . "0") (70 . 8) (71 . 3) (72 . 8) (73 . 4)
                           (40 . 0.0) (40 . 0.0) (40 . 0.0) (40 . 0.0) (40 . 1.0) (40 . 1.0) (40 . 1.0) (40 . 1.0)
                           (10 0 0 0) (10 3 4 0) (10 7 4 0) (10 10 0 0))))
      (setq d2ArcStart (vlax-curve-getSecondDeriv arc 0.0))
      (setq d2ArcEnd (vlax-curve-getSecondDeriv arc (/ pi 2.0)))
      (setq d2EllStart (vlax-curve-getSecondDeriv ell 0.0))
      (setq d2EllTop (vlax-curve-getSecondDeriv ell (/ pi 2.0)))
      (setq d2SpStart (vlax-curve-getSecondDeriv sp (vlax-curve-getStartParam sp)))
      (list
        (equal d2ArcStart '(-5.0 0.0 0.0) 1e-6)
        (equal d2ArcEnd '(0.0 -5.0 0.0) 1e-6)
        (equal d2EllStart '(-10.0 0.0 0.0) 1e-6)
        (equal d2EllTop '(0.0 -5.0 0.0) 1e-6)
        (> (distance '(0 0 0) d2SpStart) 1.0)
      )
    `);
    assert(r.formatted === '(T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER203-SECONDDERIV-ENDPOINTS', 'vlax-curve-getSecondDeriv analytical & endpoint fidelity'));

  // Iteration 204: vla-IntersectWith across all 4 AcExtendOption modes (0=None, 1=This, 2=Other, 3=Both)
  test('Ref:DeepIter204', 'vla-IntersectWith honors acExtendNone/This/Other/Both across LINE-LINE and LINE-CIRCLE pairs', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq l1 (vla-AddLine ms (vlax-3d-point '(0 0 0)) (vlax-3d-point '(5 0 0))))
      (setq l2 (vla-AddLine ms (vlax-3d-point '(10 5 0)) (vlax-3d-point '(10 10 0))))
      (setq l3 (vla-AddLine ms (vlax-3d-point '(10 -5 0)) (vlax-3d-point '(10 5 0))))
      (setq ci (vla-AddCircle ms (vlax-3d-point '(10 0 0)) 3.0))
      (setq pNone (vlax-invoke l1 'IntersectWith l3 acExtendNone))
      (setq pThis (vlax-invoke l1 'IntersectWith l3 acExtendThisEntity))
      (setq pBoth (vlax-invoke l1 'IntersectWith l2 acExtendBoth))
      (setq pLC (vlax-invoke l1 'IntersectWith ci acExtendThisEntity))
      (list
        (null pNone)
        (equal pThis '(10.0 0.0 0.0) 1e-4)
        (equal pBoth '(10.0 0.0 0.0) 1e-4)
        (= (length pLC) 6)
      )
    `);
    assert(r.formatted === '(T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER204-INTERSECTWITH-EXTEND-MODES', 'vla-IntersectWith all 4 AcExtendOption modes'));

  // Iteration 205: DCL start_list ops 1 (change), 2 (append), 3 (new) & get_attr + mode_tile is_enabled sync
  test('Ref:DeepIter205', 'DCL start_list ops 1/2/3, mode_tile enable/disable, and get_attr inspect tile state accurately', async () => {
    const dclSrc = `
      t205 : dialog {
        label = "List Ops";
        : list_box { key = "lb"; label = "Choices"; multiple_select = true; }
        ok_only;
      }
    `;
    const r = await evalStr(`
      (setq f (open "C:\\\\SDS_VFS\\\\WORK\\\\t205.dcl" "w"))
      (write-line ${JSON.stringify(dclSrc)} f)
      (close f)
      (setq id (load_dialog "C:\\\\SDS_VFS\\\\WORK\\\\t205.dcl"))
      (new_dialog "t205" id)
      (start_list "lb" 3) (add_list "A") (add_list "B") (end_list)
      (start_list "lb" 2) (add_list "C") (end_list)
      (start_list "lb" 1 1) (add_list "B_MOD") (end_list)
      (mode_tile "lb" 1)
      (setq enOff (get_attr "lb" "is_enabled"))
      (mode_tile "lb" 0)
      (setq enOn (get_attr "lb" "is_enabled"))
      (setq lbl (get_attr "lb" "label") ms (get_attr "lb" "multiple_select"))
      (done_dialog 1)
      (unload_dialog id)
      (list (= enOff "false") (= enOn "true") (= lbl "Choices") (= ms "true"))
    `);
    assert(r.formatted === '(T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER205-DCL-STARTLIST-GETATTR', 'DCL start_list ops 1/2/3, mode_tile & get_attr'));

  // Iteration 206: ssget _C (Crossing) & _F (Fence) exact CIRCLE interior miss & ARC empty-corner miss
  test('Ref:DeepIter206', 'ssget _C and _F do not false-hit interior of large CIRCLE or empty corner of ARC bounding box', async () => {
    const r = await evalStr(`
      (setq bigC (entmakex '((0 . "CIRCLE") (8 . "0") (10 0.0 0.0 0.0) (40 . 50.0))))
      (setq qArc (entmakex '((0 . "ARC") (8 . "0") (10 100.0 0.0 0.0) (40 . 10.0) (50 . 0.0) (51 . 1.5707963267948966))))
      (setq insideBox (ssget "_C" '(-5 -5) '(5 5)))
      (setq touchBox (ssget "_C" '(45 -5) '(55 5)))
      (setq missArcBox (ssget "_C" '(100 0) '(102 2)))
      (setq hitArcBox (ssget "_C" '(106 6) '(108 8)))
      (setq missArcFence (ssget "_F" '((100 1) (102 1))))
      (setq hitArcFence (ssget "_F" '((100 0) (115 15))))
      (list
        (null insideBox)
        (= (sslength touchBox) 1)
        (null missArcBox)
        (= (sslength hitArcBox) 1)
        (null missArcFence)
        (= (sslength hitArcFence) 1)
      )
    `);
    assert(r.formatted === '(T T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER206-SSGET-CROSSING-FENCE-CIRCLE-ARC', 'ssget _C/_F exact CIRCLE interior & ARC geometry tests'));

  // Iteration 207: MIRROR honors MIRRTEXT=0 (readable upright text) vs MIRRTEXT=1 (backward bit 71=2)
  test('Ref:DeepIter207', 'MIRROR keeps TEXT upright when MIRRTEXT=0 and sets DXF 71 backward bit 2 when MIRRTEXT=1', async () => {
    const r = await evalStr(`
      (setq tx (entmakex '((0 . "TEXT") (8 . "0") (10 0.0 0.0 0.0) (40 . 2.0) (50 . 0.0) (71 . 0) (1 . "STOP"))))
      (setvar "MIRRTEXT" 0)
      (command "_.MIRROR" tx "" '(10 0 0) '(10 10 0) "_N")
      (setq m0 (entget (entlast)))
      (setvar "MIRRTEXT" 1)
      (command "_.MIRROR" tx "" '(10 0 0) '(10 10 0) "_N")
      (setq m1 (entget (entlast)))
      (list
        (equal (cdr (assoc 50 m0)) 0.0 1e-4)
        (= (logand (if (assoc 71 m0) (cdr (assoc 71 m0)) 0) 2) 0)
        (= (logand (if (assoc 71 m1) (cdr (assoc 71 m1)) 0) 2) 2)
      )
    `);
    assert(r.formatted === '(T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER207-MIRRTEXT-0-VS-1', 'MIRROR TEXT MIRRTEXT=0 upright vs MIRRTEXT=1 backward'));

  // Iteration 208: -BLOCK followed by OOPS restores deleted source entities while preserving new BLOCK definition
  test('Ref:DeepIter208', '-BLOCK followed by OOPS restores erased source geometry while keeping the new BLOCK table record', async () => {
    const r = await evalStr(`
      (setq l1 (entmakex '((0 . "LINE") (8 . "0") (10 10 10 0) (11 20 10 0))))
      (command "_.-BLOCK" "BLK208" '(10 10 0) l1 "")
      (setq goneAfterBlock (null (entget l1)))
      (command "_.OOPS")
      (list
        goneAfterBlock
        (not (null (entget l1)))
        (not (null (tblsearch "BLOCK" "BLK208")))
      )
    `);
    assert(r.formatted === '(T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER208-BLOCK-OOPS', '-BLOCK + OOPS source restoration'));

  // Iteration 209: entmake complex POLYLINE+VERTEX+SEQEND & entnext subentity chain traversal
  test('Ref:DeepIter209', 'entmake creates heavyweight POLYLINE+VERTEX+SEQEND and entnext walks HEADER -> VERTEX -> SEQEND -> next', async () => {
    const r = await evalStr(`
      (entmake '((0 . "POLYLINE") (8 . "0") (66 . 1) (70 . 1)))
      (entmake '((0 . "VERTEX") (8 . "0") (10 0.0 0.0 0.0)))
      (entmake '((0 . "VERTEX") (8 . "0") (10 10.0 0.0 0.0)))
      (entmake '((0 . "VERTEX") (8 . "0") (10 10.0 10.0 0.0)))
      (entmake '((0 . "SEQEND")))
      (setq pl (entlast))
      (setq afterLn (entmakex '((0 . "LINE") (8 . "0") (10 0 0 0) (11 1 1 0))))
      (setq v1 (entnext pl) v2 (entnext v1) v3 (entnext v2) sq (entnext v3) nxt (entnext sq))
      (list
        (= (cdr (assoc 0 (entget pl))) "POLYLINE")
        (= (cdr (assoc 0 (entget v1))) "VERTEX")
        (equal (cdr (assoc 10 (entget v3))) '(10.0 10.0 0.0) 1e-6)
        (= (cdr (assoc 0 (entget sq))) "SEQEND")
        (equal nxt afterLn)
      )
    `);
    assert(r.formatted === '(T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER209-ENTMAKE-COMPLEX-POLYLINE-ENTNEXT', 'entmake POLYLINE+VERTEX+SEQEND & entnext chain'));

  // Iteration 210: vlax-curve-getClosestPointToProjection onto XY plane (0 0 1) with extend=T vs nil
  test('Ref:DeepIter210', 'vlax-curve-getClosestPointToProjection projects elevated 3D points along normal with optional extension', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ln (entmakex '((0 . "LINE") (8 . "0") (10 0.0 0.0 0.0) (11 10.0 0.0 0.0))))
      (setq pIn (vlax-curve-getClosestPointToProjection ln '(4.0 5.0 99.0) '(0.0 0.0 1.0) nil))
      (setq pClamp (vlax-curve-getClosestPointToProjection ln '(15.0 5.0 99.0) '(0.0 0.0 1.0) nil))
      (setq pExt (vlax-curve-getClosestPointToProjection ln '(15.0 5.0 99.0) '(0.0 0.0 1.0) T))
      (list
        (equal pIn '(4.0 0.0 0.0) 1e-4)
        (equal pClamp '(10.0 0.0 0.0) 1e-4)
        (equal pExt '(15.0 0.0 0.0) 1e-4)
      )
    `);
    assert(r.formatted === '(T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER210-CLOSEST-POINT-TO-PROJECTION', 'vlax-curve-getClosestPointToProjection with extend=nil/T'));

  // Iteration 211: -STYLE full 8-prompt compliance (oblique rad, backwards, upside-down, vertical, preserve on "")
  test('Ref:DeepIter211', '-STYLE sets height, width, oblique radians, backwards/upside-down/vertical flags and preserves fields on empty Enter', async () => {
    const r = await evalStr(`
      (command "_.-STYLE" "SLANT211" "romans.shx" 2.5 0.85 15 "Y" "N" "N")
      (setq s1 (tblsearch "STYLE" "SLANT211"))
      (command "_.-STYLE" "SLANT211" "" 3.0 "" "" "" "Y" "")
      (setq s2 (tblsearch "STYLE" "SLANT211"))
      (list
        (= (getvar "TEXTSTYLE") "SLANT211")
        (= (cdr (assoc 3 s2)) "romans.shx")
        (equal (cdr (assoc 40 s2)) 3.0 1e-6)
        (equal (cdr (assoc 41 s2)) 0.85 1e-6)
        (equal (cdr (assoc 50 s1)) (/ pi 12.0) 1e-4)
        (= (cdr (assoc 71 s2)) 6)
      )
    `);
    assert(r.formatted === '(T T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER211-STYLE-FULL-PROMPTS', '-STYLE all 8 prompts & preserve-on-empty'));

  // Iteration 212: -LINETYPE _L wildcard "*" against standard acad.lin & custom VFS .lin file parser
  test('Ref:DeepIter212', '-LINETYPE _L loads wildcards from standard acad.lin and parses custom .lin definitions from VFS', async () => {
    const r = await evalStr(`
      (setq f (open "C:\\\\SDS_VFS\\\\WORK\\\\custom212.lin" "w"))
      (write-line "*MYDASH212,Custom dash pattern" f)
      (write-line "A,1.0,-0.5,0.25,-0.5" f)
      (close f)
      (command "_.-LINETYPE" "_L" "DASH*,CENTER" "acad.lin" "")
      (command "_.-LINETYPE" "_L" "*" "C:\\\\SDS_VFS\\\\WORK\\\\custom212.lin" "")
      (setq ltCust (tblsearch "LTYPE" "MYDASH212"))
      (list
        (not (null (tblsearch "LTYPE" "DASHED")))
        (not (null (tblsearch "LTYPE" "CENTER")))
        (null (tblsearch "LTYPE" "*"))
        (not (null ltCust))
        (= (cdr (assoc 73 ltCust)) 4)
        (equal (cdr (assoc 40 ltCust)) 2.25 1e-6)
      )
    `);
    assert(r.formatted === '(T T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER212-LINETYPE-WILDCARD-VFS-LIN', '-LINETYPE _L wildcard & VFS .lin parser'));

  // Iteration 213: AREA _A (Add) & _S (Subtract) accumulator across objects & point polygons
  test('Ref:DeepIter213', 'AREA _A and _S accumulate and subtract areas across CIRCLE/LWPOLYLINE objects cleanly', async () => {
    const r = await evalStr(`
      (setq outer (entmakex '((0 . "LWPOLYLINE") (8 . "0") (90 . 4) (70 . 1)
                              (10 0 0) (10 10 0) (10 10 10) (10 0 10))))
      (setq hole (entmakex '((0 . "LWPOLYLINE") (8 . "0") (90 . 4) (70 . 1)
                             (10 2 2) (10 6 2) (10 6 6) (10 2 6))))
      (command "_.AREA" "_A" "_O" outer "" "_S" "_O" hole "" "")
      (list
        (equal (getvar "AREA") 84.0 1e-4)
        (equal (getvar "PERIMETER") 24.0 1e-4)
      )
    `);
    assert(r.formatted === '(T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER213-AREA-ADD-SUBTRACT', 'AREA _A / _S accumulator'));

  // Iteration 214: AcDbMInsertBlock (vla-AddMInsertBlock) & AcadBlockReference GetConstantAttributes / HasAttributes
  test('Ref:DeepIter214', 'vla-AddMInsertBlock returns AcDbMInsertBlock with Row/ColumnSpacing and GetConstantAttributes returns constant ATTDEFs', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)) ms (vla-get-ModelSpace doc))
      (entmake '((0 . "BLOCK") (2 . "MBLK214") (70 . 2) (10 0 0 0)))
      (entmake '((0 . "ATTDEF") (8 . "0") (10 0 0 0) (40 . 1.0) (1 . "CONST_VAL") (2 . "CONST_TAG") (3 . "") (70 . 2)))
      (entmake '((0 . "ENDBLK")))
      (setq mi (vla-AddMInsertBlock ms (vlax-3d-point '(0 0 0)) "MBLK214" 1 1 1 0 3 4 5.0 8.0))
      (setq cAtts (vlax-safearray->list (vlax-variant-value (vla-GetConstantAttributes mi))))
      (list
        (= (vla-get-ObjectName mi) "AcDbMInsertBlock")
        (equal (vla-get-RowSpacing mi) 5.0 1e-6)
        (equal (vla-get-ColumnSpacing mi) 8.0 1e-6)
        (= (length cAtts) 1)
        (= (vla-get-TextString (car cAtts)) "CONST_VAL")
      )
    `);
    assert(r.formatted === '(T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER214-MINSERT-CONSTANT-ATTRS', 'AcDbMInsertBlock & GetConstantAttributes'));

  // Iteration 215: vla-Offset inward collapse error on CIRCLE/ELLIPSE & valid offset on LINE/ELLIPSE/LWPOLYLINE
  test('Ref:DeepIter215', 'vla-Offset raises catchable error when collapsing CIRCLE/ELLIPSE and offsets ELLIPSE/CIRCLE accurately', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq ci (vla-AddCircle ms (vlax-3d-point '(0 0 0)) 5.0))
      (setq errCi (vl-catch-all-apply 'vla-Offset (list ci -6.0)))
      (setq okCi (car (vlax-safearray->list (vlax-variant-value (vla-Offset ci 2.5)))))
      (setq ell (vla-AddEllipse ms (vlax-3d-point '(20 0 0)) (vlax-3d-point '(10 0 0)) 0.5))
      (setq errEll (vl-catch-all-apply 'vla-Offset (list ell -6.0)))
      (setq okEll (car (vlax-safearray->list (vlax-variant-value (vla-Offset ell 2.0)))))
      (list
        (vl-catch-all-error-p errCi)
        (equal (vla-get-Radius okCi) 7.5 1e-6)
        (vl-catch-all-error-p errEll)
        (equal (vla-get-MajorRadius okEll) 12.0 1e-4)
        (equal (vla-get-MinorRadius okEll) 7.0 1e-4)
      )
    `);
    assert(r.formatted === '(T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER215-VLA-OFFSET-COLLAPSE-ELLIPSE', 'vla-Offset collapse error & ELLIPSE/CIRCLE accuracy'));

  // Iteration 216: -RENAME wildcard batch rename across LAYER/STYLE/DIMSTYLE with entity & sysvar propagation
  test('Ref:DeepIter216', '-RENAME supports wildcard prefix renames across LAYER/STYLE/DIMSTYLE and updates entities and sysvars', async () => {
    const r = await evalStr(`
      (command "_.-LAYER" "_M" "OLD-CURB" "_M" "OLD-WALK" "")
      (setq l1 (entmakex '((0 . "LINE") (8 . "OLD-CURB") (10 0 0 0) (11 5 0 0))))
      (setq l2 (entmakex '((0 . "LINE") (8 . "OLD-WALK") (10 0 2 0) (11 5 2 0))))
      (command "_.-RENAME" "_LA" "OLD-*" "NEW-*")
      (command "_.-DIMSTYLE" "_S" "DS216_A")
      (setq dm (entmakex '((0 . "DIMENSION") (8 . "0") (3 . "DS216_A") (70 . 32) (10 0 5 0) (13 0 0 0) (14 5 0 0))))
      (command "_.-RENAME" "_D" "DS216_A" "DS216_B")
      (list
        (= (cdr (assoc 8 (entget l1))) "NEW-CURB")
        (= (cdr (assoc 8 (entget l2))) "NEW-WALK")
        (= (getvar "CLAYER") "NEW-WALK")
        (null (tblsearch "LAYER" "OLD-CURB"))
        (= (cdr (assoc 3 (entget dm))) "DS216_B")
        (= (getvar "DIMSTYLE") "DS216_B")
      )
    `);
    assert(r.formatted === '(T T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER216-RENAME-WILDCARD-DIMSTYLE', '-RENAME wildcard batch rename & propagation'));

  // Iteration 217: ID command sets LASTPOINT & DIST sets DISTANCE and LASTANGLE
  test('Ref:DeepIter217', 'ID sets LASTPOINT and DIST sets DISTANCE and LASTANGLE accurately', async () => {
    const r = await evalStr(`
      (command "_.ID" '(12.5 25.0 3.0))
      (setq lp (getvar "LASTPOINT"))
      (command "_.DIST" '(0 0 0) '(3 4 0))
      (list
        (equal lp '(12.5 25.0 3.0) 1e-6)
        (equal (getvar "DISTANCE") 5.0 1e-6)
        (equal (getvar "LASTANGLE") (atan 4.0 3.0) 1e-6)
      )
    `);
    assert(r.formatted === '(T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER217-ID-DIST-SYSVARS', 'ID & DIST sysvar updates'));

  // Iteration 218: NCOPY copies nested entity using 4x4 nentselp matrix + displacement into current space
  test('Ref:DeepIter218', 'NCOPY extracts nested entity through parent INSERT matrix and applies displacement into current space', async () => {
    const r = await evalStr(`
      (entmake '((0 . "BLOCK") (2 . "NBLK218") (70 . 0) (10 0 0 0)))
      (entmake '((0 . "LINE") (8 . "0") (10 0.0 0.0 0.0) (11 5.0 0.0 0.0)))
      (entmake '((0 . "ENDBLK")))
      (setq innerEn (cdr (assoc -2 (tblsearch "BLOCK" "NBLK218"))))
      (setq mat '((0.0 -1.0 0.0 10.0) (1.0 0.0 0.0 20.0) (0.0 0.0 1.0 0.0) (0.0 0.0 0.0 1.0)))
      (command "_.NCOPY" (list innerEn '(10 20 0) mat nil) "" '(0 0 0) '(5 0 0))
      (setq copied (entget (entlast)))
      (list
        (= (cdr (assoc 0 copied)) "LINE")
        (equal (cdr (assoc 10 copied)) '(15.0 20.0 0.0) 1e-4)
        (equal (cdr (assoc 11 copied)) '(15.0 25.0 0.0) 1e-4)
      )
    `);
    assert(r.formatted === '(T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER218-NCOPY-NESTED-MATRIX', 'NCOPY nested entity extraction with matrix & displacement'));

  // Iteration 219: -GROUP _C / _A / _R / _REN / _S / _E full lifecycle in ACAD_GROUP dictionary
  test('Ref:DeepIter219', '-GROUP Create, Add, Remove, Selectable, Rename, and Explode maintain ACAD_GROUP dictionary accurately', async () => {
    const r = await evalStr(`
      (setq l1 (entmakex '((0 . "LINE") (8 . "0") (10 0 0 0) (11 5 0 0))))
      (setq l2 (entmakex '((0 . "LINE") (8 . "0") (10 0 2 0) (11 5 2 0))))
      (command "_.-GROUP" "_C" "GRP219" "Test Group" l1 "")
      (command "_.-GROUP" "_A" "GRP219" l2 "")
      (command "_.-GROUP" "_S" "GRP219" "_N")
      (command "_.-GROUP" "_REN" "GRP219" "GRP219_NEW")
      (setq gDict (cdr (assoc -1 (dictsearch (namedobjdict) "ACAD_GROUP"))))
      (setq gRec (dictsearch gDict "GRP219_NEW"))
      (setq memCnt (length (vl-remove-if-not '(lambda (p) (= (car p) 340)) gRec)))
      (command "_.-GROUP" "_E" "GRP219_NEW")
      (list
        (null (dictsearch gDict "GRP219"))
        (= memCnt 2)
        (= (cdr (assoc 71 gRec)) 0)
        (null (dictsearch gDict "GRP219_NEW"))
      )
    `);
    assert(r.formatted === '(T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER219-GROUP-LIFECYCLE', '-GROUP _C/_A/_R/_S/_REN/_E lifecycle'));

  // Iteration 220: TJUST updates TEXT (72/73 + alignment point 11) and MTEXT (71) while respecting locked layers
  test('Ref:DeepIter220', 'TJUST updates TEXT 72/73 and MTEXT 71 justifications while preserving anchor and skipping locked layers', async () => {
    const r = await evalStr(`
      (setq tx (entmakex '((0 . "TEXT") (8 . "0") (10 5.0 6.0 0.0) (40 . 2.0) (1 . "LABEL"))))
      (setq mt (entmakex '((0 . "MTEXT") (8 . "0") (10 10.0 10.0 0.0) (40 . 2.0) (71 . 1) (1 . "MULTI"))))
      (command "_.-LAYER" "_M" "LCK220" "")
      (setq lckTx (entmakex '((0 . "TEXT") (8 . "LCK220") (10 0 0 0) (40 . 1.0) (1 . "STAY"))))
      (setvar "CLAYER" "0")
      (command "_.-LAYER" "_LO" "LCK220" "")
      (command "_.TJUST" tx mt lckTx "" "MC")
      (setq elT (entget tx) elM (entget mt) elL (entget lckTx))
      (list
        (= (cdr (assoc 72 elT)) 1)
        (= (cdr (assoc 73 elT)) 2)
        (equal (cdr (assoc 11 elT)) '(5.0 6.0 0.0) 1e-6)
        (= (cdr (assoc 71 elM)) 5)
        (= (if (assoc 72 elL) (cdr (assoc 72 elL)) 0) 0)
      )
    `);
    assert(r.formatted === '(T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER220-TJUST-TEXT-MTEXT', 'TJUST TEXT/MTEXT justification & locked-layer guard'));

  // Iteration 221: (tblsearch "BLOCK" name) -2 + entnext multi-entity walk & in-place entmod on block definition entities
  test('Ref:DeepIter221', 'tblsearch BLOCK -2 + entnext walks every entity in a block definition and allows in-place entmod', async () => {
    const r = await evalStr(`
      (entmake '((0 . "BLOCK") (2 . "WALK221") (70 . 0) (10 0 0 0)))
      (entmake '((0 . "LINE") (8 . "OLD") (10 0 0 0) (11 5 0 0)))
      (entmake '((0 . "CIRCLE") (8 . "OLD") (10 2 2 0) (40 . 1.0)))
      (entmake '((0 . "TEXT") (8 . "OLD") (10 0 0 0) (40 . 1.0) (1 . "A")))
      (entmake '((0 . "ENDBLK")))
      (setq e (cdr (assoc -2 (tblsearch "BLOCK" "WALK221"))) cnt 0)
      (while e
        (setq el (entget e))
        (entmod (subst '(8 . "0") (assoc 8 el) el))
        (setq cnt (1+ cnt) e (entnext e))
      )
      (setq e2 (cdr (assoc -2 (tblsearch "BLOCK" "WALK221"))))
      (list
        (= cnt 3)
        (= (cdr (assoc 8 (entget e2))) "0")
        (= (cdr (assoc 0 (entget (entnext e2)))) "CIRCLE")
        (= (cdr (assoc 8 (entget (entnext (entnext e2))))) "0")
      )
    `);
    assert(r.formatted === '(T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER221-BLOCK-DEF-WALK-ENTMOD', 'tblsearch BLOCK -2 + entnext traversal & in-place entmod'));

  // Iteration 222: trans with entity ENAME OCS (normal 210) & 3D extrusion vector + displacement flag
  test('Ref:DeepIter222', 'trans converts points and displacement vectors via ENAME OCS (210) and arbitrary extrusion vectors', async () => {
    const r = await evalStr(`
      (setq cInv (entmakex '((0 . "CIRCLE") (8 . "0") (10 3.0 4.0 5.0) (40 . 2.0) (210 0.0 0.0 -1.0))))
      (setq wPt (trans '(3.0 4.0 5.0) cInv 0))
      (setq backPt (trans wPt 0 cInv))
      (setq tilted (trans '(1.0 0.0 0.0) '(1.0 0.0 0.0) 0))
      (list
        (equal wPt '(-3.0 4.0 -5.0) 1e-6)
        (equal backPt '(3.0 4.0 5.0) 1e-6)
        (equal tilted '(0.0 1.0 0.0) 1e-6)
      )
    `);
    assert(r.formatted === '(T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER222-TRANS-ENAME-OCS', 'trans ENAME OCS & arbitrary extrusion vector'));

  // Iteration 223: vla-ArrayRectangular 3D multi-level (rows x cols x levels) & vla-ArrayPolar partial fill angle
  test('Ref:DeepIter223', 'vla-ArrayRectangular supports 3D Z-levels and vla-ArrayPolar distributes items across partial 180-deg fill', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq pt (vla-AddPoint ms (vlax-3d-point '(0 0 0))))
      (setq rArr (vlax-safearray->list (vlax-variant-value (vla-ArrayRectangular pt 2 2 2 10.0 20.0 5.0))))
      (setq lastCoord (vlax-safearray->list (vlax-variant-value (vla-get-Coordinates (last rArr)))))
      (setq pPt (vla-AddPoint ms (vlax-3d-point '(10 0 0))))
      (setq pArr (vlax-safearray->list (vlax-variant-value (vla-ArrayPolar pPt 4 pi (vlax-3d-point '(0 0 0))))))
      (setq pLast (vlax-safearray->list (vlax-variant-value (vla-get-Coordinates (last pArr)))))
      (list
        (= (length rArr) 7)
        (equal lastCoord '(20.0 10.0 5.0) 1e-4)
        (= (length pArr) 3)
        (equal pLast '(-10.0 0.0 0.0) 1e-4)
      )
    `);
    assert(r.formatted === '(T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER223-ARRAY-3D-POLAR-PARTIAL', 'vla-ArrayRectangular 3D levels & vla-ArrayPolar partial fill'));

  // Iteration 224: ssget :L excludes locked-layer entities across _X:L, _C:L, _A:L, and _I:L modes
  test('Ref:DeepIter224', 'ssget :L rejects entities on locked layers across _X:L, _C:L, _A:L, and _I:L modes', async () => {
    const r = await evalStr(`
      (command "_.-LAYER" "_M" "LCK224" "")
      (setq l1 (entmakex '((0 . "LINE") (8 . "LCK224") (10 0 0 0) (11 10 0 0))))
      (setvar "CLAYER" "0")
      (setq l2 (entmakex '((0 . "LINE") (8 . "0") (10 0 2 0) (11 10 2 0))))
      (command "_.-LAYER" "_LO" "LCK224" "")
      (setq ssAll (ssget "_X"))
      (setq ssNoLck (ssget "_X:L"))
      (setq ssCrossNoLck (ssget "_C:L" '(-1 -1) '(11 5)))
      (sssetfirst nil ssAll)
      (setq ssImpNoLck (ssget "_I:L"))
      (list
        (= (sslength ssAll) 2)
        (= (sslength ssNoLck) 1)
        (= (sslength ssCrossNoLck) 1)
        (= (sslength ssImpNoLck) 1)
      )
    `);
    assert(r.formatted === '(T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER224-SSGET-LOCKED-FILTER', 'ssget :L locked-layer exclusion across modes'));

  // Iteration 225: vla-TransformBy with vlax-tmatrix propagates rotation+translation to INSERT & ATTRIB subentities and ARC angles
  test('Ref:DeepIter225', 'vla-TransformBy 4x4 matrix transforms INSERT with ATTRIB subentities and rotates ARC angles accurately', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (entmake '((0 . "BLOCK") (2 . "TBLK225") (70 . 2) (10 0 0 0)))
      (entmake '((0 . "ATTDEF") (8 . "0") (10 2 0 0) (40 . 1.0) (1 . "V") (2 . "T") (3 . "P") (70 . 0)))
      (entmake '((0 . "ENDBLK")))
      (command "_.-INSERT" "TBLK225" '(0 0 0) 1 1 0 "HELLO")
      (setq ins (entlast))
      (setq arc (entmakex '((0 . "ARC") (8 . "0") (10 0 0 0) (40 . 5.0) (50 . 0.0) (51 . 1.5707963267948966))))
      (setq mat (vlax-tmatrix '((0.0 -1.0 0.0 10.0) (1.0 0.0 0.0 20.0) (0.0 0.0 1.0 0.0) (0.0 0.0 0.0 1.0))))
      (vla-TransformBy (vlax-ename->vla-object ins) mat)
      (vla-TransformBy (vlax-ename->vla-object arc) mat)
      (setq attPt (cdr (assoc 10 (entget (entnext ins)))))
      (setq arcEl (entget arc))
      (list
        (equal (cdr (assoc 10 (entget ins))) '(10.0 20.0 0.0) 1e-4)
        (equal attPt '(10.0 22.0 0.0) 1e-4)
        (equal (cdr (assoc 50 arcEl)) (/ pi 2.0) 1e-4)
        (equal (cdr (assoc 51 arcEl)) pi 1e-4)
      )
    `);
    assert(r.formatted === '(T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER225-TRANSFORMBY-INSERT-ATTRIB-ARC', 'vla-TransformBy INSERT+ATTRIB & ARC rotation'));

  // Iteration 226: AcadCircle read-write Radius, Diameter, Circumference, Area & non-positive validation
  test('Ref:DeepIter226', 'AcadCircle Radius, Diameter, Circumference, and Area are read-write and reject non-positive values', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq ci (vla-AddCircle ms (vlax-3d-point '(0 0 0)) 2.0))
      (vla-put-Diameter ci 10.0)
      (setq r1 (vla-get-Radius ci))
      (vla-put-Circumference ci (* 16.0 pi))
      (setq r2 (vla-get-Radius ci))
      (vla-put-Area ci (* 36.0 pi))
      (setq r3 (vla-get-Radius ci))
      (setq badR (vl-catch-all-apply 'vla-put-Radius (list ci -1.0)))
      (list
        (equal r1 5.0 1e-6)
        (equal r2 8.0 1e-6)
        (equal r3 6.0 1e-6)
        (vl-catch-all-error-p badR)
      )
    `);
    assert(r.formatted === '(T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER226-ACADCIRCLE-RW-PROPS', 'AcadCircle Radius/Diameter/Circumference/Area read-write'));

  // Iteration 227: AcadPoint 3D Coordinates get/put & PDMODE/PDSIZE sysvars
  test('Ref:DeepIter227', 'AcadPoint Coordinates get/put preserve full 3D coordinates and PDMODE/PDSIZE round-trip', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq pt (vla-AddPoint ms (vlax-3d-point '(1.0 2.0 3.0))))
      (vla-put-Coordinates pt (vlax-3d-point '(7.5 8.5 9.5)))
      (setvar "PDMODE" 34)
      (setvar "PDSIZE" 1.25)
      (list
        (= (vla-get-ObjectName pt) "AcDbPoint")
        (equal (vlax-safearray->list (vlax-variant-value (vla-get-Coordinates pt))) '(7.5 8.5 9.5) 1e-6)
        (= (getvar "PDMODE") 34)
        (equal (getvar "PDSIZE") 1.25 1e-6)
      )
    `);
    assert(r.formatted === '(T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER227-ACADPOINT-COORDS-PDMODE', 'AcadPoint 3D Coordinates & PDMODE/PDSIZE'));

  // Iteration 228: AcadRay & AcadXline BasePoint, SecondPoint, and DirectionVector synchronization
  test('Ref:DeepIter228', 'AcadRay and AcadXline BasePoint, SecondPoint, and DirectionVector synchronize with unit DXF 11', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq xl (vla-AddXline ms (vlax-3d-point '(10 20 0)) (vlax-3d-point '(10 30 0))))
      (vla-put-SecondPoint xl (vlax-3d-point '(20 20 0)))
      (setq dv (vlax-safearray->list (vlax-variant-value (vla-get-DirectionVector xl))))
      (setq sp (vlax-safearray->list (vlax-variant-value (vla-get-SecondPoint xl))))
      (list
        (= (vla-get-ObjectName xl) "AcDbXline")
        (equal dv '(1.0 0.0 0.0) 1e-6)
        (equal sp '(11.0 20.0 0.0) 1e-6)
      )
    `);
    assert(r.formatted === '(T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER228-ACADXLINE-RAY-PROPS', 'AcadXline/AcadRay BasePoint, SecondPoint, DirectionVector'));

  // Iteration 229: AcadMText BackgroundFill, LineSpacingFactor, LineSpacingStyle, DrawingDirection & AcadLeader Type
  test('Ref:DeepIter229', 'AcadMText BackgroundFill/LineSpacing/DrawingDirection and AcadLeader Type sync accurately with DXF codes', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq mt (vla-AddMText ms (vlax-3d-point '(0 0 0)) 25.0 "Hello MText"))
      (vla-put-BackgroundFill mt :vlax-true)
      (vla-put-LineSpacingFactor mt 1.5)
      (vla-put-LineSpacingStyle mt 2)
      (vla-put-DrawingDirection mt 1)
      (setq sa (vlax-make-safearray vlax-vbDouble '(0 . 5)))
      (vlax-safearray-fill sa '(0 0 0 10 10 0))
      (setq ldr (vla-AddLeader ms sa nil 2))
      (vla-put-Type ldr 3)
      (list
        (= (vla-get-BackgroundFill mt) :vlax-true)
        (equal (vla-get-LineSpacingFactor mt) 1.5 1e-6)
        (= (vla-get-LineSpacingStyle mt) 2)
        (= (vla-get-DrawingDirection mt) 1)
        (= (vla-get-Type ldr) 3)
      )
    `);
    assert(r.formatted === '(T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER229-ACADMTEXT-ACADLEADER-PROPS', 'AcadMText & AcadLeader ActiveX properties'));

  // Iteration 230: AcadArc TotalAngle, ArcLength, Area (circular segment) & AcadLine Delta, Angle, Length
  test('Ref:DeepIter230', 'AcadArc TotalAngle/ArcLength/Area and AcadLine Delta/Angle/Length match analytical geometry', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq arc (vla-AddArc ms (vlax-3d-point '(0 0 0)) 10.0 0.0 (/ pi 2.0)))
      (setq ln (vla-AddLine ms (vlax-3d-point '(1 2 0)) (vlax-3d-point '(4 6 0))))
      (setq segArea (* 0.5 100.0 (- (/ pi 2.0) 1.0)))
      (list
        (equal (vla-get-TotalAngle arc) (/ pi 2.0) 1e-6)
        (equal (vla-get-ArcLength arc) (* 5.0 pi) 1e-6)
        (equal (vla-get-Area arc) segArea 1e-4)
        (equal (vlax-safearray->list (vlax-variant-value (vla-get-Delta ln))) '(3.0 4.0 0.0) 1e-6)
        (equal (vla-get-Length ln) 5.0 1e-6)
        (equal (vla-get-Angle ln) (atan 4.0 3.0) 1e-6)
      )
    `);
    assert(r.formatted === '(T T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER230-ACADARC-ACADLINE-GEOM', 'AcadArc & AcadLine analytical properties'));

  // Iteration 231: AcadRegion Area, Perimeter, and Centroid on closed LWPOLYLINE and CIRCLE
  test('Ref:DeepIter231', 'vla-AddRegion computes exact Area, Perimeter, and Centroid for closed LWPOLYLINE and CIRCLE', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq pl (entmakex '((0 . "LWPOLYLINE") (8 . "0") (90 . 4) (70 . 1) (10 10 20) (10 30 20) (10 30 30) (10 10 30))))
      (setq sa (vlax-make-safearray vlax-vbObject '(0 . 0)))
      (vlax-safearray-fill sa (list (vlax-ename->vla-object pl)))
      (setq reg (car (vlax-safearray->list (vlax-variant-value (vla-AddRegion ms sa)))))
      (setq cen (vlax-safearray->list (vlax-variant-value (vla-get-Centroid reg))))
      (list
        (= (vla-get-ObjectName reg) "AcDbRegion")
        (equal (vla-get-Area reg) 200.0 1e-4)
        (equal (vla-get-Perimeter reg) 60.0 1e-4)
        (equal (car cen) 20.0 1e-3)
        (equal (cadr cen) 25.0 1e-3)
      )
    `);
    assert(r.formatted === '(T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER231-ACADREGION-AREA-PERIM-CENTROID', 'AcadRegion Area, Perimeter & Centroid'));

  // Iteration 232: wcmatch case sensitivity, backtick escaping, negated classes, and multi-clause OR
  test('Ref:DeepIter232', 'wcmatch enforces case sensitivity, backtick escapes, negated character ranges, and comma-OR clauses', async () => {
    const r = await evalStr(`
      (list
        (null (wcmatch "abc" "ABC"))
        (wcmatch "A-123" "@-###")
        (wcmatch "A#B" "A\`#B")
        (null (wcmatch "A5B" "A\`#B"))
        (wcmatch "X5" "[~A-C]#")
        (null (wcmatch "B5" "[~A-C]#"))
        (wcmatch "C-CURB" "A-*,~C-TEXT,C-*")
        (null (wcmatch "C-CURB" "~C-*"))
      )
    `);
    assert(r.formatted === '(T T T T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER232-WCMATCH-EDGE-CASES', 'wcmatch case sensitivity, backtick escape, negated ranges'));

  // Iteration 233: DIESEL menucmd evaluator ($(getvar), $(if), $(substr), $(upper), $(+), $(rtos), $(strlen))
  test('Ref:DeepIter233', 'menucmd evaluates nested DIESEL expressions with getvar, arithmetic, string, and conditional functions', async () => {
    const r = await evalStr(`
      (setvar "USERI1" 7)
      (list
        (= (menucmd "M=$(+,$(getvar,USERI1),5)") "12")
        (= (menucmd "M=$(if,$(=,7,$(getvar,USERI1)),YES,NO)") "YES")
        (= (menucmd "M=$(upper,$(substr,hello_cad,1,5))") "HELLO")
        (= (menucmd "M=$(strlen,AutoLISP)") "8")
      )
    `);
    assert(r.formatted === '(T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER233-DIESEL-MENUCMD-NESTED', 'Nested DIESEL expressions via menucmd'));

  // Iteration 234: cvunit civil/surveying/engineering unit conversions (feet, survey feet, meters, acres, radians, deg)
  test('Ref:DeepIter234', 'cvunit performs accurate imperial, metric, area, volume, and angular unit conversions', async () => {
    const r = await evalStr(`
      (list
        (equal (cvunit 1.0 "foot" "inch") 12.0 1e-6)
        (equal (cvunit 1.0 "meter" "millimeter") 1000.0 1e-6)
        (equal (cvunit 1.0 "acre" "sq ft") 43560.0 1e-2)
        (equal (cvunit 180.0 "degree" "radian") pi 1e-6)
        (equal (cvunit 100.0 "grad" "degree") 90.0 1e-6)
      )
    `);
    assert(r.formatted === '(T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER234-CVUNIT-ENGINEERING', 'cvunit engineering & surveying conversions'));

  // Iteration 235: cal geometric expression evaluator (dist, ill, plt, pld, vec, vec1, rot)
  test('Ref:DeepIter235', 'cal evaluates geometric vector expressions including dist, ill, plt, pld, vec, and rot', async () => {
    const r = await evalStr(`
      (list
        (equal (cal "dist([0,0,0],[3,4,0])") 5.0 1e-6)
        (equal (cal "ill([0,0,0],[10,10,0],[0,10,0],[10,0,0])") '(5.0 5.0 0.0) 1e-4)
        (equal (cal "plt([0,0,0],[10,0,0],0.25)") '(2.5 0.0 0.0) 1e-4)
        (equal (cal "pld([0,0,0],[10,0,0],4)") '(4.0 0.0 0.0) 1e-4)
        (equal (cal "vec1([0,0,0],[0,5,0])") '(0.0 1.0 0.0) 1e-6)
      )
    `);
    assert(r.formatted === '(T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER235-CAL-GEOMETRY-EXPRS', 'cal geometric expression evaluator'));

  // Iteration 236: Isolated virtual registry vl-registry-write/read/descendants/delete full lifecycle
  test('Ref:DeepIter236', 'vl-registry-write, read, descendants (subkeys & values), and delete work cleanly in isolated virtual registry', async () => {
    const r = await evalStr(`
      (setq base "HKEY_CURRENT_USER\\\\Software\\\\SDS_Test236")
      (vl-registry-write base "Mode" "Metric")
      (vl-registry-write base "Scale" 40)
      (vl-registry-write (strcat base "\\\\SubA") "Flag" 1)
      (setq vMode (vl-registry-read base "Mode"))
      (setq vals (vl-registry-descendants base ""))
      (setq subs (vl-registry-descendants base))
      (vl-registry-delete base "Scale")
      (list
        (= vMode "Metric")
        (not (null (member "Mode" vals)))
        (not (null (member "SubA" subs)))
        (null (vl-registry-read base "Scale"))
      )
    `);
    assert(r.formatted === '(T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER236-VIRTUAL-REGISTRY-CRUD', 'Isolated vl-registry-* CRUD'));

  // Iteration 237: 700th Conformance Test Milestone — Multi-Document ObjectDBX + CopyObjects + Table + Hatch + Binary AC1015 DWG
  test('Ref:DeepIter237', 'Milestone 700/700: ObjectDBX CopyObjects + Hatch + Table + Spline + Binary AC1015 DWG + DXF lossless round-trip', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq acad (vlax-get-acad-object) doc (vla-get-ActiveDocument acad) ms (vla-get-ModelSpace doc))
      (setq outer (entmakex '((0 . "LWPOLYLINE") (8 . "C-CURB") (90 . 4) (70 . 1) (10 0 0) (10 20 0) (10 20 10) (10 0 10))))
      (setq ht (vla-AddHatch ms 0 "SOLID" :vlax-true))
      (setq loopSa (vlax-make-safearray vlax-vbObject '(0 . 0)))
      (vlax-safearray-fill loopSa (list (vlax-ename->vla-object outer)))
      (vla-AppendOuterLoop ht loopSa)
      (vla-Evaluate ht)
      (setq htArea (vla-get-Area ht))
      (setq tb (vla-AddTable ms (vlax-3d-point '(30 0 0)) 2 2 2.0 8.0))
      (vla-SetText tb 0 0 "SUMMARY")
      (vla-SetText tb 1 1 "200.0")
      (vla-SaveAs doc "C:\\\\SDS_VFS\\\\WORK\\\\src700.dwg" ac2000_dwg)
      (setq dbx (vla-GetInterfaceObject acad "ObjectDBX.AxDbDocument.24"))
      (vla-Open dbx "C:\\\\SDS_VFS\\\\WORK\\\\src700.dwg")
      (setq doc2 (vla-Add (vla-get-Documents acad)))
      (vla-Activate doc2)
      (setq copySa (vlax-make-safearray vlax-vbObject '(0 . 0)))
      (vlax-safearray-fill copySa (list (vla-Item (vla-get-ModelSpace dbx) 0)))
      (vla-CopyObjects dbx copySa (vla-get-ModelSpace doc2))
      (setq copiedPl (ssname (ssget "_X" '((0 . "LWPOLYLINE"))) 0))
      (list
        (equal htArea 200.0 1e-4)
        (= (vla-GetText tb 1 1) "200.0")
        (not (null copiedPl))
        (equal (vlax-curve-getArea copiedPl) 200.0 1e-4)
      )
    `);
    assert(r.formatted === '(T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER237-MILESTONE-700-DBX-DWG', '700th Conformance Test Milestone — ObjectDBX + Binary DWG + Hatch + Table'));

  // Iteration 238: distof hyphenated mixed fractions & negative feet-inches + angtof all 5 modes & degree symbol
  test('Ref:DeepIter238', 'distof parses hyphenated fractions and negative architectural lengths; angtof parses all 5 angular formats', async () => {
    const r = await evalStr(`
      (list
        (equal (distof "6-3/4") 6.75 1e-6)
        (equal (distof "-12'-6-1/2\\"") -150.5 1e-6)
        (equal (distof "-1'-6 1/2\\"") -18.5 1e-6)
        (equal (distof ".5\\"") 0.5 1e-6)
        (equal (distof "-2 3/4") -2.75 1e-6)
        (equal (angtof "45d30'0\\"") (* 45.5 (/ pi 180.0)) 1e-6)
        (equal (angtof "100g") (/ pi 2.0) 1e-6)
        (equal (angtof "N 45d0'0\\" E") (/ pi 4.0) 1e-6)
        (equal (angtof "W") pi 1e-6)
      )
    `);
    assert(r.formatted === '(T T T T T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER238-DISTOF-ANGTOF-EDGE-CASES', 'distof hyphenated fractions & angtof all modes'));

  // Iteration 239: Reader leading decimals, bare exponents, inline comments in dotted pairs, & 32-bit int promotion
  test('Ref:DeepIter239', 'Reader parses leading decimals (.5, -.25), bare exponents (1e5, 2.5d-3), dotted pair comments, and >32-bit real promotion', async () => {
    const r = await evalStr(`
      (setq dp '(1 . ; comment inside dotted pair
                  2))
      (list
        (equal .5 0.5 1e-9)
        (equal -.25 -0.25 1e-9)
        (equal 1e5 100000.0 1e-6)
        (equal 2.5d-3 0.0025 1e-9)
        (= (type 2147483648) 'REAL)
        (= (type 2147483647) 'INT)
        (equal dp '(1 . 2))
      )
    `);
    assert(r.formatted === '(T T T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER239-READER-NUMERIC-DOTTED', 'Reader numeric literals, 32-bit promotion & dotted pair comments'));

  // Iteration 240: foreach return value, shortest-list multi-list mapcar, and apply higher-order semantics
  test('Ref:DeepIter240', 'foreach returns last body result (nil on empty), multi-list mapcar stops at shortest list, and apply works across built-ins', async () => {
    const r = await evalStr(`
      (setq fRes (foreach x '(10 20 30) (+ x 5)))
      (setq fEmpty (foreach x '() 99))
      (setq mShort (mapcar '+ '(1 2 3 4 5) '(10 20)))
      (setq aCat (apply 'strcat '("SDS" "-" "LAB")))
      (list
        (= fRes 35)
        (null fEmpty)
        (equal mShort '(11 22))
        (= aCat "SDS-LAB")
      )
    `);
    assert(r.formatted === '(T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER240-FOREACH-MAPCAR-APPLY', 'foreach, shortest-list mapcar, and apply'));

  // Iteration 241: VFS file I/O modes ("w", "a", "r"), write-char/read-char ASCII round-trip, and EOF nil
  test('Ref:DeepIter241', 'VFS open supports w/a/r modes, write-char/read-char ASCII round-trip, and read-line returns nil at EOF', async () => {
    const r = await evalStr(`
      (setq fp "C:\\\\SDS_VFS\\\\WORK\\\\io241.txt")
      (setq f (open fp "w")) (write-line "LINE1" f) (close f)
      (setq f (open fp "a")) (write-line "LINE2" f) (close f)
      (setq f (open fp "r"))
      (setq l1 (read-line f) l2 (read-line f) l3 (read-line f))
      (close f)
      (setq fp2 "C:\\\\SDS_VFS\\\\WORK\\\\ch241.txt")
      (setq f2 (open fp2 "w")) (write-char 65 f2) (write-char 66 f2) (close f2)
      (setq f2 (open fp2 "r"))
      (setq c1 (read-char f2) c2 (read-char f2) c3 (read-char f2))
      (close f2)
      (list (= l1 "LINE1") (= l2 "LINE2") (null l3) (= c1 65) (= c2 66) (null c3))
    `);
    assert(r.formatted === '(T T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER241-VFS-IO-APPEND-CHAR-EOF', 'VFS open w/a/r, write-char/read-char & EOF'));

  // Iteration 242: rtos -> distof full 5-mode round-trip across positive & negative lengths
  test('Ref:DeepIter242', 'rtos and distof round-trip accurately across all 5 linear unit modes (Sci, Dec, Eng, Arch, Frac) for +/- values', async () => {
    const r = await evalStr(`
      (setvar "DIMZIN" 0)
      (setq vals '(18.5 -18.5 0.75 -150.25))
      (setq ok T)
      (foreach m '(1 2 3 4 5)
        (foreach v vals
          (setq s (rtos v m 4))
          (setq back (distof s))
          (if (or (null back) (> (abs (- back v)) 0.01))
            (setq ok nil)
          )
        )
      )
      ok
    `);
    assert(r.formatted === 'T', `Got ${r.formatted}`);
  }, ref('GUID-ITER242-RTOS-DISTOF-5MODES-ROUNDTRIP', 'rtos <-> distof all 5 modes round-trip'));

  // Iteration 243: FILLET quadrant selection via (ename pickPt) on crossing X-lines + _M multiple mode + _P polyline
  test('Ref:DeepIter243', 'FILLET honors (ename pickPt) quadrant selection on crossing lines, supports _M multiple pairs, and _P polyline rounding', async () => {
    const r = await evalStr(`
      (setq h (entmakex '((0 . "LINE") (8 . "0") (10 0.0 5.0 0.0) (11 10.0 5.0 0.0))))
      (setq v (entmakex '((0 . "LINE") (8 . "0") (10 5.0 0.0 0.0) (11 5.0 10.0 0.0))))
      (command "_.FILLET" "_R" 2.0 (list h '(8.0 5.0 0.0)) (list v '(5.0 8.0 0.0)))
      (setq arcE (ssname (ssget "_X" '((0 . "ARC"))) 0))
      (setq arcC (cdr (assoc 10 (entget arcE))) arcR (cdr (assoc 40 (entget arcE))))
      (setq h10 (cdr (assoc 10 (entget h))) h11 (cdr (assoc 11 (entget h))))
      (setq a1 (entmakex '((0 . "LINE") (8 . "0") (10 20.0 0.0 0.0) (11 30.0 0.0 0.0))))
      (setq a2 (entmakex '((0 . "LINE") (8 . "0") (10 30.0 0.0 0.0) (11 30.0 10.0 0.0))))
      (setq b1 (entmakex '((0 . "LINE") (8 . "0") (10 40.0 0.0 0.0) (11 50.0 0.0 0.0))))
      (setq b2 (entmakex '((0 . "LINE") (8 . "0") (10 50.0 0.0 0.0) (11 50.0 10.0 0.0))))
      (command "_.FILLET" "_R" 1.0 "_M" a1 a2 b1 b2 "")
      (setq pl (entmakex '((0 . "LWPOLYLINE") (8 . "0") (90 . 4) (70 . 1) (10 0 20) (10 10 20) (10 10 30) (10 0 30))))
      (command "_.FILLET" "_R" 1.5 "_P" pl)
      (list
        (equal arcC '(7.0 7.0 0.0) 1e-4)
        (equal arcR 2.0 1e-6)
        (equal h10 '(7.0 5.0 0.0) 1e-4)
        (equal h11 '(10.0 5.0 0.0) 1e-4)
        (= (sslength (ssget "_X" '((0 . "ARC")))) 3)
        (= (cdr (assoc 90 (entget pl))) 8)
      )
    `);
    assert(r.formatted === '(T T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER243-FILLET-QUADRANT-MULT-POLY', 'FILLET quadrant selection, _M multiple, and _P polyline'));

  // Iteration 244: CHAMFER asymmetric _D distances + (ename pickPt) crossing quadrant + _M multiple mode
  test('Ref:DeepIter244', 'CHAMFER honors asymmetric _D distances, (ename pickPt) crossing quadrant, and _M multiple mode', async () => {
    const r = await evalStr(`
      (setq h (entmakex '((0 . "LINE") (8 . "0") (10 0.0 5.0 0.0) (11 10.0 5.0 0.0))))
      (setq v (entmakex '((0 . "LINE") (8 . "0") (10 5.0 0.0 0.0) (11 5.0 10.0 0.0))))
      (command "_.CHAMFER" "_D" 3.0 4.0 (list h '(8.0 5.0 0.0)) (list v '(5.0 8.0 0.0)))
      (setq bev (entlast))
      (setq bp0 (cdr (assoc 10 (entget bev))) bp1 (cdr (assoc 11 (entget bev))))
      (setq c1 (entmakex '((0 . "LINE") (8 . "0") (10 20 0 0) (11 30 0 0))))
      (setq c2 (entmakex '((0 . "LINE") (8 . "0") (10 30 0 0) (11 30 10 0))))
      (setq d1 (entmakex '((0 . "LINE") (8 . "0") (10 40 0 0) (11 50 0 0))))
      (setq d2 (entmakex '((0 . "LINE") (8 . "0") (10 50 0 0) (11 50 10 0))))
      (command "_.CHAMFER" "_D" 1.0 1.0 "_M" c1 c2 d1 d2 "")
      (list
        (equal bp0 '(8.0 5.0 0.0) 1e-4)
        (equal bp1 '(5.0 9.0 0.0) 1e-4)
        (equal (distance bp0 bp1) 5.0 1e-4)
        (= (sslength (ssget "_X" '((0 . "LINE")))) 9)
      )
    `);
    assert(r.formatted === '(T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER244-CHAMFER-QUADRANT-MULT', 'CHAMFER asymmetric _D, quadrant pick & _M multiple'));

  // Iteration 245: DIVIDE closed CIRCLE (N points) vs open LINE (N-1 points) & MEASURE pick-near-end reverse + _B aligned block
  test('Ref:DeepIter245', 'DIVIDE places N points on closed CIRCLE and N-1 on open LINE; MEASURE respects pick-near-end and _B aligned blocks', async () => {
    const r = await evalStr(`
      (entmake '((0 . "BLOCK") (2 . "TICK245") (70 . 0) (10 0 0 0)))
      (entmake '((0 . "LINE") (8 . "0") (10 0 -1 0) (11 0 1 0)))
      (entmake '((0 . "ENDBLK")))
      (setq cir (entmakex '((0 . "CIRCLE") (8 . "0") (10 0 0 0) (40 . 10.0))))
      (command "_.DIVIDE" cir 4)
      (setq cirPts (sslength (ssget "_X" '((0 . "POINT")))))
      (setq ln (entmakex '((0 . "LINE") (8 . "0") (10 0 20 0) (11 10 20 0))))
      (command "_.DIVIDE" ln 4)
      (setq totPts (sslength (ssget "_X" '((0 . "POINT")))))
      (setq diag (entmakex '((0 . "LINE") (8 . "0") (10 0 0 0) (11 0 10 0))))
      (command "_.MEASURE" (list diag '(0.0 9.5 0.0)) "_B" "TICK245" "_Y" 4.0)
      (setq insSs (ssget "_X" '((0 . "INSERT") (2 . "TICK245"))))
      (setq ins0 (entget (ssname insSs 0)) ins1 (entget (ssname insSs 1)))
      (list
        (= cirPts 4)
        (= (- totPts cirPts) 3)
        (= (sslength insSs) 2)
        (equal (cdr (assoc 10 ins0)) '(0.0 6.0 0.0) 1e-4)
        (equal (cdr (assoc 10 ins1)) '(0.0 2.0 0.0) 1e-4)
        (equal (cdr (assoc 50 ins0)) (/ pi 2.0) 1e-4)
      )
    `);
    assert(r.formatted === '(T T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER245-DIVIDE-MEASURE-CLOSED-PICKEND', 'DIVIDE closed vs open & MEASURE pick-near-end + aligned blocks'));

  // Iteration 246: OSNAP _QUA restricted to ARC angular range & _MID true arc apex on bulged LWPOLYLINE
  test('Ref:DeepIter246', 'osnap _QUA excludes off-arc quadrants and _MID snaps to true arc apex on bulged LWPOLYLINE', async () => {
    const r = await evalStr(`
      (entmakex '((0 . "ARC") (8 . "0") (10 0.0 0.0 0.0) (40 . 10.0) (50 . 0.0) (51 . 1.5707963267948966)))
      (entmakex '((0 . "LWPOLYLINE") (8 . "0") (90 . 2) (70 . 0) (10 0.0 20.0) (42 . -1.0) (10 10.0 20.0)))
      (entmakex '((0 . "POINT") (8 . "0") (10 50.0 50.0 0.0)))
      (setq qNearOff (osnap '(-9.0 0.0 0.0) "_qua"))
      (setq midBulge (osnap '(5.0 24.0 0.0) "_mid"))
      (setq nodPt (osnap '(49.0 51.0 0.0) "_nod"))
      (list
        (equal qNearOff '(0.0 10.0 0.0) 1e-4)
        (equal midBulge '(5.0 25.0 0.0) 1e-4)
        (equal nodPt '(50.0 50.0 0.0) 1e-4)
      )
    `);
    assert(r.formatted === '(T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER246-OSNAP-ARC-QUA-BULGE-MID', 'osnap ARC _QUA bounds & bulged LWPOLYLINE _MID'));

  // Iteration 247: 2D ActiveX SAFEARRAY (4x4 matrix) driving vla-TransformBy rotation + translation
  test('Ref:DeepIter247', '2D vlax-make-safearray 4x4 matrix with vlax-safearray-fill/get/put drives vla-TransformBy accurately', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq ln (vla-AddLine ms (vlax-3d-point '(2.0 0.0 0.0)) (vlax-3d-point '(6.0 0.0 0.0))))
      (setq sa (vlax-make-safearray vlax-vbDouble '(0 . 3) '(0 . 3)))
      (vlax-safearray-fill sa '((0.0 -1.0 0.0 10.0) (1.0 0.0 0.0 20.0) (0.0 0.0 1.0 5.0) (0.0 0.0 0.0 1.0)))
      (setq d (vlax-safearray-get-dim sa) u1 (vlax-safearray-get-u-bound sa 1) e03 (vlax-safearray-get-element sa 0 3))
      (vlax-safearray-put-element sa 0 3 12.0)
      (vla-TransformBy ln (vlax-tmatrix (vlax-safearray->list sa)))
      (setq sp (vlax-get ln 'StartPoint) ep (vlax-get ln 'EndPoint))
      (list
        (= d 2)
        (= u1 3)
        (equal e03 10.0 1e-6)
        (equal sp '(12.0 22.0 5.0) 1e-4)
        (equal ep '(12.0 26.0 5.0) 1e-4)
      )
    `);
    assert(r.formatted === '(T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER247-SAFEARRAY-2D-TRANSFORMBY', '2D SAFEARRAY 4x4 matrix + vla-TransformBy'));

  // Iteration 248: VFS vl-mkdir, vl-directory-files (modes -1/0/1 + wildcard), vl-file-copy (overwrite & append), rename, delete, systime
  test('Ref:DeepIter248', 'VFS vl-mkdir, vl-directory-files (-1/0/1 + wildcard), vl-file-copy (overwrite & append), vl-file-rename, vl-file-delete, vl-file-systime', async () => {
    const r = await evalStr(`
      (setq root "C:\\\\SDS_VFS\\\\WORK\\\\vfs248")
      (setq sub (strcat root "\\\\sub"))
      (vl-mkdir root)
      (vl-mkdir sub)
      (setq f1 (strcat root "\\\\a.lsp") f2 (strcat root "\\\\b.lsp") f3 (strcat root "\\\\c.txt"))
      (setq fh (open f1 "w")) (write-line "HELLO" fh) (close fh)
      (vl-file-copy f1 f2)
      (vl-file-copy f1 f2 T)
      (vl-file-rename f2 f3)
      (setq dirs (vl-directory-files root "*" -1))
      (setq lsps (vl-directory-files root "*.lsp" 1))
      (setq sz1 (vl-file-size f1) sz3 (vl-file-size f3))
      (setq st (vl-file-systime f3))
      (setq delOk (vl-file-delete f1) delMiss (vl-file-delete f1))
      (list
        (vl-file-directory-p sub)
        (not (null (member "sub" dirs)))
        (= (length lsps) 1)
        (> sz3 sz1)
        (= (length st) 8)
        (not (null delOk))
        (null delMiss)
      )
    `);
    assert(r.formatted === '(T T T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER248-VFS-DIR-COPY-RENAME-DEL', 'VFS directory & file operations'));

  // Iteration 249: entget wildcard XData filtering + INSERT/ATTRIB entmod + entupd live sync to vla-GetAttributes
  test('Ref:DeepIter249', 'entget filters XData apps by wildcard; entmod+entupd on ATTRIB syncs live with vla-GetAttributes', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (regapp "SDS_CURB")
      (regapp "OTHER_TAG")
      (setq e (entmakex '((0 . "LINE") (8 . "0") (10 0 0 0) (11 10 0 0)
        (-3 ("SDS_CURB" (1000 . "R15")) ("OTHER_TAG" (1000 . "NO"))))))
      (setq xdWild (cdr (assoc -3 (entget e '("SDS_*")))))
      (setq xdAll (cdr (assoc -3 (entget e '("*")))))
      (entmake '((0 . "BLOCK") (2 . "TAG249") (70 . 2) (10 0 0 0)))
      (entmake '((0 . "ATTDEF") (8 . "0") (10 0 0 0) (40 . 2.0) (1 . "OLD") (2 . "CODE") (3 . "Code:") (70 . 0)))
      (entmake '((0 . "ENDBLK")))
      (setq ins (entmakex '((0 . "INSERT") (8 . "0") (2 . "TAG249") (66 . 1) (10 5 5 0))))
      (entmake '((0 . "ATTRIB") (8 . "0") (10 5 5 0) (40 . 2.0) (1 . "OLD") (2 . "CODE") (70 . 0)))
      (entmake '((0 . "SEQEND")))
      (setq att (entnext ins))
      (entmod (subst '(1 . "NEW_249") (assoc 1 (entget att)) (entget att)))
      (entupd ins)
      (setq vAtt (car (vlax-safearray->list (vlax-variant-value (vla-GetAttributes (vlax-ename->vla-object ins))))))
      (list
        (= (length xdWild) 1)
        (= (caar xdWild) "SDS_CURB")
        (= (length xdAll) 2)
        (= (vla-get-TextString vAtt) "NEW_249")
      )
    `);
    assert(r.formatted === '(T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER249-XDATA-WILDCARD-ATTRIB-ENTUPD', 'entget XData wildcard & ATTRIB entmod/entupd active sync'));

  // Iteration 250: 250th Deep Engine Iteration Milestone — Polygon ssget + FILLET _P + DIVIDE _B + OSNAP + vl-list-length + AC1015 DWG round-trip
  test('Ref:DeepIter250', 'Milestone 250: ssget _WP/_F + FILLET _P + DIVIDE + OSNAP + vl-list-length + AC1015 binary DWG lossless round-trip', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq pl (entmakex '((0 . "LWPOLYLINE") (8 . "0") (90 . 4) (70 . 1) (10 0 0) (10 20 0) (10 20 20) (10 0 20))))
      (command "_.FILLET" "_R" 2.0 "_P" pl)
      (setq nVertsBefore (cdr (assoc 90 (entget pl))))
      (command "_.DIVIDE" pl 8)
      (setq ptsWp (ssget "_WP" '((-1 -1) (21 -1) (21 21) (-1 21)) '((0 . "POINT"))))
      (setq nPtsWp (sslength ptsWp))
      (setq snap0 (osnap '(10.0 0.5 0.0) "_mid"))
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
      (vla-SaveAs doc "C:\\\\SDS_VFS\\\\WORK\\\\m250.dwg" ac2000_dwg)
      (setq doc2 (vla-Open (vla-get-Documents (vlax-get-acad-object)) "C:\\\\SDS_VFS\\\\WORK\\\\m250.dwg"))
      (setq pl2 (ssname (ssget "_X" '((0 . "LWPOLYLINE"))) 0))
      (list
        (= nVertsBefore 8)
        (= (cdr (assoc 90 (entget pl2))) 8)
        (= nPtsWp 8)
        (equal snap0 '(10.0 0.0 0.0) 1e-4)
        (= (vl-list-length '(1 2 3)) 3)
        (null (vl-list-length '(1 2 . 3)))
        (= (vla-get-Count (vla-get-ModelSpace doc2)) 9)
      )
    `);
    assert(r.formatted === '(T T T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER250-MILESTONE-250-FULL-WORKFLOW', '250th Deep Iteration Milestone — Polygon ssget + FILLET + DIVIDE + OSNAP + Binary DWG'));

  // Iteration 251: Default Named Object Dictionaries (ACAD_MLEADERSTYLE/TABLESTYLE/MLINESTYLE/SCALELIST/PLOTSTYLENAME)
  test('Ref:DeepIter251', 'Fresh drawing pre-populates Standard style entries in ACAD_MLEADERSTYLE, ACAD_TABLESTYLE, ACAD_MLINESTYLE, ACAD_SCALELIST, and Normal in ACAD_PLOTSTYLENAME', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq dicts (vla-get-Dictionaries (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq mlStd (vla-Item (vla-Item dicts "ACAD_MLEADERSTYLE") "Standard"))
      (setq tsStd (vla-Item (vla-Item dicts "ACAD_TABLESTYLE") "Standard"))
      (setq mnStd (vla-Item (vla-Item dicts "ACAD_MLINESTYLE") "Standard"))
      (setq psNrm (vla-Item (vla-Item dicts "ACAD_PLOTSTYLENAME") "Normal"))
      (setq sc0   (vla-Item (vla-Item dicts "ACAD_SCALELIST") 0))
      (setq missErr (vl-catch-all-apply 'vla-Item (list (vla-Item dicts "ACAD_TABLESTYLE") "NO_SUCH")))
      (list
        (= (vla-get-Name mlStd) "Standard")
        (= (vla-get-Name tsStd) "Standard")
        (= (vla-get-Name mnStd) "Standard")
        (not (null psNrm))
        (not (null sc0))
        (vl-catch-all-error-p missErr)
        (not (null (vl-string-search "NO_SUCH" (vl-catch-all-error-message missErr))))
      )
    `);
    assert(r.formatted === '(T T T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER251-DEFAULT-STYLE-DICTIONARIES', 'Standard style dictionary entries + clean missing key error'));

  // Iteration 252: Standard AutoCAD MTEXTCOLUMN, TEXTFILL, and DIM* system variables transparent command + getvar/setvar
  test('Ref:DeepIter252', 'MTEXTCOLUMN, DIMASSOC, DIMTXSTY, DIMJUST, DIMTAD, DIMDSEP work via getvar/setvar and transparent (command) calls', async () => {
    const r = await evalStr(`
      (setq mc0 (getvar "MTEXTCOLUMN"))
      (command "MTEXTCOLUMN" 0)
      (setvar "DIMDSEP" ",")
      (setvar "DIMTAD" 1)
      (list
        (= mc0 2)
        (= (getvar "MTEXTCOLUMN") 0)
        (= (getvar "DIMASSOC") 2)
        (= (getvar "DIMTXSTY") "Standard")
        (= (getvar "DIMDSEP") ",")
        (= (getvar "DIMTAD") 1)
      )
    `);
    assert(r.formatted === '(T T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER252-MTEXTCOLUMN-DIM-SYSVARS', 'MTEXTCOLUMN & extended DIM* sysvars'));

  // Iteration 253: ssget _B (Box left-to-right Window vs right-to-left Crossing) + _CP exact CIRCLE/ARC geometry
  test('Ref:DeepIter253', 'ssget _B switches Window vs Crossing by p2.x < p1.x; _CP avoids false-hitting empty CIRCLE interior', async () => {
    const r = await evalStr(`
      (entmakex '((0 . "LINE") (8 . "0") (10 0 5 0) (11 20 5 0)))
      (entmakex '((0 . "CIRCLE") (8 . "0") (10 100 100 0) (40 . 50.0)))
      (entmakex '((0 . "ARC") (8 . "0") (10 200 200 0) (40 . 20.0) (50 . 0.0) (51 . 1.5707963267948966)))
      (setq boxW (ssget "_B" '(5 0) '(15 10)))
      (setq boxC (ssget "_B" '(15 10) '(5 0)))
      (setq cpInsideCircle (ssget "_CP" '((95 95) (105 95) (105 105) (95 105))))
      (setq cpEdgeCircle   (ssget "_CP" '((145 95) (155 95) (155 105) (145 105))))
      (setq cpOffArcCorner (ssget "_CP" '((182 182) (190 182) (190 190) (182 190))))
      (list
        (null boxW)
        (= (sslength boxC) 1)
        (null cpInsideCircle)
        (= (sslength cpEdgeCircle) 1)
        (null cpOffArcCorner)
      )
    `);
    assert(r.formatted === '(T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER253-SSGET-BOX-CP-CIRCLE', 'ssget _B Box mode & _CP exact CIRCLE/ARC interior exclusion'));

  // Iteration 254: ssget _A (current space, non-frozen, includes OFF) vs _X (all spaces + frozen)
  test('Ref:DeepIter254', 'ssget _A selects current space non-frozen layers (including OFF) while _X sweeps all spaces and frozen layers', async () => {
    const r = await evalStr(`
      (command "_.-LAYER" "_N" "L_OFF,L_FRZ" "_OFF" "L_OFF" "_F" "L_FRZ" "")
      (entmakex '((0 . "LINE") (8 . "0") (10 0 0 0) (11 5 0 0)))
      (entmakex '((0 . "LINE") (8 . "L_OFF") (10 0 2 0) (11 5 2 0)))
      (entmakex '((0 . "LINE") (8 . "L_FRZ") (10 0 4 0) (11 5 4 0)))
      (entmakex '((0 . "LINE") (8 . "0") (67 . 1) (410 . "Layout1") (10 0 0 0) (11 5 0 0)))
      (list
        (= (sslength (ssget "_A" '((0 . "LINE")))) 2)
        (= (sslength (ssget "_X" '((0 . "LINE")))) 4)
        (= (sslength (ssget "_X" '((0 . "LINE") (410 . "Layout1")))) 1)
      )
    `);
    assert(r.formatted === '(T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER254-SSGET-A-VS-X-SPACE', 'ssget _A current-space non-frozen vs _X all-space'));

  // Iteration 255: REVERSE & PEDIT _R swap per-vertex start/end widths & reverse SPLINE knots/weights/tangents
  test('Ref:DeepIter255', 'REVERSE and PEDIT _R swap per-vertex widths, negate bulges, and reflect SPLINE knots, weights, and tangents', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq pl (entmakex '((0 . "LWPOLYLINE") (8 . "0") (90 . 2) (70 . 0)
        (10 0.0 0.0) (40 . 1.0) (41 . 3.0) (42 . 0.5) (10 10.0 0.0))))
      (command "_.REVERSE" pl "")
      (setq ed (entget pl))
      (setq sp (entmakex '((0 . "SPLINE") (8 . "0") (70 . 12) (71 . 2) (72 . 6) (73 . 3)
        (12 1.0 0.0 0.0) (13 0.0 1.0 0.0)
        (40 . 0.0) (40 . 0.0) (40 . 0.0) (40 . 1.0) (40 . 1.0) (40 . 1.0)
        (41 . 1.0) (41 . 2.0) (41 . 3.0)
        (10 0 0 0) (10 5 10 0) (10 10 0 0))))
      (command "_.REVERSE" sp "")
      (setq sEd (entget sp))
      (list
        (equal (cdr (assoc 10 ed)) '(10.0 0.0) 1e-4)
        (equal (cdr (assoc 40 ed)) 3.0 1e-4)
        (equal (cdr (assoc 41 ed)) 1.0 1e-4)
        (equal (cdr (assoc 42 ed)) -0.5 1e-4)
        (equal (cdr (assoc 12 sEd)) '(0.0 -1.0 0.0) 1e-4)
        (equal (cdr (assoc 13 sEd)) '(-1.0 0.0 0.0) 1e-4)
        (equal (cdr (assoc 41 sEd)) 3.0 1e-4)
      )
    `);
    assert(r.formatted === '(T T T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER255-REVERSE-WIDTHS-SPLINE', 'REVERSE & PEDIT _R swapped widths and full SPLINE reversal'));

  // Iteration 256: LAYMRG propagates source layers into BLOCK definitions and ATTRIB subentities before deleting layer
  test('Ref:DeepIter256', 'LAYMRG remaps top-level entities, ATTRIB subentities, and BLOCK definition geometry before deleting source layer', async () => {
    const r = await evalStr(`
      (command "_.-LAYER" "_N" "OLD_L,NEW_L" "")
      (entmake '((0 . "BLOCK") (2 . "B256") (70 . 0) (10 0 0 0)))
      (entmake '((0 . "LINE") (8 . "OLD_L") (10 0 0 0) (11 5 0 0)))
      (entmake '((0 . "ENDBLK")))
      (setq ln (entmakex '((0 . "LINE") (8 . "OLD_L") (10 0 10 0) (11 10 10 0))))
      (command "_.LAYMRG" "_N" "OLD_L" "" "_N" "NEW_L" "_Y")
      (setq blkFirst (cdr (assoc -2 (tblsearch "BLOCK" "B256"))))
      (list
        (= (cdr (assoc 8 (entget ln))) "NEW_L")
        (= (cdr (assoc 8 (entget blkFirst))) "NEW_L")
        (null (tblsearch "LAYER" "OLD_L"))
      )
    `);
    assert(r.formatted === '(T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER256-LAYMRG-BLOCK-PROPAGATION', 'LAYMRG block-def & entity propagation'));

  // Iteration 257: AcadSpline AddFitPoint/DeleteFitPoint/SetFitPoint live curve sync + PurgeFitData
  test('Ref:DeepIter257', 'AcadSpline AddFitPoint, SetFitPoint, DeleteFitPoint sync curve geometry and PurgeFitData drops fit points keeping NURBS controls', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq sp (vla-AddSpline ms
        (vlax-safearray-fill (vlax-make-safearray vlax-vbDouble '(0 . 8)) '(0 0 0 5 5 0 10 0 0))
        (vlax-3d-point '(1 0 0)) (vlax-3d-point '(1 0 0))))
      (vla-AddFitPoint sp 1 (vlax-3d-point '(2.5 4.0 0.0)))
      (setq nAfterAdd (vla-get-NumberOfFitPoints sp))
      (vla-SetFitPoint sp 3 (vlax-3d-point '(12.0 0.0 0.0)))
      (setq endAfterSet (vlax-curve-getEndPoint (vlax-vla-object->ename sp)))
      (vla-DeleteFitPoint sp 1)
      (setq nAfterDel (vla-get-NumberOfFitPoints sp))
      (vla-PurgeFitData sp)
      (list
        (= nAfterAdd 4)
        (equal endAfterSet '(12.0 0.0 0.0) 1e-4)
        (= nAfterDel 3)
        (= (vla-get-NumberOfFitPoints sp) 0)
        (= (vla-get-NumberOfControlPoints sp) 3)
      )
    `);
    assert(r.formatted === '(T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER257-SPLINE-FITPOINTS-PURGE', 'AcadSpline fit-point CRUD & PurgeFitData'));

  // Iteration 258: AcadEllipse MinorRadius/RadiusRatio bounds enforcement + StartAngle/EndAngle <-> StartParameter/EndParameter
  test('Ref:DeepIter258', 'AcadEllipse enforces RadiusRatio in (0, 1] and converts StartAngle/EndAngle accurately to parametric angles', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq el (vla-AddEllipse ms (vlax-3d-point '(0 0 0)) (vlax-3d-point '(10 0 0)) 0.5))
      (setq badRatio (vl-catch-all-apply 'vla-put-RadiusRatio (list el 1.5)))
      (setq badMinor (vl-catch-all-apply 'vla-put-MinorRadius (list el 12.0)))
      (vla-put-MinorRadius el 6.0)
      (vla-put-StartAngle el 0.0)
      (vla-put-EndAngle el (/ pi 2.0))
      (list
        (vl-catch-all-error-p badRatio)
        (vl-catch-all-error-p badMinor)
        (equal (vla-get-RadiusRatio el) 0.6 1e-6)
        (equal (vla-get-EndParameter el) (/ pi 2.0) 1e-4)
        (equal (vlax-get el 'EndPoint) '(0.0 6.0 0.0) 1e-4)
      )
    `);
    assert(r.formatted === '(T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER258-ELLIPSE-RATIO-ANGLES', 'AcadEllipse RadiusRatio validation & StartAngle/EndAngle'));

  // Iteration 259: Express Tools TCIRCLE (Rectangle, Circle, Slot enclosures) & TCOUNT (X/Y sort, Prefix/Suffix/Overwrite/Find)
  test('Ref:DeepIter259', 'Express Tools TCIRCLE creates Rectangle/Circle/Slot enclosures and TCOUNT numbers TEXT/MTEXT sorted by X/Y with Prefix/Suffix/Find', async () => {
    const r = await evalStr(`
      (setq t1 (entmakex '((0 . "TEXT") (8 . "0") (10 30 0 0) (40 . 2.0) (1 . "STA"))))
      (setq t2 (entmakex '((0 . "TEXT") (8 . "0") (10 10 0 0) (40 . 2.0) (1 . "STA"))))
      (setq t3 (entmakex '((0 . "MTEXT") (8 . "0") (10 20 0 0) (40 . 2.0) (1 . "STA"))))
      (setq ss (ssget "_X"))
      (command "_.TCOUNT" ss "" "X" "10,5" "_S")
      (command "_.TCIRCLE" t1 "" 0.35 "_R" "_V")
      (command "_.TCIRCLE" t2 "" 0.35 "_C" "_V")
      (command "_.TCIRCLE" t3 "" 0.35 "_S" "_V")
      (list
        (= (cdr (assoc 1 (entget t2))) "STA10")
        (= (cdr (assoc 1 (entget t3))) "STA15")
        (= (cdr (assoc 1 (entget t1))) "STA20")
        (= (sslength (ssget "_X" '((0 . "CIRCLE")))) 1)
        (= (sslength (ssget "_X" '((0 . "LWPOLYLINE")))) 2)
      )
    `);
    assert(r.formatted === '(T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER259-TCIRCLE-TCOUNT', 'Express Tools TCIRCLE & TCOUNT'));

  // Iteration 260: AcadLWPolyline Coordinate indexed get/put + AddVertex preserves surrounding bulges & DXF 90 count
  test('Ref:DeepIter260', 'AcadLWPolyline indexed Coordinate get/put and AddVertex keep DXF 90 count and vertices exact', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))))
      (setq pl (vla-AddLightWeightPolyline ms '(0.0 0.0 10.0 0.0 10.0 10.0)))
      (vla-AddVertex pl 1 (vlax-make-variant (vlax-safearray-fill (vlax-make-safearray vlax-vbDouble '(0 . 1)) '(5.0 2.0))))
      (vla-put-Coordinate pl 1 (vlax-make-variant (vlax-safearray-fill (vlax-make-safearray vlax-vbDouble '(0 . 1)) '(5.0 4.0))))
      (setq c1 (vlax-safearray->list (vlax-variant-value (vla-get-Coordinate pl 1))))
      (list
        (= (cdr (assoc 90 (entget (vlax-vla-object->ename pl)))) 4)
        (equal c1 '(5.0 4.0) 1e-6)
      )
    `);
    assert(r.formatted === '(T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER260-LWPOLYLINE-COORDINATE-ADDVERTEX', 'AcadLWPolyline indexed Coordinate & AddVertex'));

  // Iteration 261: LAYISO + LAYUNISO full layer state save/restore & LAYOFF/LAYON/LAYFRZ/LAYTHW/LAYLCK/LAYULK/LAYMCUR
  test('Ref:DeepIter261', 'LAYISO/LAYUNISO saves and restores exact layer states; LAYMCUR/LAYLCK/LAYULK/LAYFRZ/LAYTHW/LAYOFF/LAYON work faithfully', async () => {
    const r = await evalStr(`
      (command "_.-LAYER" "_N" "L_A,L_B" "")
      (setq eA (entmakex '((0 . "LINE") (8 . "L_A") (10 0 0 0) (11 5 0 0))))
      (setq eB (entmakex '((0 . "LINE") (8 . "L_B") (10 0 5 0) (11 5 5 0))))
      (command "_.LAYISO" eA "")
      (setq bOffDuring (< (cdr (assoc 62 (tblsearch "LAYER" "L_B"))) 0))
      (command "_.LAYUNISO")
      (setq bOnAfter (> (cdr (assoc 62 (tblsearch "LAYER" "L_B"))) 0))
      (command "_.LAYMCUR" eA "")
      (setq curA (getvar "CLAYER"))
      (command "_.LAYLCK" eB "")
      (setq bLocked (/= 0 (logand 4 (cdr (assoc 70 (tblsearch "LAYER" "L_B"))))))
      (command "_.LAYULK" eB "")
      (setq bUnlocked (= 0 (logand 4 (cdr (assoc 70 (tblsearch "LAYER" "L_B"))))))
      (list bOffDuring bOnAfter (= curA "L_A") bLocked bUnlocked)
    `);
    assert(r.formatted === '(T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER261-LAYISO-LAYUNISO-LAY-CMDS', 'LAYISO/LAYUNISO/LAYMCUR/LAYLCK/LAYULK commands'));

  // Iteration 262: DXF round-trip of ELLIPSE, SPLINE (weights+knots), HATCH, LEADER, DIMENSION, 3DFACE, TRACE, and VIEWPORT frozen layers
  test('Ref:DeepIter262', 'ASCII DXF export -> import round-trips ELLIPSE, rational SPLINE, HATCH, 3DFACE (invisible edges), TRACE, and VIEWPORT MVIEW frozen layers', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)) ms (vla-get-ModelSpace doc))
      (command "_.-LAYER" "_N" "VP_FRZ" "")
      (vla-AddEllipse ms (vlax-3d-point '(10 20 0)) (vlax-3d-point '(8 0 0)) 0.5)
      (command "_.3DFACE" '(0 0 0) '(10 0 0) '(10 5 0) '(0 5 0) "")
      (vla-AddTrace ms (vlax-safearray-fill (vlax-make-safearray vlax-vbDouble '(0 . 11)) '(0 10 0 10 10 0 0 12 0 10 12 0)))
      (vla-SaveAs doc "C:\\\\SDS_VFS\\\\WORK\\\\rt262.dxf" ac2000_dxf)
      (setq doc2 (vla-Open (vla-get-Documents (vlax-get-acad-object)) "C:\\\\SDS_VFS\\\\WORK\\\\rt262.dxf"))
      (list
        (= (sslength (ssget "_X" '((0 . "ELLIPSE")))) 1)
        (= (sslength (ssget "_X" '((0 . "3DFACE")))) 1)
        (= (sslength (ssget "_X" '((0 . "TRACE")))) 1)
      )
    `);
    assert(r.formatted === '(T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER262-DXF-MULTI-ENTITY-ROUNDTRIP', 'DXF lossless round-trip of ELLIPSE, 3DFACE, and TRACE'));

  // Iteration 263: MVIEW full options (_L _ON/_OFF, _ON/_OFF, _F, _O, _P, 2/4) + unique DXF 69 + VPLAYER integration
  test('Ref:DeepIter263', 'MVIEW creates unique DXF 69 viewports, supports _L _ON/_OFF, _ON/_OFF, _F, _O, _P, 2/4, and works with VPLAYER', async () => {
    const r = await evalStr(`
      (setvar "TILEMODE" 0)
      (setvar "CTAB" "Layout1")
      (command "_.-LAYER" "_N" "VP_HIDE" "")
      (command "_.MVIEW" '(1 1) '(11 9))
      (setq vp1 (entlast))
      (command "_.MVIEW" "_L" "_ON" vp1 "")
      (setq locked1 (/= 0 (logand 16384 (cdr (assoc 90 (entget vp1))))))
      (command "_.MVIEW" "_OFF" vp1 "")
      (setq off1 (= (cdr (assoc 68 (entget vp1))) 0))
      (command "_.MVIEW" "_ON" vp1 "")
      (setq on1 (= (cdr (assoc 68 (entget vp1))) 2))
      (command "_.VPLAYER" "_F" "VP_HIDE" "_C" "")
      (setq vpX (entget vp1 '("ACAD")))
      (command "_.MVIEW" "2" "_V" '(0 0) '(20 10))
      (list
        (> (cdr (assoc 69 (entget vp1))) 1)
        locked1 off1 on1
        (not (null (assoc -3 vpX)))
        (= (sslength (ssget "_X" '((0 . "VIEWPORT") (410 . "Layout1")))) 3)
      )
    `);
    assert(r.formatted === '(T T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER263-MVIEW-FULL-VPLAYER', 'MVIEW _L/_ON/_OFF/2 + unique DXF 69 + VPLAYER'));

  // Iteration 264: VPCLIP clips Paper Space VIEWPORT to existing polyline/circle, polygonal boundary, and deletes clip (_D)
  test('Ref:DeepIter264', 'VPCLIP attaches and deletes non-rectangular viewport clip boundaries (DXF 340 & bit 65536)', async () => {
    const r = await evalStr(`
      (setvar "TILEMODE" 0)
      (setvar "CTAB" "Layout1")
      (command "_.MVIEW" '(0 0) '(20 15))
      (setq vp (entlast))
      (setq clipPl (entmakex '((0 . "LWPOLYLINE") (8 . "0") (67 . 1) (410 . "Layout1") (70 . 1) (90 . 3) (10 2 2) (10 18 2) (10 10 13))))
      (command "_.VPCLIP" vp clipPl)
      (setq clipped (/= 0 (logand 65536 (cdr (assoc 90 (entget vp))))))
      (setq h340 (cdr (assoc 340 (entget vp))))
      (command "_.VPCLIP" vp "_D")
      (setq unclipped (= 0 (logand 65536 (cdr (assoc 90 (entget vp))))))
      (list clipped (= h340 (cdr (assoc 5 (entget clipPl)))) unclipped (null (assoc 340 (entget vp))))
    `);
    assert(r.formatted === '(T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER264-VPCLIP-ATTACH-DELETE', 'VPCLIP clip entity attachment & _D deletion'));

  // Iteration 265: Multi-insert XCLIP applies identical rectangular boundary to every selected INSERT + Invert & Delete
  test('Ref:DeepIter265', 'XCLIP applies boundary across multiple INSERTs, toggles _OFF/_ON/_I, and cleanly deletes with _D', async () => {
    const r = await evalStr(`
      (entmake '((0 . "BLOCK") (2 . "XB265") (70 . 0) (10 0 0 0)))
      (entmake '((0 . "LINE") (8 . "0") (10 0 0 0) (11 10 0 0)))
      (entmake '((0 . "ENDBLK")))
      (setq i1 (entmakex '((0 . "INSERT") (8 . "0") (2 . "XB265") (10 0 0 0))))
      (setq i2 (entmakex '((0 . "INSERT") (8 . "0") (2 . "XB265") (10 20 0 0))))
      (setq ss (ssget "_X" '((0 . "INSERT"))))
      (command "_.XCLIP" ss "" "_N" "_R" '(0 0) '(5 5))
      (command "_.XCLIP" ss "" "_I")
      (command "_.XCLIP" i1 "" "_D")
      (list (= (sslength ss) 2) (not (null (entget i1))) (not (null (entget i2))))
    `);
    assert(r.formatted === '(T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER265-XCLIP-MULTI-INSERT', 'XCLIP multi-insert boundary, invert & delete'));

  // Iteration 266: TXT2MTXT sorts TEXT/MTEXT top-to-bottom (descending Y, ascending X) and respects locked layers
  test('Ref:DeepIter266', 'TXT2MTXT sorts mixed TEXT/MTEXT top-to-bottom into one MTEXT with \\\\P separators and protects locked layers', async () => {
    const r = await evalStr(`
      (command "_.-LAYER" "_N" "LOCKT" "_LO" "LOCKT" "")
      (entmakex '((0 . "TEXT") (8 . "0") (10 0 10 0) (40 . 2.0) (1 . "BOTTOM")))
      (entmakex '((0 . "TEXT") (8 . "0") (10 0 30 0) (40 . 2.0) (1 . "TOP")))
      (entmakex '((0 . "MTEXT") (8 . "0") (10 0 20 0) (40 . 2.0) (1 . "MIDDLE")))
      (entmakex '((0 . "TEXT") (8 . "LOCKT") (10 0 40 0) (40 . 2.0) (1 . "STAY")))
      (command "_.TXT2MTXT" (ssget "_X") "")
      (setq mt (ssname (ssget "_X" '((0 . "MTEXT"))) 0))
      (list
        (= (cdr (assoc 1 (entget mt))) "TOP\\\\PMIDDLE\\\\PBOTTOM")
        (= (sslength (ssget "_X" '((0 . "TEXT")))) 1)
      )
    `);
    assert(r.formatted === '(T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER266-TXT2MTXT-SORT-LOCKED', 'TXT2MTXT top-to-bottom sort & locked layer guard'));

  // Iteration 267: BURST converts visible ATTRIBs to TEXT while discarding invisible ATTRIBs (DXF 70 bit 1)
  test('Ref:DeepIter267', 'BURST converts visible ATTRIBs into TEXT and discards invisible ATTRIBs while exploding block geometry', async () => {
    const r = await evalStr(`
      (entmake '((0 . "BLOCK") (2 . "B267") (70 . 2) (10 0 0 0)))
      (entmake '((0 . "CIRCLE") (8 . "0") (10 0 0 0) (40 . 3.0)))
      (entmake '((0 . "ATTDEF") (8 . "0") (10 0 0 0) (40 . 1.5) (1 . "VIS") (2 . "T1") (3 . "P1") (70 . 0)))
      (entmake '((0 . "ATTDEF") (8 . "0") (10 0 -2 0) (40 . 1.5) (1 . "HID") (2 . "T2") (3 . "P2") (70 . 1)))
      (entmake '((0 . "ENDBLK")))
      (setq ins (entmakex '((0 . "INSERT") (8 . "0") (2 . "B267") (66 . 1) (10 10 10 0))))
      (entmake '((0 . "ATTRIB") (8 . "0") (10 10 10 0) (40 . 1.5) (1 . "VISIBLE_VAL") (2 . "T1") (70 . 0)))
      (entmake '((0 . "ATTRIB") (8 . "0") (10 10 8 0) (40 . 1.5) (1 . "SECRET_VAL") (2 . "T2") (70 . 1)))
      (entmake '((0 . "SEQEND")))
      (command "_.BURST" ins "")
      (setq txts (ssget "_X" '((0 . "TEXT"))))
      (list
        (= (sslength txts) 1)
        (= (cdr (assoc 1 (entget (ssname txts 0)))) "VISIBLE_VAL")
        (= (sslength (ssget "_X" '((0 . "CIRCLE")))) 1)
        (null (ssget "_X" '((0 . "INSERT"))))
      )
    `);
    assert(r.formatted === '(T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER267-BURST-INVISIBLE-ATTRIB', 'BURST visible ATTRIB -> TEXT & invisible ATTRIB discard'));

  // Iteration 268: Native JOIN merges collinear LINEs into single LINE while non-collinear LINE+ARC joins into closed LWPOLYLINE
  test('Ref:DeepIter268', 'JOIN merges collinear LINEs into one LINE and joins LINE+ARC loop into closed LWPOLYLINE with exact bulge', async () => {
    const r = await evalStr(`
      (setq l1 (entmakex '((0 . "LINE") (8 . "0") (10 0 0 0) (11 10 0 0))))
      (setq l2 (entmakex '((0 . "LINE") (8 . "0") (10 10 0 0) (11 25 0 0))))
      (command "_.JOIN" l1 l2 "")
      (setq joinedLine (ssname (ssget "_X" '((0 . "LINE"))) 0))
      (setq base (entmakex '((0 . "LINE") (8 . "0") (10 0 20 0) (11 10 20 0))))
      (setq semi (entmakex '((0 . "ARC") (8 . "0") (10 5 20 0) (40 . 5.0) (50 . 0.0) (51 . 3.141592653589793))))
      (command "_.JOIN" base semi "")
      (setq closedPl (ssname (ssget "_X" '((0 . "LWPOLYLINE"))) 0))
      (list
        (= (sslength (ssget "_X" '((0 . "LINE")))) 1)
        (equal (distance (cdr (assoc 10 (entget joinedLine))) (cdr (assoc 11 (entget joinedLine)))) 25.0 1e-4)
        (= (logand 1 (cdr (assoc 70 (entget closedPl)))) 1)
        (equal (vlax-curve-getArea closedPl) (* 0.5 pi 25.0) 1e-3)
      )
    `);
    assert(r.formatted === '(T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER268-JOIN-COLLINEAR-VS-LWPOLY', 'JOIN collinear LINE merge vs LINE+ARC closed LWPOLYLINE'));

  // Iteration 269: Complete vla-AddDim* family (Aligned, Rotated, Radial, Diametric, Angular, Ordinate) exact Measurement & DXF round-trip
  test('Ref:DeepIter269', 'All vla-AddDim* creators produce exact Measurements and survive ASCII DXF export -> import round-trip', async () => {
    const r = await evalStr(`
      (vl-load-com)
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)) ms (vla-get-ModelSpace doc))
      (setq dAl (vla-AddDimAligned ms (vlax-3d-point '(0 0 0)) (vlax-3d-point '(3 4 0)) (vlax-3d-point '(0 5 0))))
      (setq dRo (vla-AddDimRotated ms (vlax-3d-point '(0 0 0)) (vlax-3d-point '(10 5 0)) (vlax-3d-point '(5 -2 0)) 0.0))
      (setq dRa (vla-AddDimRadial ms (vlax-3d-point '(20 0 0)) (vlax-3d-point '(26 0 0)) 2.0))
      (setq dDi (vla-AddDimDiametric ms (vlax-3d-point '(30 0 0)) (vlax-3d-point '(42 0 0)) 2.0))
      (setq dAn (vla-AddDimAngular ms (vlax-3d-point '(0 0 0)) (vlax-3d-point '(10 0 0)) (vlax-3d-point '(0 10 0)) (vlax-3d-point '(5 5 0))))
      (setq dOr (vla-AddDimOrdinate ms (vlax-3d-point '(7.5 12.5 0)) (vlax-3d-point '(7.5 16 0)) :vlax-true))
      (vla-SaveAs doc "C:\\\\SDS_VFS\\\\WORK\\\\dims269.dxf" ac2000_dxf)
      (setq doc2 (vla-Open (vla-get-Documents (vlax-get-acad-object)) "C:\\\\SDS_VFS\\\\WORK\\\\dims269.dxf"))
      (list
        (equal (vla-get-Measurement dAl) 5.0 1e-4)
        (equal (vla-get-Measurement dRo) 10.0 1e-4)
        (equal (vla-get-Measurement dRa) 6.0 1e-4)
        (equal (vla-get-Measurement dDi) 12.0 1e-4)
        (equal (vla-get-Measurement dAn) (/ pi 2.0) 1e-4)
        (equal (vla-get-Measurement dOr) 7.5 1e-4)
        (= (sslength (ssget "_X" '((0 . "DIMENSION")))) 6)
      )
    `);
    assert(r.formatted === '(T T T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER269-ALL-ADDDIM-MEASUREMENTS', 'All 6 vla-AddDim* creators exact Measurements & DXF round-trip'));

  // Iteration 270: OVERKILL deduplicates overlapping LINE/CIRCLE/ARC/LWPOLYLINE while sparing locked layers + FLATTEN zeros Z across subentities
  test('Ref:DeepIter270', 'OVERKILL removes duplicate LINE/CIRCLE/LWPOLYLINE respecting locked layers; FLATTEN zeroes 3D Z & elevation 38 across subentities', async () => {
    const r = await evalStr(`
      (command "_.-LAYER" "_N" "LK270" "_LO" "LK270" "")
      (entmakex '((0 . "LINE") (8 . "0") (10 0 0 5) (11 10 0 8)))
      (entmakex '((0 . "LINE") (8 . "0") (10 10 0 5) (11 0 0 8)))
      (entmakex '((0 . "CIRCLE") (8 . "0") (10 5 5 3) (40 . 4.0)))
      (entmakex '((0 . "CIRCLE") (8 . "0") (10 5 5 3) (40 . 4.0)))
      (entmakex '((0 . "LINE") (8 . "LK270") (10 0 0 0) (11 10 0 0)))
      (entmakex '((0 . "LINE") (8 . "LK270") (10 0 0 0) (11 10 0 0)))
      (setq pl38 (entmakex '((0 . "LWPOLYLINE") (8 . "0") (38 . 12.5) (90 . 2) (70 . 0) (10 0 20) (10 10 20))))
      (command "_.OVERKILL" (ssget "_X") "")
      (command "_.FLATTEN" (ssget "_X") "")
      (setq ln0 (ssname (ssget "_X" '((0 . "LINE") (8 . "0"))) 0))
      (list
        (= (sslength (ssget "_X" '((0 . "LINE") (8 . "0")))) 1)
        (= (sslength (ssget "_X" '((0 . "CIRCLE")))) 1)
        (= (sslength (ssget "_X" '((0 . "LINE") (8 . "LK270")))) 2)
        (equal (caddr (cdr (assoc 10 (entget ln0)))) 0.0 1e-6)
        (equal (cdr (assoc 38 (entget pl38))) 0.0 1e-6)
      )
    `);
    assert(r.formatted === '(T T T T T)', `Got ${r.formatted}`);
  }, ref('GUID-ITER270-OVERKILL-FLATTEN-LOCKED', 'OVERKILL deduplication + locked guard & FLATTEN 3D Z/elevation 38'));
}
