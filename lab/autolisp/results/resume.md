# SDS AutoLISP Test Lab — Resume State (Hour 6)

## Current Branch & Verified State
- **Branch:** `antigravity/autolisp-test-lab` (local hourly commits; non-interactive push blocked by Git Credential Manager — run `git push origin antigravity/autolisp-test-lab` interactively when ready).
- **Separate LISP Fixes Branch (untouched):** `antigravity/autolisp-lisp-fixes` (`2079fe5`, `lab/autolisp/results/lisp-fixes-ready.json`).
- **Completed Milestones:**
  - **Round 3 Section 1 (LISP Fixes):** Delivered in `lisp-fixes-ready.json` (`2079fe5`).
  - **Round 4 Core (The 13 Driver Files + Real DWG + Calibration Pack + DA Adapter + UI Readiness Board):** Delivered in `lab/autolisp/results/round-4-done.json` (`0 UNSUPPORTED` across all 143 tracked files; `86/104 = 82.7%` mutations on the 13; `9/9` patches verified; `4/4` DA loopback mock PASS; AC1015 binary DWG verified via both `acad-ts` and `LibreDWG`; Browser QA Passes 7–9 clean with 0 serious faults).
  - **Round 3 + Hardening Verified Counts:**
    - `143` tracked SDS files: `130 PASS`, `13 FAIL` (all 13 genuine documented LISP defects), `0 UNSUPPORTED`, `0 NOT_RUN`, `0` full suite parity diffs.
    - `312/312` spec edge cases PASS (`180` exemptions) + **`615/615 PASS, 0 FAIL`** universal edge-case matrix (`123` commands × `5` checks).
    - **Seed `20261223`:** `660/952 (69.3% raw)`, **`660/848 (77.8% audited behavior-changing)`**, `Strong=33`, `Partial=89`, **`Weak=1` (`CWORLD`, `2/2 = 100%` behavior-changing)**, `0` zero-catch.
    - **Untouched Held-Out Seeds `1, 2, 3`:** **`1834/2856 (64.2% raw)`** (`607`, `613`, `614` — up from `1719 / 60.2%` in Hour 5!), `0` zero-catch across all 3 seeds.
  - **Official Autodesk AutoLISP/VLISP Standard Library Coverage:** **`397/407 (97.5%)`** implemented (**100.0%** of all non-binary, non-VBA, non-hardware functions; only `ARXLOAD`/`ARXUNLOAD`/`AUTOARXLOAD`/`VL-ARX-IMPORT`/`VL-VBALOAD`/`VL-VBARUN`/`VLAX-IMPORT-TYPE-LIBRARY`/`TABLET`/`HELP`/`ACAD_HELPDLG` remain honestly excluded).
  - **Autodesk Conformance & Torture Suite:** **`286/286 PASS, 0 FAIL`** (`node lab/autolisp/tests/engine-conformance.mjs`).
  - **Redistributable Permissive Open-Source Benchmarks:** **`30/30 PASS, 0 FAIL`** (`lab/autolisp/corpus/redistributable/` across 30 distinct MIT/Apache-2.0 GitHub repos + `CREDITS.md` + `test-redistributable.mjs`, verified email-free).
  - **Standalone HTML & 4 Shareable Skill Packages:** Rebuilt (`web-bundle.json` 1855 KB, `sds-autolisp-lab-standalone.html` 4391 KB, all 4 connected/offline Antigravity & Claude ZIPs) with offline audits passing (`(+ 40 2) => 42`, `BQSELA => PASS`) and `check-public-safety.mjs` = **`0 violations`**.

## Round 4 Section 6 — Online Open-Source Corpus Progress (Iterations 1–18, Waves 1–6B)
- **Manifest:** `lab/autolisp/corpus/manifest.json` (`2,143` unique `.lsp` files from `2,797` raw candidates across 182+ scanned public GitHub repos, GitLab, and JTB World; `~188` high-signal unscanned GitHub repos still cached in gitignored `.cache/gh-discovered-repos.json` for Waves 7–9; `33` malware startup/dropper files excluded; `5` external shell calls safely blocked & recorded; `robots.txt` strictly obeyed on every host).
- **Strict 80/20 Split:** `1,734` dev files (`!heldOut`), `409` untouched held-out files (`heldOut: true`).
- **Iterative Engine Gains (`lab/autolisp/results/corpus-iterations.json`):**
  - **Wave 1 (346 files) Iter 1 -> Iter 3:** Loaded `78.3% -> 82.4%`, CmdsRun `44.7% -> 53.2%`, OutcomesProven `28.9% -> 37.3%`.
  - **Wave 2 (649 files) Iter 4 -> Iter 6:** Loaded `88.3% -> 89.2%`, CmdsRun `55.1% -> 57.9%`, OutcomesProven `42.9% -> 48.2%`.
  - **Waves 3–4 (1,346 files) Iter 7 -> Iter 13:** Loaded `89.5%`, CmdsRun `66.5%` (`642/965`), OutcomesProven `52.6%` (`508/965`), Held-Out `64.2%` / `50.8%`.
  - **Waves 5A–6B (2,143 files) Iter 14 -> Iter 18:**
    - **ALL (`2,143`):** Parsed `2122/2143 (99.0%)`, Loaded `1944/2143 (90.7%)`, **CmdsRun `1142/1578 (72.4%)`**, **OutcomesProven `936/1578 (59.3%)`**, **0 raw JS crashes**.
    - **DEV 80% (`1,734`):** Parsed `1719/1734 (99.1%)`, Loaded `1581/1734 (91.2%)`, **CmdsRun `925/1277 (72.4%)`**, **OutcomesProven `761/1277 (59.6%)`**.
    - **UNTOUCHED HELD-OUT 20% (`409`):** Parsed `403/409 (98.5%)`, Loaded `363/409 (88.8%)`, **CmdsRun `217/301 (72.1%)`**, **OutcomesProven `175/301 (58.1%)`**.
