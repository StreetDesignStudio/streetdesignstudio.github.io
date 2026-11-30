# Municipal street-design scope

The regional archives contain **151 publications and 4,311 original PDF pages**. The active site selects **126 publications and 2,386 pages**. The other **25 publications and 1,925 pages** remain in the source archive and are omitted from active readers, catalogs, agency navigation, and search.

## Selection rules

- Include ROW and street geometry, pavement and street restoration, curb/gutter/sidewalk/ADA, driveways/parking, bikeways/transit, traffic signing/markings/signals, street lighting, street trees/furniture and street-use details.
- Retain roadway-width sections across bridges and road-safety hardware; exclude bridge/retaining-wall foundations and heavy structural design.
- Include curb/sidewalk surface outlets and local gutter geometry; exclude standalone storm/sewer/water/irrigation networks, pipe/manhole/vault details, culverts/headwalls and drainage structures.
- Include utility locations and conflicts within a street cross-section and pavement restoration after trenching; exclude utility network installation/design sheets.
- Blank sheets and mixed utility/structural table-of-contents pages are not active guidance. Scanned sheets with no OCR text are not assumed blank.
- Every imported edition requires explicit reviewed PDF page ranges tied to its SHA-256 and source page count. Unreviewed or changed editions fail the build before rendering/indexing.
- Original PDF files, source catalogs, extracted source text, archived images and historical Git/output records are preserved. Active page URLs retain original PDF page numbers.

## Titles and source page numbers

Each active page has an explicit short title in `data/reference/municipal-scope.json`. The reader heading, sheet selector, thumbnail grid, image label, lookup aliases, and search result share that exact title. Original PDF page numbers are separate metadata and remain in `#p-N` links. Source labels are preserved in the audit alongside the cleaned title.

The Escondido selection contains 54 of 114 pages. All 54 retained labels were checked against the source prose or drawing title blocks. For example, PDF page 47 is **Figure 3 · Street structural section**, page 52 is **Figure 8 · Alley**, page 67 is **Figure 24 · High-visibility crosswalks**, and page 75 is **G-4-E · Permanent roadway repair**. Scanned drawings with empty OCR are retained when they are real street sheets; blank pages, utility chapters, and filename/OCR-sentence labels are excluded.

Independent review retained San Diego SDW-173 and SDW-174 because they specifically preserve driveway and accessible curb-ramp passage during temporary highlining. Standalone water-network details remain excluded.

Some multi-page prose guides use a short source-section label for continuation pages. The separate original PDF page number identifies the page. No automatic OCR-title fallback is used at runtime.

## Audit outputs

- `data/reference/municipal-scope-review.csv.gz`: one row for every original PDF page, including decision, cleaned title, original imported label, review basis, source URL, and source hash.
- `data/reference/municipal-scope-counts.json`: exact included/excluded counts by agency.
- `data/reference/municipal-scope.json`: source-edition hashes, reviewed page ranges, active labels, and rules.

The complete CSV is stored with lossless gzip compression. To inspect it without changing the archive:

```bash
gzip -dc data/reference/municipal-scope-review.csv.gz | less -S
```

## Counts by source agency

| Source agency | Active / archived publications | Included pages | Excluded pages |
|---|---:|---:|---:|
| Anaheim | 67 / 68 | 125 | 2 |
| Chula Vista | 4 / 4 | 59 | 0 |
| City of Riverside | 1 / 1 | 109 | 117 |
| City of San Bernardino | 23 / 47 | 71 | 28 |
| City of San Diego | 2 / 2 | 167 | 367 |
| Escondido | 1 / 1 | 54 | 60 |
| Fontana | 1 / 1 | 36 | 1 |
| Huntington Beach | 1 / 1 | 68 | 70 |
| Imperial County | 3 / 3 | 120 | 144 |
| Irvine | 4 / 4 | 167 | 39 |
| Los Angeles County Public Works | 3 / 3 | 41 | 232 |
| Moreno Valley | 1 / 1 | 208 | 278 |
| OCTA | 1 / 1 | 32 | 0 |
| Ontario | 1 / 1 | 52 | 6 |
| Orange County Public Works | 1 / 1 | 187 | 295 |
| Oxnard | 2 / 2 | 103 | 133 |
| Riverside County | 1 / 1 | 176 | 92 |
| SANDAG | 1 / 1 | 171 | 5 |
| San Bernardino County | 2 / 2 | 207 | 28 |
| San Diego County | 1 / 1 | 37 | 14 |
| San Diego Regional Standards | 3 / 3 | 129 | 0 |
| Santa Ana | 1 / 1 | 8 | 0 |
| Ventura County | 1 / 1 | 59 | 14 |

## Why Riverside sewer sheets appeared

The previous regional import treated every page of the full municipal construction PDF as active street guidance. `regional_reader.py` then added every page and its OCR-derived topics to lookup/search. The City of Riverside source contains 226 pages, including sewer standards 500–564 and storm-drain/culvert details. The active selection now keeps 109 street-design pages and omits 117 pages. The original PDF, its SHA-256, raw titles/texts, and archived image bank are unchanged.

## Build integration and review updates

`municipal_scope.active_records()` is the common input to regional rendering, the regional reader/detail catalog, and the agency/map publication registry. The search catalog also rejects stale excluded-page aliases and fails if an excluded publication remains in the active page tree. The renderer can reuse full archived scan banks, but it renders and links only active source pages. Existing archived image files are retained.

A new or changed PDF edition fails before rendering/indexing until its SHA-256, original page count, page selection, and active titles are reviewed. Update the manifest for the specific edition and regenerate the audit with:

```bash
python pipeline/municipal_scope.py --write-review
python pipeline/test_municipal_scope.py -v
```

The focused tests run the actual regional reader and search generator inside an isolated temporary directory. They check Riverside sewer/culvert exclusions, Escondido IDs and labels, preserved source page numbers and archive hashes, complete accounting, unknown-edition rejection, and stale-search protection. No full site build or source-file regeneration is needed for this review.
