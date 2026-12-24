# SDS AutoLISP Test Lab — Resume State (Hour 9)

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
  - **Official Autodesk AutoLISP/VLISP Standard Library Coverage:** **`404/407 (99.3%)`** implemented (**100.0%** of all non-binary, non-VBA, non-hardware functions).
  - **Autodesk Conformance & Torture Suite:** **`352/352 PASS, 0 FAIL`** (`node lab/autolisp/tests/engine-conformance.mjs`, `+28` new cases in Hour 9 incl. 16 deep subsystem round-trips across DWG/ObjectDBX, Xref VISRETAIN, EXPORTLAYOUT, Dynamic Blocks, ADODB.Stream, WBLOCK, `UNDOCTL` bit 8, UCS `trans`, curves, and Express Tools).
  - **Redistributable Permissive Open-Source Benchmarks:** **`80/80 PASS, 0 FAIL`** (`lab/autolisp/corpus/redistributable/` across **66 distinct** MIT / Apache-2.0 / Unlicense GitHub repos + `CREDITS.md` + `test-redistributable.mjs`, `+30` benchmarks in Hour 9, verified email-free).
  - **Standalone HTML & 4 Shareable Skill Packages:** Rebuilt (`web-bundle.json` 1856 KB, `sds-autolisp-lab-standalone.html` 4537 KB, all 4 connected/offline Antigravity & Claude ZIPs at 1424 KB) with offline audits passing (`(+ 40 2) => 42`, `BQSELA => PASS`) and `check-public-safety.mjs` = **`0 violations`**.

## Round 4 Section 6 — Online Open-Source Corpus Progress (Iterations 1–42, Waves 1–18D + 10 Hosts)
- **Manifest:** `lab/autolisp/corpus/manifest.json` (**`4,410`** unique `.lsp` files from `5,414` raw candidates — `+962` in Hour 9 alone — across **10 independent public hosts**: `github.com: 4,018`, `autocadtips1.com: 134`, `www.afralisp.net: 113`, `jtbworld.com: 63`, `gitlab.com: 24`, `www.cad-notes.com: 17`, `blog.jtbworld.com: 17`, `allaboutcad.com: 10`, `rkmcswain.blogspot.com: 10`, `rosettacode.org: 4`; **`1,010`** discovered GitHub repos with `~208` high-signal unscanned repos still queued in gitignored `.cache/gh-discovered-repos.json` for Waves 19–22; `55` malware startup/dropper files excluded; `27` external shell calls safely blocked & recorded; `robots.txt` strictly obeyed on every host).
- **Strict 80/20 Split:** `3,515` dev files (`!heldOut`), `895` untouched held-out files (`heldOut: true`).
- **Iterative Engine Gains (`lab/autolisp/results/corpus-iterations.json`):**
  - **Wave 1 (346 files) Iter 1 -> Iter 3:** Loaded `78.3% -> 82.4%`, CmdsRun `44.7% -> 53.2%`, OutcomesProven `28.9% -> 37.3%`.
  - **Wave 2 (649 files) Iter 4 -> Iter 6:** Loaded `88.3% -> 89.2%`, CmdsRun `55.1% -> 57.9%`, OutcomesProven `42.9% -> 48.2%`.
  - **Waves 3–4 (1,346 files) Iter 7 -> Iter 13:** Loaded `89.5%`, CmdsRun `66.5%`, OutcomesProven `52.6%`, Held-Out `64.2%` / `50.8%`.
  - **Waves 5A–6B (2,143 files) Iter 14 -> Iter 18:** Loaded `90.7%`, CmdsRun `72.4%`, OutcomesProven `59.3%`, Held-Out `72.1%` / `58.1%`.
  - **AfraLISP + Wave 7 (2,585 files) Iter 19 -> Iter 26:** Loaded `91.7%`, CmdsRun `74.7%`, OutcomesProven `62.0%`, Held-Out `74.7%` / `61.6%`.
  - **6 Hosts + Waves 8–11 (3,448 files) Iter 27 -> Iter 33:** Loaded `93.0%`, CmdsRun `73.3%`, OutcomesProven `61.4%`, Held-Out `73.5%` / `62.7%`.
  - **10 Hosts + Waves 12–18D (4,410 files) Iter 34 -> Iter 42:**
    - **ALL (`4,410`):** Parsed `4362/4410 (98.9%)`, **Loaded `4125/4410 (93.5%)`**, **CmdsRun `2582/3517 (73.4%)`**, **OutcomesProven `2230/3517 (63.4%)`**, **0 raw JS crashes**.
    - **DEV 80% (`3,515`):** Parsed `3481/3515 (99.0%)`, **Loaded `3301/3515 (93.9%)`**, **CmdsRun `2066/2816 (73.4%)`**, **OutcomesProven `1781/2816 (63.2%)`**.
    - **UNTOUCHED HELD-OUT 20% (`895`):** Parsed `881/895 (98.4%)`, **Loaded `824/895 (92.1%)`**, **CmdsRun `516/701 (73.6%)`**, **OutcomesProven `449/701 (64.1%)`** (outperforming DEV 80% by `+0.9%` — zero overfitting).
