---
title: AutoLISP commands
description: Eight AutoLISP suites with 153 commands for selecting, editing text and layers, transforming, cleaning up linework, labeling curves and managing drawings.
tableOfContents: false
---

<link rel="stylesheet" href="/js/autolisp.css">
<script src="/js/autolisp.js" defer></script>

<p><a href="/cad/">CAD Store</a></p>
<p class="landing-lede">Eight AutoLISP suites with 153 commands for everyday drafting. Each suite is one LSP file. Load it with APPLOAD, type the suite name for a menu of its commands, or type any command directly. Open a suite to see every command and alias, examples and its download.</p>

<div class="cad-find lisp-find"><input type="search" data-lisp-filter placeholder="Filter commands, for example text, layer, hatch, block" aria-label="Filter commands"><span class="lisp-count" data-lisp-count></span></div>

<details class="cad-more lisp-suite" id="easyselect"><summary>EASYSELECT <span class="lisp-sub">Selection tools · 41 commands</span></summary>
<p>EASYSELECT builds selections for you. Each command finds a group of objects and leaves them selected (gripped), so the next command you run, such as MOVE, ERASE, CHPROP or the Properties palette, acts on exactly that group. Nothing in the drawing is changed.</p>
<p class="lisp-dl"><a href="/downloads/autolisp/EASYSELECT.zip" download>Download EASYSELECT (ZIP with guide)</a> · <a href="/downloads/autolisp/EASYSELECT.lsp" download>LSP only</a></p>
<ul><li>Most commands are pre-selection aware. If you select objects first and then run the command, the search is narrowed to what you selected. If nothing is selected, the command searches the whole drawing.</li><li>Commands ending in A (for example BQSELA or TQSELA) skip every prompt and select all matching objects in the drawing, ignoring any pre-selection.</li><li>Menu-driven commands list what is actually in the drawing, sorted by how often it appears. Type one number, or several separated by commas (1,3,5).</li><li>Wildcard prompts take standard AutoCAD patterns: * for any characters, ? for one character, and commas between alternatives.</li><li>Objects on frozen layers, and objects nested inside blocks or xrefs, are not selected.</li></ul>
<table class="dwtab lisp-table"><thead><tr><th scope="col">Command</th><th scope="col">Aliases</th><th scope="col">What it does</th></tr></thead><tbody>
<tr class="lisp-group"><th colspan="3" scope="rowgroup">Blocks</th></tr>
<tr data-lisp-row><td><strong>BQSEL</strong></td><td>QSBLOCK, SELECTBYBLOCK</td><td>Selects every instance of one or more block names. Pre-select an instance to select all of its name at once, or pick names from a numbered, frequency-sorted list.</td></tr>
<tr data-lisp-row><td><strong>BQSELA</strong></td><td></td><td>Selects every named block instance in the drawing with no prompts.</td></tr>
<tr data-lisp-row><td><strong>BDQSEL</strong></td><td>SELECTBYBLOCKSTATE</td><td>Selects block instances by name and dynamic visibility state. Static blocks appear with the state &quot;--&quot;. Pre-select instances to match their name and state, or choose from a two-column list.</td></tr>
<tr data-lisp-row><td><strong>BDQSELA</strong></td><td></td><td>Selects every named block instance regardless of name or state, with no prompts.</td></tr>
<tr data-lisp-row><td><strong>ARRAYQSELECT</strong></td><td>ARYQS</td><td>Selects associative arrays (rectangular, polar and path) on visible layers. Xrefs are excluded.</td></tr>
<tr class="lisp-group"><th colspan="3" scope="rowgroup">Annotation</th></tr>
<tr data-lisp-row><td><strong>TQSEL</strong></td><td>TXTQSEL</td><td>Selects TEXT and MTEXT. Choose model space only or all spaces.</td></tr>
<tr data-lisp-row><td><strong>TQSELA</strong></td><td></td><td>Selects every TEXT and MTEXT in every space, with no prompts.</td></tr>
<tr data-lisp-row><td><strong>MQSEL</strong></td><td>MLQSEL</td><td>Selects every multileader.</td></tr>
<tr data-lisp-row><td><strong>MQSELA</strong></td><td></td><td>Selects every multileader, ignoring any pre-selection.</td></tr>
<tr data-lisp-row><td><strong>DQSEL</strong></td><td>DIMSEL</td><td>Selects dimensions. An optional filter keeps only linear and aligned dimensions whose measurement matches a value, a range, or a less-than or greater-than limit.</td></tr>
<tr data-lisp-row><td><strong>DQSELA</strong></td><td></td><td>Selects every dimension with no prompts and no filter.</td></tr>
<tr data-lisp-row><td><strong>ANNOSEL</strong></td><td>ANNOQSEL</td><td>Selects TEXT, MTEXT, multileaders and dimensions. Blocks are never included.</td></tr>
<tr data-lisp-row><td><strong>ANNOSELA</strong></td><td></td><td>Same as ANNOSEL across the whole drawing, ignoring any pre-selection.</td></tr>
<tr data-lisp-row><td><strong>ANNOBSEL</strong></td><td>ABSEL</td><td>Selects all annotation plus any block that shows text, through attributes or text inside its definition. Xrefs are never selected.</td></tr>
<tr class="lisp-group"><th colspan="3" scope="rowgroup">Text search</th></tr>
<tr data-lisp-row><td><strong>FINDSEL</strong></td><td>SELECTBYTEXT, FSEL</td><td>Selects any object whose text matches a wildcard pattern: TEXT, MTEXT, multileaders, dimensions, attribute definitions, and blocks whose attribute values match. Formatting codes are ignored and line breaks are joined, so a pattern can match text split over lines.</td></tr>
<tr data-lisp-row><td><strong>FQS</strong></td><td>FINDQSELECT</td><td>Searches all annotation and blocks with text for a wildcard pattern, selects the matches and zooms to them. Text without an asterisk is treated as a contains search.</td></tr>
<tr class="lisp-group"><th colspan="3" scope="rowgroup">Geometry</th></tr>
<tr data-lisp-row><td><strong>GEOQSEL</strong></td><td>GQSEL</td><td>Selects LINE, ARC and polyline objects together.</td></tr>
<tr data-lisp-row><td><strong>GEOQSELA</strong></td><td></td><td>Same as GEOQSEL, ignoring any pre-selection.</td></tr>
<tr data-lisp-row><td><strong>LINQSEL</strong></td><td></td><td>Selects LINE objects only.</td></tr>
<tr data-lisp-row><td><strong>LINQSELA</strong></td><td></td><td>Selects every LINE in the drawing.</td></tr>
<tr data-lisp-row><td><strong>ARCQSEL</strong></td><td></td><td>Selects ARC objects only.</td></tr>
<tr data-lisp-row><td><strong>ARCQSELA</strong></td><td></td><td>Selects every ARC in the drawing.</td></tr>
<tr data-lisp-row><td><strong>PLQSEL</strong></td><td></td><td>Selects LWPOLYLINE and POLYLINE objects only.</td></tr>
<tr data-lisp-row><td><strong>PLQSELA</strong></td><td></td><td>Selects every polyline in the drawing.</td></tr>
<tr data-lisp-row><td><strong>LENGTHQUICKSELECT</strong></td><td>SELECTBYLENGTH, QSLENGTH</td><td>Selects lines and polylines by length. A single value matches within 5 percent. Range, Less and Greater modes are also available. Frozen, locked and xref layers are skipped.</td></tr>
<tr data-lisp-row><td><strong>WQSEL</strong></td><td>SELECTBYGLOBALWIDTH, THICKLINES</td><td>Selects polylines with a global width above zero, then optionally narrows to one exact width or a minimum and maximum.</td></tr>
<tr data-lisp-row><td><strong>THICKLINES1</strong></td><td>TL1</td><td>Selects polylines whose global width is exactly 1.</td></tr>
<tr data-lisp-row><td><strong>THICKLINES2</strong></td><td>TL2</td><td>Selects polylines whose global width is exactly 2.</td></tr>
<tr class="lisp-group"><th colspan="3" scope="rowgroup">Layers</th></tr>
<tr data-lisp-row><td><strong>LQSEL</strong></td><td>SELECTBYLAYER, LAYSEL</td><td>Selects everything on the layers of the objects you pick. With nothing pre-selected, a layer list opens instead. Afterward, Z zooms to the selection.</td></tr>
<tr data-lisp-row><td><strong>LQSELA</strong></td><td></td><td>Selects every object on every selectable layer.</td></tr>
<tr data-lisp-row><td><strong>TYLSEL</strong></td><td>SELECTBYTYPELAYER</td><td>Selects by object type and layer together. Choose the type from a list and then the layers that type is on, or pick one object to use its type and layer.</td></tr>
<tr data-lisp-row><td><strong>LAYCB</strong></td><td></td><td>Selects everything on chosen layers and copies it to the clipboard with base point 0,0, ready to paste into another drawing.</td></tr>
<tr class="lisp-group"><th colspan="3" scope="rowgroup">Properties</th></tr>
<tr data-lisp-row><td><strong>SELECTBYCOLOR</strong></td><td>CLQS</td><td>Selects objects by color number (1 to 254), or every object whose color is not ByLayer.</td></tr>
<tr data-lisp-row><td><strong>SELECTSIMILARBYCOLOR</strong></td><td>SSBC</td><td>Pick one object to select every other object with the same assigned color. Does nothing if the picked object is ByLayer.</td></tr>
<tr data-lisp-row><td><strong>SELECTBYLINETYPE</strong></td><td>LTQS</td><td>Lists the linetypes in use, resolving ByLayer and ByBlock to the real linetype, and selects the ones you choose. Start the entry with X (for example X1,3) to select everything except those.</td></tr>
<tr class="lisp-group"><th colspan="3" scope="rowgroup">Hatches</th></tr>
<tr data-lisp-row><td><strong>HQSEL</strong></td><td>HATCHQSEL</td><td>Selects every hatch.</td></tr>
<tr data-lisp-row><td><strong>HQSELA</strong></td><td></td><td>Selects every hatch, ignoring any pre-selection.</td></tr>
<tr data-lisp-row><td><strong>HPQSEL</strong></td><td>SELECTBYHATCHPATTERN, PATQSEL</td><td>Lists the hatch patterns in the drawing and selects every hatch using the ones you choose.</td></tr>
<tr data-lisp-row><td><strong>HSOLQSEL</strong></td><td>SOLHSEL</td><td>Selects every solid-fill hatch, with no prompts.</td></tr>
<tr data-lisp-row><td><strong>SELECTBYHATCHFILL</strong></td><td></td><td>Lists the hatch patterns in the drawing. Choose some by number, or press Enter to select solid fills.</td></tr>
<tr class="lisp-group"><th colspan="3" scope="rowgroup">Inspect</th></tr>
<tr data-lisp-row><td><strong>ENTDUMP</strong></td><td>EDMP</td><td>Lists the full data and geometry properties of selected objects at the command line. Changes nothing.</td></tr>
</tbody></table>
<p class="lisp-h">Examples</p>
<p><strong>Move every copy of a block to another layer</strong></p><ol><li>Select one instance of the block.</li><li>Type BQSEL. Every instance with that name is now selected.</li><li>In the Properties palette, change Layer.</li></ol>
<p><strong>Find notes that mention a word</strong></p><ol><li>Type FQS.</li><li>Type the word, for example NOTE 4. Without an asterisk it is a contains search.</li><li>The matches are selected and the view zooms to them.</li></ol>
<p><strong>Clear out solid fills</strong></p><ol><li>Type HSOLQSEL. Every solid-fill hatch is selected.</li><li>Press Delete, or change the fills with Properties.</li></ol>
<p class="lisp-h">Good uses</p><ul><li>Find every instance of a block, or only those in one visibility state, and move them to the right layer in one step.</li><li>Select all text containing a word or note number, then change its height or layer.</li><li>Collect every hatch of one pattern to change its scale or color.</li><li>Select polylines of one width, or lines in a length range, to check or clean up linework.</li><li>Copy everything on a set of layers to the clipboard to paste into another drawing.</li></ul>
</details>

