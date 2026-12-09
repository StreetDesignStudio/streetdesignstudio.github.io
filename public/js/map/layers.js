/* Data layers (volumes, turning counts, speeds, walk and bike, intersection control, transit, parking), built from
   data/layers.json and data/layers/index.json. A layer added to the registry shows up here with no code change.
   Sources load only when a layer is first turned on. */
import {safeHTTPURL,featureSelection,streetStyleLayers,activeStreetLayers} from './data-utils.js?v=20261209e';
import {recognizeStreetCatalog,snapshotStreetTile} from './cad-source-snapshots.js';
import {matchCadSymbol} from './cad-symbols.js';
import {SYMBOLS,DATA_SYMBOLS,DATA_FACING} from './presentation.js?v=20261209e';
import {dataCard,dataSourceLine,kindName} from './selection-card.js?v=20261209e';
export async function createDataLayers(ctx) {
  const {map, root}=ctx;
  const ownedEvents=[]; const listen=(...args)=>{map.on(...args);ownedEvents.push(args);};
  let restoring=false, hoverTimer;
  const empty={type:'FeatureCollection',features:[]};
  const $ = s => root.querySelector(s), esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
  const V = '?v=' + (ctx.dataVersion || 1);
  let REG = null, IDX = {}, SINCE_Y = 2021, catalogSource = 'live', exportEdition=null; const SPEC = {}, IDS = {}, BASEF = {}, HIDDEN = {};
  const tpl = (t, p) => String(t || '').replace(/\{(\w+)\}/g, (_, k) => p[k] ?? '').replace(/\s+/g, ' ').replace(/^\s*(and|at|to)\s+|\s+(and|at|to)\s*$/g, '').trim();
  const fmt = (v, f) => v === undefined || v === null || v === '' ? null : f === 'num' ? Number(v).toLocaleString() : f === 'mph' ? `${v} mph` : f === 'money' ? `$${Number(v).toFixed(2)}`
    : f === 'date' && +v > 1e11 ? new Date(+v).toISOString().slice(0, 10) : String(v);
  const isOn = id => root.querySelector(`[data-dl="${id}"]`)?.classList.contains('on');
  const ready = l => (IDX[l.id] || {}).count > 0 && (IDX[l.id] || {}).tiles;

  async function init() {
    const get = (u, d) => fetch(ctx.dataURL(u) + V,{signal:AbortSignal.timeout(20000)}).then(r => r.ok ? r.json() : d).catch(() => d);
    const validRegistry = value => !!value && Array.isArray(value.layers) && value.layers.length > 0 && Array.isArray(value.groups) && typeof value.since === 'string';
    const validIndex = value => !!value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length > 0;
    let displayPolicy;
    [REG, IDX, displayPolicy] = await Promise.all([get('data/layers.json', null), get('data/layers/index.json', {}), get(ctx.siteURL('js/map/display-policy.json'), null)]);
    if (!validRegistry(REG) || !validIndex(IDX)) {
      const saved = await get(ctx.siteURL('data/street-layer-snapshot.json'), null);
      if (validRegistry(saved?.registry) && validIndex(saved?.index)) {
        REG = saved.registry; IDX = saved.index; catalogSource = 'snapshot';
      } else { REG = null; IDX = {}; catalogSource = 'unavailable'; }
    }
    if (REG) {
      try { REG = {...REG, layers:activeStreetLayers(REG, displayPolicy)}; }
      catch { REG = null; catalogSource = 'unavailable'; }
    }
    if (!REG) { $('#data-groups').textContent='Street inventory catalog unavailable. Retry this page or use Sources and downloads.'; return; }
    exportEdition=await recognizeStreetCatalog(IDX);
    SINCE_Y = +REG.since.slice(0, 4);
    const box = $('#data-groups'); if (!box) return;
    for (const l of REG.layers) SPEC[l.id] = l;
    // Streamline & reorder groups by transportation engineering relevance (Signals -> Speeds -> Counts -> Inventory -> Other)
    const REL_ORDER = ['signals', 'speeds', 'volumes', 'tmc', 'active', 'inventory', 'curb', 'parking', 'transit'];
    const relRank = gid => { const i = REL_ORDER.indexOf(gid); return i >= 0 ? i : 99; };
    const groups = REG.groups
      .map(g => ({g, ls: REG.layers.filter(l => l.group === g.id && ready(l))}))
      .filter(x => x.ls.length)
      .sort((a, b) => relRank(a.g.id) - relRank(b.g.id));
    $('#views').innerHTML = groups.map(({g, ls}) => `<button data-view="${g.id}" ${ls.some(ready) ? '' : 'disabled'}><i style="--c:${g.color}"></i>${esc(g.title)}</button>`).join('')
      + '<button data-view="" class="clear">Clear street data</button>';
    const catalogNotice = catalogSource === 'snapshot' ? '<p class="note-x stale" role="status">Using the saved street-data catalog. The live catalog is unavailable.</p>' : '';
    box.innerHTML = catalogNotice + groups.map(({g, ls}) => `<details data-g="${g.id}"><summary><i style="--c:${g.color}"></i>${esc(g.title)}<span class="n"></span></summary><div class="chips">${ls.map(l => { const s = IDX[l.id] || {};
      const n = ready(l) ? ` <small>${s.count.toLocaleString()}${s.error?' · retained':''}</small>` : '';
      const sym = l.geom !== 'polygon' && l.geom !== 'line' ? matchCadSymbol(l, g) : null;
      const ico = sym ? `<img class="esri-cad-sym" src="${esc(ctx.siteURL(sym.svg))}" alt="" width="14" height="14">` : `<i class="${l.geom === 'line' ? 'ln' : l.geom === 'polygon' ? 'sq' : ''}" style="--c:${g.color}"></i>`;
      return `<button data-dl="${l.id}" ${ready(l) ? '' : 'disabled'} title="${esc(s.error?'Retained earlier tiles; latest refresh failed: '+s.error:ready(l)?l.source.name:s.skipped||'Not built yet')}">${ico}${esc(l.title)}${n}</button>`; }).join('')}</div></details>`).join('');
    const yrs = []; for (let y = SINCE_Y; y <= new Date().getFullYear(); y++) yrs.push(y);
    $('#since').innerHTML = yrs.map(y => `<option value="${y}">${y}</option>`).join('');
    function restoreYear(){const requested=Number(new URL(location.href).searchParams.get('since'));SINCE_Y=yrs.includes(requested)?requested:yrs[0];$('#since').value=String(SINCE_Y);if($('#since-reset'))$('#since-reset').disabled=SINCE_Y===yrs[0];for(const id in IDS)filter(id);}
    restoreYear();
    $('#since').onchange = () => { SINCE_Y = +$('#since').value; for (const id in IDS) filter(id);ctx.setQuery({since:SINCE_Y===yrs[0]?null:SINCE_Y});if($('#since-reset'))$('#since-reset').disabled=SINCE_Y===yrs[0]; };
    if($('#since-reset'))$('#since-reset').onclick=()=>{$('#since').value=String(yrs[0]);$('#since').dispatchEvent(new Event('change'));};
    restoreDateFilter=restoreYear;
    box.querySelectorAll('[data-dl]').forEach(b => b.onclick = () => { if (!b.disabled) set(b.dataset.dl, !b.classList.contains('on')); });
    $('#views').querySelectorAll('[data-view]').forEach(b => b.onclick = () => {
      const g = b.dataset.view; for (const l of REG.layers) if (ready(l)) set(l.id, l.group === g);
      $('#views').querySelectorAll('[data-view]').forEach(x => x.classList.toggle('on', x === b && !!g));
      box.querySelectorAll('details').forEach(d => d.open = d.dataset.g === g);
    });
    hitTest = e => {
      const ids = clickable(); if (!ids.length) return false;
      const f = map.queryRenderedFeatures([[e.point.x - 6, e.point.y - 6], [e.point.x + 6, e.point.y + 6]], {layers: ids})[0];
      if (!f) return false; openData(f, e.lngLat); return true;
    };
    listen('mousemove', e => { clearTimeout(hoverTimer); hoverTimer = setTimeout(() => { const ids = clickable(); if (!ids.length) return;
      const hit = map.queryRenderedFeatures([[e.point.x - 6, e.point.y - 6], [e.point.x + 6, e.point.y + 6]], {layers: ids}).length;
      map.getCanvas().style.cursor = hit ? 'pointer' : ''; }, 40); });
    listen('zoomend', legend);
    const q = new URLSearchParams(location.search).get('l');                 // ?l=layer,layer opens with those layers on
    restoring=true; if (q) q.split(',').forEach(id => SPEC[id] && ready(SPEC[id]) && set(id, true)); restoring=false;
    $('#report-btn').onclick = report; listen('zoomend', () => $('#report-btn').hidden = map.getZoom() < 13); $('#report-btn').hidden = map.getZoom() < 13;
  }
  const clickable = () => Object.values(IDS).flat().filter(id => !id.endsWith('-lbl') && !id.endsWith('-edge') && map.getLayoutProperty(id, 'visibility') === 'visible');

  function set(id, v) {
    if (!SPEC[id]) return;
    const b = root.querySelector(`[data-dl="${id}"]`); if (!b || b.disabled) return;
    $('#views')?.querySelectorAll('[data-view]').forEach(button=>button.classList.remove('on'));
    b.classList.toggle('on', v); if (v) ensure(id); if(id==='transit_stops')ctx.claimTransit('registry:transit_stops',v);
    (IDS[id] || []).forEach(x => map.setLayoutProperty(x, 'visibility', v ? 'visible' : 'none'));
    root.querySelectorAll('#data-groups details').forEach(d => { const n = d.querySelectorAll('[data-dl].on').length; d.querySelector('.n').textContent = n ? ` · ${n} on` : ''; });
    legend();
    b.setAttribute('aria-pressed', String(v));
    if(!restoring){const on=REG.layers.filter(l=>isOn(l.id)).map(l=>l.id);ctx.setQuery({l:on.length?on.join(','):null});}
    ctx.onLayersChanged?.();
  }
  function ensure(id) {
    if (IDS[id] || !SPEC[id] || !ready(SPEC[id])) return;
    const l = SPEC[id], s = IDX[id], g = REG.groups.find(x => x.id === l.group);
    const before = map.getLayer('sss-overlay-anchor') ? 'sss-overlay-anchor' : undefined;
    ctx.prepareArchive?.(ctx.dataURL(s.tiles));
    map.addSource('dl-' + id, {type: 'vector', url: 'pmtiles://' + ctx.dataURL(s.tiles)});
    const sym = (l.geom !== 'polygon' && l.geom !== 'line') ? matchCadSymbol(l, g) : null;
    const loadedSym = sym && map.hasImage(sym.key) ? sym : null;
    /* Point inventories draw as the same AutoCAD blocks as the base map, true to ground size close in. */
    let block = SYMBOLS[DATA_SYMBOLS[id]]; if (block && !map.hasImage(block.key)) block = null;
    if (block && DATA_FACING[id] && map.hasImage(SYMBOLS.post.key)) block = {...block, facing: DATA_FACING[id], plain: SYMBOLS.post};
    /* Stop and yield control points carry no facing: a plain post, not a sign turned an arbitrary way. */
    if (id === 'socal_intersection_control' && map.hasImage('blk-signal') && map.hasImage('blk-post'))
      block = {...SYMBOLS.traffic_signal_head, image: ['match', ['get', 'control'], ['Signal', 'Pedestrian signal', 'Flashing or emergency signal'], 'blk-signal', 'blk-post']};
    const ids=[];
    for(const layer of streetStyleLayers(l,g,loadedSym,l.geom==='polygon'||l.geom==='line'?null:block)){BASEF[layer.id]=layer.filter||null;map.addLayer(layer,before);ids.push(layer.id);}
    IDS[id] = ids; filter(id);
  }
  function filter(id) {
    const y = ['>=', ['to-number', ['get', 'year'], 0], SINCE_Y], h = HIDDEN[id];
    const parts = h && h.values.length ? [y, ['!', ['in', ['to-string', ['get', h.field]], ['literal', h.values]]]] : [y];
    (IDS[id] || []).forEach(x => map.setFilter(x, ['all', ...(BASEF[x] ? [BASEF[x]] : []), ...parts]));
  }
  /* Categories of a layer (signal, stop, yield ...) that can be switched off on their own. */
  const categories = id => { const st = SPEC[id]?.style; return st?.colorBy && st.colors ? {field: st.colorBy, values: Object.keys(st.colors), colors: st.colors} : null; };
  function setHiddenValues(id, values) { const c = categories(id); if (!c) return; HIDDEN[id] = {field: c.field, values: [...values]}; filter(id); }
  const METRIC = {adt: 'daily volume', aadt: 'AADT', volume: 'daily volume', p85: '85th percentile speed', p85_mph: '85th percentile speed', total: 'count total', w: 'rail (thick) or bus (thin)'};
  /* Under the layer list: what symbol size means and what needs a closer zoom. Category colors are listed inside each row. */
  function legend() {
    const el = $('#legend'); if (!el || !REG) return;
    const on = REG.layers.filter(l => isOn(l.id)), name = l => ctx.rowName?.(l.id) || l.title;
    const sized = on.filter(l => l.style?.metric && METRIC[l.style.metric]).map(l => `${esc(name(l))}: symbol size shows ${esc(METRIC[l.style.metric])}`);
    const minz = [...new Set(on.filter(l => (l.style?.minzoom || 9) > map.getZoom()).map(l => esc(name(l))))];
    el.innerHTML = (sized.length ? `<p class="sz">${sized.join('<br>')}</p>` : '') + (minz.length ? `<p class="hint-z">Zoom in to see: ${minz.join(', ')}</p>` : '');
    el.hidden = !el.innerHTML;
  }

  function tmcTable(p) {
    const rows = ['nb', 'sb', 'eb', 'wb'].filter(k => p[k] && p[k] !== '0/0/0');
    if (!rows.length) return '';
    return `<table class="facts tmc"><tr><td>Approach</td><td>Left</td><td>Through</td><td>Right</td></tr>${rows.map(k => `<tr><td>${k.toUpperCase()}</td>${String(p[k]).split('/').map(v => `<td>${Number(v).toLocaleString()}</td>`).join('')}</tr>`).join('')}</table>
      <p class="note-x">Totals over all count hours. Peak 15-minute and hourly movements are in the count report.</p>`;
  }
  function openData(f, ll) {
    const l = SPEC[f.sourceLayer||f.layer?.['source-layer']];if(!l)return;
    const p = f.properties, s = IDX[l.id] || {}, cd = l.card || {}, g = REG.groups.find(x => x.id === l.group);
    const rows = (cd.fields || []).map(([t, k, fm]) => [t, fmt(p[k], fm)]).filter(r => r[1] !== null);
    const lat = ll.lat, lon = ll.lng;
    const pdfURL=cd.pdf&&safeHTTPURL(p[cd.pdf],ctx.dataURL(''));
    const pdf = pdfURL ? `<a href="${esc(pdfURL)}" target="_blank" rel="noopener">Count report (PDF)</a>` : '';
    const sourceURL = safeHTTPURL(p.source_url) || safeHTTPURL(l.source.url) || ctx.catalogURL(l.id);
    /* Key identifiers only. Record ids, licences and date notes stay in the layer download. */
    $('#card-body').innerHTML = `<div class="dc-head">${dataCard(l, p, {fields: rows, title: tpl(cd.title, p) || l.title, sub: tpl(cd.sub, p)})}</div>
      ${cd.tmc ? tmcTable(p) : ''}
      ${cd.live === 'ladot_occupancy' && p.space ? '<p class="note-x" id="live">Checking the meter sensor…</p>' : ''}
      ${s.error?`<p class="note-x stale">Earlier copy shown; the latest refresh of this layer failed.</p>`:''}
      ${dataSourceLine(l, p, s, sourceURL)}
      <div class="links">${pdf}<a href="https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${lat.toFixed(6)},${lon.toFixed(6)}" target="_blank" rel="noopener">Street View</a><a href="${ctx.catalogURL(l.id)}">Layer details and download</a></div>`;
    ctx.showRecord(); if(innerWidth<760)ctx.foldLayers(true);
    ctx.selectPoint(lon,lat);
    ctx.setSelection(featureSelection(f,{kind:'street inventory',layer_id:l.id,source:l.source,source_date:s.as_of,geometry_role:'display tile'}));
    const liveNode=$('#live');
    if (cd.live === 'ladot_occupancy' && p.space) fetch(`https://data.lacity.org/resource/e7h6-4a3e.json?spaceid=${encodeURIComponent(p.space)}`,{signal:AbortSignal.timeout(15000)}).then(r => {if(!r.ok)throw Error('Sensor unavailable');return r.json();}).then(d => {
      const x = d[0], el = liveNode; if (!el?.isConnected) return;
      el.innerHTML = x ? `Meter sensor: <b>${esc(String(x.occupancystate).toLowerCase())}</b> as of ${esc(String(x.eventtime).replace('T', ' ').slice(0, 16))}` : 'This meter has no occupancy sensor.';
    }).catch(() => { if (liveNode?.isConnected) liveNode.textContent = 'Meter sensor status unavailable.'; });
  }

  /* Summary of enabled street-data layers, with source records in a CSV. */
  function report() {
    const rows = [], parts = [], nf = n => Number(n).toLocaleString();
    for (const l of REG.layers.filter(l => isOn(l.id))) {
      const ids = (IDS[l.id] || []).filter(x => !x.endsWith('-lbl')); if (!ids.length) continue;
      const seen = new Map(); for (const f of map.queryRenderedFeatures({layers: ids})) { const k = f.properties.id || JSON.stringify(f.properties); if (!seen.has(k)) seen.set(k, f.properties); }
      const recs = [...seen.values()]; if (!recs.length) { parts.push(`<h3>${esc(l.title.toUpperCase())}</h3><p class="note-x">None in view${(l.style?.minzoom || 9) > map.getZoom() ? ' at this zoom' : ''}.</p>`); continue; }
      const fields = (l.card?.fields || []).filter(f => f[1] !== 'date').slice(0, 3), m = l.style?.metric;
      recs.sort((a, c) => (+c[m] || 0) - (+a[m] || 0) || String(c.date || '').localeCompare(String(a.date || '')));
      const title = p => tpl(l.card?.title, p) || l.title;
      parts.push(`<h3>${esc(l.title.toUpperCase())} · ${nf(recs.length)}</h3><table class="facts">${recs.slice(0, 8).map(p => `<tr><td>${esc(title(p))}${p.date ? `<br><small>${esc(p.date)}</small>` : ''}</td><td>${fields.map(([t, k, f]) => fmt(p[k], f)).filter(Boolean).map(esc).join('<br>')}</td></tr>`).join('')}</table>${recs.length > 8 ? `<p class="note-x">${nf(recs.length - 8)} more in the CSV.</p>` : ''}`);
      for (const p of recs) rows.push(Object.assign({layer: l.id}, p));
    }
    /* Base map geometry (reference layers) is summarized too: counts of rendered features by kind. */
    const refs = ctx.referenceSummary?.() || [];
    for (const r of refs) {
      if (!r.count) { parts.push(`<h3>${esc(String(r.title).toUpperCase())}</h3><p class="note-x">None in view${r.belowMinZoom ? ` at this zoom (visible from zoom ${r.minzoom})` : ''}.</p>`); continue; }
      const named = r.kinds.filter(([k]) => k), shown = named.slice(0, 12);
      parts.push(`<h3>${esc(String(r.title).toUpperCase())} · ${nf(r.count)}</h3>${shown.length ? `<table class="facts">${shown.map(([k, n]) => `<tr><td>${esc(kindName(k))}</td><td>${nf(n)}</td></tr>`).join('')}</table>` : ''}${named.length > 12 ? `<p class="note-x">${nf(named.length - 12)} more kinds in the CSV.</p>` : ''}`);
      for (const [k, n] of (r.kinds.length ? r.kinds : [['', r.count]])) rows.push({layer: 'basemap:' + r.id, kind: k, features_in_view: n});
    }
    if (!REG.layers.some(l => isOn(l.id)) && !refs.length) parts.push('<p class="note-x">Turn on a base map or data layer (or tap a view) to add it to the summary.</p>');
    ctx.clearSelection();
    $('#card-body').innerHTML = `<div class="sc-code">This view</div><div class="sc-name">Rendered records and base map features in this view. Features that cross a tile edge can count more than once. Tiles may be generalized or clustered; use layer downloads for complete source data.</div>${parts.join('')}
      <div class="links"><a href="#" id="csv">Download CSV</a><a href="#" id="share">Copy link to this view</a></div>`;
    ctx.showRecord(); if(innerWidth<760)ctx.foldLayers(true);
    $('#csv').onclick = e => { e.preventDefault(); const cols = [...new Set(rows.flatMap(r => Object.keys(r)))];
      const q = v => { const t = String(v ?? ''); return /[",\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
      const blob = new Blob([[cols.join(','), ...rows.map(r => cols.map(c => q(r[c])).join(','))].join('\n')], {type: 'text/csv'});
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `street-inventory-view-${new Date().toISOString().slice(0, 10)}.csv`; a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),1000); };
    $('#share').onclick = async e => { e.preventDefault();const target=e.currentTarget;try{await navigator.clipboard.writeText(location.href);target.textContent='Link copied';}catch{target.textContent='Copy the address from your browser';} };
  }


  let hitTest=()=>false,restoreDateFilter=()=>{};
  await init();
  return {hitTest:e=>hitTest(e),setVisible:set,ensure,specs:SPEC,index:IDX,catalogSource,isOn:id=>Boolean(isOn(id)),isReady:id=>Boolean(SPEC[id]&&ready(SPEC[id])),
    categories,setHiddenValues,layerIds:id=>(IDS[id]||[]).map(x=>({id:x,type:map.getLayer(x)?.type||'line'})),groupColor:id=>REG?.groups.find(g=>g.id===SPEC[id]?.group)?.color,folded:()=>REG?.folded||[],
    getState:()=>REG?REG.layers.filter(l=>isOn(l.id)).map(l=>l.id):[],
    getExportLayers:()=>REG?REG.layers.filter(l=>isOn(l.id)&&ready(l)).map(l=>({
      id:'street-'+l.id,name:l.title,color:REG.groups.find(g=>g.id===l.group)?.color||'#00574A',
      tiles:[snapshotStreetTile({url:ctx.dataURL(IDX[l.id].tiles),sourceLayer:l.id},exportEdition)],since:SINCE_Y,
      source:l.source,sourceDate:IDX[l.id].as_of||Object.keys(IDX[l.id].years||{}).join(', '),
      geometryRole:'Published street-data map tiles'
    })):[],
    setState(ids){restoring=true;try{restoreDateFilter();if(REG)for(const l of REG.layers)if(ready(l))set(l.id,ids.includes(l.id));}finally{restoring=false;}ctx.onLayersChanged?.();},
    report,destroy(){clearTimeout(hoverTimer);for(const args of ownedEvents)map.off(...args);}
  };
}
