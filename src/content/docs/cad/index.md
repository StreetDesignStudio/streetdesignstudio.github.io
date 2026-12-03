---
title: CAD Store
description: Sign, pavement marking, signal and survey blocks as DWG, block editors, the block cart, sheet template, plot style and line types.
tableOfContents: false
---

<link rel="stylesheet" href="/js/block-cart.css">
<script src="/js/pavement-alphabet.js" defer></script>
<script src="/js/block-generators.js" defer></script>
<script src="/js/block-cart.js" defer></script>

<p class="landing-lede">Every block is an AutoCAD 2000 DWG that opens in any release. Pick blocks from a library, add them to the cart, and download one drawing with all of them.</p>

<h2 id="libraries">1 · Pick blocks</h2>

<div class="cad-hub-grid">
<a class="cad-hub-card" href="/signs/cad/"><img src="/signs/R1-1.svg" alt="" loading="lazy"><strong>Sign blocks</strong><span>Legend-cell blocks in FHWA lettering, a legend builder and a PDF sign chart</span></a>
<a class="cad-hub-card" href="/markings/cad/"><img src="/block-previews/markings/cad/CT-A24C-BIKE-SYMBOL.svg" alt="" loading="lazy"><strong>Pavement marking blocks</strong><span>Caltrans arrows, words, symbols and crosswalks at true size, with proposed, existing and remove states</span></a>
<a class="cad-hub-card" href="/signals/cad/"><img src="/block-previews/signals/cad/SG-VEHICLE-HEAD-RYG-DYN.svg" alt="" loading="lazy"><strong>Signal and survey blocks</strong><span>Caltrans ES-1 electrical symbols, LA signal plan blocks and survey symbols</span></a>
<a class="cad-hub-card" href="/markings/line-types/#cad-line-types"><img src="/linetypes/detail-31.svg" alt="" loading="lazy"><strong>Line types</strong><span>Striping, signal and utility line type packages for long runs</span></a>
<a class="cad-hub-card" href="/details/?agency=LADOT"><img src="/thumbs/figs/ladot/mpp-531/p0168.webp" alt="" loading="lazy"><strong>LADOT standard drawings</strong><span>Every MPP 531, MPP 521 and Red Book drawing as a DWG, one layout per sheet</span></a>

<a class="cad-hub-card" href="/cad/autolisp/"><img src="/cad/autolisp/autolisp.svg" alt="" loading="lazy"><strong>AutoLISP commands</strong><span>129 animated commands for selecting, text, layers, linework, labels and drawing housekeeping</span></a>

<!-- burbank-cad:store:start -->
<a class="cad-hub-card" href="/cad/burbank/"><img src="/cad/burbank/BURBANK-BT-404.svg" alt="" loading="lazy"><strong>Burbank standard details</strong><span>27 editable DWG and DXF sheets, with independent MTEXT and SVG previews; schematic / NTS</span></a>
<!-- burbank-cad:store:end -->

</div>

<h2 id="make">2 · Make a custom block</h2>

<div class="cad-make">
<a href="/blocklab/"><strong>BLOCKLAB</strong><span>Interactive dynamic block preview &amp; builder — 19 LADOT Layer 0 families, global-width crosswalks, editable hatches, verified DWG &amp; AutoCAD LSP</span></a>
<button type="button" data-block-editor="pavetext"><strong>Pavement text</strong><span>Any legend, up to 5 characters a line, in FHWA elongated letters</span></button>
<button type="button" data-block-editor="crosswalk"><strong>Crosswalks and bike crossings</strong><span>Crosswalks, green bike crossings, green panels and limit lines to your dimensions</span></button>
<a href="/signs/?cart=1"><strong>Sign legend</strong><span>A plan legend table from the signs you select, in sign-code order</span></a>
<button type="button" onclick="window.SSSBlockCart&&SSSBlockCart.open()"><strong>Block cart</strong><span>One drawing with every block you added, a sheet per group at your plan scale</span></button>
</div>

<h2 id="setup">3 · Set up the drawing</h2>

<span id="tools"></span>

| File | Use |
|---|---|
| [ARCH-D-SHEET.dwt](/downloads/cad-tools/ARCH-D-SHEET.dwt) | 24 x 36 in sheet template (feet) with the standard layers, NOPLOT and a title strip |
| [BASEMAP-EXISTING.dwt](/downloads/cad-tools/BASEMAP-EXISTING.dwt) | Existing-conditions base map template (feet): base map layers, no-plot layers, striping line types and legend blocks. [Rules](/cad/base-map/) |
| [PLAN-BLACK.ctb](/downloads/cad-tools/PLAN-BLACK.ctb) | Plot style: every color plots black |
| [STRIPING-PLAN.lin](/downloads/cad-tools/STRIPING-PLAN.lin) | Striping line types: lane line, two-way left-turn lane, bike lane, cat track, dotted extension and their remove patterns, in feet |
| [SIGNAL-PLAN.lin](/downloads/cad-tools/SIGNAL-PLAN.lin) | Signal line types: conduit, remove conduit and equipment, substructure, abandon, in feet |
| [SURVEY-UTILITY.lin](/downloads/cad-tools/SURVEY-UTILITY.lin) | Utility and survey line types: painted and plain utilities, fences, slopes, edge of pavement, in plotted inches |

<h2 id="howto">4 · Use in AutoCAD</h2>

<details class="cad-more"><summary>Use the libraries in AutoCAD</summary>

- **Blocks palette:** BLOCKSPALETTE, Libraries tab, then browse to a library DWG (or its folder). Drag a block in; it lands on its base point.
- **DesignCenter:** ADCENTER, open a library DWG, Blocks, drag or double-click. Right-click the drawing and choose Create Tool Palette for a palette of the whole library.
- **Tool palettes:** drag blocks from DesignCenter onto a palette. Set each tool's layer to the family layer (P-PMARK, P-SIGNAL, P-SIGN).
- **Sheets:** every library opens with one 24 x 36 layout per block group, ready to plot with PLAN-BLACK.ctb.

</details>

<details class="cad-more"><summary>Layers and colors</summary>

| Item | Standard |
|---|---|
| Block geometry | Layer 0, color, line type and lineweight ByLayer. Insert on the family layer; never explode |
| Family layers | P-PMARK, P-STRP, P-SIGN, P-SIGNAL (proposed), E- existing, R- remove, A- abandon |
| White markings | Index color 7, prints black |
| Green-colored pavement | RGB 60, 144, 2 (#3C9002), index 74 · FHWA Interim Approval IA-14, center of the daytime color box |
| Red-colored pavement | RGB 157, 71, 58 (#9D473A), index 13 · FHWA Interim Approval IA-22, center of the daytime color box |
| Non-plotting frames | NOPLOT (plot off) around every colored field hatch |

Sources: [FHWA IA-14](https://mutcd.fhwa.dot.gov/resources/interim_approval/ia14) · [FHWA IA-22](https://mutcd.fhwa.dot.gov/resources/interim_approval/ia22/index.htm) · [CA MUTCD Chapter 3H](/ca-mutcd/3h/)

</details>
