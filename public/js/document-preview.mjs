// The browser must never navigate to a PDF merely to preview it. Even an object
// or iframe can silently download an attachment. Read bytes with fetch instead.
const runtime='/vendor/pdfjs-5.6.205/';
let current;
function element(tag,text,cls){
  const e=document.createElement(tag);
  if(cls)e.className=cls;
  if(text)e.textContent=text;
  return e;
}
function button(label,action,title){
  const b=element('button',label);
  b.type='button';b.onclick=action;
  if(title){b.title=title;b.setAttribute('aria-label',title)}
  return b;
}
function filename(url){
  try{return decodeURIComponent(url.pathname.split('/').pop())}catch{return ''}
}
function pageFor(url){
  const value=url.hash.match(/(?:^#|&)page=(\d+)(?:&|$)/i)?.[1]||url.searchParams.get('page');
  return /^\d{1,7}$/.test(value)?Math.max(1,Number(value)):1;
}
function existingReference(anchor,url,page,content){
  if(!anchor?.closest)return;
  const region=anchor.closest('.reg-page')||anchor.closest('.reg-credit')?.parentElement?.querySelector('.reg-page[data-pdf-page="'+page+'"]');
  const figure=anchor.closest('figure');
  const image=region?.querySelector('a.reg-scan')?.href||figure?.querySelector('img')?.src;
  if(image){
    const img=element('img');
    img.alt=region?.dataset.sheetTitle||figure?.querySelector('img')?.alt||'Related drawing';
    img.src=image;
    content.append(element('h3',region?'Published sheet image':'Related figure on this page'),img);
    return;
  }
  if(!anchor.matches('a.pn'))return;
  const excerpts=new Set();
  for(const a of document.querySelectorAll('a.pn[href]')){
    if(a.href===url.href&&a.closest('p'))excerpts.add(a.closest('p').innerText);
  }
  if(excerpts.size){
    content.append(element('h3','Cited paragraphs on this page'));
    for(const s of excerpts)content.append(element('p',s));
  }
}
export function openPDF(input,name,trigger){
  current?.();
  const local=input instanceof Blob;
  const url=local?null:new URL(input,location.href);
  if(!local&&!['https:','http:','blob:'].includes(url.protocol))return;
  let target=local?1:pageFor(url);
  const file=name||(!local&&filename(url))||'Document.pdf';
  const suggested=file.replace(/[\\/:*?"<>|\u0000-\u001f]/g,'_').slice(0,200);
  const dialog=element('dialog');
  dialog.dataset.sdsReader='';dialog.setAttribute('aria-label','PDF preview');
  const style=element('style');
  style.textContent=`
    html:has(dialog[data-sds-reader][open]){overflow:hidden}
    dialog[data-sds-reader]{padding:0;margin:auto;position:fixed;inset:0;width:min(1260px,96vw);height:94vh;height:94dvh;max-width:none;max-height:none;background:#e4ecea;color:#143e39;border:0;border-radius:14px;font:15px/1.4 "Albert Sans",sans-serif;box-shadow:0 14px 75px #001d1e44}
    dialog[data-sds-reader]::backdrop{background:#062d30ad}
    dialog[data-sds-reader][open]{display:flex;flex-direction:column}
    [data-sds-reader] *{box-sizing:border-box}
    [data-sds-reader] .pv-bar{display:flex;align-items:center;justify-content:center;gap:8px;flex-wrap:wrap;background:white;padding:10px 14px;border-bottom:1px solid #b6d1c9}
    [data-sds-reader] .pv-doc{flex:1;min-width:70px;overflow:hidden}
    [data-sds-reader] .pv-doc>*{display:block;white-space:nowrap;text-overflow:ellipsis;overflow:hidden}
    [data-sds-reader] .pv-doc small{color:#4f6764}
    [data-sds-reader] :is(button,a,input){display:inline-flex;justify-content:center;align-items:center;font:inherit;font-weight:650;margin:0;padding:6px 11px;border:1px solid #9db9b4;color:#075b50;background:white;text-decoration:none;min-width:38px;min-height:38px;border-radius:7px;cursor:pointer}
    [data-sds-reader] a::after{display:none}
    [data-sds-reader] a.pv-save{background:#006351;color:white}
    [data-sds-reader] :is(button,a):not(:disabled):hover{background:#00483e;color:white}
    [data-sds-reader] :focus-visible{outline:3px solid #008577;outline-offset:2px}
    [data-sds-reader] button:disabled{opacity:.45;cursor:default}
    [data-sds-reader] input{width:4.6em;text-align:center;cursor:text;padding:5px}
    [data-sds-reader] .pv-stage{overflow:auto;overscroll-behavior:contain;flex:1;padding:14px;min-height:0}
    [data-sds-reader] canvas{display:block;max-width:none;margin:0 auto;background:white;box-shadow:0 2px 8px #0a2c3333}
    [data-sds-reader] .pv-notice{padding:20px;background:white;max-width:800px;margin:0 auto;border-radius:10px}
    [data-sds-reader] .pv-notice img{max-width:100%;height:auto}
    [data-sds-reader] .pv-status{margin:0;text-align:center;background:white;color:#264842;padding:7px 12px;font-size:14px}
    [data-sds-reader] [hidden]{display:none!important}
    @media(max-width:650px){
     dialog[data-sds-reader]{width:100vw;height:100vh;height:100dvh;border-radius:0;font-size:14px}
     [data-sds-reader] .pv-bar{gap:5px;padding:8px}
     [data-sds-reader] .pv-stage{padding:8px}
     [data-sds-reader] :is(button,a){padding:5px 8px;min-width:35px}
    }`;
  const title=element('div','','pv-doc'),heading=element('strong',file);
  heading.title=file;
  title.append(heading,element('small',local?'Generated PDF':url.hostname));
  const header=element('div','','pv-bar'),controls=element('div','','pv-bar');
  const stage=element('div','','pv-stage'),status=element('div','','pv-status');
  stage.tabIndex=0;stage.setAttribute('aria-label','Document page');stage.setAttribute('role','region');
  status.setAttribute('role','status');
  const save=element('a','Download PDF','pv-save');
  save.hidden=local;
  save.download=/\.pdf$/i.test(suggested)?suggested:suggested+'.pdf';
  save.rel='noopener noreferrer';save.target='_blank';
  if(!local)save.href=url.href;
  const field=element('input'),total=element('span','/ …');
  field.inputMode='numeric';field.setAttribute('aria-label','Page number');field.value=target;
  const prev=button('‹',()=>go(target-1),'Previous page'),next=button('›',()=>go(target+1),'Next page');
  const smaller=button('−',()=>zoom(.8),'Zoom out'),larger=button('+',()=>zoom(1.25),'Zoom in');
  const fit=button('Fit width',()=>{factor=1;paint()});
  controls.append(prev,field,total,next,smaller,larger,fit);
  controls.hidden=true;
  const close=button('Close',()=>dialog.close());close.autofocus=true;
  header.append(title,save,close);
  dialog.append(style,header,controls,status,stage);
  let request,task,doc,render,owned,serial=0,factor=1,done=false,timer;
  const controller=new AbortController();
  const width=()=>stage.clientWidth-2*parseFloat(getComputedStyle(stage).paddingLeft);
  let lastWidth;
  const ro=new ResizeObserver(()=>{
    if(!doc||lastWidth===width())return;
    clearTimeout(timer);timer=setTimeout(paint,130);
  });
  function cleanup(){
    if(done)return;
    done=true;serial++;clearTimeout(timer);clearTimeout(request);
    ro.disconnect();controller.abort();render?.cancel();task?.destroy()?.catch(()=>{});
    if(owned)URL.revokeObjectURL(owned);
    dialog.remove();
    if(current===cleanup)current=null;
    if(trigger?.isConnected)trigger.focus({preventScroll:true});
  }
  current=cleanup;
  dialog.addEventListener('close',cleanup,{once:true});
  dialog.onkeydown=e=>{
    if(!doc||e.target===field||e.altKey||e.ctrlKey||e.metaKey)return;
    if(['ArrowRight','ArrowLeft'].includes(e.key)){e.preventDefault();go(target+(e.key==='ArrowRight'?1:-1))}
  };
  function go(n){
    if(!doc)return;
    const nextPage=Number.isInteger(n)?Math.min(doc.numPages,Math.max(1,n)):target;
    field.value=nextPage;
    if(nextPage!==target){target=nextPage;paint()}
  }
  field.addEventListener('change',()=>go(Number(field.value)));
  field.onkeydown=e=>{if(e.key==='Enter'){go(Number(field.value));field.select()}};
  function zoom(scale){factor=Math.min(5,Math.max(.4,factor*scale));paint()}
  function notice(reason){
    if(done)return;
    status.hidden=true;
    const content=element('div','','pv-notice');
    content.append(element('strong',reason),element('p','Use Download PDF to request the original. The publisher may open it in a separate tab.'));
    if(!local){
      const original=element('a',target>1?'Open publisher page '+target:'Open original');
      original.target='_blank';original.rel='noopener noreferrer';original.href=url.href;
      content.append(original);
      existingReference(trigger,url,target,content);
    }
    stage.replaceChildren(content);
  }
  async function paint(){
    if(done||!doc)return;
    const id=++serial;
    render?.cancel();
    lastWidth=width();
    field.value=target;total.textContent='/ '+doc.numPages;
    prev.disabled=target===1;next.disabled=target===doc.numPages;
    smaller.disabled=factor<=.4;larger.disabled=factor>=5;
    status.hidden=false;status.textContent='Loading page '+target+'…';
    stage.replaceChildren();
    try{
      const page=await doc.getPage(target);
      if(done||id!==serial)return;
      const raw=page.getViewport({scale:1});
      const viewport=page.getViewport({scale:Math.max(40,lastWidth)*factor/raw.width});
      const density=Math.min(devicePixelRatio||1,2,Math.sqrt(12500000/(viewport.width*viewport.height)),8192/Math.max(viewport.width,viewport.height));
      const canvas=element('canvas');
      canvas.width=Math.ceil(viewport.width*density);canvas.height=Math.ceil(viewport.height*density);
      canvas.style.width=viewport.width+'px';canvas.style.height=viewport.height+'px';
      canvas.setAttribute('aria-label','Page '+target+' of '+doc.numPages);
      render=page.render({canvas,viewport,transform:[density,0,0,density,0,0]});
      await render.promise;
      if(done||id!==serial)return;
      stage.replaceChildren(canvas);stage.scrollTo(0,0);status.hidden=true;
      page.getTextContent().then(data=>{
        if(id===serial)canvas.textContent=data.items.map(item=>item.str||'').join(' ');
      }).catch(()=>{});
    }catch{if(id===serial)notice('This page could not be rendered.')}
  }
  async function start(){
    status.textContent='Opening PDF…';
    document.body.append(dialog);dialog.showModal();ro.observe(stage);
    try{
      let bytes=input;
      if(!local){
        request=setTimeout(()=>controller.abort(),35000);
        const res=await fetch(url.href,{signal:controller.signal,credentials:'omit',referrerPolicy:'no-referrer'});
        if(!res.ok)throw Error('Unavailable document');
        bytes=await res.blob();
        clearTimeout(request);
      }
      if(done)return;
      if(!(await bytes.slice(0,1024).text()).includes('%PDF-'))throw Error('No PDF');
      if(done)return;
      owned=URL.createObjectURL(bytes.slice(0,bytes.size,'application/pdf'));
      save.href=owned;save.hidden=false;
      const js=await import(runtime+'pdf.min.mjs');
      if(done)return;
      js.GlobalWorkerOptions.workerSrc=runtime+'pdf.worker.min.mjs';
      task=js.getDocument({url:owned,isEvalSupported:false,enableXfa:false,useSystemFonts:true,
        cMapUrl:runtime+'cmaps/',cMapPacked:true,standardFontDataUrl:runtime+'standard_fonts/',wasmUrl:runtime+'wasm/'});
      doc=await task.promise;
      if(done)return;
      controls.hidden=false;
      if(target>doc.numPages){notice('The cited page is outside this '+doc.numPages+'-page PDF.');total.textContent='/ '+doc.numPages;return}
      await paint();
    }catch{
      notice(!local&&url.origin!==location.origin?'The publisher did not allow an in-page preview or the document is unavailable.':'This PDF could not be displayed.');
    }finally{clearTimeout(request)}
  }
  start();
}
