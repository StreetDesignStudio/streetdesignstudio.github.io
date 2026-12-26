# Findings: Defects & Behavioral Differences in SDS AutoLISP Corpus

This log records genuine defects, bugs, edge-case hazards, and single-file vs. suite-copy behavioral differences observed while testing all 143 tracked `.lsp` files in `StreetDesignStudio/streetdesignstudio.github.io` (initial baseline `e44aeb9`; live `origin/main` merged at `a4684544`).

**Resolution status on `origin/main` (`a4684544`):**
- **Findings #1–#8** (`SUPERBREAK`, `CAPP`, `CHORD`, `LQSELA`, `PLOUTLINE`, `PSFR`, `RADLEN`, `TXTMRG`): **FIXED & MERGED on `main` (PR #232)**. All 16 single-file and suite targets now **PASS unpatched**; their 8 lab patches have been retired.
- **Findings #9–#10** (`DYNBUILD.lsp`): **FIXED & MERGED on `main` (PR #233)** in `build-kit/dynamic/DYNBUILD.lsp`, which now **PASSES 49/49 families unpatched** (`DYNTEST`, `DYNONE`, `DYNBUILD`, `DYNSWAP`). The untouched historical snapshot `data/reference/pre-root-migration-20261130/DYNBUILD.lsp` still exhibits both defects unpatched and retains `lab/autolisp/patches/DYNBUILD.patch` (`FAIL -> PASS`).

**Policy:** Source `.lsp` files under `public/`, `build-kit/`, `data/`, and `pipeline/` are never edited by this lab. Every finding below cites the exact file, line number, input, expected behavior, actual behavior, and resolution.

---

## Finding 1: `SUPERBREAK` drops all corner-broken polyline pieces before the intersection-break phase

- **Files & Lines:**
  - `public/downloads/autolisp/commands/SUPERBREAK.lsp`: lines 326–328 (`bac:make-piece`), 363–365 (`bac:make-piece-from-indices`), 576 (`C:SUPERBREAK`)
  - `public/downloads/autolisp/EASYEDIT.lsp`: lines 560–562, 597–599, 1564 (identical defect in suite copy)
