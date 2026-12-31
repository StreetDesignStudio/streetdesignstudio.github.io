# CAD blocks: how they are built

## Phase 1–3 issuer schedules and object markers

For the current sign release, follow [AGENTS.md](../AGENTS.md) and the
[native drawing review](native_sign_review.md). The historical static format
below describes the original legend catalog. New SDS sign geometry has separate
requirements.

- The 2,065 AC1015 catalog originals are sign legend cells. Never treat cell
  bounds, insertion scale or printed legend height as physical face dimensions.
  Keep existing downloads available with their individual findings.
- The AC1018 object markers are full-size in inches, centered at the origin.
  The model consists of closed LWPOLYLINE contours and solid HATCH entities.
  The 14 designs have no lettering. The two comparison sheets use geometry
  only. Do not add INSERTs, codes or metadata inside the art.
- On the sign page add an exact issuer row or a shared federal marker to the
  schedule. Save the legend and DWGs from the cart. The optional palette
  expects the full extraction folder and uses one tool per original. Insert
  at file scale in an inch drawing. Use the placement record to rotate
  horizontal type 2 callouts by 90 degrees. Do not stretch one panel to
  stand in for another size.
- The manifest, issuer reader and package worker bind each file to a SHA-256
  digest. Review the geometry from the actual reopened file when updating
  the preview contours. Metadata and aliases belong in the schedule,
  printable legend and placements.json. A digest proves byte identity only.
- Run the repository checks and the assembled BlockLab browser test to verify
  the package, source paths, case-sensitive identities, measured contours and
  rejected corrupt bytes. Verify palette insertion, saving, reopening, plotting
  and measured overlays separately in the native host.

## Full-size panels and symbols

