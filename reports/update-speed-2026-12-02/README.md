# Street Design Studio — update benchmark package

This report-only package contains the measurement scripts and selected evidence for the backend repair, deployment checkout optimization and subsequent incremental interface update. It contains no site archive, expanded site, source checkout, dependency bundle or raw log.

Start with [the report](REPORT.md) and [the machine-readable summary](benchmark_summary.json). The summary's status and production-validation fields identify the final acceptance state. [INVENTORY.md](INVENTORY.md) lists sizes and preparation changes. [PACKAGE_MANIFEST.json](PACKAGE_MANIFEST.json) records the SHA256 of each payload file, its original source filename and digest, and every redacted field.

## What is included

- `harnesses/benchmark_updates.py`: repeated local extraction, hashing, backend-only application and one/five-asset copy measurements; a separate optional live network mode.
- `harnesses/cached_recovery_bench.py`: three-trial forced-expiry selection and public Release archive transfer using pinned, previously verified deployment metadata.
- `harnesses/sparse_checkout_bench.py`: three fresh, isolated partial-clone/sparse-checkout trials, with commit ancestry, full-history and exact checked-out blob checks.
- `harnesses/verify_public_asset_hashes.py`: bounded concurrent public asset downloads checked against an explicit source commit; this checks deployed bytes, not browser interaction or download completion.
- `evidence/`: individual trial measurements, CI phases, archive equality checks, compact file-preservation results and focused interface validation. Intermediate interface evidence retains its capture-stage meaning; final production acceptance is in the report and summary.
- `recovery_metadata/`: the five original public connector responses used by the pinned recovery test. Their bytes match the metadata hashes in `evidence/cached_recovery_results.json`.

Three scripts are unchanged. In `sparse_checkout_bench.py`, only `WORK` and `SOURCE` defaults change from temporary absolute locations to script-relative paths. Timing code, commands, pinned commit, budgets and validation remain unchanged.

The public asset helper is copied unchanged from its final source. After the first check, its owner corrected only the reported limitations text to mention exclusions when `--exclude` is supplied. Requests, timing and limits are unchanged; the manifest records the earlier helper's hash.

## Interpretation and limits

The local measurements use five trials. Recovery selection and public transfer use three trials. The separate live GitHub deployment-discovery series stopped at the anonymous API quota before completing a timing sample; `evidence/network_results.json` preserves that outcome. Cached recovery metadata is not a replacement measurement of live discovery.

Workspace transfer and checkout timings are not GitHub Actions runner timings. Filesystem, HTTP and service caches were not controlled. Recorded CPU time covers the Python process; wall time includes child JavaScript checks. CI source workloads and queue conditions differ, so the report separates phase measurements, external wait and one-time snapshot bootstrap from routine updates. A follow-up run verifies behavior without creating a matched experimental control.

The package excludes the downloaded archives, expanded sites, complete file/path inventories and raw logs. `evidence/ux_preservation_summary.json` preserves all original scalar preservation results, the lengths of the omitted path lists and the source evidence digest. `new_actions_inventory.json` was already a small count/digest summary; it is not a full inventory.

Only workspace paths and references to omitted raw logs were removed from selected JSON evidence. Public GitHub URLs, commit/run/artifact IDs, timestamps, numeric measurements and content digests remain. No signed download URLs or credential values are included. The harnesses can produce new absolute input paths in their own result files; sanitize those before publishing a new run.

## Reproduction prerequisites

Use Python 3.12, Git and Node.js on Linux/POSIX. The scripts import the repository's `pipeline.targeted_publish` and `pipeline.pages_snapshot` modules. Node is used by the publisher's existing JavaScript syntax checks. The sparse checkout script also uses process-group signals and filesystem allocation statistics. It is not directly portable to native Windows without equivalent process/filesystem support.

