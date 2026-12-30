// Keep printed designations intact when several drawings depict the same sign.
const family = '(?:OM|SW|SR|SG|SC|W|R|D|M|G|C|E|S|I|EM|CW|MOT|NLU)';
const dash = /[‐‑‒–—−]/g;
const number = '(?:\\s*-\\s*)?\\d+[A-Za-z]*(?:\\s*-\\s*\\d+[A-Za-z]*){0,3}';
const special = '(?:MOD(?:IFIED)?(?:[ -]+(?:\\d+|[A-Z](?![A-Z])))?|LEFT|RIGHT|LT|RT)';
const codes = new RegExp('(?<![\\p{L}\\p{N}_-])(?:'+family+'\\s*'+number+'|41-\\d{4})(?:[ \\t]*\\([^()\\r\\n]{1,55}\\)|[ \\t]+'+special+'\\b|\\/(?:LT|RT|L|R)\\b)*(?![\\p{L}\\p{N}_-])','giu');
const speedFamily = /^(R2-1|W13-1P?)(?:\s+|\s*-\s*|\s*\()([0-9]{1,2})(?:\s*(?:M\.?P\.?H\.?))?\)?$/i;
const speedTail = /^\s*(?:[,;:]?\s*(?:(?:SPEED LIMIT)\s+)?)(\d{1,2})\s*(?:M\.?P\.?H\.?)\b/i;
const textKey = value => value.normalize('NFKC').replace(dash,'-').replace(/[“”]/g,'"').replace(/[‘’]/g,"'").trim().toUpperCase();

