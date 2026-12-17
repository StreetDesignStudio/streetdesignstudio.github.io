// Compare exact catalog records. Reference artwork never substitutes for the native plot.
(() => {
  const trigger=document.querySelector('[data-sign-compare]');
  if (!trigger || document.getElementById('sv-dialog')) return;
  const dialog=document.createElement('dialog');
  dialog.id='sv-dialog';
  dialog.setAttribute('aria-labelledby','sv-title');
  dialog.innerHTML='<header><h2 id="sv-title">Compare sign blocks</h2><button data-close>Close</button></header>'+
    '<div class="sv-filters"><label>Family<select></select></label><label>Find a drawing<input type="text" inputmode="search" placeholder="Code, name or size"></label></div>'+
    '<div class="sv-results"><div class="sv-list"><span role="status"></span><div class="sv-options"></div></div><div class="sv-panels"></div></div>'+
    '<footer><button data-pin>Pin for comparison</button><button data-pair hidden>Pair ZIP</button><button data-review>Review legend</button><span role="status"></span></footer>';
  document.body.append(dialog);
  const $=q=>dialog.querySelector(q), family=$('select'), search=$('input'), list=$('.sv-options'), panels=$('.sv-panels');
  const note=$('footer span'), count=$('.sv-list span'), pin=$('[data-pin]'), pair=$('[data-pair]');
  const families=[
    ['Speed limits',/^R2-1\(\d+\)$/i],['Parking and stopping',/^(?:R[78]-|R(?:28|29|30|31|32|33|107)(?:[A-Z(]|$))/i],
    ['Advisory speeds',/^W13-1(?:P|\(|$)/i],['Turns and movements',/^R3-/i],
    ['Pedestrian and bicycle',/^(?:R1-5|R10-15|R9-|R3-17|W11-[12](?!\d)|D11-)/i],
    ['Distance plaques',/^W16-(?:2|3)(?:P|A|B|\(|$)/i],['Weight limits',/^R12-/i],
    ['All sign blocks',/./]];
  for(const [label] of families)family.add(new Option(label,label));
  const element=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text});
  const action=(label,run)=>{const b=element('button',label); b.onclick=run;return b;};
  const link=(text,href)=>Object.assign(element('a',text),{href});
  const speed=r=>r.blockName.match(/^R2-1\((\d+)\)$/)?.[1];
  const size=r=>/unknown|not published/i.test(r.sizeStatus)||!r.width||!r.height?'Size unverified':r.width+' × '+r.height+' '+r.units;
  const norm=s=>s.toLowerCase().replace(/[^a-z0-9]/g,'');
  let records=[], active, fixed, plot, views=[], results=[], limit, local=[], ready=false;
  function selected(r){return Boolean(window.SSSSignCart?.getGroups().find(g=>g.sheetId==='@manual')?.records.includes(r.id));}
  function sync(){
    for(const [i,b] of [...panels.querySelectorAll('[data-sv-add]')].entries()){
      const on=selected(views[i].row);
      b.textContent=on?'Remove from legend':'Add to legend';
      b.setAttribute('aria-pressed',String(on));
    }
  }
  window.addEventListener('sds-legend-change',sync);
  function resetViews(){
    for(const v of views)v.handle.remove();
    views=[];panels.replaceChildren();
  }
  async function download(button,rows){
    button.disabled=true;note.textContent='Checking original drawings…';
    try{
      const file=rows.length===1?await BlockLabCatalog.download(rows[0]):
        {bytes:await BlockLabCatalog.archive(rows),filename:'SDS-sign-comparison.zip'};
      const url=URL.createObjectURL(new Blob([file.bytes]));
      const a=link('',url);a.download=file.filename;dialog.append(a);a.click();a.remove();
      setTimeout(()=>URL.revokeObjectURL(url),60000);
      note.textContent='Verified '+file.filename;
    }catch{note.textContent='Could not verify '+rows.map(r=>r.blockName).join(', ')+'. Retry the download.';}
    finally{button.disabled=false;}
  }
  function inspect(r){
    const card=element('section',''),host=element('div',''),status=element('small','Loading CAD drawing…');
    host.className='sv-plot';
    const title=element('h3',r.blockName);
    status.className='sv-status';
    if (r===fixed)title.append(element('small','Pinned'));
    const zoom=element('div','');zoom.className='sv-zoom';
    const controls=element('div','');controls.className='sv-actions';
    const add=action('Add to legend',()=>window.SSSSignCart.toggle(r.id,!selected(r)));
    add.dataset.svAdd='';add.disabled=!window.SSSSignCart;
    controls.append(add,action('DWG',e=>download(e.currentTarget,[r])),
      link('BlockLab','/blocklab/#catalog/'+encodeURIComponent(r.id)),link('Sign details',r.page));
    card.append(title,host,zoom,status,element('p',r.name),element('small',size(r)),controls);
    panels.append(card);
    const handle=plot(host,{id:r.id},status);
    views.push({row:r,handle});
    let scale=1,x=0,y=0,start;
    const redraw=()=>handle.transform(scale,x,y);
    const change=factor=>{scale=Math.max(1,Math.min(8,scale*factor));if(scale===1)x=y=0;redraw();};
    zoom.append(action('−',()=>change(1/1.5)),action('Fit',()=>change(0)),action('+',()=>change(1.5)));
    ['Zoom out','Fit drawing','Zoom in'].forEach((name,i)=>zoom.children[i].setAttribute('aria-label',name+' '+r.blockName));
    host.onpointerdown=e=>{if(scale>1){host.setPointerCapture(e.pointerId);start=[e.clientX-x,e.clientY-y];}};
    host.onpointermove=e=>{if(start){x=e.clientX-start[0];y=e.clientY-start[1];redraw();}};
    host.onlostpointercapture=()=>{start=null;};
  }
  function display(){
    resetViews();
    note.textContent="";
    if(fixed)inspect(fixed);
    if(active&&active!==fixed)inspect(active);
    panels.classList.toggle('sv-two',views.length===2);
    pin.textContent=fixed?'Unpin drawing':'Pin for comparison';
    pin.disabled=!fixed&&!active;pair.hidden=views.length!==2;
    for(const b of list.querySelectorAll('[data-id]'))b.setAttribute('aria-pressed',String(b.dataset.id===active?.id));
    sync();
  }
  function options(){
    list.replaceChildren();
    for(const r of results.slice(0,limit)){
      const b=action(speed(r)?speed(r)+' mph':r.blockName,()=>{active=r;display();});
      b.dataset.id=r.id;b.setAttribute('aria-pressed',String(r===active));b.append(element('small',speed(r)?r.blockName:r.name));list.append(b);
    }
    if(limit<results.length)list.append(action('Show more',()=>{const from=limit;limit+=60;options();list.children[from].focus();}));
    list.scrollTop=0;
  }
  function filter(){
    const q=search.value.trim().split(/\s+/).map(norm).filter(Boolean);
    const match=families.find(([label])=>label===family.value)?.[1];
    results=(match?records.filter(r=>match.test(r.blockName)):local).filter(r=>q.every(k=>r.terms.includes(k)));
    if(q.length)results.sort((a,b)=>Number(norm(b.blockName)===q.join(''))-Number(norm(a.blockName)===q.join('')));
    count.textContent=results.length?results.length.toLocaleString('en-US')+' drawings':'No matches in this family';
    limit=60;active=results[0];options();display();
  }
  let generation=0;
  async function init(){
    const token=++generation;
    if(ready){sync();return;}
    family.selectedIndex=0;
    count.textContent='Opening sign catalog…';list.replaceChildren();
    family.disabled=search.disabled=pin.disabled=true;
    try {
      await Promise.all([window.fflate||import('/vendor/atlas/fflate.js'),window.BlockLabCatalog||import('/blocklab/catalog-runtime.js?v=native-vectors-1')]);
      const [manifest,module]=await Promise.all([BlockLabCatalog.load(),import('/js/catalog-drawing.js')]);
      if(token!==generation)return;
      plot=module.plot;
      records=manifest.blocks.filter(r=>r.kind==='sign'&&r.page?.startsWith('/signs/')).map(r=>({...r,
        terms:norm([r.blockName,r.name,r.variant,...(r.aliases||[]),size(r)].join(' '))})).sort((a,b)=>a.blockName.localeCompare(b.blockName,'en',{numeric:true}));
      if(!records.length)throw Error('Missing sign data');
      local=location.pathname==="/signs/"||location.pathname==="/signs/cad/"?[]:records.filter(r=>r.page.split(/[?#]/)[0]===location.pathname);
      if(local.length&&local.every(speed))family.selectedIndex=0;
      else if(local.length){family.add(new Option('This sign','this'),0);family.value='this';}
      family.disabled=search.disabled=false;ready=true;
      filter();
      const exact=local.find(r=>location.hash&&r.page.endsWith(location.hash))||(local.length===1&&local[0]);
      if(exact){active=exact;display();}
    }catch{if(token!==generation)return;count.textContent='Catalog unavailable.';list.replaceChildren(action('Retry catalog',init));}
  }
  function show(){if(!dialog.open){dialog.showModal();init();}}
  trigger.onclick=e=>{if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;e.preventDefault();show();};
  if(new URLSearchParams(location.search).get('compare')==='1'){
    const gate=document.getElementById('access');
    if(gate)gate.addEventListener('close',show,{once:true});else show();
  }
  $('header button').onclick=()=>dialog.close();
  dialog.onclose=()=>{generation++;pair.hidden=true;resetViews();ready=false;records=[];fixed=active=null;search.value='';note.textContent='';
    family.querySelector('[value="this"]')?.remove();family.selectedIndex=0;if(!document.querySelector("dialog[open]"))trigger.focus({preventScroll:true});};
  family.onchange=()=>{search.value='';filter();};
  search.oninput=filter;
  pin.onclick=()=>{fixed=fixed?null:active;if(fixed)active=results.find(r=>r!==fixed)||active;display();};
  pair.onclick=()=>download(pair,views.map(v=>v.row));
  $('[data-review]').disabled=!window.SSSSignCart;
  $('[data-review]').onclick=()=>{dialog.close();window.SSSSignCart.open();};
})();
