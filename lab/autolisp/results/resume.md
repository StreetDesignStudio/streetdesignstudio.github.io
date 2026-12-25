# SDS AutoLISP Test Lab — Resume Checkpoint (Hour 49 / Round 5)

- **Branch:** `antigravity/autolisp-test-lab` (merged `origin/main` `a4684544` at `cb1a2d00`; `core.autocrlf = false`; local commits ONLY — never invoke `git push`)
- **Bundle:** `lab-hour.bundle` at repository root (listed in `.git/info/exclude`, generated from `origin/main..antigravity/autolisp-test-lab`)
- **Directive Items 1 & 2 (COMPLETE & VERIFIED):**
  - **Item 1:** 10 newly drawn crypto-random seeds (`939540, 281758, 717601, 299308, 535234, 328212, 899660, 218457, 812017, 570862`) = **`869/1040 (83.6%)`** average, lowest **`EASYWORKFLOW 56/80 (70.0%)`**, **`XRL 75/80 (93.8%)`**, **`XRLA 64/80 (80.0%)`**.
  - **Item 2:** `run-calibration.ps1` & `sds-calibrate.lsp` have `0 SECURELOAD` writes and full `FILEDIA` save/restore (normal exit, error handler, and across `_.OPEN` switches via `orig-filedia.txt`). `PASS (AutoCAD)` remains `NOT RUN`.
