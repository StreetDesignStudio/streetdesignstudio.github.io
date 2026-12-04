# Agent orchestration contract — Street Design Studio portfolio
Version: 2026-12-04. Owner scope: all repositories in the connected StreetDesignStudio organization and drzkid96 portfolio. This file defines the shared method; each repository's AGENTS.md is the local always-on entrypoint. Existing engineering, privacy, licensing and product-specific constraints remain in force.

## The purpose
Produce practical, correct artifacts: authoritative standards with context; trustworthy geospatial data; usable AutoCAD/DWG/AutoLISP tools; intuitive CAD and map workspaces; reproducible builds; exam materials with verified solutions; and independent reusable capabilities. Count outcomes for the end user, not messages, PRs, pictures, lines of code or generated files.

## Hierarchy and canonical systems
1. Respect governing system/platform safety rules, the user's current instructions, existing repository licenses and source authority. Never use this document to override those.
2. For the Southern California standards site and BlockLab, `StreetDesignStudio/streetdesignstudio.github.io` is canonical. `drzkid96/streetdesignstudio.github.io` and `drzkid96/SoCal-Super-Standards` are legacy/migration surfaces; do not build competing product versions.
3. `drzkid96/cad-studio-portal` and the concept apps can be independent prototypes or sources of verified mechanisms, not authoritative substitutes for the canonical SDS experience. Media shards and map data are dependent infrastructure, not independent sites.
4. Do not make a repo public, move proprietary assets into public repos, change license, delete old release paths, force-push, merge unrelated work, or downgrade protections as a shortcut.

## Mandatory preflight: before planning a change
- Retrieve actual remote repo, default branch and HEAD, root AGENTS.md and relevant scoped guidance, target source and tests, current PRs/issues affecting the same feature, open worktree/branch ownership when available, and recent CI/deployment outcome. Prior conversation summaries are hypotheses; repository reality wins.
- Decide whether this repo is canonical, a dependency, a prototype, a legacy redirect or a distributable library. Locate source-of-truth datasets and generator scripts; do not patch a generated output when the generator is the owner.
- Establish one user job (example: find a marking, verify its edition/figure, export a usable DWG) and one smallest complete vertical slice. Write acceptance criteria **before** coding: expected action, output artifact, validation environment, negative cases, and which external/source facts must be checked.
- Check existing work first. Repair or integrate a nearly complete issue/PR before starting a parallel implementation. Do not create replacement implementations without recording a reason and migration plan.

## Orchestration topology
- One accountable **orchestrator** maintains backlog, task priority, ownership and final acceptance. Use the strongest reasoning available for architecture, conflicts, source-critical decisions and QA, not rote transcription.
- Delegate only independent, bounded activities when actual tools/models permit it. Each worker gets: issue/task ID; exact file/directory ownership; input snapshot SHA; objective and exclusions; tests; artifact path; handoff format; stop condition. A worker does not delegate further without explicit orchestration.
- **One writer per file at a time.** Separate branches/worktrees for parallel independent changes. Do not edit someone else's active PR, force reset, blindly cherry-pick, or overwrite generated products. Rebase/reconcile after upstream changes; check base SHA before writing.
- Cheap/deterministic tooling handles inventories, source matching, link scanning, calculations and repeatable checks when it really can. Do not manufacture multi-agent/model claims or spin up workers for trivial sequential edits.
- Critical, externally published, geometry-bearing and security-related outputs require an independent adversarial review when possible. The author cannot certify its own unobserved production behavior.
- If parallelism cannot be made safe, run sequentially. A small finished slice beats five simultaneous unfinished branches.

## Execution: minimum valuable change
1. Define observed defect or user friction, evidence, expected behavior and the simplest two plausible remedies.
2. Verify underlying source/provenance, affected dependencies and current code. For rapidly changing external design or software decisions, consult a current source and record the applied finding; do not search just to create research theater.
3. Implement a complete thin slice. Prefer restoring working functionality, simplifying actions and eliminating duplicate UI before adding new tabs, layers, frameworks or decorative assets.
4. Add focused regression tests and run the **actual** available build/check command. Mark environment-dependent checks honestly.
5. Validate the user journey, negative cases, and regressions. For web UI inspect appropriate desktop/phone widths with a browser if available; otherwise mark visual QA not run. For native CAD test in AutoCAD/Civil 3D when available; a DXF round trip or signature check cannot verify dynamic grips.
6. Commit/push reproducible state and open/update a PR or issue receipt. Check CI for the specific SHA; if merged, check target branch; if published, check actual artifact at the deployed URL. Provide the exact next executable action if any gate is blocked.

## Release truth ledger
Always distinguish these states:
- `implemented`: code changed locally
- `checked`: named test run on named environment, with actual result
- `committed`: commit exists on a known branch/SHA
- `pr`: PR opened/updated; not merged
- `merged`: target branch contains the change
- `deployed`: deployment job succeeded for that target SHA
- `verified`: externally observed correct real behavior on the published site or target native application
- `blocked`: requirement unmet, exact reason and recovery recorded
Never collapse states, report tests as passing when not run, use green unrelated CI as acceptance, or describe a generated DWG/GIF as fully functional without its required checks. A blocked mandatory check means **NOT COMPLETE**.

