# R5-2(MOD)(6): source artwork check

## Finding

The supplied 3346 drawings document `R5-2(MOD)(6)` in three plan callouts. An exact matching sign face was not located in the native drawings, working legend or reviewed face-selection archive checked below. Preserve the designation and its source references; show an explicit artwork-missing state until the exact face is supplied or identified.

Do not substitute the base `R5-2`, `R5-2(MOD)(3)`, `R5-2(MOD "OVER 3 TONS")`, `R5-2(6000)` or `6K` artwork. The `(6)` suffix is retained literally; this audit does not infer its meaning or create an equivalent designation.

## Original sources checked

The native files retrieved for this check match the hashes in `data/reference/plan-examples/3346-sign-audit.json`.

| Original drawing | Bytes | SHA-256 |
| --- | ---: | --- |
| `3346-SIGNS_1-13.dwg` | 1,722,874 | `78be493fd8a0bcb8e1130eb5142e714d83ca9919816380262deb19fafcc30141` |
| `3346-SS-TITLE_DETAILS.dwg` | 9,953,113 | `5ef5d59195f1b604a50680d336123ebb13c2a57cd5076fad24416a39ca2165c2` |
| `3346-SIGNS_14-15.dwg` | 603,154 | `f5aa4f473889523cdd2bd011566f6776abed2277a114c134ed92fd7ecdb1ff96` |

All three are AC1032 drawings with `INSUNITS=0`. Decoding passed the CAD workflow's single-reader check with zero audit errors. Independent libdxfrw decoding was unavailable for these files. Source geometry was reviewed using diagnostic plots; no converted file is a replacement for the original drawing or a plot of record. Referenced XREF content was not available for this check.

## Exact source callouts

| Drawing | Layout | MTEXT handle | Source text |
| --- | --- | --- | --- |
| `3346-SIGNS_1-13.dwg` | `SS-7` | `10703FD` | `R5-2(MOD)(6)` |
| `3346-SIGNS_1-13.dwg` | `SS-8` | `1070530` | `R5-2(MOD)(6)` |
| `3346-SIGNS_1-13.dwg` | `SS-9` | `10708EC` | `R5-2(MOD)(6)` |

The native MTEXT values agree with `data/reference/plan-examples/3346-sign-records.json`. These observations identify a source callout, not an extracted face.

## Checks performed

- Searched text entities across the three decoded drawings, including layouts and block definitions. No additional exact `(MOD)(6)` face caption or named block was found.
- Inspected the full working `SIGN LEGEND 1`, including content outside the authored plot window. Its two R5-2 captions are `R5-2(MOD "OVER 3 TONS")` at `10981A6` and `R5-2(MOD)(3)` at `1098DB6`. The latter's drawn legend visibly reads `OVER 3 TONS`.
- Checked all 380 entries in the four manifests inside `data/reference/plan-examples/3346-face-selections.zip`. The archive contains no reviewed `(MOD)(6)` face.
- Decoded and visually inspected both embedded OLE bitmap objects in `SIGN LEGEND 1`, which the quick-view plotter omits. `109867F` is an `END` plaque; `10AD50E` is a timed-parking sign. Neither contains the missing truck sign.
- Compared the existing CAD art records. The Pico face `pico-r5-2-6000-587a7d` is explicitly `R5-2(6000)` and supplies no evidence for assigning its artwork to `(MOD)(6)`.

## Publication behavior

Keep the source callout accessible through its exact designation and provenance. Give it a specific artwork-missing message instead of an empty sign silhouette, and suppress fallback hover images from other variants. No new artwork, CAD block or designation equivalence was authored during this check.

Original DWGs, converted inspection files and diagnostic images remain outside the site checkout. This report is the only source-audit artifact intended for publication with the repository.
