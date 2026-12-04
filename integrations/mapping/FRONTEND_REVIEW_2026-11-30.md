# Unified map frontend review — 2026-11-30

## Result and active scope

The active `/map/` route uses one native MapLibre map. It loads the 22 street-data registry sources on selection, the engineering reference catalog, municipal context, and the sketch tools. Its import graph no longer loads the old Leaflet renderer.

Adrian's direction during this review was: “Proceed. Signs not needed on web map right now.” The route therefore no longer imports `inventory.js` or `inventory-config.js`, initializes a sign controller, requests sign art/scanned records/County sign tiles/Mapillary sources, or presents sign-family, sign-source, photo-year, or missing-sign controls. The original modules and archives remain in the repository. Existing `?code=` values are harmless, ignored parameters and survive updates to other query state. The street-data observation/inventory-year filter and the traffic-control datasets remain active.

This is a source and Node review. No browser, WebGL context, Selenium session, or other browser automation runtime was initialized during it. Rendered-layout and deployed-network verification remain separate deployment checks owned by the integrating agent.

## Defects corrected

| Area | Finding | Correction |
| --- | --- | --- |
| Reference overzoom | The tile pyramid's `maxzoom` was also set as a style-layer ceiling. A curb layer ending at tile zoom 17 would disappear when zooming closer. | The maximum tile zoom belongs to the vector source. The style remains visible on overzoom. |
| Asynchronous layer order | Municipal land/fill layers and engineering layers shared an insertion anchor. A late municipal response could place an opaque fill above an already loaded engineering layer. | A separate basemap anchor keeps municipal fills below the reference/street overlays regardless of response order. |
| Feature selection | Street cards stored the mouse-click point instead of the selected source feature. Opening place context could overwrite a line selection with another point. | Selections preserve geometry, original ID, original properties, and a GeoJSON foreign member `sss` for source/display metadata. The place tab retains that selection while looking up context at the clicked location. |
| Street inspection | Hiding municipal boundaries also disabled the inspection click handler. Inventory hits could preempt explicit inspection mode. | Inspection takes precedence and works independently of boundary visibility. |
| Transit ownership | The two stop sources were mutually exclusive in the current page but the municipal stop choice was not restored from a shared URL. | `stops=atlas` persists that choice; registry stops remain encoded in `l`. Restoration gives registry stops precedence if a malformed URL requests both. Switching a source disables the other synchronously and invalidates pending atlas refreshes. |
| Context state | Basemap, highway, boundary, inspection, and observation-year choices disappeared on reload. | Validated `b`, `stops`, `highways`, `boundaries`, `inspect`, and `since` parameters restore the controls. Unrelated parameters and camera hashes remain intact. |
| Sensor response race | A delayed occupancy response searched for the current `#live` element, potentially attaching one meter's status to a subsequently selected meter. | Each request holds its own card node and updates it only while connected. Requests also have a timeout and check HTTP status. |
| Source/download links | Street-card links could use unsupported URL schemes or resolve a producer-relative file under the SSS map route. | Shared HTTP(S) validation resolves relative producer downloads to the producer. Municipal and engineering source links use the same protocol rule. |
| Slow initialization | The reference manifest and engine scripts could wait indefinitely. | Requests have bounded timeouts. A failed engine is removed before the municipal text-only fallback is created. |
| Summary selection | A summary card could leave a prior feature marked as the exported selection. | Opening the summary clears the prior feature selection. The active summary contains street-data records only. |

### Preserved, deferred sign module

Before sign display was deferred, the independent review also corrected defects in the preserved `inventory.js` module:

- An unavailable face previously fell back to bare code text. Unknown or failed art is withheld from rendering, with attributed records retained in `undrawnRecords` for a future summary integration.
- Source keys include the scanned area, so repeated local IDs such as `S-001` remain distinct across scanned areas.
- Sign selections retain source records and the display-grouping limitation.
- Repeated `idle → setData → idle` cycles no longer republish identical sign collections.
- Failed/late artwork work stops after controller destruction; external photo URLs are validated before presentation.

