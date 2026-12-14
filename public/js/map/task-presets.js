import {streetMembers} from './asset-layers.js?v=20261214c';
/* Presets are explicit starting points. They never replace a restored view on load. */
export const TASK_PRESETS={
  concept:{label:'Traffic base map',references:['signs','signals','curbs','osm_kerbs','back_sidewalk','curb_ramps_standardized','driveways','red_curb','pasadena_curb_markings','street_names','county_street_centerlines'],
    detail:'Signs, signals, curb line, back of sidewalk, ramps, driveways, red curb and street names.'},
  signals:{label:'Traffic signals',references:['signals','street_names','county_street_centerlines'],streetIds:['socal_intersection_control'],
    detail:'Signal locations and intersection controls where available.'},
  speeds:{label:'Speed surveys',references:['street_names','county_street_centerlines'],groups:['speeds'],
    detail:'Observed 85th percentile speed records.'},
  traffic:{label:'Traffic counts',references:['street_names','county_street_centerlines'],groups:['volumes','tmc','speeds','active'],
    detail:'Daily volumes, turning movement counts, speed surveys, and walk and bike counts.'},
  curb:{label:'Curbs & sidewalks',references:['curbs','osm_kerbs','back_sidewalk','driveways','curb_ramps_standardized','red_curb','pasadena_curb_markings','street_names'],
    detail:'Curb line, back of sidewalk, driveways, ramps and red curb. Coverage and source dates vary by place.'}
};

export function resolveTaskPreset(id,{streetSpecs={},streetReady=()=>false,referenceReady=()=>false}={}){
  const preset=TASK_PRESETS[id];if(!preset)return null;
  const requestedStreet=preset.streetIds
    ? streetMembers(preset.streetIds,streetSpecs)
    : Object.values(streetSpecs).filter(spec=>preset.groups?.includes(spec.group)).map(spec=>spec.id);
  const street=requestedStreet.filter(streetReady),reference=preset.references.filter(referenceReady);
  // A signal inventory is useful on its own. Background streets alone never qualify.
  const ready=street.length>0||reference.some(layerId=>!['street_names','county_street_centerlines'].includes(layerId));
  return {...preset,street,reference,ready,
    unavailable:Math.max(preset.streetIds?.length||0,requestedStreet.length)-street.length+preset.references.length-reference.length};
}

export function setupMapTaskPresets({root,layers,references,applyPreset,setQuery}){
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
        if(applyPreset)applyPreset(selected);
        else{layers?.setState(selected.street);references?.setState(selected.reference);}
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
    if(event.target?.closest('[data-row-toggle],[data-part],[data-group-toggle],[data-dl],[data-view],[data-ref-layer],#map-clear-layers,#map-reset'))queueMicrotask(sync);
  };
  const restored=()=>queueMicrotask(sync);
  root.addEventListener('click',changed);root.addEventListener('change',changed);window.addEventListener('popstate',restored);
  return()=>{root.removeEventListener('click',changed);root.removeEventListener('change',changed);window.removeEventListener('popstate',restored);for(const button of buttons)button.onclick=null;};
}
