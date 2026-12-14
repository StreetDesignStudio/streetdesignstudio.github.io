# LA City provider checks

Use the [SDS #117 verification record](https://github.com/StreetDesignStudio/streetdesignstudio.github.io/pull/117#issuecomment-7709434648) before work. This is an isolated investigation on site bc4122a and data 25e2283. Keep it outside the site deployment. Never use the production extractor as a connectivity test. These checks have no path to promote an asset, an image, or a model. Adjoining cities and the county inventory remain downstream of LA City.

## Operating rules

1. Look for an existing success or pending check for the same provider, operation, area, edition and run. Reuse it. The console owner checks service configuration. One pipeline owner claims an unresolved operation in #117. If the records conflict, hold. Do not submit a Kaggle job, change billing, grant access or move credentials.
2. Verify rights for the specific operation. Keep the grant, reviewer, permitted use, geography, retention and expiration in the protected SDS records. An HTTP 200, display license or readable code cannot establish extraction, model, upload or redistribution rights. Record unknowns as holds.
3. Use one protected directory outside all checkouts for the entire round. The scripts create exclusive start markers there before network reads. Do not remove them to repeat a check. These are local locks. The SDS record and single operator cover other machines. A changed binding or a materially different test needs a new recorded decision.
4. Use only the intended environment's existing secure bindings. No secrets in shell commands, files in this branch, screenshots or receipts. Disable debug tracing, crash dumps and request logging. Never store a signed URL, raw response, provider identifier or notebook log in a receipt. Discard temporary environment state when done.
5. Exit 2 indicates a missing precondition, 1 indicates an incomplete check, and 0 indicates only the documented operation. Record UTC, operation, scope, technical outcome, rights outcome and an approved non-sensitive evidence reference. No pass by inference across endpoints. Check the working map separately.

## Offline replay

Run from a full site checkout on this branch with Python 3.12, OpenJDK 21 and a trusted virtual environment. Install dependencies before providing any runtime bindings. Tests use generated local fixtures, including Qt's offscreen renderer. The protected historical image set is optional and must stay outside Git.

```sh
python -m pip install -r qa/providers/requirements.txt
python -m pip check
python -B -m unittest discover -s qa/providers -p 'test_*.py' -b
python -B -m qa.providers.county replay "$DATA/pipeline/assets/la-aerial-checks-20261214.json" "$AUTHORIZED_SAMPLE_FOLDER"
```

The last command checks the pinned December 14 manifest, source, projection, digest, full JPEG decode and dimensions for 12 historical samples. It never downloads a missing sample.

## Live checks, only after separate clearance

The following are individual operations. Never loop over them. Use one operator-controlled runtime and a single private working directory. A successful fixture, an enabled service, a browser link, or a prior usage reservation cannot replace a real response. The private runtime must provide the correct approved-use setting and any credentials without copying them into the commands.

**Street View Static and Google 2D satellite.** Local desktop visualization only. Keep the key in the local environment. The [Google terms](https://cloud.google.com/maps-platform/terms) and [tile policies](https://developers.google.com/maps/documentation/tile/policies) restrict imagery analysis, derived inventories, caching, use alongside other maps and ML. No image leaves the standalone display. No Google-derived labels, coordinates, attributes or class decisions enter SDS. A separate applicable grant would require its own review.

Apply the private spending rules and [current unit prices](https://developers.google.com/maps/billing-and-pricing/pricing). The ledger owner must confirm the remaining applicable budgets and perform the one authorized reservation in the shared ledger before the check. No new spending is authorized by this file. The tool reads a fresh copy in the one private run directory. Use the tighter cumulative stop amount under the project rules for SDS_LEDGER_STOP_TOTAL. Set SDS_APPROVED_USE to isolated-display only for that scope. Require one unique row with the exact SKU and purpose below, current UTC time within 15 minutes, one event and the approved rate. Never use a fixture ledger. The code checks arithmetic, freshness and stop total. The operator must establish the ledger's authenticity, scope and freshness across machines.

| Operation | SKU | Purpose | Command |
|---|---|---|---|
| Street | static_street_view | SDS-117-PV1-LA-display-street | `python -I -B qa/providers/google_display.py street "$LEDGER"` |
| 2D | map_tiles_2d | SDS-117-PV1-LA-display-2d | `python -I -B qa/providers/google_display.py 2d "$LEDGER"` |

Street requires positive [dated metadata](https://developers.google.com/maps/documentation/streetview/metadata), a nearby panorama, and an error instead of a missing-image placeholder. The [2D check](https://developers.google.com/maps/documentation/tile/2d-tiles-overview) validates session, viewport attribution, coverage and one satellite tile. Both require a human to see a usable, correctly attributed image at the intended site. No screenshot or output file. Close the window after review.

**Mapillary.** With preview permission and SDS_APPROVED_USE set to single-preview, use `python -I -B qa/providers/mapillary_probe.py "$RUN"`. Use the existing SDS client binding and a trusted Java runtime. One bounded LA City images request, one map features request and one thumbnail. Check capture date, in-area geometry, response schemas and JPEG decoding. The thumbnail uses a separate client without API authorization. Failure, an empty sample or a skipped request is unresolved. Check [image attribution](https://help.mapillary.com/hc/en-us/articles/115001770409-CC-BY-SA-license-for-open-data) and [platform and commercial terms](https://www.mapillary.com/terms) independently. The check cannot link a photo to a physical asset.

**LA County.** The public check for this round has already run. Reuse the receipt. For a future cleared display check only, SDS_APPROVED_USE is public-display-check. The command is `python -B -m qa.providers.county public-display-check "$RUN"`. It uses the site's low-level reader without a cache, retry or fallback. One LARIAC6 RGB JPEG and one LARIAC7 land-cover PNG share a 320 × 320 LA City viewport. The second layer is a classification raster. The coordinate test checks arithmetic only. A restricted service needs its own approved access path. Confirm [LARIAC6 terms](https://apps.gis.lacounty.gov/static/hub/lariac_documents/L6_ProductGuide%207-22-2021.pdf) and the rights for each layer and use separately.

**Kaggle.** Confirm an existing approved private notebook and known small non-sensitive JSON receipt. Use the protected runtime's normal Kaggle authentication. Set SDS_APPROVED_USE to private-receipt and supply SDS_KERNEL_VERSION (owner/slug/number), SDS_OUTPUT_NAME (single JSON filename) and independently recorded SDS_OUTPUT_SHA256 privately. Run `python -I -B qa/providers/kaggle_readback.py "$RUN"`. This reads mine, exact version status, output metadata and one receipt up to 1 MiB from allowlisted storage. A missing or ambiguous match in the bounded listing stops the check. The standard output CLI can write a separate notebook log, so this path reads the SDK result in memory. [Kaggle version support](https://github.com/Kaggle/kaggle-cli/blob/main/CHANGELOG.md) matters. A valid receipt still needs human reconciliation with the input edition, image rights, code, output schema and model evaluation. No new run, training or upload.

## Why the old signals are excluded

At bc4122a synthetic tests reproduced all of the following. Keep these checks in quarantine until the production paths have independent evidence.

- In pipeline/asset_inventory/mapillary_cv.py, seven simulated denied reads still produced available=true. In pipeline/curb_recon/imagery.py, HTTP 401 responses became cached empty results.
- In pipeline/curb_recon/imagery.py, a cached Esri image could satisfy a request with fallback disabled.
- In pipeline/curb_recon/streetview_verify.py, one blank synthetic image promoted three of four fixture ramps, including one about 105 feet away. A successful image response cannot establish visibility or position.

Require source-specific authentication, dated and attributable output, a separate review of rights and demonstrated target identity before downstream use. Reconcile ambiguous or missing records through the [private placement and marking process](https://github.com/StreetDesignStudio/streetdesign-map-data/blob/main/pipeline/assets/LA_REVIEW.md). Preserve the issued release.
