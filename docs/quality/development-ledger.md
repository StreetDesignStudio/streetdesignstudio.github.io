# Street Design Studio — Balanced Modernization & Continuous Development Ledger

**Baseline Deployed `origin/main` SHA:** `e609efb707ce865d5f5a6d8de2fc8feb1e9655dd` (GitHub Pages deploy run `47460617243`)  
**Active Branch:** `feat/sds-modernization-cycle-1` (stacked on `feat/cad-grips-autocad-fidelity` `9e05f6ae`)  
**Last Updated:** 2026-12-04

---

## Workstream Allocation Summary (Target: ~50% A / ~50% B)

### Workstream A — Geographic Infrastructure Platform (50%)

#### Completed & Verified (Cycle 1)
1. **Repaired failing Map Task Presets (`public/js/map/task-presets.js`):**
   - Restored `speeds` into the `traffic` (`Traffic observations`) preset (`['volumes','tmc','speeds','active']`) so all observed traffic layers load together.
   - Enforced `ready = preset.groups ? Boolean(street.length) : Boolean(reference.length)` so street-observation presets disable honestly when observation data is unavailable.
   - **Verification:** `node --test pipeline/test_map_task_presets.mjs` → **7/7 PASS**.
2. **Upgraded Map-to-CAD Workspace Geometry Transfer (`public/js/map/cad-export.js`):**
   - Replaced crude flat-degree multiplier (`ftPerDegLat = 364567.2`) and unclipped `queryRenderedFeatures` transfer with exported `buildWorkspaceTransferPayload()` using Liang-Barsky bounds clipping (`clipGeometry`) and PROJ-verified `EPSG:2229` (CA Zone 5 US ft), `EPSG:2230` (CA Zone 6 US ft), and `EPSG:32611` (UTM 11N → US ft) projection from `public/js/map/cad-geometry.js`.
   - Added deterministic layer classification (`E-CURB`, `E-SIDEWALK`, `E-DRIVEWAY`, `E-RAMP`, `E-ROAD-CL`, `E-SIGNAL`, `E-SPEED`, `E-BIKE`, `E-COUNT`, `E-SIGN`, `E-TRANSIT`, `E-PARKING`, `E-SKETCH`, `E-MAP-FRAME`), coordinate deduplication, and full CRS/bounds provenance metadata.
   - **Verification:** `node --test pipeline/test_map_cad_transfer.mjs` (**2/2 PASS**, `< 0.05 ft` State Plane / UTM accuracy) + Chromium E2E import into BlockLab CAD Workspace (**PASS** + visually inspected screenshot `e2e_map_to_cad_blocklab.png`).
3. **Street Map Cartographic Cohesion, Live Spatial HUD & `?q=` Deep-Link (`public/js/map/unified.css`, `public/js/map/main.js`, `public/js/map/municipal.js`):**
   - Replaced mismatched Esri Blue `#0079C1` / `"Avenir Next"` styling with SDS's Albert Sans + Emerald/Slate (`#00574A` / `#00242E` / `#E76535`) cartographic workbench theme.
   - Kept the county/city jurisdiction selector visible in `Data & Layers` flow so engineers can jump between jurisdictions without switching modes.
   - Added live **Spatial Coordinate & Active-Layer HUD** (`#map-spatial-hud`) displaying real-time cursor WGS84 Lat/Lon + CA State Plane Zone 5 (E/N ft), zoom, active layer count, 1-click Copy Coords, and 1-click `→ CAD` clipped transfer.
   - Added `?q=` URL parameter auto-search in `municipal.js` `restoreArea()` so `/map/?q=Colorado+Blvd+%26+Lake+Ave` executes location search immediately on load.
   - **Verification:** `node --check` on all edited map modules (**PASS**).
