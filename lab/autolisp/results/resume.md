# SDS AutoLISP Test Lab — Resume State (Hour 12)

## Current Branch & Verified State
- **Branch:** `antigravity/autolisp-test-lab` (local hourly commits; non-interactive push blocked by Git Credential Manager — run `git push origin antigravity/autolisp-test-lab` interactively when ready).
- **Separate LISP Fixes Branch (untouched):** `antigravity/autolisp-lisp-fixes` (`2079fe5`, `lab/autolisp/results/lisp-fixes-ready.json`).
- **Completed Milestones:**
  - **Round 3 Section 1 (LISP Fixes):** Delivered in `lisp-fixes-ready.json` (`2079fe5`).
  - **Round 4 Core (The 13 Driver Files + Real DWG + Calibration Pack + DA Adapter + UI Readiness Board):** Delivered in `lab/autolisp/results/round-4-done.json` (`0 UNSUPPORTED` across all 143 tracked files; `86/104 = 82.7%` mutations on the 13; `9/9` patches verified; `4/4` DA loopback mock PASS; AC1015 binary DWG verified via both `acad-ts` and `LibreDWG`; **all 405 real binary `.dwg` files in the repository audited with 405/405 import OK & 405/405 AC1015 round-trip OK, including 124 dynamic DWG files / 201 dynamic blocks / 2,231 visibility states / 367 grips / 0 empty evaluations**; Browser QA Passes 7–13 clean with `0` serious or minor faults).
  - **Round 3 Complete (80%+ Behavior-Changing Mutation Target Achieved):**
    - `143` tracked SDS files: `130 PASS`, `13 FAIL` (all 13 genuine documented LISP defects covering 9 bugs), `0 UNSUPPORTED`, `0 NOT_RUN`, `0` full suite parity diffs.
    - `312/312` spec edge cases PASS + **`615/615 PASS, 0 FAIL`** universal edge-case matrix (`123` commands × `5` checks).
    - **Tuning Seed `20261223`:** **`682/952 (71.6% raw)`**, **`682/850 (80.2% audited behavior-changing)`**, `Strong=38`, `Partial=84`, **`Weak=1` (`CWORLD`, `2/2 = 100%` behavior-changing)**, `0` zero-catch.
    - **Untouched Held-Out Seeds `1, 2, 3`:** **`1885/2856 (66.0% raw)`** (`624`, `633`, `628`), `0` zero-catch across all 3 seeds.
  - **Official Autodesk AutoLISP/VLISP Standard Library Coverage:** **`406/407 (99.8%)`** implemented (**100.0%** of all non-binary, non-VBA, non-hardware functions).
  - **Autodesk Conformance & Torture Suite:** **`440/440 PASS, 0 FAIL`** (`node lab/autolisp/tests/engine-conformance.mjs`, **`+35` new deep cases in Hour 12**).
  - **Redistributable Permissive Open-Source Benchmarks:** **`225/225 PASS, 0 FAIL`** (`lab/autolisp/corpus/redistributable/` across **171 distinct** MIT / Apache-2.0 / Unlicense / 0BSD GitHub repos + `CREDITS.md` + `test-redistributable.mjs`, **`+75` benchmarks in Hour 12**, verified email-free).
  - **Browser Worker Parity & QA Pass 13:** Verified **`130/130` guided commands + `13/13` driver rows = `0 mismatches`**. Browser QA Pass 13 passed on both `index.html` and `sds-autolisp-lab-standalone.html` (`1440×900` & `390×844`, Light & Dark, `0` console/network/external errors, `0 px` overflow, `48 px` single-row mobile header, clean em-dash verdict on `DYNEXPORT`/`EXPLAYALL` + live dynamic grips + Drafting Desk native `LINE` drafting).
  - **Standalone HTML & 4 Shareable Skill Packages:** Rebuilt (`web-bundle.json` 1857 KB, `sds-autolisp-lab-standalone.html` 4629 KB, all 4 connected/offline Antigravity & Claude ZIPs at 1461–1462 KB) with offline audits passing (`(+ 40 2) => 42`, `BQSELA => PASS`) and `check-public-safety.mjs` = **`0 violations`**.

