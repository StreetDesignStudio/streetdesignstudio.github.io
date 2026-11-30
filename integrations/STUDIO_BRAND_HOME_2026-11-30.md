# Street Design Studio brand and homepage integration

Prepared in the shared `recovery/followup` checkout. These changes do not alter map data, external map hosting, build orchestration, or the CAD block pipeline.

## Source artwork

The selected Wide-S logo is extracted from the latest supplied `Street-Design-Studio-Wide-S(2).pdf`, SHA-256:

`75050f2168e088cd417959aa9ae9e7d442edc976e2c320397e56935a88ddedc1`

The exact 43,447-byte source is preserved at `integrations/brand/Street-Design-Studio-Wide-S.pdf`. Run `python3 integrations/brand/extract.py` to reproduce the six SVG assets and four icon files. The source supersedes the earlier 18,486-byte PDF (`cc4e2417f7cc111ebc508298fe484b02547c041a9933ba1b28117ef7f2b64c09`).

The PDF contains vector paths and embedded Albert Sans. The delivered SVGs preserve its drawing paths, stroke widths, dash arrays and letter outlines. There is no visual approximation or retyped wordmark.

| Asset | Source and use |
| --- | --- |
| `src/assets/logo.svg`, `public/brand/symbol.svg` | Original primary symbol at PDF rectangle `(230,181,484,435)`, normalized to a 100-unit view box. |
| `public/brand/symbol-small.svg`, `public/favicon.svg` | Original small-size variant from PDF rectangle `(40,710,52,722)`, with its thicker 4.8-unit centerline and original dash pattern. |
| `public/brand/wordmark.svg` | Original horizontal lockup; view box `724 145 340 74`; original glyph outlines and positions. |
| `public/brand/wordmark-reversed.svg` | Original reversed horizontal lockup; view box `724 328 340 74`. |
| `public/favicon.ico` | Small-size original rendered at 16, 32, 48 and 64 pixels. |
| `public/apple-touch-icon.png`, `public/icon-192.png`, `public/icon-512.png` | Primary original rendered at 180, 192 and 512 pixels. |

Fitz provides the source SVG paths and direct PDF rasterization. Icon exports are rendered from the PDF, because MuPDF's SVG import incorrectly drops dash arrays and would turn the road centerline solid. Sharp/librsvg previews confirm that the delivered SVGs preserve the dashed centerline. Normal and reversed wordmarks were visually compared with the supplied page. The site continues to load the existing Albert Sans font packages.

## Implementation

`pipeline/workbench.py` continues to own the generated homepage. Its earlier transit and API generation remains unchanged. The new `home_page()` assembles:

- A single clear title and search field, with suggested example searches.
- Standards, Map and CAD Store entry cards, followed by frequently used reference and tool links.
- The existing static county diagram and municipality form, alongside direct agency-library links.
- Twelve equally sized agency cards, ordered by relevance, with larger marks and short labels; eight topic links, three illustrated CAD categories and source/help links.
- The existing recently viewed references hook.

`src/components/Header.astro` uses the supplied wordmark, with the supplied reverse version in dark mode. Primary destinations are Standards, Map, CAD Store and Tools. Browse exposes the full reference/manual/place navigation. Agency and reading preferences retain their existing controls. At narrow document widths the brand uses the exact small symbol to preserve room for the sidebar button; an active agency remains named in the header.

`src/styles/studio.css` is a separate final override sheet, imported by the integration owner after `density.css`. It uses the existing F&P slate, emerald, jade, pale green, cream and blue tokens. Layouts adapt across mobile, tablet and desktop widths; motion follows the reduced-motion preference. The homepage retains a static geographic diagram and does not initialize the map application.

`src/styles/agency-cards.css` follows the studio overrides and bounds the twelve-card agency grid. `pipeline/agency_names.py` supplies short interface names and full agency-profile names while preserving publisher aliases and stable routes. The final normalized lookup is saved after agency labels and sign completeness are processed, so quick search and full search share the same names.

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

## Settings and agency-mode repair

- Native selects and labels now shrink within the bounded settings panel. The panel scrolls vertically within the viewport and uses fixed inset bounds on narrow screens.
- Display preferences initialize independently of the agency catalog and tolerate unavailable storage. Explicit reading widths override inherited page widths; focus mode hides document navigation at phone and desktop widths; selected figure columns apply to the actual gallery grids.
- Header sheet sizing and the in-document slider share one state. Fit page and Full width have distinct meanings, 10–150% custom sizes persist, and enlarged sheets scroll inside their own frame.
- Reset view restores adaptive width, shown navigation, automatic columns, Fit page, and default card sizes while preserving the agency selection and search state.
- Home returns to the global homepage and clears agency mode. Settings includes an explicit `Exit [short agency name] Mode` button and a separate agency-standards link. All-agency browsing clears mode explicitly.
- Agency collection search now has a Clear search action, including stale-request protection.

Focused JavaScript state tests cover startup, persistence, migration, invalid and blocked storage, custom sizes, scoped reset, global Home, and agency Exit. The Header compiles without diagnostics; JavaScript, CSS and Python tests parse. `pipeline/test_site_navigation.py` now checks panel/select bounds at 320, 390, 768, 1440 and 1920 pixels, measured reading-width changes, sheet resizing and toolbar synchronization, mobile figure columns, reset, and agency exit. Browser execution remains an integrated CI gate.
