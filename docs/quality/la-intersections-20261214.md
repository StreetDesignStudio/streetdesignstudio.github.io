# LA intersection review and unified map layers

## What can be used

Open [Review intersections](https://streetdesignstudio.github.io/map/?review=intersections) or choose **Review → Review intersections**. Start on Westwood. Select an approach looking away from the node. The orange dashed line follows the county road guide. It has no authority to locate a marking. Use **Zoom to node** to check the crossing and **Full path** to see the next junction or the source limit. **Unlinked paths and forks** includes the 257 ft section with no matched pilot node. The location links contain only public map state.

Use **Open approach checklist** to check each category in the original search area. Compare both visible records and potential omissions. Use **Inspect transition** to record the actual end of a pocket or taper, measured along the guide, then the lane count and marking offsets at that station. Look outward, use positive offsets on the right and enter outward true headings. Leave the station blank if the limit cannot be established. Do not trim a taper to the available road length. Record the conflict. The draft has a versioned approach ID. Export drafts privately before clearing the browser. A draft never changes the map, confirms a crossing, or releases a CAD feature.

The [data workflow](https://github.com/StreetDesignStudio/streetdesign-map-data/blob/main/pipeline/assets/INTERSECTIONS.md) checks source identity and requires separate decisions for every approach at both intersections before opening the middle for inspection. A changed approach invalidates adjoining work. Review driveways, lane changes, parking, islands, curvature and all intervening markings separately. The tools draw no automatic connections.

## Scope and examples

| LA City pilot | Source junctions | Possible crossings | Directed approaches | Named paths | Feet outside old checks |
| --- | ---: | ---: | ---: | ---: | ---: |
| Westwood Blvd | 36 | 4 | 146 | 37 | 11,338.79 |
| Sunset Blvd | 244 | 25 | 918 | 269 | 61,951.68 |

The denominator is 125,480.31 ft of named county road centerline. The outside distance is the portion beyond the union of earlier approach search areas. It cannot measure missing paint. The 456 cross-street paths also assist review. Paths may end at unresolved or open connections. Do not count source junctions as distinct physical intersections.

* [Westwood and Ohio](https://streetdesignstudio.github.io/map/?review=WES-642818330-184235772) has a 539.95 ft southeast path to Holman. About 340 ft is outside the old searches. Check the intermediate arrows and transitions even where a source line appears continuous.
* [Westwood and Wilshire](https://streetdesignstudio.github.io/map/?review=WES-642719547-184406086) has a 42.65 ft link between two same-name nodes. Check both with particular attention to the south approach. Never infer a separate midblock here.
* [Sunset and Hollywood](https://streetdesignstudio.github.io/map/?review=SUN-647474843-185823007) has a branch complex. Inspect adjacent links, crossing angles and channelization as a whole.

**Pavement release remains held.** The original 974 approaches at source junctions have 10,714 pavement checks across 11 classes, zero reviewed. Another 90 approaches are at possible crossings. The second screen has one question per path and class, 8,382 in total. The two sets overlap. Withheld arrow leads are identified separately. The private comparison of two archive editions found 194 differences in nearby-record presence across five comparable classes. The UI exposes only the pinned original edition and review guides. The initial private run holds all 306 named paths, including 136 with a topology issue at the path or an incident node. The other 170 lack independent evidence. Revisit the figures only with a new edition and matched evidence.

## Validation and rollback

The site baseline was `bc4122adac1ff0571d951c5a09e747ac9cce103f`. The [asset grouping tests](la-asset-layers-20261214.md) were carried forward from `51ca1658180b94701ec740c730c4f510c4c33abd` without the unrelated credential workflows. This change uses the existing issued review release unchanged. It pins the separate public index to SHA-256 `d301ae278ed55539c627ea1f1591f8bd281bfed61e9529f4462d406141efb51b`. All 1,064 arms match the previous IDs in both directions where paired. The independent index builds with and without draft comparison produced identical bytes.

* PASS on Node 24.24.0 with `node --test pipeline/test_map*.mjs pipeline/test_unified_map_policies.mjs`. The tests cover geometry ownership, all path endpoints, the checksum, historical links, omissions, classification and export isolation.
* PASS on Chromium with Playwright at 1440 and 390 pixels. Run `pipeline/test_la_review_browser.py` with SDS_MAP_URL set to the built map. Exercise a 350 ft synthetic observation at Ohio, reverse to Holman, inspect the Wilshire hold and open the isolated path. Import both draft files privately. Six distinct items stayed pending. No real capture or review decision was used in the browser tests.
* PASS on the LA/Burbank fixture with pinned reference tiles. Both downloaded map DWGs, an embedded sheet base and a relative XREF sheet package reopened through the bundled codec and ezdxf. Each base had 51 in-bounds curb entities on one layer. Native AutoCAD was not run.

The PR and Pages run track branch and deployment status. To roll back, restore the previous map entry and modules together using a new manifest based on the last deployed commit. Retain immutable inputs and private drafts for reconciliation. Keep all pavement geometry withheld until an independently reviewed release exists.
