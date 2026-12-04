# SDS product architecture and user-workflow brief

**Status:** living product decisions and testable hypotheses, not a claim that features are currently working. **Updated:** 2026-12-04. **Applies to:** recurring autonomous development, design, CAD, content, map and publication work.

## Why the site exists

Street Design Studio grew from SoCal Super Standards into a **free practical transportation engineering workbench**, built around Southern California municipal, LADOT, Caltrans, federal, accessibility and transit guidance. It is not a subscription product, sales funnel, landing-page portfolio or a substitute for an official engineering source.

**North-star workflow:** user has a real street-design question → identify relevant jurisdiction and controlling source → understand the applicable provision and exceptions alongside the correct figure or original sheet → retrieve or generate a usable drawing, block, legend, calculation, export or reference → verify what is authoritative, editable and ready to incorporate in a project. The site succeeds when the engineer finishes work accurately and faster, rather than merely seeing more material.

**Primary user:** a transportation engineer/planner at a private firm, already able to access standards and use AutoCAD/Civil 3D and GIS. They return here for speed, organization, genuine local knowledge, ready-to-use assets, consistent referencing, and fewer repeated CAD steps. Professionals have little tolerance for polished but nonfunctional demos, fabricated geometry, misleading native-DWG claims or source material hidden behind interface decoration. Do not assume beginner instruction or luxury-software purchasing motivation.

## Project history to preserve

- Earlier SoCal Super Standards focused on finding and citing standards across a very large page catalog, LADOT and municipal details, federal/CA MUTCD, sheet viewers, drawings, signs, and maps.
- The subsequent Street Design Studio identity expanded toward production workflows: CAD Store, AutoLISP toolkit, BlockLab, CAD Workspace, LineLab, CTB Studio, sign-cart legends, map-to-CAD and plan/section figures.
- Recent 2026-12-04 main commits overhauled homepage, CAD integration, full-width geography and BlockLab app framing; **committed is not deployed**. Main publication is currently failing; inspect live Actions before prioritizing new UI.
- Prior feedback rejected cluttered maps, detached/out-of-order sheets, unexplained technical text, thousands of low-value decorative illustrations, fake or unverified CAD assets, hard-to-see custom options, tiny viewers and advanced settings dumped into the default view.
- The canonical site is StreetDesignStudio/streetdesignstudio.github.io. BlockLab belongs inside SDS as one cohesive app, not competing branded versions.
- Preserve AGENTS.md MUTCD-only arrow/source geometry policy and docs/quality/context-integrity.md requirements for technical figures and multi-page source sheets.

## The engineer's mental model (design hypotheses to test, not personal diagnoses)

**Job pressure:** The engineer is likely switching between a drawing, client request, plan set, standards, and GIS. They value quick successful retrieval and low rework more than engagement time. High navigation depth and repeated context entry are expensive.

**Trust:** A preview that looks plausible but lacks official origin, editable geometry or clear limitations raises the risk of incorrect work. Put source, edition, governing status and capability near the action—not buried in a disclaimer.

**Expertise:** Provide good defaults and fast direct actions while keeping advanced operations obvious and reachable. Beginner-style tours, redundant explanatory overlays and dense control walls both waste time.

**Recognition:** Engineers think in facility type, sign code, agency, jurisdiction, street/roadway segment, drawing, CAD action or deliverable. Navigation should map to those exact concepts, not internally invented product categories.

**Feedback:** After selecting, importing, exporting or transforming an asset, show what changed, format, scale/units, source/provenance, warnings and next available action. Avoid silent no-ops, indeterminate download behavior and unverified claims.

Validate these hypotheses against **actual tasks and rendered behavior**; no user interviews or telemetry have yet been established by this document.

## Homepage and landing-page architecture

Keep the top-level choices intelligible to a first-time working engineer:

