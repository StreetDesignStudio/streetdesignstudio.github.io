# SDS AutoLISP Test Lab — Resume Checkpoint (Hour 47 / Round 5)

- **Branch:** `antigravity/autolisp-test-lab` (merged `origin/main` `a4684544` at `cb1a2d00`; `core.autocrlf = false`; local commits ONLY — never invoke `git push`)
- **Bundle:** `lab-hour.bundle` at repository root (listed in `.git/info/exclude`, generated from `origin/main..antigravity/autolisp-test-lab`)
- **Directive Items 1 & 2 (COMPLETE & VERIFIED):**
  - **Item 1:** 10 newly drawn crypto-random seeds (`939540, 281758, 717601, 299308, 535234, 328212, 899660, 218457, 812017, 570862`) = **`869/1040 (83.6%)`** average, lowest **`EASYWORKFLOW 56/80 (70.0%)`**, **`XRL 75/80 (93.8%)`**, **`XRLA 64/80 (80.0%)`**.
  - **Item 2:** `run-calibration.ps1` & `sds-calibrate.lsp` have `0 SECURELOAD` writes and full `FILEDIA` save/restore (normal exit, error handler, and across `_.OPEN` switches via `orig-filedia.txt`). `PASS (AutoCAD)` remains `NOT RUN`.
- **Directive Item 3 (Hour 47 Waves 13 / 13b Online Corpus Loop — NEW ALL-TIME HIGHS `66.1%` ALL & `66.1%` DEV PROVEN, `2,928/2,928` CONFORMANCE!):**
  - Diagnosed untouched DEV-80% slice `i % 5 === 4` (`!e.heldOut` strictly; held-out 20% untouched) and implemented genuine Autodesk-documented fixes:
    1. `database.mjs` & `xref.mjs`: Fixed `BLOCK` table DXF group code `1` (Xref path) to follow Autodesk's DXF Reference strictly — omitted on all local/non-Xref blocks in `ensureBlock()` and `entgetLisp()`, present only on true Xref blocks, and removed when `-XREF _B` (`bindXrefs`) converts an Xref into a local block (fixes `(if (not (assoc 1 (tblsearch "BLOCK" name))) ...)` across block-processing scripts).
    2. `commands.mjs`:
       - Upgraded `3DPOLY` to emit genuine Autodesk heavy 3D `POLYLINE` entities (`0="POLYLINE"`, `66=1`, `70 = 8 | (closed ? 1 : 0)`, `100="AcDb3dPolyline"`) with 3D `VERTEX` (`70=32`, full `(x y z)`) subentities and `SEQEND` (exact 3D `vla-get-Length`, `vla-GetBoundingBox`, `vla-Explode`, `MOVE`/`ROTATE`/`SCALE`/`MIRROR`/`AREA` audited), plus multi-point split-call retention across separate `(command ...)` calls.
       - Implemented transparent apostrophe command execution (`'_ZOOM`, `'_PAN`, `'_VIEW`, `'_SETVAR`, `'_OSNAP`, `'_ORTHO`, `'_GRID`, `'_SNAP`, `'_CAL`, `'_DIST`, `'_ID`, `'_REDRAW`, etc.) inside active split-call commands while preserving `session.activeCommand` and `CMDACTIVE=1`.
       - Added legacy AutoCAD `HANDLES` command.
    3. `builtins.mjs` & `activex.mjs`:
       - Implemented Autodesk's 11 official shipped `ai_utils.lsp` utility functions (`ai_sysvar`, `ai_undo_push`, `ai_undo_pop`, `ai_strtrim`, `ai_strltrim`, `ai_strrtrim`, `ai_abort`, `ai_return`, `ai_beep`, `ai_notrans`, `ai_ssget`).
       - Registered `SELECTONSCREEN` on `SELECTIONSET` in `vlax-method-applicable-p`.
    4. `eval-corpus.mjs`: Upgraded `ENTSEL` to two-stage prompt matching (own `req.prompt` matched first with parenthetical stripping, falling back to `recentPromptText` only when own prompt is generic — eliminating multi-prompt cross-talk; numeric `TEXT` prioritized on elevation/Z-reference prompts); gave survey `POINT`s realistic non-zero elevations (`Z=50.0`, `Z=55.0`); upgraded `GETSTRING` to return literal `<default>` strings on bracketed numeric prompts (unlocking `Angle.lsp`) and `'A'` on single-letter prompts (unlocking `ExportHomepass.lsp`).
  - **Full 18,251-File Corpus Results (`iter-round5-h47b-18251`, `882.7s`, EXIT 0, ZERO OOM):**
    - **ALL (`18,251`):** `Parsed=18,048 (98.9%) | Loaded=16,821 (92.2%, +2) | CmdsRun=10,022/13,579 (73.8%, +6) | OutcomesProven=8,972/13,579 (66.1%!! +5 in H47, +582 since H35)`
    - **DEV 80% (`14,596`):** `Parsed=14,437 (98.9%) | Loaded=13,462 (92.2%, +2) | CmdsRun=8,039/10,874 (73.9%, +7) | OutcomesProven=7,183/10,874 (66.1%!! +6 in H47)`
    - **UNTOUCHED HELD-OUT 20% (`3,655`):** `Parsed=3,611 (98.8%) | Loaded=3,359 (91.9%) | CmdsRun=1,983/2,705 (73.3%) | OutcomesProven=1,789/2,705 (66.1%, +99 since H35)`
- **Verification Snapshot:**
  - Autodesk Conformance: `2,928/2,928 PASS, 0 FAIL` (Batches 85/85b: `DeepIter2454`–`DeepIter2465`)
  - SDS 143 Corpus: `142/143 PASS`, `1` expected FAIL (`pre-root-migration/DYNBUILD.lsp`), `0 UNSUPPORTED`, `130/130` single commands PASS, `0` suite parity diffs
  - Universal Edge-Case Matrix: `650/650 PASS, 0 FAIL`
  - ZIP Byte-for-Byte Parity: `147/147` entries across `10` ZIPs, `0` mismatches (`core.autocrlf = false`)
  - Calibration Pack Verification: `PASS` (`0 SECURELOAD`, `FILEDIA` save/restore, `13/13` real command runs, `6/6` strict importer rejections)
  - Redistributable Benchmarks: `1,282/1,282 PASS, 0 FAIL` across `305` distinct repos (`0` public-safety violations)
  - Design Automation Local Mock: `4/4 PASS`
- **Exact Next Step (Hour 48 — Wave 14):**
  1. Mine remaining DEV-80% ActiveX/geometry/command/DCL edge cases (`!e.heldOut` only), verify Autodesk docs, and add conformance Batch 86 (`2,928 -> 2,945+ PASS`).
  2. Run `iter-round5-h48-18251` to push ALL proven outcomes past **`9,000+`** and untouched held-out past **`1,795+/2,705 (66.4%+)`**, rebuild packages, Browser QA Pass 48, local commit `"lab: hour 48, 12 of 13"`, and refresh `lab-hour.bundle`.
