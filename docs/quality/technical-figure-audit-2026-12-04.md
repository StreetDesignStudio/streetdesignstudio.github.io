# SDS technical-figure and context audit — 4 December 2026

**Scope:** Read-only live walkthrough of nine representative pages (desktop 1440–1920 px; a mobile-width check was requested but specific mobile figure readings are not yet independently certified), plus source inspection of the Astro styles, illustration pipeline, lane-width renderer and active illustration recipe metadata. This is a **focused audit**, not a claim that every page or figure has been visually inspected.

**Working standard:** Engineering figures should look and operate like credible MUTCD/CA MUTCD and standard-plan drawings: accurate geometry, disciplined linework, meaningful notes/dimensions and real readability at rendered size. SDS-produced explanatory figures must still be identified as SDS-authored, not falsely represented as agency-issued.

## Priority findings

| Priority | Location / concrete example | Observed or verified failure | Repair / status |
|---|---|---|---|
| P0 | `/ca-mutcd/3b/`, Figures 3B-1, 3B-2 and related multi-figure clusters | Live page shows engineering figure sheets in columns too narrow to read callouts; source uses `.mfig-inline.multi` with 260px minimum tracks | **Source patch committed:** large, responsive figure tracks; wide technical-reader layout. Browser/build recheck outstanding |
| P0 | `/bulletins/lane-widths/`, through-lane rows | Source hard-caps row diagram to 10rem × 6rem; source file supplies a 480px thumb despite high-resolution source illustration. Labels unreadable in live desktop view | **Source patch committed:** source-resolution inline assets, 19rem table figures, independently scrollable comparison table. New rendered-size test added; pending |
| P0 | SDS-generated illustrations used beside guidance | Shared plan renderer had a rounded cream artboard, oversized green note pills, `READ THE PLAN` branding, and `CONCEPT EXAMPLE` footer: visual tone of a promotional illustration rather than a standard-plan plate | **Source patch committed:** square white plate, neutral numbered annotation outlines, sober technical notes/title block and explicit SDS/non-issued provenance. Rerender and screenshot compare still required |
| P1 | `/bulletins/lane-widths/`, `/ca-mutcd/3b/`, guides and drawing pages | Live walkthrough found significant unused space on wide monitors; separate source cap `max-width:54rem` kept inline comparisons at roughly 864px regardless of available screen | **Source patch committed:** up to 108rem reader on graphics-heavy desktop pages, while preserving shorter prose line lengths and opt-in narrow preference |
| P1 | `/details/ladot/mpp-531-s-481-0/` | Four-sheet S-481.0 drawing; fit-page default makes fine text unreadable. Live review suggested a possible thumbnail count mismatch, but the source page **does** contain all four numbered sheets. Do not mark missing until viewer interaction proves it | **Open:** verify all 4 sheets, correct per-sheet labels, real fit/zoom behavior and width usage; distinguish source completeness from viewer UI |
| P1 | `/ca-mutcd/3b/`, Figure 3B-21(CA) | Nine-sheet arrow figure is cumbersome to compare via tiny thumbnail navigation | **Open:** test quick multi-sheet overview/grid + single-sheet zoom, preserve exact official source contours, numbers and sheet order |
| P1 | `/guides/nacto-urban-bikeway/`, protected-corner figure and project photos | Live inline images are small. Project photos provide context but are not dimensioned engineering evidence; do not invent dimensions/measurements on them | **Open:** size engineering figures larger and make photo role explicit; retain actual publisher credit |
| P1 | `/topics/crosswalks/` | Entry is predominantly linked reference text. It may be correctly organized, but designer must navigate away to view the common crosswalk arrangement and linked notes | **Context review required:** pair explanatory section with the *correct* issued figure or a properly qualified SDS diagram; do not blindly append a decorative illustration |
| P1 | `/ladot/mpp-531/` and other publication readers | Original sheet sets use vertically constrained fit displays with small filmstrip thumbnails. They technically work but are not legible as engineering sources at default view | **Open:** preserve windowed reader but use full available width and visible page/flipper controls, while retaining the reader scale setting |
| P1 | `/illustrations/` and source-specific drawings | Gallery/reader still competes with article width caps and low-density previews | **Source patch committed** for figure containers; evaluate source images in place rather than enlarged-only |