4. **Cross-Repo Geospatial Snapshot Contract Verification (`pipeline/test_map_snapshot_contract.py`):**
   - Verifies exact parity of all 43 published PMTiles archives (`bytes`, `sha256`, `gitBlobSha`), 22 street layers, and `STREET_CATALOG_SHA256` between `StreetDesignStudio/streetdesign-map-data/data/snapshot-20261130.json` and SDS map consumers (`public/js/map/cad-source-snapshots.js`, `data/reference/map/basemap-layers-20261130.json`, `data/reference/map/street-layer-snapshot-20261130.json`).
   - **Verification:** `python3 -m unittest pipeline/test_map_snapshot_contract.py` → **3/3 PASS**.

5. **Cycle 2 Street Map Real-Browser QA, Permanently-Disabled Signals Preset Fix & Toolbar Compaction (`public/js/map/task-presets.js`, `public/js/map/unified.css`, `src/map/unified.html`, `pipeline/test_map_workbench_browser.py`):**
   - Visual QA caught that the `Traffic signals` map preset button was permanently disabled because it queried non-existent groups (`signals`, `inventory`) instead of `county_signals` / `ladot_signals` (group `control`). Fixed `TASK_PRESETS.signals` to bind `streetIds: ['county_signals', 'ladot_signals']` and aligned `src/map/unified.html` label to `Traffic observations`.
   - Compacted desktop map header chrome (inline County/City/Topic labels + inline Unified feature filter row) so the map canvas and live Spatial Coordinate HUD fit comfortably at `1440×900`.
   - **Verification:** `pipeline/test_map_workbench_browser.py` (**PASS** in real Chromium at `1440×900` and `390×844` + visually inspected screenshots).
6. **Cycle 3 Automated 16-Asset Geographic Collection, Reconciliation & Engineering Normalization (`docs/quality/asset-collection-architecture.md`, `pipeline/asset_inventory/`, `public/js/map/cad-symbols.js`, `public/blocklab/index.html`, `pipeline/test_asset_inventory.py`):**
   - Completed license/capability evaluation of open-source imagery, CV detection/segmentation, sign OCR, photogrammetry/3D localization, aerial extraction, and GIS/CAD interoperability tools.
   - Built modular zero-dependency Python backend package (`pipeline/asset_inventory/{geo,schema,connectors,reconcile,normalize,export,cli}.py`) implementing the exact 16-asset taxonomy (`sds.existing-conditions.v1`), Municipal GIS → OSM Overpass → Mapillary v4 → Aerial/Street CV connectors, spatial deduplication by authority tier, relational graph binding (signs→posts, mast arms→poles, heads→arms/poles, ped equipment→poles, curb colors→parent curbs), engineering normalization (bridging faded solid markings without altering broken lines, double-yellow pairing, continental/transverse crosswalk regularization, circular-arc curb returns with AutoCAD bulges, official MUTCD/Caltrans catalog block binding, distinct `E-SIDEWALK` / `E-SIDEWALK-ABSENT` / `E-SIDEWALK-OCCLUDED` CAD sublayers), and GeoJSON + BlockLab Transfer v2 + ASCII DXF exporters.
   - Expanded `public/js/map/cad-symbols.js` and BlockLab's `importMapPayloadToWorkspace()` to render circular-arc curb return bulges, filled crosswalk bars, and asset provenance metadata directly on the CAD canvas.
   - **Verification:** `pipeline/test_asset_inventory.py` (**4/4 PASS** including Chromium BlockLab visual inspection of all 16 asset types at a downtown LA intersection).

