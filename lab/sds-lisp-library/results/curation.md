# SDS Public AutoLISP Library — Street-Design Curation Report (`READY_R3`)

Generated: 2026-12-26T00:12:53.157Z

## Summary

- **Total curated catalog:** **554** distinct tools across **16** street-design workflow jobs (minimum target: 500; zero filler, zero generic boilerplate, zero non-English, max 2 per function).
- **Ready to download now:** **418** (130 `SDS` + 114 PASS SDS-written plain-AutoLISP + 35 `SAVED` open-source + 115 Lee Mac direct `.lsp` author-site links + 24 commit-pinned GitHub/GitLab raw links with **24/24 (100%) exact raw-byte SHA-256 live-verified**).
- **SDS-written street-design roadmap (planned rows NOT shown as finished):** **250** distinct plain-AutoLISP functions (114 verified PASS & downloadable + 0 awaiting geometry test + 136 planned GAP functions).
- **Capability flags across all 554 tools:** `usesVla` = 315, `usesDcl` = 25, `usesReactors` = 4, `usesDynamicBlockProps` = 24, `usesCommandCalls` = 208, `usesExpressTools` = 0.
- **Corpus reconciliation (zero files deleted from laptop):** 18,467 community files scanned = 174 picked + 18,293 recorded in laptop-only `data/removed.json`.

## Counts per Job (16 Street-Design Workflow Jobs)

| # | Job | Total | Ready Now | SDS | SDS-Written PASS | SAVED | DIRECT | Planned GAP |
|---:|---|---:|---:|---:|---:|---:|---:|---:|
| 1 | Clean a received drawing | **21** | 16 | 4 | 3 | 3 | 6 | 5 |
| 2 | Place base and images | **23** | 18 | 8 | 3 | 3 | 4 | 5 |
| 3 | Xrefs | **19** | 6 | 3 | 1 | 0 | 2 | 13 |
| 4 | Layers | **30** | 25 | 9 | 5 | 4 | 7 | 5 |
| 5 | Select | **40** | 36 | 33 | 1 | 0 | 2 | 4 |
| 6 | Edit linework | **84** | 77 | 23 | 11 | 10 | 33 | 7 |
| 7 | Stationing without Civil 3D | **24** | 9 | 0 | 3 | 3 | 3 | 15 |
| 8 | Striping and curbs | **44** | 44 | 6 | 34 | 1 | 3 | 0 |
| 9 | Signs and blocks | **60** | 48 | 9 | 10 | 1 | 28 | 12 |
| 10 | Signal plans | **26** | 26 | 0 | 26 | 0 | 0 | 0 |
| 11 | Text and callouts | **58** | 52 | 15 | 7 | 4 | 26 | 6 |
| 12 | Dimensions | **22** | 19 | 8 | 3 | 1 | 7 | 3 |
| 13 | Sheets and viewports | **36** | 20 | 8 | 2 | 1 | 9 | 16 |
| 14 | Plot and export | **18** | 6 | 2 | 0 | 1 | 3 | 12 |
| 15 | Quantities | **23** | 9 | 1 | 2 | 3 | 3 | 14 |
| 16 | Check | **26** | 7 | 1 | 3 | 0 | 3 | 19 |

## Counts per Removal Rule (`a`–`g`)

| Rule | Description | Files Removed |
|:---:|---|---:|
| `a` | Civil 3D, Land Desktop, Softdesk, Map 3D, Architecture, Mechanical, Electrical, Plant, ARX/DLL, or Express Tools | 809 |
| `b` | Other industries (structural steel, rebar, HVAC, plumbing/piping/sewer, building electrical, architecture/doors/stairs, CNC/3D solids, irrigation, company standards) | 398 |
| `c` | Survey-office tools not used on street plans (TIN/terrain, contours, traverse closure, field books, earthwork, GIS exports) | 69 |
| `d` | Not tools (0-command helper libraries, startup/menus, tests, demos, tutorials, games, fractals, Lee Mac developer libraries, shortcut packs) | 4,625 |
| `e` | Personal or office-specific (hard-coded paths/UNC/phones, OS shell/registry calls, rigid templates) | 375 |
| `f` | Not usable in English, mojibake, parser/emulator FAIL or UNSUPPORTED, or trivial built-in wrapper | 6,909 |
| `g` | Duplicates, unauthorized Lee Mac mirrors, 1–2 letter packs, or unverified filler superseded by curated picks | 5,108 |
| **Total** | **Recorded in laptop-only `data/removed.json` (nothing deleted)** | **18,293** |

## Street-Design SDS-Written Roadmap & GAP List (250 Distinct Plain-AutoLISP Functions)

