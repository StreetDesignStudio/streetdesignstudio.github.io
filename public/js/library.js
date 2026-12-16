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
  css.rel='stylesheet';css.href='/js/library.css?v=8';document.head.append(css);
  const legend=path==='/signs/' && ['legend','cart','import'].some(k=>params.get(k)==='1');
  const catalog=/^\/(signs|signals|markings)\/cad\//.test(path);
  const active=legend?'Legend creator':catalog||path.startsWith('/cad/')?'CAD blocks':path.startsWith('/signs/')?'Signs':path==='/search/'?'Search':path==='/'?'':'Standards';
  const links=[['Standards','/guides/'],['Signs','/signs/'],['CAD blocks','/cad/'],['Legend creator','/signs/?legend=1'],['Search','/search/']];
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
  const categories=[['Sign blocks','/signs/cad/','Find a sign by code and choose a drawing size.'],['Pavement markings','/markings/cad/','Browse arrows, symbols and pavement lettering.'],['Signals and survey','/signals/cad/','Find signal equipment and survey symbols.']];
  const refs=[['California MUTCD','/ca-mutcd/'],['Federal MUTCD','/mutcd/'],['Caltrans plans','/caltrans/standard-plans-2026/'],['LADOT','/regions/ladot/'],['LA BOE','/regions/la-boe/']];
  const choices=rows=>rows.map(([label,url])=>`<a href="${url}">${label}</a>`).join('');
  function landing(cad){
    const cards=cad?categories:[['Standards','/guides/','Browse manuals, agency guidance and standard drawings.'],['Signs','/signs/','Look up a sign code, face, size or source.'],['CAD blocks','/cad/','Download sign, marking and signal blocks as DWGs.']];
    const main=$('main');
    root.classList.add('landing');
    document.title=(cad?'CAD blocks':'Design library')+' | Street Design Studio';
    const pane=document.createElement('div');pane.id='library-home';
    if(cad&&params.has('dynamic')){
      document.title='Dynamic blocks | Street Design Studio';
      pane.innerHTML=`<div class="eyebrow"><a href="/cad/">CAD blocks</a> &nbsp; / &nbsp; BlockLab</div>
        <h1>Dynamic blocks</h1>
        <p>${params.get('dynamic')==='markings'?'Choose a style and edit the markings. Set crossing width and length in AutoCAD.':'In AutoCAD, copy the block reference into your plan. Use the visibility grip or Properties to change variants.'}</p>
        <div id="families">Loading families…</div>`;
      main.prepend(pane);
      const script=document.createElement('script');script.src='/js/families.js?v=7';
      script.onerror=()=>{$('#families').textContent='Could not load the family list. Refresh to retry.'};
      document.head.append(script);return;
    }
    const feature=`<div class="dynamic-feature"><div class="eyebrow">BlockLab &nbsp; / &nbsp; 42 families</div>
      <h2>Dynamic blocks</h2><p>Place one block, then switch sign codes or marking styles in AutoCAD. For example, the R3 family includes 74 variants.</p>
      <div><a href="/blocklab/#catalog">Open the block editor</a><a href="/cad/?dynamic=signs">15 sign series</a><a href="/cad/?dynamic=markings">Edit markings &amp; curbs</a><a href="/cad/?dynamic=signals">Signals &amp; survey</a><a href="/cad/?dynamic=project">Project symbols</a></div></div>`;
    pane.innerHTML=`<div class="eyebrow">Southern California &nbsp; / &nbsp; ${cad?'CAD repository':'Internal library'}</div>
      <h1>${cad?'CAD blocks':'Street design library'}</h1>
      ${cad?'<p>Browse dynamic families or download individual drawings from the current catalog.</p>':'<form action="/search/" role="search"><input type="search" name="q" required aria-label="Search library" placeholder="Search by code, drawing number or topic"><button>Search</button></form>'}
      ${cad?feature+'<h2>Individual DWGs</h2>':''}
      <div class="collections">${cards.map(([name,url,desc])=>`<a href="${url}"><strong>${name} <span>↗</span></strong>${desc}</a>`).join('')}</div>
      ${cad?'':'<div class="featured-pair">'+feature}
      <section><div><div class="eyebrow">Sign legend creator</div><h2>Build a sign legend</h2>
      <p>Select signs and sizes, set the table layout, then export a DWG or PDF.</p>
      <a href="/signs/?legend=1">Create a legend</a><a href="/signs/?import=1">Import PDF or screenshot</a></div>
      <div class="faces" aria-hidden="true">${['R1-1','W11-2','R3-17'].map(code=>`<figure><img src="/signs/${code}.svg" alt=""><figcaption>${code}</figcaption></figure>`).join('')}</div></section>
      ${cad?'':'</div>'}
      <nav aria-label="Reference shortcuts">${choices(cad?[['Review block cart','/markings/cad/?cart=1'],['Browse sign faces','/signs/']]:refs)}</nav>`;
    main.prepend(pane);
    const whole=cad&&document.getElementById('whole-libraries');
    if(whole){   // every whole library and the tool palettes, one click from the CAD landing
      const box=document.createElement('div');box.className='whole-libraries';
      box.innerHTML='<div class="eyebrow">One file each</div><h2>Whole libraries</h2><p>Every sign, marking, signal and survey block as one drawing, and AutoCAD tool palettes for all of them.</p>';
      box.append(...whole.cloneNode(true).childNodes);
      pane.querySelector('.collections').after(box);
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
    header.innerHTML=`<div id="library-bar"><a href="/" aria-label="Street Design Studio home">${logo}</a><nav aria-label="Library">${links.map(([label,url])=>`<a href="${url}" ${active===label?'aria-current="page"':''}>${label}</a>`).join('')}</nav></div>`;
    if(path==='/'||path==='/cad/')landing(path==='/cad/');
    if(catalog){
      const store=$('.cad-store');
      if(store)store.innerHTML=`<nav aria-label="Block collections" class="collections-nav">${choices([[path.startsWith('/markings/')?'Edit dynamic markings':'Dynamic blocks','/cad/?dynamic='+path.split('/')[1]],...categories])}</nav>`;
    }
    if(path==='/regions/')document.querySelectorAll('.county-group details').forEach(group=>{if(!group.querySelector('a:not([href^="/map/"])'))group.hidden=true});
    if(path==='/guides/'){
      const intro=$('.sds-hub-intro');if(intro)intro.innerHTML='<nav class="collections-nav">'+choices([['By agency','/regions/'],['By topic','/topics/'],['Drawings and details','/details/'],['Pavement markings','/markings/']])+'</nav>';
    }
    if(path==='/signs/'){
      const link=document.createElement('a');link.href='/cad/?dynamic=signs';link.textContent='Dynamic sign series';
      $('.sign-chart-actions')?.append(link);
    }
    if(path==='/signs/'||path==='/guides/'){
      const title=path==='/guides/'?'Standards':legend?'Sign legend creator':'Sign library';
      $('main h1').textContent=title;document.title=title+' | Street Design Studio';
      const sub=$('.section-heading p');
      if(sub)sub.textContent=path==='/guides/'?'Choose a manual below or browse by agency, topic or drawing.':legend?'Check the size below each sign. Open Review legend to set the table layout and export a DWG or PDF.':'Search by code or name. Open a sign for details, or check a size to add it to a legend.';
    }
    document.querySelectorAll('.sign-chart-actions a[href*=import]').forEach(a=>a.textContent='Import PDF or screenshot');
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