<details class="cad-more lisp-suite" id="easytext"><summary>EASYTEXT <span class="lisp-sub">Text and callout tools · 24 commands</span></summary>
<p>EASYTEXT gathers the text clean-up jobs that usually take many clicks: rotating text to match linework, merging several pieces of text into one, converting TEXT to MTEXT, placing construction callouts, and fixing MText boxes that are too wide. Most commands accept a pre-selection.</p>
<p class="lisp-dl"><a href="/downloads/autolisp/EASYTEXT.zip" download>Download EASYTEXT (ZIP with guide)</a> · <a href="/downloads/autolisp/EASYTEXT.lsp" download>LSP only</a></p>
<ul><li>Select text first, then run a command, or run the command and select when prompted.</li><li>RCR, RCI, MTEXT2MLEADER, CAPP, CREP, CIREP, PREREM and RCQTO share one settings command, RCCFG: output type (MText or multileader), colors, text height and style, mask, justification and whether sources are deleted.</li><li>The default text style for new callouts is the current text style when the settings are first used.</li><li>PSFR changes every open drawing. Save first.</li></ul>
<table class="dwtab lisp-table"><thead><tr><th scope="col">Command</th><th scope="col">Aliases</th><th scope="col">What it does</th></tr></thead><tbody>
<tr class="lisp-group"><th colspan="3" scope="rowgroup">Rotate and flip</th></tr>
<tr data-lisp-row><td><strong>RTA</strong></td><td>ROTALIGN</td><td>Rotates selected TEXT, MTEXT and multileaders to one angle defined by two picked points. Each object turns about its own insertion point.</td></tr>
<tr data-lisp-row><td><strong>RTAX</strong></td><td></td><td>Rotates one piece of text in place to the direction of a picked line or polyline segment.</td></tr>
<tr data-lisp-row><td><strong>TEXTFLIP</strong></td><td></td><td>Toggles the upside-down flag on selected TEXT. Position, height and justification stay the same. Run it again to flip back.</td></tr>
<tr class="lisp-group"><th colspan="3" scope="rowgroup">Convert and merge</th></tr>
<tr data-lisp-row><td><strong>T2M</strong></td><td></td><td>Converts TEXT to MTEXT in place, keeping position and justification, and adds a background mask. Objects that are already MTEXT are skipped.</td></tr>
<tr data-lisp-row><td><strong>TXTMRG</strong></td><td>TXTM, TEXTMERGE</td><td>Merges TEXT, MTEXT and multileaders into one new masked MText, one source per line. Type R at the insertion prompt to rotate by two points first.</td></tr>
<tr data-lisp-row><td><strong>TXTMRGROT</strong></td><td>TXTMR</td><td>Same as TXTMRG, but always asks for the rotation first.</td></tr>
<tr data-lisp-row><td><strong>TXTMRGCFG</strong></td><td></td><td>Sets whether TXTMRG keeps or deletes the source text after merging.</td></tr>
<tr data-lisp-row><td><strong>TXT2DIM</strong></td><td>T2D</td><td>Joins one or more TEXT or MTEXT objects into a dimension text override, then deletes the sources.</td></tr>
<tr data-lisp-row><td><strong>UNWRAPTEXT</strong></td><td>UWTX</td><td>Turns multiline MText into one line and fits the box to it. Formatting, layer, mask and rotation are kept.</td></tr>
<tr data-lisp-row><td><strong>MTFIT</strong></td><td>MTF</td><td>Shrinks the MText box width to the text it holds, keeping the current line breaks. Only the box width changes.</td></tr>
<tr class="lisp-group"><th colspan="3" scope="rowgroup">Callouts</th></tr>
<tr data-lisp-row><td><strong>RCR</strong></td><td></td><td>Places a REMOVE callout as MText or a multileader, carrying the text of picked objects.</td></tr>
<tr data-lisp-row><td><strong>RCI</strong></td><td></td><td>Places an INSTALL callout as MText or a multileader, carrying the text of picked objects.</td></tr>
<tr data-lisp-row><td><strong>MTEXT2MLEADER</strong></td><td>MT2ML</td><td>Places a callout carrying only the text of up to three picked objects, joined with line breaks.</td></tr>
<tr data-lisp-row><td><strong>PREREM</strong></td><td></td><td>Adds a REMOVE line to the start of selected text without moving it.</td></tr>
<tr data-lisp-row><td><strong>RCGREEN</strong></td><td></td><td>Colors only the words REMOVE and INSTALL green inside MText, multileaders and dimensions, and leaves the rest of the text as it was. Objects already green are skipped.</td></tr>
<tr data-lisp-row><td><strong>RCQTO</strong></td><td></td><td>Tallies REMOVE and INSTALL callouts in a selection and places a summary table as MText.</td></tr>
<tr data-lisp-row><td><strong>RCCFG</strong></td><td></td><td>Settings for the callout commands: output type, colors, text height and style, mask, justification, rotation prompt, preview and source deletion.</td></tr>
<tr class="lisp-group"><th colspan="3" scope="rowgroup">Copy and edit</th></tr>
<tr data-lisp-row><td><strong>CREP</strong></td><td></td><td>Replaces the text of a target object with the text of a source object.</td></tr>
<tr data-lisp-row><td><strong>CIREP</strong></td><td></td><td>Like CREP, with an INSTALL line added above the copied text.</td></tr>
<tr data-lisp-row><td><strong>CAPP</strong></td><td></td><td>Appends the text of one object onto another, then deletes the source.</td></tr>
<tr data-lisp-row><td><strong>ATT2M</strong></td><td></td><td>Copies block attribute values into new MText objects. The block is not changed. One value lets you place it with a preview; several are placed at their own positions.</td></tr>
<tr data-lisp-row><td><strong>QUICKMASK</strong></td><td>QMASK</td><td>Adds a background mask to selected MText and text-content multileaders.</td></tr>
<tr data-lisp-row><td><strong>TXTLIST</strong></td><td></td><td>Lists the layer and text of each selected TEXT, MTEXT and multileader at the command line. Changes nothing.</td></tr>
<tr data-lisp-row><td><strong>PSFR</strong></td><td></td><td>Finds and replaces TEXT and MTEXT in paper space across every open drawing, then rescans to confirm nothing was missed. A wildcard pattern replaces whole strings; plain text replaces just the matching part.</td></tr>
</tbody></table>
<p class="lisp-h">Examples</p>
<p><strong>Rotate labels to match a line</strong></p><ol><li>Select the labels.</li><li>Type RTA.</li><li>Pick two points along the line. Each label turns to that angle about its own insertion point.</li></ol>
<p><strong>Merge several notes into one</strong></p><ol><li>Type TXTMRG and select the notes.</li><li>Press Enter, then pick where the merged MText goes. Type R first to rotate it by two points.</li></ol>
<p><strong>Replace a word in every open drawing</strong></p><ol><li>Open the drawings and save them.</li><li>Type PSFR. Enter the text to find, then the replacement.</li><li>Read the VERIFY RESULT line at the end. PASSED means no matches remain.</li></ol>
<p class="lisp-h">Good uses</p><ul><li>Rotate street names or labels so they read along a curved or angled line.</li><li>Merge several single-line notes into one masked MText note.</li><li>Convert old TEXT to MTEXT with a mask so it stays legible over hatching.</li><li>Place REMOVE and INSTALL callouts on a demolition or improvement plan, then tally them with RCQTO.</li><li>Update a word or sheet reference in the title blocks of every open drawing at once with PSFR.</li></ul>
</details>

