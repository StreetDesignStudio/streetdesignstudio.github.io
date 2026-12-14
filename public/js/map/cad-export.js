import {CAD_LIMITS,CAD_CRS,METRES_PER_US_SURVEY_FOOT,validateBounds,measureBounds,clipGeometry,createProjector} from './cad-geometry.js?v=20261214c';
import {SCALES,SHEET_SIZES,DEFAULT_SHEET,layoutSheets,projectedBounds,unproject} from './sheet-layout.js?v=20261214d';

const empty=()=>({type:'FeatureCollection',features:[]});
const number=value=>Number(value).toLocaleString();
const clone=value=>JSON.parse(JSON.stringify(value));

// Transfer visible data only. Jurisdiction polygons include artificial tile seams
// inside a city. The reach outline, pins, selection and previews are also map UI.
function transferable(feature){
  const id=feature?.layer?.id||feature?.layerId||'', layout=feature?.layer?.layout;
  if(layout?.visibility==='none'||(layout?.['text-field']&&!layout['icon-image']))return false;
  return /^(?:dl-|ref-|reference-|atlas-(?:highways|stops)$)/.test(id);
}

function classifyRenderedLayer(lid,properties){
  // Do this before the general road and curb rules. These layers are
  // otherwise indistinguishable from each other in the CAD workspace.
  if(/red_curb|curb_paint|curb_markings/i.test(lid))return {name:'E-CURB-PAINT',color:'#DC2626',aci:1,linetype:'CONTINUOUS'};
  if(/hydrant/i.test(lid))return {name:'E-HYDRANT',color:'#DC2626',aci:1,linetype:'CONTINUOUS'};
  if(/street_lights|burpas_lights/i.test(lid))return {name:'E-LIGHT',color:'#FACC15',aci:2,linetype:'CONTINUOUS'};
  if(/utility_poles|burpas_poles/i.test(lid))return {name:'E-POLE',color:'#64748B',aci:8,linetype:'CONTINUOUS'};
  if(/street_trees/i.test(lid))return {name:'E-TREE',color:'#15803D',aci:3,linetype:'CONTINUOUS'};
  if(/parcels/i.test(lid))return {name:'E-PARCEL',color:'#94A3B8',aci:8,linetype:'CONTINUOUS'};
  if(/drainage/i.test(lid))return {name:'E-DRAIN',color:'#38BDF8',aci:4,linetype:'CONTINUOUS'};
  if(/parking_meters|(?:^|_)meters(?:-|$)/i.test(lid))return {name:'E-METER',color:'#14B8A6',aci:130,linetype:'CONTINUOUS'};
  if(/sweeping/i.test(lid))return {name:'E-SWEEP',color:'#14B8A6',aci:130,linetype:'CONTINUOUS'};
  if(/preferential|meter_districts/i.test(lid))return {name:'E-PARKING',color:'#14B8A6',aci:130,linetype:'CONTINUOUS'};
  if(/ramp_adt/i.test(lid))return {name:'E-COUNT',color:'#A78BFA',aci:6,linetype:'CONTINUOUS'};
  if(/other_roadside/i.test(lid))return {name:'E-ROADSIDE',color:'#64748B',aci:8,linetype:'CONTINUOUS'};
  if(properties?.asset==='Signalized intersection')return {name:'E-CONTROL',color:'#FACC15',aci:2,linetype:'CONTINUOUS'};
  if(/back_sidewalk|sidewalk/i.test(lid))return {name:'E-SIDEWALK',color:'#CBD5E1',aci:9,linetype:'CONTINUOUS'};
  if(/driveway/i.test(lid))return {name:'E-DRIVEWAY',color:'#D97706',aci:40,linetype:'CONTINUOUS'};
  if(/ramp/i.test(lid))return {name:'E-RAMP',color:'#EC4899',aci:210,linetype:'CONTINUOUS'};
  if(/curb|kerb/i.test(lid))return {name:'E-CURB',color:'#94A3B8',aci:8,linetype:'CONTINUOUS'};
  if(/intersection_control/i.test(lid))return {name:'E-CONTROL',color:'#FACC15',aci:2,linetype:'CONTINUOUS'};
  if(/centerline|road|highway/i.test(lid))return {name:'E-ROAD-CL',color:'#F59E0B',aci:30,linetype:'DASHED'};
  if(/signal/i.test(lid))return {name:'E-SIGNAL',color:'#FACC15',aci:2,linetype:'CONTINUOUS'};
  if(/speed/i.test(lid))return {name:'E-SPEED',color:'#38BDF8',aci:4,linetype:'CONTINUOUS'};
  if(/bike|active/i.test(lid))return {name:'E-BIKE',color:'#3C9002',aci:74,linetype:'CONTINUOUS'};
  if(/volume|counts?(?:[-_]|$)|tmc|adt|aadt/i.test(lid))return {name:'E-COUNT',color:'#A78BFA',aci:6,linetype:'CONTINUOUS'};
  if(/sign|stop_yield/i.test(lid))return {name:'E-SIGN',color:'#F87171',aci:1,linetype:'CONTINUOUS'};
  if(/transit|bus_shelters|^atlas-stops$/i.test(lid))return {name:'E-TRANSIT',color:'#A855F7',aci:200,linetype:'CONTINUOUS'};
  if(/meter|parking|sweeping/i.test(lid))return {name:'E-PARKING',color:'#14B8A6',aci:130,linetype:'CONTINUOUS'};
  if(/sketch/i.test(lid))return {name:'E-SKETCH',color:'#FF6622',aci:30,linetype:'CONTINUOUS'};
  return {name:'E-MAP-REF',color:'#94A3B8',aci:8,linetype:'CONTINUOUS'};
}

