# SDS AutoLISP Test Lab — Resume State (Hour 14)

## Current Branch & Verified State
- **Branch:** `antigravity/autolisp-test-lab` (local hourly commits; non-interactive push blocked by Git Credential Manager — run `git push origin antigravity/autolisp-test-lab` interactively when ready).
- **Separate LISP Fixes Branch (untouched):** `antigravity/autolisp-lisp-fixes` (`2079fe5`, `lab/autolisp/results/lisp-fixes-ready.json`).
- **Completed Milestones:**
  - **Round 3 Section 1 (LISP Fixes):** Delivered in `lisp-fixes-ready.json` (`2079fe5`).
  - **Round 4 Core (The 13 Driver Files + Real DWG + Calibration Pack + DA Adapter + UI Readiness Board):** Delivered in `lab/autolisp/results/round-4-done.json` (`0 UNSUPPORTED` across all 143 tracked files; `86/104 = 82.7%` mutations on the 13; `9/9` patches verified; `4/4` DA loopback mock PASS; AC1015 binary DWG verified via both `acad-ts` and `LibreDWG`; **all 405 real binary `.dwg` files in the repository audited with 405/405 import OK & 405/405 AC1015 round-trip OK, including 124 dynamic DWG files / 201 dynamic blocks / 2,231 visibility states / 367 grips / 0 empty evaluations**; Browser QA Passes 7–14 clean with `0` serious or minor faults).
  - **Round 3 Complete (80%+ Behavior-Changing Mutation Target Achieved):**
    - `143` tracked SDS files: `130 PASS`, `13 FAIL` (all 13 genuine documented LISP defects covering 9 bugs), `0 UNSUPPORTED`, `0 NOT_RUN`, `0` full suite parity diffs.
    - `312/312` spec edge cases PASS + **`615/615 PASS, 0 FAIL`** universal edge-case matrix (`123` commands × `5` checks).
    - **Tuning Seed `20261223`:** **`682/952 (71.6% raw)`**, **`682/850 (80.2% audited behavior-changing)`**, `Strong=38`, `Partial=84`, **`Weak=1` (`CWORLD`, `2/2 = 100%` behavior-changing)**, `0` zero-catch.
    - **Untouched Held-Out Seeds `1, 2, 3`:** **`1885/2856 (66.0% raw)`** (`624`, `633`, `628`), `0` zero-catch across all 3 seeds.
  - **Official Autodesk AutoLISP/VLISP Standard Library Coverage:** **`406/407 (99.8%)`** implemented (**100.0%** of all non-binary, non-VBA, non-hardware functions), plus **0 duplicate switch cases** across `activex.mjs`/`commands.mjs`/`builtins.mjs` and **0 duplicate `def()`** across `445+` built-ins.
  - **Autodesk Conformance & Torture Suite:** **`528/528 PASS, 0 FAIL`** (`node lab/autolisp/tests/engine-conformance.mjs`, **`+60` new deep cases in Hour 14**).
  - **Redistributable Permissive Open-Source Benchmarks:** **`350/350 PASS, 0 FAIL`** (`lab/autolisp/corpus/redistributable/` across **209 distinct** MIT / Apache-2.0 / BSD / Unlicense / CC0-1.0 / 0BSD GitHub repos + `CREDITS.md` + `test-redistributable.mjs`, **`+100` benchmarks & `+31` distinct repos in Hour 14**, verified email-free).
  - **Browser Worker Parity & Live QA Pass 14:** Verified **`130/130` guided commands + `13/13` driver rows = `0 mismatches`**, plus live browser QA Pass 14 (`0` console errors, `0 px` overflow at `1440×900` and `390×844`, fixed standalone tab-switch canvas state).
  - **Standalone HTML & 4 Shareable Skill Packages:** Rebuilt (`web-bundle.json` 1856 KB, `sds-autolisp-lab-standalone.html` 4695 KB, all 4 connected/offline Antigravity & Claude ZIPs at 1489–1490 KB) with offline audits passing (`(+ 40 2) => 42`, `BQSELA => PASS`) and `check-public-safety.mjs` = **`0 violations`**.