<details class="cad-more lisp-suite" id="easylayer"><summary>EASYLAYER <span class="lisp-sub">Layer tools · 12 commands</span></summary>
<p>EASYLAYER handles the layer chores that the Layer Properties Manager makes slow: renaming many layers with a pattern, freezing a set in every viewport, isolating what you are working on, and consolidating near-duplicate layers.</p>
<p class="lisp-dl"><a href="/downloads/autolisp/EASYLAYER.zip" download>Download EASYLAYER (ZIP with guide)</a> · <a href="/downloads/autolisp/EASYLAYER.lsp" download>LSP only</a></p>
<ul><li>Wildcard prompts take standard patterns. Text with no asterisk is treated as a contains match, so SIGN finds every layer with SIGN anywhere in its name.</li><li>FLAYFREEZE, FLAYTHAW, VPLAYFRZ and VPLAYTHW ask for Wildcard or Select. Wildcard takes typed patterns; Select uses the layers of picked objects.</li><li>Viewport commands act on every viewport of the current layout and need a layout tab to be active.</li><li>LAYCFG holds the pattern lists used by NOPLOTLAYFRZ and LAYCLN. Settings are saved per user.</li><li>LAYCLN changes layers across the whole drawing. Save first. Undo reverses it.</li></ul>
<table class="dwtab lisp-table"><thead><tr><th scope="col">Command</th><th scope="col">Aliases</th><th scope="col">What it does</th></tr></thead><tbody>
<tr class="lisp-group"><th colspan="3" scope="rowgroup">Rename</th></tr>
<tr data-lisp-row><td><strong>FLAYRENAME</strong></td><td>FLRN, LAYRN</td><td>Renames layers by find and replace. Scope is the layers of a pre-selection, or layers you pick in a dialog. Shows a preview before renaming.</td></tr>
<tr data-lisp-row><td><strong>LCAPS</strong></td><td>LAYCAP</td><td>Changes every layer name (except xref layers) to capitals.</td></tr>
<tr class="lisp-group"><th colspan="3" scope="rowgroup">Freeze and thaw</th></tr>
<tr data-lisp-row><td><strong>FLAYFREEZE</strong></td><td>FLFRZ</td><td>Freezes layers by wildcard or by picking objects. The current layer is skipped.</td></tr>
<tr data-lisp-row><td><strong>FLAYTHAW</strong></td><td>FLTHW</td><td>Thaws layers by wildcard or by picking objects.</td></tr>
<tr data-lisp-row><td><strong>VPLAYFRZ</strong></td><td>VPLAYFREEZE</td><td>Freezes layers in every viewport of the current layout.</td></tr>
<tr data-lisp-row><td><strong>VPLAYTHW</strong></td><td>VPLAYTHAW</td><td>Thaws layers in every viewport of the current layout.</td></tr>
<tr data-lisp-row><td><strong>VPLAYTHAWALL</strong></td><td>VPLTA</td><td>Thaws every layer in every viewport of the current layout. No prompts.</td></tr>
<tr data-lisp-row><td><strong>NOPLOTLAYFRZ</strong></td><td>NPLF</td><td>Freezes and sets to no-plot every layer matching the freeze patterns in LAYCFG (by default names containing NOPLOT, NPLT, NOPLT, WORKING or FRZ). Layers matching the no-plot-only patterns (by default LAYOUT) are set to no-plot but never frozen.</td></tr>
<tr class="lisp-group"><th colspan="3" scope="rowgroup">Isolate</th></tr>
<tr data-lisp-row><td><strong>ISOSEL</strong></td><td></td><td>Freezes or locks every layer except those of the objects you select. Choose Freeze, Unfreeze, Lock or Unlock.</td></tr>
<tr data-lisp-row><td><strong>UNISOSEL</strong></td><td></td><td>Restores exactly the layers the last ISOSEL changed.</td></tr>
<tr class="lisp-group"><th colspan="3" scope="rowgroup">Clean up</th></tr>
<tr data-lisp-row><td><strong>LAYCLN</strong></td><td>LAYCLEAN</td><td>Purges empty layers, merges working layers and standard-prefix pairs (when set in LAYCFG), merges layers whose names differ only by numbers or punctuation, uppercases names, applies the freeze and no-plot patterns in model space and every viewport, and purges again.</td></tr>
<tr data-lisp-row><td><strong>LAYCFG</strong></td><td></td><td>Sets the freeze patterns, no-plot-only patterns, working-layer pattern and preferred keeper, and the standard prefix used by NOPLOTLAYFRZ and LAYCLN.</td></tr>
</tbody></table>
<p class="lisp-h">Examples</p>
<p><strong>Work on one thing without the clutter</strong></p><ol><li>Type ISOSEL and choose Freeze.</li><li>Select the objects you are working on. Every other layer freezes.</li><li>When you are done, type UNISOSEL to put the layers back exactly as they were.</li></ol>
<p><strong>Freeze your working layers before plotting</strong></p><ol><li>Type LAYCFG, choose Freeze, and enter your patterns, for example *NOPLOT*,*REF*. Choose Done.</li><li>Type NOPLOTLAYFRZ. Matching layers are frozen and set not to plot.</li></ol>
<p><strong>Rename layers to a new standard</strong></p><ol><li>Type FLAYRENAME. Pick the layers, or select objects first to use their layers.</li><li>Enter the text to find and its replacement.</li><li>Check the preview, then confirm.</li></ol>
<p class="lisp-h">Good uses</p><ul><li>Rename every layer from one naming standard to another in one pass.</li><li>Freeze construction or reference layers in every viewport before plotting.</li><li>Isolate the layers of one object to work on it, then restore the exact previous state.</li><li>Clean up a drawing received from others that has many near-duplicate layer names.</li></ul>
</details>

