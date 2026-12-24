# SDS AutoLISP Test Lab — Resume State (Hour 10)

## Current Branch & Verified State
- **Branch:** `antigravity/autolisp-test-lab` (local hourly commits; non-interactive push blocked by Git Credential Manager — run `git push origin antigravity/autolisp-test-lab` interactively when ready).
- **Separate LISP Fixes Branch (untouched):** `antigravity/autolisp-lisp-fixes` (`2079fe5`, `lab/autolisp/results/lisp-fixes-ready.json`).
- **Completed Milestones:**
  - **Round 3 Section 1 (LISP Fixes):** Delivered in `lisp-fixes-ready.json` (`2079fe5`).
  - **Round 4 Core (The 13 Driver Files + Real DWG + Calibration Pack + DA Adapter + UI Readiness Board):** Delivered in `lab/autolisp/results/round-4-done.json` (`0 UNSUPPORTED` across all 143 tracked files; `86/104 = 82.7%` mutations on the 13; `9/9` patches verified; `4/4` DA loopback mock PASS; AC1015 binary DWG verified via both `acad-ts` and `LibreDWG`; Browser QA Passes 7–12 clean with 0 serious faults).
  - **Round 3 Complete (80%+ Behavior-Changing Mutation Target Achieved):**
    - `143` tracked SDS files: `130 PASS`, `13 FAIL` (all 13 genuine documented LISP defects covering 9 bugs), `0 UNSUPPORTED`, `0 NOT_RUN`, `0` full suite parity diffs.
    - `312/312` spec edge cases PASS + **`615/615 PASS, 0 FAIL`** universal edge-case matrix (`123` commands × `5` checks).
    - **Tuning Seed `20261223`:** **`682/952 (71.6% raw)`**, **`682/850 (80.2% audited behavior-changing)`**, `Strong=38`, `Partial=84`, **`Weak=1` (`CWORLD`, `2/2 = 100%` behavior-changing)**, `0` zero-catch.
    - **Untouched Held-Out Seeds `1, 2, 3`:** **`1885/2856 (66.0% raw)`** (`624`, `633`, `628`), `0` zero-catch across all 3 seeds.
  - **Official Autodesk AutoLISP/VLISP Standard Library Coverage:** **`406/407 (99.8%)`** implemented (**100.0%** of all non-binary, non-VBA, non-hardware functions).
  - **Autodesk Conformance & Torture Suite:** **`371/371 PASS, 0 FAIL`** (`node lab/autolisp/tests/engine-conformance.mjs`, `+19` new cases in Hour 10).
  - **Redistributable Permissive Open-Source Benchmarks:** **`100/100 PASS, 0 FAIL`** (`lab/autolisp/corpus/redistributable/` across **86 distinct** MIT / Apache-2.0 / Unlicense GitHub repos + `CREDITS.md` + `test-redistributable.mjs`, `+20` benchmarks in Hour 10, verified email-free).
  - **Browser Worker Parity & QA Pass 11–12:** Fixed `ui/worker.mjs` `RUN_GUIDED_SPEC` `extraScenarios` setup/fixture isolation (`TEXTFLIP`) and `RUN_DRIVER_ROW` (`EASYWORKFLOW`) fixture isolation -> **`130/130` guided commands + `13/13` driver rows = `0 mismatches`**. Upgraded `packages/sds-autolisp-lab-standalone.html` with the 13-driver Readiness Board, live Dynamic Block grips/visibility bar, plain CAD-user copy, and Drafting Desk docked prompt routing. Verified clean in Browser QA Pass 12 across `index.html` and `sds-autolisp-lab-standalone.html` (`1440×900` & `390×844`, light & dark, `0` console/network errors, `0 px` overflow, `48 px` single-row mobile header).
  - **Standalone HTML & 4 Shareable Skill Packages:** Rebuilt (`web-bundle.json` 1856 KB, `sds-autolisp-lab-standalone.html` 4575 KB, all 4 connected/offline Antigravity & Claude ZIPs at 1436–1437 KB) with offline audits passing (`(+ 40 2) => 42`, `BQSELA => PASS`) and `check-public-safety.mjs` = **`0 violations`**.