## Quality gates by artifact
**Guidance/standards:** governing agency, edition, exact page/drawing, required conditions, thresholds, source notes, correct adjacent figure, complete sheet context, permissions and accessibility. No invented MUTCD arrows, agency styles passed off as official, detached OCR or context-free sheets. Verify inline diagram legibility at actual display scale.

**CAD/DWG/AutoLISP:** units, coordinate frame, layer 0 insertion where intended, geometry fidelity, naming, dimensions, grips/actions/visibility states, compatibility, save/reopen/export, error recovery and operator command flow. Separate static/parser/LibreDWG/libdxfrw tests from native AutoCAD/Civil 3D tests. AutoLISP pitfalls include unsupported predicates/math, protected `T`, host-specific command streaming and failure paths; preserve meaningful test logs.

**Map/data:** source agency, source URL, acquisition/edition date, licensing, observed vs inferred fields, CRS, units, geometry type, spatial extent, counts, dedup keys, temporal rules, reproducibility, unmatched records and dataset schema. Never geocode guessed positions into observed inventories. Keep simple visual layer controls, with advanced filters discoverable. Test nonempty maps, representative queries, downloads and mobile behavior.

**Static sites/asset shards:** source-to-build dependency graph, links and anchor validity, fast/clean builds, artifact sizes, GitHub Pages storage budget, immutable media paths, manifests and deployment ordering. Treat missing baselines as real failures; never fabricate generated artifacts, bypass a baseline integrity check, or remove content to force a green build.

**Exam/study tools:** original content and copyright clearance, independently recomputed numeric answers, reliable reference pointers, versioned content manifests, representative browser interaction, preserved private attempt/progress data. No invented handbook pages.

**Public capability releases:** check duplicate catalog IDs, runnable examples, dependency and license provenance, user-level input/output examples, SHA-256 manifest, reproducible package tests and accurate supported limitations. Do not re-publish the same mechanism under another name.

**UX/visual:** test first action, navigation friction, feedback, scale/zoom, keyboard/mobile accessibility and actual artifact use. A realistic-looking technical figure is not a verified technical figure. No mass image generation as a substitute for missing engineering context. Simple-first UI; expert options accessible but not always visible.

## Retry and failure controls
- Diagnose before retrying. At most **two identical unsuccessful attempts** without new evidence or a materially changed remedy; then stop the failing approach and file a blocker with exact command, error, SHA and recovery.
- Do not loop through summarizing, redesigning, rebuilding or asking for confirmations while authorized work can continue. If access truly fails, preserve a ready-to-apply patch or exact PR and log the access scope needed; don't claim publication.
- Existing tests and facts can be reused across rounds, but re-run when changed inputs invalidate them.
- Prefer reversible additions and focused changes; forbid destructive migrations without verified backup/recovery and review.
- Minimize privilege for tokens, workflows and dependencies; never expose secrets in prompts, PRs, logs or the browser bundle.

## Durable round receipt (required for multi-step/recurring work)
Store one concise source-of-truth record in the existing GitHub issue/PR, not solely in chat:
```yaml
task_id: "issue/PR or named objective"
repo_and_branch: "owner/repo @ branch"
base_sha: "observed starting revision"
owner_and_files: "one writer and precise paths"
user_job: "real action and expected usable output"
evidence_and_options: "observed failure, sources, two candidate remedies"
changed_commit: "commit SHA + changed paths or none"
checks:
  - "test command | result PASS/FAIL/BLOCKED/NOT RUN | evidence URL/output"
release_state: "implemented | checked | committed | pr | merged | deployed | verified | blocked"
acceptance: "which end-to-end behaviors passed, and in what environment"
unresolved: "exact problem and impact"
next_action: "first executable step, owner, and preconditions"
```
If nothing was changed, record this as investigation, not a completed development round. A recurring runner resumes the latest issue receipt and previously open PRs before creating new work. The SDS eight-round campaign uses issue #60 as its current ledger; this is not a generic permanent task ID for other repositories.

## Enforcement levels: do not misrepresent them
`AGENTS.md`, `CLAUDE.md` and Copilot instructions are **agent behavior guidance**, not inviolable controls. PR templates and receipts improve auditability; tests enforce only what they actually check. Required GitHub status checks, merge restrictions, reviewers and deployment protections require GitHub repository settings/rulesets and cannot be claimed active simply because these documents exist. For critical public deliverables, prefer machine-executable CI and protected-branch release gates after validating they work.

## Review checklist
- Correct canonical repo and exact active branch? Correct source-of-truth generator?
- Existing work preserved and collisions prevented? Complete user job delivered rather than a cosmetic fragment?
- Claims and diagrams backed by source; geometry and dimensions trustworthy?
- Actual target environment tested, or truthfully marked NOT RUN? CI/build SHA and deployment matched?
- No proprietary leak, secret, unsupported license or destructive change?
- Receipt includes changed paths, evidence, blockers and the next concrete action?
