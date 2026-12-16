import {model,bikeSpacings,exportDwg} from './marking-model.js?v=pitch1';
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
  const caption=label.textContent;
  if(key==='LINE WIDTH (IN)'){
    const hint=document.createElement('small');
    hint.textContent='0 = default line';
    label.append(hint);
  }
  if(opts||text||key==='LINE WIDTH (IN)')wrap.className='me-wide';
  return {wrap,input,p,label:caption};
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
  const axis=m.crossing;
  const params=m.spec.parameters.filter(p=>p.name!==axis?.length&&p.name!==axis?.width&&p.name!=='CONDITION'&&p.type!=='flip'&&(p.type!=='rotation'||p.name==='HATCH ANGLE'));
  const fields=params.sort((a,b)=>order(a)-order(b)).map(field);
  for(const f of fields)grid.append(f.wrap);
  let behavior,extra;
  if(axis?.bike){
    extra=field({name:'Other spacings (ft)',type:'text'});
    extra.input.removeAttribute('pattern');
    extra.input.required=false;
    extra.input.maxLength=100;
    extra.input.placeholder='Optional, separated by commas';
    const tip=document.createElement('small');
    tip.textContent='Separate with commas';
    extra.wrap.firstChild.append(tip);
    fields.find(f=>f.p.name==='DASH WIDTH (FT)').wrap.after(extra.wrap);
    $('.me-hint').textContent='In AutoCAD, set length and skew with the far grip. The width grip moves only the opposite edge.';
  }else if(axis){
    behavior=field({name:'Length grip behavior',type:'choice',options:['Keep spacing · change count','Keep count · edit spacing']});
    grid.append(behavior.wrap);
    $('.me-hint').textContent='In AutoCAD, drag the far grip for length and skew. Use the width grip to set the crosswalk width.';
  }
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
    const raised=m.calming&&values[m.vis.name]==='RAISED CROSSWALK';
    if(raised)values['SPAN WIDTH (FT)']=m.defaults['SPAN WIDTH (FT)'];
    if(m.calming)$('.me-hint').textContent=raised?
      'In AutoCAD, use the grips or Properties to set crossing width and length. The ramps stay 6 ft long.':
      'Adjust the span in AutoCAD using the length grip.';
    if(axis){
      if(behavior)values.editPitch=behavior.input.selectedIndex===1;
      if(extra)values.otherSpacings=extra.input.value;
      // A wide spacing should not be rejected by the illustrative starting span.
      values[axis.length]=Math.max(values[axis.length],values[m.pitch.name]);
    }
    let pitches;
    try{
      preview=m.evaluate(values);
      if(extra)pitches=bikeSpacings({...preview.state,otherSpacings:values.otherSpacings});
    }catch(e){
      if(extra)extra.wrap.hidden=false;
      for(const f of fields)if([m.pitch?.name,'LINE WIDTH (IN)'].includes(f.p.name))f.wrap.hidden=false;
      error(e.message);return;
    }
    if(m.pitch&&values[m.pitch.name]!==preview.state[m.pitch.name]){
      fields.find(f=>f.p===m.pitch).input.value=values[m.pitch.name]=preview.state[m.pitch.name];
    }
    current=values;
    edits.set(row.name,{...values});
    for(const {p,wrap} of fields){
      wrap.hidden=(raised&&p.name==='SPAN WIDTH (FT)')||!preview.active_params.has(p.name)||(!preview.has_patterned_hatch&&['HATCH SCALE','HATCH ANGLE'].includes(p.name));
    }
    const state=m.vis?values[m.vis.name]:row.title;
    const unit=m.pitch?.name.startsWith('DASH')?'dash':m.pitch?.name.startsWith('POST')?'post':'bar';
    const dims=preview.count?[preview.count+' '+unit+(preview.count===1?'':unit==='dash'?'es':'s')]:[];
    if(preview.count>1){
      dims.push(values[m.pitch.name]+' ft on center');
      if(unit==='dash')dims.push(Number((values[m.pitch.name]-values['DASH WIDTH (FT)']).toFixed(4))+' ft clear');
    }
    $('.me-metrics').textContent=dims.length?dims.join('   ·   '):state;
    if(extra){
      extra.wrap.hidden=!preview.count;
      $('.me-guidance').textContent=!preview.count?'This style has a continuous hatch with no dashed lines.':
        pitches.length===1?'Length adds or removes dashes at this spacing. Enter other spacings to include more choices in AutoCAD.':
        'Length adds or removes dashes. To change spacing in AutoCAD, choose a value under Dash Spacing (ft) / Style in Properties.';
    }else if(axis){
      behavior.wrap.hidden=!preview.count;
      $('.me-guidance').textContent=!preview.count?'Width and length remain editable in every style.':
        values.editPitch?'The length grip spreads the same marks. The spacing property refers to the starting length.':
        'The length grip adds or removes marks at the spacing shown. The width grip resizes them together.';
    }else $('.me-guidance').textContent=preview.count===1?
      'Only one '+unit+' fits. Reduce the spacing or increase the length for more.':preview.count?
      'Change spacing here to recalculate the count. The AutoCAD spacing grip moves the same items without adding or removing them.':
      (m.vis?'Switch styles in AutoCAD with the visibility grip.':'Use the rotation grip to orient the marking.');
    canvas.setAttribute('aria-label',row.title+' · '+state);
    drawMarking(canvas,preview.entities);
    status.className='';status.textContent='';
    submit.disabled=false;
  }
  function fill(values){
    if(extra)extra.input.value=values.otherSpacings;
    if(behavior)behavior.input.selectedIndex=values.editPitch?1:0;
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
