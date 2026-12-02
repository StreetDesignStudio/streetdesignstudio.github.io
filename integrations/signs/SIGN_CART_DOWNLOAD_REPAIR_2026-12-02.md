# Sign cart download repair — December 2, 2026

## Failure reproduced

The published cart still used the original root download directory even though
the site publishes individual sign drawings under `/streetdesign-media-2/`.
The worker constructed `../downloads/sign-blocks/`, which the media publisher's
root-relative URL replacement did not recognize. The bridge also omitted an
explicit `downloadUrl` when passing catalog records to the worker.

For R1-1, R2-1(25), and W20(CA), the original root URLs returned HTTP 404. Their
published media URLs returned native `AC1015` drawings with the catalog's exact
byte counts and SHA-256 hashes. The live cart scripts matched the repository at
`0ef7ed55bf67ca382a06108b3f8e44495bb5b04b`; the previously described repair was
absent from that deployed source.

## Changes

- Preserve explicit catalog download URLs. For older catalog records, try the
  root-relative drawing directory and then the configured, same-origin
  `streetdesign-media-2` directory when the first location returns HTTP 404.
  Validate drawing path, origin, byte count, native signature, and SHA-256.
  Do not fall back after integrity, authentication, or service failures.
- Generate native DWG inside the existing cart worker, avoiding a nested
  converter worker. A direct **Download legend DWG** action uses the verified
  drawing geometry without requiring individual-file downloads.
- Preserve the ZIP action, including the native legend, editable DXF, and each
  selected original drawing. Preserve the legacy bridge kind `dwg` as ZIP for
  previously cached callers; the direct native action uses `native-dwg`.
- Keep a visible **Save** link after generation so the result remains available
  if the browser does not start the automatic download. Clear the prepared file
  when the selection or layout changes. Honor the existing `data-no-confirm`
  marker on that result link after the initial download confirmation.
- Upgrade the existing published cart markup at runtime. Retain the default
  LADOT two-column, fourteen-row layout, exact sign-code block names, editable
  MTEXT labels, and separate imported-sheet legends.
- Add bounded worker/request timeouts, worker-message error handling, and a
  versioned worker URL. Add regression coverage to the targeted release workflow.

## Verification

The worker regression test exercises root and media-directory downloads,
explicit catalog URLs, content mismatch and service errors, cross-origin URL
rejection, missing-sheet selections, native DWG, PDF, ZIP, and legacy ZIP callers.
The test executes the shipped worker and bridge rather than reimplementing them.

The repaired source was also exercised with the published R1-1, R2-1(25), and
W20(CA) catalog records, geometry, and individual drawings. That sample produced
a 58,487-byte native DWG, a 101,235-byte ZIP, and a 38,441-byte PDF. Independent
CAD readers verified the native drawing, exact named blocks and labels, table
layout, geometry, and original drawing hashes without repairs. These are
independent format-reader checks, not a desktop AutoCAD session.

The managed browser preview uses the exact successfully deployed Pages artifact
with only the repaired JS/CSS assets overlaid. Its original root drawing URLs
remain absent; verified drawing fixtures exist only at the media-directory URLs,
so the cart exercises the same relocation failure and fallback as production.

An actual browser cart session on that preview passed: the old published HTML
received the native DWG action, the native drawing download completed, and the
persistent Save link downloaded the same prepared drawing with one additional
click. The ZIP download also completed while root drawing URLs returned 404 and
only the media-directory originals existed. The offline worker regression and
all 45 focused-publisher tests passed before sealing this release.

The actual browser downloads were independently opened and checked: the R1-1
native legend was 12,372 bytes, and the 24,031-byte ZIP contained that identical
native legend, its editable DXF, and the original 11,232-byte R1-1 drawing with
the catalog's expected hash. Both CAD readers reported zero errors or repairs;
the two-column, fourteen-row table, exact named blocks, and editable ROMANS
MTEXT remained intact.

## Publication

This focused release uses the last successfully deployed commit
`0ef7ed55bf67ca382a06108b3f8e44495bb5b04b` as its baseline. It copies only the five
changed public JS/CSS files. No generated HTML, source drawing, map export asset,
or search index needs regeneration. The source manifest covers the complete
delta, including workflow, regression test, and this repair record.
