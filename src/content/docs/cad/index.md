---
title: CAD Tools Portal
description: Cohesive transportation CAD ecosystem — BlockLab native dynamic blocks, lightweight CAD Workspace, LineLab .lin studio, CTB Plot Style Studio, Map-to-CAD, and official block libraries.
tableOfContents: false
---

<link rel="stylesheet" href="/js/block-cart.css">
<script src="/js/pavement-alphabet.js" defer></script>
<script src="/js/block-generators.js" defer></script>
<script src="/js/block-cart.js" defer></script>

<p class="landing-lede">Find a block by code, word or picture, download a whole library as one drawing, or build a custom block. Every block is drawn on Layer 0 and checked as a native AutoCAD drawing.</p>

<form class="cad-hub-find" action="/signs/cad/" method="get" role="search"><label for="cad-hub-q">Find a sign block</label><input id="cad-hub-q" type="search" name="q" placeholder="Sign code, word or size: R3-17, bike lane, 24 x 24"><button type="submit">Search signs</button></form>

<h2 id="find">1 · Find a Block</h2>

<div class="cad-hub-grid">
<a class="cad-hub-card" href="/signs/cad/"><img src="/signs/R1-1.svg" alt="" loading="lazy"><strong>Sign blocks</strong><span>Every sign by code, with its description, size and drawing. Filter by sign type</span></a>
<a class="cad-hub-card" href="/markings/cad/"><img src="/block-previews/markings/cad/CT-A24C-BIKE-SYMBOL.svg" alt="" loading="lazy"><strong>Pavement marking blocks</strong><span>Caltrans A24A–F arrows, words, symbols and crosswalks with proposed/existing states</span></a>
<a class="cad-hub-card" href="/signals/cad/"><img src="/block-previews/signals/cad/SG-VEHICLE-HEAD-RYG-DYN.svg" alt="" loading="lazy"><strong>Signal, lighting &amp; survey blocks</strong><span>Caltrans ES-1A–C electrical symbols, LA signal plan blocks and survey symbols</span></a>
<a class="cad-hub-card" href="/blocklab/"><img src="/signs/R3-17.svg" alt="" loading="lazy"><strong>Dynamic block families</strong><span>One block per family: switch the sign code or marking style from a list inside AutoCAD</span></a>
<a class="cad-hub-card" href="/markings/line-types/#cad-line-types"><img src="/linetypes/detail-31.svg" alt="" loading="lazy"><strong>Standard line types</strong><span>Striping, signal and utility .LIN packages (also editable in LineLab)</span></a>
</div>

<h2 id="whole">2 · Whole Libraries, One File Each</h2>

<div id="whole-libraries">

<p><a class="cad-hub-palettes" href="/cad/tool-palettes/"><svg class="cad-hub-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 8h18M10 8v12m3-8h4m-4 4h4M6.5 12h.01m-.01 4h.01"/></svg><strong>Tool palettes for every library</strong></a>: one AutoCAD palette per sign type and per library, with a picture and description on every block.</p>

<!-- cad-libraries:start -->
<!-- cad-libraries:end -->

<!-- block-catalog:start -->
<!-- block-catalog:end -->

</div>

<h2 id="studios">3 · Interactive CAD Studios</h2>

<div class="cad-make">
<a href="/blocklab/"><strong>BlockLab · Dynamic Blocks</strong><span>Place and download the same native sign, pavement marking, signal and survey blocks as the CAD catalogs. Configure custom crosswalks, bike crossings and other pavement treatments.</span></a>
<a href="/blocklab/#workspace"><strong>CAD Workspace</strong><span>Lightweight AutoCAD-style drafting: 15° polar tracking default, Window/Crossing drag-select, Layer Manager (synced with LineLab), Layer 0 block inheritance, curb templates, Reverse Curve, .DWG &amp; scaled vector .PDF.</span></a>
<a href="/cad/linelab/"><strong>LineLab · .LIN Studio</strong><span>Create, import, edit and preview native AutoCAD .LIN linetypes at 1"=10'/20'/40'/100' (STANDARD text &amp; ltypeshp.shx shapes) and sync directly to CAD Workspace layers.</span></a>
<a href="/cad/ctb/"><strong>CTB Studio · Plot Styles</strong><span>Inspect, batch-edit and export genuine binary AutoCAD .CTB plot style tables (all 255 ACI pens, lineweights, screening, live plot hierarchy preview) starting from SDS-PLAN.ctb.</span></a>
<a href="/map/"><strong>Street Map → CAD</strong><span>Filter unified traffic signals, speed limits, counts &amp; curbs, then open projected local-feet geometry directly inside CAD Workspace or export georeferenced .DWG.</span></a>
</div>

<h2 id="libraries">4 · Standard Drawings &amp; Commands</h2>

<div class="cad-hub-grid">
<a class="cad-hub-card" href="/details/?agency=LADOT"><img src="/thumbs/figs/ladot/mpp-531/p0168.webp" alt="" loading="lazy"><strong>Agency standard drawings</strong><span>Reference MPP 531, MPP 521 and Red Book drawings as DWG sheets</span></a>
<a class="cad-hub-card" href="/cad/autolisp/"><svg class="cad-hub-icon cad-hub-command-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 8h18m-11 3c-1.25 1-1.25 4 0 5m4-5c1.25 1 1.25 4 0 5m-3-2.5h2"/></svg><strong>AutoLISP commands</strong><span>Selection, text, layers, linework and drawing cleanup</span></a>

