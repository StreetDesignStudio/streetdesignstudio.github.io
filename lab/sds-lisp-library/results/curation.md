# SDS Public AutoLISP Library — Street-Design Curation Report (`CURATED_R1`)

Generated: 2026-12-25T23:23:08.006Z

## Summary

- **Total curated tools:** **560** across **16** street-design workflow jobs (minimum target: 500)
- **By source type:** `SDS` = 130, `SAVED` (open-source hosted) = 89, `DIRECT` = 281 (115 direct author-site `.lsp` links on `www.lee-mac.com` + 166 commit-SHA-pinned GitHub/GitLab raw), `RECREATE` = 60 (24 Batch 1 clean-room written + 36 `GAP` slots queued for clean-room plain-AutoLISP builds)
- **Capability flags across curated tools:** `usesVla` = 380, `usesDcl` = 33, `usesReactors` = 5, `usesDynamicBlockProps` = 46, `usesCommandCalls` = 221, `usesExpressTools` = 0
- **Corpus reconciliation (zero files deleted from laptop):** 18,467 community files scanned = 370 picked + 18,097 recorded in laptop-only `data/removed.json`.

## Counts per Job (16 Street-Design Workflow Jobs)

| # | Job | Total | SDS | SAVED | DIRECT | RECREATE (Batch 1) | GAP |
|---:|---|---:|---:|---:|---:|---:|---:|
| 1 | Clean a received drawing | **38** | 4 | 7 | 23 | 2 | 2 |
| 2 | Place base and images | **26** | 8 | 5 | 9 | 3 | 1 |
| 3 | Xrefs | **10** | 3 | 0 | 4 | 1 | 2 |
| 4 | Layers | **57** | 9 | 11 | 31 | 4 | 2 |
| 5 | Select | **37** | 33 | 1 | 2 | 1 | 0 |
| 6 | Edit linework | **106** | 23 | 21 | 58 | 4 | 0 |
| 7 | Stationing without Civil 3D | **7** | 0 | 2 | 3 | 0 | 2 |
| 8 | Striping and curbs | **16** | 6 | 1 | 1 | 0 | 8 |
| 9 | Signs and blocks | **77** | 9 | 9 | 53 | 3 | 3 |
| 10 | Signal plans | **5** | 0 | 0 | 0 | 0 | 5 |
| 11 | Text and callouts | **79** | 15 | 12 | 50 | 2 | 0 |
| 12 | Dimensions | **23** | 8 | 3 | 9 | 2 | 1 |
| 13 | Sheets and viewports | **37** | 8 | 5 | 21 | 1 | 2 |
| 14 | Plot and export | **12** | 2 | 2 | 7 | 0 | 1 |
| 15 | Quantities | **22** | 1 | 10 | 8 | 1 | 2 |
| 16 | Check | **8** | 1 | 0 | 2 | 0 | 5 |

## Counts per Removal Rule (`a`–`g`)

| Rule | Description | Files Removed |
|:---:|---|---:|
| `a` | Civil 3D, Land Desktop, Softdesk, Map 3D, Architecture, Mechanical, Electrical, Plant, ARX/DLL, or non-standard Express Tools | 867 |
| `b` | Other industries (structural steel, rebar, HVAC, plumbing/piping/sewer, building electrical, architecture/doors/stairs, CNC/3D solids, irrigation, company standards) | 375 |
| `c` | Survey-office tools not used on street plans (TIN/terrain, contours, traverse closure, field books, earthwork, GIS exports) | 101 |
| `d` | Not tools (0-command helper libraries, startup/menus, tests, demos, games, fractals, Lee Mac developer libraries, shortcut packs) | 4,563 |
| `e` | Personal or office-specific (hard-coded paths/UNC/phones, OS shell/registry calls, rigid templates, no usable download) | 640 |
| `f` | Not usable in English, parser/emulator FAIL or UNSUPPORTED, or trivial built-in AutoCAD wrapper with no real gain | 6,319 |
| `g` | Duplicates, alternate versions, unauthorized Lee Mac third-party mirrors, or lower-ranked files superseded by curated picks | 5,232 |
| **Total** | **Recorded in laptop-only `data/removed.json` (nothing deleted)** | **18,097** |

