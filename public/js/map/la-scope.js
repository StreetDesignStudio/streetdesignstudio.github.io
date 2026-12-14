/* LA scope governs the camera, inventory and default search. The basemap still gives
 * context across a border. A CAD window and a source record retain their own geometry. */
// Only a separate loopback page can start the operator tools. Public and
// locally previewed /map/ pages never import them or open draft storage.
export function isInspectionWorkspace(url){
  return url.protocol==='http:'&&url.hostname==='127.0.0.1'&&url.pathname==='/sds-inspection/';
}

export const labels={city:'LA City',neighbors:'City + neighbors',county:'LA County'};
const descriptions={city:'City of Los Angeles',neighbors:'Los Angeles + 28 cities sharing a land boundary',county:'88 cities + unincorporated LA County'};
const edition='20261214';
export function reachFor(params,inventory){
  if(params.has('agency')||params.has('issuer'))return null;
  const city=params.get('city');
  if(city)return Object.keys(labels).find(k=>inventory.scopes[k].ids.includes(city))||null;
  if(params.has('county'))return params.get('county')==='037'?'county':null;
  const name=params.get('reach');
  return Object.hasOwn(labels,name)?name:'city';
}
export function searchReach(name,inventory){
  if(!name)return null;
  const {ids}=inventory.scopes[name],byCounty={};
  for(const id of ids)(byCounty[inventory.areas[id].county]??=[]).push(id);
  if(name==='county')byCounty['037']=null; // Include unincorporated streets and stops.
  return {name,ids,label:labels[name],byCounty};
}
const el=(tag,text)=>{const e=document.createElement(tag);if(text!=null)e.textContent=text;return e;};
const title=key=>({sign_labeled:'Sign records with a label',sign_review:'Signs held for evidence',fire_hydrant_review:'Hydrants held for evidence',
  signal_site:'Signal sites',traffic_signal_head:'Signal heads',pedestrian_signal_equipment:'Pedestrian equipment',bus_stop:'Stop records · alternate source',
  pavement_marking:'Marking points · hidden',socal_intersection_control:'Intersection controls'}[key]||
  key.replace(/^socal_/,'').replace(/_review$/,' · held').replaceAll('_',' ').replace(/^./,s=>s.toUpperCase()));