<details class="cad-more lisp-suite" id="easytransform"><summary>EASYTRANSFORM <span class="lisp-sub">Transform by reference · 5 commands</span></summary>
<p>EASYTRANSFORM lets you scale and rotate by what you see on screen instead of by typed numbers: pick a base point and a reference, then pick or type the target.</p>
<p class="lisp-dl"><a href="/downloads/autolisp/EASYTRANSFORM.zip" download>Download EASYTRANSFORM (ZIP with guide)</a> · <a href="/downloads/autolisp/EASYTRANSFORM.lsp" download>LSP only</a></p>
<ul><li>Pick points with object snaps for accuracy.</li><li>At the final prompt of RSCALE and RROT you can pick a point or type a value.</li><li>IMGSC works on any object, not only images. If no image is selected, it asks whether to accept other objects.</li></ul>
<table class="dwtab lisp-table"><thead><tr><th scope="col">Command</th><th scope="col">Aliases</th><th scope="col">What it does</th></tr></thead><tbody>
<tr class="lisp-group"><th colspan="3" scope="rowgroup">Scale and rotate</th></tr>
<tr data-lisp-row><td><strong>RSCALE</strong></td><td>RSC</td><td>Pick a base point and a reference point that defines the current length, then pick or type the new length.</td></tr>
<tr data-lisp-row><td><strong>RROT</strong></td><td>RRT, RREF</td><td>Pick a base point and a reference point that defines the current angle, then pick or type the new angle.</td></tr>
<tr data-lisp-row><td><strong>MRROT</strong></td><td>MRR</td><td>Moves a selection from one point to another, then rotates it by reference about the new location.</td></tr>
<tr class="lisp-group"><th colspan="3" scope="rowgroup">Images</th></tr>
<tr data-lisp-row><td><strong>IMGSC</strong></td><td>IMGSCALE</td><td>Select an image, PDF underlay or any object, pick two points a known distance apart, and type the real distance.</td></tr>
<tr data-lisp-row><td><strong>IMGSR</strong></td><td></td><td>Runs IMGSC, then asks for a south and a north point and rotates so that direction points up.</td></tr>
</tbody></table>
<p class="lisp-h">Examples</p>
<p><strong>Scale an aerial image to real size</strong></p><ol><li>Type IMGSC and select the image.</li><li>Pick the two ends of a feature whose real length you know, using Endpoint snap.</li><li>Type the real length. The image scales so the picked points are that far apart.</li></ol>
<p><strong>Rotate a block to match an edge</strong></p><ol><li>Type RROT and select the block.</li><li>Pick the base point, then a reference point along the block edge.</li><li>Pick a point along the existing edge. The block turns to match.</li></ol>
<p class="lisp-h">Good uses</p><ul><li>Scale a scanned plan or aerial image to true size from a known dimension.</li><li>Rotate a block so it lines up with an existing edge.</li><li>Move and rotate a detail into place in one command.</li></ul>
</details>

