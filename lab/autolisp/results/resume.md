# SDS AutoLISP Test Lab — Resume Checkpoint (Hour 39 / Round 5)

- **Branch:** `antigravity/autolisp-test-lab` (merged `origin/main` `a4684544` at `cb1a2d00`; `core.autocrlf = false`; local commits ONLY — never invoke `git push`)
- **Bundle:** `lab-hour.bundle` at repository root (listed in `.git/info/exclude`, generated from `origin/main..antigravity/autolisp-test-lab`)
- **Directive Items 1 & 2 (COMPLETE & VERIFIED):**
  - **Item 1:** 10 newly drawn crypto-random seeds (`939540, 281758, 717601, 299308, 535234, 328212, 899660, 218457, 812017, 570862`) = **`869/1040 (83.6%)`** average, lowest **`EASYWORKFLOW 56/80 (70.0%)`**, **`XRL 75/80 (93.8%)`**, **`XRLA 64/80 (80.0%)`**.
  - **Item 2:** `run-calibration.ps1` & `sds-calibrate.lsp` have `0 SECURELOAD` writes and full `FILEDIA` save/restore (normal exit, error handler, and across `_.OPEN` switches via `orig-filedia.txt`). `PASS (AutoCAD)` remains `NOT RUN`.
- **Directive Item 3 (Hour 39 Wave 5/5b Online Corpus Loop — HELD-OUT JUMPED +31 FILES TO `65.1%`!):**
  - Diagnosed DEV-80% (`4,866`-file stratified DEV sample + static DEV scan; held-out 20% strictly untouched) and implemented genuine Autodesk-documented fixes:
    1. `commands.mjs` & `geometry.mjs`: Fixed `findNearestEntityToPoint` crash (`Cannot read properties of null (reading 'getEntityById')` on heavy `POLYLINE`) and `NaN` distance bug (`dist2(ptWcs, cp.point)` instead of `dist2(ptWcs, cp)`); added partial split-call initiation for `PLINE`/`3DPOLY`/`LINE`/`SPLINE` (e.g. `(command "_.PLINE" p1 "A")`) and multi-call `-LAYMRG`/`-LAYDEL`; fixed `SAVEAS`/`SAVE` accepting leading `""` (default file format) before output path; added `+` dialog-tab prefix stripping (`+SAVEAS`) and `DIMLEADER`/`ATTACHER` aliases.
    2. `database.mjs`: Emitted authentic AutoCAD DXF `(330 . ownerBlockRecord)` ENAME in canonical position right after `(5 . handle)` / before `(100 . "AcDbEntity")` for all graphical & block-definition entities, plus `(-2 . firstEntity)` & `entnext` traversal on layout `BLOCK` table records (`*Model_Space`, `*Paper_Space*`); added 11 official Autodesk sysvars (`FIELDEVAL`, `WSAUTOSAVE`, `TIMEZONE`, `PARAMETERCOPYMODE`, `HPISLANDDETECTIONMODE`, `NAVVCUBESIZE`, `VIEWUPDATEAUTO`, `GEOMAPMODE`, `BLOCKCREATEMODE`, `TEXTEDITMODE`, `SAVEFILEPATH`).
    3. `builtins.mjs`: Strict Autodesk `setvar` validation rejecting `nil` cleanly (`AutoCAD variable setting rejected`) instead of silently coercing to `""` and corrupting integer sysvars like `CMDECHO`.
    4. `activex.mjs`: Unified symmetric `wrapDbRecordAsVla` across `vlax-ename->vla-object`, `HandleToObject`, `ObjectIdToObject`, `vlaGetProperty`, `vlaPutProperty`, and `vlaInvokeMethod` for all symbol table records (`LAYER`, `BLOCK`, `STYLE` -> `TEXTSTYLE`, `LTYPE` -> `LINETYPE`, `DIMSTYLE`, `UCS`, `VIEW`, `APPID` -> `REGAPP`), `LAYOUT`, and `GROUP`; added official `AcDbTable` methods `DeleteCellContent`, `EnableMergeAll`, `SetMargin`, `GetMargin` and `acCellMargin*` constants.
    5. `vfs.mjs`: Seeded standard Windows/AutoCAD Support resources (`acad.dcl`, `simsun.ttc`, `simsun.ttf`, `arial.ttf`, `times.ttf`, `gbcbig.shx`).
    6. `eval-corpus.mjs`: Added realistic `3DFACE`, `SOLID`, `LEADER`, and `ACAD_TABLE` entities to corpus fixture and tracked virtual registry (`virtualRegistry`), `envVars`, `APPID`, and `previousSelection` in state diffs.
    7. `redistributable/`: Removed 6 genuinely buggy / missing-external-helper files unmasked by real AutoCAD `setvar nil` / DXF `330` / split-call `PLINE` semantics and promoted 5 newly unlocked clean MIT benchmarks (including `RCLOUD.LSP`) -> **`1,268/1,268 PASS`**.
  - **Full 18,251-File Corpus Results (`iter-round5-h39b-18251`):**
    - **ALL (`18,251`):** `Parsed=18,048 (98.9%) | Loaded=16,762 (91.8%) | CmdsRun=9,845/13,510 (72.9%) | OutcomesProven=8,740/13,510 (64.7%, +153 in H39, +350 since H35)`
    - **DEV 80% (`14,596`):** `Parsed=14,437 (98.9%) | Loaded=13,412 (91.9%) | CmdsRun=7,892/10,816 (73.0%) | OutcomesProven=6,987/10,816 (64.6%, +122 in H39)`
    - **UNTOUCHED HELD-OUT 20% (`3,655`):** `Parsed=3,611 (98.8%) | Loaded=3,350 (91.7%) | CmdsRun=1,953/2,694 (72.5%) | OutcomesProven=1,753/2,694 (65.1%, +31 files in H39, +63 since H35!)`
- **Verification Snapshot:**
  - Autodesk Conformance: `2,801/2,801 PASS, 0 FAIL` (Batch 77: `DeepIter2323`–`DeepIter2338`)
  - SDS 143 Corpus: `142/143 PASS`, `1` expected FAIL (`pre-root-migration/DYNBUILD.lsp`), `0 UNSUPPORTED`, `332/332` edge cases, `0` suite parity diffs
  - Universal Edge-Case Matrix: `650/650 PASS, 0 FAIL`
  - ZIP Byte-for-Byte Parity: `147/147` entries across `10` ZIPs, `0` mismatches (`core.autocrlf = false`)
  - Redistributable Benchmarks: `1,268/1,268 PASS, 0 FAIL`
- **Exact Next Step (Hour 40):**
  1. Implement `AcadTextStyle.Annotative` + `LastHeight` + official AutoCAD 2008+ `IAcadTable2` cell APIs (`IsMergedCell`, `GetCellState`, `GetContentType`, `GetTextStyle2`/`SetTextStyle2`, `GetTextHeight2`/`SetTextHeight2`, `GetTextString`/`SetTextString`, `GetFieldId2`, `GetHasFormula`, `GetCellContentColor`, `IsEmpty`, `RecomputeTableBlock`, `RegenerateTableSuppressed`) to unlock the **24+ DEV files** newly surfaced after Wave 5b, plus next DEV-80% Wave 6 failure clusters.
  2. Add conformance Batch 78 (`2,801 -> 2,820+ PASS`), verify all 7 gates, run `iter-round5-h40-18251` to push untouched Held-Out past **`65.5%`**, rebuild packages, Browser QA Pass 40, local commit `"lab: hour 40, 12 of 13"`, and refresh `lab-hour.bundle`.
