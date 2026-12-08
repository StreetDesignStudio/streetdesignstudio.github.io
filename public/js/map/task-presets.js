/* Presets are explicit starting points. They never replace a restored view on load. */
export const TASK_PRESETS={
  concept:{label:'Concept basemap',references:['county_street_centerlines','curbs','curb_recon','back_sidewalk','sidewalks_recon','driveways','driveways_recon','curb_ramps_standardized','curb_ramps_recon','pavement_markings','markings_recon','citywide_physical_assets'],
    detail:'Normalized curbs (LINE + ARC), stitched sidewalks, driveways, curb-attached ramps, pavement markings & roadside assets across LA, Burbank and Pasadena.'},
  signals:{label:'Traffic signals',references:['county_street_centerlines'],streetIds:['county_signals','ladot_signals'],
    detail:'Unified signalized intersections and controller inventory across LA County and LADOT.'},
  speeds:{label:'Speed limits & observed',references:['county_street_centerlines'],groups:['speeds'],
    detail:'Posted speed limits and observed 85th-percentile speed records.'},
  traffic:{label:'Traffic observations',references:['county_street_centerlines'],groups:['volumes','tmc','speeds','active'],
    detail:'ADT volumes, turning movement counts, speed surveys, and walk/bike counts.'},
  curb:{label:'Curbs & sidewalks',references:['curbs','curb_recon','back_sidewalk','sidewalks_recon','driveways','driveways_recon','curb_ramps_standardized','curb_ramps_recon','ramp_inventory','osm_kerbs','pasadena_curb_markings'],
    detail:'Curb faces, true-arc corner returns, sidewalks, driveways and access ramps. Coverage and source dates vary by place.'}
};

export function resolveTaskPreset(id,{streetSpecs={},streetReady=()=>false,referenceReady=()=>false}={}){
  const preset=TASK_PRESETS[id];if(!preset)return null;
  const requestedStreet=preset.streetIds
    ? preset.streetIds.filter(layerId=>Boolean(streetSpecs[layerId]))
    : Object.values(streetSpecs).filter(spec=>preset.groups?.includes(spec.group)).map(spec=>spec.id);
  const street=requestedStreet.filter(streetReady),reference=preset.references.filter(referenceReady);
  const needsStreet=Boolean(preset.groups||preset.streetIds);
  const ready=needsStreet?Boolean(street.length):Boolean(reference.length);
  return {...preset,street,reference,ready,
    unavailable:requestedStreet.length-street.length+preset.references.length-reference.length};
}

export function setupMapTaskPresets({root,layers,references,setQuery}){
  const buttons=[...root.querySelectorAll('[data-map-task]')],status=root.querySelector('#map-task-status');
  if(!buttons.length||!status)return()=>{};
  let active=null;
  const resolve=id=>resolveTaskPreset(id,{
    streetSpecs:layers?.specs,
    streetReady:id=>Boolean(layers?.index?.[id]?.count>0&&layers.index[id].tiles),
    referenceReady:id=>references?.specs?.get(id)?.row?.querySelector('input')?.disabled===false
  });
  const same=(a,b)=>a.length===b.length&&a.every(id=>b.includes(id));
  function mark(id){for(const button of buttons)button.setAttribute('aria-pressed',String(button.dataset.mapTask===id));}
  function sync(){
    if(!active)return;
    if(!same(layers?.getState()||[],active.street)||!same(references?.getState()||[],active.reference)){
      active=null;mark(null);status.textContent='Custom layer selection. Choose a preset to start another task.';
    }
  }
  for(const button of buttons){
    const preset=resolve(button.dataset.mapTask);
    button.disabled=!preset?.ready;
    button.onclick=()=>{
      const selected=resolve(button.dataset.mapTask);if(!selected||button.disabled)return;
      try{
        layers?.setState(selected.street);references?.setState(selected.reference);
        const street=layers?.getState()||[],reference=references?.getState()||[];
        setQuery({l:street.length?street.join(','):null,r:reference.length?reference.join(','):'none'},{push:true});
        active={street,reference};mark(button.dataset.mapTask);
        status.textContent=selected.label+' · '+selected.detail+(selected.unavailable?' Some sources are unavailable; the available layers are selected.':'');
      }catch{
        active=null;mark(null);status.textContent='Some preset layers could not load. Open Layers to adjust the selection.';
      }
    };
  }
  const changed=event=>{
    if(event.target?.closest('[data-dl],[data-view],[data-ref-layer],#map-clear-layers,#map-reset'))queueMicrotask(sync);
  };
  const restored=()=>queueMicrotask(sync);
  root.addEventListener('click',changed);root.addEventListener('change',changed);window.addEventListener('popstate',restored);
  return()=>{root.removeEventListener('click',changed);root.removeEventListener('change',changed);window.removeEventListener('popstate',restored);for(const button of buttons)button.onclick=null;};
}
