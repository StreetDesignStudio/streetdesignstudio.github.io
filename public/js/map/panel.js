/* The layer panel: one row per asset. A row can draw from the base map manifest, from the street data
 * registry, or from both, so a source never shows up as a layer of its own. Rows turn on and off alone or
 * by group and open to switch their parts one by one. Every row that is on sits in the "On the map" list
 * at the top of the panel, in drawing order (top row drawn on top), and can be re-ordered there. Rows that
 * are off stay in their groups below. */
import {assetGroups,assetParts,assetExports,selectionQuery,requestedAssets} from './asset-layers.js?v=20261214c';
import {swatchHTML} from './presentation.js?v=20261214c';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ORDER_KEY='sds-map-row-order-v2',PARTS_KEY='sds-map-parts-off-v3',CLASS=['fill','line','circle','symbol'];
const read=(key,fallback)=>{try{return JSON.parse(localStorage.getItem(key))??fallback;}catch{return fallback;}};
const write=(key,value)=>{try{localStorage.setItem(key,JSON.stringify(value));}catch{}};

export function createLayerPanel(ctx,{references,layers}){
  const {map,root}=ctx,host=root.querySelector('#layer-rows');if(!host)return null;
  const shown=assetGroups(references,layers);
  for(const row of shown.flatMap(g=>g.rows))row.parts=assetParts(row,references,layers);

  /* Saved order, then anything new in its default place. */
  const saved=read(ORDER_KEY,null);
  if(saved?.groups){
    shown.sort((a,b)=>{const i=saved.groups.indexOf(a.name),j=saved.groups.indexOf(b.name);return (i<0?99:i)-(j<0?99:j);});
    for(const g of shown){const order=saved.rows?.[g.name]||[];g.rows.sort((a,b)=>{const i=order.indexOf(a.id),j=order.indexOf(b.id);return (i<0?99:i)-(j<0?99:j);});}
  }
  /* Rows that are on, top first. A row that comes on goes to the top. */
  let onOrder=Array.isArray(saved?.on)?saved.on.slice():[];
  const saveOrder=()=>write(ORDER_KEY,{groups:shown.map(g=>g.name),rows:Object.fromEntries(shown.map(g=>[g.name,g.rows.map(r=>r.id)])),on:onOrder});
  const allRows=()=>shown.flatMap(g=>g.rows);
  function onRows(){
    const live=allRows().filter(memberOn),ids=new Set(live.map(r=>r.id));
    const fresh=live.filter(r=>!onOrder.includes(r.id)).map(r=>r.id);
    onOrder=[...fresh,...onOrder.filter(id=>ids.has(id))];
    return onOrder.map(id=>live.find(r=>r.id===id));
  }

  // Never reapply old city or feed opt-outs to a unified layer. Retain
  // compatible class preferences and the default-off ramp point overlay.
  const savedParts=read(PARTS_KEY,null),old=read('sds-map-parts-off-v2',[]);
  const partsOff=new Set(Array.isArray(savedParts)?savedParts:[]);
  if(!Array.isArray(savedParts)){
    for(const row of allRows())for(const part of row.parts){
      if(part.targets.some(t=>row.off?.includes(t.id)||
        (Array.isArray(old)&&((t.kind==='sub'&&old.includes('sub:'+t.id+':'+t.sub))||
        (t.kind==='cat'&&old.includes('cat:'+t.id+':'+t.value))))))partsOff.add(part.key);
    }
  }
  const memberOn=row=>row.ref.some(id=>references.isOn(id))||row.data.some(id=>layers.isOn(id));
  const disabled=(row,kind,id)=>row.parts.some(p=>partsOff.has(p.key)&&p.targets.some(t=>t.kind===kind&&t.id===id));
  function applyParts(row){
    const hiddenSigns=[],categories=new Map();
    for(const part of row.parts){
      const hidden=partsOff.has(part.key);
      for(const t of part.targets){
        if(t.kind==='sub')references.setSub(t.id,t.sub,!hidden);
        if(t.kind==='sign'&&hidden)hiddenSigns.push(part.label);
        if(t.kind==='cat'){
          if(!categories.has(t.id))categories.set(t.id,[]);
          if(hidden)categories.get(t.id).push(t.value);
        }
      }
    }
    if(row.id==='signs')layers?.setHiddenSigns(hiddenSigns);
    for(const [id,values] of categories)layers.setHiddenValues(id,values);
  }
  function applyRow(row,on){
    if(on&&row.parts.length&&row.parts.every(p=>partsOff.has(p.key))){
      for(const p of row.parts)partsOff.delete(p.key);
      write(PARTS_KEY,[...partsOff]);
    }
    for(const id of row.ref){
      const next=on&&!disabled(row,'ref',id);
      if(next!==references.isOn(id))references.setVisible(id,next);
    }
    for(const id of row.data){
      const next=on&&!disabled(row,'data',id);
      if(next!==layers.isOn(id))layers.setVisible(id,next);
    }
    applyParts(row);
  }
  function setPart(row,part,on){
    if(on)partsOff.delete(part.key);else partsOff.add(part.key);
    write(PARTS_KEY,[...partsOff]);
    if(row.parts.every(p=>partsOff.has(p.key)))applyRow(row,false);
    else{
      for(const target of part.targets){
        if(target.kind==='data')layers.setVisible(target.id,on);
        if(target.kind==='ref')references.setVisible(target.id,on);
        if(on&&target.kind==='sub'&&!references.isOn(target.id))references.setVisible(target.id,true);
      }
      applyParts(row);
    }
    refresh();
  }
  // Restore old one-source links, mixed links and presets as complete rows.
  // Keep an explicitly selected location-only ramp overlay opt-in.
  function completeSelection(params){
    const requested=params?requestedAssets(params):new Set();
    if(layers?.isOn('socal_centerlines')&&references?.isReady('county_street_centerlines')){
      layers.setVisible('socal_centerlines',false);
      references.setVisible('county_street_centerlines',true);
    }
    for(const row of allRows()){
      if(!memberOn(row)){
        if(requested.has(row.id)&&row.id!=='transit_stops')applyRow(row,true);
        continue;
      }
      if(row.id==='transit_stops'){
        // A furniture choice cannot take ownership from the alternate atlas stop overlay.
        const shelter=row.data.find(id=>id==='socal_bus_shelters');
        if(row.ref.length&&!references.isOn('transit_furniture')){
          // An old stops-only or shelters-only link did not ask for benches,
          // stations or bike share. A shelter includes both shelter feeds.
          for(const part of row.parts){
            if(part.targets.some(t=>t.kind==='data'&&layers.isOn(t.id)))partsOff.delete(part.key);
            else partsOff.add(part.key);
          }
          if(shelter&&layers.isOn(shelter))references.setVisible('transit_furniture',true);
        }
        if(shelter&&references?.isOn('transit_furniture')){
          const on=!disabled(row,'data',shelter);
          if(on!==layers.isOn(shelter))layers.setVisible(shelter,on);
        }
        applyParts(row);continue;
      }
      if(row.id==='curb_ramps'&&row.parts.length){
        for(const part of row.parts){
          if(part.targets.some(t=>references.isOn(t.id)))partsOff.delete(part.key);
          else partsOff.add(part.key);
        }
      }
      applyRow(row,true);
    }
    refresh();
  }

  /* The map draws in panel order: the top row is drawn on top, within fills, lines, then symbols and text. */
  function order(){
    if(!map.getLayer('sss-overlay-anchor'))return;
    const top=onRows(),rows=[...top,...allRows().filter(r=>!top.includes(r))].reverse();
    for(const type of CLASS)for(const row of rows){
      for(const id of row.data)for(const l of layers.layerIds(id))if((CLASS.includes(l.type)?l.type:'line')===type&&map.getLayer(l.id))map.moveLayer(l.id,'sss-overlay-anchor');
      for(const id of row.ref)for(const l of references.layerEntries(id))if((CLASS.includes(l.type)?l.type:'line')===type&&map.getLayer(l.id))map.moveLayer(l.id,'sss-overlay-anchor');
    }
  }

  const rowHTML=(row,ri,count)=>`<div class="um-row-main"><span class="um-grip" aria-hidden="true" title="Drag to re-order">⋮⋮</span><label><input type="checkbox" data-row-toggle>${swatchHTML(row.swatch,ctx.siteURL)}<span class="um-row-name">${esc(row.name)}</span></label>${row.parts.length?`<button type="button" class="um-row-more" aria-expanded="${row.open?'true':'false'}" title="Show what is in this layer">${row.parts.length}</button>`:''}<span class="um-move"><button type="button" data-row-move="-1" title="Move up" ${ri?'':'disabled'}>▲</button><button type="button" data-row-move="1" title="Move down" ${ri<count-1?'':'disabled'}>▼</button></span></div>${row.parts.length?`<div class="um-parts" ${row.open?'':'hidden'}>${row.parts.map((part,i)=>`<label><input type="checkbox" data-part="${i}">${part.color?`<i class="um-part-dot" style="--c:${esc(part.color)}"></i>`:''}<span>${esc(part.label)}</span></label>`).join('')}</div>`:''}`;
  function rowEl(row,ri,count){
    const el=document.createElement('div');el.className='um-row';el.dataset.row=row.id;el.draggable=true;el.innerHTML=rowHTML(row,ri,count);row.el=el;return el;
  }
  let renderedOn='';
  function render(){
    const focus=document.activeElement?.closest?.('#layer-rows [data-row]')?.dataset.row;
    host.replaceChildren();
    const top=onRows();renderedOn=top.map(r=>r.id).join('|');
    const onBox=document.createElement('section');onBox.className='um-group um-on';onBox.dataset.on='';
    onBox.innerHTML=`<h3 class="um-on-title"><span class="um-group-name">On the map</span><span class="um-on-count">${top.length}</span></h3>${top.length?'':'<p class="um-on-empty">No layers are on. Turn one on below.</p>'}`;
    for(const [ri,row] of top.entries())onBox.append(rowEl(row,ri,top.length));
    host.append(onBox);
    for(const [gi,g] of shown.entries()){
      const off=g.rows.filter(r=>!top.includes(r));
      const box=document.createElement('details');box.className='um-group';box.open=!g.closed;box.dataset.group=g.name;
      box.ontoggle=()=>{g.closed=!box.open;};
      box.innerHTML=`<summary><input type="checkbox" data-group-toggle aria-label="All ${esc(g.name)} layers"><span class="um-group-name">${esc(g.name)}</span>${off.length<g.rows.length?`<span class="um-group-note">${g.rows.length-off.length} of ${g.rows.length} on</span>`:''}<span class="um-move"><button type="button" data-group-move="-1" title="Move group up" ${gi?'':'disabled'}>▲</button><button type="button" data-group-move="1" title="Move group down" ${gi<shown.length-1?'':'disabled'}>▼</button></span></summary>`;
      for(const [ri,row] of off.entries())box.append(rowEl(row,ri,off.length));
      host.append(box);g.el=box;
    }
    sync();
    if(focus)host.querySelector(`[data-row="${CSS.escape(focus)}"] [data-row-toggle]`)?.focus();
    const find=root.querySelector('#map-layer-filter');if(find?.value)find.dispatchEvent(new Event('input'));
  }
  /* Rows move between the top list and their groups when they come on or go off. */
  const refresh=()=>{order();if(onRows().map(r=>r.id).join('|')!==renderedOn){saveOrder();render();}else sync();};
  function sync(){
    ctx.onAssetCount?.();
    for(const g of shown){
      let on=0;
      for(const row of g.rows){
        const checked=memberOn(row);on+=checked;
        const input=row.el?.querySelector('[data-row-toggle]');if(!input)continue;input.checked=checked;
        row.el.classList.toggle('on',checked);
        for(const [i,part] of (row.parts||[]).entries()){
          const box=row.el.querySelector(`[data-part="${i}"]`);if(!box)continue;
          box.checked=!partsOff.has(part.key)&&part.targets.some(t=>t.kind==='ref'||t.kind==='sub'?references.isOn(t.id):layers.isOn(t.id));
          box.disabled=!checked;
        }
      }
      const all=g.el?.querySelector('[data-group-toggle]');if(all){all.checked=on===g.rows.length;all.indeterminate=on>0&&on<g.rows.length;}
    }
  }
  let queued=false;
  const changed=()=>{if(queued)return;queued=true;queueMicrotask(()=>{queued=false;refresh();});};

  function move(list,index,delta){const to=index+delta;if(to<0||to>=list.length)return false;const [item]=list.splice(index,1);list.splice(to,0,item);return true;}
  /* A row in the top list moves within that list. A row in a group moves within its group. */
  const rowOf=el=>{const id=el.closest('[data-row]')?.dataset.row,top=Boolean(el.closest('[data-on]'));
    for(const g of shown){const i=g.rows.findIndex(r=>r.id===id);if(i>=0)return top?{g:'on',i:onOrder.indexOf(id),row:g.rows[i],top}:{g,i,row:g.rows[i],top};}return null;};
  const moveRow=(hit,to)=>{
    if(hit.top){if(to<0||to>=onOrder.length||to===hit.i)return false;const [id]=onOrder.splice(hit.i,1);onOrder.splice(to,0,id);return true;}
    if(to<0||to>=hit.g.rows.length||to===hit.i)return false;const [item]=hit.g.rows.splice(hit.i,1);hit.g.rows.splice(to,0,item);return true;};
  /* Inside a group only the rows that are off are listed, so a step skips over rows that are on. */
  const stepTo=(hit,delta)=>{if(hit.top)return hit.i+delta;let to=hit.i+delta;while(to>=0&&to<hit.g.rows.length&&memberOn(hit.g.rows[to]))to+=delta;return to;};
  const onClick=event=>{
    const t=event.target;
    if(t.matches('[data-group-move]')){event.preventDefault();const i=shown.findIndex(g=>g.name===t.closest('[data-group]').dataset.group);if(move(shown,i,+t.dataset.groupMove)){saveOrder();render();order();}return;}
    if(t.matches('[data-row-move]')){const hit=rowOf(t);if(hit&&moveRow(hit,stepTo(hit,+t.dataset.rowMove))){saveOrder();render();order();}return;}
    if(t.matches('.um-row-more')){const hit=rowOf(t);if(!hit)return;hit.row.open=!hit.row.open;t.setAttribute('aria-expanded',String(hit.row.open));hit.row.el.querySelector('.um-parts').hidden=!hit.row.open;}
  };
  const onChange=event=>{
    const t=event.target;
    if(t.matches('[data-row-toggle]')){const hit=rowOf(t);if(hit){applyRow(hit.row,t.checked);
      /* A row colored by category opens to show its key when it is turned on. */
      if(t.checked&&hit.row.parts.some(p=>p.targets.some(t=>t.kind==='cat'))&&!hit.row.open)hit.row.open=true;}
      refresh();}
    else if(t.matches('[data-part]')){const hit=rowOf(t);if(hit)setPart(hit.row,hit.row.parts[+t.dataset.part],t.checked);}
    else if(t.matches('[data-group-toggle]')){const g=shown.find(x=>x.name===t.closest('[data-group]').dataset.group);if(g)for(const row of g.rows)applyRow(row,t.checked);refresh();}
  };
  /* Drag a row to re-order it inside its group. */
  let dragged=null;
  const onDragStart=event=>{dragged=rowOf(event.target);if(dragged){event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain',dragged.row.id);dragged.row.el.classList.add('dragging');}};
  const onDragOver=event=>{const over=dragged&&rowOf(event.target);if(over&&over.g===dragged.g){event.preventDefault();event.dataTransfer.dropEffect='move';}};
  const onDrop=event=>{const over=dragged&&rowOf(event.target);if(!over||over.g!==dragged.g||over.i===dragged.i)return;event.preventDefault();const hit=dragged;dragged=null;if(moveRow(hit,over.i)){saveOrder();render();order();}};
  const onDragEnd=()=>{dragged?.row.el?.classList.remove('dragging');dragged=null;};
  host.addEventListener('click',onClick);host.addEventListener('change',onChange);
  host.addEventListener('dragstart',onDragStart);host.addEventListener('dragover',onDragOver);host.addEventListener('drop',onDrop);host.addEventListener('dragend',onDragEnd);

  render();
  completeSelection(new URL(location.href).searchParams);
  const rowNames=new Map(shown.flatMap(g=>g.rows).flatMap(r=>r.data.map(id=>[id,r.name])));
  return {changed,order,sync,completeSelection,rows:allRows,activeCount:()=>allRows().filter(memberOn).length,
    query:()=>selectionQuery(references?.getState()||[],layers?.getState()||[]),
    exportLayers:()=>assetExports(allRows(),[...(references?.getExportLayers()||[]),...(layers?.getExportLayers()||[])]),
    rowName:id=>rowNames.get(id),
    resetOrder(){try{localStorage.removeItem(ORDER_KEY);localStorage.removeItem(PARTS_KEY);}catch{}},
    destroy(){host.removeEventListener('click',onClick);host.removeEventListener('change',onChange);host.removeEventListener('dragstart',onDragStart);host.removeEventListener('dragover',onDragOver);host.removeEventListener('drop',onDrop);host.removeEventListener('dragend',onDragEnd);}};
}
