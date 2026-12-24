# SDS AutoLISP Test Lab — Resume State (Hour 7)

## Current Branch & Verified State
- **Branch:** `antigravity/autolisp-test-lab` (local hourly commits; non-interactive push blocked by Git Credential Manager — run `git push origin antigravity/autolisp-test-lab` interactively when ready).
- **Separate LISP Fixes Branch (untouched):** `antigravity/autolisp-lisp-fixes` (`2079fe5`, `lab/autolisp/results/lisp-fixes-ready.json`).
- **Completed Milestones:**
  - **Round 3 Section 1 (LISP Fixes):** Delivered in `lisp-fixes-ready.json` (`2079fe5`).
  - **Round 4 Core (The 13 Driver Files + Real DWG + Calibration Pack + DA Adapter + UI Readiness Board):** Delivered in `lab/autolisp/results/round-4-done.json` (`0 UNSUPPORTED` across all 143 tracked files; `86/104 = 82.7%` mutations on the 13; `9/9` patches verified; `4/4` DA loopback mock PASS; AC1015 binary DWG verified via both `acad-ts` and `LibreDWG`; Browser QA Passes 7–10 clean with 0 serious faults).
  - **Round 3 Complete (80%+ Behavior-Changing Mutation Target Achieved!):**
    - `143` tracked SDS files: `130 PASS`, `13 FAIL` (all 13 genuine documented LISP defects), `0 UNSUPPORTED`, `0 NOT_RUN`, `0` full suite parity diffs.
    - `312/312` spec edge cases PASS + **`615/615 PASS, 0 FAIL`** universal edge-case matrix (`123` commands × `5` checks).
    - **Tuning Seed `20261223`:** **`682/952 (71.6% raw)`**, **`682/850 (80.2% audited behavior-changing)`**, `Strong=38`, `Partial=84`, **`Weak=1` (`CWORLD`, `2/2 = 100%` behavior-changing)**, `0` zero-catch (zero mutants excluded from raw denominator).
    - **Untouched Held-Out Seeds `1, 2, 3`:** **`1885/2856 (66.0% raw)`** (`624`, `633`, `628` — up from `1834 / 64.2%` in Hour 6!), `0` zero-catch across all 3 seeds.
  - **Official Autodesk AutoLISP/VLISP Standard Library Coverage:** **`397/407 (97.5%)`** implemented (**100.0%** of all non-binary, non-VBA, non-hardware functions).
  - **Autodesk Conformance & Torture Suite:** **`309/309 PASS, 0 FAIL`** (`node lab/autolisp/tests/engine-conformance.mjs`, `+23` new reference cases in Hour 7).
  - **Redistributable Permissive Open-Source Benchmarks:** **`40/40 PASS, 0 FAIL`** (`lab/autolisp/corpus/redistributable/` across 35 distinct MIT / Apache-2.0 / Unlicense GitHub repos + `CREDITS.md` + `test-redistributable.mjs`, verified email-free).
  - **Browser QA Pass 10 & UI Polish:** Verified `0` console errors, `0` 404s, `0 px` overflow at `1440×900` and `390×844`, single-row 48px mobile header, live `BQSELA`, live `LINE`, live `DYNBLK-ARROW-LT` visibility toggle, symmetric 5×2 desktop KPI grid on Test Wall (`wall.html`).
  - **Standalone HTML & 4 Shareable Skill Packages:** Rebuilt (`web-bundle.json` 1856 KB, `sds-autolisp-lab-standalone.html` 4463 KB, all 4 connected/offline Antigravity & Claude ZIPs at 1398 KB) with offline audits passing (`(+ 40 2) => 42`, `BQSELA => PASS`) and `check-public-safety.mjs` = **`0 violations`**.

## Round 4 Section 6 — Online Open-Source Corpus Progress (Iterations 1–26, Waves 1–7 + AfraLISP)
- **Manifest:** `lab/autolisp/corpus/manifest.json` (`2,585` unique `.lsp` files from `3,279` raw candidates across 4 independent public hosts: `github.com: 2,385`, `www.afralisp.net: 113`, `jtbworld.com: 63`, `gitlab.com: 24`; `~145` high-signal unscanned GitHub repos still cached in gitignored `.cache/gh-discovered-repos.json` for Waves 8–9; `42` malware startup/dropper files excluded; `5` external shell calls safely blocked & recorded; `robots.txt` strictly obeyed on every host).
- **Strict 80/20 Split:** `2,078` dev files (`!heldOut`), `507` untouched held-out files (`heldOut: true`).
- **Iterative Engine Gains (`lab/autolisp/results/corpus-iterations.json`):**
  - **Wave 1 (346 files) Iter 1 -> Iter 3:** Loaded `78.3% -> 82.4%`, CmdsRun `44.7% -> 53.2%`, OutcomesProven `28.9% -> 37.3%`.
  - **Wave 2 (649 files) Iter 4 -> Iter 6:** Loaded `88.3% -> 89.2%`, CmdsRun `55.1% -> 57.9%`, OutcomesProven `42.9% -> 48.2%`.
  - **Waves 3–4 (1,346 files) Iter 7 -> Iter 13:** Loaded `89.5%`, CmdsRun `66.5%`, OutcomesProven `52.6%`, Held-Out `64.2%` / `50.8%`.
  - **Waves 5A–6B (2,143 files) Iter 14 -> Iter 18:** Loaded `90.7%`, CmdsRun `72.4%`, OutcomesProven `59.3%`, Held-Out `72.1%` / `58.1%`.
  - **AfraLISP + Wave 7 (2,585 files) Iter 19 -> Iter 26:**
    - **ALL (`2,585`):** Parsed `2558/2585 (99.0%)`, **Loaded `2371/2585 (91.7%)`**, **CmdsRun `1432/1918 (74.7%)`**, **OutcomesProven `1189/1918 (62.0%)`**, **0 raw JS crashes**.
    - **DEV 80% (`2,078`):** Parsed `2060/2078 (99.1%)`, **Loaded `1914/2078 (92.1%)`**, **CmdsRun `1154/1546 (74.6%)`**, **OutcomesProven `960/1546 (62.1%)`**.
    - **UNTOUCHED HELD-OUT 20% (`507`):** Parsed `498/507 (98.2%)`, **Loaded `457/507 (90.1%)`**, **CmdsRun `278/372 (74.7%)`**, **OutcomesProven `229/372 (61.6%)`**.