Those changes are dormant. The current web map neither imports nor executes the sign module, and its active summary no longer accesses it.

## Display/source ownership

| Family | Active renderer and rule |
| --- | --- |
| County signals | `county_signals` in the 22-layer registry is the single County-signal overlay. There is no legacy `signals` layer or County sign-source initialization. |
| Regional transit stops | `atlas-stops`; explicitly exclusive with registry `transit_stops`. Original datasets and identifiers are preserved. This is display ownership, not a claim of asset-level spatial deduplication. |
| Registry street layers | Each vector style references the registry ID as its `source-layer`. All 22 registry entries produce valid MapLibre style definitions. |
| Engineering references | Each theme retains `sourceDate`; observation-year filtering never modifies these sources. A theme without a published tile URL/source-layer remains disabled with download links available. Driveway X and side tiles can share one control. |
| Basemap | Minimal local geometry is the default. OSM and USGS raster basemaps load on explicit selection or an explicitly saved basemap choice. |
| Sign-face inventory | Deferred from the active route. Files are preserved. |

No Google Maps, Places, Street View API, or paid-provider startup is introduced. A source card can contain an ordinary external Street View website link; it is not an API request or an embedded provider.

## Verification completed

| Check | Result |
| --- | --- |
| `node pipeline/test_unified_map_policies.mjs` | **17 passed, 0 failed**, including subsequent reference-default restoration coverage. Uses pure helpers and a minimal map API fixture; no browser initialization. |
| MapLibre style-schema validation within those tests | **41 generated style layers across all 22 street sources**, plus styles for all **19 engineering reference themes**, passed the installed MapLibre style validator. |
| `node pipeline/test_concept_geometry.mjs` | **13 passed, 0 failed.** Includes coordinate/ID/source-metadata preservation and measurement edge cases. |
| `node --check` for `public/js/map/*.js` | **12 modules passed** after this review. |
| `pipeline/test_unified_map_browser.py` | Python AST parsed successfully. Runtime execution is deliberately not claimed. |
| `git diff --check` | Passed for tracked changes present at the check. Newly created review/source files were inspected directly. |

The Node policies cover query ownership and history state, hash recognition, exclusive saved transit state, producer-versus-SSS URL ownership, URL-scheme rejection, selection provenance, scoped sign identifiers, unavailable-art behavior, reference publication gates, source overzoom, source-layer IDs, asynchronous basemap insertion order, and inspection with hidden boundaries.

## Updated deployment regression coverage

`pipeline/test_unified_map_browser.py` now checks that the active route makes no sign-inventory or Mapillary request, ignores a legacy sign query without breaking other state, preserves one canvas, restores transit ownership after reload, retains a line selection through the context tab, keeps engineering source dates independent of the street-data filter, and retains the existing municipal search/failure/responsive/concept checks. The retained-OSM assertion is conditional on the live index reporting a retained error, so a successful upstream refresh does not make the regression test fail.

The integration workflow runs `node pipeline/test_unified_map_policies.mjs` in its CI validation step. No change to the root-owned `catalog.js` was made by this review.

## Remaining deployment checks

1. Run the existing CI browser harness on the built/deployed branch, including live-source CORS/range behavior. This review has not asserted the result of that run.
2. Inspect the deployed desktop and mobile page with the approved browser, especially the two floating panels, the source cards, and navigation width. CSS was inspected but no rendered-layout result is claimed here.
3. Engineering tile URLs remain governed by the publication manifest. The reviewer did not turn a download-only theme into an enabled web layer or invent a URL.

The review leaves a single map with explicit source ownership, stable saved state, preserved feature provenance, and bounded failure behavior. The CAD/SHP source deliverables and the deferred sign assets remain intact.