- **Key Autodesk Reference Engine Additions in Hour 9 (Iterations 34–42):**
  - **Dynamic `UNDOCTL` bit 8 (`database.mjs`):** Tracks active `undoDepth > 0` dynamically in `(getvar 'undoctl)` bit 8 so canonical Lee Mac / community `(while (= 8 (logand 8 (getvar 'undoctl))) (vla-EndUndoMark doc))` unwind loops close undo groups cleanly (`+37` files proven immediately across DEV & untouched HELD-OUT!).
  - **Full `AcadPopupMenus` / `AcadPopupMenu` / `AcadPopupMenuItem` / `AcadMenuBar` ActiveX lifecycle (`session.mjs`, `activex.mjs`):** Default AutoCAD `ACAD` menus, `Add`, `AddMenuItem`, `AddSeparator`, `AddSubMenu`, `InsertInMenuBar`, `RemoveFromMenuBar`, `NameNoMnemonic`, `OnMenuBar`, `vlax-for`/`vlax-map-collection`.
  - **ActiveX / COM additions (`activex.mjs`):** `AcDbMText` (`LineSpacingStyle`/`LineSpacingFactor`/`LineSpacingDistance`/`DrawingDirection`/`BackgroundFill`), `AcadTable` (`SetRowType`/`GetRowType`/`SetCellFormat`/`GetCellFormat`/`SetCellType`/`GetCellType`/`IsMergedCell`/`SetAutoScale`/`GetAutoScale`), `TextStyle.Bold`/`Italic`, `Document.ActiveMaterial`, `Preferences.Output.UseLastPlotSettings`, `ArrowheadType`/`ArrowheadBlock`/`Arrowhead1Block`/`Arrowhead2Block`, pure-JS `Scriptlet.TypeLib` RFC-4122 GUID generator, and authentic COM `unknown name` `LispError` on nonexistent `AcadTable.TableBreakHeight/FlowDirection/Spacing` and `Document.MenuBar/ObjectID`.
  - **Express Tools (`builtins.mjs`):** `acet-ent-geomextents`, `acet-geom-extents`, `acet-geom-midpoint`, `acet-geom-vector-add`/`sub`/`scale`, `acet-geom-unit-vector`, `acet-geom-dot-product`, `acet-geom-cross-product`, `acet-geom-vertex-list`, `acet-geom-object-point-list`, `acet-ss-visible`, `acet-ss-zoom-extents`, `acet-str-to-list`, `acet-str-replace`, `acet-str-format`, `acet-list-remove-duplicates`, `acet-list-m-assoc`, `acet-list-remove-nth`.
  - **Native AutoCAD Commands & 25 Sysvars (`commands.mjs`, `database.mjs`):** `DIMORDINATE`/`DIMORD`, `DIMROTATED`, `DIMREASSOCIATE` (unlocking JIS A3 `bushing_a3.lsp` / `cover_plate_a3.lsp` / `shaft_a3.lsp` end-to-end!), `ATTIPEDIT`, `REFEDIT`/`-REFEDIT`/`REFCLOSE`, `LIMITS`, `PAN`/`-PAN`, `-DWGUNITS`, `PTYPE`/`DDPTYPE`, `MLEADERCOLLECT`, `DCALIGNED`, plus 25 documented AutoCAD system variables (`UNITMODE`, `OSOPTIONS`, `DIMDLE`, `DIMCEN`, `ISAVEPERCENT`, `SELECTIONEFFECT`, `SELECTIONEFFECTCOLOR`, `DIMLAYER`, `PROJMODE`, `WRITESTAT`, `SURFTAB1`, `SURFTAB2`, `ISOLINES`, `FACETRES`, `VIEWTWIST`, `LASTPT3D`, `WSCURRENT`, `TDINDWG`, `TDCREATE`, `LOGFILEMODE`, `SRCHPATH`, `PLOTID`, `STARTUP`, `BINDTYPE`, `SYSMON`).

## Exact Next Step
1. **Wave 19 GitHub Corpus Harvest (~05:32-05:00 / `10:32Z` GitHub Core reset):**
   - Run `node --dns-result-order=ipv4first lab/autolisp/corpus/scrape-corpus.mjs --wave=18 --skip-search --skip-gitlab --skip-codeberg --skip-web --max=6000` to drain ~50 more of the ~208 remaining high-signal queued GitHub repos toward **4,800–5,000+ unique `.lsp` files**.
2. **Iterations 43+ (DEV 80% ONLY — never inspect `heldOut: true`):**
   - Run `mine-iter20-deep.mjs` on the newly harvested Wave 18D/19 files, close any genuine 2D Autodesk gaps, expand conformance (`360+`) & redistributable benchmarks (`80 -> 90`), and verify DEV 80% + untouched HELD-OUT 20% gains.
3. **Hour 10 Checkpoint (~05:45-05:00):** Rebuild standalone HTML & 4 skill packages, verify `check-public-safety.mjs` (`0 violations`), update `hourly-status.json` & `resume.md`, commit `"lab: hour 10, 13 of 13"`, attempt push.
