# SDS AutoLISP Test Lab — Resume Checkpoint (Hour 40 / Round 5)

- **Branch:** `antigravity/autolisp-test-lab` (merged `origin/main` `a4684544` at `cb1a2d00`; `core.autocrlf = false`; local commits ONLY — never invoke `git push`)
- **Bundle:** `lab-hour.bundle` at repository root (listed in `.git/info/exclude`, generated from `origin/main..antigravity/autolisp-test-lab`)
- **Directive Items 1 & 2 (COMPLETE & VERIFIED):**
  - **Item 1:** 10 newly drawn crypto-random seeds (`939540, 281758, 717601, 299308, 535234, 328212, 899660, 218457, 812017, 570862`) = **`869/1040 (83.6%)`** average, lowest **`EASYWORKFLOW 56/80 (70.0%)`**, **`XRL 75/80 (93.8%)`**, **`XRLA 64/80 (80.0%)`**.
  - **Item 2:** `run-calibration.ps1` & `sds-calibrate.lsp` have `0 SECURELOAD` writes and full `FILEDIA` save/restore (normal exit, error handler, and across `_.OPEN` switches via `orig-filedia.txt`). `PASS (AutoCAD)` remains `NOT RUN`.
- **Directive Item 3 (Hour 40 Wave 6/6b Online Corpus Loop — ALL PROVEN REACHES `65.0%`, UNTOUCHED HELD-OUT REACHES `65.2%`!):**
  - Diagnosed DEV-80% (`4,865`-file stratified DEV sample; held-out 20% strictly untouched) confirming ZERO raw JS runtime exceptions, and implemented genuine Autodesk-documented fixes + OOM/sandbox hardening:
    1. `activex.mjs`: Completed consistent `ObjectName` across all remaining AutoCAD ActiveX collections & records (`ModelSpace`, `PaperSpace`, `Blocks`, `Layers`, `Layer`, `Layouts`, `Layout`, `Views`, `UCSs`, `Groups`, `DimStyles`, `TextStyles`, `Viewports`, `SelectionSets`); implemented `AcadTextStyle.Annotative`, `LastHeight`, `Document`, `Application`, `Delete` (protecting `"Standard"` & active style), and Autodesk-accurate `SetFont`/`FontFile` (preserving `.ttc`/`.ttf`/`.otf` in DXF `3`, clearing `.shx` to `""`, syncing `Bold`/`Italic`, and writing authentic `"ACAD"` XData `(1000 . typeFace)` + `(1071 . flags)`); implemented AutoCAD 2008+ `IAcadTable2` methods (`GetContentType`, `GetDataType2`, `GetHasFormula`, `IsEmpty`) and `AcDbAttribute` `MTextAttributeContent` get/put + `UpdateMTextAttribute`, all registered in `vlax-method-applicable-p`.
    2. `builtins.mjs`: Fixed Autodesk-documented `SSNAME` & `SSNAMEX` to accept Real or Integer index (`Math.trunc(numVal(...))` — supports selection sets `> 32,767` per Autodesk Reference); added runaway memory caps (`STRCAT` 16 MB, `APPEND` 500k elements).
    3. `commands.mjs`: Added split-call `COPY` (e.g. `(command "_.COPY" ss "" "_M" "_NON" p1)` followed by loop of target points and `(command)`) and split-call detailed `-PLOT`; capped auto-undo history snapshots to `8` when `db.entities.length > 500` to prevent runaway-loop OOM.
    4. `database.mjs`, `evaluator.mjs`, `session.mjs`, `eval-corpus.mjs`: Added `DrawingDatabase.maxEntities` cap (`50,000` default / `4,000` corpus), `Evaluator.timeoutMs` wall-clock deadline checked every 2,048 steps, and `session.transcript` 2 MB cap; set realistic sandbox budgets (`100,000` load / `1.5s`, `500,000` cmd / `2.0s`) and tracked `STYLE` table DXF/`fontInfo` diffs in `snapState`.
  - **Full 18,251-File Corpus Results (`iter-round5-h40b-18251`, `465.9s`, EXIT 0, ZERO OOM):**
    - **ALL (`18,251`):** `Parsed=18,048 (98.9%) | Loaded=16,767 (91.9%, +5) | CmdsRun=9,887/13,511 (73.2%, +42) | OutcomesProven=8,777/13,511 (65.0%, +37 in H40, +387 since H35)`
    - **DEV 80% (`14,596`):** `Parsed=14,437 (98.9%) | Loaded=13,417 (91.9%, +5) | CmdsRun=7,929/10,817 (73.3%, +37) | OutcomesProven=7,020/10,817 (64.9%, +33 in H40)`
    - **UNTOUCHED HELD-OUT 20% (`3,655`):** `Parsed=3,611 (98.8%) | Loaded=3,350 (91.7%) | CmdsRun=1,958/2,694 (72.7%, +5) | OutcomesProven=1,757/2,694 (65.2%, +4 in H40, +67 since H35!)`
- **Verification Snapshot:**
  - Autodesk Conformance: `2,815/2,815 PASS, 0 FAIL` (Batch 78: `DeepIter2339`–`DeepIter2352`)
  - SDS 143 Corpus: `142/143 PASS`, `1` expected FAIL (`pre-root-migration/DYNBUILD.lsp`), `0 UNSUPPORTED`, `130/130` single commands PASS, `0` suite parity diffs
  - Universal Edge-Case Matrix: `650/650 PASS, 0 FAIL`
  - ZIP Byte-for-Byte Parity: `147/147` entries across `10` ZIPs, `0` mismatches (`core.autocrlf = false`)
  - Calibration Pack Verification: `PASS` (`0 SECURELOAD`, `FILEDIA` save/restore, `13/13` real command runs, `6/6` strict importer rejections)
  - Redistributable Benchmarks: `1,266/1,266 PASS, 0 FAIL`
  - Design Automation Local Mock: `4/4 PASS`
- **Exact Next Step (Hour 41):**
  1. Run a fresh DEV-80%-only diagnostic on stratified slice `i % 3 === 2` (`~4,865` DEV files; held-out 20% strictly untouched) targeting top `CMD_ERROR` clusters (`1,075` DEV files: `VLA-OBJECT: NIL`, `ActiveX safearray is empty`, `vlax-ename->vla-object`, `bad point value`, `divide by zero`, `read-line`), `LOAD_LISP_ERROR` (`330`), `CMD_STEP_LIMIT` (`71`), and `ranCommands > 0 && provenCommands === 0` (`909`).
  2. Implement genuine Autodesk-documented engine fixes + conformance Batch 79 (`2,815 -> 2,835+ PASS`), verify all gates, run `iter-round5-h41-18251` to push untouched Held-Out past **`65.5%`**, rebuild packages, Browser QA Pass 41, local commit `"lab: hour 41, 12 of 13"`, and refresh `lab-hour.bundle`.
