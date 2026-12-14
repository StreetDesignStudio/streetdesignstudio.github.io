/* CAMS traces describe where to inspect. They are never placement or CAD inputs. */
export const issueNames={
  split:'Possible split junction. Resolve both nodes together',
  crossing:'Check road levels and connections', open_end:'Corridor endpoint needs review',
  nearby_endpoint:'Nearby unconnected endpoint', same_name_fork:'Check the fork',
  ambiguous_arm:'Multiple source branches',missing_arm:'Source arm unavailable',
  loop:'Loop geometry',same_node:'Both ends at one node',level:'Check elevation'
};
export const markings=['solid_white','broken_white','solid_yellow','broken_yellow','double_yellow',
  'edge_line','bike_buffer','bus_lane','other'];
export function traceFrom(path,arm,ft=path.ft){
  if(!Number.isFinite(ft)||ft<0||ft>path.ft||!path.ends.includes(arm))throw Error('Outside the source path');
  const reverse=path.ends[1]===arm;
  const points=reverse?path.trace.slice().reverse().map(([x,y,d])=>[x,y,path.ft-d]):path.trace;
  const line=[points[0].slice(0,2)];
  for(let i=1;i<points.length&&ft>0;i++){
    const [a,b,s]=points[i-1], [x,y,e]=points[i];
    if(ft>=e)line.push([x,y]);
    else{
      const t=(ft-s)/(e-s);
      if(t>0)line.push([a+t*(x-a),b+t*(y-b)]);
      break;
    }
  }
  return line;
}
export function resolveArm(doc,id){
  const arm=doc.arms[id];
  if(!arm||arm.paths.length!==1)throw Error('Unresolved approach');
  const key=arm.paths[0],path=doc.paths[key];
  if(!path||!path.ends.includes(id))throw Error('Missing source');
  const other=path.ends.find(k=>k&&k!==id);
  return {key,path,arm,other,neighbor:other?doc.arms[other].node:null};
}
export function intersectionQueue(doc,ui,start){
  const {el,title,fmt,button,link,table,body,clear,home,optionList,field,line,inspect,pin,showSite,drafts,ctx}=ui;
  const ids=Object.keys(doc.nodes);
  const route=optionList('Pilot corridor',doc.order.map(name=>[name,name]),list);
  const filter=optionList('Show intersections',[['all','All intersections'],['held','Topology checks'],['gap','Gaps beyond original checks'],['new','No local notes']],list);
  const query=el('input');query.type='search';query.placeholder='Cross street or node ID';query.setAttribute('aria-label',query.placeholder);
  const results=el('div');results.className='la-results';
  const name=id=>doc.nodes[id].corridor+' × '+doc.nodes[id].cross;
  const held=node=>node.kind==='candidate'||node.legs.some(k=>doc.arms[k].paths.some(p=>doc.paths[p].issues.length));
  const gap=node=>node.legs.some(k=>doc.arms[k].paths.some(p=>doc.paths[p].outsideFt>0));
  const touched=id=>drafts().some(d=>d.target?.id===id&&d.target.type==='transition'&&doc.arms[d.target.leg]?.version===d.target.version);
  const go=(id,arm)=>{ctx.setQuery({review:id});detail(id,arm);};
  function list(){
    const text=query.value.trim().toLowerCase();
    const found=ids.filter(id=>{
      const n=doc.nodes[id];
      return n.corridor===route.value&&(name(id)+' '+id).toLowerCase().includes(text)&&
        (filter.value==='all'||filter.value==='held'&&held(n)||filter.value==='gap'&&gap(n)||filter.value==='new'&&!touched(id));
    });
    const s=doc.summary[route.value];
    results.replaceChildren(el('p',fmt(found.length)+' results · '+fmt(s.junctions)+' source junctions · '+s.crossings+' possible crossings'));
    if(!found.length)results.append(el('p','Try another cross street or clear the filter.'));
    for(const key of found){
      const n=doc.nodes[key];
      const row=button(n.cross,()=>go(key));
      row.append(el('small',[n.legs.length+' approaches',n.kind==='candidate'?'Crossing held':held(n)?'Check connections':'Unreviewed',
        ...(touched(key)?['Local draft']:[]),key.slice(-4)].join(' · ')));
      results.append(row);
    }
  }
  function exceptions(){
    clear();body.append(button('‹ Intersections',browse),el('h3','Source connections'),
      el('p','Review the gap or fork before joining adjacent paths. A dashed guide shows only the county source.'));
    for(const [id,p] of Object.entries(doc.paths))if(!p.ends.some(Boolean)){
      const trace=p.trace.map(pt=>pt.slice(0,2));
      body.append(button(p.route+' · '+Math.round(p.ft)+' ft without a junction',()=>pin(trace[0],trace,true)),
        el('p',id+' · CAMS '+p.sources.join(', ')));
    }
    for(const w of doc.warnings){
      body.append(button(issueNames[w.reason],()=>pin(w.xy)),el('p','CAMS '+w.sources.join(', ')));
      const nodes=new Set(w.paths.flatMap(k=>doc.paths[k].ends).filter(Boolean).map(k=>doc.arms[k].node));
      for(const key of nodes)body.append(button(name(key)+' · '+key.slice(-4),()=>go(key)));
    }
    body.scrollTop=0;
  }
  function browse(){
    clear();ctx.setQuery({review:'intersections'});
    body.append(button('‹ All queues',()=>{ctx.setQuery({review:null});home();}),el('h3','Intersection review'),
      el('p','LA City · Start at the intersection. Follow turn pockets and tapers before checking the next block.'),
      line(button('Ohio',()=>go('WES-642818330-184235772')),button('Wilshire',()=>go('WES-642719547-184406086')),
        button('Hollywood',()=>go('SUN-647474843-185823007')),button('Unlinked paths and forks',exceptions)),route,filter,query,results);
    query.oninput=list;list();body.scrollTop=0;
  }
  function detail(id,selected){
    clear();
    const node=doc.nodes[id];route.value=node.corridor;
    const label=el('h3',name(id)), info=el('div');info.className='la-network';
    const arm=optionList('Select approach',node.legs.map(k=>{
      const a=doc.arms[k];return [k,a.street+' · '+Math.round(a.bearing)+'°'];
    }),render);
    if(selected&&node.legs.includes(selected))arm.value=selected;
    body.append(button('‹ Intersections',browse),label,el('p',id+' · '+node.legs.length+' approaches'),field('Approach · looking away from junction',arm),info);
    function render(){
      const leg=arm.value,{path,other,neighbor,arm:a}=resolveArm(doc,leg);
      const track=traceFrom(path,leg);
      pin(node.xy,track,true);
      info.replaceChildren();
      const issues=path.issues.map(k=>issueNames[k]||title(k));
      if(node.issues.some(k=>!path.issues.includes(k)))issues.push('Other approaches here need a connectivity check');
      if(path.ft<a.oldFt-.05)issues.push('The old check extends past this source path');
      if(node.kind==='candidate')issues.unshift('Possible crossing. Resolve connectivity before checking paint.');
      const badges=el('div');badges.className='la-metrics';
      for(const [v,t] of [[path.ft,'Source path'],[path.outsideFt,'Outside old checks']]){
        const metric=el('div');metric.append(el('strong',fmt(Math.round(v))+' ft'),el('small',t));badges.append(metric);
      }
      info.append(badges);
      if(issues.length){const alert=el('p',issues.join(' · '));alert.className='la-warning';info.append(alert);}
      const actions=line(button('Inspect transition',()=>transition(id,leg)),button('Zoom to node',()=>pin(node.xy,track)),
        button('Full path',()=>pin(node.xy,track,true)));
      info.append(actions,el('p','Dashed CAMS guide only. The path ends at the next node or source limit. Measure the actual transition separately.'));
      if(neighbor){
        const next=doc.nodes[neighbor];
        info.append(button((next.kind==='candidate'?'Check possible crossing at ':'Open far end at ')+next.cross,()=>go(neighbor,other)));
      }else info.append(el('p','No matching pilot junction at the far end. Check the source limit before continuing.'));
      const local=drafts().filter(d=>d.target?.leg===leg&&d.target.version===a.version);
      if(local.length)info.append(el('p',local.length+' local draft(s) · pending independent review'));
      info.append(el('h3','Original inspection area'),el('p',node.kind==='candidate'?'Only a topology check is available here.':
        'The existing checklist covers the first '+fmt(a.oldFt)+' ft. Review missing markings as well as drawn ones.'),
        button(node.kind==='candidate'?'Check connectivity':'Open approach checklist',()=>showSite(id,leg,()=>detail(id,leg))));
      const details=el('details');
      details.append(el('summary','Pavement records by area'),table(['Type','Approach','Full path'],doc.subjects.map((kind,i)=>
        [title(kind),node.kind==='candidate'?'Held':kind==='arrow'&&a.heldOnly?'Held only':a.short.includes(i)?'Nearby':'None',
          path.near.includes(i)?'Nearby':kind==='arrow'&&path.heldArrows?'Held only':'None'])),
        el('p',path.heldArrows+' withheld arrow record(s) along this path. Check these separately.'),
        el('p','Nearby means a record intersects the search area. None means an omission check is needed. Search areas can overlap.'));
      const records=el('details'),o=node.observations;
      records.append(el('summary','Nearby asset records and sources'),table(['Source records','Nearby'],[
        ['Signal equipment',o.signals],['Intersection controls',o.controls],['Signs',o.signs],['Hydrants',o.hydrants]]),
        el('p','Records can refer to the same asset. Verify identity and location. CAMS IDs '+path.sources.join(', ')+'.'),
        link('County road source','https://www.arcgis.com/home/item.html?id=0a72e51eab7949678aff0670bf5d108b'));
      info.append(details,records);
    }
    render();body.scrollTop=0;
  }
  function transition(id,leg){
    const node=doc.nodes[id],{key,path,arm}=resolveArm(doc,leg);
    const target={type:'transition',id,leg,xy:node.xy,label:name(id),line:traceFrom(path,leg),fit:true,
      category:node.kind==='candidate'?'topology':'transition',detail:arm.street+' · '+Math.round(arm.bearing)+'° outward · '+fmt(path.ft)+' ft available. A source endpoint is not proof of a transition.'};
    inspect(target,()=>detail(id,leg),form=>{
      const number=(min,max,step='any')=>{
        const box=el('input');box.type='number';box.step=step;
        if(min!==null)box.min=min;if(max!==null)box.max=max;
        return box;
      };
      const ft=number(0,path.ft),lanes=number(0,null,1);
      ft.placeholder='Leave blank if unknown';lanes.placeholder='Observed through and turn lanes';
      const ties=el('div');ties.className='la-ties';
      const inputs=[];
      function add(){
        const row=el('fieldset'),kind=optionList('Marking pattern',markings.map(m=>[m,title(m)]));
        const offset=number(null,null),heading=number(0,359.999999);
        offset.required=heading.required=true;
        const spec={row,kind,offset,heading};inputs.push(spec);
        row.append(field('Pattern',kind),field('Offset from guide (ft, right positive)',offset),field('Outward heading (° true)',heading),
          button('Remove line',()=>{inputs.splice(inputs.indexOf(spec),1);row.remove();}));ties.append(row);
      }
      const preview=()=>{
        target.line=ft.value!==''&&ft.validity.valid?traceFrom(path,leg,ft.valueAsNumber):traceFrom(path,leg);
        if(target.line.length<2)target.line=null;
        pin(node.xy,target.line,true);
      };
      ft.onchange=preview;
      if(node.kind==='junction'){
        form.append(field('Observed transition end (ft from node)',ft),
          el('p','Follow the bend. Include the pocket and taper. If the transition continues past this path, leave the end blank and describe it.'),
          field('Lane count at that point',lanes),ties,button('Add marking at transition',add));
      }else form.append(el('p','Connectivity unresolved. Document grade, access and whether the roads connect.'));
      target.fields=()=>{
        if((inputs.length||lanes.value)&&!ft.value)throw Error('Enter the measured end before recording lanes or offsets.');
        if(new Set(inputs.map(x=>x.offset.valueAsNumber)).size!==inputs.length)throw Error('Each marking needs its own offset.');
        if(lanes.value&&!Number.isSafeInteger(lanes.valueAsNumber))throw Error('Enter a whole lane count.');
        return {version:arm.version,path:key,station_ft:ft.value===''?null:ft.valueAsNumber,lanes:lanes.value===''?null:lanes.valueAsNumber,
          lines:inputs.map(x=>({pattern:x.kind.value,offset_ft:x.offset.valueAsNumber,heading_deg:x.heading.valueAsNumber}))};
      };
    });
  }
  if(Object.hasOwn(doc.nodes,start))detail(start);else browse();
}
