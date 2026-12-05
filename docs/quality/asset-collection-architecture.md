# Street Design Studio — Automated Geographic Asset Collection & Engineering Normalization Architecture

**Scope:** Automated existing-conditions documentation, preliminary basemap development, and CAD/GIS interoperability for transportation engineering across Los Angeles County and Southern California.  
**Explicit Out-of-Scope:** Roadway condition assessment, pavement deterioration/PCI scoring, asset maintenance management, and infrastructure damage assessment.

---

## 1. Open-Source Resource Evaluation & License Matrix

Every candidate tool was evaluated for **engineering accuracy**, **redistribution/licensing**, **integration fit with SDS (`MapLibre + PMTiles + BlockLab + DWG/DXF`)**, and **operational footprint**.

### A. Imagery & Existing Inventories (Priority 1 — Always Ingest Before CV)

| Resource | Role in SDS Pipeline | License / Terms | Decision & Integration Status |
|---|---|---|---|
| **Municipal GIS (LA BOE, LADOT, LA County DPW, NavigateLA, Pasadena)** | Primary authoritative baseline for curbs, sidewalks, ramps, signals, meters, centerlines | Public open data (agency attribution required) | **ADOPT (Tier 1 Authority)** — Already published in `streetdesign-map-data` (43 PMTiles); ingested first by `pipeline/asset_inventory/connectors.py` |
| **Overpass API / OSM** (`drolbr/Overpass-API`) | High-coverage supplemental inventory for crossings, kerbs, sidewalks (`sidewalk=no` vs omitted), hydrants, streetlights, utility poles, traffic signs | **ODbL 1.0** (attribution + share-alike for derivative DBs; produced works permitted) | **ADOPT (Tier 2)** — Bounded Overpass QL builder & parser implemented in `connectors.py` |
| **OSMnx** (`gboeing/osmnx`) | Python street-network topology & intersection extraction | **MIT** | **OPTIONAL** — Useful for corridor centerline topology/bearing reference in full Python ETL; Overpass JSON suffices for point/linear asset ingestion |
| **Mapillary API v4 / mapillary-js** (`mapillary/api-demo`, `mapillary/mapillary-js`) | Pre-extracted street-level detections (`map_features`, `traffic_signs`, `detections`) + panoramic imagery viewer | API Terms + **CC BY-SA 4.0** imagery; derived vector facts usable with Mapillary attribution (verify commercial redistribution before publishing raw photos) | **ADOPT (Tier 2/3)** — Mapillary v4 GeoJSON & traffic-sign class mapper implemented in `connectors.py`; `mapillary-js` optional for QA inspection pane |
| **KartaView** (`kartaview.org`) | Supplemental street-level imagery & detections where Mapillary coverage has gaps | **CC BY-SA 4.0** | **ADOPT (Tier 3 fallback)** — Supported via street-level observation adapter |

### B. Object Detection, Segmentation & Sign Recognition (Priority 2 — Fill Municipal/OSM Gaps)

| Resource | Role in SDS Pipeline | License | Decision |
|---|---|---|---|
| **RT-DETR** (`lyuwenyu/RT-DETR`) | Fast transformer detector for poles, signal heads, cabinets, hydrants, signs | **Apache-2.0** | **RECOMMENDED Primary Detector** — Apache-2.0 (cleanest commercial/public redistribution vs GPL/AGPL alternatives), strong small-object recall |
| **YOLOX** (`Megvii-BaseDetection/YOLOX`) | Lightweight anchor-free detector for CPU/edge batch inference | **Apache-2.0** | **ADOPT (Light/CPU alternative)** — Permissive Apache-2.0, easy ONNX export |
| **GroundingDINO** (`IDEA-Research/GroundingDINO`) | Open-vocabulary zero-shot detector for rare/nonstandard California plaques, mast-arm attachments, ped push-buttons | **Apache-2.0** | **ADOPT (Pre-labeling / Long-tail QA)** — Best used to bootstrap training labels & inspect unusual assemblies |
| **SAM 2** (`facebookresearch/sam2`) | High-precision masks for crosswalk bars, pavement arrows, curb paint extents, cabinet footprints | **Apache-2.0** | **ADOPT (Prompted Mask Refinement)** — Prompt with RT-DETR/GroundingDINO boxes to extract clean polygons prior to geometric normalization |
| **MMDetection / MMSegmentation** (`open-mmlab`) | Training/benchmarking framework & aerial road-marking semantic segmentation | **Apache-2.0** | **OPTIONAL** — Heavy dependency stack; prefer standalone ONNX/PyTorch weights (RT-DETR + SAM2 + TorchGeo) unless fine-tuning custom aerial segmentation |
| **OpenCV Zoo** (`opencv/opencv_zoo`) | Lightweight ONNX models for CPU environments | **MIT / Apache-2.0** (per model) | **ADOPT (CPU Fallback)** |
| **Mapillary Traffic Sign Dataset (MTSD)** | Pretrained MUTCD/global traffic sign detector & classifier | **CC BY-NC-SA 4.0** (Non-Commercial!) | **RESTRICTED — RESEARCH ONLY** — Do **not** ship MTSD-trained weights for commercial redistribution; use public FHWA/Caltrans/MUTCD synthetic renders + openly licensed LA signs for redistributable models |
| **PaddleOCR** (`PaddlePaddle/PaddleOCR`) | Legend/speed-limit/street-name OCR on cropped sign panels (e.g., reading `R2-1` speed value `35` vs `45` or modified plaques) | **Apache-2.0** | **ADOPT (Primary Sign OCR)** — High accuracy on angled street-level sign crops |
| **Tesseract** (`tesseract-ocr/tesseract`) | Fallback OCR for clean orthorectified sign text | **Apache-2.0** | **FALLBACK** — Lower accuracy than PaddleOCR on tilted/shadowed street signs |

