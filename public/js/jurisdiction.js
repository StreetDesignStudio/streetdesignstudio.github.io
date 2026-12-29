// Reading preferences work independently of agency data and unavailable storage.
(() => {
  const root=document.documentElement;
  const defaults={width:'auto',panels:'focus',grid:'auto',scale:'fit'};
  const choices={width:['auto','narrow','wide'],panels:['auto','focus'],grid:['auto','1','2','3']};
  const get=key=>{try{return localStorage.getItem(key);}catch{return null;}};
  const save=(key,value)=>{try{if(value===null)localStorage.removeItem(key);else localStorage.setItem(key,value);}catch{}};
  const valid=(key,value)=>key==='scale' ? value==='fit'||(/^\d+$/.test(value)&&Number(value)>=10&&Number(value)<=150) : choices[key]?.includes(value);
  const state={...defaults};
  const controls=[...document.querySelectorAll('[data-pref]')];
  const oldScale=get('display-schema')!=='2';
  for(const key of Object.keys(defaults)){
    let value=get('display-'+key);
    if(key==='scale'&&oldScale&&value==='100'){
      value='fit';save('display-scale',null);save('sss-sheet-size-v1',JSON.stringify('fit'));
    }
    if(key==='scale'&&!value){try{const prior=JSON.parse(get('sss-sheet-size-v1'));if(prior!==null)value=String(prior);}catch{}}
    if(valid(key,value))state[key]=value;
  }
  save('display-schema','2');
  function apply(detail={}){
    for(const [key,value] of Object.entries(state))root.dataset['reader'+key]=value;
    root.style.setProperty('--reader-sheet-width',state.scale==='fit'?'100%':state.scale+'%');
    root.style.setProperty('--regional-scale',state.scale==='fit'?'100%':state.scale+'%');
    let localGrid=false;try{localGrid=Boolean(JSON.parse(get('sss-layout'))?.grid);}catch{}
    root.toggleAttribute('data-grid',state.grid!=='auto'||localGrid);
    for(const control of controls){
      const value=state[control.dataset.pref];
      if(control.dataset.pref==='scale'){
        control.querySelectorAll('[data-custom-size]').forEach(option=>option.remove());
        if(![...control.options].some(option=>option.value===value)){
          const custom=new Option(value+'% width',value);custom.dataset.customSize='';control.add(custom);
        }
      }
      control.value=value;
    }
    const sidebar=document.getElementById('starlight__sidebar');
    if(state.panels==='focus'&&sidebar?.matches(':popover-open'))sidebar.hidePopover();
    window.dispatchEvent(new CustomEvent('sss:display-change',{detail:{...detail,state:{...state}}}));
    window.dispatchEvent(new Event('resize'));
  }
  function set(key,value){
    value=String(value);if(!Object.hasOwn(defaults,key)||!valid(key,value))return false;
    state[key]=value;save('display-'+key,value===defaults[key]?null:value);
    if(key==='scale')save('sss-sheet-size-v1',JSON.stringify(value==='fit'?'fit':Number(value)));
    apply({key});return true;
  }
  function reset(){
    Object.assign(state,defaults);
    for(const key of Object.keys(defaults))save('display-'+key,null);
    for(const key of ['sss-sheet-size-v1','sss-layout','sss-chart-size-signs','sss-chart-size-markings'])save(key,null);
    root.style.removeProperty('--card-scale');apply({reset:true});
    const status=document.querySelector('[data-view-status]');if(status)status.textContent='View restored to defaults.';
  }
  window.SSSDisplay={getState:()=>({...state}),set,reset};
  controls.forEach(control=>control.addEventListener('change',()=>{
    const status=document.querySelector('[data-view-status]');if(status)status.textContent='';
    set(control.dataset.pref,control.value);
  }));
  document.querySelector('[data-reset-view]')?.addEventListener('click',reset);
  window.addEventListener('storage',event=>{
    if(event.key===null||event.key?.startsWith('display-')){
      for(const key of Object.keys(defaults)){const value=get('display-'+key);state[key]=valid(key,value)?value:defaults[key];}
      apply({external:true});
    }
  });
  apply({initial:true});
})();

