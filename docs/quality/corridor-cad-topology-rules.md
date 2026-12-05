# Corridor CAD Topology Rules & Scaling Playbook

**Applies to:** Street Design Studio existing-conditions CAD extraction, LADOT/LA BOE corridor overhauls, `/poc/` datasets, and citywide basemap regeneration (`pipeline/asset_inventory/`).  
**Governing standards:** LADOT CAD Standards (Feb 2005, Plates 8–16), LA BOE Standard Plans (`S-410`, `S-442-4`, `S-481.0`, `S-481.1`), CA MUTCD (2026 / 2014 Rev. 8), and ADA Chapter 4.

---

## 1. Plain-Language Engineering Invariants (Zero-Tolerance Rules)

Every corridor or intersection GeoJSON and `.DXF` produced by SDS must pass **all 14 automated checks** in `pipeline/asset_inventory/topology_audit.py` with **0 violations** before release:

| # | Rule | Why It Matters on a Real Plan Sheet | Hard Audit Limit |
| :-: | :--- | :--- | :---: |
| 1 | **Back of sidewalk never crosses a curb line** | Property/back-of-sidewalk (`E-PL`) sits behind the sidewalk; crossing a curb (`E-CURB`) puts the property line in the street. | `0` crossings |
| 2 | **Curb lines are continuous** | Tile boundaries and tiny GIS breaks (`0.3–8.0 ft`) must stitch into continuous curb runs with `0.5 ft`-rounded circular curb return arcs. | `0` seam gaps |
| 3 | **Back-of-sidewalk lines are continuous & corners meet cleanly** | Collinear gaps stitch continuously (without ever bridging across a curb), and corner lines extend to meet cleanly behind curb returns only when neither ray crosses a curb. | `0` seam gaps |
| 4 | **Zero duplicate curb or back-of-sidewalk segments** | Overlapping Z16 vector tile segments and double-digitized runs must be collapsed before export. | `0` duplicate segments |
| 5 | **Curb ramps reach the curb line (0.0 ft gap) & hug curved returns** | Front lip and flared wing corners project directly onto the curb face polyline so ramps never float in the sidewalk or poke into the gutter. | `0` floating ramps |
| 6 | **Curb ramps are proportionally to scale (LA BOE S-442-4 / ADA Ch. 4)** | `4.0 ft` clear throat; run depth scales to real local sidewalk width (`6.0 ft` standard 1:12 run on sidewalks `≥ 10 ft`, stepping cleanly down to `2.5–5.5 ft` on narrower sidewalks) with proportional `6.0–9.0 ft` flared wings. Zero ramps may cross back-of-sidewalk. | `0` out-of-scale / `0` SW crossings |
| 7 | **Driveways are straight 90° curb-to-sidewalk connections** | Rebuilt perpendicular to the curb face (`90.0°`) directly to the back-of-sidewalk line with LADOT Plate 13 bowtie diagonals. | `0` duplicates (`< 10 ft`) |
| 8 | **Crosswalks stay strictly inside opposite curbs** | Multi-pass detections collapse to one crosswalk per leg, oriented perpendicular to the street and clipped `1.0 ft` inside opposite curb faces (preferring OpenCV Aerial CV when available). | `0` stacked / overhanging |
| 9 | **No striping crosses a curb or another line perpendicularly** | Stop bars have zero gaps; DYCL never ends in a floating gap; no lane line, bike line, or DYCL passes perpendicularly through a stop bar, crosswalk, curb, or intersecting stripe. | `0` stripe×stripe / `0` stripe×curb |
| 10 | **Multi-source duplicate assets resolved** | Same-code MUTCD signs within `19 ft` merge (keeping LADOT/official attributes while preserving Mapillary `streetview_url`), curb ramps dedupe within `8.5 ft`, driveways within `10.5 ft`, and Mapillary 3D point detections cluster by physical separation. | `0` duplicates |
| 11 | **Global `0.5 / 0.0 ft` rounding** | Every normalized length, width, depth, span, and curb-return radius rounds to the nearest `0.5 ft` (`0.0` or `0.5`). | `0` unrounded dimensions |

---

## 2. Exact LADOT CAD Layer & Color Mapping

| Asset Category | LADOT Layer | Color / ACI | Linetype |
| :--- | :--- | :--- | :--- |
| Concrete curb, curb returns, 90° driveways, curb ramps | `E-CURB` | Cyan (`#00FFFF`, ACI 4) / White (ACI 7) for driveways & ramps | `CONTINUOUS` |
| Back of sidewalk / property line | `E-PL` | Yellow (`#FFFF00`, ACI 2) | `CONTINUOUS` |
| Striping (DYCL, lane lines, stop bars, crosswalks, arrows) | `E-STRP` | Magenta (`#FF00FF`, ACI 6) | `CONTINUOUS` / `LANELN` / `BIKELN` |
| Traffic signs & signposts | `E-SIGN` | White (`#FFFFFF`, ACI 7) | `CONTINUOUS` |
| Traffic signal poles, mast arms, heads, ped signals, cabinets | `E-SIGEQ` | Blue-Cyan (`#00A5FF`, ACI 140) | `CONTINUOUS` |
| Streetlights, utility poles, fire hydrants | `E-SIGCIVIL` | White (`#FFFFFF`, ACI 7) | `CONTINUOUS` |

