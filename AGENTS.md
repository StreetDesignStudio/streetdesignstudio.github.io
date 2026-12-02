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
