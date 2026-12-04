# Street Design Studio — standing illustration requirements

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
