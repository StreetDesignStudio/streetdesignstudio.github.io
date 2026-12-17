// Presentation shell. Keep the full development UI on local builds.
(() => {
  if (['localhost','127.0.0.1','[::1]'].includes(location.hostname)) return;
  const root=document.documentElement, path=location.pathname.replace(/index\.html$/, '');
  const params=new URLSearchParams(location.search);
  const session='sds-library-1';
  const digest='f5e981d0bf248caf5a352f9eb318fa34b02ddb5d8f73eb32861f8e99a4c0eb48';
  const $=s=>document.querySelector(s);
  const locked=()=>{try{return sessionStorage.getItem(session)!==digest}catch{return true}};
  root.classList.add('library');
  root.classList.toggle('locked',locked());
  const css=document.createElement('link');
  css.rel='stylesheet';css.href='/js/library.css?v=11';document.head.append(css);
  const catalog=/^\/(signs|signals|markings)\/cad\//.test(path);
  const palettePath='/cad/tool-palettes/';
  const palette=path===palettePath;
  const active=palette?'Tool Palettes':catalog||path.startsWith('/cad/')?'CAD blocks':
    path.startsWith('/signs/')?'Signs':path==='/search/'?'Search':path==='/'?'':'Standards';
  const links=[['Standards','/guides/'],['Signs','/signs/'],['CAD blocks','/cad/'],
    ['Tool Palettes',palettePath],['Legend creator','/signs/?legend=1'],['Search','/search/']];
  const glyphs={
    book:'M3 5q4-2 9 0 5-2 9 0v15q-4-2-9 0-5-2-9 0zM12 5v15',
    signs:'M12 2v20M4 4h14l3 3-3 3H4zM20 13H6l-3 3 3 3h14z',
    blocks:'M12 2 2 7v10l10 5 10-5V7zM2 7l10 5 10-5M12 12v10M7 4.5l10 5',
    palette:'M3 3h15v18H3zM7 3v18M18 6h3v5h-3m0 2h3v5h-3M10 8h5m-5 4h5m-5 4h5',
    legend:'M3 3h18v18H3zM3 8h18M3 14h18M9 8v13',
    search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6',
    dynamic:'M12 3 2 8l10 5 10-5zM2 12l10 5 10-5M2 16l10 5 10-5',
    import:'M12 2v13m-5-5 5 5 5-5M4 14v7h16v-7',
    next:'M9 5l7 7-7 7'
  };
  const icon=key=>`<svg class="lib-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${glyphs[key]}"/></svg>`;
  const symbols=['book','signs','blocks','palette','legend','search'];
  function headerLinks(){
    return links.map(([name,url],i)=>{
      const label=name==='Legend creator'?'Legend<span class="lib-long"> creator</span>':
        name==='CAD blocks'?'CAD<span class="lib-long"> blocks</span>':name;
      return `<a href="${url}" aria-label="${name}"${active===name?' aria-current="page"':''}>${icon(symbols[i])}<span>${label}</span></a>`;
    }).join('');
  }
  function loadPalette(){
    const style=document.createElement('link');
    style.rel='stylesheet'; style.href='/js/sds-palettes.css?v=c9f76322933c';
    const script=document.createElement('script');
    script.src='/js/sds-palettes.js?v=36e7ea3d3c27';
    document.head.append(style,script);
  }
  const logo='<img src="/brand/wordmark.svg" alt="Street Design Studio" width="186" height="41">';
  function unlock(){
    if(!locked())return;
    const gate=document.createElement('dialog');
    gate.id='access';
    gate.innerHTML=`<form>${logo}<h1>Internal library</h1><label for="access-code">Access code</label>
      <input id="access-code" type="password" autocomplete="off" required autofocus>
      <p role="alert"></p><button>Open library</button></form>`;
    document.body.append(gate);
    gate.oncancel=e=>e.preventDefault();
    gate.showModal();
    gate.querySelector('form').onsubmit=async e=>{
      e.preventDefault();
      const input=$('#access-code'), error=$('#access p');
      try{
        const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(input.value.trim()));
        const value=Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,'0')).join('');
        if(value!==digest){error.textContent='Incorrect code. Try again.'; input.select();return}
        sessionStorage.setItem(session,value);
        root.classList.remove('locked');gate.close();gate.remove();
      }catch{error.textContent='Allow session storage and use HTTPS to open the library.'}
    };
  }
  const signBlocks=['Sign blocks','/signs/cad/','Find an individual DWG by sign code, name or size.','blocks'];
  const palettes=['Tool Palettes',palettePath,'Preview AutoCAD tools, download the full set or build a custom palette.','palette'];
  const dynamic=['Dynamic blocks','/cad/?dynamic=signs','Preview visibility states and download a block family.','dynamic'];
  const categories=[signBlocks,
    ['Pavement markings','/markings/cad/','Arrows, legends, bike symbols and crosswalks.','markings'],
    ['Signals and survey','/signals/cad/','Signal equipment, lighting and survey symbols.','signals']];
  const homeCards=[
    ['Standards','/guides/','Check federal, California and local guidance and drawings.','book'],
    ['Sign library','/signs/','Look up a sign face, dimensions and governing sections.','signs'],
    ['CAD blocks','/cad/','Download individual DWGs or complete drawing libraries.','blocks'],
    ['Legend creator','/signs/?legend=1','Select signs and export a plan legend to DWG or PDF.','legend'],
    palettes,dynamic];
  const cadCards=[...categories,palettes,dynamic,
    ['Custom palette','/signs/cad/?palette=1','Select only the blocks you need for your AutoCAD palette.','custom']];
  const refs=[['California MUTCD','/ca-mutcd/'],['Federal MUTCD','/mutcd/'],['Caltrans plans','/caltrans/standard-plans-2026/'],['LADOT','/regions/ladot/'],['LA BOE','/regions/la-boe/']];
  const choices=rows=>rows.map(([label,url])=>`<a href="${url}">${label}</a>`).join('');
  function sample(kind){
    const face=code=>`<img src="/signs/${code}.svg" alt="">`;
    const art={
      signs:face('R1-1')+face('W11-2')+face('R3-17'),
      legend:['R1-1','W11-2','R3-17'].map(c=>`<i>${face(c)}<b>${c}</b></i>`).join(''),
      dynamic:face('R3-1')+face('R3-4')+face('R3-17'),
      palette:`<i>${face('R1-1')}<b>R1-1</b>${face('W11-2')}<b>W11-2</b></i>`,
      custom:icon('palette')+icon('next')+face('R1-1'),
      book:['CA','FHWA','LA'].map(t=>`<i>${t}</i>`).join(''),
      markings:'<img src="/block-previews/markings/cad/CT-A24C-BIKE-SYMBOL.svg" alt="">',
      signals:'<img src="/block-previews/signals/cad/SG-VEHICLE-HEAD-RYG-DYN.svg" alt="">',
      blocks:icon('blocks')+'<b>DWG</b>'
    };
    return `<span class="lib-art art-${kind}" aria-hidden="true">${art[kind]}</span>`;
  }
  const cards=rows=>`<div class="lib-grid">${rows.map(([name,url,desc,kind])=>
    `<a href="${url}">${sample(kind)}<strong>${name} ${icon('next')}</strong><span>${desc}</span></a>`).join('')}</div>`;
  function taskNav(rows,name){
    return `<nav class="lib-tasks not-content" aria-label="${name}">${rows.map(([label,url,,kind])=>
      `<a href="${url}"${url===path?' aria-current="page"':''}>${icon(glyphs[kind]?kind:'blocks')}${label}</a>`).join('')}</nav>`;
  }
  function landing(cad){
    const main=$('main');
    root.classList.add('landing');
    document.title=(cad?'CAD blocks':'Design library')+' | Street Design Studio';
    const pane=document.createElement('div');pane.id='library-home';
    if(cad&&params.has('dynamic')){
      document.title='Dynamic blocks | Street Design Studio';
      pane.innerHTML=`<div class="eyebrow"><a href="/cad/">CAD blocks</a> &nbsp; / &nbsp; BlockLab</div>
        <h1>Dynamic blocks</h1>
        <p>${params.get('dynamic')==='markings'?'Choose a style and edit the markings. Set crossing width and length in AutoCAD.':'In AutoCAD, copy the block reference into your plan. Use the visibility grip or Properties to change variants.'}</p>
        ${taskNav([signBlocks,palettes,["Block editor","/blocklab/#catalog","","dynamic"]],"CAD tools")}
        <div id="families">Loading families…</div>`;
      main.prepend(pane);
      const script=document.createElement('script');script.src='/js/families.js?v=7';
      script.onerror=()=>{$('#families').textContent='Could not load the family list. Refresh to retry.'};
      document.head.append(script);return;
    }
    pane.innerHTML=`<div class="eyebrow">Southern California &nbsp; / &nbsp; ${cad?'<a href="/">Design library</a>':'Street Design Studio'}</div>
      <h1>${cad?'CAD blocks':'Street design library'}</h1>
      <p class="lib-purpose">${cad?'Find a DWG, compare dynamic blocks or set up AutoCAD Tool Palettes.':'Check a design standard, find a traffic sign or prepare CAD files for a plan set.'}</p>
      <form action="${cad?'/signs/cad/':'/search/'}" role="search">
        <input type="search" name="q" required aria-label="${cad?'Find a sign block':'Search library'}" placeholder="${cad?'Find a sign block by code, name or size':'Search by code, drawing number or topic'}">
        <button>${icon('search')}Search</button></form>
      ${cards(cad?cadCards:homeCards)}
      <nav aria-label="Production shortcuts">
      ${choices(cad?[['Block editor','/blocklab/#catalog'],['Review block cart','/markings/cad/?cart=1'],['Browse sign faces','/signs/']]:
        [['Import PDF or screenshot','/signs/?import=1'],['Block editor','/blocklab/#catalog'],['Edit markings and curbs','/cad/?dynamic=markings']])}</nav>
      ${cad?'':'<nav aria-label="Reference shortcuts">'+choices(refs)+'</nav>'}`;
    main.prepend(pane);
    const whole=cad&&document.getElementById('whole-libraries');
    if(whole){
      const box=document.createElement('div');box.className='whole-libraries';
      box.innerHTML='<h2 id="whole">Whole libraries</h2>';
      box.append(...whole.cloneNode(true).childNodes);
      box.querySelector('a[href="/cad/tool-palettes/"]')?.closest('p')?.remove();
      pane.append(box);
      if(location.hash==='#whole')box.scrollIntoView();
    }
  }
  function catalogLinks(){
    const store=$('.cad-store');
    const kind=path.split('/')[1];
    const custom=path==='/signs/cad/'&&params.get('palette')==='1';
    if(custom){
      root.classList.add('lib-custom');
      document.title='Custom tool palette | Street Design Studio';
      $('main h1').textContent='Custom tool palette';
      if(store)store.remove();
      const browse=$('.sign-library-actions a[href="/signs/"]');
      if(browse)browse.textContent='Sign library';
      const search=$('.cad-find input[type=search]');
      if(search)search.placeholder='Code, description or size';
      return;
    }
    const rows=[...categories,['Dynamic blocks','/cad/?dynamic='+kind,'','dynamic'],palettes];
    if(store)store.innerHTML=taskNav(rows,'Block collections');
    if(kind!=='signs')return;
    const actions=$('.sign-library-actions');
    const bulk=$('.cad-bulk');
    if(!actions||!bulk)return;
    // Keep the active sign legend shell, including its original selection listeners.
    actions.querySelector('a[href="/signs/"]')?.remove();
    actions.insertAdjacentHTML('afterbegin','<a href="/signs/">Sign library</a>');
    actions.insertAdjacentHTML('beforeend','<a href="/signs/cad/?palette=1">Build a custom palette</a>');
    const downloads=document.createElement('details');
    downloads.className='lib-downloads';
    downloads.innerHTML='<summary>All drawings</summary>';
    downloads.append(bulk); actions.append(downloads);
    document.addEventListener('click',e=>{if(!downloads.contains(e.target))downloads.open=false});
    downloads.addEventListener('keydown',e=>{if(e.key==='Escape'){downloads.open=false;downloads.querySelector('summary').focus()}});
  }
  function signDetailLinks(){
    const heading=$('main .section-heading');
    if(!heading||!$('main .sdetail'))return;
    const rows=[];
    const files=$('main .cad-local:has([data-cart-select])');
    if(files){
      if(!files.id)files.id='sign-drawings';
      rows.push(['Sign DWGs','#'+files.id,'','blocks']);
    }
    if($('#required-sizes-in-california'))rows.push(['California sizes','#required-sizes-in-california','','book']);
    if($('#sign-layout'))rows.push(['Sign layout','#sign-layout','','signs']);
    rows.push(['Dynamic signs',dynamic[1],'','dynamic'],palettes);
    heading.insertAdjacentHTML('beforeend',taskNav(rows,'Sign tools'));
    // Some issued sheets have table columns appended to the color key by OCR.
    // Retain the complete transcription and direct users to the dimensioned layout.
    for(const label of document.querySelectorAll('.sdetail-info dt')){
      const value=label.nextElementSibling;
      if(label.textContent.trim()!=='Colors'||!value||value.children.length)continue;
      const text=value.textContent;
      const cut=text.search(/\s+(?:[A-Z]\s+){5,}\d/);
      if(cut<1)continue;
      const raw=document.createElement('details');
      raw.className='lib-transcript';
      raw.innerHTML='<summary>Source sheet transcription</summary>';
      raw.append(text);
      value.replaceChildren(text.slice(0,cut),raw);
    }
  }
  const excluded=/^\/(map|tools|poc|guide|cad\/(base-map|linelab|ctb|autolisp|burbank)|markings\/line-types)(\/|$)/i;
  window.sdsLibraryExcludes=url=>excluded.test(new URL(url,location.href).pathname);
  function clean(a){
    if(a.origin!==location.origin)return;
    if(a.closest('.collections-nav')&&path===a.pathname)a.setAttribute('aria-current','page');
    if(excluded.test(a.pathname)||a.pathname==='/cad/'&&['#setup','#make'].includes(a.hash)){
      (a.closest('li:has(>a:only-child),.search-result,article.result')||a).classList.add('withheld');
    }else if(a.textContent.trim()==='CAD Store')a.textContent='CAD blocks';
  }
  function render(){
    const header=$('header.header');
    if(!header)return;
    header.innerHTML=`<div id="library-bar"><a href="/" aria-label="Street Design Studio home">${logo}</a><nav aria-label="Library">${headerLinks()}</nav></div>`;
    if(path==='/'||path==='/cad/')landing(path==='/cad/');
    if(catalog)catalogLinks();
    else if(path.startsWith('/signs/'))signDetailLinks();
    if(palette){
      root.classList.add('lib-palette');
      const heading=$('main .section-heading');
      if(heading)heading.insertAdjacentHTML('afterbegin','<nav class="article-trail" aria-label="Breadcrumb"><a href="/cad/">CAD blocks</a></nav>');
      for(const b of document.querySelectorAll('main .reference-actions button')){
        if(b.textContent.trim()==='Page PDF')b.remove();
      }
      loadPalette();
    }
    if(path==='/regions/')document.querySelectorAll('.county-group details').forEach(group=>{if(!group.querySelector('a:not([href^="/map/"])'))group.hidden=true});
    if(path==='/guides/'){
      const intro=$('.sds-hub-intro');if(intro)intro.innerHTML='<nav class="collections-nav">'+choices([['By agency','/regions/'],['By topic','/topics/'],['Drawings and details','/details/'],['Pavement markings','/markings/']])+'</nav>';
    }
    if(path==='/signs/'){
      const actions=$('.sign-utilities')||$('.sign-chart-actions');
      if(actions)actions.insertAdjacentHTML('afterbegin',taskNav([signBlocks,['Dynamic signs',dynamic[1],'','dynamic'],palettes],'Sign tools'));
    }
    if(path==='/signs/'||path==='/guides/'){
      const title=path==='/guides/'?'Standards':'Sign library';
      $('main h1').textContent=title;document.title=title+' | Street Design Studio';
      const sub=$('.section-heading p');
      if(sub)sub.textContent=path==='/guides/'?'Choose a manual below or browse by agency, topic or drawing.':'Select a sign for details. Use Add to build your legend.';
    }
    document.querySelectorAll('.sign-chart-actions a[href*=import]').forEach(a=>a.textContent='Import plan');
    function enhance(cssURL,scriptURL){
      document.head.append(Object.assign(document.createElement('link'),{rel:'stylesheet',href:cssURL}));
      document.head.append(Object.assign(document.createElement('script'),{src:scriptURL}));
    }
    if(path.startsWith('/signs/')&&params.get('palette')!=='1'){
      const bar=path==='/signs/cad/'?$('.sign-library-actions'):$('.sign-utilities .lib-tasks,.sign-chart-actions .lib-tasks,.section-heading .lib-tasks');
      if(bar){
        bar.insertAdjacentHTML('beforeend','<a href="/signs/?compare=1" data-sign-compare>'+icon('signs')+'Compare signs</a>');
        enhance('/js/sign-variants.css?v=0e41abf9cec4','/js/sign-variants.js?v=8bad0472762b');
      }
    }
    if(!/^\/(?:signs|cad|map)(\/|$)/.test(path)&&$('main figure.mfig,main figure.dfig,main .publication-window')){
      enhance('/js/sds-reading.css?v=6e98767f3281','/js/sds-reading.js?v=4fad87319bc7');
    }
    const open=$('[data-cart-open]');
    if(open&&open.firstChild.nodeType===3)open.firstChild.nodeValue='Review legend ';
    const dialog=$('.sign-cart-dialog h2');if(dialog)dialog.textContent='Sign legend';
    document.querySelectorAll('a[href]').forEach(clean);
    new MutationObserver(records=>{
      for(const record of records)for(const node of record.addedNodes){
        if(node.nodeType!==1)continue;
        if(node.matches('a[href]'))clean(node);
        node.querySelectorAll('a[href]').forEach(clean);
      }
    }).observe(document.body,{childList:true,subtree:true});
  }
  document.addEventListener('DOMContentLoaded',()=>{unlock();render()});
})();
