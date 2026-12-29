// A local index points to agency originals. Never load third-party viewers by default.
(()=>{
  const root=document.getElementById('west-sources');
  if(!root)return;
  const $=s=>root.querySelector(s), params=new URLSearchParams(location.search);
  root.innerHTML='<div class="eyebrow"><a href="/guides/">Standards</a></div><h1>Agency standards</h1>'+
    '<p>Standard plans, details and CAD files from state DOTs, cities and transit agencies in California, Washington and Oregon.</p>'+
    '<a href="/agency/">Find standards by location and agency</a><nav aria-label="Featured collections"></nav>'+
    '<div class="wc-filters"><label>Search by number or topic<input type="search" placeholder="Try curb ramps, signs or unitless"></label>'+
    '<label>State<select id="wc-state"><option value="">All states</option><option value="CA">California</option><option value="OR">Oregon</option><option value="WA">Washington</option></select></label>'+
    '<label>Agency<select id="wc-agency"></select></label><label>Collection<select id="wc-type"></select></label></div>'+
    '<div class="wc-bar"><span role="status">Loading…</span><button type="button">Reset</button></div><div class="wc-results"></div><button class="wc-more" hidden>Show more</button>';
  const query=$('.wc-filters input[type=search]'), state=$('#wc-state'), agency=$('#wc-agency'), type=$('#wc-type'), status=$('[role=status]'), results=$('.wc-results'), more=$('.wc-more');
  const make=(tag,txt)=>Object.assign(document.createElement(tag),{textContent:txt});
  const link=(txt,url)=>Object.assign(make('a',txt),{href:url,target:'_blank',rel:'noopener noreferrer'});
  const norm=s=>s.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g,'');
  const distinct=(rows,field)=>[...new Set(rows.map(r=>r[field]))].sort();
  let rows=[], matches=[], limit=40, place='';
  // States first, then city shortcuts under their state, then the topic filter.
  const placeGroups=[['States',{'California':'CA','Washington':'WA','Oregon':'OR'}],
    ['Cities',{'Bay Area':'bay','San Francisco':'sf','Seattle':'sea','Portland':'pdx'}],['Topic',{'Sign resources':'signs'}]];
  const places=Object.assign({},...placeGroups.map(g=>g[1]));
  const storage='sds-agency-set-v1';
  const hasCAD=r=>Boolean(r.cad?.sha256);
  const idFor=r=>r.cad?.sha256||JSON.stringify([r.agency,r.code,r.url]);
  const btn=(label,fn)=>Object.assign(make('button',label),{type:'button',onclick:fn});
  let saved=new Set(), mode=['dwg','zip','zip-dwg','zip-dgn','dgn','saved'].includes(params.get('files'))?params.get('files'):'';
  try{saved=new Set(JSON.parse(localStorage.getItem(storage)||'[]'));}catch{}
  const tools=make('div','');tools.className='wc-set';
  const report=make('output','');
  const toggleMode=next=>{mode=mode===next?'':next;units.value='';filter()};
  const only=btn('DWG',()=>toggleMode('dwg'));
  const basket=btn('Saved',()=>{
    if(mode==='saved'){toggleMode('saved');return}
    // Matching runs across all collections. A previous city or query must
    // not hide a saved file from a different collection.
    mode='saved';units.value='';reset('',true);
  });
  const absolute=url=>url?new URL(url,location.href).href:'';
  function archivePage(pdf,page){
    const url=new URL(pdf);
    url.hash='page='+page;
    return url.href;
  }
  // Header values describe the file only. Never apply an automatic scale factor.
  const direct=r=>hasCAD(r)&&r.cad.format==='DWG';
  // ZIP is the container, not its native CAD format. Prefer an explicit
  // inventory when present, then use exact member extensions and the agency's
  // retained archive note. Do not turn an unopened ZIP into DWG evidence.
  function nativeFormats(r){
    const found=new Set((Array.isArray(r.cad?.nativeFormats)?r.cad.nativeFormats:[])
      .map(x=>String(x).toUpperCase()).filter(x=>['DWG','DGN'].includes(x)));
    if(['DWG','DGN'].includes(r.cad?.format))found.add(r.cad.format);
    for(const entry of r.members||[])for(const name of entry.member||[]){
      const match=String(name).match(/\.([^.]+)$/);if(match&&['DWG','DGN'].includes(match[1].toUpperCase()))found.add(match[1].toUpperCase());
    }
    const note=String(r.cad?.note||''),evidence=[r.title,note].filter(Boolean).join(' · ');
    if(/\bDGN\s+only\s*\(no\s+DWG\)/i.test(note))return new Set(['DGN']);
    if(/\bDWG\b[\s\S]{0,120}\bDGN\b|\bDGN\b[\s\S]{0,120}\bDWG\b/i.test(note)){found.add('DWG');found.add('DGN')}
    else if(/\b(?:one|\d+)\s+DWGs?\b/i.test(evidence))found.add('DWG');
    return found;
  }
  const archiveHas=(r,format)=>hasCAD(r)&&r.cad.format==='ZIP'&&nativeFormats(r).has(format);
  const modeMatch=(r,next)=>next==='dwg'?direct(r):next==='dgn'?hasCAD(r)&&r.cad.format==='DGN':
    next==='zip'?hasCAD(r)&&r.cad.format==='ZIP':next==='zip-dwg'?archiveHas(r,'DWG'):
      next==='zip-dgn'?archiveHas(r,'DGN'):false;
  function archiveDownloadLabel(r){
    const formats=nativeFormats(r);
    return formats.has('DWG')&&formats.has('DGN')?'DWG + DGN ZIP ↗':formats.has('DWG')?'DWG ZIP ↗':formats.has('DGN')?'DGN ZIP ↗':'CAD ZIP ↗';
  }
  const unitKey=c=>c?.format!=='DWG'?'':c.insunits===0?'unitless':
    c.insunits===1?'inches':c.insunits===2?'feet':'unchecked';
  const unitNames={unitless:'Unitless',inches:'Inches',feet:'Feet',unchecked:'Unchecked'};
  const unitLabel=c=>unitNames[unitKey(c)]||'';
  // Retain the native XYZ, including negative coordinates. Ignore only
  // sub-nanounit floating-point noise when flagging off-origin drawings.
  const hasBase=c=>c?.format==='DWG'&&Array.isArray(c.insbase)&&c.insbase.length===3&&c.insbase.every(Number.isFinite);
  const offset=c=>hasBase(c)&&c.insbase.some(x=>Math.abs(x)>1e-9);
  const baseLabel=c=>!hasBase(c)?'Unchecked':offset(c)?'Off origin':'At origin (±1e-9)';
  const baseHint='Check the insertion point in the host drawing before placing copies.';
  function unitNote(c){
    if(!unitLabel(c))return '';
    if(unitKey(c)==='unchecked')return 'DWG units unchecked · Inspect INSUNITS and verify a known dimension before insertion.';
    const hint=c.insunits===0?'Establish scale before insertion.':
      c.insunits===1?'Check the 12× conversion risk in a feet drawing.':'Verify a known dimension after insertion.';
    return 'DWG header · '+unitLabel(c)+' · '+hint;
  }
  function showUnits(el,c,showOrigin=false){
    if(c?.hatchNote){
      const hold=make('small',c.hatchNote);hold.className='wc-units wc-caution wc-hatch';el.append(hold);
    }
    if(!unitLabel(c))return;
    const note=make('small',unitNote(c));
    note.className='wc-units'+([0,1].includes(c.insunits)?' wc-caution':'');
    el.append(note);
    if(offset(c)||showOrigin){
      const point=make('small','INSBASE · '+c.insbase.join(', ')+' · '+baseLabel(c)+(offset(c)?' · '+baseHint:''));
      point.className='wc-units wc-base'+(offset(c)?' wc-caution':'');
      el.append(point);
    }
  }
  function showContext(el,r){
    const message=r?.contextNote||r?.cad?.contextNote;
    if(message){
      const note=make('small',message);
      note.className='wc-units wc-caution wc-context';
      el.append(note);
    }
    const hold=r?.referenceHold;
    if(!hold)return;
    const links=Array.isArray(hold.links)?hold.links:[];
    if(hold.status!=='COORDINATION REQUIRED'||!hold.title||!hold.text||!links.length)return;
    const box=make('details','');
    box.className='wc-archive wc-reference-hold';
    box.append(make('summary',hold.status+' · '+hold.title),make('p',hold.text));
    for(const item of links)if(item?.label&&item?.url)box.append(link(item.label,item.url));
    el.append(box);
  }
  function showDependencies(el,r){
    const d=r?.dependencyEvidence;
    if(!d)return;
    const box=make('details','');
    box.className='wc-archive wc-dependencies';
    box.append(make('summary',d.badge),make('p',d.detail));
    for(const u of d.underlays){
      const row=make('div','');
      row.append(make('b',u.basename),make('small',[
        u.layer,u.layerPlot===false?'nonplot':'plot-enabled',u.layerFrozen?'frozen layer':'layer on',
        u.underlayOn?'underlay on':'underlay off',u.effectiveDisplay?'displayed in source':'not displayed in source',
        'payload unavailable'
      ].join(' · ')));
      box.append(row);
    }
    const q=d.qa;
    box.append(make('small','Native AutoCAD · insertion '+q.insertion+' · plot '+q.plot+
      ' · save/reopen '+q.saveReopen+' · round trip '+q.roundTrip));
    el.append(box);
  }
  function showSheetDependencies(el,r){
    const dependencies=r?.resolvedSheetDependencies;
    if(!Array.isArray(dependencies)||!dependencies.length)return;
    const box=make('details','');
    box.className='wc-archive wc-sheet-dependencies';
    box.append(make('summary',dependencies.length+' cited drawing'+(dependencies.length===1?'':'s')));
    for(const {role,record} of dependencies){
      const row=make('div','');
      row.append(make('b',record.code+' · '+record.title),make('small',role));
      const query=new URLSearchParams({west:'1',state:record.state,agency:record.agency,q:record.code});
      row.append(link('View in SDS','/guides/?'+query));
      const pdf=record.pdf||(record.format==='PDF'?record.url:'');
      if(pdf)row.append(link('Official PDF',pdf));
      if(record.cad?.format==='DWG'&&record.cad.url)row.append(link('Official DWG',record.cad.url));
      box.append(row);
    }
    el.append(box);
  }
  function showCadQA(el,r){
    const q=r?.cad?.qa;
    if(!q?.profile)return;
    const box=make('details','');
    box.className='wc-archive wc-cad-qa';
    const records=q.modelRecords??q.entityRecords;
    box.append(make('summary','Stored DWG inspection'+(Number.isFinite(records)?' · '+records+(q.modelRecords!==undefined?' model records':' entity records'):'')));
    if(r.cad.exportHold)box.append(make('strong',r.cad.exportHold));
    const preview=q.embeddedPreview;
    if(preview)box.append(make('small','Embedded preview · '+preview.width+' × '+preview.height+' '+preview.format+
      ' · '+preview.bytes.toLocaleString('en-US')+' bytes · '+(preview.nonblank?'nonblank':'blank')+
      (preview.status?' · '+preview.status:'')),make('code',preview.sha256));
    else if(q.embeddedPreviewStatus)box.append(make('small','Embedded preview · '+q.embeddedPreviewStatus));
    const layouts=Object.entries(q.paperLayouts||{}).map(([name,types])=>name+' · '+
      (Object.entries(types).map(([type,count])=>type+' '+count).join(', ')||'no inventoried paper records'));
    if(layouts.length)box.append(make('small','Paper layouts · '+layouts.join(' / ')));
    const context=q.sheetContext;
    if(context){
      const approval=context.completePublishedApprovalTitleBlock;
      box.append(make('small','Sheet context · '+[
        context.publishedPdf,context.drawingSpace+' space',
        approval===true?'published approval/title block present':approval===false?'published approval/title block not present':'',
        context.pairedPdfRequired?'paired PDF required':''
      ].filter(Boolean).join(' · ')));
      if(context.plotStatus)box.append(make('small','Full plot · '+context.plotStatus));
      if(r.pdf&&context.citedSheets?.length){
        const references=make('div','');
        references.append(make('b','Cited sheets from the same edition'));
        for(const {code,page} of context.citedSheets)references.append(link('SP '+code,archivePage(r.pdf,page)));
        box.append(references);
      }
    }
    if(q.headlessInspection)box.append(make('small','Headless inspection · '+q.headlessInspection.status+
      (q.headlessInspection.decoder?' · '+q.headlessInspection.decoder:'')+
      (Number.isFinite(q.headlessInspection.workerLayerCount)?' · '+q.headlessInspection.workerLayerCount+' worker layers':'')));
    if(q.independentReader)box.append(make('small','Independent reader · '+q.independentReader.name+' · '+q.independentReader.status+
      (Number.isFinite(q.independentReader.layerCount)?' · '+q.independentReader.layerCount+' layers':'')+
      (Number.isFinite(q.independentReader.auditErrors)?' · audit '+q.independentReader.auditErrors+' errors / '+q.independentReader.auditFixes+' fixes':'')+
      (q.independentReader.message?' · '+q.independentReader.message:'')));
    if(q.conversion&&Number.isFinite(q.conversion.outputBytes)&&q.conversion.sha256)box.append(make('small','Working DXF · '+q.conversion.outputDxfVersion+' · '+
      q.conversion.outputBytes.toLocaleString('en-US')+' bytes · audit '+q.conversion.auditErrors+' errors / '+q.conversion.auditFixes+' fixes'),
      make('code',q.conversion.sha256));
    if(q.inspectionDxf&&Number.isFinite(q.inspectionDxf.outputBytes)&&q.inspectionDxf.sha256){
      box.append(make('small','Inspection DXF · '+q.inspectionDxf.outputDxfVersion+' · '+
        q.inspectionDxf.outputBytes.toLocaleString('en-US')+' bytes · audit '+q.inspectionDxf.auditErrors+' errors / '+
        q.inspectionDxf.auditFixes+' fixes · '+(q.inspectionDxf.published?'published':'unpublished / withheld')),
      make('code',q.inspectionDxf.sha256));
    }
    if(q.layers?.length)box.append(make('small','Layers · '+q.layers.join(' · ')));
    const browser=q.browser;
    if(browser)box.append(make('small','SDS browser · preview '+browser.preview+' · export '+browser.export+
      ' · download match '+browser.downloadMatch));
    const native=q.nativeAutoCAD;
    if(native)box.append(make('small','Native AutoCAD · insertion '+native.insertion+' · plot '+native.plot+
      (native.scaleCheck?' · scale '+native.scaleCheck:'')+' · save/reopen '+native.saveReopen+' · round trip '+native.roundTrip+
      (native.open?' · open '+native.open:'')+(native.layerEditability?' · layer/editability '+native.layerEditability:'')+
      (native.restartRepeatInsertion?' · repeat insertion after restart '+native.restartRepeatInsertion:'')));
    const entities=Object.entries(q.entityTypes||{});
    if(entities.length){
      const types=make('details','');
      types.append(make('summary','Entity inventory · '+entities.length+' types'),make('small',entities.map(([type,count])=>type+' '+count).join(' · ')));
      box.append(types);
    }
    el.append(box);
  }
  function showSeparateCadFiles(el,r){
    const files=r?.cad?.separateFiles;
    if(!Array.isArray(files)||!files.length)return;
    const formats=[...new Set(files.map(file=>file.format).filter(Boolean))];
    const box=make('details','');
    box.className='wc-archive wc-separate-cad';
    box.append(make('summary',files.length+' separate native file'+(files.length===1?'':'s')+
      (formats.length?' · '+formats.join(' + '):'')));
    for(const file of files){
      const row=make('div','');
      row.append(make('b',file.member||'Separate native file'));
      if(file.format||Number.isFinite(file.bytes))row.append(make('small',[file.format,
        Number.isFinite(file.bytes)?file.bytes.toLocaleString('en-US')+' bytes':''].filter(Boolean).join(' · ')));
      if(file.sha256)row.append(make('code',file.sha256));
      if(file.note)row.append(make('p',file.note));
      box.append(row);
    }
    el.append(box);
  }
  function downloadList(records,filename){
    const lines=[['Agency','Detail','Title','Edition','CAD file','Sheet','Agency index','SHA-256','Size in bytes','Version','Notes','Container format','Native formats','Provider','Source record','Collection','State','Sheet SHA-256','Sheet bytes','INSUNITS','Declared units','Scale check','Sheet set in order','Design guide','INSBASE X','INSBASE Y','INSBASE Z','Insertion base check','Archive member','Member SHA-256','Member bytes','Working DXF check'],
      ...records.map(r=>[r.agency,r.code,r.title,r.edition,absolute(r.archive?.cad.url||r.cad?.url),r.pdf||(r.format==='PDF'?r.url:''),r.sourceUrl,r.archive?.cad.sha256||r.cad?.sha256,r.archive?.cad.bytes||r.cad?.bytes,r.cad?.version,r.cad?.note,r.archive?'ZIP member':r.cad?.format,[...nativeFormats(r)].join(' + '),r.cad?(r.cad.sds?'SDS':'Agency'):'',r.url,r.category,r.state,r.sheetHash,r.sheetBytes,r.cad?.insunits,unitLabel(r.cad),unitNote(r.cad),companions.get(r)?.map(x=>x.code).join(' / '),r.guide,
        ...(hasBase(r.cad)?r.cad.insbase:['','','']),direct(r)?baseLabel(r.cad):'',
        r.member?.join(' / '),r.archive?r.cad.sha256:'',r.archive?r.cad.bytes:'',r.cad?.exportHold||r.cad?.hatchNote])];
    const q=v=>typeof v==='number'&&Number.isFinite(v)?'"'+v+'"':'"'+String(v??'').replace(/^([\s]*[=+@-])/,"'$1").replaceAll('"','""')+'"';
    const url=URL.createObjectURL(new Blob(['\uFEFF'+lines.map(line=>line.map(q).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
    const a=document.createElement('a');a.href=url;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
  }
  const zip=btn('CAD archives',()=>toggleMode('zip'));
  const zipDWG=btn('DWG archives',()=>toggleMode('zip-dwg'));
  const zipDGN=btn('DGN archives',()=>toggleMode('zip-dgn'));
  const dgn=btn('DGN files',()=>toggleMode('dgn'));
  const csv=btn('Export all saved',()=>downloadList(rows.filter(r=>saved.has(idFor(r))),'SDS-agency-drawings.csv'));
  tools.append(only,zip,zipDWG,zipDGN,dgn,basket,csv,report);
  root.querySelector('.wc-bar').before(tools);
  // Filter actual header values, never words such as “feet” in a sheet title.
  const review=make('div',''),label=make('label','DWG checks'),units=make('select','');
  review.className='wc-review';review.hidden=true;
  units.id='wc-units';label.htmlFor=units.id;
  const unitOptions={'':'All units',caution:'Inches or unitless',offset:'Base off origin',...unitNames};
  for(const [key,name] of Object.entries(unitOptions))units.add(new Option(name,key));
  units.value=Object.hasOwn(unitOptions,params.get('units'))?params.get('units'):'';
  units.onchange=()=>filter();
  const exportDWGs=btn('Export DWG list',()=>downloadList(matches.filter(direct),'SDS-DWG-unit-review.csv'));
  review.append(label,units,exportDWGs,make('small','Units come from each drawing header. Check a known dimension after inserting.'));
  tools.after(review);
  function filterUnits(subset){
    review.hidden=mode!=='dwg'&&mode!=='saved';
    if(review.hidden){units.value='';return subset}
    const dwgs=subset.filter(direct);
    const hasUnit=(r,k)=>k==='offset'?offset(r.cad):k==='caution'?['inches','unitless'].includes(unitKey(r.cad)):unitKey(r.cad)===k;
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
    make('p','Choose original DWGs, extracted drawings from indexed archives, unopened ZIPs or DGNs. PDF matching is available for sheets marked “PDF check”. Files stay on this device. SHA-256 checks run against all collections, regardless of filters. Inspect a matched DWG to check units and layers or save a working DXF. A match confirms file identity only.'),
    files,meter,summary,controls,found);
  review.after(panel);
  // Group only explicitly numbered, complete, unambiguous sets. A query
  // matching just one member must not disconnect it from the other sheets.
  const companions=new Map();
  function indexSets(){
    const groups=new Map();
    for(const r of rows){
      if(r.set?.id){
        const {id,position,total}=r.set;
        if(typeof id!=='string'||!id||!Number.isInteger(position)||!Number.isInteger(total)||
          position<1||position>total||total<2||total>100)continue;
        const key=JSON.stringify([r.agency,r.state,id]);
        if(!groups.has(key))groups.set(key,[]);
        groups.get(key).push({r,pos:position,total,explicit:true});
        continue;
      }
      const m=r.title.match(/^(.+?)\s+\((\d+) of (\d+)\)$/i);
      if(!m||r.cad?.sds||!r.sourceUrl||+m[3]<2||+m[3]>100)continue;
      const key=JSON.stringify([r.agency,r.state,r.category,r.edition,r.sourceUrl,m[1]]);
      if(!groups.has(key))groups.set(key,[]);
      groups.get(key).push({r,pos:+m[2],total:+m[3]});
    }
    companions.clear();
    for(const group of groups.values()){
      group.sort((a,b)=>a.pos-b.pos);
      if(!group.every(({r,pos,total},i)=>pos===i+1&&total===group.length&&r.code&&
        r.pdf&&hasCAD(r)&&r.cad.format==='DWG'))continue;
      const set=group.map(s=>s.r);
      if([r=>r.code,r=>r.pdf,r=>r.cad.url,idFor].some(key=>new Set(set.map(key)).size!==set.length))continue;
      for(const r of set)companions.set(r,set);
    }
  }
  function addSet(parent,r){
    const set=companions.get(r);
    if(!set)return;
    const box=make('details',''),notice=make('output','');
    const item=r.set?.item||'Sheet',label=r.set?.label?' · '+r.set.label:'';
    box.className='wc-sheets';
    box.append(make('summary',item+' '+(set.indexOf(r)+1)+' of '+set.length+label+' · View set'));
    if(r.set?.context)box.append(make('p',r.set.context));
    for(const item of set){
      const row=make('div','');
      row.append(make('b',item.code+(item===r?' · current':'')),link('Sheet',item.pdf),link('DWG',item.cad.url));
      box.append(row);
    }
    box.append(btn('Save all '+set.length+' drawings',()=>{
      const next=new Set([...saved,...set.map(idFor)]);
      try{localStorage.setItem(storage,JSON.stringify([...next]));saved=next;}
      catch{notice.textContent='Storage unavailable.';return}
      filter();report.textContent='Saved all '+set.length+' drawings in this set.';
      if(parent.isConnected)notice.textContent=report.textContent;
    }),notice);
    parent.append(box);
  }

  function inspectButton(file,r){
    return btn('Inspect DWG',()=>inspect(file,r));
  }
  const unitName=u=>({0:'Unitless',1:'Inches',2:'Feet',4:'Millimeters',5:'Centimeters',6:'Meters'})[u]||
    (Number.isInteger(u)?'INSUNITS '+u:'Unreported');
  function showArchivePdf(el,r){
    if(r.sheetMember?.length)el.append(make('small','Issued PDF in ZIP · '+r.sheetMember.join(' / ')));
  }
  function inspect(file,r){
    const dlg=make('dialog',''),head=make('div',''),title=make('h2',r.code||r.title);
    const media=make('div',''),status=make('output','Reading the verified DWG…'),facts=make('div','');
    const source=make('div',''),downloads=make('div',''),urls=[];
    let worker,timer;
    dlg.className='wc-inspector';title.id='wc-drawing-title';
    dlg.setAttribute('aria-labelledby',title.id);
    head.append(title,btn('Close',()=>dlg.close()));
    head.className='wc-drawing-head';source.className='wc-links';downloads.className='wc-links';
    if(r.pdf||!r.archive)source.append(link('Source sheet',r.pdf||r.url));
    if(r.sourceUrl)source.append(link('Agency index',r.sourceUrl));
    if(r.guide)source.append(link('Design guide',r.guide));
    if(r.localUrl)source.append(link('View in SDS',r.localUrl));
    dlg.append(head,make('strong',r.title),make('p',[r.agency,r.edition||'Edition unlisted',r.cad.version].filter(Boolean).join(' · ')),source);
    if(r.archive){
      source.append(link('Source ZIP',r.archive.cad.url));
      if(r.revision)source.append(link('Revised sheet · July 2024',r.revision));
      dlg.append(make('small',r.member.join(' / ')));
      showArchivePdf(dlg,r);
    }
    addSet(dlg,r);
    showContext(dlg,r);
    showDependencies(dlg,r);
    showSheetDependencies(dlg,r);
    showCadQA(dlg,r);
    dlg.append(media,status,facts,make('small',r.cad.note||'Review agency terms before use.'),downloads);
    root.append(dlg);dlg.showModal();
    const url=blob=>{const u=URL.createObjectURL(blob);urls.push(u);return u};
    const stop=()=>{clearTimeout(timer);worker?.terminate()};
    dlg.addEventListener('close',()=>{stop();for(const u of urls)URL.revokeObjectURL(u);dlg.remove()},{once:true});
    function save(blob,ext,label){
      const a=make('a',label);
      a.href=url(blob);a.download=(r.code||'drawing').replace(/[^a-z0-9_.()-]/gi,'_')+ext;
      downloads.append(a);
    }
    function fail(message){
      stop();
      status.replaceChildren(make('span',message),btn('Retry',()=>{dlg.close();dlg.remove();inspect(file,r)}));
    }
    function list(label,items){
      if(!items.length)return;
      const box=make('details','');box.append(make('summary',label+' ('+items.length+')'));
      const entries=make('dl','');
      for(const [name,value] of items)entries.append(make('dt',name),make('dd',String(value)));
      box.append(entries);facts.append(box);
    }
    try{
      worker=new Worker('/js/west-inspect.js?v=64358244dbda',{type:'module'});
      timer=setTimeout(()=>fail('Reading timed out. Try again or open the original in AutoCAD.'),45000);
      worker.onerror=()=>fail('The CAD reader could not load. Check your connection.');
      worker.onmessage=({data})=>{
        if(!dlg.open)return;
        if(data.error){fail(data.error);return}
        if(data.original){
          save(data.original,'.dwg','Original DWG');
          const absent=()=>media.replaceChildren(make('small','No readable embedded PNG. See the source sheet.'));
          if(data.preview){
            const img=document.createElement('img');img.alt='Embedded thumbnail for '+r.code;
            img.onerror=absent;img.src=url(data.preview);
            media.append(img,make('small','Embedded DWG navigation thumbnail · saved view only · not an engineering review image'));
          }else absent();
          status.textContent='Reading units, layers and block definitions on this device…';return;
        }
        stop();status.textContent='Decoded drawing inventory';
        const d=data.report,metrics=make('div','');
        metrics.className='wc-metrics';
        for(const [name,v] of [['Insertion units',unitName(d.units)],['Layers',d.layerCount],['Model records',d.model],['Paper records',d.paper]]){
          const item=make('div','');item.append(make('small',name),make('b',String(v)));metrics.append(item);
        }
        facts.append(metrics,make('p','Insertion base · '+(d.base?d.base.join(', '):'Unreported')));
        const risks=d.blocks.filter(([,u])=>u>0&&u!==d.units);
        const unscaled=!d.units;
        const warning=make('p',d.units===0||d.units===null?'Establish drawing scale before insertion.':
          d.units===1?'Check the 12× conversion risk in a feet drawing.':'Confirm a known dimension after insertion.');
        warning.className='wc-unit-check';
        if(risks.length&&unscaled)warning.append(' Named blocks declare '+[...new Set(risks.map(([,u])=>unitName(u).toLowerCase()))].join(', ')+'.');
        else if(risks.length)warning.append(risks.length===1?' One named block definition declares different units.':' '+risks.length+' named block definitions declare different units.');
        if(d.base?.some(x=>Math.abs(x)>1e-9))warning.append(' '+baseHint);
        facts.append(warning);
        list('Paper records by layout',d.sheets);
        list(unscaled?'Blocks with declared units':'Different block units',risks.map(([k,v])=>[k,unitName(v)]));
        list('Model records by layer',d.active);
        list('Model records by type',d.types);
        list('Named block definitions',d.blocks.map(([k,v])=>[k,unitName(v)]));
        const workingDxfHold=r.cad.exportHold||(!data.dxf?
          'Working DXF withheld. Invalid leader data in this conversion. Use the original DWG.':'');
        const reviewNote=workingDxfHold?
          'The browser inventory can omit metadata, fonts and dynamic behavior. Check geometry and scale in the original DWG.':
          'Run AUDIT on the working DXF. Conversion can lose metadata, fonts and dynamic behavior. Check geometry and scale against the original.';
        const caution=make('p',(d.missing?d.missing+' unresolved DXF dictionary references. ':'')+reviewNote);
        if(d.missing)caution.className='wc-unit-check';
        facts.append(make('small','Counts exclude nested objects, vertices and attributes.'+(d.linkedColumns?' Linked text columns are counted with their parent.':'')),caution);
        if(r.cad.hatchNote){
          const hold=make('p',r.cad.hatchNote);hold.className='wc-unit-check wc-hatch';facts.prepend(hold);
        }
        if(workingDxfHold){
          const warning=make('p',workingDxfHold);
          warning.className='wc-unit-check';facts.prepend(warning);
        }else save(data.dxf,'-working.dxf','Working DXF');
      };
      worker.postMessage({file,hash:r.cad.sha256,expectedUnits:r.cad.insunits,expectedBase:r.cad.insbase,hatchDigest:r.cad.hatchDigest});
    }catch{fail('The CAD reader is unavailable in this browser.')}
  }

  function applySeattleUnderlays(raw,evidence){
    const fail=()=>{throw Error('Invalid Seattle underlay evidence')};
    const a=evidence?.archive,records=evidence?.records;
    const badge='3 external PDF underlays · payload unavailable';
    const detail='Definitions were recovered from the official DWGs. The PDF payloads are absent from the official ZIP and retain legacy embedded P: drive paths; SP740 repeats the same 730-named definitions. Native AutoCAD insertion, plot, save/reopen and round-trip checks remain NOT RUN.';
    if(evidence?.version!==1||evidence?.kind!=='seattle-pdf-underlay-evidence'||!a||
      Object.keys(a).sort().join(',')!=='agency,availabilityObservedOn,bytes,code,recoveredUrl,sha256,url'||
      Object.keys(evidence.ui||{}).sort().join(',')!=='badge,detail'||evidence.ui.badge!==badge||evidence.ui.detail!==detail||
      !Array.isArray(records)||records.length!==2||a.availabilityObservedOn!=='2026-12-17'||
      a.agency!=='City of Seattle'||a.code!=='700 Series'||a.bytes!==21515911||
      a.sha256!=='53685d17346256cd231b46829c93f4c21d52c375d63480b9782978b1d5c87946'||
      a.url!=='https://www.seattle.gov/documents/Departments/SPU/construction-resources/standards-guidelines/2023SpecsPlans-CADdrawings/700-Series.zip'||
      a.recoveredUrl!=='https://web.archive.org/web/20260201075955id_/https://www1.seattle.gov/documents/Departments/SPU/construction-resources/standards-guidelines/2023SpecsPlans-CADdrawings/700-Series.zip')fail();
    const parents=raw.filter(r=>r.agency===a.agency&&r.code===a.code&&r.cad?.sha256===a.sha256&&
      r.cad?.bytes===a.bytes&&
      ((r.cad?.officialUrl===a.url&&r.cad.url===a.recoveredUrl)||r.cad?.url===a.url));
    if(parents.length!==1||records.map(r=>r.code).sort().join(',')!=='730,740')fail();
    const expected=[
      ['S-730_StandardHighwaySignsAndMarkingsBook_10-Pavement 4 - 1','S-730_StandardHighwaySignsAndMarkingsBook_10-Pavement 4.pdf','P:\\Tr\\ATr\\Std-Plans2017_Amendments\\CAD Drawings\\A-Plot_Files\\700 Series\\From SDOT\\S-730_StandardHighwaySignsAndMarkingsBook_10-Pavement 4.pdf','8B13','8B14',[10.14516156224454,36.0650327886237,0],[7.2322,7.2322,7.2322],'l',false,true],
      ['W-730_StandardHighwaySignsAndMarkingsBook_10-Pavement 5 - 1','W-730_StandardHighwaySignsAndMarkingsBook_10-Pavement 5.pdf','P:\\Tr\\ATr\\Std-Plans2017_Amendments\\CAD Drawings\\A-Plot_Files\\700 Series\\From SDOT\\W-730_StandardHighwaySignsAndMarkingsBook_10-Pavement 5.pdf','8B7A','8B7B',[32.30860676097384,9.739131895411381,0],[7.319138348522005,7.319138348521998,7.319138348521999],'l',false,true],
      ['L-730_StandardHighwaySignsAndMarkingsBook_10-Pavement 3 - 1','L-730_StandardHighwaySignsAndMarkingsBook_10-Pavement 3.pdf','P:\\Tr\\ATr\\Std-Plans2017_Amendments\\CAD Drawings\\A-Plot_Files\\700 Series\\From SDOT\\L-730_StandardHighwaySignsAndMarkingsBook_10-Pavement 3.pdf','8B7E','8B7F',[15.36015421466888,35.85079550252281,0],[7.288719580960183,7.288719580960177,7.288719580960176],'C-DETL-NPLT',true,false]
    ];
    const fields=['adjustForBackground','basename','clipping','contrast','definitionHandle','definitionName','definitionNoLoad','effectiveDisplay','fade','insert','layer','layerFrozen','layerPlot','monochrome','page','payloadBundled','publicPayloadUrl','referenceCount','referenceHandle','rotation','scale','sourcePath','space','underlayOn'].sort().join(',');
    const parent=parents[0],underlays=JSON.stringify(records[0].pdfUnderlays),joined=[];
    if(!Array.isArray(records[0].pdfUnderlays)||records[0].pdfUnderlays.length!==3)fail();
    for(const record of records){
      if(Object.keys(record).sort().join(',')!=='code,member,memberBytes,memberSha256,pdfUnderlays,qa'||
        !Array.isArray(record.pdfUnderlays)||record.pdfUnderlays.length!==3||
        JSON.stringify(record.pdfUnderlays)!==underlays||
        Object.keys(record.qa||{}).sort().join(',')!=='insertion,plot,roundTrip,saveReopen'||
        !['insertion','plot','saveReopen','roundTrip'].every(k=>record.qa[k]==='NOT RUN'))fail();
      const names=new Set(),handles=new Set();
      for(const [i,u] of record.pdfUnderlays.entries()){
        const [definitionName,basename,sourcePath,definitionHandle,referenceHandle,insert,scale,layer,layerFrozen,effectiveDisplay]=expected[i];
        if(Object.keys(u).sort().join(',')!==fields||u.definitionName!==definitionName||u.basename!==basename||
          u.sourcePath!==sourcePath||
          u.definitionHandle!==definitionHandle||u.referenceHandle!==referenceHandle||u.page!=='1'||u.space!=='model'||
          !Array.isArray(u.insert)||u.insert.length!==3||!u.insert.every(Number.isFinite)||
          !Array.isArray(u.scale)||u.scale.length!==3||!u.scale.every(Number.isFinite)||
          JSON.stringify(u.insert)!==JSON.stringify(insert)||JSON.stringify(u.scale)!==JSON.stringify(scale)||
          u.rotation!==0||u.clipping!==false||u.layer!==layer||u.layerPlot!==false||u.layerFrozen!==layerFrozen||
          u.underlayOn!==true||u.effectiveDisplay!==effectiveDisplay||u.contrast!==100||u.fade!==0||
          u.monochrome!==false||u.adjustForBackground!==true||u.definitionNoLoad!==true||
          u.referenceCount!==1||u.payloadBundled!==false||u.publicPayloadUrl!==null)fail();
        names.add(u.basename);handles.add(u.definitionHandle);handles.add(u.referenceHandle);
      }
      if(names.size!==3||handles.size!==6)fail();
      const members=parent.members?.filter(m=>m.code===record.code&&m.sha256===record.memberSha256&&
        m.bytes===record.memberBytes&&m.member?.length===1&&m.member[0]===record.member);
      if(members?.length!==1||Object.hasOwn(members[0],'dependencyEvidence'))fail();
      joined.push([members[0],record]);
    }
    for(const [member,record] of joined)member.dependencyEvidence={
      badge:evidence.ui.badge,detail:evidence.ui.detail,underlays:record.pdfUnderlays,qa:record.qa
    };
    return raw;
  }
  function indexFile(r,hash,bytes,format){
    if(!hash||!bytes)return;
    if(!byHash.has(hash))byHash.set(hash,[]);
    byHash.get(hash).push({r,bytes,format});sizes.add(bytes);
  }
  // Extracted DWGs can be inspected but never treated as direct downloads.
  // Saved selections point to the enclosing archive. No ZIP is unpacked here.
  const memberRows=new Map(),seattle2023=new Map();
  function archiveSheet(parent,m){
    const pdf=m.sheetMember?.length?'':archivePage(parent.pdf,m.page);
    return {agency:parent.agency,category:parent.category,state:parent.state,
      edition:m.date+' · '+parent.edition,sourceUrl:parent.sourceUrl,guide:parent.guide,
      code:m.code,title:m.title,spec:m.spec,page:m.page,date:m.date,sheetNote:m.sheetNote,member:m.member,url:pdf||parent.cad.url,pdf,archive:parent,
      sheetMember:m.sheetMember,sheetHash:m.sheetHash,sheetBytes:m.sheetBytes,
      contextNote:m.contextNote,dependencyEvidence:m.dependencyEvidence,
      cad:{format:'DWG',sha256:m.sha256,bytes:m.bytes,version:m.version,insunits:m.insunits,
        insbase:m.insbase,hatchDigest:m.hatchDigest,hatchNote:m.hatchNote,exportHold:m.exportHold||parent.cad.memberExportHold,
        qa:m.qa,note:[parent.cad.note,m.spec,m.sheetNote,m.revision].filter(Boolean).join(' ')},revision:m.revision};
  }
  function archiveList(parent,body){
    const members=memberRows.get(parent);
    if(!members)return;
    const box=make('details',''),entries=make('div','');
    box.className='wc-archive';
    box.append(make('summary',members.length+' indexed DWGs in ZIP · Find a sheet'),
      ...(parent.category==='CAD archive'?[]:[make('p',parent.cad.note)]),
      make('p','Extract the ZIP, then choose a DWG under Identify downloaded CAD files. Saving a match saves the archive.'),
      btn('Export member list',()=>downloadList(members,'SDS-archive-members.csv')));
    const filter=document.createElement('input');
    filter.type='search';filter.placeholder='Drawing number, title or filename';
    filter.setAttribute('aria-label','Find a drawing in '+parent.code);
    const drawMembers=()=>{
      const words=filter.value.split(/\s+/).map(norm).filter(Boolean);
      entries.replaceChildren();
      for(const sheet of members){
        const text=norm([sheet.code,sheet.title,...sheet.member].join(' '));
        if(!words.every(w=>text.includes(w)))continue;
        const row=make('div','');
        const label=sheet.code+' · '+sheet.title;
        row.append(sheet.pdf?link(label,sheet.pdf):make('b',label),make('small',sheet.member.join(' / ')));
        showArchivePdf(row,sheet);
        if(sheet.cad.hatchNote)row.append(make('small',sheet.cad.hatchNote));
        if(sheet.cad.exportHold&&sheet.cad.exportHold!==parent.cad.memberExportHold)row.append(make('strong',sheet.cad.exportHold));
        if(sheet.page)row.append(make('small',['Page '+sheet.page,sheet.date,unitLabel(sheet.cad),sheet.spec].filter(Boolean).join(' · ')));
        if(sheet.sheetNote)row.append(make('small',sheet.sheetNote));
        if(sheet.revision)row.append(link('Revised sheet · July 2024',sheet.revision));
        showContext(row,sheet);
        showDependencies(row,sheet);
        showSheetDependencies(row,sheet);
        showCadQA(row,sheet);
        entries.append(row);
      }
      if(!entries.childElementCount)entries.append(make('small','No matching sheets in this archive.'));
    };
    filter.oninput=drawMembers;box.ontoggle=()=>{if(box.open)drawMembers()};
    box.append(filter,entries);body.append(box);
  }
  function indexFiles(){
    byHash.clear();sizes.clear();memberRows.clear();seattle2023.clear();
    for(const r of rows){
      indexFile(r,r.sheetHash,r.sheetBytes,'PDF');
      if(!hasCAD(r))continue;
      const c=r.cad;
      indexFile(r,c.sha256,c.bytes,c.format);
      if(c.format==='ZIP'&&r.members?.length){
        const items=r.members.map(m=>archiveSheet(r,m));
        memberRows.set(r,items);
        if(r.agency==='City of Seattle'&&r.edition.startsWith('2023 '))
          for(const item of items)seattle2023.set(item.code.toUpperCase(),item);
        for(const item of items){
          indexFile(item,item.cad.sha256,item.cad.bytes,'DWG');
          indexFile(item,item.sheetHash,item.sheetBytes,'PDF');
        }
      }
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
          identified.add(idFor(r.archive||r));
          const meta=[r.agency,r.code,r.edition||'Edition unlisted',format+' matched'].filter(Boolean);
          item.append(make('span',meta.join(' · ')),r.archive&&!r.pdf?make('b',r.title):link(r.title,r.pdf||r.url));
          if(r.archive)item.append(link('Source ZIP',r.archive.cad.url),make('small',r.member.join(' / ')+' · Saves the parent ZIP.'));
          showArchivePdf(item,r);
          if(format==='PDF'&&r.cad?.url)item.append(link('Get '+r.cad.format,r.cad.url));
          if(r.sourceUrl&&r.sourceUrl!==(r.pdf||r.url))item.append(link('Agency index',r.sourceUrl));
          if(r.guide)item.append(link("Design guide",r.guide));
          if(format==='DWG')item.append(inspectButton(file,r));
          addSet(item,r);
          showUnits(item,r.cad);
          showContext(item,r);
          showDependencies(item,r);
          showSheetDependencies(item,r);
          showCadQA(item,r);
          if(r.revision)item.append(link('Revised sheet · July 2024',r.revision));
          if(r.cad?.exportHold)item.append(make('strong',r.cad.exportHold));
          if(r.cad?.note)item.append(make('small',r.cad.note));
        }
      }
      found.append(item);meter.value++;summary.textContent=totals();
    }
    add.disabled=!identified.size;add.textContent='Save matches ('+identified.size+')';
  };

  function updateFormats(scoped){
    for(const [next,control,label] of [['dwg',only,'DWG files'],['zip',zip,'CAD archives'],['zip-dwg',zipDWG,'DWG archives'],['zip-dgn',zipDGN,'DGN archives'],['dgn',dgn,'DGN files']]){
      const n=scoped.filter(r=>modeMatch(r,next)).length;
      control.textContent=label+' ('+n+')';
      control.setAttribute('aria-label',label);
      control.setAttribute('aria-description',n+' in this selection');
      control.setAttribute('aria-pressed',String(mode===next));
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
    const officialLegend=r.agency==='San Francisco Public Utilities Commission'&&r.code==='RWH';
    const dwg=link(officialLegend?'Open official DWG ↗':c.sds?'SDS sign DWG ↗':c.format==='ZIP'?archiveDownloadLabel(r):c.format+' ↗',c.url);dwg.className='wc-download';actions.prepend(dwg);
    const pdf=r.pdf||(r.format==='PDF'?r.url:null);
    if(pdf&&r.url!==pdf)actions.append(link('PDF sheet ↗',pdf));
    if(r.category==='CAD archive'){
      body.append(make('small',r.cad.note));
      if(r.amendments)actions.append(link('2024 amendments',r.amendments));
    }
    addSet(body,r);archiveList(r,body);showSeparateCadFiles(body,r);
    showUnits(body,c,r.agency==='San Francisco Public Utilities Commission'&&r.code==='RWH');
    showContext(body,r);
    showSheetDependencies(body,r);
    showCadQA(body,r);
    const info=make('details','');
    const meta=make('summary',[c.version,c.bytes?Math.round(c.bytes/1024)+' KB':'','Verify file'].filter(Boolean).join(' · '));
    const input=document.createElement('input');input.type='file';input.setAttribute('aria-label','Verify '+r.code+' on this device');
    const out=make('output','Choose the downloaded file to compare it locally.');
    input.onchange=async()=>{
      const f=input.files[0];if(!f){out.replaceChildren();return}
      out.textContent='Checking file…';
      try{
        const match=(!c.bytes||f.size===c.bytes)&&await digestFile(f)===c.sha256;
        if(f!==input.files[0])return;
        out.textContent=match?'Exact match to the indexed '+c.format+' file.':'Different file or revision. Confirm with the issuing agency.';
        if(match&&c.format==='DWG')out.append(inspectButton(f,r));
      }catch{out.textContent='Unable to verify this file on this device.'}
    };
    info.append(meta);
    if(direct(r))info.append(make('small','INSBASE · '+(hasBase(c)?c.insbase.join(', '):'Unchecked')));
    info.append(make('small',c.note||'Check usage terms with the agency.'),make('code',c.sha256),input,out);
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
    if(place==='pdx')return r.state==='OR'&&/portland/i.test(r.agency)||r.agency==='PBOT';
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
      for(const source of r.sourceLinks||[])actions.append(link(source.label,source.url));
      if(r.guide){actions.append(link('Design guide',r.guide));body.append(make('small','Template · Adapt to site conditions before use.'))}
      if(r.localUrl)actions.prepend(link(r.cad?.sds?'View in SDS':'View sheet',r.localUrl));
      if(hasCAD(r))cadActions(r,body,actions);
      else{showContext(body,r);showSheetDependencies(body,r);}
      // Historical references are separate from the current sheet. A
      // matching number must never make a 2026 record pass the DWG filter.
      if(r.agency==='City of Seattle'&&r.edition==='2026'&&!hasCAD(r)){
        const past=seattle2023.get(r.code?.toUpperCase());
        if(past){
          const history=make('details','');
          history.className='wc-archive';
          history.append(make('summary','2023 archive · Same plan number'),
            make('p','Earlier edition only. The ZIP contains no verified 2026 replacement.'),
            link('2023 sheet · '+past.code,past.pdf),make('small',past.member.join(' / ')),
            link('2023 DWG ZIP',past.archive.cad.url));
          if(past.revision)history.append(make('p',past.sheetNote),link('Revised sheet · July 2024',past.revision));
          if(past.cad.exportHold)history.append(make('p',past.cad.exportHold));
          body.append(history);
        }
      }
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
    matches=filterUnits(scoped.filter(r=>!mode||(mode==='saved'?saved.has(idFor(r)):modeMatch(r,mode))));
    if(rank)matches.sort((a,b)=>Number(norm(b.code)===rank)-Number(norm(a.code)===rank));
    results.replaceChildren();limit=40;draw();
    for(const b of root.querySelectorAll('nav button'))b.setAttribute('aria-pressed',String(places[b.textContent]===place));
    const p=new URLSearchParams({west:'1'});
    Object.entries({files:mode,units:units.value,place,q:query.value,state:state.value,agency:agency.value,kind:type.value}).forEach(([k,v])=>{if(v)p.set(k,v)});
    history.replaceState(history.state,'','?'+p);
  }
  function reset(next='',keepFormat=false){
    if(!keepFormat)mode='';
    place=next;state.value=['CA','OR','WA'].includes(place)?place:'';
    agency.value=query.value=type.value='';choose();filter();
  }
  async function load(){
    try{
      const [streetName4,streetName6,res,oak,sfpuc,seattle,seattle400,seattle500,seattle600,seattle700,portlandSW302,portlandSW304,portlandSW305,portlandSW300Series,wsdotM201004,wsdotK801002,beaverton2086,washingtonCounty6111,piercePCG11,piercePCG12,oregonCity,dublinCD805,sbmwdW63,washingtonCounty6801,medfordCD972,lidi120,sherwoodS3,oaklandGI8,pierceStreetName,pierceSupports]=await Promise.all([
        fetch('/js/west-beaverton-2303.json?v=f121ef07cf08'),
        fetch('/js/west-beaverton-2304.json?v=717c5508084c'),
        fetch('/js/west-index.json?v=e8da004743f6'),
        fetch('/js/west-oak-lodge.json?v=3f43a9b1a1f4'),
        fetch('/js/west-sfpuc-rwh.json?v=6f707fde8922'),
        fetch('/js/west-seattle-underlays.json?v=0ce38897043c'),
        fetch('/js/west-seattle-400-2023.json?v=ade08e9679fb'),
        fetch('/js/west-seattle-500-2023.json?v=1d5a8a6b27e9'),
        fetch('/js/west-seattle-600-2023.json?v=5f22c2d1e4c4'),
        fetch('/js/west-seattle-700-2023.json?v=d49ed44ab10e'),
        fetch('/js/west-portland-sw302.json?v=91ce1382ca19'),
        fetch('/js/west-portland-sw304.json?v=48a62bb80c01'),
        fetch('/js/west-portland-sw305.json?v=3bea9bbed3c9'),
        fetch('/js/west-portland-sw300-series.json?v=3014952f0141'),
        fetch('/js/west-wsdot-m201004.json?v=dd9bf125b923'),
        fetch('/js/west-wsdot-k801002.json?v=26f2412cf51d'),
        fetch('/js/west-beaverton-2086.json?v=f789991020b7'),
        fetch('/js/west-washington-county-6111.json?v=63bb5babe507'),
        fetch('/js/west-pierce-pcg11.json?v=1842f4edaaf8'),
        fetch('/js/west-pierce-pcg12.json?v=3ff59e8edf2d'),
        fetch('/js/west-oregon-city.json?v=f7403c5022a3'),
        fetch('/js/west-dublin-cd805.json?v=24da06dcfb24'),
        fetch('/js/west-sbmwd-w63.json?v=ea91c3294819'),
        fetch('/js/west-washington-county-6801.json?v=7cf10006331c'),
        fetch('/js/west-medford-cd972.json?v=4ef76a268782'),
        fetch('/js/west-lidi-curb-120.json?v=6fbc53092865'),
        fetch('/js/west-sherwood-s3.json?v=d69e8450b634'),
        fetch('/js/west-oakland-gi-8.json?v=a1e240529948'),
        fetch('/js/west-pierce-pcg13-15.json?v=29973ae1788a'),
        fetch('/js/west-pierce-section-g-supports.json?v=8f6f87931e1b')
      ]);
      if(![streetName4,streetName6,res,oak,sfpuc,seattle,seattle400,seattle500,seattle600,seattle700,portlandSW302,portlandSW304,portlandSW305,portlandSW300Series,wsdotM201004,wsdotK801002,beaverton2086,washingtonCounty6111,piercePCG11,piercePCG12,oregonCity,dublinCD805,sbmwdW63,washingtonCounty6801,medfordCD972,lidi120,sherwoodS3,oaklandGI8,pierceStreetName,pierceSupports].every(response=>response.ok))throw Error();
      const [streetName4Evidence,streetName6Evidence,baseRows,oakRows,sfpucRows,evidence,seattle400Archive,seattle500Archive,seattle600Archive,seattle700Archive,portlandSW302Evidence,portlandSW304Evidence,portlandEvidence,portlandSeriesEvidence,wsdotM201004Evidence,wsdotK801002Evidence,beaverton2086Evidence,washingtonCounty6111Evidence,piercePCG11Evidence,piercePCG12Evidence,oregonCityRows,dublinCD805Record,sbmwdW63Rows,washingtonCounty6801Evidence,medfordCD972Record,lidi120Archive,sherwoodS3Archive,oaklandGI8Archive,pierceStreetNameRows,pierceSupportRows]=await Promise.all([
        streetName4.json(),streetName6.json(),res.json(),oak.json(),sfpuc.json(),seattle.json(),seattle400.json(),seattle500.json(),seattle600.json(),seattle700.json(),portlandSW302.json(),portlandSW304.json(),portlandSW305.json(),portlandSW300Series.json(),wsdotM201004.json(),wsdotK801002.json(),beaverton2086.json(),washingtonCounty6111.json(),piercePCG11.json(),piercePCG12.json(),oregonCity.json(),dublinCD805.json(),sbmwdW63.json(),washingtonCounty6801.json(),medfordCD972.json(),lidi120.json(),sherwoodS3.json(),oaklandGI8.json(),pierceStreetName.json(),pierceSupports.json()
      ]);
      const replacementRows=[streetName4Evidence,streetName6Evidence,portlandSW304Evidence,portlandEvidence,...portlandSeriesEvidence,wsdotM201004Evidence,wsdotK801002Evidence,beaverton2086Evidence,seattle600Archive,seattle700Archive];
      const replacements=new Map(replacementRows.map(row=>[[row.agency,row.code].join('\u0000'),row]));
      if(replacements.size!==replacementRows.length)throw Error();
      for(const key of replacements.keys())if(baseRows.filter(r=>[r.agency,r.code].join('\u0000')===key).length!==1)throw Error();
      const boundedRows=baseRows.map(r=>replacements.get([r.agency,r.code].join('\u0000'))||r);
      const records=[...boundedRows,...oakRows,...sfpucRows];
      for(const addition of [portlandSW302Evidence,washingtonCounty6111Evidence,piercePCG11Evidence,piercePCG12Evidence,seattle400Archive,seattle500Archive,...oregonCityRows,dublinCD805Record,...sbmwdW63Rows,washingtonCounty6801Evidence,medfordCD972Record,lidi120Archive,sherwoodS3Archive,oaklandGI8Archive,...pierceStreetNameRows,...pierceSupportRows]){
        if(records.some(r=>r.agency===addition.agency&&r.code===addition.code))throw Error();
        records.push(addition);
      }
      const raw=applySeattleUnderlays(records,evidence);
      for(const r of raw.filter(r=>Array.isArray(r.sheetDependencies))){
        r.resolvedSheetDependencies=r.sheetDependencies.map(dep=>{
          const hits=raw.filter(candidate=>candidate.agency===dep.agency&&candidate.code===dep.code);
          if(dep.agency!==r.agency||!dep.role||hits.length!==1)throw Error();
          return {role:dep.role,record:hits[0]};
        });
      }
      rows=raw.map(r=>({...r,key:norm([r.code,r.agency,r.title,r.category,r.state,({CA:'California',WA:'Washington',OR:'Oregon'})[r.state],
          ({PBOT:'Portland',ODOT:'Oregon DOT',WSDOT:'Washington DOT',SFMTA:'San Francisco SF', 'San Francisco Public Works':'SF DPW','San Francisco Planning':'SF', 'Santa Clara Valley Transportation Authority':'VTA','Metropolitan Transportation Commission':'MTC'})[r.agency],...r.keywords,...(r.members||[]).map(m=>[m.code,m.title,...m.member].join(' ')),unitLabel(r.cad)].join(' '))}));
      indexFiles();indexSets();
      type.replaceChildren(new Option('All collections',''),...distinct(rows,'category').map(t=>new Option(t,t)));
      place=Object.values(places).includes(params.get('place'))?params.get('place'):'';
      state.value=params.get('state')||'';choose();agency.value=params.get('agency')||'';type.value=params.get('kind')||'';query.value=params.get('q')||'';
      for(const [group,items] of placeGroups){
        const set=make('span');set.className='wc-place-group';set.setAttribute('role','group');set.setAttribute('aria-label',group);
        set.append(make('small',group));
        for(const [label,id] of Object.entries(items)){
          const b=make('button',label);b.onclick=()=>reset(place===id?'':id,true);set.append(b);
        }
        $('nav').append(set);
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