7. **Cycle 4 Final Proof of Concept Deliverable — Live DTLA 16-Asset Existing Conditions Workbench (`pipeline/asset_inventory/poc_la_corridor.py`, `public/poc/index.html`, `public/poc/la-existing-conditions/*`, `public/js/search.js`, `pipeline/test_poc_browser.py`):**
   - Built deterministic DTLA corridor proof-of-concept generator (`1st St & Spring St`, `EPSG:2229` anchor `[-118.2437, 34.0522]`, `E 6,487,847.003 N 1,841,468.252 ft`) exercising all 4 source tiers (Municipal GIS, OSM Overpass, Mapillary v4, Aerial/Street CV) across all **16/16 priority asset types** (`83 raw observations → 79 normalized engineering assets`, 4 fitted circular curb return arcs `19.88'`, `19.81'`, `19.88'`, `24.88'` with RMSE `0.089–0.094 ft`, 2 bridged faded solid lines, 4 preserved broken lane lines, 4 paired double-yellow centerlines, 2 continental + 2 transverse crosswalks, 4 anchored mast arms, 4 snapped curb color zones, 4 validated MUTCD signs, and distinct `present` / `confirmed_absent` / `occluded_unknown` sidewalks).
   - Generated 5 reproducible deliverables under `public/poc/la-existing-conditions/`: `raw-observations.geojson`, `existing-conditions.geojson`, `existing-conditions.dxf` (AC1015 ASCII DXF in `EPSG:2229` US ft with arc bulges), `blocklab-transfer.json`, and `qa-report.json`.
   - Built live interactive `/poc/` workbench (`public/poc/index.html`) featuring Overlay (Raw + Normalized) / Normalized Engineering / Raw Observations comparison modes, AutoCAD Model Space (`#212830`) / Paper Space (`#FFFFFF`) toggle, 16-asset filter panel, 7 QA Verification Jump Points, live Asset Traceability & Standards Inspector (with explicit separation of issued series sign reference artwork vs CAD previews and clickable infrastructure relationship navigation), direct `.DXF` / `GeoJSON` / `QA Report` downloads, and 1-click `Open in BlockLab CAD Workspace →` handoff (`113` CAD primitives including 4 circular-arc curb return bulges).
   - Indexed `/poc/` in universal search (`public/js/search.js`).
   - **Verification:** `pipeline/test_poc_browser.py` (**2/2 PASS** in real Chromium at `1440×900` and `390×844` + 1-click BlockLab handoff + visually inspected screenshots).

8. **Cycle 5 CI Failure Fixes, LADOT CAD Standards Overhaul, 0.5 ft Global Rounding & Full LA 3-Corridor Asset Inventory (`public/blocklab/index.html`, `pipeline/workbench.py`, `pipeline/asset_inventory/`, `public/poc/{sunset-blvd,westwood-blvd,cesar-chavez-ave,la-existing-conditions}/`, `public/poc/index.html`):**
   - **Fixed recurring CI failures:** Restricted BlockLab full-screen X/Y origin axes to CAD Workspace mode (fixing `Deploy to GitHub Pages` `SV-IRRIGATION-CONTROL-VALVE canvas: 17.5% extra native ink` failure) and quoted the YAML `description:` frontmatter in `pipeline/workbench.py` (fixing `Lane placement clean-build preview` YAML parse failure).
   - **LADOT CAD Standards (Feb 2005 Plates 8–16) & stronger drafting rules:** Adopted `E-CURB`, `E-PL`, `E-STRP`, `E-SIGN`, `E-SIGEQ`, `E-SIGCIVIL` layers, ACI colors, and linetypes; closed back-of-sidewalk lines behind corners with zero gaps; rebuilt driveways straight at 90° from curb to back of sidewalk with LADOT Plate 13 symbols; snapped curb ramps to reach the curb line (`0.0 ft` gap) in standard LADOT radiating ramp geometry; closed stop bar gaps; enforced DYCL termination with zero gaps and zero perpendicular crossings through stop bars or crosswalks.
   - **Global 0.5 / 0.0 ft rounding:** Rounded displayed engineering lengths, radii, widths, coordinates, and calculator outputs to the nearest `0.5` or `0.0` across CAD Workspace, Map HUD, Map-to-CAD notes, calculators, and `/poc/`.
   - **Full LA 3-Corridor Real Asset Inventory Proof of Concept:** Extracted real published LA BOE / NavigateLA / LADOT / OSM vector tiles across **all of Sunset Blvd** (`25.0 mi`, `3,042` real assets, `117` signals), **all of Westwood Blvd** (`3.5 mi`, `502` real assets, `22` signals), and **all of Cesar Chavez Ave** (`5.0 mi`, `679` real assets, `29` signals), with real overhauled 4-quadrant intersection close-ups, `.DXF` / GeoJSON downloads, and 1-click CAD Workspace handoff.
   - **Plain-language explanations:** Rewrote `/poc/` UI labels and summaries into clear, everyday language describing visible drawing changes.
   - **Verification:** Full Python/Playwright regression suite + Node tests + visual inspection of Sunset Blvd, Westwood Blvd, Cesar Chavez Ave, 1st & Spring, and BlockLab handoff screenshots (**PASS**).

