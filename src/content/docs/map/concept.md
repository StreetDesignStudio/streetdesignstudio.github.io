---
title: Street concept sketch export
description: Export drawn map geometry and its source properties as GeoJSON or a portable concept JSON file.
tableOfContents: false
---

<p class="landing-lede">Carry a map sketch into your next project. Draw geometry on the map, then export its coordinates, feature IDs and source properties here.</p>

<p><a href="/SoCal-Super-Standards/map/">← Return to the map</a></p>

<section class="concept-export not-content" data-concept-export aria-label="Street concept export">
  <div class="concept-actions">
    <button type="button" class="ai-btn" data-concept-load>Load saved map sketch</button>
    <label class="concept-file">Import GeoJSON or concept JSON <input type="file" accept=".json,.geojson,application/json,application/geo+json" data-concept-file></label>
  </div>
  <label class="concept-name">Sketch name <input type="text" value="Street concept sketch" maxlength="120" data-concept-name></label>
  <p role="status" aria-live="polite" data-concept-status>Loading saved map geometry…</p>
  <div class="concept-summary">
    <div><strong data-concept-count>0</strong><span data-concept-count-label>features</span></div>
    <div><strong data-concept-vertices>0</strong><span>coordinate positions</span></div>
    <div><strong data-concept-length>0</strong><span>approximate horizontal feet</span></div>
  </div>
  <p><small>Bounds, west/south/east/north: <span data-concept-bounds>No geometry</span></small></p>
  <div class="concept-actions">
    <button type="button" class="ai-btn" data-concept-geojson disabled>Download GeoJSON</button>
    <button type="button" class="ai-btn" data-concept-project disabled>Download concept JSON</button>
  </div>
  <div class="concept-table"><table><thead><tr><th>Feature</th><th>Geometry</th><th>Positions</th><th>Length / perimeter (ft)</th></tr></thead><tbody data-concept-rows></tbody></table></div>
</section>

## What the files contain

**GeoJSON** preserves the drawn features in WGS84 longitude/latitude coordinates, with their IDs and properties. **Concept JSON** adds the sketch name, export timestamp, geometry summary and measurement method in a portable project envelope.

Lengths are horizontal spherical estimates in international feet. Polygon measurements include the perimeter of every ring. The export keeps the drawn geometry as supplied; lane dimensions, offsets, curve fitting and design treatments can be added in a later project.

The sketch stays in your browser. Imports and exports on this page do not call a map provider or upload geometry.

<script type="module" src="/SoCal-Super-Standards/js/map/concept-export.js"></script>
<style>
  .concept-export { display: grid; gap: 1rem; min-width: 0; border: 1px solid var(--sl-color-gray-5); border-radius: .7rem; padding: 1.1rem; }
  .concept-export, .concept-export * { box-sizing: border-box; }
  .concept-export > * { min-width: 0; margin: 0; }
  .concept-actions { display: flex; align-items: center; flex-wrap: wrap; gap: .75rem; }
  .concept-actions > *, .concept-summary > * { margin: 0; }
  .concept-file, .concept-name { display: grid; gap: .35rem; min-width: 0; font-size: .95rem; }
  .concept-name input { width: min(100%, 36rem); box-sizing: border-box; padding: .55rem; border: 1px solid var(--sl-color-gray-4); border-radius: .3rem; background: var(--sl-color-bg); color: var(--sl-color-text); }
  .concept-file input { max-width: 100%; }
  .concept-summary { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: .7rem; }
  .concept-summary div { background: var(--sl-color-gray-6); padding: .8rem; border-radius: .4rem; }
  .concept-summary strong { display: block; font-size: 1.4rem; }
  .concept-summary span { font-size: .85rem; }
  .concept-table { min-width: 0; overflow-x: auto; font-size: .9rem; }
  .concept-table table { display: table; width: 100%; margin: 0; border-collapse: collapse; table-layout: fixed; }
  .concept-table th, .concept-table td { padding: .5rem .6rem; border-bottom: 1px solid var(--sl-color-gray-5); vertical-align: middle; text-align: left; line-height: 1.4; white-space: normal; overflow-wrap: anywhere; }
  .concept-table th { background: var(--fp-emerald, #00574A); color: #fff; font-weight: 600; }
  .concept-table th:nth-child(1) { width: 24%; }
  .concept-table th:nth-child(2) { width: 25%; }
  .concept-table th:nth-child(3) { width: 20%; }
  .concept-table th:nth-child(4) { width: 31%; }
  [data-concept-status][data-error="true"] { color: var(--sl-color-red-high); }
  .concept-export button:disabled { opacity: .5; cursor: not-allowed; }
  @media (max-width: 30rem) {
    .concept-table { font-size: .75rem; }
    .concept-table th, .concept-table td { padding: .45rem .35rem; }
  }
</style>
