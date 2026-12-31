'use strict';
const $=id=>document.getElementById(id), val=id=>$(id)?.value.trim()||'';
const norm=s=>s.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g,'');
const params=new URLSearchParams(location.search);
const states={CA:'California',WA:'Washington',OR:'Oregon',CO:'Colorado',FL:'Florida',AZ:'Arizona',ID:'Idaho',TX:'Texas',UT:'Utah',DC:'District of Columbia'};
const link=(title,url)=>Object.assign(document.createElement('a'),{textContent:title,href:url});
let current,places,record;
function evaluate(){
  const [st,city,task,note,sources]=current;
  const agency=val('agency');
  const selected=sources.filter(r=>!agency||r[0]===agency);
  $('refs').replaceChildren(...selected.map(([issuer,title,url,status])=>{
    const a=link(title,url);a.target='_blank';a.rel='noopener noreferrer';
    a.prepend(Object.assign(document.createElement('small'),{textContent:[issuer,status].filter(Boolean).join(' · ')}));return a;
  }));
  $('warning').textContent=selected.some(r=>r[3])?'Some publisher links could not be retrieved during review. Confirm availability with the issuer.':'';
  const url=new URL(location.pathname,location.origin);
  for(const [key,v] of Object.entries({city:norm(city),agency}))if(v)url.searchParams.set(key,v);
  $('share').href=url.href;
  record={state:st,city,agency,references:selected.map(([issuer,title,url,status])=>({issuer,title,url:new URL(url,location.href).href,status:status||'reference'}))};
}
function pick(row,initial=false){
  document.querySelector('article').hidden=false;
  current=row;
  const [st,city,task,note,refs]=row;
  $('place').textContent=states[st];$('task').textContent=city;
  $('agency').replaceChildren(new Option('Compare all',''),...[...new Set(refs.map(x=>x[0]))].map(a=>new Option(a,a)));
  if(initial)$('agency').value=params.get('agency')||'';
  if($('agency').selectedIndex<0)$('agency').selectedIndex=0;
  const links=[['Signs','/signs/cad/?area='+st],['Markings','/markings/?area='+st],['CAD','/cad/?area='+st]];
  if(['CA','WA','OR'].includes(st))links.unshift([st+' MUTCD','/'+st.toLowerCase()+'-mutcd/'],[st+' drawings','/guides/?west=1&state='+st]);
  $('tools').replaceChildren(...links.map(([name,url])=>link(name,url)));
  for(const btn of $('list').children){btn.classList.toggle('active',btn.dataset.city===city);btn.setAttribute('aria-pressed',String(btn.dataset.city===city));}
  evaluate();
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
    b.onclick=()=>pick(row);return b;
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
  if(!$('q').value)$('q').value=params.get('q')||'';
  if(Object.hasOwn(states,params.get('state')))$('state').value=params.get('state');
  $('state').onchange=$('q').oninput=()=>filter();
  $('agency').onchange=evaluate;
  $('save').onclick=()=>{
    if(!current||!record)return;
    const url=URL.createObjectURL(new Blob([JSON.stringify(record,null,2)],{type:'application/json'}));
    const a=link('',url);a.download='SDS-'+norm(record.city)+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),5000);
  };
  filter(true);
}).catch(()=>{$('count').textContent='Unable to load agency sources. Reload to try again.';});