- **Key Autodesk Reference Engine Additions in Hour 6 (Iterations 14–18):**
  - Fixed `SAFEARRAY` 2D indexing & numeric/string unboxing (`VLAX-SAFEARRAY-PUT-ELEMENT`, `extractPtArg`, `extractFlatNums`, `extractMatrix4Arg`), 3D Z-aware `vla-IntersectWith`, strict `NIL` return on off-curve/out-of-range `vlax-curve-*` calls, `AcDbArc` `[0, 2π)` angle normalization, DXF `330..369` pointer codes returning `ENAME`, and `Block.Name` duplicate-key rejection.
  - Completed official Autodesk AutoLISP/VLISP stdlib (`GETPROPERTYVALUE`, `SETPROPERTYVALUE`, `ISPROPERTYREADONLY`, `DUMPALLPROPERTIES`, `XDSIZE`/`XDROOM`, `AUTOLOAD`, `SETVIEW`, `FINDTRUSTEDFILE`, `INITCOMMANDVERSION`, `GET_ATTR`, `GRAPHCR`, `ACAD_TRUECOLORDLG`/`CLI`, `VL-INFP`/`NANP`/`LOAD-REACTORS`/`LIST-LOADED-VLX`/`DOC-EXPORT`/`ACAD-DEFUN`, `VLAX-MAP-COLLECTION`/`SAFEARRAY-GET-DIM`/`ADD-CMD`/`QUEUEEXPR`/`MACHINE-PRODUCT-KEY`).
  - ActiveX additions: parameterized properties, `Document.Groups`/`AcadGroup`, `Document.AuditInfo`, `Document.GetVariable`/`SetVariable`, `Utility.GetObjectIdString`, `Block.Origin`/`Layout`, `Layout.CopyFrom`/`ModelType`/`ObjectID`, `Layer.ViewportDefault`, `AcadEntity.Erase`/`SetXData`/`GetXData`, `AcDbEllipse`, `AcDbDimension` formatting/text position properties, `AcDbMText.AttachmentPoint`, `AcDbAttribute` setters, `AcDbHatch.BackgroundColor`, `AcDbMLeader`/`Table`/`Leader` properties, `AddRegion`, `MenuGroup.NameNoMnemonic`, full `Preferences.Files`.
  - Native commands & sysvars: `WIPEOUT`, `-HATCHEDIT`, `MLINE`, `-REVCLOUD`, `HIDEOBJECTS`, `ISOLATEOBJECTS`, `UNISOLATEOBJECTS`, `REGENAUTO`, `DIST`/`DI`, `-PUBLISH`, `TEXTEDIT`/`DDEDIT`, `UNITS`, `UPDATEFIELD`, `XCLIP`, `MLEADERALIGN`, `-SCALELISTEDIT`, `TXT2MTXT`, `ARC _C _A/_L`, Express Tools `ACET-SS-*`/`ACET-UI-PICKDIR`, and 27 standard AutoCAD sysvars (`OFFSETDIST`, `LISPSYS`, `PSLTSCALE`, `MSLTSCALE`, `CMLSTYLE`, `REGENMODE`, etc.).

## Exact Next Step
1. **Iterations 19–22 Semantic Hardening (DEV 80% ONLY):**
   - Fix `defun` duplicate parameter first-occurrence rule in `evaluator.mjs` (Autodesk `defun` reference: *"uses the first occurrence of each name and ignores the following occurrences"*), add conformance test.
   - Strengthen ~8 more `4/8`-Partial SDS specs (`ATT2M`, `BAC`, `BLKMRG`, `BLKXP`, `CURVETOSTRAIGHT`, `MTEXT2MLEADER`, `FQS`, `RADTICK`) to push audited behavior-changing catch past **80%+** on seed `20261223` and lift untouched held-out seeds `1, 2, 3`.
2. **Wave 7 GitHub Corpus Harvest (~02:57-05:00 / `07:57Z` reset):**
   - Run `node --dns-result-order=ipv4first lab/autolisp/corpus/scrape-corpus.mjs --wave=7 --skip-search --skip-gitlab --skip-codeberg --skip-web --max=3000` to harvest another ~55 already-discovered high-signal repos from `.cache/gh-discovered-repos.json` toward **2,500–2,700+ unique `.lsp` files**, then run DEV-80% gap mining + Iteration 20+ upgrades + held-out eval!
3. **Hour 7 Checkpoint (~03:10-05:00):** Rebuild packages, verify `check-public-safety.mjs` (`0 violations`), update `hourly-status.json` & `resume.md`, commit `"lab: hour 7, 13 of 13"`, attempt push.
