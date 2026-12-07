# City of Los Angeles Department of Transportation (LADOT) — CAD Template Source Sheet

**Template Files:** `LADOT-STRIPING-TEMPLATE.dwt`, `LADOT-STRIPING-TEMPLATE.dwg`, `LADOT-STRIPING-TEMPLATE.dxf`
**Published:** 2026-12-07T22:59:07Z | **Units & CRS:** `EPSG:2229` (NAD83 / CA Zone 5, US Survey Feet, `$INSUNITS = 2`, 1 unit = 1 ft) | **Sheet:** Arch-D (36" x 24") (`1" = 40'` primary / `1" = 20'` detail)

## 1. Official Agency Standards vs. Independently Developed Compatible Elements

### Official Agency Standard Elements
- Exact LADOT layer names, ACI colors, and linetypes from LADOT CAD Standards pp. 8–10 (E-CL, E-CURB, P-CURB, E-PL, P-PL, E-STRP, P-STRP, E-SIGN, P-SIGN, R-REMOVE, R-REMOVAL, B-TEXT, FRAME, E-SIGEQ, P-SIGEQ, R-SIGEQ, E-SIGCOND, P-SIGCOND, R-SIGCOND, SUBSTR).
- Exact LADOT geometric linetypes (LANELN, 2WLTL, BIKELN, CATTRK, ELETRK, CL, EOP, BERM, PHANTOM, LIMITS, R-SOLID, R-LANELN, R-2WLTL, R-BIKELN, R-CATTRK, R-ELETRK) and plotting pen-size table (p. 5).
- All official LADOT CAD Standards p. 11 ROMANS numbered text styles (15, 20, 25, 25s, 30, 30s, 35, 40, 45, 80, STAR).
- Standard 1"=40' Arch-D layout, Construction Notes 1–8 references (LADOT Specs 51-005-10, 76-012-15, 76-016-10; Citywide Investigations (213) 928-9625; Parking Meters (213) 473-8270), and Dual Civil PE + Traffic TE signature convention.

