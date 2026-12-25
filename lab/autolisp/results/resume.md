# SDS AutoLISP Test Lab — Resume Checkpoint (Hour 46 / Round 5)

- **Branch:** `antigravity/autolisp-test-lab` (merged `origin/main` `a4684544` at `cb1a2d00`; `core.autocrlf = false`; local commits ONLY — never invoke `git push`)
- **Bundle:** `lab-hour.bundle` at repository root (listed in `.git/info/exclude`, generated from `origin/main..antigravity/autolisp-test-lab`)
- **Directive Items 1 & 2 (COMPLETE & VERIFIED):**
  - **Item 1:** 10 newly drawn crypto-random seeds (`939540, 281758, 717601, 299308, 535234, 328212, 899660, 218457, 812017, 570862`) = **`869/1040 (83.6%)`** average, lowest **`EASYWORKFLOW 56/80 (70.0%)`**, **`XRL 75/80 (93.8%)`**, **`XRLA 64/80 (80.0%)`**.
  - **Item 2:** `run-calibration.ps1` & `sds-calibrate.lsp` have `0 SECURELOAD` writes and full `FILEDIA` save/restore (normal exit, error handler, and across `_.OPEN` switches via `orig-filedia.txt`). `PASS (AutoCAD)` remains `NOT RUN`.
- **Directive Item 3 (Hour 46 Waves 12 / 12b Online Corpus Loop — MILESTONE: SMASHED `+100` UNTOUCHED HELD-OUT FILES SINCE HOUR 35 -> `1,790/2,705 = 66.2%`!):**
  - Diagnosed remaining DEV-80% slices (`!e.heldOut` strictly; held-out 20% untouched) and implemented genuine Autodesk-documented fixes:
    1. `database.mjs`: Added official AutoCAD OLE system variables `OLEQUALITY: 3`, `OLEHIDE: 0`, `OLESTARTUP: 0` (`510` stored sysvars).
    2. `commands.mjs`:
       - Implemented 0-arg split-call classic `DIM` mode (`(command "_.DIM") (command "DIAMETER" ...) (command "EXIT")` with `CMDACTIVE=1` retention & zero-arg cancel) and completed `DIM`/`DIM1` subcommands (`DIA`/`DIAMETER`, `RAD`/`RADIUS`, `ORD`/`ORDINATE`, `CEN`/`CENTER`, `SAV`/`SAVE`, `RES`/`RESTORE`, `UP`/`UPDATE`, `CON`/`CONTINUE`, `BAS`/`BASELINE`).
       - Restricted `CONVERTPOLY "L"` to heavy 2D `POLYLINE` entities only (`(70 & (8|16|64)) === 0`) per Autodesk docs so 3D `POLYLINE`s (`70=8`, `AcDb3dPolyline`) are preserved untouched (unlocked `Convert2DPolylineTo3D.LSP`).
       - Completed `QDIM` continuous/baseline/ordinate `DIMENSION` emission with DXF `11` text midpoint and bit-32 unique-block flag (`38`/`102`/`32`).
       - Added official Autodesk Geometry Calculator `CAL` math functions `tang(deg)`, `sqr(x)`, and `exp10(x)`.
    3. `eval-corpus.mjs` & `redistributable/`:
       - Enriched `createRichCorpusDb()` with distinct secondary block `LIGHT-POLE`, genuine 2-level nested block assembly (`SIGN-ASSEMBLY` -> `SIGN-HEAD` -> `LINE` with 4-element `nentselp` nested pick), and Autodesk-accurate `DIMENSION` DXF `11` midpoint + bit-32 flag (`70 |= 32`).
       - Upgraded `ENTSEL` with word-bounded block matcher (`\b(?:block|blocks|insert|...)\b`, fixing `"non-self-inserting polygon"` in `geometric_centroid.lsp`), multi-block rotation across all unlocked `INSERT`s (attributed first unless `/\battrib/i`), pure `TEXT` ordered ahead of `MTEXT` (`entRepCap=4`), and `/3d\s*poly|3dpoly/i` before generic `/poly/`.
       - Upgraded `GETSTRING` for plural `layers?`, `layout|tab`, `block name`, and entity `handle` prompts.
       - Fixed noon-clock flakiness in `test-redistributable.mjs` via deterministic `db.clockMs` (`2026-12-23T14:30:00`, isolating third-party `DATETIME.LSP`'s missing `(= HRS 12)` branch) and promoted `vganjali_PolyHatch__Poly_Hatch.lsp` (`Apache-2.0`) -> **`1,282/1,282 PASS, 0 FAIL`** across `305` distinct repos.
  - **Full 18,251-File Corpus Results (`iter-round5-h46-18251`, `1001.1s`, EXIT 0, ZERO OOM):**
    - **ALL (`18,251`):** `Parsed=18,048 (98.9%) | Loaded=16,819 (92.2%) | CmdsRun=10,016/13,577 (73.8%, +1) | OutcomesProven=8,967/13,577 (66.0%, +5 in H46, +577 since H35)`
    - **DEV 80% (`14,596`):** `Parsed=14,437 (98.9%) | Loaded=13,460 (92.2%) | CmdsRun=8,032/10,872 (73.9%, +1) | OutcomesProven=7,177/10,872 (66.0%, +4 in H46)`
    - **UNTOUCHED HELD-OUT 20% (`3,655`):** `Parsed=3,611 (98.8%) | Loaded=3,359 (91.9%) | CmdsRun=1,984/2,705 (73.3%) | OutcomesProven=1,790/2,705 (66.2%!! +1 in H46, +100 since H35!)`
- **Verification Snapshot:**
  - Autodesk Conformance: `2,916/2,916 PASS, 0 FAIL` (Batches 84/84b: `DeepIter2440`–`DeepIter2453`)
  - SDS 143 Corpus: `142/143 PASS`, `1` expected FAIL (`pre-root-migration/DYNBUILD.lsp`), `0 UNSUPPORTED`, `130/130` single commands PASS, `0` suite parity diffs
  - Universal Edge-Case Matrix: `650/650 PASS, 0 FAIL`
  - ZIP Byte-for-Byte Parity: `147/147` entries across `10` ZIPs, `0` mismatches (`core.autocrlf = false`)
  - Calibration Pack Verification: `PASS` (`0 SECURELOAD`, `FILEDIA` save/restore, `13/13` real command runs, `6/6` strict importer rejections)
  - Redistributable Benchmarks: `1,282/1,282 PASS, 0 FAIL` across `305` distinct repos (`0` public-safety violations)
  - Design Automation Local Mock: `4/4 PASS`
- **Exact Next Step (Hour 47 — Wave 13):**
  1. Deep-mine remaining DEV-80% `CMD_ERROR` / `LOAD_LISP_ERROR` / `CMD_STEP_LIMIT` / `UNPROVEN` clusters (`!e.heldOut` only), verify Autodesk docs, and add conformance Batch 85 (`2,916 -> 2,930+ PASS`).
  2. Run `iter-round5-h47-18251` to push untouched held-out past **`1,795+/2,705 (66.4%+)`**, rebuild packages, Browser QA Pass 47, local commit `"lab: hour 47, 12 of 13"`, and refresh `lab-hour.bundle`.
