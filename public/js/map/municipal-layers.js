/* City tint fades out at street scale so the base map reads like a plotted sheet. */
export const CITY_FILL=['interpolate',['linear'],['zoom'],12,0.62,15.5,0];
/* Native MapLibre rendering for the retained municipal atlas datasets. */
import {cityName} from './data-utils.js?v=20261214b';

const major = new Set(['Los Angeles','Long Beach','Pasadena','Santa Ana','Irvine','Anaheim','Riverside','Ontario','San Bernardino','Palm Springs','Victorville','San Diego','Oceanside','Escondido','El Centro','Chula Vista','Oxnard','San Buenaventura (Ventura)','Lancaster','Temecula','Blythe']);
const collection=features=>({type:'FeatureCollection',features});
const overlap=(a,b)=>a[0]<=b[2]&&a[2]>=b[0]&&a[1]<=b[3]&&a[3]>=b[1];

export function createMunicipalLayers({map,maplibre,places,counties,outline,overview,land,boundaries,allowed,onCity,onCounty,onInspect,inspecting,onIssue}) {
  const byId=new Map(places.map(p=>[p.id,p]));
  const shapes=new Map(), detailed=new Set(), pending=new Map(), labels=[];
  let selected='', revision=0, visible=true, minimal=true, destroyed=false;
  for(const feature of overview.features||[])if(allowed(byId.get(feature.properties.id)||{}))shapes.set(feature.properties.id,feature);
  const before=map.getLayer('sss-basemap-anchor')?'sss-basemap-anchor':undefined;
  const source=(id,data)=>map.addSource(id,{type:'geojson',data});
  source('atlas-land',land||collection([]));
  source('atlas-counties',outline||collection([]));
  source('atlas-cities',collection([...shapes.values()]));
  source('atlas-selected-city',collection([]));
  map.addLayer({id:'atlas-land-fill',type:'fill',source:'atlas-land',paint:{'fill-color':['interpolate',['linear'],['zoom'],13,'#f4f1e8',15.5,'#ffffff'],'fill-opacity':1}},before);
  map.addLayer({id:'atlas-county-fill',type:'fill',source:'atlas-counties',paint:{'fill-color':'#edece3','fill-opacity':0.08}},before);
  map.addLayer({id:'atlas-county-line',type:'line',source:'atlas-counties',paint:{'line-color':'#76847e','line-width':1.2,'line-dasharray':[5,3]}},before);
  map.addLayer({id:'atlas-city-fill',type:'fill',source:'atlas-cities',paint:{'fill-color':'#ccdfd3','fill-opacity':CITY_FILL}},before);
  map.addLayer({id:'atlas-city-line',type:'line',source:'atlas-cities',paint:{'line-color':'#729587','line-width':['interpolate',['linear'],['zoom'],6,0.7,12,1.4]}},before);
  map.addLayer({id:'atlas-selected-city-fill',type:'fill',source:'atlas-selected-city',paint:{'fill-color':'#75b89e','fill-opacity':['interpolate',['linear'],['zoom'],12,0.35,15.5,0]}},before);
  map.addLayer({id:'atlas-selected-city-line',type:'line',source:'atlas-selected-city',paint:{'line-color':'#075e50','line-width':3}},before);
  const layerIds=['atlas-county-fill','atlas-county-line','atlas-city-fill','atlas-city-line','atlas-selected-city-fill','atlas-selected-city-line'];
  function updateSelection(){
    map.getSource('atlas-selected-city')?.setData(collection(shapes.has(selected)?[shapes.get(selected)]:[]));
  }
  function clearLabels(){for(const marker of labels)marker.remove();labels.length=0;}
  function renderLabels(){
    clearLabels();if(!visible||destroyed)return;
    const bounds=map.getBounds(),zoom=map.getZoom(),placed=[];
    const add=(p,county=false)=>{
      if(!bounds.contains(p.center))return;
      const text=county?p.name+' County':cityName(p).split(' (')[0],position=map.project(p.center),width=text.length*6.2+12;
      const box=[position.x-width/2,position.y-9,position.x+width/2,position.y+9];
      if(placed.some(other=>overlap(box,other)))return;placed.push(box);
      const element=document.createElement('span');element.className='um-place-label'+(county?' um-county-label':'');element.textContent=text;
      element.setAttribute('aria-hidden','true');
      labels.push(new maplibre.Marker({element,anchor:'center'}).setLngLat(p.center).addTo(map));
    };
    if(byId.has(selected))add(byId.get(selected));
    if(zoom<9)for(const county of counties)add(county,true);
    const cities=places.filter(p=>p.kind==='city'&&allowed(p)&&p.id!==selected).sort((a,b)=>Number(major.has(b.name))-Number(major.has(a.name))||a.name.localeCompare(b.name));
    if(zoom>7)for(const city of cities)if(zoom>=10||major.has(city.name))add(city);
  }
  async function detail(){
    if(!visible||destroyed||map.getZoom()<10&&shapes.size)return;
    const bounds=map.getBounds(),box=[bounds.getWest(),bounds.getSouth(),bounds.getEast(),bounds.getNorth()];
    const inView=counties.filter(c=>overlap(box,c.bbox)&&places.some(p=>p.kind==='city'&&p.county===c.county&&allowed(p)));
    await Promise.all(inView.map(async county=>{
      if(detailed.has(county.county)||pending.has(county.county))return;
      const request=boundaries(county.county);pending.set(county.county,request);
      try{
        const data=await request;if(destroyed)return;
        for(const f of data.features||[]){const p=byId.get(f.properties.id);if(p?.kind==='city'&&allowed(p))shapes.set(p.id,f);}
        detailed.add(county.county);map.getSource('atlas-cities')?.setData(collection([...shapes.values()]));updateSelection();
      }catch{if(!destroyed)onIssue('Detailed city limits are unavailable. The city list and standards links still work.');}
      finally{pending.delete(county.county);}
    }));
  }
  function update(){revision++;renderLabels();void detail();}
  map.on('moveend',update);
  update();
  return {
    select(id){selected=id||'';updateSelection();update();},
    basemap(value){minimal=value==='local';map.setLayoutProperty('atlas-land-fill','visibility',minimal?'visible':'none');map.setPaintProperty('atlas-city-fill','fill-opacity',minimal?CITY_FILL:0);update();},
    setVisible(value){visible=!!value;for(const id of layerIds)map.setLayoutProperty(id,'visibility',visible?'visible':'none');update();},
    hitTest(event){
      if(inspecting()){onInspect(event.lngLat);return true;}
      if(!visible)return false;
      const city=map.queryRenderedFeatures(event.point,{layers:['atlas-city-fill']})[0];
      if(city){const place=byId.get(city.properties.id);if(place){onCity(place);return true;}}
      const county=map.queryRenderedFeatures(event.point,{layers:['atlas-county-fill']})[0];
      if(county){onCounty(String(county.properties.county));return true;}return false;
    },
    getCityIds(){return [...shapes.keys()];},
    async exportBoundaries(box,{loadBoundaries=boundaries,loadOutline=async()=>outline,signal}={}){
      const relevant=counties.filter(c=>overlap(box,c.bbox));
      const result=[];
      for(const county of relevant){
        signal?.throwIfAborted();
        const data=await loadBoundaries(county.county);
        if(data?.type!=='FeatureCollection'||!Array.isArray(data.features))throw Error('A required municipal boundary source is incomplete. Retry the export.');
        const present=new Set(data.features.map(f=>f.properties?.id));
        const expected=places.filter(p=>p.kind==='city'&&p.county===county.county&&allowed(p)&&overlap(box,p.bbox));
        if(expected.some(p=>!present.has(p.id)))throw Error('A required municipality is missing from the boundary source. Retry the export.');
        for(const f of data.features){const p=byId.get(f.properties?.id);if(p?.kind==='city'&&allowed(p)&&overlap(box,p.bbox))result.push(f);}
      }
      // County lines share the map's single Municipal boundaries control.
      signal?.throwIfAborted();const fullOutline=await loadOutline();
      if(fullOutline?.type!=='FeatureCollection'||!Array.isArray(fullOutline.features)||!fullOutline.features.length)throw Error('Required county boundary data is unavailable. Retry the export.');
      const presentCounties=new Set(fullOutline.features.map(f=>String(f.properties?.county)));
      if(relevant.some(c=>!presentCounties.has(String(c.county))))throw Error('A required county is missing from the boundary source. Retry the export.');
      for(const feature of fullOutline.features)result.push(feature);
      return result;
    },
    destroy(){destroyed=true;map.off('moveend',update);clearLabels();}
  };
}
