# SDS AutoLISP Test Lab — Resume State (Hour 5)

## Current Branch & Verified State
- **Branch:** `antigravity/autolisp-test-lab` (local hourly commits; non-interactive push blocked by Git Credential Manager — run `git push origin antigravity/autolisp-test-lab` interactively when ready).
- **Separate LISP Fixes Branch (untouched):** `antigravity/autolisp-lisp-fixes` (`2079fe5`, `lab/autolisp/results/lisp-fixes-ready.json`).
- **Completed Milestones:**
  - **Round 3 Section 1 (LISP Fixes):** Delivered in `lisp-fixes-ready.json` (`2079fe5`).
  - **Round 4 Core (The 13 Driver Files + Real DWG + Calibration Pack + DA Adapter + UI Readiness Board):** Delivered in `lab/autolisp/results/round-4-done.json` (`0 UNSUPPORTED` across all 143 tracked files; `86/104 = 82.7%` mutations on the 13; `9/9` patches verified; `4/4` DA loopback mock PASS; Browser QA Passes 7–9 clean with 0 serious faults).
  - **Round 3 Complete (Mutations, Held-Out Seeds 1/2/3, Edge Pruning, UI, Rebuilt Packages):** Delivered in `lab/autolisp/results/round-3-done.json` and `lab/autolisp/MUTATION-REVIEW.md`:
    - `143` files: `130 PASS`, `13 FAIL` (all 13 are genuine documented LISP bugs), `0 UNSUPPORTED`, `0 NOT_RUN`, `0` suite parity diffs.
    - `312/312` edge cases PASS (`180` exemptions, down from `243`).
    - Seed `20261223`: `609/952 (64.0%)` raw, `609/842 (72.3%)` audited behavior-changing, `0` zero-catch commands, `Weak` reduced from `46 -> 6`.
    - Untouched held-out seeds `1, 2, 3`: `1719/2856 (60.2%)` raw, `0` zero-catch across all 3 held-out seeds.
  - **Autodesk Conformance & Torture Suite:** **`266/266 PASS, 0 FAIL`** (`node lab/autolisp/tests/engine-conformance.mjs`).
  - **Redistributable Permissive Open-Source Benchmarks:** **`13/13 PASS, 0 FAIL`** (`lab/autolisp/corpus/redistributable/` + `CREDITS.md` + `test-redistributable.mjs`, verified email-free MIT/Apache-2.0 files).
  - **Standalone HTML & 4 Shareable Skill Packages:** Rebuilt (`web-bundle.json`, `sds-autolisp-lab-standalone.html`, all 4 ZIPs) and offline-audited with zero paid links, zero external URLs in offline artifacts, and `check-public-safety.mjs` = `0 violations`.

## Round 4 Section 6 — Online Open-Source Corpus Progress (Iterations 1–13)
- **Manifest:** `lab/autolisp/corpus/manifest.json` (`1,346` unique `.lsp` files across 125+ public GitHub repos, GitLab, and JTB World (`63` JTB World files); third-party non-redistributable sources kept strictly in gitignored `lab/autolisp/corpus/.cache/`; `19` malware startup/dropper files excluded; `4` external shell calls safely blocked & recorded; `robots.txt` strictly obeyed on every host).
- **Strict 80/20 Split:** `1,086` dev files (`!heldOut`), `260` untouched held-out files (`heldOut: true`).
- **Iterative Engine Gains (`lab/autolisp/results/corpus-iterations.json`):**
  - **Wave 1 (346 files) Iter 1 -> Iter 3:** Loaded `78.3% -> 82.4%`, CmdsRun `44.7% -> 53.2%`, OutcomesProven `28.9% -> 37.3%`.
  - **Wave 2 (649 files) Iter 4 -> Iter 6:** Loaded `88.3% -> 89.2%`, CmdsRun `55.1% -> 57.9%` (`239/413`), OutcomesProven `42.9% -> 48.2%` (`199/413`).
  - **Waves 3 & 4 + JTB World (1,346 files) Iter 7 -> Iter 13:**
    - **ALL (`1,346`):** Parsed `1338/1346 (99.4%)`, Loaded `1205/1346 (89.5%)`, **CmdsRun `642/965 (66.5%)`**, **OutcomesProven `508/965 (52.6%)`**, **0 raw JS crashes**.
    - **DEV 80% (`1,086`):** Parsed `1080/1086 (99.4%)`, Loaded `978/1086 (90.1%)`, **CmdsRun `518/772 (67.1%)`**, **OutcomesProven `410/772 (53.1%)`**.
    - **UNTOUCHED HELD-OUT 20% (`260`):** Parsed `258/260 (99.2%)`, Loaded `227/260 (87.3%)`, **CmdsRun `124/193 (64.2%)`**, **OutcomesProven `98/193 (50.8%)`**.