- **Fault:** **LISP defect** (verified against Autodesk AutoLISP Reference for `boundp`).
- **Input:** Select an L-shaped open `LWPOLYLINE` `(0,0)-(20,0)-(20,20)` (90° corner at `(20,0)`), an unlocked `LINE` `(10,10)-(30,10)` crossing the vertical leg at `(20,10)`, and a locked `LINE` `(10,-5)-(10,5)` crossing the horizontal leg at `(10,0)`; run `SUPERBREAK`.
- **Expected:** Phase 1 (`BRKATANGLES`) splits the L-polyline into 2 segments `(0,0)-(20,0)` and `(20,0)-(20,20)`. Phase 2 (`BRKALL`) checks all 4 entities (the 2 new pieces plus the 2 lines), breaking the horizontal piece at `(10,0)`, the vertical piece at `(20,10)`, and the unlocked lane line at `(20,10)` — yielding 4 curb polyline segments, 2 lane line halves, and 1 unbroken locked cutting edge.
- **Actual:** Phase 1 splits the L-polyline into 2 pieces, but Phase 2 reports `Intersection-break -> 2 entity(s) checked, 0 had crossing(s), 0 break point(s) processed`. Zero intersections with the newly split polyline pieces are broken.
- **Root Cause:** Line 576 initializes `(setq *bac:piece-collector* '())`. In AutoLISP, `'()` is `nil`. Per Autodesk's published `boundp` specification, `(boundp sym)` returns `nil` both when a symbol is unbound **and when it is bound to `nil`**. Consequently, `(if (boundp '*bac:piece-collector*) ...)` in `bac:make-piece` (L326) and `bac:make-piece-from-indices` (L363) always evaluates to `nil`, so `*bac:piece-collector*` remains `nil` forever and no corner-broken piece is ever passed into `combined-ss`.
- **Proposed Fix:** Replace `(boundp '*bac:piece-collector*)` with an explicit boolean flag `*bac:collecting*` set to `T` in `C:SUPERBREAK` (and reset to `nil` on completion and in `*error*`):
  ```lisp
  (setq *bac:collecting* T *bac:piece-collector* '())
  ...
  (if *bac:collecting*
    (setq *bac:piece-collector* (cons result *bac:piece-collector*)))
  ```

---

## Finding 2: `CAPP` silently drops appended text and deletes the source entity when target is `TEXT`

- **Files & Lines:**
  - `public/downloads/autolisp/commands/CAPP.lsp`: lines 128–141 (`RC:writetext`), lines 212–225 (`C:CAPP`)
  - `public/downloads/autolisp/EASYTEXT.lsp`: matching `RC:writetext` / `C:CAPP` definition
- **Fault:** **LISP defect** (silent data loss).
- **Input:** Pre-select a `TEXT` entity (`"first line note"`) as target, run `CAPP`, pick another `TEXT` entity (`"second line note"`) as source via `nentsel`.
- **Expected:** Target `TEXT` updates to contain both texts (e.g. `"first line note second line note"`), or `CAPP` refuses single-line `TEXT` targets without deleting the source.
- **Actual:** `CAPP` builds `combined = ("first line note" "second line note")`, calls `(RC:writetext target "TEXT" combined)`, which executes `(setq content (car lines))` (line 129) — **discarding `(cdr lines)` completely**, writing `"first line note"` back onto itself, returning `T`, printing `>> TEXT APPENDED: TEXT -> TEXT <<`, and then executing `(entdel sourceename)` (line 221), permanently deleting the user's source text without appending anything.
- **Proposed Fix:** Join all strings in `lines` with `" "` for single-line `TEXT` targets in `RC:writetext`:
  ```lisp
  ((= etype "TEXT")
    (setq content (car lines))
    (foreach ln (cdr lines) (setq content (strcat content " " ln)))
    ...)
  ```

---

## Finding 3: `CHORD` fails to skip closed polylines due to `vlax-get` vs `:vlax-true` type mismatch

- **Files & Lines:**
  - `public/downloads/autolisp/commands/CHORD.lsp`: line 28 (`(if (= (vlax-get obj 'Closed) :vlax-true)`)
  - `public/downloads/autolisp/EASYEDIT.lsp`: matching `C:CHORD` definition
- **Fault:** **LISP defect** (verified against Autodesk Visual LISP Reference for `:vlax-true` and `vlax-get`).
- **Input:** Select a closed `LWPOLYLINE` (e.g. closed 4-vertex curb island on `C-CURB`, DXF group `70 = 1`); run `CHORD`.
- **Expected:** Per `CHORD`'s header and code intent (L29–32), closed polylines are skipped and left intact with `Skipped (closed, not deleted): 1`.
- **Actual:** In AutoCAD Visual LISP, `vlax-get` converts `VARIANT_BOOL` to integer `-1` (true) or `0` (false), while `:vlax-true` is a keyword symbol (`SYM`). `(= -1 :vlax-true)` evaluates to `nil`. Thus the skip branch is unreachable, and `CHORD` deletes the closed polyline and replaces it with a degenerate zero-length 2-vertex polyline whose start and end points coincide.
- **Proposed Fix:** Replace `(vlax-get obj 'Closed)` with `(vla-get-Closed obj)` (which returns `:vlax-true` / `:vlax-false`), or compare `(= (vlax-get obj 'Closed) -1)`:
  ```lisp
  (if (= (vla-get-Closed obj) :vlax-true)
  ```

---

## Finding 4: `LQSELA` selects entities on locked layers despite catalog specification

- **Files & Lines:**
  - `public/downloads/autolisp/commands/LQSELA.lsp`: lines 15–28 (`ES:layer-visible-p`), lines 34–36 (`ES:layer-selectable-p`)
  - `public/downloads/autolisp/EASYSELECT.lsp`: matching `ES:layer-visible-p` / `c:LQSELA` definition
  - `src/content/docs/cad/autolisp.md`: `cmd-lqsela` description (*"similar to Ctrl+A but skipping frozen and locked layers"*)
- **Fault:** **LISP / catalog mismatch** (omitted DXF group 70 bit-4 check).
- **Input:** Run `LQSELA` in a drawing containing entities on a locked visible layer (`C-LOCKED`, DXF `70 = 4`).
- **Expected:** Entities on frozen, off, xref, **and locked** layers are excluded from the selection set.
- **Actual:** `ES:layer-visible-p` checks only `(= (logand (cdr (assoc 70 lrec)) 1) 0)` (not frozen) and `(>= (cdr (assoc 62 lrec)) 0)` (on). Bit `4` (locked) is never checked, so `LQSELA` selects all entities on `C-LOCKED`.
- **Proposed Fix:** Add a locked check `(= (logand (cdr (assoc 70 lrec)) 4) 0)` inside `ES:layer-selectable-p` (leaving `ES:layer-visible-p` unchanged for callers that only check visibility).

---

## Finding 5: `PLOUTLINE` calls `vla-EndUndoMark` unconditionally in `*error*` on pre-selection cancel

- **Files & Lines:**
  - `public/downloads/autolisp/commands/PLOUTLINE.lsp`: lines 97–99 (`*error*`), line 114 (`vla-StartUndoMark`)
  - `public/downloads/autolisp/EASYEDIT.lsp`: matching `c:PLOUTLINE` definition
- **Fault:** **LISP hygiene hazard** (unguarded undo closure).
- **Input:** Run `PLOUTLINE` and press Esc/Cancel during `(ssget)` (line 109), before `(vla-StartUndoMark doc)` on line 114 executes.
- **Expected:** `*error*` closes an undo mark only if `PLOUTLINE` actually opened one.
- **Actual:** `*error*` unconditionally calls `(vla-EndUndoMark doc)` even though no undo mark was started. At top-level depth 0 AutoCAD ignores it, but if `PLOUTLINE` is invoked inside a script or parent undo group, cancelling at selection prematurely closes the caller's undo group.
- **Proposed Fix:** Guard with a local `undo-open` boolean set to `T` right after `(vla-StartUndoMark doc)` and reset to `nil` after `(vla-EndUndoMark doc)`:
  ```lisp
  (if undo-open (vla-EndUndoMark doc))
  ```
- **Verified Patch:** `lab/autolisp/patches/PLOUTLINE.patch` (verified `FAIL -> PASS` on both single file and `EASYEDIT.lsp`; `unmatchedEndUndoCount`: `1 -> 0`).

---

## Finding 6: `PSFR` crashes mid-batch when a matching Paper Space `TEXT`/`MTEXT` sits on a locked layer

- **Files & Lines:**
  - `public/downloads/autolisp/commands/PSFR.lsp`: lines 80–82 (`PSFR:process-vla-ent`)
  - `public/downloads/autolisp/EASYTEXT.lsp`: lines 2880–2882 (identical defect in suite copy)
- **Fault:** **LISP defect** (unguarded ActiveX write + missing `*error*` handler).
- **Input:** A layout (`Layout1`) containing a Paper Space `TEXT` entity on a locked layer (`C-LOCKED`, text `"LOCKED DRAFT NOTE"`) alongside unlocked title-block text (`"SHEET 1 OF 10 DRAFT"`); run `PSFR`, find `"DRAFT"`, replace `"FINAL"`.
- **Expected:** Locked-layer text is skipped safely without aborting the batch replacement across remaining layouts/drawings.
- **Actual:** Although `PSFR:process-vla-ent` wraps `vla-get-ObjectName`, `vla-get-TextString`, `vla-get-Layouts`, and `vla-get-Block` in `vl-catch-all-apply`, line 81 calls `(vla-put-TextString obj newval)` bare without `vl-catch-all-apply` or a locked-layer check, crashing with `; error: Automation Error. On locked layer`.
- **Proposed Fix:** Wrap `vla-put-TextString` in `vl-catch-all-apply` and clear `changed` when the write fails:
  ```lisp
  (if changed
    (if (vl-catch-all-error-p (vl-catch-all-apply 'vla-put-TextString (list obj newval)))
      (setq changed nil)
    )
  )
  ```
- **Verified Patch:** `lab/autolisp/patches/PSFR.patch` (verified `FAIL -> PASS` on both single file and `EASYTEXT.lsp`).

---

## Finding 7: `RADLEN` crashes with `bad argument type: numberp: nil` when arcs have identical lengths (`vl-sort` duplicate drop)

- **Files & Lines:**
  - `public/downloads/autolisp/commands/RADLEN.lsp`: lines 122–134 (`c:RADLEN`)
  - `public/downloads/autolisp/EASYANNO.lsp`: lines 520–532 (identical defect in suite copy)
- **Fault:** **LISP defect** (verified against Autodesk Visual LISP Reference for `vl-sort`).
- **Input:** Select 4 identical 90° curb return `ARC`s of radius `20.0'` (each arc length `10π ≈ 31.4159'`); run `RADLEN`.
- **Expected:** Prints `4 arc(s)` and exact `min`, `p25`, `p50`, `p75`, and `max` lengths (`31.42`).
- **Actual:** `cnt` is `(length lens)` = `4`, so `i50 = 1` and `i75 = 2`. Per Autodesk's published `vl-sort` specification (*"Duplicate elements may be eliminated from the list"*), `(vl-sort lens '<)` collapses the 4 identical lengths into a 1-element list `(31.4159)`. `(nth i50 srt)` evaluates to `nil`, and `(rtos nil 2 2)` crashes with `; error: bad argument type: numberp: nil`. Even when duplicates only shrink the list without hitting `nil`, percentiles `p25`/`p50`/`p75` are skewed.
- **Proposed Fix:** Sort indices with `vl-sort-i` (which Autodesk documents as preserving duplicates) and map back to `lens`:
  ```lisp
  (setq srt (mapcar '(lambda (k) (nth k lens)) (vl-sort-i lens '<)))
  ```
- **Verified Patch:** `lab/autolisp/patches/RADLEN.patch` (verified `FAIL -> PASS` on both single file and `EASYANNO.lsp`).

---

## Finding 8: `TXTMRG` `KEEP` mode set via `TXTMRGCFG` is immediately overwritten back to `DELETE`

- **Files & Lines:**
  - `public/downloads/autolisp/commands/TXTMRG.lsp`: lines 234–237 (`TXTMRG:defaults`), lines 245–249 (`c:TXTMRGCFG`), line 608 (`TXTMRG:run`)
  - `public/downloads/autolisp/EASYTEXT.lsp`: lines 1458–1461 (identical defect in suite copy)
- **Fault:** **LISP defect** (unexpected data deletion despite user preference).
- **Input:** Toggle `TXTMRGCFG` -> `D` (`*txtmrg:delete*` becomes `nil`, printing `TXTMRG sources after merge is now: KEEP`), then run `TXTMRG` on two `TEXT` entities.
- **Expected:** Source `TEXT` entities are preserved untouched (`KEEP` mode).
- **Actual:** `TXTMRG:run` calls `(TXTMRG:defaults)` on line 608, which checks `(if (null *txtmrg:delete*) (setq *txtmrg:delete* T))`. Because `KEEP` mode is represented by `nil`, `(null *txtmrg:delete*)` evaluates to `T` and silently resets `*txtmrg:delete*` back to `T` (`DELETE`), permanently deleting the user's source texts.
- **Proposed Fix:** Guard default initialization with a dedicated `*txtmrg:init*` sentinel flag instead of `(null *txtmrg:delete*)`:
  ```lisp
  (defun TXTMRG:defaults ()
    (if (not *txtmrg:init*)
      (setq *txtmrg:delete* T *txtmrg:init* T)
    )
    (princ)
  )
  (TXTMRG:defaults)
  ```
- **Verified Patch:** `lab/autolisp/patches/TXTMRG.patch` (verified `FAIL -> PASS` on both single file and `EASYTEXT.lsp`).

---

## Verified Patch & Merged-Fix Index

Verified by `node lab/autolisp/tests/verify-patches.mjs` (`1/1` active patch `FAIL -> PASS` + `17/17` merged `origin/main` targets PASS unpatched):

- **Active patch (historical snapshot):** `lab/autolisp/patches/DYNBUILD.patch` — applies to `data/reference/pre-root-migration-20261130/DYNBUILD.lsp` (Findings #9 & #10)
- **Retired patches (merged to `origin/main` in PR #232 & PR #233 — all 17 live files now PASS unpatched):**
  - `SUPERBREAK` (Finding #1), `CAPP` (Finding #2), `CHORD` (Finding #3), `LQSELA` (Finding #4), `PLOUTLINE` (Finding #5), `PSFR` (Finding #6), `RADLEN` (Finding #7), `TXTMRG` (Finding #8), and live `build-kit/dynamic/DYNBUILD.lsp` (Findings #9 & #10)

---

## Finding #9: `DYNBUILD.lsp` — Dynamic-Scope Shadowing of `r` Inside `sss:step` Breaks All Non-Master Dynamic Block Families

- **Files:** `build-kit/dynamic/DYNBUILD.lsp` (lines 82–86, called from lines 173–226) and identical pre-migration copy `data/reference/pre-root-migration-20261130/DYNBUILD.lsp` (lines 82–86)
- **Commands affected:** `DYNTEST`, `DYNBUILD`, `DYNONE` (every family built from scratch via `sss:build-new`, including `CROSSWALK CONTINENTAL` and `LANE WORD`; master-based families in `sss:extend` such as `SIGNAL STANDARD` and `LOOP DETECTOR SINGLE` pass because line 282 uses `(sss:get f 40)` directly instead of the local variable `r`)
- **Input:** Open `build-kit/dynamic/DYNAMIC-SOURCE.dwg` (with `masters/*.dwg` from `DYNBUILD.zip`) and run `DYNTEST` or `DYNBUILD`.
- **Expected:** `CROSSWALK CONTINENTAL` gets length array + stretch + width stretch + rotation grips; `LANE WORD` gets 15 visibility states + rotation grip; all 49 families in `DYN_FAMILIES` build with `PASS`.
- **Actual:** Every `sss:step` lambda in `sss:build-new` (`length`, `flip`, `rotation`, `visibility`) fails with:
  ```
  STEP length stopped: bad argument type: numberp: nil (*)
  STEP rotation stopped: bad argument type: numberp: nil (*)
  STEP visibility stopped: bad argument type: numberp: nil (*)
  FAIL CROSSWALK CONTINENTAL  visibility 0/0  properties:
  FAIL LANE WORD  visibility 0/15  properties:
  ```
- **Root Cause (AutoLISP Dynamic Scoping):** Per Autodesk's AutoLISP Reference (*About Local Variables*), AutoLISP uses **dynamic scoping**, not lexical closures. `sss:build-new` declares local `r` (`(setq r (sss:get f 40))` = `2.0`) and passes quoted lambdas referencing `r` (`(* 2.0 r)`, `(* 1.4 r)`, `(* 1.5 r)`) to `(sss:step label fn)`. However, `sss:step` declares its **own** local variable with the identical name `r`:
  ```lisp
  (defun sss:step (label fn / r)
    (setq r (vl-catch-all-apply fn nil))
    ...
  ```
  Upon entering `sss:step`, the caller's `r` (`2.0`) is pushed onto the dynamic binding stack and shadowed by `sss:step`'s uninitialized local `r` (`nil`) *before* `(vl-catch-all-apply fn nil)` invokes the lambda. Inside every lambda in `sss:build-new`, `r` therefore evaluates to `nil`.
- **Proposed Fix (`lab/autolisp/patches/DYNBUILD.patch`):** Rename `sss:step`'s local variable from `r` to `step-res`. With this single-symbol rename applied in memory, `DYNTEST` passes 4/4 and `DYNBUILD` builds **49/49 families (`49 PASS / 0 FAIL`)** on the real `DYNAMIC-SOURCE.dwg` + `masters/*.dwg`, and `DYNSWAP` replaces static blocks from `DYNAMIC-FAMILY-MAP.csv`.

---

## Finding #10: `DYNBUILD.lsp` (`DYNSWAP`) — `(not (vla-get-ReadOnly p))` Always Evaluates to `nil`, Preventing Every Visibility State and Flip From Being Set

- **Files:** `build-kit/dynamic/DYNBUILD.lsp` (line 387) and identical pre-migration copy `data/reference/pre-root-migration-20261130/DYNBUILD.lsp` (line 387)
- **Commands affected:** `DYNSWAP` (`sss:set-prop`)
- **Input:** Run `DYNSWAP` on a plan drawing containing static block `CT-A24E-BIKE` mapped by `DYNAMIC-FAMILY-MAP.csv` to dynamic block `LANE WORD`, target visibility state `"BIKE"`.
- **Expected:** `DYNSWAP` inserts `LANE WORD` and sets its `Visibility1` dynamic property to `"BIKE"` (and sets `Flip` to `1` when column 4 is `"1"`).
- **Actual:** `Visibility1` stays stuck at its default first state `"ONLY"`, and `DYNSWAP.log` writes `state not found: LANE WORD / BIKE` for every non-default state!
- **Root Cause:** In AutoCAD ActiveX, `(vla-get-ReadOnly p)` returns `:vlax-false` (a truthy ActiveX boolean constant) for writable properties, never `nil`. Therefore `(not (vla-get-ReadOnly p))` is `(not :vlax-false)` which ALWAYS evaluates to `nil` (whereas `CAD-TOOLS.lsp` line 67 correctly writes `(= (vla-get-ReadOnly p) :vlax-false)`). Because the `if` condition is always `nil`, `sss:set-prop` never calls `vla-put-Value` on any dynamic property.
- **Proposed Fix (`lab/autolisp/patches/DYNBUILD.patch`):** Change `(not (vla-get-ReadOnly p))` on line 387 to `(= (vla-get-ReadOnly p) :vlax-false)`. With both hunks of `DYNBUILD.patch` applied, `DYNSWAP` accurately sets `Visibility1` to `"BIKE"` (and flips when requested) and passes 8/8 seeded one-token mutations.