The measured publisher module is available at repair commit `5a87cb894f24fd279e70ecd031ae1d5cf6bc0ca4` and checkout-optimization commit `9c58df8`. Its SHA256 is `fc0cad8498df970e7b288aa0048aabd2a5be718a4935c5a1860439471a01877f`. Later interface commits add the grouped replacement optimization, so use the pinned source when reproducing these historical local timings. Use the final report's production commit for final interface tests.

No Python third-party package installation, full site build, upload or deployment is part of these harnesses. Allow several gigabytes of temporary disk space for the exact ZIPs, extracted site and isolated trial copies. Network tests additionally require access to public GitHub release assets and, for live discovery, a sufficient API allowance. They never need a credential included in this package.

### Set up an isolated replay directory

Run these commands from the package directory. They create a sibling source checkout and benchmark workspace outside the package:

```sh
mkdir -p ../replay-work/benchmark_work
cp harnesses/*.py ../replay-work/benchmark_work/
cp -R recovery_metadata ../replay-work/benchmark_work/
git clone --filter=blob:none --no-checkout https://github.com/StreetDesignStudio/streetdesignstudio.github.io.git ../replay-work/site-backend
git -C ../replay-work/site-backend sparse-checkout set --cone pipeline
git -C ../replay-work/site-backend checkout --detach 5a87cb894f24fd279e70ecd031ae1d5cf6bc0ca4
```

The source checkout retains history and materializes the pipeline plus repository-root files. The sparse checkout benchmark later creates its own independent checkouts. Its fixed source commit and ancestor checks remain the original ones; new remote refs and changed network/cache conditions can affect a later fetch measurement.

### Required exact input fixtures

| Input | Expected identity | Placement under `../replay-work/` |
|---|---|---|
| Original deployed Actions ZIP | Artifact `15643531815`; run `46948042480`; 250,266,957 bytes; SHA256 `bba4861606cc4b9b8aabb54f4883d5d0d9f9f8b5e155772b56277e2fda5cfdf6` | `pages-baseline-9285de5a.zip` |
| Extracted original published site | 20,327 files; 5,015 HTML; 386,269,853 expanded bytes; inventory SHA256 `c77ee6633dc02fe938b85539ace773f597b7a4ab81363efb794f2b6ca7485ab1` | `backend-baseline-files/` |
| Independent post-repair Actions ZIP | Artifact `15653773500`; run `46968418537`; 250,265,934 bytes; SHA256 `156f40938ddecd50cb541918451f7f84810de87c9e46c3d434791a2f1d10057d` | `benchmark_work/new_actions_artifact.zip` |

Obtain these exact bytes through their authorized artifact or recovery source and check their digests before running. The old and new ZIP containers have different hashes, while every extracted published file is identical. Substituting one ZIP for the other fails the pinned archive check.

