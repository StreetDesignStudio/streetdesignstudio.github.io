# Package inventory

Status: **final**. Payload: **36 files, 451,426 bytes**. This count excludes the manifest and this inventory.

| File | Bytes | Preparation |
|---|---:|---|
| `README.md` | 13,295 | New package guide; documents prerequisites, fixture identities, historical scope and omissions. |
| `REPORT.md` | 29,300 | Renamed the final source report to REPORT.md for publication; content bytes are unchanged. |
| `benchmark_summary.json` | 155,897 | Unchanged source bytes |
| `evidence/browser_final_checks.json` | 1,747 | Unchanged source bytes |
| `evidence/browser_first_release.json` | 2,193 | Unchanged source bytes |
| `evidence/browser_workflow_checks.json` | 3,477 | Unchanged source bytes |
| `evidence/cached_recovery_results.json` | 6,625 | Replaced absolute temporary path with a labeled relative placeholder. |
| `evidence/ci_history.json` | 86,171 | Unchanged source bytes |
| `evidence/compact_preview_rehearsal.json` | 1,669 | Unchanged source bytes |
| `evidence/guidance_static_validation.json` | 2,228 | Unchanged source bytes |
| `evidence/interface_before.json` | 505 | Unchanged source bytes |
| `evidence/local_results.json` | 9,796 | Replaced absolute temporary path with a labeled relative placeholder.; Replaced absolute temporary path with a labeled relative placeholder.; Replaced absolute temporary path with a labeled relative placeholder. |
| `evidence/network_results.json` | 3,205 | Replaced absolute temporary path with a labeled relative placeholder.; Replaced absolute temporary path with a labeled relative placeholder.; Replaced absolute temporary path with a labeled relative placeholder. |
| `evidence/new_actions_artifact_verification.json` | 381 | Unchanged source bytes |
| `evidence/new_actions_inventory.json` | 455 | Unchanged source bytes |
| `evidence/public_asset_verification_all14.json` | 6,479 | Unchanged source bytes |
| `evidence/public_asset_verification_b498.json` | 8,585 | Unchanged source bytes |
| `evidence/public_asset_verification_c6e69.json` | 1,526 | Unchanged source bytes |
| `evidence/sparse_checkout_functional_proof.json` | 748 | Replaced absolute temporary path with a labeled relative placeholder. |
| `evidence/sparse_checkout_trials.json` | 5,010 | 12 documented field substitutions/omissions; see manifest. |
| `evidence/ux_ci_measurement.json` | 14,373 | Unchanged source bytes |
| `evidence/ux_correction_ci_measurement.json` | 13,241 | Unchanged source bytes |
| `evidence/ux_map_cart_validation.json` | 2,379 | Unchanged source bytes |
| `evidence/ux_preservation_summary.json` | 475 | Counts-only derivative: omitted the three per-file path lists; preserved all original scalar results and recorded their list lengths and source digest. |
| `evidence/ux_preview_preparation.json` | 844 | Unchanged source bytes |
| `evidence/ux_release_rehearsal.json` | 430 | Unchanged source bytes |
| `evidence/verified_recovery_receipt.json` | 486 | Unchanged source bytes |
| `harnesses/benchmark_updates.py` | 22,420 | Unchanged source bytes |
| `harnesses/cached_recovery_bench.py` | 9,621 | Unchanged source bytes |
| `harnesses/sparse_checkout_bench.py` | 9,191 | Changed only WORK and SOURCE defaults from absolute temporary paths to script-relative paths; benchmark commands, limits, timing, validation and fixed commit remain unchanged. |
| `harnesses/verify_public_asset_hashes.py` | 4,909 | Unchanged source bytes |
| `recovery_metadata/artifacts.json` | 881 | Unchanged source bytes |
| `recovery_metadata/jobs.json` | 9,218 | Unchanged source bytes |
| `recovery_metadata/release.json` | 7,031 | Unchanged source bytes |
| `recovery_metadata/run.json` | 16,081 | Unchanged source bytes |
| `recovery_metadata/tag.json` | 554 | Unchanged source bytes |

## Redactions and limits

- Absolute temporary locations become labeled placeholders; raw-log paths are omitted.
- Three harnesses/helpers are unchanged. The sparse checkout harness has exactly two path-default substitutions; all measured code and guards remain intact.
- The five replay metadata files are byte-for-byte copies and match the hashes recorded in the recovery results.
- Public GitHub source and release URLs are retained. No signed URLs or credential values are bundled.
- Archives, expanded sites, raw logs and full path inventories are excluded. Large input fixtures must be obtained independently.
- The historical local benchmark pins an exact ZIP and source module; the pinned replay also has a recorded artifact expiry. See README.md before running.
- Source and packaged SHA256 digests, plus each field-level substitution, are listed in PACKAGE_MANIFEST.json.
