# SDS AutoLISP Test Lab — Resume Checkpoint (Hour 37 / Round 5)

- **Branch:** `antigravity/autolisp-test-lab` (merged `origin/main` `a4684544` at `cb1a2d00`; `core.autocrlf = false`; local commits ONLY — never invoke `git push`)
- **Bundle:** `lab-hour.bundle` at repository root (listed in `.git/info/exclude`, generated from `origin/main..antigravity/autolisp-test-lab`)
- **Directive Items 1 & 2 (COMPLETE & VERIFIED):**
  - **Item 1:** 10 newly drawn crypto-random seeds (`939540, 281758, 717601, 299308, 535234, 328212, 899660, 218457, 812017, 570862`) = **`869/1040 (83.6%)`** average, lowest **`EASYWORKFLOW 56/80 (70.0%)`**, **`XRL 75/80 (93.8%)`**, **`XRLA 64/80 (80.0%)`**.
  - **Item 2:** `run-calibration.ps1` & `sds-calibrate.lsp` have `0 SECURELOAD` writes and full `FILEDIA` save/restore (normal exit, error handler, and across `_.OPEN` switches via `orig-filedia.txt`). `PASS (AutoCAD)` remains `NOT RUN`.
- **Directive Item 3 (Hour 37 Wave 3 / 3b / 3c Online Corpus Loop — FURTHER LIFT ON UNTOUCHED HELD-OUT!):**
  - Diagnosed DEV-80% (`14,596` files; held-out 20% strictly untouched) and fixed 10 genuine Autodesk-documented engine gaps:
    1. `database.mjs`: Canonical Autodesk DXF defaults for `VIEWPORT` (`12`, `16`, `17`, `40`, `41`, `45`, `51`, `68`, `69`, `90`), `HATCH` (`75`, `76`, `52`, `41`, `77`, `78`, `98` + seed `10` after loops), and `MULTILEADER` (`11`, `210`).
    2. `activex.mjs`: Added official Autodesk Table constants (`acTableTopToBottom`, `acTableBottomToTop`, `acUnknownRow`, `acGridLineAll`), COM-compatible numeric coercion (`Math.trunc(numVal(...))`) on `GetBulge`/`SetBulge`/`GetWidth`/`SetWidth`/`AddVertex`/`ArrayRectangular`/`ArrayPolar`/`AddHatch`/`AddAttribute`/`AddTable`, and `DynamicBlockReferenceProperties` collection iteration via `vlax-for`.
    3. `commands.mjs`: Fixed multi-call `TRIM` (and added multi-call `EXTEND`) so Fence steps `(command "_F" a b "")` execute immediately while keeping `TRIM`/`EXTEND` active until standalone `(command "")` (Autodesk `EXTRIM` idiom); added `TABLESTYLE`/`-TABLESTYLE`; fixed `LENGTHEN` query mode `(command "LENGTHEN" ent "")` to set `PERIMETER` without mutating the curve; extended `AREA` to accept abbreviated `OB`/`OBJ`/`ENT` prefixes.
    4. `builtins.mjs`: Implemented Autodesk AutoLISP 2015+ error-mode stack built-ins `*push-error-using-command*`, `*push-error-using-stack*`, and `*pop-error-mode*`.
    5. `dcl.mjs`: `start_dialog` without active `new_dialog` returns `-1` cleanly instead of throwing; custom `is_default = true` / `is_cancel = true` buttons close dialogs with status `1` / `0` natively.
    6. `eval-corpus.mjs`: DCL host selects actual `is_default` button and fills blank edit boxes realistically; state-diff verification snapshots actual Layer table DXF properties, all symbol table/layout/plotconfig/dictionary counts, preferences, and non-transient drawing sysvars while keeping `undoBalanced`, `cmdechoRestored`, and strict error rejection unchanged.
  - **Full 18,251-File Corpus Results (`iter-round5-h37b-18251`):**
    - **ALL (`18,251`):** `Parsed=18,048 (98.9%) | Loaded=16,760 (91.8%) | CmdsRun=9,829/13,510 (72.8%) | OutcomesProven=8,574/13,510 (63.5%, +0.4% / +50 files in H37, +184 since H35)`
    - **DEV 80% (`14,596`):** `Parsed=14,437 (98.9%) | Loaded=13,410 (91.9%) | CmdsRun=7,882/10,816 (72.9%) | OutcomesProven=6,854/10,816 (63.4%, +0.4% / +43 files in H37)`
    - **UNTOUCHED HELD-OUT 20% (`3,655`):** `Parsed=3,611 (98.8%) | Loaded=3,350 (91.7%) | CmdsRun=1,947/2,694 (72.3%) | OutcomesProven=1,720/2,694 (63.8%, +7 files in H37, +30 since H35!)`
- **Verification Snapshot:**
  - Autodesk Conformance: `2,772/2,772 PASS, 0 FAIL` (Batch 75 appended: `DeepIter2289`–`DeepIter2309`)
  - SDS 143 Corpus: `142/143 PASS`, `1` expected FAIL (`pre-root-migration/DYNBUILD.lsp`), `0 UNSUPPORTED`, `332/332` edge cases, `0` suite parity diffs
  - Universal Edge-Case Matrix: `650/650 PASS, 0 FAIL`
  - ZIP Byte-for-Byte Parity: `147/147` entries across `10` ZIPs, `0` mismatches (`core.autocrlf = false`)
  - Redistributable Benchmarks: `1,269/1,269 PASS, 0 FAIL` across `305` distinct repos
- **Exact Next Step (Hour 38):**
  1. Run Wave 4 DEV-80%-only deep diagnostic targeting the remaining `1,067` `CMD_ERROR` and `134` `CMD_STEP_LIMIT` DEV files (focusing on top `numberp`/`bad point`/`rtos`/`substr`/`strcase`/`ActiveX`/`native command` patterns).
  2. Implement verified Autodesk-documented engine fixes, add conformance Batch 76 (`2,772 -> 2,800+ PASS`), verify all 7 gates, and re-run full `eval-corpus.mjs --label=iter-round5-h38-18251` to raise untouched Held-Out 20% past `1,720/2,694 (63.8%)`.
  3. Rebuild packages, run Browser QA Pass 38, update `ITERATIONS.md`/`hourly-status.json`/`resume.md`, pass `check-public-safety.mjs`, commit locally `"lab: hour 38, 12 of 13"`, and refresh `lab-hour.bundle`.