## Round 4 Section 6 — Online Open-Source Corpus Progress (Iterations 1–47, Waves 1–25 + 10 Hosts, 5,000+ Milestone!)
- **Manifest:** `lab/autolisp/corpus/manifest.json` (**`5,028`** unique `.lsp` files from `6,192` attempted candidates — `+618` in Hour 10 — across **10 independent public hosts**: `github.com: 4,636`, `autocadtips1.com: 134`, `www.afralisp.net: 113`, `jtbworld.com: 63`, `gitlab.com: 24`, `www.cad-notes.com: 17`, `blog.jtbworld.com: 17`, `allaboutcad.com: 10`, `rkmcswain.blogspot.com: 10`, `rosettacode.org: 4`; **`1,205`** discovered GitHub repos with `~240` high-signal unscanned repos still queued in gitignored `.cache/gh-discovered-repos.json` for Waves 26+; `69` malware startup/dropper files excluded; `30` external shell calls safely blocked & recorded; `robots.txt` strictly obeyed on every host).
- **Strict 80/20 Split:** `4,005` dev files (`!heldOut`), **`1,023`** untouched held-out files (`heldOut: true`).
- **Iterative Engine Gains (`lab/autolisp/results/corpus-iterations.json`):**
  - **Wave 1 (346 files) Iter 1 -> Iter 3:** Loaded `78.3% -> 82.4%`, CmdsRun `44.7% -> 53.2%`, OutcomesProven `28.9% -> 37.3%`.
  - **Wave 2 (649 files) Iter 4 -> Iter 6:** Loaded `88.3% -> 89.2%`, CmdsRun `55.1% -> 57.9%`, OutcomesProven `42.9% -> 48.2%`.
  - **Waves 3–4 (1,346 files) Iter 7 -> Iter 13:** Loaded `89.5%`, CmdsRun `66.5%`, OutcomesProven `52.6%`, Held-Out `64.2%` / `50.8%`.
  - **Waves 5A–6B (2,143 files) Iter 14 -> Iter 18:** Loaded `90.7%`, CmdsRun `72.4%`, OutcomesProven `59.3%`, Held-Out `72.1%` / `58.1%`.
  - **AfraLISP + Wave 7 (2,585 files) Iter 19 -> Iter 26:** Loaded `91.7%`, CmdsRun `74.7%`, OutcomesProven `62.0%`, Held-Out `74.7%` / `61.6%`.
  - **6 Hosts + Waves 8–11 (3,448 files) Iter 27 -> Iter 33:** Loaded `93.0%`, CmdsRun `73.3%`, OutcomesProven `61.4%`, Held-Out `73.5%` / `62.7%`.
  - **10 Hosts + Waves 12–18D (4,410 files) Iter 34 -> Iter 42:** Loaded `93.5%`, CmdsRun `73.4%`, OutcomesProven `63.4%`, Held-Out `73.6%` / `64.1%`.
  - **10 Hosts + Waves 19–25 (5,028 files) Iter 43 -> Iter 47:**
    - **ALL (`5,028`):** Parsed `4974/5028 (98.9%)`, **Loaded `4710/5028 (93.7%)`**, **CmdsRun `2936/3971 (73.9%)`**, **OutcomesProven `2547/3971 (64.1%)`**, **0 raw JS crashes**.
    - **DEV 80% (`4,005`):** Parsed `3966/4005 (99.0%)`, **Loaded `3765/4005 (94.0%)`**, **CmdsRun `2351/3176 (74.0%)`**, **OutcomesProven `2036/3176 (64.1%)`**.
    - **UNTOUCHED HELD-OUT 20% (`1,023`):** Parsed `1008/1023 (98.5%)`, **Loaded `945/1023 (92.4%)`**, **CmdsRun `585/795 (73.6%)`**, **OutcomesProven `511/795 (64.3%)`** (outperforming DEV 80% by `+0.2%` — zero overfitting).
