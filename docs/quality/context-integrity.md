# Context integrity: orphaned sheets and "blind-man" text

**Scope:** Street Design Studio technical guides, CA/federal MUTCD readers, agency publications, drawings and details, topic articles, CAD-linked figures and generated pages. The terms below name editorial failure modes, not formal design standards.

## What is failing

A page can have working links, a valid indexed sheet, an accessible picture and a correct heading hierarchy while still being useless to a designer. The reader is forced to reconstruct which diagram, text, exception, sheet and publication belong together. **The unit of QA is a complete, comprehensible technical section**, not a disconnected file or component.

### Orphaned sheets

A drawing or figure that is indexed but lacks enough context to be understood and used is still an orphan. Typical failures:

- Sheet 3 of 4 is shown alone, without the drawing number, original edition, sheet number, Sheet 1–4 navigation or the continuation notes.
- A sheet is under the wrong topic, is preceded by unrelated material, or sits in a wall of full-size scans with no explanation of what it illustrates.
- A formula/table/callout is separated from the drawing, leader, legend or companion sheet defining its variables.
- An individual sheet opens at full viewport instead of as a deep link *within its parent set*, with page number, chapters, previous/next and a complete-set export.
- Multiple versions or duplicate full-size sheets are presented without identifying the canonical authoritative copy.

**Repair:** Keep one canonical sheet home while preserving all relationships. Display the exact source agency, document title, edition, drawing number, source page, sheet X/Y, accompanying notes and treatment-specific reason for inclusion. Use a bounded, zoomable sheet-set viewer with thumbnails and ordered page navigation. An individual deep link is fine if it retains its parent publication and neighboring sheets.

### Orphaned "blind-man" text

This is the user's shorthand for extracted, edited or written guidance that expects the reader to **imagine the missing visual** or assemble an entire treatment from detached verbal scraps. The inverse also fails: a graphic exists with no meaningful interpretation.

Examples:

- "As shown in the figure below" with no close, correct figure.
- "Provide dimension A" without the plan, cross-section or table that defines A, or without the exception that changes A.
- OCR makes "4' MIN", "SEE NOTE 3" or a formula its own paragraph, detached from the arrow, leader and source sheet.
- The text enumerates offsets, colors or components yet never identifies the facility type, application, physical relationship or engineering purpose.
- A large figure has only "Diagram", "Figure 2" or generic alt text, without identifying the subject, source or practical interpretation.

**Repair:** Put the actual applicable source plan, section, elevation, chart or dimensioned figure **beside its explanation**. State what the engineer should notice, what dimensions/thresholds apply, what conditions qualify them, and where the source can be verified. Make the original available at full resolution. If an illustration is indispensable but unavailable, link the authoritative document and say so rather than inventing geometry. Do not treat decorative artwork as a substitute.

## Section acceptance test

Each drawing-dependent technical section should answer:

1. **What is it?** A named facility, figure and drawing number.
2. **Why is it here?** At least one grounded sentence explaining application and design significance.
3. **What am I looking at?** The correct nearby figure, informative caption and/or direct link.
4. **What controls the decision?** Source agency, edition, actual thresholds, dimensions and exceptions; differentiate binding from illustrative.
5. **What is the parent context?** Source publication and page, sheet X/Y, adjacent sheets, notes, tables and navigation.
6. **What do I use?** The original viewer/source link, correctly scoped download or CAD asset where available.

If an essential relationship is missing, mark the section **not ready for publication**, even if every URL resolves.

## Presentation rules

- Group related sheets and preserve their original order, titles, notes, revisions, continuations and citation paths.
- Keep short, relevant in-text figures near discussion; avoid oversized sheet walls and full-viewport PDF fragments.
- Offer a bounded multi-page viewer with sheet/figure jump controls, zoom, previous/next and whole-set access.
- Keep OCR notes, callouts and legends attached to the exact source sheet. OCR is not independent design authority.
- Use descriptive anchors/captions, not "above", "this", or "below" without identifying the referenced visual.
- A source sheet has one canonical full-size home; elsewhere use meaningful linked thumbnails or snippets rather than duplicating entire sets.
- Never associate a drawing with the wrong agency, edition or design treatment simply because its geometry is similar.
- Never fabricate a missing plan or criterion. Preserve original geometry and the MUTCD-only directional arrow policy in AGENTS.md.
- Test both wide and phone widths: visual and explanatory text must remain connected when stacked.

## Worked example: LADOT S-481.0

S-481.0 contains four sheets (MPP 531 source pages 108–111). Showing Sheet 2's curb visibility equations or Sheet 3's values in isolation can strand the reader without Sheet 1's crosswalk signing, the variable legend, and other conditions in the same set. Every entry route should identify the S-481.0 four-sheet drawing, the precise source page and edition, and allow rapid movement to the adjacent sheets. Explain the formula only with its correct drawing and limitations.

## Review and QA/QC workflow

1. View the **rendered section** and identify its intended design task and governing publication.
2. Trace figure → caption → prose → source notes → sheet number → parent set. Then trace prose → correct visual in reverse.
3. Record findings using: **sheet-orphan**, **text-orphan**, **unexplained-figure**, **wrong-association**, or **unverified-source**.
4. Restore grouping, correct visual placement and source connections first; add only grounded explanatory text.
5. Verify the parent publication, original drawing, sheet/figure anchors, notes, edition and ordered navigation.
6. Retest mobile and desktop. Read the section without looking at the visual: can you still identify which sheet and geometry the text refers to? View the figure alone: do you know its purpose and governing source?
7. Run existing link, heading and canonical-sheet tests. **Manual section-level contextual QA remains mandatory.** Do not mark context repaired solely because the tests pass.

**Issue record:** route and section, problem class, actual source and sheet, disconnected content, proposed reconnection, status, and visual/navigation/source proof.

## Existing checks versus this requirement

- pipeline/check_sheets.py confirms canonical homes, index inclusion and duplicates; this does **not** detect semantically orphaned content.
- pipeline/publication_layout.py governs source grouping and publication views.
- pipeline/article_layout.py reorders figures and text.
- pipeline/heading_order.py checks syntactic heading levels, not whether the paragraph and diagram belong together.
- AGENTS.md contains standing site-production rules.