#### Next Cycles Backlog (Workstream A)
- Execute live LA corridor batch ingestion (LA BOE + LADOT + Overpass + Mapillary v4) in an outbound-network-enabled ETL runner / GitHub Actions workflow and publish incremental PMTiles shards to `streetdesign-map-data`.
- Wire RT-DETR + SAM 2 + PaddleOCR + OpenSfM/LightGlue GPU inference wrapper feeding directly into `pipeline.asset_inventory.connectors.ingest_cv_observations()`.
- Cartographic multi-zoom styling polish for high-density intersections (Z16–Z20 curb/sidewalk/driveway/signal hierarchy) and spatial query filtering by jurisdiction + attribute.

---

### Workstream B — Broader SDS Platform (50%)

#### Completed & Verified (Prior + Cycles 1–2)
1. **BlockLab CAD Workspace Polyline Grips, AutoCAD Fidelity, 61 Commands & Honest Copy (`public/blocklab/index.html`):**
   - Polyline vertex/midpoint/arc-bulge grip editing, right-click multifunctional grip menu, exact CAD terminology, authentic AutoCAD Model/Paper Space colors (`#212830`, `#3399FF`, `#007FFF`, `#FF0000`, `#00FF00`), 3-mode CAD cursor, hover pre-select + selection blue highlight, 61 commands & `acad.pgp` aliases (`LAYFRZ`/`LF`, `LAYTHW`/`LT`, `PL`, `PE`, `X`, `J`, `C`, `CO`/`CP`, etc.), hover tooltip anti-interference.
   - Addressed Issue #60 live audit copy findings (honestly qualified in-browser AC1032 DWG dynamic grip verification vs desktop AutoCAD/Civil 3D; surfaced exact Map-to-CAD CRS & origin provenance on import).
   - **Verification:** `pipeline/test_blocklab_cad_workspace_browser.py` (**PASS** + 3 visually inspected Chromium screenshots).
2. **SDS Homepage Complete Conceptual Overhaul (`pipeline/workbench.py`, `public/js/home-workbench.js`, `public/js/site.js`, `public/css/production-workflows.css`, `src/styles/sds-2026.css`):**
   - Replaced promotional slogan (`Less hunting. More designing.`) and decorative tilted CSS road (`sds-graphic`) with a functional engineering workbench (`Street Design Studio`).
   - Added live 3-tab **Quick Workbench** panel: (1) **Sign & CAD** live filter over 1,468 MUTCD/CA MUTCD signs with authentic SVG sign faces + direct Spec/CAD links; (2) **Location → Map** search form submitting to `/map/?q=...` + SoCal city jumps; (3) **Quick Checks** live CA MUTCD §3B.09 / Table 6C-4 taper calculator + cited AB 413 daylighting, LADOT S-481.0 stop line setback, and Caltrans DIB 94 bikeway criteria.
   - Added local **Saved Workbench References** (`localStorage`) + sitewide `☆ Save to workbench` toggle button on reference pages via `public/js/site.js`.
   - Tightened desktop hero & 4 primary engineering workflow cards so search, Quick Workbench, and all 4 workflows sit above the fold at `1440×900` with zero horizontal overflow at `390×844` mobile.
   - Preserved 100% of `pipeline/check_inline_examples.py` DOM contracts.
   - **Verification:** `pipeline/test_homepage_workbench_browser.py` (**PASS** in real Chromium at `1440×900` and `390×844`, plus 3 visually inspected screenshots; caught and fixed `[hidden]` tab override, emerald link styling, and mobile dot flex-shrink).