- **Key Autodesk Reference Engine Additions in Hour 10 (Iterations 43–47):**
  - **Multi-call `(command ...)` continuation with pre-resolved `PAUSE` (`commands.mjs`):** Supports split-call `(command "._layer")`, `(command "._xline" "_v")`, `(command "._offset" dist)`, `(command "._spline")`, and `(command "_select")` + `(while (> (getvar "CMDACTIVE") 0) (command pause))` loops; real `_WP`/`_CP`/`_W`/`_C`/`_F` geometric selection inside `SELECT`; full `XLINE` (`_H`, `_V`, `_A`, `_B`, multi-point); `-STYL`, `CUTBASE`, `QTEXT`, `VPOINT`, `LAYWALK`, `OPEN` (sandboxed VFS), `ARRAYRECT`, `ARRAYPOLAR`, `-SETBYLAYER`, `OBJECTSCALE`/`-OBJECTSCALE`, `TOLERANCE`, `-HYPERLINK`, `JUSTIFYTEXT`.
  - **2D Safearrays & Non-Zero Lower Bounds (`activex.mjs`):** Nested row-list semantics in `vlax-safearray-fill` / `vlax-safearray->list` (including `vlax-tmatrix` 4×4 round-trip) and arbitrary lower bounds (`'(1 . 3)`).
  - **Full DXF ASCII `deg <-> rad` Angle Fidelity (`dxf.mjs`):** Exact degree/radian conversion for groups `50` (`DIMENSION`/`POINT`), `51` (`TEXT`/`ATTDEF`/`ATTRIB`/`VIEWPORT`), `52` (`HATCH`/`DIMENSION`), `53` (`DIMENSION`).
  - **ActiveX / Reactors (`activex.mjs`, `reactors.mjs`, `database.mjs`, `builtins.mjs`):** `vlr-set-notification`/`vlr-notification`, full `AcadHyperlinks`/`AcadHyperlink` collection (`Add`/`Item`/`Delete`/`URL`/`URLDescription`/`URLNamedLocation`/`vlax-for`), `ent.isDict` ActiveX dictionary redirect, `AcadTable.HitTest`, `Application.Path`/`FullName`/`Caption`, `Document.Active`, `ActiveViewport.Split`, `MLeaderStyle`/`MLeader` (`TextAlignmentType`, `TextAttachmentDirection`, `TextTopAttachmentType`, `TextBottomAttachmentType`, `TextStyle`, `TextWidth`, `Doglegged`), `TextStyle.TextGenerationFlag`/`ObliqueAngle`, `RasterImage.ImageVisibility`, `AcadEntity.VerticalAlignment`, `TableStyle.BitFlags`, `Spline.ControlPoints`, `*U1` anonymous dynamic block table hydration, authentic COM `unknown name` errors on invalid properties, plus 27 additional AutoCAD sysvars (`EPDFSHX`, `PDFSHX`, `DIMTFAC`, `DIMTP`, `DIMTM`, `ANNOALLVISIBLE`, `PERSPECTIVE`, `GRIPBLOCK`, `VERNUM`, etc.).

## Exact Next Step
1. **Promote 10–20 More Permissive MIT/Apache-2.0/Unlicense Benchmarks from Wave 25 (`100 -> 120`):**
   - Inspect freshly harvested MIT/Apache-2.0/Unlicense Wave 25 repos (`jordanrobot/AutocadUtilities`, `qiuaglong/autocad-quadrilateral-tools`, `xiao000xue/TiltViewport`, `GoatInAHat/SmartGears`, `elipskiy/OSAP`, `tanersb/AutoCAD-Alignment-Tools-LISP-Scripts`, `andrebmuller/survey-info` — email-free, DEV-only!), add exact assertions to `test-redistributable.mjs` and attribution to `CREDITS.md`.
2. **Wave 26 GitHub Corpus Harvest (~06:33-05:00 / `11:33Z` GitHub Core reset):**
   - Run `node --dns-result-order=ipv4first lab/autolisp/corpus/scrape-corpus.mjs --wave=26 --skip-search --skip-gitlab --skip-codeberg --skip-web --max=6500` to drain ~50 more of the ~240 remaining queued high-signal GitHub repos toward **5,400–5,500+ unique `.lsp` files**.
3. **Iterations 48+ (DEV 80% ONLY — never inspect `heldOut: true`):**
   - Mine DEV-80% gaps on newly harvested files, upgrade Autodesk engine conformance (`380+`), verify DEV 80% + untouched HELD-OUT 20% gains, rebuild packages, verify `check-public-safety.mjs` (`0 violations`), and make Hour 11 commit.
