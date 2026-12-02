BURBANK EDITABLE CAD DETAILS - STREET DESIGN STUDIO
27 drawing sheets / 20 Burbank standard-detail entries
https://streetdesignstudio.github.io/cad/burbank/

FILES AND DRAWING SETUP
Each DWG is an AutoCAD R2000 drawing (AC1015). A matching DXF and SVG preview are included.
Drawing units: feet (INSUNITS=2). These are schematic / NTS detail sheets. Printed dimension labels control. The presentation layout is not a 1:1 construction or surveying model.
Each sheet has exactly one named geometry block, BURBANK_<STANDARD>_S<NN>_GEOMETRY. It contains the physical detail linework, symbols, solids and hatches. The TC-REQ text-only document has an empty named geometry block.
All annotation text is native MTEXT directly in model space, outside the geometry block. Dimension lines, leaders, table grids and keynote symbols are independent annotation entities, on C-ANNO-* layers. Dimension labels are editable MTEXT; they are not associative DIMENSION objects.
C-DETAIL-GEOM / C-DETAIL-MARKING / C-DETAIL-HIDDEN hold the geometry. C-ANNO-TEXT / C-ANNO-DIMS / C-ANNO-LEADER / C-ANNO-FRAME hold annotations and sheet frame.
Pavement word contours (STOP and BUMP) and standard traffic symbols are physical marking geometry. Sign panel legends, labels, notes and dimensions remain MTEXT.

FONT AND REUSE
Install fonts/AlbertSans-Regular.ttf before opening the drawings to preserve the reviewed wrapping and alignment. The font license is fonts/OFL.txt. The font is supplied separately, not embedded in the DWG.
To reuse a complete annotated detail, copy its geometry block and the separate annotation objects together. To reuse just the geometry, select only the named geometry INSERT. Do not scale this NTS presentation by measuring its graphic lengths.

SOURCE AND VERIFICATION
These are editable reconstructions of the original City of Burbank reference sheets linked in source-index.json and on the site. No City seal, signature, or new agency approval is reproduced. Check the original sheet/date and applicable project requirements before construction use.
Every DWG was independently read by LibreDWG and libdxfrw and compared with its source DXF. All checks passed, including units, named blocks, geometry and native MTEXT content, effective rotation, alignment, width, style, height and spacing. Verification receipts are in verification/.
Reader-only MTEXT direction/angle representation was normalized to its effective orientation before running the unchanged CAD geometry comparator. Direction corruption tests verify that real rotation changes fail. Unicode degree and plus/minus glyphs use native ASCII CAD control codes (%%d and %%p) for R2000 interoperability.
Native Autodesk AutoCAD was not available for a separate application-level open/save test. The SVG previews were rendered from the actual editable DXFs and visually reviewed.

PRINTED SOURCE ITEMS RETAINED
- BT-403 sheet 3: Published Table 3 cell at 65° / 9'-4 inch stalls reads 58'-5 inch; retained exactly pending City clarification.
- BT-403 sheet 5: Published Table 5 omits the 77.5° row; no interpolated row added.
- BT-403 sheet 5: Published one-way / single-loaded 32.5° value 25'-6 inch retained exactly.
- BT-404 sheet 1: Clear dimensions 7 ft / 6 ft are between the inner stripes, not overall parking stall widths.
- BT-406 sheet 1: Source note 1 literally calls the 20% tangent slope a minimum; BT-401 separately states a 20% maximum driveway/ramp slope. Original wording preserved.
- BT-412-1 sheet 1: Original title block identifies BT-412-1. The current City index label says BT-412-2 while retaining the BT-412-1 PDF filename. This reconstruction follows the actual source sheet.
- BT-414 sheet 1: Source advance-sign lateral dimension appears as 12 feet minimum; reproduced as printed and not interpreted as 12 inches. Confirm this original-sheet annotation before construction use.
- BT-414 sheet 2: Original Section B-B labels its first nonzero ordinate 0.90 inch, followed by 0.92 inch. These printed values are preserved. The newer BT-417 and BT-418 sheets use 0.50 inch at the first station; do not silently substitute.
- BT-416 sheet 1: Original BT-416 table prints B = 1.5 feet for A = 14 to 16 feet. Retained exactly as shown; this apparent source anomaly requires City confirmation before project application.
- BT-417 sheet 2: Original geometry has a 6-foot-wide center cushion and two 1.5-foot gaps beside it. Prior site prose describing a gap on the centerline, or 6-foot-wide double-yellow markings, was incorrect and was not used.
- BT-418 sheet 1: The original plan callout says "THERMOPLASTIC OR 2 COATS OF TRAFFIC PAINT" while general note 6 requires all markings to be thermoplastic. Both source instructions are retained in this reconstruction metadata; confirm material disposition with the City before construction. Original general-note numbering omits 5.
- BT-418 sheet 1: Original plan material callout: THERMOPLASTIC OR 2 COATS OF TRAFFIC PAINT.
- BT-418 sheet 2: The original profile centerline is labeled "CL OF ROADWAY" although the cut runs longitudinally through the speed table. Geometry follows the dimensioned 6 ft ramp + 10 ft flat top + 6 ft ramp; no perpendicular roadway section was inferred.
- BT-452 sheet 1: Source BT-452 revision date is 08/14/2006; source approval signature/date are blank. No approval recreated.
- TC-REQ sheet 1: Historical contact information transcribed from the 03/19/2019 source; current contacts not reverified. TC-REQ is the site index label, not a printed standard drawing number.

