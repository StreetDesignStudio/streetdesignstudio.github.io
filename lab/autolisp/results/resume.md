# SDS AutoLISP Test Lab — Resume State (Hour 8)

## Current Branch & Verified State
- **Branch:** `antigravity/autolisp-test-lab` (local hourly commits; non-interactive push blocked by Git Credential Manager — run `git push origin antigravity/autolisp-test-lab` interactively when ready).
- **Separate LISP Fixes Branch (untouched):** `antigravity/autolisp-lisp-fixes` (`2079fe5`, `lab/autolisp/results/lisp-fixes-ready.json`).
- **Completed Milestones:**
  - **Round 3 Section 1 (LISP Fixes):** Delivered in `lisp-fixes-ready.json` (`2079fe5`).
  - **Round 4 Core (The 13 Driver Files + Real DWG + Calibration Pack + DA Adapter + UI Readiness Board):** Delivered in `lab/autolisp/results/round-4-done.json` (`0 UNSUPPORTED` across all 143 tracked files; `86/104 = 82.7%` mutations on the 13; `9/9` patches verified; `4/4` DA loopback mock PASS; AC1015 binary DWG verified via both `acad-ts` and `LibreDWG`; Browser QA Passes 7–10 clean with 0 serious faults).
  - **Round 3 Complete (80%+ Behavior-Changing Mutation Target Achieved):**
    - `143` tracked SDS files: `130 PASS`, `13 FAIL` (all 13 genuine documented LISP defects), `0 UNSUPPORTED`, `0 NOT_RUN`, `0` full suite parity diffs.
    - `312/312` spec edge cases PASS + **`615/615 PASS, 0 FAIL`** universal edge-case matrix (`123` commands × `5` checks).
    - **Tuning Seed `20261223`:** **`682/952 (71.6% raw)`**, **`682/850 (80.2% audited behavior-changing)`**, `Strong=38`, `Partial=84`, **`Weak=1` (`CWORLD`, `2/2 = 100%` behavior-changing)**, `0` zero-catch.
    - **Untouched Held-Out Seeds `1, 2, 3`:** **`1885/2856 (66.0% raw)`** (`624`, `633`, `628`), `0` zero-catch across all 3 seeds.
  - **Official Autodesk AutoLISP/VLISP Standard Library Coverage:** **`397/407 (97.5%)`** implemented (**100.0%** of all non-binary, non-VBA, non-hardware functions).
  - **Autodesk Conformance & Torture Suite:** **`324/324 PASS, 0 FAIL`** (`node lab/autolisp/tests/engine-conformance.mjs`, `+15` new reference cases in Hour 8).
  - **Redistributable Permissive Open-Source Benchmarks:** **`50/50 PASS, 0 FAIL`** (`lab/autolisp/corpus/redistributable/` across 39 distinct MIT / Apache-2.0 / Unlicense GitHub repos + `CREDITS.md` + `test-redistributable.mjs`, verified email-free).
  - **Standalone HTML & 4 Shareable Skill Packages:** Rebuilt (`web-bundle.json` 1856 KB, `sds-autolisp-lab-standalone.html` 4503 KB, all 4 connected/offline Antigravity & Claude ZIPs at 1412 KB) with offline audits passing (`(+ 40 2) => 42`, `BQSELA => PASS`) and `check-public-safety.mjs` = **`0 violations`**.

## Round 4 Section 6 — Online Open-Source Corpus Progress (Iterations 1–33, Waves 1–11 + 6 Hosts)
- **Manifest:** `lab/autolisp/corpus/manifest.json` (`3,448` unique `.lsp` files from `4,298` raw candidates across **6 independent public hosts**: `github.com: 3,097`, `autocadtips1.com: 134`, `www.afralisp.net: 113`, `jtbworld.com: 63`, `gitlab.com: 24`, `www.cad-notes.com: 17`; `688` discovered GitHub repos with `~168` high-signal unscanned repos still queued in gitignored `.cache/gh-discovered-repos.json` for Waves 12–14; `47` malware startup/dropper files excluded; `7` external shell calls safely blocked & recorded; `robots.txt` strictly obeyed on every host).
- **Strict 80/20 Split:** `2,766` dev files (`!heldOut`), `682` untouched held-out files (`heldOut: true`).
- **Iterative Engine Gains (`lab/autolisp/results/corpus-iterations.json`):**
  - **Wave 1 (346 files) Iter 1 -> Iter 3:** Loaded `78.3% -> 82.4%`, CmdsRun `44.7% -> 53.2%`, OutcomesProven `28.9% -> 37.3%`.
  - **Wave 2 (649 files) Iter 4 -> Iter 6:** Loaded `88.3% -> 89.2%`, CmdsRun `55.1% -> 57.9%`, OutcomesProven `42.9% -> 48.2%`.
  - **Waves 3–4 (1,346 files) Iter 7 -> Iter 13:** Loaded `89.5%`, CmdsRun `66.5%`, OutcomesProven `52.6%`, Held-Out `64.2%` / `50.8%`.
  - **Waves 5A–6B (2,143 files) Iter 14 -> Iter 18:** Loaded `90.7%`, CmdsRun `72.4%`, OutcomesProven `59.3%`, Held-Out `72.1%` / `58.1%`.
  - **AfraLISP + Wave 7 (2,585 files) Iter 19 -> Iter 26:** Loaded `91.7%`, CmdsRun `74.7%`, OutcomesProven `62.0%`, Held-Out `74.7%` / `61.6%`.
  - **AutoCADTips1 + CAD-Notes + Waves 8–11 (3,448 files) Iter 27 -> Iter 33:**
    - **ALL (`3,448`):** Parsed `3410/3448 (98.9%)`, **Loaded `3208/3448 (93.0%)`**, **CmdsRun `1986/2708 (73.3%)`**, **OutcomesProven `1664/2708 (61.4%)`**, **0 raw JS crashes**.
    - **DEV 80% (`2,766`):** Parsed `2740/2766 (99.1%)`, **Loaded `2585/2766 (93.5%)`**, **CmdsRun `1600/2183 (73.3%)`**, **OutcomesProven `1335/2183 (61.2%)`**.
    - **UNTOUCHED HELD-OUT 20% (`682`):** Parsed `670/682 (98.2%)`, **Loaded `623/682 (91.3%)`**, **CmdsRun `386/525 (73.5%)`**, **OutcomesProven `329/525 (62.7%)`**.
