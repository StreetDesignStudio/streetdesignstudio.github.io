/**
 * Unified, Uncluttered Imagery & Citywide Arterial Controls for /map/ (Standalone — Zero AI).
 *
 * Keeps the default map view clean and sparse while providing:
 *   1. Auto-selected best public imagery for current viewport (from /data/imagery-registry.json)
 *      with visible acquisition date, native GSD, and max meaningful zoom.
 *   2. Citywide Los Angeles Arterial Network overlay (1,496.99 mi / 16,257 segments) with
 *      clean QA / facility filters.
 *   3. Collapsible "Advanced Imagery & QA Tools" drawer (closed by default):
 *      - Manual imagery picker (Current + Local 4-in/1-ft + Historical Wayback & LARIAC)
 *      - Task priority selector (Striping | Curbs | Historical | Overview)
 *      - Imagery opacity slider & Side-by-Side / Blend comparison overlay
 *      - Citywide coverage mileage accounting + standalone GeoJSON / Dual-CRS CSV export
 */
import {
  bestSourceForPoint,
  formatSourceMeta,
  getSourceById,
  historicalSourcesForPoint,
  loadImageryRegistry,
  maplibreTileTemplate,
  sourcesForPoint,
} from './imagery-registry.js';
import {createProjector} from './cad-geometry.js';
import {formatRuleSummaryLine, loadRepresentationRules} from './representation-rules.js';