## Round 4 Section 6 — Online Open-Source Corpus Progress (Iterations 1–86, Waves 1–70 + 14 Hosts)
- **Manifest:** `lab/autolisp/corpus/manifest.json` (**`7,219`** unique `.lsp` files from `8,964` attempted candidates — **`+1,142` in Hour 14, smashing the 7,000+ milestone!** — across **14 independent robots-allowed public hosts**: `github.com: 6,776`, `autocadtips1.com: 134`, `www.afralisp.net: 113`, `jtbworld.com: 63`, `gilecad.azurewebsites.net: 27`, `gitlab.com: 24`, `www.cad-notes.com: 17`, `blog.jtbworld.com: 17`, `blog.draftsperson.net: 16`, `allaboutcad.com: 10`, `rkmcswain.blogspot.com: 10`, `www.jefferypsanders.com: 7`, `rosettacode.org: 4`, `cad-lisp.blogspot.com: 1`; **`2,245`** discovered GitHub repos with `~324` high-signal unscanned repos queued in gitignored `.cache/gh-discovered-repos.json` for Waves 71+; `100` malware startup/dropper files excluded; `39` external shell calls safely blocked & recorded; `robots.txt` strictly obeyed on every host).
- **Strict 80/20 Split:** `5,735` dev files (`!heldOut`), **`1,484`** untouched held-out files (`heldOut: true`).
- **Iterative Engine Gains (`lab/autolisp/results/corpus-iterations.json`):**
  - **Wave 1 (346 files) Iter 1 -> Iter 3:** Loaded `78.3% -> 82.4%`, CmdsRun `44.7% -> 53.2%`, OutcomesProven `28.9% -> 37.3%`.
  - **Wave 2 (649 files) Iter 4 -> Iter 6:** Loaded `88.3% -> 89.2%`, CmdsRun `55.1% -> 57.9%`, OutcomesProven `42.9% -> 48.2%`.
  - **Waves 3–4 (1,346 files) Iter 7 -> Iter 13:** Loaded `89.5%`, CmdsRun `66.5%`, OutcomesProven `52.6%`, Held-Out `64.2%` / `50.8%`.
  - **Waves 5A–6B (2,143 files) Iter 14 -> Iter 18:** Loaded `90.7%`, CmdsRun `72.4%`, OutcomesProven `59.3%`, Held-Out `72.1%` / `58.1%`.
  - **AfraLISP + Wave 7 (2,585 files) Iter 19 -> Iter 26:** Loaded `91.7%`, CmdsRun `74.7%`, OutcomesProven `62.0%`, Held-Out `74.7%` / `61.6%`.
  - **6 Hosts + Waves 8–11 (3,448 files) Iter 27 -> Iter 33:** Loaded `93.0%`, CmdsRun `73.3%`, OutcomesProven `61.4%`, Held-Out `73.5%` / `62.7%`.
  - **10 Hosts + Waves 12–18D (4,410 files) Iter 34 -> Iter 42:** Loaded `93.5%`, CmdsRun `73.4%`, OutcomesProven `63.4%`, Held-Out `73.6%` / `64.1%`.
  - **10 Hosts + Waves 19–25 (5,028 files) Iter 43 -> Iter 47:** Loaded `93.7%`, CmdsRun `73.9%`, OutcomesProven `64.1%`, Held-Out `73.6%` / `64.3%`.
  - **11 Hosts + Waves 26–30 (5,435 files) Iter 48 -> Iter 53:** Loaded `93.2%`, CmdsRun `73.9%`, OutcomesProven `64.0%`, Held-Out `73.7%` / `64.2%`.
  - **11 Hosts + Waves 31–35 (5,782 files) Iter 54 -> Iter 64:** Loaded `93.1%`, CmdsRun `73.7%`, OutcomesProven `63.7%`, Held-Out `73.3%` / `63.7%`.
  - **13 Hosts + Waves 36–43 (6,077 files) Iter 65 -> Iter 74:** Loaded `93.0%`, CmdsRun `73.9%`, OutcomesProven `63.9%`, Held-Out `73.7%` / `64.0%`.
  - **14 Hosts + Waves 44–70 (7,219 files) Iter 75 -> Iter 86:**
    - **ALL (`7,219`):** Parsed `7143/7219 (98.9%)`, **Loaded `6747/7219 (93.5%)`**, **CmdsRun `4171/5656 (73.7%)`**, **OutcomesProven `3628/5656 (64.1%)`** (**over 3,620 proven open-source outcomes!**), **0 raw JS crashes**.
    - **DEV 80% (`5,735`):** Parsed `5677/5735 (99.0%)`, **Loaded `5366/5735 (93.6%)`**, **CmdsRun `3313/4497 (73.7%)`**, **OutcomesProven `2877/4497 (64.0%)`**.
    - **UNTOUCHED HELD-OUT 20% (`1,484`):** Parsed `1466/1484 (98.8%)`, **Loaded `1381/1484 (93.1%)`**, **CmdsRun `858/1159 (74.0%)`**, **OutcomesProven `751/1159 (64.8%)`** (**held-out beats dev by `+0.8%` OutcomesProven — zero overfitting across `1,484` unseen files!**).
