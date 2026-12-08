# City of Burbank — Department of Public Works (Traffic Division) — CAD Template Source Sheet

**Template Files:** `BURBANK-STRIPING-TEMPLATE.dwt`, `BURBANK-STRIPING-TEMPLATE.dwg`, `BURBANK-STRIPING-TEMPLATE.dxf`
**Published:** 2026-12-07T22:59:07Z | **Units & CRS:** `EPSG:2229` (NAD83 / CA Zone 5, US Survey Feet, `$INSUNITS = 2`, 1 unit = 1 ft) | **Sheet:** Arch-D (36" x 24") (`1" = 40'` primary / `1" = 20'` detail)

## 1. Official Agency Standards vs. Independently Developed Compatible Elements

### Official Agency Standard Elements
- Standard General Traffic & Construction Notes adapted verbatim from City of Burbank TC-REQ (Rev. 03/19/2019) including lane-closure hours, Burbank TMC (818) 238-3953, Burbank Bus (818) 238-5359, BPD Traffic (818) 238-3100, and PW (818) 238-3915.
- Sign hardware specification from Burbank BT-412-1 (11/14/2019): min 0.063" aluminum, 3M HIP #3930 sheeting + #1160 overlay film, 2"×2" 12-ga square post in 2-1/4" heavy-duty galvanized anchor sleeve (Telespar or equal).
- Crosswalk, stop bar, turn arrow, bikeway, and traffic-calming plan callout references aligned with BT-409A-1, BT-410-1, BT-411-1, BT-414/417/418, BT-415-1, and BT-416.

