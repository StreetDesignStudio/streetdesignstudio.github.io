/* One ordered legend per plan sheet; a native block can occur on several sheets. */
(() => {
  if (window.SSSSignCart) return;
  const base='', key='sss-sign-legends-v2', manual='@manual';
  const shell=document.querySelector('[data-sign-cart]'), pick=name=>shell?.querySelector('['+name+']');
  const dialog=pick('data-cart-dialog'), count=pick('data-cart-count'), open=pick('data-cart-open');
  const items=pick('data-cart-items'), status=pick('data-cart-status'), clear=pick('data-cart-clear'), download=pick('data-cart-download');
  const grid=pick('data-legend-grid'), preview=pick('data-legend-preview'), caption=pick('data-legend-caption');
  const previous=pick('data-legend-prev'), next=pick('data-legend-next'), pdf=pick('data-cart-pdf');
  // Upgrade already-published cart shells as well as newly built pages.
  let dwg=pick('data-cart-dwg'), saveLink=pick('data-cart-save');
  if(dialog){
    download.textContent='Download original DWGs';
    if(!dwg){dwg=el('button','Download legend DWG');dwg.type='button';dwg.setAttribute('data-cart-dwg','');download.after(dwg);}
    if(!saveLink){saveLink=el('a');saveLink.setAttribute('data-cart-save','');saveLink.setAttribute('data-no-confirm','');saveLink.hidden=true;status.after(saveLink);}
  }
  const layoutKey='sss-sign-legend-layout-v1', fields={title:pick('data-layout-title'),columns:pick('data-layout-columns'),
    rows:pick('data-layout-rows'),page:pick('data-layout-page'),cellScale:pick('data-layout-scale')};
  const whole=(v,lo,hi,d)=>{if(v==='')return d;const n=Math.round(Number(v));return Number.isFinite(n)?Math.max(lo,Math.min(hi,n)):d;};
  // One layout drives the preview, the DWG legend tables and the PDF chart.
  function layout(){
    return {title:(fields.title?.value||'').trim(),columns:whole(fields.columns?.value,1,8,2),rows:whole(fields.rows?.value,1,24,14),
      page:fields.page?.value||'tabloid-landscape',cellScale:Number(fields.cellScale?.value)||1};
  }
  const perTable=()=>{const l=layout();return l.columns*l.rows;};
  const fileStem=(title,fallback)=>{const t=title.toUpperCase().replace(/[^A-Z0-9]+/g,'-').replace(/^-|-$/g,'');return t||fallback;};
  const nodes=new Map();
  for(const input of document.querySelectorAll('input[data-cart-select]')){
    const id=input.dataset.cartSelect;
    if(!nodes.has(id))nodes.set(id,[]);
    nodes.get(id).push(input);
  }
  let groups=[],selected=new Set(),catalog,catalogRequest,busy=false,persistent=true,tableIndex=0,prepared=null;
  let undoState, search, results, target, undo, fit, retry, total, previewTitle, previewCount, searchIndex;
  let lastGrid,activeResult=-1;
  const setUndo=state=>{undoState=state;if(undo)undo.hidden=!state;};
  const remember=()=>setUndo({list:stored(),tableIndex});
  function clearPrepared(){
    if(prepared)URL.revokeObjectURL(prepared.url);
    prepared=null;
    if(saveLink){saveLink.hidden=true;saveLink.removeAttribute('href');saveLink.removeAttribute('download');saveLink.textContent='';}
  }
  function savePrepared(){
    if(!prepared||!saveLink)return;
    status.textContent=prepared.message;
    // Try the completed download once; its persistent link also works when
    // browser policy requires a fresh click after asynchronous CAD generation.
    try{saveLink.click();}catch{status.textContent=prepared.filename+' is ready. Use the Save link below to download it.';}
  }
  const selectionSignature=(list,settings)=>JSON.stringify({groups:list,layout:settings,area:scopedArea()});
  const idsOf=group=>group.records.map(r=>typeof r==='string'?r:r?.id).filter(id=>typeof id==='string'&&id);
  const scopedArea = () => {
    const params = new URL(location.href).searchParams;
    const area = (params.get('area') || params.get('state') || '').toUpperCase();
    return ['CA','WA','OR','CO','FL','AZ','ID','TX','UT','DC'].includes(area) ? area : '';
  };
  // Both standalone carts preserve scope by selection across saves and removals.
  function selectionScope(sheet, incoming, area) {
    const map = new Map();
    for (const group of [sheet, incoming]) {
      if (!group) continue;
      for (const id of group.records) {
        const byId = group.issuerById;
        const tags = byId && Object.hasOwn(byId,id) ? byId[id] : group.issuerAreas;
        const areas = [...(map.get(id)||[]), ...(Array.isArray(tags)?tags:[])];
        if (group === incoming && area) areas.push(area);
        map.set(id,[...new Set(areas.filter(a=>['CA','WA','OR','CO','FL','AZ','ID','TX','UT','DC'].includes(a)))]);
      }
    }
    sheet.records = [...map.keys()];
    const tags = [...new Set([...map.values()].flat())];
    if (tags.length) {
      sheet.issuerById = Object.fromEntries(map);
      sheet.issuerAreas = tags;
    } else {
      delete sheet.issuerById;
      delete sheet.issuerAreas;
    }
    return sheet;
  }
  const cleaned=list=>(Array.isArray(list)?list:[]).filter(g=>g&&typeof g.sheetId==='string'&&Array.isArray(g.records))
    .map(g=>selectionScope({sheetId:g.sheetId,issuerById:g.issuerById,issuerAreas:g.issuerAreas,
      label:g.sheetId===manual?'Sign legend':String(g.label||g.sheetId),records:idsOf(g)})).filter(g=>g.records.length);
  // Every legend is kept in sign-code order (R1-1, R1-2, R1-10P, R2-1 ...), so charts are always alphabetized.
  const natural=code=>String(code).toUpperCase().match(/\d+|[^\d]+/g)||[];
  function compareCodes(a,b){
    const x=natural(a),y=natural(b);
    for(let i=0;i<Math.max(x.length,y.length);i++){
      if(x[i]===undefined)return -1;if(y[i]===undefined)return 1;
      const nx=/^\d/.test(x[i]),ny=/^\d/.test(y[i]);
      if(nx&&ny&&+x[i]!==+y[i])return +x[i]-+y[i];
      if(nx!==ny)return nx?-1:1;
      if(x[i]!==y[i])return x[i]<y[i]?-1:1;
    }
    return 0;
  }
  const codeOf=id=>catalog?.get(id)?.code||id;
  const alphabetize=list=>list.map(g=>({...g,records:[...g.records].sort((a,b)=>compareCodes(codeOf(a),codeOf(b))||compareCodes(a,b))}));
  function stored(){
    if(!persistent)return cleaned(groups);
    try{
      const saved=localStorage.getItem(key);
      if(saved!==null)return cleaned(JSON.parse(saved));
      return cleaned([{sheetId:manual,label:'Sign legend',records:JSON.parse(localStorage.getItem('sss-selected-sign-dwgs-v1')||'[]')}]);
    }catch{return cleaned(groups);}
  }
  function el(tag,text){const node=document.createElement(tag);if(text!==undefined)node.textContent=text;return node;}
  function button(text,title){
    const b=el('button',text);b.type='button';b.setAttribute('aria-label',title);return b;
  }
  async function options(){
    if(catalog)return catalog;
    if(!catalogRequest)catalogRequest=fetch(base+'/data/sign-block-options.json',{cache:'no-cache'}).then(response=>{
      if(!response.ok)throw Error('The sign file list could not load. Try again.');
      return response.json();
    }).then(records=>catalog=new Map(records.map(r=>[r.id,r]))).catch(error=>{catalogRequest=null;throw error;});
    return catalogRequest;
  }
  // Hydrate the same shell in new builds and retained publication snapshots.
  function enhanceDialog(){
    const header=dialog.querySelector('header'),footer=dialog.querySelector('footer');
    const workspace=dialog.querySelector('.sign-cart-workspace'),order=items.parentElement;
    const heading=pick('data-cart-order-label'),close=pick('data-cart-close');
    header.querySelector('h2').textContent='Sign legend';
    total=el('span');total.className='cart-total';total.setAttribute('aria-live','polite');close.before(total);
    header.querySelector('h2').tabIndex=-1;
    close.textContent='×';close.setAttribute('aria-label','Close sign legend');
    if(open.firstChild?.nodeType===3)open.firstChild.nodeValue='Review legend ';
    const body=el('div');body.className='cart-body';workspace.before(body);
    body.append(workspace);workspace.prepend(order);
    const tools=el('div');tools.className='cart-list-tools';
    heading.textContent='Selected signs';clear.textContent='Clear all';
    undo=button('Undo','Undo last change');undo.hidden=true;undo.dataset.cartUndo='';
    undo.addEventListener('click',()=>{
      if(!undoState||busy)return;
      const restore=undoState;setUndo(null);tableIndex=restore.tableIndex;search.value='';store(restore.list);search.focus();
    });
    tools.append(heading,undo,clear);
    search=el('input');search.type='search';search.autocomplete='off';search.dataset.cartSearch='';
    search.placeholder='Add by code or name';search.setAttribute('aria-label','Add by sign code or name');
    search.setAttribute('role','combobox');search.setAttribute('aria-autocomplete','list');
    results=el('ul');results.id='cart-search-results';results.hidden=true;results.setAttribute('role','listbox');
    search.setAttribute('aria-controls',results.id);search.setAttribute('aria-expanded','false');
    search.addEventListener('input',findSigns);
    search.addEventListener('keydown',e=>{
      if(results.hidden||e.isComposing)return;
      if(e.key==='Escape'){e.preventDefault();search.value='';findSigns();return;}
      if(e.key==='Enter'){e.preventDefault();addResult(results.children[activeResult]);return;}
      if(e.key==='ArrowDown'||e.key==='ArrowUp'){
        e.preventDefault();
        chooseResult(activeResult+(e.key==='ArrowDown'?1:-1));
      }
    });
    results.addEventListener('click',e=>addResult(e.target.closest('[data-add-record]')));
    target=el('select');target.setAttribute('aria-label','Add signs to sheet');target.hidden=true;
    target.addEventListener('change',()=>{
      tableIndex=tablesFor(groups).findIndex(t=>t.group.sheetId===target.value);drawPreview();findSigns();
    });
    order.prepend(tools,target,search,results);
    previewTitle=el('strong');previewTitle.className='legend-table-title';grid.before(previewTitle);
    previewCount=el('span');previewCount.className='legend-page';previous.after(previewCount);
    preview.prepend(pick('data-legend-nav'));
    const layoutFields=pick('data-legend-layout');
    body.append(layoutFields);fields.title.placeholder='Sign legend';
    fit=button('Fit rows','Fit rows to the largest sheet');fit.title='Use just enough rows for the largest sheet, up to 24.';
    fit.addEventListener('click',()=>{
      fields.rows.value=Math.min(24,Math.max(1,...groups.map(g=>Math.ceil(g.records.length/layout().columns))));
      updateLayout();
    });
    const pdfOptions=el('details');pdfOptions.className='cart-pdf-options';
    const options=el('div');options.append(fields.page.parentElement,fields.cellScale.parentElement);
    pdfOptions.append(el('summary','PDF settings'),options);
    dwg.title='Download this original or use ZIP for several signs.';
    layoutFields.append(fit,pdfOptions);
    const feedback=el('div');feedback.className='cart-feedback';footer.before(feedback);
    retry=button('Retry','Reload sign list');retry.hidden=true;retry.addEventListener('click',show);
    const audit=button('CAD report','Save file checks for selected signs');
    audit.dataset.cartAudit='';
    audit.addEventListener('click',()=>exportLegend('review'));
    feedback.append(status,retry,saveLink,audit);
    pdf.textContent='PDF';pdf.title='Download PDF chart';pdf.setAttribute('aria-label',pdf.title);
    download.replaceChildren(el('span','Original DWGs · '),'ZIP');
    download.title='ZIP with original DWGs and the inspection report';
    download.setAttribute('aria-label',download.title);
    dwg.textContent='Original DWG';
    const hint=el('small','ZIP contains original DWGs and file checks.');
    footer.replaceChildren(hint,pdf,download,dwg);
  }
  function describe(record){
    const detail=el('span');detail.className='cart-line-label';
    const title=el('strong',record.code);
    if(record.sizeLabel)title.append(el('span',record.sizeLabel));
    detail.append(title);
    if(record.name&&record.name!==record.code)detail.append(el('small',record.name));
    return detail;
  }

  // Search indexes only available native blocks. Never infer a record from the
  // card's base code: e.g. each posted speed is its own immutable drawing.
  const compact=s=>String(s).toLowerCase().replace(/[^a-z0-9]/g,'');
  function chooseResult(n){
    const rows=results.querySelectorAll('[data-add-record]');
    if(!rows.length)return;
    rows[activeResult]?.setAttribute('aria-selected','false');
    activeResult=Math.max(0,Math.min(rows.length-1,n));
    const row=rows[activeResult];
    row.setAttribute('aria-selected','true');search.setAttribute('aria-activedescendant',row.id);
    row.scrollIntoView({block:'nearest'});
  }
  function findSigns(){
    if(!search)return;
    const query=search.value.trim().toLowerCase(),key=compact(query);
    const speed=/^(?:(?:speed(?: *limit)?|r2-1)[ (.-]*)?(\d{1,2}) *(?:mph)?\)?$/.exec(query);
    const speedCode=speed?'R2-1('+speed[1]+')':'';
    pick('data-cart-order-label').textContent=query?'Matching signs':'Selected signs';
    clear.hidden=!!query||!selected.size;
    results.hidden=!query;items.hidden=!!query;activeResult=-1;
    search.setAttribute('aria-expanded',String(!!query));search.removeAttribute('aria-activedescendant');
    results.replaceChildren();
    if(!query||!catalog)return;
    if(!searchIndex)searchIndex=[...catalog.values()].map(r=>({
      r,code:compact(r.code),aliases:[r.blockName,...(r.aliases||[])].filter(Boolean).map(compact),
      words:(r.name+' '+r.code+' '+r.blockName).toLowerCase()
    }));
    const terms=query.split(/\s+/).filter(t=>t!=='and');
    const ranked=[];
    for(const entry of searchIndex){
      const {r,code,aliases,words}=entry;
      // Keep all posted speeds together. Base-code aliases occur on only
      // some of the nine records and must not bias the first result.
      const rank=r.code.toLowerCase()===query||speedCode===r.code?0:
        key==='r21'&&/^R2-1\(\d+\)$/.test(r.code)?1:
        code===key?2:aliases.includes(key)?3:key&&code.startsWith(key)?4:
        terms.every(t=>words.includes(t))?5:-1;
      if(rank>=0)ranked.push({r,rank});
    }
    ranked.sort((a,b)=>a.rank-b.rank||compareCodes(a.r.code,b.r.code));
    if(ranked.length>30)pick('data-cart-order-label').textContent='Top 30 of '+ranked.length+' matches';
    const current=new Set(groups.find(g=>g.sheetId===target.value)?.records);
    for(const {r} of ranked.slice(0,30)){
      const row=el('li');row.dataset.addRecord=r.id;row.id='cart-result-'+results.children.length;
      row.setAttribute('role','option');row.setAttribute('aria-selected','false');
      row.setAttribute('aria-disabled',String(current.has(r.id)));
      row.append(describe(r),el('span',current.has(r.id)?'Added':'+ Add'));results.append(row);
    }
    if(!ranked.length)results.append(el('li','No matching DWGs. Try a different code or name.'));
    else if(ranked.length===1||(ranked[0].rank<ranked[1].rank&&ranked[0].rank<=2))chooseResult(0);
    results.scrollTop=0;
  }
  function addResult(row){
    if(!row?.dataset.addRecord||busy)return;
    const id=row.dataset.addRecord,list=stored(),sheetId=target.value||manual;
    let g=list.find(group=>group.sheetId===sheetId);
    if(!g&&sheetId===manual){g={sheetId:manual,label:'Sign legend',records:[]};list.unshift(g);}
    if(!g||g.records.includes(id))return;
    remember();selectionScope(g,{records:[id]},scopedArea());
    search.value='';
    tableIndex=tablesFor(alphabetize(list)).findIndex(t=>t.group.sheetId===sheetId&&t.records.includes(id));
    store(list);search.focus();
    [...items.children].find(li=>li.dataset.group===sheetId&&li.dataset.recordId===id)?.scrollIntoView({block:'nearest'});
  }

  function tablesFor(list){
    const tables=[],size=perTable();
    for(const group of list){
      for(let i=0;i<group.records.length;i+=size)tables.push({group,records:group.records.slice(i,i+size),number:1+i/size,total:Math.ceil(group.records.length/size)});
    }
    return tables;
  }
  function drawPreview(){
    const tables=tablesFor(groups);
    preview.hidden=!tables.length;
    if(!tables.length||!catalog){grid.replaceChildren();lastGrid=null;preview.hidden=true;return;}
    tableIndex=Math.max(0,Math.min(tables.length-1,tableIndex));
    const t=tables[tableIndex],l=layout(),label=t.group.label;
    if(target&&target.value!==t.group.sheetId){target.value=t.group.sheetId;findSigns();}
    const title=l.title||label;
    if(previewTitle)previewTitle.textContent=title.toUpperCase()+(t.total>1?' ('+t.number+' OF '+t.total+')':'');
    if(previewCount)previewCount.textContent=(tableIndex+1)+' / '+tables.length;
    caption.textContent=(t.group.sheetId===manual?'Preview':label)+' · '+l.columns+' × '+l.rows;
    pick('data-legend-nav').hidden=tables.length===1;
    previous.disabled=tableIndex===0;next.disabled=tableIndex===tables.length-1;
    // Keep verified canvases attached while typing a title or preparing a file.
    const identity=JSON.stringify([!!catalog,l.columns,l.rows,t.records]);
    if(lastGrid===identity)return;
    lastGrid=identity;
    const fragment=document.createDocumentFragment();
    grid.style.gridTemplateColumns='repeat('+l.columns+',minmax(0,1fr))';
    grid.style.width='clamp('+(l.columns*64)+'px, 100%, '+(l.columns*84)+'px)';
    for(let i=0;i<l.columns*l.rows;i++){
      const cell=el('div');cell.dataset.legendCell=String(i+1);
      if(i<t.records.length){
        const id=t.records[i],record=catalog?.get(id);cell.dataset.recordId=id;cell.title=record?.code||id;
        if(record?.preview){const image=el('img');image.src=base+record.preview;image.alt='';cell.append(image);}
        cell.append(el('span',record?.code||'…'));
      }else cell.setAttribute('aria-hidden','true');
      fragment.append(cell);
    }
    grid.replaceChildren(fragment);
    if(grid.parentElement)grid.parentElement.scrollTop=0;
  }
  function review(){
    if(!dialog?.open)return;
    const fragment=document.createDocumentFragment();
    if(target){
      target.replaceChildren();
      target.hidden=groups.length<2;
      fields.title.placeholder=groups.length>1?'Use sheet names':(groups[0]?.label||'Sign legend');
      for(const group of groups){
        const option=el('option','Add to '+group.label);option.value=group.sheetId;target.append(option);
      }
      const n=groups.reduce((sum,g)=>sum+g.records.length,0);
      total.textContent=n+' sign'+(n===1?'':'s')+(groups.length>1?' · '+groups.length+' sheets':'');
      search.disabled=busy;target.disabled=busy;undo.disabled=busy;
      fit.disabled=!selected.size;
      const layoutFields=pick('data-legend-layout');layoutFields.hidden=!selected.size;
      if(!n)fragment.append(el('li',catalog?'Search for a sign above or add one from the library.':'Loading signs…'));
    }
    for(const group of groups){
      if(groups.length>1 || group.sheetId!==manual){
        const heading=el('li',group.label);heading.className='cart-sheet-heading';fragment.append(heading);
      }
      group.records.forEach(id=>{
        const r=catalog?.get(id),li=el('li');
        li.dataset.group=group.sheetId;li.dataset.recordId=id;
        const description=r?describe(r):el('span',catalog?'Removed from the catalog':'Loading…');
        if(!r&&catalog)li.className='cart-missing';
        const b=button('×','Remove '+(r?.code||id)+' from '+group.label);
        b.setAttribute('data-cart-remove',id);b.title='Remove';b.disabled=busy;
        li.append(description,b);fragment.append(li);
      });
    }
    items.replaceChildren(fragment);drawPreview();findSigns();
    const missing=catalog&&[...selected].some(id=>!catalog.has(id));
    clear.disabled=busy||!selected.size;
    download.disabled=busy||!selected.size||!catalog||missing;
    const audit=pick('data-cart-audit');
    if(audit)audit.disabled=download.disabled;
    if(pdf)pdf.disabled=download.disabled;
    if(dwg){dwg.disabled=download.disabled;dwg.hidden=selected.size!==1;}
    const layoutFields=pick('data-legend-layout');if(layoutFields)layoutFields.disabled=busy;
    if(missing)status.textContent='Remove signs that are no longer in the catalog, then export.';
    if(!persistent&&!status.textContent)status.textContent='Browser storage is unavailable. Your edits will only last on this page.';
  }
  function sync(updated){
    const live=cleaned(updated),ids=new Set(live.flatMap(g=>g.records));
    if(prepared&&selectionSignature(live,layout())!==prepared.selection){
      clearPrepared();
      if(status)status.textContent='';
    }
    const manualIds=new Set(live.find(g=>g.sheetId===manual)?.records);
    for(const id of new Set([...selected,...ids]))for(const input of nodes.get(id)||[]){
      input.checked=manualIds.has(id);input.indeterminate=ids.has(id)&&!manualIds.has(id);
      input.title=input.indeterminate?'On an imported sheet. Edit its placement in Review legend.':'';
    }
    groups=live;selected=ids;
    if(count){
      const placements=groups.reduce((s,g)=>s+g.records.length,0);
      count.textContent=String(placements);
      open.setAttribute('aria-label','Review sign legend ('+placements+' placement'+(placements===1?'':'s')+')');
    }
    window.dispatchEvent(new CustomEvent('sds-legend-change',{detail:{ids:[...manualIds]}}));
    review();
  }
  function store(updated){
    const live=alphabetize(cleaned(updated));
    try{localStorage.setItem(key,JSON.stringify(live));}catch{persistent=false;}
    if(status)status.textContent=prepared?prepared.message:'';
    sync(live);
  }
  function toggle(id,on){
    if(typeof id!=='string'||!id)return;
    setUndo(null);
    const list=stored();
    if(on){
      let g=list.find(x=>x.sheetId===manual);if(!g){g={sheetId:manual,label:'Sign legend',records:[]};list.unshift(g);}
      if(!g.records.includes(id))selectionScope(g,{records:[id]},scopedArea());
    }else {
      const g=list.find(x=>x.sheetId===manual);
      if(g)g.records=g.records.filter(x=>x!==id);
    }
    store(list);
  }
  async function show(){
    if(!dialog){location.assign(base+'/signs/?cart=1');return;}
    if(!dialog.open){
      dialog.showModal();
      (search||dialog.querySelector?.('header h2'))?.focus({preventScroll:true});
    }
    if(!busy)status.textContent=prepared?.message||'';
    if(retry)retry.hidden=true;
    review();
    if(busy)return;
    try{await options();}
    catch{
      status.textContent='Could not load the sign list. Check your connection and retry.';
      if(retry)retry.hidden=false;
      return;
    }
    // Signs saved from an earlier catalog may no longer exist under that
    // record. Drop them so the rest of the cart can still be exported.
    const kept=stored().map(g=>({...g,records:g.records.filter(id=>catalog.has(id))}));
    const gone=stored().reduce((n,g)=>n+g.records.length,0)-kept.reduce((n,g)=>n+g.records.length,0);
    store(kept);
    if(gone)status.textContent=gone+(gone===1?' saved sign is':' saved signs are')+' no longer in the catalog and '+(gone===1?'was':'were')+' removed. Add '+(gone===1?'it':'them')+' again from the library.';
  }
  async function importGroups(input,{mode='merge',open:openCart=true}={}){
    if(!['merge','replace'].includes(mode))throw Error('Choose merge or replace.');
    const incoming=cleaned(input),valid=await options();
    if(!incoming.length)throw Error('Choose at least one sign to import.');
    const unknown=incoming.flatMap(g=>g.records).find(id=>!valid.has(id));
    if(unknown)throw Error('Drawing unavailable: '+unknown);
    const list=mode==='replace'?[]:stored();
    for(const g of incoming){
      if(g.sheetId===manual)throw Error('Use a sheet identifier for imported signs.');
      const existing=list.find(x=>x.sheetId===g.sheetId);
      if(existing){existing.label=g.label;selectionScope(existing,g,scopedArea());}
      else list.push(selectionScope({sheetId:g.sheetId,label:g.label,records:[]},g,scopedArea()));
    }
    setUndo(null);tableIndex=0;store(list);if(openCart)await show();
    return cleaned(groups);
  }
  if(items?.parentElement)enhanceDialog();
  // A saved project includes manual selections as well as imported sheets.
  // Report a failed write before changing the live legend so the block cart can roll back.
  function restoreProject(list){
    if(busy)throw Error('Finish the legend download first.');
    const live=alphabetize(cleaned(list));
    localStorage.setItem(key,JSON.stringify(live));
    persistent=true;setUndo(null);tableIndex=0;sync(live);
  }
  window.SSSSignCart={importGroups,toggle,getGroups:()=>cleaned(stored()),restoreProject,open:show};
  window.addEventListener('storage',e=>{if(e.key===key||e.key===null){setUndo(null);sync(stored());}});
  window.addEventListener('pageshow',e=>{if(e.persisted){setUndo(null);sync(stored());}});
  window.dispatchEvent(new Event('sss-sign-cart-ready'));
  sync(stored());if(!shell)return;
  document.addEventListener('change',e=>{const input=e.target.closest('input[data-cart-select]');if(input)toggle(input.dataset.cartSelect,input.checked);});
  open.addEventListener('click',show);pick('data-cart-close').addEventListener('click',()=>dialog.close());
  dialog.addEventListener('close',()=>{
    if(search){search.value='';findSigns();}
    const url=new URL(location.href);
    if(url.searchParams.has('legend')||url.searchParams.has('cart')){
      url.searchParams.delete('legend');url.searchParams.delete('cart');history.replaceState(history.state,'',url);
    }
    open.focus({preventScroll:true});
  });
  previous.addEventListener('click',()=>{tableIndex--;drawPreview();});next.addEventListener('click',()=>{tableIndex++;drawPreview();});
  items.addEventListener('click',e=>{
    const b=e.target.closest('button'),row=b?.closest('li[data-group]');if(!row||busy)return;
    const list=stored(),g=list.find(x=>x.sheetId===row.dataset.group);if(!g)return;
    const current=g.records.indexOf(row.dataset.recordId);if(current<0)return;
    remember();g.records.splice(current,1);store(list);
    const rows=[...items.querySelectorAll('li[data-group]')].filter(x=>x.dataset.group===g.sheetId);
    const focus=rows[Math.min(rows.length-1,current)];
    (focus?.querySelector('[data-cart-remove]')||undo||pick('data-cart-close')).focus({preventScroll:true});
  });
  clear.addEventListener('click',()=>{
    if(busy||!selected.size)return;
    remember();tableIndex=0;store([]);undo?.focus();
  });
  async function exportLegend(kind){
    if(busy||!selected.size)return;
    const snapshot=cleaned(groups),settings=layout(),selection=selectionSignature(snapshot,settings);
    // Reusing a prepared result makes a retry a direct save in this click,
    // without fetching drawings or rebuilding the same DWG, ZIP or PDF.
    if(prepared?.kind===kind&&prepared.selection===selection){savePrepared();return;}
    clearPrepared();busy=true;review();
    dialog.setAttribute('aria-busy','true');
    status.textContent=kind==='review'?'Checking selected sign files…':kind==='pdf'?'Preparing PDF chart…':kind==='native-dwg'?'Preparing original DWG…':'Preparing original files…';
    try{
      const catalog=await options(),ordered=alphabetize(snapshot).map(g=>({...g,records:g.records.map(id=>catalog.get(id))}));
      const records=[...new Set(ordered.flatMap(g=>g.records))];if(records.some(r=>!r))throw Error('Remove unavailable drawings and try again.');
      const blob=await window.SSSBuildSignZip(records,(n,total)=>{status.textContent='Preparing legend · '+n+' of '+total+' drawing files';},ordered,settings,kind);
      if(selection!==selectionSignature(groups,layout()))throw Error('The selection changed while the file was being prepared. Try again.');
      const extension=kind==='review'?'json':kind==='pdf'?'pdf':kind==='native-dwg'?'dwg':'zip';
      const filename=kind==='native-dwg'?records[0].file.split('/').pop():kind==='review'?'SDS-sign-CAD-report.json':fileStem(settings.title,kind==='pdf'?'SIGN-LEGEND-CHART':'LADOT-SIGN-LEGEND')+'.'+extension;
      const url=URL.createObjectURL(blob);
      const message='File ready. If the download did not start, use the Save link.';
      prepared={url,selection,message,kind,filename};
      saveLink.href=url;saveLink.download=filename;saveLink.textContent='Save '+filename;saveLink.hidden=false;
      // Keep the result reachable: a browser may block an automatic save after CAD generation.
      // This link is only released when a new result replaces it or the selection changes.
      savePrepared();
    }catch(error){status.textContent='Download failed. '+(error?.message||'Try again.');}finally{busy=false;dialog.setAttribute('aria-busy','false');review();}
  }
  download.addEventListener('click',()=>exportLegend('zip'));
  dwg?.addEventListener('click',()=>exportLegend('native-dwg'));
  pdf?.addEventListener('click',()=>exportLegend('pdf'));
  window.addEventListener('pagehide',event=>{if(!event.persisted)clearPrepared();});
  try{const saved=JSON.parse(localStorage.getItem(layoutKey)||'{}');for(const [k,f] of Object.entries(fields))if(f&&saved[k]!==undefined)f.value=saved[k];}catch{}
  function updateLayout(){
    const sheet=target?.value;
    try{localStorage.setItem(layoutKey,JSON.stringify(layout()));}catch{}
    clearPrepared();status.textContent='';tableIndex=Math.max(0,tablesFor(groups).findIndex(t=>t.group.sheetId===sheet));
    drawPreview();
  }
  for(const [k,f] of Object.entries(fields)){
    if(!f)continue;
    f.addEventListener('input',updateLayout);
    if(k==='rows'||k==='columns'){
      f.value=layout()[k];
      f.addEventListener('change',()=>{f.value=layout()[k];});
    }
  }
  shell.hidden=false;
  if(['cart','legend'].some(key=>new URL(location.href).searchParams.get(key)==='1')){
    // The chart moves this shell into its dock during startup. Open the modal
    // after that move and after any internal library prompt has closed.
    const start=()=>{
      const access=document.querySelector('#access[open]');
      if(access)access.addEventListener('close',show,{once:true});
      else show();
    };
    if(document.readyState==='complete')start();
    else document.addEventListener('DOMContentLoaded',start,{once:true});
  }
})();
