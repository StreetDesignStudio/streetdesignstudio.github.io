# DWG and DXF Codec Evaluation

## Candidates Evaluated

| Engine / Tool | License | Runtime | DWG Read | DWG Write | Dynamic Block Eval Graph | Decision |
|---|---|---|---|---|---|---|
| **ODA File Converter** | Proprietary freeware (redistribution, cloud embedding, and third-party bundling prohibited without paid ODA membership) | Native desktop binary only (Windows/macOS/Linux) | R12-R2018 | R12-R2018 | Preserved internally | **Rejected** — proprietary license conflicts with static browser/GitHub Actions/public repo requirements and prohibits paid or bundled redistribution. |
| **GNU LibreDWG (`@mlightcad/libredwg-web` v0.10.0 WASM)** | **GPL-3.0** | Node.js + Browser WebAssembly | R13-R2018 (`AC1012`-`AC1032`) | DXF write only (`dwg_write_dxf`); standard WASM build omits `dwg_write_file` | Partial (reads raw objects, no high-level EvalGraph API) | **Adopted as independent cross-validator** (dev/test verification in Node; keeps GPL-3.0 out of the static browser bundle). |
| **GNU LibreDWG CLI (`dwgread`/`dwgwrite`/`dxf2dwg`)** | **GPL-3.0** | Native OS binaries | R13-R2018 | Experimental R2000 write | Partial | **Rejected for runtime** — requires native platform binaries; cannot run in a static browser page or browser Web Worker. |
| **`@node-projects/acad-ts` v3.10.0** (TypeScript port of ACadSharp) | **MIT** | Pure ES module (Node.js + Browser Web Worker, single 1.27 MB zero-dependency bundle `lab/autolisp/vendor/acad-ts.min.js`) | R11-R2018 (`AC1009`-`AC1032`) | Real binary DWG (`AC1009`-`AC1032`) + ASCII/Binary DXF | **Full native read** of `ACAD_ENHANCEDBLOCK` `EvaluationGraph` (`BlockVisibilityParameter`, `BlockLinearParameter`, `BlockRotationParameter`, `BlockFlipParameter`, `BlockMoveAction`, `BlockRotateAction`, `BlockFlipAction`, `BlockStretchAction`, `BlockArrayAction`, `BlockScaleAction`, grips & visibility states) | **Chosen primary DWG/DXF codec** — MIT license, works identically offline in Node and browser static hosting, reads 122/122 repo dynamic DWGs and writes real binary `AC1015` DWGs verified with error code 0 by GNU LibreDWG. |

## Empirical Benchmark Against Repository Reference DWGs

Run via `lab/autolisp/scripts/verify-dwg-codec.mjs` and repository scan:

1. **`build-kit/dynamic/DYNAMIC-SOURCE.dwg` (`AC1032` / AutoCAD 2018, 665 KB):**
   - `@node-projects/acad-ts`: parsed cleanly — **652** model space entities, **262** block records, **14** layers, **49/49** `DYN_FAMILIES` XRecords (`F000`..`F048`) with exact DXF group codes and 3D coordinates. (4 harmless warnings for AutoCAD 2018 `ACDBDETAILVIEWSTYLE`/`ACDBSECTIONVIEWSTYLE` dictionary objects.)
   - `@mlightcad/libredwg-web`: parsed cleanly — **652** entities, **262** block records, **14** layers, `dwg_write_dxf` produced 3.13 MB ASCII DXF containing `DYN_FAMILIES` and all XRecords.
2. **All 122 `*DYN*.dwg` files across `public/` (including all `public/blocklab/dwg/DYNBLK-*.dwg`):**
   - `@node-projects/acad-ts`: **122/122 parsed** with 0 errors; **121/122** exposed native `ACAD_ENHANCEDBLOCK` `EvaluationGraph` nodes (104 `BlockVisibilityParameter`, 52 `BlockLinearParameter`, 50 `BlockRotationParameter`, 34 `BlockFlipParameter`, 51 `BlockRotationAction`, 35 `BlockFlipAction`, 31 `BlockStretchAction`, 11 `BlockArrayAction`, 29 `BlockScaleAction`, 3 `BlockMoveAction`, 1 `BlockLookupAction`).
   - `@mlightcad/libredwg-web`: **122/122 parsed** cleanly.
3. **Real Binary DWG Write + Cross-Engine Round-Trip (`exportDwg` -> `importDwg` + LibreDWG):**
   - Default output format: **`AC1015` (AutoCAD R2000)** binary DWG.
   - Cross-check on `LINE`, `CIRCLE`, `LWPOLYLINE` (with bulge), `INSERT` + `BLOCK`, `LAYER`, `XRECORD`, and `DYNBLK-ARROW-LT.dwg`:
     - Both `@node-projects/acad-ts` AND GNU LibreDWG read every exported `AC1015` DWG back with **error code 0** and matching entity counts.
     - Note: exporting as `AC1018`/`AC1024`/`AC1032` is also readable by both engines, though LibreDWG logs warning bit `64` (`DWG_ERR_VALUEOUTOFBOUNDS`) on newer header fields; `AC1015` achieves **error code 0** in LibreDWG and opens natively in every AutoCAD release from 2000 through 2026.

## Known Round-Trip Losses (Reported Honestly)

When exporting a `DrawingDatabase` to binary `.dwg` via `exportDwg` and re-importing:

1. **Native `ACAD_ENHANCEDBLOCK` binary object stream:** `@node-projects/acad-ts` **reads** AutoCAD's native `ACAD_ENHANCEDBLOCK` `EvaluationGraph` from existing AutoCAD DWGs, but its `DwgWriter` does not yet serialize `AcDbEvalGraph` binary class objects back into the DWG object stream. To preserve lossless emulator-to-emulator round-trips (including `WBLOCK`, `ObjectDBX`, and `BSAVE`), `exportDwg` serializes the full evaluation graph into standard `XRecord` entries under the root dictionary key `SDS_DYNBLOCK_EVAL`, which round-trips cleanly in `AC1015` through both `acad-ts` and LibreDWG. Native AutoCAD will open the written DWG geometry and blocks cleanly, while native AutoCAD dynamic grips on newly authored blocks require real AutoCAD `BEDIT` (tracked in the separate `PASS (AutoCAD)` column and verified via the Calibration Pack).
2. **`HATCH` pattern fill internals:** Hatch boundary loops are written as closed `LWPOLYLINE` boundaries on `exportDwg` (`AC1015`), so hatch pattern scale/angle metadata is lost on binary DWG export (preserved in ASCII DXF export).
3. **`MULTILEADER` and complex `DIMENSION` styles:** Exported as `LINE` fallback geometry in `AC1015` binary DWG (full DXF group codes preserved in ASCII DXF export).
4. **AutoCAD 2018+ `ACDBDETAILVIEWSTYLE`, `ACDBSECTIONVIEWSTYLE`, and associative network objects (`ASSOCNETWORK`):** Read as unknown non-graphical objects on import and omitted on re-export; they do not affect 2D plan geometry, blocks, layers, or `DYN_FAMILIES` XRecords.
5. **Entity handles on newly written DWGs:** `DwgWriter` assigns fresh valid sequential handles on export; handle references inside `SDS_DYNBLOCK_EVAL` should be resolved by block entity index or remapped handle on re-import.
