import {model,exportDwg} from './marking-model.js';
import {drawMarking} from './marking-draw.js';

const captions={
  'CW LENGTH':'Crossing length','XING LENGTH':'Crossing length','CW WIDTH':'Crosswalk width',
  'DASH WIDTH':'Dash length','LINE WIDTH':'Edge line global width','HATCH PATTERN':'Hatch type',
  'WORD (MAX 5)':'Pavement text','CROSSING CONFIG':'Crossing style','SYMBOL / PAINT TYPE':'Symbol or panel'
};
const patterns={AUTO:'As drawn',SOLID:'Solid',ANSI31:'ANSI31 · Diagonal',ANSI32:'ANSI32 · Double',ANSI37:'ANSI37 · Crosshatch',DOTS:'Dots',LINE:'Parallel lines'};
const pretty=key=>captions[key]||key[0]+key.slice(1).toLowerCase();
const edits=new Map();
function field(p){
  const wrap=document.createElement('label'),label=document.createElement('span');
  const key=p.name,text=p.type==='text';
  const unit=text?'':key.endsWith('(IN)')?'in':key.endsWith('(FT)')?'ft':key==='HATCH ANGLE'?'°':'';
  label.textContent=pretty(key.replace(/ \((FT|IN)\)$/,''));
  const opts=p.states?.map(s=>s.name)||p.options;
  const input=document.createElement(opts?'select':'input');
  input.name=key;
  if(opts)for(const option of opts)input.add(new Option(patterns[option]||option,option));
  else if(text){
    input.maxLength=5;input.type='text';input.pattern='[A-Za-z0-9 ]{1,5}';input.required=true;
  }else{
    input.type='number';input.inputMode='decimal';input.step='any';input.required=true;
    if(p.min!=null)input.min=p.min;
    if(p.max!=null)input.max=p.max;
  }
  wrap.append(label,input);
  if(unit){
    const suffix=document.createElement('span');suffix.className='me-unit';suffix.textContent=unit;
    wrap.append(suffix);
  }
  if(opts||text)wrap.className='me-wide';
  return {wrap,input,p,label:label.textContent};
}