---

## 3. Mandatory Topological Execution Order (`normalize_assets`)

Never reorder these passes — downstream passes depend on clean upstream geometry:

1. **Pre-deduplicate & bridge striping:** Bridge faded solid markings and resolve multi-source duplicate same-code signs (`≤ 19 ft`), curb ramps (`< 8.5 ft`), and driveways (`< 10.5 ft`).
2. **Curb continuity & arcs FIRST:** Remove duplicate curb segments, stitch open curb endpoints (`≤ 8.5 ft`), fit `0.5 ft`-rounded circular curb returns, and index all curbs in a 60-ft spatial hash grid (`curb_segs`, `curb_grid`).
3. **Curb-guarded back-of-sidewalk overhaul:** Split/trim any raw GIS back-of-sidewalk segment that crosses a curb `1.5 ft` clear; remove duplicate segments; stitch open sidewalk endpoints (`≤ 8.5 ft`) ONLY if the bridge never crosses a curb; close perpendicular corners ONLY if neither extension crosses a curb; run a final zero-crossing sweep.
4. **Crosswalk deduplication & curb clipping:** Prefer OpenCV Aerial CV over point-derived Mapillary clusters within `28 ft`; clip each crosswalk `1.0 ft` inside opposite curb faces.
5. **Non-crossing striping topology:** Snap stop bars cleanly to DYCL; extend/trim DYCL and longitudinal lines to transverse barriers; trim any stripe crossing a curb; run all-pairs perpendicular striping trim (`stop_bar > double_yellow > solid > broken`) so zero stripes cross perpendicularly.
6. **Derived geometry:** Rebuild 90° driveways curb-to-sidewalk; snap & scale LA BOE S-442 curb ramps to local sidewalk width with zero back-of-sidewalk crossings.

---

## 4. Imagery Computer Vision Fusion & Physical Clustering Radii

When scaling to new corridors or citywide LA with open-source imagery:

- **Street-level 3D CV (`pipeline/asset_inventory/mapillary_cv.py`):**
  - Requires `MAPILLARY_ACCESS_TOKEN` in the environment (never hardcoded or committed).
  - Pulls `mly_map_feature_traffic_sign`, `mly_map_feature_point`, and `mly1_public` (`image` layer only via `only_layers` filter) across Z14 tiles, clipped to **`65 ft`** of corridor centerlines (`36 ft` for pavement markings/crosswalks).
  - Physical clustering radii to collapse multi-pass sightings cleanly:
    - `mutcd_sign` (same code): `26 ft` · `signpost`: `24 ft` · `traffic_signal_head`: `22 ft` · `pedestrian_signal_equipment`: `22 ft`
    - `traffic_signal_cabinet`: `42 ft` · `fire_hydrant`: `45 ft` · `streetlight`: `40 ft` · `utility_pole`: `35 ft`
    - `pavement_marking` (same symbol): `24 ft` · `crosswalk`: `34 ft` (oriented perpendicular to nearest street centerline).
  - Every detected feature stores the nearest geotagged `streetview_url` (`https://www.mapillary.com/app/?pKey=<id>`) for 1-click field verification.
- **Overhead Aerial CV (`pipeline/asset_inventory/aerial_cv.py`):**
  - Fetches live Esri World Imagery Zoom-20 (~0.40 ft/px) tiles at major intersections.
  - Masks strictly to `±26 ft` of street centerlines (`±12 ft` for DYCL) and excludes the central `22 ft` intersection box for longitudinal striping so DYCL and lane lines stop cleanly at approaches.

---

## 5. Reproducible Commands to Scale & Verify

```bash
# 1. Regenerate a single corridor or all 3 flagship LA corridors with real imagery CV
MAPILLARY_ACCESS_TOKEN="<token>" python3 -m pipeline.asset_inventory.la_corridors_poc

# 2. Rebuild any arbitrary LA corridor / bounding box using the reusable CLI
python3 -m pipeline.asset_inventory.rebuild_basemap_overhaul --bbox <minLon,minLat,maxLon,maxLat> --out out.geojson

# 3. Run the hard 14-invariant LADOT/LA BOE Topology Audit Gate (must exit 0!)
python3 -m pipeline.asset_inventory.topology_audit --all-corridors

# 4. Run unit tests + real-Chromium visual QA (inspect screenshots!)
python3 -m unittest pipeline/test_asset_inventory.py -v
SDS_POC_QA_SHOT_DIR=/tmp/sds_qa python3 -m unittest pipeline/test_poc_browser.py -v
```

**Never skip visual inspection:** Automated topology checks prove zero geometric violations, while Chromium screenshots with the **Aerial Photo** toggle ON prove real-world alignment and drawing legibility.
