# Bounded map-to-DWG export

## User behavior

The map toolbar's **Export DWG** panel accepts a rectangular selection made by
two map clicks or the current view. It exports the enabled vector layer controls,
the selected street-data year filter, enabled municipal/context overlays, and
any map sketch. One map layer control produces one named CAD layer, including
controls backed by several tile sources. Empty enabled layers are retained if
another selected layer contains geometry. A wholly empty export is rejected.

CAD names preserve the map title unless CAD-invalid characters, length, or a
case-insensitive collision require a deterministic adjustment. The optional JSON
receipt records the exact map-to-CAD mapping, source URLs and dates, selection,
projection, limits, counts, and transfer size.

The output is a native AutoCAD 2000 DWG (AC1015), made locally in a disposable
browser worker using the site's existing CAD codec. It contains POINT and
LWPOLYLINE entities at Z=0 with ByLayer colors. Polygon boundaries, including
interior rings, become linework; raster imagery, text labels, fills, and styled
map symbols are not converted. No service, account, or paid conversion API was
added.

## Enforced ceilings

| Resource | Ceiling |
| --- | ---: |
| Ellipsoidal geographic rectangle | 1 square mile |
| Either rectangle side | 2 miles |
| Enabled layers | 24 |
| Output source features | 20,000 |
| CAD entities | 50,000 |
| Output vertices | 250,000 |
| Transferred source geometry | 64 MiB |
| Decoded source geometry | 96 MiB |
| Source tiles across all archives | 1,024 |
| Single archive range | 8 MiB |
| Candidate input features | 200,000 |
| Candidate input coordinates | 1,000,000 |
| Intermediate DXF and final DWG, each | 25 MiB |
| Complete export job | 2 minutes |
| Individual archive request | 15 seconds |

Violations fail with an actionable message; no partial drawing is downloaded.
Cancel terminates export workers and aborts export-only network requests without
stopping the normal map. Changing the selection clears any prior export receipt.

## Geometry and coordinates

The archive reader requests each PMTiles source's maximum published zoom for the
whole selected area, independently of rendered or cached viewport features. Tile
buffers are removed by clipping to tile interiors. Artificial polygon closures
outside a tile core are excluded; genuine edges on the core survive. Geometry
is then clipped to the selected rectangle. Exact, reversed and rotated-ring
duplicates are removed within a layer; feature IDs alone never discard distinct
tile fragments. Clipping outlines does not create new box edges across polygons.

Default coordinates are NAD83 / California zone 5, US survey feet (EPSG:2229).
Alternatives are California zone 6, US survey feet (EPSG:2230), and WGS84 / UTM
zone 11N, metres (EPSG:32611). The WGS84-to-NAD83 treatment is an explicitly
recorded null datum shift, without epoch or grid adjustment. Coordinates are
written to six decimal places in the selected drawing unit. This precision does
not increase the accuracy of the generalized map source.

The feature is for reference linework. It does not replace surveyed geometry or
the original source CAD. DWG projection identification and source layer IDs are
recorded in drawing metadata and the downloadable receipt.

## Files and maintenance

- `public/js/map/cad-export.js` and `.css`: controls, selection, progress, cancel,
  download and receipt.
- `public/js/map/cad-export-worker.js`: bounded acquisition and native conversion.
- `public/js/map/cad-sources.js`: streamed PMTiles ranges and detailed tile decode.
- `public/js/map/cad-source-snapshots.js`: verified immutable mirrors for the
  current published map archive edition. A mirror is selected only when the
  catalog URL, SHA-256 and byte size all match. Changed catalogs retain their
  declared source; strong ETag consistency remains enforced. Street-data file
  descriptors are supplied only after recognizing the complete catalog's
  canonical metadata SHA-256, so later catalog editions cannot inherit this pin.
- `public/js/map/cad-geometry.js`: area checks, clipping, deduplication, projection
  and output complexity limits.
- `public/js/map/cad-writer.js` and `cad-template.js`: CAD layers, entities and
  R2000 DXF envelope for the existing native codec.
- Municipal modules and the dedicated `cadVisible` atlas-worker operation:
  complete, bounded boundary, highway and transit acquisition.
- `pipeline/map_cad_vendor.mjs`: reproducible small PMTiles/MVT reader bundle;
  licenses and source versions are under `public/vendor/map-cad/`.
- `pipeline/browser_cad/build_map_template.py`: reproducible CAD template.

Run the four `pipeline/test_map_cad_*.mjs` acquisition/geometry/context/writer
suites and the existing unified-map policy tests when changing this behavior.
Publication uses the existing focused-release manifest, preserves the prior
pending AutoLISP release, and versions the map entry and changed existing module
imports to avoid stale browser modules immediately after deployment.
Baseline discovery also verifies recent successful Pages deployment records when
GitHub's workflow-run collection omits a deployment; the repository, workflow,
deploy-job, commit and artifact checks remain mandatory.

## Verification scope

The CAD writer passed native DWG round trips in all three supported coordinate
systems and an independent libdxfrw read with zero audit errors or fixes. A
20,000-polyline, 240,000-vertex case produced a 4,327,886-byte DWG; every decoded
vertex matched the input to 0.000001 drawing unit. State Plane and UTM projection
fixtures were compared with PROJ through pyproj.

An actual 0.395440172-square-mile downtown Los Angeles selection produced a
172,061-byte native DWG with 877 entities and 4,642 native vertices. An independent
reader matched every vertex and closed flag, retained all four CAD layers
(including an empty enabled layer), and reported zero audit errors or fixes.

Browser checks confirmed a completed native file download from those same public
sources, cancellation during acquisition, two-corner selection, rejection of an
oversized view, and desktop/mobile panel behavior. They used the production UI
and worker in a separate test surface. A mixed six-layer browser download also
included 54 LADOT traffic signals and 434 metered spaces, producing 1,365 entities
in a 0.21 MiB DWG. The available cloud browser disables
WebGL, so it cannot visually verify MapLibre rendering. The actual rendering
integration retains the existing map's selection and event APIs.
