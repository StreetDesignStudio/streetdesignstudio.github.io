# City of Pasadena — Department of Transportation (DOT) — CAD Template Source Sheet

**Template Files:** `PASADENA-STRIPING-TEMPLATE.dwt`, `PASADENA-STRIPING-TEMPLATE.dwg`, `PASADENA-STRIPING-TEMPLATE.dxf`
**Published:** 2026-12-07T22:59:07Z | **Units & CRS:** `EPSG:2229` (NAD83 / CA Zone 5, US Survey Feet, `$INSUNITS = 2`, 1 unit = 1 ft) | **Sheet:** Arch-D (36" x 24") (`1" = 40'` primary / `1" = 20'` detail)

## 1. Official Agency Standards vs. Independently Developed Compatible Elements

### Official Agency Standard Elements
- Standard Plan cross-references and construction notes drawn directly from Pasadena S-709 Rev. 2 (12/26/2019: 12" white/yellow thermoplastic crosswalk striping, 12' crosswalk width, curb face / edge of gutter geometry), S-713 (12" white limit line & STOP authorization), S-710 (RPM installation), S-711 (TWLTL), S-712/S-714 (turn bays), S-707 (speed cushions), and S-715..S-718 (sign post installation).
- Title block approval hierarchy from Pasadena S-709 / S-713: Drawn By, Checked By, Submitted By, Approved By Transportation Administrator, Revision, Units, Plan No., Sheet X of Y.