The captured repair Release is public: [pages-recovery-46968418537-1-5a87cb894f24](https://github.com/StreetDesignStudio/streetdesignstudio.github.io/releases/tag/pages-recovery-46968418537-1-5a87cb894f24). Its exact public archive/receipt URLs are in `recovery_metadata/release.json`. The canonical receipt is also included as `evidence/verified_recovery_receipt.json`. Using that Release ZIP as the local comparison input can test download consistency, but it would no longer independently prove equality to an Actions download. The recorded historical proof used a separately downloaded Actions ZIP.

Extract only after validating the ZIP identity. The publisher's `unpack_artifact` helper enforces its archive path/type and size restrictions; use it rather than an unbounded generic extractor. The inventory digest is SHA256 of the JSON mapping of relative file path to file SHA256, with sorted keys and separators `(',', ':')`.

### Run the historical local series

With the exact original ZIP and extracted site in place:

```sh
python3 ../replay-work/benchmark_work/benchmark_updates.py local --trials 5
```

This runs only on temporary copies, verifies the original site is unchanged and saves `local_results.json` beside the copied harness. You can also supply `--repo`, `--archive`, `--site` and `--output` explicitly. The exact historical ZIP check is intentionally retained.

### Run the pinned recovery series

With the metadata, post-repair Actions ZIP and extracted original site in place:

```sh
python3 ../replay-work/benchmark_work/cached_recovery_bench.py --trials 3 --max-network-bytes 1700000000
```

The harness reads cached metadata, overrides only the selected artifact's `expired` flag for the forced-expiry branch, obtains fresh public receipt/archive bytes and passes them through the production validators. It permits no GitHub REST/GraphQL metadata requests or writes. The successful deployment itself is pinned rather than rediscovered.

**Time-sensitive limitation:** the original metadata records Actions expiry at `2026-12-03T20:54:59Z`. The unchanged script first asserts that the captured normal Actions artifact is still available, so that assertion will stop a later replay after the recorded expiry. Do not silently extend that date or present a clock-adjusted historical replay as a current availability test. For a new timing series, deliberately capture a new successful deployment and matching artifact/receipt inputs, identify the new dataset, and retain the same production proof checks. The public durable archive and its receipt can still be independently checksum-verified after Actions expiry.

### Run the sparse checkout series

```sh
python3 ../replay-work/benchmark_work/sparse_checkout_bench.py
```

This uses the official public repository, three new directories, full commit history with `blob:none` filtering and a pipeline-only sparse checkout. It stops when filtering is rejected, a phase exceeds its timeout or received Git object files exceed the 450 MB cutoff. The cutoff measures object-file bytes, not an exact count of network protocol bytes. New raw Git logs remain local and are not part of this package.

### Optional fresh live-discovery series

```sh
python3 ../replay-work/benchmark_work/benchmark_updates.py network --allow-network-read --trials 3 --site CURRENT_VERIFIED_EXTRACTED_SITE
```

This mode uses the currently deployed baseline and must receive its matching extracted site. It is a new experiment, not a replay of the stopped historical trial. Respect API quota responses and the configured transfer budget. An existing `GITHUB_TOKEN` environment value is optional; without one, authenticated Actions ZIP transfer is reported unavailable. The package contains no token. Do not combine measurements if the live baseline changes during the series.

### Repeat the first-release public asset check

```sh
python3 ../replay-work/benchmark_work/verify_public_asset_hashes.py --repo ../replay-work/site-backend --commit b498acb3d2059c94ae76403c323c7070e095e9ef --exclude public/css/production-workflows.css --output ../replay-work/benchmark_work/public_asset_verification_b498.json
```

The original single check verified 13 assets and 168,598 downloaded bytes with four concurrent requests. The stylesheet undergoing the separate preview correction was explicitly excluded. This helper uses the public-file list in that commit's first `copy_public` operation. It compares the current public responses with the pinned commit, so later changes to those assets can correctly produce a mismatch. Its public version queries contain content-hash prefixes, not signed credentials. A byte match does not establish that a browser interaction or user download completed.

The final CSS-only check uses the same helper without an exclusion:

```sh
python3 ../replay-work/benchmark_work/verify_public_asset_hashes.py --repo ../replay-work/site-backend --commit c6e69a08eb75522c46440248c0fa99a49b45cdcc --output ../replay-work/benchmark_work/public_asset_verification_c6e69.json
```

`evidence/public_asset_verification_all14.json` combines the original 13 observations with that corrected stylesheet observation. Every recorded size and digest was compared with source at the final commit. The 13 unchanged assets were not downloaded again; their earlier observation times are retained. This is an integrity proof across two checks, not a simultaneous 14-file transfer benchmark.

## Verification of this package

All bundled JSON parses, all Python scripts parse and the three available CLI help paths run without network access. Packaged recovery metadata matches the hashes recorded during the actual trials. `PACKAGE_MANIFEST.json` provides hashes for every payload file; it excludes itself and `INVENTORY.md` to avoid self-referential hashes. The inventory and manifest are generated after final report assembly. No benchmark was rerun merely to package these files.
