// Compare exact catalog records. Reference artwork never substitutes for the native plot.
(() => {
  const trigger=document.querySelector('[data-sign-compare]');
  if (!trigger || document.getElementById('sv-dialog')) return;
  const dialog=document.createElement('dialog');
  dialog.id='sv-dialog';
  dialog.setAttribute('aria-labelledby','sv-title');
  dialog.innerHTML='<header><h2 id="sv-title">Compare sign blocks</h2><button data-close>Close</button></header>'+
    '<div class="sv-filters"><label>Family<select></select></label><label>Find a drawing<input type="text" inputmode="search" placeholder="Code, name or size"></label></div>'+
    '<div class="sv-examples" role="group" aria-label="Compare examples"></div><div class="sv-results"><div class="sv-list"><span role="status"></span><div class="sv-options"></div></div><div class="sv-panels"></div></div>'+
    '<footer><button data-pin>Pin for comparison</button><button data-pair hidden>Pair ZIP</button><button data-share hidden>Copy pair link</button><button data-review>Review legend</button><span role="status"></span></footer>';
  document.body.append(dialog);
  const $=q=>dialog.querySelector(q), family=$('select'), search=$('input'), list=$('.sv-options'), panels=$('.sv-panels');
  const note=$('footer span'), count=$('.sv-list span'), pin=$('[data-pin]'), pair=$('[data-pair]');
  const share=$('[data-share]'), examples=$('.sv-examples');
  const families=[
    ['Speed limits',/^R2-1\(\d+\)$/i],['Parking and stopping',/^(?:R[78]-|.*\b(?:PARKING|STOPPING)\b|R(?:28|29|30|31|32|33|107)(?:[A-Z(]|$))/i],
    ['Left and right variants',/\([LR]\)|(?:\d|P)[LR]$|-[LR]$/],
    ['Advisory speeds',/^W13-1(?:P|\(|$)/i],['Turns and movements',/^R3-/i],
    ['Pedestrian and bicycle',/^(?:R1-5|R10-15|R9-|R3-17|W11-[12](?!\d)|D11-)/i],
    ['Distance plaques',/^W16-(?:2|3)(?:P|A|B|\(|$)/i],['Weight limits',/^R12-/i],
    ['All sign blocks',/./]];
  for(const [label] of families)family.add(new Option(label,label));
  const element=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text});
  const action=(label,run)=>{const b=element('button',label); b.onclick=run;return b;};
  const link=(text,href)=>Object.assign(element('a',text),{href});
  const speed=r=>r.blockName.match(/^R2-1\((\d+)\)$/)?.[1];
  function size(r){
    const dims=r.width+' \u00d7 '+r.height+' '+r.units;
    if(/not published/i.test(r.sizeStatus))return 'Normalized block \u00b7 size not published';
    if(r.width>0&&r.height>0&&r.units){
      if(r.sizeStatus==='published reference size')return 'Published reference size \u00b7 '+dims;
      if(r.sizeStatus==='source dimensions')return 'Source dimensions \u00b7 '+dims;
    }
    return 'Reference size unknown';
  }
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
    button.disabled=true;note.textContent='Checking original drawingsâ€¦';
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
    const card=element('section',''),host=element('div',''),status=element('small','Loading CAD drawingâ€¦');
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
    card.append(title,host,zoom,status,element('p',r.name),element('small',r.variant||''),element('small',size(r)),controls);
    panels.append(card);
    const handle=plot(host,{id:r.id},status);
    views.push({row:r,handle});
    let scale=1,x=0,y=0,start;
    const redraw=()=>handle.transform(scale,x,y);
    const change=factor=>{scale=Math.max(1,Math.min(8,scale*factor));if(scale===1)x=y=0;redraw();};
    zoom.append(action('âˆ’',()=>change(1/1.5)),action('Fit',()=>change(0)),action('+',()=>change(1.5)));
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
    pin.disabled=!fixed&&!active;share.hidden=pair.hidden=views.length!==2;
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
  function filter(preferred){
    const q=search.value.trim().split(/\s+/).map(norm).filter(Boolean);
    const match=families.find(([label])=>label===family.value)?.[1];
    results=(match?records.filter(r=>match.test(r.blockName)):local).filter(r=>q.every(k=>r.terms.includes(k)));
    if(q.length)results.sort((a,b)=>Number(norm(b.blockName)===q.join(''))-Number(norm(a.blockName)===q.join('')));
    count.textContent=results.length?results.length.toLocaleString('en-US')+' drawings':'No matches in this family';
    active=preferred||results.find(r=>r!==fixed)||results[0];
    limit=Math.max(60,results.indexOf(active)+1);options();display();
    if(preferred)list.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest',inline:'nearest'});
  }
  function compare(left,right){
    fixed=left;
    family.value=families.find(([,pattern])=>pattern.test(left.blockName)&&pattern.test(right.blockName))[0];
    search.value='';filter(right);
  }
  function presets(){
    examples.replaceChildren();
    for(const [label,a,b] of [['25 vs 35 mph','R2-1(25)','R2-1(35)'],['Parking hours','R7-1','R7-2'],['Left vs right','W16-7PL','W16-7PR']]){
      const [left,right]=[a,b].map(name=>records.filter(r=>r.blockName===name));
      if(left.length===1&&right.length===1)examples.append(action(label,()=>compare(left[0],right[0])));
    }
  }
  const params=new URLSearchParams(location.search);
  let restore=params.get('compare')==='1'&&(params.has('first')||params.has('second'));
  let generation=0;
  async function init(){
    const token=++generation;
    if(ready){sync();return;}
    family.selectedIndex=0;
    count.textContent='Opening sign catalogâ€¦';list.replaceChildren();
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
      presets();
      if(restore){
        restore=false;
        const [left,right]=['first','second'].map(key=>records.find(r=>r.id===params.get(key)));
        if(left&&right&&left!==right){compare(left,right);return;}
        count.textContent='Saved comparison unavailable.';
        note.textContent='Choose two distinct drawings from the catalog.';
        list.append(action('Browse drawings',()=>filter()));
        return;
      }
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
  dialog.onclose=()=>{generation++;share.hidden=pair.hidden=true;examples.replaceChildren();resetViews();ready=false;records=[];fixed=active=null;search.value='';note.textContent='';
    family.querySelector('[value="this"]')?.remove();family.selectedIndex=0;if(!document.querySelector("dialog[open]"))trigger.focus({preventScroll:true});};
  family.onchange=()=>{search.value='';filter();};
  search.oninput=()=>filter();
  share.onclick=async()=>{
    const url=new URL('/signs/',location.origin);
    url.search=new URLSearchParams({compare:'1',first:fixed.id,second:active.id});
    const current=views;
    try{
      await navigator.clipboard.writeText(url.href);
      if(current===views)note.textContent='Pair link copied.';
    }catch{
      if(current===views)note.replaceChildren(link('Open or copy pair link',url.href));
    }
  };
  pin.onclick=()=>{fixed=fixed?null:active;if(fixed)active=results.find(r=>r!==fixed)||active;display();};
  pair.onclick=()=>download(pair,views.map(v=>v.row));
  $('[data-review]').disabled=!window.SSSSignCart;
  $('[data-review]').onclick=()=>{dialog.close();window.SSSSignCart.open();};
})();