- **Key Autodesk Reference Engine Additions in Hour 8 (Iterations 27–33):**
  - Core semantics: real-list `defun-q` representation (`listp` returns `T`, `car` returns param list, callable as list function — fixes Autodesk's own `acad2007doc.lsp`); transparent `'` command prefix stripping (`'ZOOM`, `'SETVAR`, etc.); authentic COM `unknown name` `LispError` on nonexistent legacy/BricsCAD methods wrapped in `vl-catch-all-apply`.
  - ActiveX / COM: `Documents.Add`, `Document.Activate`, `Document.Database`, `ModelSpace/PaperSpace.Layout`, `PaperSpace.AddPViewport`, `SelectionSets` `vlax-for`, `Layout.Delete`/`SetCustomScale`/`GetCustomScale`/`GetPaperMargins`/`GetLocaleMediaName`/`PlotPaperSpaceLast`/`PlotWithTransparency`/`ViewToPlot`/`PlotHidden`/`ShowPlotStyles`/`ScaleLineweights`, `SummaryInfo.NumCustomInfo` property & mutable Variant out-params & `SetCustomByIndex`/`RemoveCustomByIndex`, `DynamicBlockReferenceProperty.GetAllowedValues` method, `AcadTable` break & cell API (`EnableBreak`, `SetBreakHeight`/`GetBreakHeight`, `SetCellTextHeight`/`Alignment`/`TextStyle`/`GridVisibility`, `RepeatTopLabels`, `AllowManualHeights`/`Positions`), `AcadRasterImage` (`ImageWidth`/`ImageHeight`/`ImageFile`), `Block.Units`, `TextStyle.BigFontFile`, `AcadLWPolyline.LinetypeGeneration` (DXF 70 bit 128), `AcadEntity.Material`, `ObjectID`/`ObjectID32` on all table records, `vla-GetInterfaceObject` for sandboxed VFS `Scripting.FileSystemObject` (with `Attributes`/`CreateFolder`/`DeleteFile`/`CopyFile`/`MoveFile`/`GetBaseName`/`BuildPath`), `AutoCAD.Application`, and in-memory `Scripting.Dictionary`.
  - Native Commands & Sysvars: real `-VPORTS _L _ON/_OFF` viewport locking, `DVIEW`, `NAVVCUBE`, `PASTEBLOCK`, `PSELECT`, `-TEXT`, `-IMAGE` / `-IMAGEATTACH` / `IMAGECLIP`, `DIMARC`, `DIMOVERRIDE`, `MASSPROP`, `ARRAYPATH`, `ROTATE3D`, `VSCURRENT`, `GRAPHSCR`/`TEXTSCR`, `SYSWINDOWS`, `DIMENSION` `Dimtfill` object properties, plus 32 standard AutoCAD system variables (`CETRANSPARENCY`, `NAVVCUBEDISPLAY`, `XLOADCTL`, `DEMANDLOAD`, `OSNAPZ`, `PLINETYPE`, `REFEDITNAME`, `3DOSMODE`, `TDUSRTIMER`, etc.).

## Exact Next Step
1. **Wave 12 GitHub Corpus Harvest (~04:30-05:00 / `09:30Z` reset):**
   - Run `node --dns-result-order=ipv4first lab/autolisp/corpus/scrape-corpus.mjs --wave=12 --skip-search --skip-gitlab --skip-codeberg --skip-web --max=5000` to harvest ~50 more of the ~168 queued high-signal GitHub repos toward **3,800–4,000+ unique `.lsp` files**.
2. **Iterations 34–37 (DEV 80% ONLY — never inspect `heldOut: true`):**
   - Complete `AcadTable.TableBreakHeight` + remaining DEV-80% Autodesk gaps surfaced by Wave 12, add conformance tests (`330+` cases), promote 10 more clean MIT/Apache-2.0/Unlicense benchmarks (`50 -> 60`), and verify DEV 80% + untouched HELD-OUT 20% gains.
3. **Hour 9 Checkpoint (~04:55-05:00):** Rebuild standalone HTML & 4 skill packages, verify `check-public-safety.mjs` (`0 violations`), update `hourly-status.json` & `resume.md`, commit `"lab: hour 9, 13 of 13"`, attempt push.