export function designation(value) {
  let s=textKey(value);
  const speed=s.match(speedFamily);
  if(speed) s=speed[1]+'('+speed[2]+')';
  return s.replace(/\bMODIFIED\b/g,'MOD').replace(/\s*([()\-/])\s*/g,'$1').replace(/\s+/g,' ')
    .replace(/^([A-Z]{1,3})\s+(?=\d)/,'$1').replace(/\s+(MOD(?: [A-Z0-9]+)?|LT|RT|LEFT|RIGHT)$/,'($1)');
}
function baseCode(key) {
  const first=key.match(/^(?:OM|SW|SR|SG|SC|W|R|D|M|G|C|E|S|I|EM|CW|MOT|NLU)-?\d+[A-Z]*(?:-\d+[A-Z]*)*/);
  if(!first) return '';
  // L and R terminate many published directional numbers. Keep the remainder and California suffix.
  return first[0].replace(/(?<=\d|P)(?:LT|RT|L|R)$/,'')+(key.includes('(CA)')?'(CA)':'');
}
function grouped(map,key,data) {
  if(!key)return;
  if(!map.has(key))map.set(key,new Map());
  map.get(key).set(data.id,data);
}
const libWord = s => s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&').replace(/\s+/g,'\\s+');
export function makeCatalog(records) {
  const loose=new Map();
  const exact=new Map(), families=new Map(), phrases=new Set();
  for(const record of records) {
    const aliases=Array.isArray(record.aliases)?record.aliases:[];
    for(const name of [record.code,...aliases].filter(s=>typeof s==='string'&&s.trim())) {
      const key=designation(name);grouped(exact,key,record);
      const spelling=fold(key);
      if(!loose.has(spelling))loose.set(spelling,new Set());
      loose.get(spelling).add(key);
      const base=baseCode(key);grouped(families,base,record);
      if(!base && /[A-Z]/.test(key) && /[\s\d]/.test(key))phrases.add(textKey(name));
    }
    if(/^R2-1$/i.test(record.code)) {
      const speed=(record.variant||'').match(/^SPEED LIMIT\s+(\d{1,2})$/i);
      if(speed)grouped(exact,'R2-1('+speed[1]+')',record);
    }
  }
  const terms=[...phrases].sort((a,b)=>b.length-a.length).map(libWord);
  return {exact,loose,families,phrases:terms.length?new RegExp('(?<![A-Z0-9])(?:'+terms.join('|')+')(?![A-Z0-9])','gi'):null};
}
// Alias punctuation varies between plan legends and CAD insertion names.
function fold(key){
  return key.replace(/LEFT|\bLT\b/g,'L').replace(/RIGHT|\bRT\b/g,'R').replace(/[^A-Z0-9]/g,'');
}
function resolve(raw,catalog) {
  let key=designation(raw);
  if(!catalog.exact.has(key)){
    const digits=key.replace(/^([A-Z]+)([0-9IL]+)(?=-)/,(_,prefix,n)=>prefix+n.replace(/[IL]/g,'1'));
    if(catalog.exact.has(digits))key=digits;
  }
  if(!catalog.exact.has(key)){
    const candidates=catalog.loose.get(fold(key));
    if(candidates?.size===1)key=candidates.values().next().value;
  }
  const directional=key.match(/^([A-Z]+\d+(?:-\d+)+)(?:-(LEFT|RIGHT)|\((LEFT|RIGHT|LT|RT)\)|([LR]))$/);
  if(directional){
    const canonical=directional[1]+'('+(directional[2]||directional[3]||directional[4])[0]+')';
    if(catalog.exact.has(canonical))key=canonical;
  }
  let choices=[...(catalog.exact.get(key)?.values()||[])];
  const numberedMod=key.match(/^(.*\(MOD\))\((\d+)\)$/);
  const proxy=!choices.length && numberedMod && catalog.exact.has(numberedMod[1]);
  // A numbered modification has its own identity. Never attach the parent drawing.
  const base=baseCode(key), related=[...(catalog.families.get(base)?.values()||[])];
  const bare=base===key;
  // Unqualified speed and directional families cannot choose a sign legend from its code alone.
  const conditional=key==='R2-1'||/^W13-1P?$/.test(key)||
    related.some(r=>/\((?:L|R|LT|RT|LEFT|RIGHT)\)|(?<=\d|P)(?:L|R)(?=\(CA\)|$)/.test(designation(r.code)));
  if(bare && conditional && related.length>choices.length)choices=related;
  const exact=catalog.exact.has(key);
  if(!choices.length && bare)choices=related;
  // A worded legend can be printed on several sign designs even where the
  // library has one drawing bearing that exact name. Confirm those explicitly.
  const coded=Boolean(base)||/^41-\d{4}/.test(key);
  const rank=r=> (designation(r.code)===key?8:0)+(r.variant==='Issued layout'?4:0)+(r.sizeLabel&&r.sizeLabel!=='Size unknown'?2:0);
  choices.sort((a,b)=>rank(b)-rank(a)||a.id.localeCompare(b.id));
  const status=choices.length===1&&exact&&coded&&!(bare&&conditional)?'matched':choices.length?'ambiguous':'unmatched';
  return {raw,key,status,count:1,choices,proxy:Boolean(proxy),selected:status==='matched'?choices[0].id:''};
}
export function scanLines(lines,catalog) {
  const rows=new Map();
  const bareQualifier=/^(?:\((?:CA|MOD(?:[ -][A-Z0-9]+)?|LEFT|RIGHT|LT|RT|L|R|\d{1,3})\)|MOD(?:[ -][A-Z0-9]+)?)$/i;
  const unplaced=new Set();
  const nonempty=lines.filter(line=>line.trim());
  for(let i=0;i<nonempty.length;i++)if(bareQualifier.test(nonempty[i].trim())){
    for(const line of nonempty.slice(Math.max(0,i-2),i))unplaced.add(line);
  }
  function add(raw,evidence) {
    const candidate=resolve(raw.trim(),catalog);
    if(unplaced.has(evidence)&&candidate.status==='matched'){
      candidate.status='ambiguous';candidate.selected='';
    }
    const seen=rows.get(candidate.key);
    if(seen){seen.count++;if(candidate.status!=='matched'){seen.selected='';seen.status=candidate.status;}}
    else rows.set(candidate.key,{...candidate,evidence:evidence.trim().slice(0,240)});
  }
  for(const original of lines) {
    if(catalog.exact.has(designation(original))&&!/^[a-z]+$/i.test(original.trim())){add(original,original);continue;}
    const s=original.normalize('NFKC').replace(dash,'-').replace(/(?<![A-Z0-9])1-(\d+[A-Z]?(?:\([^)]{1,12}\))*)/gi,(raw,tail)=>catalog.exact.has(designation('I-'+tail))?'I-'+tail:raw)
      .replace(/\b([A-Z]{1,3}\d+)-([Il]{1,3})([a-z]?)\b/gi,(raw,head,n,suffix)=>{const guess=head+'-'+'1'.repeat(n.length)+suffix;return catalog.exact.has(designation(guess))?guess:raw;}).replace(/(?<=[A-Z])(?:[Il]{1,2})(?=-\d)/g,m=>'1'.repeat(m.length)).replace(/\b([A-Z]{1,2}\d+)-([Il])(?=\b|\()/g,'$1-1').replace(/\(M[O0]D\)/gi,'(MOD)').trim();
    if(!s)continue;
    if(bareQualifier.test(s)){add(s,'Unattached qualifier: '+original);continue;}
    // An explicit full line can be a local or composite designation (including quoted legends).
    if(catalog.exact.has(designation(s)) && !/^[a-z]+$/i.test(s)){add(s,original);continue;}
    const used=[];
    if(catalog.phrases)for(const m of s.matchAll(catalog.phrases)){
      used.push([m.index,m.index+m[0].length]);add(m[0],original);
    }
    for(const m of s.matchAll(codes)) {
      if(used.some(([a,b])=>m.index<b&&m.index+m[0].length>a))continue;
      let raw=m[0].trim();
      if(/\(MOD(?:IFIED)?\)$/i.test(raw)){
        const suffix=s.slice(m.index+m[0].length).match(/^\s*(?:#\s*|[- ]\s*)(\d{1,3})(?![\w.]|\s*(?:["″×]|x\s*\d|in\b))/i);
        if(suffix)raw+='('+suffix[1]+')';
      }
      // A CAD sign family without a dash is valid for California R26/SW24, for example.
      // A standalone sheet prefix/identifier such as S-2 is not a sign unless cataloged.
      if(/^[A-Z]+\s*-\s*\d+$/i.test(raw)&&!catalog.exact.has(designation(raw)))continue;
      if(/^(R2\s*-\s*1|W13\s*-\s*1P?)$/i.test(raw)){
        const next=s.slice(m.index+m[0].length).match(speedTail);
        if(next)raw+=' ('+next[1]+')';
      }
      add(raw,original);
    }
  }
  return [...rows.values()];
}

// Add a stacked qualifier only when the source coordinates identify one immediate
// callout above it. Text from another column, page or sign remains independent.
export function joinCalloutLines(lines,withGeometry=false) {
  const result=lines.map(line=>({...line}));
  const head=new RegExp('^(?:'+family+')\\s*'+number+'(?:\\s*\\([^()]+\\))*$','i');
  const qualifier=/^\((?:CA|MOD(?:[ -][A-Z0-9]+)?|LT|RT|LEFT|RIGHT|L\/?R|L|R|\d{1,3})\)$/i;
  for(const row of result){
    if(!qualifier.test(row.text.trim()))continue;
    const candidates=result.filter(up=>{
      const h=Math.max(row.height,up.height),delta=up.baseline-row.baseline;
      const overlap=Math.min(row.right,up.right)-Math.max(row.left,up.left);
      const center=Math.abs(up.left+up.right-row.left-row.right)/2;
      return head.test(up.text.trim())&&row.turn===up.turn&&delta>.35*h&&delta<2*h&&
        overlap>.45*Math.min(row.right-row.left,up.right-up.left)&&center<h*1.5;
    });
    if(candidates.length===1){candidates[0].text+=row.text.trim();row.text='';}
  }
  if(withGeometry)return result.filter(row=>row.text);
  return result.map(row=>row.text).filter(Boolean);
}
export function pastedPages(raw) {
  const result=[];let lines=[],label='';
  const finish=force=>{if(force||lines.length||label)result.push({label:label||'Sheet '+(result.length+1),lines});lines=[];label='';};
  for(const [i,chunk] of raw.replace(/\r\n?/g,'\n').split('\f').entries()) {
    if(i)finish(true);
    for(const line of chunk.split('\n')) {
      const head=line.match(/^\s*(?:-{2,}\s*)?(?:SHEET|PAGE)\s*(?:[:#]\s*|\s+)\s*([A-Z0-9][^\n]{0,65}?)(?:\s*-{2,})?\s*$/i);
      if(head){
        if(lines.some(x=>x.trim())||label)finish(false);
        label=head[1].trim();
      } else lines.push(line);
    }
  }
  finish(false);return result;
}

export function pdfSheetLabel(raw, page) {
  const label=String(raw||'').trim();
  const repeated=label.match(/^\[(\d+)\]\s+(\d+)\s+(.+)$/);
  if(repeated && Number(repeated[1])===page && Number(repeated[2])===page)return repeated[3].trim();
  return label && label!==String(page)?label:'Sheet '+page;
}
export function pdfLines(items,withGeometry=false) {
  // Reconstruct nearby runs on the same baseline, including rotated plot callouts.
  const groups=new Map();
  for(const item of items){
    if(!item.str?.trim()||!item.transform)continue;
    const [a,b,c,d,x,y]=item.transform,len=Math.hypot(a,b);
    if(!(len>0))continue;
    const height=Math.max(.1,Math.hypot(c,d)||len),angle=Math.atan2(b,a);
    const turn=Math.round(angle/(Math.PI/90)), bucket=groups.get(turn)||[];groups.set(turn,bucket);
    const along=x*Math.cos(angle)+y*Math.sin(angle),baseline=y*Math.cos(angle)-x*Math.sin(angle);
    bucket.push({along,baseline,height,width:Math.abs(item.width||0),text:item.str.trim()});
  }
  const result=[];
  for(const [turn,tokens] of groups){
    tokens.sort((a,b)=>b.baseline-a.baseline||a.along-b.along);
    const bands=[];
    for(const token of tokens){
      let last=bands.at(-1);
      if(!last||Math.abs(token.baseline-last.baseline)>Math.min(last.height,token.height)*.32){last={...token,runs:[]};bands.push(last);}
      last.runs.push(token);
    }
    for(const band of bands){
      let text='',start=0,end=0,previous=null;
      const flush=()=>{if(text)result.push({text,left:start,right:end,baseline:band.baseline,height:band.height,turn});text='';};
      for(const t of band.runs.sort((a,b)=>a.along-b.along)){
        const gap=t.along-end, h=previous?Math.min(previous.height,t.height):t.height;
        if(previous && (gap>h*1.5||gap< -h*.6))flush();
        else if(text && gap>h*.14)text+=' ';
        if(!text)start=t.along;
        text+=t.text;end=t.along+t.width;previous=t;
      }
      flush();
    }
  }
  return joinCalloutLines(result,withGeometry);
}

// Return text with sheet provenance. A size must have a single neighboring
// code and vice versa, in the same rotation and at a compatible text height.
export function planText(items,page,all=false){
  const rows=pdfLines(items,true);
  const isCode=/^(?:[A-Z]{1,5}\d*[A-Za-z]*-(?:[A-Z]+-)?\d+[A-Z]*(?:-\d+[A-Z]*)*(?:_[A-Z]{2})?|[A-Z]{1,4}\d+\(CA\))(?:\s*\([^()]+\))?$/i;
  const size=/^(\d+(?:\.\d+)?)\s*["″]\s*[x×]\s*(\d+(?:\.\d+)?)\s*["″]$/i;
  const signs=rows.filter(r=>isCode.test(r.text));
  const dimensions=rows.filter(r=>size.test(r.text));
  function near(top,bottom){
    const h=Math.max(top.height,bottom.height),dy=top.baseline-bottom.baseline;
    return bottom.turn===top.turn&&dy>h*.35&&dy<2.6*h&&
      Math.min(top.height,bottom.height)>.45*h&&
      Math.abs(top.left+top.right-bottom.left-bottom.right)<3*h;
  }
  // A stand-alone S-n on the matching sheet is commonly a page label.
  // Retain any dimensioned callout and school codes such as S1-1.
  const pairedLines=new Map(),consumed=new Set();
  const codes=signs.filter(s=>s.text!=='S-'+page||dimensions.some(d=>near(s,d))).map(sign=>{
    const possible=dimensions.filter(d=>near(sign,d));
    const paired=possible.length===1&&signs.filter(s=>near(s,possible[0])).length===1;
    const label=paired?' '+possible[0].text:possible.length?' [check size]':'';
    if(paired)consumed.add(possible[0]);
    pairedLines.set(sign,sign.text+label);
    return 'PDF p. '+page+' · '+sign.text+label;
  });
  return all?rows.filter(row=>!consumed.has(row)).map(row=>pairedLines.get(row)||row.text):codes;
}

export async function readPlan(file,requested,active){
  const home=new URL('../vendor/pdfjs-5.6.205/',import.meta.url);
  const js=await import(new URL('pdf.min.mjs',home).href);
  js.GlobalWorkerOptions.workerSrc=new URL('pdf.worker.min.mjs',home).href;
  const task=js.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false,enableXfa:false,
    wasmUrl:new URL('wasm/',home).href,cMapUrl:new URL('cmaps/',home).href,cMapPacked:true,
    standardFontDataUrl:new URL('standard_fonts/',home).href});
  try{
    const doc=await task.promise;
    if(requested!==null&&(!Number.isInteger(requested)||requested<1||requested>doc.numPages))
      throw Error('Choose a PDF page from 1 to '+doc.numPages+'.');
    const out=[];
    for(let n=requested??1;n<=(requested??doc.numPages);n++){
      if(!active())return [];
      const sheet=await doc.getPage(n);
      try{out.push(...planText((await sheet.getTextContent()).items,n))}
      finally{sheet.cleanup()}
    }
    return out;
  }finally{await task.destroy()}
}