### Independently Developed & Compatible Elements
- City of Burbank does not publish a public AutoCAD .DWT layer-table manual; therefore the layer schema (E- screened gray 8, P- bold green/cyan/white, R- red dashed, NOPLOT, VIEWPORTS) is independently developed on the unified SDS/LADOT-compatible architecture so basemaps and BlockLab blocks transfer cleanly.
- Default text style ROMANS (romans.shx) height 3.25 drawing units (0.08125 in plotted at 1"=40'), plus ROMANS-20 (1.625 units for 1"=20' details) and ROMANS-VAR (0.0 height).
- Independently drafted Arch-D 36"×24" title block (TITLEBLOCK-BURBANK) matching Burbank Public Works / Traffic Division approval signature fields (Public Works Director / Asst. PW Director-Traffic / Traffic Engineer stamp), without copying any proprietary border.
- 38 SDS catalog pavement marking and traffic sign blocks imported directly from SDS catalog DWGs.

## 2. Authoritative Source Documents & Revision Dates

| Source Document | Edition / Revision Date | Governing Scope in This Template |
|---|---|---|
| **City of Burbank Traffic Standard Plans (BT-400 to BT-452)** | 1992 to Rev. 1 07/23/2025 (27 sheets in SDS) | Official Burbank Traffic details: BT-409A-1 High Visibility Crosswalk (11/14/2019), BT-410-1 Turn Arrows (11/14/2019), BT-411-1 Stop Bar (11/14/2019), BT-412-1 Sign Post (11/14/2019), BT-415-1 Bike Detector, BT-416 Bike Markings, BT-417 Speed Cushion (07/23/2025), BT-418 Speed Table (07/23/2025). |
| **City of Burbank General Traffic Requirements (TC-REQ)** | Revised 03/19/2019 (Rev. 8), approved by Asst. PW Director-Traffic | Official contractor traffic control hours (6:00–8:30 AM & 3:30–7:00 PM open), Burbank Bus / Metro 5-day notice, Temporary No Parking / BPD Traffic (818) 238-3100, and Burbank TMC 5-day notice (818) 238-3953. |
| **CA MUTCD 2026 & WATCH Manual + Caltrans Std Specs Sec. 12** | Eff. Jan 18, 2026 / 2026 Std Plans | Governing statewide signing, striping, and temporary traffic control specifications explicitly mandated by TC-REQ Notes 1–3. |
| **SDS Official Striping .LIN & Catalog DWGs** | 2026 Caltrans A24A–F & CA MUTCD 2026 | Authoritative SDS catalog marking & sign DWG blocks imported verbatim; STRIPING-PLAN.lin & SIGNAL-PLAN.lin true-foot patterns. |

## 3. Text Style (`ROMANS 3.25`), Plot Scale & Agency Exceptions

Default plan text style is ROMANS (romans.shx) at height 3.25 drawing units (plots 0.08125 in at 1"=40'). No published City of Burbank AutoCAD text-height table overrides this default; Burbank standard plan sheets (BT-409A-1 through BT-418) use clean RomanS-style vector lettering. For 1"=20' detail insets (e.g., BT-417 speed cushions or intersection blow-ups), use ROMANS-20 (height 1.625 units) or ROMANS-VAR.

- **Default Active Style:** `ROMANS` (`romans.shx`, fixed height `3.25` drawing units; `$TEXTSIZE = 3.25`).
- **Dimension Styles:** `BURBANK-40` (`1"=40'`, `dimtxt=3.25`), `BURBANK-20` (`1"=20'`, `dimtxt=1.625`), `ARCH-D-PS` (paperspace inches).
- **Linetype Scaling:** `$LTSCALE = 1.0`, `$PSLTSCALE = 0` so true-foot patterns (`STRIPING-PLAN.lin` & `SIGNAL-PLAN.lin`) read true in model space.
- **No-Plot Layer Note:** `NOPLOT` and `VIEWPORTS` carry `plot=0` in DXF (`Defpoints` carries `plot=0` in both DXF & DWG); verify `NOPLOT`/`VIEWPORTS` no-plot flag on first AutoCAD open because LibreDWG R2000 binary encoding resets custom layer plot flags.

## 4. Imported SDS Catalog Blocks (38 Verbatim Blocks — Never Redrawn)

All **38** traffic sign and pavement marking blocks (24 Caltrans A24A–F / PM pavement markings from `public/downloads/markings/cad/*.dwg` + 14 CA MUTCD signs from `data/reference/cad-block-downloads/*.zip`) are imported directly from the canonical SDS catalog DWGs with SHA-256 provenance recorded in `manifest.json`. Sign blocks retain native inch contours and are staged at `1/12` scale in model space.

## 5. Layer Architecture (47 Layers)

| Layer | ACI Color | Linetype | Plot | Role | Provenance |
|---|---|---|---|---|---|
| `E-CL` | ACI 8 | `CL` | Plot | Existing | SDS/Burbank compat (Screened gray 8) |
| `E-CURB` | ACI 8 | `Continuous` | Plot | Existing | SDS/Burbank compat |
| `E-DRWY` | ACI 8 | `Continuous` | Plot | Existing | SDS/Burbank compat (BT-406/452) |
| `E-PL` | ACI 8 | `PHANTOM` | Plot | Existing | SDS/Burbank compat |
| `E-STRP` | ACI 8 | `Continuous` | Plot | Existing | SDS/Burbank compat |
| `E-STRP-CNTR` | ACI 8 | `Continuous` | Plot | Existing | SDS/Burbank compat |
| `E-STRP-LANE` | ACI 8 | `LANELN` | Plot | Existing | SDS/Burbank compat |
| `E-STRP-EDGE` | ACI 8 | `Continuous` | Plot | Existing | SDS/Burbank compat |
| `E-STRP-BIKE` | ACI 8 | `BIKELN` | Plot | Existing | SDS/Burbank compat |
| `E-PMARK` | ACI 8 | `Continuous` | Plot | Existing | SDS/Burbank compat |
| `E-PMARK-XWLK` | ACI 8 | `Continuous` | Plot | Existing | SDS/Burbank compat |
| `E-PMARK-STOP` | ACI 8 | `Continuous` | Plot | Existing | SDS/Burbank compat |
| `E-PMARK-PARK` | ACI 8 | `Continuous` | Plot | Existing | SDS/Burbank compat (BT-404/405) |
| `E-PMARK-CURB` | ACI 1 | `Continuous` | Plot | Existing | Existing red/colored curb |
| `E-SIGN` | ACI 8 | `Continuous` | Plot | Existing | SDS/Burbank compat |
| `E-SIGNAL` | ACI 8 | `Continuous` | Plot | Existing | Existing signal/loop equipment |
| `E-SITE` | ACI 8 | `Continuous` | Plot | Existing | Existing sidewalk/buildings/trees |
| `E-UTIL` | ACI 9 | `SUBSTR` | Plot | Existing | Existing utilities & pullboxes |
| `P-CURB` | ACI 4 | `Continuous` | Plot | Proposed | Proposed curb / bulb-out / island |
| `P-STRP` | ACI 3 | `Continuous` | Plot | Proposed | Proposed solid striping |
| `P-STRP-CNTR` | ACI 2 | `Continuous` | Plot | Proposed | Proposed yellow centerline |
| `P-STRP-LANE` | ACI 3 | `LANELN` | Plot | Proposed | Proposed broken lane line |
| `P-STRP-TWLTL` | ACI 2 | `2WLTL` | Plot | Proposed | Proposed TWLTL |
| `P-STRP-BIKE` | ACI 3 | `BIKELN` | Plot | Proposed | Proposed bike lane (BT-416) |
| `P-STRP-CALM` | ACI 3 | `Continuous` | Plot | Proposed | Speed hump/cushion/table (BT-414/417/418) |
| `P-PMARK` | ACI 3 | `Continuous` | Plot | Proposed | Proposed arrows & legends (BT-410-1) |
| `P-PMARK-GREEN` | ACI 94 | `Continuous` | Plot | Proposed | Detail 39A green bike conflict |
| `P-PMARK-RED` | ACI 10 | `Continuous` | Plot | Proposed | Red transit lane MMA (FHWA IA-22) |
| `P-PMARK-XWLK` | ACI 3 | `Continuous` | Plot | Proposed | High-vis crosswalk (BT-409A-1) |
| `P-PMARK-STOP` | ACI 3 | `Continuous` | Plot | Proposed | Stop / limit line (BT-411-1) |
| `P-PMARK-PARK` | ACI 3 | `Continuous` | Plot | Proposed | Parking stalls (BT-404/405) |
| `P-PMARK-CURB` | ACI 1 | `Continuous` | Plot | Proposed | Proposed red curb |
| `P-SIGN` | ACI 3 | `Continuous` | Plot | Proposed | Proposed signs & posts (BT-412-1/413-1) |
| `P-SIGNAL` | ACI 3 | `Continuous` | Plot | Proposed | Proposed signal / RRFB / PHB |
| `P-LOOP-BIKE` | ACI 4 | `Continuous` | Plot | Proposed | Bicycle detector loop (BT-415-1) |
| `P-TEXT` | ACI 7 | `Continuous` | Plot | Annotation | Proposed callouts (ROMANS 3.25) |
| `P-DIM` | ACI 2 | `Continuous` | Plot | Annotation | Plan dimensions (BURBANK-40) |
| `R-STRP` | ACI 1 | `R-SOLID` | Plot | Remove | Remove existing striping |
| `R-PMARK` | ACI 1 | `R-SOLID` | Plot | Remove | Remove existing markings |
| `R-SIGN` | ACI 1 | `R-SOLID` | Plot | Remove | Remove / relocate signs |
| `R-SIGNAL` | ACI 1 | `R-SIGEQ` | Plot | Remove | Remove signal equipment |
| `R-CURB` | ACI 1 | `R-SOLID` | Plot | Remove | Remove curb / concrete |
| `G-SHEET` | ACI 7 | `Continuous` | Plot | Sheet | Arch-D sheet border & title block |
| `G-SHEET-TEXT` | ACI 7 | `Continuous` | Plot | Sheet | Title block & sheet text |
| `G-NOTES` | ACI 7 | `Continuous` | Plot | Sheet | General & TC-REQ notes |
| `NOPLOT` | ACI 8 | `Continuous` | No-Plot | Non-Plot | Non-plot guides & coordinate notes |
| `VIEWPORTS` | ACI 7 | `Continuous` | No-Plot | Non-Plot | Paperspace viewport frames |

## 6. Independent Reader Verification Receipt

Both `BURBANK-STRIPING-TEMPLATE.dwg` and `BURBANK-STRIPING-TEMPLATE.dwt` (`AC1015` AutoCAD 2000 native binary) were opened and read back through **two independent real DWG readers**:
- **LibreDWG (`dwg2dxf`):** PASS — `$INSUNITS=2`, `ROMANS` (`romans.shx`, `3.25`), all `47` layers, all `4` dimstyles, and all `41` blocks verified non-empty.
- **LibreCAD `libdxfrw` (`dwg2dxf`):** PASS — `$INSUNITS=2`, `ROMANS` (`romans.shx`, `3.25`), all `47` layers, all `4` dimstyles, and all `41` blocks verified non-empty.
