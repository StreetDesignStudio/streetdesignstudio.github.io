# Street Design Studio — standing illustration requirements

## BlockLab and the CAD catalogs

- The SDS catalog entry is the source of truth for every shared block. BlockLab must use the same variant for its preview, workspace insertion, single DWG download and inclusion in a family download.
- Preserve the catalog block's geometry, lettering, symbols, orientation, insertion point and units. Resolve speed, handedness, jurisdiction and modified legends by their exact catalog identities. A user may still move, rotate or scale an instance in the workspace.
- Draw catalog CAD previews, the BlockLab inspector and placed blocks from the same verified CAD entities. Plot those same lines, curves and filled contours as vector paths in workspace PDFs, preserving openings in symbols and lettering. Keep reference thumbnails and issued color sign artwork labeled separately from a CAD preview.
- A single-block download must contain the exact native DWG bytes served by the catalog. A family archive must contain those same files. When the selected record or file cannot be verified, show which item is unavailable and allow a retry.
- Workspace packages containing catalog blocks must include the original DWGs and resolve them by relative reference. Keep placement and drawing-unit transforms in the host drawing. Never flatten a catalog block into substitute geometry for CAD export.
- Apply corrections at the catalog source and verify both entry points. Check the exported DWG bytes, displayed CAD paths and vector PDF, including all nine R2-1 speed variants, whenever shared block sourcing or export changes. Run geometry checks with thumbnail requests blocked.

## Traffic arrows

Adrian's standing instruction: **use MUTCD arrow styles only, forever.**

- Every new or revised traffic-direction, lane-use and turn arrow must use a
  verified MUTCD or CA MUTCD source contour. Use `pipeline/mutcd_arrows.py` and its
  source catalog, `data/illustrations/source-assets/mutcd-arrows.json`. Use
  `pipeline/mutcd_sign_symbols.py` for sourced sign arrows such as W16-7P.
- Preserve source proportions. Only uniform scaling, rotation and the applicable
  left/right mirror are permitted. Do not invent arrowheads, bend a standard
  symbol to follow a path, stretch its width independently, or join generic
  line arrows to simulate a turn.
- Select the symbol for the actual movement: a pure turn must not use a combined
  through-and-turn symbol. Orient it from the approaching driver's direction.
- Extend the shared catalog only from an identifiable MUTCD/CA MUTCD figure or
  its referenced official marking detail, and record its provenance.
- Engineering dimension lines, annotation leaders and drainage/grade cues remain
  technical annotations. Do not use those generic arrows as traffic symbols.
- Verify revised arrows at the page's inline display size and at full resolution;
  check lane fit, direction, legibility and adjacent dimension labels.

## Editorial context integrity: orphaned sheets and "blind-man" text

These are failures of **section-level comprehension**, not merely missing files or broken URLs. Apply the complete rules in [Context Integrity](docs/quality/context-integrity.md) whenever generating, revising or auditing SDS guidance.

- **Orphaned sheets:** An indexed drawing can still be detached from its parent publication, adjacent sheets, heading, notes, design treatment or source-page context. Show the drawing number, sheet X/Y, agency, edition, source page, relevant notes and a direct path to the ordered parent set. Do not split multi-sheet manuals into unconnected islands.
- **Orphaned "blind-man" text (user shorthand):** Explanatory paragraphs, OCR, variables, notes or captions that force a reader to imagine a diagram they cannot see, identify or reach; conversely, an unexplained figure without sufficient context. Reunite prose with the *correct source visual*, explain the subject and its operative criteria, and make the original accessible without hunting.
- **Section test:** A first-time engineer should know what the treatment is, why it matters, what to inspect, which dimensions and conditions govern, where the actual source is and how to open the complete drawing set.
- Keep small legible figures beside discussion; retain full-size, zoomable originals inside a bounded publication viewer. Preserve provenance and source geometry. Do not fabricate sheets or generic illustrations, duplicate full-page images indiscriminately, or replace a missing source with a plausible rendering.
- QA visually at desktop and mobile widths. Existing canonical-sheet/index checks are necessary but cannot certify semantic grouping. Log detached sheets, context-free OCR, unattached captions, missing visuals and incorrect parentage with their intended repairs.

## Engineering illustration fidelity and legibility