(() => {
  const base = '';
  const store = 'standards-agency';
  const url = new URL(location.href);
  function clearAgency(){
    try{localStorage.removeItem(store);}catch{}
    document.documentElement.removeAttribute('data-agency-mode');
    document.documentElement.style.removeProperty('--agency-hue');
    if(window.SSSAgency)window.SSSAgency.active='';
  }
  document.querySelectorAll('[data-global-home], .title-wrapper .site-title').forEach(anchor=>{
    anchor.href=base+'/?agency=';
    anchor.addEventListener('click',event=>{
      if(!event.ctrlKey&&!event.metaKey&&!event.shiftKey&&!event.altKey&&event.button===0){clearAgency();event.preventDefault();location.assign(base+'/');}
    });
  });
  if(url.pathname===base+'/'&&!url.searchParams.get('agency'))clearAgency();
  const modes = window.__agencyCatalog;
  if (!modes) return;
  let active = url.searchParams.get('agency');
  try { if (active === null) active = localStorage.getItem(store); } catch {}
  if (!Object.hasOwn(modes, active)) active = '';
  const inScope = (href, key=active) => {
    if (!key) return true;
    const dest = new URL(href, location.href);
    if (dest.origin !== location.origin || !dest.pathname.startsWith(base+'/')) return false;
    const path = dest.pathname.slice(base.length);
    return modes[key].roots.some(prefix => path.startsWith(prefix));
  };
  window.SSSAgency = {active, inScope};
  function change(key) {
    if (key && !Object.hasOwn(modes,key)) return;
    try { if (key) localStorage.setItem(store,key); else localStorage.removeItem(store); } catch {}
    location.assign((key ? modes[key].home : base+'/regions/')+'?agency='+encodeURIComponent(key));
  }
  if (url.searchParams.has('agency')) {
    try { if(active)localStorage.setItem(store,active);else localStorage.removeItem(store); } catch {}
  }
  const searchPath=base+'/search/';
  const mapPath=base+'/map/';
  const toolsPath=base+'/tools/';
  if(active && !inScope(location.href) && location.pathname!==searchPath && location.pathname!==toolsPath && !location.pathname.startsWith(mapPath)){
    location.replace(modes[active].home+'?agency='+encodeURIComponent(active)); return;
  }
  const select=document.querySelector('#agency-mode');
  if(select){
    for(const [key,m] of Object.entries(modes).sort((a,b)=>(a[1].short||a[1].name).localeCompare(b[1].short||b[1].name)))select.add(new Option(m.short||m.name,key));
    select.value=active;select.addEventListener('change',()=>change(select.value));
  }
  if(active){
    const activeName=modes[active].short||modes[active].name;
    document.documentElement.dataset.agencyMode=active;
    const hue=[...active].reduce((a,c)=>(a*31+c.charCodeAt(0))%360,0);
    document.documentElement.style.setProperty('--agency-hue',String(hue));
    document.title=modes[active].name+' · '+document.title;
    document.querySelectorAll('.sss-topnav,.sidebar-content,.right-sidebar-panel nav,.sss-pager').forEach(nav=>{
      nav.querySelectorAll('a[href]').forEach(a=>{
        const path=new URL(a.href).pathname;
        if(!inScope(a.href) && path!==searchPath && path!==toolsPath && !path.startsWith(mapPath)) (a.closest('li')||a).hidden=true;
      });
      nav.querySelectorAll('details').forEach(d=>{if(![...d.querySelectorAll('a')].some(a=>!a.closest('[hidden]')))d.hidden=true;});
    });
    document.querySelectorAll('main a[href]').forEach(a=>{
      const dest=new URL(a.href);
      if(dest.origin!==location.origin || !dest.pathname.startsWith(base+'/') || !dest.pathname.endsWith('/') || inScope(a.href) || dest.pathname===searchPath || dest.pathname===toolsPath || dest.pathname.startsWith(mapPath))return;
      const card=a.closest('figure,.dx-card,.pbig,.scard,li');
      if(card && !card.closest('.prov,.dtext'))card.hidden=true;
      else a.replaceWith(document.createTextNode(a.textContent));
    });
    const label=document.querySelector('[data-workspace-name]');
    if(label)label.textContent=activeName;
    const preferences=label?.closest('details');
    if(preferences){
      const home=preferences.querySelector('[data-agency-home]');
      if(home){home.href=modes[active].home;home.textContent=activeName+' standards';home.hidden=false;}
      const exit=preferences.querySelector('[data-exit-agency]');
      if(exit){exit.hidden=false;exit.textContent='Exit '+activeName+' Mode';exit.addEventListener('click',()=>{clearAgency();location.assign(base+'/');});}
    }
    document.querySelectorAll('[data-set-mode]').forEach(e=>e.hidden=true);
    const searchLink=document.querySelector('.sss-search-link');
    if(searchLink)searchLink.setAttribute('aria-label','Search '+modes[active].name);
    const facets=document.querySelector('#standards-search select[name="source"]');
    if(facets){facets.value='';facets.hidden=true;document.querySelector('label[for=standards-source]')?.setAttribute('hidden','');}
  }
  document.querySelectorAll('[data-set-mode]').forEach(b=>b.onclick=()=>change(b.dataset.setMode));
  const browser=document.querySelector('.agency-browser');
  if(browser){
    const input=browser.querySelector('input'), list=browser.querySelector('ul');
    const count=browser.querySelector('[role=status]'), more=browser.querySelector('button');
    const browseLabel=more.textContent;
    const clear=document.createElement('button');clear.type='button';clear.className='ai-btn ghost filter-clear';clear.textContent='Clear search';
    input.after(clear);
    let request, limit=12, browsed=false, revision=0;

    function collection(){
      if(!request)request=fetch(base+'/data/collections/'+browser.dataset.agency+'.json')
        .then(r=>{if(!r.ok)throw new Error('Index unavailable');return r.json();})
        .then(rows=>rows.filter(([path])=>inScope(base+path,browser.dataset.agency)&&base+path!==modes[browser.dataset.agency].home))
        .catch(error=>{request=undefined;throw error;});
      return request;
    }
    async function display(){
      const current=++revision;
      clear.disabled=!input.value&&!browsed;
      if(!input.value.trim() && !browsed){
        list.replaceChildren();count.textContent='';more.hidden=false;more.textContent=browseLabel;return;
      }
      try{
        const entries=await collection();
        if(current!==revision)return;
        const words=input.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
        if(!words.length && !browsed)return;
        const ranks=new Map();
        const found=entries.filter(row=>{
          const [path,title,tag,keys]=row;
          if(words.length && path.startsWith('/details/ladot/mpp-531-') && window.SSSSearch?.drawingIndex){
            row.drawing ||= window.SSSSearch.drawingIndex(title,keys);
            const rank=row.drawing(input.value);
            if(rank){ranks.set(row,rank);return true;}
          }
          return words.every(t=>(title+' '+keys.join(' ')+' '+path).toLowerCase().includes(t));
        });
        if(ranks.size)found.sort((a,b)=>(ranks.get(b)||0)-(ranks.get(a)||0));
        list.replaceChildren(...found.slice(0,limit).map(([path,title])=>{
          const li=document.createElement('li'),a=document.createElement('a');a.href=base+path;a.textContent=title;li.append(a);return li;
        }));
        count.textContent=found.length ? 'Showing '+Math.min(limit,found.length)+' of '+found.length.toLocaleString() : 'No matching references';
        more.textContent='Show more';more.hidden=found.length<=limit;
      }catch{
        if(current!==revision)return;
        count.textContent='Collection index unavailable.';more.hidden=false;more.textContent='Retry';
      }
    }
    input.oninput=()=>{limit=12;browsed=false;display();};
    more.onclick=()=>{if(browsed||input.value.trim())limit+=12;browsed=true;display();};
    clear.onclick=()=>{input.value='';limit=12;browsed=false;display();input.focus();};
    clear.disabled=true;
  }
  const bar=document.querySelector('.reg-controls');
  if(bar){
    const pages=[...document.querySelectorAll('.reg-page')], select=bar.querySelector('select');
    const filter=document.createElement('input');filter.type='search';filter.placeholder='Find a sheet or phrase';filter.ariaLabel=filter.placeholder;
    const matches=document.createElement('span');matches.setAttribute('role','status');bar.prepend(filter,matches);
    const records=pages.map(page=>({page,words:page.textContent.toLowerCase()}));
    function filterList(){
      const words=filter.value.toLowerCase().trim().split(/\s+/);
      const rows=records.filter(row=>words.every(w=>row.words.includes(w)));
      select.replaceChildren(...rows.map(({page})=>new Option(page.dataset.label,page.id)));
      matches.textContent=filter.value?rows.length+' matches':'';
      select.disabled=!rows.length;
      if(rows.some(({page})=>page===bar._current))select.value=bar._current.id;
      else if(rows.length && filter.value)go(rows[0].page.id);
    }
    filter.oninput=filterList;filterList();
    function draw(){
      const current=pages.find(p=>'#'+p.id===location.hash)||pages[0];
      (bar._current || pages[0]).hidden=true;
      current.hidden=false;bar._current=current;select.value=current.id;
      const scan=current.querySelector('.reg-scan');
      if(scan && !scan.firstElementChild){
        const im=new Image();im.src=scan.href;im.alt=scan.dataset.title;scan.replaceChildren(im);
      }
      if(!contact.hidden)showGrid();
      const n=pages.indexOf(current);
      bar.querySelector('[data-step="-1"]').disabled=n===0;bar.querySelector('[data-step="1"]').disabled=n===pages.length-1;
    }
    pages.forEach(p=>p.hidden=true);
    const contact=document.querySelector('.reg-contact'),overview=bar.querySelector('.reg-overview');
    function showGrid(){
      contact.replaceChildren();
      const start=Math.floor(pages.indexOf(bar._current)/12)*12;
      for(const page of pages.slice(start,start+12)){
        const card=document.createElement('a'),im=new Image();
        im.src=page.querySelector('.reg-scan').href;im.loading='lazy';im.alt='';
        card.href='#'+page.id;card.append(im,document.createTextNode(page.dataset.label));
        card.onclick=e=>{e.preventDefault();contact.hidden=true;overview.setAttribute('aria-expanded','false');go(page.id);};
        contact.append(card);
      }
    }
    overview.onclick=()=>{contact.hidden=!contact.hidden;overview.setAttribute('aria-expanded',String(!contact.hidden));if(!contact.hidden)showGrid();};
    function go(id){history.pushState(null,'','#'+id);draw();}
    select.onchange=()=>go(select.value);
    bar.querySelectorAll('[data-step]').forEach(b=>b.onclick=()=>go(pages[pages.indexOf(bar._current)+Number(b.dataset.step)].id));
    bar.hidden=false;draw();window.addEventListener('hashchange',draw);window.addEventListener('popstate',draw);
  }
})();
window.addEventListener('storage',event=>{
  if(event.key==='standards-agency'){
    const url=new URL(location.href);url.searchParams.delete('agency');location.replace(url.href);
  }
});