const COMPARE_SOURCE_ID = 'sds-imagery-compare';
const COMPARE_LAYER_ID = 'sds-imagery-compare-layer';
const ARTERIAL_SOURCE_ID = 'sds-la-arterials-network';
const ARTERIAL_LAYER_ID = 'sds-la-arterials-line';

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function createImageryAndCitywidePanel(ctx, opts = {}) {
  const {map, root, siteURL} = ctx;
  const setBasemap = opts.setBasemap;
  let registry = null;
  let repRules = null;
  let arterialData = null;
  let coverageReport = null;
  let activeSourceId = 'esri_world_imagery';
  let activeTask = 'striping';
  let compareSourceId = '';
  let imageryOpacity = 1.0;
  let compareOpacity = 0.0;
  let arterialsVisible = false;
  let arterialFilter = 'all';

  try {
    [registry, repRules] = await Promise.all([
      loadImageryRegistry(),
      loadRepresentationRules(siteURL),
    ]);
  } catch (err) {
    console.warn('Imagery / representation registry unavailable:', err);
  }

  // Mount cleanly inside the collapsible left Layers sidebar (#panel) so expanding drawers never shifts the map canvas
  const basemapSelect = root.querySelector('#atlas-basemap');
  /* Imagery notes, coverage figures and QA tools sit in small print under the map, not in the layer panel. */
  let mountHost = root.querySelector('#map-imagery-notes');
  if (!mountHost) {
    mountHost = document.createElement('details');
    mountHost.id = 'map-imagery-notes'; mountHost.className = 'um-layer-sources';
    mountHost.innerHTML = '<summary>Imagery, coverage and QA tools</summary>';
    (root.querySelector('.um-footer') || root.lastElementChild).before(mountHost);
  }

  const wrap = document.createElement('div');
  wrap.className = 'sds-imagery-panel';
  wrap.id = 'sds-imagery-panel';
  wrap.style.cssText = 'margin-top:6px;max-width:26rem;';
  wrap.innerHTML = `
    <div class="sds-img-meta-line" id="sds-img-meta" style="font-size:11px;color:#475569;line-height:1.35;">
      Imagery registry ready · Auto-detects SoCal public ortho
    </div>
    <div style="display:flex;gap:6px;align-items:center;margin-top:8px;flex-wrap:wrap;">
      <label style="display:inline-flex;align-items:center;gap:5px;font-size:12px;font-weight:600;cursor:pointer;">
        <input type="checkbox" id="sds-la-arterials-toggle" />
        <span id="sds-la-arterials-label">LA City Arterials &amp; Collectors</span>
      </label>
    </div>
    <details id="sds-advanced-imagery-drawer" style="margin-top:8px;border:1px solid #e2e8f0;border-radius:8px;padding:6px 8px;background:#f8fafc;">
      <summary style="font-size:12px;font-weight:600;color:#0f172a;cursor:pointer;user-select:none;">
        Advanced Imagery, Historical &amp; QA Tools
      </summary>
      <div style="display:flex;flex-direction:column;gap:8px;margin-top:8px;font-size:12px;">
        <label style="display:flex;flex-direction:column;gap:3px;">
          <span style="color:#475569;font-weight:600;">Task priority (auto-select)</span>
          <select id="sds-img-task" style="padding:4px 6px;border:1px solid #cbd5e1;border-radius:6px;font-size:12px;">
            <option value="striping">Striping &amp; Lane Markings (Z20 Current)</option>
            <option value="curbs">Curbs &amp; Sidewalks (4-in Leaf-Off Ortho)</option>
            <option value="historical">Historical Archive Comparison</option>
            <option value="overview">Wide Area Overview (Federal Public Domain)</option>
          </select>
        </label>
        <label style="display:flex;flex-direction:column;gap:3px;">
          <span style="color:#475569;font-weight:600;">Aerial source for current area</span>
          <select id="sds-img-source" style="padding:4px 6px;border:1px solid #cbd5e1;border-radius:6px;font-size:12px;"></select>
        </label>
        <label style="display:flex;flex-direction:column;gap:3px;">
          <span style="color:#475569;font-weight:600;">Primary imagery opacity: <strong id="sds-img-opacity-val">100%</strong></span>
          <input type="range" id="sds-img-opacity" min="15" max="100" value="100" />
        </label>
        <label style="display:flex;flex-direction:column;gap:3px;">
          <span style="color:#475569;font-weight:600;">Historical / Comparison overlay</span>
          <select id="sds-img-compare" style="padding:4px 6px;border:1px solid #cbd5e1;border-radius:6px;font-size:12px;">
            <option value="">Off (Single imagery layer)</option>
          </select>
        </label>
        <label id="sds-compare-opacity-wrap" style="display:none;flex-direction:column;gap:3px;">
          <span style="color:#475569;font-weight:600;">Comparison blend: <strong id="sds-compare-opacity-val">50%</strong></span>
          <input type="range" id="sds-compare-opacity" min="0" max="100" value="50" />
        </label>
        <label style="display:flex;flex-direction:column;gap:3px;">
          <span style="color:#475569;font-weight:600;">Roadway network filter</span>
          <select id="sds-arterial-filter" style="padding:4px 6px;border:1px solid #cbd5e1;border-radius:6px;font-size:12px;">
            <option value="all">Entire City of LA (Arterials + Collectors + Local)</option>
            <option value="arterials">Arterials Only (Blvd I/II, Ave I–III, SR)</option>
            <option value="collectors">Collectors Only (Collector / Ind / Hillside)</option>
            <option value="locals">Local Roadways Only (Residential / Hillside / Ind Local)</option>
            <option value="verified">Aerial-Verified Segments</option>
            <option value="bike">Existing Bikeways</option>
            <option value="bus">Bus Priority Lanes</option>
            <option value="state">Caltrans State Surface Arterials</option>
          </select>
        </label>
        <div id="sds-rep-rules-badge" style="font-size:10.5px;color:#0f766e;background:#f0fdfa;border:1px solid #99f6e4;border-radius:6px;padding:5px 6px;line-height:1.35;">
          ${esc(formatRuleSummaryLine(repRules))}
        </div>
        <div id="sds-citywide-stats" style="font-size:11px;color:#334155;background:#fff;border:1px solid #e2e8f0;border-radius:6px;padding:6px;line-height:1.4;">
          Loading Citywide LA coverage &amp; 3-Pillar QA summary…
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <button type="button" id="sds-export-view-geojson" style="flex:1;padding:5px 8px;border:1px solid #0f766e;background:#0f766e;color:#fff;border-radius:6px;font-size:11px;font-weight:600;cursor:pointer;">Export View GeoJSON</button>
          <button type="button" id="sds-export-view-csv" style="flex:1;padding:5px 8px;border:1px solid #334155;background:#fff;color:#0f172a;border-radius:6px;font-size:11px;font-weight:600;cursor:pointer;">Export Dual-CRS CSV</button>
        </div>
      </div>
    </details>
  `;
  if (mountHost) {
    mountHost.append(wrap);
  }

  const metaEl = wrap.querySelector('#sds-img-meta');
  const taskEl = wrap.querySelector('#sds-img-task');
  const srcEl = wrap.querySelector('#sds-img-source');
  const opEl = wrap.querySelector('#sds-img-opacity');
  const opValEl = wrap.querySelector('#sds-img-opacity-val');
  const cmpEl = wrap.querySelector('#sds-img-compare');
  const cmpWrap = wrap.querySelector('#sds-compare-opacity-wrap');
  const cmpOpEl = wrap.querySelector('#sds-compare-opacity');
  const cmpOpValEl = wrap.querySelector('#sds-compare-opacity-val');
  const artToggle = wrap.querySelector('#sds-la-arterials-toggle');
  const artFilterEl = wrap.querySelector('#sds-arterial-filter');
  const statsEl = wrap.querySelector('#sds-citywide-stats');

  function getActiveSourceObj() {
    if (!registry) return null;
    return getSourceById(registry, activeSourceId) || bestSourceForPoint(registry, map.getCenter().lng, map.getCenter().lat, activeTask);
  }

  function refreshSourceListsForViewport() {
    if (!registry || !map) return;
    const c = map.getCenter();
    const avail = sourcesForPoint(registry, c.lng, c.lat, {task: activeTask, includeHistorical: true, browserOnly: true});
    const prev = srcEl.value || activeSourceId;
    srcEl.innerHTML = '';
    for (const s of avail) {
      const opt = document.createElement('option');
      opt.value = s.id;
      opt.textContent = `${s.short_name || s.name} (${s.acquisition_year || 'Current'} · ${s.native_gsd_ft} ft)`;
      srcEl.append(opt);
    }
    if (avail.some((s) => s.id === prev)) {
      srcEl.value = prev;
      activeSourceId = prev;
    } else if (avail[0]) {
      srcEl.value = avail[0].id;
      activeSourceId = avail[0].id;
    }

    const hist = historicalSourcesForPoint(registry, c.lng, c.lat);
    const prevCmp = cmpEl.value || compareSourceId;
    cmpEl.innerHTML = '<option value="">Off (Single imagery layer)</option>';
    for (const s of hist) {
      const opt = document.createElement('option');
      opt.value = s.id;
      opt.textContent = `${s.short_name || s.name} (${s.acquisition_date || s.acquisition_year})`;
      cmpEl.append(opt);
    }
    if (hist.some((s) => s.id === prevCmp)) cmpEl.value = prevCmp;

    const chosen = getActiveSourceObj();
    if (metaEl && chosen) {
      metaEl.textContent = formatSourceMeta(chosen);
      metaEl.title = `${chosen.name} — ${chosen.licensing || chosen.attribution || ''}`;
    }
  }

  function applyPrimaryImagery() {
    const src = getActiveSourceObj();
    if (!src || !map) return;
    const tileUrl = maplibreTileTemplate(src);
    if (!tileUrl) return;
    const layerId = 'sss-base-aerial';
    const beforeId = map.getLayer('atlas-land-fill') ? 'atlas-land-fill' : 'sss-basemap-anchor';
    if (map.getLayer(layerId) && map.removeLayer) map.removeLayer(layerId);
    if (map.getSource(layerId) && map.removeSource) map.removeSource(layerId);
    map.addSource(layerId, {
      type: 'raster',
      tiles: [tileUrl],
      tileSize: 256,
      maxzoom: Math.min(20, Number(src.max_meaningful_zoom || 19)),
      attribution: src.attribution || src.provider || 'Public Imagery',
    });
    map.addLayer(
      {
        id: layerId,
        type: 'raster',
        source: layerId,
        layout: {visibility: 'visible'},
        paint: {'raster-opacity': imageryOpacity},
      },
      beforeId
    );
    if (basemapSelect) basemapSelect.value = 'aerial';
    if (map.getLayer('atlas-land-fill')) map.setLayoutProperty('atlas-land-fill', 'visibility', 'none');
    if (map.getLayer('atlas-city-fill')) map.setPaintProperty('atlas-city-fill', 'fill-opacity', 0.04);
    if (metaEl) metaEl.textContent = formatSourceMeta(src);
  }

  function applyCompareImagery() {
    if (!map) return;
    if (map.getLayer(COMPARE_LAYER_ID) && map.removeLayer) map.removeLayer(COMPARE_LAYER_ID);
    if (map.getSource(COMPARE_SOURCE_ID) && map.removeSource) map.removeSource(COMPARE_SOURCE_ID);
    if (!compareSourceId || !registry) {
      cmpWrap.style.display = 'none';
      return;
    }
    const src = getSourceById(registry, compareSourceId);
    const tileUrl = maplibreTileTemplate(src);
    if (!src || !tileUrl) {
      cmpWrap.style.display = 'none';
      return;
    }
    cmpWrap.style.display = 'flex';
    const beforeId = map.getLayer('atlas-land-fill') ? 'atlas-land-fill' : 'sss-basemap-anchor';
    map.addSource(COMPARE_SOURCE_ID, {
      type: 'raster',
      tiles: [tileUrl],
      tileSize: 256,
      maxzoom: Math.min(20, Number(src.max_meaningful_zoom || 19)),
      attribution: src.attribution || src.provider || 'Historical Imagery',
    });
    map.addLayer(
      {
        id: COMPARE_LAYER_ID,
        type: 'raster',
        source: COMPARE_SOURCE_ID,
        paint: {'raster-opacity': compareOpacity},
      },
      beforeId
    );
  }

  async function ensureArterialsLoaded() {
    if (!arterialData) {
      const resp = await fetch(siteURL('data/map-extracted-db/arterial-network.geojson'));
      if (resp.ok) arterialData = await resp.json();
    }
    if (!arterialData || !map) return;
    if (!map.getSource(ARTERIAL_SOURCE_ID)) {
      map.addSource(ARTERIAL_SOURCE_ID, {type: 'geojson', data: arterialData});
      map.addLayer(
        {
          id: ARTERIAL_LAYER_ID,
          type: 'line',
          source: ARTERIAL_SOURCE_ID,
          layout: {visibility: 'none', 'line-cap': 'round', 'line-join': 'round'},
          paint: {
            'line-color': [
              'case',
              ['==', ['get', 'u'], 1], '#dc2626',
              ['==', ['get', 'b'], 1], '#059669',
              ['==', ['get', 'sr'], 1], '#7c3aed',
              ['==', ['get', 'fc'], 'L'], '#64748b',
              ['==', ['get', 'fc'], 'C'], '#6366f1',
              ['==', ['get', 'q'], 1], '#0284c7',
              '#d97706',
            ],
            'line-width': [
              'interpolate', ['linear'], ['zoom'],
              9, ['case', ['==', ['get', 'fc'], 'L'], 0.45, ['==', ['get', 'fc'], 'C'], 0.9, 1.3],
              13, ['case', ['==', ['get', 'fc'], 'L'], 1.1, ['==', ['get', 'fc'], 'C'], 1.8, 2.5],
              17, ['case', ['==', ['get', 'fc'], 'L'], 2.4, ['==', ['get', 'fc'], 'C'], 3.6, 4.8],
            ],
            'line-opacity': ['case', ['==', ['get', 'fc'], 'L'], 0.62, 0.86],
          },
        },
        map.getLayer('sds-verified-db-dots') ? 'sds-verified-db-dots' : undefined
      );
    }
  }

  function applyArterialFilter() {
    if (!map || !map.getLayer(ARTERIAL_LAYER_ID)) return;
    map.setLayoutProperty(ARTERIAL_LAYER_ID, 'visibility', arterialsVisible ? 'visible' : 'none');
    let flt = null;
    if (arterialFilter === 'arterials') flt = ['in', ['get', 'fc'], ['literal', ['A', 'S']]];
    else if (arterialFilter === 'collectors') flt = ['==', ['get', 'fc'], 'C'];
    else if (arterialFilter === 'locals') flt = ['==', ['get', 'fc'], 'L'];
    else if (arterialFilter === 'verified') flt = ['==', ['get', 'q'], 1];
    else if (arterialFilter === 'bike') flt = ['==', ['get', 'b'], 1];
    else if (arterialFilter === 'bus') flt = ['==', ['get', 'u'], 1];
    else if (arterialFilter === 'state') flt = ['==', ['get', 'sr'], 1];
    map.setFilter(ARTERIAL_LAYER_ID, flt);
  }

  async function loadCoverageSummary() {
    try {
      const r = await fetch(siteURL('data/map-extracted-db/citywide-coverage-report.json'), {cache: 'no-cache'});
      if (!r.ok) return;
      coverageReport = await r.json();
      const cov = coverageReport.coverage_accounting_miles || {};
      const ix = coverageReport.intersections_summary || {};
      const qa3 = coverageReport.three_pillar_qa || null;
      const lblEl = wrap.querySelector('#sds-la-arterials-label');
      if (lblEl && cov.total_target_network_miles) {
        const scopeLbl = cov.local_miles ? 'LA City Full Roadway Network' : 'LA City Arterials & Collectors';
        lblEl.textContent = `${scopeLbl} (${Math.round(cov.total_target_network_miles).toLocaleString()} mi)`;
      } else if (lblEl && cov.total_target_arterial_miles) {
        lblEl.textContent = `LA City Arterials (${Math.round(cov.total_target_arterial_miles).toLocaleString()} mi)`;
      }
      if (statsEl) {
        const netMi = cov.total_target_network_miles ?? cov.total_target_arterial_miles;
        const netSegs = cov.total_target_network_segments ?? cov.total_target_arterial_segments;
        const artMi = cov.arterial_miles ?? cov.total_target_arterial_miles;
        const colMi = cov.collector_miles ?? 0;
        const locMi = cov.local_miles ?? 0;
        const qaLine = qa3
          ? `<br><strong>3-Pillar QA:</strong> Collect ${esc(qa3.collection_qa?.status)} · Interpret ${esc(qa3.interpretation_qa?.status)} · Represent ${esc(qa3.representation_qa?.status)}` +
            `<br><span style="font-size:10px;color:#64748b;">Note: Aerial &amp; LA GIS coverage ≠ complete street-level sign/signal-head inventory.</span>`
          : '';
        statsEl.innerHTML =
          `<strong>${locMi ? 'City of LA Complete Roadway Network' : 'City of LA Arterial &amp; Collector Network'}</strong><br>` +
          `Total Network: <strong>${esc(netMi)} mi</strong> (${esc(netSegs)} segs)<br>` +
          (colMi ? `Arterials: <strong>${esc(artMi)} mi</strong> · Collectors: <strong>${esc(colMi)} mi</strong>` + (locMi ? ` · Local: <strong>${esc(locMi)} mi</strong>` : '') + `<br>` : '') +
          `Aerial Scanned: <strong>${esc(cov.miles_stage_b_z20_aerial_cv_processed)} mi</strong> (${esc(cov.z20_aerial_cv_coverage_pct)}%)<br>` +
          `LA BOE Curb Widths: <strong>${esc(cov.curb_width_coverage_pct)}%</strong> · Intersections: <strong>${esc(ix.total_arterial_intersections)}</strong>` +
          qaLine;
      }
    } catch {
      if (statsEl) statsEl.textContent = 'Citywide coverage ledger ready after Stage C export.';
    }
  }

  function downloadBlob(content, filename, mime) {
    const url = URL.createObjectURL(new Blob([content], {type: mime}));
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function getFeaturesInCurrentViewport() {
    if (!map) return [];
    const b = map.getBounds();
    const w = b.getWest(), s = b.getSouth(), e = b.getEast(), n = b.getNorth();
    const out = [];
    if (arterialData?.features) {
      for (const f of arterialData.features) {
        const c = f.geometry?.type === 'LineString' ? f.geometry.coordinates[0] : f.geometry?.coordinates?.[0]?.[0];
        if (c && c[0] >= w && c[0] <= e && c[1] >= s && c[1] <= n) out.push(f);
      }
    }
    return out;
  }

  wrap.querySelector('#sds-export-view-geojson').onclick = async () => {
    await ensureArterialsLoaded();
    const feats = getFeaturesInCurrentViewport();
    const fc = {
      type: 'FeatureCollection',
      crs_note: 'WGS84 (EPSG:4326)',
      exported_at: new Date().toISOString(),
      feature_count: feats.length,
      features: feats,
    };
    downloadBlob(JSON.stringify(fc, null, 2), 'sds-la-arterials-view.geojson', 'application/geo+json');
  };

  wrap.querySelector('#sds-export-view-csv').onclick = async () => {
    await ensureArterialsLoaded();
    const feats = getFeaturesInCurrentViewport();
    const proj = createProjector('EPSG:2229');
    const lines = ['street,designation,region,length_mi,curb_width_ft,fused_lanes,bike_lane,bus_lane,aerial_verified,lon,lat,easting_ft_2229,northing_ft_2229'];
    for (const f of feats) {
      const p = f.properties || {};
      const c = f.geometry?.type === 'LineString' ? f.geometry.coordinates[0] : f.geometry?.coordinates?.[0]?.[0];
      if (!c) continue;
      let ex = '', ny = '';
      try {
        const [e2, n2] = proj([c[0], c[1]]);
        ex = e2.toFixed(2);
        ny = n2.toFixed(2);
      } catch {}
      lines.push(
        [
          `"${String(p.s || '').replace(/"/g, '""')}"`,
          `"${String(p.d || '').replace(/"/g, '""')}"`,
          `"${String(p.r || '').replace(/"/g, '""')}"`,
          p.m ?? '',
          p.w ?? '',
          p.l ?? '',
          p.b ?? 0,
          p.u ?? 0,
          p.q ?? 0,
          c[0].toFixed(6),
          c[1].toFixed(6),
          ex,
          ny,
        ].join(',')
      );
    }
    downloadBlob(lines.join('\n') + '\n', 'sds-la-arterials-view-dual-crs.csv', 'text/csv');
  };

  taskEl.onchange = () => {
    activeTask = taskEl.value;
    refreshSourceListsForViewport();
    const best = bestSourceForPoint(registry, map.getCenter().lng, map.getCenter().lat, activeTask);
    if (best) {
      activeSourceId = best.id;
      srcEl.value = best.id;
      applyPrimaryImagery();
    }
  };

  srcEl.onchange = () => {
    activeSourceId = srcEl.value;
    applyPrimaryImagery();
  };

  opEl.oninput = () => {
    imageryOpacity = Number(opEl.value) / 100;
    opValEl.textContent = `${opEl.value}%`;
    if (map.getLayer('sss-base-aerial')) {
      map.setPaintProperty('sss-base-aerial', 'raster-opacity', imageryOpacity);
    }
  };

  cmpEl.onchange = () => {
    compareSourceId = cmpEl.value;
    compareOpacity = compareSourceId ? Number(cmpOpEl.value) / 100 : 0;
    applyCompareImagery();
  };

  cmpOpEl.oninput = () => {
    compareOpacity = Number(cmpOpEl.value) / 100;
    cmpOpValEl.textContent = `${cmpOpEl.value}%`;
    if (map.getLayer(COMPARE_LAYER_ID)) {
      map.setPaintProperty(COMPARE_LAYER_ID, 'raster-opacity', compareOpacity);
    }
  };

  artToggle.onchange = async () => {
    arterialsVisible = artToggle.checked;
    if (arterialsVisible) await ensureArterialsLoaded();
    applyArterialFilter();
  };

  artFilterEl.onchange = async () => {
    arterialFilter = artFilterEl.value;
    if (!arterialsVisible) {
      arterialsVisible = true;
      artToggle.checked = true;
      await ensureArterialsLoaded();
    }
    applyArterialFilter();
  };

  const onMoveEnd = () => refreshSourceListsForViewport();
  map.on('moveend', onMoveEnd);
  refreshSourceListsForViewport();
  loadCoverageSummary();

  return {
    getRegistry: () => registry,
    getActiveSource: () => getActiveSourceObj(),
    applyPrimaryImagery,
    setArterialsVisible: async (vis) => {
      arterialsVisible = Boolean(vis);
      artToggle.checked = arterialsVisible;
      if (arterialsVisible) await ensureArterialsLoaded();
      applyArterialFilter();
    },
    destroy() {
      map.off('moveend', onMoveEnd);
      wrap.remove();
    },
  };
}
