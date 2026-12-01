# Street Design Studio illustration collection

The collection contains **500 full-size illustrations** and **500 thumbnails**.
Thumbnails are derivatives and are not counted as additional illustrations.

| Set | Full-size images | Manifest | Generator |
| --- | ---: | --- | --- |
| Sections | 180 | `sections.json` | `pipeline/illustrations_sections.py` |
| Plans | 180 | `plans.json` | `pipeline/illustrations_plans.py` |
| Details | 138 | `details.json` | `pipeline/illustrations_details.py` |
| Illustrated banners | 2 | `banners.json` | Preserved finished artwork |

The section set includes 178 generated sections and two authored flagship
graphics. Their original PNGs and editable SVGs are retained as source inputs.
The three Python generators build or copy 498 images. The two image-generated
banners remain finished assets and are preserved by the rendered bundles.

## Repository transport and published URLs

The repository stores the binary collection in deterministic ZIP archives under
`data/illustrations/bundles/`. Every archive is **at most 2,000,000 bytes**. This
keeps each upload practical for the GitHub connector while preserving every
image as an ordinary published URL.

There are two independent groups:

- **Rendered:** only files under `public/illustrations/`. This group contains
  exactly 500 full WebPs and 500 WebP thumbnails.
- **Source:** only the selected dependencies under
  `data/illustrations/source-assets/` and the authored flagship files under
  `data/illustrations/section-flagships/`.

`bundles/manifest.json` records each archive's SHA-256, size and kind, followed
by every member's exact repository-relative path, SHA-256 and size.
`bundles/source-allowlist.json` records the bounded source selection and its
current hashes. Temporary contact sheets and QA screenshots are not packaged.

Archives use stored entries with fixed timestamps, file modes, ordering and
metadata. The images are already compressed. Avoiding an additional compression
layer makes archive bytes reproducible without depending on a compressor
version. Filenames include a hash prefix. Packing does not delete local source
assets or old content-addressed archives.

Hydrated asset directories are working copies. Track the generators, family
manifests, recipes, bundle metadata and referenced ZIP archives. Restore the
working copies during a clean build.

## Normal site build

Hydrate the rendered collection **before** loading its manifests or copying
public files into the site output:

```python
from pipeline.illustration_bundles import restore

restore(kind="rendered")
```

If `pipeline` is already on the Python import path, use
`from illustration_bundles import restore` instead. The default repository root
is resolved from the utility's location, so the caller's working directory does
not determine the destination. An isolated checkout can pass `repo_root=...`.

Equivalent command:

```bash
python3 pipeline/illustration_bundles.py restore rendered
```

A normal site build uses the finished image files. It does not need to run the
illustration generators or restore the source group. Published images keep their
individual `/illustrations/.../*.webp` URLs; browsers do not download ZIP files.

## Restore behavior

Restoration verifies the archive hash, exact member list, member hashes and
permitted paths before installing files. It rejects traversal paths, symlinks,
unexpected archive members, encrypted entries and special files.

Only missing files are installed. An identical existing file is left untouched.
A differing local file stops the operation before installation begins, with its
path identified. Review and commit the edit, or move that file aside before
retrying. The utility never silently replaces it. Atomic hard-link publication
also prevents a file created concurrently from being overwritten.

The utility requires only the Python standard library and a local filesystem
that supports hard links. It makes no network calls.

To verify committed archives without hydrating their contents:

```bash
python3 pipeline/illustration_bundles.py verify rendered
python3 pipeline/illustration_bundles.py verify source
```

## Regenerate or revise the artwork

Restore both groups first, preserving the two finished banners:

```bash
python3 pipeline/illustration_bundles.py restore rendered
python3 pipeline/illustration_bundles.py restore source
python3 pipeline/illustrations_sections.py
python3 pipeline/illustrations_plans.py
python3 pipeline/illustrations_details.py
```

The illustration generators use Pillow and the bundled Albert Sans files.
Review the generated contact sheets in `artifacts/illustrations/` and the
full-size drawings before replacing the committed transport archives. The two
flagship SVGs keep editable labels and geometry with embedded artwork/fonts;
their PNG inputs can be re-exported with a compatible SVG renderer when edited.

After review, repack the approved bytes:

```bash
python3 pipeline/illustration_bundles.py pack source
python3 pipeline/illustration_bundles.py pack rendered
```

Source packing reuses the committed allowlist by default. When the generators
gain a new source dependency, trace the actual file reads, review the resulting
bounded list, and provide it explicitly:

```bash
python3 pipeline/illustration_bundles.py pack source --allowlist artifacts/illustrations/source-usage.json
```

The allowlist accepts a `files` array of repository-relative paths. Source
packing adds the supplied font/license files, pruned catalog and both flagship
PNG/SVG pairs. It never defaults to publishing the entire supplied asset
library. Keep the catalog limited to the selected image views and preserve the
associated height/size metadata when adding a source.

Commit the updated family manifests, recipes, generators, bundle manifest,
source allowlist and referenced ZIPs together. After the normal site build, run:

```bash
python3 pipeline/check_illustrations.py dist
```

That gate checks the 500-image count, dimensions, image uniqueness, thumbnails
and website integration.

## Source selection and attribution

The packaged drawing sources contain **118 image views** represented by a
pruned catalog of **97 records**: 64 supplied **F&P Custom** entries and 33
supplied **Multi-view (FP style, model-generated)** entries. Only the views
actually used by the generators are retained in the catalog. Unused local PNGs
are not deleted and are not included in the source archives.

The artwork uses the supplied F&P street assets and supplied multiview
supplements. This repository does not assign those assets a new public license.
Albert Sans retains its supplied **SIL Open Font License 1.1** file at
`source-assets/fonts/OFL.txt`. No blanket Streetmix or CC-BY-SA attribution is
applied to this selected source set.

## Meaning of the illustrations

These are authored **illustrative concepts**, not issued agency standard sheets.
Widths describe the allocations actually drawn. They are not a universal table
of minima or an assertion of project compliance. The metadata's official source
URLs provide the design references and context for each subject.

Geometric comparisons keep their stated roadway allocation consistent. The
lane-diet family holds a 58-foot roadway, and the parking-reallocation family
holds a 56-foot roadway. Site-specific gutters, clearances, operating conditions,
access needs and agency requirements must be resolved in an actual design.