- **Directive Item 3 (Hour 49 Waves 15 / 15b Online Corpus Loop — NEW ALL-TIME HIGHS ACROSS EVERY METRIC: `74.0%` ALL RUN, `8,990` ALL PROVEN, `66.3%` HELD-OUT PROVEN [`1,793/2,706` > DEV `66.2%`], `2,960/2,960` CONFORMANCE!):**
  - Mined DEV-80% slices `i % 5 === 0` & `i % 5 === 3` (`5,839` DEV files, `!e.heldOut` strictly; held-out 20% completely untouched) + full 14,596-file DEV static scan of `getpropertyvalue`/`setpropertyvalue`, `acet-*`, `ai_*`, `acad-*`, and engine JS crashes, implementing genuine Autodesk-documented fixes:
    1. `builtins.mjs`:
       - Replaced spread-argument JS stack hazards in `MIN`, `MAX`, `APPEND`, `MAPCAR`, `VL-SOME`, `VL-EVERY`, and `ACET-SS-UNION` with iterative loops (eliminating native JS `RangeError: Maximum call stack size exceeded` on 70,000+ element lists such as `07 Malla de coordenadas.lsp`).
       - Upgraded Express Tools `ACET-ERROR-INIT` / `ACET-ERROR-RESTORE` to save & install an Express Tools `*error*` handler (`setSymbol('*ERROR*', ...)`) that automatically restores saved sysvars, closes the UNDO group, runs optional 3rd-element cleanup expressions, and restores the prior `*error*` on `(exit)` / cancel / runtime error.
       - Added official Autodesk `acadapp.arx` `ACAD-PUSH-DBMOD` & `ACAD-POP-DBMOD` (`DBMOD` stack), remaining shipped Autodesk `ai_utils.lsp` functions (`AI_UNDO_OFF`, `AI_UNDO_ON`, `AI_RTOS`, `AI_ACADAPP`, `AI_ASELECT`, `AI_SELECT`, `AI_TILEDVP`, `AI_TABLE`, `AI_ERRMSG` — unlocking all 4 DEV copies of Autodesk's `CHTEXT.LSP`!), and official Express Tools `ACET-SS-CLEAR-PREV`, `ACET-STR-EQUAL`, `ACET-GEOM-ELLIPSE-TO-PLINE`.
       - Extended `getpropertyvalue` / `setpropertyvalue` to support table records (`BLOCK`, `DIMSTYLE`) and `BlockTableRecord`, `BlockTableRecord/Name`, `BlockTableRecord/Origin`, `Origin`, `IsDynamicBlock`, `Tag` (`ATTRIB`/`ATTDEF`), and `Dimse1`/`Dimse2`.
    2. `activex.mjs`:
       - Completed `IMPLEMENTED_VLA_PROPS` (+273 already-implemented ActiveX properties) & `IMPLEMENTED_VLA_METHODS` (+163 already-implemented ActiveX methods, excluding intentionally unsupported `SendCommand`, `AddBox`, `WidthFactor`, etc.) so calling any implemented property/method on an incompatible ActiveX class consistently raises authentic COM `DISP_E_UNKNOWNNAME` (`LispError`, catchable by `vl-catch-all-apply`).
    3. `commands.mjs`:
       - Fixed JS `TypeError: rawName.startsWith is not a function` crash in `-INSERT`/`INSERT` when numeric block names are passed via `(command "-insert" 1 ...)` (`inserefolhas.lsp`); coerced numeric layout names in `LAYOUT` and made `LAYOUT _Set` on a missing layout print `Layout "..." not found.` cleanly instead of throwing a `setvar` exception (while `(setvar "CTAB" ...)` remains strictly throwing); replaced `Math.min(...db.entities...)` spread hazard in `HATCHTOBACK`.
    4. `dxf.mjs` & `dwg-codec.mjs`:
       - Fixed `importDxf` and `importDwg` to default `DWGTITLED = 1` when loading a named file (unless `titled: false` or default `Drawing1.dwg`), matching AutoCAD opening saved drawings (unlocking `clean-template.lsp` and honestly exposing/retiring non-self-contained `k53c0.lsp` from `redistributable/`).
  - **Full 18,251-File Corpus Results (`iter-round5-h49-18251`, `972.2s`, EXIT 0, ZERO OOM):**
    - **ALL (`18,251`):** `Parsed=18,048 (98.9%) | Loaded=16,821 (92.2%, +1) | CmdsRun=10,047/13,580 (74.0%!! +23) | OutcomesProven=8,990/13,580 (66.2%!! +15 in H49, +600 since H35)`
    - **DEV 80% (`14,596`):** `Parsed=14,437 (98.9%) | Loaded=13,461 (92.2%, +1) | CmdsRun=8,059/10,874 (74.1%!! +18) | OutcomesProven=7,197/10,874 (66.2%, +11 in H49)`
    - **UNTOUCHED HELD-OUT 20% (`3,655`):** `Parsed=3,611 (98.8%) | Loaded=3,360 (91.9%, all-time high) | CmdsRun=1,988/2,706 (73.5%!! +5) | OutcomesProven=1,793/2,706 (66.3%!! +4 in H49, +103 since H35 — EXCEEDS DEV 66.2%!)`
- **Verification Snapshot:**
  - Autodesk Conformance: `2,960/2,960 PASS, 0 FAIL` (Batches 87/87b: `DeepIter2477`–`DeepIter2497`)
  - SDS 143 Corpus: `142/143 PASS`, `1` expected FAIL (`pre-root-migration/DYNBUILD.lsp`), `0 UNSUPPORTED`, `130/130` single commands PASS, `0` suite parity diffs
  - Universal Edge-Case Matrix: `650/650 PASS, 0 FAIL`
  - ZIP Byte-for-Byte Parity: `147/147` entries across `10` ZIPs, `0` mismatches (`core.autocrlf = false`)
  - Calibration Pack Verification: `PASS` (`0 SECURELOAD`, `FILEDIA` save/restore, `13/13` real command runs, `6/6` strict importer rejections)
  - Redistributable Benchmarks: `1,280/1,280 PASS, 0 FAIL` across `304` distinct repos (`0` public-safety violations)
  - Design Automation Local Mock: `4/4 PASS`
- **Exact Next Step (Hour 50 — Wave 16):**
  1. Mine DEV-80% slices `i % 5 === 2` & `i % 5 === 4` (`!e.heldOut` strictly) for remaining command/DXF/DCL/geometry/ActiveX semantic gaps, verify Autodesk docs, and cross **`2,975+`** conformance (Batch 88).
  2. Run `iter-round5-h50-18251` to break **`9,000+` ALL proven outcomes** and **`1,800+/2,706`** untouched held-out, rebuild packages, Browser QA Pass 50, local commit `"lab: hour 50, 12 of 13"`, and refresh `lab-hour.bundle`.