<details class="cad-more lisp-suite" id="easyedit"><summary>EASYEDIT <span class="lisp-sub">Geometry editing · 34 commands</span></summary>
<p>EASYEDIT covers the linework repairs and block chores that come up when drawings arrive messy: polylines that need breaking at corners or joining across gaps, lines to divide, and blocks to build cleanly on layer 0.</p>
<p class="lisp-dl"><a href="/downloads/autolisp/EASYEDIT.zip" download>Download EASYEDIT (ZIP with guide)</a> · <a href="/downloads/autolisp/EASYEDIT.lsp" download>LSP only</a></p>
<ul><li>Break and join commands work on LINE, ARC and LWPOLYLINE objects. Old-style heavy polylines are rejected or skipped; use CONVERTPOLY or EXPLODE first.</li><li>Several commands have an inline settings gate: type S at the first prompt.</li><li>Each command runs as one undo step where practical. Try new commands on a copy of the drawing first.</li></ul>
<table class="dwtab lisp-table"><thead><tr><th scope="col">Command</th><th scope="col">Aliases</th><th scope="col">What it does</th></tr></thead><tbody>
<tr class="lisp-group"><th colspan="3" scope="rowgroup">Break</th></tr>
<tr data-lisp-row><td><strong>BRKALL</strong></td><td>BRKA, BREAKALL</td><td>Breaks lines, arcs and polylines wherever they cross another object in the same selection.</td></tr>
<tr data-lisp-row><td><strong>BRKSPINE</strong></td><td>BRKSPN</td><td>Like BRKALL, but the longest object is never broken. It still cuts everything that crosses it.</td></tr>
<tr data-lisp-row><td><strong>BAC</strong></td><td></td><td>Splits polylines at vertices forming a tight corner (91 degrees or less). Smooth joins stay intact.</td></tr>
<tr data-lisp-row><td><strong>BRKATANGLES</strong></td><td>BRKANG, BREAKATANGLES</td><td>Like BAC with an adjustable angle cutoff (default 150 degrees). Type S to change it.</td></tr>
<tr data-lisp-row><td><strong>CURVEBREAK</strong></td><td>CRVBRK</td><td>Splits polylines where a straight run meets a curved run.</td></tr>
<tr data-lisp-row><td><strong>SUPERBREAK</strong></td><td>SUPBRK</td><td>Runs BRKATANGLES and then BRKALL on the same selection.</td></tr>
<tr data-lisp-row><td><strong>PLSPLIT</strong></td><td></td><td>Breaks polylines at every vertex, keeping each piece as a polyline with its curve intact.</td></tr>
<tr data-lisp-row><td><strong>PLNSPLIT</strong></td><td></td><td>Breaks polylines only at vertices farther than a set distance from both neighbors (default 40). Type S to change it.</td></tr>
<tr class="lisp-group"><th colspan="3" scope="rowgroup">Join and reshape</th></tr>
<tr data-lisp-row><td><strong>MPJ</strong></td><td></td><td>Joins any number of separate chains in one selection wherever endpoints meet. Single lines and arcs are converted to polylines.</td></tr>
<tr data-lisp-row><td><strong>MPJC</strong></td><td></td><td>Like MPJ, but only joins through a junction when the angle is 150 degrees or flatter, so sharp corners stay separate.</td></tr>
<tr data-lisp-row><td><strong>JOINRIGHTANGLES</strong></td><td>JRA</td><td>Joins open polylines whose ends meet at 90 degrees, within a tolerance (default 5). Type S to change it.</td></tr>
<tr data-lisp-row><td><strong>MPM</strong></td><td></td><td>Converts selected lines and arcs to polylines without joining them.</td></tr>
<tr data-lisp-row><td><strong>SHARPCORNERS</strong></td><td>SHCRN</td><td>Replaces small curved corners between straight runs with a sharp corner. Type S to set the radius limits.</td></tr>
<tr data-lisp-row><td><strong>CURVETOSTRAIGHT</strong></td><td>CR2S</td><td>Straightens the curved segment of a polyline nearest the point you pick.</td></tr>
<tr data-lisp-row><td><strong>NEWLENGTH</strong></td><td></td><td>Changes the length of straight two-point polylines, keeping their midpoint.</td></tr>
<tr data-lisp-row><td><strong>PLDIVIDE</strong></td><td>PDIV</td><td>Divides a straight two-point polyline into a number of equal pieces.</td></tr>
<tr data-lisp-row><td><strong>CHORD</strong></td><td></td><td>Replaces each selected open polyline with a straight polyline from its start to its end.</td></tr>
<tr data-lisp-row><td><strong>MIDPOINTCONNECT</strong></td><td>MDPC</td><td>Draws one polyline through the midpoints of selected two-point polylines, ordered left to right.</td></tr>
<tr data-lisp-row><td><strong>RNDCAP</strong></td><td>CAP</td><td>Joins the open ends of two lines or polylines with a tangent half-circle and makes one polyline.</td></tr>
<tr class="lisp-group"><th colspan="3" scope="rowgroup">Offset and outline</th></tr>
<tr data-lisp-row><td><strong>TWINOFFSET</strong></td><td>TWOFF</td><td>Draws lines parallel to a picked baseline, on one or both sides. Pre-selected lines are offset at once.</td></tr>
<tr data-lisp-row><td><strong>DELOFFSET</strong></td><td>DOFF</td><td>Runs the standard OFFSET command with Erase source set to Yes.</td></tr>
<tr data-lisp-row><td><strong>DLOFFCFG</strong></td><td></td><td>Sets whether DELOFFSET results stay on the source layer or go to the current layer.</td></tr>
<tr data-lisp-row><td><strong>BOXBOUND</strong></td><td></td><td>Draws a rectangle around a selection, offset outward by a set distance.</td></tr>
<tr data-lisp-row><td><strong>BOXBOUNDCFG</strong></td><td></td><td>Sets the box alignment (UCS or World) and default offset.</td></tr>
<tr data-lisp-row><td><strong>VP2PL</strong></td><td></td><td>Traces a selected viewport (rectangular or polyline-clipped) as a closed polyline, and can copy it into model space.</td></tr>
<tr data-lisp-row><td><strong>COPYINPLACE</strong></td><td>CIP</td><td>Copies the selection in place, puts the copies on the current layer and brings them to the front.</td></tr>
<tr class="lisp-group"><th colspan="3" scope="rowgroup">Blocks</th></tr>
<tr data-lisp-row><td><strong>BLKZERO</strong></td><td>B0</td><td>Makes a block from the selection on layer 0, with every object inside set to ByBlock color. Pick the base point, or type N to name the block.</td></tr>
<tr data-lisp-row><td><strong>EZBLKZERO</strong></td><td>EZBZ</td><td>Same as BLKZERO with the base point chosen for you: a dominant circle center, an outer corner, or the center snapped to the geometry.</td></tr>
<tr data-lisp-row><td><strong>BN0</strong></td><td></td><td>Like BLKZERO, but objects keep their own layers and colors inside the block.</td></tr>
<tr data-lisp-row><td><strong>DYNROTBLOCK</strong></td><td>DRB</td><td>Makes a named block with a rotation parameter so every insert has a rotation grip.</td></tr>
<tr data-lisp-row><td><strong>COLBBB</strong></td><td>BBB</td><td>Sets everything inside a selected block definition to ByBlock color. Every insert updates.</td></tr>
<tr data-lisp-row><td><strong>CB</strong></td><td></td><td>Copies a selected block reference under a new block name, so it can be edited without changing the other inserts.</td></tr>
<tr data-lisp-row><td><strong>RB</strong></td><td></td><td>Gives a selected block reference its own new definition in place, without copying.</td></tr>
<tr data-lisp-row><td><strong>BLKXP</strong></td><td></td><td>Explodes blocks and nested blocks, deletes outline curves, and converts hatches to solid fill.</td></tr>
</tbody></table>
<p class="lisp-h">Examples</p>
<p><strong>Break crossing linework into pieces</strong></p><ol><li>Type BRKALL.</li><li>Select the lines and polylines that cross each other, then press Enter.</li><li>Each object is now split at every crossing, ready to trim or delete.</li></ol>
<p><strong>Make a clean symbol block</strong></p><ol><li>Draw the symbol.</li><li>Type BLKZERO and select it.</li><li>Pick the base point, or type N to name the block first. The block is on layer 0 with ByBlock color, so it takes the color of the layer you insert it on.</li></ol>
<p><strong>Join many short segments</strong></p><ol><li>Type MPJ.</li><li>Select everything. Chains whose ends touch become one polyline each.</li></ol>
<p class="lisp-h">Good uses</p><ul><li>Break crossing linework at every intersection so each piece can be trimmed or deleted.</li><li>Split an outline at its corners into separate edges.</li><li>Join hundreds of short segments into clean polylines in one pick.</li><li>Build a symbol as a block on layer 0 with ByBlock color in two clicks.</li><li>Explode a supplier block down to solid fills and lines only.</li></ul>
</details>

