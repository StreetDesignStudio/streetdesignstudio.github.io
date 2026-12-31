// Official mode starts from pinned publisher faces (sign-official.json) and
// changes only an explicitly variable legend. Custom mode is non-standard.
// This editor never changes a catalog record or its CAD geometry.
(() => {
  const trigger=document.querySelector('[data-sign-editor]');
  if(!trigger||document.getElementById('se-dialog'))return;
  const dialog=document.createElement('dialog');
  dialog.id='se-dialog';
  dialog.setAttribute('aria-labelledby','se-title');
  dialog.innerHTML='<header><h2 id="se-title">Design a sign</h2><div class="se-files"><button data-open>Open</button><input type="file" accept=".json,application/json" hidden><button data-save>Save project</button><button data-close>Close</button></div></header>'+
    '<div class="se-body"><section class="se-preview" aria-label="Sign preview"><div class="se-stage"></div>'+
    '<div class="se-caption"><strong data-kind></strong><span data-size></span></div>'+
    '<p><a data-source target="_blank" rel="noopener"></a></p></section>'+
    '<section class="se-controls" aria-label="Design controls">'+
    '<label>Sign type<select data-type></select></label><div class="se-grid" data-official></div>'+
    '<label class="se-custom">Sign text<textarea rows="4" spellcheck="false" maxlength="400" aria-describedby="se-hint"></textarea></label>'+
    '<p id="se-hint" class="se-custom"><button data-add>Add line</button></p>'+
    '<details data-schedule><summary>Several signs</summary>'+
    '<label>Sign<select data-picker></select></label><div class="se-panel-fields"><label>Name<input data-panel-name maxlength="80" value="Sign 1" required></label><label>Quantity<input data-quantity type="number" min="1" max="9999" step="1" value="1" required></label></div>'+
    '<p data-totals aria-live="polite"></p><div class="se-buttons"><button data-duplicate>Add a sign</button><button data-remove>Remove</button><button data-undo hidden>Undo</button></div>'+
    '<div class="se-set"><strong>All signs</strong><div class="se-buttons"><button data-set="dwg">DWG</button><button data-set="dxf">DXF</button><button data-csv>List (CSV)</button><button data-batch aria-expanded="false" aria-controls="se-paste">Paste from Excel</button></div><div id="se-paste" hidden></div></div></details>'+
    '<details class="se-custom"><summary>Layout and lettering</summary><div class="se-grid">'+
    '<label class="se-wide">Panel size<select data-panel><option value="">Custom dimensions</option></select></label><p data-panel-source hidden class="se-wide"></p><label>Width (in)<input type="number" min="6" max="144" step="0.25" data-width></label>'+
    '<label>Height (in)<input type="number" min="6" max="144" step="0.25" data-height></label>'+
    '<label>Layout<select data-layout><option value="even">Even rows</option><option value="first">Large heading</option><option value="last">Large last line</option></select></label>'+
    '<label>Colors<select data-color></select></label>'+
    '<label>FHWA alphabet<select data-font><option value="B">Series B</option><option value="C">Series C</option><option value="D">Series D</option><option value="E">Series E</option><option value="EM">E Modified</option><option value="F">Series F</option></select></label>'+
    '<label>Text size<input type="range" min="55" max="100" data-scale></label>'+
    '<p class="se-wide" data-letter-note hidden><button data-retry hidden>Retry lettering</button></p><label>Edge margin (%)<input type="number" min="6" max="30" step="0.5" data-margin></label><label>Line spacing (%)<input type="number" min="50" max="100" step="5" data-spacing></label><label>Corner radius (in)<input type="number" data-radius min="0" max="12" step="0.25"></label><label><input type="checkbox" data-border> Inner border</label><label><input type="checkbox" data-caps> Uppercase</label>'+
    '</div></details><details class="se-custom"><summary>Adjust individual lines</summary><div data-lines></div></details>'+
    '<details><summary>Print</summary><label><input type="checkbox" data-dims> Show dimensions</label>'+
    '<div class="se-grid"><label>Print scale<select data-ratio><option value="8">1:8</option><option value="4">1:4</option><option value="2">1:2</option><option value="1">Full size</option></select></label><button data-print>Print</button></div></details><button data-reset>Reset</button></section></div>'+
    '<p class="se-wide">Editable MTEXT · <a href="/downloads/sign-fonts/SDS-SHS-fonts.zip" download>Install sign fonts</a> before opening a drawing. Check kerning and plotted spacing.</p><footer><span role="status"></span><button data-export="svg">SVG</button><button data-export="dxf">DXF</button><button data-export="dwg">DWG</button></footer>';
  document.body.append(dialog);
  const $=sel=>dialog.querySelector(sel);
  const field=k=>$('[data-'+k+']');
  const type=field('type'), text=$('textarea'), stage=$('.se-stage'), status=$('[role=status]');
  const buttons=[...dialog.querySelectorAll('[data-export]')];
  // Colors sampled from the FHWA 2024 SHS vector faces.
  const colors={'Red on white':['#bf311a','#fff'],'Green on white':['#006f53','#fff'],'White on green':['#fff','#006f53'],'Black on white':['#231f20','#fff'],'White on blue':['#fff','#005a9c']};
  const CUSTOM='Custom (not a standard sign)';
  const seriesNames=Object.fromEntries([...field('font').options].map(option=>[option.value,option.text]));
  const templates={[CUSTOM]:{w:36,h:24,layout:'even',color:'White on blue',lines:['PUBLIC PARKING','OPEN DAILY']}};
  // Earlier editor types were generic panels. Projects saved with them open as custom panels.
  const legacyTypes=new Set(['Parking','Street name','Direction','Speed','Custom']);
  let officialSet={},officialFailed=false,officialLoad=null;
  const officialBox=field('official');
  function fetchOfficial(){
    officialLoad??=fetch('/js/sign-official.json?v=b0d81304e061').then(r=>{if(!r.ok)throw Error();return r.json();}).then(data=>{
      if(!Array.isArray(data.templates)||!data.templates.length)throw Error();
      const groups=new Map();
      for(const t of data.templates){
        officialSet[t.code]=t;
        if(!groups.has(t.group)){const g=document.createElement('optgroup');g.label=t.group;groups.set(t.group,g);}
        groups.get(t.group).append(new Option(t.title+' ('+t.code+')',t.code));
      }
      const custom=type.querySelector('optgroup');
      type.replaceChildren(...groups.values(),custom);
    }).catch(()=>{officialFailed=true;officialLoad=null;});
    return officialLoad;
  }
  const customGroup=document.createElement('optgroup');
  customGroup.label='Other';
  customGroup.append(new Option(CUSTOM,CUSTOM));
  type.append(customGroup);
  const isOfficial=()=>Object.hasOwn(officialSet,type.value);
  Object.keys(colors).forEach(key=>field('color').add(new Option(key,key)));
  const drafts=new Map();
  const panel=field('panel');
  for(const size of ['12 × 18','18 × 24','24 × 30','24 × 36','30 × 36','36 × 36','36 × 24','48 × 9','48 × 12','48 × 24','60 × 12','72 × 18']){
    panel.add(new Option(size+' in',size));
  }
  const sfSizes=[
    ['SF1','Temporary street name',48,18,8],
    ['SF10-L / R','Street detour',48,24,8],
    ['D4-1 (SF)L / R','Parking garage',30,36,9]
  ].map(([id,title,w,h,page])=>({
    id,title,w,h,source:'SFMTA '+id+' · source PDF, page '+page,
    scheduleSource:'SFMTA '+id,
    url:'https://www.sfmta.com/media/44463/download?inline#page='+page
  }));
  const beavertonSizes=[
    {code:'2303',speed:'25 mph or less',h:8,widths:[24,30,36],asset:'10c4d427-e1d9-42b7-91bd-9b3d9f99cfd0'},
    {code:'2304',speed:'30 mph or greater',h:10,widths:[24,30,36,42,48],asset:'5cecf23c-af5e-49d4-b454-7815e97cc382'}
  ].flatMap(({code,speed,h,widths,asset})=>widths.map(w=>({
    id:'BEAVERTON-'+code+'-'+w,title:code+' · '+speed,w,h,
    source:'Beaverton '+code+' · Jan 2025, page 1',
    url:'https://www.beavertonoregon.gov/asset/'+asset+'#page=1'
  })));
  const sizes=new Map();
  for(const [label,items] of [['SFMTA · size only',sfSizes],['Beaverton street name · size only',beavertonSizes]]){
    const group=document.createElement('optgroup');
    group.label=label;
    for(const item of items){
      sizes.set(item.id,item);
      group.append(new Option(item.title+' · '+item.w+' × '+item.h,item.id));
    }
    panel.append(group);
  }
  let ref='', styles=[];
  const cleanLine=line=>line.trim().replace(/\s+/g,' ');
  function lineParts(line,split){
    const chars=[...line];
    return [chars.slice(0,split).join('').trim(),chars.slice(split).join('').trim()];
  }
  function capHeight(value){
    let inches=value;
    if(typeof value==='string'){
      const fraction=/^(\d+)\s*\/\s*(\d+)$/.exec(value);
      if(!fraction)return NaN;
      const numerator=Number(fraction[1]),denominator=Number(fraction[2]);
      if(!Number.isSafeInteger(numerator)||!Number.isSafeInteger(denominator)||denominator===0)return NaN;
      inches=numerator/denominator;
    }else if(!Number.isFinite(value)||value*4%1!==0)return NaN;
    return inches>=.5&&inches<=24?inches:NaN;
  }
  const validCapHeight=value=>Number.isFinite(capHeight(value));
  function readCapHeight(input){
    const value=input.value.trim();
    if(value==='')return null;
    // Keep the existing numeric project fields for quarter-inch values.
    return /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value)?Number(value):value;
  }
  function showCapHeight(input,value){
    // Do not remove a decimal point or move the caret while the user types it.
    if(readCapHeight(input)!==(value??null))input.value=value??'';
  }
  function validMixedLine(line,mix,height){
    const chars=[...line];
    return Boolean(mix&&Number.isInteger(mix.split)&&mix.split>0&&mix.split<chars.length&&chars[mix.split-1]!==' '&&
      Object.hasOwn(seriesNames,mix.first)&&Object.hasOwn(seriesNames,mix.second)&&
      Number.isFinite(mix.gap)&&mix.gap>=0&&mix.gap<=144&&validCapHeight(height)&&
      (mix.secondHeight===undefined||validCapHeight(mix.secondHeight))&&
      (mix.verticalAlignment===undefined||['baseline','cap-top'].includes(mix.verticalAlignment)));
  }
  function adjustLines(lines){
    const host=field('lines');
    if(host.children.length!==Math.min(8,lines.length)){
      host.replaceChildren();
      lines.slice(0,8).forEach((_,i)=>{
        const row=document.createElement('div');
        const label='Line '+(i+1)+' ';
        row.className='se-line';
        row.innerHTML='<span></span><select aria-label="'+label+'alignment"><option value="middle">Center</option><option value="start">Left</option><option value="end">Right</option></select><select aria-label="'+label+'size"></select><input type="text" spellcheck="false" placeholder="Auto in" aria-label="'+label+'letter height in inches" title="Enter quarter-inch decimals or fractions like 8/3">'+
          '<label class="se-wide"><input data-mix-toggle type="checkbox" aria-label="'+label+'mix lettering runs"> Mix lettering runs</label>'+
          '<div class="se-wide se-grid" data-mix-controls hidden><label>Split after character<select data-mix-split aria-label="'+label+'split after character"></select></label>'+
          '<label>Gap (in)<input data-mix-gap type="number" min="0" max="144" step="any" aria-label="'+label+'gap in inches"></label>'+
          '<label>First run<select data-mix-first aria-label="'+label+'first run series"></select></label><label>Second run<select data-mix-second aria-label="'+label+'second run series"></select></label>'+
          '<label>Second run height (in)<input data-mix-height type="text" spellcheck="false" placeholder="Same as first" aria-label="'+label+'second run height in inches" title="Enter quarter-inch decimals or fractions like 8/3"></label>'+
          '<label>Vertical alignment<select data-mix-align aria-label="'+label+'run alignment"><option value="baseline">Match baselines</option><option value="cap-top">Match cap tops</option></select></label>'+
          '<p class="se-wide">The line height sets the first run. Leave the second height blank to use the same height. Cap tops use the nominal capital-letter height. Gap is measured between letter outlines. CAD exports these runs as outlines.</p></div>';
        const [,align,scale,height]=row.children;
        const toggle=row.querySelector('[data-mix-toggle]'),split=row.querySelector('[data-mix-split]'),gap=row.querySelector('[data-mix-gap]');
        const first=row.querySelector('[data-mix-first]'),second=row.querySelector('[data-mix-second]');
        const secondHeight=row.querySelector('[data-mix-height]'),vertical=row.querySelector('[data-mix-align]');
        for(const value of [100,90,80,70,60,50])scale.add(new Option(value+'%',value));
        for(const select of [first,second]){
          const prompt=new Option('Choose series','');prompt.disabled=true;select.add(prompt);
          for(const [value,name] of Object.entries(seriesNames))select.add(new Option(name,value));
        }
        row.oninput=()=>{
          const style={align:align.value,scale:+scale.value,height:readCapHeight(height)};
          if(toggle.checked){
            const mixed={split:Number(split.value),first:first.value,second:second.value,gap:gap.value===''?null:Number(gap.value)};
            const cap=readCapHeight(secondHeight);
            if(cap!==null)mixed.secondHeight=cap;
            if(vertical.value==='cap-top')mixed.verticalAlignment=vertical.value;
            style.mixed=mixed;
          }
          styles[i]=style;render();
        };
        host.append(row);
      });
    }
    [...host.children].forEach((row,i)=>{
      row.firstChild.textContent=(i+1)+'. '+lines[i];
      row.children[1].value=styles[i]?.align||'middle';
      row.children[2].value=styles[i]?.scale||100;
      showCapHeight(row.children[3],styles[i]?.height);
      row.children[3].disabled=['400','700'].includes(field('font').value);
      const mix=styles[i]?.mixed,split=row.querySelector('[data-mix-split]');
      row.children[2].disabled=Boolean(mix);
      row.querySelector('[data-mix-toggle]').checked=Boolean(mix);
      row.querySelector('[data-mix-controls]').hidden=!mix;
      row.querySelector('[data-mix-first]').value=mix?.first||'';
      row.querySelector('[data-mix-second]').value=mix?.second||'';
      row.querySelector('[data-mix-gap]').value=mix?.gap??'';
      showCapHeight(row.querySelector('[data-mix-height]'),mix?.secondHeight);
      row.querySelector('[data-mix-align]').value=mix?.verticalAlignment||'baseline';
      if(split.dataset.line!==lines[i]){
        split.dataset.line=lines[i];
        const choices=[...lines[i]].slice(0,-1).flatMap((char,at)=>char===' '?[]:[new Option(lineParts(lines[i],at+1).join(' | '),at+1)]);
        split.replaceChildren(new Option('Choose split',''),...choices);
      }
      split.value=mix?.split||'';
    });
  }
  panel.onchange=()=>{
    if(!panel.value){field('width').focus();return;}
    const source=sizes.get(panel.value);
    ref=source?.id||'';
    const [w,h]=source?[source.w,source.h]:panel.value.split(' × ');
    field('width').value=w;field('height').value=h;render();
  };
  const settings=['width','height','layout','color','scale','font','border','caps','margin','spacing','radius'];
  function officialDraft(t,draft){
    const values={},arrows={};
    for(const slot of t.slots){
      const input=officialBox.querySelector('[data-slot="'+slot.id+'"]');
      values[slot.id]=input?input.value:(draft?.values?.[slot.id]??slot.text.slice(slot.prefix.length));
    }
    for(const arrow of t.arrows){
      const select=officialBox.querySelector('[data-arrow="'+arrow.id+'"]');
      arrows[arrow.id]=select?select.value:(draft?.arrows?.[arrow.id]??arrow.default??arrow.official);
    }
    return {official:t.code,values,arrows,width:String(design?.code===t.code?design.w:t.w),height:String(t.h),
      text:t.slots.map(slot=>values[slot.id]).join('\n')};
  }
  function save(){
    if(isOfficial()){
      const draft=officialDraft(officialSet[type.value],drafts.get(type.value));
      drafts.set(type.value,draft);
      return draft;
    }
    const lineCount=text.value.split('\n').length;
    styles=styles.map((style,i)=>style?.mixed&&i>=lineCount?{align:style.align,scale:style.scale,height:style.height}:style);
    const draft={text:text.value,ref,styles:styles.slice()};
    for(const key of settings){
      const node=field(key);
      draft[key]=node.type==='checkbox'?node.checked:node.value;
    }
    drafts.set(type.value,draft);
    return draft;
  }
  function load(){
    const official=isOfficial();
    for(const node of dialog.querySelectorAll('.se-custom'))node.hidden=official;
    officialBox.hidden=!official;
    if(official)return loadOfficial(officialSet[type.value]);
    officialBox.replaceChildren();
    const t=templates[type.value], draft=drafts.get(type.value)||{text:t.lines.join('\n'),width:t.w,height:t.h,layout:t.layout,color:t.color,font:'D',scale:95,radius:0,margin:10.5,spacing:80,border:true,caps:false};
    text.value=draft.text;
    ref=draft.ref||'';styles=draft.styles?.slice()||[];
    for(const key of settings){
      const node=field(key);
      if(node.type==='checkbox')node.checked=draft[key];else node.value=draft[key];
    }
    field('kind').textContent='Custom · not a standard sign';
    field('source').href='/signs/';field('source').textContent='Sign catalog';
    render();
  }
  function loadOfficial(t){
    const draft=drafts.get(t.code);
    officialBox.replaceChildren();
    for(const slot of t.slots){
      const label=document.createElement('label'),input=document.createElement('input');
      label.textContent=slot.label;
      input.dataset.slot=slot.id;input.maxLength=40;input.spellcheck=false;input.autocomplete='off';
      input.value=draft?.values?.[slot.id]??slot.text.slice(slot.prefix.length);
      if(slot.options){
        const list=document.createElement('datalist');
        list.id='se-list-'+t.code+'-'+slot.id;
        for(const value of slot.options)list.append(new Option(value,value));
        input.setAttribute('list',list.id);label.append(list);
      }
      input.oninput=render;
      label.append(input);officialBox.append(label);
    }
    for(const arrow of t.arrows){
      const label=document.createElement('label'),select=document.createElement('select');
      label.textContent=arrow.label;select.dataset.arrow=arrow.id;
      select.add(new Option('Left','left'));select.add(new Option('Right','right'));if(arrow.both)select.add(new Option('Both ways','both'));
      select.value=draft?.arrows?.[arrow.id]??arrow.default??arrow.official;
      select.onchange=render;
      label.append(select);officialBox.append(label);
    }
    field('kind').textContent=t.kindLabel;
    field('source').href=t.page;field('source').textContent=t.sourceLinkLabel;
    render();
  }
  const round=n=>Math.round(n*10000)/10000;
  let design,busy=false;
  // Sampled FHWA sign letterforms. No browser font substitution or pavement alphabets.
  let alphabets,loading=false,failed=false;
  async function fetchLetters(){
    if(loading)return;
    loading=true;failed=false;
    try{
      const response=await fetch('/js/sign-alphabets.json?v=7dce3fd44a23');
      if(!response.ok)throw Error();
      const data=await response.json();
      if(data.unitsPerCap!==1000||!Object.keys(seriesNames).every(key=>{
        const set=data.series[key];
        return set.space>0&&Object.keys(set.letters).length===80&&Object.values(set.letters).every(g=>
          g.length===6&&g.slice(0,5).every(Number.isFinite)&&g[0]>0&&/^M[MZ0-9, -]+Z$/.test(g[5]));
      }))throw Error();
      alphabets=data.series;
    }catch{failed=true;}
    finally{loading=false;render();}
  }
  field('retry').onclick=()=>{failed=false;render();};
  function measureLetterRun(alphabet,value){
    const letters=[];
    let pen=0,minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
    for(const char of value){
      if(char===' '){pen+=alphabet.space;continue;}
      const [advance,x0,y0,x1,y1,path]=alphabet.letters[char];
      letters.push([pen,path]);
      minX=Math.min(minX,pen+x0);maxX=Math.max(maxX,pen+x1);
      minY=Math.min(minY,y0);maxY=Math.max(maxY,y1);
      pen+=advance;
    }
    return {letters,minX,minY,maxX,maxY};
  }
  function addLetterRun(svg,node,{letters,k,x,y},ink,series,value){
    const group=node('g',{fill:ink,'fill-rule':'evenodd','data-series':series,'aria-label':value,
      transform:'translate('+x+' '+y+') scale('+k+')'});
    for(const [pen,path] of letters)group.append(node('path',{d:path,transform:'translate('+pen+' 0)'}));
    svg.append(group);
  }
  function plotLetters(svg,node,alphabet,value,ink,align,w,margin,room,y,scale,series,exactHeight){
    const {letters,minX,minY,maxX,maxY}=measureLetterRun(alphabet,value);
    // Keep the visual allowance for Auto; exact caps use the measured row and glyph bounds.
    const allowedHeight=exactHeight?room:room*.75;
    const maximum=Math.min(allowedHeight/Math.max(1000,maxY-minY),(w-2*margin)/(maxX-minX));
    const k=exactHeight?exactHeight/1000:scale*maximum;
    const width=(maxX-minX)*k;
    const left=align==='start'?margin:align==='end'?w-margin-width:(w-width)/2;
    const contour={letters,k,x:left-minX*k,y:y-(minY+maxY)*k/2};
    addLetterRun(svg,node,contour,ink,series,value);
    return {value,left,y:round(svg.viewBox.baseVal.height-y),height:exactHeight||round(k*1000),width:round(width),fits:k<=maximum+1e-9,
      textRuns:[{value,style:series,x:contour.x,y:contour.y,height:k*1000}]};
  }
  function plotMixedLetters(svg,node,runs,style,ink,w,margin,room,y){
    const firstHeight=capHeight(style.height),k=firstHeight/1000;
    // Use first-run units to retain the original geometry when both heights match.
    const ratio=capHeight(style.mixed.secondHeight??style.height)/firstHeight;
    const scales=[1,ratio];
    const offsets=[0,style.mixed.verticalAlignment==='cap-top'?(ratio-1)*1000:0];
    const measured=runs.map(({value,series})=>measureLetterRun(alphabets[series],value));
    const widths=measured.map((run,i)=>(run.maxX-run.minX)*(k*scales[i]));
    const width=widths[0]+style.mixed.gap+widths[1];
    const minY=Math.min(...measured.map((run,i)=>run.minY*scales[i]+offsets[i]));
    const maxY=Math.max(...measured.map((run,i)=>run.maxY*scales[i]+offsets[i]));
    const left=style.align==='start'?margin:style.align==='end'?w-margin-width:(w-width)/2;
    const baseline=y-(minY+maxY)*k/2;
    const starts=[left,left+widths[0]+style.mixed.gap];
    const contours=measured.map(({letters,minX},i)=>{
      const scale=k*scales[i];
      return {letters,k:scale,x:starts[i]-minX*scale,y:baseline+offsets[i]*k};
    });
    runs.forEach(({series,value},i)=>addLetterRun(svg,node,contours[i],ink,series,value));
    return {height:firstHeight,fits:width<=w-2*margin+1e-9&&Math.max(1000,ratio*1000,maxY-minY)*k<=room+1e-9,
      textRuns:contours.map(({k,x,y},i)=>({value:runs[i].value,style:runs[i].series,x,y,height:k*1000}))};
  }
  const svgNS='http://www.w3.org/2000/svg';
  function svgEl(tag,attrs){
    const node=document.createElementNS(svgNS,tag);
    for(const [key,value] of Object.entries(attrs))node.setAttribute(key,value);
    return node;
  }
  // Lay out one legend with the series, cap height, letter spacing and word
  // spacing measured from the official face. Positions are face units.
  function setLegend(slot,value,alphabet){
    const kf=slot.cap*72/1000, space=(slot.space??alphabet.space*slot.track);
    const glyphs=[];let pen=0,spaces=0,minX=Infinity,maxX=-Infinity;
    if(slot.spacingMode==='ladot45'){
      const word=alphabet.letters[slot.wordSpaceGlyph||'O'];
      const wordWidth=word[3]-word[1];
      let prior=null,origin=0,pendingWord=false;
      for(const char of value){
        if(char===' '){pendingWord=true;continue;}
        const glyph=alphabet.letters[char], [advance,x0,,x1,,path]=glyph;
        if(prior){
          if(pendingWord)origin=prior.origin+prior.x1+wordWidth-x0;
          else{
            const standardGap=prior.advance-prior.x1+x0;
            origin=prior.origin+prior.x1-x0+.45*standardGap;
          }
        }
        glyphs.push([origin,path]);
        minX=Math.min(minX,(origin+x0)*kf);maxX=Math.max(maxX,(origin+x1)*kf);
        prior={origin,advance,x1};pendingWord=false;
      }
      return {glyphs,kf,minX,width:maxX-minX};
    }
    for(const char of value){
      if(char===' '){spaces++;continue;}
      const [advance,x0,,x1,,path]=alphabet.letters[char];
      const origin=(slot.track*pen+space*spaces)*kf;
      glyphs.push([origin/kf,path]);
      minX=Math.min(minX,origin+x0*kf);maxX=Math.max(maxX,origin+x1*kf);
      pen+=advance;
    }
    return {glyphs,kf,minX,width:maxX-minX};
  }
  function ladotTypeBOutline(W){
    const u=72,c=W/2,r=.5*u,main=6*u,bottom=10*u,k=.5522847498;
    const q=n=>round(n), loop=[r,0];
    const line=(x,y)=>loop.push(q(x),q(y));
    const cubic=(p0,p1,p2,p3)=>{
      for(let i=1;i<=12;i++){
        const t=i/12,s=1-t;
        line(s*s*s*p0[0]+3*s*s*t*p1[0]+3*s*t*t*p2[0]+t*t*t*p3[0],
          s*s*s*p0[1]+3*s*s*t*p1[1]+3*s*t*t*p2[1]+t*t*t*p3[1]);
      }
    };
    const rightStart=[c+12*u,main],rightBreak=[c+8*u,8*u],rightFlat=[c+4*u,bottom];
    const leftFlat=[c-4*u,bottom],leftBreak=[c-8*u,8*u],leftStart=[c-12*u,main];
    line(W-r,0);cubic([W-r,0],[W-r+k*r,0],[W,r-k*r],[W,r]);
    line(W,main-r);cubic([W,main-r],[W,main-r+k*r],[W-r+k*r,main],[W-r,main]);
    line(...rightStart);
    cubic(rightStart,[c+10*u,main],[c+8.6*u,7.2*u],rightBreak);
    cubic(rightBreak,[c+7.4*u,8.8*u],[c+5.673320053*u,bottom],rightFlat);
    line(...leftFlat);
    cubic(leftFlat,[c-5.673320053*u,bottom],[c-7.4*u,8.8*u],leftBreak);
    cubic(leftBreak,[c-8.6*u,7.2*u],[c-10*u,main],leftStart);
    line(r,main);cubic([r,main],[r-k*r,main],[0,main-r+k*r],[0,main-r]);
    line(0,r);cubic([0,r],[0,r-k*r],[r-k*r,0],[r,0]);
    const f=n=>String(q(n));
    const d='M'+f(r)+' 0H'+f(W-r)+'C'+[W-r+k*r,0,W,r-k*r,W,r].map(f).join(' ')+
      'V'+f(main-r)+'C'+[W,main-r+k*r,W-r+k*r,main,W-r,main].map(f).join(' ')+'H'+f(rightStart[0])+
      'C'+[c+10*u,main,c+8.6*u,7.2*u,...rightBreak].map(f).join(' ')+
      'C'+[c+7.4*u,8.8*u,c+5.673320053*u,bottom,...rightFlat].map(f).join(' ')+'H'+f(leftFlat[0])+
      'C'+[c-5.673320053*u,bottom,c-7.4*u,8.8*u,...leftBreak].map(f).join(' ')+
      'C'+[c-8.6*u,7.2*u,c-10*u,main,...leftStart].map(f).join(' ')+'H'+f(r)+
      'C'+[r-k*r,main,0,main-r+k*r,0,main-r].map(f).join(' ')+'V'+f(r)+
      'C'+[0,r-k*r,r-k*r,0,r,0].map(f).join(' ')+'Z';
    return {d,loop};
  }
  // Generated by pipeline/editor_fonts.py from pinned plate paths.
  const fixedWords={"R7-4a":[{"value":"NO","style":"X781377B2AF","x":3.9736111111111114,"y":5.0,"height":3.0,"first":4,"kerningIn":0.0},{"value":"ANY","style":"X13EFF58A7B","x":3.879166666666667,"y":11.0,"height":2.0,"first":6,"kerningIn":0.0},{"value":"TIME","style":"XFC02F707F6","x":3.5972222222222223,"y":14.0,"height":2.0,"first":9,"kerningIn":0.0},{"value":"STOPPING","style":"X9905F67BDD","x":1.0972222222222223,"y":8.0,"height":2.0,"first":13,"kerningIn":0.0015}],"R7-1":[{"value":"NO","style":"X5C07F6EB3E","x":3.9736111111111114,"y":4.875,"height":3.0,"first":4,"kerningIn":0.0},{"value":"PARKING","style":"XA44A4C0461","x":1.1944444444444444,"y":8.75,"height":3.0,"first":6,"kerningIn":0.000375},{"value":"ANY","style":"XBDA70F627A","x":3.879166666666667,"y":11.375,"height":2.0,"first":13,"kerningIn":0.00025},{"value":"TIME","style":"XFC02F707F6","x":3.5972222222222223,"y":14.0,"height":2.0,"first":16,"kerningIn":0.0}],"R7-2":[{"value":"P","style":"X13BC023032","x":4.25,"y":9.125,"height":5.5,"first":4,"kerningIn":0.0}],"R7-2a":[{"value":"NO","style":"X5C07F6EB3E","x":3.9736111111111114,"y":4.875,"height":3.0,"first":4,"kerningIn":0.0},{"value":"PARKING","style":"XA44A4C0461","x":1.1944444444444444,"y":8.75,"height":3.0,"first":6,"kerningIn":0.000375}],"R7-4":[{"value":"NO","style":"X781377B2AF","x":3.9736111111111114,"y":5.0,"height":3.0,"first":4,"kerningIn":0.0},{"value":"ANY","style":"X13EFF58A7B","x":3.879166666666667,"y":11.0,"height":2.0,"first":6,"kerningIn":0.0},{"value":"TIME","style":"XFC02F707F6","x":3.5972222222222223,"y":14.0,"height":2.0,"first":9,"kerningIn":0.0},{"value":"STANDING","style":"XE8D01A2451","x":1.1166666666666667,"y":8.0,"height":2.0,"first":13,"kerningIn":0.028}],"R7-6":[{"value":"NO","style":"X5C07F6EB3E","x":3.9736111111111114,"y":4.875,"height":3.0,"first":4,"kerningIn":0.0},{"value":"PARKING","style":"XA44A4C0461","x":1.1944444444444444,"y":8.75,"height":3.0,"first":6,"kerningIn":0.000375},{"value":"LOADING","style":"X453CD3A757","x":1.4388888888888889,"y":11.75,"height":2.0,"first":13,"kerningIn":0.00025},{"value":"ZONE","style":"XFC2647119E","x":3.2083333333333335,"y":14.25,"height":2.0,"first":20,"kerningIn":0.00025}],"R7-3":[{"value":"NO","style":"X5C07F6EB3E","x":3.9736111111111114,"y":4.875,"height":3.0,"first":4,"kerningIn":0.0},{"value":"PARKING","style":"XA44A4C0461","x":1.1944444444444444,"y":8.75,"height":3.0,"first":6,"kerningIn":0.000375},{"value":"EXCEPT","style":"XECAC219540","x":4.029166666666667,"y":10.5,"height":1.0,"first":13,"kerningIn":0.0805},{"value":"SUNDAYS","style":"X0A8AA3346A","x":1.9597222222222221,"y":12.25,"height":1.0,"first":19,"kerningIn":0.000125},{"value":"AND","style":"XD54BB853A7","x":7.9208333333333325,"y":12.25,"height":1.0,"first":26,"kerningIn":0.000125},{"value":"HOLIDAYS","style":"XEE9B50293F","x":3.384722222222222,"y":14.0,"height":1.0,"first":29,"kerningIn":0.000125}],"R7-107":[{"value":"PARKING","style":"XBE824D2DA8","x":4.063888888888889,"y":4.0,"height":2.0,"first":3,"kerningIn":0.00025},{"value":"BUS","style":"XF06C44733B","x":2.9694444444444446,"y":9.875,"height":3.0,"first":10,"kerningIn":0.000375},{"value":"STOP","style":"X545B5EFCE9","x":2.052777777777778,"y":13.875,"height":3.0,"first":13,"kerningIn":0.000375},{"value":"NO","style":"X0C39E956CA","x":0.75,"y":4.25,"height":2.75,"first":17,"kerningIn":0.0}],"R7-9":[{"value":"BIKE","style":"X883D88E187","x":2.504166666666667,"y":10.5,"height":3.0,"first":5,"kerningIn":0.0},{"value":"LANE","style":"XF968AC5959","x":2.038888888888889,"y":15.0,"height":3.0,"first":9,"kerningIn":0.000375},{"value":"PARKING","style":"X17F7740E91","x":4.063888888888889,"y":4.25,"height":2.0,"first":13,"kerningIn":0.00025},{"value":"NO","style":"XFC10B8AFB4","x":0.75,"y":4.5,"height":2.75,"first":20,"kerningIn":0.0}],"R7-9a":[{"value":"P","style":"XE34771F726","x":4.375,"y":8.125,"height":5.0,"first":4,"kerningIn":0.0},{"value":"BIKE","style":"X48F59A1B18","x":3.086111111111111,"y":13.0,"height":2.5,"first":6,"kerningIn":0.0},{"value":"LANE","style":"XC4C9ACE9EC","x":2.698611111111111,"y":16.5,"height":2.5,"first":10,"kerningIn":0.000313}],"R8-3":[{"value":"P","style":"X9B083D6807","x":4.125,"y":9.0,"height":6.0,"first":3,"kerningIn":0.0}],"R7-201aP":[{"value":"TOW-AWAY","style":"XDC53594A2D","x":1.1333333333333333,"y":2.625,"height":1.25,"first":4,"kerningIn":0.0125},{"value":"ZONE","style":"X0D8E267FD7","x":3.5805555555555557,"y":4.625,"height":1.25,"first":12,"kerningIn":0.0}],"R7-202P":[{"value":"THIS","style":"X9B26320DA0","x":1.4861111111111112,"y":2.625,"height":1.25,"first":4,"kerningIn":0.0},{"value":"SIDE","style":"X789C4673BD","x":6.4625,"y":2.625,"height":1.25,"first":8,"kerningIn":0.0},{"value":"OF","style":"XC598F252AA","x":2.3180555555555555,"y":4.625,"height":1.25,"first":12,"kerningIn":0.0},{"value":"SIGN","style":"XC47342501C","x":5.594444444444445,"y":4.625,"height":1.25,"first":14,"kerningIn":0.0}],"R7-108":[{"value":"HR","style":"XB377EC6854","x":6.222222222222222,"y":3.25,"height":2.0,"first":3,"kerningIn":0.0},{"value":"PARKING","style":"X44E5221C6A","x":4.265277777777778,"y":6.0,"height":2.0,"first":5,"kerningIn":0.00025}],"R7-5":[{"value":"PARKING","style":"XDC19C75B39","x":1.3972222222222221,"y":12.0,"height":2.0,"first":4,"kerningIn":0.00025}],"R7-8":[{"value":"RESERVED","style":"X7703EFF89A","x":1.2555555555555555,"y":4.25,"height":1.75,"first":7,"kerningIn":0.140219},{"value":"PARKING","style":"X48341B9E68","x":1.973611111111111,"y":7.0,"height":1.75,"first":15,"kerningIn":0.000219}],"R26K(CA)":[{"value":"P","style":"X13BC15B316","x":4.186111111111111,"y":13.744444444444445,"height":6.015277777777778,"first":15,"kerningIn":0.0}],"R26L(CA)":[{"value":"NO","style":"X877942D710","x":1.0402777777777779,"y":7.456944444444444,"height":3.422222222222222,"first":12,"kerningIn":0.0},{"value":"STOPPING","style":"X5352B53A4A","x":1.2791666666666666,"y":11.508333333333333,"height":2.497222222222223,"first":14,"kerningIn":0.000312},{"value":"ANY","style":"X4DAB374B62","x":1.2597222222222222,"y":15.231944444444444,"height":2.497222222222223,"first":22,"kerningIn":0.0},{"value":"TIME","style":"X8F9076E152","x":6.419444444444444,"y":15.231944444444444,"height":2.497222222222223,"first":25,"kerningIn":0.0}],"R30C(CA)":[{"value":"P","style":"X502C50662E","x":4.186111111111111,"y":8.533333333333333,"height":6.013888888888889,"first":3,"kerningIn":0.0},{"value":"2","style":"XAD823439BA","x":1.2569444444444444,"y":13.506944444444445,"height":2.559722222222222,"first":6,"kerningIn":0.0},{"value":"AM","style":"X199290E7AC","x":2.8555555555555556,"y":13.518055555555556,"height":1.7569444444444444,"first":7,"kerningIn":0.0},{"value":"TO","style":"X7622AA2F5E","x":5.652777777777778,"y":12.526388888888889,"height":0.7874999999999991,"first":9,"kerningIn":0.0},{"value":"6","style":"X6ADA1115D5","x":6.8805555555555555,"y":13.556944444444445,"height":2.573611111111112,"first":11,"kerningIn":0.0},{"value":"AM","style":"XF116ABB42C","x":8.386111111111111,"y":13.518055555555556,"height":1.7569444444444444,"first":12,"kerningIn":0.0},{"value":"EXCEPT","style":"X43E49232CE","x":1.2208333333333334,"y":15.504166666666666,"height":1.0166666666666673,"first":14,"kerningIn":0.081969},{"value":"BY","style":"X583E88CE62","x":5.359722222222222,"y":15.504166666666666,"height":1.0166666666666673,"first":20,"kerningIn":0.0},{"value":"PERMIT","style":"X7E68F39A9A","x":7.297222222222222,"y":15.504166666666666,"height":1.0166666666666673,"first":22,"kerningIn":0.0}],"R30D(CA)":[{"value":"P","style":"XC562784135","x":5.933333333333334,"y":13.76388888888889,"height":9.990277777777777,"first":3,"kerningIn":0.0},{"value":"6","style":"X5C1251A88F","x":10.209722222222222,"y":20.822222222222223,"height":4.083333333333333,"first":6,"kerningIn":0.0},{"value":"2","style":"XB21B2F9F4D","x":1.5208333333333333,"y":20.744444444444444,"height":4.0652777777777755,"first":7,"kerningIn":0.0},{"value":"AM","style":"XE1165F8CE3","x":3.9736111111111114,"y":20.741666666666667,"height":2.959722222222224,"first":8,"kerningIn":0.0},{"value":"TO","style":"X07EA404DA1","x":8.559722222222222,"y":19.008333333333333,"height":1.2041666666666642,"first":10,"kerningIn":0.0},{"value":"AM","style":"X3FE5ADFFC4","x":12.43611111111111,"y":20.741666666666667,"height":2.959722222222224,"first":12,"kerningIn":0.0},{"value":"EXCEPT","style":"XC065A4D5CB","x":1.5208333333333333,"y":28.275,"height":1.9861111111111112,"first":14,"kerningIn":0.158392},{"value":"BY","style":"X5B8D8DE874","x":7.945833333333334,"y":28.275,"height":1.9861111111111112,"first":20,"kerningIn":0.0},{"value":"PERMIT","style":"X9921EB0A25","x":10.970833333333333,"y":28.275,"height":1.9861111111111112,"first":22,"kerningIn":0.000248},{"value":"CITYWIDE","style":"XEBCFBCAF57","x":2.148611111111111,"y":24.99722222222222,"height":3.0069444444444446,"first":28,"kerningIn":0.32926}],"R30E(CA)":[{"value":"P","style":"XFF50C0E0DE","x":4.186111111111111,"y":9.783333333333333,"height":6.013888888888889,"first":2,"kerningIn":0.0}],"R30F(CA)":[{"value":"NO","style":"X78715767ED","x":1.1541666666666666,"y":4.636111111111111,"height":3.463888888888889,"first":4,"kerningIn":0.0},{"value":"STOPPING","style":"X7698F93BB3","x":1.2458333333333333,"y":9.020833333333334,"height":2.501388888888889,"first":6,"kerningIn":0.001251},{"value":"PM","style":"XBB929E7519","x":7.326388888888889,"y":14.504166666666666,"height":1.4993055555555546,"first":14,"kerningIn":0.0},{"value":"2","style":"X31DD0E797D","x":2.463888888888889,"y":14.518055555555556,"height":2.0402777777777774,"first":16,"kerningIn":0.0},{"value":"TO","style":"X25EA3D91E8","x":4.029166666666667,"y":13.747222222222222,"height":0.7402777777777771,"first":17,"kerningIn":0.0},{"value":"3","style":"X657689C08B","x":5.508333333333334,"y":14.54861111111111,"height":2.048611111111111,"first":19,"kerningIn":0.0},{"value":"AM","style":"X4EC2498F11","x":7.205555555555555,"y":11.759722222222223,"height":1.5027777777777784,"first":20,"kerningIn":0.0},{"value":"7","style":"X0634DF53AC","x":2.4694444444444446,"y":11.747222222222222,"height":1.988888888888888,"first":22,"kerningIn":0.0},{"value":"TO","style":"XC0E116A29B","x":4.029166666666667,"y":11.002777777777778,"height":0.7402777777777787,"first":23,"kerningIn":0.0},{"value":"8","style":"X6963365964","x":5.511111111111111,"y":11.786111111111111,"height":2.0541666666666663,"first":25,"kerningIn":0.0},{"value":"SCHOOL","style":"X9E8ED6EC26","x":1.213888888888889,"y":16.756944444444443,"height":1.5027777777777784,"first":26,"kerningIn":0.001315},{"value":"DAYS","style":"X3CA114C1F7","x":7.501388888888889,"y":16.756944444444443,"height":1.5027777777777784,"first":32,"kerningIn":0.0}],"R2-1":[{"value":"SPEED","style":"X363897200F","x":3.245833333333333,"y":9.499305555555557,"height":5.0,"first":4,"kerningIn":0.000625},{"value":"LIMIT","style":"X7FDCCC2C70","x":5.848611111111111,"y":17.0,"height":5.0,"first":9,"kerningIn":0.45125}]};
  // Use the exact catalog DWG for fixed California panels, including fills and drawing order.
  const issuedDWG={"R26K(CA)":["CA-R26K-12x18.dwg","378c506dbc20ccc40161da9e547183c0a25c73524416edc89da761ebfca089e6"],"R26L(CA)":["CA-R26L-12x18.dwg","8cb5f79590b673540b346d24d25bacdde424dcbd2a739911f5f84f11c4f9f4ce"],"R30C(CA)":["CA-R30C-12x18.dwg","e7823f7500715b2e2b269d9391c2eaae0d79b7638cd5f88cd38a4ac36b08c642"],"R30D(CA)":["CA-R30D-18x30.dwg","d3bf71c0df8c1bc585565110a29f8f759d4ae16297fed9acd7c689cc9db22125"],"R30E(CA)":["CA-R30E-12x18.dwg","bd871351f898489e6efe80db6fe1b284ce2e4b5f754ddd66c58da42224bc6f05"],"R30F(CA)":["CA-R30F-12x18.dwg","dab306e2b2ae36a57abdab5a15f3bb5d1a0f7232e47b2cbd20a04771c811d1cf"]};
  function renderOfficial(t){
    const draft=save();
    const status_=msg=>{stage.textContent=msg;status.textContent=msg;field('size').textContent='';
      design=null;for(const b of buttons)b.disabled=true;field('print').disabled=field('save').disabled=true;summary();};
    stage.replaceChildren();stage.classList.remove('se-measured');
    if(!alphabets){if(!failed)fetchLetters();field('retry').hidden=!failed;return status_(failed?'Lettering did not load. Reopen to retry.':'Loading…');}
    const units=72,W=t.viewBox[2],H=t.viewBox[3];
    const laid={};
    for(const slot of t.slots){
      const alphabet=alphabets[slot.series];
      let value=(draft.values[slot.id]||'').trim().replace(/\s+/g,' ').replaceAll('–','-');
      if(slot.case==='upper')value=value.toUpperCase();
      if(!value)return status_('Enter '+slot.label.toLowerCase()+'.');
      // A fixed word such as TO belongs to the sign, not the entry.
      if(slot.prefix&&!value.startsWith(slot.prefix))value=slot.prefix+value;
      const missing=[...new Set([...value].filter(c=>c!==' '&&!Object.hasOwn(alphabet.letters,c)))];
      if(t.outlineMode==='ladotTypeB'&&missing.some(c=>/[^\x00-\x7f]/.test(c)))
        return status_('Accents and tildes need verified LADOT outlines; export is blocked.');
      if(missing.length)return status_('Not on road signs: '+missing.join(' '));
      laid[slot.id]={slot,value,...setLegend(slot,value,alphabet)};
    }
    let delta=0;
    if(t.widthTable){
      const count=[...laid[t.widthSlot].value].length;
      const rule=t.widthTable.find(row=>count<=row.maxCharacters);
      if(!rule)return status_('Use an LADOT abbreviation; Type B supports up to 26 characters.');
      delta=rule.width*units-W;
    }
    // Place each legend. Guide panels lengthen at the panel center line.
    const cut=W/2;
    const side=id=>{const a=t.arrows.find(a=>a.carries.includes(id));return a?draft.arrows[a.id]:null;};
    function place(delta){
      let over=0;
      for(const slot of t.slots){
        const item=laid[slot.id],layout=slot.layouts?.[side(slot.id)];
        let [lo,hi]=layout?layout.limits:slot.limits;
        if(slot.centeredLimits){lo+=delta/2;hi+=delta/2;}
        else if(t.stretch&&hi>cut)hi+=delta;
        let left;
        if(slot.after){const prior=laid[slot.after];left=prior.left+prior.width+slot.gap;}
        else if(slot.align==='middle')left=slot.anchor+(slot.dynamicCenter?delta/2:0)-item.width/2;
        else left=layout?layout.start:slot.anchor;
        item.left=left;item.hi=hi;item.lo=lo;
        over=Math.max(over,left+item.width-hi,lo-left);
      }
      return over;
    }
    const over=place(delta);
    if(over>.5){
      if(t.widthTable)return status_('Legend does not fit its S-438.0 character-table width. Use an LADOT abbreviation.');
      if(!t.stretch){
        const worst=t.slots.map(s=>laid[s.id]).find(i=>i.left+i.width-i.hi>.5||i.lo-i.left>.5);
        return status_('Too long: “'+worst.value+'”');
      }
      // Whole inches, so the face keeps its SHS margins on a standard dimension.
      delta=Math.ceil((W+over)/units)*units-W;
      place(delta);
      if(W+delta>144*units)return status_('Too long for one sign.');
    }
    const w=(W+delta)/units,h=H/units;
    const svg=svgEl('svg',{viewBox:'0 0 '+(W+delta)+' '+H,width:w+'in',height:h+'in',role:'img',
      'aria-label':t.code+' '+t.title+'. '+t.slots.map(s=>laid[s.id].value).join(' ')});
    svg.append(svgEl('title',{}));svg.lastChild.textContent=t.code+' · '+t.layoutLabel;
    let outline=null;
    if(t.outlineMode==='ladotTypeB'){
      outline=ladotTypeBOutline(W+delta);
      svg.append(svgEl('path',{d:outline.d,fill:'#005a9c','data-outline':'ladot-s438-type-b'}));
    }else if(delta){
      // Lengthen the official face: every vertex right of the center line moves
      // by delta, so panel, border and divider grow while their ends keep shape.
      const g=svgEl('g',{});
      for(const shape of t.shapes){
        let i=0;
        const d=shape.d.replace(/-?[\d.]+/g,n=>(i++%2===0&&+n>cut)?String(round(+n+delta)):n);
        g.append(svgEl('path',{d,fill:shape.fill}));
      }
      svg.append(g);
    }else{const g=svgEl('g',{});g.innerHTML=t.fixed;svg.append(g);}
    // Arrows: official or mirrored about the official axis, then shifted with the long side.
    const arrowPlacements=[];
    for(const arrow of t.arrows){
      const both=draft.arrows[arrow.id]==='both'&&arrow.both,art_=both||arrow;
      const flip=!both&&draft.arrows[arrow.id]!==arrow.official;
      const span=flip?[2*arrow.axis-arrow.span[1],2*arrow.axis-arrow.span[0]]:art_.span;
      const shift=t.stretch&&(span[0]+span[1])/2>cut?delta:0;
      const transform=(shift?'translate('+shift+' 0) ':'')+(flip?'translate('+2*arrow.axis+' 0) scale(-1 1)':'');
      const g=svgEl('g',transform?{transform}:{});g.innerHTML=art_.svg;svg.append(g);
      arrowPlacements.push({arrow,flip,shift,loops:art_.loops});
    }
    const rows=[];
    for(const slot of t.slots){
      const item=laid[slot.id],x=item.left-item.minX;
      const g=svgEl('g',{fill:slot.fill,'fill-rule':'evenodd','data-series':slot.series,'data-slot':slot.id,'aria-label':item.value,
        transform:'translate('+round(x)+' '+slot.baseline+') scale('+round(item.kf)+')'});
      for(const [pen,path] of item.glyphs)g.append(svgEl('path',{d:path,transform:'translate('+round(pen)+' 0)'}));
      svg.append(g);
      rows.push({value:item.value,left:item.left/units,width:item.width/units,height:slot.cap,y:h-slot.baseline/units,
        textRuns:[{value:item.value,style:cadStyle(slot),
          x:(x+(slot.spacingMode==='ladot45'?0.55*alphabets.B.letters[item.value[0]][1]*item.kf:0))/units,
          y:slot.baseline/units,height:slot.cap}]});
    }
    stage.append(svg);
    if(field('dims').checked){
      stage.classList.add('se-measured');
      for(const [axis,length] of [['x',w],['y',h]]){
        const tag=document.createElement('span');tag.className='se-dim se-'+axis;tag.textContent=length+' in';stage.append(tag);
      }
      measureGuides();
    }
    field('size').textContent=w+' × '+h+' in';
    const art=[];
    const move=(loop,dx)=>loop.map((v,i)=>i%2?v:(v>cut?v+dx:v));
    if(outline)art.push(outline.loop);
    else{
      // Fixed legends are also real text. Exclude their source contours from CAD.
      const skipped=new Set();
      for(const run of fixedWords[t.code]||[]){
        rows.push({textRuns:[run]});
        for(let i=0;i<run.value.length;i++)skipped.add(run.first+i);
      }
      // The source diagonal is a stroked segment with butt ends. Export a closed band.
      const fixed=issuedDWG[t.code]?new DOMParser().parseFromString('<svg>'+t.fixed+'</svg>','image/svg+xml').documentElement.children:null;
      t.art.forEach((piece,i)=>{
        if(fixed&&!piece.loops.length){
          const item=fixed[i],stroke=Number(item.getAttribute('stroke-width'));
          const points=item.getAttribute('d').match(/-?[\d.]+/g).map(Number);
          if(points.length!==4||!stroke)throw Error('Unrecognized sign stroke.');
          const [x,y,u,v]=points,f=stroke/(2*Math.hypot(u-x,v-y)),a=(v-y)*f,b=(x-u)*f;
          art.push([x+a,y+b,u+a,v+b,u-a,v-b,x-a,y-b]);
        }
        if(!skipped.has(i))for(const loop of piece.loops)art.push(move(loop,t.stretch?delta:0));
      });
    }
    for(const {arrow,flip,shift,loops} of arrowPlacements)for(const loop of loops)
      art.push(loop.map((v,i)=>i%2?v:(flip?2*arrow.axis-v:v)+shift));
    design={code:t.code,w,h,rows,radius:0,inset:0,official:true,layoutLabel:t.layoutLabel,drawingPrefix:t.drawingPrefix,
      art:art.map(loop=>loop.map(v=>v/units)),
      svg:new XMLSerializer().serializeToString(svg),name:'SDS-'+t.code+'-'+t.slots.map(s=>laid[s.id].value).join('-').replace(/[^A-Za-z0-9]+/g,'-').slice(0,48)};
    draft.width=String(w);draft.height=String(h);
    if(!busy)status.textContent='';
    for(const b of buttons)b.disabled=busy;field('print').disabled=field('save').disabled=false;
    summary();
  }
  function render(){
    if(isOfficial())return renderOfficial(officialSet[type.value]);
    const s=save(), w=Number(s.width), h=Number(s.height);
    const lines=s.text.split('\n').map(cleanLine);
    adjustLines(lines);
    const source=sizes.get(ref),matches=source?.w===w&&source?.h===h;
    field('panel-source').hidden=!matches;
    if(matches){
      const link=document.createElement('a');
      link.href=source.url;
      link.target='_blank';link.rel='noopener';
      link.textContent=source.source;
      field('panel-source').replaceChildren(link,' · Panel dimensions only.');
    }else ref=s.ref='';
    panel.value=ref||w+' × '+h;
    if(panel.selectedIndex<0)panel.selectedIndex=0;
    field('add').disabled=lines.length>=8||s.text.length>=400;
    const outlineMode=Object.hasOwn(seriesNames,s.font);
    if(!outlineMode)throw Error('Invalid FHWA series.');
    field('letter-note').hidden=!outlineMode;
    field('retry').hidden=!failed;
    if(outlineMode&&!alphabets&&!failed)fetchLetters();
    const alphabet=outlineMode&&alphabets?.[s.font];
    const formatLine=line=>{
      const row=s.caps?line.toUpperCase():line;
      return outlineMode?row.replaceAll('–','-'):row;
    };
    const formatted=lines.map(formatLine);
    const badMix=lines.findIndex((line,i)=>styles[i]?.mixed&&!validMixedLine(line,styles[i].mixed,styles[i].height));
    const mixedRuns=lines.map((line,i)=>{
      const mix=styles[i]?.mixed;
      return mix&&badMix===-1?lineParts(line,mix.split).map((part,j)=>({value:formatLine(part),series:j?mix.second:mix.first})):null;
    });
    const missing=alphabet?[...new Set(formatted.flatMap((value,i)=>(mixedRuns[i]||[{value,series:s.font}]).flatMap(run=>
      [...run.value].filter(c=>c!==' '&&!Object.hasOwn(alphabets[run.series].letters,c)))))]:[];
    const invalidExactHeight=outlineMode&&lines.some((_,i)=>styles[i]?.height!=null&&!validCapHeight(styles[i].height));
    const heightHint='Enter a height from 0.5 to 24 in as a quarter-inch decimal or a fraction such as 8/3.';
    const problem=outlineMode&&!alphabet?(failed?'Lettering unavailable. Retry lettering.':'Loading FHWA lettering…'):
      badMix!==-1?'Line '+(badMix+1)+' needs a split, both series and a 0–144 in gap. '+heightHint:
      missing.length?'Unsupported characters: '+missing.join(' ')+' · Edit the text.':
      invalidExactHeight?heightHint:
      !s.radius||!field('radius').validity.valid||+s.radius>Math.min(w,h)/2?'Use a radius up to half the short edge, maximum 12 inches.':!s.margin||!s.spacing||!field('margin').validity.valid||!field('spacing').validity.valid?'Use 6–30% margins and 50–100% spacing in 5% steps.':!lines.some(Boolean)?'Enter sign text.':lines.length>8?'Use up to eight lines.':
      lines.some(line=>line.length>80)?'Use up to 80 characters per line.':
      !w||!h||!field('width').validity.valid||!field('height').validity.valid?'Use 6–144 inches in quarter-inch steps.':'';
    field('print').disabled=field('save').disabled=Boolean(problem);
    for(const b of buttons)b.disabled=busy||Boolean(problem);
    if(!busy)status.textContent=problem||'';
    stage.replaceChildren();stage.classList.remove('se-measured');
    field('size').textContent='';
    design=null;
    if(problem){stage.textContent=problem;summary();return;}
    const [ink,background]=colors[s.color], unit=Math.min(w,h), margin=unit*s.margin/100;
    const weights=lines.map((_,i)=>s.layout==='first'&&i===0?1.6:s.layout==='last'&&i===lines.length-1?2.4:1);
    const rowHeight=(h-2*margin)/weights.reduce((a,b)=>a+b,0);
    const ns='http://www.w3.org/2000/svg';
    function svgNode(tag,attrs,content){
      const node=document.createElementNS(ns,tag);
      for(const [key,value] of Object.entries(attrs))node.setAttribute(key,value);
      if(content)node.textContent=content;
      return node;
    }
    const svg=svgNode('svg',{viewBox:'0 0 '+w+' '+h,width:w+'in',height:h+'in',role:'img','aria-label':'Custom panel, not an SHS layout. '+lines.join(' ')});
    svg.append(svgNode('title',{},'Custom panel · Not an SHS layout · Check before use'),svgNode('rect',{width:w,height:h,rx:+s.radius,fill:background}));
    const inset=unit*.045,borderWidth=unit*.022;
    if(s.border)svg.append(svgNode('rect',{x:inset,y:inset,rx:Math.max(0,s.radius-inset),width:w-2*inset,height:h-2*inset,stroke:ink,'stroke-width':borderWidth,fill:'none'}));
    let cursor=margin+(h-2*margin)*(1-s.spacing/100)/2;
    const rows=[];
    lines.forEach((line,i)=>{
      const value=formatted[i];
      const room=weights[i]*rowHeight*s.spacing/100,y=cursor+room/2;
      cursor+=room;
      if(!value)return;
      if(mixedRuns[i]){
        rows.push({...plotMixedLetters(svg,svgNode,mixedRuns[i],styles[i],ink,w,margin,room,y),line:i+1,mixed:true});
        return;
      }
      const align=styles[i]?.align||'middle';
      if(alphabet){
        const row=plotLetters(svg,svgNode,alphabet,value,ink,align,w,margin,room,y,(styles[i]?.scale||100)*s.scale/10000,s.font,capHeight(styles[i]?.height));
        row.line=i+1;rows.push(row);
        return;
      }
      throw Error('Missing sign letter metrics.');
    });
    const overflow=rows.find(row=>row.fits===false);
    if(overflow){
      stage.textContent='Line '+overflow.line+' at '+overflow.height+' in does not fit this panel. '+
        (overflow.mixed?'Reduce either run height or the gap.':'Reduce its exact letter height or use Auto.');
      status.textContent=stage.textContent;
      field('print').disabled=field('save').disabled=true;
      buttons.forEach(button=>button.disabled=true);
      summary();
      return;
    }
    stage.append(svg);
    if(field('dims').checked){
      stage.classList.add('se-measured');
      for(const [axis,length] of [['x',w],['y',h]]){
        const tag=document.createElement('span');
        tag.className='se-dim se-'+axis;tag.textContent=length+' in';stage.append(tag);
      }
      measureGuides();
    }
    field('size').textContent=w+' × '+h+' in';
    design={w,h,rows,radius:+s.radius,inset:s.border?inset:0,borderWidth,svg:new XMLSerializer().serializeToString(svg),name:'SDS-custom-panel'};
    summary();
  }

  // Match the typeface to the independently measured spacing for this slot.
  function cadStyle(slot){
    if(slot.spacingMode==='ladot45')return 'B45';
    const track=Math.round(slot.track*10000);
    return track===10000&&!slot.space?slot.series:slot.series+'T'+track+(slot.space?'S'+slot.space:'');
  }
  async function drawing(source){
    const sheet=Array.isArray(source);
    const faces=sheet?source:[source];
    const columns=Math.ceil(Math.sqrt(faces.length));
    const cellWidth=Math.max(...faces.map(face=>face.w))+(sheet?8:0);
    const cellHeight=Math.max(...faces.map(face=>face.h))+(sheet?12:0);
    const w=columns*cellWidth,h=Math.ceil(faces.length/columns)*cellHeight;
    const response=await fetch('/cad-legend/template.dxf.in');
    if(!response.ok)throw Error('Drawing template unavailable.');
    let template=(await response.text()).replace(/\r\n/g,'\n');
    if(!template.includes('@ENTITIES@')||!template.includes('$INSUNITS\n70\n1\n'))throw Error('Unexpected drawing template.');
    let next=0x100;
    const handle=()=>(next++).toString(16).toUpperCase();
    const entity=(type,sub,...fields)=>[0,type,5,handle(),330,'17',100,'AcDbEntity',8,'0',370,0,100,sub,...fields].join('\n')+'\n';
    const encode=value=>{
      const escaped=value.replace(/[^\x20-\x7e]|[\\%]/g,c=>'\\U+'+c.charCodeAt(0).toString(16).toUpperCase().padStart(4,'0'));
      if(escaped.length>250)throw Error('Shorten the text for CAD export.');
      return escaped;
    };
    let vertices=0;
    const styles=new Set();
    function legend({value,style,x,y,height},x0,y0,h){
      if(!/^(X[0-9A-F]{10}|B45|(?:B|C|D|E|EM|F)(?:T\d+(?:S\d+)?)?)$/.test(style)||!value||!Number.isFinite(height)||height<=0)
        throw Error('Invalid FHWA lettering run.');
      styles.add(style);
      // Bottom left attachment preserves the measured run origin in the panel.
      return entity('MTEXT','AcDbMText',10,x0+x,20,y0+h-y,30,0,
        40,height,41,0,71,7,72,1,1,encode(value),7,'SHS_'+style);
    }
    let model='';
    faces.forEach(({w,h,inset,borderWidth,rows,radius,label,art},i)=>{
      const x0=i%columns*cellWidth,y0=Math.floor(i/columns)*cellHeight+(sheet?6:0);
      const outline=(d,strokeWidth=0)=>{
        const r=Math.max(0,radius-d), x=w-d, y=h-d, q=Math.SQRT2-1;
        const points=r?[[d+r,d],[x-r,d,q],[x,d+r],[x,y-r,q],[x-r,y],[d+r,y,q],[d,y-r],[d,d+r,q]]:[[d,d],[x,d],[x,y],[d,y]];
        const unique=points.filter(([a,b],i)=>{const next=points[(i+1)%points.length];return a!==next[0]||b!==next[1];});
        const widthTag=strokeWidth?[43,strokeWidth]:[];
        return entity('LWPOLYLINE','AcDbPolyline',90,unique.length,70,1,...widthTag,...unique.flatMap(([a,b,bulge])=>[10,x0+a,20,y0+b,42,bulge||0]));
      };
      if(art){
        // Official SHS face outlines, already in inches with Y down from the top edge.
        for(const loop of art){
          vertices+=loop.length/2;
          if(vertices>300000)throw Error('Too many artwork vertices. Split this set.');
          const points=[];
          for(let j=0;j<loop.length;j+=2)points.push(10,round(x0+loop[j]),20,round(y0+h-loop[j+1]));
          model+=entity('LWPOLYLINE','AcDbPolyline',90,loop.length/2,70,1,...points);
        }
      }else model+=outline(0)+(inset?outline(inset,borderWidth):'');
      for(const row of rows){
        if(!row.textRuns?.length)throw Error('Invalid FHWA lettering run.');
        for(const run of row.textRuns)model+=legend(run,x0,y0,h);
      }
    });
    // Remove the unused schedule layers. Keep Layer 0 and structural Defpoints.
    const layer=template.indexOf('0\nTABLE\n2\nLAYER\n');
    const tail=template.indexOf('0\nENDTAB\n',layer);
    const first=template.indexOf('0\nLAYER\n5\n2F\n',layer);
    if(layer<0||first<layer||tail<first)throw Error('Unexpected template layers.');
    template=template.slice(0,layer)+template.slice(layer,first).replace('\n70\n6\n','\n70\n2\n')+template.slice(tail);
    // The shared template has legacy title styles. Replace the entire STYLE
    // table for this drawing, leaving structural records and handles intact.
    const start=template.indexOf('0\nTABLE\n2\nSTYLE\n');
    const end=template.indexOf('0\nENDTAB\n',start);
    if(start<0||end<0)throw Error('Unexpected template styles.');
    const names=[...styles].sort();
    if(!names.length)names.push('D');
    const records=['Standard',...names].map((name,i)=>[0,'STYLE',5,i?handle():'29',330,5,
      100,'AcDbSymbolTableRecord',100,'AcDbTextStyleTableRecord',2,i?'SHS_'+name:name,
      70,0,40,0,41,1,50,0,71,0,42,1,3,'SDS-SHS-'+(i?name:names[0])+'.ttf',4,''].join('\n')+'\n');
    template=(template.slice(0,start)+[0,'TABLE',2,'STYLE',5,5,330,0,100,'AcDbSymbolTable',70,records.length].join('\n')+'\n'+
      records.join('')+template.slice(end)).replace('$TEXTSTYLE\n7\nROMANS\n','$TEXTSTYLE\n7\nStandard\n');
    const values={RECORDS:'',BLOCKS:'',ENTITIES:model,NEXT:handle(),COUNT:2,EXTMINX:0,EXTMINY:0,LIMMINX:0,LIMMINY:0,
      EXTMAXX:w,EXTMAXY:h,LIMMAXX:w,LIMMAXY:h,ZERO:0,CENTERX:w/2,CENTERY:h/2,VHEIGHT:Math.max(h,w/1.34)*1.08};
    return template.replace(/@([A-Z]+)@(\n?)/g,(_,key,nl)=>{
      if(!Object.hasOwn(values,key))throw Error('Unexpected template field.');
      return String(values[key])+(['RECORDS','BLOCKS','ENTITIES'].includes(key)?'':nl);
    });
  }
  const projectButtons=[...dialog.querySelectorAll('[data-set]')];
  let staging=false;
  function stagePanels(entries, collect, context='Panel'){
    // Reuse the actual preview geometry without committing temporary switches.
    const original=active, savedDrafts=new Map(drafts);
    try{
      staging=true;
      return entries.map((entry,i)=>{
        loadEntry(entry);
        if(!design)throw Error(context+' '+(i+1)+': '+stage.textContent);
        return collect(design,entry,i);
      });
    }finally{
      staging=false;
      activate(original);
      for(const [key,draft] of savedDrafts)drafts.set(key,draft);
    }
  }
  function projectFaces(){return stagePanels(collection,face=>face)}
  function measurePanels(entries,context){
    const sizes=stagePanels(entries,({w,h})=>[String(w),String(h)],context);
    // Keep the collection untouched if any row failed the fit check.
    sizes.forEach(([width,height],i)=>Object.assign(entries[i].settings,{width,height}));
  }
  projectButtons.forEach(button=>button.onclick=()=>download(button.dataset.set,true));
  async function download(format,sheet=false){
    if(!design||busy)return;
    let source=design;
    if(sheet){
      if(collection.length>250){status.textContent='Use up to 250 rows per drawing.';return;}
      try{source=projectFaces();}
      catch(error){status.textContent=error.message;return;}
    }
    projectButtons.forEach(b=>b.disabled=true);
    busy=true;
    buttons.forEach(b=>b.disabled=true);
    status.textContent='Preparing…';
    try{
      let bytes=source.svg;
      if(format==='dwg'&&!sheet&&Object.hasOwn(issuedDWG,source.code)){
        const [name,hash]=issuedDWG[source.code];
        const response=await fetch('/downloads/sign-faces/'+name,{redirect:'error'});
        if(!response.ok)throw Error('Drawing unavailable.');
        bytes=new Uint8Array(await response.arrayBuffer());
        const computed=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
        if([...computed].map(v=>v.toString(16).padStart(2,'0')).join('')!==hash)throw Error('Drawing changed.');
      }else if(format!=='svg'){
        bytes=await drawing(source);
        if(format==='dwg'){
          const codec=await import('/cad-codec/codec.js');
          bytes=await codec.encodeDwg(bytes);
        }
      }
      const anchor=document.createElement('a');
      const url=URL.createObjectURL(new Blob([bytes],{type:format==='svg'?'image/svg+xml':'application/octet-stream'}));
      anchor.href=url;anchor.download=(sheet?'SDS-panel-set':source.name)+'.'+format;anchor.click();
      setTimeout(()=>URL.revokeObjectURL(url),60000);
      status.textContent='';
    }catch(error){
      status.textContent=/^(Shorten|Too many letter|Invalid FHWA)/.test(error.message)?error.message:'Download failed. Try again.';
    }finally{
      busy=false;
      projectButtons.forEach(b=>b.disabled=field('save').disabled);
      buttons.forEach(b=>b.disabled=!design);
    }
  }
  for(const b of buttons)b.onclick=()=>download(b.dataset.export);
  field('add').onclick=()=>{
    if(field('add').disabled)return;
    text.value+='\n';render();text.focus();text.setSelectionRange(text.value.length,text.value.length);
    text.scrollTop=text.scrollHeight;
  };
  const input=$('input[type=file]');
  field('open').onclick=()=>input.click();
  // Each panel has an independent type and draft. Dimensions are nominal face sizes.
  const panelName=field('panel-name'), quantity=field('quantity'), picker=field('picker');
  let collection=[], active=0, removed;
  const faceArea=entry=>Number(entry.settings.width)*Number(entry.settings.height)/144;
  const area=n=>n.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
  function summary(){
    if(staging)return;
    const saved={name:panelName.value,quantity:Number(quantity.value),type:type.value,settings:save()};
    collection[active]=saved;
    const valid=Boolean(design&&saved.name.trim()&&saved.quantity&&quantity.validity.valid);
    projectButtons.forEach(b=>b.disabled=busy||!valid);
    field('batch').disabled=!valid;
    picker.disabled=field('save').disabled=field('csv').disabled=field('duplicate').disabled=!valid;
    field('remove').disabled=collection.length===1;
    field('undo').hidden=!removed;
    field('undo').disabled=!valid;
    picker.replaceChildren();
    let total=0,count=0;
    collection.forEach((entry,i)=>{
      const sq=faceArea(entry)*entry.quantity;
      total+=sq;count+=entry.quantity;
      picker.add(new Option((i+1)+'. '+entry.name+' · '+entry.quantity+' × '+entry.settings.width+' × '+entry.settings.height+' in',String(i)));
    });
    picker.selectedIndex=active;
    field('totals').textContent=valid?
      count+' sign'+(count===1?'':'s')+' · '+area(total)+' ft²':
      !saved.name.trim()?'Enter a name.':!saved.quantity||!quantity.validity.valid?'Enter a quantity from 1 to 9,999.':'';
  }
  function loadEntry(entry){
    panelName.value=entry.name;quantity.value=entry.quantity;
    drafts.clear();type.value=entry.type;drafts.set(type.value,entry.settings);load();
  }
  function activate(index){
    active=index;loadEntry(collection[index]);
  }
  panelName.oninput=quantity.oninput=summary;
  picker.onchange=()=>activate(picker.selectedIndex);
  field('duplicate').onclick=()=>{
    const entry=structuredClone(collection[active]);
    entry.name='Panel '+(collection.length+1);entry.quantity=1;
    collection.push(entry);activate(collection.length-1);
    panelName.focus();panelName.select();
  };
  field('remove').onclick=()=>{
    if(collection.length<2)return;
    removed={index:active,item:collection.splice(active,1)[0]};
    activate(Math.min(active,collection.length-1));
  };
  field('undo').onclick=()=>{
    if(!removed)return;
    const {index,item}=removed;removed=null;
    collection.splice(index,0,item);activate(index);
  };
  function saveFile(content,mime,name){
    const url=URL.createObjectURL(new Blob([content],{type:mime}));
    const a=document.createElement('a');
    a.href=url;a.download=name;a.click();
    setTimeout(()=>URL.revokeObjectURL(url),60000);
  }
  function csvCell(value){
    if(typeof value==='number')return String(value);
    // Quoting alone does not prevent spreadsheet formula evaluation.
    const unsafe=/^[\s\p{Cf}\p{Cc}]*[=+\-@＝＋－＠]|^[\t\r\n]/u.test(value);
    return '"'+(unsafe?"'":'')+value.replaceAll('"','""')+'"';
  }
  field('csv').onclick=()=>{
    try{measurePanels(collection);summary();}
    catch(error){status.textContent=error.message;return;}
    const rows=[['Panel','Sign type','Text','Width (in)','Height (in)','Quantity','Each (sq ft)','Total (sq ft)','Color','Lettering','Size reference','Status']];
    let total=0,count=0;
    for(const entry of collection){
      const s=entry.settings, each=faceArea(entry);
      const t=officialSet[entry.type];
      if(t){
        rows.push([entry.name,t.code+' '+t.title,t.slots.map(slot=>s.values[slot.id]).join(' / '),+s.width,+s.height,entry.quantity,
          round(each),round(each*entry.quantity),t.faceLabel,[...new Set(t.slots.map(slot=>'FHWA '+slot.series+' '+slot.cap+' in'))].join('; ')||t.letteringLabel,
          t.source,t.layoutLabel]);
        count+=entry.quantity;total+=each*entry.quantity;
        continue;
      }
      const lines=s.text.split('\n').map(cleanLine);
      const words=lines.join(' / ');
      const basic=['400','700'].includes(s.font);
      const legend=s.caps?words.toUpperCase():words;
      const sizeSource=sizes.get(s.ref);
      const lettering=[...new Set(lines.flatMap((line,i)=>{
        if(!line)return [];
        const style=s.styles?.[i],mix=style?.mixed;
        if(!mix)return ['FHWA '+s.font];
        const pair=[style.height,mix.secondHeight];
        const heights=mix.secondHeight===undefined?style.height:pair.join(pair.some(value=>typeof value==='string')?' / ':'/');
        const alignment=mix.verticalAlignment==='cap-top'?' · cap tops aligned':mix.secondHeight===undefined?'':' · baselines aligned';
        return ['FHWA '+mix.first+' + '+mix.second+' · '+heights+' in · '+mix.gap+' in gap'+alignment];
      }))].join('; ');
      rows.push([entry.name,entry.type,basic?legend:legend.replaceAll('–','-'),+s.width,+s.height,entry.quantity,
        round(each),round(each*entry.quantity),s.color,lettering,
        sizeSource?.scheduleSource||sizeSource?.source||'','Custom panel, not an SHS layout']);
      count+=entry.quantity;total+=each*entry.quantity;
    }
    rows.push(['Project total','','','','',count,'',round(total),'','','','Nominal rectangular area']);
    saveFile('\uFEFF'+rows.map(row=>row.map(csvCell).join(',')).join('\r\n')+'\r\n','text/csv;charset=utf-8','SDS-panel-schedule.csv');
    status.textContent='';
  };
  field('save').onclick=()=>{
    const project=JSON.stringify({format:'SDS-sign-v2',active,panels:collection});
    saveFile(project,'application/json','SDS-sign-project.json');
    status.textContent='Saved';
  };
  function validatePanel(entry){
    const s=entry.settings;
    if(typeof entry.type==='string'&&legacyTypes.has(entry.type))entry.type=CUSTOM;
    if(s&&['400','700'].includes(s.font))s.font='D';
    const t=officialSet[entry.type];
    if(t){
      if(typeof entry.name!=='string'||!entry.name.trim()||entry.name.length>80||/[\x00-\x1f]/.test(entry.name)
        ||!Number.isInteger(entry.quantity)||entry.quantity<1||entry.quantity>9999||typeof s!=='object'||!s
        ||typeof s.values!=='object'||!s.values||typeof s.arrows!=='object'||!s.arrows
        ||t.slots.some(slot=>typeof s.values[slot.id]!=='string'||s.values[slot.id].length>40||/[\x00-\x1f]/.test(s.values[slot.id]))
        ||t.arrows.some(a=>!['left','right'].concat(a.both?['both']:[]).includes(s.arrows[a.id])))throw Error();
      const values={},arrows={};
      for(const slot of t.slots)values[slot.id]=s.values[slot.id];
      for(const a of t.arrows)arrows[a.id]=s.arrows[a.id];
      return {type:t.code,name:entry.name,quantity:entry.quantity,settings:{official:t.code,values,arrows,width:String(s.width||t.w),height:String(s.height||t.h),
        text:t.slots.map(slot=>values[slot.id]).join('\n')}};
    }
    if(typeof entry.name!=='string'||!entry.name.trim()||entry.name.length>80||/[\x00-\x1f]/.test(entry.name)
      ||!Number.isInteger(entry.quantity)||entry.quantity<1||entry.quantity>9999
      ||typeof entry.type!=='string'||!Object.hasOwn(templates,entry.type)
      ||typeof s.text!=='string'||!s.text.trim()||s.text.length>400||/[\x00-\x08\x0b-\x1f]/.test(s.text)
      ||s.text.split('\n').length>8||s.text.split('\n').some(line=>cleanLine(line).length>80))throw Error();
    s.radius??='0';
    if(+s.radius>Math.min(+s.width,+s.height)/2)throw Error();
    const fhwa=!['400','700'].includes(s.font);
    const lines=s.text.split('\n').map(cleanLine);
    if(s.styles!==undefined&&(!Array.isArray(s.styles)||s.styles.length>8||s.styles.some((o,i)=>o!==null&&(
      !['middle','start','end'].includes(o.align)||![50,60,70,80,90,100].includes(o.scale)||
      (fhwa&&o.height!==undefined&&o.height!==null&&!validCapHeight(o.height))||
      (o.mixed!==undefined&&(!lines[i]||!validMixedLine(lines[i],o.mixed,o.height)))
    ))))throw Error();
    const sizeReference=sizes.get(s.ref);
    if(s.ref&&(sizeReference?.w!==+s.width||sizeReference?.h!==+s.height))throw Error();
    for(const key of settings){
      const control=field(key).cloneNode(true);
      if(control.type==='checkbox'){
        if(typeof s[key]!=='boolean')throw Error();
      }else{
        control.value=s[key];
        if(!control.value||control.value!==s[key]||!control.validity.valid)throw Error();
      }
    }
    return {type:entry.type,name:entry.name,quantity:entry.quantity,settings:s};
  }
  const paste=$('#se-paste');
  field('batch').onclick=()=>{
    paste.hidden=!paste.hidden;
    field('batch').setAttribute('aria-expanded',String(!paste.hidden));
    if(paste.hidden)return;
    if(!paste.children.length){
      paste.innerHTML='<label>Paste rows without a header<textarea rows="4" maxlength="150000" data-table spellcheck="false"></textarea></label>'+
        '<p>Columns: name, quantity, then each line.</p>'+
        '<div class="se-example"><span>A1</span><span>2</span><span>NO PARKING</span><span>8 AM - 6 PM</span></div>'+
        '<p data-feedback aria-live="polite"></p><button data-append>Add rows</button>';
      const table=field('table'), feedback=field('feedback');
      function parse(){
        if(field('save').disabled)throw Error('Finish the current panel first.');
        const rows=table.value.replace(/\n+$/,'').split('\n');
        if(!table.value.trim())throw Error('Paste at least one row.');
        if(collection.length+rows.length>250)throw Error('Keep the project within 250 rows for batch export.');
        return rows.map((row,i)=>{
          const [name,qty,...lines]=row.split('\t').map(cell=>cell.trim());
          while(lines.length&&!lines.at(-1))lines.pop();
          if(!name||!/^\d+$/.test(qty)||!lines.length)throw Error('Row '+(i+1)+' needs a name, whole quantity and legend in separate columns.');
          const entry=structuredClone(collection[active]);
          entry.name=name;entry.quantity=Number(qty);
          const t=officialSet[entry.type];
          if(t){
            if(lines.length>t.slots.length)throw Error('Row '+(i+1)+' has more columns than '+t.code+' has legends ('+t.slots.length+').');
            t.slots.forEach((slot,j)=>{if(lines[j])entry.settings.values[slot.id]=lines[j];});
            try{return validatePanel(entry);}catch{throw Error('Check row '+(i+1)+'.');}
          }
          entry.settings.text=lines.join('\n');
          const {font,caps}=entry.settings;
          const alphabet=alphabets?.[font];
          if(alphabet&&[...(caps?entry.settings.text.toUpperCase():entry.settings.text).replaceAll('–','-')].some(c=>!(/\s/.test(c)||Object.hasOwn(alphabet.letters,c))))throw Error('Row '+(i+1)+' contains unsupported lettering.');
          try{return validatePanel(entry);}
          catch{throw Error('Check row '+(i+1)+'. Use 1–9,999 copies and up to eight lines of 80 characters each.');}
        });
      }
      table.oninput=()=>{
        try{
          const rows=parse();
          feedback.textContent=rows.length+' rows, '+rows.reduce((n,r)=>n+r.quantity,0)+' additional panels.';
        }catch(error){feedback.textContent=error.message;}
      };
      field('append').onclick=()=>{
        try{
          const rows=parse(),first=collection.length;
          measurePanels(rows,'Row');
          collection.push(...rows);activate(first);
          table.value='';feedback.textContent='Added '+rows.length+'.';
        }catch(error){feedback.textContent=error.message;}
      };
    }
    field('table').focus();
  };
  input.onchange=async()=>{
    const file=input.files[0];input.value='';
    if(!file)return;
    try{
      if(file.size>8*1024*1024)throw Error();
      const project=JSON.parse(await file.text());
      const old=project.format==='SDS-sign-v1';
      if(!old&&project.format!=='SDS-sign-v2')throw Error();
      const selected=old?0:project.active;
      const panels=old?[{...project,name:'Panel 1',quantity:1}]:project.panels;
      if(!Array.isArray(panels)||!Number.isInteger(selected)||!panels[selected])throw Error();
      // Validate the complete collection before replacing any live draft.
      const parsed=panels.map(validatePanel);
      collection=parsed;removed=null;activate(selected);
      field('schedule').open=parsed.length>1;
      status.textContent='Opened '+file.name;
    }catch{status.textContent='Cannot open this file.';}
  };
  function measureGuides(){
    const svg=stage.querySelector('svg');
    if(!svg||!stage.classList.contains('se-measured'))return;
    const {width,height}=svg.viewBox.baseVal;
    const k=Math.min(svg.clientWidth/width,svg.clientHeight/height);
    stage.style.setProperty('--se-w',width*k+'px');
    stage.style.setProperty('--se-h',height*k+'px');
  }
  new ResizeObserver(measureGuides).observe(stage);
  field('dims').onchange=render;
  field('print').onclick=()=>{
    if(!design)return;
    const {w,h}=design, ratio=Number(field('ratio').value);
    const frame=document.createElement('iframe');
    frame.className='se-proof';frame.title='Print proof';
    dialog.querySelector('.se-proof')?.remove();
    dialog.append(frame);
    const doc=frame.contentDocument;
    const css=doc.createElement('style');
    css.textContent='@page{size:'+Math.max(8.5,w/ratio+1)+'in '+Math.max(11,h/ratio+2)+'in;margin:0}'+
      'body{margin:.45in;font:11pt Arial;color:#00242e;print-color-adjust:exact}svg{display:block;margin:.2in 0;outline:.5pt solid #bbb}'+
      'div{width:1in;height:5pt;border:1pt solid currentColor;border-top:0;box-sizing:border-box}';
    doc.head.append(css);
    const kind=design.official?design.layoutLabel+' '+design.code:'Custom panel · not an SHS layout';
    doc.title='SDS sign proof · '+kind;
    const svg=doc.importNode(stage.querySelector('svg'),true);
    svg.setAttribute('width',w/ratio+'in');svg.setAttribute('height',h/ratio+'in');
    doc.body.append(kind+' · '+w+' × '+h+' in · 1:'+ratio,svg,doc.createElement('div'),'1 in · Check scale after printing');
    frame.contentWindow.print();
  };
  type.onchange=load;
  text.oninput=render;
  for(const key of settings)field(key).oninput=render;
  field('reset').onclick=()=>{drafts.delete(type.value);load();};
  field('close').onclick=()=>dialog.close();
  dialog.onclose=()=>trigger.focus({preventScroll:true});
  async function show(){
    if(dialog.open||document.getElementById('access'))return;
    dialog.showModal();
    if(!Object.keys(officialSet).length){
      stage.textContent='Loading standard sign layouts…';
      await fetchOfficial();
      if(officialFailed)status.textContent='Standard signs did not load. Reopen to retry.';
      const first=type.querySelector('optgroup option');
      if(first&&!collection.length)type.value=first.value;
    }
    load();
  }
  trigger.onclick=e=>{if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;e.preventDefault();show();};
  if(new URLSearchParams(location.search).get('editor')==='1'){
    const gate=document.getElementById('access');
    if(gate)gate.addEventListener('close',show,{once:true});else show();
  }
})();