1. **Do the work** — CAD portal/workspace, BlockLab, sign legends, native CAD blocks, AutoLISP, line types/plot styles, map-to-CAD, quick calculations. Prominent output/action verbs: Create, Find a block, Extract, Export, Download.
2. **Find & verify** — standard/agency/topic search, details and original publications, maps, sign and marking catalogs, jurisdiction guidance and technical comparison sheets. Show where a rule came from and what governs.
3. **Context navigation** — geographic authority (city/agency), source edition, facility type and project workflow are filters or contextual destinations, not rival global menus with duplicated routes.

Home is a routing surface, not a full sitemap. Second-level pages must expose the first usable action without demanding a long explanation. Preserve one canonical location per resource, with secondary contextual links rather than multiple unrelated tool copies.

## Priority workflows to measure with real examples

| Workflow | Representative task | Evidence of success |
| --- | --- | --- |
| Standards to design | Find which Pasadena/Caltrans/LADOT standard applies to a treatment | Correct issuing agency, edition, actual controlling condition, source/exception and usable original page |
| Source sheet set | Open LADOT S-481.0 sheet 2 and recover sheets 1–4 | Parent set, ordered navigation, notes, equations, source citation and correctly associated text |
| Sign package | Find the correct R/W or California-modified sign, produce block and plan legend | Correct sign code/artwork, dimension, native geometry, units, placement and download |
| CAD production | Create/edit a crosswalk or marking with BlockLab; insert in DWG | Correct Layer 0 insertion, orientation, scale, named block, grip behavior where promised, no ghost controls |
| Map to CAD | Show signal or speed/count layer, inspect feature, export appropriate scope | Sparse default map, fast layer toggle, clear attributes, units/CRS, clipped export, schema compatibility |
| Technical guidance | Read a lane-width/taper/crossing comparison | Dimensioned plan/section beside explanation, source edition, thresholds, examples labeled illustrative |

**Proposed measurement targets (not measured baselines):** time to first meaningful action; task completion without external hunting; click count to find governing citation; DWG opening/round-trip; export error count; broken routes and duplicate source homes; mobile/desktop accessibility. Establish baseline before assigning numerical pass/fail limits.

## Interaction principles and visual direction

- **Progressive disclosure:** simple, quick defaults first; clear Advanced/More controls with visible state, no hidden essential features. Full-width canvas for map/BlockLab/LineLab/CTB; dock or collapse panels rather than make workspaces narrow.
- **Search and retrieval:** understand multiword queries and exact codes; direct results to the correct original source and site action. Filters need visible applied state and Reset/Clear All. Search relevance and source recency beat result count.
- **Map:** choose a layer property quickly (signals, speeds, counts, curbs, sidewalks, driveways). Default presentation should be sparse, not many incompatible line overlays. Reuse unified feature data when feasible; separate original source metadata from normalized presentation schema. Scroll-to-zoom on hover only when it does not hijack page scrolling; test trackpad, mouse and touch.
- **CAD:** one canonical BlockLab in the SDS visual system. Make Create Custom prominent, use correct native file formats and meaningful basepoints, document static versus truly dynamic behavior, and visually verify CAD-like editing (selection, snaps, window selection, grip/rotation/width).
- **Readability:** Albert Sans, recognizable SDS road-centerline emblem, technical drawing colors, disciplined spacing. Use intentional brand illustration only when it teaches a real mechanism. Diagrams should be dimensioned and source-appropriate, not decorative streetscape variants.
- **Source context:** short accurate figures beside discussion; full-resolution originals in bounded multi-sheet viewer. Never orphan OCR, governing notes, formulas, dimensions or continuation sheets.
- **Accessibility:** keyboard paths and visible focus, labeled controls, pointer alternatives for dragging, responsive wide-screen/phone states, adequate target areas, zoom/focus not occluded by sticky bars.
- **Performance:** defer map engines and huge catalogs until needed; avoid loading full GIS/search/CAD payloads on the homepage.

