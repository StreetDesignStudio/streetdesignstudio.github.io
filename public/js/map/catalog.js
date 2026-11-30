/* Full downloads use the producer's published pointer, never viewport tile counts. */
import {activeStreetLayers} from './data-utils.js';
const producer='https://streetdesignstudio.github.io/streetdesign-map-data/';
const table=document.querySelector('#street-data-catalog tbody');
const status=document.querySelector('#street-catalog-status');
const combined=document.querySelector('#combined-download-status');
const http=value=>{if(typeof value!=='string'||!value.trim())return null;try{const url=new URL(value,producer);return url.protocol==='https:'?url.href:null;}catch{return null;}};
const node=(tag,text)=>{const element=document.createElement(tag);if(text!==undefined)element.textContent=text;return element;};
function anchor(url,label){const element=node('a',label);element.href=url;return element;}
async function json(path){const response=await fetch(producer+path,{signal:AbortSignal.timeout(12000)});if(!response.ok)throw Error('Source response '+response.status);return response.json();}

function decorateCatalogs(){
  const scope=table?.closest('.sl-markdown-content')||table?.closest('main');
  if(!scope)return;
  scope.querySelectorAll('table').forEach((catalog,tableIndex)=>{
    const headers=[...(catalog.tHead?.rows[0]?.cells||[])];
    if(!headers.length||catalog.tHead.rows.length!==1)return;
    catalog.classList.add('catalog-records');catalog.setAttribute('role','table');
    catalog.tHead.setAttribute('role','rowgroup');
    catalog.tHead.rows[0].setAttribute('role','row');
    headers.forEach((header,column)=>{
      if(!header.id)header.id='map-catalog-'+tableIndex+'-column-'+column;
      header.setAttribute('role','columnheader');header.setAttribute('scope','col');
    });
    for(const body of catalog.tBodies){
      body.setAttribute('role','rowgroup');
      for(const row of body.rows){
        if(row.cells.length!==headers.length)continue;
        row.setAttribute('role','row');
        [...row.cells].forEach((cell,column)=>{
          cell.setAttribute('role','cell');cell.setAttribute('headers',headers[column].id);
          let value=cell.querySelector(':scope > .catalog-cell-value');
          if(!value){
            value=node('div');value.className='catalog-cell-value';
            while(cell.firstChild)value.append(cell.firstChild);
            cell.append(value);
          }
          let label=cell.querySelector(':scope > .catalog-cell-label');
          if(!label){label=node('span');label.className='catalog-cell-label';label.setAttribute('aria-hidden','true');cell.prepend(label);}
          label.textContent=headers[column].textContent.trim().replace(/\s+/g,' ');
        });
      }
    }
  });
}

async function update(){
  if(!table||!status)return;
  const [registry,index,publication,policy]=await Promise.allSettled([json('data/layers.json'),json('data/layers/index.json'),json('data/layers/publication.json'),fetch(new URL('./display-policy.json',import.meta.url),{signal:AbortSignal.timeout(12000)}).then(response=>{if(!response.ok)throw Error('Display policy unavailable');return response.json();})]);
  if(registry.status!=='fulfilled'||index.status!=='fulfilled'||policy.status!=='fulfilled'){
    status.textContent='Live source catalog unavailable. The saved 30 November 2026 inventory and its downloads remain below.';
    return;
  }
  const records=index.value,fragment=document.createDocumentFragment();let retained=0;
  const activeLayers=activeStreetLayers(registry.value,policy.value);
  for(const spec of activeLayers){
    const record=records[spec.id]||{},row=node('tr');row.id=spec.id;
    const name=node('td');name.append(anchor('../?l='+encodeURIComponent(spec.id),spec.title));
    const count=node('td',Number.isFinite(record.count)?record.count.toLocaleString():'Unreported');
    const source=node('td'),sourceURL=http(spec.source?.url);
    source.append(sourceURL?anchor(sourceURL,spec.source.name):node('span',spec.source?.name||'Source unreported'));
    const state=node('p');state.style.margin='0.25rem 0 0';
    const year=record.as_of||Object.keys(record.years||{}).sort().join(', ')||'Source date unreported';
    state.textContent=year+(record.as_of_note?' · '+record.as_of_note:'');source.append(state);
    if(record.error){retained++;source.append(node('p','Refresh failed '+(record.failed||'')+'; previous data retained.'));}
    else if(record.skipped)source.append(node('p','Source unavailable: '+record.skipped));
    if(record.built)source.append(node('small','Processed '+record.built));
    const downloads=node('td');
    for(const [kind,value] of Object.entries(record.files||{})){const url=http(value);if(!url)continue;if(downloads.childNodes.length)downloads.append(' · ');downloads.append(anchor(url,kind));}
    row.append(name,count,source,downloads);fragment.append(row);
  }
  table.replaceChildren(fragment);
  decorateCatalogs();
  status.textContent=activeLayers.length+' active map layers · '+registry.value.layers.length+' preserved source datasets'+(retained?' · '+retained+' retained after a failed refresh':'')+'. Source and processing dates are shown separately.';
  if(publication.status==='fulfilled'&&combined){
    const p=publication.value,c=p.combined||{};
    const ready=['complete','complete_with_retained'].includes(c.status)&&http(c.url)&&c.layer_count>0;
    combined.replaceChildren();
    if(ready){
      combined.append(anchor(c.url,'Combined GeoPackage · EPSG:2229'),node('span',' — '+c.layer_count+' layers, '+Number(c.count).toLocaleString()+' records.'));
      if(c.retained_layers?.length)combined.append(' Includes retained source snapshots: '+c.retained_layers.join(', ')+'.');
      if(c.matches_current_index===false)combined.append(' This is the previous complete snapshot; selected individual layers have since changed.');
      if(c.sha256)combined.append(node('small',' SHA-256: '+c.sha256));
    }else combined.textContent='Combined download unavailable: the latest publication did not verify every required layer. Individual verified downloads remain available.';
    if(http(p.report_url))combined.append(' ',anchor(p.report_url,'Completeness report'));
  }
}
if(table){
  if(!document.getElementById('map-catalog-style')){
    const stylesheet=node('link');stylesheet.id='map-catalog-style';stylesheet.rel='stylesheet';
    stylesheet.href=new URL('./catalog.css',import.meta.url).href;document.head.append(stylesheet);
  }
  decorateCatalogs();
}
update().catch(()=>{if(status)status.textContent='The saved source catalog remains available; live updates could not be read.';});