function collectClippedParts(geometry,out){
  if(!geometry)return;
  if(geometry.type==='Point')out.points.push(geometry.coordinates);
  else if(geometry.type==='MultiPoint')for(const p of geometry.coordinates)out.points.push(p);
  else if(geometry.type==='LineString'&&geometry.coordinates.length>=2)out.paths.push(geometry.coordinates);
  else if(geometry.type==='MultiLineString')for(const line of geometry.coordinates)if(line.length>=2)out.paths.push(line);
  else if(geometry.type==='GeometryCollection')for(const child of geometry.geometries||[])collectClippedParts(child,out);
}

/**
 * Build a clipped, PROJ-verified local-feet Map-to-CAD workspace transfer payload.
 * Uses exact Liang-Barsky bounds clipping and State Plane / UTM projection from cad-geometry.js.
 */
export function buildWorkspaceTransferPayload({renderedFeatures=[],sketchFeatures=[],bounds,crs='EPSG:2229',maxItems=1500}){
  const b=bounds.slice();
  const cx=(b[0]+b[2])/2,cy=(b[1]+b[3])/2;
  const crsSpec=CAD_CRS[crs]||CAD_CRS['EPSG:2229'];
  let projector,originXY,usedFallback=false;
  const toFeet=crsSpec.units==='metres'?(1/METRES_PER_US_SURVEY_FOOT):1;
  try{
    projector=createProjector(crsSpec.code);
    originXY=projector([cx,cy]);
  }catch{
    usedFallback=true;
    const ftPerDegLat=364567.2,ftPerDegLon=ftPerDegLat*Math.cos(cy*Math.PI/180);
    projector=([lon,lat])=>[(lon-cx)*ftPerDegLon,(lat-cy)*ftPerDegLat];
    originXY=[0,0];
  }
  const proj=pt=>{
    const xy=projector(pt);
    const scale=usedFallback?1:toFeet;
    return [Number(((xy[0]-originXY[0])*scale).toFixed(2)),Number(((xy[1]-originXY[1])*scale).toFixed(2))];
  };
  const items=[],layerMeta=new Map(),layerCounts=Object.create(null),seen=new Set();
  const registerLayer=(name,color,aci=7,linetype='CONTINUOUS')=>{
    if(!layerMeta.has(name))layerMeta.set(name,{name,color,aci,linetype});
  };
  const countLayer=name=>{layerCounts[name]=(layerCounts[name]||0)+1;};
  let skippedOutsideBounds=0;

  // Use the saved sketch once and apply the same clipping as the visible layers.
  const sketches=sketchFeatures.map(f=>({layerId:'sketch',geometry:f?.geometry,properties:{name:'SKETCH-PT'}}));
  for(const feat of [...renderedFeatures.filter(transferable),...sketches]){
    if(items.length>=maxItems)break;
    const lid=String(feat.layer?.id||feat.layerId);
    const g=feat?.geometry;if(!g)continue;
    let clipped;
    try{clipped=clipGeometry(g,b);}catch{continue;}
    if(!clipped){skippedOutsideBounds++;continue;}
    const spec=classifyRenderedLayer(lid,feat.properties);
    const props=feat.properties||{};
    const record={layer:lid,source:feat.source,sourceLayer:feat.sourceLayer,
      id:props.source_id??props.id??feat.id,jurisdiction:props.jurisdiction??props.city};
    const parts={points:[],paths:[]};
    collectClippedParts(clipped,parts);
    if(!parts.points.length&&!parts.paths.length){skippedOutsideBounds++;continue;}
    registerLayer(spec.name,spec.color,spec.aci,spec.linetype);
    for(const path of parts.paths){
      if(items.length>=maxItems)break;
      const pts=path.map(proj);
      const closed=pts.length>=3&&pts[0][0]===pts[pts.length-1][0]&&pts[0][1]===pts[pts.length-1][1];
      const cleanPts=closed?pts.slice(0,-1):pts;
      if(cleanPts.length<2)continue;
      const key=`${spec.name}:${JSON.stringify([record.source,record.sourceLayer,record.id,record.jurisdiction])}:L:${closed?1:0}:${cleanPts.map(p=>p[0]+','+p[1]).join(';')}`;
      if(seen.has(key))continue;seen.add(key);
      items.push({kind:'polygon',record,layer:spec.name,color:spec.color,aci:spec.aci,linetype:spec.linetype,closed,pts:cleanPts});
      countLayer(spec.name);
    }
    // A shared post can carry several records. Collapse repeated style/tile hits
    // only when the source, record and coordinates agree.
    if(!parts.points.length)continue;
    const properties=feat.properties||{};
    const identity=JSON.stringify([feat.source,feat.sourceLayer,feat.id,
      Object.keys(properties).sort().map(k=>[k,properties[k]])]);
    const label=String(properties.name||properties.sgn_code||properties.code||properties.label||properties.control||spec.name);
    for(const pt of parts.points){
      if(items.length>=maxItems)break;
      const xy=proj(pt);
      const key=`${spec.name}:P:${xy[0]},${xy[1]}:${identity}`;
      if(seen.has(key))continue;seen.add(key);
      items.push({kind:'point',record,layer:spec.name,color:spec.color,aci:spec.aci,pt:xy,label,size:3});
      countLayer(spec.name);
    }
  }

  registerLayer('E-MAP-FRAME','#64748B',8,'DASHED');
  const c1=proj([b[0],b[1]]),c2=proj([b[2],b[1]]),c3=proj([b[2],b[3]]),c4=proj([b[0],b[3]]);
  items.push({kind:'polygon',layer:'E-MAP-FRAME',color:'#64748B',aci:8,linetype:'DASHED',closed:true,pts:[c1,c2,c3,c4]});
  countLayer('E-MAP-FRAME');

  return {
    version:2,
    title:`MAP ${cy.toFixed(4)}, ${cx.toFixed(4)}`,
    centerLonLat:[Number(cx.toFixed(6)),Number(cy.toFixed(6))],
    boundsGeographic:b,
    crs:usedFallback?'LOCAL-APPROX':crsSpec.code,
    crsName:usedFallback?'Local tangent approximation (outside SoCal CRS extent)':crsSpec.name,
    datumOperation:usedFallback?'Approximate local feet':crsSpec.datumOperation,
    units:'us-survey-feet',
    originProjected:[Number(originXY[0].toFixed(3)),Number(originXY[1].toFixed(3))],
    clippedToBounds:true,
    skippedOutsideBounds,
    layerCounts,
    source:'Street Design Studio Unified Map (Published PMTiles / Municipal GIS / OSM)',
    accuracyNote:usedFallback
      ?'Approximate GIS/OSM geometry in local feet. Preliminary reference (not survey-grade). Signal sites identify intersections. Verify equipment positions in the field.'
      :`Projected in ${crsSpec.code} (${crsSpec.name}) into local workspace feet relative to bounds center (${(Math.round(originXY[0]*2)/2).toFixed(1)}, ${(Math.round(originXY[1]*2)/2).toFixed(1)}) and clipped to the selected area. Preliminary reference (not survey-grade). Signal sites identify intersections. Verify equipment positions in the field.`,
    layers:[...layerMeta.values()],
    items
  };
}