### C. Photogrammetry & 3D Geographic Localization

| Resource | Role in SDS Pipeline | License | Decision |
|---|---|---|---|
| **OpenSfM** (`mapillary/OpenSfM`) | Multi-view triangulation of street-level signposts, signal poles, mast arms & heads from sequential frames | **BSD-2-Clause** | **ADOPT (Primary Street-Level Triangulation)** — Built specifically for GPS-tagged street-level sequences |
| **LightGlue** (`cvg/LightGlue`) | Fast, robust cross-frame feature matching for street-level triangulation | **Apache-2.0** | **ADOPT (Feature Matcher for OpenSfM/COLMAP)** |
| **COLMAP** (`colmap/colmap`) | High-accuracy SfM/MVS for dense intersection reconstruction | **BSD-3-Clause** | **OPTIONAL (Complex Intersections)** |
| **Depth Anything V2** (`DepthAnything/Depth-Anything-V2`) | Monocular metric depth initialization when only a single street-level frame observes a sign/hydrant | **Apache-2.0** (ViT-S) / **CC-BY-NC-4.0** (ViT-L/B — check model card!) | **ADOPT WITH LICENSE GATE** — Use **Apache-2.0 small weights only** for redistributable pipelines; flag single-frame depth localizations as lower confidence than multi-view triangulation |
| **Open3D** (`isl-org/Open3D`) | Point-cloud plane/cylinder fitting (pole axes, mast-arm vectors, curb planes) with NOAA LARIAC LiDAR | **MIT** | **ADOPT (LiDAR + SfM Geometry Fitting)** |
| **VGGT** (`facebookresearch/vggt`) | Feed-forward multi-view 3D geometry estimation | Verify model weights license (non-commercial research terms apply to some checkpoints) | **HOLD (License Verification Required)** |

### D. Aerial Imagery, Geospatial Storage & CAD Interoperability

| Resource | Role in SDS Pipeline | License | Decision |
|---|---|---|---|
| **GDAL / Rasterio / Shapely / scikit-image** | Orthophoto reprojection (LARIAC / NAIP), vector topology, medial-axis & Hough/line-fitting | **MIT / BSD-3** | **ADOPT (Core Aerial ETL)** |
| **TorchGeo / Raster Vision** | Tiled semantic segmentation on NAIP/LARIAC aerial imagery (markings, crosswalks, curbs, sidewalks) | **MIT / Apache-2.0** | **ADOPT (Aerial Horizontal Geometry)** — Prefer TorchGeo for PyTorch-native tiled geospatial datasets |
| **DuckDB Spatial + GeoParquet** | Fast columnar storage & spatial joins for LA County-scale asset tables (`1M+` features) | **MIT / Apache-2.0** | **ADOPT (Primary Analytics & Incremental ETL Store)** |
| **PostGIS** | Multi-editor relational spatial DB if server-hosted editing is later added | **GPL-2.0** | **OPTIONAL (Not needed for static GitHub Pages + PMTiles architecture)** |
| **Tippecanoe + PMTiles + MapLibre GL JS** | Vector tile publication & browser rendering | **BSD-2 / BSD-3** | **ADOPTED (Already Canonical in SDS)** |
| **ezdxf** (`mozman/ezdxf`) + SDS native DXF/DWG writers | Standards-compliant CAD export | **MIT** | **ADOPTED** — Pure-Python stdlib DXF writer runs in zero-dep environments; `ezdxf` optional for extended DXF/DWG workflows |