- **Key Autodesk Engine & Fidelity Fixes in Hour 14 (Iterations 75–86):**
  - **MTEXT/XRecord/MInsert/Tapered Widths (`activex.mjs`, `builtins.mjs`):** `MTEXT` >250-char multi-chunk DXF `3`+`1`, bidirectional `AcDbXRecord` sync, `vla-AddMInsertBlock`, per-vertex tapered `vla-SetWidth` (`[40, sw]`/`[41, ew]` verified through AC1015 DWG round-trip), and `vla-Explode` ObjectDBX `docRef`.
  - **Geometry & Curve Math (`geometry.mjs`, `activex.mjs`, `database.mjs`):** `curveClosestPointToProjection` 3D orthographic projection, true Shoelace `curveAreaCentroid` for `vla-AddRegion`, `AcDbEllipse` `StartAngle`/`EndAngle` + partial-arc `curveArea` (`0.5*a*b*(theta - sin(theta))`) + `vlax-curve-isClosed`/`isPeriodic`, `AcDbRay`/`AcDbXline` `vlax-curve-*` & `DirectionVector`/`SecondPoint`, `AcDbLeader.Type`, and `MIRRTEXT` in `mirrorEntity`.
  - **Commands, DCL, VFS, & Real-World Runtime (`commands.mjs`, `builtins.mjs`, `dcl.mjs`, `vfs.mjs`, `ASSUMPTIONS.md`):** Native `NEW`/`QNEW`, safe zero-`eval` `CAL` command & `(cal expr)` function, full AutoCAD `MATCHPROP` (basic + special properties w/ locked-layer guard), `DCL` static `list` attribute, `grvecs` 4×4 `trans` matrix + negative-color highlight + color-0 erase, `VirtualFileSystem` case-preserving `dirNames`, and `parsePtAndPrompt` supporting `[pt] [msg]`, `[msg] [pt]`, and `nil` optional args across `getpoint`/`getdist`/`getangle`/`getorient`/`getcorner` (lifted apples-to-apples corpus outcomes by `+17` including `+5` on untouched held-out!).
  - **Static ActiveX Audit (`activex.mjs`):** Fixed misplaced `HYPERLINK` setters + added `Hyperlink.Delete`, fixed ObjectDBX `docRef` & `STYLE`/`LTYPE` mapping in `HandleToObject`/`ObjectIdToObject`, removed shadowed duplicate `ActiveViewport` & `ObjectIdToObject`, backed `ActiveViewport.UCSIconOn` / `Application.Visible` / `Plot.StartBatchMode`, added `Application.Application`/`ObjectName` & `TextStyle.Name` rename, and implemented cross-doc `Layout`/`PlotConfiguration`/`DimStyle` `CopyFrom`.

## Exact Next Step
1. **Hour 15 — Wave 71+ Harvest (toward 8,000+ unique `.lsp` files):**
   - Run Waves 71–75 GitHub Search (`language:"Common Lisp"` + international CAD & date-sliced queries) and drain the `~324` high-signal unscanned repos after the next GitHub Core reset (`~15:04Z`), plus evaluate any fresh GitLab public AutoLISP projects.
2. **Grow Redistributable Benchmarks (`350 -> 400/400`) & Deep Conformance (`528 -> 560+`):**
   - Mine DEV-80% (`5,735` files) for newly exposed standard Autodesk API/runtime edge cases (Iterations 87+), expand `engine-conformance.mjs` past `550+`, rebuild standalone HTML & 4 skill ZIPs, verify `check-public-safety.mjs` (`0 violations`), and commit Hour 15.