export function createCADExport(ctx,{getLayers,getContextLayers,getContextNames,getSketch,stopDrawing}){
  const {root,map}=ctx,$=id=>root.querySelector('#'+id),panel=$('map-cad-panel');
  let bounds=null,selecting=false,corner=null,busy=false,worker=null,job=0,timer=null,report=null,objectURL=null,acquisition=null;
  const source='sds-cad-selection';
  map.addSource(source,{type:'geojson',data:empty()});
  map.addLayer({id:source+'-fill',source,type:'fill',paint:{'fill-color':['case',['get','valid'],'#00574A','#B0322C'],'fill-opacity':.10}});
  map.addLayer({id:source+'-line',source,type:'line',paint:{'line-color':['case',['get','valid'],'#00574A','#B0322C'],'line-width':2.5,'line-dasharray':[3,2]}});
  const note=(text,error=false)=>{$('cad-status').textContent=text;$('cad-status').classList.toggle('um-cad-error',error);};
  /* Plan sheets: sheet size, plan scale, base map attached as a reference or drawn in the sheet file. */
  const sheetSource='sds-cad-sheets';
  map.addSource(sheetSource,{type:'geojson',data:empty()});
  map.addLayer({id:sheetSource+'-line',source:sheetSource,type:'line',paint:{'line-color':'#C2410C','line-width':1.5}});
  const sheetBox=document.createElement('fieldset');sheetBox.id='cad-sheets';sheetBox.className='um-cad-sheets';
  sheetBox.innerHTML=`<legend>Plan sheets</legend>
    <div class="um-cad-sheet-row"><label for="cad-sheet-size">Sheet<select id="cad-sheet-size">${SHEET_SIZES.map(s=>`<option value="${s.id}"${s.id===DEFAULT_SHEET.size?' selected':''}>${s.label}</option>`).join('')}</select></label>
    <label for="cad-sheet-scale">Scale<select id="cad-sheet-scale">${SCALES.map(s=>`<option value="${s}"${s===DEFAULT_SHEET.scale?' selected':''}>1 in = ${s} ft</option>`).join('')}</select></label></div>
    <label class="um-cad-check" for="cad-sheet-xref"><input id="cad-sheet-xref" type="checkbox" checked> Attach the base map as an external reference (basemap.dwg + sheets.dwg)</label>
    <p id="cad-sheet-count" class="um-cad-area">Select an area to lay out sheets.</p>
    <button id="cad-sheets-download" class="um-cad-download" type="button" disabled>Download base map + sheets</button>`;
  $('cad-download').after(sheetBox);
  let sheetLayout=null;
  function refreshSheets(){
    sheetLayout=null;let message='Select an area to lay out sheets.',error=false,data=empty();
    if(bounds&&isValid(bounds)){
      try{
        const crs=$('cad-crs').value,size=$('cad-sheet-size').value,scale=Number($('cad-sheet-scale').value);
        sheetLayout=layoutSheets(projectedBounds(bounds,crs),size,scale,CAD_CRS[crs].units);
        const seed=[(bounds[0]+bounds[2])/2,(bounds[1]+bounds[3])/2],n=sheetLayout.sheets.length;
        data={type:'FeatureCollection',features:sheetLayout.sheets.map(s=>{const [x0,y0,x1,y1]=s.bounds;
          return {type:'Feature',properties:{name:s.name},geometry:{type:'LineString',coordinates:[[x0,y0],[x1,y0],[x1,y1],[x0,y1],[x0,y0]].map(p=>unproject(p,crs,seed))}};})};
        message=`${n} ${n===1?'sheet':'sheets'} (${sheetLayout.cols} across, ${sheetLayout.rows} down) · ${sheetLayout.size.label} · 1 in = ${scale} ft`;
      }catch(problem){message=problem.message;error=true;}
    }
    map.getSource(sheetSource)?.setData(panel.hidden?empty():data);
    $('cad-sheet-count').textContent=message;$('cad-sheet-count').classList.toggle('um-cad-error',error);
    $('cad-sheets-download').textContent=$('cad-sheet-xref').checked?'Download base map + sheets (.zip)':'Download sheets with base map (.dwg)';
    $('cad-sheets-download').disabled=!sheetLayout||!layerNames().length||selecting;
  }
  function isValid(value){try{return validateBounds(value);}catch{return null;}}
  function outline(value){
    const geometry=value?{type:'Feature',properties:{valid:!!isValid(value)},geometry:{type:'Polygon',coordinates:[[[value[0],value[1]],[value[2],value[1]],[value[2],value[3]],[value[0],value[3]],[value[0],value[1]]]]}}:empty();
    map.getSource(source)?.setData(geometry);
  }
  function areaLabel(value){
    if(!value)return 'No area selected · maximum 1 sq mi';
    try{const size=measureBounds(value);const wFt=(Math.round((size.widthM/.3048)*2)/2).toFixed(1);const hFt=(Math.round((size.heightM/.3048)*2)/2).toFixed(1);return `${size.areaSqMi.toFixed(4)} sq mi · ${wFt} × ${hFt} ft`;}
    catch{return 'Select two different corners of the export area.';}
  }
  function sketchLayer(){const features=getSketch()?.features||[];return features.length?[{id:'user-sketch',name:'Map sketch',color:'#FF6622',features,source:{name:'User-drawn map sketch'},geometryRole:'Unmeasured map sketch'}]:[];}
  /* Rows that only place text (street names) have no linework to export; leave them out instead of stopping the export. */
  const exportLayers=()=>getLayers().filter(l=>l.members?.length||Array.isArray(l.features)||(Array.isArray(l.tiles)&&l.tiles.length>0));
  function layerNames(){return [...exportLayers().map(l=>l.name),...getContextNames(),...sketchLayer().map(l=>l.name)];}
  function refresh(){
    if(busy)return;
    const names=layerNames();$('cad-layer-count').textContent=`${names.length} enabled ${names.length===1?'layer':'layers'}`;
    $('cad-layer-list').replaceChildren(...names.map(name=>{const li=document.createElement('li');li.textContent=name;return li;}));
    $('cad-empty-layers').hidden=names.length>0;
    $('cad-area').textContent=areaLabel(bounds);
    $('cad-download').disabled=!bounds||!isValid(bounds)||!names.length||selecting;
    refreshSheets();
  }
  function stopSelecting(){selecting=false;corner=null;$('cad-draw').setAttribute('aria-pressed','false');$('cad-draw').textContent='Draw area';map.getCanvas().style.cursor='';outline(bounds);refresh();}
  function setBounds(value){
    bounds=value?.slice()||null;report=null;$('cad-report').hidden=true;stopSelecting();
    try{if(bounds){validateBounds(bounds);note('Area ready. Enabled map layers will become separate CAD layers.');}else note('Draw an area, or zoom in and use the current view.');}
    catch(error){note(error.message,true);}
    refresh();
  }
  function open(){panel.hidden=false;$('card').hidden=true;refresh();$('cad-draw').focus();}
  function cancel(message='Export canceled. No partial drawing was downloaded.'){
    job++;acquisition?.abort();acquisition=null;worker?.terminate();worker=null;clearTimeout(timer);timer=null;busy=false;
    panel.setAttribute('aria-busy','false');$('cad-controls').disabled=false;$('cad-cancel').hidden=true;refresh();
    if(message)note(message);
  }
  function hide(){if(busy)cancel();stopSelecting();panel.hidden=true;map.getSource(sheetSource)?.setData(empty());}
  function close(){hide();$('map-cad-open').focus();}
  function download(bytes,name,type){
    if(objectURL)URL.revokeObjectURL(objectURL);
    objectURL=URL.createObjectURL(new Blob([bytes],{type}));
    const link=document.createElement('a');link.href=objectURL;link.download=name;document.body.append(link);link.click();link.remove();
    const ownedURL=objectURL;setTimeout(()=>{URL.revokeObjectURL(ownedURL);if(objectURL===ownedURL)objectURL=null;},60000);
  }
  async function exportDrawing(sheets=null){
    if(busy)return;
    try{validateBounds(bounds);}catch(error){note(error.message,true);return;}
    const current=++job,selection=bounds.slice(),crs=$('cad-crs').value;
    const selected=clone(exportLayers()),sketch=clone(sketchLayer());
    busy=true;report=null;$('cad-report').hidden=true;$('cad-controls').disabled=true;$('cad-cancel').hidden=false;panel.setAttribute('aria-busy','true');
    note('Reading the selected map layers…');
    timer=setTimeout(()=>{if(current===job)cancel('The export took longer than 2 minutes. Choose fewer layers or a smaller area.');},120000);
    try{
      acquisition=new AbortController();
      const context=await getContextLayers(selection,{signal:acquisition.signal,maxBytes:CAD_LIMITS.maxSourceBytes});
      if(current!==job)return;
      acquisition=null;
      const layers=[...selected,...clone(context.layers||[]),...sketch];
      if(!layers.length)throw Error('Turn on at least one vector layer to export.');
      worker=new Worker(new URL('./cad-export-worker.js?v=20261214d',import.meta.url),{type:'module'});
      worker.onerror=event=>{if(current===job){cancel('');note(event.message||'The export worker could not start. Reload this page and retry.',true);}};
      worker.onmessage=({data})=>{
        if(current!==job)return;
        if(data.type==='progress'){note(data.message);return;}
        if(data.type==='error'){cancel('');note(data.message,true);return;}
        if(data.type==='complete'){
          report=data.report;const stamp=report.exportedAt.replace(/[-:]/g,'').slice(0,15);
          const place=`${((selection[1]+selection[3])/2).toFixed(4)}_${((selection[0]+selection[2])/2).toFixed(4)}`;
          const stem=`SDS-MAP_${place}_${crs.replace(':','-')}_${stamp}`;
          if(data.kind==='sheets')download(data.bytes,`${stem}_${data.file}`,data.mime);
          else download(data.bytes,`${stem}.dwg`,'application/acad');
          worker?.terminate();worker=null;clearTimeout(timer);timer=null;busy=false;$('cad-controls').disabled=false;$('cad-cancel').hidden=true;panel.setAttribute('aria-busy','false');
          note(data.kind==='sheets'
            ?`${report.sheets.count} ${report.sheets.count===1?'sheet':'sheets'} ready at ${report.sheets.scale} on ${report.sheets.size}: ${number(report.stats.entities)} entities on ${number(report.layers.length)} layers · ${(report.dwgBytes/1048576).toFixed(2)} MiB.`
            :`DWG ready: ${number(report.stats.entities)} entities on ${number(report.layers.length)} layers · ${(report.dwgBytes/1048576).toFixed(2)} MiB.`);
          $('cad-report').hidden=false;refresh();
        }
      };
      worker.postMessage({layers,bounds:selection,crs,contextBytes:context.transferBytes||0,contextDecodedBytes:context.decodedBytes||0,...(sheets?{sheets}:{})});
    }catch(error){if(current===job){cancel('');note(error.message,true);}}
  }
  function sendToCadWorkspace(){
    const b=bounds||(()=>{const mb=map.getBounds();return [mb.getWest(),mb.getSouth(),mb.getEast(),mb.getNorth()];})();
    const crs=$('cad-crs')?.value||'EPSG:2229';
    let rendered=[];
    try{
      const p1=map.project([b[0],b[3]]),p2=map.project([b[2],b[1]]);
      rendered=map.queryRenderedFeatures([[Math.min(p1.x,p2.x),Math.min(p1.y,p2.y)],[Math.max(p1.x,p2.x),Math.max(p1.y,p2.y)]])||[];
    }catch(_){}
    const payload=buildWorkspaceTransferPayload({
      renderedFeatures:rendered,
      sketchFeatures:getSketch()?.features||[],
      bounds:b,
      crs
    });
    try{localStorage.setItem('sds_map_to_cad_transfer_v1',JSON.stringify(payload));}catch(err){note('Could not store map transfer in browser storage.',true);return;}
    note(`Prepared ${payload.items.length} clipped features on ${payload.layers.length} CAD layers (${payload.crs}). Opening CAD Workspace…`);
    window.location.href=ctx.siteURL('blocklab/#workspace&import=map');
  }

  $('map-cad-open').onclick=open;$('cad-close').onclick=close;
  if($('cad-send-ws'))$('cad-send-ws').onclick=sendToCadWorkspace;
  $('cad-draw').onclick=()=>{
    if(selecting){stopSelecting();note('Area selection canceled.');return;}
    stopDrawing();selecting=true;corner=null;$('cad-draw').setAttribute('aria-pressed','true');$('cad-draw').textContent='Cancel drawing';
    ctx.foldLayers(true);$('card').hidden=true;map.getCanvas().style.cursor='crosshair';refresh();note('Click the first corner on the map, then the opposite corner. Escape cancels.');
  };
  $('cad-use-view').onclick=()=>{const b=map.getBounds();setBounds([b.getWest(),b.getSouth(),b.getEast(),b.getNorth()]);};
  $('cad-clear').onclick=()=>setBounds(null);
  $('cad-change-layers').onclick=()=>{stopSelecting();ctx.foldLayers(false);if(innerWidth<760)panel.hidden=true;$('map-layer-filter').focus();};
  $('cad-download').onclick=()=>exportDrawing();
  $('cad-sheets-download').onclick=()=>exportDrawing({size:$('cad-sheet-size').value,scale:Number($('cad-sheet-scale').value),xref:$('cad-sheet-xref').checked});
  $('cad-cancel').onclick=()=>cancel();
  $('cad-report').onclick=()=>{if(report)download(JSON.stringify(report,null,2)+'\n','SDS-MAP-export-details.json','application/json');};
  const makeBounds=(a,b)=>[Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.max(a[0],b[0]),Math.max(a[1],b[1])];
  const onMove=event=>{if(selecting&&corner){const preview=makeBounds(corner,[event.lngLat.lng,event.lngLat.lat]);outline(preview);$('cad-area').textContent=areaLabel(preview);}};
  map.on('mousemove',onMove);
  const refreshSoon=()=>{if(!panel.hidden&&!busy)queueMicrotask(refresh);};
  root.addEventListener('click',refreshSoon);root.addEventListener('change',refreshSoon);
  refresh();
  $('map-cad-open').disabled=false;
  return {
    open,hide,setBounds,stopSelecting,sendToCadWorkspace,getBounds:()=>bounds?.slice()||null,
    hitTest(event){if(!selecting)return false;const point=[event.lngLat.lng,event.lngLat.lat];if(!corner){corner=point;note('Click the opposite corner. The area must be 1 sq mi or less.');}else setBounds(makeBounds(corner,point));return true;},
    escape(){if(selecting){stopSelecting();note('Area selection canceled.');return true;}if(!panel.hidden){close();return true;}return false;},
    reset(){cancel('');stopSelecting();setBounds(null);panel.hidden=true;},
    destroy(){cancel('');map.off('mousemove',onMove);root.removeEventListener('click',refreshSoon);root.removeEventListener('change',refreshSoon);if(objectURL)URL.revokeObjectURL(objectURL);}
  };
}
