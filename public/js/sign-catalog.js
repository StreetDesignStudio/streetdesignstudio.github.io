(() => {
  const scriptURL=document.currentScript.src;
  let importer;
  function openImporter(){
    if(importer)return importer;
    const host=document.createElement('section');host.id='sign-import-root';
    const chart=document.querySelector('.sign-utilities,.sign-chart-actions')||document.getElementById('sfilter');
    chart.before(host);
    const css=document.createElement('link');css.rel='stylesheet';
    css.href=new URL('sign-import.css',scriptURL);document.head.append(css);
    importer=import(new URL('sign-import.mjs?v=31890f704fbb',scriptURL).href).then(()=>{
      const close=button('close-import','Close import');
      close.onclick=()=>{
        host.hidden=true;
        const url=new URL(location.href);url.searchParams.delete('import');history.replaceState(history.state,'',url);
        importerLink.focus();
      };
      host.prepend(close);
      return host;
    }).catch(()=>{
      host.textContent='Could not load the sign importer. Reload this page to try again.';
    });
    return importer;
  }

  document.addEventListener('paste',event=>{
    const file=Array.from(event.clipboardData?.items||[]).find(i=>i.type.startsWith('image/'))?.getAsFile();
    if(!file)return;
    if(document.getElementById('sign-import-file')){
      const host=document.getElementById('sign-import-root');
      if(host){host.hidden=false;host.scrollIntoView({block:'start'});}
      return;
    }
    event.preventDefault();
    openImporter().then(host=>{
      if(!host)return;
      host.scrollIntoView({block:'start'});
      host.dispatchEvent(new CustomEvent('sign-image',{detail:file}));
    });
  });
  const input=document.getElementById('sq'), status=document.getElementById('sca');
  const origin=document.getElementById('sorigin'), count=document.getElementById('scount');
  const dwgOnly=document.getElementById('chart-dwg-only');
  if(!input||!origin)return;
  const el=(tag,cls,text)=>{
    const n=document.createElement(tag);if(cls)n.className=cls;if(text)n.textContent=text;return n;
  };
  const button=(cls,text)=>{const b=el('button',cls,text);b.type='button';return b;};
  const toolbar=document.getElementById('sfilter'),filters=document.getElementById('sign-filter-options');
  const actions=document.querySelector('.sign-chart-actions');
  const dock=el('div','sign-dock not-content');
  const clear=button('sign-reset','Reset'), empty=el('section','sign-empty');
  clear.id='sign-clear';
  const reset=button('sign-reset','Clear search and filters');
  empty.append(el('h3','','No signs found'),el('p','','Try a shorter code or a different name.'),reset);
  empty.hidden=true;
  const selectors=toolbar.querySelector('.sbtns');
  const buttons=[...selectors.querySelectorAll('button')];
  const ttc=buttons.find(b=>b.dataset.f==='ttc');
  if(ttc)ttc.textContent='Work zone';
  input.placeholder='Search signs by code or name';
  const field=el('div','sign-search');
  input.before(field);field.append(input);
  actions.before(dock);
  dock.append(toolbar,selectors);
  toolbar.append(actions.querySelector('[data-sign-cart]'));
  selectors.append(clear,count);
  toolbar.hidden=false;
  dock.after(empty);
  selectors.setAttribute('role','group');
  selectors.setAttribute('aria-label','Sign categories');
  const secondary=el('div','sign-utilities');
  dock.before(secondary);
  secondary.append(actions);
  const bulk=actions.querySelector('details');
  const bulkLinks=bulk.querySelector('div');
  const importerLink=actions.querySelector('.chart-import');
  importerLink.textContent='Import plan';
  importerLink.addEventListener('click',async event=>{
    if(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
    event.preventDefault();
    const url=new URL(location.href);url.searchParams.set('import','1');history.replaceState(history.state,'',url);
    const host=await openImporter();
    if(host){host.hidden=false;host.scrollIntoView({block:'start'});}
  });
  const originLabel=dwgOnly.closest('label');
  filters.querySelector('.sign-chart-options').prepend(originLabel);
  // Both the header shortcut and this one open the same draft.
  document.addEventListener('DOMContentLoaded',()=>{
    const dynamic=actions.querySelector('a[href*="dynamic="]');
    if(dynamic)bulkLinks.append(dynamic);
    const start=document.querySelector('#library-bar a[href*="legend=1"]');
    if(start)start.addEventListener('click',e=>{
      if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;
      e.preventDefault();window.SSSSignCart.open();
    });
    const sub=document.querySelector('.section-heading p');
    if(sub)sub.textContent='Open a sign for its sizes and layout. Add signs to the cart for a legend or DWGs.';
  },{once:true});
  document.addEventListener('click',e=>{if(!bulk.contains(e.target))bulk.open=false;});
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&bulk.open){bulk.open=false;bulk.querySelector('summary').focus();}
    if(e.key==='/'&&!e.metaKey&&!e.ctrlKey&&!e.altKey&&!document.querySelector('dialog[open]')&&
      !e.target.closest('input,textarea,select,[contenteditable]')){
      e.preventDefault();input.focus();input.select();
    }
  });
  const fold=s=>s.toLowerCase().normalize('NFKD').replace(/[‐‑–—−]/g,'-').replace(/[^a-z0-9]+/g,' ').trim();
  const compact=s=>fold(s).replaceAll(' ','');
  const key=window.SSSSearch?.designation || (s=>s.toUpperCase().replace(/\s/g,''));
  const literal=s=>s.toUpperCase().replace(/[‐‑–—−]/g,'-').replace(/\s+/g,'');
  const published=new Map(),printed=new Map();
  const index=new Map(), primary=new Map(), byCard=new WeakMap();
  function add(map,id,row){if(id){if(!map.has(id))map.set(id,new Set());map.get(id).add(row);}}
  const rows=[...document.querySelectorAll('.sgrid .scard')].map(card=>{
    const tile=card.closest('.sign-tile');
    const codes=[card.dataset.code,...(card.dataset.aliases||'').split('|')].filter(Boolean);
    const choices=[...tile.querySelectorAll('.sign-choice')].map(n=>({
      node:n,input:n.querySelector('input'),code:n.dataset.code,printed:n.dataset.printed,
      keys:[key(n.dataset.code),key(n.dataset.printed)],size:n.dataset.size,preview:n.dataset.preview,url:n.dataset.url,
    }));
    const label=card.querySelector('.scode'),name=card.querySelector('.sname'),image=card.querySelector('.simg img');
    const row={tile,card,choices,label,name,image,group:card.closest('.sseries'),category:card.dataset.cat,
      words:fold([card.dataset.name,card.dataset.code,name?.textContent,...choices.map(c=>c.size)].join(' ')),
      ids:codes.map(compact),source:card.getAttribute('href'),src:image.getAttribute('src'),alt:image.alt,
      title:label.textContent,description:name?.textContent,modified:JSON.parse(card.dataset.modRecords||'[]')};
    row.current=choices[0];
    byCard.set(tile,row);
    add(primary,key(card.dataset.code),row);
    for(const code of codes)add(index,key(code),row);
    for(const choice of choices){
      const value=literal(choice.code);
      const old=published.get(value);
      if(!old||literal(card.dataset.code)===value)published.set(value,row);
      add(printed,literal(choice.printed),row);
    }
    for(const choice of choices)for(const id of choice.keys)add(index,id,row);
    return row;
  });
  const headings=[...document.querySelectorAll('.sgroup')], sections=[...document.querySelectorAll('.sseries')];
  const setHidden=(n,value)=>{if(n&&n.hidden!==value)n.hidden=value;};
  function activate(row,choice,record){
    if(row.current===choice&&row.record===record)return;
    row.current=choice;row.record=record;
    const original=choice===row.choices[0]&&!record;
    for(const c of row.choices)setHidden(c.node,c!==choice);
    // A source-only modified sign must never download its standard counterpart.
    const pick=row.tile.querySelector('.sign-tile-pick');
    setHidden(pick,!choice);
    const size=row.tile.querySelector('.sign-size');
    if(size)size.textContent=choice?(choice.size||'Size unverified'):'Source only';
    const src=original?row.src:record?.image||choice?.preview||row.src;
    if(src!==row.image.getAttribute('src'))row.image.setAttribute('src',src);
    setHidden(row.image,Boolean(!choice&&record&&!record.image));
    row.image.alt=original?row.alt:record?.alt||choice?.code||'';
    row.label.textContent=original?row.title:record?.label||choice?.code||row.title;
    row.card.href=original?row.source:record?.href||choice?.url||row.source;
    if(row.name)row.name.textContent=record?.name||row.description;
  }
  const chooser=el('dialog','sign-chooser');
  chooser.setAttribute('aria-labelledby','sign-choice-heading');
  document.body.append(chooser);
  function choose(row,trigger){
    const heading=el('h2','',row.title);
    heading.id='sign-choice-heading';
    const close=button('choice-close','Close'),top=el('header'),options=el('div','choice-list');
    close.onclick=()=>chooser.close();
    top.append(heading,close);chooser.replaceChildren(top);
    chooser.onclose=()=>{chooser.replaceChildren();trigger.focus({preventScroll:true});};
    if(row.choices.length>1){
      chooser.append(el('p','','Choose the drawing shown on this card.'),options);
      for(const c of [...row.choices].sort((a,b)=>a.code.localeCompare(b.code,'en',{numeric:true}))){
        const b=button('choice-btn',''),im=el('img'),speed=c.code.match(/^R2-1\((\d+)\)$/);
        im.alt='';im.src=c.preview;im.loading='lazy';
        b.append(im,el('strong','',speed?speed[1]+' mph':c.code),el('small','',c.size));
        b.setAttribute('aria-pressed',String(c===row.current));
        if(c.input.checked)b.append(el('span','','In legend'));
        b.onclick=()=>{row.preferred=c;activate(row,c);chooser.close();};
        options.append(b);
      }
      import('./catalog-drawing.js').then(m=>m.watch(options)).catch(()=>{});
    }
    const refs=row.tile.querySelector('.sign-refs');
    if(refs){
      const d=el('details','choice-sources'),copy=refs.cloneNode(true);copy.hidden=false;
      d.append(el('summary','','Plan references'),copy);d.open=row.choices.length<2;chooser.append(d);
    }
    const details=el('a','design-source','Open sign details');details.href=row.source;chooser.append(details);
    chooser.showModal();
  }
  chooser.addEventListener('click',e=>{
    const box=chooser.getBoundingClientRect();
    if(e.target===chooser&&(e.clientX<box.left||e.clientX>box.right||e.clientY<box.top||e.clientY>box.bottom))chooser.close();
  });
  document.addEventListener('click',event=>{
    const button=event.target.closest('.sign-meta .designs');
    if(button)choose(byCard.get(button.closest('.sign-tile')),button);
  });
  // The aliases on the card locate the family. Only aliases of a specific
  // drawing may choose its DWG (e.g. OR2-1-25 selects 25, not the default).
  for(const row of rows){
    for(const choice of row.choices){
      choice.aliases=new Set(JSON.parse(choice.node.dataset.aliases||'[]').map(key));
      for(const id of choice.aliases)add(index,id,row);
    }
    row.references=new Map([...row.tile.querySelectorAll('.sign-refs a[href]')].map(a=>[key(a.textContent),a]));
  }
  // Keep each category within reach on phones. Queries always search the
  // entire catalog, including drawings beyond the current browsing window.
  const batch=matchMedia('(max-width: 48rem)').matches?48:96;
  const batches=new Map();
  for(const heading of headings){
    const id=heading.id, groups=sections.filter(n=>n.dataset.cat===id);
    if(!groups.length)continue;
    const footer=el('div','sign-more'),next=button('sign-next',''),all=button('sign-all','Show all');
    const state={limit:batch,footer,next,all,label:heading.textContent.trim().toLowerCase()};
    batches.set(id,state);
    footer.append(next,all);
    groups.at(-1).after(footer);
    function extend(limit){
      const first=rows.find(r=>r.category===id&&r.tile.hidden);
      state.limit=limit;
      run(false);
      first?.card.focus({preventScroll:true});
    }
    next.onclick=()=>extend(state.limit+batch);
    all.onclick=()=>extend(Infinity);
  }
  function revealSeries(){
    const target=document.getElementById(location.hash.slice(1))?.closest('.sseries');
    if(!target)return;
    const state=batches.get(target.dataset.cat);
    if(state){state.limit=Infinity;run(false);}
    const wrap=target.closest('details.page-sec');
    if(wrap)wrap.open=true;
  }
  window.addEventListener('hashchange',revealSeries);
  let category='all';
  function restore(){
    const p=new URLSearchParams(location.search);
    input.value=p.get('q')||'';status.checked=p.get('ca')==='1';
    origin.value=p.get('origin')||'';if(!origin.value)origin.selectedIndex=0;
    category=buttons.find(b=>b.dataset.f===p.get('cat'))?.dataset.f||'all';
    filters.open=Boolean(status.checked||origin.value);
    run(false);
  }
  function run(update=true){
    const phrase=input.value.trim().replace(/(?:\.|\b)(?:dwg|cad)\b/gi,'').trim();
    const speed=phrase.match(/^(?:speed(?: limit)?\s*)?(15|20|25|30|35|40|45|50|55)\s*(?:mph)?$/i);
    const query=speed?'R2-1('+speed[1]+')':phrase;
    const typed=literal(query),block=published.get(typed);
    const exact=window.SSSSearch?.signRequest?.(query,query,index,'all')?.id||key(query);
    const terms=fold(phrase).split(' ').filter(w=>w&&w!=='and'),ca=status.checked,kind=origin.value;
    dwgOnly.checked=kind==='dwg';
    const strict=block?new Set([block]):primary.get(exact)||printed.get(typed)||index.get(exact);
    const qualified=/^[A-Z]{1,6}\d[-0-9A-Z]*(?:\(.*\)|-MOD|CA)$/i.test(typed)
      || /^R2-1[- ]?\d{2}(?:\s*MPH)?$/i.test(query) || /^(?:SPEED(?: LIMIT)?\s*\d+|\d+\s*MPH)$/i.test(query);
    const groups=new Set(),cats=new Set(),totals=new Map();
    const browsing=!phrase&&!ca&&!kind;
    let visible=0;
    for(const row of rows){
      const d=row.card.dataset;
      const match=(!ca||d.ca==='ca')&&(!kind||d[kind]==='1')&&(category==='all'||category===row.category)&&
        (strict?strict.has(row):!qualified&&terms.every(w=>row.words.includes(w)||row.ids.some(id=>id.startsWith(w))));
      const seen=totals.get(row.category)||0;
      if(match)totals.set(row.category,seen+1);
      const later=browsing&&match&&seen>=batches.get(row.category)?.limit;
      setHidden(row.tile,!match||later);
      setHidden(row.card,!match);
      if(!match)continue;
      if(later){visible++;continue;}
      if(strict||row.record||row.modified.length||row.choices.length>1){
        // R61(CA) names the series. Its reference is shared by the numbered
        // layouts and must leave each layout's drawing available.
        const series=exact===key('R61(CA)')&&/^R61-\d+\(CA\)$/.test(d.code);
        const specific=strict&&!series&&exact!==key(d.code);
        let c=row.choices.find(c=>literal(c.code)===typed);
        let record=row.modified.find(r=>literal(r.code)===typed);
        if(!c&&specific)c=row.choices.find(c=>c.keys[0]===exact)
          ||row.choices.find(c=>c.keys[1]===exact)||row.choices.find(c=>c.aliases.has(exact));
        if(!record&&!c)record=row.modified.find(r=>key(r.code)===exact);
        if(!record&&kind==='mod'&&!specific)record=row.modified.find(r=>terms.every(w=>fold(r.name+' '+r.code).includes(w)))||row.modified[0];
        if(record&&(!c||kind==='mod'))c=row.choices.find(c=>c.url===record.href||c.preview===record.image);
        if(c&&record&&record.href!==c.url&&record.image!==c.preview)record=undefined;
        if(!record&&!c&&specific){
          const ref=row.references.get(exact);
          if(ref)record={href:ref.getAttribute('href'),label:ref.textContent,name:'View plan reference'};
          else if(qualified){setHidden(row.tile,true);continue;}
        }
        if(!record&&!c&&kind==='mod')c=row.choices.find(c=>/MOD/i.test(c.code));
        if(!record&&!c)c=row.preferred||row.choices[0];
        if(!c&&kind==='dwg'){setHidden(row.tile,true);continue;}
        if(c&&specific&&!record&&c===row.choices[0]&&literal(c.code)!==literal(d.code)){
          record={href:c.url,label:c.code,image:c.preview,alt:c.code};
        }
        activate(row,c,record);
      }
      // Some plan sheets list guide or warning signs under other series.
      // Reveal the containing section even when its category differs.
      visible++;groups.add(row.group);cats.add(row.group.dataset.cat||row.category);
    }
    for(const section of sections)setHidden(section,!groups.has(section));
    for(const [cat,state] of batches){
      const total=totals.get(cat)||0,left=total-state.limit;
      state.footer.hidden=!browsing||left<=0;
      if(state.footer.hidden)continue;
      state.next.textContent='Show '+Math.min(left,batch)+' more';
      state.next.setAttribute('aria-label',state.next.textContent+' '+state.label);
      state.all.hidden=left<=batch;
      state.all.textContent='Show all '+total.toLocaleString();
    }
    for(const heading of headings){
      const hidden=!cats.has(heading.id);
      const wrap=heading.closest('details.page-sec');
      if(wrap)setHidden(heading,false);
      setHidden(wrap||heading,hidden);
      if(wrap&&!hidden&&(phrase||kind||ca||category!=='all'))wrap.open=true;
    }
    for(const b of buttons){const on=b.dataset.f===category;b.classList.toggle('on',on);b.setAttribute('aria-pressed',String(on));}
    count.textContent=visible.toLocaleString()+(visible===1?' sign':' signs');
    const active=Number(Boolean(kind))+Number(ca);
    clear.hidden=!input.value&&!active&&category==='all';
    setHidden(empty,visible!==0);
    filters.querySelector('summary').textContent=active?'Filters ('+active+')':'Filters';
    if(!update)return;
    const url=new URL(location.href);
    for(const [k,v] of Object.entries({q:input.value.trim(),cat:category==='all'?'':category,ca:ca?'1':'',origin:kind})){
      if(v)url.searchParams.set(k,v);else url.searchParams.delete(k);
    }
    url.hash='';
    history.replaceState(history.state,'',url);
    if(window.scrollY>160)window.scrollTo({top:0,behavior:'instant'});
  }
  for(const b of buttons)b.addEventListener('click',()=>{category=b.dataset.f;run();});
  input.addEventListener('input',()=>run());
  origin.addEventListener('change',()=>run());status.addEventListener('change',()=>run());
  clear.onclick=reset.onclick=()=>{input.value='';origin.value='';status.checked=false;category='all';filters.open=false;run();input.focus();};
  window.addEventListener('popstate',restore);
  dwgOnly.addEventListener('change',()=>{origin.value=dwgOnly.checked?'dwg':'';run();});
  if(new URLSearchParams(location.search).get('import')==='1')openImporter();
  restore();
  if(location.hash)revealSeries();
  document.addEventListener('DOMContentLoaded',()=>{run(false);if(location.hash)revealSeries();},{once:true});
})();
