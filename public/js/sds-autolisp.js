// Enhance the authored catalog. Keep autolisp.js responsible for matching
// command text, alternate modes, settings and expanding illustrations.
(() => {
  const box = document.querySelector('main [data-lisp-filter]');
  const find = box?.closest('.lisp-find');
  const root = find?.closest('.sl-markdown-content');
  if (!root || root.classList.contains('lisp-browser')) return;
  const $ = selector => root.querySelector(selector);
  const groups = [...root.querySelectorAll('details.lisp-sec')];
  const chips = $('.lisp-chips');
  const count = $('[data-lisp-count]');
  const featured = $('.lisp-featured');
  const intro = $('.landing-lede');
  const download = $('a[download][href$="/AUTOLISP-ALL-SUITES.zip"]');
  if (!chips || !featured || !groups.length || !count || !intro || !download) return;

  root.classList.add('lisp-browser');
  const nav = document.createElement('nav');
  nav.className = 'lisp-shortcuts';
  nav.setAttribute('aria-label','AutoLISP downloads and help');
  nav.innerHTML = '<a href="#suite-downloads">Browse suites</a><a href="#examples">Worked examples</a><a href="#load">Load in AutoCAD</a>';
  const all = download.cloneNode(false);
  all.textContent = 'Download all (ZIP)';
  nav.prepend(all);
  intro.textContent = 'Find a command by name, alias or drafting task. Preview the change, then download one LSP file or a complete suite.';
  const guide = $('.lisp-guide');
  intro.after(nav, find);
  find.after(count);
  if (guide) count.after(guide);
  // Each entry uses its own footer. An alternate may precede its parent's footer.
  const catalog = new Map();
  // The standalone sources declare the same Windows host. These notes are
  // checked against the actual LSPs in test_lisp_kits.mjs, not a runtime scan.
  const needs = [
    ['DCOMBO DTAPER','Optional block','Include DIM-ARROW in the drawing for end arrows. Without it the dimension still draws, but the arrows are omitted.'],
    ['QTYBASE','Optional Excel conversion','Choose a writable folder. Desktop Excel converts the workbook to XLSX. If conversion fails, keep the XML workbook.'],
    ['DSTTREE','Sheet set','Select a .dst file. ADODB.Stream reads it. The command tries to save a text report beside the sheet set or in the temp folder and opens it in Notepad if saved. If both folders refuse writes, read the tree at the command line.'],
    ['LISPY','Automatic reload','Run LISPYCFG to choose a folder of trusted routines. LISPY uses Scripting.FileSystemObject to check file dates and loads matching LSP files. It skips files with unreadable timestamps.'],
    ['CB RB','Block definitions','AutoCAD needs its version of ObjectDBX to clone a block definition. Check this component if copying fails.'],
    ['PSCTB','Plot styles','Check that the selected CTB or STB is available and matches the drawing’s plot style mode. Tries every layout, including Model. Check the assignment and refusal counts.'],
    ['EXPLAYALL','Layout export','Save the drawing in a writable folder. Check each EXPORTLAYOUT drawing in the Layouts subfolder. Existing file names can collide.'],
    ['FLAYFREEZE FLAYRENAME FLAYTHAW LAYCB LQSEL VPLAYFRZ VPLAYTHW','Layer picker','The dialog needs write access to the AutoCAD temp folder (TEMPPREFIX). If the DCL file cannot be written, use Wildcard for freeze and thaw commands or preselect objects for FLAYRENAME, LQSEL and LAYCB.']
  ].map(([names,label,text])=>({codes:names.split(' '),label,text}));
  const preflight = document.createElement('details');
  preflight.className = 'lp-preflight';
  preflight.innerHTML = '<summary>Before you load · Full AutoCAD for Windows</summary><p>Every command loads Visual LISP COM support (ActiveX). Extract ZIP files first, run APPLOAD, then enter the command name. Test on a drawing copy. These requirements come from the source files. This page cannot check your installation.</p>';
  nav.after(preflight);
  function addNotes(parent,codes,links=false){
    for(const {codes:names,label,text} of needs){
      const related = names.filter(name=>codes.includes(name));
      if(!related.length) continue;
      const line = document.createElement('div');
      line.className = 'lp-note';
      const title = document.createElement('strong');
      title.textContent = label;
      line.append(title);
      if(links) for(const name of related){
        const link = document.createElement('a');
        link.href = '#'+catalog.get(name).row.id;
        link.textContent = name;
        line.append(' ',link);
      }
      else if(codes.length>1) title.textContent += ' · '+related.join(', ');
      const detail = document.createElement('div');
      detail.textContent = text;
      line.append(detail);
      parent.append(line);
    }
  }
  const key = 'sds.lisp.saved.1';
  const kits = [
    ['Striping','M4 5h24M4 23h24M4 14h4m5 0h6m5 0h4','TWINOFFSET PLDASH GORE WQSEL'],
    ['Sign inventory','M4 3h24v14H4zM16 17v9M9 26h14M9 8h14M9 12h8','BDQSEL BQSEL FQS QTYBASE'],
    ['Curb returns','M4 3v7a15 15 0 0 0 15 15h9M10 3v7a9 9 0 0 0 9 9h9M19 10v4m-2-2h4','ARCQSEL RADTAG XRADPICK RADTICK'],
    ['Sheet delivery','M4 4h20v17H4zM9 25h19V8M8 8h12v6H8zM16 18h4','XRLA VPLA PSCTB EXPLAYALL'],
    ['Saved','M8 3h16v22l-8-6-8 6z','']
  ];
  const panel = document.createElement('section');
  panel.className = 'lisp-kits';
  panel.setAttribute('aria-label','Drafting kits');
  panel.innerHTML = '<div class="lp-choices"></div><div class="lp-files" hidden></div><span role="status"></span>';
  count.after(panel);
  const [choices,files,note] = panel.children;
  const saved = new Set();
  let active = -1, busy = false, temporary = false;
  function button(label,action){
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.onclick = action;
    return b;
  }
  for (const row of root.querySelectorAll('[data-lisp-row]')){
    const link = row.querySelector(':scope > .lisp-body > .lisp-foot a[download]');
    const code = row.id.slice(4).toUpperCase();
    if(!link || !link.pathname.endsWith('/'+code+'.lsp')) continue;
    const pin = button('Save',()=>{
      if(saved.has(code)) saved.delete(code);
      else saved.add(code);
      try {localStorage.setItem(key,JSON.stringify([...saved]));}
      catch {temporary = true;}
      refresh();
    });
    pin.className = 'lp-pin';
    pin.setAttribute('aria-label','Save '+code);
    link.before(pin);
    catalog.set(code,{row,link,pin});
    const notes = document.createDocumentFragment();
    addNotes(notes,[code]);
    link.closest('.lisp-foot').before(notes);
  }
  addNotes(preflight,[...catalog.keys()],true);
  try {
    const names = JSON.parse(localStorage.getItem(key)||'[]');
    if(Array.isArray(names)) for(const code of names) if(catalog.has(code)) saved.add(code);
  } catch {temporary = true;}
  kits.forEach(([title,path],i)=>{
    const b = button(title,()=>{active = active===i ? -1 : i; refresh();});
    b.innerHTML = '<svg aria-hidden="true" viewBox="0 0 32 28"><path d="'+path+'"/></svg><span>'+title+'</span>';
    choices.append(b);
  });
  function refresh(){
    for(const [code,{pin}] of catalog){
      pin.setAttribute('aria-pressed',String(saved.has(code)));
      pin.textContent = saved.has(code)?'Saved':'Save';
    }
    choices.lastChild.lastChild.textContent = 'Saved ('+saved.size+')';
    [...choices.children].forEach((b,i)=>b.setAttribute('aria-expanded',String(active===i)));
    files.hidden = active<0;
    files.replaceChildren();
    if(!busy) note.textContent = temporary?'Saved commands are available in this tab only.':'';
    if(active<0) return;
    const [title,,items] = kits[active];
    const codes = items ? items.split(' ') : [...saved];
    if(!codes.length){files.textContent='Choose Save beside a command to build your own kit.';return;}
    for(const code of codes){
      const entry = catalog.get(code);
      if(!entry){files.textContent=code+' unavailable. Kit download disabled.';return;}
      const a = document.createElement('a');
      a.href = '#'+entry.row.id;
      a.textContent = code+' · '+entry.row.querySelector('.lisp-label').textContent;
      files.append(a);
    }
    for(let start=0; start<codes.length; start+=64){
      const batch = codes.slice(start,start+64);
      const part = codes.length>64 ? ' '+(1+start/64) : '';
      const b = button('Download ZIP'+part+' ('+batch.length+')',()=>pack(title+part,batch));
      b.disabled = busy;
      files.append(b);
    }
    addNotes(files,codes);
  }
  function hasCommandDefinition(source,code){
    // Keep comments and strings intact as tokens so their contents cannot
    // impersonate a top-level command definition.
    const tokens = /;\|[\s\S]*?(?:\|;|$)|;[^\r\n]*|"(?:\\[\s\S]|[^"\\])*(?:"|\\?$)|[()']|[^\s;()"']+/g;
    let depth = 0, quoted = false, signature = null, matching = false;
    for(const [token] of source.matchAll(tokens)){
      if(token.startsWith(';')) continue;
      if(depth===0){
        if(token==='('){
          depth = 1;
          signature = quoted ? null : [];
          matching = false;
          quoted = false;
        }else quoted = token==="'";
        continue;
      }
      if(depth===1 && signature){
        signature.push(token.toUpperCase());
        if(signature.length===3){
          matching = signature[0]==='DEFUN' && signature[1]==='C:'+code && signature[2]==='(';
          signature = null;
        }
      }
      if(token==='(') depth++;
      else if(token===')'){
        depth--;
        if(depth===0 && matching) return true;
      }
    }
    return false;
  }
  async function pack(title,codes){
    if(busy) return;
    busy = true;
    files.querySelectorAll('button').forEach(b=>b.disabled=true);
    note.textContent = 'Preparing '+title+'…';
    try {
      const {zipStore} = await import('/js/map/zip-store.js');
      const entries = [];
      for(const code of codes){
        const response = await fetch(catalog.get(code).link.href,{signal:AbortSignal.timeout(20000)});
        if(!response.ok) throw Error(code);
        const bytes = new Uint8Array(await response.arrayBuffer());
        const source = new TextDecoder().decode(bytes);
        if(/^\s*</.test(source)||!hasCommandDefinition(source,code)) throw Error(code);
        entries.push({name:code+'.lsp',bytes});
      }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([zipStore(entries)],{type:'application/zip'}));
      a.download = 'SDS-'+title.replaceAll(' ','-')+'.zip';
      a.click();
      setTimeout(()=>URL.revokeObjectURL(a.href),30000);
      note.textContent = title+' ZIP ready. Extract the files and load them with APPLOAD.';
    } catch {
      note.textContent = 'Could not prepare the complete '+title+' kit. Retry or open individual commands.';
    } finally {
      busy = false;
      files.querySelectorAll('button').forEach(b=>b.disabled=false);
    }
  }
  refresh();
  const category = document.createElement('select');
  category.setAttribute('aria-label','Command group');
  category.add(new Option('All groups',''));
  for (const item of chips.querySelectorAll('a')) {
    const label = item.cloneNode(true);
    label.querySelector('b')?.remove();
    category.add(new Option(label.textContent.trim(),item.hash.slice(1)));
  }
  chips.hidden = true;
  const clear = document.createElement('button');
  clear.type = 'button';
  clear.textContent = 'Reset';
  box.placeholder = 'Search commands, aliases or tasks';
  find.querySelector('#kq-clear')?.remove(); // Reset clears both controls.
  find.append(category,clear);
  count.setAttribute('role','status');
  const showcase = document.createElement('section');
  showcase.className = 'lisp-showcase';
  const heading = $('#most-useful');
  if (heading) {
    const sub = heading.nextElementSibling;
    heading.before(showcase);
    showcase.append(heading);
    if (sub?.matches('p')) showcase.append(sub);
    showcase.append(featured);
    featured.tabIndex = 0;
    featured.setAttribute('aria-label','Featured command previews');
  }

  // Keep group selection independent of text search and restore prior opens.
  const initial = new URLSearchParams(location.search);
  let beforeGroup = null;
  function filter() {
    let tasks = 0, modes = 0;
    const id = category.value;
    if (id && !beforeGroup) beforeGroup = groups.map(group => group.open);
    groups.forEach((group,index) => {
      group.hidden = Boolean(id && group.id !== id);
      if (!id && beforeGroup && !box.value.trim()) group.open = beforeGroup[index];
      if (group.hidden || group.classList.contains('lisp-hidden')) return;
      if (id) group.open = true;
      tasks += group.querySelectorAll('[data-lisp-role="task"]:not(.lisp-hidden)').length;
      modes += group.querySelectorAll('[data-lisp-role="mode"]:not(.lisp-hidden)').length;
    });
    if (!id) beforeGroup = null;
    const filtering = Boolean(id || box.value.trim());
    clear.disabled = !filtering;
    showcase.hidden = filtering;
    if (guide) guide.hidden = filtering;
    count.textContent = tasks ? tasks + (tasks===1?' main task':' main tasks') + ' · ' +
      modes + (modes===1?' alternate mode':' alternate modes') : 'No matches. Try another command or reset the filters.';
    count.classList.toggle('is-empty',!tasks);
  }
  let following = false;
  function change() {
    filter();
    const url = new URL(location.href);
    for (const [key, value] of [['q',box.value.trim()],['group',category.value]]) {
      if (value) url.searchParams.set(key,value);
      else url.searchParams.delete(key);
    }
    if (!following && /^#(?:cmd-|g-)/.test(url.hash)) url.hash = '';
    history.replaceState(history.state,'',url);
  }
  box.addEventListener('input',change);
  category.addEventListener('change',change);
  clear.addEventListener('click',() => {
    category.value = box.value = '';
    box.dispatchEvent(new Event('input'));
    box.focus();
  });
  function reveal() {
    const target = document.getElementById(location.hash.slice(1));
    if (!target || !root.contains(target)) return;
    if (target.matches('.lisp-card,.lisp-sec')) {
      category.value = box.value = '';
      following = true;
      box.dispatchEvent(new Event('input'));
      following = false;
      let d = target.closest('details');
      while (d) { d.open = true; d = d.parentElement.closest('details'); }
      target.scrollIntoView({block:'start'});
    }
    if (target.id==='load' && target.nextElementSibling?.matches('details')) target.nextElementSibling.open = true;
    if (target.matches('#examples,#suite-downloads')) target.open = true;
  }
  window.addEventListener('hashchange',reveal);
  nav.addEventListener('click',event => {
    if (event.target.hash && event.target.hash === location.hash) reveal();
  });
  if (initial.has('group')) category.value = initial.get('group');
  filter();
  reveal();
})();
