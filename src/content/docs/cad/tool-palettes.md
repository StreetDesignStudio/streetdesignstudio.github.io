---
title: Tool Palettes
description: AutoCAD tool palettes for every sign, pavement marking, signal and survey block library, with a picture and description on every tool.
tableOfContents: false
---

<p class="landing-lede">Every block in the sign, pavement marking, signal and survey libraries on one set of AutoCAD tool palettes. Each tool shows the block's picture and its description, and inserts the block from its library drawing.</p>

<h2 id="download">1 · Download</h2>

The ZIP holds the six library drawings and their palettes in one folder, written for <code>{{FOLDER}}</code>. Unzip it into <code>C:\CAD</code>.

<!-- tool-palettes:start -->
<!-- tool-palettes:end -->

<!-- block-catalog:start -->
<!-- block-catalog:end -->

<h2 id="setup">2 · Load the Palettes in AutoCAD</h2>

1. Open **Options**, **Files**, **Tool Palettes File Locations**, and add <code>{{FOLDER}}\TOOL-PALETTES</code>.
2. Open the **Tool Palettes** window (Ctrl+3). Right-click its title bar, choose **Customize Palettes**, then **Import**, and pick <code>BLOCK-LIBRARIES-GROUPS.xpg</code> from the TOOL-PALETTES folder.
3. Pick a palette group from the title bar menu: Signs, Pavement Markings, Signals and Lighting, or Survey and Base Map.
4. Click or drag a tool to insert its block. Pavement marking, signal and survey tools ask for a rotation.

Signs are true size in inches. Pavement markings are true size in feet. Caltrans ES-1 symbols are drawn at plotted size in inches, so set the tool scale to the drawing scale (40 at 1" = 40').

<h2 id="folder">3 · Keep the Libraries in Another Folder</h2>

AutoCAD stores the full path of the library drawing in every tool. If the libraries live somewhere else, such as a shared drive, type that folder and download palettes written for it. Then put the six library drawings in that folder and the TOOL-PALETTES folder inside it.

<form class="tp-folder" data-tool-palettes data-folder="{{FOLDER}}" data-source="/downloads/cad-tools/TOOL-PALETTES-ONLY.zip">
<label for="tp-folder">Library folder</label>
<input id="tp-folder" name="folder" type="text" value="{{FOLDER}}" spellcheck="false" autocomplete="off">
<button type="submit">Download palettes for this folder</button>
<p data-tp-status role="status" aria-live="polite"></p>
</form>

<script src="/vendor/atlas/fflate.js" defer></script>
<script src="/js/tool-palettes.js" defer></script>