---

## 2. Canonical 16-Asset Taxonomy (`sds.existing-conditions.v1`)

No asset classes outside these 16 priority categories are added:

| # | `asset_type` | Geometry | CAD Layer | Default SDS Catalog Block / Pattern |
|---|---|---|---|---|
| 1 | `pavement_marking` | LineString / Polygon / Point | `E-PMARK` | `LANELN`, `BIKELN`, `DBL-YEL`, `CT-A24A-*`..`CT-A24E-*` |
| 2 | `crosswalk` | Polygon / MultiPolygon | `E-XWALK` | Regularized LADOT `S-481.0` / `S-481.1` / CA MUTCD §3C.03 bars |
| 3 | `sidewalk` | Polygon / LineString | `E-SIDEWALK` | Continuous corridor + explicit `presence_state` |
| 4 | `curb` | LineString (+ arc returns) | `E-CURB` | Simplified polyline + circular-arc `curb_return` primitives |
| 5 | `curb_ramp` | Point | `E-RAMP` | Orientation azimuth + ramp configuration |
| 6 | `curb_color` | LineString (snapped to curb) | `E-CURB-COLOR` | `red` / `yellow` / `white` / `green` / `blue` extents |
| 7 | `mutcd_sign` | Point | `E-SIGN` | Validated official code from `public/data/signs-index.json` |
| 8 | `signpost` | Point | `E-SIGNPOST` | `SN-SIGN-POST-DYN` + ordered `panel_ids[]` |
| 9 | `traffic_signal_pole` | Point | `E-SIGNAL-POLE` | `SG-STANDARD-DYN` / `CT-ES1B-E-STANDARD-WITH-SIGNAL-MAST-ARM` |
| 10 | `mast_arm` | LineString (anchored to pole) | `E-MAST-ARM` | 2-pt engineering vector from parent `signal_pole_id` |
| 11 | `traffic_signal_head` | Point | `E-SIGNAL-HEAD` | `SG-VEHICLE-HEAD-RYG-DYN` / `SG-VEHICLE-HEAD-RYG-ARROWS-DYN` |
| 12 | `traffic_signal_cabinet` | Point / Polygon | `E-SIGNAL-CAB` | `CT-ES1B-NCNTRLCAB` / `SG-CONTROLLER-DYN` + oriented footprint |
| 13 | `pedestrian_signal_equipment` | Point | `E-PED-SIGNAL` | `SG-PED-HEAD-DYN` / `SG-PED-PUSH-BUTTON-DYN` |
| 14 | `streetlight` | Point (+ arm vector) | `E-LIGHT` | `SV-STREET-LIGHT-DYN` / `SG-LUMINAIRE-ARM-DYN` |
| 15 | `utility_pole` | Point | `E-UTIL-POLE` | `SV-UTILITY-POLE-DYN` / `SV-POWER-POLE-DYN` |
| 16 | `fire_hydrant` | Point | `E-HYDRANT` | `SV-FIRE-HYDRANT-DYN` |

---

## 3. Traceability & Engineering Normalization Rules

Every normalized feature emitted by `pipeline/asset_inventory/` preserves:
1. **`id`**: Deterministic stable identifier (`sds:<asset_type>:<grid>:<hash>`) supporting incremental updates without redundant reprocessing.
2. **`geometry`**: Normalized engineering geometry (WGS84 GeoJSON for GIS/PMTiles; `EPSG:2229` local US Survey Feet for BlockLab/DXF).
3. **`normalized`**: Explicit record of what normalization was applied (e.g., `faded_solid_bridged`, `broken_pattern_regularized`, `double_yellow_paired`, `continental_bars_regularized`, `circular_arc_return_fitted`, `snapped_to_parent_curb`, `snapped_to_signal_pole`), plus `standard_ref` and `catalog_block_id`.
4. **`raw_observations`**: Complete list of contributing source observations (`source_system`, `source_id`, `capture_date`, `confidence`, original raw coordinates/attributes) — never discarding source evidence.
5. **Non-redesign guarantee**: Faded solid lines are bridged only when evidence supports continuity; observed broken/dashed markings remain dashed and nonstandard installations are preserved faithfully rather than silently redesigned.
6. **Sidewalk absence integrity**: `presence_state` strictly separates `present`, `confirmed_absent`, and `occluded_unknown`.
