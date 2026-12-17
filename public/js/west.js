// A local index points to agency originals. Never load third-party viewers by default.
(()=>{
  const root=document.getElementById('west-sources');
  if(!root)return;
  const $=s=>root.querySelector(s), params=new URLSearchParams(location.search);
  root.innerHTML='<div class="eyebrow"><a href="/guides/">Standards</a> / Agency collections</div><h1>West Coast standards</h1>'+
    '<p>Find a standard plan, sign drawing or design manual. Open the agency source to check revisions and local requirements.</p>'+
    '<nav aria-label="Featured collections"></nav>'+
    '<div class="wc-filters"><label>Search by number or topic<input type="search" placeholder="Try curb ramps, signs or bicycle"></label>'+
    '<label>State<select id="wc-state"><option value="">All states</option><option value="CA">California</option><option value="OR">Oregon</option><option value="WA">Washington</option></select></label>'+
    '<label>Agency<select id="wc-agency"></select></label><label>Collection<select id="wc-type"></select></label></div>'+
    '<div class="wc-bar"><span role="status">Opening the index…</span><button type="button">Reset</button></div><div class="wc-results"></div><button class="wc-more" hidden>Show more</button>';
  const query=$('input'), state=$('#wc-state'), agency=$('#wc-agency'), type=$('#wc-type'), status=$('[role=status]'), results=$('.wc-results'), more=$('.wc-more');
  const make=(tag,txt)=>Object.assign(document.createElement(tag),{textContent:txt});
  const link=(txt,url)=>Object.assign(make('a',txt),{href:url,target:'_blank',rel:'noopener noreferrer'});
  const norm=s=>s.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g,'');
  const distinct=(rows,field)=>[...new Set(rows.map(r=>r[field]))].sort();
  let rows=[], matches=[], limit=40, place='';
  const places={'San Francisco':'sf','Seattle':'sea','Bay Area':'bay','Oregon':'OR','Washington':'WA','Sign resources':'signs'};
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
      box.append(body,actions);frag.append(box);
    }
    results.append(frag);more.hidden=matches.length<=limit;
    status.textContent=matches.length?matches.length.toLocaleString('en-US')+' records from '+distinct(matches,'agency').length+(distinct(matches,'agency').length===1?' agency':' agencies'):'No matches. Try fewer filters or a shorter code.';
  }
  function filter(){
    const words=query.value.trim().split(/\s+/).map(norm).filter(Boolean);
    const rank=norm(query.value);
    matches=rows.filter(r=>inPlace(r)&&(!state.value||r.state===state.value)&&(!agency.value||agency.value===r.agency)&&(!type.value||type.value===r.category)&&words.every(w=>r.key.includes(w)));
    if(rank)matches.sort((a,b)=>Number(norm(b.code)===rank)-Number(norm(a.code)===rank));
    results.replaceChildren();limit=40;draw();
    for(const b of root.querySelectorAll('nav button'))b.setAttribute('aria-pressed',String(places[b.textContent]===place));
    const p=new URLSearchParams({west:'1'});
    Object.entries({place,q:query.value,state:state.value,agency:agency.value,kind:type.value}).forEach(([k,v])=>{if(v)p.set(k,v)});
    history.replaceState(history.state,'','?'+p);
  }
  function reset(next=''){
    place=next;state.value=['OR','WA'].includes(place)?place:'';
    agency.value=query.value=type.value='';choose();filter();
  }
  async function load(){
    try{
      const res=await fetch('/js/west-index.json?v=d410dda64897');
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