<details class="cad-more lisp-suite" id="easycreate"><summary>EASYCREATE <span class="lisp-sub">Geometry creation · 8 commands</span></summary>
<p>EASYCREATE draws repetitive construction linework from a couple of picks: cross-lines along a baseline, diagonal hatch marks, dashed copies of a line, and reverse curves.</p>
<p class="lisp-dl"><a href="/downloads/autolisp/EASYCREATE.zip" download>Download EASYCREATE (ZIP with guide)</a> · <a href="/downloads/autolisp/EASYCREATE.lsp" download>LSP only</a></p>
<ul><li>GDL, GORE and PLDASH each have a settings command. Their settings are also one keystroke away at the first prompt: G for GDL and GORE, S for PLDASH.</li><li>GDL and GORE repeat until you press Enter or Esc.</li><li>RCURVE uses the X axis of the current UCS as the starting tangent. Set the UCS first, for example with CPLAN.</li></ul>
<table class="dwtab lisp-table"><thead><tr><th scope="col">Command</th><th scope="col">Aliases</th><th scope="col">What it does</th></tr></thead><tbody>
<tr class="lisp-group"><th colspan="3" scope="rowgroup">Lines</th></tr>
<tr data-lisp-row><td><strong>GDL</strong></td><td></td><td>Places perpendicular cross-lines at set offsets along a two-point baseline, to the front, back or both, with optional markers at the picked points.</td></tr>
<tr data-lisp-row><td><strong>GDLCFG</strong></td><td></td><td>Sets GDL direction, count, spacing, cross-line length, colors and markers.</td></tr>
<tr data-lisp-row><td><strong>GORE</strong></td><td></td><td>Places diagonal marks at a set spacing along a two-point baseline, with a live preview. Marks can extend to the nearest edges.</td></tr>
<tr data-lisp-row><td><strong>GORECFG</strong></td><td></td><td>Sets mark angle, length, spacing, extension and the minimum extension kept.</td></tr>
<tr data-lisp-row><td><strong>PLDASH</strong></td><td></td><td>Cuts a polyline into separate dashes with a set dash and gap, centered on its length. The source is replaced.</td></tr>
<tr data-lisp-row><td><strong>PLDASHCFG</strong></td><td></td><td>Sets the dash and gap lengths.</td></tr>
<tr data-lisp-row><td><strong>DWY</strong></td><td></td><td>Matches pairs of parallel edge lines by direction and spacing, and draws an X between the opposite corners of each pair.</td></tr>
<tr class="lisp-group"><th colspan="3" scope="rowgroup">Curves</th></tr>
<tr data-lisp-row><td><strong>RCURVE</strong></td><td></td><td>Draws a symmetrical reverse curve (S-curve) between two picked points as one polyline. The start tangent is the current UCS X axis; the radius is calculated.</td></tr>
</tbody></table>
<p class="lisp-h">Examples</p>
<p><strong>Place cross-lines at a fixed spacing</strong></p><ol><li>Type GDLCFG and set the direction, count, spacing and length.</li><li>Type GDL and pick the start and end of the baseline. Repeat for other baselines, or press Enter to finish.</li></ol>
<p><strong>Draw a reverse curve</strong></p><ol><li>Set the UCS so its X axis runs along the starting tangent, for example with CPLAN.</li><li>Type RCURVE and pick the start and end points. The S-curve is drawn as one polyline and its radius is reported.</li></ol>
<p class="lisp-h">Good uses</p><ul><li>Lay out perpendicular cross-lines at fixed spacing along a corridor.</li><li>Hatch a painted median or island with diagonal marks that extend to its edges.</li><li>Cut a continuous line into evenly spaced dashes centered on its length.</li><li>Draw an S-curve between two offset tangents.</li><li>Flag every opening between pairs of edge lines with an X.</li></ul>
</details>