## Metadata/geometry exceptions for direct visual backcheck

A focused scan of `data/illustrations/guidance-streets.json` identified **five** source-linked figure recipes where the title/description/source references bicycle-specific geometry while their `recipe.geometry` street object records `bike_ft: 0`. Some are intentional specialized variants drawn outside the generic geometry field; these are **review candidates, not confirmed wrong drawings**:

1. `guidance-street-angled-parking-bike-space` — source mentions a 6-foot bike-lane preference but generic recipe records `bike_ft: 0`.
2. `guidance-street-contraflow-driveway` — contra-flow bicycle movement, `bike_ft: 0`.
3. `guidance-street-contraflow-separation` — contra-flow bicycle lane, `bike_ft: 0`.
4. `guidance-street-left-bike-turn-pocket` — bicycle left-turn approach, `bike_ft: 0`.
5. `guidance-street-shared-bus-bike-overtake` — shared bus/bicycle operation, `bike_ft: 0`.

Also, 116/175 street guidance recipes have `geometry: []`. **Not a failure by itself**: much of this set uses custom variant rendering rather than the generic `recipe.geometry` field. Inspect output against source clause and dimensions before editing any recipe.

## Orphaned sheet / “blind-man” text check

The existing `pipeline/check_sheets.py` confirms canonical homes and indexed drawing pages; it does not establish proximity or meaning. Follow `docs/quality/context-integrity.md` to check both directions:

- Each text reference must land on the correct adjacent plan, elevation, section, dimension table or official source figure.
- Each illustration must identify its engineering purpose, parent source, edition and exceptions.
- Each sheet X/Y must retain the complete sheet set, its notes/continuations and the correct page in its parent publication.
- Passing links and manifest placement is *not* passing the six-point section-level acceptance test.

## Source-level fixes and proof requirements

The 4 December fixes preserve MUTCD source arrow contours and prior reviewed source identities. They do not claim to have recreated any entire agency drawing.

- Figure CSS expands technical figures on wide screens and stops clamping them to a 608px tall picture.
- Generated studio illustrations advertise accurate desktop image `sizes` to retrieve native-resolution assets when needed.
- Lane-width previews load the full source image rather than the 480px thumbnail, with an independently scrollable table to avoid phone-level page overflow.
- Shared source renderers use neutral technical presentation rather than rounded green explanatory cards.
- `pipeline/test_site_navigation.py` adds rendered-size checks at 390/1440/1920, including high-resolution lane thumbnails and no page overflow.

**Release gate:** confirm successful build and inspection of generated image pixels/labels, 1920/1440/390 captures, minimum usable drawn sizes, official-figure provenance, viewer sheet counts, and unchanged source geometry. A new code commit alone does not constitute a passed visual audit.

## Coordination with other SDS work

Prior SDS work includes exact-source arrow repairs (57 figures) and a dimensioned illustration curation pass. Do not mass-regenerate unrelated images, restore retired axonometric artwork or replace previously source-verified MUTCD arrow contours. Continue from the repository's current head, review the source manifest and outstanding agent/PR changes, and avoid duplicate visual variants or competing styles.

## Remaining acceptance checks

- [ ] Full rebuild and automatic source tests pass.
- [ ] Re-rendered figure contact sheet reviewed at **actual inline sizes**, not only 1600/1800px originals.
- [ ] CA MUTCD 3B side-by-side source figures readable on 1440px+ desktop.
- [ ] Lane-width row dimension labels readable without opening a modal at 1440/1920px.
- [ ] Mobile figures can be opened in one action and do not create whole-page overflow.
- [ ] Four-sheet S-481.0 viewer count, navigation and full-width default confirmed.
- [ ] Nine-sheet 3B-21(CA) comparison usable without cycling blindly.
- [ ] Five bicycle-geometry suspects visually reconciled and source-cited.
- [ ] Representative manual, NACTO, topic and source-specific diagrams satisfy the six-point context test.
- [ ] All remaining incomplete items stay marked as open, never silently presented as passed.
