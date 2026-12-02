# Incremental publication and recovery

Routine publication starts from the newest independently verified successful
GitHub Pages deployment. An explicit, hashed manifest applies bounded changes
to its existing site files. Source imports, map compilation, standards and CAD
generation, media publication, and the full site build do not run on this path.

## Full builds require an explicit manual request

Only `workflow_dispatch` on `main` with `full_build: true` can select the full
build job. Both the Python publisher and the workflow enforce that rule. A push
or manual run with the checkbox clear can only use verified incremental
publication. Pull requests run Python safeguards and JavaScript syntax checks
without building or publishing the site.

Missing or invalid manifests, unavailable baselines, integrity failures,
unexpected errors, and superseded commits stop publication. They never start a
full build. The existing live site continues serving while a release is blocked.

| Mode | Meaning |
| --- | --- |
| `fast` | Complete source delta and bounded output operations are verified. |
| `check` | Verification only; the event or reference cannot publish. |
| `full` | Explicit manual full-build request on main. |
| `blocked` | Source, baseline, or output integrity cannot be established; exits 1. |
| `retry` | Temporary service failure exceeded the bounded retry budget; exits 1. |
| `superseded` | A newer main commit exists; exits 1. |

## Durable recovery without rebuilding

The normal Pages Actions artifact is the preferred input. The Pages upload
action defaults to one-day retention. Before deploying, the workflow therefore
saves the exact artifact ZIP and a canonical JSON receipt as content-addressed
assets of a dedicated GitHub Release. Existing matching snapshots are reused;
conflicts stop publication. Published assets and tags are never overwritten or
deleted by this publisher.

The deployment job first preserves the current live baseline, then the new
candidate. A draft archive release is published only after both assets verify.
Snapshot failure blocks the new Pages deployment. This protects the current
site even when the next publication fails.

The receipt distinguishes two commits:

- **Source commit:** the independently verified source of the archived Pages
  files, together with its exact workflow run, deployment attempt, artifact ID,
  byte count, and SHA-256.
- **Writer commit:** the current main commit that first creates the archive tag.
  The release's actual Git tag must point to this commit. The source must be an
  ancestor of the writer, and the writer must be an ancestor of the current
  checkout.

For a new candidate these commits are equal. When archiving an earlier live
site, they differ. The release stores a recovery archive; it does not create a
new code release or move a tag at the older source commit. This works with the
existing workflow token and requires no new credential or workflow-write scope.

A snapshot alone is not evidence that a site was deployed. Recovery first
verifies the newest successful Pages status, its exact successful deploy job,
and that job's workflow run attempt. Only that deployment's snapshot is eligible
when its normal artifact is missing or expired. A later failed rerun cannot
invalidate an earlier still-live successful attempt, and an unrelated job named
`deploy` cannot override actual Pages deployment evidence.

Missing, ambiguous, or invalid recovery data blocks publication. The publisher
does not silently select an older surviving snapshot. Downloaded bytes must
match the receipt and release-asset hashes. Existing archive checks still
reject traversal, duplicate paths, links, special files, and an expanded site
larger than 1 GB. The short-lived Actions artifact retention stays unchanged.

## Backend-only changes preserve all published files

A manifest with `backend_only: true` must use `operations: []` and may change
only an exact allowlist: deployment workflow, publisher and snapshot scripts,
their tests, this document, and the manifest. The complete source delta and
before/after hashes are still mandatory. Public assets, content, build inputs,
and arbitrary paths are excluded from this exception.

This path republishes the verified site files without modifying their paths or
bytes. The Pages ZIP is newly packaged, so its container digest may differ. It
advances the recorded source baseline without regenerating the site.

## Temporary failures and stale jobs

HTTP 408, 429, 500, 502, 503, and 504 and temporary transport failures receive
bounded retries. A 403 is retried only with rate-limit or retry evidence. The
budget permits at most four attempts, a 120-second retry budget, 30 seconds per
wait, and 60 seconds of total backoff. A server-requested minimum wait that
exceeds the budget stops the request instead of retrying early.

Retries restart partial downloads, obtain fresh signed URLs, and verify the
complete digest. Repository credentials are never forwarded to storage hosts.
Uncertain writes are reconciled by exact lookup before another write is
considered. A conflicting or incomplete published snapshot is not replaced.

Current-main checks run before preparation, before output promotion, before
each snapshot write, and immediately before Pages publication. Explicit manual
full builds also check before starting and before publishing review branches,
media shards, and downloads. Diagnostic artifacts may still be retained after
a failed test; stale runs cannot publish a new site.

## Operating the workflow

For a focused change, list the complete source delta and intended output
operations in `data/reference/targeted-release.json`, then run:

```sh
python pipeline/targeted_publish.py --seal-manifest
python -m unittest pipeline/test_targeted_publish.py pipeline/test_pages_snapshot.py pipeline/test_mutcd_arrows.py
```

Review and commit the source and sealed manifest together. To retry current
source after a service outage, use **Actions → Deploy to GitHub Pages → Run
workflow**, choose `main`, and leave the full-build checkbox clear. Rerunning
an older workflow retains its original source SHA and can correctly stop as
superseded.

For `blocked`, fix the reported manifest, provenance, or storage problem. For
`retry`, rerun the current commit after the service recovers. Neither result
authorizes enabling the full-build option.

## December 2, 2026 repair

GitHub's Actions incident delayed the earlier sign-cart repair. Run
`46948042480`, source `9285de5a7801411bb0384fdb05afa80426c4fc22`, later completed
through the incremental path with its full-build job skipped. All five live
cart assets matched the committed SHA-256 values.

The earlier backend converted API errors, expired artifacts, and validation
failures into `mode=full`. This repair removes that fallback, preserves durable
recovery copies, and strengthens deployment identity and stale-run checks. It
changes no public site files, hosting provider, permanent credentials, media
configuration, or billing settings.

## Platform references

- [Pages artifact inputs and retention](https://github.com/actions/upload-pages-artifact/blob/main/action.yml)
- [Release storage limits](https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases)
- [Release asset API](https://docs.github.com/en/rest/releases/assets)
- [Release creation and workflow permissions](https://docs.github.com/en/rest/releases/releases)
- [Draft-first immutable release publication](https://docs.github.com/en/code-security/concepts/supply-chain-security/immutable-releases)
