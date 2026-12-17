// A local index points to agency originals. Never load third-party viewers by default.
(()=>{
  const root=document.getElementById('west-sources');
  if(!root)return;
  const $=s=>root.querySelector(s), params=new URLSearchParams(location.search);
  root.innerHTML='<div class="eyebrow"><a href="/guides/">Standards</a> / Agency collections</div><h1>West Coast standards</h1>'+
    '<p>Select a title for the source sheet. Use the file filters for agency CAD, then save a set or verify downloads on this device.</p>'+
    '<nav aria-label="Featured collections"></nav>'+
    '<div class="wc-filters"><label>Search by number or topic<input type="search" placeholder="Try curb ramps, signs or bicycle"></label>'+
    '<label>State<select id="wc-state"><option value="">All states</option><option value="CA">California</option><option value="OR">Oregon</option><option value="WA">Washington</option></select></label>'+
    '<label>Agency<select id="wc-agency"></select></label><label>Collection<select id="wc-type"></select></label></div>'+
    '<div class="wc-bar"><span role="status">Opening the index…</span><button type="button">Reset</button></div><div class="wc-results"></div><button class="wc-more" hidden>Show more</button>';
  const query=$('input[type=search]'), state=$('#wc-state'), agency=$('#wc-agency'), type=$('#wc-type'), status=$('[role=status]'), results=$('.wc-results'), more=$('.wc-more');
  const make=(tag,txt)=>Object.assign(document.createElement(tag),{textContent:txt});
  const link=(txt,url)=>Object.assign(make('a',txt),{href:url,target:'_blank',rel:'noopener noreferrer'});
  const norm=s=>s.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g,'');
  const distinct=(rows,field)=>[...new Set(rows.map(r=>r[field]))].sort();
  let rows=[], matches=[], limit=40, place='';
  const places={'San Francisco':'sf','Seattle':'sea','Bay Area':'bay','Oregon':'OR','Washington':'WA','Sign resources':'signs'};
  const storage='sds-agency-set-v1';
  const hasCAD=r=>Boolean(r.cad?.sha256);
  const idFor=r=>r.cad?.sha256||JSON.stringify([r.agency,r.code,r.url]);
  const btn=(label,fn)=>Object.assign(make('button',label),{type:'button',onclick:fn});
  let saved=new Set(), mode=['dwg','dgn','saved'].includes(params.get('files'))?params.get('files'):'';
  try{saved=new Set(JSON.parse(localStorage.getItem(storage)||'[]'));}catch{}
  const tools=make('div','');tools.className='wc-set';
  const report=make('output','');
  const only=btn('DWG',()=>{mode=mode==='dwg'?'':'dwg';filter()});
  const basket=btn('Saved',()=>{mode=mode==='saved'?'':'saved';filter()});
  function downloadList(){
    const records=rows.filter(r=>saved.has(idFor(r)));
    const lines=[['Agency','Detail','Title','Edition','CAD file','Sheet','Agency index','SHA-256','Size in bytes','Version','Notes'],
      ...records.map(r=>[r.agency,r.code,r.title,r.edition,r.cad?.url,r.pdf||(r.format==='PDF'?r.url:''),r.sourceUrl,r.cad?.sha256,r.cad?.bytes,r.cad?.version,r.cad?.note])];
    const q=v=>'"'+String(v??'').replace(/^([\s]*[=+@-])/,"'$1").replaceAll('"','""')+'"';
    const url=URL.createObjectURL(new Blob(['\uFEFF'+lines.map(line=>line.map(q).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
    const a=document.createElement('a');a.href=url;a.download='SDS-agency-drawings.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
  }
  const dgn=btn('DGN files',()=>{mode=mode==='dgn'?'':'dgn';filter()});
  const csv=btn('Export saved list',downloadList);
  tools.append(only,dgn,basket,csv,report);
  root.querySelector('.wc-bar').before(tools);
  function updateSet(){
    const count=rows.filter(r=>saved.has(idFor(r))).length;
    basket.textContent='Saved ('+count+')';csv.disabled=!count;
    only.setAttribute('aria-pressed',String(mode==='dwg'));
    basket.setAttribute('aria-pressed',String(mode==='saved'));
    dgn.setAttribute('aria-pressed',String(mode==='dgn'));only.textContent='DWG files';
  }
  function saveBtn(r){
    const id=idFor(r);
    const button=btn(saved.has(id)?'Saved ✓':'Save',()=>{
      const next=new Set(saved);if(!next.delete(id))next.add(id);
      try {localStorage.setItem(storage,JSON.stringify([...next]));saved=next;}
      catch{report.textContent='Storage unavailable. Allow site storage to save drawings.';return}
      report.textContent='';updateSet();
      if(mode==='saved')filter();
      else{button.textContent=saved.has(id)?'Saved ✓':'Save';button.setAttribute('aria-pressed',String(saved.has(id)))}
    });
    button.setAttribute('aria-pressed',String(saved.has(id)));return button;
  }
  function cadActions(r,body,actions){
    const c=r.cad;
    const dwg=link(c.sds?'SDS sign DWG ↗':c.format==='ZIP'?'DWG ZIP ↗':c.format+' ↗',c.url);dwg.className='wc-download';actions.prepend(dwg);
    const pdf=r.pdf||(r.format==='PDF'?r.url:null);
    if(pdf&&r.url!==pdf)actions.append(link('PDF sheet ↗',pdf));
    const info=make('details','');
    const meta=make('summary',[c.version,c.bytes?Math.round(c.bytes/1024)+' KB':'','Verify file'].filter(Boolean).join(' · '));
    const input=document.createElement('input');input.type='file';input.setAttribute('aria-label','Verify '+r.code+' on this device');
    const out=make('output','Choose the downloaded file to compare it locally.');
    input.onchange=async()=>{
      const f=input.files[0];if(!f)return;
      out.textContent='Checking file…';
      try{
        const match=(!c.bytes||f.size===c.bytes)&&f.size<256*1024*1024&&Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await f.arrayBuffer())),x=>x.toString(16).padStart(2,'0')).join('')===c.sha256;
        if(f===input.files[0])out.textContent=match?'Exact match to the indexed drawing.':'Different file or revision. Confirm with the issuing agency.';
      }catch{out.textContent='Unable to verify this file on this device.'}
    };
    info.append(meta,make('small',c.note||'Check usage terms with the agency.'),make('code',c.sha256),input,out);
    body.append(info);
  }
  window.addEventListener('storage',e=>{
    if(e.key===storage||e.key===null){try{saved=new Set(JSON.parse(localStorage.getItem(storage)||'[]'));filter()}catch{}}
  });

  function inPlace(r){
    if(place==='signs')return r.category==='Sign drawing'||/\bsign(s|ing|age)?\b/i.test(r.title);
    if(place==='bay')return ['bay','sf'].includes(r.region);
    return !place||place===r.region||place===r.state;
  }
  function choose(){
    const subset=rows.filter(r=>(!state.value||r.state===state.value)&&inPlace(r));
    const before=agency.value;
    agency.replaceChildren(new Option('All agencies',''),...distinct(subset,'agency').map(a=>new Option(a,a)));
    if([...agency.options].some(o=>o.value===before))agency.value=before;
  }
  function draw(){
    const frag=document.createDocumentFragment();
    for(const r of matches.slice(results.childElementCount,limit)){
      const box=document.createElement('article'),body=document.createElement('div');
      body.append(make('small',[r.state,r.agency,r.edition].filter(Boolean).join('  ·  ')),link([r.code,r.title].filter(Boolean).join('  '),r.url));
      const actions=make('div','');
      actions.append(make('small',[r.category,r.format].filter(Boolean).join('  ·  ')));
      if(r.sourceUrl&&r.sourceUrl!==r.url)actions.append(link('Agency index',r.sourceUrl));
      if(r.localUrl)actions.prepend(link(r.cad?.sds?'View in SDS':'View sheet',r.localUrl));
      if(hasCAD(r))cadActions(r,body,actions);
      actions.append(saveBtn(r));
      box.append(body,actions);frag.append(box);
    }
    results.append(frag);more.hidden=matches.length<=limit;
    status.textContent=matches.length?matches.length.toLocaleString('en-US')+' records from '+distinct(matches,'agency').length+(distinct(matches,'agency').length===1?' agency':' agencies'):'No matches. Try fewer filters or a shorter code.';
  }
  function filter(){
    const words=query.value.trim().split(/\s+/).map(norm).filter(Boolean);
    const rank=norm(query.value);
    updateSet();
    matches=rows.filter(r=>(!mode||(mode==='saved'?saved.has(idFor(r)):hasCAD(r)&&(mode==='dgn'?r.cad.format==='DGN':r.cad.format!=='DGN')))&&inPlace(r)&&(!state.value||r.state===state.value)&&(!agency.value||agency.value===r.agency)&&(!type.value||type.value===r.category)&&words.every(w=>r.key.includes(w)));
    if(rank)matches.sort((a,b)=>Number(norm(b.code)===rank)-Number(norm(a.code)===rank));
    results.replaceChildren();limit=40;draw();
    for(const b of root.querySelectorAll('nav button'))b.setAttribute('aria-pressed',String(places[b.textContent]===place));
    const p=new URLSearchParams({west:'1'});
    Object.entries({files:mode,place,q:query.value,state:state.value,agency:agency.value,kind:type.value}).forEach(([k,v])=>{if(v)p.set(k,v)});
    history.replaceState(history.state,'','?'+p);
  }
  function reset(next=''){
    mode='';place=next;state.value=['OR','WA'].includes(place)?place:'';
    agency.value=query.value=type.value='';choose();filter();
  }
  async function load(){
    try{
      const res=await fetch('/js/west-index.json?v=e24ade65d6ee');
      if(!res.ok)throw Error();
      const raw=await res.json();
      rows=raw.map(r=>({...r,key:norm([r.code,r.agency,r.title,r.category,r.state,({CA:'California',WA:'Washington',OR:'Oregon'})[r.state],
          ({PBOT:'Portland',ODOT:'Oregon DOT',WSDOT:'Washington DOT',SFMTA:'San Francisco SF', 'San Francisco Public Works':'SF DPW','San Francisco Planning':'SF', 'Santa Clara Valley Transportation Authority':'VTA','Metropolitan Transportation Commission':'MTC'})[r.agency],...r.keywords].join(' '))}));
      type.replaceChildren(new Option('All collections',''),...distinct(rows,'category').map(t=>new Option(t,t)));
      place=Object.values(places).includes(params.get('place'))?params.get('place'):'';
      state.value=params.get('state')||'';choose();agency.value=params.get('agency')||'';type.value=params.get('kind')||'';query.value=params.get('q')||'';
      for(const [label,id] of Object.entries(places)){
        const b=make('button',label);b.onclick=()=>reset(place===id?'':id);$('nav').append(b);
      }
      $('.wc-bar button').onclick=()=>reset();
      state.onchange=()=>{place='';agency.value='';choose();filter();};
      agency.onchange=type.onchange=query.oninput=filter;
      more.onclick=()=>{const n=limit;limit+=40;draw();results.children[n]?.querySelector('a')?.focus();};
      filter();
    }catch{
      const b=make('button','Retry index');b.onclick=load;status.replaceChildren('Index unavailable. ',b);
    }
  }
  load();
})();
