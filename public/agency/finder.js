'use strict';
const $=id=>document.getElementById(id), val=id=>$(id)?.value.trim()||'';
const norm=s=>s.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g,'');
const params=new URLSearchParams(location.search);
const states={CA:'California',WA:'Washington',OR:'Oregon',CO:'Colorado',FL:'Florida',AZ:'Arizona',ID:'Idaho',TX:'Texas',UT:'Utah',DC:'District of Columbia'};
const link=(title,url)=>Object.assign(document.createElement('a'),{textContent:title,href:url});
let current,places,record;
function evaluate(){
  const [st,city,task,note,sources]=current;
  const agency=val('agency'),date=val('date'),bid=val('bid');
  const selected=sources.filter(r=>!agency||r[0]===agency);
  const rule=[];
  if(!val('owner'))rule.push('Road owner unresolved. Check route inventory, boundaries and local agreements.');
  if(val('contract'))rule.push('Manual override recorded. Check the cited clause against applicable requirements before use.');
  else if(st==='TX'){
    rule.push('Texas manual · '+(!date||date<'2014-10-09'?'Check the TxDOT archive for the project date.':date<'2026-01-18'?'2011 Revision 2':date<'2026-11-18'?'2025 original':'2025 Revision 1'));
  }else if(st==='CO'){
    rule.push(date>='2026-01-18'?'Colorado · 11th edition and state supplement.':'Verify the applicable Colorado adoption date.');
    if(agency==='CDOT')rule.push(!bid?'Enter the bid date for M standards.':bid<'2026-09-01'?'2019 M book eligible subject to contract.':'2026 M book required for new bids.');
  }else if(st==='AZ'&&agency==='Tempe'){
    rule.push(val('overlay')==='yes'?'Southwest Overlay · T-351. For a joined curb check MAG 220-1 Type A, 12 ft joints aligned with sidewalk, under item 35.':'No overlay spacing applied. Verify district and curb connection.');
  }else if(st==='DC')rule.push('No current stop coordinate established. Geometry export withheld.');
  else rule.push('Confirm the edition with the issuer. No automatic local rule applied.');
  $('rule').textContent=rule.join(' ');
  $('refs').replaceChildren(...selected.map(([issuer,title,url,status])=>{
    const a=link(title,url);a.target='_blank';a.rel='noopener noreferrer';
    a.prepend(Object.assign(document.createElement('small'),{textContent:[issuer,status].filter(Boolean).join(' · ')}));return a;
  }));
  $('warning').textContent=selected.some(r=>r[3])?'Some publisher links could not be retrieved during review. Confirm availability with the issuer.':'';
  const url=new URL(location.pathname,location.origin);
  for(const [key,v] of Object.entries({city:norm(city),agency,date,bid,overlay:val('overlay')}))if(v)url.searchParams.set(key,v);
  $('share').href=url.href;
  record={state:st,city,task,note,agency,date,bid,overlay:val('overlay'),street:val('street'),owner:val('owner'),maintainer:val('maint'),operator:val('operator'),contract:val('contract'),rule,references:selected.map(([issuer,title,url,status])=>({issuer,title,url:new URL(url,location.href).href,status:status||'reference'}))};
}
function conditions(initial=false){
  const agency=val('agency');
  $('conditions').innerHTML=agency==='CDOT'?'<label>Bid date<input type="date" id="bid"></label>':agency==='Tempe'?'<label>Southwest Overlay and joined curb<select id="overlay"><option value="">Unknown</option><option value="yes">Both confirmed</option><option value="no">Outside or separate</option></select></label>':'';
  if(initial)for(const id of ['bid','overlay'])if($(id)&&params.has(id))$(id).value=params.get(id);
  evaluate();
}
function pick(row,initial=false){
  document.querySelector('article').hidden=false;
  current=row;
  const [st,city,task,note,refs]=row;
  for(const id of ['owner','maint','operator','contract'])$(id).value='';
  $('place').textContent=city+' · '+states[st];$('task').textContent=task;$('note').textContent=note;
  $('agency').replaceChildren(new Option('Compare all',''),...[...new Set(refs.map(x=>x[0]))].map(a=>new Option(a,a)));
  if(initial)$('agency').value=params.get('agency')||'';
  if($('agency').selectedIndex<0)$('agency').selectedIndex=0;
  const links=[['Federal MUTCD','/mutcd/'],['Signs','/signs/'],['Markings','/markings/'],['CAD','/cad/'],['Palettes','/cad/tool-palettes/'],['AutoLISP','/cad/autolisp/']];
  if(['CA','WA','OR'].includes(st))links.unshift([st+' MUTCD','/'+st.toLowerCase()+'-mutcd/'],[st+' drawings','/guides/?west=1&state='+st]);
  $('tools').replaceChildren(...links.map(([name,url])=>link(name,url)));
  for(const btn of $('list').children){btn.classList.toggle('active',btn.dataset.city===city);btn.setAttribute('aria-pressed',String(btn.dataset.city===city));}
  conditions(initial);
}
function filter(initial=false){
  const words=val('q').split(/\s+/).map(norm).filter(Boolean);
  const rows=places.filter(([st,city,task,note,refs])=>{
    const hay=norm([states[st],st,city,task,note,...refs.map(x=>x[0]+x[1])].join(' '));
    return (!val('state')||st===val('state'))&&words.every(w=>hay.includes(w));
  });
  $('count').textContent=rows.length?rows.length+' of 25 locations':'No location matches. Drawing results appear separately above.';

  $('list').replaceChildren(...rows.map(row=>{
    const b=document.createElement('button');b.dataset.city=row[1];b.textContent=row[1]+' · '+row[0];
    b.append(Object.assign(document.createElement('span'),{textContent:row[2]}));b.onclick=()=>pick(row);return b;
  }));
  if(rows.length){
    const choice=rows.find(r=>initial?norm(r[1])===params.get('city'):r===current);
    if(!choice){
      current=null;
      record=null;
      document.querySelector('article').hidden=true;
      return;
    }
    if(choice!==current)pick(choice,initial);
    else for(const b of $('list').children)b.classList.toggle('active',b.dataset.city===choice[1]);
    if(initial)$('list').querySelector('.active')?.scrollIntoView({block:'nearest'});
  }else{
    current=null;
    record=null;
    document.querySelector('article').hidden=true;
  }
}
fetch('places.json').then(r=>r.json()).then(data=>{
  places=data;
  for(const [code,name] of Object.entries(states))$('state').add(new Option(name,code));
  $('date').value=params.get('date')||'';if(!$('q').value)$('q').value=params.get('q')||'';
  if(Object.hasOwn(states,params.get('state')))$('state').value=params.get('state');
  $('state').onchange=$('q').oninput=()=>filter();
  document.querySelector('article').oninput=e=>{
    if(e.target.id==='agency'){for(const k of ['owner','maint','operator','contract'])$(k).value='';conditions();}
    else evaluate();
  };
  $('save').onclick=()=>{
    if(!current||!record)return;
    const url=URL.createObjectURL(new Blob([JSON.stringify(record,null,2)],{type:'application/json'}));
    const a=link('',url);a.download='SDS-'+norm(record.city)+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),5000);
  };
  filter(true);
}).catch(()=>{$('count').textContent='Unable to load agency sources. Reload to try again.';});