## GAP List (36 Priority Street-Design Functions Scheduled for Clean-Room Plain-AutoLISP SDS Build)

| # | Job | Planned SDS Command | Function | Why GAP |
|---:|---|---|---|---|
| 1 | 1. Clean a received drawing | `SDSFIXUNIT` | Fix drawing insertion units and measurement settings | Priority street-design workflow function with no strong plain-AutoLISP open-source candidate passing all checks; marked GAP for clean-room SDS plain-AutoLISP build. |
| 2 | 1. Clean a received drawing | `SDSXDATASTRIP` | Strip leftover third-party XData from entities | Priority street-design workflow function with no strong plain-AutoLISP open-source candidate passing all checks; marked GAP for clean-room SDS plain-AutoLISP build. |
| 3 | 2. Place base and images | `SDSSTPLANE` | Transform base drawing between local and State Plane coordinates | Priority street-design workflow function with no strong plain-AutoLISP open-source candidate passing all checks; marked GAP for clean-room SDS plain-AutoLISP build. |
| 4 | 3. Xrefs | `SDSXBIND` | Bind all loaded Xrefs cleanly as Insert for submittal | Priority street-design workflow function with no strong plain-AutoLISP open-source candidate passing all checks; marked GAP for clean-room SDS plain-AutoLISP build. |
| 5 | 3. Xrefs | `SDSXREPATH` | Repair Xref paths (convert absolute paths to relative or new folder) | Priority street-design workflow function with no strong plain-AutoLISP open-source candidate passing all checks; marked GAP for clean-room SDS plain-AutoLISP build. |
| 6 | 4. Layers | `SDSLAYMRG` | Merge selected layers into a target layer and purge empty sources | Priority street-design workflow function with no strong plain-AutoLISP open-source candidate passing all checks; marked GAP for clean-room SDS plain-AutoLISP build. |
| 7 | 4. Layers | `SDSLAYXLT` | Translate drawing layers to agency standard names from a user CSV table | Priority street-design workflow function with no strong plain-AutoLISP open-source candidate passing all checks; marked GAP for clean-room SDS plain-AutoLISP build. |
| 8 | 7. Stationing without Civil 3D | `SDSSTAOFF` | Read and label station and offset along a centerline polyline | Priority street-design workflow function with no strong plain-AutoLISP open-source candidate passing all checks; marked GAP for clean-room SDS plain-AutoLISP build. |
| 9 | 7. Stationing without Civil 3D | `SDSSTASEG` | Compute station-to-station distance table between picked points on a curve | Priority street-design workflow function with no strong plain-AutoLISP open-source candidate passing all checks; marked GAP for clean-room SDS plain-AutoLISP build. |
| 10 | 8. Striping and curbs | `SDSARWPLC` | Place pavement arrows and word legends by offset along a lane curve | Priority street-design workflow function with no strong plain-AutoLISP open-source candidate passing all checks; marked GAP for clean-room SDS plain-AutoLISP build. |
| 11 | 8. Striping and curbs | `SDSBIKEBUF` | Draw buffered bike lane pair with diagonal buffer chevron/hatch ticks | Priority street-design workflow function with no strong plain-AutoLISP open-source candidate passing all checks; marked GAP for clean-room SDS plain-AutoLISP build. |
| 12 | 8. Striping and curbs | `SDSBUSTOP` | Lay out bus stop curb zone with entry/exit tapers and lane markings | Priority street-design workflow function with no strong plain-AutoLISP open-source candidate passing all checks; marked GAP for clean-room SDS plain-AutoLISP build. |
| 13 | 8. Striping and curbs | `SDSCURBR` | Build tangent curb return arc with radius label between two curb lines | Priority street-design workflow function with no strong plain-AutoLISP open-source candidate passing all checks; marked GAP for clean-room SDS plain-AutoLISP build. |
| 14 | 8. Striping and curbs | `SDSLANE` | Draw parallel lane lines by cumulative offsets from centerline | Priority street-design workflow function with no strong plain-AutoLISP open-source candidate passing all checks; marked GAP for clean-room SDS plain-AutoLISP build. |
| 15 | 8. Striping and curbs | `SDSPSTALL` | Lay out parallel, perpendicular, or angled on-street parking stalls | Priority street-design workflow function with no strong plain-AutoLISP open-source candidate passing all checks; marked GAP for clean-room SDS plain-AutoLISP build. |
| 16 | 8. Striping and curbs | `SDSSTOPBAR` | Draw perpendicular stop bar with crosswalk setback along approach | Priority street-design workflow function with no strong plain-AutoLISP open-source candidate passing all checks; marked GAP for clean-room SDS plain-AutoLISP build. |
| 17 | 8. Striping and curbs | `SDSXWALK` | Draw continental / ladder crosswalk bars between two curb edges | Priority street-design workflow function with no strong plain-AutoLISP open-source candidate passing all checks; marked GAP for clean-room SDS plain-AutoLISP build. |
| 18 | 9. Signs and blocks | `SDSPLCPATH` | Place sign or bollard blocks at uniform intervals along a curve | Priority street-design workflow function with no strong plain-AutoLISP open-source candidate passing all checks; marked GAP for clean-room SDS plain-AutoLISP build. |
| 19 | 9. Signs and blocks | `SDSSIGNLBL` | Place street sign post symbol with MUTCD code callout and leader | Priority street-design workflow function with no strong plain-AutoLISP open-source candidate passing all checks; marked GAP for clean-room SDS plain-AutoLISP build. |
| 20 | 9. Signs and blocks | `SDSSIGNSCH` | Build MUTCD sign schedule and quantity count table from sign blocks | Priority street-design workflow function with no strong plain-AutoLISP open-source candidate passing all checks; marked GAP for clean-room SDS plain-AutoLISP build. |
| 21 | 10. Signal plans | `SDSCONDSCH` | Generate traffic signal conductor schedule table from conduit labels | Priority street-design workflow function with no strong plain-AutoLISP open-source candidate passing all checks; marked GAP for clean-room SDS plain-AutoLISP build. |
| 22 | 10. Signal plans | `SDSCONDUIT` | Draw traffic signal conduit run with size/fill callout label | Priority street-design workflow function with no strong plain-AutoLISP open-source candidate passing all checks; marked GAP for clean-room SDS plain-AutoLISP build. |
| 23 | 10. Signal plans | `SDSDETLOOP` | Draw inductive detector loop / video detection zone along a lane | Priority street-design workflow function with no strong plain-AutoLISP open-source candidate passing all checks; marked GAP for clean-room SDS plain-AutoLISP build. |
| 24 | 10. Signal plans | `SDSPOLESCH` | Build traffic signal pole and mast-arm schedule from pole blocks | Priority street-design workflow function with no strong plain-AutoLISP open-source candidate passing all checks; marked GAP for clean-room SDS plain-AutoLISP build. |
| 25 | 10. Signal plans | `SDSSIGEQ` | Auto-number traffic signal equipment (poles, pull boxes, cabinets, heads) | Priority street-design workflow function with no strong plain-AutoLISP open-source candidate passing all checks; marked GAP for clean-room SDS plain-AutoLISP build. |
| 26 | 12. Dimensions | `SDSLWDIM` | Dimension lane-width chain across a street cross-section line | Priority street-design workflow function with no strong plain-AutoLISP open-source candidate passing all checks; marked GAP for clean-room SDS plain-AutoLISP build. |
| 27 | 13. Sheets and viewports | `SDSMATCHLN` | Draw street-plan match line with adjoining sheet callout labels | Priority street-design workflow function with no strong plain-AutoLISP open-source candidate passing all checks; marked GAP for clean-room SDS plain-AutoLISP build. |
| 28 | 13. Sheets and viewports | `SDSVPTWIST` | Rotate Paper Space viewport view twist to match street angle | Priority street-design workflow function with no strong plain-AutoLISP open-source candidate passing all checks; marked GAP for clean-room SDS plain-AutoLISP build. |
| 29 | 14. Plot and export | `SDSPGSETUP` | Copy active layout page setup (plotter, paper size, CTB) to all layouts | Priority street-design workflow function with no strong plain-AutoLISP open-source candidate passing all checks; marked GAP for clean-room SDS plain-AutoLISP build. |
| 30 | 15. Quantities | `SDSQRYBLK` | Export block and attribute quantity schedule to CSV | Priority street-design workflow function with no strong plain-AutoLISP open-source candidate passing all checks; marked GAP for clean-room SDS plain-AutoLISP build. |
| 31 | 15. Quantities | `SDSQRYLAY` | Summarize total curve length and closed area by layer to CSV | Priority street-design workflow function with no strong plain-AutoLISP open-source candidate passing all checks; marked GAP for clean-room SDS plain-AutoLISP build. |
| 32 | 16. Check | `SDSFLGDIM` | Flag and select dimensions with manual text overrides | Priority street-design workflow function with no strong plain-AutoLISP open-source candidate passing all checks; marked GAP for clean-room SDS plain-AutoLISP build. |
| 33 | 16. Check | `SDSMISREF` | Check for missing fonts, unloaded Xrefs, and unresolved paths | Priority street-design workflow function with no strong plain-AutoLISP open-source candidate passing all checks; marked GAP for clean-room SDS plain-AutoLISP build. |
| 34 | 16. Check | `SDSOFFLAY` | Audit off-layer objects (geometry left on Layer 0 or Defpoints) | Priority street-design workflow function with no strong plain-AutoLISP open-source candidate passing all checks; marked GAP for clean-room SDS plain-AutoLISP build. |
| 35 | 16. Check | `SDSOUTSHT` | Find Paper Space objects extending outside the sheet border | Priority street-design workflow function with no strong plain-AutoLISP open-source candidate passing all checks; marked GAP for clean-room SDS plain-AutoLISP build. |
| 36 | 16. Check | `SDSTXTOVL` | Detect overlapping TEXT and MTEXT callouts before plotting | Priority street-design workflow function with no strong plain-AutoLISP open-source candidate passing all checks; marked GAP for clean-room SDS plain-AutoLISP build. |

