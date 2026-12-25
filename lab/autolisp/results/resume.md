# SDS AutoLISP Test Lab — Resume Checkpoint (Hour 44 / Round 5)

- **Branch:** `antigravity/autolisp-test-lab` (merged `origin/main` `a4684544` at `cb1a2d00`; `core.autocrlf = false`; local commits ONLY — never invoke `git push`)
- **Bundle:** `lab-hour.bundle` at repository root (listed in `.git/info/exclude`, generated from `origin/main..antigravity/autolisp-test-lab`)
- **Directive Items 1 & 2 (COMPLETE & VERIFIED):**
  - **Item 1:** 10 newly drawn crypto-random seeds (`939540, 281758, 717601, 299308, 535234, 328212, 899660, 218457, 812017, 570862`) = **`869/1040 (83.6%)`** average, lowest **`EASYWORKFLOW 56/80 (70.0%)`**, **`XRL 75/80 (93.8%)`**, **`XRLA 64/80 (80.0%)`**.
  - **Item 2:** `run-calibration.ps1` & `sds-calibrate.lsp` have `0 SECURELOAD` writes and full `FILEDIA` save/restore (normal exit, error handler, and across `_.OPEN` switches via `orig-filedia.txt`). `PASS (AutoCAD)` remains `NOT RUN`.
- **Directive Item 3 (Hour 44 Waves 10 & 10b Online Corpus Loop — MILESTONES: FIRST TIME >10,000 COMMANDS RUN & STRICTLY UNTOUCHED HELD-OUT REACHES `66.0%` `[+10 in H44, +96 since H35]`!):**
  - Diagnosed full 14,596-file DEV-80% static API scan + stratified 1/5 DEV-80% runtime error buckets (strictly `!e.heldOut`; held-out 20% untouched) and implemented genuine Autodesk-documented fixes:
    1. `database.mjs` & `commands.mjs`: Added 6 official AutoCAD sysvars (`POLYSIDES: 4`, `SHPNAME: ""`, `LAYEREVALCTL: 1`, `FILETABPREVIEW: 1`, `FILETABTHUMBHOVER: 1`, `VISRETAINMODE: 0`, bringing stored sysvars to `507`) and wired `POLYGON` to read/update `POLYSIDES`.
    2. `vfs.mjs` & `activex.mjs`: Expanded strictly in-memory VFS-sandboxed `Scripting.FileSystemObject` (`GetFolder`, `DeleteFolder`, `CopyFolder`, `MoveFolder`, `GetAbsolutePathName`, `GetTempName`, `GetDriveName`, `DriveExists`, `GetDrive`, `GetSpecialFolder`, `CreateFolder -> FSO_FOLDER`), `FSO_FOLDER` (`Path`/`Name`/`Files`/`SubFolders`/`IsRootFolder`/`ParentFolder`/`Drive`/`Size`/`Attributes`/`Type`/`Delete`/`Copy`/`Move`/`CreateTextFile`), `FSO_FILE` (`OpenAsTextStream`/`ParentFolder`/`Drive`/`Delete`/`Copy`/`Move`), `FSO_FILES`/`FSO_FOLDERS` collections (`Count`, `Item`, `vlax-for` iteration), and `FSO_DRIVE` properties (`DriveLetter`, `IsReady`, `DriveType`, `FileSystem`, `VolumeName`, `TotalSize`, `FreeSpace`, `AvailableSpace`), all zero host disk access.
    3. `reactors.mjs`: Added `VLR-DXF-REACTOR` (`:VLR-DXF-REACTOR`, `:VLR-BEGINREADDXF`, `:VLR-DXFINCOMPLETE`, `:VLR-BEGINWRITEDXF`, `:VLR-DXFOUTCOMPLETE`), completing `40/40` (`100%`) of Autodesk's Visual LISP `vlr-*` reactor API.
    4. `commands.mjs`: Implemented full AutoCAD coordinate entry syntax in `consumePointArg` (`@` bare `LASTPOINT`, `@dx,dy[,dz]` relative Cartesian, `@dist<ang` relative polar, `dist<ang` absolute polar, `*x,y[,z]` WCS bypass); wired `DIVIDE` and `MEASURE` to populate `db.previousSelection` (`(ssget "P")`) per Autodesk's reference; upgraded `PAUSE` (`"\\"`) resolution at arg index 1 for single-pick (`DIVIDE`/`MEASURE`/`OFFSET`/`LENGTHEN`/`PEDIT`/`BREAK` -> `ENTSEL`) and multi-pick (`ERASE`/`MOVE`/`COPY`/`ROTATE`/`SCALE`/`MIRROR`/`EXPLODE`/`CHPROP`/`CHANGE` -> `SSGET`) commands.
    5. `builtins.mjs`: Enforced strict entity-type applicability in `GETPROPERTYVALUE` (`Area` rejected on non-area entities like `LINE`/`ARC`/`TEXT`/`INSERT`; `Radius`/`Diameter`/`Circumference`/`Length`/`StartPoint`/`EndPoint` gated to valid entity classes) and pushed each loaded VFS file's directory onto `session.loadDirStack` during `(load ...)` so arbitrarily nested relative loads (`../lib/helper.lsp`) resolve cleanly.
    6. `eval-corpus.mjs`: Discovered actual live file-defined `C:*` commands from `session.evaluator.env.bindings` after `loadSource` (avoiding commented-out manifest phantoms and catching multi-line `defun`/`defun-q` commands); added realistic loop-header exit on repeated `GETPOINT` prompts (`rep > 3` when Enter allowed) and `"area"` closed-curve matching in `ENTSEL`.
    7. `redistributable/`: Promoted `+3` clean, public-safe MIT DEV-80% Wave 10/10b benchmarks (`bgtools_3.11b2_Nc_22.lsp`, `analisis2.LSP`, `QTools.lsp`) -> **`1,273/1,273 PASS, 0 FAIL`** across `304` distinct repos (`0` public-safety violations).
  - **Full 18,251-File Corpus Results (`iter-round5-h44-18251`, `643.0s`, EXIT 0, ZERO OOM):**
    - **ALL (`18,251`):** `Parsed=18,048 (98.9%) | Loaded=16,821 (92.2%) | CmdsRun=10,008/13,579 (73.7%, +40) | OutcomesProven=8,953/13,579 (65.9%, +42 in H44, +563 since H35)`
    - **DEV 80% (`14,596`):** `Parsed=14,437 (98.9%) | Loaded=13,462 (92.2%) | CmdsRun=8,026/10,874 (73.8%, +30) | OutcomesProven=7,167/10,874 (65.9%, +32 in H44)`
    - **UNTOUCHED HELD-OUT 20% (`3,655`):** `Parsed=3,611 (98.8%) | Loaded=3,359 (91.9%, +2) | CmdsRun=1,982/2,705 (73.3%, +10) | OutcomesProven=1,786/2,705 (66.0%!! +10 in H44, +96 since H35!)`
