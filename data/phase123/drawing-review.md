# Sign drawing review records

Use the same design identity across issuer codes that share artwork. Store each code, size, source page, revision, right to redistribute and local applicability in the jurisdiction record. Keep identifiers and review data outside DWG artwork.

## Lettering and contours

In the normalized design, pair each editable MTEXT object's exact visible string in `text` with its issuer series at the same position in `fontSeries`. Keep intentional spaces, case, punctuation, line breaks and repeated strings. Use two empty arrays for a symbol-only design. A glyph outline or text in another face cannot satisfy the requirement. Preserve the separate layout, spacing, border and symbol evidence for the visual comparison.

In the independent native report, include the original drawing digest, a complete space inventory and totals for graphics, MTEXT (`mtextCount`) and block definitions (`definitionCount`, excluding layout spaces). Inventory every graphic once, including entities on hidden or frozen layers. Use its hexadecimal native `handle` and the normalized `faceId` in this external report. Structural database records do not count as graphics. A reference or INSERT in delivered geometry still fails inspection.

For each MTEXT, supply `literal`, `series`, `issuerSeries`, `font`, `issuerFont`, `fontSource`, `fontSha256` and verification flags. Compute the digest from the resolved native font file. Record inline substitutions explicitly in `inlineSubstitution`. Hold mixed runs or ambiguous resolutions until verified. Never upload restricted font binaries. Each face needs its closed contour geometry. Master reports must account separately for every included face without duplicate definitions.

## Color and plot evidence

Use a `colors` object in each normalized design. Map each visual role to a six-digit uppercase RGB value with a leading #. Keep the same role names across issuers for the same artwork. Identify each role by what it does in the drawing. Keep issuer and sign identifiers outside these names. Include the resolved palette or color standard in the supporting evidence. A nominal RGB value alone cannot certify a material or retroreflectivity.

Copy the six-byte DWG signature to `dwgVersion` in the inspection. For each graphic, report its `colorRole`, `colorSource`, `resolvedRgb` and `plottedColorVerified` from the original and native overlay. For `colorMode` equal to `trueColor`, record the exact integer `trueColor`, including zero for black. For `indexed`, record `aci` and `paletteVerified`. Automatic foreground can switch between white and black. ACI 7 without an explicit override cannot establish either color. Resolve ambiguous colors before submitting any file. Repeat this inspection for each definition and layout in each master.

## Review limits

The gate compares submitted evidence. It cannot establish that an inspector actually visited all spaces, resolved the right font or measured the plotted output. Retain independent native insert, save, reopen, plot, overlay, issuer measurements, authorizations and reviewer evidence. Run `node pipeline/phase123.cjs` to evaluate completion. The incremental CI mode reports remaining work while allowing partial corrections.
