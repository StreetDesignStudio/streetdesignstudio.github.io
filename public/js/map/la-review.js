/* Inspection drafts are private and append-only. Navigation, an image link and a
 * reviewer note each carry zero authority to move or publish an asset. */
import {intersectionQueue} from './intersections.js?v=20261214c';
const storageKey='sds.review.drafts.1';
const reasons={offset_review:'Over 15 ft from mapped curb',no_local_curb_tile:'No curb tile',no_curb_in_radius:'No mapped curb within 100 ft'};
const choices=['Unclear or blocked','Visible at source','Position differs','Possible omission','Possible duplicate','Conflicting evidence','Absent from view'];
const toXY=xy=>xy.map(x=>Number(x.toFixed(7)));
const coord=([x,y])=>y.toFixed(6)+', '+x.toFixed(6);
const today=()=>new Date().toISOString().slice(0,10);
// Only road-surface markings. Curb color, curb geometry, ramps and driveways
// remain separate checks, even when inspected at the same location.
const pavementKinds={
  crosswalk:'Crosswalks',limit_line:'Limit lines',yield_line:'Yield lines',lane_line:'Lane lines',
  centerline:'Centerlines',arrow:'Arrows',legend:'Legends',bike_paint:'Bike paint',
  bus_paint:'Bus paint',hatching:'Hatching',other_paint:'Other paint'
};
export function pavementStatus(markings){
  const totals={tasks:0,reviewed:0,with_records:0,without_records:0};
  const rows=[];
  for(const [id,label] of Object.entries(pavementKinds)){
    const group=markings.by_kind?.[id];
    if(!group||!Object.keys(totals).every(k=>Number.isSafeInteger(group[k])&&group[k]>=0)||
      group.tasks!==group.with_records+group.without_records||group.tasks!==group.held+group.reviewed)return null;
    for(const key of Object.keys(totals))totals[key]+=group[key];
    rows.push([label,group.with_records,group.without_records,group.reviewed]);
  }
  return {...totals,rows};
}
export function createReview({el,title,fmt,button,link,table,get,root,map,ctx,release}){
  let body,stats,active=false,request=0,drafts=[],volatile=false;
  try{
    const saved=JSON.parse(localStorage.getItem(storageKey)||'[]');
    if(!Array.isArray(saved))throw Error('Invalid local drafts');
    drafts=saved;
  }catch{volatile=true;}
  function optionList(name,options,handler){
    const select=el('select');select.setAttribute('aria-label',name);
    for(const [value,label] of options)select.add(new Option(label,value));
    select.onchange=()=>handler?.(select.value);return select;
  }
  function line(...children){const div=el('div');div.className='la-actions';div.append(...children);return div;}
  function field(label,input){const box=el('label',label);box.append(input);return box;}
  function clear(){
    request++;body?.replaceChildren();
    map.getSource('sds-check-pin')?.setData({type:'FeatureCollection',features:[]});
  }
  function pause(){active=false;clear();}
  function pin(xy,line,fit=false){
    if(!map.getSource('sds-check-pin')){
      map.addSource('sds-check-pin',{type:'geojson',data:{type:'FeatureCollection',features:[]}});
      map.addLayer({id:'sds-check-leg',type:'line',source:'sds-check-pin',filter:['==',['geometry-type'],'LineString'],
        paint:{'line-color':'#aa3e10','line-width':4,'line-dasharray':[2,1]}});
      map.addLayer({id:'sds-check-pin',type:'circle',source:'sds-check-pin',filter:['==',['geometry-type'],'Point'],
        paint:{'circle-stroke-color':'#ff6b19','circle-color':'#fff','circle-opacity':.12,'circle-radius':15,'circle-stroke-width':3}});
    }
    const features=[{type:'Feature',properties:{},geometry:{type:'Point',coordinates:xy}}];
    if(line)features.push({type:'Feature',properties:{},geometry:{type:'LineString',coordinates:line}});
    map.getSource('sds-check-pin').setData({type:'FeatureCollection',features});
    const small=innerWidth<760;
    if(fit&&line?.length>1){
      const width=root.querySelector('#atlas-map').clientWidth,height=root.querySelector('#atlas-map').clientHeight;
      const xs=line.map(p=>p[0]),ys=line.map(p=>p[1]);
      const padding=small?{top:66,bottom:Math.round(height*.55),left:25,right:25}:
        {top:64,bottom:68,left:42,right:Math.min(410,Math.round(width*.54))};
      map.fitBounds([[Math.min(...xs),Math.min(...ys)],[Math.max(...xs),Math.max(...ys)]],
        {padding,maxZoom:19,duration:0,retainPadding:false});
      return;
    }
    map.easeTo({center:xy,zoom:19,duration:0,offset:small?[0,-Math.round(root.querySelector('#atlas-map').clientHeight*.23)]:[-180,0]});
  }
  function download(){
    const url=URL.createObjectURL(new Blob([JSON.stringify({schema:1,kind:'sds-inspection-drafts',drafts},null,2)],{type:'application/json'}));
    const a=el('a');a.href=url;a.download='SDS-review-'+today()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),5000);
  }
  function exportButton(){
    const b=button('Export '+fmt(drafts.length)+(drafts.length===1?' draft':' drafts'),download);b.disabled=!drafts.length;b.dataset.exportDrafts='';return b;
  }
  const hint=()=>el('p',volatile?'Storage unavailable. Export your drafts before closing the page.':'Saved only in this browser. Export drafts for independent review. A draft never changes a map or CAD feature.');
  function inspect(target,back,extra){
    clear();const [x,y]=target.xy;
    body.append(line(button('‹ Back',back),button('Locate',()=>pin(target.xy,target.line,target.fit)),exportButton()),el('h3',target.label),el('p',coord(target.xy)+' · '+target.id));
    if(target.detail)body.append(el('p',target.detail));
    const form=el('form');form.className='la-form';
    if(extra)extra(form);
    body.append(line(button('Plan',()=>root.querySelector('[data-basemap="local"]').click()),
      button('Aerial',()=>root.querySelector('[data-basemap="aerial"]').click()),
      link('Street View','https://www.google.com/maps/@?api=1&map_action=pano&viewpoint='+y+','+x)),
      el('p','Check the same side of the street and each approach. Record the actual image date if known. A panorama pin is the camera location.'));
    const decision=optionList('Finding',choices.map(c=>[c,c]));
    const note=el('textarea');note.maxLength=1000;note.required=true;note.rows=2;
    note.placeholder='Asset, side of street, observed discrepancy or gap';
    const fields={};
    form.append(field('Finding',decision),field('Observation',note));
    for(const kind of ['aerial','ground']){
      const source=el('input');source.type='text';source.maxLength=300;source.placeholder='Image ID, file reference or URL';
      const day=el('input');day.type='date';day.max=today();
      form.append(field((kind==='aerial'?'Aerial':'Street / field')+' evidence',source),field('Capture date if known',day));
      fields[kind]={source,day};
    }
    const status=el('p');status.setAttribute('role','status');
    const submit=el('button','Save draft');submit.type='submit';submit.className='on';
    form.append(submit,status,hint());
    form.onsubmit=e=>{
      e.preventDefault();if(!note.value.trim()){status.textContent='Describe what needs checking.';return;}
      const evidence={};
      for(const [kind,{source,day}] of Object.entries(fields)){
        if(day.value&&!source.value.trim()){status.textContent='Give the image reference for this capture date.';return;}
        if(source.value.trim())evidence[kind]={reference:source.value.trim(),date:day.value||null};
      }
      const {type,id,xy,leg,category,layer,record}=target;
      if(!category&&!form.elements.namedItem('category')?.value.trim()){status.textContent='Enter an asset type.';return;}
      let more;
      try{more=target.fields?.();}catch(error){status.textContent=error.message;return;}
      const draft={id:crypto.randomUUID(),created:new Date().toISOString(),edition:release.sourceCommit,release:release.files,
        target:{type,id,xy,leg,category:form.elements.namedItem('category')?.value.trim()||category,layer,record,...more},finding:decision.value,note:note.value.trim(),evidence};
      try{
        if(!volatile){const stored=JSON.parse(localStorage.getItem(storageKey)||'[]');if(!Array.isArray(stored))throw Error('Invalid drafts');drafts=stored;}
      }catch{volatile=true;}
      drafts.push(draft);
      try{if(!volatile)localStorage.setItem(storageKey,JSON.stringify(drafts));}catch{volatile=true;}
      status.textContent=volatile?'Draft in memory. Export it before leaving this page.':'Draft saved. Independent review pending.';
      body.querySelector('[data-export-drafts]').replaceWith(exportButton());submit.disabled=true;
      form.addEventListener('input',()=>{submit.disabled=false;status.textContent='';},{once:true});
      if(!status.parentNode.querySelector('.la-actions'))status.after(line(button('Export drafts',download),button('Return to queue',back)));
    };
    body.append(form);body.scrollTop=0;pin(target.xy,target.line,target.fit);
  }
  function manual(){
    const s=window.SSSMap?.getSelection(),pt=s?.geometry?.type==='Point';
    const c=map.getCenter(),xy=toXY(pt?s.geometry.coordinates.slice(0,2):s&&ctx.getLocation?.()||[c.lng,c.lat]);
    const layer=String(s?.sss?.layer_id||s?.sss?.reference_layer||s?.sss?.source_layer||s?.properties?.asset_type||'map').slice(0,120);
    const record=String(s?.sss?.source_id??s?.properties?.source_id??s?.id??'').slice(0,120);
    inspect({type:'observation',id:layer+'/'+(record||coord(xy)),layer,record,xy,label:pt?'Selected point':s?'Inspection point on selected feature':'Map center',
      detail:pt?'Original display coordinate. Verify it against the source.':s?'Click location only. Match the full source geometry before review.':'Describe a missing asset or identify the feature at this search location.'},home,form=>{
      const value=el('input');value.required=true;value.maxLength=100;value.placeholder='Asset or condition';value.value=s?.properties?.asset_type||'';
      form.append(field('Asset type',value));
      // An explicit class is attached at submission, without relying on a tile label.
      value.name='category';
    });
  }
  async function load(file,render){
    clear();const ticket=request;body.append(el('p','Checking queue…'));
    try{const data=await get(file);if(active&&request===ticket){body.replaceChildren();render(data);}}
    catch{if(active&&request===ticket)body.replaceChildren(el('p','Queue unavailable. No review was recorded.'),button('Retry',()=>load(file,render)),button('Back',home));}
  }
  function worklist(start){
    load('intersections.json',doc=>intersectionQueue(doc,{el,title,fmt,button,link,table,body,clear,home,optionList,field,
      line,inspect,pin,drafts:()=>drafts,ctx,showSite:(key,leg,back)=>load('corridors.json',data=>corridors(data,key,leg,back))},start));
  }
  function corridors({sites,kinds},siteId,selected,returnTo){
    const input=el('input');input.type='search';input.placeholder='Find a cross street or node ID';input.setAttribute('aria-label',input.placeholder);
    const result=el('div');
    const filter=optionList('Junction class',[['junction','Source junctions'],['candidate','Possible crossings · held']],paint);
    function showSite(s){
      const target={type:'corridor',id:s.id,xy:s.xy,label:s.name,detail:s.note};
      inspect(target,returnTo||paint,form=>{
        const summary=el('p');
        const leg=optionList('Approach',s.legs.map(([id,street,bearing,len])=>[id,street+' · '+Math.round(bearing)+'° · '+Math.round(len)+' ft']),refresh);
        const category=optionList('Check',kinds.map(k=>[k,title(k)]),refresh);
        function refresh(){
          const current=s.legs.find(l=>l[0]===leg.value);
          target.line=current[6];pin(target.xy,target.line,target.fit);target.leg=leg.value;target.category=s.kind==='candidate'?'topology':category.value;
          summary.textContent=s.kind==='candidate'?'Confirm road levels and connectivity first.':current[5].includes(kinds.indexOf(category.value))?
            'Nearby source record. Check placement, extent and duplicates.':'No nearby record. Check for a possible omission.';
        }
        if(selected)leg.value=selected;
        refresh();form.append(field('Approach · bearing away from node',leg));
        if(s.kind==='junction')form.append(field('Check',category));
        form.append(summary);
      });
    }
    function paint(){
      clear();const q=input.value.trim().toLowerCase();
      const records=sites.filter(s=>s.kind===filter.value&&(s.name+' '+s.id).toLowerCase().includes(q));
      result.replaceChildren(el('p',fmt(records.length)+' nodes · LA County CAMS · dashed guide shows the selected source leg'));
      for(const s of records)result.append(button(s.name+' · '+s.legs.length+' legs · '+s.id.slice(-4),()=>showSite(s)));
      body.append(button('‹ All queues',home),el('h3','Sunset & Westwood · LA City'),filter,input,result);body.scrollTop=0;
    }
    input.oninput=()=>{paint();input.focus({preventScroll:true});};
    if(siteId)showSite(sites.find(s=>s.id===siteId));else paint();
  }
  function flags({rows,sources}){
    const center=map.getCenter(),dist=r=>((r[1]-center.lng)*.83)**2+(r[2]-center.lat)**2;
    const sorted=rows.slice().sort((a,b)=>dist(a)-dist(b));
    const kind=optionList('Asset class',[['','All asset classes'],...[...new Set(rows.map(r=>r[3]))].sort().map(k=>[k,title(k)])],paint);
    const reason=optionList('Curb flag',[['','All reasons'],...Object.entries(reasons)],paint);
    const result=el('div');
    function paint(){
      clear();const items=sorted.filter(r=>(!kind.value||kind.value===r[3])&&(!reason.value||reason.value===r[4]));
      result.replaceChildren(el('p',fmt(items.length)+' records · nearest to original map center first'));
      let start=0;
      function page(){
        more.remove();
        for(const [id,x,y,k,why,d] of items.slice(start,start+30)){
          const label=title(k)+(d==null?' · '+reasons[why]:' · '+d.toFixed(1)+' ft');
          result.append(button(label+' · '+coord([x,y]),()=>inspect({type:'curb',id,xy:[x,y],label,category:k,
            detail:reasons[why]+'. Compare the source point and curb independently. '+sources[Number(id.split('-')[0])]},paint)));
        }
        start+=30;if(start<items.length)result.append(more);
      }
      const more=button('Show more',page);page();
      body.append(button('‹ All queues',home),el('h3','Curb checks · LA City'),kind,reason,result);body.scrollTop=0;
    }
    paint();
  }
  function pavement(markings){
    const summary=pavementStatus(markings),box=el('section');
    box.dataset.pavementStatus='';
    box.append(el('h3','Pavement markings · Sunset and Westwood'));
    if(!summary){box.append(el('p','Pavement review totals unavailable.'));return box;}
    const details=el('details');
    details.append(el('summary','Checks by marking type'),table(['Type','Nearby','No record','Reviewed'],summary.rows),
      el('p','Each approach has one check per marking type. Curb paint, ramps, driveways and curb geometry are counted separately.'));
    box.append(el('p',fmt(summary.reviewed)+' of '+fmt(summary.tasks)+' checks reviewed as of '+release.asOf+
      '. Pavement markings are withheld from the map and CAD.'),
      el('p',fmt(summary.with_records)+' checks have nearby records. '+fmt(summary.without_records)+
      ' have none. Both need a location check against imagery or field evidence.'),details);
    return box;
  }
  function home(){
    clear();
    const {curb,markings:m}=stats;
    body.append(el('h3','Westwood and Sunset'),button('Review intersections',()=>worklist('intersections')),
      el('p','Follow each approach to the next junction and record where its turn pockets, tapers and markings end.'),
      el('h3','Selected feature or map center'),button('Record an observation',manual),hint(),exportButton(),
      el('h3','LA City · curb proximity'),el('p',fmt(curb.queue.rows)+' flags across '+fmt(curb.screened)+' records. The curb reference uses 2014 imagery. Distance alone cannot establish an error.'),
      button('Inspect curb flags',()=>load('curbs.json',flags)),
      el('h3','LA City · road approaches'),el('p',fmt(m.legs)+' approaches on Sunset and Westwood. '+fmt(m.held)+' pending checks include '+fmt(m.without_records)+' with no nearby drawing.'),
      button('Inspect approaches',()=>load('corridors.json',corridors)),pavement(m),
      link('Review procedure','https://github.com/StreetDesignStudio/streetdesign-map-data/blob/main/pipeline/assets/LA_REVIEW.md'));
    body.scrollTop=0;
  }
  return {show(container,checks,start){body=container;stats=checks;active=true;if(start)worklist(start);else home();},pause};
}