### Independently Developed & Compatible Elements
- Default text style ROMANS set to fixed height 3.25 drawing units (Adrian's 2026-12-07 drafting standard) — sits midway between LADOT styles 30 (3.0') and 35 (3.5') and plots at 0.08125" at 1"=40'.
- SDS Basemap & BlockLab compatibility sub-layers (E-STRP-CNTR/LANE/EDGE/BIKE/BUS, P-PMARK-GREEN/RED, NOPLOT, VIEWPORTS) so SDS Map-to-CAD exports and BlockLab assets drop directly into LADOT sheets.
- Independently drafted Arch-D title block geometry (TITLEBLOCK-LADOT) compatible with LADOT Geometric Plan Sample / A-8560 fields, without copying any agency raster logo or proprietary consultant border.
- Dimension styles LADOT-40 (1"=40'), LADOT-20 (1"=20'), and ARCH-D-PS (paperspace), plus staging strip of 38 SDS catalog marking & sign blocks.

## 2. Authoritative Source Documents & Revision Dates

| Source Document | Edition / Revision Date | Governing Scope in This Template |
|---|---|---|
| **LADOT CAD Standards (Pages 1–17)** | Drafting Standard 11/04; as provided in SDS | Official plotting pen sizes (p. 5), geometric/signal linetypes (pp. 6–7), civil/striping/signal layers & colors (pp. 8–10), and ROMANS text style hierarchy (p. 11). |
| **LADOT Geometric (Striping) Plan Sample Sheet** | Revised 04/2019 (Drafting Std. 11/04) | Official 36"×24" 1"=40' sheet composition, Construction Notes 1–8, Legend, Dual Civil PE + Traffic TE stamp zone, and bottom-right title block. |
| **LADOT MPP Section 531** | 02/2023 Edition (supersedes 06/2022) | Official signing, striping, channelization, crosswalk (S-481.0/S-481.1), lane reduction (S-485.0), and exclusive bus lane (S-487.0, 11/15/2001) standards. |
| **Signed Public Plan A-8560 (Venice Blvd)** | Approved 12/22/2022 (Sheet 1 of 8) | Signed public LADOT/Culver City benchmark confirming A-series title block fields, right-side sign detail strip, Legend items 1–9, and striping callouts. |
| **SDS Official Striping & Signal .LIN + Catalog DWGs** | 2026 Caltrans A24A–F & CA MUTCD 2026 | Authoritative SDS catalog marking & sign DWG blocks imported verbatim; STRIPING-PLAN.lin & SIGNAL-PLAN.lin true-foot patterns. |

## 3. Text Style (`ROMANS 3.25`), Plot Scale & Agency Exceptions

Default plan text style is ROMANS (romans.shx) at height 3.25 drawing units (plots 0.08125 in at 1"=40'). LADOT CAD Standards p. 11 lists discrete ROMANS styles 15 (1.5'), 20 (2.0'), 25/25s (2.5'), 30/30s (3.0'), 35 (3.5'), 40 (4.0'), 45 (4.5'), and 80 (8.0', W=0.20); all are included alongside ROMANS (3.25) so designers can match either the 3.25 studio default or legacy LADOT numeric styles (36/40/66/76 on p. 11). For 1"=20' detail viewports, switch to style ROMANS-20 (height 1.625 units = 0.08125 in plotted) or ROMANS-VAR (height 0.0).

- **Default Active Style:** `ROMANS` (`romans.shx`, fixed height `3.25` drawing units; `$TEXTSIZE = 3.25`).
- **Dimension Styles:** `LADOT-40` (`1"=40'`, `dimtxt=3.25`), `LADOT-20` (`1"=20'`, `dimtxt=1.625`), `ARCH-D-PS` (paperspace inches).
- **Linetype Scaling:** `$LTSCALE = 1.0`, `$PSLTSCALE = 0` so true-foot patterns (`STRIPING-PLAN.lin` & `SIGNAL-PLAN.lin`) read true in model space.
- **No-Plot Layer Note:** `NOPLOT` and `VIEWPORTS` carry `plot=0` in DXF (`Defpoints` carries `plot=0` in both DXF & DWG); verify `NOPLOT`/`VIEWPORTS` no-plot flag on first AutoCAD open because LibreDWG R2000 binary encoding resets custom layer plot flags.

## 4. Imported SDS Catalog Blocks (38 Verbatim Blocks — Never Redrawn)

All **38** traffic sign and pavement marking blocks (24 Caltrans A24A–F / PM pavement markings from `public/downloads/markings/cad/*.dwg` + 14 CA MUTCD signs from `data/reference/cad-block-downloads/*.zip`) are imported directly from the canonical SDS catalog DWGs with SHA-256 provenance recorded in `manifest.json`. Sign blocks retain native inch contours and are staged at `1/12` scale in model space.

## 5. Layer Architecture (51 Layers)

| Layer | ACI Color | Linetype | Plot | Role | Provenance |
|---|---|---|---|---|---|
| `E-CL` | ACI 7 | `CL` | Plot | Existing | LADOT CAD Std p. 8 |
| `E-CURB` | ACI 4 | `Continuous` | Plot | Existing | LADOT CAD Std p. 8 (Cyan 4) |
| `E-DRWY` | ACI 7 | `Continuous` | Plot | Existing | LADOT CAD Std p. 8 (White 7) |
| `E-PL` | ACI 2 | `Continuous` | Plot | Existing | LADOT CAD Std p. 8 (Yellow 2) |
| `E-STRP` | ACI 6 | `Continuous` | Plot | Existing | LADOT CAD Std p. 9 (Magenta 6) |
| `E-STRP-CNTR` | ACI 6 | `Continuous` | Plot | Existing | SDS/LADOT compat |
| `E-STRP-LANE` | ACI 6 | `LANELN` | Plot | Existing | LADOT CAD Std p. 9 |
| `E-STRP-EDGE` | ACI 6 | `Continuous` | Plot | Existing | SDS/LADOT compat |
| `E-STRP-BIKE` | ACI 6 | `BIKELN` | Plot | Existing | LADOT CAD Std p. 9 |
| `E-STRP-BUS` | ACI 6 | `Continuous` | Plot | Existing | SDS/LADOT compat |
| `E-PMARK` | ACI 6 | `Continuous` | Plot | Existing | LADOT CAD Std p. 9 |
| `E-PMARK-XWLK` | ACI 6 | `Continuous` | Plot | Existing | SDS/LADOT compat |
| `E-PMARK-STOP` | ACI 6 | `Continuous` | Plot | Existing | SDS/LADOT compat |
| `E-PMARK-PARK` | ACI 6 | `Continuous` | Plot | Existing | SDS/LADOT compat |
| `E-PMARK-CURB` | ACI 1 | `Continuous` | Plot | Existing | LADOT CAD Std p. 8 (Red 1 ex red curb) |
| `E-SIGN` | ACI 7 | `Continuous` | Plot | Existing | LADOT CAD Std p. 8 (White 7) |
| `E-SIGEQ` | ACI 140 | `Continuous` | Plot | Existing | LADOT CAD Std p. 10 (Color 140) |
| `E-SIGCOND` | ACI 140 | `SIGCOND` | Plot | Existing | LADOT CAD Std p. 10 |
| `SUBSTR` | ACI 9 | `SUBSTR` | Plot | Existing | LADOT CAD Std p. 10 (Gray 9) |
| `P-CURB` | ACI 11 | `Continuous` | Plot | Proposed | LADOT CAD Std p. 8 (Color 11) |
| `P-CURB-DWY` | ACI 3 | `Continuous` | Plot | Proposed | LADOT CAD Std p. 8 (Green 3) |
| `P-PL` | ACI 2 | `Continuous` | Plot | Proposed | LADOT CAD Std p. 8 (Yellow 2) |
| `P-STRP` | ACI 3 | `Continuous` | Plot | Proposed | LADOT CAD Std p. 9 (Green 3) |
| `P-STRP-CNTR` | ACI 3 | `Continuous` | Plot | Proposed | SDS/LADOT compat |
| `P-STRP-LANE` | ACI 3 | `LANELN` | Plot | Proposed | LADOT CAD Std p. 9 |
| `P-STRP-TWLTL` | ACI 3 | `2WLTL` | Plot | Proposed | LADOT CAD Std p. 9 |
| `P-STRP-BIKE` | ACI 3 | `BIKELN` | Plot | Proposed | LADOT CAD Std p. 9 |
| `P-STRP-BUS` | ACI 3 | `Continuous` | Plot | Proposed | SDS/LADOT compat |
| `P-PMARK` | ACI 3 | `Continuous` | Plot | Proposed | LADOT CAD Std p. 9 |
| `P-PMARK-GREEN` | ACI 94 | `Continuous` | Plot | Proposed | SDS/FHWA Detail 39A green MMA |
| `P-PMARK-RED` | ACI 10 | `Continuous` | Plot | Proposed | SDS/FHWA IA-22 red transit MMA |
| `P-PMARK-XWLK` | ACI 3 | `Continuous` | Plot | Proposed | LADOT S-481.1 / S-481.0 |
| `P-PMARK-STOP` | ACI 3 | `Continuous` | Plot | Proposed | SDS/LADOT compat |
| `P-PMARK-CURB` | ACI 3 | `Continuous` | Plot | Proposed | LADOT CAD Std p. 8 (Green 3) |
| `P-SIGN` | ACI 3 | `Continuous` | Plot | Proposed | LADOT CAD Std p. 8 (Green 3) |
| `P-SIGEQ` | ACI 3 | `Continuous` | Plot | Proposed | LADOT CAD Std p. 10 (Green 3) |
| `P-SIGCOND` | ACI 3 | `SIGCOND` | Plot | Proposed | LADOT CAD Std p. 10 |
| `R-REMOVE` | ACI 1 | `R-SOLID` | Plot | Remove | LADOT CAD Std pp. 8–9 (Red 1) |
| `R-REMOVAL` | ACI 1 | `R-SOLID` | Plot | Remove | LADOT CAD Std p. 8 (Red 1) |
| `R-SIGEQ` | ACI 1 | `R-SIGEQ` | Plot | Remove | LADOT CAD Std p. 10 (Red 1) |
| `R-SIGCOND` | ACI 1 | `R-SIGCOND` | Plot | Remove | LADOT CAD Std p. 10 (Red 1) |
| `B-TEXT` | ACI 3 | `Continuous` | Plot | Annotation | LADOT CAD Std p. 11 (Proposed Green 3) |
| `B-TEXT-EX` | ACI 7 | `Continuous` | Plot | Annotation | LADOT CAD Std p. 11 (Existing White 7) |
| `B-TEXT-RM` | ACI 1 | `Continuous` | Plot | Annotation | LADOT CAD Std p. 11 (Remove Red 1) |
| `B-TEXT-DIM` | ACI 50 | `Continuous` | Plot | Annotation | LADOT CAD Std p. 11 (Dim Yellow 50) |
| `B-TEXT-ST` | ACI 4 | `Continuous` | Plot | Annotation | LADOT CAD Std p. 11 (Street Cyan 4) |
| `FRAME` | ACI 7 | `Continuous` | Plot | Sheet | LADOT CAD Std p. 11 (Title block) |
| `G-SHEET` | ACI 7 | `Continuous` | Plot | Sheet | SDS sheet border compat |
| `G-SHEET-TEXT` | ACI 7 | `Continuous` | Plot | Sheet | SDS sheet text compat |
| `NOPLOT` | ACI 8 | `Continuous` | No-Plot | Non-Plot | SDS non-plot guides & coordinate notes |
| `VIEWPORTS` | ACI 7 | `Continuous` | No-Plot | Non-Plot | Paperspace viewport frames |

## 6. Independent Reader Verification Receipt

Both `LADOT-STRIPING-TEMPLATE.dwg` and `LADOT-STRIPING-TEMPLATE.dwt` (`AC1015` AutoCAD 2000 native binary) were opened and read back through **two independent real DWG readers**:
- **LibreDWG (`dwg2dxf`):** PASS — `$INSUNITS=2`, `ROMANS` (`romans.shx`, `3.25`), all `51` layers, all `4` dimstyles, and all `41` blocks verified non-empty.
- **LibreCAD `libdxfrw` (`dwg2dxf`):** PASS — `$INSUNITS=2`, `ROMANS` (`romans.shx`, `3.25`), all `51` layers, all `4` dimstyles, and all `41` blocks verified non-empty.