- Treat technical illustrations as engineering drawings, not as generic conceptual art. New and revised SDS-created diagrams should be visually credible beside MUTCD/CA MUTCD, Caltrans, LADOT and standard plan drawings: orthographic plan/section/elevation, disciplined weights, clean source contours, meaningful dimensions, conventional leaders, restrained markings/colors, and labels that remain readable when embedded in the article. Do not add decorative vehicles, trees, gradients, axonometric views or 3D embellishment without an actual design purpose.
- Style *to the technical quality* of agency standards, but never pass off an SDS explanation as an agency-issued figure. Preserve exact source/edition labeling; source drawings remain publisher drawings, author-generated schematics remain SDS figures.
- Use actual source figures instead of redrawing when the exact publisher diagram exists. Never stretch an official symbol, alter a governed dimension or use arbitrary traffic-direction arrows. The MUTCD source-contour rule above is unchanged.
- At review time, check every dimension/label at its **inline displayed size** (desktop 1440/1920 and phone 390 pixels), not merely at 1800-pixel native resolution. Figures should be big enough to support reading or linked directly to the official zoomable sheet when detail cannot fit inline. Thumbnails are for navigation, not a substitute for readable technical figures.
- Exploit wide screens selectively: enlarge technical tables, plan/section drawings and bounded sheet viewers; keep paragraph line lengths manageable and honor explicit narrow reading preference.
- Before mass regeneration, compare against ongoing SDS changes and preserve the already-reviewed figures, source-accurate symbols, exact placements and downloadable vector formats.

---

## Portfolio-wide agent delivery contract (2026-12-04)

Canonical policy: https://github.com/StreetDesignStudio/streetdesignstudio.github.io/blob/main/docs/quality/agent-orchestration.md . Preserve all pre-existing requirements.

1. **Preflight:** read current HEAD, source/generator, tests, open related PRs and issues, latest CI and active workers before editing. Confirm this repo's authority. One file writer at a time; isolate independent workers in branches.
2. **Complete slices:** convert major requests into bounded user tasks with written acceptance criteria, plus durable backlog for remaining authorized scope. Finish existing failing/near-finished work before unrelated redesigns. Do not claim a partial slice satisfies everything.
3. **Orchestrate truthfully:** one accountable lead, bounded delegated files and input SHAs, named tests and stop condition. Delegate only when real tools exist; mechanical tasks to lighter resources, independent high-capability QA for high-risk work where available. No fabricated agents or tests.
4. **Verify outcomes:** record `implemented`, `checked`, `committed`, `pr`, `merged`, `deployed`, `verified`, `blocked` separately. Each check must say PASS/FAIL/BLOCKED/NOT RUN, exact environment and evidence. A code commit is not a published site; a format-valid DWG is not a working AutoCAD dynamic block; a picture is not verified geometry.
5. **Safety and anti-loop:** max two identical failed retries without new evidence, then record exact blocker and recovery. No guesswork for source standards, engineering geometry, map coordinates, numerical answers or screenshots. No destructive reset/force push, suppressed test, fake build artifact, leaking secret, unauthorized proprietary/public code transfer.
6. **Handoff:** update an existing GitHub issue/PR for multi-step work: user job, acceptance, baseline SHA, file owners, commit/PR, tests and their results, exact release state, open risks and first executable next step. Resume it before planning another round. Instruction files are soft rules; CI/rulesets protect branches only when actually configured.

## Before you open or merge a pull request

1. Run `python3 pipeline/pr_checks.py` (first `--setup` on a new machine). It lists every failure in one run. Fix them all before pushing.
2. Write the description to a file from `.github/pull_request_template.md` and run `python3 pipeline/check_pr_body.py body.md`. GitHub does not apply the template to pull requests opened through the API or `gh`.
3. If the pull request publishes, set `baseline_commit` to the commit that is live now, then seal the manifest. The `targeted` check applies the release to the live site and fails if it is stale.
4. Merge publishing pull requests one at a time. If main moved after the check ran, update the branch and let it run again.
5. A change without a new focused release merges without publishing. It goes live with the next release that covers it, or with a manual full build.

## Repository-specific controls

