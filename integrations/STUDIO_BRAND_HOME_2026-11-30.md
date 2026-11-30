# Street Design Studio brand and homepage integration

Prepared in the shared `recovery/followup` checkout. These changes do not alter map data, external map hosting, build orchestration, or the CAD block pipeline.

## Source artwork

The selected Wide-S logo is extracted from the supplied `Street-Design-Studio-Wide-S.pdf`, SHA-256:

`cc4e2417f7cc111ebc508298fe484b02547c041a9933ba1b28117ef7f2b64c09`

The working source was `/workspace/scratch/7020bb05aef7/Street-Design-Studio-Wide-S.pdf`.

The PDF contains vector paths and embedded Albert Sans. The delivered SVGs preserve its drawing paths, stroke widths, dash arrays and letter outlines. There is no visual approximation or retyped wordmark.

| Asset | Source and use |
| --- | --- |
| `src/assets/logo.svg`, `public/brand/symbol.svg` | Original primary symbol at PDF rectangle `(230,181,484,435)`, normalized to a 100-unit view box. |
| `public/brand/symbol-small.svg`, `public/favicon.svg` | Original small-size variant from PDF rectangle `(40,710,52,722)`, with its thicker 4.8-unit centerline and original dash pattern. |
| `public/brand/wordmark.svg` | Original horizontal lockup; view box `724 145 340 74`; original glyph outlines and positions. |
| `public/brand/wordmark-reversed.svg` | Original reversed horizontal lockup; view box `724 328 340 74`. |
| `public/favicon.ico` | Small-size original rendered at 16, 32, 48 and 64 pixels. |
| `public/apple-touch-icon.png`, `public/icon-192.png`, `public/icon-512.png` | Primary original rendered at 180, 192 and 512 pixels. |

Fitz provided the source SVG paths and PDF rasterization. Normal and reversed wordmarks were rendered and visually compared with the supplied page. The site continues to load the existing Albert Sans font packages.

## Implementation

`pipeline/workbench.py` continues to own the generated homepage. Its earlier transit and API generation remains unchanged. The new `home_page()` assembles:

- A single clear title and search field, with suggested example searches.
- Standards, Map and CAD Store entry cards, followed by frequently used reference and tool links.
- The existing static county diagram and municipality form, alongside direct agency-library links.
- An expandable full agency directory, eight topic links, three illustrated CAD categories and source/help links.
- The existing recently viewed references hook.

`src/components/Header.astro` uses the supplied wordmark, with the supplied reverse version in dark mode. Primary destinations are Standards, Map, CAD Store and Tools. Browse exposes the full reference/manual/place navigation. Agency and reading preferences retain their existing controls. At narrow document widths the brand uses the exact small symbol to preserve room for the sidebar button; an active agency remains named in the header.

`src/styles/studio.css` is a separate final override sheet, imported by the integration owner after `density.css`. It uses the existing F&P slate, emerald, jade, pale green, cream and blue tokens. Layouts adapt across mobile, tablet and desktop widths; motion follows the reduced-motion preference. The homepage retains a static geographic diagram and does not initialize the map application.

## Preserved contracts

- Brand anchor: `.site-title`, `.title-wrapper a` and home URL.
- Navigation: `.sss-topnav`, `.nav-primary`, `.nav-small`, `.nav-menu`, `.nav-dropdown`, `.sss-search-link`, `.settings-menu` and `name="site-header-menu"`.
- Agency/preferences: `#agency-mode`, `[data-workspace-name]`, every existing `[data-pref]`, `[data-open-checks]`, and the agency-catalog script.
- Search: `.quick-lookup`, `data-mode="unified"`, `.ql-box`, `.ql-clear`, `.ql-res`, `[data-open-search]`, `.ql-samples` and `[data-q]`.
- The main search field now also has a native GET form targeting `/search/` with query parameter `q`.
- Geography: `home_map_card()`, the `city` select and the GET request to `/map/`; county/city URLs remain owned by the existing geography pipeline.
- Agency injection: `<!--home-agencies-->` remains in the generated homepage.
- Document behavior: `.home-columns` remains as the homepage sentinel used by shared page scripts, though its grid styling is overridden locally.
- Recent browsing: `#recent-standards` and `.recent-entries` remain intact.

## Focused validation

- Python source parses; pure homepage functions render successfully.
- Generated homepage has unique IDs, one quick-search instance, three workspace cards, and the agency-injection marker.
- All eight topic slugs match `data/topics.json`.
- All three referenced CAD preview images exist.
- `tools/#calculators`, `cad/#setup`, and `cad/#make` targets exist in their source pages.
- Header passes the Astro compiler with no diagnostics and renders through the Astro container in an isolated fixture.
- `studio.css` parses with PostCSS; tracked design edits pass `git diff --check`.
- Normal and reversed wordmarks render correctly from the extracted SVG artwork.

The local `/usr/bin/chromium` is a wrapper whose target binary is absent, so no browser layout result is claimed from the local fixture. The fixture at `/tmp/sds-preview.html` was prepared using the real Starlight and site styles, the rendered Header, and generated homepage markup; only its geographic diagram was a placeholder because the generated geographic JSON was not yet available. Full build, link checks, navigation tests, landing-height checks and desktop/mobile screenshots remain the integration owner's gate. No full build, commit or push was run by the design agent.

## Integration review points

Run `pipeline/test_site_navigation.py` for the required 320, 390, 768, 1440 and 1920-pixel header cases, including active agency mode and sidebar pages. On mobile the expected keyboard order is home brand, Browse, Search, Settings. Check homepage height at 390 pixels with `pipeline/check_landings.py`, and visually inspect the generated county diagram, quick-search results and dark mode in the integrated build.

The Standards journey currently enters the existing `/guides/` collection. Topic and agency routes are available directly on the same screen. A separate future standards hub can replace that destination without changing the homepage structure.