## Decision process for every autonomous round

1. **Observe, do not assume.** Inspect current main state, active PRs, CI, actual page or CAD output and one representative user task. Distinguish observed failure from a hypothesis.
2. **External research each round.** Read at least one trustworthy relevant UX, workflow, accessibility or engineering source and extract a concrete actionable rule. Record URL, finding, task-specific application, and limits; do not replace tests with generic best-practice citations.
3. **Interrogate friction:** identify user objective, trigger, expected sequence, actual sequence, failure point, consequences and competing design options. Explain why one option is simpler or safer.
4. **Implement a narrow vertical slice** with real functional output and regression tests. Prefer root-cause repair and retiring redundant behavior to new controls. Stop and checkpoint rather than endless replanning.
5. **Adversarial QA by an independently assigned stronger reviewer where available.** Test logic, source accuracy, editing fidelity, error paths, browser interaction, hierarchy, focus/keyboard, mobile/desktop, and code/asset consistency; reopen deficiencies.
6. **Publish the truth:** changed paths, commit/PR, tests run, current CI and site state, reviewed source, user task improved, remaining issue and next exact action. No assertion of eight hours of execution from eight scheduled wakeups.

## Model routing and delegation rules

- **Coordinating/high-capability agent:** determine priorities, review development-history decisions, design workflow architecture, select minimal solution, review all worker work adversarially, approve merging after checks.
- **Lowest-capable worker:** code searches, inventories, repetitive source-link and syntax checks, isolated CSS/DOM fixes, fixtures, routine data cleaning, candidate code patches. Escalate ambiguity or engineering-source uncertainty.
- **Specialist worker when available:** CAD geometry/DWG fidelity, data schema/mapping, browser visual regression, cited standard-version comparisons.
- **Independent reviewer:** test user task end to end; review counterexamples, error states and potential regressions. Do not self-certify an untested modification.
- Use lower-cost models **only if a real delegated execution environment exposes that routing**. Record each actual model and task. Do not fabricate subagents or claim that a ChatGPT Scheduled Task controls its own model selection. An OpenAI API-driven GitHub Actions runner requires separately configured credentials and model availability.

## Quality and release gates

- Current baseline: as of 2026-12-04, PR #59 focused checks passed; the latest main targeted workflow blocked with 'Deployed baseline changed', and the last manual full build had a missing lane-figure source-placement baseline. Current main remains unverified for publication.
- Priority zero is **restoring a reproducible, green publication process** without inventing baseline files or skipping required semantic/source validation.
- Distinguish PR syntax pass vs full build pass, merge vs Pages deployment, generated DWG vs verified native grip behavior, illustrative figure vs official detail.
- Allow routine, verified low-risk fixes to merge/deploy autonomously under the user's current authorization. Require independent source confirmation for engineering parameters, and do not force or bypass failed checks to claim progress.
- Preserve working site/assets, revert regressions, avoid irrecoverable data loss, and keep GitHub issue/PR ledger current between runs.
- A work item closes only when its actual user workflow and relevant generated output are verified, not merely when a source file is committed.

## Research anchors (starting points; revisit relevant evidence each round)

- [GOV.UK Government Design Principles](https://www.gov.uk/guidance/government-design-principles): start with user needs, do the hard work to make complex services simple, design with data, iterate and validate.
- [W3C WCAG 2.2](https://www.w3.org/TR/WCAG22/): focus visibility, target sizing, accessible alternatives to dragging, navigation and keyboard use.
- [GitHub Actions limits](https://docs.github.com/en/actions/reference/limits): a GitHub-hosted Actions job is limited to six hours; extended development must checkpoint across jobs.
- [Codex GitHub Action](https://github.com/openai/codex-action): API-key-backed, model-selectable coding and review jobs when credentials are configured.

This file is subordinate to the official manuals for engineering criteria and to the live repository/CI for implementation status.
