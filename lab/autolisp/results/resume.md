# SDS AutoLISP Test Lab — Resume Checkpoint (Hour 50 / Transition to SDS Public LISP Library)

- **Branch:** `antigravity/autolisp-test-lab` (merged `origin/main` `a4684544` at `cb1a2d00`; `core.autocrlf = false`; local commits ONLY — never invoke `git push`)
- **Bundle:** `lab-hour.bundle` at repository root (listed in `.git/info/exclude`, generated from `origin/main..antigravity/autolisp-test-lab`)
- **Hour 50 (Wave 16 — `3,000/3,000` Conformance Milestone & `DUP_SWITCH_CASES=0` Audit):**
  - `activex.mjs`: Added 64-bit `parseObjId` helper (`"98"`, `"0x62"`, `vla-GetObjectIdString` across `ObjectIdToObject(32)`, `SetBlockTableRecordId(2/32)`, `SetFieldId(2/32)`, `Set/GetBlockAttributeValue(32)`); added strict `isVlaClassMismatch` guard (`/^VLA-(?!SENDCOMMAND\b)/i`) so external COM hosts (`COM:Shell.Application`, `COM:Excel.Application`) stay strictly `UnsupportedError` (never misclassified as COM `DISP_E_UNKNOWNNAME`); registered 32 `AcadPreferences` props; eliminated 4 duplicate switch cases (`SETBLOCKATTRIBUTEVALUE`, `GETBLOCKATTRIBUTEVALUE`, `SETCELLFORMAT`, `GETCELLFORMAT`).
  - `builtins.mjs`: Added `getpropertyvalue`/`setpropertyvalue` support on `LAYER`, `STYLE`, `LTYPE`, and `BLOCK` table records (`Description`, `IsFrozen`, `IsLocked`, `IsOff`, `IsPlottable`, `PlotStyleName`, `FileName`, `BigFontFile`, `TextSize`, `XScale`, `ObliquingAngle`, `PatternLength`, `IsAnonymous`, `IsLayout`, `IsFromExternalReference`, `PathName`, `Explodable`, `Units`).
  - `commands.mjs`, `database.mjs`, `evaluator.mjs`: Added 0-arg split-call `LAYER`/`-LAYER`/`-OSNAP`, honest `EXPORT`/`-EXPORT` for `.dwg`/`.dxf` (throwing `UnsupportedError` on `.iges`/`.sat`/`.stl`), tightened 3-call `-PLOT`, eliminated 5 dead duplicate switch cases (`DUP_SWITCH_CASES=0`), synced `undoDepth` in `undoToMark`/`undoLast`, and handled nested 0-arg `(command)` cleanly.
  - **Full `18,251`-File Corpus Evaluation (`iter-round5-h50-18251`, `810.8s`, EXIT 0, ZERO OOM):**
    - **ALL (`18,251`):** `Parsed=18,048 (98.9%) | Loaded=16,821 (92.2%) | CmdsRun=10,037/13,580 (73.9%) | OutcomesProven=8,987/13,580 (66.2%)`
    - **DEV 80% (`14,596`):** `Parsed=14,437 (98.9%) | Loaded=13,461 (92.2%) | CmdsRun=8,050/10,874 (74.0%) | OutcomesProven=7,194/10,874 (66.2%)`
    - **UNTOUCHED HELD-OUT 20% (`3,655`):** `Parsed=3,611 (98.8%) | Loaded=3,360 (91.9%) | CmdsRun=1,987/2,706 (73.4%) | OutcomesProven=1,793/2,706 (66.3% > DEV 66.2%)`
- **Verification Snapshot:**
  - Autodesk Conformance: `3,000/3,000 PASS, 0 FAIL` (Batches 88 & 89: `DeepIter2498`–`DeepIter2537`)
  - SDS 143 Corpus: `142/143 PASS`, `1` expected FAIL (`pre-root-migration/DYNBUILD.lsp`), `0 UNSUPPORTED`, `130/130` single commands PASS, `0` suite parity diffs
  - Universal Edge-Case Matrix: `650/650 PASS, 0 FAIL`
  - ZIP Byte-for-Byte Parity: `147/147` entries across `10` ZIPs, `0` mismatches (`core.autocrlf = false`)
  - Calibration Pack Verification: `PASS` (`0 SECURELOAD`, `FILEDIA` save/restore, `13/13` real command runs, `6/6` strict importer rejections, `PASS (AutoCAD)` strictly `NOT RUN`)
  - Redistributable Benchmarks: `1,280/1,280 PASS, 0 FAIL` across `304` distinct repos (`0` public-safety violations)
  - Design Automation Local Mock: `4/4 PASS`
- **Exact Next Step (Hour 51+ — SDS Public LISP Library Build Brief, 2026-12-25):**
  1. Save the new build brief to `lab/sds-lisp-library/BRIEF.md`.
  2. Answer Part 4 open scoring question once: measure 20% held-out rate with and without files proven ONLY by a changed `previousSelection`.
  3. Fix multi-source scraper (`GitLab` pagination + `?license=true`, `Lee Mac` robots-compliant HTML metadata catalog as `LINK`-only without fetching `/lisp/`, deeper GitHub & open archive passes) and run until two full passes add `< 1%` new unique files.
  4. Run strict per-file licence & safety audit (fetch & verify real licence files for all HOST candidates, downgrade contradicting headers / missing licences / secrets to `LINK`, enrich `lab/autolisp/corpus/manifest.json` with all required fields + real per-file `emulatorStatus` / `emulatorReason`).
  5. Build reproducible static library under `lab/sds-lisp-library/` (SDS look, `< 1 MB` initial load via sharded JSON, SDS first, 13 task groups, near-duplicate folding, unmodified `HOST` files + licence files + separate permissive vs GPL-family task ZIPs, zero `LINK` code/comments, honest labels & takedown notice), pass all automated tests + mobile/desktop light/dark browser QA, and write `lab/sds-lisp-library/READY.json`.