- **Key Autodesk Reference Engine Additions in Hour 5 (Iterations 7–13):**
  - `vla-GetBoundingBox` returning `SAFEARRAY` outputs; `vlax-safearray-type` returning `NIL` on non-safearrays; safe `NIL` returns from `vlax-curve-*` on non-curve entities.
  - `AcadSelectionSet` (`ActiveSelectionSet`, `PickfirstSelectionSet`, `Item`/`Clear`/`Delete`/`Erase`/`Highlight`/`AddItems`/`RemoveItems`/`Select`/`SelectOnScreen`/`vlax-for`), `AcadPlot` (`PlotToFile`/`PlotToDevice`/`SetLayoutsToPlot`), standard root dictionaries (`ACAD_TABLESTYLE`, `ACAD_MLINESTYLE`, `ACAD_PLOTSETTINGS`, `ACAD_PLOTSTYLENAME`, `ACAD_SCALELIST`) with fixed system handles `'20'..'24'`, `Dictionaries`/`Dictionary`/`XRecord`/`TextStyles`/`Linetypes`, symbol-table `HasExtensionDictionary`/`GetExtensionDictionary` (layer filters), `AcadTable` & `AcDbTableStyle`, `AcDbHatch` loops & `Evaluate`, `AcDbMLeader` & `AcDbMLeaderStyle`, `Add3DPoly`/`AddAttribute`/`AddLeader`/`AddDim*`/`Add3DFace`, `AcDbBlockReference.Name` setter & `*EffectiveScaleFactor`, `AcDbDimension` & `TextStyle.GetFont`, `ActiveLayer`/`ActiveTextStyle`/`ActiveLinetype`/`ActiveViewport`/`ActiveLayout`, `Preferences.Profiles`, `Application.Zoom*`, sandboxed `htmlfile` clipboard COM.
  - Native commands: `BHATCH`/`-BHATCH`, `BPOLY`/`-BPOLY`, `-GROUP`/`GROUP`, `SPLINEDIT`, `-PLOT`/`PLOT`, `SCRIPT`, `CONVERTPSTYLES`, `VISUALSTYLES`, `HATCHGENERATEBOUNDARY`, `DIM1`, `ARX`, stateful `CMDACTIVE` `3DPOLY`/`PLINE`/`LINE`, `(entsel)` pair support in `collectEntityIdsFromArgs`.
  - DCL: standard `base.dcl` clusters (`ok_cancel_help`, `errtile`, etc.), bidirectional radio cluster sync, `new_dialog` defaultAction.
  - Express Tools & VL: `INITDIA`, `VLAX-PRODUCT-KEY`, `ACET-ERROR-INIT`/`RESTORE`, `ACET-UCS-GET`/`SET`, `ACET-SS-REDRAW`, `ACET-STR-FIND`.

## Exact Next Step
1. **Iterations 14–16 Deep Robustness & Semantic Hardening (DEV 80% ONLY):** Mine the remaining `CMD_ERROR` (95), `LOAD_LISP_ERROR` (45), `CMD_STEP_LIMIT` (31), and `PARSE_ERROR` (6) across the 1,086 DEV-80% files (`!heldOut` ONLY) to uncover and fix real AutoLISP reader, evaluator, database, curve, ActiveX, DCL, or command edge-case bugs. Add Autodesk Reference conformance cases for every fix and verify zero regressions.
2. **Additional Public Polite Sources + Wave 5 GitHub Expansion (~02:00-05:00 reset):** Check additional `robots.txt`-allowed public AutoLISP pages, and once GitHub core quota resets, run `node --dns-result-order=ipv4first lab/autolisp/corpus/scrape-corpus.mjs --wave=5 --skip-gitlab --skip-codeberg --skip-web --max=2200` (consuming ~97 cached unscanned repos + Wave 5 queries to scale toward **1,800–2,000+ unique `.lsp` files**).
3. **Hourly Checkpoint (Hour 6 around 02:10-05:00):** Rebuild `web-bundle.json`, `sds-autolisp-lab-standalone.html`, and 4 skill ZIPs, verify `check-public-safety.mjs` (`0 violations`), update `hourly-status.json` & `resume.md`, commit `"lab: hour 6, 13 of 13"`, and attempt non-interactive push.