<details class="cad-more lisp-suite" id="easyanno"><summary>EASYANNO <span class="lisp-sub">Labels and dimensions · 12 commands</span></summary>
<p>EASYANNO places plan annotation that is tedious by hand: radius labels on every curve, tick marks at curve points, and dimensions with arrows or taper ratios.</p>
<p class="lisp-dl"><a href="/downloads/autolisp/EASYANNO.zip" download>Download EASYANNO (ZIP with guide)</a> · <a href="/downloads/autolisp/EASYANNO.lsp" download>LSP only</a></p>
<ul><li>Radius labels work on ARC objects and on the arc segments of polylines.</li><li>RADCFG sets the RADTAG filters (minimum and maximum radius, minimum arc length, radii to skip), placement and text style. Type S at the RADTAG prompt to open it.</li><li>RTLA and FREERTLA are a second labeling engine with fixed defaults and their own options menu.</li><li>RADTICK places ticks on a layer whose name contains -RAD if one exists; otherwise on the current layer.</li><li>New labels use the current text style unless you set another in the settings.</li></ul>
<table class="dwtab lisp-table"><thead><tr><th scope="col">Command</th><th scope="col">Aliases</th><th scope="col">What it does</th></tr></thead><tbody>
<tr class="lisp-group"><th colspan="3" scope="rowgroup">Radius labels</th></tr>
<tr data-lisp-row><td><strong>RADTAG</strong></td><td></td><td>Labels the radius of every arc and polyline arc segment in a selection, with filters, placement modes and overlap control from RADCFG.</td></tr>
<tr data-lisp-row><td><strong>RADPICK</strong></td><td></td><td>Labels one picked arc or arc segment. Placement settings apply; filters do not, so a pick always gets a label.</td></tr>
<tr data-lisp-row><td><strong>XRADPICK</strong></td><td></td><td>Like RADPICK, for an arc nested in a block or xref. Also works on top-level arcs.</td></tr>
<tr data-lisp-row><td><strong>RADLEN</strong></td><td></td><td>Reports arc lengths in a selection without labeling, to help choose a minimum length for RADTAG.</td></tr>
<tr data-lisp-row><td><strong>RADCFG</strong></td><td></td><td>Settings for RADTAG, RADPICK and XRADPICK.</td></tr>
<tr data-lisp-row><td><strong>RTLA</strong></td><td></td><td>A second radius labeler with built-in defaults and an options menu. Skips labels that would overlap within the same run.</td></tr>
<tr data-lisp-row><td><strong>FREERTLA</strong></td><td>FRTLA</td><td>Same as RTLA with overlap suppression turned off: every qualifying arc is labeled.</td></tr>
<tr data-lisp-row><td><strong>RADTICK</strong></td><td></td><td>Places a perpendicular tick at the start and end of every arc segment in a selection. Straight segments are not ticked.</td></tr>
<tr class="lisp-group"><th colspan="3" scope="rowgroup">Dimensions</th></tr>
<tr data-lisp-row><td><strong>DCOMBO</strong></td><td></td><td>Places an aligned dimension with end arrows, repeating until Enter. Type T at the first prompt for a taper dimension tagged with its ratio.</td></tr>
<tr data-lisp-row><td><strong>DARROW</strong></td><td></td><td>Same as DCOMBO without the taper option.</td></tr>
<tr data-lisp-row><td><strong>DTAPER</strong></td><td></td><td>Places one taper dimension directly.</td></tr>
<tr data-lisp-row><td><strong>DCCFG</strong></td><td></td><td>Sets the offset and taper tolerance for DCOMBO and DTAPER.</td></tr>
</tbody></table>
<p class="lisp-h">Examples</p>
<p><strong>Label every curve radius on a plan</strong></p><ol><li>Type RADLEN and select the linework to see the arc lengths.</li><li>Type RADCFG and set a minimum length so short arcs are skipped.</li><li>Type RADTAG and select the linework. Each qualifying arc is labeled.</li></ol>
<p><strong>Dimension a taper</strong></p><ol><li>Type DCOMBO, then T at the first prompt.</li><li>Pick the two points. The dimension is placed and tagged with its ratio.</li></ol>
<p class="lisp-h">Good uses</p><ul><li>Label every curb return radius on an intersection plan.</li><li>Find which arcs are long enough to label before running RADTAG, using RADLEN.</li><li>Mark the PC and PT of every curve along a polyline.</li><li>Dimension a taper and label it with its ratio.</li></ul>
</details>

