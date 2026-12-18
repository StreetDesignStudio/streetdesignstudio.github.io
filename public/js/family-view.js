// Plot the original BlockLab entities. Model coordinates are Y-up, in drawing units.
const cache=new Map();
async function family(row){
  if(!cache.has(row.name)){
    cache.set(row.name,(async()=>{
      const response=await fetch('/js/family-plots/'+row.name+'.json.gz?v='+row.sha+'.2');
      if(!response.ok)throw Error('Drawing unavailable');
      let bytes=new Uint8Array(await response.arrayBuffer());
      if(bytes[0]===31&&bytes[1]===139){
        const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
        bytes=new Uint8Array(await new Response(stream).arrayBuffer());
      }
      const data=JSON.parse(new TextDecoder().decode(bytes));
      const names=row.states.length?row.states:['Default'];
      if(data.sha!==row.sha||data.plots.length!==names.length||names.some((n,i)=>data.states[i]!==n||!data.plots[i]?.length))
        throw Error('Drawing version mismatch');
      return data.plots;
    })().catch(error=>{cache.delete(row.name);throw error}));
  }
  return cache.get(row.name);
}
const rings=e=>e.rings?.length?e.rings:[e.boundary,...(e.holes||[])];
// A ring item is [x,y] (line) or [x1,y1,x2,y2,x,y] (cubic Bezier from the DWG).
const mid=(a,p)=>{const t=.5,u=.5;return [u*u*u*a[0]+3*u*u*t*p[0]+3*u*t*t*p[2]+t*t*t*p[4],u*u*u*a[1]+3*u*u*t*p[1]+3*u*t*t*p[3]+t*t*t*p[5]];};
function corners(ring){
  const out=[];let last=null;
  for(const p of ring){
    if(p.length===6&&last)out.push(mid(last,p));
    last=p.length===6?[p[4],p[5]]:p;out.push(last);
  }
  return out;
}
const rad=d=>d*Math.PI/180;
function bounds(items){
  let x1=Infinity,y1=Infinity,x2=-Infinity,y2=-Infinity;
  function include([x,y],pad=0){
    x1=Math.min(x1,x-pad);x2=Math.max(x2,x+pad);
    y1=Math.min(y1,y-pad);y2=Math.max(y2,y+pad);
  }
  for(const e of items){
    if(e.type==='HATCH')for(const r of rings(e))for(const p of corners(r))include(p);
    else if(e.type==='TEXT'){
      const h=e.height||.6, w=h*.4*e.text.length;
      const cs=Math.cos(rad(e.rot||0)),sn=Math.sin(rad(e.rot||0));
      for(const dx of [-w,w])for(const dy of [-h*.65,h*.65])include([e.pos[0]+dx*cs-dy*sn,e.pos[1]+dy*cs+dx*sn]);
    }else if(e.center)include(e.center,e.radius);
    else for(const p of e.points?corners(e.points):[e.start,e.end])include(p,(e.width||0)/2);
  }
  return {x:(x1+x2)/2,y:(y1+y2)/2,w:x2-x1,h:y2-y1};
}
export function plot(canvas,items){
  const w=canvas.clientWidth,h=canvas.clientHeight;
  if(!w||!h)return;
  const ratio=Math.min(3,window.devicePixelRatio||1);
  canvas.width=Math.round(w*ratio);canvas.height=Math.round(h*ratio);
  const ctx=canvas.getContext('2d'),b=bounds(items);
  const scale=.85*Math.min(w/Math.max(b.w,1e-7),h/Math.max(b.h,1e-7));
  const point=([x,y])=>[w/2+(x-b.x)*scale,h/2-(y-b.y)*scale];
  ctx.scale(ratio,ratio);
  function trace(points,close){
    points.forEach((p,i)=>!i?ctx.moveTo(...point(p)):p.length===6?
      ctx.bezierCurveTo(...point(p),...point(p.slice(2)),...point(p.slice(4))):ctx.lineTo(...point(p)));
    if(close)ctx.closePath();
  }
  for(const e of items){
    ctx.save();ctx.beginPath();
    ctx.fillStyle=ctx.strokeStyle=e.hex||'#fff';
    ctx.lineWidth=Math.max(1.15,(e.width||0)*scale);
    if(e.linetype==='DASHED')ctx.setLineDash([7,5]);
    switch(e.type){
      case 'HATCH':{
        if(e.pattern==='NONE')break;
        for(const ring of rings(e))trace(ring,true);
        if(!e.pattern||e.pattern==='SOLID')ctx.fill('evenodd');
        else{
          ctx.clip('evenodd');
          const span=Math.hypot(w,h),step=Math.max(4,.36*(e.scale||2)*scale);
          ctx.translate(w/2,h/2);ctx.rotate(-rad(e.angle??45));
          ctx.beginPath();
          for(let k=-span;k<=span;k+=step){
            if(e.pattern==='DOTS'){
              for(let j=-span;j<=span;j+=step)ctx.fillRect(k,j,1.6,1.6);
            }else{ctx.moveTo(k,-span);ctx.lineTo(k,span)}
          }
          ctx.stroke();
        }
        break;
      }
      case 'SOLID':trace(e.points,true);ctx.fill();break;
      case 'LWPOLYLINE':trace(e.points,e.closed);ctx.stroke();break;
      case 'LINE':trace([e.start,e.end]);ctx.stroke();break;
      case 'ARC':case 'CIRCLE':{
        const full=e.type==='CIRCLE';
        ctx.arc(...point(e.center),e.radius*scale,full?0:-rad(e.start_angle),full?2*Math.PI:-rad(e.end_angle),!full);
        ctx.stroke();break;
      }
      case 'TEXT':
        ctx.translate(...point(e.pos));ctx.rotate(-rad(e.rot||0));
        ctx.font='bold '+Math.max(1,(e.height||.6)*scale)+'px monospace';
        ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(e.text,0,0);
        break;
    }
    ctx.restore();
  }
}
const views=new WeakMap();
const visible=new IntersectionObserver(entries=>{
  for(const entry of entries)if(entry.isIntersecting){
    visible.unobserve(entry.target);views.get(entry.target)?.load();
  }
},{rootMargin:'240px'});
const resize=new ResizeObserver(entries=>{
  for(const entry of entries)views.get(entry.target)?.draw();
});
export function mount(card,row,initial){
  const frame=document.createElement('div'),controls=document.createElement('div');
  frame.className='plot-box';controls.className='plot-controls';
  frame.innerHTML='<canvas role="img"></canvas><span role="status">Loading preview…</span><button type="button" class="enlarge">Enlarge</button>';
  controls.innerHTML='<div class="state-header"><span>Visibility state</span><output></output></div><div class="state-picker"><button type="button" aria-label="Previous state">‹</button><select aria-label="Visibility state"></select><button type="button" aria-label="Next state">›</button></div>';
  const canvas=frame.querySelector('canvas'),status=frame.querySelector('span'),expand=frame.querySelector('button');
  const select=controls.querySelector('select'),counter=controls.querySelector('output');
  const names=row.states.length?row.states:['Default'];
  for(const name of names)select.add(new Option(name,name));
  select.selectedIndex=Math.max(0,names.indexOf(initial));
  if(!row.states.length){
    controls.querySelector('.state-header span').textContent='Adjustable grips · Default view';
    controls.querySelector('.state-picker').hidden=true;
  }
  const info=card.firstElementChild;
  card.prepend(frame);info.insertBefore(controls,info.querySelector('details'));
  let plots,pending=false,modal;
  function draw(){
    const i=select.selectedIndex;
    if(plots)plot(canvas,plots[i]);
    if(modal?.open){
      modal.querySelector('h2').textContent=row.title+' · '+names[i];
      if(plots)plot(modal.querySelector('canvas'),plots[i]);
    }
  }
  async function load(){
    if(pending||plots)return;
    pending=true;status.hidden=false;status.textContent='Loading preview…';
    try{
      plots=await family(row);
      if(!frame.isConnected)return;
      draw();status.hidden=true;expand.disabled=false;
    }catch{
      plots=null;status.textContent='Preview unavailable. ';
      const retry=document.createElement('button');retry.textContent='Retry';retry.onclick=load;status.append(retry);
    }finally{pending=false}
  }
  function update(){
    const i=select.selectedIndex;
    canvas.setAttribute('aria-label',row.title+' · '+names[i]);
    if(row.states.length)counter.textContent=(i+1)+' / '+names.length;
    draw();
  }
  function step(delta){select.selectedIndex=(select.selectedIndex+delta+names.length)%names.length;update();load()}
  const [prev,next]=controls.querySelectorAll('button');
  prev.onclick=()=>step(-1);next.onclick=()=>step(1);
  select.onchange=()=>{update();load()};
  expand.disabled=true;
  expand.onclick=()=>{
    modal=document.createElement('dialog');modal.className='family-zoom';
    modal.innerHTML='<header><h2 id="plot-title"></h2><button type="button">Close</button></header><canvas role="img" aria-labelledby="plot-title"></canvas><footer></footer>';
    modal.setAttribute('aria-labelledby','plot-title');
    modal.querySelector('button').onclick=()=>modal.close();
    const zoom=modal.querySelector('canvas');
    views.set(zoom,{draw});resize.observe(zoom);
    const anchor=document.createComment('state controls');
    controls.before(anchor);modal.querySelector('footer').append(controls);
    modal.onclose=()=>{anchor.replaceWith(controls);resize.unobserve(zoom);modal.remove();modal=null;expand.focus()};
    document.body.append(modal);modal.showModal();draw();
  };
  views.set(canvas,{load,draw});update();resize.observe(canvas);visible.observe(canvas);
  return ()=>{visible.unobserve(canvas);resize.unobserve(canvas);views.delete(canvas)};
}
