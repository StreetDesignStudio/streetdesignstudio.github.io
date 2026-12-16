// Separate the historical multi-state drawings from the current individual catalog.
(async () => {
  const host=document.getElementById('families');
  const groups={signs:'Sign series',markings:'Markings & curbs',signals:'Signals & survey',project:'Project symbols'};
  const group=new URLSearchParams(location.search).get('dynamic');
  const selected=Object.hasOwn(groups,group)?group:'signs';
  const original='https://raw.githubusercontent.com/StreetDesignStudio/streetdesignstudio.github.io/6cda68131471950990e8c74d3aae45486290bc5d/public/blocklab/dwg/';
  const el=(tag,text)=>{const node=document.createElement(tag);node.textContent=text;return node};
  const get=async url=>{
    const r=await fetch(url,{credentials:'omit'});
    if(!r.ok)throw Error('HTTP '+r.status);
    return r;
  };
  let embedded;
  async function source(){
    if(!embedded)embedded=get('/blocklab/?v=dimensions1').then(r=>r.text()).then(html=>{
      const script=html.match(/<script id="studio-data" type="application\/json">([\s\S]*?)<\/script>/);
      const data=JSON.parse(script[1]);
      return data;
    }).catch(e=>{embedded=null;throw e});
    return embedded;
  }
  async function bundled(name){
    const data=await source();
    const id=Object.keys(data.native_meta).find(k=>data.native_meta[k].export_stem===name);
    return Uint8Array.from(atob(data.verified_dwgs[id]),x=>x.charCodeAt(0));
  }
  async function drawing(row){
    const bytes=row.group==='markings'?await bundled(row.name):new Uint8Array(await (await get(original+row.name+'.dwg')).arrayBuffer());
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
    if(hash!==row.sha)throw Error('Drawing version mismatch');
    return bytes;
  }
  function download(button,rows,zip){
    const label=button.textContent;
    button.onclick=async()=>{
      button.disabled=true;
      const status=button.nextElementSibling;
      status.replaceChildren();
      let current;
      try{
        let bytes,file;
        if(zip){
          if(!window.fflate)await import('/vendor/atlas/fflate.js');
          const files={};
          for(let i=0;i<rows.length;i+=4){
            button.textContent='Preparing '+(i+1)+' of '+rows.length;
            await Promise.all(rows.slice(i,i+4).map(async row=>{
              try{files[row.name+'.dwg']=await drawing(row)}catch(error){current=row;throw error}
            }));
          }
          bytes=window.fflate.zipSync(files,{level:0});
          file='BlockLab-'+selected+'.zip';
        }else{
          current=rows[0];button.textContent='Checking DWG…';
          bytes=await drawing(current);file=current.name+'.dwg';
        }
        const a=el('a','Save '+file);
        a.href=URL.createObjectURL(new Blob([bytes],{type:zip?'application/zip':'application/acad'}));
        a.download=file;status.append(a);a.click();
        setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},120000);
      }catch(e){
        status.textContent=(current?.name||'ZIP')+' unavailable. '+e.message+'. Please retry.';
      }finally{button.disabled=false;button.textContent=label}
    };
  }
  try{
    const all=await (await get('/js/block-families.json?v=dimensions1')).json();
    const rows=all.filter(r=>r.group===selected);
    host.innerHTML='<div class="family-tabs"></div><p class="source-note"></p><div class="family-tools"><input type="search" aria-label="Find a family or state"><div><button type="button"></button><small role="status"></small></div></div><div class="family-list"></div>';
    for(const [id,label] of Object.entries(groups)){
      const link=el('a',label+' · '+all.filter(row=>row.group===id).length);
      link.href='/cad/?dynamic='+id;
      if(id===selected)link.setAttribute('aria-current','page');
      host.querySelector('.family-tabs').append(link);
    }
    host.querySelector('.source-note').textContent=selected==='markings'?
      'Choose Edit block to create a custom DWG. The ZIP contains the original families.':
      'BlockLab archive · These multi-visibility drawings predate the current individual catalog. Check the selected variant against the applicable standard before use.';
    const zip=host.querySelector('button');
    zip.textContent='Download all '+rows.length+' DWGs (ZIP)';
    download(zip,rows,true);
    const list=host.querySelector('.family-list'),input=host.querySelector('input');
    input.placeholder=selected==='signs'?'Find a series or sign code, e.g. R3-17':'Find a family or state';
    const normalize=s=>s.toLowerCase().replace(/[^a-z0-9]/g,'');
    const viewer=await import('/js/family-view.js?v=dimensions1').catch(()=>null);
    let dispose=[];
    function render(){
      dispose.forEach(fn=>fn());dispose=[];
      list.replaceChildren();
      const q=normalize(input.value);
      for(const row of rows){
        const matches=row.states.filter(state=>normalize(state).includes(q));
        if(!matches.length&&!normalize([row.name,row.title,row.desc,...row.controls].join(' ')).includes(q))continue;
        const card=el('article',''),info=el('div',''),action=el('div','');
        info.append(el('h3',row.title),el('p',row.desc));
        if(row.controls.length){
          const details=el('details','');
          details.append(el('summary','AutoCAD controls'),el('p',row.controls.join(' / ')));
          info.append(details);
        }
        if(viewer){
          const initial=matches.find(name=>normalize(name)===q)||matches[0]||row.states[0];
          card.append(info);dispose.push(viewer.mount(card,row,initial));
        }else info.append(el('p','Preview unavailable. Reload to try again.'));
        const button=el('button',selected==='markings'?'Original DWG':'Download DWG'),status=el('small','');
        status.setAttribute('role','status');button.setAttribute('aria-label','Download DWG · '+row.title);
        action.append(button,status);download(button,[row],false);
        if(selected==='markings'){
          action.className='marking-actions';
          const edit=el('button','Edit block');
          edit.className='edit-marking';
          edit.setAttribute('aria-label','Edit block · '+row.title);
          edit.onclick=async()=>{
            if(document.documentElement.classList.contains('locked'))return;
            edit.disabled=true;edit.textContent='Opening…';status.replaceChildren();
            try{
              const [editor,data]=await Promise.all([import('/js/marking-editor.js?v=dimensions1'),source(),drawing(row)]);
              if(edit.isConnected)editor.openEditor(data,row,card.querySelector('select'));
            }catch(e){
              console.error(e);status.textContent='Could not load the editor. Please retry.';
            }finally{edit.disabled=false;edit.textContent='Edit block'}
          };
          action.prepend(edit);
          card.dataset.family=row.name;
        }
        info.append(action);if(!viewer)card.append(info);list.append(card);
      }
      if(!list.childElementCount)list.append(el('p','No matches in '+groups[selected]+'. Try a different collection or clear the search.'));
    }
    const note=el('p','Switch states to preview a variant. Each DWG includes the entire family.');
    note.className='plot-note';list.before(note);
    input.oninput=render;render();
    const requested=new URLSearchParams(location.search).get('edit');
    const target=[...list.children].find(el=>requested&&el.dataset.family===requested);
    if(target){
      const open=()=>target.querySelector('.edit-marking').click();
      const gate=document.querySelector('#access');
      if(gate)gate.addEventListener('close',open,{once:true});else open();
    }
  }catch{host.innerHTML='Family list unavailable. <a href="">Reload the collection</a>.'}
})();
