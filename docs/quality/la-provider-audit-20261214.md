# LA City mapping verification, December 14, 2026

**The published review indexes are reproducible. LA City placement and pavement marking release remain on hold.** A successful API response only demonstrates access. The map must keep observations, coverage gaps and reviewed placements separate.

## Release and review

The [map](https://streetdesignstudio.github.io/map/?reach=city) uses site baseline `bc4122adac1ff0571d951c5a09e747ac9cce103f`. The [data build](https://github.com/StreetDesignStudio/streetdesign-map-data/tree/25e2283da75dd1f9443a8a5c4f143fa1a93b22c7/pipeline/assets) pins source revision `152d7d9b48a1587f18ccceaa65608c1c173f821a`.

- **PASS** — The 19 input files, nine reference archives and Los Angeles County CAMS content matched the locked edition. All seven locally rebuilt public files matched the site repository and live server byte for byte. The [release manifest](https://streetdesignstudio.github.io/data/la-review/20261214/release.json) SHA-256 was `5c2255fabbd4849b57337aa9152212c081395f431c22908dea70737ac09ab334`.
- **PASS** — Python 3.12 with the producer's pinned dependencies ran all 80 data tests, including both locked-input tests. Node 24 ran 99 map and CAD tests. Python ran 30 site tests covering inventory, Mapillary, the cross-repository archive contract and curb geometry. The legacy 49-archive comparison used the December 5 producer manifest at `a554845a419f7c529f5c6e1f1825550bf28e3dc0`. All 49 blob IDs also matched current producer main.
- **PASS** — The local review UI ran at 1440 and 390 pixels with the real release bundle. The browser test blocks remote imagery. Two synthetic crosswalk drafts passed through the rebuilt private intake and resolved to the same approach fingerprint. Both stayed pending. No approvals or geometry writes occurred.

| LA City pilot | Source nodes | Approaches | Checks with nearby records | Checks without nearby records | Total checks | Held crossings |
|---|---:|---:|---:|---:|---:|---:|
| Sunset Boulevard | 244 | 840 | 5,547 | 7,053 | 12,600 | 25 |
| Westwood Boulevard | 36 | 134 | 914 | 1,096 | 2,010 | 4 |
| Total | 280 | 974 | 6,461 | 8,149 | 14,610 | 29 |

The 29 possible crossings have another 90 legs awaiting topology review. The 9,758 curb checks break down into 2,454 offsets, 5,590 points without a mapped curb within 100 feet and 1,714 with no local curb tile. Retain source coordinates. A missing curb reference cannot prove a misplaced asset.

| Review order for the seven regional feeds | Inside boundary | Outside claims | Verified placements |
|---|---:|---:|---:|
| LA City | 108,602 | 453 | 0 |
| LA City and adjoining municipalities | 213,855 | 1,034 | 0 |
| LA County | 525,347 | 85 | 0 |

These scopes overlap. They count observations. The adjacent view includes Simi Valley, while LA County excludes it.

## Provider evidence

| Check | Result | Limit |
|---|---|---|
| [Mapillary Graph, two LA samples](https://github.com/StreetDesignStudio/streetdesignstudio.github.io/actions/runs/49361853576) | PASS. Images and features each returned HTTP 200 in both windows. | Read-only, no photo download. |
| [SDS connector and published centerlines](https://github.com/StreetDesignStudio/streetdesignstudio.github.io/actions/runs/49364091913) | PASS. All 128 photos matched nearby streets. Of 51 clustered candidates, 50 had a dated nearby photo link. | A nearby camera does not confirm a feature, date or location. |
| [Google Map Tiles and Street View Static](https://github.com/StreetDesignStudio/streetdesignstudio.github.io/actions/runs/49365623214/job/151924366904) | PASS. One satellite session, a zoom 19 JPEG tile, metadata and a JPEG panorama returned HTTP 200 at Westwood and Wilshire. The metadata indicated October 2025. | Temporary access only. No image was stored or fed to a model. A single location cannot measure reliability. |
| [Kaggle command line](https://github.com/StreetDesignStudio/streetdesignstudio.github.io/actions/runs/49365623214/job/151924367503) | FAIL. Both commands exited 1. Locally, a clean Kaggle 2.2.5 install failed to import six. Installing six 1.17.0 restored command startup. | The hosted process did not report its precise cause. Authenticated CLI commands remain unverified. |
| [Kaggle API](https://github.com/StreetDesignStudio/streetdesignstudio.github.io/actions/runs/49365856485) | PASS. The private dataset status was READY and notebook status was COMPLETE. | Temporary read only. No training job or inference ran. A completed notebook does not validate a model. |

The two Mapillary windows extend 0.00065° east and west and 0.00055° north and south from each center. The first request used a feature page size of 250. The connector used 1,000. Sunset returned different counts despite neither reporting another page. The cause is unresolved. Preserve the full query, response digest, original feature IDs, coordinates and dates when comparing future runs.

| Window and center, longitude then latitude | Photos | Newest capture in window | First / second raw features | Review candidates | Dated photo links |
|---|---:|---|---:|---:|---:|
| Westwood at Wilshire, −118.443964, 34.058754 | 32 | 2018-07-30 | 20 / 20 | 4 | 4 |
| Sunset at Hollywood, −118.287100, 34.098164 | 96 | 2023-06-20 | 168 / 182 | 47 | 46 |

## QA branch changes and remaining work

The branch separates provider errors from empty results, checks pagination, preserves source coordinates and observation dates, and excludes pending Mapillary features from the area extractor's control, lane, CAD and database inputs. For a private area extraction, use `--no-feed-db` with a fresh private output directory. The candidate layer is `mapillary-review.geojson`. The public review site and production extraction workflow have not been changed on main.

The LA intersection regression originally measured a 0.016 ft mismatch against a sampled curve. The revised area normalization fits the five ramp contact vertices to a single unambiguous native CAD arc. A test reads the output DXF independently and checks each contact within 0.0005 ft of that arc. This measures drawing consistency only.

The temporary access workflow was removed after the checks. Its test credentials and GitHub environment were removed. No new publication or approved placement resulted from these runs.

**Next review.** Start with the two pilot windows. Compare each side of each approach against dated, suitably licensed imagery or field observations. Resolve the Sunset feature-count discrepancy and the missing photo link before using those candidates. Submit drafts to the private evidence workflow and require independent decisions before adding approved geometry. Advance to adjoining cities and the county in that order.
