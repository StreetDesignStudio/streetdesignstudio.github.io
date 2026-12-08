import {createURLs,setQuery,hasCameraHash,resetMapURL} from './state.js';
import {createDataLayers} from './layers.js?v=20261208-rows';
import {createMunicipal} from './municipal.js?v=20261207-cad';
import {createReferenceLayers} from './reference-layers.js?v=20261208-rows';
import {setupLayerFilter} from './layer-filter.js?v=20261208-rows';
import {createLayerPanel} from './panel.js?v=20261208-rows';
import {prepareArchive} from './range-source.js';
import {createCADExport} from './cad-export.js';
import {createProjector} from './cad-geometry.js';
import {setupMapTaskPresets} from './task-presets.js?v=20261208-rows';
import {preloadCadSymbols} from './cad-symbols.js';
import {preloadBlockSymbols} from './presentation.js';
import {CITY_FILL} from './municipal-layers.js?v=20261207-cad';
import {createStreetExtractor} from './street-extractor.js';
import {createImageryAndCitywidePanel} from './imagery-panel.js';

const root=document.querySelector('[data-unified-map]');
const empty=()=>({type:'FeatureCollection',features:[]});
const script=url=>new Promise((resolve,reject)=>{const el=document.createElement('script'),timer=setTimeout(()=>reject(Error('Map engine timed out')),20000);el.src=url;el.onload=()=>{clearTimeout(timer);resolve();};el.onerror=()=>{clearTimeout(timer);reject(Error('Map engine unavailable'));};document.head.append(el);});
const clone=value=>JSON.parse(JSON.stringify(value));