Download the [drawing set](https://streetdesignstudio.github.io/downloads/sign-faces/sign-faces.zip)
or use the size selector on the sign and CAD pages. The files are in inches
with center insertion. Each size retains its issued layout. The separate
placement list identifies the cells on each geometry-only sheet. Install
the included SDS SHS C60 STOP font before opening a STOP drawing or a
sheet containing it. This subset supports only STOP. The legend is one
editable MTEXT with centered attachment. Never substitute a system font.

The published manifest gives the federal archive member and SHA-256,
drawing sheet, printed size, producer, effective scope of each crosswalk,
entity counts and comparison results. Dates in the bindings are drawing
dates. Check legal effective dates independently in the adoption register.
A hand suffix identifies the actual orientation. Only the 24 by 6 ADOT
OM2-2aH binding reuses a rotated vertical file. No local alias is implied
by a federal search result. User release authorization leaves engineering
acceptance open.

For an isolated rebuild, put the seven FHWA SHS ZIPs from ARCHIVES in
WORK/federal and the ACadSharp 3.8.67 NuGet package from marker_color_review.py
in WORK/acadsharp.zip. Fetch the six ADOT PDFs listed under source in
the manifest as WORK/az-OM101-1.pdf, az-OM101-2.pdf, az-OM3-a.pdf,
az-OM2-2a.pdf, az-OM1-2.pdf and az-OM4-2.pdf. Use the .NET 8 SDK, Node
and the Python packages listed in sign_faces.py. Run these in order.

    python3 pipeline/sign_faces.py WORK
    python3 pipeline/sign_face_check.py WORK
    python3 pipeline/adot_sign_faces.py WORK
    python3 pipeline/sign_face_release.py WORK
    python3 pipeline/test_sign_face_release.py

Rebind the catalog digest and script versions after rebuilding. Review
geometry changes independently before developing further crosswalks. A
fresh writer run may change timestamps and DWG hashes. HATCH order and
the adjacent closed contour for every exterior and hole are checked after
independent decoding. All spaces and block definitions are inspected.
SHS curves are flattened with a 0.001 inch control-point deviation bound.
The 10 pixel/inch screen comparison uses original SHS colors and the STOP
font at the measured cap height. It cannot measure physical retroreflectivity,
host font substitution, plot style, insertion or printed legibility.

The Texas W2-4 18 inch stem differs from the full-size plate. Washington
W2-5 has different dimension rounding. Neither is bound to those issuers.
The S1-1 page margin, W6-5 30 inch page padding and asymmetric W24-1L
36 inch media box remain documented separately from the artwork extents.
See MUTCD 1D.06, 17 USC 105, and FHWA's
[letterform statement, footnote 24](https://mutcd.fhwa.dot.gov/resources/interim_approval/ia5rptcongress/ch5.htm#fn24).
The STOP subset is constructed from published letterforms. ADOT panels
are independent constructions of the printed numeric design dimensions.
Do not include any agency software, page artwork, logos or state source
files in the release.

## Historical CAD workflows

The legacy static library uses AutoCAD 2000 (AC1015), opens
as block references (never loose geometry), and is read back by LibreDWG and LibreCAD libdxfrw
before it is published. Dynamic blocks are AutoCAD 2018 (AC1032), written by ODA File Converter.

## Tools (local builds)

- LibreDWG `dxf2dwg` / `dwg2dxf` and LibreCAD `libdxfrw` `dwg2dxf`, pinned in the dxf-to-dwg skill.
- `ezdxf`, `shapely`, `pymupdf`.
- ODA File Converter 27.10 (`dpkg -i` the .deb; headless with `xvfb-run -a`, needs `libopengl0`):
  DWG and DXF in any version, dynamic block objects kept.
- cadkit (`cargo install cadkit-cli`): reads MicroStation DGN v7 and v8 (`cadkit info`, `cadkit
  convert --dxf-version r2018`; a sheet's figures can sit in its second model, `--model 1` for SVG).

## Signs: `sign_cells.py`

```
python3 pipeline/sign_cells.py build --libredwg <dir> --libdxfrw <libdxfrw dwg2dxf>
```

- One block INSERT at 0,0, the lower-left corner of the 1.025 x 1.2 in LADOT legend cell, plus
  one MTEXT code (ROMANS, bottom center, 0.095 in, shrunk to fit 0.96 in).
- Faces are scaled to fit 0.92 x 0.86 in, centered at (0.5125, 0.745). Units: plotted inches.
- Output: `data/reference/sign-cells.zip`; publishing swaps these in by record id.

### Groups, standard-face blocks and descriptions (2026-11-29)

- Six groups only, from `sign_names.GROUPS`: Regulatory, Warning, School, Temporary traffic control, Guide and
  route markers, Object markers. `sign_names.group(name)` sorts every block; there is no catch-all group on any
  page, filter or DWG catalog. Download folders and the master catalog headings follow these groups.
- Standard-face blocks: `build_additional_signs.py` draws common signs that had no drawing (ranked by plan and
  manual use, California status, at most 48 in) from the SHS chart into `additional-sign-blocks.zip`
  (118 records), plus (2026-11-29) 148 California signs sized from Caltrans specification sheets
  (`data/reference/ca-sign-spec-sizes.json`, size read from each sheet and checked against the face aspect; sheets
  where the table was ambiguous were read by eye) and 239 more CA-adopted federal signs: 505 records.
  Faces that came out blank or solid (yellow CA faces, logo panels) are left out.
- Traced faces are one solid HATCH with every ring as a path, simplified to 1.2 px of the 1000 px trace
  (about 0.1% of the sign): drawings are about a third of their first size and look the same.
- Hand: `sign_names.handed()` makes W1-4(LT), W1-4(L) and W1-4L one sign, so plan-set drawings of a handed
  sign fold into the standard one (1,523 blocks). `sign_cells.py build` fits them to the cell; `plan_face_blocks.publish()` publishes them and
  the CAD Store lists them with the native drawings (`data-face="standard"`). 1,523 blocks in all.
- Fourth block (2026-12-16): the 11 FHWA chart faces that had no block of any kind: M4-9c, OM2-1H, OM2-1V,
  OM2-2H, OM2-2V, OM4-1, R4-17, R10-13, W18-1, and the left hands W2-7L and W24-1L. The chart draws the right
  hand of those two under the plain code (the nearer side road, or the first curve, is on the right: FHWA
  MUTCD 2009 Figure 2C-9 for W2-7, and the same rule as W1-4L and W1-4R for W24-1), so the left-hand block is
  the chart face mirrored (`MIRRORED`). Sizes not in the CA table are the first row of the SHS dimension
  table. Type 2 object markers have nothing dark on the chart: the panel edge and reflectors are drawn as
  lines (`OUTLINED`). 754 records in the pack, 1,534 cells.
- Adding faces: `python3 pipeline/build_additional_signs.py <dxf2dwg> CODE ...` builds only the named codes and
  carries every other member of the pack over unchanged. Then hydrate the native geometry
  (`python3 pipeline/cad_blocks/web_entities.py`) and fit the new records to the cell with
  `sign_cells.refresh(ids, libredwg, libdxfrw)`, which also leaves every other cell unchanged.
- Master DWG: holds every published sign block, native drawings and standard-face and plan-face blocks
  alike, one definition per sign at true size, placed once on a contact sheet laid out by `sign_names.group`.
  `master_catalog.py` builds it from the identity-corrected native master and the browser geometry, reads it
  back with both readers and writes `catalog-master.patch.zst` with its pin `catalog-master.json`; the site
  build only applies the pinned patch (`master_catalog.apply`, called from `native_sign_identity.apply`).
  Rebuild after any change to the sign records, standard faces included:
  `python3 pipeline/master_catalog.py build --libredwg <dir> --libdxfrw <libdxfrw dwg2dxf>`.
  `check_sign_names.py` fails when the pinned master does not hold the published blocks and sizes.
- Every coded sign carries a description: the SHS name, then `data/reference/sign-descriptions.json`
  (`sign_descriptions.py`, also written into sign pages and the chart), then the base code, then the group.
- One sign, one record: a plan drawing whose standard name is another record's sign folds into that record as
  a variant on its page (`cad_sign_catalog.collect`, `fold`), with a redirect from its old page.
  `check_duplicates.py` fails if two chart records share a name. Codes on the CA deletion notice keep the
  wording the plans used.

### Faces drawn from the chart vectors: `svg_sign_faces.py` (2026-12-18)

- The FHWA chart art (`public/signs/*.svg`) is filled paths only. `face_document` reads each fill as ink or
  sheeting by the same color rule as `build_issued_block_faces.monochrome` and writes the face with the
  chart's own lines and cubic Beziers (hatch edge paths and B-splines). Sheeting painted over ink becomes a
  hatch island. A yellow, orange or lime field keeps its panel edge as an outline (the largest field only).
  Ink mostly outside the panel (the largest painted outline) is chart annotation, such as alternate legends
  and hand markers printed beside warning signs, and is left out as `isolate_issued_panel` does for traces. Faces whose paint order
  cannot be written that way (a light fill crossing an ink edge, a symbol under a red slash) raise
  `ValueError` and keep the traced face; 679 of the 751 chart vectors convert.
- `build_additional_signs.py` uses the vector face for every chart code that converts (441 of 754), fitted
  to the published panel size like the traces were. Traced faces had dropped the panel edge and white margin.
- `python3 pipeline/svg_sign_faces.py --plan-faces <dxf2dwg>` redraws `PLAN_FACES`: plan legend
  reproductions of an unchanged chart sign (R10-23, R10-6, R3-17b, W8-26a, the R15-1 crossbuck) whose
  legend crops are too coarse to trace.
- Then `sign_cells.refresh(ids, ...)`, `master_catalog.py build`, `master_catalog.py subsets` (move the two
  subset pins aside first: the hydrate inside it checks them against the old master) and `sign_collection.py`
  for the expanded master. Its `--options` are the published `data/sign-block-options.json` without the
  supplement rows, with the new cell checksums and sizes. `test_svg_sign_faces.py` checks the packs.

### Sign lettering: `reletter_signs.py`, `chart_faces.py`, `fhwa_alphabets.py`, `sign_spelling.py`

- Faces whose chart artwork matches (aspect, overlap, same words and numbers on a re-read) are rebuilt
  from the SHS chart; other legend lines are read (OCR consensus, at least two agreeing readings),
  spell-checked against the sign vocabulary (`pip install wordfreq`) and redrawn in FHWA Standard
  Alphabets (`data/reference/fhwa-alphabets/*.pfa`, from the FHWA Alphabets PDF). Symbols, unreadable
  lines and parts of words are left as drawn.
- `python3 pipeline/reletter_signs.py --dump new.json` writes nothing; review every changed face before
  `--write`. Readings can differ between runs: publish a reviewed run (`run_pack(..., use=...)`).
- After writing: `sign_cells.refresh(ids, ...)`, `center_sign_legends.refresh_previews(ids)`, and a new
  master patch (`MASTER_LETTERING` in `cad_block_package.py`, applied after `MASTER_FIX`).

### Official sign editor: `build_official_sign_templates.py` (2026-12-19)

- `public/js/sign-official.json` is generated from the pinned FHWA 2024 SHS faces and pinned Caltrans
  specification crops. Variable legends are measured from the paths they replace; the preview and CAD
  export then use the matching FHWA alphabet series, cap height, tracking, baseline and official face art.
- D1-3 now provides the 78 x 60 in three-line destination layout. Its `Horton`, `Hanover` and `Liberty`
  specimens measure as 8 in Series D at face-unit baselines 1026, 2448 and 3870. Both full-width divider
  bands stay fixed face geometry. The source is `D01-03.svg` from
  `whizy76/mutcd-svg@e471f83eb6ec5cc00a78ff96d94f2194926ed71c`, SHA-256
  `7bdc18445c14b7caf9f5a7f0cbdfb9b11d120112c4bb66b81656ead47f9ceb0d`.
- The upper vertical arrow and lower horizontal arrow stay exact fixed SHS art. Only the middle horizontal
  arrow gets a left/right control, so the plain interface does not imply that the upper arrow can be rotated
  into a nonstandard state. The generator measures the official gap between the bottom legend and fixed lower
  arrow; longer bottom destinations stretch the face and both divider bands in whole inches, shift that arrow
  with the right side and preserve its clearance.
- Rebuild with `python pipeline/build_official_sign_templates.py`; run `pipeline/test_sign_editor.mjs` with
  Playwright and Chromium. The browser test checks all three line placements, both divider bands, middle-arrow
  mirroring, stretched `Beaverton` and `Sacramento` bottom legends without arrow collisions, and D1-3's own
  SVG/DXF/DWG exports and decoded DWG divider/arrow geometry. Native AutoCAD insertion,
  plotting and re-save remain release gates; passing the browser codec round trip does not claim those checks.

### LADOT S-438.0 Type B street-name blade

- `S-438.0-B` is a dimensioned reproduction of LADOT MPP 531 (02/2023), S-438.0 sheets 3–5 of 9, not a
  claim of publisher-vector artwork. The pinned PDF SHA-256 is
  `68a77f604f7fd583bb973260f97d5cfd466588f4f65ea39d420dde026637cfa2`.
- The blade has a 6 in main field and centered 4 in pendant, 24 in pendant span, R0.5 outer corners and the
  source's R5/R3.5 tangent transition. The source shows three 4 in half-width segments, so the bottom flat is
  8 in. A prior 12 in interpretation conflicts with the source and is not implemented.
- Street-name character counts select only the issued 30, 36, 42, 48, 54 and 60 in widths. The six pinned
  specimens are `Avenue 59 / 500`, `Sierra Bonita Av / 1100 S`, `Beverly Estate Dr / 1100`,
  `Calle Pedro Infante / 2900`, `Paseo de las Lomas Altas / 1300` and
  `Gabriel Garcia Marquez St / 100 N`.
- Both rows use the pinned FHWA Series B outlines. Adjacent glyphs use pair-specific 45% spacing, and word
  gaps equal the uppercase O outline width. Accents and tildes remain blocked until verified LADOT outlines
  are available; the editor does not silently substitute a browser or CAD font.
- Run `python pipeline/test_ladot_type_b.py` for static provenance/configuration checks and
  `node pipeline/test_ladot_type_b.mjs` for all six SVG-control, DXF, AC1015 signature and decoded-DWG geometry
  checks. `pipeline/test_sign_editor.mjs` covers the live controls and browser downloads. Native AutoCAD was
  **NOT RUN**; insertion, plot and re-save remain explicit release holds.

## Pavement markings

```
python3 pipeline/marking_blocks.py --pdf <Caltrans 2026 Standard Plans PDF> --libredwg <dir>
python3 pipeline/plan_marking_blocks.py --dxf <plan drawing as DXF> --libredwg <dir>
python3 pipeline/striping_blocks.py --libredwg <dir>
python3 pipeline/marking_library.py --libredwg <dir>
```

- True size in feet. One INSERT per drawing on layer `P-PMARK`; block geometry is a SOLID hatch
  plus its outline on layer 0, ByBlock; green fields keep ACI 3.
- Base point: the middle of an arrow's tail; the bottom center of words and symbols; top center of
  yield line triangles. Arrows point +Y; words read bottom to top for the approaching driver.
- Caltrans figures are matched by the width, height and area printed with them (`SHEETS` in
  `marking_blocks.py`, in each sheet's reading order). Unmatched figures stay out and are listed
  in `data/reference/marking-blocks-report.json`.
- Plan-drawing blocks are flattened at the scale they are placed at in the plan, then checked
  against a stated size (`SHAPES` in `plan_marking_blocks.py`).
- Striping: every Caltrans detail in `striping_db.py` becomes `CT-DET-<n>`, one full repeat along
  +X from the start of the reference line, stripes in marking colors (yellow 2, white 7, black
  contrast 250), 4 in markers; broken lines also go to `CALTRANS-STRIPING.lin` (feet).
- `PAVEMENT-MARKING-LIBRARY.dwg` collects every block for the Blocks palette Libraries tab (striping one
  detail per row). The same script renders `PAVEMENT-MARKING-LIBRARY.webp` from the DWG as read back, on
  pavement gray (#2e2e2e, dark enough that ACI 7 draws white).
- Colored fields under a white marking (`FIELDS`, the ISA's blue ACI 5 square) are their own hatch,
  written first so the white marking draws over them.
- `marking_blocks.py` replaces only its own `CT-A24*` catalog rows; striping `CT-DET-*` and plan
  `PM-*` rows stay. After changing `striping_db.py`, also run `python3 pipeline/build_linetypes.py`
  (line type pages and data).

## Line types and the dynamic block plan (revision 2, 2026-11-28)

- Striping detail blocks (`CT-DET-*`) are retired: lines are drawn with line types. `striping_blocks.py` stays for
  reference only; do not republish its blocks or `CALTRANS-STRIPING.lin`.
- `python3 pipeline/linetype_packages.py` writes `STRIPING-PLAN.lin` (feet), `SIGNAL-PLAN.lin` (feet) and
  `SURVEY-UTILITY.lin` (plotted inches) from `data/reference/plan-linetypes.json`, the line type tables read from
  the LA signing and striping, signal and survey drawings (ODA File Converter to DXF, ezdxf). Descriptions stay ASCII,
  no commas, 47 characters at most; text elements use the STANDARD style.
- `python3 pipeline/dynamic_plan.py` writes `build-kit/dynamic/DYNAMIC-PLAN.md` and `DYNAMIC-FAMILY-MAP.csv` from
  `data/reference/dynamic-plan.json`. Rules: a plan-library dynamic block is the master and is never stripped
  (states, flips, stretches, arrays, built-in setbacks stay); blocks merge only with the same base point and
  actions; defaults come from the plans (green-back bike lane marking, continental crosswalk 2 ft bar 3 ft gap,
  arrow set first type); markings carry the condition by layer, signal and survey blocks keep their condition states.
- Read dynamic parameters from a DWG with LibreDWG `dwgread -O JSON` (BLOCKVISIBILITYPARAMETER states,
  BLOCKFLIPPARAMETER, BLOCKLINEARPARAMETER and actions); ODA DXF keeps them only as proxy bytes.

## From Caltrans DGN (cadkit)

```
cadkit dump --json 2026_a24f.dgn > a24f.json
python3 pipeline/crosswalk_blocks.py --json a24f.json --libredwg <dir>
cadkit dump --json 2026__es-01a.dgn > es01a.json     (and es-01b, es-01c)
python3 pipeline/signal_blocks.py --json es01a.json es01b.json es01c.json --libredwg <dir>
```

- Individual 2026 Standard Plan DGNs download from the Caltrans DGN page (links on the page, e.g.
  `/-/media/dot-media/programs/design/documents/2026-dgn-files/2026__es-01b.dgn`).
- `cadkit convert` to DXF writes only the first model; read every model from `cadkit dump --json`.
- A24F: the crosswalks are in model 1 at Caltrans's example dimensions (bars 1 to 2 ft, spacing 1 to
  5 ft vary by the notes). Longitudinal lines on the ladder and diagonal are drawn by their outer
  edge only and end in break-line cells: build the band from the outer edge to the bar ends. Label
  breaks leave gaps in bar edges: bridge collinear gaps under 0.8 ft before forming faces.
- ES-1A to ES-1C place the Caltrans cell library (CTCELLIB; N = new, E = existing) with each
  description on the cell's row. The sheet model is 50 units per plotted inch (border 32.5 x 21 in,
  text 0.14 in = 7 units). Symbols publish at plotted inches, base point at the cell origin, layer 0
  ByBlock, inserted at the drawing scale. Unnamed cells take their name from the description and the
  NEW / EXISTING column. Descriptions that are symbols or sit on another row are in `OVERRIDE`.

## Names and layers (every family)

- `CT-<sheet>-<item>`: official Caltrans geometry (A24A to A24F, DET, ES-1A to ES-1C).
- Plan-library blocks from LA plan sets: `PM-` pavement markings, `SG-` signals, `SN-` signs, `SV-` survey
  and site features, then a descriptive item; `-DYN` marks a dynamic block; sub-blocks `<prefix>-SUB-<item>`.
- File name = block name; one-block files insert at 0,0.
- Sign blocks follow `sign_names.py`: one drawing per sign, named by the sign code in capitals, no spaces,
  only A-Z 0-9 hyphen and parentheses, at most 20 characters; posted speeds are `R2-1(35)` and the plain R2-1 is `R2-1(50)`, the value it draws; a sign with no
  code gets the words of its name (STOP-AHEAD). Names are never numbered. The sources (issued artwork, MUTCD
  drawing library, FP sign library, plan sets) each drew many of the same signs: `keepers()` publishes the
  best one (SOURCE_RANK) and retires the rest, whose designations become aliases. Two different signs that
  would share a name stop the build until one is named in `data/reference/sign-block-names.json`.
- A source library label is never a name: no CAL-, OR/OW/OB (old FP library codes), NLU-, FTP-, MOT-, SP-, SS,
  library numbers (41-0335) or specimen letters (D1-1-A). A face that is a standard sign takes its MUTCD or
  California code; anything else takes its own words. Each was set by looking at the face
  (`sign-block-names.json`); every drawing of a renamed source code follows it (`sign_names.renamed`).
  A hand-renamed drawing never displaces a drawing that already carries the code. CI: `check_sign_names.py`.
- Sign cards show the published size only. Source library, match status and geometry status are build records.
  After any change to the sign records rebuild the cells (`sign_cells.py build`) and the master catalog
  (`master_catalog.py build`, pinned in `catalog-master.json`); `check_sign_names.py` runs in CI.
- One arrow, one card: a mirrored arrow (`-R`, `-MIRROR`) is the Caltrans figure placed for the other hand. Its
  DWG stays for the dynamic families and the cart, and it is offered on the card of the figure it mirrors
  (`design_blocks.HANDED`), never as a card of its own. `check_duplicates.py` runs in CI.
- Insert layers: P-SIGN, P-PMARK, P-STRP, P-SIGNAL, E-SITE (labels on `<layer>-TEXT`). Inside blocks:
  0 ByBlock, green fields ACI 3, non-plotting geometry on Defpoints, states on E-, P-, R-, A- plus
  PMARK, SIGNAL, SIGN or SITE (P- layers white).
- Routes: signs/cad, markings/cad, signals/cad (signals, electrical, sign posts, survey symbols).

## Plan-library blocks: `plan_blocks.py`

```
python3 pipeline/plan_blocks.py --source westwood-ss=<S&S DWG> --source westwood-ts=<signal DWG> \
                                --source westwood-survey=<survey DWG> --libredwg <dir>
```

- ODA writes each source as DXF with every dynamic object as an ACAD_PROXY_OBJECT that keeps its bytes
  and owned handles. Each source is cut once to a trimmed library (the survey DXF is 106 MB), then each
  block and the source's library DWG are cut from that. Dynamic files are AutoCAD 2018 (the source
  version, where ODA restores proxies as native objects), static ones AutoCAD 2000.
- Add a block: one row in `SOURCES` (source block, standard name, label, page group). A layer the map
  does not know stops the build: add it to `STATE`, `TO_ZERO`, `NO_PLOT`, `GREEN` or `ALIASES`.
- Merging: identical definitions (geometry, nested blocks, dynamic bytes) publish once; a same-named
  block that differs keeps the first source's version (reported).
- One library per source drawing (STRIPING-PLAN-LIBRARY, SIGNAL-PLAN-LIBRARY,
  SURVEY-LIBRARY): dynamic data from two drawings cannot be merged outside AutoCAD.
- Stripped from every file: Civil 3D and Map dictionaries, page setups, material records, named views,
  ACDSDATA, unused styles, linetypes and application names, the survey's GEODATA (a block library has no
  project location) and empty nested blocks.
- Checks: proxy bytes per kept block unchanged, LibreDWG decodes native evaluation graphs and no proxies,
  model space holds block references only.
- `build-kit/dynamic/CAD-TOOLS.lsp` (`DYNEXPORT`) stays for drawings handled in AutoCAD; it is not published.
- Static blocks drawn in place at state plane coordinates (the left turn calming pieces) get their base
  point moved to the bottom center; polylines collapsed to one point are dropped. Dynamic blocks are
  never edited this way (their actions can point at vertices).
- Rebuilding re-encodes every file with a new timestamp: keep only new files and the libraries
  (`git checkout` the unchanged individual DWGs) so the repository does not grow for nothing.

## SSS CAD standard (every marking and signal block)

Rules live in `cad_standard.py`; `cad_normalize.py` applies them to every static block and is idempotent.
- Geometry on layer 0, color, linetype and lineweight ByLayer, so the insert layer (P-PMARK, P-SIGNAL,
  P-SIGN, E-SITE) sets how it plots. White is index 7 and prints black. Never exploded.
- Green field: FHWA IA-14 box centroid at luminance 21 = RGB 60, 144, 2, index 74 fallback. Red field:
  FHWA IA-22 box centroid at luminance 12 (IA-22 sets none) = RGB 157, 71, 58, index 13. True color needs
  AutoCAD 2004 or later, so marking and signal blocks are AutoCAD 2018 (ODA File Converter, read back by
  LibreDWG and libdxfrw). Sign blocks stay AutoCAD 2000.
- Field hatches have a frame on NOPLOT (plot off); their old plotting outlines move there.
- Placement: travel +Y; base on the reference line (limit line, crosswalk line, panel start) at the lane's
  left line. Words and legends centered in an 11 ft lane; STOP and WAIT HERE 8 ft before the line, KEEP
  CLEAR and BUS ONLY 8 ft past it (LADOT S-517.0, Westwood plans); arrows with the point 20 ft before the
  line (CA MUTCD 3B.20); bike symbols centered in a 5 ft bike lane; green panels and crossing dashes at the
  upstream corner on the bike lane line; sharrows 11 ft from the curb face (9E.09); crosswalks at the curb
  corner; striping details at the start of the reference line. Each card states its rule.
- Libraries (`block_libraries.py`, and the plan libraries in `plan_blocks.py`): one 24 x 36 in sheet per
  group (ARCH D, the Westwood TS-1 sheet), border, title line, one viewport at a standard scale.

Order after any block change: builder(s) → `cad_normalize.py` → `block_libraries.py` → `block_previews.py`
→ `cad_block_web.py` → `cad_audit.py`.

## Block cart and editor

- `cad_block_web.py` writes each block as AutoCAD 2000 DXF group codes (no handles) to
  `public/data/cad-block-entities/` with `index.json`; `test_block_cart.mjs` fails if a published block has none.
- `block-cart.js` (cards' Add buttons, side cart, layout options), `block-library-worker.js` (combined DXF
  from `public/cad-library/template.dxf.in`, sheet frames per group at the plan scale, LibreDWG wasm encode,
  ZIP with originals and ASSEMBLE.scr), `block-generators.js` (crosswalk, green bike crossing, green
  panel, limit line, pavement text; LADOT dots hatch at scale 10 as on the Westwood plans).
- Pavement text uses the FHWA elongated alphabet (`pavement_alphabet.py` → `public/js/pavement-alphabet.js`,
  Pavement Markings 10-1 to 10-7; the source U stops 4 grid squares short and its stems are extended).
  Letter pitch is the Caltrans A24D/A24E pitch (height / 4.8), base at the bottom center of the first line,
  lines 4 letter heights apart. The editor's Download DWG builds one block at 0,0 on P-PMARK.
- Pavement text lines hold at most 5 characters and 11 ft across (one lane); the editor refuses longer lines.
- Library and single-block drawings are in feet (`$INSUNITS` 2). The library sorts blocks by code by default;
  sign legends are always in sign-code order.
- After any sign face change, rebuild `DYNAMIC-SOURCE.dwg` (`dynamic_source.py`): sign states are read from
  the published sign drawings.
- Browser-combined blocks are AutoCAD 2000 and static; the script reinserts the originals for grips.
- Editor preview: a fixed frame per family (default extents up to 1.5 times, widened to the box's aspect), a
  scale bar and the overall size, so changing a dimension visibly changes the drawing. On phones the preview
  sits first and stays in view while fields change.

## Dynamic families: `dynamic_families.py`, `dynamic_source.py` and `DYNBUILD.lsp` (v6, plan revision 2)

- The build kit is back-end work, never a site page or a public download. It lives in `build-kit/dynamic/`
  (DYNBUILD.zip, the source drawing, the routine, the family map) and goes to Adrian in chat. The site
  publishes only finished blocks: after the AutoCAD run, each dynamic family is cut into the block libraries.

- `data/reference/dynamic-plan.json` is the plan; `dynamic-masters.json` holds the visibility states and
  parameters read from each -DYN master with LibreDWG `dwgread -O JSON` (rerun when a master changes).
- `python3 pipeline/dynamic_families.py` writes `dynamic-families.json` and `DYNAMIC-FAMILY-MAP.csv`
  (block, dynamic block, state, flip, scale). `dynamic_source.py --libredwg <dir> --libdxfrw <path>` writes
  `DYNAMIC-SOURCE.dwg` with the members as blocks and the build list as XRECORDs (DYN_FAMILIES).
- A family whose master is a -DYN block is extended: AutoCAD copies the master from `masters/` through
  ObjectDBX (dynamic data intact), adds each other member as a new visibility state, adds a rotation grip
  only if the master has none, and renames it to the plain name. Members already drawn as master states
  are not added. Every other family is built new.
- Caltrans ES cells (plotted inches) inside a feet family are placed at 20x (1 in = 20 ft); DYNSWAP
  divides the old insert scale by the same factor.
- One array action holds one spacing, so crosswalks are one array block per pattern (continental default,
  2 ft bar 3 ft gap), each with a length and a width grip.
- DYNSWAP (same file) replaces mapped static inserts in a plan drawing from DYNAMIC-LIBRARY.dwg.
- Publish: the user sends back DYNAMIC-LIBRARY.dwg and DYNBUILD.log; cut each family out with
  `plan_blocks.cut` (dynamic data byte for byte); never author parameters outside AutoCAD.

 `composed_blocks.py`

`python3 pipeline/composed_blocks.py --libredwg <dir>` writes blocks the plans draw as loose geometry
or typed text:
- Green bike crossing dashes, one per lane width the plan uses (5, 6, 6.5, 7, 8 ft): 2 ft green dash
  with the bike lane line segment on each edge, repeated every 8 ft along the path (ARRAYPATH).
- Two-line legends (KEEP CLEAR, BUS ONLY, WAIT HERE) from the published Caltrans word blocks, first
  word nearest the driver, 4 x the letter height between lines (CA MUTCD 3B.20 low-speed minimum).
Run `marking_library.py` and `block_previews.py` after it.

## Page pictures: `block_previews.py`

`python3 pipeline/block_previews.py [--only CODE ...]` converts each published marking and signal DWG with
ODA (dynamic blocks show their saved state) and writes an SVG to `public/block-previews/<route>/`.
Markings: pavement gray, field colors, green fields behind symbols. Signals: black on white. Only the
block is drawn (no base point marker). The page build stops when a block has no picture.

`python3 pipeline/block_info.py` writes `data/reference/block-info.json` (base point in words, visibility
states from the DWG's dynamic-block data via LibreDWG `dwgread`, filled area per plotted color and state);
the card pop-up shows it. It also writes one picture per visibility state with the insertion point marked
(`public/block-details/<route>/<stem>/<n>.svg`) and redraws dynamic-block card pictures in their proposed
state. Run it after `block_previews.py`.

The pop-up works like a product quick view: the drawing, its states as options that switch the picture and the
area figures, the insertion point in words, size, Add to cart and Download DWG. Pages that offer DWGs carry no
Page PDF action.

## Audit: `cad_audit.py`

`python3 pipeline/cad_audit.py --libredwg <dir>` reads every published DWG back and checks version, block
references only, file = block name, layers, units, header styles, zero-length lines, repeated vertices,
empty blocks and path names. Run it after any change; only `sign-blocks/master.dwg` (a source drawing)
may report findings.

## Lessons

- Header references must resolve. ezdxf names dimension style ISO-25 without defining it;
  `r2000_document()` sets Standard. A dangling style became a null handle in every DWG.
- Fail the build on any `dxf2dwg` warning.
- Caltrans marking sheets are rotated 270 degrees: visual up is +x of the unrotated page.
  Outline stroke width differs by sheet (0.48 or 0.72 pt); grids are 0.12 pt with a `<n> GRID` note.
- Roman numerals on those sheets use a symbol font: `Î` = I, `Ï` = V.
- Printed areas run 4 to 9 percent above the traced outline area; size must match within 0.06 ft.
- Several grid notes can sit near a figure; pick the one whose scale makes the figure agree with
  the dimensions printed beside it (the bike lane arrow is on a 6 in grid next to 1 ft grids).
- Fill needs two readings: nesting (holes cut only their parent, so a bike frame crossing a wheel
  joins) and even-odd (Type VIII's overlapping heads). Keep the one closer to the printed area,
  and hatch the resulting region, not the raw loops.
- Numerals print in pairs with one area; match digits by size in reading order and check the pair.
- Wind hatch rings by nesting depth (outer counterclockwise, holes clockwise) so counters and
  wheel rings stay open in every renderer.
- libdxfrw `dwg2dxf` does not overwrite an existing output file: read back into a fresh path, or a
  stale file passes for the new one.
- Plan-set blocks are often drawn at display scale and placed at a fraction of it (words at 1/3,
  bike symbols stretched). Bake the placed scale in.
- PyMuPDF reports a single straight stroke with a zero-area Rect, and Rect union drops empty
  rects. Build figure boxes from stroke points (LEFT is drawn only with straight lines).
- Dimension and extension lines share the grid stroke weight. A grid needs at least four lines
  each way; dashed centerlines are never grid (Type V's centerline gave a false scale).
- No grid (Type V), or a grid note that disagrees with every printed dimension both ways (ISA:
  drawn on a 4 1/2 in grid, noted 6 in): scale by the figure's own dimensions (text within 30 pt).
  With a grid drawn, pick the dimension that makes the grid a whole half inch; otherwise the
  largest that fits both sides. Then check against further printed dimensions or the area.
- A printed dimension or area can be wrong. Publish on independent evidence and say so in
  `SHEETS`: Type II (L) is 6'-9" (its halves equal Type II (B) and the through head; printed
  7'-0"), the bike symbol without rider is 5.2 ft2 (printed 7, the rider symbol's value), the ISA
  white area is 7.1 ft2 (printed 9; checked on four dimensions instead).
- Caltrans and LA-area CAD symbol libraries are MicroStation DGN v8 and .cel; cadkit reads them.
  ODA File Converter does not read DGN.

## Existing-conditions base map kit (2026-11-30)

- Rule book `data/reference/basemap/rules.json` (ids S, Q, G, M, I, P, D, L, R; HALT or FLAG; auto or process;
  each rule links its site source). `basemap_page.py` writes it to /cad/base-map/ on every build.
- Layer map `data/reference/basemap/layer-map.json`: one layer per drawn type, NOPLOT and NOPLOT-REVIEW never plot.
  A partial base map keeps its own layers (L1); the map names a layer only when the drawing has none for that type.
- Template: `python3 pipeline/basemap_template.py MARKING_DWG_DIR` (the built site's downloads/markings/cad)
  writes `public/downloads/cad-tools/BASEMAP-EXISTING.dwt`: feet, R2000, line types, ROMANS, the layers and the
  68 legend blocks. Encoded with ODA File Converter, because LibreDWG drops the no-plot flag; read back by both readers.
- Checker: `python3 pipeline/basemap_check.py DRAWING [--layers MAP] [--flags]` (MAP: a copy of the layer map
  pointed at the drawing's own layers) reads the DWG through LibreDWG, checks tags
  (XDATA app SSS_BASEMAP: source, confidence H/M/L, role), entity types, elevations, curb deflections and
  kinks, gaps and overruns, centerline ends, stop line angles, offsets on the 0.5 ft grid and legend centering.
  Exit 1 on any HALT; `--flags` writes squares and notes on NOPLOT-REVIEW. `test_basemap_check.py` plants
  15 faults and runs in CI.

## Still open

- Every A24A to A24E figure is published (57 entries). Striping details 36 to 36B are the
  channelizing line only; gore layouts follow the plan.
- ES-1C pull boxes, vaults, cameras, message signs and the HAR antenna are drawn as loose elements,
  not cells, so they are not published yet. ES-1B conduit line types are line samples, left out.
- The full CTCELLIB.cel is behind a page this workspace cannot reach; the ES sheets carry its
  traffic electrical cells.
- `sign-blocks/master.dwg` keeps its source drawing's insert on layer 0 and a few zero-length lines;
  its header dimension style is fixed by `master-fix.patch.zst` (ODA audit, applied in hydrate).
- Left out of the Westwood drawings: RR and RxR (Caltrans RXR covers them), the signal plan's BUS
  word (24 ft tall, not a standard size), the bollard and trash can icons (elevations, not plan symbols),
  dimension arrows, AutoTURN paths, bus stop layouts tied to locations, match lines and note flags.
- Westwood survey and signal-plan symbols whose abbreviation was not certain (GP, WF, BK1, BSL, NEW ML,
  20ML R) are left out until named.

## Tool palettes for the whole libraries

`pipeline/tool_palettes.py` runs in the site build (after the landing pages) and writes `downloads/cad-tools/CAD-TOOL-PALETTES.zip` (the six library drawings with their palettes, for `C:\CAD\BLOCK-LIBRARIES`) and `downloads/cad-tools/TOOL-PALETTES-ONLY.zip` (kept on Pages so `/cad/tool-palettes/` can rewrite the folder in the browser). One palette per sign group and per library drawing; tool name = block name, tooltip = catalog description, picture 64 px. Settings in `data/reference/tool-palettes.json`. After any change to a library drawing, re-pin which blocks it holds (`python3 pipeline/tool_palettes.py libraries <DXF folder>`, DXF copies made with ODA) and the marking, signal and survey pictures (`python3 pipeline/tool_palettes.py images`, needs `rsvg-convert`). The sign palettes must list exactly the blocks of the sign master pin, or the build stops. Not yet loaded in AutoCAD.

## Block catalog download

`pipeline/block_catalog.py` runs after the tool palettes and writes `downloads/cad-tools/BLOCK-CATALOG.xlsx` and `.csv`: one row per block of the sign master and the five library drawings (1,864 blocks), with description, discipline, group, library drawing, tool palette, dynamic flag, federal and California master membership, and absolute links (block page, single drawing, whole libraries). Sign descriptions: `sign-descriptions.json`, then the published size-table names (FHWA first), then `data/signs` names; hand, value and (MOD) variants take the name of the sign they vary, and signs with no published name get their MUTCD series or group. Whole-library links point to the CAD landing because files over 1 MB move to the download store under hashed names. The workbook is written without extra packages; `test_block_catalog.py` checks it parses.

## Custom library tool palette (block cart)

The block cart's "Tool palette" option adds `TOOL-PALETTES/` to the cart ZIP (`public/js/palette-pack.js`, loaded by `block-library-worker.js`): one palette named after the library title, a label per block group, a tool per block with its 64 px picture (drawn in the page from the block preview, because workers cannot draw SVG) and description. Tools point at the folder the user types: static blocks at `<folder>\<TITLE>.dwg`, dynamic blocks at their original drawing in `<folder>\individual\`. Same file format as `tool_palettes.py`. `pipeline/test_palette_pack.mjs` checks it.

## Complete illustrated sign collection

The build starts with 1,537 individual sign cells. Both the Astro finish hook and
the focused publication path run `pipeline/sign_library.py` on that same input.
The supplement adds 528 static AC1015 sign cells. Its 317 verified reference
sizes and 211 normalized cells are distinguished in the catalog. Treat all
cells as sign-legend graphics. Never use normalized dimensions as panel sizes.
The published example faces for G85-4(CA) and G85-11(CA) retain the clipped
destination lettering in the agency artwork.

The 1,850 illustrated cards include 2,065 separate DWG choices. The drawing
selector keeps sheet records and alternatives together. Plan references without
verified artwork remain separate. The two dated size-table collections keep
their original scopes. The site-wide master and ZIP contain the entire set.

### Reproduce and verify

Join the numbered parts in order, then use the baseline options from the
unmodified build. The archive holds hash-checked DWGs, DXF fragments, paired
artwork, the option table, geometry index and readback measurements.

```sh
cat data/reference/sign-supplement.zip.0?? > /tmp/sign-supplement.zip
sha256sum /tmp/sign-supplement.zip
python pipeline/sign_collection.py --options /path/to/baseline/data/sign-block-options.json \
  --supplement /tmp/sign-supplement.zip --work /tmp/new-sign-master \
  --libredwg /path/to/libredwg/bin --libdxfrw /path/to/dxfrw-dwg2dxf
```

Compare the digest with PACK_HASH in sign_library.py. The master is pinned to
the verified baseline, option inventory, patch and output hashes. Regenerate
the pins after a deliberate drawing change. Inspect both readbacks before
publishing new pins. The existing master contains layer 0 inserts, repeated
vertices and zero-length lines. The expanded master has the same audit categories.

For a source rebuild, use the frozen sign-supplement-input.json with
extract_ca_charts.py, extract_ca_ttc.py and extract_fhwa_releases.py. Combine
the images and manifest arrays from extract_ca_other.py and extract_ca_spec.py
in the directory passed to build_sign_supplement.py as `--more`. The source
scripts retain publisher references, figure locations and identification checks.
Check every replacement against the issued panel. The build fails on duplicate
blocks, mismatched geometry, missing artwork or an unreachable DWG.

After publication preparation, run test_sign_collection.py, test_sign_search_browser.py,
test_sign_cart_editor.py, test_catalog_vector_previews_browser.py and the full
BlockLab catalog parity check with `--all-geometry`. The search test uses CHROME_BIN.

### Editable legends in the sign editor

Install the TrueType files in `public/downloads/sign-fonts/SDS-SHS-fonts.zip` before opening a new editor drawing. The editor writes one MTEXT per measured lettering run. Fixed plate words also use MTEXT. Closed polylines describe the remaining panel and symbol outlines. Schedule names and quantities belong in the project and CSV. The preview uses the source glyph paths for visual comparison.

Use `python3 pipeline/editor_fonts.py` with fontTools to rebuild the font bundle, metrics and fixed-legend map. Update the script hash in library.js when the map changes. The B, C, D, E, EM and F styles use the standard alphabets. B45 retains LADOT spacing. T and S suffixes select measured tracking and word gaps. X styles reproduce the specified letters of individual plate words. To change those words, choose a complete series verified for that sign. No generic CAD font is an acceptable substitute.

Run `pipeline/test_sign_fonts.py`, `pipeline/test_sign_project.mjs`, `pipeline/test_sign_editor.mjs` and `pipeline/test_ladot_type_b.mjs`. Verify the host resolves each file, preserves cap heights and kerning, and plots against the correct plate before engineering acceptance. These editor tests do not certify the separate legacy catalog.

### Additional issuer sheets

Run `pipeline/sign_issued.py` after the federal and Arizona build. Provide the PDFs for ODOT Sign Policy and Guidelines (or.pdf), ITD Sign Supplement (id.pdf), Utah Standard Highway Signs Supplement (UT.pdf), and Caltrans R26K, R26L, R30C, R30D, R30E and R30F named by printed code. The three Florida packages use the hash-pinned entries 7, 20 and 24 in florida-sign-packages.json as FL-7.zip, FL-20.zip and FL-24.zip. Use the ACadSharp version pinned in sign_faces.py. Review and refresh the geometry hashes and loader pins after regenerating the archive.

Each extra sheet is composed directly in model space. Compare each decoded path and every MTEXT run in drawing order with the proposed geometry. No supplied commercial fonts are copied. The state word subsets carry the specified lettering, spacing adjustments and measured placement. The Utah and Florida drawings use the printed overall widths. Check kerning in the receiving host. The Florida PDF timestamp describes the source, not an effective date. State sheets cover only the files listed in their placement tables.

### Shared District and Colorado sheets

Run `python3 pipeline/shared_sign_sheets.py WORKDIR` after the two sign builds. Save the publications under the filenames listed in SOURCES and CO_SOURCES and the CDOT index as cosigning.htm. The generator compares the source hashes, table rows, decoded marker paths, text, border radii and placements before adding references and two sheets. No second copy of an individual file is created.

DDOT §§44.13.1 and 44.13.2 invoke SHS and impose the STOP minimum. Use the 30, 36 and 48 inch files according to the applicable roadway and size table. Treat WMATA flags and DDOT parking signs separately under §44.13.4. Colorado's sheet only covers shared FHWA W2-1 and W2-2 left and right designs listed in the warning book linked by CDOT. The 88 supplemental plates retain their independent status. Field applicability and native plots require additional proof.

### Jurisdiction source review and full-size panels

Use the Caltrans panel workflow for each issuer. Pin the source and page, measure the panel, classify the drawing objects and exclude dimension lines, labels and unrelated sheet content. Convert verified word runs to editable MTEXT. Keep the measured font beside the drawing and install it before opening. A word subset only covers the declared run. Inspect for substitutions in the target host.

* `issuer_panels.py` reads the Idaho p. 13 and Washington p. 22 glyph measurements and the distinct 18-inch T-intersections in Arizona and Texas. Run with the source directory containing the issuer PDFs named in the script plus the pinned ACadSharp archive.
* `bindingEvidence` in the manifest records measured plate matches and standard adoptions separately. The section, six size columns and column indices apply to the specific table and edition. Asterisks refer to the original footnotes. Keep special panels separate. Printed dimensions take precedence over a reduced page illustration. Review any conflict before adding an alias.
* `issuer_masters.py SOURCE MANIFEST AREA ...` uses each original DWG and its independent decode once per sheet. It preserves order and text styles, writes no INSERTs and places metadata outside the drawing. Confirm every offset, point, font and color against the individual files.
* `data/phase123/oda-reopen.json` binds the open, save, reopen and second save to each source hash. The two native views must agree. Structural records do not authorize extra graphical entities. This evidence leaves insertion, plotted comparisons and actual font selection open. Keep the previous DWGs available.