<!-- burbank-cad:store:start -->
<a class="cad-hub-card" href="/cad/burbank/"><img src="/cad/burbank/BURBANK-BT-404.svg" alt="" loading="lazy"><strong>Burbank standard details</strong><span>27 editable DWG and DXF sheets, with independent MTEXT and SVG previews; schematic / NTS</span></a>
<!-- burbank-cad:store:end -->

</div>

Earlier BlockLab family drawings and their project source previews are available in the [historical BlockLab archive](https://github.com/StreetDesignStudio/streetdesignstudio.github.io/tree/f9223a627ce1655f1ff891133302abf05abd1125/public/blocklab/dwg).

<h2 id="make">5 · Quick Generators &amp; Block Cart</h2>

<div class="cad-make">
<button type="button" data-block-editor="pavetext"><strong>Pavement text</strong><span>Any legend, up to 5 characters a line, in FHWA elongated letters</span></button>
<button type="button" data-block-editor="crosswalk"><strong>Crosswalks &amp; bike crossings</strong><span>Quick generator or open BlockLab for stepped Polar arrays &amp; independent boundary toggles</span></button>
<a href="/signs/?cart=1"><strong>Sign legend table</strong><span>Build a plan legend table from selected signs in sign-code order</span></a>
<button type="button" onclick="window.SSSBlockCart&&SSSBlockCart.open()"><strong>Block cart</strong><span>Download one drawing containing every block added from the libraries</span></button>
</div>

<h2 id="setup">6 · Drawing Setup Files (Templates, Plot Styles &amp; Linetypes)</h2>

<span id="tools"></span>

| File | Use |
|---|---|
| [SDS-PLAN.ctb](/downloads/cad-tools/SDS-PLAN.ctb) | Standard transportation engineering plot style table (255 ACI pens, screened existing, bold proposed, FHWA green/red preserved). [Open in CTB Studio](/cad/ctb/) |
| [PLAN-BLACK.ctb](/downloads/cad-tools/PLAN-BLACK.ctb) | Monochrome plot style: every color plots black |
| [ARCH-D-SHEET.dwt](/downloads/cad-tools/ARCH-D-SHEET.dwt) | 24 x 36 in sheet template (feet) with standard layers, NOPLOT and title strip |
| [BASEMAP-EXISTING.dwt](/downloads/cad-tools/BASEMAP-EXISTING.dwt) | Existing-conditions base map template (feet): base map layers, no-plot layers, striping linetypes and legend blocks. [Rules](/cad/base-map/) |
| [STRIPING-PLAN.lin](/downloads/cad-tools/STRIPING-PLAN.lin) | Striping linetypes: lane line, TWLTL, bike lane, cat track, dotted extension and remove patterns, in feet. [Edit in LineLab](/cad/linelab/) |
| [SIGNAL-PLAN.lin](/downloads/cad-tools/SIGNAL-PLAN.lin) | Signal linetypes: conduit, remove conduit/equipment, substructure, abandon, in feet |
| [SURVEY-UTILITY.lin](/downloads/cad-tools/SURVEY-UTILITY.lin) | Utility and survey linetypes: painted/plain utilities, fences, slopes, edge of pavement, in plotted inches |

<h2 id="howto">7 · AutoCAD Standards &amp; Conventions</h2>

<details class="cad-more"><summary>Use the libraries in AutoCAD</summary>

- **Blocks palette:** `BLOCKSPALETTE` → Libraries tab → browse to a downloaded `.DWG` (or folder). Drag a block in; it inserts on Layer 0 at its base point and opens zoomed to extents.
- **DesignCenter:** `ADCENTER` → open a library `.DWG` → Blocks → drag or double-click.
- **Tool palette:** in DesignCenter, right-click a library `.DWG` and choose Create Tool Palette. AutoCAD makes one palette with a picture of every block in that drawing.
- **Layer 0 inheritance:** Every block is authored on Layer 0 with ByLayer geometry so reassigning the block reference to `P-PMARK`, `P-BIKE`, `P-SIGN`, or `P-SIGNAL` inherits layer properties cleanly without exploding.

</details>

<details class="cad-more"><summary>Layers, colors &amp; standards</summary>

| Item | Standard |
|---|---|
| Block geometry | Layer 0, color, linetype and lineweight ByLayer. Insert on Layer 0 or target layer; never explode |
| Family layers | `P-PMARK`, `P-STRP`, `P-BIKE`, `P-SIGN`, `P-SIGNAL` (proposed), `E-` existing, `R-` remove, `A-` abandon |
| White markings | Index color 7, plots black on plan sheets |
| Green-colored pavement | RGB 60, 144, 2 (`#3C9002`), ACI 74 · FHWA Interim Approval IA-14 |
| Red-colored pavement | RGB 157, 71, 58 (`#9D473A`), ACI 13 · FHWA Interim Approval IA-22 |
| Non-plotting frames | `NOPLOT` (plot off) around colored field hatches |

Sources: [FHWA IA-14](https://mutcd.fhwa.dot.gov/resources/interim_approval/ia14) · [FHWA IA-22](https://mutcd.fhwa.dot.gov/resources/interim_approval/ia22/index.htm) · [CA MUTCD Chapter 3H](/ca-mutcd/3h/)

</details>
