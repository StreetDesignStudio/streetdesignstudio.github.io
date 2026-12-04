# Recurring development: execution and handoff

This is the operational contract for bounded SDS development rounds. GitHub, not chat history, is the source of durable work state. First read the [SDS product and user-workflow brief](sds-product-operating-brief.md) to understand the site's purpose, intended engineer, mental model, architecture, task flows, measurable outcomes, UX constraints, source research, and model routing. Follow all existing instructions in [AGENTS.md](../../AGENTS.md), including source provenance and [context integrity](context-integrity.md).

## Each run

1. Read the current main SHA, open PRs/issues, and newest main workflow result. Inspect prior handoffs before opening anything new.
2. Prefer a reproducible deployment blocker or unfinished PR over new scope. Select one independently testable change with explicit acceptance criteria; avoid duplicating existing work. If another run owns the same task, defer.
3. Work on a dedicated branch based on the verified base SHA. Make changes on an isolated branch. Do not rewrite history or trigger full publication merely to demonstrate progress. A passing, independently reviewed, low-risk PR may be merged and deployed under the user's 2026-12-04 autonomous-development authorization. Engineering criteria or geometry must remain tied to official verified sources.
4. Run the relevant checks; distinguish checks actually executed from pending checks. For UI changes, review desktop and mobile behavior; for engineering guidance, verify official sources and visual context.
5. Commit a bounded change and open/update its PR, or preserve the blocker and next command in an existing issue/PR. Stop rather than repeating an identical failed approach. A partially completed run must leave recoverable state.
6. Report the base/head SHA, changed paths, test results, PR URL, exact remaining task and any known concurrent work. Never equate committed, merged, deployed and verified. The user has explicitly authorized autonomous development, merging and deployment on 2026-12-04, subject to real QA and preservation of correct engineering output. Do not bypass failing checks or force-release to create the appearance of productivity.

## Eight-round active campaign — 2026-12-04

- Eight hourly scheduled ChatGPT development rounds begin **02:00 America/Los_Angeles** and stop after the eighth recurrence. These are **eight independent execution attempts** with GitHub handoff; they do not guarantee continuous eight-hour CPU/agent activity.
- Every round must conduct new, task-specific external UX/research reading; challenge the workflow from the private-firm engineer's perspective; compare at least two approaches; implement and test a bounded actual change; perform adversarial QA; and leave a durable run receipt. Do not just draft more plans.
- Model delegation: direct repetitive tasks to the cheapest available worker when true delegation tools or API-backed runners exist, with higher-capability architecture and independent QA. Report *actual* routing and do not invent subagent executions.
- Prioritize root-cause build recovery, then reconcile existing PRs before new work. Maintain one canonical SDS and BlockLab.
- For each completed round, add a GitHub issue/PR comment with completed tasks, source URLs, commands/results, commit/CI links, exact blocker, and next step. Avoid a new issue for work already covered by an open PR.

## Initial handoff — 2026-12-04

Observed main: [95824fed](https://github.com/StreetDesignStudio/streetdesignstudio.github.io/commit/95824fed77ef75fafcaafb880b5e35e7863eff8d). This snapshot is historical; re-read live state before acting.

- Current main deployment [47302872380](https://github.com/StreetDesignStudio/streetdesignstudio.github.io/actions/runs/47302872380) was in progress at first inspection and subsequently **failed** with `Deployed baseline changed` in the focused publication path. Verify current status anew; this is a historical note.
- Previous completed main deployment [47299223519](https://github.com/StreetDesignStudio/streetdesignstudio.github.io/actions/runs/47299223519) failed in the full build, after the targeted job passed; deploy was skipped. [Build job](https://github.com/StreetDesignStudio/streetdesignstudio.github.io/actions/runs/47299223519/job/144926789606) logged a missing `artifacts/lane-expansion/baseline/site/ladot/mpp-531/01-policies-and-procedures/index.html` in `pipeline/dimensioned_lane_vehicle.py`, propagating through `pipeline/prepare_reference.py`. This is an observed failure, not yet a root-cause diagnosis.
- Existing open PRs: [#58](https://github.com/StreetDesignStudio/streetdesignstudio.github.io/pull/58) CAD portal unification; [#53](https://github.com/StreetDesignStudio/streetdesignstudio.github.io/pull/53) handed signs and base map kit; [#52](https://github.com/StreetDesignStudio/streetdesignstudio.github.io/pull/52) sign-match snippet; [#9](https://github.com/StreetDesignStudio/streetdesignstudio.github.io/pull/9) inline source figures. Do not assume these are safe to merge without examining their current diffs and checks.

### Next runnable task: establish clean-build reproducibility

- First check whether current main CI has already resolved the previous failure or whether an active PR addresses it. Do not duplicate a repair.
- If still failing: inspect the current versions of `pipeline/dimensioned_lane_vehicle.py`, `pipeline/prepare_reference.py` and the workflow. Reproduce or isolate the missing baseline dependency from a clean checkout; determine whether the baseline should be produced earlier or supplied as a verified source. Do not invent a baseline or silently skip required figures.
- Acceptance: a targeted regression test for the dependency, correct lane figure generation in a clean environment, and a passing applicable CI run, with evidence in one repair PR. If the build is already green, inspect the oldest actionable open PR and record a single testable completion step instead.
- No production change is included in this documentation-only proof of concept.

## Handoff record template

- Task / acceptance criteria:
- Base and head SHA:
- Branch / issue / PR:
- Paths changed:
- Checks run and results (including links):
- Remaining blocker / exact next action:
- Status: committed | PR open | merged | deployed | verified | blocked
