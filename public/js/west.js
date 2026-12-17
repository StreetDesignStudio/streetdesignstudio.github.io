// A local index points to agency originals. Never load third-party viewers by default.
(()=>{
  const root=document.getElementById('west-sources');
  if(!root)return;
  const $=s=>root.querySelector(s), params=new URLSearchParams(location.search);
  root.innerHTML='<div class="eyebrow"><a href="/guides/">Standards</a> / Agency collections</div><h1>West Coast standards</h1>'+
    '<p>Select a title for the source sheet. Filter by format, save drawings or match downloaded files to their source sheets.</p>'+
    '<nav aria-label="Featured collections"></nav>'+
    '<div class="wc-filters"><label>Search by number or topic<input type="search" placeholder="Try curb ramps, signs or unitless"></label>'+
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
  let saved=new Set(), mode=['dwg','zip','dgn','saved'].includes(params.get('files'))?params.get('files'):'';
  try{saved=new Set(JSON.parse(localStorage.getItem(storage)||'[]'));}catch{}
  const tools=make('div','');tools.className='wc-set';
  const report=make('output','');
  const toggleMode=next=>{mode=mode===next?'':next;units.value='';filter()};
  const only=btn('DWG',()=>toggleMode('dwg'));
  const basket=btn('Saved',()=>toggleMode('saved'));
  const absolute=url=>url?new URL(url,location.href).href:'';
  // Header values describe the file only. Never apply an automatic scale factor.
  const direct=r=>hasCAD(r)&&r.cad.format==='DWG';
  const unitKey=c=>c?.format!=='DWG'?'':c.insunits===0?'unitless':
    c.insunits===1?'inches':c.insunits===2?'feet':'unchecked';
  const unitNames={unitless:'Unitless',inches:'Inches',feet:'Feet',unchecked:'Unchecked'};
  const unitLabel=c=>unitNames[unitKey(c)]||'';
  function unitNote(c){
    if(!unitLabel(c))return '';
    if(unitKey(c)==='unchecked')return 'DWG units unchecked · Inspect INSUNITS and verify a known dimension before insertion.';
    const hint=c.insunits===0?'Establish scale before insertion.':
      c.insunits===1?'Check the 12× conversion risk in a feet drawing.':'Verify a known dimension after insertion.';
    return 'DWG header · '+unitLabel(c)+' · '+hint;
  }
  function showUnits(el,c){
    if(!unitLabel(c))return;
    const note=make('small',unitNote(c));
    note.className='wc-units'+([0,1].includes(c.insunits)?' wc-caution':'');
    el.append(note);
  }
  function downloadList(records,filename){
    const lines=[['Agency','Detail','Title','Edition','CAD file','Sheet','Agency index','SHA-256','Size in bytes','Version','Notes','Format','Provider','Source record','Collection','State','Sheet SHA-256','Sheet bytes','INSUNITS','Declared units','Scale check'],
      ...records.map(r=>[r.agency,r.code,r.title,r.edition,absolute(r.cad?.url),r.pdf||(r.format==='PDF'?r.url:''),r.sourceUrl,r.cad?.sha256,r.cad?.bytes,r.cad?.version,r.cad?.note,r.cad?.format,r.cad?(r.cad.sds?'SDS':'Agency'):'',r.url,r.category,r.state,r.sheetHash,r.sheetBytes,r.cad?.insunits,unitLabel(r.cad),unitNote(r.cad)])];
    const q=v=>'"'+String(v??'').replace(/^([\s]*[=+@-])/,"'$1").replaceAll('"','""')+'"';
    const url=URL.createObjectURL(new Blob(['\uFEFF'+lines.map(line=>line.map(q).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
    const a=document.createElement('a');a.href=url;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
  }
  const zip=btn('DWG archives',()=>toggleMode('zip'));
  const dgn=btn('DGN files',()=>toggleMode('dgn'));
  const csv=btn('Export all saved',()=>downloadList(rows.filter(r=>saved.has(idFor(r))),'SDS-agency-drawings.csv'));
  tools.append(only,zip,dgn,basket,csv,report);
  root.querySelector('.wc-bar').before(tools);
  // Filter actual header values, never words such as “feet” in a sheet title.
  const review=make('div',''),label=make('label','DWG units'),units=make('select','');
  review.className='wc-review';review.hidden=true;
  units.id='wc-units';label.htmlFor=units.id;
  const unitOptions={'':'All units',caution:'Inches or unitless',...unitNames};
  for(const [key,name] of Object.entries(unitOptions))units.add(new Option(name,key));
  units.value=Object.hasOwn(unitOptions,params.get('units'))?params.get('units'):'';
  units.onchange=()=>filter();
  const exportDWGs=btn('Export DWG list',()=>downloadList(matches.filter(direct),'SDS-DWG-unit-review.csv'));
  review.append(label,units,exportDWGs,make('small','Header values only. Check scale against a known dimension. The CSV includes all filtered DWGs, even on later pages.'));
  tools.after(review);
  function filterUnits(subset){
    review.hidden=mode!=='dwg'&&mode!=='saved';
    if(review.hidden){units.value='';return subset}
    const dwgs=subset.filter(direct);
    const hasUnit=(r,k)=>k==='caution'?['inches','unitless'].includes(unitKey(r.cad)):unitKey(r.cad)===k;
    for(const option of units.options){
      const key=option.value;
      const n=key?dwgs.filter(r=>hasUnit(r,key)).length:subset.length;
      const title=!key&&mode==='saved'?'All saved formats':unitOptions[key];
      option.text=title+' ('+n+')';
    }
    const filtered=units.value?dwgs.filter(r=>hasUnit(r,units.value)):dwgs;
    exportDWGs.disabled=!filtered.length;
    exportDWGs.textContent='Export DWG list ('+filtered.length+')';
    return units.value?filtered:subset;
  }
  // Match original bytes, never a filename or a similar drawing number.
  const byHash=new Map(), sizes=new Set();
  const panel=make('details','');
  panel.className='wc-match';
  const files=document.createElement('input');
  files.type='file';files.multiple=true;files.disabled=true;
  files.setAttribute('aria-label','Choose downloaded CAD files');
  const summary=make('output',''), found=make('ol','');
  const meter=make('progress','');
  meter.hidden=true;meter.setAttribute('aria-label','Files checked');
  const controls=make('div','');
  let run=0, identified=new Set();
  const clear=btn('Clear files',()=>{
    run++;files.value='';identified.clear();found.replaceChildren();
    summary.textContent='';meter.hidden=true;controls.hidden=true;
  });
  const add=btn('Save matches',()=>{
    const next=new Set([...saved,...identified]);
    try{localStorage.setItem(storage,JSON.stringify([...next]));saved=next;}
    catch{summary.textContent='Storage unavailable. Matches remain in this tab.';return}
    filter();
    summary.textContent=identified.size+' distinct records saved. Export all saved includes the full saved set.';
  });
  controls.append(add,clear);controls.hidden=true;
  panel.append(make('summary','Identify downloaded CAD files'),
    make('p','Choose original DWGs, unopened ZIPs or DGNs. PDF matching is available for sheets marked “PDF check”. Files stay on this device. SHA-256 checks run against all collections, regardless of filters. A match confirms file identity only.'),
    files,meter,summary,controls,found);
  review.after(panel);
  function indexFile(r,hash,bytes,format){
    if(!hash||!bytes)return;
    if(!byHash.has(hash))byHash.set(hash,[]);
    byHash.get(hash).push({r,bytes,format});sizes.add(bytes);
  }
  function indexFiles(){
    byHash.clear();sizes.clear();
    for(const r of rows.filter(hasCAD)){
      const c=r.cad;
      indexFile(r,c.sha256,c.bytes,c.format);
      indexFile(r,r.sheetHash,r.sheetBytes,'PDF');
    }
    files.disabled=false;
  }
  async function digestFile(file){
    if(!crypto.subtle||file.size>=256*1024*1024)throw Error('Cannot read locally');
    const digest=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());
    return Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('');
  }
  files.onchange=async()=>{
    const token=++run, batch=Array.from(files.files);
    found.replaceChildren();identified=new Set();add.disabled=true;add.textContent='Save matches';
    controls.hidden=meter.hidden=!batch.length;meter.max=batch.length||1;meter.value=0;
    let matched=0, unreadable=0;
    const totals=()=>meter.value+' / '+batch.length+' checked · '+matched+' matched · '+
      (meter.value-matched-unreadable)+' unmatched · '+unreadable+' unreadable';
    summary.textContent=totals();
    // Web Crypto buffers each input. Read one candidate at a time.
    for(const file of batch){
      const item=make('li','');item.append(make('b',file.name));
      let list=[];
      try{
        if(sizes.has(file.size))list=(byHash.get(await digestFile(file))||[]).filter(hit=>hit.bytes===file.size);
      }catch{unreadable++;list=null}
      if(token!==run)return;
      if(list===null)item.append(make('span','Could not read this file. Try again.'));
      else if(!list.length)item.append(make('span','No exact match. Check the revision or choose the original archive.'));
      else{
        matched++;
        for(const {r,format} of list){
          identified.add(idFor(r));
          const meta=[r.agency,r.code,r.edition||'Edition unlisted',format+' matched'].filter(Boolean);
          item.append(make('span',meta.join(' · ')),link(r.title,r.pdf||r.url));
          if(format==='PDF')item.append(link('Get '+r.cad.format,r.cad.url));
          if(r.sourceUrl&&r.sourceUrl!==(r.pdf||r.url))item.append(link('Agency index',r.sourceUrl));
          showUnits(item,r.cad);
          if(r.cad.note)item.append(make('small',r.cad.note));
        }
      }
      found.append(item);meter.value++;summary.textContent=totals();
    }
    add.disabled=!identified.size;add.textContent='Save matches ('+identified.size+')';
  };

  function updateFormats(scoped){
    for(const [format,control,label] of [['DWG',only,'DWG files'],['ZIP',zip,'DWG archives'],['DGN',dgn,'DGN files']]){
      const n=scoped.filter(r=>hasCAD(r)&&r.cad.format===format).length;
      control.textContent=label+' ('+n+')';
      control.setAttribute('aria-label',label);
      control.setAttribute('aria-description',n+' in this selection');
      control.setAttribute('aria-pressed',String(mode===format.toLowerCase()));
    }
  }
  function updateSet(){
    const count=rows.filter(r=>saved.has(idFor(r))).length;
    basket.textContent='Saved ('+count+')';csv.disabled=!count;
    basket.setAttribute('aria-pressed',String(mode==='saved'));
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
    showUnits(body,c);
    const info=make('details','');
    const meta=make('summary',[c.version,c.bytes?Math.round(c.bytes/1024)+' KB':'','Verify file'].filter(Boolean).join(' · '));
    const input=document.createElement('input');input.type='file';input.setAttribute('aria-label','Verify '+r.code+' on this device');
    const out=make('output','Choose the downloaded file to compare it locally.');
    input.onchange=async()=>{
      const f=input.files[0];if(!f)return;
      out.textContent='Checking file…';
      try{
        const match=(!c.bytes||f.size===c.bytes)&&await digestFile(f)===c.sha256;
        if(f===input.files[0])out.textContent=match?'Exact match to the indexed '+c.format+' file.':'Different file or revision. Confirm with the issuing agency.';
      }catch{out.textContent='Unable to verify this file on this device.'}
    };
    info.append(meta,make('small',c.note||'Check usage terms with the agency.'),make('code',c.sha256),input,out);
    if(r.sheetHash)info.append(make('small','PDF check · Use Identify downloaded CAD files to check this companion PDF.'),make('code',r.sheetHash));
    body.append(info);
  }
  window.addEventListener('storage',e=>{
    if(e.key===storage||e.key===null){try{saved=new Set(JSON.parse(localStorage.getItem(storage)||'[]'));filter()}catch{}}
  });

  function inPlace(r){
    if(place==='sf')return r.region==='sf'||r.agency==='San Francisco Public Utilities Commission';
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
      actions.append(make('small',[r.category,r.format,r.sheetHash?'PDF check':''].filter(Boolean).join('  ·  ')));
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
    const scoped=rows.filter(r=>inPlace(r)&&(!state.value||r.state===state.value)&&(!agency.value||agency.value===r.agency)&&(!type.value||type.value===r.category)&&words.every(w=>r.key.includes(w)));
    updateFormats(scoped);updateSet();
    matches=filterUnits(scoped.filter(r=>!mode||(mode==='saved'?saved.has(idFor(r)):hasCAD(r)&&r.cad.format===mode.toUpperCase())));
    if(rank)matches.sort((a,b)=>Number(norm(b.code)===rank)-Number(norm(a.code)===rank));
    results.replaceChildren();limit=40;draw();
    for(const b of root.querySelectorAll('nav button'))b.setAttribute('aria-pressed',String(places[b.textContent]===place));
    const p=new URLSearchParams({west:'1'});
    Object.entries({files:mode,units:units.value,place,q:query.value,state:state.value,agency:agency.value,kind:type.value}).forEach(([k,v])=>{if(v)p.set(k,v)});
    history.replaceState(history.state,'','?'+p);
  }
  function reset(next='',keepFormat=false){
    if(!keepFormat)mode='';
    place=next;state.value=['OR','WA'].includes(place)?place:'';
    agency.value=query.value=type.value='';choose();filter();
  }
  async function load(){
    try{
      const res=await fetch('/js/west-index.json?v=50ddce3724f6');
      if(!res.ok)throw Error();
      const raw=await res.json();
      rows=raw.map(r=>({...r,key:norm([r.code,r.agency,r.title,r.category,r.state,({CA:'California',WA:'Washington',OR:'Oregon'})[r.state],
          ({PBOT:'Portland',ODOT:'Oregon DOT',WSDOT:'Washington DOT',SFMTA:'San Francisco SF', 'San Francisco Public Works':'SF DPW','San Francisco Planning':'SF', 'Santa Clara Valley Transportation Authority':'VTA','Metropolitan Transportation Commission':'MTC'})[r.agency],...r.keywords,unitLabel(r.cad)].join(' '))}));
      indexFiles();
      type.replaceChildren(new Option('All collections',''),...distinct(rows,'category').map(t=>new Option(t,t)));
      place=Object.values(places).includes(params.get('place'))?params.get('place'):'';
      state.value=params.get('state')||'';choose();agency.value=params.get('agency')||'';type.value=params.get('kind')||'';query.value=params.get('q')||'';
      for(const [label,id] of Object.entries(places)){
        const b=make('button',label);b.onclick=()=>reset(place===id?'':id,true);$('nav').append(b);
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