- **Verification Snapshot:**
  - Autodesk Conformance: `2,880/2,880 PASS, 0 FAIL` (Batches 82/82b: `DeepIter2405`–`DeepIter2417`)
  - SDS 143 Corpus: `142/143 PASS`, `1` expected FAIL (`pre-root-migration/DYNBUILD.lsp`), `0 UNSUPPORTED`, `130/130` single commands PASS, `0` suite parity diffs
  - Universal Edge-Case Matrix: `650/650 PASS, 0 FAIL`
  - ZIP Byte-for-Byte Parity: `147/147` entries across `10` ZIPs, `0` mismatches (`core.autocrlf = false`)
  - Calibration Pack Verification: `PASS` (`0 SECURELOAD`, `FILEDIA` save/restore, `13/13` real command runs, `6/6` strict importer rejections)
  - Redistributable Benchmarks: `1,273/1,273 PASS, 0 FAIL` across `304` distinct repos (`0` public-safety violations)
  - Design Automation Local Mock: `4/4 PASS`
- **Exact Next Step (Hour 45 — Wave 11):**
  1. Continue deep DEV-80%-only mining of remaining `CMD_ERROR` (`1,006`), `LOAD_LISP_ERROR` (`327`), multi-command `(command ...)` chaining, DCL, ActiveX, and curve/command edge cases (`!e.heldOut` only), verify Autodesk docs, and add conformance Batch 83 (`2,880 -> 2,895+ PASS`).
  2. Run `iter-round5-h45-18251` to push strictly untouched Held-Out past **`66.0%`** toward **`66.3%+`**, rebuild packages, Browser QA Pass 45, local commit `"lab: hour 45, 12 of 13"`, and refresh `lab-hour.bundle`.