| # | Job | Planned SDS Command | Status | Function |
|---:|---|---|---|---|
| 1 | 1. Clean a received drawing | `SDSBYLAY` | `ready` | Reset explicit color, true-color, and linetype overrides to ByLayer |
| 2 | 1. Clean a received drawing | `SDSDELDUPL` | `ready` | Remove exact overlapping duplicate LINE entities |
| 3 | 1. Clean a received drawing | `SDSFLATZ` | `ready` | Flatten 3D coordinates and elevations cleanly to Z = 0 |
| 4 | 1. Clean a received drawing | `SDSDEEPCLN` | `planned` | Deep purge unused tables, zero-length lines, and empty text |
| 5 | 1. Clean a received drawing | `SDSFIXUNIT` | `planned` | Standardize drawing units (US Survey Feet / International Feet / Meters) |
| 6 | 1. Clean a received drawing | `SDSTHINPL` | `planned` | Remove redundant collinear vertices from imported polylines |
| 7 | 1. Clean a received drawing | `SDSXDATASTRIP` | `planned` | Strip leftover third-party XData application tags from entities |
| 8 | 1. Clean a received drawing | `SDSZAPZ` | `planned` | Flatten geometry inside block definitions recursively to Z = 0 |
| 9 | 2. Place base and images | `SDSPTCRD` | `ready` | Place Easting/Northing (X/Y) coordinate callout with leader |
| 10 | 2. Place base and images | `SDSPTELV` | `ready` | Label POINT entity Z elevations as spot grades |
| 11 | 2. Place base and images | `SDSSLOPE` | `ready` | Calculate and label percent grade between two 3D points |
| 12 | 2. Place base and images | `SDSGRID` | `planned` | Draw coordinate grid ticks and edge coordinate labels |
| 13 | 2. Place base and images | `SDSNORTH` | `planned` | Place clean street-plan North Arrow oriented to World North |
| 14 | 2. Place base and images | `SDSPTEXP` | `planned` | Export selected POINT entities and polyline vertices to CSV |
| 15 | 2. Place base and images | `SDSPTIMP` | `planned` | Import control points (ID,E,N,Z) from CSV into drawing |
| 16 | 2. Place base and images | `SDSSTPLANE` | `planned` | Transform base geometry between local and State Plane coordinates |
| 17 | 3. Xrefs | `SDSXREFLS` | `ready` | List all external references, saved paths, and load status |
| 18 | 3. Xrefs | `SDSXATTACH` | `planned` | Convert selected or all Overlay Xrefs to Attachment mode |
| 19 | 3. Xrefs | `SDSXBIND` | `planned` | Bind all loaded Xrefs cleanly in Insert mode for submittal |
| 20 | 3. Xrefs | `SDSXCLIPPL` | `planned` | Generate a polyline outline matching an Xref clip boundary |
| 21 | 3. Xrefs | `SDSXCSV` | `planned` | Export complete Xref inventory (name, mode, status, path) to CSV |
| 22 | 3. Xrefs | `SDSXDETUNL` | `planned` | Detach all unloaded or missing Xrefs in batch |
| 23 | 3. Xrefs | `SDSXFADE` | `planned` | Screen all Xref-dependent layers to uniform gray (ACI 8/9/252) |
| 24 | 3. Xrefs | `SDSXLAYLCK` | `planned` | Move all Xref inserts onto a dedicated XREF layer and lock it |
| 25 | 3. Xrefs | `SDSXOVRLY` | `planned` | Convert all attached Xrefs to Overlay mode to prevent circular nesting |
| 26 | 3. Xrefs | `SDSXRELFLT` | `planned` | Reload only Xrefs matching a name wildcard |
| 27 | 3. Xrefs | `SDSXREPATH` | `planned` | Convert absolute Xref paths to relative or new folder prefix |
| 28 | 3. Xrefs | `SDSXTREE` | `planned` | Print nested Xref hierarchy and missing-dependency report |
| 29 | 3. Xrefs | `SDSXUNLOAD` | `planned` | Unload all Xrefs cleanly for lightweight editing |
| 30 | 3. Xrefs | `SDSXVISRST` | `planned` | Reset Xref-dependent layer overrides back to source drawing colors |
| 31 | 4. Layers | `SDSLAYISO` | `ready` | Isolate layers of picked objects and set active layer |
| 32 | 4. Layers | `SDSLAYON` | `ready` | Turn on every turned-off layer in one step |
| 33 | 4. Layers | `SDSLAYTHW` | `ready` | Thaw every frozen layer in one step |
| 34 | 4. Layers | `SDSLAYULK` | `ready` | Unlock every locked layer in one step |
| 35 | 4. Layers | `SDSLAYXLT` | `ready` | Translate drawing layers to agency standards from a user CSV table |
| 36 | 4. Layers | `SDSLAYEXT` | `planned` | Export complete layer table properties and entity counts to CSV |
| 37 | 4. Layers | `SDSLAYMATCH` | `planned` | Match selected objects cleanly onto the layer of a picked target object |
| 38 | 4. Layers | `SDSLAYMRG` | `planned` | Merge source layers into a target layer across model space and blocks |
| 39 | 4. Layers | `SDSLAYPS` | `planned` | Add prefix or suffix to matching non-Xref layer names |
| 40 | 4. Layers | `SDSLAYSTATE` | `planned` | Save and restore quick layer visibility/freeze/lock snapshot |
| 41 | 5. Select | `SDSSELTYP` | `ready` | Select all objects in current space matching picked entity type |
| 42 | 5. Select | `SDSCHAINSEL` | `planned` | Chain-select all connected lines, arcs, and polylines from one pick |
| 43 | 5. Select | `SDSSELCNT` | `planned` | Report breakdown of selected objects by entity type and layer |
| 44 | 5. Select | `SDSSELINV` | `planned` | Invert current selection set within the active space |
| 45 | 5. Select | `SDSSELLEN` | `planned` | Select lines and polylines falling within a min/max length range |
| 46 | 6. Edit linework | `SDSADDVTX` | `ready` | Insert new vertex cleanly onto a lightweight polyline |
| 47 | 6. Edit linework | `SDSCBRK` | `ready` | Split a circle cleanly into two complementary arcs |
| 48 | 6. Edit linework | `SDSCLINE` | `ready` | Draw centerline LINE midway between two edge lines |
| 49 | 6. Edit linework | `SDSCTAN` | `ready` | Construct both external tangent lines between two circles |
| 50 | 6. Edit linework | `SDSCWIP` | `ready` | Convert a circle into an N-sided closed polygon boundary |
| 51 | 6. Edit linework | `SDSDIVPT` | `ready` | Place symmetrically centered measure points along a curve |
| 52 | 6. Edit linework | `SDSHATCHB` | `ready` | Recreate closed polyline boundary from an existing hatch |
| 53 | 6. Edit linework | `SDSHATCHM` | `ready` | Move hatch origin and geometry cleanly by displacement |
| 54 | 6. Edit linework | `SDSPLCLS` | `ready` | Close open lightweight polylines with 3 or more vertices |
| 55 | 6. Edit linework | `SDSPLREV` | `ready` | Reverse lightweight polyline direction preserving arc bulges and widths |
| 56 | 6. Edit linework | `SDSRECT3P` | `ready` | Draw rotated 3-point rectangle aligned to street angle |
| 57 | 6. Edit linework | `SDSACL` | `planned` | Generate smooth centerline polyline midway between two curb curves |
| 58 | 6. Edit linework | `SDSDEXT` | `planned` | Extend both ends of lines or open polylines by a set distance |
| 59 | 6. Edit linework | `SDSELL2ARC` | `planned` | Convert ELLIPSE entities into smooth multi-arc polylines |
| 60 | 6. Edit linework | `SDSFILALL` | `planned` | Fillet every interior corner of selected polylines to one uniform radius |
| 61 | 6. Edit linework | `SDSOFFSEC` | `planned` | Offset only a picked sub-section between two points on a polyline |
| 62 | 6. Edit linework | `SDSPLTAPER` | `planned` | Apply continuous linear width taper across an entire polyline |
| 63 | 6. Edit linework | `SDSTRIMBND` | `planned` | Trim lines and polylines cleanly inside or outside a closed boundary |
| 64 | 7. Stationing without Civil 3D | `SDSPTATSTA` | `ready` | Place point marker at exact user-entered Station and Offset |
| 65 | 7. Stationing without Civil 3D | `SDSSTAOFF` | `ready` | Read and label Station + Offset (L/R) of picked points along centerline |
| 66 | 7. Stationing without Civil 3D | `SDSSTATICK` | `ready` | Place perpendicular major/minor station ticks and 0+00 labels along centerline |
| 67 | 7. Stationing without Civil 3D | `SDSALNCSV` | `planned` | Export centerline alignment stations, PIs, bearings, and curve radii to CSV |
| 68 | 7. Stationing without Civil 3D | `SDSBATSTA` | `planned` | Batch-label Station and Offset for selected signs, ramps, or blocks |
| 69 | 7. Stationing without Civil 3D | `SDSBDLBL` | `planned` | Label segment quadrant bearing and distance along centerline |
| 70 | 7. Stationing without Civil 3D | `SDSCURBTIK` | `planned` | Project centerline station ticks perpendicularly onto both curb faces |
| 71 | 7. Stationing without Civil 3D | `SDSGRDINT` | `planned` | Interpolate spot elevation linearly between two known station elevations |
| 72 | 7. Stationing without Civil 3D | `SDSINTLEN` | `planned` | Measure exact curve span between two crossing street or lane edges |
| 73 | 7. Stationing without Civil 3D | `SDSMIDLEN` | `planned` | Place exact curve or segment length label at midpoint |
| 74 | 7. Stationing without Civil 3D | `SDSPC_PT` | `planned` | Label PC, PT, and curve geometry data (R, Delta, L, T) along centerline |
| 75 | 7. Stationing without Civil 3D | `SDSSTAEQ` | `planned` | Convert between Back and Ahead station values across a station equation |
| 76 | 7. Stationing without Civil 3D | `SDSSTAMAT` | `planned` | Auto-place sheet match lines at fixed station lengths along corridor |
| 77 | 7. Stationing without Civil 3D | `SDSSTASEG` | `planned` | Tabulate station-to-station delta distances between picked points |
| 78 | 7. Stationing without Civil 3D | `SDSSTASEL` | `planned` | Select all objects whose projection falls within a station range |
| 79 | 7. Stationing without Civil 3D | `SDSSTASPLIT` | `planned` | Split a centerline polyline cleanly at an exact station value |
| 80 | 7. Stationing without Civil 3D | `SDSWIDSTA` | `planned` | Measure roadway width between two edge curves at regular stations |
| 81 | 7. Stationing without Civil 3D | `SDSXSECTLN` | `planned` | Draw perpendicular cross-section reference lines at regular stations |
| 82 | 8. Striping and curbs | `SDSADAPARK` | `ready` | Draw ADA accessible parking stall with diagonally hatched access aisle |
| 83 | 8. Striping and curbs | `SDSARWARC` | `ready` | Draw curved intersection movement arrow with tapered polyline arrowhead |
| 84 | 8. Striping and curbs | `SDSARWPLC` | `ready` | Place MUTCD pavement arrow or word legend block by offset along curve |
| 85 | 8. Striping and curbs | `SDSBIKEBOX` | `ready` | Draw intersection green bike box with setback stop bar and approach stem |
| 86 | 8. Striping and curbs | `SDSBIKEBUF` | `ready` | Draw buffered bike lane pair with 45° diagonal buffer chevron bars |
| 87 | 8. Striping and curbs | `SDSBKCONF` | `ready` | Draw dashed bike-lane conflict-zone extension across intersection/driveway |
| 88 | 8. Striping and curbs | `SDSBULBOUT` | `ready` | Draw intersection curb extension (bulb-out / neckdown) with transition radii |
| 89 | 8. Striping and curbs | `SDSBUSLANE` | `ready` | Draw bus-only transit lane border with periodic dashed turn-zone skips |
| 90 | 8. Striping and curbs | `SDSBUSTOP` | `ready` | Lay out bus stop curb zone with entry/exit tapers and boarding box |
| 91 | 8. Striping and curbs | `SDSCURBR` | `ready` | Construct tangent curb return arc with radius label between two curbs |
| 92 | 8. Striping and curbs | `SDSCURBRMP` | `ready` | Draw ADA curb ramp footprint with flared wings and detectable warning pad |
| 93 | 8. Striping and curbs | `SDSCYCTRACK` | `ready` | Draw two-way protected cycle track (outer buffers + dashed yellow centerline) |
| 94 | 8. Striping and curbs | `SDSDBLYEL` | `ready` | Draw double-yellow centerline pair at standard MUTCD separation |
| 95 | 8. Striping and curbs | `SDSDRVW` | `ready` | Draw flared driveway apron geometry along a curb and sidewalk |
| 96 | 8. Striping and curbs | `SDSGORECHV` | `ready` | Fill diverging/converging gore area with angled MUTCD chevron bars |
| 97 | 8. Striping and curbs | `SDSGUTTR` | `ready` | Draw parallel curb-and-gutter face, flowline, and lip lines in one pass |
| 98 | 8. Striping and curbs | `SDSHUMP` | `ready` | Draw speed hump / speed table MUTCD chevron triangle pavement markings |
| 99 | 8. Striping and curbs | `SDSLANE` | `ready` | Draw parallel lane, bike, and curb lines by cumulative offsets |
| 100 | 8. Striping and curbs | `SDSLANEDROP` | `ready` | Draw lane-drop merge taper with dotted extension and merge spacing ticks |
| 101 | 8. Striping and curbs | `SDSLEGEND` | `ready` | Place elongated pavement word legend text ("ONLY", "STOP", "BUS", "BIKE") |
| 102 | 8. Striping and curbs | `SDSMEDNOSE` | `ready` | Draw rounded raised or painted median nose between two opposing lanes |
| 103 | 8. Striping and curbs | `SDSPSTALL` | `ready` | Lay out 90°, 60°, 45°, or parallel on-street parking stalls along curb |
| 104 | 8. Striping and curbs | `SDSREFUGE` | `ready` | Draw pedestrian refuge island outline with cut-through passage and nose radii |
| 105 | 8. Striping and curbs | `SDSRUMBLE` | `ready` | Draw transverse or shoulder rumble strip bars along a curve |
| 106 | 8. Striping and curbs | `SDSSHARROW` | `ready` | Space shared-lane markings (sharrows) uniformly along a bike corridor |
| 107 | 8. Striping and curbs | `SDSSHLDR` | `ready` | Draw flush paved shoulder edge line with diagonal crosshatch bars |
| 108 | 8. Striping and curbs | `SDSSKIP` | `ready` | Convert a centerline or lane line into MUTCD broken skip dashes |
| 109 | 8. Striping and curbs | `SDSSTOPBAR` | `ready` | Place wide perpendicular stop bar at setback from crosswalk or curb |
| 110 | 8. Striping and curbs | `SDSTAPER` | `ready` | Draw lane-shift or turn-bay striping taper along a baseline curve |
| 111 | 8. Striping and curbs | `SDSTURNBAY` | `ready` | Build complete left/right turn pocket (entry taper + storage bay + stop bar) |
| 112 | 8. Striping and curbs | `SDSTWLTL` | `ready` | Draw Center Two-Way Left-Turn Lane (solid outer + skip inner double yellow) |
| 113 | 8. Striping and curbs | `SDSXWALK` | `ready` | Draw continental crosswalk bars centered across an approach |
| 114 | 8. Striping and curbs | `SDSXWLAD` | `ready` | Draw ladder or transverse two-line crosswalk with edge stripes |
| 115 | 8. Striping and curbs | `SDSYIELD` | `ready` | Draw MUTCD yield line ("shark's teeth" isosceles triangles) across lane |
| 116 | 9. Signs and blocks | `SDSALCURV` | `ready` | Align sign block or label to closest curve tangent |
| 117 | 9. Signs and blocks | `SDSATT2MTXT` | `ready` | Convert ATTDEF entities to MTEXT |
| 118 | 9. Signs and blocks | `SDSATT2TXT` | `ready` | Convert ATTDEF entities to single-line TEXT |
| 119 | 9. Signs and blocks | `SDSATTCNT` | `ready` | Count unique block attribute TAG=VALUE pairs across inserts |
| 120 | 9. Signs and blocks | `SDSATTCOL` | `ready` | Set uniform ACI color on attributes inside selected blocks |
| 121 | 9. Signs and blocks | `SDSATTSYNC` | `ready` | Batch edit a named attribute tag across selected blocks |
| 122 | 9. Signs and blocks | `SDSBLKCNT` | `ready` | Count selected block insertions grouped by effective block name |
| 123 | 9. Signs and blocks | `SDSBLKROT` | `ready` | Rotate selected blocks individually about their own base points |
| 124 | 9. Signs and blocks | `SDSBLKSCL` | `ready` | Set uniform X/Y/Z scale factor on selected blocks |
| 125 | 9. Signs and blocks | `SDSDELBLK` | `ready` | Delete every unlocked insertion of a picked block name |
| 126 | 9. Signs and blocks | `SDSATTCSV` | `planned` | Export selected block attributes and coordinates cleanly to CSV |
| 127 | 9. Signs and blocks | `SDSATTFLIP` | `planned` | Flip upside-down block attribute text 180 degrees readable in place |
| 128 | 9. Signs and blocks | `SDSATTIMP` | `planned` | Import edited attribute values from CSV back into blocks by handle |
| 129 | 9. Signs and blocks | `SDSAUTOLBL` | `planned` | Auto-number a block attribute tag sequentially along pick or X/Y order |
| 130 | 9. Signs and blocks | `SDSBLKBP` | `planned` | Shift block definition base point without moving existing insertions |
| 131 | 9. Signs and blocks | `SDSDBLKCNT` | `planned` | Count dynamic blocks grouped by EffectiveName and Visibility state |
| 132 | 9. Signs and blocks | `SDSJBP` | `planned` | Recenter block base point to bounding-box center or bottom-center |
| 133 | 9. Signs and blocks | `SDSMATATT` | `planned` | Match matching attribute tag values from one source block to targets |
| 134 | 9. Signs and blocks | `SDSPLCPATH` | `planned` | Place sign, bollard, or delineator blocks uniformly along a curve |
| 135 | 9. Signs and blocks | `SDSREPBLK` | `planned` | Replace selected block references with another block keeping transform |
| 136 | 9. Signs and blocks | `SDSSIGNLBL` | `planned` | Place sign post symbol with MUTCD code callout and leader |
| 137 | 9. Signs and blocks | `SDSSIGNSCH` | `planned` | Generate MUTCD sign schedule and quantity count table from sign blocks |
| 138 | 10. Signal plans | `SDSARMSTA` | `ready` | Dimension signal head and sign offsets along a mast arm from pole |
| 139 | 10. Signal plans | `SDSBORE` | `ready` | Label directional bore vs open-cut conduit trench crossing |
| 140 | 10. Signal plans | `SDSCABPAD` | `ready` | Draw traffic signal controller cabinet pad and work-clearance zone |
| 141 | 10. Signal plans | `SDSCONDFILL` | `ready` | Calculate NEC 40% conduit fill percentage for signal cable bundle |
| 142 | 10. Signal plans | `SDSCONDSCH` | `ready` | Generate signal conductor schedule table from conduit run labels |
| 143 | 10. Signal plans | `SDSCONDUIT` | `ready` | Draw signal conduit run polyline with size and run-ID callout |
| 144 | 10. Signal plans | `SDSDETLOOP` | `ready` | Draw 6x6 or 6x20 chamfered inductive detector loop aligned to lane |
| 145 | 10. Signal plans | `SDSEVPCONE` | `ready` | Draw emergency vehicle preemption (EVP) optical detector cone |
| 146 | 10. Signal plans | `SDSHEADCFG` | `ready` | Place signal head lens configuration callout (3-Sec / 4-Sec FYA / 5-Sec) |
| 147 | 10. Signal plans | `SDSICLINE` | `ready` | Draw signal interconnect fiber/conduit trench run with callout |
| 148 | 10. Signal plans | `SDSLGTPOLE` | `ready` | Space street lighting poles at uniform intervals along a curb line |
| 149 | 10. Signal plans | `SDSMASTARM` | `ready` | Draw signal pole and mast-arm schematic with mounted head ticks |
| 150 | 10. Signal plans | `SDSPEDHEAD` | `ready` | Place pedestrian signal head and APS pushbutton symbols at curb ramp |
| 151 | 10. Signal plans | `SDSPHASDIA` | `ready` | Draw NEMA 8-phase traffic signal movement phasing diagram block |
| 152 | 10. Signal plans | `SDSPHB` | `ready` | Lay out Pedestrian Hybrid Beacon (HAWK) overhead bar and stop lines |
| 153 | 10. Signal plans | `SDSPOLESCH` | `ready` | Build signal pole and mast-arm schedule table from pole blocks |
| 154 | 10. Signal plans | `SDSPULLBOX` | `ready` | Place numbered traffic signal pull box footprint with ID label |
| 155 | 10. Signal plans | `SDSQUADLP` | `ready` | Draw bike-sensitive quadrupole detector loop (Type Q) in lane |
| 156 | 10. Signal plans | `SDSRRFB` | `ready` | Lay out RRFB pedestrian crossing beacon assembly pair at crosswalk |
| 157 | 10. Signal plans | `SDSSCHFLSH` | `ready` | Place school-zone flashing beacon assembly with advance warning callout |
| 158 | 10. Signal plans | `SDSSIGEQ` | `ready` | Auto-number traffic signal equipment (P-, PB-, C-, H-) with circled tags |
| 159 | 10. Signal plans | `SDSSIGHT` | `ready` | Draw signal head minimum visibility sightline fan per MUTCD Table 4D-2 |
| 160 | 10. Signal plans | `SDSSIGLEG` | `ready` | Generate traffic signal plan symbol legend grid |
| 161 | 10. Signal plans | `SDSSPLICE` | `ready` | Place pull-box conductor splice/pass-through callout table |
| 162 | 10. Signal plans | `SDSVIDZONE` | `ready` | Draw video or radar detection zone polygon along an intersection approach |
| 163 | 10. Signal plans | `SDSWIRELEN` | `ready` | Total signal wire/cable linear feet by conduit run plus slack allowance |
| 164 | 11. Text and callouts | `SDSALTXT` | `ready` | Align selected TEXT and MTEXT labels along a picked X column axis |
| 165 | 11. Text and callouts | `SDSCASETXT` | `ready` | Convert text case (UPPER / lower) preserving MTEXT format codes |
| 166 | 11. Text and callouts | `SDSNUMINC` | `ready` | Place sequential incremented number labels at picked points |
| 167 | 11. Text and callouts | `SDSPRETXT` | `ready` | Add prefix and/or suffix string to selected TEXT and MTEXT |
| 168 | 11. Text and callouts | `SDSSUMNUM` | `ready` | Sum and average numeric values inside selected TEXT and MTEXT |
| 169 | 11. Text and callouts | `SDSSWPTXT` | `ready` | Swap text strings cleanly between two TEXT or MTEXT labels |
| 170 | 11. Text and callouts | `SDSTXTBOX` | `ready` | Draw padded rectangular polyline frame around single-line TEXT |
| 171 | 11. Text and callouts | `SDSCURVTXT` | `planned` | Align street-name or note text tangentially along a curve with offset |
| 172 | 11. Text and callouts | `SDSDTALIGN` | `planned` | Space a column of plan notes vertically with uniform line spacing |
| 173 | 11. Text and callouts | `SDSKEYLBL` | `planned` | Place sequential circled construction keynote bubble with leader |
| 174 | 11. Text and callouts | `SDSMATTXT` | `planned` | Match text height, style, rotation, width factor, and layer from sample |
| 175 | 11. Text and callouts | `SDSMLALIGN` | `planned` | Align multileader landing points vertically or horizontally with even spacing |
| 176 | 11. Text and callouts | `SDSSTRFMT` | `planned` | Strip inline MTEXT color, font, and height overrides cleanly |
| 177 | 12. Dimensions | `SDSARCLEN` | `ready` | Label exact arc length offset radially from arc midpoint |
| 178 | 12. Dimensions | `SDSAREA2T` | `ready` | Place enclosed area label text for circle or closed polyline |
| 179 | 12. Dimensions | `SDSDIMOV` | `ready` | Reset manual text overrides on selected dimensions |
| 180 | 12. Dimensions | `SDSDIMCHRD` | `planned` | Label arc chord length, radius, and central delta angle |
| 181 | 12. Dimensions | `SDSDIMSPC` | `planned` | Space stacked parallel linear dimensions at uniform offset intervals |
| 182 | 12. Dimensions | `SDSLWDIM` | `planned` | Dimension continuous lane-width string across a street cross-section |
| 183 | 13. Sheets and viewports | `SDSCPYLAY` | `ready` | Copy selected Paper Space objects cleanly to another layout tab |
| 184 | 13. Sheets and viewports | `SDSVPSC` | `ready` | Report exact Paper Space viewport scale factor and 1:N ratio |
| 185 | 13. Sheets and viewports | `SDSBARSCL` | `planned` | Draw graphic bar scale automatically matched to viewport engineering scale |
| 186 | 13. Sheets and viewports | `SDSCLNLAY` | `planned` | Clone the active Paper Space layout N times with sequential names |
| 187 | 13. Sheets and viewports | `SDSDELLAY` | `planned` | Delete matching objects across every Paper Space layout in one step |
| 188 | 13. Sheets and viewports | `SDSKEYMAP` | `planned` | Create Model Space sheet footprint rectangles labeled with layout names |
| 189 | 13. Sheets and viewports | `SDSLAYFLD` | `planned` | Place layout tab name text label at identical spot on every layout |
| 190 | 13. Sheets and viewports | `SDSMATCHLN` | `planned` | Draw bold corridor match line with opposing sheet callout labels |
| 191 | 13. Sheets and viewports | `SDSRENLAY` | `planned` | Renumber Paper Space layout tabs sequentially with prefix and padding |
| 192 | 13. Sheets and viewports | `SDSSHTIDX` | `planned` | Generate formatted Sheet Index table listing every Paper Space layout |
| 193 | 13. Sheets and viewports | `SDSSHTNUM` | `planned` | Auto-populate SHEET X OF Y attributes across every layout title block |
| 194 | 13. Sheets and viewports | `SDSTABSORT` | `planned` | Sort Paper Space layout tabs alphabetically or numerically |
| 195 | 13. Sheets and viewports | `SDSTBSYNC` | `planned` | Batch update title block attributes across every layout tab |
| 196 | 13. Sheets and viewports | `SDSVPFRZ` | `planned` | Freeze picked model layer only inside the active Paper Space viewport |
| 197 | 13. Sheets and viewports | `SDSVPSET` | `planned` | Set exact standard engineering viewport scale (1"=20', 40', 50', 100') |
| 198 | 13. Sheets and viewports | `SDSVPSYNC` | `planned` | Copy viewport scale, twist, and VP-frozen layers to target viewports |
| 199 | 13. Sheets and viewports | `SDSVPTHW` | `planned` | Thaw every viewport-frozen layer inside a picked Paper Space viewport |
| 200 | 13. Sheets and viewports | `SDSVPTWIST` | `planned` | Rotate Paper Space viewport view twist angle to align with street |
| 201 | 14. Plot and export | `SDSCPY2DWG` | `planned` | Export selected objects cleanly to a standalone DWG/DXF file |
| 202 | 14. Plot and export | `SDSCTBCHK` | `planned` | Audit plot style table (CTB/STB) assignments across all layouts |
| 203 | 14. Plot and export | `SDSCTBTOG` | `planned` | Toggle all layouts between monochrome and color CTB plot styles |
| 204 | 14. Plot and export | `SDSLAYDXF` | `planned` | Export each populated layer to its own separate DXF/DWG file |
| 205 | 14. Plot and export | `SDSLAYPRN` | `planned` | Generate printable list of all layouts with sheet sizes and scales |
| 206 | 14. Plot and export | `SDSNOPLTOG` | `planned` | Toggle non-plottable flag on construction, viewport, and grid layers |
| 207 | 14. Plot and export | `SDSPDFALL` | `planned` | Batch plot every Paper Space layout tab cleanly to PDF |
| 208 | 14. Plot and export | `SDSPGSETUP` | `planned` | Copy active layout plotter, paper size, and CTB to all layouts |
| 209 | 14. Plot and export | `SDSPLTAUD` | `planned` | Export all layout plot setups (device, media, CTB, scale) to CSV |
| 210 | 14. Plot and export | `SDSPLTSTMP` | `planned` | Stamp filename, layout tab, and date along every sheet margin |
| 211 | 14. Plot and export | `SDSSUBPREP` | `planned` | Prepare clean submittal package (unlock, zoom all layouts, verify CTB) |
| 212 | 14. Plot and export | `SDSZOOMALL` | `planned` | Zoom Extents on every Paper Space layout tab before saving/plotting |
| 213 | 15. Quantities | `SDSCHLEN` | `ready` | Sum total combined length of selected curves |
| 214 | 15. Quantities | `SDSTOTAREA` | `ready` | Sum total combined enclosed area of selected closed shapes |
| 215 | 15. Quantities | `SDSBLKTBL` | `planned` | Draw in-drawing CAD quantity table of block counts by name |
| 216 | 15. Quantities | `SDSCURBQTY` | `planned` | Total curb, gutter, and sidewalk linear feet by curb layer |
| 217 | 15. Quantities | `SDSDASHQTY` | `planned` | Count individual striping dashes and total net painted length |
| 218 | 15. Quantities | `SDSDEMOPRP` | `planned` | Compare demolition vs proposed linework lengths side by side |
| 219 | 15. Quantities | `SDSHTCHQTY` | `planned` | Total hatched areas grouped by hatch pattern name and layer |
| 220 | 15. Quantities | `SDSLENTBL` | `planned` | Draw in-drawing CAD quantity table of curve lengths by layer |
| 221 | 15. Quantities | `SDSPAVQTY` | `planned` | Compute square-footage and square-yard pavement takeoff from hatches/polygons |
| 222 | 15. Quantities | `SDSQRYBLK` | `planned` | Export block and attribute quantity takeoff schedule to CSV |
| 223 | 15. Quantities | `SDSQRYLAY` | `planned` | Summarize linear length and closed area grouped by layer to CSV |
| 224 | 15. Quantities | `SDSSEGSCH` | `planned` | Export polyline segment lengths, bearings, and arc radii to CSV |
| 225 | 15. Quantities | `SDSSIGNQTY` | `planned` | Summarize MUTCD sign and post quantities grouped by sign code |
| 226 | 15. Quantities | `SDSSTRPQTY` | `planned` | Striping linear-feet takeoff grouped by layer, color, and linetype |
| 227 | 15. Quantities | `SDSSUMATT` | `planned` | Sum numeric values of a named attribute tag across blocks |
| 228 | 15. Quantities | `SDSTXTCSV` | `planned` | Count and export keynote or callout text frequencies to CSV |
| 229 | 16. Check | `SDSCHKZ` | `ready` | Flag and select 3D / non-zero Z elevation objects on 2D street plans |
| 230 | 16. Check | `SDSFLGDIM` | `ready` | Flag and select dimensions carrying manual text overrides |
| 231 | 16. Check | `SDSOFFLAY` | `ready` | Audit and select off-layer geometry left on Layer 0 or Defpoints |
| 232 | 16. Check | `SDSCHKDUP` | `planned` | Audit exact duplicate overlapping lines (read-only highlight) |
| 233 | 16. Check | `SDSCHKOVR` | `planned` | Find entities carrying hard-coded non-ByLayer color or linetype overrides |
| 234 | 16. Check | `SDSDIMOVR` | `planned` | Detect coincident or overlapping dimension lines before plotting |
| 235 | 16. Check | `SDSEMPTTXT` | `planned` | Find blank or whitespace-only TEXT and MTEXT entities |
| 236 | 16. Check | `SDSGAPCHK` | `planned` | Find tiny open gaps between nearly-touching linework endpoints |
| 237 | 16. Check | `SDSLAYSTD` | `planned` | Validate drawing layer names against a user-specified prefix pattern |
| 238 | 16. Check | `SDSMINLANE` | `planned` | Check street cross-section lane widths against minimum standard width |
| 239 | 16. Check | `SDSMINRAD` | `planned` | Check curb return arcs against a minimum design radius threshold |
| 240 | 16. Check | `SDSMISREF` | `planned` | Check drawing for missing fonts, unloaded Xrefs, and broken paths |
| 241 | 16. Check | `SDSOPENPL` | `planned` | Find nearly-closed polylines missing their closed flag |
| 242 | 16. Check | `SDSOUTSHT` | `planned` | Find Paper Space objects extending outside the sheet border frame |
| 243 | 16. Check | `SDSQINFO` | `planned` | Quick engineering readout of entity type, layer, Z, length, or area |
| 244 | 16. Check | `SDSTXTHCHK` | `planned` | Check annotation text height against minimum readable plotted size |
| 245 | 16. Check | `SDSTXTOVL` | `planned` | Detect and select overlapping TEXT and MTEXT callouts before plotting |
| 246 | 16. Check | `SDSUNUSEDBLK` | `planned` | Report unreferenced block definitions with zero insertions |
| 247 | 16. Check | `SDSVPSCCHK` | `planned` | Audit Paper Space viewports for non-standard unrounded scales |
| 248 | 16. Check | `SDSVPULKCHK` | `planned` | Find unlocked Paper Space viewports across every layout tab |
| 249 | 16. Check | `SDSXABSCHK` | `planned` | Flag Xrefs using hard-coded absolute drive paths before submittal |
| 250 | 16. Check | `SDSZEROLEN` | `planned` | Find and select zero-length lines and tiny micro-segments |

## 100 Random Removed Files for Review (Seed 20261225)

| # | ID | File | Rule | Reason |
|---:|---|---|:---:|---|
| 1 | `4b407f5c6166db8c` | `b13.lsp` | `f` | Did not PASS in AutoLISP emulator (UNSUPPORTED: Needs FUNCTION:== (AutoLISP function "==" is not defined/implemented)) |
| 2 | `40f06810ba4c5b42` | `DOP.lsp` | `g` | Duplicate, thin/unverified routine, or superseded by hand-audited curated picks and street-design SDS tools |
| 3 | `9aeda159a93cfa43` | `make-pline.lsp` | `d` | Defines no standalone C:* command (helper library, config, or fragment) |
| 4 | `2adceb6f931dc097` | `多选式图层合并.lsp` | `f` | Filename, command name, or encoding uses non-English script or mojibake |
| 5 | `dfd1129c0602f221` | `MainScript.lsp` | `e` | Contains hard-coded private server path or personal phone number |
| 6 | `faa095d908186e24` | `convert_lines.lsp` | `g` | Duplicate, thin/unverified routine, or superseded by hand-audited curated picks and street-design SDS tools |
| 7 | `d12bb23b7092336b` | `Font style.lsp` | `f` | Did not PASS in AutoLISP emulator (FAIL: Load error: LOAD failed: "C:/Program Files (x86)/system136/CheckServerAndRun.lsp" not found in virtual filesys) |
| 8 | `6758b6d78868b699` | `MKSLD.LSP` | `f` | Did not PASS in AutoLISP emulator (UNSUPPORTED: Needs FUNCTION:CMD (AutoLISP function "CMD" is not defined/implemented)) |
| 9 | `5e4fa55e36f8ddf5` | `SumArea 面积求和.LSP` | `f` | Filename, command name, or encoding uses non-English script or mojibake |
| 10 | `99301f75e7bce3ae` | `midpoint.lsp` | `d` | Defines no standalone C:* command (helper library, config, or fragment) |
| 11 | `beb1d90f8fbca1a7` | `fuction for Gauge extraction.lsp` | `a` | Part of Civil 3D / vertical repository (bilawal-mahmood1/Scan-to-BIM-for-railway-maintenance) |
| 12 | `33c8677050b13931` | `REBAR-Temel.lsp` | `f` | User prompts contain non-English accented wording |
| 13 | `90384400473178c1` | `ISOLATE.LSP` | `a` | Part of Civil 3D / vertical repository (barrelvoyage410/CIVIL3D-CUSTOM-PROGRAM-COLLECTION) |
| 14 | `2eb8d2848bd12add` | `Totlen01.Lsp` | `a` | Part of Civil 3D / vertical repository (barrelvoyage410/CIVIL3D-CUSTOM-PROGRAM-COLLECTION) |
| 15 | `e318ef9322ee9593` | `YJSTTEST-20261016.lsp` | `f` | Prompts or interface text use a non-Latin script (not usable in English) |
| 16 | `7f6c35e62a909277` | `probe-activex-step2m.lsp` | `d` | Defines no standalone C:* command (helper library, config, or fragment) |
| 17 | `c42aa2a7b8ae84d0` | `HELLOWORLD.lsp` | `d` | Not a standalone drafting tool (HELLOWORLD.lsp is a startup, menu, library, test, demo, or game script) |
| 18 | `b64f5227a95ef473` | `NONEXPL.LSP` | `a` | Part of Civil 3D / vertical repository (barrelvoyage410/CIVIL3D-CUSTOM-PROGRAM-COLLECTION) |
| 19 | `3bbb26927fe0cf46` | `lisp-version-of-closest-distance-between-two-objects-1.lsp` | `g` | Duplicate, thin/unverified routine, or superseded by hand-audited curated picks and street-design SDS tools |
| 20 | `c48b0d9fb3e9d4c9` | `exarrays.lsp` | `g` | Third-party re-upload of a Lee Mac routine (linked directly to author site instead) |
| 21 | `b7dbe6ebeb29551b` | `Lcc.lsp` | `a` | Part of Civil 3D / vertical repository (barrelvoyage410/CIVIL3D-CUSTOM-PROGRAM-COLLECTION) |
| 22 | `b86d351d026be0ec` | `AUTO-0926.lsp` | `g` | Duplicate, thin/unverified routine, or superseded by hand-audited curated picks and street-design SDS tools |
| 23 | `95eccf81644b8528` | `midpoint.lsp` | `g` | Duplicate, thin/unverified routine, or superseded by hand-audited curated picks and street-design SDS tools |
| 24 | `3ebfc6f55eeca48a` | `P50-PSLTS.LSP` | `g` | Duplicate, thin/unverified routine, or superseded by hand-audited curated picks and street-design SDS tools |
| 25 | `761522d22a13d5d9` | `_kpblc-error-sysvar-set-silence.lsp` | `d` | Defines no standalone C:* command (helper library, config, or fragment) |
| 26 | `79f641c9e3834ee0` | `ANG.LSP` | `g` | Duplicate, thin/unverified routine, or superseded by hand-audited curated picks and street-design SDS tools |
| 27 | `26b6f60aea8e65ab` | `probe_total_tables.lsp` | `f` | Prompts or interface text use a non-Latin script (not usable in English) |
| 28 | `a9ad52efa3ad851a` | `probe-unknown-command.lsp` | `d` | Defines no standalone C:* command (helper library, config, or fragment) |
| 29 | `05acd359b1e335bf` | `AUTO-0861.lsp` | `g` | Duplicate, thin/unverified routine, or superseded by hand-audited curated picks and street-design SDS tools |
| 30 | `3ba1ecc89fb96094` | `MP-Layer.lsp` | `d` | Defines no standalone C:* command (helper library, config, or fragment) |
| 31 | `d08e74cd35dfde07` | `draw_flange_2d.lsp` | `b` | Structural steel / rebar / scaffolding / framing tool |
| 32 | `1c451f494522e013` | `geometry-wnrf-plan.lsp` | `d` | Defines no standalone C:* command (helper library, config, or fragment) |
| 33 | `5e0830e770c6bb12` | `PsUcart . MFATTCART.lsp` | `f` | User prompts contain non-English accented wording |
| 34 | `5ae5271642c35759` | `03_layers.lsp` | `g` | Duplicate, thin/unverified routine, or superseded by hand-audited curated picks and street-design SDS tools |
| 35 | `a85d55971ceaa266` | `DelObjectsNotOnAnyViewport.LSP` | `g` | Duplicate, thin/unverified routine, or superseded by hand-audited curated picks and street-design SDS tools |
| 36 | `ecdc57dbab0c8e1b` | `08) QUICK LAYER (NL).lsp` | `g` | Duplicate, thin/unverified routine, or superseded by hand-audited curated picks and street-design SDS tools |
| 37 | `b30d812241215fb3` | `MatchPropReverse.lsp` | `g` | Duplicate, thin/unverified routine, or superseded by hand-audited curated picks and street-design SDS tools |
| 38 | `1b4f7a2bfa80cb67` | `hwdrawtabletop.lsp` | `b` | Machining / CNC / sheet metal / 3D solid / specialized industry tool |
| 39 | `6d179d2174c53cbe` | `FLAT3DPOLY.lsp` | `a` | Part of Civil 3D / vertical repository (xoloUno/c3d-lisp) |
| 40 | `9f822a672f9872cd` | `LAY_COMUN.lsp` | `d` | Defines no standalone C:* command (helper library, config, or fragment) |
| 41 | `f02ba4293c4f3e9f` | `act-chainage.lsp` | `f` | Did not PASS in AutoLISP emulator (UNSUPPORTED: Needs FUNCTION:ACT:UNDO-START (AutoLISP function "ACT:UNDO-START" is not defined/implemented)) |
| 42 | `591a6eb5d1ec9820` | `PIVR - Point In Verteces Record.lsp` | `f` | Did not PASS in AutoLISP emulator (FAIL: Runtime error: bad point value: (0.0 0.0 nil) (point)) |
| 43 | `2b2d59a798a23fba` | `lisputil.lsp` | `d` | Defines no standalone C:* command (helper library, config, or fragment) |
| 44 | `08f64a361fcdeecf` | `BlockBatchEdit.lsp` | `g` | Duplicate, thin/unverified routine, or superseded by hand-audited curated picks and street-design SDS tools |
| 45 | `34ff9752a6e10007` | `004_TNT_PACKAGE_00_SYSTEM_ALL.lsp` | `a` | References Civil 3D Aecc* COM/ActiveX objects |
| 46 | `bc2830318eedfce4` | `k7dc0.lsp` | `f` | Filename, comments, or prompts are in a non-English language |
| 47 | `c4df63731ce9f7a4` | `FirstdialogBox.lsp` | `e` | Contains hard-coded private server path or personal phone number |
| 48 | `d4e02ec0aa7826bc` | `PLPT.lsp` | `f` | Prompts or interface text use a non-Latin script (not usable in English) |
| 49 | `c944b24ee65eb9de` | `PP_DEL_ZERO_LINES.lsp` | `f` | Filename, comments, or prompts are in a non-English language |
| 50 | `b3517f44ed784ba7` | `LAYR-SEE.LSP` | `a` | Part of Civil 3D / vertical repository (barrelvoyage410/CIVIL3D-CUSTOM-PROGRAM-COLLECTION) |
| 51 | `9e909d9cfc1b9da4` | `BC_TC_Cogo_from_LineSegments.lsp` | `f` | Broken in AutoLISP parser (Parse error: Extra right parenthesis ')') |
| 52 | `3611b9cc2bf03021` | `run.lsp` | `g` | Duplicate, thin/unverified routine, or superseded by hand-audited curated picks and street-design SDS tools |
| 53 | `edb79cd7e1b250f0` | `annotateDoorHinges5.lsp` | `b` | Architectural / building / interior / millwork tool |
| 54 | `9be3cdb4c06fbae8` | `into-the-database-1.lsp` | `g` | Duplicate, thin/unverified routine, or superseded by hand-audited curated picks and street-design SDS tools |
| 55 | `91a57583b85167e6` | `LM-BurstUpgraded.lsp` | `g` | Third-party re-upload of a Lee Mac routine (linked directly to author site instead) |
| 56 | `f2c260dc7d9c79ce` | `AUTO-0282.lsp` | `g` | Duplicate, thin/unverified routine, or superseded by hand-audited curated picks and street-design SDS tools |
| 57 | `978acc3c7e2a25b1` | `table_fixture.lsp` | `d` | Defines no standalone C:* command (helper library, config, or fragment) |
| 58 | `9628456a606274e1` | `matrix.lsp` | `d` | Defines no standalone C:* command (helper library, config, or fragment) |
| 59 | `0ecd50fc5aa425d4` | `ACADE_WireManipulation.lsp` | `a` | Targets an AutoCAD vertical product |
| 60 | `7927c0810c44a53f` | `bench.lsp` | `d` | Defines no standalone C:* command (helper library, config, or fragment) |
| 61 | `9d2a2f2879e2304b` | `BgColor.lsp` | `e` | Contains hard-coded private server path or personal phone number |
| 62 | `015e99af206d0694` | `HDTK_GenerateFrame.lsp` | `f` | Prompts or interface text use a non-Latin script (not usable in English) |
| 63 | `2b64ccebd7f05a47` | `definiuj_nowy_pret.lsp` | `f` | Prompts or interface text use a non-Latin script (not usable in English) |
| 64 | `1aa6225da51da688` | `Suma Text (ST).lsp` | `f` | Filename, comments, or prompts are in a non-English language |
| 65 | `3674263bdcc4dd81` | `(BS) Thay the Block nay bang Block khac.lsp` | `g` | Duplicate, thin/unverified routine, or superseded by hand-audited curated picks and street-design SDS tools |
| 66 | `a69341a5eea9a6f4` | `AUTO-0736.lsp` | `g` | Duplicate, thin/unverified routine, or superseded by hand-audited curated picks and street-design SDS tools |
| 67 | `5d2d6ef7a4c899a4` | `GM_LOTE.lsp` | `d` | Defines no standalone C:* command (helper library, config, or fragment) |
| 68 | `ee197cb2db4a188a` | `compat-layer.lsp` | `d` | Defines no standalone C:* command (helper library, config, or fragment) |
| 69 | `977d45a99154daa4` | `TGIRRLoaderCore.lsp` | `d` | Defines no standalone C:* command (helper library, config, or fragment) |
| 70 | `5cdf92c6842f6052` | `camber.lsp` | `f` | Prompts or interface text use a non-Latin script (not usable in English) |
| 71 | `d6f9437aa340bd0b` | `bota_help.lsp` | `a` | Targets Civil 3D / Land Desktop / Softdesk |
| 72 | `ebb20c6a943157ac` | `BatchPEDIT.lsp` | `f` | User prompts contain non-English accented wording |
| 73 | `4a7b2386aa270af0` | `add-entitys-to-block.lsp` | `d` | Defines no standalone C:* command (helper library, config, or fragment) |
| 74 | `50fd507341f8674c` | `1foozj.LSP` | `f` | Did not PASS in AutoLISP emulator (FAIL: Runtime error: sslength: bad argument type) |
| 75 | `f14c72b81e59a5fc` | `Tc-修改字高.lsp` | `f` | Filename, command name, or encoding uses non-English script or mojibake |
| 76 | `eb71405ea51a7aec` | `001_TNT_LAYER_SYNC_ALL.lsp` | `b` | HVAC / plumbing / piping / sewer / MEP tool |
| 77 | `dd4c0ba3fe8dfcfd` | `SB.LSP` | `d` | Defines no standalone C:* command (helper library, config, or fragment) |
| 78 | `cd0b79eabfd73e63` | `foou.lsp` | `f` | Did not PASS in AutoLISP emulator (FAIL: Runtime error: sslength: bad argument type) |
| 79 | `582f46a3d130e229` | `AUTO-0491.lsp` | `g` | Duplicate, thin/unverified routine, or superseded by hand-audited curated picks and street-design SDS tools |
| 80 | `ef726e7b9a3b1be1` | `szybkie_lustro_bez_kasowania_oryginalow.lsp` | `f` | Prompts or interface text use a non-Latin script (not usable in English) |
| 81 | `0c7ce763d398bf12` | `SEND___MORE___MONEY-1.lsp` | `f` | Did not PASS in AutoLISP emulator (FAIL: Runtime error: Execution stopped: exceeded step limit (500000)) |
| 82 | `b774a7160c355945` | `UPSLayer.LSP` | `f` | Prompts or interface text use a non-Latin script (not usable in English) |
| 83 | `edb59ccecf98e281` | `3DCIRC.LSP` | `f` | Did not PASS in AutoLISP emulator (FAIL: Runtime error: bad argument type: numberp: nil (/)) |
| 84 | `ea59c2f8117e8ba7` | `project_1.lsp` | `d` | Defines no standalone C:* command (helper library, config, or fragment) |
| 85 | `43893bee20210e7f` | `AUTO-0088.lsp` | `g` | Duplicate, thin/unverified routine, or superseded by hand-audited curated picks and street-design SDS tools |
| 86 | `d9454ff43e189a62` | `pllength.lsp` | `g` | Duplicate, thin/unverified routine, or superseded by hand-audited curated picks and street-design SDS tools |
| 87 | `02cb0be6c82a3fe3` | `ct_bndry.lsp` | `d` | Defines no standalone C:* command (helper library, config, or fragment) |
| 88 | `e996a392311eb0a9` | `M3_PRT_305_COROA_INTERNA_R0_FINAL.lsp` | `f` | Filename, comments, or prompts are in a non-English language |
| 89 | `07db0d6ada1d996e` | `BatchAttributeEditorV1-5.lsp` | `d` | Developer helper library / wrapper, not an end-user drafting tool |
| 90 | `c2da392f3389a216` | `proxy-probe.lsp` | `g` | Duplicate, thin/unverified routine, or superseded by hand-audited curated picks and street-design SDS tools |
| 91 | `4fc7ec3e554f1046` | `linha_de_chamada_PRO.lsp` | `f` | Filename, comments, or prompts are in a non-English language |
| 92 | `f33be8b0c358d6fd` | `ljfc.lsp` | `f` | Prompts or interface text use a non-Latin script (not usable in English) |
| 93 | `952597baedabc882` | `Read-Att-Prompt.lsp` | `d` | Defines no standalone C:* command (helper library, config, or fragment) |
| 94 | `85a425e1dee60508` | `Allplot14.lsp` | `f` | Prompts or interface text use a non-Latin script (not usable in English) |
| 95 | `a54d82800fc42e81` | `tworz_pret_w_widoku.lsp` | `f` | Prompts or interface text use a non-Latin script (not usable in English) |
| 96 | `2f2b157f38d2ae55` | `BtachPolyLine.lsp` | `f` | Prompts or interface text use a non-Latin script (not usable in English) |
| 97 | `2fe10e9d3f090f06` | `77_LoBan-LB1-LB2-LB3.lsp` | `g` | Duplicate, thin/unverified routine, or superseded by hand-audited curated picks and street-design SDS tools |
| 98 | `39f157286d2a5d9f` | `Myline.lsp` | `g` | Duplicate, thin/unverified routine, or superseded by hand-audited curated picks and street-design SDS tools |
| 99 | `e11cb256accb8556` | `14. Thay đổi góc của Hatch (HA).LSP` | `f` | Prompts or interface text use a non-Latin script (not usable in English) |
| 100 | `34c2666a48fe3884` | `2foM.LSP` | `f` | Did not PASS in AutoLISP emulator (UNSUPPORTED: Needs COMMAND:MAPCLEAN (AutoCAD native command "MAPCLEAN" is not implemented in emulator)) |
