# Asset layers across municipal boundaries

## Acceptance

Start from the SDS QA branch at `52ea0f8355f290eb21fb221026de8141774617b9` and the December 14 LA review release. Verify one layer per asset across the current catalog and the saved fallback. Turning a layer on must include its available sources, even through old links, presets and history. Keep equipment, sites, inventory points and sign classes distinguishable. The camera and search areas stay independent.

Check the layer list, active count and CAD selection on desktop and phone. A DWG and its sheet base must use one named layer per enabled asset, respecting each input's filters, date, geometry and identity. Preserve the original records and source downloads. No location inference, promotion or merging based on proximity. Preserve tile, geometry and transfer limits. Confirm the pavement-only count separately from other approach checks. Archived pavement markings must stay out of the active map and export.

## Result on the QA branch

The current catalog has 29 layer controls. They cover 34 reference inputs and 16 street inputs. The map uses the regional centerline feed only when the base centerlines are unavailable. Sixteen controls combine multiple inputs. A single Curb line switch, for example, serves LA and the Burbank/Pasadena reconstruction as well as the OSM curb archive. Sources, dates and downloads remain separately identifiable. A source count is a count of records. Two records at one coordinate can represent different sign faces or conflicting observations.

The same group controls the layer count, ordering, saved views, presets, full-area CAD selection and sheet base. Individual filters and eligible source records survive grouping. The map still distinguishes signal equipment from intersection reference sites, ramp outlines from inventory points and curb paint from road markings. Earlier source-specific opt-outs no longer hide a city. The LA City, City + neighbors and LA County selectors still control geographic coverage and review.

## Pavement review on December 14, 2026

**Release held.** The [published checks](https://streetdesignstudio.github.io/data/la-review/20261214/checks.json) have zero reviewed items and release authorization is false. The Review panel now breaks down the 11 road-surface categories separately. Each approach has one check per category, even if multiple features are nearby. Proximity cannot establish presence, absence, condition or position.

| Corridor | Junctions | Approaches | Nearby record | No nearby record | Reviewed / total |
|---|---:|---:|---:|---:|---:|
| Sunset Boulevard | 244 | 840 | 3,055 | 6,185 | 0 / 9,240 |
| Westwood Boulevard | 36 | 134 | 544 | 930 | 0 / 1,474 |
| Total | 280 | 974 | 3,599 | 7,115 | 0 / 10,714 |

Of the 974 approaches, nearby records exist for lane lines at 892, centerlines at 734, crosswalks at 693, limit lines at 588, bike paint at 278, arrows at 230, legends at 140 and bus paint at 44. Yield lines, hatching and other paint each have zero nearby records. Treat each gap as an inspection task. The other 3,896 checks in the 14,610 total address curb paint, curb geometry, ramps and driveways. The 90 legs at 29 possible junctions await a separate topology decision. These counts cover only the two LA pilots.

The archived marking layers remain excluded from active display and export. The [approach records](https://streetdesignstudio.github.io/data/la-review/20261214/corridors.json) were counted independently by corridor, restricting the analysis to junctions and excluding the four non-pavement categories. The checks file SHA-256 is `ea9f619010390ce78f27e9764bdc1d0087fa53fb555e5c1812cc08113553d4f3` and the approaches file SHA-256 is `d6a97815d57390461f194e734341c63a66967c2f291d860681231d63c2685daa`.

## Checks and reproduction

- **PASS** · Node 24.24.0 ran `node --test pipeline/test_map*.mjs pipeline/test_unified_map_policies.mjs` with 108 tests, zero failures and zero skips. The tests include source ownership, both catalog generations, saved links, sign filters, overlapping observations, date filters, clipping, sheet metadata, the CAD workspace and the per-approach totals.
- **PASS** · Python 3.12.16, Playwright 1.62.0 and Chromium 158.0.8127.0 exercised the local map template at 1440 × 900 and 390 × 900. The review test used the real release, local vendor files and blocked remote requests. Both widths passed the layer, jurisdiction, history, draft, isolation, review table and export checks. The separate browser replay used the current catalog and local HTTP range responses for six pinned archives. Both widths drew both curb sources, showed one active layer and downloaded one DWG layer. The replay also checked a restored street light selection, signal equipment, shelter-only selection, the alternate stop overlay and saved-catalog fallback. Unrelated remote tile requests were intentionally blocked. Only the selected archives were exercised for rendering.
- **PASS** · The test used the [pinned producer revision](https://github.com/StreetDesignStudio/streetdesign-map-data/tree/152d7d9b48a1587f18ccceaa65608c1c173f821a/data/basemap). The six archives were `2026-11-30/{curb_face,osm_kerbs}`, `2026-12-06/citywide_physical_assets` and `2026-12-08-burpas-r5/{assets_recon,curb_recon,medians_recon}`, each with the PMTiles extension. The selected area returned 10 LA features, 41 Burbank features and zero OSM features. Both standalone DWGs and the external base contained 30 lines, 11 arcs and 10 polylines. The embedded base retained the sheet writer's 51 polylines. Both plan sets contained six layouts. The external reference points to the relative file `basemap.dwg`.
- **PASS** · All four downloads reopened via the bundled LibreDWG decoder. ezdxf 1.4.5 reported zero errors and zero repairs. All 51 entities on each base preserved their source link and the same 18 remained flagged. pyproj 3.8.0 checked the selection in geographic coordinates after inverse projection from EPSG:2229. The initial native writer restored four line endpoints outside the chosen area. The revised writer uses the clipped coordinates at selection edges. The embedded sheet writer also preserves source and quality tags now.
- **NOT RUN** · Native AutoCAD, whole-site deployment and visual verification of every remote feed. This is a reference export test. No new imagery, feature locations, geometry approvals or pavement releases were produced.

To replay, serve the QA map with the pinned catalog and open `/map/?r=burpas_curbs&boundaries=0#17.1/34.21463/-118.33634`. Open CAD with the EPSG:2229 default and set the selection in the browser console.

```js
window.SSSMap.controllers.cad.setBounds([-118.33773983341175, 34.2135316138353, -118.33493983341174, 34.2157316138353])
```

Download the base map and both sheet variants. Run the following from the site root, substituting the downloaded paths. The verifier uses the bundled codec, Node, Python, ezdxf and pyproj.

```sh
python3 pipeline/check_map_asset_border.py map.dwg sheets.dwg sheets.zip
```

## Original QA branch state

Implemented and checked locally on `qa/provider-readiness-la` against main `bc4122adac1ff0571d951c5a09e747ac9cce103f`. The containing commit records the tested changes. This receipt predates the [intersection and layer release](la-intersections-20261214.md). The next release check is a replay on a hosted build and in AutoCAD. For the separate pavement hold, compare existing drawings and possible omissions with dated, permitted aerial and street-level or field evidence, then route observations through [independent review](https://github.com/StreetDesignStudio/streetdesign-map-data/blob/25e2283da75dd1f9443a8a5c4f143fa1a93b22c7/pipeline/assets/LA_REVIEW.md). See the [provider and workflow audit](https://github.com/StreetDesignStudio/streetdesignstudio.github.io/blob/52ea0f8355f290eb21fb221026de8141774617b9/docs/quality/la-provider-audit-20261214.md) for outstanding coverage and usage questions.