## 100 Random Removed Files for Review (Seed 20261225)

| # | ID | File | Rule | Reason |
|---:|---|---|:---:|---|
| 1 | `3a92985766b1c832` | `example-usage.lsp` | `d` | Not a standalone drafting tool (example-usage.lsp is a startup, menu, library, test, demo, or game script) |
| 2 | `06dea6dc28c000bb` | `C3D-Label-ActiveX.lsp` | `a` | References Civil 3D Aecc* COM/ActiveX objects |
| 3 | `31ba7e6c716731b9` | `03_B2_ElevFill_Occluded.lsp` | `d` | Defines no standalone C:* command (helper library, config, or fragment) |
| 4 | `d48aacf236e40860` | `GRCOPY9.LSP` | `d` | Defines no standalone C:* command (helper library, config, or fragment) |
| 5 | `ebf0c3a750f7e1ad` | `inspect-template.lsp` | `d` | Defines no standalone C:* command (helper library, config, or fragment) |
| 6 | `538a0a4a1dbd6f1e` | `gp_Core.lsp` | `d` | Defines no standalone C:* command (helper library, config, or fragment) |
| 7 | `2aeff597940d5daf` | `eplisp-edit-tools.lsp` | `f` | Prompts or interface text use a non-Latin script (not usable in English) |
| 8 | `d63dd64b568e8f4a` | `ED_EDN.lsp` | `f` | Prompts or interface text use a non-Latin script (not usable in English) |
| 9 | `bf26f72460d8d061` | `04.6_确认应用.lsp` | `f` | Prompts or interface text use a non-Latin script (not usable in English) |
| 10 | `c9599c48e1118a92` | `agancal.lsp` | `f` | Prompts or interface text use a non-Latin script (not usable in English) |
| 11 | `f5c09a50238c810d` | `40-labels.lsp` | `f` | Prompts or interface text use a non-Latin script (not usable in English) |
| 12 | `dc734e8031d233e2` | `TEF-ATC_AS_and_Conversion_Script3.lsp` | `g` | Duplicate, alternate version, or lower-ranked routine superseded by curated picks across the 16 street-design jobs |
| 13 | `8a1d306919f49132` | `gli.lsp` | `g` | Duplicate, alternate version, or lower-ranked routine superseded by curated picks across the 16 street-design jobs |
| 14 | `75d7fd7334fdb991` | `catenary.lsp` | `f` | Broken in AutoLISP parser (Parse error: Unterminated string literal) |
| 15 | `afd39324915b4477` | `PRO37.LSP` | `f` | Did not PASS in AutoLISP emulator (UNSUPPORTED: Needs COMMAND:VSLIDE (Binary .sld slide rendering via VSLIDE is not supported in emulator)) |
| 16 | `cb53ecab1834e11b` | `AUTO-0331.lsp` | `g` | Duplicate, alternate version, or lower-ranked routine superseded by curated picks across the 16 street-design jobs |
| 17 | `d24308e7dfe73b22` | `HV-ApllyGroundingHV-Standards_GNDHV-STD.lsp` | `f` | Did not PASS in AutoLISP emulator (UNSUPPORTED: Needs FUNCTION:LOAD:DESCRIPTIONLOG (AutoLISP function "LOAD:DESCRIPTIONLOG" is not defined/implemented)) |
| 18 | `5b5a316d3bfc26f4` | `probe-object-reactor-2.lsp` | `d` | Defines no standalone C:* command (helper library, config, or fragment) |
| 19 | `4fe5a3c700d613c9` | `PLOTA1.LSP` | `f` | Prompts or interface text use a non-Latin script (not usable in English) |
| 20 | `ca70c405d949118b` | `No2.lsp` | `f` | User prompts contain non-English accented wording |
| 21 | `d34d525aefecd0ea` | `tt-migration.lsp` | `a` | Requires third-party CAD vertical add-on |
| 22 | `e389c9c988a17c32` | `alc-count.lsp` | `d` | Defines no standalone C:* command (helper library, config, or fragment) |
| 23 | `64f2b4324cb91628` | `chs single 1.lsp` | `g` | Duplicate, alternate version, or lower-ranked routine superseded by curated picks across the 16 street-design jobs |
| 24 | `6bd387429bbab963` | `K_Puntos.lsp` | `d` | Defines no standalone C:* command (helper library, config, or fragment) |
| 25 | `2b76943256752467` | `intercambio excel.lsp` | `f` | Prompts or identifiers are in a non-English language |
| 26 | `7a5de0f68ae01253` | `PLW.LSP` | `f` | Did not PASS in AutoLISP emulator (UNSUPPORTED: Needs FUNCTION:CMD (AutoLISP function "CMD" is not defined/implemented)) |
| 27 | `b2998544ddea6d5c` | `Modif_mappe_Cadastral_DBX.lsp` | `f` | Prompts or identifiers are in a non-English language |
| 28 | `ed89637ad05c088d` | `saveas_existing.lsp` | `d` | Defines no standalone C:* command (helper library, config, or fragment) |
| 29 | `857f68b97148d029` | `Purge-Point.lsp` | `e` | No usable open-source licence or commit-pinned direct download address |
| 30 | `8455174291733e02` | `gerg.lsp` | `f` | Did not PASS in AutoLISP emulator (UNSUPPORTED: Needs COMMAND:MAPCLEAN (AutoCAD native command "MAPCLEAN" is not implemented in emulator)) |
| 31 | `09f9979da5c56cbe` | `layer-clean.lsp` | `g` | Duplicate, alternate version, or lower-ranked routine superseded by curated picks across the 16 street-design jobs |
| 32 | `749c24ca5c276f57` | `b18.lsp` | `g` | Duplicate, alternate version, or lower-ranked routine superseded by curated picks across the 16 street-design jobs |
| 33 | `8119f78c4e875adb` | `BCTIC.LSP` | `a` | Part of Civil 3D / vertical repository (barrelvoyage410/CIVIL3D-CUSTOM-PROGRAM-COLLECTION) |
| 34 | `b17aaf1bdef1ab3b` | `cMBETWEEN.lsp` | `g` | Duplicate, alternate version, or lower-ranked routine superseded by curated picks across the 16 street-design jobs |
| 35 | `45e0fdcd574727e1` | `CNL_ConnectLines.lsp` | `g` | Duplicate, alternate version, or lower-ranked routine superseded by curated picks across the 16 street-design jobs |
| 36 | `d9bca626abdea7f3` | `plottablelist.lsp` | `d` | Defines no standalone C:* command (helper library, config, or fragment) |
| 37 | `f70014e81e1c5260` | `Crear Capa (CREARCAPA).lsp` | `f` | Prompts or identifiers are in a non-English language |
| 38 | `2c231dc1204952cf` | `HDSTAT_StatisticsExport.lsp` | `f` | Prompts or interface text use a non-Latin script (not usable in English) |
| 39 | `ea343ba57f7fd3a6` | `CHB10.LSP` | `g` | Duplicate, alternate version, or lower-ranked routine superseded by curated picks across the 16 street-design jobs |
| 40 | `0e312c997fd942aa` | `Utility.lsp` | `g` | Duplicate, alternate version, or lower-ranked routine superseded by curated picks across the 16 street-design jobs |
| 41 | `f436be7121b0a8f7` | `Title block when Gstarcad start.lsp` | `g` | Duplicate, alternate version, or lower-ranked routine superseded by curated picks across the 16 street-design jobs |
| 42 | `eb9a0c31146736ff` | `swagzr.LSP` | `f` | Did not PASS in AutoLISP emulator (FAIL: Runtime error: sslength: bad argument type) |
| 43 | `f3e9b748bc179be5` | `(H)avertext(平均多单行文字的间距）.lsp` | `g` | Duplicate, alternate version, or lower-ranked routine superseded by curated picks across the 16 street-design jobs |
| 44 | `68acb429a4c7a965` | `4bar.lsp` | `f` | Did not PASS in AutoLISP emulator (FAIL: Load error: LOAD failed: "util-ta-wade.lsp" not found in virtual filesystem) |
| 45 | `24ea6f833642270f` | `armhandlers_plo4a_1.0.LSP` | `f` | Did not PASS in AutoLISP emulator (FAIL: Runtime error: Key not found (layer "1K_arm_koti_y" does not exist)) |
| 46 | `d22819122bcf2270` | `ai-generated-autolisp-what-breaks-1.lsp` | `f` | Did not PASS in AutoLISP emulator (FAIL: Command finished without a verifiable drawing, table, file, or output change (or left undo/CMDECHO unrestored).) |
| 47 | `28142d12fb1f9b0b` | `NUMERAR.LSP` | `f` | Prompts or identifiers are in a non-English language |
| 48 | `20e21c3465c55dec` | `STRLay.lsp` | `g` | Duplicate, alternate version, or lower-ranked routine superseded by curated picks across the 16 street-design jobs |
| 49 | `f7ab0c2c76b0144f` | `AUTO-0240.lsp` | `g` | Duplicate, alternate version, or lower-ranked routine superseded by curated picks across the 16 street-design jobs |
| 50 | `b6889a243c5cf572` | `ManholeScheduleDiagram.lsp` | `f` | Did not PASS in AutoLISP emulator (UNSUPPORTED: Needs FUNCTION:DT:SETTEXT (AutoLISP function "DT:SETTEXT" is not defined/implemented)) |
| 51 | `23ae3b67bf668e34` | `zoom.lsp` | `f` | Trivial 5-line wrapper around a built-in AutoCAD command with no real workflow gain |
| 52 | `e1261686044d2997` | `obszar_papieru.lsp` | `g` | Duplicate, alternate version, or lower-ranked routine superseded by curated picks across the 16 street-design jobs |
| 53 | `b6bb4eef4349f6ad` | `CopyLayerD.lsp` | `a` | Part of Civil 3D / vertical repository (Antyhrupkost/AutoCAD-GeoniCS-2015) |
| 54 | `9fe0a39e258b45ec` | `geometry.lsp` | `d` | Defines no standalone C:* command (helper library, config, or fragment) |
| 55 | `afd4ba3ed4a4edbc` | `hyperlink-add.lsp` | `g` | Duplicate, alternate version, or lower-ranked routine superseded by curated picks across the 16 street-design jobs |
| 56 | `d5851aac6c5a3f72` | `CRVP___Change_Color___VP_COLOR.lsp` | `f` | Prompts or interface text use a non-Latin script (not usable in English) |
| 57 | `aa1fc37876960d1f` | `AUTO-0013.lsp` | `g` | Duplicate, alternate version, or lower-ranked routine superseded by curated picks across the 16 street-design jobs |
| 58 | `34ce88dc9c6fe444` | `LM-BoundingBoxReactor.lsp` | `g` | Third-party re-upload of a Lee Mac routine (covered via canonical Lee Mac / clean-room SDS version) |
| 59 | `dfe02696c171a078` | `dynamic_dcl.LSP` | `d` | Defines no standalone C:* command (helper library, config, or fragment) |
| 60 | `79e912d27e67175a` | `K15C2.LSP` | `f` | Did not PASS in AutoLISP emulator (FAIL: Runtime error: bad argument type: fixnump: nil (*)) |
| 61 | `cc322acad2200754` | `LAYER-1.LSP` | `f` | Did not PASS in AutoLISP emulator (FAIL: Command finished without a verifiable drawing, table, file, or output change (or left undo/CMDECHO unrestored).) |
| 62 | `6ecd7719dbde800b` | `opor-write-level.lsp` | `d` | Defines no standalone C:* command (helper library, config, or fragment) |
| 63 | `753cf0bb8cbc6ebb` | `CHB7.LSP` | `g` | Duplicate, alternate version, or lower-ranked routine superseded by curated picks across the 16 street-design jobs |
| 64 | `598b25d750366656` | `mueve.lsp` | `g` | Duplicate, alternate version, or lower-ranked routine superseded by curated picks across the 16 street-design jobs |
| 65 | `ed731083fd1f07c5` | `08-【可用但很慢】-批量分解代理图形.lsp` | `f` | Prompts or interface text use a non-Latin script (not usable in English) |
| 66 | `1e67ef69bd569e9d` | `getBuildingName.lsp` | `f` | Did not PASS in AutoLISP emulator (FAIL: Runtime error: bad argument type: fixnump: nil (+)) |
| 67 | `5d47c945d54b71b7` | `getreal.lsp` | `d` | Defines no standalone C:* command (helper library, config, or fragment) |
| 68 | `171653d7e573487b` | `at-planning.lsp` | `d` | Defines no standalone C:* command (helper library, config, or fragment) |
| 69 | `c8991674b887dc2a` | `Curve2pipe.lsp` | `b` | Machining / CNC / sheet metal / 3D solid / specialized industry tool |
| 70 | `fa22fd2e9cf5586e` | `hardening-test.lsp` | `b` | Architectural / building / interior / millwork tool |
| 71 | `2394d0a7dae4c295` | `TT_SLOT_HOLE.lsp` | `f` | Did not PASS in AutoLISP emulator (FAIL: Runtime error: AutoCAD variable setting rejected: "CLAYER" "43 Bolt" (layer does not exist)) |
| 72 | `e19d28f12588c62c` | `group-toggle.lsp` | `g` | Duplicate, alternate version, or lower-ranked routine superseded by curated picks across the 16 street-design jobs |
| 73 | `7f2588e7bfc6fb6f` | `block_counter.lsp` | `g` | Duplicate, alternate version, or lower-ranked routine superseded by curated picks across the 16 street-design jobs |
| 74 | `c8775b31d43bde49` | `TINH DIEN TICH.LSP` | `f` | Prompts or identifiers are in a non-English language |
| 75 | `d60121ebc14befd8` | `AddDoor.lsp` | `g` | Duplicate, alternate version, or lower-ranked routine superseded by curated picks across the 16 street-design jobs |
| 76 | `fa52442d31293d18` | `autolisp-change-attribute-color-to-bylayer-global-1.lsp` | `e` | No usable open-source licence or commit-pinned direct download address |
| 77 | `9e6a7716e149b0fd` | `(DSHPL) DANH SO HIEU PLINE THEO KHOANG CACH.LSP` | `a` | Requires Express Tools (acet-*) and is not a widely replicated standard routine |
| 78 | `ec3443fdcfb7982b` | `STR1TOP.LSP` | `b` | Architectural / building / interior / millwork tool |
| 79 | `459a734627ed7ac2` | `get-by-name.lsp` | `d` | Defines no standalone C:* command (helper library, config, or fragment) |
| 80 | `78e8d20096491e77` | `cutpipe.LSP` | `f` | Did not PASS in AutoLISP emulator (UNSUPPORTED: Needs FUNCTION:PUSH-ENV (AutoLISP function "PUSH-ENV" is not defined/implemented)) |
| 81 | `e4c1812608d6f40a` | `AUTO-0418.lsp` | `g` | Duplicate, alternate version, or lower-ranked routine superseded by curated picks across the 16 street-design jobs |
| 82 | `8afa06fd74d32da2` | `(SP-GROUP)_(dd)_objeleri calisma layerina gecirir.lsp` | `g` | Duplicate, alternate version, or lower-ranked routine superseded by curated picks across the 16 street-design jobs |
| 83 | `c7b742b692f685a5` | `ATTLA.LSP` | `f` | Did not PASS in AutoLISP emulator (FAIL: Command finished without a verifiable drawing, table, file, or output change (or left undo/CMDECHO unrestored).) |
| 84 | `1bc832f793223014` | `acota AGUA.lsp` | `f` | Did not PASS in AutoLISP emulator (FAIL: Runtime error: bad argument type: stringp: nil (strcat)) |
| 85 | `d370bd716a865e92` | `2024-02-02 - LINEPOINTS + TRIANGULATE (Gildas GUIBOUX).lsp` | `f` | Did not PASS in AutoLISP emulator (UNSUPPORTED: Needs FUNCTION:_VL-TIMES (AutoLISP function "_VL-TIMES" is not defined/implemented)) |
| 86 | `566e285d8aec1c81` | `truc.LSP` | `f` | Did not PASS in AutoLISP emulator (FAIL: Runtime error: bad argument type: numberp: nil (*)) |
| 87 | `7e1d9f01e7dd4b71` | `hide_alt.lsp` | `a` | Part of Civil 3D / vertical repository (Antyhrupkost/AutoCAD-GeoniCS-2015) |
| 88 | `d66e6bca2b91d079` | `(SP-GROUP)_(jj)_secilen layerlar haric dondurur.lsp` | `g` | Duplicate, alternate version, or lower-ranked routine superseded by curated picks across the 16 street-design jobs |
| 89 | `a4c01225ebd5f495` | `select-by-layer.lsp` | `g` | Duplicate, alternate version, or lower-ranked routine superseded by curated picks across the 16 street-design jobs |
| 90 | `15157c87e52dc72e` | `K95C0.LSP` | `f` | Did not PASS in AutoLISP emulator (UNSUPPORTED: Needs FUNCTION:SLAY (AutoLISP function "SLAY" is not defined/implemented)) |
| 91 | `67598d1dd72fed0a` | `cc-146-Adjust_Dampers.lsp` | `f` | Did not PASS in AutoLISP emulator (UNSUPPORTED: Needs FUNCTION:OUTSIDE_LOOP_VARIABLES (AutoLISP function "OUTSIDE_LOOP_VARIABLES" is not defined/implemented)) |
| 92 | `85ed8d1dce1f29d9` | `szybki_luw_globalny.lsp` | `f` | Trivial 8-line wrapper around a built-in AutoCAD command with no real workflow gain |
| 93 | `117b8656ea2ff308` | `AUTO-0372.lsp` | `g` | Duplicate, alternate version, or lower-ranked routine superseded by curated picks across the 16 street-design jobs |
| 94 | `30b14810a750e5bf` | `cxf-out.lsp` | `f` | Did not PASS in AutoLISP emulator (UNSUPPORTED: Needs FUNCTION:C:DEL-NUM (AutoLISP function "C:DEL-NUM" is not defined/implemented)) |
| 95 | `7eaed346991d6880` | `2-8标注分割.LSP` | `f` | Did not PASS in AutoLISP emulator (UNSUPPORTED: Needs FUNCTION:CENTSEL (AutoLISP function "CENTSEL" is not defined/implemented)) |
| 96 | `6b8ec6703d322790` | `TT_TAG_MULTILEADER.lsp` | `f` | Trivial 8-line wrapper around a built-in AutoCAD command with no real workflow gain |
| 97 | `7afe6f8a5b5d07e0` | `LAYR-UNL.LSP` | `a` | Part of Civil 3D / vertical repository (barrelvoyage410/CIVIL3D-CUSTOM-PROGRAM-COLLECTION) |
| 98 | `1c0b352f6d51c223` | `Rwall.lsp` | `f` | Prompts or interface text use a non-Latin script (not usable in English) |
| 99 | `8cad26b3d8b284a3` | `COR.LSP` | `f` | Did not PASS in AutoLISP emulator (UNSUPPORTED: Needs COMMAND:VSLIDE (Binary .sld slide rendering via VSLIDE is not supported in emulator)) |
| 100 | `bc5487d82f042787` | `rgb2truecolor.lsp` | `d` | Defines no standalone C:* command (helper library, config, or fragment) |