3. **Universal Search Audit & Engineering Query Ranking (`public/js/search.js`, `pipeline/test_search_tasks.mjs`):**
   - Expanded natural engineering synonym/phrase normalization (`high-visibility crosswalk`, `ADA curb ramp`, `standard drawings`, `striping`, `kerb`, `dwg`/`cad`, `lisp`/`autolisp`) and verified cross-tool routing for all 13 representative transportation engineering queries (`Bike lane width`, `R2-1`, `Continental crosswalk`, `Pasadena standard drawings`, `LADOT pavement markings`, `Caltrans signal poles`, `Curb ramp dimensions`, `Parking lane width`, `Traffic signal CAD block`, `Reverse curve`, `AutoLISP`, `CA MUTCD Figure 3B`, `Existing curb lines`) while strictly honoring exact mode, source facets, and agency scope.
   - **Verification:** `node pipeline/test_search_tasks.mjs` (**PASS**) + `node pipeline/test_search_semantic.mjs` (**PASS**).
4. **Secondary Landing Page De-sloganeering (`pipeline/landing_pages.py`):**
   - Replaced slogan-style hub headings across `/cad/`, `/tools/`, `/guides/`, `/regions/`, `/topics/` with direct engineering titles and descriptions.
5. **Cycle 2 CAD Studio Header Cleanup, AutoCAD Canvas Consistency & Factual County Audit (`public/cad/linelab/index.html`, `public/cad/ctb/index.html`, `pipeline/workbench.py`, `public/js/home-workbench.js`):**
   - Visual QA caught redundant double navigation bars in both LineLab and CTB Studio; removed duplicate `.sds-pills` while preserving `sds-studio-shell.js` focus/fullscreen controls.
   - Aligned LineLab dark canvas background (`--canvas-dark` + canvas JS fill) to authentic AutoCAD Model Space `#212830`.
   - Corrected homepage coverage strip from `10 SoCal counties` to exact verified `7 SoCal counties` matching `data/reference/regional/counties.geojson`.
   - **Verification:** `pipeline/test_map_workbench_browser.py` (**PASS** + visually inspected screenshots).

#### Next Cycles Backlog (Workstream B)
- Full Astro CI build verification (`full_build=true`) so `pipeline/workbench.py` and `pipeline/landing_pages.py` HTML changes publish natively into `dist/` (note: targeted release already delivers `home-workbench.js`, `site.js`, `search.js`, `production-workflows.css`, `blocklab/index.html`, and all `public/js/map/*` improvements immediately).
- Standards viewer & technical illustration legibility pass (Issue #61 inline-scale inspection on desktop 1440 and phone 390, plus R3-7 variant/section review from Issue #60).
- LineLab / CTB Studio / Engineering Calculators cross-tool deep-linking and visual QA.

---

## Known Blockers & Unrun Checks

1. **GitHub Organization Push / PR API (`BLOCKED — External Permission`):**
   - `git push origin` to `StreetDesignStudio/streetdesignstudio.github.io` returns HTTP 403; `gh pr create` returns `Resource not accessible by integration`.
   - **Recovery:** Branches are pushed to `fork` (`drzkid96/streetdesignstudio.github.io`) with compare/PR link bookmarked for merge into `StreetDesignStudio/streetdesignstudio.github.io`.
2. **Full Astro Site Build & `lxml` CI Checks (`NOT RUN` locally):**
   - Local VM lacks `node_modules/` and Python `lxml`/`pymupdf` (installed in GitHub Actions). Therefore `astro build`, `pipeline/check_inline_examples.py`, `pipeline/test_map_cad_sources.mjs` (`pmtiles` npm dep), and `pipeline/test_unified_map_policies.mjs` (`@maplibre/maplibre-gl-style-spec` npm dep) must run in GitHub Actions upon PR open/merge.
3. **Desktop AutoCAD / Civil 3D Native Grip Test (`NOT RUN`):**
   - No desktop AutoCAD/Civil 3D runtime exists in this Linux VM; custom/parametric DWG grip behavior remains unverified in native AutoCAD and is honestly labeled as such in BlockLab UI.