SHEET INDEX
BURBANK-BT-400 | Driveway and Turning Areas | Source page 1 | 06/01/1992
BURBANK-BT-401 | Allowable Standard and Compact Parking Width Dimension | Source page 2 | 06/01/1992
BURBANK-BT-402 | General Parking Standards | Source page 3 | 06/01/1992
BURBANK-BT-403-S01 | Parking Bay Widths | Source page 4 | 06/01/1992
BURBANK-BT-403-S02 | Parking Bay Widths | Source page 5 | 06/01/1992
BURBANK-BT-403-S03 | Parking Bay Widths | Source page 6 | 06/01/1992
BURBANK-BT-403-S04 | Parking Bay Widths | Source page 7 | 06/01/1992
BURBANK-BT-403-S05 | Parking Bay Widths | Source page 8 | 06/01/1992
BURBANK-BT-404 | Striping for Parking Stalls | Source page 9 | 06/01/1992
BURBANK-BT-405 | Column Placement with Angle Parking | Source page 10 | 06/01/1992
BURBANK-BT-406 | Driveway Transitions | Source page 11 | 06/01/1992
BURBANK-BT-407 | Alley-Driveway Intersection Cutoff | Source page 12 | 06/01/1992
BURBANK-BT-409A-1 | Controlled High Visibility Crosswalk | Source page 13 | 11/14/2019
BURBANK-BT-410-1 | Pavement Turn Arrows | Source page 14 | 11/14/2019
BURBANK-BT-411-1 | Stop Bar Detail | Source page 15 | 11/14/2019
BURBANK-BT-412-1 | SIGN POST | Source page 16 | 11/14/2019
BURBANK-BT-413-1 | SIGN AND POST IN MEDIAN | Source page 17 | 11/14/2019
BURBANK-BT-414-S01 | Standard 3-inch Speed Hump | Source page 18 | 12/21/2016
BURBANK-BT-414-S02 | Standard 3-inch Speed Hump | Source page 19 | 12/21/2016
BURBANK-BT-415-1 | BICYCLE DETECTOR | Source page 20 | 11/14/2019
BURBANK-BT-416 | BICYCLE MARKINGS | Source page 21 | 11/14/2019
BURBANK-BT-417-S01 | Standard 3.0-inch Speed Cushion | Source page 22 | REVISION 1 | 07/23/2025
BURBANK-BT-417-S02 | Standard 3.0-inch Speed Cushion | Source page 23 | REVISION 1 | 07/23/2025
BURBANK-BT-418-S01 | Standard 3-inch Speed Table | Source page 24 | 07/23/2025
BURBANK-BT-418-S02 | Standard 3-inch Speed Table | Source page 25 | 07/23/2025
BURBANK-BT-452 | Residential Driveway Access Guidelines | Source page 26 | REV. 1 | 08/14/2006
BURBANK-TC-REQ | General Traffic Requirements | Source page 27 | 03/19/2019
