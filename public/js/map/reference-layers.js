/* Engineering geometry is a separate reference family, never an observation-year filter. */
import {safeHTTPURL as safeURL,featureSelection,referenceTileSets,referenceSource,referenceStyleLayer} from './data-utils.js';
import {referenceState} from './state.js';
import {panelEntries,swatchHTML,ALIASES,DEFAULT_ON} from './presentation.js';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const label=value=>typeof value==='string'?value:value?.name||value?.title||'';
const DRAW_CLASS={fill:0,line:1,circle:2,symbol:3};
export async function createReferenceLayers(ctx) {
  const {map,root}=ctx,host=root.querySelector('#reference-groups'),specs=new Map(),owned=new Map();
  const sources=new Map(),sourceOwners=new Map(),drawn=[];   // archive url -> source id; source id -> layer ids; z-ordered style layers
  let manifest,restoring=false;
  try{const response=await fetch(ctx.siteURL('data/basemap-layers.json'),{signal:AbortSignal.timeout(20000)});if(!response.ok)throw Error(response.status);manifest=await response.json();}
  catch{host.textContent='Base map layers are being prepared. Source downloads remain in Sources and downloads.';return null;}
  const entries=panelEntries(Array.isArray(manifest)?manifest:manifest.layers||[]);
  host.replaceChildren();
  const tileSets=spec=>referenceTileSets(spec,ctx.siteBase);
  const isReady=spec=>tileSets(spec).length>0;
  function downloads(spec){return Object.entries(spec.downloads||{}).map(([kind,value])=>{const href=safeURL(typeof value==='string'?value:value?.url,ctx.siteBase);return href?`<a href="${esc(href)}" target="_blank" rel="noopener">${esc(kind.toUpperCase())}</a>`:'';}).filter(Boolean).join(' · ');}
  /* The panel lists names only. Source, date, counts and downloads go to the small-print table under the map. */
  const groups=new Map();
  function groupHost(name){
    if(groups.has(name))return groups.get(name);
    let box;
    if(name==='More layers'){box=document.createElement('details');box.className='um-layer-group um-layer-more';box.innerHTML='<summary>More layers</summary>';}
    else{box=document.createElement('div');box.className='um-layer-group';box.innerHTML=`<h3 class="um-layer-group-title">${esc(name)}</h3>`;}
    host.append(box);groups.set(name,box);return box;
  }
  for(const [order,spec] of entries.entries()){
    if(!spec.id||specs.has(spec.id))continue;specs.set(spec.id,spec);spec.order=order;
    if(!isReady(spec))continue;
    const row=document.createElement('div');row.className='um-reference-row';
    row.innerHTML=`<label><input type="checkbox" data-ref-layer="${esc(spec.id)}">${swatchHTML(spec.swatch,ctx.siteURL)}<span>${esc(spec.name)}</span></label><small data-ref-status hidden>off</small>`;
    const input=row.querySelector('input');input.onchange=()=>set(spec.id,input.checked);
    groupHost(spec.group||'More layers').append(row);spec.row=row;
  }
  (function sourceNotes(){
    let notes=root.querySelector('#map-layer-sources');
    if(!notes){notes=document.createElement('details');notes.id='map-layer-sources';notes.className='um-layer-sources';(root.querySelector('.um-footer')||root.lastElementChild).before(notes);}
    const seen=new Set(),rows=[];
    for(const spec of specs.values()){
      if(!spec.row||seen.has(spec.baseId))continue;seen.add(spec.baseId);
      const names=[...specs.values()].filter(s=>s.row&&s.baseId===spec.baseId).map(s=>s.name).join(', ');
      const href=safeURL(spec.source?.url||spec.sourceUrl,ctx.siteBase),published=[...specs.values()].find(s=>s.baseId===spec.baseId&&Number.isFinite(s.count))?.count;
      rows.push(`<tr><td>${esc(names)}</td><td>${href?`<a href="${esc(href)}" target="_blank" rel="noopener">${esc(label(spec.source)||'Source')}</a>`:esc(label(spec.source))}</td><td>${esc(spec.sourceDate||'Date not reported')}${Number.isFinite(published)?' · '+Number(published).toLocaleString()+' '+esc(spec.countUnit||'features'):''}</td><td>${esc(spec.coverage||'')}</td><td>${downloads(spec)}</td></tr>`);
    }
    notes.innerHTML=`<summary>Layer sources, dates and downloads</summary><table><thead><tr><th>Map layers</th><th>Source</th><th>Date and count</th><th>Coverage</th><th>Downloads</th></tr></thead><tbody>${rows.join('')}</tbody></table>`;
  })();
  /* Draw order is fixed: fills, then lines, then symbols and text, traffic layers above the rest. */
  function beforeFor(key){
    const next=drawn.find(d=>d.key>key);return next?next.id:(map.getLayer('sss-overlay-anchor')?'sss-overlay-anchor':undefined);
  }
  function set(id,value){
    const spec=specs.get(id);if(!spec||!isReady(spec))return;
    spec.row.querySelector('input').checked=value;
    if(value&&!owned.has(id)){
      const ids=[];
      for(const [part,tiles] of tileSets(spec).entries()){
       const urlKey=safeURL(tiles.url,ctx.siteBase);
       let source=sources.get(urlKey);
       if(!source){
        source='reference-'+id+'-'+part;
        ctx.prepareArchive?.(urlKey);
        map.addSource(source,referenceSource(tiles,ctx.siteBase));
        sources.set(urlKey,source);sourceOwners.set(source,new Set());
       }
       sourceOwners.get(source).add(id);
       for(const [i,sourceLayer] of [].concat(tiles.sourceLayer).entries()){
        const layerId='reference-'+id+'-'+part+'-'+i,layer=referenceStyleLayer(spec,tiles,source,sourceLayer,layerId);
        const key=(DRAW_CLASS[layer.type]??1)*1000+(999-spec.order);
        map.addLayer(layer,beforeFor(key));
        drawn.push({id:layerId,key});drawn.sort((a,b)=>a.key-b.key);ids.push(layerId);
       }
      }
      owned.set(id,ids);
    }
    for(const layerId of owned.get(id)||[])map.setLayoutProperty(layerId,'visibility',value?'visible':'none');
    spec.row.querySelector('[data-ref-status]').textContent=value?`visible from zoom ${Math.min(...tileSets(spec).map(tile=>tile.minzoom??13))}`:'off';
    if(!restoring){const ids=[...specs.values()].filter(s=>s.row?.querySelector('input').checked).map(s=>s.id);ctx.setQuery({r:ids.length?ids.join(','):'none'});}
  }
  const expand=ids=>[...new Set(ids.flatMap(id=>specs.has(id)?[id]:ALIASES[id]||[]))];
  function setState(ids){const wanted=expand(ids);restoring=true;try{for(const id of specs.keys())set(id,wanted.includes(id));}finally{restoring=false;}}
  function restore(){setState(referenceState(new URL(location.href).searchParams,DEFAULT_ON));}
  const onError=event=>{for(const id of sourceOwners.get(event.sourceId)||[])specs.get(id).row.querySelector('[data-ref-status]').textContent='Web tiles unavailable. Source downloads are still available.';};
  map.on('error',onError);
  restore();
  return {setVisible:set,setState,restore,specs,
    getState:()=>[...specs.values()].filter(s=>s.row?.querySelector('input').checked).map(s=>s.id),
    getExportLayers:()=>[...specs.values()].filter(s=>s.row?.querySelector('input').checked).map(s=>({
      id:'reference-'+s.id,name:s.name||s.title||s.id,color:s.color||'#00574A',
      tiles:tileSets(s).filter(t=>!t.lineLabel).map(t=>({...t,url:safeURL(t.url,ctx.siteBase)})),source:s.source,
      sourceDate:s.sourceDate,geometryRole:'Generalized engineering reference map tiles'
    })),
    /* Rendered feature counts per visible reference layer, grouped by kind, for the view summary. */
    summarize(){
      const out=[],zoom=map.getZoom();
      for(const spec of specs.values()){
        if(!spec.row?.querySelector('input').checked)continue;
        const ids=(owned.get(spec.id)||[]).filter(id=>map.getLayer(id)&&map.getLayoutProperty(id,'visibility')==='visible');
        if(!ids.length)continue;
        const minzoom=Math.min(...tileSets(spec).map(tile=>tile.minzoom??13));
        const seen=new Set(),kinds=new Map();
        for(const f of map.queryRenderedFeatures({layers:ids})){
          const p=f.properties||{},g=f.geometry,c=g?.type==='Point'?g.coordinates:(g?.coordinates?.flat?.(3)||[]).slice(0,2);
          const key=(f.sourceLayer||'')+'|'+(p.id??f.id??JSON.stringify(p))+'|'+c.map(v=>Number(v).toFixed(6)).join(',');
          if(seen.has(key))continue;seen.add(key);
          const kind=String(p.kind??p.asset_type??p.part??p.geom_role??p.lu??'');
          kinds.set(kind,(kinds.get(kind)||0)+1);
        }
        out.push({id:spec.id,title:spec.name||spec.title||spec.id,count:seen.size,minzoom,belowMinZoom:zoom<minzoom,
          sourceDate:spec.sourceDate||'',publishedCount:Number.isFinite(spec.count)?spec.count:null,
          kinds:[...kinds.entries()].sort((a,b)=>b[1]-a[1])});
      }
      return out;
    },
    hitTest(event){
      const ids=[...owned.values()].flat().filter(id=>map.getLayoutProperty(id,'visibility')==='visible');if(!ids.length)return false;
      const feature=map.queryRenderedFeatures([[event.point.x-5,event.point.y-5],[event.point.x+5,event.point.y+5]],{layers:ids})[0];if(!feature)return false;
      const spec=[...specs.values()].find(s=>(owned.get(s.id)||[]).includes(feature.layer.id));if(!spec)return false;
      const sourceURL=safeURL(spec.source?.url||spec.sourceUrl,ctx.siteBase),licenseURL=safeURL(spec.license?.url,ctx.siteBase);
      root.querySelector('#card-body').innerHTML=`<div class="sc-code">${esc(spec.name||spec.title)}</div><table class="facts"><tbody><tr><td>Source geometry</td><td>${esc(spec.sourceDate||'Vintage unreported')}</td></tr><tr><td>Coverage</td><td>${esc(spec.coverage||'See source metadata')}</td></tr>${spec.extractedAt?`<tr><td>Extracted</td><td>${esc(spec.extractedAt)}</td></tr>`:''}${Object.entries(feature.properties||{}).slice(0,16).map(([k,v])=>`<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join('')}</tbody></table>${(spec.warnings||[]).map(w=>`<p class="note-x">${esc(w)}</p>`).join('')}<p class="note-x">Tiles are display geometry. Use the source downloads for engineering integration.</p><div class="links">${sourceURL?`<a href="${esc(sourceURL)}" target="_blank" rel="noopener">${esc(label(spec.source)||'Source')}</a>`:''}${licenseURL?`<a href="${esc(licenseURL)}" target="_blank" rel="noopener">${esc(label(spec.license)||'License')}</a>`:esc(label(spec.license))}</div><div class="um-downloads">${downloads(spec)}</div>`;
      ctx.selectPoint(event.lngLat.lng,event.lngLat.lat);
      ctx.setSelection(featureSelection(feature,{reference_layer:spec.id,source_vintage:spec.sourceDate,source:spec.source,geometry_role:'display tile'}));ctx.showRecord();return true;
    },
    destroy(){map.off('error',onError);}
  };
}