Canonical SDS and BlockLab. Preserve all existing requirements about authentic MUTCD traffic arrows, engineering dimension readability, and orphaned sheets / blind-man text. Before UI changes, prioritize failing build/CI and existing PRs. Test journey: jurisdiction/source → exact edition/figure/sheet → usable CAD/DWG, sign legend, map data or download. Respect 1 GB Pages/storage shards and immutable asset paths. Current eight-round ledger is issue #60; never infer a successful deploy from a main push.

The [SDS product brief](docs/quality/sds-product-operating-brief.md) gives representative standards, CAD and map tasks for testing interface changes. The [December 4 campaign handoff](docs/quality/recurring-agent-handoff.md) links its schedule, original build failures and current work ledger.

## Task ownership and completion

- Use the user's requested end state as the definition of done. Preserve scope and constraints. Do not add limitations, substitute a smaller deliverable or treat the existing repository as the limit of the work.
- Research missing data, implement missing functionality and correct test failures. A PR, passing build, deployment, checklist or intermediate phase is a milestone. Continue automatically with the next authorized requirement.
- A blocker applies only to the work it prevents. Pursue independent work and permitted recovery paths. Keep a persistent checklist with per-item evidence and resume it at the start of every subsequent session.
- Never claim acceptance from a placeholder, link, card, download, proxy metric or unrelated check. Keep implementation, review, merge, deployment, live verification and engineering acceptance separate.
- Before ending a turn, consider what you would do if asked to keep going. Do that work now when authorized. Stop only at completion, an unavoidable dependency that requires user action after all independent work is exhausted, or an explicit stop request. Document any remaining dependency and the first executable recovery step.

## SDS Phase 1–3 acceptance

Resume the 19 sitewide revisions and 80 engineering cases in #276, the file holds in #277 and the evidence register in `data/phase123/acceptance.json`. Keep those records current. Scope is CA, WA, OR, CO, FL, AZ, ID, TX, UT and DC with shared federal MUTCD and SHS only. Run `node pipeline/phase123.cjs` before claiming completion. A nonzero result means the phase remains open. The build may publish incremental corrections while the engineering gate is open.

For this sign work the following stricter requirements govern any new block, master or export. Inventory each issuer, adoption, exception, effective and superseded date, source page, code, size, variant and redistribution authority. Compare normalized geometry, design dimensions, borders, radii, colors, symbols, lettering, font series, spacing and layout. Share a single canonical geometry and DWG across identical artwork, preserve meaningful differences and explicit sizes, and keep IDs and aliases outside the artwork. Never substitute federal art for a missing exception.

Only closed polylines, HATCH with closed polyline boundaries and editable MTEXT in the verified issuer font may be graphical entities. Distinguish structural records. Inspect model and paper spaces, all definitions, hidden and frozen layers, and nested contents. Prohibit INSERT in delivered geometry and hold incompatible masters. Verify Layer 0, true units, origin, dimensions, widths, fills, order, lineweights, corners, offsets, metrics, extents and legibility against originals. Require independent native open, insertion, save, reopen, plot and measured overlay per file. Report deviations by file, retain access to the DWG, and distinguish release from engineering acceptance. Never count browser round trips as native proof. Verify all downstream tools, then check home last.

For each of the nine downstream route reports used in Phase 1–3 acceptance, include one `results` entry per `signKey` (the JSON array of issuer, code, size, variant and effective date serialized as a string). Record the actual resolved `faceId`, canonical `file` path and `dwgSha256` on every entry, including each alias. Compare them with the approved drawing manifest. Keep ambiguous plan callouts unselected.

For each Phase 1–3 DWG, retain native original and reopened inventories, a separate save-as copy, plot, measured overlay and insertion log bound to the actual file hashes. Follow [native review](pipeline/native_sign_review.md) and its negative controls. Keep private review records separate from public geometry.

## Standing CAD release direction

The owner has authorized full CAD release. Never quarantine a DWG, hide a download, or disable access to an existing file unless the owner specifically requests it. Report findings beside the file. Distinguish the owner's publication authorization, third-party redistribution rights and engineering evidence. Publish authorized SDS geometry through reviewed releases and keep issuer-original links available. Do not republish third-party files without rights, invent missing geometry, or mark a file verified without the required independent proof. Retain the entity and deduplication rules for new SDS drawings.
