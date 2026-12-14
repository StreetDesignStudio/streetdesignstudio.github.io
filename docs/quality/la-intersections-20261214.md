# LA intersection review and unified map layers

## What can be used

Use the [public map](https://streetdesignstudio.github.io/map/) for basemap layers, source inventory, search and CAD extraction. The original Centerlines layer remains available. Old inspection links open the ordinary map and discard the review parameter. Production does not open draft storage, load the inspection module or draw approach guides.

For inspection, build or unpack the matching site into `dist` and run `python3 -B pipeline/serve_la_review.py dist --port 8050` from the site repository. This serves the build on loopback only. Use a separate browser profile for operator drafts. Keep private evidence and exports outside the served directory. Earlier local drafts stay in their original browser origin. Preserve existing exports. The new workspace cannot read drafts from the public domain or another port. Published guide files and code remain public. Only operator sessions and their local drafts are isolated.

Open [Review intersections](http://127.0.0.1:8050/sds-inspection/?review=intersections) or choose **Review → Review intersections**. Start on Westwood. Select an approach looking away from the node. The orange dashed line follows the county road guide. It has no authority to locate a marking. Use **Zoom to node** to check the crossing and **Full path** to see the next junction or the source limit. **Unlinked paths and forks** includes the 257 ft section with no matched pilot node. Use the local links below on the operator machine.

Use **Open approach checklist** to check each category in the original search area. Compare both visible records and potential omissions. Use **Inspect transition** to record the actual end of a pocket or taper, measured along the guide, then the lane count and marking offsets at that station. Look outward, use positive offsets on the right and enter outward true headings. Leave the station blank if the limit cannot be established. Do not trim a taper to the available road length. Record the conflict. The draft has a versioned approach ID. Export drafts privately before clearing the browser. A draft never changes the map, confirms a crossing, or releases a CAD feature.

The [data workflow](https://github.com/StreetDesignStudio/streetdesign-map-data/blob/main/pipeline/assets/INTERSECTIONS.md) checks source identity and requires separate decisions for every approach at both intersections before opening the middle for inspection. A changed approach invalidates adjoining work. Review driveways, lane changes, parking, islands, curvature and all intervening markings separately. The tools draw no automatic connections.

## Scope and examples

| LA City pilot | Source junctions | Possible crossings | Directed approaches | Named paths | Feet outside old checks |
| --- | ---: | ---: | ---: | ---: | ---: |
| Westwood Blvd | 36 | 4 | 146 | 37 | 11,338.79 |
| Sunset Blvd | 244 | 25 | 918 | 269 | 61,951.68 |

The denominator is 125,480.31 ft of named county road centerline. The outside distance is the portion beyond the union of earlier approach search areas. It cannot measure missing paint. The 456 cross-street paths also assist review. Paths may end at unresolved or open connections. Do not count source junctions as distinct physical intersections.

* [Westwood and Ohio](http://127.0.0.1:8050/sds-inspection/?review=WES-642818330-184235772) has a 539.95 ft southeast path to Holman. About 340 ft is outside the old searches. Check the intermediate arrows and transitions even where a source line appears continuous.
* [Westwood and Wilshire](http://127.0.0.1:8050/sds-inspection/?review=WES-642719547-184406086) has a 42.65 ft link between two same-name nodes. Check both with particular attention to the south approach. Never infer a separate midblock here.
* [Sunset and Hollywood](http://127.0.0.1:8050/sds-inspection/?review=SUN-647474843-185823007) has a branch complex. Inspect adjacent links, crossing angles and channelization as a whole.

**Pavement release remains held.** The original 974 approaches at source junctions have 10,714 pavement checks across 11 classes, zero reviewed. Another 90 approaches are at possible crossings. The second screen has one question per path and class, 8,382 in total. The two sets overlap. Withheld arrow leads are identified separately. The private comparison of two archive editions found 194 differences in nearby-record presence across five comparable classes. The operator interface exposes only the pinned original edition and review guides. The initial private run holds all 306 named paths, including 136 with a topology issue at the path or an incident node. The other 170 lack independent evidence. Revisit the figures only with a new edition and matched evidence.

## Validation and rollback

For the separation change the baseline is `b0d4f3af2deda1e79f03e96025f662926a64f4be`. Run `SDS_SITE_ROOT=dist python3 -B pipeline/test_la_review_browser.py` to test the public route and the loopback workspace together. Add `CHROME_PATH` if using a local Chromium installation. Check the deployed public route with `SDS_MAP_URL=https://streetdesignstudio.github.io/map/ python3 -B pipeline/test_la_review_browser.py`. Both sizes must preserve the camera, unified curb layer and geographic scope. The public page must ignore stale inspection links and stored drafts without fetching approach or intersection geometry.

Local checks for the separation change passed on Node 24.24.0 with the command below and on Chromium at 1440 and 390 pixels with local inventory fixtures. Browser checks cover stale links, blocked inspection imports and overlays, synthetic draft export and persistence, and the unchanged three geographic scopes. This fixture omits unrelated imagery and site assets. The CAD tests cover the selected projection, curves and sheet output. A successful codec round trip leaves native AutoCAD verification open. See the deployment PR and Pages run for release status and live checks.

### Original intersection release

The site baseline was `bc4122adac1ff0571d951c5a09e747ac9cce103f`. The [asset grouping tests](la-asset-layers-20261214.md) were carried forward from `51ca1658180b94701ec740c730c4f510c4c33abd` without the unrelated credential workflows. This change uses the existing issued review release unchanged. It pins the separate public index to SHA-256 `d301ae278ed55539c627ea1f1591f8bd281bfed61e9529f4462d406141efb51b`. All 1,064 arms match the previous IDs in both directions where paired. The independent index builds with and without draft comparison produced identical bytes.

* PASS on Node 24.24.0 with `node --test pipeline/test_map*.mjs pipeline/test_unified_map_policies.mjs`. The tests cover geometry ownership, all path endpoints, the checksum, historical links, omissions, classification and export isolation.
* PASS on Chromium with Playwright at 1440 and 390 pixels. Exercise a 350 ft synthetic observation at Ohio, reverse to Holman, inspect the Wilshire hold and open the isolated path. Import both draft files privately. Six distinct items stayed pending. No real capture or review decision was used in the browser tests.
* PASS on the LA/Burbank fixture with pinned reference tiles. Both downloaded map DWGs, an embedded sheet base and a relative XREF sheet package reopened through the bundled codec and ezdxf. Each base had 51 in-bounds curb entities on one layer. Native AutoCAD was not run.

The PR and Pages run track branch and deployment status. To roll back, restore the previous map entry and modules together using a new manifest based on the last deployed commit. Retain immutable inputs and private drafts for reconciliation. Keep all pavement geometry withheld until an independently reviewed release exists.

## Historical LA pilot

The separate [inventory prototype](https://streetdesignstudio.github.io/poc/) had a second route to unverified markings through both displays, full downloads, view downloads and the BlockLab transfer. Its saved audit was tied to an older check. The current test evaluates contact against curved curbs. Comparing the ramp front with the straight chord can make a gap disappear. Do not reassign these features without independent evidence.

| Archived area | Paint and crossings held | Ramp drawings held | Additional equipment held | Draft features retained |
| --- | ---: | ---: | ---: | ---: |
| Westwood | 510 | 71 | 0 | 658 |
| Sunset | 3,648 | 282 | 17 | 8,212 |
| Cesar Chavez | 715 | 93 | 0 | 1,884 |
| 1st and Spring | 22 | 4 | 0 | 51 |

The original input audit failed on 450 of 769 ramp drawings. Screening without crosswalk evidence also exposed 17 orphaned pedestrian equipment records. The source archives, original reports and their direct URLs remain unchanged. These holds govern the tools and files generated through the UI. Raw ramp points lack stable matching identifiers across the four archives, so the raw comparison also hides them. The filtered counts are draft records and do not imply independent field review.

Regenerate from the site root with `python -B -m pipeline.asset_inventory.pilot_release`. Every failure must have a specific quarantined ID, and the displayed set must pass the full unchanged set of 28 checks. The builder verifies DXF order, location and layer before issuing exclusion ranges. Checksums bind the ranges to all four source files per area. An unknown edition blocks use. The full DXF preserves all retained coordinate, curve, style and text groups. The legacy files omitted required subclass tags. The browser now wraps the filtered groups in the SDS R2000 template in US survey feet and supplies the missing dashed linetype for two sidewalk references. No new alignment was inferred.

The original view limits remain 650 features for BlockLab and 1,200 for DXF. A larger selection stops with a visible notice. The legacy view selector uses overlapping feature bounds and keeps whole objects. Use the main map for window clipping.

PASS in Chromium and ezdxf on four full drawings and four desktop view drawings, plus Westwood at phone size. The four full files retained 16,317, 1,290, 3,796 and 93 DXF entities for Sunset, Westwood, Cesar Chavez and 1st and Spring respectively, with zero audit errors or fixes. The 1st and Spring transfer contains 66 eligible objects with four curved returns. The full map contract suite includes five additional pilot checks. The supplemental producer is merged at [8ca1974](https://github.com/StreetDesignStudio/streetdesign-map-data/commit/8ca1974da16e1f6afaa8a3f4900ac97de472ab63).
