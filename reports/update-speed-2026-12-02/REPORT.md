# Backend benchmarks and fourteen workflow revisions

**Complete:** the backend repair, checkout optimization, all fourteen interface revisions, and the compact-preview QA correction are deployed and reviewed. The first interface workflow took **153 seconds**; its separate cosmetic follow-up took **177 seconds**. Both skipped the full build. Reported live search, AutoLISP, mobile navigation, calculations, map presets/limits/export, guide, keyboard, cart preparation, and corrected preview checks passed. The measured revision time through final browser acceptance was **58 min 37.8 s**, including the approximately 20-minute browser-tool interruption. Actual operating-system download completion remains **unverified**, as described below.

[Repository](https://github.com/StreetDesignStudio/streetdesignstudio.github.io) · [Street Design Studio](https://streetdesignstudio.github.io/) · [Machine-readable measurements](benchmark_summary.json)

## Measured production result

The deployment checkout fell from **30 seconds to 3 seconds** in the observed successful comparison: **27 seconds less, a 90% stage reduction**. The change added `sparse-checkout: pipeline` while retaining `fetch-depth: 0`. Full commit history and recovery-verification scripts remain available.

| Measurement | [Backend repair · 46968418537](https://github.com/StreetDesignStudio/streetdesignstudio.github.io/actions/runs/46968418537) | [Sparse checkout · 46970979376](https://github.com/StreetDesignStudio/streetdesignstudio.github.io/actions/runs/46970979376) | [Fourteen-item revision · 46975228755](https://github.com/StreetDesignStudio/streetdesignstudio.github.io/actions/runs/46975228755) | [Compact-preview QA correction · 46981046750](https://github.com/StreetDesignStudio/streetdesignstudio.github.io/actions/runs/46981046750) |
|---|---:|---:|---:|---:|
| Workflow: creation to final job completion | 258 s | 143 s | 153 s | 177 s |
| Run creation to final run-status update | 260 s | 144 s | 154 s | 178 s |
| Targeted preparation job | 74 s | 64 s | 89 s | 64 s |
| Deployment job | 176 s | 64 s | 56 s | 105 s |
| Targeted-job checkout | 22 s | 20 s | 25 s | 21 s |
| **Deployment-job checkout** | **30 s** | **3 s** | **1 s** | **4 s** |
| Prepare incremental publication | 27 s | 19 s | 38 s | 20 s |
| Upload Pages artifact | 13 s | 12 s | 12 s | 12 s |
| Preserve recovery snapshots | 124 s | 40 s | 34 s | 64 s |
| Pages publication | 12 s | 17 s | 16 s | 29 s |
| Full build | **Skipped** | **Skipped** | **Skipped** | **Skipped** |

The overall reduction was 115 seconds, but **it is not a checkout-only speedup**. The repair run created two archives during initial bootstrap: the deployed baseline and its candidate. The following run reused that baseline and created one new candidate. This different workload accounts for much of the 124-to-40-second snapshot-stage change. API and Pages timing also vary. This is one observed CI comparison, not a service-level guarantee.

The optimized deploy log records a full-history `blob:none` fetch, both verified recovery tags, and successful Pages publication. The baseline assets retain their earlier modification timestamps; the candidate archive and receipt were created during the optimized run.

The first interface run also retained full history, reused its prior recovery archive, and verified one new archive before publishing. Its **38-second preparation stage includes Pagefind reindexing and the content edits**; the backend-only optimization run had no public-site changes. Its 153-second total therefore measures a broader workload and is not a repeated checkout-only experiment.

The cosmetic follow-up required no reindex and reduced preparation to **20 seconds**, but remote snapshot and Pages stages took **64 and 29 seconds**, respectively, versus 34 and 16 seconds in the preceding run. Its 177-second total illustrates remote-stage variability; the cause of that variation was not isolated. It also reused the verified baseline and created one new candidate, so it was not another cold bootstrap.

### Remaining measured costs

In the first content-changing run, the largest stages were **incremental preparation and search reindexing (38 s)**, **recovery snapshot preservation (34 s)**, and **the targeted job's full checkout (25 s)**. Artifact upload took 12 seconds and Pages publication 16 seconds. Together those five stages used **125 of 153 seconds**. Across the three successful sparse-deployment runs, the deploy checkout took **3, 1, and 4 seconds** and is no longer the checkout bottleneck.

The next bounded checkout experiment would target the preparation job, while proving that every manifest-listed source/public file and full ancestry remain available. That change is **not included in this revision**. The local trials show that integrity hashing and applying a few public-file changes are already inexpensive; the evidence does not support removing verification to save time. Snapshot and Pages timings include remote service work and should be measured over additional equivalent runs before assigning a stable expected duration.

## Repeated local benchmarks

Each of six stages was repeated **five times** against the same verified archive: **250,266,957 archive bytes; 20,327 published files; 5,015 HTML pages; 386,269,853 expanded bytes**. These measure local processing, not GitHub runner, API, upload, or publication time. Operating-system caches were not controlled.

| Stage | Trials | Median, seconds | Min–max, seconds |
|---|---:|---:|---:|
| Hash the archive | 5 | 0.176 | 0.167–0.185 |
| Verify and extract the archive | 5 | 3.661 | 3.317–3.956 |
| Hash the complete file inventory | 5 | 1.498 | 1.340–1.550 |
| Apply backend-only release; zero site files changed | 5 | 1.729 | 1.636–2.005 |
| Apply one public-file change | 5 | 2.067 | 1.867–2.089 |
| Apply five public-file changes | 5 | 2.152 | 2.053–2.253 |

Hashing, inventory verification, and bounded application are small costs compared with repository transfer and remote publication. The measurements support retaining integrity checks while reducing unnecessary checkout work.

### Three fresh sparse-checkout trials

Each trial fetched from the official repository into a fresh directory, retained full history, and materialized only pipeline and root files.

| Trial | Full-history fetch, seconds | Checkout, seconds | Setup + fetch + checkout, seconds |
|---|---:|---:|---:|
| 1 | 11.872 | 4.931 | 16.923 |
| 2 | 5.034 | 4.939 | 10.091 |
| 3 | 5.039 | 4.742 | 9.896 |

Median total: **10.091 seconds** in the workspace. Each trial retained **322 commits**, verified three prior baseline ancestry relationships, imported the publisher/snapshot modules, and matched **283 Git blobs** exactly. The checked-out files totaled **3,873,013 bytes**. Each trial produced **3,243,899 bytes of Git object files**; all three totaled **9,731,697 bytes**. Object-file size includes local index data and is not exact wire traffic.

These workspace trials establish feasibility and bounded transfer. The separate **3-second Actions result** above is the production measurement.

### Recovery with recorded metadata and real public downloads

Three selection trials forced only the chosen Actions artifact’s expiry state. Previously verified connector responses supplied run, deploy-job, tag, artifact, and release context. Receipt/archive bytes came from the public [recovery release](https://github.com/StreetDesignStudio/streetdesignstudio.github.io/releases/tag/pages-recovery-46968418537-1-5a87cb894f24).

| Stage | Trials | Median, seconds | Min–max, seconds |
|---|---:|---:|---:|
| Select recovery: recorded metadata + live public receipt | 3 | 7.237 | 7.035–10.659 |
| Download public recovery ZIP and verify digest | 3 | 16.076 | 15.360–16.648 |
| Extract recovered archive | 1 | 3.200 | 3.200–3.200 |
| Verify every recovered file | 1 | 1.358 | 1.358–1.358 |

All three transfers verified the **250,265,934-byte** archive against digest `156f40938ddecd50cb541918451f7f84810de87c9e46c3d434791a2f1d10057d`. The recovered ZIP exactly matched the new Actions ZIP; its complete inventory matched all **20,327 published files**.

This proves forced-expiry selection and byte recovery with recorded provenance and actual public downloads. It is **not** a live deployment-discovery or authenticated-runner network benchmark. The initial anonymous API lookup reached its quota before completing a trial; no live discovery timing is claimed. Extraction and complete inventory were performed once on the verified recovered bytes.

### Earlier CI and external incident

Three earlier incremental workflows took **165, 111, and 273 seconds** from registration to final job completion. Checkouts took **22, 28, and 154 seconds**; Pages publication took **75, 11, and 54 seconds**. The first two reindexed search; the cart repair copied five public files. These are not controlled same-input comparisons.

All three overlapped the [December 2 GitHub Webhooks and Actions incident](https://www.githubstatus.com/incidents/121bhnw0ptrb). GitHub reported Actions recovered at **11:52 a.m. PST** and the incident resolved at **12:51 p.m. PST**, before the repaired workflow began. The cart commit timestamp preceded registration by **943 seconds** versus **6–7 seconds** in the other records. This is a pre-registration proxy, not a measured scheduler queue or proof that the incident caused a particular checkout duration.

## Fourteen-item acceptance mapping

The implementation column describes changes deployed in [commit `b498acb3d205`](https://github.com/StreetDesignStudio/streetdesignstudio.github.io/commit/b498acb3d2059c94ae76403c323c7070e095e9ef), with the compact-preview correction in [`c6e69a08eb75`](https://github.com/StreetDesignStudio/streetdesignstudio.github.io/commit/c6e69a08eb75522c46440248c0fa99a49b45cdcc). All fourteen items are implemented and reviewed at the stated scope. The evidence column distinguishes live checks, static checks, and the unobserved OS download event.

| # | Requested outcome | Implementation | Evidence and remaining check |
|---|---|---|---|
| 1 | Search returns a useful answer | Curated task aliases and comparison ranking put the dedicated lane-width comparison first for bike lane width; the broader bikeway comparison follows. Exact identifiers and agency/source filters remain separate. | Query regressions passed with the complete 11,166-record baseline catalog plus 4 identity fixtures. Live autocomplete and full results show the dedicated lane-width comparison first and broader bikeway comparison second. |
| 2 | Less screen before useful content | Compact header, titles, homepage spacing, and reader defaults. Reference galleries remain available in explicit expandable groups. | Live desktop search top moved 266.0→147.4 px; task row 412.4→260.8 px. Lane-table top remained effectively level: 332.3→333.3 px. |
| 3 | Consolidate overlapping navigation | One Page contents menu replaces competing section bars and automatically generated heading accordions. Sidebar navigation remains an optional reader setting. | Live default sidebars measure 0 px. Page contents opens with Enter, closes with Escape, and returns keyboard focus. |
| 4 | Keep major CAD categories visible | CAD tabs and category grids wrap. AutoLISP and Burbank have prominent direct links on the homepage and in CAD/tool navigation. | Live 390 px CAD view shows AutoLISP and Burbank in wrapped tabs without horizontal overflow. |
| 5 | Start with width, sign set, or local detail | Three direct homepage task starts connect to three guide workflows. Each names the inputs, next steps, and output for the plan set. | Guide renderer/source match and local targets resolve. Live guide shows all three workflows; homepage shows three cards within the 390 px mobile viewport. |
| 6 | Put engineering calculators before arithmetic | Design decisions and engineering calculations lead the tools page. General arithmetic is a collapsed secondary section. | Live tools view leads with four engineering calculators and collapsed Quick arithmetic. 9 in curb height at 7.5% returned 10.00 ft; height restored to 6 in. |
| 7 | Separate AutoLISP tasks, modes, and settings | Main tasks remain primary entries; alternate modes and settings sit with their parent task. Search opens matching nested content, and direct anchors reveal their ancestors. | Four structural/source/cache tests passed. Live BQSELA mode, TXTMRGCFG settings, conflicting-filter deep link, clear/restore, and 390 px layout passed. |
| 8 | Explain practical design decisions consistently | Three-step decision guidance and a review output added on accessibility, crosswalks, curb/parking/loading, and transit. Width comparison also gets an applicability checklist. | Four topic blocks match generator output, with anchors/figures retained. Accessibility guidance was verified live; the other three retain static/generator checks. |
| 9 | Place dimensions and figures together | Thirteen verified diagram previews sit beside lane/case labels: ten comparison rows and three State cases, with agency captions, enlargement links, and sources. | Original cells and 19 figures preserved. All 13 previews remain; corrected preview height is 131.7 px on desktop/mobile, source links stay inline, and enlargement/deep links pass. |
| 10 | Offer map task presets | Concept basemap, traffic observations, and curb/sidewalk presets select explicit starting layers. Camera/location/year stay in place; manual changes remain possible. | All three presets passed live with Burbank location, 2021, and camera preserved; traffic selected eight data buttons, curb six reference checks, and a manual edit reported Custom layer selection. |
| 11 | Download on the first deliberate click | Global two-click interception removed. Cart export attempts a save after preparation and retains a persistent Save link; repeating an unchanged export reuses prepared bytes. | One click prepared DWG, ZIP, and PDF; a valid blob save anchor remained and repeat DWG returned ready immediately, with no JS errors. OS download completion is unverified after the connector monitor timed out. |
| 12 | Reduce redundant controls and choices | Focus reader default, one contents menu, task entry points, explicit map presets, and grouped AutoLISP modes reduce simultaneous controls. | Live focus layout, Page contents keyboard behavior, grouped AutoLISP, map presets, collapsed arithmetic, and corrected compact previews passed the reported checks. |
| 13 | Give newcomers representative assignments | Three routes cover an LA crossing, a stop beside a bikeway, and a curb-ramp retrofit. Each ends with a sketch/reference output and coordination questions. | Live guide displays all three representative assignments; generated local page/image/fragment destinations resolve. |
| 14 | Prioritize comparisons and drawing packages | Homepage task cards, AutoLISP/Burbank shortcuts, and a decisions-first tools page put comparisons and production packages ahead of supporting links and arithmetic. | Live mobile homepage fits three task cards without overflow; CAD tabs expose AutoLISP/Burbank, and tools lead with engineering decisions. |

### Exact guidance and preservation coverage

- **Three task workflows** and **three representative assignments** on the guide.
- **Four topic decision pages:** accessibility, crosswalks, curb/parking/loading, and transit.
- **Thirteen row previews:** ten agency-comparison rows and three State-highway cases.
- **Ten exact replacements across six pages**, each requiring one match.
- Every original comparison cell/header retained. All **19 original lane-width-page figures** retained; the **12 dimensioned figures** remain inside three expandable groups.
- Original anchors retained without new duplicates; **43 new local page/image/fragment references** resolve. One added external URL reuses verified Caltrans DIB 93 provenance.
- Shared rendering, table augmentation, and gallery wrapping are idempotent. Removing prior illustration markers leaves no empty wrappers; source-placement eligibility is retained.

### Completed behavior and publisher checks

- **115 publication/recovery safeguard tests passed** in the final integration check.
- **15 new map/cart behavior tests passed.**
- Native sign-cart DWG, ZIP, and PDF worker regression passed, including downloaded-file paths and integrity failures.
- Map geometry checks passed, including the **one-square-mile limit**, data limits, layer mapping, and clipping. Native writer round trips passed in US survey feet, feet, and metres.
- The grouped text-replacement publisher passed **78 tests**, including **five new grouped-operation cases**. Explicit paths retain hash binding; validation precedes writes, and each target is processed once per operation.
- Search query regressions passed using **all 11,166 baseline catalog records plus four identity fixtures**: **11,170 records in the test catalog**. This checks query behavior against the complete corpus; it does not individually assert the correctness of every record. Checks covered query variants, natural questions, source/prefix, active agency, issuer, exact mode, sign identifiers, and CAD requests. Live autocomplete and full results both put the lane-width comparison first, followed by the bikeway comparison.
- **Four AutoLISP structural/source/cache tests** and the calculation checks passed. All 129 original command articles remain, organized as **104 main tasks and 25 nested modes**, with **19 settings disclosures**. Live mode/settings interactions, deep links with conflicting filters, filter-clear state restoration, and 390 px mobile layout passed. Three optional local Chromium tests were skipped because that binary was unavailable; live browser results are recorded separately.
- Live navigation, guide, calculator, map preset/export, cart preparation, and corrected desktop/mobile preview checks passed as detailed below. Actual OS download completion remains **unverified**. Ancillary map-source/context suites needing unavailable `pmtiles`/`fflate` dependencies were not run in this workspace; these are reported verification limits, not outstanding implementation work.

The interface revision changes content and site-wide markup. Its deployment is a different workload from the backend-only runs above; compare stages rather than attributing its total duration to the checkout change.

### Incremental rehearsals and preservation

The exact first interface-release manifest was rehearsed in **11.555 seconds**, excluding a separate **2.452-second baseline copy**. It covered **46 source files**, copied **14 public assets**, applied the shell revision to **2,770 HTML pages** plus six editorial pages, and performed **11,810 bounded text edits** with one write per affected file for the grouped operation. Pagefind was reindexed.

The resulting artifact retained **2,768 indexed pages** and **5,015 HTML files**. All **9,212 protected drawing, image, and command files** matched their original bytes. No full site build or CAD asset rebuild ran. The first interface candidate recovery ZIP is **250,415,147 bytes**, recorded with SHA-256 `390e05040ac3ddf52d1daafcb4a056de85a25f056192f0c765ab53daa65d9a58` on its [published recovery release](https://github.com/StreetDesignStudio/streetdesignstudio.github.io/releases/tag/pages-recovery-46975228755-1-b498acb3d205).

The compact-preview follow-up was separately rehearsed before publication: **2.705 seconds** to apply, **2.243 seconds** for baseline copy, and **13.320 seconds** for the complete inventory/copy/apply/verification rehearsal. Its four source-file changes alter one stylesheet and only its versioned reference on 2,770 explicit HTML pages. It retains all **20,329 output files**, **5,015 HTML files**, and unchanged bytes in **15,294 non-CSS/non-HTML files**, including **2,946 Pagefind files**. It deployed successfully without a full build or search reindex. Its [recovery release](https://github.com/StreetDesignStudio/streetdesignstudio.github.io/releases/tag/pages-recovery-46981046750-1-c6e69a08eb75) contains the **250,438,795-byte** candidate archive, SHA-256 `92c3e61f2e0fd24ac084ec579afa7ede40f11f2f9445b9573b126b886861acdb`. The prior release assets match their earlier recorded IDs, sizes, hashes, and timestamps exactly.

### Reported live workflow checks

| Workflow | Observed result |
|---|---|
| Sign cart | With eight selected signs, one DWG click produced the ready state and a valid blob save link for `LADOT-SIGN-LEGEND.dwg`. A repeat DWG click immediately returned ready. One ZIP click prepared `LADOT-SIGN-LEGEND.zip`; one PDF click prepared `SIGN-LEGEND-CHART.pdf`. No JavaScript errors were observed. |
| Download completion limit | Generation and save availability were observed. After the earlier event monitor timed out, subsequent export clicks were checked through ready states and save links. Completed OS files were not independently checked. |
| Engineering calculators | Four engineering calculators lead the tools panel; Quick arithmetic starts collapsed. A 9 in curb height at 7.5% returned 10.00 ft; the height was restored to 6 in. |
| Map presets | All three presets were exercised at Burbank, selected city `0608954` and location 34.18216, −118.32507. The selected year 2021, city/location, and camera remained in place. Traffic selected eight data buttons; curb selected six reference checks. A manual uncheck changed the status to Custom layer selection. |
| Map limits and export | A 66.6229 sq mi view was rejected and disabled Download. A bounded 0.2602 sq mi area became ready; one DWG click generated 142 entities across five CAD layers, displayed as 0.03 MiB, without JavaScript errors. OS download completion is not claimed. |
| Guide, keyboard, and full-figure links | All three task workflows and three representative assignments appeared. Accessibility decision guidance rendered. Page contents opened with Enter, closed with Escape, and returned keyboard focus. The preserved `#illustration-dimension-lane-bike-ladot-curb-gutter-datum` link automatically opened its enclosing gallery and displayed the correct full figure/title. |
| Mobile homepage | At 390 × 844 px, all three task cards fit within 343 px; document scroll width was 375 px, with no horizontal overflow. |

## Revision timing and final acceptance

Development started at **1:08:48 p.m. PST on December 2, 2026** (`21:08:48 UTC`). Integration was underway by approximately **1:24 p.m. PST** (`21:24 UTC`), about fifteen minutes later. Integration is not final acceptance.

| Checkpoint | Recorded result |
|---|---|
| Development started | 2026-12-02 13:08:48 PST |
| Integration checkpoint | Approximately 13:24 PST; minute precision |
| Publication requested / commit timestamp | 13:31:16 PST |
| Push receipt | 13:31:18 PST |
| Workflow registered | 13:31:21 PST; 5 s after publication request |
| First interface production commit | [`b498acb3d205`](https://github.com/StreetDesignStudio/streetdesignstudio.github.io/commit/b498acb3d2059c94ae76403c323c7070e095e9ef) |
| First interface production workflow | [46975228755](https://github.com/StreetDesignStudio/streetdesignstudio.github.io/actions/runs/46975228755); success |
| Pages reported success | 13:33:52.757 PST; 156.757 s after publication request |
| Last deployment job completed | 13:33:54 PST; 153 s after workflow registration |
| Full build skipped on final run | **Verified** |
| First interface recovery snapshots | Prior `9c58df89bfcc` archive reused; new `b498acb3d205` archive and receipt verified before Pages |
| Development start to production job completion | **25 min 06 s** |
| Correction publication request / ref-update receipt | 14:03:48 / 14:03:53 PST |
| Correction workflow registered | 14:03:55 PST |
| Final production commit | [`c6e69a08eb75`](https://github.com/StreetDesignStudio/streetdesignstudio.github.io/commit/c6e69a08eb75522c46440248c0fa99a49b45cdcc) |
| Correction workflow | [46981046750](https://github.com/StreetDesignStudio/streetdesignstudio.github.io/actions/runs/46981046750); success in 177 s from registration |
| Correction Pages success / final job completion | 14:06:49.381 / 14:06:52 PST |
| Final correction recovery snapshots | Prior `b498acb3d205` archive reused unchanged; new `c6e69a08eb75` archive and receipt verified before Pages |
| Development start to final deployment job completion | **58 min 04 s** |
| Final production browser acceptance | **14:07:25.832 PST** |
| Live asset/hash verification | All 14 observed public asset bodies match final source by size and SHA-256 |
| **Total revision through final browser acceptance** | **58 min 37.8 s**, including the tool interruption and cosmetic QA iteration |

The first interface run spent **3 seconds** waiting for its first job and **5 seconds** between targeted-job completion and deployment start. Targeted processing took 89 seconds; deployment took 56 seconds. These sum to 153 seconds. The correction also had a 3-second initial wait and 5-second handoff, with 64 seconds targeted and 105 seconds deployment, totaling **177 seconds**. Job-step API timestamps have one-second precision; a zero-duration worker check denotes a check completed within that timestamp resolution.

During subsequent browser QA, the download-event monitoring connector timed out and reset the browser runtime. Root reported an approximately **20-minute tool interruption**; exact interruption timestamps are unavailable. The **58 min 37.8 s** elapsed time includes that delay. It is not evidence that the cart failed, and it does not establish that a browser download completed. The **25 min 06 s** figure above ends at the first successful deployment and is not the full completion time. No separate active-coding duration is claimed.

Independent read-only public GETs verified **13 unchanged JavaScript/CSS assets** against the first interface commit by size and SHA-256. After the correction, a separate GET verified the **8,011-byte stylesheet**. Every observed digest and size was then checked against the final commit, establishing **14 matching public assets** with **176,609 bytes** transferred across the two checks. Unchanged assets were not downloaded again; their source bytes were confirmed unchanged in the final commit. These byte checks verify production asset delivery, separately from browser interaction and OS download completion.

### Before/after browser measurements

Baseline viewport: **1920 × 911 CSS pixels**. Positions are offsets from the viewport top unless noted.

| Measurement | Before | First revision release |
|---|---:|---:|
| Homepage search top | 266.0 px | 147.4 px |
| Homepage task-card row top | 412.4 px | 260.8 px |
| Homepage task-card row height | 226.4 px | 159.4 px |
| Lane comparison first table top | 332.3 px | 333.3 px |
| First diagram available with comparison | 1,422.9 px; original figure | 429.4 px; new row preview |
| Original curb-bike dimension figure | 3,589.6 px from top | Retained in source gallery; direct anchor automatically opens the gallery and reveals the correct figure |
| Default left sidebar width | 260.0 px | 0 px |
| Default right sidebar width | 360.5 px | 0 px |

Homepage search moved up **118.6 px**, and the task row moved up **151.6 px**. The first comparison table stayed at effectively the same vertical position; the adjacent preview is new content, so its position is not a claim that the original full figure moved. At 390 px, the CAD tabs expose AutoLISP and Burbank without horizontal overflow, and the checked AutoLISP target fits the viewport.

The first live diagram preview inherited oversized caption/action styling. The follow-up was limited to compact styling and passed its production recheck:

| Compact-preview measure | First release | Corrected production |
|---|---:|---:|
| First preview height | 226.859 px | **131.688 px** |
| First comparison table height | 2,794.531 px | **1,940.313 px** |
| First table top | 333.281 px | 333.281 px |
| Row preview count | 13 | 13 |

The table became **854.219 px shorter**, while the first preview became **95.172 px shorter**. The corrected preview is **160 px wide**, with a **32.5 px caption**, no redundant preview-action bar, and inline source links. At **390 × 844 px**, the document is 375 px wide without page overflow; the 600 px table scrolls inside its **343 px container**, and preview height remains 131.688 px. Clicking a preview opened the named illustration dialog with full-image, SVG, and source links, and the dialog closed normally. The original full-figure deep link also opened its enclosing gallery and revealed the intended figure.

All fourteen requested revisions are implemented and reviewed at the documented scope. All original figure anchors have static preservation checks, and one representative full-figure deep link passed live; this is not a claim that every figure and topic page was separately exercised in a browser. The unobserved OS download event and unavailable ancillary test dependencies remain explicit verification limits.

This report is intended for a separate benchmark/report branch after final deployment, without another production rebuild.
