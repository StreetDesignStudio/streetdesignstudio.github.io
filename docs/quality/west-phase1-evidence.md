# West Phase 1 local evidence (branch `ag/west-phase1`)

Baseline `2081327c`. Local only: not pushed, merged, released or deployed. Environment: Windows, Chrome 
`C:\Program Files\Google\Chrome\Application\chrome.exe`, Python 3.13 (FreeCAD bundle), Node 26, playwright-core 1.62.1 / playwright 1.66.1 installed outside the repo.

## Changes

| Item | Paths | Generator / check |
|---|---|---|
| P1-OR-01 PBOT reports | `public/js/west-index.json`, `pipeline/pbot_reports.py`, `pipeline/test_pbot_reports.py` | `python pipeline/pbot_reports.py --check` |
| P1-REG-01 taper parity and rule scoping | `public/js/home-workbench.js`, `public/js/site.js`, `pipeline/test_homepage_workbench_browser.py` | `pipeline/test_calculations.mjs` |
| P1-CA-01 San Diego scope | `public/js/west-index.json`, `pipeline/san_diego_scope.py` | `python pipeline/san_diego_scope.py --check` |
| P1-CA-01 Long Beach | `pipeline/long_beach_links.py`, `pipeline/build_state_pages.py` (`AGENCY_SDS_SHEETS`) | `pipeline/test_west_scope.py` |
| P1-WA-01 Tacoma/Pierce, Seattle 525 | `pipeline/test_west_scope.py` (no data change needed) | same |
| Cache pin | `public/js/west.js` (`west-index.json?v=`) | recomputed from SHA-256 of the file |

The sealed release manifest `data/reference/targeted-release.json` was **not** re-sealed (release step).

## P-548 (actual files, retrieved 2026-12-28)

- Original `https://www.portland.gov/transportation/engineering/documents/p-548/download`: 1 page, 17x11 in, 406,068 bytes, sha256 `3e7aa14193878e9b…`. Rendered: Corner Curb Ramp, Effective Date 06/29/2023, Std. Drg. Report Date 06/29/2023.
- Report `…/standard-drawing-report-p-548/download`: 4 pages, 999,239 bytes, sha256 `17d7f90ce1890240…`. Page 1 is dated March 17, 2022 and its stamp reads Expires 06/30/2022, earlier than the drawing's 2023 date. Recorded as `contextNote` on P-548.

## San Diego reconciliation

2021 Edition links: 347. In reviewed scope (`municipal-scope.json`, key `810374993c6e`): 92. Out of scope: 255, now category `Specialist utility and facility drawings`, original links unchanged, none deleted. SDW-173 (p460) and SDW-174 (p461) stay in scope. SDM-113 (p280, manhole cover locking device, between fence/gate sheets) and M-01 (p305, 24-in manhole frame, followed by M-02 and M-03A) stay specialist. SDM-113 was read from OCR text; M-01 has no OCR text, so it was judged from its label and neighbours, not rendered. The 6 reclassified "Sign drawing" rows are SDRW-108 to 113 (recycled-water irrigation tags).

## 16 office tasks (data-level)

Status: PASS = verified in repo data/tests; GAP = not in catalog, not invented; BLOCKED = needs native AutoCAD or a built site.

| # | Task | Expected | Actual | Status |
|---|---|---|---|---|
| 1 | LA LADOT sign vs BOE street detail | separate agency homes | not exercised this session | NOT RUN |
| 2 | Long Beach 302/308/312 | 22 sheets once, 312 parking lot only | 302/308 link to `/long-beach/standard-plans/#lb-302`, `#lb-308`; none of the 22 repeated; 312 note added | PASS |
| 3 | Irvine 101.4 `e30fd272b2c0` p11 vs County `295a58ce17d9` p199 | both in scope | p11 label "101.4 STREET DESIGN", in scope; County p199 in scope, label "Model" | PASS (label only) |
| 4 | Riverside city `a796eca97cad` p58 vs County `d089ee2c439b` p85 | both in scope | city p58 "303-5 Concrete Curbs, Walks, Gutters…" in scope; County p85 in scope, no label | PASS |
| 5 | San Diego city `810374993c6e` p223 G-15 vs regional `b60a6a9bdd01` p15 | both in scope | G-15 label confirmed; regional p15 in scope, no label | PASS |
| 6 | Oakland GI-8 775,116 bytes | units, plot, reopen | AC1032, INSUNITS 2, p13; plot, open, reopen NOT RUN; approval line blank, NOT FOR CONSTRUCTION | BLOCKED (native) |
| 7 | SFMTA striping vs temporary Blue Book | striping not mixed with temporary signs; CAD unsupported | Blue Book Section 6 striping manual and "Striping diagram archive" have no CAD; temporary sign rows separate | PASS |
| 8 | San José E-01C/D | two sheets | E-01C and E-01D (page 1 and 2 of 2) present; edition field empty; title-block edition not read | PARTIAL |
| 9 | Walnut Creek 934 CC-7/8 | both sheets | no Walnut Creek agency in catalog | GAP |
| 10 | Petaluma series 200 | 201.3 p6, p3 note | no Petaluma agency in catalog | GAP |
| 11 | Roseville 2026 p36 | template and plot | no Roseville agency in catalog | GAP |
| 12 | Sacramento Section 15 pp12/17 | amendment pending | "Section 15 Street design standards" PDF listed; pp12/17 and amendment status not read | PARTIAL |
| 13 | Stockton signal and striping plan requirements | CA MUTCD, Caltrans, Stockton drawings | only 2 Stockton records (specifications, street design guidelines); no drawings | GAP |
| 14 | Seattle 525 | 2026 p259 and 2023 p251 separate | current `…2026-Standard-Plans.pdf#page=259`, no CAD; 2023 member p251, original DWG only, working DXF withheld | PASS |
| 15 | Tacoma SU-34 vs Pierce G | no mixing | SU-34 only under City of Tacoma (2024-04-11); 9 PC.G records only under Pierce County; no cross keywords | PASS |
| 16 | Portland P-548 | report and original | verified above | PASS |

## Test log

| Check | Result |
|---|---|
| `pipeline/test_calculations.mjs` | PASS |
| `pipeline/test_state_pages.py` | PASS 9/9 |
| `pipeline/test_state_parity.py` | PASS |
| `pipeline/test_pbot_reports.py` | PASS 5/5 |
| `pipeline/test_west_scope.py` | PASS 5/5 |
| `pipeline/test_west.mjs` (Chrome) | PASS |
| `pipeline/test_homepage_workbench_browser.py` (Chrome) | PASS 1/1 |
| `pipeline/test_municipal_scope.py` | 13/14: one error, Windows `WinError 1314` (symlink privilege), not a code failure |
| `pipeline/test_state_pages_browser.mjs` | NOT RUN: needs a built `dist/`; `astro build` needs the full `prepare_reference.py` pipeline |
| Native AutoCAD insert, measure, plot, save, reopen, roundtrip | BLOCKED: only DWG TrueView 2027 is installed |
