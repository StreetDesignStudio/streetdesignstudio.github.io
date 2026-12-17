// Custom concepts only. This editor never changes a catalog record or its CAD geometry.
(() => {
  const trigger=document.querySelector('[data-sign-editor]');
  if(!trigger||document.getElementById('se-dialog'))return;
  const dialog=document.createElement('dialog');
  dialog.id='se-dialog';
  dialog.setAttribute('aria-labelledby','se-title');
  dialog.innerHTML='<header><h2 id="se-title">Design a sign</h2><div class="se-files"><button data-open>Open</button><input type="file" accept=".json,application/json" hidden><button data-save>Save project</button><button data-close>Close</button></div></header>'+
    '<div class="se-body"><section class="se-preview" aria-label="Sign preview"><div class="se-stage"></div>'+
    '<div class="se-caption"><strong>Unverified concept</strong><span data-size></span></div>'+
    '<p>Check lettering, dimensions and local requirements before use. <a data-source target="_blank" rel="noopener"></a></p></section>'+
    '<section class="se-controls" aria-label="Design controls">'+
    '<label>Sign type<select data-type></select></label><div class="se-grid" data-presets></div>'+
    '<label>Sign text<textarea rows="4" spellcheck="false" maxlength="400" aria-describedby="se-hint"></textarea></label>'+
    '<p id="se-hint">Up to eight lines. <button data-add>Add line</button></p>'+
    '<details data-schedule><summary>Panel schedule</summary>'+
    '<label>Current panel<select data-picker></select></label><div class="se-panel-fields"><label>Panel name<input data-panel-name maxlength="80" value="Panel 1" required></label><label>Quantity<input data-quantity type="number" min="1" max="9999" step="1" value="1" required></label></div>'+
    '<p data-totals aria-live="polite"></p><div class="se-buttons"><button data-duplicate>Add a copy</button><button data-remove>Remove</button><button data-undo hidden>Undo removal</button><button data-csv>Schedule CSV</button></div>'+
    '<p>Edits update the selected panel. Add a copy for a new design. Areas use full width × height. Save project includes every row.</p>'+
    '<div class="se-set"><strong>All panels in one drawing</strong><p>One face per row, in inches. Panel names and counts are on P-SIGN-TITL. Choose the CAD lettering below.</p><div class="se-buttons"><button data-set="dwg">Project DWG</button><button data-set="dxf">Project DXF</button><button data-batch aria-expanded="false" aria-controls="se-paste">Paste from Excel</button></div><div id="se-paste" hidden></div></div><label><input type="checkbox" data-contours> Preserve FHWA letter shapes in CAD</label><p>Applies to single panels and project drawings. FHWA letters become closed, unfilled polylines. Other lettering stays editable ROMANS text.</p></details>'+
    '<details><summary>Layout and lettering</summary><div class="se-grid">'+
    '<label class="se-wide">Panel size<select data-panel><option value="">Custom dimensions</option></select></label><p data-sf hidden class="se-wide"></p><label>Width (in)<input type="number" min="6" max="144" step="0.25" data-width></label>'+
    '<label>Height (in)<input type="number" min="6" max="144" step="0.25" data-height></label>'+
    '<label>Layout<select data-layout><option value="even">Even rows</option><option value="first">Large heading</option><option value="last">Large last line</option></select></label>'+
    '<label>Colors<select data-color></select></label>'+
    '<label>Lettering<select data-font><option value="700">Arial bold</option><option value="400">Arial regular</option><optgroup label="FHWA Standard Alphabets"><option value="B">Series B</option><option value="C">Series C</option><option value="D">Series D</option><option value="E">Series E</option><option value="EM">E Modified</option><option value="F">Series F</option></optgroup></select></label>'+
    '<label>Text size<input type="range" min="55" max="100" data-scale></label>'+
    '<p class="se-wide" data-letter-note hidden><a href="https://mutcd.fhwa.dot.gov/SHSe/Alphabets.pdf" target="_blank" rel="noopener">FHWA letterforms</a> in SVG and print. Spacing is approximate. Time ranges use hyphens. To keep these shapes in CAD, turn on Preserve FHWA letter shapes in Panel schedule.<button data-retry hidden>Retry lettering</button></p><label>Edge margin (%)<input type="number" min="6" max="30" step="0.5" data-margin></label><label>Line spacing (%)<input type="number" min="50" max="100" step="5" data-spacing></label><label>Corner radius (in)<input type="number" data-radius min="0" max="12" step="0.25"></label><label><input type="checkbox" data-border> Inner border</label><label><input type="checkbox" data-caps> Uppercase</label>'+
    '</div></details><details><summary>Adjust individual lines</summary><p>Set alignment and relative size, or enter an exact FHWA capital-letter height in inches. Auto keeps the line fitted to the panel.</p><div data-lines></div></details>'+
    '<details><summary>Review and print</summary><label><input type="checkbox" data-dims> Show panel dimensions</label>'+
    '<p>Dimensions appear in the preview only. Print at actual size with no scaling. Check the one-inch rule.</p>'+
    '<div class="se-grid"><label>Print scale<select data-ratio><option value="8">1:8</option><option value="4">1:4</option><option value="2">1:2</option><option value="1">Full size</option></select></label><button data-print>Print proof</button></div></details><button data-reset>Reset this sign</button></section></div>'+
    '<footer><span role="status"></span><button data-export="svg">SVG</button><button data-export="dxf">DXF</button><button data-export="dwg">Download DWG</button></footer>';
  document.body.append(dialog);
  const $=sel=>dialog.querySelector(sel);
  const field=k=>$('[data-'+k+']');
  const type=field('type'), text=$('textarea'), presets=field('presets'), stage=$('.se-stage'), status=$('[role=status]');
  const buttons=[...dialog.querySelectorAll('[data-export]')];
  const colors={'Red on white':['#ad202e','#fff'],'Green on white':['#00604b','#fff'],'White on green':['#fff','#00604b'],'Black on white':['#13191c','#fff'],'White on blue':['#fff','#154b88']};
  const templates={
    'Parking':{w:12,h:18,layout:'first',color:'Red on white',page:'r7-2',lines:['NO PARKING','7 AM – 9 AM','MON – FRI'],options:[
      ['Restriction','NO PARKING','NO STOPPING','2 HOUR PARKING','LOADING ONLY'],['Hours','7 AM – 9 AM','4 PM – 6 PM','8 AM – 6 PM','ANY TIME'],['Days','MON – FRI','MON – SAT','SAT – SUN','DAILY','Omit days']]},
    'Street name':{w:48,h:9,layout:'even',color:'White on green',page:'d3-1',lines:['Wilshire Blvd']},
    'Direction':{w:48,h:24,layout:'first',color:'White on green',page:'d1-1',lines:['Union Station','NEXT RIGHT'],options:[null,['Direction','NEXT RIGHT','NEXT LEFT','STRAIGHT AHEAD','NORTH','SOUTH','EAST','WEST']]},
    'Speed':{w:24,h:30,layout:'last',color:'Black on white',page:'r2-1',lines:['SPEED','LIMIT','25'],options:[null,null,['Speed (mph)',...Array.from({length:9},(_,i)=>String(15+i*5))]]},
    'Custom':{w:36,h:24,layout:'even',color:'White on blue',lines:['PUBLIC PARKING','OPEN DAILY']}
  };
  Object.keys(templates).forEach(key=>type.add(new Option(key,key)));
  Object.keys(colors).forEach(key=>field('color').add(new Option(key,key)));
  const drafts=new Map();
  const panel=field('panel');
  for(const size of ['12 × 18','18 × 24','24 × 30','24 × 36','30 × 36','36 × 36','36 × 24','48 × 9','48 × 12','48 × 24','60 × 12','72 × 18']){
    panel.add(new Option(size+' in',size));
  }
  // Only dimensions are borrowed. No agency artwork is generated here.
  const sizes=[
    ['SF1','Temporary street name',48,18,8],
    ['SF10-L / R','Street detour',48,24,8],
    ['D4-1 (SF)L / R','Parking garage',30,36,9]
  ];
  const group=document.createElement('optgroup');
  group.label='SFMTA · size only';
  sizes.forEach(([code,title,w,h])=>group.append(new Option(title+' · '+w+' × '+h,code)));
  panel.append(group);
  let ref='', styles=[];
  function adjustLines(lines){
    const host=field('lines');
    if(host.children.length!==Math.min(8,lines.length)){
      host.replaceChildren();
      lines.slice(0,8).forEach((_,i)=>{
        const row=document.createElement('div');
        row.className='se-line';
        row.innerHTML='<span></span><select aria-label="Line '+(i+1)+' alignment"><option value="middle">Center</option><option value="start">Left</option><option value="end">Right</option></select><select aria-label="Line '+(i+1)+' size"></select><input type="number" min="0.5" max="24" step="0.25" placeholder="Auto in" aria-label="Line '+(i+1)+' letter height in inches" title="Exact FHWA capital-letter height in inches">';
        const [align,scale]=row.querySelectorAll('select'), height=row.querySelector('input');
        for(const value of [100,90,80,70,60,50])scale.add(new Option(value+'%',value));
        row.oninput=()=>{styles[i]={align:align.value,scale:+scale.value,height:height.value?+height.value:null};render();};
        host.append(row);
      });
    }
    [...host.children].forEach((row,i)=>{
      row.firstChild.textContent=(i+1)+'. '+lines[i];
      row.children[1].value=styles[i]?.align||'middle';
      row.children[2].value=styles[i]?.scale||100;
      row.children[3].value=styles[i]?.height||'';
      row.children[3].disabled=['400','700'].includes(field('font').value);
    });
  }
  panel.onchange=()=>{
    if(!panel.value){field('width').focus();return;}
    const source=sizes.find(row=>row[0]===panel.value);
    ref=source?.[0]||'';
    const [w,h]=source?source.slice(2,4):panel.value.split(' × ');
    field('width').value=w;field('height').value=h;render();
  };
  const settings=['width','height','layout','color','scale','font','border','caps','margin','spacing','radius'];
  function save(){
    const draft={text:text.value,ref,styles:styles.slice()};
    for(const key of settings){
      const node=field(key);
      draft[key]=node.type==='checkbox'?node.checked:node.value;
    }
    drafts.set(type.value,draft);
    return draft;
  }
  function load(){
    const t=templates[type.value], draft=drafts.get(type.value)||{text:t.lines.join('\n'),width:t.w,height:t.h,layout:t.layout,color:t.color,font:'700',scale:95,radius:0,margin:10.5,spacing:80,border:true,caps:false};
    text.value=draft.text;
    ref=draft.ref||'';styles=draft.styles?.slice()||[];
    for(const key of settings){
      const node=field(key);
      if(node.type==='checkbox')node.checked=draft[key];else node.value=draft[key];
    }
    presets.replaceChildren();
    t.options?.forEach((options,i)=>{
      if(!options)return;
      const label=document.createElement('label'), select=document.createElement('select');
      label.textContent=options[0];
      select.add(new Option('Custom',''));
      select.options[0].disabled=true;
      for(const value of options.slice(1))select.add(new Option(value,value));
      select.dataset.line=i;
      select.onchange=()=>{
        const rows=text.value.split('\n');
        rows[i]=select.value==='Omit days'?'':select.value;
        if(type.value==='Parking'&&i===1&&select.value==='ANY TIME')rows[2]='';
        text.value=rows.join('\n').trimEnd();
        render();
      };
      label.append(select);presets.append(label);
    });
    field('source').href=t.page?'/signs/'+t.page+'/':'/signs/';
    field('source').textContent=t.page?'View '+t.page.toUpperCase()+' in catalog':'Browse sign catalog';
    render();
  }
  const measure=document.createElement('canvas').getContext('2d');
  const round=n=>Math.round(n*10000)/10000;
  let design,busy=false;
  // Sampled FHWA sign letterforms. No browser font substitution or pavement alphabets.
  let alphabets,loading=false,failed=false;
  async function fetchLetters(){
    if(loading)return;
    loading=true;failed=false;
    try{
      const response=await fetch('/js/sign-alphabets.json?v=9e9a3c16');
      if(!response.ok)throw Error();
      const data=await response.json();
      if(data.unitsPerCap!==1000||!['B','C','D','E','EM','F'].every(key=>{
        const set=data.series[key];
        return set.space>0&&Object.keys(set.letters).length===80&&Object.values(set.letters).every(g=>
          g.length===6&&g.slice(0,5).every(Number.isFinite)&&g[0]>0&&/^M[MZ0-9, -]+Z$/.test(g[5]));
      }))throw Error();
      alphabets=data.series;
    }catch{failed=true;}
    finally{loading=false;render();}
  }
  field('retry').onclick=()=>{failed=false;render();};
  function plotLetters(svg,node,alphabet,value,ink,align,w,margin,room,y,scale,series,exactHeight){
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
    const maximum=Math.min(room*.75/Math.max(1000,maxY-minY),(w-2*margin)/(maxX-minX));
    const k=exactHeight?exactHeight/1000:scale*maximum;
    const width=(maxX-minX)*k;
    const left=align==='start'?margin:align==='end'?w-margin-width:(w-width)/2;
    const group=node('g',{fill:ink,'fill-rule':'evenodd','data-series':series,'aria-label':value,
      transform:'translate('+(left-minX*k)+' '+(y-(minY+maxY)*k/2)+') scale('+k+')'});
    for(const [x,path] of letters)group.append(node('path',{d:path,transform:'translate('+x+' 0)'}));
    svg.append(group);
    return {value,left,y:round(svg.viewBox.baseVal.height-y),height:round(k*1000),width:round(width),fits:k<=maximum+1e-9,
      contours:field('contours').checked?{letters,k,x:left-minX*k,y:y-(minY+maxY)*k/2}:null};
  }
  function render(){
    const s=save(), w=Number(s.width), h=Number(s.height);
    const lines=s.text.split('\n').map(line=>line.trim().replace(/\s+/g,' '));
    for(const menu of presets.querySelectorAll('select')){
      const value=lines[menu.dataset.line]||'Omit days';
      menu.value=[...menu.options].some(o=>o.value===value)?value:'';
    }
    adjustLines(lines);
    const source=sizes.find(row=>row[0]===ref&&row[2]===w&&row[3]===h);
    field('sf').hidden=!source;
    if(source){
      const link=document.createElement('a');
      link.href='https://www.sfmta.com/media/44463/download?inline#page='+source[4];
      link.target='_blank';link.rel='noopener';
      link.textContent='SFMTA '+source[0]+' · source PDF, page '+source[4];
      field('sf').replaceChildren(link,' · Panel dimensions only.');
    }else ref=s.ref='';
    panel.value=ref||w+' × '+h;
    if(panel.selectedIndex<0)panel.selectedIndex=0;
    field('add').disabled=lines.length>=8||s.text.length>=400;
    const outlineMode=!['400','700'].includes(s.font);
    field('letter-note').hidden=!outlineMode;
    field('retry').hidden=!failed;
    if(outlineMode&&!alphabets&&!failed)fetchLetters();
    const alphabet=outlineMode&&alphabets?.[s.font];
    const formatted=lines.map(line=>{
      const row=s.caps?line.toUpperCase():line;
      return outlineMode?row.replaceAll('–','-'):row;
    });
    const missing=alphabet?[...new Set([...formatted.join('')].filter(c=>c!==' '&&!Object.hasOwn(alphabet.letters,c)))]:[];
    const invalidExactHeight=outlineMode&&[...field('lines').querySelectorAll('input')].some(input=>input.value&&!input.validity.valid);
    const problem=outlineMode&&!alphabet?(failed?'Lettering unavailable. Retry or choose Arial.':'Loading FHWA lettering…'):
      missing.length?'Unsupported characters: '+missing.join(' ')+' · Edit the text or choose Arial.':
      invalidExactHeight?'Use FHWA letter heights from 0.5 to 24 inches in quarter-inch steps.':
      !s.radius||!field('radius').validity.valid||+s.radius>Math.min(w,h)/2?'Use a radius up to half the short edge, maximum 12 inches.':!s.margin||!s.spacing||!field('margin').validity.valid||!field('spacing').validity.valid?'Use 6–30% margins and 50–100% spacing in 5% steps.':!lines.some(Boolean)?'Enter sign text.':lines.length>8?'Use up to eight lines.':
      lines.some(line=>line.length>80)?'Use up to 80 characters per line.':
      !w||!h||!field('width').validity.valid||!field('height').validity.valid?'Use 6–144 inches in quarter-inch steps.':'';
    field('print').disabled=field('save').disabled=Boolean(problem);
    for(const b of buttons)b.disabled=busy||Boolean(problem);
    if(!busy)status.textContent=problem||(outlineMode?(field('contours').checked?'FHWA contours in CAD, SVG and print.':'FHWA outlines in SVG and print. CAD uses editable ROMANS.'):'CAD uses editable text and outlines. Fonts may differ.');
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
    const svg=svgNode('svg',{viewBox:'0 0 '+w+' '+h,width:w+'in',height:h+'in',role:'img','aria-label':'Unverified concept. '+lines.join(' ')});
    svg.append(svgNode('title',{},'Unverified sign concept · Check before use'),svgNode('rect',{width:w,height:h,rx:+s.radius,fill:background}));
    const inset=unit*.045;
    if(s.border)svg.append(svgNode('rect',{x:inset,y:inset,rx:Math.max(0,s.radius-inset),width:w-2*inset,height:h-2*inset,stroke:ink,'stroke-width':unit*.022,fill:'none'}));
    if(!outlineMode)measure.font=s.font+' 100px Arial, sans-serif';
    let cursor=margin+(h-2*margin)*(1-s.spacing/100)/2;
    const rows=[];
    lines.forEach((line,i)=>{
      const value=formatted[i];
      const room=weights[i]*rowHeight*s.spacing/100,y=cursor+room/2;
      cursor+=room;
      if(!value)return;
      const align=styles[i]?.align||'middle';
      if(alphabet){
        const row=plotLetters(svg,svgNode,alphabet,value,ink,align,w,margin,room,y,(styles[i]?.scale||100)*s.scale/10000,s.font,styles[i]?.height);
        row.line=i+1;rows.push(row);
        return;
      }
      const metrics=measure.measureText(value);
      const factor=(styles[i]?.scale||100)/100*Math.min(room*.88/100,(w-2*margin)/metrics.width)*s.scale/100;
      const baseline=y+(metrics.actualBoundingBoxAscent-metrics.actualBoundingBoxDescent)*factor/2;
      const width=metrics.width*factor;
      const left=align==='start'?margin:align==='end'?w-margin-width:(w-width)/2;
      svg.append(svgNode('text',{x:round(left+width/2),y:round(baseline),fill:ink,'text-anchor':'middle','font-family':'Arial, sans-serif','font-weight':s.font,'font-size':round(factor*100),textLength:round(width),lengthAdjust:'spacingAndGlyphs'},value));
      rows.push({value,left,y:round(h-y),height:round(factor*70),width:round(width)});
    });
    const overflow=rows.find(row=>row.fits===false);
    if(overflow){
      stage.textContent='Line '+overflow.line+' at '+overflow.height+' in does not fit this panel. Reduce its exact letter height or use Auto.';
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
    design={w,h,rows,radius:+s.radius,inset:s.border?inset:0,svg:new XMLSerializer().serializeToString(svg),name:'SDS-concept-'+type.value.replace(' ','-').toLowerCase()};
    summary();
  }

  // Model space in inches, origin at the lower left. TEXT uses two-point Fit
  // so a substituted CAD typeface still spans the measured preview width.
  async function drawing(source){
    const sheet=Array.isArray(source);
    const faces=sheet?source:[source];
    const columns=Math.ceil(Math.sqrt(faces.length));
    const cellWidth=Math.max(...faces.map(face=>face.w))+(sheet?8:0);
    const cellHeight=Math.max(...faces.map(face=>face.h))+(sheet?12:0);
    const w=columns*cellWidth,h=Math.ceil(faces.length/columns)*cellHeight;
    const response=await fetch('/cad-legend/template.dxf.in');
    if(!response.ok)throw Error('Drawing template unavailable.');
    const template=(await response.text()).replace(/\r\n/g,'\n');
    if(!template.includes('@ENTITIES@')||!template.includes('$INSUNITS\n70\n1\n'))throw Error('Unexpected drawing template.');
    let next=0x100;
    const handle=()=>(next++).toString(16).toUpperCase();
    const entity=(type,layer,sub,...fields)=>[0,type,5,handle(),330,'17',100,'AcDbEntity',8,layer,100,sub,...fields].join('\n')+'\n';
    const encode=value=>{
      const escaped=value.replace(/[^\x20-\x7e]|[\\%]/g,c=>'\\U+'+c.charCodeAt(0).toString(16).toUpperCase().padStart(4,'0'));
      if(escaped.length>250)throw Error('Shorten the text for CAD export.');
      return escaped;
    };
    // Each sampled SVG subpath becomes its own closed loop, including counters.
    // Apply the same translation and scale as plotLetters before flipping Y.
    let vertices=0;
    function letterLoops({letters,k,x,y},x0,y0,h){
      let result='';
      for(const [pen,path] of letters){
        if(!/^(M-?\d+,-?\d+( -?\d+,-?\d+){2,}Z)+$/.test(path))throw Error('Invalid FHWA contour.');
        for(const loop of path.slice(1,-1).split('ZM')){
          // Closed LWPOLYLINE supplies the final edge. Repeating its origin
          // or any adjacent sample would add a zero-length CAD segment.
          const points=loop.split(' ').filter((p,i,list)=>!i||p!==list[i-1]);
          if(points.at(-1)===points[0])points.pop();
          if(points.length<3)throw Error('Invalid FHWA contour.');
          vertices+=points.length;
          if(vertices>300000)throw Error('Too many letter vertices. Split this set or choose editable CAD text.');
          result+=entity('LWPOLYLINE','P-SIGN-TEXT','AcDbPolyline',90,points.length,70,1,...points.flatMap(point=>{
            const [u,v]=point.split(',').map(Number);
            return [10,x0+x+(pen+u)*k,20,y0+h-(y+v*k)];
          }));
        }
      }
      return result;
    }
    let model='';
    faces.forEach(({w,h,inset,rows,radius,label},i)=>{
      const x0=i%columns*cellWidth,y0=Math.floor(i/columns)*cellHeight+(sheet?6:0);
      const outline=d=>{
        const r=Math.max(0,radius-d), x=w-d, y=h-d, q=Math.SQRT2-1;
        const points=r?[[d+r,d],[x-r,d,q],[x,d+r],[x,y-r,q],[x-r,y],[d+r,y,q],[d,y-r],[d,d+r,q]]:[[d,d],[x,d],[x,y],[d,y]];
        const unique=points.filter(([a,b],i)=>{const next=points[(i+1)%points.length];return a!==next[0]||b!==next[1];});
        return entity('LWPOLYLINE','P-SIGN','AcDbPolyline',90,unique.length,70,1,...unique.flatMap(([a,b,bulge])=>[10,x0+a,20,y0+b,42,bulge||0]));
      };
      model+=outline(0)+(inset?outline(inset):'');
      for(const row of rows){
        if(row.contours){
          model+=letterLoops(row.contours,x0,y0,h);
          continue;
        }
        const value=encode(row.value);
        const base=round(y0+row.y-row.height/2);
        model+=entity('TEXT','P-SIGN-TEXT','AcDbText',10,round(x0+row.left),20,base,30,0,40,row.height,1,value,7,'ROMANS',72,5,11,round(x0+row.left+row.width),21,base,31,0,100,'AcDbText',73,0);
      }
      if(sheet){
        const size=Math.min(1.5,(cellWidth-2)/label.length);
        model+=entity('TEXT','P-SIGN-TITL','AcDbText',10,x0,20,y0-3,30,0,40,size,1,encode(label),7,'ROMANS',100,'AcDbText',73,0);
      }
    });
    const values={RECORDS:'',BLOCKS:'',ENTITIES:model,NEXT:handle(),COUNT:2,EXTMINX:0,EXTMINY:0,LIMMINX:0,LIMMINY:0,
      EXTMAXX:w,EXTMAXY:h,LIMMAXX:w,LIMMAXY:h,ZERO:0,CENTERX:w/2,CENTERY:h/2,VHEIGHT:Math.max(h,w/1.34)*1.08};
    return template.replace(/@([A-Z]+)@(\n?)/g,(_,key,nl)=>{
      if(!Object.hasOwn(values,key))throw Error('Unexpected template field.');
      return String(values[key])+(['RECORDS','BLOCKS','ENTITIES'].includes(key)?'':nl);
    });
  }
  const projectButtons=[...dialog.querySelectorAll('[data-set]')];
  let staging=false;
  function projectFaces(){
    // Reuse the actual preview geometry without committing temporary switches.
    const original=active, savedDrafts=new Map(drafts);
    try{
      staging=true;
      return collection.map((entry,i)=>{
        activate(i);
        if(!design)throw Error('Panel '+(i+1)+': '+stage.textContent);
        return {...design,label:(i+1)+'. '+entry.name+'  QTY '+entry.quantity+'  '+design.w+' x '+design.h+' IN  CONCEPT'};
      });
    }finally{
      staging=false;
      activate(original);
      for(const [key,draft] of savedDrafts)drafts.set(key,draft);
    }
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
    status.textContent='Preparing '+format.toUpperCase()+'…';
    try{
      let bytes=source.svg;
      if(format!=='svg'){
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
      status.textContent='Prepared '+anchor.download;
    }catch(error){
      status.textContent=/^(Shorten|Too many letter|Invalid FHWA)/.test(error.message)?error.message:'Export failed. Retry or use '+(format==='dwg'?'DXF':'SVG')+'.';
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
      area(faceArea(saved))+' ft² each · '+area(faceArea(saved)*saved.quantity)+' ft² this row. Project total '+count+' panel'+(count===1?'':'s')+' · '+area(total)+' ft².':
      !saved.name.trim()?'Enter a panel name.':!saved.quantity||!quantity.validity.valid?'Enter a whole quantity from 1 to 9,999.':'Complete this sign to update totals.';
  }
  function activate(index){
    const entry=collection[index];
    active=index;panelName.value=entry.name;quantity.value=entry.quantity;
    drafts.clear();type.value=entry.type;drafts.set(type.value,entry.settings);load();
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
    const rows=[['Panel','Sign type','Text','Width (in)','Height (in)','Quantity','Each (sq ft)','Total (sq ft)','Color','Lettering','Size reference','Status']];
    let total=0,count=0;
    for(const entry of collection){
      const s=entry.settings, each=faceArea(entry);
      const words=s.text.split('\n').map(str=>str.trim().replace(/\s+/g,' ')).join(' / ');
      const basic=['400','700'].includes(s.font);
      const legend=s.caps?words.toUpperCase():words;
      rows.push([entry.name,entry.type,basic?legend:legend.replaceAll('–','-'),+s.width,+s.height,entry.quantity,
        round(each),round(each*entry.quantity),s.color,basic?(s.font==='400'?'Arial regular':'Arial bold'):'FHWA '+s.font,
        s.ref?'SFMTA '+s.ref:'','Unverified concept']);
      count+=entry.quantity;total+=each*entry.quantity;
    }
    rows.push(['Project total','','','','',count,'',round(total),'','','','Nominal rectangular area']);
    saveFile('\uFEFF'+rows.map(row=>row.map(csvCell).join(',')).join('\r\n')+'\r\n','text/csv;charset=utf-8','SDS-panel-schedule.csv');
    status.textContent='Prepared panel schedule CSV.';
  };
  field('save').onclick=()=>{
    const project=JSON.stringify({format:'SDS-sign-v2',active,panels:collection,contours:field('contours').checked});
    saveFile(project,'application/json','SDS-sign-project.json');
    status.textContent='Project saved. Use Open to edit all panels again.';
  };
  function validatePanel(entry){
    const s=entry.settings;
    if(typeof entry.name!=='string'||!entry.name.trim()||entry.name.length>80||/[\x00-\x1f]/.test(entry.name)
      ||!Number.isInteger(entry.quantity)||entry.quantity<1||entry.quantity>9999
      ||typeof entry.type!=='string'||!Object.hasOwn(templates,entry.type)
      ||typeof s.text!=='string'||!s.text.trim()||s.text.length>400||/[\x00-\x08\x0b-\x1f]/.test(s.text)
      ||s.text.split('\n').length>8||s.text.split('\n').some(line=>line.trim().replace(/\s+/g,' ').length>80))throw Error();
    s.radius??='0';
    if(+s.radius>Math.min(+s.width,+s.height)/2)throw Error();
    const fhwa=!['400','700'].includes(s.font);
    if(s.styles!==undefined&&(!Array.isArray(s.styles)||s.styles.length>8||s.styles.some(o=>o!==null&&(
      !['middle','start','end'].includes(o.align)||![50,60,70,80,90,100].includes(o.scale)||
      (fhwa&&o.height!==undefined&&o.height!==null&&(!Number.isFinite(o.height)||o.height<.5||o.height>24||o.height*4%1))
    ))))throw Error();
    if(s.ref&&!sizes.some(([code,,w,h])=>code===s.ref&&w===+s.width&&h===+s.height))throw Error();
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
        '<p>Use separate columns for name, quantity, then each line of text. The new faces use the current design. The original stays in the project.</p>'+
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
          entry.name=name;entry.quantity=Number(qty);entry.settings.text=lines.join('\n');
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
          collection.push(...rows);activate(first);
          table.value='';feedback.textContent='Added '+rows.length+' rows. Review each face before use.';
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
      field('contours').checked=project.contours===true;
      collection=parsed;removed=null;activate(selected);
      field('schedule').open=parsed.length>1;
      status.textContent='Opened '+file.name;
    }catch{status.textContent='Cannot open this file. Choose an SDS sign project (.json).';}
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
  field('contours').onchange=render;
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
    doc.title='SDS unverified sign proof';
    const svg=doc.importNode(stage.querySelector('svg'),true);
    svg.setAttribute('width',w/ratio+'in');svg.setAttribute('height',h/ratio+'in');
    doc.body.append('Unverified concept · '+w+' × '+h+' in · 1:'+ratio,svg,doc.createElement('div'),'1 in · Check scale after printing');
    frame.contentWindow.print();
  };
  type.onchange=load;
  text.oninput=render;
  for(const key of settings)field(key).oninput=render;
  field('reset').onclick=()=>{drafts.delete(type.value);load();};
  field('close').onclick=()=>dialog.close();
  dialog.onclose=()=>trigger.focus({preventScroll:true});
  function show(){
    if(dialog.open||document.getElementById('access'))return;
    load();dialog.showModal();
  }
  trigger.onclick=e=>{if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;e.preventDefault();show();};
  if(new URLSearchParams(location.search).get('editor')==='1'){
    const gate=document.getElementById('access');
    if(gate)gate.addEventListener('close',show,{once:true});else show();
  }
})();