async function start(){
  if(!root)return;
  const urls=createURLs(root),$=selector=>root.querySelector(selector),status=$('#map-status');
  let map,municipal,layers,references,panel,cad,extractor,imageryPanel,selection=null,locationPoint=null,basemap='local',drawing=false,points=[],sketch=empty(),restoring=true,destroyed=false;
  const disposers=[];
  const rangeSources=new Set();
  const app=window.SSSMap={ready:false,map:null,controllers:{},displayOwners:{county_signals:'registry:county_signals',transit_stops:null},getSelection:()=>selection&&clone(selection),getSketch:()=>clone(sketch)};
  app.rangeRequests={retries:0,timeouts:0};
  function message(text){status.textContent=text;status.hidden=!text;}
  function foldLayers(folded){$('#panel').classList.toggle('folded',folded);$('#fold').textContent=folded?'Layers':'Close layers';$('#fold').setAttribute('aria-expanded',String(!folded));}
  $('#fold').onclick=()=>foldLayers(!$('#panel').classList.contains('folded'));
  foldLayers(innerWidth<760);

  // SDS Geographic Workbench 4-Flow Switcher (Data & Layers | Agency Standards | Extract & .DWG | Open in CAD Workspace)
  root.classList.add('esri-arcgis-theme');
  root.dataset.mapFlow='data';
  const flowBar=document.createElement('nav');
  flowBar.className='esri-flow-bar';
  flowBar.setAttribute('aria-label','Map workflow mode');
  flowBar.innerHTML=`
    <div class="esri-brand"><span class="esri-dot"></span><strong>Street Map</strong><small>Southern California Infrastructure · <a href="${urls.siteURL('poc/')}" style="color:inherit;font-weight:700;text-decoration:underline">LA Corridors POC ↗</a></small></div>
    <div class="esri-flow-tabs" role="tablist">
      <button type="button" role="tab" class="esri-flow-btn active" data-flow="data" aria-selected="true">1 · Data &amp; Layers</button>
      <button type="button" role="tab" class="esri-flow-btn" data-flow="standards" aria-selected="false">2 · Agency Standards</button>
      <button type="button" role="tab" class="esri-flow-btn" data-flow="export" aria-selected="false">3 · Extract &amp; .DWG</button>
      <button type="button" role="tab" class="esri-flow-btn esri-flow-cad" data-flow="cad-viewer" aria-selected="false">4 · Open in CAD Workspace →</button>
    </div>`;
  root.prepend(flowBar);
  function setMapFlow(flow){
    root.dataset.mapFlow=flow;
    flowBar.querySelectorAll('.esri-flow-btn').forEach(b=>{
      const on=b.dataset.flow===flow;
      b.classList.toggle('active',on);
      b.setAttribute('aria-selected',String(on));
    });
    if(flow==='data'){
      cad?.hide();
      $('#card').hidden=true;
      foldLayers(false);
    }else if(flow==='standards'){
      cad?.hide();
      foldLayers(true);
      showContext();
    }else if(flow==='export'||flow==='cad-viewer'){
      $('#card').hidden=true;
      foldLayers(true);
      const openBtn=$('#map-cad-open');
      if(openBtn&&!openBtn.disabled&&$('#map-cad-panel')?.hidden)openBtn.click();
      const hdr=$('#map-cad-panel .um-cad-header h2');
      if(hdr)hdr.textContent=flow==='cad-viewer'?'Open Area in CAD Workspace':'Export Georeferenced .DWG';
      $('#cad-send-ws')?.classList.toggle('esri-primary-cta',flow==='cad-viewer');
      $('#cad-download')?.classList.toggle('esri-primary-cta',flow==='export');
    }
  }
  flowBar.querySelectorAll('.esri-flow-btn').forEach(b=>b.onclick=()=>setMapFlow(b.dataset.flow));
  app.setFlow=setMapFlow;

  function showPanel(kind){
    cad?.hide();
    $('#card').hidden=false;$('#card-body').hidden=kind!=='record';$('#atlas-report').hidden=kind!=='context';
    root.querySelectorAll('[data-card-tab]').forEach(button=>{const active=button.dataset.cardTab===kind;button.classList.toggle('on',active);button.setAttribute('aria-selected',String(active));});
    if(innerWidth<760)foldLayers(true);
  }
  function showRecord(){$('#record-tab').disabled=false;showPanel('record');}
  function showContext(){showPanel('context');}
  root.querySelectorAll('[data-card-tab]').forEach(button=>button.onclick=()=>{
    showPanel(button.dataset.cardTab);
    if(button.dataset.cardTab==='context'&&locationPoint)municipal?.choose(locationPoint[0],locationPoint[1],'',false,false,true);
  });
  $('#close').onclick=()=>{$('#card').hidden=true;$('#map-place').focus();};
  $('#map-place').onclick=()=>setMapFlow('standards');
  function stopDrawing(){drawing=false;$('#sketch-draw').setAttribute('aria-pressed','false');$('#sketch-draw').textContent='Draw line';if(map)map.getCanvas().style.cursor='';}
  const onEscape=event=>{if(event.key==='Escape'){if(cad?.escape())return;if(drawing){drawing=false;$('#sketch-draw').setAttribute('aria-pressed','false');$('#sketch-draw').textContent='Draw line';if(map)map.getCanvas().style.cursor='';}else{$('#card').hidden=true;foldLayers(true);}}};
  root.addEventListener('keydown',onEscape);disposers.push(()=>root.removeEventListener('keydown',onEscape));
  function setSelection(feature){selection=feature&&clone(feature);if(feature?.geometry?.type==='Point')locationPoint=feature.geometry.coordinates.slice();}
  function noteLocation(x,y){locationPoint=[x,y];}
  function selectPoint(x,y){noteLocation(x,y);map?.getSource('sss-selection')?.setData({type:'Feature',geometry:{type:'Point',coordinates:[x,y]},properties:{}});}
  function clearSelection(){selection=null;locationPoint=null;map?.getSource('sss-selection')?.setData(empty());$('#record-tab').disabled=true;$('#card-body').replaceChildren();}
  $('#map-clear-selection').onclick=()=>{municipal?.clearSelection();clearSelection();$('#card').hidden=true;$('#map-place').focus();};
  $('#map-clear-layers').onclick=()=>{
    setQuery({l:null,r:'none',stops:null,highways:null});restoring=true;
    try{layers?.setState([]);references?.setState([]);municipal?.restoreControls();}finally{restoring=false;}
  };
  $('#map-reset').onclick=()=>{
    history.pushState(history.state,'',resetMapURL(location.href));restoring=true;
    try{
      cad?.reset();stopDrawing();clearSelection();layers?.setState([]);references?.restore();municipal?.reset();
      const field=$('#map-layer-filter');field.value='';field.dispatchEvent(new Event('input'));
      $('#card').hidden=true;message('Map reset. Your saved sketch is available under Sketch & export.');
    }finally{restoring=false;}
  };
  const writeQuery=(values,options)=>restoring?new URL(location.href):setQuery(values,options);
  const ctx={root,...urls,setQuery:writeQuery,hasCameraHash,initialCameraHash:hasCameraHash(),showRecord,showContext,foldLayers,setSelection,noteLocation,selectPoint,clearSelection,
    dataVersion:'20261130',
    referenceSummary:()=>references?.summarize?.()||[],
    onLayersChanged:()=>panel?.changed(),rowName:id=>panel?.rowName(id),
    fitPadding:()=>innerWidth<760?{top:25,right:25,bottom:25,left:25}:{top:30,right:40,bottom:30,left:40},
    setBasemap:value=>setBasemap(value),
    claimTransit(owner,visible=true){
      if(!visible){if(app.displayOwners.transit_stops===owner){app.displayOwners.transit_stops=null;$('#transit-owner').textContent='Both transit stop overlays are off.';}if(owner==='atlas:stops')writeQuery({stops:null});return;}
      if(owner==='registry:transit_stops'){
        const toggle=$('#atlas-stops');if(toggle.checked){toggle.checked=false;toggle.dispatchEvent(new Event('change'));}
      }else if(owner==='atlas:stops'){layers?.setVisible('transit_stops',false);}
      app.displayOwners.transit_stops=owner;
      writeQuery({stops:owner==='atlas:stops'?'atlas':null});
      $('#transit-owner').textContent='Visible stop source: '+(owner==='atlas:stops'?'municipal atlas':'street inventory')+'. The other stop overlay is off.';
    }
  };
  const loadingText='Loading map…';
  root.inert=true;root.setAttribute('aria-busy','true');message(loadingText);
  try{
    await script(urls.siteURL('vendor/map/maplibre-gl.js'));
    await script(urls.siteURL('vendor/map/pmtiles.js'));
    const maplibre=window.maplibregl,protocol=new window.pmtiles.Protocol();maplibre.addProtocol('pmtiles',protocol.tile);
    ctx.prepareArchive=url=>{
      const archive=prepareArchive(protocol,window.pmtiles,url,{onRetry:({reason})=>{app.rangeRequests.retries++;if(reason==='TimeoutError')app.rangeRequests.timeouts++;}});
      rangeSources.add(archive.source);return archive;
    };
    map=new maplibre.Map({container:$('#atlas-map'),style:{version:8,glyphs:'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',sources:{},layers:[{id:'background',type:'background',paint:{'background-color':'#f3f5f7'}}]},
      /* ROMANS drafting glyphs are served by this site. Other ranges fall back to the hosted sans font. */
      transformRequest:(url,type)=>{
        if(type!=='Glyphs')return undefined;
        const match=url.match(/\/fonts\/(Romans[A-Za-z0-9]*)\/(\d+-\d+)\.pbf/);if(!match)return undefined;
        return {url:match[2]==='0-255'?urls.siteURL(`map-fonts/${match[1]}/0-255.pbf`):url.replace('/'+match[1]+'/','/Noto%20Sans%20Regular/')};
      },
      center:[-118.25,34.05],zoom:9.3,minZoom:5,maxZoom:21,hash:true,attributionControl:false,cooperativeGestures:false,scrollZoom:true});
    app.map=map;ctx.map=map;ctx.maplibre=maplibre;
    map.addControl(new maplibre.NavigationControl({showCompass:false}),'bottom-right');
    map.addControl(new maplibre.GeolocateControl({positionOptions:{enableHighAccuracy:true}}),'bottom-right');
    map.addControl(new maplibre.ScaleControl({unit:'imperial'}),'bottom-left');
    map.addControl(new maplibre.AttributionControl({compact:true,customAttribution:['<a href="https://gis.data.ca.gov/">California CDT/CDTFA</a>','<a href="https://www.naturalearthdata.com/">Natural Earth</a>','© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>']}),'bottom-right');
    await new Promise((resolve,reject)=>{const timeout=setTimeout(()=>reject(Error('Map canvas did not initialize')),20000);map.once('load',()=>{clearTimeout(timeout);resolve();});});
    await Promise.all([preloadCadSymbols(map, urls.siteURL),preloadBlockSymbols(map, urls.siteURL)]);
    map.addSource('sss-anchor',{type:'geojson',data:empty()});map.addLayer({id:'sss-basemap-anchor',type:'circle',source:'sss-anchor'});map.addLayer({id:'sss-overlay-anchor',type:'circle',source:'sss-anchor'});
    map.addSource('sss-selection',{type:'geojson',data:empty()});map.addLayer({id:'sss-selection',type:'circle',source:'sss-selection',paint:{'circle-radius':23,'circle-color':'rgba(0,0,0,0)','circle-stroke-color':'#00574A','circle-stroke-width':3}});
    // Basemap sources are created only on explicit selection; local geometry is the default.
    const onError=event=>{
      if(event.sourceId?.startsWith('sss-base-')&&basemap!=='local'){setBasemap('local');message('The imagery provider is unavailable. Minimal map restored.');}
      else if(event.sourceId?.startsWith('dl-'))message('A selected street layer could not load. Source downloads remain available.');
    };
    map.on('error',onError);disposers.push(()=>map.off('error',onError));
    const observer=new ResizeObserver(()=>map.resize());observer.observe($('#atlas-map'));disposers.push(()=>observer.disconnect());
    const onClick=event=>{
      if(cad?.hitTest(event))return;
      if(extractor?.hitTest(event))return;
      if(drawing){points.push([event.lngLat.lng,event.lngLat.lat]);updateSketch();return;}
      if($('#atlas-inspect').checked){municipal?.choose(event.lngLat.lng,event.lngLat.lat,'',false);return;}
      if(layers?.hitTest(event)||references?.hitTest(event))return;
      municipal?.hitTest(event);
    };
    map.on('click',onClick);disposers.push(()=>map.off('click',onClick));
    setupSketch();
    const results=await Promise.allSettled([
      createMunicipal(ctx).then(value=>{municipal=value;app.controllers.municipal=value;}),
      createDataLayers(ctx).then(value=>{layers=value;app.controllers.layers=value;}),
      createReferenceLayers(ctx).then(value=>{references=value;app.controllers.references=value;})
    ]);
    for(const result of results)if(result.status==='rejected'){console.error('Map component unavailable',result.reason);message('Some map data is unavailable. Municipal references and source downloads remain available.');}
    cad=createCADExport(ctx,{
      getLayers:()=>[...(references?.getExportLayers()||[]),...(layers?.getExportLayers()||[])],
      getContextLayers:(bounds,options)=>municipal?.getExportLayers(bounds,options)||{layers:[],transferBytes:0},
      getContextNames:()=>municipal?.getExportLayerNames()||[],getSketch:()=>sketch,stopDrawing
    });app.controllers.cad=cad;
    extractor=await createStreetExtractor(ctx,{cad});app.controllers.extractor=extractor;
    imageryPanel=await createImageryAndCitywidePanel(ctx,{setBasemap});app.controllers.imagery=imageryPanel;
    panel=createLayerPanel(ctx,{references,layers});app.controllers.panel=panel;if(panel)disposers.push(()=>panel.destroy());
    for(const button of root.querySelectorAll('[data-basemap]'))button.onclick=()=>setBasemap(button.dataset.basemap);
    disposers.push(setupLayerFilter(root));
    disposers.push(setupMapTaskPresets({root,layers,references,setQuery:writeQuery}));
    // Live Spatial Coordinate & Active-Layer HUD (WGS84 + CA State Plane Zone 5 US ft)
    const wsBox=$('.um-workspace');
    if(wsBox){
      const hud=document.createElement('div');
      hud.className='um-spatial-hud';
      hud.id='map-spatial-hud';
      hud.setAttribute('aria-label','Live spatial coordinates and active layers');
      hud.innerHTML='<span id="hud-ll">34.05000, -118.25000</span><span class="um-hud-sep">|</span><span class="um-hud-crs" id="hud-sp">EPSG:2229 —</span><span class="um-hud-sep">|</span><span id="hud-zoom">Z9.3</span><span class="um-hud-sep">|</span><span id="hud-layers">0 layers</span><button type="button" class="um-hud-btn" id="hud-copy" title="Copy WGS84 and EPSG:2229 coordinates">Copy</button><button type="button" class="um-hud-btn" id="hud-cad" title="Send current view clipped to bounds into CAD Workspace">→ CAD</button>';
      wsBox.append(hud);
      const sp5=createProjector('EPSG:2229');
      let lastPt=[-118.25,34.05];
      const llEl=hud.querySelector('#hud-ll'),spEl=hud.querySelector('#hud-sp'),zEl=hud.querySelector('#hud-zoom'),lEl=hud.querySelector('#hud-layers'),copyBtn=hud.querySelector('#hud-copy'),cadBtn=hud.querySelector('#hud-cad');
      const fmtHalf=v=>(Math.round(Number(v)*2)/2).toFixed(1);
      const fmtCoords=([lon,lat])=>{
        lastPt=[lon,lat];
        llEl.textContent=`${lat.toFixed(5)}, ${lon.toFixed(5)}`;
        try{
          const [e,n]=sp5([lon,lat]);
          spEl.textContent=`CA Z5 E ${Number(fmtHalf(e)).toLocaleString('en-US',{minimumFractionDigits:1,maximumFractionDigits:1})} N ${Number(fmtHalf(n)).toLocaleString('en-US',{minimumFractionDigits:1,maximumFractionDigits:1})} ft`;
        }catch{spEl.textContent='EPSG:2229 out of zone';}
      };
      const fmtView=()=>{
        zEl.textContent='Z'+map.getZoom().toFixed(1);
        const activeCount=(layers?.getState?.().length||0)+(references?.getState?.().length||0);
        lEl.textContent=`${activeCount} ${activeCount===1?'layer':'layers'}`;
      };
      const onHudMove=ev=>fmtCoords([ev.lngLat.lng,ev.lngLat.lat]);
      const onHudEnd=()=>{const c=map.getCenter();fmtCoords([c.lng,c.lat]);fmtView();};
      const onHudClick=()=>queueMicrotask(fmtView);
      map.on('mousemove',onHudMove);map.on('moveend',onHudEnd);
      root.addEventListener('click',onHudClick);root.addEventListener('change',onHudClick);
      copyBtn.onclick=async()=>{
        let txt=`WGS84: ${lastPt[1].toFixed(6)}, ${lastPt[0].toFixed(6)}`;
        try{const [e,n]=sp5(lastPt);txt+=` | EPSG:2229 (US ft): E ${fmtHalf(e)}, N ${fmtHalf(n)}`;}catch{}
        try{await navigator.clipboard.writeText(txt);copyBtn.textContent='Copied';setTimeout(()=>{copyBtn.textContent='Copy';},1400);}
        catch{message(txt);}
      };
      cadBtn.onclick=()=>cad?.sendToCadWorkspace();
      onHudEnd();
      disposers.push(()=>{map.off('mousemove',onHudMove);map.off('moveend',onHudEnd);root.removeEventListener('click',onHudClick);root.removeEventListener('change',onHudClick);hud.remove();});
    }
    const onPop=()=>{restoring=true;try{const params=new URL(location.href).searchParams;layers?.setState((params.get('l')||'').split(',').filter(Boolean));references?.restore();municipal?.restore();}finally{restoring=false;}};
    window.addEventListener('popstate',onPop);disposers.push(()=>window.removeEventListener('popstate',onPop));
    municipal?.restoreControls();restoring=false;
    const initFlow=new URL(location.href).searchParams.get('flow');
    if(initFlow&&['data','standards','export','cad-viewer'].includes(initFlow))setMapFlow(initFlow);
    app.ready=true;root.dataset.ready='true';if(status.textContent===loadingText)message('');
  }catch(error){
    console.error(error);message('The interactive map could not load. City standards and source downloads are available below.');
    $('#map-cad-open').disabled=true;
    for(const dispose of disposers.splice(0))dispose();for(const source of rangeSources)source.destroy();rangeSources.clear();map?.remove();map=null;app.map=null;
    $('#atlas-map').textContent='Interactive map unavailable';ctx.map=null;
    municipal=await createMunicipal(ctx);app.controllers.municipal=municipal;app.ready=true;root.dataset.ready='fallback';
    restoring=false;
  }finally{root.inert=false;root.setAttribute('aria-busy','false');}
  function setBasemap(value){
    basemap=['local','street','aerial'].includes(value)?value:'local';$('#atlas-basemap').value=basemap;
    for(const button of root.querySelectorAll('[data-basemap]'))button.setAttribute('aria-pressed',String(button.dataset.basemap===basemap));
    /* Aerial is screened back so the linework stays readable on top of it. */
    if(map){
      if(!map.getLayer('sss-aerial-screen')&&map.getLayer('sss-basemap-anchor'))map.addLayer({id:'sss-aerial-screen',type:'background',layout:{visibility:'none'},paint:{'background-color':'#ffffff','background-opacity':.34}},'sss-basemap-anchor');
      if(map.getLayer('sss-aerial-screen'))map.setLayoutProperty('sss-aerial-screen','visibility',basemap==='aerial'?'visible':'none');
    }
    writeQuery({b:basemap==='local'?null:basemap});
    if(!map)return;
    if(basemap==='aerial'&&imageryPanel?.getRegistry?.()){
      if(map.getLayer('sss-base-street'))map.setLayoutProperty('sss-base-street','visibility','none');
      imageryPanel.applyPrimaryImagery();
      return;
    }
    const sources={street:{tiles:['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],maxzoom:19,attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'},aerial:{tiles:['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],maxzoom:20,attribution:'Esri World Imagery'}};
    for(const kind of ['street','aerial']){
      const id='sss-base-'+kind;
      if(kind===basemap&&!map.getSource(id)){map.addSource(id,{type:'raster',tileSize:256,...sources[kind]});map.addLayer({id,type:'raster',source:id,layout:{visibility:'none'}},map.getLayer('atlas-land-fill')?'atlas-land-fill':'sss-basemap-anchor');}
      if(map.getLayer(id))map.setLayoutProperty(id,'visibility',kind===basemap?'visible':'none');
    }
    if(map.getLayer('atlas-land-fill'))map.setLayoutProperty('atlas-land-fill','visibility',basemap==='local'?'visible':'none');
    if(map.getLayer('atlas-city-fill'))map.setPaintProperty('atlas-city-fill','fill-opacity',basemap==='local'?CITY_FILL:0.05);
  }
  function updateSketch(){
    sketch=points.length?{type:'FeatureCollection',features:[{type:'Feature',id:'sketch-1',geometry:points.length===1?{type:'Point',coordinates:points[0]}:{type:'LineString',coordinates:points.slice()},properties:{kind:'user_sketch',source:'User-drawn map sketch',crs:'EPSG:4326',accuracy:'Unmeasured sketch'}}]}:empty();
    map?.getSource('sss-sketch')?.setData(sketch);
    try{if(points.length)localStorage.setItem('sss-map-sketch-v1',JSON.stringify(sketch));else localStorage.removeItem('sss-map-sketch-v1');}catch{}
    window.dispatchEvent(new CustomEvent('sss:map-sketch',{detail:clone(sketch)}));
    $('#sketch-status').textContent=points.length?points.length+' vertices · unmeasured sketch':'Click Draw line, then click the map. Finish before inspecting features.';
  }
  function setupSketch(){
    map.addSource('sss-sketch',{type:'geojson',data:empty()});
    map.addLayer({id:'sss-sketch-line',type:'line',source:'sss-sketch',filter:['==',['geometry-type'],'LineString'],paint:{'line-color':'#FF6622','line-width':3,'line-dasharray':[2,1]}});
    map.addLayer({id:'sss-sketch-point',type:'circle',source:'sss-sketch',filter:['==',['geometry-type'],'Point'],paint:{'circle-color':'#FF6622','circle-radius':5}});
    try{const saved=JSON.parse(localStorage.getItem('sss-map-sketch-v1')||'null'),geometry=saved?.features?.[0]?.geometry;const coordinates=geometry?.type==='LineString'?geometry.coordinates:geometry?.type==='Point'?[geometry.coordinates]:[];if(coordinates.every(p=>Array.isArray(p)&&p.length>=2&&Number.isFinite(p[0])&&Number.isFinite(p[1])&&Math.abs(p[0])<=180&&Math.abs(p[1])<=90))points=coordinates.map(p=>p.slice(0,2));}catch{}
    updateSketch();
    $('#sketch-draw').onclick=()=>{drawing=!drawing;$('#sketch-draw').textContent=drawing?'Finish line':'Draw line';$('#sketch-draw').setAttribute('aria-pressed','false'===String(!drawing));map.getCanvas().style.cursor=drawing?'crosshair':'';};
    $('#sketch-undo').onclick=()=>{points.pop();updateSketch();};
    $('#sketch-clear').onclick=()=>{stopDrawing();points=[];updateSketch();};
    $('#sketch-export').onclick=()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(sketch,null,2)],{type:'application/geo+json'}));const a=document.createElement('a');a.href=url;a.download='sss-map-sketch.geojson';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
  }
  app.destroy=()=>{if(destroyed)return;destroyed=true;imageryPanel?.destroy();extractor?.destroy();cad?.destroy();for(const dispose of disposers)dispose();municipal?.destroy();layers?.destroy();references?.destroy();for(const source of rangeSources)source.destroy();map?.remove();};
  window.addEventListener('pagehide',event=>{if(!event.persisted)app.destroy();},{once:true});
}
start().catch(error=>{console.error(error);if(root){const status=root.querySelector('#map-status');status.hidden=false;status.textContent='The map could not initialize. Open Sources and downloads or browse the municipal standards directory.';}});
