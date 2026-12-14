import {referenceMembers,referenceSummary} from './asset-layers.js?v=20261214c';
/* Engineering geometry is a separate reference family, never an observation-year filter. */
import {safeHTTPURL as safeURL,featureSelection,referenceTileSets,referenceSource,referenceStyleLayer} from './data-utils.js?v=20261214c';
import {referenceState} from './state.js?v=20261214c';
import {panelEntries,notShown,DEFAULT_ON} from './presentation.js?v=20261214c';
import {referenceCard} from './selection-card.js?v=20261214c';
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
  /* One hidden checkbox per layer keeps the state. The visible panel (panel.js) drives these through setVisible. */
  const hiddenSubs=new Map();
  for(const [order,spec] of entries.entries()){
    if(!spec.id||specs.has(spec.id))continue;specs.set(spec.id,spec);spec.order=order;
    if(!isReady(spec))continue;
    const row=document.createElement('div');row.className='um-reference-row';
    row.innerHTML=`<label><input type="checkbox" data-ref-layer="${esc(spec.id)}"><span>${esc(spec.name)}</span></label><small data-ref-status hidden>off</small>`;
    const input=row.querySelector('input');input.onchange=()=>set(spec.id,input.checked);
    host.append(row);spec.row=row;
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
    const left=notShown(Array.isArray(manifest)?manifest:manifest.layers||[]);
    notes.innerHTML=`<summary>Layer sources, dates and downloads</summary><table><thead><tr><th>Map layers</th><th>Source</th><th>Date and count</th><th>Coverage</th><th>Downloads</th></tr></thead><tbody>${rows.join('')}</tbody></table>${left.length?`<p class="um-not-shown"><b>Published but not on the map:</b> ${left.map(l=>`${esc(l.name)} (${esc(l.why)})`).join('; ')}.</p>`:''}`;
  })();
  /* Draw order is fixed: fills, then lines, then symbols and text, traffic layers above the rest. */
  function beforeFor(key){
    const next=drawn.find(d=>d.key>key);return next?next.id:(map.getLayer('sss-overlay-anchor')?'sss-overlay-anchor':undefined);
  }
  const partVisible=(id,entry,value)=>value&&!(hiddenSubs.get(id)?.has(entry.sub||''));
  function set(id,value){
    const spec=specs.get(id);if(!spec||!isReady(spec))return;
    spec.row.querySelector('input').checked=value;
    if(value&&!owned.has(id)){
      const list=[];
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
        drawn.push({id:layerId,key});drawn.sort((a,b)=>a.key-b.key);list.push({id:layerId,sub:tiles.sub||'',type:layer.type,label:Boolean(tiles.lineLabel||tiles.labelOnly)});
       }
      }
      owned.set(id,list);
    }
    for(const entry of owned.get(id)||[])map.setLayoutProperty(entry.id,'visibility',partVisible(id,entry,value)?'visible':'none');
    spec.row.querySelector('[data-ref-status]').textContent=value?`visible from zoom ${Math.min(...tileSets(spec).map(tile=>tile.minzoom??13))}`:'off';
    if(!restoring){const ids=[...specs.values()].filter(s=>s.row?.querySelector('input').checked).map(s=>s.id);ctx.setQuery({r:ids.length?ids.join(','):'none'});}
    ctx.onLayersChanged?.();
  }
  /* Parts of a layer (stop bars, crosswalks, stop signs ...) that can be switched off on their own. */
  const subsOf=id=>[...new Set(tileSets(specs.get(id)||{}).map(t=>t.sub||'').filter(Boolean))];
  function setSub(id,sub,visible){
    // Old calls from a saved inspection still target the corresponding feature class.
    if(id==='burpas_signals')sub=({'Pasadena signalized intersections':'Signalized intersections',
      'Burbank signal equipment':'Signal poles and heads','Burbank mast arms':'Mast arms'})[sub]||sub;
    const hidden=hiddenSubs.get(id)||new Set();if(visible)hidden.delete(sub);else hidden.add(sub);hiddenSubs.set(id,hidden);
    const on=Boolean(specs.get(id)?.row?.querySelector('input').checked);
    for(const entry of owned.get(id)||[])map.setLayoutProperty(entry.id,'visibility',partVisible(id,entry,on)?'visible':'none');
  }
  function setState(ids){const wanted=referenceMembers(ids);restoring=true;try{for(const id of specs.keys())set(id,wanted.includes(id));}finally{restoring=false;}ctx.onLayersChanged?.();}
  function restore(){setState(referenceState(new URL(location.href).searchParams,DEFAULT_ON));}
  const onError=event=>{for(const id of sourceOwners.get(event.sourceId)||[])specs.get(id).row.querySelector('[data-ref-status]').textContent='Web tiles unavailable. Source downloads are still available.';};
  map.on('error',onError);
  restore();
  return {setVisible:set,setState,restore,specs,subs:subsOf,setSub,isOn:id=>Boolean(specs.get(id)?.row?.querySelector('input').checked),isReady:id=>Boolean(specs.get(id)?.row),
    subHidden:(id,sub)=>Boolean(hiddenSubs.get(id)?.has(sub)),layerEntries:id=>owned.get(id)||[],
    getState:()=>[...specs.values()].filter(s=>s.row?.querySelector('input').checked).map(s=>s.id),
    getExportLayers:()=>[...specs.values()].filter(s=>s.row?.querySelector('input').checked).map(s=>({
      id:'reference-'+s.id,name:s.name||s.title||s.id,color:s.color||'#00574A',
      tiles:tileSets(s).filter(t=>!t.lineLabel&&!t.labelOnly&&!hiddenSubs.get(s.id)?.has(t.sub||'')).map(t=>({...t,url:safeURL(t.url,ctx.siteBase)})),source:s.source,
      sourceDate:s.sourceDate,publishedName:s.publishedName,geometryRole:'Generalized engineering reference map tiles'
    })),
    /* Rendered feature counts per visible reference layer, grouped by kind, for the view summary. */
    summarize(){
      const out=[],zoom=map.getZoom();
      for(const spec of specs.values()){
        if(!spec.row?.querySelector('input').checked)continue;
        const ids=(owned.get(spec.id)||[]).map(e=>e.id).filter(id=>map.getLayer(id)&&map.getLayoutProperty(id,'visibility')==='visible');
        if(!ids.length)continue;
        const minzoom=Math.min(...tileSets(spec).map(tile=>tile.minzoom??13));
        const seen=new Set(),kinds=new Map();
        for(const f of map.queryRenderedFeatures({layers:ids})){
          const p=f.properties||{},g=f.geometry,c=g?.type==='Point'?g.coordinates:(g?.coordinates?.flat?.(3)||[]).slice(0,2);
          const key=(f.sourceLayer||'')+'|'+(p.id??f.id??JSON.stringify(p))+'|'+c.map(v=>Number(v).toFixed(6)).join(',');
          if(seen.has(key))continue;seen.add(key);
          const kind=p.asset==='Signalized intersection'?'signalized_intersection':String(p.asset_type??p.kind??p.part??p.geom_role??p.lu??'');
          kinds.set(kind,(kinds.get(kind)||0)+1);
        }
        out.push({id:spec.id,title:spec.name||spec.title||spec.id,count:seen.size,minzoom,belowMinZoom:zoom<minzoom,
          sourceDate:spec.sourceDate||'',publishedCount:Number.isFinite(spec.count)?spec.count:null,
          kinds:[...kinds.entries()].sort((a,b)=>b[1]-a[1])});
      }
      return referenceSummary(out);
    },
    hitTest(event){
      const ids=[...owned.values()].flat().filter(e=>!e.label&&map.getLayoutProperty(e.id,'visibility')==='visible').map(e=>e.id);if(!ids.length)return false;
      const feature=map.queryRenderedFeatures([[event.point.x-5,event.point.y-5],[event.point.x+5,event.point.y+5]],{layers:ids})[0];if(!feature)return false;
      const spec=[...specs.values()].find(s=>(owned.get(s.id)||[]).some(e=>e.id===feature.layer.id));if(!spec)return false;
      const sourceURL=safeURL(spec.source?.url||spec.sourceUrl,ctx.siteBase);
      root.querySelector('#card-body').innerHTML=referenceCard(spec,feature,{sourceURL,sourceName:label(spec.source)});
      ctx.selectPoint(event.lngLat.lng,event.lngLat.lat);
      ctx.setSelection(featureSelection(feature,{reference_layer:spec.id,source_vintage:spec.sourceDate,source:spec.source,geometry_role:'display tile'}));ctx.showRecord();return true;
    },
    destroy(){map.off('error',onError);}
  };
}
