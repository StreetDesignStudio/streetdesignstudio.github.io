# Street Design Studio illustration collection

The release contains **1,000 full-size illustrations** and **1,000 thumbnails**.
Thumbnails are derivatives and do not count as additional figures. The original
500 figures have been repaired, and 500 source-specific explanations have been
added beside unillustrated guidance passages.

| Set | Full-size images | Manifest | Generator |
| --- | ---: | --- | --- |
| Sections | 180 | `sections.json` | `pipeline/illustrations_sections.py` |
| Plans | 180 | `plans.json` | `pipeline/illustrations_plans.py` |
| Details | 138 | `details.json` | `pipeline/illustrations_details.py` |
| Illustrated banners | 2 | `banners.json` | Preserved finished artwork |
| Signals, signs, school and rail guidance | 200 | `guidance-signals.json` | `pipeline/illustrations_guidance_signals.py` |
| Markings and temporary traffic control | 125 | `guidance-operations.json` | `pipeline/illustrations_guidance_operations.py` |
| Complete Streets guidance | 175 | `guidance-streets.json` | `pipeline/illustrations_guidance_streets.py` |

The generated `guidance.json` combines the three committed sets. Each added figure identifies the
source page, section anchor, placement passage and official source URL.
Passages already explained by publisher figures are not redrawn. Placement
checks reject indexed artwork and numbered figure references; review of the
original guide also identifies diagrams absent from the site's image index.
Generic keyword matches never place a figure in an agency document.

## Placement and interaction

Treatment comparisons belong inside the relevant topic explanation. Governing
references precede those discussions. Source-specific diagrams follow their
identified passages, outside the publisher's Standard, Guidance and Support
containers. A comparison selector exposes related cases in place; every case
remains available without JavaScript. Bookmarks reveal the selected case and
its containing disclosure before opening the viewer.

There is no standalone illustration gallery and no appended “Concept
illustrations” panel. Legacy illustration links resolve to the figure's
current article context. Image URLs include a digest of the rendered bytes so
revised artwork replaces browser-cached versions at stable filenames.

## Reproducible build

A normal site build calls `pipeline/illustrations_build.py` through the
reference preparation pipeline. It restores the selected source assets and the
two finished banners, then renders the revised drawings from committed Python
sources. Pillow and the bundled Albert Sans fonts are sufficient. No external
rendering service or image-generation call is required during deployment.

```bash
python3 pipeline/illustrations_build.py
npm run build
python3 pipeline/check_illustrations.py dist
```

A local build receipt caches only outputs whose SHA-256 hashes still match the
current source fingerprint. The drawing manifests and public files are checked
together. The deployment gate requires at least 1,000 unique full-size images,
at least 500 exact source placements, complete inline integration, correct
source anchors, valid thumbnails and content-versioned image URLs. It rejects
unplaced figures and obsolete gallery panels.

## Source assets and archived artwork

The deterministic ZIP archives in `data/illustrations/bundles/` retain the
original source selection and the original 500-image delivery. The rendered
archives are a historical bootstrap, not the current release's final pixels.
Only the two approved banners are copied from them during a normal build.
Sections, plans, details and the additional guidance drawings are regenerated.

`bundles/manifest.json` records archive and member hashes. Every archive is at
most 2,000,000 bytes. `bundles/source-allowlist.json` bounds the source selection;
restoration verifies hashes, member lists and safe paths before installing any
file. It does not silently replace edited source assets.

```bash
python3 pipeline/illustration_bundles.py verify source
python3 pipeline/illustration_bundles.py verify rendered
python3 pipeline/illustration_bundles.py restore source
```

The source collection contains 118 image views represented by 97 catalog
records: 64 supplied F&P Custom entries and 33 supplied Multi-view (FP style,
model-generated) entries. It also includes two authored flagship PNG/SVG pairs.
The supplied assets receive no new public license. Albert Sans retains its SIL
Open Font License 1.1 at `source-assets/fonts/OFL.txt`. Original guidance
schematics do not claim to be agency-issued figures.

Contact sheets and full-size QA samples are generated in
`artifacts/illustrations/`. Review substantive geometry, label placement,
reading direction and source qualifications before releasing a change. Commit
the generators, manifests and recipes together. Additional binary source
dependencies require an explicitly reviewed allowlist and updated source
archives; the entire asset library is never published by default.

## Meaning of the drawings

These are illustrative explanations, not issued standard sheets. Their source
links preserve the governing wording, conditions and exceptions. Dimensions
shown in concept comparisons describe the allocation drawn, not universal
minima or a claim of project compliance. The lane-diet family holds a 58-foot
roadway and the parking-reallocation family holds a 56-foot roadway.

The revised families check that labeled features are visible, notes identify
the drawn geometry, lane directions are consistent, and pavement legends face
approaching traffic. Trees and other furniture occupy actual space. Differences
between cases represent access, allocation, operation or design decisions.