export function openEditor(data,row,picker){
  const m=model(data,row);
  const dialog=document.createElement('dialog');
  dialog.className='marking-editor';
  dialog.setAttribute('aria-labelledby','me-title');
  dialog.innerHTML=`<form novalidate>
    <header><div><span>Custom dynamic block</span><h2 id="me-title"></h2></div>
      <button type="button" class="me-close" aria-label="Close editor">Close</button></header>
    <div class="me-body">
      <div class="me-preview"><canvas role="img"></canvas>
        <output class="me-metrics"></output>
        <p class="me-guidance"></p>
      </div>
      <div class="me-panel">
        <div class="me-grid"></div>
        <p class="me-hint">Set dimensions here before export. Original DWG keeps the catalog grips.</p>
      </div>
    </div>
    <footer><button type="button" class="me-reset">Reset</button>
      <span role="status"></span><button type="submit">Download custom DWG</button>
    </footer></form>`;
  const $=s=>dialog.querySelector(s),form=$('form'),grid=$('.me-grid'),canvas=$('canvas');
  const submit=$('[type=submit]'),status=$('[role=status]'),reset=$('.me-reset');
  $('#me-title').textContent=row.title;
  const priority=['XING LENGTH (FT)','LANE WIDTH (FT)','CW LENGTH (FT)','CW WIDTH (FT)','RUN LENGTH (FT)','BUFFER WIDTH (FT)','DASH SPACING (FT)','DASH WIDTH (FT)','BAR SPACING (FT)','BAR WIDTH (FT)','LINE WIDTH (IN)'];
  const order=p=>p.type==='visibility'?-1:priority.includes(p.name)?priority.indexOf(p.name):p.name.startsWith('HATCH ')?30:20;
  const params=m.spec.parameters.filter(p=>p.name!=='CONDITION'&&p.type!=='flip'&&(p.type!=='rotation'||p.name==='HATCH ANGLE'));
  const fields=params.sort((a,b)=>order(a)-order(b)).map(field);
  for(const f of fields)grid.append(f.wrap);
  let current,preview,loading=false;
  function error(message){
    submit.disabled=true;status.textContent=message;status.className='me-error';
    preview=null;drawMarking(canvas,[]);$('.me-metrics').textContent='Check the settings to restore the preview.';
    $('.me-guidance').textContent='';
  }
  function render(){
    const values={...m.defaults};
    for(const {input,p,label} of fields){
      if(input.type==='number'){
        if(!input.validity.valid)return error(label+' must be between '+p.min+' and '+p.max+'.');
        values[p.name]=input.valueAsNumber;
      }else if(p.type==='text'){
        if(!input.validity.valid||!input.value.trim())return error('Enter 1–5 letters or numbers.');
        values[p.name]=input.value.toUpperCase().trim();
      }else values[p.name]=input.value;
    }
    try{preview=m.evaluate(values)}catch(e){
      for(const f of fields)if([m.pitch?.name,'LINE WIDTH (IN)'].includes(f.p.name))f.wrap.hidden=false;
      error(e.message);return;
    }
    if(m.pitch&&values[m.pitch.name]!==preview.state[m.pitch.name]){
      fields.find(f=>f.p===m.pitch).input.value=values[m.pitch.name]=preview.state[m.pitch.name];
    }
    current=values;
    edits.set(row.name,{...values});
    for(const {p,wrap} of fields){
      wrap.hidden=!preview.active_params.has(p.name)||(!preview.has_patterned_hatch&&['HATCH SCALE','HATCH ANGLE'].includes(p.name));
    }
    const state=m.vis?values[m.vis.name]:row.title;
    const unit=m.pitch?.name.startsWith('DASH')?'dash':m.pitch?.name.startsWith('POST')?'post':'bar';
    const dims=preview.count?[preview.count+' '+unit+(preview.count===1?'':unit==='dash'?'es':'s')]:[];
    if(preview.count>1){
      dims.push(values[m.pitch.name]+' ft on center');
      if(unit==='dash')dims.push(Number((values[m.pitch.name]-values['DASH WIDTH (FT)']).toFixed(4))+' ft clear');
    }
    $('.me-metrics').textContent=dims.length?dims.join('   ·   '):state;
    $('.me-guidance').textContent=preview.count===1?
      'Only one '+unit+' fits. Reduce the spacing or increase the length for more.':preview.count?
      'Change spacing here to recalculate the count. The AutoCAD spacing grip moves the same items without adding or removing them.':
      (m.vis?'Switch styles in AutoCAD with the visibility grip.':'Use the rotation grip to orient the marking.');
    canvas.setAttribute('aria-label',row.title+' · '+state);
    drawMarking(canvas,preview.entities);
    status.className='';status.textContent='';
    submit.disabled=false;
  }
  function fill(values){
    for(const {p,input} of fields)input.value=values[p.name];
    render();
  }
  form.oninput=render;
  $('.me-close').onclick=()=>dialog.close();
  reset.onclick=()=>fill(m.defaults);
  form.onsubmit=async e=>{
    e.preventDefault();
    if(loading||!preview)return;
    loading=true;
    for(const f of form.elements)if(f.matches('input,select,button:not(.me-close)'))f.disabled=true;
    status.className='';status.textContent='Building DWG…';
    try{
      const {bytes,name}=await exportDwg(m,current);
      if(!dialog.open)return;
      const link=document.createElement('a');
      link.href=URL.createObjectURL(new Blob([bytes],{type:'application/acad'}));
      link.download=name;link.textContent='Save again';status.replaceChildren(link);link.click();
      setTimeout(()=>{URL.revokeObjectURL(link.href);link.remove()},120000);
    }catch(e){
      console.error(e);status.className='me-error';status.textContent='Could not build this DWG. Check the settings and retry.';
    }finally{
      loading=false;
      for(const f of form.elements)f.disabled=false;
    }
  };
  const resize=new ResizeObserver(()=>drawMarking(canvas,preview?.entities||[]));
  dialog.onclose=()=>{
    if(m.vis&&picker&&current&&picker.value!==current[m.vis.name]){
      picker.value=current[m.vis.name];picker.dispatchEvent(new Event('change'));
    }
    resize.disconnect();dialog.remove();
  };
  document.body.append(dialog);dialog.showModal();
  const start={...(edits.get(row.name)||m.defaults)};
  if(m.vis&&picker?.value)start[m.vis.name]=picker.value;
  fill(start);resize.observe(canvas);
}