### Independently Developed & Compatible Elements
- City of Pasadena does not publish a public AutoCAD .DWT layer manual; therefore the layer architecture (E- screened gray 8 including E-GUTTER for S-709 curb/gutter tie-in, P- bold green/yellow/cyan including P-PMARK-RPM & P-PMARK-SCHOOL, R- red dashed, NOPLOT, VIEWPORTS) is independently developed and compatible with SDS basemaps and BlockLab.
- Units standardized to US Survey Feet ($INSUNITS = 2, EPSG:2229), matching Pasadena's 2019 S-709 imperial revision (whereas legacy 2001 sheets S-702/S-713/S-714 showed dual metric/imperial labels).
- Default text style ROMANS (romans.shx) height 3.25 drawing units (0.08125 in plotted at 1"=40'), plus ROMANS-20 (1.625 units for 1"=20' details) and ROMANS-VAR.
- Stop-bar setback note: Pasadena S-709 (2019) depicts a 4' limit line setback at signalized intersections (CA MUTCD §3B.16 min); Adrian's studio default uses 5' setback on proposed striping unless Pasadena DOT directs 4' per S-709 — explicitly recorded on this Source Sheet.

## 2. Authoritative Source Documents & Revision Dates

| Source Document | Edition / Revision Date | Governing Scope in This Template |
|---|---|---|
| **City of Pasadena DOT Standard Plans (S-702 to S-718)** | Sheets dated 06/04/2001 to 12/26/2019–2023 (23 pages in SDS) | Official Pasadena DOT details: S-702 Turn Bay Transition, S-705 SLOW SCHOOL XING, S-707 Speed Humps & Cushions, S-709 Crosswalk Installation (Rev. 2, 12/26/2019), S-710 RPMs, S-711 TWLTL, S-712 Turn Lanes, S-713 Limit Line & STOP, S-714 10' Turn Bay, S-715..S-718 Sign Posts. |
| **CA MUTCD 2026 & Caltrans Standard Plans 2026** | Eff. Jan 18, 2026 / 09-18-26 | Statewide traffic stripes (A20A–D), arrows/symbols (A24A–G), and curb ramps (A88A–B) referenced across Pasadena PS&E. |
| **SDS Official Striping .LIN & Catalog DWGs** | 2026 Caltrans A24A–F & CA MUTCD 2026 | Authoritative SDS catalog marking & sign DWG blocks imported verbatim; STRIPING-PLAN.lin & SIGNAL-PLAN.lin true-foot patterns. |

## 3. Text Style (`ROMANS 3.25`), Plot Scale & Agency Exceptions

Default plan text style is ROMANS (romans.shx) at height 3.25 drawing units (plots 0.08125 in at 1"=40'). No published Pasadena DOT AutoCAD text-height manual overrides this default; Pasadena S-709 (2019) uses clean single-stroke vector lettering in US feet. For 1"=20' detail viewports, use ROMANS-20 (height 1.625 units) or ROMANS-VAR. Note: Legacy 2001 Pasadena sheets (S-702, S-713, S-714) show dual metric/imperial dimensions, whereas 2019+ revisions (S-709) and this template operate in US survey feet (EPSG:2229).

- **Default Active Style:** `ROMANS` (`romans.shx`, fixed height `3.25` drawing units; `$TEXTSIZE = 3.25`).
- **Dimension Styles:** `PASADENA-40` (`1"=40'`, `dimtxt=3.25`), `PASADENA-20` (`1"=20'`, `dimtxt=1.625`), `ARCH-D-PS` (paperspace inches).
- **Linetype Scaling:** `$LTSCALE = 1.0`, `$PSLTSCALE = 0` so true-foot patterns (`STRIPING-PLAN.lin` & `SIGNAL-PLAN.lin`) read true in model space.
- **No-Plot Layer Note:** `NOPLOT` and `VIEWPORTS` carry `plot=0` in DXF (`Defpoints` carries `plot=0` in both DXF & DWG); verify `NOPLOT`/`VIEWPORTS` no-plot flag on first AutoCAD open because LibreDWG R2000 binary encoding resets custom layer plot flags.

## 4. Imported SDS Catalog Blocks (38 Verbatim Blocks — Never Redrawn)

All **38** traffic sign and pavement marking blocks (24 Caltrans A24A–F / PM pavement markings from `public/downloads/markings/cad/*.dwg` + 14 CA MUTCD signs from `data/reference/cad-block-downloads/*.zip`) are imported directly from the canonical SDS catalog DWGs with SHA-256 provenance recorded in `manifest.json`. Sign blocks retain native inch contours and are staged at `1/12` scale in model space.

## 5. Layer Architecture (47 Layers)

| Layer | ACI Color | Linetype | Plot | Role | Provenance |
|---|---|---|---|---|---|
| `E-CL` | ACI 8 | `CL` | Plot | Existing | SDS/Pasadena compat (Screened gray 8) |
| `E-CURB` | ACI 8 | `Continuous` | Plot | Existing | Existing curb face (S-709) |
| `E-GUTTER` | ACI 9 | `Continuous` | Plot | Existing | Existing edge of gutter (S-709) |
| `E-DRWY` | ACI 8 | `Continuous` | Plot | Existing | SDS/Pasadena compat |
| `E-PL` | ACI 8 | `PHANTOM` | Plot | Existing | Existing property line (S-713) |
| `E-STRP` | ACI 8 | `Continuous` | Plot | Existing | SDS/Pasadena compat |
| `E-STRP-CNTR` | ACI 8 | `Continuous` | Plot | Existing | Existing DYCL centerline |
| `E-STRP-LANE` | ACI 8 | `LANELN` | Plot | Existing | SDS/Pasadena compat |
| `E-STRP-TWLTL` | ACI 8 | `2WLTL` | Plot | Existing | Existing TWLTL (S-711) |
| `E-STRP-BIKE` | ACI 8 | `BIKELN` | Plot | Existing | SDS/Pasadena compat |
| `E-PMARK` | ACI 8 | `Continuous` | Plot | Existing | SDS/Pasadena compat |
| `E-PMARK-XWLK` | ACI 8 | `Continuous` | Plot | Existing | SDS/Pasadena compat |
| `E-PMARK-STOP` | ACI 8 | `Continuous` | Plot | Existing | SDS/Pasadena compat |
| `E-PMARK-CURB` | ACI 1 | `Continuous` | Plot | Existing | Existing painted curb |
| `E-SIGN` | ACI 8 | `Continuous` | Plot | Existing | SDS/Pasadena compat |
| `E-SIGNAL` | ACI 8 | `Continuous` | Plot | Existing | Existing signal equipment |
| `E-SITE` | ACI 8 | `Continuous` | Plot | Existing | Existing sidewalk/buildings/trees |
| `P-CURB` | ACI 4 | `Continuous` | Plot | Proposed | Proposed curb / island / ramp |
| `P-STRP` | ACI 3 | `Continuous` | Plot | Proposed | Proposed solid striping |
| `P-STRP-CNTR` | ACI 2 | `Continuous` | Plot | Proposed | Proposed DYCL (S-702/S-709) |
| `P-STRP-LANE` | ACI 3 | `LANELN` | Plot | Proposed | Proposed lane line |
| `P-STRP-TWLTL` | ACI 2 | `2WLTL` | Plot | Proposed | Proposed TWLTL (S-711) |
| `P-STRP-TURN` | ACI 3 | `Continuous` | Plot | Proposed | Turn bay transitions (S-702/S-712/S-714) |
| `P-STRP-BIKE` | ACI 3 | `BIKELN` | Plot | Proposed | Proposed bike lane |
| `P-STRP-CALM` | ACI 3 | `Continuous` | Plot | Proposed | Speed humps & cushions (S-707) |
| `P-PMARK` | ACI 3 | `Continuous` | Plot | Proposed | Proposed arrows & legends |
| `P-PMARK-GREEN` | ACI 94 | `Continuous` | Plot | Proposed | Detail 39A green bike conflict |
| `P-PMARK-RED` | ACI 10 | `Continuous` | Plot | Proposed | Red transit lane MMA (FHWA IA-22) |
| `P-PMARK-XWLK` | ACI 3 | `Continuous` | Plot | Proposed | 12' crosswalk thermoplastic (S-709) |
| `P-PMARK-STOP` | ACI 3 | `Continuous` | Plot | Proposed | 12" limit line & STOP (S-709/S-713) |
| `P-PMARK-SCHOOL` | ACI 2 | `Continuous` | Plot | Proposed | SLOW SCHOOL XING yellow (S-705) |
| `P-PMARK-RPM` | ACI 4 | `Continuous` | Plot | Proposed | Raised pavement markers (S-710) |
| `P-PMARK-CURB` | ACI 1 | `Continuous` | Plot | Proposed | Proposed red curb |
| `P-SIGN` | ACI 3 | `Continuous` | Plot | Proposed | Sign posts & mounts (S-715..S-718) |
| `P-SIGNAL` | ACI 3 | `Continuous` | Plot | Proposed | Proposed signal / RRFB / PHB |
| `P-TEXT` | ACI 7 | `Continuous` | Plot | Annotation | Proposed callouts (ROMANS 3.25) |
| `P-DIM` | ACI 2 | `Continuous` | Plot | Annotation | Plan dimensions (PASADENA-40) |
| `R-STRP` | ACI 1 | `R-SOLID` | Plot | Remove | Remove existing striping |
| `R-PMARK` | ACI 1 | `R-SOLID` | Plot | Remove | Remove existing markings |
| `R-SIGN` | ACI 1 | `R-SOLID` | Plot | Remove | Remove / relocate signs |
| `R-SIGNAL` | ACI 1 | `R-SIGEQ` | Plot | Remove | Remove signal equipment |
| `R-CURB` | ACI 1 | `R-SOLID` | Plot | Remove | Remove curb / concrete |
| `G-SHEET` | ACI 7 | `Continuous` | Plot | Sheet | Arch-D sheet border & title block |
| `G-SHEET-TEXT` | ACI 7 | `Continuous` | Plot | Sheet | Title block & sheet text |
| `G-NOTES` | ACI 7 | `Continuous` | Plot | Sheet | General & Pasadena DOT notes |
| `NOPLOT` | ACI 8 | `Continuous` | No-Plot | Non-Plot | Non-plot guides & coordinate notes |
| `VIEWPORTS` | ACI 7 | `Continuous` | No-Plot | Non-Plot | Paperspace viewport frames |

## 6. Independent Reader Verification Receipt

Both `PASADENA-STRIPING-TEMPLATE.dwg` and `PASADENA-STRIPING-TEMPLATE.dwt` (`AC1015` AutoCAD 2000 native binary) were opened and read back through **two independent real DWG readers**:
- **LibreDWG (`dwg2dxf`):** PASS — `$INSUNITS=2`, `ROMANS` (`romans.shx`, `3.25`), all `47` layers, all `4` dimstyles, and all `41` blocks verified non-empty.
- **LibreCAD `libdxfrw` (`dwg2dxf`):** PASS — `$INSUNITS=2`, `ROMANS` (`romans.shx`, `3.25`), all `47` layers, all `4` dimstyles, and all `41` blocks verified non-empty.
