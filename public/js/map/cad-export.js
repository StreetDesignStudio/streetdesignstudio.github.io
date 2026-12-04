import {CAD_LIMITS,validateBounds,measureBounds} from './cad-geometry.js';

const empty=()=>({type:'FeatureCollection',features:[]});
const number=value=>Number(value).toLocaleString();
const clone=value=>JSON.parse(JSON.stringify(value));

export function createCADExport(ctx,{getLayers,getContextLayers,getContextNames,getSketch,stopDrawing}){
  const {root,map}=ctx,$=id=>root.querySelector('#'+id),panel=$('map-cad-panel');
  let bounds=null,selecting=false,corner=null,busy=false,worker=null,job=0,timer=null,report=null,objectURL=null,acquisition=null;
  const source='sds-cad-selection';
  map.addSource(source,{type:'geojson',data:empty()});
  map.addLayer({id:source+'-fill',source,type:'fill',paint:{'fill-color':['case',['get','valid'],'#00574A','#B0322C'],'fill-opacity':.10}});
  map.addLayer({id:source+'-line',source,type:'line',paint:{'line-color':['case',['get','valid'],'#00574A','#B0322C'],'line-width':2.5,'line-dasharray':[3,2]}});
  const note=(text,error=false)=>{$('cad-status').textContent=text;$('cad-status').classList.toggle('um-cad-error',error);};
  function isValid(value){try{return validateBounds(value);}catch{return null;}}
  function outline(value){
    const geometry=value?{type:'Feature',properties:{valid:!!isValid(value)},geometry:{type:'Polygon',coordinates:[[[value[0],value[1]],[value[2],value[1]],[value[2],value[3]],[value[0],value[3]],[value[0],value[1]]]]}}:empty();
    map.getSource(source)?.setData(geometry);
  }
  function areaLabel(value){
    if(!value)return 'No area selected · maximum 1 sq mi';
    try{const size=measureBounds(value);return `${size.areaSqMi.toFixed(4)} sq mi · ${Math.round(size.widthM/.3048).toLocaleString()} × ${Math.round(size.heightM/.3048).toLocaleString()} ft`;}
    catch{return 'Select two different corners of the export area.';}
  }
  function sketchLayer(){const features=getSketch()?.features||[];return features.length?[{id:'user-sketch',name:'Map sketch',color:'#FF6622',features,source:{name:'User-drawn map sketch'},geometryRole:'Unmeasured map sketch'}]:[];}
  function layerNames(){return [...getLayers().map(l=>l.name),...getContextNames(),...sketchLayer().map(l=>l.name)];}
  function refresh(){
    if(busy)return;
    const names=layerNames();$('cad-layer-count').textContent=`${names.length} enabled ${names.length===1?'layer':'layers'}`;
    $('cad-layer-list').replaceChildren(...names.map(name=>{const li=document.createElement('li');li.textContent=name;return li;}));
    $('cad-empty-layers').hidden=names.length>0;
    $('cad-area').textContent=areaLabel(bounds);
    $('cad-download').disabled=!bounds||!isValid(bounds)||!names.length||selecting;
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
  function hide(){if(busy)cancel();stopSelecting();panel.hidden=true;}
  function close(){hide();$('map-cad-open').focus();}
  function download(bytes,name,type){
    if(objectURL)URL.revokeObjectURL(objectURL);
    objectURL=URL.createObjectURL(new Blob([bytes],{type}));
    const link=document.createElement('a');link.href=objectURL;link.download=name;document.body.append(link);link.click();link.remove();
    const ownedURL=objectURL;setTimeout(()=>{URL.revokeObjectURL(ownedURL);if(objectURL===ownedURL)objectURL=null;},60000);
  }
  async function exportDrawing(){
    if(busy)return;
    try{validateBounds(bounds);}catch(error){note(error.message,true);return;}
    const current=++job,selection=bounds.slice(),crs=$('cad-crs').value;
    const selected=clone(getLayers()),sketch=clone(sketchLayer());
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
      worker=new Worker(new URL('./cad-export-worker.js',import.meta.url),{type:'module'});
      worker.onerror=event=>{if(current===job){cancel('');note(event.message||'The export worker could not start. Reload this page and retry.',true);}};
      worker.onmessage=({data})=>{
        if(current!==job)return;
        if(data.type==='progress'){note(data.message);return;}
        if(data.type==='error'){cancel('');note(data.message,true);return;}
        if(data.type==='complete'){
          report=data.report;const stamp=report.exportedAt.replace(/[-:]/g,'').slice(0,15);
          const place=`${((selection[1]+selection[3])/2).toFixed(4)}_${((selection[0]+selection[2])/2).toFixed(4)}`;
          download(data.bytes,`SDS-MAP_${place}_${crs.replace(':','-')}_${stamp}.dwg`,'application/acad');
          worker?.terminate();worker=null;clearTimeout(timer);timer=null;busy=false;$('cad-controls').disabled=false;$('cad-cancel').hidden=true;panel.setAttribute('aria-busy','false');
          note(`DWG ready: ${number(report.stats.entities)} entities on ${number(report.layers.length)} layers · ${(report.dwgBytes/1048576).toFixed(2)} MiB.`);
          $('cad-report').hidden=false;refresh();
        }
      };
      worker.postMessage({layers,bounds:selection,crs,contextBytes:context.transferBytes||0,contextDecodedBytes:context.decodedBytes||0});
    }catch(error){if(current===job){cancel('');note(error.message,true);}}
  }
  function sendToCadWorkspace(){
    const b=bounds||(()=>{const mb=map.getBounds();return [mb.getWest(),mb.getSouth(),mb.getEast(),mb.getNorth()];})();
    const cx=(b[0]+b[2])/2,cy=(b[1]+b[3])/2;
    const ftPerDegLat=364567.2,ftPerDegLon=ftPerDegLat*Math.cos(cy*Math.PI/180);
    const proj=([lon,lat])=>[Number(((lon-cx)*ftPerDegLon).toFixed(2)),Number(((lat-cy)*ftPerDegLat).toFixed(2))];
    const items=[];
    const layerMeta=new Map();
    const registerLayer=(name,color,aci=7,linetype='CONTINUOUS')=>{if(!layerMeta.has(name))layerMeta.set(name,{name,color,aci,linetype});};

    // 1. Pull rendered vector features in viewport/bounds from MapLibre
    try{
      const p1=map.project([b[0],b[3]]),p2=map.project([b[2],b[1]]);
      const rendered=map.queryRenderedFeatures([[Math.min(p1.x,p2.x),Math.min(p1.y,p2.y)],[Math.max(p1.x,p2.x),Math.max(p1.y,p2.y)]])||[];
      const seen=new Set();
      for(const feat of rendered){
        if(items.length>=1500)break;
        const lid=String(feat.layer?.id||'');
        if(!lid||lid.startsWith('background')||lid.startsWith('sss-base-')||lid.startsWith('sds-cad-selection')||lid.startsWith('atlas-land'))continue;
        let cadLayer='E-MAP-REF',color='#94A3B8',aci=8,lt='CONTINUOUS';
        if(/curb|sidewalk|kerb/i.test(lid)){cadLayer='E-CURB';color='#94A3B8';aci=8;}
        else if(/centerline|road|street|highway/i.test(lid)){cadLayer='E-ROAD-CL';color='#F59E0B';aci=30;lt='DASHED';}
        else if(/signal/i.test(lid)){cadLayer='E-SIGNAL';color='#FACC15';aci=2;}
        else if(/speed/i.test(lid)){cadLayer='E-SPEED';color='#38BDF8';aci=4;}
        else if(/bike|active/i.test(lid)){cadLayer='E-BIKE';color='#3C9002';aci=74;}
        else if(/volume|count|tmc/i.test(lid)){cadLayer='E-COUNT';color='#A78BFA';aci=6;}
        else if(/sketch/i.test(lid)){cadLayer='E-SKETCH';color='#FF6622';aci=30;}
        registerLayer(cadLayer,color,aci,lt);
        const g=feat.geometry;if(!g)continue;
        const key=cadLayer+':'+g.type+':'+JSON.stringify(g.coordinates).slice(0,48);
        if(seen.has(key))continue;seen.add(key);
        if(g.type==='LineString'&&g.coordinates.length>=2){
          items.push({kind:'polygon',layer:cadLayer,color,aci,linetype:lt,closed:false,pts:g.coordinates.map(proj)});
        }else if(g.type==='MultiLineString'){
          for(const line of g.coordinates)if(line.length>=2)items.push({kind:'polygon',layer:cadLayer,color,aci,linetype:lt,closed:false,pts:line.map(proj)});
        }else if(g.type==='Polygon'&&g.coordinates[0]?.length>=3){
          items.push({kind:'polygon',layer:cadLayer,color,aci,linetype:lt,closed:true,pts:g.coordinates[0].map(proj)});
        }else if(g.type==='Point'){
          items.push({kind:'point',layer:cadLayer,color,aci,pt:proj(g.coordinates),label:String(feat.properties?.name||feat.properties?.code||cadLayer),size:3});
        }
      }
    }catch(_){}

    // 2. Always include user sketch + selection boundary frame
    for(const sf of (getSketch()?.features||[])){
      registerLayer('E-SKETCH','#FF6622',30,'CONTINUOUS');
      if(sf.geometry?.type==='LineString'&&sf.geometry.coordinates.length>=2){
        items.push({kind:'polygon',layer:'E-SKETCH',color:'#FF6622',aci:30,closed:false,pts:sf.geometry.coordinates.map(proj)});
      }else if(sf.geometry?.type==='Point'){
        items.push({kind:'point',layer:'E-SKETCH',color:'#FF6622',aci:30,pt:proj(sf.geometry.coordinates),label:'SKETCH-PT',size:3});
      }
    }
    registerLayer('E-MAP-FRAME','#64748B',8,'DASHED');
    const c1=proj([b[0],b[1]]),c2=proj([b[2],b[1]]),c3=proj([b[2],b[3]]),c4=proj([b[0],b[3]]);
    items.push({kind:'polygon',layer:'E-MAP-FRAME',color:'#64748B',aci:8,linetype:'DASHED',closed:true,pts:[c1,c2,c3,c4]});

    const payload={
      version:1,
      title:`MAP ${cy.toFixed(4)}, ${cx.toFixed(4)}`,
      centerLonLat:[cx,cy],
      source:'Street Design Studio Unified Map (OSM / Municipal GIS)',
      accuracyNote:'Approximate GIS/OSM geometry projected to local feet. Not survey-grade; verify field dimensions before design or construction.',
      layers:[...layerMeta.values()],
      items
    };
    try{localStorage.setItem('sds_map_to_cad_transfer_v1',JSON.stringify(payload));}catch(err){note('Could not store map transfer in browser storage.',true);return;}
    note(`Prepared ${items.length} features on ${layerMeta.size} CAD layers. Opening CAD Workspace…`);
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
  $('cad-download').onclick=exportDrawing;$('cad-cancel').onclick=()=>cancel();
  $('cad-report').onclick=()=>{if(report)download(JSON.stringify(report,null,2)+'\n','SDS-MAP-export-details.json','application/json');};
  const makeBounds=(a,b)=>[Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.max(a[0],b[0]),Math.max(a[1],b[1])];
  const onMove=event=>{if(selecting&&corner){const preview=makeBounds(corner,[event.lngLat.lng,event.lngLat.lat]);outline(preview);$('cad-area').textContent=areaLabel(preview);}};
  map.on('mousemove',onMove);
  const refreshSoon=()=>{if(!panel.hidden&&!busy)queueMicrotask(refresh);};
  root.addEventListener('click',refreshSoon);root.addEventListener('change',refreshSoon);
  refresh();
  $('map-cad-open').disabled=false;
  return {
    open,hide,setBounds,stopSelecting,getBounds:()=>bounds?.slice()||null,
    hitTest(event){if(!selecting)return false;const point=[event.lngLat.lng,event.lngLat.lat];if(!corner){corner=point;note('Click the opposite corner. The area must be 1 sq mi or less.');}else setBounds(makeBounds(corner,point));return true;},
    escape(){if(selecting){stopSelecting();note('Area selection canceled.');return true;}if(!panel.hidden){close();return true;}return false;},
    reset(){cancel('');stopSelecting();setBounds(null);panel.hidden=true;},
    destroy(){cancel('');map.off('mousemove',onMove);root.removeEventListener('click',refreshSoon);root.removeEventListener('change',refreshSoon);if(objectURL)URL.revokeObjectURL(objectURL);}
  };
}
