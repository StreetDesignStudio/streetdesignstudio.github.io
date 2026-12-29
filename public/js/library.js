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
  css.rel='stylesheet';css.href='/js/library.css?v=9863c2a7f0a2';document.head.append(css);
  const catalog=/^\/(signs|signals|markings)\/cad\//.test(path);
  const palettePath='/cad/tool-palettes/';
  const palette=path===palettePath;
  // Three libraries lead. Everything that acts on them is a tool.
  const on=key=>params.get(key)==='1';
  const tools=[
    ['Legend creator','/signs/?legend=1','Pick signs and export a legend table.','legend'],
    ['Design a sign','/signs/?editor=1','Edit a standard sign and export it.','editor'],
    ['Tool Palettes',palettePath,'AutoCAD palettes for signs and markings.','palette'],
    ['AutoLISP','/cad/autolisp/','129 drafting commands for AutoCAD.','lisp'],
    ['Dynamic blocks','/cad/?dynamic=signs','Blocks that switch between variants.','dynamic'],
    ['Block editor','/blocklab/#catalog','Adjust a block, then download it.','workspace'],
    ['Import a plan','/signs/?import=1','Read the signs on a PDF or screenshot.','import']];
  const activeTool=path==='/signs/'&&on('legend')?'Legend creator':path==='/signs/'&&on('editor')?'Design a sign':
    path==='/signs/'&&on('import')?'Import a plan':palette||catalog&&on('palette')?'Tool Palettes':
    path.startsWith('/cad/autolisp/')?'AutoLISP':path==='/cad/'&&params.has('dynamic')?'Dynamic blocks':'';
  const active=(activeTool||path==='/engineering/')?'Tools':catalog||path.startsWith('/cad/')?'CAD blocks':
    path.startsWith('/signs/')?'Signs':path==='/search/'?'Search':path==='/'?'':'Standards';
  const links=[['Standards','/guides/','book'],['Signs','/signs/','signs'],['CAD blocks','/cad/','blocks']];
  const glyphs={
    lisp:'M2 4H22V20H2ZM2 9H22M6 12L9 15L6 18M12 18H17',
    editor:'M15 5H3V21H19V13M9 12L18 3L21 6L12 15L8 16Z',
    west:'M2 18H22M5 18V5M19 18V5M2 13Q5 12 5 5Q12 20 19 5Q19 12 22 13M12 13V18',
    book:'M3 5q4-2 9 0 5-2 9 0v15q-4-2-9 0-5-2-9 0zM12 5v15',
    signs:'M12 2v20M4 4h14l3 3-3 3H4zM20 13H6l-3 3 3 3h14z',
    blocks:'M12 2 2 7v10l10 5 10-5V7zM2 7l10 5 10-5M12 12v10M7 4.5l10 5',
    palette:'M3 3h15v18H3zM7 3v18M18 6h3v5h-3m0 2h3v5h-3M10 8h5m-5 4h5m-5 4h5',
    legend:'M3 3h18v18H3zM3 8h18M3 14h18M9 8v13',
    search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6',
    dynamic:'M12 3 2 8l10 5 10-5zM2 12l10 5 10-5M2 16l10 5 10-5',
    import:'M12 2v13m-5-5 5 5 5-5M4 14v7h16v-7',
    // Drafting tools, not engineering symbols. Each glyph fits a 24-unit tile.
    markings:'M3 3v18M21 3v18M7 6v8m5-8v8m5-8v8M6 18h12',
    signals:'M7 21V4h14M4 21h6M17 4v3M13 7h8v13h-8zM17 10h.01M17 13.5h.01M17 17h.01',
    workspace:'M4 8v12h12M8 4h12v12M2 2h5v5H2zM17 17h5v5h-5zM8 12h8m-4-4v8',
    cart:'M3 4h3l2 12h12l2-9H7M12 7v6m5-6v6M9 20a1 1 0 1 0 2 0 1 1 0 1 0-2 0m9 0a1 1 0 1 0 2 0 1 1 0 1 0-2 0',
    agency:'M3 9l9-6 9 6H3zm3 3v6m4-6v6m4-6v6m4-6v6M3 21h18',
    topics:'M3 4h7v6H3zM14 4h7v6h-7zM3 14h7v6H3zM14 14h7v6h-7z',
    detail:'M3 3h18v18H3zM6 6v12h12M10 14a4 4 0 0 1 4-4h4M14 16h4',
    manual:'M5 4h15v17H5zM3 8h4m-4 5h4m-4 5h4M11 9h5m-5 4h3',
    drawing:'M3 5h18v14H3zM3 15h18M14 15v4M7 12l4-4 4 4',
    compare:'M3 4h6v16H3zM15 4h6v16h-6zM12 2v20',
    next:'M9 5l7 7-7 7',
    down:'M6 9l6 6 6-6',
    tools:'M4 6h9m4 0h3M4 12h3m4 0h9M4 18h11m4 0h1M13 4v4M7 10v4M15 16v4'
  };
  const icon=key=>`<svg class="lib-icon" aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${glyphs[key]}"/></svg>`;
  function headerLinks(){
    const primary=links.map(([name,url,glyph])=>
      `<a href="${url}"${active===name?' aria-current="page"':''}>${icon(glyph)}<span>${name==='CAD blocks'?'CAD<span class="lib-long"> blocks</span>':name}</span></a>`).join('');
    const menu=tools.map(([name,url,note,glyph])=>
      `<a href="${url}"${activeTool===name?' aria-current="true"':''}>${icon(glyph)}<span><strong>${name}</strong><small>${note}</small></span></a>`).join('');
    return primary+`<div class="lib-tools"><a href="/#tools" class="lib-tools-toggle" aria-haspopup="true" aria-expanded="false"${active==='Tools'?' aria-current="page"':''}>${icon('tools')}<span>${activeTool||'Tools'}</span>${icon('down')}</a><div class="lib-menu" aria-label="Tools">${menu}</div></div>`;
  }
  const finder=()=>path==='/'||path==='/search/'?'':
    `<form class="lib-find" action="/search/" role="search"><label>${icon('search')}<input type="search" name="q" required placeholder="Search" aria-label="Search the library"></label></form>`;
  function loadPalette(){
    const style=document.createElement('link');
    style.rel='stylesheet'; style.href='/js/sds-palettes.css?v=c9f76322933c';
    const script=document.createElement('script');
    script.src='/js/sds-palettes.js?v=37744d961193';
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
  const signBlocks=['Sign blocks','/signs/cad/','A DWG for every sign, by code, name or size.','blocks'];
  const palettes=tools[2], lisp=tools[3], dynamic=tools[4];
  const categories=[signBlocks,
    ['Pavement markings','/markings/cad/','Arrows, legends, bike symbols and crosswalks.','markings'],
    ['Signals and survey','/signals/cad/','Signal equipment, lighting and survey symbols.','signals']];
  // The three libraries, each with the places people go next.
  const libraries=[
    ['Standards','/guides/','Manuals, standard plans and details from state DOTs and cities.','book',
      [['By agency','/regions/'],['By topic','/topics/'],['Drawings and details','/details/'],['Pavement markings','/markings/']]],
    ['Signs','/signs/','Every sign face with its sizes, layout and governing sections.','signs',
      [['Sign blocks','/signs/cad/'],['Legend creator','/signs/?legend=1'],['Design a sign','/signs/?editor=1'],['Agency signs','/guides/?west=1&place=signs']]],
    ['CAD blocks','/cad/','DWG blocks for signs, markings and signals, one at a time or as a library.','blocks',
      [['Sign blocks','/signs/cad/'],['Pavement markings','/markings/cad/'],['Signals and survey','/signals/cad/'],['Agency DWG files','/guides/?west=1&files=dwg']]]];
  // Equal entry points for the three states; each lists four of its agencies.
  const states=[
    ['California','/states/california/',[['Caltrans','/states/california/caltrans/'],['LADOT','/regions/ladot/'],['SFMTA','/states/california/sfmta/'],['San Diego','/states/california/city-of-san-diego/']]],
    ['Washington','/states/washington/',[['WSDOT','/states/washington/wsdot/'],['Seattle','/states/washington/city-of-seattle/'],['Bellevue','/states/washington/city-of-bellevue/'],['King County','/states/washington/king-county/']]],
    ['Oregon','/states/oregon/',[['ODOT','/states/oregon/odot/'],['Washington County','/states/oregon/washington-county/'],['Portland','/states/oregon/pbot/'],['Eugene','/states/oregon/city-of-eugene/'],['Bend','/states/oregon/city-of-bend/']]]];
  const stateBand=()=>`<section class="lib-states" aria-labelledby="lib-states-title"><h2 id="lib-states-title">West Coast collections</h2><div>${
    states.map(([name,url,agencies])=>`<div class="lib-state"><a class="lib-state-name" href="${url}">${icon('agency')}<strong>${name}</strong>${icon('next')}</a>`+
      `<nav aria-label="${name} agencies">${agencies.map(([a,u])=>`<a href="${u}">${a}</a>`).join('')}</nav></div>`).join('')
  }</div></section>`;
  const libraryBand=()=>`<div class="lib-main">${libraries.map(([name,url,desc,kind,next])=>
    `<section class="lib-lead"><a class="lib-lead-link" href="${url}">${sample(kind)}<strong>${name} ${icon('next')}</strong><span>${desc}</span></a>`+
    `<nav aria-label="${name} shortcuts">${next.map(([label,u])=>`<a href="${u}">${label}</a>`).join('')}</nav></section>`).join('')}</div>`;
  const toolBand=rows=>`<section class="lib-toolband" id="tools" aria-labelledby="lib-tools-title"><h2 id="lib-tools-title">Tools</h2><div>${
    rows.map(([name,url,note,glyph])=>`<a href="${url}">${icon(glyph)}<span><strong>${name}</strong><small>${note}</small></span></a>`).join('')}</div></section>`;
  const refs=[['Federal MUTCD','/mutcd/'],['California MUTCD','/ca-mutcd/'],['Caltrans plans','/caltrans/standard-plans-2026/'],['WSDOT plans','/states/washington/wsdot/'],['ODOT plans','/states/oregon/odot/']];
  const shortcutIcons={
    '/signs/?import=1':'import','/blocklab/#catalog':'workspace','/cad/?dynamic=markings':'markings',
    '/markings/cad/?cart=1':'cart','/signs/':'signs','/ca-mutcd/':'manual','/mutcd/':'manual',
    '/caltrans/standard-plans-2026/':'drawing','/regions/ladot/':'agency','/regions/la-boe/':'agency',
    '/states/washington/wsdot/':'drawing','/states/oregon/odot/':'drawing',
    '/guides/?west=1':'west','/regions/':'agency','/topics/':'topics','/details/':'detail','/markings/':'markings'
  };
  const choices=rows=>rows.map(([label,url])=>
    `<a href="${url}">${icon(shortcutIcons[url]||'book')}<span>${label}</span></a>`).join('');
  // Small illustrations use the same 96 x 60 drawing grid. Keep sign faces separate.
  // Decorative streetscape for the three collection headers.
  function streetscape(){
    const windowBands=[0,1,2,3].map(i=>'<path d="M67 '+(84+i*9)+'h30m117 1h27"/>').join('');
    return '<svg viewBox="0 0 360 154" class="sds-street" aria-hidden="true" fill="none" stroke="#00242e" stroke-linejoin="round" stroke-linecap="round" stroke-width="2">'+
      '<circle cx="264" cy="64" r="52" fill="#d9f1d6" stroke="none"/>'+
      '<g stroke="#1b795a"><path d="M19 73Q35 72 40 52Q76 107 116 34Q144 77 197 77M13 79H185M40 49V98M116 30V95M45 49V98M121 30V95M27 72V79M60 70V79M83 68V79M102 54V79M138 55V79M158 68V79"/>'+
      '<path d="M148 95V48H168V28H171V18H174V28H179V93M182 93V53L192 45V90M277 96V46L293 40V96M305 91L315 38H320L329 92M318 39V14M299 35Q315 26 337 35L327 42H309Z"/><path d="M304 32H331M312 31L316 26H321L325 31"/></g>'+
      '<path fill="#fff" d="M21 129V94H59V72H105V98H128V82H188V113H204V73H248V96H287V129Z"/><path d="M23 103H53V127M66 117H96V129M115 109H124V118H115Z M213 121H240M257 104H277V119H257Z"/>'+
      '<path d="M139 125V96H176V126M152 97V124M165 97V124"/><path fill="#6bd688" d="M130 85H186L191 97H125Z"/>'+
      '<g stroke-width="3" stroke="#00574a">'+windowBands+'</g>'+
      '<path fill="#1b795a" d="M51 113C18 115 24 88 34 87C31 68 53 63 60 78C78 78 78 100 69 104Q63 115 51 113ZM286 105C263 90 277 52 289 53Q300 52 304 72Q315 99 294 105Z"/>'+
      '<path stroke="#00242e" d="M50 129V91M50 108L40 98M50 103L60 94M290 129V78M290 96L282 86M290 91L297 80M15 129H345M29 137H203M214 137H306M93 145H258"/>'+
      '<path d="M264 129V64Q264 54 254 54H233M232 54H242V59H232Z" fill="#fff"/>'+
      '<g fill="#fff"><circle cx="90" cy="121" r="9"/><circle cx="119" cy="121" r="9"/></g><path d="M90 121L99 107L104 121ZM104 121L114 107H99L96 103H94M119 121L112 102H119M94 103H100"/>'+
      '<g transform="translate(180 92)"><path fill="#00574a" d="M0 33V7Q0 1 6 1H64L74 13V33Z"/><path fill="#fff" d="M6 7H19V19H6ZM24 7H37V19H24ZM42 7H55V19H42ZM60 7H65L71 15V19H60Z"/><path stroke="#6bd688" d="M5 25H70"/><g fill="#fff"><circle cx="14" cy="32" r="6"/><circle cx="60" cy="32" r="6"/></g></g></svg>';
  }

  function drawing(kind){
    const art={
      book:'<path fill="#fff" d="M8 11Q29 6 47 16Q65 6 87 11V48Q66 44 47 53Q27 44 8 48Z"/><path d="M47 16V53M15 19Q28 16 40 22M15 26Q28 23 40 29M15 33Q28 30 40 36M56 38L79 33M56 43L79 38"/><path fill="#6bd688" d="M57 21L78 16V27L57 32Z"/><path fill="#00574a" d="M65 5H74V19L69 17L65 21Z"/>',
      west:'<path d="M3 44H93M3 36Q23 35 26 11Q47 51 69 11Q72 35 93 36M20 42V10H29V42M65 42V10H74V42M20 17H29M65 17H74M20 24H29M65 24H74M37 25V42M47 31V42M57 25V42M11 35V42M84 35V42"/><path stroke="#1b795a" d="M9 50H35M44 50H83M24 56H62"/>',
      blocks:'<path fill="#fff" d="M17 21L43 7L68 20L42 35Z"/><path fill="#6bd688" d="M17 21L42 35V55L17 41Z"/><path fill="#00574a" d="M42 35L68 20V40L42 55Z"/><path d="M30 14L55 28M30 28L55 14M30 28V48M75 18H87M75 41H87M81 18V41M78 21L84 15M78 44L84 38"/>',
      lisp:'<rect x="6" y="6" width="84" height="49" rx="5" fill="#00242e"/><path stroke="#6bd688" d="M7 17H89M14 11H16M22 11H24M30 11H32"/><path stroke="white" d="M24 26L16 35L24 44M42 26L50 35L42 44M36 25L30 45"/><path stroke="#6bd688" d="M60 40L70 27L82 37"/><g fill="#6bd688"><rect x="57" y="37" width="6" height="6"/><rect x="67" y="24" width="6" height="6"/><rect x="79" y="34" width="6" height="6"/></g>',
      editor:'<rect x="8" y="11" width="64" height="38" rx="5" fill="#fff"/><rect x="13" y="16" width="54" height="28" rx="2"/><path d="M7 4H73M7 2V7M73 2V7M21 25H56M21 31H49M21 37H37"/><path fill="#6bd688" d="M53 48L80 18L88 25L61 55L50 57Z"/><path d="M55 46L62 53M76 23L83 30"/>',
      custom:'<rect fill="#fff" x="13" y="7" width="54" height="46" rx="4"/><path d="M14 17H67M25 7V53M32 26H56M32 34H45M32 42H43"/><circle fill="#6bd688" cx="69" cy="39" r="15"/><path d="M61 39H77M69 31V47"/>',
      workspace:'<path fill="#fff" d="M10 10H84V50H10Z"/><path d="M17 17H77V43H17ZM27 13V47M14 34H80M53 17V34"/><path fill="#6bd688" d="M50 24L71 36L62 39L68 50L61 54L55 42L49 48Z"/>'
    };
    return art[kind]?'<svg class="sds-plate" viewBox="0 0 96 60" fill="none" stroke="#00242e" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">'+art[kind]+'</svg>':'';
  }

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
    return `<span class="lib-art art-${kind}" aria-hidden="true">${drawing(kind)||art[kind]}</span>`;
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
      pane.innerHTML=`<div class="eyebrow"><a href="/cad/">CAD blocks</a></div>
        <h1>Dynamic blocks</h1>
        <p>${params.get('dynamic')==='markings'?'Pick a marking style. Set width and length with the grips in AutoCAD.':'One block holds a whole sign series. Switch signs with the visibility grip in AutoCAD.'}</p>
        <div id="families">Loading families…</div>`;
      main.prepend(pane);
      const script=document.createElement('script');script.src='/js/families.js?v=de131e354e36';
      script.onerror=()=>{$('#families').textContent='Could not load the family list. Refresh to retry.'};
      document.head.append(script);return;
    }
    pane.innerHTML=`<div class="eyebrow">${cad?'<a href="/">Street design library</a>':'Project tools · 10 jurisdictions'}</div>
      <h1>${cad?'CAD blocks':'Street design library'}</h1>
      <p class="lib-purpose">${cad?'Download a block, a whole library or a ready-made tool palette.':'Find a standard, compare drawings or prepare a design file.'}</p>
      <form action="/search/" role="search">${cad?'<input type="hidden" name="source" value="CAD">':''}
        <input type="search" name="q" required aria-label="${cad?'Find a CAD block':'Search library'}" placeholder="${cad?'Find a sign, marking or signal block':'Search a sign code, drawing number or topic'}">
        <button>${icon('search')}Search</button></form>
      ${cad?'':`<section style="display:flex;flex-wrap:wrap;align-items:center;gap:12px 20px;padding:16px 18px;margin:12px 0 24px;border:1px solid #a6c9bb;background:#eef7f3;color:#073e37;border-radius:10px" aria-label="Project tools">
        <a style="font-size:18px;font-weight:750;color:#00594d;text-decoration:underline" href="/engineering/">Project workbench</a>
        <a style="color:#065a52" href="/agency/">Find an agency</a>
        <a style="color:#065a52" href="/engineering/?check=CA03">Compare drawings</a>
        <a style="color:#065a52" href="/engineering/?check=OR05">Draw striping</a>
        <a style="color:#065a52" href="/engineering/?check=CA07">Calculations</a>
        <a style="color:#065a52" href="/engineering/?check=DC08">Check a stop</a>
      </section>`}
      ${cad?cards(categories)+toolBand([palettes,dynamic,lisp,tools[5],tools[1],['Custom palette','/signs/cad/?palette=1','Build a palette from the blocks you pick.','palette']]):
        libraryBand()+stateBand()+toolBand(tools)+'<nav aria-label="Manuals" class="lib-refs">'+choices(refs)+'</nav>'}`;
    pane.insertAdjacentHTML('afterbegin',streetscape());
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
    const custom=catalog&&params.get('palette')==='1';
    if(custom){
      root.classList.add('lib-custom');
      document.title='Custom tool palette | Street Design Studio';
      $('main h1').textContent='Custom tool palette';
      if(store)store.innerHTML=taskNav(categories.map(([name,url,,kind])=>[name,url+'?palette=1','',kind]),'Palette categories');
      store?.querySelector('a[href="'+path+'?palette=1"]')?.setAttribute('aria-current','page');
      const browse=$('.sign-library-actions a[href="/signs/"]');
      if(browse)browse.textContent='Sign library';
      const search=$('.cad-find input[type=search]');
      if(search)search.placeholder='Code, description or size';
      return;
    }
    if(store)store.innerHTML=taskNav(categories,'Block collections');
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
    heading.insertAdjacentHTML('beforeend',taskNav(rows,'On this page'));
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
      raw.innerHTML='<summary>Full text</summary>';
      raw.append(text);
      value.replaceChildren(text.slice(0,cut),raw);
    }
  }
  const excluded=/^\/(map|tools|poc|guide|cad\/(base-map|linelab|ctb|burbank)|markings\/line-types)(\/|$)/i;
  window.sdsLibraryExcludes=url=>excluded.test(new URL(url,location.href).pathname);
  function clean(a){
    if(a.origin!==location.origin)return;
    if(a.closest('.collections-nav')&&path===a.pathname)a.setAttribute('aria-current','page');
    if(excluded.test(a.pathname)||a.pathname==='/cad/'&&['#setup','#make'].includes(a.hash)){
      (a.closest('li:has(>a:only-child),.search-result,article.result')||a).classList.add('withheld');
    }else if(a.textContent.trim()==='CAD Store')a.textContent='CAD blocks';
  }
  // Tools open on hover or keyboard focus (CSS). A tap toggles them on touch screens.
  function toolsMenu(){
    const box=$('.lib-tools'),toggle=$('.lib-tools-toggle');
    if(!box)return;
    const set=open=>{box.classList.toggle('open',open);toggle.setAttribute('aria-expanded',String(open));};
    toggle.addEventListener('click',e=>{e.preventDefault();set(!box.classList.contains('open'));});
    box.addEventListener('mouseenter',()=>toggle.setAttribute('aria-expanded','true'));
    box.addEventListener('mouseleave',()=>set(false));
    document.addEventListener('click',e=>{if(!box.contains(e.target))set(false);});
    document.addEventListener('keydown',e=>{if(e.key==='Escape'&&box.classList.contains('open')){set(false);toggle.focus();}});
  }
  // One cart for the page: a sidebar that opens when the pointer reaches the
  // cart button or the tab on the right edge, and stays open after a click.
  function cartRail(){
    const button=$('.lib-cart'),label=button.querySelector('b');
    const signDialog=$('dialog[data-cart-dialog]');
    const blocks=()=>$('#block-cart'),launcher=()=>$('.bc-launch');
    const useSigns=()=>signDialog&&(path.startsWith('/signs/')||!blocks());
    const panel=()=>useSigns()?signDialog:blocks();
    const isOpen=()=>{const p=panel();return Boolean(p)&&(p===signDialog?p.open:!p.hidden);};
    if(signDialog){
      // A sidebar leaves the page usable, so the dialog opens without a backdrop.
      signDialog.showModal=function(){if(!this.open)this.show();};
      signDialog.classList.add('lib-drawer');
      if(signDialog.open&&signDialog.matches(':modal')){signDialog.close();signDialog.show();}
    }
    const tab=document.createElement('button');
    tab.type='button';tab.className='lib-cart-tab';tab.setAttribute('aria-label','Open cart');
    tab.innerHTML=icon('cart')+'<span>Cart</span><b>0</b>';
    document.body.append(tab);
    let pinned=false,hovered=false,timer,invoker,wired;
    const fine=matchMedia('(hover:hover) and (pointer:fine)').matches;
    function count(){
      let signs=0,items=0;
      try{signs=new Set(JSON.parse(localStorage.getItem('sss-sign-legends-v2')||'[]').flatMap(g=>g.records.map(r=>typeof r==='string'?r:r.id))).size;}catch{}
      try{items=(JSON.parse(localStorage.getItem('sss-block-cart-v1')||'{}').items||[]).length;}catch{}
      const total=signs+items;
      for(const node of [label,tab.querySelector('b')])node.textContent=total;
      button.toggleAttribute('data-empty',!total);tab.toggleAttribute('data-empty',!total);
      const float=launcher();
      if(float&&float!==wired){
        // The block cart's own button becomes the edge tab on block pages.
        wired=float;float.classList.add('lib-cart-tab');
        const name=float.querySelector('span:not(.bc-count)');
        if(name&&name.textContent==='Block cart')name.textContent='Cart';
        if(!float.querySelector('svg'))float.insertAdjacentHTML('afterbegin',icon('cart'));
        if(fine){float.addEventListener('mouseenter',enter);float.addEventListener('mouseleave',leave);}
      }
      tab.hidden=!panel()||Boolean(float&&!float.hidden&&panel()!==signDialog);
      const state=String(isOpen());
      button.setAttribute('aria-expanded',state);root.classList.toggle('lib-cart-open',isOpen());
    }
    function open(pin){
      const p=panel();
      if(!p){location.assign('/signs/?legend=1');return;}
      if(pin)pinned=true;
      if(!isOpen()){
        const before=document.activeElement;
        if(p===signDialog)(window.SSSSignCart?.open||(()=>signDialog.show()))();
        else if(window.SSSBlockCart)window.SSSBlockCart.open();else launcher()?.click();
        // Opening on hover must not take the keyboard away from the page.
        if(!pin&&before&&before!==document.body)before.focus({preventScroll:true});
        else if(!pin)document.activeElement?.blur?.();
      }
      count();
    }
    function close(){
      const p=panel();
      pinned=false;
      if(isOpen()){if(p===signDialog)signDialog.close();else p.querySelector('.bc-close')?.click();}
      count();
    }
    const busy=()=>{const p=panel();return Boolean(p&&p.contains(document.activeElement)&&document.activeElement.matches('input,select,textarea'))||Boolean(p?.querySelector('[aria-busy=true]'));};
    const leave=()=>{clearTimeout(timer);timer=setTimeout(()=>{if(hovered&&!pinned&&!busy()&&![tab,button,panel()].some(n=>n?.matches(':hover'))){hovered=false;close();}},450);};
    const enter=()=>{clearTimeout(timer);if(!isOpen()){hovered=true;open(false);}};
    for(const node of [button,tab]){
      if(fine){node.addEventListener('mouseenter',enter);node.addEventListener('mouseleave',leave);}
      node.addEventListener('click',()=>{if(isOpen()&&pinned)close();else{hovered=false;invoker=node;open(true);}});
    }
    document.addEventListener('mouseover',e=>{const p=panel();if(p&&p.contains(e.target))clearTimeout(timer);});
    document.addEventListener('mouseout',e=>{const p=panel();if(p&&p.contains(e.target)&&!p.contains(e.relatedTarget))leave();});
    // Anything else that opens the cart (a page button, a link) keeps it open.
    document.addEventListener('click',e=>{
      const opener=e.target.closest?.('[data-cart-open],.bc-launch,[aria-controls="block-cart"]');
      if(opener&&e.isTrusted!==false){pinned=true;hovered=false;}
      setTimeout(count,60);
    },true);
    document.addEventListener('change',()=>setTimeout(count,60));
    document.addEventListener('keydown',e=>{if(e.key==='Escape'&&isOpen()&&panel()===signDialog&&!document.querySelector('dialog:modal'))close();});
    signDialog?.addEventListener('close',()=>{pinned=false;count();if(invoker?.isConnected)invoker.focus({preventScroll:true});invoker=null;});
    if(on('legend')||on('cart'))pinned=true;
    addEventListener('storage',count);setInterval(count,1500);count();
  }
  // Plain wording for people using the library. Build and review notes stay out.
  const wording=new Map([
    ['Size unverified',''],['Native DWG available','DWG available'],['Open BlockLab','Open block editor'],
    ['Open block cart','Cart'],['Sign face artwork',''],['Plan versions and source records','Earlier plan versions'],
    ['Whole libraries and drawing conventions','Whole libraries'],['Review legend','Cart']]);
  function declutter(scope){
    if(!scope.querySelectorAll)return;
    for(const node of scope.querySelectorAll('span,small,p,summary,a,button,figcaption,option,label,strong')){
      if(node.children.length||node.closest('#se-dialog,.lib-menu'))continue;
      const text=node.textContent.trim();
      if(wording.has(text)){node.textContent=wording.get(text);if(!wording.get(text))node.classList.add('lib-blank');}
    }
  }
  function render(){
    const header=$('header.header');
    if(!header)return;
    header.innerHTML=`<div id="library-bar" class="lib2"><a href="/" class="lib-brand" aria-label="Street Design Studio home">${logo}</a><nav aria-label="Library">${headerLinks()}</nav>${finder()}`+
      `<a class="lib-find-link" href="/search/" aria-label="Search"${active==='Search'?' aria-current="page"':''}>${icon('search')}</a>`+
      `<button type="button" class="lib-cart" aria-label="Cart" aria-expanded="false">${icon('cart')}<span>Cart</span><b>0</b></button></div>`;
    toolsMenu();cartRail();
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
    if(path==='/guides/'&&params.get('west')==='1'){
      root.classList.add('landing','sds-west');
      const pane=document.createElement('div');pane.id='library-home';
      pane.innerHTML='<div id="west-sources"><h1>Agency standards</h1><a href="/guides/">All manuals</a></div>';
      pane.insertAdjacentHTML('afterbegin',streetscape());
      $('main').prepend(pane);
      document.title='Agency standards | Street Design Studio';
      const script=document.createElement('script');script.src='/js/west.js?v=8a9621226c5c';document.head.append(script);
      return;
    }
    if(path==='/guides/'){
      const intro=$('.sds-hub-intro');if(intro)intro.innerHTML='<nav class="collections-nav">'+choices([['Agency standards','/guides/?west=1'],['By state','/states/'],['By agency','/regions/'],['By topic','/topics/'],['Drawings and details','/details/'],['Pavement markings','/markings/']])+'</nav>';
    }
    if(path==='/signs/'){
      const actions=$('.sign-utilities')||$('.sign-chart-actions');
      if(actions)actions.insertAdjacentHTML('afterbegin',taskNav([signBlocks],'Sign tools'));
    }
    if(path==='/signs/'||path==='/guides/'){
      const title=path==='/guides/'?'Standards':'Sign library';
      $('main h1').textContent=title;document.title=title+' | Street Design Studio';
      const sub=$('.section-heading p');
      if(sub)sub.textContent=path==='/guides/'?'Pick a manual, or browse by agency, topic or drawing.':'Open a sign for its sizes and layout. Add signs to the cart for a legend or DWGs.';
    }
    document.querySelectorAll('.sign-chart-actions a[href*=import]').forEach(a=>a.textContent='Import plan');
    function enhance(cssURL,scriptURL){
      document.head.append(Object.assign(document.createElement('link'),{rel:'stylesheet',href:cssURL}));
      document.head.append(Object.assign(document.createElement('script'),{src:scriptURL}));
    }
    if(path==='/cad/autolisp/')enhance('/js/sds-autolisp.css?v=3f88a0ee61fc','/js/sds-autolisp.js?v=e1eb356fc71f');
    if(path.startsWith('/signs/')&&params.get('palette')!=='1'){
      const bar=path==='/signs/cad/'?$('.sign-library-actions'):$('.sign-utilities .lib-tasks,.sign-chart-actions .lib-tasks,.section-heading .lib-tasks');
      if(bar){
        bar.insertAdjacentHTML('beforeend','<a href="/signs/?compare=1" data-sign-compare>'+icon('compare')+'Compare signs</a>');
        // The Tools menu entry opens the sign designer in place on sign pages.
        document.querySelector('.lib-menu a[href="/signs/?editor=1"]')?.setAttribute('data-sign-editor','');
        if(path==='/signs/')bar.insertAdjacentHTML('beforeend','<a href="/guides/?west=1&amp;place=signs">'+icon('west')+'Agency signs</a>');
        enhance('/js/sign-editor.css?v=3932427989fb','/js/sign-editor.js?v=35e692535380');
        enhance('/js/sign-variants.css?v=028e814883d6','/js/sign-variants.js?v=16a4703ced6b');
      }
    }
    if(!/^\/(?:signs|cad|map)(\/|$)/.test(path)&&$('main figure.mfig,main figure.dfig,main .publication-window')){
      enhance('/js/sds-reading.css?v=6e98767f3281','/js/sds-reading.js?v=4fad87319bc7');
    }
    if(path==='/search/'){
      const h=$('main h1');
      if(h){
        const a=document.createElement('a');
        a.textContent='Search agency drawings';a.className='west-jump';
        const update=()=>{a.href='/guides/?west=1&q='+encodeURIComponent($('main input[type=search]')?.value??params.get('q')??'');};
        h.after(a);update();document.addEventListener('input',update);
      }
    }
    const open=$('[data-cart-open]');
    if(open&&open.firstChild.nodeType===3)open.firstChild.nodeValue='Cart ';
    const dialog=$('.sign-cart-dialog h2');if(dialog)dialog.textContent='Sign cart';
    declutter(document.body);
    document.querySelectorAll('a[href]').forEach(clean);
    new MutationObserver(records=>{
      for(const record of records)for(const node of record.addedNodes){
        if(node.nodeType!==1)continue;
        if(node.matches('a[href]'))clean(node);
        node.querySelectorAll('a[href]').forEach(clean);
        declutter(node);
      }
    }).observe(document.body,{childList:true,subtree:true});
  }
  document.addEventListener('DOMContentLoaded',()=>{unlock();render()});
})();
