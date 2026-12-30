import { makeCatalog, pdfLines, pdfSheetLabel, scanLines, planText, pastedPages } from './sign-import-parser.mjs?v=832c3c315f7d';

const assets = new URL('../', import.meta.url);
const pdfHome = new URL('vendor/pdfjs-5.6.205/',assets);
const mount = document.getElementById('sign-import-root');
const make = (tag, label, cls) => { const el=document.createElement(tag); if(label)el.textContent=label;if(cls)el.className=cls;return el; };
function button(label,click,cls) { const el=make('button',label,cls);el.type='button';el.onclick=click;return el; }
function labeled(el,label) { const wrapper=make('label',label,'si-label');wrapper.append(el);return wrapper; }
const hex = bytes => Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
async function fingerprint(bytes) {return hex(await crypto.subtle.digest('SHA-256',bytes));}
let library;
async function pdfJs() {
  const js=await import(new URL('pdf.min.mjs',pdfHome).href);
  js.GlobalWorkerOptions.workerSrc=new URL('pdf.worker.min.mjs',pdfHome).href;
  return js;
}
async function catalog() {
  if(!library)library=fetch(new URL('data/sign-block-options.json',assets)).then(async res=>{
    if(!res.ok)throw Error('The sign catalog could not be opened.');
    return makeCatalog(await res.json());
  }).catch(err=>{library=null;throw err;});
  return library;
}
function init(root) {
  root.className='sign-import';
  if(!root.hasAttribute('data-auto-import'))root.append(make('h2','Import sign callouts'));
  const sources=make('div','','si-input');
  const file=make('input');file.type='file';file.accept='.pdf,application/pdf,image/*';file.id='sign-import-file';
  const label=make('label','Choose a PDF or sign image','si-label');label.htmlFor=file.id;
  sources.append(label,file,make('p','Or paste a screenshot here with Ctrl+V or ⌘V. Files stay on this device.','si-meta'));
  const api=window.SDSPlanReview;
  const area=make('select');area.id='si-area';
  const mainArea=document.getElementById('pj-state');
  const initial=mainArea?.value||new URLSearchParams(location.search).get('area')?.toUpperCase()||'';
  area.add(new Option('Federal and California block catalog',''));
  for(const [id,name] of Object.entries(api?.names||{}).sort((a,b)=>a[1].localeCompare(b[1])))area.add(new Option(name,id));
  if(initial&&!Object.hasOwn(api?.names||{},initial))area.add(new Option('Jurisdiction unavailable',initial));
  area.value=initial;
  const pasted=make('textarea');pasted.id='si-paste';pasted.rows=3;
  pasted.placeholder='One or more codes per line. Use SHEET SS-1 to start a sheet.';
  const run=button('Check pasted codes',()=>{if(pasted.value.trim())analyze(null,pasted.value)},'si-primary');
  const prompt=make('p','','si-meta');
  const updatePrompt=()=>{prompt.textContent=area.value?
    'Review the issuer sheet, size and exceptions before adding a quantity. No local CAD block is assumed.':
    'Choose a jurisdiction to check local issuer drawings. This block catalog cannot resolve local exceptions.'};
  updatePrompt();
  sources.prepend(labeled(area,'Match against'),prompt);
  sources.append(labeled(pasted,'Or paste plan callouts'),run);
  const style=make('style');
  style.textContent='#sign-import-root :is(#si-area,#si-paste,.si-local select){display:block;width:100%;max-width:100%;min-width:0;padding:8px;border-radius:6px;border:1px solid #66958e;color:#153d38;background:white;font:inherit;box-sizing:border-box}#sign-import-root .si-local{padding:10px 0;border-top:1px solid #bad0ce;overflow-wrap:anywhere}#sign-import-root .si-local :is(.df-line,article){display:grid;gap:6px;margin:6px 0;min-width:0}#sign-import-root :is(button,select):is(:hover,:focus-visible){color:white!important;background:#00594e!important;outline:2px solid #0a8476;outline-offset:2px}#sign-import-root .si-local a{color:#056458;text-decoration:underline}#sign-import-root .si-local small{display:block}';
  root.append(style);
  root.append(sources);
  document.addEventListener('paste',event=>{
    const item=Array.from(event.clipboardData?.items||[]).find(i=>i.type.startsWith('image/'));
    const image=item?.getAsFile();if(image){event.preventDefault();analyze(image);}
  });
  root.addEventListener('sign-image',event=>analyze(event.detail));
  const status=make('p');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
  const review=make('div','','si-review');root.append(status,review);
  const state={serial:0,pdf:null,sheets:[],hash:'',documentName:'',ocrTask:null};
  let effects=[],selectionInfo=null,commit=null;
  let revision=0;
  function changeArea(){
    updatePrompt();
    if(state.index&&state.sheets.length){
      for(const sheet of state.sheets)for(const r of sheet.records)r.selected='';
      draw(state.index,state.serial);
    }
  }
  area.onchange=()=>{
    if(mainArea&&mainArea.value!==area.value&&Array.from(mainArea.options).some(o=>o.value===area.value)){
      mainArea.value=area.value;mainArea.dispatchEvent(new Event('change',{bubbles:true}));
    }
    changeArea();
  };
  mainArea?.addEventListener('change',()=>{if(area.value!==mainArea.value){area.value=mainArea.value;changeArea()}});
  async function localReview(targets,version,ticket){
    const id=area.value,valid=()=>version===state.serial&&ticket===revision&&id===area.value;
    const lines=[],pages=[];
    for(const [sheet,box] of targets){
      box.textContent='Checking '+id+' issuer drawings…';
      const values=[...(sheet.plan||sheet.lines),...(sheet.ocrLines||[])];
      for(const line of values)if(line.trim()){lines.push(line);pages.push(sheet)}
    }
    try{
      if(!api||!Object.hasOwn(api.names,id))throw Error('Issuer index unavailable. Choose a listed jurisdiction or retry.');
      const {results,controls,notice}=await api.lookup(id,lines);
      if(!valid())return;
      const groups=new Map(targets.map(([sheet])=>[sheet,new Map()]));
      for(const result of results){
        const rows=groups.get(pages[result.line-1]),key=JSON.stringify([result.input,result.sizeReview,result.original]);
        if(rows.has(key))rows.get(key).count++;
        else rows.set(key,{result,count:1});
      }
      for(const [sheet,box,head] of targets){
        const rows=[...groups.get(sheet).values()];
        const hits=rows.filter(x=>x.result.matches.length);
        head.textContent=sheet.label+' · '+id+' · '+hits.length+' with sources · '+(rows.length-hits.length)+' to review';
        box.replaceChildren();
        if(notice)box.append(make('p',notice));
        if(!rows.length)box.append(make('p','No readable callouts. Try a screenshot or paste sign codes.'));
        rows.sort((a,b)=>Number(!a.result.matches.length&&!a.result.related?.length)-Number(!b.result.matches.length&&!b.result.related?.length));
        let next=0;
        const more=button('Show more lines',render);
        function render(){
          more.remove();
          const end=Math.min(rows.length,next+25);
          for(;next<end;next++){
            const {result:r,count}=rows[next];
            const item=make('div','','si-local');item.dataset.code=r.input;
            item.append(make('strong',r.input+(count>1?' · '+count+' occurrences':'')),make('small',r.disposition));
            if(r.original!==r.input)item.append(make('small','Plan text · '+r.original));
            if(r.sizeReview)item.append(make('small',r.sizeReview));
            for(const match of [...r.matches,...(r.related||[])]){
              const card=make('article');
              const label=[r.matches.includes(match)?'':'Related only',match.agency,match.code,match.title,match.edition,match.sheet,match.page?'p. '+match.page:''].filter(Boolean).join(' · ');
              const source=make(/^https:\/\//.test(match.source)?'a':'span',label);
              if(source.tagName==='A'){source.href=match.source;source.target='_blank';source.rel='noopener noreferrer'}
              card.append(source);
              if(match.sdsFile?.startsWith('/streetdesign-media-2/downloads/sign-blocks/individual/')){
                const a=make('a','Download original SDS DWG');a.href=match.sdsFile;a.download='';card.append(a);
              }
              if(match.sizes?.length)card.append(make('small','Listed sizes in inches · '+match.sizes.join(', ')));
              if(match.markerFile?.startsWith('/downloads/sign-markers/')){
                const a=make('a',match.markerTurn?'Vertical DWG · rotate 90° for 12 × 6 in':'Download SDS marker DWG');
                a.href=match.markerFile;a.download='';card.append(a);
              }
              if(match.detail)card.append(make('small',match.detail));
              const links=(match.sourceLinks||match.comparison||[]).filter(l=>/^https:\/\//.test(l.url)&&l.url!==match.source);
              if(links.length){
                const panel=make('details');
                panel.append(make('summary','Compare source pages'));
                for(const ref of links){
                  const a=make('a',ref.label);
                  a.href=ref.url;a.target='_blank';a.rel='noopener noreferrer';
                  const line=make('div');line.append(a);panel.append(line);
                }
                card.append(panel);
              }
              if(match.warning)card.append(make('small',match.warning));
              controls(card,r,match);item.append(card);
            }
            box.append(item);
          }
          if(next<rows.length)box.append(more);
        }
        render();
      }
    }catch(error){if(valid())for(const [,box] of targets)box.replaceChildren(make('p',error.message),button('Retry issuer lookup',()=>draw(state.index,state.serial)))}
  }
  file.onchange=()=>{if(file.files[0])analyze(file.files[0]);};
  async function analyze(pdfFile,text='') {
    const version=++state.serial;
    effects.forEach(fn=>fn());effects=[];review.replaceChildren();status.textContent='Reading the sign catalog…';
    const old=state.pdf;state.pdf=null;state.sheets=[];selectionInfo=null;commit=null;
    if(old)await old.destroy().catch(()=>{});
    try{
      const index=area.value?makeCatalog([]):await catalog();if(version!==state.serial)return;
      const bytes=text?new TextEncoder().encode(text):new Uint8Array(await pdfFile.arrayBuffer());
      const signature=await fingerprint(bytes);if(version!==state.serial)return;
      let pages=[],pdf=null;
      if(text)pages=pastedPages(text);
      else if(pdfFile.type.startsWith('image/')){
        status.textContent='Reading sign codes from image…';
        const {readImage}=await import('./sign-import-ocr.mjs');
        pages=[{label:'Sheet 1',lines:await readImage(pdfFile)}];
      }else{
        status.textContent='Opening '+pdfFile.name+'…';
        const js=await pdfJs();
        const job=js.getDocument({data:bytes,isEvalSupported:false,enableXfa:false,wasmUrl:new URL('wasm/',pdfHome).href,cMapUrl:new URL('cmaps/',pdfHome).href,cMapPacked:true,standardFontDataUrl:new URL('standard_fonts/',pdfHome).href});
        pdf=await job.promise;
        if(version!==state.serial){await pdf.destroy();return;}
        state.pdf=pdf;
        const labels=await pdf.getPageLabels().catch(()=>null);
        for(let n=1;n<=pdf.numPages;n++){
          if(version!==state.serial)return;
          status.textContent='Reading sheet '+n+' of '+pdf.numPages+'…';
          const page=await pdf.getPage(n);
          let lines=[],plan=[],issue='';
          try {
            const items=(await page.getTextContent()).items;
            lines=pdfLines(items);plan=planText(items,n,true);
            const annotations=await page.getAnnotations({intent:'display'}).catch(()=>[]);
            for(const a of annotations){
              const title=a.titleObj?.str||a.title||'';
              if(/AutoCAD SHX Text/i.test(title)&&a.contentsObj?.str){const notes=a.contentsObj.str.split(/\r?\n/);lines.push(...notes);plan.push(...notes)}
            }
          } catch {issue='The PDF text layer could not be read on this page.';}
          if(area.value?!lines.some(l=>/[a-z][a-z0-9_-]*\d/i.test(l)):!scanLines(lines,index).some(r=>r.choices.length)){
            status.textContent='Reading sheet '+n+' of '+pdf.numPages+' with OCR…';
            try{
              const {readSheetImage}=await import('./sign-import-ocr.mjs');
              const recognized=await readSheetImage(pdf,page);
              if(version!==state.serial)return;
              lines.push(...recognized);plan.push(...recognized);
            }catch{issue='Automatic OCR could not read this page. Try a cropped screenshot.';}
          }
          const sourceId=lines.map(s=>s.match(/^\s*(?:SHEET(?:\s+(?:NO\.?|NUMBER|ID))?\s*[:#]\s*)([A-Z]{1,5}[- ]?\d{1,4}(?:\.\d+)?)\s*$/i)?.[1]).find(Boolean);
          const sourceLabel=labels?.[n-1]||'';
          const label=sourceId||pdfSheetLabel(sourceLabel,n);
          pages.push({label,sourceLabel,lines,issue,plan});page.cleanup();
        }
      }
      if(version!==state.serial)return;
      state.hash=signature;state.documentName=text?'Pasted callouts':pdfFile.name||'Screenshot';state.index=index;
      state.sheets=pages.map((p,i)=>({...p,number:i+1,records:scanLines(p.lines,index),ocr:false,manual:''}));
      draw(index,version);
      status.textContent='Read '+state.sheets.length+' sheet'+(state.sheets.length===1?'':'s')+' from '+state.documentName+'.';
    }catch(e){if(version===state.serial)status.textContent=e.name==='PasswordException'?'This PDF is password-protected. Open an unlocked copy or paste a screenshot.':'Could not read the plan. '+(e.message||'Try a PDF, PNG or JPEG.');}
  }
  function summary(sheet) {
    const counts={matched:0,ambiguous:0,unmatched:0};sheet.records.forEach(r=>counts[r.status]++);
    return sheet.label+' · '+counts.matched+' exact · '+counts.ambiguous+' with alternatives · '+counts.unmatched+' unmatched';
  }
  function updateTotals(){
    if(!selectionInfo)return;
    let sheets=0,placements=0;const drawings=new Set();
    for(const s of state.sheets){
      const unique=new Set(s.records.map(r=>r.selected).filter(Boolean));
      if(unique.size)sheets++;
      placements+=unique.size;unique.forEach(id=>drawings.add(id));
    }
    selectionInfo.textContent=placements+' selected sheet placement'+(placements===1?'':'s')+' · '+drawings.size+' distinct DWG'+(drawings.size===1?'':'s')+' · '+sheets+' sheet'+(sheets===1?'':'s');
    commit.disabled=placements===0;
  }
  function options(node,record) {
    const holder=make('div');
    if(!record.choices.length){holder.append(make('small',record.proxy?'Numbered modification unavailable. No drawing selected.':'Drawing unavailable'));node.append(holder);return;}
    const choice=record.choices.find(c=>c.id===record.selected)||record.choices[0];
    const check=make('input');check.type='checkbox';check.value=choice.id;check.checked=!!record.selected;
    const label=make('label');label.append(check,document.createTextNode(' Include in legend'));
    holder.append(label);
    let active=choice;
    check.onchange=()=>{record.selected=check.checked?active.id:'';updateTotals();};
    if(record.choices.length>1){
      const more=make('details');more.open=!record.selected;more.append(make('summary','Choose drawing'));
      const input=make('select');input.ariaLabel='Drawing for '+record.raw;
      input.add(new Option('Choose an exact drawing',''));
      for(const c of record.choices)input.add(new Option([c.code,c.sizeLabel,c.variant].filter(Boolean).join(' · '),c.id));
      input.value=record.selected;check.disabled=!record.selected;
      input.onchange=()=>{active=record.choices.find(c=>c.id===input.value);check.value=active?.id||'';record.selected=check.value;check.disabled=!active;check.checked=!!active;updateTotals();};
      more.append(input);holder.append(more);
    }
    node.append(holder);
  }
  function draw(index,version) {
    const ticket=++revision,targets=[],local=Boolean(area.value);
    if(!local&&!index.exact.size){
      review.replaceChildren(make('p','Reading the block catalog…'));
      catalog().then(fresh=>{
        if(ticket!==revision||version!==state.serial)return;
        state.index=fresh;
        for(const s of state.sheets){s.records=combined(s,fresh);for(const r of s.records)r.selected=''}
        draw(fresh,version);
      }).catch(e=>{if(ticket===revision&&version===state.serial)review.replaceChildren(make('p',e.message))});return;
    }
    effects.forEach(fn=>fn());effects=[];review.replaceChildren();
    review.append(make('h2','Review by sheet'));
    if(!local){
    const footer=make('div','','si-buttons');selectionInfo=make('span','','si-meta');
    commit=button('Add selected DWGs',async()=>{
      commit.disabled=true;
      try {
        const groups=state.sheets.map(s=>({sheetId:'plan-'+state.hash+'-p'+s.number,label:s.label.trim()||'Sheet '+s.number,records:[...new Set(s.records.map(r=>r.selected).filter(Boolean))]})).filter(x=>x.records.length);
        if(!window.SSSSignCart?.importGroups)throw Error('The drawing selection is unavailable. Reload this page and try again.');
        await window.SSSSignCart.importGroups(groups,{mode:'merge',open:true});status.textContent='Added the reviewed drawings to '+groups.length+' sheet group'+(groups.length===1?'':'s')+'.';
      }catch(e){status.textContent=e.message;}finally{updateTotals();}
    },'si-primary');
    footer.append(commit,selectionInfo);review.append(footer);
    }else{commit=null;selectionInfo=null}
    for(const sheet of state.sheets){
      const section=make('details','','si-sheet'),head=make('summary',local?sheet.label+' · '+area.value:summary(sheet));section.append(head);
      section.open=sheet.number===1;
      const name=make('input');name.value=sheet.label;name.maxLength=100;name.setAttribute('aria-label','Sheet label for page '+sheet.number);
      name.oninput=()=>{const prior=sheet.label;sheet.label=name.value;head.textContent=local?name.value+head.textContent.slice(prior.length):summary(sheet);};
      const label=make('label','Sheet identifier ');label.append(name);
      const printed=sheet.sourceLabel && sheet.sourceLabel!==sheet.label?' · PDF label '+sheet.sourceLabel:'';
      section.append(label,make('p','Source page '+sheet.number+printed+' · '+sheet.lines.length+' text line'+(sheet.lines.length===1?'':'s'), 'si-meta'));
      if(sheet.issue)section.append(make('p',sheet.issue));
      if(local){const box=make('div','','si-issuer');box.setAttribute('aria-live','polite');section.append(box);targets.push([sheet,box,head])}
      else if(!sheet.records.length){
        section.append(make('p',sheet.lines.length?'The text layer contains no recognized sign callouts. Plotted outlines or scans may still show signs.':'No machine-readable text on this sheet. Read a selected area with OCR.'));
      }
      if(sheet.ocr)section.append(make('p','Recognized from sheet artwork.','si-meta'));
      if(!local)for(const record of sheet.records){
        const row=make('div','','si-row');row.dataset.match=record.status;row.dataset.key=record.key;
        const left=make('div');left.append(make('strong',record.raw),make('div',record.count+' occurrence'+(record.count===1?'':'s')+' · '+({matched:'Exact designation',ambiguous:record.proxy?'Numbered suffix unverified':record.selected?'Default selected':'Check designation',unmatched:'Unmatched'}[record.status]),'si-meta'));row.append(left);options(row,record);section.append(row);
      }
      if(state.pdf){const tools=make('div','','si-tools');
        tools.append(button('Read a selected area (OCR)',async()=>{
          tools.replaceChildren(make('span','Opening sheet preview…'));
          try{
            const {openCrop}=await import('./sign-import-ocr.mjs');
            if(version!==state.serial)return;
            const dispose=await openCrop(tools,state.pdf,sheet.number,lines=>{
              if(version!==state.serial||ticket!==revision)return;
              sheet.ocr=true;sheet.ocrLines=[...new Set([...(sheet.ocrLines||[]),...lines])];
              const prior=new Map(sheet.records.map(r=>[r.key,r.selected]));
              sheet.records=combined(sheet,index);
              for(const row of sheet.records)if(prior.has(row.key))row.selected=prior.get(row.key);
              renderAgain(index,version,sheet.number);
            });
            if(version===state.serial)effects.push(dispose);else dispose();
          }catch(e){tools.replaceChildren(make('p','Could not open OCR. '+e.message));}
        }));section.append(tools);
      }
      review.append(section);
    }
    if(local)localReview(targets,version,ticket);else updateTotals();
  }
  function combined(sheet,index){
    const rows=scanLines([...sheet.lines,...sheet.manual.split(/\n/)],index),byKey=new Map(rows.map(r=>[r.key,r]));
    for(const o of scanLines(sheet.ocrLines||[],index)){
      const hit=byKey.get(o.key);
      if(!hit){o.evidence='OCR · '+o.evidence;rows.push(o);}
    }
    return rows;
  }
  function renderAgain(index,version,page){
    draw(index,version);
    const rows=review.querySelectorAll('.si-sheet');if(rows[page-1])rows[page-1].open=true;
  }
}
if(mount)init(mount);