- **Key Autodesk Reference Engine Additions in Hour 7 (Iterations 19–26):**
  - Core semantics: `defun` duplicate parameter/local first-occurrence rule per Autodesk Reference; official `vl-registry-descendents` (`-ents`) spelling; rotated-UCS `ZOOM _Window` `VIEWSIZE`; `Preferences.OpenSave` camelCase lookup fix; multi-call streaming `VPLAYER` sessions & `(command nil)` cancel semantics.
  - ActiveX / Object Properties: `AcDbViewport` (`Width`/`Height`/`CustomScale`/`StandardScale`/`TwistAngle`/`Target`/`Direction`/`ViewportOn`/`Clipped`/`Display`), `Document.MSpace`/`DimStyles`/`ActiveDimStyle`/`ActiveUCS`/`SummaryInfo`/`PlotConfigurations`/`HWND`/`UndoRecording`/`GetExtensionDictionary`, `Block.Explodable`, `Layout.TabOrder` put & `SetWindowToPlot`/`GetWindowToPlot`/`PlotOrigin`, `MenuGroup.Toolbars`, `vla-Offset` (ELLIPSE/POLYLINE/XLINE/RAY/SPLINE), `vla-GetConstantAttributes`, `acAttributeMode*` enums, `ObjectID32`/`OwnerID32`, `AcadDimension` fixed extension-line properties, MTEXT `BackgroundFill`/`BackgroundScaleFactor`/`BackgroundFillColor`/`UseBackgroundColor` via `getpropertyvalue`/`setpropertyvalue`, and `Preferences.Drafting`.
  - Native Commands & Sysvars: full Layer II suite (`LAYISO`/`LAYUNISO`/`LAYOFF`/`LAYON`/`LAYFRZ`/`LAYTHW`/`LAYLCK`/`LAYULK`/`LAYMCUR`/`LAYMRG`), `REVERSE`, `ATTSYNC`, `TCASE`, `TORIENT`, `BREAKATPOINT`, `BCOUNT`, `DIMCONTINUE`, `DIMBASELINE`, `DIMBREAK`, `DIMDISASSOCIATE`, `-DIMSTYLE`, `REGION`, `CONVERTPOLY`, `OOPS` (restoring `ERASE` & `-BLOCK`), `LIST`, `DXFOUT`, `UCSICON`, `REDO`, `-VPORTS`, `QLEADER`, `DDATTE`, `LWEIGHT`, `COPYCLIP`, `SELECTSIMILAR`, `AIOBJECTSCALEADD`, `PAGESETUP`, `ACET-AUTOLOAD2`, plus 95+ standard AutoCAD system variables (incl. dynamic `WORLDUCS`, `MILLISECS`, `CPUTICKS`, `BLIPMODE`, `USERR/I/S`, `DIM*`, `HP*`).

## Exact Next Step
1. **Wave 8 GitHub Corpus Harvest (~03:42-05:00 / `08:42:26Z` reset):**
   - Run `node --dns-result-order=ipv4first lab/autolisp/corpus/scrape-corpus.mjs --wave=8 --skip-search --skip-gitlab --skip-codeberg --skip-web --max=3500` to harvest ~50 more cached high-signal repos from `.cache/gh-discovered-repos.json` toward **2,900–3,000+ unique `.lsp` files**.
2. **Iterations 27–30 (DEV 80% ONLY — never inspect `heldOut: true`):**
   - Run baseline eval & DEV-80% gap mining on the 2,900+ corpus, implement top genuine Autodesk AutoLISP/ActiveX/command gaps, add conformance tests (`315+` cases), promote more clean MIT/Apache-2.0/Unlicense benchmarks (`40 -> 50`), and measure DEV 80% + untouched HELD-OUT 20% gains.
3. **Hour 8 Checkpoint (~04:00-05:00):** Rebuild standalone HTML & 4 skill packages, verify `check-public-safety.mjs` (`0 violations`), update `hourly-status.json` & `resume.md`, commit `"lab: hour 8, 13 of 13"`, attempt push.
