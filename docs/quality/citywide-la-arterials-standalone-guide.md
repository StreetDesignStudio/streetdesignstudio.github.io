# Citywide Los Angeles Arterial Roadway Inventory — Standalone Operator & Reproducibility Guide

## 1. Zero Runtime AI Dependency Architecture

This application runs **100% standalone** without ChatGPT, Claude, Gemini, Antigravity, or any LLM API, external AI agent platform, or recurring AI subscription.

- **Collection & Processing Engine (`pipeline/asset_inventory/`):** Pure Python 3.12 + OpenCV (`cv2`), NumPy, Shapely, SQLite3 (OGC GeoPackage 1.3), and public municipal GIS/imagery REST & PMTiles services.
- **Interactive Mapping, Inspection, Manual Correction & Export Workbench (`/map/` & `/poc/`):** Static ES modules + MapLibre GL + PMTiles consuming `/data/imagery-registry.json` and `/data/map-extracted-db/`.
- **Architectural Guard:** Automated test `pipeline/test_citywide_la_arterials.py::TestStandaloneZeroAIDependency` verifies zero runtime AI SDK imports or LLM API endpoints exist anywhere in `pipeline/asset_inventory/` or `public/js/map/`.

## 2. Authoritative Geographic Scope (City of Los Angeles — Not LA County)

All target segments are derived strictly from incorporated City of Los Angeles boundaries and authoritative City of LA roadway classifications:

- **City Boundary:** LA BOE NavigateLA `[414]` (`City Boundary`)
- **Mobility Plan 2035 Arterials:** LA BOE NavigateLA `[342]` (`Streets (Arterial)` — Boulevard I/II, Modified Boulevard I/II, Avenue I/II/III, Modified Avenue I/II/III)
- **Caltrans Surface State Arterials inside City Limits:** LA BOE NavigateLA `[345]` (`TBM State Highways`), excluding grade-separated freeways and clipped strictly to `[414]`
- **Authoritative Citywide Overlays:** NavigateLA `[157]` Existing Bikeways, `[158]` Bus Priority Lanes, `[431]` LADOT Red Curb Zones, plus published LA PMTiles (`ladot_signals`, `county_signals`, `ladot_stop_yield`, `osm_control`, `ladot_meters`, `lacity_adt`, `lacity_speeds`, `ladot_walkbike`, `caltrans_aadt`, `transit_stops`, `transit_routes`, `ramp_inventory`, `curb_face`, `driveway_sides`).

## 3. Centralized Free Public Imagery Registry

All mapping interfaces (`/map/`, `/poc/`) and Python RoadFrame CV share a single registry:

- Generator & Python API: `pipeline/asset_inventory/imagery_registry.py`
- Canonical JSON Registry: `public/data/imagery-registry.json`
- Shared Browser Client: `public/js/map/imagery-registry.js`

Covers all **6 Southern California counties** (Los Angeles, Orange, Ventura, Riverside, San Bernardino, San Diego) + Federal public domain (USGS The National Map) + Historical archives (Esri World Imagery Wayback, LA County LARIAC6 2020 4-in, LARIAC4 2014 4-in, LA 2011/2006/2002, Ventura 1945). Restricted/token-gated agency services (San Diego SanGIS HTTP 499, Riverside GIS HTTP 403, San Bernardino restricted cache) are documented honestly with reference URLs and automatic fallback.

## 4. Reproducible Standalone Execution Commands

```bash
# 1. Rebuild centralized free public imagery registry
python3 -m pipeline.asset_inventory.imagery_registry

# 2. Build/refresh 100% City of Los Angeles authoritative arterial network
python3 -m pipeline.asset_inventory.la_arterial_network

# 3. Run full citywide processor (resumable by grid cell in OGC GeoPackage)
python3 -m pipeline.asset_inventory.citywide_la_arterials --stage a
python3 -m pipeline.asset_inventory.citywide_la_arterials --stage b --workers 32
python3 -m pipeline.asset_inventory.citywide_la_arterials --stage c

# 4. Generate 6-region visual QA contact sheet over real sub-foot aerial imagery
python3 -m pipeline.asset_inventory.citywide_visual_qa

# 5. Run standalone automated tests
python3 -m unittest pipeline.test_citywide_la_arterials pipeline.test_asset_inventory
```

## 5. Multi-Format Outputs

- **OGC GeoPackage 1.3:** `la-citywide-arterials.gpkg` (opens natively in QGIS, ArcGIS Pro, AutoCAD Civil 3D / Map 3D)
- **GeoJSON (WGS84):** `la-citywide-arterial-segments.geojson`, `la-citywide-intersections.geojson`
- **Dual-CRS CSV (WGS84 + EPSG:2229 US Survey Feet):** `la-citywide-arterial-segments.csv`, `la-citywide-intersections.csv`
- **AutoCAD DXF (EPSG:2229 US Survey Feet):** 6 regional layered CAD drawings (`dxf/la-arterials-*-epsg2229.dxf`)
- **Web Interactive Layer (`/map/`):** `public/data/map-extracted-db/` (`manifest.json`, `intersections.geojson`, `arterial-network.geojson`, `citywide-coverage-report.json`)
