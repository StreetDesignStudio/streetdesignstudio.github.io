# Native sign drawing review

SDS drawing release and engineering acceptance are separate. The owner has cleared release. Report issues beside downloads and keep DWGs available unless the owner asks for quarantine.
The 14 SDS object marker designs have no lettering. The DWG writer and two
decoders cannot approve a sign or establish redistribution rights.

1. On the review machine with the repository's Python CAD test dependencies,
   Chromium for Playwright and .NET SDK 8 or newer, use
   `python pipeline/marker_handoff.py --site-root public --output ../marker-review`
   from the repository root with an unoccupied private destination. The site root
   must contain the BlockLab page and CAD codec. Expect inspection.json and one
   AC1018 file for each of 14 distinct geometry fingerprints, plus two
   geometry-only comparison sheets. Stop if the
   register is missing or the checks disagree. Only the handoff contains
   issuer names, designations and sheet references. A quarter turn requires
   review against the second original before accepting an alias.
2. Check the file digest against inspection.json. Open each unmodified trial drawing
   in a separate native host. On Windows AutoCAD 2021 or newer with Unicode
   AutoLISP enabled, load the reviewed SDSFACEAUDIT.lsp with APPLOAD and run
   `SDSFACEAUDIT` in model space. Expect a new .dwg.sds.tsv beside the file.
   A read-only scan needs no undo. Repeating it must preserve the first file.
   Quarantine errors, unsupported graphics, unresolved styles and hidden objects.
   Inspect symbol tables, external dependencies, draw order, fill, metrics and
   actual font resolution separately. A style filename alone proves none of these.
3. Use SAVEAS to a fresh private name in the original file format. Close,
   reopen and repeat `SDSFACEAUDIT`. Compare the two captures with the
   independent inspection report. In a disposable inch drawing use INSERT
   on the original at 0,0,0 with scale 1 and angle 0. Measure the result, save
   the test host separately, reopen and plot at measured scale. The host is
   evidence only. No INSERT belongs in a deliverable.
4. Overlay the plot on the original, document registration and differences in
   drawing units and check every stated dimension. Never scale the illustration
   to override dimensioned corner radii. Provide the native PDF, a separate
   overlay, the saved drawing and both inventories with SHA-256 bindings. The
   native log must identify the actual host and version, insertion transform,
   missing fonts, hashes and per-face width, height and overlay measurements
   with tolerances and their issuer basis. The report fields and negative
   controls are in native_sign.cjs and test_phase123.cjs. Keep all restricted
   evidence private until explicitly cleared for repository distribution.
5. Run `node pipeline/test_phase123.cjs` for parser regression tests. Run
   `node pipeline/phase123.cjs` to check the actual acceptance register. An
   open result means more evidence is needed. Record findings per file,
   report discrepancies and repeat after any byte change.

## Geometry-only comparison sheets

Inspect both sheets separately from all 14 single drawings. The Texas sheet
contains eight designs from SHSD 10-1, 10-2 and 10-5. Compare the six
diamonds and two vertical panels with the same eight single-file hashes
on the federal sheet. Check the horizontal 12 × 6 alternatives separately
using the recorded quarter turns. The federal sheet also contains six
striped designs. Never use those for Texas. Both Texas stripe widths
differ and the off-roadway corner requires issuer clarification.

The comparison records describe nominal dimensions and color categories.
Verify reflector size, layout, clearances, corner geometry, material and
visibility against each original. Reject a shared design on any difference. No collection is complete. On the sheets every contour
is present once per face, translated in inch units without INSERTs or text.
inspection.json records the placement center, first graphic (zero based), graphic
count, geometry digest and the single-file hash. Keep this map outside the DWG.

Confirm two structural spaces, no other definitions and an empty paper space.
Expect 94 graphics on tx-markers and 178 on fhwa-markers. Check every panel
against its individual plot after subtracting its listed placement. Inspect
the full sheet for overlap, clipping, draw order, true colors, output scale
and any extra content. Record native evidence for each sheet as a separate
drawing. Record native approval independently of download availability.

## Inventory contract

UTF-8, tab-separated records, one line each. Other native hosts may supply
equivalent captures with their actual version and the same field order.

- SDS1, DWG basename, host version, INSUNITS, zero base flag, space count
- S, kind (model, paper, definition), block record name, graphic count, xref flag
- G, handle, DXF type, layer, boundary count or validation flag, visible flag,
  lineweight, ACI, true color or dash, style font file or dash, MTEXT or dash
- END, total graphics

A negative validation flag, malformed line, invalid field marker or ERROR row
blocks acceptance. Inventory uses block records instead of a selection set
to cover frozen, hidden, anonymous, nested and unused content. Table records,
polyline vertex records and sequence terminators are structural. Every block
definition is inspected even if a prohibited INSERT refers to it. No sheet
master is released by this workflow.
