// Presentation shell. Keep the full development UI on local builds.
(() => {
  const root=document.documentElement, path=location.pathname.replace(/index\.html$/, '');
  const params=new URLSearchParams(location.search);
  const $=s=>document.querySelector(s);
  // PDF navigation also applies to the development pages and links added after load.
  function pdfTarget(a){
    const u=new URL(a.href,location.href);
    if(!/^https?:$/.test(u.protocol)&&!(u.protocol==='blob:'&&u.origin===location.origin))return false;
    let path=u.pathname;
    try{path=decodeURIComponent(path)}catch{}
    if(/\.(?:zip|dwg|dxf|dgn|sgn|png|jpg|webp|svg|csv|xlsx|docx)\/?$/i.test(path))return false;
    if(a.type==='application/pdf'||a.hasAttribute('data-pdf-preview')||/\.pdf$/i.test(a.download)||
       /\.pdf(?:\/|$)/i.test(path)||/\b(?:format|type|ext)=pdf(?:&|$)/i.test(u.search)||
       [...u.searchParams].some(([key,v])=>/^(?:file|filename|document|path|url)$/i.test(key)&&/\.pdf(?:[?#]|$)/i.test(v)))return true;
    if(u.origin===location.origin)return false;
    const text=(a.textContent+' '+(a.getAttribute('aria-label')||'')).trim();
    if(/\b(?:DWG|DGN|DXF|SGN|ZIP|AutoCAD|SignCAD)\b/i.test(text)&&!/\bPDF\b/i.test(text))return false;
    return /(?:^|[&#])page=\d+/i.test(u.hash)||/\bPDF\b/i.test(text)&&!/^https?:\/\//i.test(text)||
      /\/documentcenter\/(?:home\/)?(?:view|download)\/\d+/i.test(path)||
      /\/download\/?$/i.test(path)&&u.searchParams.has('inline');
  }
  let activePreview=0;
  window.SDSPreviewPDF=async function(input,name,trigger=document.activeElement){
    const request=++activePreview;
    try{
      const viewer=await import('/js/document-preview.mjs?v=a595e98e5232');
      if(request===activePreview)viewer.openPDF(input,name,trigger);
    }catch{
      if(request!==activePreview)return;
      const notice=document.createElement('dialog'),close=document.createElement('button'),download=document.createElement('a');
      const blob=input instanceof Blob,src=blob?URL.createObjectURL(input):input;
      close.textContent='Close';close.onclick=()=>notice.close();
      download.href=src;download.download=name||'document.pdf';notice.dataset.sdsReader='';download.target='_blank';download.rel='noopener noreferrer';
      download.textContent='Download PDF';
      notice.append('The PDF viewer could not load. ',download,' ',close);
      notice.onclose=()=>{notice.remove();if(blob)URL.revokeObjectURL(src)};
      document.body.append(notice);notice.showModal();
    }
  };
  function previewLink(event){
    if(event.defaultPrevented||event.button>1)return;
    const a=event.composedPath().find(el=>el instanceof HTMLAnchorElement&&el.hasAttribute('href'));
    if(!a||a.closest('[data-sds-reader]'))return;
    try{if(!pdfTarget(a))return}catch{return}
    event.preventDefault();
    event.stopImmediatePropagation();
    window.SDSPreviewPDF(a.href,a.download||'',a);
  }
  window.addEventListener('click',previewLink,true);
  window.addEventListener('auxclick',previewLink,true);
  document.addEventListener('DOMContentLoaded',()=>{
    for(const a of document.querySelectorAll('a[download][href]')){
      if(!/\.pdf(?:[?#]|$)/i.test(a.href))continue;
      a.removeAttribute('download');
      if(a.textContent.trim()==='Download original manual PDF')a.textContent='View original manual PDF';
    }
  });
  const projectData=sourceRegister();
  // The development and published detail finders both use the active area.
  const areaOrder=Object.keys(projectData.names).sort((a,b)=>projectData.names[a].localeCompare(projectData.names[b]));
  const areaPath=a=>'/states/'+projectData.names[a].toLowerCase().replaceAll(' ','-')+'/';
  const areaPage=areaOrder.find(a=>path===areaPath(a));
  let detailScript;
  let schedule;
  if(path.startsWith('/signs/'))window.SDSPlanReview={
    names:{...projectData.names},
    async lookup(area,lines){
      await loadDetails();
      const index=await window.SDSFindDetails(projectData,area,'',true);
      if(index.missing.length)throw Error('Could not load '+area+' drawings. Try again.');
      const results=await window.SDSIssuerLookup(area,lines,projectData,true,index.hits);
      const identity=(r,url)=>JSON.stringify([r.agency,r.code,r.category,r.title,r.sheet||"",String(r.page||""),r.edition||"",url]);
      // The printed issuer page and an explicit panel size must agree.
      // Never pick an orientation, a nearby size or a federal exception by code alone.
      const panels=await window.SDSSignSchedule.faces().catch(()=>[]);
      const bySheet=new Map();
      for(const {row} of index.hits){
        const id=identity(row.r,row.r.url);
        if(!bySheet.has(id))bySheet.set(id,[]);
        bySheet.get(id).push(row);
      }
      function controls(holder,result,match){
        if(!result.matches.includes(match))return;
        const rows=bySheet.get(identity(match,match.source))||[];
        const asset=rows.length===1&&rows[0].asset;
        if(asset?.url?.startsWith('https://')){
          const file=document.createElement('a');file.textContent='Issuer original · '+asset.format;
          file.href=asset.url;file.target='_blank';file.rel='noopener noreferrer';
          const caution=document.createElement('small');
          caution.textContent=['Agency file. No SDS approval.',asset.units,...asset.warnings||[]].filter(Boolean).join(' · ');
          holder.append(file,caution);
          if(rows[0].r.archive)window.SDSIssuerFiles.mount(holder,rows[0].r);
          if(rows[0].r.originalArchive)window.SDSIssuerFiles.original(holder,rows[0].r);
        }
        if(!schedule||result.disposition.startsWith('Hold')||
            /conflict|units on|no exact/i.test(result.sizeReview))return;
        const choices=rows.length===1&&window.SDSSignSchedule.options(rows[0]);
        if(!choices)return;
        const code=choices.codes.find(c=>c.toUpperCase()===result.input.toUpperCase());
        if(!code)return;
        const size=result.sizeReview.match(/^Plan ([\d.]+x[\d.]+) · listed size found/)?.[1];
        if(size&&!choices.sizes.includes(size))return;
        if(size&&result.matches.length===1&&!match.superseded&&!match.noQuantity){
          const exact=panels.filter(p=>p.area===area&&p.r.code.toUpperCase()===code.toUpperCase()&&
            p.r.agency===match.agency&&p.r.sizes[0]===size&&p.source===match.source);
          if(exact.length===1){
            const row=exact[0],a=document.createElement('a');
            a.href='/downloads/sign-faces/'+row.r.fullFace.file;a.download=row.r.fullFace.file;
            a.textContent=code+' · '+size+' in · DWG';
            holder.append(a);
            if(row.r.signFont){
              const font=document.createElement('a');
              font.href='/downloads/sign-faces/'+row.r.signFont.file;
              font.download=row.r.signFont.file;font.textContent='Install sign fonts';
              holder.append(font);
            }
            schedule.controls(holder,row,size,code);
            return;
          }
        }
        schedule.controls(holder,rows[0],size,code);
      }
      return {results,controls,notice:index.notice};
    }
  };

  const signBrowse=['/signs/','/signs/cad/'].includes(path)&&!['legend','editor','import','palette','cart'].some(key=>params.get(key)==='1');
  if (['localhost','127.0.0.1','[::1]'].includes(location.hostname)){
    if(path==='/engineering/')window.SDSProjectSources=projectData;
    if(path==='/engineering/'||path==='/agency/')document.addEventListener('DOMContentLoaded',standaloneDetails);
    return;
  }
  const session='sds-library-1';
  const digest='f5e981d0bf248caf5a352f9eb318fa34b02ddb5d8f73eb32861f8e99a4c0eb48';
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
    ['Import a plan','/signs/?import=1','Check a PDF, screenshot or pasted codes against issuer drawings.','import']];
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
  const signBlocks=['Sign blocks','/signs/cad/','Find full-size sign DWGs and plotted legend blocks by code or description.','blocks'];
  const palettes=tools[2], lisp=tools[3], dynamic=tools[4];
  const categories=[signBlocks,
    ['Pavement markings','/markings/cad/','Arrows, legends, bike symbols and crosswalks.','markings'],
    ['Signals and survey','/signals/cad/','Signal equipment, lighting and survey symbols.','signals']];
  // The three libraries, each with the places people go next.
  const libraries=[
    ['Standards','/guides/','Manuals, standard plans and details from state DOTs and cities.','book',
      [['By agency','/regions/'],['By topic','/topics/'],['Drawings and details','/details/'],['Pavement markings','/markings/']]],
    ['Signs','/signs/','Look up a code, choose a size or add a drawing to your legend.','signs',
      [['Full-size DWGs','/signs/cad/#sign-faces'],['Legend creator','/signs/?legend=1'],['Design a sign','/signs/?editor=1'],['Agency signs','/guides/?subject=4']]],
    ['CAD blocks','/cad/','Download full-size signs, pavement markings and signal blocks.','blocks',
      [['Sign blocks','/signs/cad/'],['Pavement markings','/markings/cad/'],['Signals and survey','/signals/cad/'],['Agency DWG files','/guides/?subject=6']]]];
  // Use the same jurisdiction, designation and size bindings as the sign catalog.
  // A shared SHS placement never establishes a local exception.
  const editions={
    CA:["California MUTCD 2026", "2026-01-18", "Check California sign specifications and amendments. LA28 supplemental provisions effective 2026-07-15 have a separate scope.", "https://dot.ca.gov/programs/safety-programs/camutcd", 6, 292],
    WA:["Washington 11th edition adoption", "2025-10-27", "Apply chapter 468-95 WAC. Compare each WSDOT Series W revision with the January 2026 M 55-05.03 compilation.", "https://wsdot.wa.gov/engineering-standards/all-manuals-and-standards/manuals/manual-uniform-traffic-control-devices-mutcd", 36, 20],
    OR:["11th edition revision 1 plus Oregon supplement", "2026-06-01", "Use the Oregon supplement and the dated state sign policy along with shared tables.", "https://www.oregon.gov/odot/Engineering/Pages/MUTCD.aspx", 2, 225],
    CO:["11th edition and Colorado supplement, resolution 20251203", "2026-01-18", "CDOT SHS links and 2026 Colorado-only supplemental designs are separate.", "https://www.codot.gov/about/transportation-commission/documents-and-resolutions/commission-materials/2025-supporting-documents/12_december_2025/december-2025-approved-resolutions/tc_res_20251203_mutcd-and-colorado-state-supplement-11th-edition-dec-2025.pdf", 1, 16],
    FL:["Rule 14-15.010, 11th edition 2023", "2025-01-01", "Check the letting date and the separate FY 2026–27 Standard Plans, including 700-102.", "https://fdot.gov/traffic/trafficservices/manual-on-uniform-traffic-control-devices", 3, 295],
    AZ:["Arizona supplement to 11th edition, January 2026", "Confirm exact effective date", "Use the Arizona MOAS drawing and size table for state signs. Check the applicable municipal adoption.", "https://azdot.gov/sites/default/files/2026-02/Arizona-Supplement-MUTCD.pdf", 29, 19],
    ID:["ITD 11th edition adoption compiled July 2025", "Confirm effective and supersession dates", "Use ITD manual and Idaho sign supplement. Do not infer the supplement date from the compilation date.", "https://apps.itd.idaho.gov/Apps/Design/Idaho_MUTCD.pdf", 7, 266],
    TX:["2025 TMUTCD revision 1", "2026-11-18", "Revision 1 supersedes the January 18, 2026 manual. Check the September 2026 TxDOT sign designs and later revisions.", "https://www.txdot.gov/business/resources/traffic-design-standards/tmutcd.html", 1, 139],
    UT:["Utah MUTCD (2011) and Utah sign supplement (2013)", "Current applicability and supersession open", "Use the Utah-specific replacement where the state supplement replaces an SHS drawing. Confirm contract edition.", "https://connect.udot.utah.gov/docs/utah-manual-on-uniform-traffic-control-devices/", 2, 16],
    DC:["DDOT Design and Engineering Manual, December 2023, §44.13", "Confirm current District rule and effective date", "Use conventional sizes for new warnings. DDOT specifies a 36-inch minimum for expressway and construction signs. Check special colors and approvals.", "https://ddotwiki.atlassian.net/wiki/rest/api/content/2069271070/child/attachment/att2316501005/download", 0, 130]
  };
  const localManual={CA:'/ca-mutcd/',WA:'/wa-mutcd/',OR:'/or-mutcd/'};
  const areaTitle=a=>projectData.names[a];
  const guideSubjects=projectData.topics;
  function areaStrip(){
    if(path==='/'||$('#pj-areas')||!$('main'))return;
    const main=$('main .sl-container')||$('main'),nav=document.createElement('nav');
    nav.setAttribute('aria-label','State and district catalogs');
    nav.className='sds-areas';
    for(const a of areaOrder){
      const link=document.createElement('a');
      link.href=areaPath(a);link.textContent=areaTitle(a);
      if(path.startsWith(areaPath(a))||localManual[a]&&path.startsWith(localManual[a]))link.setAttribute('aria-current','true');
      nav.append(link);
    }
    const head=main.querySelector('.section-heading');
    if(head)head.after(nav);else main.prepend(nav);
  }
  function areaStyles(){
    const style=document.createElement('style');
    style.textContent=`
      .sds-areas,#project-library #pj-areas{display:flex;flex-wrap:wrap;gap:5px!important;align-items:center;margin:12px 0 16px;font:600 14px/1.3 Arial,sans-serif}
      .sds-areas a,#project-library #pj-areas a{display:inline-flex;align-items:center;min-height:36px;padding:5px 10px;border-radius:7px;border:1px solid #a7c4bc;text-decoration:none;box-sizing:border-box;background:#fff;color:#00574b}
      #project-library .area-index{margin:14px 0;clear:both;letter-spacing:normal}
      #project-library .area-index>section{padding:13px 0;border-top:1px solid #cdded9;display:grid;grid-template-columns:minmax(155px,1fr) minmax(0,3fr);gap:8px 20px}
      #project-library .area-index h2,#project-library .area-index h3{color:#103c36;font:700 19px/1.3 Arial,sans-serif;letter-spacing:-.02em;padding:0;border:none}
      #project-library .area-index p{font-size:15px;margin:3px 0 7px}
      #project-library .area-index a{display:inline-block;padding:4px 5px;border-radius:5px}
      #project-library .area-links{display:flex;flex-wrap:wrap;gap:3px 10px;align-items:center;font-size:14px}
      #project-library .area-links a[download]{border:1px solid #78aa9b;padding:5px 10px}
      #project-library .area-index details{border-top:1px solid #dae6e2;padding:5px 0}
      #project-library .area-index summary{font-size:16px;line-height:1.45}
      #project-library .area-index small{display:block;color:#3b5854;font:400 13px/1.45 Arial,sans-serif}
      #project-library .area-index .area-title{font-size:18px}
      #project-library .area-index .area-note{color:#783b09}
      #project-library .publication-hits button:is(:hover,:focus-visible),#project-library .area-index a:is(:hover,:focus-visible),.sds-areas a:is(:hover,:focus-visible,[aria-current=true]),#project-library #pj-areas a:is(:hover,:focus-visible,[aria-current=true]){color:white!important;background:#00594d!important;text-decoration:underline;outline:2px solid #00594d;outline-offset:1px}
      @media(max-width:640px){#project-library .area-index>section{grid-template-columns:minmax(0,1fr);gap:4px}.sds-areas a,#project-library #pj-areas a{min-height:38px;font-size:13px;padding:4px 7px}}
      @media print{.sds-areas,#pj-areas{display:none!important}}`;
    document.head.append(style);
  }
  // These rows are indexes of locally hosted guidance and individual drawings.
  // Link each publication to the named issuer, keeping access warnings attached.
  function areaDirectory(section,escape){
    const topics={'/states/':2,'/regions/':1,'/guides/':2,'/transit/':8,'/markings/':5,
      '/details/':3,'/topics/':3,'/cad/':6,'/cad/tool-palettes/':6,'/markings/cad/':5,
      '/mutcd/':2,'/ca-mutcd/':2,'/wa-mutcd/':2,'/or-mutcd/':2,'/search/':0};
    if(!areaPage&&!Object.hasOwn(topics,path))return ()=>{};
    const box=document.createElement('div');
    box.className='area-index';section.querySelector('#pj-drawings').before(box);
    const tidy=t=>String(t).normalize('NFD').toLowerCase().replace(/[^a-z0-9]/g,'');
    const ref=([agency,title,url,warning])=>'<div><a href="'+escape(url)+'">'+escape(agency)+' · '+escape(title)+'</a>'+
      (warning?' <span class="area-note">'+escape(warning)+'</span>':'')+'</div>';
    const files='/downloads/sign-faces/';
    const notice=a=>a==='WA'?' The 36-inch W3-401 has lettering at the border.':a==='CO'?' Check W20-50 lettering against the CDOT drawing.':'';
    const matchesBox=document.createElement('div');
    matchesBox.className='area-index publication-hits';
    matchesBox.setAttribute('aria-label','Matching pages in standards and guidance');
    matchesBox.hidden=true;box.before(matchesBox);
    let generation=0,request,delay;
    function searchPages(selected,query){
      const tick=++generation;
      clearTimeout(delay);
      matchesBox.replaceChildren();matchesBox.hidden=true;
      const keys=query.trim().split(/\s+/).map(tidy).filter(w=>w.length>1);
      if(!keys.length)return;
      delay=setTimeout(async()=>{
        try{
          request??=fetch('/js/standards-pages.json?v=84f8ac143835').then(r=>{
            if(!r.ok)throw Error('Page index');
            return r.json();
          });
          const publications=await request;
          if(tick!==generation)return;
          const hits=[];
          for(const doc of publications){
            const {area,agency,title,index,url}=doc;
            if(selected&&area!==selected)continue;
            const context=[agency,areaTitle(area),title].join(' ').split(/\s+/).map(tidy);
            const get=w=>{
              if(!Object.hasOwn(index,w))return area==='CO'&&Object.hasOwn(index,w+'co')?index[w+'co']:[];
              return index[w];
            };
            const match=keys.filter(w=>w!==area.toLowerCase()&&(!context.includes(w)||get(w).length)).map(w=>{
              const other=w.endsWith('s')?w.slice(0,-1):w+'s';
              return new Set([...get(w),...get(other)]);
            });
            // A title or publisher alone is not a page-level match.
            if(!match.length)continue;
            match.sort((a,b)=>a.size-b.size);
            const pages=[...match[0]].filter(n=>match.every(set=>set.has(n))).sort((a,b)=>a-b);
            if(pages.length&&/^https:\/\//.test(url))hits.push({doc,pages});
          }
          if(!hits.length)return;
          const heading=document.createElement('h2');
          heading.textContent='Matching pages in standards and guidance';matchesBox.append(heading);
          hits.sort((a,b)=>areaTitle(a.doc.area).localeCompare(areaTitle(b.doc.area))||a.pages.length-b.pages.length);
          const groups=new Map();
          for(const {doc,pages} of hits){
            const row=document.createElement('section'),label=document.createElement('div'),body=document.createElement('div');
            row.dataset.pageArea=doc.area;
            const title=document.createElement('strong'),caption=document.createElement('small');
            title.textContent=doc.agency;caption.textContent=areaTitle(doc.area);
            label.append(title,caption);
            const book=document.createElement('a');book.href=doc.url;book.textContent=doc.title;body.append(book);
            if(doc.warn){
              const flag=document.createElement('small');flag.className='area-note';flag.textContent=doc.warn;body.append(flag);
            }
            const links=document.createElement('div');links.className='area-links';
            let pos=0;
            function next(){
              for(const n of pages.slice(pos,pos+8)){
                const page=document.createElement('a');
                page.href=doc.url+'#page='+n;
                const scan=doc.ocr?.includes(n);
                page.textContent='p. '+n+(scan?'*':'');
                page.setAttribute('aria-label',doc.agency+' · '+doc.title+' · PDF page '+n);
                links.append(page);pos++;
              }
              if(pos===pages.length)more.remove();
              else more.textContent='More pages ('+(pages.length-pos)+')';
            }
            const more=document.createElement('button');more.type='button';
            more.addEventListener('click',()=>{
              const first=pos;next();links.children[first]?.focus();
            });
            body.append(links,more);next();
            if(doc.ocr&&pages.some(n=>doc.ocr.includes(n))){
              const note=document.createElement('small');
              note.textContent='* Matched on a scanned page. Check the original.';
              body.append(note);
            }
            row.append(label,body);
            if(!groups.has(doc.area))groups.set(doc.area,[]);
            groups.get(doc.area).push(row);
          }
          for(const [area,rows] of groups){
            const limit=selected?3:1;
            matchesBox.append(...rows.slice(0,limit));
            if(rows.length<=limit)continue;
            const rest=document.createElement('details'),summary=document.createElement('summary');
            summary.textContent='More publications in '+areaTitle(area)+' ('+(rows.length-limit)+')';
            rest.append(summary,...rows.slice(limit));matchesBox.append(rest);
          }
          matchesBox.hidden=false;
        }catch{
          request=null;
          if(tick===generation){
            matchesBox.textContent='Page search unavailable. Use the publication links below.';
            matchesBox.hidden=false;
          }
        }
      },150);
    }
    const {records,sources}=projectData;
    return (selected,subject,query)=>{
      searchPages(selected,query);
      const terms=query.trim().split(/\s+/).map(tidy).filter(Boolean);
      const matches=values=>{const key=tidy(values.join(' '));return terms.every(t=>key.includes(t))};
      const focus=areaPage?0:(+subject||topics[path]);
      const entries=[];
      for(const a of areaOrder){
        if(selected&&a!==selected)continue;
        const name=areaTitle(a),base=areaPath(a),[edition,date,rule,source,local,shared]=editions[a];
        const title=[a,name,edition,date,rule],pub=sources[a];
        const items=guideSubjects.map((label,index)=>{
          const {note,refs}=records[a+'0'+(index+1)];
          const links=refs.map(i=>pub[i]);
          const hit=matches([...title,label,note,...links.flat()]);
          return {label,index,note,links,hit};
        });
        const publishers=pub.filter(row=>matches([...title,...row]));
        const relevant=items.filter(t=>t.hit&&(!focus||t.index===focus-1));
        if(!areaPage&&terms.length&&!relevant.length&&!publishers.length)continue;
        const sign='/signs/cad/?area='+a+(query.trim()?'&amp;source='+encodeURIComponent(query.trim()):'');
        const issue='<a href="'+escape(source)+'">'+escape(edition)+'</a> · '+escape(/^\d{4}-/.test(date)?'Effective '+date:date);
        const availability=(local?local+(local===1?' issuer drawing':' issuer drawings'):'Shared drawings only')+' · '+shared+' shared SHS drawings';
        const controls='<div class="area-links"><a href="'+sign+'">Find individual DWGs</a>'+
          '<a download="'+a+'-sheet.dwg" href="'+files+a+'-sheet.dwg">Sheet DWG ↓</a>'+
          '<a href="'+base+'#guidance">Standards</a>'+
          '<a href="/downloads/sign-index/'+a+'.zip">Index ZIP ↓</a>'+
          (localManual[a]?'<a href="'+localManual[a]+'">Read manual</a>':'')+'</div>';
        let body='';
        if(areaPage||!focus||path==='/states/'||focus===2)body+='<p>'+issue+'</p><p>'+escape(rule)+'</p>';
        if(areaPage){
          body+='<div class="area-links"><a href="/downloads/sign-fonts/SDS-SHS-fonts.zip">SHS fonts ↓</a><a href="'+files+'SDS-Issuer-fonts.zip">Issuer fonts ↓</a><a href="/cad/tool-palettes/?area='+a+'">Palettes</a></div>';
          body+='<p id="guidance">Check the contract edition and local exceptions. Verify inserted lettering and plotted dimensions before use.</p>';
          for(const t of relevant)body+='<details'+(terms.length||+subject===t.index+1?' open':'')+'><summary>'+t.label+'</summary><p>'+escape(t.note)+'</p>'+t.links.map(ref).join('')+'</details>';
          body+='<details'+(terms.length?' open':'')+'><summary>All publications ('+publishers.length+')</summary>'+publishers.map(ref).join('')+'</details>';
        }else if(focus===1){
          body+='<div class="area-links">'+[...new Set(publishers.map(row=>row[0]))].filter(label=>!['Striping','Policy context'].includes(label)).sort().map(label=>'<a href="'+base+'?source='+encodeURIComponent(label)+'">'+escape(label)+'</a>').join('')+'</div>';
        }else if((focus&&focus!==2)||terms.length){
          for(const t of relevant)body+='<p>'+escape(t.note)+'</p>'+t.links.map(ref).join('');
        }
        if(terms.length&&!areaPage&&publishers.length&&!relevant.length)body+=publishers.map(ref).join('');
        entries.push('<section data-jurisdiction="'+a+'"><div><h3><a class="area-title" href="'+base+'">'+name+'</a></h3><small>'+availability+'</small>'+
          (notice(a)?'<small class="area-note">'+notice(a)+'</small>':'')+'</div><div>'+controls+body+'</div></section>');
      }
      box.hidden=!entries.length;
      box.innerHTML=entries.length?'<h2>'+(areaPage?'Sign drawings and guidance':focus===8?'Transit guidance by jurisdiction':focus===1?'Agencies by jurisdiction':focus===6?'Sign sheets by jurisdiction':'Standards by jurisdiction')+'</h2>'+entries.join(''):'';
    };
  }
  const legacyShortcuts=[
    ['California','/states/california/',[['Caltrans','/states/california/caltrans/'],['LADOT','/regions/ladot/'],['SFMTA','/states/california/sfmta/'],['San Diego','/states/california/city-of-san-diego/']]],
    ['Washington','/states/washington/',[['WSDOT','/states/washington/wsdot/'],['Seattle','/states/washington/city-of-seattle/'],['Bellevue','/states/washington/city-of-bellevue/'],['King County','/states/washington/king-county/']]],
    ['Oregon','/states/oregon/',[['ODOT','/states/oregon/odot/'],['Washington County','/states/oregon/washington-county/'],['Portland','/states/oregon/pbot/'],['Eugene','/states/oregon/city-of-eugene/'],['Bend','/states/oregon/city-of-bend/']]]];
  const states=areaOrder.map(a=>{
    const name=areaTitle(a),url=areaPath(a);
    const links=legacyShortcuts.find(row=>row[0]===name)?.[2]||
      [...new Set(projectData.sources[a].map(row=>row[0]))].filter(label=>!['Striping','Policy context'].includes(label))
        .map(label=>[label,url+'?source='+encodeURIComponent(label)]);
    return [name,url,links];
  });
  const stateBand=()=>{
    const urls=['/states/','/guides/','/details/','/signs/','/markings/','/cad/','/guides/','/transit/'];
    return '<section class="lib-states" aria-labelledby="lib-states-title"><h2 id="lib-states-title">States and district</h2><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,265px),1fr));gap:16px">'+
    Object.entries(projectData.names).sort((a,b)=>a[1].localeCompare(b[1])).map(([code,name])=>{
      return '<div class="lib-state" style="min-width:0;width:auto"><a class="lib-state-name" href="'+areaPath(code)+'?area='+code+'">'+icon('agency')+'<strong>'+name+'</strong>'+icon('next')+'</a><nav aria-label="'+name+' subjects">'+projectData.topics.map((label,i)=>'<a href="'+urls[i]+'?area='+code+'&amp;subject='+(i+1)+'">'+(i===0?'Agencies':label)+'</a>').join('')+'</nav></div>';
    }).join('')+'</div><details style="margin-top:12px"><summary style="cursor:pointer">Agency shortcuts</summary>'+states.map(([name,url,agencies])=>'<p><a href="'+url+'">'+name+'</a> · '+agencies.map(([a,u])=>'<a href="'+u+'">'+a+'</a>').join(' · ')+'</p>').join('')+'</details></section>';
  };
  const libraryBand=()=>`<div class="lib-main">${libraries.map(([name,url,desc,kind,next])=>
    `<section class="lib-lead"><a class="lib-lead-link" href="${url}">${sample(kind)}<strong>${name} ${icon('next')}</strong><span>${desc}</span></a>`+
    `<nav aria-label="${name} shortcuts">${next.map(([label,u])=>`<a href="${u}">${label}</a>`).join('')}</nav></section>`).join('')}</div>`;
  const toolBand=rows=>`<section class="lib-toolband" id="tools" aria-labelledby="lib-tools-title"><h2 id="lib-tools-title">Tools</h2><div>${
    rows.map(([name,url,note,glyph])=>`<a href="${url}">${icon(glyph)}<span><strong>${name}</strong><small>${note}</small></span></a>`).join('')}</div></section>`;
  const refs=[['Federal MUTCD','/mutcd/'],...areaOrder.map(a=>[areaTitle(a),areaPath(a)+'#guidance'])];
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
    pane.innerHTML=`<div class="eyebrow">${cad?'<a href="/">Street design library</a>':'9 states + District of Columbia'}</div>
      <h1>${cad?'CAD blocks':'Street design library'}</h1>
      <p class="lib-purpose">${cad?'Download a block, a whole library or a ready-made tool palette.':'Search by code, place or description. Choose a jurisdiction to narrow the results.'}</p>
      <form action="/search/" role="search">${cad?'<input type="hidden" name="source" value="CAD">':''}
        <input type="search" name="q" required aria-label="${cad?'Find a CAD block':'Search library'}" placeholder="${cad?'Find a sign, marking or signal block':'Search a sign code, drawing number or topic'}">
        <button>${icon('search')}Search</button></form>
      ${cad?'':`<nav aria-label="Project tools" class="sds-start">
        <a href="/engineering/">Find a detail</a>
        <a href="/signs/">Find a sign</a>
        <a href="/signs/?import=1">Import a plan</a>
        <a href="/cad/">Download CAD</a>
      </nav>`}
      ${cad?cards(categories)+toolBand([palettes,dynamic,lisp,tools[5],tools[1],['Custom palette','/signs/cad/?palette=1','Build a palette from the blocks you pick.','palette']]):
        libraryBand()+stateBand()+'<details class="sds-more-tools"><summary>More design tools</summary>'+toolBand(tools)+'</details><nav aria-label="Manuals" class="lib-refs">'+choices(refs)+'</nav>'}`;
    pane.insertAdjacentHTML('afterbegin',streetscape());
    main.prepend(pane);
    if(!cad){
      const showTools=()=>{if(location.hash==='#tools'){pane.querySelector('.sds-more-tools').open=true;pane.querySelector('#tools').scrollIntoView()}};
      showTools();
      window.addEventListener('hashchange',showTools);
    }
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
    downloads.innerHTML='<summary>Catalog downloads</summary>';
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
  let dialog,body,sequence=0;
  async function explainSignReport(file,trigger){
      const request=++sequence;
      if(!dialog){
        dialog=document.createElement('dialog');dialog.id='sign-inspection';
        dialog.style.cssText='width:min(92vw,34rem);max-height:84vh;padding:20px;border:1px solid #799f98;border-radius:12px;background:#fff;color:#173837;overflow-wrap:anywhere;font:16px/1.5 Arial,sans-serif';
        dialog.setAttribute('aria-label','Sign CAD inspection');
        body=document.createElement('div');body.setAttribute('aria-live','polite');
        const close=document.createElement('button');close.type='button';close.textContent='Close';
        close.onclick=()=>dialog.close();
        dialog.append(close,body);document.body.append(dialog);
      }
      body.replaceChildren();
      const add=(tag,text)=>{const el=document.createElement(tag);el.textContent=text;body.append(el)};
      add('h2','CAD inspection');
      add('p',file.split('/').pop());
      if(!dialog.open)dialog.showModal();
      if(!file.startsWith('individual/')){
        add('p','Original files include unsupported entities and unverified lettering. Open an individual sign to review its findings.');
        add('p','The master has no independent native approval.');
        return;
      }
      const box=trigger.closest('.sign-choice,.cad-file-action,.cad-local-row,[data-code]');
      const id=box?.querySelector('[data-cart-select]')?.dataset.cartSelect;
      const status=document.createElement('p');status.textContent='Checking drawing identity…';body.append(status);
      try{
        await loadDetails();
        const record=await window.SDSSignInspection(file,id);
        if(request!==sequence)return;
        const [key,hash,definitions,units,origin,types,flags,fonts]=record;
        const list=data=>Object.entries(data).map(([name,count])=>name+' × '+count).join(', ')||'None recorded';
        status.textContent='Decoded DWG · '+key;
        add('strong','Findings');add('p',list(flags));
        add('p',definitions+' definitions · '+(units===1?'inches':'unit code '+units)+' · origin '+origin.join(', '));
        add('p','Entities · '+list(types));
        add('p','Unverified text styles · '+list(fonts));
        add('p','Independent insertion, save, reopen and plot checks are outstanding.');
        add('p',window.SDSReviewScope(key));
        const review=document.createElement('a');
        review.href=['official-om1-3','official-om4-3'].includes(key)?
          'https://mutcd.fhwa.dot.gov/kno-shs_2024-release-status/pdf/2024_SHS_Release_3-Regulatory_Warning_TTC_School_Signs.pdf#page='+(key==='official-om1-3'?399:409):
          'https://github.com/StreetDesignStudio/streetdesignstudio.github.io/actions/runs/52698098880/job/163090641748';
        review.target='_blank';review.rel='noopener noreferrer';
        review.textContent=review.href.includes('fhwa.dot.gov')?'Check federal colors':'View geometry check';
        body.append(review,document.createElement('br'));
        add('small','SHA-256 · '+hash);
      }catch{
        if(request===sequence)status.textContent='Could not verify this exact file. The original link remains available. Retry the inspection.';
      }
    }
  function clean(a){
    if(a.origin!==location.origin)return;
    // Keep the exact download available. The report describes known limitations.
    if(/^\/(?:streetdesign-media-\d+\/)?downloads\/(?:sign-blocks\/.*\.(?:dwg|zip)|sign-legend-examples\/.*\.(?:dwg|zip)|cad-tools\/CAD-TOOL-PALETTES\.zip)$/i.test(a.pathname)){
      if(a.dataset.inspectedDrawing===a.getAttribute('href'))return;
      a.dataset.inspectedDrawing=a.getAttribute('href');
      const note='Original CAD · native engineering review pending.';
      a.title=[a.title,note].filter(Boolean).join(' · ');
      const match=/\/downloads\/sign-blocks\/(individual\/.+\.dwg|master\.dwg|(?:CA-)?MUTCD-SIGN-CATALOG\.dwg|blocks\.zip)$/i.exec(new URL(a.dataset.inspectedDrawing,location.href).pathname);
      if(match){
        const button=document.createElement('button');button.type='button';
        button.textContent='View report';button.dataset.reviewSign=match[1];
        button.style.cssText='display:inline-block;color:#00574a;background:white;border:1px solid #799f98;border-radius:6px;font-size:14px;padding:6px;max-width:100%;min-height:38px;white-space:normal;cursor:pointer';
        button.setAttribute('aria-label','View CAD inspection for '+match[1].split('/').pop());
        button.addEventListener('click',event=>{event.stopPropagation();explainSignReport(button.dataset.reviewSign,button)});
        a.after(button);
      }
      return;
    }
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
  // Keep unresolved sign requests out of native legend selection and file export.
  function issuerSchedule(dialog){
    const key='sds-issuer-schedule-v1';
    let entries=[],readable=true,stored='',version=0;
    const node=(tag,label)=>{const el=document.createElement(tag);if(label)el.textContent=label;return el};
    const button=(text,fn)=>{const b=node('button',text);b.type='button';b.onclick=fn;return b};
    const pack=node('details'),summary=node('summary'),list=node('ol'),notice=node('div');
    const message='Save the quantities, or get a printable legend with matched original DWGs. Rows without a drawing stay in the legend.';
    const save=button('Save schedule CSV',exportRows);
    const bundle=button('Save legend + DWGs',exportBundle),palette=node('details'),folder=node('input');
    const paletteLabel=node('label','Unzip to this folder on your PC ');
    folder.type='text';folder.autocomplete='off';folder.placeholder='C:\\CAD\\Issuer signs';
    folder.setAttribute('aria-label','Palette folder');
    palette.append(node('summary','Include a tool palette'),paletteLabel,
      node('small','Enter the full folder to include a palette. Markers use actual inches. Legend cells use plotted inches. Apply the rotation in the legend.'));
    paletteLabel.append(folder);
    pack.id='issuer-schedule';notice.setAttribute('role','status');
    pack.append(summary,node('p',message),list,save,bundle,palette,notice);
    let pending=false;
    async function exportBundle(){
      if(pending)return;
      const before=version,request=entries,location=folder.value.trim(),include=palette.open;
      if(include&&!location){notice.textContent='Enter the extraction folder, or close the palette option.';folder.focus();return}
      let worker;
      pending=true;bundle.disabled=true;
      notice.textContent='Checking issuer selections and drawing files…';
      const fresh=()=>{
        if(before!==version||location!==folder.value.trim()||include!==palette.open||
            (localStorage.getItem(key)||'[]')!==stored)
          throw Error('Schedule or palette changed. Check the entries and try again.');
      };
      try{
        await loadDetails();
        const rows=await window.SDSSignSchedule.packageRows(projectData,request);
        const csv=window.SDSSignSchedule.csv(request);
        fresh();
        worker=new Worker('/js/issuer-package.js?v=b465d8cc5737');
        const output=await new Promise((resolve,reject)=>{
          worker.onmessage=({data})=>data.error?reject(Error(data.error)):resolve(data);
          worker.onerror=()=>reject(Error('Could not open the drawing package. Try again.'));
          worker.postMessage({rows,csv,folder:include?location:''});
        });
        fresh();
        const url=URL.createObjectURL(new Blob([output.bytes],{type:'application/zip'}));
        const a=node('a');a.href=url;a.download='SDS-issuer-signs.zip';a.click();
        setTimeout(()=>URL.revokeObjectURL(url),60000);
        notice.textContent='Saved legend and '+output.count+' distinct DWG'+(output.count===1?'':'s')+'. '+
          (output.unmatched?output.unmatched+' rows have no matched drawing. ':'')+'Check rotations and sizes before insertion.';
      }catch(error){notice.textContent=error.message}
      finally{worker?.terminate();pending=false;bundle.disabled=!entries.length||!readable}
    }
    const body=dialog.querySelector('.cart-body');
    if(body)body.before(pack);else dialog.append(pack);
    const css=node('style');
    css.textContent='#issuer-schedule{flex:none;max-height:45vh;padding:10px 15px;overflow:auto;border-bottom:1px solid #abc4bf;background:#edf7f4;color:#123937;overflow-wrap:anywhere;font:14px/1.45 Arial,sans-serif}#issuer-schedule[hidden]{display:none!important}#issuer-schedule summary{font-weight:700;cursor:pointer}#issuer-schedule :is(ol,p){margin:7px 0;padding:0}#issuer-schedule li{display:grid;gap:3px;padding:9px 0;border-top:1px solid #b5cdc6}#issuer-schedule button,#issuer-schedule input{padding:6px;border-radius:6px;background:white;color:#104943;border:1px solid #62928b;min-height:36px;font:inherit}#issuer-schedule button{cursor:pointer}#issuer-schedule button:hover{background:#00584f;color:white}#issuer-schedule input{width:78px;margin:0 8px}#issuer-schedule :focus-visible{outline:3px solid #007067;outline-offset:2px}#detail-search .df-line select{max-width:100%;min-width:0;height:37px;border-radius:6px;padding:0 5px;background:white;color:#173837;border:1px solid #799f98;font:inherit}';
    css.textContent+='#issuer-schedule details{margin:10px 0;padding:8px;background:#fff;border-radius:6px}#issuer-schedule details input{display:block;margin:6px 0;box-sizing:border-box;width:100%;max-width:100%}#issuer-schedule>button{margin:4px 5px 3px 0}#issuer-schedule>button+button{background:#00584f;color:white}#issuer-schedule>button+button:is(:hover,:focus-visible){background:#002e2b}#issuer-schedule>button:disabled{opacity:.65;cursor:wait}#issuer-schedule summary:hover{color:#00352f;text-decoration:underline}';
    document.head.append(css);
    function read(){
      try{
        stored=localStorage.getItem(key)||'[]';
        const rows=JSON.parse(stored);
        if(!Array.isArray(rows)||!rows.every(x=>x?.line&&typeof x.line.code==='string'&&
          (x.line.area==='FHWA'||Object.hasOwn(projectData.names,x.line.area))&&Number.isInteger(x.qty)&&x.qty>0&&x.qty<=9999))
          throw Error('invalid stored rows');
        entries=rows;readable=true;
      }catch{entries=[];readable=false}
      version++;render();
    }
    function update(next){
      if(!readable)throw Error('Schedule storage unavailable. Existing data has been preserved.');
      if((localStorage.getItem(key)||'[]')!==stored){read();throw Error('The schedule changed in another tab. Check it and retry.')}
      const value=JSON.stringify(next);
      localStorage.setItem(key,value);
      entries=next;stored=value;version++;render();
    }
    function render(){
      bundle.disabled=pending||!entries.length;
      save.disabled=!entries.length;
      pack.hidden=!entries.length&&readable;
      summary.textContent=readable?'Issuer schedule · '+entries.length:'Schedule unavailable';
      notice.textContent=readable?'':'Could not read your saved schedule. No changes were made.';
      list.replaceChildren();
      entries.forEach(({line:r,qty},i)=>{
        const li=node('li'),controls=node('div'),field=node('input'),label=node('label','Qty ');
        field.type='number';field.min='1';field.max='9999';field.step='1';field.value=qty;
        field.setAttribute('aria-label','Quantity for '+r.area+' '+r.code+' '+r.size);
        field.onchange=()=>{
          if(!field.value||!field.checkValidity()){field.value=qty;notice.textContent='Use a whole quantity from 1 to 9999.';return}
          try{update(entries.map((x,j)=>i===j?{line:x.line,qty:Number(field.value)}:x))}
          catch(error){field.value=qty;notice.textContent=error.message}
        };
        label.append(field);
        const remove=button('Remove',()=>{
          try{update(entries.filter((_,j)=>i!==j))}catch(error){notice.textContent=error.message}
        });
        remove.setAttribute('aria-label','Remove '+r.area+' '+r.code+' '+r.size);
        controls.append(label,remove);
        li.append(node('strong',[r.area,r.issuer,r.code,r.size==='Check drawing'||r.size.startsWith('Row ')?r.size:r.size+' in'].join(' · ')),
          node('span',[r.title,r.sheet,r.edition,r.page?'p. '+r.page:''].filter(Boolean).join(' · ')));
        if(r.warning)li.append(node('small',r.warning));
        li.append(controls);list.append(li);
      });
    }
    async function exportRows(){
      const before=version;
      save.disabled=true;
      try{
        await loadDetails();
        await window.SDSSignSchedule.verify(projectData,entries);
        if(before!==version||(localStorage.getItem(key)||'[]')!==stored)throw Error('Schedule changed. Review it before saving.');
        const url=URL.createObjectURL(new Blob(['\ufeff',window.SDSSignSchedule.csv(entries)],{type:'text/csv;charset=utf-8'}));
        const a=node('a');a.href=url;a.download='SDS-issuer-schedule.csv';a.click();
        setTimeout(()=>URL.revokeObjectURL(url),60000);
        notice.textContent='Saved '+entries.length+' review rows. Confirm the current edition and dimensions.';
      }catch(error){notice.textContent=error.message}
      finally{save.disabled=!entries.length}
    }
    function controls(item,row,sizeFilter,printedCode){
      const api=window.SDSSignSchedule,choices=api?.options(row);
      if(!choices)return;
      const bar=node('div'),state=node('span');
      bar.className='df-tools df-line';state.setAttribute('role','status');
      function picker(values,label,preferred){
        const select=node('select');
        select.setAttribute('aria-label',label+' for '+row.r.code);
        if(values.length>1)select.add(new Option('Choose '+label.toLowerCase(),''));
        for(const v of values)select.add(new Option(v,v));
        if(values.includes(preferred))select.value=preferred;
        if(values.length>1)bar.append(select);
        select.onchange=()=>{state.textContent=''};
        return select;
      }
      const code=picker(choices.codes,'Code',printedCode),size=picker(choices.sizes,'Size',sizeFilter);
      const add=button('Add to schedule',()=>{
        try{
          const line=api.line(row,code.value,size.value);
          const i=entries.findIndex(entry=>JSON.stringify(entry.line)===JSON.stringify(line));
          if(i!==-1){state.textContent='Already in cart. Change quantity there.';return}
          update([...entries,{line,qty:1}]);pack.open=true;
          state.textContent=line.area+' '+line.code+' added to cart.';
        }catch(error){state.textContent=error.message}
      });
      if(choices.sizes.length===1&&size.value==='Check drawing')bar.append(node('small','Confirm size from drawing'));
      if(size.value.startsWith('Row ')&&choices.sizes.length===1)bar.append(node('small',size.value));
      bar.append(add,state);item.append(bar);
    }
    read();
    if(entries.length)pack.open=true;
    addEventListener('storage',event=>{if(!event.key||event.key===key)read()});
    addEventListener('pageshow',event=>{if(event.persisted)read()});
    return {controls,count:()=>entries.length};
  }
  function cartRail(){
    const button=$('.lib-cart'),label=button.querySelector('b');
    const signDialog=$('dialog[data-cart-dialog]');
    if(signDialog)schedule=issuerSchedule(signDialog);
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
      const total=signs+items+(schedule?.count()||0);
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

// Jurisdiction-specific records shared by the library, search and project workbench.
  function sourceRegister(){
  const projectData = {
 "names": {
  "CA": "California",
  "WA": "Washington",
  "OR": "Oregon",
  "CO": "Colorado",
  "FL": "Florida",
  "AZ": "Arizona",
  "ID": "Idaho",
  "TX": "Texas",
  "UT": "Utah",
  "DC": "District of Columbia"
 },
 "topics": [
  "Agencies",
  "Manuals",
  "Drawings",
  "Signs",
  "Markings",
  "CAD",
  "Calculations",
  "Transit"
 ],
 "offices": [
  [
   "CA",
   "Los Angeles"
  ],
  [
   "CA",
   "Long Beach"
  ],
  [
   "CA",
   "Irvine"
  ],
  [
   "CA",
   "Riverside"
  ],
  [
   "CA",
   "San Diego"
  ],
  [
   "CA",
   "Oakland"
  ],
  [
   "CA",
   "San Francisco"
  ],
  [
   "CA",
   "San José"
  ],
  [
   "CA",
   "Walnut Creek"
  ],
  [
   "CA",
   "Petaluma"
  ],
  [
   "CA",
   "Roseville"
  ],
  [
   "CA",
   "Sacramento"
  ],
  [
   "CA",
   "Stockton"
  ],
  [
   "WA",
   "Seattle"
  ],
  [
   "WA",
   "Tacoma"
  ],
  [
   "OR",
   "Portland"
  ],
  [
   "CO",
   "Denver"
  ],
  [
   "CO",
   "Boulder"
  ],
  [
   "FL",
   "Orlando"
  ],
  [
   "FL",
   "Tampa"
  ],
  [
   "AZ",
   "Tempe"
  ],
  [
   "ID",
   "Boise"
  ],
  [
   "TX",
   "Dallas"
  ],
  [
   "UT",
   "Salt Lake City"
  ],
  [
   "DC",
   "Washington"
  ]
 ],
 "sources": {
  "CA": [
   [
    "LADOT",
    "Traffic signs and striping",
    "/regions/ladot/"
   ],
   [
    "BOE",
    "Street Design Manual",
    "/boe/street-design/"
   ],
   [
    "LA Metro",
    "Transit service policy · 2025 · p31",
    "https://busstophub.metro.net/wp-content/uploads/2025/10/TSP-2025-Adopted-7-17-2025.pdf#page=31"
   ],
   [
    "Caltrans",
    "Browse agency collection · CA",
    "/guides/?west=1&state=CA&agency=Caltrans"
   ],
   [
    "City of Long Beach",
    "302 · Bike lane markings",
    "/long-beach/standard-plans/#lb-302"
   ],
   [
    "City of Long Beach",
    "308 · Traffic striping and arrow markings",
    "/long-beach/standard-plans/#lb-308"
   ],
   [
    "City of Long Beach",
    "312 · Parking lot",
    "https://longbeach.gov/globalassets/pw/media-library/documents/resources/engineering/standard-plans/300-traffic-striping-pavement-markers-and-traffic-control/parking-lot-striping--marking-and-signing"
   ],
   [
    "Irvine",
    "101.4 · Street design · p11",
    "/regions/irvine/e30fd272b2c0/#p-11"
   ],
   [
    "Orange County CA",
    "1115 · Curb ramp · p199",
    "/regions/orange-county-public-works/295a58ce17d9/#p-199"
   ],
   [
    "OCTA",
    "Bus stop safety and design · p6",
    "https://www.octa.net/pdf/Bus%20Stop%20Safety%20and%20Design%20Guidelines.pdf#page=6"
   ],
   [
    "City of Riverside",
    "303-5 · p58",
    "/regions/city-of-riverside/a796eca97cad/#p-58"
   ],
   [
    "Riverside County",
    "207 · Residential driveway · Ordinance 461.11 · p85",
    "/regions/riverside-county/d089ee2c439b/#p-85"
   ],
   [
    "City of San Diego",
    "G-15 · 2021 · p223",
    "/regions/city-of-san-diego/810374993c6e/#p-223"
   ],
   [
    "San Diego Regional",
    "Section G · Driveway approaches and alley aprons · p15",
    "/regions/san-diego-regional-standards/b60a6a9bdd01/#p-15"
   ],
   [
    "MTS",
    "Designing for transit · §4 · 2018",
    "https://www.sdmts.com/sites/default/files/attachments/mts_designingfortransit_2018-02-02web.pdf#page=62"
   ],
   [
    "SANDAG",
    "Regional plan · 2021 Appendix L · historical",
    "https://www.sandag.org/-/media/SANDAG/Documents/PDF/regional-plan/2021-regional-plan/final-2021-regional-plan-appendix-l-2021-05-01.pdf#page=138"
   ],
   [
    "Oakland",
    "GI-8 · p13",
    "https://www.oaklandca.gov/files/assets/city/v/1/public-works/documents/watershed/app-f-gsi-details_10242025_final.pdf#page=13"
   ],
   [
    "Oakland",
    "Original DWG archive and inspection",
    "/guides/?west=1&state=CA&agency=Oakland&q=GI-8"
   ],
   [
    "AC Transit",
    "Browse agency collection · CA",
    "/guides/?west=1&state=CA&agency=AC%20Transit"
   ],
   [
    "Alameda County",
    "Browse agency collection · CA",
    "/guides/?west=1&state=CA&agency=Alameda%20County"
   ],
   [
    "SFMTA",
    "Striping diagrams",
    "https://www.sfmta.com/Striping"
   ],
   [
    "SFMTA",
    "Blue Book · temporary controls",
    "https://www.sfmta.com/reports/construction-regulations-blue-book"
   ],
   [
    "City of San José",
    "E-01C · 1 of 2",
    "https://www.sanjoseca.gov/home/showpublisheddocument/36595/639039081577370000"
   ],
   [
    "City of San José",
    "E-01D · 2 of 2 · 20 Apr 2017",
    "https://www.sanjoseca.gov/home/showpublisheddocument/36597/638947500443400000"
   ],
   [
    "Santa Clara Valley Transportation Authority",
    "Browse agency collection · CA",
    "/guides/?west=1&state=CA&agency=Santa%20Clara%20Valley%20Transportation%20Authority"
   ],
   [
    "Santa Clara County",
    "Browse agency collection · CA",
    "/guides/?west=1&state=CA&agency=Santa%20Clara%20County"
   ],
   [
    "City of Walnut Creek",
    "CC-7 / CC-8 · two sheets each",
    "https://www.walnutcreekca.gov/Home/ShowDocument?id=934"
   ],
   [
    "Contra Costa County",
    "Browse agency collection · CA",
    "/guides/?west=1&state=CA&agency=Contra%20Costa%20County"
   ],
   [
    "City of Petaluma",
    "201.3 · p6",
    "https://storage.googleapis.com/proudcity/petalumaca/2024/06/Street-standards-series-200.pdf#page=6"
   ],
   [
    "City of Petaluma",
    "Signing and marking note · p3",
    "https://storage.googleapis.com/proudcity/petalumaca/2024/06/Street-standards-series-200.pdf#page=3"
   ],
   [
    "Sonoma County",
    "Browse agency collection · CA",
    "/guides/?west=1&state=CA&agency=Sonoma%20County"
   ],
   [
    "City of Roseville",
    "2026 standards and updates",
    "https://www.roseville.ca.gov/development_services/engineering_land_development/construction_management_inspection/design_construction_standards.php"
   ],
   [
    "City of Sacramento",
    "Section 15 · p12",
    "https://www.cityofsacramento.gov/content/dam/portal/dou/utilities/development-standards/Section%2015%20Street%20Design%20Standards.pdf#page=12"
   ],
   [
    "City of Sacramento",
    "Section 15 · p17",
    "https://www.cityofsacramento.gov/content/dam/portal/dou/utilities/development-standards/Section%2015%20Street%20Design%20Standards.pdf#page=17"
   ],
   [
    "SacRT",
    "Bus and light rail design · 2023 · check adoption",
    "https://www.sacrt.com/wp-content/uploads/SacRT-Bus-Light-Rail-Design-Guidelines-2023-03.pdf#page=30"
   ],
   [
    "City of Stockton",
    "Improvement plan checklist · p1",
    "https://cms3.revize.com/revize/stockton/Documents/Business/Planning%20%26%20Engineering/Transportation/E_ImprovementPlanChecklist.pdf#page=1"
   ],
   [
    "Caltrans",
    "CA MUTCD 2026 · effective 18 Jan",
    "https://dot.ca.gov/programs/safety-programs/camutcd"
   ],
   [
    "Sacramento",
    "Section 15 amendment process · review status",
    "https://www.cityofsacramento.gov/public-works/mobility-and-sustainability/transportation-planning/current_transportation_planning_efforts/street_design_standards_amendment"
   ],
   [
    "Long Beach",
    "308 · original sheet · 2019",
    "/figs/long-beach/standard-plans/lb-308.webp"
   ],
   [
    "Caltrans",
    "CA MUTCD 2014 Revision 9",
    "https://dot.ca.gov/programs/safety-programs/camutcd/camutcd-2014"
   ],
   [
    "Caltrans",
    "LA28 Supplement to CA MUTCD 2026 (PDF)",
    "https://dot.ca.gov/-/media/dot-media/programs/safety-programs/documents/ca-mutcd/2026/2026-camutcd-2026-la28-supplement.pdf"
   ]
  ],
  "WA": [
   [
    "City of Seattle",
    "525 · 2026 · p259",
    "https://www.seattle.gov/documents/Departments/SPU/Construction-Resources/standards-guidelines/specifications-plans/2026-Standard-Plans.pdf#page=259"
   ],
   [
    "City of Seattle",
    "525 · 2023 archive · p251",
    "https://web.archive.org/web/20260201075721id_/https://www1.seattle.gov/documents/Departments/SPU/construction-resources/standards-guidelines/specifications-plans/2023-Standard-Plans.pdf#page=251"
   ],
   [
    "City of Seattle",
    "Historical CAD inspection",
    "/guides/?west=1&state=WA&q=525"
   ],
   [
    "WSDOT",
    "Browse agency collection · WA",
    "/guides/?west=1&state=WA&agency=WSDOT"
   ],
   [
    "King County",
    "Browse agency collection · WA",
    "/guides/?west=1&state=WA&agency=King%20County"
   ],
   [
    "King County Metro",
    "Browse agency collection · WA",
    "/guides/?west=1&state=WA&agency=King%20County%20Metro"
   ],
   [
    "Sound Transit",
    "Browse agency collection · WA",
    "/guides/?west=1&state=WA&agency=Sound%20Transit"
   ],
   [
    "Seattle Department of Transportation (SDOT)",
    "Browse agency collection · WA",
    "/guides/?west=1&state=WA&agency=Seattle%20Department%20of%20Transportation%20(SDOT)"
   ],
   [
    "Tacoma",
    "SU-34 · 11 Apr 2024",
    "https://cms.tacoma.gov/PublicWorks/Engineering/DesignManual/Plans/SU-34,%2004112024.pdf"
   ],
   [
    "Pierce County",
    "Section G",
    "https://www.piercecountywa.gov/6523/Section-G"
   ],
   [
    "Pierce Transit",
    "Bus stop manual · 2025 · §1",
    "https://piercetransit.org/wp-content/uploads/public-documents/Transit-Related/2025-Bus-Stop-Manual-v3.pdf#page=4"
   ],
   [
    "WSDOT",
    "11th edition adoption · 27 Oct 2025",
    "https://wsdot.wa.gov/engineering-standards/all-manuals-and-standards/manuals/manual-uniform-traffic-control-devices-mutcd"
   ],
   [
    "WSDOT",
    "Traffic Manual · M 51-02",
    "https://wsdot.wa.gov/publications/manuals/fulltext/M51-02/Traffic.pdf#page=15"
   ],
   [
    "Striping",
    "WSDOT M-20.10-04 · broken lane line",
    "https://wsdot.wa.gov/publications/fulltext/Standards/english/PDF/m20.10-04_e.pdf#page=1"
   ],
   [
    "WSDOT",
    "Current WAC modifications list",
    "https://apps.leg.wa.gov/WAC/default.aspx?cite=468-95"
   ]
  ],
  "OR": [
   [
    "PBOT",
    "P-548 · original",
    "https://www.portland.gov/transportation/engineering/documents/p-548/download"
   ],
   [
    "PBOT",
    "P-548 · report · 4 pages",
    "https://www.portland.gov/transportation/engineering/documents/standard-drawing-report-p-548/download"
   ],
   [
    "PBOT",
    "Drawing register",
    "https://www.portland.gov/transportation/engineering/standard-details-and-drawings"
   ],
   [
    "TriMet",
    "Bus stop guidelines · p5",
    "https://trimet.org/pdfs/publications/bus-stop-guidelines.pdf#page=5"
   ],
   [
    "ODOT",
    "Browse agency collection · OR",
    "/guides/?west=1&state=OR&agency=ODOT"
   ],
   [
    "City of Beaverton",
    "Browse agency collection · OR",
    "/guides/?west=1&state=OR&agency=City%20of%20Beaverton"
   ],
   [
    "Portland Bureau of Environmental Services",
    "Browse agency collection · OR",
    "/guides/?west=1&state=OR&agency=Portland%20Bureau%20of%20Environmental%20Services"
   ],
   [
    "ODOT",
    "11th edition R1 + Oregon supplement · 1 Jun 2026",
    "https://www.oregon.gov/odot/Engineering/Pages/MUTCD.aspx"
   ],
   [
    "ODOT",
    "DOD 1-2026 administrative order",
    "https://www.oregon.gov/odot/Get-Involved/OAR%20folders/2025-AONs/DOD_1-2026.pdf#page=1"
   ],
   [
    "Washington County",
    "CAD and drawing search",
    "/guides/?west=1&state=OR&agency=Washington%20County"
   ],
   [
    "BES",
    "SW-302 · original DWG · 1,434,509 bytes",
    "https://www.portland.gov/bes/stormwater/documents/sw-302-planter-parking-25ft-step-out-dwg/download"
   ],
   [
    "Striping",
    "ODOT TM500B · WB · July 2026",
    "https://www.oregon.gov/odot/engineering/202607/TM500B.pdf#page=1"
   ],
   [
    "ODOT",
    "Oregon Supplement to the MUTCD 11th Edition Revision 1",
    "https://www.oregon.gov/odot/Get-Involved/OTCDC/MUTCD11R1-OR-Supplement.pdf"
   ],
   [
    "ODOT",
    "Oregon Temporary Traffic Control Handbook",
    "https://www.oregon.gov/odot/Engineering/pages/ottch.aspx"
   ],
   [
    "PBOT",
    "P-400 · Sign Placement",
    "https://www.portland.gov/transportation/engineering/documents/p-400-0/download"
   ],
   [
    "PBOT",
    "P-434 · Pavement Markings Standard Detail Blocks Lane Lines and Parking",
    "https://www.portland.gov/transportation/engineering/documents/p-434/download"
   ]
  ],
  "CO": [
   [
    "Denver DOTI",
    "Transportation details · May 2026 · p5",
    "https://denvergov.org/files/assets/public/v/1/doti/documents/permits/row/dpw-transportation-standards-details-may-2026.pdf#page=5",
    "Access unconfirmed"
   ],
   [
    "CDOT",
    "Highway Data Explorer",
    "https://dtdapps.codot.gov/otis/HighwayData"
   ],
   [
    "CDOT",
    "CDOT M standards",
    "https://www.codot.gov/business/designsupport/mstandards/m-standards-plans-and-details"
   ],
   [
    "CDOT",
    "S standards",
    "https://www.codot.gov/safety/traffic-safety/design/s-standards"
   ],
   [
    "CDOT",
    "Colorado MUTCD adoption resolution",
    "https://www.codot.gov/about/transportation-commission/documents-and-resolutions/commission-materials/2025-supporting-documents/12_december_2025/december-2025-approved-resolutions/tc_res_20251203_mutcd-and-colorado-state-supplement-11th-edition-dec-2025.pdf#page=1"
   ],
   [
    "CDOT",
    "CDOT’s Colfax project",
    "https://www.codot.gov/news/2017-news/december/cdot-completes-colfax-resurfacing-and-pedestrian-improvements-project"
   ],
   [
    "RTD",
    "§1.11.0 · 2016 reference",
    "https://cdn.rtd-denver.com/image/upload/v1694642682/RTD%20Web/Doing%20Business/Construction%20Engineering/Bus-Infrastructure-Design-Guidelines-and-Criteria-2016_cwyq9j.pdf#page=37"
   ],
   [
    "Boulder",
    "city drawing 2.04b",
    "https://bouldercolorado.gov/media/13467/download?inline=#page=1"
   ],
   [
    "Boulder",
    "Chapter 11",
    "https://bouldercolorado.gov/design-and-construction-standards-and-related-files"
   ],
   [
    "Boulder",
    "Boulder Revised Code §7-6-21",
    "https://library.municode.com/co/boulder/codes/municipal_code?nodeId=TIT7VEPEPA_CH6PAIN",
    "Access unconfirmed"
   ],
   [
    "Boulder County",
    "Boulder County standards",
    "https://assets.bouldercounty.gov/wp-content/uploads/2019/10/multimodaltransstds_bookmarked.pdf#page=91"
   ],
   [
    "Policy context",
    "curbside implementation guide",
    "https://www.fehrandpeers.com/wp-content/uploads/2025/04/Final-Boulder-Curbside-Implementation-Guidebook_062823-1.pdf#page=31",
    "Access unconfirmed"
   ],
   [
    "CDOT",
    "Download the 2026 M Standards Book",
    "https://oitco.hylandcloud.com/cdotrmpop/docpop/docpop.aspx?docid=65112550"
   ],
   [
    "CDOT",
    "Download the 2019 M Standards Book",
    "https://www.codot.gov/business/designsupport/mstandards/assets/2019-m-standard-files/web-2019-m-standards-originals-ada-7-7-2026.pdf"
   ],
   [
    "CDOT",
    "Access the 2019 M Standard Plans by Section",
    "https://www.codot.gov/business/designsupport/mstandards/2019-m-standard-plans-by-section"
   ],
   [
    "CDOT",
    "Download the 2019 M Standards Addenda",
    "https://oitco.hylandcloud.com/cdotrmpop/docpop/docpop.aspx?docid=65004162"
   ],
   [
    "CDOT",
    "2026 · Download the 11x17 Sheet (DGN)",
    "https://www.codot.gov/business/designsupport/mstandards/assets/standard-plans-list_july-2026_11x17_latest-version.dgn"
   ],
   [
    "CDOT",
    "2026 · Download the 11x17 Sheet (PDF)",
    "https://oitco.hylandcloud.com/cdotrmpop/docpop/docpop.aspx?docid=65112538"
   ],
   [
    "CDOT",
    "2026 · Download the 8.5x11 Sheet (DGN)",
    "https://www.codot.gov/business/designsupport/mstandards/assets/standard-plans-list_july-2026_8-5x11_latest-version.dgn"
   ],
   [
    "CDOT",
    "2026 · Download the 8.5x11 Sheet (PDF)",
    "https://oitco.hylandcloud.com/cdotrmpop/docpop/docpop.aspx?docid=65112541"
   ],
   [
    "CDOT",
    "2019 · Download the 11x17 Sheet (DGN)",
    "https://www.codot.gov/business/designsupport/mstandards/assets/2019-m-standard-files/2019-m-s-std-plans-list_w-stamp-box_2026-01-16-1.dgn"
   ],
   [
    "CDOT",
    "2019 · Download the 11x17 Sheet (PDF)",
    "https://www.codot.gov/business/designsupport/mstandards/assets/2019-m-standard-files/2019-m-s-std-plans-list_w-stamp-box_2026-01-16.pdf"
   ],
   [
    "CDOT",
    "2019 · Download the 8.5x11 Sheet (DGN)",
    "https://www.codot.gov/business/designsupport/mstandards/assets/2019-m-standard-files/2019_write-up_m-s-std-plans-list_w-stamp-box_2026-01-16.dgn"
   ],
   [
    "CDOT",
    "2019 · Download the 8.5x11 Sheet (PDF)",
    "https://www.codot.gov/business/designsupport/mstandards/assets/2019-m-standard-files/2019_write-up_m-s-std-plans-list_w-stamp-box_2026-01-16-2.pdf"
   ],
   [
    "Striping",
    "CDOT S-627-1 · broken white · 4 in option",
    "https://www.codot.gov/safety/traffic-safety/assets/s-standard-plans/2019/s-627-1/s-627-1_20230414.pdf#page=1"
   ]
  ],
  "FL": [
   [
    "Orlando",
    "Orlando’s fifth-edition engineering manual",
    "https://www.orlando.gov/files/sharedassets/public/v/3/documents/engineering/platting/2026_engineeringstandardsmanual.pdf#page=69"
   ],
   [
    "Orlando",
    "5A on PDF page 7",
    "https://www.orlando.gov/files/sharedassets/public/v/2/documents/engineering/standard-engineering-details/paving-and-drainage-details-pdf.pdf#page=7"
   ],
   [
    "Orlando",
    "5B on page 8",
    "https://www.orlando.gov/files/sharedassets/public/v/2/documents/engineering/standard-engineering-details/paving-and-drainage-details-pdf.pdf#page=8"
   ],
   [
    "Orlando",
    "5C · CR-9 · PDF p9",
    "https://www.orlando.gov/files/sharedassets/public/v/2/documents/engineering/standard-engineering-details/paving-and-drainage-details-pdf.pdf#page=9"
   ],
   [
    "Orlando",
    "city engineering documents",
    "https://www.orlando.gov/Our-Government/Records-and-Documents/Engineering-Documents"
   ],
   [
    "Orange County FL",
    "Orange County engineering",
    "https://newsroom.ocfl.net/directory/public-works-engineering-division/"
   ],
   [
    "FDOT District 5",
    "FY 2026–27 · 522-002 ramps and detectable warnings / 522-001 sidewalks",
    "https://fdot.gov/design/standardplans/2027"
   ],
   [
    "FDOT District 5",
    "District Five",
    "https://www.fdot.gov/info/moredot/districts/dist5.shtm"
   ],
   [
    "FDOT District 5",
    "FDOT’s MUTCD reference",
    "https://fdot.gov/traffic/trafficservices/manual-on-uniform-traffic-control-devices"
   ],
   [
    "FDOT District 5",
    "FDOT GIS",
    "https://www.fdot.gov/statistics/gis/"
   ],
   [
    "LYNX",
    "LYNX’s description of its stop guidelines",
    "https://www.golynx.com/file/207703/FY26_annual-budget-book-updated-final.pdf#page=49"
   ],
   [
    "Tampa",
    "El Prado Boulevard signing plan, PDF page 9",
    "https://www.tampa.gov/sites/default/files/bid/docs/24-c-00015-segment-1-plan-2.pdf#page=9"
   ],
   [
    "Hillsborough County",
    "Hillsborough technical manuals",
    "https://hcfl.gov/government/cip-projects-and-resources/publications-and-technical-bulletins/ttm-for-subdivisions-and-site-development"
   ],
   [
    "FDOT District 7",
    "District Seven",
    "https://www.fdot.gov/info/moredot/districts/dist7.shtm"
   ],
   [
    "FDOT District 7",
    "DGN listing",
    "https://www.fdot.gov/design/standardplans/2027/Standard-Plans-FY2026-27CADD%28DGN-CEL%29"
   ],
   [
    "HART",
    "HART GSOP-0010",
    "https://gohart.org/Style%20Library/goHART/pdfs/SOPS/operations_GSOP.pdf#page=199",
    "Access unconfirmed"
   ],
   [
    "FDOT",
    "FY 2026–27 · 522-001",
    "https://fdotwww.blob.core.windows.net/sitefinity/docs/default-source/design/standardplans/2027/idx/522-001.pdf?sfvrsn=a3e039ed_1"
   ],
   [
    "FDOT",
    "FY 2026–27 · 522-002",
    "https://fdotwww.blob.core.windows.net/sitefinity/docs/default-source/design/standardplans/2027/idx/522-002.pdf?sfvrsn=d89fa765_1"
   ],
   [
    "FDOT",
    "FY 2026–27 · 522-003",
    "https://fdotwww.blob.core.windows.net/sitefinity/docs/default-source/design/standardplans/2027/idx/522-003.pdf?sfvrsn=569417ea_1"
   ],
   [
    "FDOT",
    "FY 2026–27 · 700-010",
    "https://fdotwww.blob.core.windows.net/sitefinity/docs/default-source/design/standardplans/2027/idx/700-010.pdf?sfvrsn=f2bf6d_2"
   ],
   [
    "FDOT",
    "FY 2026–27 · 711-001-1 · interim pavement markings",
    "https://fdotwww.blob.core.windows.net/sitefinity/docs/default-source/design/standardplans/2027/interim/711-001-1.pdf?sfvrsn=9bbe57b6_2"
   ],
   [
    "Striping",
    "2018 FDM · express-lane example only · verify 711-001-1",
    "https://www.fdot.gov/docs/default-source/roadway/FDM/2018/2018FDMPart2Complete.pdf#page=115"
   ]
  ],
  "AZ": [
   [
    "Tempe",
    "Tempe engineering standards",
    "https://www.tempe.gov/government/public-works/engineering/standards-details",
    "Access unconfirmed"
   ],
   [
    "Tempe",
    "city criteria, item 35",
    "https://www.tempe.gov/home/showpublisheddocument/108904/639118624155500000#page=49",
    "Access unconfirmed"
   ],
   [
    "Tempe",
    "overlay boundary",
    "https://www.tempe.gov/government/community-development/planning/maps",
    "Access unconfirmed"
   ],
   [
    "MAG",
    "2026 MAG book",
    "https://azmag.gov/Portals/0/Documents/MagContent/2026-MAG-Details-for-Public-Works-Construction.pdf?ver=OnhWKN-iqrurs-yqFJKLRg%3D%3D#page=1",
    "Access unconfirmed"
   ],
   [
    "Phoenix",
    "Phoenix supplement updated March 2026",
    "https://www.phoenix.gov/content/dam/phoenix/cityengineersite/documents/2024%20Supplements%20to%20MAG%202023%20Standard%20Specifications_March%202026%20Update.pdf#page=8"
   ],
   [
    "ADOT",
    "ADOT’s 2026 supplement and references",
    "https://azdot.gov/business/engineering-and-construction/traffic/traffic-engineering-references"
   ],
   [
    "ADOT",
    "ADOT signing and marking drawings",
    "https://azdot.gov/business/engineering-and-construction/traffic/signing-and-marking-standard-sms-drawings"
   ],
   [
    "Valley Metro",
    "Valley Metro",
    "https://drupal.valleymetro.org/about/working-valley-metro/standards"
   ],
   [
    "ADOT",
    "Arizona supplement · 2026 · p2",
    "https://azdot.gov/sites/default/files/2026-02/Arizona-Supplement-MUTCD.pdf#page=2"
   ],
   [
    "Striping",
    "ADOT M-17 · lane drop · 08/2020",
    "https://apps.azdot.gov/files/Traffic/SigningMarking/current/m-17.pdf#page=1"
   ],
   [
    "ADOT",
    "Arizona Supplement to the Manual on Uniform Traffic Control Devices",
    "https://azdot.gov/sites/default/files/2026-02/Arizona-Supplement-MUTCD.pdf"
   ],
   [
    "ADOT",
    "ADOT Temporary Traffic Control Design Guidelines",
    "https://azdot.gov/sites/default/files/2025-05/TempTrafficCtrlDesignGuidelines.pdf"
   ]
  ],
  "ID": [
   [
    "ACHD",
    "ACHD traffic standards",
    "https://www.achdidaho.org/projects/development-resources/traffic-standards",
    "Access unconfirmed"
   ],
   [
    "ITD",
    "ITD HPMS ownership, layer 12",
    "https://gisp.itd.idaho.gov/server/rest/services/GDWarehouse/HPMS/MapServer/12"
   ],
   [
    "ITD",
    "ITD design resources",
    "https://itd.idaho.gov/guide/design-traffic-resources/"
   ],
   [
    "ITD",
    "Idaho MUTCD",
    "https://apps.itd.idaho.gov/Apps/Design/Idaho_MUTCD.pdf#page=80",
    "Access unconfirmed"
   ],
   [
    "ITD",
    "ITD Traffic Manual · printed p. 1, PDF p. 15",
    "https://apps.itd.idaho.gov/apps/manuals/traffic_manual.pdf#page=15"
   ],
   [
    "Boise",
    "Boise downtown study, agency roles",
    "https://www.cityofboise.org/media/5921/downtown-boise-mobility-study.pdf#page=9",
    "Access unconfirmed"
   ],
   [
    "Valley Regional Transit",
    "Valley Regional Transit guidelines",
    "https://www.valleyregionaltransit.org/wp-content/uploads/2021/01/vrt_bus_stop_location_and_transit_amenities_development_guidelines.pdf#page=11"
   ],
   [
    "ACHD",
    "Lane use symbols · sheet 1",
    "https://www.achdidaho.org/home/showpublisheddocument/784/638501747878300000#page=1"
   ],
   [
    "ACHD",
    "Pavement markings · sheet 3",
    "https://www.achdidaho.org/home/showpublisheddocument/784/638501747878300000#page=3"
   ],
   [
    "Striping",
    "ITD 630-1 · broken white · 4 in option",
    "https://apps.itd.idaho.gov/apps/StandardDrawings/630-1_0426.pdf#page=1"
   ],
   [
    "ACHD",
    "Street Name Sign (Mast Arm and Post Mounted) Details",
    "https://www.achdidaho.org/home/showpublisheddocument/2485/639161683022200000"
   ],
   [
    "ACHD",
    "Lane Use Pavement Marking Details",
    "https://www.achdidaho.org/home/showpublisheddocument/2465/639161682989770000"
   ],
   [
    "ACHD",
    "Special Sign Details",
    "https://www.achdidaho.org/home/showpublisheddocument/2471/639161710519470000"
   ]
  ],
  "TX": [
   [
    "Dallas",
    "Dallas D3-1 examples, PDF page 5",
    "https://www.dallascityhall.com/departments/transportation/Documents/TRAFFIC%20SIGNS%20STANDARDS%2012-4-2025%20%28part%201%29%20-%20signed.pdf#page=5"
   ],
   [
    "Dallas",
    "Dallas city manual",
    "https://dallascityhall.com/departments/sustainabledevelopment/land-management/DCH%20Documents/4.%20The%20Street%20Design%20Manual%20of%20the%20city%20of%20Dallas.%20%20%20%28September%202019%29.pdf#page=19",
    "Access unconfirmed"
   ],
   [
    "TxDOT Dallas",
    "TxDOT adoption and archive page",
    "https://www.txdot.gov/business/resources/traffic-design-standards/tmutcd.html"
   ],
   [
    "TxDOT Dallas",
    "TxDOT Dallas District traffic standards",
    "https://www.txdot.gov/about/districts/dallas-district/traffic-design-standards.html"
   ],
   [
    "TxDOT Dallas",
    "TxDOT planning map",
    "https://www.txdot.gov/projects/planning/statewide-planning-map.html"
   ],
   [
    "Dallas County",
    "county subdivision regulations §G",
    "https://www.dallascounty.org/Assets/uploads/docs/duas/Subdivision-Regulations2017-Court-Order-2017-1621.pdf#page=36"
   ],
   [
    "DART",
    "DART’s improvement process",
    "https://www.dart.org/guide/transit-and-use/bus-routes/bus-stop-improvement"
   ],
   [
    "TxDOT",
    "Dallas design standards",
    "https://www.txdot.gov/about/districts/dallas-district/design-standards.html"
   ],
   [
    "TxDOT",
    "Part 3 · 2025 original · check revisions",
    "https://ftp.txdot.gov/pub/txdot-info/trf/tmutcd/2025/3.pdf#page=3"
   ],
   [
    "Striping",
    "Dallas 251-D · Dec 2021 · contract p195",
    "https://ftp.txdot.gov/plans/State-Let-Construction/2025/06%20June/06%20Contract%20Plans/Dallas%200581-01-165.pdf#page=195"
   ],
   [
    "TxDOT Dallas",
    "Horizontal Signing",
    "https://ftp.txdot.gov/pub/txdot-info/dal/specinfo/trfstds/horizontalsigning.pdf"
   ],
   [
    "TxDOT Dallas",
    "Pavement Marking (Shield)",
    "https://ftp.txdot.gov/pub/txdot-info/dal/specinfo/trfstds/horizontalsigning_shield.pdf"
   ],
   [
    "TxDOT Dallas",
    "Contrast Lane Lines",
    "https://ftp.txdot.gov/pub/txdot-info/dal/specinfo/trfstds/pavmarkingscontrastlanelines.pdf"
   ],
   [
    "TxDOT",
    "2025 TMUTCD Revision 1",
    "https://www.txdot.gov/content/dam/docs/division/trf/tmutcd/tmutcd-revision-1-2026-10-12.pdf"
   ],
   [
    "TxDOT",
    "2025 TMUTCD (Effective Jan. 18, 2026)",
    "https://ftp.txdot.gov/pub/txdot-info/trf/tmutcd/2025/2025_tmutcd.pdf"
   ],
   [
    "TxDOT",
    "2011 TMUTCD - Revision 2 (Effective Oct. 9, 2014)",
    "https://ftp.txdot.gov/pub/txdot-info/trf/tmutcd/2011-rev-2/revision-2.pdf"
   ]
  ],
  "UT": [
   [
    "Salt Lake City",
    "Salt Lake City design guidance",
    "https://www.slc.gov/transportation/design-standards/"
   ],
   [
    "UDOT",
    "UDOT’s standards archive",
    "https://connect.udot.utah.gov/business/standards/"
   ],
   [
    "UDOT",
    "Utah MUTCD",
    "https://connect.udot.utah.gov/docs/utah-manual-on-uniform-traffic-control-devices/"
   ],
   [
    "UDOT",
    "UDOT map",
    "https://central.udot.utah.gov/portal/home/index.html"
   ],
   [
    "UTA",
    "UTA BUS-01, PDF page 7",
    "https://www.rideuta.com/-/media/Files/Doing-Business/Design-Info/UTA_Standard_Drawings_Priority_2026.pdf#page=7"
   ],
   [
    "UDOT",
    "2027 Standard Specification and Drawing Books",
    "https://drive.google.com/drive/folders/1tqQ_X1DnD8WaIPiWJXKESWFtUKLfvXhE?usp=drive_link"
   ],
   [
    "UDOT",
    "2027 Drawing Updates",
    "https://drive.google.com/file/d/1AQlYHxXZooTT6jzfuajp-gFcjL-MZIU-/view?usp=drive_link"
   ],
   [
    "UDOT",
    "2026 Standard Specification and Drawing Books",
    "https://drive.google.com/drive/folders/1N9yXr7OJmtYVG3nNtpxoo3vMEP6b0QXi?usp=drive_link"
   ],
   [
    "UDOT",
    "2026 Drawing Updates",
    "https://drive.google.com/file/d/1DV0AiYBxJq07vJivEUW76-Ei0KI0m5Tl/view?usp=drive_link"
   ],
   [
    "UDOT",
    "Standard Highway Signs supplement · SGN",
    "https://connect.udot.utah.gov/docs/utah-standard-highway-signs-supplement-sgn-files/"
   ],
   [
    "UDOT",
    "Pavement marking program",
    "https://connect.udot.utah.gov/public/pavement-markings/"
   ]
  ],
  "DC": [
   [
    "DDOT",
    "DDOT project",
    "https://buspriority.ddot.dc.gov/pages/a9f788c2398f46ba85659809dad85739"
   ],
   [
    "DDOT",
    "DDOT standards portal",
    "https://ddot.dc.gov/page/standards-and-guidelines"
   ],
   [
    "DDOT",
    "DC GIS",
    "https://opendata.dc.gov/"
   ],
   [
    "DDOT",
    "2009 DDOT manual · historical only",
    "https://ddot.dc.gov/sites/default/files/dc/sites/ddot/publication/attachments/ddot_design_and_engineering_manual_04-2009.pdf#page=287"
   ],
   [
    "WMATA",
    "WMATA’s C53 advisory",
    "https://www.wmata.com/ride/alerts-and-advisories/bus-stop-relocation-8th-st-ne-and-c-st.html"
   ],
   [
    "WMATA",
    "current WMATA stop feed documentation",
    "https://www.wmata.com/about/developers/gtfs-enhancements.html"
   ],
   [
    "WMATA",
    "WMATA stop guidelines",
    "https://www.wmata.com/content/dam/wmata-com/migrated-assets/initiatives/plans/upload/wmata-guidelines-design-and-placement-of-transit-stops.pdf#page=34"
   ],
   [
    "DDOT",
    "2024 transportation review guidance",
    "https://ddot.dc.gov/sites/default/files/dc/sites/ddot/CTR%20Guidelines%20-%20May%202024%20Version%202.1%5B71%5D.pdf#page=66"
   ],
   [
    "Striping",
    "L Street cycle track · 2012 project only · dotted white",
    "https://ddot.dc.gov/sites/default/files/dc/sites/ddot/publication/attachments/l_street_cycle_track_final_08-07-2012.pdf#page=3"
   ]
  ]
 },
 "records": {
  "CA01": {
   "note": "Use LADOT for striping and BOE for street details. Irvine 101.4, Riverside 303-5 and San Diego G-15 are municipal. Confirm the actual limits before using a county or regional sheet.",
   "refs": [
    0,
    1,
    7,
    8,
    10,
    11,
    12,
    13
   ]
  },
  "CA02": {
   "note": "Caltrans replaced 2014 Revision 9 on 18 Jan 2026. Treat LA28 separately. Check the adopted Sacramento amendments and both San José title blocks.",
   "refs": [
    36,
    39,
    40,
    1,
    32,
    37,
    22,
    23
   ]
  },
  "CA03": {
   "note": "Long Beach 302 covers bike lanes and 308 covers roadway striping. Exclude 312 from roadway quantities. Stockton’s checklist alone supplies no construction sheet.",
   "refs": [
    4,
    5,
    6,
    12,
    13,
    26,
    28,
    29,
    31,
    35
   ]
  },
  "CA04": {
   "note": "Keep local sign suffixes and dimensions with the issuing agency. Compare each face to its artwork before fabrication.",
   "refs": [
    0,
    36,
    20
   ]
  },
  "CA05": {
   "note": "Long Beach 308 shows solid striping. Measure the continuous length separately from markers and parking lot 312.",
   "refs": [
    38,
    4,
    6
   ]
  },
  "CA06": {
   "note": "Oakland GI-8 uses feet. Check the Appendix F detail against the matching block. Roseville needs its own template.",
   "refs": [
    16,
    17,
    31
   ]
  },
  "CA07": {
   "note": "For the 12 ft offset test use the Caltrans project context. Do not transfer Sacramento widths outside the cited plates.",
   "refs": [
    36,
    32,
    33,
    37
   ]
  },
  "CA08": {
   "note": "Use the operator for the selected market. A design guide cannot establish a stop coordinate.",
   "refs": [
    2,
    9,
    14,
    18,
    24,
    34
   ]
  },
  "WA01": {
   "note": "Tacoma SU-34 and Pierce County Section G are separate authorities. Check any state route agreement with WSDOT.",
   "refs": [
    8,
    9,
    11
   ]
  },
  "WA02": {
   "note": "Washington adopted the 11th edition on 27 Oct 2025. Apply chapter 468-95 WAC and check the applicable municipality.",
   "refs": [
    11,
    14,
    12
   ]
  },
  "WA03": {
   "note": "Seattle 525 is the RRFB plan. Use PDF page 259 for 2026 and page 251 for 2023. The indexed DWG is historical.",
   "refs": [
    0,
    1,
    2
   ]
  },
  "WA04": {
   "note": "Compare the WSDOT fabrication drawing with the federal designation before selecting a local face.",
   "refs": [
    3,
    14
   ]
  },
  "WA05": {
   "note": "WSDOT M-20.10-04 broken line. Check the local companion drawing separately.",
   "refs": [
    13,
    7
   ]
  },
  "WA06": {
   "note": "Use the 2023 original with the 2023 sheet only. The indexed DWG uses inches. Hold the failed DXF.",
   "refs": [
    1,
    2,
    0
   ]
  },
  "WA07": {
   "note": "Consult Washington revisions before using a state method. California taper and sight distance tables are excluded.",
   "refs": [
    11,
    14,
    12
   ]
  },
  "WA08": {
   "note": "Separate Metro, Sound Transit and Pierce Transit. Verify each boarding location on its own service date.",
   "refs": [
    5,
    6,
    10
   ]
  },
  "OR01": {
   "note": "PBOT street details, BES drainage, Beaverton and Washington County have separate scopes. Check ODOT for state facilities.",
   "refs": [
    2,
    6,
    5,
    9,
    7
   ]
  },
  "OR02": {
   "note": "Effective 1 Jun 2026, Oregon uses federal Revision 1, the June supplement and January temporary traffic control handbook. The P-548 report predates its drawing.",
   "refs": [
    7,
    12,
    13,
    8,
    0,
    1
   ]
  },
  "OR03": {
   "note": "Portland lists P-548 Corner Curb Ramp dated 29 Jun 2023 with a report dated 17 Mar 2022. Retain both dates and confirm the report’s applicability.",
   "refs": [
    0,
    1,
    2
   ]
  },
  "OR04": {
   "note": "P-400 controls placement. Check the ODOT supplement separately for the face and lettering.",
   "refs": [
    14,
    12,
    7
   ]
  },
  "OR05": {
   "note": "Compare ODOT TM500B WB with Portland P-434, Lane Lines and Parking. Keep the state pattern separate.",
   "refs": [
    11,
    15
   ]
  },
  "OR06": {
   "note": "SW-302 is BES planter CAD. P-548 is a PBOT PDF. Do not pair the two as a CAD match.",
   "refs": [
    10,
    0,
    6
   ]
  },
  "OR07": {
   "note": "Use the adopted Oregon handbook for temporary traffic control. Do not use the California tables.",
   "refs": [
    7,
    13
   ]
  },
  "OR08": {
   "note": "Check a dated TriMet boarding point against the street owner and independent geometry.",
   "refs": [
    3,
    2
   ]
  },
  "CO01": {
   "note": "CDOT’s Colfax project covers US 40 from Galapago to Colorado Boulevard. Check the present agreement. Denver local streets and unincorporated Boulder County use separate records.",
   "refs": [
    0,
    5,
    1,
    10
   ]
  },
  "CO02": {
   "note": "The traffic manual and M book have different dates. Before 1 Sep 2026 the 2019 book may apply by contract. The 2026 book is mandatory from that bid date.",
   "refs": [
    4,
    2,
    12,
    13,
    15
   ]
  },
  "CO03": {
   "note": "Boulder 2.04b covers cross sections. Compare city and state requirements by bid date without substituting the plan list for a detail.",
   "refs": [
    7,
    8,
    2,
    12,
    13,
    14
   ]
  },
  "CO04": {
   "note": "Trace state S plans to the Colorado supplement and compare Denver DOTI requirements. Withhold unconfirmed artwork.",
   "refs": [
    3,
    4,
    0
   ]
  },
  "CO05": {
   "note": "S-627-1 has a 4 in option. Confirm DOTI striping artwork and contract revision before use.",
   "refs": [
    24,
    0,
    3
   ]
  },
  "CO06": {
   "note": "CDOT lists separate 11×17 and letter PDF and DGN indexes for both editions. These are checklists, not dimensioned plans.",
   "refs": [
    16,
    17,
    18,
    19,
    20,
    21,
    22,
    23
   ]
  },
  "CO07": {
   "note": "Posted duration and loading use govern. Do not infer passenger or freight limits from the statewide book.",
   "refs": [
    9,
    8,
    4
   ]
  },
  "CO08": {
   "note": "Confirm RTD boarding area, road owner, source coordinates and permitted reuse. Treat the 2016 guide as a reference.",
   "refs": [
    6,
    1,
    0
   ]
  },
  "FL01": {
   "note": "FDOT District Five lists Orange County, Florida. District Seven lists Hillsborough. Exclude California Orange County records.",
   "refs": [
    5,
    7,
    12,
    13
   ]
  },
  "FL02": {
   "note": "FDOT cites Rule 14-15.010 and identifies federal Revision 1 as current. Orlando manual p69 and the FDOT plan year are separate.",
   "refs": [
    8,
    0,
    4,
    6
   ]
  },
  "FL03": {
   "note": "Orlando 5A, 5B and 5C are PDF pages 7, 8 and 9. FDOT 522-002 covers detectable warnings and ramps. Sidewalks use 522-001.",
   "refs": [
    1,
    2,
    3,
    17,
    16,
    18,
    6
   ]
  },
  "FL04": {
   "note": "El Prado stations 522+40–528+00 call for R1-1 at 30 × 30 in. Index 700-010 is a single-column support.",
   "refs": [
    11,
    19,
    6
   ]
  },
  "FL05": {
   "note": "Compare El Prado with interim 711-001-1. The older express-lane example cannot establish this project’s pattern.",
   "refs": [
    11,
    20,
    6
   ]
  },
  "FL06": {
   "note": "Check FDOT 700-010 references in the CADD package. A CURBRAMP2.DGN label on Orlando 5A supplies no downloadable member.",
   "refs": [
    14,
    19,
    1
   ]
  },
  "FL07": {
   "note": "Check Florida’s applicable method and both boundaries before enabling a numeric rule.",
   "refs": [
    8,
    6
   ]
  },
  "FL08": {
   "note": "Separate FDOT GIS from LYNX and HART. The budget document alone does not establish stop geometry.",
   "refs": [
    9,
    10,
    15
   ]
  },
  "AZ01": {
   "note": "Check the Tempe Southwest Overlay polygon before applying city criteria. Phoenix and ADOT have distinct requirements.",
   "refs": [
    0,
    2,
    4,
    5
   ]
  },
  "AZ02": {
   "note": "ADOT publishes a 2026 supplement. The MAG 2026 compilation and the year incorporated by a municipality are separate fields.",
   "refs": [
    5,
    10,
    3,
    4,
    1
   ]
  },
  "AZ03": {
   "note": "Item 35 refers to Tempe T-351 and MAG 220-1 Type A. Retain the MAG sheet year of 2021 separately from the book.",
   "refs": [
    1,
    0,
    3,
    4
   ]
  },
  "AZ04": {
   "note": "Match the ADOT SMS designation to city authorization. Do not convert a federal face into a local variant by changing its label.",
   "refs": [
    6,
    10,
    0
   ]
  },
  "AZ05": {
   "note": "Use the M-17 lane-drop example only for its stated scope. Check rotation and lateral offset on the scaled output.",
   "refs": [
    9,
    6
   ]
  },
  "AZ06": {
   "note": "Obtain the issued municipal or MAG drawing before conversion. Confirm drawing units from an independent callout.",
   "refs": [
    3,
    0,
    4
   ]
  },
  "AZ07": {
   "note": "Tempe’s 12 ft aligned joints apply only inside the overlay under the stated joined-curb condition. Leaving either condition removes the value.",
   "refs": [
    1,
    2,
    11
   ]
  },
  "AZ08": {
   "note": "Check the dated Valley Metro stop and the adopted overlay boundary independently.",
   "refs": [
    7,
    2
   ]
  },
  "ID01": {
   "note": "Front and Myrtle require an ITD ownership check. A historical Boise study or ACHD maintenance role cannot establish title.",
   "refs": [
    1,
    5,
    0
   ]
  },
  "ID02": {
   "note": "Separate IDAPA 39.03.41 adoption, Idaho MUTCD modifications and the supporting ITD Traffic Manual · printed p. 1, PDF p. 15.",
   "refs": [
    3,
    4,
    2
   ]
  },
  "ID03": {
   "note": "Use ACHD’s current lane-use details alongside ITD 630-1. Record the issue of each drawing independently.",
   "refs": [
    0,
    11,
    9,
    2
   ]
  },
  "ID04": {
   "note": "ACHD publishes special sign and street-name details. Require matching state and district evidence before local export.",
   "refs": [
    12,
    10,
    3
   ]
  },
  "ID05": {
   "note": "Compare ITD 630-1 with ACHD’s lane-use detail. Symbols and broken lines require separate checks.",
   "refs": [
    9,
    11,
    0
   ]
  },
  "ID06": {
   "note": "ITD drawing sheets and native files require an exact issue and a dependency check before reopening.",
   "refs": [
    2,
    9
   ]
  },
  "ID07": {
   "note": "Withhold unsupported ITD and ACHD values, including imported California defaults.",
   "refs": [
    3,
    4
   ]
  },
  "ID08": {
   "note": "HPMS layer 12 addresses ownership. It cannot locate a Valley Regional Transit stop.",
   "refs": [
    1,
    6
   ]
  },
  "TX01": {
   "note": "Dallas city, Dallas County subdivision regulations and TxDOT Dallas District each require separate jurisdiction evidence.",
   "refs": [
    1,
    5,
    3
   ]
  },
  "TX02": {
   "note": "TMUTCD 2011 Revision 2 was superseded on 18 Jan 2026. The 2025 original was superseded by Revision 1 on 18 Nov 2026.",
   "refs": [
    2,
    13,
    14,
    15
   ]
  },
  "TX03": {
   "note": "Dallas District publishes separate horizontal signing, shield and contrast-line sheets. Compare each against city 251-D and the contract date.",
   "refs": [
    3,
    10,
    11,
    12,
    9,
    1
   ]
  },
  "TX04": {
   "note": "D3-1 city example uses a 9 in finished blank. Full bleed is 9.30 in, an additional 0.30 in overall. Keep the two outlines distinct.",
   "refs": [
    0,
    1,
    3
   ]
  },
  "TX05": {
   "note": "Compare the district contrast-line sheet with Dallas 251-D, Dec 2021. The contract PDF date is not the sheet revision.",
   "refs": [
    12,
    9,
    3
   ]
  },
  "TX06": {
   "note": "Measure the finished face, not the bleed, after reopening. Check INSUNITS and insertion scale.",
   "refs": [
    0,
    3
   ]
  },
  "TX07": {
   "note": "Save a calculation before changing its inputs, issuer, date or state. The project file includes only the current calculation. Check the applicable Texas edition.",
   "refs": [
    2,
    13,
    14,
    15
   ]
  },
  "TX08": {
   "note": "Use the TxDOT planning map for route context. A DART stop needs independent coordinates and permission.",
   "refs": [
    4,
    6
   ]
  },
  "UT01": {
   "note": "Use Salt Lake City or UDOT for roadway authority. UTA infrastructure guidance does not assign road ownership.",
   "refs": [
    0,
    3,
    1
   ]
  },
  "UT02": {
   "note": "Choose the contract year explicitly. UDOT publishes separate book folders and drawing update lists for 2026 and 2027.",
   "refs": [
    1,
    7,
    8,
    5,
    6,
    2
   ]
  },
  "UT03": {
   "note": "Match the named archive member to that year’s update list. UTA BUS-01 applies to off-street stations or turnouts.",
   "refs": [
    7,
    8,
    5,
    6,
    4
   ]
  },
  "UT04": {
   "note": "Check the UDOT SGN source and Utah MUTCD before choosing a state face.",
   "refs": [
    9,
    2
   ]
  },
  "UT05": {
   "note": "No default pattern is supported. Identify the signed drawing, symbol and project units before plotting.",
   "refs": [
    10,
    1
   ]
  },
  "UT06": {
   "note": "Verify DGN working units, resolution, model, attachments and plot scale in the authoring workspace.",
   "refs": [
    1,
    7,
    5
   ]
  },
  "UT07": {
   "note": "Withhold unconfirmed dimensions and unit conversions. Keep UTA exceptions outside roadway checks.",
   "refs": [
    2,
    4
   ]
  },
  "UT08": {
   "note": "Use a UDOT map reference and independent dated UTA stop. Confirm reuse terms before exporting.",
   "refs": [
    3,
    4
   ]
  },
  "DC01": {
   "note": "WMATA’s 26 Aug–26 Oct 2026 notice placed C53 stop 1000904 northbound toward Woodley Park on the far side of C Street NE at 8th Street NE. Confirm current placement separately.",
   "refs": [
    4,
    0,
    2
   ]
  },
  "DC02": {
   "note": "Use the DDOT portal for current standards. Separate 2024 review guidance, historical 2009 material and WMATA criteria.",
   "refs": [
    1,
    7,
    6,
    3
   ]
  },
  "DC03": {
   "note": "Check the District boarding detail against its revision and the curb condition. Separate operator boarding dimensions from through clearance.",
   "refs": [
    1,
    6,
    7
   ]
  },
  "DC04": {
   "note": "A WMATA stop flag supplies transit information. It is not a DDOT regulatory sign.",
   "refs": [
    4,
    6,
    1
   ]
  },
  "DC05": {
   "note": "Confirm restriction limits on the approved plan. The 2012 L Street drawing is unrelated to C53.",
   "refs": [
    0,
    1,
    8
   ]
  },
  "DC06": {
   "note": "Check the District original, model units and plotted dimension after reopening. No matching CAD file is inferred.",
   "refs": [
    1,
    0
   ]
  },
  "DC07": {
   "note": "Check 8 ft perpendicular to the curb and 5 ft parallel as separate boarding dimensions. Equal area does not resolve an axis reversal.",
   "refs": [
    6,
    7
   ]
  },
  "DC08": {
   "note": "The relocation advisory expired 26 Oct 2026. It does not supply a current point, independent GIS confirmation or export rights.",
   "refs": [
    4,
    5,
    2
   ]
  }
 }
};
    return projectData;
  }
  if(path==='/engineering/')window.SDSProjectSources=projectData;
  function loadDetails(){
    if(window.SDSFindDetails)return Promise.resolve();
    if(!detailScript)detailScript=new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.src='/js/issuer-drawings.js?v=66055ad11e4b';
      const fail=()=>{script.remove();detailScript=null;reject(Error('Could not load drawing index'))};
      script.onerror=fail;script.onload=()=>window.SDSFindDetails?resolve():fail();
      document.head.append(script);
    });
    return detailScript;
  }
  function installFinder(host,q,state){
    const node=(tag,text)=>{const el=document.createElement(tag);if(text)el.textContent=text;return el};
    const link=(label,href)=>{
      const a=node('a',label);a.href=href;a.target='_blank';a.rel='noopener noreferrer';return a;
    };
    const box=node('div');box.id='detail-search';box.setAttribute('role','region');box.setAttribute('aria-label','Drawing results');
    const css=node('style');
    css.textContent='#detail-search{font:400 15px/1.5 "Albert Sans",Arial,sans-serif;color:#173837;overflow-wrap:anywhere;min-width:0;margin:8px 0 18px}'+
      '#detail-search .df-tools{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin:8px 0}'+
      '#detail-search button{display:inline-block;width:auto;min-height:36px;margin:0;padding:6px 12px;font-family:inherit;font-size:14px;font-weight:600;background:#fff;color:#06584f;border:1px solid #9ebcb5;border-radius:20px;cursor:pointer}'+
      '#detail-search .df-tools[hidden]{display:none!important}#detail-search button:is(:hover,:focus-visible){background:#d3efe6;border-color:#006457;color:#003f36}'+
      '#detail-search button[aria-pressed=true]{background:#00584f;color:white;border-color:#00584f}#detail-search button[aria-pressed=true]:before{content:"✓ ";}#detail-search button[aria-pressed=true]:hover{background:#003a34}'+
      '#detail-search select:hover{box-shadow:0 0 0 2px #007067}#detail-search a.df-original:hover{background:#00322e!important;box-shadow:0 0 0 2px #00322e}#detail-search :focus-visible{outline:3px solid #007067;outline-offset:2px}'+
      '#detail-search .df-result{padding:16px 8px;display:grid;gap:7px;border-bottom:1px solid #bfd4ce;overflow-wrap:anywhere}'+
      ':is(.fdot-files,.issuer-originals) button{border:1px solid #90afa8;border-radius:8px;background:white;color:#00584f}:is(.fdot-files,.issuer-originals) button:is(:hover,:focus-visible){background:#00584f;color:#fff;border-color:#00584f}:is(.fdot-files,.issuer-originals) button:focus-visible{outline:3px solid #bb5000;outline-offset:3px}'+
      '#detail-search .df-result:focus-within{background:#f0f8f6}#detail-search .df-result .df-main{justify-self:start;padding:3px 6px;margin-left:-6px;border-radius:5px}'+
      '#detail-search a.df-main:is(:hover,:focus-visible){color:#fff;background:#00584f;text-decoration:none}'+
      '#detail-search .df-change{background:#deefe9;color:#00493e;border-radius:4px;padding:3px 7px;justify-self:start;font-weight:700;font-size:14px}'+
      '#detail-search .df-change[data-deleted]{color:#75250b;background:#ffeadb}'+
      '#detail-search a{color:#005c51;text-decoration:underline;text-underline-offset:3px}#detail-search .df-main{font-size:18px;font-weight:750;line-height:1.28}'+
      '#detail-search .df-meta{font-size:13px;font-weight:650;color:#415f5b}#detail-search .df-note{color:#804112}'+
      '#detail-search .df-status{font-weight:650;margin:12px 0 4px}#detail-search [hidden]{display:none!important}'+
      '#detail-start{display:grid;grid-template-columns:minmax(0,3fr) minmax(150px,1fr);gap:12px}#detail-start label{min-width:0}'+
      '#detail-start :is(input,select){width:100%;font-size:16px;background:white;color:#163635;height:48px;padding:0 12px;border:1px solid #799f98;border-radius:7px}'+
      '@media(max-width:650px){#detail-start{grid-template-columns:1fr}#detail-search button{min-height:42px}#detail-search .df-main{font-size:17px}}';
    document.head.append(css);
    const tools=node('div');tools.className='df-tools';
    const status=node('div');status.className='df-status';status.setAttribute('role','status');
    const actions=node('div');actions.className='df-tools';
    const results=node('div'),more=node('button','Show more details');
    more.type='button';more.hidden=true;
    const baseline=node('div');baseline.id='df-baseline';baseline.setAttribute('aria-live','polite');
    box.append(tools,status,actions,baseline,results,more);host.after(box);
    // One query and area selector for issued sheets and full-size files.
    let showFaces=()=>{};
    if(areaPage||signBrowse||['/states/','/guides/','/cad/','/search/','/details/','/engineering/'].includes(path)){
      const rack=node('section');rack.id='sign-faces';rack.setAttribute('aria-label','Full-size sign drawings');
      const header=node('div'),label=node('strong','Full-size sign DWGs'),links=node('div');
      const caption=node('p'),tabs=node('div'),grid=node('div'),next=node('button','More designs');
      header.className='sf-head';links.className='sf-links';grid.className='sf-grid';tabs.className='sf-tabs';
      const root='/downloads/sign-faces/';
      function download(text,file){
        const a=node('a',text);a.href=root+file;a.download=file;return a;
      }
      const pack=download('Download set', 'sign-faces.zip');
      const kit=node('details'),kitLinks=node('div');
      kit.className='sf-kit';kitLinks.className='sf-links';
      kit.append(node('summary','Offline kit, palettes and coverage'),kitLinks);
      kitLinks.append(
        link('Complete offline kit · 84 MB','https://raw.githubusercontent.com/StreetDesignStudio/streetdesignstudio.github.io/main/data/phase123/downloads/SDS-SIGNS-609--sha256-5d1655a3d4b63c1108ad407b5cf357e96f4f799a08e963318d847db24f3ac509.zip'),
        link('AutoCAD palettes · 22 MB','https://raw.githubusercontent.com/StreetDesignStudio/streetdesignstudio.github.io/main/data/phase123/downloads/SDS-signs-palette-609--sha256-09823422e5ad5ee13530a7d2e83e206a37aa8d03089b087f7407c63615aa8fd2.zip'),
        link('Jurisdiction report · PDF','/downloads/sign-kit/SDS-jurisdiction-review-620.pdf'),
        link('Coverage tables · 6 MB','https://raw.githubusercontent.com/StreetDesignStudio/streetdesignstudio.github.io/main/data/phase123/downloads/SDS-coverage-audit-620--sha256-dcc9a9d4a77928caa7f357fb6bd647a83b5ec93f55f4bee75e087760957bbe50.zip'),
        link('Native plots · 29 MB','https://raw.githubusercontent.com/StreetDesignStudio/streetdesignstudio.github.io/main/data/phase123/downloads/SDS-sign-plots-620--sha256-f916b406eb71203c41901d003e6860f1e7788eed058b4cb58082d4a181c6951b.zip'),
        link('QCAD fonts for Linux','/downloads/sign-fonts/SDS-QCAD-fonts.zip'),
        link('Font comparisons · 20 MB','https://raw.githubusercontent.com/StreetDesignStudio/streetdesignstudio.github.io/main/data/phase123/downloads/SDS-ODA-plots--sha256-07e9b1f0305dd6ff83a662a462ae3ddcbfdb75e6b6e6567d84b963fb249d5ac5.zip'),
        link('SHA-256 checks','/downloads/sign-kit/manifest.json'));
      kit.append(node('p','The offline kit includes 609 individual DWGs, 11 partial sheets, palettes and a searchable legend. Check issuer exceptions and plotted lettering before use.'));
      header.append(label,links);rack.append(header,kit,tabs,caption,grid,next);
      links.append(pack,link('File checks',root+'manifest.json'));
      next.type='button';next.hidden=true;
      box.before(rack);
      css.textContent+=
        '#sign-faces{scroll-margin-top:100px;margin:14px 0;padding:16px;background:#f2f7f6;border:1px solid #bbd3cd;border-radius:12px;color:#143e3a;font:400 15px/1.45 "Albert Sans",Arial,sans-serif}'+
        '#sign-faces :is(.sf-head,.sf-tabs,.sf-links,.sf-actions,.df-line){display:flex;align-items:center;gap:7px;flex-wrap:wrap}#sign-faces .sf-head{justify-content:space-between;font-size:18px}'+
        '#sign-faces .sf-kit{border:0;padding:0;margin:8px 0;background:transparent}#sign-faces .sf-kit>summary{width:fit-content;cursor:pointer;color:#005b4d;font-size:15px;font-weight:700;padding:7px 0}#sign-faces .sf-kit>summary:hover,#sign-faces .sf-kit>summary:focus-visible{text-decoration:underline}'+
        '#sign-faces .sf-tabs{margin-top:12px}#sign-faces p{color:#3e5752;margin:9px 0;font:inherit;font-size:14px}'+
        '#sign-faces .sf-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,270px),1fr));gap:10px}'+
        '#sign-faces article{min-width:0;border-radius:9px;border:1px solid #bcd1cb;background:#fff;padding:12px;display:flex;flex-direction:column;gap:8px}'+
        '#sign-faces article:focus-within,#sign-faces article:hover{border-color:#007060;box-shadow:0 2px 7px #004b4222}'+
        '#sign-faces .sf-name{display:flex;gap:12px;align-items:center;flex:1}#sign-faces img{width:64px!important;height:64px!important;object-fit:contain;flex:none}'+
        '#sign-faces .sf-name strong{display:block;color:#003c35}#sign-faces .sf-name span{overflow-wrap:anywhere;font-size:14px}'+
        '#sign-faces :is(a,button,select){cursor:pointer;display:inline-flex;align-items:center;justify-content:center;padding:7px 10px;border-radius:6px;background:#fff;border:1px solid #91b4aa;color:#004d42;min-height:38px;width:auto;max-width:100%;line-height:1.3;font-family:inherit;font-size:14px;font-weight:650;text-decoration:none}'+
        '#sign-faces :is([aria-pressed=true],.sf-primary){background:#00584f;border-color:#00584f;color:#fff}'+
        '#sign-faces :is(a,button,select):is(:hover,:focus-visible){background:#003b35;color:#fff;border-color:#003b35;box-shadow:0 0 0 2px #99d5bd}'+
        '#sign-faces :is(a,button,select):focus-visible{outline:3px solid #bf5100;outline-offset:3px}'+
        '#sign-faces [hidden]{display:none!important}#sign-faces>button{margin-top:10px}#sign-faces .sf-actions a{flex:1}#sign-faces .df-line span:empty{display:none}'+
        '@media(max-width:520px){#sign-faces{padding:10px}#sign-faces :is(a,button,select){min-height:44px}}';
      let mode='',lastArea=null,load;
      const norm=t=>t.toLowerCase().replace(/[^a-z0-9.]/g,'');
      function card(rows){
        const article=node('article'),name=node('div'),text=node('span'),art=node('img');
        const actions=node('div'),size=node('select'),source=node('div'),cart=node('div');
        name.className='sf-name';actions.className='sf-actions';source.className='sf-links';
        const first=rows[0].r;
        size.setAttribute('aria-label','Drawing size for '+first.code+' in inches');
        rows.sort((a,b)=>parseFloat(a.r.sizes[0])-parseFloat(b.r.sizes[0]));
        rows.forEach(({r},i)=>size.add(new Option(r.sizes[0].replace('x',' × ')+' in',i)));
        text.append(node('strong',first.code+' · '+first.agency),document.createTextNode(first.title));
        art.alt='';name.append(art,text);article.append(name,actions,source,cart);
        function select(){
          const row=rows[Number(size.value)],r=row.r,m=r.fullFace;
          art.src='data:image/png;base64,'+m.preview;art.style.transform='rotate('+r.rotation+'deg)';
          const a=download('DWG ↓',m.file);a.className='sf-primary';
          a.setAttribute('aria-label','Download '+r.code+' '+r.sizes[0]+' DWG');
          if(!size.parentNode)actions.append(size);
          actions.querySelector('a')?.remove();actions.append(a);
          source.replaceChildren(link(r.standard?'Source p. '+r.page:'Sheet '+r.page,row.source));
          if(r.standard){
            source.append(link(r.standard.title,r.standard.basis),link('Size table',r.standard.table));
            const note=node('small',r.standard.scope);note.style.flexBasis='100%';source.append(note);
          }
          if(r.binding){
            if(r.binding.references.length)source.append(link('Standard',r.binding.references[0]));
            const note=node('small',r.binding.scope);note.style.flexBasis='100%';source.append(note);
          }
          if(m.book)source.append(link('Issuer book',m.book));
          if(m.note||r.nativeNotice){
            const notice=node('strong',[m.note,r.nativeNotice].filter(Boolean).join(' '));
            notice.style.cssText='color:#8a3900;flex-basis:100%';
            source.prepend(notice);
          }
          if(m.cap)source.append(download('STOP font ↓','SDS-SHS-C60-STOP.ttf'));
          if(m.legends?.length)source.append(download('Sign fonts ↓',r.signFont.file));
          if((m.cap||m.legends?.length)&&!m.note){
            const verify=node('small','Install the sign fonts and check plotted letter heights against the issuer layout.');
            verify.style.flexBasis='100%';source.append(verify);
          }
          if(r.rotation)source.append(node('small','Rotate 90° on insertion'));
          cart.replaceChildren();
          if(signBrowse&&schedule)schedule.controls(cart,row);
          else{
            const url='/signs/cad/?'+new URLSearchParams({area:row.area==='FHWA'?'':row.area,source:r.code})+'#sign-faces';
            const open=node('a','Cart & palette');open.href=url;source.append(open);
          }
        }
        size.onchange=select;select();return article;
      }
      showFaces=async(term,area,id)=>{
        rack.hidden=!(signBrowse||areaPage&&term||path==='/cad/'||location.hash==='#sign-faces'||/\b(?:signs?|[rdws]\d|om\d|stop|chevron|pedestrian|crossroad)/i.test(term));
        if(rack.hidden)return;
        if(area!==lastArea){
          mode='';lastArea=area;grid.replaceChildren();tabs.replaceChildren();next.hidden=true;
          links.replaceChildren(pack,link('File checks',root+'manifest.json'));
        }
        try{
          if(!load)load=loadDetails().then(()=>window.SDSSignSchedule.faces());
          const rows=await load;
          if(id!==epoch)return;
          const words=term.toLowerCase().split(/\s+/).map(norm).filter(x=>x&&!['dwg','sign','signs','cad'].includes(x));
          const groups=new Map();
          // A complete code such as W11-2 must not resolve to W11-20.
          // Match within this area and its shared baseline before choosing a tab.
          const eligible=rows.filter(row=>!area||row.area===area||!areaPage&&row.area==='FHWA');
          const exact=words.length===1&&eligible.some(row=>norm(row.r.code)===words[0]);
          for(const row of eligible){
            if(exact&&norm(row.r.code)!==words[0])continue;
            const r=row.r,key=row.area+' '+r.code+' '+r.title;
            const hay=norm(key+' '+r.agency+' '+r.sizes[0]+' '+(projectData.names[row.area]||'federal'));
            if(!words.every(w=>hay.includes(w)))continue;
            if(!groups.has(key))groups.set(key,[]);
            groups.get(key).push(row);
          }
          const list=[...groups.values()].sort((a,b)=>Number(norm(b[0].r.code)===norm(term))-Number(norm(a[0].r.code)===norm(term))||
            a[0].r.code.localeCompare(b[0].r.code,'en',{numeric:true}));
          const local=list.filter(rows=>rows[0].area!=='FHWA'),fed=list.filter(rows=>rows[0].area==='FHWA');
          if(areaPage&&!list.length){rack.hidden=true;return}
          const active=(mode==='fed'&&fed.length||mode==='local'&&local.length)?mode:(areaPage||local.length?'local':'fed'),visible=active==='local'?local:fed;
          tabs.replaceChildren();grid.replaceChildren();next.hidden=true;
          for(const [value,name,items] of [['local',projectData.names[area]||'Jurisdiction designs',local],['fed','Federal SHS',fed]]){
            if(!items.length&&active!==value)continue;
            const b=node('button',name+' · '+items.length);b.type='button';b.setAttribute('aria-pressed',String(value===active));
            b.onclick=async()=>{mode=value;await showFaces(q.value.trim(),state.value,epoch);tabs.querySelector('[aria-pressed=true]')?.focus()};
            tabs.append(b);
          }
          links.replaceChildren(pack,link('File checks',root+'manifest.json'));
          const sheet=active==='fed'?'FHWA':area;
          if(sheet&&rows.some(r=>r.area===sheet)){
            links.prepend(download(sheet+' sheet ↓',sheet+'-sheet.dwg'));
            links.append(link('Index ZIP ↓','/downloads/sign-index/'+sheet+'.zip'));
            if(sheet==='WA'){
              links.append(link('22-file sheet','https://raw.githubusercontent.com/StreetDesignStudio/streetdesignstudio.github.io/86dbbf674440b7fa5acc8eba6f66b94a4cf0cfdf/public/downloads/sign-faces/WA-sheet.dwg'));
              const notice=node('small','WA sheet · Check the 36-inch W3-401 border before use.');
              notice.style.color='#8a3900';links.append(notice);
            }
            if(sheet==='CO'){
              links.append(link('16-file sheet','https://raw.githubusercontent.com/StreetDesignStudio/streetdesignstudio.github.io/86dbbf674440b7fa5acc8eba6f66b94a4cf0cfdf/public/downloads/sign-faces/CO-sheet.dwg'));
              const notice=node('small','CO sheet · Check W20-50 lettering against the CDOT layout before use.');
              notice.style.color='#8a3900';links.append(notice);
            }
            if(sheet!=='FHWA')links.append(link('Previous sheet','https://raw.githubusercontent.com/StreetDesignStudio/streetdesignstudio.github.io/e04aabeb17c91d3c20ff72a662c8f04a038db871/public/downloads/sign-faces/'+sheet+'-sheet.dwg'));
          }
          if(rows.some(r=>r.area===sheet&&r.r.fullFace.legends?.length)){
            links.append(download('Sheet fonts ↓','SDS-Issuer-fonts.zip'));
            const profile=link('ODA font supplement ↓','/downloads/sign-fonts/SDS-ODA-fonts.zip');
            profile.title='Optional for ODA 27.12. Use with the standard fonts in a separate profile. See README for remaining differences.';
            links.append(profile);
          }
          if(rows.some(r=>r.area===sheet&&r.r.fullFace.cap))links.append(download('Sheet font ↓','SDS-SHS-C60-STOP.ttf'));
          const scope=active==='fed'?'Federal baseline only. Check jurisdiction exceptions. ':
            (area==='DC'?'Shared SHS drawings. ':'Issuer drawings and shared standards. ');
          caption.textContent=(visible.length?scope:'No matching full-size DWG here. Check the issuer results below. ')+
            'Inches · center origin · native plot review pending.'+(visible.some(group=>group[0].r.fullFace.cap)?' Install the supplied font before opening STOP files.':'');
          let i=0;
          function append(){
            const end=Math.min(i+6,visible.length);
            while(i<end)grid.append(card(visible[i++]));
            next.hidden=i===visible.length;
          }
          next.onclick=()=>{const first=i;append();grid.children[first]?.querySelector('select')?.focus()};
          append();
          if(id===1&&location.hash==='#sign-faces')requestAnimationFrame(()=>rack.scrollIntoView());
        }catch(error){
          if(id!==epoch)return;
          load=null;grid.replaceChildren();tabs.replaceChildren();next.hidden=true;
          caption.textContent='Individual drawings could not load. Download the set or retry.';
          const retry=node('button','Retry');retry.type='button';retry.onclick=()=>showFaces(q.value.trim(),state.value,epoch);tabs.append(retry);
        }
      };
    }
    const markerRoot='/downloads/sign-markers/';
    function markerLink(code,size,label){
      const name=code+(code.startsWith('OM3-')?'-'+size:'');
      const a=link(label,markerRoot+name+'.dwg');
      a.className='sds-dwg-file';a.download=name+'.dwg';a.removeAttribute('target');
      return a;
    }
    const stockMarkers={
      'OM1-1':'Yellow reflectors on yellow', 'OM1-2':'Yellow reflectors on black', 'OM1-3':'Solid yellow',
      'OM2-1V':'Yellow reflectors on white', 'OM2-2V':'Solid yellow',
      'OM4-1':'Red reflectors on red','OM4-2':'Red reflectors on black','OM4-3':'Solid red'
    };
    function markerFiles(host,code,tx=false){
      const set=node('div');set.className='sds-dwg-links';
      if(Object.hasOwn(stockMarkers,code)){
        const size=code.startsWith('OM2-')?'6 × 12':'18 × 18';
        set.append(markerLink(code,0,code+' · '+size+' in DWG'));
      }else if(!tx&&['OM3-C','OM3-R','OM3-L'].includes(code)){
        for(const width of [6,12])set.append(markerLink(code,width,code+' · '+width+' × '+3*width+' in DWG'));
      }
      if(set.childElementCount){
        host.append(set,node('small',tx?'SDS · Texas nominal dimensions. Confirm local use and the native plot.':'SDS · FHWA dimensions. Native plot review pending.'));
      }
    }
    if(signBrowse||path==='/cad/'){
      const panel=node('details');panel.id='object-markers';
      const title=node('summary','Object marker DWGs · 14 drawings and 2 sheets');
      panel.append(title,node('p','Download original SDS geometry at full size in inches. The Texas sheet excludes the striped designs. Federal stripe widths differ. Native insertion and plot checks are pending.'));
      const group=node('div');group.className='sds-dwg-links';
      const all=link('Download all · ZIP',markerRoot+'markers.zip');all.className='sds-dwg-file';all.download='markers.zip';
      group.append(all,markerLink('fhwa-markers',0,'Federal · 14 designs'),markerLink('tx-markers',0,'Texas · 8 designs'),link('File checks and sources',markerRoot+'manifest.json'));
      panel.append(group);
      const grid=node('div');grid.className='sds-dwg-grid';
      for(const [code,title] of Object.entries(stockMarkers)){
        const item=node('div');item.append(node('div',title));
        item.append(markerLink(code,0,code+(code.startsWith('OM2-')?' · 6 × 12':' · 18 × 18')+' in DWG'));grid.append(item);
      }
      for(const [hand,label] of [['L','Left'],['C','Center'],['R','Right']]){
        const item=node('div');item.append(node('div',label+' stripes · federal only'));
        for(const width of [6,12])item.append(markerLink('OM3-'+hand,width,'OM3-'+hand+' · '+width+' × '+3*width+' in DWG'));
        grid.append(item);
      }
      panel.append(grid);
      panel.open=location.hash==='#object-markers';
      box.before(panel);
      if(signBrowse){
        // Build the row in the card that owns the file. Hash navigation may
        // happen before the reader finishes loading or after a history change.
        const showMarkerList=()=>{
          if(location.hash==='#object-markers'){
            panel.open=true;
            requestAnimationFrame(()=>panel.scrollIntoView({block:'start'}));
          }
        };
        showMarkerList();
        addEventListener('hashchange',showMarkerList);
        let attaching=false;
        const attach=async()=>{
          if(attaching||grid.querySelector('.sds-marker-choice'))return;
          attaching=true;
          try{
            await loadDetails();
            if(!schedule)throw Error('Sign cart unavailable.');
            const additions=[];
            const cards=new Map(Array.from(grid.querySelectorAll('a[download]'),a=>[a.download,a.parentElement]));
            for(const row of window.SDSSignSchedule.sharedMarkers()){
              const item=cards.get(row.r.markerFile.split('/').pop());
              if(!item)throw Error('Check the marker download list.');
              const part=node('div');part.className='sds-marker-choice';
              const size=row.r.sizes[0].replace('x',' × ');
              const label=row.r.code+' · '+size+' in'+(row.r.markerTurn?' · turn 90°':'');
              part.append(link('FHWA · '+label,row.source));
              schedule.controls(part,row);
              const button=part.querySelector('button');
              button.textContent='+ Add';
              button.setAttribute('aria-label','Add FHWA '+label+' to schedule');
              additions.push([item,part]);
            }
            for(const [item,part] of additions)item.append(part);
            panel.querySelector('[data-marker-error]')?.remove();
          }catch(error){
            if(!panel.querySelector('[data-marker-error]')){
              const notice=node('small',error.message+' Reopen the list to retry.');
              notice.dataset.markerError='';panel.append(notice);
            }
          }finally{attaching=false}
        };
        panel.addEventListener('toggle',()=>{if(panel.open)attach()});
        if(panel.open)queueMicrotask(attach);
      }

    }
    css.textContent+='#object-markers{margin:12px 0;padding:0 15px;background:#f3f8f7;color:#143d38;border:1px solid #accbc2;border-radius:10px;min-width:0}#object-markers summary{font-size:15px;line-height:1.45;font-weight:700;cursor:pointer;padding:14px 0;color:#00564d}#object-markers summary:is(:hover,:focus-visible){text-decoration:underline;color:#03352f}.sds-dwg-links,.sds-dwg-grid{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:10px 0}.sds-dwg-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(208px,100%),1fr));align-items:start}.sds-dwg-grid>div{border-top:1px solid #c0d6d0;padding:10px 0;font-size:14px}body a.sds-dwg-file{display:inline-flex;align-items:center;justify-content:center;background:#006056!important;color:white!important;min-height:40px;max-width:100%;padding:8px 12px;border-radius:7px;margin:4px 4px 4px 0;font-size:14px;font-weight:700;text-decoration:none!important}body a.sds-dwg-file:is(:hover,:focus-visible){background:#003831!important;color:white!important;box-shadow:0 0 0 2px #003831;text-decoration:underline!important}body a.sds-dwg-file:focus-visible{outline:3px solid #c77700;outline-offset:3px}';
    css.textContent+='#object-markers .sds-marker-choice{margin-top:8px;font-size:13px}#object-markers .df-line{display:flex;flex-wrap:wrap;align-items:center;gap:6px}#object-markers .sds-marker-choice{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px}#object-markers .df-line button{min-height:36px;border:1px solid #006056;border-radius:7px;padding:6px 10px;background:white;color:#00584f;cursor:pointer}#object-markers .df-line button:is(:hover,:focus-visible){background:#00584f;color:white}';
    function showSizes(rows){
      if(!rows.length)return;
      const group=node('details');group.className='df-sizes';
      group.append(node('summary','Federal sizes in inches · '+rows.length+' table '+(rows.length===1?'row':'rows')));
      group.append(node('p','MUTCD 11th Edition, Revision 1 · December 2025. Check the application and notes. A dash means no size listed in that cell.'));
      for(const r of rows){
        const entry=node('div');entry.style.padding='8px 0';
        entry.append(node('strong',r.issued+' · '+r.title),node('div',r.table+' · § '+r.section));
        for(const [column,cell] of r.values)
          entry.append(node('div',column+' · '+cell.replaceAll(' x ',' × ')));
        if(r.note)entry.append(node('div',r.note));
        const links=node('div');links.className='df-tools';
        links.append(link('Table p. '+r.number,r.source));
        if(r.notesPage!==r.source)links.append(link('Table notes',r.notesPage));
        entry.append(links);group.append(entry);
      }
      baseline.append(group);
    }
    function letteringCheck(item){
      const panel=node('details');
      panel.className='df-letters';panel.append(node('summary','Check STOP sizes and lettering'));
      const area=node('div');area.setAttribute('aria-live','polite');
      panel.append(area);item.append(panel);
      panel.ontoggle=async()=>{
        if(!panel.open||area.childElementCount)return;
        area.textContent='Checking FHWA dimensions…';
        try{
          const rows=await window.SDSStopDimensions();
          const picker=node('select');picker.setAttribute('aria-label','Federal STOP size');
          for(const row of rows)picker.add(new Option(row.side+' × '+row.side+' in',String(row.side)));
          picker.value='30';
          const output=node('div');
          const describe=()=>{
            const {border,margin,cap,offset,half,edge,measures,dimensions}=rows[picker.selectedIndex];
            const inches=x=>Number(x.toFixed(4))+' in';
            output.replaceChildren(
              node('p','Border '+inches(border)+' · edge '+inches(edge)+' · top and bottom clearance '+inches(margin)+'.'),
              node('p','Series C · cap height '+inches(cap)+' · top of word '+inches(offset)+' above center. Reduce spacing by 40%.'),
              node('strong','Word width '+inches(measures.width)+' · '+inches(half)+' each side of center')
            );
            const table=node('table');table.style.cssText='width:100%;font-size:14px;text-align:left';
            const header=table.createTHead().insertRow();
            for(const label of ['Letter','Left edge','Width','Gap before'])header.append(node('th',label));
            const body=table.createTBody();
            for(const letter of measures.glyphs){
              const row=body.insertRow();
              for(const value of [letter.character,...[letter.x,letter.width,letter.gap].map(x=>String(+x.toFixed(4)))])
                row.insertCell().textContent=value;
            }
            const sources=node('div');sources.className='df-tools';
            sources.append(link('Series C spacing table',measures.source),link('A–G definitions',dimensions));
            output.append(node('div','Inches from the start of the word'),table,sources,
              node('p','These are federal dimensions. Confirm the local size, sign font and plotted output separately.'));
          };
          picker.onchange=describe;area.replaceChildren(picker,output);describe();
        }catch{area.textContent='Lettering data unavailable. Close and reopen to retry.'}
      };
    }
    let epoch=0,timer,hits=[],shown=0;
    const filters=node('div');filters.className='df-tools';filters.hidden=true;
    const makeFilter=(label,key)=>{
      const field=node('select');
      field.setAttribute('aria-label',label);
      field.dataset.filter=key;
      field.style.cssText='max-width:100%;min-width:0;width:auto;flex:1 1 175px;color:#173837;background:#fff;border:1px solid #799f98;padding:8px;border-radius:6px;font:inherit;font-size:16px';
      filters.append(field);
      return field;
    };
    const agency=makeFilter('Filter results by agency','agency');
    const kind=makeFilter('Filter results by type','type');
    const fileFilter=makeFilter('Filter by original file','file');
    const sizeFilter=makeFilter('Filter by listed size in inches','size');
    const sizeText=v=>v.replace('VARx','variable × ').replace(/(\d)x(?=\d)/,'$1 × ')+' in';
    function choicesFor(field,rows,list,label){
      const chosen=field.value,counts=new Map();
      for(const {row} of rows)for(const key of new Set(list(row)))counts.set(key,(counts.get(key)||0)+1);
      field.replaceChildren(new Option(label,''));
      for(const [key,count] of [...counts].sort(([a],[b])=>a.localeCompare(b,'en',{numeric:true})))
        field.add(new Option((field===sizeFilter?sizeText(key):key)+' ('+count+')',key));
      field.hidden=!counts.size;
      if(counts.has(chosen))field.value=chosen;
    }
    if(signBrowse)fileFilter.style.display='none';
    const fileButtons=node('div');
    fileButtons.className='df-tools';fileButtons.hidden=true;
    fileButtons.setAttribute('role','group');
    fileButtons.setAttribute('aria-label','Original agency files');
    results.before(fileButtons,filters);
    function offerFiles(){
      fileButtons.replaceChildren();fileButtons.hidden=true;
      if(!signBrowse||fileFilter.hidden||fileFilter.options.length<2)return;
      fileButtons.hidden=false;
      for(const option of fileFilter.options){
        const name=option.value?option.textContent:'All records';
        const choice=button(fileButtons,name,()=>{
          fileFilter.value=option.value;
          fileFilter.dispatchEvent(new Event('change'));
          [...fileButtons.children].find(b=>b.dataset.format===option.value)?.focus({preventScroll:true});
        });
        choice.dataset.format=option.value;
        choice.setAttribute('aria-pressed',String(option.selected));
      }
    }
    const persist=path==='/engineering/';
    const start=persist?new URL(location.href).searchParams:null;
    let requestedAgency=start?.get('detailAgency')||'',requestedKind=start?.get('detailType')||'';
    function rememberFilters(){
      if(!persist)return;
      const url=new URL(location.href);
      for(const [key,value] of [['detailAgency',agency.value],['detailType',kind.value]]){
        if(value)url.searchParams.set(key,value);else url.searchParams.delete(key);
      }
      history.replaceState(history.state,'',url);
    }
    function options(field,rows,key,label,selected){
      const counts=new Map();
      for(const {row:{r}} of rows)if(r[key])counts.set(r[key],(counts.get(r[key])||0)+1);
      field.replaceChildren(new Option(label+' ('+rows.length+')',''));
      for(const [name,n] of [...counts].sort(([a],[b])=>a.localeCompare(b)))field.add(new Option(name+' ('+n+')',name));
      field.value=counts.size>1&&counts.has(selected)?selected:'';
      field.hidden=counts.size<=1;
    }
    function refine(reply){
      const all=reply.hits;
      const redraw=()=>{
        const subset=all.filter(({row:{r}})=>!agency.value||r.agency===agency.value);
        options(kind,subset,'category','All types',kind.value||requestedKind);
        requestedKind='';
        const typed=subset.filter(({row:{r}})=>!kind.value||r.category===kind.value);
        choicesFor(fileFilter,typed,row=>row.asset?[row.asset.format]:[],'All records · filter by file');
        offerFiles();
        const files=typed.filter(({row})=>!fileFilter.value||row.asset?.format===fileFilter.value);
        choicesFor(sizeFilter,files,row=>row.r.sizes||[],'All listed sizes');
        hits=files.filter(({row})=>!sizeFilter.value||row.r.sizes?.includes(sizeFilter.value));
        filters.hidden=(all.length<=10||(kind.hidden&&agency.hidden))&&(fileFilter.hidden&&sizeFilter.hidden||all.length<2);
        results.replaceChildren();shown=0;
        status.textContent=all.length?((agency.value||kind.value||fileFilter.value||sizeFilter.value)?hits.length+' of '+all.length:all.length)+' matching '+(all.length===1?'record':'records')+' · Open a title to see the source.':
          'No matching detail. Try a shorter phrase or the drawing number.';
        if(signBrowse&&!reply.missing.length&&!all.length)status.textContent='No indexed sign for this search. Try a code or choose another jurisdiction.';
        if(reply.notice)status.textContent+=' '+reply.notice;
        if(reply.missing.length)status.textContent+=' Index unavailable for '+reply.missing.join(', ')+'.';
        rememberFilters();render();
      };
      options(agency,all,'agency','All agencies',all.length>10?requestedAgency:'');
      requestedAgency='';
      if(all.length<=10)requestedKind='';
      agency.onchange=()=>{kind.value='';redraw()};
      kind.onchange=fileFilter.onchange=sizeFilter.onchange=redraw;
      redraw();
    }
    function inspectResult(item,r){
      window.SDSIssuerFiles.original(item,r);
      if(r.archive){window.SDSIssuerFiles.mount(item,r);return}
      if(!r.schedule)return;
      const panel=node('details');
      panel.style.cssText='min-width:0;max-width:100%';
      const summary=node('summary','Show drawing dimensions');
      summary.style.cssText='cursor:pointer;font-weight:650;color:#06584f';
      panel.append(summary);
      if(r.schedule){
        for(const table of r.schedule.tables){
          const frame=node('div');frame.tabIndex=0;frame.style.overflowX='auto';
          const grid=node('table');
          grid.setAttribute('aria-label',r.code+' drawing dimensions');
          const header=grid.createTHead().insertRow();
          for(const name of table.columns){const th=node('th',name);th.scope='col';header.append(th)}
          const body=grid.createTBody();
          for(const values of table.values){
            const tr=body.insertRow();
            for(const value of values){const cell=tr.insertCell();cell.textContent=value;cell.style.cssText='white-space:nowrap;padding:4px 8px;border-bottom:1px solid #bfd4ce'}
          }
          frame.append(grid);panel.append(frame);
        }
        for(const note of [...r.schedule.notes,...r.schedule.colors])if(note)panel.append(node('div',note));
        panel.append(node('small','Compare lettered dimensions with the original before use.'));
      }
      item.append(panel);
    }

    function button(parent,label,fn){
      const b=node('button',label);b.type='button';b.onclick=fn;parent.append(b);return b;
    }
    function search(value){q.value=value;q.dispatchEvent(new Event('input',{bubbles:true}));q.focus()}
    const examples={"CA":["Curb ramps","Crosswalks","Bike lanes","Bus stops","Drainage","Stop sign location"],
      "WA":["Curb ramps","Crosswalks","Bike lanes","Bus stops","Drainage","Stop signs"],
      "OR":["Curb ramps","Crosswalks","Bike lanes","Bus stops","Drainage","Stop signs"],
      "CO":["Speed limit","Wildlife","Denver","Boulder","Fines double","Trucks"],
      "FL":["Curb ramps","Crosswalks","El Prado","Sign supports","School bus","Stop signs"],
      "AZ":["Crosswalks","Bike lanes","Lane drop","Speed limit","No parking","Stop signs"],
      "ID":["Lane use","Truck definition","Lane control","Yield","R12-501","Authorized vehicles"],
      "TX":["Bike lanes","Dallas street name","OM3-L","Speed limit","No parking","Stop signs"],
      "UT":["SN 12","School buses","Street name","Speed limit","Scenic byway","Route shield"],
      "DC":["Bus boarding island","Metrobus flag","Bike lanes","Crosswalks","Loading zone","Stop signs"]};
    let displayedArea;
    function suggest(area){
      if(displayedArea===area)return;
      displayedArea=area;tools.replaceChildren();
      const localSigns={"CO":["Fines double","Wildlife","Parking","Trucks","Down arrow","Sign borders"],"ID":["Truck definition","Yield","Weigh station","Chains required","Parking","Lane control"],"DC":["Two-stage","Stop","Bicycle lane","Pedestrian signal","Contraflow","Turn box"],"FL":["Orlando street name","Parking","Crosswalk","Bicycle","Speed limit","Transit"]};
      const labels=signBrowse?(localSigns[area]||['Stop','Yield','Speed limit','Parking','School','Bicycle']):Object.hasOwn(examples,area)?examples[area]:['Curb ramps','Crosswalks','Bike lanes','Bus stops','Drainage','Stop signs'];
      for(const label of labels)button(tools,label,()=>search(label));
    }
    const render=()=>{
      const end=Math.min(shown+10,hits.length);
      for(;shown<end;shown++){
        const {r,area,warning,inactive,source,codes,codeKeys,asset}=hits[shown].row;
        const item=node('div');item.className='df-result';item.style.gridTemplateColumns='minmax(0,1fr)';item.dataset.area=area;
        const label=[r.code,r.title].filter(Boolean).join(' · ');
        const meta=node('div',[r.agency,projectData.names[area],r.category,r.edition,
          r.sheet,r.page?'PDF p. '+r.page:''].filter(Boolean).join(' · '));meta.className='df-meta';
        const primary=source?link(label,source):node('strong',label);primary.className='df-main';
        if(source&&r.pdf===source)primary.dataset.pdfPreview='';
        if(r.change&&r.bookYear){
          const flag=node('span',r.bookYear+' · '+r.change);
          flag.className='df-change';
          if(r.change==='Deleted')flag.dataset.deleted='';
          item.append(flag);
          meta.textContent=[r.agency,'Change list','PDF p. '+r.page].join(' · ');
        }
        item.append(meta,primary);
        if(asset){
          const file=link((asset.format==='SignCAD (SGN)'?'Try ADOT ':'Open original ')+asset.format,asset.url);
          file.className='df-original';
          file.style.cssText='justify-self:start;display:inline-block;padding:8px 12px;border-radius:7px;color:white;background:#00584f;font-weight:700';
          item.append(file);
          const note=node('div',[asset.version,asset.units,...asset.warnings||[],
            'Issuer file. Check applicability, native compatibility and rights before use.'].filter(Boolean).join(' · '));
          note.className='df-note';item.append(note);
        }
        if(r.sizes?.length)item.append(node('div','Listed dimensions · '+[...new Set(r.sizes)].map(sizeText).join(' / ')));
        if(r.detail)item.append(node('div',r.detail));
        inspectResult(item,r);
        if(warning||inactive){const alert=node('div',warning||'Historical record. Confirm the applicable revision.');alert.className='df-note';item.append(alert)}
        const links=node('div');links.className='df-tools';
        if(r.sourceUrl&&r.sourceUrl!==source&&/^https:\/\//.test(r.sourceUrl))links.append(link('Agency index',r.sourceUrl));
        if(r.chapter)links.append(link('Dimension source',r.chapter));
        for(const extra of r.sourceLinks||[])if(extra.url!==asset?.url&&/^https:\/\//.test(extra.url))links.append(link(extra.label,extra.url));
        const exact=codes[codeKeys.indexOf(q.value.toLowerCase().replace(/[^a-z0-9]/g,''))];
        if((exact||r.commodity||codes.length===1)&&r.code&&['Sign drawing','Commodity','Archive member'].includes(r.category)){
          const query=new URLSearchParams({area,drawingArea:area,drawingCode:exact||r.commodity||codes[0]});
          links.append(link('View sizes and revisions','/signs/cad/?'+query+'#pj-drawings'));
        }
        if(r.sdsFile){const dwg=link('Original SDS DWG',r.sdsFile);dwg.download='';links.append(dwg)}
        if(r.markerFile){const a=link(r.markerTurn?'Vertical DWG · turn 90°':'SDS marker DWG',r.markerFile);a.className='sds-dwg-file';a.download='';links.append(a)}
        if(links.childElementCount)item.append(links);
        if(signBrowse&&schedule)schedule.controls(item,hits[shown].row,sizeFilter.value);
        results.append(item);
      }
      more.hidden=shown===hits.length;
    };
    more.onclick=()=>{const first=shown;render();results.children[first]?.querySelector('a')?.focus()};
    function update(){
      const id=++epoch,term=q.value.trim(),area=state.value;
      showFaces(term,area,id);
      baseline.replaceChildren();suggest(area);clearTimeout(timer);more.hidden=true;results.replaceChildren();actions.replaceChildren();status.textContent='';
      fileButtons.replaceChildren();fileButtons.hidden=true;
      hits=[];shown=0;filters.hidden=true;agency.replaceChildren();kind.replaceChildren();fileFilter.replaceChildren();sizeFilter.replaceChildren();
      if(id>1||!term){requestedAgency=requestedKind='';rememberFilters()}
      if(!term&&!(signBrowse&&area))return;
      const compare=button(actions,'Check federal signs',async()=>{
        compare.disabled=true;
        baseline.textContent='Checking FHWA releases…';
        try{
          await loadDetails();
          const [rows,tableRows]=await Promise.all([window.SDSFederalSigns(term),window.SDSFederalSizes(term).catch(()=>null)]);
          if(id!==epoch)return;
          baseline.replaceChildren(node('strong','Federal signs · separate from local results'));
          baseline.append(node('div',rows.length?rows.length+' FHWA release entries. Check local exceptions and effective dates.':'No match in these release tables. Check the earlier editions, supplements and local exceptions.'));
          baseline.append(link('FHWA edition guide','https://mutcd.fhwa.dot.gov/kno-shs_2024.htm'));
          if(tableRows)showSizes(tableRows);else baseline.append(node('div','Size tables unavailable. Check the MUTCD original.'));
          let count=0;
          const next=node('button','More federal signs');next.type='button';
          const draw=()=>{
            const end=Math.min(count+10,rows.length);next.remove();
            for(;count<end;count++){
              const r=rows[count],item=node('div');item.className='df-federal';item.style.padding='10px 0';
              item.append(node('strong',r.code+' · '+r.title));
              item.append(node('div',[r.group,r.notes,r.date?'Issued '+r.date:''].filter(Boolean).join(' · ')));
              if(!r.discontinued)markerFiles(item,r.code);
              if(r.code==='R1-1'&&!r.discontinued)letteringCheck(item);
              if(r.dimensionGuide)item.append(link('Dimension definitions',r.dimensionGuide));
              if(r.callout)item.append(node('div',r.callout));
              if(r.schedule){
                for(const row of r.schedule.tables[0].values){
                  const line=node('div');
                  line.style.cssText='padding:6px 0;border-bottom:1px solid #bfd4ce';
                  line.append(node('strong',row[0]+' × '+row[1]+' in'),
                    document.createTextNode(' · '+row[7]+' in black stripe · '+row[8]+' in gap · '+row[9]+' in corner radius'));
                  item.append(line);
                }
                inspectResult(item,r);
              }
              if(r.pdf){
                if(r.pages.length){
                  const pages=node('div');pages.className='df-tools';
                  for(const page of r.pages)pages.append(link('FHWA release '+r.release+' · PDF p. '+page,r.pdf+'#page='+page));
                  item.append(pages);
                }else{
                  item.append(link('No verified page · inspect FHWA release '+r.release+' book',r.pdf));
                }
              }
              item.append(link('Check designation history',r.register));
              baseline.append(item);
            }
            if(count<rows.length)baseline.append(next);else next.remove();
          };
          next.onclick=draw;draw();
        }catch{
          if(id!==epoch)return;
          baseline.textContent='Federal index unavailable. Retry the federal check.';
          compare.disabled=false;
        }
      });
      if(!term||(path==='/engineering/'&&!/\b(?:signs?|stop|parking|speed|[a-z]{1,3}\d)/i.test(term)))compare.remove();
      if(term)button(actions,'Clear search',()=>search(''));
      if(area)button(actions,'Search all areas',()=>{state.value='';state.dispatchEvent(new Event('change',{bubbles:true}))});
      status.textContent='Finding details…';
      timer=setTimeout(async()=>{
        try{
          await loadDetails();
          if(id!==epoch)return;
          const reply=await window.SDSFindDetails(projectData,area,term,signBrowse);
          if(id!==epoch)return;
          if(reply.missing.length)button(actions,'Retry missing sources',update);
          refine(reply);
        }catch{
          if(id!==epoch)return;
          status.textContent='Could not load the drawing index.';
          button(actions,'Try again',update);
        }
      },140);
    }
    q.addEventListener('input',update);state.addEventListener('change',update);
    q.addEventListener('keydown',e=>{
      if(e.key==='Enter'){e.preventDefault();results.querySelector('.df-main[href]')?.focus()}
    });
    update();return update;
  }

  function standaloneDetails(){
    if(path==='/agency/'){
      const q=$('#q'),state=$('#state');
      if(!q||!state)return;
      const show=installFinder(q.closest('.row'),q,state);
      const observer=new MutationObserver(()=>{show();observer.disconnect()});
      if(!state.options[1])observer.observe(state,{childList:true});
      return;
    }
    const host=$('#detail-start'),q=$('#detail-query'),state=$('#detail-area');
    if(!host||!q||!state)return;
    for(const [code,name] of Object.entries(projectData.names).sort((a,b)=>a[1].localeCompare(b[1])))state.add(new Option(name,code));
    q.value=params.get('detail')||'';
    const area=params.get('area')||params.get('check')?.slice(0,2);
    if(Object.hasOwn(projectData.names,area))state.value=area;
    // Legacy bookmarks carry only a search area. The finder has no project workflow.
    if(!$('#project-review')&&!q.value&&params.get('city'))q.value=params.get('city').replaceAll('-',' ');
    if(!$('#project-review')){
      const url=new URL(location.href);
      for(const key of ['check','run','issuer','city','date'])url.searchParams.delete(key);
      if(state.value)url.searchParams.set('area',state.value);
      if(q.value)url.searchParams.set('detail',q.value);
      history.replaceState(history.state,'',url);
    }
    function remember(){
      const url=new URL(location.href);
      for(const [key,value] of [['detail',q.value.trim()],['area',state.value||(url.searchParams.has('check')?'all':'')]]){
        if(value)url.searchParams.set(key,value);else url.searchParams.delete(key);
      }
      history.replaceState(history.state,'',url);
    }
    q.addEventListener('input',remember);state.addEventListener('change',remember);
    installFinder(host,q,state);
  }
  function addProjectLibrary(){
    if(path==='/agency/'||path==='/engineering/')return standaloneDetails();
    const home=path==='/',west=path==='/guides/'&&on('west');
    const topic=areaPage?2:({'/guides/':2,'/states/':2,'/regions/':1,'/details/':3,'/topics/':3,'/markings/':5,'/signs/':4,'/cad/':6,'/transit/':8,'/search/':0,'/markings/cad/':5,'/signs/cad/':4,'/cad/tool-palettes/':4,'/mutcd/':2,'/ca-mutcd/':2,'/wa-mutcd/':2,'/or-mutcd/':2})[path];
    if(home){
      const band=$('#library-home [aria-label="Project tools"]');
      if(band){
        const form=$('#library-home form');
        form.action='/engineering/';
        const field=form.querySelector('input[type=search]');
        field.name='detail';field.placeholder='Try curb ramp, bus stop or R1-1';
        field.setAttribute('aria-label','Find a drawing or sign');
        const select=document.createElement('select');
        select.name='area';select.setAttribute('aria-label','Search jurisdiction');
        select.add(new Option('All jurisdictions',''));
        const cards=[...document.querySelectorAll('#library-home .lib-state')];
        for(const [code,label] of Object.entries(projectData.names).sort((a,b)=>a[1].localeCompare(b[1])))select.add(new Option(label,code));
        form.prepend(select);
        // A sign code goes straight to the same size-aware finder as the Signs page.
        form.addEventListener('submit',()=>{
          const sign=/^(?:(?:r|w|s|d|om)\d+\s*-\s*\d|(?:stop sign|traffic sign|sign dwg|chevron)\b)/i.test(field.value.trim());
          form.action=sign?'/signs/cad/':'/engineering/';
          field.name=sign?'source':'detail';
        });
        const choose=()=>{
          for(const card of cards){
            const link=card.querySelector('.lib-state-name');
            const selected=new URL(link.href).searchParams.get('area')===select.value;
            card.classList.toggle('is-chosen',selected);
            if(selected)link.setAttribute('aria-current','true');else link.removeAttribute('aria-current');
          }
          // Apply the selection only to tools that can actually resolve an area.
          // State cards and agency shortcuts always retain their explicit destinations.
          const supported=new Set(['/engineering/','/agency/','/guides/','/topics/','/regions/','/details/',
            '/signs/','/signs/cad/','/cad/','/markings/','/transit/','/search/']);
          const links=document.querySelectorAll('#library-home [aria-label="Project tools"] a,#library-home .lib-main a,#library-home .lib-toolband a,#library-bar nav a,#library-bar .lib-menu a,#library-bar .lib-find-link');
          for(const a of links){
            const url=new URL(a.href);
            if(url.origin!==location.origin||!supported.has(url.pathname)||
              ['editor','legend','palette','cart','dynamic'].some(key=>url.searchParams.has(key)))continue;
            if(select.value)url.searchParams.set('area',select.value);else url.searchParams.delete('area');
            a.setAttribute('href',url.pathname+url.search+url.hash);
          }
          select.classList.toggle('has-area',!!select.value);
        };
        if(Object.hasOwn(projectData.names,params.get('area')))select.value=params.get('area');
        select.onchange=()=>{
          choose();
          const next=new URL(location.href);
          if(select.value)next.searchParams.set('area',select.value);else next.searchParams.delete('area');
          history.replaceState(history.state,'',next);
        };
        choose();
        const css=document.createElement('style');
        css.textContent='#library-home .sds-start{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin:0 0 24px}#library-home .sds-start a{display:flex;min-height:46px;box-sizing:border-box;align-items:center;justify-content:center;background:#edf7f3;color:#004e44;border:1px solid #8abbb0;font-weight:700;text-decoration:none;text-align:center}'+
          '#library-home .lib-lead{border-radius:14px;overflow:hidden}#library-home .lib-state{border:1px solid #aacdc3;border-radius:12px;box-sizing:border-box}#library-home .lib-state-name{background:#f2f8f6}#library-home .lib-state nav a:hover{text-decoration:underline}#library-home .lib-lead-link:hover{box-shadow:inset 0 0 0 2px #00584f}'+
          '#library-home .sds-more-tools{margin:22px 0}#library-home .sds-more-tools summary{padding:14px 16px;background:#edf7f3;color:#00493f;font-size:17px;font-weight:700;border:1px solid #a4c9bf}#library-home .sds-more-tools[open] summary{background:#dcefe8}#library-home .sds-more-tools[open] summary:hover{background:#00584f}'+
          '@media(max-width:700px){#library-home .sds-start{grid-template-columns:1fr 1fr;gap:6px}#library-home .sds-start a{font-size:14px}}'+
          '#library-home form{display:flex;gap:8px;flex-wrap:wrap;height:auto}#library-home form input{min-width:0;flex:1 1 240px}#library-home form select{background:white;border:1px solid #789e97;color:#073e37;font:600 16px Arial,sans-serif;border-radius:8px;padding:0 10px;min-height:46px;max-width:100%}'+
          '#library-home :is(a,button,summary,select){cursor:pointer;border-radius:7px}#library-home [aria-label="Project tools"] a,#library-home .lib-state nav a{padding:7px 10px;min-height:36px;box-sizing:border-box}'+
          '#library-home form select.has-area{background:#e5f6ef;border:2px solid #006a5f}#library-home .lib-state-name{padding:7px 10px;min-height:44px;box-sizing:border-box}#library-home .lib-state-name[aria-current=true]::after{content:"✓";font-weight:800}#library-home .lib-state-name[aria-current=true] svg:last-child{display:none}#library-home form button:is(:hover,:focus-visible){background:#003733!important;box-shadow:0 0 0 3px #40b7a2!important}'+
          '#library-home .lib-state:is(:hover,:focus-within){box-shadow:0 0 0 2px #238570}#library-home .lib-state.is-chosen{box-shadow:0 0 0 3px #006a5f;background:#e5f6ef}'+
          '#library-home :is(a,button,summary):is(:hover,:focus-visible,:active,[aria-current=true]),#library-home [aria-label="Project tools"] a:hover{background:#00584f!important;color:white!important;box-shadow:0 0 0 3px #00584f;text-decoration:underline!important}'+
          '#library-home :is(a,button,summary):is(:hover,:focus-visible,:active,[aria-current=true]) *{color:white!important}#library-home :is(select,input):hover{box-shadow:0 0 0 2px #007665}#library-home :focus-visible{outline:3px solid #cb5700!important;outline-offset:5px}'+
          '#library-home .lib-state nav{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px}#library-home .lib-state nav a{display:flex;align-items:center;border-radius:6px;justify-content:flex-start;font-size:14px;padding:7px 9px}'+
          '#library-home .lib-state.is-chosen{border-color:#006050;background:#eaf7f2;box-shadow:0 0 0 2px #006050}#library-home .lib-state-name[aria-current=true]{background:#00584f!important;color:white!important}'+
          '#library-home .lib-state-name[aria-current=true]:is(:hover,:focus-visible),#library-home .sds-start a:active{background:#002f2b!important}#library-home .lib-state-name strong{font-size:19px}'+
          '@media(min-width:760px){#library-home .lib-state-name{min-height:64px}}@media(prefers-reduced-motion:no-preference){#library-home :is(a,button,summary){transition:box-shadow .12s ease}}'+
          '@media(max-width:620px){#library-home form>*{width:100%!important;flex:1 0 100%!important;position:static!important;min-height:46px;box-sizing:border-box}}';
        document.head.append(css);
      }
      return;
    }
    if(topic===undefined||path==='/cad/'&&params.has('dynamic')||document.getElementById('project-library'))return;
    const {names,sources,records,offices}=projectData;
    const topics=projectData.topics.map((label,i)=>i===0?'Agencies and rules':label);
    const codes=Object.keys(names),search=path==='/search/',wide=path==='/guides/'&&!west||path==='/states/'||path==='/regions/';
    const section=document.createElement('section');section.id='project-library';section.setAttribute('aria-label','Jurisdiction references');
    const html=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
    const cleanText=v=>v.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
    const makeOptions=o=>Object.entries(o).map(([k,v])=>'<option value="'+k+'">'+html(v)+'</option>').join('');
    const css=document.createElement('style');css.textContent=
      '#project-library{font:400 15px/1.46 "Albert Sans",Arial,sans-serif;color:#00242e;margin:18px 0 24px;clear:both;min-width:0;max-width:100%;text-align:left;overflow-wrap:anywhere;scroll-margin-top:110px}'+
      '#project-library *{box-sizing:border-box;margin:0}#project-library .pj-title{font-size:21px;font-weight:750;letter-spacing:-.025em;line-height:1.2;color:#00242e}'+
      '#project-library .pj-filter{display:grid;grid-template-columns:minmax(0,2fr) 1fr 1fr;gap:10px;background:#eff5f3;border-radius:10px;padding:12px;margin:12px 0 8px}'+
      '#project-library label{min-width:0;display:grid;gap:4px;font-size:13px;font-weight:650}#project-library :is(select,input){width:100%;max-width:100%;min-width:0;height:40px;border:1px solid #b2c8c3;background:white;color:#00242e;border-radius:6px;padding:0 9px;font:500 15px "Albert Sans",Arial,sans-serif}'+
      '#project-library .pj-results{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,330px),1fr));gap:12px;margin-top:8px}'+
      '#project-library .pj-card{border:1px solid #d4e2df;border-top:3px solid #147464;padding:14px 16px;border-radius:8px;background:white;min-width:0;display:flex;flex-direction:column;gap:8px}'+
      '#project-library .pj-card strong{font-size:18px;line-height:1.2;letter-spacing:-.02em}#project-library .pj-card p{color:#304b51;font:inherit}'+
      '#project-library a{color:#00574a;font-weight:650;line-height:1.4;text-decoration:underline;text-underline-offset:3px;display:block;padding:3px 0}#project-library a:hover{color:#00242e}'+
      '#project-library :is(summary,button){cursor:pointer;color:#00574a;font:700 14px/1.4 "Albert Sans",Arial,sans-serif;padding:5px 0}#project-library details{border:none;padding:0;background:none}'+
      '#project-library .pj-action{display:flex;flex-wrap:wrap;gap:6px 16px;margin-top:auto;padding-top:9px;border-top:1px solid #e4ebe9;font-size:14px}#project-library .pj-count{font-size:13px;color:#49676a}'+
      '#project-library button{background:white;border:1px solid #a5beb8;padding:8px 14px;border-radius:6px;margin-top:10px}#project-library [hidden]{display:none!important}'+
      '@media(max-width:720px){#project-library .pj-filter{grid-template-columns:repeat(2,minmax(0,1fr))}#project-library .pj-filter label:first-child{grid-column:1/-1}#project-library .pj-card{padding:12px}}';
    document.head.append(css);
    section.innerHTML='<div class="pj-title">'+(search||wide||path==='/details/'||path==='/topics/'?'Find a detail':(west?'Other jurisdictions':topics[topic-1]+' by jurisdiction'))+'</div><div class="pj-filter"><label>Jurisdiction<select id="pj-state"><option value="">All jurisdictions</option>'+makeOptions(Object.fromEntries(Object.entries(names).sort((a,b)=>a[1].localeCompare(b[1]))))+'</select></label><label>Reference topic<select id="pj-topic"><option value="0">All subjects</option>'+makeOptions(Object.fromEntries(topics.map((x,i)=>[i+1,x])))+'</select></label><label>Drawing, agency or topic<input id="pj-find" type="text" placeholder="Try a curb ramp or P-548"></label></div><div class="pj-count" role="status"></div><div class="pj-results"></div><button type="button" hidden>Show more</button>';
    const find=s=>section.querySelector(s),state=find('#pj-state'),task=find('#pj-topic'),q=find('#pj-find'),result=find('.pj-results'),more=find('button');
    const local=areaPage||({'/ca-mutcd/':'CA','/wa-mutcd/':'WA','/or-mutcd/':'OR'})[path];
    state.value=areaPage||(codes.includes(params.get('area'))?params.get('area'):west&&codes.includes(params.get('state'))?params.get('state'):local||'');
    task.value=String(/^[0-8]$/.test(params.get('subject')||'')?params.get('subject'):west?3:path==='/regions/'?0:topic);
    // /search/ owns "source" for its full-text collection selector.
    const referenceQuery=search?'referenceQuery':'source';
    q.value=params.get(referenceQuery)??(search?params.get('q')||'':'');
    
    const filters=find('.pj-filter');
    filters.prepend(q.closest('label'));
    if(signBrowse){
      find('.pj-title').textContent='Find a sign by jurisdiction';
      task.closest('label').hidden=true;task.closest('label').style.display='none';
      task.value='4';
      q.closest('label').firstChild.textContent='Sign code or description';
      q.placeholder='Try R1-1, school or parking';
      if(!q.value)q.value=params.get('q')||'';
      const style=document.createElement('style');
      style.textContent='#project-library #pj-areas{gap:6px!important}#project-library #pj-areas a{display:inline-flex;align-items:center;min-height:40px;border-radius:8px;background:#fff;border:1px solid #91b6ae;padding:6px 11px;font-weight:650;color:#004b42;text-decoration:none}#project-library #pj-areas a:is(:hover,:focus-visible,[aria-current=true]){background:#00584f;color:white}#project-library #pj-areas a:focus-visible{outline:3px solid #cb5700;outline-offset:2px}#project-library #pj-areas a[aria-current=true]:before{content:"✓ ";margin-right:5px}@media(min-width:701px){#project-library .pj-filter{grid-template-columns:minmax(0,2fr) minmax(180px,1fr)}}';
      document.head.append(style);
    }
    const refreshDetails=installFinder(filters,q,state);
    if(path==='/cad/'&&!params.has('dynamic')){
      const link=document.createElement('a');
      link.id='issuer-signs';link.textContent='Find sign drawings by jurisdiction';
      function updateSignLink(){
        const dest=new URL('/signs/cad/',location.href);
        if(state.value)dest.searchParams.set('area',state.value);
        if(q.value.trim())dest.searchParams.set('source',q.value.trim());
        link.href=dest.pathname+dest.search;
      }
      updateSignLink();state.addEventListener('change',updateSignLink);q.addEventListener('input',updateSignLink);
      find('.pj-title').after(link);
      const style=document.createElement('style');
      style.textContent='#project-library #issuer-signs{display:inline-block;margin:8px 0;padding:9px 12px;border-radius:8px;font-weight:700;background:#00584f;color:white;text-decoration:none}#project-library #issuer-signs:is(:hover,:focus-visible){background:#00332d;outline:3px solid #ce6300;outline-offset:2px}';
      document.head.append(style);
    }
    // URL associations from public/agency/places.json, checked by test_library_shell.
    const locationRefs={"CA":{"Los Angeles":[0,1,2,3],"Long Beach":[4,5,6,2,3],"Irvine":[7,8,9,3],"Riverside":[10,11,3],"San Diego":[12,13,14,15,3],"Oakland":[16,17,3,18,19],"San Francisco":[20,21,3],"San José":[22,23,3,24,25],"Walnut Creek":[26,3,27],"Petaluma":[28,29,3,30],"Roseville":[31,3],"Sacramento":[32,33,34,3],"Stockton":[35,3]},"WA":{"Seattle":[0,1,2,3,4,5,6,7],"Tacoma":[8,9,10,3,6]},"OR":{"Portland":[0,1,2,3,4,5,6]},"CO":{"Denver":[0,1,2,3,4,5,6],"Boulder":[7,8,9,10,1,2,3,4,6,11]},"FL":{"Orlando":[0,1,2,3,4,5,6,7,8,9,10],"Tampa":[11,12,13,6,14,8,9,15]},"AZ":{"Tempe":[0,1,2,3,4,5,6,7]},"ID":{"Boise":[0,1,2,3,4,5,6]},"TX":{"Dallas":[0,1,2,3,4,5,6]},"UT":{"Salt Lake City":[0,1,2,3,4]},"DC":{"Washington":[0,1,2,3,4,5,6]}};
    const extra={"CA01":[3,19,25,27,30],"CA02":[21],"CA08":[15],"WA01":[4],"OR01":[4],"CO01":[11],"FL05":[21],"AZ02":[8],"ID05":[7,8],"TX03":[7],"TX05":[8]};
    const routes=['/regions/','/guides/','/details/','/signs/','/markings/','/cad/','/guides/','/transit/'];
    const alphabetical=[...codes].sort((a,b)=>names[a].localeCompare(names[b]));
    const chooser=document.createElement('nav');chooser.id='pj-areas';chooser.setAttribute('aria-label','Select jurisdiction');
    chooser.style.cssText='display:flex;gap:6px 14px;flex-wrap:wrap;margin:9px 0;font-size:14px';
    const directory=document.createElement('details');directory.id='pj-directory';
    const jump=document.createElement('nav');jump.setAttribute('aria-label','Related collections');jump.id='pj-jump';jump.style.cssText='display:flex;gap:5px 14px;flex-wrap:wrap;font-size:14px;margin:9px 0';
    const groups=document.createElement('details');groups.id='pj-groups';
    const summary=document.createElement('summary');groups.append(summary,result,more);
    section.append(chooser,jump,directory,groups);
    directory.innerHTML='<summary></summary><label style="display:block;padding:6px 0">Location references <select id="pj-location" style="max-width:100%"></select></label><label style="display:block;padding:6px 0">Source group <select id="pj-issuer" style="max-width:100%"></select></label><div id="pj-docs" style="max-height:24rem;overflow:auto"></div>';
    if(signBrowse){
      filters.before(chooser);
      chooser.onclick=e=>{
        const a=e.target.closest('a');
        if(!a||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey||e.button!==0)return;
        e.preventDefault();
        const area=new URL(a.href).searchParams.get('area');
        if(!codes.includes(area))return;
        state.value=area;
        state.dispatchEvent(new Event('change',{bubbles:true}));
        chooser.querySelector('[aria-current=true]')?.focus({preventScroll:true});
      };
      const note=document.createElement('p');
      note.style.cssText='font-size:14px;margin-top:6px';
      note.textContent='Search by name or code. Select a jurisdiction to narrow the list.';
      chooser.before(note);
    }
    const placeFilter=find('#pj-location'),issuer=find('#pj-issuer'),docs=find('#pj-docs');
    const scope=document.createElement('p');scope.style.cssText='font-size:13px;color:#415956;margin:8px 0';section.append(scope);
    // Load issuer records only on request. Never use a code match as a CAD substitution.
    const drawings=document.createElement('details');
    drawings.id='pj-drawings';
    drawings.style.cssText='margin:12px 0;overflow-wrap:anywhere';
    drawings.innerHTML='<summary style="cursor:pointer;font-weight:700">Issuer drawings and CAD files</summary><p role="status">Loading issuer index…</p>';
    section.insertBefore(drawings,directory);
    let refreshDrawings,loadingDrawings=false;
    drawings.ontoggle=()=>{
      if(!drawings.open||loadingDrawings)return;
      loadingDrawings=true;
      const start=()=>{refreshDrawings=window.SDSIssuerDrawings(drawings,projectData,()=>state.value)};
      if(window.SDSIssuerDrawings){start();return}
      loadDetails().then(start,()=>{
        loadingDrawings=false;
        drawings.querySelector('p').textContent='Issuer index unavailable. Close and reopen to retry.';
      });
    };
    const request=new URLSearchParams(location.search);
    if(state.value&&request.get('drawingArea')===state.value&&request.has('drawingCode'))drawings.open=true;
    const navLink=(route,s,i)=>route+'?area='+s+'&amp;subject='+i;
    const self=(s,i)=>{const u=new URL(location.href);
      if(areaPage)u.pathname=s?areaPath(s):'/states/';
      if(west&&s&&s!==u.searchParams.get('state')){for(const k of ['agency','state','west','place'])u.searchParams.delete(k)}for(const [k,v] of [['area',s],['subject',i],[referenceQuery,q.value.trim()]]){if(v!==''||k===referenceQuery&&search)u.searchParams.set(k,v);else u.searchParams.delete(k)}if(u.searchParams.get('drawingArea')!==s){u.searchParams.delete('drawingArea');u.searchParams.delete('drawingCode')}
      u.searchParams.delete('issuerGroup');u.searchParams.delete('sourcePlace');return u.pathname+u.search+u.hash};
    function remember(){const url=new URL(self(state.value,task.value),location.href);if(placeFilter.value)url.searchParams.set('sourcePlace',placeFilter.value);if(issuer.value)url.searchParams.set('issuerGroup',issuer.value);history.replaceState(history.state,'',url)}
    function decorate(selected,words,reset){
      const s=state.value,i=task.value;
      chooser.style.display='flex';
      find('.pj-count').hidden=!!areaPage||signBrowse||!!words.length;
      chooser.innerHTML=alphabetical.map(k=>'<a href="'+html(path==='/states/'?areaPath(k):self(k,i))+'"'+(k===s?' aria-current="true" style="text-decoration:underline;font-weight:800"':'')+'>'+html(names[k])+'</a>').join('');
      jump.innerHTML=s?topics.map((label,j)=>'<a href="'+navLink(routes[j],s,j+1)+'">'+label+'</a>').join('')+'<a href="/search/?area='+s+'">Search '+s+'</a>':'';
      if(areaPage)jump.style.display='none';
      if(signBrowse){
        jump.innerHTML=s?'<a href="/details/?area='+s+'">Find a standard detail</a><a href="/cad/?area='+s+'">CAD catalog</a>':'';
      }
      const unique=new Map();
      for(const row of selected)for(const r of row.r){const key=row.s+'|'+r[2];if(!unique.has(key))unique.set(key,{s:row.s,r,ids:[]});unique.get(key).ids.push(row.id)}
      const prior=placeFilter.options.length?placeFilter.value:params.get('sourcePlace');
      const places=offices.filter(([code])=>!s||code===s).map(([code,name])=>[code+' · '+name,code,name]);
      placeFilter.replaceChildren(new Option('All locations',''),...places.map(([key])=>new Option(key,key)));
      const match=places.find(([key])=>key===prior);
      if(match)placeFilter.value=prior;
      const localURLs=match&&new Set(locationRefs[match[1]][match[2]].map(n=>sources[match[1]][n][2]));
      const list=[...unique.values()].filter(x=>!match||(x.s===match[1]&&localURLs.has(x.r[2]))).sort((a,b)=>names[a.s].localeCompare(names[b.s])||a.r[0].localeCompare(b.r[0])||a.r[1].localeCompare(b.r[1]));
      const prev=issuer.value||(!issuer.options.length?params.get('issuerGroup'):'');
      const labels=[...new Set(list.map(x=>x.s+' · '+x.r[0]))];
      issuer.replaceChildren(new Option('All source groups',''),...labels.map(x=>new Option(x,x)));
      if(labels.includes(prev))issuer.value=prev;
      const score=x=>words.filter(w=>cleanText(x.r[0]+' '+x.r[1]).includes(w)).length;
      const shown=list.filter(x=>!issuer.value||issuer.value===x.s+' · '+x.r[0]).sort((a,b)=>score(b)-score(a));
      directory.querySelector('summary').textContent='Browse source links ('+shown.length+')'+(issuer.value?' · '+issuer.value:'');
      docs.innerHTML=shown.map(x=>'<div style="border-top:1px solid #d6e4e0;padding:8px 2px" data-source="'+x.s+'">'+x.s+' · '+drawLink(x.r)+'<div style="font-size:13px">'+x.ids.map(id=>'<a href="'+navLink(routes[+id[3]-1],x.s,+id[3])+'">'+topics[+id[3]-1]+'</a>').join(' · ')+'</div></div>').join('');
      if(!shown.length)docs.textContent='No indexed links for these filters. Try all locations or a different subject.';
      docs.scrollTop=0;
      if(placeFilter.value||issuer.value||path==='/regions/'||(!signBrowse&&words.length))directory.open=true;
      summary.textContent='Subject notes and tools ('+selected.length+')';
      if(reset)groups.open=!signBrowse&&!areaPage&&!words.length&&(!!s||wide&&!section.querySelector('.area-index'));
      scope.textContent=(s?names[s]+' · ':'')+'Topic, location and source group narrow references only. Check local adoption before use. '+(path==='/signs/'||path==='/cad/tool-palettes/'?'Sign and palette availability depends on the exact code, size and variant. ':'')+(path==='/cad/'||path.includes('/cad/')?'The standalone DWG catalog has separate coverage. A source link does not guarantee a block.':path==='/transit/'?'The original operator guides below cover Southern California.':path==='/markings/'?'The marking catalog below uses Caltrans details.':path==='/details/'||search?'The full-text index below has separate filters.':path==='/regions/'||path==='/states/'?'The indexed collections below cover California, Oregon and Washington.':'');
      if(signBrowse)scope.textContent='Search all ten jurisdictions here. Original CAD downloads include inspection reports. Check local exceptions before using a federal design.';
      for(const anchor of document.querySelectorAll('#library-bar nav a,.lib-find-link')){const u=new URL(anchor.href);if(!['/guides/','/cad/','/signs/','/search/'].includes(u.pathname)||u.origin!==location.origin)continue;if(s)u.searchParams.set('area',s);else u.searchParams.delete('area');anchor.setAttribute('href',u.pathname+u.search+u.hash)}
      const form=document.querySelector('#library-bar form.lib-find');if(form){form.querySelector('[name=area]')?.remove();if(s){const field=document.createElement('input');field.type='hidden';field.name='area';field.value=s;form.append(field)}}
    }
    const drawLink=([agency,title,url,status])=>'<a href="'+html(url)+'" target="_blank" rel="noopener noreferrer">'+html(agency+' · '+title)+'</a>'+(status?' <small style="color:#91420c">'+html(status)+'</small>':'');
    const all=Object.entries(records).map(([id,{refs,note}])=>{
      const s=id.slice(0,2),i=+id[3],r=[...new Set([...refs,...(extra[id]||[])])].map(k=>sources[s][k]);
      const namesHere=offices.filter(o=>o[0]===s).map(o=>o[1]);
      return {id,s,i,r,note,terms:[id,s,names[s],...namesHere,topics[i-1],note,...r.map(x=>x.slice(0,2).join(' '))].map(cleanText)};
    });
    if(areaPage){
      find('.pj-title').textContent='Find a drawing or publication';
      q.placeholder='Sign code, size, drawing number or topic';
      const actions=document.createElement('div');actions.className='area-links';
      actions.innerHTML='<a href="/signs/cad/?area='+areaPage+'">Browse sign DWGs</a>'+
        '<a href="#guidance">Guidance and editions</a><a href="/transit/?area='+areaPage+'">Transit</a>';
      find('.pj-title').before(actions);
    }
    const drawAreas=areaDirectory(section,html);
    let limit;
    function paint(reset=true){
      if(reset)limit=10;
      const words=q.value.trim().split(/\s+/).map(cleanText).filter(Boolean);
      const selected=all.filter(x=>(!state.value||x.s===state.value)&&(!+task.value||x.i===+task.value)&&words.every(w=>x.terms.some(t=>w.length===2&&codes.includes(w.toUpperCase())?x.s===w.toUpperCase():t.includes(w))));
      selected.sort((a,b)=>names[a.s].localeCompare(names[b.s])||a.i-b.i);
      decorate(selected,words,reset);
      drawAreas(state.value,task.value,q.value);
      refreshDrawings?.();
      find('.pj-count').textContent=selected.length?selected.length+' matching subjects · '+new Set(selected.map(x=>x.s)).size+' jurisdictions':'No matching references. Clear a filter or try another sheet number.';
      result.innerHTML=selected.slice(0,limit).map(({s,i,r,note,id})=>{
        const ranked=[...r].sort((a,b)=>words.filter(w=>cleanText(b[1]).includes(w)).length-words.filter(w=>cleanText(a[1]).includes(w)).length);
        return '<div class="pj-card" data-case="'+id+'"><strong>'+html(names[s])+' · '+html(topics[i-1])+'</strong><p>'+html(note)+'</p><div>'+ranked.slice(0,2).map(drawLink).join('')+'</div>'+(r.length>2?'<details><summary>'+ (r.length-2)+' more sources</summary>'+ranked.slice(2).map(drawLink).join('')+'</details>':'')+'<div class="pj-action"><a href="'+navLink(routes[i-1],s,i)+'">'+topics[i-1]+'</a><a href="/guides/?area='+s+'&amp;subject=0">All '+s+' subjects</a></div></div>';
      }).join('');
      more.hidden=limit>=selected.length;more.textContent='Show '+Math.min(10,Math.max(0,selected.length-limit))+' more';
    }
    placeFilter.onchange=()=>{issuer.value='';paint(false);remember()};
    task.onchange=q.oninput=()=>{issuer.value='';paint();remember()};
    state.onchange=()=>{
      if(areaPage&&state.value!==areaPage){location.assign(self(state.value,task.value));return}
      placeFilter.value='';
      if(west&&params.has('state')&&state.value!==params.get('state')){
        const next=new URL(self(state.value,task.value),location.href);
        for(const k of ['agency','state','west','place'])next.searchParams.delete(k);
        location.assign(next);return;
      }
      task.onchange();
    };issuer.onchange=()=>{paint(false);remember()};more.onclick=()=>{limit+=10;paint(false)};paint();
    const heading=$('main .section-heading'),homePane=$('#library-home');
    if(west&&homePane){const wrap=document.createElement('details');wrap.open=true;wrap.style.cssText='clear:both;margin:12px 0';wrap.innerHTML='<summary style="cursor:pointer;font-weight:700;color:#00574a">Compare references across 10 jurisdictions</summary>';wrap.append(section);homePane.insertBefore(wrap,$('#west-sources'))}
    else if(path==='/cad/'&&homePane)homePane.querySelector('form').after(section);
    else if(signBrowse&&$('main .sl-container'))$('main .sl-container').prepend(section);
    else if(heading)heading.after(section);
    else $('main')?.append(section);
    if(areaPage&&location.hash==='#guidance')requestAnimationFrame(()=>$('#guidance')?.scrollIntoView());
    if(path==='/states/'&&heading){heading.querySelector('h1').textContent='State and district standards';const p=heading.querySelector('p');if(p)p.textContent='Choose a jurisdiction for its standards, agencies and available sign drawings.';document.title='State and district standards | Street Design Studio'}
    if(search){
      const sync=e=>{
        if(!e.target.matches('main input[type=search]')||section.contains(e.target))return;
        q.value=e.target.value;refreshDetails();issuer.value='';paint();remember();
      };
      document.addEventListener('input',sync);
      document.addEventListener('search',sync,true);
      document.getElementById('standards-clear')?.addEventListener('click',()=>{
        q.value='';refreshDetails();issuer.value='';paint();remember();
      });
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
      if(sub)sub.textContent=path==='/guides/'?'Compare adopted editions, agency details and project examples. Federal and national guides follow below.':'Open a sign for its sizes and layout. Add signs to the cart for a legend or DWGs.';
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
        enhance('/js/sign-editor.css?v=3932427989fb','/js/sign-editor.js?v=24306c091d5f');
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
  document.addEventListener('DOMContentLoaded',()=>{
    unlock();render();addProjectLibrary();areaStyles();areaStrip();
    if(path==='/states/'){
      const grid=$('main .state-hub-grid');
      if(grid?.previousElementSibling?.textContent.includes('West Coast'))grid.previousElementSibling.remove();
      if($('.area-index'))grid?.remove();
    }
    if(path==='/regions/'&&$('.area-index'))$('main .state-directory-overview')?.remove();
    for(const crumb of document.querySelectorAll('main .state-breadcrumb a[href="/states/"]'))crumb.textContent='States and district';
    if(path==='/transit/'&&$('main .operator-directory')){
      const title=document.createElement('h2');title.textContent='Southern California operator guides';
      $('main .operator-directory').before(title);
    }
  });
})();