const fmt=v=>v.toLocaleString('en-US');
function button(label,action){
  const b=el('button',label);b.type='button';b.onclick=action;return b;
}
function link(label,href){const a=el('a',label);a.href=href;a.target='_blank';a.rel='noopener noreferrer';return a;}
function table(head,rows){
  const t=el('table'),h=el('tr');for(const text of head)h.append(el('th',text));t.createTHead().append(h);
  const body=t.createTBody();
  for(const row of rows){const tr=body.insertRow();for(const v of row)tr.insertCell().textContent=typeof v==='number'?fmt(v):v;}
  return t;
}
export async function setupLAScope({root,map,municipal,ctx}){
  const $=s=>root.querySelector(s), bar=$('#map-la-scope');
  const inspection=isInspectionWorkspace(location);
  if(!inspection&&new URL(location.href).searchParams.has('review'))ctx.setQuery({review:null});
  if(!bar||window.SSSAgency?.active||new URL(location.href).searchParams.has('agency'))return;
  const controller=new AbortController(),signal=controller.signal;
  const network='intersections.json';
  const path=name=>ctx.siteURL('data/'+(name===network?'intersection-review':'la-review')+'/'+edition+'/'+name);
  const cached=new Map();
  async function bytes(file){
    const r=await fetch(path(file),{signal:AbortSignal.any([signal,AbortSignal.timeout(16000)])});
    if(!r.ok)throw new Error('Missing '+file);
    return r.arrayBuffer();
  }
  const decode=arr=>JSON.parse(new TextDecoder().decode(arr));
  const checksum=async arr=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',arr)),x=>x.toString(16).padStart(2,'0')).join('');
  const manifest=await bytes('release.json');
  if(await checksum(manifest)!=='5c2255fabbd4849b57337aa9152212c081395f431c22908dea70737ac09ab334')throw Error('Unexpected review release');
  const release=decode(manifest);
  async function verified(file){
    const arr=await bytes(file);
    const expected=file===network?'d301ae278ed55539c627ea1f1591f8bd281bfed61e9529f4462d406141efb51b':release.files[file];
    if(await checksum(arr)!==expected)throw Error('Mixed map editions');
    const doc=decode(arr);
    if(file===network&&(doc.schema!==1||doc.corridors!==release.files['corridors.json']||
       doc.source!==release.sourceCommit||doc.releaseAuthorized!==false))throw Error('Wrong intersection edition');
    return doc;
  }
  function get(file){
    if(!inspection&&!['inventory.json','focus.geojson','checks.json'].includes(file))
      throw Error('Inspection data is disabled on the reference map');
    if(!cached.has(file))cached.set(file,verified(file).catch(error=>{cached.delete(file);throw error;}));
    return cached.get(file);
  }
  const inv=await get('inventory.json');
  if(inv.schema!==1||release.schema!==1||release.sourceCommit!==inv.sourceCommit)throw Error('Invalid release');
  let name,mode='',turn=0;
  const group=el('div'),desc=el('span'),actions=el('div');
  group.setAttribute('role','group');group.setAttribute('aria-label','Area for street search and inventory');
  desc.setAttribute('aria-live','polite');
  const switches={};
  for(const [key,label] of Object.entries(labels)){
    const b=button(label,()=>activate(key,true,true));
    b.dataset.reach=key;b.title=descriptions[key];group.append(b);switches[key]=b;
  }
  const panel=el('aside'),header=el('div'),heading=el('h2'),body=el('div');
  panel.id='la-panel';panel.className='um-detail-panel';panel.hidden=true;panel.setAttribute('aria-labelledby','la-title');heading.id='la-title';
  const x=button('×',()=>close(true));x.setAttribute('aria-label','Close area panel');
  header.append(heading,x);panel.append(header,body);$('.um-workspace').append(panel);
  const menu={};
  const tools=[['inventory','Inventory']];
  if(inspection)tools.push(['review','Review']);
  for(const [key,label] of tools){
    const b=button(label,()=>mode===key?close():open(key));b.id='la-'+key;b.setAttribute('aria-controls',panel.id);
    b.setAttribute('aria-expanded','false');actions.append(b);menu[key]=b;
  }
  bar.replaceChildren(group,desc,actions);
  const shared={el,title,fmt,button,link,table,get,root,map,ctx,release,signal};
  const review=inspection?(await import('./la-review.js?v=20261214c')).createReview(shared):null;
  function close(focus=false,keepLink=false){
    if(!mode)return;
    if(mode==='review'&&!keepLink)ctx.setQuery({review:null});
    turn++;review?.pause();panel.hidden=true;
    menu[mode].setAttribute('aria-expanded','false');if(focus)menu[mode].focus();mode='';
  }
  function inventory(checks){
    const key=name||'city',scope=inv.scopes[key];
    const select=el('select');select.setAttribute('aria-label','Inventory area');
    select.add(new Option(descriptions[key],''));
    if(scope.ids.length>1)for(const id of [...scope.ids].sort((a,b)=>inv.areas[a].name.localeCompare(inv.areas[b].name)))
      select.add(new Option(inv.areas[id].name+(id==='0672016'?' · Ventura County':''),id));
    const tables=el('div');
    function render(){
      const counts=(inv.areas[select.value]||scope).counts;
      tables.replaceChildren();
      for(const agency of [false,true]){
        const rows=Object.keys(scope.counts).filter(k=>k.startsWith('socal_')===agency)
          .sort((a,b)=>title(a).localeCompare(title(b))).map(k=>[title(k),counts[k]||0]);
        tables.append(table([agency?'Regional feeds':'Physical inventory','Records'],rows));
      }
      tables.append(el('p','A zero means no matching source rows. A record may represent one component, a repeated observation or a location awaiting confirmation.'));
      if(!select.value){
        const stats=Object.entries(checks.placement[key]).map(([k,v])=>[title(k),v.counts.review||0,v.counts.verified||0]);
        tables.append(el('h3','Placement status'),el('p','Includes conflicting location claims outside the boundary. Pending records have no verified placement.'),
          table(['Regional feeds','Pending','Verified'],stats));
      }
    }
    select.onchange=render;
    const id=new URL(location.href).searchParams.get('city');if(id&&scope.ids.includes(id)&&select.options.length>1)select.value=id;
    body.append(select,el('p','Inventory dated '+release.asOf+'. This list filters counts. The area buttons set street search. CAD follows the selected window.'),
      el('p','Source rows overlap across feeds. Counts do not measure completeness or survey accuracy.'),tables);
    render();
    const refs=el('div');refs.className='la-actions';
    for(const [label,file] of [['Counts','inventory.json'],['Checks','checks.json'],['Sources','source-lock.json']])refs.append(link(label,path(file)));
    body.append(el('p','Land boundaries from LA County Public Works and Census TIGER 2025. Outlines are simplified for display. Simi Valley is in the neighbor view only.'),refs);
  }
  async function open(key,target){
    if(!Object.hasOwn(menu,key))return;
    close(false,!!target);mode=key;const current=++turn;
    ctx.foldLayers(true);window.SSSMap?.controllers.cad?.hide();$('#card').hidden=true;
    panel.hidden=false;heading.textContent=key==='review'?'Review locations':'Inventory · '+(labels[name]||'LA City');
    menu[key].setAttribute('aria-expanded','true');body.replaceChildren(el('p','Checking the data edition…'));x.focus({preventScroll:true});
    try{
      const checks=await get('checks.json');if(turn!==current)return;
      body.replaceChildren();
      if(key==='inventory')inventory(checks);else review.show(body,checks,target);
      body.scrollTop=0;
    }catch(e){
      if(turn===current&&!signal.aborted)body.replaceChildren(el('p','This data edition could not be checked.'),button('Retry',()=>open(key,target)));
    }
  }
  function outline(){
    if(!map.getLayer?.('sds-reach'))return;
    map.setFilter('sds-reach',['==',['get','reach'],$('#atlas-boundaries').checked?name||'':'']);
  }
  function fit(key){
    const [w,s,e,n]=inv.scopes[key].bounds, pad=ctx.fitPadding(),width=$('#atlas-map').clientWidth;
    if(width>800&&!$('#panel').classList.contains('folded'))pad.left=Math.min(width*.32,$('#panel').offsetWidth+20);
    pad.top=64;pad.bottom=52;
    map.resize?.();map.fitBounds([[w,s],[e,n]],{padding:pad,duration:0,retainPadding:false});
  }
  function activate(key,move=false,explicit=false){
    close();name=key;
    if(explicit){
      ctx.setQuery({reach:key,issuer:null,city:null,county:null,lat:null,lon:null,z:null,inspect:null,q:null,review:null},{push:true});
      ctx.clearSelection();$('#atlas-inspect').checked=false;
    }
    municipal?.setReach?.(searchReach(key,inv),{clear:explicit});
    if(explicit)$('#card').hidden=true;
    for(const [k,b] of Object.entries(switches))b.setAttribute('aria-pressed',String(key===k));
    desc.textContent=descriptions[key]||'Regional map';outline();
    if(move&&key)fit(key);
  }
  function restore(first=false){
    const p=new URL(location.href).searchParams;
    const saved=['county','city','issuer','lat','lon','q'].some(k=>p.has(k))||(first?ctx.initialCameraHash:ctx.hasCameraHash());
    const target=inspection?p.get('review'):null;
    if(!inspection&&p.has('review'))ctx.setQuery({review:null});
    close(false,true);
    activate(reachFor(p,inv),!saved);
    if(target==='intersections'||/^(WES|SUN)-[0-9]+-[0-9]+$/.test(target))open('review',target);
  }
  restore(true);
  get('focus.geojson').then(data=>{
    if(signal.aborted||!map.setFilter)return;
    map.addSource('sds-reach',{type:'geojson',data});
    map.addLayer({id:'sds-reach',source:'sds-reach',type:'line',filter:['==',['get','reach'],''],
      paint:{'line-color':'#00574a','line-width':2,'line-opacity':['interpolate',['linear'],['zoom'],8,.9,12,.46,16,0]}},'sss-overlay-anchor');outline();
  }).catch(()=>{if(!signal.aborted)desc.textContent+=' · Outline unavailable';});
  window.addEventListener('popstate',()=>restore(),{signal});
  root.addEventListener('sds-location-change',()=>restore(),{signal});
  $('#atlas-boundaries').addEventListener('change',outline,{signal});
  $('#map-reset').addEventListener('click',()=>activate('city',true),{signal});
  root.addEventListener('keydown',e=>{if(e.key==='Escape'&&mode)close(true);},{signal});
  root.addEventListener('click',e=>{
    if(e.target.closest('#map-place,#map-cad-open,#fold,[data-map-task],#atlas-results'))close();
  },{signal});
  const observer=new MutationObserver(()=>{if(!$('#card').hidden)close();});
  observer.observe($('#card'),{attributes:true,attributeFilter:['hidden']});
  return {getReach:()=>name,open,close,destroy(){observer.disconnect();close();controller.abort();panel.remove();bar.replaceChildren();}};
}