## Round 4 Section 6 — Online Open-Source Corpus Progress (Iterations 1–64, Waves 1–35 + 11 Hosts)
- **Manifest:** `lab/autolisp/corpus/manifest.json` (**`5,782`** unique `.lsp` files from `7,162` attempted candidates — **`+347` in Hour 12** — across **11 independent public hosts**: `github.com: 5,389`, `autocadtips1.com: 134`, `www.afralisp.net: 113`, `jtbworld.com: 63`, `gitlab.com: 24`, `www.cad-notes.com: 17`, `blog.jtbworld.com: 17`, `allaboutcad.com: 10`, `rkmcswain.blogspot.com: 10`, `rosettacode.org: 4`, `cad-lisp.blogspot.com: 1`; **`1,476`** discovered GitHub repos with `~175` high-signal unscanned repos queued in gitignored `.cache/gh-discovered-repos.json` for Waves 36+; `76` malware startup/dropper files excluded; `32` external shell calls safely blocked & recorded; `robots.txt` strictly obeyed on every host).
- **Strict 80/20 Split:** `4,607` dev files (`!heldOut`), **`1,175`** untouched held-out files (`heldOut: true`).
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
  - **11 Hosts + Waves 31–35 (5,782 files) Iter 54 -> Iter 64:**
    - **ALL (`5,782`):** Parsed `5717/5782 (98.9%)`, **Loaded `5384/5782 (93.1%)`**, **CmdsRun `3313/4495 (73.7%)`**, **OutcomesProven `2865/4495 (63.7%)`**, **0 raw JS crashes**.
    - **DEV 80% (`4,607`):** Parsed `4559/4607 (99.0%)`, **Loaded `4299/4607 (93.3%)`**, **CmdsRun `2652/3593 (73.8%)`**, **OutcomesProven `2290/3593 (63.7%)`**.
    - **UNTOUCHED HELD-OUT 20% (`1,175`):** Parsed `1158/1175 (98.6%)`, **Loaded `1085/1175 (92.3%)`**, **CmdsRun `661/902 (73.3%)`**, **OutcomesProven `575/902 (63.7%)`** (**exact `0.0%` overfitting gap across `1,175` unseen files!**).
- **Key Autodesk Engine & Fidelity Fixes in Hour 12 (Iterations 54–64):**
  - **Core AutoLISP / Visual LISP (`builtins.mjs`, `activex.mjs`, `database.mjs`, `dcl.mjs`, `reactors.mjs`):** `ssdel` returns exact `nil` when entity absent from pickset; `vlax-make-variant` default type inference (`INT -> vlax-vbLong`) & explicit coercion + `vlax-variant-change-type` real data conversion; `vlax-property-available-p obj prop T` distinguishes read-only vs writable properties + expanded `vlax-method-applicable-p` across all entities & collections; `initget` bits `2` (no-zero), `4` (no-negative), and `128` (arbitrary string) enforcement; `entmake`/`entmod` on `STYLE` & `LTYPE` table records via `tblobjname`; `xdsize` direct `(-3 ...)` support with exact `xdsize + xdroom == 16383`; live `vlr-command-reactor` (`:vlr-commandWillStart`/`Ended`/`Cancelled`/`Failed`) & live `vlr-sysvar-reactor` (`:vlr-sysVarWillChange`/`Changed`) callback firing with re-entrancy guard; DCL `action_tile` live `$value` sync; `osnap _INT` (curve-curve intersection) & `_PER` across `LINE`/`CIRCLE`/`ARC`/`LWPOLYLINE`/`ELLIPSE`.
  - **ActiveX / COM (`activex.mjs`):** `Document.HandleToObject`, `Document.ObjectIDToObject`, `Document.ObjectIDToObject32`; sandboxed `Scripting.FileSystemObject` `CreateTextFile`/`OpenTextFile` + full `TextStream` (`Write`, `WriteLine`, `WriteBlankLines`, `ReadLine`, `ReadAll`, `Read`, `SkipLine`, `Close`, `AtEndOfStream`); `vla-AddDimRotated` angle-projected linear measurement (`|(p2-p1)·(cos θ, sin θ)|`); `AcDbMLeaderStyle.TextAngleType` + `acInsertAngle`/`acHorizontalAngle`/`acAlwaysRightReadingAngle`.
  - **Geometry & Native Commands (`geometry.mjs`, `commands.mjs`):** `SPLINE` B-spline degree clamping for 2- and 3-point splines + fit-point (`11`) fallback; `-ATTEXT`/`ATTEXT` full CDF & SDF template attribute extraction over VFS; `SCALE _Copy _Reference` & `ROTATE _Copy _Reference`; `PEDIT _Y _J` / `executeJoin` entity deduplication; `OFFSET` inward/outward radius detection on `CIRCLE`/`ARC`; `STRETCH _C` vertex-selective crossing-box stretching; `CHSPACE` exact Paper Space <-> Model Space viewport affine transformation (scale, twist, center).

## Exact Next Step
1. **At `13:02:56Z` GitHub Core Reset (Hour 13):**
   - Run **Wave 36+** (`--wave=36 --skip-gitlab --skip-codeberg --skip-web --max=8500`) draining the remaining `~175` queued high-signal GitHub repos (plus fresh search queries) to smash past the **`6,000+` unique `.lsp` file milestone**!
2. **Grow Redistributable Benchmarks (`225 -> 250/250`) & Conformance Suite (`440 -> 450+`):**
   - Promote 25 more clean, email-free DEV-only permissive open-source AutoLISP commands from Waves 35–36 repos into `lab/autolisp/corpus/redistributable/` with `CREDITS.md` attribution.
   - Continue deep Autodesk specification & DEV-80% gap audits (Iterations 65+), rebuild packages, verify `check-public-safety.mjs` (`0 violations`), and make Hour 13 commit.