<details class="cad-more lisp-suite" id="easyworkflow"><summary>EASYWORKFLOW <span class="lisp-sub">Workflow tools · 17 commands</span></summary>
<p>EASYWORKFLOW collects the housekeeping that surrounds drafting: keeping xrefs current, resetting the view, locking viewports, preparing sheets, exporting quantities, and reloading routines while you develop them.</p>
<p class="lisp-dl"><a href="/downloads/autolisp/EASYWORKFLOW.zip" download>Download EASYWORKFLOW (ZIP with guide)</a> · <a href="/downloads/autolisp/EASYWORKFLOW.lsp" download>LSP only</a></p>
<ul><li>XRL remembers a saved set of xrefs for each drawing in a small .xrl file beside the drawing. XRLCONFIG edits the set and the save-all option.</li><li>CLEANUP uses the layer tools in EASYLAYER. Load both files.</li><li>LISPY and PSCTB remember their settings per user.</li><li>QTYBASE writes an Excel workbook. Excel is used only to save the final .xlsx; without Excel the workbook is left as an .xml file that Excel opens directly.</li></ul>
<table class="dwtab lisp-table"><thead><tr><th scope="col">Command</th><th scope="col">Aliases</th><th scope="col">What it does</th></tr></thead><tbody>
<tr class="lisp-group"><th colspan="3" scope="rowgroup">Xrefs</th></tr>
<tr data-lisp-row><td><strong>XRL</strong></td><td></td><td>Reloads xrefs in the mode set in XRLCONFIG: Saved (the default) reloads the saved set, Select lets you pick from a numbered list, Quick reloads all. Open xref drawings with unsaved changes are saved first when save-all is on. If the saved set is empty, XRLCONFIG opens so you can build it.</td></tr>
<tr data-lisp-row><td><strong>XRLA</strong></td><td></td><td>Reloads every xref immediately. When save-all is on, every open drawing with unsaved changes is saved first.</td></tr>
<tr data-lisp-row><td><strong>XRLCONFIG</strong></td><td>XRLCFG</td><td>Sets the XRL mode (Quick, Select or Saved), adds or removes xrefs in the saved set, and turns save-all on or off. The saved set is stored in a .xrl file beside the drawing.</td></tr>
<tr class="lisp-group"><th colspan="3" scope="rowgroup">View and ucs</th></tr>
<tr data-lisp-row><td><strong>CPLAN</strong></td><td></td><td>Sets a UCS from an origin and X direction picked on screen, switches to plan view and keeps your zoom.</td></tr>
<tr data-lisp-row><td><strong>CWORLD</strong></td><td>CWCS</td><td>Returns to the World UCS and plan view without zooming far out.</td></tr>
<tr data-lisp-row><td><strong>BOXVIEW</strong></td><td></td><td>Pick a rectangular polyline. BOXVIEW aligns a UCS to its bottom edge, zooms to it, saves a named view with that UCS, and returns you to your previous view. Repeats until Enter. Type S for settings.</td></tr>
<tr class="lisp-group"><th colspan="3" scope="rowgroup">Viewports and sheets</th></tr>
<tr data-lisp-row><td><strong>VPL</strong></td><td></td><td>Locks one selected viewport.</td></tr>
<tr data-lisp-row><td><strong>VPU</strong></td><td></td><td>Unlocks one selected viewport.</td></tr>
<tr data-lisp-row><td><strong>VPLA</strong></td><td></td><td>Locks every viewport in the drawing and reports the count.</td></tr>
<tr data-lisp-row><td><strong>VPUA</strong></td><td></td><td>Unlocks every viewport in the drawing and reports the count.</td></tr>
<tr data-lisp-row><td><strong>PSCTB</strong></td><td></td><td>Assigns one plot style table to every layout, including Model. Remembers the last table used.</td></tr>
<tr data-lisp-row><td><strong>EXPLAYALL</strong></td><td>ELA</td><td>Exports each paper space layout to its own drawing in a Layouts folder beside the current drawing.</td></tr>
<tr data-lisp-row><td><strong>DSTTREE</strong></td><td></td><td>Reads a sheet set (.dst) and writes a text tree of its drawings with each sheet number and title. Read-only.</td></tr>
<tr class="lisp-group"><th colspan="3" scope="rowgroup">Drawing</th></tr>
<tr data-lisp-row><td><strong>CLEANUP</strong></td><td></td><td>One pass: saves open drawings (if save-all is on), reloads every xref, saves, consolidates layers (as LAYCLN), uppercases layer names, applies freeze and no-plot patterns, audits and purges. Reports everything it changed.</td></tr>
<tr data-lisp-row><td><strong>QTYBASE</strong></td><td></td><td>Writes an Excel workbook of raw totals by layer and object type: lengths, areas, block counts with attributes and dynamic states, text, multileaders, dimensions, and a content count across types.</td></tr>
<tr class="lisp-group"><th colspan="3" scope="rowgroup">Lisp</th></tr>
<tr data-lisp-row><td><strong>LISPY</strong></td><td>RELOADLISP</td><td>Loads every .lsp file in your folder saved within the last few hours, newest first, and lists each with its age.</td></tr>
<tr data-lisp-row><td><strong>LISPYCFG</strong></td><td></td><td>Sets the LISP folder, look-back hours, subfolder scanning, skipped folders, name filter and save-after-reload.</td></tr>
</tbody></table>
<p class="lisp-h">Examples</p>
<p><strong>Set up one-command xref reloads</strong></p><ol><li>Type XRLCONFIG, choose Set, and pick the xrefs you reload most.</li><li>From then on, type XRL. Those xrefs reload, after their open drawings are saved.</li></ol>
<p><strong>Start a quantity estimate</strong></p><ol><li>Type QTYBASE and press Enter to read all of model space.</li><li>Choose where to save the workbook.</li><li>Open it. Filter the SUMMARY tab by layer, or use LINEWORK, HATCHES and BLOCKS for detail.</li></ol>
<p><strong>Reload routines while you edit them</strong></p><ol><li>Type LISPYCFG, choose Folder, and pick any file in your LISP folder. Choose Done.</li><li>Edit and save a routine, then type LISPY. Every file saved in the last 12 hours reloads.</li></ol>
<p class="lisp-h">Good uses</p><ul><li>Reload just the xrefs you care about, after saving the drawings they come from.</li><li>Run one command at the end of the day to reload, consolidate layers, audit, purge and save.</li><li>Square the UCS and view to a sheet frame so you can draft along it, then save that as a named view.</li><li>Export a raw quantity workbook of every layer, block, hatch and text string as the start of a cost estimate.</li><li>Reload the routines you just edited without retyping paths in APPLOAD.</li></ul>
</details>

<h2 id="load">Load in AutoCAD</h2>

<details class="cad-more"><summary>Load a suite and keep it loaded</summary>

1. Download a suite above, or every suite together: <a href="/downloads/autolisp/AUTOLISP-ALL-SUITES.zip" download>all suites (ZIP)</a>.
2. Save the LSP file somewhere permanent.
3. Type APPLOAD, select the file and choose Load.
4. To load it in every drawing, choose Contents under Startup Suite in the same dialog and add the file.
5. Type the suite name, for example EASYSELECT, for its menu. Enter a number, a command or an alias.

Every command and alias is unique across the suites, so all eight can load together. CLEANUP in EASYWORKFLOW uses the layer engine in EASYLAYER; load both. Settings such as LAYCFG and LISPYCFG are saved per Windows user.

The suites need full AutoCAD for Windows; AutoCAD LT does not run Visual LISP. Try new commands on a copy of a drawing first, and save before anything that edits in bulk. Free to use, change and share, with no warranty.

</details>
